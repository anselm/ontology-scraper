// An account's posts and reposts on X, through X's own paid API (api.x.com/2). A source row of kind "x" names the account;
// the key is X_BEARER in the machine's private settings and never in this repository. Carried over from the inhaler
// (github.com/anselm/inhaler, lib/sources/x.mjs) on 2026-12-19.
//   - Every post read is paid for (about a quarter of a cent, December 2026), so only what is newer than the newest
//     post already seen is asked for: `source.x.since`. Never clear it; the import left it where the inhaler had got to.
//   - A repost arrives cut short; the whole post comes with it among the referenced posts, and that is the one kept,
//     under its own address, with who reposted it.
//   - A post is one document together with the pages it links to. This module writes the row with the post's words
//     and its links; `extractPost` (called by the extract phase) reads the linked pages and completes the text.
//   - Without a key the source is left alone and says so. A row is never failed for the lack of a key.
import { createHash } from "node:crypto"; import { content } from "../store.mjs"; import { fetchPage, extract } from "./article.mjs"; import { retry } from "./render.mjs";
const AGENT = "ontology-scraper (+https://ontology.monster)", EVERY_S = 6 * 3600;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const clean = (u) => { try { const a = new URL(u); for (const k of [...a.searchParams.keys()]) if (/^(utm_|linkId$|error$|code$|fbclid$|s$|si$)/.test(k) && !/youtu/.test(a.host)) a.searchParams.delete(k); return a.toString(); } catch { return u; } };
const mine = /^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i, video = /^https?:\/\/([a-z]+\.)?(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv)\//i;
const FIELDS = "expansions=referenced_tweets.id,referenced_tweets.id.author_id,author_id&tweet.fields=created_at,entities,referenced_tweets,note_tweet,public_metrics&user.fields=username,name&max_results=100";
const flat = (s) => String(s || "").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();
export const on = () => !!process.env.X_BEARER;
const head = (p) => `POST on X by ${p.author || p.by}${p.by ? ` (@${p.by})` : ""}, ${new Date(p.published).toISOString().slice(0, 10)}${p.repostedBy ? `, reposted by @${p.repostedBy}` : ""}:`;

// one round for one source: what is newer than the last post seen. Returns { added, since } or throws (the caller backs off).
export async function pollX(s, log = () => {}) {
  const key = process.env.X_BEARER, name = String(s.x?.account || "").replace(/^@/, ""); if (!key) throw Object.assign(new Error("no X_BEARER on this machine"), { nokey: true }); if (!name) throw new Error("the source names no account");
  const call = async (path) => { const r = await fetch(`https://api.x.com/2/${path}`, { headers: { Authorization: `Bearer ${key}`, accept: "application/json", "user-agent": AGENT }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`X ${r.status}: ${(await r.text()).slice(0, 160)}`); return r.json(); };
  const id = s.x?.userId || (await call(`users/by/username/${encodeURIComponent(name)}`)).data?.id; if (!id) throw new Error(`X knows no account ${name}`);
  let newest = s.x?.since || null, token = null, rows = [], pages = 0;
  do {
    const d = await call(`users/${id}/tweets?${FIELDS}${token ? `&pagination_token=${encodeURIComponent(token)}` : ""}${s.x?.since ? `&since_id=${s.x.since}` : ""}`); pages++;
    if (d.meta?.newest_id && (!newest || BigInt(d.meta.newest_id) > BigInt(newest))) newest = d.meta.newest_id;
    const posts = new Map((d.includes?.tweets || []).map((t) => [t.id, t])), users = new Map((d.includes?.users || []).map((u) => [u.id, u]));
    const words = (t) => t.note_tweet?.text || t.text || "", urls = (t) => [...(t.note_tweet?.entities?.urls || []), ...(t.entities?.urls || [])];
    for (const t of d.data || []) {
      const ref = (kind) => posts.get(t.referenced_tweets?.find((r) => r.type === kind)?.id), whole = ref("retweeted") || t, quoted = ref("quoted"), by = users.get(whole.author_id);
      const links = new Map(); let text = words(whole);
      for (const u of [...urls(whole), ...(quoted ? urls(quoted) : [])]) { const to = clean(u.unwound_url || u.expanded_url || ""); if (!to) continue; text = text.replace(u.url, to); if (!mine.test(to)) links.set(to, { url: to, state: "new", title: u.title || "", description: u.description || "" }); }
      if (quoted) text += `\n(quoting ${users.get(quoted.author_id)?.username || "a post"}: ${words(quoted)})`;
      const now = new Date(), published = new Date(whole.created_at || now), handle = by?.username || "", author = by?.name || name, post = { network: "x", id: whole.id, by: handle, repostedBy: whole === t ? "" : name };
      rows.push({ _id: sha(s._id + ":" + whole.id), source: s._id, url: `https://x.com/${handle || "i"}/status/${whole.id}`, title: `${author}: ${flat(text).slice(0, 110)}`, author, published, dateClaimed: true, summary: text.slice(0, 2000), html: "", fetched: now, present: true, gone: false, feedKey: whole.id,
        post: { ...post, words: text }, links: [...links.values()].slice(0, 6), phases: {} });
    }
    token = d.meta?.next_token || null;
  } while (token && s.x?.since && pages < 6); // with no mark, the first hundred only: an account's whole past is not bought by accident
  const added = await content.insertMany(rows); log(`${s._id}: ${rows.length} posts from X in ${pages} page${pages === 1 ? "" : "s"}, ${added} new`);
  return { added, since: newest, read: rows.length };
}
export const nextPoll = (s, error = "") => ({ ...(s.poll || {}), interval: EVERY_S, next: new Date(Date.now() + EVERY_S * 1000), last: new Date(), lastError: error, failures: error ? (s.poll?.failures || 0) + 1 : 0 });

// the extract step for a post: read each page it links to (a video or a page that refuses is named, not read) and write the document's words
export async function extractPost(doc, log = () => {}) {
  const links = [], parts = [head({ author: doc.author, by: doc.post.by, published: doc.published, repostedBy: doc.post.repostedBy }), String(doc.post.words || doc.summary || "").trim()];
  for (const l of doc.links || []) {
    let state = "failed", title = l.title || "", text = "";
    if (video.test(l.url)) state = "skip"; else { try { const { html } = await fetchPage(l.url); const r = await extract(html, l.url, ""); title = r.title || title; if (r.text && r.text.length >= 300) { state = "read"; text = r.text; } else state = "thin"; } catch (e) { state = /\b(401|402|403|406|429|451)\b/.test(e.message) ? "blocked" : "failed"; } }
    let link = { url: l.url, state, title }; if (state !== "read" && state !== "skip") { const r = await retry(link); link = r.link; if (r.text) { state = "read"; title = link.title || title; text = r.text; } } // a second try through a browser elsewhere, where this machine has a key for one
    links.push(link);
    if (state === "read") parts.push(`\nLINKED PAGE: ${title} (${l.url})\n${text.trim()}`); else if (title || l.description) parts.push(`\nLINKED PAGE, not read: ${[title, l.description].filter(Boolean).join(". ")} (${l.url})`);
  }
  log(`${doc._id.slice(0, 8)} post by @${doc.post.by}: ${links.filter((l) => l.state === "read").length} of ${links.length} linked pages read`);
  return { text: parts.join("\n").slice(0, 60000), links };
}
