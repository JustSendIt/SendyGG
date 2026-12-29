// Flags on the Send Moon (UNIVERSE.md §4 "The Holo Moon"): stand on the moon's top and the 🚩 pill plants your flag
// there, with your name, your Send ID and the day you first came to the moon; it stays (the server keeps it,
// game/meta/moonflags.mjs, where it last saw you), and everyone who comes sees it. One flag per Send ID: plant again and
// it moves. Guests are told they can sign up free to plant one. The rules and the words are moonflag-site.js, shared
// with the server.
//
// No air and next to no weight up here, so a flag behaves as one would in zero gravity: its cloth is held out by a top
// rod (nothing to fly it, nothing to make it hang), it never flaps on its own, and when you (or anyone) brush it the pole
// springs over and back and the cloth takes the push: it keeps that shape and only settles slowly, ripples running along
// it only while the pole is moving. Reduced motion keeps them still.
//
// However many there are, they cost three draw calls: the poles and rods, the caps and the cloths are instanced, and
// the nearest LABELS cloths carry their words from one shared atlas (the rest wear the plain flag, cell 0).
//
//   const flags = createMoonFlags({ meta, moon: sky.json's moon });   flags.update(dt, t, reduced, pose, inClub)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toast } from "../ui.js";
import { PAL, neon, toy } from "./mats.js";
import { toMoon } from "./moonorbit.js";
import { FLAG, flagLines, onTop, topY } from "./moonflag-site.js";

const CELL_W = 256, CELL_H = 160, COLS = 8, ROWS = 12; // the words' atlas: 2048 × 1920, 96 cells (cell 0: the plain flag)
const LABELS = COLS * ROWS - 1;
const K = 1.6; // the pole's spring (rad/s² per rad): a slow sway, about 5 s a swing
const DAMP = 0.25; // its give, per s: no air, so a push swings on a while and settles slowly
const SETTLE = 0.08; // the cloth's shape (the push it took) relaxes this much a second: it keeps it, and slowly lets go
const TILT_MAX = 0.5;
const REACH = 1.3; // m from the pole that a body brushes it
const GRID = 4; // m: the buckets a brush is looked up in

/** One cell of the atlas: white, acid-green bands top and bottom, the name, the Send ID, the first visit (ink on white). */
function drawCell(g, cell, f) {
  const x0 = (cell % COLS) * CELL_W, y0 = Math.floor(cell / COLS) * CELL_H, s = CELL_W / 512;
  g.save();
  g.translate(x0, y0);
  g.scale(s, s);
  g.beginPath();
  g.rect(0, 0, 512, 320);
  g.clip();
  g.fillStyle = PAL.white;
  g.fillRect(0, 0, 512, 320);
  g.fillStyle = PAL.acid;
  g.fillRect(0, 0, 512, 46);
  g.fillRect(0, 274, 512, 46);
  g.fillStyle = PAL.ink;
  g.fillRect(0, 46, 512, 5);
  g.fillRect(0, 269, 512, 5);
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (!f) {
    g.font = `64px ${fonts().disp}`;
    g.fillText("SEND", 256, 160);
  } else {
    const L = flagLines(f), { disp, body } = fonts();
    let px = 62;
    g.font = `${px}px ${disp}`;
    while (g.measureText(L.name).width > 470 && px > 26) g.font = `${(px -= 2)}px ${disp}`;
    g.fillText(L.name, 256, L.id ? 118 : 138);
    if (L.id) {
      g.font = `700 36px ${body}`;
      g.fillStyle = "#3f4f00";
      g.fillText(L.id, 256, 180);
    }
    g.font = `700 28px ${body}`;
    g.fillStyle = PAL.ink;
    g.fillText(L.first, 256, L.id ? 230 : 214);
  }
  g.restore();
}
let FONTS = null;
function fonts() {
  if (!FONTS) {
    const css = getComputedStyle(document.documentElement);
    FONTS = { disp: css.getPropertyValue("--font-disp").trim() || "Impact, sans-serif", body: css.getPropertyValue("--font-body").trim() || "system-ui, sans-serif" };
  }
  return FONTS;
}

/** The cloths: hung from the top rod at x 0..w, its words from the atlas cell in aCell; aWave = (ripple, its phase, the push it keeps). */
function clothMaterial(map) {
  const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, color: new THREE.Color(0.92, 0.92, 0.92) });
  const top = FLAG.pole - 0.06;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aCell;\nattribute vec3 aWave;\nvarying vec2 vCell;\nvarying vec2 vCloth;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float fx = clamp(position.x / ${FLAG.w.toFixed(3)}, 0.0, 1.0), fy = clamp((${top.toFixed(3)} - position.y) / ${FLAG.h.toFixed(3)}, 0.0, 1.0);
        transformed.z += aWave.x * fx * sin(position.x * 5.5 - aWave.y + fy * 1.3) + aWave.z * fx * fx;
        vCell = aCell;
        vCloth = uv;`,
      );
    // its words, from its cell; the back reads the right way round too (the bands are the same both ways)
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCell;\nvarying vec2 vCloth;")
      .replace(
        "#include <map_fragment>",
        `vec2 lu = clamp(gl_FrontFacing ? vCloth : vec2(1.0 - vCloth.x, vCloth.y), 0.01, 0.99);
        vec4 sampledDiffuseColor = texture2D(map, vCell + lu * vec2(${(1 / COLS).toFixed(6)}, ${(CELL_H / (ROWS * CELL_H)).toFixed(6)}));
        diffuseColor *= sampledDiffuseColor;`,
      );
  };
  m.customProgramCacheKey = () => "moonFlagCloth";
  return m;
}

/**
 * @param o.meta  the world's API (world.js)
 * @param o.moon  sky.json's moon ({ r, walk, … })
 */
export function createMoonFlags({ meta, moon }) {
  const { scene, camera, player } = meta;
  const R = moon.r, N = FLAG.max;
  const root = new THREE.Group();
  root.name = "moonFlags";
  scene.add(root);
  const pole = new THREE.CylinderGeometry(0.035, 0.045, FLAG.pole, 8).translate(0, FLAG.pole / 2, 0);
  const rod = new THREE.CylinderGeometry(0.025, 0.025, FLAG.w + 0.08, 6).rotateZ(Math.PI / 2).translate(FLAG.w / 2, FLAG.pole - 0.03, 0);
  const poles = new THREE.InstancedMesh(mergeGeometries([pole.toNonIndexed(), rod.toNonIndexed()]), toy(PAL.white, { rough: 0.35, rim: PAL.acid, rimStrength: 0.35 }), N);
  const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8).translate(0, FLAG.pole + 0.02, 0), neon(PAL.acid, 2.2), N);
  const clothGeo = new THREE.PlaneGeometry(FLAG.w, FLAG.h, 16, 6).translate(FLAG.w / 2, FLAG.pole - 0.06 - FLAG.h / 2, 0);
  const aCell = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
  const aWave = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  clothGeo.setAttribute("aCell", aCell);
  clothGeo.setAttribute("aWave", aWave);
  const atlas = document.createElement("canvas");
  atlas.width = COLS * CELL_W;
  atlas.height = ROWS * CELL_H;
  const ag = atlas.getContext("2d");
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false; // (no mips: a far cell would bleed into its neighbours)
  tex.minFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  drawCell(ag, 0, null);
  const cloths = new THREE.InstancedMesh(clothGeo, clothMaterial(tex), N);
  cloths.name = "moonFlagCloths";
  poles.name = "moonFlagPoles";
  caps.name = "moonFlagCaps";
  for (const m of [poles, caps, cloths]) (m.count = 0), (m.frustumCulled = false), root.add(m);

  // the flags, by index: f (as the server sent it), where it stands, its sway (pole tilt + velocity, the cloth's shape)
  let F = [];
  const byId = new Map();
  const S = { tx: new Float32Array(N), tz: new Float32Array(N), vx: new Float32Array(N), vz: new Float32Array(N), amp: new Float32Array(N), ph: new Float32Array(N), bend: new Float32Array(N), awake: new Uint8Array(N) };
  const cellOf = new Map(); // Send ID → its atlas cell (the nearest LABELS)
  let grid = new Map();
  const m4 = new THREE.Matrix4(), qT = new THREE.Quaternion(), qF = new THREE.Quaternion(), ax = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3();
  function place(i) {
    const f = F[i], a = Math.hypot(S.tx[i], S.tz[i]);
    if (a > 1e-5) qT.setFromAxisAngle(ax.set(S.tz[i] / a, 0, -S.tx[i] / a), a);
    else qT.identity();
    qF.setFromAxisAngle(Y, f.ry + Math.PI); // (its face toward whoever planted it, who stood behind it facing ry)
    m4.compose(at.set(f.x, f.y, f.z), qT.multiply(qF), one);
    poles.setMatrixAt(i, m4);
    caps.setMatrixAt(i, m4);
    cloths.setMatrixAt(i, m4);
    aWave.setXYZ(i, S.amp[i], S.ph[i], S.bend[i]);
  }
  function setCell(i) {
    const c = cellOf.get(F[i].id) ?? 0;
    aCell.setXY(i, (c % COLS) / COLS, 1 - (Math.floor(c / COLS) + 1) / ROWS);
  }
  /** The whole list again (from the server), keeping the sway of the flags that stayed put. */
  function setAll(list, fresh = null) {
    const old = new Map(F.map((f, i) => [f.id, { f, i, s: [S.tx[i], S.tz[i], S.vx[i], S.vz[i], S.amp[i], S.ph[i], S.bend[i], S.awake[i]] }]));
    F = list.slice(0, N).map((f) => ({ ...f, y: topY(moon, f.x, f.z) - 0.15, nx: -Math.sin(f.ry), nz: -Math.cos(f.ry) }));
    byId.clear();
    grid = new Map();
    F.forEach((f, i) => {
      byId.set(f.id, i);
      const k = `${Math.floor(f.x / GRID)},${Math.floor(f.z / GRID)}`;
      (grid.get(k) ?? grid.set(k, []).get(k)).push(i);
      const o = old.get(f.id), same = o && o.f.x === f.x && o.f.z === f.z && o.f.ry === f.ry;
      [S.tx[i], S.tz[i], S.vx[i], S.vz[i], S.amp[i], S.ph[i], S.bend[i], S.awake[i]] = same ? o.s : [0, 0, 0, 0, 0, Math.random() * 6, 0, 0];
      if (o && o.f.name !== f.name) cellOf.delete(f.id); // (its words changed: drawn again)
      if (f.id === fresh) kick(i, 0.45); // a fresh plant: it wobbles as it goes in
      place(i);
      setCell(i);
    });
    for (const id of cellOf.keys()) if (!byId.has(id)) cellOf.delete(id);
    poles.count = caps.count = cloths.count = F.length;
    labelAt = 0;
    flush(true);
  }
  function kick(i, k) {
    const a = Math.random() * Math.PI * 2;
    S.vx[i] += Math.cos(a) * k;
    S.vz[i] += Math.sin(a) * k;
    S.amp[i] = Math.min(0.3, S.amp[i] + k * 0.4);
    S.awake[i] = 1;
  }
  function flush(all = false) {
    poles.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = cloths.instanceMatrix.needsUpdate = true;
    aWave.needsUpdate = true;
    if (all) aCell.needsUpdate = true;
  }
  /** Words on the nearest LABELS cloths (cells handed out again as you walk; only new ones drawn). */
  let labelAt = 0;
  function label(lx, lz) {
    const near = F.map((f, i) => [i, (f.x - lx) ** 2 + (f.z - lz) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, LABELS).map(([i]) => F[i].id);
    const want = new Set(near);
    const free = [];
    for (let c = 1; c <= LABELS; c++) free.push(c);
    for (const [id, c] of cellOf) if (!want.has(id)) cellOf.delete(id);
    const used = new Set(cellOf.values());
    const spare = free.filter((c) => !used.has(c));
    let drew = false;
    for (const id of near) {
      if (cellOf.has(id)) continue;
      const c = spare.shift();
      if (!c) break;
      cellOf.set(id, c);
      drawCell(ag, c, F[byId.get(id)]);
      drew = true;
    }
    F.forEach((_, i) => setCell(i));
    aCell.needsUpdate = true;
    if (drew) tex.needsUpdate = true;
  }

  // --- the server's word -----------------------------------------------------------------------------------------
  let fetchedAt = -Infinity, near = false;
  const link = () => window.metaSocial?.link;
  const ask = () => link()?.state === "open" && link().send({ t: "moonFlag", op: "list" });
  const offMsg = meta.bus.on("worldMsg", (m) => {
    if (m?.t === "moonFlags" && Array.isArray(m.flags)) setAll(m.flags);
    else if (m?.t === "moonFlagUp" && m.flag) {
      setAll([m.flag, ...F.filter((f) => f.id !== m.flag.id)], m.flag.id);
      if (m.flag.id === link()?.you?.account) {
        toast(m.moved ? "🚩 Your flag is here now: it stays on the Send Moon for everyone who comes." : "🚩 Your flag is planted on the Send Moon, with your name and the day you first came. It stays for everyone who comes.", { kind: "gold", ms: 5200 });
        showPill();
      }
    } else if (m?.t === "moonFlagNo") toast(`🚩 ${String(m.msg ?? "Not here: try another spot on the moon's top.")}`, { kind: "gold", ms: 5200 });
  });

  // --- the pill: plant (or move) your flag, standing on the moon's top ---------------------------------------------
  const layer = meta.host.querySelector(".meta-layer");
  const pills = document.createElement("div");
  pills.className = "club-pills moon-flag-pills";
  pills.hidden = true;
  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = "club-lights moon-flag-pill";
  pill.dataset.tip = "Plant your flag here on the Send Moon: your name, your Send ID and the day you first came. It stays for everyone.";
  pills.append(pill);
  layer?.append(pills);
  let lastPress = 0;
  function showPill() {
    const you = link()?.you;
    pill.textContent = !you || you.guest ? "🚩 Sign up free to plant a flag" : byId.has(you.account) ? "🚩 Move your flag here" : "🚩 Plant your flag";
  }
  pill.addEventListener("click", () => {
    pill.blur();
    const you = link()?.you;
    if (!you || you.guest) return toast("🚩 Sign up free to plant a flag on the Send Moon: it keeps your name, your Send ID and the day you first came. (Sign up is at the top.)", { kind: "gold", ms: 6000 });
    if (performance.now() - lastPress < 1500) return;
    lastPress = performance.now();
    link().send({ t: "moonFlag", op: "plant" });
  });

  // --- brushing past: you and the other players ------------------------------------------------------------------
  const lp = { x: 0, y: 0, z: 0 }, wp = new THREE.Vector3();
  const last = new WeakMap(); // body → its moon-local spot last frame
  function brush(pose, h, dt) {
    const one = (key, p) => {
      const l = toMoon(pose, p, {}), was = last.get(key);
      last.set(key, l);
      if (!was) return;
      const vx = (l.x - was.x) / Math.max(dt, 1e-3), vz = (l.z - was.z) / Math.max(dt, 1e-3), v = Math.hypot(vx, vz);
      if (v < 0.2 || v > 60) return; // (standing, or carried by a warp)
      const gx = Math.floor(l.x / GRID), gz = Math.floor(l.z / GRID);
      for (let a = gx - 1; a <= gx + 1; a++)
        for (let b = gz - 1; b <= gz + 1; b++)
          for (const i of grid.get(`${a},${b}`) ?? []) {
            const f = F[i], dx = l.x - f.x, dz = l.z - f.z;
            if (dx * dx + dz * dz > REACH * REACH || l.y < f.y - 0.6 || l.y > f.y + FLAG.pole + 0.6) continue;
            const k = (Math.min(12, v) / v) * h;
            // the pole is pushed the way you go; the cloth takes the push across it (and keeps it), and ripples
            S.vx[i] += vx * k * 0.25;
            S.vz[i] += vz * k * 0.25;
            S.bend[i] = Math.max(-0.45, Math.min(0.45, S.bend[i] - (vx * f.nx + vz * f.nz) * k * 0.12));
            S.amp[i] = Math.min(0.3, S.amp[i] + Math.min(12, v) * h * 0.06);
            S.awake[i] = 1;
          }
    };
    one(player, player.pos);
    meta.entities?.each?.((e) => e.kind === "player" && e.root && one(e, e.root.getWorldPosition(wp)));
  }

  let onTopShown = false;
  return {
    update(dt, t, reduced, pose, inClub) {
      root.position.set(pose.x, pose.y, pose.z);
      root.rotation.y = pose.yaw;
      const camD = Math.hypot(camera.position.x - pose.x, camera.position.y - pose.y, camera.position.z - pose.z);
      const wasNear = near;
      near = camD < R * 4;
      root.visible = near;
      // the pill: standing on the top (not in the club, not flying)
      toMoon(pose, player.pos, lp);
      const show = near && !inClub && !player.flying && onTop(moon, lp);
      if (show !== onTopShown) (onTopShown = show), (pills.hidden = !show), show && showPill();
      if (!near) return;
      const now = performance.now();
      if (!wasNear || now - fetchedAt > 600_000) (fetchedAt = now), ask(); // (then each plant comes as it happens)
      if (now > labelAt && F.length) {
        labelAt = now + 1000;
        toMoon(pose, camera.position, lp);
        label(lp.x, lp.z);
      }
      if (reduced) return;
      const h = Math.min(dt, 0.05);
      brush(pose, h, dt);
      let moved = false;
      for (let i = 0; i < F.length; i++) {
        if (!S.awake[i]) continue;
        // the pole's spring; the cloth keeps the shape it was pushed into and lets go slowly, rippling only while the
        // pole moves (nothing else moves it up here: no wind, no weight to hang it)
        const ovx = S.vx[i], ovz = S.vz[i];
        S.vx[i] += (-K * S.tx[i] - DAMP * S.vx[i]) * h;
        S.vz[i] += (-K * S.tz[i] - DAMP * S.vz[i]) * h;
        S.tx[i] += S.vx[i] * h;
        S.tz[i] += S.vz[i] * h;
        // as far as the pole bends: it stops there and comes back
        if (Math.abs(S.tx[i]) > TILT_MAX) (S.tx[i] = Math.sign(S.tx[i]) * TILT_MAX), (S.vx[i] = Math.min(0, S.vx[i] * Math.sign(S.tx[i])) * Math.sign(S.tx[i]));
        if (Math.abs(S.tz[i]) > TILT_MAX) (S.tz[i] = Math.sign(S.tz[i]) * TILT_MAX), (S.vz[i] = Math.min(0, S.vz[i] * Math.sign(S.tz[i])) * Math.sign(S.tz[i]));
        const f = F[i], w = Math.hypot(S.vx[i], S.vz[i]);
        S.bend[i] = Math.max(-0.45, Math.min(0.45, S.bend[i] - ((S.vx[i] - ovx) * f.nx + (S.vz[i] - ovz) * f.nz) * 0.4)); // (the cloth lags the pole's swing)
        const relax = Math.exp(-SETTLE * h);
        S.bend[i] *= relax;
        S.amp[i] *= relax;
        S.ph[i] += h * w * 6;
        if (Math.abs(S.tx[i]) + Math.abs(S.tz[i]) + w < 2e-3 && Math.abs(S.bend[i]) + S.amp[i] < 2e-3) (S.tx[i] = S.tz[i] = S.vx[i] = S.vz[i] = S.bend[i] = S.amp[i] = 0), (S.awake[i] = 0);
        place(i);
        moved = true;
      }
      if (moved) flush();
    },
    /** The flags known now (for tests and the console). */
    get flags() {
      return F.map(({ id, name, x, z, ry, first, at }) => ({ id, name, x, z, ry, first, at }));
    },
    /** A flag's sway now: the pole's tilt (rad) and the push the cloth keeps (for tests and the console). */
    sway(id) {
      const i = byId.get(id);
      return i == null ? null : { tilt: Math.hypot(S.tx[i], S.tz[i]), bend: S.bend[i], ripple: S.amp[i], awake: Boolean(S.awake[i]) };
    },
    dispose() {
      offMsg?.();
      pills.remove();
      root.removeFromParent();
      for (const m of [poles, caps, cloths]) m.geometry.dispose();
      cloths.material.dispose();
      tex.dispose();
    },
  };
}
