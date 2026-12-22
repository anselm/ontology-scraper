# ontology-scraper

Project-specific orientation only. House policy (devlog, git, UX, writing,
deploy) comes from the harness and is not repeated here.

## What this is

A machine reads the news on a schedule, finds the real things it is about,
decides what kinds of things they are (prototypes) and what parts those kinds
share (components), and shows its working: things on a map over time, a
relationship graph, the vocabulary of kinds and parts, and dated notes for
readers. The deep goal is entity, prototype and component discovery with
refactoring over time. Live on exe.dev VM `ontology-monster`; domain
`ontology.monster` (Cloudflare). Continues `saltspring-ontology`.

## Where things are

- Code: this folder. Repo: `anselm/ontology-scraper`.
- Devlog: `devlog/` (dated entries; read the tail first). The 2026-10-14
  entries hold the three literature surveys and the architecture decisions.
- Reader notes: `notes/` (dated markdown, bundled into the site at `/notes`).
- Deploy: `deploy/provision.sh`, `deploy/secrets.sh`, `deploy/deploy.sh`
  (manual; push is not deploy). Units on the VM: `ontology-server` (:8100)
  and `ontology-worker`. Secrets in `/etc/ontology.env` on the VM, from the
  local `.env`.

## Project-specific facts

- Models, in tier order: Anthropic SDK (`ANTHROPIC_API_KEY`; the account had
  no credits on 2026-10-14, so the tier retires itself on a billing error),
  OpenRouter (`OPENROUTER_API_KEY`), local ollama (`gpt-oss:20b`, canada1
  only). Since 2026-10-19 the bulk phases run on haiku 5.5
  (`OPENROUTER_MODEL_ANALYZE`, `OPENROUTER_MODEL_JUDGE`) with sonnet 5.5 as
  the second-attempt fallback and opus 5.5 for induction; the measurement
  behind that is `devlog/20261019-cost-pass.md`. `ANALYZE_BUDGET` documents
  a day (400 on the VM). A 402/429 from OpenRouter pauses the tier and
  releases the claim; `bin/unfail.mjs analyze` revives documents that were
  failed by billing before that fix.
- Induction (`lib/ontology/induce.mjs`) learns relation slots per prototype in the census and proposes
  both new components and fields for existing ones, dropping repeats. `reference/schema-test/` is the
  April 2026 precursor kept verbatim (not built, not imported); `bin/eval-induction.mjs` compares the
  live vocabulary against its hand-made components and prototypes with no model calls.
- Spend: every model call is recorded in the `calls` collection by `lib/analyze/llm.mjs` (phase, model, tokens, dollars);
  the pipeline page and the health digest read it. Induction runs at most every `INDUCE_EVERY_H` hours (6) and not past
  `SPEND_CAP_USD` (5) a day; its hierarchy pass only sends prototypes not yet reviewed. See `devlog/20261108-unmeasured-induction.md`.
- Alerts: `bin/health.mjs` (checks in `lib/health.mjs`: stale present, stalled worker, no intake, billing
  errors, failure rate, disk, site) runs hourly on the VM from `ontology-health.timer` and pushes problems,
  all-clears and a daily digest to ntfy topic `NTFY_TOPIC` (anselm-alerts) via `lib/alerts.mjs`; a 402 from
  OpenRouter pushes at once. Run it by hand with `node bin/health.mjs` (add `--force` to send a digest now).
- Mongo: `ontology` database; locally the hustles docker mongo on :27017, on
  the VM a docker mongo bound to localhost. `lib/store.mjs` is the only
  module touching it.
- Phases are claimed by status with a lease (`lib/pipeline.mjs`); bump a
  phase's VERSION constant or run `bin/rerun.mjs <phase>` to re-run it.
- Wikidata linking is deliberately conservative: a place must sit within a
  few radii of the model's approximate point, anything else must share a
  description word; otherwise skipped (homonyms: Stratford, Maffra).
- MapLibre 6.14 loads its worker from a file beside the bundle that Vite does
  not emit; `scripts/copy-worker.mjs` (prebuild) copies it to
  `public/maplibre/` and MapView calls `setWorkerUrl`.
- The server caches `dist/index.html` at start: restart it after a build.
- Screenshots: `scripts/shot.mjs <url> <out> [w] [h] [dark]` (CDP, waits for
  the socket; run with the sandbox off).
- Intake is this project's own again since 2026-12-19 (`devlog/20261219-its-own-intake-and-a-reading-list.md`). For one
  day (2026-12-18) the feeds came through the inhaler (inhaler.exe.xyz); Anselm then decided that this project takes on
  the collecting and becomes the one place asked about people, organisations, places, things and events, and that the
  inhaler is to be made obsolete over time. The inhaler is not read from here.
- A person's posts as a source: `bin/import-posts.mjs` brings in the inhaler's export of a reading list (source
  `x-anselm`, status `import`: Anselm's posts and reposts on X, each with the pages it links to, as one document).
  `sources.reached` holds where X's paid fetching had got to; a poller here must start from that mark and never ask
  again for older posts (they were paid for once). Posts the inhaler's reader judged of no use are held from analysis
  (`phases.analyze` skipped, reason "held: ..."); `--all` queues them.
- The question box (`lib/ask/index.mjs`, the front page `src/pages/Ask.svelte`, `bin/ask.mjs "<question>"` from a shell; since
  2026-12-19): a model with tools over the store, not a context load. It needs OpenRouter (`chat` in `lib/analyze/llm.mjs`),
  runs on `OPENROUTER_MODEL_ASK` (haiku 5.5, about a cent and half a minute a question), stops for the day at `ASK_CAP_USD` (2),
  and keeps every question in `asks`; the same question within a day is answered from there (`--fresh` asks again). The map is
  at `/map`. Document search is the `content_text` index (title, opening, body); bodies are searched, never served.
- X as a source (`lib/inhale/x.mjs`, since 2026-12-19): a source row with `kind: "x"` and `x: {account, userId, since}` is read
  every six hours with `X_BEARER` (the VM's `/etc/ontology.env`; on canada1 the key is in `~/.config/inhaler/x`). It asks only for
  posts newer than `x.since`; never clear that mark, every post read is paid for. A post and the pages it links to are one document
  (`extractPost`). No browser on the VM, so a page that refuses a plain request is named and not read.
- Material by hand (`lib/inhale/add.mjs`, the page `/add`, not in the menu; `POST /api/add` with `x-add-key`): needs `ADD_KEY`
  in the VM's settings (a copy on canada1 in `~/.config/ontology/add-key`). Links become documents to fetch, prose becomes
  documents in parts of 6,000 characters. Source `added`.
- The public API, version 1 (`lib/api/index.mjs` is the contract: the table `REQUESTS` and the public `SHAPES`; `server/api.mjs`
  carries it over HTTP at `/api/v1/...` and socket.io namespace `/v1`). To add a request add a row; never rename or remove a field
  within v1. `npm run build` runs `bin/api-docs.mjs`, which writes `docs/api.md`; the page `/developers` shows that file. Do not
  edit `docs/api.md` by hand. Read only, no key, any origin; documents go out as summary and address, never their text. Limits per
  address: `API_PER_MINUTE` (120), `API_ASK_PER_MINUTE` (6); `ask` also shares the question box's daily cap. The pages' own
  socket requests (`rpc` on the default namespace) are not part of the public contract.
- The contact address in the default `USER_AGENT` (`lib/env.mjs`) is there on Anselm's word (20 December 2026: "I don't
  mind sharing my email address"). The media readers leave it out; that is harmless and not a rule.
- Three ways to read a page, tried in this order, cheapest first. A plain request and the reader library, with two plainer
  fallbacks for a page the library finds no article in (JSON-LD `articleBody`, then the paragraphs inside `<article>` or
  `<main>`; `lib/inhale/article.mjs`). The browser on this machine (`lib/inhale/browse.mjs`, Chromium through
  `playwright-core`, fetched by `deploy/deploy.sh`): for a page built by script, one that wants a cookie kept, or a site that
  stalls an unfamiliar client; free, no allowance, at most `BROWSE_PER_TICK` (20) pages a round, `BROWSE=0` turns it off.
  Firecrawl last: only it asks from another address, so only it reads a site that refuses this machine's, and it is rationed.
  A document that needs the browser when the round's share is used waits as it is; a browser that will not start is the
  machine's state and marks nothing. Nor does no answer: a failed or stalled connection, a 429 or a server error
  makes the document wait and rests the site twenty minutes (`resting`); only a refusal or an empty page counts against a
  site (`leftAlone`, six hours), and only a document unanswered on five tries is set aside, under its own reason.
  What comes back is not always the article: `notice()` in `lib/inhale/article.mjs` refuses a subscription box or a cookie
  notice taken for one, and a page that names an offer to subscribe or buy is `walled` (the feed's words only). When texts
  of a source come out short or alike, look at them before trusting the count: `bin/withdraw.mjs` takes back what an
  analysis of the wrong text put into the graph, and the kept pages let a corrected reader be tried without asking the site. Do not send every page to the browser: it is ten times slower than a request.
  A source may carry `through: "browser"` (Cortes Currents): its feed and pages are then asked for by the browser only.
  Try that before `through: "firecrawl"`; a 403 to a plain client is more often about the client than the address.
- Lost pages (`lib/inhale/render.mjs`, phase `render` on content, before analysis): with `FIRECRAWL_API_KEY` in the VM's settings a
  linked page left blocked, thin or failed is asked for once through Firecrawl, at most `RENDER_MONTHLY` (900) a month, counted in
  `state`. Without the key nothing runs. Only the address is sent. A PDF costs a credit a page, so only its first five pages are read, and nothing is asked when fewer than 60 credits are left. The key is on canada1 in `~/.config/ontology/firecrawl`. An analysed document gains the text and is not analysed again.
- Papers (`lib/enrich/paper.mjs`, phase `paper` on content, before analysis in the worker): a DOI or arXiv number in a document's
  address or links is looked up in OpenAlex and the authors, institutions and funders are written at the head of the text.
  Already-analysed documents keep the record in `papers` and are not read again unless `PAPER_REREAD=1`.
- The page as fetched is kept beside the document, not in it: collection `pages`, the document's id, gzip
  (`lib/inhale/kept.mjs`). Only the extract phase reads it, when a document is read again. Until 22 December 2026 it was the
  field `pageHtml` on the document: 6 GB of a 6.4 GB collection, read by every claim, and the database was killed for memory
  about once a day. Never put a large blob on a `content` row. `pipe.status()` still counts content by index; do not group
  or scan `content` on a page request.
- Sources whose terms forbid machine reading (BBC, NYT) are seeded with
  `status: review` and not polled. Bodies are stored, never served.
- ontology.monster and www are live (2026-10-14): grey-cloud CNAMEs to
  `ontology-monster.exe.xyz`, registered with exe.dev. Rebind or add a
  domain with `~/projects/2027/harness/bin/exe-domain <vm> <domain>` on canada1. See
  `deploy/DEPLOYMENT.md` and `devlog/20261014-domain-live.md`.
- Places (`lib/places/index.mjs`, `devlog/20261219-sausalito-is-read-here.md`): a town with its own sources (`place` on a
  source in `config/sources.json`), a content phase `facts` that reads each of its documents for dated, placed claims into
  the `facts` collection, and its issues read once a day into `issues`. Sausalito is the first; the Sausalito Model's page
  (`anselm/esimv1-sausalito-model`, `view/index.html`) reads `/api/v1/places/sausalito/facts` and `/issues`, so those two
  requests and the fields `claim, headline, at, published, lat, lon, place, url, source` have a reader: do not rename them.
  A source with `whole` gives all there is (a search's headlines, a notice, a post): its documents are never fetched or
  analysed, only read for facts. Documents published before a place's `since` were read by the inhaler and imported
  (`bin/import-place.mjs`); the facts step skips them. `kind: "fxtwitter"` sources are public service accounts read
  through FixTweet, free and often down; X's paid API is for the reading list only.
- Never put shared state that a request helper writes where an effect can read it (`src/lib/pending.svelte.js` uses
  `untrack`): on 20 December 2026 that made the map ask 5,000 times and the database was killed for memory. To see what a
  page sends: `node scripts/phone-timing.mjs <url> 0`.

## In a cloud session (since 2026-11-21)

This repo is worked on in Claude Code cloud sessions, where the harness at
`~/projects/2026/harness` does not exist. The house skills are installed into
`.claude/skills/` at session start by the environment's setup script from the
public repo github.com/anselm/house-skills (gitignored here; the harness stays
the source). Durable thinking goes in dated `devlog/` entries. Never invent a
fact, date, URL or title; say "I guessed" when you guessed. Commit often; a
push is a deploy on several of Anselm's sites, so push only when he says.
Keys are not in the repo: in the cloud they are network secrets on the
environment; on the production VM they are in its own .env.
- This service is the only one in Anselm's fleet that collects (Anselm, 19 December 2026: "make ontology.monster the sole
  aggregator in our fleet"; `devlog/20261219-the-islands-read-from-here.md`). Four pages read it and collect nothing:
  sausalito.exe.xyz (`places.facts`, `places.issues`), saltspring.exe.xyz and cortes.exe.xyz (`places.facts?placed=1`,
  `places.media?kind=...&placed=1`, `places.issues`; `client/src/net.js` in `anselm/saltspring` and `anselm/cortes-island`)
  and ssontology.exe.xyz (`places.graph`, `things.get`; `app/src/lib/source.js` in `anselm/saltspring-ontology`). The
  fields those files read have readers: add fields, do not rename or remove them. Media rows: `id, kind, via, title,
  summary, image, url, author, lat, lon, place, placed, topics, published`. Graph things: a Thing plus `seen_here, quote,
  document`; graph relations: `from, predicate, as_written, to, seen_here, quote, document`.
- Media (`lib/places/media.mjs`, collection `media`) is not content: no phase touches it and no model reads it. A media
  source is polled at its `every` (seconds) and nothing else; a row with a point well outside its place's box is dropped.
- A calendar event is a media row of kind `event` (reader `tribe`): `published` is its start, `ends` its end, `place` its
  venue as written, and its point comes from the place's names. A venue the island writes differently from the map
  ("Gorge Hall" for Gorge Community Hall) is an entry with `"from": "alias"` in `config/places/<id>.names.json`, at the
  point of the name it stands for; a venue with no known point gets none. Do not put a venue at a street's midpoint.
- A source may carry `filter` (a regular expression over an entry's title and opening; a regional paper read for one
  island) and `through: "firecrawl"` (its feed and pages are fetched through Firecrawl because it refuses this address:
  Cortes Currents). The second spends the monthly allowance, so keep `every` long (twelve hours) on such a source.
- A source may carry `fresh: true`: the inhaler never read it (Cortes Currents, VanIsle News), so none of its facts were
  imported and its documents are read for facts whatever their date, where a place's other documents published before
  the place's `since` are skipped.
