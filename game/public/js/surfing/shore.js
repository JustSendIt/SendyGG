// The ten shores of Send Surfing, in the shared look (UNIVERSE.md §4): the land behind each beach (looks.js says how it
// lies and what it's made of; engine/land.js draws it), what grows on it, the stone and ice that stand in its sea, and
// what's been built there (stands.js). Placed by the spot's own seed, so every player sees the same place.
//
//   const s = createShore({ E, light, spot, L, z0 (the waterline), span (how far along the shore the waves run) });
//   s.group, s.heightAt(x, z), s.cull(eye), s.update(dt, t, camera), s.ready, s.dispose()
import * as THREE from "three";
import { landMaterial } from "../engine/land.js";
import { createBigTrees } from "../engine/bigtrees.js";
import { grove, afloat, sailboat, lighthouse, strip } from "../engine/coast.js";
import { createJungle } from "../engine/jungle.js";
import { createTrees } from "../meta/trees.js";
import { createForest } from "../meta/ski/forest.js";
import { createWind } from "../meta/wind.js";
import { plantNature, fbm as fbm3 } from "../meta/nature.js";
import { byForm, instanced, paintGeo, std } from "../racing/build.js";
import { landOf } from "./looks.js";
import { archway, heap, stack } from "./crag.js";
import { buildStands } from "./stands.js";
import { lehmer as rngOf, seedOf, smooth } from "../helpers.js";

export function createShore({ E, light, spot, L, z0 = 400, span = 340 }) {
  const { renderer, tier } = E, look = spot.look, dir = spot.dir, kind = look.shore, night = L.night ?? 0, group = new THREE.Group(), rnd = rngOf(seedOf(spot.id) % 2147483646 || 7), R = (a, b) => a + (b - a) * rnd();
  group.name = `surfing-shore-${kind}`;
  const half = span / 2, mid = dir * half, T = landOf(kind, { rnd, mid, dir, half }), heightAt = (x, z) => T.h(x, z - z0), animated = [], culls = [], kept = [], ready = [];
  const keep = (o) => (kept.push(o), o), T1 = tier >= 3 ? 1 : tier === 2 ? 0.6 : 0.25, many = (n) => Math.round(n * T1);
  const slope = (x, z) => Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
  // (under the jungle the ground is its own deep green where fewer crowns are drawn: no bare hill between them)
  const { under, ...paint } = L.land;
  const land = landMaterial(under && tier < 3 ? { ...paint, b: [paint.b[0], paint.b[1], under[0]], rock: [under[1], under[0]], bare: 0.1 } : paint, { low: tier === 1 });
  const add = (g, m, name, { shadow = true } = {}) => { const o = new THREE.Mesh(g, m); (o.castShadow = shadow), (o.receiveShadow = true), (o.name = name), (o.matrixAutoUpdate = false); return group.add(o), o; };

  // --- the land: fine along the beach, wider behind; where it's steep the rock is broken up, so a cliff isn't a curtain ------
  {
    const q = tier >= 3 ? 1 : tier === 2 ? 1.5 : 2.6, crag = { cliffs: 9, glacier: 6, pines: 5, volcano: 4, peaks: 9, palms: 4 }[kind] ?? 0, cut = { cliffs: [6, 58, 1.5], pines: [14, 60, 2], glacier: [2, 34, 1.4], city: [58, 68, 1.2], skyline: [10, 14, 0.7] }[kind];
    const right = [0], ds = [];
    for (let x = 0; x < 3000; ) right.push((x += (x < half + 170 ? 4.6 : Math.min(46, 4.6 + (x - half - 170) * 0.04)) * q));
    for (let d = -54; d < 1900; ) ds.push(d), (d += cut && d >= cut[0] && d < cut[1] ? cut[2] * q : (d < 70 ? 3.2 : d < 330 ? 7.5 : Math.min(44, 7.5 + (d - 330) * 0.05)) * q);
    const xs = [...right.slice(1).reverse().map((x) => -x), ...right], W = xs.length, P = new Float32Array(W * ds.length * 3), I = [];
    ds.forEach((d, j) => xs.forEach((x, i) => { const X = mid + x, zz = d - T.bend(X); P.set([X, T.h(X, zz), z0 + zz], (j * W + i) * 3); }));
    for (let j = 0; j < ds.length - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i, b = a + W; I.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(), N = P.length / 3;
    g.setAttribute("position", new THREE.BufferAttribute(P, 3)), g.setIndex(I), g.computeVertexNormals();
    if (crag && tier > 1) {
      const n = g.attributes.normal;
      for (let k = 0; k < N; k++) {
        const st = smooth(0.16, 0.5, 1 - n.getY(k));
        if (st < 0.01) continue;
        const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], far = kind === "peaks" || kind === "volcano" ? 1 + smooth(200, 700, z - z0) * 2.4 : 1, o = st * crag * far * (fbm3(x * 0.045 / far, y * 0.05 / far, z * 0.045 / far, 11, 4) * 1.5 + 0.25);
        (P[k * 3] += n.getX(k) * o), (P[k * 3 + 1] += n.getY(k) * o * 0.5), (P[k * 3 + 2] += n.getZ(k) * o);
      }
      g.computeVertexNormals();
    }
    g.setAttribute("aRd", new THREE.BufferAttribute(new Float32Array(N).fill(["dunes", "city", "skyline"].includes(kind) ? 999 : 99), 1));
    add(g, land, "land", { shadow: false });
  }

  // --- what grows -----------------------------------------------------------------------------------------------------------
  /** n places on the land, d0 … d1 m in from the water, within w m of the waves' middle; fit(x, z, y) may refuse one. */
  const places = (n, d0, d1, { w = half + 420, fit = () => true, bias = 1.3, apart = 0, tries = 8 } = {}) => {
    const out = [];
    for (let k = 0; k < n * tries && out.length < n; k++) {
      const x = mid + R(-w, w), z = z0 + d0 + (d1 - d0) * rnd() ** bias - T.bend(x), y = heightAt(x, z);
      if (y < 0.6 || !fit(x, z, y) || (apart && out.some((o) => Math.hypot(o.x - x, o.z - z) < apart))) continue;
      out.push({ x, y, z, d: z - z0 });
    }
    return out;
  };
  const big = tier ? createBigTrees(group, { tier, light }) : null;
  culls.push(big), animated.push((t) => big.update(t));
  const stand = (sort, list, [a, b], o = {}) => list.length && big.plant(sort, list.map((p) => ({ x: p.x, y: p.y - 0.4, z: p.z, s: R(a, b), ry: rnd() * 6.28 })), { far: 1700, near: tier >= 3 ? 60 : 0, cell: 130, shadow: false, ...o });
  const palms = (list, sc) => culls.push(grove(group, list, sc, { tier, night, rnd }));
  /** Woods over the hills, crown against crown: step m between them, thinning by how(x, z, d) 0 … 1. */
  function jungle(d0, d1, reach, step, size, colors, how) {
    const list = [], st = step * (tier >= 3 ? 1 : tier === 2 ? 1.25 : 2);
    for (let x = mid - reach; x < mid + reach; x += st) for (let d = d0; d < d1; d += st) {
      const px = x + (rnd() - 0.5) * st * 1.1, pd = d + (rnd() - 0.5) * st * 1.1, z = z0 + pd - T.bend(px), y = heightAt(px, z);
      if (y > 1.6 && rnd() < how(px, z, pd, y)) list.push({ x: px, y: y - 0.8, z, s: R(...size) * (st / step) ** 0.95 });
    }
    culls.push(createJungle(group, list, { colors, tier }));
  }
  /** Firs: whole ones near, drawn cones far off; snow 0 … 1 on them. */
  function firs(list, size, snow = 0) {
    const still = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
    still.needsUpdate = true;
    const wind = createWind({ x0: mid - 900, z0: z0 - 100, x1: mid + 900, z1: z0 + 900 }), shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
    const trees = createTrees({ root: group, flora: { shared }, colliders: { circle() {} } });
    const f = createForest({ group, list: list.map((p) => ({ x: p.x, y: p.y - 0.4, z: p.z, s: R(...size), k: rnd(), area: snow ? "high" : "low" })), trees, fir: true, snow, summer: new Set(snow ? [] : ["low"]) });
    animated.push((t, dt, cam) => { wind.update(Date.now(), t, 1), trees.update(t); if (cam) f.camera(cam), f.update(cam, tier); });
  }
  const rocks = (list, region, [a, b], sink = 0.25) => {
    if (!list.length) return;
    const im = plantNature("rock", region, list.map((p) => { const s = a + (b - a) * rnd() ** 2; return { x: p.x, y: p.y - sink * s, z: p.z, s, ry: rnd() * 6.28 }; }), { detail: tier >= 3 ? 5 : 3 });
    culls.push(byForm(group, im, { cell: 200, near: tier >= 3 ? 70 : 0, far: 1500 }));
  };
  // (beside the break, never in it: past either end of where the waves run, za … zb out from the beach)
  const beside = (n, near, far, za, zb) => Array.from({ length: n }, (_, k) => ({ x: k % 2 ? mid + (half + R(near, far)) : mid - (half + R(near, far)), z: z0 - R(za, zb) }));
  const stones = (list, mat, name = "stacks") => list.length && add(heap(list), mat, name);
  const near = tier >= 2 ? { around: 64, up: 46 } : { around: 30, up: 22 };

  if (kind === "palms") {
    palms([...places(many(150), 34, 74, { fit: (x, z, y) => y > 1.7 }), ...places(many(130), 70, 220, { w: half + 500 })], [1.25, 2.1]);
    jungle(64, 700, 1250, 9.5, [4.2, 7.6], ["#2f6426", "#4d8330", "#7a9a3c"], (x, z, d) => 0.97 * smooth(58, 108, d + 40 * (T.fbm(x * 0.012, z * 0.012) - 0.5)) * smooth(1.25, 0.7, slope(x, z)) * smooth(0.26, 0.4, T.fbm(x * 0.0065 + 9, z * 0.0065)));
    stand("canopy", places(many(46), 60, 130, { w: 700, fit: (x, z) => slope(x, z) < 0.6 }), [0.8, 1.3]), stand("banana", places(many(90), 48, 90, {}), [1, 1.7]), stand("kapok", places(many(22), 90, 420, { w: 900 }), [0.8, 1.2]);
    rocks([...places(many(70), 4, 60, { w: half + 600, fit: (x) => Math.abs(x - mid) > half + 90 }), ...beside(many(26), 120, 420, -6, 30).map((p) => ({ ...p, y: Math.max(-1.2, heightAt(p.x, p.z)) }))], "valley", [0.8, 3.6]);
    stones(beside(6, 210, 420, 30, 210).map((p, k) => stack(p.x, p.z, R(9, 22), R(7, 24), { rnd, top: 0.75, ...near, notch: 0.2, lean: [R(-2, 2), 0] })), land);
    lighthouse(group, headland(0.93));
  }
  if (kind === "peaks") {
    palms([...places(many(160), 28, 64, { fit: (x, z, y) => y > 1.7 }), ...places(many(70), 60, 160, {})], [1.3, 2.2]);
    jungle(44, 760, 1350, 9.5, [4.4, 8], ["#235c22", "#3c7f2c", "#6b9a36"], (x, z, d, y) => 0.98 * smooth(40, 70, d + 26 * (T.fbm(x * 0.014, z * 0.014) - 0.5)) * smooth(1.9, 1.15, slope(x, z)) * smooth(430, 300, y));
    stand("canopy", places(many(60), 46, 110, { w: 700, fit: (x, z) => slope(x, z) < 0.8 }), [0.9, 1.4]), stand("kapok", places(many(40), 70, 480, { w: 1100, fit: (x, z) => slope(x, z) < 0.8 }), [0.8, 1.4]), stand("banana", places(many(120), 36, 80, {}), [1, 1.8]);
    rocks(places(many(70), 2, 40, { w: half + 700, fit: (x) => Math.abs(x - mid) > half + 80 }), "kingdom", [0.8, 3.4]);
    // (karst: tall green-headed towers standing out of the lagoon)
    stones([...beside(9, 190, 620, 40, 420).map((p, k) => stack(p.x, p.z, R(16, 38), R(42, 128), { rnd, top: 0.55, notch: 0.26, ...near })), ...beside(8, 120, 420, 0, 260).map((p) => stack(p.x, p.z, R(5, 12), R(6, 22), { rnd, top: 0.7, notch: 0.3, ...near }))], land);
  }
  if (kind === "city") palms(Array.from({ length: many(64) }, (_, k, n = many(64)) => ({ x: mid - half - 330 + (k * (span + 660)) / n + R(-2, 2), z: z0 + 59.5 - T.bend(mid - half - 330 + (k * (span + 660)) / n), y: 0 })).map((p) => ({ ...p, y: heightAt(p.x, p.z) })), [1.7, 2.5]);
  if (kind === "dunes") {
    palms(places(many(34), 26, 60, { w: 70, fit: (x, z, y) => y > 1.4 }).map((p) => ({ ...p, x: p.x + dir * (half + 160) })).map((p) => ({ ...p, y: heightAt(p.x, p.z) })), [1.2, 2]);
    rocks(places(many(26), 2, 60, { w: half + 500 }), "frontier", [0.6, 3]);
    stones(beside(5, 170, 420, 10, 190).map((p) => stack(p.x, p.z, R(8, 20), R(8, 30), { rnd, top: 0.8, notch: 0.24, ...near })), keep(landMaterial({ ...L.land, steep: [0.2, 0.4] }, { low: tier === 1 })));
  }
  if (kind === "pines") {
    firs([...places(Math.max(260, many(2600)), 40, 620, { w: 1150, bias: 1.15, fit: (x, z, y) => y > 9 && slope(x, z) < 1.3 })], [1.5, 3.1]);
    rocks([...places(many(120), 0, 36, { w: half + 500 }), ...beside(many(40), 60, 360, -6, 40).map((p) => ({ ...p, y: Math.max(-1.4, heightAt(p.x, p.z)) }))], "keep", [0.7, 4.2]);
    const S = beside(17, 120, 430, 0, 330).map((p) => ({ ...p, r: R(9, 24), h: R(18, 66) }));
    stones(S.map((p) => stack(p.x, p.z, p.r, p.h, { rnd, top: 0.5, notch: 0.2, ...near, lean: [R(-5, 5), R(-3, 3)] })), land);
    firs(S.flatMap((p) => Array.from({ length: 9 }, () => { const a = rnd() * 6.28, r = p.r * 0.42 * Math.sqrt(rnd()); return { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r * 0.7, y: p.h - 1.2 - r * 0.16 }; })), [0.7, 1.7]);
  }
  if (kind === "volcano") {
    rocks([...places(many(170), 0, 90, { w: half + 560 }), ...beside(many(60), 60, 380, -4, 60).map((p) => ({ ...p, y: Math.max(-1.4, heightAt(p.x, p.z)) }))], "basalt", [0.8, 4.6]);
    stones(beside(13, 130, 430, 0, 300).map((p) => stack(p.x, p.z, R(8, 22), R(10, 46), { rnd, top: 0.45, cuts: 13, notch: 0.18, ...near, lean: [R(-4, 4), 0] })), land);
    palms(places(many(46), 24, 70, { fit: (x, z, y) => y > 3 && Math.abs(x - mid) > half * 0.4 }), [1.1, 1.8]);
  }
  if (kind === "glacier") {
    const ice = keep(landMaterial({ ...L.land, steep: [0.14, 0.34], shore: -1e5, beds: 0.55, bedsM: 3.4, rock: ["#c4ecfb", "#3f9ac6"] }, { low: tier === 1 }));
    (ice.roughness = 0.42), (ice.envMapIntensity = 1.15);
    stones([...beside(16, 130, 560, 0, 420).map((p) => stack(p.x, p.z, R(10, 34), R(9, 44), { rnd, cuts: 15, rough: 0.55, top: rnd() < 0.5 ? 0.95 : 0.25, notch: 0.22, ...near, lean: [R(-5, 5), R(-3, 3)] })), ...Array.from({ length: 9 }, () => stack(mid + R(-700, 700), -R(330, 900), R(18, 54), R(14, 62), { rnd, cuts: 15, rough: 0.55, top: rnd() < 0.5 ? 0.95 : 0.2, notch: 0.2, ...near }))], ice, "bergs");
    stones(beside(many(70) + 20, 60, 330, -4, 330).map((p) => stack(p.x, p.z, R(1.4, 6.5), R(0.45, 1.1), { rnd, cuts: 7, rough: 0.35, top: 1, notch: 0, low: -1.2, around: 22, up: 12, squash: R(0.6, 1) })), ice, "floes");
  }
  if (kind === "cliffs") {
    stand("umbrella", places(many(80), 60, 420, { w: 1000, fit: (x, z) => slope(x, z) < 0.35 }), [0.9, 1.7]), stand("cypress", places(many(46), 60, 300, { w: 800, fit: (x, z) => slope(x, z) < 0.35 }), [0.9, 1.6]);
    rocks([...places(many(90), 0, 24, { w: half + 640 }), ...beside(many(40), 90, 420, -4, 50).map((p) => ({ ...p, y: Math.max(-1.6, heightAt(p.x, p.z)) }))], "chalk", [0.9, 4.8]);
    const ax = mid + dir * (half + 190);
    stones([archway([ax - 52, z0 - 170], [ax + 50, z0 - 138], 74, 13), ...beside(10, 150, 480, 0, 320).filter((p) => Math.hypot(p.x - ax, p.z - z0 + 150) > 90).map((p) => stack(p.x, p.z, R(9, 24), R(34, 104), { rnd, top: 0.6, notch: 0.22, ...near, lean: [R(-6, 6), R(-4, 4)] }))], land);
    lighthouse(group, headland(0.9));
  }
  if (kind === "moon") {
    rocks([...places(many(260), 3, 300, { w: 900 }), ...beside(many(30), 60, 340, -4, 60).map((p) => ({ ...p, y: Math.max(-1.2, heightAt(p.x, p.z)) }))], "regolith", [0.5, 5]);
    stones(beside(8, 150, 480, 0, 300).map((p) => stack(p.x, p.z, R(8, 26), R(10, 40), { rnd, top: 0.4, notch: 0.1, ...near })), land);
    group.add(earth());
  }
  /** Where a headland stands highest over the sea, u 0 … 1 along it: somewhere for a light. */
  function headland(u) {
    const x = mid + dir * (half + 420 + 900 * (u - 0.5)), from = z0 - T.bend(x);
    for (let d = 20; d < 200; d += 4) if (heightAt(x, from + d) > 7) return { x, z: from + d + 8, y: heightAt(x, from + d + 8) };
    return { x, z: from + 60, y: heightAt(x, from + 60) };
  }
  /** The Earth, hung over the sea: its oceans, its lands, its weather, and the thin blue of its air. */
  function earth() {
    const m = keep(new THREE.ShaderMaterial({
      uniforms: { uSun: { value: light.dir.clone() }, t: { value: 0 } }, transparent: true, fog: false, name: "Earth",
      vertexShader: "varying vec3 vN, vP, vW; void main() { vN = normalize(mat3(modelMatrix) * normal); vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform vec3 uSun; uniform float t; varying vec3 vN, vP, vW;
        float h(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
        float f5(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }
        void main() {
          float a = t * 0.004; vec3 N = normalize(vN), p = normalize(vP), V = normalize(cameraPosition - vW); p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
          float l = f5(p * 2.3 + 11.0), land = smoothstep(0.5, 0.53, l), lat = abs(p.y), cl = f5(p * vec3(3.4, 5.6, 3.4) + f5(p * 4.0 + a * 3.0) * 1.7 + vec3(a, 0.0, 0.0));
          vec3 g = mix(vec3(0.1, 0.24, 0.06), vec3(0.5, 0.38, 0.2), smoothstep(0.52, 0.66, l + 0.18 * (0.35 - abs(lat - 0.35)))), c = mix(mix(vec3(0.012, 0.055, 0.17), vec3(0.03, 0.2, 0.3), smoothstep(0.42, 0.5, l)), g, land);
          c = mix(c, vec3(0.9), smoothstep(0.78, 0.86, lat + 0.1 * (l - 0.5))); c = mix(c, vec3(0.96), smoothstep(0.5, 0.68, cl) * 0.92);
          float d = dot(N, uSun), day = smoothstep(-0.12, 0.35, d), rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          c = c * (0.012 + 2.1 * max(d, 0.0) * day) + vec3(0.7, 0.8, 1.0) * pow(max(dot(N, normalize(V + uSun)), 0.0), 60.0) * (1.0 - land) * 0.5;
          c += vec3(0.16, 0.42, 1.0) * rim * (0.05 + 1.5 * day); gl_FragColor = vec4(c, smoothstep(0.0, 0.05, dot(N, V)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })), o = new THREE.Mesh(new THREE.SphereGeometry(230, 96, 64), m);
    o.position.set(mid + dir * 900, 640, -1650), (o.rotation.z = 0.41), (o.name = "earth"), (o.renderOrder = -2);
    animated.push((t) => (m.uniforms.t.value = t));
    return o;
  }

  // --- what's been built, and who's there -----------------------------------------------------------------------------------
  const stands = buildStands({ E, light, kind, night, group, keep, rnd, R, many, T, z0, mid, half, dir, heightAt, animated, ready, add });

  // --- out at sea -----------------------------------------------------------------------------------------------------------
  if (!["moon", "skyline", "glacier"].includes(kind)) {
    const f = afloat(group, sailboat(), Array.from({ length: many(12) + 3 }, () => ({ x: mid + R(-1100, 1100), y: 0, z: -R(240, 1100), ry: rnd() * 6.28, s: R(1.1, 1.8) })));
    (f.mesh.frustumCulled = false), animated.push((t) => f.update(t));
  }
  // the marks at the line-up's ends: fat, blown up, Send's own colors, riding the swell
  {
    const mark = [paintGeo(new THREE.CapsuleGeometry(0.62, 1.5, 10, 26).translate(0, 0.9, 0), (x, y) => (Math.abs(y - 0.95) < 0.36 ? "#0e3b1c" : "#c6f000")), paintGeo(new THREE.TorusGeometry(0.66, 0.1, 10, 30).rotateX(Math.PI / 2).translate(0, 0.12, 0), "#f6f8f4"), paintGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8).translate(0, 2.4, 0), "#1d2126")].map(strip);
    const f = afloat(group, heap(mark), [[-26, -30], [-26, 60], [span + 40, -30], [span + 40, 60]].map(([x, z]) => ({ x: dir * x, y: -0.12, z, ry: 0, s: 1.15 })));
    (f.mesh.frustumCulled = false), (f.mesh.name = "marks"), animated.push((t) => f.update(t * 1.5));
  }
  if (tier > 1 && !["moon", "skyline"].includes(kind)) gulls();
  /** Gulls on the wind: a body, two wings that bend at the wrist, each on its own round. */
  function gulls() {
    const g = [], w = (s) => {
      const q = new THREE.PlaneGeometry(1, 1, 10, 3), P = q.attributes.position;
      for (let i = 0; i < P.count; i++) { const u = P.getX(i) + 0.5, v = P.getY(i), ch = 0.2 * (1 - 0.8 * u ** 1.6) * (1 + 0.25 * Math.sin(u * 3)); P.setXYZ(i, s * (0.05 + u * 0.66), 0.03 * (1 - 4 * v * v) * (1 - u), v * ch * -2 * 0.5 + 0.02 - 0.24 * Math.max(0, u - 0.45) + 0.1 * Math.min(u, 0.45)); }
      if (s < 0) q.index.array.reverse();
      return q.computeVertexNormals(), paintGeo(q, (x) => (Math.abs(x) > 0.6 ? "#2c2f33" : "#c9ced3"));
    };
    const body = new THREE.SphereGeometry(1, 16, 12).scale(0.065, 0.06, 0.24), tail = paintGeo(new THREE.ConeGeometry(0.07, 0.2, 8, 1).rotateX(Math.PI / 2).scale(1, 0.25, 1).translate(0, 0.01, -0.28), "#f6f6f3"), bill = paintGeo(new THREE.ConeGeometry(0.018, 0.09, 8).rotateX(Math.PI / 2).translate(0, 0, 0.27), "#e2a52e");
    g.push(paintGeo(body, "#fbfbf8"), tail, bill, w(1), w(-1));
    const n = many(18) + 4, list = Array.from({ length: n }, () => ({ x: 0, y: 0, z: 0 })), m = std({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), T_ = { value: 0 };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uT = T_;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT;").replace("#include <begin_vertex>", `#include <begin_vertex>
        float ph = float(gl_InstanceID) * 1.7, go = smoothstep(-0.1, 0.5, sin(uT * 0.37 + ph)), a = abs(position.x); transformed.y += a * (0.16 + go * 0.75 * sin(uT * 7.5 + ph - a * 1.6)) + max(a - 0.33, 0.0) * (go * 0.5 * sin(uT * 7.5 + ph - 1.3) - 0.22);`);
    };
    m.customProgramCacheKey = () => "surfGull1";
    const o = instanced(heap(g.map(strip)), m, list), M = new THREE.Matrix4(), e = new THREE.Euler(0, 0, 0, "YXZ"), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1.5, 1.5, 1.5), at = Array.from({ length: n }, () => [mid + R(-half - 120, half + 120), R(7, 26), R(-90, z0 * 0.8), R(14, 46), R(0.12, 0.24) * (rnd() < 0.5 ? -1 : 1), R(0, 6.28)]);
    (o.frustumCulled = false), (o.name = "gulls"), group.add(o);
    animated.push((t) => {
      T_.value = t % 1000;
      at.forEach(([x, y, z, r, v, a0], i) => { const a = a0 + t * v; o.setMatrixAt(i, M.compose(p.set(x + Math.cos(a) * r * 1.7, y + 2.5 * Math.sin(t * 0.21 + a0), z + Math.sin(a) * r), q.setFromEuler(e.set(0, Math.atan2(-Math.sin(a) * 1.7 * v, Math.cos(a) * v), v > 0 ? 0.35 : -0.35)), s)); });
      o.instanceMatrix.needsUpdate = true;
    });
  }

  const eye = new THREE.Vector3(1e9, 0, 0);
  const cull = (e) => { for (const c of culls) c?.cull(e); };
  for (const f of animated) f(0, 0, null);
  return {
    group, heightAt, cull,
    ready: Promise.all(ready),
    update(dt, t, cam) {
      for (const f of animated) f(t, dt, cam);
      if (cam && eye.distanceToSquared(cam.position) > 25) cull(eye.copy(cam.position));
    },
    dispose() {
      stands?.dispose?.();
      group.removeFromParent();
      group.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose?.(); if (o.isInstancedMesh) o.dispose(); });
      for (const k of kept) k.dispose?.();
    },
  };
}
