// Send Royale Arenas: the maps' building kit (pure, shared by the page and the match server). A map is written in metres
// as walls, rooms, floors, stairs and cover, centred on (0, 0) with the ground at y 0, and comes out as plain boxes
// (axis-aligned: [x0, z0, x1, z1, y0, y1, mat]), upright posts, and its marks: both sides' spawns (side 0 west, side 1
// east), the free-for-all spawns, the charge's sites A and B, the flags A B C, the hills in their order, the flag bases,
// lights and the page's own dressing (props that stop nothing).
//
//   const K = kit({ id, name, size: [w, d], look })
//   K.box(x0, z0, x1, z1, y0, y1, mat)       a raw box
//   K.wall(x0, z0, x1, z1, { h, t, y0, mat, gaps: [[from, to, top?, sill?]] })   along x or z; gaps measured from its start
//   K.room(x0, z0, x1, z1, { h, t, mat, roof, doors: { x0: [[a, b]], z1: … }, windows: { … } })   four walls and a roof
//   K.floor(x0, z0, x1, z1, y, { t, mat })   a slab, its top at y
//   K.stairs(x, z, dir, { w, from, to })     steps from (x, z) (the foot of the flight's middle) toward dir "+x" "-x" "+z" "-z"
//   K.crate / barrel / container / car / sandbags / pillar / column / tree / lamp / bench / low  cover and props
//   K.spawn(side, x, z, yaw) · K.site(name, x, z, r) · K.flag(name, x, z) · K.hill(x, z, r) · K.base(side, x, z) · K.lane(x, z)
//   K.both(fn)                               fn(K), then fn again mirrored east to west (sides swap)
//   K.done()                                 the map: { id, name, size, look, boxes, posts, marks }
export const MATS = [
  "concrete", "plaster", "sandstone", "ochre", "terracotta", "brick", "stone", "cobble", "tile", "asphalt",
  "sand", "dirt", "grass", "snow", "wood", "planks", "crate", "steel", "red", "blue",
  "green", "yellow", "rust", "glass", "sandbag", "marble", "crystal", "gold", "carpet", "office",
  "rubber", "white", "paint", "ice", "gravel", "moss", "darkwood", "copper", "black", "orange",
  "none", // (a box that stops you but isn't drawn: under a shape that's only drawn, royale/pois.js)
];
export const MAT = Object.fromEntries(MATS.map((m, i) => [m, i]));
export const STEP = 0.3, TREAD = 0.45; // a stair's rise and depth (the Universe's step is 0.55: player.js TUNE)

export function kit({ id, name, size, look = {}, blurb = "" }) {
  const boxes = [], posts = [];
  const marks = { spawns: { 0: [], 1: [], ffa: [] }, sites: {}, flags: {}, hills: [], bases: {}, lanes: [], lights: [], props: [], palace: [], loot: [], chests: [], rides: [], pads: [], shapes: [], openings: [], flights: [], rooms: [], cars: [], containers: [] }; // (the last five: what the page trims, trim.js)
  let flip = false;
  const fx = (x) => (flip ? -x : x);
  const side = (s) => (flip && (s === 0 || s === 1) ? 1 - s : s);
  const m = (mat) => {
    const i = typeof mat === "number" ? mat : MAT[mat];
    if (i == null) throw new Error(`arena ${id}: no material "${mat}"`);
    return i;
  };
  const K = {
    size,
    box(x0, z0, x1, z1, y0, y1, mat = "concrete") {
      let a = fx(x0), b = fx(x1);
      if (a > b) [a, b] = [b, a];
      const [c, d] = z0 < z1 ? [z0, z1] : [z1, z0];
      if (b - a < 0.02 || d - c < 0.02 || y1 - y0 < 0.02) return K;
      boxes.push([r3(a), r3(c), r3(b), r3(d), r3(y0), r3(y1), m(mat)]);
      return K;
    },
    /** A straight wall along x (x0 → x1, at z0) or z (z0 → z1, at x0), centred on that line, with door and window gaps. */
    wall(x0, z0, x1, z1, { h = 3.2, t = 0.3, y0 = 0, mat = "plaster", gaps = [] } = {}) {
      const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0), len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
      const s0 = alongX ? Math.min(x0, x1) : Math.min(z0, z1), c = alongX ? z0 : x0;
      const seg = (a, b, ya, yb) => (alongX ? K.box(s0 + a, c - t / 2, s0 + b, c + t / 2, y0 + ya, y0 + yb, mat) : K.box(c - t / 2, s0 + a, c + t / 2, s0 + b, y0 + ya, y0 + yb, mat));
      let at = 0;
      for (const [a, b, top = 2.4, sill = 0] of [...gaps].sort((p, q) => p[0] - q[0])) {
        seg(at, a, 0, h);
        if (top < h) marks.openings.push({ x: fx(alongX ? s0 + (a + b) / 2 : c), z: alongX ? c : s0 + (a + b) / 2, alongX, w: b - a, y: y0, sill, top, t, mat });
        if (sill > 0) seg(a, b, 0, sill);
        if (top < h) seg(a, b, top, h);
        at = b;
      }
      seg(at, len, 0, h);
      return K;
    },
    /** Four walls (doors and windows by side: x0 x1 z0 z1, measured from that side's low end) and a roof you can stand on. */
    room(x0, z0, x1, z1, { h = 3.2, t = 0.3, y0 = 0, mat = "plaster", roof = true, roofMat = "concrete", doors = {}, windows = {} } = {}) {
      const g = (k) => [...(doors[k] ?? []), ...(windows[k] ?? []).map(([a, b, top = 2.1, sill = 1.0]) => [a, b, top, sill])];
      K.wall(x0, z0, x1, z0, { h, t, y0, mat, gaps: g("z0") });
      K.wall(x0, z1, x1, z1, { h, t, y0, mat, gaps: g("z1") });
      K.wall(x0, z0 + t / 2, x0, z1 - t / 2, { h, t, y0, mat, gaps: g("x0").map(([a, b, ...r]) => [a - t / 2, b - t / 2, ...r]) });
      K.wall(x1, z0 + t / 2, x1, z1 - t / 2, { h, t, y0, mat, gaps: g("x1").map(([a, b, ...r]) => [a - t / 2, b - t / 2, ...r]) });
      marks.rooms.push({ x0: Math.min(fx(x0), fx(x1)), z0, x1: Math.max(fx(x0), fx(x1)), z1, y: y0, h, t, mat, roof });
      if (roof) K.floor(x0 - t / 2, z0 - t / 2, x1 + t / 2, z1 + t / 2, y0 + h + 0.25, { mat: roofMat, t: 0.25 });
      return K;
    },
    floor(x0, z0, x1, z1, y, { t = 0.25, mat = "concrete" } = {}) {
      return K.box(x0, z0, x1, z1, y - t, y, mat);
    },
    /** A flight of solid steps (STEP rise, TREAD deep) from (x, z), the middle of its foot, rising from `from` to `to`. */
    stairs(x, z, dir, { w = 1.6, from = 0, to = 3.2, mat = "concrete" } = {}) {
      const n = Math.ceil((to - from) / STEP - 1e-6), sx = dir === "+x" ? 1 : dir === "-x" ? -1 : 0, sz = dir === "+z" ? 1 : dir === "-z" ? -1 : 0;
      for (let i = 0; i < n; i++) {
        const a = i * TREAD, b = (i + 1) * TREAD, top = Math.min(to, from + (i + 1) * STEP);
        if (sx) K.box(x + sx * a, z - w / 2, x + sx * b, z + w / 2, from, top, mat);
        else K.box(x - w / 2, z + sz * a, x + w / 2, z + sz * b, from, top, mat);
      }
      marks.flights.push({ x: fx(x), z, sx: flip ? -sx : sx, sz, w, from, to, n, mat });
      return K;
    },
    /** How long a flight from → to runs (m). */
    run: (from, to) => Math.ceil((to - from) / STEP - 1e-6) * TREAD,
    post(x, z, r, y0, y1, mat = "steel") {
      posts.push([r3(fx(x)), r3(z), r3(r), r3(y0), r3(y1), m(mat)]);
      return K;
    },
    /* ---------- cover and props, at real sizes ---------- */
    crate(x, z, s = 1.2, { y = 0, h = s, mat = "crate" } = {}) { return K.box(x - s / 2, z - s / 2, x + s / 2, z + s / 2, y, y + h, mat); },
    /** A stack: a 2 × 2 of crates with one on top (the classic climb). */
    stack(x, z, s = 1.2) { K.crate(x - s / 2, z - s / 2, s); K.crate(x + s / 2, z - s / 2, s); K.crate(x - s / 2, z + s / 2, s); K.crate(x + s / 2, z + s / 2, s); return K.crate(x, z, s, { y: s }); },
    barrel(x, z, { mat = "blue", y = 0 } = {}) { return K.post(x, z, 0.3, y, y + 0.9, mat); },
    /** A shipping container (6.1 × 2.44 × 2.6 m), along x (rot 0) or z (rot 1); stacked with y. */
    container(x, z, rot = 0, mat = "red", { y = 0, len = 6.1 } = {}) {
      const [hx, hz] = rot ? [1.22, len / 2] : [len / 2, 1.22];
      marks.containers.push({ x: fx(x), z, y, rot, len, mat, at: boxes.length });
      return K.box(x - hx, z - hz, x + hx, z + hz, y, y + 2.6, mat);
    },
    car(x, z, rot = 0, mat = "paint") {
      const [hx, hz] = rot ? [0.9, 2.25] : [2.25, 0.9], [cx, cz] = rot ? [0.8, 1.1] : [1.1, 0.8];
      marks.cars.push({ k: "car", x: fx(x), z, rot, flip, mat, at: boxes.length });
      K.box(x - hx, z - hz, x + hx, z + hz, 0.25, 0.95, mat);
      K.box(x - cx, z - cz, x + cx, z + cz, 0.95, 1.45, "glass");
      marks.props.push({ k: "wheels", x: fx(x), z, rot, flip });
      return K;
    },
    truck(x, z, rot = 0, mat = "white") {
      const [hx, hz] = rot ? [1.25, 4] : [4, 1.25];
      marks.cars.push({ k: "truck", x: fx(x), z, rot, flip, mat, at: boxes.length });
      K.box(x - hx, z - hz, x + hx, z + hz, 0.5, 3.4, mat);
      marks.props.push({ k: "wheels", x: fx(x), z, rot, flip, big: true });
      return K;
    },
    sandbags(x0, z0, x1, z1, h = 1.0) { return K.wall(x0, z0, x1, z1, { h, t: 0.7, mat: "sandbag" }); },
    /** Waist-high cover: a low wall you can shoot over and jump onto. */
    low(x0, z0, x1, z1, { h = 1.05, t = 0.4, y0 = 0, mat = "concrete" } = {}) { return K.wall(x0, z0, x1, z1, { h, t, y0, mat }); },
    pillar(x, z, s = 0.6, h = 3.2, mat = "concrete", y = 0) { return K.box(x - s / 2, z - s / 2, x + s / 2, z + s / 2, y, y + h, mat); },
    column(x, z, r = 0.3, h = 3.2, mat = "marble", y = 0) { return K.post(x, z, r, y, y + h, mat); },
    tree(x, z, { kind = "palm", h = 6 } = {}) { marks.props.push({ k: "tree", kind, x: fx(x), z, h }); return K.post(x, z, 0.25, 0, h * 0.7, "wood"); },
    lamp(x, z, { h = 4, color = "#ffd9a0", y = 0 } = {}) { K.post(x, z, 0.08, y, y + h, "black"); marks.lights.push({ x: fx(x), y: y + h, z, color }); return K; },
    light(x, y, z, color = "#ffd9a0", i = 1) { marks.lights.push({ x: fx(x), y, z, color, i }); return K; },
    bench(x, z, rot = 0) { const [hx, hz] = rot ? [0.25, 0.9] : [0.9, 0.25]; return K.box(x - hx, z - hz, x + hx, z + hz, 0, 0.45, "darkwood"); },
    /** The page's own dressing (stops nothing): an awning's cloth, a sign, rain, string lights… */
    prop(k, x, z, o = {}) { marks.props.push({ k, x: fx(x), z, flip, ...o }); return K; },
    /** The touch of the Crystal Palace this map carries (the page builds it from the Palace's own kit). */
    palace(k, x, z, o = {}) { marks.palace.push({ k, x: fx(x), z, ...o }); return K; },
    /* ---------- the marks ---------- */
    spawn(s, x, z, yaw = 0) { marks.spawns[side(s)].push([r3(fx(x)), r3(z), r3(flip ? -yaw : yaw)]); return K; },
    site(n, x, z, r = 4) { marks.sites[n] = [fx(x), z, r]; return K; },
    flag(n, x, z) { marks.flags[n] = [fx(x), z]; return K; },
    hill(x, z, r = 5) { marks.hills.push([fx(x), z, r]); return K; },
    base(s, x, z) { marks.bases[side(s)] = [fx(x), z]; return K; },
    /** A lane's middle (the bots cross the map by one of them, a life's choice, not always the shortest way). */
    lane(x, z) { marks.lanes.push([fx(x), z]); return K; },
    /* ---------- Send Royale's places on the island (royale/pois.js): what lies there, and what's only to look at ---------- */
    loot(x, z, y = 0) { marks.loot.push([r3(fx(x)), r3(z), r3(y)]); return K; },
    chest(x, z, y = 0, ry = 0) { marks.chests.push([r3(fx(x)), r3(z), r3(y), r3(ry)]); return K; },
    ride(kind, x, z, yaw = 0) { marks.rides.push([kind, r3(fx(x)), r3(z), r3(yaw)]); return K; },
    /** A launch pad: step on it and it throws you up (up m/s), and fwd m/s toward yaw. */
    pad(x, z, { y = 0, up = 18, fwd = 0, yaw = 0, r = 1.3 } = {}) { marks.pads.push({ x: r3(fx(x)), z: r3(z), y: r3(y), up, fwd, yaw, r }); return K; },
    /** Something only to look at (it stops nothing: give it a box or a post of its own where it should): royale/poi3d.js
     *  draws it. kind: sphere { r } | cone { r, h } | cyl { r, h } | torus { R, t } | box { w, h, d } | wheel { R, n } |
     *  blades { R } | dish { r } | glow { r }; color or mat; rot: [x, y, z]; spin: rad/s about `axis`. */
    shape(kind, x, y, z, o = {}) { marks.shapes.push({ kind, x: r3(fx(x)), y: r3(y), z: r3(z), ...o }); return K; },
    both(fn) { flip = false; fn(K); flip = true; fn(K); flip = false; return K; },
    /** The edge: walls round the whole map, tall enough that nobody leaves it. */
    edge({ h = 8, mat = "concrete", t = 1 } = {}) {
      const [w, d] = size;
      K.box(-w / 2 - t, -d / 2 - t, w / 2 + t, -d / 2, 0, h, mat);
      K.box(-w / 2 - t, d / 2, w / 2 + t, d / 2 + t, 0, h, mat);
      K.box(-w / 2 - t, -d / 2, -w / 2, d / 2, 0, h, mat);
      K.box(w / 2, -d / 2, w / 2 + t, d / 2, 0, h, mat);
      return K;
    },
    done: () => ({ id, name, blurb, size, look, boxes, posts, marks }),
  };
  return K;
}
const r3 = (v) => Math.round(v * 1000) / 1000;
