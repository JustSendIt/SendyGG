// The editor's aerial view (editor.js): while you edit a world the camera eases up over it and frames the whole of it,
// from its real bounds (every island, piece, character and the spawn), into the part of the screen the editor's panel
// leaves free; looking north and down at about 60°, so walls still show their faces. It's drawn simply: no fog, no
// plants, every room's roof off, each piece's footprint outlined over everything, and the named pieces' names. Drag to
// pan (the ground stays under your finger), the wheel or a pinch zooms where you point, WASD or the arrows pan too, and
// reset() goes back to the whole world. Leaving it eases back to the follow camera behind your Sendling.
//
//   worldBounds(doc) → { x0, x1, z0, z1, y1 }          (pure: what has to be in view)
//   frameView(bounds, { aspect, fov, free }) → { x, y, z, dir, dist }   (pure: where the camera goes to see all of it)
//   freeSpot(colliders, { x, y, z }) → { x, y, z } | null    (the nearest place a Sendling fits, from where it was)
//   const ov = createOverview({ meta, kit, freeRect }); ov.open(); ov.update(dt) each frame; await ov.close()
import * as THREE from "three";
import { sizeOf } from "./catalogue.js";
import { FOCUS, fade, red } from "./fade.js";
import { smoothT as smooth } from "../helpers.js";

const D2R = Math.PI / 180;
export const PITCH = 1.05; // radians below the horizon
export const FULL = { x0: -1, x1: 1, y0: -1, y1: 1 }; // the whole screen, in NDC
const EASE = 0.85; // s up into the overview, and back down
const FOV = 55; // the overview's own (the follow camera's widens and narrows: a blast-off's kick, nitro)
const BODY = { r: 0.42, h: 1.75 };

/** A piece's footprint corners on the ground, turned and sized as it stands. */
export function footprint(o, pad = 0) {
  const [w, d] = o.kind ? sizeOf(o.kind, o.ref) : [1.6, 1.6];
  const hw = (w / 2) * (o.s ?? 1) + pad, hd = (d / 2) * (o.s ?? 1) + pad, a = (o.ry ?? 0) * D2R, c = Math.cos(a), s = Math.sin(a);
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => [o.x + lx * c + lz * s, o.z - lx * s + lz * c]);
}

/** Everything in a world that has to be in view: its islands, its pieces (footprints and heights), characters, spawn. */
export function worldBounds(doc) {
  const b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, y1: 2 };
  const take = (x, z) => ((b.x0 = Math.min(b.x0, x)), (b.x1 = Math.max(b.x1, x)), (b.z0 = Math.min(b.z0, z)), (b.z1 = Math.max(b.z1, z)));
  for (const i of doc.islands ?? []) take(i.x - i.r, i.z - i.r), take(i.x + i.r, i.z + i.r);
  for (const o of doc.objects ?? []) {
    for (const [x, z] of footprint(o)) take(x, z);
    b.y1 = Math.max(b.y1, (o.y ?? 0) + sizeOf(o.kind, o.ref)[2] * (o.s ?? 1));
  }
  for (const n of doc.npcs ?? []) take(n.x - 1, n.z - 1), take(n.x + 1, n.z + 1);
  if (doc.spawn) take(doc.spawn.x - 3, doc.spawn.z - 3), take(doc.spawn.x + 3, doc.spawn.z + 3);
  if (!Number.isFinite(b.x0)) Object.assign(b, { x0: -20, x1: 20, z0: -20, z1: 20 });
  return b;
}
/** The 8 corners of the bounds' box, ground to the tallest top. */
export const cornersOf = (b) => [b.x0, b.x1].flatMap((x) => [0, b.y1].flatMap((y) => [b.z0, b.z1].map((z) => new THREE.Vector3(x, y, z))));

/**
 * Where the camera goes to see every corner of `b` inside `free` (NDC, less `margin`), looking north and `pitch` down.
 * → { x, y, z, dir: { x, y, z }, dist } (dist: from the bounds' middle on the ground, along the view)
 */
export function frameView(b, { aspect = 16 / 9, fov = 55, pitch = PITCH, free = FULL, margin = 0.05 } = {}) {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.5, 1e6);
  const dir = new THREE.Vector3(0, -Math.sin(pitch), -Math.cos(pitch));
  const right = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch));
  const pts = cornersOf(b), v = new THREE.Vector3(), mid = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  const fx0 = free.x0 + margin, fx1 = free.x1 - margin, fy0 = free.y0 + margin, fy1 = free.y1 - margin;
  const fcx = (fx0 + fx1) / 2, fcy = (fy0 + fy1) / 2, fw = Math.max(0.05, fx1 - fx0), fh = Math.max(0.05, fy1 - fy0);
  const tanY = Math.tan((fov * D2R) / 2), tanX = tanY * aspect;
  // (the camera's sideways and upward shifts in screen units, so they hold as the distance changes)
  let dist = Math.hypot(b.x1 - b.x0, b.z1 - b.z0, b.y1) * 2 + 20, sa = 0, su = 0;
  const place = () => {
    cam.position.copy(mid).addScaledVector(dir, -dist).addScaledVector(right, sa * dist * tanX).addScaledVector(up, su * dist * tanY);
    cam.lookAt(v.copy(cam.position).add(dir));
    cam.updateMatrixWorld();
  };
  const measure = () => {
    place();
    const e = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const p of pts) {
      v.copy(p).project(cam);
      e.x0 = Math.min(e.x0, v.x), e.x1 = Math.max(e.x1, v.x), e.y0 = Math.min(e.y0, v.y), e.y1 = Math.max(e.y1, v.y);
    }
    return e;
  };
  for (let i = 0; i < 80; i++) {
    const e = measure();
    const k = Math.max((e.x1 - e.x0) / fw, (e.y1 - e.y0) / fh);
    const ox = (e.x0 + e.x1) / 2 - fcx, oy = (e.y0 + e.y1) / 2 - fcy;
    sa += ox;
    su += oy;
    dist *= 1 + (k - 1) * 0.85;
    if (Math.abs(k - 1) < 0.002 && Math.abs(ox) < 0.002 && Math.abs(oy) < 0.002) break;
  }
  // (and never short of it: a little further back until every corner is in)
  for (let i = 0; i < 60; i++) {
    const e = measure();
    if (e.x0 >= fx0 && e.x1 <= fx1 && e.y0 >= fy0 && e.y1 <= fy1) break;
    dist *= 1.02;
  }
  place();
  return { x: cam.position.x, y: cam.position.y, z: cam.position.z, dir: { x: dir.x, y: dir.y, z: dir.z }, dist };
}

/** The nearest place (rings out to `max` m) a Sendling stands free from `at`: ground under it, no wall through it. */
export function freeSpot(colliders, at, { max = 40 } = {}) {
  const fits = (x, z) => {
    const g = colliders.ground(x, z, at.y + 0.3);
    if (!(g > -Infinity)) return null;
    return colliders.push({ x, z }, BODY.r, g, g + BODY.h) ? null : g;
  };
  const g0 = fits(at.x, at.z);
  if (g0 !== null) return { x: at.x, y: g0, z: at.z };
  for (let d = 0.5; d <= max; d += 0.5) {
    const n = Math.max(8, Math.round((2 * Math.PI * d) / 0.5));
    for (let i = 0; i < n; i++) {
      const x = at.x + Math.sin((i / n) * 2 * Math.PI) * d, z = at.z + Math.cos((i / n) * 2 * Math.PI) * d;
      const g = fits(x, z);
      if (g !== null) return { x, y: g, z };
    }
  }
  return null;
}

/** The live overview: the camera, the footprints and names, the ghost while you place, pan and zoom. */
export function createOverview({ meta, kit, freeRect = () => FULL }) {
  const { camera, scene, controls } = meta;
  const canvas = meta.engine.renderer.domElement;
  const html = document.documentElement;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let mode = "off"; // off | in | on | out
  let t = 0, home = null, goal = null, atHome = true, onDone = null;
  const from = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  const pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  const tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const keys = new Set();
  let fogWas = null;

  // --- what's drawn over the world ----------------------------------------------------------------------------------
  const accent = new THREE.Color(kit.doc.theme.accent);
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }));
  lines.renderOrder = 998;
  lines.name = "kit-overview-footprints";
  lines.frustumCulled = false;
  // the ghost: a footprint (and the piece itself, see-through, while you place one), red where it can't go
  const OK = new THREE.Color("#ffffff"), BAD = new THREE.Color("#ff3b3b");
  const ghostMat = new THREE.MeshBasicMaterial({ color: OK, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const edgeMat = new THREE.LineBasicMaterial({ color: OK, depthTest: false, depthWrite: false, transparent: true });
  const ghost = new THREE.Group();
  ghost.name = "kit-overview-ghost";
  const foot = new THREE.Group();
  const ghostFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), ghostMat);
  const ghostEdge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, z]) => new THREE.Vector3(x, 0, z))), edgeMat);
  ghostFill.renderOrder = ghostEdge.renderOrder = 999;
  foot.add(ghostFill, ghostEdge);
  foot.position.y = 0.15;
  let grid = null, body = null, bad = false;
  ghost.add(foot);
  ghost.visible = false;
  /** The piece itself in the ghost (see-through, one colour), or none. */
  function setBody(m) {
    if (m === body) return;
    if (body) ghost.remove(body);
    body = m ?? null;
    if (!body) return;
    fade(body, FOCUS); // (the real piece, see-through: what you're about to place)
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.raycast = () => {}; // (never picked)
    });
    ghost.add(body);
  }
  const names = [];
  function drawFootprints(doc, sel = null) {
    const pts = [];
    for (const o of doc.objects) {
      if (sel?.type === "piece" && sel.id === o.id) continue; // (the selected one is the ghost's)
      const c = footprint(o, 0.15), y = (o.y ?? 0) + 0.12;
      for (let i = 0; i < 4; i++) pts.push(c[i][0], y, c[i][1], c[(i + 1) % 4][0], y, c[(i + 1) % 4][1]);
    }
    for (const n of doc.npcs) {
      if (sel?.type === "npc" && sel.id === n.id) continue;
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
        pts.push(n.x + Math.sin(a0) * 0.9, 0.12, n.z + Math.cos(a0) * 0.9, n.x + Math.sin(a1) * 0.9, 0.12, n.z + Math.cos(a1) * 0.9);
      }
    }
    lines.geometry.dispose();
    lines.geometry = new THREE.BufferGeometry();
    lines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    // the names: a piece someone named (not the props), over its middle
    for (const n of names.splice(0)) n.remove();
    for (const o of doc.objects) {
      if (!o.label || o.kind === "prop") continue;
      const tag = document.createElement("div");
      tag.className = "meta-nameplate kit-ov-label";
      tag.style.setProperty("--fam", doc.theme.accent);
      tag.append(Object.assign(document.createElement("b"), { textContent: o.label }));
      names.push(meta.labels.add({ anchor: new THREE.Vector3(o.x, (o.y ?? 0) + 2, o.z), el: tag, far: 1e5, priority: 1 }));
    }
  }
  /**
   * The ghost: a footprint at (x, z), turned, with the half-metre grid it snaps to round it; `body` the piece itself
   * (see-through: what you're placing), null for none, undefined to keep; `no` it can't go there (red).
   */
  function showGhost(o, at = null, { body: b, no = false } = {}) {
    if (!o) return void (ghost.visible = false);
    const [w, d] = o.kind ? sizeOf(o.kind, o.ref) : [1.8, 1.8];
    const s = o.s ?? 1;
    foot.scale.set(Math.max(0.6, w * s), 1, Math.max(0.6, d * s));
    ghost.rotation.y = (o.ry ?? 0) * D2R;
    ghost.position.set(at?.x ?? o.x, o.y ?? 0, at?.z ?? o.z);
    if (b !== undefined) setBody(b);
    if (body) body.scale.setScalar(s), red(body, no);
    bad = no;
    for (const m of [ghostMat, edgeMat]) m.color.copy(no ? BAD : OK);
    ghostMat.opacity = no ? 0.34 : 0.22;
    ghost.visible = true;
    const size = Math.ceil(Math.max(w, d) * s + 6);
    if (grid?.userData.size !== size) {
      if (grid) (scene.remove(grid), grid.geometry.dispose(), grid.material.dispose());
      grid = new THREE.GridHelper(size, size * 2, "#ffffff", "#ffffff");
      grid.material.transparent = true;
      grid.material.opacity = 0.16;
      grid.material.depthTest = false;
      grid.renderOrder = 997;
      grid.userData.size = size;
      grid.name = "kit-overview-grid";
      scene.add(grid);
    }
    grid.position.set(Math.round(ghost.position.x * 2) / 2, ghost.position.y + 0.13, Math.round(ghost.position.z * 2) / 2);
    grid.visible = true;
  }
  const hideGhost = () => ((ghost.visible = false), grid && (grid.visible = false));

  // --- framing ------------------------------------------------------------------------------------------------------
  let last = null; // the latest framing: { free, bounds, y } (for tests)
  function homeView() {
    const free = freeRect(), bounds = worldBounds(kit.doc);
    const f = frameView(bounds, { aspect: camera.aspect, fov: FOV, free });
    last = { free, bounds, y: f.y };
    const p = new THREE.Vector3(f.x, f.y, f.z);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, tmpP.set(f.x + f.dir.x, f.y + f.dir.y, f.z + f.dir.z), Y));
    return { p, q, h: f.y };
  }
  /** Eases the view to `to` ({ p, q }). */
  function easeTo(to) {
    if (mode === "off" || mode === "out") return;
    goal = to;
    if (reduced()) return void (pose.p.copy(to.p), pose.q.copy(to.q), (mode = "on"));
    from.p.copy(pose.p);
    from.q.copy(pose.q);
    mode = "in";
    t = 0;
  }
  /** Eases to the whole world again (or to a new framing: the panel folded, the window resized). */
  function reset() {
    home = homeView();
    atHome = true;
    easeTo(home);
  }
  /** Eases in over (x, z): from about `h` m up, the same way round, in the middle of the free part of the screen. */
  function focus(x, z, h = 40) {
    const f = freeRect(), d = h / Math.sin(PITCH), tanY = Math.tan((FOV * D2R) / 2), tanX = tanY * camera.aspect;
    const p = new THREE.Vector3(x, 0, z).addScaledVector(new THREE.Vector3(0, -Math.sin(PITCH), -Math.cos(PITCH)), -d);
    // (the free part's middle, not the screen's: the panel covers the rest)
    p.x -= ((f.x0 + f.x1) / 2) * d * tanX;
    p.addScaledVector(new THREE.Vector3(0, Math.cos(PITCH), -Math.sin(PITCH)), -((f.y0 + f.y1) / 2) * d * tanY);
    atHome = false;
    easeTo({ p, q: (home ?? homeView()).q.clone() });
  }

  // --- the ground under a point on the screen -----------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(Y, 0), hit = new THREE.Vector3();
  /** Where (clientX, clientY) meets the ground (y 0, or `y`), seen from the overview's camera now. */
  function groundAt(cx, cy, y = 0) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    lens();
    ray.setFromCamera(ndc, camera);
    plane.constant = -y;
    return ray.ray.intersectPlane(plane, hit) ? hit.clone() : null;
  }
  /** The ray under (clientX, clientY), for picking what's there. */
  function rayAt(cx, cy) {
    groundAt(cx, cy);
    return ray;
  }
  /** Pan: the ground point `a` comes under (clientX, clientY). */
  function panTo(a, cx, cy) {
    const h = groundAt(cx, cy);
    if (!h) return;
    pose.p.x += a.x - h.x;
    pose.p.z += a.z - h.z;
    atHome = false;
  }
  /** Zoom by `k` (< 1 nearer) towards the ground under (clientX, clientY). */
  function zoomAt(k, cx, cy) {
    const g = groundAt(cx, cy);
    if (!g) return;
    const lo = 10, hi = Math.max(60, (home?.h ?? 200) * 1.6);
    const ny = Math.min(hi, Math.max(lo, g.y + (pose.p.y - g.y) * k));
    const kk = (ny - g.y) / (pose.p.y - g.y || 1);
    pose.p.sub(g).multiplyScalar(kk).add(g);
    atHome = false;
  }

  const onKey = (e) => {
    const f = document.activeElement;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(f?.tagName ?? "")) return;
    const code = e.code;
    if (!["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) return;
    if (e.type === "keydown") keys.add(code);
    else keys.delete(code);
  };
  const onBlur = () => keys.clear();

  // --- in and out ---------------------------------------------------------------------------------------------------
  function open() {
    if (mode === "on" || mode === "in") return;
    from.p.copy(camera.position);
    from.q.copy(camera.quaternion);
    pose.p.copy(from.p);
    pose.q.copy(from.q);
    html.classList.add("kit-overview"); // (first: it changes what the panel covers)
    home = goal = homeView();
    atHome = true;
    mode = reduced() ? "on" : "in";
    t = 0;
    if (mode === "on") pose.p.copy(home.p), pose.q.copy(home.q);
    controls.hold("kit-overview");
    kit.root.add(lines, ghost);
    drawFootprints(kit.doc);
    kit.overview = api;
    addEventListener("keydown", onKey, true);
    addEventListener("keyup", onKey, true);
    addEventListener("blur", onBlur);
  }
  /** Back down to the follow camera; resolves when it's there. */
  function close() {
    if (mode === "off") return Promise.resolve();
    from.p.copy(pose.p);
    from.q.copy(pose.q);
    mode = "out";
    t = reduced() ? 1 : 0;
    hideGhost();
    kit.root.remove(lines);
    for (const n of names.splice(0)) n.remove();
    removeEventListener("keydown", onKey, true);
    removeEventListener("keyup", onKey, true);
    removeEventListener("blur", onBlur);
    keys.clear();
    return new Promise((res) => (onDone = res));
  }
  function finish() {
    mode = "off";
    kit.root.remove(ghost);
    if (grid) (scene.remove(grid), grid.geometry.dispose(), grid.material.dispose(), (grid = null));
    lines.geometry.dispose();
    html.classList.remove("kit-overview");
    controls.release("kit-overview");
    if (kit.overview === api) kit.overview = null;
    if (fogWas !== null && scene.fog) scene.fog.density = fogWas;
    fogWas = null;
    onDone?.();
    onDone = null;
  }

  /** The overview's camera: where it is, which way, its field of view. */
  function lens() {
    camera.position.copy(pose.p);
    camera.quaternion.copy(pose.q);
    if (camera.fov !== FOV) (camera.fov = FOV), camera.updateProjectionMatrix();
    camera.updateMatrixWorld(); // (the names, the sky and the rest after this frame's land update project with it)
  }
  /** Every frame, after the follow camera has had its turn (install.js update): the overview's camera instead. */
  function update(dt) {
    if (mode === "off") return;
    // the follow camera's view this frame: where "out" eases down to
    const followP = tmpP.copy(camera.position), followQ = tmpQ.copy(camera.quaternion);
    if (mode === "in") {
      t = Math.min(1, t + dt / EASE);
      const k = smooth(t);
      pose.p.lerpVectors(from.p, goal.p, k);
      pose.q.slerpQuaternions(from.q, goal.q, k);
      if (t >= 1) mode = "on";
    } else if (mode === "on" && keys.size) {
      const sp = Math.max(20, pose.p.y) * 0.9 * dt;
      const dx = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const dz = (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
      pose.p.x += dx * sp;
      pose.p.z += dz * sp;
      atHome = false;
    }
    if (mode === "out") {
      t = Math.min(1, t + dt / EASE);
      const k = smooth(t);
      camera.position.lerpVectors(from.p, followP, k);
      camera.quaternion.slerpQuaternions(from.q, followQ, k);
      camera.updateMatrixWorld();
      if (t >= 1) finish();
      return;
    }
    lens();
    // no fog from up here (the day's fog comes back when you leave)
    if (scene.fog && "density" in scene.fog) {
      if (fogWas === null || scene.fog.density !== 0.00008) fogWas = scene.fog.density;
      scene.fog.density = 0.00008;
    }
  }

  const api = {
    open,
    close,
    update,
    reset,
    focus,
    groundAt,
    rayAt,
    panTo,
    zoomAt,
    showGhost,
    hideGhost,
    redraw: (doc, sel) => mode !== "off" && mode !== "out" && drawFootprints(doc, sel),
    get on() {
      return mode !== "off";
    },
    get busy() {
      return mode === "in" || mode === "out";
    },
    get atHome() {
      return atHome;
    },
    get height() {
      return pose.p.y;
    },
    get framing() {
      return last;
    },
    /** What the ghost shows now: { on, body, no } (for tests). */
    get ghost() {
      return { on: ghost.visible, body: Boolean(body), no: bad };
    },
  };
  return api;
}
