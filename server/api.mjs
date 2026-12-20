// The public API's two ways in. The contract itself is lib/api/index.mjs; this file only carries it.
//   HTTP       GET /api/v1/<path>            every request in the contract, answered as JSON
//              GET /api/v1                   the description, as data;  GET /api  the same
//              GET /api/v1/openapi.json      OpenAPI 3.1;  GET /llms.txt  for language models
//   socket.io  namespace /v1                 event "request" {name, params} → acknowledgement {status, data, meta} or {status, error}
//                                            "describe"; "watch"/"unwatch" {what: "things"}; receives "progress" and "things"
// Limits are counted for an address over a minute, the same count for both ways in.
// Before version 1 there were a few unversioned addresses (/api/things, ...) for an hour on 20 December 2026; they
// answer `no_such_request` now and point here.
import * as svc from "../lib/service.mjs"; import { REQUESTS, BASE, LIMITS, ApiError, call, failure, describe, openapi, llms, thing } from "../lib/api/index.mjs";
const hitsBy = new Map(); // address → { at, n, ask }
function allow(addr, isAsk) { const now = Date.now(); let h = hitsBy.get(addr); if (!h || now - h.at >= 60e3) { h = { at: now, n: 0, ask: 0 }; hitsBy.set(addr, h); if (hitsBy.size > 5000) for (const [k, v] of hitsBy) if (now - v.at >= 60e3) hitsBy.delete(k); }
  h.n++; if (isAsk) h.ask++; const over = h.n > LIMITS.perMinute || (isAsk && h.ask > LIMITS.askPerMinute); return { ok: !over, left: Math.max(0, LIMITS.perMinute - h.n), wait: Math.ceil((60e3 - (now - h.at)) / 1000) }; }
const limited = (wait) => failure(Object.assign(new ApiError(429, "rate_limited", `too many requests; wait ${wait} seconds`), {}));
const addrOf = (headers, fallback) => String(headers["x-forwarded-for"] || "").split(",")[0].trim() || fallback || "unknown";

export function http(app) {
  app.addHook("onRequest", async (req, rep) => { if (req.url.startsWith("/api") || req.url.startsWith("/llms.txt")) rep.header("access-control-allow-origin", "*"); });
  app.get("/api", async () => describe()); app.get(BASE, async () => describe()); app.get(BASE + "/openapi.json", async () => openapi());
  app.get("/llms.txt", async (req, rep) => rep.type("text/plain; charset=utf-8").send(llms()));
  app.get("/api/health", async () => ({ ok: true, ...(await svc.stats()) })); // the machine's own check; outside the contract
  for (const r of REQUESTS) app.get(BASE + r.path.replace(/\{(\w+)\}/g, ":$1"), async (req, rep) => {
    const a = allow(addrOf(req.headers, req.ip), r.name === "ask"); rep.header("ratelimit-limit", LIMITS.perMinute).header("ratelimit-remaining", a.left);
    if (!a.ok) { const f = limited(a.wait); return rep.code(f.status).header("retry-after", a.wait).send(f.body); }
    const out = await call(r.name, { ...req.query, ...req.params }); if (out.status === 429) rep.header("retry-after", 60); return rep.code(out.status).send(out.body); });
  app.get("/api/*", async (req, rep) => { const f = failure(new ApiError(404, "no_such_request", `nothing is served at ${req.url.split("?")[0]}; the requests are listed at ${BASE}`)); return rep.code(f.status).send(f.body); });
}

export function socket(io) {
  const v1 = io.of("/v1"); let timer = null, since = new Date();
  // `watch`: while anyone is watching, look twice a minute for things made since the last look and tell the watchers
  const tick = async () => { try { if (!(await v1.in("things").fetchSockets()).length) { clearInterval(timer); timer = null; return; } const rows = await svc.createdSince({ since, limit: 100 }); if (rows.length) { since = new Date(Math.max(...rows.map((r) => +new Date(r.created)))); v1.to("things").emit("things", rows.map(thing)); } } catch (e) { console.error("watch", e); } };
  v1.on("connection", (sock) => {
    const addr = addrOf(sock.handshake.headers, sock.handshake.address);
    sock.on("request", async (msg, ack) => { if (typeof ack !== "function") return; const name = String(msg?.name || ""), isAsk = name === "ask";
      const a = allow(addr, isAsk); if (!a.ok) { const f = limited(a.wait); return ack({ status: f.status, ...f.body }); }
      if (isAsk && sock.data.asking) { const f = failure(new ApiError(429, "rate_limited", "one question at a time for a connection")); return ack({ status: f.status, ...f.body }); }
      if (isAsk) sock.data.asking = true;
      try { const out = await call(name, msg?.params || {}, { progress: (step) => sock.emit("progress", { request: "ask", step }) }); ack({ status: out.status, ...out.body }); } finally { if (isAsk) sock.data.asking = false; } });
    sock.on("describe", (msg, ack) => { const f = typeof msg === "function" ? msg : ack; if (typeof f === "function") f({ status: 200, data: describe() }); });
    const watching = () => [...sock.rooms].filter((r) => r !== sock.id);
    sock.on("watch", async (msg, ack) => { if (msg?.what !== "things") return typeof ack === "function" && ack({ status: 400, error: { code: "bad_parameter", message: "`what` must be: things" } }); await sock.join("things"); if (!timer) { since = new Date(); timer = setInterval(tick, 30e3); } if (typeof ack === "function") ack({ status: 200, data: { watching: watching() } }); });
    sock.on("unwatch", async (msg, ack) => { await sock.leave(String(msg?.what || "things")); if (typeof ack === "function") ack({ status: 200, data: { watching: watching() } }); });
  });
}
