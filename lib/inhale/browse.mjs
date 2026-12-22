// A third way to read a page: a browser of our own, without a window, on this machine. A plain request fails on a page
// whose words are put in by script, on one that wants a cookie kept between two requests (nature.com), and on a site
// that leaves an unfamiliar client waiting until it gives up (npr.org). A browser passes all three, costs nothing a
// page and has no monthly allowance, which Firecrawl has (lib/inhale/render.mjs).
//
// What it does not do: it asks from this machine's own address, so a site that turns the address away, or puts up a
// challenge for anything automatic (science.org answers it 403), still refuses it. Those stay with Firecrawl or unread.
// Cortes Currents, which answers a plain client 403, turned out to answer the browser from here: a source may carry
// `through: "browser"`, and then its feed and its pages are asked for this way and never by a plain request.
//
//   - Chromium through playwright-core. The browser itself is not an npm package: deploy/deploy.sh fetches it
//     (`npx playwright-core install chromium-headless-shell`). Where there is none, `on()` is false and nothing changes.
//   - One page at a time. Pictures, video and fonts are not fetched. The browser is started when first needed and
//     closed after a minute unused: this machine also holds the database, and memory has run out on it before.
//   - It says it is Chrome on Linux, as it is, without the word "Headless".
//   - BROWSE=0 in the machine's settings turns it off. BROWSE_PER_TICK (20) bounds how many pages a round may ask for.
//   - A host where it found nothing three times running is left alone for six hours.
import { existsSync } from "node:fs";
let pw = null, browser = null, idle = null, busy = Promise.resolve(), checked = null; const cold = new Map(), quiet = new Map();
const TIMEOUT = Number(process.env.BROWSE_TIMEOUT_S || 25) * 1000, IDLE_MS = 60e3, COLD_MS = 6 * 3600e3, QUIET_MS = 20 * 60e3;
export const PER_TICK = Number(process.env.BROWSE_PER_TICK || 20); let used = 0;
export const newTick = () => { used = 0; };
export const room = () => used < PER_TICK;
/// Whether there is a browser on this machine. Looked up once.
export async function on() {
  if (checked != null) return checked; if (process.env.BROWSE === "0") return (checked = false);
  // the library being here does not prove the browser is: the first page asked for finds that out, and a browser that
  // does not start turns this off for the life of the process
  try { pw = await import("playwright-core"); checked = !process.env.BROWSE_EXECUTABLE || existsSync(process.env.BROWSE_EXECUTABLE); } catch { checked = false; }
  return checked;
}
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
/// A host that has answered three times running with a refusal or a page with nothing in it, within the last six hours.
export const leftAlone = (url) => { const c = cold.get(hostOf(url)); return !!c && c.n >= 3 && Date.now() - c.at < COLD_MS; };
/// Say how a try went, so that a host that never yields is not asked page after page.
export function note(url, ok) { const h = hostOf(url); quiet.delete(h); if (ok) cold.delete(h); else { const c = cold.get(h) || { n: 0, at: 0 }; cold.set(h, { n: c.n + 1, at: Date.now() }); } }
/// A host that gave no answer three times running (a connection that failed or stalled, a server error, a "slow down") is
/// rested for twenty minutes and then tried once. No answer says nothing about a page: it may be the site's bad hour or
/// this machine's own network, so a document waits for it and is never set aside for it. On 22 December 2026 a minute
/// without a network was counted against three sites as if they had refused, and 461 documents were set aside unread.
export const resting = (url) => { const c = quiet.get(hostOf(url)); return !!c && c.n >= 3 && Date.now() - c.at < QUIET_MS; };
const unanswered = (url, why) => { const h = hostOf(url), c = quiet.get(h) || { n: 0, at: 0 }; quiet.set(h, { n: c.n + 1, at: Date.now() }); return Object.assign(new Error("no answer: " + String(why).split("\n")[0].slice(0, 100)), { noAnswer: true }); };
async function open() {
  if (browser?.isConnected()) return browser;
  browser = await pw.chromium.launch({ headless: true, ...(process.env.BROWSE_EXECUTABLE ? { executablePath: process.env.BROWSE_EXECUTABLE } : {}), args: ["--disable-dev-shm-usage", "--disable-gpu", "--js-flags=--max-old-space-size=256"] });
  return browser;
}
export async function close() { clearTimeout(idle); const b = browser; browser = null; try { await b?.close(); } catch {} }
/// browse(url) -> { html, text, status, finalUrl }: the page as the browser built it, and the words of its <article> or
/// <main> as a reader would see them. null when the site answered with a refusal (401, 403, 404, 410 and the like).
/// Throws `unavailable` when the browser could not be started, and `noAnswer` when nothing came back (the connection
/// failed or timed out, a 429, a server error): neither is the page's state.
export function browse(url) { const run = busy.then(() => one(url)); busy = run.catch(() => {}); return run; }
/// raw(url) -> the body as the server sent it to the browser (a feed's XML), for a source that answers a browser and not
/// a plain client (`through: "browser"` on the source). Throws `unavailable` as browse does, and an ordinary error when
/// the address itself failed.
export function raw(url) { const run = busy.then(() => one(url, true)); busy = run.catch(() => {}); return run; }
async function one(url, asSent = false) {
  if (!(await on())) throw Object.assign(new Error("no browser on this machine"), { unavailable: true });
  clearTimeout(idle); used++; let b; try { b = await open(); } catch (e) { checked = false; throw Object.assign(new Error("the browser did not start: " + String(e.message).split("\n")[0]), { unavailable: true }); }
  const major = b.version().split(".")[0];
  const ctx = await b.newContext({ userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`, locale: "en-US", viewport: { width: 1280, height: 900 }, javaScriptEnabled: true, acceptDownloads: false });
  try {
    await ctx.route("**/*", (r) => (["image", "media", "font"].includes(r.request().resourceType()) ? r.abort() : r.continue()));
    const page = await ctx.newPage(); let res = null;
    try { res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: TIMEOUT }); } catch (e) { if (asSent) throw new Error("through the browser: " + String(e.message).split("\n")[0].slice(0, 100)); throw unanswered(url, e.message); }
    const status = res?.status() || 0; if (asSent) { if (!res || status >= 400) throw new Error(`through the browser: HTTP ${status || "?"}`); return await res.text(); }
    if (!res || status === 429 || status >= 500) throw unanswered(url, `HTTP ${status || "?"}`);
    if (status >= 400) return null;
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); // a page that never goes quiet is read as it stands
    const html = (await page.content()).slice(0, 2_000_000);
    const text = await page.evaluate(() => { const el = document.querySelector("article") || document.querySelector("main, [role=main]"); return el ? el.innerText : ""; }).catch(() => "");
    return { html, text: String(text || "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim(), status, finalUrl: page.url() };
  } finally { await ctx.close().catch(() => {}); idle = setTimeout(close, IDLE_MS); idle.unref?.(); }
}
