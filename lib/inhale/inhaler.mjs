// Intake through the inhaler (github.com/anselm/inhaler, inhaler.exe.xyz): the house's one reader of public news. Since
// 2026-12-18 it polls this project's feeds as its `world` beat and follows each article to its page; this module takes
// what it has collected and writes the same content rows the feed poller wrote, so every later phase is unchanged.
// A row gets the id the poller would have given it (source id and the feed's own key), and an item whose address is
// already here is left alone, so the changeover makes no duplicates. Where the inhaler read the article's page, its words
// arrive with the row and the extract phase is already done; where it could not, the row arrives without them and the
// extract phase fetches the page itself, as before.
// Settings: INHALER_URL (unset: this module does nothing and the feeds are polled here), INHALER_BEAT (world), INHALER_KEY
// (the inhaler gives article text only to a reader with a key). The place reached is kept in `state` under "inhaler".
import { createHash } from "node:crypto"; import { sources, content, state } from "../store.mjs"; import { USER_AGENT } from "../env.mjs";
const BASE = (process.env.INHALER_URL || "").replace(/\/$/, ""), BEAT = process.env.INHALER_BEAT || "world", KEY = process.env.INHALER_KEY || "";
const EVERY_S = 600, OVERLAP_S = 6 * 3600, TRUST_S = 6 * 3600; // an item appears once its page has had its answer, which can be rounds after it was fetched: look back over the overlap each time
const sha = (s) => createHash("sha256").update(s).digest("hex");
const get = async (path, keyed = false) => { const r = await fetch(BASE + path, { headers: { "user-agent": USER_AGENT, accept: "application/json", ...(keyed && KEY ? { authorization: `Bearer ${KEY}` } : {}) }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`inhaler ${path.split("?")[0]}: HTTP ${r.status}`); return r.json(); };
export const on = () => !!BASE;
// true while the inhaler has answered recently: the sources it carries are then not polled here. When it has been silent for six hours they are polled here again, until it returns.
export async function trusted() { if (!on()) return false; const st = await state.get("inhaler"); return !!st?.lastOk && Date.now() - new Date(st.lastOk) < TRUST_S * 1000; }
export async function take({ log = () => {}, extractVersion = 1, force = false } = {}) {
  if (!on()) return null;
  const st = (await state.get("inhaler")) || {}; if (!force && st.lastTry && Date.now() - new Date(st.lastTry) < EVERY_S * 1000) return null;
  await state.upsert("inhaler", { lastTry: new Date() });
  try {
    // which of this project's sources the inhaler carries: matched by the feed's address
    const mine = new Map((await sources.find({})).map((s) => [s.url, s])), carried = new Set((await get(`/beats/${BEAT}/sources`)).map((s) => s.url));
    for (const s of mine.values()) { const via = carried.has(s.url) ? "inhaler" : ""; if ((s.via || "") !== via) await sources.update(s._id, { via }); }
    const since = st.cursor ? st.cursor - OVERLAP_S : Math.floor(Date.now() / 1000) - OVERLAP_S;
    const list = await get(`/beats/${BEAT}/items?fetched_since=${since}&followed=1&limit=2000`);
    let added = 0, withText = 0, cursor = st.cursor || 0; const per = new Map();
    for (const it of list) {
      cursor = Math.max(cursor, it.fetched || 0);
      const s = mine.get(it.source_url); if (!s || s.status !== "active" || !it.key) continue;
      const _id = sha(s._id + ":" + it.key);
      if (await content.one({ _id }, { _id: 1 })) continue; if (it.url && (await content.one({ url: it.url }, { _id: 1 }))) continue;
      const whole = await get(`/beats/${BEAT}/items/${it.id}`, true), page = (whole.pages || []).find((p) => p.state === "read" && p.text?.length >= 400), now = new Date();
      await content.insertMany([{ _id, source: s._id, url: it.url || "", title: (it.title || "").trim(), author: it.author || "", published: it.published ? new Date(it.published * 1000) : now, dateClaimed: !!it.published,
        summary: (whole.text || it.excerpt || "").slice(0, 2000), html: whole.text || "", fetched: now, present: true, gone: false, feedKey: it.key, inhaler: { id: it.id, page: (whole.pages || [])[0]?.state || "none" },
        ...(page ? { text: page.text.slice(0, 60000), extractor: "inhaler", phases: { extract: { status: "done", version: extractVersion, at: now, attempt: 0, error: "" } } } : { phases: {} }) }]);
      added++; if (page) withText++; per.set(s._id, (per.get(s._id) || 0) + 1);
    }
    for (const [id, n] of per) { const s = [...mine.values()].find((x) => x._id === id); await sources.update(id, { "stats.items": (s.stats?.items || 0) + n, "stats.lastItemAt": new Date(), "poll.last": new Date(), "poll.lastError": "" }); }
    await state.upsert("inhaler", { cursor, lastOk: new Date(), lastError: "", lastAdded: added });
    if (added || force) log(`inhaler: ${list.length} listed, ${added} new (${withText} with the article's text, ${added - withText} to be fetched here)`);
    return { listed: list.length, added, withText };
  } catch (e) { await state.upsert("inhaler", { lastError: String(e.message || e).slice(0, 200) }); log(`inhaler: ${e.message}; nothing taken this time`); return { error: e.message }; }
}
