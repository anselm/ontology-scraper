<!-- Written by bin/api-docs.mjs from lib/api/index.mjs. Do not edit: change the contract and run `npm run build`. -->

# The ontology.monster API

A machine that reads public news, journals and posts, works out the people, organisations, places, things and events they are about, and keeps the sentences that connect them. This is its public read API.

Version 1. Read only, no key, no account. Open to any origin. The same requests are available over plain HTTP and over socket.io.

- Base address: `https://ontology.monster/api/v1`
- This description as data: [/api/v1](https://ontology.monster/api/v1)
- OpenAPI 3.1: [/api/v1/openapi.json](https://ontology.monster/api/v1/openapi.json)
- For language models: [/llms.txt](https://ontology.monster/llms.txt)
- Source: [github.com/anselm/ontology-scraper](https://github.com/anselm/ontology-scraper) (`lib/api/index.mjs` is the contract; this page is written from it)

## In one minute

```bash
# who is this?
curl 'https://ontology.monster/api/v1/things?q=wellcome+trust'
# who funds what, in documents about the ocean?
curl 'https://ontology.monster/api/v1/relations?predicate=funds&q=ocean'
# ask in plain words (a kept answer returns at once)
curl 'https://ontology.monster/api/v1/ask?q=Who+is+building+digital+twins+or+models+of+ecosystems%3F'
```

## What is in the store

The machine reads sources (news feeds, journals, an account's posts with the pages they link to). Each **document** is analysed by a language model into the **things** it names and the **relations** it states between them, each relation with the sentence it came from. The same thing named in many documents becomes one thing, with a count of how often it was seen. Every thing has one of five top kinds (`agent`, `place`, `thing`, `event`, `work`) and a narrower **kind** the machine proposed for it.

Three cautions for anyone building on it:

- **It is a machine's reading.** Things can be merged wrongly or split in two, and a relation can be misread. Every relation and attribute comes with its document; follow it before relying on it.
- **`seen` is the confidence you have.** A thing seen once is a lead. A thing seen in forty documents exists.
- **It knows only what it has read.** Absence here is not absence in the world. `ask` says what the store lacks in `gaps`.

## Conventions

**Answers.** Every answer is JSON. Success is `{"data": ..., "meta": {...}}`. Failure is `{"error": {"code": "...", "message": "...", "docs": "..."}}` with a matching HTTP status.

**Lists** carry `meta.count`, `meta.limit`, `meta.offset` and `meta.more`. When `more` is true, ask again with `offset` raised by `limit`.

**Ids** are opaque strings. Take them from a search and pass them back unchanged.

**Dates** are ISO 8601 in UTC.

**Errors**

| Status | `code` | Meaning |
|---|---|---|
| 400 | `missing_parameter`, `bad_parameter` | The message names the parameter and what it should be. |
| 404 | `not_found`, `no_such_request` | No such thing, document or request. |
| 429 | `rate_limited` | Too many requests, or the day's budget for new questions is spent. `retry-after` says how many seconds to wait. |
| 500 | `internal` | A fault here. It has been logged. |

**Limits.** 120 requests a minute for one address, and 6 a minute for `ask`. The headers `ratelimit-limit` and `ratelimit-remaining` say where you stand. New questions also share a small daily budget across all callers.

**Stability.** Within version 1, fields are added and never removed or renamed. A change that would break a caller becomes version 2 at a new address, and version 1 stays.

**Text.** A document comes back as its title, address, date and a summary, with what was found in it. Its text is not given; read it at its address. Quotes are single sentences, given as evidence.

## Requests

### `status`

`GET /api/v1/status`

The size of the store and the dates it covers.

Returns `Status`. Example: `https://ontology.monster/api/v1/status`

### `things.search`

`GET /api/v1/things`

Find things by name. Matches words in a thing's name and its other names. A thing whose name is exactly the words given comes first.

| Parameter | Type | Meaning |
|---|---|---|
| `q` | string, required | Words from a name. |
| `kind` | string | Only this top kind. One of: `agent`, `place`, `thing`, `event`, `work`. |
| `limit` | integer | How many to return, 1 to 100. Default 30. |
| `offset` | integer | How many to pass over, for the next page. At most 400. |

Returns `Thing[]`. Example: `https://ontology.monster/api/v1/things?q=wellcome+trust`

### `things.get`

`GET /api/v1/things/{id}`

One thing with everything known about it. Its other names, the kinds proposed for it, stated facts with dates, its relations with the sentences behind them, and the documents that named it.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A thing's id, from a search. |

Returns `ThingDetail`. Example: `https://ontology.monster/api/v1/things/<id>`

### `relations.list`

`GET /api/v1/relations`

Who does what to whom. Relations of one predicate, most seen first. With `q`, only relations stated in documents matching those words: `predicate=funds&q=ocean` is who funds what in documents about the ocean.

| Parameter | Type | Meaning |
|---|---|---|
| `predicate` | string, required | The relation. |
| `q` | string | Only relations stated in documents matching these words. |
| `limit` | integer | How many to return, 1 to 100. Default 50. |
| `offset` | integer | How many to pass over, for the next page. At most 400. |

Returns `Relation[]`. Example: `https://ontology.monster/api/v1/relations?predicate=funds&q=ocean`

### `documents.search`

`GET /api/v1/documents`

Find documents by full-text search. Searches titles, openings and bodies. Words are matched by stem and any may match; a phrase in double quotes must appear. Best matches first.

| Parameter | Type | Meaning |
|---|---|---|
| `q` | string, required | Words, or a phrase in double quotes. |
| `source` | string | Only this source, by id. |
| `limit` | integer | How many to return, 1 to 100. Default 20. |
| `offset` | integer | How many to pass over, for the next page. At most 400. |

Returns `Document[]`. Example: `https://ontology.monster/api/v1/documents?q=%22digital+twin%22+ecosystem`

### `documents.get`

`GET /api/v1/documents/{id}`

One document with the things and relations found in it. Answers `not_found` for a document that has not been analysed yet.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A document's id, from a search. |

Returns `DocumentDetail`. Example: `https://ontology.monster/api/v1/documents/<id>`

### `sources.list`

`GET /api/v1/sources`

What is read.

Returns `Source[]`. Example: `https://ontology.monster/api/v1/sources`

### `places.list`

`GET /api/v1/places`

The towns followed closely.

Returns `Place[]`. Example: `https://ontology.monster/api/v1/places`

### `places.facts`

`GET /api/v1/places/{id}/facts`

What sources have said about a place, newest first. Each is one claim from one source, with the date and the place the text gave and the words it rests on. About a fifth have a point on the map.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A place's id, such as `sausalito`. |
| `since` | string | Only facts from sources published on or after this date, `YYYY-MM-DD`. |
| `placed` | string | `1` for only the facts with a point on the map. One of: `1`. |
| `kind` | string | Only this kind of fact. |
| `limit` | integer | How many to return, 1 to 1000. Default 200. |
| `offset` | integer | How many to pass over, for the next page. |

Returns `Fact[]`. Example: `https://ontology.monster/api/v1/places/sausalito/facts?limit=20`

### `places.issues`

`GET /api/v1/places/{id}/issues`

What a place is dealing with. Three to twelve standing matters, read once a day from the place's last ninety days of facts, each with the facts it rests on. `meta.read` says when.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A place's id, such as `sausalito`. |

Returns `Issue[]`. Example: `https://ontology.monster/api/v1/places/sausalito/issues`

### `places.media`

`GET /api/v1/places/{id}/media`

What has been seen and pictured in a place, and what is coming up there. Wildlife sightings, photographs, landmarks, short posts and calendar events, each with its picture where it has one and, for most, a point. Newest first; landmarks have no date and come last. An event's `published` is when it starts, so events still to come sort ahead of everything else: ask for one `kind` at a time. For what is on next, ask `kind=event`, `since` today and `order=soonest`. `meta.kinds` counts what is held of each kind.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A place's id, such as `saltspring`. |
| `kind` | string | Only this kind. One of: `sighting`, `photo`, `landmark`, `post`, `event`. |
| `since` | string | Only what was seen, taken or posted, or what starts, on or after this date, `YYYY-MM-DD`. |
| `order` | string | `soonest` for earliest first, which is the order to read coming events in. One of: `soonest`. |
| `placed` | string | `1` for only what has a point on the map. One of: `1`. |
| `limit` | integer | How many to return, 1 to 1000. Default 200. |
| `offset` | integer | How many to pass over, for the next page. |

Returns `Media[]`. Example: `https://ontology.monster/api/v1/places/saltspring/media?kind=sighting&limit=20`

### `places.graph`

`GET /api/v1/places/{id}/graph`

The people, organisations, places and events in a place's news, and how they relate. Made from the place's documents that have been analysed, newest first. Things come most named in the place first. `meta.documents` says how many documents it rests on. For everything known about one thing, ask `things.get` with its id.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A place's id, such as `saltspring`. |
| `limit` | integer | How many things at most, 1 to 1000. Default 300. |

Returns `PlaceGraph`. Example: `https://ontology.monster/api/v1/places/saltspring/graph`

### `kinds.list`

`GET /api/v1/kinds`

The kinds of thing the machine has proposed. Most populated first.

| Parameter | Type | Meaning |
|---|---|---|
| `kind` | string | Only this top kind. One of: `agent`, `place`, `thing`, `event`, `work`. |
| `limit` | integer | How many to return, 1 to 500. Default 100. |
| `offset` | integer | How many to pass over, for the next page. |

Returns `Kind[]`. Example: `https://ontology.monster/api/v1/kinds?kind=agent&limit=20`

### `kinds.get`

`GET /api/v1/kinds/{id}`

One kind, with narrower kinds and examples.

| Parameter | Type | Meaning |
|---|---|---|
| `id` | string, required | A kind's id, such as `proto:university`. |

Returns `KindDetail`. Example: `https://ontology.monster/api/v1/kinds/proto%3Auniversity`

### `questions.list`

`GET /api/v1/questions`

Questions already answered, newest first. Asking one of these again costs nothing and answers at once.

| Parameter | Type | Meaning |
|---|---|---|
| `limit` | integer | How many to return, 1 to 50. Default 12. |

Returns `Question[]`. Example: `https://ontology.monster/api/v1/questions`

### `ask`

`GET /api/v1/ask`

Ask a question in plain words. A model searches the store several times and answers only from what it finds, with the documents each row rests on. A question asked before answers at once from the kept answer (`cached`). A new question takes 20 to 60 seconds and draws on a small daily budget shared by all callers; when it is spent the answer is `rate_limited` until midnight UTC. Over socket.io, what the model is doing arrives as `progress` events while you wait.

| Parameter | Type | Meaning |
|---|---|---|
| `q` | string, required | The question, up to 400 characters. |

Returns `Answer`. Example: `https://ontology.monster/api/v1/ask?q=Who+is+building+digital+twins+or+models+of+ecosystems%3F`

## Shapes

### Thing

A real thing the machine found: a person, an organisation, a place, an object, an event or a work.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Opaque identifier. Take it from a search; do not build one. |
| `label` | string | Its name as most often written. |
| `kind` | string | The top kind: agent, place, thing, event, work. People and organisations are both `agent`. |
| `type` | string | The narrower kind the machine proposed, such as person, university, river, treaty. |
| `description` | string | One sentence from the first document that named it. |
| `seen` | integer | How many documents named it. A thing seen once is a lead, not a fact. |
| `first_seen` | date-time or null | Publication date of the earliest document naming it. |
| `last_seen` | date-time or null | Publication date of the latest. |
| `location` | object or null | `{lat, lon, radius_m}` when it has a position on the earth. |
| `wikidata` | string or null | Its Wikidata id when one was matched with confidence. |
| `url` | string | Its page on the site, for a person to read. |
| `api` | string | This thing in full through the API. |

### ThingDetail

A Thing with everything known about it. All the fields of `Thing`, and:

| Field | Type | Meaning |
|---|---|---|
| `aliases` | string[] | Other names it was written under. |
| `types` | object[] | Every kind proposed for it: `{label, score}`. |
| `attributes` | object[] | Stated facts with dates: `{field, value, from, to, source, published, document}`. `document` is a document id. |
| `relations` | Relation[] | Its relations to other things, most seen first. |
| `documents` | object[] | Up to 40 documents naming it, newest first: `{id, title, url, source, published, quote}`. |

### Relation

One thing doing something to another, as stated in a document.

| Field | Type | Meaning |
|---|---|---|
| `from` | Thing | The subject. |
| `predicate` | string | One of: part-of, member-of, located-in, owns, controls, leads, works-for, represents, attacks, supports, opposes, funds, produces, transports, travels-through, meets, announces, causes, affects, participates-in, related-to. |
| `to` | Thing | The object. |
| `seen` | integer | How many documents stated it. |
| `quote` | string | The sentence, from the latest document stating it. |
| `document` | object or null | That document: `{id, title, url, published}`. |

### Document

Something that was read: an article, a paper, a post with the pages it links to.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Opaque identifier. |
| `title` | string | Its title. A post's title is its author and first words. |
| `url` | string | Where it was published. Read the text there. |
| `source` | string | The id of the source it came through; see `sources.list`. |
| `published` | date-time or null | When it was published. |
| `summary` | string | Two or three sentences written by the model that analysed it; before analysis, the publisher's own opening. |
| `analysed` | boolean | Whether its things and relations have been worked out yet. |
| `api` | string | This document in full through the API. |

### DocumentDetail

A Document with what was found in it. All the fields of `Document`, and:

| Field | Type | Meaning |
|---|---|---|
| `things` | object[] | Each thing named: `{name, kind, type, description, thing}`. `thing` is the Thing it was resolved to, or null. |
| `relations` | object[] | Each relation stated: `{from, predicate, to, quote}`, with names as written in the document. |

### Source

A feed, an account or an import that documents come through.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier, usable as `source` in `documents.search`. |
| `title` | string | Its name. |
| `url` | string | Its address, when it has one. |
| `publisher` | string | Who publishes it. |
| `tags` | string[] | Loose labels. |
| `status` | string | active, paused, or import (loaded once, not polled). |
| `documents` | integer | How many documents came through it. |
| `last_document` | date-time or null | When the latest arrived. |
| `note` | string | A remark about it. |

### Place

A town followed closely: its own sources, what they said, and the matters it is dealing with.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier, used in the paths below. |
| `name` | string | Its name. |
| `about` | string | A sentence about it. |
| `center` | number[] or null | `[lat, lon]`. |
| `bbox` | number[] or null | Its box: `[south, west, north, east]`. |
| `reading_since` | date-time or null | When this service began reading for it. Earlier facts were brought from the service that read it before. |
| `facts` | integer | How many facts are held. |
| `placed` | integer | How many of them have a point on the map. |
| `issues_read` | date-time or null | When its issues were last read. |
| `sources` | object[] | What is read for it: `{id, title, status}`. |

### Fact

One thing a source said about a place. It means "this source said this", never more: nothing checks whether it is true.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier. |
| `kind` | string | One of: event, decision, proposal, plan, hazard, incident, measurement, opinion, other. |
| `headline` | string or null | The claim in four to nine words. A shortening of the claim, not checked against the source. |
| `claim` | string | One sentence saying what the source says. |
| `at` | date-time or null | The date it happened or will happen, when the text gave one. |
| `when` | string or null | That date as the model wrote it. |
| `where` | string or null | The place as the text named it. |
| `who` | string[] | Organisations, agencies and holders of public office named as acting. Private individuals are not named. |
| `quantity` | string or null | The number that matters, with its unit. |
| `quote` | string or null | The words of the text the claim rests on. Null when the words the model gave were not found in the text. |
| `lat` | number or null | Latitude, when the named place is one this service knows. |
| `lon` | number or null | Longitude. |
| `place` | string or null | The known place it was put at. |
| `placed` | string | How: `name` (the whole name matched), `part` (a known name inside it), `beat` (the town as a whole, no point), `none`. |
| `url` | string | The source's page. |
| `title` | string | The source's title. |
| `source` | string | Who published it. |
| `published` | date-time | When the source was published. |
| `document` | string or null | The Document it was read from. Null for facts brought from the earlier service. |

### Issue

A standing matter a place is dealing with, read from its last ninety days of facts. A model's grouping, made again from scratch each day.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier within this reading. |
| `title` | string | A short title. |
| `summary` | string | Two or three sentences on what is at stake and where it stands. |
| `first` | date-time or null | The earliest date among its facts. |
| `last` | date-time or null | The latest. |
| `facts` | Fact[] | The facts it rests on. |

### Media

Something seen or pictured in a place, or coming up there: a wildlife sighting, a photograph, a landmark, a short post or a calendar event. It is given as its publisher gave it; nothing is read from it by a model.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier. |
| `kind` | string | One of: sighting, photo, landmark, post, event. |
| `via` | string | Where it came through: inaturalist, flickr, openverse, commons, wikipedia, osm, mastodon, tribe (a site's events calendar). |
| `title` | string | Its title: a species, a photograph's name, a landmark's name, a post's first words, an event's name. |
| `summary` | string or null | A sentence or two from its publisher. |
| `image` | string or null | The address of its picture, at its publisher. Each picture has its own licence; follow `url` for it. |
| `url` | string | Its page at its publisher. |
| `author` | string or null | Who made it. |
| `lat` | number or null | Latitude. |
| `lon` | number or null | Longitude. |
| `place` | string or null | The place it was given or put at; for an event, its venue as the calendar wrote it. |
| `placed` | string | How it got its point: `source` (it came with one), `name` or `part` (a known place name in its venue or title), `none`. |
| `topics` | string[] | Loose labels from its publisher. |
| `published` | date-time or null | When it was seen, taken or posted; for an event, when it starts. Null for landmarks. |
| `ends` | date-time or null | For an event, when it ends. |

### PlaceGraph

The things a place's documents named and the relations they stated. The same things and relations as everywhere else here, seen from one place.

| Field | Type | Meaning |
|---|---|---|
| `things` | object[] | Each a Thing with three more fields: `seen_here` (how many of the place's documents named it), `quote` (the words of the latest) and `document` (`{id, title, url, published}`). A thing whose name is a known place name in the place is at that point. |
| `relations` | object[] | Each `{from, predicate, as_written, to, seen_here, quote, document}`; `from` and `to` are Thing ids found in `things`. |

### Kind

A kind of thing proposed by the machine while reading, such as university or river.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier, of the form `proto:<name>`. |
| `label` | string | Its name. |
| `kind` | string | The top kind it falls under. |
| `things` | integer | How many things are of this kind. |
| `broader` | string[] | Ids of the kinds it is a narrower form of. |

### KindDetail

A Kind with its neighbours and examples. All the fields of `Kind`, and:

| Field | Type | Meaning |
|---|---|---|
| `narrower` | object[] | Kinds that are narrower forms of it: `{id, label, things}`. |
| `examples` | Thing[] | Up to 100 things of this kind, most seen first. |

### Question

A question that has been answered and kept.

| Field | Type | Meaning |
|---|---|---|
| `question` | string | As asked. |
| `asked` | date-time | When. |
| `rows` | integer | How many rows the answer has. |

### Answer

A model's answer to a question, written only from what is in the store.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Identifier of the kept answer. |
| `question` | string | As asked. |
| `asked` | date-time | When it was answered. |
| `cached` | boolean | True when this is a kept answer to the same question, returned without asking the model again. |
| `text` | string | The answer in prose. |
| `gaps` | string | What the store lacks for this question. Read it before relying on the answer. |
| `rows` | object[] | The answer as a list: `{label, kind, why, thing, seen, place, location, documents}`. `thing` is a Thing id or null; `documents` are document ids. |
| `documents` | object[] | The documents the rows rest on: `{id, title, url, source, published}`. |
| `model` | string | The model that wrote it. |

### Status

The size of the store.

| Field | Type | Meaning |
|---|---|---|
| `version` | string | API version. |
| `documents` | integer | Documents read. |
| `analysed` | integer | Documents analysed. |
| `things` | integer | Things found. |
| `relations` | integer | Relations found. |
| `kinds` | integer | Kinds proposed. |
| `sources` | integer | Sources. |
| `from` | date-time or null | Earliest date a thing was seen. |
| `to` | date-time or null | Latest. |

## Over socket.io

For a program that keeps a connection open, or wants to watch a question being answered. Connect to the namespace `/v1` and send the event `request` with a request's name and parameters; the answer comes through the acknowledgement, in the same envelope as over HTTP, with `status` beside it.

```js
import { io } from "socket.io-client";
const api = io("https://ontology.monster/v1");

const call = (name, params = {}) => api.timeout(120000).emitWithAck("request", { name, params });

const found = await call("things.search", { q: "wellcome trust" });
// → { status: 200, data: [ ...Thing ], meta: { request: "things.search", count, limit, offset, more } }

api.on("progress", (p) => console.log(p.step));          // what the model is doing, while `ask` works
const answer = await call("ask", { q: "Who funds research on kelp forests?" });

api.on("things", (things) => console.log(things.length, "new things"));   // after `watch`
await api.emitWithAck("watch", { what: "things" });       // new things as they are found, about twice a minute
```

| Event you send | Payload | Acknowledgement |
|---|---|---|
| `request` | `{ name, params }` | `{ status, data, meta }` or `{ status, error }` |
| `describe` | none | The description at `/api/v1` |
| `watch` | `{ what: "things" }` | `{ status: 200, data: { watching: ["things"] } }` |
| `unwatch` | `{ what: "things" }` | the same |

| Event you receive | Payload | When |
|---|---|---|
| `progress` | `{ request: "ask", step }` | While a new question is being answered: one line for each look the model takes. |
| `things` | `Thing[]` | After `watch`: things found since the last such event. |

The request names are the ones above (`things.search`, `relations.list`, ...). The same limits apply, counted for the connection's address. One `ask` at a time for a connection.

## For agents

If you are a language model using this service for someone:

1. **For a question about who, which or what, start with `ask`.** It does the searching and reading and returns rows with their documents. Check `cached` and `asked` to see how old the answer is, and read `gaps`.
2. **To check or extend an answer, go to the data.** `things.search` for a name, then `things.get` for its relations and documents. `relations.list` with a predicate (`funds`, `works-for`, `leads`, `member-of`, `produces`) and words in `q` to find, say, funders in a field. `documents.search` for the documents themselves.
3. **Report `seen`, and cite documents by their `url`.** Do not present a thing seen once as established.
4. **People and organisations are both kind `agent`**; the narrower `type` (person, company, foundation, university) tells them apart.
5. **Search words are matched by stem and any may match.** Put a phrase in double quotes to require it. Different communities use different words for the same subject, so try more than one.
6. **Do not loop over `ask`.** New questions share one small daily budget. Use the data requests for volume; they are cheap.
