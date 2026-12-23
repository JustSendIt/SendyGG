// Send Soccer's cameras (pure): five angles on the match, each with its zoom, and the pointer at the screen's edge for
// what is out of the picture (the ball, you). The owner, 2026-12-11: "allow the users to change camera angles and also
// be able to zoom in and out the default view".
//
//   soccerCam({ view, zoom, size, ball: [x, y, z], mine: [x, z] | null, dir, bowl }) → { p: [x, z], h, l: [x, z, y], key }
//   in the pitch's own frame (x across it, z along it; `dir` the way your side attacks along z). A new `key` is a cut:
//   another angle, or the ends changed at the break (no swing over the top).
//   uprightCam({ sport, ball, mine, dir, bowl }) → the same, for basketball and hockey on a phone held upright
//   zoomBy(zoom, steps)   edgeAt(projected, w, h, margins) → { x, y, a } | null (null: it is in the picture)
import { clamp, lerp as mix } from "../../helpers.js";

export const VIEWS = [
  { id: "broadcast", name: "Broadcast", tip: "From the stand, along the side: the whole play" },
  { id: "pitchside", name: "Pitchside", tip: "Low by the touchline, close to the ball" },
  { id: "end", name: "End to end", tip: "Behind your side, looking up the pitch you attack" },
  { id: "you", name: "Behind you", tip: "Just behind your own player" },
  { id: "top", name: "Overhead", tip: "Straight down on the play" },
];
export const ZOOM = { min: 0.75, max: 2.4, step: 1.15 };

export const viewAt = (id) => VIEWS.find((v) => v.id === id) ?? VIEWS[0];
export const nextView = (id) => VIEWS[(VIEWS.indexOf(viewAt(id)) + 1) % VIEWS.length];
/** The zoom after `steps` notches in (+) or out (−), kept in range; anything unreadable is 1, the default view. */
export function zoomBy(zoom, steps = 0) {
  const z = (Number.isFinite(zoom) && zoom > 0 ? zoom : 1) * ZOOM.step ** steps;
  return Math.abs(z - 1) < 0.02 ? 1 : clamp(z, ZOOM.min, ZOOM.max);
}

// the broadcast camera by the size of the pitch: [how far out, how high, how far along it goes]
const OUT = (size) => (size >= 9 ? [52, 24, 34] : size >= 6 ? [38, 17, 24] : [27, 12.5, 15]);
const HALF = (size) => (size >= 9 ? [34, 52.5] : size >= 6 ? [25, 37.5] : [16, 25]);

/** The lowest the camera may be at a place: over the rail, and over the seats as they climb (`bowl`: stadiums.js). */
export function floorAt(x, z, bowl) {
  if (!bowl) return 1.6;
  const d = Math.max(Math.abs(x) - bowl.ax, Math.abs(z) - bowl.az);
  return d < -1.5 ? 1.6 : bowl.wall + (clamp(d, 0, bowl.depth) / bowl.step) * bowl.rise + 3;
}

export function soccerCam({ view = "broadcast", zoom = 1, size = 11, ball, mine = null, dir = 1, bowl = null }) {
  const id = view === "you" && !mine ? "end" : viewAt(view).id, z = zoomBy(zoom), near = clamp((z - 1) / (ZOOM.max - 1), 0, 1);
  const [out, up, along] = OUT(size), [hx, hz] = HALF(size), k = size >= 9 ? 1 : size >= 6 ? 0.85 : 0.68, me = mine ?? [ball[0], ball[2]];
  // what it keeps in the picture: the ball, pulled a little toward you; closer in, the ball itself
  const fx = mix(ball[0], me[0], 0.3 * (1 - near)), fz = mix(ball[2], me[1], (1 / 3) * (1 - near * 0.7));
  let p, h, l;
  if (id === "broadcast") {
    const at = clamp(fz, -mix(along, hz, near), mix(along, hz, near)), lx = ball[0] * mix(0.4, 0.95, near);
    l = [lx, at, 0];
    p = [-out, at * mix(0.85, 1, near)];
    h = up;
  } else if (id === "pitchside") {
    const at = clamp(fz, -hz + 4, hz - 4);
    l = [fx * 0.8, at, 0.8];
    p = [-hx - 7 * k, at * 0.94];
    h = 7.5 * k;
  } else if (id === "end") {
    l = [fx * 0.85, fz + dir * 8 * k, 0];
    p = [fx * 0.7, fz - dir * 23 * k];
    h = 14.5 * k;
  } else if (id === "you") {
    // (it leans toward the ball's side, but always looks the way you attack: your stick never turns under your thumb)
    const lean = clamp((ball[0] - me[0]) * 0.35, -5, 5);
    l = [me[0] + lean, me[1] + dir * 9, 0.9];
    p = [me[0] - lean * 0.3, me[1] - dir * 7.5];
    h = 4.4;
  } else {
    l = [fx * 0.8, clamp(fz, -hz * 0.8, hz * 0.8), 0];
    h = 46 * k;
    p = [l[0] - h * 0.16, l[1]];
  }
  // the zoom: nearer to (or farther from) what it looks at, down the same line (behind you: nearer to you)
  const [ax, az, ay] = id === "you" ? [me[0], me[1], 1.2] : l;
  p = [ax + (p[0] - ax) / z, az + (p[1] - az) / z];
  h = Math.max(ay + (h - ay) / z, floorAt(p[0], p[1], bowl));
  // (lifted over the rail by your own goal: it looks down at you, not over your head)
  if (id === "you" && h > 5.5) l = [l[0], me[1] + dir * Math.max(1, 9 - (h - 5.5) * 2.2), 0.6];
  return { p, h, l, key: id === "end" || id === "you" ? `${id}${dir}` : id };
}

// on a phone held upright, the side view of a long court shows a strip of it: [behind the ball, how high, looking ahead,
// half the court's width, half its length]
const UPRIGHT = { hoops: [10.5, 7.4, 5, 7.5, 14.3], hockey: [15, 10.5, 8, 13, 30] };
/** Basketball's and hockey's camera on a phone held upright: behind the play, up the court your side attacks. */
export function uprightCam({ sport, ball, mine = null, dir = 1, bowl = null }) {
  const [back, up, ahead, hx, hz] = UPRIGHT[sport], me = mine ?? [ball[0], ball[2]];
  const fx = clamp(mix(ball[0], me[0], 0.35), -hx, hx), fz = clamp(mix(ball[2], me[1], 0.35), -hz, hz);
  const p = [fx * 0.8, fz - dir * back];
  return { p, h: Math.max(up, floorAt(p[0], p[1], bowl)), l: [fx * 0.9, fz + dir * ahead, 0.6], key: `${sport}-up${dir}` };
}

/**
 * Where the pointer goes for something out of the picture: `v` its projected place (three's Vector3.project: x and y
 * −1…1, z over 1 behind the camera), inside the screen less its margins { top, right, bottom, left }. `a` is the way it
 * points (radians, 0 right, clockwise). Null while the thing itself can be seen.
 */
export function edgeAt(v, w, h, m) {
  const back = v.z > 1;
  if (!back && Math.abs(v.x) <= 0.97 && Math.abs(v.y) <= 0.96) return null;
  let dx = (back ? -v.x : v.x) * w, dy = (back ? v.y : -v.y) * h;
  if (Math.hypot(dx, dy) < 1) (dx = 0), (dy = 1);
  const cx = (m.left + w - m.right) / 2, cy = (m.top + h - m.bottom) / 2;
  const s = Math.min(dx ? (w - m.right - m.left) / 2 / Math.abs(dx) : Infinity, dy ? (h - m.bottom - m.top) / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * s, y: cy + dy * s, a: Math.atan2(dy, dx) };
}
