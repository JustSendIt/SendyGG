// The Hall of Legends' undercroft (realm/citadel/rooms.js "legends"): The Trial. The entry hall with its trophies and
// the Steward, the trial gate (a portcullis that rises when you begin), and the gauntlet behind it: four lanes back
// and forth across the hall between walls of light, each with its hazard, to the champion's bell in its alcove.
//
//   Lane 1  the sweepers: two bars turning at knee height (jump them)
//   Lane 2  the pendulums: four blades swinging from the vault across the lane (time them)
//   Lane 3  the risers: a field of pillars rising and falling in a wave (wait in the gaps, then go)
//   Lane 4  the twin sweep: a low bar and a high one crossed on one pivot (jump the low, slip behind the high)
//
// The Trial: begin at the gate (the server notes the time; the timer shows on your screen), run the gauntlet, ring the
// bell (three pulls; the bell won't ring true before 12 s, the server's least). A hazard that catches you knocks you
// back to the gate: begin again. After the bell you're carried back to the hall. The server times the run itself, gate
// to bell (its own clock on the `work` acts), and keeps each hero's best for the Hall of Legends' board. The hazards
// are the page's alone, so the server holds the run to its path: each lane's gap (its gold arch) is a station of its
// own, taken as you go through it (rooms-3d.js `pass`), in order and no sooner than its lane can be run
// (realm/citadel/rooms.js), and the whole run to TRIAL.minSecs.
import * as THREE from "three";
import { RoomBatch, madeOf } from "../room-look.js";
import { toWorld } from "/realm/citadel/rooms.js";
import { busyWhile } from "/js/engine/rejoin.js";

const GATE = { z: 6.4, half: 1.5, top: 4.2 }; // the trial gate's wall (ld), the opening's half-width and height
const CURTAIN = 4.6; // the walls of light: how high they shine
const STOP = 3.6; // m: how high they stop you (a double jump tops out near 3; the camera's ray passes over)
const SWEEP_A = [{ x: 3.2, z: 9.45, r: 2.1, y: 0.5, w: 1.9 }, { x: 7.6, z: 9.45, r: 2.1, y: 0.5, w: -2.3 }];
const SWEEP_D = { x: 4.6, z: 27.6, r: 2.3, lo: 0.45, hi: 1.3, w: 1.25 };
const PEND = { xs: [6.2, 2.1, -2.1, -6.2], y: 10.6, z: 15.7, L: 9.4, A: 0.33, T: 2.6 };
const PIL = { xs: [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5], zs: [20.3, 22.1, 23.9], half: 0.65, up: 2.2, w: 1.5 };
const BELL = { x: 0, z: 32.7, y: 3.1 };
const START = [0, 3.4]; // where a knock (or the bell) sends you back to
const LIMIT = 115; // s: a run's whole time (the client keeps a start this long: rooms-3d.js; the server allows 150)
const EARLY = 12.5; // s: the bell won't ring true sooner (the server's rooms.js TRIAL.minSecs is 12)
const BODY = 0.42, TALL = 1.7; // the hero's reach for a hazard: radius, height
const C = {
  stone: "#8a7458", stoneD: "#5a4a3a", stoneL: "#b09a78", gold: "#ffc933", goldD: "#c8962a", bronze: "#d08a3a", iron: "#4a4458",
  red: "#ff3a4a", lime: "#c8ff2e", sky: "#9fe0ff", banner: ["#c83a3a", "#3a6ac8", "#2a9a5a", "#8a3ac8", "#c8a03a", "#3ab0b0"],
};
madeOf("stone", C.stone, C.stoneL, C.stoneD);

/* ---------- module-kept: the walls-of-light material, the timer's element ---------- */
let K = null;
const kept = () => (K ??= {
  curtain: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  timer: null, watch: 0,
});
function timerEl() {
  const T = kept();
  if (T.timer) return T.timer;
  const el = document.createElement("div");
  el.className = "trial-timer";
  el.setAttribute("role", "timer");
  el.setAttribute("aria-live", "off");
  el.style.cssText = "position:fixed;left:50%;top:calc(148px + env(safe-area-inset-top));transform:translateX(-50%);padding:8px 18px;border-radius:14px;background:rgba(20,10,36,.84);color:#fff4dc;font:700 max(var(--text-floor,13px),15px)/1.25 system-ui,sans-serif;text-align:center;z-index:31;pointer-events:none;box-shadow:0 0 0 1px rgba(255,201,51,.55);letter-spacing:.02em;white-space:nowrap";
  el.innerHTML = `<div class="tt-head" style="font-size:max(var(--text-floor,13px),12px);opacity:.8;text-transform:uppercase;letter-spacing:.12em">The Trial</div><div class="tt-time" style="font-size:max(var(--text-floor,13px),26px);font-variant-numeric:tabular-nums">0.0 s</div><div class="tt-note" style="font-size:max(var(--text-floor,13px),13px);opacity:.85"></div>`;
  document.body.append(el);
  T.timer = { el, head: el.querySelector(".tt-head"), time: el.querySelector(".tt-time"), note: el.querySelector(".tt-note"), shown: "" };
  return T.timer;
}
busyWhile(() => Boolean(K?.watch)); // (nor under a trial that's running)
function timerOff() {
  const T = kept();
  if (T.watch) (clearInterval(T.watch), (T.watch = 0));
  if (T.timer) (T.timer.el.remove(), (T.timer = null));
}
/** Shows the timer, and watches for the room going away (left, or dropped): the timer goes with it. */
function timerOn(k) {
  const tm = timerEl(), T = kept();
  if (!T.watch) T.watch = setInterval(() => {
    const gone = !k.frame.parent?.parent || (k.meta?.landRooms?.inside && k.meta.landRooms.inside() !== k.room.id);
    if (gone) { timerOff(); if (k.state.trial) k.state.trial.phase = "idle"; }
  }, 300);
  return tm;
}
function setTimer(tm, time, note, color = "#fff4dc") {
  if (tm.shown === time + note + color) return;
  tm.shown = time + note + color;
  tm.time.textContent = time;
  tm.time.style.color = color;
  tm.note.textContent = note;
}

/** A few repeated moving things in one draw per material (toon, glow): set(i, matrix), flush(). */
function instanced(k, n, fn) {
  const bb = new RoomBatch();
  bb.at(0, 0);
  fn(bb);
  const out = { list: [] };
  for (const kind of ["toon", "glow"]) {
    const g = bb.geometry(kind);
    if (!g) continue;
    const m = new THREE.InstancedMesh(g, kind === "glow" ? k.mats.glow : k.mats.toon, n);
    m.frustumCulled = false;
    k.place(m, 0, 0);
    out.list.push(m);
  }
  out.set = (i, mat) => { for (const m of out.list) m.setMatrixAt(i, mat); };
  out.flush = () => { for (const m of out.list) m.instanceMatrix.needsUpdate = true; };
  return out;
}
const SC = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), x: new THREE.Vector3(1, 0, 0) };
/** Distance in the floor's plane from (px, pz) to the bar through (cx, cz) at turn `ang` (mesh rotation.y), half-length r. */
function barDist(px, pz, cx, cz, ang, r) {
  const dx = Math.cos(ang), dz = -Math.sin(ang), qx = px - cx, qz = pz - cz;
  const t = Math.max(-r, Math.min(r, qx * dx + qz * dz));
  return Math.hypot(qx - t * dx, qz - t * dz);
}
const pillarH = (c, r, t) => { const s = Math.sin(t * PIL.w - c * 0.85 + r * 0.5); return PIL.up * Math.max(0, Math.min(1, (s - 0.12) * 2.6)); };
const pillarWarn = (c, r, t) => { const s = Math.sin(t * PIL.w - c * 0.85 + r * 0.5), ds = Math.cos(t * PIL.w - c * 0.85 + r * 0.5); return ds > 0 && s > -0.45 && s < 0.12 ? 1 : 0; };
/** The hero's place in the room's frame (rooms.js toLocal, written into L: no array a frame). */
const L = [0, 0];
function local(room, x, z) {
  const ix = Math.sin(room.ry), iy = Math.cos(room.ry), dx = x - room.door[0], dz = z - room.door[1];
  L[0] = dx * iy - dz * ix;
  L[1] = dx * ix + dz * iy;
  return L;
}
const pendAngle = (i, t) => PEND.A * Math.sin((t * Math.PI * 2) / PEND.T + i * 1.4);

/** The champion's bell: three pulls of its rope, and it won't ring true before the run's least time. */
function ring(spec, k) {
  let n = 0;
  const N = spec.n ?? 3;
  const p = {
    kind: "pump", hit: 0, prompt: spec.words ?? "Pull the bell rope",
    meter: { value: 0, label: `0 / ${N}` },
    tap() { if (n < N) n++; p.hit = 1; p.meter.value = n / N; },
    update(dt) {
      p.hit = Math.max(0, p.hit - dt * 3);
      const T = k.state.trial, el = T?.phase === "run" ? (k.state.t ?? 0) - T.start : Infinity;
      if (n >= N && el < EARLY) { p.meter.label = `Steady: it rings true at ${EARLY.toFixed(0)} s (${el.toFixed(1)} s)`; return null; }
      p.meter.label = `${n} / ${N}`;
      return n >= N ? "done" : null;
    },
  };
  return p;
}

export default {
  look: { finish: "hall" }, // (the house style: rooms-finish.js)
  keeperColor: "#ffb340",
  build(k) {
    const { b } = k, W = k.room.w, D = k.room.d, H = k.room.h;
    k.state.trial = { phase: "idle", start: 0, end: 0, until: 0, hitAt: -9 };
    if (k.room.keeper) k.post(k.room.keeper.lx, k.room.keeper.ld, 0.32, 1.8); // (the keeper rooms-3d.js stands at its post)
    k.at(0, 0);
    // the floor: stone flags down the lanes, hazard stripes, arrows showing the way
    for (const [z0, z1] of [[6.7, 12.2], [12.8, 18.6], [19.2, 25.0], [25.6, 29.6]]) b.put("toon", "box", "#4a3e30", 0, 0.006, (z0 + z1) / 2, W - 0.2, 0.012, z1 - z0 - 0.1);
    const arrow = (x, z, dir) => { // a chevron on the floor pointing along +lx (dir 1) or -lx (dir -1)
      k.at(x, z, (dir * Math.PI) / 2);
      for (const s of [-1, 1]) b.put("glow", "box", C.lime, s * 0.28, 0.02, -0.1, 0.12, 0.012, 0.7, 0, s * -0.7);
      k.at(0, 0);
    };
    for (const x of [-0.5, 5.4, 10.1]) arrow(x, x > 9 ? 11.2 : 7.4, 1);
    arrow(9.3, 12.5, 0); // (up through the gap)
    for (const x of [8, 4.1, 0, -4.1, -8]) arrow(x, 13.3, -1);
    for (const x of [-9.4]) arrow(x, 18.9, 0);
    for (const x of [-9.3, -6, -3, 0, 3, 6]) arrow(x, 19.55, 1);
    arrow(9.3, 25.3, 0);
    for (const x of [9.3, 1.2]) arrow(x, 26.1, -1);
    arrow(0, 29.3, 0);

    // the trial gate: a stone wall across the hall, the great arch, the portcullis (a part: it rises when you begin)
    k.at(0, GATE.z);
    for (const s of [-1, 1]) {
      b.put("toon", "box", C.stoneD, s * (W / 4 + GATE.half / 2), H / 2, 0, W / 2 - GATE.half, H, 0.6);
      for (let y = 0.4; y < 6; y += 0.8) for (let x = GATE.half + 0.5 + ((y * 10) % 2 ? 0.4 : 0); x < W / 2; x += 1.2) b.put("toon", "box", ((x + y) * 7) % 3 > 1 ? C.stone : C.stoneL, s * x, y, -0.31, 1.1, 0.7, 0.03);
    }
    b.put("toon", "box", C.stoneD, 0, (GATE.top + H) / 2, 0, GATE.half * 2, H - GATE.top, 0.6);
    for (const s of [-1, 1]) {
      b.put("toon", "box", C.stoneL, s * (GATE.half + 0.25), GATE.top / 2, -0.35, 0.5, GATE.top, 0.2); // the jambs
      b.put("toon", "cyl", C.gold, s * (GATE.half + 0.25), GATE.top + 0.15, -0.4, 0.3, 0.3, 0.3);
    }
    b.put("toon", "arch", C.stoneL, 0, GATE.top, -0.36, GATE.half + 0.25, 1.2, 1.4);
    b.put("glow", "arch", C.gold, 0, GATE.top + 0.05, -0.47, GATE.half + 0.1, 1.05, 0.4);
    b.put("toon", "box", C.goldD, 0, GATE.top + 1.6, -0.36, 2.2, 0.5, 0.1); // its plaque
    b.put("glow", "box", C.gold, 0, GATE.top + 1.6, -0.42, 1.9, 0.12, 0.02);
    k.solid(-(W / 4 + GATE.half / 2), GATE.z, W / 2 - GATE.half, 0.6, H);
    k.solid(W / 4 + GATE.half / 2, GATE.z, W / 2 - GATE.half, 0.6, H);
    k.solid(0, GATE.z, GATE.half * 2, 0.6, H - GATE.top, GATE.top);

    // the entry hall: trophies on plinths, shields and banners on the gate wall's face
    for (const [x, z, kind] of [[-9.4, 2.2, 0], [-9.4, 4.6, 1], [9.4, 2.2, 1], [9.4, 4.6, 0], [4.2, 5.2, 2]]) {
      k.at(x, z);
      b.put("toon", "box", C.stoneL, 0, 0.5, 0, 0.8, 1, 0.8);
      b.put("toon", "box", C.goldD, 0, 1.02, 0, 0.86, 0.05, 0.86);
      trophy(b, kind, 1.05);
      k.solid(x, z, 0.85, 0.85, 1.9);
    }
    for (let i = 0; i < 6; i++) { // banners over the gate, three a side
      const s = i < 3 ? -1 : 1, x = s * (GATE.half + 1.8 + (i % 3) * 2.6);
      k.at(x, GATE.z - 0.32, Math.PI);
      banner(b, C.banner[i], 6.2, i);
    }
    for (const s of [-1, 1]) for (const z of [2, 4.4]) { // shields on the hall's side walls
      k.at(s * (W / 2 - 0.1), z, (-s * Math.PI) / 2);
      shield(b, C.banner[(z * 3 + (s > 0 ? 1 : 0)) % 6 | 0], 3.4);
    }

    // the walls of light between the lanes: a stone parapet, the glowing field over it (one see-through draw), a rail
    const cb = new RoomBatch();
    cb.at(0, 0);
    const wall = (x, z, w, d) => { // a run of wall: parapet and rail in the room's batch, the field in the curtain batch, a collider
      k.at(x, z);
      b.put("toon", "box", C.stoneD, 0, 0.45, 0, w, 0.9, d);
      b.put("toon", "box", C.stoneL, 0, 0.93, 0, w + 0.06, 0.08, d + 0.06);
      b.put("glow", "box", C.gold, 0, CURTAIN, 0, w > d ? w : 0.1, 0.06, w > d ? 0.1 : d);
      for (let i = 0, n = Math.max(1, Math.round(Math.max(w, d) / 3)); i <= n; i++) { // posts
        const f = i / n - 0.5;
        b.put("toon", "box", C.stoneL, w > d ? f * w : 0, CURTAIN / 2, w > d ? 0 : f * d, 0.18, CURTAIN, 0.18);
      }
      const [wx, wz] = [x, z];
      cb.at(0, 0);
      cb.put("toon", "box", "#ffd27a", wx, (0.97 + CURTAIN) / 2, wz, w > d ? w : 0.04, CURTAIN - 0.97, w > d ? 0.04 : d);
      k.solid(x, z, w, d, STOP);
    };
    wall(-1.8, 9.45, 0.3, 5.5); // the first lane's back (behind it: the trophy room)
    wall(-1.75, 12.5, 18.5, 0.6);
    wall(1.75, 18.9, 18.5, 0.6);
    wall(-1.75, 25.3, 18.5, 0.6);
    wall(-2.4, 27.6, 0.3, 4.0);
    wall(-6.6, 29.6, 8.8, 0.6);
    wall(6.6, 29.6, 8.8, 0.6);
    const field = new THREE.Mesh(cb.geometry("toon"), kept().curtain);
    k.place(field, 0, 0);
    k.state.field = field;
    // the ways through: gold arches over each gap
    for (const [x, z, ry] of [[9.25, 12.5, 0], [-9.25, 18.9, 0], [9.25, 25.3, 0]]) {
      k.at(x, z, ry);
      b.put("toon", "arch", C.goldD, 0, CURTAIN - 0.2, 0, 1.75, 1.2, 0.8);
      b.put("glow", "arch", C.lime, 0, CURTAIN - 0.15, 0, 1.65, 1.05, 0.25);
    }
    // behind the walls: the trophy room off the first lane, the galleries flanking the bell
    for (const [x, z, kind] of [[-5, 8.4, 0], [-8, 10.6, 1], [-4.2, 11, 2], [-7, 27.6, 1], [-9.6, 32.2, 0], [-5.6, 32.8, 2], [6.2, 32.4, 0], [9.6, 31.4, 1]]) {
      k.at(x, z);
      b.put("toon", "box", C.stoneL, 0, 0.55, 0, 0.9, 1.1, 0.9);
      b.put("toon", "box", C.goldD, 0, 1.12, 0, 0.96, 0.05, 0.96);
      trophy(b, kind, 1.15, 1.25);
      k.solid(x, z, 0.95, 0.95, 2.1);
    }
    // banners and shields high on the side walls, all down the hall
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const z = 9 + i * 4; // (between the wall lamps)
      k.at(s * (W / 2 - 0.12), z, (-s * Math.PI) / 2);
      if (i % 2) shield(b, C.banner[(i + (s > 0 ? 2 : 0)) % 6], 6.6);
      else banner(b, C.banner[(i + (s > 0 ? 3 : 0)) % 6], 8.6, i);
    }
    // lamps
    for (const [x, z] of [[-5.5, 3], [5.5, 3], [0, 9.5], [0, 22], [-6, 28], [6, 28]]) {
      k.at(x, z);
      b.put("toon", "cyl", C.iron, 0, H - 0.7, 0, 0.02, 1.4, 0.02);
      b.put("toon", "cone", C.goldD, 0, H - 1.5, 0, 0.5, 0.3, 0.5);
      b.put("glow", "sph", "#fff0c0", 0, H - 1.7, 0, 0.22);
    }

    // lane 1: the sweepers' posts (their bars are parts of update's)
    k.state.sweepA = SWEEP_A.map((S) => {
      k.at(S.x, S.z);
      b.put("toon", "cyl", C.iron, 0, 0.6, 0, 0.22, 1.2, 0.22);
      b.put("glow", "tor", C.red, 0, 1.2, 0, 0.26, 0.26, 0.4, Math.PI / 2);
      b.put("toon", "cyl", C.stoneD, 0, 0.03, 0, S.r + 0.25, 0.04, S.r + 0.25);
      b.put("glow", "ring", C.red, 0, 0.06, 0, S.r + 0.25, S.r + 0.25, 1, Math.PI / 2);
      k.post(S.x, S.z, 0.25, 1.3);
      const bar = k.mesh((bb) => {
        bb.put("toon", "cyl", C.iron, 0, S.y, 0, 0.09, S.r * 2, 0.09, 0, 0, Math.PI / 2);
        for (const s of [-1, 1]) bb.put("glow", "cyl", C.red, s * (S.r - 0.15), S.y, 0, 0.11, 0.3, 0.11, 0, 0, Math.PI / 2);
        bb.put("toon", "cyl", C.goldD, 0, S.y, 0, 0.2, 0.25, 0.2);
      });
      k.place(bar, S.x, S.z);
      return bar;
    });
    // lane 2: the pendulums' beams across the vault (their blades: one instanced draw)
    for (const x of PEND.xs) {
      k.at(x, PEND.z);
      b.put("toon", "box", C.stoneD, 0, PEND.y + 0.35, 0, 0.6, 0.5, 6.6);
      b.put("toon", "cyl", C.goldD, 0, PEND.y, 0, 0.18, 0.5, 0.18, 0, 0, Math.PI / 2);
    }
    k.state.pend = instanced(k, PEND.xs.length, (bb) => {
      bb.put("toon", "cyl", C.iron, 0, -(PEND.L - 0.6) / 2, 0, 0.05, PEND.L - 0.6, 0.05);
      bb.put("toon", "box", C.iron, 0, -PEND.L + 0.55, 0, 0.12, 0.3, 0.3);
      bb.put("toon", "half", "#c8c4dc", 0, -PEND.L + 0.42, 0, 0.06, 0.78, 0.78, Math.PI); // the blade, its edge down
      bb.put("glow", "arch", C.red, 0, -PEND.L + 0.42, 0, 0.8, 0.8, 0.3, Math.PI, Math.PI / 2); // its glowing edge
    });
    // lane 3: the risers' slots in the floor (the pillars: instanced), warning rings round them
    for (const x of PIL.xs) for (const z of PIL.zs) {
      k.at(x, z);
      b.put("toon", "box", "#1a1410", 0, 0.008, 0, PIL.half * 2 + 0.12, 0.012, PIL.half * 2 + 0.12);
    }
    k.state.pillars = {
      body: instanced(k, PIL.xs.length * PIL.zs.length, (bb) => {
        bb.put("toon", "box", C.stone, 0, 0.5, 0, PIL.half * 2, 1, PIL.half * 2);
        bb.put("toon", "box", C.stoneL, 0, 0.5, 0, PIL.half * 2 + 0.04, 0.1, PIL.half * 2 + 0.04);
      }),
      cap: instanced(k, PIL.xs.length * PIL.zs.length, (bb) => { bb.put("glow", "box", C.gold, 0, 0, 0, PIL.half * 2 + 0.02, 0.06, PIL.half * 2 + 0.02); }),
      warn: instanced(k, PIL.xs.length * PIL.zs.length, (bb) => { bb.put("glow", "box", C.red, 0, 0.02, 0, PIL.half * 2 + 0.1, 0.01, PIL.half * 2 + 0.1); }),
    };
    // lane 4: the twin sweep's post
    k.at(SWEEP_D.x, SWEEP_D.z);
    b.put("toon", "cyl", C.iron, 0, 0.8, 0, 0.24, 1.6, 0.24);
    b.put("glow", "tor", C.red, 0, 1.6, 0, 0.28, 0.28, 0.4, Math.PI / 2);
    b.put("toon", "cyl", C.stoneD, 0, 0.03, 0, SWEEP_D.r + 0.25, 0.04, SWEEP_D.r + 0.25);
    b.put("glow", "ring", C.red, 0, 0.06, 0, SWEEP_D.r + 0.25, SWEEP_D.r + 0.25, 1, Math.PI / 2);
    k.post(SWEEP_D.x, SWEEP_D.z, 0.26, 1.7);
    k.state.sweepD = k.place(k.mesh((bb) => {
      bb.put("toon", "cyl", C.iron, 0, SWEEP_D.lo, 0, 0.09, SWEEP_D.r * 2, 0.09, 0, 0, Math.PI / 2);
      bb.put("toon", "cyl", C.iron, 0, SWEEP_D.hi, 0, 0.09, SWEEP_D.r * 2, 0.09, Math.PI / 2, 0, 0);
      bb.put("toon", "cyl", C.iron, 0, (SWEEP_D.lo + SWEEP_D.hi) / 2, 0, 0.16, SWEEP_D.hi - SWEEP_D.lo + 0.2, 0.16);
      for (const s of [-1, 1]) {
        bb.put("glow", "cyl", C.red, s * (SWEEP_D.r - 0.15), SWEEP_D.lo, 0, 0.11, 0.3, 0.11, 0, 0, Math.PI / 2);
        bb.put("glow", "cyl", C.sky, 0, SWEEP_D.hi, s * (SWEEP_D.r - 0.15), 0.11, 0.3, 0.11, Math.PI / 2, 0, 0);
      }
    }), SWEEP_D.x, SWEEP_D.z);

    // the champion's alcove: a round dais, two columns and their arch, the bell hung from it (a part)
    k.at(BELL.x, BELL.z);
    b.put("toon", "cyl", C.stoneL, 0, 0.1, 0, 1.6, 0.2, 1.6);
    b.put("toon", "cyl", C.stoneL, 0, 0.1, 0, 1.6, 0.2, 1.6, 0, Math.PI / 12);
    b.put("glow", "ring", C.gold, 0, 0.21, 0, 1.5, 1.5, 1, Math.PI / 2);
    for (const s of [-1, 1]) {
      b.put("toon", "cyl", C.stoneL, s * 1.7, 2.6, 0.1, 0.26, 5.2, 0.26);
      b.put("toon", "box", C.goldD, s * 1.7, 5.25, 0.1, 0.6, 0.2, 0.6);
    }
    b.put("toon", "box", C.stoneD, 0, 5.45, 0.1, 4.1, 0.4, 0.6);
    b.put("toon", "arch", C.goldD, 0, 4.4, 0.1, 1.7, 0.95, 0.9);
    b.put("toon", "cyl", C.iron, 0, 4.55, 0.1, 0.05, 1.7, 0.05); // the bell's hanger, down from the beam
    k.solid(BELL.x, BELL.z, 2.6, 2.6, 0.2);
    for (const s of [-1, 1]) k.post(BELL.x + s * 1.7, BELL.z + 0.1, 0.3, 5.2);
    k.at(0, D - 0.06); // a great gold sunburst on the wall behind the bell
    b.put("toon", "cyl", C.goldD, 0, 5.4, 0, 1.3, 0.1, 1.3, Math.PI / 2);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; b.put("toon", "pyr", i % 2 ? C.gold : C.goldD, Math.sin(a) * 1.9, 5.4 + Math.cos(a) * 1.9, -0.05, 0.25, i % 2 ? 1.2 : 0.8, 0.05, 0, 0, -a); }
    b.put("glow", "oct", C.gold, 0, 5.4, -0.1, 0.5, 0.65, 0.05);
  },

  update(dt, t, k) {
    const s = k.state, T = s.trial;
    s.t = t;
    // the hazards move: always (a hall that's alive); a hero they catch goes back to the gate
    if (s.sweepA) for (let i = 0; i < s.sweepA.length; i++) s.sweepA[i].rotation.y = t * SWEEP_A[i].w;
    if (s.sweepD) s.sweepD.rotation.y = t * SWEEP_D.w;
    if (s.pend) {
      for (let i = 0; i < PEND.xs.length; i++) {
        SC.q.setFromAxisAngle(SC.x, pendAngle(i, t));
        SC.p.set(PEND.xs[i], PEND.y, PEND.z);
        SC.m.compose(SC.p, SC.q, SC.s);
        s.pend.set(i, SC.m);
      }
      s.pend.flush();
    }
    if (s.pillars) {
      const { body, cap, warn } = s.pillars;
      SC.q.identity();
      let i = 0;
      for (let c = 0; c < PIL.xs.length; c++) for (let r = 0; r < PIL.zs.length; r++, i++) {
        const h = pillarH(c, r, t), w = h < 0.05 ? pillarWarn(c, r, t) : 0;
        SC.p.set(PIL.xs[c], 0, PIL.zs[r]);
        SC.s.set(1, Math.max(0.001, h), 1);
        SC.m.compose(SC.p, SC.q, SC.s);
        body.set(i, SC.m);
        SC.p.y = h + 0.03;
        SC.s.set(h > 0.05 ? 1 : 0.001, 1, h > 0.05 ? 1 : 0.001);
        SC.m.compose(SC.p, SC.q, SC.s);
        cap.set(i, SC.m);
        SC.p.y = 0;
        SC.s.setScalar(w ? 0.85 + 0.15 * Math.sin(t * 20) : 0.001);
        SC.m.compose(SC.p, SC.q, SC.s);
        warn.set(i, SC.m);
      }
      SC.s.set(1, 1, 1);
      body.flush(); cap.flush(); warn.flush();
    }
    if (s.field) kept().curtain.opacity = 0.085 + 0.03 * Math.sin(t * 2.2);
    s.bellTick?.(dt, t);
    s.gateTick?.(dt, t);
    if (!T) return;
    // the hero against the hazards
    const P = k.player?.pos;
    if (P && t - T.hitAt > 1) {
      const lx = local(k.room, P.x, P.z)[0], ld = L[1], fy = P.y - k.y0;
      if (ld > GATE.z + 0.3 && caught(lx, ld, fy, t)) knock(k, t, lx, ld, fy);
    }
    // the timer while you run; the run's limit
    if (T.phase === "run") {
      const el = t - T.start, tenth = Math.floor(el * 10);
      if (tenth !== T.tenth) (T.tenth = tenth), setTimer(timerOn(k), `${(tenth / 10).toFixed(1)} s`, el < EARLY ? "Run the gauntlet to the bell" : "Ring the champion's bell", el > LIMIT - 15 ? "#ffb340" : "#fff4dc"); // (a new string ten times a second, not every frame)
      if (el > LIMIT) {
        T.phase = "out";
        T.until = t + 3;
        setTimer(timerOn(k), "Time's up", "Begin again at the gate", "#ff6a7a");
        home(k);
      }
    } else if ((T.phase === "won" || T.phase === "out") && t > T.until) {
      if (T.phase === "won") home(k);
      T.phase = "idle";
      timerOff();
    }
  },

  parts: {
    "legends:start": (k) => {
      // the portcullis: an iron grid in the gate, up while a run is on (and while anyone's still out on the course)
      const g = new THREE.Group();
      const grid = k.mesh((bb) => {
        for (let x = -GATE.half + 0.15; x < GATE.half; x += 0.38) bb.put("toon", "box", C.iron, x, GATE.top / 2, 0, 0.08, GATE.top, 0.08);
        for (let y = 0.5; y < GATE.top; y += 0.6) bb.put("toon", "box", C.iron, 0, y, 0, GATE.half * 2, 0.08, 0.1);
        for (let x = -GATE.half + 0.15; x < GATE.half; x += 0.38) bb.put("toon", "cone", C.iron, x, -0.08, 0, 0.06, 0.18, 0.06, Math.PI);
        bb.put("glow", "box", C.gold, 0, GATE.top - 0.15, -0.06, GATE.half * 2, 0.06, 0.02);
      });
      grid.position.set(0, 0, GATE.z - 4);
      g.add(grid);
      const bar = live(k, 0, GATE.z, GATE.half * 2, 0.5, GATE.top);
      let up = 0;
      k.state.gateTick = (dt, t) => {
        const T = k.state.trial, P = k.player?.pos;
        let inCourse = false;
        if (P) inCourse = local(k.room, P.x, P.z)[1] > GATE.z + 0.4; // (never shut anyone in)
        const want = T?.phase === "run" || inCourse ? 1 : 0;
        up += (want - up) * Math.min(1, dt * (want ? 2.2 : 3));
        grid.position.y = up * (GATE.top - 0.2);
        setLive(bar, up < 0.6);
      };
      return {
        obj: g,
        done() {
          const T = k.state.trial, t = k.state.t ?? 0;
          Object.assign(T, { phase: "run", start: t, hitAt: t - 2, tenth: -1 });
          setTimer(timerOn(k), "0.0 s", "Run the gauntlet to the bell");
          k.sparks(0, 2.5, GATE.z - 0.6, C.gold, 18);
        },
      };
    },

    "legends:finish": (k) => {
      const g = new THREE.Group(), z = BELL.z - 31;
      const swing = new THREE.Group();
      swing.position.set(0, 3.7, z + 0.1);
      swing.add(k.mesh((bb) => {
        bb.put("toon", "box", C.iron, 0, -0.05, 0, 1.2, 0.18, 0.24); // the yoke
        bb.put("toon", "cyl", C.goldD, 0, -0.22, 0, 0.12, 0.2, 0.12);
        bb.put("toon", "half", C.bronze, 0, -0.45, 0, 0.42, 0.3, 0.42);
        bb.put("toon", "trunk", C.bronze, 0, -0.85, 0, 0.6, 0.8, 0.6);
        bb.put("toon", "trunk", C.bronze, 0, -0.85, 0, 0.6, 0.8, 0.6, 0, Math.PI / 7);
        bb.put("toon", "tor", "#f0b060", 0, -1.25, 0, 0.6, 0.6, 0.7, Math.PI / 2);
        bb.put("toon", "ring", C.gold, 0, -0.62, 0, 0.47, 0.47, 0.8, Math.PI / 2);
        bb.put("glow", "ring", C.gold, 0, -1.05, 0, 0.56, 0.56, 0.6, Math.PI / 2);
        bb.put("toon", "sph", C.goldD, 0, -1.35, 0, 0.13);
      }));
      const rope = k.mesh((bb) => {
        bb.put("toon", "cyl", "#e8d8a8", 0, -1.1, 0, 0.03, 2.2, 0.03);
        bb.put("toon", "sph", C.banner[0], 0, -2.25, 0, 0.09, 0.14, 0.09);
      });
      rope.position.set(0.5, 3.75, z - 0.35);
      g.add(swing, rope);
      let a = 0, w = 0, pull = 0;
      k.state.bellTick = (dt) => {
        w += (-14 * a - 0.7 * w) * dt;
        a += w * dt;
        swing.rotation.x = a;
        pull = Math.max(0, pull - dt * 2.5);
        rope.position.y = 3.75 - pull * 0.4;
      };
      return {
        obj: g,
        anim(s) {
          if (s.hit > 0.95) (w += a > 0 ? -2.4 : 2.4), (pull = 1), k.sparks(BELL.x, 2.6, BELL.z, C.gold, 8);
        },
        done() {
          const T = k.state.trial, t = k.state.t ?? 0;
          w += 4;
          for (const c of [C.gold, C.lime, "#ff4fd8", C.sky]) k.sparks(BELL.x, 2.9, BELL.z - 0.4, c, 14);
          if (T.phase === "run") {
            const el = t - T.start;
            Object.assign(T, { phase: "won", end: t, until: t + 4.5 });
            setTimer(timerOn(k), `${el.toFixed(1)} s`, "Champion! The bell rang true", "#c8ff2e");
          }
        },
      };
    },
  },

  plays: {
    "legends:start": { type: "tap", words: "Begin the trial" },
    "legends:finish": { make: ring, n: 3, words: "Pull the bell rope" },
  },
};

/** Is the hero (lx, ld, feet fy over the floor) touching a hazard at time t? */
function caught(lx, ld, fy, t) {
  const head = fy + TALL;
  // lane 1: the sweepers' bars at knee height
  for (let i = 0; i < SWEEP_A.length; i++) {
    const S = SWEEP_A[i];
    if (Math.abs(ld - S.z) < S.r + 1 && fy < S.y + 0.12 && head > S.y - 0.12 && barDist(lx, ld, S.x, S.z, t * S.w, S.r) < BODY + 0.1) return true;
  }
  // lane 2: the pendulums' blades
  if (ld > 12.4 && ld < 19) for (let i = 0; i < PEND.xs.length; i++) {
    if (Math.abs(lx - PEND.xs[i]) > BODY + 0.08) continue;
    const a = pendAngle(i, t), by = PEND.y - (PEND.L - 0.42) * Math.cos(a), bz = PEND.z - (PEND.L - 0.42) * Math.sin(a);
    if (Math.abs(ld - bz) < BODY + 0.7 && fy < by + 0.05 && head > by - 0.75) return true;
  }
  // lane 3: a pillar risen into you (or you walked into one that's up)
  if (ld > 19 && ld < 25.2) for (let c = 0; c < PIL.xs.length; c++) {
    if (Math.abs(lx - PIL.xs[c]) > PIL.half + BODY) continue;
    for (let r = 0; r < PIL.zs.length; r++) if (Math.abs(ld - PIL.zs[r]) < PIL.half + BODY && pillarH(c, r, t) > fy + 0.3) return true;
  }
  // lane 4: the twin sweep (the low bar, and the high one a quarter turn on)
  if (ld > 25.3 && ld < 30) {
    const a = t * SWEEP_D.w, d = SWEEP_D;
    if (fy < d.lo + 0.12 && head > d.lo - 0.12 && barDist(lx, ld, d.x, d.z, a, d.r) < BODY + 0.1) return true;
    if (fy < d.hi + 0.12 && head > d.hi - 0.12 && barDist(lx, ld, d.x, d.z, a + Math.PI / 2, d.r) < BODY + 0.1) return true;
  }
  return false;
}
/** Caught: sparks where it happened, back to the gate, the run over (begin again). */
function knock(k, t, lx, ld, fy) {
  const T = k.state.trial;
  T.hitAt = t;
  k.sparks(lx, fy + 1, ld, "#ff3a4a", 16);
  const was = T.phase;
  if (was === "run" || was === "idle") {
    T.phase = "out";
    T.until = t + 3;
    setTimer(timerOn(k), "Knocked back!", was === "run" ? "The trial starts over: begin again at the gate" : "Begin the trial at the gate", "#ff6a7a");
  }
  home(k);
}
/** Back to the hall, before the gate, facing it. */
function home(k) {
  const [x, z] = toWorld(k.room, ...START);
  k.player?.place?.(x, k.room.floor + 0.05, z, k.room.ry);
  k.meta?.cam?.snap?.(k.player);
  k.sparks(START[0], 1, START[1], C.gold, 10);
}

/** k.solid, keeping the collider it makes (rooms-3d.js drops it with the room) so it can be switched off and on. */
function live(k, ...args) {
  const Cs = k.meta?.colliders;
  if (!Cs?.box) return void k.solid(...args);
  const box = Cs.box;
  let got = null;
  Cs.box = (o) => (got = box.call(Cs, o));
  try { k.solid(...args); } finally { Cs.box = box; }
  return got;
}
function setLive(c, on) {
  if (!c || c.wall === on) return;
  c.wall = on;
  c.walk = on;
}

/** A trophy on a plinth's top (y): a cup, a star on a stand, or a crowned orb. */
function trophy(b, kind, y, s = 1) {
  if (kind === 0) {
    b.put("toon", "cyl", C.goldD, 0, y + 0.06 * s, 0, 0.18 * s, 0.12 * s, 0.18 * s);
    b.put("toon", "cyl", C.gold, 0, y + 0.25 * s, 0, 0.04 * s, 0.3 * s, 0.04 * s);
    b.put("toon", "half", C.gold, 0, y + 0.62 * s, 0, 0.24 * s, 0.26 * s, 0.24 * s, Math.PI);
    for (const x of [-1, 1]) b.put("toon", "tor", C.gold, x * 0.25 * s, y + 0.5 * s, 0, 0.1 * s, 0.12 * s, 0.4 * s);
  } else if (kind === 1) {
    b.put("toon", "box", C.goldD, 0, y + 0.08 * s, 0, 0.3 * s, 0.16 * s, 0.3 * s);
    b.put("toon", "cyl", C.gold, 0, y + 0.3 * s, 0, 0.03 * s, 0.3 * s, 0.03 * s);
    b.put("glow", "oct", C.gold, 0, y + 0.6 * s, 0, 0.2 * s, 0.26 * s, 0.08 * s);
  } else {
    b.put("toon", "cyl", C.goldD, 0, y + 0.1 * s, 0, 0.16 * s, 0.2 * s, 0.16 * s);
    b.put("gem", "sph", "#ff4fd8", 0, y + 0.38 * s, 0, 0.2 * s);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; b.put("toon", "cone", C.gold, Math.sin(a) * 0.12 * s, y + 0.62 * s, Math.cos(a) * 0.12 * s, 0.04 * s, 0.14 * s, 0.04 * s); }
  }
}
/** A hanging banner (its face toward local +z) whose top is at y. */
function banner(b, color, y, i) {
  b.put("toon", "cyl", C.goldD, 0, y, 0.12, 0.04, 1.5, 0.04, 0, 0, Math.PI / 2);
  b.put("toon", "box", color, 0, y - 1.3, 0.1, 1.2, 2.5, 0.04);
  b.put("toon", "pyr", color, 0, y - 2.7, 0.1, 0.85, 0.45, 0.03, Math.PI, Math.PI / 4);
  b.put("toon", "box", C.gold, 0, y - 0.25, 0.13, 1.2, 0.06, 0.02);
  b.put("glow", i % 2 ? "oct" : "ico", C.gold, 0, y - 1.2, 0.13, 0.26, 0.3, 0.03);
}
/** A round shield on a wall (its face toward local +z) centred at y. */
function shield(b, color, y) {
  b.put("toon", "cyl", color, 0, y, 0.05, 0.55, 0.08, 0.55, Math.PI / 2);
  b.put("toon", "tor", C.gold, 0, y, 0.1, 0.55, 0.55, 0.4);
  b.put("toon", "sph", C.gold, 0, y, 0.1, 0.13, 0.13, 0.08);
  for (const a of [0, Math.PI / 2]) b.put("toon", "box", C.stoneL, 0, y, 0.12, 0.08, 0.95, 0.02, 0, 0, a + Math.PI / 4);
}
