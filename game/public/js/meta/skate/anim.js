// What other players see you doing on a ride in Sendy Skate: one animation code per ride and pose, sent with each move
// (the world socket's ANIMS 107–143 in game/meta/world.mjs, and the skate server's `a`). Which ride it is comes with it, so
// a BMX is drawn as a BMX and a scooter as a scooter (skate/others.js draws them; entities.js reads them). Pure.

const POSES = ["ride", "air", "grind", "manual", "bail", "flip", "grab", "bars", "back", "front", "nitro", "nohands", "cancan"];
const run = (at) => Object.fromEntries(POSES.map((p, i) => [p, at + i]));
/** ride → pose → code. flip: a flip or a tailwhip; bars: a shove-it or a barspin; back, front: a body flip. */
export const SKATE_ANIM = {
  board: { ride: 107, air: 108, grind: 109, manual: 110, bail: 111, flip: 112, grab: 113, bars: 114, back: 115, front: 116, nitro: 117 },
  bmx: run(118),
  scooter: run(131),
};
const OF = new Map(Object.entries(SKATE_ANIM).flatMap(([ride, A]) => Object.entries(A).map(([pose, code]) => [code, { ride, pose, air: ["air", "flip", "grab", "bars", "back", "front", "nohands", "cancan"].includes(pose) }])));
/** A code read back: { ride, pose, air }, or null for one that isn't a skater's. */
export const skateOf = (code) => OF.get(code) ?? null;

/**
 * Your code now. S: the board's state (physics.js); nitro: the rocket's lit; spin: "bars" for a flip that turns the bars (or
 * a shove-it); hold: a grab's pose on a BMX or scooter ("nohands", "cancan", else the superman).
 */
export function skateCode(ride, S, { nitro = false, spin = null, hold = null } = {}) {
  const A = SKATE_ANIM[ride] ?? SKATE_ANIM.board, a = S.air;
  let pose = nitro ? "nitro" : "ride";
  if (S.phase === "bail") pose = "bail";
  else if (S.phase === "grind") pose = "grind";
  else if (S.manual) pose = "manual";
  else if (S.phase === "air") {
    const turn = a?.pitchRate ?? 0;
    pose = Math.abs(turn) > 1.5 ? (turn > 0 ? "back" : "front") : a?.flip ? (spin === "bars" ? "bars" : "flip") : a?.grab ? (A[hold] ? hold : "grab") : nitro ? "nitro" : "air";
  }
  return A[pose];
}
