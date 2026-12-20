<script>
  import { route } from "./lib/router.svelte.js"; import { fire, wordsFor } from "./lib/api.js"; import { pending } from "./lib/pending.svelte.js";
  import Menu from "./lib/Menu.svelte";
  import Ask from "./pages/Ask.svelte"; import Add from "./pages/Add.svelte"; import Developers from "./pages/Developers.svelte"; import MapPage from "./pages/Map.svelte"; import Graph from "./pages/Graph.svelte"; import Entity from "./pages/Entity.svelte"; import Prototypes from "./pages/Prototypes.svelte"; import Prototype from "./pages/Prototype.svelte"; import Components from "./pages/Components.svelte"; import Sources from "./pages/Sources.svelte"; import Pipeline from "./pages/Pipeline.svelte"; import Doc from "./pages/Doc.svelte"; import Notes from "./pages/Notes.svelte"; import About from "./pages/About.svelte";
  let now = $state(Date.now()); setInterval(() => (now = Date.now()), 500); const waited = $derived(pending.n ? Math.floor((now - pending.since) / 1000) : 0);
  let v = $state(null); fetch("/version.json").then((r) => (r.ok ? r.json() : null)).then((j) => (v = j)).catch(() => {});
  $effect(() => { fire("hit", { page: route.path.replace(/\/e\/.*/, "/e/").replace(/\/doc\/.*/, "/doc/").replace(/\/prototypes\/.*/, "/prototypes/") }); });
  const page = $derived.by(() => { const p = route.path;
    if (p === "/") return { c: Ask }; if (p === "/map") return { c: MapPage, full: true }; if (p === "/graph") return { c: Graph, full: true };
    if (p.startsWith("/e/")) return { c: Entity, props: { id: decodeURIComponent(p.slice(3)) } };
    if (p === "/prototypes") return { c: Prototypes }; if (p.startsWith("/prototypes/")) return { c: Prototype, props: { id: decodeURIComponent(p.slice(12)) } };
    if (p === "/components") return { c: Components }; if (p === "/sources") return { c: Sources }; if (p === "/pipeline") return { c: Pipeline };
    if (p.startsWith("/doc/")) return { c: Doc, props: { id: decodeURIComponent(p.slice(5)) } };
    if (p === "/add") return { c: Add }; if (p === "/developers") return { c: Developers }; if (p === "/notes") return { c: Notes }; if (p === "/about") return { c: About }; return { c: Ask }; });
</script>
<div class="fixed top-3 left-4 z-30 flex items-baseline gap-2"><a href="/" class="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-brand no-underline"><img src="/mark.svg" alt="" width="18" height="18" class="-mt-px" />ontology.monster</a>{#if v}<span class="num text-[10px] text-dim" title={"built from " + v.sha + (v.at ? " at " + v.at : "")}>v{v.version}{#if v.at}{" · " + v.at.slice(0, 10)}{/if}</span>{/if}</div>
{#if pending.n}<div class="waiting fixed inset-x-0 top-0 z-40 h-0.5 bg-brand"></div>{#if waited >= 2 && !pending.names.includes("ask") && route.path !== "/map"}<div class="num fixed top-9 left-4 z-30 rounded-[3px] bg-panel/90 px-1.5 py-0.5 text-[11px] text-dim backdrop-blur">fetching {wordsFor(pending.names[0])} · {waited} s</div>{/if}{/if}
<Menu />
{#if page.full}
  <page.c {...(page.props || {})} />
{:else}
  <main class="mx-auto max-w-3xl px-4 pt-12 pb-24">{#key route.path}<page.c {...(page.props || {})} />{/key}</main>
{/if}
<style>
  .waiting { transform-origin: left; animation: waiting 1.4s ease-in-out infinite; }
  @keyframes waiting { 0% { transform: translateX(-100%) scaleX(0.4); } 100% { transform: translateX(100%) scaleX(0.4); } }
  @media (prefers-reduced-motion: reduce) { .waiting { animation: none; opacity: 0.6; } }
</style>
