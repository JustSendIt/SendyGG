// Baseball's cameras (pure), in the field's own frame (rules/diamond.js): from behind the plate while you bat, from
// center field while you pitch (the two you know from TV), up behind home and after the ball once it's hit, and the
// whole park between half-innings.
//
//   diamondCam(C, { s, t, ball: [x, y, z], role, aspect, hit }) → { p: [x, z], h, l: [x, z, y], fov, key, ease }
//   C     {}, kept by whoever asks: the view it's in, and since when the ball's been off the bat
//   s, t  the snapshot in the picture, and the match's time there     role  "bat" | "mound"
//   hit   when your own swing met the ball (the server's picture of it is a moment behind your own), or null
// A new key is a cut. `fov` fits the shape of the screen: whatever it is, the batter, the plate and the pitcher are in it.
import { clamp, lerp as mix } from "../../helpers.js";
import { HOME, PLATE } from "./rules/diamond.js";

/** How long the swing's own picture is kept once the ball's off the bat (s): you see what you did, then where it went. */
export const HOLD = 0.3;
/** The lens (degrees) that has `up` meters above and below the middle, and `out` to each side, in the picture at `d` m. */
const lens = (up, out, d, aspect) => (2 * Math.atan(Math.max(up, out / aspect) / d) * 180) / Math.PI;

export function diamondCam(C, { s, t = 0, ball, role = "mound", aspect = 16 / 9, hit = null }) {
  // (a screen held upright: 0 … 1; its foot is under your thumbs, so what matters sits higher up in it)
  const up = clamp((1.15 - aspect) / 0.6, 0, 1);
  if (s.ph === "pitch" || s.ph === "flight") {
    (C.view = role), (C.hit = null);
    const x = s.a[s.bat * 5];
    if (x) C.side = Math.sign(x);
    C.from = s.bases?.[1] ? -1 : 1; // (a runner leading off second would stand in front of the pitcher: from the other side then)
  } else if (s.ph === "play") (C.hit ??= t), t - C.hit > HOLD && (C.view = "play");
  else if (s.ph !== "dead" || !C.view) C.view = "wide";
  if (hit != null && s.ph === "flight" && t - hit > HOLD) C.view = "play";
  const side = C.side ?? 1;
  if (C.view === "bat") {
    // behind the plate, a touch away from the batter: the whole swing beside the zone, and the pitcher clear of both
    const d = 5.2, x = side * -0.14;
    return { p: [x, PLATE.mid - d], h: mix(1.85, 2.3, up), l: [side * mix(0.2, 0.42, up), PLATE.mid, mix(1.58, 0.62, up)], fov: lens(1.7, 1.28, d, aspect), key: `bat${side}`, ease: null };
  }
  if (C.view === "mound") {
    const z = 2, d = z - PLATE.mid, x = C.from * mix(4.6, 1.5, up);
    return { p: [x, z], h: mix(4.4, 5.6, up), l: [C.from * mix(0.5, 0.1, up), PLATE.mid, mix(0.05, -0.9, up)], fov: lens(2.75, mix(3.4, 1.8, up), d, aspect), key: `mound${C.from}`, ease: null };
  }
  if (C.view === "play") {
    const [bx, by, bz] = ball, out = Math.hypot(bx - HOME[0], bz - HOME[1]), p = [bx * 0.35, HOME[1] - 8 + Math.min(out, 120) * 0.42], h = 8 + out * 0.06;
    const d = Math.max(8, Math.hypot(bx - p[0], by - h, bz - p[1])), high = Math.max(0, by - 1);
    // (a high one: the ball and whoever's under it, both)
    return { p, h, l: [bx, bz, 0.8 + high * 0.55], fov: clamp(lens(Math.max(6.5 + d * 0.1, high * 0.56 + 4), 6.5, d, aspect), 16, 74), key: "play", ease: [4.5, 9] };
  }
  return { p: [-34, -88], h: 25, l: [3, mix(-14, -24, up), 0], fov: mix(50, 66, up), key: "wide", ease: null };
}
