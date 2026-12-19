<script>
  // The front page: a question in plain words, answered from the store. The answer is prose, then the things it names
  // as rows with the documents behind each, then a map when some of the rows have a place. What the asker is doing is
  // shown while it works, because a question takes about half a minute.
  import { socket, color, day } from "../lib/api.js"; import { route, setQuery } from "../lib/router.svelte.js"; import MapView from "../lib/MapView.svelte";
  let q = $state(route.q.get("q") || ""), busy = $state(false), steps = $state([]), a = $state(null), err = $state(""), selected = $state(null);
  const examples = ["Who is building digital twins or models of ecosystems?", "What are the main environmental issues, region by region, in recent weeks?", "Which organisations fund research on oceans or forests?"];
  socket.on("ask-step", (s) => { if (busy) steps = [...steps, s]; });
  function ask(text) {
    if (text) q = text; const question = q.trim(); if (!question || busy) return; busy = true; steps = []; a = null; err = ""; selected = null; setQuery({ q: question });
    socket.timeout(300000).emit("rpc", { name: "ask", payload: { q: question } }, (e, res) => { busy = false; if (e) err = "no reply from the server"; else if (!res?.ok) err = res?.error || "that did not work"; else a = res.data; });
  }
  const docsById = $derived(new Map((a?.documents || []).map((d) => [d.id, d])));
  const features = $derived((a?.rows || []).map((r, i) => ({ r, i })).filter(({ r }) => r.location).map(({ r, i }) => ({ type: "Feature", geometry: { type: "Point", coordinates: [r.location.lon, r.location.lat] }, properties: { id: "row" + i, label: r.label, top: r.top || "event", mentions: 6 } })));
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  if (q.trim()) ask();
</script>
<h1 class="text-lg font-semibold">Ask <span class="text-sm font-normal text-dim">a question, answered from what has been read</span></h1>
<form class="mt-3 flex gap-2" onsubmit={(e) => { e.preventDefault(); ask(); }}>
  <input class="min-w-0 flex-1 rounded-[4px] bg-panel px-3 py-2 text-sm ring-1 ring-line focus:outline-none focus:ring-brand" placeholder="Who is working on …? What is happening in …?" maxlength="400" bind:value={q} />
  <button class="rounded-[4px] bg-brand px-3 py-2 text-sm text-paper disabled:opacity-50" disabled={busy || q.trim().length < 8}>{busy ? "looking" : "ask"}</button>
</form>
{#if !a && !busy && !err}
  <div class="mt-3 flex flex-col items-start gap-1 text-sm">{#each examples as x}<button class="text-left text-dim hover:text-brand" onclick={() => ask(x)}>{x}</button>{/each}</div>
  <p class="mt-6 text-sm leading-6 text-dim">A model looks through the documents and the things found in them, several times, and answers only from what is there, with the documents it relied on. It is a machine's reading: follow the links before relying on it. The things themselves are on the <a class="underline" href="/map">map</a> and the <a class="underline" href="/graph">graph</a>.</p>
{/if}
{#if busy || (err && steps.length)}<ul class="mt-4 space-y-0.5 text-xs text-dim">{#each steps as s, i}<li class={busy && i === steps.length - 1 ? "text-ink" : ""}>{s}</li>{/each}{#if busy && !steps.length}<li>reading the question</li>{/if}</ul>{/if}
{#if err}<p class="mt-4 text-sm text-red-500">{err}</p>{/if}
{#if a}
  <p class="mt-5 text-sm leading-6 whitespace-pre-line">{a.text}</p>
  {#if a.gaps}<p class="mt-2 text-sm leading-6 text-dim"><span class="font-medium">What the store lacks:</span> {a.gaps}</p>{/if}
  {#if features.length}<div class="relative mt-6 h-80 overflow-hidden rounded-[4px] ring-1 ring-line"><MapView {features} {selected} onSelect={(id) => { selected = id; document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" }); }} /></div><p class="mt-1 text-xs text-dim">{features.length} of the {a.rows.length} have a place.</p>{/if}
  {#if a.rows.length}
  <ol class="mt-5 space-y-3">{#each a.rows as r, i}
    <li id={"row" + i} class="flex gap-2 text-sm {selected === 'row' + i ? 'rounded-[4px] bg-panel' : ''}">
      <span class="num w-6 shrink-0 pt-0.5 text-right text-xs text-dim">{i + 1}</span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-baseline gap-x-2">{#if r.top}<span class="inline-block h-2 w-2 shrink-0 self-center rounded-full" style="background:{color(r.top)}"></span>{/if}{#if r.entity}<a class="font-medium hover:text-brand" href={"/e/" + encodeURIComponent(r.entity)}>{r.label}</a>{:else}<span class="font-medium">{r.label}</span>{/if}<span class="text-xs text-dim">{r.kind}{#if r.placeLabel} · <a class="hover:text-brand" href={"/e/" + encodeURIComponent(r.place)}>{r.placeLabel}</a>{/if}</span></div>
        <div class="leading-6">{r.why}</div>
        {#if r.docs.length}<div class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-dim">{#each r.docs.slice(0, 6) as id}{@const d = docsById.get(id)}{#if d}<a class="hover:text-brand" href={d.url} target="_blank" rel="noopener" title={d.title}>{host(d.url) || d.source} · {day(d.published)}</a>{/if}{/each}</div>{/if}
      </div>
    </li>{/each}
  </ol>{/if}
  <p class="num mt-6 text-xs text-dim">{a.steps.length} looks in {Math.round(a.ms / 1000)} s{a.cached ? ", answered earlier today" : ""} · {a.model?.replace("openrouter:", "")} · <a class="underline" href="/about">how this works</a></p>
{/if}
