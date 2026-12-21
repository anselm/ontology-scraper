# A browser of our own

20 December 2026 (21 December UTC). Agent: Claude (Fable 5.2), session in the `inhaler` room on canada1
(https://claude.ai/code/session_018TGCFhGJb64JpM51mYGs62).

## What was asked

Anselm: "Yes if we can improve aggregation with a headless browser that's worth doing. Firecrawl is not good enough ?"
Then: "Yes deploy all when done". (And, on the contact address in the service's requests: "I don't mind sharing my
email address", so `USER_AGENT` stays as it is.)

## Is Firecrawl not good enough

It is good at the one thing only it can do and too rationed for the rest.

- It asks from addresses that are not turned away. Cortes Currents refuses this machine and every one of its pages
  came through Firecrawl. A browser on this machine cannot do that: it asks from the same address.
- The free allowance is a thousand pages a month; 412 were used by 20 December. Pages go unread here at about 370 a
  week.
- It will not fetch the large social networks at all (403 `UNSUPPORTED_SITE`).

## What was going unread, measured

Of 29,900 documents, 3,893 had been set aside as "no usable text" since October. By source: Al Jazeera 2,048, NPR 631,
gov.uk 511, Nature 382, Science 198, UN News 85, others 38. One recent page of each was fetched the way the service
does, from the VM and from canada1:

| site | what happens to a plain request | what reads it |
|---|---|---|
| gov.uk | 200, the text is in the page; the reader library returns nothing | the page's own JSON-LD `articleBody` |
| npr.org | never answers a client it does not know (the request times out); answers a browser | the browser |
| nature.com | sent to a "cookies not supported" page of 3 KB | the browser |
| science.org | 403 | the browser, from canada1; to be seen from the VM |
| aljazeera.com | 200, but the page is a video with a caption of some seventy words | nothing: there is no article |
| news.un.org | 200; the reader library and the browser both find almost nothing | nothing yet |

So most of the loss was not a matter of Firecrawl or a browser: a fifth was the reader library failing on pages whose
text is plainly there, a quarter needed a browser, and half is video pages with nothing to read.

## What was built

- `lib/inhale/article.mjs`: when the reader library finds no article, the page's JSON-LD `articleBody` is used, then
  the paragraphs inside `<article>` or `<main>`. `extractor` says which: `json-ld`, `paragraphs`.
- `lib/inhale/browse.mjs`: a headless Chromium through `playwright-core`. One page at a time, no pictures, video or
  fonts, started when needed and closed after a minute idle (the VM also holds the database and has run out of memory
  before). At most twenty pages a round. A host where it found nothing three times running is left alone for six hours.
- The extract step asks the browser when the plain request gave under 200 characters, or when a feed's summary of
  under 1,000 characters stood in for the page. A document so read has `extractor` ending `+browser`. A host that has
  twice needed the browser is no longer kept waiting on a plain request first (NPR's takes fifteen seconds to fail).
- The render step, which recovers pages linked from posts, asks the browser before Firecrawl, so Firecrawl's allowance
  is spent only on what the browser cannot read. A link says which read it (`how`).
- `deploy/deploy.sh` fetches the browser and its system libraries; a failure there stops nothing.

## Not done

- The 3,893 older documents are not all read again: see what was re-queued in the commit that follows this entry.
- robots.txt is not consulted, by the plain request or by the browser. It never was here; it should be.
- UN News: its story text is not in `<p>` elements inside the article and was not chased.
