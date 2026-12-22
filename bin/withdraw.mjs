#!/usr/bin/env node
// Take back what the analysis of some documents put into the graph, when what was analysed turns out not to have been
// the document (a subscription notice read as an article, a wrong page). Reads document ids, one a line, on standard input.
//   bin/withdraw.mjs            say what would be taken back, change nothing
//   bin/withdraw.mjs --apply    take it back
//   bin/withdraw.mjs --apply --reread   and queue the documents to be read again from the start, their text removed
// Taken back: the documents' claims; each thing and relation they alone stated (a kind loses the instance, the two ends of
// a relation lose the link); from a thing or relation other documents also stated, these documents' lines of provenance
// and their count of mentions; the documents' analyses and their lists of things. Not taken back, because the record does
// not say which document gave them: an alias, a description or a place a thing first got from one of these documents, the
// small rise in a kind's score, and first and last seen dates. A kind left with no instances is left.
import "../lib/env.mjs"; import { readFileSync } from "node:fs"; import { content, entities, claims, analyses, close } from "../lib/store.mjs";
const APPLY = process.argv.includes("--apply"), REREAD = process.argv.includes("--reread");
const ids = [...new Set(readFileSync(0, "utf8").split("\n").map((s) => s.trim()).filter(Boolean))]; if (!ids.length) { console.error("no document ids on standard input"); process.exit(1); }
const D = new Set(ids), known = await content.count({ _id: { $in: ids } }); if (known !== ids.length) { console.error(`${ids.length - known} of ${ids.length} ids are not documents; nothing done`); await close(); process.exit(1); }
const touched = await entities.find({ "components.provenance.sources.content": { $in: ids } }, { projection: { kind: 1, "components.meta.label": 1, "components.provenance.sources.content": 1, "components.kinds.items.prototype": 1, "components.relation.subject": 1, "components.relation.object": 1, "stats.mentions": 1 } });
const mine = (e) => (e.components?.provenance?.sources || []).filter((s) => D.has(s.content)).length, alone = (e) => { const all = (e.components?.provenance?.sources || []).length, k = mine(e); return all - k === 0 && (e.stats?.mentions || 0) <= k; };
const rels = touched.filter((e) => e.kind === "relation"), inst = touched.filter((e) => e.kind === "instance"), out = { claims: await claims.count({ content: { $in: ids } }), relationsRemoved: 0, relationsKept: 0, thingsRemoved: 0, thingsKept: 0, thingsHeldByOtherRelations: 0, analyses: await analyses.count({ content: { $in: ids } }) };
const goneRel = rels.filter(alone), keptRel = rels.filter((e) => !alone(e)), cand = inst.filter(alone), goneRelIds = new Set(goneRel.map((r) => r._id));
// a thing only these documents stated may still be an end of a relation another document stated: then it stays
const held = new Set(); if (cand.length) for (const r of await entities.find({ kind: "relation", $or: [{ "components.relation.subject": { $in: cand.map((e) => e._id) } }, { "components.relation.object": { $in: cand.map((e) => e._id) } }] }, { projection: { "components.relation.subject": 1, "components.relation.object": 1 } })) if (!goneRelIds.has(r._id)) { held.add(r.components.relation.subject); held.add(r.components.relation.object); }
const goneInst = cand.filter((e) => !held.has(e._id)), keptInst = inst.filter((e) => !goneInst.includes(e));
Object.assign(out, { relationsRemoved: goneRel.length, relationsKept: keptRel.length, thingsRemoved: goneInst.length, thingsKept: keptInst.length, thingsHeldByOtherRelations: cand.length - goneInst.length });
console.log(`${ids.length} documents`); console.log(out); console.log("things to remove, a sample:", goneInst.slice(0, 12).map((e) => e.components?.meta?.label).join("; "));
if (!APPLY) { console.log("nothing changed (--apply to take it back)"); await close(); process.exit(0); }
const pull = (e) => entities.modify({ _id: e._id }, { $pull: { "components.provenance.sources": { content: { $in: ids } } }, $inc: { "stats.mentions": -mine(e) } });
await claims.remove({ content: { $in: ids } });
for (const r of goneRel) { await entities.remove({ _id: r._id }); await entities.modify({ _id: { $in: [r.components.relation.subject, r.components.relation.object] }, "stats.degree": { $gt: 0 } }, { $inc: { "stats.degree": -1 } }); }
for (const r of keptRel) await pull(r);
for (const e of goneInst) { await entities.remove({ _id: e._id }); const pids = (e.components?.kinds?.items || []).map((i) => i.prototype).filter(Boolean); if (pids.length) await entities.modify({ _id: { $in: pids }, "stats.instances": { $gt: 0 } }, { $inc: { "stats.instances": -1 } }); }
for (const e of keptInst) { await pull(e); await entities.modify({ _id: e._id }, { $pull: { "components.kinds.items.$[].sources": { $in: ids } } }); }
await analyses.remove({ content: { $in: ids } });
await content.modify({ _id: { $in: ids } }, { $unset: { entityIds: "", analysis: "", "phases.analyze": "", "phases.resolve": "", ...(REREAD ? { text: "", extractor: "" } : {}) }, ...(REREAD ? { $set: { "phases.extract.status": "pending", "phases.extract.attempt": 0 } } : {}) });
console.log(`taken back${REREAD ? "; the documents are queued to be read again" : ""}`); await close();
