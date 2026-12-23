// The Sendlands' grass (engine/sward.js): thousands of tufts that go where you go, over a window on the land round you
// worked out a little a frame. Each region grows its own (thick in the meadows, wisps on the scree), the Citadel's lawns
// are mown, and nothing grows on roads, paving, water, plowed fields or snow.
//   const L = createLawn({ group, shared, tier, ground, paving });   L.update(x, z, camera)
import * as THREE from "three";
import * as G from "/realm/citadel/geo.js";
import { FIELDS, fieldAt } from "/realm/citadel/ground.js";
import { createSward } from "../../engine/sward.js";

const N = 128, M = 2;
const GROWS = { // region → how thick, how tall, its two greens, how much of it is straw
  citadel: [1, 0.42, "#4f8034", "#7da046", 0.12], meadows: [0.95, 1.1, "#557d36", "#8d9f4c", 0.6], lakes: [0.85, 0.95, "#4c7838", "#86a050", 0.35], whisperwood: [0.55, 0.85, "#3f6a30", "#6c8a3e", 0.3],
  mire: [0.6, 1.25, "#5a6134", "#8f8a4c", 0.8], hashrock: [0.26, 0.7, "#6d7350", "#9a955f", 0.9], reef: [0.28, 1, "#8b8a50", "#bfb070", 0.9], gorge: [0.18, 0.8, "#8a7a42", "#b89a58", 1],
  ruins: [0.45, 0.9, "#5f6b42", "#93925c", 0.8], spires: [0.2, 0.6, "#56705c", "#8a9a78", 0.5], peaks: [0.12, 0.6, "#5c6a48", "#8d8f66", 0.7],
};
const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** The stone floors out in the land (a shrine's, a beacon's, a waystone's steps) within r of (x, z), as [x, z, their radius]: nothing grows through them. */
const FLOORS = { shrines: 3.6, beacons: 2.1, waystones: 1.5 };
export const floorsNear = (x, z, r) => Object.entries(FLOORS).flatMap(([kind, R]) => G.SITES[kind].filter((s) => Math.abs(s.x - x) < r && Math.abs(s.y - z) < r).map((s) => [s.x, s.y, R]));
export const onFloor = (floors, x, z, pad = 0) => floors.some(([fx, fz, R]) => Math.hypot(fx - x, fz - z) < R + pad);

export function createLawn({ group, shared, tier, ground, paving, villages = [] }) {
  const fields = [0, 1].map(() => { const t = new THREE.DataTexture(new Float32Array(N * N * 2), N, N, THREE.RGFormat, THREE.FloatType); return (t.needsUpdate = true), { map: t, box: new THREE.Vector4(-1e5, -1e5, 1 / M, N) }; });
  const sward = createSward(group, { field: fields[0], look: { a: "#557d36", b: "#8d9f4c", dry: 0.6 }, shared, tier, height: 1, fair: true }), to = { a: new THREE.Color(), b: new THREE.Color(), dry: 0.6, tall: 1 };
  function grows(x, z, near, floors) {
    if (G.insideWall(x, z) > -3) return smooth(0.35, 1.5, -paving.at(x, z));
    const look = GROWS[G.regionAt(x, z)];
    if (!look) return 0;
    const f = fieldAt(x, z);
    if (f >= 0 && !["clover", "poppies", "young"].includes(FIELDS[f][0])) return 0; // (a crop is sown there: scenery.js; poppies and young shoots stand in the grass)
    const road = G.roadGap(x, z);
    if (road < 0.5 || !ground.walkable(x, z) || G.waterAt(x, z)) return 0;
    for (const v of near) if (Math.hypot(v.x - x, v.y - z) < 12.6) return 0;
    if (onFloor(floors, x, z, M * 0.45)) return 0;
    return look[0] * smooth(0.5, 3, road);
  }
  let front = 0, job = null, wx = 1e9, wz = 1e9;
  function* mow(cx, cz, all) {
    const F = fields[1 - front], a = F.map.image.data, x0 = Math.round(cx / M) * M - N, z0 = Math.round(cz / M) * M - N, near = villages.filter((v) => Math.hypot(v.x - cx, v.y - cz) < N * M), floors = floorsNear(cx, cz, N * M);
    let t0 = performance.now();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = x0 + i * M, z = z0 + j * M, k = (j * N + i) * 2, h = (a[k] = ground.groundAt(x, z));
      a[k + 1] = 0;
      if (i && j && i < N - 1 && j < N - 1 && h < 210) {
        const g = grows(x, z, near, floors);
        if (g > 0) a[k + 1] = g * (1 - smooth(180, 210, h)) * (1 - smooth(0.5, 0.85, Math.max(Math.abs(ground.groundAt(x + 1.5, z) - h), Math.abs(ground.groundAt(x, z + 1.5) - h)) / 1.5));
      }
      if (!all && (i & 15) === 0 && performance.now() - t0 > 1.1) { yield; t0 = performance.now(); }
    }
    (front = 1 - front), (wx = x0 + N), (wz = z0 + N), F.box.set(x0, z0, 1 / M, N), (F.map.needsUpdate = true);
    for (const m of sward.meshes) (m.userData.uField.value = F.map), (m.userData.uBox.value = F.box);
  }
  function tint(x, z, k) {
    const L = GROWS[G.insideWall(x, z) > -3 ? "citadel" : G.regionAt(x, z)] ?? GROWS.meadows, u = sward.meshes[0]?.userData;
    if (!u) return;
    to.a.set(L[2]), to.b.set(L[3]), u.gA.value.lerp(to.a, k), u.gB.value.lerp(to.b, k), (u.gDry.value += (L[4] - u.gDry.value) * k), (u.gTall.value += (L[1] - u.gTall.value) * k);
  }
  return {
    update(x, z, camera, dt = 0.016) {
      const first = wx > 1e8;
      if (!job && Math.hypot(x - wx, z - wz) > 26) job = mow(x, z, first);
      if (job?.next().done) job = null;
      tint(x, z, first ? 1 : Math.min(1, dt * 0.8)), sward.update(camera);
    },
    dispose() { for (const m of sward.meshes) m.geometry.dispose(), m.material.dispose(); for (const f of fields) f.map.dispose(); },
  };
}
