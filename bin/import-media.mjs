#!/usr/bin/env node
// Bring across what an island page had gathered for itself before this service took that over (20 December 2026): its
// sightings, photographs, landmarks and posts. News items are not brought: their facts came from the inhaler.
// The file is one item a line, as the island's own store held them:
//   { source: { adapter, url, author }, content: { title, summary, image, link, publishedAt }, geo: { lat, lon, place, method }, meta: { topics }, fetchedAt }
// A point the island page had made up (method `scatter`) or guessed with a model is dropped; one from its source or its list of names is kept.
// Usage: bin/import-media.mjs <place> <file.jsonl>      Safe to run again.
import "../lib/env.mjs"; import { readFileSync } from "node:fs"; import { close } from "../lib/store.mjs"; import { place } from "../lib/places/index.mjs"; import { row, keep } from "../lib/places/media.mjs";
const [id, file] = process.argv.slice(2); const pl = place(id); if (!pl || !file) { console.error("usage: bin/import-media.mjs <place> <file.jsonl>"); process.exit(1); }
const KIND = { inaturalist: "sighting", flickr: "photo", openverse: "photo", commons: "photo", wikipedia: "landmark", osm: "landmark", mastodon: "post" };
const out = [], left = {}; let n = 0;
for (const line of readFileSync(file, "utf8").split("\n")) { if (!line.trim()) continue; n++; const it = JSON.parse(line), via = String(it.source?.adapter || "").split(":")[0], kind = KIND[via];
  if (!kind) { left[via] = (left[via] || 0) + 1; continue; }
  const real = it.geo && ["exact", "gazetteer"].includes(it.geo.method), d = it.content?.publishedAt ? new Date(it.content.publishedAt) : null;
  const r = row(pl, { kind, title: it.content?.title, url: it.content?.link || it.source?.url, summary: it.content?.summary, image: it.content?.image, author: it.source?.author, lat: real ? it.geo.lat : undefined, lon: real ? it.geo.lon : undefined, placeName: real ? it.geo.place : null,
    topics: it.meta?.topics || [], published: d && !isNaN(d) ? d : null }, { via, source: `${id}-${via}`, imported: "island" });
  if (r) { if (real && it.geo.method === "gazetteer") r.placed = "name"; out.push(r); } else left.outside = (left.outside || 0) + 1; }
const added = await keep(out);
console.log(`${id}: ${n} items in the file, ${out.length} kept (${added} new); left out: ${JSON.stringify(left)}`);
await close();
