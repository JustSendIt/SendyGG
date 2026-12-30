// What grows on Send Royale Arenas' maps and what stands past their walls (arena3d.js): the layout's own trees and palms,
// tufts and lawns, and each map's country to its haze: a desert town's roofs, wooded hills, a sea with ships on it.
//   const B = yield* beyondSteps({ root, map, ground, plants, low, tier, night })   B.update(dt, t, eye)   B.dispose()
import * as THREE from "three";
import { waterMaterial } from "../../engine/land.js";
import { createBigTrees } from "../../engine/bigtrees.js";
import { grove } from "../../engine/coast.js";
import { createJungle } from "../../engine/jungle.js";
import { createTufts } from "../../engine/tufts.js";
import { createBuildings } from "../../racing/buildings.js";
import { createTrees } from "../trees.js";
import { createWind } from "../wind.js";
import { h1 } from "./poi-dress.js";

export function* beyondSteps({ root, map, ground, plants = {}, low = false, tier = 3, night = 0, light = null }) {
  const group = new THREE.Group(), [W, D] = map.size, cx = W / 2, cz = D / 2, culls = [], beats = [];
  group.name = "arena-beyond", root.add(group);
  let n = 0;
  const rnd = () => h1(n++, 7.7), at = (x, z) => ground.heightAt?.(x, z) ?? 0;
  const wind = createWind({ x0: -200, z0: -200, x1: W + 200, z1: D + 200 }), still = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  still.needsUpdate = true, beats.push((t) => wind.update(Date.now(), t, 1));
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
  // palms, grown to the height the layout gives them
  if (plants.palms?.length) for (const h of new Set(plants.palms.map((p) => p.h))) { const s = h / 5.21; culls.push(grove(group, plants.palms.filter((p) => p.h === h).map((p) => ({ x: cx + p.x, y: p.y, z: cz + p.z })), [s, s], { tier, night: 0, rnd })); }
  yield;
  // leafy trees
  let trees = null;
  if (plants.trees?.length) {
    trees = createTrees({ root: group, flora: { shared }, colliders: { circle() {} } });
    for (const p of plants.trees) { const seq = [((p.h / 7) - 0.8) / 0.5, rnd(), 0.5]; trees.plant(p.sort ?? "tree", p.region ?? "kingdom", [[cx + p.x, cz + p.z, (p.y ?? 0) - 0.05]], () => (seq.length ? seq.shift() : 0.5)); }
    yield* trees.growing();
    light && trees.sun?.(light.light.dir, light.light.key.color, night);
    beats.push((t) => trees.update(t));
  }
  yield;
  // tufts in the open ground
  if (plants.tufts?.length && !low) {
    const [[a, b], count, size, where] = plants.tufts, A = new THREE.Color(a), B = new THREE.Color(b), list = [];
    for (let k = 0; k < count * 6 && list.length < count; k++) { const x = (rnd() - 0.5) * (W + 30), z = (rnd() - 0.5) * (D + 30); if (!where(x, z) || map.solidAt?.(cx + x, 0.3, cz + z, 0.2)) continue; const s = size * (0.6 + 0.8 * rnd()), q = 0.8 + 0.4 * rnd(); list.push({ x: cx + x, y: at(x, z) - 0.03, z: cz + z, s, sy: s * (0.7 + 0.6 * rnd()), ry: rnd() * 6.28, root: A.clone().multiplyScalar(q), tip: B.clone().multiplyScalar(q) }); }
    culls.push(createTufts(group, list, { shared, blades: tier >= 3 ? 15 : 9, far: 60 }));
  }
  yield;
  // the great trees, the woods on the hills beyond (plants.woods: { n, r0, r1, s: [a, b], colors, keep(x, z) })
  if (plants.big?.length) { const B = createBigTrees(group, { tier: low ? 1 : tier, light: light?.light }); for (const [kind, list, o] of plants.big) B.plant(kind, list.map((p) => ({ s: 1, ry: rnd() * 6.28, ...p, x: cx + p.x, y: p.y ?? at(p.x, p.z), z: cz + p.z })), { shadow: true, ...o }); culls.push(B), beats.push((t) => B.update(t)); }
  yield;
  if (plants.woods) {
    const { n: count, r0, r1, s: [s0, s1], colors, keep } = plants.woods, list = [];
    for (let k = 0; k < count * 5 && list.length < count * (low ? 0.4 : 1); k++) { const a = rnd() * 6.283, r = r0 + (r1 - r0) * rnd() ** 1.6, x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(x) < W / 2 + 12 && Math.abs(z) < D / 2 + 12) continue; if (keep && !keep(x, z, r)) continue; list.push({ x: cx + x, y: at(x, z) - 0.4, z: cz + z, s: (s0 + (s1 - s0) * rnd()) * (0.8 + r / r1) }); }
    culls.push(createJungle(group, list, { colors, tier: low ? 1 : tier }));
  }
  yield;
  // the sea past a quay (plants.sea: { z, level }): from that line out to the haze
  if (plants.sea) {
    const m = waterMaterial({ c: ["#3d6f7a", "#0f3243"], level: plants.sea.level, wave: 0.9, foam: 0.5 }), w = new THREE.Mesh(new THREE.PlaneGeometry(6000, 3000).rotateX(-Math.PI / 2), m);
    w.position.set(cx, plants.sea.level, cz + plants.sea.z + 1500), (w.receiveShadow = true), group.add(w), beats.push((t) => (m.userData.U.uT.value = t));
  }
  // the city a tower stands in (plants.city: { y }): its blocks and their streets, parks and river, seen from up there
  if (plants.city) yield* city(plants.city.y);
  function* city(y0) {
    const P = 78, S = 17, N = low ? 6 : 10, B = createBuildings(night, rnd), R = (a, b) => a + (b - a) * rnd(), T = ["#b9cbd8", "#dfe6e6", "#d8c9ae", "#9fb7c8", "#a9bfce", "#d3dde0", "#c9bda6", "#c08d72"], pads = [], greens = [], lines = [], cars = [], woods = [];
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++, yield) {
      const x = i * P, z = j * P * 0.86, w = P - S, d = P * 0.86 - S, far = Math.hypot(i, j);
      if (far > N + 0.5) continue;
      if (j === 3) continue; // (the river runs here)
      const park = far > 0 && h1(i * 13 + j, 21) < 0.1;
      (park ? greens : pads).push([x, z, w + 6, d + 6]);
      if (park) { for (let k = 0; k < 16; k++) woods.push({ x: cx + x + R(-0.46, 0.46) * w, y: y0 + 0.2, z: cz + z + R(-0.46, 0.46) * d, s: R(8, 13) }); continue; }
      if (!far) { B.block({ x: cx, y: y0, z: cz, w: d < 1 ? 1 : map.size[1] + 0.6, d: W + 0.6, h: -y0 - 0.5, yaw: 0 }, "glass", "#b9cbd8", "#2a2f36"); continue; }
      const cols = h1(i, j + 50) < 0.45 ? 1 : 2, rows = h1(i + 9, j + 50) < 0.5 ? 1 : 2;
      for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) {
        const bw = w / cols - 3, bd = d / rows - 3, tall = Math.max(0.35, 1.25 - far * 0.09), h = R(22, 58) * tall + (rnd() < 0.42 ? R(30, 105) * tall : 0), style = rnd() < 0.72 ? "glass" : rnd() < 0.7 ? "stone" : "canal";
        const o = { x: cx + x + (a - (cols - 1) / 2) * (w / cols), y: y0, z: cz + z + (b - (rows - 1) / 2) * (d / rows), w: bw * R(0.82, 1), d: bd * R(0.82, 1), h, yaw: Math.PI / 2, sd: 1 };
        far < 3.4 && !low ? B.house(o, style, T[Math.floor(rnd() * T.length)], { near: false }) : B.block(o, style, T[Math.floor(rnd() * T.length)]);
      }
    }
    const reach = (N + 0.6) * P;
    for (let i = -N; i <= N; i++) for (const q of [-0.14, 0.14]) lines.push([(i + 0.5) * P + q, 0, 0.16, reach * 2]), j0(i, q);
    function j0(i, q) { lines.push([0, (i + 0.5) * P * 0.86 + q, reach * 2, 0.16]); }
    const TONE = ["#e9e6dc", "#2b2f33", "#8f9aa0", "#b23a2c", "#2b5f9e", "#d9a227", "#c9ccc8", "#137a35"];
    for (let k = 0; k < (low ? 260 : 1500); k++) { const i = Math.floor(R(-6, 6)), ax = rnd() < 0.5, lane = (rnd() < 0.5 ? -1 : 1) * (rnd() < 0.6 ? 2.4 : 5.8), u = R(-6.4, 6.4) * P; cars.push(ax ? [u, (i + 0.5) * P * 0.86 + lane, 0] : [(i + 0.5) * P + lane, u, Math.PI / 2]); }
    const flat = (list, color, h, o = {}) => { if (!list.length) return; const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o }), I = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m, list.length), M = new THREE.Matrix4(); list.forEach(([x, z, w, d], i) => I.setMatrixAt(i, M.makeScale(w, h, d).setPosition(cx + x, y0 + h / 2, cz + z))); I.computeBoundingSphere(), group.add(I); return I; };
    const road = new THREE.Mesh(new THREE.CircleGeometry(reach * 3.4, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#3f4246", roughness: 0.95 }));
    road.position.set(cx, y0, cz), group.add(road), flat(pads, "#a9a69e", 0.3), flat(greens, "#5c7a3c", 0.32), flat(lines, "#e3e0d4", 0.05);
    { // the cars: a body and its glass, one shape
      const body = new THREE.BoxGeometry(4.4, 0.75, 1.8).translate(0, 0.65, 0).toNonIndexed(), top = new THREE.BoxGeometry(2.2, 0.55, 1.6).translate(-0.2, 1.28, 0).toNonIndexed(), g = new THREE.BufferGeometry(), a = body.attributes, b = top.attributes, col = new Float32Array((a.position.count + b.position.count) * 3).fill(1);
      col.fill(0.12, a.position.count * 3);
      for (const k of ["position", "normal"]) { const v = new Float32Array(a[k].array.length + b[k].array.length); v.set(a[k].array), v.set(b[k].array, a[k].array.length), g.setAttribute(k, new THREE.BufferAttribute(v, 3)); }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const I = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2 }), cars.length), M = new THREE.Matrix4(), c = new THREE.Color();
      cars.forEach(([x, z, ry], i) => { I.setMatrixAt(i, M.makeRotationY(ry).setPosition(cx + x, y0, cz + z)), I.setColorAt(i, c.set(TONE[i % TONE.length])); });
      I.computeBoundingSphere(), group.add(I);
    }
    const wm = waterMaterial({ c: ["#4d7f86", "#1c4552"], level: y0 + 0.4, wave: 0.8, foam: 0.2 }), river = new THREE.Mesh(new THREE.PlaneGeometry(reach * 6, P * 0.86 - S + 8).rotateX(-Math.PI / 2), wm);
    river.position.set(cx, y0 + 0.42, cz + 3 * P * 0.86), group.add(river), beats.push((t) => (wm.userData.U.uT.value = t));
    yield* B.finishing((g, m) => { const o = new THREE.Mesh(g, m); group.add(o); return o; }, { shadow: false });
    yield;
    woods.length && culls.push(createJungle(group, woods, { colors: ["#4f7a35", "#6b8f3f", "#3f6a30"], tier: low ? 1 : tier }));
  }
  let look = 0;
  return {
    update(dt, t, eye) {
      for (const f of beats) f(t, dt);
      if (eye && (look -= dt) <= 0) { look = 0.25; for (const c of culls) c.cull?.(eye); trees?.cull(eye, 400); }
    },
    dispose() { still.dispose(), wind.dispose?.(); },
  };
}
