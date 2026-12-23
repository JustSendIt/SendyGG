// Community worlds, edited together (game/KIT.md "Community worlds"): a change is a list of small edits, each to one
// thing (a piece, a character, an island, a quest step, a bridge, the theme, the quest's words, the spawn, the name),
// so members editing different things never overwrite each other; the server applies them in order through the same
// normalise(), keeps each one (who, when, before, after) and can put any of them back. Pure: the server, the editor
// and the tests use the same code.
//
//   diffDocs(prev, next)        → [{ kind, ref, value }]   value null: removed
//   applyEdit(doc, edit)        → { doc, before, after }    doc normalised
//   lockOf(doc, edit)           → ["i:<island>", "theme", "quest"] the locks that cover it
import { normalise } from "./format.js";

/** The kinds of edit, and where each one's thing lives in the document. */
export const EDIT_KINDS = ["object", "npc", "island", "step", "order", "bridge", "theme", "loop", "spawn", "meta"];
const LISTS = { object: "objects", npc: "npcs", island: "islands" };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const pair = (a, b) => [a, b].sort().join(":");

/** One thing's value in a document (what an edit's before and after are). */
export function valueOf(doc, kind, ref) {
  if (LISTS[kind]) return doc[LISTS[kind]].find((x) => x.id === ref) ?? null;
  if (kind === "step") return doc.loop.steps.find((x) => x.id === ref) ?? null;
  if (kind === "order") return doc.loop.steps.map((s) => s.id);
  if (kind === "bridge") return doc.bridges.some(([a, b]) => pair(a, b) === ref) || null;
  if (kind === "theme") return doc.theme;
  if (kind === "loop") return { title: doc.loop.title, intro: doc.loop.intro, done: doc.loop.done };
  if (kind === "spawn") return doc.spawn;
  if (kind === "meta") return { name: doc.name, about: doc.about };
  return null;
}

/** The edits that take `prev` to `next` (both normalised). */
export function diffDocs(prev, next) {
  const out = [];
  for (const kind of ["island", "object", "npc"]) {
    const a = new Map(prev[LISTS[kind]].map((x) => [x.id, x])), b = new Map(next[LISTS[kind]].map((x) => [x.id, x]));
    for (const [id, v] of b) if (!same(a.get(id), v)) out.push({ kind, ref: id, value: v });
    for (const id of a.keys()) if (!b.has(id)) out.push({ kind, ref: id, value: null });
  }
  const sa = new Map(prev.loop.steps.map((x) => [x.id, x])), sb = new Map(next.loop.steps.map((x) => [x.id, x]));
  for (const [id, v] of sb) if (!same(sa.get(id), v)) out.push({ kind: "step", ref: id, value: v });
  for (const id of sa.keys()) if (!sb.has(id)) out.push({ kind: "step", ref: id, value: null });
  const order = next.loop.steps.map((s) => s.id);
  if (!same(prev.loop.steps.map((s) => s.id).filter((id) => sb.has(id)), order.filter((id) => sa.has(id)))) out.push({ kind: "order", ref: "steps", value: order });
  const ba = new Set(prev.bridges.map(([a, b]) => pair(a, b))), bb = new Set(next.bridges.map(([a, b]) => pair(a, b)));
  for (const k of bb) if (!ba.has(k)) out.push({ kind: "bridge", ref: k, value: true });
  for (const k of ba) if (!bb.has(k)) out.push({ kind: "bridge", ref: k, value: null });
  for (const kind of ["theme", "loop", "spawn", "meta"]) if (!same(valueOf(prev, kind), valueOf(next, kind))) out.push({ kind, ref: kind, value: valueOf(next, kind) });
  return out;
}

/** The document with one edit applied (through normalise: an edit can't make a world the sanitiser wouldn't). */
export function applyEdit(doc, e) {
  const next = JSON.parse(JSON.stringify(doc));
  const before = valueOf(doc, e.kind, e.ref);
  const v = e.value;
  if (LISTS[e.kind] || e.kind === "step") {
    const list = e.kind === "step" ? next.loop.steps : next[LISTS[e.kind]];
    const i = list.findIndex((x) => x.id === e.ref);
    if (v == null) i >= 0 && list.splice(i, 1);
    else if (typeof v === "object") i >= 0 ? (list[i] = { ...v, id: e.ref }) : list.push({ ...v, id: e.ref });
  } else if (e.kind === "order" && Array.isArray(v)) {
    const at = new Map(v.map((id, k) => [id, k]));
    next.loop.steps.sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
  } else if (e.kind === "bridge") {
    const [a, b] = String(e.ref).split(":");
    next.bridges = next.bridges.filter(([x, y]) => pair(x, y) !== e.ref);
    if (v) next.bridges.push([a, b]);
  } else if (e.kind === "theme" && v && typeof v === "object") next.theme = v;
  else if (e.kind === "loop" && v && typeof v === "object") Object.assign(next.loop, { title: v.title, intro: v.intro, done: v.done });
  else if (e.kind === "spawn" && v && typeof v === "object") next.spawn = v;
  else if (e.kind === "meta" && v && typeof v === "object") Object.assign(next, { name: v.name, about: v.about });
  const { doc: out, problems } = normalise(next);
  return { doc: { ...out, ...(doc.slug ? { slug: doc.slug } : {}) }, before, after: valueOf(out, e.kind, e.ref), problems };
}

/** The island a spot stands on (its disc, a little past the shore), or null. */
const islandAt = (doc, x, z) => doc.islands.find((i) => Math.hypot(x - i.x, z - i.z) <= i.r + 4)?.id ?? null;
/** The locks that cover an edit: its island's (where a piece or character stood and where it goes), the theme's, the quest's. */
export function lockOf(doc, e) {
  const out = new Set();
  if (e.kind === "island") {
    out.add(`i:${e.ref}`);
    // where it was and where it goes: every island its disc covers (moved over a locked one, it would take its pieces)
    for (const v of [valueOf(doc, "island", e.ref), e.value]) if (v && typeof v === "object") for (const i of doc.islands) if (i.id !== e.ref && Math.hypot(Number(v.x) - i.x, Number(v.z) - i.z) < Number(v.r) + i.r + 4) out.add(`i:${i.id}`);
  }
  if (e.kind === "object" || e.kind === "npc") {
    for (const v of [valueOf(doc, e.kind, e.ref), e.value]) if (v && typeof v === "object") out.add(`i:${islandAt(doc, Number(v.x), Number(v.z))}`);
  }
  if (e.kind === "bridge") for (const id of String(e.ref).split(":")) out.add(`i:${id}`);
  if (e.kind === "step" || e.kind === "order" || e.kind === "loop") out.add("quest");
  if (e.kind === "theme" || e.kind === "spawn" || e.kind === "meta") out.add("theme");
  out.delete("i:null");
  return [...out];
}
