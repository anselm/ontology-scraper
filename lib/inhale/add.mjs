// Material added by hand: a pasted blob of text, a list of links, an export from somewhere (bookmarks, a network's
// archive of one's own posts). The keyed page /add sends it here. Links found in it become documents to be fetched like
// any article; the prose around them becomes documents as it stands, cut into parts at blank lines so that each part is
// short enough to be analysed whole. Nothing is fetched and no model is asked here; the phases do the rest.
// The key is ADD_KEY in the machine's private settings. Without one, nothing can be added.
import { createHash, timingSafeEqual } from "node:crypto"; import { sources, content } from "../store.mjs";
const SRC = "added", PART = 6000, MAX_LINKS = 400, MAX_PARTS = 200;
const sha = (s) => createHash("sha256").update(s).digest("hex");
export const allowed = (key) => { const want = process.env.ADD_KEY || ""; if (!want || !key) return false; const a = Buffer.from(sha(String(key))), b = Buffer.from(sha(want)); return timingSafeEqual(a, b); };
export const linksIn = (text) => [...new Set((String(text).match(/https?:\/\/[^\s"'<>)\]]+/g) || []).map((u) => u.replace(/[.,;:!?]+$/, "")))].filter((u) => !/\.(png|jpe?g|gif|svg|webp|css|js|ico|woff2?)(\?|$)/i.test(u));
// prose in parts of at most PART characters, broken at blank lines (then at line ends) so a part reads as a whole
export function partsOf(text) {
  const out = []; let cur = "";
  for (const para of String(text).replace(/\r/g, "").split(/\n\s*\n/)) for (const piece of para.length > PART ? para.match(new RegExp(`[\\s\\S]{1,${PART}}(\\n|$)|[\\s\\S]{1,${PART}}`, "g")) : [para]) {
    if (cur && cur.length + piece.length + 2 > PART) { out.push(cur); cur = ""; } cur += (cur ? "\n\n" : "") + piece.trim(); }
  if (cur.trim()) out.push(cur); return out.filter((p) => p.replace(/https?:\/\/\S+/g, "").replace(/[^\p{L}]/gu, "").length >= 120); // a part that is only links and punctuation is not prose
}
// add({text, title, note}) → { parts, links, already }
export async function add({ text = "", title = "", note = "" } = {}) {
  text = String(text).slice(0, 4_000_000); const now = new Date(), name = String(title || "").replace(/\s+/g, " ").trim().slice(0, 100), links = linksIn(text).slice(0, MAX_LINKS), parts = partsOf(text.replace(/<[^>]+>/g, " ")).slice(0, MAX_PARTS);
  await sources.upsert(SRC, { url: "", title: "Added by hand", publisher: "", tags: ["added"], note: "text and links put in through the keyed page, not polled" }, { status: "import", terms: "" });
  const rows = parts.map((p, i) => ({ _id: sha(SRC + ":" + sha(p)), source: SRC, url: "", title: `${name || p.replace(/\s+/g, " ").slice(0, 80)}${parts.length > 1 ? ` (part ${i + 1} of ${parts.length})` : ""}`, author: "", published: now, dateClaimed: false, summary: p.slice(0, 2000), html: "", fetched: now, present: true, gone: false, text: `ADDED BY HAND${name ? ": " + name : ""}${note ? " (" + String(note).slice(0, 200) + ")" : ""}\n${p}`, extractor: "paste", added: { title: name, part: i + 1, of: parts.length }, phases: { extract: { status: "done", version: 1, at: now, attempt: 0, error: "" } } }));
  let already = 0; const fresh = [];
  for (const u of links) { if (await content.one({ url: u }, { _id: 1 })) { already++; continue; } fresh.push({ _id: sha(SRC + ":" + u), source: SRC, url: u, title: "", author: "", published: now, dateClaimed: false, summary: "", html: "", fetched: now, present: true, gone: false, added: { title: name, link: true }, phases: {} }); }
  const p = await content.insertMany(rows), l = await content.insertMany(fresh);
  await sources.update(SRC, { "stats.items": await content.count({ source: SRC }), "stats.lastItemAt": now });
  return { parts: p, partsSeen: rows.length - p, links: l, already: already + (fresh.length - l) };
}
