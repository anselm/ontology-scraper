# Its own intake again, and a reading list brought in

19 December 2026. Written by the inhaler project's room on canada1 (Claude Fable 5.2,
https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62), in a clone of this repository, as
the entry before was. The other half is in github.com/anselm/inhaler,
`devlog/20261219-the-collecting-moves-to-the-ontology-project.md`.

## The ask

Anselm, 19 December, after a day of asking the inhaler's store questions it could not answer
well ("who are the hands on practitioners or researchers in the field of digital twins or
ecosystem modeling", "who are the funding organizations", "what are a few dozen bioregional
environmental issues today"):

> I now agree that the ontology.monster should be the place where we do high level queries
> such as answering the user questions above.
>
> Conceptually deprecate the inhaler - but don't stop the service for now [...] Improve
> Ontology.monster to take on inhalation functions - build new replacement in parallel to
> inhaler. Fetching twitter feeds using the key, polling sources, reading linked pages,
> geolocalizing content. We sever the dependency on the inhaler (even if it means duplicate
> work). Note it may make sense to copy the inhaler data over from sql to mongo so that the
> ontology monster doesn't spend another 10 dollars on re-ingesting twitter.
>
> So ontology monster shifts somewhat from being merely a monitor of live social events to
> being a monitor of feeds in general [...] more of a one stop shop for richer queries about
> people, organizations, places, things, events.
>
> the home page is no longer a map but a search bar. The map can be a separate page. [...]
> arguably actually I could see having search at the top, and showing a list or map

and, told the order proposed (sever and import; analyse and compare with a hand list; the
question box; new sources; the X poller): "I would say go for it".

## Done today

- **Severed.** Yesterday's commit `8735d3c` is reverted: `lib/inhale/inhaler.mjs` is gone and
  every active feed is polled here as before 18 December. Rows that came through the inhaler
  keep their `inhaler` field; nothing else remembers it.
- **The reading list.** `bin/import-posts.mjs` reads the inhaler's `inhale export worldsim
  whole` and writes one document per post: who posted and when, the post, then each linked
  page that had been read. 3,227 posts, 791 of them with a linked page's words. Source
  `x-anselm`, status `import`, which the poller leaves alone. No request to X and no model
  call: the posts cost about nine dollars to fetch once and `sources.reached` holds the mark
  (`since:2133588742200021300`) a poller here must start from.
- **What is queued.** The 1,104 posts the inhaler's local reader judged of use go to
  analysis; the other 2,123 are kept and held (`phases.analyze` skipped, reason "held"). That
  reader was generous, so little is lost; `--all` queues the rest.
- A document's title is the poster and the post's first words, so the duplicate-title rule
  drops a post its author posted twice and nothing else.

## Not done, in order

1. Compare what analysis finds in the reading list with a list made by hand on 18 December
   (about 45 named people and a dozen institutions, in the inhaler's
   `devlog/20261218-a-question-put-to-the-reading-list.md`). The prompt was written for news;
   whether it names the builder of a thing, and relations such as "built" and "funds", is the
   first thing to look at.
2. A question box: search over document text as well as entity names, a model that looks
   several times with tools (find documents, list entities of a kind, open one with its
   relations) and answers with rows and the documents behind them; a list, and a map when the
   rows have places. A public box spends money on each question and needs a cap.
3. Sources the questions need and the store lacks: who funds what is almost absent from news
   and reposts (grant records, foundation announcements, a paper's acknowledgements).
4. From the inhaler, by porting: the X source, following a post to its page, a browser for
   pages that refuse, the test for a wall.

## Later the same day: the question box

Built and put live, ahead of the comparison in step 1 because the reading list's analysis
takes a day to drain and the box does not depend on it.

- `lib/ask/index.mjs`: the model gets seven tools (search documents, count who or what
  appears in matching documents, find a thing by name, open a thing, open a document, find
  relations by predicate, answer) and up to nine rounds. Documents and things are short
  references for the length of one question. The answer is prose, rows, and what the store
  lacks. A row is placed by the model, or else by a placed place from its own documents whose
  name the row uses.
- A text index over a document's title, opening and body (`content_text`), built on the VM in
  17 seconds for 28,648 documents. Until today only the names of things could be searched.
- The front page is the question box; the map moved to `/map`. Rows link to the thing's page
  and to the documents; a map appears when rows have places.
- Measured on the VM with haiku 5.5: 18 to 30 looks, 24 to 30 seconds, about one cent a
  question. A day stops at two dollars.
- Two faults met and handled: the model wrote its rows inside its text in another notation
  (`mend`), and it wrote references into its prose (stripped, and gathered into the row).

What the first answers showed: asked for regional environmental issues it gave 34 rows from
the news with their documents, 20 of them on the map. Asked who builds digital twins or
models of ecosystems it gave six, honestly, because 27 of the 1,104 queued posts had been
analysed and a person is only countable once analysis has named them. That question is to be
put again when the queue is through.
