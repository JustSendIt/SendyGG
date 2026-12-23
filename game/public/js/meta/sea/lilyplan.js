// Lily pads on the sea round the islands (the owner, 2026-12-05: "Make lily pads on the water that has frog NPC that
// swim around and hop on and around them, when a user hops on a lily pad let them bounce upwards similar to bouncing on
// a cloud or a mushroom. Make a few lily pad paths that connect parts of the island that users can hop across to the
// other island. Don't replace any bridges, make a few new paths."). Pure maths (no three.js, no DOM): sea/lilies.js
// draws what this plans, and the tests run it in Node.
//
// - Paths: a few crossings between two islands (Sendy Universe's) or two districts (the Crystal Palace's) where no
//   bridge is, each a line of giant stepping pads a walk's bounce carries you along (LILY.step apart), from one shore
//   to the other: off an island's rim, or in the Crystal Palace from the sand where its beach meets the water
//   (layout.groundAt). CROSSINGS says which two and roughly where; fitCrossing finds the narrowest water there.
// - Clusters: small pads in sheltered water near the shores (the lagoons between the islands, the bays), and a few beside
//   each path. Some carry a water lily's flower.
// - Frogs: a couple on each path and one or two in each cluster, at home among their own group's pads.
//
// Every pad is a trampoline, like a cloud (player.js hooks.pad): falling onto its top throws you back up, as fast as
// the fall earned (cloudsky.js bounceSpeed over LILY.bounce), higher with jump held or after a ground-pound. Its top
// rides the waves (LILY.top over the water). The fastest bounce stays under the server's climb limit (world.mjs
// LIMITS.maxRise, 30 m/s), so no server rule is needed: the mushroom quirk's 25.5 m/s is let through the same way.
import { hash01, rng, segDist } from "../layout.js";
import { WATER_Y } from "../waves.js";
import { bounceSpeed, apexOf } from "../cloudsky.js";

export const LILY = {
  bounce: { min: 12.5, max: 21, keep: 0.85, pump: 4.5, pound: 6 }, // m/s up off a pad (cloudsky.js bounceSpeed): 3 m left alone, 8.5 at most
  rim: 15, // m/s at least off a path's end pad under an island's rim (2.2 m up from the water: 4.3 m up, over it and ashore)
  top: 0.1, // m: a pad's top over the water under it (riding a little high: the drawn sea's grid is coarser than its waves)
  grace: 0.2, // m past its rim your feet still come down on it
  below: 3, // m round a pad: a fall from a bounce onto it is a bounce again, never a float
  pathR: [1.2, 1.45], // m: a path's giant stepping pads, upturned rims and all
  step: 3.7, // m from one path pad's middle to the next: a little under what a walk's bounce carries you (4 m: you steer
  stepMax: 4, // back onto it in the air; never short of it), a little over half a run's (7.6 m: a runner takes every other)
  wiggle: 0.5, // m a path's pads stand off its line, either side
  deep: 0.3, // m of water at least over a beach's sand under a pad's middle (half that under its rim): the Crystal Palace's
  // lagoons are shallow (a canal's middle is wading depth); in a trough a pad there rests on the sand (`floor`)
  rock: 1, // m a pad keeps off an island's rock (its top slab's bevel bulges 0.6 m out at the waterline)
  clear: { bridge: 12, keepOut: 8, course: 20, beach: 200 }, // m: off every bridge, Send Sports' stadiums, the jet ski course, Sendy Beach's sand
  clusterR: [0.45, 0.95], // m: a cluster's pads
  fringe: 3, // small pads beside each path
  flower: 0.4, // of the small pads carry a flower
  minPads: 3, // a path is at least this many pads
  frogsPerPath: 2,
  near: 7.5, // m: a frog hops between pads of its own group this close
};
const TAU = Math.PI * 2;

/**
 * The crossings: two islands (Sendy Universe's, layout.js) or two districts (the Crystal Palace's, layout-spiral.js)
 * and about where between them, by the layout's `kind` (pull: how hard the aim holds the line against a shorter one;
 * the Crystal Palace's moved round 15° and out with its bigger buildings, 2026-12-06). None is where a bridge is (lilies.test.mjs keeps them LILY.clear
 * off every bridge), and the islands' own bridges stay as they are.
 */
export const CROSSINGS = {
  islands: [
    { id: "town-kingdom", name: "Kingdom Hop", from: "town", to: "kingdom", aim: [-63, -27] },
    { id: "town-frontier", name: "Frontier Hop", from: "town", to: "frontier", aim: [-35, 90] },
    { id: "town-valley", name: "Valley Hop", from: "town", to: "valley", aim: [63, -15] },
    { id: "valley-sendlings", name: "Sendling Hop", from: "valley", to: "sendlings", aim: [153, -120] },
  ],
  spiral: [], // (Sendy Universe is one land since 2026-12-06: no water between its districts to hop across, only the
  // clusters off its shore)
};
/** How many clusters of small pads each kind of world gets. */
const CLUSTERS = { islands: 9, spiral: 10 };

/**
 * How fast a pad throws you back up (m/s), after a fall of fallH m; held: jump held at the touchdown; pound: a ground-pound;
 * rim: it's a path's end pad under an island's rim (pads[i].rim).
 */
const RIM_B = { ...LILY.bounce, min: LILY.rim };
export const padBounce = (fallH, held = false, pound = false, rim = false) => bounceSpeed(rim ? RIM_B : LILY.bounce, fallH, held, pound, 26);

/**
 * How far a bounce at v m/s carries you across at hs m/s, landing back at the height it left (player.js: gravity 26 on
 * the way up, × 1.55 coming down; a bounce has no short-hop cut).
 */
export function bounceReach(v, hs, gravity = 26, fallMul = 1.55) {
  return hs * (v / gravity + Math.sqrt((2 * apexOf(v, gravity)) / (gravity * fallMul)));
}

/** The islands' field at its smallest: metres to the nearest island's edge (< 0 on one). */
export const fieldMinOf = (layout) => (x, z) => {
  let f = 99;
  for (const r of layout.regionIds) f = Math.min(f, layout.field(r, x, z));
  return f;
};

/** What a pad must keep clear of, past the islands: the stadiums, the jet ski course, Sendy Beach. */
export function keepOutsOf({ stadiums = [], course = null, beach = null } = {}) {
  const circles = stadiums.map((s) => [s.at[0], s.at[1], s.R + LILY.clear.keepOut]);
  let box = null;
  if (course) {
    const xs = [...course.gates.map((g) => g.x), ...(course.ramps ?? []).map((r) => r.x)], zs = [...course.gates.map((g) => g.z), ...(course.ramps ?? []).map((r) => r.z)];
    const m = LILY.clear.course + 16;
    box = [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m];
  }
  const ring = beach ? { c: beach.c ?? [12, -4], r: beach.r - LILY.clear.beach } : null;
  /** True when a pad of radius r at (x, z) is clear of them all. */
  return (x, z, r = 0) => {
    for (const [cx, cz, R] of circles) if (Math.hypot(x - cx, z - cz) < R + r) return false;
    if (box && x + r > box[0] && x - r < box[2] && z + r > box[1] && z - r < box[3]) return false;
    if (ring && Math.hypot(x - ring.c[0], z - ring.c[1]) + r > ring.r) return false;
    return true;
  };
}

/**
 * Plans the lily pads for a layout (layout.js or layout-spiral.js). keepOut(x, z, r) → true when clear (keepOutsOf).
 * Returns { pads, paths, groups, frogs }:
 *   pads[i]   { i, x, z, r, ry, kind: "path" | "fringe" | "cluster", group, flower: { dx, dz, s, tint } | null, floor, rim }
 *             (floor: the sand under it, or -Infinity: padTop; rim: a path's end pad under an island's rim: padBounce)
 *   paths[k]  { id, name, from, to, pads: [i…], a: { x, z, y }, b: { x, z, y } }: a, b where you jump on and come ashore
 *   groups[g] { id, pads: [i…], nb: { i: [j…] } }: a frog hops between a group's pads LILY.near apart
 *   frogs[f]  { group, pad, size, tint }
 */
export function planLilies(layout, { keepOut = () => true } = {}) {
  const kind = layout.kind === "spiral" ? "spiral" : "islands";
  const fmin = fieldMinOf(layout);
  const beachy = typeof layout.groundAt === "function";
  const bridges = layout.bridges ?? [];
  const bridgeGap = (x, z) => {
    let d = Infinity;
    for (const b of bridges) d = Math.min(d, segDist(x, z, b.ax, b.az, b.bx, b.bz) - b.width / 2);
    return d;
  };
  /** A pad of radius r at (x, z) floats on open water: off the rock, over enough water, clear of bridges and keep-outs. */
  const padOk = (x, z, r, bridge = LILY.clear.bridge) => {
    if (!keepOut(x, z, r) || bridgeGap(x, z) < r + bridge) return false;
    if (fmin(x, z) < (beachy ? 0.5 : r + LILY.rock)) return false;
    if (beachy && layout.groundAt(x, z) > WATER_Y - LILY.deep) return false;
    for (let k = 0; k < 8; k++) {
      const px = x + Math.cos((k / 8) * TAU) * r, pz = z + Math.sin((k / 8) * TAU) * r;
      if (fmin(px, pz) < (beachy ? 0.2 : LILY.rock)) return false;
      if (beachy && layout.groundAt(px, pz) > WATER_Y - LILY.deep * 0.5) return false;
    }
    return true;
  };
  /** The highest sand under a pad (its middle and rim), or -Infinity: in a trough it rests there, never under it. */
  const floorOf = (x, z, r) => {
    if (!beachy) return -Infinity;
    let y = layout.groundAt(x, z);
    for (let k = 0; k < 8; k++) y = Math.max(y, layout.groundAt(x + Math.cos((k / 8) * TAU) * r, z + Math.sin((k / 8) * TAU) * r));
    return y;
  };
  const pads = [], paths = [], groups = [];
  const addPad = (p) => {
    p.i = pads.length;
    pads.push(p);
    return p.i;
  };
  const apart = (x, z, r, gap, list = pads) => list.every((q) => Math.hypot(q.x - x, q.z - z) >= q.r + r + gap);

  // --- the paths ---------------------------------------------------------------------------------------------------
  for (const c of CROSSINGS[kind]) {
    const fit = fitCrossing(layout, c, { fmin, padOk, bridgeGap, keepOut, beachy });
    if (!fit) continue;
    const g = { id: `path:${c.id}`, pads: [], nb: {} };
    const ids = [];
    for (const q of fit.pads) ids.push(addPad({ x: q.x, z: q.z, r: q.r, ry: q.ry, kind: "path", group: groups.length, path: c.id, flower: null, floor: floorOf(q.x, q.z, q.r), rim: false }));
    // the end pads under an island's rim (not a beach's sand at the water) throw you up over it
    if (fit.a.y > WATER_Y + 1) pads[ids[0]].rim = true;
    if (fit.b.y > WATER_Y + 1) pads[ids.at(-1)].rim = true;
    g.pads.push(...ids);
    paths.push({ id: c.id, name: c.name, from: c.from, to: c.to, pads: ids, a: fit.a, b: fit.b });
    // a few small pads beside it, either side, off the hop line
    const rr = rng(Math.floor(hash01(`lily:fringe:${c.id}`) * 1e9));
    for (let k = 0, made = 0; k < 60 && made < LILY.fringe; k++) {
      const at = pads[ids[Math.floor(rr() * ids.length)]];
      const ux = fit.ux, uz = fit.uz, side = rr() < 0.5 ? -1 : 1, lat = 2.4 + rr() * 1.4, along = (rr() - 0.5) * 3;
      const r = LILY.clusterR[0] + rr() * (LILY.clusterR[1] - LILY.clusterR[0]) * 0.8;
      const x = at.x - uz * side * (lat + at.r) + ux * along, z = at.z + ux * side * (lat + at.r) + uz * along;
      if (!padOk(x, z, r) || !apart(x, z, r, 0.6)) continue;
      g.pads.push(addPad({ x, z, r, ry: rr() * TAU, kind: "fringe", group: groups.length, flower: flowerOf(rr, r), floor: floorOf(x, z, r) }));
      made++;
    }
    groups.push(g);
  }

  // --- the clusters: in sheltered water near the shores, apart from each other, the paths and the bridges -------------
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const cands = [];
  for (let z = bz0 - 24; z <= bz1 + 24; z += 6)
    for (let x = bx0 - 24; x <= bx1 + 24; x += 6) {
      const f = fmin(x, z);
      if (f < (beachy ? 4 : 5) || f > 22 || !padOk(x, z, 3.5, 16)) continue;
      if (pads.some((p) => Math.hypot(p.x - x, p.z - z) < 14)) continue;
      // shelter: of 8 ways round, how many meet land within 45 m (a lagoon's water is calm)
      let s = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        for (let d = 4; d <= 45; d += 4)
          if (fmin(x + Math.cos(a) * d, z + Math.sin(a) * d) < 0) {
            s++;
            break;
          }
      }
      cands.push({ x, z, s: s + hash01(`lily:${x},${z}`) * 0.5 });
    }
  cands.sort((p, q) => q.s - p.s);
  const centres = [];
  for (const c of cands) {
    if (centres.length >= CLUSTERS[kind]) break;
    if (centres.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 42)) continue;
    centres.push(c);
  }
  for (const c of centres) {
    const rr = rng(Math.floor(hash01(`lily:cluster:${Math.round(c.x)},${Math.round(c.z)}`) * 1e9));
    const g = { id: `cluster:${Math.round(c.x)},${Math.round(c.z)}`, pads: [], nb: {} };
    const want = 6 + Math.floor(rr() * 6);
    for (let k = 0; k < 160 && g.pads.length < want; k++) {
      const a = rr() * TAU, d = Math.sqrt(rr()) * 6;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      const r = LILY.clusterR[0] + rr() * (LILY.clusterR[1] - LILY.clusterR[0]);
      if (!padOk(x, z, r) || !apart(x, z, r, 0.15)) continue;
      g.pads.push(addPad({ x, z, r, ry: rr() * TAU, kind: "cluster", group: groups.length, flower: flowerOf(rr, r), floor: floorOf(x, z, r) }));
    }
    if (g.pads.length >= 3) groups.push(g);
    else for (const i of g.pads) pads[i].group = -1; // (too few to be a home: just pads)
  }

  // --- each group's neighbours, and its frogs --------------------------------------------------------------------------
  const frogs = [];
  groups.forEach((g, gi) => {
    for (const i of g.pads) g.nb[i] = g.pads.filter((j) => j !== i && Math.hypot(pads[j].x - pads[i].x, pads[j].z - pads[i].z) < LILY.near + pads[i].r + pads[j].r - 2.4);
    const rr = rng(Math.floor(hash01(`lily:frogs:${g.id}`) * 1e9));
    const n = g.id.startsWith("path:") ? LILY.frogsPerPath : 1 + (rr() < 0.55 ? 1 : 0);
    const taken = new Set();
    for (let k = 0; k < n; k++) {
      let pad = g.pads[Math.floor(rr() * g.pads.length)];
      for (let t = 0; t < 6 && taken.has(pad); t++) pad = g.pads[Math.floor(rr() * g.pads.length)];
      taken.add(pad);
      frogs.push({ group: gi, pad, size: 0.85 + rr() * 0.35, tint: Math.floor(rr() * 4) });
    }
  });
  return { kind, pads, paths, groups, frogs };
}

/** A water lily's flower on a small pad (or none): where on it, how big, which of the tints. */
function flowerOf(rr, r) {
  if (rr() > LILY.flower) return null;
  const a = rr() * TAU, d = r * (0.2 + rr() * 0.3);
  return { dx: Math.cos(a) * d, dz: Math.sin(a) * d, s: 0.75 + rr() * 0.45, tint: Math.floor(rr() * 3) };
}

/**
 * Fits crossing c ({ from, to, aim }) to the layout: the narrowest water between the two shores near `aim`, over open
 * water all the way (no third island under it) and clear of every bridge, then a line of stepping pads across it.
 * Returns { pads: [{ x, z, r, ry }], a, b, ux, uz } or null.
 */
export function fitCrossing(layout, c, { fmin, padOk, bridgeGap, keepOut, beachy }) {
  const { field } = layout;
  if (!layout.islands[c.from] || !layout.islands[c.to]) return null;
  const [ax0, az0] = c.aim;
  // shore points of each near the aim (every 2 m)
  const shore = (r) => {
    const out = [];
    for (let z = az0 - 46; z <= az0 + 46; z += 2)
      for (let x = ax0 - 46; x <= ax0 + 46; x += 2) {
        const f = field(r, x, z);
        if (f > -1 && f <= 1) out.push([x, z]);
      }
    return out;
  };
  const A = shore(c.from), B = shore(c.to);
  const lines = [];
  for (const [x0, z0] of A)
    for (const [x1, z1] of B) {
      const d = Math.hypot(x1 - x0, z1 - z0);
      if (d < 6 || d > 52) continue;
      const off = Math.hypot((x0 + x1) / 2 - ax0, (z0 + z1) / 2 - az0);
      if (off <= 20) lines.push({ x0, z0, x1, z1, d, cost: d + (c.pull ?? 0.4) * off });
    }
  lines.sort((p, q) => p.cost - q.cost);
  // the cheapest that's over the water all the way, clear of bridges and the keep-outs, and takes a line of pads
  let tries = 0;
  for (const L of lines) {
    let ok = true;
    for (let s = 1; s < L.d && ok; s += 1) {
      const x = L.x0 + ((L.x1 - L.x0) * s) / L.d, z = L.z0 + ((L.z1 - L.z0) * s) / L.d;
      if (bridgeGap(x, z) < LILY.clear.bridge + 1.5 || !keepOut(x, z, 2)) ok = false;
      else if (s > 2 && s < L.d - 2 && fmin(x, z) < 0) ok = false;
      else for (const r of layout.regionIds) if (r !== c.from && r !== c.to && field(r, x, z) < 3) ok = false;
    }
    if (!ok) continue;
    const fit = layPads(layout, c, L, { padOk, beachy });
    if (fit) return fit;
    if (++tries > 4000) break;
  }
  return null;
}

/** A line of stepping pads along line L ({ x0, z0, x1, z1, d }) from one shore to the other, or null. */
function layPads(layout, c, { x0, z0, x1, z1, d }, { padOk, beachy }) {
  const ux = (x1 - x0) / d, uz = (z1 - z0) / d;
  const rr = rng(Math.floor(hash01(`lily:path:${c.id}`) * 1e9));
  const rOf = () => LILY.pathR[0] + rr() * (LILY.pathR[1] - LILY.pathR[0]);
  const rA = rOf(), rB = rOf();
  // the first and last spots along the line a pad of its size floats (off the rock, over a beach's deep enough water):
  // in half metres, then back to the tenth
  const ok = (s, r) => padOk(x0 + ux * s, z0 + uz * s, r);
  const edge = (from, to, r) => {
    const dir = Math.sign(to - from);
    for (let s = from; dir * (to - s) >= 0; s += dir * 0.5)
      if (ok(s, r)) {
        let t = s;
        while (dir * (t - from) > 0.05 && ok(t - dir * 0.1, r)) t -= dir * 0.1;
        return t;
      }
    return -1;
  };
  const sA = edge(0, d, rA), sB = sA < 0 ? -1 : edge(d, sA, rB);
  if (sA < 0 || sB < sA) return null;
  let n = Math.max(1, Math.round((sB - sA) / LILY.step) + 1);
  if (n < LILY.minPads) return null; // (a narrow neck of a canal: a hop or two is no path)
  if (n > 1 && (sB - sA) / (n - 1) > LILY.stepMax) n++;
  const gap = n > 1 ? (sB - sA) / (n - 1) : 0;
  const out = [];
  for (let k = 0; k < n; k++) {
    const r = k === 0 ? rA : k === n - 1 ? rB : rOf();
    const s = n > 1 ? sA + gap * k : (sA + sB) / 2;
    let w = k === 0 || k === n - 1 ? 0 : (k % 2 ? 1 : -1) * LILY.wiggle * (0.5 + rr() * 0.5);
    let x = x0 + ux * s - uz * w, z = z0 + uz * s + ux * w;
    if (!padOk(x, z, r)) (w = 0), (x = x0 + ux * s), (z = z0 + uz * s);
    if (!padOk(x, z, r)) return null;
    out.push({ x, z, r, ry: rr() * TAU });
  }
  // where you jump on and come ashore: the last spot along the line you stand on, each end (an island's rim a step in,
  // or a beach's sand where it meets the water)
  const landAt = (fromEnd) => {
    for (let k = 0; k <= (d + 8) * 10; k++) {
      const s = fromEnd ? d + 4 - k * 0.1 : k * 0.1 - 4, x = x0 + ux * s, z = z0 + uz * s;
      if (groundOf(layout, x, z, beachy) > WATER_Y + 0.05) continue; // (still on it: on toward the water)
      const sb = fromEnd ? s + 0.4 : s - 0.4, y = groundOf(layout, x0 + ux * sb, z0 + uz * sb, beachy);
      return y > WATER_Y ? { x: x0 + ux * sb, z: z0 + uz * sb, y } : null;
    }
    return null;
  };
  const a = landAt(false), b = landAt(true);
  if (!a || !b) return null;
  // the first hop on and the last ashore no longer than a path's own
  if (Math.hypot(out[0].x - a.x, out[0].z - a.z) - out[0].r > LILY.step - 1.6) return null;
  if (Math.hypot(out[n - 1].x - b.x, out[n - 1].z - b.z) - out[n - 1].r > LILY.step - 1.6) return null;
  return { pads: out, a, b, ux, uz, d };
}

/** The ground's height at (x, z): a beach's sand (layout.groundAt), an island's flat (0), or -Infinity over the sea. */
export const groundOf = (layout, x, z, beachy = typeof layout.groundAt === "function") => (beachy ? layout.groundAt(x, z) : layout.islandAt(x, z) ? 0 : -Infinity);

/** A pad's top at the water's height y under it: LILY.top over the water, resting on the sand in a shallow trough. */
export const padTop = (p, y) => Math.max(y + LILY.top, p.floor + 0.05);

/**
 * The pads as trampolines (player.js hooks.pad / hooks.padBelow): hit(x, z, y0, y1) → pad index when feet coming down
 * from y0 to y1 crossed its top there, else -1 (out.top is that top); below(x, z, y) → the highest top under y within
 * LILY.below of a pad, else -Infinity. surfaceAt(x, z) is the water's height (ocean.surfaceAt).
 */
export function padHits(pads, surfaceAt) {
  const CELL = 8, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const p of pads) {
    const R = p.r + LILY.below;
    for (let i = Math.floor((p.x - R) / CELL); i <= Math.floor((p.x + R) / CELL); i++)
      for (let j = Math.floor((p.z - R) / CELL); j <= Math.floor((p.z + R) / CELL); j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(p);
      }
  }
  const none = [];
  const near = (x, z) => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? none;
  const out = { top: 0 };
  return {
    out,
    topOf: (p) => padTop(p, surfaceAt(p.x, p.z)),
    hit(x, z, y0, y1) {
      if (y1 >= y0) return -1;
      for (const p of near(x, z)) {
        const R = p.r + LILY.grace;
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R) continue;
        const top = padTop(p, surfaceAt(p.x, p.z));
        if (y0 >= top - 0.02 && y1 < top) {
          out.top = top;
          return p.i;
        }
      }
      return -1;
    },
    below(x, z, y) {
      let best = -Infinity;
      for (const p of near(x, z)) {
        const R = p.r + LILY.below;
        if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R) continue;
        const top = padTop(p, surfaceAt(p.x, p.z));
        if (top < y && top > best) best = top;
      }
      return best;
    },
  };
}
