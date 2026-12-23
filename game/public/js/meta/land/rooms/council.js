// The Council Hall's inside (realm/citadel/rooms.js "council"): The Sealed Writ. A tall civic hall: the round map
// table in the middle (the Sendlands laid true, north to north, each of the twelve regions glowing by its Noise, a
// pillar of light over each as tall as its Noise is loud), the herald's podium behind it, the councillors on their
// tiers along both walls under the regions' banners, the great round window over all, and the writ desk with its
// rack of sealed scrolls.
//
// The Sealed Writ: hear the region reports (a beam sweeps round the map; the herald names the loudest regions in turn
// and you tap as the beam crosses each), then seal and take a writ at the desk (melt the wax, press the seal, roll it
// up: it's yours), and go out and light a beacon where the Noise is worst.
import * as THREE from "three";
import { REGIONS } from "/realm/citadel/geo.js";
import { Batch } from "/realm/citadel/kit.js";
import { createFolk, folkColors } from "../../folk.js";

const TABLE = { x: 0, z: 15.3, r: 1.7, top: 0.95, map: 1.55 }; // the map table (the reports station at (0, 13) faces it)
const DESK = { x: 7, z: 9.35, top: 0.95 }; // the writ desk (the writ station at (7, 8))
const OUT = REGIONS.filter((r) => r.id !== "citadel"); // the twelve regions out past the walls
const RING = { 1: [0.17, 0.48], 2: [0.48, 0.73], 3: [0.73, 0.95] }; // each ring's band on the map, a fraction of its radius
const NAMES = { whisperwood: "Whisperwood", lakes: "Liquidity Lakes", meadows: "Genesis Meadows", hashrock: "Hashrock Hills", gorge: "Bridgewater Gorge", ruins: "Rug Ruins", dunes: "Mirage Dunes", spires: "Ledger Spires", peaks: "Greed Peaks", mire: "Fomo Mire", reef: "Abyssal Reef", void: "Void Edge" };
const C = {
  stone: "#5a6a8a", stoneD: "#3a4660", stoneL: "#8a9ac0", wood: "#5a3a2a", woodD: "#3a2418", brass: "#e0b44a", brassD: "#a8823a",
  velvet: "#3a2a6a", parch: "#f4e8c8", wax: "#c81e3a", sky: "#9fe0ff", calm: "#2ad4a0", loud: "#ff3a6a",
};
const BANNER = ["#2a8a5a", "#2a6ac8", "#8ac83a", "#a86a3a", "#c8a03a", "#8a3a3a", "#e0b060", "#6a4ac8", "#c8d8f0", "#5a8a3a", "#2ab0c8", "#4a2a6a"];

/* ---------- the map: a canvas kept for the module's life; drawn again only when a Noise (or the herald's pick) moves ---------- */
let M = null;
function mapKit() {
  if (M) return M;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 1024;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  M = {
    cv, tex, key: "",
    mapMat: new THREE.MeshBasicMaterial({ map: tex }),
    pillarMat: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    beamMat: new THREE.MeshBasicMaterial({ color: new THREE.Color("#c8ff2e").multiplyScalar(1.3), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    bookMat: new THREE.MeshBasicMaterial({ color: new THREE.Color(C.sky).multiplyScalar(1.4) }),
  };
  return M;
}
const noiseOf = (k, id) => { try { return Math.max(0, Math.min(100, +k.meta?.landHost?.sys?.noise?.(id) || 0)); } catch { return 0; } };
const CALM = new THREE.Color(C.calm), MID = new THREE.Color("#ffb340"), LOUD = new THREE.Color(C.loud);
const noiseColor = (n, out = new THREE.Color()) => (n < 50 ? out.copy(CALM).lerp(MID, n / 50) : out.copy(MID).lerp(LOUD, (n - 50) / 50));
/** A region's middle bearing (degrees, 0 = north, clockwise). */
const midOf = (r) => ((r.from + ((r.to - r.from + 360) % 360) / 2) % 360);
/** A world bearing as a direction on the table, in the canvas's own axes (right, down), the map laid true. */
function onCanvas(room, deg) {
  const a = (deg * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a), c = Math.cos(room.ry), s = Math.sin(room.ry);
  const lx = dx * c - dz * s, ld = dx * s + dz * c;
  return [-lx, -ld]; // (the disc is turned so its canvas reads upright to you at the station: top away, right to your right)
}
function drawMap(k, hot) {
  const room = k.room, Mk = mapKit(), g = Mk.cv.getContext("2d"), W = 1024, cx = 512, R = 496;
  const ns = OUT.map((r) => Math.round(noiseOf(k, r.id)));
  const key = `${ns.join(",")}|${hot ?? ""}`;
  if (key === Mk.key) return;
  Mk.key = key;
  g.clearRect(0, 0, W, W);
  g.fillStyle = "#0e1424";
  g.beginPath(); g.arc(cx, cx, R + 14, 0, Math.PI * 2); g.fill();
  const col = new THREE.Color();
  OUT.forEach((r, i) => {
    const [r0, r1] = RING[r.ring], span = (r.to - r.from + 360) % 360 || 360, n = ns[i];
    g.beginPath();
    for (let s = 0; s <= 24; s++) { const [u, v] = onCanvas(room, r.from + (span * s) / 24); g.lineTo(cx + u * R * r1, cx + v * R * r1); }
    for (let s = 24; s >= 0; s--) { const [u, v] = onCanvas(room, r.from + (span * s) / 24); g.lineTo(cx + u * R * r0, cx + v * R * r0); }
    g.closePath();
    noiseColor(n, col);
    const f = 0.5 + 0.45 * (n / 100);
    g.fillStyle = `rgb(${(col.r * 255 * f) | 0},${(col.g * 255 * f) | 0},${(col.b * 255 * f) | 0})`;
    g.fill();
    g.lineWidth = r.id === hot ? 10 : 3;
    g.strokeStyle = r.id === hot ? "#c8ff2e" : "rgba(200,230,255,.55)";
    g.stroke();
  });
  // the Citadel in the middle, the walls round it
  g.fillStyle = "#3a2a5a";
  g.beginPath(); g.arc(cx, cx, R * 0.17, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#e0b44a"; g.lineWidth = 6; g.stroke();
  g.fillStyle = "#ffb340";
  g.beginPath(); g.moveTo(cx, cx - 34); g.quadraticCurveTo(cx + 24, cx, cx, cx + 22); g.quadraticCurveTo(cx - 24, cx, cx, cx - 34); g.fill(); // the Flame
  // names and Noise, upright to you
  g.textAlign = "center";
  g.textBaseline = "middle";
  OUT.forEach((r, i) => {
    const [r0, r1] = RING[r.ring], [u, v] = onCanvas(room, midOf(r)), rr = (r0 + r1) / 2;
    const x = cx + u * R * rr, y = cx + v * R * rr;
    const lines = r.ring === 1 ? (NAMES[r.id] ?? r.id).split(" ") : [NAMES[r.id] ?? r.id], fs = r.ring === 1 ? 40 : 38, lh = fs + 4;
    const top = y - ((lines.length + 1) * lh) / 2 + lh / 2;
    g.lineWidth = 8; g.strokeStyle = "rgba(8,10,20,.9)";
    g.font = `800 ${fs}px system-ui, sans-serif`;
    g.fillStyle = r.id === hot ? "#c8ff2e" : "#ffffff";
    lines.forEach((ln, j) => (g.strokeText(ln, x, top + j * lh), g.fillText(ln, x, top + j * lh)));
    g.font = `800 ${fs - 2}px system-ui, sans-serif`;
    noiseColor(ns[i], col);
    g.fillStyle = `#${col.clone().lerp(new THREE.Color(1, 1, 1), 0.25).getHexString()}`;
    g.strokeText(`${ns[i]}`, x, top + lines.length * lh); g.fillText(`${ns[i]}`, x, top + lines.length * lh);
  });
  // the compass round the rim
  g.font = "bold 34px system-ui, sans-serif";
  for (const [deg, t] of [[0, "N"], [90, "E"], [180, "S"], [270, "W"]]) {
    const [u, v] = onCanvas(room, deg);
    g.fillStyle = t === "N" ? "#ff4fd8" : "#e0b44a";
    g.fillText(t, cx + u * (R - 2), cx + v * (R - 2));
  }
  Mk.tex.needsUpdate = true;
}

/* ---------- the reports: a beam sweeps the map; tap as it crosses each region the herald names (the loudest three) ---------- */
function sweep(spec, k) {
  const ranked = OUT.map((r, i) => ({ r, n: noiseOf(k, r.id), i })).sort((a, b) => b.n - a.n || a.r.ring - b.r.ring || a.i - b.i).slice(0, spec.marks ?? 3);
  const marks = ranked.map((x) => midOf(x.r) / 360), win = spec.window ?? 0.06, speed = spec.speed ?? 0.26;
  let k2 = 0, t = (spec.seed ?? 0.3) * 0.7;
  const words = (j) => `Tap as the beam crosses ${NAMES[ranked[j].r.id]}`;
  const p = {
    kind: "dial", hit: 0, miss: 0, prompt: words(0), ranked, at: 0,
    meter: { value: 0, label: `Report 1 of ${marks.length}: ${NAMES[ranked[0].r.id]} · Noise ${Math.round(ranked[0].n)}`, pointer: 0, mark: marks[0], window: win },
    tap() {
      const d = Math.abs(p.meter.pointer - marks[k2]), off = Math.min(d, 1 - d); // (round the table: 0.99 is next to 0.01)
      if (off <= win) {
        k2++;
        p.hit = 1;
        p.at = k2;
        if (k2 < marks.length) (p.meter.mark = marks[k2]), (p.prompt = words(k2)), (p.meter.label = `Report ${k2 + 1} of ${marks.length}: ${NAMES[ranked[k2].r.id]} · Noise ${Math.round(ranked[k2].n)}`);
      } else p.miss = 1;
      p.meter.value = k2 / marks.length;
    },
    update(dt) {
      t += dt * speed;
      p.meter.pointer = t % 1;
      p.hit = Math.max(0, p.hit - dt * 3);
      p.miss = Math.max(0, p.miss - dt * 3);
      return k2 >= marks.length ? "done" : null;
    },
  };
  return p;
}

/* ---------- councillors: real Sendlings on their tiers (folk.js: one instanced draw), nodding along ---------- */
const COUNCIL_S = 0.9;
const SC = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color() };

export default {
  look: { finish: "hall" }, // (the house style: rooms-finish.js)
  keeperColor: "#9fe0ff",
  build(k) {
    const { b } = k, H = k.room.h, W = k.room.w;
    const Mk = mapKit();
    k.at(0, 0);
    if (k.room.keeper) k.post(k.room.keeper.lx, k.room.keeper.ld, 0.32, 1.8); // (the keeper rooms-3d.js stands at its post)
    // the floor: a compass rose round the map table, a runner from the door
    b.put("toon", "box", "#3a2a5a", 0, 0.006, 7, 2.4, 0.012, 11);
    b.put("toon", "box", C.brassD, 0, 0.01, 7, 2.1, 0.012, 10.7);
    b.put("toon", "box", "#3a2a5a", 0, 0.014, 7, 1.9, 0.012, 10.5);
    b.put("toon", "cyl", "#2a3a5a", TABLE.x, 0.006, TABLE.z, 3.6, 0.012, 3.6);
    b.put("toon", "ring", C.brass, TABLE.x, 0.02, TABLE.z, 3.6, 3.6, 1, Math.PI / 2);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; b.put("toon", "pyr", i % 4 ? C.stoneL : C.brass, TABLE.x + Math.sin(a) * 2.7, 0.016, TABLE.z + Math.cos(a) * 2.7, 0.18, 0.02, i % 4 ? 0.6 : 1.4, 0, a); }

    // the map table: a stone drum, a brass-rimmed top, the map (a canvas) laid into it
    k.at(TABLE.x, TABLE.z);
    b.put("toon", "cyl", C.stoneD, 0, 0.45, 0, 1.35, 0.9, 1.35);
    b.put("toon", "cyl", C.stoneD, 0, 0.45, 0, 1.35, 0.9, 1.35, 0, Math.PI / 12);
    b.put("toon", "cyl", C.stone, 0, 0.05, 0, 1.5, 0.1, 1.5);
    b.put("toon", "cyl", C.woodD, 0, TABLE.top - 0.04, 0, TABLE.r, 0.08, TABLE.r);
    b.put("toon", "cyl", C.woodD, 0, TABLE.top - 0.04, 0, TABLE.r, 0.08, TABLE.r, 0, Math.PI / 12);
    b.put("toon", "tor", C.brass, 0, TABLE.top, 0, TABLE.r, TABLE.r, 0.3, Math.PI / 2);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.put("glow", "sph", C.sky, Math.sin(a) * 1.37, 0.55, Math.cos(a) * 1.37, 0.06); }
    const mapGeo = new THREE.CircleGeometry(TABLE.map, 64);
    mapGeo.rotateX(-Math.PI / 2);
    mapGeo.rotateY(Math.PI);
    k.place(new THREE.Mesh(mapGeo, Mk.mapMat), TABLE.x, TABLE.z, 0, TABLE.top + 0.005);
    k.post(TABLE.x, TABLE.z, TABLE.r, 1);
    drawMap(k, null);

    // the herald's podium behind the table; the herald stands behind it (the keeper)
    k.at(0, 17.4, Math.PI);
    b.put("toon", "box", C.woodD, 0, 0.55, 0, 0.9, 1.1, 0.5);
    b.put("toon", "box", C.wood, 0, 1.18, -0.05, 1.05, 0.08, 0.7, 0.35);
    b.put("toon", "box", C.velvet, 0, 0.7, 0.26, 0.6, 0.8, 0.02);
    b.put("glow", "oct", C.sky, 0, 0.75, 0.28, 0.12, 0.16, 0.03);
    k.solid(0, 17.4, 1, 0.6, 1.25);
    const book = k.mesh((bb) => {
      bb.put("toon", "box", C.parch, -0.16, 0, 0, 0.3, 0.02, 0.4, 0, 0, 0.08);
      bb.put("toon", "box", C.parch, 0.16, 0, 0, 0.3, 0.02, 0.4, 0, 0, -0.08);
      bb.put("glow", "box", "#ffffff", -0.16, 0.015, 0, 0.18, 0.005, 0.28, 0, 0, 0.08);
    });
    book.traverse((o) => { if (o.isMesh && o.material === k.mats.glow) o.material = Mk.bookMat; });
    const bookHold = new THREE.Group(), tilt = new THREE.Group(); // (the lectern's top, as the batch put it: then the book on it)
    tilt.position.set(0, 1.18, -0.05);
    tilt.rotation.x = 0.35;
    book.position.set(0, 0.05, 0);
    tilt.add(book);
    bookHold.add(tilt);
    k.place(bookHold, 0, 17.4, Math.PI, 0);
    k.state.book = book;

    // the councillors' tiers along both walls: a bench and a raised bench behind it, councillors seated on them
    const seats = [];
    for (const s of [-1, 1]) {
      const z0 = s > 0 ? 12.2 : 5.4, z1 = 20.6, zm = (z0 + z1) / 2, dz = z1 - z0;
      k.at(s * 9.9, zm);
      b.put("toon", "box", C.stoneD, s * -0.9, 0.22, 0, 1.4, 0.44, dz); // the lower tier
      b.put("toon", "box", C.wood, s * -1.25, 0.47, 0, 0.6, 0.06, dz);
      b.put("toon", "box", C.stoneD, s * 0.65, 0.55, 0, 1.7, 1.1, dz); // the upper tier
      b.put("toon", "box", C.wood, s * 0.45, 1.13, 0, 0.6, 0.06, dz);
      b.put("toon", "box", C.velvet, s * 1.3, 1.6, 0, 0.3, 1, dz); // its backrest
      b.put("toon", "box", C.brass, s * -1.62, 0.46, 0, 0.04, 0.04, dz);
      k.solid(s * 9.9, zm, 3.3, dz, 1.5);
      for (let z = z0 + 0.8; z < z1 - 0.4; z += 1.6) {
        seats.push({ x: s * (9.9 - 1.25), y: 0.42, z, ry: (-s * Math.PI) / 2 });
        seats.push({ x: s * (9.9 + 0.45), y: 1.08, z: z + 0.8, ry: (-s * Math.PI) / 2 });
      }
    }
    // the councillors: real Sendlings (../../folk.js) in their regions' colours, seated, one draw; they nod along
    const folk = createFolk({ cap: seats.length, pose: "stand", detail: "near", name: "councillors", moving: true });
    k.place(folk.group, 0, 0);
    seats.forEach((P, i) => folk.colors(i, folkColors(BANNER[(i * 5) % BANNER.length], i)));
    k.state.heads = { folk, seats };

    // the regions' banners along both walls (six a side), on brass rods
    OUT.forEach((r, i) => { // (high: over the wall lamps)
      const s = i < 6 ? 1 : -1, z = 3.6 + (i % 6) * 3.2, c = BANNER[i];
      k.at(s * (W / 2 - 0.45), z, (-s * Math.PI) / 2);
      b.put("toon", "cyl", C.brass, 0, 10.25, 0.15, 0.04, 1.6, 0.04, 0, 0, Math.PI / 2);
      b.put("toon", "box", c, 0, 8.9, 0.12, 1.3, 2.4, 0.04);
      b.put("toon", "pyr", c, 0, 7.45, 0.12, 0.92, 0.5, 0.03, Math.PI, Math.PI / 4);
      b.put("glow", "oct", i % 3 ? "#ffe2a0" : C.sky, 0, 9.1, 0.15, 0.3, 0.38, 0.03);
      b.put("toon", "box", C.brass, 0, 8.0, 0.15, 1.3, 0.05, 0.02);
    });

    // columns in the four corners of the floor
    for (const [x, z] of [[-6.2, 4.6], [6.2, 4.6], [-6.2, 20.2], [6.2, 20.2]]) {
      k.at(x, z);
      b.put("toon", "cyl", C.stoneL, 0, 0.2, 0, 0.75, 0.4, 0.75);
      b.put("toon", "cyl", C.stone, 0, H / 2, 0, 0.52, H, 0.52);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.put("toon", "box", C.stoneL, Math.sin(a) * 0.5, H / 2, Math.cos(a) * 0.5, 0.08, H - 1, 0.08, 0, a); }
      b.put("toon", "cyl", C.stoneL, 0, H - 0.3, 0, 0.75, 0.6, 0.75);
      b.put("toon", "tor", C.brass, 0, 1.4, 0, 0.54, 0.54, 0.3, Math.PI / 2);
      k.post(x, z, 0.75, H);
    }
    // the great round window over the herald, and two chandeliers over the floor
    k.at(0, k.room.d - 0.06);
    b.put("toon", "cyl", C.stoneD, 0, 7.4, 0, 2.7, 0.12, 2.7, Math.PI / 2);
    b.put("glow", "disc", "#2a5a9a", 0, 7.4, -0.07, 2.4, 1, 2.4, -Math.PI / 2);
    b.put("toon", "tor", C.stoneL, 0, 7.4, -0.1, 2.5, 2.5, 0.6);
    b.put("toon", "tor", C.stoneL, 0, 7.4, -0.12, 1.1, 1.1, 0.4);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.put("toon", "box", C.stoneL, Math.sin(a) * 1.75, 7.4 + Math.cos(a) * 1.75, -0.12, 0.08, 1.3, 0.06, 0, 0, -a); }
    b.put("glow", "oct", C.sky, 0, 7.4, -0.14, 0.5, 0.65, 0.05);
    for (const z of [8, 15.3]) {
      k.at(0, z);
      b.put("toon", "cyl", C.brassD, 0, H - 0.9, 0, 0.02, 1.8, 0.02);
      b.put("toon", "tor", C.brass, 0, H - 1.9, 0, 1.1, 1.1, 0.6, Math.PI / 2);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; b.put("toon", "cyl", C.parch, Math.sin(a) * 1.1, H - 1.75, Math.cos(a) * 1.1, 0.04, 0.2, 0.04); b.put("glow", "sph", "#ffd890", Math.sin(a) * 1.1, H - 1.58, Math.cos(a) * 1.1, 0.05, 0.08, 0.05); }
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.put("toon", "cyl", C.brassD, Math.sin(a) * 0.55, H - 1.4, Math.cos(a) * 0.55, 0.01, 1.1, 0.01, Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45); }
    }

    // the writ desk: dark wood, a candle and the wax, an inkwell, sealed scrolls stacked; the rack of writs behind it
    k.at(DESK.x, DESK.z);
    b.put("toon", "box", C.woodD, 0, DESK.top / 2, 0, 2.2, DESK.top, 0.75);
    b.put("toon", "box", C.wood, 0, DESK.top + 0.02, 0, 2.3, 0.04, 0.85);
    b.put("toon", "box", C.velvet, 0.05, DESK.top + 0.045, -0.05, 0.9, 0.01, 0.55);
    b.put("toon", "cyl", "#e8e0cc", -0.85, DESK.top + 0.14, 0.15, 0.05, 0.22, 0.05); // the candle
    b.put("toon", "cyl", C.brass, -0.85, DESK.top + 0.04, 0.15, 0.12, 0.03, 0.12);
    b.put("glow", "sph", "#ffd080", -0.85, DESK.top + 0.3, 0.15, 0.04, 0.08, 0.04);
    b.put("toon", "cyl", "#1a1428", -0.6, DESK.top + 0.06, 0.25, 0.06, 0.08, 0.06); // the inkwell
    b.put("toon", "cone", "#f4f0ff", -0.56, DESK.top + 0.2, 0.25, 0.03, 0.26, 0.01, 0, 0, -0.3);
    b.put("toon", "box", C.wax, -0.62, DESK.top + 0.05, -0.05, 0.16, 0.025, 0.025, 0, 0.5); // the wax stick
    for (let i = 0; i < 5; i++) { // scrolls stacked at its far end
      const y = DESK.top + 0.08 + ((i / 3) | 0) * 0.1, x = 0.7 + (i % 3) * 0.12 - ((i / 3) | 0) * 0.06;
      b.put("toon", "cyl", C.parch, x, y, 0.15, 0.05, 0.42, 0.05, Math.PI / 2);
      b.put("toon", "cyl", C.wax, x, y + 0.04, 0.15, 0.025, 0.01, 0.025);
    }
    k.solid(DESK.x, DESK.z, 2.3, 0.85, 1.05);
    k.at(DESK.x, DESK.z + 1.15);
    b.put("toon", "box", C.woodD, 0, 1.4, 0.15, 2.8, 2.8, 0.4);
    for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
      const x = -1.15 + c * 0.46, y = 0.35 + r * 0.5;
      b.put("toon", "box", "#140e10", x, y + 0.2, -0.04, 0.4, 0.42, 0.02);
      for (let j = 0; j < (r + c) % 3 + 1; j++) { b.put("toon", "cyl", C.parch, x - 0.1 + j * 0.1, y + 0.1 + (j % 2) * 0.08, -0.08, 0.045, 0.12, 0.045, Math.PI / 2); b.put("toon", "cyl", C.wax, x - 0.1 + j * 0.1, y + 0.1 + (j % 2) * 0.08, -0.145, 0.025, 0.01, 0.025, Math.PI / 2); }
    }
    b.put("toon", "box", C.brass, 0, 2.88, -0.06, 2.8, 0.08, 0.06);
    k.solid(DESK.x, DESK.z + 1.3, 2.8, 0.45, 2.8);
  },

  update(dt, t, k) {
    const s = k.state, Mk = mapKit();
    s.t = t;
    // the map follows the land's Noise (a redraw only when a number moves)
    if (t - (s.mapAt ?? -9) > 1.5) (s.mapAt = t), drawMap(k, s.hot ?? null);
    // the pillars of light over the map ease to each region's Noise
    if (s.pillars) {
      const { mesh, at, h } = s.pillars;
      for (let i = 0; i < OUT.length; i++) {
        const n = noiseOf(k, OUT[i].id), want = 0.06 + (n / 100) * 0.85, flash = s.flash?.[i] ? Math.max(0, s.flash[i] - t) : 0;
        h[i] += (want - h[i]) * Math.min(1, dt * 2);
        SC.p.set(at[i][0], TABLE.top + 0.01 + (h[i] + flash * 0.4) / 2, at[i][1]);
        SC.s.set(1 + flash * 0.6, h[i] + flash * 0.4, 1 + flash * 0.6);
        SC.q.identity();
        SC.m.compose(SC.p, SC.q, SC.s);
        mesh.setMatrixAt(i, SC.m);
        noiseColor(n, SC.c).multiplyScalar(0.9 + 0.25 * Math.sin(t * 3 + i) + flash * 1.5);
        mesh.setColorAt(i, SC.c);
      }
      SC.s.set(1, 1, 1);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    // the councillors nod along
    if (s.heads) {
      const { folk, seats } = s.heads;
      for (let i = 0; i < seats.length; i++) {
        const P = seats[i]; // (seated: the bench's height is where their middle rests)
        folk.put(i, P.x, P.y - 0.34 * COUNCIL_S, P.z, P.ry + Math.sin(t * 0.3 + i) * 0.3, COUNCIL_S, 0, Math.max(0, Math.sin(t * 0.9 + i * 1.3)) * 0.1);
      }
      folk.flush();
    }
    if (s.book) Mk.bookMat.color.set(C.sky).multiplyScalar(1.1 + 0.5 * Math.max(0, Math.sin(t * 2)) + (s.reading ? 0.8 : 0));
    s.writTick?.(dt, t);
  },

  parts: {
    "council:reports": (k) => {
      const g = new THREE.Group(), Mk = mapKit(), z = TABLE.z - 13;
      // a pillar of light over each region (one instanced draw): as tall as its Noise
      const at = OUT.map((r) => { const [u, v] = onCanvas(k.room, midOf(r)), rr = TABLE.map * ((RING[r.ring][0] + RING[r.ring][1]) / 2); return [TABLE.x - u * rr, TABLE.z - v * rr]; });
      const pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 1, 8), Mk.pillarMat, OUT.length);
      pillars.frustumCulled = false;
      for (let i = 0; i < OUT.length; i++) pillars.setColorAt(i, SC.c.set(C.calm));
      k.place(pillars, 0, 0);
      k.state.pillars = { mesh: pillars, at, h: OUT.map(() => 0.06) };
      k.state.flash = OUT.map(() => 0);
      // the beam: a thin wedge of light from the middle to the rim, turning with the play's pointer
      const beam = new THREE.Mesh(new THREE.CircleGeometry(TABLE.map * 0.98, 12, -0.07, 0.14).rotateX(-Math.PI / 2), Mk.beamMat);
      const arm = new THREE.Group();
      arm.add(beam);
      arm.position.set(0, TABLE.top + 0.03, z);
      g.add(arm);
      return {
        obj: g,
        anim(s) {
          const p = s.p;
          k.state.reading = !!s.active;
          if (!p) { Mk.beamMat.opacity = 0; k.state.hot = null; return void drawMap(k, null); }
          // the pointer is a bearing (0 = north); the beam points that way across the table
          const [u, v] = onCanvas(k.room, p.meter.pointer * 360);
          arm.rotation.y = Math.atan2(v, -u); // (the wedge's middle is its local +x; the table's (lx, ld) is (-u, -v))
          Mk.beamMat.opacity = 0.55 + 0.25 * s.hit;
          const hot = p.ranked?.[Math.min(p.ranked.length - 1, Math.round((p.meter.value ?? 0) * p.ranked.length))]?.r.id ?? null;
          if (hot !== k.state.hot) (k.state.hot = hot), drawMap(k, hot);
          if (s.hit > 0.95) {
            const done = p.ranked?.[(p.at ?? 1) - 1];
            if (done) {
              const i = OUT.indexOf(done.r);
              k.state.flash[i] = (k.state.t ?? 0) + 1.2;
              const [px, pz] = k.state.pillars.at[i];
              k.sparks(px, TABLE.top + 0.6, pz, "#c8ff2e", 10);
            }
          }
        },
        done() { Mk.beamMat.opacity = 0; k.state.hot = null; drawMap(k, null); k.sparks(TABLE.x, 1.6, TABLE.z, "#9fe0ff", 18); },
      };
    },

    "council:writ": (k) => {
      const g = new THREE.Group(), y0 = DESK.top + 0.045, z = DESK.z - 8 - 0.05;
      // the writ on the desk: a sheet, the wax that drips on it, the seal pressed in, then rolled and tied
      const sheet = k.mesh((bb) => {
        bb.put("toon", "box", C.parch, 0, 0, 0, 0.56, 0.01, 0.4);
        for (let i = 0; i < 5; i++) bb.put("toon", "box", "#6a5a7a", -0.05, 0.006, -0.13 + i * 0.05, 0.36 - (i % 2) * 0.08, 0.002, 0.01);
      });
      sheet.position.set(0, y0 + 0.005, z);
      const blob = k.mesh((bb) => { bb.put("toon", "cyl", C.wax, 0, 0, 0, 0.06, 0.02, 0.06); bb.put("glow", "ring", "#ffd23a", 0, 0.012, 0, 0.035, 0.035, 0.3, Math.PI / 2); });
      blob.position.set(0.17, y0 + 0.015, z + 0.1);
      blob.scale.setScalar(0.001);
      const stamp = k.mesh((bb) => {
        bb.put("toon", "cyl", C.brass, 0, 0.03, 0, 0.055, 0.06, 0.055);
        bb.put("toon", "cyl", C.woodD, 0, 0.15, 0, 0.035, 0.2, 0.035);
        bb.put("toon", "sph", C.woodD, 0, 0.27, 0, 0.05);
      });
      const STAMP_REST = [0.5, y0, z + 0.02];
      stamp.position.set(...STAMP_REST);
      const scroll = k.mesh((bb) => {
        bb.put("toon", "cyl", C.parch, 0, 0, 0, 0.055, 0.42, 0.055, 0, 0, Math.PI / 2);
        bb.put("toon", "tor", C.wax, 0, 0, 0, 0.06, 0.06, 0.3, 0, Math.PI / 2);
        bb.put("toon", "cyl", C.wax, 0, 0.06, 0, 0.03, 0.012, 0.03);
      });
      scroll.position.set(0, y0 + 0.06, z);
      scroll.visible = false;
      g.add(sheet, blob, stamp, scroll);
      let press = 0, fly = null;
      const reset = () => {
        sheet.visible = true;
        sheet.scale.set(1, 1, 1);
        blob.scale.setScalar(0.001);
        blob.position.set(0.17, y0 + 0.015, z + 0.1);
        scroll.visible = false;
        scroll.scale.setScalar(1);
        scroll.position.set(0, y0 + 0.06, z);
        stamp.position.set(...STAMP_REST);
      };
      k.state.writTick = (dt, t) => {
        if (fly == null) return;
        const a = Math.min(1, (t - fly) / 0.9); // the sealed writ lifts off the desk and into your hands
        scroll.position.set(0, y0 + 0.06 + Math.sin(a * Math.PI) * 0.6 + a * 0.4, z - a * 1.25);
        scroll.scale.setScalar(Math.max(0.001, 1 - a * a));
        if (t - fly > 3) (fly = null), reset();
      };
      return {
        obj: g,
        anim(s, dt) {
          if (fly != null) return;
          const v = s.active ? s.value ?? 0 : 0, n = Math.round(v * 3);
          if (!s.active) return reset();
          if (s.hit > 0.95) {
            if (n === 1) k.sparks(DESK.x + 0.17, DESK.top + 0.2, DESK.z + 0.05, "#c81e3a", 5);
            if (n === 2) (press = 1), k.sparks(DESK.x + 0.17, DESK.top + 0.15, DESK.z + 0.05, "#ffd23a", 8);
          }
          blob.scale.setScalar(n >= 1 ? 1 : 0.001);
          press = Math.max(0, press - dt * 2.5);
          if (n >= 1) stamp.position.set(0.17, y0 + 0.02 + (n >= 2 ? 0.25 * (1 - press) * (1 - press) : 0.22), z + 0.1);
          if (n >= 3) (sheet.scale.z = 0.05), (scroll.visible = true), (blob.position.set(0, y0 + 0.1, z));
        },
        done() {
          sheet.visible = false;
          scroll.visible = true;
          blob.scale.setScalar(0.001);
          stamp.position.set(...STAMP_REST);
          fly = k.state.t ?? 0;
          k.sparks(DESK.x, DESK.top + 0.4, DESK.z - 0.3, "#c8ff2e", 12);
        },
      };
    },
  },

  plays: {
    "council:reports": { make: sweep, marks: 3, speed: 0.26, window: 0.06, words: "Hear the region reports" },
    "council:writ": { type: "pump", n: 3, words: "Melt the wax, press the seal, roll the writ" },
  },
};

