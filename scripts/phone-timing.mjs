// Time what a phone on a middling connection sees on a page, and list every request the page sends over its socket:
//   node scripts/phone-timing.mjs <url> [throttle: 1|0] [screenshot path]
// It was written on 20 December 2026 to find why /map never drew; counting the requests found the page asking 5,000 times.
import WebSocket from "ws"; import { spawn } from "node:child_process"; import { existsSync, readdirSync, writeFileSync } from "node:fs"; import { homedir } from "node:os";
const pwDir = `${homedir()}/.cache/ms-playwright`; const CHROME = readdirSync(pwDir).filter((d) => d.startsWith("chromium-")).sort().map((d) => `${pwDir}/${d}/chrome-linux64/chrome`).filter(existsSync).pop();
const [url, throttle = "1", shot] = process.argv.slice(2); const port = 9500 + Math.floor(Math.random() * 100);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", `--remote-debugging-port=${port}`, "--window-size=412,900", `--user-data-dir=/tmp/claude-1003/s/137467229855/scratchpad/q/prof${port}`, "about:blank"], { stdio: "ignore" });
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/json/version`); break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.on("open", r)); let id = 0; const waiters = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; waiters.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
let t0 = 0; const T = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5); const reqs = new Map(); const log = []; let tiles = 0, tileBytes = 0, lastTile = 0;
ws.on("message", (m) => { const j = JSON.parse(m); if (j.id && waiters.has(j.id)) { waiters.get(j.id)(j.result); waiters.delete(j.id); return; }
  const p = j.params; if (j.method === "Network.requestWillBeSent") reqs.set(p.requestId, { url: p.request.url, at: Date.now() });
  if (j.method === "Network.loadingFinished") { const r = reqs.get(p.requestId); if (!r) return; const u = r.url.replace(/^https?:\/\/[^/]+/, "").slice(0, 60); if (/tile|\.pbf|\.png|\.webp|glyph|sprite/.test(r.url) && !/ontology\.monster\/(assets|icon|mark)/.test(r.url)) { tiles++; tileBytes += p.encodedDataLength; lastTile = Date.now() - t0; } else log.push(`${T()} s  loaded ${(p.encodedDataLength / 1024).toFixed(0).padStart(5)} KB  ${u}`); }
  if (j.method === "Network.webSocketFrameReceived") { const d = p.response.payloadData; if (d.length > 2000) log.push(`${T()} s  socket  ${(d.length / 1024).toFixed(0).padStart(5)} KB  ${d.slice(0, 60).replace(/\s+/g, " ")}`); }
  if (j.method === "Network.webSocketFrameSent") { const d = p.response.payloadData; const m = d.match(/"name":"([a-z-]+)","payload":(\{[^}]*\})/); if (m) log.push(`${T()} s  SENT    ${m[1]} ${m[2].slice(0, 110)}`); }
  if (j.method === "Network.webSocketCreated") log.push(`${T()} s  socket opened`); });
await send("Network.enable"); await send("Page.enable"); await send("Runtime.enable");
if (throttle === "1") { await send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 }); await send("Emulation.setCPUThrottlingRate", { rate: 4 }); }
await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 900, deviceScaleFactor: 2, mobile: true });
t0 = Date.now(); await send("Page.navigate", { url });
const seen = {}; for (let i = 0; i < 160; i++) { await new Promise((r) => setTimeout(r, 250)); const { result } = await send("Runtime.evaluate", { expression: `JSON.stringify({ text: document.body.innerText.replace(/\\s+/g," ").slice(0, 4000), canvas: !!document.querySelector("canvas"), waiting: !!document.querySelector(".waiting") })` }); let s; try { s = JSON.parse(result.value); } catch { continue; }
  const placed = (s.text.match(/(\d+) placed/) || [])[1]; const mark = (k, msg) => { if (!seen[k]) { seen[k] = 1; log.push(`${T()} s  PAGE    ${msg}`); } };
  if (s.text.length > 20) mark("text", "first words on the page"); if (s.canvas) mark("canvas", "the map's canvas exists"); if (s.waiting) mark("wait", "the waiting line is showing"); const f = (s.text.match(/fetching [^·]+· \d+ s/) || [])[0]; if (f) mark("label", "label: " + f);
  if (placed && +placed > 0) { mark("placed", `${placed} things placed`); if (shot && !seen.shot) { seen.shot = 1; } }
  if (shot && [8, 24].includes(i)) { const { data } = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(shot.replace(".png", `-${i / 4}s.png`), Buffer.from(data, "base64")); }
  if (seen.placed && Date.now() - t0 - lastTile > 3000 && i > 20) break; }
log.push(`${T()} s  map tiles: ${tiles} files, ${(tileBytes / 1024).toFixed(0)} KB, last at ${(lastTile / 1000).toFixed(1)} s`);
console.log(log.sort().join("\n")); ws.close(); chrome.kill();
