// One spot of Send Surfing on screen, in the shared look (engine/cinema.js lights it, looks.js says how): its shore
// (shore.js), the sea and the waves of the heat (water.js), and the water in the air (spray.js): the lip's mist, the burst
// where it lands, the whitewater's fume, the fan off a rail, a board's wake. The sea mirrors a picture of the spot itself,
// taken from out in the line-up once its shore stands, and again as its photo surfaces arrive.
//
//   const w = await raise(spotSteps({ E, light, spot, reduced }));     in short steps (engine/breath.js), seen once it stands
import * as THREE from "three";
import { createWater, BODIES } from "./water.js";
import { shoreSteps } from "./shore.js";
import { createSpray, createWake } from "./spray.js";
import { LOOKS, moodOf } from "./looks.js";
import { FEEL } from "./feel.js";
import { TRAIN, V, breakAt, crestZ, faceV, surfaceAt, tubeEnd } from "./wave.js";
import { createAurora } from "../engine/weather.js";
import { scansIn } from "../engine/land.js";
import { onto } from "../engine/breath.js";
import { setNight } from "../meta/neon.js";
import { pin as clamp } from "../helpers.js";

const A = {}, B = {};
/** How far in from where the waves stand up the beach is at a spot (m), and how far along it they run. */
export const shoreOf = (spot) => ({ z0: spot.wave.c * (spot.wave.life + TRAIN.fade + 3) + 30, span: spot.wave.peel * spot.wave.life });

export const spotSteps = (o, root = new THREE.Group()) => onto(root, steps(o, root));
function* steps({ E, light, spot, reduced = false }, root) {
  const { scene, renderer, tier } = E, look = spot.look, L = LOOKS[spot.id] ?? LOOKS.sunrise, dir = spot.dir, { z0, span } = shoreOf(spot);
  setNight(L.night ?? 0);
  light.setMood(...moodOf(spot));
  [scene.fog.near, scene.fog.far] = L.see;
  root.name = `surfing-${spot.id}`;
  scene.add(root);
  yield;
  const water = createWater({ spot, tier, shoreZ: z0 });
  root.add(water.group);
  yield;
  const shore = yield* shoreSteps({ E, light, spot, L, z0, span, root }), spray = createSpray({ look, tier, reduced });
  const aurora = L.aurora ? createAurora(shore.group, { curtains: tier >= 2 ? 3 : 1, bearing: 0 }) : null;
  root.add(spray.points);
  yield;
  // what falls on foam and spray: the sun, and the whole sky
  const sunE = light.key.color.clone().multiplyScalar(light.key.intensity / Math.PI), M = light.mood;
  const skyE = new THREE.Color(M.zenith).lerp(new THREE.Color(M.horizon), 0.55).multiplyScalar(M.env).add(light.hemi.color.clone().multiplyScalar(light.hemi.intensity / Math.PI));
  spray.lit(sunE, skyE, light.dir);

  // --- the picture of the spot the sea mirrors ------------------------------------------------------------------------------
  const probe = new THREE.Vector3((dir * span) / 2, 3.2, z0 * 0.3), shot = new THREE.WebGLCubeRenderTarget(tier >= 3 ? 768 : 384, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam6 = new THREE.CubeCamera(0.5, 6500, shot);
  let gone = false;
  function mirror() {
    if (gone) return;
    const was = [water.group.visible, spray.points.visible, renderer.toneMapping], hid = scene.children.filter((o) => o.visible && !o.isLight && o !== root && !o.isDirectionalLight && o !== light.key.target);
    water.group.visible = spray.points.visible = false;
    for (const o of hid) o.visible = false;
    renderer.toneMapping = THREE.NoToneMapping;
    shore.cull(probe);
    cam6.position.copy(probe);
    cam6.update(renderer, scene);
    [water.group.visible, spray.points.visible, renderer.toneMapping] = was;
    for (const o of hid) o.visible = true;
    water.lit(light, shot.texture, probe, scene.fog);
  }
  // (it's drawn whole: with its shaders asked for before, nothing stands still for it)
  yield E.shaders?.();
  mirror();
  yield;
  renderer.domElement.addEventListener("webglcontextrestored", mirror); // (new graphics: the picture's gone with the old)
  const soon = (ms) => setTimeout(() => (E.shaders?.(1500) ?? Promise.resolve()).then(mirror), ms), again = [1200, 4000].map(soon);
  Promise.all([scansIn(), shore.ready]).then(() => gone || again.push(soon(200)));
  let owed = 0;
  const wakes = new Map();

  /** The lip's mist, the burst under it and the fume behind, for the waves near the camera. */
  function weather(train, t, dt, cam) {
    if (!train || !dt) return;
    const wind = look.wind ?? 0.5;
    owed = Math.min(0.1, owed + dt);
    const step = tier >= 2 ? 1 / 30 : 1 / 20;
    while (owed >= step) {
      owed -= step;
      for (const w of train.on(t)) {
        const a = t - w.at;
        if (a < 0.5 || a > w.life + 1) continue;
        const xb = breakAt(w, a), zc = crestZ(w, a), L = w.len, dx = dir * xb - cam.position.x, dz = zc - cam.position.z, d2 = dx * dx + dz * dz;
        if (d2 > 190 * 190) continue;
        const n = (d2 < 70 * 70 ? 1 : 0.4) * (tier >= 3 ? 2 : 1), big = Math.sqrt(w.H / 2.2), g = spot.g;
        const at = (q, v) => surfaceAt(w, a, xb - q, v, A);
        // off the top of the lip, back over the wave
        for (let i = 0; i < 5 * n; i++) {
          const q = (-9 + 16 * Math.random()) * L, s = at(q, V.lip + (q > 0 ? 0.4 * Math.random() : 0));
          spray.drop(dir * (xb - q), s.y + 0.05, zc + s.z - 0.1, dir * (-1 + 2 * Math.random()), 1.1 + 1.6 * Math.random() * big, w.c - 2.5 - 6 * wind * Math.random(), 0.42 * big, 0.9 + 0.8 * Math.random(), 0.16 + 0.12 * wind, 1);
          if (Math.random() < 0.8) spray.drop(dir * (xb - q), s.y + 0.05, zc + s.z - 0.1, dir * (-1 + 2 * Math.random()), 1.4 + 2.4 * Math.random() * big, w.c - 2 - 5 * wind * Math.random(), 0.03 + 0.03 * Math.random(), 0.5 + 0.5 * Math.random(), 0.6, 0);
        }
        // where the curtain lands
        for (let i = 0; i < 7 * n; i++) {
          const q = (2.5 + Math.random() * (w.tube + 5)) * L, s = at(q, V.tip), z = s.z + 0.3 * s.H * Math.random();
          if (s.st < 3) continue;
          spray.drop(dir * (xb - q), 0.1 + 0.2 * Math.random(), zc + z, dir * (-2 + 4 * Math.random()), Math.sqrt(2 * g * s.H) * (0.15 + 0.55 * Math.random()), w.c * 0.7 + (-1 + 4 * Math.random()), 0.42 * big, 0.55 + 0.6 * Math.random(), 0.24, Math.random() < 0.4 ? 1 : 0);
        }
        // the whitewater
        for (let i = 0; i < 8 * n; i++) {
          const q = tubeEnd(w) + (4 + Math.pow(Math.random(), 1.6) * 46) * L, s = at(q, 4.5 + 5 * Math.random());
          spray.drop(dir * (xb - q), s.y + 0.1, zc + s.z, dir * (-1.5 + 3 * Math.random()), 1 + 2.6 * Math.random() * big, w.c * (0.75 + 0.5 * Math.random()), 0.6 * big, 0.5 + 0.7 * Math.random(), 0.3, Math.random() < 0.55 ? 1 : 0);
        }
      }
    }
  }

  /**
   * The fan off a surfer's rail. r: { X, y, z, psi, lean, V, ty, tz, h } on wave w at age a (z from its crest), up to two
   * calls a frame a surfer; the wake with it, under a key.
   */
  function rail(key, r, w, a, dt) {
    const zc = crestZ(w, a), c = Math.cos(r.psi), s = Math.sin(r.psi), k = Math.abs(r.lean) * clamp((r.V - 3) / 8, 0, 1.4), F = FEEL.spray;
    const x = dir * r.X, y = r.y, z = zc + r.z, sg = Math.sign(r.lean) || 1;
    // away from the turn's middle, across the board
    const ox = -(-dir * s) * sg, oy = -(r.ty * c) * sg, oz = -(r.tz * c) * sg, hx = dir * c, hy = r.ty * s, hz = r.tz * s, nx = 0, ny = -r.tz, nz = r.ty;
    if (k > 0.16) {
      const v = r.V * F.speed * (0.6 + 0.7 * k), top = r.h > 0.75 && r.lean < 0 ? 1.5 : 1;
      spray.burst(F.rate * k * r.V * dt * (tier >= 2 ? 2.4 : 1.2) * top, x - hx * 0.45, y - hy * 0.45 + 0.05, z - hz * 0.45, ox * v + nx * v * F.up + hx * r.V * 0.3, oy * v + ny * v * F.up + hy * r.V * 0.3 + 0.6, oz * v + nz * v * F.up * 0.4 + hz * r.V * 0.3 + w.c, { spread: 0.9 + k * 1.5, size: 0.05 + 0.05 * k, life: F.life, a: 0.85, mist: 0.16, box: 0.9 });
    } else if (r.V > 4) spray.burst(r.V * dt * 3, x - hx * 0.7, y + 0.04, z - hz * 0.7, hx * 1.2, 0.9, w.c + hz * 1.2, { spread: 0.8, size: 0.045, life: 0.4, a: 0.7, box: 0.3 });
  }
  /** Lays the wake of the surfer `key`: places on the wave that the water carries on up it. on: they're on the water now. */
  function wake(key, r, w, a, dt, on) {
    let k = wakes.get(key);
    if (!k) {
      k = createWake({ look, len: tier >= 2 ? 46 : 26 });
      k.uniforms.uCol.value.set(look.foam).multiply(sunE.clone().multiplyScalar(0.62).add(skyE));
      k.pts = [];
      k.dist = 0;
      scene.add(k.mesh);
      wakes.set(key, k);
    }
    const P = k.pts;
    if (k.j !== w?.j) (P.length = 0), (k.j = w?.j);
    if (on && w) {
      const l = P[0];
      if (!l || Math.hypot(l.X - r.X, (l.v - r.v) * 1.2) > 0.34 || l.age > 0.12) P.unshift({ X: r.X, v: r.v, age: 0, w: 0.12 + 0.17 * Math.abs(r.lean), k: clamp(0.35 + r.V / 18 + 0.3 * Math.abs(r.lean), 0, 1), d: (k.dist += l ? Math.hypot(l.X - r.X, (l.v - r.v) * 0.8) : 0) });
      if (P.length > k.len) P.length = k.len;
    }
    k.mesh.visible = P.length > 2 && Boolean(w);
    if (!k.mesh.visible) return;
    for (let i = 0; i < k.len; i++) {
      const p = P[Math.min(i, P.length - 1)], j = i * 6;
      if (i < P.length) {
        p.age += dt;
        // (the water runs up the face and takes the foam with it)
        const s = surfaceAt(w, a, p.X, p.v, A), e = surfaceAt(w, a, p.X, Math.min(13, p.v + 0.1), B), per = Math.max(0.05, Math.hypot(e.z - s.z, e.y - s.y) / 0.1);
        p.x = dir * p.X;
        p.y = s.y;
        p.z = crestZ(w, a) + s.z;
        p.ny = -(e.z - s.z);
        p.nz = e.y - s.y;
        p.v = Math.max(s.st > 2.4 ? 7.6 : 4.6, p.v - (w.c * (1 - 0.34 * clamp(s.y / Math.max(0.3, s.H), 0, 1)) * dt) / per);
        p.wd = p.w * (1 + p.age * 0.9);
      }
      const n = P[Math.min(i + 1, P.length - 1)], m = P[Math.max(0, Math.min(i, P.length - 1) - 1)];
      let tx = m.x - n.x, ty = m.y - n.y, tz = m.z - n.z;
      if (!Number.isFinite(tx)) (tx = 1), (ty = tz = 0);
      const nl = Math.hypot(p.ny, p.nz) || 1, ny = Math.abs(p.nz) < 1e-6 && p.ny <= 0 ? 1 : p.ny / nl, nz = -p.nz / nl;
      // across the strip: along × the water's normal
      let cx = ty * nz - tz * ny, cy = -tx * nz, cz = tx * ny;
      const cl = Math.hypot(cx, cy, cz) || 1, W = (p.wd ?? 0.2) / cl, lift = 0.035;
      cx *= W;
      cy *= W;
      cz *= W;
      k.pos.set([p.x - cx, p.y - cy + ny * lift, p.z - cz + nz * lift, p.x + cx, p.y + cy + ny * lift, p.z + cz + nz * lift], j);
      const al = i >= P.length ? 0 : p.k * Math.max(0, 1 - p.age / 1.9) * Math.min(1, (P.length - 1 - i) / 4);
      k.al[i * 2] = k.al[i * 2 + 1] = al;
      k.run[i * 2] = k.run[i * 2 + 1] = p.d * 1.0;
    }
    k.touch();
  }
  return {
    spot, spray, rail, wake, water, shore,
    dropWake(key) {
      wakes.get(key)?.dispose();
      wakes.delete(key);
    },
    /** Who's on the water now, for its shade and its reflections: [{ at, up, tall, nose, half, color, k }] (water.js bodies). */
    bodies(list) {
      if (list.length > BODIES) list.sort((a, b) => a.d - b.d).length = BODIES;
      water.bodies(list);
    },
    mirror,
    cull: shore.cull,
    /** t: s into the heat (its waves); clock: the page's own s. */
    update(dt, train, t, clock, cam, height = 720) {
      water.update(train, t, cam, clock);
      shore.update(dt, clock, cam);
      aurora?.update(clock);
      weather(train, t, dt, cam);
      spray.update(dt, spot.g, height / (2 * Math.tan((cam.fov * Math.PI) / 360)));
    },
    dispose() {
      gone = true;
      renderer.domElement.removeEventListener("webglcontextrestored", mirror);
      for (const id of again) clearTimeout(id);
      for (const k of wakes.values()) k.dispose();
      wakes.clear();
      water.dispose();
      aurora?.dispose();
      shore.dispose();
      spray.dispose();
      shot.dispose();
      root.removeFromParent();
    },
  };
}
export { faceV };
