// Send Racing's scenery (UNIVERSE.md §4 "Send Racing"): one course drawn from its layout (courses.js): its light and sky
// (engine/cinema.js), its country, road and water (ground.js), its barriers, start, stands and jumps (trackside.js), what
// stands round it (dressing.js), its weather. Placed by the course's own seed, so every player sees the same place, and
// built to a device's `tier` (1 phones, 2, 3).
//
//   const w = await raise(courseSteps({ E, light, K, tier }));       in short steps (engine/breath.js), seen once it stands
//   const w = buildCourseScene({ E, light, K, tier });               all at once
//   w.heightAt(x, z)   w.lights[k].color   w.night   w.ready   w.knock(i, nx, nz, v)   w.update(dt, t, camera, focus)
//   w.reset()   w.dispose()
import * as THREE from "three";
import { glows, scansIn } from "../engine/land.js";
import { THEMES } from "./themes.js";
import { buildGround } from "./ground.js";
import { buildTrackside, surface, meters } from "./trackside.js";
import { dressCourse } from "./dressing.js";
import { acc, instanced } from "./build.js";
import { createAurora, createFall } from "../engine/weather.js";
import { atOnce, onto } from "../engine/breath.js";

export { THEMES };

export const buildCourseScene = (o) => atOnce(courseSteps(o));
export const courseSteps = (o, root = new THREE.Group()) => onto(root, steps(o, root));
function* steps({ E, light, K, tier = 2 }, root) {
  const { scene, renderer, camera } = E, def = K.def, TH = THEMES[def.theme] ?? THEMES.city, T = K.T, half = T.half, night = TH.night;
  root.name = `course-${def.id}`;
  scene.add(root);

  light.setMood(...TH.mood);
  (scene.fog.near = TH.see[0]), (scene.fog.far = TH.see[1]);

  // (real light in the tunnel: a warm glow, so cars aren't black in there. First of all, as every shader is made for the lights there are)
  if (K.tunnel) for (const o of tier >= 2 ? [-0.32, 0, 0.32] : [0]) { const p = T.at(K.tunnel.s + o * K.tunnel.len, {}), l = new THREE.PointLight("#ffd9a0", 130, 34, 1.6); l.position.set(p.x, p.y + 5.6, p.z), root.add(l); }
  const lit = TH.rain && tier >= 2 ? glows(tier >= 3 ? 16 : 8) : null;
  yield;
  const G = yield* buildGround({ K, TH, tier, root, lit });
  const TS = yield* buildTrackside({ K, TH, G, tier, root, renderer, night });
  const D = yield* dressCourse({ K, TH, G, TS, tier, root, light, renderer, night });
  lit?.add(D.litSigns);
  yield;

  // --- the tunnel through the headland: a lined bore, its lamps, its portals ------------------------------------------------
  if (G.tun) {
    const { s0, s1 } = G.tun, f = {}, A = acc(), n = Math.ceil((s1 - s0) / T.step), R = half + 1.05, H = 7.1, seg = 18, m = meters("concrete"), at = (s, a, out = 0) => { T.at(s, f); const u = Math.cos(a), v = Math.sin(a), w = (R + out) * Math.sign(u) * Math.abs(u) ** 0.72, y = -0.3 + (H + out) * v ** 0.82; return [f.x + f.rx * w, f.y + y, f.z + f.rz * w]; };
    for (let k = 0; k < n; k++)
      for (let j = 0; j < seg; j++) {
        const sa = s0 + k * T.step, sb = Math.min(s1, sa + T.step), a0 = (Math.PI * j) / seg, a1 = (Math.PI * (j + 1)) / seg, l = 24 / m / seg, tile = j < 4 || j >= seg - 4;
        A.quad(at(sa, a0), at(sb, a0), at(sb, a1), at(sa, a1), [sa / m, j * l, sb / m, j * l, sb / m, (j + 1) * l, sa / m, (j + 1) * l], tile ? "#f2f1ea" : k % 6 === 0 ? "#8d8a83" : "#b5b1a8");
      }
    TS.add(A.geometry(), surface("concrete", { side: THREE.DoubleSide, colors: true }), { shadow: true });
    // a stone collar at each mouth
    const P = acc();
    for (const [s, e] of [[s0, -1], [s1, 1]])
      for (let j = 0; j < seg; j++) {
        const a0 = (Math.PI * j) / seg, a1 = (Math.PI * (j + 1)) / seg, o = 1.5, q = (a, w, d) => { const v = at(s, a, w); T.at(s, f); return [v[0] + f.fx * d * e, v[1], v[2] + f.fz * d * e]; }, u = [0, j * 0.6, 0.6, j * 0.6, 0.6, (j + 1) * 0.6, 0, (j + 1) * 0.6];
        P.quad(q(a0, 0, 0.9), q(a0, o, 0.9), q(a1, o, 0.9), q(a1, 0, 0.9), u), P.quad(q(a0, o, 0.9), q(a0, o, -3), q(a1, o, -3), q(a1, o, 0.9), u), P.quad(q(a0, 0, 0.9), q(a0, 0, -0.1), q(a1, 0, -0.1), q(a1, 0, 0.9), u);
      }
    TS.add(P.geometry(), surface("stone", { side: THREE.DoubleSide, tint: "#d8cdb8" }));
    const lamps = [];
    for (let s = s0 + 5; s < s1 - 2; s += 8) for (const sd of [-1, 1]) { const p = at(s, Math.PI / 2 - sd * 0.62, -0.18); T.at(s, f); lamps.push({ x: p[0], y: p[1], z: p[2], ry: f.yaw, rz: -sd * 0.4 }); }
    root.add(instanced(new THREE.BoxGeometry(0.34, 0.07, 1.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 3.9, 2.7) }), lamps));
  }

  // --- the weather: rain in streaks, snow drifting (all of it moved by the card) --------------------------------------------
  const snowy = def.theme === "snow", fall = tier >= 2 && (TH.rain || snowy) ? createFall(root, { rain: Boolean(TH.rain), n: (tier >= 3 ? 9000 : 4200) * (TH.rain ? 1 : 0.8), px: renderer.getPixelRatio() }) : null;
  // the northern lights: curtains hung across the north, folding slowly
  const sky = TH.aurora ? createAurora(root, { curtains: tier >= 2 ? 3 : 1 }) : null;

  const ready = Promise.all([...TS.ready, scansIn()]), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), fwd = new THREE.Vector3(), look = new THREE.Vector3();
  let near = 0;
  return {
    root,
    heightAt: G.heightAt,
    lights: TS.lights,
    night,
    sunDir: light.dir,
    ready,
    theme: TH,
    ground: G,
    /** A light obstacle knocked aside on this screen: it flies off, tumbling, then it's gone. */
    knock(i, nx = 0, nz = 0, v = 10) {
      const o = TS.obstacles.get(i);
      if (!o || o.fly) return;
      o.fly = { t: 0, vx: nx * v * 0.6, vz: nz * v * 0.6, vy: 3 + v * 0.15, x: o.o.x, y: o.o.y, z: o.o.z, r: 0, spin: 5 + Math.random() * 5 };
    },
    update(dt, t, cam = camera, focus = null) {
      for (const u of G.waters) u.value = t;
      sky?.update(t), fall?.update(t, cam.position);
      // the sun's shadows lie where you look: from you to the bends ahead
      cam.getWorldDirection(fwd);
      const flat = Math.hypot(fwd.x, fwd.z) || 1, reach = focus ? 34 : 60;
      look.set(cam.position.x + (fwd.x / flat) * reach, focus?.y ?? cam.position.y - 5, cam.position.z + (fwd.z / flat) * reach);
      light.update(dt, look);
      if (lit && (near -= dt) < 0) (near = 0.2), lit.near({ x: cam.position.x + (fwd.x / flat) * 45, z: cam.position.z + (fwd.z / flat) * 45 });
      for (const [, o] of TS.obstacles) {
        if (!o.fly) continue;
        const F = o.fly, floor = o.o.y - 0.02;
        F.t += dt;
        F.vy -= 9.8 * dt;
        (F.x += F.vx * dt), (F.z += F.vz * dt), (F.y += F.vy * dt);
        // it bounces, rolls and slows, and is gone when you're past it
        if (F.y < floor) (F.y = floor), (F.vy = Math.abs(F.vy) > 1.2 ? -F.vy * 0.36 : 0), (F.vx *= 0.7), (F.vz *= 0.7), (F.spin *= 0.6);
        F.r += dt * F.spin;
        o.m.setMatrixAt(o.i, M.compose(p.set(F.x, F.y, F.z), q.setFromEuler(e.set(F.r, o.o.yaw, F.r * 0.6)), s.setScalar(F.t > 5 ? 0.0001 : 1)));
        o.m.instanceMatrix.needsUpdate = true;
        if (F.t > 5) o.fly = { ...F, t: 1e9, vx: 0, vz: 0, vy: 0 };
      }
      D.update(dt, t, cam);
    },
    /** The obstacles back where they stood (a new race). */
    reset() {
      for (const [, o] of TS.obstacles) {
        o.fly = null;
        o.m.setMatrixAt(o.i, M.compose(p.set(o.o.x, o.o.y, o.o.z), q.setFromEuler(e.set(0, o.o.yaw, 0)), s.set(1, 1, 1)));
        o.m.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        o.geometry?.dispose?.();
        for (const m of [o.material].flat()) if (m && !["Galvanized", "DarkSteel", "Boards", "CatchFence", "Ironwork"].includes(m.name) && !m.userData.keep) m.dispose?.();
      });
    },
  };
}
