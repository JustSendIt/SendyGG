// What stands round each of Send Racing's ten courses (UNIVERSE.md §4 "Send Racing"): its woods and grass, its rocks, its
// town, and the things you'd remember it by (a fountain with a gilded rocket, a lighthouse, an oasis, a stone arch,
// windmills, a street of neon). Placed by the course's own seed, so every player sees the same place.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createTrees, leafSteps } from "../meta/trees.js";
import { createForest } from "../meta/ski/forest.js";
import { createWind } from "../meta/wind.js";
import { plantNature, bakedPlant, PLANT_KINDS } from "../meta/nature.js";
import { grove as plantGrove, lighthouse as beacon, afloat, sailboat, launch, barge, lathe, join, strip } from "../engine/coast.js";
import { createBigTrees } from "../engine/bigtrees.js";
import { createTufts } from "../engine/tufts.js";
import { createSward, grassField } from "../engine/sward.js";
import { waterMaterial } from "../engine/land.js";
import { createBuildings } from "./buildings.js";
import { surface, steel, darkSteel, meters } from "./trackside.js";
import { acc, canvasTex, col, instanced, paintGeo, std, byForm } from "./build.js";
import { fbm, noise } from "./themes.js";
import { lehmer as rngOf, seedOf, lerp } from "../helpers.js";


/** Street lamps: cast iron with a lantern, or a slim arm of light. */
function lampGeo(style) {
  if (style === "old") return join(...[
    paintGeo(lathe([[0.26, 0], [0.26, 0.12], [0.17, 0.2], [0.16, 0.7], [0.1, 0.82], [0.075, 1.0], [0.06, 3.6], [0.09, 3.66], [0.05, 3.74], [0.05, 4.1], [0.12, 4.16], [0.05, 4.24]], 16), "#1d2422"),
    paintGeo(new THREE.CylinderGeometry(0.27, 0.17, 0.56, 6, 1, true).translate(0, 4.54, 0), "#fff0cc"), paintGeo(lathe([[0.32, 4.82], [0.3, 4.9], [0.12, 5.06], [0.05, 5.12], [0.045, 5.28], [0, 5.32]], 6), "#1d2422"),
    ...[0, 1, 2, 3, 4, 5].map((k) => paintGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.58, 5).rotateZ(0.176).translate(0.225, 4.54, 0).rotateY((k * Math.PI) / 3 + Math.PI / 6), "#1d2422")),
  ].map(strip));
  const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0, 4.4, 0], [0, 6.6, 0.2], [0, 7.5, 1.1], [0, 7.7, 2.4]].map((p) => new THREE.Vector3(...p))), 26, 0.075, 10);
  return join(...[paintGeo(arm, "#2a2f36"), paintGeo(new THREE.BoxGeometry(0.34, 0.08, 1.1).translate(0, 7.7, 2.6), "#22262c"), paintGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 14).translate(0, 0.25, 0), "#22262c")].map(strip));
}

/** (a generator: engine/breath.js) */
export function* dressCourse({ K, TH, G, TS, tier, root, renderer, night, light }) {
  const T = K.T, def = K.def, half = T.half, L = T.length, theme = def.theme, rnd = rngOf(seedOf(def.id)), { heightAt, sea, inTunnel } = G, dry = (x, z) => G.dry(x, z) && !TS.taken(x, z), animated = [], culls = [], litSigns = [], f = {};
  const T1 = tier === 1 ? 0.4 : tier === 2 ? 0.75 : 1, many = (n) => Math.round(n * T1), add = TS.add;
  const vc = (o = {}) => std({ vertexColors: true, roughness: 0.8, ...o });
  // (the ground stands clear of the barriers and what lies outside them)
  const BACK = { berm: 6, snow: 4, rocks: 3.4 }[def.wall] ?? 1.6;

  /** n spots beside the road (dmin … dmax m from its edge); fit(x, z, near) may refuse one. */
  function beside(n, dmin, dmax, fit = dry, { tries = 6, bias = 1.4 } = {}) {
    const out = [], near = {};
    for (let k = 0; k < n * tries && out.length < n; k++) {
      const s = rnd() * L, sd = rnd() < 0.5 ? -1 : 1, d = dmin + rnd() ** bias * (dmax - dmin);
      if (inTunnel(s) && d < 50) continue;
      T.at(s, f);
      const yaw = f.yaw, x = f.x + f.rx * sd * (half + d), z = f.z + f.rz * sd * (half + d);
      T.nearest(x, z, -1, near);
      if (near.d < half + Math.max(BACK, dmin * 0.8) || TS.taken(x, z) || !fit(x, z, near)) continue;
      out.push({ x, z, y: heightAt(x, z), sd, yaw }); // (never its s: an instance's s is its size)
    }
    return out;
  }
  const slope = (x, z) => Math.hypot(heightAt(x + 1.5, z) - heightAt(x - 1.5, z), heightAt(x, z + 1.5) - heightAt(x, z - 1.5)) / 3;
  /** Rows of buildings facing the road along its straights and gentle corners, set back `back` m. */
  function streets(back, w0, w1, d0, d1, h0, h1, { gap = 0, every = 1 } = {}) {
    const out = [];
    for (const sd of [-1, 1]) {
      let s = rnd() * 10;
      while (s < L) {
        const w = w0 + rnd() * (w1 - w0), d = d0 + rnd() * (d1 - d0), h = h0 + rnd() * (h1 - h0);
        T.at(s + w / 2, f);
        const off = sd * (half + back + d / 2), x = f.x + f.rx * off, z = f.z + f.rz * off, a = {};
        let ok = rnd() < every && dry(x, z), lo = heightAt(x, z);
        for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, -0.5]]) {
          if (!ok) break;
          const px = x + f.fx * i * w + f.rx * sd * j * d, pz = z + f.fz * i * w + f.rz * sd * j * d;
          if (T.nearest(px, pz, -1, a).d < half + back - 0.6 || !dry(px, pz)) ok = false;
          lo = Math.min(lo, heightAt(px, pz));
        }
        for (const o of out) if (ok && Math.hypot(o.x - x, o.z - z) < Math.min(o.w + w, o.w + o.d) / 2 * 0.98) ok = false;
        if (ok) out.push({ x, z, y: lo, w, d, h, yaw: f.yaw, sd });
        s += w + gap + (rnd() < 0.1 ? 7 + rnd() * 12 : 0);
      }
    }
    return out;
  }
  /** Blocks filling the town behind its streets, and the skyline beyond (coarser, taller now and then). */
  function town(B, streetsAt, style, tints, { h = [14, 24], step = 34, reach = 330, tall = 0, roofC } = {}) {
    const { x0, z0, x1, z1 } = G.box, near = {}, put = (x, z, w, d, hh, yaw) => B.block({ x, z, y: TH.flatY, w, d, h: hh, yaw }, style, tints[Math.floor(rnd() * tints.length)], roofC);
    for (let x = x0; x < x1; x += step)
      for (let z = z0; z < z1; z += step) {
        const px = x + rnd() * 7, pz = z + rnd() * 7, w = step * (0.62 + rnd() * 0.26), d = step * (0.62 + rnd() * 0.26), r = Math.hypot(w, d) / 2;
        const dd = Math.min(...[[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([a, b]) => G.road(px + a, pz + b, near).d));
        if (dd < half + 24 || dd > reach || !dry(px, pz) || !dry(px + w / 2, pz) || !dry(px - w / 2, pz) || !dry(px, pz + d / 2) || !dry(px, pz - d / 2)) continue;
        if (streetsAt.some((o) => Math.hypot(o.x - px, o.z - pz) < r + Math.max(o.w, o.d) / 2 + 1)) continue;
        put(px, pz, w, d, h[0] + rnd() * (h[1] - h[0]) + (rnd() < tall ? 30 + rnd() * 60 : 0), Math.round(rnd()) * (Math.PI / 2));
      }
    if (tier === 1) return;
    for (let k = 0; k < many(230); k++) {
      const a = rnd() * Math.PI * 2, r = G.SPAN * 0.52 + rnd() * 780;
      put(G.cx + Math.cos(a) * r, G.cz + Math.sin(a) * r, 26 + rnd() * 34, 26 + rnd() * 30, h[0] * 1.1 + rnd() * (h[1] - h[0]) * 1.6 + (rnd() < tall * 1.6 ? 40 + rnd() * 90 : 0), rnd() * 6.28);
    }
  }

  // --- the woods, the grass, the rocks ---------------------------------------------------------------------------------------
  const wind = createWind({ x0: G.box.x0, z0: G.box.z0, x1: G.box.x1, z1: G.box.z1 }), still = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  still.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
  let trees = null, forest = null, planted = false;
  const wood = () => (trees ??= createTrees({ root, flora: { shared }, colliders: { circle() {} } }));
  const grow = (kind, region, list) => { if (tier > 1 && list.length) (planted = true), wood().plant(kind, region, list.map((p) => [p.x, p.z, p.y - 0.12]), rnd); };
  /** Thousands of pines up the hillsides, snow on those above `snow` m (all of them, at −1). */
  function pines(n, dmin, dmax, { fit = dry, snow = 1e9, size = [1.5, 2.7] } = {}) {
    const list = beside(many(n), dmin, dmax, (x, z, q) => fit(x, z, q) && slope(x, z) < 0.75 && fbm(x / 70, z / 70, 3) > -0.32, { bias: 0.9 }).map((p) => ({ x: p.x, y: p.y - 0.2, z: p.z, s: size[0] + rnd() * (size[1] - size[0]), k: rnd(), area: p.y > snow ? "high" : "low" }));
    forest = createForest({ group: root, list, trees: wood(), colliders: null, fir: true, summer: new Set(snow > -1 ? ["low"] : []) });
  }
  const verge = (n, d0, d1, looks, { s = [0.5, 1], fit = dry } = {}) => {
    if (tier === 1) return;
    const c = col("#fff"), list = beside(Math.round(n * T1), d0, d1, fit, { tries: 3, bias: 1.5 }).filter((p) => fbm(p.x / 9, p.z / 9, 2) > -0.45).map((p) => {
      const l = looks[Math.floor(rnd() * looks.length)], k = 0.78 + rnd() * 0.44, z = s[0] + rnd() * (s[1] - s[0]);
      return { x: p.x, y: p.y - 0.03, z: p.z, s: z, sy: z * (0.8 + rnd() * 0.5), ry: rnd() * 6.28, root: c.clone().set(l[0]).multiplyScalar(k), tip: c.clone().set(l[1]).multiplyScalar(k) };
    });
    culls.push(createTufts(root, list, { shared, blades: tier >= 3 ? 15 : 9, far: tier >= 3 ? 85 : 55 }));
  };
  // the lawn at the roadside, wherever you are (engine/sward.js): in the land's own greens, up to the barrier's foot
  let sward = null;
  if (/^Grass/.test(TH.land.a[0]) && tier > 1) {
    const reach = 62, deep = half + reach, near = {};
    sward = createSward(root, { shared, tier, height: TH.tall ?? 1, look: { a: TH.land.a[2], b: TH.land.a[3], dry: TH.dry ?? 0.75 }, field: grassField({
      x0: G.box.x0, z0: G.box.z0, size: G.SPAN, m: 2, heightAt,
      grows: (x, z) => { T.nearest(x, z, -1, near); const e = near.i < 0 ? 99 : near.d - half; return e < 0.7 || !dry(x, z) ? 0 : Math.min(1, 0.3 + (e - 0.7) / 3) * Math.max(0, Math.min(1, (0.62 - slope(x, z)) * 4)) * Math.max(0, Math.min(1, ((TH.land.snow ?? 999) - heightAt(x, z)) / 30)); },
      near: (put) => { for (let s = 0; s < L; s += 1.8) { T.at(s, f); if (inTunnel(s)) continue; for (let o = half; o < deep; o += 1.8) for (const sd of [-1, 1]) put(f.x + f.rx * sd * o, f.z + f.rz * sd * o); } },
    }) });
  }
  /** Flowers and small plants (meta/nature.js's own) in cells. */
  const herbs = (kind, n, d0, d1, sc, far = 80, fit = dry) => {
    if (tier === 1 || !PLANT_KINDS.includes(kind)) return;
    const b = bakedPlant(kind, 3), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(b.pos, 3)), g.setAttribute("normal", new THREE.BufferAttribute(b.nrm, 3)), g.setAttribute("color", new THREE.BufferAttribute(b.col, 3));
    TS.scatter(g, vc({ side: THREE.DoubleSide, roughness: 0.75 }), beside(many(n), d0, d1, fit).map((p) => ({ x: p.x, y: p.y - 0.05, z: p.z, ry: rnd() * 6.28, s: sc[0] + rnd() * (sc[1] - sc[0]) })), { cell: 60, far });
  };
  const rocks = (n, d0, d1, region, sc, fit = dry) => TS.stones(beside(many(n), d0, d1, fit).map((p) => { const s = sc[0] + rnd() ** 2 * (sc[1] - sc[0]); return { x: p.x, y: p.y - 0.18 * s, z: p.z, s, ry: rnd() * 6.28 }; }), region, 190, 80, 1300);
  yield;
  // the big trees (engine/bigtrees.js): each leans its crown over the road
  const big = createBigTrees(root, { tier, light });
  culls.push(big), animated.push((t) => big.update(t));
  const stand = (kind, list, sc, o) => big.plant(kind, list.map((p) => ({ x: p.x, y: p.y - 0.15, z: p.z, s: sc[0] + rnd() * (sc[1] - sc[0]), ry: Math.atan2(p.sd * Math.cos(p.yaw), -p.sd * Math.sin(p.yaw)) + (rnd() - 0.5) * (kind === "canopy" ? 1.1 : 6.28) })), o);
  /** Palms (engine/coast.js): at night their rings and coconuts are lit, by day they're husk and bark. */
  const grove = (list, sc) => culls.push(plantGrove(root, list, sc, { tier, night, rnd }));

  const lamps = (every, style, off, { warm = "#ffd9a0" } = {}) => {
    const list = [];
    for (const sd of [-1, 1]) for (let s = sd > 0 ? 0 : every / 2; s < L; s += every) if (!inTunnel(s)) {
      T.at(s, f);
      const x = f.x + f.rx * sd * (half + off), z = f.z + f.rz * sd * (half + off), n = T.nearest(x, z, -1, {});
      if (n.d > half + off - 0.4) list.push({ x, y: G.deck ? Math.max(heightAt(x, z), f.y > 4 ? f.y - 0.3 : -9) : heightAt(x, z) - 0.05, z, ry: Math.atan2(-f.rx * sd, -f.rz * sd) });
    }
    TS.scatter(lampGeo(style), vc({ roughness: 0.42, metalness: 0.35, emissive: "#ffcf86", emissiveIntensity: 0 }), list, { cell: 140, far: 520, shadow: true });
    if (night < 0.3) return;
    const heads = list.map((p) => (style === "old" ? { x: p.x, y: p.y + 4.54, z: p.z } : { x: p.x + Math.sin(p.ry) * 2.6, y: p.y + 7.64, z: p.z + Math.cos(p.ry) * 2.6, ry: p.ry }));
    root.add(instanced(style === "old" ? new THREE.CylinderGeometry(0.2, 0.14, 0.46, 6) : new THREE.BoxGeometry(0.28, 0.03, 1.0), new THREE.MeshBasicMaterial({ color: col(warm).multiplyScalar(5) }), heads));
    for (const h of heads) litSigns.push({ x: h.x, y: h.y, z: h.z, w: 0.6, h: 0.5, color: warm, k: 7 });
    // each lamp's pool of light on the street (drawn: no real light, so a phone keeps up)
    const pool = canvasTex(128, 128, (g, w) => { const q = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); for (let k = 0; k <= 10; k++) { const u = k / 10; q.addColorStop(u, `rgba(255,255,255,${(0.62 / (1 + 14 * u * u) ** 1.25) * (1 - u) ** 0.6})`); } (g.fillStyle = q), g.fillRect(0, 0, w, w); }, { repeat: false });
    const pm = new THREE.MeshBasicMaterial({ map: pool, color: col(warm).multiplyScalar(0.62), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6 });
    const pools = heads.map((p) => { const n = T.nearest(p.x, p.z, -1, {}); let y = heightAt(p.x, p.z) + 0.08; if (n.i >= 0 && n.d < half + 2) y = Math.max(y, T.at(n.s, {}).y + 0.09); return { x: p.x, y, z: p.z }; });
    root.add(instanced(new THREE.PlaneGeometry(21, 21).rotateX(-Math.PI / 2), pm, pools));
  };
  const B = createBuildings(night, rnd);
  yield;

  // --- each place ------------------------------------------------------------------------------------------------------------
  if (theme === "city") {
    const tints = ["#e9dcc4", "#e4d6bd", "#eee4d0", "#dccdb2", "#e8dfd0"], rows = streets(7.5, 15, 27, 13, 17, 17.5, 24.5);
    for (const b of rows) B.house(b, "stone", tints[Math.floor(rnd() * tints.length)]);
    yield;
    town(B, rows, "stone", tints, { h: [15, 23], roofC: "#69737d", tall: 0 });
    yield;
    lamps(26, "old", 1.7);
    yield;
    grow("tree", "valley", beside(many(190), 2.6, 5.2));
    yield;
    // terraces: little round tables, bistro chairs and parasols under the awnings
    const spots = [];
    for (const b of rows) for (let a = -b.w / 2 + 2; a < b.w / 2 - 1.5; a += 2.7) if (rnd() < 0.5) { const s = Math.sin(b.yaw), c = Math.cos(b.yaw), o = b.sd * (b.d / 2 + 2.2 + rnd()); spots.push({ x: b.x + s * a + c * o, y: TH.flatY, z: b.z + c * a - s * o, ry: rnd() * 6.28 }); }
    const chair = (a) => [new THREE.CylinderGeometry(0.2, 0.2, 0.04, 14).translate(0, 0.46, 0), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => new THREE.CylinderGeometry(0.014, 0.014, 0.46, 6).translate(i * 0.14, 0.23, j * 0.14)), new THREE.TorusGeometry(0.19, 0.015, 6, 16, Math.PI).translate(0, 0.62, 0.18), new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6).translate(0.19, 0.54, 0.18), new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6).translate(-0.19, 0.54, 0.18)].map((g) => paintGeo(g.translate(0, 0, 0.72).rotateY(a), "#2a5a3a"));
    const set = [paintGeo(lathe([[0.24, 0], [0.24, 0.03], [0.03, 0.06], [0.03, 0.7], [0.38, 0.71], [0.38, 0.74], [0, 0.745]], 24), "#e9e6df"), ...chair(0), ...chair(2.1), ...chair(4.2)];
    TS.scatter(join(...set.map(strip)), vc({ roughness: 0.45, metalness: 0.2 }), spots, { cell: 90, far: 160, shadow: true });
    yield;
    const canopy = new THREE.ConeGeometry(1.45, 0.5, 8, 1, true).translate(0, 2.55, 0), stripes = (x, y, z) => (Math.floor(((Math.atan2(z, x) / Math.PI) * 4 + 8.01) % 8) % 2 ? "#f3efe4" : "#1f7a3d");
    TS.scatter(join(...[paintGeo(canopy.toNonIndexed(), stripes), paintGeo(new THREE.CylinderGeometry(0.025, 0.025, 2.75, 8).translate(0, 1.38, 0), "#d8d3c6")].map(strip)), vc({ side: THREE.DoubleSide }), spots.filter((_, i) => i % 3 === 0).map((p) => ({ ...p, x: p.x + 0.2 })), { cell: 90, far: 300, shadow: true });
    yield;
    fountain();
    yield;
  } else if (theme === "alpine") {
    yield* leafSteps();
    pines(2600, 9, 420, { fit: (x, z) => heightAt(x, z) < 190, snow: 118 });
    yield;
    grow("bush", "kingdom", beside(many(130), 3, 26, (x, z) => heightAt(x, z) < 110 && slope(x, z) < 0.6));
    yield;
    verge(5200, 1.7, 12, [["#3f7429", "#8cb84e"], ["#4a7a2a", "#a9c05a"], ["#3c6d2a", "#7fae46"]], { s: [0.45, 1.15], fit: (x, z) => slope(x, z) < 0.7 && heightAt(x, z) < 150 });
    yield;
    verge(700, 2.2, 10, [["#4a7a2a", "#f2f2ea"], ["#4a7a2a", "#f4cf3a"], ["#4a7a2a", "#7e8be0"]], { s: [0.45, 0.7], fit: (x, z) => slope(x, z) < 0.6 && heightAt(x, z) < 120 });
    yield;
    rocks(170, 4, 90, "kingdom", [0.7, 4.2]);
    yield;
    const level = (x, z) => slope(x, z) < 0.42, hut = beside(1, 13, 22, (x, z, n) => n.y > 78 && slope(x, z) < 0.6, { tries: 200 })[0];
    for (const p of beside(many(13), 13, 46, (x, z) => heightAt(x, z) < 45 && level(x, z), { tries: 30 }).concat(hut ? [hut] : [])) B.house({ x: p.x, z: p.z, y: p.y - 0.3, w: 10.5, d: 9, h: 5.6, yaw: p.yaw, sd: p.sd }, "chalet", "#a9794c");
    yield;
  } else if (theme === "desert") {
    const o = G.oasis, ring = [];
    for (let k = 0; k < many(54); k++) { const a = rnd() * 6.28, r = 36 + rnd() * 26, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r; if (T.nearest(x, z, -1, {}).d > half + 7) ring.push({ x, z, y: heightAt(x, z) }); }
    grove(ring.concat(beside(many(46), 9, 70, (x, z) => dry(x, z) && slope(x, z) < 0.35)), [1.25, 2.0]);
    yield;
    const reeds = [];
    for (let k = 0; k < many(900); k++) { const a = rnd() * 6.28, r = 29 + rnd() * 12, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r, s = 1.2 + rnd() * 1.6; reeds.push({ x, y: heightAt(x, z) - 0.05, z, s, sy: s * 1.3, ry: rnd() * 6, root: "#4a6a2a", tip: "#a8b85a" }); }
    if (tier > 1) culls.push(createTufts(root, reeds, { shared, blades: 12, far: 240, cell: 40 }));
    yield;
    verge(1300, 5, 34, [["#8a7440", "#dcc37e"], ["#7d6a3a", "#c9ae68"]], { s: [0.7, 1.6] });
    yield;
    rocks(120, 8, 160, "frontier", [0.8, 6]);
    yield;
    // a caravan's camp: long black-and-cream tents on poles, their sides pegged out
    const tent = (() => { const A = acc(), n = 16, m = 8, w = 8, d = 5.4, y = (u, v) => 0.75 + 2.1 * Math.max(0, 1 - Math.abs(v * 2 - 1) ** 1.35) * (0.86 + 0.14 * Math.cos(u * Math.PI * 6)) - 0.25 * Math.sin(u * Math.PI * 3) ** 2; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const V = (a, b) => [(a / n - 0.5) * w, y(a / n, b / m), (b / m - 0.5) * d]; A.quad(V(i, j + 1), V(i + 1, j + 1), V(i + 1, j), V(i, j), undefined, j % 4 < 2 ? "#efe3c8" : "#3f7a4a"); } for (const e of [-1, 1]) for (let i = 0; i < n; i++) A.quad([(i / n - 0.5) * w, 0, (e * d) / 2 + e * 0.4], [((i + 1) / n - 0.5) * w, 0, (e * d) / 2 + e * 0.4], [((i + 1) / n - 0.5) * w, y((i + 1) / n, 0), (e * d) / 2], [(i / n - 0.5) * w, y(i / n, 0), (e * d) / 2], undefined, "#dccba6"); return A.geometry(); })();
    const poles = join(...[-3.9, -1.3, 1.3, 3.9].flatMap((x) => [paintGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.9, 8).translate(x, 1.45, 0), "#6b4a2c")]).map(strip));
    TS.scatter(join(strip(tent), poles), vc({ side: THREE.DoubleSide, roughness: 0.95 }), beside(many(11), 20, 60, (x, z) => dry(x, z) && slope(x, z) < 0.2, { tries: 40 }).map((p) => ({ x: p.x, y: p.y, z: p.z, ry: rnd() * 6.28, s: 0.9 + rnd() * 0.35 })), { cell: 200, far: 900, shadow: true });
    yield;
  } else if (theme === "coast") {
    // umbrella pines leaning off the wind, cypresses in rows by the houses, scrub on every slope
    const land = (x, z) => dry(x, z) && sea.side(x, z) > 14 && slope(x, z) < 0.75;
    stand("umbrella", beside(many(150), 4, 26, land), [0.9, 1.35], { near: tier >= 3 ? 60 : 34, cell: 130, far: 700 });
    yield;
    stand("umbrella", beside(many(620), 20, 260, (x, z) => land(x, z) && fbm(x / 60, z / 60, 3) > -0.12, { bias: 1 }), [0.9, 1.5], { near: 40, cell: 190, far: 1000 });
    yield;
    stand("cypress", beside(many(210), 4, 150, (x, z) => land(x, z) && fbm(x / 45 + 9, z / 45, 2) > 0.05, { bias: 1.1 }), [0.75, 1.3], { near: tier >= 3 ? 55 : 30, cell: 170, far: 900 });
    yield;
    grow("bush", "kingdom", beside(many(520), 3, 90, (x, z) => dry(x, z) && slope(x, z) < 0.8));
    yield;
    verge(4800, 1.8, 14, [["#54782f", "#b5bf68"], ["#5f7d33", "#cfc67a"], ["#4a7230", "#93b356"]], { s: [0.5, 1.2], fit: (x, z) => dry(x, z) && slope(x, z) < 0.8 });
    yield;
    verge(1500, 2, 24, [["#5f7d53", "#9a86d8"], ["#5f7d53", "#8a78cf"], ["#5d7a3a", "#f2ce58"]], { s: [0.55, 0.95], fit: (x, z) => dry(x, z) && fbm(x / 22, z / 22, 2) > 0 }); // (lavender and broom)
    yield;
    rocks(210, 5, 90, "kingdom", [0.7, 5]);
    yield;
    rocks(90, 8, 240, "kingdom", [1.5, 7], (x, z) => sea.side(x, z) < 4 && sea.side(x, z) > -26);
    yield;
    const lh = beside(1, 16, 70, (x, z) => sea.side(x, z) > 9 && sea.side(x, z) < 45, { tries: 300 })[0];
    if (lh) lighthouse(lh);
    yield;
    for (const p of beside(many(20), 14, 80, (x, z) => sea.side(x, z) > 60 && slope(x, z) < 0.4, { tries: 40 })) B.house({ x: p.x, z: p.z, y: p.y - 0.3, w: 12 + rnd() * 4, d: 9 + rnd() * 2, h: 6.4, yaw: p.yaw, sd: p.sd, tiled: true }, "white", ["#f6eedd", "#f0dfbe", "#e9cfa2", "#fbf6ec"][Math.floor(rnd() * 4)]);
    yield;
    fleet(sailboat(), many(16), () => [G.bounds.minX + rnd() * (G.bounds.maxX - G.bounds.minX), -370 - rnd() * 520], [1, 1.5]);
    yield;
  } else if (theme === "jungle") {
    const under = (x, z) => dry(x, z) && slope(x, z) < 0.8;
    // two walls of green that close over the road, the giants standing out of them, and the forest going on up the hills
    stand("canopy", beside(many(640), 3.4, 15, under, { bias: 1 }), [0.85, 1.25], { near: tier >= 3 ? 46 : 26, cell: 80, far: 380 });
    yield;
    stand("canopy", beside(many(950), 15, 130, under, { bias: 1.1 }), [0.9, 1.5], { near: 26, cell: 150, far: 620 });
    yield;
    stand("kapok", beside(many(230), 9, 190, under, { bias: 1.1 }), [0.8, 1.25], { near: tier >= 3 ? 50 : 34, cell: 150, far: 900 });
    yield;
    stand("banana", beside(many(1500), 1.7, 13, under, { bias: 1.3 }), [0.6, 1.5], { near: 26, cell: 60, far: 120, shadow: tier >= 3 });
    yield;
    grow("bush", "kingdom", beside(many(200), 2, 20, under));
    yield;
    grove(beside(many(200), 2.8, 60, under), [1.4, 2.3]);
    yield;
    verge(5200, 1.6, 12, [["#2c5a22", "#6fa83e"], ["#335f22", "#8dba48"]], { s: [0.8, 1.9] });
    yield;
    herbs("fern", 1500, 1.8, 40, [1.6, 3.6], 120, under);
    yield;
    for (const k of ["mushroom", "log", "stump"]) herbs(k, 60, 2.5, 26, [1, 1.8], 90, under);
    yield;
    rocks(130, 3, 60, "kingdom", [0.7, 3.8]);
    yield;
    temple();
    yield;
  } else if (theme === "snow") {
    yield* leafSteps();
    pines(3000, 7, 330, { snow: -1, size: [1.5, 2.9] });
    yield;
    rocks(120, 6, 90, "peaks", [0.8, 4.5]);
    yield;
    for (const p of beside(many(13), 13, 50, (x, z) => dry(x, z) && slope(x, z) < 0.35, { tries: 40 })) B.house({ x: p.x, z: p.z, y: p.y - 0.25, w: 9.5, d: 8, h: 4.9, yaw: p.yaw, sd: p.sd }, "chalet", "#8a5f3a");
    yield;
    lamps(40, "old", 2.6, { warm: "#ffc47a" });
    yield;
  } else if (theme === "canal") {
    const tints = ["#a24a35", "#b45a3a", "#8a3b2c", "#c79a63", "#6f4336", "#dccbab", "#566a58", "#9c5a44"], rows = streets(6.6, 6, 9, 10, 13, 11, 17);
    for (const b of rows) B.house(b, "canal", tints[Math.floor(rnd() * tints.length)]);
    yield;
    town(B, rows, "canal", tints, { h: [11, 17], step: 25, reach: 260, roofC: "#7a4436" });
    yield;
    lamps(24, "old", 1.5);
    yield;
    grow("tree", "kingdom", beside(many(130), 2.8, 5.4));
    yield;
    // barges and launches moored along the quays
    const at = [[], []];
    for (const c of G.canals) for (let k = -12; k <= 12; k++) {
      if (Math.abs(k) < 2) continue;
      const sd = rnd() < 0.5 ? -1 : 1, x = c.x + c.rx * k * 12 + c.fx * sd * 4.6, z = c.z + c.rz * k * 12 + c.fz * sd * 4.6;
      if (T.nearest(x, z, -1, {}).d > half + 9 && rnd() < 0.72) at[rnd() < 0.45 ? 0 : 1].push({ x, y: 0.62, z, ry: Math.atan2(c.rx, c.rz) + (rnd() < 0.5 ? Math.PI : 0) });
    }
    root.add(instanced(barge(), vc({ roughness: 0.4, side: THREE.DoubleSide }), at[0], { shadow: true }), instanced(launch(), vc({ roughness: 0.35, side: THREE.DoubleSide }), at[1], { shadow: true }));
    yield;
    // bicycles leaning by the lamps
    const wheel = (z) => new THREE.TorusGeometry(0.33, 0.022, 6, 22).rotateY(Math.PI / 2).translate(0, 0.34, z), bar = (a, b, r = 0.02) => { const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)); return new THREE.CylinderGeometry(r, r, v.length(), 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
    const bike = [...[wheel(-0.52), wheel(0.52)].map((g) => paintGeo(g, "#1b1d1f")), ...[bar([0, 0.34, -0.52], [0, 0.82, -0.2]), bar([0, 0.34, -0.52], [0, 0.34, -0.05]), bar([0, 0.34, -0.05], [0, 0.82, -0.2]), bar([0, 0.34, -0.05], [0, 0.78, 0.36]), bar([0, 0.8, -0.2], [0, 0.8, 0.36]), bar([0, 0.34, 0.52], [0, 0.98, 0.34])].map((g) => paintGeo(g, "#1f7a3d")), paintGeo(bar([-0.27, 1.0, 0.3], [0.27, 1.0, 0.3]), "#26282b"), paintGeo(new THREE.BoxGeometry(0.14, 0.06, 0.26).translate(0, 0.9, -0.23), "#5b3a22")];
    TS.scatter(join(...bike.map(strip)), vc({ roughness: 0.4, metalness: 0.3 }), beside(many(230), 1.9, 5, dry).map((p) => ({ ...p, ry: p.yaw + (rnd() - 0.5) * 0.5, rz: 0.12 })), { cell: 90, far: 150, shadow: true });
    yield;
  } else if (theme === "neon") {
    const tints = ["#30343e", "#262a33", "#3a3f4c", "#2b3040"], rows = streets(7.5, 17, 32, 15, 24, 34, 120);
    for (const b of rows) B.house(b, "glass", tints[Math.floor(rnd() * tints.length)]);
    yield;
    town(B, rows, "glass", tints, { h: [30, 90], step: 48, reach: 300, tall: 0.35, roofC: "#14161c" });
    yield;
    lamps(24, "new", 1.5, { warm: "#cfe4ff" });
    yield;
    neonSigns(rows);
    yield;
    const pil = [];
    for (let s = 0; s < L; s += 15) { T.at(s, f); if (f.y > 4.4) for (const o of [-0.62, 0.62]) pil.push({ x: f.x + f.rx * o * half, y: TH.flatY - 0.2, z: f.z + f.rz * o * half, ry: f.yaw, sy: f.y - TH.flatY - 0.7 }); }
    if (pil.length) {
      root.add(instanced(lathe([[0.95, 0], [0.95, 0.12], [0.8, 0.3], [0.78, 0.86], [1.25, 1]], 20), surface("concrete", { tint: "#7a7f8c" }), pil, { shadow: true }));
      // the flyover's own girders
      const A = acc(), V = (s, o, y) => { T.at(s, f); return [f.x + f.rx * o, f.y + y, f.z + f.rz * o]; };
      for (let s = 0; s < L; s += T.step) { T.at(s, f); if (f.y < 3.4) continue; const h = half + 0.6; for (const sd of [-1, 1]) A.quad(V(s, sd * h, -1.15), V(s + T.step, sd * h, -1.15), V(s + T.step, sd * h, 0.0), V(s, sd * h, 0.0), [0, 0, 0.7, 0, 0.7, 0.4, 0, 0.4]); A.quad(V(s, -h, -1.15), V(s, h, -1.15), V(s + T.step, h, -1.15), V(s + T.step, -h, -1.15), [0, 0, 5, 0, 5, 0.7, 0, 0.7]); }
      if (!A.empty) add(A.geometry(), surface("concrete", { side: THREE.DoubleSide, tint: "#8a8f9c" }));
    }
  } else if (theme === "canyon") {
    rocks(230, 5, 70, "frontier", [0.8, 5.5]);
    yield;
    const pts = beside(many(170), 5, 90, (x, z) => slope(x, z) < 0.5).map((p) => ({ x: p.x, y: p.y - 0.05, z: p.z, s: 1 + rnd() * 0.9, ry: rnd() * 6.28 })), m = plantNature("cactus", "frontier", pts);
    culls.push(byForm(root, m, { cell: 170, near: tier > 1 ? 45 : 0, far: 700 }));
    yield;
    verge(2400, 4, 30, [["#7f6236", "#d8b777"], ["#6d6a34", "#b9b066"]], { s: [0.6, 1.4], fit: (x, z) => slope(x, z) < 0.6 });
    yield;
    hoodoos();
    yield;
    if (K.arch) arch();
    yield;
  } else if (theme === "harbour") {
    const white = ["#fbf8f0", "#f8f3e8", "#fdfbf6"], rows = streets(4.6, 7, 11.5, 7, 9.5, 5.2, 9, { every: 0.86 }).filter((b) => sea.side(b.x, b.z) > 42);
    for (const b of rows) B.house(b, "white", white[Math.floor(rnd() * 3)]);
    yield;
    for (const p of beside(many(90), 18, 110, (x, z) => dry(x, z) && sea.side(x, z) > 42 && slope(x, z) < 0.5, { tries: 12 })) if (!rows.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 11)) (rows.push({ x: p.x, z: p.z, w: 9, d: 8 }), B.house({ x: p.x, z: p.z, y: p.y - 0.4, w: 7 + rnd() * 3, d: 7 + rnd() * 2, h: 3.6 + rnd() * 4, yaw: p.yaw, sd: p.sd }, "white", white[Math.floor(rnd() * 3)], { near: rnd() < 0.4 }));
    yield;
    // chapels: a drum, a blue dome, a cross-less lantern, a bell gable
    const dome = join(...[paintGeo(lathe([[2.5, 0], [2.5, 1.5], [2.62, 1.56], [2.62, 1.72], [2.45, 1.76]], 40), "#fbf8f0"), paintGeo(new THREE.SphereGeometry(2.45, 40, 18, 0, 6.2832, 0, Math.PI / 2).translate(0, 1.74, 0), "#1c62b4"), paintGeo(lathe([[0.42, 4.1], [0.42, 4.75], [0.5, 4.8], [0.25, 5.1], [0, 5.25]], 16), "#fbf8f0")].map(strip));
    root.add(instanced(dome, vc({ roughness: 0.38 }), rows.filter((b) => b.h && rnd() < 0.12).map((b) => ({ x: b.x, y: b.y + b.h - 0.4, z: b.z, s: Math.min(b.w, b.d) * 0.17 })), { shadow: true }));
    yield;
    for (const p of beside(5, 14, 60, (x, z) => heightAt(x, z) > 30 && slope(x, z) < 0.6, { tries: 60 })) windmill(p);
    yield;
    fleet(launch(), many(22), () => [-280 + rnd() * 560, 58 + rnd() * 60], [0.9, 1.3], 0.05), fleet(sailboat(), many(18), () => [-420 + rnd() * 840, 80 + rnd() * 420], [0.9, 1.5]);
    yield;
    grow("tree", "kingdom", beside(many(150), 4, 80)), grow("bush", "valley", beside(many(210), 2, 50));
    yield;
    verge(3000, 1.6, 14, [["#6b7a38", "#c9c077"], ["#5f7a36", "#a9b960"]], { s: [0.45, 1.1], fit: (x, z) => dry(x, z) && slope(x, z) < 0.8 });
    yield;
    rocks(150, 4, 80, "kingdom", [0.6, 3.6]);
    yield;
    grove(beside(many(40), 3, 12, (x, z) => dry(x, z) && heightAt(x, z) < 9), [1.2, 1.7]);
    yield;
  }
  B.finish(add);
  for (const kind of ["climber", "windowbox"]) {
    yield;
    const l = B.grown.filter((q) => q.kind === kind).map((q) => ({ x: q.p[0], y: q.p[1], z: q.p[2], ry: q.ry, s: q.s }));
    if (l.length) big.plant(kind, l, { cell: 150, near: kind === "climber" ? 46 : 26, far: kind === "climber" ? 420 : 180, vary: 0.05 });
  }
  if (planted) yield* trees.growing();

  // --- the set pieces ----------------------------------------------------------------------------------------------------------
  /** Boats on the sea, riding the swell. */
  function fleet(geo, n, where, sc, y = 0) {
    const list = [];
    for (let k = 0; k < n * 4 && list.length < n; k++) { const [x, z] = where(); if (sea.side(x, z) < -14 && !list.some((o) => Math.hypot(o.x - x, o.z - z) < 14)) list.push({ x, y, z, ry: rnd() * 6.28, s: sc[0] + rnd() * (sc[1] - sc[0]) }); }
    const f = afloat(root, geo, list);
    animated.push((t) => f.update(t));
  }
  /** The plaza's fountain: three basins, a gilded rocket over them, water falling from each lip. */
  function fountain() {
    let at = null;
    for (let i = 0; i < def.corners.length && !at; i++) {
      const k = [...def.corners.keys()].sort((a, b) => def.corners[b][3] - def.corners[a][3])[i], c = def.corners[k], n = def.corners.length, p = def.corners[(k + n - 1) % n], q = def.corners[(k + 1) % n];
      for (const w of [0.25, 0.35, 0.15]) { const x = ((p[0] + q[0]) / 2) * w + c[0] * (1 - w), z = ((p[1] + q[1]) / 2) * w + c[1] * (1 - w); if (T.nearest(x, z, -1, {}).d > half + 13) { at = [x, z]; break; } }
    }
    if (!at) return;
    const g = new THREE.Group(), stone = surface("marble", { tint: "#efe8d8" }), y0 = heightAt(...at);
    g.position.set(at[0], y0, at[1]);
    const S = (geo, mat) => { const m = new THREE.Mesh(geo, mat); (m.castShadow = m.receiveShadow = true), g.add(m); return m; };
    S(lathe([[9.2, 0], [9.2, 0.18], [8.7, 0.2], [8.7, 0.38], [8.3, 0.4], [8.2, 0.95], [8.4, 1.05], [8.4, 1.2], [7.7, 1.2], [7.6, 0.5], [0, 0.5]], 72), stone);
    S(lathe([[1.7, 0.5], [1.5, 0.9], [0.95, 1.2], [0.8, 2.5], [1.1, 2.8], [3.9, 3.35], [4.1, 3.6], [3.8, 3.6], [1.2, 3.2], [0.7, 3.3], [0.55, 4.6], [0.7, 4.85], [2.1, 5.2], [2.25, 5.4], [2.0, 5.4], [0.6, 5.1], [0.42, 5.2], [0.4, 6.3], [0.62, 6.5], [0, 6.55]], 56), stone);
    const water = waterMaterial({ c: ["#7fb7bd", "#3f8797"], wave: 0.5, foam: 0.4, level: 0 }), wt = [[7.65, 1.0], [3.85, 3.5], [2.05, 5.32]].map(([r, y]) => S(new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2).translate(0, y, 0), water));
    G.waters.push(water.userData.U.uT), void wt;
    const gold = std({ color: "#e0b04a", metalness: 1, roughness: 0.24 });
    S(join(...[lathe([[0.3, 6.5], [0.62, 6.9], [0.7, 7.7], [0.6, 8.6], [0.38, 9.4], [0.12, 10.1], [0, 10.3]], 36), ...[0, 1, 2, 3].map((k) => new THREE.ExtrudeGeometry(new THREE.Shape([[0.5, 7.5], [1.15, 6.6], [1.1, 6.2], [0.5, 6.75]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 }).translate(0, 0, -0.04).rotateY((k * Math.PI) / 2))].map(strip)), gold);
    // the falling sheets, and jets round the great basin
    const fall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 } }, name: "Falls",
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vUv; uniform float t; float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); } float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main() { float a = n(vec2(vUv.x * 90.0, vUv.y * 3.0 + t * 3.4)) * 0.6 + n(vec2(vUv.x * 220.0, vUv.y * 7.0 + t * 6.0)) * 0.4; float e = smoothstep(0.42, 0.72, a + (1.0 - vUv.y) * 0.1); gl_FragColor = vec4(vec3(0.86, 0.95, 1.0), e * 0.55 * smoothstep(0.0, 0.08, vUv.y)); }",
    });
    for (const [r0, y0_, r1, y1] of [[4.12, 3.58, 4.9, 1.0], [2.27, 5.38, 2.75, 3.5]]) { const m = S(lathe([[r1, y1], [(r0 + r1) / 2 + 0.24, (y0_ + y1) / 2 + 0.3], [r0, y0_]], 96), fall); m.castShadow = false; }
    const jets = [];
    for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283, c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(7.3, 1.05, 0), new THREE.Vector3(6.2, 4.6, 0), new THREE.Vector3(4.6, 1.0, 0)); jets.push(new THREE.TubeGeometry(c, 16, 0.05, 6).rotateY(a)); }
    S(mergeGeometries(jets), fall).castShadow = false;
    animated.push((t) => (fall.uniforms.t.value = t));
    root.add(g);
  }
  function lighthouse(p) {
    beacon(root, p);
    B.house({ x: p.x + 9, z: p.z + 3, y: p.y - 0.3, w: 9, d: 6.5, h: 3.6, yaw: 0.4, sd: 1, tiled: true }, "white", "#f7f3ea");
  }
  function windmill(p) {
    const g = new THREE.Group(), S = (geo, mat, to = g) => { const m = new THREE.Mesh(geo, mat); (m.castShadow = m.receiveShadow = true), to.add(m); return m; };
    g.position.set(p.x, p.y - 0.5, p.z), (g.rotation.y = 0.6 + rnd() * 0.8);
    S(lathe([[3.1, 0], [3.05, 0.4], [2.7, 7.6], [2.85, 7.8], [2.85, 8.1], [2.6, 8.15]], 40), surface("white"));
    S(paintGeo(lathe([[3.05, 8.0], [2.95, 8.25], [1.6, 9.9], [0.4, 10.9], [0, 11.05]], 40), (x, y, z) => col("#8a6a42").multiplyScalar(0.8 + 0.35 * Math.abs(Math.sin(Math.atan2(z, x) * 40)))), vc({ roughness: 1 }));
    S(new THREE.BoxGeometry(1.1, 2.1, 0.3).translate(0, 1.4, 2.95), std({ color: "#1c62b4", roughness: 0.5 }));
    const sails = new THREE.Group(), spars = [], cloth = acc();
    sails.position.set(0, 8.9, 2.9);
    spars.push(new THREE.CylinderGeometry(0.16, 0.16, 1.8, 12).rotateX(Math.PI / 2).translate(0, 0, -0.6));
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2, b = ((k + 0.86) / 10) * Math.PI * 2, R = 5.1, V = (r, q, z) => [Math.cos(q) * r, Math.sin(q) * r, z];
      spars.push(new THREE.CylinderGeometry(0.045, 0.06, R, 8).translate(0, R / 2, 0).rotateZ(a - Math.PI / 2), new THREE.CylinderGeometry(0.018, 0.018, 2 * R * Math.sin(Math.PI / 10), 5).rotateZ(Math.PI / 2).translate(0, R * Math.cos(Math.PI / 10), 0).rotateZ(a + Math.PI / 10 - Math.PI / 2));
      if (k % 5 !== 3) for (let i = 0; i < 5; i++) { const u0 = i / 5, u1 = (i + 1) / 5, bl = (u) => 0.45 * Math.sin(u * Math.PI); cloth.quad(V(0.9, a, 0), V(lerp(R, R * 0.93, u0), lerp(a, b, u0), bl(u0)), V(lerp(R, R * 0.93, u1), lerp(a, b, u1), bl(u1)), V(0.92, a, 0), undefined, "#f6f1e2"); }
    }
    S(mergeGeometries(spars), surface("darkwood"), sails), S(cloth.geometry(), vc({ side: THREE.DoubleSide, roughness: 0.95 }), sails);
    g.add(sails);
    const sp = 0.35 + rnd() * 0.25;
    animated.push((t) => (sails.rotation.z = -t * sp));
    root.add(g);
  }
  /** A stone made by the land's own rock: a geometry its beds and gullies are drawn on. */
  function rockMesh(geo) {
    geo.setAttribute("aRd", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(99), 1)), geo.computeVertexNormals();
    return add(geo, G.land);
  }
  function hoodoos() {
    const list = beside(many(56), 11, 60, (x, z) => slope(x, z) < 1.2), parts = [];
    for (const p of list) {
      const h = 8 + rnd() * 15, r = 1.3 + rnd() * 1.7, g = new THREE.CylinderGeometry(1, 1.25, 1, 18, 26), q = g.attributes.position, sx = rnd() * 99;
      for (let i = 0; i < q.count; i++) {
        const u = q.getY(i) + 0.5, a = Math.atan2(q.getZ(i), q.getX(i)), rr = Math.hypot(q.getX(i), q.getZ(i)), y = p.y - 1.5 + u * h, bed = noise(y * 0.42 + sx, 2.5) * 0.3 + noise(y * 1.5 + sx, 9.5) * 0.12, cap = u > 0.86 ? 0.42 * (1 - Math.abs(u - 0.93) / 0.07) : 0, k = r * (0.62 + 0.55 * (1 - u) ** 1.6 + bed + cap + 0.16 * noise(a * 1.6 + sx, y * 0.3));
        q.setXYZ(i, p.x + Math.cos(a) * rr * k + 0.35 * noise(y * 0.2 + sx, 4), y, p.z + Math.sin(a) * rr * k + 0.35 * noise(y * 0.2 + sx, 14));
      }
      parts.push(g);
    }
    if (parts.length) rockMesh(mergeGeometries(parts));
  }
  function arch() {
    const fr = T.at(K.arch.s, {}), span = half + 11, C = new THREE.CatmullRomCurve3([-1.08, -0.92, -0.55, 0, 0.55, 0.92, 1.08].map((u) => new THREE.Vector3(fr.x + fr.rx * u * span, fr.y + (1 - Math.abs(u) ** 2.4) * 23 - 3, fr.z + fr.rz * u * span))), g = new THREE.TubeGeometry(C, 90, 1, 30, false), p = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= 90; i++) {
      C.getPointAt(i / 90, c);
      for (let j = 0; j <= 30; j++) { const k = i * 31 + j; v.fromBufferAttribute(p, k).sub(c); const y = c.y + v.y, thick = 3.1 + 2.7 * Math.abs(i / 45 - 1) ** 2 + 0.75 * noise(y * 0.45, 3.3) + 0.35 * noise(y * 1.4, 7.7) + 1.0 * fbm((c.x + v.x * 3) / 7, (c.z + v.z * 3 + y) / 7, 3); v.multiplyScalar(thick), p.setXYZ(k, c.x + v.x, c.y + v.y * (v.y > 0 ? 1.15 : 0.9), c.z + v.z); }
    }
    rockMesh(g);
  }
  /** Ruins in the trees: a stepped temple, its stair, its doorway, vines down it. */
  function temple() {
    const p = beside(1, 26, 60, (x, z) => dry(x, z) && slope(x, z) < 0.5, { tries: 200 })[0];
    if (!p) return;
    const A = acc(), m = meters("moss"), yaw = p.yaw + (p.sd > 0 ? Math.PI : 0) + Math.PI / 2, c = Math.cos(yaw), s = Math.sin(yaw), P = (x, z) => [p.x + x * c + z * s, p.z - x * s + z * c];
    let y = p.y - 2, w = 26;
    for (let k = 0; k < 7; k++) { A.box(p.x, y, p.z, w, k ? 2.1 : 4, w, yaw, "#ffffff", m), A.box(p.x, y + (k ? 2.1 : 4) - 0.35, p.z, w + 0.5, 0.35, w + 0.5, yaw, "#dcdccd", m), (y += k ? 2.1 : 4), (w -= 3.1); }
    for (let k = 0; k < 40; k++) { const u = k / 40, [x, z] = P(0, 13.6 - u * 9.6); A.box(x, p.y - 1, z, 4.6, 1 + u * 14.4, 0.42, yaw, "#f2f0e4", m); }
    for (const [dx, dz, bw, bd, bh] of [[-2, 0, 1, 5, 3.2], [2, 0, 1, 5, 3.2], [0, -2, 5, 1, 3.2]]) { const [x, z] = P(dx, dz); A.box(x, y, z, bw, bh, bd, yaw, "#ffffff", m); }
    A.box(p.x, y + 3.2, p.z, 6.2, 0.8, 6.2, yaw, "#e6e5d6", m), A.box(p.x, y + 4, p.z, 4.4, 1.6, 4.4, yaw, "#ffffff", m);
    add(A.geometry(), surface("moss", { tint: "#d6d6c2", side: THREE.DoubleSide }));
    if (tier === 1) return;
    const vines = [];
    for (let k = 0; k < 700; k++) { const t = Math.floor(rnd() * 6), hw = (26 - t * 3.1) / 2 + 0.3, a = (rnd() - 0.5) * 2 * hw, e = Math.floor(rnd() * 4), [x, z] = P(...(e === 0 ? [a, hw] : e === 1 ? [a, -hw] : e === 2 ? [hw, a] : [-hw, a])), q = 0.8 + rnd() * 1.3; vines.push({ x, y: p.y + 2 + t * 2.1 - rnd() * 1.2, z, s: q, sy: -q * (0.6 + rnd()), ry: rnd() * 6, root: "#2d5a22", tip: "#68a03a" }); }
    culls.push(createTufts(root, vines, { shared, blades: 9, far: 160 }));
  }
  /** The street's signs: tubes of light bent into words, blades down the fronts, screens that move. */
  function neonSigns(rows) {
    const WORDS = ["NOODLES", "ARCADE", "HOTEL", "KARAOKE", "SEND IT", "RAMEN", "24H", "CAFÉ", "MOTO", "GARAGE", "SUSHI", "PINBALL", "LUCKY", "STAR", "RECORDS", "TEA"], COLS = ["#e9fff2", "#a6f02a", "#c6f000", "#18dcff", "#ffffff", "#ffb23a", "#38ff9c", "#ff5a4a"], flat_ = acc(), tall = acc(), box = [];
    const tube = (c, draw, cc) => { (c.lineJoin = c.lineCap = "round"); for (const [w, a, s] of [[11, 0.25, 26], [6.5, 0.85, 12], [2.4, 1, 0]]) { (c.globalAlpha = a), (c.lineWidth = w), (c.strokeStyle = w < 3 ? "#ffffff" : cc), (c.shadowColor = cc), (c.shadowBlur = s); draw(); } c.globalAlpha = 1; };
    const wide = canvasTex(2048, 1024, (c, w, h) => { (c.fillStyle = "#05060a"), c.fillRect(0, 0, w, h); (c.textAlign = "center"), (c.textBaseline = "middle"); WORDS.forEach((s, k) => { const x = (k % 4) * 512, y = Math.floor(k / 4) * 256, cc = COLS[k % COLS.length]; c.save(), c.beginPath(), c.rect(x, y, 512, 256), c.clip(); c.font = `${k % 3 === 1 ? "italic " : ""}800 118px system-ui, sans-serif`; tube(c, () => c.strokeText(s, x + 256, y + 132, 400), cc); tube(c, () => { c.beginPath(), c.roundRect(x + 26, y + 26, 460, 204, 34), c.stroke(); }, COLS[(k + 3) % COLS.length]); c.restore(); }); }, { repeat: false });
    const blade = canvasTex(1024, 1024, (c, w, h) => { (c.fillStyle = "#06070b"), c.fillRect(0, 0, w, h); (c.textAlign = "center"), (c.textBaseline = "middle"); for (let k = 0; k < 8; k++) { const x = k * 128, s = WORDS[(k * 3 + 1) % 16].replace(" ", ""), cc = COLS[(k + 2) % COLS.length], st = 940 / s.length; c.save(), c.beginPath(), c.rect(x, 0, 128, h), c.clip(); c.font = `800 ${Math.min(92, st * 0.86)}px system-ui, sans-serif`; [...s].forEach((l, i) => tube(c, () => c.strokeText(l, x + 64, 42 + st * (i + 0.5), 88), cc)); tube(c, () => { c.beginPath(), c.roundRect(x + 9, 10, 110, h - 20, 16), c.stroke(); }, COLS[(k + 5) % COLS.length]); c.restore(); } }, { repeat: false });
    const screens = acc();
    for (const b of rows) {
      const s = Math.sin(b.yaw), c = Math.cos(b.yaw), P = (a, o, y) => [b.x + s * a + c * o, b.y + y, b.z + c * a - s * o], F = b.sd, face = F * (b.d / 2 + 0.34), glowAt = (p, w, h, cc, k) => litSigns.push({ x: p[0], y: p[1], z: p[2], w, h, color: cc, k });
      for (let k = 0, y = 5.6 + rnd() * 2; k < 2 + Math.floor(rnd() * 3) && y < b.h - 8; k++) {
        const w = 5.5 + rnd() * 5, h = w / 2, a = (rnd() - 0.5) * (b.w - w - 1), u = Math.floor(rnd() * 16), u0 = (u % 4) / 4, v0 = 1 - (Math.floor(u / 4) + 1) / 4, q = [P(a - w / 2, face, y), P(a + w / 2, face, y), P(a + w / 2, face, y + h), P(a - w / 2, face, y + h)];
        // (read from the road: its left is your left)
        flat_.quad(...(F > 0 ? [q[1], q[0], q[3], q[2]] : q), [u0, v0, u0 + 0.25, v0, u0 + 0.25, v0 + 0.25, u0, v0 + 0.25]);
        box.push([a, F * (b.d / 2 + 0.16), y - 0.12, w + 0.24, 0.32, h + 0.24, P]), glowAt(P(a, face, y + h / 2), w, h, COLS[u % COLS.length], 2.4), (y += h + 1.5 + rnd() * 4);
      }
      for (const e of [-1, 1]) if (rnd() < 0.62) {
        const h = 9 + rnd() * 7, w = h / 8, y = 6.4 + rnd() * 5, a = e * (b.w / 2 - 0.5), o0 = F * (b.d / 2 + 0.5), o1 = F * (b.d / 2 + 0.5 + w), u = Math.floor(rnd() * 8) / 8;
        if (y + h > b.h) continue;
        for (const d of [-0.16, 0.16]) { const q = [P(a + d, o0, y), P(a + d, o1, y), P(a + d, o1, y + h), P(a + d, o0, y + h)], fl = d * F > 0; tall.quad(...(fl ? q : [q[1], q[0], q[3], q[2]]), [u, 0, u + 0.125, 0, u + 0.125, 1, u, 1]); }
        box.push([a, (o0 + o1) / 2, y - 0.06, 0.28, w + 0.14, h + 0.12, P]), glowAt(P(a, (o0 + o1) / 2, y + h / 2), 0.8, h, COLS[(Math.round(u * 8) + 2) % COLS.length], 2.2);
      }
      if (b.h > 62 && rnd() < 0.5) { const w = b.w * 0.72, h = w * 0.62, y = 22 + rnd() * 16, q = [P(-w / 2, face, y), P(w / 2, face, y), P(w / 2, face, y + h), P(-w / 2, face, y + h)], sd = rnd() * 9; screens.quad(...(F > 0 ? [q[1], q[0], q[3], q[2]] : q), [sd, 0, sd + 0.999, 0, sd + 0.999, 1, sd, 1]), box.push([0, F * (b.d / 2 + 0.14), y - 0.3, w + 0.6, 0.3, h + 0.6, P]), glowAt(P(0, face, y + h / 2), w, h, "#7fd0ff", 1.1); }
    }
    const E = (map, k) => { const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, name: "NeonSign" }); m.color.setScalar(k); return m; };
    const wm = E(wide, 3.1), bm = E(blade, 3.1);
    if (!flat_.empty) add(flat_.geometry(), wm, { shadow: false });
    if (!tall.empty) add(tall.geometry(), bm, { shadow: false });
    const A = acc(), q = (P, a, o, y) => P(a, o, y);
    for (const [a, o, y, w, d, h, P] of box) { const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [a + (i * w) / 2, o + (j * d) / 2]); for (let k = 0; k < 4; k++) A.quad(q(P, ...c[k], y), q(P, ...c[(k + 1) % 4], y), q(P, ...c[(k + 1) % 4], y + h), q(P, ...c[k], y + h)); A.quad(...c.map((v) => q(P, ...v, y + h))), A.quad(...c.map((v) => q(P, ...v, y))); }
    if (!A.empty) add(A.geometry(), Object.assign(darkSteel().clone(), { side: THREE.DoubleSide }));
    if (!screens.empty) {
      const m = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { t: { value: 0 }, w: { value: canvasTex(1024, 256, (c, w, h) => { (c.fillStyle = "#000"), c.fillRect(0, 0, w, h), (c.fillStyle = "#fff"), (c.textAlign = "center"), (c.textBaseline = "middle"), (c.font = "italic 900 190px system-ui, sans-serif"), c.fillText("SEND IT", w / 2, h / 2 + 8, 900); }) } }, name: "CityScreen",
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec2 vUv; uniform float t; uniform sampler2D w; void main() { float id = floor(vUv.x + 0.0005); vec2 p = vec2(vUv.x - id, vUv.y); float k = fract(t * 0.07 + id * 0.31), s = floor(k * 3.0); vec3 A = mix(vec3(0.02, 0.3, 0.14), vec3(0.0, 0.42, 0.55), fract(id * 0.37)), B = vec3(0.78, 0.95, 0.0), c;
          vec2 q = p * 2.0 - 1.0; q.x *= 1.6;
          if (s < 1.0) { float ch = fract((p.x + abs(p.y - 0.5) * 0.7) * 3.0 - t * 0.6); c = mix(A * 0.5, B, smoothstep(0.5, 0.52, ch) * smoothstep(1.0, 0.98, ch)); }
          else if (s < 2.0) { float l = texture2D(w, vec2(fract(p.x * 0.9 + t * 0.12), clamp((p.y - 0.5) * 2.2 + 0.5, 0.0, 1.0))).r * step(abs(p.y - 0.5), 0.227); c = mix(A * (0.6 + 0.4 * p.y), vec3(1.0), l); }
          else { float a = atan(q.y, q.x), r = length(q); float ray = smoothstep(0.0, 0.1, sin(a * 9.0 + t)); c = mix(A * 0.6, B * 0.8, ray * smoothstep(1.8, 0.2, r)); c = mix(c, vec3(1.0), smoothstep(0.02, 0.0, abs(r - 0.5 - 0.1 * sin(t * 2.0)) - 0.03)); }
          vec2 d = p * vec2(190.0, 118.0), f = fwidth(d); vec2 l2 = smoothstep(vec2(0.5) + f, vec2(0.25), abs(fract(d) - 0.5)); c *= mix(0.45, l2.x * l2.y * 1.6, smoothstep(0.9, 0.25, max(f.x, f.y)));
          gl_FragColor = vec4(c * 2.1, 1.0); }`,
      });
      add(screens.geometry(), m, { shadow: false }), animated.push((t) => (m.uniforms.t.value = t));
    }
    // a tube on its way out, here and there
    animated.push((t) => bm.color.setScalar(3.1 * (Math.sin(t * 13) * Math.sin(t * 7.3) > 0.93 ? 0.72 : 1)));
  }

  let last = -1;
  return {
    litSigns, animated,
    update(dt, t, camera) {
      wind.update(Date.now(), t);
      sward?.update(camera);
      trees?.update(t);
      if (t - last > 0.25 || t < last) {
        last = t;
        trees?.cull(camera.position, tier >= 3 ? 520 : 340);
        for (const c of culls) c.cull(camera.position);
        for (const c of TS.culls) c.cull?.(camera.position);
      }
      forest?.update(camera, tier);
      for (const a of animated) a(t, dt);
      for (const a of TS.animated) a(t, dt);
    },
  };
}
