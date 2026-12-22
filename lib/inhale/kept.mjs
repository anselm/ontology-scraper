// The page as it was fetched, kept so that a change to the extractor can read a document again without asking its site.
// It lives in its own collection (`pages`, one row per document, the same id, compressed), not in the document's row.
// Until 22 December 2026 it was a field of the document (`pageHtml`), and it was nine tenths of the database: 6 GB of
// pages in a collection whose every other field came to 0.4 GB. Every claim of a document for any phase read its page
// too, the cache held pages and little else, and the database was killed for memory about once a day
// (devlog/20261222-the-page-beside-the-document.md). Nothing but the extract phase reads a kept page, and nothing serves one.
import { gzipSync, gunzipSync } from "node:zlib"; import { pages } from "../store.mjs";
const MAX = 4e6; // characters; a longer page is cut, the extractor reads from the top
export const pack = (html) => gzipSync(Buffer.from(String(html).slice(0, MAX), "utf8"));
export const unpack = (z) => (z ? gunzipSync(Buffer.from(typeof z.value === "function" ? z.value() : z)).toString("utf8") : ""); // the driver hands bytes back as its own Binary
export async function keep(id, html) { if (!html) return; const z = pack(html); await pages.upsert(id, { z, chars: html.length, bytes: z.length, at: new Date() }); }
export async function kept(id) { const p = await pages.get(id, { z: 1 }); try { return p?.z ? unpack(p.z) : ""; } catch { return ""; } }
