// The distance streamer: the world's heavy pieces at full detail only near you, a cheap stand-in past that, nothing
// past the horizon's share, so what's round you is never all drawn (or built, or updated) at once. Fog of war that you
// can still see through: far away a piece is a low-resolution picture of itself (merged, one or two draw calls, the same
// silhouette and colours), near you it is the real thing.
//
//   const e = meta.stream.add({ id, at | bounds, near, far, build, lite, show, drop, pin })
//     at       [x, z] | an object with x and z (read live: a moving piece) | () => [x, z]
//     bounds   [x0, z0, x1, z1] (a piece spread out: its distance is to the nearest point of the box)
//     r        m added round `at` (its size)
//     y        the top of the piece (m, 40): a camera far above it is that much further away
//     near     m: full detail inside this (never under STREAM.minNear: nothing changes right in front of you)
//     far      m: the stand-in inside this (Infinity: never hidden); past it, nothing
//     build()  makes the full detail (heavy: at most STREAM.builds of these a frame, nearest first, more in idle time);
//              left out, the full detail exists already
//     lite()   makes the stand-in (queued like a build); left out, there is none (lite range draws nothing)
//     show(s)  shows state s: "full" | "lite" | "off" (only once what it needs is built)
//     drop()   lets the full detail go (STREAM.keep s after you left it); build() makes it again when you come back
//     pin()    true while the piece must be full whatever the distance (you're riding it, it's yours)
//     fixed    true: its radii don't scale with the quality tier and the render distance
//   e.state ("full" | "lite" | "off", or null before the first show), e.d (m), e.full (state === "full"): a module's own
//   update skips the work of a piece that isn't full. e.remove() unregisters it; e.prebuild() makes its stand-in at once
//   (a big one, inside the module's own install).
//
// The radii scale with the quality tier (STREAM.tierK) and the render distance (view.js VIEW.k: Settings → Graphics and
// the auto lag handler's step), never under STREAM.minNear. A piece leaves a band only past its edge × STREAM.out +
// STREAM.pad (no flicker at the line).
//
// Helpers for the pieces:
//   liteOf(root, o)        a stand-in from root's visible meshes: merged into one lit mesh and one neon mesh (vertex
//                          colours from the materials), optionally clustered (o.cell m) to fewer triangles; in root's
//                          own frame, so it rides along as root's child
//   swap(root, lite)       a show(s) for a piece whose stand-in is root's child: the full meshes are hidden through their
//                          layers (a module's own `visible` switches stay its own), the stand-in shown in lite
//   meta.stream.idle(job)  a time-sliced job (job(ms) → true when done) run in the browser's idle time, with a small slice
//                          in the frame when there is none
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cluster } from "./lod.js";
import { neon, toy } from "./mats.js";
import { VIEW } from "./view.js";
import { breath } from "../engine/breath.js";

export const STREAM = {
  minNear: 45, // m: full detail at least this far out (no pop-in near you)
  out: 1.1, // hysteresis: a piece leaves a band past its edge × out + pad
  pad: 8,
  builds: 1, // heavy builds (build() or lite()) a frame, at most
  idleMs: 5, // ms of idle time an idle callback may use (builds and jobs)
  sliceMs: 1.5, // ms a frame gives the idle jobs when the browser has had no idle time for a while
  keep: 40, // s before a piece's full detail is let go (drop()) once you've left it
  tierK: { 1: 0.65, 2: 0.82, 3: 1 },
  on: true, // false: every piece full (for comparisons: meta.stream.off())
};
const STATES = ["off", "lite", "full"];

export function createStream({ camera, engine }) {
  const items = new Set();
  const queue = new Set(); // entries waiting for a build or a lite
  const jobs = [];
  let k = 1, builds = 0, buildMs = 0, idleAt = performance.now(), idleId = 0, frameNo = 0;
  const cam = new THREE.Vector3();
  const slowest = { ms: 0, id: null };

  function scale() {
    const tier = engine?.tier ?? 3;
    return (STREAM.tierK[tier] ?? 1) * (VIEW.k || 1);
  }
  function distOf(e) {
    let dx, dz;
    if (e.bounds) {
      const [x0, z0, x1, z1] = e.bounds;
      dx = Math.max(x0 - cam.x, 0, cam.x - x1);
      dz = Math.max(z0 - cam.z, 0, cam.z - z1);
    } else {
      const a = typeof e.at === "function" ? e.at() : e.at;
      const x = Array.isArray(a) ? a[0] : a.x, z = Array.isArray(a) ? a[1] : a.z;
      dx = cam.x - x;
      dz = cam.z - z;
    }
    const flat = Math.max(0, Math.hypot(dx, dz) - (e.r ?? 0));
    const up = Math.max(0, cam.y - (e.y ?? 40));
    return up > 0 ? Math.hypot(flat, up) : flat;
  }
  /** The state a piece should be in at distance d (with the band it's in now). */
  function want(e, d) {
    if (!STREAM.on || e.pin?.()) return 2;
    const s = e.fixed ? 1 : k;
    const n = Math.max(STREAM.minNear, e.near * s), f = Math.max(n + 20, e.far * s);
    let w = d < n ? 2 : d < f ? 1 : 0;
    if (e.s === 2 && w < 2 && d < n * STREAM.out + STREAM.pad) w = 2;
    if (e.s >= 1 && w === 0 && d < f * STREAM.out + STREAM.pad) w = 1;
    if (w === 1 && !e.lite) w = 0;
    return w;
  }
  function apply(e, w) {
    if (w === e.s) return;
    e.s = w;
    e.state = STATES[w];
    e.full = w === 2;
    if (w < 2) e.leftAt = performance.now();
    e.show?.(e.state);
  }
  /** Moves a piece toward the state it wants: now if what it needs is built, else queued (it keeps what it shows). */
  function step(e) {
    const w = want(e, e.d);
    e.w = w;
    if (w === 2 && !e.built) {
      queue.add(e);
      if (e.s < 0) apply(e, e.liteBuilt ? 1 : 0); // (first sight: the stand-in or nothing till it's built)
      return;
    }
    if (w === 1 && !e.liteBuilt) {
      if (!e.busy) queue.add(e);
      if (e.s < 0) apply(e, e.built ? 2 : 0);
      return;
    }
    apply(e, w);
    if (w < 2 && e.built && e.drop && e.build && performance.now() - e.leftAt > STREAM.keep * 1000) {
      e.drop();
      e.built = false;
    }
  }
  /** One queued build, the nearest first. Returns false when there was nothing to do. */
  function buildOne() {
    let best = null;
    for (const e of queue) {
      if (!items.has(e) || (e.w === 2 ? e.built : e.w === 1 ? e.liteBuilt || e.busy : true)) {
        queue.delete(e);
        continue;
      }
      if (!best || e.d < best.d) best = e;
    }
    if (!best) return false;
    queue.delete(best);
    const t0 = performance.now();
    try {
      if (best.w === 2) best.build(), (best.built = true);
      else best.lite(), (best.liteBuilt = true);
    } catch (err) {
      console.error(`stream: ${best.id} could not build`, err);
      best.built = best.liteBuilt = true; // (shown as it is, never tried again)
    }
    builds++;
    const ms = performance.now() - t0;
    buildMs += ms;
    if (ms > slowest.ms) (slowest.ms = ms), (slowest.id = best.id);
    if (items.has(best)) (best.s = -2), apply(best, best.w); // (shown again: what it just built takes its place)
    return true;
  }
  function runJobs(until) {
    while (jobs.length && performance.now() < until) {
      const j = jobs[0];
      let done = true;
      try {
        done = j.fn(Math.max(0.5, until - performance.now()));
      } catch (err) {
        console.error(`stream: job ${j.id} stopped`, err);
      }
      if (done) jobs.shift(), j.resolve?.();
      else if (jobs.length > 1) jobs.push(jobs.shift()); // (round robin)
      else break;
    }
  }
  const ric = globalThis.requestIdleCallback ?? null;
  function onIdle(deadline) {
    idleId = 0;
    idleAt = performance.now();
    const until = performance.now() + Math.min(STREAM.idleMs, deadline?.timeRemaining?.() ?? STREAM.idleMs);
    while (performance.now() < until - 2 && queue.size && buildOne());
    runJobs(until);
    if ((queue.size || jobs.length) && ric) idleId = ric(onIdle, { timeout: 1000 });
  }
  const wake = () => {
    if (!idleId && ric && (queue.size || jobs.length)) idleId = ric(onIdle, { timeout: 1000 });
  };

  const api = {
    STREAM,
    /** Registers a piece (see the top of the file); its first state is judged on the next frame. */
    add(spec) {
      const e = Object.assign({ s: -1, w: -1, state: null, full: false, d: Infinity, leftAt: performance.now(), near: 120, far: Infinity }, spec);
      e.built = !spec.build;
      e.liteBuilt = !spec.lite;
      e.remove = () => {
        items.delete(e);
        queue.delete(e);
      };
      e.refresh = () => {
        e.d = distOf(e);
        step(e);
      };
      /** Makes the stand-in now (a big one, inside a module's own install, rather than as a frame's build later). */
      e.prebuild = () => {
        if (e.liteBuilt) return;
        e.lite();
        e.liteBuilt = true;
      };
      /** The same in short steps, a picture between one and the next (engine/breath.js): for a big one while people play. */
      e.ready = async () => {
        if (e.liteBuilt || e.busy) return;
        if (!e.liteSteps) return e.prebuild();
        e.busy = true;
        try {
          for (const steps = e.liteSteps(); !steps.next().done; ) await breath();
          e.liteBuilt = true;
        } finally {
          e.busy = false;
        }
      };
      items.add(e);
      return e;
    },
    /** Every frame (world.js, before the render): each piece's distance and state, one build. */
    update() {
      frameNo++;
      cam.copy(camera.position);
      k = scale();
      for (const e of items) {
        e.d = distOf(e);
        step(e);
      }
      for (let i = 0; i < STREAM.builds && queue.size; i++) if (!buildOne()) break;
      // idle jobs: in idle time; when there's been none for a while (a busy page), a small slice here
      if (jobs.length && (!ric || performance.now() - idleAt > 250)) runJobs(performance.now() + STREAM.sliceMs);
      wake();
    },
    /** A time-sliced job: fn(ms) works for about ms and returns true when it's done. Resolves when it is. */
    idle(fn, id = "job") {
      return new Promise((resolve) => {
        jobs.push({ fn, id, resolve });
        wake();
      });
    },
    /** How many pieces in each state, waiting, built so far (tests, ?debug=1). */
    stats() {
      const n = { full: 0, lite: 0, off: 0, waiting: queue.size, jobs: jobs.length, builds, buildMs: Math.round(buildMs), slowest: { ms: +slowest.ms.toFixed(1), id: slowest.id }, pieces: items.size, k: +k.toFixed(2) };
      for (const e of items) if (e.state) n[e.state]++;
      return n;
    },
    /** Every piece's id, state and distance (the console). */
    list: () => [...items].map((e) => ({ id: e.id, state: e.state, d: Math.round(e.d) })),
    /** Streaming off (every piece full) or back on: for comparisons. */
    off() {
      STREAM.on = false;
    },
    on() {
      STREAM.on = true;
    },
    get frame() {
      return frameNo;
    },
    /** streamObject(this, root, o): a built piece, its stand-in made from it when first needed (modules need no import). */
    object: (root, o) => streamObject(api, root, o),
    liteOf: (root, o) => liteOf(root, o),
    swap: (root, lite) => swap(root, lite),
  };
  return api;
}

// --- the stand-ins -------------------------------------------------------------------------------------------------
const colorOf = (m) => {
  if (m.color?.isColor) return m.color;
  const u = m.uniforms ?? {};
  for (const key of ["uColor", "color", "diffuse", "uCol", "uTint"]) if (u[key]?.value?.isColor) return u[key].value;
  return null;
};
const isNeon = (m) => /^Neon_/i.test(m.name ?? "") || (m.isMeshBasicMaterial && Math.max(m.color.r, m.color.g, m.color.b) > 1.05);
const tmpC = new THREE.Color();
function visibleIn(o, root) {
  for (let p = o; p && p !== root; p = p.parent) if (!p.visible || p.userData.stream) return false; // (a stand-in already there: not itself)
  return true;
}

/**
 * A stand-in for `root`: its visible meshes (instances too, up to o.maxInstances) merged in root's frame into one lit
 * mesh with vertex colours from their materials (a second for the parts drawn from both sides) and one neon mesh (HDR,
 * for the bloom); lines and o.keep(mesh) meshes are kept as they are (shared, one draw each). o.cell: cluster to a grid that
 * fine (m) first (fewer triangles); o.skip(mesh): leave a mesh out; o.minOpacity: fainter see-through parts are left
 * out (0.3); o.tint(material, mesh): a colour of its own for a material (a textured one's); o.fallback: the colour for a
 * material with none (a shader's). Returns a Group (null: nothing to draw).
 */
export function liteOf(root, o) {
  const steps = liteSteps(root, o);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
/** The same a mesh at a time (yields between them): made of what stood there, and how, when it began. */
export function* liteSteps(root, { cell = 0, skip = null, keep = null, tint = null, minOpacity = 0.3, maxInstances = 2048, fallback = "#5d5578", neonGain = 1, rim = undefined, shadows = false, name = "lite" } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const im = new THREE.Matrix4(), from = (o) => new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
  const solid = [], both = [], glow = [], kept = [], todo = [];
  const fb = new THREE.Color(fallback);
  root.traverse((o) => {
    // kept as they are (a sign's lettering, a trim's neon line: one draw each, shared with the full detail)
    if ((o.isMesh || o.isLine) && visibleIn(o, root) && (keep?.(o) || (o.isLine && !skip?.(o)))) return void kept.push([o, from(o)]);
    if (!(o.isMesh && !o.isSkinnedMesh) || !o.geometry?.attributes?.position || !visibleIn(o, root) || skip?.(o)) return;
    if (o.layers.mask === 0 && o.userData.streamMask === undefined) return; // (left out of every camera: not drawn)
    todo.push([o, from(o)]);
  });
  for (const [o, rel] of todo) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = Array.isArray(o.material) && o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    const n = o.isInstancedMesh ? Math.min(o.count, maxInstances) : 1;
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0];
      if (!m || m.visible === false) continue;
      if ((m.transparent && (m.opacity ?? 1) < minOpacity) || m.blending === THREE.AdditiveBlending) continue;
      const glowing = isNeon(m);
      const base = tint?.(m, o) ?? colorOf(m) ?? fb;
      let geo = o.geometry;
      if (groups.length > 1 && geo.index) {
        geo = geo.clone();
        geo.clearGroups();
        geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(gr.start, gr.start + Math.min(gr.count, geo.index.count - gr.start)), 1));
      }
      const one = prepare(geo, base, m.vertexColors ? geo.attributes.color : null, glowing ? neonGain : 1, cell);
      if (!one) continue;
      for (let i = 0; i < n; i++) {
        const g = i === n - 1 ? one : one.clone();
        if (o.isInstancedMesh) {
          o.getMatrixAt(i, im);
          g.applyMatrix4(im.premultiply(rel));
          if (o.instanceColor) {
            o.getColorAt(i, tmpC);
            const c = g.attributes.color.array;
            for (let j = 0; j < c.length; j += 3) (c[j] *= tmpC.r), (c[j + 1] *= tmpC.g), (c[j + 2] *= tmpC.b);
          }
        } else g.applyMatrix4(rel);
        (glowing ? glow : m.side === THREE.DoubleSide ? both : solid).push(g);
      }
      yield;
    }
  }
  if (!solid.length && !both.length && !glow.length && !kept.length) return null;
  const out = new THREE.Group();
  out.name = name;
  out.userData.stream = true;
  for (const [list, mat] of [
    [solid, toy(undefined, { vertexColors: true, rough: 0.6, rimStrength: 0.22, rim, name: "Lite" })],
    [both, toy(undefined, { vertexColors: true, rough: 0.6, rimStrength: 0.22, rim, side: THREE.DoubleSide, name: "Lite2" })], // (parts drawn from both sides)
    [glow, neon("#ffffff", 1, { vertexColors: true, name: "lite" })],
  ]) {
    if (!list.length) continue;
    const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
    for (const g of list) if (g !== geo) g.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${name}-${list === glow ? "neon" : "solid"}`;
    mesh.castShadow = shadows && list === solid;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    out.add(mesh);
    yield;
  }
  for (const [o, rel] of kept) {
    const c = new o.constructor(o.geometry, o.material);
    c.matrixAutoUpdate = false;
    c.matrix.copy(rel);
    c.renderOrder = o.renderOrder;
    out.add(c);
  }
  return out;
}
/** position, normal and color only (indexed), coloured `base` (× its own vertex colours), clustered when cell > 0. */
function prepare(src, base, vcol, gain, cell) {
  let g = new THREE.BufferGeometry();
  const count = src.attributes.position.count, coarse = cell > 0 && count > 24, own1 = (a) => (coarse ? a : a.clone()); // (made coarse, its own numbers are only read)
  g.setAttribute("position", own1(src.attributes.position));
  if (src.attributes.normal) g.setAttribute("normal", own1(src.attributes.normal));
  else g.computeVertexNormals();
  if (src.index) g.setIndex(own1(src.index));
  let own = vcol?.count === count ? vcol : null;
  if (coarse) {
    if (own) g.setAttribute("color", own); // (its own colours, averaged where its corners are)
    const c = cluster(g, cell);
    if (c.index.length < 3) return null;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(c.pos, 3));
    cg.setAttribute("normal", new THREE.Float32BufferAttribute(c.nor, 3));
    cg.setIndex(c.index);
    if (own) own = new THREE.Float32BufferAttribute(c.col, 3);
    g.dispose();
    g = cg;
  } else if (!g.index) {
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  const r = base.r * gain, gg = base.g * gain, b = base.b * gain;
  for (let i = 0; i < n; i++) (col[i * 3] = own ? r * own.getX(i) : r), (col[i * 3 + 1] = own ? gg * own.getY(i) : gg), (col[i * 3 + 2] = own ? b * own.getZ(i) : b);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * show(s) for a piece whose stand-in (lite, may be null) is root's child: in "full" root's own meshes draw and the
 * stand-in hides; in "lite" and "off" root's meshes are left out of every camera (their layers), the stand-in shows in
 * "lite". A module's own visible switches inside root keep working. lite can be set later: show.lite = group.
 */
export function swap(root, lite = null) {
  const show = (s) => {
    const full = s === "full";
    root.traverse((o) => {
      if (o.userData.stream) return;
      for (let p = o.parent; p && p !== root; p = p.parent) if (p.userData.stream) return;
      if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
      if (full) {
        if (o.userData.streamMask !== undefined) (o.layers.mask = o.userData.streamMask), delete o.userData.streamMask;
      } else if (o.userData.streamMask === undefined) (o.userData.streamMask = o.layers.mask), (o.layers.mask = 0);
    });
    if (show.lite) show.lite.visible = s === "lite";
  };
  show.lite = lite;
  return show;
}

const shared = new Map(); // share key → a stand-in made once (copies share its geometry)
/**
 * A piece whose full detail is root (already built) and whose stand-in is made from it when first needed. o.share: a
 * key for copies of one model (every jet ski of a colour): the stand-in is made once and its copies share it.
 */
export function streamObject(stream, root, { id, at = root.position, near = 70, far = 300, r = 0, y, cell = 0, pin, skip, fixed, bounds, share = null } = {}) {
  const show = swap(root);
  function* liteBy() {
    let l = share && shared.get(share);
    if (l) l = l.clone();
    else {
      l = yield* liteSteps(root, { cell, skip });
      if (share && l) shared.set(share, l.clone());
    }
    if (l) (l.visible = false), root.add(l); // (shown by show(), next)
    show.lite = l;
  }
  return stream.add({
    id,
    at,
    bounds,
    r,
    y,
    near,
    far,
    pin,
    fixed,
    lite: () => {
      for (const steps = liteBy(); !steps.next().done; );
    },
    liteSteps: liteBy,
    show,
  });
}
