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
- A few imported facts carry points outside the town (a "San Francisco Bay Shoreline" in the
  East Bay); the page already ignores points outside its ground.
- Cortes and Salt Spring are not moved; Anselm has not asked.
