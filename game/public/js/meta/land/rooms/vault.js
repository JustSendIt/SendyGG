// The Vault's inside (realm/citadel/rooms.js "vault"): Vault Run. The front hall with the deposit counter behind its
// brass grille, three halls walled with deposit boxes, the great round door in the strongroom's steel wall, and the
// strongroom behind it: gold on pallets, the gem cases, and the box wall across the far end.
//
// Vault Run: sign the ledger at the counter and lift your box (it's in your hands from then on), carry it down the
// halls, turn the door's lock dial to each mark (the dial on the door turns with the play's pointer; every mark draws
// a third of the bolts), the wheel spins and the door swings in; then slide the box into its slot in the box wall.
// The door shuts itself again once you're back out of the strongroom. This run is how the Vault is used: the box
// carries what the Vault sheet put on order to bank (the server banks it as it takes the box wall's work), and the
// box wall hands over any withdrawal waiting at the counter.
//
// Moving parts: the counter's box, ledger and quill; the door on its hinge (its wheel, its dial, its bolts), with two
// colliders that trade places as it swings (shut: the doorway is blocked; open: the door's own leaf is); the slot in
// the box wall with its little door and lamp; the gems turning in their cases.

import * as THREE from "three";
import { folkColors, folkSoup } from "../../folk.js";

const COUNTER = { x0: 1.6, x1: 10.5, z0: 5.9, z1: 6.7, top: 1.1 };
const WALL = { z0: 19, z1: 20.4 }; // the strongroom's wall (ld)
const DOOR = { r: 2.3, cy: 2.3, hx: -2.35, hz: 19.8, z0: -0.95, z1: -0.05 }; // hinge at (hx, hz); the leaf from z0 to z1 in front of it
const HOLE = 2.5; // the doorway's radius in the wall (its centre at DOOR.cy)
const SWING = 1.6; // rad the door swings in (a little past square)
const SLOT = { x: 6, z: 28.8, y: 1.25 }; // the free slot in the box wall (lx, wall face ld, height)
const C = {
  steel: "#8b9cc4", steelD: "#46506e", plate: "#a9b6d6", back: "#20232f", brass: "#d8b050", brassD: "#a8823a", gold: "#ffc933",
  marble: "#ece6f2", marbleD: "#bdb4cc", wood: "#6a4630", woodD: "#4a3022", velvet: "#8a1f45", lamp: "#9fe0ff", ok: "#4dff7a",
};

let CARRY = null; // the deposit box in your hands (one, reused: rooms-3d adds it to the scene and takes it away)
let MATS = null; // the slot lamp's own color (never the land's glow)
const mats = (THREE) => (MATS ??= { lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(C.brass).multiplyScalar(1.6) }) });

export default {
  look: { finish: "vault" }, // (the house style: rooms-finish.js)
  keeperColor: "#6a5acd",
  build(k) {
    const { b } = k;
    k.at(0, 0);
    if (k.room.keeper) k.post(k.room.keeper.lx, k.room.keeper.ld, 0.32, 1.8); // (the keeper rooms-3d.js stands at its post)
    // the floor: polished bands down the halls, a brass compass inlaid in the front hall
    for (const x of [-6.7, 0, 6.7]) b.put("toon", "box", "#3d4260", x, 0.006, 14.3, x ? 4.6 : 6.4, 0.012, 9.4);
    b.put("toon", "cyl", C.marbleD, 0, 0.008, 7.6, 2.4, 0.016, 2.4);
    b.put("toon", "ring", C.brass, 0, 0.02, 7.6, 2.2, 2.2, 1, Math.PI / 2);
    b.put("toon", "ring", C.brass, 0, 0.02, 7.6, 1.3, 1.3, 1, Math.PI / 2);
    for (let i = 0; i < 8; i++) b.put("toon", "pyr", i % 2 ? C.brassD : C.brass, Math.sin((i * Math.PI) / 4) * 1.1, 0.02, 7.6 + Math.cos((i * Math.PI) / 4) * 1.1, 0.16, 0.02, i % 2 ? 0.5 : 0.9, 0, (i * Math.PI) / 4);
    // over the door, the Vault's seal
    b.put("toon", "cyl", C.steelD, 0, 6.4, 0.05, 1.3, 0.1, 1.3, Math.PI / 2);
    b.put("toon", "ring", C.brass, 0, 6.4, 0.12, 1.2, 1.2, 1);
    b.put("glow", "oct", C.lamp, 0, 6.4, 0.2, 0.45, 0.6, 0.12);

    // the keeper's desk, by the way in
    k.at(-4, 4.1);
    b.put("toon", "box", C.woodD, 0, 0.45, 0, 2.2, 0.9, 0.8);
    b.put("toon", "box", C.marble, 0, 0.93, 0, 2.4, 0.08, 0.95);
    b.put("toon", "box", C.velvet, 0, 0.98, 0.05, 0.6, 0.02, 0.42); // the blotter
    b.put("toon", "cyl", C.brass, 0.85, 1.08, 0.1, 0.07, 0.18, 0.07); // a lamp
    b.put("glow", "sph", "#ffe2a0", 0.85, 1.25, 0.1, 0.12);
    k.solid(-4, 4.1, 2.4, 0.95, 1);

    // the deposit counter: marble on dark wood, a brass grille over it, its window where you stand
    const cx = (COUNTER.x0 + COUNTER.x1) / 2, cw = COUNTER.x1 - COUNTER.x0, cz = (COUNTER.z0 + COUNTER.z1) / 2;
    k.at(0, 0);
    b.put("toon", "box", C.woodD, cx, 0.52, cz, cw, 1.04, 0.8);
    for (let x = COUNTER.x0 + 0.5; x < COUNTER.x1; x += 1) b.put("toon", "box", C.wood, x, 0.55, COUNTER.z0 - 0.02, 0.8, 0.7, 0.04); // panels
    b.put("toon", "box", C.marble, cx, COUNTER.top, cz, cw + 0.1, 0.1, 0.92);
    for (let x = COUNTER.x0 + 0.1; x <= COUNTER.x1; x += 0.22) {
      if (x > 3.15 && x < 4.85) continue; // the window
      b.put("toon", "cyl", C.brass, x, 1.85, cz + 0.2, 0.025, 1.4, 0.025);
    }
    b.put("toon", "box", C.brass, cx, 2.58, cz + 0.2, cw, 0.08, 0.08);
    b.put("toon", "box", C.brass, cx, 1.18, cz + 0.2, cw, 0.05, 0.06);
    b.put("toon", "arch", C.brass, 4, 2.05, cz + 0.2, 0.82, 0.5, 0.6); // over the window
    b.put("glow", "box", C.lamp, 4, 2.5, cz + 0.16, 1.2, 0.05, 0.02);
    k.solid(cx, cz, cw + 0.1, 0.95, 2.7);
    // behind it: the clerk at his ledgers, the clerks' own box wall, a panel closing the side
    k.at(7.4, 7.7, Math.PI);
    figure(b, "#5a6aa8");
    b.put("toon", "box", C.wood, 0, 0.75, -0.6, 1.4, 0.06, 0.6); // his desk
    k.solid(7.4, 7.7, 0.8, 0.8, 1.8);
    k.at(0, 0);
    b.put("toon", "box", C.back, (COUNTER.x0 + 11) / 2, 1.8, 9.3, 11 - COUNTER.x0, 3.6, 0.6);
    boxGrid(k, (COUNTER.x0 + 11) / 2 - 0.2, 8.99, Math.PI, 11 - COUNTER.x0 - 0.6, 0.2, 3.4);
    k.solid((COUNTER.x0 + 11) / 2, 9.3, 11 - COUNTER.x0, 0.6, 3.6);
    k.at(0, 0);
    b.put("toon", "box", C.wood, COUNTER.x0, 1.3, 7.85, 0.16, 2.6, 2.3);
    k.solid(COUNTER.x0, 7.85, 0.2, 2.3, 2.6);
    // a bench for the waiting
    k.at(-9.6, 7.6, Math.PI / 2);
    b.put("toon", "box", C.wood, 0, 0.45, 0, 2.6, 0.1, 0.6);
    b.put("toon", "box", C.wood, 0, 0.9, -0.28, 2.6, 0.8, 0.08);
    for (const x of [-1.1, 1.1]) b.put("toon", "box", C.woodD, x, 0.22, 0, 0.1, 0.45, 0.5);
    k.solid(-9.6, 7.6, 0.7, 2.6, 1.3);

    // the halls: two double-faced box walls down the middle, a box wall along each side
    for (const s of [-1, 1]) {
      k.at(0, 0);
      b.put("toon", "box", C.back, s * 3.8, 2.3, 13.5, 0.6, 4.6, 7);
      b.put("toon", "box", C.steelD, s * 3.8, 4.68, 13.5, 0.7, 0.16, 7.1);
      b.put("toon", "box", C.steelD, s * 3.8, 2.3, 10, 0.72, 4.6, 0.14);
      b.put("toon", "box", C.steelD, s * 3.8, 2.3, 17, 0.72, 4.6, 0.14);
      boxGrid(k, s * 3.49, 13.5, (-s * Math.PI) / 2, 6.8, 0.15, 4.5);
      boxGrid(k, s * 4.11, 13.5, (s * Math.PI) / 2, 6.8, 0.15, 4.5);
      k.solid(s * 3.8, 13.5, 0.72, 7.1, 4.8);
      // the side walls: boxes from the front hall to the strongroom's wall
      k.at(0, 0);
      b.put("toon", "box", C.back, s * 10.15, 2.5, 14.3, 1.7, 5, 9.4);
      b.put("toon", "box", C.steelD, s * 9.3, 5.05, 14.3, 0.2, 0.14, 9.4);
      boxGrid(k, s * 9.29, 14.3, (-s * Math.PI) / 2, 9.2, 0.15, 4.95);
      k.solid(s * 10.15, 14.3, 1.7, 9.4, 5.1);
    }
    // lamps over the halls, hung from the beams
    for (const x of [-6.7, 0, 6.7]) for (const z of [11, 15]) {
      k.at(x, z);
      b.put("toon", "cyl", C.brassD, 0, 8.2, 0, 0.02, 1.4, 0.02);
      b.put("toon", "cone", C.brass, 0, 7.45, 0, 0.42, 0.3, 0.42);
      b.put("glow", "sph", "#dff2ff", 0, 7.25, 0, 0.22);
    }

    // the strongroom's wall: steel, the round doorway through it, a thick ring round that
    const { z0, z1 } = WALL, zm = (z0 + z1) / 2, dz = z1 - z0, cy = DOOR.cy, H = k.room.h;
    k.at(0, 0);
    b.put("toon", "box", C.steelD, -6.75, H / 2, zm, 8.5, H, dz);
    b.put("toon", "box", C.steelD, 6.75, H / 2, zm, 8.5, H, dz);
    b.put("toon", "box", C.steelD, 0, (cy + HOLE + H) / 2, zm, 5, H - cy - HOLE, dz);
    for (let y = 0.1; y < cy + HOLE; y += 0.2) { // what's outside the round hole in its square: slabs following the circle
      const dy = Math.abs(y - cy), half = dy < HOLE ? Math.sqrt(HOLE * HOLE - dy * dy) : 0;
      if (half >= 2.5) continue;
      for (const s of [-1, 1]) b.put("toon", "box", C.steelD, (s * (half + 2.5)) / 2, y, zm, 2.5 - half, 0.21, dz);
    }
    b.put("toon", "tor", C.steel, 0, cy, z0 - 0.02, HOLE + 0.12, HOLE + 0.12, 0.9);
    b.put("toon", "tor", C.steel, 0, cy, z1 + 0.02, HOLE + 0.12, HOLE + 0.12, 0.9);
    for (let i = 0; i < 24; i++) { // rivets round the ring
      const a = (i / 24) * Math.PI * 2;
      b.put("toon", "sph", C.brass, Math.sin(a) * (HOLE + 0.48), cy + Math.cos(a) * (HOLE + 0.48), z0 - 0.08, 0.07);
    }
    b.put("toon", "box", C.steel, 0, 0.02, zm, 3.4, 0.04, dz + 0.2); // the threshold plate
    b.put("glow", "box", C.lamp, 0, 0.05, z0 - 0.15, 3, 0.02, 0.05);
    // the wall's face: steel panels, two lamps, the plate over the door
    for (const s of [-1, 1]) {
      for (let x = 3.6; x < 11; x += 2.4) b.put("toon", "box", C.steel, s * x, 3.2, z0 - 0.03, 2.2, 6, 0.06);
      b.put("toon", "box", C.brass, s * 3.3, 5.6, z0 - 0.15, 0.3, 0.5, 0.25);
      b.put("glow", "sph", C.lamp, s * 3.3, 5.95, z0 - 0.2, 0.17);
    }
    b.put("toon", "box", C.steel, 0, cy + HOLE + 0.95, z0 - 0.06, 3.2, 0.7, 0.08);
    b.put("glow", "box", C.lamp, 0, cy + HOLE + 0.95, z0 - 0.11, 2.6, 0.1, 0.02);
    k.solid(-6.75, zm, 8.5, dz, H); // the wall either side, and over the doorway
    k.solid(6.75, zm, 8.5, dz, H);
    k.solid(0, zm, 5, dz, H - 4.6, 4.6);
    for (const s of [-1, 1]) k.solid(s * 2.05, zm, 1.1, dz, 1.0); // the doorway's round foot: you pass through its middle

    // the strongroom: the box wall across the far end (the free slot left open), gold on pallets, gem cases
    k.at(0, 0);
    b.put("toon", "box", C.back, 0, 3, 29.4, 22, 6, 1.2);
    boxGrid(k, 0, SLOT.z, Math.PI, 21, 0.125, 5.975, { cw: 0.6, ch: 0.45, skip: (x, y) => Math.abs(-x - SLOT.x) < 0.3 && Math.abs(y - SLOT.y) < 0.2 }); // (a cell's centre falls on the slot)
    b.put("toon", "box", C.steelD, 0, 6.05, SLOT.z - 0.05, 22, 0.16, 0.25);
    k.solid(0, 29.4, 22, 1.25, 6.2);
    for (const [x, z] of [[-7.4, 23.2], [-7.4, 26.2], [-4.6, 27]]) {
      k.at(x, z);
      b.put("toon", "box", C.wood, 0, 0.12, 0, 2, 0.24, 1.4); // the pallet
      for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) for (let j = 0; j < 3 - row; j++) // bars, stacked to a pyramid
        b.put("toon", "box", (i + j + row) % 3 ? C.gold : "#ffd75a", -0.66 + (i + row * 0.5) * 0.44, 0.32 + row * 0.16, -0.42 + (j + row * 0.5) * 0.42, 0.4, 0.15, 0.2);
      k.solid(x, z, 2.05, 1.45, 0.8);
    }
    k.at(-9.4, 21.6);
    b.put("toon", "box", C.wood, 0, 0.4, 0, 1.6, 0.8, 1.1); // a coin chest, lid up
    b.put("toon", "box", C.brass, 0, 0.4, 0, 1.64, 0.1, 1.14);
    b.put("toon", "box", C.wood, 0, 1.15, -0.62, 1.6, 0.7, 0.08, -0.35);
    for (let i = 0; i < 7; i++) b.put("toon", "cyl", C.gold, -0.55 + (i % 4) * 0.36, 0.84 + (i > 3 ? 0.06 : 0), -0.25 + (i > 3 ? 0.4 : 0), 0.16, 0.05, 0.16);
    b.put("toon", "half", C.gold, 0, 0.8, 0.05, 0.6, 0.18, 0.4);
    k.solid(-9.4, 21.6, 1.65, 1.2, 1.4);
    for (const z of [22.4, 25.4]) { // the gem cases (their gems turn: update's)
      k.at(8.9, z);
      b.put("toon", "box", C.marble, 0, 0.5, 0, 0.9, 1, 0.9);
      b.put("toon", "box", C.brass, 0, 1.02, 0, 0.96, 0.06, 0.96);
      b.put("glow", "box", C.lamp, 0, 1.06, 0, 0.6, 0.02, 0.6);
      k.solid(8.9, z, 0.95, 0.95, 1.1);
    }
    for (const x of [-5, 5]) { // lamps in the strongroom
      k.at(x, 24.5);
      b.put("toon", "cyl", C.brassD, 0, 8.4, 0, 0.02, 1.1, 0.02);
      b.put("toon", "cone", C.brass, 0, 7.75, 0, 0.5, 0.32, 0.5);
      b.put("glow", "sph", "#fff0c8", 0, 7.55, 0, 0.26);
    }
    k.state.gems = [22.4, 25.4].map((z, i) => k.place(k.mesh((bb) => {
      bb.put("gem", "oct", i ? "#ff4fd8" : "#4fe0ff", 0, 0, 0, 0.22, 0.3, 0.22);
      bb.put("gem", "ico", i ? "#c8ff2e" : "#ffd23a", 0.2, -0.14, 0.12, 0.09);
    }), 8.9, z, 0, 1.45));
  },

  update(dt, t, k) {
    const s = k.state;
    s.t = t;
    if (s.gems) for (let i = 0; i < s.gems.length; i++) (s.gems[i].rotation.y += dt * (0.5 + i * 0.2)), (s.gems[i].position.y = 1.45 + Math.sin(t * 1.4 + i * 2) * 0.05);
    // the counter sets out the next box a few seconds after you take one
    if (s.counterBox && !s.counterBox.visible && t > (s.boxBack ?? 0)) s.counterBox.visible = true;
    // the seated box's slot stays shut a while, then the next free slot opens
    if (s.slot && s.slot.seatedAt != null && t - s.slot.seatedAt > 9) s.slot.reset();
    s.slotStep?.(dt);
    door(dt, t, k);
  },

  parts: {
    "vault:counter": (k) => {
      const { THREE } = k, g = new THREE.Group(), top = COUNTER.top + 0.05;
      const box = k.mesh((b) => depositBox(b));
      box.position.set(0, top + 0.17, 1.3);
      const ledger = k.mesh((b) => {
        b.put("toon", "box", "#5a2a3a", 0, 0.015, 0, 0.62, 0.03, 0.42);
        b.put("toon", "box", "#f4ecd8", -0.15, 0.04, 0, 0.29, 0.02, 0.38, 0, 0, 0.04);
        b.put("toon", "box", "#f4ecd8", 0.15, 0.04, 0, 0.29, 0.02, 0.38, 0, 0, -0.04);
        for (let i = 0; i < 6; i++) b.put("toon", "box", "#7a7490", -0.15, 0.052, -0.13 + i * 0.05, 0.22, 0.004, 0.012);
      });
      ledger.position.set(-0.75, top, 1.2);
      ledger.rotation.y = 0.25;
      const ink = k.mesh((b) => { for (let i = 0; i < 4; i++) b.put("toon", "box", "#2a2440", 0, 0.004, i * 0.05, 0.2, 0.004, 0.014); });
      ink.position.set(0.15, 0.05, -0.12);
      ink.scale.z = 0.001;
      ledger.add(ink);
      const quill = k.mesh((b) => {
        b.put("toon", "cone", "#f4f0ff", 0, 0.16, 0, 0.05, 0.32, 0.012);
        b.put("toon", "cyl", "#2a2440", 0, -0.01, 0, 0.008, 0.06, 0.008);
      });
      quill.position.set(-0.55, top + 0.12, 1.15);
      quill.rotation.z = -0.5;
      g.add(box, ledger, quill);
      k.state.counterBox = box;
      let lift = 0, write = 0, full = false;
      return {
        obj: g,
        carryMesh: () => carry(k),
        anim(s, dt) {
          if (s.active) full = (s.value ?? 0) >= 0.999;
          const v = s.active ? s.value ?? 0 : full ? 1 : 0;
          if (s.hit > 0.95 && v < 0.99) (write = 1), k.sparks(3.4, top + 0.3, 6.3, "#9fe0ff", 4);
          write = Math.max(0, write - dt * 1.6);
          ink.scale.z = s.active || full ? Math.min(1, 0.25 + v * 1.5) : 0.001;
          quill.position.x = -0.55 + Math.sin((1 - write) * Math.PI * 3) * 0.08 * write;
          quill.position.y = top + 0.06 + 0.06 * (1 - write);
          lift += ((v >= 0.5 ? 1 : 0) - lift) * Math.min(1, dt * 8);
          box.position.y = top + 0.17 + lift * 0.3;
          box.position.z = 1.3 - lift * 0.4;
        },
        done() {
          full = false;
          lift = 0;
          box.visible = false;
          box.position.set(0, top + 0.17, 1.3);
          ink.scale.z = 0.001;
          k.state.boxBack = (k.state.t ?? 0) + 5;
        },
      };
    },

    "vault:dial": (k) => {
      const { THREE } = k, { r, cy, z0, z1 } = DOOR, zc = (z0 + z1) / 2;
      // the door hangs on its hinge (placed here, so it swings with everything on it); the station's part is the door
      const hinge = new THREE.Group();
      const leaf = k.mesh((b) => {
        b.put("toon", "cyl", C.steel, r, cy, zc, r, z1 - z0, r, Math.PI / 2);
        b.put("toon", "cyl", C.steel, r, cy, zc, r, z1 - z0, r, Math.PI / 2, Math.PI / 12);
        b.put("toon", "disc", C.plate, r, cy, z0 - 0.005, r - 0.04, 1, r - 0.04, -Math.PI / 2);
        b.put("toon", "ring", C.steelD, r, cy, z0 - 0.02, r - 0.22, r - 0.22, 1.4);
        b.put("toon", "ring", C.steelD, r, cy, z0 - 0.02, 1.25, 1.25, 1.2);
        b.put("toon", "disc", C.steel, r, cy, z0 - 0.03, 1.2, 1, 1.2, -Math.PI / 2);
        for (let i = 0; i < 20; i++) { // rivets
          const a = (i / 20) * Math.PI * 2;
          b.put("toon", "sph", C.brass, r + Math.sin(a) * (r - 0.12), cy + Math.cos(a) * (r - 0.12), z0 - 0.04, 0.06);
        }
        b.put("toon", "cyl", C.steelD, r, cy, z0 - 0.08, 0.7, 0.16, 0.7, Math.PI / 2); // the dial's bezel
        b.put("toon", "ring", C.brass, r, cy, z0 - 0.17, 0.68, 0.68, 1);
        b.put("glow", "cone", "#ff4fd8", r, cy + 0.78, z0 - 0.12, 0.09, 0.16, 0.04, 0, 0, Math.PI); // its index, pointing down
        b.put("toon", "cyl", C.brassD, r - 1.25, cy - 0.95, z0 - 0.1, 0.2, 0.2, 0.2, Math.PI / 2); // the wheel's boss
        for (const y of [0.9, 3.7]) { // the hinges: knuckles on the left edge, straps across
          b.put("toon", "cyl", C.steelD, 0, y, 0, 0.2, 0.8, 0.2);
          b.put("toon", "box", C.steelD, 0.55, y, -0.3, 1.1, 0.34, 0.12);
        }
        b.put("toon", "box", C.brass, r * 2 - 0.3, cy, z0 - 0.08, 0.14, 0.9, 0.14); // a pull on the free edge
      });
      const bolts = k.mesh((b) => {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + 0.31;
          if (Math.sin(a) < -0.9) continue; // (none on the hinge side)
          b.put("toon", "cyl", C.brass, Math.sin(a) * (r + 0.16), Math.cos(a) * (r + 0.16), 0, 0.09, 0.6, 0.09, 0, 0, -a);
        }
      });
      bolts.position.set(r, cy, zc);
      const wheel = k.mesh((b) => {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI;
          b.put("toon", "cyl", C.brass, 0, 0, 0, 0.045, 1.1, 0.045, 0, 0, a);
          for (const s of [-1, 1]) b.put("toon", "sph", C.brass, -Math.sin(a) * s * 0.55, Math.cos(a) * s * 0.55, 0, 0.08);
        }
        b.put("toon", "cyl", C.brassD, 0, 0, 0.05, 0.16, 0.2, 0.16, Math.PI / 2);
      });
      wheel.position.set(r - 1.25, cy - 0.95, z0 - 0.3);
      const dial = k.mesh((b) => { // the combination dial, in the door's middle: a face of ticks, a knob to turn it by
        b.put("toon", "cyl", C.marble, 0, 0, 0, 0.56, 0.1, 0.56, Math.PI / 2);
        b.put("toon", "cyl", C.marble, 0, 0, 0, 0.56, 0.1, 0.56, Math.PI / 2, Math.PI / 12);
        b.put("toon", "ring", C.brass, 0, 0, -0.055, 0.56, 0.56, 1.2);
        for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; b.put("toon", "box", "#2a2440", Math.sin(a) * 0.47, Math.cos(a) * 0.47, -0.055, 0.02, i % 5 ? 0.06 : 0.13, 0.01, 0, 0, -a); }
        b.put("toon", "cyl", C.steelD, 0, 0, -0.08, 0.24, 0.08, 0.24, Math.PI / 2);
        b.put("toon", "cyl", C.brassD, 0, 0, -0.16, 0.17, 0.16, 0.17, Math.PI / 2); // the knob
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.put("toon", "box", C.brass, Math.sin(a) * 0.17, Math.cos(a) * 0.17, -0.16, 0.03, 0.03, 0.16, 0, 0, -a); }
      });
      dial.position.set(r, cy, z0 - 0.2);
      const notch = k.mesh((b) => b.put("glow", "box", C.ok, 0, 0.38, -0.07, 0.07, 0.16, 0.02));
      dial.add(notch);
      hinge.add(leaf, bolts, wheel, dial);
      k.place(hinge, DOOR.hx, DOOR.hz);
      // the doorway is held shut by one collider, the open leaf by another: they trade places as the door swings
      const shut = live(k, 0, (WALL.z0 + WALL.z1) / 2 - 0.2, 3.2, 1.9, 4.8);
      const open = live(k, DOOR.hx + 0.45, DOOR.hz + r + 0.05, 0.95, r * 2 + 0.1, 4.8);
      setLive(open, false);
      const D = (k.state.door = { hinge, wheel, bolts, dial, shut, open, phase: "shut", a: 0, spin: 0, unbolt: 0, closeAt: Infinity, ptr: 0 });
      let shake = 0;
      return {
        obj: hinge,
        anim(s, dt) {
          if (D.phase !== "shut") return;
          const p = s.p;
          if (!p) return void (D.unbolt = D.unbolt >= 0.999 ? 1 : 0); // walked off: the bolts slide home again (a finished dial waits for done)
          D.ptr = p.meter.pointer;
          notch.rotation.z = p.meter.mark * Math.PI * 2; // (the dial turns -pointer: the mark is under the index at pointer = mark)
          if (s.hit > 0.95) k.sparks(DOOR.hx + r, cy + 0.6, WALL.z0 - 0.5, C.ok, 8), (D.unbolt = p.meter.value);
          if (s.miss > 0.95) shake = 1;
          shake = Math.max(0, shake - dt * 5);
          dial.position.x = r + Math.sin(shake * 40) * 0.025 * shake;
        },
        done() {
          D.unbolt = 1;
          D.phase = "unlock";
        },
      };
    },

    "vault:shelf": (k) => {
      const { THREE } = k, g = new THREE.Group(), zf = SLOT.z - 27, y = SLOT.y;
      g.add(k.mesh((b) => {
        b.put("toon", "box", "#0c0d14", 0, y, zf + 0.29, 0.6, 0.44, 0.6); // the slot's dark inside
        b.put("toon", "box", C.brass, 0, y + 0.23, zf - 0.01, 0.62, 0.03, 0.03);
        b.put("toon", "box", C.brass, 0, y - 0.23, zf - 0.01, 0.62, 0.03, 0.03);
        for (const x of [-0.3, 0.3]) b.put("toon", "box", C.brass, x, y, zf - 0.01, 0.03, 0.46, 0.03);
      }));
      const box = k.mesh((b) => depositBox(b));
      box.visible = false;
      const flap = k.mesh((b) => {
        b.put("toon", "box", C.plate, -0.27, 0, 0, 0.54, 0.38, 0.04);
        b.put("toon", "box", C.brass, -0.46, 0, -0.03, 0.04, 0.12, 0.03);
      });
      flap.position.set(0.28, y, zf - 0.03);
      const lamp = k.mesh((b) => b.put("glow", "sph", "#ffffff", 0, 0, 0, 0.07));
      lamp.position.set(0, y + 0.36, zf - 0.04);
      lamp.traverse((o) => { if (o.isMesh) o.material = mats(THREE).lamp; });
      g.add(box, flap, lamp);
      let slide = 0, shut = 0, seated = false, pending = null;
      const step = () => { // the flap and the box (between plays too: update runs this)
        flap.rotation.y = -1.9 * (1 - shut);
        box.position.set(0, y, zf - 0.35 + slide * 0.62);
      };
      const slot = (k.state.slot = {
        seatedAt: null,
        reset() { slot.seatedAt = null; seated = false; slide = 0; box.visible = false; mats(THREE).lamp.color.set(C.brass).multiplyScalar(1.6); },
      });
      k.state.slotStep = (dt) => {
        if (pending != null && !seated && (k.state.t ?? 0) - pending > 3) { // the server said no: the box is back in your hands
          pending = null;
          if (CARRY) CARRY.visible = true;
          box.visible = false;
          slide = 0;
          step();
        }
        const want = seated ? 1 : 0;
        if (shut !== want) (shut = want > shut ? Math.min(1, shut + dt * 3) : Math.max(0, shut - dt * 2)), step();
      };
      mats(THREE).lamp.color.set(C.brass).multiplyScalar(1.6);
      step();
      return {
        obj: g,
        anim(s, dt) {
          const v = s.value ?? 0;
          if (seated) return;
          if (s.active && (s.value ?? 0) >= 0.999) pending = k.state.t ?? 0;
          if (!s.active && pending != null) return; // (slid home: waiting for the server's word)
          if (!s.active) { // walked off: the box is back in your hands
            if (CARRY) CARRY.visible = true;
            box.visible = false;
            slide = 0;
            return step();
          }
          if (v > 0) { box.visible = true; if (CARRY) CARRY.visible = false; }
          slide += (v - slide) * Math.min(1, dt * 10);
          if (s.hit > 0.95) k.sparks(SLOT.x, y, SLOT.z - 0.3, "#ffd23a", 5);
          step();
        },
        done() {
          seated = true;
          pending = null;
          slide = 1;
          box.visible = true;
          slot.seatedAt = k.state.t ?? 0;
          mats(THREE).lamp.color.set(C.ok).multiplyScalar(1.6);
          k.sparks(SLOT.x, y + 0.4, SLOT.z - 0.4, C.ok, 14);
          const D = k.state.door;
          if (D && D.phase === "open") D.closeAt = (k.state.t ?? 0) + 4; // the door may shut once you're out
          step();
        },
      };
    },
  },

  plays: {
    "vault:counter": { type: "pump", n: 2, carry: "box", words: "Sign the ledger, then lift your box" },
    "vault:dial": { type: "dial", marks: 3, speed: 0.36, window: 0.07, words: "Stop the dial as its mark meets the index" },
    "vault:shelf": { type: "pump", n: 3, needs: "box", needsWords: "Bring a deposit box from the counter first", words: "Slide the box home" },
  },
};

/* ---------- the door's life: unlock (the wheel spins), swing in, wait, swing shut once you're out ---------- */
function door(dt, t, k) {
  const D = k.state.door;
  if (!D) return;
  const { hinge, wheel, bolts, dial } = D;
  // the bolts follow the dial's marks; the dial turns with the play's pointer (and rests where it stopped)
  const sc = 1 - 0.2 * (D.phase === "shut" ? D.unbolt : 1);
  bolts.scale.x += (sc - bolts.scale.x) * Math.min(1, dt * 8);
  bolts.scale.y = bolts.scale.x;
  dial.rotation.z = -D.ptr * Math.PI * 2;
  if (D.phase === "unlock") { // the wheel spins the last bolts back, then the door swings
    D.spin = Math.min(1, D.spin + dt / 1.3);
    wheel.rotation.z = -D.spin * Math.PI * 3;
    if (D.spin >= 1) (D.phase = "opening"), setLive(D.shut, false), k.sparks(0, 2.3, WALL.z0 - 0.5, "#9fe0ff", 16);
  } else if (D.phase === "opening") {
    D.a = Math.min(1, D.a + dt / 2.6);
    if (D.a >= 1) (D.phase = "open"), setLive(D.open, true), (D.closeAt = t + 100);
  } else if (D.phase === "open") {
    if (t > D.closeAt && clearOfDoor(k)) (D.phase = "closing"), setLive(D.open, false);
  } else if (D.phase === "closing") {
    D.a = Math.max(0, D.a - dt / 3.2);
    if (D.a <= 0) {
      D.phase = "shut";
      setLive(D.shut, true);
      D.unbolt = 0;
      D.spin = 0;
      wheel.rotation.z = 0;
      k.sparks(0, 1.5, WALL.z0 - 0.4, "#9fe0ff", 8);
    }
  }
  const e = D.a * D.a * (3 - 2 * D.a); // eased
  hinge.rotation.y = -e * SWING;
}
/** You're back out in the halls (the door swings in: its sweep is the strongroom's side): it may shut. */
function clearOfDoor(k) {
  const p = k.player?.pos;
  if (!p) return true;
  const { door, ry } = k.room, ld = (p.x - door[0]) * Math.sin(ry) + (p.z - door[1]) * Math.cos(ry); // (rooms.js toLocal's ld, no array)
  return ld < WALL.z0 - 0.8;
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
  if (!c) return;
  c.wall = on;
  c.walk = on;
}

/** A wall's face of deposit boxes: a grid of doors at (lx, ld) facing ry (its local +z), `width` across, y0 to y1. */
function boxGrid(k, lx, ld, ry, width, y0, y1, o = {}) {
  const { b } = k, cw = o.cw ?? 0.56, ch = o.ch ?? 0.42;
  const nx = Math.max(1, Math.floor(width / cw)), ny = Math.max(1, Math.floor((y1 - y0) / ch));
  const x0 = -(nx * cw) / 2, yb = y0 + (y1 - y0 - ny * ch) / 2;
  k.at(lx, ld, ry);
  b.put("toon", "box", C.back, 0, (y0 + y1) / 2, -0.02, nx * cw + 0.08, y1 - y0, 0.04);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cw, y = yb + (j + 0.5) * ch, h = (i * 7 + j * 13 + Math.round(Math.abs(lx) * 3)) % 11;
    if (o.skip?.(x, y)) continue;
    b.put("toon", "box", h === 3 ? C.brassD : h % 4 ? C.plate : "#98a6c8", x, y, 0.02, cw - 0.05, ch - 0.05, 0.04);
    b.put("toon", "box", C.brass, x + cw * 0.32, y, 0.05, 0.035, ch * 0.32, 0.03);
    if (h === 5) b.put("glow", "box", C.lamp, x - cw * 0.3, y + ch * 0.3, 0.045, 0.05, 0.025, 0.01);
    else if (h % 3 === 0) b.put("toon", "box", "#f0e6c8", x - cw * 0.12, y + ch * 0.22, 0.045, cw * 0.3, ch * 0.13, 0.01);
  }
}

/** A deposit box at the batch's origin (its front -z, toward you as you carry it out): steel, a brass handle, a lit plate. */
function depositBox(b) {
  b.put("toon", "box", C.steel, 0, 0, 0, 0.5, 0.32, 0.4);
  b.put("toon", "box", C.plate, 0, 0, -0.205, 0.46, 0.28, 0.02);
  b.put("toon", "box", C.brass, 0, 0.17, 0, 0.3, 0.025, 0.05);
  b.put("toon", "box", C.brass, -0.14, 0.2, 0, 0.03, 0.06, 0.03);
  b.put("toon", "box", C.brass, 0.14, 0.2, 0, 0.03, 0.06, 0.03);
  b.put("glow", "box", C.lamp, 0.12, -0.06, -0.218, 0.1, 0.05, 0.01);
  b.put("toon", "box", C.brassD, -0.1, 0, -0.22, 0.06, 0.1, 0.02);
}
function carry(k) {
  CARRY ??= k.mesh((b) => depositBox(b));
  CARRY.visible = true;
  return CARRY;
}

const FOLK_S = 1; // (the clerk at full height: their face clears the 1.1 m counter)
const FIG = { m: new THREE.Matrix4(), v: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), w: new THREE.Color(1, 1, 1) };
/** The clerk: a real Sendling (../../folk.js) merged into the room's batch at its spot. */
function figure(b, color) {
  const soup = folkSoup(folkColors(color, 0), { detail: "near" });
  if (soup) b.raw("toon", soup, FIG.m.compose(FIG.v.set(0, 0, 0), FIG.q.identity(), FIG.s.setScalar(FOLK_S)).premultiply(b.base), FIG.w);
}
