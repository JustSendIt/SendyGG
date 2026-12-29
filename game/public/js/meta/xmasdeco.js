// Christmas on everything (the owner, 2026-12-07: "add christmas decoration around the crystal palace and all the trees
// and buildings that also go away after dec 25th with the other decorations"). Part of xmas.js's decorations: built with
// them, shown and hidden with them (decorUp: from 1 December to the end of 31 December, Eastern time; the owner,
// 2026-12-25: up "until the end of the year"; the server's dates winning), nothing of it left in the world afterwards.
//
//   The Crystal Palace (palace.js `deco`): a garland laid along every balustrade's handrail (the terraces, both sides
//   of the Grand Stair, its balconies, the Deck), a bow at every third pedestal; a festoon on every tier's wall from
//   capital to capital, a bow on each; festoons round the Ascension Deck's rim and big baubles hung under it; a great
//   wreath on the front door and a garland round its arch; a wreath hung in the Ascension Gate; and a crown of lights
//   round the tallest spire under its star.
//   Every tree (trees.js wear()): string lights wound round the crown of oaks, birches, maples, apples, cherries and
//   pines and the clipped boxwood balls, baubles on the evergreens, swaying and shaking with the tree; the palms
//   (props.js) a string of lights wound up the trunk, swaying with it.
//   Every building (tools/xmas-dress.mjs reads each landmark's own model): lights along its outer roof edge, a wreath
//   over the front door, a garland round the doorway and up the entrance kit's two lamp posts; each once its model is in
//   (never on a far stand-in's shape).
//
// Warm white, red and green bulbs (no pink), twinkling gently (still with reduced motion), brighter at night into the
// bloom. What it costs: the palace's garland and trim, the buildings' garlands and wreaths (2 + 2 meshes), every fixed
// bulb in one cloud of points, one instanced mesh per dressed tree species near you, one per region's palms.
//   const deco = await createDeco({ meta, parent });   deco.update(dt, t, reduced) every frame while they're up
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "./layout.js";
import { POST_TOP, RAIL } from "./palace-rail.js";
import { VIEW } from "./view.js";
import { lightChip } from "../vr/see.js";
import { breath } from "../engine/breath.js";

const D2R = Math.PI / 180;
export const DECO = {
  season: { from: Date.UTC(2026, 11, 1), to: Date.UTC(2027, 0, 1, 5) }, // up from 1 December, down once 31 December is over in Eastern time (the server's dates win: game/meta/presents.json)
  bulb: { warm: "#ffd9a0", red: "#ff3b30", green: "#3fd36a" },
  greens: ["#1d6b39", "#2a8046", "#175a2f", "#36904f", "#24733f"],
  red: "#c8102e",
  gold: "#e2b65a",
  baubles: ["#c8102e", "#e2b65a", "#f4f0ff", "#1f8a4c"],
  space: { rail: 0.6, eave: 0.5, swag: 0.45, tree: 0.5 }, // m between bulbs
  phone: { space: 1.7, trees: 20, reach: 55, sides: 3 },
  trees: { n: 48, reach: 85 }, // dressed trees of each species, nearest first, within this many metres
  dressed: { oak: { lights: 1 }, birch: { lights: 1 }, maple: { lights: 1 }, apple: { lights: 1 }, cherry: { lights: 1 }, pine: { lights: 1, baubles: 16 }, boxwood: { lights: 0.6, baubles: 6 } },
  palace: { far: 320 }, // m: its garland and trim drawn from nearer than this (× the render distance); the bulbs always
};

/** Are the decorations up at `now` (ms)? ?xmas=1 (`force` "1") puts them up any day, "0" never; else from..to. */
export function decorUp(now, decor, force = null) {
  return force === "1" || (force !== "0" && now >= decor.from && now < decor.to);
}

// --- the pieces -------------------------------------------------------------------------------------------------------
const pick = (R, list) => list[Math.floor(R() * list.length) % list.length];
/** A bulb's colour: mostly warm white, some red and green (`mix` the coloured share). */
const bulbColour = (R, mix = 0.4) => {
  const u = R();
  return u < 1 - mix ? DECO.bulb.warm : u < 1 - mix / 2 ? DECO.bulb.red : DECO.bulb.green;
};
/** A path resampled every `step` m (open polyline of [x, y, z]). */
export function resample(path, step) {
  const out = [path[0]];
  let carry = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let s = step - carry;
    for (; s < L; s += step) {
      const t = s / L;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    carry = L - (s - step);
  }
  const last = path.at(-1);
  if (Math.hypot(last[0] - out.at(-1)[0], last[1] - out.at(-1)[1], last[2] - out.at(-1)[2]) > step * 0.25) out.push(last);
  return out;
}
/**
 * A garland along `path`: a bristly tube of evergreen (its radius `r` give or take, each ring turned a little from the
 * last), dark and light greens, into `G` ({ P, N, C, I } arrays). Closed: the last ring joins the first.
 */
export function garland(G, path, r, { sides = 5, step = 0.5, seed = 1, closed = false } = {}) {
  const pts = resample(closed ? [...path, path[0]] : path, step);
  if (closed) pts.pop();
  const R = rng(seed), n = pts.length, base = G.P.length / 3, col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    (tx /= tl), (ty /= tl), (tz /= tl);
    const ref = Math.abs(ty) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let sx = ty * ref[2] - tz * ref[1], sy = tz * ref[0] - tx * ref[2], sz = tx * ref[1] - ty * ref[0];
    const sl = Math.hypot(sx, sy, sz) || 1;
    (sx /= sl), (sy /= sl), (sz /= sl);
    const ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx;
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2 + i * 0.9, c = Math.cos(ang), s = Math.sin(ang), rad = r * (0.72 + 0.56 * R());
      const dx = sx * c + ux * s, dy = sy * c + uy * s, dz = sz * c + uz * s;
      G.P.push(pts[i][0] + dx * rad, pts[i][1] + dy * rad, pts[i][2] + dz * rad);
      G.N.push(dx, dy, dz);
      col.set(pick(R, DECO.greens)).multiplyScalar(0.75 + 0.5 * R());
      G.C.push(col.r, col.g, col.b);
    }
  }
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let j = 0; j < sides; j++) {
      const a = base + i * sides + j, b = base + i * sides + ((j + 1) % sides), c = base + ((i + 1) % n) * sides + j, d = base + ((i + 1) % n) * sides + ((j + 1) % sides);
      G.I.push(a, c, b, b, c, d);
    }
  return pts;
}
/** Bulbs along a garland's points (every `space` m), on its top and either side: [x, y, z, size, colour]. */
export function bulbsAlong(out, pts, r, space, { seed = 1, size = 0.07, mix = 0.4, colour = null } = {}) {
  const R = rng(seed + 7);
  let s = 0, k = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    for (; s < L; s += space, k++) {
      const t = s / L, side = (k % 3) - 1;
      // (round the garland: on top, then to one side and the other)
      const tx = (b[0] - a[0]) / (L || 1), tz = (b[2] - a[2]) / (L || 1);
      out.push([a[0] + (b[0] - a[0]) * t - tz * side * r * 0.8, a[1] + (b[1] - a[1]) * t + r * (side ? 0.55 : 1), a[2] + (b[2] - a[2]) * t + tx * side * r * 0.8, size, colour ?? bulbColour(R, mix)]);
    }
    s -= L;
  }
  return out;
}
const newG = () => ({ P: [], N: [], C: [], I: [] });
function geoOf(G) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(G.P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(G.N, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(G.C, 3));
  g.setIndex(G.I);
  return g;
}
/** A three.js geometry as a part: no uv, one colour, indexed (so it merges with the rest). */
function part(geo, colour) {
  geo.deleteAttribute("uv");
  if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
  const c = new THREE.Color(colour), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo;
}
/** A red bow, about `s` m across, facing +z, its knot at the origin (`low`: fewer facets, for the many small ones). */
export function bowGeo(s = 1, low = false) {
  const loops = [-1, 1].map((k) => part(new THREE.TorusGeometry(0.26, 0.075, low ? 3 : 5, low ? 7 : 12).scale(1, 0.62, 0.45).rotateZ(k * 0.35).translate(k * 0.26, 0.04, 0), DECO.red));
  const tails = [-1, 1].map((k) => part(new THREE.BoxGeometry(0.11, 0.5, 0.03).translate(0, -0.25, 0).rotateZ(k * 0.32).translate(k * 0.05, -0.04, 0.02), DECO.red));
  const knot = part(new THREE.IcosahedronGeometry(0.1, 0), DECO.red);
  return mergeGeometries([...loops, ...tails, knot]).scale(s, s, s);
}
/** A wreath of radius 1 (m) facing +z, its middle at the origin: evergreen, red berries, a bow at its foot. */
export function wreathGeo(seed = 3, sides = 6, low = false) {
  const G = newG(), ring = [], m = low ? 18 : 28;
  for (let i = 0; i < m; i++) ring.push([Math.cos((i / m) * Math.PI * 2), Math.sin((i / m) * Math.PI * 2), 0]);
  garland(G, ring, 0.3, { sides, step: (Math.PI * 2) / m, seed, closed: true });
  const R = rng(seed + 1), berries = [];
  for (let i = 0; i < (low ? 7 : 11); i++) {
    const a = R() * Math.PI * 2, rr = 1 + (R() - 0.5) * 0.35;
    if (Math.sin(a) < -0.75) continue; // (the bow's there)
    berries.push(part(new THREE.IcosahedronGeometry(0.075, 0).translate(Math.cos(a) * rr, Math.sin(a) * rr, 0.24), "#d0102a"));
  }
  return mergeGeometries([geoOf(G), ...berries, bowGeo(0.9, low).translate(0, -1.02, 0.22)]);
}
/** A glossy bauble of radius r, its cap (and the hoop it hangs by) at the top, its middle at the origin. */
export function baubleGeo(r, colour, detail = 1) {
  return mergeGeometries([part(new THREE.IcosahedronGeometry(r, detail), colour), part(new THREE.CylinderGeometry(r * 0.24, r * 0.24, r * 0.22, 8).translate(0, r * 1.02, 0), DECO.gold), part(new THREE.TorusGeometry(r * 0.12, r * 0.03, 4, 8).translate(0, r * 1.2, 0), DECO.gold)]);
}
/** A small round shape, indexed (an octahedron: 6 corners; or an icosahedron: 12), radius r, stretched `sy` up. */
export function gem(r, sy = 1, ico = false) {
  const t = (1 + Math.sqrt(5)) / 2;
  const V = ico ? [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] : [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const F = ico
    ? [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
    : [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2]; // (three.js's own, wound outward)
  const P = [], N = [];
  for (const v of V) {
    const l = Math.hypot(...v);
    P.push((v[0] / l) * r, (v[1] / l) * r * sy, (v[2] / l) * r);
    N.push(v[0] / l, v[1] / l, v[2] / l);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(F);
  return g;
}
/** A sagging line from a to b (n points): a parabola `sag` m deep at its middle. */
const swag = (a, b, sag, n = 12) => Array.from({ length: n + 1 }, (_, i) => {
  const u = i / n;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u];
});

// --- the Crystal Palace -------------------------------------------------------------------------------------------------
const pol = (b, r) => [Math.sin(b * D2R) * r, -Math.cos(b * D2R) * r];
/** A frame on the palace's face at bearing b, r out: at(u, y, out) is u along it, y up, `out` further out. */
const frameAt = (b, r) => {
  const [x, z] = pol(b, r), t = [Math.cos(b * D2R), Math.sin(b * D2R)], n = [Math.sin(b * D2R), -Math.cos(b * D2R)];
  return { at: (u, y, out = 0) => [x + t[0] * u + n[0] * out, y, z + t[1] * u + n[1] * out], ry: -b * D2R + Math.PI };
};
/**
 * The palace's Christmas (its `deco`, palace.js): { green: geometry, trim: geometry, bulbs: [[x, y, z, size, colour]],
 * anchors } in world metres. `blocked(x, y, z)` says a point is where someone walks (the Grand Stair hugging a tier): a
 * festoon through it isn't hung. anchors: [{ what, at, tol }] where each thing meets the palace (within tol m of its
 * stone, gold or crystal: the tests' "nothing floats").
 */
export function palaceParts(D, { phone = false, blocked = () => false } = {}) {
  const G = newG(), trim = [], bulbs = [], anchors = [], W = (p) => [p[0] + D.x, p[1], p[2] + D.z];
  const touch = (what, at, tol) => anchors.push({ what, at, tol });
  const sp = phone ? DECO.phone.space : 1, sides = phone ? DECO.phone.sides : 5;
  let seed = 1;
  // the balustrades: a garland laid on each handrail from pedestal to pedestal, a bow on every fourth pedestal
  const top = RAIL.cap + 0.143, gr = 0.085, post = RAIL.post / 2 + 0.06;
  for (const { R: run, posts } of D.rails) {
    for (let k = 0; k < posts.length - 1; k++) {
      const s0 = posts[k] + post, s1 = posts[k + 1] - post;
      if (s1 - s0 < 0.4) continue;
      const path = [];
      for (let s = s0; s < s1 + 1e-6; s += Math.min(0.5, (s1 - s0) / 2)) {
        const [x, y, z] = run.at(Math.min(s, s1));
        path.push(W([x, y + top + gr * 0.7, z]));
      }
      const pts = garland(G, path, gr, { sides, step: phone ? 0.8 : 0.5, seed: seed++ });
      bulbsAlong(bulbs, pts, gr, DECO.space.rail * sp, { seed, size: 0.06, mix: 0.3 });
      touch("rail garland", [pts[pts.length >> 1][0], pts[pts.length >> 1][1] - gr, pts[pts.length >> 1][2]], 0.12);
    }
    posts.forEach((s, k) => {
      if (k % (phone ? 6 : 4)) return;
      const [x, y, z, tx, tz] = run.at(s);
      // (where a garland comes in to the pedestal, over its end, turned to the walk)
      const at = W([x - tx * (RAIL.post / 2 + 0.07), y + top + gr + 0.06, z - tz * (RAIL.post / 2 + 0.07)]);
      trim.push(bowGeo(0.42, true).rotateY(Math.atan2(tz, -tx)).translate(...at));
      touch("rail bow", at, 0.25);
    });
  }
  // each tier's wall: a festoon from capital to capital (facets the Grand Stair hugs, the buttresses' arches meet and the
  // front door's are left bare), a bow on each capital it hangs from
  const fc = Math.cos(7.5 * D2R);
  D.tiers.forEach((T, i) => {
    const wallR = (y) => T.r + ((T.rt - T.r) * (y - T.y0)) / (T.top - T.y0), y0 = T.yc - 0.3, sag = i === 1 ? 1.2 : 1.5;
    const hung = new Set();
    for (let k = 0; k < 24; k++) {
      const b0 = 7.5 + k * 15, mid = b0 + 7.5, sd = seed++; // (a seed each, hung or not: the rest stay as they are)
      if (i === 0 && D.buttress.some((b) => Math.abs(((mid - b + 540) % 360) - 180) < 1)) continue;
      const path = [];
      for (let j = 0; j <= 14; j++) {
        const u = j / 14, b = b0 + 15 * u, y = y0 - sag * 4 * u * (1 - u);
        const face = (wallR(y) * fc) / Math.cos((b - mid) * D2R), cap = wallR(y0 - 0.1) + 0.85;
        const r = cap + (face + 0.5 - cap) * Math.min(1, Math.min(u, 1 - u) / 0.22);
        const [x, z] = pol(b, r);
        path.push(W([x, y, z]));
      }
      if (path.some((p) => blocked(...p))) continue;
      const pts = garland(G, path, 0.3, { sides, step: phone ? 0.8 : 0.5, seed: sd });
      bulbsAlong(bulbs, pts, 0.3, DECO.space.swag * sp * 1.4, { seed: sd + 1, size: 0.11, mix: 0.6 });
      hung.add(k).add((k + 1) % 24);
      touch("tier festoon", pts[0], 0.45);
      touch("tier festoon", pts.at(-1), 0.45);
      if (i === 2 && k % 3 === 1) {
        // a big bauble from the third tier's festoons, now and then
        const lo = pts[Math.floor(pts.length / 2)];
        trim.push(baubleGeo(0.75, DECO.baubles[(k / 3) % 4 | 0]).translate(lo[0], lo[1] - 1.25, lo[2]));
        trim.push(part(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 4).translate(lo[0], lo[1] - 0.35, lo[2]), DECO.gold));
      }
    }
    for (const k of hung) {
      const b = 7.5 + k * 15, [x, z] = pol(b, wallR(y0 - 0.1) + 0.85);
      trim.push(bowGeo(1.1, true).rotateY(-b * D2R + Math.PI).translate(...W([x, y0 - 0.15, z])));
      touch("tier bow", W([x, y0 - 0.15, z]), 0.3);
    }
  });
  // the Ascension Deck's rim: festoons round it (not over the stair's way up), big baubles hung under it
  {
    const { r, y, gap } = D.deck, rr = r + 0.68, inGap = (b) => b > gap[0] - 9 && b < gap[1] + 9;
    for (let k = 0; k < 24; k++) {
      const b0 = k * 15, sd = seed++;
      if (inGap(b0) || inGap(b0 + 15) || inGap(b0 + 7.5)) continue;
      const path = [];
      for (let j = 0; j <= 12; j++) {
        const u = j / 12, [x, z] = pol(b0 + 15 * u, rr);
        path.push(W([x, y - 0.6 - 1.2 * 4 * u * (1 - u), z]));
      }
      if (path.some((p) => blocked(...p))) continue;
      const pts = garland(G, path, 0.28, { sides, step: phone ? 0.8 : 0.5, seed: sd });
      bulbsAlong(bulbs, pts, 0.28, DECO.space.swag * sp * 1.3, { seed: sd + 1, size: 0.1, mix: 0.5 });
      touch("deck festoon", pts[0], 0.4);
      const [bx, bz] = pol(b0, rr);
      trim.push(bowGeo(0.9, true).rotateY(-b0 * D2R + Math.PI).translate(...W([bx, y - 0.45, bz])));
    }
    for (let k = 0; k < 8; k++) {
      const b = 22.5 + k * 45;
      if (inGap(b)) continue;
      // (tied on the rim's gilt band, hung on a ribbon under it)
      const [x, z] = pol(b, r + 0.47), cy = y - 3.9, p = W([x, cy, z]);
      if (blocked(...p)) continue;
      trim.push(baubleGeo(1.0, DECO.baubles[k % 4]).translate(...p));
      trim.push(part(new THREE.CylinderGeometry(0.035, 0.035, 1.95, 4).translate(p[0], y - 1.725, p[2]), DECO.red));
      const [bx, bz] = pol(b, r + 0.5);
      trim.push(bowGeo(0.8, true).rotateY(-b * D2R + Math.PI).translate(...W([bx, y - 0.75, bz])));
      touch("deck bauble's ribbon", W([x, y - 0.75, z]), 0.2);
    }
  }
  // the front door: a great wreath on its crystal leaf, a garland round its gilt arch
  {
    const { b, r, w, h } = D.door, F = frameAt(b, r);
    trim.push(wreathGeo(11).scale(1.6, 1.6, 1.6).rotateY(F.ry).translate(...W(F.at(0, 6.4, 0.42))));
    touch("front door's wreath", W(F.at(0, 6.4 + 1.6, 0.42 - 0.3)), 0.25);
    const arch = [F.at(-w, 0.6, 0.72), F.at(-w, h, 0.72), F.at(-w * 0.5, h + 1.9, 0.72), F.at(0, h + 3.5, 0.72), F.at(w * 0.5, h + 1.9, 0.72), F.at(w, h, 0.72), F.at(w, 0.6, 0.72)].map(W);
    const pts = garland(G, arch, 0.3, { sides, step: 0.35, seed: seed++ });
    bulbsAlong(bulbs, pts, 0.3, DECO.space.swag * sp, { seed, size: 0.09, mix: 0.5 });
    trim.push(bowGeo(1.0).rotateY(F.ry).translate(...W(F.at(0, h + 3.5, 1.0))));
    for (const k of [0.15, 0.5, 0.85]) touch("front door's garland", pts[Math.floor(pts.length * k)], 0.45);
  }
  // the Ascension Gate: a garland along its arch, a wreath hung from its point
  {
    const { b, r, w, h, y } = D.gate, F = frameAt(b, r);
    const arch = [F.at(-w, y + h + 0.3, 0.5), F.at(0, y + h + 2.9, 0.5), F.at(w, y + h + 0.3, 0.5)].map(W);
    const pts = garland(G, swag(arch[0], arch[1], -0.05, 6).concat(swag(arch[1], arch[2], -0.05, 6).slice(1)), 0.2, { sides, step: 0.3, seed: seed++ });
    bulbsAlong(bulbs, pts, 0.2, DECO.space.swag * sp, { seed, size: 0.08, mix: 0.4 });
    trim.push(wreathGeo(12).scale(0.72, 0.72, 0.72).rotateY(F.ry).translate(...W(F.at(0, y + h + 1.15, 0))));
    trim.push(part(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 4).translate(...W(F.at(0, y + h + 2.35, 0))), DECO.red));
    touch("gate wreath's ribbon", W(F.at(0, y + h + 2.82, 0)), 0.3);
    touch("gate garland", pts[pts.length >> 1], 0.45);
  }
  // the crown of lights: rings round the tallest spire under its star, strands down its faces
  {
    const { y0, top, R0 } = D.spire, at = (yy) => R0 + ((0.3 - R0) * (yy - y0)) / (top - y0);
    for (const dy of [3, 8, 14, 21, 29]) {
      const yy = top - dy, rr = at(yy) + 0.12, n = Math.max(8, Math.round((Math.PI * 2 * rr) / 0.45));
      for (let k = 0; k < n; k++) {
        const [x, z] = pol((k / n) * 360, rr);
        bulbs.push([...W([x, yy, z]), 0.32, k % 4 ? DECO.bulb.warm : DECO.gold]);
        if (!k) touch("spire's crown", W([x, yy, z]), 0.3);
      }
    }
    for (let k = 0; k < 8; k++)
      for (let yy = top - 2; yy > top - 34; yy -= 1.1) {
        const [x, z] = pol(k * 45 + 22.5, at(yy) + 0.12);
        bulbs.push([...W([x, yy, z]), 0.28, DECO.bulb.warm]);
      }
  }
  return { green: geoOf(G), trim: trim.length ? mergeGeometries(trim) : null, bulbs, anchors };
}

// --- the buildings -------------------------------------------------------------------------------------------------------
/**
 * One landmark's Christmas from its dressing (tools/xmas-dress.mjs: the model's metres), placed by `M` (its model's
 * world matrix, its scale `k`): { green: { P, N, C, I }, bulbs, wreaths: [Matrix4] } in world metres.
 */
export function buildingParts(dress, M, k, { phone = false, seed = 1 } = {}) {
  const G = newG(), bulbs = [], wreaths = [], sp = phone ? DECO.phone.space : 1, sides = phone ? DECO.phone.sides : 5;
  const v = new THREE.Vector3(), W = (p) => v.set(p[0], p[1], p[2]).applyMatrix4(M).toArray();
  const R = rng(seed), palette = R(); // (each building its own lights: warm white, or warm white with red and green)
  for (const run of dress?.eaves ?? []) {
    const pts = resample(run, (DECO.space.eave * sp) / k).map(W);
    for (const p of pts) bulbs.push([p[0], p[1] + 0.04, p[2], 0.065, palette < 0.5 ? DECO.bulb.warm : bulbColour(R, 0.45)]);
  }
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3();
  M.decompose(t, q, s);
  for (const [x, y, z, r] of dress?.wreaths ?? []) wreaths.push(new THREE.Matrix4().compose(new THREE.Vector3(...W([x, y, z])), q, new THREE.Vector3(r * k, r * k, r * k)));
  if (dress?.swag) {
    const pts = garland(G, dress.swag.map(W), 0.13 * Math.min(k, 1.4), { sides, step: 0.3, seed: seed + 1 });
    bulbsAlong(bulbs, pts, 0.13, DECO.space.swag * sp, { seed, size: 0.06, mix: 0.5 });
  }
  for (const [x, z, top, r] of dress?.posts ?? []) {
    const path = [], h0 = 0.35, h1 = Math.max(h0 + 0.6, top - 0.75), turns = 3.2;
    for (let j = 0; j <= 40; j++) {
      const u = j / 40, a = u * turns * Math.PI * 2;
      path.push(W([x + Math.cos(a) * (r + 0.05), h0 + (h1 - h0) * u, z + Math.sin(a) * (r + 0.05)]));
    }
    const pts = garland(G, path, 0.07 * Math.min(k, 1.4), { sides: Math.min(sides, 4), step: 0.2, seed: seed + 2 });
    bulbsAlong(bulbs, pts, 0.07, 0.4 * sp, { seed: seed + 3, size: 0.05, mix: 0.6 });
  }
  return { green: G, bulbs, wreaths };
}

// --- the trees ---------------------------------------------------------------------------------------------------------
/**
 * The lights (and on an evergreen, baubles) a tree of a species wears, from its near geometry (trees.js
 * speciesGeometry: its leaf cards): a helix round the crown, each bulb tucked just inside the outermost leaves at its
 * height and bearing, each taking the bend of the leaf nearest it (aWind.x) so it moves with the crown. Model metres.
 * → geometry (position, normal, color, aWind, aGlow: [lit, seed])
 */
export function treeWearGeo(geo, { lights = 1, baubles = 0, space = DECO.space.tree, seed = 5 } = {}) {
  const P = geo.attributes.position, L = geo.attributes.aLeaf, Wd = geo.attributes.aWind, leaf = [];
  for (let i = 0; i < P.count; i++) if (L.getX(i) > 0.5) leaf.push(i);
  if (!leaf.length) return null;
  let y0 = Infinity, y1 = -Infinity;
  for (const i of leaf) (y0 = Math.min(y0, P.getY(i))), (y1 = Math.max(y1, P.getY(i)));
  // the crown's outer reach by height (0.3 m) and bearing (15°), round each height's own middle
  const NY = Math.max(2, Math.ceil((y1 - y0) / 0.3)), NB = 24, mid = new Float32Array(NY * 3), reach = new Float32Array(NY * NB);
  for (const i of leaf) {
    const b = Math.min(NY - 1, Math.floor((P.getY(i) - y0) / 0.3));
    (mid[b * 3] += P.getX(i)), (mid[b * 3 + 1] += P.getZ(i)), mid[b * 3 + 2]++;
  }
  for (let b = 0; b < NY; b++) if (mid[b * 3 + 2]) (mid[b * 3] /= mid[b * 3 + 2]), (mid[b * 3 + 1] /= mid[b * 3 + 2]);
  for (const i of leaf) {
    const b = Math.min(NY - 1, Math.floor((P.getY(i) - y0) / 0.3)), dx = P.getX(i) - mid[b * 3], dz = P.getZ(i) - mid[b * 3 + 1];
    const a = Math.floor((((Math.atan2(dz, dx) / (Math.PI * 2)) % 1) + 1) % 1 * NB) % NB;
    reach[b * NB + a] = Math.max(reach[b * NB + a], Math.hypot(dx, dz));
  }
  const R = rng(seed), out = { P: [], N: [], C: [], W: [], G: [], I: [] }, col = new THREE.Color();
  const nearest = (x, y, z) => {
    let best = leaf[0], bd = Infinity;
    for (const i of leaf) {
      const d = (P.getX(i) - x) ** 2 + (P.getY(i) - y) ** 2 + (P.getZ(i) - z) ** 2;
      if (d < bd) (bd = d), (best = i);
    }
    return [best, Math.sqrt(bd)];
  };
  const spots = [];
  const put = (shape, x, y, z, colour, lit) => {
    const [near, d] = nearest(x, y, z);
    if (d > 0.3) return; // (a gap in the leaves there: nothing to hang it on)
    spots.push([x, y, z, lit]);
    const base = out.P.length / 3, w = Wd.getX(near), sd = R();
    col.set(colour);
    const p = shape.attributes.position, n = shape.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      out.P.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
      out.N.push(n.getX(i), n.getY(i), n.getZ(i));
      out.C.push(col.r, col.g, col.b);
      out.W.push(w, 0, 0, 0); // (the trunk's bend and the shake; no flutter: a bulb is no leaf)
      out.G.push(lit, sd);
    }
    for (const i of shape.index.array) out.I.push(base + i);
  };
  const bulb = gem(0.06, 1.35);
  const spot = (y, a, inset) => {
    const b = Math.min(NY - 1, Math.max(0, Math.floor((y - y0) / 0.3))), ai = Math.floor((((a / (Math.PI * 2)) % 1) + 1) % 1 * NB) % NB, r = reach[b * NB + ai];
    return r > 0.15 ? [mid[b * 3] + Math.cos(a) * r * inset, y, mid[b * 3 + 1] + Math.sin(a) * r * inset] : null;
  };
  if (lights) {
    // up round the crown (from a little over its lowest leaves to a little under its top), about a metre a turn
    const ya = y0 + (y1 - y0) * 0.12, yb = y0 + (y1 - y0) * 0.92, pitch = 1.0 / lights;
    let a = R() * Math.PI * 2, y = ya;
    while (y < yb) {
      const p = spot(y, a, 0.9);
      if (p) put(bulb, ...p, bulbColour(R, 0.4), 1);
      const r = Math.max(0.3, reach[Math.min(NY - 1, Math.floor((y - y0) / 0.3)) * NB] || 1);
      const da = space / r;
      a += da;
      y += (pitch * da) / (Math.PI * 2);
    }
  }
  for (let k = 0; k < baubles; k++) {
    const y = y0 + (y1 - y0) * (0.15 + 0.7 * R()), p = spot(y, R() * Math.PI * 2, 0.86);
    if (!p) continue;
    put(gem(0.09 + R() * 0.04, 1, true), ...p, pick(R, DECO.baubles), 0);
  }
  if (!out.P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out.N, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(out.C, 3));
  g.setAttribute("aWind", new THREE.Float32BufferAttribute(out.W, 4));
  g.setAttribute("aLeaf", new THREE.Float32BufferAttribute(new Float32Array((out.P.length / 3) * 2), 2));
  g.setAttribute("aGlow", new THREE.Float32BufferAttribute(out.G, 2));
  g.setIndex(out.I);
  g.computeBoundingSphere();
  g.userData.spots = spots; // ([x, y, z, lit] each: the tests)
  return g;
}
/** A palm's string of lights: wound up its trunk (read off its own model: `geo`, the trunk's middle and girth by
 *  height) from a little over the sand to under its fronds. Model metres; aGlow as treeWearGeo's. */
export function palmWearGeo(geo, h, { space = 0.45, seed = 9 } = {}) {
  const P = geo.attributes.position, NY = 24, y0 = 0.5, y1 = h * 0.66, mid = new Float32Array(NY * 3), girth = new Float32Array(NY);
  const bin = (y) => Math.floor(((y - y0) / (y1 - y0)) * NY);
  for (let i = 0; i < P.count; i++) {
    const b = bin(P.getY(i));
    if (b < 0 || b >= NY || Math.hypot(P.getX(i), P.getZ(i)) > 1.2) continue;
    (mid[b * 3] += P.getX(i)), (mid[b * 3 + 1] += P.getZ(i)), mid[b * 3 + 2]++;
  }
  for (let b = 0; b < NY; b++) if (mid[b * 3 + 2]) (mid[b * 3] /= mid[b * 3 + 2]), (mid[b * 3 + 1] /= mid[b * 3 + 2]);
  for (let i = 0; i < P.count; i++) {
    const b = bin(P.getY(i));
    if (b < 0 || b >= NY || !mid[b * 3 + 2]) continue;
    const d = Math.hypot(P.getX(i) - mid[b * 3], P.getZ(i) - mid[b * 3 + 1]);
    if (d < 0.8) girth[b] = Math.max(girth[b], d);
  }
  const R = rng(seed), out = { P: [], N: [], C: [], G: [], I: [] }, col = new THREE.Color();
  const bulb = gem(0.055, 1.35);
  let a = 0;
  for (let y = y0 + 0.1; y < y1; ) {
    const b = Math.min(NY - 1, Math.max(0, bin(y)));
    if (mid[b * 3 + 2]) {
      const r = girth[b] + 0.06, x = mid[b * 3] + Math.cos(a) * r, z = mid[b * 3 + 1] + Math.sin(a) * r, base = out.P.length / 3, sd = R();
      col.set(bulbColour(R, 0.4));
      const p = bulb.attributes.position, n = bulb.attributes.normal;
      for (let i = 0; i < p.count; i++) out.P.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z), out.N.push(n.getX(i), n.getY(i), n.getZ(i)), out.C.push(col.r, col.g, col.b), out.G.push(0.55, sd); // (a light garland: softer than a tree's)
      for (const i of bulb.index.array) out.I.push(base + i);
      const da = space / Math.max(0.15, r);
      a += da;
      y += (1.0 * da) / (Math.PI * 2);
    } else y += 0.1;
  }
  if (!out.P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(out.P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(out.N, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(out.C, 3));
  g.setAttribute("aGlow", new THREE.Float32BufferAttribute(out.G, 2));
  g.setIndex(out.I);
  g.computeBoundingSphere();
  return g;
}

// --- drawing them --------------------------------------------------------------------------------------------------------
const GLOW_VERT = /* glsl */ `
attribute vec3 aGlow; // size (m), seed, shown
attribute vec3 color;
uniform float uDecoT, uDecoNight, uScale;
varying vec3 vCol;
varying float vCore, vHalo;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float s = aGlow.y;
  // a slow breath each, a few dimming for a moment now and then
  float tw = 0.8 + 0.2 * sin(uDecoT * (0.6 + s * 1.4) + s * 60.0);
  tw *= 1.0 - 0.5 * smoothstep(0.94, 1.0, sin(uDecoT * (0.23 + s * 0.19) + s * 23.0));
  float halo = mix(2.2, 6.5, uDecoNight);
  bool on = aGlow.z > 0.5;
  gl_PointSize = on ? clamp(aGlow.x * halo * uScale / max(0.5, -mv.z), 1.5, 140.0) : 0.0;
  gl_Position = on ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
  vCol = color * tw;
  vCore = 1.0 / halo;
  vHalo = 0.3 + 0.7 * uDecoNight;
}`;
const GLOW_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vCore, vHalo;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = 1.0 - smoothstep(vCore * 0.55, vCore * 1.05, d);
  float halo = exp(-d * d * 5.5) * vHalo;
  gl_FragColor = vec4(vCol * (core * 2.4 + halo * 0.85), 1.0);
}`;
/** The worn lights' material (trees, palms): lit like a toy by day, the bulbs (aGlow.x) burning brighter at night, twinkling. */
function wornMaterial(U) {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: new THREE.Color("#4a4a4a") });
  m.name = "XmasWorn";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aGlow;\nvarying vec2 vDecoGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDecoGlow = aGlow;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uDecoT, uDecoNight;\nvarying vec2 vDecoGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          float s = vDecoGlow.y, tw = 0.8 + 0.2 * sin(uDecoT * (0.6 + s * 1.4) + s * 60.0);
          tw *= 1.0 - 0.5 * smoothstep(0.94, 1.0, sin(uDecoT * (0.23 + s * 0.19) + s * 23.0));
          totalEmissiveRadiance += vColor.rgb * vDecoGlow.x * (0.7 + 2.6 * uDecoNight) * tw;
        }`,
      );
  };
  m.customProgramCacheKey = () => "sendXmasWorn2";
  return m;
}

/** Everything above, in the world: built once (xmas.js buildDecor), in short steps, under `parent` (the decorations' one switch). */
export async function createDeco({ meta, parent, dress = null }) {
  const phone = lightChip();
  const low = phone || (meta.engine?.tier ?? 3) <= 1;
  const U = { uDecoT: { value: 0 }, uDecoNight: { value: 0 } };
  const group = new THREE.Group();
  group.name = "xmas-everything";
  parent.add(group);
  const stat = { palaceBulbs: 0, buildings: 0, buildingBulbs: 0, wreaths: 0, species: [], palms: 0, treesDressed: 0, triangles: 0 };
  const greenMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  greenMat.name = "XmasGreen";
  const trimMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: new THREE.Color("#666666") });
  trimMat.name = "XmasTrim";
  const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

  // every fixed bulb (the palace's, the buildings'): one cloud of points, room for all of them from the start
  const cloud = [];
  const palace = meta.palaceDeco ?? null;
  let palaceMesh = null;
  if (palace) {
    const blocked = (x, y, z) => meta.colliders.ground(x, z, y + 0.3, 0) > y - 2.3; // (a floor someone walks on, from a head height under it up to just over it)
    const P = palaceParts(palace, { phone: low, blocked });
    palaceMesh = new THREE.Group();
    palaceMesh.name = "xmas-palace";
    for (const [geo, mat, name] of [[P.green, greenMat, "xmas-palace-green"], [P.trim, trimMat, "xmas-palace-trim"]]) {
      if (!geo) continue;
      const m = new THREE.Mesh(geo, mat);
      m.name = name;
      m.castShadow = false;
      palaceMesh.add(m);
      stat.triangles += tris(geo);
    }
    group.add(palaceMesh);
    for (const b of P.bulbs) cloud.push([...b, 1]);
    stat.palaceBulbs = P.bulbs.length;
  }

  await breath();
  // the buildings: each landmark's lights, garlands and wreaths worked out now (from its dressing and its place), put
  // in only once its model is (a far stand-in has another shape)
  const plans = new Map(); // id -> { bulbs: [from, n], green: [from, n], wreaths: [from, n], done }
  const greenAll = newG(), wreathMats = [];
  const LM = meta.landmarks ?? {};
  for (const [id, pl] of meta.places ?? []) {
    const e = LM[id], d = e?.file && dress?.[e.file];
    if (!d || !pl.grp) continue;
    await breath();
    const [fw, fd] = e.footprint ?? [18, 18], k = Math.min(pl.p.grow ?? 1, (pl.p.fit * 2 + 2.4) / Math.max(fw, fd, 1)); // (world.js swapIn's)
    pl.grp.updateWorldMatrix(true, false);
    const M = pl.grp.matrixWorld.clone().multiply(new THREE.Matrix4().makeScale(k, k, k));
    const B = buildingParts(d, M, k, { phone: low, seed: plans.size + 1 });
    const g0 = greenAll.P.length / 3, i0 = greenAll.I.length;
    greenAll.P.push(...B.green.P), greenAll.N.push(...B.green.N), greenAll.C.push(...B.green.C), greenAll.I.push(...B.green.I.map((i) => i + g0));
    plans.set(id, { bulbs: [cloud.length, B.bulbs.length], green: [g0, B.green.P.length / 3, i0, B.green.I.length], wreaths: [wreathMats.length, B.wreaths.length], done: false });
    for (const b of B.bulbs) cloud.push([...b, 0]);
    wreathMats.push(...B.wreaths);
  }
  // (the garlands drawn from one buffer: a building's vertices sit folded away at its first point until it's in)
  const greenPos = new Float32Array(greenAll.P);
  const bGeo = geoOf({ P: new Array(greenAll.P.length).fill(0), N: greenAll.N, C: greenAll.C, I: greenAll.I });
  bGeo.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const bGreen = new THREE.Mesh(bGeo, greenMat);
  bGreen.name = "xmas-buildings-green";
  bGreen.frustumCulled = false;
  group.add(bGreen);
  const wreath = new THREE.InstancedMesh(wreathGeo(4, low ? 4 : 5, true), trimMat, Math.max(1, wreathMats.length));
  wreath.name = "xmas-wreaths";
  wreath.frustumCulled = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < wreath.count; i++) wreath.setMatrixAt(i, zero);
  group.add(wreath);

  await breath();
  // the cloud itself
  const n = cloud.length, CP = new Float32Array(n * 3), CC = new Float32Array(n * 3), CG = new Float32Array(n * 3), col = new THREE.Color(), R = rng(77);
  cloud.forEach(([x, y, z, s, c, on], i) => {
    CP.set([x, y, z], i * 3);
    col.set(c);
    CC.set([col.r, col.g, col.b], i * 3);
    CG.set([s, R(), on], i * 3);
  });
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(CP, 3));
  glowGeo.setAttribute("color", new THREE.BufferAttribute(CC, 3));
  glowGeo.setAttribute("aGlow", new THREE.BufferAttribute(CG, 3).setUsage(THREE.DynamicDrawUsage));
  const glowU = { ...U, uScale: { value: 600 } };
  const glow = new THREE.Points(glowGeo, new THREE.ShaderMaterial({ uniforms: glowU, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.name = "xmas-bulbs";
  glow.frustumCulled = false;
  glow.renderOrder = 2;
  group.add(glow);

  /** A landmark's model is in: its lights, garlands and wreath go up. */
  function dressPlace(id) {
    const p = plans.get(id);
    if (!p || p.done) return;
    p.done = true;
    const [b0, bn] = p.bulbs, A = glowGeo.attributes.aGlow;
    for (let i = b0; i < b0 + bn; i++) A.array[i * 3 + 2] = 1;
    A.addUpdateRange(b0 * 3, bn * 3);
    A.needsUpdate = true;
    const [g0, gn] = p.green, PA = bGeo.attributes.position;
    PA.array.set(greenPos.subarray(g0 * 3, (g0 + gn) * 3), g0 * 3);
    PA.addUpdateRange(g0 * 3, gn * 3);
    PA.needsUpdate = true;
    const [w0, wn] = p.wreaths;
    for (let i = w0; i < w0 + wn; i++) wreath.setMatrixAt(i, wreathMats[i]);
    wreath.instanceMatrix.needsUpdate = true;
    stat.buildings++;
    stat.buildingBulbs += bn;
    stat.wreaths += wn;
  }
  for (const [id, pl] of meta.places ?? []) if (pl.glb) dressPlace(id);
  const offLoad = meta.bus?.on?.("assetLoaded", (e) => e?.kind === "landmark" && dressPlace(e.id));

  // the trees: lights (and baubles) worn by each dressed species, the nearest of each
  const T = window.metaTrees, worn = [];
  if (T?.wear && T.geometry) {
    for (const [sp, o] of Object.entries(DECO.dressed)) {
      const g = T.geometry(sp)?.[1];
      if (!g) continue;
      await breath();
      const geo = treeWearGeo(g, { ...o, space: DECO.space.tree * (low ? 1.5 : 1), baubles: low ? Math.ceil((o.baubles ?? 0) / 2) : o.baubles ?? 0, seed: sp.length * 7 });
      const h = geo && T.wear(sp, geo, wornMaterial(U), { n: low ? DECO.phone.trees : DECO.trees.n, reach: low ? DECO.phone.reach : DECO.trees.reach });
      if (!h) continue;
      h.mesh.name = `xmas-tree-${sp}`;
      group.add(h.mesh);
      worn.push(h);
      stat.species.push(sp);
    }
  }
  // the palms: a string of lights up each trunk, sharing the palms' own places (props.js), swaying as they do
  const palms = [];
  const byRegion = new Map(); // (props.js cuts each region's palms into cells, a mesh per part per cell)
  meta.scene?.traverse?.((o) => {
    if (!o.isInstancedMesh || !/^palm-/.test(o.name) || o.userData.sway == null) return;
    const region = o.name.split("-")[1];
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push(o);
  });
  for (const [region, list] of byRegion) {
    // one mesh a region: the palm's shape from each of its parts once, every palm's place from one part's cells
    await breath();
    const parts = new Map();
    for (const o of list) if (!parts.has(o.name)) parts.set(o.name, o.geometry);
    const geo = palmWearGeo(mergeGeometries([...parts.values()].map((g) => new THREE.BufferGeometry().setAttribute("position", g.attributes.position))), list[0].userData.sway);
    if (!geo) continue;
    const one = list.filter((o) => o.name === list[0].name), n = one.reduce((s, o) => s + o.count, 0);
    const m = new THREE.InstancedMesh(geo, list[0].userData.swaying(wornMaterial(U)), n), M = new THREE.Matrix4();
    let j = 0;
    for (const o of one) for (let i = 0; i < o.count; i++) (o.getMatrixAt(i, M), m.setMatrixAt(j++, M));
    m.matrixAutoUpdate = false;
    list[0].parent.updateWorldMatrix(true, false);
    m.matrix.copy(list[0].parent.matrixWorld);
    m.frustumCulled = false;
    m.name = `xmas-palms-${region}`;
    palms.push(m);
    stat.palms += n;
  }
  for (const m of palms) group.add(m);

  const px = new THREE.Vector2();
  return {
    group,
    update(dt, t, reduced) {
      U.uDecoT.value = reduced ? 0 : t;
      const st = meta.daynight?.state;
      U.uDecoNight.value = st ? st.night : 0.5;
      const cam = meta.camera, renderer = meta.engine?.renderer;
      if (renderer && cam) glowU.uScale.value = renderer.getDrawingBufferSize(px).y / (2 * Math.tan((cam.fov * Math.PI) / 360));
      if (palaceMesh && cam) palaceMesh.visible = Math.hypot(cam.position.x - palace.x, cam.position.z - palace.z) < DECO.palace.far * Math.max(0.6, VIEW.k) + cam.position.y * 0.5;
      let tb = 0;
      if (cam) for (const h of worn) tb += h.update(cam.position);
      stat.treesDressed = tb;
    },
    /** What's up and what it costs (tests and the console). */
    stats: () => ({ ...stat, bulbs: n, draws: (palaceMesh?.visible ? palaceMesh.children.length : 0) + 3 + worn.filter((h) => h.mesh.count).length + palms.length }),
    dressPlace,
    dispose() {
      offLoad?.();
      parent.remove(group);
    },
  };
}
