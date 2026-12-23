// What a ride kicks up in Sendy Skate: dust off the slab on a landing, a hard turn and a push, clippings off the lawn, and
// sparks and scrapings off what you grind (engine/puffs.js). One of these does everyone in sight.
//   const K = createKickup(scene, { park, tier, light });
//   K.ride(key, S, speed, { ride, burning, dt, reduced })   each frame, S: { phase, x, y, z, vx, vy, vz, n, d, grind?: { L } }
//   K.land(S, k);   K.gone(key);   K.update(t)
import * as THREE from "three";
import { createPuffs } from "../../engine/puffs.js";

const R = (k) => (Math.random() - 0.5) * 2 * k;
const DUST = "#d8d2c6", GRASS = "#6f9a3c", CONC = "#cfcac0";

export function createKickup(scene, { park, tier = 2, light = null } = {}) {
  const puffs = createPuffs(scene, { n: tier >= 3 ? 420 : 200, sparks: tier >= 3 ? 260 : 130 }), share = tier >= 3 ? 1 : tier === 2 ? 0.6 : 0.3;
  const who = new Map(), lit = new THREE.Color("#ffffff"), surf = {};
  const shed = (o, rate, dt) => { o.left += rate * share * dt; const n = Math.floor(o.left); o.left -= n; return Math.min(n, 6); };
  return {
    ride(key, S, speed, { ride = "board", dt = 0.016, reduced = false } = {}) {
      let o = who.get(key);
      if (!o) who.set(key, (o = { left: 0, yaw: S.yaw ?? 0, was: S.phase }));
      const d = Math.atan2(Math.sin((S.yaw ?? 0) - o.yaw), Math.cos((S.yaw ?? 0) - o.yaw));
      (o.yaw = S.yaw ?? 0), (o.was = S.phase);
      if (reduced || dt <= 0 || speed < 1) return;
      if (S.phase === "grind") {
        // steel on steel throws sparks back off the trucks; a ledge gives chips and dust
        const steel = S.grind?.L ? S.grind.L.kind !== "ledge" && S.grind.L.kind !== "edge" : true, n = shed(o, steel ? 90 : 40, dt);
        for (let i = 0; i < n; i++) {
          const x = S.x + R(0.12), y = S.y + 0.03, z = S.z + R(0.12);
          if (steel || Math.random() < 0.3) puffs.spark(x, y, z, S.vx * (0.25 + Math.random() * 0.45) + R(1.3), 0.5 + Math.random() * 2, S.vz * (0.25 + Math.random() * 0.45) + R(1.3), { life: 0.25 + Math.random() * 0.4, color: Math.random() < 0.3 ? "#fff0c0" : "#ffb347" });
          if (!steel || Math.random() < 0.12) puffs.puff(x, y, z, S.vx * 0.12 + R(0.4), 0.3 + Math.random() * 0.4, S.vz * 0.12 + R(0.4), { life: 0.7, from: 0.08, to: 0.6, color: CONC, a: 0.3, drag: 2.2, g: 0.2 });
        }
        return;
      }
      if (S.phase !== "ride" || (S.n?.[1] ?? 1) < 0.55) return;
      const lawn = S.lawn ?? false, side = Math.min(1, (Math.abs(d) / dt) * speed / 26); // (how hard the wheels are being pushed sideways)
      const n = shed(o, lawn ? speed * 3.2 : side > 0.55 ? 26 * side : 0, dt);
      for (let i = 0; i < n; i++) puffs.puff(S.x + R(0.14), S.y + 0.04, S.z + R(0.14), S.vx * 0.2 + R(0.6), 0.25 + Math.random() * (lawn ? 1.3 : 0.4), S.vz * 0.2 + R(0.6), lawn
        ? { life: 0.45 + Math.random() * 0.3, from: 0.05, to: 0.13, color: GRASS, a: 0.9, drag: 1.2, g: 7 }
        : { life: 0.8, from: 0.1, to: 0.75, color: DUST, a: 0.2, drag: 2, g: -0.1 });
    },
    /** Down: a ring of dust out from under the wheels, k as hard as it was. */
    land(S, k = 1) {
      park?.surface?.(S.x, S.z, surf);
      const n = Math.round(9 * k * share), nx = S.n?.[0] ?? 0, nz = S.n?.[2] ?? 0;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R(0.3), v = 0.7 + Math.random() * 0.9 * k;
        puffs.puff(S.x + Math.sin(a) * 0.2, S.y + 0.05, S.z + Math.cos(a) * 0.2, Math.sin(a) * v + S.vx * 0.15 + nx * 0.4, 0.2 + Math.random() * 0.3, Math.cos(a) * v + S.vz * 0.15 + nz * 0.4, { life: 0.7 + Math.random() * 0.4, from: 0.12, to: 0.85, color: S.lawn ? GRASS : DUST, a: 0.26, drag: 3, g: -0.1 });
      }
    },
    gone: (key) => who.delete(key),
    update(t) {
      // (lit by the place: its sun and sky, or its lamps)
      light?.(lit);
      puffs.update(t, lit);
    },
    dispose: () => puffs.dispose(),
  };
}
