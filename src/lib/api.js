// Client–server: one socket.io connection; every request is {name, payload} with an ack.
import { io } from "socket.io-client"; import { began, ended } from "./pending.svelte.js";
export const socket = io({ transports: ["websocket", "polling"] });
const QUIET = new Set(["hit"]), WORDS = { located: "the things on the map", extents: "the regions", lines: "relations", graph: "the graph", prototypes: "the kinds", prototype: "the kind", components: "the parts", sources: "the sources", pipeline: "the pipeline figures", stats: "the counts", entity: "the thing", analysis: "the document", bounds: "the dates", search: "the search", recent: "recent things", asked: "earlier questions", ask: "an answer" };
export const wordsFor = (name) => WORDS[name] || name;
export function rpc(name, payload = {}, ms = 30000) { const quiet = QUIET.has(name); if (!quiet) began(name); return new Promise((resolve, reject) => socket.timeout(ms).emit("rpc", { name, payload }, (err, res) => { if (!quiet) ended(name); if (err) return reject(new Error("no reply from server")); res?.ok ? resolve(res.data) : reject(new Error(res?.error || "request failed")); })); }
export const fire = (name, payload = {}) => rpc(name, payload).catch(() => {});
export const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
export const ago = (iso) => { if (!iso) return ""; const h = Math.round((Date.now() - new Date(iso)) / 36e5); return h < 1 ? "now" : h < 48 ? h + "h" : Math.round(h / 24) + "d"; };
export const TOP = { agent: "agent", place: "place", thing: "thing", event: "event", work: "work" };
// one colour per top kind; the brand colour is for selection and chrome, not data
export const COLORS = { agent: "#d2691e", place: "#3a7bd5", thing: "#7b61ff", event: "#c0392b", work: "#6c8e3a" };
export const color = (top) => COLORS[top] || "#7c92a8";
