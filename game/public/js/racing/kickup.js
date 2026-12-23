// What Send Racing's cars leave behind (UNIVERSE.md §4 "Send Racing"): tire smoke and black marks on tar, dust off sand
// and dirt, powder off snow, spray in the rain and the fords, sparks off a hard barrier. Yours and everyone's, each by the
// ground under its own wheels.
//   const K = createKickup({ scene, tier, light });   K.course(world, course)   K.car(key, root, state, dt)   K.hit(…)
import * as THREE from "three";
import { createPuffs, createSkids } from "../engine/puffs.js";

// each road: the color and strength of what's thrown up when rolling and when sliding, and its marks
const GROUND = {
  asphalt: { roll: null, slide: ["#e4e6ea", 0.42], mark: ["#0a0a0c", 0.62] },
  cobbles: { roll: null, slide: ["#dcd8d0", 0.32], mark: ["#141210", 0.4] },
  wet: { roll: ["#aebcd4", 0.17], slide: ["#c3cfe4", 0.26], mark: ["#0a0b10", 0.2], wet: true },
  sand: { roll: ["#f0d6aa", 0.4], slide: ["#f5dfb8", 0.6], mark: ["#8d6636", 0.36], soft: true },
  dirt: { roll: ["#a87c56", 0.24], slide: ["#b58a62", 0.5], mark: ["#3a2214", 0.5], soft: true },
  redDirt: { roll: ["#d99a70", 0.38], slide: ["#e2a67c", 0.58], mark: ["#6d3420", 0.42], soft: true },
  snow: { roll: ["#eef4fc", 0.4], slide: ["#f6faff", 0.62], mark: ["#6c86a8", 0.42], soft: true, powder: true },
};
const ZONE = { mud: { roll: ["#4a3018", 0.4], slide: ["#5a3c20", 0.6], heavy: true }, sand: GROUND.sand, water: { roll: ["#dcebf2", 0.5], slide: ["#eaf4f8", 0.6], wet: true, splash: true }, ice: { roll: null, slide: ["#eaf3fb", 0.22] } };
const HARD = new Set(["jersey", "rail", "neon", "quay", "whitewall"]);

export function createKickup({ scene, tier, light }) {
  const puffs = createPuffs(scene, { n: tier >= 3 ? 1000 : tier === 2 ? 520 : 180, sparks: tier >= 2 ? 260 : 80 }), skids = createSkids(scene, { n: tier >= 2 ? 1800 : 500 });
  const cars = new Map(), v = new THREE.Vector3(), lit = new THREE.Color(), sky = new THREE.Color(), share = tier >= 3 ? 1 : tier === 2 ? 0.6 : 0.3;
  let G = GROUND.asphalt, K = null;
  const R = (a) => (Math.random() - 0.5) * 2 * a;
  return {
    puffs, skids,
    course(world, course) {
      (K = course), (G = GROUND[world.theme.road] ?? GROUND.asphalt);
      skids.look(...G.mark), skids.clear(), cars.clear();
      // (the puffs are lit by the sun and the sky of the place)
      const M = light.mood;
      lit.set(M.sun[2]).lerp(sky.set("#ffffff"), 0.72).multiplyScalar(Math.max(0.62, Math.min(1.05, 0.5 + M.sun[3] * 0.14))).lerp(sky.set(M.horizon), 0.12).multiplyScalar(world.night > 0.7 ? 0.62 : world.night > 0.2 ? 0.85 : 1);
    },
    /** A car's wheels on the ground this frame. st: { v (m/s), slip (m/s its tires slide), spin, air, vx, vz, s, off }. */
    car(key, root, st, dt) {
      const o = cars.get(key) ?? cars.set(key, { owe: 0, wheels: null }).get(key);
      o.wheels ??= (root.userData.wheels ?? []).map((w) => { if (!w) return null; root.updateWorldMatrix(true, true); return root.worldToLocal(w.getWorldPosition(new THREE.Vector3())).setY(0.05); });
      const rear = [o.wheels[2], o.wheels[3]].filter(Boolean);
      if (st.air || !K || !rear.length) { for (const k of [0, 1]) skids.lift(key * 4 + k); return; }
      let g = G;
      for (const z of K.zones) if (st.s > z.s0 && st.s < z.s1 && st.off > z.o0 && st.off < z.o1) g = ZONE[z.k] ?? G;
      const sliding = Math.min(1, Math.max(0, (st.slip - 2.2) / 7)), rolling = g.roll ? Math.min(1, Math.max(0, (st.v - 5) / 26)) : 0, fwd = st.v > 0.5 ? [st.vx / st.v, st.vz / st.v] : [0, 1];
      // marks: from both rear tires while they slide (a soft road keeps every wheel's track)
      const mark = Math.max(sliding, G.soft && st.v > 3 ? 0.42 : 0);
      rear.forEach((w, k) => {
        if (mark < 0.08 || g !== G) return skids.lift(key * 4 + k);
        root.localToWorld(v.copy(w));
        skids.lay(key * 4 + k, v.x, v.y, v.z, fwd[1] * 0.15, -fwd[0] * 0.15, mark);
      });
      const rate = (sliding * 105 * (g.slide ? 1 : 0) + rolling * (g.splash ? 170 : g.wet ? 120 : 95)) * share; // (enough of them close behind the car to read as one plume)
      for (o.owe = Math.min(9, o.owe + rate * dt); o.owe > 1; o.owe--) {
        const w = rear[Math.random() < 0.5 ? 0 : rear.length - 1], slide = Math.random() * (sliding + rolling) < sliding, [color, a] = (slide ? g.slide : g.roll) ?? g.slide, back = g.wet ? 0.6 : 0.5; // (dragged along in the car's wake)
        root.localToWorld(v.copy(w));
        const up = g.splash ? 2.6 + Math.random() * 2.4 : g.heavy ? 1.8 + Math.random() * 1.8 : g.wet ? 1.1 + Math.random() : 0.5 + Math.random() * 0.8;
        puffs.puff(v.x + R(0.16), v.y + 0.1, v.z + R(0.16), st.vx * (slide ? 0.4 : back) + R(0.8), up, st.vz * (slide ? 0.4 : back) + R(0.8), {
          life: g.wet || g.heavy ? 0.55 + Math.random() * 0.4 : 1.2 + Math.random() * 1.1, from: 0.35, to: g.wet || g.heavy ? 1.9 : 2.6 + Math.random() * 2.2 * (slide ? 1.3 : 1), color, a: a * (slide ? 0.6 + 0.4 * sliding : 0.75 + 0.65 * rolling), drag: 1.8, g: g.wet || g.heavy ? 5.5 : g.powder ? 0.5 : -0.25,
        });
      }
    },
    /** Into something: sparks off steel, stone and concrete; a burst of what the soft ones are made of. */
    hit(x, y, z, vx, vz, impact, soft = !HARD.has(K?.def.wall)) {
      const n = Math.round(Math.min(26, 4 + impact * 2.2) * share);
      if (!soft) for (let k = 0; k < n * 1.6; k++) puffs.spark(x + R(0.2), y + 0.35 + Math.random() * 0.4, z + R(0.2), vx * (0.35 + Math.random() * 0.4) + R(3.2), 1 + Math.random() * 3.6, vz * (0.35 + Math.random() * 0.4) + R(3.2), { life: 0.3 + Math.random() * 0.45, color: Math.random() < 0.3 ? "#fff0c8" : "#ffb24a" });
      const c = (G.soft ? G.slide : null) ?? ["#c9c6bf", 0.3];
      for (let k = 0; k < n * (soft ? 0.9 : 0.3); k++) puffs.puff(x + R(0.4), y + 0.3, z + R(0.4), vx * 0.2 + R(1.8), 0.8 + Math.random() * 1.6, vz * 0.2 + R(1.8), { life: 0.8 + Math.random(), from: 0.4, to: 2.4, color: c[0], a: c[1], drag: 2 });
    },
    gone: (key) => (cars.delete(key), skids.lift(key * 4), skids.lift(key * 4 + 1)),
    update: (t) => puffs.update(t, lit),
  };
}
