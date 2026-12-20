<script>
  // The API's documentation, as written by bin/api-docs.mjs from the contract (lib/api/index.mjs) into docs/api.md.
  // The same file is read on GitHub; nothing about the API is written here by hand.
  import { marked } from "marked"; import src from "../../docs/api.md?raw";
  const html = marked.parse(src.replace(/^<!--[\s\S]*?-->\s*/, ""));
</script>
<article class="prose-doc">{@html html}</article>
<style>
  .prose-doc :global(h1) { font-size: 1.25rem; font-weight: 600; margin: 0 0 0.75rem; }
  .prose-doc :global(h2) { font-size: 1.05rem; font-weight: 600; margin: 2rem 0 0.5rem; }
  .prose-doc :global(h3) { font-size: 0.95rem; font-weight: 600; margin: 1.5rem 0 0.35rem; }
  .prose-doc :global(p), .prose-doc :global(li) { font-size: 0.9rem; line-height: 1.6; margin: 0.5rem 0; }
  .prose-doc :global(ul), .prose-doc :global(ol) { padding-left: 1.25rem; list-style: revert; }
  .prose-doc :global(a) { text-decoration: underline; }
  .prose-doc :global(code) { font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.8rem; background: color-mix(in srgb, currentColor 8%, transparent); padding: 0.05rem 0.25rem; border-radius: 3px; overflow-wrap: anywhere; }
  .prose-doc :global(pre) { overflow-x: auto; padding: 0.75rem; border-radius: 4px; background: color-mix(in srgb, currentColor 6%, transparent); margin: 0.75rem 0; }
  .prose-doc :global(pre code) { background: none; padding: 0; overflow-wrap: normal; }
  .prose-doc :global(table) { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.82rem; margin: 0.75rem 0; }
  .prose-doc :global(th), .prose-doc :global(td) { text-align: left; vertical-align: top; padding: 0.3rem 0.75rem 0.3rem 0; border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
</style>
