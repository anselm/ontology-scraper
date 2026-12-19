#!/usr/bin/env node
// Bring in a person's posts that another program has already collected, as documents: one post with the pages it links
// to is one document. The file is the inhaler's `inhale export <beat> whole` (github.com/anselm/inhaler): one JSON item a
// line with its text, the pages it links to (state and text) and that program's reading of it, and a last line naming the
// source and the place its fetching had reached. Nothing is fetched and no model is asked here.
//   The post's words and the linked pages' words become the document's text, so the extract phase is already done.
//   A post the other program judged of no use is kept and held back from analysis (skipped, with the reason);
//   `--all` queues those too. The id is the hash of source id and post id, so running it twice adds nothing.
// Usage: bin/import-posts.mjs <file.jsonl> --source x-anselm --title "..." --url https://x.com/anselm [--all] [--dry]
import "../lib/env.mjs"; import { createHash } from "node:crypto"; import { readFileSync } from "node:fs";
import { sources, content, close } from "../lib/store.mjs"; import { EXTRACT_VERSION } from "../lib/inhale/index.mjs"; import { PROMPT_VERSION } from "../lib/analyze/extract.mjs";
const args = process.argv.slice(2), file = args[0], opt = (n, d) => { const i = args.indexOf("--" + n); return i < 0 ? d : args[i + 1]; }, has = (n) => args.includes("--" + n);
const SRC = opt("source"), TITLE = opt("title", SRC), URL_ = opt("url", ""), ALL = has("all"), DRY = has("dry");
if (!file || !SRC) { console.error("usage: bin/import-posts.mjs <file.jsonl> --source <id> [--title ..] [--url ..] [--all] [--dry]"); process.exit(1); }
const sha = (s) => createHash("sha256").update(s).digest("hex"), flat = (s) => String(s || "").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
const date = (s) => (s ? new Date(s * 1000) : new Date());
// the document's words: who posted and when, the post, then each linked page that was read (or its title where it was not)
export function wordsOf(it, owner) {
  const by = (it.url || "").match(/x\.com\/([^/]+)\/status/)?.[1] || "", when = date(it.published).toISOString().slice(0, 10);
  const head = `POST on X by ${it.author || by}${by ? ` (@${by})` : ""}, ${when}${owner && by && by.toLowerCase() !== owner.toLowerCase() ? `, reposted by @${owner}` : ""}:`;
  const parts = [head, (it.text || "").trim()];
  for (const p of it.pages || []) {
    if (p.state === "read" && p.text) parts.push(`\nLINKED PAGE: ${p.title || ""} (${p.url})\n${p.text.trim()}`);
    else if (p.title || p.description) parts.push(`\nLINKED PAGE, not read: ${[p.title, p.description].filter(Boolean).join(". ")} (${p.url})`);
  }
  return { by, text: parts.join("\n").slice(0, 60000) };
}
let seen = 0, added = 0, held = 0, withPage = 0, tail = null; const owner = (URL_.match(/x\.com\/([^/]+)/) || [])[1] || "";
const batch = [], flush = async () => { if (batch.length && !DRY) added += await content.insertMany(batch.splice(0)); else { added += batch.length; batch.length = 0; } };
for (const line of readFileSync(file, "utf8").split("\n")) { // split on the newline only: a post may hold other line separators, which readline would break on
  if (!line.trim()) continue; const it = JSON.parse(line); if (it.sources) { tail = it.sources[0]; continue; }
  if (!it.key) continue; seen++;
  const { by, text } = wordsOf(it, owner), now = new Date(), use = ALL || it.relevant === 1 || it.relevant === true, read = (it.pages || []).some((p) => p.state === "read" && p.text);
  if (read) withPage++; if (!use) held++;
  batch.push({ _id: sha(SRC + ":" + it.key), source: SRC, url: it.url || "", title: `${it.author || by}: ${flat(it.text).slice(0, 110)}`, author: it.author || by, published: date(it.published), dateClaimed: !!it.published,
    summary: (it.text || "").slice(0, 2000), html: "", fetched: date(it.fetched), present: true, gone: false, feedKey: it.key, text, extractor: "import",
    post: { network: "x", id: it.key, by, repostedBy: owner && by.toLowerCase() !== owner.toLowerCase() ? owner : "" },
    links: (it.pages || []).map((p) => ({ url: p.url, state: p.state, title: p.title || "" })),
    inhaler: { id: it.id, relevant: !!it.relevant, summary: it.summary || "", topics: it.topics || [], form: it.category || "", by: it.digest_tier || "" },
    phases: { extract: { status: "done", version: EXTRACT_VERSION, at: now, attempt: 0, error: "" },
      ...(use ? {} : { analyze: { status: "skipped", version: PROMPT_VERSION, at: now, error: "held: the inhaler's reader judged it of no use to the reading list; bin/import-posts.mjs --all or bin/rerun.mjs revives" } }) } });
  if (batch.length >= 200) await flush();
}
await flush();
if (!DRY) {
  // the source is a row like any other, with a status the poller does not act on; where the fetching had reached is kept for the poller that will take it over
  await sources.upsert(SRC, { url: URL_, title: TITLE, publisher: "X", tags: ["reading list", "posts"], note: "a person's posts and reposts with the pages they link to, brought in from the inhaler; not polled here yet", ...(tail ? { reached: { kind: tail.kind, account: tail.url, mark: tail.etag || "", at: tail.last_ok ? new Date(tail.last_ok * 1000) : null } } : {}) }, { status: "import", terms: "" });
  await sources.update(SRC, { "stats.items": await content.count({ source: SRC }), "stats.lastItemAt": new Date() });
}
console.log(`${seen} posts read from the file, ${added} ${DRY ? "would be" : ""} new here, ${withPage} with a linked page's text, ${held} held back from analysis`);
await close();
