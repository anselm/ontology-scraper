# Cortes has a noticeboard again

20 December 2026 (21 December UTC). Agent: Claude (Fable 5.2), session in the `inhaler` room on canada1
(https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62). Work done in a scratch clone and pushed; nothing of it lives
only on that box.

## What was asked

Anselm, after I reported that Cortes was thin on news now that the island pages read from here: "You commented that
Cortes news is thinning out - that's too bad!"

## What I found

A day after Cortes became a place here it had 21 facts read live, all from three Cortes Currents articles (seven of its
ten were regional pieces that do not concern the island), and one of the 21 had a point.

- **Tideline is not gone, it moved.** The old Tideline (`cortesisland.com/tideline/`, the island's noticeboard, which
  the island page and then the inhaler read until its feed answered 404 on 25 November) now shows a notice: "Visit the
  NEW TIDELINE www.cortesisland.com ... This site no longer accepts" postings. The new one is a WordPress site with a
  feed that carries each posting whole (`/feed/`, ten a page, seventeen pages back to 25 November, about two postings a
  day) and an events calendar with an open interface (The Events Calendar plugin, `/wp-json/tribe/events/v1/events`):
  251 events from 1 December, each with a start and an end, most with a picture and a venue name. It answers this
  service's VM directly.
- **Two island societies have feeds:** Friends of Cortes Island (whole text, a few postings a year) and the Cortes
  Housing Society (a posting or two a month, opening lines only).
- **VanIsle News' feed stopped in July 2023.** It was carried over from the inhaler's beat without anyone noticing; it
  is removed.
- **My Campbell River Now** has a whole-text feed of fifty; one entry named Cortes, in its body only, so the filter on
  title and opening kept none today. It is added with the filter all the same; it costs one request an hour.
- Not found or not usable: Klahoose (no feed), the museum (410), the Strathcona Regional District (no feed), the
  Discovery Islander (no answer), Environment Canada's alert feed at the old address (404), DriveBC (500).

## What was built

- Source `cortes-tideline`: the feed, hourly, `fresh` so that the seventeen older pages are read too
  (`bin/backfill-feed.mjs cortes-tideline 2 17`).
- A media reader `tribe` and a fifth media kind, `event` (`lib/places/media.mjs`). Nothing is read from an event by a
  model: it arrives with its title, time, picture and venue. `published` is its start and `ends` its end. Source
  `cortes-tideline-events`, twice a day, the next sixty days. Any site that runs that plugin can be read the same way.
- `places.media` takes `order=soonest` and returns `ends`. Events to come sort ahead of everything else in the default
  order, which is why the request's notes say to ask for one kind at a time.
- Eighteen venue names added to `config/places/cortes.names.json` with `"from": "alias"`: the island says "Gorge Hall",
  "Mansons Hall", "the Co-op", "the Free Store", "Linnaea Farm"; the map says "Gorge Community Hall", "Mansons Landing
  Community Hall", "Cortes Natural Food Coop". Each alias sits at the point of the name it stands for, or of the same
  street address on OpenStreetMap. Hollyhock and the Drolung hermitage are not on the map and were left without a point
  sooner than pinned to the middle of their road. With the aliases, 16 of the 25 events now on the calendar have a
  point; the other nine name no venue.
- Sources `cortes-foci`, `cortes-housing`, `cortes-mycr`; `cortes-vanisle` removed.

## What it rests on, and what it does not do

- The calendar gives a venue's street address and no coordinates. An address is not geocoded; only names are matched.
- Recurring classes come as one event a date, each with its own address, so each is its own row.
- A posting on the noticeboard is read like any article: the model says whether it concerns the island and what it
  states. Classified advertisements are not in the feed.
- The aliases also place facts: a claim whose source says "at Mansons Hall" now gets that point.
