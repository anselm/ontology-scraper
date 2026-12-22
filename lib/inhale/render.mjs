// A second try for a page that a plain request could not read: it refused (a bot wall, a data-centre address turned
// away), or it came back with almost nothing because its words are put in by script. Firecrawl (api.firecrawl.dev) fetches
// such a page with a browser from addresses that are not turned away, and returns the main text.
//   - FIRECRAWL_API_KEY in the machine's private settings, never in the repository. Without it nothing here runs and no
//     row is touched.
//   - The free allowance is about a thousand pages a month (December 2026), so every request is counted in `state`
//     (`render:<year>-<month>`) and they stop at RENDER_MONTHLY (900) until the month turns.
//   - A PDF costs a credit a page: one hundred-page report took 98 of the month's thousand on the first day. So a PDF is
//     read to its first PDF_PAGES (5) pages only, where the title, the authors and the summary are, and before each
//     request the account's remaining credits are read (a minute's memory); below RENDER_KEEP (60) nothing is asked.
//   - The free plan takes ten page requests a minute, so requests here are at least RENDER_GAP_S (7) seconds apart.
//   - Only the page's address is sent. Use it for pages that are public.
//   - A link is tried once: `tried` on the link (`browser` where this machine's own browser read it, else `firecrawl`),
//     whatever came back. The browser is asked first: see `recover`.
//   - The phase `render` on content (renderOne) goes through documents whose links were left blocked, thin or failed,
//     writes each recovered page into the document's text, and runs before analysis in the worker. A document already
//     analysed gains the text (the question box searches it) but is not analysed again: resolving a document twice would
//     count its things twice.
import { content, state } from "../store.mjs"; import * as pipe from "../pipeline.mjs"; import * as browser from "./browse.mjs"; import { extract, notice } from "./article.mjs";
export const RENDER_VERSION = 1, PHASE = "render"; const CAP = Number(process.env.RENDER_MONTHLY || 900), LOST = ["blocked", "thin", "failed"];
export const on = () => !!process.env.FIRECRAWL_API_KEY;
const month = () => "render:" + new Date().toISOString().slice(0, 7);
export const usedThisMonth = async () => (await state.get(month()))?.n || 0;
const PDF_PAGES = Number(process.env.RENDER_PDF_PAGES || 5), KEEP = Number(process.env.RENDER_KEEP || 60); let credit = { at: 0, left: Infinity }, lastAsk = 0; const GAP_MS = Number(process.env.RENDER_GAP_S || 7) * 1000;
export async function creditsLeft() { if (Date.now() - credit.at < 60e3) return credit.left; try { const r = await fetch("https://api.firecrawl.dev/v2/team/credit-usage", { headers: { authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}` }, signal: AbortSignal.timeout(15000) }); const j = await r.json(); if (typeof j?.data?.remainingCredits === "number") credit = { at: Date.now(), left: j.data.remainingCredits }; } catch {} return credit.left; }
const unavailable = (m) => Object.assign(new Error(m), { unavailable: true });
// render(url) → { title, text }, or null when the page itself gave nothing. Throws `unavailable` when the service cannot be asked.
export async function render(url) {
  if (!on()) throw unavailable("no FIRECRAWL_API_KEY on this machine"); if ((await usedThisMonth()) >= CAP) throw unavailable(`this month's ${CAP} page renders are used`);
  const left = await creditsLeft(); if (left < KEEP) throw unavailable(`${left} Firecrawl credits left, keeping ${KEEP}`);
  const wait = lastAsk + GAP_MS - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); lastAsk = Date.now();
  await state.upsert(month(), { at: new Date() }); await state.modify({ _id: month() }, { $inc: { n: 1 } });
  let r; try { r = await fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", headers: { authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true, timeout: 60000, parsers: [{ type: "pdf", maxPages: PDF_PAGES }] }), signal: AbortSignal.timeout(90000) }); } catch (e) { throw unavailable("firecrawl did not answer: " + e.message); }
  // a site Firecrawl will not fetch at all (403 UNSUPPORTED_SITE: the large social networks) is that page's state, not the service being away
  if (r.status === 403) { const t = await r.text(); if (/UNSUPPORTED_SITE|do not support this site/i.test(t)) return null; throw unavailable(`firecrawl 403: ${t.slice(0, 120)}`); }
  if ([401, 402, 429].includes(r.status) || r.status >= 502) throw unavailable(`firecrawl ${r.status}: ${(await r.text()).slice(0, 120)}`);
  const j = await r.json().catch(() => null); const d = j?.data; if (!j?.success || !d) return null; // the page's own failure: a dead address, a wall even a browser does not pass
  const text = String(d.markdown || "").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^#+\s*/gm, "").replace(/[*_`]{1,3}/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if ((d.metadata?.statusCode || 200) >= 400 || text.length < 300) return null;
  return { title: String(d.metadata?.title || d.metadata?.ogTitle || "").slice(0, 300), text };
}
// raw(url) → the body as the server sent it (a feed's XML), through the same service and under the same counts. For a
// source that refuses this machine's address outright (`through: "firecrawl"` on the source): its feed is asked for this
// way and so is each of its pages. Throws `unavailable` when the service cannot be asked, and an ordinary error when the
// address itself failed.
export async function raw(url) {
  if (!on()) throw unavailable("no FIRECRAWL_API_KEY on this machine"); if ((await usedThisMonth()) >= CAP) throw unavailable(`this month's ${CAP} page renders are used`);
  const left = await creditsLeft(); if (left < KEEP) throw unavailable(`${left} Firecrawl credits left, keeping ${KEEP}`);
  const wait = lastAsk + GAP_MS - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); lastAsk = Date.now();
  await state.upsert(month(), { at: new Date() }); await state.modify({ _id: month() }, { $inc: { n: 1 } });
  let r; try { r = await fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", headers: { authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ url, formats: ["rawHtml"], timeout: 60000 }), signal: AbortSignal.timeout(90000) }); } catch (e) { throw unavailable("firecrawl did not answer: " + e.message); }
  if (r.status === 403) { const t = await r.text(); if (/UNSUPPORTED_SITE|do not support this site/i.test(t)) throw new Error("through firecrawl: a site it does not fetch"); throw unavailable(`firecrawl 403: ${t.slice(0, 120)}`); }
  if ([401, 402, 429].includes(r.status) || r.status >= 502) throw unavailable(`firecrawl ${r.status}: ${(await r.text()).slice(0, 120)}`);
  const j = await r.json().catch(() => null); const d = j?.data; if (!j?.success || !d?.rawHtml || (d.metadata?.statusCode || 200) >= 400) throw new Error(`through firecrawl: HTTP ${d?.metadata?.statusCode || "?"}`);
  return d.rawHtml;
}
// recover(url) → { title, text, how }: a lost page is asked for by the browser on this machine first, which costs nothing
// and has no allowance (lib/inhale/browse.mjs), and through Firecrawl only when that could not read it. A PDF goes
// straight to Firecrawl. null and `unavailable` as for render.
export async function recover(url) {
  if (!/\.pdf($|[?#])/i.test(url) && (await browser.on()) && browser.room() && !browser.leftAlone(url) && !browser.resting(url)) {
    try { const p = await browser.browse(url), a = p ? await extract(p.html, p.finalUrl, "") : null, text = a?.text?.length >= 400 ? a.text : p?.text?.length >= 600 && !a?.walled && !notice(p.text) ? p.text : "";
      browser.note(url, !!text || !!a?.walled); if (text) return { title: a?.title || "", text, how: "browser" }; } catch {}
  }
  const p = await render(url); return p ? { ...p, how: "firecrawl" } : null;
}
// for the extract step: try one lost link; returns the link as it now stands and the text to add, never throws
export async function retry(link) {
  if (!on() || !LOST.includes(link.state) || link.tried) return { link, text: "" };
  try { const p = await recover(link.url); return p ? { link: { ...link, state: "read", how: p.how, tried: p.how, title: p.title || link.title || "" }, text: p.text } : { link: { ...link, tried: "firecrawl" }, text: "" }; } catch { return { link, text: "" }; } // unavailable: the link stays untried for the phase to pick up later
}
export const pageBlock = (l, text) => `\nLINKED PAGE: ${l.title || ""} (${l.url})\n${text.trim()}`;
let queue = [], looked = 0;
export async function renderOne(log = () => {}) {
  if (!on()) return false;
  // candidates are found through the index on the links' states: only documents with a lost link are read
  if (!queue.length) { if (Date.now() - looked < 10 * 60e3) return false; looked = Date.now(); queue = (await content.find({ "links.state": { $in: LOST }, "phases.render.status": { $ne: "done" } }, { projection: { _id: 1, links: 1, "phases.extract.status": 1 }, limit: 400 })).filter((d) => d.phases?.extract?.status === "done" && (d.links || []).some((l) => LOST.includes(l.state) && !l.tried)).map((d) => d._id); if (!queue.length) return false; }
  const doc = await pipe.claim("content", PHASE, RENDER_VERSION, { _id: queue.shift(), text: { $exists: true } }); if (!doc) return true;
  try {
    const links = [...(doc.links || [])]; let text = doc.text, got = 0, asked = 0;
    for (let i = 0; i < links.length && asked < 3; i++) { const l = links[i]; if (!LOST.includes(l.state) || l.tried) continue; asked++; const p = await recover(l.url); links[i] = p ? { ...l, state: "read", how: p.how, tried: p.how, title: p.title || l.title || "" } : { ...l, tried: "firecrawl" };
      if (p) { got++; const stub = new RegExp("\\nLINKED PAGE, not read:[^\\n]*\\(" + l.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\)"); text = (text.replace(stub, "") + "\n" + pageBlock(links[i], p.text)).slice(0, 60000); } }
    await pipe.done("content", PHASE, doc._id, RENDER_VERSION, { text, links }); log(`${doc._id.slice(0, 8)} render: ${got} of ${asked} lost pages recovered: ${doc.title.slice(0, 60)}`);
  } catch (e) { if (e.unavailable) { await pipe.release("content", PHASE, doc._id); queue = []; log("page renders paused: " + e.message); return false; } await pipe.fail("content", PHASE, doc._id, e); log(`${doc._id.slice(0, 8)} render failed: ${e.message}`); }
  return true;
}
