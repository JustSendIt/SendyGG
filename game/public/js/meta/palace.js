// The Crystal Palace of High Ascension: the Crystal Palace world's middle (layout-spiral.js `palace`). The owner,
// 2026-12-06: "more realistic and intricate like it was created by God himself bringing a palace into the world that
// touches the heavens". Three tiers of faceted crystal on white stone, each wall ruled by pilasters with gilt capitals
// and pierced with windows of lit tracery (lancets, then roses, then tall lancets), buttress piers with pinnacles round
// its foot. On the third terrace a ring of slender spire-piers, flying buttresses across to the shaft and out to the
// Grand Stair (palace-stair.js), which winds round the whole of it up to the Ascension Deck, where everyone arrives
// (its portals round it: layout.portals with `deck`), held up on a fan of gilt ribs. Over the Deck a cluster of crystal
// spires, the tallest to 377 m, through the clouds and into the sky, a star on its point and light pouring down onto
// it from far above, crystal rings turning round it.
//
// White is the stone, pearl the crystal, gold the detailing; pink only in the rose windows' jewels. The neon burns at
// the buildings' one glow level (building-neon.js BUILDING_GLOW, brighter at night as theirs is: neon.js nightLit).
//
// What it costs: a handful of meshes however much there is (crystal, stone, gold, neon, the Deck's glass, three rings,
// the lift's beams, the light from above), and the balustrades' balusters and finials (one design everywhere:
// palace-rail.js) instanced in three more, drawn only from near enough to see them (an LOD, with the render distance).
// What you can stand on are colliders: every terrace's top (railed), the Deck (railed, open where the stair comes up),
// the stair.
//   buildPalace(root, layout, colliders, { interact, warp }) → { group, lift, stair, update(t) }
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, paint, toy } from "./mats.js";
import { BUILDING_GLOW, linearOf, luminance } from "./building-neon.js";
import { nightLit } from "./neon.js";
import { VIEW } from "./view.js";
import { STAIR, floorUnder, palaceFace, stairColliders, stairPath, terraceRings, tierTop } from "./palace-stair.js";
import { arcPts, balustrade, linePts, stairRuns } from "./palace-rail.js";
import { deckGates } from "./ski/resort.js";
import { plainGeo as strip } from "../helpers.js";

const D2R = Math.PI / 180;
const SIDES = 24; // the tiers' facets round
const TWIST = 7.5 * D2R; // (so a facet faces due north, the front door's due south)
const RAIL_H = 1.15;
const DETAIL = 230; // m: the balusters and finials are drawn from nearer than this (× the render distance)
export const SPIRE = { top: 377, star: 3.2, heaven: 1500 }; // the tallest spire's point (a Fibonacci number, as the Deck's 144), its star, how high the light from above starts

const PEARL = "#f4f0ff", LILAC = "#e4dcff", MIST = "#ece8f6", STONE = "#f6f3ec", IVORY = "#efe9dc", GOLD = "#e2b65a";

/** Where a bearing (°, clockwise from north: -z) and a radius put you, round the palace's middle. */
const pol = (b, r) => [Math.sin(b * D2R) * r, -Math.cos(b * D2R) * r];
/** A faceted prism from y0 to y1, radius r0 at its foot and r1 at its top. */
const prism = (r0, r1, y0, y1, sides = SIDES, twist = TWIST, open = false) => strip(new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, open, twist).translate(0, (y0 + y1) / 2, 0));
/** A box w × h × d, turned ry about y, its middle at (x, y, z). */
const box = (w, h, d, x, y, z, ry = 0) => strip(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z));
/** A beam from a to b ([x, y, z]), w across and h deep (level across, like a stair's stringer). */
function beam(a, b, w, h) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
  return strip(new THREE.BoxGeometry(len, h, w).rotateZ(Math.atan2(dy, flat)).rotateY(Math.atan2(-dz, dx)).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2));
}
const cone = (r, h, x, y, z, sides = 6) => strip(new THREE.ConeGeometry(r, h, sides).translate(x, y + h / 2, z));
/** A flat ring round the palace's middle at height y, `arc` of it (rad) from bearing `from` (°) clockwise. */
const ring = (r, tube, y, seg = 96, arc = Math.PI * 2, from = 90) => strip(new THREE.TorusGeometry(r, tube, 4, seg, arc).rotateX(Math.PI / 2).rotateY((90 - from) * D2R).translate(0, y, 0));
const gem = (r, x, y, z) => strip(new THREE.OctahedronGeometry(r).translate(x, y, z));
/** A flat frame on a facet facing bearing b, r out: at(u, y, out) is u along it, y up, `out` further out. */
const frameAt = (b, r) => {
  const [x, z] = pol(b, r), t = [Math.cos(b * D2R), Math.sin(b * D2R)], n = [Math.sin(b * D2R), -Math.cos(b * D2R)];
  return { at: (u, y, out = 0) => [x + t[0] * u + n[0] * out, y, z + t[1] * u + n[1] * out], ry: -b * D2R };
};
/** A neon colour at the buildings' one glow level, as a vertex colour on the white neon material (× BUILDING_GLOW). */
const glowPaint = (geo, hex) => paint(geo, hex, 1 / luminance(...linearOf(hex)));

/** The crystal: pearl facets that glint white at the edges and shimmer as you move round them (no transmission pass).
 *  (The sports' stadiums' crowns are the same crystal: sports/arenas-draw.js.) */
export function crystalMaterial() {
  const m = toy(undefined, { vertexColors: true, rough: 0.16, metal: 0.05, rim: PAL.white, rimStrength: 0.6, rimPower: 2.2, name: "Crystal_palace" }).clone();
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCrystalW;").replace("#include <project_vertex>", "#include <project_vertex>\nvCrystalW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCrystalW;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          vec3 v = normalize(cameraPosition - vCrystalW);
          float f = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize((viewMatrix * vec4(v, 0.0)).xyz))), 0.0, 1.0), 3.0);
          float band = 0.5 + 0.5 * sin(vCrystalW.y * 0.18 + dot(v.xz, vec2(2.1, 1.3)) * 2.0);
          float facet = 0.5 + 0.5 * sin(dot(vNormal, vec3(11.0, 5.0, 7.0)) + vCrystalW.y * 0.05);
          vec3 iri = mix(vec3(0.86, 0.8, 1.0), vec3(1.0, 0.97, 0.9), band);
          totalEmissiveRadiance += iri * (0.1 + 0.08 * facet + f * 0.6); // (each facet catches the light its own way)
        }`,
      );
  };
  return m;
}

/** [b0, b1] (°) less the gap [g0, g1]: what's left, as 0, 1 or 2 spans. */
function cut(b0, b1, [g0, g1]) {
  const gc = (g0 + g1) / 2, gh = (g1 - g0) / 2;
  const d0 = ((((b0 - gc) % 360) + 540) % 360) - 180, d1 = d0 + (b1 - b0);
  if (d1 <= -gh || d0 >= gh) return [[b0, b1]];
  const out = [];
  if (d0 < -gh) out.push([gc + d0, gc - gh]);
  if (d1 > gh) out.push([gc + gh, gc + d1]);
  return out;
}

export function buildPalace(root, layout, colliders, { interact, warp } = {}) {
  const P = layout.palace;
  if (!P) return { update() {} };
  const grp = new THREE.Group();
  grp.name = "crystal-palace";
  grp.position.set(P.x, 0, P.z);
  root.add(grp);
  const crystal = [], stone = [], gold = [], glow = [], glass = [], rails = balustrade();
  const C = (g, c = PEARL) => crystal.push(paint(g, c));
  const St = (g, c = STONE) => stone.push(paint(g, c));
  const Au = (g, c = GOLD) => gold.push(paint(g, c));
  const Ne = (g, c = "#ffffff") => glow.push(glowPaint(g, c));
  const T = P.tiers, D = P.deck, tops = T.map(([, t]) => t);

  // --- the three tiers: plinth, faceted crystal, pilasters, windows, cornice, terrace -------------------------------
  let y0 = 0;
  const tierDeco = []; // (each tier's wall, for its Christmas swags: xmasdeco.js)
  for (let i = 0; i < T.length - 1; i++) {
    const [r, top] = T[i], rt = tierTop(P, i), yb = y0 + 0.9, yc = top - 1.25;
    tierDeco.push({ r, rt, y0, top, yc });
    const wallR = (y) => r + ((rt - r) * (y - y0)) / (top - y0);
    St(prism(r + 0.45, r + 0.3, y0, yb), IVORY); // its plinth
    C(prism(wallR(yb), wallR(yc), yb, yc), i === 1 ? LILAC : PEARL);
    St(prism(rt + 0.2, rt + 0.65, yc, top - 0.2)); // the cornice
    St(prism(rt + 0.65, rt + 0.65, top - 0.2, top), IVORY); // (the terrace's paving: its top is what you stand on)
    Au(prism(rt + 0.7, rt + 0.7, yc + 0.35, yc + 0.6, SIDES * 2, 0, true));
    Ne(ring(rt + 0.72, 0.07, yc + 0.95, SIDES * 4));
    for (let k = 0; k < SIDES; k++) {
      // a corner: a pilaster up it, its capital gilt
      const bc = 7.5 + k * 15;
      const [ax, az] = pol(bc, wallR(yb) + 0.2), [bx, bz] = pol(bc, wallR(yc) + 0.2);
      St(beam([ax, yb, az], [bx, yc, bz], 1.0, 0.7));
      const [cx, cz] = pol(bc, wallR(yc - 0.4) + 0.35);
      Au(box(1.3, 0.45, 0.9, cx, yc - 0.3, cz, -bc * D2R));
      // the facet's window (a facet faces every 15°, the front door's due south)
      const bf = k * 15, F = frameAt(bf, 0), apo = (y) => wallR(y) * Math.cos(7.5 * D2R) + 0.08;
      const out = (u, y, o = 0) => F.at(u, y, apo(y) + o);
      if (i === 0 && bf === 180) continue; // (the front door)
      if (i === 0 || (i === 2 && k % 2 === 0)) {
        // a lancet: jambs, a pointed head, a mullion, a transom, a sill, and a round in its head
        const [w, ya, yh] = i === 0 ? [1.55, y0 + 3, top - 6.5] : [1.4, y0 + 3.2, top - 4.2];
        Ne(beam(out(-w, ya), out(-w, yh), 0.12, 0.16));
        Ne(beam(out(w, ya), out(w, yh), 0.12, 0.16));
        Ne(beam(out(-w, yh), out(0, yh + w * 1.25), 0.12, 0.16));
        Ne(beam(out(w, yh), out(0, yh + w * 1.25), 0.12, 0.16));
        Ne(beam(out(0, ya), out(0, yh - 0.8), 0.1, 0.12));
        Ne(beam(out(-w, (ya + yh) / 2), out(w, (ya + yh) / 2), 0.1, 0.12));
        Ne(beam(out(-w, ya), out(w, ya), 0.1, 0.12));
        const [hx, hy, hz] = out(0, yh + 0.35, 0.02);
        Ne(strip(new THREE.TorusGeometry(0.45, 0.06, 4, 12).rotateY(F.ry).translate(hx, hy, hz)));
        const [sx, sy, sz] = out(0, ya - 0.35, 0.15);
        Au(box(2 * w + 0.6, 0.22, 0.4, sx, sy, sz, F.ry));
      } else if (i === 1 && k % 2 === 0) {
        // a rose: two rings, twelve spokes, a jewel in the middle (pink: the palace's one accent), a gilt surround
        const ym = (y0 + top) / 2 + 0.3, [hx, , hz] = out(0, ym, 0.02), rose = (g) => strip(g.rotateY(F.ry).translate(hx, ym, hz));
        Ne(rose(new THREE.TorusGeometry(3.1, 0.1, 4, 28)));
        Ne(rose(new THREE.TorusGeometry(1.05, 0.08, 4, 16)));
        for (let s = 0; s < 12; s++) {
          const a = (s / 12) * Math.PI * 2;
          Ne(beam(out(Math.cos(a) * 1.05, ym + Math.sin(a) * 1.05), out(Math.cos(a) * 3.1, ym + Math.sin(a) * 3.1), 0.07, 0.09));
        }
        const [gx, gy, gz] = out(0, ym, 0.25);
        Ne(gem(0.55, gx, gy, gz), PAL.pink);
        Au(rose(new THREE.TorusGeometry(3.35, 0.14, 4, 28)));
      }
    }
    colliders.circle({ x: P.x, z: P.z, r: rt, y0, y1: top, walk: true, wall: true, tag: `palace:tier${i}` });
    y0 = top;
  }

  // the front door (due south, onto its forecourt): a gilt pointed arch, its tracery lit, a crystal leaf in it
  {
    const F = frameAt(180, T[0][0] + 0.25), w = 3.4, h = 10.5;
    tierDeco.door = { b: 180, r: T[0][0] + 0.25, w, h };
    for (const s of [-1, 1]) {
      Au(beam(F.at(s * w, 0), F.at(s * w, h), 0.7, 0.7));
      Au(beam(F.at(s * w, h), F.at(0, h + 3.6), 0.7, 0.7));
      Ne(beam(F.at(s * (w - 0.55), 0.2, 0.3), F.at(s * (w - 0.55), h, 0.3), 0.12, 0.12));
      Ne(beam(F.at(s * (w - 0.55), h, 0.3), F.at(0, h + 2.9, 0.3), 0.12, 0.12));
    }
    const [dx, , dz] = F.at(0, 0, -0.1);
    C(box(2 * w - 0.4, h, 0.35, dx, h / 2, dz, F.ry), MIST);
    const [fx, , fz] = F.at(0, 0, 0.4);
    Au(cone(0.55, 2.6, fx, h + 3.6, fz, 4));
  }

  // buttress piers round the foot, each with a flying arch to the wall and a pinnacle (not where the stair climbs)
  const buttress = [];
  for (let k = 0; k < 7; k++) {
    const b = 165 + k * 30, r = T[0][0] + 4.3, [px, pz] = pol(b, r), H = 15.5;
    buttress.push(b);
    St(box(2.0, H, 2.4, px, H / 2, pz, -b * D2R), IVORY);
    St(box(2.3, 0.6, 2.7, px, H + 0.3, pz, -b * D2R));
    Au(box(2.1, 0.25, 2.5, px, H - 3, pz, -b * D2R));
    const [wx, wz] = pol(b, tierTop(P, 0) + 0.9), [sx, sz] = pol(b, r - 1.1);
    St(beam([sx, H - 1.2, sz], [wx, tops[0] - 2.2, wz], 0.9, 1.0));
    C(cone(0.85, 6.8, px, H + 0.6, pz, 6));
    Au(gem(0.32, px, H + 7.6, pz));
    colliders.box({ x: P.x + px, z: P.z + pz, ry: -b * D2R, hw: 1.0, hd: 1.2, y0: 0, y1: H + 0.6, tag: "palace:pier" });
  }

  // --- the third terrace's spire-piers, the shaft, the flying buttresses between ------------------------------------
  const t2 = tops[2], PIER = { r: 15, top: 116, n: 8 };
  for (let k = 0; k < PIER.n; k++) {
    const b = 22.5 + k * 45, [px, pz] = pol(b, PIER.r), taper = (y) => 1.6 - ((y - t2) / (PIER.top - t2)) * 0.5;
    St(box(2.8, 1.4, 2.8, px, t2 + 0.7, pz, -b * D2R), IVORY);
    C(strip(new THREE.CylinderGeometry(1.1, 1.6, PIER.top - t2 - 1.4, 8, 1).translate(px, (PIER.top + t2 + 1.4) / 2, pz)), k % 2 ? LILAC : PEARL);
    for (let y = t2 + 13; y < PIER.top - 4; y += 15) Au(strip(new THREE.CylinderGeometry(taper(y) + 0.06, taper(y) + 0.06, 0.45, 8).translate(px, y, pz)));
    C(cone(1.1, 9, px, PIER.top, pz, 8));
    Au(gem(0.35, px, PIER.top + 9.2, pz));
    const [ax, az] = pol(b, PIER.r + taper(t2 + 6) + 0.03), [bx, bz] = pol(b, PIER.r + taper(PIER.top - 6) + 0.03);
    Ne(beam([ax, t2 + 6, az], [bx, PIER.top - 6, bz], 0.08, 0.08)); // (a lit seam up its outer face)
    colliders.circle({ x: P.x + px, z: P.z + pz, r: 1.7, y0: t2, y1: PIER.top + 6, tag: "palace:spire-pier" });
    for (const y of [76, 100]) {
      // flying buttresses across to the shaft
      const [fx, fz] = pol(b, PIER.r - 1.4), [sx, sz] = pol(b, T[3][0] - 0.2);
      St(beam([fx, y, fz], [sx, y + 4, sz], 0.8, 1.1));
      St(beam([fx, y - 2.2, fz], [sx, y + 1.6, sz], 0.35, 0.35), IVORY);
    }
  }
  // the shaft: crystal, eight colonnettes up it, gilt bands, lit slits between them
  {
    const s0 = t2, s1 = D.y - 3, r = T[3][0], rt = r * 0.82;
    const at = (y) => r + ((rt - r) * (y - s0)) / (D.y - s0);
    C(prism(r, rt, s0, D.y - 0.3, 16, 0));
    for (let k = 0; k < 8; k++) {
      const b = k * 45, [ax, az] = pol(b, at(s0) + 0.3), [bx, bz] = pol(b, at(s1) + 0.3);
      St(beam([ax, s0, az], [bx, s1, bz], 0.75, 0.75));
      const [lx, lz] = pol(b + 22.5, at(s0 + 6) * Math.cos(11.25 * D2R) + 0.05), [mx, mz] = pol(b + 22.5, at(s1 - 20) * Math.cos(11.25 * D2R) + 0.05);
      Ne(beam([lx, s0 + 6, lz], [mx, s1 - 20, mz], 0.18, 0.18));
    }
    for (let y = s0 + 13; y < s1; y += 13) Au(prism(at(y) + 0.55, at(y) + 0.55, y - 0.25, y + 0.25, 16, 0));
  }
  colliders.circle({ x: P.x, z: P.z, r: T[3][0], y0: tops[2], y1: D.y - 0.3, walk: false, wall: true, tag: "palace:shaft" });

  // --- the Ascension Deck: glass to look down through, held on a fan of gilt ribs, railed, open where the stair comes up
  const stair = P.stair ?? stairPath(P), gap = stair.deckGap;
  glass.push(prism(D.r * 0.55, D.r, D.y - 3.2, D.y - 0.15, 48, 0));
  glass.push(prism(D.r, D.r, D.y - 0.15, D.y, 48, 0));
  St(prism(9.5, 9.5, D.y - 0.1, D.y + 0.04, 32, 0), IVORY); // (a solid ring round the spires, off the glass)
  St(prism(D.r + 0.35, D.r + 0.35, D.y - 1.3, D.y - 0.03, 64, 0, true));
  Au(prism(D.r + 0.4, D.r + 0.4, D.y - 0.9, D.y - 0.6, 64, 0, true));
  for (let k = 0; k < 24; k++) {
    // a rib: from the shaft, out and up under the Deck's rim
    const b = k * 15;
    let prev = null;
    for (let s = 0; s <= 6; s++) {
      const a = (s / 6) * (Math.PI / 2), rr = T[3][0] * 0.85 + (D.r - T[3][0] * 0.85 - 0.2) * Math.sin(a), y = D.y - 24 + 23.5 * (1 - Math.cos(a));
      const [x, z] = pol(b, rr), p = [x, y, z];
      if (prev) Au(beam(prev, p, 0.3, 0.45));
      prev = p;
    }
  }
  const rr = D.r - 0.4;
  // (and open at each Sky Gondola's gate, where its bay's cabins come round past the rail: ski/resort.js deckGates, the
  // gate itself the gondolas' own, ski/scene.js)
  const gates = deckGates(D).map((g) => [g.b - g.half, g.b + g.half]), gaps = [gap, ...gates];
  for (let k = 0; k < 24; k++) {
    // the rail's colliders, in 15° lengths (less the gaps)
    for (const [c0, c1] of gaps.reduce((spans, g) => spans.flatMap(([a, b]) => cut(a, b, g)), [[k * 15 - 7.5, k * 15 + 7.5]])) {
      const bm = (c0 + c1) / 2, [x, z] = pol(bm, rr);
      colliders.box({ x: P.x + x, z: P.z + z, ry: -bm * D2R, hw: (c1 - c0) * D2R * rr * 0.5 + 0.2, hd: 0.2, y0: D.y, y1: D.y + RAIL_H, walk: false, roof: false, tag: "palace:rail" });
    }
  }
  colliders.disc({ x: P.x, z: P.z, r: D.r, y: D.y, tag: "palace:deck" });
  // the balustrade round all but the gaps, a run between each; a lit ring under the rim
  {
    const from = (b) => ((((b - gap[1]) % 360) + 360) % 360) + gap[1];
    let at = gap[1];
    for (const [g0, g1] of gates.map(([g0, g1]) => [from(g0), from(g0) + (g1 - g0)]).sort((p, q) => p[0] - q[0])) {
      if (g0 > at) rails.run(arcPts(rr, at, g0, D.y));
      at = Math.max(at, g1);
    }
    rails.run(arcPts(rr, at, gap[0] + 360, D.y));
  }
  Ne(ring(D.r + 0.05, 0.12, D.y - 0.1));
  {
    // the Ascension Gate: where the stair comes up onto the Deck, a gilt arch over the way in
    const bm = (gap[0] + gap[1]) / 2, F = frameAt(bm, D.r - 0.3), w = ((gap[1] - gap[0]) / 2) * D2R * (D.r - 0.3) + 0.9, h = 6.4, y = D.y;
    tierDeco.gate = { b: bm, r: D.r - 0.3, w, h, y };
    for (const s of [-1, 1]) {
      St(box(0.8, h, 0.8, ...F.at(s * w, y + h / 2), F.ry));
      Au(box(1.0, 0.3, 1.0, ...F.at(s * w, y + h + 0.15), F.ry));
      Au(beam(F.at(s * w, y + h + 0.3), F.at(0, y + h + 2.9), 0.5, 0.6));
      Ne(beam(F.at(s * (w - 0.45), y + h), F.at(0, y + h + 2.3), 0.1, 0.1));
      const [gx, , gz] = F.at(s * w, 0);
      colliders.circle({ x: P.x + gx, z: P.z + gz, r: 0.55, y0: y, y1: y + h, tag: "palace:gate" });
    }
    Au(gem(0.5, ...F.at(0, y + h + 3.6)));
  }

  // --- the crown: a cluster of crystal spires over the Deck, the tallest through the clouds to its star ---------------
  {
    const s0 = D.y, s1 = P.spire ?? SPIRE.top, R0 = 4.2, at = (y) => R0 + ((0.3 - R0) * (y - s0)) / (s1 - s0);
    C(prism(R0, 0.3, s0, s1, 8, 0));
    for (let y = s0 + 21; y < s1 - 15; y += 21) Au(prism(at(y) + 0.22, at(y + 0.6) + 0.22, y, y + 0.6, 8, 0));
    for (let k = 0; k < 4; k++) {
      // four spires round it, flying buttresses from them to it
      const b = 45 + k * 90, [x, z] = pol(b, 6.6), h = k % 2 ? 98 : 118;
      C(strip(new THREE.CylinderGeometry(0.15, 1.05, h, 6, 1).translate(x, s0 + h / 2, z)), LILAC);
      for (const y of [s0 + 24, s0 + 50, s0 + 76]) {
        const [ix, iz] = pol(b, at(y) + 0.1), [ox, oz] = pol(b, 6.6 - (1.05 * (y - s0)) / h);
        St(beam([ox, y - 3, oz], [ix, y + 2, iz], 0.35, 0.45));
      }
      Au(gem(0.4, x, s0 + h + 0.4, z));
      colliders.circle({ x: P.x + x, z: P.z + z, r: 1.15, y0: s0, y1: s0 + 40, tag: "palace:spire" });
    }
    for (let k = 0; k < 8; k++) {
      // eight pinnacles round those
      const b = k * 45, [x, z] = pol(b, 8.3), h = 22 + (k % 2) * 13;
      C(cone(0.75, h, x, s0, z, 6));
      Au(gem(0.28, x, s0 + h + 0.25, z));
      colliders.circle({ x: P.x + x, z: P.z + z, r: 0.85, y0: s0, y1: s0 + h * 0.6, tag: "palace:spire" });
    }
    colliders.circle({ x: P.x, z: P.z, r: R0 + 0.3, y0: s0, y1: s0 + 60, tag: "palace:spire" });
    // the star: a crystal on the point, lit from within, a gilt crown round its foot
    C(gem(SPIRE.star, 0, s1 + SPIRE.star * 0.9, 0), "#ffffff");
    Ne(gem(SPIRE.star * 0.45, 0, s1 + SPIRE.star * 0.9, 0));
    Au(ring(2.2, 0.18, s1 - 1, 24));
  }

  // --- the Grand Stair, and the terraces' balustrades (open where it meets them) -------------------------------------
  stairColliders(colliders, stair, P);
  buildStair(stair, P, { St, Au, Ne, rails });
  for (const R of terraceRings(P, stair)) {
    // the balustrade drawn round each unbroken stretch of its lengths as one true arc
    let arc = null;
    const arcs = [];
    for (const [x0, z0, x1, z1] of R.segs) {
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, len = Math.hypot(x1 - x0, z1 - z0), ry = Math.atan2(-(z1 - z0), x1 - x0);
      colliders.box({ x: mx, z: mz, ry, hw: len / 2 + 0.08, hd: 0.15, y0: R.y - 0.3, y1: R.y + RAIL_H, walk: false, roof: false, cam: false, tag: "palace:terrace-rail" });
      const b0 = (((Math.atan2(x0 - P.x, P.z - z0) / D2R) % 360) + 360) % 360, b1 = b0 + (2 * Math.asin(Math.min(1, len / (2 * R.r)))) / D2R;
      if (arc && Math.abs(b0 - arc[1]) < 0.01) arc[1] = b1;
      else arcs.push((arc = [b0, b1]));
    }
    if (arcs.length > 1 && arcs[0][0] < 0.01 && arcs.at(-1)[1] > 359.99) arcs.at(-1)[1] = arcs.shift()[1] + 360; // (round past north)
    for (const [b0, b1] of arcs) rails.run(arcPts(R.r, b0, b1, R.y));
  }

  // --- the meshes ------------------------------------------------------------------------------------------------
  const goldMat = (name) => toy("#ffffff", { vertexColors: true, rough: 0.3, metal: 0.35, emissive: "#3b2a06", rim: "#fff2c8", rimStrength: 0.45, rimPower: 2.4, name });
  // the balustrades: their handrails, plinths and pedestals into the merged meshes, their balusters and finials into
  // `near` (the LOD's near level, below)
  const near = new THREE.Group();
  const balusters = rails.build({ St, Au, Ne, parent: near, stoneMat: toy("#ffffff", { vertexColors: true, rough: 0.6, name: "Palace_stoneFine" }), goldMat: goldMat("Palace_goldFine") });
  const mk = (geos, mat, name, shadow = false, parent = grp) => {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.name = name;
    m.castShadow = m.receiveShadow = shadow;
    parent.add(m);
    return m;
  };
  mk(crystal, crystalMaterial(), "palace-crystal", true);
  mk(stone, toy("#ffffff", { vertexColors: true, rough: 0.62, rim: PAL.white, rimStrength: 0.22, name: "Palace_stone" }), "palace-stone", true);
  mk(gold, goldMat("Palace_gold"), "palace-gold");
  mk(glow, nightLit(neon("#ffffff", BUILDING_GLOW, { vertexColors: true, name: "palace" })), "palace-neon");
  for (const g of glass) paint(g, "#ffffff");
  const glassMesh = mk(glass, toy("#efe8ff", { vertexColors: true, transparent: true, opacity: 0.22, rough: 0.05, rim: PAL.white, rimStrength: 0.6, rimPower: 1.6, name: "Crystal_deckGlass" }), "palace-deck-glass");
  glassMesh.renderOrder = 2; // (after the city it shows)
  glassMesh.material.depthWrite = false;
  // the fine work (the balusters, the finials), only from near enough to see it, the balusters turned near the camera
  const lod = new THREE.LOD();
  lod.name = "palace-detail";
  lod.position.y = 70;
  near.position.y = -70;
  lod.addLevel(near, 0);
  lod.addLevel(new THREE.Object3D(), DETAIL);
  const pick = lod.update.bind(lod);
  lod.update = (camera) => {
    pick(camera);
    if (near.visible && camera.isPerspectiveCamera) balusters.split(camera);
  };
  grp.add(lod);

  // crystal rings turning slowly round the tallest spire, up into the sky
  const rings = [];
  const ringMat = nightLit(neon("#ffffff", BUILDING_GLOW, { name: "palace-ring" }));
  [[17, 205, 0.35], [12, 262, -0.5], [7.5, 318, 0.8]].forEach(([r, y, sp], i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.34, 5, 64), ringMat);
    m.position.y = y;
    m.rotation.x = Math.PI / 2 + (i - 1) * 0.22;
    m.userData.sp = sp;
    grp.add(m);
    rings.push(m);
  });

  // light pouring down onto the star from far above: a shaft of it, fading out up into the sky
  {
    const h = SPIRE.heaven - SPIRE.top;
    const shade = (geo, k) => {
      const p = geo.attributes.position, c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const t = (p.getY(i) - SPIRE.top) / h, v = k * Math.pow(1 - t, 1.6) * Math.min(1, t * 12 + 0.25);
        (c[i * 3] = v), (c[i * 3 + 1] = v * 0.97), (c[i * 3 + 2] = v * 0.9);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(c, 3));
      return strip(geo);
    };
    const wide = shade(new THREE.CylinderGeometry(26, 2.6, h, 24, 6, true).translate(0, SPIRE.top + h / 2, 0), 0.22);
    const core = shade(new THREE.CylinderGeometry(5, 0.6, h, 12, 6, true).translate(0, SPIRE.top + h / 2, 0), 0.55);
    const m = mk([wide, core], neon("#ffffff", 1, { vertexColors: true, transparent: true, depthWrite: false, additive: true, side: THREE.DoubleSide, fog: false, name: "palace-heaven" }), "palace-heaven");
    m.renderOrder = 3;
  }

  // the Ascension Lift: a beam of light at the palace's front door (up to the Deck), and one on the Deck (down)
  const front = layout.launchpad; // the palace's front faces its forecourt (where its Launchpad stood: layout-spiral.js)
  const fa = Math.atan2(front.x - P.x, front.z - P.z);
  const r0 = T[0][0] + 2.2;
  const lift = { x: P.x + Math.sin(fa) * r0, z: P.z + Math.cos(fa) * r0 };
  const beamMat = neon(PAL.white, 1.4, { transparent: true, opacity: 0.35, depthWrite: false, additive: true, name: "palace-beam" });
  const liftBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 26, 16, 1, true), beamMat);
  liftBeam.position.set(lift.x - P.x, 13, lift.z - P.z);
  grp.add(liftBeam);
  const downAt = { x: 0, z: -(D.r - 5) }; // (the Deck's north rim, across from where you arrive)
  const down = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 7, 16, 1, true), beamMat);
  down.position.set(downAt.x, D.y + 3.5, downAt.z);
  grp.add(down);
  if (interact && warp) {
    interact.add({ id: "palace:ascend", at: { x: lift.x, y: 0.6, z: lift.z }, radius: 3.2, verb: "Ascend", label: "the Ascension Deck", priority: 0.4, onInteract: () => warp({ launchpad: true }) });
    interact.add({ id: "palace:descend", at: { x: P.x + downAt.x, y: D.y + 0.6, z: P.z + downAt.z }, radius: 3.2, verb: "Descend", label: "the palace's front door", priority: 0.4, onInteract: () => warp({ region: P.id }) });
  }

  return {
    group: grp,
    lift,
    stair,
    /** Where Christmas goes on it (xmasdeco.js), palace-local: its balustrades' runs and pedestals, each tier's wall,
     *  the front door and the Ascension Gate, the Deck's rim (its stair gap), the tallest spire. */
    deco: { x: P.x, z: P.z, rails: balusters.lines, tiers: tierDeco, door: tierDeco.door, gate: tierDeco.gate, deck: { r: D.r, y: D.y, gap }, spire: { y0: D.y, top: P.spire ?? SPIRE.top, R0: 4.2, star: SPIRE.star }, buttress },
    update(t) {
      for (const m of rings) m.rotation.z = t * 0.12 * m.userData.sp;
      liftBeam.material.opacity = 0.28 + 0.08 * Math.sin(t * 2.4);
      lod.levels[1].distance = DETAIL * Math.max(0.6, VIEW.k);
    },
  };
}

/** The Grand Stair's stone: its steps, the slab under them, stringers, balustrades (palace-rail.js), the stone under
 *  its low ends, the arcade under its first flight, flying buttresses under the last, its balconies, the walk onto the
 *  third terrace, the join onto the Deck. */
function buildStair(path, P, { St, Au, Ne, rails }) {
  const S = STAIR, hw = path.hw;
  const L = (x, y, z) => [x - P.x, y, z - P.z];
  let run = 0; // (metres along the middle line: the steps' spacing runs on from one length to the next)
  for (const s of path.segs) {
    const { a, c, ux, uz, nx, nz, len } = s;
    const flat = Math.abs(c.y - a.y) < 1e-6, yaw = Math.atan2(-uz, ux);
    const edge = (p, side, dy, o = 0) => L(p.x + nx * (hw + o) * side, p.y + dy, p.z + nz * (hw + o) * side);
    const mid = (p, dy) => L(p.x, p.y + dy, p.z);
    // the slab under it: a landing's floor, a flight's soffit
    St(beam(mid(a, flat ? -0.31 : -0.62), mid(c, flat ? -0.31 : -0.62), hw * 2, flat ? 0.62 : 0.7), flat ? IVORY : STONE);
    if (!flat) {
      // the steps: each a tread deep, its top on the ramp you walk at its middle
      const k = (c.y - a.y) / len, rise = S.tread * k;
      for (let d = Math.ceil(run / S.tread) * S.tread - run + S.tread / 2; d < len; d += S.tread) {
        const [lx, , lz] = L(a.x + ux * d, 0, a.z + uz * d), y = a.y + k * d + 0.04, h = rise + 0.5;
        St(strip(new THREE.BoxGeometry(S.tread + 0.03, h, hw * 2).rotateY(yaw).translate(lx, y - h / 2, lz)), IVORY);
      }
    }
    run += len;
    // stringers, flush with the floor (the balustrade's plinth stands on them): a deep one inside, one outside with a
    // lit line along it
    for (const side of [1, -1]) {
      const top = -0.02, depth = side > 0 && a.y > 50 ? 2.2 : 1.4;
      St(beam(edge(a, side, top - depth / 2, 0.2), edge(c, side, top - depth / 2, 0.2), 0.4, depth));
      if (side < 0) Ne(beam(edge(a, side, -0.4, 0.42), edge(c, side, -0.4, 0.42), 0.06, 0.09));
    }
    // too low to walk under: solid stone in to the palace's face (as its collider); higher, a bracket from the face
    const lo = Math.min(a.y, c.y), mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
    const floor = Math.max(...[-hw, 0, hw].map((o) => floorUnder(P, mx + nx * o, mz + nz * o, lo - 0.7)));
    const under = lo - 0.6 - floor;
    const gapIn = Math.hypot(mx - P.x, mz - P.z) - hw - palaceFace(P, Math.max(floor, lo - 1));
    if (under < S.headroom) {
      if (under > 0.05) {
        const o = Math.max(0, gapIn) / 2, [bx, , bz] = L(mx + nx * o, 0, mz + nz * o);
        St(strip(new THREE.BoxGeometry(len + 0.1, under + 0.1, (hw + o) * 2).rotateY(yaw).translate(bx, floor + under / 2, bz)), IVORY);
      }
    } else if (gapIn < 2.5) St(beam(L(mx + nx * (hw - 0.4), lo - 0.6, mz + nz * (hw - 0.4)), L(mx + nx * (hw + gapIn + 0.3), lo - 2.6, mz + nz * (hw + gapIn + 0.3)), 0.6, 0.8));
  }
  // the balustrade up both sides, along its true curve, a pedestal wherever a flight meets a landing
  for (const r of stairRuns(path)) rails.run(r.pts, r.knots);
  // the arcade under the first flight
  for (const c of path.columns) {
    const [x, , z] = L(c.x, 0, c.z);
    St(strip(new THREE.CylinderGeometry(0.42, 0.52, c.h, 10, 1).translate(x, c.h / 2, z)), STONE);
    St(box(1.2, 0.5, 1.2, x, 0.25, z), IVORY);
    Au(strip(new THREE.CylinderGeometry(0.62, 0.42, 0.45, 10, 1).translate(x, c.h - 0.2, z)));
  }
  // flying buttresses under the last flights: from each spire-pier out to the stair where it passes over it
  const third = path.legs.findIndex((l) => l.bridge);
  for (let k = 0; k < 8; k++) {
    const b = 22.5 + k * 45;
    let lastY = -Infinity;
    for (const p of path.pts) {
      if (p.leg <= third || p.y > 124 || p.y < 62 || p.y - lastY < 20) continue;
      if (Math.abs(((((p.b - b) % 360) + 540) % 360) - 180) > 1.6) continue;
      const [ix, iz] = pol(b, 16.4), [ox, oz] = pol(p.b, p.r - hw + 0.1);
      St(beam([ix, p.y - 7.5, iz], [ox, p.y - 1.3, oz], 0.85, 1.2));
      St(beam([ix, p.y - 9.8, iz], [ox, p.y - 3.4, oz], 0.32, 0.32), IVORY);
      Au(box(1.0, 0.3, 1.0, ox, p.y - 1.25, oz, -p.b * D2R));
      lastY = p.y;
    }
  }
  // the balconies; the walk onto the third terrace; the join onto the Deck and the balustrade across the stair's end
  for (const l of path.legs) {
    if (l.balcony) {
      const [x, z] = pol(l.bm, l.R0 + hw + S.balcony - 1.5), y = l.y0, B = S.balcony;
      St(strip(new THREE.CylinderGeometry(B, B - 0.2, 0.55, 32, 1).translate(x, y - 0.275, z)), IVORY);
      St(strip(new THREE.CylinderGeometry(B - 0.4, 0.7, 5.5, 16, 1).translate(x, y - 3.3, z)));
      Au(strip(new THREE.TorusGeometry(B - 0.05, 0.1, 4, 40).rotateX(Math.PI / 2).translate(x, y - 0.3, z)));
      Ne(strip(new THREE.TorusGeometry(B + 0.02, 0.06, 4, 40).rotateX(Math.PI / 2).translate(x, y - 0.5, z)));
      // its balustrade round the part out past the stair (open over it: past where it's l.R0 + hw + 0.35 out)
      const rb = B - 0.15, rc = Math.hypot(x, z), rl = l.R0 + hw + 0.35, half = Math.acos(Math.max(-1, Math.min(1, (rl * rl - rc * rc - rb * rb) / (2 * rc * rb)))) / D2R;
      rails.run(arcPts(rb, l.bm - half, l.bm + half, y, x, z));
    }
    if (l.bridge) {
      const rIn = tierTop(P, 2) - 0.8, rOut = l.R0 - hw + 0.4, rm = (rIn + rOut) / 2, [x, z] = pol(l.bm, rm);
      St(box(S.bridge * 2 + 0.4, 0.6, rOut - rIn, x, l.y0 - 0.3, z, -l.bm * D2R), IVORY);
      for (const s of [-1, 1]) {
        const tb = l.bm + (s * (S.bridge + 0.14)) / (rm * D2R);
        rails.run(linePts(pol(tb, rIn), pol(tb, rOut), l.y0));
      }
    }
    if (l.deck) {
      const rIn = P.deck.r - 1.2, rOut = l.R0 - hw + 0.5;
      for (let i = 0; i < 4; i++) {
        const b0 = l.b0 + (l.sweep * i) / 4, b1 = l.b0 + (l.sweep * (i + 1)) / 4, bm = (b0 + b1) / 2, [x, z] = pol(bm, (rIn + rOut) / 2);
        St(box((b1 - b0) * D2R * rOut + 0.1, 0.6, rOut - rIn, x, l.y0 - 0.3, z, -bm * D2R), IVORY);
      }
      rails.run(linePts(pol(l.b1 + 0.3, P.deck.r - 0.6), pol(l.b1 + 0.3, l.R0 + hw + 0.3), l.y0));
    }
  }
}
