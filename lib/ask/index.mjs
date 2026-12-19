// The question box. A reader types a question in plain words ("who is building models of ecosystems?", "what is
// happening to fisheries off Peru?") and a model answers it from this database and nothing else. It does not get the
// database loaded into its context; it gets tools and looks several times, the way a person would: search what was
// written, see who and what appears in the matching documents, open a thing to read its relations and the sentences
// behind them, then answer with rows (things, each with the documents that support it) and say what the store lacks.
//   - The thing asked about rarely goes by one name, so the prompt tells the model to search several phrasings.
//   - Documents and things are handed to the model as short references (D3, E7) kept for the one question; the answer
//     comes back in those and is resolved here, so a row always points at a real entity or document or at neither.
//   - Article bodies are searched and the model may read an opening, but the answer carries only short quotes and links.
//   - Every question is kept in `asks` (question, answer, steps, dollars) and the same question is answered from there
//     from then on, until someone asks for it afresh. A day's new questions stop at ASK_CAP_USD.
import { randomUUID } from "node:crypto"; import { content, analyses, entities, asks } from "../store.mjs"; import { chat, spentTodayOn } from "../analyze/llm.mjs";
import { light, get as openEntity, Fail } from "../service.mjs"; import { PREDICATES } from "../analyze/extract.mjs";
const MODEL = process.env.OPENROUTER_MODEL_ASK || "anthropic/claude-haiku-5.5", CAP_USD = Number(process.env.ASK_CAP_USD || 2), MAX_ROUNDS = Number(process.env.ASK_ROUNDS || 9), MAX_Q = 400, OUT = 7000;
const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }, day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const KINDS = ["person", "organisation", "place", "thing", "event", "work", "any"];

const SYSTEM = `You answer questions from one database and from nothing else. The database is built by a machine that reads public news feeds (broadcasters, institutions, science journals) and one person's reading list of posts about mapping, simulation, ecosystems and climate, each post with the page it links to. From every document it has extracted the things mentioned (people, organisations, places, things, events, works), what kind each is, and relations between them (${PREDICATES.join(", ")}), each with the sentence it came from.

How to work:
- Look before answering, and look more than once. What a question asks about rarely goes by one name: "digital twin" is also called a world model, an Earth system model, a scenario simulation, a forecast model, a foundation model. Search several phrasings, each a few plain words.
- For "who" and "which organisations" questions use entities_in_documents: it counts who appears in the documents that match a search. Appearing is not doing. Before you list someone, open the entity or the document and check their part: built it, funds it, studies it, or only commented or was quoted.
- For "who funds", "who made", "who leads", also use find_relations with that predicate.
- For "what issues" or "what is happening" questions, search documents and group what you find; a row is then an issue or event; give its place reference when a document names a place the store holds, so it can be shown on a map.
- Prefer things with more than one supporting document, and say when a row rests on one.
- Use only what the tools return. Do not add people, organisations or facts from your own memory, even well known ones. If the store holds little on the question, say so plainly and say what kind of source would be needed; a short honest answer is better than a padded one.
- Finish by calling answer. Give as many rows as the question asks for when the store supports them, and fewer when it does not. Each row's "why" is one sentence saying what they did or what it is, from the documents. Quote at most a few words. References (E7, D3) go only in the ref, place and docs fields, never inside text, why or gaps: a reader does not see them. Write text and gaps about the subject and the evidence only; say nothing of tools, references, searches or maps.`;

const TOOLS = [
  { name: "search_documents", description: "Full-text search over the documents (title, opening and body). Returns up to 20: reference, date, source, title, a summary, and the main things mentioned. Words are matched by stem and any may match; put a phrase in double quotes to require it.", parameters: { type: "object", properties: { query: { type: "string" }, source: { type: "string", description: "optional: only this source id, for example x-anselm for the reading list" }, since: { type: "string", description: "optional: only documents published on or after this date, YYYY-MM-DD" } }, required: ["query"] } },
  { name: "entities_in_documents", description: "Who or what appears in the documents matching a full-text search, counted by how many of those documents mention them. Returns up to 50 of one kind with a description and the count.", parameters: { type: "object", properties: { query: { type: "string" }, kind: { type: "string", enum: KINDS }, source: { type: "string" }, since: { type: "string" } }, required: ["query", "kind"] } },
  { name: "search_entities", description: "Find things by name, alias or description. Returns up to 25 with kind, description and how often they are mentioned.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "open_entity", description: "Everything known about one thing: its kind, description, place, its relations to other things with the sentence each came from, and the documents that mention it.", parameters: { type: "object", properties: { ref: { type: "string", description: "an entity reference such as E7" } }, required: ["ref"] } },
  { name: "open_document", description: "One document: its summary, the things it mentions, the relations it states with their sentences, and its opening.", parameters: { type: "object", properties: { ref: { type: "string", description: "a document reference such as D3" } }, required: ["ref"] } },
  { name: "find_relations", description: "Relations with one predicate, for example funds, produces, leads, works-for, opposes, affects. With `about`, only relations touching things that appear in documents matching that search; without it, the most often stated.", parameters: { type: "object", properties: { predicate: { type: "string", enum: PREDICATES }, about: { type: "string" } }, required: ["predicate"] } },
  { name: "answer", description: "Give the final answer. Call this once, last.", parameters: { type: "object", properties: {
    text: { type: "string", description: "the answer in plain prose: two to five sentences that answer the question and say how well the store supports it. It must not repeat the rows; the rows carry the detail" },
    rows: { type: "array", description: "the people, organisations, places, issues or things the answer names, best supported first", items: { type: "object", properties: { ref: { type: "string", description: "the entity reference (E7) when the row is a thing in the store, else empty" }, place: { type: "string", description: "for an issue or event, the entity reference of the place where it is (a country, region, river, city), when the store has one; else empty" }, label: { type: "string" }, kind: { type: "string", description: "person, organisation, place, project, issue, event or other" }, why: { type: "string" }, docs: { type: "array", items: { type: "string" }, description: "document references that support the row" } }, required: ["label", "kind", "why", "docs"] } },
    gaps: { type: "string", description: "what the store lacks for this question, one or two sentences, or empty" } }, required: ["text", "rows"] } },
].map((f) => ({ type: "function", function: f }));

// one question's table of references
function refs() {
  const d = new Map(), e = new Map(), dr = new Map(), er = new Map();
  return { D: (id) => { if (!d.has(id)) { d.set(id, "D" + (d.size + 1)); dr.set("D" + d.size, id); } return d.get(id); }, E: (id) => { if (!e.has(id)) { e.set(id, "E" + (e.size + 1)); er.set("E" + e.size, id); } return e.get(id); },
    doc: (ref) => dr.get(String(ref || "").trim().toUpperCase()), ent: (ref) => er.get(String(ref || "").trim().toUpperCase()) };
}
const scope = (p) => ({ ...(p.source ? { source: String(p.source) } : {}), ...(p.since && !isNaN(new Date(p.since)) ? { published: { $gte: new Date(p.since) } } : {}) });
const isKind = (e, kind) => { const l = light(e), person = /^(person|people|human)$/i.test(l.prototype); return kind === "any" || !kind ? true : kind === "person" ? l.top === "agent" && person : kind === "organisation" ? l.top === "agent" && !person : l.top === kind; };
const entLine = (R, e, extra = "") => { const l = light(e); return `${R.E(e._id)} | ${l.label} | ${l.prototype || l.top} | ${extra}${l.mentions} mentions${l.location ? " | placed" : ""} | ${cut(l.description, 160)}`; };

const RUN = {
  async search_documents(p, R) {
    const rows = await content.textSearch(String(p.query || ""), scope(p), 20, { title: 1, published: 1, source: 1, analysis: 1, entityIds: 1, summary: 1 }); if (!rows.length) return "no documents match";
    const sums = new Map((await analyses.find({ _id: { $in: rows.map((r) => r.analysis).filter(Boolean) } }, { projection: { summary: 1, entities: 1 } })).map((a) => [a._id, a]));
    return rows.map((r) => { const a = sums.get(r.analysis); return `${R.D(r._id)} | ${day(r.published)} | ${r.source} | ${cut(r.title, 110)} | ${cut(a?.summary || r.summary, 220)}${a ? " | mentions: " + cut((a.entities || []).slice(0, 8).map((x) => x.name).join(", "), 160) : " | not analysed yet"}`; }).join("\n");
  },
  async entities_in_documents(p, R) {
    const docs = await content.textSearch(String(p.query || ""), { ...scope(p), entityIds: { $exists: true } }, 300, { entityIds: 1 }); if (!docs.length) return "no analysed documents match";
    const n = new Map(); for (const d of docs) for (const id of new Set(d.entityIds || [])) n.set(id, (n.get(id) || 0) + 1);
    const top = [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 1500).map(([id]) => id);
    const es = (await entities.find({ _id: { $in: top }, kind: "instance" }, { projection: { components: 1, stats: 1, top: 1 } })).filter((e) => isKind(e, p.kind)).sort((a, b) => n.get(b._id) - n.get(a._id) || (b.stats?.mentions || 0) - (a.stats?.mentions || 0)).slice(0, 50);
    return `${docs.length} documents match; ${p.kind} appearing in them:\n` + (es.map((e) => entLine(R, e, `in ${n.get(e._id)} of them | `)).join("\n") || "none of that kind");
  },
  async search_entities(p, R) { const rows = await entities.textSearch(String(p.query || ""), { kind: "instance" }, 25, { components: 1, stats: 1, top: 1 }); return rows.map((e) => entLine(R, e)).join("\n") || "nothing by that name"; },
  async open_entity(p, R) {
    const id = R.ent(p.ref); if (!id) return "no such reference; use one returned by a search"; let e; try { e = await openEntity({ id }); } catch { return "not found"; }
    const rel = e.relations.slice(0, 40).map((r) => `- ${r.from?.label || "?"} ${r.predicate} ${r.to?.label || "?"}${r.from?.id && r.from.id !== id ? " (" + R.E(r.from.id) + ")" : ""}${r.to?.id && r.to.id !== id ? " (" + R.E(r.to.id) + ")" : ""}: "${cut(r.quotes?.[r.quotes.length - 1]?.quote || r.surface, 200)}"`).join("\n");
    const src = e.sources.slice(0, 15).map((s) => `- ${R.D(s.content)} | ${day(s.published)} | ${s.source} | ${cut(s.title, 100)}${s.quote ? ' | "' + cut(s.quote, 180) + '"' : ""}`).join("\n");
    return `${p.ref} ${e.label} | ${e.prototype} (${e.top}) | ${e.mentions} mentions, seen ${day(e.firstSeen)} to ${day(e.lastSeen)}${e.location ? ` | at ${e.location.lat.toFixed(2)}, ${e.location.lon.toFixed(2)}` : ""}\n${cut(e.description, 400)}\nRelations:\n${rel || "- none"}\nDocuments:\n${src || "- none"}`;
  },
  async open_document(p, R) {
    const id = R.doc(p.ref); if (!id) return "no such reference; use one returned by a search"; const c = await content.get(id, { title: 1, url: 1, source: 1, published: 1, analysis: 1, text: 1, author: 1, entityIds: 1 }); if (!c) return "not found";
    const a = c.analysis ? await analyses.get(c.analysis) : null;
    const es = c.entityIds?.length ? await entities.find({ _id: { $in: c.entityIds.slice(0, 60) }, kind: "instance" }, { projection: { components: 1, stats: 1, top: 1 } }) : [];
    return `${p.ref} | ${day(c.published)} | ${c.source} | ${c.title}\n${a ? "Summary: " + cut(a.summary, 500) + "\nThings: " + (es.length ? es.map((e) => { const l = light(e); return `${l.label} (${R.E(e._id)}, ${l.prototype || l.top}${l.location ? ", placed" : ""})`; }).join("; ") : (a.entities || []).map((x) => `${x.name} [${x.prototype}]`).join("; ")) + "\nRelations:\n" + (a.relations || []).slice(0, 30).map((r) => `- ${r.from} ${r.predicate} ${r.to}: "${cut(r.quote, 180)}"`).join("\n") : "Not analysed yet."}\nOpening: ${cut(c.text, 1800)}`;
  },
  async find_relations(p, R) {
    if (!PREDICATES.includes(p.predicate)) return "unknown predicate"; const q = { kind: "relation", "components.relation.predicate": p.predicate };
    if (p.about) { const docs = await content.textSearch(String(p.about), { entityIds: { $exists: true } }, 300, { entityIds: 1 }); const ids = [...new Set(docs.flatMap((d) => d.entityIds || []))].slice(0, 4000); if (!ids.length) return "no analysed documents match"; q.$or = [{ "components.relation.subject": { $in: ids } }, { "components.relation.object": { $in: ids } }]; }
    const rels = await entities.find(q, { sort: { "stats.mentions": -1 }, limit: 60, projection: { components: 1, stats: 1 } }); if (!rels.length) return "no such relations";
    const ends = new Map((await entities.find({ _id: { $in: [...new Set(rels.flatMap((r) => [r.components.relation.subject, r.components.relation.object]))] } }, { projection: { components: 1, stats: 1, top: 1 } })).map((e) => [e._id, e]));
    return rels.map((r) => { const a = ends.get(r.components.relation.subject), b = ends.get(r.components.relation.object), s = (r.components.provenance?.sources || []).slice(-1)[0]; if (!a || !b) return null;
      return `${light(a).label} (${R.E(a._id)}) ${p.predicate} ${light(b).label} (${R.E(b._id)})${s ? ` | ${R.D(s.content)} ${day(s.published)} | "${cut(s.quote, 170)}"` : ""}`; }).filter(Boolean).join("\n");
  },
};
const said = { search_documents: (a) => `searching documents for “${a.query}”`, entities_in_documents: (a) => `counting each ${a.kind === "any" ? "thing" : a.kind} in documents about “${a.query}”`, search_entities: (a) => `looking up “${a.query}”`, open_entity: (a, R, names) => `reading about ${names.get(String(a.ref).toUpperCase()) || a.ref}`, open_document: (a) => `reading document ${a.ref}`, find_relations: (a) => `looking for who ${a.predicate}${a.about ? " around “" + a.about + "”" : ""}` };

let running = 0;
// ask({q}) → { id, question, text, rows, documents, gaps, steps, usd, ms, model, cached }. `onStep(text)` is called as it works.
export async function ask(p = {}, onStep = () => {}) {
  const question = String(p.q || "").replace(/\s+/g, " ").trim(); if (question.length < 8) throw new Fail(400, "ask a whole question"); if (question.length > MAX_Q) throw new Fail(400, `keep it under ${MAX_Q} characters`);
  const key = question.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
  // an answer is kept and given again to the same question, however long ago; `fresh` asks anew (the store has grown since)
  if (!p.fresh) { const [old] = await asks.find({ key, failed: { $ne: true } }, { sort: { at: -1 }, limit: 1 }); if (old) return { ...shape(old), cached: true }; }
  if ((await spentTodayOn("ask")) >= CAP_USD) throw new Fail(429, "today's questions are used up; the box opens again at midnight UTC");
  if (running >= 2) throw new Fail(429, "two questions are being answered; try again in a minute"); running++;
  const R = refs(), names = new Map(), steps = [], t0 = Date.now(); let usd = 0, final = null, model = MODEL;
  const step = (s) => { steps.push(s); try { onStep(s); } catch {} };
  const messages = [{ role: "system", content: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }] }, { role: "user", content: `Today is ${day(new Date())}. Question: ${question}` }];
  try {
    for (let round = 0; round < MAX_ROUNDS && !final; round++) {
      const last = round === MAX_ROUNDS - 1; if (last) messages.push({ role: "user", content: "Answer now with what you have: call answer." });
      const r = await chat("ask", messages, TOOLS, { model: MODEL, maxTokens: 6000, ...(last ? { toolChoice: { type: "function", function: { name: "answer" } } } : {}) }); usd += r.usage.cost || 0; model = r.model;
      const m = r.message, calls = m.tool_calls || []; messages.push({ role: "assistant", content: m.content || "", ...(calls.length ? { tool_calls: calls } : {}) });
      if (!calls.length) { if (m.content && round > 0) final = { text: m.content, rows: [] }; else messages.push({ role: "user", content: "Use the tools to look, then call answer." }); continue; }
      for (const c of calls) {
        let args = {}; try { args = JSON.parse(c.function.arguments || "{}"); } catch {}
        if (c.function.name === "answer") { final = args; messages.push({ role: "tool", tool_call_id: c.id, content: "received" }); continue; }
        const fn = RUN[c.function.name]; let out; step(said[c.function.name]?.(args, R, names) || c.function.name);
        try { out = fn ? await fn(args, R) : "no such tool"; } catch (e) { out = "that failed: " + cut(e.message, 120); }
        for (const mm of String(out).matchAll(/^(E\d+) \| ([^|]+) \|/gm)) names.set(mm[1], mm[2].trim());
        messages.push({ role: "tool", tool_call_id: c.id, content: cut2(out) });
      }
    }
    if (!final) throw new Error("no answer was reached");
    final = mend(final);
    // resolve the references the answer used
    const rows = []; const docIds = new Set();
    const bare = (t) => String(t || "").replace(/\s*\((?:[DE]\d+)(?:[,;]?\s*(?:and\s+)?[DE]\d+)*[^)]*\)/g, "").replace(/\s+([.,;])/g, "$1"); // a reference the model left in its prose means nothing to a reader
    final.text = bare(final.text); final.gaps = bare(final.gaps);
    for (const r of (final.rows || []).slice(0, 80)) { const eid = R.ent(r.ref), docs = [...new Set([...(r.docs || []), ...(String(r.why || "").match(/D\d+/g) || [])])].map((d) => R.doc(d)).filter(Boolean); r.why = bare(r.why); docs.forEach((d) => docIds.add(d)); rows.push({ entity: eid || "", place: R.ent(r.place) || "", label: cut(r.label, 120), kind: cut(r.kind, 30), why: cut(r.why, 400), docs }); }
    const ents = new Map((await entities.find({ _id: { $in: rows.flatMap((r) => [r.entity, r.place]).filter(Boolean) } }, { projection: { components: 1, stats: 1, top: 1 } })).map((e) => [e._id, light(e)]));
    const docs = await content.find({ _id: { $in: [...docIds] } }, { projection: { title: 1, url: 1, source: 1, published: 1, entityIds: 1 } });
    // where a row is: the place the model named, else a placed place from the row's own documents whose name the row uses (the longest such name), so an issue "in the Sai and Kok rivers" lands on a river and not on a country
    const inDoc = new Map(docs.map((d) => [d._id, d.entityIds || []])), placeIds = [...new Set(docs.flatMap((d) => d.entityIds || []))].slice(0, 3000);
    const placed = new Map((placeIds.length ? await entities.find({ _id: { $in: placeIds }, kind: "instance", top: "place", "components.location.lat": { $exists: true } }, { projection: { components: 1, stats: 1, top: 1 } }) : []).map((e) => [e._id, light(e)]));
    for (const r of rows) { if (r.place || ents.get(r.entity)?.location) continue; const hay = (r.label + " " + r.why).toLowerCase(); let best = null;
      for (const id of new Set(r.docs.flatMap((d) => inDoc.get(d) || []))) { const pl = placed.get(id); if (pl && pl.label.length > 2 && hay.includes(pl.label.toLowerCase()) && (!best || pl.label.length > best.label.length)) best = pl; }
      if (best) { r.place = best.id; ents.set(best.id, best); } }
    const rec = { _id: randomUUID(), key, at: new Date(), question, text: String(final.text || ""), gaps: String(final.gaps || ""), rows: rows.map((r) => { const e = ents.get(r.entity), pl = ents.get(r.place); return { ...r, entity: e ? r.entity : "", place: pl ? r.place : "", placeLabel: pl?.label || "", top: e?.top || "", seen: e?.mentions || 0, location: e?.location || pl?.location || null }; }),
      documents: docs.map((d) => ({ id: d._id, title: d.title, url: d.url, source: d.source, published: d.published })), steps, usd, ms: Date.now() - t0, model };
    await asks.insert(rec); return shape(rec);
  } catch (e) { await asks.insert({ _id: randomUUID(), key, at: new Date(), question, failed: true, error: cut(e.message, 300), steps, usd, ms: Date.now() - t0, model }).catch(() => {}); if (e.unavailable) throw new Fail(503, "the model cannot be asked just now; try again in a few minutes"); throw e; }
  finally { running--; }
}
// The model sometimes writes its arguments in another notation inside the first one (seen 2026-12-19: `text` ending
// "</text><parameter name="rows">[...]", rows then missing), or gives rows as a string of JSON. Take them apart.
export function mend(f) {
  f = { ...f }; const t = String(f.text || ""), i = t.search(/<\/text>|<parameter name=/);
  if (i >= 0) { f.text = t.slice(0, i).trim(); for (const m of t.slice(i).matchAll(/<parameter name="(rows|gaps)">([\s\S]*?)(?=<\/parameter>|<parameter name=|$)/g)) if (!f[m[1]] || (Array.isArray(f[m[1]]) && !f[m[1]].length)) f[m[1]] = m[2].trim(); }
  if (typeof f.rows === "string") { try { f.rows = JSON.parse(f.rows); } catch { f.rows = []; } } if (!Array.isArray(f.rows)) f.rows = [];
  f.rows = f.rows.filter((r) => r && typeof r === "object" && r.label); return f;
}
// the questions already answered, newest first, one line each: a reader can open one without paying for it again
export async function asked(p = {}) { const rows = await asks.find({ failed: { $ne: true } }, { sort: { at: -1 }, limit: 200, projection: { question: 1, key: 1, at: 1, rows: 1 } }); const seen = new Set(), out = []; for (const r of rows) { if (seen.has(r.key)) continue; seen.add(r.key); out.push({ question: r.question, at: r.at, rows: (r.rows || []).length }); if (out.length >= Math.min(+p.limit || 12, 50)) break; } return out; }
const cut2 = (s) => (String(s).length > OUT ? String(s).slice(0, OUT) + "\n[cut]" : String(s));
const shape = (r) => ({ id: r._id, at: r.at, question: r.question, text: r.text, gaps: r.gaps || "", rows: r.rows || [], documents: r.documents || [], steps: r.steps || [], usd: +(r.usd || 0).toFixed(4), ms: r.ms, model: r.model });
