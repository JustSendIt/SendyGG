// Sendy Skate's other rides (the Send Skate Park and Skate Island): a BMX and a stunt scooter, beside the board. Each
// rides the board's own physics (physics.js RIDES: its own pushes, pops and spins) and scores the same trick ids
// (tricks.js), shown under the ride's own names: a kickflip on a BMX is a tailwhip, a heelflip a barspin, an ollie a
// bunny hop. Built in code like the Send Mountain Bike (bike/model.js): along +z, the tyres on the ground at y 0, a small
// rocket on each (rocket.js rocketOne: W W lights it).
//
//   rideModel("bmx" | "scooter", tint)    → a Group; userData: front (bars, fork, front wheel: turn about the head tube),
//                                           bars (a barspin), whip (the frame or deck and the rear wheel: a tailwhip),
//                                           wheels [front, rear] (spin with the speed), rocket, seat ({ y, z }: where you stand)
//   RIDE_INFO[id]                          { name, icon, keys }
//   rideName(ride, name)                   a trick's name as that ride calls it
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rocketOne } from "../rocket.js";

export const RIDE_IDS = ["board", "bmx", "scooter"];
export const RIDE_INFO = {
  board: { name: "Skateboard", icon: "🛹" },
  bmx: { name: "BMX", icon: "🚲" },
  scooter: { name: "Scooter", icon: "🛴" },
};

// the tricks by the ride's own names (the ids and the points stay the board's)
const NAMES = {
  bmx: {
    Ollie: "Bunny Hop", Kickflip: "Tailwhip", Heelflip: "Barspin", "Pop Shove-it": "Turndown", "Frontside Shove-it": "X-Up", Impossible: "Decade",
    "Varial Kickflip": "Whip Barspin", "Varial Heelflip": "Double Barspin", Hardflip: "Opposite Whip", "Inward Heelflip": "Barspin Turndown",
    "Double Kickflip": "Double Whip", "Double Heelflip": "Triple Barspin", "360 Shove-it": "Tuck No-Hander", "360 Frontside Shove-it": "360 X-Up",
    "Double Impossible": "Double Decade", "360 Flip": "360 Tailwhip", "Laser Flip": "Truckdriver", "360 Hardflip": "360 Barspin", "360 Inward Heelflip": "Triple Whip",
    Indy: "No-Hander", Nosegrab: "Can-Can", Tailgrab: "Seat Grab", Melon: "One-Footer", Method: "Superman", "Crail Grab": "Tabletop", Madonna: "Nothing",
    Stalefish: "Superman Seat Grab", Benihana: "Lookback",
    "50-50": "Double Peg", Nosegrind: "Toothpick", "5-0": "Icepick", Boardslide: "Hanger", Lipslide: "Over Toothpick", "Crooked Grind": "Crooked",
    Overcrook: "Over Crooked", "Smith Grind": "Smith", "Feeble Grind": "Feeble", "Nose Manual": "Endo",
  },
  scooter: {
    Ollie: "Bunny Hop", Kickflip: "Tailwhip", Heelflip: "Barspin", "Pop Shove-it": "Heelwhip", "Frontside Shove-it": "Fingerwhip", Impossible: "Bri Flip",
    "Varial Kickflip": "Whip Barspin", "Varial Heelflip": "Double Barspin", Hardflip: "Rewind", "Inward Heelflip": "Inward Bri",
    "Double Kickflip": "Double Whip", "Double Heelflip": "Triple Barspin", "360 Shove-it": "Double Heelwhip", "360 Frontside Shove-it": "360 Fingerwhip",
    "Double Impossible": "Double Bri", "360 Flip": "360 Tailwhip", "Laser Flip": "Bri Whip", "360 Hardflip": "360 Barspin", "360 Inward Heelflip": "Triple Whip",
    Indy: "No-Footer", Nosegrab: "Can-Can", Tailgrab: "Tailgrab", Melon: "One-Footer", Method: "Superman", "Crail Grab": "Tuck No-Hander", Madonna: "Kickless",
    Stalefish: "Nac-Nac", Benihana: "Lookback",
  },
};
/** A trick's name as `ride` calls it (a combo's names are words: "Kickflip", "FS 360", "Double Backflip"…). */
export function rideName(ride, name) {
  const N = NAMES[ride];
  return (N && N[name]) || name;
}
/** How a flip trick moves a BMX's or a scooter's parts: the whole frame round (a whip) or the bars (a spin). */
export const SPIN_OF = (name) => (/Barspin|X-Up|Turndown|Truckdriver|Decade/.test(name) ? "bars" : "whip");

// ---- the models ----
const M = {};
function mats(tint) {
  const key = tint;
  if (M[key]) return M[key];
  const paint = [0x9ee81f, 0xe24fa0, 0x45e5ff, 0xffb340][((tint % 4) + 4) % 4];
  M[key] = {
    paint: new THREE.MeshStandardMaterial({ color: paint, roughness: 0.32, metalness: 0.35 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.18, metalness: 0.95 }),
    black: new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.75, metalness: 0.1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.92 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe8c46a, roughness: 0.3, metalness: 0.9 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x232428, roughness: 0.98 }),
    urethane: new THREE.MeshStandardMaterial({ color: 0xf1ecd8, roughness: 0.55 }),
  };
  return M[key];
}
const v = (x, y, z) => new THREE.Vector3(x, y, z);
/** A tube from a to b, radius r. */
function tube(a, b, r, seg = 10) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
function mesh(geos, mat, name = "") {
  const m = new THREE.Mesh(Array.isArray(geos) ? mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))) : geos, mat);
  m.castShadow = true;
  m.name = name;
  return m;
}
/** A wheel at the origin, axle along x: tyre radius R (outer), tyre thickness t, `spokes` (0: a solid core). */
function wheel(R, t, W, mt, { spokes = 36, core = null } = {}) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.TorusGeometry(R - t, t, 10, 36).rotateY(Math.PI / 2), mt.rubber));
  if (spokes) {
    g.add(mesh(new THREE.TorusGeometry(R - t * 1.9, t * 0.32, 6, 36).rotateY(Math.PI / 2), mt.chrome));
    const L = [];
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2, side = i % 2 ? 1 : -1;
      L.push(tube(v(side * W * 0.35, Math.cos(a + 0.2) * 0.022, Math.sin(a + 0.2) * 0.022), v(0, Math.cos(a) * (R - t * 1.9), Math.sin(a) * (R - t * 1.9)), 0.0022, 4));
    }
    g.add(mesh(L, mt.chrome));
    g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, W, 12).rotateZ(Math.PI / 2), mt.chrome));
  } else {
    // a stunt scooter's wheel: a urethane tyre on a hollow alloy core
    g.children[0].material = mt.urethane;
    g.add(mesh(new THREE.CylinderGeometry(R - t * 1.6, R - t * 1.6, W * 0.9, 18).rotateZ(Math.PI / 2), core ?? mt.paint));
    const holes = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; holes.push(new THREE.CylinderGeometry(0.008, 0.008, W * 0.95, 8).rotateZ(Math.PI / 2).translate(0, Math.cos(a) * (R * 0.42), Math.sin(a) * (R * 0.42))); }
    g.add(mesh(holes, mt.black));
  }
  return g;
}

const CRANK = 0.13; // m: a real one is 0.175, a Sendling's legs are short
/** Where you hold it (contact.js): your hands on the grips, your feet on the pedals or the deck. */
const touchOf = (hl, hr, fl, fr) => Object.fromEntries([["Shoulder_L", hl], ["Shoulder_R", hr], ["Leg_L", fl], ["Leg_R", fr]].map(([k, [on, at, turn = 0]]) => [k, { on, at, w: 1, turn }]));

function bmx(tint) {
  const mt = mats(tint), R = 0.254, t = 0.03, rear = -0.5, front = 0.62, HT = 0.48;
  const root = new THREE.Group();
  root.name = "ride-bmx";
  // the frame, the rear wheel, the seat, the cranks: the part a tailwhip swings round the head tube
  const whip = new THREE.Group();
  whip.name = "whip";
  whip.position.z = HT;
  const P = (x, y, z) => v(x, y, z - HT);
  const BB = P(0, 0.3, -0.04), htT = P(0, 0.74, HT - 0.03), htB = P(0, 0.6, HT + 0.02), st = P(0, 0.56, -0.17), ra = P(0, R, rear);
  const frame = [tube(BB, htB, 0.02), tube(st, htT, 0.018), tube(BB, st, 0.019), tube(htB, htT, 0.026)];
  for (const s of [-1, 1]) frame.push(tube(BB, P(s * 0.055, R, rear), 0.012), tube(st, P(s * 0.055, R, rear), 0.011));
  frame.push(tube(htT.clone().add(v(0, 0, 0.0)), BB.clone().lerp(htB, 0.35), 0.012)); // (a gusset)
  whip.add(mesh(frame, mt.paint, "frame"));
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.045, 0.22).translate(0, 0, 0.01), mt.black);
  seat.position.copy(st).add(v(0, 0.06, 0.02));
  seat.rotation.x = 0.12;
  whip.add(seat, mesh(tube(st, st.clone().add(v(0, 0.06, 0.02)), 0.014), mt.chrome));
  const wR = wheel(R, t, 0.1, mt);
  wR.position.copy(ra);
  wR.name = "wheelR";
  whip.add(wR);
  const cranks = new THREE.Group();
  cranks.name = "cranks";
  cranks.position.copy(BB);
  cranks.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.008, 24).rotateZ(Math.PI / 2).translate(0.04, 0, 0), mt.gold));
  for (const s of [-1, 1]) {
    cranks.add(mesh(new THREE.BoxGeometry(0.02, CRANK, 0.025).translate(s * 0.075, (s * CRANK) / 2, 0), mt.black));
    cranks.add(mesh(new THREE.BoxGeometry(0.12, 0.02, 0.11).translate(s * 0.14, 0, 0), mt.black));
    // (a pedal turns on its own axle: it stays level as the cranks go round)
    const pedal = cranks.children.at(-1);
    pedal.position.y = s * CRANK;
    pedal.name = s < 0 ? "pedalL" : "pedalR";
  }
  cranks.rotation.x = Math.PI / 2; // (level, as you stand on them)
  whip.add(cranks);
  const pegs = [];
  for (const s of [-1, 1]) pegs.push(new THREE.CylinderGeometry(0.019, 0.019, 0.11, 12).rotateZ(Math.PI / 2).translate(s * 0.11, ra.y, ra.z));
  whip.add(mesh(pegs, mt.chrome));
  // the front: fork, front wheel, bars (a barspin turns the bars and the fork together, so `bars` is the whole front)
  const fr = new THREE.Group();
  fr.name = "front";
  fr.position.z = HT;
  const fa = v(0, R, front - HT);
  const fork = [];
  for (const s of [-1, 1]) fork.push(tube(v(s * 0.05, 0.6, 0.02), v(s * 0.05, R, fa.z), 0.014));
  fork.push(tube(v(-0.05, 0.6, 0.02), v(0.05, 0.6, 0.02), 0.016), tube(v(0, 0.6, 0.02), v(0, 0.8, -0.04), 0.016));
  fr.add(mesh(fork, mt.chrome, "fork"));
  const wF = wheel(R, t, 0.1, mt);
  wF.position.copy(fa);
  wF.name = "wheelF";
  fr.add(wF);
  const fpegs = [];
  for (const s of [-1, 1]) fpegs.push(new THREE.CylinderGeometry(0.019, 0.019, 0.11, 12).rotateZ(Math.PI / 2).translate(s * 0.11, fa.y, fa.z));
  fr.add(mesh(fpegs, mt.chrome));
  const bars = new THREE.Group();
  bars.name = "bars";
  bars.position.set(0, 0.8, -0.04);
  // (bent back at the grips, a rise and a cross bar: wide, so the mittens pass outside a Sendling's round middle)
  const B = [];
  for (const s of [-1, 1]) B.push(tube(v(s * 0.06, 0, 0.03), v(s * 0.2, 0.12, 0.02), 0.012), tube(v(s * 0.2, 0.12, 0.02), v(s * 0.44, 0.13, -0.05), 0.012));
  B.push(tube(v(-0.06, 0, 0.03), v(0.06, 0, 0.03), 0.012), tube(v(-0.15, 0.075, 0.023), v(0.15, 0.075, 0.023), 0.01));
  bars.add(mesh(B, mt.black));
  bars.add(mesh([tube(v(-0.45, 0.131, -0.053), v(-0.32, 0.126, -0.015), 0.018), tube(v(0.32, 0.126, -0.015), v(0.45, 0.131, -0.053), 0.018)], mt.grip));
  bars.add(mesh(new THREE.BoxGeometry(0.05, 0.05, 0.06), mt.gold));
  fr.add(bars);
  root.add(whip, fr);
  const rk = rocketOne({ y: 0.56, z: -0.7 - HT, len: 0.36, r: 0.045 });
  whip.add(rk); // (on the frame: it swings round with a tailwhip)
  const pedals = [cranks.getObjectByName("pedalL"), cranks.getObjectByName("pedalR")];
  Object.assign(root.userData, { front: fr, bars, whip, wheels: [wF, wR], cranks, pedals, rocket: rk, R, touch: touchOf([bars, v(-0.385, 0.13, -0.03)], [bars, v(0.385, 0.13, -0.03)], [pedals[0], v(-0.14, 0.012, 0)], [pedals[1], v(0.14, 0.012, 0)]) });
  return root;
}

function scooter(tint) {
  const mt = mats(tint), R = 0.055, t = 0.018, rear = -0.35, front = 0.49, HT = 0.48, deckY = 0.1;
  const root = new THREE.Group();
  root.name = "ride-scooter";
  const whip = new THREE.Group();
  whip.name = "whip";
  whip.position.z = HT;
  const P = (x, y, z) => v(x, y, z - HT);
  // the deck: an alloy box (painted), the grip tape on top, the neck up to the head tube, a brake over the back wheel
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.62, 1, 1, 1).translate(0, deckY, 0.02 - HT), mt.paint);
  deck.castShadow = true;
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.004, 0.57).translate(0, deckY + 0.0195, -HT + 0.01), mt.grip);
  whip.add(deck, tape);
  whip.add(mesh([tube(P(0, deckY + 0.005, 0.31), P(0, 0.22, HT - 0.005), 0.024), tube(P(-0.04, deckY - 0.01, rear + 0.03), P(-0.04, deckY - 0.01, rear - 0.0), 0.006), tube(P(0.04, deckY - 0.01, rear + 0.03), P(0.04, deckY - 0.01, rear), 0.006)], mt.paint));
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.012, R + 0.012, 0.05, 16, 1, true, -Math.PI * 0.05, Math.PI * 0.55).rotateZ(Math.PI / 2).translate(0, R, rear - HT), mt.black);
  whip.add(brake);
  const wR = wheel(R, t, 0.024, mt, { spokes: 0, core: mt.chrome });
  wR.position.copy(P(0, R, rear));
  wR.name = "wheelR";
  whip.add(wR);
  whip.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.06, 8).rotateZ(Math.PI / 2).translate(0, R, rear - HT), mt.chrome));
  // the front: the head tube's fork and front wheel, the T-bar up to your hands (a barspin turns it all)
  const fr = new THREE.Group();
  fr.name = "front";
  fr.position.z = HT;
  const bars = new THREE.Group();
  bars.name = "bars";
  bars.add(mesh([tube(v(0, 0.17, 0), v(0, 0.28, 0.005), 0.028)], mt.chrome)); // (the head tube's clamp)
  bars.add(mesh([tube(v(0, 0.28, 0.005), v(0, 0.68, -0.02), 0.016), tube(v(-0.3, 0.68, -0.02), v(0.3, 0.68, -0.02), 0.014), tube(v(-0.07, 0.68, -0.02), v(0, 0.54, -0.015), 0.009), tube(v(0.07, 0.68, -0.02), v(0, 0.54, -0.015), 0.009)], mt.black));
  bars.add(mesh([tube(v(-0.34, 0.68, -0.02), v(-0.2, 0.68, -0.02), 0.019), tube(v(0.2, 0.68, -0.02), v(0.34, 0.68, -0.02), 0.019)], mt.grip));
  bars.add(mesh([tube(v(-0.022, 0.17, 0.0), v(-0.022, R, front - HT), 0.009), tube(v(0.022, 0.17, 0.0), v(0.022, R, front - HT), 0.009)], mt.chrome));
  const wF = wheel(R, t, 0.024, mt, { spokes: 0, core: mt.chrome });
  wF.position.set(0, R, front - HT);
  wF.name = "wheelF";
  bars.add(wF);
  fr.add(bars);
  root.add(whip, fr);
  const rk = rocketOne({ y: 0.05, z: -0.46 - HT, len: 0.26, r: 0.035 });
  whip.add(rk); // (under the deck's tail)
  Object.assign(root.userData, { front: fr, bars, whip, wheels: [wF, wR], cranks: null, rocket: rk, R, touch: touchOf([bars, v(-0.27, 0.68, -0.02)], [bars, v(0.27, 0.68, -0.02)], [whip, v(-0.04, deckY + 0.022, 0.12 - HT), -0.12], [whip, v(0.05, deckY + 0.022, -0.17 - HT), 0.45]) });
  return root;
}

/**
 * Drawn at a Sendling's size, as the board is (scene.js BOARD_SCALE): a Sendling stands with its feet 0.94 m apart and
 * its hands about 1 m up, so a real 20" BMX is drawn 1.3× and a real scooter (a 50 cm deck) 1.55×.
 */
export const RIDE_SCALE = { board: 1.4, bmx: 1.3, scooter: 1.55 };
/** How far over the bars you lean, rad (a BMX is ridden low, a scooter stood up). */
export const RIDE_LEAN = { bmx: 0.12, scooter: 0.02 };
/** Where you are on it (avatar.js jetSeat, m over the ground and along it): your hips, stood up on the pedals or deck. */
export const RIDE_SEAT = { bmx: { y: 0.9, z: -0.26 }, scooter: { y: 0.58, z: -0.2 } };

/** A grab as you're drawn holding it on a BMX or scooter (a trick id not here: the superman). */
export const GRAB_POSE = { indy: "nohands", madonna: "nohands", crail: "nohands", nosegrab: "cancan", melon: "cancan", benihana: "cancan" };

const EU = new THREE.Euler(0, 0, 0, "YXZ");
/**
 * You (or another skater: others.js), stood up on a BMX or scooter turned `q` (in your own frame, your heading out of it):
 * over the pedals, your hands on the bars, turned with it. mo: avatar.motion; hold: a grab's pose, or null.
 */
export function standOn(mo, seat, q, { air = false, hold = null, lean = 0.2, steer = 0, dt = 0, reduced = false } = {}) {
  EU.setFromQuaternion(q);
  mo.board = false;
  mo.ski = 0;
  mo.boardKick = 0;
  mo.jet = air ? 2 : 1;
  mo.jetSeat = seat;
  mo.jetStand = 1;
  mo.jetPitch = -EU.x;
  mo.jetYaw = EU.y;
  mo.jetRoll = EU.z;
  if (hold) mo.jetPose = hold;
  mo.jetPoseK = Math.max(0, Math.min(1, (mo.jetPoseK ?? 0) + ((hold ? 1 : 0) - (mo.jetPoseK ?? 0)) * Math.min(1, dt * (reduced ? 30 : 10))));
  if (!hold && mo.jetPoseK < 0.02) mo.jetPose = null;
  mo.jetLean = lean;
  mo.jetSteer = steer;
}
/** A BMX's or scooter's parts: a tailwhip's turn, a barspin's, the bars into a corner (−1 … 1), the wheels rolled on (rad). */
export function turnParts(ud, { whip = 0, bars = 0, steer = 0, roll = 0, pedal = false } = {}) {
  if (ud.whip) ud.whip.rotation.y = whip;
  if (ud.bars) ud.bars.rotation.y = bars;
  if (ud.front) ud.front.rotation.y = -steer * 0.3;
  for (const w of ud.wheels ?? []) if (w) w.rotation.x += roll;
  if (ud.cranks) {
    if (pedal) ud.cranks.rotation.x += roll * 0.45;
    // coasting or in the air: the cranks ease level, a foot fore and a foot aft
    else ud.cranks.rotation.x += (Math.round((ud.cranks.rotation.x - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2 - ud.cranks.rotation.x) * 0.2;
    for (const p of ud.pedals ?? []) p.rotation.x = -ud.cranks.rotation.x;
  }
}
/** Which hands and feet hold on now: a tailwhip lets the feet go, a barspin the hands, a grab's pose its own. */
export function holdOn(mo, ud, { whip = 0, bars = 0, hold = null } = {}) {
  const T = ud.touch;
  if (!T) return void (mo.touch = null);
  const hands = bars || hold === "nohands" ? 0 : 1, feet = whip || hold === "superman" ? 0 : 1;
  T.Shoulder_L.w = T.Shoulder_R.w = hands;
  T.Leg_L.w = hold === "cancan" ? 0 : feet;
  T.Leg_R.w = feet;
  mo.touch = T;
}

/** A fresh BMX or scooter (tint 0 lime, 1 magenta, 2 cyan, 3 gold), at a Sendling's size; null for the board (scene.js). */
export function rideModel(ride, tint = 0) {
  const root = ride === "bmx" ? bmx(tint) : ride === "scooter" ? scooter(tint) : null;
  if (!root) return null;
  root.scale.setScalar(RIDE_SCALE[ride]);
  root.userData.seat = RIDE_SEAT[ride];
  return root;
}
