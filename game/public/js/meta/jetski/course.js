// The Send Jet Ski Course (UNIVERSE.md §4 "The sea"): a lap of open water round the south shore, about a kilometre
// round, for the Send Jet Skis. It has an inflatable start arch with a dock and three skis of its own, fourteen buoy
// gates to ride through in order (a slalom of single-buoy gates on the back straight), and five floating kickers: the
// Kicker, the Step-Up, the Booster, the Mega Kicker and the Send Launcher (the big ones with boost strips on their lips). In the air the turning is yours (air.js: spins, flips, rolls, a grab); land it to
// score. The lap times and trick points are yours alone (kept in this browser); the course is the same on every screen.
//
//   const course = createCourse({ scene, ocean, layer });   (jetski.js)
//   course.ramps, course.buoys, course.moorings, course.blocked(x, z)   what the physics and the fleet use
//   course.update(dt, t, ride, reduced)   ride: { h, events } while you ride a ski, else null
import * as THREE from "three";
import { makeRamp } from "./physics.js";
import { PAL, neon, toy } from "../mats.js";
import { WATER_Y } from "../waves.js";
import { celebrate } from "../../engine/celebrate.js";
import { busyWhile } from "../../engine/rejoin.js";

const yawOf = (dx, dz) => Math.atan2(dx, dz);
const SEND_GREEN = "#2fd36b"; // (a deeper green beside Send's own acid: the slalom's buoys)
/** The course, in the world's metres: the racing line's gates (centre, the way through, width) and the kickers. */
export const COURSE = {
  name: "Send Jet Ski Course",
  // round the south shore (the owner, 2026-12-09, filling the Flower of Life's great circle with land: "Curve it round
  // the shore"): the lap as it was, wrapped onto the open water between the land's round edge (3R = 315 m out from the
  // islands' centre, the sand to 324) and the surf breaks' runs in: its start straight some 350 m out, its back straight
  // and slalom some 470, every gate between bearings 155° and 205° (the course's x as a bearing, its z as the way out)
  center: [12, 405.3],
  gates: [
    { x: -7.3, z: 347.5, to: [0.997, -0.072], w: 16, start: true }, // (a straight start: at gate 1, the Kicker and the Step-Up on the way)
    { x: 81.5, z: 341.1, to: [0.98, -0.198], w: 14 },
    { x: 142.7, z: 342, to: [0.941, 0.338], w: 14 },
    { x: 179.3, z: 368.5, to: [0.41, 0.912], w: 14 },
    { x: 169.9, z: 413.9, to: [-0.56, 0.828], w: 14 },
    { x: 126.3, z: 444.4, to: [-0.969, 0.247], w: 14 },
    { x: 89.3, z: 446.2, to: [-0.999, 0.053], w: 10, slalom: true },
    { x: 54.3, z: 460, to: [-0.999, 0.053], w: 10, slalom: true },
    { x: 18.1, z: 449.9, to: [-0.999, 0.053], w: 10, slalom: true },
    { x: -16.8, z: 463.8, to: [-0.999, 0.053], w: 10, slalom: true },
    { x: -106.3, z: 444.7, to: [-0.967, -0.255], w: 14 },
    { x: -151.1, z: 417.4, to: [-0.558, -0.83], w: 14 },
    { x: -156.5, z: 390.3, to: [0.393, -0.92], w: 14 },
    { x: -88, z: 333.5, to: [0.98, 0.198], w: 16 },
  ],
  // bigger and more of them (the owner, 2026-12-08: "make the jet ski course more extreme with more jumps and tricks that
  // are bigger"): a pair down the start straight (the second throws you over gate 2), the Booster off the slalom, the
  // Mega Kicker down the west side, and the Send Launcher on the run home into the arch
  ramps: [
    { id: "kicker", name: "the Kicker", x: -1.6, z: 347.1, to: [0.997, -0.072], len: 8.5, width: 7.5, height: 2.6 },
    { id: "stepup", name: "the Step-Up", x: 43.7, z: 343.8, to: [0.997, -0.072], len: 11, width: 8, height: 3.8, boost: 3 },
    { id: "booster", name: "the Booster", x: -48.8, z: 465.5, to: [-0.981, -0.196], len: 11, width: 8, height: 3.4 },
    { id: "mega", name: "the Mega Kicker", x: -152, z: 379.7, to: [0.393, -0.92], len: 16, width: 9, height: 5.6, boost: 6 },
    { id: "launcher", name: "the Send Launcher", x: -70.8, z: 338.1, to: [0.972, 0.235], len: 10, width: 8, height: 3.2, boost: 4 },
  ],
  dock: { x: -41, z: 332.3, len: 22, width: 4 }, // a floating dock inside the start, along x
  buoyR: 0.6,
};

/** The course worked out: gates with their buoys and the line through them, kickers, buoys to bump, moorings. */
export function courseSpec(C = COURSE) {
  const gates = C.gates.map((g, i) => {
    const dir = yawOf(g.to[0], g.to[1]), fx = Math.sin(dir), fz = Math.cos(dir), rx = -fz, rz = fx, half = g.w / 2;
    return { i, ...g, dir, fx, fz, a: [g.x - rx * half, g.z - rz * half], b: [g.x + rx * half, g.z + rz * half] };
  });
  const ramps = C.ramps.map((r) => ({ ...makeRamp({ id: r.id, x: r.x, z: r.z, dir: yawOf(r.to[0], r.to[1]), len: r.len, width: r.width, height: r.height, base: WATER_Y, boost: r.boost ?? 0 }), name: r.name }));
  const buoys = [];
  for (const g of gates) for (const [x, z] of [g.a, g.b]) buoys.push({ x, z, r: C.buoyR, gate: g.i });
  const D = C.dock;
  const moorings = [0, 1, 2].map((k) => ({ x: D.x - D.len / 2 + 4 + k * 7, z: D.z + D.width / 2 + 2.2, yaw: Math.PI / 2, region: "course" }));
  return { name: C.name, center: C.center, gates, ramps, buoys, moorings, dock: D };
}

/** Did a step from (x0, z0) to (x1, z1) pass through gate g the right way? */
export function throughGate(g, x0, z0, x1, z1) {
  const [ax, az] = g.a, [bx, bz] = g.b;
  const d1 = (x0 - g.x) * g.fx + (z0 - g.z) * g.fz, d2 = (x1 - g.x) * g.fx + (z1 - g.z) * g.fz;
  if (!(d1 < 0 && d2 >= 0)) return false;
  const k = d1 / (d1 - d2), px = x0 + (x1 - x0) * k, pz = z0 + (z1 - z0) * k;
  const ex = bx - ax, ez = bz - az, t = ((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez);
  return t >= 0 && t <= 1;
}

/**
 * The lap: through the start, then every gate in order, then the start again. Keeps the clock and the tricks landed
 * on the way. step() returns what happened: { start } | { gate, of } | { missed } | { lap, time, pts, best }.
 */
export function createLap(spec, { now = () => performance.now() / 1000, best = null } = {}) {
  const N = spec.gates.length;
  const L = { next: 0, t0: 0, pts: 0, on: false, best, last: null };
  return {
    L,
    step(x0, z0, x1, z1) {
      const out = [];
      for (const g of spec.gates) {
        if (!throughGate(g, x0, z0, x1, z1)) continue;
        if (g.i === 0 && (!L.on || L.next === N)) {
          if (L.on && L.next === N) {
            const time = now() - L.t0, isBest = L.best == null || time < L.best;
            if (isBest) L.best = time;
            L.last = time;
            out.push({ lap: true, time, pts: L.pts, best: isBest });
          }
          Object.assign(L, { on: true, next: 1, t0: now(), pts: 0 });
          out.push({ start: true });
        } else if (L.on && g.i === L.next) {
          L.next++;
          out.push({ gate: g.i, of: N });
        } else if (L.on && g.i > L.next) out.push({ missed: L.next });
      }
      return out;
    },
    trick(pts) {
      if (L.on) L.pts += pts;
    },
    stop() {
      L.on = false;
      L.next = 0;
    },
  };
}

// --- what you see -------------------------------------------------------------------------------------------------------
function canvasTex(w, h, draw) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const BUOY = (() => {
  // an inflatable racing pylon: a fat cylinder with a rounded top, a white band, a weighted skirt at the waterline
  const pts = [[0, -0.5], [0.66, -0.45], [0.7, -0.2], [0.62, 0], [0.6, 1.2], [0.55, 1.55], [0.38, 1.82], [0, 1.92]].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, 24);
})();

/** The scene's side of the course: buoys, kickers, the arch and the dock, the next gate's marker, the lap readout. */
export function createCourse({ scene, ocean, layer = null }) {
  const spec = courseSpec();
  const group = new THREE.Group();
  group.name = "jetski-course";
  scene.add(group);
  const Y = WATER_Y;

  // Send's green and white, no pink (the owner, 2026-12-08: "make the designs of everything Green and White with send
  // branding not pink"): the gates' buoys Send green on the left, white on the right as you ride through (each banded in
  // the other), the slalom's a deeper green
  const mats = {
    l: toy(PAL.acid, { rough: 0.35, rimStrength: 0.15 }),
    r: toy(PAL.white, { rough: 0.35, rimStrength: 0.15 }),
    s: toy(SEND_GREEN, { rough: 0.35, rimStrength: 0.15 }),
    band: toy(PAL.white, { rough: 0.4, rimStrength: 0.1 }),
    bandG: toy(PAL.acid, { rough: 0.4, rimStrength: 0.1 }),
    lit: neon(PAL.acid, 2.2),
    off: toy(PAL.ink2, { rough: 0.6 }),
  };
  const band = new THREE.CylinderGeometry(0.612, 0.612, 0.22, 24, 1, true);
  const capG = new THREE.SphereGeometry(0.16, 12, 8);
  const buoys = [];
  for (const b of spec.buoys) {
    const g = spec.gates[b.gate], left = b.x === g.a[0] && b.z === g.a[1];
    const m = new THREE.Group();
    const body = new THREE.Mesh(BUOY, g.slalom ? mats.s : left ? mats.l : mats.r);
    body.castShadow = true;
    m.add(body);
    const bd = new THREE.Mesh(band, !g.slalom && !left ? mats.bandG : mats.band);
    bd.position.y = 0.85;
    m.add(bd);
    const cap = new THREE.Mesh(capG, mats.off);
    cap.position.y = 1.95;
    m.add(cap);
    m.position.set(b.x, Y, b.z);
    group.add(m);
    buoys.push({ ...b, m, cap, wob: 0, wv: 0, ph: (b.x * 0.37 + b.z * 0.11) % 6.28 });
  }

  // the kickers: a slick white ramp on its floats, Send-green sides with SEND down them, a chequered lip, SEND flags
  const slick = toy("#f6faf2", { rough: 0.12, rimStrength: 0.1 });
  const side = toy(PAL.acid, { rough: 0.3, rimStrength: 0.15 });
  const side2 = toy(PAL.acid, { rough: 0.3, rimStrength: 0.15, side: THREE.DoubleSide });
  const float = toy(PAL.ink2, { rough: 0.7 });
  const sendTex = canvasTex(512, 128, (g, w, h) => {
    g.font = "italic 900 104px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 12;
    g.strokeStyle = PAL.ink;
    g.strokeText("SEND", w / 2, h / 2 + 6);
    g.fillStyle = "#ffffff";
    g.fillText("SEND", w / 2, h / 2 + 6);
  });
  const sendMat = sendTex ? new THREE.MeshBasicMaterial({ map: sendTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }) : null;
  const pole = toy("#d8dde8", { rough: 0.3, metal: 0.6 });
  const checker = canvasTex(256, 32, (g, w, h) => {
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) (g.fillStyle = (i + j) % 2 ? "#111" : "#fff"), g.fillRect((i * w) / 16, (j * h) / 2, w / 16, h / 2);
  });
  const lipMat = checker ? new THREE.MeshBasicMaterial({ map: checker, polygonOffset: true, polygonOffsetFactor: -2 }) : side;
  const flagTex = canvasTex(128, 80, (g) => {
    g.fillStyle = PAL.acid;
    g.fillRect(0, 0, 128, 80);
    g.fillStyle = PAL.ink;
    g.font = "900 34px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("SEND", 64, 42);
  });
  const flagMat = flagTex ? new THREE.MeshBasicMaterial({ map: flagTex }) : side;
  for (const R of spec.ramps) {
    const g = new THREE.Group();
    g.position.set(R.x, R.base, R.z);
    g.rotation.y = R.dir;
    group.add(g);
    // its running surface: a grid along (z) and across (x), curving up to the lip
    const nA = 24, pos = [], idx = [];
    for (let i = 0; i <= nA; i++) {
      const a = (i / nA) * R.len, y = R.height * (a / R.len) ** R.curve;
      for (const b of [-R.width / 2, R.width / 2]) pos.push(-b, y, a);
    }
    for (let i = 0; i < nA; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    sg.setIndex(idx);
    sg.computeVertexNormals();
    const surf = new THREE.Mesh(sg, slick);
    surf.receiveShadow = true;
    g.add(surf);
    // the sides: the profile, filled down to the water
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.4);
    for (let i = 0; i <= nA; i++) {
      const a = (i / nA) * R.len;
      shape.lineTo(a, R.height * (a / R.len) ** R.curve);
    }
    shape.lineTo(R.len, -0.4);
    shape.lineTo(0, -0.4);
    const sideG = new THREE.ShapeGeometry(shape);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(sideG, side2);
      m.rotation.y = -Math.PI / 2;
      m.position.x = (sx * R.width) / 2;
      m.castShadow = true;
      g.add(m);
    }
    // SEND down each side, as big as the side's middle allows (just off it, so it never flickers)
    if (sendMat)
      for (const sx of [-1, 1]) {
        const a0 = R.len * 0.3, a1 = R.len * 0.96, top = R.height * (a0 / R.len) ** R.curve;
        const wd = a1 - a0, ht = Math.min(wd / 4, Math.max(0.5, top + 0.3));
        const d = new THREE.Mesh(new THREE.PlaneGeometry(wd, ht), sendMat);
        d.position.set(sx * (R.width / 2 + 0.03), -0.3 + ht / 2, (a0 + a1) / 2);
        d.rotation.y = (sx * Math.PI) / 2; // (facing out, reading the way you ride it from either side)
        g.add(d);
      }
    // the back: a wall down from the lip
    const back = new THREE.Mesh(new THREE.BoxGeometry(R.width, R.height + 0.4, 0.12), side);
    back.position.set(0, (R.height - 0.4) / 2, R.len - 0.06);
    g.add(back);
    const lip = new THREE.Mesh(new THREE.PlaneGeometry(R.width, 0.5), lipMat);
    lip.rotation.x = -Math.PI / 2 - R.lip;
    lip.position.set(0, R.height + 0.01, R.len - 0.25);
    g.add(lip);
    // floats under it, and a flag at each corner of the lip
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, R.len + 1, 14), float);
      f.rotation.x = Math.PI / 2;
      f.position.set((sx * R.width) / 2.6, -0.15, R.len / 2);
      g.add(f);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8), pole);
      p.position.set((sx * (R.width / 2 + 0.2)), R.height + 1.2, R.len - 0.1);
      g.add(p);
      for (const r of [0, Math.PI]) {
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.56), flagMat);
        fl.position.set(sx * (R.width / 2 + 0.2) - sx * 0.47, R.height + 2.1, R.len - 0.1 + (r ? -0.01 : 0.01));
        fl.rotation.y = r;
        g.add(fl);
      }
    }
  }

  // the start: an inflatable arch over the first gate with the course's name, a chequered line of floats under it
  const s0 = spec.gates[0];
  const arch = new THREE.Group();
  arch.position.set(s0.x, Y, s0.z);
  arch.rotation.y = s0.dir;
  group.add(arch);
  const span = s0.w / 2;
  const archCurve = new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => {
    const a = Math.PI * (i / 16);
    return new THREE.Vector3(Math.cos(a) * span, Math.sin(a) * 7.5, 0);
  }));
  arch.add(new THREE.Mesh(new THREE.TubeGeometry(archCurve, 48, 0.62, 14), toy(PAL.acid, { rough: 0.35, rimStrength: 0.2 })));
  const stripe = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 48, 0.64, 14, false), toy(PAL.white, { rough: 0.35 }));
  stripe.scale.set(1, 1, 0.35);
  arch.add(stripe);
  const banner = canvasTex(1024, 160, (g, w, h) => {
    g.fillStyle = PAL.ink;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = PAL.acid;
    g.lineWidth = 10;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.font = "italic 900 92px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText("🏁 SEND JET SKI COURSE", w / 2, h / 2 + 4);
  });
  if (banner) {
    // one each way, so it reads coming at it from either side
    const bm = new THREE.MeshBasicMaterial({ map: banner });
    for (const r of [0, Math.PI]) {
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.3), bm);
      ban.position.set(0, 5.5, r ? -0.02 : 0.02);
      ban.rotation.y = r;
      arch.add(ban);
    }
  }
  const startLine = new THREE.Mesh(new THREE.BoxGeometry(s0.w - 1.6, 0.18, 0.5), lipMat);
  startLine.position.set(0, 0.05, 0);
  arch.add(startLine);

  // the dock: a floating pontoon of grey decking with cleats, a sign, the course's own three skis moored along it
  const D = spec.dock;
  const dock = new THREE.Group();
  dock.position.set(D.x, Y, D.z);
  group.add(dock);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(D.len, 0.35, D.width), toy("#9aa3ad", { rough: 0.8 }));
  deck.position.y = 0.3;
  deck.castShadow = deck.receiveShadow = true;
  dock.add(deck);
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.12), toy("#2a2b33", { rough: 0.5 }));
    c.position.set(-D.len / 2 + 4 + i * 7, 0.54, D.width / 2 - 0.2);
    dock.add(c);
  }
  const signTex = canvasTex(512, 300, (g, w, h) => {
    g.fillStyle = PAL.ink;
    g.fillRect(0, 0, w, h);
    g.fillStyle = PAL.acid;
    g.fillRect(0, 0, w, 14);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.font = "900 46px system-ui, sans-serif";
    g.fillText("Send Jet Ski Course", w / 2, 70);
    g.font = "600 26px system-ui, sans-serif";
    const lines = ["E to ride a ski · W throttle · S brake", "Ride through the arch to start a lap", `${spec.gates.length} gates in order · ${spec.ramps.length} kickers`, "In the air: A/D spin · W/S flip · Z/X roll · C grab"];
    lines.forEach((t, i) => g.fillText(t, w / 2, 130 + i * 40));
  });
  if (signTex) {
    // on two posts at the dock's west end, one face to the islands and one to the course
    const sm = new THREE.MeshBasicMaterial({ map: signTex });
    for (const r of [0, Math.PI]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2), sm);
      sign.position.set(-D.len / 2 + 2, 2.1, r ? -0.02 : 0.02);
      sign.rotation.y = r;
      dock.add(sign);
    }
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 8), pole);
      p.position.set(-D.len / 2 + 2 + sx * 1.3, 0.9, 0);
      dock.add(p);
    }
  }

  // the next gate's marker: a glowing chevron over it, pointing the way through
  const marker = new THREE.Group();
  const chev = new THREE.Shape();
  chev.moveTo(-1.2, -0.6);
  chev.lineTo(0, 0.6);
  chev.lineTo(1.2, -0.6);
  chev.lineTo(0.75, -0.6);
  chev.lineTo(0, 0.12);
  chev.lineTo(-0.75, -0.6);
  chev.lineTo(-1.2, -0.6);
  const chevM = new THREE.Mesh(new THREE.ExtrudeGeometry(chev, { depth: 0.2, bevelEnabled: false }), neon(PAL.acid, 2.6));
  chevM.rotation.z = Math.PI; // pointing down at the gate, facing you as you come at it
  chevM.position.z = -0.1;
  marker.add(chevM);
  marker.visible = false;
  group.add(marker);

  // the readout and the pop (the ski resort's look: css/meta-ski.css)
  let read = null, pop = null, popT = 0;
  if (layer && typeof document !== "undefined") {
    read = Object.assign(document.createElement("div"), { className: "ski-read jet-read" });
    read.setAttribute("aria-hidden", "true");
    pop = Object.assign(document.createElement("div"), { className: "ski-pop" });
    pop.setAttribute("role", "status");
    pop.setAttribute("aria-live", "polite");
    layer.append(read, pop);
  }
  const BEST_KEY = "meta.jetski.best";
  let best = null;
  try {
    best = Number(localStorage.getItem(BEST_KEY)) || null;
  } catch {}
  const lap = createLap(spec, { best });
  const free = busyWhile(() => lap.L.on && performance.now() / 1000 - lap.L.t0 < 300); // (nothing reloads the page under a lap)
  let total = 0;
  function say(text, { pts = 0, kind = "good", ms = 1600 } = {}) {
    if (!pop) return;
    pop.className = `ski-pop on ${kind === "bad" ? "sketchy" : ""}`;
    pop.replaceChildren(
      Object.assign(document.createElement("span"), { className: "ski-pop-label", textContent: text }),
      ...(pts ? [Object.assign(document.createElement("span"), { className: "ski-pop-pts", textContent: `+${Math.round(pts).toLocaleString("en-US")}` })] : []),
    );
    void pop.offsetWidth;
    pop.classList.add("pop");
    popT = performance.now() + ms;
  }
  const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  let readKey = "";
  const near = (h) => (h.x - spec.center[0]) ** 2 + (h.z - spec.center[1]) ** 2 < 330 * 330;

  let last = null;
  return {
    spec,
    ramps: spec.ramps,
    buoys: spec.buoys,
    moorings: spec.moorings,
    /** m from a point to the nearest it can come (its ring round the middle). */
    away: (p) => Math.max(0, Math.hypot(p.x - spec.center[0], p.y - Y, p.z - spec.center[1]) - 330),
    /** The dock is solid. */
    blocked(x, z) {
      return Math.abs(x - D.x) < D.len / 2 + 0.9 && Math.abs(z - D.z) < D.width / 2 + 0.9;
    },
    lap,
    say,
    /** ride: { h (the hull), events (this frame's), x0, z0 (where it was) } while you ride, else null. */
    update(dt, t, ride, reduced) {
      // the buoys bob, and wobble when bumped
      for (const b of buoys) {
        b.wv += (-b.wob * 40 - b.wv * 4) * dt;
        b.wob += b.wv * dt;
        const y = ocean ? ocean.surfaceAt(b.x, b.z) : Y;
        b.m.position.y = y;
        b.m.rotation.x = reduced ? 0 : 0.06 * Math.sin(t * 1.3 + b.ph) + b.wob;
        b.m.rotation.z = reduced ? 0 : 0.05 * Math.sin(t * 1.1 + b.ph * 2);
      }
      for (const e of ride?.events ?? []) {
        if (e.type === "bump" && e.buoy) {
          const b = buoys.find((x) => x.x === e.buoy.x && x.z === e.buoy.z);
          if (b) b.wv += Math.min(3, e.hit * 0.4);
        }
      }
      if (pop && popT && performance.now() > popT) (pop.classList.remove("on"), (popT = 0));
      if (!ride) {
        if (last) lap.stop(), (last = null);
        marker.visible = false;
        if (read && readKey) (readKey = ""), read.classList.remove("on");
        return;
      }
      const h = ride.h;
      // through the gates
      if (last) {
        for (const r of lap.step(last[0], last[1], h.x, h.z)) {
          if (r.lap) {
            if (r.best) try { localStorage.setItem(BEST_KEY, String(r.time)); } catch {}
            say(`🏁 Lap ${fmt(r.time)}${r.best ? " · best!" : ""}${r.pts ? ` · ★ ${Math.round(r.pts).toLocaleString("en-US")}` : ""}`, { ms: 2600 });
            // Sendy's small pop (engine/celebrate.js: you are still riding, it takes no input)
            celebrate(r.best ? { kind: "record", tier: "small", title: "Your best lap!", sub: fmt(r.time) } : { kind: "lap", title: "Lap done!", sub: fmt(r.time) });
          } else if (r.start) {
            if (!lap.L.last) say("🏁 Lap on: ride the gates in order", { ms: 1800 });
          } else if (r.missed) say(`✗ Missed gate ${r.missed + 1}: go back for it`, { kind: "bad", ms: 2000 });
        }
      }
      last = [h.x, h.z];
      // tricks and landings
      for (const e of ride.events) {
        if (e.type === "land" && e.pts > 0 && (e.label !== "Air" || e.air > 0.6)) {
          total += e.pts;
          lap.trick(e.pts);
          say(`${e.clean ? "Landed" : "Sketchy"}: ${e.label}`, { pts: e.pts, kind: e.clean ? "good" : "bad", ms: 1900 });
        }
      }
      // the next gate's marker
      const L = lap.L, g = spec.gates[L.on ? L.next % spec.gates.length : 0];
      marker.visible = near(h);
      if (marker.visible) {
        marker.position.set(g.x, Y + 4.2 + (reduced ? 0 : Math.sin(t * 3) * 0.25), g.z);
        marker.rotation.y = g.dir;
      }
      for (const b of buoys) b.cap.material = b.gate === g.i && marker.visible ? mats.lit : mats.off;
      if (read) {
        const sp = Math.hypot(h.vx, h.vz) * 3.6;
        const text = near(h)
          ? `🏁 ${L.on ? `${fmt(performance.now() / 1000 - L.t0)} · gate ${Math.min(L.next + 1, spec.gates.length)}/${spec.gates.length}` : "ride through the arch"}${L.best ? ` · best ${fmt(L.best)}` : ""} · ${Math.round(sp)} km/h${total ? ` · ★ ${Math.round(total).toLocaleString("en-US")}` : ""}`
          : `🌊 ${Math.round(sp)} km/h${total ? ` · ★ ${Math.round(total).toLocaleString("en-US")}` : ""}`;
        if (text !== readKey) (readKey = text), (read.textContent = text), read.style.setProperty("--k", PAL.acid), read.classList.add("on");
      }
    },
    dispose() {
      free();
      scene.remove(group);
      read?.remove();
      pop?.remove();
    },
  };
}
