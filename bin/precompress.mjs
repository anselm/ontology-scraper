#!/usr/bin/env node
// After the build: write a .br and a .gz beside every script, stylesheet and other text file in dist/, which the server
// (@fastify/static with preCompressed) then sends in place of the plain file. Without this the map library alone was
// 1.07 MB on the wire and a phone waited ten seconds for it (measured 20 December 2026).
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs"; import { join } from "node:path"; import { brotliCompressSync, gzipSync, constants } from "node:zlib"; import { ROOT } from "../lib/env.mjs";
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
let n = 0, before = 0, after = 0;
for (const f of walk(join(ROOT, "dist"))) { if (!/\.(js|mjs|css|html|svg|json|txt|geojson)$/.test(f)) continue; const raw = readFileSync(f); if (raw.length < 1024) continue;
  const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }); writeFileSync(f + ".br", br); writeFileSync(f + ".gz", gzipSync(raw, { level: 9 })); n++; before += raw.length; after += br.length; }
console.log(`precompressed ${n} files: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB as brotli`);
