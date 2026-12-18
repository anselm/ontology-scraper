# Intake through the inhaler

18 December 2026. Written by the inhaler project's room on canada1 (Claude Fable 5.2,
https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62), working in a fresh clone of this
repository, not in this project's own cloud room. The other half of the change is in
github.com/anselm/inhaler, `devlog/20261218-ontology-reads-from-here.md`.

## The ask

Anselm, 18 December, in the inhaler room, after being told that none of his aggregators but
the Sausalito page read from the inhaler:

> you can definitely feel free to move ontology.monster over - i don't think it has an active
> claude session right now. this would mean making the change, and repushing to git and
> arguably redeploying (although it may self redeploy).

His reason is from 22 November: "there's no point in having many aggregators", with this
project keeping its own deeper analysis.

## What changed

- The feeds are polled by the inhaler (inhaler.exe.xyz) as its `world` beat, which also
  fetches each article's page. `lib/inhale/inhaler.mjs` takes what it has collected every ten
  minutes and writes the same content rows `poll` wrote, under the same ids (source id and
  the feed's own key), skipping any whose id or address is already here.
- Where the inhaler read the page, the row arrives with its text and the extract phase
  marked done (`extractor: "inhaler"`). Where it could not, the row arrives without, and the
  extract phase fetches the page from here as it always did.
- `poll` now asks only the sources the inhaler does not carry (`via` on the source row).
  If the inhaler has not answered for six hours, every source is polled here again until it
  returns; the ids make that safe.
- Nothing after intake is touched: analysis, resolution, linking, induction, the site.
- Settings in `/etc/ontology.env` on the VM: `INHALER_URL`, `INHALER_BEAT=world`,
  `INHALER_KEY` (the inhaler gives article text only to a keyed reader; the key is also in
  `~/.config/inhaler/ontology-key` on canada1). Remove `INHALER_URL` and restart the worker
  and this project fetches for itself exactly as before. The file as it was is beside it as
  `/etc/ontology.env.before-20261218`. `deploy/secrets.sh` would overwrite the file from a
  local `.env`; it now carries the three settings through when they are in that `.env`.

## Checked

- Before the deploy: of 82 items the inhaler had fetched in six hours, 79 were already in
  this database under the same id and 3 were not here at all. So the changeover made no
  duplicates and the ids agree across the two feed parsers.
- Against a local inhaler and a throwaway database: 25 items taken, 24 with article text,
  none taken twice, all 15 active sources matched by address, the poll phase asked nobody.
- After the deploy (`8735d3c`, 08:30 UTC): units active, 14 sources marked `via: inhaler`,
  3 rows taken, the sources page shows "inhaler" under next for each (looked at in a
  screenshot).

## Known and left

- ReliefWeb is not carried: it answers 406 to both VMs (95 failures here, never an item)
  though it answers canada1. It stays an active source polled here, failing as before.
- The inhaler reads a page with the same Readability library this project uses, then with a
  second reader of its own where that finds nothing. On one article from each feed the two
  agreed except for gov.uk, which only the second reads. Not measured further.
- The adaptive poll rate (lambda) is no longer used for the carried feeds: the inhaler asks
  each hourly, with conditional requests. A feed that posts faster than hourly and lists few
  items could lose some; not seen, not measured.
- `health.mjs` is unchanged; "nothing fetched in 24 h" still catches a dead intake.

## Afterwards, 08:53 UTC

The first rows with article text arrived. The inhaler fetched 9 new Al Jazeera items at
08:42 and followed them (8 read, 1 thin: a video page). At 08:52 the ontology worker took
9 new rows, 7 with the article text from here and 2 to fetch itself, and analysed the
first of them from that text a minute later ("World Arabic Language Day", 14 entities).
