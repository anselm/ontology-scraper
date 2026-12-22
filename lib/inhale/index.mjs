// The inhale phases. `poll` walks the sources whose next poll is due, fetches each feed once, inserts items it has not
// seen (the hash is the id, so a duplicate insert is a no-op) and writes back the poll state. `extract` claims content
// rows that have no text yet, fetches the page and extracts the body; the feed's own content is the fallback when the
// page refuses us. Bodies stay in the database and are never served.
import { sources, content } from "../store.mjs"; import * as browser from "./browse.mjs"; import { keep, kept } from "./kept.mjs"; import { fetchFeed } from "./feed.mjs"; import { fetchPage, extract, notice } from "./article.mjs"; import * as pipe from "../pipeline.mjs"; import * as schedule from "../sources/schedule.mjs"; import { pollX, nextPoll, extractPost } from "./x.mjs"; import { render, on as canRender } from "./render.mjs"; import { fetchFx } from "./fxtwitter.mjs"; import { MEDIA, pollMedia } from "../places/media.mjs";
// A source of a place stamps its documents with the place. A source that gives all there is (`whole`: a search's headlines, a
// notice, a post) has no page worth fetching: its documents arrive with extraction settled, and are read from title and summary.
export const stamp = (s, it) => ({ ...it, ...(s.place ? { place: s.place } : {}), ...(s.through ? { through: s.through } : {}), ...(s.fresh ? { fresh: true } : {}), phases: s.whole ? { extract: { status: "skipped", version: EXTRACT_VERSION, at: new Date(), error: "the source gives all there is; no page is fetched" } } : {} });
export const EXTRACT_VERSION = 1; const UNANSWERED_MAX = 5;
export async function poll({ limit = 20, log = () => {} } = {}) {
  const due = await sources.find({ status: "active", "poll.next": { $lte: new Date() } }, { sort: { "poll.next": 1 }, limit });
  let added = 0;
  for (const s of due) {
    // an account on X is not a feed: its own reader, a fixed six hours, and its mark kept on the source. No key on this machine: left alone.
    if (s.kind === "x") { try { const r = await pollX(s, log); await sources.update(s._id, { poll: nextPoll(s), "x.since": r.since || s.x?.since || null, "stats.items": (s.stats?.items || 0) + r.added, ...(r.added ? { "stats.lastItemAt": new Date() } : {}) }); added += r.added; } catch (e) { await sources.update(s._id, { poll: nextPoll(s, String(e.message).slice(0, 200)) }); if (!e.nokey) log(`${s._id}: ${e.message}`); } continue; }
    if (s.kind === "fxtwitter") { try { const items = await fetchFx(s); const n = await content.insertMany(items.map((it) => stamp({ ...s, whole: true }, it))); const poll = schedule.next(s, { itemDates: items.map((i) => i.published) }); poll.last = new Date(); poll.lastError = ""; await sources.update(s._id, { poll, "stats.items": (s.stats?.items || 0) + n, ...(n ? { "stats.lastItemAt": new Date() } : {}) }); added += n; log(`${s._id}: ${items.length} posts, ${n} new; next in ${Math.round(poll.interval / 60)}m`); }
      catch (e) { const poll = schedule.next(s, { failed: true }); poll.lastError = String(e.message || e).slice(0, 200); poll.last = new Date(); await sources.update(s._id, { poll }); log(`${s._id}: ${poll.lastError} (failure ${poll.failures})`); } continue; }
    // a sighting, a photograph or a landmark is not a document: it has its own point and picture, nothing is read from it, and it is kept apart
    if (MEDIA[s.kind]) { const every = s.every || 21600, at = new Date(); try { const r = await pollMedia(s); await sources.update(s._id, { poll: { ...(s.poll || {}), interval: every, next: new Date(+at + every * 1000), last: at, lastError: "", failures: 0 }, "stats.items": (s.stats?.items || 0) + r.added, ...(r.added ? { "stats.lastItemAt": at } : {}) }); log(`${s._id}: ${r.seen} seen, ${r.added} new; next in ${Math.round(every / 3600)}h`); }
      catch (e) { const failures = (s.poll?.failures || 0) + 1; await sources.update(s._id, { poll: { ...(s.poll || {}), interval: every, next: new Date(+at + Math.min(every, 3600 * 2 ** Math.min(failures, 5)) * 1000), last: at, lastError: String(e.message || e).slice(0, 200), failures } }); log(`${s._id}: ${String(e.message || e).slice(0, 140)} (failure ${failures})`); } continue; }
    if (schedule.stopped(s.poll)) { await sources.update(s._id, { status: "paused", "poll.lastError": "stopped after 3 parse errors" }); continue; }
    try {
      const r = await fetchFeed(s);
      if (r.parseError) { await sources.update(s._id, { poll: { ...schedule.next(s, { parseError: true }), etag: r.etag, lastModified: r.lastModified, lastError: "parse: " + r.parseError, last: new Date() } }); log(`${s._id}: parse error ${r.parseError}`); continue; }
      // a wide feed read for one place (a regional paper) keeps only the entries whose title or opening match the source's `filter`
      const want = s.filter ? r.items.filter((it) => new RegExp(s.filter, "i").test(`${it.title} ${it.summary}`)) : r.items;
      const n = r.status === 304 ? 0 : await content.insertMany(want.map((it) => stamp(s, it)));
      const dates = r.items.filter((i) => i.dateClaimed).map((i) => i.published);
      const poll = schedule.next(s, { itemDates: dates.length ? dates : [] }); poll.etag = r.etag; poll.lastModified = r.lastModified; poll.last = new Date(); poll.lastError = "";
      if (r.status === 304) poll.lambda = s.poll.lambda; // nothing new says nothing about the rate
      await sources.update(s._id, { poll, "stats.items": (s.stats?.items || 0) + n, ...(n ? { "stats.lastItemAt": new Date() } : {}), ...(r.feedTitle && !s.title ? { title: r.feedTitle } : {}) });
      added += n; log(`${s._id}: ${r.status === 304 ? "not modified" : `${r.items.length} items${s.filter ? `, ${want.length} matching` : ""}, ${n} new`}; next in ${Math.round(poll.interval / 60)}m`);
    } catch (e) { const poll = schedule.next(s, { failed: true }); poll.lastError = String(e.message || e).slice(0, 200); poll.last = new Date(); await sources.update(s._id, { poll }); log(`${s._id}: ${poll.lastError} (failure ${poll.failures})`); }
  }
  return { polled: due.length, added };
}
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } }, plainFails = new Map();
export async function extractOne(log = () => {}) {
  const doc = await pipe.claim("content", "extract", EXTRACT_VERSION, { present: true });
  if (!doc) return false;
  try {
    if (doc.post && !doc.text) { const r = await extractPost(doc, log); await pipe.done("content", "extract", doc._id, EXTRACT_VERSION, { text: r.text, links: r.links, extractor: "post" }); return true; }
    let html = doc.pageHtml || (await kept(doc._id)), title = ""; // the page as it was fetched, when this document was read before
    // a document of a source that refuses this machine's address: its page is read through Firecrawl. When that cannot be asked
    // (no credits, no answer) the document is left as it is, to be tried again when its lease runs out: that is not the document's failing.
    if (!html && !doc.text && doc.through === "firecrawl" && doc.url) {
      let p = null; try { p = await render(doc.url); } catch (e) { if (e.unavailable) { await content.modify({ _id: doc._id }, { $inc: { "phases.extract.attempt": -1 } }); log(`${doc._id.slice(0, 8)} waits: ${e.message}`); return true; } }
      if (p?.text?.length >= 200) { await pipe.done("content", "extract", doc._id, EXTRACT_VERSION, { text: p.text.slice(0, 60000), extractor: "firecrawl", ...(p.title && !doc.title ? { title: p.title } : {}) }); log(`${doc._id.slice(0, 8)} extracted ${p.text.length} chars via firecrawl: ${doc.title.slice(0, 60)}`); return true; }
    }
    const host = hostOf(doc.url), straight = doc.through === "browser" || ((plainFails.get(host) || 0) >= 2 && (await browser.on())); // a host that has twice needed the browser is not kept waiting on a plain request first
    if (!html && doc.url && !straight) { try { ({ html } = await fetchPage(doc.url)); } catch (e) { log(`${doc._id.slice(0, 8)} ${doc.url}: ${e.message}; using feed content`); } }
    let r = await extract(html, doc.url, doc.html);
    // A page the plain request could not read, or whose feed summary is all there is of it, is asked for once more by the
    // browser on this machine, where there is one (lib/inhale/browse.mjs). When this round's share of the browser is used
    // the document waits for the next, as it is: that is not the document's failing.
    const thin = !r.text || r.text.length < 200 || (r.extractor === "feed-content" && r.text.length < 1000);
    // a document whose source is read through the browser waits while there is no browser: that is the machine's state
    if (thin && doc.through === "browser" && !(await browser.on())) { await content.modify({ _id: doc._id }, { $inc: { "phases.extract.attempt": -1 } }); log(`${doc._id.slice(0, 8)} waits: no browser on this machine`); return true; }
    // (a page already known to be behind a wall is not asked for again: the browser sees the same wall)
    if (thin && !r.walled && doc.url && !/\.pdf($|[?#])/i.test(doc.url) && (await browser.on()) && !browser.leftAlone(doc.url)) {
      // no room this round, or its site is being rested after giving no answer: the document waits as it is
      if (!browser.room() || browser.resting(doc.url)) { await content.modify({ _id: doc._id }, { $inc: { "phases.extract.attempt": -1 } }); return true; }
      try { const p = await browser.browse(doc.url), b = p ? await extract(p.html, p.finalUrl, "") : null;
        const got = b?.text?.length >= 400 ? { text: b.text, title: b.title, extractor: `${b.extractor}+browser` } : p?.text?.length >= 600 && !b?.walled && !notice(p.text) ? { text: p.text, title: "", extractor: "browser" } : null;
        browser.note(doc.url, !!got || !!b?.walled); if (b?.walled) r.walled = true; // a page behind a wall is that page's answer, not a site that yields nothing if (got && got.text.length > (r.text?.length || 0)) { r = got; html = p.html; plainFails.set(host, (plainFails.get(host) || 0) + 1); }
      } catch (e) {
        // Nothing came back (the connection failed, the site stalled or said to slow down). That is not known to be the page's
        // doing, so the document waits and is tried again; only a page that has gone unanswered on five separate tries is set
        // aside, and under its own reason, so that it can be told from a page that was read and found empty.
        if (e.noAnswer) { const n = (doc.phases?.extract?.unanswered || 0) + 1; log(`${doc._id.slice(0, 8)} waits (${n}): ${host}: ${e.message}`);
          if (n >= UNANSWERED_MAX && !(r.text?.length >= 200)) { await content.modify({ _id: doc._id }, { $set: { "phases.extract.unanswered": n } }); await pipe.skip("content", "extract", doc._id, EXTRACT_VERSION, `no answer from the site on ${n} tries`); return true; }
          if (n < UNANSWERED_MAX) { await content.modify({ _id: doc._id }, { $inc: { "phases.extract.attempt": -1, "phases.extract.unanswered": 1 } }); return true; } }
        else if (!e.unavailable) log(`${doc._id.slice(0, 8)} browser: ${String(e.message).split("\n")[0].slice(0, 120)}`); }
    }
    // a link someone added by hand is worth a second try through a browser elsewhere; a feed's item is not (there are thousands, and the feed gave a summary)
    if ((!r.text || r.text.length < 200) && doc.source === "added" && doc.url && canRender()) { try { const p = await render(doc.url); if (p) r = { text: p.text, title: p.title, extractor: "firecrawl" }; } catch (e) { log(`${doc._id.slice(0, 8)} no second try: ${e.message}`); } }
    if (!r.text || r.text.length < 200) { if (html && r.walled) await keep(doc._id, html); await pipe.skip("content", "extract", doc._id, EXTRACT_VERSION, r.walled ? "behind a wall, and the feed gives no text" : "no usable text"); return true; }
    // the page is kept beside the document, never in it (lib/inhale/kept.mjs): the document's row stays small enough to read
    if (html) await keep(doc._id, html);
    await pipe.done("content", "extract", doc._id, EXTRACT_VERSION, { text: r.text.slice(0, 60000), extractor: r.extractor, ...(r.title && !doc.title ? { title: r.title } : {}) });
    if (doc.pageHtml) await content.update(doc._id, {}, { pageHtml: "" });
    log(`${doc._id.slice(0, 8)} extracted ${r.text.length} chars via ${r.extractor}: ${doc.title.slice(0, 60)}`);
  } catch (e) { await pipe.fail("content", "extract", doc._id, e); log(`${doc._id.slice(0, 8)} extract failed: ${e.message}`); }
  return true;
}
