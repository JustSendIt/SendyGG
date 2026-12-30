// Send Skiing's mountains (UNIVERSE.md §4 "Send Skiing"): one course drawn from its maths (courses.js: the very ground
// the skis and the server judge on), each in a scene of its own, in the shared look (engine/cinema.js lights it):
//   looks.js     the ten scenes: their light, their air, their snow and rock
//   snow.js      the mountain: the piste, the powder, the valley's walls, the ranges round it
//   dressing.js  what stands on it: gates that spring back, marks, floodlights, a working lift, rocks, the crowd's stands
//   base.js      the two ends: the start's hut and arch; the finish, its pads and its screen
//   features.js  a special event's own: a park, ranges, a jump hill, an ice track, a sheet, an oval, a snow cross
// Here: the forest (Sendy Universe's own pines under their snow), the marker over your next gate, the tracks skis and
// boards cut, and what flies: powder off your edges, falling snow, the northern lights, smoke from the hut.
//
//   const world = await raise(skiSteps({ E, light, K }));   in short steps (engine/breath.js); buildSkiScene(…): all at once
//   world.update(dt, t, camera, focus)
//   world.heightAt(x, z)  world.gate(i, "made" | "missed")  world.brush(x, z, vx, vz)  world.next(i)  world.wand(open)
//   world.spray(x, y, z, vx, vz, n)  world.trail(key, x, z, yaw, on, board)  world.surfaceAt(x, z)  world.reset()
//   world.night (0–1)  world.dispose()
import * as THREE from "three";
import { SHEET } from "./curling.js";
import { THEMES } from "./looks.js";
import { buildSnow } from "./snow.js";
import { dressHill, lampsOf } from "./dressing.js";
import { buildFinish, buildStart } from "./base.js";
import { buildFeatures } from "./features.js";
import { canvasTex, col, std } from "../racing/build.js";
import { scansIn } from "../engine/land.js";
import { createPuffs } from "../engine/puffs.js";
import { createAurora, createFall } from "../engine/weather.js";
import { createTrees, leafSteps } from "../meta/trees.js";
import { createWind } from "../meta/wind.js";
import { createForest } from "../meta/ski/forest.js";
import { atOnce, onto } from "../engine/breath.js";
import { setNight } from "../meta/neon.js";
import { pin as clamp, smooth, lehmer as rngOf, seedOf, hash2 } from "../helpers.js";

export { THEMES };

export const buildSkiScene = (o) => atOnce(skiSteps(o));
export const skiSteps = (o, root = new THREE.Group()) => onto(root, steps(o, root));
function* steps({ E, light, K }, root) {
  const { scene, renderer, camera: eye, tier } = E, def = K.def, TH = THEMES[def.theme] ?? THEMES.noon, night = TH.night;
  const disposables = [], keep = (...xs) => (disposables.push(...xs), xs[0]), animated = [];
  root.name = `ski-course-${def.id}`;
  scene.add(root), setNight(night);
  light.setMood(...TH.mood);
  [scene.fog.near, scene.fog.far] = TH.see;

  yield;
  const lamps = TH.lamps ? lampsOf(K) : [], ground = yield* buildSnow({ K, TH, tier, root, keep, dir: light.dir, lamps }), { groundY, surfaceAt } = ground;

  // --- where the forest stands: the course's own trees (the ones you can hit), and more up the valley's walls ---------------
  const stand = K.trees.map((t) => ({ x: t.x, z: t.z, s: t.s, own: true })), density = def.trees?.density ?? 0.5, steep = (x, z) => Math.hypot(groundY(x + 2, z) - groundY(x - 2, z), groundY(x, z + 2) - groundY(x, z - 2)) / 4;
  if (density > 0 && TH.wood > 0.2) {
    const r = rngOf(seedOf(def.id) + 11), step = tier === 1 ? 17 : tier === 2 ? 11.5 : 9.5;
    for (let z = K.z0 - 150; z < K.z1 + 320; z += step)
      for (const side of [-1, 1])
        for (let u = 88; u < 330; u += step) {
          const zz = z + r() * step, uu = u + r() * step, sc = 0.75 + r() * 1.05, x = K.cx(clamp(zz, K.z0, K.z1)) + side * uu, patch = 0.5 + 0.5 * Math.sin(x * 0.021 + Math.sin(zz * 0.017) * 2.2) * Math.cos(zz * 0.026);
          if (r() > (0.3 + 0.8 * density) * (1.2 - 0.95 * smooth(150, 330, uu)) * (0.35 + patch) || steep(x, zz) > 0.95) continue;
          stand.push({ x, z: zz, s: sc });
        }
  }
  yield;
  const dress = yield* dressHill({ K, TH, tier, root, keep, renderer, ground, animated, night, stand }), { gates } = dress;
  const { myTargets, stonePool, broomMark } = yield* buildFeatures({ K, TH, tier, root, keep, ground, dress, night });
  yield;
  const { wand, smoke } = buildStart({ K, TH, tier, root, keep, ground, dress, night });
  yield;
  buildFinish({ K, TH, tier, root, keep, ground, dress, night });
  yield;

  let forest = null, wind = null, pines = null;
  if (stand.length) {
    const still = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)), PINE = 1.3; // (an alpine fir beside the islands' pine)
    still.needsUpdate = true;
    wind = createWind({ x0: -730, z0: K.z0 - 330, x1: 730, z1: K.z1 + 720 });
    const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
    yield* leafSteps();
    pines = createTrees({ root, flora: { shared }, colliders: { circle() {} } });
    forest = createForest({ group: root, list: stand.map((t) => ({ x: t.x, y: surfaceAt(t.x, t.z) - 0.35 - 0.9 * t.s * Math.min(1, steep(t.x, t.z)), z: t.z, s: t.s * PINE, k: hash2(Math.round(t.x * 3), Math.round(t.z * 5)), area: "course" })), trees: pines, snow: TH.flakes ? 0.62 : 0.5, clumps: true, fir: true });
    // (its far stand-ins as snowed-on as the pines they stand for: this scene's own copy of their colors, lighter)
    const c = new THREE.Color(), s = col(TH.snow);
    root.traverse((o) => {
      const cc = o.name === "ski-cones" ? o.geometry.attributes.color : null;
      if (!cc) return;
      for (let i = 0; i < cc.count; i++) c.setRGB(cc.getX(i), cc.getY(i), cc.getZ(i)).lerp(s, 0.16), cc.setXYZ(i, c.r, c.g, c.b);
      cc.needsUpdate = true;
    });
  }

  yield;
  // --- the marker over the next gate: a soft lime arrow, down at the gap -----------------------------------------------------
  const marker = new THREE.Group();
  {
    const s = new THREE.Shape(), g = (() => { s.moveTo(-0.46, 0.34), s.quadraticCurveTo(-0.56, 0.5, -0.38, 0.52), s.lineTo(0.38, 0.52), s.quadraticCurveTo(0.56, 0.5, 0.46, 0.34), s.lineTo(0.08, -0.4), s.quadraticCurveTo(0, -0.52, -0.08, -0.4), s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 5, curveSegments: 10 }).translate(0, 0, -0.06); })();
    const m = new THREE.Mesh(keep(g), keep(std({ color: "#c6f000", emissive: "#c6f000", emissiveIntensity: 0.55, roughness: 0.35, fog: false })));
    marker.add(m), (marker.visible = false), root.add(marker);
  }
  let nextGate = -1, nextLane = 0;

  // --- what flies: powder, falling snow, the northern lights ------------------------------------------------------------------
  const puffs = createPuffs(root, { n: tier === 1 ? 260 : 900, sparks: 8 }), sunLit = new THREE.Color(), snowHex = TH.snow;
  // (powder is snow: lit by the same sun and sky as the snow it came off, or it hangs there like dust)
  sunLit.copy(light.key.color).multiplyScalar(light.key.intensity * 0.34).add(col(TH.mood[1].hemi[0]).multiplyScalar((0.34 + light.hemi.intensity * 0.3 + (TH.mood[1].env ?? 0.6) * 0.3) * (1 - 0.45 * night)));
  const fall = TH.flakes ? createFall(root, { n: Math.round((tier === 1 ? 1600 : tier === 2 ? 4200 : 8000) * TH.flakes), wind: TH.flakes > 0.8 ? 6 : 1.1, fall: TH.flakes > 0.8 ? 3.4 : 1.6, size: 1.9, px: renderer.getPixelRatio() }) : null;
  const sky = TH.aurora ? createAurora(root, { curtains: tier >= 2 ? 3 : 1, bearing: 0 }) : null;

  // --- the tracks skis and boards cut: a ribbon in the snow behind each skier, its edges raised, lit as the snow is ----------
  const TRACK_N = tier === 1 ? 160 : 420;
  const cut = (board, normal) =>
    keep(canvasTex(128, 4, (g, w, h) => {
      const im = g.createImageData(w, h), at = (u) => { let d = 0; for (const [a, b] of board ? [[0.16, 0.84]] : [[0.1, 0.36], [0.64, 0.9]]) d = Math.max(d, Math.min(1, Math.max(0, Math.min(u - a, b - u) / 0.05 + 0.5))); return d; };
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
        const u = (x + 0.5) / w, d = at(u), s = at(u + 0.012) - at(u - 0.012), i = (y * w + x) * 4, near = Math.max(d, at(u - 0.05), at(u + 0.05));
        normal ? im.data.set([128 + 118 * clamp(s * 1.3, -1, 1), 128, 200, 255], i) : im.data.set([255 - 60 * d, 255 - 44 * d, 255 - 22 * d, 255 * clamp(near, 0, 1)], i);
      }
      g.putImageData(im, 0, 0);
    }, { repeat: false, srgb: !normal }));
  const trackMat = [false, true].map((board) => keep(std({ color: col(TH.snow).lerp(col(TH.shade), 0.85), map: cut(board, false), normalMap: cut(board, true), normalScale: new THREE.Vector2(1.9, 1.9), roughness: 0.55, transparent: true, opacity: 0.95, depthWrite: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })));
  const tracks = new Map();
  function makeTrack(board) {
    const P = new Float32Array(TRACK_N * 6), N = new Float32Array(TRACK_N * 6), C = new Float32Array(TRACK_N * 8), U = new Float32Array(TRACK_N * 4), I = new Uint16Array((TRACK_N - 1) * 6);
    for (let i = 0; i < TRACK_N; i++) (U[i * 4] = 0), (U[i * 4 + 2] = 1), (N[i * 6 + 1] = N[i * 6 + 4] = 1), C.fill(1, i * 8, i * 8 + 8);
    for (let i = 0; i < TRACK_N - 1; i++) I.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("normal", new THREE.BufferAttribute(N, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(C, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(g, trackMat[board ? 1 : 0]), n3 = new THREE.Vector3();
    (mesh.frustumCulled = false), (mesh.receiveShadow = true), (mesh.renderOrder = 2);
    root.add(mesh);
    const T = { mesh, board, n: 0, lx: NaN, lz: NaN, broke: true };
    const put = (x, z, yaw, a) => {
      if (T.n === TRACK_N) P.copyWithin(0, 6), N.copyWithin(0, 6), C.copyWithin(0, 8), T.n--;
      const hw = board ? 0.2 : 0.27, rx = Math.cos(yaw) * hw, rz = -Math.sin(yaw) * hw, i = T.n * 6, j = T.n * 8, e = 0.6;
      n3.set(surfaceAt(x - e, z) - surfaceAt(x + e, z), 2 * e, surfaceAt(x, z - e) - surfaceAt(x, z + e)).normalize();
      P.set([x - rx, surfaceAt(x - rx, z - rz) + 0.035, z - rz, x + rx, surfaceAt(x + rx, z + rz) + 0.035, z + rz], i);
      N.set([n3.x, n3.y, n3.z, n3.x, n3.y, n3.z], i);
      C[j + 3] = C[j + 7] = a;
      T.n++;
      for (const k of ["position", "normal", "color"]) g.attributes[k].needsUpdate = true;
      g.setDrawRange(0, Math.max(0, T.n - 1) * 6);
    };
    /** The skier is at (x, z) facing yaw, on the snow or not. */
    T.add = (x, z, yaw, on) => {
      if (!on) return void (T.broke = true);
      if (T.broke) {
        // (a jump, a fall, a new start: the track ends where it was and begins again here, with nothing drawn between)
        if (T.n) put(T.lx, T.lz, yaw, 0);
        put(x, z, yaw, 0);
        T.broke = false;
      } else if (Math.hypot(x - T.lx, z - T.lz) < 0.7) return;
      else put(x, z, yaw, 1);
      T.lx = x;
      T.lz = z;
    };
    T.clear = () => ((T.n = 0), (T.broke = true), g.setDrawRange(0, 0));
    return T;
  }

  const fwd = new THREE.Vector3(), look = new THREE.Vector3(), rand = (k) => (Math.random() - 0.5) * k;
  let smokeT = 0, driftT = 0;
  return {
    root,
    night,
    theme: TH,
    ready: Promise.all([scansIn(), ...dress.ready]),
    heightAt: groundY,
    surfaceAt,
    sunDir: light.dir,
    /** Skier `key` is at (x, z) facing yaw, on the snow (on) or off it, on skis or a board: their track grows behind them. */
    trail(key, x, z, yaw, on, board = false) {
      let T = tracks.get(key);
      if (T && T.board !== board) (T.mesh.removeFromParent(), T.mesh.geometry.dispose(), tracks.delete(key), (T = null));
      if (!T) {
        if (tracks.size >= 9) return;
        tracks.set(key, (T = makeTrack(board)));
      }
      T.add(x, z, yaw, on);
    },
    /** Curling: the stones on the sheet now: [{ x, z (the sheet's own meters, from the hack), color }]. */
    stones(list) {
      stonePool?.forEach((g, i) => {
        const s = list[i];
        g.visible = Boolean(s);
        if (!s) return;
        g.position.set(s.x, 0.037, K.curl.z0 + s.z);
        if (g.userData.color !== s.color) g.userData.mat.color.set((g.userData.color = s.color));
      });
    },
    /** Curling: your broom at x on the tee line (null: put away). */
    broom(x) {
      if (!broomMark) return;
      const line = broomMark.userData.line;
      broomMark.visible = line.visible = x != null;
      if (x == null) return;
      broomMark.position.set(x, 0.035, K.curl.z0 + SHEET.tee);
      line.rotation.y = Math.atan2(x, SHEET.tee - SHEET.hog);
      line.scale.z = Math.hypot(x, SHEET.tee - SHEET.hog);
    },
    /** Your board at range r: the targets that are down (a bit each) turn white. */
    targets(r, down) {
      myTargets[r]?.forEach((m, k) => (m.material = down & (1 << k) ? myTargets.white : myTargets.black));
    },
    /** A gate you made (green) or missed (gray), as you go by it. */
    gate(i, state, lane = 0) {
      if (K.gates[i]) gates.paint(i, state, lane);
    },
    /** A skier at (x, z) going (vx, vz): the gate poles they brush whip down and spring back. → how fast they hit one (0: none). */
    brush: (x, z, vx, vz) => gates.brush(x, z, vx, vz),
    /** The marker goes over gate i (the next one to make; head to head: in your lane); −1 puts it away. */
    next(i, lane = 0) {
      if (i === nextGate && lane === nextLane) return;
      (nextGate = i), (nextLane = lane);
      const g = K.gates[i], x = g ? (lane && g.alt ? (g.alt[0] + g.alt[1]) / 2 : g.x) : 0;
      marker.visible = Boolean(g);
      if (g) marker.position.set(x, K.heightAt(x, g.z) + 3.5, g.z), (marker.userData.y = marker.position.y);
    },
    /** The start wand: across (false) or swung up out of the way (true). */
    wand(open) {
      wand.userData.open = open ? 1 : 0;
    },
    /** Snow thrown up at (x, y, z) by skis going (vx, vz): a cloud of powder and the grains in it, n of each. */
    spray(x, y, z, vx, vz, n = 3) {
      const hard = clamp(Math.hypot(vx, vz) / 9, 0.25, 1);
      for (let k = 0; k < n; k++) {
        puffs.puff(x + rand(0.4), y + 0.06, z + rand(0.4), vx + rand(1.6), 0.7 + Math.random() * 1.6 * hard, vz + rand(1.6), { life: 0.6 + Math.random() * 0.8, from: 0.2, to: 0.9 + 1.7 * hard, color: snowHex, a: 0.4 + 0.3 * hard, drag: 2.4, g: 1.9 });
        if (tier > 1) for (let j = 0; j < 2; j++) puffs.puff(x + rand(0.3), y + 0.08, z + rand(0.3), vx * 1.25 + rand(2.6), 1.4 + Math.random() * 3 * hard, vz * 1.25 + rand(2.6), { life: 0.4 + Math.random() * 0.5, from: 0.05, to: 0.13, color: "#ffffff", a: 0.95, drag: 0.7, g: 9.8 });
      }
    },
    /** Every gate back to its own color (a new race). */
    reset() {
      gates.reset();
      for (const T of tracks.values()) T.clear();
      nextGate = -2;
      marker.visible = false;
      wand.userData.open = 0;
      stonePool?.forEach((g) => (g.visible = false));
      if (broomMark) broomMark.visible = broomMark.userData.line.visible = false;
    },
    update(dt, t, cam = eye, focus = null) {
      ground.tick(t), sky?.update(t), fall?.update(t, cam.position), gates.tick(dt, t);
      // the pines: the wind in them, and which are drawn in full, lighter or as a cone from where you are
      if (forest) wind.update(Date.now(), t, 1), pines.update(t), forest.camera(cam), forest.update(cam, tier);
      for (const c of dress.culls) c.cull(cam.position);
      // the sun's shadows lie where you look: from you to the gates ahead
      cam.getWorldDirection(fwd);
      const flat = Math.hypot(fwd.x, fwd.z) || 1, reach = focus ? 26 : 50, lx = cam.position.x + (fwd.x / flat) * reach, lz = cam.position.z + (fwd.z / flat) * reach;
      light.update(dt, look.set(lx, groundY(lx, lz), lz));
      if (marker.visible) (marker.position.y = marker.userData.y + Math.sin(t * 5) * 0.2), (marker.rotation.y = Math.atan2(cam.position.x - marker.position.x, cam.position.z - marker.position.z));
      const open = wand.userData.open ?? 0;
      wand.rotation.x += (-open * 1.35 - wand.rotation.x) * Math.min(1, dt * 14);
      // smoke from the hut's chimney; in a wind, snow blown along the ground
      if (smoke && tier > 1 && (smokeT -= dt) < 0 && Math.abs(cam.position.z - smoke[2]) < 160) (smokeT = 0.28), puffs.puff(smoke[0], smoke[1], smoke[2], 0.5 + rand(0.2), 1.1, rand(0.3), { life: 5, from: 0.3, to: 2.6, color: night > 0.5 ? "#7d828c" : "#dfe2e6", a: 0.3, drag: 0.25, g: -0.12 });
      if (TH.flakes > 0.8 && tier > 1 && (driftT -= dt) < 0) { driftT = 0.05; const x = lx + rand(44), z = lz + rand(50); puffs.puff(x, surfaceAt(x, z) + 0.15, z, 9, 0.25, 1.5, { life: 1.6, from: 0.7, to: 3.4, color: snowHex, a: 0.2, drag: 0.1, g: 0.05 }); }
      for (const a of animated) a(t, dt);
      puffs.update(t, sunLit);
    },
    dispose() {
      try {
        forest?.dispose();
      } catch {}
      scene.remove(root), puffs.dispose(), fall?.dispose(), sky?.dispose();
      for (const d of disposables) d?.dispose?.();
      root.traverse((o) => o.geometry?.dispose?.());
    },
  };
}
