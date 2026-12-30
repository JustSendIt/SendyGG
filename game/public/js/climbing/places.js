// The ten places of Send Climbing round their walls, in the shared look (UNIVERSE.md §4): the cliff the climb is part of,
// the ground at its foot, what grows, stands and floats there, and how far you can see. Placed by the wall's own seed, so
// every player climbs in the same place. The climb's own face is face.js; what the race adds (mats, bell, ropes) scene.js.
//   const P = yield* placeSteps({ E, light, wall, L, face });   (engine/breath.js)   P.group   P.update(dt, t, camera)   P.dispose()
import * as THREE from "three";
import { landMaterial, waterMaterial } from "../engine/land.js";
import { createBigTrees } from "../engine/bigtrees.js";
import { afloat, lighthouse, sailboat, strip } from "../engine/coast.js";
import { createEarth } from "../engine/earth.js";
import { floodTower } from "../engine/floodtower.js";
import { createGrandstands } from "../engine/grandstand.js";
import { createJungle } from "../engine/jungle.js";
import { createAurora, createFall } from "../engine/weather.js";
import { createFans } from "../meta/sports/fans.js";
import { createTrees, leafSteps } from "../meta/trees.js";
import { createForest } from "../meta/ski/forest.js";
import { createWind } from "../meta/wind.js";
import { fbm as fbm3, plantNature } from "../meta/nature.js";
import { byForm, instanced, paintGeo, std } from "../racing/build.js";
import { createBuildings } from "../racing/buildings.js";
import { darkSteel, steel, surface } from "../racing/trackside.js";
import { banner, merge, softBox, tube } from "../skiing/dressing.js";
import { archway, heap, stack } from "../surfing/crag.js";
import { lehmer as rngOf, pin, seedOf, smooth } from "../helpers.js";

const PI = Math.PI;
/** (root: what it goes up in, from the start) */
export function* placeSteps({ E, light, wall, L, face, root }) {
  const { renderer, tier } = E, group = new THREE.Group(), id = wall.id, H = wall.H, half = wall.half, rnd = rngOf(seedOf(`${id} place`) % 2147483646 || 7), R = (a, b) => a + (b - a) * rnd();
  const animated = [], culls = [], kept = [], ready = [], keep = (o) => (kept.push(o), o), T1 = tier >= 3 ? 1 : tier === 2 ? 0.6 : 0.25, many = (n) => Math.round(n * T1), night = L.night ?? 0, s0 = (seedOf(id) % 90) + 3;
  let gone = false;
  (group.name = `climbing-place-${id}`), root.add(group);
  const add = (g, m, name, { shadow = true } = {}) => { const o = new THREE.Mesh(g, m); (o.castShadow = shadow), (o.receiveShadow = true), (o.name = name), (o.matrixAutoUpdate = false); return group.add(o), o; };
  const N = (x, z, k = 0.01, o = 4) => fbm3(x * k + s0, 0.5, z * k, 5, o); // (−1 … 1, about)
  const landM = landMaterial(L.land, { low: tier === 1 });

  // --- the ground: a height field, fine near the wall; behind it the same again, for where the cliffs beside the climb curve away ---------------------------------------------------------------------------
  let ground = () => 0;
  function* lay(h, { x1 = 1500, z0 = -480, z1 = 2200, mat = landM, rd = 99, name = "ground" } = {}) {
    ground = h;
    const q = tier >= 3 ? 1 : tier === 2 ? 1.5 : 2.4, xs = [0], zs = [];
    for (let x = 0; x < x1; ) xs.push((x += Math.min(60, 1.6 + x * 0.045) * q));
    for (let z = -3; z < z1; ) zs.push(z), (z += Math.min(64, 1.6 + Math.max(0, z) * 0.045) * q);
    for (let z = -3; z > z0; ) (z -= Math.min(40, 4 - z * 0.12) * q), zs.unshift(z);
    const all = [...xs.slice(1).reverse().map((x) => -x), ...xs], W = all.length, P = new Float32Array(W * zs.length * 3), I = [];
    for (const [j, z] of zs.entries()) {
      all.forEach((x, i) => P.set([x, z < -3 ? Math.min(h(x, -z), H * 0.6) : h(x, z), z], (j * W + i) * 3));
      if (j % 6 === 5) yield;
    }
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i, b = a + W; I.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3)), g.setIndex(I), g.computeVertexNormals(), g.setAttribute("aRd", new THREE.BufferAttribute(new Float32Array(P.length / 3).fill(rd), 1));
    return add(g, mat, name, { shadow: false });
  }
  /** Flat at the wall's foot (r m of it), then on into h. */
  const apron = (h, r = 13, to = 40) => (x, z) => { const d = Math.max(0, Math.hypot(Math.max(0, Math.abs(x) - half - 2), Math.max(0, z)) - r), k = smooth(0, to, d); return k ? h(x, z) * k - 0.12 : -0.12; };

  // --- the cliff the climb is part of ----------------------------------------------------------------------------------------------
  /**
   * A sheet of the wall's own stone to both sides of the climb and back over its top. reach m each way; low: where its foot
   * is; top(x): its height; bend(x): how far forward of the climb's plane it stands (m); rough: how broken it is.
   */
  function* cliff({ reach = 260, low = -6, top = () => H, bend = (x) => -((Math.abs(x) - half) ** 2) * 0.0016, rough = 9, mat = face.material, back = 260, c = 1.3 } = {}) {
    const q = tier >= 3 ? 1 : tier === 2 ? 1.5 : 2.6, edge = half + 1.15, xs = [];
    for (let x = edge; x < reach; ) xs.push(x), (x += Math.min(11, c + (x - edge) * 0.05) * q);
    const rows = Math.max(8, Math.round((H - low) / (1.9 * q))), over = [0.6, 1.6, 3.4, 6, 10, 16, 25, 38, 56, 82, 120, 180, back];
    for (const s of [-1, 1]) {
      const P = [], Q = [], I = [], W = rows + 1 + over.length;
      for (const x0 of xs) {
        yield;
        const x = s * x0, T = top(x), d = x0 - edge, k = smooth(0, 26, d);
        for (let j = 0; j <= rows; j++) {
          const v = j / rows, y = low + (T - low) * v, e = smooth(0, 1, (v - 0.94) / 0.06);
          const f1 = fbm3(x * 0.022 + s0, y * 0.026, 1.5, 3, 4), f2 = fbm3(x * 0.09, y * 0.1 + s0, 4.5, 9, 4), z = wall.out(s * (half + 0.4), pin(y, -1, H)) * (1 - k) + bend(x) * smooth(0, 14, d) - 2.1 * (1 - smooth(0, 3.4, d)) + k * rough * (f1 * 1.5 + f2 * 0.42) - e * e * 1.6;
          P.push(x + k * 2.2 * f2, y, z), Q.push(x + (x > 0 ? 0.01 : -0.01), y);
        }
        const zt = P[P.length - 1];
        for (const b of over) P.push(x, T + (b > 4 ? rough * 0.9 * fbm3(x * 0.03 + 7, b * 0.05, s0, 3, 4) * smooth(2, 60, b) + b * 0.05 : 0), zt - b), Q.push(x + 0.01 * s, T + b);
      }
      for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j, b = a + W; s > 0 ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b); }
      const g = new THREE.BufferGeometry(), n = P.length / 3;
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setAttribute("aRd", new THREE.BufferAttribute(new Float32Array(n).fill(99), 1));
      g.setIndex(I), g.computeVertexNormals(), add(g, mat, "cliff");
    }
    // (the ground behind the climb's own top, between the two)
    const g = new THREE.PlaneGeometry(2 * edge + 3, back, 24, 40).rotateX(-PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), b = back / 2 - p.getZ(i); p.setXYZ(i, x, H - 0.03 + (b > 7 ? rough * 0.8 * fbm3(x * 0.03 + 7, b * 0.05, s0, 3, 4) * smooth(7, 60, b) + (b - 7) * 0.05 : 0), wall.out(0, H) - 1.2 - b); }
    g.computeVertexNormals(), g.setAttribute("aRd", new THREE.BufferAttribute(new Float32Array(p.count).fill(99), 1)), add(g, landM, "top", { shadow: false });
  }
  const farM = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.55, name: "Far mountains" }));
  /**
   * Mountains all round, from r0 to r1 m out: h(angle, u) their height; from, to: the bearings they stand on (rad; 0 straight
   * out from the wall). look: { rock, shade, low (what grows on it), tree (up to where, 0 … 1), snow (from where, 0 … 1), beds (m a band) }.
   */
  function* range({ r0, r1, h, from = -PI, to = PI, around = 420, rings = 42, y0 = 0, look = {} }) {
    const q = tier >= 3 ? 1 : 0.6, n = Math.round(around * q), m = Math.round(rings * q), P = [], I = [], full = to - from > 6.2;
    let top = 1;
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i <= n; i++) { const u = j / m, v = i / n, a = from + (to - from) * v, r = r0 + (r1 - r0) * u, y = h(a, u, r) * (full ? 1 : smooth(0, 0.12, v) * smooth(1, 0.88, v)); (top = Math.max(top, y)), P.push(Math.sin(a) * r, y0 + y, Math.cos(a) * r); }
      if (j % 6 === 5) yield;
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setIndex(I), g.computeVertexNormals();
    yield;
    const NN = g.attributes.normal, C3 = new Float32Array(P.length), c = new THREE.Color(), rock = new THREE.Color(look.rock ?? L.land.rock[0]), shade = new THREE.Color(look.shade ?? L.land.rock[1]), low = new THREE.Color(look.low ?? shade), white = new THREE.Color("#f3f7fc");
    for (let i = 0; i < P.length / 3; i++) {
      if (i % 3000 === 2999) yield;
      const x = P[i * 3], y = P[i * 3 + 1] - y0, z = P[i * 3 + 2], e = y / top, f = fbm3(x * 0.006, y * 0.012 + s0, z * 0.006, 4, 6), up = NN.getY(i);
      c.lerpColors(shade, rock, pin(0.55 + f * 0.9 + (look.beds ? 0.35 * Math.sin(y / look.beds + f * 2) : 0), 0, 1));
      if (look.tree) c.lerp(low, smooth(look.tree + 0.12, look.tree - 0.1, e + f * 0.25) * smooth(0.45, 0.72, up));
      if (look.snow != null) c.lerp(white, smooth(look.snow - 0.12, look.snow + 0.14, e + f * 0.3) * smooth(0.5, 0.74, up + f * 0.25));
      c.toArray(C3, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(C3, 3));
    return add(g, farM, "mountains", { shadow: false });
  }
  const ridge = (x, y, o = 5) => { let s = 0, a = 0.5, f = 1; for (let k = 0; k < o; k++) (s += a * (1 - Math.abs(fbm3(x * f + 31 * k, y * f, s0, 7, 1) * 2)) ** 2), (a *= 0.48), (f *= 2.07); return s; };

  // --- what grows and lies about ------------------------------------------------------------------------------------------------------
  /** n places on the ground, r0 … r1 m out in front, at bearings a0 … a1; fit(x, z, y) may refuse one. */
  const spots = (n, r0, r1, { a0 = -1.5, a1 = 1.5, fit = () => true, bias = 1.4 } = {}) => {
    const out = [];
    for (let k = 0; k < n * 8 && out.length < n; k++) { const a = R(a0, a1), r = r0 + (r1 - r0) * rnd() ** bias, x = Math.sin(a) * r, z = Math.max(2.5, Math.cos(a) * r); if (Math.abs(x) < half + 5 && z < 16) continue; const y = ground(x, z); if (fit(x, z, y)) out.push({ x, y, z }); }
    return out;
  };
  const rocks = (list, region, [a, b], { kind = "rock", sink = 0.25, near = 70, far = 1500 } = {}) => {
    if (!list.length) return;
    const im = plantNature(kind, region, list.map((p) => { const s = a + (b - a) * rnd() ** 2; return { x: p.x, y: p.y - sink * s, z: p.z, s, ry: rnd() * 6.28 }; }), { detail: tier >= 3 ? 5 : 3 });
    culls.push(byForm(group, im, { cell: 160, near: tier >= 3 ? near : 0, far }));
  };
  let big = null;
  const trees = () => { if (!big) (big = createBigTrees(group, { tier, light })), culls.push(big), animated.push((t) => big.update(t)); return big; };
  const stand = (sort, list, [a, b], o = {}) => list.length && trees().plant(sort, list.map((p) => ({ x: p.x, y: p.y - 0.3, z: p.z, s: R(a, b), ry: p.ry ?? rnd() * 6.28 })), { far: 1500, near: tier >= 3 ? 55 : 0, cell: 120, shadow: false, ...o });
  function* firs(list, size, snow = 0) {
    if (!list.length) return;
    yield* leafSteps();
    const still = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
    still.needsUpdate = true;
    const wind = createWind({ x0: -900, z0: -200, x1: 900, z1: 1400 }), shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
    const T = createTrees({ root: group, flora: { shared }, colliders: { circle() {} } });
    const f = createForest({ group, list: list.map((p) => ({ x: p.x, y: p.y - 0.4, z: p.z, s: R(...size), k: rnd(), area: snow ? "high" : "low" })), trees: T, fir: true, snow, summer: new Set(snow ? [] : ["low"]) });
    animated.push((t, dt, cam) => { wind.update(Date.now(), t, 1), T.update(t); if (cam) f.camera(cam), f.update(cam, tier); });
  }
  /** The sea or a lake at height y. */
  function water(y, o = {}, w = 6000, at = [0, 0]) {
    const m = keep(waterMaterial({ level: y, ...o })), g = new THREE.PlaneGeometry(w, w, 60, 60).rotateX(-PI / 2).translate(at[0], y, at[1] + w / 2 - (w >= 6000 ? 460 : 60)), q = add(g, m, "water", { shadow: false });
    m.roughness = 0.2; // (seen from high up: smoother, the sun's glitter blooms into balls)
    animated.push((t) => (m.userData.U.uT.value = t));
    return q;
  }
  const crowd = (at) => {
    if (tier < 2 || !at.length) return;
    const kits = [["#c6f000", "#1f8f3f", "#ffffff"], ["#ffffff", "#1f8f3f", "#c6f000"], ["#1f8f3f", "#c6f000", "#ffffff"], ["#ffd23f", "#1f8f3f", "#10180f"], ["#5fd0ff", "#ffffff", "#c6f000"], ["#ff8a3d", "#ffffff", "#1f8f3f"]];
    ready.push(createFans(renderer, at, () => { const k = kits[Math.floor(Math.random() * kits.length)]; return { primary: k[0], secondary: k[1], accent: k[2] }; }, { scale: 0.74 }).then((F) => { if (!F || gone) return; (F.mesh.frustumCulled = false), group.add(F.mesh), animated.push((t, dt) => F.tick(dt, 0.4 + cheer)); }).catch((e) => console.warn("climbing: crowd", e)));
  };
  let cheer = 0;
  /** The crystal hollow's skin at a bearing and a height. */
  const hollow = (a, y) => { const v = (y + 4) / (H + 20), body = 38 + 11 * Math.sin(v * PI * 0.9) - 21 * smooth(0.72, 1, v), r = body * (1 + 0.22 * fbm3(Math.sin(a) * 1.7 + 3, y * 0.03, Math.cos(a) * 1.7, 3, 5)) + 1.6 * fbm3(Math.sin(a) * 9, y * 0.16, Math.cos(a) * 9, 8, 4); return [Math.sin(a) * r * 1.12, y, 10 + Math.cos(a) * r + 9 * v]; };
  const lamp = (color, k) => keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
  /** People watching from the ground: n of them in a loose half ring, r0 … r1 m out. */
  const watchers = (n, r0, r1, a0 = -1.1, a1 = 1.1) => crowd(Array.from({ length: many(n) }, () => { const a = R(a0, a1), r = R(r0, r1), x = Math.sin(a) * r * 1.3, z = Math.cos(a) * r; return [x, ground(x, z), z, a + PI + R(-0.2, 0.2)]; }));

  const up = {
    *arena() {
      const hill = (x, z) => { const d = Math.hypot(x, z - 10); return -0.12 + smooth(80, 190, d) * (3 + 5 * N(x, z, 0.014)) - 3.5 * smooth(230, 330, d); };
      yield;
      yield* lay(hill, { x1: 640, z0: -640, z1: 640 });
      yield;
      // the tower the wall is the front of: its sides and back in the same panels, a steel mast at each corner, a gantry over it
      const w = half + 0.5, D = 11, mats = [];
      yield;
      const side = (pts, name) => { const P = [], Q = [], I = [], n = 40; for (let j = 0; j <= n; j++) { const y = -1 + ((H + 1) * j) / n; pts.forEach(([x, z, u, lean], i) => { P.push(x, y, z + (lean ? wall.out(x > 0 ? half : -half, y) : 0)), Q.push(u, y); }); } for (let j = 0; j < n; j++) for (let i = 0; i < pts.length - 1; i++) { const a = j * pts.length + i, b = a + pts.length; I.push(a, a + 1, b, a + 1, b + 1, b); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setIndex(I), g.computeVertexNormals(), add(g, face.material, name); };
      yield;
      side([[w, 0.05, half + 1, 1], [w, -D, half + 1 + D, 0]], "tower side"), side([[-w, -D, -half - 1 - D, 0], [-w, 0.05, -half - 1, 1]], "tower side"), side([[w, -D, 40, 0], [-w, -D, 40 + 2 * w, 0]], "tower back");
      yield;
      for (const x of [-1, 1]) for (const z of [1.2, -D - 1]) {
        const X = x * (w + 1.1), rod = (a, b, r) => mats.push(tube([a, b], r, 1, 8)), W = 0.55;
        for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) rod([X + i * W, 0, z + k * W], [X + i * W, H + 3, z + k * W], 0.07);
        for (let y = 0, e = 0; y < H + 2; y += 2.1, e++) { const s = e % 2 ? 1 : -1; rod([X - W * s, y, z - W], [X + W * s, y + 2.1, z - W], 0.035), rod([X - W * s, y, z + W], [X + W * s, y + 2.1, z + W], 0.035), rod([X - W, y, z - W * s], [X - W, y + 2.1, z + W * s], 0.035), rod([X + W, y, z - W * s], [X + W, y + 2.1, z + W * s], 0.035); }
      }
      yield;
      for (const z of [1.7, 0.7]) mats.push(tube([[-w - 1.6, H + 3, z], [w + 1.6, H + 3, z]], 0.08, 1, 8), tube([[-w - 1.6, H + 4.3, z], [w + 1.6, H + 4.3, z]], 0.08, 1, 8));
      yield;
      for (let x = -w; x < w; x += 1.6) mats.push(tube([[x, H + 3, 1.7], [x + 1.6, H + 4.3, 1.7]], 0.035, 1, 6));
      yield;
      add(merge(mats), darkSteel(), "truss", { shadow: tier >= 3 });
      yield;
      const tex = keep(banner("SEND CLIMBING", "#0e3b1c", "#c6f000")), sign = keep(std({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.85 }));
      yield;
      for (const k of [-1, 0, 1]) add(new THREE.PlaneGeometry(9.4, 1.76).translate(k * 9.6, H + 5.2, 1.75), sign, "sign", { shadow: false });
      yield;
      add(merge([-1, 1].map((x) => softBox(0.16, H, 0.16, 0.05).translate(x * (w + 0.35), H / 2, wall.out(half, H / 2) + 0.4))), lamp("#c6f000", 3.2), "edge light", { shadow: false });
      yield;
      // the stands round it, its lights, and the beams they throw up the wall
      const G = createGrandstands({ tier, night: 1 });
      yield;
      G.stand({ x: 0, z: 46, yaw: PI, len: 74, rows: 16, name: "SEND CLIMBING" });
      yield;
      for (const s of [-1, 1]) G.stand({ x: s * 47, z: 21, yaw: s > 0 ? -PI / 2 - 0.32 : PI / 2 + 0.32, len: 44, rows: 12, name: "SEND IT" });
      yield;
      const F = G.finish((g, m, o = {}) => add(g, m, "stand", o), keep);
      yield;
      if (F.mesh) group.add(F.mesh);
      yield;
      crowd(F.seats.filter(() => rnd() < (tier >= 3 ? 0.62 : 0.3)));
      yield;
      const fr = [], lp = [];
      for (const [x, z] of [[-62, 44], [62, 44], [-58, -16], [58, -16]]) { const T = floodTower(34), a = Math.atan2(-x, -z + 6); for (const [src, dst] of [[T.frame, fr], [T.lamps, lp]]) dst.push(...src.map((g) => g.rotateY(a).translate(x, 0, z))); }
      add(merge(fr.map(strip)), keep(std({ vertexColors: true, roughness: 0.4, metalness: 0.5 })), "flood towers"), add(merge(lp.map(strip)), lamp("#fff4de", 16), "lamps", { shadow: false });
      yield;
      beams([[-31, 3, 30, 0.2], [31, 3, 30, -0.2], [-20, 1, 38, 0.1], [20, 1, 38, -0.1]]);
      yield;
      // the floor: green matting, white lines, and the town's hills beyond
      add(softBox(2 * half + 20, 0.1, 19, 0.04).translate(0, -0.07, 9), keep(std({ color: "#136b34", roughness: 0.75 })), "floor", { shadow: false });
      yield;
      add(merge([[2 * half + 19, 0.16, 18.2], [2 * half + 19, 0.16, 11]].map(([w2, d, z]) => new THREE.BoxGeometry(w2, 0.02, d).translate(0, -0.008, z))), keep(std({ color: "#f4f7f0", roughness: 0.6 })), "lines", { shadow: false });
      yield;
      add(new THREE.CircleGeometry(84, 96).rotateX(-PI / 2).scale(1, 1, 0.86).translate(0, -0.09, 12), surface("concrete", { tint: "#5b635e" }), "plaza", { shadow: false });
      yield;
      const wood = [], st = tier >= 3 ? 9 : 14;
      for (let x = -330; x < 330; x += st) for (let z = -330; z < 330; z += st) { const X = x + (rnd() - 0.5) * st, Z = z + (rnd() - 0.5) * st, d = Math.hypot(X, Z - 10); if (d > 94 && d < 320 && N(X, Z, 0.018) + 0.35 * smooth(94, 150, d) > 0.02) wood.push({ x: X, y: hill(X, Z) - 0.8, z: Z, s: R(3.2, 5.6) }); }
      culls.push(createJungle(group, wood, { colors: ["#1d4a22", "#2f6a2c", "#4d7d34"], tier }));
      yield;
      const B = createBuildings(1, rnd), D3 = ["#2a2f3c", "#343a4a", "#20242f", "#2c3040"];
      yield;
      for (let k = 0; k < 96; k++) { const a = (k / 96) * 6.283 + R(-0.02, 0.02), r = R(360, 520), tall = R(22, 60) * (1 + 1.3 * (rnd() < 0.22)); B.house({ x: Math.sin(a) * r, y: -2, z: Math.cos(a) * r, w: R(20, 32), d: R(20, 32), h: tall, yaw: a, sd: 1 }, "glass", D3[k % 4], { near: false }); }
      B.finish((q, m, o) => add(q, m, "town", { ...o, shadow: false }));
      yield;
      yield* range({ r0: 620, r1: 1500, y0: -10, look: { rock: "#2a3a44", shade: "#17222a" }, h: (a, u) => 170 * u * (0.25 + 0.9 * ridge(a * 1.6, u * 1.2)) });
      yield;
    },
    *canyon() {
      const bed = (x) => 96 + 34 * Math.sin(x * 0.0085 + 0.6), h = apron((x, z) => { const d = Math.abs(z - bed(x)); return -34 + 30 * smooth(16, 74, d) + 7 * N(x, z, 0.016) + 26 * smooth(150, 420, z) * (0.5 + 0.8 * Math.max(0, N(x, z, 0.004))); }, 14, 34);
      yield;
      yield* lay(h);
      yield;
      yield* cliff({ reach: 420, top: (x) => H + (Math.abs(x) - half) * 0.06 + 13 * fbm3(x * 0.02, 2, s0, 3, 3) * smooth(half + 3, half + 40, Math.abs(x)), bend: (x) => (x < 0 ? 0.1 * (-x - half) ** 1.18 : -((x - half) ** 2) * 0.0024), rough: 12 });
      yield;
      water(-31.5, { c: ["#5fae9c", "#1f6664"], wave: 0.22, flow: [1.2, 0.1] }, 1600, [0, 60]);
      yield;
      // mesas and buttes standing out over the plain, an arch by the river
      const S = [];
      for (const [x, z, r, t] of [[190, 420, 46, 118], [-250, 520, 62, 150], [420, 640, 80, 170], [60, 760, 54, 190], [-520, 820, 110, 210], [320, 980, 60, 230], [-120, 1180, 130, 200], [700, 1050, 120, 260], [-820, 640, 100, 180]]) S.push(stack(x, z, r, t, { rnd, top: 0.96, cuts: 11, rough: 0.7, notch: 0, low: -40, around: tier >= 3 ? 72 : 36, up: tier >= 3 ? 52 : 24, squash: R(0.6, 1) }));
      yield;
      S.push(archway([96, 150], [150, 128], 40, 8));
      yield;
      add(heap(S), landM, "buttes", { shadow: false });
      yield;
      yield* range({ r0: 1200, r1: 2500, y0: -40, from: -1.9, to: 1.9, around: 560, look: { beds: 13 }, h: (a, u) => { const m = ridge(a * 2.6 + 3, u * 0.9), k = smooth(0.36, 0.43, m) * 0.42 + smooth(0.52, 0.57, m) * 0.36 + smooth(0.7, 0.74, m) * 0.22; return smooth(0, 0.2, u) * (46 + 40 * m + 270 * k); } });
      yield;
      rocks([...spots(many(150), 15, 90), ...spots(many(120), 80, 420)], "frontier", [0.5, 4.2]);
      yield;
      if (tier > 1) rocks(spots(many(130), 18, 260, { fit: (x, z, y) => y > -26 }), "frontier", [1, 2], { kind: "cactus", sink: 0.02, near: 60, far: 420 });
      yield;
      dust("#e8a878", 0.5);
      yield;
      watchers(26, 17, 24);
      yield;
    },
    *seacliff() {
      yield* cliff({ reach: 420, low: -12, top: (x) => H + 9 * fbm3(x * 0.018, 2, s0, 3, 3) * smooth(half + 3, half + 40, Math.abs(x)) - 0.05 * Math.max(0, x - half), bend: (x) => (x < 0 ? 0.16 * (-x - half) ** 1.16 : -((x - half) ** 2) * 0.0026), rough: 13 });
      yield;
      ground = () => -0.1;
      yield;
      water(-2.4, { c: ["#5fd6cf", "#0c5a86"], wave: 1.1, foam: 1 });
      yield;
      // the rocks along its foot, stacks and an arch out in the bay
      const S = [], near = tier >= 3 ? { around: 60, up: 44 } : { around: 30, up: 20 };
      for (let k = 0; k < 15; k++) S.push(stack((k % 2 ? 1 : -1) * R(half + 12, half + 150), R(4, 34), R(3, 8), R(2, 11), { rnd, top: 0.7, notch: 0.3, ...near }));
      yield;
      for (const [x, z, r, t] of [[92, 130, 15, 62], [138, 190, 20, 84], [-170, 260, 26, 74], [250, 330, 30, 96], [60, 420, 22, 58], [-330, 480, 44, 90], [420, 260, 36, 104]]) S.push(stack(x, z, r, t, { rnd, top: 0.6, notch: 0.24, ...near, lean: [R(-5, 5), R(-4, 4)] }));
      yield;
      S.push(archway([176, 96], [232, 128], 58, 10));
      yield;
      add(heap(S), landM, "stacks");
      yield;
      yield* range({ r0: 1500, r1: 2900, y0: -30, from: -1.7, to: -0.35, look: { low: "#5f7f45", tree: 0.7 }, h: (a, u) => 190 * smooth(0, 0.4, u) * (0.3 + ridge(a * 4, u)) });
      yield;
      const top = []; for (let k = 0; k < many(60); k++) { const s = k % 2 ? 1 : -1; top.push({ x: s * R(half + 3, 190), y: H - 1, z: R(-60, -9) }); }
      stand("umbrella", top, [0.8, 1.5]);
      yield;
      pontoon();
      yield;
      const f = afloat(group, sailboat(), Array.from({ length: many(9) + 3 }, () => ({ x: R(-500, 700), y: -2.4, z: R(120, 900), ry: rnd() * 6.28, s: R(1.1, 1.8) })));
      yield;
      (f.mesh.frustumCulled = false), animated.push((t) => f.update(t));
      yield;
      lighthouse(group, { x: 420, z: 262, y: 100 });
      yield;
      surf(26);
      yield;
    },
    *temple() {
      const h = apron((x, z) => -5 + 9 * N(x, z, 0.012) + 90 * smooth(240, 900, Math.hypot(x, z)) * (0.35 + ridge(x * 0.0016, z * 0.0016)), 18, 40);
      yield;
      yield* lay(h);
      yield;
      // the pyramid: the climb is its great stair; its terraces step back to both sides, each with a carved lip
      const P = [], Q = [], I = [], quad = (a, b, c, d, u0, v0, w, t) => { const n = P.length / 3; P.push(...a, ...b, ...c, ...d), Q.push(u0, v0, u0 + w, v0, u0 + w, v0 + t, u0, v0 + t), I.push(n, n + 1, n + 2, n, n + 2, n + 3); };
      const steps = 8, sh = H / steps, edge = half + 1;
      yield;
      for (let k = 0; k < steps; k++) for (const s of [-1, 1]) {
        const y = k * sh - (k ? 0 : 3), t = sh + (k ? 0 : 3), out = 74 - k * 8.6, x0 = s * edge, x1 = s * (edge + out), z = -1.9 - k * 2.6, zb = z - 2.6, u = s * (half + 3 + 60 * k), F = (a, b, c, d, ...m) => (s > 0 ? quad(a, b, c, d, ...m) : quad(b, a, d, c, ...m));
        F([x0, y, z], [x1, y, z], [x1, y + t, z], [x0, y + t, z], u, y, s * out, t), F([x1, y, z], [x1, y, -90], [x1, y + t, -90], [x1, y + t, z], u + s * out, y, 90, t), F([x0, y + t, z], [x1, y + t, z], [x1, y + t, zb], [x0, y + t, zb], u, y + t, s * out, 2.6), F([x1 - s * 8.6, y + t, z], [x1, y + t, z], [x1, y + t, -90], [x1 - s * 8.6, y + t, -90], u, y + t, 8.6, 90);
        F([x0, y + t - 0.9, z + 0.55], [x1, y + t - 0.9, z + 0.55], [x1, y + t, z + 0.55], [x0, y + t, z + 0.55], u, y + t - 0.9, s * out, 0.9), F([x0, y + t, z + 0.55], [x1, y + t, z + 0.55], [x1, y + t, z], [x0, y + t, z], u, y + t, s * out, 0.55), F([x0, y + t - 0.9, z], [x1, y + t - 0.9, z], [x1, y + t - 0.9, z + 0.55], [x0, y + t - 0.9, z + 0.55], u, y, s * out, 0.55);
      }
      yield;
      // the climb's own flanks, and the shrine on the top
      for (const s of [-1, 1]) { const n = 24; for (let j = 0; j < n; j++) { const y = (H * j) / n - (j ? 0 : 3), y1 = (H * (j + 1)) / n, x = s * (half + 0.7), z = (v) => wall.out(s * half, Math.max(0, v)) - 0.2, a = [[x, y, z(y)], [x, y, -40], [x, y1, -40], [x, y1, z(y1)]]; s > 0 ? quad(...a, half + 2, y, 40, y1 - y) : quad(a[1], a[0], a[3], a[2], -half - 42, y, 40, y1 - y); } }
      const box = (x, y, z, w, t, d) => { const X = w / 2, Z = d / 2; quad([x - X, y, z + Z], [x + X, y, z + Z], [x + X, y + t, z + Z], [x - X, y + t, z + Z], 200 + x, y, w, t), quad([x + X, y, z + Z], [x + X, y, z - Z], [x + X, y + t, z - Z], [x + X, y + t, z + Z], 230 + x, y, d, t), quad([x - X, y, z - Z], [x - X, y, z + Z], [x - X, y + t, z + Z], [x - X, y + t, z - Z], 260 + x, y, d, t), quad([x - X, y + t, z + Z], [x + X, y + t, z + Z], [x + X, y + t, z - Z], [x - X, y + t, z - Z], 290 + x, y, w, d), quad([x + X, y, z - Z], [x - X, y, z - Z], [x - X, y + t, z - Z], [x + X, y + t, z - Z], 320 + x, y, w, t); };
      yield;
      for (const x of [-9, -5, 5, 9]) box(x, H, -9, 1.5, 6.5, 1.5), box(x, H, -19, 1.5, 6.5, 1.5);
      yield;
      box(0, H + 6.5, -14, 24, 1.3, 14), box(0, H + 7.8, -14, 19, 1.2, 10.5), box(0, H + 9, -14, 13, 1.2, 7), box(0, H + 10.2, -14, 7, 1.4, 4);
      yield;
      const g = new THREE.BufferGeometry();
      yield;
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setIndex(I), g.computeVertexNormals(), add(g, face.material, "pyramid");
      yield;
      add(new THREE.PlaneGeometry(2 * edge, 60).rotateX(-PI / 2).translate(0, H - 0.02, -30), surface("stone"), "terrace", { shadow: false });
      yield;
      add(merge([-7, 7].flatMap((x) => [paintGeo(new THREE.CylinderGeometry(0.9, 0.5, 0.7, 20).translate(x, H + 0.95, -5), "#c79a35"), paintGeo(new THREE.CylinderGeometry(0.35, 0.6, 0.6, 20).translate(x, H + 0.3, -5), "#8f8a70")]).map(strip)), keep(std({ vertexColors: true, roughness: 0.4, metalness: 0.6 })), "braziers");
      yield;
      flames([[-7, H + 1.4, -5, 1.2], [7, H + 1.4, -5, 1.2], [-half - 4, 1.6, 5, 1], [half + 4, 1.6, 5, 1]]);
      yield;
      // the jungle, close in and up the hills, and mist lying in it
      const list = [], st = 9 * (tier >= 3 ? 1 : 1.6);
      for (let x = -620; x < 620; x += st) for (let z = 26; z < 760; z += st) { const X = x + (rnd() - 0.5) * st, Z = z + (rnd() - 0.5) * st, d = Math.hypot(Math.max(0, Math.abs(X) - half - 20), Z); if (d > 40 && rnd() < 0.96 * smooth(36, 70, d)) list.push({ x: X, y: ground(X, Z) - 0.8, z: Z, s: R(4.2, 7.6) }); }
      culls.push(createJungle(group, list, { colors: ["#2c6424", "#4a852e", "#7d9f3a"], tier }));
      yield;
      stand("canopy", spots(many(44), 34, 90, { fit: (x) => Math.abs(x) > half + 8 }), [0.8, 1.3]), stand("kapok", spots(many(20), 44, 150, { fit: (x) => Math.abs(x) > half + 14 }), [0.8, 1.25]), stand("banana", spots(many(70), 19, 60, { fit: (x) => Math.abs(x) > half + 4 }), [0.9, 1.7]);
      yield;
      const terr = []; for (let k = 0; k < many(110); k++) { const j = Math.floor(rnd() * steps), s = rnd() < 0.5 ? -1 : 1; terr.push({ x: s * (edge + R(1, 72 - j * 8.6)), y: (j + 1) * sh, z: -1.9 - j * 2.6 - 1.4 }); }
      stand("banana", terr, [0.45, 0.95], { far: 260 });
      yield;
      const hang = []; for (let k = 0; k < many(90); k++) { const j = Math.floor(rnd() * steps), s = rnd() < 0.5 ? -1 : 1; hang.push({ x: s * (edge + R(1, 70 - j * 8.6)), y: (j + 1) * sh - R(4, 7), z: -1.8 - j * 2.6 + 0.6, ry: 0 }); }
      stand("climber", hang, [0.9, 1.6], { far: 300 });
      yield;
      rocks(spots(many(60), 17, 70), "keep", [0.5, 2.6]);
      yield;
      vines(), watchers(22, 18, 24);
      yield;
    },
    *icefall() {
      const h = apron((x, z) => -9 - 26 * smooth(40, 260, z) + 7 * N(x, z, 0.014) + 200 * smooth(300, 1200, Math.hypot(x, z)) * ridge(x * 0.0013, z * 0.0013), 15, 46);
      yield;
      yield* lay(h);
      yield;
      const rock = keep(landMaterial({ ...L.land, steep: [0.46, 0.66] }, { low: tier === 1 }));
      yield;
      yield* cliff({ reach: 430, mat: rock, low: -8, top: (x) => H + 5 + 24 * smooth(half, half + 70, Math.abs(x)) + 16 * fbm3(x * 0.02, 2, s0, 3, 3) * smooth(half + 3, half + 40, Math.abs(x)), bend: (x) => 0.2 * (Math.abs(x) - half) ** 1.18 * (x < 0 ? 1 : 0.55), rough: 12 });
      yield;
      // great icicles down both its flanks, and shrouds of ice on the rock beside it
      const g = [];
      for (let k = 0; k < many(150) + 24; k++) { const s = k % 2 ? 1 : -1, y = R(6, H), l = R(2, 13) * (0.4 + 0.6 * rnd()), x = s * (half + 0.3 + 11 * rnd() ** 1.6), r = l * R(0.05, 0.1) + 0.05, c = new THREE.ConeGeometry(r, l, 9, 10, true).rotateX(PI), p = c.attributes.position; for (let i = 0; i < p.count; i++) { const v = p.getY(i), w = 1 + 0.18 * Math.sin(v * 5 + k) + 0.12 * Math.sin(v * 11 + k * 2); p.setXYZ(i, p.getX(i) * w, v, p.getZ(i) * w); } g.push(c.translate(x, y - l / 2, wall.out(s * half, pin(y, 0, H)) - 0.6 + 0.2 * (Math.abs(x) - half) ** 1.18 * 0.5 + R(0.2, 1.4))); }
      add(merge(g.map(strip)), keep(new THREE.MeshPhysicalMaterial({ color: "#cfeafa", roughness: 0.12, transparent: true, opacity: 0.86, envMapIntensity: 1.3, emissive: "#3f93c4", emissiveIntensity: 0.12 })), "icicles");
      yield;
      // the pool it froze over, fir woods, and the mountains round
      add(new THREE.CircleGeometry(1, 64).rotateX(-PI / 2).scale(half + 15, 1, 19).translate(0, -0.06, 4), keep(new THREE.MeshPhysicalMaterial({ color: "#9fd4ee", roughness: 0.1, envMapIntensity: 1.1, clearcoat: 1, clearcoatRoughness: 0.05 })), "ice", { shadow: false });
      yield;
      yield* firs(spots(Math.max(240, many(1300)), 30, 520, { bias: 1.1, fit: (x, z, y) => y < 40 && Math.hypot(x / 1.6, z) > 26 }), [1.2, 2.7], 0.8);
      yield;
      yield* range({ r0: 900, r1: 2700, y0: -60, from: -2.2, to: 2.2, around: 560, rings: 64, look: { rock: "#8d95a3", shade: "#525a6a", snow: 0.16 }, h: (a, u) => 1050 * smooth(0, 0.6, u) * (0.12 + ridge(a * 2.1, u * 1.1)) });
      yield;
      rocks(spots(many(60), 17, 120), "heights", [0.6, 3.4]);
      yield;
      snowing(1), watchers(22, 18, 24);
      yield;
    },
    *granite() {
      const h = apron((x, z) => { const d = Math.hypot(x * 0.5, z), slope = -150 * smooth(20, 420, d), river = Math.abs(z - 560 - 60 * Math.sin(x * 0.004)); return slope + 12 * N(x, z, 0.008) - 6 * smooth(40, 8, river) + 620 * smooth(760, 1900, z) * (0.35 + ridge(x * 0.0011, z * 0.0011)); }, 14, 60);
      yield;
      yield* lay(h, { x1: 2000, z1: 2300 });
      yield;
      yield* cliff({ reach: 640, low: -60, c: 1.5, top: (x) => H + (x < 0 ? 0.42 * smooth(half, half + 160, -x) * 160 : -0.1 * (x - half)) + 18 * fbm3(x * 0.014, 2, s0, 3, 3) * smooth(half + 3, half + 40, Math.abs(x)), bend: (x) => (x < 0 ? 0.34 * (-x - half) ** 1.14 : -((x - half) ** 2) * 0.0019), rough: 15 });
      yield;
      water(-157, { c: ["#5f9fa6", "#17465a"], wave: 0.4, flow: [0.9, 0.1] }, 2600, [0, 200]);
      yield;
      yield* firs(spots(Math.max(300, many(3000)), 40, 820, { a0: -1.35, a1: 1.35, bias: 1, fit: (x, z, y) => y > -150 && y < 80 }), [1.5, 3.2]);
      yield;
      yield* range({ r0: 1600, r1: 3900, y0: -160, from: -1.9, to: 1.9, around: 560, rings: 64, look: { low: "#4d6a3c", tree: 0.34, snow: 0.6 }, h: (a, u) => 1150 * smooth(0, 0.55, u) * (0.2 + ridge(a * 2.3, u * 1.3)) });
      yield;
      rocks([...spots(many(110), 15, 80), ...spots(many(50), 80, 260)], "heights", [0.6, 5]);
      yield;
      camp(), clouds(), watchers(16, 17, 23);
      yield;
    },
    *skyline() {
      yield* lay(() => -0.12, { x1: 700, z1: 900 });
      yield;
      // the tower: the climb is its front; its corners, its back, and a crown over it with the city's biggest sign
      const D = 26, X = half + 6, P = [], Q = [], I = [], n = Math.round(H / 4), quad = (a, b, c, d, u0, v0, w, t) => { const k = P.length / 3; P.push(...a, ...b, ...c, ...d), Q.push(u0, v0, u0 + w, v0, u0 + w, v0 + t, u0, v0 + t), I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
      yield;
      for (const s of [-1, 1]) { const f = (a, b, w) => (s > 0 ? quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], half + 0.8, 0, w, H) : quad([b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], H, a[1]], [b[0], H, b[1]], -half - 0.8 - w, 0, w, H)); f([s * (half - 0.1), -0.45], [s * X, -0.45], X - half), f([s * X, -0.45], [s * X, -D], D); }
      quad([X, 0, -D], [-X, 0, -D], [-X, H, -D], [X, H, -D], 60, 0, 2 * X, H);
      yield;
      const g = new THREE.BufferGeometry();
      yield;
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setIndex(I), g.computeVertexNormals(), add(g, face.material, "tower");
      yield;
      add(new THREE.BoxGeometry(2 * X, 0.5, D - 0.6).translate(0, H - 0.27, -D / 2 - 0.4), surface("concrete", { tint: "#6a6f7c" }), "roof");
      yield;
      const tex = keep(banner("SEND IT", "#07140b", "#c6f000")), sign = keep(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.7, 1.7, 1.7), side: THREE.DoubleSide }));
      yield;
      add(new THREE.PlaneGeometry(24, 4.5).translate(0, H + 8.6, -9), sign, "sign", { shadow: false });
      yield;
      add(merge([-10, -4, 4, 10].flatMap((x) => [tube([[x, H, -9.3], [x, H + 11, -9.3]], 0.12, 1, 8), tube([[x, H, -13], [x, H + 7, -9.3]], 0.09, 1, 8)])), darkSteel(), "sign frame");
      yield;
      add(merge([-1, 1].flatMap((s) => [softBox(0.18, H, 0.18, 0.06).translate(s * (half + 0.35), H / 2, 0.3), softBox(0.14, H, 0.14, 0.05).translate(s * X, H / 2, -0.3)])), lamp("#c6f000", 3), "neon", { shadow: false });
      yield;
      add(softBox(2 * X, 0.16, 0.16, 0.05).translate(0, H + 0.1, -0.5), lamp("#36d1ff", 3), "neon top", { shadow: false });
      yield;
      // the town: blocks of towers either side of the avenue the wall looks down
      const B = createBuildings(1, rnd), D3 = ["#2a2f3c", "#343a4a", "#20242f", "#2c3040"], near = [];
      yield;
      for (let z = -40; z < 760; z += 42) for (const s of [-1, 1]) for (let c = 0; c < 6; c++) { const w = R(22, 32), d = R(24, 34), x = s * (48 + c * 44 + R(-3, 3)); if (z < 6 && c === 0) continue; const tall = R(26, 74) * (1 + 0.9 * (rnd() < 0.24)) * (1 + 0.0011 * z), b = { x, y: 0, z: z + R(-2, 2), w: d, d: w, h: tall, yaw: 0, sd: -s }; B.house(b, "glass", D3[Math.floor(rnd() * 4)], { near: false }), near.push(b); }
      for (let c = -5; c <= 5; c++) B.house({ x: c * 46, y: 0, z: 800 + R(0, 40), w: 34, d: 34, h: R(110, 230), yaw: 0, sd: 1 }, "glass", D3[(c + 10) % 4], { near: false });
      yield;
      B.finish((q, m, o) => add(q, m, "town", { ...o, shadow: false }));
      yield;
      const tubes = [[], [], [], []];
      yield;
      for (const b of near) if (b.z < 420 && rnd() < 0.62) { const k = Math.floor(rnd() * 4), side = Math.sign(-b.x), x = b.x + side * (b.d / 2 + 0.3), y = R(6, b.h - 4), t = R(3, 9); rnd() < 0.5 ? tubes[k].push(softBox(0.3, t * 1.6, 1.1, 0.1).translate(x, y, b.z + R(-7, 7))) : tubes[k].push(softBox(b.d + 0.6, 0.3, b.w + 0.6, 0.1).translate(b.x, b.h - R(0.4, 3), b.z)); }
      ["#c6f000", "#36d1ff", "#ffb300", "#ff7a3d"].forEach((c, k) => tubes[k].length && add(merge(tubes[k]), lamp(c, 2.6), "neon", { shadow: false }));
      yield;
      traffic(), beams([[-30, 0, 40, 0.16], [30, 0, 40, -0.16]]), watchers(34, 17, 26);
      yield;
    },
    *volcano() {
      // a black shelf at the wall's foot, then the lake of fire, and the crater's far rim
      const h = (x, z) => -0.12 - 34 * smooth(21 + 5 * N(x, 3, 0.05), 40 + 8 * N(x, 9, 0.04), z + 0.0009 * x * x) + 2.4 * N(x, z, 0.06) * smooth(15, 26, z + Math.max(0, Math.abs(x) - half));
      yield;
      yield* lay(h, { x1: 700, z1: 520 });
      yield;
      yield* cliff({ reach: 460, low: -34, top: (x) => H + 14 * fbm3(x * 0.02, 2, s0, 3, 3) * smooth(half + 3, half + 40, Math.abs(x)), bend: (x) => 0.0021 * (Math.abs(x) - half) ** 2, rough: 9 });
      yield;
      lava(-15);
      yield;
      yield* range({ r0: 400, r1: 900, y0: -34, from: -1.75, to: 1.75, look: { rock: "#4a4144", shade: "#1f1a1d", beds: 11 }, h: (a, u) => (140 + 90 * ridge(a * 2.4, 0.3)) * smooth(0, 0.5, u) * (1 - 0.35 * smooth(0.7, 1, u)) });
      yield;
      const S = []; for (let k = 0; k < 11; k++) S.push(stack(R(-260, 260), R(60, 330), R(5, 16), R(-6, 24), { rnd, top: 0.7, cuts: 13, notch: 0, low: -34, around: 40, up: 26 }));
      add(heap(S), landM, "islands", { shadow: false });
      yield;
      rocks([...spots(many(90), 15, 24), ...spots(many(30), 17, 26)], "basalt", [0.4, 2.2]);
      yield;
      embers(), smoke(), watchers(12, 15.5, 19, -0.8, 0.8);
      yield;
    },
    *crystal() {
      const h = (x, z) => -0.12 + 6.5 * smooth(13, 30, Math.hypot(x, z - 10)) * (0.4 + 0.9 * ridge(x * 0.03, z * 0.03)) - 1.6 * smooth(9, 2, Math.hypot((x - 13) / 1.4, z - 19));
      yield;
      yield* lay(h, { x1: 90, z0: -8, z1: 90 });
      yield;
      water(-0.75, { c: ["#38e0d8", "#12246e"], wave: 0.12, flow: [0.02, 0.03], foam: 0 }, 26, [13, 66]);
      yield;
      // the hollow: a great bell of rock round you that opens to the night over the wall's top
      const nA = tier >= 3 ? 150 : 80, nY = tier >= 3 ? 90 : 46, P = [], Q = [], I = [], Yt = H + 16;
      yield;
      for (let j = 0; j <= nY; j++) for (let i = 0; i <= nA; i++) {
        const v = j / nY, a = -PI / 2 - 0.42 + (PI + 0.84) * (i / nA), y = -4 + (Yt + 4) * v;
        P.push(...hollow(a, y)), Q.push(half + 6 + (a + 2.2) * 38, y);
      }
      yield;
      for (let j = 0; j < nY; j++) for (let i = 0; i < nA; i++) { const a = j * (nA + 1) + i, b = a + nA + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
      const g = new THREE.BufferGeometry();
      yield;
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setIndex(I), g.computeVertexNormals(), add(g, face.material, "hollow", { shadow: false });
      yield;
      yield* cliff({ reach: 62, low: -5, top: () => H + 1, bend: (x) => 0.02 * (Math.abs(x) - half) ** 2, rough: 6, back: 70 });
      yield;
      giants(), motes("#a8f0ff", 0.5);
      yield;
      crowd([]);
      yield;
    },
    *moon() {
      const holes = Array.from({ length: 46 }, () => ({ x: R(-900, 900), z: R(40, 1500), r: 8 * (1 + 12 * rnd() ** 3) }));
      yield;
      const h = apron((x, z) => { let y = -16 * smooth(20, 220, z) + 5 * N(x, z, 0.01) + 160 * smooth(700, 1500, Math.hypot(x, z)) * ridge(x * 0.0018, z * 0.0018); for (const c of holes) { const d = Math.hypot(x - c.x, z - c.z) / c.r; if (d < 1.7) y += c.r * 0.2 * (d < 1 ? (d * d - 1) * 0.9 + 0.32 * smooth(0.6, 1, d) : 0.32 * (1 - smooth(1, 1.7, d))); } return y; }, 15, 40);
      yield;
      yield* lay(h, { x1: 1700, z1: 2200 });
      yield;
      yield* cliff({ reach: 620, low: -24, c: 1.6, top: (x) => H + 22 * fbm3(x * 0.012, 2, s0, 3, 3) * smooth(half + 3, half + 50, Math.abs(x)) - 0.04 * Math.abs(x), bend: (x) => 0.0012 * (Math.abs(x) - half) ** 2, rough: 17 });
      yield;
      rocks([...spots(many(160), 16, 120), ...spots(many(120), 90, 520)], "regolith", [0.4, 5]);
      yield;
      const e = createEarth({ sun: light.dir, r: 330, at: [1150, 900, 2300] });
      yield;
      group.add(e.mesh), animated.push((t) => e.update(t)), kept.push(e);
      yield;
      lander(), watchers(18, 17, 24);
      yield;
    },
  }[id];
  yield;
  if (up) yield* up();
  yield;

  // --- pieces ------------------------------------------------------------------------------------------------------------------------------
  /** Soft beams of light up into the air: [x, y, z, lean]. */
  function beams(list) {
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, name: "Beam", vertexShader: "varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }", fragmentShader: "varying vec2 vUv; varying vec3 vN, vV; void main() { float e = pow(abs(dot(vN, vV)), 2.2), a = e * pow(1.0 - vUv.y, 1.6) * 0.085; gl_FragColor = vec4(vec3(0.86, 0.95, 1.0) * a, a); }" }));
    const all = list.map(([x, y, z, lean]) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(7, 0.5, 120, 40, 1, true).translate(0, 60, 0), m); o.position.set(x, y, z), (o.rotation.z = -lean), (o.rotation.x = -0.1), (o.renderOrder = 4), (o.name = "beam"), group.add(o); return [o, lean]; });
    animated.push((t) => all.forEach(([o, l], i) => { (o.rotation.z = -l + 0.13 * Math.sin(t * 0.23 + i * 1.7)), (o.rotation.x = -0.12 + 0.1 * Math.sin(t * 0.17 + i * 2.3)); }));
  }
  /** What hangs in the air: snow, embers, dust, a cave's lights. */
  function snowing(k) { const f = createFall(group, { n: many(3200 * k), wind: 0.5, fall: 1.1, px: Math.min(2, renderer.getPixelRatio()), size: 0.8 }); animated.push((t, dt, cam) => cam && f.update(t, cam.position)), kept.push(f); }
  function embers() { const f = createFall(group, { n: many(900), wind: 0.5, fall: -1.7, px: Math.min(2, renderer.getPixelRatio()), size: 0.6, color: "#ff9a4a" }); (f.mesh.material.blending = THREE.AdditiveBlending), animated.push((t, dt, cam) => cam && f.update(t, cam.position)), kept.push(f); }
  function motes(color, k) { const f = createFall(group, { n: many(700 * k), wind: 0.05, fall: -0.12, px: Math.min(2, renderer.getPixelRatio()), size: 0.5, color }); (f.mesh.material.blending = THREE.AdditiveBlending), animated.push((t, dt, cam) => cam && f.update(t, cam.position)), kept.push(f); }
  function dust(color, k) { const f = createFall(group, { n: many(420 * k), wind: 1.6, fall: 0.12, px: Math.min(2, renderer.getPixelRatio()), size: 0.4, color }); animated.push((t, dt, cam) => cam && f.update(t, cam.position)), kept.push(f); }
  /** A floating stage at the sea cliff's foot. */
  function pontoon() {
    const w = 2 * half + 12, d = 17, g = [], leg = [];
    for (let z = -2; z < d - 2; z += 0.3) g.push(paintGeo(softBox(w, 0.09, 0.27, 0.02, 1).translate(0, -0.15, z), ["#b98d5c", "#a87c4d", "#c59a68", "#9c7246"][Math.floor(rnd() * 4)]));
    for (let x = -w / 2 + 1; x <= w / 2; x += (w - 2) / 7) leg.push(paintGeo(new THREE.CylinderGeometry(0.75, 0.75, d - 1, 20).rotateX(PI / 2).translate(x, -1.6, d / 2 - 2), "#1f8f3f"));
    for (const s of [-1, 1]) leg.push(...[0, 1, 2, 3].map((k) => paintGeo(tube([[s * (w / 2 - 0.15), -0.1, 1 + k * 4], [s * (w / 2 - 0.15), 1, 1 + k * 4]], 0.045, 1, 8), "#f4f7f0")), paintGeo(tube([[s * (w / 2 - 0.15), 0.95, 0.4], [s * (w / 2 - 0.15), 0.95, 13.6]], 0.045, 1, 8), "#c6f000"));
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.78 })), "deck"), add(merge(leg.map(strip)), keep(std({ vertexColors: true, roughness: 0.4 })), "floats");
    crowd(Array.from({ length: many(22) }, (_, k) => [-w / 2 + 1.5 + (k * (w - 3)) / many(22), -0.1, 13 + R(-0.6, 0.6), PI + R(-0.3, 0.3)]));
  }
  /** Foam where the sea meets the cliff. */
  function surf(n) {
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 } }, name: "Surf", vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 vUv; uniform float t; float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main() { vec2 q = vec2(vUv.x * 160.0, vUv.y * 6.0); float w = 0.5 + 0.5 * sin(t * 0.9 + q.x * 0.21 + 3.0 * n(q * vec2(0.1, 0.0) + 3.0)), a = smoothstep(0.45, 0.8, n(q + vec2(0.0, t * 0.4)) * 0.6 + n(q * 2.7 - t * 0.3) * 0.4 + 0.42 * w * (1.0 - vUv.y) - 0.3 * vUv.y); gl_FragColor = vec4(vec3(0.95, 0.99, 1.0), a * smoothstep(1.0, 0.5, vUv.y) * 0.85); }" }));
    const P = [], Q = [], I = []; let n2 = 0;
    for (const s of [-1, 1]) for (let k = 0; k <= 60; k++) { const x = s * (half + 1 + k * 5), z = (s < 0 ? 0.16 * (k * 5) ** 1.16 : -0.0026 * (k * 5) ** 2) - 1; P.push(x, -2.3, z - 3, x, -2.3, z + n * 0.35), Q.push(k / 60, 0, k / 60, 1); if (k) I.push(n2 - 2, n2, n2 - 1, n2 - 1, n2, n2 + 1); n2 += 2; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(Q, 2)), g.setIndex(I), (m.side = THREE.DoubleSide);
    const o = add(g, m, "surf", { shadow: false }); (o.renderOrder = 2), animated.push((t) => (m.uniforms.t.value = t % 600));
  }
  /** Vines down the temple's ways up, with their leaves. */
  function vines() {
    const g = [], leaves = [];
    for (const l of wall.lines) for (const o of [-0.35, 0.3]) {
      const pts = l.filter((_, k) => k % 3 === 0).map(([a, y]) => { const A = a + o + 0.3 * Math.sin(y * 0.9 + o * 9); return [A, y, wall.out(A, y) + 0.05]; });
      if (pts.length > 3) g.push(tube(pts, 0.045 + 0.02 * rnd(), pts.length * 3, 6));
      for (const [a, y, z] of pts) for (let k = 0; k < (tier >= 3 ? 5 : 2); k++) leaves.push({ x: a + R(-0.3, 0.3), y: y + R(-0.8, 0.8), z: z + R(0.02, 0.1), rx: R(-0.7, 0.2), ry: R(-0.7, 0.7), rz: R(-3, 3), s: R(0.13, 0.27), color: ["#3f7f2a", "#5a9a34", "#2f6a24", "#7fb03c"][Math.floor(rnd() * 4)] });
    }
    add(merge(g), keep(std({ color: "#5b4a2c", roughness: 0.9 })), "vines");
    const leaf = new THREE.PlaneGeometry(1, 1.3, 2, 3), p = leaf.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, v = p.getY(i) / 1.3 + 0.5, w = Math.sin(PI * v ** 0.7); p.setXYZ(i, u * 0.5 * w, v * 1.3, 0.16 * Math.abs(u) * w - 0.25 * v * v); }
    leaf.computeVertexNormals();
    const im = instanced(leaf, keep(std({ roughness: 0.55, side: THREE.DoubleSide })), leaves, { shadow: tier >= 3 });
    (im.name = "leaves"), group.add(im);
  }
  /** Fires: [x, y, z, size]. */
  function flames(list) {
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t: { value: 0 } }, name: "Flame", vertexShader: "varying vec2 vUv; varying float vS; attribute vec3 aAt; attribute float aS; uniform float t; void main() { vUv = uv; vS = aAt.x; vec4 p = viewMatrix * vec4(aAt, 1.0); p.xy += position.xy * aS; gl_Position = projectionMatrix * p; }", fragmentShader: "varying vec2 vUv; varying float vS; uniform float t; float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main() { vec2 q = vUv - vec2(0.5, 0.0); q.x += (n(vec2(vUv.y * 3.0 - t * 2.2, vS)) - 0.5) * 0.35 * vUv.y; float w = 0.3 * (1.0 - vUv.y) * smoothstep(-0.05, 0.22, vUv.y) + 0.02, a = smoothstep(w, w * 0.25, abs(q.x)) * smoothstep(1.0, 0.3, vUv.y + 0.5 * n(vec2(q.x * 9.0 + vS, vUv.y * 5.0 - t * 3.4))); gl_FragColor = vec4(mix(vec3(2.6, 0.5, 0.06), vec3(3.4, 2.2, 0.9), a * a) * a, a); }" }));
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1.4, 2.4).translate(0, 1.1, 0);
    g.setIndex(q.index), g.setAttribute("position", q.attributes.position), g.setAttribute("uv", q.attributes.uv), g.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((f) => f.slice(0, 3))), 3)), g.setAttribute("aS", new THREE.InstancedBufferAttribute(new Float32Array(list.map((f) => f[3])), 1)), (g.instanceCount = list.length);
    const o = add(g, m, "flames", { shadow: false }); (o.frustumCulled = false), (o.renderOrder = 5), animated.push((t) => (m.uniforms.t.value = t % 600));
  }
  /** Hanging tents on the giant, where big climbs sleep. */
  function camp() {
    const g = [];
    for (const [x, y, c] of [[-half - 5, 34, "#c6f000"], [half + 4.5, 61, "#ff8a3d"], [-half - 7, 92, "#36d1ff"]]) {
      const z = wall.out(Math.sign(x) * half, y) + 1.6, top = [x, y + 3.4, z - 1.3];
      g.push(paintGeo(softBox(2.3, 0.1, 1.3, 0.04).translate(x, y, z), "#2a2f34"), paintGeo(new THREE.ConeGeometry(1.5, 1.8, 4, 6, true).rotateY(PI / 4).scale(1.05, 1, 0.62).translate(x, y + 0.95, z), c));
      for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.push(paintGeo(tube([[x + i * 1.1, y, z + k * 0.6], top], 0.018, 1, 5), "#f4f7f0"));
      g.push(paintGeo(softBox(0.4, 0.75, 0.35, 0.1).translate(x + 0.6, y - 0.95, z), "#1f8f3f"), paintGeo(tube([[x + 0.6, y, z], [x + 0.6, y - 0.6, z]], 0.015, 1, 5), "#f4f7f0"));
    }
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })), "hanging tents");
  }
  /** Morning cloud lying in the valley. */
  function clouds() {
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, c: { value: new THREE.Color(light.mood.lit) }, s: { value: new THREE.Color(light.mood.shade) } }, name: "Valley cloud", vertexShader: "varying vec3 vG; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vG = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }", fragmentShader: "varying vec3 vG; uniform float t; uniform vec3 c, s; float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } float f5(vec2 p) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * n(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return r; } void main() { vec2 q = vG.xz * 0.0052 + vec2(t * 0.004, 0.0); float d = f5(q + f5(q * 0.7 + 3.0) * 1.2), l = f5(q + vec2(-0.12, 0.05) + f5(q * 0.7 + 3.0) * 1.2), r = length(vG.xz - vec2(0.0, 620.0)), a = smoothstep(0.42, 0.72, d) * smoothstep(780.0, 380.0, r) * smoothstep(10.0, 90.0, abs(cameraPosition.y - vG.y)); gl_FragColor = vec4(mix(s, c * 1.15, clamp(0.5 + (d - l) * 4.0, 0.0, 1.0)), a * 0.8); }" }));
    for (const y of [-74, -62, -52]) { const o = add(new THREE.PlaneGeometry(1700, 1400).rotateX(-PI / 2).translate(0, y, 640), m, "cloud", { shadow: false }); o.renderOrder = 3; }
    animated.push((t) => (m.uniforms.t.value = t));
  }
  /** The avenue's traffic, seen from up here: two streams of lamps. */
  function traffic() {
    const n = many(90) + 20, list = Array.from({ length: n }, (_, k) => ({ s: k % 2 ? 1 : -1, lane: (k >> 1) % 2, at: rnd() * 700, v: R(9, 16) })), g = merge([softBox(1.7, 0.5, 4.2, 0.2).translate(0, 0.55, 0), softBox(1.5, 0.5, 2.2, 0.2).translate(0, 1, -0.2)]);
    const cars = instanced(g, keep(std({ roughness: 0.25, metalness: 0.5 })), list.map((c) => ({ x: 0, y: 0, z: 0, color: ["#e8ebe6", "#23272f", "#1f8f3f", "#8d97a5", "#c6f000"][Math.floor(rnd() * 5)] }))), head = instanced(merge([-0.6, 0.6].map((x) => softBox(0.34, 0.14, 0.1, 0.03).translate(x, 0.6, 2.12))), lamp("#fff2d0", 9), list.map(() => ({ x: 0, y: 0, z: 0 }))), tail = instanced(merge([-0.6, 0.6].map((x) => softBox(0.34, 0.14, 0.1, 0.03).translate(x, 0.65, -2.12))), lamp("#ff2a12", 6), list.map(() => ({ x: 0, y: 0, z: 0 }))), M = new THREE.Matrix4(), q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (const o of [cars, head, tail]) (o.frustumCulled = false), group.add(o);
    animated.push((t) => { list.forEach((c, i) => { const z = 46 + ((((c.at + c.s * c.v * t) % 700) + 700) % 700); M.compose(p.set(c.s * -1 * (4 + c.lane * 4), -0.1, z), q.setFromAxisAngle(U, c.s > 0 ? 0 : PI), one); for (const o of [cars, head, tail]) o.setMatrixAt(i, M); }); for (const o of [cars, head, tail]) o.instanceMatrix.needsUpdate = true; });
    // (street lamps down both curbs, the kerbs, the lane lines)
    const post = [], bulb = [], line = [];
    for (let z = 30; z < 720; z += 26) for (const s of [-1, 1]) post.push(tube([[s * 15, 0, z], [s * 15, 7, z], [s * 12.4, 7.7, z]], 0.09, 8, 7)), bulb.push(softBox(1.1, 0.12, 0.4, 0.05).translate(s * 12.2, 7.6, z));
    for (let z = 44; z < 740; z += 9) for (const x of [-6, 0, 6]) line.push(new THREE.BoxGeometry(x ? 0.14 : 0.3, 0.01, x ? 3.4 : 9).translate(x, -0.09, z));
    add(merge(post), darkSteel(), "lamp posts", { shadow: false }), add(merge(bulb), lamp("#ffe2b0", 7), "street lamps", { shadow: false }), add(merge(line), keep(std({ color: "#d8dcd2", roughness: 0.6 })), "lane lines", { shadow: false });
    add(merge([-1, 1].map((s) => new THREE.BoxGeometry(26, 0.3, 720).translate(s * 28, -0.12, 390))), surface("concrete", { tint: "#4a4e5c" }), "sidewalks", { shadow: false });
  }
  /** The lake of fire. */
  function lava(y) {
    const m = keep(new THREE.ShaderMaterial({ fog: true, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 } }]), name: "Lava", vertexShader: "varying vec3 vG;\n#include <fog_pars_vertex>\nvoid main() { vec4 w = modelMatrix * vec4(position, 1.0); vG = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}", fragmentShader: "varying vec3 vG; uniform float t;\n#include <fog_pars_fragment>\nfloat h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } float f5(vec2 p) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * n(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return r; } float cr(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = vec2(h(i + g), h(i + g + 37.0)), d = g + 0.5 + 0.42 * sin(t * 0.12 + 6.28 * o) - f; float l = dot(d, d); if (l < a) (b = a, a = l); else if (l < b) b = l; } return sqrt(b) - sqrt(a); } void main() { vec2 q = vG.xz * 0.055 + vec2(t * 0.012, t * 0.02), w = vec2(f5(q + 3.0), f5(q + 9.0 + t * 0.02)); float k = cr(q + w * 1.5), heat = smoothstep(0.3, 0.0, k) + 0.7 * smoothstep(0.55, 0.85, f5(q * 0.5 + w)), crust = f5(q * 5.0 + w * 2.0); vec3 c = mix(vec3(0.035, 0.02, 0.018) * (0.6 + crust), vec3(1.3, 0.16, 0.012), smoothstep(0.05, 0.6, heat)); c = mix(c, vec3(4.6, 1.5, 0.22), smoothstep(0.6, 1.25, heat)); gl_FragColor = vec4(c, 1.0);\n#include <fog_fragment>\n}" }));
    add(new THREE.PlaneGeometry(1500, 900, 1, 1).rotateX(-PI / 2).translate(0, y, 460), m, "lava", { shadow: false }), animated.push((t) => (m.uniforms.t.value = t % 3600));
    // (its light on everything that hangs over it)
    const glow = new THREE.PointLight("#ff6a22", 5200, 240, 1.7); glow.position.set(0, y + 8, 62), group.add(glow), animated.push((t) => (glow.intensity = 5200 * (0.86 + 0.1 * Math.sin(t * 2.1) + 0.06 * Math.sin(t * 5.3))));
  }
  /** Smoke standing off the crater. */
  function smoke() {
    const m = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 } }, name: "Smoke", vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec2 vUv; uniform float t; float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float n(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } float f5(vec2 p) { float r = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { r += a * n(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return r; } void main() { vec2 q = vec2((vUv.x - 0.5) * (1.6 - vUv.y), vUv.y * 2.4 - t * 0.035); float w = f5(q * 3.0 + f5(q * 2.0 + t * 0.02) * 1.6), a = smoothstep(0.34, 0.72, w) * smoothstep(0.5, 0.12, abs(vUv.x - 0.5) * (1.55 - 0.9 * vUv.y)) * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.45, vUv.y); gl_FragColor = vec4(mix(vec3(0.5, 0.13, 0.05), vec3(0.12, 0.09, 0.1), smoothstep(0.0, 0.42, vUv.y + 0.25 * w)), a * 0.72); }" }));
    for (const [x, z, w, t] of [[180, 620, 260, 420], [-260, 700, 320, 480]]) { const o = add(new THREE.PlaneGeometry(w, t).translate(0, t / 2, 0).rotateY(PI + Math.atan2(x, z)).translate(x, -10, z), m, "smoke", { shadow: false }); o.renderOrder = 1; }
    animated.push((t) => (m.uniforms.t.value = t % 3600));
  }
  /** The hollow's giants: crystals taller than houses, lit from inside. */
  function giants() {
    const by = [[], [], []], hex = (r, l) => { const p = [[0, -0.6], [r * 0.92, 0], [r, l * 0.45], [r * 0.86, l * 0.84], [0, l]]; return new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 6).toNonIndexed(); };
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    const grow = (x, y, z, dir, r, l) => { const g = hex(r, l); g.computeVertexNormals(), q.setFromUnitVectors(up, d.set(...dir).normalize()), g.applyMatrix4(M.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1))), by[Math.floor(rnd() * 3)].push(strip(g)); };
    for (let k = 0; k < 15; k++) { const a = -1.5 + (3 * (k + 0.5)) / 15 + R(-0.08, 0.08), r = R(26, 36), x = Math.sin(a) * r * 1.1, z = 10 + Math.cos(a) * r, n = 3 + Math.floor(rnd() * 5); for (let i = 0; i < n; i++) grow(x + R(-2.4, 2.4), ground(x, z) - 0.8, z + R(-2.4, 2.4), [R(-0.55, 0.55) - x * 0.012, 1, R(-0.4, 0.4)], R(0.5, 1.7), R(3, 15)); }
    for (let k = 0; k < 34; k++) { const a = R(-1.7, 1.7), y = R(14, H), [x, , z] = hollow(a, y); for (let i = 0; i < 6; i++) grow(x + R(-2, 2), y + R(-2, 2), z + R(-2, 2), [-Math.sin(a) + R(-0.5, 0.5), R(-0.2, 0.9), -Math.cos(a) + R(-0.5, 0.5)], R(0.4, 1.2), R(3, 9)); }
    for (let k = 0; k < 16; k++) { const s = k % 2 ? 1 : -1, y = R(2, H - 4); grow(s * (half + R(0.8, 4)), y, wall.out(s * half, y) - 0.6, [s * R(-0.4, 0.5), R(-0.1, 0.7), 1], R(0.25, 0.75), R(1.6, 4.6)); }
    ["#6a48e8", "#1fc7d6", "#b7a4ff"].forEach((c, k) => {
      if (!by[k].length) return;
      const m = keep(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.08, envMapIntensity: 1.4, flatShading: true, emissive: c, emissiveIntensity: 0.32 }));
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n{ float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0); totalEmissiveRadiance *= 0.5 + 2.4 * rim; }"); };
      add(merge(by[k]), m, "giant crystals", { shadow: tier >= 3 });
    });
    for (const [x, y, z, c, k] of [[-19, 7, 20, "#7a58ff", 900], [20, 9, 22, "#22d2e0", 900], [0, 46, 26, "#a99cff", 1100]]) { const l = new THREE.PointLight(c, k, 70, 1.6); l.position.set(x, y, z), group.add(l); }
  }
  /** Who came before: the lander, its ramp, and Send's flag. */
  function lander() {
    const x = half + 22, z = 26, y = ground(x, z), g = [], P = (q, c) => g.push(paintGeo(q, c)), gold = "#d9a441", pale = "#e8ebe6", grey = "#8a9098";
    P(new THREE.CylinderGeometry(2.5, 2.8, 1.9, 8).translate(x, y + 2.9, z), gold), P(new THREE.CylinderGeometry(1.5, 2.3, 1.7, 8).translate(x, y + 4.7, z), pale), P(new THREE.SphereGeometry(1.45, 24, 14, 0, 6.283, 0, PI / 2).translate(x, y + 5.5, z), pale), P(new THREE.CylinderGeometry(0.75, 1.1, 0.9, 20, 1, true).translate(x, y + 1.6, z), "#2c3036"), P(new THREE.TorusGeometry(2.62, 0.09, 8, 8).rotateX(PI / 2).translate(x, y + 3.85, z), "#1f8f3f");
    for (let k = 0; k < 4; k++) { const a = k * (PI / 2) + 0.785, c = Math.cos(a), s = Math.sin(a); P(tube([[x + c * 2.4, y + 3.4, z + s * 2.4], [x + c * 4.4, y + 0.2, z + s * 4.4]], 0.11, 1, 8), grey), P(tube([[x + c * 2.6, y + 2.1, z + s * 2.6], [x + c * 4.1, y + 0.6, z + s * 4.1]], 0.07, 1, 8), grey), P(new THREE.CylinderGeometry(0.62, 0.7, 0.14, 24).translate(x + c * 4.4, y + 0.12, z + s * 4.4), pale); }
    P(tube([[x + 0.6, y + 6.8, z], [x + 0.6, y + 8.4, z]], 0.035, 1, 6), grey), P(new THREE.SphereGeometry(0.75, 24, 10, 0, 6.283, 0, 0.8).rotateX(2.2).translate(x + 0.6, y + 8.9, z), pale);
    P(tube([[half + 9, y - 0.2, 15], [half + 9, y + 4.6, 15]], 0.045, 1, 8), pale);
    add(merge(g.map(strip)), keep(std({ vertexColors: true, roughness: 0.38, metalness: 0.35, side: THREE.DoubleSide })), "lander");
    const t = keep(banner("SEND IT", "#0e3b1c", "#c6f000")), f = new THREE.PlaneGeometry(2.6, 1.4, 20, 8).translate(1.32, 0, 0), p = f.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.09 * Math.sin(p.getX(i) * 3.4)); // (stiff: no wind here)
    f.computeVertexNormals(), add(f.translate(half + 9, y + 3.85, 15), keep(std({ map: t, side: THREE.DoubleSide, roughness: 0.8 })), "flag");
  }
  if (id === "icefall" && tier >= 3 && night) { const a = createAurora(group, { curtains: 2, bearing: 0 }); animated.push((t) => a.update(t)), kept.push(a); }

  const eye = new THREE.Vector3(1e9, 0, 0);
  for (const f of animated) f(0, 0, null);
  return {
    group,
    get ground() { return ground; },
    ready: Promise.all(ready),
    cheer: (k) => (cheer = Math.max(cheer, k)),
    update(dt, t, cam) {
      cheer = Math.max(0, cheer - dt * 0.25);
      for (const f of animated) f(t, dt, cam);
      if (cam && eye.distanceToSquared(cam.position) > 25) { eye.copy(cam.position); for (const c of culls) c?.cull(eye); }
    },
    dispose() {
      gone = true;
      group.removeFromParent(), group.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
      for (const k of kept) k.dispose?.();
    },
  };
}
