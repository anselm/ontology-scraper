// An account's recent posts on X through the FixTweet API (api.fxtwitter.com), which answers without a key. Used for the
// public service accounts a place is followed by (a ferry, a bridge district, a weather office): a few posts a day, where
// X's own paid API (x.mjs) is kept for the reading list. FixTweet gives timelines and no search, and it answers 404 or
// 500 for minutes or days at a time for accounts it read an hour before; a failed round is only a later round.
// A post is its own text: there is no page to fetch, so it arrives with extraction already settled.
import { createHash } from "node:crypto"; import { USER_AGENT } from "../env.mjs";
const sha = (s) => createHash("sha256").update(s).digest("hex"), flat = (s) => String(s || "").replace(/\s+/g, " ").trim();
export async function fetchFx(source) {
  const name = String(source.account || source.url || "").replace(/^@/, "");
  const res = await fetch(`https://api.fxtwitter.com/2/profile/${encodeURIComponent(name)}/statuses`, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(30000) });
  const d = await res.json().catch(() => null); if (!res.ok || !d || d.code !== 200) throw new Error(`FixTweet answered ${d?.code || res.status}${d?.message ? ": " + d.message : ""}`);
  const now = new Date();
  return (d.results || []).filter((s) => s.type === "status" && s.text).map((s) => {
    const text = s.text + (s.quote?.text ? `\n(quoting ${s.quote.author?.screen_name || "a post"}: ${s.quote.text})` : ""), author = s.author?.name || name, at = s.created_timestamp ? new Date(s.created_timestamp * 1000) : s.created_at ? new Date(s.created_at) : null;
    return { _id: sha(source._id + ":" + s.id), source: source._id, url: s.url || `https://x.com/${name}/status/${s.id}`, title: `${author}: ${flat(text).slice(0, 110)}`, author, published: at || now, dateClaimed: !!at, summary: text.slice(0, 2000), html: "", fetched: now, present: true, gone: false, feedKey: String(s.id),
      post: { network: "x", id: String(s.id), by: s.author?.screen_name || name, repostedBy: s.reposted_by?.screen_name || "", words: text } };
  });
}
