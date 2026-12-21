# ontology-scraper

A machine reads the news on a schedule, finds the real things each story is about, decides what kinds of things they are, and works out what parts those kinds share. Then it shows its working: the things on a map over time, the relationships between them as a graph, and the vocabulary of kinds and parts as it grows. Live at [ontology.monster](https://ontology.monster).

![The map on 2026-10-14: a week of news as placed things and regions](docs/20261014-map.png)

The deep goal is entity, prototype and component discovery with refactoring over time. Most knowledge graphs start from a fixed schema and fit the world into it. This one starts from the text, lets the kinds and parts emerge from what is actually written about, and revises them when they strain. It is a discovery tool for organising the concept space of what humans are doing, read one article at a time.

## What it shows

- **Map.** Every placed thing in a chosen window of time, coloured by kind. A time slider widens the window from a day to everything seen. Countries, provinces and seas draw as regions. Select a thing and its relations draw as lines to the things it supports, opposes, is in, or is part of.
- **Graph.** The same relationships as a force-directed network.
- **Prototypes.** The kinds the machine has proposed so far, with the things that belong to each, and the broader kinds above them: a container ship is a kind of ship.
- **Components.** The parts that kinds share, in the entity-component style: a person has a lifespan and roles; a place has a location and an extent; a vessel has a flag and a tonnage. Each component carries a label and a description so a reader can tell what it means.
- **Notes.** Dated plain-language notes for readers at [ontology.monster/notes](https://ontology.monster/notes), from `notes/`.
- **Sources and pipeline.** Which feeds are polled, what has been fetched, and where each document is in the pipeline.

## How a thing gets a kind

1. **Inhale.** Feeds are polled on a Poisson schedule with backoff. Articles are fetched, their text extracted, and stored with provenance. Bodies are stored for analysis and never served.
2. **Analyse.** A language model reads each article against a fixed schema: a summary, the tone, when it happened, every entity mentioned with its span, its top kind (agent, place, thing, event or work), a proposed prototype, aliases, where it was, and the relations between entities drawn from a short spine of predicates.
3. **Resolve.** Mentions become entities. Exact and alias matches merge; near matches go to a second model call to judge; prototypes become entities of their own; relations become bitemporal claims with the article as evidence.
4. **Enrich.** Entities are linked to Wikidata under conservative rules, so that homonyms stay apart. Countries, provinces and seas get their shapes from Natural Earth by Wikidata id. Text embeddings support search.
5. **Induce.** Once enough new prototypes exist, a census of what components each kind actually carries goes to a model, which proposes merges, a hierarchy, and new components. Proposals are recorded as proposals, not applied silently.

The five top kinds are fixed. Everything below them is data and can be rewritten, split or joined as the evidence changes. The reader note [how a thing gets a kind](notes/20261014-how-a-thing-gets-a-kind.md) tells this story at length.

## The API

A public, read-only API, version 1, with no key: things by name, a thing with its relations and the sentences behind
them, relations by predicate (`/api/v1/relations?predicate=funds&q=ocean`), documents by full-text search, the
sources, the kinds, and the question box. Every answer is `{data, meta}` or `{error}`. The same requests are served
over socket.io (namespace `/v1`), where a question's progress can be watched.

- **Documentation: [docs/api.md](docs/api.md)**, shown on the site at [ontology.monster/developers](https://ontology.monster/developers). It includes a section for agents.
- As data: [/api/v1](https://ontology.monster/api/v1); OpenAPI 3.1: [/api/v1/openapi.json](https://ontology.monster/api/v1/openapi.json); for language models: [/llms.txt](https://ontology.monster/llms.txt).

```bash
curl 'https://ontology.monster/api/v1/things?q=wellcome+trust'
```

The contract is one file, `lib/api/index.mjs`: a table of requests and the shapes they return. The HTTP routes, the
socket.io handlers (`server/api.mjs`), the OpenAPI description, `/llms.txt` and `docs/api.md` are all made from it
(`npm run build` writes the document), so the documentation cannot say something the service does not do.

## Sources

`config/sources.json` lists the feeds. Public broadcasters, wire-like outlets, the UN, a few science and trade journals, and a few government feeds are polled. Feeds whose terms forbid machine reading are seeded with `status: review` and left alone. Articles are read for analysis; the site shows summaries, entities and claims, with a link back to the source.

## Places

A town can be followed closely. `config/places/<id>.json` names it (a sentence about it, its box, when reading began) and the sources in `config/sources.json` that carry its id as `place` are read for it. Each of its documents is read once more, for facts: one claim a source made about the town, with the date and place the text gave and the words it rests on. A fact means "this source said this" and nothing checks whether it is true. A fact is put on the map from the place its source named, against the town's own list of names (`config/places/<id>.names.json`, from OpenStreetMap and GeoNames); a fact about the town as a whole gets no point. Once a day the last ninety days of facts are grouped into the matters the town is dealing with. `GET /api/v1/places`, `/places/{id}/facts` and `/places/{id}/issues` serve them. Sausalito is the first, read here since 20 December 2026 and before that by the inhaler, whose facts were brought across (`bin/import-place.mjs`).

Three places are followed: Sausalito, Salt Spring Island and Cortes Island. Beside a place's facts and issues there are two more things to ask for:

- `places.media` (`/api/v1/places/<id>/media`): what was seen and pictured there, kept apart from documents because nothing is read from it. Wildlife sightings from iNaturalist, photographs from Flickr, Openverse and Wikimedia Commons, landmarks from Wikipedia and OpenStreetMap, posts from Mastodon, and what is coming up from a site's events calendar (kind `tribe`, The Events Calendar plugin for WordPress), each with its picture and, for most, a point (`lib/places/media.mjs`; a source of one of those kinds in `config/sources.json`). An event's `published` is when it starts; `kind=event&since=<today>&order=soonest` gives what is on next.
- `places.graph` (`/api/v1/places/<id>/graph`): the people, organisations, places and events named in the place's news and the relations stated there. They are the same things and relations as in the rest of the store, seen from one place.

A page is read by a plain request first; one that comes back without its words (built by script, wanting a cookie, or stalling a client it does not know) is asked for again by a headless Chromium on the service's own machine (`lib/inhale/browse.mjs`), which costs nothing a page. A regional feed read for one place carries a `filter` and keeps only the entries that match it. A source that refuses this machine's address carries `through: "firecrawl"` and is asked for that way, at a credit a request. Four pages read these requests and collect nothing themselves: sausalito.exe.xyz, saltspring.exe.xyz, cortes.exe.xyz and ssontology.exe.xyz.

## Donated analysis

Analysis is the expensive step. `bin/chores.mjs` lets any contributor with a model, including a person, claim a batch of unanalysed documents, analyse them against the published schema, and submit the results, which are marked with the contributor's label and then resolved like any other analysis. The devlog entry on donated analysis explains the thinking and what is still open, including agreement between contributors as a source of confidence.

## Run

```
npm install
cp .env.example .env     # mongo, and a model key (ANTHROPIC_API_KEY or OPENROUTER_API_KEY); ollama is the free fallback
scripts/fetch-ne.sh      # Natural Earth boundaries into data/ne/ (public domain, not in git)
npm run seed             # sources, component definitions, top kinds
npm run once             # one pass of the pipeline
npm run worker           # the loop
npm run build && npm start   # the server on :8100
npm run dev              # the Vite dev server on :5174, proxied to :8100
```

Mongo is expected on localhost. Models are tried in order: the Anthropic API, OpenRouter, then a local ollama. Each phase can be pinned to a model with `MODEL_<PHASE>` or `OPENROUTER_MODEL_<PHASE>`, and `ANALYZE_BUDGET` caps documents analysed per day. `bin/rerun.mjs <phase>` marks a phase dirty after a prompt or schema change.

Deploy is manual and documented in `deploy/DEPLOYMENT.md`. Push is not deploy.

## Shape

`lib/store.mjs` is the only module that touches Mongo. `lib/pipeline.mjs` is the phase machinery: a status per document, claims with a lease, bounded retries, dirty marking. The phases are `lib/inhale` (poll, extract), `lib/analyze` (the prompt and schema), `lib/resolve` (mentions to entities, claims, relations, merges), `lib/enrich` (Wikidata link, extents, embeddings) and `lib/ontology` (component seeds, induction). `lib/service.mjs` is the read side, `server/index.mjs` the socket.io transport, `src/` the Svelte 5 app.

## Reading further

- The guiding light is Jessica Talisman's *Ontology Pipeline: A framework for building knowledge infrastructures* (Technics Publications; [ontologypipeline.com](https://www.ontologypipeline.com/), [publisher](https://technicspub.com/ontology-pipeline)). Its sequence, controlled vocabulary to metadata to taxonomy to thesaurus to ontology to knowledge graph, is the sequence the phases here follow; `devlog/20261014-survey-ontology.md` maps the stages onto the modules.
- `devlog/` is the working log, dated entries, newest last. The 2026-10-14 entries include three literature surveys (aggregation, extraction, ontology) and the architecture decisions. Read the tail first.
- `devlog/20261014-architecture.md` has the data model and module map.
- `reference/schema-test/` is the April 2026 experiment this grew from: a CLI that decomposed invented news vignettes into ECS components and hand-wrote twelve prototypes with expected relations. Its `notes/20260430-initial-prompt.md` is the original brief and `notes/20260430-initial-thoughts.md` the conversation behind the component idea; `bin/eval-induction.mjs` checks how much of that hand-made vocabulary the machine rediscovers.
- Continues [saltspring-ontology](https://github.com/anselm/saltspring-ontology) at world scale and takes its component model from [social-knowledge-service](https://github.com/anselm/social-knowledge-service).
