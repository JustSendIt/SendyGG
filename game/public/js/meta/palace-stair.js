// The Crystal Palace's Grand Stair (the owner, 2026-12-06: "a big spiral stair case around the crystal palace"): one
// stair from the palace's foot to the Ascension Deck, winding round it twice, clockwise. Its first three flights hug
// the three tiers, each landing on the terrace on top of the one it climbs (you can step off onto it, a view of its
// own). The last climbs round the slim shaft in four flights, a balcony to look out from between each, and comes out on the
// Deck's rim between two of the Sky Port's bays.
//
// Pure (no three.js): the layout reads it for the ground (its foot stays level), world.js for where nothing may grow,
// palace.js for its colliders and its stone, and the tests walk it.
//
//   stairPath(palace)               → { legs, pts, segs, columns, hw, deckGap, foot, low(x, z, r) }
//   stairColliders(colliders, path) → what you can stand on and what stops you on it
//   terraceRings(palace, path)      → each terrace's balustrade, in short lengths, open where the stair meets it
//
// What you walk on is a ramp (colliders.deck, chord by chord): it never trips you, at any frame rate (a 0.45 slope
// climbs 0.25 m in a 0.55 m step even at 10 fps running). The steps are drawn over it. Rails line both sides
// (thin wall boxes the camera looks through), except where a landing opens onto a terrace, a balcony or the Deck;
// solid stone fills under a flight wherever it's too low to walk under.

const D2R = Math.PI / 180;

export const STAIR = {
  hw: 3, // half its width (m): a grand stair, three abreast
  slope: 0.45, // rise over run on a flight (24°: a riser of 0.19 on a 0.42 tread)
  tread: 0.42, // each step's depth (m, drawn)
  rail: 1.15, // the balustrade's height
  chord: 2.4, // what you walk on, in straight lengths this long at most (m along the middle)
  top: 60, // the bearing (°) it reaches the Deck at: between the Sky Port's bays at about 25° and 97° (ski/resort.js)
  clear: [1.4, 1.2, 1.2], // m between each tier's foot and the stair's inner side
  landing: { terrace: [22, 24, 14], view: 12, deck: 10 }, // their sweeps (°)
  flights: 4, // round the shaft, from the third terrace to the Deck
  balcony: 4.5, // a view landing's balcony: its radius (m), out past the stair's outer side
  bridge: 2, // half the width of the walk from the third landing onto its terrace (m)
  headroom: 2.6, // under a flight with less than this over the floor below: solid
};

/** Where a bearing (°, clockwise from north: -z) and a radius put you round (cx, cz). */
const polar = (cx, cz, b, r) => [cx + Math.sin(b * D2R) * r, cz - Math.cos(b * D2R) * r];

/** A tier's top radius (palace.js draws its walls leaning in to it). */
export const tierTop = (palace, i) => palace.tiers[i][0] * (i === palace.tiers.length - 1 ? 0.82 : 0.94);

/** The stair's path round the palace (layout.palace: x, z, tiers [[r, top]], deck { y, r }). */
export function stairPath(palace) {
  const { x: cx, z: cz, tiers, deck } = palace;
  const S = STAIR, hw = S.hw;
  const T = tiers.map(([, top]) => top);
  const R = [tiers[0][0] + S.clear[0] + hw, tiers[1][0] + S.clear[1] + hw, Math.max(tiers[2][0] + S.clear[2] + hw, deck.r + S.clear[2] + hw)];
  const legs = [];
  const flight = (r, y0, y1) => legs.push({ kind: "flight", R0: r, R1: r, y0, y1, sweep: ((y1 - y0) / S.slope / r) / D2R });
  const landing = (r0, r1, y, sweep, o = {}) => legs.push({ kind: "landing", R0: r0, R1: r1, y0: y, y1: y, sweep, ...o });
  flight(R[0], 0, T[0]);
  landing(R[0], R[1], T[0], S.landing.terrace[0], { terrace: 0 });
  flight(R[1], T[0], T[1]);
  landing(R[1], R[2], T[1], S.landing.terrace[1], { terrace: 1 });
  flight(R[2], T[1], T[2]);
  landing(R[2], R[2], T[2], S.landing.terrace[2], { terrace: 2, bridge: true });
  const rise = (deck.y - T[2]) / S.flights;
  for (let i = 0; i < S.flights; i++) {
    flight(R[2], T[2] + rise * i, T[2] + rise * (i + 1));
    if (i < S.flights - 1) landing(R[2], R[2], T[2] + rise * (i + 1), S.landing.view, { balcony: true });
  }
  landing(R[2], R[2], deck.y, S.landing.deck, { deck: true });
  // from the foot round to the Deck: the last landing's middle on STAIR.top
  let b = S.top + S.landing.deck / 2 - legs.reduce((s, l) => s + l.sweep, 0);
  for (const l of legs) (l.b0 = b), (l.b1 = b += l.sweep), (l.bm = (l.b0 + l.b1) / 2);

  // the middle line, point by point; segs between them (leg, ends, open sides)
  const pts = [];
  for (let li = 0; li < legs.length; li++) {
    const l = legs[li], arc = l.sweep * D2R * (l.R0 + l.R1) / 2;
    // (a landing that steps in round to the next tier eases in and out of it: it leaves and meets each flight running
    // straight on, so no corner opens at its joints, and turns in shorter lengths)
    const n = Math.max(1, Math.ceil(Math.hypot(arc, l.y1 - l.y0) / (l.R1 !== l.R0 ? S.chord / 2 : S.chord)));
    for (let i = li ? 1 : 0; i <= n; i++) {
      const t = i / n, bb = l.b0 + l.sweep * t, r = l.R0 + (l.R1 - l.R0) * t * t * (3 - 2 * t);
      const [x, z] = polar(cx, cz, bb, r);
      pts.push({ x, z, y: l.y0 + (l.y1 - l.y0) * t, b: bb, r, leg: li });
    }
  }
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], c = pts[i + 1], l = legs[c.leg];
    const len = Math.hypot(c.x - a.x, c.z - a.z), ux = (c.x - a.x) / len, uz = (c.z - a.z) / len;
    const bm = (a.b + c.b) / 2, rm = (a.r + c.r) / 2;
    let openIn = false, openOut = false;
    if (l.terrace === 0 || l.terrace === 1) openIn = Math.max(a.r, c.r) - hw < tierTop(palace, l.terrace) - 0.9; // (over the terrace: step off onto it)
    if (l.bridge) openIn = Math.abs(bm - l.bm) * D2R * (rm - hw) < S.bridge;
    if (l.deck) openIn = true;
    if (l.balcony) openOut = Math.abs(bm - l.bm) * D2R * (rm + hw) < S.balcony - 0.6;
    segs.push({ a, c, leg: c.leg, kind: l.kind, len, ux, uz, nx: -uz, nz: ux, openIn, openOut }); // (n: the inner side, toward the palace)
  }
  // the arcade under the first flight: a column under its outer side every third length, where it's high enough
  const columns = [];
  const first = segs.filter((s) => s.leg === 0);
  for (let i = 2; i < first.length; i += 3) {
    const s = first[i], h = (s.a.y + s.c.y) / 2 - 1.0;
    if (h < S.headroom + 0.5) continue;
    columns.push({ x: (s.a.x + s.c.x) / 2 - s.nx * (hw - 0.5), z: (s.a.z + s.c.z) / 2 - s.nz * (hw - 0.5), h });
  }
  const last = legs.at(-1);
  const foot = { x: pts[0].x, z: pts[0].z, r: hw + 2 };
  const lowPts = pts.filter((p) => p.y < 6);
  return {
    legs,
    pts,
    segs,
    columns,
    hw,
    R,
    /** the Deck's rail is open between these bearings (°), where the last landing meets it */
    deckGap: [last.b0, last.b1],
    foot,
    /** true near where the stair is low over the ground (nothing grows there): x, z, clearance r */
    low: (x, z, r = 0) => lowPts.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (hw + 1.5 + r) ** 2),
  };
}

/** The floor under (x, z) just below height y round the palace: a terrace's top, or the ground (0). */
export function floorUnder(palace, x, z, y) {
  const r = Math.hypot(x - palace.x, z - palace.z);
  let f = 0;
  palace.tiers.forEach(([, top], i) => {
    if (i < palace.tiers.length - 1 && top <= y + 0.05 && r <= tierTop(palace, i)) f = Math.max(f, top);
  });
  return f;
}

/** The palace's solid face at height y (m from its middle): its tier there, and what juts from it (palace.js). */
export function palaceFace(palace, y) {
  const { tiers } = palace;
  let y0 = 0;
  for (let i = 0; i < tiers.length; i++) {
    const [r, top] = tiers[i];
    if (y < top) return r + (i === tiers.length - 1 ? 1.6 : 0.6) - ((r - tierTop(palace, i)) * (y - y0)) / (top - y0);
    y0 = top;
  }
  return 0;
}

/**
 * The stair's colliders: what you walk on (ramps, chord by chord, a little over each end so no gap opens at a joint),
 * its rails, the stone under its low ends, the walk from the third landing onto its terrace, the last landing's join to
 * the Deck and the wall across its end, and the balconies.
 */
export function stairColliders(colliders, path, palace) {
  const S = STAIR, hw = path.hw, out = [];
  const add = (c) => (out.push(c), c);
  const flat = (s) => s && s.a.y === s.c.y;
  path.segs.forEach((s, i) => {
    const { a, c, ux, uz, nx, nz, len } = s;
    // (a level length overlaps the next level one further: where a landing turns, their corners part on its outside)
    const k = (c.y - a.y) / len, e0 = flat(s) && flat(path.segs[i - 1]) ? 0.9 : 0.3, e1 = flat(s) && flat(path.segs[i + 1]) ? 0.9 : 0.3;
    add(colliders.deck({ ax: a.x - ux * e0, az: a.z - uz * e0, bx: c.x + ux * e1, bz: c.z + uz * e1, width: hw * 2, arch: 0, y: a.y - k * e0, dy: c.y - a.y + k * (e0 + e1), rails: false, tag: "palace:stair" }));
    const mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2, ry = Math.atan2(-uz, ux);
    const lo = Math.min(a.y, c.y), hi = Math.max(a.y, c.y);
    for (const [side, open] of [[1, s.openIn], [-1, s.openOut]]) {
      if (open) continue;
      const o = (hw + 0.12) * side;
      add(colliders.box({ x: mx + nx * o, z: mz + nz * o, ry, hw: len / 2 + 0.2, hd: 0.14, y0: lo - 0.5, y1: hi + S.rail, walk: false, roof: false, cam: false, tag: "palace:stair-rail" }));
    }
    // too low to walk under: solid, in to the palace's face
    const floor = Math.max(...[-hw, 0, hw].map((o) => floorUnder(palace, mx + nx * o, mz + nz * o, lo - 0.7)));
    if (lo - 0.6 - floor < S.headroom) {
      const inner = Math.max(0, Math.hypot(mx - palace.x, mz - palace.z) - hw - palaceFace(palace, Math.max(floor, lo - 1)));
      const o = inner / 2;
      add(colliders.box({ x: mx + nx * o, z: mz + nz * o, ry, hw: len / 2 + 0.05, hd: hw + o, y0: floor, y1: Math.max(floor + 0.05, lo - 0.12), walk: false, cam: false, tag: "palace:stair-base" }));
    }
  });
  // where a level landing turns, a round of floor at each joint (its lengths' corners part on the outside of the turn),
  // never reaching back over the flights at its ends (they're lower there)
  const along = [0];
  for (const s of path.segs) along.push(along.at(-1) + s.len);
  for (let i = 1; i < path.pts.length - 1; i++) {
    const p = path.pts[i], l = path.legs[p.leg];
    if (l.kind !== "landing" || path.pts[i + 1].leg !== p.leg) continue;
    const i0 = path.pts.findIndex((q) => q.leg === p.leg) - 1, i1 = path.pts.findLastIndex((q) => q.leg === p.leg);
    const r = Math.min(hw - 0.05, along[i] - along[Math.max(0, i0)] - 0.1, along[i1] - along[i] - 0.1);
    if (r > 0.5) add(colliders.disc({ x: p.x, z: p.z, r, y: p.y, tag: "palace:stair" }));
  }
  for (const c of path.columns) add(colliders.circle({ x: c.x, z: c.z, r: 0.55, y0: 0, y1: c.h, tag: "palace:stair-column" }));
  const { x: cx, z: cz } = palace;
  for (const l of path.legs) {
    if (l.bridge) {
      // the walk onto the third terrace: from the stair's inner side to it, railed both sides
      const rIn = tierTop(palace, 2) - 0.8, rOut = l.R0 - hw + 0.4, rm = (rIn + rOut) / 2, [x, z] = polar(cx, cz, l.bm, rm);
      add(colliders.box({ x, z, ry: -l.bm * D2R, hw: S.bridge + 0.2, hd: (rOut - rIn) / 2, y0: l.y0 - 1, y1: l.y0, walk: true, wall: false, tag: "palace:stair-bridge" }));
      for (const s of [-1, 1]) {
        const tb = l.bm + (s * (S.bridge + 0.14)) / (rm * D2R), [bx, bz] = polar(cx, cz, tb, rm + 0.3);
        add(colliders.box({ x: bx, z: bz, ry: -tb * D2R + Math.PI / 2, hw: (rOut - rIn) / 2 + 0.4, hd: 0.14, y0: l.y0 - 0.5, y1: l.y0 + S.rail, walk: false, roof: false, cam: false, tag: "palace:stair-rail" }));
      }
    }
    if (l.deck) {
      // the join from the last landing onto the Deck (over the gap between its inner side and the Deck's rim), and a
      // wall across the stair's end
      const rIn = palace.deck.r - 1.2, rOut = l.R0 - hw + 0.5, rm = (rIn + rOut) / 2, [x, z] = polar(cx, cz, l.bm, rm);
      const half = (l.sweep / 2) * D2R * rIn;
      add(colliders.box({ x, z, ry: -l.bm * D2R, hw: half, hd: (rOut - rIn) / 2, y0: l.y0 - 1, y1: l.y0, walk: true, wall: false, tag: "palace:stair-join" }));
      const rEnd = (palace.deck.r - 0.6 + l.R0 + hw + 0.3) / 2, [ex, ez] = polar(cx, cz, l.b1 + 0.15 / (rEnd * D2R), rEnd);
      add(colliders.box({ x: ex, z: ez, ry: -l.b1 * D2R + Math.PI / 2, hw: (l.R0 + hw + 0.3 - (palace.deck.r - 0.6)) / 2, hd: 0.16, y0: l.y0 - 0.5, y1: l.y0 + S.rail, walk: false, roof: false, cam: false, tag: "palace:stair-rail" }));
    }
    if (l.balcony) {
      // a round balcony out past the stair's outer side: its floor and its rail (round the part past the stair)
      const rc = l.R0 + hw + S.balcony - 1.5, [x, z] = polar(cx, cz, l.bm, rc);
      add(colliders.disc({ x, z, r: S.balcony, y: l.y0, tag: "palace:stair-balcony" }));
      const n = 20;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
        const px = x + Math.sin(am) * (S.balcony - 0.15), pz = z - Math.cos(am) * (S.balcony - 0.15);
        if (Math.hypot(px - cx, pz - cz) < l.R0 + hw + 0.35) continue; // (on the stair: open)
        add(colliders.box({ x: px, z: pz, ry: -am, hw: S.balcony * Math.sin(Math.PI / n) + 0.12, hd: 0.14, y0: l.y0 - 0.5, y1: l.y0 + S.rail, walk: false, roof: false, cam: false, tag: "palace:stair-rail" }));
      }
    }
  }
  return out;
}

/** How far (x, z) is from the stair's middle line, sideways, where it's at about height y (Infinity if not there). */
function sideOff(path, x, z, y, dy = 0.3, inside = 0) {
  let best = Infinity;
  for (const s of path.segs) {
    if (Math.min(s.a.y, s.c.y) > y + dy || Math.max(s.a.y, s.c.y) < y - inside - dy) continue;
    const t = (x - s.a.x) * s.ux + (z - s.a.z) * s.uz;
    if (t < -0.3 || t > s.len + 0.3) continue;
    best = Math.min(best, Math.abs(-(x - s.a.x) * s.uz + (z - s.a.z) * s.ux));
  }
  return best;
}

/**
 * Each terrace's balustrade as short straight lengths [x0, z0, x1, z1] (world), round its rim, with gaps where the
 * stair lands on it, meets it low enough to be solid under, or the walk from the third landing comes onto it.
 * The Deck's rail is palace.js's (open on path.deckGap).
 */
export function terraceRings(palace, path, { step = 1.6 } = {}) {
  const S = STAIR, out = [];
  for (let i = 0; i < palace.tiers.length - 1; i++) {
    const top = palace.tiers[i][1], r = tierTop(palace, i) - 0.35, n = Math.ceil((2 * Math.PI * r) / step);
    const bridge = path.legs.find((l) => l.bridge && l.y0 === top);
    const segs = [];
    for (let k = 0; k < n; k++) {
      const b0 = (k / n) * 360, b1 = ((k + 1) / n) * 360;
      const [x0, z0] = polar(palace.x, palace.z, b0, r), [x1, z1] = polar(palace.x, palace.z, b1, r);
      // under the stair, from where it lands here to where it's headroom over it: open (it's the landing, or solid)
      const under = (x, z) => sideOff(path, x, z, top + S.headroom * 0.5 + 0.3, S.headroom * 0.5 + 0.6) <= path.hw - 0.1;
      if (under(x0, z0) && under(x1, z1)) continue;
      if (bridge) {
        const db = ((((b0 + b1) / 2 - bridge.bm) % 360) + 540) % 360 - 180;
        if (Math.abs(db) * D2R * r < S.bridge) continue;
      }
      segs.push([x0, z0, x1, z1]);
    }
    out.push({ tier: i, y: top, r, segs });
  }
  return out;
}
