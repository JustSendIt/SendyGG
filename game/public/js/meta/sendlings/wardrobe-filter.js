// Finding a piece in the wardrobe (the owner, 2026-12-06: "setup a way to search your inventory by categories of slots
// or other relevant categories that makes it easy for users to find the wearables they are looking for. Have a simple
// search box that lets you search them by name as well. Also filter them by skill as well."): the search, the filters
// and the sorts, pure, so the view (wardrobe-view.js) and meta/test/wardrobe-filter.test.mjs share them.
//
// An item: { name, slots (wardrobe slot numbers, or "emotes"), rarity, element, source, sets (outfit set ids), skill
// (stats.js SKILLS index, or null), boost, worn, order (newer is higher) }. Filters combine across kinds and match any
// value within one: { q, slot, rarity, element, source, skill (lists), worn ("on" | "off" | null), set (an id or null),
// sort }.

import { NEW_YEAR } from "../../engine/holidays.js";

export const TIERS = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
/** Where a piece comes from (tools/wardrobe-facets.mjs sourceOf; a Season Hall item is "season" too); `from`: when its
 *  pieces first come out (no chip for it before: wardrobe-view.js). */
export const SOURCES = [
  { id: "shop", label: "Fitting Room", icon: "🛍️" },
  { id: "season", label: "Season Hall", icon: "🏛️" },
  { id: "newyear", label: "New Year", icon: "🎆", from: NEW_YEAR },
  { id: "sendmas", label: "Sendmas", icon: "🎄" },
  { id: "sunken", label: "Sunken Treasure", icon: "🏴‍☠️" },
  { id: "find", label: "Map finds", icon: "🧭" },
  { id: "gift", label: "Gifts", icon: "🎁" },
  { id: "element", label: "Element sets", icon: "🌀" },
  { id: "workshop", label: "Workshop & draws", icon: "🛠️" },
];
export const SORTS = [
  { id: "new", label: "Newest" },
  { id: "rarity", label: "Rarity" },
  { id: "name", label: "Name" },
  { id: "boost", label: "Skill boost" },
];
const LISTS = ["slot", "rarity", "element", "source", "skill"];
export const EMPTY = Object.freeze({ q: "", slot: [], rarity: [], element: [], source: [], skill: [], worn: null, set: null, sort: "new" });

/** Lower case, accents off ("Éclair" → "eclair"). */
export const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Whether `name` matches the search: every word typed starts a word of the name ("frost" finds Frost Sash; "fr sa" it
 *  too; "ice" finds Ice Crown, never Nice Hat). An empty search matches everything. */
export function nameMatches(name, q, nameWords = words(name)) {
  return words(q).every((t) => nameWords.some((w) => w.startsWith(t)));
}

/** Filters as kept (localStorage) or half-made, made whole: unknown kinds and values off. */
export function cleanFilters(f) {
  const out = { ...EMPTY };
  if (!f || typeof f !== "object") return out;
  for (const k of LISTS) if (Array.isArray(f[k])) out[k] = [...new Set(f[k].filter((v) => typeof v === "string" || Number.isInteger(v)))];
  if (f.worn === "on" || f.worn === "off") out.worn = f.worn;
  if (Number.isInteger(f.set)) out.set = f.set;
  if (SORTS.some((s) => s.id === f.sort)) out.sort = f.sort;
  if (typeof f.q === "string") out.q = f.q.slice(0, 60);
  return out;
}

/** An item with its name's words worked out once (the search runs on every key). */
export const prepare = (item) => ({ ...item, words: words(item.name), sets: item.sets ?? [], slots: item.slots ?? [] });

/** Whether `item` passes the filters, leaving out the kind `skip` (a chip's count: "what would this one add"). */
export function matches(item, f, skip = null) {
  if (skip !== "q" && f.q && !nameMatches(item.name, f.q, item.words)) return false;
  if (skip !== "slot" && f.slot.length && !item.slots.some((s) => f.slot.includes(s))) return false;
  if (skip !== "rarity" && f.rarity.length && !f.rarity.includes(item.rarity)) return false;
  if (skip !== "element" && f.element.length && !f.element.includes(item.element)) return false;
  if (skip !== "source" && f.source.length && !f.source.includes(item.source)) return false;
  if (skip !== "skill" && f.skill.length && !f.skill.includes(item.skill)) return false;
  if (skip !== "worn" && f.worn && (f.worn === "on") !== Boolean(item.worn)) return false;
  if (skip !== "set" && f.set != null && !item.sets.includes(f.set)) return false;
  return true;
}

/** How many items a chip would show: the other filters on, this kind set to `value` alone. */
export function countFor(items, f, kind, value) {
  const g = { ...f, [kind]: LISTS.includes(kind) ? [value] : value };
  return items.reduce((c, it) => c + (matches(it, g, null) ? 1 : 0), 0);
}

const tierOf = (r) => TIERS.indexOf(r);
/** Sorted (a new list): newest, rarity (rarest first), name, or skill boost (biggest first); ties by name. */
export function sortItems(items, by = "new") {
  const name = (a, b) => a.name.localeCompare(b.name);
  const cmp = {
    new: (a, b) => (b.order ?? 0) - (a.order ?? 0) || name(a, b),
    rarity: (a, b) => tierOf(b.rarity) - tierOf(a.rarity) || name(a, b),
    name,
    boost: (a, b) => (b.boost ?? 0) - (a.boost ?? 0) || name(a, b),
  }[by] ?? name;
  return [...items].sort(cmp);
}

/** The filters that are on, one entry each, to show as chips that take themselves off: [{ kind, value }]. */
export function activeOf(f) {
  const out = [];
  for (const k of LISTS) for (const v of f[k]) out.push({ kind: k, value: v });
  if (f.worn) out.push({ kind: "worn", value: f.worn });
  if (f.set != null) out.push({ kind: "set", value: f.set });
  return out;
}

/** `f` with one value of a kind turned on or off (a list kind toggles in its list; worn and set toggle on their own). */
export function toggle(f, kind, value) {
  if (LISTS.includes(kind)) return { ...f, [kind]: f[kind].includes(value) ? f[kind].filter((v) => v !== value) : [...f[kind], value] };
  return { ...f, [kind]: f[kind] === value ? null : value };
}

/** Every filter off (the sort and nothing else kept). */
export const cleared = (f) => ({ ...EMPTY, sort: f.sort });
