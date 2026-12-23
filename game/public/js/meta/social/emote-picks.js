// Which emotes are live in the game (the owner, 2026-12-05: "allow users to easily pick which emotes to have live in game
// and show the user's full list of emotes to choose from on the launch pad page"): every emote you have (emote-list.js:
// the six world emotes, and the Sendy emotes you've unlocked), up to six of them live, in order, on keys 1–6 and the 😀
// wheel (emotes.js). Picked on the launch pad (sendlings/launch.js, beside the wardrobe).
//
// Emotes are items now (the owner, 2026-12-05: "making the emotes a 1155 that gets 6 slots on the sendling for users to
// put on emotes like they put on wearables"; emote-chain.js): for a Send ID playing as a Sendling, what it has is what it
// holds on the chain and the live six are the six on that Sendling (one with none on yet plays the first six it has, so
// the wheel is never empty); a guest, or a world without the module, keeps them with the game (P.liveEmotes).
import { P, save } from "../../state.js";
import { ALL_EMOTES, EMOTE, EMOTES, LIVE_MAX, SENDY_EMOTES } from "./emote-list.js";

const CHANGED = "sendy:emotes";
// the chain's: what the Send ID holds, and the six on the Sendling it plays as (null: not read, or no module)
const C = { held: null, sendling: null, slots: null };
const chain = () => import("./emote-chain.js");
const tell = () => dispatchEvent(new CustomEvent(CHANGED));
const offChain = () => [...EMOTES, ...SENDY_EMOTES.filter((e) => new Set(P.meta?.cosmetics?.emotes ?? []).has(e))];

/** Every emote you have, in the game's order: on the chain what your Send ID holds (and, until it's given, what you
 *  unlocked here); else the six world emotes, then the Sendy emotes unlocked (P.meta.cosmetics.emotes). */
export function ownedEmotes() {
  if (!C.held) return offChain();
  const have = new Set([...C.held, ...offChain()]);
  return ALL_EMOTES.filter((e) => have.has(e));
}

/** The live ones, in order (keys 1–6): the six on the Sendling you play as (none on: the first six you have); else what
 *  you picked that you still have, else the six world emotes. */
export function liveEmotes() {
  if (C.held && C.sendling) {
    const on = (C.slots ?? []).filter(Boolean);
    return on.length ? on.slice(0, LIVE_MAX) : ownedEmotes().slice(0, LIVE_MAX);
  }
  const own = new Set(ownedEmotes());
  const picked = Array.isArray(P.liveEmotes) ? P.liveEmotes : EMOTES;
  return [...new Set(picked.filter((e) => EMOTE[e] && own.has(e)))].slice(0, LIVE_MAX);
}

/** Sets the live list (what you have of it, up to six) and tells the wheel: on the chain, the Sendling's own slots (only
 *  what the Send ID holds goes on); else saved with the game. */
export function setLive(list) {
  const own = new Set(C.held && C.sendling ? C.held : ownedEmotes());
  const next = [...new Set(list.filter((e) => EMOTE[e] && own.has(e)))].slice(0, LIVE_MAX);
  if (C.held && C.sendling) {
    C.slots = next;
    tell();
    writeSlots(C.sendling, next);
    return next;
  }
  P.liveEmotes = next;
  save();
  tell();
  return P.liveEmotes;
}

// The Sendling's slots go to the chain one move at a time, the latest list winning: two quick taps sent at once could
// land out of order and leave the chain a tap behind the screen. A refused or failed move reads the slots back.
let pending = null, writing = null;
function writeSlots(id, list) {
  pending = { id, list };
  writing ??= flush();
}
async function flush() {
  try {
    const m = await chain();
    while (pending) {
      const w = pending;
      pending = null;
      try {
        await m.setSlots(w.id, w.list);
      } catch {
        if (!pending && C.sendling === w.id) (C.slots = await m.slotsOf(w.id).catch(() => C.slots)), tell();
      }
    }
  } finally {
    writing = null;
  }
}

/** Live ↔ not: on at the end of the list (if there's room), off out of it. Returns { live, full }. */
export function toggleLive(name) {
  const live = liveEmotes();
  if (live.includes(name)) {
    if (live.length <= 1) return { live, full: false, last: true }; // (one stays: the wheel is never empty)
    return { live: setLive(live.filter((e) => e !== name)), full: false };
  }
  if (live.length >= LIVE_MAX) return { live, full: true };
  return { live: setLive([...live, name]), full: false };
}

/** The Sendling whose own six slots are the live six (on the chain), else null; and whether an emote can go on it. */
export const liveOnSendling = () => (C.held && C.sendling ? C.sendling : null);
export const canPutOn = (name) => !C.held || !C.sendling || C.held.includes(name);

/** Calls fn whenever the live list changes; returns the way to stop. */
export function onLiveChange(fn) {
  addEventListener(CHANGED, fn);
  return () => removeEventListener(CHANGED, fn);
}

let syncing = null;
/**
 * Brings the chain's emotes in for the Send ID playing as Sendling `active` (0n or null: none): its free starter set
 * if it hasn't had it, the Sendy emotes it unlocked handed to the server to give, then what it holds and that
 * Sendling's six. Without the module (or signed out) the game's own list stays. sendlings/index.js calls it as it reads
 * the Sendling you play as.
 */
export function syncEmotes(active = null) {
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const m = await chain();
      if (!m.hasEmotes()) {
        if (C.held) Object.assign(C, { held: null, sendling: null, slots: null }), tell();
        return;
      }
      const acc = await m.accountOf();
      if (!acc.starter) await m.claimStarter().catch(() => {});
      await m.giveEarned(acc.given).catch(() => {});
      const id = active ? BigInt(active) : null;
      const [held, slots] = await Promise.all([m.heldEmotes(), id ? m.slotsOf(id) : null]);
      Object.assign(C, { held, sendling: id, slots });
      tell();
    } catch (e) {
      console.warn("emotes: couldn't read them from the chain", e?.message ?? e);
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}
