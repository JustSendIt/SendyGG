// The Exchange's inside (realm/citadel/rooms.js "exchange"): Closing Bell. A trading floor: the great price board across
// the far wall (its prices tick), tickers running along both walls under the galleries, the trading post in the middle
// with its traders calling and waving, the lots stacked on one side, the buyers at their counter on the other with
// their bidding paddles up, and the brass closing bell on its gantry by the way in.
//
// Closing Bell: stand at the rail and read the board (stand still while the reading light runs down every row), heave
// a lot off the stack (it's in your hands), carry it across the floor and set it on the buyers' counter (three
// times: the counter fills, the buyers bid), then ring the bell: it swings and clangs, and the board reads CLOSED.
// A lot set down on the buyers' counter is also how an order goes out: the Exchange sheet's buy, listing or packing up
// (the job on order, realm/citadel/rooms.js JOBS) is sent from your wallet as the server takes that drop.
import * as THREE from "three";
import { Batch } from "/realm/citadel/kit.js";
import { createFolk, folkColors, folkSoup } from "../../folk.js";

const BOARD = { z: 23.72, y: 6.4, w: 15, h: 5.6 }; // the price board on the far wall (centre height, size)
const LOTS = [-8, 13.6]; // the stack of lots (in front of the station at (-8, 12))
const BUYERS = { x0: 5.6, x1: 10.6, z: 13.5, top: 1.05 }; // the buyers' counter (in front of the station at (8, 12))
const POSTS = [[5, 16.6], [-5, 16.6]]; // the trading posts either side of the floor (the middle stays clear: the board's view)
const GOODS = [
  ["$SEND", 1.284], ["IRON BAR", 12.4], ["HASH CRYSTAL", 48.1], ["LAKE FISH", 3.62], ["MEADOW HERBS", 2.18], ["BRIDGE PLANK", 7.75],
  ["WARD LENS", 31.9], ["VALIDATOR SEAL", 64.2], ["TRAVEL RATION", 1.45], ["LANTERN OIL", 4.08], ["SPIRIT INCENSE", 18.6], ["SKY SILK", 22.3],
];
const TZ = new Date().getTimezoneOffset() * 60000; // (the clock's hands read local time without a Date a frame)
const C = {
  wood: "#6a4428", woodD: "#3e2716", woodL: "#8a5c36", brass: "#e0b44a", brassD: "#a8823a", board: "#16121e", cream: "#fff2d6",
  crate: "#b07a3e", crateD: "#7a5028", rope: "#d8c08a", green: "#4dff7a", red: "#ff4f6a", amber: "#ffb340", marble: "#efe6d8",
};

/* ---------- the board and the tickers: canvases kept for the module's life (a room rebuilt reuses them) ---------- */
let TEX = null;
function textures() {
  if (TEX) return TEX;
  const board = document.createElement("canvas");
  board.width = 1024;
  board.height = 384;
  const bt = new THREE.CanvasTexture(board);
  bt.colorSpace = THREE.SRGBColorSpace;
  bt.anisotropy = 4;
  const tick = document.createElement("canvas");
  tick.width = 2048;
  tick.height = 64;
  const tt = new THREE.CanvasTexture(tick);
  tt.colorSpace = THREE.SRGBColorSpace;
  tt.wrapS = THREE.RepeatWrapping;
  TEX = {
    board, bt, tick, tt,
    boardMat: new THREE.MeshBasicMaterial({ map: bt, color: new THREE.Color(0.92, 0.92, 0.92) }),
    tickMat: new THREE.MeshBasicMaterial({ map: tt, color: new THREE.Color(0.95, 0.95, 0.95) }),
    cursorMat: new THREE.MeshBasicMaterial({ color: new THREE.Color("#c8ff2e").multiplyScalar(1.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    chart: null,
    chartTex: null,
    screenMat: null,
    prices: GOODS.map(([, p]) => ({ p, d: 0, at: -9 })),
    seed: 7,
    drawn: -1,
    closedUntil: 0,
  };
  TEX.chart = document.createElement("canvas");
  TEX.chart.width = 768; // (drawn as 256 × 96, three dots to each)
  TEX.chart.height = 288;
  TEX.chartTex = new THREE.CanvasTexture(TEX.chart);
  TEX.chartTex.colorSpace = THREE.SRGBColorSpace;
  TEX.screenMat = new THREE.MeshBasicMaterial({ map: TEX.chartTex, color: new THREE.Color(0.95, 0.95, 0.95) });
  TEX.hist = Array.from({ length: 40 }, (_, i) => 1.284 * (1 + Math.sin(i * 0.7) * 0.01));
  drawTicker(TEX);
  return TEX;
}
const rand = (T) => ((T.seed = (Math.imul(T.seed, 1664525) + 1013904223) >>> 0) / 4294967296);
function drawTicker(T) {
  const g = T.tick.getContext("2d");
  g.fillStyle = "#0c0a12";
  g.fillRect(0, 0, 2048, 64);
  g.font = "bold 34px system-ui, sans-serif";
  g.textBaseline = "middle";
  let x = 12;
  for (let i = 0; x < 2040; i = (i + 1) % GOODS.length) {
    const [name, p] = GOODS[i], up = (i * 5 + 3) % 7 > 2;
    g.fillStyle = "#fff2d6";
    g.fillText(name, x, 33);
    x += g.measureText(name).width + 12;
    const s = `${p.toFixed(2)} ${up ? "▲" : "▼"}${(((i * 37) % 19) / 10 + 0.1).toFixed(1)}%`;
    g.fillStyle = up ? "#4dff7a" : "#ff4f6a";
    g.fillText(s, x, 33);
    x += g.measureText(s).width + 26;
    g.fillStyle = "#ffb340";
    g.fillText("◆", x, 33);
    x += 44;
  }
  T.tt.needsUpdate = true;
}
/** The board: twelve goods in two columns, each tick moving a couple of prices; CLOSED after the bell. */
function drawBoard(T, t) {
  const g = T.board.getContext("2d"), W = 1024, H = 384, closed = t < T.closedUntil;
  g.fillStyle = "#120e18";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#2a1e10";
  g.fillRect(0, 0, W, 58);
  g.font = "bold 34px system-ui, sans-serif";
  g.textBaseline = "middle";
  g.fillStyle = "#ffb340";
  g.fillText("THE EXCHANGE · SENDLANDS PRICES", 22, 30);
  const d = new Date(), clock = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  g.textAlign = "right";
  g.fillStyle = closed ? "#ff4f6a" : "#4dff7a";
  g.fillText(`${closed ? "● CLOSED" : "● OPEN"}  ${clock}`, W - 22, 30);
  g.textAlign = "left";
  for (let i = 0; i < GOODS.length; i++) {
    const col = i % 2, row = (i / 2) | 0, x = 22 + col * 506, y = 72 + row * 52, P = T.prices[i], fresh = t - P.at < 0.9 && !closed;
    if (fresh) (g.fillStyle = P.d >= 0 ? "rgba(77,255,122,.18)" : "rgba(255,79,106,.2)"), g.fillRect(x - 10, y - 2, 492, 48);
    g.fillStyle = row % 2 ? "#1a1522" : "#16121e";
    if (!fresh) g.fillRect(x - 10, y - 2, 492, 48);
    g.font = "bold 28px system-ui, sans-serif";
    g.fillStyle = "#fff2d6";
    g.fillText(GOODS[i][0], x, y + 22);
    g.textAlign = "right";
    g.font = "bold 30px ui-monospace, Menlo, monospace";
    g.fillStyle = "#ffffff";
    g.fillText(P.p.toFixed(P.p < 10 ? 3 : 2), x + 330, y + 22);
    g.fillStyle = P.d >= 0 ? "#4dff7a" : "#ff4f6a";
    g.fillText(`${P.d >= 0 ? "▲" : "▼"}${Math.abs(P.d).toFixed(1)}%`, x + 476, y + 22);
    g.textAlign = "left";
  }
  if (closed) {
    g.fillStyle = "rgba(18,14,24,.72)";
    g.fillRect(0, 58, W, H - 58);
    g.font = "bold 76px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillStyle = "#ffb340";
    g.fillText("MARKET CLOSED", W / 2, 200);
    g.font = "bold 30px system-ui, sans-serif";
    g.fillStyle = "#fff2d6";
    g.fillText("the closing bell has rung · see you at the open", W / 2, 268);
    g.textAlign = "left";
  }
  T.bt.needsUpdate = true;
  // the posts' screens: $SEND's last forty ticks as a line
  const c = T.chart.getContext("2d"), hist = T.hist, lo = Math.min(...hist), hi = Math.max(...hist), up = hist[hist.length - 1] >= hist[0];
  c.setTransform(3, 0, 0, 3, 0, 0);
  c.fillStyle = "#0c0a12";
  c.fillRect(0, 0, 256, 96);
  c.strokeStyle = "rgba(255,179,64,.25)";
  c.lineWidth = 1;
  for (let y = 30; y < 96; y += 22) (c.beginPath(), c.moveTo(0, y), c.lineTo(256, y), c.stroke());
  c.strokeStyle = up ? "#4dff7a" : "#ff4f6a";
  c.lineWidth = 3;
  c.beginPath();
  hist.forEach((v, i) => { const x = 4 + (i / (hist.length - 1)) * 248, y = 88 - ((v - lo) / (hi - lo || 1)) * 56; i ? c.lineTo(x, y) : c.moveTo(x, y); });
  c.stroke();
  c.font = "bold 22px system-ui, sans-serif";
  c.fillStyle = "#fff2d6";
  c.fillText(`$SEND ${T.prices[0].p.toFixed(3)}`, 8, 22);
  T.chartTex.needsUpdate = true;
}

const SC = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, "YXZ"), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), c: new THREE.Color(), v: new THREE.Vector3() };
/* ---------- a crowd: real Sendlings (../../folk.js): one draw for them, one for their right arms (a bidding paddle in each hand) ---------- */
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
  look: { finish: "market" }, // (the house style: rooms-finish.js)
  keeperColor: "#ffb340",
  build(k) {
    const { b } = k, W = k.room.w, D = k.room.d, Hh = k.room.h;
    const T = textures();
    if (k.room.keeper) k.post(k.room.keeper.lx, k.room.keeper.ld, 0.32, 1.8); // (the keeper rooms-3d.js stands at its post)
    k.at(0, 0);
    // the floor: a gold-lined pit round each trading post
    for (const [px, pz] of POSTS) {
      b.put("toon", "cyl", "#4a3626", px, 0.006, pz, 2.9, 0.012, 2.9);
      b.put("toon", "ring", C.brass, px, 0.02, pz, 2.9, 2.9, 1, Math.PI / 2);
      b.put("toon", "ring", C.brassD, px, 0.02, pz, 2.3, 2.3, 1, Math.PI / 2);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; b.put("toon", "box", C.brassD, px + Math.sin(a) * 2.6, 0.016, pz + Math.cos(a) * 2.6, 0.07, 0.02, 0.5, 0, a); }
    }
    for (const z of [8.5, 11.5]) b.put("glow", "box", C.amber, 0, 0.012, z, 18, 0.01, 0.05); // the floor's lanes

    // the price board: a dark frame, the board's canvas, brass trim, lamps over it; a brass rail to read it from
    k.at(0, BOARD.z);
    b.put("toon", "box", C.woodD, 0, BOARD.y, 0.14, BOARD.w + 1, BOARD.h + 1.2, 0.3);
    b.put("toon", "box", C.brass, 0, BOARD.y + BOARD.h / 2 + 0.55, -0.04, BOARD.w + 1.1, 0.14, 0.12);
    b.put("toon", "box", C.brass, 0, BOARD.y - BOARD.h / 2 - 0.55, -0.04, BOARD.w + 1.1, 0.14, 0.12);
    for (const s of [-1, 1]) b.put("toon", "box", C.brass, s * (BOARD.w / 2 + 0.5), BOARD.y, -0.04, 0.14, BOARD.h + 1.2, 0.12);
    b.put("toon", "box", C.woodL, 0, BOARD.y + BOARD.h / 2 + 1.15, -0.02, 6, 0.9, 0.2); // the crest over it
    b.put("glow", "box", C.amber, 0, BOARD.y + BOARD.h / 2 + 1.15, -0.13, 5.4, 0.12, 0.02);
    for (let i = -3; i <= 3; i++) {
      b.put("toon", "cyl", C.brassD, i * 2.4, BOARD.y + BOARD.h / 2 + 0.85, -0.5, 0.03, 0.03, 0.8, Math.PI / 2);
      b.put("glow", "sph", "#fff0c8", i * 2.4, BOARD.y + BOARD.h / 2 + 0.75, -0.9, 0.11);
    }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), T.boardMat);
    k.place(board, 0, BOARD.z - 0.03, Math.PI, BOARD.y);
    k.solid(0, BOARD.z + 0.1, BOARD.w + 1, 0.5, Hh);
    k.at(0, 22.9);
    for (const x of [-6, -2, 2, 6]) b.put("toon", "cyl", C.brassD, x, 0.5, 0, 0.05, 1, 0.05);
    b.put("toon", "cyl", C.brass, 0, 1.02, 0, 0.06, 12.4, 0.06, 0, 0, Math.PI / 2);
    k.solid(0, 22.9, 12.4, 0.2, 1.05);

    // the galleries along both walls, the tickers running under them, traders' desks below
    for (const s of [-1, 1]) {
      const x = s * (W / 2 - 1.1);
      k.at(0, 0);
      b.put("toon", "box", C.woodD, x, 5.35, 12.5, 2.2, 0.3, 17);
      b.put("toon", "box", C.wood, x - s * 1.05, 5.9, 12.5, 0.1, 0.8, 17); // the balustrade
      for (let z = 4.5; z <= 20.5; z += 0.8) b.put("toon", "cyl", C.brassD, x - s * 1.05, 5.85, z, 0.035, 0.7, 0.035);
      b.put("toon", "box", C.brass, x - s * 1.05, 6.32, 12.5, 0.16, 0.06, 17.1);
      for (const z of [4.6, 12.5, 20.4]) b.put("toon", "cyl", C.woodD, x - s * 0.9, 2.6, z, 0.16, 5.2, 0.16);
      k.solid(x, 12.5, 2.2, 17, 0.4, 5.2);
      for (const z of [4.6, 12.5, 20.4]) k.post(x - s * 0.9, z, 0.2, 5.2);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.42), T.tickMat);
      k.place(strip, s * (W / 2 - 0.52), 12.5, (-s * Math.PI) / 2, 4.6);
      k.at(s * (W / 2 - 0.5), 12.5, (-s * Math.PI) / 2);
      b.put("toon", "box", C.woodD, 0, 4.6, -0.02, 16.3, 0.62, 0.04);
      b.put("glow", "box", C.amber, 0, 4.92, 0.01, 16.3, 0.03, 0.02);
      b.put("glow", "box", C.amber, 0, 4.28, 0.01, 16.3, 0.03, 0.02);
      // spectators along the gallery rail (still: up out of the way)
      for (const z of [6.2, 9.8, 15.4, 18.6]) {
        k.at(x - s * 0.3, z, (-s * Math.PI) / 2);
        figure(b, ["#8a5cc8", "#3ab0ff", "#ff7a3a", "#4dd08a"][Math.abs(Math.round(z * s)) % 4], 5.5);
      }
    }
    // the clock over the way in (its hands: update's), with the Exchange's name plate
    k.at(0, 0.05);
    b.put("toon", "cyl", C.woodD, 0, 6.6, 0, 1.25, 0.12, 1.25, Math.PI / 2);
    b.put("toon", "cyl", C.cream, 0, 6.6, 0.07, 1.1, 0.04, 1.1, Math.PI / 2);
    b.put("toon", "ring", C.brass, 0, 6.6, 0.1, 1.18, 1.18, 1.4);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; b.put("toon", "box", "#2a1e14", Math.sin(a) * 0.95, 6.6 + Math.cos(a) * 0.95, 0.1, 0.05, i % 3 ? 0.12 : 0.22, 0.02, 0, 0, -a); }
    b.put("toon", "box", C.woodL, 0, 5.05, 0.05, 3.4, 0.6, 0.12);
    b.put("glow", "box", C.amber, 0, 5.05, 0.13, 3, 0.08, 0.02);
    const hands = k.mesh((bb) => {
      bb.put("toon", "box", "#2a1e14", 0, 0.3, 0, 0.07, 0.6, 0.02);
    });
    const minute = k.mesh((bb) => bb.put("toon", "box", "#2a1e14", 0, 0.42, 0, 0.05, 0.84, 0.02));
    k.place(hands, 0, 0.17, 0, 6.6);
    k.place(minute, 0, 0.19, 0, 6.6);
    k.state.clock = { hands, minute };

    // the keeper's lectern, by the clerk
    k.at(1.3, 5.4, Math.PI);
    b.put("toon", "box", C.wood, 0, 0.55, 0, 0.7, 1.1, 0.5);
    b.put("toon", "box", C.woodL, 0, 1.15, 0.05, 0.8, 0.06, 0.6, -0.3);
    b.put("toon", "box", C.cream, 0, 1.2, 0.05, 0.6, 0.02, 0.4, -0.3);
    k.solid(1.3, 5.4, 0.8, 0.6, 1.2);

    // the lots: crates stacked on pallets along the left of the floor (the stack at the station is LOTS)
    const crateAt = (x, y, z, ry = 0, s = 1) => { k.at(x, z, ry, s, y); crate(b); };
    k.at(LOTS[0], LOTS[1]);
    b.put("toon", "box", C.woodD, 0, 0.08, 0, 2.2, 0.16, 1.6);
    for (const [x, z] of [[-0.55, -0.4], [0.55, -0.4], [-0.55, 0.4], [0.55, 0.4]]) crateAt(LOTS[0] + x, 0.16, LOTS[1] + z);
    for (const [x, z] of [[0.55, 0.4], [-0.55, 0.4], [0.55, -0.4]]) crateAt(LOTS[0] + x, 0.96, LOTS[1] + z, 0.1);
    k.solid(LOTS[0], LOTS[1], 2.2, 1.7, 1.8);
    for (const [x, z, n] of [[-10.4, 9.2, 3], [-10.4, 10.6, 2], [-10.4, 16.8, 3], [-10.4, 18.2, 1], [-8.6, 17.6, 2]]) {
      for (let i = 0; i < n; i++) crateAt(x, i * 0.8, z, (i * 0.4) % 1);
      k.solid(x, z, 1, 1, n * 0.8);
    }
    k.at(-6.4, 14.4, 0.4); // a hand truck
    b.put("toon", "box", "#5a6078", 0, 0.05, 0.3, 0.6, 0.04, 0.4);
    for (const s of [-1, 1]) (b.put("toon", "cyl", "#5a6078", s * 0.28, 0.65, 0, 0.03, 1.3, 0.03), b.put("toon", "cyl", "#2a2440", s * 0.3, 0.14, 0.05, 0.14, 0.06, 0.14, 0, 0, Math.PI / 2));
    k.post(-6.4, 14.4, 0.35, 1.3);
    k.at(-8, 15.6); // a hanging sign over the stack: a crate's mark
    b.put("toon", "box", C.woodL, 0, 3.4, 0, 2.2, 0.8, 0.08);
    b.put("glow", "box", C.amber, -0.55, 3.4, -0.05, 0.5, 0.5, 0.01);
    b.put("toon", "box", C.cream, 0.4, 3.4, -0.05, 0.9, 0.12, 0.01);
    for (const s of [-1, 1]) b.put("toon", "cyl", C.brassD, s * 0.9, 4.4, 0, 0.02, 1.2, 0.02);

    // the buyers' counter: dark wood and brass, a little bell, the buyers behind it (the crowd), the lots set on it
    const bw = BUYERS.x1 - BUYERS.x0, bx = (BUYERS.x0 + BUYERS.x1) / 2;
    k.at(bx, BUYERS.z);
    b.put("toon", "box", C.woodD, 0, 0.5, 0, bw, 1, 0.8);
    for (let x = -bw / 2 + 0.5; x < bw / 2; x += 1) b.put("toon", "box", C.wood, x, 0.52, -0.41, 0.8, 0.66, 0.03);
    b.put("toon", "box", C.marble, 0, BUYERS.top, 0, bw + 0.1, 0.08, 0.92);
    b.put("toon", "box", C.brass, 0, BUYERS.top + 0.05, -0.44, bw + 0.1, 0.04, 0.05);
    b.put("toon", "box", C.woodL, 0, 2.9, 1.2, bw, 0.7, 0.1); // their sign
    b.put("glow", "box", C.green, 0, 2.9, 1.13, bw - 0.6, 0.08, 0.02);
    for (const s of [-1, 1]) b.put("toon", "cyl", C.woodD, s * (bw / 2 - 0.1), 1.95, 1.2, 0.07, 1.9, 0.07);
    k.solid(bx, BUYERS.z, bw + 0.1, 0.95, 1.1);
    k.solid(bx, BUYERS.z + 1.6, bw + 0.4, 1.8, 1.9); // where the buyers stand

    // the trading posts: six-sided booths, a head of four screens (the $SEND chart), a lamp on top
    const screenGeo = new THREE.PlaneGeometry(1.3, 0.48);
    for (const [px, pz] of POSTS) {
      k.at(px, pz);
      b.put("toon", "cyl6", C.woodD, 0, 0.55, 0, 1.0, 1.1, 1.0);
      b.put("toon", "cyl6", C.marble, 0, 1.12, 0, 1.1, 0.08, 1.1);
      b.put("toon", "cyl6", C.brass, 0, 0.06, 0, 1.05, 0.12, 1.05);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; b.put("toon", "box", C.cream, Math.sin(a) * 0.8, 1.17, Math.cos(a) * 0.8, 0.22, 0.01, 0.3, 0, a + 0.3); } // slips
      b.put("toon", "cyl", C.woodD, 0, 2.1, 0, 0.14, 1.9, 0.14);
      b.put("toon", "box", C.woodD, 0, 3.05, 0, 1.5, 0.62, 1.5);
      b.put("toon", "box", C.brass, 0, 2.72, 0, 1.56, 0.06, 1.56);
      b.put("toon", "box", C.brass, 0, 3.38, 0, 1.56, 0.06, 1.56);
      b.put("toon", "pyr", C.woodL, 0, 3.66, 0, 1.12, 0.5, 1.12, 0, Math.PI / 4);
      b.put("glow", "sph", "#fff0c8", 0, 3.98, 0, 0.14);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        k.place(new THREE.Mesh(screenGeo, T.screenMat), px + Math.sin(a) * 0.765, pz + Math.cos(a) * 0.765, a, 3.05);
      }
      k.post(px, pz, 1.1, 1.2);
      k.post(px, pz, 0.2, 3.6);
    }

    // lamps hung over the floor
    for (const [x, z] of [[-5, 8], [5, 8], [-5, 20.5], [5, 20.5], [0, 10.5], [0, 16.6]]) {
      k.at(x, z);
      b.put("toon", "cyl", C.brassD, 0, Hh - 1.2, 0, 0.02, 2.4, 0.02);
      b.put("toon", "cone", C.brass, 0, Hh - 2.5, 0, 0.6, 0.35, 0.6);
      b.put("glow", "sph", "#fff0c8", 0, Hh - 2.72, 0, 0.26);
    }

    // the crowd: traders round the posts (calling, paddles up), buyers behind their counter
    const people = [];
    POSTS.forEach(([px, pz], j) => {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4 + j * 0.3;
        people.push({ x: px + Math.sin(a) * 1.75, z: pz + Math.cos(a) * 1.75, ry: a + Math.PI, color: ["#3a6ad8", "#d84a8a", "#4ab878", "#e0a030", "#8a5cc8", "#d86a3a", "#3ab8b0", "#c8b83a"][i + j * 4], kind: "trader" });
      }
    });
    for (let i = 0; i < 4; i++) people.push({ x: BUYERS.x0 + 0.7 + i * 1.2, z: BUYERS.z + 1.35, ry: Math.PI, color: ["#5a4ab8", "#b83a5a", "#3a8ab8", "#7ab83a"][i], kind: "buyer" });
    k.state.crowd = crowd(k, people, (bb) => { // a bidding paddle in every hand
      bb.put("toon", "cyl", "#6a4428", 0, -0.52, 0.05, 0.02, 0.22, 0.02);
      bb.put("toon", "cyl", C.cream, 0, -0.72, 0.05, 0.16, 0.025, 0.16, Math.PI / 2);
    });
    k.state.people = people;
    for (const P of people) if (P.kind === "trader") k.post(P.x, P.z, 0.35, 1.8);
  },

  update(dt, t, k) {
    const s = k.state, T = textures();
    s.t = t;
    s.bellTick?.(dt);
    // the board ticks a few times a second: two prices move, the clock reads the time
    if (t - (s.tickAt ?? -9) > 0.4) {
      s.tickAt = t;
      if (t >= T.closedUntil) for (let j = 0; j < 2; j++) {
        const i = Math.floor(rand(T) * GOODS.length), P = T.prices[i], ch = (rand(T) - 0.47) * 2.4;
        P.p = Math.max(0.01, P.p * (1 + ch / 100));
        P.d = Math.max(-9.9, Math.min(9.9, P.d * 0.6 + ch));
        P.at = t;
      }
      T.hist.push(T.prices[0].p);
      T.hist.shift();
      drawBoard(T, t);
    }
    T.tt.offset.x = (T.tt.offset.x + dt * 0.045) % 1;
    if (s.clock) {
      const now = (Date.now() - TZ) / 60000, m = now % 60, h = ((now / 60) % 12);
      s.clock.hands.rotation.z = -(h / 12) * Math.PI * 2;
      s.clock.minute.rotation.z = -(m / 60) * Math.PI * 2;
    }
    // the crowd: traders bob and wave their paddles; buyers bid when a lot lands, cheer at the bell
    const cr = s.crowd;
    if (cr) {
      const closed = t < T.closedUntil, cheer = Math.max(0, (s.cheerUntil ?? 0) - t);
      for (let i = 0; i < s.people.length; i++) {
        const P = s.people[i], ph = i * 1.7;
        if (P.kind === "trader") {
          const call = closed ? 0 : Math.max(0, Math.sin(t * 1.3 + ph));
          cr.pose(i, Math.abs(Math.sin(t * 3.1 + ph)) * 0.06 * (closed ? 0.2 : 1), Math.sin(t * 0.6 + ph) * 0.5, 0.25 + call * 2.3);
        } else {
          const bid = cheer > 0 ? 1 : Math.max(0, Math.sin(t * 0.9 + ph * 2) - 0.6) * 2.5;
          cr.pose(i, cheer > 0 ? Math.abs(Math.sin(t * 9 + ph)) * 0.18 : 0, Math.sin(t * 0.4 + ph) * 0.25, 0.25 + bid * 2.4);
        }
      }
      cr.flush();
    }
    // lots set on the buyers' counter go off with the buyers after a while
    if (s.sold) for (let i = 0; i < s.sold.length; i++) {
      const L = s.sold[i];
      if (!L.visible || t <= L.userData.until) continue;
      L.position.y += dt * 0.8;
      L.scale.multiplyScalar(Math.max(0, 1 - dt * 3));
      if (L.scale.x < 0.05) (L.visible = false), L.scale.setScalar(1);
    }
    if (s.stackTop && !s.stackTop.visible && t > (s.stackBack ?? 0)) s.stackTop.visible = true;
  },

  parts: {
    "exchange:board": (k) => {
      const T = textures(), g = new THREE.Group();
      // the reading light: a band that runs down the board's rows while you stand and read
      const band = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w * 0.49, BOARD.h * (48 / 384)), T.cursorMat);
      band.rotation.y = Math.PI;
      g.add(band);
      const z = BOARD.z - 0.06 - 21, top = BOARD.y + BOARD.h / 2 - (72 / 384) * BOARD.h;
      band.position.set(0, top, z);
      return {
        obj: g,
        anim(s) {
          if (!s.active) return void (T.cursorMat.opacity = 0);
          const v = s.value ?? 0, row = Math.min(11, Math.floor(v * 12)), col = row % 2, r = (row / 2) | 0;
          band.position.x = (col ? -1 : 1) * BOARD.w * 0.25; // (the board faces you: its left column is on your left, +lx)
          band.position.y = top - (r * 52 / 384) * BOARD.h - (24 / 384) * BOARD.h;
          T.cursorMat.opacity = 0.22 + 0.12 * Math.sin(performance.now() * 0.012);
        },
        done() {
          T.cursorMat.opacity = 0;
          k.sparks(0, BOARD.y - 2, BOARD.z - 0.6, "#c8ff2e", 16);
        },
      };
    },

    "exchange:lot": (k) => {
      const g = new THREE.Group();
      // the stack's top crate: it rises as you heave, then it's in your hands
      const top = k.mesh((b) => crate(b)); // (the free place on the stack's top layer: front, on your left)
      const home = [LOTS[0] - 0.55 + 8, 0.96, LOTS[1] - 0.4 - 12];
      top.position.set(...home);
      g.add(top);
      k.state.stackTop = top;
      let lift = 0, full = false;
      return {
        obj: g,
        carryMesh: () => carry(k),
        anim(s, dt) {
          if (s.active) full = (s.value ?? 0) >= 0.999;
          const v = s.active ? s.value ?? 0 : full ? 1 : 0;
          if (s.hit > 0.95) k.sparks(LOTS[0], 1.6, LOTS[1] - 0.6, "#ffd23a", 4);
          lift += (v - lift) * Math.min(1, dt * 8);
          top.position.y = home[1] + lift * 0.6;
          top.position.z = home[2] - lift * 0.6;
          top.rotation.z = Math.sin(lift * Math.PI) * 0.12;
        },
        done() {
          full = false;
          lift = 0;
          top.visible = false;
          top.position.set(...home);
          top.rotation.z = 0;
          k.state.stackBack = (k.state.t ?? 0) + 2.2;
        },
      };
    },

    "exchange:drop": (k) => {
      const g = new THREE.Group(), slots = [-1.4, 0, 1.4];
      // three places on the counter where a lot lands; a buyer takes each one away a while later
      const sold = (k.state.sold = slots.map((x) => {
        const L = k.mesh((b) => crate(b));
        L.position.set(x, BUYERS.top + 0.04, BUYERS.z - 12);
        L.visible = false;
        L.userData.x = x;
        g.add(L);
        return L;
      }));
      let n = 0;
      return {
        obj: g,
        done() {
          const L = sold[n++ % sold.length];
          L.visible = true;
          L.scale.setScalar(1);
          L.position.set(L.userData.x, BUYERS.top + 0.04, BUYERS.z - 12);
          L.rotation.y = (n * 0.37) % 0.4 - 0.2;
          L.userData.until = (k.state.t ?? 0) + 14;
          k.state.cheerUntil = (k.state.t ?? 0) + 1.6;
          k.sparks(8 + L.userData.x, 1.6, BUYERS.z, "#4dff7a", 10);
        },
      };
    },

    "exchange:bell": (k) => {
      const g = new THREE.Group(), T = textures();
      // the gantry: two posts and a beam; the bell hangs from it on a yoke, a rope down to your hand
      g.add(k.mesh((b) => {
        for (const s of [-1, 1]) {
          b.put("toon", "box", C.woodD, s * 0.95, 1.6, 1.4, 0.2, 3.2, 0.2);
          b.put("toon", "box", C.woodD, s * 0.95, 0.12, 1.4, 0.5, 0.24, 0.6);
          b.put("toon", "box", C.brass, s * 0.95, 3.0, 1.4, 0.26, 0.12, 0.26);
        }
        b.put("toon", "box", C.woodD, 0, 3.15, 1.4, 2.3, 0.22, 0.26);
        b.put("toon", "box", C.woodL, 0, 0.9, 1.85, 1.2, 0.5, 0.06); // its plaque
        b.put("glow", "box", C.amber, 0, 0.9, 1.81, 1, 0.06, 0.01);
      }));
      const swing = new THREE.Group();
      swing.position.set(0, 2.95, 1.4);
      swing.add(k.mesh((b) => {
        b.put("toon", "box", C.woodL, 0, 0, 0, 0.9, 0.16, 0.2); // the yoke
        b.put("toon", "cyl", C.brassD, 0, -0.14, 0, 0.08, 0.16, 0.08); // the crown
        b.put("toon", "half", C.brass, 0, -0.3, 0, 0.27, 0.2, 0.27); // the bell: a shoulder, a flaring waist, a lip
        b.put("toon", "trunk", C.brass, 0, -0.56, 0, 0.39, 0.52, 0.39);
        b.put("toon", "trunk", C.brass, 0, -0.56, 0, 0.39, 0.52, 0.39, 0, Math.PI / 7);
        b.put("toon", "tor", "#f0c860", 0, -0.83, 0, 0.4, 0.4, 0.5, Math.PI / 2);
        b.put("toon", "ring", C.brassD, 0, -0.42, 0, 0.3, 0.3, 0.6, Math.PI / 2);
        b.put("toon", "sph", C.brassD, 0, -0.9, 0, 0.09); // the clapper
        b.put("toon", "box", C.woodL, 0.42, 0, 0, 0.12, 0.12, 0.9); // the lever the rope pulls
      }));
      const rope = k.mesh((b) => {
        b.put("toon", "cyl", C.rope, 0, -0.95, 0, 0.025, 1.9, 0.025);
        b.put("toon", "sph", C.rope, 0, -1.95, 0, 0.07, 0.11, 0.07); // the grip
      });
      rope.position.set(0.42, 2.95, 1.0);
      g.add(swing, rope);
      k.post(-4.95, 5.4, 0.2, 3.2);
      k.post(-3.05, 5.4, 0.2, 3.2);
      let a = 0, w = 0, pull = 0;
      const tick = (dt) => { // a damped swing
        w += (-18 * a - 0.9 * w) * dt;
        a += w * dt;
        swing.rotation.z = a;
        pull = Math.max(0, pull - dt * 2.5);
        rope.position.y = 2.95 - pull * 0.35;
        rope.position.x = 0.42 + Math.sin(a) * 0.3;
      };
      k.state.bellTick = tick;
      return {
        obj: g,
        anim(s, dt) {
          if (s.hit > 0.95) (w += a > 0 ? -3.2 : 3.2), (pull = 1), k.sparks(-4, 2.2, 5.4, "#ffd23a", 10);
        },
        done() {
          w += 4;
          T.closedUntil = (k.state.t ?? 0) + 25;
          k.state.tickAt = -9;
          k.state.cheerUntil = (k.state.t ?? 0) + 2.5;
          k.sparks(0, BOARD.y - 1, BOARD.z - 1, "#ffb340", 24);
        },
      };
    },
  },

  plays: {
    "exchange:board": { type: "breathe", secs: 3, words: "Stand and read every price" },
    "exchange:lot": { type: "pump", n: 2, carry: "lot", words: "Heave the lot off the stack" },
    "exchange:drop": { type: "tap", needs: "lot", needsWords: "Your hands are empty: heave a lot off the stack first", words: "Set the lot on the counter" },
    "exchange:bell": { type: "pump", n: 3, words: "Pull the rope: ring us closed" },
  },
};

let CARRY = null;
function carry(k) {
  if (!CARRY) (CARRY = k.mesh((b) => crate(b, -0.4))), CARRY.scale.setScalar(0.62);
  return CARRY;
}
/** A lot: a slatted crate with rope round it and a stencilled mark (y0: where its bottom sits). */
function crate(b, y0 = 0) {
  const y = y0 + 0.4;
  b.put("toon", "box", C.crate, 0, y, 0, 0.78, 0.78, 0.66);
  for (const s of [-1, 1]) {
    b.put("toon", "box", C.crateD, 0, y + s * 0.3, -0.335, 0.8, 0.1, 0.02);
    b.put("toon", "box", C.crateD, s * 0.33, y, -0.335, 0.1, 0.78, 0.02);
    b.put("toon", "box", C.crateD, 0, y + s * 0.3, 0.335, 0.8, 0.1, 0.02);
  }
  b.put("toon", "box", C.rope, 0, y, 0, 0.8, 0.04, 0.68);
  b.put("toon", "box", C.rope, 0, y, 0, 0.04, 0.8, 0.68);
  b.put("toon", "box", "#2a1a10", 0.16, y + 0.12, -0.338, 0.2, 0.2, 0.005);
}
const FIG = { m: new THREE.Matrix4(), v: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), w: new THREE.Color(1, 1, 1) };
/** One still person (a real Sendling, ../../folk.js) merged into the room's batch at its spot. */
function figure(b, color, y = 0) {
  const soup = folkSoup(folkColors(color, 0), { detail: "near" });
  if (soup) b.raw("toon", soup, FIG.m.compose(FIG.v.set(0, y, 0), FIG.q.identity(), FIG.s.setScalar(FOLK_S)).premultiply(b.base), FIG.w);
}
