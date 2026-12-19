<script>
  // The keyed page for putting material in by hand: paste text, a list of links, a bookmarks file, an archive of one's own
  // posts. Not in the menu. The key stays in this browser. Links are fetched and read like any article; the prose is read as
  // it stands, in parts. What comes back is how many of each were new.
  let key = $state(""), title = $state(""), note = $state(""), text = $state(""), busy = $state(false), res = $state(null), err = $state("");
  try { key = localStorage.getItem("add-key") || ""; } catch {}
  const links = $derived((text.match(/https?:\/\/[^\s"'<>)\]]+/g) || []).length);
  async function file(e) { const f = e.target.files?.[0]; if (!f) return; text = await f.text(); if (!title) title = f.name; }
  async function send() {
    if (busy || !text.trim()) return; busy = true; res = null; err = ""; try { localStorage.setItem("add-key", key); } catch {}
    try { const r = await fetch("/api/add", { method: "POST", headers: { "content-type": "application/json", "x-add-key": key }, body: JSON.stringify({ text, title, note }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || "that did not work"); res = j; text = ""; } catch (e) { err = e.message; } finally { busy = false; }
  }
</script>
<h1 class="text-lg font-semibold">Add <span class="text-sm font-normal text-dim">text and links, by hand</span></h1>
<p class="mt-2 text-sm leading-6 text-dim">Paste anything: notes, a list of links, a bookmarks export, an archive of posts. Every link in it is fetched and read like an article. The prose is kept as it is and read in parts. Whatever is added becomes part of the public store, so add only what may be public.</p>
<form class="mt-4 flex flex-col gap-2 text-sm" onsubmit={(e) => { e.preventDefault(); send(); }}>
  <input class="rounded-[4px] bg-panel px-3 py-2 ring-1 ring-line" type="password" placeholder="key" autocomplete="off" bind:value={key} />
  <input class="rounded-[4px] bg-panel px-3 py-2 ring-1 ring-line" placeholder="what this is (a title, optional)" maxlength="100" bind:value={title} />
  <input class="rounded-[4px] bg-panel px-3 py-2 ring-1 ring-line" placeholder="where it came from (optional)" maxlength="200" bind:value={note} />
  <textarea class="h-72 rounded-[4px] bg-panel px-3 py-2 font-mono text-xs ring-1 ring-line" placeholder="paste here" bind:value={text}></textarea>
  <div class="flex flex-wrap items-center gap-3"><button class="rounded-[4px] bg-brand px-3 py-2 text-paper disabled:opacity-50" disabled={busy || !text.trim() || !key}>{busy ? "adding" : "add"}</button><label class="text-dim hover:text-brand">or choose a file <input class="hidden" type="file" accept=".txt,.csv,.html,.htm,.md,.json,text/*" onchange={file} /></label><span class="num text-xs text-dim">{text.length.toLocaleString()} characters · {links} links</span></div>
</form>
{#if err}<p class="mt-3 text-sm text-red-500">{err}</p>{/if}
{#if res}<p class="mt-3 text-sm">Added {res.parts} part{res.parts === 1 ? "" : "s"} of text and {res.links} link{res.links === 1 ? "" : "s"} to fetch{#if res.already || res.partsSeen}; {res.already + res.partsSeen} were already here{/if}. They are read over the next minutes to hours; watch the <a class="underline" href="/pipeline">pipeline</a>.</p>{/if}
