// The air camera (owner, 2026-12-11: "Make sure the camera view when users are in the air for skiings game tricks are
// always centered on the user").
//
// On the snow the camera looks down the hill ahead of you, so you see what's coming. Off a jump that point stays near the
// ground while you climb away from it: a big air put you at the top of the picture, or out of it, right when the trick
// is the thing to see. So in the air the camera looks at you: your middle is the middle of the picture, for the whole
// flight and along a rail, whatever you spin or flip and however far the camera itself trails behind. It eases over at the take-off and
// back at the landing, so the view never jumps.
//
// Pure numbers (no three.js): the page (main.js) holds the blend and hands it the points; the test drives it bare.

/** How fast the look moves on to you at the take-off, and back down the hill at the landing (1/s). */
export const AIR_CAM = Object.freeze({ in: 12, out: 3.5, mid: 0.95, slow: 3 });

/**
 * The blend, 0 on the snow … 1 in the air, a frame on. Quick in (most of the way in a fifth of a second), gentle out,
 * and exactly 1 once it's all but there, so a long air holds you dead centre.
 */
export function airBlend(k, inAir, dt) {
  const to = inAir ? 1 : 0;
  const next = k + (to - k) * (1 - Math.exp(-Math.max(0, dt) * (inAir ? AIR_CAM.in : AIR_CAM.out)));
  return inAir ? (next > 0.995 ? 1 : next) : next < 0.005 ? 0 : next;
}

/**
 * Where the camera looks: `look` (the smoothed point down the hill) on the snow, your middle (`mid` m up from your feet)
 * in the air, and between the two by the blend. Writes into `out` ({ x, y, z }) and returns it.
 */
export function airLook(out, look, p, k, mid = AIR_CAM.mid) {
  out.x = look.x + (p.x - look.x) * k;
  out.y = look.y + (p.y + mid - look.y) * k;
  out.z = look.z + (p.z - look.z) * k;
  return out;
}

/**
 * Whether the camera may turn to follow your line this frame. In the air with little speed over the ground (the top of a
 * wall, a jump taken slowly) your line is noise and your heading is the trick's spin: the camera holds its side of you.
 */
export const airTurns = (inAir, speed) => !inAir || speed >= AIR_CAM.slow;
