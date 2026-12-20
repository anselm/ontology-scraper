#!/usr/bin/env node
// Read a few of a place's documents for facts and print what would be kept, writing nothing: a way to see the reading
// with the model this machine has, on documents the facts step has left to an import.
// Usage: bin/try-place.mjs <place> [how many, default 3]
import "../lib/env.mjs"; import { content, sources, close } from "../lib/store.mjs"; import { place, read } from "../lib/places/index.mjs";
const [id, n = "3"] = process.argv.slice(2); const pl = place(id); if (!pl) { console.error(`no place called ${id}`); process.exit(1); }
const docs = await content.find({ place: id }, { sort: { published: -1 }, limit: 40, projection: { pageHtml: 0, html: 0 } });
const pick = [docs.find((d) => d.text), docs.find((d) => !d.text && /Advisory|Warning|Watch/.test(d.title)), ...docs.filter((d) => !d.text)].filter(Boolean).slice(0, +n);
for (const doc of pick) {
  const src = await sources.get(doc.source, { title: 1, hint: 1 }), t0 = Date.now(), r = await read(pl, doc, src);
  console.log(`\n${doc.title.slice(0, 90)}  [${src?.title}; ${doc.text ? doc.text.length + " chars of text" : "title and summary only"}]\n  ${r.data.relevant ? "concerns the place" : "does not concern the place"}: ${r.data.summary.slice(0, 160)}  (${r.model}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  for (const f of r.rows) console.log(`  - [${f.kind}${f.at ? " " + f.at.toISOString().slice(0, 10) : ""}] ${f.headline || "(no headline)"} | where: ${f.where || "none"} → ${f.placed}${f.lat != null ? ` ${f.placeName} ${f.lat},${f.lon}` : ""} | words found: ${f.quote ? "yes" : "no"}`);
}
await close();
