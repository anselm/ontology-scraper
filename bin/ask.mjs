#!/usr/bin/env node
// Put one question to the question box from the command line and print the answer with its steps and cost.
// Usage: bin/ask.mjs "who is building models of ecosystems?" [--fresh]
import "../lib/env.mjs"; import { ask } from "../lib/ask/index.mjs"; import { close } from "../lib/store.mjs";
const q = process.argv[2]; if (!q) { console.error('usage: bin/ask.mjs "<question>" [--fresh]'); process.exit(1); }
try { const r = await ask({ q, fresh: process.argv.includes("--fresh") }, (s) => console.error("  · " + s));
  console.log(`\n${r.text}\n`); for (const [i, x] of r.rows.entries()) console.log(`${String(i + 1).padStart(2)}. ${x.label} [${x.kind}]${x.entity ? "" : " (no entity)"} — ${x.why} (${x.docs.length} doc${x.docs.length === 1 ? "" : "s"})`);
  if (r.gaps) console.log(`\nLacking: ${r.gaps}`); console.log(`\n${r.steps.length} steps, ${(r.ms / 1000).toFixed(0)} s, $${r.usd}, ${r.model}${r.cached ? ", from the day's answers" : ""}`);
} catch (e) { console.error("failed:", e.message); process.exitCode = 1; } finally { await close(); }
