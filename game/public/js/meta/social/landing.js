// Where a warp beside someone lands you (social/index.js's "⤳ Go to"): in front of them, facing them, on what they
// stand on. Beside someone in the air (flying, floating down, up in space) that would be mid-air, and a landing in
// the air near a live ring sits that ring out (game/meta/rings.mjs, UNIVERSE.md "The sky race"), so you land on
// the ground below them instead: the nearest spot under them that's lower than GROUND_Y, a roof only when there's
// no such ground near, the sea's surface when it's the sea below, and with no sea at all the nearest island's
// arrival spot. Beside a swimmer you land in the water beside them. No three.js here (tests run it in node).
//
//   const s = landingBeside(pos, ry, { colliders, layout, ocean });   // { x, y, z, ry, how }
//   how: "beside" (on what they stand on), "water" (beside a swimmer), "below" (the ground under them), "roof",
//        "sea" (the open sea under them), "island" (no sea: the nearest island), "air" (nothing: just over them)

/** m: a landing under this is on the ground (game/meta/rings.mjs GROUND_Y: the sky race never minds it). */
export const GROUND_Y = 3;
const AHEAD = 2.4; // m in front of them
const NEAR = 1.5; // m: someone this close over what's under them is standing on it (or has just hopped)
const SPIRAL = 520; // spots tried round them (a sunflower spiral out to about 37 m)

export function landingBeside(pos, ry = 0, { colliders, layout = null, ocean = null } = {}) {
  const y0 = pos.y ?? 0;
  const face = (x, z) => Math.atan2(pos.x - x, pos.z - z); // turned to them
  const fx = pos.x + Math.sin(ry) * AHEAD, fz = pos.z + Math.cos(ry) * AHEAD;
  const g = colliders.ground(fx, fz, y0 + 3, 0.4);
  // standing on something: beside them, on it (a roof too: they're on it)
  if (g > -Infinity && y0 - g < NEAR) return { x: fx, y: g + 0.1, z: fz, ry: ry + Math.PI, how: "beside" };
  // swimming (no ground under them, and at or under the surface): in the water beside them
  const sea = (x, z) => {
    const s = ocean?.surfaceAt?.(x, z);
    return Number.isFinite(s) ? s : null;
  };
  const s0 = g === -Infinity ? sea(fx, fz) : null;
  if (s0 !== null && y0 - s0 < NEAR) return { x: fx, y: s0 + 0.1, z: fz, ry: ry + Math.PI, how: "water" };
  // in the air: the ground under them, as near as it can be, low enough to count as ground for the sky race
  let roof = null;
  for (let k = 0; k < SPIRAL; k++) {
    const a = ry + k * 2.399963, d = AHEAD + Math.sqrt(k) * 1.5;
    const x = pos.x + Math.sin(a) * d, z = pos.z + Math.cos(a) * d;
    const gy = colliders.ground(x, z, y0 + 3, 0.4);
    if (gy === -Infinity) continue;
    if (gy < GROUND_Y) return { x, y: gy + 0.1, z, ry: face(x, z), how: "below" };
    roof ??= { x, y: gy + 0.1, z, ry: face(x, z), how: "roof" };
  }
  if (roof) return roof;
  // over the open sea: its surface under them
  const s1 = sea(fx, fz);
  if (s1 !== null) return { x: fx, y: s1 + 0.1, z: fz, ry: ry + Math.PI, how: "sea" };
  // no sea (?sea=0): the nearest island's arrival spot, never the void
  const r = layout?.regionAt?.(pos.x, pos.z);
  const at = (r && layout.arrivals?.[r]) || layout?.launchpad?.spawn;
  if (at) {
    const gy = colliders.ground(at.x, at.z, 60, 0.4);
    return { x: at.x, y: (gy > -Infinity ? gy : 0) + 0.1, z: at.z, ry: at.ry ?? 0, how: "island" };
  }
  return { x: fx, y: y0 + 0.2, z: fz, ry: ry + Math.PI, how: "air" };
}

/** What to tell you after a warp that didn't land you right beside them (null when it did). */
export function landingNote(how) {
  return (
    {
      below: "They're up in the air: you landed on the ground below them.",
      roof: "They're up in the air: you landed on the nearest roof below them.",
      sea: "They're up over the sea: you landed in the water below them.",
      island: "They're up over the sea: you landed on the nearest island.",
    }[how] ?? null
  );
}
