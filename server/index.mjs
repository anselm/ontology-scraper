#!/usr/bin/env node
// Transport only. One socket per client; {name, payload} requests switched here to the service. HTTP serves the static
// build and a plain rendering of entity pages for crawlers and link unfurls. No accounts, no cookies.
import "../lib/env.mjs"; import Fastify from "fastify"; import fstatic from "@fastify/static"; import { Server } from "socket.io";
import { join } from "node:path"; import { existsSync, readFileSync } from "node:fs"; import { ROOT } from "../lib/env.mjs"; import * as svc from "../lib/service.mjs"; import { ask, asked } from "../lib/ask/index.mjs"; import { add, allowed } from "../lib/inhale/add.mjs"; import * as api from "./api.mjs";
const PORT = Number(process.env.PORT || 8100), HOST = process.env.HOST || "0.0.0.0";
const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: true });
const H = {
  "stats": () => svc.stats(), "bounds": () => svc.bounds(), "located": (p) => svc.located(p), "extents": (p) => svc.extents(p), "lines": (p) => svc.lines(p), "graph": (p) => svc.graph(p), "entity": (p) => svc.get(p), "search": (p) => svc.search(p), "recent": (p) => svc.recent(p),
  "prototypes": () => svc.prototypes(), "prototype": (p) => svc.prototype(p), "components": () => svc.componentList(),
  "sources": () => svc.sourceList(), "pipeline": () => svc.pipeline(), "analysis": (p) => svc.analysis(p),
  "hit": (p) => svc.hit(p?.page || ""), "asked": (p) => asked(p),
  // the question box: one question at a time for a connection; what it is doing is sent as it goes
  "ask": async (p, sock) => { if (sock.data.asking) throw new svc.Fail(429, "one question at a time"); sock.data.asking = true; try { return await ask({ q: p?.q, fresh: !!p?.fresh }, (s) => sock.emit("ask-step", s)); } finally { sock.data.asking = false; } },
};
api.http(app); // the public API over HTTP: server/api.mjs, the contract in lib/api/index.mjs
const dist = join(ROOT, "dist"); const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
if (existsSync(dist)) {
  await app.register(fstatic, { root: dist, prefix: "/", preCompressed: true, index: false });
  const shell = readFileSync(join(dist, "index.html"), "utf8");
  const page = (meta, body) => shell.replace(/<title>.*?<\/title>/, `<title>${esc(meta.title)} · ontology.monster</title>`).replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${esc(meta.description)}"`).replace("<!--prerender-->", body);
  app.get("/", async (req, rep) => rep.type("text/html").send(shell));
  app.get("/e/:id", async (req, rep) => { try { const e = await svc.get({ id: req.params.id }); return rep.type("text/html").send(page({ title: e.label, description: e.description }, `<main style="max-width:40rem;margin:3rem auto;padding:0 1rem;font-family:system-ui"><h1>${esc(e.label)}</h1><p>${esc(e.prototype)} · ${esc(e.top)}</p><p>${esc(e.description)}</p><ul>${e.sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.title)}</a>: ${esc(s.quote)}</li>`).join("")}</ul></main>`)); } catch (e) { return rep.code(e.code || 500).type("text/html").send(shell); } });
  app.setNotFoundHandler(async (req, rep) => { if (req.method !== "GET" || /\.[a-z0-9]{2,5}$/i.test(req.url.split("?")[0])) return rep.code(404).send({ error: "not found" }); return rep.type("text/html").send(shell); });
}
app.addHook("onSend", (req, reply, payload, done) => { if (req.url.startsWith("/assets/")) reply.header("cache-control", "public, max-age=31536000, immutable"); else if (!req.url.startsWith("/socket.io")) reply.header("cache-control", "no-cache"); done(); });
// material added by hand through the keyed page /add: a large paste does not fit the socket's small frames, so it comes by POST
app.post("/api/add", { bodyLimit: 5 * 1024 * 1024 }, async (req, rep) => { if (!allowed(req.headers["x-add-key"])) return rep.code(403).send({ error: "the key is wrong, or adding is not set up on this machine" }); const b = req.body || {}; if (!String(b.text || "").trim()) return rep.code(400).send({ error: "nothing to add" }); return add({ text: b.text, title: b.title, note: b.note }); });
await app.ready(); const io = new Server(app.server, { serveClient: false, maxHttpBufferSize: 64 * 1024, cors: { origin: "*" }, perMessageDeflate: { threshold: 2048 } }); // large answers (the map's things, the kinds) go compressed: a fifth of the size on a phone's connection; api.socket(io); // the public API over socket.io, namespace /v1; the pages' own requests stay on the default namespace below
// A page asks a handful of things when it opens. One that asks hundreds of times in a few seconds is broken (a loop in the page did
// exactly that on 20 December 2026 and took the database down), so a connection gets RPC_BURST requests in ten seconds and then is
// refused until the ten seconds are over. The same question already being answered for anyone is answered once and shared.
const RPC_BURST = Number(process.env.RPC_BURST || 80), flying = new Map();
const shared = (name, payload, run) => { if (["hit", "ask"].includes(name)) return run(); const k = name + JSON.stringify(payload); let p = flying.get(k); if (!p) { p = Promise.resolve().then(run).finally(() => flying.delete(k)); flying.set(k, p); } return p; };
io.on("connection", (sock) => { let windowAt = 0, count = 0; sock.on("rpc", async (req, ack) => { const { name, payload = {} } = req || {}; const fn = H[name]; if (typeof ack !== "function") return;
  const now = Date.now(); if (now - windowAt > 10e3) { windowAt = now; count = 0; } if (++count > RPC_BURST) { if (count === RPC_BURST + 1) console.error(`a connection sent more than ${RPC_BURST} requests in ten seconds (last: ${name}); refusing the rest`); return ack({ ok: false, code: 429, error: "too many requests from this page; reload it" }); }
  try { if (!fn) throw new svc.Fail(404, `no such request: ${name}`); ack({ ok: true, data: await shared(name, payload, () => fn(payload, sock)) }); }
  catch (e) { ack({ ok: false, code: e.code || 500, error: e.message }); if (!e.code) console.error(name, e); } }); });
await app.listen({ port: PORT, host: HOST }); console.log(`ontology listening on http://${HOST}:${PORT}`);
