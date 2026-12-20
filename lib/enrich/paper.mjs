// Behind a paper are people, institutions and funders that the post or article about it seldom names. Where a
// document is, or links to, a paper with a DOI or an arXiv number, this phase asks OpenAlex (api.openalex.org, an open
// index of scholarly works; no key) for its record and writes it at the head of the document's text: title, year,
// venue, authors with their institutions, funders. The analysis then finds those people and organisations like any
// others, with "works-for" and "funds" relations. A document already analysed keeps the record (`papers`) but is not
// read again unless PAPER_REREAD=1: reading again costs a model call and it is not yet checked that resolving a
// document twice leaves the counts of mentions right. A paper OpenAlex does not know is marked so and not asked again.
// The request carries a generic agent and no address of ours.
import { content } from "../store.mjs"; import * as pipe from "../pipeline.mjs";
export const PAPER_VERSION = 1, PHASE = "paper"; const REREAD = process.env.PAPER_REREAD === "1"; const AGENT = "ontology-scraper (+https://ontology.monster)";
const HOSTS = /arxiv\.org|doi\.org|nature\.com\/articles|science\.org\/doi|pnas\.org\/doi|wiley\.com\/doi|springer\.com\/article|sciencedirect\.com|copernicus\.org\/articles|mdpi\.com|plos\.org|frontiersin\.org|royalsocietypublishing|biorxiv\.org|ecoevorxiv|cell\.com|tandfonline\.com\/doi|iop\.org\/article|agupubs|acm\.org\/doi/i;
// the DOI an address stands for, if it can be told from the address alone
export function doiOf(url) {
  const u = String(url || ""); let m;
  if ((m = u.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i))) return "10.48550/arXiv." + m[1];
  if ((m = u.match(/nature\.com\/articles\/([a-z0-9-]+)/i)) && !/^d\d/.test(m[1])) return "10.1038/" + m[1]; // d41586-... are news pieces, not papers
  if ((m = decodeURIComponent(u).match(/\b(10\.\d{4,9}\/[^\s?#"<>]+)/))) return m[1].replace(/[.,;)]+$/, "").replace(/\/(full|abstract|pdf|epdf|meta)$/i, "").replace(/\.pdf$/i, "");
  return "";
}
export const candidates = (doc) => [...new Set([doc.url, ...(doc.links || []).map((l) => l.url)].map(doiOf).filter(Boolean))].slice(0, 3);
export async function lookup(doi) {
  const r = await fetch(`https://api.openalex.org/works/https://doi.org/${encodeURI(doi)}`, { headers: { "user-agent": AGENT, accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return null; if (!r.ok) throw Object.assign(new Error("openalex " + r.status), { unavailable: r.status === 429 || r.status >= 500 }); const w = await r.json();
  return { doi, title: w.title || w.display_name || "", year: w.publication_year || null, venue: w.primary_location?.source?.display_name || "", cited: w.cited_by_count || 0,
    authors: (w.authorships || []).slice(0, 40).map((a) => ({ name: a.author?.display_name || "", institutions: (a.institutions || []).map((i) => i.display_name).filter(Boolean).slice(0, 3) })).filter((a) => a.name), authorsInAll: (w.authorships || []).length,
    funders: [...new Set([...(w.funders || []).map((f) => f.display_name), ...(w.awards || []).map((g) => g.funder_display_name)].filter(Boolean))].slice(0, 20) };
}
export const recordText = (p) => `PAPER RECORD (OpenAlex): "${p.title}"${p.venue ? ", " + p.venue : ""}${p.year ? ", " + p.year : ""}. Authors: ${p.authors.slice(0, 25).map((a) => a.name + (a.institutions.length ? " (" + a.institutions.join("; ") + ")" : "")).join(", ")}${p.authorsInAll > 25 ? `, and ${p.authorsInAll - 25} more` : ""}.${p.funders.length ? " Funded by: " + p.funders.join(", ") + "." : ""}`;
let queue = [], looked = 0;
export async function paperOne(log = () => {}) {
  // candidates are found through the indexes on a document's address and its links' addresses, then claimed one by one by id:
  // a claim that had to test every document's addresses would read the whole collection each time
  if (!queue.length) { if (Date.now() - looked < 10 * 60e3) return false; looked = Date.now(); const untried = { "phases.paper.status": { $exists: false } }, only = { projection: { _id: 1, "phases.extract.status": 1 }, limit: 300 }; // two lookups, each decided in its own index (status with the address, status with the links' addresses) and told which, since the planner chose the lease index and read 20,000 rows; no sort, which would read rows too
    queue = [...new Set([...(await content.find({ ...untried, url: HOSTS }, { ...only, hint: { "phases.paper.status": 1, url: 1 } })), ...(await content.find({ ...untried, "links.url": HOSTS }, { ...only, hint: { "phases.paper.status": 1, "links.url": 1 } }))].filter((d) => d.phases?.extract?.status === "done").map((d) => d._id))]; if (!queue.length) return false; }
  const doc = await pipe.claim("content", PHASE, PAPER_VERSION, { _id: queue.shift(), text: { $exists: true } });
  if (!doc) return true;
  try {
    const found = []; for (const doi of candidates(doc)) { const p = await lookup(doi); if (p && p.authors.length) found.push(p); await new Promise((r) => setTimeout(r, 300)); }
    if (!found.length) { await pipe.skip("content", PHASE, doc._id, PAPER_VERSION, candidates(doc).length ? "not in OpenAlex" : "no DOI in its addresses"); return true; }
    const block = found.map(recordText).join("\n"), text = doc.text.startsWith("PAPER RECORD") ? doc.text : (block + "\n\n" + doc.text).slice(0, 60000);
    await pipe.done("content", PHASE, doc._id, PAPER_VERSION, { text, papers: found, ...(REREAD && doc.phases?.analyze?.status === "done" ? { "phases.analyze.status": "pending", "phases.analyze.attempt": 0, "phases.resolve.status": "pending", "phases.resolve.attempt": 0 } : {}) });
    log(`${doc._id.slice(0, 8)} paper: ${found.map((p) => `${p.authors.length} authors, ${p.funders.length} funders`).join("; ")}: ${found[0].title.slice(0, 60)}`);
  } catch (e) { if (e.unavailable) { await pipe.release("content", PHASE, doc._id); log("paper lookups paused: " + e.message); return false; } await pipe.fail("content", PHASE, doc._id, e); log(`${doc._id.slice(0, 8)} paper failed: ${e.message}`); }
  return true;
}
