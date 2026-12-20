// Places: a town followed closely enough to say what is happening there. A place is a file in config/places (a name, a
// sentence about it, a box, and the moment this service began reading for it) and the sources in config/sources.json that
// carry its id as `place`. Three things are made for it, each traceable to the document it came from:
//
//   facts   one claim a source made that concerns the place, with what the text gives of when, where, who and how much,
//           and the words it rests on. "This source said this", never more. The words must be found in the text or they
//           are not kept as its words; a date must parse. Nothing else is checked.
//   points  a fact is put on the map from the place its source named, against the place's own list of names (streets,
//           harbours, buildings, hills: config/places/<id>.names.json). The whole name, else the longest known name
//           found inside it. A fact about the town as a whole, or that names no place, gets no point. Nothing is guessed.
//   issues  once a day the last ninety days of facts are read together and grouped into the standing matters the place
//           is dealing with, each listing the facts it rests on.
//
// This came from the inhaler (github.com/anselm/inhaler, lib/passes/digest.mjs, locate.mjs and issues.mjs), which read
// Sausalito from 22 November to 20 December 2026; its facts and issues were brought across by bin/import-place.mjs and
// documents published before the place's `since` are left to that import, so nothing is read twice.
import { readFileSync, readdirSync } from "node:fs"; import { join } from "node:path"; import { z } from "zod";
import { ROOT } from "../env.mjs"; import { content, sources, state, facts as factRows, issues as issueRows } from "../store.mjs"; import { entities } from "../store.mjs"; import * as pipe from "../pipeline.mjs"; import { ask, available } from "../analyze/llm.mjs"; import { light } from "../service.mjs";
export const PHASE = "facts", VERSION = 1, CUT = 6000;
export const KINDS = ["event", "decision", "proposal", "plan", "hazard", "incident", "measurement", "opinion", "other"];

// ---- the places and their names ------------------------------------------------------------------------------------
const DIR = join(ROOT, "config", "places");
export const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/\b(street|st)\b\.?/g, "street").replace(/\b(avenue|ave)\b\.?/g, "avenue")
  .replace(/\b(boulevard|blvd)\b\.?/g, "boulevard").replace(/\b(road|rd)\b\.?/g, "road").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
let PLACES = null;
export function places() {
  if (PLACES) return PLACES; PLACES = new Map();
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".json") && !f.endsWith(".names.json"))) {
    const p = JSON.parse(readFileSync(join(DIR, f), "utf8")); let names = []; try { names = JSON.parse(readFileSync(join(DIR, `${p.id}.names.json`), "utf8")); } catch {}
    // a name whose point lies well outside the place's box is not a place in it (the whole of San Francisco Bay, pinned in the East Bay)
    const [s, w, n, e] = p.bbox || [-90, -180, 90, 180], M = 0.02; names = names.filter((x) => x.lat >= s - M && x.lat <= n + M && x.lon >= w - M && x.lon <= e + M);
    const self = norm(p.name), by = new Map(names.map((n) => [n.norm, n]));
    // a name of one short word is also a plain word ("Park", "Bay"), so only longer names are looked for inside a phrase
    const long = names.filter((n) => n.norm !== self && (n.norm.includes(" ") || n.norm.length >= 7)).sort((a, b) => b.norm.length - a.norm.length);
    PLACES.set(p.id, { ...p, since: p.since ? new Date(p.since) : null, self, by, long });
  }
  return PLACES;
}
export const place = (id) => places().get(id) || null;
/// Where a fact is, from the place its source named. -> { lat, lon, place, how } with how: name | part | beat | none
export function locate(pl, where) {
  const w = norm(where); if (!w) return { place: pl.name, how: "beat" };
  if (pl.by.has(w) && w !== pl.self) { const h = pl.by.get(w); return { lat: h.lat, lon: h.lon, place: h.name, how: "name" }; }
  const h = pl.long.find((n) => (` ${w} `).includes(` ${n.norm} `));
  return h ? { lat: h.lat, lon: h.lon, place: h.name, how: "part" } : w.includes(pl.self) ? { place: pl.name, how: "beat" } : { place: null, how: "none" };
}

// ---- reading one document for its facts ----------------------------------------------------------------------------
const Reading = z.object({
  relevant: z.boolean(), summary: z.string(), topics: z.array(z.string()),
  facts: z.array(z.object({ kind: z.string(), headline: z.string(), claim: z.string(), when: z.string().nullable(), where: z.string().nullable(), who: z.array(z.string()), quantity: z.string().nullable(), quote: z.string().nullable() })),
});
const system = (pl) => `You read public news, notices and posts for a record of what is happening in one place: ${pl.name}. ${pl.about || ""}

For the item you are given, answer in JSON:
- relevant: true only if the item concerns ${pl.name} itself: something happening there, decided about it, or affecting the people or the ground there. A regional item counts when it names ${pl.name} or plainly covers it (a weather warning for its coast, a ferry or road that serves it). An item that only mentions the name in passing is not relevant.
- summary: one plain sentence saying what the item reports. No opinion of your own.
- topics: one to four short lower-case subjects, such as "flooding", "housing", "ferry", "budget", "wildfire", "traffic", "harbor".
- facts: every separate thing the item states as having happened, been decided, been proposed, been measured or being planned, that concerns ${pl.name}. Empty when not relevant. For each:
  - kind: one of ${KINDS.join(", ")}. Use "opinion" for what someone argues or feels, and say who.
  - headline: the claim as a news headline of four to nine words, complete in itself, plain, present tense, naming the place or body when there is room ("Bridgeway floods at Gate 5 Road on king tide"). No full stop, no opinion, nothing the text does not say.
  - claim: one sentence that stands on its own, with names written out, saying what the source says. Do not add anything the text does not say.
  - when: the date it happened or will happen, as YYYY-MM-DD, worked out from the item's own date when the text says "Tuesday" or "next week"; null when the text gives none.
  - where: the place as the text names it, as specific as the text is (a street, a harbor, a building, a neighbourhood); null when it gives none.
  - who: organisations, agencies and holders of public office named as acting. Do not name private individuals: write "a resident", "a boat owner".
  - quantity: the number that matters with its unit ("$160 million", "724 homes", "20 to 30 feet"); null when none.
  - quote: the few words of the text, copied exactly, that the claim rests on (at most 200 characters).`;
const cleanHeadline = (h) => { const t = typeof h === "string" ? h.replace(/\s+/g, " ").replace(/[.…]+$/, "").trim() : ""; return t && t.length <= 90 && t.split(" ").length >= 2 ? t : null; };
const plain = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/// What a document gives to read: its extracted text, or when there is none (a headline from a search, a notice, a post) its title and summary.
export const wordsOf = (doc) => doc.text || [doc.title, plain(doc.summary)].filter(Boolean).join("\n\n");
/// A model's answer checked against the text it was about. -> the facts worth keeping
export function keep(pl, doc, json) {
  const flat = wordsOf(doc).replace(/\s+/g, " ");
  return (json.relevant ? json.facts : []).filter((f) => typeof f?.claim === "string" && f.claim.trim()).slice(0, 40).map((f, i) => {
    const quote = typeof f.quote === "string" && f.quote.trim() && flat.includes(f.quote.replace(/\s+/g, " ").trim()) ? f.quote.trim().slice(0, 300) : null; // words not found in the text are not kept as its words
    const at = typeof f.when === "string" && /^\d{4}-\d{2}-\d{2}/.test(f.when) && Number.isFinite(Date.parse(f.when.slice(0, 10))) ? new Date(f.when.slice(0, 10)) : null;
    const where = typeof f.where === "string" ? f.where.trim().slice(0, 200) || null : null, spot = locate(pl, where);
    return { _id: `${doc._id.slice(0, 20)}.${i}`, place: pl.id, doc: doc._id, kind: KINDS.includes(f.kind) ? f.kind : "other", headline: cleanHeadline(f.headline), claim: f.claim.trim().slice(0, 600), when: typeof f.when === "string" ? f.when.slice(0, 40) : null, at, where,
      who: Array.isArray(f.who) ? f.who.filter((w) => typeof w === "string").slice(0, 8) : [], quantity: typeof f.quantity === "string" ? f.quantity.slice(0, 80) : null, quote,
      lat: spot.lat ?? null, lon: spot.lon ?? null, placeName: spot.place, placed: spot.how, url: doc.url || "", title: doc.title || "", published: doc.published || doc.fetched || new Date() };
  });
}
/// Ask the model about one document and check its answer. Writes nothing. -> { data, model, rows, cut }
// `src.hint` is a sentence about the source for the reader: an alert for the town's own point names weather zones and not the
// town, and the small model took it for somewhere else.
export async function read(pl, doc, src = null) { const sourceTitle = src?.title || "";
  const whole = wordsOf(doc), cut = whole.length > CUT;
  const user = `Source: ${doc.author || sourceTitle || "unknown"}\n${src?.hint ? `About the source: ${src.hint}\n` : ""}Item's date: ${doc.published ? new Date(doc.published).toISOString().slice(0, 10) : "not given"}\n${doc.title ? `Title: ${doc.title}\n` : ""}\n${whole.slice(0, CUT)}${cut ? "\n[the text was cut here]" : ""}`;
  const { data, model } = await ask(PHASE, system(pl), user, Reading);
  return { data, model, cut, rows: keep(pl, doc, data).map((f) => ({ ...f, source: sourceTitle || doc.source, read: new Date(), model })) };
}
/// One step: claim a document of a place's sources and read it. -> true when a document was taken, false when there is nothing to do or no model to ask
export async function factsOne(log = () => {}) {
  if (!available()) return false;
  for (const pl of places().values()) {
    // a document waits for its page to be fetched (or given up on) before it is read, so the reading has the article and not only its headline
    const doc = await pipe.claim("content", PHASE, VERSION, { place: pl.id, "phases.extract.status": { $in: ["done", "skipped", "failed"] } });
    if (!doc) continue;
    try {
      if (pl.since && !doc.fresh && doc.published && doc.published < pl.since) { // `fresh`: a source the earlier service never read, so nothing of it was imported and all of it is read here
        await pipe.skip("content", PHASE, doc._id, VERSION, "published before this service began reading for the place; the inhaler's reading was imported"); return true; }
      const whole = wordsOf(doc); if (whole.length < 20) { await pipe.skip("content", PHASE, doc._id, VERSION, "nothing to read"); return true; }
      const src = await sources.get(doc.source, { title: 1, hint: 1 }), { data, rows, cut } = await read(pl, doc, src);
      await factRows.remove({ doc: doc._id }); await factRows.insertMany(rows);
      await pipe.done("content", PHASE, doc._id, VERSION, { reading: { relevant: !!data.relevant, summary: String(data.summary || "").slice(0, 500), topics: (data.topics || []).map((t) => String(t).toLowerCase().slice(0, 40)).slice(0, 4), cut } });
      log(`${doc._id.slice(0, 8)} ${pl.id} ${data.relevant ? "+" : "·"} ${rows.length} facts, ${rows.filter((f) => f.lat != null).length} placed: ${(doc.title || whole).slice(0, 60).replace(/\s+/g, " ")}`);
    } catch (e) {
      // no model to ask is not the document's fault: it goes back as it was
      if (e.unavailable) { await pipe.release("content", PHASE, doc._id); log(`facts paused: ${String(e.message).slice(0, 120)}`); return false; }
      await pipe.fail("content", PHASE, doc._id, e); log(`${doc._id.slice(0, 8)} facts failed: ${String(e.message).slice(0, 140)}`);
    }
    return true;
  }
  return false;
}

// ---- the issues, once a day ----------------------------------------------------------------------------------------
const Issues = z.object({ issues: z.array(z.object({ title: z.string(), summary: z.string(), facts: z.array(z.string()) })) });
export const ISSUES_EVERY_H = Number(process.env.ISSUES_EVERY_H || 24);
export async function readIssues(pl, { days = 90, cap = 160, log = () => {} } = {}) {
  const since = new Date(Date.now() - days * 864e5);
  // only facts whose supporting words were found in their source: the inhaler's first reading of Sausalito called a
  // ballot measure approved from a fact with no such words, when three other facts said it was defeated
  const rows = (await factRows.find({ place: pl.id, published: { $gte: since } }, { sort: { published: -1 }, limit: cap * 2 })).filter((f) => f.kind !== "other" && f.quote).slice(0, cap);
  if (rows.length < 5) { log(`issues: only ${rows.length} facts for ${pl.name} in ${days} days; not enough to read`); return { issues: 0 }; }
  const short = new Map(rows.map((f, i) => [`f${i + 1}`, f])), day = (d) => new Date(d).toISOString().slice(0, 10);
  const lines = [...short].map(([k, f]) => `${k} [${f.kind}${f.at ? ", " + day(f.at) : ""}${f.placeName ? ", " + f.placeName : ""}] ${f.claim}`).join("\n");
  const { data, model } = await ask("issues", `You are given facts drawn from public news, notices and posts about ${pl.name} over the last ${days} days, one per line, each with an id. Group them into the issues the place is dealing with: standing matters a resident or an official would recognise ("flooding on Gate 5 Road", "the housing plan"), not one-off events. Give between 3 and 12 issues. For each: a short plain title; a summary of two or three sentences saying what is at stake and where it stands, using only what the facts say; and the ids of the facts it rests on. A fact may be left out. Do not invent facts or ids. Facts can disagree, because some were written before an outcome and some after: where they do, go by the later ones and by the greater number, say in the summary that the sources differ, and never state an outcome that only one fact gives. Do not name private individuals.`, lines, Issues, { maxTokens: 16000 }); // the answer lists its facts by id: 4,096 tokens was not room enough on the first live reading
  // an id the model made up is dropped, so every issue can be followed back to its sources
  const list = (data.issues || []).map((x) => { const got = (x.facts || []).filter((k) => short.has(k)).map((k) => short.get(k)), at = got.map((f) => +(f.at || f.published)).filter(Boolean);
    return { title: String(x.title).slice(0, 160), summary: String(x.summary).slice(0, 1200), facts: got.map((f) => f._id), first: at.length ? new Date(Math.min(...at)) : null, last: at.length ? new Date(Math.max(...at)) : null }; }).filter((x) => x.facts.length);
  if (!list.length) throw new Error("the reading named no issue that rests on a fact");
  await issueRows.upsert(pl.id, { place: pl.id, at: new Date(), model, from: rows.length, list });
  for (const x of list) log(`issues: ${pl.id}: ${x.title} (${x.facts.length} facts)`);
  return { issues: list.length, from: rows.length, model };
}
/// One step for the worker: the first place whose issues are a day old is read again. A reading that cannot be made is tried again in an hour and the last one stands.
export async function issuesDue(log = () => {}) {
  if (!available()) return null;
  for (const pl of places().values()) {
    const mark = await state.get(`issues:${pl.id}`); if (mark && Date.now() - +mark.tried < (mark.ok ? ISSUES_EVERY_H : 1) * 3600e3) continue;
    try { const r = await readIssues(pl, { log }); await state.upsert(`issues:${pl.id}`, { tried: new Date(), ok: true }); return r; }
    catch (e) { await state.upsert(`issues:${pl.id}`, { tried: new Date(), ok: false, error: String(e.message).slice(0, 200) }); log(`issues: ${pl.id} not read: ${String(e.message).slice(0, 140)}`); return null; }
  }
  return null;
}

// ---- what is served ------------------------------------------------------------------------------------------------
export async function list() { const out = []; for (const pl of places().values()) { const src = await sources.find({ place: pl.id }, { projection: { title: 1, status: 1 } }); out.push({ id: pl.id, name: pl.name, about: pl.about || "", center: pl.center || null, bbox: pl.bbox || null, since: pl.since, facts: await factRows.count({ place: pl.id }), placed: await factRows.count({ place: pl.id, lat: { $ne: null } }), sources: src.map((s) => ({ id: s._id, title: s.title, status: s.status })), issuesRead: (await issueRows.get(pl.id, { at: 1 }))?.at || null }); } return out; }
export const facts = (id, { limit = 200, skip = 0, since = null, placed = false, kind = null } = {}) => factRows.find({ place: id, ...(since ? { published: { $gte: since } } : {}), ...(placed ? { lat: { $ne: null } } : {}), ...(kind ? { kind } : {}) }, { sort: { published: -1, _id: 1 }, limit, skip });
export async function issues(id) {
  const row = await issueRows.get(id); if (!row) return { at: null, list: [] };
  const got = new Map((await factRows.find({ _id: { $in: [...new Set(row.list.flatMap((x) => x.facts))] } })).map((f) => [f._id, f]));
  return { at: row.at, list: row.list.map((x, i) => ({ ...x, id: `${id}.${i + 1}`, facts: x.facts.map((k) => got.get(k)).filter(Boolean) })) };
}

// ---- a place's graph -------------------------------------------------------------------------------------------------
/// The things a place's documents named and the relations they stated: the same things and relations as everywhere else
/// in the store, seen from one place. A thing carries how many of the place's documents named it (`here`) and the words
/// of the latest; a thing whose name is a known place name in the place's list is put at that point, which is finer than
/// the position the store works out for it (often the whole island). -> { documents, things, relations }
export async function graph(id, { limit = 300, docs = 3000 } = {}) {
  const pl = place(id); const ids = (await content.find({ place: id, "phases.resolve.status": "done" }, { sort: { published: -1 }, limit: docs, projection: { _id: 1 } })).map((d) => d._id);
  if (!ids.length) return { documents: 0, things: [], relations: [] };
  const mine = new Set(ids), from = (e) => (e.components.provenance?.sources || []).filter((x) => mine.has(x.content));
  const P = { "components.meta": 1, "components.kinds": 1, "components.location": 1, "components.identity": 1, "components.provenance.sources": 1, "components.relation": 1, stats: 1, top: 1, kind: 1 };
  const found = await entities.find({ "components.provenance.sources.content": { $in: ids }, kind: { $in: ["instance", "relation"] } }, { projection: P, limit: 20000 });
  const things = found.filter((e) => e.kind === "instance").map((e) => { const src = from(e), last = src[src.length - 1], l = light(e), at = locate(pl, l.label);
    return { ...l, location: at.how === "name" ? { lat: at.lat, lon: at.lon, rad: null, method: "place-name" } : l.location, here: src.length, quote: last?.quote || "", document: last ? { id: last.content, title: last.title, url: last.url, published: last.published } : null }; })
    .sort((a, b) => b.here - a.here || b.mentions - a.mentions).slice(0, limit);
  const kept = new Set(things.map((t) => t.id));
  const relations = found.filter((e) => e.kind === "relation" && kept.has(e.components.relation.subject) && kept.has(e.components.relation.object)).map((r) => { const src = from(r), last = src[src.length - 1];
    return { id: r._id, from: r.components.relation.subject, to: r.components.relation.object, predicate: r.components.relation.predicate, surface: r.components.relation.surface || "", here: src.length, quote: last?.quote || "", document: last ? { id: last.content, title: last.title, url: last.url, published: last.published } : null }; });
  return { documents: ids.length, things, relations };
}
