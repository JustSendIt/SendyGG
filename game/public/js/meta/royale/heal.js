// Send Royale's quick healing, the choices (pure; the page and the tests share it): what the heal key (Z, ❤️, the D-pad's
// left) and the shield key (X, 🛡, the D-pad's right) use, when a thing can be used at all, and the words when it can't.
// One press goes on until you're full (nextFor; game.js healStep): two Shield Cells, then the Big Shield.
import { ITEMS } from "./arsenal.js";

/** The gear's own keys, after the five weapon slots. */
export const ITEM_KEYS = { bandage: "6", medkit: "7", shieldcell: "8", shieldjar: "9", crystalbrew: "0" };
const FOR = { hp: ["bandage", "medkit", "crystalbrew"], sh: ["shieldcell", "shieldjar", "crystalbrew"] };

/** Would using it do anything for me ({ hp, sh, items }) now? (The server's own rule: royale-match.mjs use().) */
export function usable(id, me) {
  const I = ITEMS[id];
  if (!I || !((me.items?.[id] ?? 0) > 0)) return false;
  return I.kind === "heal" ? me.hp < I.cap : I.kind === "shield" ? me.sh < I.cap : I.kind === "both" ? me.hp < 100 || me.sh < 100 : false;
}
/** The best thing I have for my health ("hp") or my shield ("sh"), or null: badly hurt, the big one; else the small. */
export function bestFor(kind, me) {
  if ((kind === "hp" ? me.hp : me.sh) >= 100) return null; // (full: a brew isn't spent on the other bar)
  const order = kind === "hp" ? (me.hp < 50 ? ["medkit", "crystalbrew", "bandage"] : ["bandage", "crystalbrew", "medkit"]) : me.sh < 50 ? ["shieldcell", "shieldjar", "crystalbrew"] : ["shieldjar", "crystalbrew", "shieldcell"];
  return order.find((id) => usable(id, me)) ?? null;
}
/** One done, the press goes on: more of the same while it helps, then (`kind`: Z or X, not a thing's own key) the next
 *  best up to full, but never a Crystal Brew by itself: that's worth its own press. */
export function nextFor(kind, id, me) {
  if (usable(id, me) && id !== "crystalbrew") return id;
  return kind ? bestFor(kind, { ...me, items: { ...me.items, crystalbrew: 0 } }) : null;
}
/** Why a press did nothing: `what` is "hp", "sh" or a thing's id. */
export function whyNot(what, me) {
  const n = (id) => me.items?.[id] ?? 0, kind = FOR[what] ? what : ITEMS[what]?.kind === "shield" ? "sh" : "hp";
  if (!FOR[what] && !n(what)) return `No ${ITEMS[what]?.name ?? "such thing"} yet`;
  if ((kind === "hp" ? me.hp : me.sh) >= 100) return kind === "hp" ? "Your health is full" : "Your shield is full";
  if (kind === "hp" && n("bandage") && me.hp >= ITEMS.bandage.cap) return `Bandages heal up to ${ITEMS.bandage.cap}`;
  if (kind === "sh" && n("shieldcell") && me.sh >= ITEMS.shieldcell.cap) return `Shield Cells fill up to ${ITEMS.shieldcell.cap}`;
  return kind === "hp" ? "Nothing to heal with yet" : "No shields yet";
}
/** What a key shows: { id (what it would use, or the first you have), n (how many you have for it), ready, want (use it now) }. */
export function quick(kind, me) {
  const best = bestFor(kind, me), id = best ?? FOR[kind].find((k) => (me.items?.[k] ?? 0) > 0) ?? null;
  return { id, n: FOR[kind].reduce((n, k) => n + (me.items?.[k] ?? 0), 0), ready: Boolean(best), want: Boolean(best) && (kind === "hp" ? me.hp < 60 : me.sh < 50) };
}
