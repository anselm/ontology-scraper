# The page beside the document

22 December 2026. Agent: Claude (Fable 5.2), session in the `inhaler` room on canada1
(https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62).

## What was asked

Anselm, after hearing that about 1,250 older documents from NPR, Nature and gov.uk were still set aside as unread:
"Oh go ahead and analyze those older documents - what's a cheap way to do that?"

## The cheap way is the way already there

- Reading costs nothing. The browser on the service's machine reads NPR, Nature, gov.uk and Deutsche Welle
  (`devlog/20261220-a-browser-of-our-own.md`), twenty pages a round.
- Analysis is about a seventh of a cent a document. From the `calls` ledger for 20 December: 3,478 documents analysed
  on Haiku 5.5 for $4.37, and their 1,772 judging calls for $0.23. So 1,283 documents come to about two dollars.
- Cheaper ways exist and are not worth building for two dollars: a batch interface at half price (it needs the
  provider's own key; the one on this machine answers 401 and everything runs through OpenRouter), the local model on
  canada1 (free, weaker, and canada1 is not to run services), or analysis donated by a Claude Code session
  (`bin/chores.mjs`, free and slow).

So the documents were put back in the queue: every document of `govuk-news`, `npr-news`, `npr-world`, `nature`, `dw-top`,
`dw-all`, `abc-au-justin` and `guardian-world` whose extract phase was `skipped` with "no usable text" was set to
`pending`, attempt 0, with `phases.extract.requeued` set to the time, so the set can be counted afterwards. 1,283
documents, published from 12 October to 11 December. The 278 from the last fourteen days, queued on the 20th, had been
read and analysed by this morning, but for a handful that are still unreadable.

Left as they were, with the reason:

| source | set aside | why it stays |
|---|---|---|
| Al Jazeera | 2,086 | at least 1,883 are video pages (`/video/...`) and 143 are live blogs; there is no article in them |
| Science | 203 | refuses this machine's address even in a browser; Firecrawl could read it, within its allowance |
| UN News | 88 | no method here reads it |

## What was found on the way: the database was being killed about once a day

Before adding load the kernel log was read. `mongod` had been killed for memory on 21 December at 06:09 and 07:30 UTC
and on 22 December at 11:30, at 6 to 7 GB resident, with its cache set to 2.5 GB on a machine of 7.9 GB. Docker starts
it again and the worker reconnects, so nothing was lost and nothing was marked failed; anyone asking the service in
those seconds got an error.

The cause was known in outline and had been worked around twice (the claim in `lib/pipeline.mjs`, the counts in
`pipe.status()`): each document's row carried the whole page it was read from, as the field `pageHtml`.

| | before | after |
|---|---|---|
| `content`, data | 6,385 MB | 172 MB |
| `content`, on disk | 2,296 MB | 177 MB |
| of which stored pages | about 6,100 MB in 21,979 rows | none |
| `pages`, data and on disk | (did not exist) | 1,312 MB, 22,025 rows |
| `mongod` resident | 2,911 MB after 4.6 hours | 1,929 MB |

Every claim of a document, for any phase, returned its page with it. The cache held pages and little else, and
allocations of a megabyte at a time left the allocator's heap in pieces it did not hand back (776 MB free and unreturned
after 4.6 hours; the kills came after about 28).

## What was changed

- `lib/inhale/kept.mjs`: a fetched page is kept in its own collection, `pages`, under the document's id, compressed
  (gzip brings 6.2 GB to 1.3 GB). `keep(id, html)` and `kept(id)`. Only the extract phase reads it, when a document is
  read again; nothing serves it.
- `lib/inhale/index.mjs`: extraction reads a kept page first, writes the page to `pages`, and no longer writes
  `pageHtml`; a row that still has the field loses it when it is next extracted.
- `bin/move-pages.mjs`: moves the pages already stored, by id, twenty at a time with a pause, each read back and
  compared before its field is removed. It can be stopped and run again. On the live database: 21,979 pages in seven and
  a half minutes, then `compact` on `content` gave 2.28 GB back to the disk.
- On the running database, `tcmallocAggressiveMemoryDecommit` was set to 1 (freed memory goes back to the system at
  once). It is a running setting and will be gone at the next start of the container; `deploy/provision.sh` was not
  changed. If the kills return, that is the first thing to make permanent.

Tried on a scratch database on canada1 before the live one: a page with accents, ideographs, an emoji and a null byte
reads back the same; a document with the page in its row is read from that page with no request, its page moved and the
field gone; a document already moved is read again from `pages`, with its address pointing at a port nothing answers; the
move was stopped after 14 of 44 and finished on the second run; a third run moved nothing.

## The first pass wrote off 461 documents that were never asked for

By 20:01 UTC, 794 of the 1,283 had been read and analysed and 6 found empty. In the next half hour the other 483 went
through at forty a round with no page asked for: 22 read, 461 set aside as "no usable text".

At 20:06 the machine had about a minute without a network (a feed poll logged `fetch failed` in the same minute). The
browser's requests to npr.org, nature.com and gov.uk failed three times running each, and the rule written on the 20th
said a site that fails three times running is left alone for six hours. A document whose site is left alone fell through
to "no usable text". So a minute of this machine's trouble was charged to three sites, and then to every remaining
document of theirs. That breaks the rule this project already has: never mark a row for a cause that is not the row's.

Changed (`6322f51`, deployed 20:34 UTC):

- `lib/inhale/browse.mjs` tells two things apart. A refusal (401, 403, 404, 410) or a page with nothing in it is the
  site's answer; three running and the site is left alone six hours, as before. No answer (the connection failed or
  timed out, a 429, a server error) is nobody's answer: `browse()` throws `noAnswer`, and three running rests the site
  for twenty minutes (`resting(url)`), after which it is tried once.
- `lib/inhale/index.mjs`: a document whose page got no answer, or whose site is resting, waits as it is. Its tries are
  counted in `phases.extract.unanswered`; only on the fifth is it set aside, as "no answer from the site on 5 tries",
  which can be told from a page that was read and found empty.
- `lib/inhale/render.mjs` does not ask a resting site either.

Tried against a local server and a scratch database: a good page is read; a 403 gives a refusal and its document is set
aside; a 503 and a dead port give `noAnswer`, the documents wait with their attempt count unchanged, and the third
failure rests the host; a document on its fifth unanswered try is set aside under the new reason.

The 467 set aside (the 461 and the 6) were queued again.

## The second pass, and what the browser had been reading as articles

The second pass finished at 23:24 UTC: all 1,283 read or settled, none failed, the database steady at 2.2 GB resident
through seven hours of it. Then the reads were looked at, and 175 were under 600 characters.

| what was stored as the text | documents | how it got there |
|---|---|---|
| Nature's box of prices ("Subscribe to this journal ... Rent or buy this article", 456 characters) | 152 | the reader library took the box for the article on pages behind the wall |
| Nature's cookie notice ("Your privacy, your choice", 662 characters) | 11 | the same, on other walled pages |
| NPR's menu labels, the audio player's embed code and one sentence | 11 | the plain-paragraphs fallback, on pages for a radio piece |

The duplicate check goes by title, so these were analysed one by one: 164 analyses of a notice, which had put 74 things
("Nature+", a price as an "offer"), 84 relations and 128 claims into the graph. The fault dates from the browser's first
day (20 December); the backfill multiplied it.

Changed (`2e9f0ff` to `a1a8d3a`, five deploys, the last at 23:33 UTC):

- `lib/inhale/article.mjs`, `notice(text)`: a short text (under 2,500 characters) that names an offer outright ("rent
  or buy this article", "subscribe to this journal", "access through your institution") and has two more of its terms,
  or that is a cookie-consent notice by the same kind of test, is refused wherever a page's text is accepted. Not
  refused: the same words in a long article, a short news item about a subscription's price, a news item about cookies.
- A page that names such an offer anywhere is `walled`: the plain-paragraphs fallback and the page's visible words are
  not used on it (on Nature they gather one opening paragraph, the box and five job adverts), the browser is not asked
  for it again, it does not count against its site, and what the feed gave is the text. With under 200 characters from
  the feed it is set aside as "behind a wall, and the feed gives no text".
- `paragraphs()` drops a menu's labels and an embed's code, and takes a list item only when it reads as a sentence.
- `bin/withdraw.mjs` (new): takes back what the analysis of given documents put into the graph. Without `--apply` it
  only counts. `--reread` queues the documents to be read again from the start. What it cannot take back is said at its
  head. Tried on a hand-made graph in a scratch database: a thing and a relation only the withdrawn document stated are
  removed, their kind and neighbours adjusted; shared ones lose that document's provenance and one mention; a thing held
  by another document's relation stays.

Every corrected rule was first tried on the kept pages of the affected documents, without writing: this is the first
use of the pages kept beside the documents, the same day they were moved there. No site was asked again.

The 174 documents were withdrawn and queued to be read again from their kept pages.

## The count at the end

Of the 1,283: 1,117 read (1,038 analysed, 79 the same story as a document already analysed) and 166 set aside (139 Nature
pages behind the wall with nothing in the feed, 27 with no text). By source, read of queued: gov.uk 391 of 409, NPR 522
of 531, Nature 169 of 308, Deutsche Welle 21 of 21, ABC 9 of 9, the Guardian 5 of 5. Fifteen of the NPR reads are radio
pieces whose page is a title, the player and one sentence.

Model spend for the whole day, from the ledger: $3.93, of which analysis $3.19 for 1,530 calls (the day's ordinary
reading, the backfill, and the 164 analyses of notices that were then withdrawn).

`ANALYZE_BUDGET`, `ANALYZE_PER_TICK` and `ANALYZE_PARALLEL` on the machine were put back to 400, 8 and 1 at the end
(they had been 4000, 24 and 3 since the reading list's backlog on the 19th).

Left as it is: 12 Nature video pages whose text opens with a paragraph asking leave to play the video and then carries
the piece; and 18 Nature research papers behind the wall, whose text is the abstract.

## Not known yet

Whether the kills stop. The cause fits and the weight is gone, but the kills were a day or more apart, so a day or two
without one is the evidence. To look: `journalctl -k | grep -i "out of memory"` on the machine.

## Deployed

`0681a52` on 22 December, 16:12 UTC, on Anselm's standing word for this service.
