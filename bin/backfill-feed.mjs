#!/usr/bin/env node
// Read a feed's older pages once (WordPress: ?paged=2, 3, ...), so that a source added today starts with some months
// behind it. One request a page, three seconds apart. Entries already held are left alone; new ones go through the
// pipeline like any other. A document published before its place's `since` is not read for facts (those were imported).
// Usage: bin/backfill-feed.mjs <source id> <first page> <last page>
import "../lib/env.mjs"; import { sources, content, close } from "../lib/store.mjs"; import { fetchFeed } from "../lib/inhale/feed.mjs"; import { stamp } from "../lib/inhale/index.mjs";
const [id, a = "2", b = "2"] = process.argv.slice(2); const s = await sources.get(id); if (!s) { console.error(`no source called ${id}`); process.exit(1); }
let total = 0;
for (let p = +a; p <= +b; p++) {
  let r; try { r = await fetchFeed({ ...s, url: s.url + (s.url.includes("?") ? "&" : "?") + "paged=" + p, poll: {} }); } catch (e) { console.log(`page ${p}: ${e.message}; stopping`); break; }
  if (r.parseError || !r.items.length) { console.log(`page ${p}: nothing; stopping`); break; }
  const want = s.filter ? r.items.filter((it) => new RegExp(s.filter, "i").test(`${it.title} ${it.summary}`)) : r.items;
  const n = await content.insertMany(want.map((it) => stamp(s, it))); total += n;
  console.log(`page ${p}: ${r.items.length} entries, ${n} new, back to ${r.items.map((i) => i.published).sort((x, y) => x - y)[0].toISOString().slice(0, 10)}`);
  await new Promise((res) => setTimeout(res, 3000));
}
if (total) await sources.update(id, { "stats.items": (s.stats?.items || 0) + total });
console.log(`${id}: ${total} added`); await close();
