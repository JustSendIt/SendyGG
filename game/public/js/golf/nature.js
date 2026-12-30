// Send Golf's nature, the Universe's own (UNIVERSE.md §4 "Plants and the wind"): the course's trees are the islands'
// species (meta/trees.js: oak, birch, pine, maple, apple, cherry; bark and leaf cards, two levels of detail, swaying in
// the same breeze and gusts), shrubs and azaleas round the tees and greens, grass blades in the rough round your ball
// (meta/grass.js's clumps, bent by meta/wind.js's wind), and hills on the horizon. The physics' trees (course.js) and the drawn ones stand at the same spots, sized alike.
//
//   const nature = await createNature({ scene, C });   nature.update(dt, t, camera, ball)   nature.grassAt(ball) after a shot
import * as THREE from "three";
import { createTrees, SPECIES, speciesFor } from "../meta/trees.js";
import { createWind } from "../meta/wind.js";
import { tuft, tuftMaterial } from "../engine/tufts.js";
import { BOUNDS } from "./course.js";
import { lightChip } from "../vr/see.js";
import { breath } from "../engine/breath.js";

export async function createNature({ scene, C }) {
  const wind = createWind({ x0: BOUNDS.x0, z0: BOUNDS.z0, x1: BOUNDS.x1, z1: BOUNDS.z1 });
  const still = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  still.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };

  // --- the trees: each course tree as one of the islands' species, scaled to the size the physics gives it ------------
  const trees = createTrees({ root: scene, flora: { shared }, colliders: { circle() {} } });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const t of C.trees) {
    const kind = t.pine ? "pine" : "tree", region = rnd() < 0.5 ? "kingdom" : "valley", sp = speciesFor(kind, region, t.x, t.z);
    const want = (t.h + t.cr * 1.4) / (SPECIES[sp]?.H ?? 6), sc = Math.max(0.8, Math.min(1.3, want)), sy = Math.max(0.9, Math.min(1.15, want / sc));
    const seq = [(sc - 0.8) / 0.5, rnd(), (sy - 0.9) / 0.25];
    trees.plant(kind, region, [[t.x, t.z, C.heightAt(t.x, t.z) - 0.1]], () => (seq.length ? seq.shift() : 0.5));
  }
  // shrubs and azaleas round the tees and behind the greens
  for (const h of C.holes) {
    const pts = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + rnd(), r = 9 + rnd() * 4;
      pts.push([h.tee.x + Math.cos(a) * r, h.tee.z + Math.sin(a) * r]);
    }
    for (let k = 0; k < 5; k++) {
      const d = Math.max(...h.spec.gs) + 7 + rnd() * 5, a = (rnd() - 0.5) * 1.6;
      pts.push([h.green.x + (h.gu[0] * Math.cos(a) + h.gv[0] * Math.sin(a)) * d, h.green.z + (h.gu[1] * Math.cos(a) + h.gv[1] * Math.sin(a)) * d]);
    }
    const ok = pts.filter(([x, z]) => ["rough", "deep", "first"].includes(C.lieAt(x, z))).map(([x, z]) => [x, z, C.heightAt(x, z)]);
    trees.plant("bush", rnd() < 0.5 ? "kingdom" : "valley", ok, rnd);
  }
  await trees.grow();

  // --- grass: the islands' blades in the rough round the ball, every blade bending in the wind -----------------------
  const coarse = lightChip(), blades = tuft(coarse ? 9 : 15);
  const grassMat = tuftMaterial(shared);
  const CAP = coarse ? 7000 : 17000, aRoot = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3), aTip = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
  blades.setAttribute("aRoot", aRoot);
  blades.setAttribute("aTip", aTip);
  const grass = new THREE.InstancedMesh(blades, grassMat, CAP);
  grass.count = 0;
  grass.frustumCulled = false;
  grass.receiveShadow = true;
  scene.add(grass);
  const LOOK = { first: [0.34, "#407a2a", "#7db54e"], rough: [0.62, "#3b7428", "#92bf55"], deep: [1.05, "#486f2c", "#c2ba68"], bunker: null }; // (the ground's own greens: turf.js)
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), cr = new THREE.Color(), ct = new THREE.Color();
  /** Grows the grass round (x, z): clumps where the lie is a cut of rough, taller the deeper it is. */
  function grassAt(x, z, r = 34) {
    let n = 0, s = Math.floor(x * 7 + z * 13) >>> 0;
    const rr = () => ((s = (s * 16807 + 11) % 2147483647) / 2147483647);
    for (let k = 0; k < CAP * 3 && n < CAP; k++) {
      const a = rr() * Math.PI * 2, d = rr() ** 0.72 * r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, lie = C.lieAt(px, pz), look = LOOK[lie];
      if (!look) continue;
      const sc = look[0] * (0.7 + rr() * 0.6);
      M.compose(new THREE.Vector3(px, C.heightAt(px, pz) - 0.02, pz), q.setFromAxisAngle(up, rr() * 6.28), new THREE.Vector3(sc, sc, sc));
      grass.setMatrixAt(n, M);
      const l = 0.78 + rr() * 0.4;
      cr.set(look[1]).multiplyScalar(l);
      ct.set(look[2]).multiplyScalar(l);
      aRoot.setXYZ(n, cr.r, cr.g, cr.b);
      aTip.setXYZ(n, ct.r, ct.g, ct.b);
      n++;
    }
    grass.count = n;
    grass.instanceMatrix.needsUpdate = aRoot.needsUpdate = aTip.needsUpdate = true;
  }

  // --- the hills on the horizon (the sky and its clouds are engine/cinema.js's) --------------------------------------
  {
    // the range across the water: ridges and gullies, wooded at the foot, bare rock up top, fading into the haze
    const N = 420, K = 20, pos = [], col = [], idx = [], c = new THREE.Color(), wood = new THREE.Color("#3d6a3a"), rock = new THREE.Color("#7d8478"), top = new THREE.Color("#e9eeea");
    const h2 = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
    const n2 = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v; };
    const ridge = (x, y) => { let s = 0, a = 0.55; for (let o = 0; o < 6; o++) (s += a * (1 - Math.abs(2 * n2(x, y) - 1)) ** 2), (a *= 0.48), ([x, y] = [x * 1.62 + y * 1.18 + 5.2, y * 1.62 - x * 1.18 + 1.7]); return s; };
    for (let j = 0; j <= K; j++, await breath())
      for (let k = 0; k <= N; k++) {
        const a = ((k % N) / N) * Math.PI * 2, u = j / K, R = 1320 + 1080 * u, x = Math.cos(a) * R, z = Math.sin(a) * R, rise = Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.62) ** 1.3;
        const big = 0.35 + 0.9 * n2(x * 0.0011 + 3, z * 0.0011 + 8), y = -14 + rise * big * 330 * ridge(x * 0.0021, z * 0.0021);
        pos.push(x, y, z);
        const v = 0.85 + 0.3 * n2(x * 0.02, z * 0.02);
        c.copy(wood).lerp(rock, Math.min(1, Math.max(0, (y - 70) / 90))).lerp(top, Math.min(1, Math.max(0, (y - 215) / 50))).multiplyScalar(v), col.push(c.r, c.g, c.b);
        if (j < K && k < N) { const i = j * (N + 1) + k; idx.push(i, i + N + 1, i + 1, i + 1, i + N + 1, i + N + 2); }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })));
  }

  let cullT = 0;
  return {
    trees,
    grassAt,
    update(dt, t, camera) {
      wind.update(Date.now(), t);
      trees.update(t);
      if ((cullT -= dt) <= 0) (cullT = 0.25), trees.cull(camera.position, 420);
    },
  };
}
