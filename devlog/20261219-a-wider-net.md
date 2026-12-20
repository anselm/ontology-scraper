# A wider net: X read here, material by hand, papers followed back

19 December 2026, the afternoon and evening. Written by the inhaler project's room on canada1 (Claude Fable 5.2,
https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62), in a clone of this repository.

## The ask

Anselm, after trying the question box, a numbered list; in his words where they decide something:

> 2. sources for funders and researchers best comes from linked in - maybe there should be a
> secret page where I can upload my own bookmarks or other raw fuel with such information?
> but also, dereferencing papers would help us see back a layer to the people, organizations,
> and possibly funders? [...] perhaps the 'nouns' or objects discovered by ontology monster
> should have a 'seen x number of times' qualifier?
> 3. we should put the x poller in ontology monster - not exposing the key.
> 5. i don't mind no privacy for now [...] this appliance will just surface reasonably public
> data - people, places, organizations, events and so on
> 6. [...] yes map zoom is good. analyze held posts is good. yes stop inhaler world beat.
> 7. rev ontology monster banner version number from 0.1.0 also add a build date
> 8. long load times for pages such as /sources /map - most sub areas just show 'loading' for
> a long time - any way to provide feedback on progress?
> 9. /notes can elaborate that we are now also working harder on aggregating social artifacts
> and providing a query interface - so becoming more of a general knowledge appliance
> 10. memoize questions so as to avoid having to recompute them

## Done

- **X is read here** (`lib/inhale/x.mjs`, ported from the inhaler). Source `x-anselm` is now
  `kind: "x"`, polled every six hours from the mark the import carried. The key is in the VM's
  private settings only.
- **Material by hand**: the page `/add` (not in the menu) and `POST /api/add`, behind `ADD_KEY`.
  A paste is taken apart into links, which are fetched like articles, and prose, which is kept
  in parts short enough to analyse whole. This is the way in for a LinkedIn archive or a
  bookmarks file until something reads those by itself.
- **Papers followed back** (`lib/enrich/paper.mjs`): a DOI or arXiv number in a document's
  address or links is looked up in OpenAlex; authors with institutions, and funders, go at the
  head of the text before analysis. Checked against one paper by hand (the 2020 Limits to
  Growth update: one author, her employer, no funder listed).
- **Slow pages.** Measured on the VM: `sources` 2 ms, `located` 0.7 s, but `stats` and
  `pipeline` 19 s each, because the status counts grouped the whole content collection (6 GB:
  it keeps every fetched page). Every page calls neither, but the about page and the hourly
  health check do, and while one ran the database answered everything else slowly. Counts now
  go through the indexes and the result is kept a minute. From outside, with the old code,
  every other request answered in under a second, so the long "loading" he saw was not
  reproduced; it fits a moment when those scans or a 23-minute induction tick were running.
- **Feedback while waiting**: a thin moving line at the top for any request, and after two
  seconds a small label saying what is being fetched and for how long.
- **Answers are kept for good** and given again to the same question; "ask again" asks anew.
  The front page lists what has been answered. A row says how often its thing has been seen.
- The answer's map frames its points. Version 0.2.0, with the build date beside it.
- A reader's note: `notes/20261219-questions-and-a-wider-net.md`.
- The 2,123 posts held back from analysis are queued. `ANALYZE_PER_TICK` and
  `ANALYZE_PARALLEL` let a backlog drain faster than eight a tick, one at a time (the VM has
  24 and 3 while the reading list is read, and the day's cap raised to 4,000; all three go
  back when it is through: 8, 1 and 400).

## On duplicates (he asked how aggressive it is)

Read from `lib/resolve/`: a name joins an existing thing of the same top kind when its key
(case, accents, punctuation and a leading "the" removed) equals the thing's key or one of its
aliases. Otherwise candidates from a text search are scored by shared words; the uncertain
middle goes to a model that judges pairs. So "Moore Foundation" and "the Moore Foundation"
meet; "Gordon and Betty Moore Foundation" meets them only if the judge says so or a document
gives one as an alias of the other. It is conservative: it would rather keep two than merge
wrongly. Funder names from OpenAlex are its canonical forms, which helps.

Measured on the live store the same evening, over the 400 most-mentioned organisations whose
name has "foundation", "fund", "trust" or "philanthrop" in it:

- Split names (one name contained in another): 8 pairs, about half of them truly the same
  ("Wellcome Trust" and "Wellcome Trust Foundation", "German Marshall Fund" with and without
  "of the US", "National Wealth Fund" with and without "UK"). The smaller half of each pair had
  one mention. So splitting is rare and costs little.
- Wrong merges, the worse fault: an exact match on an alias joined different organisations
  that share an acronym. Press Trust of India had absorbed Pakistan Tehreek-e-Insaf (both
  "PTI"); the Observer Research Foundation had Austria's broadcaster (both "ORF"); the
  International Rhino Foundation had a football regulator. Fixed going forward: when the only
  thing that matches is a single word of five letters or fewer, the judge decides from both
  descriptions, and with no judge a new thing is made. The merges already made are not undone;
  that needs a pass that splits a thing by its sources, not written yet.

## Not done

- Existing wrong merges through a shared acronym are not split.
- Registries of funders, as sources. A first look at what exists is in the session's report
  to Anselm, not here.
- Already-analysed papers (Nature's feed, about a thousand) are not read again with their
  records; `PAPER_REREAD=1` would do it once resolving twice is checked.

## Later: lost pages through Firecrawl, and a read API

Anselm asked whether there are browsers to embed, then gave a Firecrawl key (free plan, 1,000
credits a month).

- `lib/inhale/render.mjs`: a linked page left blocked, thin or failed is asked for once
  through Firecrawl; phase `render` on content, before analysis. Tried on seven pages the
  reading list had lost (Science, Wiley, MDPI, PreventionWeb, ResearchGate, Hugging Face, a
  PIK report): all seven came back with text. The PIK report is a PDF of about a hundred
  pages and took 98 credits, a credit a page, so PDFs are now read to five pages (the same
  report: 5 credits) and nothing is asked below 60 credits left. The reading list has 353
  such links. A document already analysed gains the text for search but is not analysed
  again: resolving twice adds its mentions twice (`$inc` in `lib/resolve/index.mjs`).
- Anselm: "do we offer clear api end points and documentation for agents or services that
  want to get our data? i assume we do". It did not: the pages spoke a socket protocol and
  an unknown `/api/...` address answered the page shell with a 200. Now `server/api.mjs`:
  eleven GET requests answering JSON, described by `/api` and `/llms.txt`, all from one table.
- Firecrawl's Alexandria (a catalogue of data providers called with the same key and
  credits; looking through the catalogue is free) has what the funders question needs:
  `irs-gov/tax-statistics/form990_list` and `form990_get` (grants paid by US private
  foundations and public charities, 5 credits a call), `nsf-gov/opportunities/awards_search`
  (5), `crossref/funders/search` and `get` (1; official names and aliases of funders, which
  would also help merge name variants). Not used yet. The same public sources can be read
  directly without credits; the catalogue saves writing each reader.

## Later still: a formal public API

Anselm: "lack of a formal api is an oversight on my part, please think of what a public api
service would look like for us - and write one and add it to the project. we need both a
formal public api and also helpful documentation for agents - this has to be visible on the
web somewhere and in the github. also support a sockets.io connection."

What a public API for this service is, as built:

- **A contract in one file**, `lib/api/index.mjs`: eleven requests by name (`status`,
  `things.search`, `things.get`, `relations.list`, `documents.search`, `documents.get`,
  `sources.list`, `kinds.list`, `kinds.get`, `questions.list`, `ask`) and the public shapes
  they return (Thing, Relation, Document, Source, Kind, Answer, ...). The shapes are made
  there from what the service returns, with their own names (`kind`, `type`, `seen`,
  `first_seen`), so the inside can change without breaking a caller.
- **Versioned**: `/api/v1`. Fields are only added within a version.
- **One envelope**: `{data, meta}` or `{error: {code, message, docs}}`; lists page with
  `limit` and `offset` and say whether more follow.
- **Limits**: 120 requests a minute for an address and 6 for `ask`, with the usual headers;
  `ask` also shares the question box's daily budget and returns kept answers.
- **Two ways in**: HTTP GET, and socket.io on the namespace `/v1` (event `request` with a
  name and parameters, answered through the acknowledgement; `progress` events while a
  question is answered; `watch` for things as they are found). The pages keep their own
  private requests on the default namespace.
- **Described by itself**: `/api/v1` as data, `/api/v1/openapi.json`, `/llms.txt`, and the
  written documentation `docs/api.md`, which `npm run build` writes from the contract and
  the page `/developers` shows. It has a section addressed to agents: start with `ask`,
  check against the data requests, report `seen`, cite documents by address, do not loop
  over `ask`.
- **What it does not give**: the text of documents (summary and address only), anything
  that writes, and the operator's figures (spend, pipeline).

The unversioned addresses from an hour earlier (`/api/things` and so on) are gone and answer
`no_such_request` with a pointer to `/api/v1`. `/api/health` stays for the machine's own check.

Checked against an empty local database over both ways in (every request, missing and bad
parameters, unknown ids, unknown requests, the limit headers), then on the live site.

## The night the database kept dying (20 December, 01:25 to 01:46 UTC)

Anselm: "the /map is just taking too long - i still don't understand from a user perspective
what is goign on". Measuring it found three separate faults, the first of them made that evening.

1. **A loop in the page, from the loading indicator.** `rpc()` had been made to count requests
   in and out in shared state (`src/lib/pending.svelte.js`). The map asks for its things inside
   an effect; the count was read and written inside that effect, so the effect depended on what
   it wrote and ran again without end. Opening `/map` sent `located` 5,000 times in 14 seconds.
   mongod grew from 0.8 GB to over 7 GB in seconds and the kernel killed it, again on each
   restart while the page stayed open: 27 kills that night. Every page that asks from inside an
   effect was open to it. Fixed with `untrack` in the two counting functions. Guards added on the
   server: a connection is refused after 80 requests in ten seconds (`RPC_BURST`), and identical
   requests in flight are answered once and shared. Each page was then opened in a browser and
   its requests counted: `/map` 6, `/graph` and `/pipeline` 4, the others 1 or 2.
2. **Claims that read rows.** A content row holds the whole fetched page (6.2 GB for 28,740
   rows, 211 KB on average), so a lookup that reads rows to decide is paid for in memory. The
   newest-first claim for analysis walked the `published` index past every newer document
   already done and read each: 13,000 rows and ten seconds a claim, three at once after
   `ANALYZE_PARALLEL=3`. The duplicate-title check, the paper and render candidate lookups and
   the extent claim did the same in smaller ways. `pipe.claim` now asks for each claimable state
   by itself and `lib/store.mjs` has an index for each lookup; every one was checked with
   `explain` on the live data and costs a millisecond or two. One kill at 22:00 the evening
   before was this.
3. **Nothing was compressed.** The map library went out as 1.07 MB and the page's own script
   as 245 KB; a phone on a middling connection waited ten seconds for a blank map. `npm run
   build` now writes `.br` and `.gz` beside every file (`bin/precompress.mjs`; 1.9 MB becomes
   430 KB), large socket messages are compressed, and the map's things come slim (id, name,
   kind, mentions: 745 KB becomes 230 KB) and in pages of 300, 600, 600 so that the most
   mentioned are drawn first.

For the reader, the map now says where it has got to in the middle of the screen ("Loading the
map…", "300 things placed, fetching more…", "fetching the regions…") and the count line no
longer says "0 placed" while it is still asking. On a throttled phone: words at 1 s, the map at
3 s, 1,500 things at 4.8 s; before, never.

The database container was recreated on the same volume with `--wiredTigerCacheSizeGB 2.5`
(`deploy/provision.sh` says so now); it had the default, 3.4 GB of a 7.9 GB machine that also
builds the site on each deploy.

How to look next time: `sudo journalctl -k | grep "Killed process"` for kills;
`docker logs ontology-mongo | grep "Slow query"` for lookups that read rows (`docsExamined`);
and count what a page sends before blaming the server.
