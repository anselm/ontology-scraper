// The public API, version 1: what another program or an agent may ask of this service, and exactly what comes back.
//
// This module is the contract and nothing else. It knows no transport: `server/api.mjs` binds it to HTTP
// (GET /api/v1/...) and to socket.io (namespace /v1), and `bin/api-docs.mjs` writes docs/api.md from it. The table
// REQUESTS is the single statement of what exists; the routes, the OpenAPI description, /llms.txt and the written
// documentation are all made from it, so none of them can say something the service does not do.
//
// Rules of the contract:
//   - Read only. Nothing here changes the store.
//   - Every answer is an envelope: { data, meta } on success, { error: { code, message } } on failure.
//   - The shapes below (SHAPES) are the public names. They are made here from what the service returns, so the
//     inside can be renamed without breaking a caller. Within v1 fields are only ever added.
//   - A document is given as its title, address, date, a summary and what was found in it. Its text is not given:
//     that belongs to whoever published it.
//   - `ask` costs a model call, so it shares the question box's daily budget and returns a kept answer when the same
//     question was asked before.
import * as svc from "../service.mjs"; import { ask as askStore, asked } from "../ask/index.mjs"; import { PREDICATES } from "../analyze/extract.mjs"; import { TOP_KINDS } from "../ontology/components.mjs"; import * as places from "../places/index.mjs"; import * as media from "../places/media.mjs";

export const VERSION = "1", BASE = "/api/v1";
export const SITE = process.env.CANONICAL_HOST ? `https://${process.env.CANONICAL_HOST.replace(/^https?:\/\//, "")}` : "https://ontology.monster";
export const KINDS = Object.keys(TOP_KINDS);
export class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const CODES = { 400: "bad_request", 404: "not_found", 429: "rate_limited", 503: "unavailable" };

// ---- shapes: the public names of things, and what each field means -------------------------------------------------
export const SHAPES = {
  Thing: { about: "A real thing the machine found: a person, an organisation, a place, an object, an event or a work.", fields: {
    id: ["string", "Opaque identifier. Take it from a search; do not build one."],
    label: ["string", "Its name as most often written."],
    kind: ["string", "The top kind: " + KINDS.join(", ") + ". People and organisations are both `agent`."],
    type: ["string", "The narrower kind the machine proposed, such as person, university, river, treaty."],
    description: ["string", "One sentence from the first document that named it."],
    seen: ["integer", "How many documents named it. A thing seen once is a lead, not a fact."],
    first_seen: ["date-time|null", "Publication date of the earliest document naming it."],
    last_seen: ["date-time|null", "Publication date of the latest."],
    location: ["object|null", "`{lat, lon, radius_m}` when it has a position on the earth."],
    wikidata: ["string|null", "Its Wikidata id when one was matched with confidence."],
    url: ["string", "Its page on the site, for a person to read."],
    api: ["string", "This thing in full through the API."] } },
  ThingDetail: { about: "A Thing with everything known about it.", extends: "Thing", fields: {
    aliases: ["string[]", "Other names it was written under."],
    types: ["object[]", "Every kind proposed for it: `{label, score}`."],
    attributes: ["object[]", "Stated facts with dates: `{field, value, from, to, source, published, document}`. `document` is a document id."],
    relations: ["Relation[]", "Its relations to other things, most seen first."],
    documents: ["object[]", "Up to 40 documents naming it, newest first: `{id, title, url, source, published, quote}`."] } },
  Relation: { about: "One thing doing something to another, as stated in a document.", fields: {
    from: ["Thing", "The subject."],
    predicate: ["string", "One of: " + PREDICATES.join(", ") + "."],
    to: ["Thing", "The object."],
    seen: ["integer", "How many documents stated it."],
    quote: ["string", "The sentence, from the latest document stating it."],
    document: ["object|null", "That document: `{id, title, url, published}`."] } },
  Document: { about: "Something that was read: an article, a paper, a post with the pages it links to.", fields: {
    id: ["string", "Opaque identifier."],
    title: ["string", "Its title. A post's title is its author and first words."],
    url: ["string", "Where it was published. Read the text there."],
    source: ["string", "The id of the source it came through; see `sources.list`."],
    published: ["date-time|null", "When it was published."],
    summary: ["string", "Two or three sentences written by the model that analysed it; before analysis, the publisher's own opening."],
    analysed: ["boolean", "Whether its things and relations have been worked out yet."],
    api: ["string", "This document in full through the API."] } },
  DocumentDetail: { about: "A Document with what was found in it.", extends: "Document", fields: {
    things: ["object[]", "Each thing named: `{name, kind, type, description, thing}`. `thing` is the Thing it was resolved to, or null."],
    relations: ["object[]", "Each relation stated: `{from, predicate, to, quote}`, with names as written in the document."] } },
  Source: { about: "A feed, an account or an import that documents come through.", fields: {
    id: ["string", "Identifier, usable as `source` in `documents.search`."],
    title: ["string", "Its name."], url: ["string", "Its address, when it has one."], publisher: ["string", "Who publishes it."],
    tags: ["string[]", "Loose labels."], status: ["string", "active, paused, or import (loaded once, not polled)."],
    documents: ["integer", "How many documents came through it."], last_document: ["date-time|null", "When the latest arrived."], note: ["string", "A remark about it."] } },
  Place: { about: "A town followed closely: its own sources, what they said, and the matters it is dealing with.", fields: {
    id: ["string", "Identifier, used in the paths below."], name: ["string", "Its name."], about: ["string", "A sentence about it."],
    center: ["number[]|null", "`[lat, lon]`."], bbox: ["number[]|null", "Its box: `[south, west, north, east]`."],
    reading_since: ["date-time|null", "When this service began reading for it. Earlier facts were brought from the service that read it before."],
    facts: ["integer", "How many facts are held."], placed: ["integer", "How many of them have a point on the map."],
    issues_read: ["date-time|null", "When its issues were last read."], sources: ["object[]", "What is read for it: `{id, title, status}`."] } },
  Fact: { about: "One thing a source said about a place. It means \"this source said this\", never more: nothing checks whether it is true.", fields: {
    id: ["string", "Identifier."], kind: ["string", `One of: ${places.KINDS.join(", ")}.`], headline: ["string|null", "The claim in four to nine words. A shortening of the claim, not checked against the source."],
    claim: ["string", "One sentence saying what the source says."],
    at: ["date-time|null", "The date it happened or will happen, when the text gave one."], when: ["string|null", "That date as the model wrote it."],
    where: ["string|null", "The place as the text named it."], who: ["string[]", "Organisations, agencies and holders of public office named as acting. Private individuals are not named."],
    quantity: ["string|null", "The number that matters, with its unit."], quote: ["string|null", "The words of the text the claim rests on. Null when the words the model gave were not found in the text."],
    lat: ["number|null", "Latitude, when the named place is one this service knows."], lon: ["number|null", "Longitude."], place: ["string|null", "The known place it was put at."],
    placed: ["string", "How: `name` (the whole name matched), `part` (a known name inside it), `beat` (the town as a whole, no point), `none`."],
    url: ["string", "The source's page."], title: ["string", "The source's title."], source: ["string", "Who published it."], published: ["date-time", "When the source was published."],
    document: ["string|null", "The Document it was read from. Null for facts brought from the earlier service."] } },
  Issue: { about: "A standing matter a place is dealing with, read from its last ninety days of facts. A model's grouping, made again from scratch each day.", fields: {
    id: ["string", "Identifier within this reading."], title: ["string", "A short title."], summary: ["string", "Two or three sentences on what is at stake and where it stands."],
    first: ["date-time|null", "The earliest date among its facts."], last: ["date-time|null", "The latest."], facts: ["Fact[]", "The facts it rests on."] } },
  Media: { about: "Something seen or pictured in a place, or coming up there: a wildlife sighting, a photograph, a landmark, a short post or a calendar event. It is given as its publisher gave it; nothing is read from it by a model.", fields: {
    id: ["string", "Identifier."], kind: ["string", `One of: ${media.KINDS.join(", ")}.`], via: ["string", "Where it came through: inaturalist, flickr, openverse, commons, wikipedia, osm, mastodon, tribe (a site's events calendar)."],
    title: ["string", "Its title: a species, a photograph's name, a landmark's name, a post's first words, an event's name."], summary: ["string|null", "A sentence or two from its publisher."],
    image: ["string|null", "The address of its picture, at its publisher. Each picture has its own licence; follow `url` for it."], url: ["string", "Its page at its publisher."], author: ["string|null", "Who made it."],
    lat: ["number|null", "Latitude."], lon: ["number|null", "Longitude."], place: ["string|null", "The place it was given or put at; for an event, its venue as the calendar wrote it."],
    placed: ["string", "How it got its point: `source` (it came with one), `name` or `part` (a known place name in its venue or title), `none`."],
    topics: ["string[]", "Loose labels from its publisher."], published: ["date-time|null", "When it was seen, taken or posted; for an event, when it starts. Null for landmarks."], ends: ["date-time|null", "For an event, when it ends."] } },
  PlaceGraph: { about: "The things a place's documents named and the relations they stated. The same things and relations as everywhere else here, seen from one place.", fields: {
    things: ["object[]", "Each a Thing with three more fields: `seen_here` (how many of the place's documents named it), `quote` (the words of the latest) and `document` (`{id, title, url, published}`). A thing whose name is a known place name in the place is at that point."],
    relations: ["object[]", "Each `{from, predicate, as_written, to, seen_here, quote, document}`; `from` and `to` are Thing ids found in `things`."] } },
  Kind: { about: "A kind of thing proposed by the machine while reading, such as university or river.", fields: {
    id: ["string", "Identifier, of the form `proto:<name>`."], label: ["string", "Its name."], kind: ["string", "The top kind it falls under."],
    things: ["integer", "How many things are of this kind."], broader: ["string[]", "Ids of the kinds it is a narrower form of."] } },
  KindDetail: { about: "A Kind with its neighbours and examples.", extends: "Kind", fields: {
    narrower: ["object[]", "Kinds that are narrower forms of it: `{id, label, things}`."], examples: ["Thing[]", "Up to 100 things of this kind, most seen first."] } },
  Question: { about: "A question that has been answered and kept.", fields: { question: ["string", "As asked."], asked: ["date-time", "When."], rows: ["integer", "How many rows the answer has."] } },
  Answer: { about: "A model's answer to a question, written only from what is in the store.", fields: {
    id: ["string", "Identifier of the kept answer."], question: ["string", "As asked."], asked: ["date-time", "When it was answered."],
    cached: ["boolean", "True when this is a kept answer to the same question, returned without asking the model again."],
    text: ["string", "The answer in prose."],
    gaps: ["string", "What the store lacks for this question. Read it before relying on the answer."],
    rows: ["object[]", "The answer as a list: `{label, kind, why, thing, seen, place, location, documents}`. `thing` is a Thing id or null; `documents` are document ids."],
    documents: ["object[]", "The documents the rows rest on: `{id, title, url, source, published}`."],
    model: ["string", "The model that wrote it."] } },
  Status: { about: "The size of the store.", fields: { version: ["string", "API version."], documents: ["integer", "Documents read."], analysed: ["integer", "Documents analysed."], things: ["integer", "Things found."], relations: ["integer", "Relations found."], kinds: ["integer", "Kinds proposed."], sources: ["integer", "Sources."], from: ["date-time|null", "Earliest date a thing was seen."], to: ["date-time|null", "Latest."] } },
};

// ---- shapers ------------------------------------------------------------------------------------------------------
export const thing = (l) => l && ({ id: l.id, label: l.label, kind: l.top, type: l.prototype || "", description: l.description || "", seen: l.mentions || 0, first_seen: l.firstSeen || null, last_seen: l.lastSeen || null,
  location: l.location ? { lat: l.location.lat, lon: l.location.lon, radius_m: l.location.rad ?? null } : null, wikidata: l.wikidata || null, url: `${SITE}/e/${encodeURIComponent(l.id)}`, api: `${SITE}${BASE}/things/${encodeURIComponent(l.id)}` });
const docRef = (s) => s && ({ id: s.content || s.id, title: s.title || "", url: s.url || "", published: s.published || null });
const relation = (r) => ({ from: thing(r.from), predicate: r.predicate, to: thing(r.to), seen: r.mentions || 0, quote: r.quote ?? (r.quotes || []).slice(-1)[0]?.quote ?? "", document: r.document ? docRef(r.document) : docRef((r.quotes || []).slice(-1)[0]) || null });
const thingDetail = (g) => ({ ...thing(g), aliases: g.aliases || [], types: (g.kinds || []).map((k) => ({ label: k.label, score: k.score })),
  attributes: (g.claims || []).map((c) => ({ field: c.field, value: c.value, from: c.validFrom || null, to: c.validTo || null, source: c.source, published: c.publishedAt || null, document: c.content })),
  relations: (g.relations || []).filter((r) => r.from && r.to).sort((a, b) => (b.mentions || 0) - (a.mentions || 0)).map(relation),
  documents: (g.sources || []).map((s) => ({ id: s.content, title: s.title || "", url: s.url || "", source: s.source, published: s.published || null, quote: s.quote || "" })) });
const document = (d) => ({ id: d.id, title: d.title || "", url: d.url || "", source: d.source, published: d.published || null, summary: d.summary || "", analysed: !!d.analysed, api: `${SITE}${BASE}/documents/${encodeURIComponent(d.id)}` });
const documentDetail = (a) => ({ ...document({ ...a.content, summary: a.summary, analysed: true }), things: (a.entities || []).map((e) => ({ name: e.name, kind: e.kind, type: e.prototype || "", description: e.description || "", thing: thing(e.entity) || null })),
  relations: (a.relations || []).map((r) => ({ from: r.from, predicate: r.predicate, to: r.to, quote: r.quote || "" })) });
const source = (s) => ({ id: s.id, title: s.title || "", url: s.url || "", publisher: s.publisher || "", tags: s.tags || [], status: s.status || "", documents: s.stats?.items || 0, last_document: s.stats?.lastItemAt || null, note: s.note || "" });
const fact = (f) => ({ id: f._id, kind: f.kind, headline: f.headline || null, claim: f.claim, at: f.at || null, when: f.when || null, where: f.where || null, who: f.who || [], quantity: f.quantity || null, quote: f.quote || null,
  lat: f.lat ?? null, lon: f.lon ?? null, place: f.placeName || null, placed: f.placed || "none", url: f.url || "", title: f.title || "", source: f.source || "", published: f.published || null, document: f.doc || null });
const placeOf = (id) => { if (!places.place(id)) throw new ApiError(404, "not_found", `no place is followed under that id; ${BASE}/places lists them`); return id; };
const kind = (p) => ({ id: p.id, label: p.label, kind: p.top, things: p.instances || 0, broader: (p.broader || []).map((b) => b.id) });
const answer = (a) => ({ id: a.id, question: a.question, asked: a.at, cached: !!a.cached, text: a.text || "", gaps: a.gaps || "",
  rows: (a.rows || []).map((r) => ({ label: r.label, kind: r.kind || r.top || "", why: r.why || "", thing: r.entity || null, seen: r.seen || 0, place: r.placeLabel || "", location: r.location ? { lat: r.location.lat, lon: r.location.lon } : null, documents: r.docs || [] })),
  documents: a.documents || [], model: String(a.model || "").replace(/^openrouter:/, "") });

// ---- parameters ---------------------------------------------------------------------------------------------------
const P = {
  limit: (d, max) => ({ type: "integer", default: d, min: 1, max, about: `How many to return, 1 to ${max}. Default ${d}.` }),
  offset: { type: "integer", default: 0, min: 0, max: 400, about: "How many to pass over, for the next page. At most 400." },
  kind: { type: "string", enum: KINDS, about: "Only this top kind." },
};
// a page of a list: the service is asked for one more than the page holds, to know whether there is more
const page = async (p, get, shape) => { const rows = await get(p.offset + p.limit + 1); const cut = rows.slice(p.offset, p.offset + p.limit); return { data: cut.map(shape), meta: { count: cut.length, limit: p.limit, offset: p.offset, more: rows.length > p.offset + p.limit } }; };

// ---- the requests -------------------------------------------------------------------------------------------------
export const REQUESTS = [
  { name: "status", path: "/status", returns: "Status", summary: "The size of the store and the dates it covers.", params: {},
    example: {}, run: async () => { const s = await svc.stats(); return { data: { version: VERSION, documents: s.content, analysed: s.analyses, things: s.instances, relations: s.relations, kinds: s.prototypes, sources: s.sources, from: s.from || null, to: s.to || null } }; } },
  { name: "things.search", path: "/things", returns: "Thing[]", summary: "Find things by name.", detail: "Matches words in a thing's name and its other names. A thing whose name is exactly the words given comes first.",
    params: { q: { type: "string", required: true, about: "Words from a name." }, kind: P.kind, limit: P.limit(30, 100), offset: P.offset },
    example: { q: "wellcome trust" }, run: (p) => page(p, (n) => svc.search({ q: p.q, top: p.kind, limit: n }), thing) },
  { name: "things.get", path: "/things/{id}", returns: "ThingDetail", summary: "One thing with everything known about it.", detail: "Its other names, the kinds proposed for it, stated facts with dates, its relations with the sentences behind them, and the documents that named it.",
    params: { id: { type: "string", required: true, in: "path", about: "A thing's id, from a search." } },
    example: { id: "<id>" }, run: async (p) => ({ data: thingDetail(await svc.get({ id: p.id })) }) },
  { name: "relations.list", path: "/relations", returns: "Relation[]", summary: "Who does what to whom.", detail: "Relations of one predicate, most seen first. With `q`, only relations stated in documents matching those words: `predicate=funds&q=ocean` is who funds what in documents about the ocean.",
    params: { predicate: { type: "string", required: true, enum: PREDICATES, about: "The relation." }, q: { type: "string", about: "Only relations stated in documents matching these words." }, limit: P.limit(50, 100), offset: P.offset },
    example: { predicate: "funds", q: "ocean" }, run: (p) => page(p, (n) => svc.relations({ predicate: p.predicate, q: p.q, limit: n }), relation) },
  { name: "documents.search", path: "/documents", returns: "Document[]", summary: "Find documents by full-text search.", detail: "Searches titles, openings and bodies. Words are matched by stem and any may match; a phrase in double quotes must appear. Best matches first.",
    params: { q: { type: "string", required: true, about: "Words, or a phrase in double quotes." }, source: { type: "string", about: "Only this source, by id." }, limit: P.limit(20, 100), offset: P.offset },
    example: { q: "\"digital twin\" ecosystem" }, run: (p) => page(p, (n) => svc.documents({ q: p.q, source: p.source, limit: n }), document) },
  { name: "documents.get", path: "/documents/{id}", returns: "DocumentDetail", summary: "One document with the things and relations found in it.", detail: "Answers `not_found` for a document that has not been analysed yet.",
    params: { id: { type: "string", required: true, in: "path", about: "A document's id, from a search." } },
    example: { id: "<id>" }, run: async (p) => ({ data: documentDetail(await svc.analysis({ id: p.id }).catch((e) => { throw e.code === 404 ? new ApiError(404, "not_found", "no analysed document has that id; a document is analysed some hours after it is read") : e; })) }) },
  { name: "sources.list", path: "/sources", returns: "Source[]", summary: "What is read.", params: {},
    example: {}, run: async () => { const rows = (await svc.sourceList()).map(source); return { data: rows, meta: { count: rows.length } }; } },
  { name: "places.list", path: "/places", returns: "Place[]", summary: "The towns followed closely.", params: {},
    example: {}, run: async () => { const rows = (await places.list()).map((p) => ({ id: p.id, name: p.name, about: p.about, center: p.center, bbox: p.bbox, reading_since: p.since || null, facts: p.facts, placed: p.placed, issues_read: p.issuesRead, sources: p.sources })); return { data: rows, meta: { count: rows.length } }; } },
  { name: "places.facts", path: "/places/{id}/facts", returns: "Fact[]", summary: "What sources have said about a place, newest first.", detail: "Each is one claim from one source, with the date and the place the text gave and the words it rests on. About a fifth have a point on the map.",
    params: { id: { type: "string", required: true, in: "path", about: "A place's id, such as `sausalito`." }, since: { type: "string", about: "Only facts from sources published on or after this date, `YYYY-MM-DD`." }, placed: { type: "string", enum: ["1"], about: "`1` for only the facts with a point on the map." }, kind: { type: "string", enum: places.KINDS, about: "Only this kind of fact." }, limit: P.limit(200, 1000), offset: { ...P.offset, max: 20000, about: "How many to pass over, for the next page." } },
    example: { id: "sausalito", limit: 20 }, run: (p) => { const since = p.since ? new Date(p.since) : null; if (since && isNaN(since)) throw new ApiError(400, "bad_parameter", "`since` must be a date, YYYY-MM-DD"); const id = placeOf(p.id);
      return page({ ...p, offset: 0 }, (n) => places.facts(id, { since, placed: p.placed === "1", kind: p.kind, skip: p.offset, limit: n }), fact).then((r) => ({ ...r, meta: { ...r.meta, offset: p.offset } })); } },
  { name: "places.issues", path: "/places/{id}/issues", returns: "Issue[]", summary: "What a place is dealing with.", detail: "Three to twelve standing matters, read once a day from the place's last ninety days of facts, each with the facts it rests on. `meta.read` says when.",
    params: { id: { type: "string", required: true, in: "path", about: "A place's id, such as `sausalito`." } },
    example: { id: "sausalito" }, run: async (p) => { const r = await places.issues(placeOf(p.id)); return { data: r.list.map((x) => ({ id: x.id, title: x.title, summary: x.summary, first: x.first || null, last: x.last || null, facts: x.facts.map(fact) })), meta: { count: r.list.length, read: r.at } }; } },
  { name: "places.media", path: "/places/{id}/media", returns: "Media[]", summary: "What has been seen and pictured in a place, and what is coming up there.", detail: "Wildlife sightings, photographs, landmarks, short posts and calendar events, each with its picture where it has one and, for most, a point. Newest first; landmarks have no date and come last. An event's `published` is when it starts, so events still to come sort ahead of everything else: ask for one `kind` at a time. For what is on next, ask `kind=event`, `since` today and `order=soonest`. `meta.kinds` counts what is held of each kind.",
    params: { id: { type: "string", required: true, in: "path", about: "A place's id, such as `saltspring`." }, kind: { type: "string", enum: media.KINDS, about: "Only this kind." }, since: { type: "string", about: "Only what was seen, taken or posted, or what starts, on or after this date, `YYYY-MM-DD`." }, order: { type: "string", enum: ["soonest"], about: "`soonest` for earliest first, which is the order to read coming events in." }, placed: { type: "string", enum: ["1"], about: "`1` for only what has a point on the map." }, limit: P.limit(200, 1000), offset: { ...P.offset, max: 50000, about: "How many to pass over, for the next page." } },
    example: { id: "saltspring", kind: "sighting", limit: 20 }, run: async (p) => { const since = p.since ? new Date(p.since) : null; if (since && isNaN(since)) throw new ApiError(400, "bad_parameter", "`since` must be a date, YYYY-MM-DD"); const id = placeOf(p.id);
      const r = await page({ ...p, offset: 0 }, (n) => media.list(id, { since, placed: p.placed === "1", kind: p.kind, soonest: p.order === "soonest", skip: p.offset, limit: n }), (m) => ({ id: m._id, kind: m.kind, via: m.via || "", title: m.title, summary: m.summary || null, image: m.image || null, url: m.url, author: m.author || null, lat: m.lat ?? null, lon: m.lon ?? null, place: m.placeName || null, placed: m.placed || "none", topics: m.topics || [], published: m.published || null, ends: m.ends || null }));
      return { ...r, meta: { ...r.meta, offset: p.offset, kinds: await media.counts(id) } }; } },
  { name: "places.graph", path: "/places/{id}/graph", returns: "PlaceGraph", summary: "The people, organisations, places and events in a place's news, and how they relate.", detail: "Made from the place's documents that have been analysed, newest first. Things come most named in the place first. `meta.documents` says how many documents it rests on. For everything known about one thing, ask `things.get` with its id.",
    params: { id: { type: "string", required: true, in: "path", about: "A place's id, such as `saltspring`." }, limit: { type: "integer", default: 300, min: 1, max: 1000, about: "How many things at most, 1 to 1000. Default 300." } },
    example: { id: "saltspring" }, run: async (p) => { const g = await places.graph(placeOf(p.id), { limit: p.limit });
      return { data: { things: g.things.map((t) => ({ ...thing(t), seen_here: t.here, quote: t.quote, document: t.document })), relations: g.relations.map((r) => ({ from: r.from, predicate: r.predicate, as_written: r.surface, to: r.to, seen_here: r.here, quote: r.quote, document: r.document })) }, meta: { things: g.things.length, relations: g.relations.length, documents: g.documents } }; } },
  { name: "kinds.list", path: "/kinds", returns: "Kind[]", summary: "The kinds of thing the machine has proposed.", detail: "Most populated first.",
    params: { kind: P.kind, limit: P.limit(100, 500), offset: { ...P.offset, max: 5000, about: "How many to pass over, for the next page." } },
    example: { kind: "agent", limit: 20 }, run: (p) => page(p, async (n) => (await svc.prototypes()).prototypes.filter((x) => !x.mergedInto && (!p.kind || x.top === p.kind)).slice(0, n), kind) },
  { name: "kinds.get", path: "/kinds/{id}", returns: "KindDetail", summary: "One kind, with narrower kinds and examples.",
    params: { id: { type: "string", required: true, in: "path", about: "A kind's id, such as `proto:university`." } },
    example: { id: "proto:university" }, run: async (p) => { const k = await svc.prototype({ id: p.id }); return { data: { ...kind(k), narrower: (k.narrower || []).map((n) => ({ id: n.id, label: n.label, things: n.instances || 0 })), examples: (k.examples || []).map(thing) } }; } },
  { name: "questions.list", path: "/questions", returns: "Question[]", summary: "Questions already answered, newest first.", detail: "Asking one of these again costs nothing and answers at once.",
    params: { limit: P.limit(12, 50) },
    example: {}, run: async (p) => { const rows = (await asked({ limit: p.limit })).map((q) => ({ question: q.question, asked: q.at, rows: q.rows })); return { data: rows, meta: { count: rows.length } }; } },
  { name: "ask", path: "/ask", returns: "Answer", summary: "Ask a question in plain words.", slow: true,
    detail: "A model searches the store several times and answers only from what it finds, with the documents each row rests on. A question asked before answers at once from the kept answer (`cached`). A new question takes 20 to 60 seconds and draws on a small daily budget shared by all callers; when it is spent the answer is `rate_limited` until midnight UTC. Over socket.io, what the model is doing arrives as `progress` events while you wait.",
    params: { q: { type: "string", required: true, max: 400, about: "The question, up to 400 characters." } },
    example: { q: "Who is building digital twins or models of ecosystems?" }, run: async (p, ctx = {}) => ({ data: answer(await askStore({ q: p.q }, ctx.progress || (() => {}))) }) },
];
const BY_NAME = new Map(REQUESTS.map((r) => [r.name, r]));

// ---- calling ------------------------------------------------------------------------------------------------------
// params as they arrive (strings from a query, anything from a socket) → checked values, or ApiError 400
export function check(req, raw = {}) {
  const out = {};
  for (const [k, d] of Object.entries(req.params)) {
    let v = raw?.[k]; if (v === undefined || v === null || String(v).trim() === "") { if (d.required) throw new ApiError(400, "missing_parameter", `\`${k}\` is required: ${d.about}`); if (d.default !== undefined) out[k] = d.default; continue; }
    if (d.type === "integer") { v = Number(v); if (!Number.isInteger(v)) throw new ApiError(400, "bad_parameter", `\`${k}\` must be a whole number`); if (v < (d.min ?? -Infinity) || v > (d.max ?? Infinity)) throw new ApiError(400, "bad_parameter", `\`${k}\` must be from ${d.min} to ${d.max}`); }
    else { v = String(v).trim(); if (d.max && v.length > d.max) throw new ApiError(400, "bad_parameter", `\`${k}\` is longer than ${d.max} characters`); if (d.enum && !d.enum.includes(v)) throw new ApiError(400, "bad_parameter", `\`${k}\` must be one of: ${d.enum.join(", ")}`); }
    out[k] = v;
  }
  return out;
}
// call(name, params, ctx) → { status, body }: never throws. `ctx.progress` receives what `ask` is doing.
export async function call(name, raw, ctx) {
  const req = BY_NAME.get(name); if (!req) return failure(new ApiError(404, "no_such_request", `there is no request called \`${name}\``));
  try { const r = await req.run(check(req, raw), ctx); return { status: 200, body: { data: r.data, meta: { request: name, ...(r.meta || {}) } } }; } catch (e) { return failure(e); }
}
export function failure(e) {
  if (e instanceof ApiError) return { status: e.status, body: { error: { code: e.code, message: e.message, docs: `${SITE}/developers` } } };
  if (e?.code >= 400 && e.code < 600) return { status: e.code, body: { error: { code: CODES[e.code] || "error", message: e.message, docs: `${SITE}/developers` } } }; // the service's own Fail(404, ...) and the like
  console.error("api", e); return { status: 500, body: { error: { code: "internal", message: "that did not work; it has been logged", docs: `${SITE}/developers` } } };
}
export const urlFor = (req, ex = req.example) => { let path = BASE + req.path; const q = []; for (const [k, v] of Object.entries(ex || {})) { if (req.params[k]?.in === "path") path = path.replace(`{${k}}`, encodeURIComponent(v).replace(/%3C|%3E/g, (m) => (m === "%3C" ? "<" : ">"))); else q.push(`${k}=${encodeURIComponent(v).replace(/%20/g, "+")}`); } return SITE + path + (q.length ? "?" + q.join("&") : ""); };

// ---- descriptions, all made from the table --------------------------------------------------------------------------
export const LIMITS = { perMinute: Number(process.env.API_PER_MINUTE || 120), askPerMinute: Number(process.env.API_ASK_PER_MINUTE || 6) };
export const describe = () => ({ name: "ontology.monster", version: VERSION, base: SITE + BASE,
  about: "A machine that reads public news, journals and posts, works out the people, organisations, places, things and events they are about, and keeps the sentences that connect them. This is its public read API.",
  documentation: `${SITE}/developers`, openapi: `${SITE}${BASE}/openapi.json`, llms: `${SITE}/llms.txt`, source: "https://github.com/anselm/ontology-scraper",
  socket: { url: SITE, namespace: "/v1", event: "request", payload: "{ name, params }", note: "The same requests by name, answered through the acknowledgement with the same envelope." },
  limits: { requests_per_minute: LIMITS.perMinute, ask_per_minute: LIMITS.askPerMinute }, vocabulary: { kinds: TOP_KINDS, predicates: PREDICATES },
  requests: REQUESTS.map((r) => ({ name: r.name, method: "GET", path: BASE + r.path, summary: r.summary, params: Object.fromEntries(Object.entries(r.params).map(([k, d]) => [k, { type: d.type, required: !!d.required, ...(d.default !== undefined ? { default: d.default } : {}), ...(d.enum ? { enum: d.enum } : {}), about: d.about }])), returns: r.returns, example: urlFor(r) })) });

const jsType = (t) => { const [base, nul] = t.split("|"); const arr = base.endsWith("[]"), b = arr ? base.slice(0, -2) : base; const one = SHAPES[b] ? { $ref: `#/components/schemas/${b}` } : b === "date-time" ? { type: "string", format: "date-time" } : { type: b }; const s = arr ? { type: "array", items: one } : one; return nul ? { anyOf: [s, { type: "null" }] } : s; };
export const openapi = () => ({ openapi: "3.1.0", info: { title: "ontology.monster", version: `${VERSION}.0.0`, description: describe().about + " Every answer is `{data, meta}` or `{error}`. Read only; no key.", license: { name: "MIT", url: "https://github.com/anselm/ontology-scraper" } },
  servers: [{ url: SITE + BASE }], externalDocs: { url: `${SITE}/developers`, description: "The written documentation" },
  paths: Object.fromEntries(REQUESTS.map((r) => [r.path, { get: { operationId: r.name, summary: r.summary, description: r.detail || r.summary,
    parameters: Object.entries(r.params).map(([k, d]) => ({ name: k, in: d.in || "query", required: !!d.required, description: d.about, schema: { type: d.type, ...(d.enum ? { enum: d.enum } : {}), ...(d.default !== undefined ? { default: d.default } : {}), ...(d.type === "integer" ? { minimum: d.min, maximum: d.max } : {}) } })),
    responses: { 200: { description: "The answer", content: { "application/json": { schema: { type: "object", required: ["data", "meta"], properties: { data: jsType(r.returns), meta: { $ref: "#/components/schemas/Meta" } } } } } }, default: { description: "A failure", content: { "application/json": { schema: { $ref: "#/components/schemas/Failure" } } } } } } }])),
  components: { schemas: { ...Object.fromEntries(Object.entries(SHAPES).map(([n, s]) => { const own = { type: "object", description: s.about, properties: Object.fromEntries(Object.entries(s.fields).map(([f, [t, about]]) => [f, { ...jsType(t), description: about }])) }; return [n, s.extends ? { allOf: [{ $ref: `#/components/schemas/${s.extends}` }, own] } : own]; })),
    Meta: { type: "object", description: "About the answer.", properties: { request: { type: "string" }, count: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" }, more: { type: "boolean", description: "Whether another page follows." } } },
    Failure: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string", enum: ["missing_parameter", "bad_parameter", "bad_request", "not_found", "no_such_request", "rate_limited", "unavailable", "internal"] }, message: { type: "string" }, docs: { type: "string" } } } } } } } });

const paramRows = (r) => Object.entries(r.params).map(([k, d]) => `| \`${k}\` | ${d.type}${d.required ? ", required" : ""} | ${d.about}${d.enum && d.enum.length <= 6 ? " One of: " + d.enum.map((x) => "`" + x + "`").join(", ") + "." : ""} |`).join("\n");
// the written documentation: docs/api.md in the repository and the page /developers on the site
export const markdown = () => `# The ontology.monster API

${describe().about}

Version ${VERSION}. Read only, no key, no account. Open to any origin. The same requests are available over plain HTTP and over socket.io.

- Base address: \`${SITE}${BASE}\`
- This description as data: [${BASE}](${SITE}${BASE})
- OpenAPI 3.1: [${BASE}/openapi.json](${SITE}${BASE}/openapi.json)
- For language models: [/llms.txt](${SITE}/llms.txt)
- Source: [github.com/anselm/ontology-scraper](https://github.com/anselm/ontology-scraper) (\`lib/api/index.mjs\` is the contract; this page is written from it)

## In one minute

\`\`\`bash
# who is this?
curl '${urlFor(BY_NAME.get("things.search"))}'
# who funds what, in documents about the ocean?
curl '${urlFor(BY_NAME.get("relations.list"))}'
# ask in plain words (a kept answer returns at once)
curl '${urlFor(BY_NAME.get("ask"))}'
\`\`\`

## What is in the store

The machine reads sources (news feeds, journals, an account's posts with the pages they link to). Each **document** is analysed by a language model into the **things** it names and the **relations** it states between them, each relation with the sentence it came from. The same thing named in many documents becomes one thing, with a count of how often it was seen. Every thing has one of five top kinds (${KINDS.map((k) => "`" + k + "`").join(", ")}) and a narrower **kind** the machine proposed for it.

Three cautions for anyone building on it:

- **It is a machine's reading.** Things can be merged wrongly or split in two, and a relation can be misread. Every relation and attribute comes with its document; follow it before relying on it.
- **\`seen\` is the confidence you have.** A thing seen once is a lead. A thing seen in forty documents exists.
- **It knows only what it has read.** Absence here is not absence in the world. \`ask\` says what the store lacks in \`gaps\`.

## Conventions

**Answers.** Every answer is JSON. Success is \`{"data": ..., "meta": {...}}\`. Failure is \`{"error": {"code": "...", "message": "...", "docs": "..."}}\` with a matching HTTP status.

**Lists** carry \`meta.count\`, \`meta.limit\`, \`meta.offset\` and \`meta.more\`. When \`more\` is true, ask again with \`offset\` raised by \`limit\`.

**Ids** are opaque strings. Take them from a search and pass them back unchanged.

**Dates** are ISO 8601 in UTC.

**Errors**

| Status | \`code\` | Meaning |
|---|---|---|
| 400 | \`missing_parameter\`, \`bad_parameter\` | The message names the parameter and what it should be. |
| 404 | \`not_found\`, \`no_such_request\` | No such thing, document or request. |
| 429 | \`rate_limited\` | Too many requests, or the day's budget for new questions is spent. \`retry-after\` says how many seconds to wait. |
| 500 | \`internal\` | A fault here. It has been logged. |

**Limits.** ${LIMITS.perMinute} requests a minute for one address, and ${LIMITS.askPerMinute} a minute for \`ask\`. The headers \`ratelimit-limit\` and \`ratelimit-remaining\` say where you stand. New questions also share a small daily budget across all callers.

**Stability.** Within version 1, fields are added and never removed or renamed. A change that would break a caller becomes version 2 at a new address, and version 1 stays.

**Text.** A document comes back as its title, address, date and a summary, with what was found in it. Its text is not given; read it at its address. Quotes are single sentences, given as evidence.

## Requests

${REQUESTS.map((r) => `### \`${r.name}\`

\`GET ${BASE}${r.path}\`

${r.summary}${r.detail ? " " + r.detail : ""}

${Object.keys(r.params).length ? "| Parameter | Type | Meaning |\n|---|---|---|\n" + paramRows(r) + "\n\n" : ""}Returns \`${r.returns}\`. Example: \`${urlFor(r)}\``).join("\n\n")}

## Shapes

${Object.entries(SHAPES).map(([n, s]) => `### ${n}

${s.about}${s.extends ? ` All the fields of \`${s.extends}\`, and:` : ""}

| Field | Type | Meaning |
|---|---|---|
${Object.entries(s.fields).map(([f, [t, about]]) => `| \`${f}\` | ${t.replace(/\|/g, " or ")} | ${about} |`).join("\n")}`).join("\n\n")}

## Over socket.io

For a program that keeps a connection open, or wants to watch a question being answered. Connect to the namespace \`/v1\` and send the event \`request\` with a request's name and parameters; the answer comes through the acknowledgement, in the same envelope as over HTTP, with \`status\` beside it.

\`\`\`js
import { io } from "socket.io-client";
const api = io("${SITE}/v1");

const call = (name, params = {}) => api.timeout(120000).emitWithAck("request", { name, params });

const found = await call("things.search", { q: "wellcome trust" });
// → { status: 200, data: [ ...Thing ], meta: { request: "things.search", count, limit, offset, more } }

api.on("progress", (p) => console.log(p.step));          // what the model is doing, while \`ask\` works
const answer = await call("ask", { q: "Who funds research on kelp forests?" });

api.on("things", (things) => console.log(things.length, "new things"));   // after \`watch\`
await api.emitWithAck("watch", { what: "things" });       // new things as they are found, about twice a minute
\`\`\`

| Event you send | Payload | Acknowledgement |
|---|---|---|
| \`request\` | \`{ name, params }\` | \`{ status, data, meta }\` or \`{ status, error }\` |
| \`describe\` | none | The description at \`${BASE}\` |
| \`watch\` | \`{ what: "things" }\` | \`{ status: 200, data: { watching: ["things"] } }\` |
| \`unwatch\` | \`{ what: "things" }\` | the same |

| Event you receive | Payload | When |
|---|---|---|
| \`progress\` | \`{ request: "ask", step }\` | While a new question is being answered: one line for each look the model takes. |
| \`things\` | \`Thing[]\` | After \`watch\`: things found since the last such event. |

The request names are the ones above (\`things.search\`, \`relations.list\`, ...). The same limits apply, counted for the connection's address. One \`ask\` at a time for a connection.

## For agents

If you are a language model using this service for someone:

1. **For a question about who, which or what, start with \`ask\`.** It does the searching and reading and returns rows with their documents. Check \`cached\` and \`asked\` to see how old the answer is, and read \`gaps\`.
2. **To check or extend an answer, go to the data.** \`things.search\` for a name, then \`things.get\` for its relations and documents. \`relations.list\` with a predicate (\`funds\`, \`works-for\`, \`leads\`, \`member-of\`, \`produces\`) and words in \`q\` to find, say, funders in a field. \`documents.search\` for the documents themselves.
3. **Report \`seen\`, and cite documents by their \`url\`.** Do not present a thing seen once as established.
4. **People and organisations are both kind \`agent\`**; the narrower \`type\` (person, company, foundation, university) tells them apart.
5. **Search words are matched by stem and any may match.** Put a phrase in double quotes to require it. Different communities use different words for the same subject, so try more than one.
6. **Do not loop over \`ask\`.** New questions share one small daily budget. Use the data requests for volume; they are cheap.
`;
export const llms = () => `# ontology.monster\n\n> ${describe().about}\n\nRead only, no key. Every answer is JSON: {"data", "meta"} or {"error": {"code", "message"}}. Full documentation: ${SITE}/developers (markdown: https://github.com/anselm/ontology-scraper/blob/main/docs/api.md). OpenAPI: ${SITE}${BASE}/openapi.json. Socket.io: namespace /v1, event "request" with {name, params}.\n\n## Requests\n\n${REQUESTS.map((r) => `- [${r.name}](${urlFor(r)}): GET ${BASE}${r.path}${Object.keys(r.params).length ? " (" + Object.entries(r.params).map(([k, d]) => k + (d.required ? "" : "?")).join(", ") + ")" : ""}. ${r.summary} Returns ${r.returns}.`).join("\n")}\n\n## How to use it\n\n- For who, which or what questions start with ask; it returns rows with the documents they rest on, and says what the store lacks in gaps.\n- To check or go further: things.search, then things.get for relations and documents; relations.list with predicate (${PREDICATES.join(", ")}) and words in q; documents.search for full text.\n- seen is how many documents named a thing. A thing seen once is a lead, not a fact. Cite documents by their url.\n- People and organisations are both kind agent; type tells them apart.\n- Lists page with limit and offset; meta.more says whether more follow.\n- Limits: ${LIMITS.perMinute} requests a minute, ${LIMITS.askPerMinute} a minute for ask, and new questions share a small daily budget. Do not loop over ask.\n`;
