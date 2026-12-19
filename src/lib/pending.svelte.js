// What the page is waiting for from the server, so a reader sees that something is happening and for how long:
// every request is counted in and out here, and App shows a thin moving line at once and the seconds after two.
export const pending = $state({ n: 0, since: 0, names: [] });
export function began(name) { if (!pending.n) pending.since = Date.now(); pending.n++; pending.names = [...pending.names, name]; }
export function ended(name) { pending.n = Math.max(0, pending.n - 1); const i = pending.names.indexOf(name); if (i >= 0) pending.names = pending.names.filter((_, j) => j !== i); }
