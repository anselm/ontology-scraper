// What was seen or pictured in a place, and what is coming up there: sightings, photographs, landmarks, short posts
// and calendar events. Each arrives with its own
// picture and usually its own point, so nothing is read from it by a model and it is not a document: it is kept apart, in
// `media`, and served as it came. A source of one of the kinds in MEDIA is polled by `pollMedia`; its row in
// config/sources.json carries `place`, and `terms` where the kind searches by a word (a tag, a phrase).
//
// These readers were the island pages' own (github.com/orbitalfoundation/cortes-island, github.com/anselm/saltspring)
// until 20 December 2026, when this service became the only one in the fleet that collects.
//
// A row: { _id, place, kind, via, source, title, summary, image, url, author, lat, lon, placeName, placed, topics,
//          published, ends, fetched }   kind: sighting | photo | landmark | post | event   placed: source | name | part | none
// For an event `published` is when it starts and `ends` when it ends; `placeName` is the venue as its calendar wrote it.
import { createHash } from "node:crypto"; import { media as rows } from "../store.mjs"; import { USER_AGENT } from "../env.mjs"; import { place as placeOf, locate } from "./index.mjs";

export const KINDS = ["sighting", "photo", "landmark", "post", "event"];
// these services are asked under the service's name and address only, with no person's contact in the request
const UA = USER_AGENT.replace(/;?\s*[^\s;()]+@[^\s;()]+/, "");
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 32);
const get = async (url, opts = {}) => { const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, redirect: "follow", signal: AbortSignal.timeout(opts.timeout || 30000), ...(opts.init || {}) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
const plain = (s) => String(s || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#8217;|&rsquo;|&#39;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&#\d+;/g, "").replace(/\s+/g, " ").trim();
const when = (d) => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t : null; };

// ---- one reader per kind of source: (source, place) -> rows without ids ---------------------------------------------
export const MEDIA = {
  // iNaturalist: observations with a photograph inside the box, newest first. No key.
  async inaturalist(s, pl) {
    const [S, W, N, E] = pl.bbox; const d = await get(`https://api.inaturalist.org/v1/observations?nelat=${N}&nelng=${E}&swlat=${S}&swlng=${W}&per_page=${s.pages || 60}&page=${s.page || 1}&order_by=observed_on&order=desc&photos=true&geoprivacy=open`);
    return (d.results || []).map((o) => { const [lat, lon] = String(o.location || "").split(",").map(Number), t = o.taxon || {}, common = t.preferred_common_name, sci = t.name;
      return { kind: "sighting", title: common ? (sci ? `${common} (${sci})` : common) : sci || o.species_guess || "Unidentified observation", url: o.uri || `https://www.inaturalist.org/observations/${o.id}`,
        summary: [o.description, o.place_guess ? `Seen at ${o.place_guess}` : null, o.quality_grade === "research" ? "Research-grade identification" : null].filter(Boolean).join(". ") || `Observed on ${o.observed_on || "an unknown date"}.`,
        image: o.photos?.[0]?.url?.replace("square", "medium") || null, author: o.user?.name || o.user?.login || null, published: when(o.time_observed_at || o.observed_on || o.created_at), lat, lon, placeName: o.place_guess || null,
        topics: [t.iconic_taxon_name, common].filter(Boolean).map((x) => x.toLowerCase()) }; }).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  },
  // Flickr's public feed for a tag (`terms`). It gives no point; one is taken from the title where it names a known place.
  async flickr(s, pl) {
    const d = await get(`https://www.flickr.com/services/feeds/photos_public.gne?tags=${encodeURIComponent(s.terms)}&format=json&nojsoncallback=1`);
    return (d.items || []).map((p) => ({ kind: "photo", title: (p.title || "").trim() || `Photograph from ${pl.name}`, url: p.link, summary: null, image: p.media?.m?.replace("_m.", "_b.") || null,
      author: String(p.author || "").match(/\("?([^")]+)"?\)/)?.[1] || null, published: when(p.date_taken || p.published), topics: String(p.tags || "").split(" ").filter(Boolean).slice(0, 8) }));
  },
  // Openverse: openly licensed pictures matching a phrase (`terms`). No point.
  async openverse(s, pl) {
    const d = await get(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(`"${s.terms || pl.name}"`)}&page_size=20&license_type=all-cc`);
    return (d.results || []).map((r) => ({ kind: "photo", title: r.title || `Photograph near ${pl.name}`, url: r.foreign_landing_url || r.url, summary: [r.creator ? `by ${r.creator}` : null, r.license ? `CC ${String(r.license).toUpperCase()}` : null].filter(Boolean).join(", ") || null,
      image: r.thumbnail || r.url, author: r.creator || null, published: when(r.indexed_on), topics: (r.tags || []).slice(0, 5).map((t) => t.name).filter(Boolean) }));
  },
  // Wikimedia Commons: freely licensed photographs with coordinates within ten kilometres of the centre.
  async commons(s, pl) {
    const d = await get(`https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${pl.center[0]}%7C${pl.center[1]}&ggsradius=10000&ggslimit=40&ggsnamespace=6&prop=imageinfo%7Ccoordinates&colimit=50&iiprop=url%7Cextmetadata&iiurlwidth=800&format=json`);
    return Object.values(d?.query?.pages || {}).map((p) => { const info = p.imageinfo?.[0]; if (!info) return null; const m = info.extmetadata || {}, c = p.coordinates?.[0];
      return { kind: "photo", title: p.title.replace(/^File:/, "").replace(/\.[a-z]{3,4}$/i, "").replace(/_/g, " "), url: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`,
        summary: [plain(m.ImageDescription?.value), m.LicenseShortName?.value ? `License: ${m.LicenseShortName.value}` : null].filter(Boolean).join(". ") || null, image: info.thumburl || info.url, author: plain(m.Artist?.value) || "Wikimedia Commons",
        published: when(m.DateTimeOriginal?.value), lat: c?.lat, lon: c?.lon, topics: [] }; }).filter(Boolean);
  },
  // Wikipedia: articles with coordinates within ten kilometres, each with its opening paragraph and picture.
  async wikipedia(s, pl) {
    const g = await get(`https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${pl.center[0]}%7C${pl.center[1]}&gsradius=10000&gslimit=30&format=json`); const out = [];
    for (const p of g?.query?.geosearch || []) { try { const x = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(p.title.replace(/ /g, "_"))}`);
      out.push({ kind: "landmark", title: p.title, url: x.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title)}`, summary: x.extract || null, image: x.thumbnail?.source?.replace(/\/\d+px-/, "/640px-") || null, author: "Wikipedia", published: null, lat: p.lat, lon: p.lon, placeName: p.title, topics: ["reference"] });
      await new Promise((r) => setTimeout(r, 300)); } catch {} } // one page failing is that page's state
    return out;
  },
  // OpenStreetMap: named shops, cafes, halls, parks, marinas, viewpoints and trailheads inside the box, in one Overpass query.
  async osm(s, pl) {
    const [S, W, N, E] = pl.bbox, b = `${S},${W},${N},${E}`;
    const q = `[out:json][timeout:60];(nwr["shop"](${b});nwr["amenity"~"restaurant|cafe|pub|bar|fast_food|bakery|fuel|library|school|community_centre|place_of_worship|arts_centre|marketplace"](${b});nwr["tourism"~"attraction|viewpoint|museum|artwork|camp_site|picnic_site"](${b});nwr["leisure"~"marina|park|nature_reserve|beach_resort"](${b});node["highway"="trailhead"](${b}););out center 400;`;
    const d = await get("https://overpass-api.de/api/interpreter", { timeout: 80000, init: { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": UA }, body: "data=" + encodeURIComponent(q) } });
    const say = (t) => [t.shop && `${t.shop.replace(/_/g, " ")} shop`, t.amenity?.replace(/_/g, " "), t.tourism?.replace(/_/g, " "), t.leisure?.replace(/_/g, " "), t.highway === "trailhead" && "trailhead", t.cuisine?.replace(/[;_]/g, ", "), t.opening_hours && `hours: ${t.opening_hours}`].filter(Boolean).join(", ") || null;
    const sort = (t) => (t.tourism === "museum" || t.tourism === "artwork" || t.amenity === "place_of_worship" || t.amenity === "arts_centre" ? "culture" : t.leisure === "marina" || t.waterway ? "marine" : "reference");
    return (d.elements || []).map((el) => { const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if (!t.name || lat == null) return null;
      return { kind: "landmark", title: t.name, url: `https://www.openstreetmap.org/${el.type}/${el.id}`, summary: say(t), image: null, author: "OpenStreetMap", published: null, lat, lon, placeName: t.name, topics: [sort(t), t.shop, t.amenity, t.tourism, t.leisure, t.highway].filter(Boolean).map((x) => x.replace(/_/g, " ")).slice(0, 5) }; }).filter(Boolean);
  },
  // The Events Calendar, a WordPress plugin many community sites run: what is on from today for `days` (sixty unless the
  // source says). The source's url is the site. No key. A venue is a name; its point comes from the place's own names.
  async tribe(s) {
    const base = new URL(s.url).origin, day = (d) => d.toISOString().slice(0, 10), from = new Date(), to = new Date(+from + (s.days || 60) * 864e5), utc = (t) => when(t ? t.replace(" ", "T") + "Z" : null), out = [];
    for (let p = 1; p <= 8; p++) {
      const d = await get(`${base}/wp-json/tribe/events/v1/events?per_page=50&page=${p}&start_date=${day(from)}&end_date=${day(to)}`);
      for (const e of d.events || []) { const v = e.venue && !Array.isArray(e.venue) ? e.venue : {};
        out.push({ kind: "event", title: plain(e.title), url: e.url, summary: plain(e.description || e.excerpt) || null, image: e.image?.url || null, author: plain(e.organizer?.[0]?.organizer) || null, published: utc(e.utc_start_date), ends: utc(e.utc_end_date),
          placeName: plain(v.venue) || null, topics: [...(e.categories || []), ...(e.tags || [])].map((c) => plain(c.name).toLowerCase()).filter(Boolean) }); }
      if (p >= (d.total_pages || 1)) break; await new Promise((r) => setTimeout(r, 1000));
    }
    return out.filter((r) => r.published);
  },
  // Mastodon: public posts under a hashtag (`terms`) on two large servers. A loose tag is kept only where `filter` matches.
  async mastodon(s) {
    const out = []; for (const host of ["mastodon.social", "mstdn.ca"]) { let posts = []; try { posts = await get(`https://${host}/api/v1/timelines/tag/${encodeURIComponent(s.terms)}?limit=20`); } catch { continue; }
      for (const p of posts) { const text = plain(p.content); if (s.filter && !new RegExp(s.filter, "i").test(text)) continue;
        out.push({ kind: "post", title: text.slice(0, 120) || "A post", url: p.url, summary: text.slice(0, 900), image: p.media_attachments?.find((m) => m.type === "image")?.preview_url || null, author: p.account?.display_name || p.account?.acct || null, published: when(p.created_at), topics: (p.tags || []).map((t) => t.name).slice(0, 6) }); } }
    return out;
  },
};

// ---- keeping ---------------------------------------------------------------------------------------------------------
/// A row as kept: an id from the place and the address, a point from the source or from a known name (the place it
/// names, else its title), and nothing with a point well outside the place's box.
export function row(pl, r, extra = {}) {
  if (!r?.url || !r.title) return null; let { lat, lon } = r, placeName = r.placeName || null, placed = "none";
  const [S, W, N, E] = pl.bbox, M = 0.02;
  if (Number.isFinite(lat) && Number.isFinite(lon)) { if (lat < S - M || lat > N + M || lon < W - M || lon > E + M) return null; placed = "source"; }
  else { const h = [r.placeName, r.title].filter(Boolean).map((t) => locate(pl, t)).find((h) => h.lat != null); if (h) { lat = h.lat; lon = h.lon; placeName = placeName || h.place; placed = h.how; } else { lat = null; lon = null; } }
  return { _id: sha(`${pl.id}:${r.url}`), place: pl.id, kind: KINDS.includes(r.kind) ? r.kind : "photo", title: String(r.title).slice(0, 300), summary: r.summary ? String(r.summary).slice(0, 900) : null, image: r.image || null, url: r.url, author: r.author ? String(r.author).slice(0, 120) : null,
    lat, lon, placeName, placed, topics: (r.topics || []).slice(0, 8), published: r.published || null, ...(r.ends ? { ends: r.ends } : {}), ...extra };
}
/// Write rows: a new one is added; a known one has its words and picture refreshed and keeps the day it was first fetched.
export async function keep(list) { let added = 0; for (const r of list) { const { _id, ...set } = r; const { inserted } = await rows.upsert(_id, set, { fetched: new Date() }); if (inserted) added++; } return added; }
/// Poll one media source. -> { seen, added }
export async function pollMedia(s) {
  const pl = placeOf(s.place); if (!pl) throw new Error(`no place called ${s.place}`);
  const got = (await MEDIA[s.kind](s, pl)).map((r) => row(pl, r, { via: s.kind, source: s._id })).filter(Boolean);
  return { seen: got.length, added: await keep(got) };
}

// ---- what is served --------------------------------------------------------------------------------------------------
export const list = (id, { limit = 200, skip = 0, kind = null, since = null, placed = false, soonest = false } = {}) => rows.find({ place: id, ...(kind ? { kind } : {}), ...(since ? { published: { $gte: since } } : {}), ...(placed ? { lat: { $ne: null } } : {}) }, { sort: { published: soonest ? 1 : -1, _id: 1 }, limit, skip });
export const counts = async (id) => Object.fromEntries((await rows.aggregate([{ $match: { place: id } }, { $group: { _id: "$kind", n: { $sum: 1 } } }])).map((r) => [r._id, r.n]));
