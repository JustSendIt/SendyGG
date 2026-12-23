// Emotes as items on the chain (contracts/sendlings/EMOTES.md, module `emotes`; the owner, 2026-12-05: "making the
// emotes a 1155 that gets 6 slots on the sendling"): what a Send ID holds, a Sendling's six emote slots, the free
// starter set (its own move, relayed), and the Sendy emotes it earned in the game handed to the server, which gives
// them as items (meta/emotes.mjs, the operator's emotesGive). emote-picks.js is the game's one way to them.
import { G, act, quietly, view } from "../../game.js";
import { P } from "../../state.js";
import { RH, rhAct, rhApi } from "../../sendrh/rh.js";
import { ALL_EMOTES, SENDY_EMOTES } from "./emote-list.js";

/** The emotes module is on this world, for a signed-in Send ID. */
export const hasEmotes = () => Boolean(P.world?.modules?.emotes && G.diamond && RH.account > 0);
const typeOf = (name) => ALL_EMOTES.indexOf(name) + 1;
const nameOf = (t) => ALL_EMOTES[Number(t) - 1] ?? null;
const q = (fn, args = []) => quietly(() => view("EmotesViewFacet", fn, args))();

/** The emotes Send ID `account` holds a copy of, in the game's order. */
export async function heldEmotes(account = RH.account) {
  const held = [...(await q("emotesHeldBy", [BigInt(account)]))].flat();
  return ALL_EMOTES.filter((_, i) => Number(held[i] ?? 0) > 0);
}

/** Sendling `id`'s six emote slots as they count now: names, null for an empty one. */
export async function slotsOf(id) {
  return [...(await q("emotesOf", [BigInt(id)]))].flat().map((t) => (Number(t) ? nameOf(t) : null));
}

/** { starter, given: Set of names } for Send ID `account`. */
export async function accountOf(account = RH.account) {
  const r = await q("emotesAccountOf", [BigInt(account)]);
  const given = BigInt(r.given ?? r[1] ?? 0);
  return { starter: Boolean(r.starterClaimed ?? r[0]), given: new Set(ALL_EMOTES.filter((_, i) => (given >> BigInt(i + 1)) & 1n)) };
}

/** The starter set, once (free, its own move: relayed, without a toast). */
export const claimStarter = () => rhAct("EmotesFacet", "emotesClaimStarter", [], { label: "😀 Your starter emotes" });

/** The Sendy emotes this player unlocked in the game that the chain hasn't given yet, handed to the server. */
export async function giveEarned(given = new Set()) {
  const mine = new Set(P.meta?.cosmetics?.emotes ?? []);
  const todo = SENDY_EMOTES.filter((e) => mine.has(e) && !given.has(e) && e !== "grin"); // (Grin is in the starter set)
  if (!todo.length) return { given: [] };
  return rhApi("meta/emotes/give", { emotes: todo });
}

/** Puts emotes `names` (up to six, in order) on Sendling `id`: its holder's own move, relayed. */
export const setSlots = (id, names) => {
  const six = Array.from({ length: 6 }, (_, i) => (names[i] ? typeOf(names[i]) : 0));
  return act("😀 Emotes on your Sendling", () => rhAct("EmotesFacet", "emotesSet", [BigInt(id), six]), { sound: "success" });
};
