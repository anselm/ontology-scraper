#!/usr/bin/env node
// Move every stored page out of its document's row into `pages` (lib/inhale/kept.mjs). Safe to stop and run again: a
// document is done when its row no longer has `pageHtml`, and the page is written before the field is removed.
// It walks the documents by id, a few at a time with a pause, so the database is never asked for much at once.
//   bin/move-pages.mjs [--batch 20] [--pause-ms 150] [--limit 0]
import "../lib/env.mjs"; import { content, close } from "../lib/store.mjs"; import { keep, kept } from "../lib/inhale/kept.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BATCH = Number(arg("--batch", 20)), PAUSE = Number(arg("--pause-ms", 150)), LIMIT = Number(arg("--limit", 0));
let last = "", moved = 0, chars = 0, t0 = Date.now();
for (;;) {
  const docs = await content.find({ _id: { $gt: last }, pageHtml: { $exists: true } }, { sort: { _id: 1 }, limit: BATCH, projection: { pageHtml: 1 } });
  if (!docs.length) break;
  for (const d of docs) {
    if (typeof d.pageHtml === "string" && d.pageHtml) { await keep(d._id, d.pageHtml); const back = await kept(d._id); if (back !== Buffer.from(d.pageHtml.slice(0, 4e6), "utf8").toString("utf8")) throw new Error(`${d._id}: the kept page does not read back as it was written; nothing removed`); chars += d.pageHtml.length; }
    await content.update(d._id, {}, { pageHtml: "" }); moved++; last = d._id;
  }
  if (moved % 500 < BATCH) console.log(`${moved} moved, ${(chars / 1048576).toFixed(0)} MB of pages, ${Math.round((Date.now() - t0) / 1000)}s`);
  if (LIMIT && moved >= LIMIT) break;
  await new Promise((r) => setTimeout(r, PAUSE));
}
console.log(`${moved} documents' pages moved (${(chars / 1048576).toFixed(0)} MB) in ${Math.round((Date.now() - t0) / 1000)}s`);
await close();
