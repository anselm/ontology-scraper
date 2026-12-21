// Fetch an item's page and extract its body text. Readability on linkedom via @extractus/article-extractor, with the
// raw html kept so re-extraction never needs the network again. Polite: one request at a time per host is the worker's
// job; this module only fetches and extracts. Returns {html, text, title, extractor, lang} or throws.
import { extractFromHtml } from "@extractus/article-extractor"; import { USER_AGENT } from "../env.mjs";
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<\/(p|div|br|li|h\d|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
export async function fetchPage(url) {
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "accept-encoding": "gzip, br" }, redirect: "follow", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") || ""; if (!/html|xml/.test(type)) throw new Error(`not html: ${type}`);
  return { html: (await res.text()).slice(0, 2_000_000), finalUrl: res.url };
}
// When the reader library finds no article in a page that plainly has one, two plainer ways are tried before giving up:
// the article's text as the page itself declares it for search engines (JSON-LD `articleBody`), then the paragraphs
// inside the page's <article> or <main>. Paragraphs outside those are menus, notices and footers, so a page with
// neither element gives nothing this way. (gov.uk and news.un.org are read by these; 21 December 2026.)
const entities = (t) => t.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&lsquo;|&#8217;|&#8216;/g, "'").replace(/&ldquo;|&rdquo;|&#8220;|&#8221;/g, '"').replace(/&mdash;|&#8212;/g, "—").replace(/&ndash;|&#8211;/g, "–").replace(/&#x?[0-9a-f]+;/gi, " ");
export function declared(html) {
  let best = ""; const walk = (v) => { if (!v || typeof v !== "object") return; if (typeof v.articleBody === "string" && v.articleBody.length > best.length) best = v.articleBody; for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x); };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1])); } catch {} }
  return entities(best.replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").trim();
}
export function paragraphs(html) {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<(nav|footer|aside|form|header)\b[\s\S]*?<\/\1>/gi, " ");
  const inside = body.match(/<article\b[\s\S]*<\/article>/i)?.[0] || body.match(/<main\b[\s\S]*<\/main>/i)?.[0]; if (!inside) return "";
  const ps = [...inside.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => entities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()).filter((t, i, all) => t.length >= 40 && all.indexOf(t) === i);
  return ps.length >= 3 ? ps.join("\n\n") : "";
}
export async function extract(html, url, fallbackHtml = "") {
  let art = null; try { art = await extractFromHtml(html, url); } catch {}
  if (art?.content) { const text = strip(art.content); if (text.length > 400) return { text, title: art.title || "", extractor: "article-extractor", lang: art.ttr ? "" : "" }; }
  const title = entities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const d = html ? declared(html) : ""; if (d.length > 400) return { text: d, title, extractor: "json-ld", lang: "" };
  const ps = html ? paragraphs(html) : ""; if (ps.length > 600) return { text: ps, title, extractor: "paragraphs", lang: "" };
  const text = strip(fallbackHtml || ""); return { text, title: "", extractor: fallbackHtml ? "feed-content" : "none", lang: "" };
}
