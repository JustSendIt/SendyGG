// The ten powers a Send Block pops out (UNIVERSE.md §4 "Send Blocks"): what each is called, the little character that
// carries it (cube-critters.js) and what it does to how you move. Pure data, shared by the page and the tests.
//
// A power is a bit of fun and nothing more: it never touches XP, Send Power, presents or anything a player owns, and it
// rests while you ride, play a match, climb the Spire, swim or fight (cubes.js). `body` is what player.js reads:
//   feather  × the pull of gravity     glide  m/s a fall is held to     spring  a landing throws you back up
// `size` is how tall you're drawn (your colliders stay your own, so doors and seats fit as ever).

export const POWER_S = 300; // s a power lasts
export const POWERS = [
  { id: "moon", name: "Moon Hops", who: "Floofmoon", icon: "🌙", line: "Huge, floaty jumps", body: { feather: 0.36 } },
  { id: "pocket", name: "Pocket Size", who: "Peewee", icon: "🤏", line: "You're half as tall", size: 0.5 },
  { id: "big", name: "Big Energy", who: "Big Bean", icon: "💪", line: "You're a giant, and the ground knows it", size: 1.7 },
  { id: "bubble", name: "Bubble Float", who: "Blubble", icon: "🫧", line: "Drift down gently from anywhere", body: { glide: 3.2 } },
  { id: "bloom", name: "Bloom Steps", who: "Sprig", icon: "🌼", line: "Flowers pop up where you walk" },
  { id: "disco", name: "Disco Fever", who: "Glitterball", icon: "🪩", line: "Your own dance floor, everywhere" },
  { id: "boing", name: "Boing Heels", who: "Sproing", icon: "🌀", line: "Every landing bounces: hold jump to go higher", body: { spring: 1 } },
  { id: "parade", name: "Tiny Parade", who: "Drumlet", icon: "🥁", line: "A marching band follows you around" },
  { id: "cloud", name: "Party Cloud", who: "Puffle", icon: "🎉", line: "A cloud over your head, raining confetti" },
  { id: "hiccup", name: "Rocket Hiccups", who: "Fizzpop", icon: "🥤", line: "Hic! You never know when the next one comes" },
];
export const NO_BODY = Object.freeze({ feather: 1, glide: 0, spring: 0 });
/** What player.js should do for power i (none: the plain body). */
export const bodyOf = (i) => (POWERS[i]?.body ? { ...NO_BODY, ...POWERS[i].body } : NO_BODY);

/** The next power out of a block: any but the last one you had (`roll` is () => 0..1). */
export function pickPower(roll = Math.random, last = -1) {
  const n = POWERS.length, i = Math.min(n - 1, Math.floor(roll() * (last >= 0 ? n - 1 : n)));
  return last >= 0 && i >= last ? i + 1 : i;
}

// --- what other screens are told (the world's `quirk` message, meta/quirks.mjs: k is 0–1023) --------------------------
const OVER = 99, HAS = 100, STEP = 5, SPAN = 64;
export const CUBE_KIND = "cube";
/** A block's id ("block.forge.1") as the message names it ("cube.forge.1"). */
export const cubeKey = (blockId) => String(blockId).replace(/^block\./, `${CUBE_KIND}.`);
export const sayPop = (i) => i;
export const sayOver = () => OVER;
/** You have power i with `left` seconds to go. */
export const sayHas = (i, left) => HAS + i * SPAN + Math.max(1, Math.min(SPAN - 1, Math.ceil(left / STEP)));
/** What a message says: { kind: "pop", i } | { kind: "over" } | { kind: "has", i, left } | null. */
export function hear(k) {
  if (!Number.isInteger(k) || k < 0) return null;
  if (k < POWERS.length) return { kind: "pop", i: k };
  if (k === OVER) return { kind: "over" };
  const i = Math.floor((k - HAS) / SPAN), n = (k - HAS) % SPAN;
  return k >= HAS && i < POWERS.length && n > 0 ? { kind: "has", i, left: Math.min(POWER_S, n * STEP) } : null;
}
/** "4:07". */
export const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
