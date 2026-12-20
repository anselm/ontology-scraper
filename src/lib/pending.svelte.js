// What the page is waiting for from the server, so a reader sees that something is happening and for how long:
// every request is counted in and out here, and App shows a thin moving line at once and the seconds after two.
//
// Both functions read and write this state from wherever a request is made, and requests are made inside effects
// (the map asks again when the dates move). Read plainly, the state became something the calling effect depended on,
// and since the same call writes it, the effect ran again, asked again, and never stopped: on 19 and 20 December 2026
// the map page sent its request five thousand times in fourteen seconds and the database was killed for memory each
// time someone opened it. `untrack` keeps this bookkeeping out of whatever effect happens to be calling.
import { untrack } from "svelte";
export const pending = $state({ n: 0, since: 0, names: [] });
export function began(name) { untrack(() => { if (!pending.n) pending.since = Date.now(); pending.n++; pending.names = [...pending.names, name]; }); }
export function ended(name) { untrack(() => { pending.n = Math.max(0, pending.n - 1); const i = pending.names.indexOf(name); if (i >= 0) pending.names = pending.names.filter((_, j) => j !== i); }); }
