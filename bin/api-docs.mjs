#!/usr/bin/env node
// Write docs/api.md from the contract in lib/api/index.mjs. Run by `npm run build`, so the page on the site (/developers,
// which shows this file) and the copy in the repository always say what the service does. Never edit docs/api.md by hand.
process.env.CANONICAL_HOST ||= "ontology.monster"; delete process.env.API_PER_MINUTE; delete process.env.API_ASK_PER_MINUTE;
const { writeFileSync, mkdirSync } = await import("node:fs"); const { join } = await import("node:path"); const { ROOT } = await import("../lib/env.mjs"); const { markdown } = await import("../lib/api/index.mjs");
mkdirSync(join(ROOT, "docs"), { recursive: true }); writeFileSync(join(ROOT, "docs", "api.md"), "<!-- Written by bin/api-docs.mjs from lib/api/index.mjs. Do not edit: change the contract and run `npm run build`. -->\n\n" + markdown());
console.log("wrote docs/api.md"); process.exit(0);
