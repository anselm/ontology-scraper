# Sausalito is read here

19 December 2026 (20 December UTC). Session: Claude Code, the `inhaler` room on canada1, working in
a clone of this repository.

## The ask

Anselm, having asked who still relies on inhaler.exe.xyz and been told that only the Sausalito
Model's page does: "lets switch sausalito to rely on ontology.monster", and then "i wouldn't worry
about verifying sausalito too much - just a basic sanity check". The inhaler is to be made obsolete
(19 December: "Conceptually deprecate the inhaler - but don't stop the service for now"); this
removes its last reader.

## What the page needs

`view/index.html` in `anselm/esimv1-sausalito-model` asked the inhaler two things: the town's
issues, and up to a thousand facts. It draws the facts that have a point as marks on its model
of the town, lists the issues with the facts each rests on, and lists the facts nearest a chosen
date. This project had neither: it works out things and relations, not dated claims, and places
a thing at the scale of a country or a city, not a street.

## What was built

A place (`lib/places/index.mjs`), which is the inhaler's reading of a town carried into this
project's shape:

- `config/places/sausalito.json` and eight sources in `config/sources.json` marked
  `"place": "sausalito"`: the Marin Independent Journal's and the Pacific Sun's Sausalito feeds,
  Google News for the town's name, the National Weather Service's alerts for its point (as the
  Atom feed, so the ordinary feed reader takes it), and four public accounts on X through
  FixTweet (`lib/inhale/fxtwitter.mjs`).
- A content phase `facts`, claimed through the same pipeline as the others, by an index on
  `(place, phases.facts.status)` so that it never looks at the other 28,000 documents. The
  prompt and the checks are the inhaler's: the supporting words must be found in the text or
  they are not kept as its words; a date must parse; private individuals are not named.
- Points from the town's own names, `config/places/sausalito.names.json`: 571 names inside the
  box, 491 from OpenStreetMap and 80 from GeoNames, exported from the inhaler's store. The
  match is the inhaler's: the whole name, else the longest known name inside what the text
  said. No name server and no Overpass call here; a second town needs its own list made.
- Issues once a day from ninety days of facts (`readIssues`), kept whole in `issues`.
- `GET /api/v1/places`, `/places/{id}/facts`, `/places/{id}/issues`, documented with the rest.
- `bin/import-place.mjs sausalito` brought the inhaler's facts and issues across with their
  ids. Documents published before the place's `since` are skipped by the facts step, so what
  the inhaler read is not read again.

A source marked `whole` (the headlines, the alerts, the posts) gives all there is: its
documents are not fetched and not analysed into the graph, only read for facts. The two
newspapers' articles are ordinary documents as well and are analysed like any other.

## Tested

Against a scratch database with the local model (gpt-oss:20b): the import (392 facts, 73 with a
point, 10 issues), one poll of the eight sources (123 documents; FixTweet answered 500 for all
four accounts, as it often does), the facts step (115 documents in 112 s, 109 of them skipped
as before `since`), one issues reading (8 issues from 160 facts), and the three requests with
good and bad parameters.

## Not done, and what differs from the inhaler

- X accounts: free through FixTweet, which fails for days at a time. They gave 29 of the
  inhaler's 392 facts. X's paid API would be reliable at a few cents a day; not turned on.
- The inhaler marked a weather alert gone when it left the list; here an alert is a document
  that stays.
- The inhaler placed every item as well as every fact; only facts are placed here, which is
  all the page reads.
- Headlines for facts that came without one: the inhaler had a pass for that; here a fact
  without a headline shows its claim.
- One of the 571 names, San Francisco Bay, had its point in the East Bay, and the inhaler had
  pinned bay-wide weather warnings there. Names and imported points more than about two
  kilometres outside the box are dropped, so such a fact has no point.
- Cortes and Salt Spring are not moved; Anselm has not asked.

## On the live machine

`bin/try-place.mjs sausalito 3` reads a few of the town's documents with the machine's own
model and writes nothing. Its first run showed the reading going to the largest model: the
settings name a model for `analyze` and `judge`, and a phase without one fell to the default.
`facts` and `issues` now use the analysis model unless given their own (`lib/analyze/llm.mjs`).
Three calls were made at the higher price before this was seen.

The town's sources carry `every` (seconds), the longest they may be left: by its posting rate
alone the weather office's feed would have been looked at once a day.

The first live reading of the issues was cut off at 4,096 tokens of answer and kept nothing
(the imported issues stood). With room for 16,000 it gave ten issues from 160 facts in 23
seconds for a third of a cent. Reading here begins at 02:21 UTC on 20 December, the moment of
the final import: 392 facts, 67 with a point inside the town, 6 points outside it dropped.
