// The living map: everything on the world map that moves on its own, and the hooks that keep
// it cheap. world.js mounts it once and calls view() whenever the camera moves.
//
//   mountLife({ world, cam, before, plan, buildings, labels, badge, onReady }) → { view(ox, oy, z, vw, vh), destroy() }
//     world      the .world element (gets data-lod: near | mid | far)
//     cam        the camera element (map coordinates); two layers are added to it:
//                .life-ground (under the buildings) and .life-sky (over them)
//     before     the buildings layer (the ground layer goes in just before it)
//     plan       where everything is (universe.js)
//     buildings  { id: the building's button }   labels { id: its name label }
//     badge(id)  → truthy when something is ready to collect there (meta.js badgeOf); onReady(id, on) when that changes
//
// What it does (STYLE.md §5 and §7):
//   - culls: a sprite off screen gets .off, and shows only from the zoom where there's something to see of it (`min`);
//   - family colors: every building and its label get data-fam and --fam (the label's cap);
//   - ready beacons: .is-ready on a building and its label while badge(id) says so;
//   - ambient life, where the 3D world has it: gondola cabins on the six ropes from the palace to the mountains, chairs
//     on the lifts, skiers and riders on every trail, cars round the track over the water, jet skis round their course,
//     sailboats, dolphins, coin carts on the lanes, tumbleweeds in Bank Street, friends chatting on the palace's court,
//     hearts and rockets popping off the Wall, clouds, birds, glints on the sea, and Sendy's fly-bys.
//     Every sprite is a small HTML box whose motion is a CSS transform (or a Web Animation of
//     one), so the compositor runs it without repainting the map.
import { BUILDINGS } from "./buildings.js";
import { CAT_OF, CATEGORIES, FAMILIES } from "./style.js";
import { U, pointsOf } from "./universe.js";
import { kit, svgBounds, r1 } from "./kit.js";
import { C, INK, mat, rng } from "./palette.js";
import { reducedMotion as reduced } from "../../helpers.js";

// ---------------------------------------------------------------- sprite art (kit-drawn, cached)
const ART = new Map();
/** A kit drawing as { svg, w, h, ax, ay } with a tight viewBox (ax, ay = the drawing's origin inside it). */
function art(key, fn, pad = 4, box = null) {
  let a = ART.get(key);
  if (a) return a;
  const k = kit({ seed: [...key].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) & 0xffff });
  fn(k);
  const [x0, y0, x1, y1] = box ?? svgBounds(`<g>${k.body()}</g>`);
  const w = Math.ceil(x1 - x0 + 2 * pad), h = Math.ceil(y1 - y0 + 2 * pad), ax = r1(-x0 + pad), ay = r1(-y0 + pad);
  a = { w, h, ax, ay, svg: k.svg({ w, h, ax, ay, attrs: ' aria-hidden="true" focusable="false"' }) };
  ART.set(key, a);
  return a;
}
const boatArt = (sail) => art("boat" + sail, (k) => {
  const hull = mat("#a5683a", 0.26, 0.36);
  k.path("M-19 -4L19 -4Q15 6 4 7L-6 7Q-15 6 -19 -4Z", hull.l);
  k.flat(() => { k.path("M-19 -4L19 -4L18 -1.5L-18 -1.5Z", C.cream, { ns: true }); k.path("M2 -1.5L18 -1.5Q14 6 4 7Z", hull.r, { ns: true }); });
  k.line([[0, -4], [0, -38]], C.woodD, 1.8);
  k.path("M1.5 -36L17 -9L1.5 -8Z", sail);
  k.path("M-1.5 -33L-14 -9L-1.5 -8Z", "#f4f7ff");
  k.flat(() => { k.sMark(7.5, -15.5, 4.2, INK); k.path("M1.5 -36L17 -9L12 -9L1.5 -27Z", "#ffffff", { ns: true, op: 0.35 }); });
  k.poly([[0, -38], [8, -36], [0, -33]], C.gold, { sw: 1 });
});
const cartArt = () => art("cart", (k) => {
  // a timber hand-cart heaped with $SEND coins, a pennant on its tail
  const wood = mat(C.woodL, 0.26, 0.36);
  k.line([[-15, -14], [-15, -30]], C.woodD, 1.6);
  k.poly([[-15, -30], [-5, -27], [-15, -24]], C.lime2, { sw: 1.1 });
  for (const x of [-10, 10]) {
    k.circ(x, 0, 6, C.woodD, { sw: 1.4 });
    k.flat(() => { for (let i = 0; i < 4; i++) { const t = (i / 4) * Math.PI; k.stroke([[x + Math.cos(t) * 5, Math.sin(t) * 5], [x - Math.cos(t) * 5, -Math.sin(t) * 5]], C.woodL, 1.1); } });
    k.circ(x, 0, 1.6, C.gold, { ns: true });
  }
  k.path("M-17 -15L17 -15L14 -3L-14 -3Z", wood.l);
  k.flat(() => { k.path("M-17 -15L17 -15L16.4 -12.6L-16.4 -12.6Z", C.limeD, { ns: true }); k.stroke([[-6, -12], [-5, -4]], wood.lo, 1); k.stroke([[6, -12], [5, -4]], wood.lo, 1); });
  for (const [x, y] of [[-11, -16.5], [-4, -17], [3, -17], [10, -16.5], [-7, -21], [0, -21.5], [7, -21]]) k.sendCoin(x, y, 3.9);
  k.sendCoin(0, -26.5, 5.2);
});
const tumbleArt = () => art("tumble", (k) => {
  k.circ(0, 0, 8, "#c9a46a", { op: 0.95 });
  k.flat(() => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      k.stroke([[Math.cos(a) * 7, Math.sin(a) * 7], [Math.cos(a + 2.4) * 6, Math.sin(a + 2.4) * 6], [Math.cos(a + 1.1) * 3, Math.sin(a + 1.1) * 3]], "#8a6a3a", 1.1);
    }
  });
}, 3, [-9, -9, 9, 9]);
const cloudArt = () => art("cloud", (k) => {
  const blobs = [[-26, 0, 16], [-8, -10, 20], [14, -6, 18], [30, 2, 13], [0, 4, 16]];
  for (const [x, y, r] of blobs) k.circ(x, y, r, "#f6f3ff", { ns: true });
  k.flat(() => { k.path("M-40 6Q0 22 42 6L42 12Q0 26 -40 12Z", "#cfc6ea", { ns: true, op: 0.9 }); k.circ(-12, -16, 6, "#ffffff", { ns: true, op: 0.9 }); });
});
const birdArt = () => art("birds", (k) => {
  for (const [x, y, s] of [[0, 0, 1], [16, 6, 0.8], [-12, 8, 0.7]]) k.stroke([[x - 7 * s, y - 3 * s], [x - 3 * s, y - 4 * s], [x, y], [x + 3 * s, y - 4 * s], [x + 7 * s, y - 3 * s]], INK, 2.2 * s);
}, 3, [-14, -8, 24, 12]);
const glintArt = () => art("glint", (k) => k.spark(0, 0, 6, "#ffffff", { cls: "" }), 2, [-7, -7, 7, 7]);
const sendyArt = () => art("sendy", (k) => k.sendy(0, 0, 20, { wave: true }));
const trailArt = () => art("trail", (k) => { k.spark(0, 0, 10, C.lime2, { cls: "" }); k.spark(0, 0, 4.5, "#ffffff", { cls: "" }); }, 2, [-11, -11, 11, 11]);
/** A gondola's cabin hanging from its rope (the rope at 0, 0). */
const cabinArt = (color) => art("cabin" + color, (k) => {
  const m = mat(color, 0.34, 0.34);
  k.line([[0, 0], [0, 15]], C.iron, 2.6);
  k.path("M-19 19Q-19 14 -13 14L13 14Q19 14 19 19L16 43Q15 46 11 46L-11 46Q-15 46 -16 43Z", m.l);
  k.flat(() => { k.path("M7 14L13 14Q19 14 19 19L16 43Q15 46 11 46L7 46Z", m.r, { ns: true }); k.path("M-14 19L4 19L3.4 32L-12.6 32Z", "#d9f1ff", { sw: 1.2 }); k.path("M8 19L15 19L13.6 32L7.6 32Z", "#a9d4f2", { sw: 1.2 }); });
  k.circ(0, 0, 3.4, C.gold, { sw: 1.2 });
});
const chairArt = (color) => art("chair" + color, (k) => {
  k.line([[0, 0], [0, 14]], C.iron, 2);
  k.path("M-10 14L10 14L10 24Q10 27 6 27L-6 27Q-10 27 -10 24Z", mat(color, 0.3, 0.34).l, { sw: 1.4 });
  for (const x of [-4.6, 4.6]) k.circ(x, 15, 4, C.lime2, { sw: 1.2 });
}, 3);
/** From straight above, pointing right: a race car, and a jet ski with its wake. */
const racerArt = (color) => art("racer" + color, (k) => {
  const m = mat(color, 0.34, 0.34);
  for (const [x, y] of [[-17, -13], [-17, 13], [16, -12], [16, 12]]) k.path(`M${x - 6} ${y - 3.4}h12v6.8h-12Z`, "#22261b");
  k.path("M-29 -11Q-30 -13 -26 -13L10 -12Q26 -9 31 -4L31 4Q26 9 10 12L-26 13Q-30 13 -29 11Z", m.t);
  k.flat(() => { k.path("M-29 3L31 1L31 4Q26 9 10 12L-26 13Q-30 13 -29 11Z", m.r, { ns: true, op: 0.55 }); k.path("M8 -8Q15 0 8 8L1 6.4Q4 0 1 -6.4Z", "#cfe9ff", { sw: 1.2 }); k.path("M-14 -6.6L-1 -6.8L-1 6.8L-14 6.6Z", m.l, { sw: 1.2 }); k.stroke([[-28, -13], [-28, 13]], INK, 4); k.stroke([[14, 0], [29, 0]], "#ffffff", 2.4); });
}, 4);
const wakeArt = (color) => art("wake" + color, (k) => {
  k.flat(() => { k.path("M-14 0Q-46 -8 -78 -26Q-58 -6 -62 0Q-58 6 -78 26Q-46 8 -14 0Z", "#ffffff", { ns: true, op: 0.6 }); k.path("M-12 0Q-34 -4 -52 -10L-46 0L-52 10Q-34 4 -12 0Z", "#ffffff", { ns: true, op: 0.85 }); });
  k.path("M-20 -8L4 -9Q20 -6 24 0Q20 6 4 9L-20 8Z", mat(color, 0.34, 0.34).t);
  k.flat(() => { k.path("M-14 -4L0 -4L0 4L-14 4Z", INK, { ns: true }); k.stroke([[5, -8], [5, 8]], C.iron, 2.6); });
  k.circ(-4, 0, 6.4, C.lime2, { sw: 1.4 });
}, 4);
/** Somebody on the slopes: a Sendling on skis, on a board, or (in summer) on a bike. */
const riderArt = (kind, color) => art("rider" + kind + color, (k) => {
  if (kind === "bike") {
    for (const x of [-9, 9]) k.circ(x, 0, 6, "none", { sc: "#22261b", sw: 2.6, nol: true });
    k.line([[-9, 0], [-1, -8], [7, -8], [9, 0]], C.gold, 2.2);
  } else if (kind === "board") k.line([[-13, 3], [13, 3]], C.pink, 4);
  else for (const y of [0, 5]) k.line([[-13, y], [14, y]], C.cyan, 2.6);
  k.ell(0, -13, 9, 10.5, color);
  k.flat(() => { k.ell(3, -11, 5.4, 8, mat(color, 0.3, 0.3).r, { ns: true, op: 0.5 }); k.path("M-1 -17Q4 -20 8.4 -16L8 -12Q3 -13 -1 -13Z", "#22261b", { ns: true }); k.stroke([[2, -16], [6, -15.4]], "#8fe0f5", 1.6); });
}, 4);
const dolphinArt = () => art("dolphin", (k) => {
  const m = mat("#6f97c4", 0.34, 0.32);
  k.path("M-26 4Q-14 -16 8 -14Q20 -13 30 -3Q20 -2 14 0Q-4 0 -16 8Q-20 16 -30 16Q-26 10 -26 4Z", m.l);
  k.flat(() => { k.path("M30 -3Q20 -2 14 0Q-4 0 -16 8Q-4 -4 12 -5Q22 -6 30 -3Z", "#e8f1fb", { ns: true }); k.circ(17, -8, 1.7, INK, { ns: true }); });
  k.path("M-4 -14Q-6 -23 -14 -25Q-13 -17 -13 -12Z", m.t);
}, 4);
// the palace's court
const SHIRTS = [C.lime2, C.gold, C.pink, C.cyan, "#f4f7ff", C.eth];
/** A few friends standing together (feet on the ground at 0, 0). */
const crowdArt = (seed) => art("crowd" + seed, (k) => {
  const R = rng(seed * 7 + 3), n = 2 + (seed % 2);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 15 + (R() - 0.5) * 3, y = (i % 2) * 5, c = SHIRTS[Math.floor(R() * SHIRTS.length)], look = i < n / 2 ? 1 : -1;
    for (const s of [-1, 1]) k.ell(x + s * 3, y - 0.6, 2.6, 1.7, "#22261b", { sw: 1 });
    k.ell(x, y - 8.6, 6.4, 7.6, c, { sw: 1.3 });
    k.flat(() => { k.ell(x + 2.2, y - 7.4, 3.8, 6, mat(c, 0.3, 0.3).r, { ns: true, op: 0.45 }); for (const s of [-1, 1]) { k.circ(x + look * 2 + s * 2, y - 10.4, 1.7, "#ffffff", { ns: true }); k.circ(x + look * 2.6 + s * 2, y - 10.2, 0.9, INK, { ns: true }); } });
  }
});
/** A speech bubble (tail at 0, 0) holding a heart, a rocket, a $SEND coin or "…". */
const bubbleArt = (kind) => art("bubble" + kind, (k) => {
  const w = 11, h = 8, bx = 3, by = -4 - h;
  k.path(`M${bx - w} ${by}Q${bx - w} ${by - h} ${bx} ${by - h}Q${bx + w} ${by - h} ${bx + w} ${by}Q${bx + w} ${by + h} ${bx} ${by + h}L0 0L${bx - 4} ${by + h * 0.9}Q${bx - w} ${by + h * 0.7} ${bx - w} ${by}Z`, "#ffffff", { sw: 1.2 });
  k.flat(() => {
    if (kind === 0) for (const dx of [-5, 0, 5]) k.circ(bx + dx, by, 1.5, INK, { ns: true });
    else if (kind === 1) k.path(`M${bx} ${by + 5}Q${bx - 7} ${by} ${bx - 5} ${by - 3}Q${bx - 3} ${by - 6} ${bx} ${by - 2.6}Q${bx + 3} ${by - 6} ${bx + 5} ${by - 3}Q${bx + 7} ${by} ${bx} ${by + 5}Z`, C.pink, { ns: true });
  });
  if (kind === 2) k.rocket(bx, by + 1, 3.6, { flame: false, deg: 35 });
  if (kind === 3) k.sendCoin(bx, by, 4.6);
});
/** A reaction that floats off the Wall: a heart, the Send rocket or a lime flame. */
const reactArt = (kind) => art("react" + kind, (k) => {
  if (kind === 0) k.path("M0 7Q-9 0 -7 -4Q-5 -8 0 -3.4Q5 -8 7 -4Q9 0 0 7Z", C.pink, { sw: 1.3 });
  else if (kind === 1) k.rocket(0, 2, 5.2, { flame: false, deg: 25 });
  else { k.path("M0 7Q-7 4 -5 -2Q-3 -6 -1 -10Q0 -5 3 -6Q7 -1 5 3Q4 6 0 7Z", "#ff8a2a", { sw: 1.3 }); k.flat(() => k.path("M0 6Q-3 4 -2 0Q0 -3 1 -2Q3 1 2 3Q1 5 0 6Z", "#ffe066", { ns: true })); }
}, 3);

// ---------------------------------------------------------------- geometry
const pathLen = (pts) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
/** A line moved sideways by `by` (to its left as it runs). */
const beside = (pts, by) => pts.map((p, i) => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [p[0] + ((b[1] - a[1]) / l) * by, p[1] - ((b[0] - a[0]) / l) * by];
});
/** A round line through the points (closed), n steps between two. */
function round(pts, n = 6) {
  const N = pts.length, out = [];
  for (let i = 0; i < N; i++) {
    const [p0, p1, p2, p3] = [pts[(i + N - 1) % N], pts[i], pts[(i + 1) % N], pts[(i + 2) % N]];
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return [...out, out[0]];
}

/**
 * Everything that moves on the map, as a list (pure, so a test can hold it to the plan): { layer, art, x, y, cls, … } in
 * map units. `path`: it goes along these points, once in `secs` s, starting `at` of the way in; `turn`: pointing the way
 * it goes; `min`: the zoom it shows from; `scale`: how large it's drawn.
 */
export function livesOf(plan) {
  const { data: D, X, Y } = plan, M = D.mountains, R = rng(4242), out = [], [cx, cz] = D.center;
  const add = (layer, a, x, y, cls, o = {}) => out.push({ layer, art: a, x, y, cls, ...o });
  const goes = (layer, a, cls, pts, o) => add(layer, a, pts[0][0], pts[0][1], cls, { path: pts, ...o });

  // the gondolas from the palace to the mountains, the chairs on the lifts
  for (const g of M.gondolas) {
    const pts = [[X(g.a[0]), Y(g.a[1])], [X(g.b[0]), Y(g.b[1])]], secs = pathLen(pts) / 74;
    for (let i = 0; i < 4; i++) goes("sky", cabinArt(g.color), "lf-cabin", i % 2 ? [...pts].reverse() : pts, { secs, at: i / 4 + 0.07, min: 0.09, scale: 1.5 });
  }
  for (const [ax, az, bx, bz, color] of M.lifts) {
    const pts = [[X(ax), Y(az)], [X(bx), Y(bz)]], secs = pathLen(pts) / 60;
    for (let i = 0; i < 4; i++) goes("ground", chairArt(color), "lf-chair", i % 2 ? [...pts].reverse() : pts, { secs, at: i / 4 + R() * 0.1, min: 0.13, scale: 1.4 });
  }
  // somebody on every trail, from the top down, swinging from side to side
  const SUITS = [C.lime2, "#ff8a3d", "#9b5de5", "#45e5ff", "#ffd23a", "#ff7bd5"];
  M.trails.forEach((t, i) => {
    let line = pointsOf(t.line, 1, X, Y);
    const out2 = (p) => Math.hypot(p[0] - plan.mid[0], p[1] - plan.mid[1]);
    if (out2(line[0]) < out2(line.at(-1))) line = [...line].reverse();
    const n = 26, len = pathLen(line), pts = [];
    for (let j = 0, k = 0, gone = 0; j <= n; j++) {
      const want = (len * j) / n;
      while (k < line.length - 2 && gone + Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]) < want) (gone += Math.hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1])), k++;
      const [a, b] = [line[k], line[k + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, f = Math.min(1, (want - gone) / l), side = Math.sin(j * 1.9 + i) * Math.min(26, t.wide * U * 0.28) * (j && j < n ? 1 : 0);
      pts.push([a[0] + (b[0] - a[0]) * f + ((b[1] - a[1]) / l) * side, a[1] + (b[1] - a[1]) * f - ((b[0] - a[0]) / l) * side]);
    }
    const bike = M.resorts.find((r) => r.id === t.area)?.summer;
    for (let j = 0; j < 2; j++) goes("ground", riderArt(bike ? "bike" : (i + j) % 3 ? "ski" : "board", SUITS[(i * 2 + j) % SUITS.length]), "lf-rider", pts, { secs: len / 105, at: (j + R()) / 2, fade: true, min: 0.12, scale: 1.5, face: true });
  });

  // cars round the track over the water, jet skis round their course
  const track = pointsOf(D.track.line, 0.1, X, Y);
  const loop = [...track, track[0]];
  ["#e8443a", C.lime2, "#3d8fe0", "#ffb340", "#f4f7ff", "#9b5de5"].forEach((c, i) => goes("ground", racerArt(c), "lf-car", beside(loop, (i % 3 - 1) * 58), { secs: 62 + i * 1.7, at: i * 0.055 + (i > 2 ? 0.4 : 0), turn: true, min: 0.03, scale: 1.9 }));
  const buoys = round(D.course.gates.map(([x, z]) => [X(x), Y(z)]));
  ["#ff7bd5", C.lime2, "#45e5ff"].forEach((c, i) => goes("ground", wakeArt(c), "lf-ski", beside(buoys, (i - 1) * 22), { secs: 44 + i * 2, at: i * 0.12, turn: true, min: 0.06, scale: 1.5 }));

  // the sea between the shore and the mountains: what sails or leaps there keeps off the track, the islands and the course
  const line = D.track.line.reduce((s, v, i) => ((s.at(-1)?.length === 1 ? s.at(-1).push(v) : s.push([v])), s), []).reduce((s, [dx, dz]) => [...s, s.length ? [s.at(-1)[0] + dx, s.at(-1)[1] + dz] : [dx, dz]], []).map(([x, z]) => [x / 10, z / 10]);
  const course = D.course.gates.map(([x, z]) => [x, z]), cmid = course.reduce((s, p) => [s[0] + p[0] / course.length, s[1] + p[1] / course.length], [0, 0]), creach = Math.max(...course.map((p) => Math.hypot(p[0] - cmid[0], p[1] - cmid[1])));
  const kept = [];
  const water = (x, z, m) => {
    const r = Math.hypot(x - cx, z - cz);
    if (r < 330 + m || r > 588 - m) return false;
    if (Math.hypot(x - D.colosseum.x, z - D.colosseum.z) < D.colosseum.r + 8 + m || Math.hypot(x - D.skate.x, z - D.skate.z) < 60 + m || Math.hypot(x - cmid[0], z - cmid[1]) < creach + m) return false;
    if (Math.hypot(x - cx + 292, z - cz + 300) < 60 + m) return false; // (the compass)
    if (D.track.apron.some(([ax, az]) => Math.hypot(x - ax, z - az) < 40 + m)) return false;
    return line.every(([a, b]) => Math.hypot(a - x, b - z) > 26 + m);
  };
  const find = (n, m, len, apart) => {
    const got = [];
    for (let i = 0; i < 6000 && got.length < n; i++) {
      const a = R() * Math.PI * 2, r = 330 + R() * 258, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (![0, 0.25, 0.5, 0.75, 1].every((f) => water(x + len * f, z, m)) || kept.some(([a2, b2]) => Math.hypot(a2 - x, b2 - z) < apart)) continue;
      got.push([x, z]);
      kept.push([x, z]);
    }
    return got;
  };
  const sails = [C.lime2, C.pink, C.gold, C.cyan, "#ff8a3d"];
  find(7, 12, 60, 90).forEach(([x, z], i) => add("ground", boatArt(sails[i % sails.length]), X(x), Y(z), "lf-boat", { wrap: "lf-sail", inStyle: `--len:${60 * U}px;--d:${46 + i * 3}s;animation-delay:-${(R() * 40).toFixed(1)}s`, len: 60 * U, min: 0.05, scale: 2.6 }));
  find(6, 10, 0, 70).forEach(([x, z]) => add("ground", dolphinArt(), X(x), Y(z), "lf-dolphin", { wrap: "lf-leap", inStyle: `animation-delay:-${(R() * 8).toFixed(1)}s`, reach: 90, min: 0.09, scale: 1.7 }));
  find(34, 6, 0, 34).forEach(([x, z]) => add("ground", glintArt(), X(x), Y(z), "lf-glint", { style: `animation-delay:-${(R() * 5).toFixed(2)}s;animation-duration:${(3.5 + R() * 3).toFixed(2)}s`, min: 0.1, scale: 2.4 }));

  // coin carts on the lanes, tumbleweeds in Bank Street
  const lanes = D.roads.lanes.map((d) => pointsOf(d, 0.1, X, Y)).filter((p) => pathLen(p) > 55 * U), dry = lanes.filter((p) => plan.districtAt(...p[p.length >> 1]) === "treasury"), step = Math.max(1, Math.floor(lanes.length / 11));
  for (let i = 0; i < 11 && i * step < lanes.length; i++) goes("ground", cartArt(), "lf-cart", lanes[i * step], { secs: pathLen(lanes[i * step]) / 40, at: R(), fade: true, min: 0.2 });
  for (let i = 0; i < 2 && dry[i * 3 + 1]; i++) goes("ground", tumbleArt(), "lf-tumble", dry[i * 3 + 1], { secs: pathLen(dry[i * 3 + 1]) / 60, at: R(), fade: true, wrap: "lf-roll", min: 0.3 });

  // friends chatting in front of the palace
  for (let i = 0; i < 9; i++) {
    const a = ((8 + i * 20.5) * Math.PI) / 180, r = 34 + (i % 3) * 3.6, x = X(cx + Math.cos(a) * r), y = Y(cz + Math.sin(a) * r);
    add("ground", crowdArt(i), x, y, "lf-crowd", { min: 0.24, scale: 1.25 });
    if (i % 3 === 2) continue; // (not everyone is talking at once)
    const b = bubbleArt(i % 4);
    add("sky", b, x + 8, y - 26, "lf-chat", { style: `--d:${(6 + R() * 4).toFixed(1)}s;animation-delay:-${(R() * 8).toFixed(1)}s`, pin: true, min: 0.32, scale: 1.25 });
  }
  // reactions popping off the Wall's screen
  const wall = plan.places.wall;
  if (wall) [0, 1, 2].forEach((kind, i) => add("sky", reactArt(kind), wall.x + 37 * wall.scale + (i % 3) * 5 - 4, wall.y - 86 * wall.scale + (i % 2) * 10, "lf-react", { style: `--dx:${(i % 2 ? 1 : -1) * (6 + i * 3)}px;animation-delay:-${(i * 1.5).toFixed(1)}s`, reach: 70, min: 0.4 }));

  // clouds over the sea and the mountains, birds over everything
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + R() * 0.3, r = [640, 980, 1320][i % 3] + R() * 160, x = X(cx + Math.cos(a) * r), y = Y(cz + Math.sin(a) * r), dx = (90 + R() * 90) * U * (i % 2 ? 1 : -1);
    goes("sky", cloudArt(), "lf-cloud", [[x - dx / 2, y], [x + dx / 2, y + (R() - 0.5) * 240]], { secs: 130 + R() * 60, at: R(), swing: true, scale: 6 + R() * 5, min: 0 });
  }
  for (const [x, z, dx, dz] of [[-420, -120, 520, 60], [380, -260, -460, 40], [-300, 330, 520, -60], [420, 120, -420, -70], [-80, -420, 420, 90], [60, 420, -380, -60]])
    goes("sky", birdArt(), "lf-birds", [[X(x), Y(z)], [X(x + dx / 2), Y(z + dz / 2 - 24)], [X(x + dx), Y(z + dz)]], { secs: 44 + R() * 20, at: R(), fade: true, wrap: "lf-flap", min: 0.1, scale: 1.7 });
  return out;
}

// ---------------------------------------------------------------- mount
export function mountLife({ world, cam, before, plan, buildings, labels, badge, onReady }) {
  const layer = (name) => {
    const el = document.createElement("div");
    el.className = `world-life ${name}`;
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const ground = layer("life-ground"), sky = layer("life-sky");
  if (before?.parentNode === cam) cam.insertBefore(ground, before);
  else cam.append(ground);
  cam.append(sky);

  // --- buildings: family colors, anchors, culling boxes ---
  const blds = []; // { id, label, ready }
  for (const [id, el] of Object.entries(buildings)) {
    const cat = CAT_OF[id];
    const famKey = CATEGORIES[cat]?.family;
    const fam = FAMILIES[famKey];
    const B = BUILDINGS[id];
    if (fam) {
      el.dataset.fam = famKey;
      el.style.setProperty("--fam", fam.color);
      el.dataset.cat = cat;
    }
    if (B) {
      el.style.setProperty("--ax", B.anchor[0]);
      el.style.setProperty("--ay", B.anchor[1]);
    }
    const label = labels?.[id];
    if (label && fam) {
      label.dataset.fam = famKey;
      label.style.setProperty("--fam", fam.color);
    }
    if (label) blds.push({ id, el, label, ready: false });
  }

  // --- ready beacons ---
  const ready = () => {
    for (const b of blds) {
      let r = false;
      try { r = Boolean(badge?.(b.id)); } catch {}
      if (r === b.ready) continue;
      b.ready = r;
      b.el.classList.toggle("is-ready", r);
      b.label.classList.toggle("is-ready", r);
      onReady?.(b.id, r);
    }
  };
  ready();
  const readyIv = setInterval(ready, 2000);

  // --- sprites ---
  const sprites = []; // { el, x0, y0, x1, y1 (map box), min, off, make() → Animation, anim }
  for (const o of livesOf(plan)) {
    const a = o.art, sc = o.scale ?? 1, el = document.createElement("div");
    el.className = `lf ${o.cls} off`;
    el.style.cssText = `left:${r1(o.x - a.ax * sc)}px;top:${r1(o.y - a.ay * sc)}px;width:${r1(a.w * sc)}px;height:${r1(a.h * sc)}px;${o.turn || o.pin ? `transform-origin:${r1(a.ax * sc)}px ${r1(a.ay * sc)}px;` : ""}${o.style ?? ""}`;
    el.innerHTML = o.wrap ? `<div class="lf-in ${o.wrap}" style="${o.inStyle ?? ""}">${a.svg}</div>` : a.svg;
    (o.layer === "sky" ? sky : ground).append(el);
    const xs = (o.path ?? [[o.x, o.y]]).map((p) => p[0]), ys = (o.path ?? [[o.x, o.y]]).map((p) => p[1]), m = Math.max(a.w, a.h) * sc + (o.reach ?? 0);
    const s = { el, x0: Math.min(...xs) - m, y0: Math.min(...ys) - m, x1: Math.max(...xs) + m + (o.len ?? 0), y1: Math.max(...ys) + m, min: o.min ?? 0, off: true };
    if (o.path) s.make = () => el.animate(framesOf(o), { duration: o.secs * 1000, delay: -o.at * o.secs * 1000, iterations: Infinity, direction: o.swing ? "alternate" : "normal", easing: o.swing ? "ease-in-out" : "linear" });
    sprites.push(s);
  }

  // --- Sendy's fly-bys: now and then he rockets across the view, trailing lime sparks ---
  let view = { ox: 0, oy: 0, z: 1, vw: 0, vh: 0 };
  let flyT = 0;
  const flyAt = () => 25000 + Math.random() * 35000;
  function flyby() {
    clearTimeout(flyT);
    flyT = setTimeout(flyby, flyAt());
    if (reduced() || document.hidden || !world.isConnected || !view.vw) return;
    const { ox, oy, z, vw, vh } = view;
    const wx0 = -ox / z, wy0 = -oy / z, ww = vw / z, wh = vh / z;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const a = sendyArt(), t = trailArt();
    const yA = wy0 + wh * (0.18 + Math.random() * 0.3), yB = wy0 + wh * (0.12 + Math.random() * 0.35);
    const sc = Math.max(1.15, 1.1 / z), off = 80 * sc; // he stays about 60 px on screen at every zoom
    const xA = dir > 0 ? wx0 - off : wx0 + ww + off, xB = dir > 0 ? wx0 + ww + off : wx0 - off;
    const steps = 9, arc = wh * 0.12;
    const at = (i) => { const u = i / steps; return [xA + (xB - xA) * u, yA + (yB - yA) * u - Math.sin(u * Math.PI) * arc + Math.sin(u * Math.PI * 4) * 10 * sc]; };
    const dur = 6500;
    const mk = (art2, cls, delay, extra) => {
      const el = document.createElement("div");
      el.className = `lf ${cls}`;
      el.style.cssText = `left:${r1(xA - art2.ax)}px;top:${r1(yA - art2.ay)}px;width:${art2.w}px;height:${art2.h}px`;
      el.innerHTML = art2.svg;
      sky.append(el);
      const frames = Array.from({ length: steps + 1 }, (_, i) => {
        const [x, y] = at(i);
        return { transform: `translate(${r1(x - xA)}px, ${r1(y - yA)}px) rotate(${dir * (12 + 8 * Math.sin((i / steps) * Math.PI * 4))}deg) scale(${extra?.(i) ?? sc}) scaleX(${-dir})` };
      });
      const an = el.animate(frames, { duration: dur, delay, easing: "linear", fill: "both" });
      an.onfinish = an.oncancel = () => el.remove();
      return an;
    };
    for (let i = 3; i >= 1; i--) mk(t, "lf-trail", i * 110, () => sc * (1 - i * 0.18));
    mk(a, "lf-sendy", 0);
  }
  flyT = setTimeout(flyby, 4500 + Math.random() * 4000);

  // --- a sprite's Web Animation starts the first time it's in view, and rests while it isn't ---
  const run = (s) => {
    if (!s.make || reduced()) return;
    if (s.anim) s.off ? s.anim.pause() : s.anim.play();
    else if (!s.off) s.anim = s.make();
  };
  const onMotion = () => {
    const r = reduced();
    for (const s of sprites) {
      if (r && s.anim) { s.anim.cancel(); s.anim = null; }
      else run(s);
    }
  };
  const motionWatch = new MutationObserver(onMotion); // the game's own switch (html.motion-off)
  motionWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const motionQuery = matchMedia("(prefers-reduced-motion: reduce)"); // and the system's
  motionQuery.addEventListener?.("change", onMotion);

  // --- culling and level of detail, from the camera ---
  let lod = "";
  return {
    view(ox, oy, z, vw, vh) {
      view = { ox, oy, z, vw, vh };
      const m = 140; // keep things just outside the view running, so nothing pops in
      for (const s of sprites) {
        const off = z < s.min || ox + s.x1 * z < -m || oy + s.y1 * z < -m || ox + s.x0 * z > vw + m || oy + s.y0 * z > vh + m;
        if (off !== s.off) {
          s.off = off;
          s.el.classList.toggle("off", off);
          run(s);
        }
      }
      const l = z < 0.4 ? "far" : z < 1.05 ? "mid" : "near";
      if (l !== lod) {
        lod = l;
        world.dataset.lod = l;
      }
    },
    destroy() {
      clearInterval(readyIv);
      clearTimeout(flyT);
      motionWatch.disconnect();
      motionQuery.removeEventListener?.("change", onMotion);
      for (const s of sprites) s.anim?.cancel();
      ground.remove();
      sky.remove();
    },
  };
}
/** The keyframes of a sprite that goes along its path: evenly fast, turned the way it goes, faded in and out at the ends. */
function framesOf(o) {
  const pts = o.path, total = pathLen(pts) || 1, [x0, y0] = pts[0];
  let gone = 0, turn = 0;
  return pts.map((p, i) => {
    if (i) gone += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], f = { offset: Math.min(1, gone / total) };
    let way = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (i) while (way - turn > Math.PI) way -= 2 * Math.PI;
    if (i) while (way - turn < -Math.PI) way += 2 * Math.PI;
    turn = way;
    f.transform = `translate(${r1(p[0] - x0)}px, ${r1(p[1] - y0)}px)${o.turn ? ` rotate(${way.toFixed(3)}rad)` : o.face && b[0] < a[0] ? " scaleX(-1)" : o.face ? " scaleX(1)" : ""}`;
    if (o.fade) f.opacity = i && i < pts.length - 1 ? 1 : 0;
    return f;
  });
}
