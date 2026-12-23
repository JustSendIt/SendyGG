// The rocket boosters on the Send Jet Skis and the Send Snowmobiles (jetski/model.js, sled/model.js): a pair of
// small rockets bolted either side of the back, nose forward (+z), nozzle back; one on the tail of a Send Motocross bike
// (moto/model.js), on a Send ATV's rack (atv/model.js) and behind a Send Mountain Bike's saddle (bike/model.js); a
// skier's pack (ski/gear.js) has a pair. Nitro (a double-tap of forward, ⚡, RB) lights them: a white-hot core inside an orange flame, long
// and flickering, drawn bright enough for the bloom.
//
//   const pair = rocketPair({ x, y, z, len, r, tint });  root.add(pair);  burn(pair, k, t, reduced)   k 0..1, 0 is out
//   const one = rocketOne({ y, z, len, r, tint });       (the same, one rocket on the middle line)
import * as THREE from "three";
import { PAL, neon, toy } from "./mats.js";
import { gaugeStep, onRoad } from "./roadcharge.js";

let G = null;
function geos() {
  if (G) return G;
  const flame = (r, h) => new THREE.ConeGeometry(r, h, 16, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -h / 2); // base at 0, tip at −h
  // the nozzle's bell: flaring out behind the body
  const bell = new THREE.LatheGeometry([[0.55, 0], [0.62, -0.25], [0.95, -0.85], [1.05, -1]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(Math.PI / 2); // throat at 0, flared exit at −1
  const fin = new THREE.Shape();
  fin.moveTo(0, 0);
  fin.lineTo(0, 0.9);
  fin.lineTo(1.1, -0.15);
  fin.lineTo(0.7, -0.15);
  fin.lineTo(0, 0);
  G = {
    body: new THREE.CylinderGeometry(1, 1, 1, 18).rotateX(Math.PI / 2),
    nose: new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2),
    band: new THREE.CylinderGeometry(1.04, 1.04, 0.12, 18, 1, true).rotateX(Math.PI / 2),
    bell,
    fin: new THREE.ExtrudeGeometry(fin, { depth: 0.08, bevelEnabled: false }).translate(0, 0, -0.04).rotateY(Math.PI / 2),
    core: flame(0.5, 1),
    outer: flame(0.85, 1),
    glow: new THREE.CircleGeometry(0.62, 18).rotateY(Math.PI),
    pylon: new THREE.BoxGeometry(1, 1, 1),
  };
  return G;
}
let M = null;
function mats(tint) {
  M ??= {
    shell: toy("#eef1f8", { rough: 0.22, metal: 0.35, rimStrength: 0.1 }),
    steel: toy("#7f8796", { rough: 0.32, metal: 0.85, rimStrength: 0.05 }),
    dark: toy("#22232b", { rough: 0.5, rimStrength: 0.05 }),
    // the fire: additive, brighter than 1 so the bloom takes it; the core white-blue (nitro's own hot colour)
    core: new THREE.MeshBasicMaterial({ color: new THREE.Color("#dff4ff").multiplyScalar(4), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    outer: new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff7a1a").multiplyScalar(3), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    glow: neon("#ffb340", 2.2),
    tints: new Map(),
  };
  if (!M.tints.has(tint)) M.tints.set(tint, toy(tint, { rough: 0.3, rimStrength: 0.15 }));
  return { ...M, tint: M.tints.get(tint) };
}

/** One rocket along +z, its nozzle's exit at z 0 and its nose at +len; radius r. */
function rocket(len, r, m) {
  const g = geos(), o = new THREE.Group();
  const add = (geo, mat, [sx, sy, sz], [x, y, z] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    o.add(mesh);
    return mesh;
  };
  const bellL = r * 1.1, bodyL = len - bellL - r * 1.6;
  add(g.bell, m.steel, [r, r, r * 1.1], [0, 0, bellL]); // (the throat at the body, the exit at z 0)
  add(g.body, m.shell, [r, r, bodyL], [0, 0, bellL + bodyL / 2]);
  add(g.band, m.tint, [r, r, 1], [0, 0, bellL + bodyL * 0.78]);
  add(g.band, m.tint, [r, r, 1], [0, 0, bellL + bodyL * 0.22]);
  add(g.nose, m.tint, [r, r, r * 1.6], [0, 0, bellL + bodyL]);
  for (let i = 0; i < 3; i++) {
    // three fins round the tail: each up off the body (its span along y, its chord back along −z), turned round the axis
    const f = new THREE.Mesh(g.fin, m.dark);
    f.scale.setScalar(r * 1.4);
    f.position.set(0, r * 0.9, bellL + r * 0.5);
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI * 2) / 3;
    arm.add(f);
    o.add(arm);
  }
  // the fire, out of sight until nitro lights it
  // (found by name, not kept in userData: a clone copies userData as JSON)
  const fire = new THREE.Group();
  fire.name = "fire";
  fire.userData.r = r;
  fire.visible = false;
  const core = new THREE.Mesh(g.core, m.core), outer = new THREE.Mesh(g.outer, m.outer), glow = new THREE.Mesh(g.glow, m.glow);
  core.name = "fireCore";
  outer.name = "fireOuter";
  core.scale.set(r, r, 1);
  outer.scale.set(r, r, 1);
  glow.scale.setScalar(r);
  glow.position.z = -0.005;
  core.renderOrder = outer.renderOrder = 5;
  fire.add(outer, core, glow);
  o.add(fire);
  return o;
}

/** Two rockets either side of a vehicle's back: at ±x, height y, nozzles at z (pointing back), each len long. */
export function rocketPair({ x = 0.45, y = 0.45, z = -1.7, len = 0.9, r = 0.11, tint = PAL.magenta } = {}) {
  const m = mats(tint), g = geos();
  const pair = new THREE.Group();
  pair.name = "rockets";
  for (const sx of [-1, 1]) {
    const rk = rocket(len, r, m);
    rk.position.set(sx * x, y, z);
    pair.add(rk);
    // a pylon down to the deck
    const p = new THREE.Mesh(g.pylon, m.dark);
    p.scale.set(r * 0.5, r * 1.6, len * 0.45);
    p.position.set(sx * x, y - r * 1.25, z + len * 0.5);
    pair.add(p);
  }
  return pair;
}

/** One rocket on the middle line of a vehicle's back (a motorbike's tail): height y, nozzle at z, a pylon under it. */
export function rocketOne({ y = 1.1, z = -1.2, len = 0.7, r = 0.09, tint = PAL.magenta } = {}) {
  const m = mats(tint), g = geos();
  const one = new THREE.Group();
  one.name = "rockets";
  const rk = rocket(len, r, m);
  rk.position.set(0, y, z);
  const p = new THREE.Mesh(g.pylon, m.dark);
  p.scale.set(r * 0.6, r * 1.6, len * 0.45);
  p.position.set(0, y - r * 1.25, z + len * 0.5);
  one.add(rk, p);
  return one;
}

/** Lights (k > 0) or puts out (k 0) a pair's fire (a pair, or anything holding one: a vehicle); t (s) flickers it. */
export function burn(pair, k, t = 0, reduced = false) {
  if (!pair) return;
  if (!pair.fires) {
    pair.fires = [];
    pair.traverse((o) => o.name === "fire" && pair.fires.push({ group: o, core: o.getObjectByName("fireCore"), outer: o.getObjectByName("fireOuter"), r: o.userData.r }));
  }
  const fires = pair.fires;
  for (let i = 0; i < fires.length; i++) {
    const f = fires[i];
    f.group.visible = k > 0.01;
    if (!f.group.visible) continue;
    const flick = reduced ? 1 : 1 + Math.sin(t * 41 + i * 2.1) * 0.12 + Math.sin(t * 17.3 + i) * 0.08;
    const L = f.r * (6 + 10 * k) * flick;
    f.outer.scale.set(f.r * (0.9 + 0.2 * k), f.r * (0.9 + 0.2 * k), L);
    f.core.scale.set(f.r * 0.8, f.r * 0.8, L * 0.55);
  }
}

/** Nitro's burn and recharge, s: player.js TUNE.nitro and TUNE.nitroCool (a test holds them equal). */
export const NITRO = { burn: 3, cool: 5 };
/**
 * Nitro on a vehicle (jetski.js, sled/index.js, moto/index.js): the player's own gauge (state.nitroT, state.coolT, the
 * ⚡ button) and events, as player.js runs them on foot, while the vehicle has you; on a road (p on one) it lasts, as
 * on foot (roadcharge.js). True while it burns.
 */
export function nitroStep(s, input, dt, bus, p) {
  if (input.nitro) {
    if (s.nitroT <= 0 && s.coolT <= 0) {
      s.nitroT = NITRO.burn;
      bus.emit("nitroStart", { p, ride: true });
    } else if (s.nitroT <= 0) bus.emit("nitroNotReady", { left: s.coolT });
    input.nitro = false;
  }
  const gauge = gaugeStep(s, dt, Boolean(p) && (p.y ?? 0) < 1.5 && onRoad(p.x, p.z), NITRO.burn, NITRO.cool);
  if (gauge === "end") bus.emit("nitroEnd", { p });
  else if (gauge === "ready") bus.emit("nitroReady", {});
  return s.nitroT > 0;
}
