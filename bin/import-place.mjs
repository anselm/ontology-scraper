#!/usr/bin/env node
// Bring a place's facts and issues across from the inhaler (github.com/anselm/inhaler), which read the place before this
// service did. Read-only on the inhaler; safe to run again (a fact keeps the inhaler's id and is written over).
// Usage: bin/import-place.mjs <place> [inhaler address, default https://inhaler.exe.xyz]
import "../lib/env.mjs"; import { facts, issues, state, close } from "../lib/store.mjs"; import { place } from "../lib/places/index.mjs";
const [id, from = "https://inhaler.exe.xyz"] = process.argv.slice(2); const pl = place(id); if (!pl) { console.error(`no place called ${id} in config/places`); process.exit(1); }
const get = async (path) => { const r = await fetch(from + path, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); };
const when = (s) => (s ? new Date(s * 1000) : null);
// a point well outside the place's box is not kept: the inhaler pinned a few bay-wide warnings in the East Bay
const [S, W, N, E] = pl.bbox || [-90, -180, 90, 180], M = 0.02, inside = (f) => f.lat != null && f.lat >= S - M && f.lat <= N + M && f.lon >= W - M && f.lon <= E + M;
const row = (f) => ({ place: id, doc: null, kind: f.kind || "other", headline: f.headline || null, claim: f.claim, when: f.when_text || null, at: when(f.at), where: f.where_text || null, who: f.who || [], quantity: f.quantity || null, quote: f.quote || null,
  lat: inside(f) ? f.lat : null, lon: inside(f) ? f.lon : null, placeName: f.lat != null && !inside(f) ? null : f.place || null, placed: f.lat != null && !inside(f) ? "none" : f.place_how || "none", url: f.url || "", title: f.title || "", published: when(f.published) || new Date(), source: f.source || "", read: null, model: null, imported: "inhaler" });
const all = await get(`/beats/${id}/facts?limit=5000`), list = await get(`/beats/${id}/issues`);
const seen = new Map(all.map((f) => [f.id, f])); for (const x of list) for (const f of x.facts || []) if (!seen.has(f.id)) seen.set(f.id, f);
for (const f of seen.values()) await facts.upsert(f.id, row(f));
const at = (x) => (x.facts || []).map((f) => f.at || f.published).filter(Boolean);
await issues.upsert(id, { place: id, at: new Date(), model: "the inhaler's reading", imported: "inhaler", from: all.length,
  list: list.map((x) => ({ title: x.title, summary: x.summary, facts: (x.facts || []).map((f) => f.id), first: at(x).length ? when(Math.min(...at(x))) : null, last: at(x).length ? when(Math.max(...at(x))) : null })) });
// the inhaler's issues stand for a day; then this service reads its own
await state.upsert(`issues:${id}`, { tried: new Date(), ok: true });
console.log(`${id}: ${seen.size} facts (${[...seen.values()].filter(inside).length} with a point inside the place, ${[...seen.values()].filter((f) => f.lat != null && !inside(f)).length} points outside it dropped) and ${list.length} issues from ${from}`);
await close();
