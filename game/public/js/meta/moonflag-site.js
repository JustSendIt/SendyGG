// Flags on the Send Moon (UNIVERSE.md §4 "The Holo Moon"): where one may stand and what it says, shared by the server
// (game/meta/moonflags.mjs, which plants it where it last saw you) and the 3D client (moonflags.js, which draws it).
// Pure maths, no three.js, no DOM.
//
// A flag stands on the moon's walkable top (the cap within `walk` of its radius, sky.json moon.walk), in the moon's own
// frame (moonorbit.js toMoon), so it rides round the orbit with the moon. One flag per Send ID: planting again moves it.
// It carries the name (@handle, or Send ID #n), the Send ID and the day its Send ID first set foot on (or in) the moon.

export const FLAG = {
  /** How far over the top's surface your feet may be to plant (a hop counts). */
  stand: 2.5,
  /** How far under it (the ground's own step). */
  sink: 0.8,
  /** No two flags closer than this (m, across the moon's top). */
  gap: 2.5,
  /** Within this of the moon's shell (or in the club) counts as a visit. */
  touch: 4,
  /** Plants a Send ID may make in a minute (moving its one flag). */
  perMinute: 6,
  /** The most flags a list carries (the newest): all drawn, instanced (a few draw calls however many). */
  max: 2000,
  /** The pole and the cloth (m): the pole's height, the cloth's width and drop, hung from a top rod (no air to fly it). */
  pole: 2.6,
  w: 1.5,
  h: 0.95,
};

/** The top's height in the moon's frame at local (x, z), or -Infinity off the walkable cap. */
export function topY(moon, x, z) {
  const R = moon.r, d2 = x * x + z * z;
  return d2 < (R * moon.walk) ** 2 ? Math.sqrt(R * R - d2) : -Infinity;
}

/** Feet at moon-local l ({ x, y, z }) stand on the moon's walkable top, where a flag may go. */
export function onTop(moon, l) {
  const y = topY(moon, l.x, l.z);
  return y > -Infinity && l.y - y <= FLAG.stand && y - l.y <= FLAG.sink;
}

/** The day a visit was, as a flag says it: "8 Dec 2026" (UTC, the same on every screen). */
export function flagDay(ms) {
  const d = new Date(Number(ms) || 0);
  return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The flag's lines: the name, the Send ID (when the name isn't already it), the first visit. */
export function flagLines(f) {
  const id = `Send ID #${f.id}`;
  const name = String(f.name || id).slice(0, 24);
  return { name, id: name === id ? "" : id, first: `First on the moon ${flagDay(f.first)}` };
}
