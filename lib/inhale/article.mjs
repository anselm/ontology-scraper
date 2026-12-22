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
// A page behind a paywall often carries, where its article would be, a box of prices and ways to pay, and a reader
// library takes that box for the article (Nature: "Subscribe to this journal ... Rent or buy this article", 456 characters,
// read as the text of 150 documents on 22 December 2026). A short text that names such an offer outright and talks of
// little else is a notice, not an article. Short and outright both matter: a long article with such a box inside it is
// still an article, and a short piece of news about a subscription's price does not say "rent or buy this article".
const OFFER = /rent or buy this article|subscribe to this journal|access through your institution|already a subscriber\?|subscribe to (continue|keep) reading|this (article|content) is (for|available to) subscribers/i;
const TERMS = [/subscri(be|ption)/i, /cancel any ?time/i, /\bper (year|month|issue)\b|\/ ?(30 days|month|year)/i, /[$£€]\s?\d/, /online[- ]access|access options/i, /prices? (vary|may be subject)/i, /sign in|log in/i];
const offer = (text) => { const t = String(text || ""); return t.length < 2500 && OFFER.test(t) && TERMS.filter((r) => r.test(t)).length >= 2; };
// The other notice a browser meets is the one asking leave to set cookies; a reader library has taken that for the article
// too (Nature: "Your privacy, your choice", 662 characters, on 11 documents). It says nothing about a wall: the article
// may be on the page beneath it, so the other ways are still tried.
const ASKS = /your privacy, your choice|we (also )?use (essential|optional|necessary) cookies|by accepting (optional|all) cookies|manage (your )?cookie (settings|preferences)/i;
const ASK_TERMS = [/optional cookies|non-essential cookies/i, /privacy policy/i, /third parties/i, /personal data/i, /consent/i, /advertising/i];
const consent = (text) => { const t = String(text || ""); return t.length < 2500 && ASKS.test(t) && ASK_TERMS.filter((r) => r.test(t)).length >= 2; };
export const notice = (text) => offer(text) || consent(text);
export function declared(html) {
  let best = ""; const walk = (v) => { if (!v || typeof v !== "object") return; if (typeof v.articleBody === "string" && v.articleBody.length > best.length) best = v.articleBody; for (const x of Array.isArray(v) ? v : Object.values(v)) walk(x); };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1])); } catch {} }
  return entities(best.replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").trim();
}
export function paragraphs(html) {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>|<(nav|footer|aside|form|header)\b[\s\S]*?<\/\1>/gi, " ");
  const inside = body.match(/<article\b[\s\S]*<\/article>/i)?.[0] || body.match(/<main\b[\s\S]*<\/main>/i)?.[0]; if (!inside) return "";
  // A list item counts only when it reads as a sentence, and nothing counts that is a menu's label or an embed's code: on
  // NPR's pages for a radio piece the menu's items and the player's markup made up most of what was gathered here.
  const ps = [...inside.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => [m[1].toLowerCase(), entities(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()])
    .filter(([tag, t]) => t.length >= 40 && !/<\s*iframe\b|expand\/collapse|toggle (navigation|menu)/i.test(t) && (tag !== "li" || /[.!?]["'”’)\]]?$/.test(t) || t.length >= 160)).map(([, t]) => t).filter((t, i, all) => all.indexOf(t) === i);
  return ps.length >= 3 ? ps.join("\n\n") : "";
}
export async function extract(html, url, fallbackHtml = "") {
  // When the reader library's choice is a notice the page is behind a wall: what the feed gave is all there is to read, and
  // the cruder ways below are not tried on it (on Nature they gather the box's lines and the job adverts beside it). The
  // result says `walled`, so that a caller does not take the page's visible words either.
  let art = null, walled = false; try { art = await extractFromHtml(html, url); } catch {}
  if (art?.content) { const text = strip(art.content); walled = offer(text); if (text.length > 400 && !notice(text)) return { text, title: art.title || "", extractor: "article-extractor", lang: art.ttr ? "" : "" }; }
  const title = entities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 300);
  const d = html ? declared(html) : ""; if (d.length > 400 && !notice(d)) return { text: d, title, extractor: "json-ld", lang: "" };
  // the page may say it is behind a wall even when the library's choice was something else (a cookie notice): then too the
  // plain paragraphs are not gathered, for what they find there is one opening paragraph, the box and the job adverts
  if (html && !walled) walled = OFFER.test(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const ps = html && !walled ? paragraphs(html) : ""; if (ps.length > 600 && !notice(ps)) return { text: ps, title, extractor: "paragraphs", lang: "" };
  const text = strip(fallbackHtml || ""); return { text, title: "", extractor: fallbackHtml ? "feed-content" : "none", lang: "", ...(walled ? { walled } : {}) };
}
