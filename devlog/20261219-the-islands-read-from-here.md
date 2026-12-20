# The islands read from here, and this is the fleet's only collector

19 December 2026 (20 December UTC). Anselm, after the assessment in `20261219-should-the-islands-read-from-here.md`:
"please do your recommended order for cortes and saltspring. goal being to have cortes and saltspring not do any
aggregation themselves. this should finalize all parties relying on ontology.monster - and make ontology.monster the
sole aggregator in our fleet." And of ssontology.exe.xyz: "improve ssontology so that it does no aggregation of its own
but instead relies on ontology.monster." Done the same evening by Claude (Fable 5.2) in the inhaler room's session on
canada1. The pages' side is in each page's own devlog, entry `20261219-the-page-reads-ontology-monster.md`.

## What this service gained

- Two places, `saltspring` and `cortes`, each with its box, its place names from the inhaler (2,493 and 285) and its
  news sources. Salt Spring: Gulf Islands Driftwood, Salt Spring Exchange, Times Colonist and CHEK News kept where they
  name the island, Google News headlines. Cortes: Cortes Currents, Campbell River Mirror and VanIsle News kept where
  they name the island, Google News headlines.
- A source's `filter`: a regional paper's whole feed is read and only the entries naming the island are kept.
- A source's `through: "firecrawl"`: Cortes Currents refuses this machine's address (403), and its feed has no article
  text, so its feed and each of its pages are asked for through Firecrawl, twice a day. That is about 60 credits a month
  for the feed and one for each article, three or four a day, from an allowance of 1,000.
- Media (`lib/places/media.mjs`, collection `media`, request `places.media`): what the island pages gathered for
  themselves and no model needs to read. iNaturalist sightings, Flickr, Openverse and Commons photographs, Wikipedia and
  OpenStreetMap landmarks, Mastodon posts. A row has its own picture and, mostly, its own point; a photograph without
  one gets a point only if its title names a known place.
- A place's graph (`places.graph`): the things its analysed documents named and the relations they stated, found
  through a new index on the documents behind each thing and relation. A thing whose name is one of the place's mapped
  names is put at that point, which is finer than the island's centre the store otherwise gives it.
- `bin/import-media.mjs` (an island page's old items), `bin/backfill-feed.mjs` (a feed's older pages).

## What was carried across

| | Salt Spring | Cortes |
|---|---|---|
| facts from the inhaler | 418 (105 with a point) | 119 (21 with a point) |
| issues from the inhaler | 13 | 9 |
| sightings, photographs, landmarks, posts from the island page | 5,137 | 1,937 |
| older articles queued for reading | 228 from the Driftwood, back to August | none |

An island page's news items were not carried: it held only titles and first lines, and their facts came from the
inhaler. A point an island page had made up for an item (its "scatter") was dropped.

## What reads this service now

sausalito.exe.xyz, saltspring.exe.xyz, cortes.exe.xyz and ssontology.exe.xyz, all directly from the browser. None of
them fetches a feed, runs a model or keeps a database. The inhaler (inhaler.exe.xyz) still runs and nothing reads it;
everything it held for the three places is here.

## Checked

- Each media reader run for both islands before deploy; every one answered.
- Live: `places` lists three places; `places/saltspring/media` 1,000 rows in 0.23 s; `places/saltspring/graph` 0.11 s.
- The four pages opened by screenshot against the live service after their deploys. ssontology showed 365 things and 292
  relations from 44 articles within the hour (its old snapshot: 71 and 53 from ten).
- The database stayed at its 2.5 GB cap with no memory kill since 01:44 UTC; the new index on entities added 4 MB.

## Known thin spots

- Cortes has little news: its board (Tideline) has no feed any more, and Salt Spring Exchange answers 500. Both are
  the sites' own state.
- No document published after the cut-over had been read for facts when this was written; the first will be the next
  new article. The same reading was tried on live Sausalito documents earlier in the day.
- The regional feeds are matched on title and opening only, so an island named deep in a story is missed.
- A fact has no picture. What the articles offer for one is measured in the next entry.
