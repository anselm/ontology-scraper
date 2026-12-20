# Should the islands read from here

19 December 2026. Anselm asked whether cortes.exe.xyz and saltspring.exe.xyz, which each run their own
aggregation, should lean on this service instead, and what they would gain; and noted that ssontology.exe.xyz
could be hollowed out the same way. Nothing was changed. This is what was looked at and what it suggests.

## What the three sites are today

Read on the VMs, read-only, 20 December UTC.

| | Cortes | Salt Spring |
|---|---|---|
| items held | 2,741 | 5,716 |
| of them iNaturalist sightings | 1,841 | 4,734 |
| news and community posts | about 630 | about 540 |
| photos, landmarks, curated layers | about 270 | about 440 |
| placed by the source's own coordinates | 2,041 | 4,920 |
| placed by the island's list of names | 446 | 70 |
| placed by a model | 23 | 0 |
| scattered at random over the island | 231 | 726 |

- The model pass is dead on both. Every round logs `claude pass skipped: 401 invalid x-api-key`. That pass was
  what read a place out of the prose, chose a category and scored importance, so news now falls to the word lists
  and, when no name matches, to a random point on the island.
- Feeds have been lost without anyone seeing: Cortes's Tideline answers 404 (509 of its items, last new one
  25 November), Cortes Currents and Salt Spring Exchange answer 403, Reddit 403, Wikipedia 429.
- Each reads only a feed's title and its first 900 characters, never the article.
- ssontology.exe.xyz is a fixed snapshot from August: 71 things and 53 relations from about ten Driftwood
  articles. Its worker ran on canada1 and is not running.

## What fits and what does not

The news part fits. It is the part that needs a model, a full-text fetch, de-duplication and watching, and it
is what this service already does for Sausalito: each article read whole, dated claims with the words they
rest on, a point where the text names a place in the town's list, a daily list of standing issues, and the
people and organisations named, joined to everything else held here. The inhaler already holds both islands
as beats (Cortes 119 facts and 9 issues, Salt Spring 418 and 13), so `bin/import-place.mjs` can carry them
across as it did Sausalito's.

The sightings, photos and landmarks do not fit and should stay where they are. They come with their own
coordinates and pictures, need no model, and work. They are four fifths of what each island shows.

## What is missing here for it

1. The islands as places: a `config/places/<id>.json`, a names file, sources carrying `place`.
2. A place filter on `things`, `relations` and `documents`, so that "the people and organisations in Salt
   Spring's news, and how they relate" is one request. With it, ssontology's page has nothing left to compute.
3. The island pages want one card per article with a point, a category from their own eight, an importance
   and a picture. A fact here has a kind from a different list, no importance and no picture, and about one
   in five has a point. Either the page learns to show facts and issues as a layer of its own, or this
   service gains a per-place list of articles with a lead image. The first is less work and says more.

## Order suggested

1. Cortes and Salt Spring become places here, with the inhaler's facts and issues imported. After that the
   inhaler holds nothing that is not also here.
2. The place filter, and ssontology.exe.xyz becomes a page over it or a redirect.
3. Each island page gains a news-and-issues layer read from here and drops its own feed reading and model
   pass, keeping sightings, photos, landmarks, tides, ferries and weather as they are.

Standing instruction from 22 November: the island projects are not to be changed until he says.
