// The Lantern Tavern's inside (realm/citadel/rooms.js "tavern"): Busy Night. Lanterns hung from every beam, the bar by
// the way in with its keeper and barrels, the long table full of patrons, the round table, a fiddler on the corner
// stage, and the great hearth at the far end with the stew pot over its fire.
//
// Busy Night: take the long table's orders (each tap, the next patron calls theirs: it pops over their head and goes
// on the slate in chalk), stir the pot on the beat (the ladle comes round with each beat; a good stir splashes, the
// fire flares, steam rolls off), carry the dish (it's in your hands) to the round table and set it down: it steams
// there, the table cheers, and it's eaten (fades) a while later. Twice round: orders, pot, table, pot, table. A dish
// picked with the keeper (the job on order, realm/citadel/rooms.js JOBS) is cooked the same way: the orders, then the
// pot, and the server makes it from your pack as it takes the hearth's work.
import * as THREE from "three";
import { Batch } from "/realm/citadel/kit.js";
import { madeOf } from "../room-look.js";
import { createFolk, folkColors } from "../../folk.js";

const BAR = { x0: -9.8, x1: -3.6, z: 3.0 }; // the bar counter across the front (its keeper behind it at (-6, 4))
const LONG = { x0: -10.2, x1: -1.8, z: 13.6 }; // the long table (the orders station at (-6, 12) faces it)
const ROUND = [6, 10.5]; // the round table (the serve station at (6, 9))
const POT = [0, 19.7]; // the stew pot on the hearthstone (the hearth station at (0, 18))
const ORDERS = [["2 × hearth stew", "#ff8a3d"], ["1 × lake fish pie", "#3ab0ff"], ["3 × honey cider", "#ffd23a"], ["1 × warm bread", "#e0a060"]];
const C = {
  wood: "#7a4e2c", woodD: "#4a2c18", woodL: "#9a6a3e", stone: "#8c6650", stoneD: "#5a4034", iron: "#3a3446", copper: "#c87840",
  cream: "#fff0d0", fire: "#ff7a1a", fire2: "#ffc040", stew: "#c8641e", lamp: "#ffc070", chalk: "#2a2e28",
};

madeOf("stone", C.stone, C.stoneD, "#7a5a48");

/* ---------- module-kept: the slate's canvas, the dishes' fading materials, the steam's material ---------- */
let K = null;
function kept() {
  if (K) return K;
  const slate = document.createElement("canvas");
  slate.width = 768; // (drawn as 384 × 256, two dots to each)
  slate.height = 512;
  const st = new THREE.CanvasTexture(slate);
  st.colorSpace = THREE.SRGBColorSpace;
  K = {
    slate, st, lines: 0, ticked: 0,
    slateMat: new THREE.MeshBasicMaterial({ map: st, color: new THREE.Color(0.9, 0.9, 0.9) }),
    steamMat: new THREE.MeshBasicMaterial({ color: "#f4eefc", transparent: true, opacity: 0.32, depthWrite: false }),
    dish: [0, 1, 2].map(() => ({
      toon: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, transparent: true, emissive: new THREE.Color(0.16, 0.12, 0.09) }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.6, 1.6, 1.6), transparent: true }),
    })),
  };
  drawSlate(K);
  return K;
}
function drawSlate(Kp) {
  const g = Kp.slate.getContext("2d");
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.fillStyle = "#26302a";
  g.fillRect(0, 0, 384, 256);
  g.strokeStyle = "rgba(255,255,255,.08)";
  for (let i = 0; i < 12; i++) (g.beginPath(), g.moveTo(0, i * 23 + 7), g.lineTo(384, i * 23 + 13), g.stroke()); // old chalk
  g.font = "bold 30px 'Chalkboard SE', 'Marker Felt', cursive, system-ui";
  g.fillStyle = "#f4f0e0";
  g.fillText("Orders", 18, 38);
  g.fillRect(18, 46, 110, 3);
  g.font = "26px 'Chalkboard SE', 'Marker Felt', cursive, system-ui";
  for (let i = 0; i < Kp.lines; i++) {
    const y = 88 + i * 42;
    g.fillStyle = "#f4f0e0";
    g.fillText(ORDERS[i][0], 34, y);
    g.fillStyle = ORDERS[i][1];
    g.fillRect(16, y - 14, 10, 10);
    if (i < Kp.ticked) (g.strokeStyle = "#c8ff2e"), (g.lineWidth = 4), g.beginPath(), g.moveTo(30, y - 9), g.lineTo(34 + g.measureText(ORDERS[i][0]).width, y - 9), g.stroke();
  }
  Kp.st.needsUpdate = true;
}

const SC = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, "YXZ"), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color(), v: new THREE.Vector3() };
/* ---------- a crowd: real Sendlings (../../folk.js): one draw for them, one for their right arms (a mug in each hand) ---------- */
const FOLK_S = 0.9; // (a little under a grown Sendling: the room's tables and counters were made for them)
function crowd(k, people, armPart) {
  const geo = (fn) => { const bb = new Batch(); bb.at(0, 0); fn(bb); return bb.geometry("toon"); };
  const n = people.length;
  const f = createFolk({ cap: n, pose: "stand", detail: "full", arm: true, item: armPart ? geo(armPart) : null, name: "room-crowd", moving: true });
  k.place(f.group, 0, 0);
  people.forEach((P, i) => f.colors(i, folkColors(P.color, i)));
  // seated people (P.sit) sit down into their bench: the seat's height is where their middle rests
  const pose = (i, bob, turn, raise) => {
    const P = people[i];
    f.put(i, P.x, (P.y ?? 0) - (P.sit ? 0.34 * FOLK_S : 0) + bob, P.z, P.ry + turn, FOLK_S, raise);
  };
  const flush = () => f.flush();
  people.forEach((_, i) => pose(i, 0, 0, 0.2));
  flush();
  return { pose, flush, n };
}

export default {
  look: { finish: "lodge" }, // (the house style: rooms-finish.js)
  keeperColor: "#ff8a3d",
  build(k) {
    const { b } = k, H = k.room.h, D = k.room.d;
    const Kp = kept();
    k.at(0, 0);
    if (k.room.keeper) k.post(k.room.keeper.lx, k.room.keeper.ld, 0.32, 1.8); // (the keeper rooms-3d.js stands at its post)
    // rugs on the boards
    b.put("toon", "box", "#7a2a2a", 0, 0.008, 9.5, 3.2, 0.012, 7);
    b.put("toon", "box", "#c89a3a", 0, 0.012, 9.5, 2.8, 0.012, 6.6);
    b.put("toon", "box", "#7a2a2a", 0, 0.016, 9.5, 2.4, 0.012, 6.2);
    b.put("toon", "box", "#5a2a4a", 0, 0.01, 17.6, 5.4, 0.012, 2);

    // the bar: a counter across the front with its keeper behind it, stools before it, the back bar of barrels and bottles
    const bx = (BAR.x0 + BAR.x1) / 2, bw = BAR.x1 - BAR.x0;
    k.at(bx, BAR.z);
    b.put("toon", "box", C.woodD, 0, 0.55, 0, bw, 1.1, 0.8);
    for (let x = -bw / 2 + 0.45; x < bw / 2; x += 0.9) b.put("toon", "box", C.wood, x, 0.55, -0.41, 0.7, 0.8, 0.03);
    b.put("toon", "box", C.woodL, 0, 1.13, 0, bw + 0.2, 0.08, 1);
    b.put("toon", "box", C.copper, 0, 0.12, -0.45, bw, 0.05, 0.05); // the foot rail
    for (const [x, c] of [[-2.2, "#ffd23a"], [-1.6, "#ffd23a"], [0.8, "#c86a3a"], [2.4, "#ffd23a"]]) mug(b, x, 1.17, 0.1, c);
    k.solid(bx, BAR.z, bw + 0.2, 1, 1.15);
    k.at(BAR.x1, 4.4);
    b.put("toon", "box", C.woodD, 0, 0.55, 0, 0.8, 1.1, 1.9);
    b.put("toon", "box", C.woodL, 0, 1.13, 0, 1, 0.08, 2);
    k.solid(BAR.x1, 4.4, 1, 2, 1.15);
    for (const x of [-9, -7.6, -6.2, -4.8]) {
      k.at(x, 2.0);
      b.put("toon", "cyl", C.woodL, 0, 0.72, 0, 0.24, 0.08, 0.24);
      b.put("toon", "cyl", C.woodD, 0, 0.36, 0, 0.05, 0.72, 0.05);
      b.put("toon", "tor", C.woodD, 0, 0.3, 0, 0.16, 0.16, 0.3, Math.PI / 2);
      k.post(x, 2.0, 0.24, 0.8);
    }
    k.at(-7.2, 6.3);
    b.put("toon", "box", C.woodD, 0, 2.5, 0.25, 7.6, 5, 0.5); // the back bar (a panelled screen: the bar's nook)
    b.put("toon", "box", C.woodL, 0, 5.02, 0.25, 7.8, 0.1, 0.6);
    for (const y of [1.3, 2.0, 2.7]) {
      b.put("toon", "box", C.woodL, 0, y, -0.05, 7.4, 0.06, 0.4);
      for (let i = 0; i < 14; i++) {
        const x = -3.4 + i * 0.5 + ((y * 7) % 0.3), c = ["#3a8a4a", "#8a3a3a", "#3a5a9a", "#c8a03a", "#6a3a8a"][(i + y * 10) % 5 | 0];
        b.put("toon", "cyl", c, x, y + 0.17, -0.05, 0.07, 0.3, 0.07);
        b.put("toon", "cyl", c, x, y + 0.36, -0.05, 0.025, 0.1, 0.025);
      }
    }
    for (const x of [-10.2, -9.2]) { k.at(x, 5.2); barrel(b, 0, 0); b.put("toon", "cyl", C.copper, 0, 0.6, -0.5, 0.05, 0.12, 0.05, Math.PI / 2); }
    k.solid(-7.2, 6.45, 7.6, 0.8, 5);
    k.solid(-9.7, 5.2, 1.9, 1, 1.2);
    k.at(-7.2, 6.0); // the board over the back bar
    b.put("toon", "box", C.woodD, 0, 4.1, 0.2, 3.6, 1.4, 0.1);
    b.put("toon", "box", "#26302a", 0, 4.1, 0.14, 3.3, 1.15, 0.04);
    for (let i = 0; i < 4; i++) b.put("toon", "box", "#e8e4d4", -0.6 + (i % 2) * 0.2, 4.45 - i * 0.24, 0.11, 1.8 - (i % 3) * 0.3, 0.06, 0.01);

    // the long table: planks on trestles, benches both sides, mugs and candles down it (the patrons: the crowd)
    const lx = (LONG.x0 + LONG.x1) / 2, lw = LONG.x1 - LONG.x0;
    k.at(lx, LONG.z);
    b.put("toon", "box", C.woodL, 0, 0.78, 0, lw, 0.08, 1.1);
    for (let x = -lw / 2 + 0.6; x < lw / 2; x += 1.2) b.put("toon", "box", C.wood, x, 0.79, 0, 0.02, 0.085, 1.1);
    for (const x of [-lw / 2 + 0.5, 0, lw / 2 - 0.5]) b.put("toon", "box", C.woodD, x, 0.38, 0, 0.12, 0.76, 0.9);
    for (let i = 0; i < 7; i++) mug(b, -lw / 2 + 0.7 + i * 1.15, 0.82, (i % 2 ? 0.25 : -0.25), i % 3 ? "#ffd23a" : "#c86a3a");
    for (const x of [-2.6, 2.4]) { b.put("toon", "cyl", C.cream, x, 0.95, 0, 0.05, 0.26, 0.05); b.put("glow", "sph", "#ffd080", x, 1.12, 0, 0.05, 0.08, 0.05); }
    k.solid(lx, LONG.z, lw, 1.1, 0.85);
    bench(k, lx, LONG.z + 1.15, lw - 0.4);
    bench(k, (LONG.x0 + -7.3) / 2, LONG.z - 1.15, -7.3 - LONG.x0 - 0.2);
    bench(k, (-4.7 + LONG.x1) / 2, LONG.z - 1.15, LONG.x1 + 4.7 - 0.2);

    // the round table, its stools, a candle in a jar
    k.at(...ROUND);
    b.put("toon", "cyl", C.woodL, 0, 0.76, 0, 0.88, 0.07, 0.88);
    b.put("toon", "cyl", C.woodL, 0, 0.76, 0, 0.88, 0.07, 0.88, 0, Math.PI / 12);
    b.put("toon", "cyl", C.woodD, 0, 0.38, 0, 0.1, 0.74, 0.1);
    b.put("toon", "cyl", C.woodD, 0, 0.04, 0, 0.45, 0.08, 0.45);
    b.put("toon", "cyl", "#e8d4b0", 0.35, 0.86, 0.35, 0.07, 0.14, 0.07);
    b.put("glow", "sph", "#ffd080", 0.35, 0.97, 0.35, 0.04, 0.07, 0.04);
    k.post(...ROUND, 0.9, 0.82);
    for (const a of [-1.15, 0, 1.15]) {
      const x = ROUND[0] + Math.sin(a) * 1.35, z = ROUND[1] + Math.cos(a) * 1.35;
      k.at(x, z);
      b.put("toon", "cyl", C.woodL, 0, 0.45, 0, 0.24, 0.07, 0.24);
      for (let i = 0; i < 3; i++) b.put("toon", "cyl", C.woodD, Math.sin(i * 2.1) * 0.15, 0.22, Math.cos(i * 2.1) * 0.15, 0.03, 0.45, 0.03);
      k.post(x, z, 0.3, 1.6);
    }
    // two more tables along the left wall, with their stools
    for (const [x, z] of [[8.6, 15.2], [8.6, 5.2]]) {
      k.at(x, z);
      b.put("toon", "box", C.woodL, 0, 0.76, 0, 1.2, 0.07, 1.2);
      for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) b.put("toon", "box", C.woodD, dx, 0.37, dz, 0.08, 0.74, 0.08);
      mug(b, 0.2, 0.8, -0.1, "#ffd23a");
      b.put("toon", "cyl", "#d8c8a8", -0.25, 0.81, 0.2, 0.22, 0.02, 0.22); // a plate
      k.solid(x, z, 1.25, 1.25, 0.82);
      for (const dz of [-1, 1]) {
        k.at(x, z + dz);
        b.put("toon", "cyl", C.woodL, 0, 0.45, 0, 0.22, 0.07, 0.22);
        b.put("toon", "cyl", C.woodD, 0, 0.22, 0, 0.05, 0.45, 0.05);
        k.post(x, z + dz, 0.25, 0.5);
      }
    }
    // the fiddler's stage in the corner
    k.at(8.4, 19.6);
    b.put("toon", "box", C.woodD, 0, 0.15, 0, 4.2, 0.3, 3.4);
    b.put("toon", "box", C.woodL, 0, 0.31, 0, 4, 0.02, 3.2);
    b.put("toon", "cyl", C.woodD, -1.4, 0.55, 0.8, 0.25, 0.5, 0.25); // a drum
    b.put("toon", "cyl", C.cream, -1.4, 0.81, 0.8, 0.24, 0.02, 0.24);
    k.solid(8.4, 19.6, 4.2, 3.4, 0.3);
    k.post(8.6, 19.8, 0.35, 2.1); // the fiddler
    k.post(7.0, 20.4, 0.27, 0.8); // the drum
    // barrels and sacks by the walls
    for (const [x, z] of [[-10, 9], [-10, 10.2], [-9.9, 18.2], [-8.8, 18.6], [10.1, 11.2], [10.1, 12.4]]) { k.at(x, z); barrel(b, 0, 0); k.post(x, z, 0.5, 1.2); }
    k.at(-9.6, 20.6);
    for (const [dx, dz, s] of [[0, 0, 1], [0.7, 0.2, 0.9], [0.3, -0.5, 0.8]]) b.put("toon", "sph", "#c8a878", dx, 0.35 * s, dz, 0.42 * s, 0.38 * s, 0.38 * s);
    k.solid(-9.3, 20.5, 1.6, 1.4, 0.8);

    // the hearth: a stone chimney breast in the far wall, its firebox and fire, the hearthstone, the pot on its crane
    k.at(0, 21.15);
    // (built round a real firebox: two jambs, the breast over it, its sooty back and floor)
    for (const sx of [-1, 1]) b.put("toon", "box", C.stone, sx * 2.3, H / 2, 0, 1.4, H, 1.7);
    b.put("toon", "box", C.stone, 0, (1.6 + H) / 2, 0, 3.2, H - 1.6, 1.7);
    b.put("toon", "box", "#1a1014", 0, 0.8, 0.5, 3.2, 1.6, 0.7);
    b.put("toon", "box", "#2a1a14", 0, 0.02, -0.35, 3.2, 0.04, 1);
    for (let y = 0.3, row = 0; y < H; y += 0.6, row++) for (let x = -2.6 + (row % 2 ? 0.42 : 0); x < 2.8; x += 0.85) {
      if (Math.abs(x) < 2.0 && y < 1.8) continue; // (the firebox)
      b.put("toon", "box", (row + Math.round(x * 2)) % 3 ? C.stone : "#7a5a48", x, y, -0.86, 0.8, 0.54, 0.04);
    }
    b.put("toon", "box", C.stoneD, 0, 1.7, -0.95, 3.8, 0.3, 0.3); // its lintel
    b.put("toon", "box", C.woodD, 0, 2.4, -0.95, 5.2, 0.2, 0.45); // the mantel
    for (const [x, c] of [[-2, "#c87840"], [-1.2, "#3a8a4a"], [1.6, "#c87840"], [2.2, "#e8d4b0"]]) b.put("toon", "cyl", c, x, 2.65, -0.95, 0.12, 0.3, 0.12);
    b.put("toon", "box", C.stoneD, 0, 0.08, -1.6, 6, 0.16, 1.5); // the hearthstone
    for (const [x, z] of [[-0.4, -0.4], [0.4, -0.4], [0, -0.25]]) b.put("toon", "cyl", "#5a3a22", x, 0.12, z, 0.1, 1.2, 0.1, 0, x, Math.PI / 2); // logs in the firebox
    k.solid(0, 21.15, 6, 1.7, H);
    k.solid(0, 20.4 - 0.75, 6, 1.5, 0.16);
    k.at(...POT);
    b.put("toon", "cyl", C.iron, -1.2, 1.4, 0.4, 0.06, 2.8, 0.06); // the crane's post, its arm over the pot, the chain
    b.put("toon", "box", C.iron, -0.6, 2.65, 0.4, 1.3, 0.08, 0.08);
    b.put("toon", "box", C.iron, 0, 2.65, 0.2, 0.08, 0.08, 0.5);
    b.put("toon", "cyl", C.iron, 0, 2.2, 0, 0.02, 0.9, 0.02);
    for (const [x, z] of [[-0.35, -0.2], [0.35, -0.2], [0, 0.35]]) b.put("toon", "box", "#5a3a22", x, 0.2, z, 0.12, 0.12, 0.8, 0, x * 2, 0); // the fire's logs
    k.post(POT[0] - 1.2, POT[1] + 0.4, 0.15, 2.8);

    // lanterns from every beam: the Lantern Tavern
    for (const z of [3, 7, 11, 15, 19]) for (const x of [-7, -2.4, 2.4, 7]) {
      if (z === 19 && Math.abs(x) < 3) continue; // (not in the chimney's smoke)
      k.at(x, z);
      b.put("toon", "cyl", C.iron, 0, H - 1, 0, 0.015, 1.5, 0.015);
      b.put("toon", "pyr", C.iron, 0, H - 1.72, 0, 0.22, 0.14, 0.22, 0, Math.PI / 4);
      b.put("glow", "box", (x + z) % 3 ? "#ffb050" : "#ff8a3d", 0, H - 2.0, 0, 0.2, 0.34, 0.2);
      for (const [dx, dz] of [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]]) b.put("toon", "box", C.iron, dx, H - 2.0, dz, 0.03, 0.4, 0.03);
      b.put("toon", "box", C.iron, 0, H - 2.22, 0, 0.26, 0.04, 0.26);
    }

    // the order slate, propped on the long table in front of where you stand
    const slate = new THREE.Group();
    slate.add(k.mesh((bb) => {
      bb.put("toon", "box", C.woodD, 0, 0, 0.016, 1.02, 0.72, 0.03);
      bb.put("toon", "box", C.woodD, 0, -0.3, 0.12, 0.08, 0.08, 0.3, 0.6); // its prop
    }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.63), Kp.slateMat);
    face.rotation.y = Math.PI;
    slate.add(face);
    k.place(slate, -7.15, LONG.z - 0.3, 0.25, 1.12); // (beside where you stand, so it shows past you)
    slate.rotation.x = 0.3; // (leaning back on its prop)

    // the crowd: nine at the long table, three at the round, two at the bar, the fiddler
    const people = [], col = ["#c84a4a", "#4a8ac8", "#c8a03a", "#6ac84a", "#a04ac8", "#4ac8b0", "#c86a2a", "#8a8ac8", "#c84a8a", "#3a6a3a", "#c8c84a", "#6a4a2a", "#4a4a8a", "#b0503a", "#ff8a3d"];
    for (const x of [-9.4, -7.8, -6.2, -4.6, -3.0]) people.push({ x, z: LONG.z + 1.15, ry: Math.PI, y: 0.36, kind: "far" });
    for (const x of [-9.2, -8.0, -4.0, -2.8]) people.push({ x, z: LONG.z - 1.15, ry: 0, y: 0.36, kind: "near" });
    for (const a of [-1.15, 0, 1.15]) people.push({ x: ROUND[0] + Math.sin(a) * 1.35, z: ROUND[1] + Math.cos(a) * 1.35, ry: a + Math.PI, y: 0.36, kind: "round" });
    for (const x of [-7.6, -4.8]) people.push({ x, z: 2.0, ry: 0, y: 0.36, kind: "bar" });
    people.push({ x: 8.6, z: 19.8, ry: Math.PI + 0.5, y: 0.3, kind: "fiddler" });
    people.forEach((P, i) => ((P.color = col[i % col.length]), (P.sit = P.kind !== "fiddler")));
    k.state.crowd = crowd(k, people, (bb) => bb.put("toon", "cyl", "#ffd23a", 0, -0.55, 0.06, 0.07, 0.14, 0.07)); // a mug in every hand
    k.state.people = people;
  },

  update(dt, t, k) {
    const s = k.state;
    s.t = t;
    // the patrons: bob, turn to each other, lift their mugs; the one ordering waves; everyone cheers a served dish
    const cr = s.crowd;
    if (cr) {
      const cheer = Math.max(0, (s.cheerUntil ?? 0) - t);
      for (let i = 0; i < s.people.length; i++) {
        const P = s.people[i], ph = i * 1.9;
        let bob = Math.abs(Math.sin(t * 1.6 + ph)) * 0.03, turn = Math.sin(t * 0.5 + ph) * 0.35, raise = 0.3 + Math.max(0, Math.sin(t * 0.7 + ph) - 0.7) * 3;
        if (P.kind === "fiddler") (bob = Math.abs(Math.sin(t * 6)) * 0.06), (raise = 1.3 + Math.sin(t * 12) * 0.25), (turn = Math.sin(t * 2) * 0.2);
        if (P.kind === "far" && s.calling === i) (raise = 2.6 + Math.sin(t * 14) * 0.2), (turn = 0), (bob = 0.05);
        if (P.kind === "round" && cheer > 0) (raise = 2.4 + Math.sin(t * 10 + ph) * 0.3), (bob = Math.abs(Math.sin(t * 9 + ph)) * 0.12);
        cr.pose(i, bob, turn, raise);
      }
      cr.flush();
    }
    // the hearth's life: flames flicker, the pot simmers, steam rises (more after a good stir)
    if (s.fire) {
      s.flare = Math.max(0, (s.flare ?? 0) - dt * 1.5);
      for (let i = 0; i < s.fire.length; i++) s.fire[i].scale.set(1, 0.8 + 0.18 * Math.sin(t * (9 + i * 3.1) + i) + 0.1 * Math.sin(t * 17.3 + i * 2) + s.flare * 0.6, 1);
    }
    if (s.steam) {
      const { mesh, puffs } = s.steam, burst = s.flare ?? 0;
      for (let i = 0; i < puffs.length; i++) {
        const P = puffs[i];
        P.age += dt * (0.45 + burst * 0.8);
        if (P.age > 1) (P.age -= 1), (P.x = (((i * 7919) % 100) / 100 - 0.5) * 0.5), (P.z = (((i * 104729) % 100) / 100 - 0.5) * 0.5);
        const a = P.age, r = 0.12 + a * 0.38 * (1 + burst * 0.6);
        SC.p.set(POT[0] + P.x + Math.sin(t + i) * a * 0.2, 1.25 + a * 2.2, POT[1] + P.z);
        SC.s.setScalar(r * (a < 0.85 ? 1 : (1 - a) / 0.15));
        SC.q.identity();
        SC.m.compose(SC.p, SC.q, SC.s);
        mesh.setMatrixAt(i, SC.m);
      }
      SC.s.set(1, 1, 1);
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (s.soup) s.soup.scale.setScalar(1 + Math.sin(t * 5) * 0.02), (s.soup.rotation.y += dt * 0.3);
    if (s.bubbles) for (let i = 0; i < s.bubbles.length; i++) { const m = s.bubbles[i], a = (t * 0.8 + i * 0.37) % 1; m.position.y = 1.03 + a * 0.06; m.scale.setScalar(a < 0.8 ? a * 0.06 : 0.001); }
    // served dishes are eaten: they fade, then they're gone
    if (s.dishes) for (let j = 0; j < s.dishes.length; j++) {
      const D = s.dishes[j];
      if (!D.obj.visible) continue;
      const age = t - D.at, o = age < 14 ? 1 : Math.max(0, 1 - (age - 14) / 6);
      D.mats.toon.opacity = D.mats.glow.opacity = o;
      D.steam.position.y = 0.15 + ((t * 0.6 + D.i * 0.3) % 1) * 0.5;
      D.steam.scale.setScalar(o * (0.6 + ((t * 0.6 + D.i * 0.3) % 1) * 0.8));
      if (o <= 0) D.obj.visible = false;
    }
    // the order bubbles over the patrons pop up and away
    if (s.bubblesUp) for (let j = 0; j < s.bubblesUp.length; j++) {
      const B = s.bubblesUp[j];
      if (!B.visible) continue;
      const age = t - B.userData.at, k2 = Math.min(1, age * 6) * (age > 4 ? Math.max(0, 1 - (age - 4) * 2) : 1);
      B.scale.setScalar(Math.max(0.001, k2));
      B.position.y = B.userData.y + Math.sin(t * 3 + B.userData.i) * 0.05;
      B.rotation.y = Math.PI + Math.sin(t * 1.5 + B.userData.i) * 0.3;
      if (age > 4.5) B.visible = false;
    }
  },

  parts: {
    "tavern:orders": (k) => {
      const g = new THREE.Group(), Kp = kept();
      // a bubble over four of the far bench's patrons: what each one wants
      const far = k.state.people.map((P, i) => [P, i]).filter(([P]) => P.kind === "far");
      const icons = [
        (bb) => { bb.put("toon", "half", "#8a5a3a", 0, -0.04, 0, 0.13, 0.09, 0.13, Math.PI); bb.put("glow", "cyl", C.stew, 0, -0.04, 0, 0.12, 0.01, 0.12); }, // stew
        (bb) => { bb.put("toon", "cyl", "#e0a060", 0, -0.05, 0, 0.14, 0.06, 0.14); bb.put("toon", "oct", "#3ab0ff", 0, 0.02, 0, 0.1, 0.03, 0.05); }, // pie
        (bb) => { bb.put("toon", "cyl", "#ffd23a", 0, -0.02, 0, 0.08, 0.16, 0.08); bb.put("toon", "tor", "#ffd23a", 0.09, -0.02, 0, 0.05, 0.05, 0.4); }, // cider
        (bb) => { bb.put("toon", "sph", "#e0a060", 0, -0.04, 0, 0.14, 0.08, 0.09); bb.put("toon", "box", "#c08040", 0, 0.02, 0, 0.02, 0.01, 0.1); }, // bread
      ];
      const ups = far.slice(0, 4).map(([P, i], j) => {
        const B = k.mesh((bb) => {
          bb.put("toon", "sph", "#fff8ec", 0, 0, 0, 0.26, 0.22, 0.08);
          bb.put("toon", "cone", "#fff8ec", -0.08, -0.22, 0, 0.06, 0.12, 0.04, 0, 0, -0.4);
          icons[j](bb);
          bb.put("glow", "ring", ORDERS[j][1], 0, 0, 0.02, 0.27, 0.23, 0.5);
        });
        B.userData = { i: j, y: 2.3, patron: i };
        B.visible = false;
        k.place(B, P.x, P.z, Math.PI, 2.3);
        return B;
      });
      k.state.bubblesUp = ups;
      let shown = 0, on = false;
      return {
        obj: g,
        anim(s) {
          if (!s.active) return void ((on = false), (k.state.calling = null));
          const n = Math.round((s.value ?? 0) * 4);
          if (!on) (on = true), (shown = 0), (Kp.lines = 0), (Kp.ticked = 0), drawSlate(Kp); // new orders: a clean slate
          if (n > shown && n <= 4) {
            const B = ups[n - 1];
            B.visible = true;
            B.userData.at = k.state.t ?? 0;
            Kp.lines = n;
            drawSlate(Kp);
            k.sparks(-7.15, 1.3, LONG.z - 0.3, "#f4f0e0", 5);
            shown = n;
          }
          k.state.calling = n < 4 ? far[Math.min(3, n)]?.[1] : null;
        },
        done() { shown = 0; k.state.calling = null; },
      };
    },

    "tavern:hearth": (k) => {
      const g = new THREE.Group(), Kp = kept(), z = POT[1] - 18;
      // the pot hangs over the fire: black iron, its stew inside, a ladle that goes round with the beat
      g.add(k.mesh((bb) => {
        bb.put("toon", "half", C.iron, 0, 1.08, z, 0.55, 0.62, 0.55, Math.PI);
        bb.put("toon", "tor", "#2a2436", 0, 1.08, z, 0.56, 0.56, 0.4, Math.PI / 2);
        bb.put("toon", "cyl", C.iron, 0, 0.42, z, 0.18, 0.08, 0.18);
        bb.put("toon", "arch", C.iron, 0, 1.12, z, 0.5, 0.6, 0.4, 0, Math.PI / 2);
      }));
      const soup = k.mesh((bb) => {
        bb.put("glow", "cyl", C.stew, 0, 0, 0, 0.5, 0.02, 0.5);
        for (let i = 0; i < 6; i++) bb.put("toon", "dod", i % 2 ? "#ffd07a" : "#7ac84a", Math.sin(i * 1.7) * 0.28, 0.01, Math.cos(i * 1.7) * 0.28, 0.06); // what's in it
      });
      soup.position.set(0, 1.0, z);
      const bubbles = [0, 1, 2, 3].map((i) => {
        const m = k.mesh((bb) => bb.put("glow", "sph", "#ffb060", 0, 0, 0, 1));
        m.position.set(Math.sin(i * 2.3) * 0.25, 1.03, z + Math.cos(i * 2.3) * 0.25);
        m.scale.setScalar(0.001); // (none till it boils)
        g.add(m);
        return m;
      });
      const ladle = new THREE.Group(); // turns about the pot's middle; the spoon dips at its rim
      ladle.add(k.mesh((bb) => {
        bb.put("toon", "cyl", C.woodL, 0.3, 1.35, 0, 0.035, 1.1, 0.035, 0, 0, 0.45);
        bb.put("toon", "half", C.woodL, 0.1, 0.98, 0, 0.11, 0.06, 0.11, Math.PI);
      }));
      ladle.position.set(0, 0, z);
      const fire = [];
      for (let i = 0; i < 5; i++) { // flames under the pot and in the firebox
        const f = k.mesh((bb) => {
          bb.put("glow", "cone", i % 2 ? C.fire : C.fire2, 0, 0.25, 0, 0.16, 0.5, 0.16);
          bb.put("glow", "cone", "#fff0a0", 0, 0.18, 0, 0.07, 0.28, 0.07);
        });
        const inBox = i >= 3;
        f.position.set(inBox ? (i - 3.5) * 0.9 : (i - 1) * 0.28, inBox ? 0.15 : 0.18, inBox ? z + 1.15 : z);
        if (inBox) f.scale.setScalar(1.8);
        fire.push(f);
        g.add(f);
      }
      // steam: a dozen puffs in one draw call
      const puffs = Array.from({ length: 12 }, (_, i) => ({ age: i / 12, x: 0, z: 0 }));
      const steam = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), Kp.steamMat, puffs.length);
      steam.frustumCulled = false;
      k.place(steam, 0, 0);
      g.add(soup, ladle);
      Object.assign(k.state, { fire, soup, bubbles, steam: { mesh: steam, puffs } });
      k.solid(POT[0], POT[1], 1.2, 1.2, 1.3);
      let dip = 0, slop = 0;
      return {
        obj: g,
        carryMesh: () => carry(k),
        anim(s, dt) {
          const p = s.p;
          if (p?.meter?.pulse != null) ladle.rotation.y = (1 - p.meter.pulse) * Math.PI * 2 + Math.PI / 2; // round once a beat: at your side of the pot on it
          else ladle.rotation.y += dt * 0.3;
          if (s.hit > 0.95) (dip = 1), (k.state.flare = 1), k.sparks(POT[0], 1.3, POT[1] - 0.3, "#ffb040", 12);
          if (s.miss > 0.95) (slop = 1), k.sparks(POT[0], 1.2, POT[1], "#8a7a6a", 4);
          dip = Math.max(0, dip - dt * 3);
          slop = Math.max(0, slop - dt * 4);
          ladle.position.y = -0.12 * dip;
          ladle.rotation.z = Math.sin(slop * 30) * 0.08 * slop;
          soup.position.y = 1.0 + 0.04 * dip;
        },
        done() { k.state.flare = 1.4; },
      };
    },

    "tavern:serve": (k) => {
      const g = new THREE.Group(), Kp = kept(), slots = [[-0.3, 1.25], [0.3, 1.25], [0, 1.75]];
      // the dishes set on the round table: their own fading materials, a curl of steam each
      const dishes = (k.state.dishes = slots.map(([x, z], i) => {
        const obj = k.mesh((bb) => dish(bb));
        const mats = Kp.dish[i];
        obj.traverse((o) => { if (o.isMesh) o.material = o.material === k.mats.glow ? mats.glow : mats.toon; });
        obj.position.set(x, 0.8, z);
        obj.visible = false;
        const steam = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), Kp.steamMat);
        steam.position.set(0, 0.15, 0);
        obj.add(steam);
        g.add(obj);
        return { obj, mats, steam, at: -99, i };
      }));
      let n = 0;
      return {
        obj: g,
        done() {
          const D = dishes[n++ % dishes.length];
          D.at = k.state.t ?? 0;
          D.obj.visible = true;
          D.mats.toon.opacity = D.mats.glow.opacity = 1;
          k.state.cheerUntil = D.at + 2.2;
          Kp.ticked = Math.min(Kp.lines, Kp.ticked + 1);
          drawSlate(Kp);
          k.sparks(ROUND[0], 1.2, ROUND[1] - 0.3, "#ffd23a", 12);
        },
      };
    },
  },

  plays: {
    "tavern:orders": { type: "pump", n: 4, words: "Take each patron's order" },
    "tavern:hearth": { type: "beat", n: 4, period: 1, carry: "dish", words: "Stir as the ladle comes round" },
    "tavern:serve": { type: "tap", needs: "dish", needsWords: "Your hands are empty: cook at the hearth first", words: "Serve it hot" },
  },
};

let CARRY = null;
function carry(k) {
  CARRY ??= k.mesh((b) => { b.put("toon", "box", C.woodL, 0, -0.05, 0, 0.5, 0.04, 0.36); dish(b, -0.03); });
  return CARRY;
}
/** A bowl of stew on its plate, a heel of bread beside it (y0: the plate's underside). */
function dish(b, y0 = 0) {
  b.put("toon", "cyl", "#e8dcc8", 0, y0 + 0.01, 0, 0.2, 0.02, 0.2);
  b.put("toon", "half", "#8a5a3a", 0, y0 + 0.12, 0, 0.13, 0.1, 0.13, Math.PI);
  b.put("toon", "tor", "#8a5a3a", 0, y0 + 0.12, 0, 0.13, 0.13, 0.25, Math.PI / 2);
  b.put("glow", "cyl", C.stew, 0, y0 + 0.11, 0, 0.115, 0.01, 0.115);
  b.put("toon", "sph", "#e0a060", 0.15, y0 + 0.05, 0.08, 0.07, 0.045, 0.05);
  b.put("toon", "box", "#c0c0d0", -0.06, y0 + 0.14, 0, 0.02, 0.01, 0.2, 0.3); // the spoon
}
function mug(b, x, y, z, c) {
  b.put("toon", "cyl", "#8a5a3a", x, y + 0.09, z, 0.06, 0.18, 0.06);
  b.put("toon", "cyl", c, x, y + 0.175, z, 0.055, 0.01, 0.055);
  b.put("toon", "tor", "#8a5a3a", x + 0.07, y + 0.09, z, 0.04, 0.05, 0.3);
}
function barrel(b, x, z) {
  b.cask(x, 0, z, 0.52, 1.2);
}
/** A bench along lx at (lx, ld), `w` long. */
function bench(k, lx, ld, w) {
  k.at(lx, ld);
  k.b.put("toon", "box", C.wood, 0, 0.42, 0, w, 0.07, 0.38);
  for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) k.b.put("toon", "box", C.woodD, x, 0.2, 0, 0.08, 0.4, 0.3);
  k.solid(lx, ld, w, 0.42, 1.3);
}
