// Send Royale Arenas' ten maps as what they are (arenas/*.js lays each out in boxes and posts: the walls you hit and the
// floors you stand on; trim.js trims whatever is a wall, a stair or a car): streets of houses with their windows and
// doors, stalls with goods on them, a train, a plane, a crane. Each skips the parts of its layout it draws itself and
// keeps to their size, so what stops you is what you see. The frame is the layout's: (0, 0) its middle, its ground at y 0.
//
//   const def = dressed(map.def)                  the layout, copied (what's added past its walls stops nobody)
//   yield* ARENA_DRESS[id](D, { night, low, tier })   a part at a time (engine/breath.js); D: the kit (poi-dress.js dresser(def)); D.plants: what grows there (arena-beyond.js)
import * as THREE from "three";
import { MATS } from "./arenas/kit.js";
import { VERDIGRIS, WALL, aged, archPts, awning, balcony, chimney, cornice, door, farWindows, flowers, front, isEdge, laidOn, lantern, leaves, pick, rail, riad, ring, roofOver, row, sash, strung, terrace, town } from "./arena-fronts.js";
import { CLOTHS, GOLD, GREEN, GREENS, INK, IRON, JUNGLE, PI, TAU, at2, benches, bin, coping, creeper, drums, dressed, hedge, is, masonry, near, openEdge, orders, palace, pot, recoat, siding, stall, streetLamps, tableSet, trees } from "./arena-parts.js";
import { boards, cxz, fence, h1, lamp, rocks, surf, take, words } from "./poi-dress.js";
import { WORKS } from "./arena-works.js";
export { dressed };

/* ---------- the ten maps ---------- */
export const ARENA_DRESS = {
  *market(D, { night }) {
    openEdge(D), trees(D), streetLamps(D), benches(D), orders(D, (m, x, z, r) => m === "marble", "#efe7d8");
    const lit = 0;
    recoat(D, (b, m) => m === "terracotta" && b[5] - b[4] > 1, "ochre"), coping(D, (b, m) => m === "sandstone" && b[4] === 0 && b[5] > 0.8 && b[5] < 4 && Math.min(b[2] - b[0], b[3] - b[1]) < 1.3);
    yield;
    // the town goes on past the walls: rows of flat-roofed houses, a dome and a minaret over them
    const look = (F, s) => riad(F, s, { lit }), mats = ["sandstone", "ochre", "plaster", "ochre", "sandstone"];
    for (const [s, seed] of [["N", 3], ["S", 9], ["W", 14], ["E", 22]]) yield* row(D, s, { w: [7, 12], h: [9.2, 13.5], mats, look, seed, deep: 9 });
    for (const [x, z, r, y] of [[-22, -56, 6, 12], [34, 58, 5, 12.5], [78, -14, 5.4, 12]]) D.turn("stone", "#e9dcc0", [x, 0, z], [[r * 1.08, 0], [r * 1.08, y], [r * 1.12, y + 0.2], [r * 1.12, y + 0.6], [r, y + 0.7]], { seg: 40 }), D.turn("gloss", "#2a8f94", [x, y + 0.7, z], Array.from({ length: 14 }, (_, i) => { const t = (i / 13) * (PI / 2); return [Math.cos(t) * r * (1 + 0.06 * Math.sin(t * 2)), Math.sin(t) * r * 1.12]; }), { seg: 40 }), D.turn("gold", GOLD, [x, y + 0.6 + r * 1.12, z], [[0.3, 0], [0.4, 0.3], [0.12, 0.7], [0.26, 1.2], [0.06, 1.6], [0, 2.6]], { seg: 12 });
    for (const [x, z, h] of [[26, -52, 31], [-70, 22, 27]]) {
      D.turn("stone", "#e4cfa6", [x, 0, z], [[2.3, 0], [2.2, h * 0.62], [2.9, h * 0.64], [2.95, h * 0.67], [1.7, h * 0.675], [1.62, h * 0.86], [2.1, h * 0.88], [2.1, h * 0.9], [1.3, h * 0.905]], { seg: 8 }), D.turn("gloss", "#2a8f94", [x, h * 0.9, z], [[1.45, 0], [1.4, 0.8], [0.9, 2.2], [0.2, 3.4], [0, 3.6]], { seg: 24 }), D.turn("gold", GOLD, [x, h * 0.9 + 3.4, z], [[0.14, 0], [0.2, 0.3], [0.05, 0.6], [0, 1.5]], { seg: 10 });
      for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * TAU; D.box("wood", "#3a2414", [x + Math.cos(a) * 1.62, h * 0.77, z + Math.sin(a) * 1.62], [0.6, 2.2, 0.1], { rot: [0, -a + PI / 2, 0] }); }
    }
    yield;
    // the blocks inside them: their fronts on the lanes
    const B = D.def.boxes.filter((b) => b[4] === 0 && b[5] >= 5 && b[5] <= 9 && Math.abs(b[0]) <= 60 && Math.abs(b[2]) <= 60 && b[2] - b[0] > 4.5 && !isEdge(D.def)(b) && b[6] !== MATS.indexOf("crystal"));
    for (const [i, b] of B.entries()) { yield; const north = b[1] <= -41.9, south = b[3] >= 41.9; if (north) riad(front(D, b, "z1"), i * 7 + 2, { skip: b[0] > -20 && b[2] < 20 && b[2] - b[0] > 20 ? [[10.5, 17.5]] : [] }); else if (south) riad(front(D, b, "z0"), i * 7 + 5, { ground: !(b[0] === -12 && b[2] === 12) }); else riad(front(D, b, "z0"), i * 5 + 1), riad(front(D, b, "z1"), i * 5 + 3), riad(front(D, b, b[0] < (b[0] > 0 ? 38 : -40) ? "x0" : "x1"), i * 5 + 4); }
    yield;
    // the caravanserai's gate: a great pointed arch in a tiled frame
    const g = front(D, [-14, -42, 14, -34, 0, 9], "z1");
    g.box("stone", "#e6d3a8", 14, 3.6, 0.12, [6.6, 7.2, 0.3]), ring(g, "gloss", "#2a8f94", 14, 0, 0.3, 3.8, 5.6, { t: 0.32, d: 0.16, pointed: 0.8 }), g.cut("wood", "#6b4224", 14, 0, 0.2, archPts(3.8, 5.6, 0.8), 0.16), g.box("wood", "#4e2f18", 14, 2.6, 0.32, [0.09, 5.2, 0.06]);
    if (!D.phone) for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) if (i !== 3.5) g.ball("gold", "#c79a4a", 14 - 1.55 + i * 0.443, 0.4 + j * 0.42, 0.3, 0.045, { seg: 6 });
    for (let i = 0; i < 26; i++) g.box("gloss", ["#2a8f94", "#1f5f8a", "#e2c46a"][i % 3], 14 - 3 + (i % 13) * 0.5, i < 13 ? 6.85 : 6.4, 0.29, [0.36, 0.36, 0.05], { rot: undefined });
    g.sign(14, 6.05, 0.34, [3.4, 0.62], words("SENDY CARAVANSERAI", { fg: "#f3e6c2", font: "800", size: 0.62 }));
    yield;
    // the house's own upper wall: beams, a rug, a second awning
    D.def.marks.props.filter((p) => p.k === "awning").forEach((p, i) => {
      const under = D.def.boxes.find((b) => MATS[b[6]] === "darkwood" && Math.abs((b[0] + b[2]) / 2 - p.x) < 0.02 && Math.abs((b[1] + b[3]) / 2 - p.z) < 0.02);
      if (under) { D.skip({ box: (b) => b === under }), stall(D, under, i, CLOTHS[i % CLOTHS.length]); return; }
      const faces = p.z < 0 ? (p.z > -12 ? "z1" : "z1") : "z0", F = front(D, [p.x - p.w / 2, p.z - p.d / 2, p.x + p.w / 2, p.z + p.d / 2 - (faces === "z1" ? p.d : 0), 0, 4], faces);
      const wall = faces === "z1" ? p.z - 0.7 + (p.z > -12 ? 0.05 : 0.3) : p.z - 0.6, G = front(D, faces === "z1" ? [p.x - p.w / 2, wall - 1, p.x + p.w / 2, wall, 0, 4] : [p.x - p.w / 2, wall, p.x + p.w / 2, wall + 1, 0, 4], faces);
      awning(G, G.L / 2, p.y + 0.35, p.w, 1.5, CLOTHS[(i + 2) % CLOTHS.length]), void F;
    });
    yield;
    // the well: a ring of stone in the size of its box, a beam, a rope and a pail
    for (const b of take(D, (b, n) => n === "stone" && is(b, 2.4, 2.4, 1))) {
      const [x, z] = cxz(b);
      for (let r = 0; r < 4; r++) for (let k = 0; k < 14; k++) { const a = ((k + (r % 2) / 2) / 14) * TAU, q = 0.95 + 0.1 * h1(k, r); D.box("stone", new THREE.Color("#cdb48a").multiplyScalar(0.8 + 0.3 * h1(k, r + 4)), [x + Math.cos(a) * 1.02, 0.125 + r * 0.25, z + Math.sin(a) * 1.02], [0.36, 0.24, 0.48 * q], { rot: [0, -a, 0], r: 0.05 }); }
      D.turn("rock", "#1a2f33", [x, 0.5, z], [[0, 0], [0.86, 0]], { seg: 20 });
      for (const s of [-1, 1]) D.box("wood", "#6b4527", [x + s * 1.05, 1.3, z], [0.16, 2.6, 0.16]), D.box("wood", "#6b4527", [x + s * 0.8, 2.2, z], [0.1, 0.75, 0.1], { rot: [0, 0, s * 0.75] });
      D.tube("wood", "#7d5433", [[x - 1.2, 2.5, z], [x + 1.2, 2.5, z]], 0.09), D.tube("cloth", "#b79a66", [[x, 2.42, z], [x, 1.32, z]], 0.016), D.turn("wood", "#8a6038", [x, 1.02, z], [[0, 0], [0.13, 0], [0.17, 0.3], [0.15, 0.3], [0.12, 0.04]], { seg: 14 }), D.tube("metal", "#6a6f73", [[x - 0.16, 1.3, z], [x, 1.46, z], [x + 0.16, 1.3, z]], 0.01);
    }
    yield;
    // the passage through the archway blocks: a pointed arch at each end, a lamp hung in it
    for (const s of [-1, 1]) for (const side of ["z0", "z1"]) { const F = front(D, [s * 39 - 2, 12, s * 39 + 2, 26, 0, 6], side); ring(F, "stone", "#e2cda2", 2, 0, 0.02, 3.4, 3.38, { t: 0.3, d: 0.16, pointed: 0.3 }), F.box("stone", "#e2cda2", 2, 3.75, 0.05, [4.6, 0.14, 0.18]); }
    yield;
    // the kiosk in the arcade: paneled marble, a counter, gilt edges
    const k = at2(D, -2, -2, 2, 2)[0];
    D.box("stone", "#efe9de", [0, 1.5, 0], [3.8, 3, 3.8], { r: 0.05 }), void k;
    for (const side of ["z1", "z0", "x1", "x0"]) { const F = front(D, [-2, -2, 2, 2, 0, 3], side); F.box("stone", "#dcd3c2", 2, 0.5, -0.02, [4, 1, 0.12]), F.box("gold", GOLD, 2, 1.04, 0.03, [4.06, 0.06, 0.14]), F.box("wood", "#5a3a22", 2, 1.7, -0.06, [2.6, 1.15, 0.05]), F.box("gold", GOLD, 2, 2.72, 0.02, [4.04, 0.08, 0.12]), F.box("stone", "#efe9de", 2, 2.92, 0.06, [4.2, 0.16, 0.3]); for (const a of [0.2, 3.8]) F.box("stone", "#efe9de", a, 1.5, 0.02, [0.36, 3, 0.16]); F.sign(2, 2.42, 0.02, [2.4, 0.36], words("SEND TEA", { fg: "#f0d99a", font: "800", size: 0.8 })); if (!D.phone) for (let i = 0; i < 6; i++) F.turn("gold", i % 2 ? "#d8a24a" : "#c98a45", 0.95 + i * 0.42, 1.14, 0.02, [[0, 0], [0.06, 0], [0.09, 0.09], [0.05, 0.17], [0.02, 0.22], [0, 0.26]], { seg: 10 }); }
    yield;
    // the crystal ceiling's iron frame
    D.skip({ box: (b, n) => n === "crystal" });
    for (const s of [-1, 1]) D.box("painted", "#2b3a35", [0, 5.68, s * 7.2], [20.8, 0.24, 0.4]), D.box("painted", "#2b3a35", [s * 10.2, 5.68, 0], [0.4, 0.24, 14.8]), D.box("gold", GOLD, [0, 5.82, s * 7.35], [20.9, 0.06, 0.16]);
    for (const x of [-6, -2, 2, 6]) D.box("painted", "#2b3a35", [x, 5.68, 0], [0.16, 0.18, 14.4]);
    yield;
    // the bazaar's boards on their posts, cloths hung under them
    boards(D, at2(D, -12, 29, 12, 32));
    for (let i = 0; i < 6; i++) surf(D, "cloth", CLOTHS[i % 5][0], (u, v) => [-9.7 + i * 3.87 + (u - 0.5) * 1.5, 3.1 - v * (0.5 + 0.12 * Math.sin(u * PI)), 29.36 + 0.03 * Math.sin(u * 9)], 8, 3);
    yield;
    // cloth and lights strung over the street
    for (const [a, b, i] of [[[-44, 6, -12], [-41, 5.4, 12], 0], [[-30, 6, -12], [-34, 5.4, 12], 1], [[44, 6, -12], [41, 5.4, 12], 2], [[30, 6, -12], [34, 5.4, 12], 3], [[-14, 6.4, -34], [-28, 6.2, -24], 4], [[14, 6.4, -34], [28, 6.2, -24], 5]]) strung(D, a, b, { kind: i % 2 ? "bulbs" : "flags", n: 14, sag: 0.8, colors: i % 2 ? ["#ffd89a"] : ["#c8553d", "#dba02f", "#2f6f8f", "#5f8a35", "#f1e6cc"] });
    yield;
    // pots by the doors, sacks and a carpet or two on the ground
    for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, x = s * (16 + 42 * h1(i, 3)), z = i % 4 < 2 ? -30.4 : 31.4; if (Math.abs(Math.abs(x) - 48) > 4 && Math.abs(Math.abs(x) - 26) > 3) pot(D, x, 0, z, 0.5 + 0.35 * h1(i, 5), pick(["#b4603a", "#c98a5a", "#1f7f86", "#a8492c"], i), i); }
    D.plants.tufts = [["#8a7a40", "#cdbb78"], 260, 0.5, (x, z) => Math.abs(z) > 11.6 || Math.abs(x) > 47];
    palace(D);
  },

  *quarter(D, { night }) {
    openEdge(D), trees(D), streetLamps(D), benches(D), orders(D, (m, x, z, r) => m === "marble" || (r === 0.45 && Math.abs(x) < 8 && z < -20), "#ddd3c0");
    const TILE = (b, s) => { roofOver(D, b.slice(0, 4), b[5], 2.6 + 1.6 * h1(s, 1), { hip: h1(s, 2) < 0.25 ? 0.9 : 0, along: null, gable: "plaster", ov: 0.42, mat: aged(s) }), chimney(D, b[0] + (b[2] - b[0]) * (0.25 + 0.5 * h1(s, 3)), b[1] + (b[3] - b[1]) * 0.35, b[5] + 1.6, 2.6); }, mats = ["plaster", "ochre", "brick", "white", "sandstone", "plaster"];
    yield;
    // the houses on the lanes: the long blocks cut into houses, each its own front and roof
    for (const b of D.def.boxes.filter((b) => b[4] === 0 && b[5] >= 9 && (b[1] === -40 || b[3] === 40) && Math.abs(b[0] + b[2]) > 20 && !isEdge(D.def)(b))) yield* terrace(D, b, b[1] < 0 ? ["z1", "x0", "x1"] : ["z0", "x0", "x1"], { mats, look: (F, s) => town(F, s, { lit: 0.04 }), roof: (q, s) => TILE(q, s), seed: Math.round(Math.abs(b[0]) + (b[0] > 0 ? 7 : 0) + b[5]) });
    for (const s of ["W", "E"]) yield* row(D, s, { w: [7, 10], h: [10.2, 12.6], mats, look: (F, q) => town(F, q, { lit: 0.04 }), roof: (b, q) => roofOver(D, b.slice(0, 4), b[5], 3.4, { along: "z", ov: 0.4, mat: aged(q) }), seed: s === "W" ? 5 : 12 });
    for (const [s, off, seed] of [["N", 12, 31], ["S", 12, 37], ["W", 20, 41], ["E", 20, 47], ["N", 30, 53], ["S", 30, 59]]) yield* row(D, s, { w: [9, 14], h: [11, off > 25 ? 19 : 15], mats, off, deep: 10, look: (F, q) => farWindows(F, q, { from: 2 }), roof: (b, q) => TILE(b, q), seed });
    yield;
    // the church: a gable with its rose window, buttresses, a steeple behind
    const C = front(D, [-14, -40, 14, -18, 0, 9], "z1", WALL), W = "#cfc5b2", GLASS = ["#b3262f", "#1f5f8a", "#d9a12e", "#2f7d5b", "#6b3f7f"];
    roofOver(D, [-14.15, -40.15, 14.15, -17.85], 9.2, 8.6, { along: "z", mat: "terracotta@#626c76", gable: "stone", ov: 0.35, trim: W, ridge: "#8a4a30" });
    ring(C, "stone", W, 14, 0, 0.02, 4, 4.2, { t: 0.5, d: 0.34, pointed: 0.35, legs: true }), ring(C, "stone", "#b9ae9a", 14, 0, 0.3, 4.9, 4.75, { t: 0.26, d: 0.16, pointed: 0.35 });
    C.turn("stone", W, 14, 0, 0, [[0, 0]], { seg: 3 });
    for (const [r, t] of [[2.55, 0.26], [2.0, 0.1], [0.62, 0.12]]) C.geo("stone", W, 14, 11.4, 0.14, new THREE.TorusGeometry(r, t, 8, 40));
    C.geo("pane", "#20303a", 14, 11.4, 0.06, new THREE.CircleGeometry(2.5, 40));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, c = Math.cos(a), n = Math.sin(a); C.tube("stone", W, [[14 + c * 0.62, 11.4 + n * 0.62, 0.14], [14 + c * 2.4, 11.4 + n * 2.4, 0.14]], 0.06), C.geo("gloss", GLASS[i % 5], 14 + Math.cos(a + 0.26) * 1.45, 11.4 + Math.sin(a + 0.26) * 1.45, 0.08, new THREE.CircleGeometry(0.42, 16)); }
    for (const a of [0.4, 8.6, 19.4, 27.6]) for (const [h, d] of [[9, 0.5], [6, 0.95], [3, 1.3]]) C.box("stone", "#b9ae9a", a, h / 2, d / 2, [0.8, h, d]), C.tilt("stone", W, a, h + 0.12, d - 0.22, [0.9, 0.12, 0.6], 0.6);
    C.box("stone", W, 14, 9.15, 0.12, [28.4, 0.34, 0.36]);
    for (const side of ["x0", "x1"]) { const F = front(D, [-14, -40, 14, -18, 0, 9], side, WALL); for (let i = 0; i < 6; i++) { const a = 2 + i * 3.6; if (Math.abs((side === "x1" ? 22 - a : a) - 15.2) < 2.4) continue; F.cut("pane", "#2b3a4a", a, 2.6, 0.03, archPts(1.2, 4.8, 0.5), 0.02), ring(F, "stone", W, a, 2.6, 0.04, 1.2, 4.8, { t: 0.2, d: 0.16, pointed: 0.5 }), F.box("stone", W, a, 4.6, 0.07, [0.08, 4, 0.06]); } for (let i = 0; i < 7; i++) if (Math.abs(i * 3.6 + 0.3 - 15.2) > 2) F.box("stone", "#b9ae9a", i * 3.6 + 0.3, 3.4, 0.35, [0.7, 6.8, 0.7]), F.tilt("stone", W, i * 3.6 + 0.3, 6.95, 0.3, [0.8, 0.12, 0.9], 0.7); }
    { const z = -45, S = [-3.6, -49, 3.6, -41.6, 0, 24]; D.def.boxes.push([...S, MATS.indexOf("stone")]); for (const s of ["z1", "x0", "x1"]) { const F = front(D, S, s); for (const y of [12, 18.6]) for (const a of [F.L / 2 - 1.2, F.L / 2 + 1.2]) F.cut("matte", "#1c2226", a, y, 0.03, archPts(1.3, 4, 0.5), 0.02), ring(F, "stone", W, a, y, 0.05, 1.3, 4, { t: 0.2, d: 0.16, pointed: 0.5 }); for (const y of [11, 17.6, 24]) F.box("stone", W, F.L / 2, y, 0.12, [F.L + 0.4, 0.34, 0.4]); } D.put(`mat:${VERDIGRIS}`, "#ffffff", new THREE.ConeGeometry(4.9, 15, 8).rotateY(PI / 8), [0, 31.7, z - 0.3]), D.turn("gold", GOLD, [0, 39, z - 0.3], [[0.2, 0], [0.34, 0.3], [0.1, 0.8], [0.06, 1.8], [0, 1.9]], { seg: 10 }); for (const [x, q] of [[-3.3, -41.9], [3.3, -41.9], [-3.3, -48.7], [3.3, -48.7]]) D.put("stone", W, new THREE.ConeGeometry(0.6, 3.2, 6), [x, 25.7, q]); }
    yield;
    // inside: ribs between the columns, colored windows, the altar dressed, pews
    for (const x of [-7, 0, 7]) for (const z of [-32, -25]) for (const [dx, dz] of [[-3.4, 0], [3.4, 0], [0, -3.4], [0, 3.4]]) D.tube("stone", "#ddd3c0", [0, 0.25, 0.5, 0.75, 1].map((t) => [x + dx * t, 7.2 + 1.72 * Math.sin((t * PI) / 2), z + dz * t]), 0.1, { sides: 6 });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const F = front(D, s > 0 ? [13.7, -38, 14, -20, 0, 9] : [-14, -38, -13.7, -20, 0, 9], s > 0 ? "x0" : "x1"), a = 2 + i * 3.5; if (Math.abs(a - 13) < 2.4 || Math.abs(a - 5) < 2.4) continue; F.cut("glow", pick(["#7a2430", "#24507a", "#8a6420"], i), a, 2.8, 0.02, archPts(1, 4.2, 0.5), 0.02), F.box("stone", W, a, 4.6, 0.05, [0.08, 3.6, 0.05]); for (let q = 0; q < 4; q++) F.box("stone", W, a, 3.4 + q * 0.9, 0.05, [1, 0.06, 0.05]); }
    D.box("cloth", "#efe6d0", [0, 1.12, -37.5], [6.2, 0.05, 1.3]), D.box("cloth", GREEN, [0, 0.8, -36.48], [1.6, 0.7, 0.03]);
    for (const x of [-2.2, -1.5, 1.5, 2.2]) D.turn("gold", GOLD, [x, 1.14, -37.6], [[0.12, 0], [0.03, 0.06], [0.03, 0.3], [0.07, 0.34]], { seg: 10 }), D.turn("matte", "#f3ead2", [x, 1.48, -37.6], [[0.035, 0], [0.035, 0.24], [0, 0.24]], { seg: 8 }), D.ball("glow", "#ffc56b", [x, 1.78, -37.6], [0.025, 0.06, 0.025], { seg: 6 });
    for (const b of take(D, (b, n) => n === "darkwood" && is(b, 3, 3, 0.5))) { const [x, z] = cxz(b); for (const q of [-1, 0, 1]) { D.box("wood", "#7d5230", [x, 0.44, z + q], [3, 0.06, 0.46], { r: 0.015 }), D.box("wood", "#6d4526", [x, 0.66, z + q + 0.24], [3, 0.42, 0.05], { r: 0.015 }); for (const e of [-1.46, 1.46]) D.box("wood", "#5c3a20", [x + e, 0.42, z + q + 0.04], [0.07, 0.84, 0.56], { r: 0.02 }); } }
    yield;
    // the fountain: a basin, water, a bowl over it on its column
    for (const b of at2(D, -3, -3, 3, 3)) void b;
    for (const s of [-1, 1]) D.box("stone", "#cfc6b4", [s * 2.8, 0.35, 0], [0.4, 0.7, 6], { r: 0.04 }), D.box("stone", "#cfc6b4", [0, 0.35, s * 2.8], [5.4, 0.7, 0.4], { r: 0.04 }), D.box("stone", "#ddd5c4", [s * 2.76, 0.68, 0], [0.62, 0.12, 6.1], { r: 0.05 }), D.box("stone", "#ddd5c4", [0, 0.68, s * 2.76], [5, 0.12, 0.62], { r: 0.05 });
    D.put("pane", "#3f7f8c", new THREE.PlaneGeometry(5.3, 5.3).rotateX(-PI / 2), [0, 0.56, 0]), D.turn("stone", "#ddd5c4", [0, 1.35, 0], [[0.3, 0], [0.7, 0.12], [1.45, 0.36], [1.5, 0.46], [1.36, 0.44], [0.6, 0.24], [0, 0.22]], { seg: 32 }), D.turn("pane", "#4f8f9c", [0, 1.7, 0], [[0, 0], [1.38, 0]], { seg: 32 }), D.turn("stone", "#ddd5c4", [0, 2.55, 0], [[0.45, 0], [0.62, 0.1], [0.7, 0.2], [0.5, 0.18], [0, 0.14]], { seg: 24 }), D.ball("gold", GOLD, [0, 2.95, 0], 0.26, { seg: 16 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, c = Math.cos(a), n = Math.sin(a); D.tube("glass", "#e6f6fa", [[c * 1.42, 1.78, n * 1.42], [c * 1.62, 1.6, n * 1.62], [c * 1.78, 1.1, n * 1.78], [c * 1.84, 0.56, n * 1.84]], 0.035, { sides: 5 }); }
    yield;
    // the café: a hipped roof, a sign, boxes of flowers, tables out under the awning
    for (const s of [-1, 1]) {
      const X = (a, b) => (s > 0 ? [26, 40] : [-40, -26]), [cx0, cx1] = X();
      roofOver(D, [cx0, -21, cx1, -11], 6.55, 2.5, { hip: 1, ov: 0.6, mat: aged(s + 3) }), chimney(D, cx0 + 3, -17, 7.6, 2);
      for (const side of ["z0", "z1", "x0", "x1"]) { const F = front(D, [cx0, -21, cx1, -11, 0, 6.5], side, WALL); F.box("stone", "#d9ceb8", F.L / 2, 3.3, 0.05, [F.L + 0.1, 0.16, 0.14]), F.box("stone", "#a79e8e", F.L / 2, 0.22, 0.02, [F.L, 0.44, 0.06]), F.box("stone", "#d9ceb8", F.L / 2, 6.4, 0.1, [F.L + 0.2, 0.2, 0.24]); }
      const F = front(D, [cx0, -21, cx1, -11, 0, 6.5], "z0", WALL), m = s > 0 ? (a) => a : (a) => 14 - a;
      F.sign(7, 3.62, 0.09, [5.4, 0.62], words("SENDY CAFÉ", { bg: "#7a2f2f", fg: "#f7ecd2", edge: "#f7ecd2", font: "800", size: 0.62 })), awning(F, 7, 3.1, 6, 1.6, ["#7a2f2f", "#f4ead2"]), lantern(F, 1.2, 2.5), lantern(F, 12.8, 2.5), void m;
      for (const a of [3.2, 9.2]) flowers(F, s > 0 ? 14 - a : a, 4.1, 0.16, 2.6, ["#d8394a", "#f3f0ea", "#e9b52f"], a);
      for (const [x, z] of [[s * 37.6, -23.1], [s * 30.2, -23.2]]) tableSet(D, x, z, 0, { turn: x, chairs: 2 });
      for (const b of [...at2(D, s > 0 ? 36.5 : -38, -14, s > 0 ? 38 : -36.5, -12.5), ...at2(D, s > 0 ? 28.5 : -30, -18, s > 0 ? 30 : -28.5, -16.5)]) tableSet(D, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, 0, { r: 0.75, top: "#8a5a34", chairs: 4, turn: 0.6 });
      // the gatehouse, the corner shop, the brick house in the court
      const g = s > 0 ? [40, -8, 46, -3, 0, 4] : [-46, -8, -40, -3, 0, 4]; roofOver(D, g.slice(0, 4), 4, 2.4, { ov: 0.4, gable: "stone", mat: aged(s + 6) }); for (const side of ["z0", "z1", "x0", "x1"]) town(front(D, g, side), 60 + side.charCodeAt(0) + s, { shops: false, top: false });
      const h = s > 0 ? [26, 3, 34, 8, 0, 3.6] : [-34, 3, -26, 8, 0, 3.6]; for (const side of ["z1", "x0", "x1"]) town(front(D, h, side), s > 0 ? 4 : 9, { top: true });
      { const F = front(D, h, "z0"); for (const a of [1.6, 4, 6.4]) F.geo("glow", "#e2a963", a, 1.5, 0.03, new THREE.PlaneGeometry(1.9, 1.9)), F.box("wood", "#2c4a68", a - 1.1, 1.5, 0.06, [0.14, 3, 0.12]), F.box("wood", "#2c4a68", a, 0.36, 0.08, [2.3, 0.64, 0.12]), F.box("wood", "#2c4a68", a, 1.95, 0.05, [2, 0.05, 0.05]); F.box("wood", "#2c4a68", 7.5, 1.5, 0.06, [0.14, 3, 0.12]), F.box("wood", "#2c4a68", 4, 2.85, 0.1, [8, 0.55, 0.16]), F.sign(4, 2.85, 0.2, [4.6, 0.44], words("SEND & SONS", { fg: "#f3e6c2", font: "800", size: 0.8 })); for (let i = 0; i < 9; i++) F.ball("matte", pick(["#c98a45", "#d9a75c", "#b8743a"], i), 0.9 + i * 0.78, 0.76, 0.1, [0.16, 0.09, 0.08], { seg: 8 }); cornice(F, 3.6, "#d9ceb8"); }
      const q = s > 0 ? [31, 16, 36, 25] : [-36, 16, -31, 25]; roofOver(D, q, 3.45, 2.2, { gable: "brick", along: "z", mat: aged(s + 9) }), chimney(D, q[0] + 1, 23.5, 4, 1.7);
      for (const b of take(D, (b, n) => n === "moss" && b[0] * s > 0)) hedge(D, b, { curb: "#b9ae9a", blooms: ["#d8394a", "#f3f0ea", "#e9b52f", "#8a5fc0"], seed: Math.round(Math.abs(b[0])) });
      for (const b of D.def.boxes.filter((b) => MATS[b[6]] === "stone" && Math.abs(b[5] - 0.9) < 0.01)) if (b[0] * s > 0 && s > 0 !== b[0] < 0) flowers(front(D, b, "z1"), (b[2] - b[0]) / 2, 0.86, -0.2, b[2] - b[0] - 0.4, ["#d8394a", "#f3f0ea", "#8a5fc0"], 3);
    }
    coping(D, (b, m) => m === "brick" && b[4] === 0 && Math.abs(b[5] - 3) < 0.01 && Math.min(b[2] - b[0], b[3] - b[1]) < 0.7, "#b9ae9a"), coping(D, (b, m) => m === "stone" && Math.abs(b[5] - 0.9) < 0.01, "#c9bfae");
    for (const [x, z, n, w] of [[-47.2, -9.5, 1, 4], [47.2, -9.5, -1, 4], [-47.2, 9.5, 1, 4], [47.2, 9.5, -1, 4]]) creeper(D, (a, y) => [x + n * 0.06, y, z + a], [n, 0, 0], w, 3, { seed: x + z, colors: ["#4f7f35", "#5c8a3e", "#7a8f3a", "#8a4a2f"] });
    yield;
    // the market hall: arches between its pillars, a tiled roof
    roofOver(D, [1.5, 13.5, 14, 22.5], 4.6, 2.8, { hip: 1, ov: 0.5, mat: "terracotta@#91513a" });
    for (const z of [14, 22]) for (const x of [2, 7]) D.tube("wood", "#6b4527", [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map((t) => [x + 0.35 + t * 4.3, 3.2 + 0.85 * Math.sin(t * PI), z]), 0.12, { sides: 6 });
    for (const x of [2, 12]) D.tube("wood", "#6b4527", [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map((t) => [x, 3.2 + 0.85 * Math.sin(t * PI), 14.35 + t * 7.3]), 0.12, { sides: 6 });
    for (const x of [4.5, 9.5]) D.tube("painted", IRON, [[x, 4.2, 18], [x, 3.4, 18]], 0.014), lamp(D, x, 3.3, 18);
    yield;
    // the clock tower: four faces, a copper spire
    { const T = [-12, 15, -6, 18.5, 4.5, 9.5]; for (const s of ["z0", "z1", "x0", "x1"]) { const F = front(D, T, s, WALL), a = F.L / 2; F.box("stone", "#d9ceb8", a, 5.05, 0.1, [F.L + 0.4, 0.26, 0.3]), F.box("stone", "#d9ceb8", a, 2.6, 0.03, [F.L, 0.12, 0.1]), F.turn("stone", "#d9ceb8", a, 0, 0, [[0, 0]], { seg: 3 }), F.geo("painted", IRON, a, 3.75, 0.05, new THREE.CylinderGeometry(1.02, 1.02, 0.1, 40).rotateX(PI / 2)), F.geo("glow", "#e9dfc4", a, 3.75, 0.11, new THREE.CircleGeometry(0.92, 40)); for (let i = 0; i < 12; i++) { const q = (i / 12) * TAU; F.geo("painted", INK, a + Math.cos(q) * 0.76, 3.75 + Math.sin(q) * 0.76, 0.125, new THREE.BoxGeometry(i % 3 ? 0.13 : 0.2, i % 3 ? 0.03 : 0.06, 0.01).rotateZ(q)); } F.geo("painted", INK, a + 0.17, 3.93, 0.135, new THREE.BoxGeometry(0.5, 0.06, 0.012).rotateZ(0.8)), F.geo("painted", INK, a - 0.12, 4.0, 0.14, new THREE.BoxGeometry(0.7, 0.045, 0.012).rotateZ(2.05)), F.ball("gold", GOLD, a, 3.75, 0.13, 0.05, { seg: 8 }); }
      const g = new THREE.ConeGeometry(1, 1, 4, 1).rotateY(PI / 4).scale(3.5 * Math.SQRT2, 6.5, 2.2 * Math.SQRT2); D.laid(VERDIGRIS, g, [-9, 13, 16.75]), D.turn("gold", GOLD, [-9, 16, 16.75], [[0.14, 0], [0.24, 0.2], [0.06, 0.5], [0.05, 1.2], [0, 1.25]], { seg: 10 }), D.cut("gold", GOLD, [-9, 17.4, 16.75], [[-0.5, 0], [0.1, 0.14], [0.55, 0], [0.1, -0.14]], 0.03);
      for (const s of ["z0", "x0", "x1", "z1"]) { const F = front(D, [-13, 14, -5, 22, 0, 4.5], s, WALL); F.box("stone", "#d9ceb8", F.L / 2, 4.42, 0.08, [F.L + 0.24, 0.18, 0.24]), F.box("stone", "#a79e8e", F.L / 2, 0.24, 0.03, [F.L, 0.48, 0.08]); } }
    yield;
    // the town hall: pilasters, tall windows, a balcony with flags, a pediment
    { const b = at2(D, -14, 29, 14, 40)[0]; D.def.boxes.push([-14, 29, 14, 40, 0, 9, MATS.indexOf("sandstone")]), void b; const F = front(D, [-14, 29, 14, 40, 0, 9], "z0"), S = "#e2d8c4"; F.box("stone", "#b9ae9a", 14, 0.4, 0.06, [28.1, 0.8, 0.14]), cornice(F, 9, S, { out: 0.5 }), F.box("stone", S, 14, 4.4, 0.1, [28, 0.24, 0.24]);
      for (let i = 0; i < 9; i++) { const a = 1 + i * 3.25; F.box("stone", S, a, 4.6, 0.09, [0.6, 7.6, 0.18]), F.box("stone", S, a, 8.45, 0.13, [0.8, 0.24, 0.28]), F.box("stone", S, a, 0.95, 0.12, [0.76, 0.3, 0.26]); if (i < 8) { const m = a + 1.625; if (i === 3 || i === 4) i === 3 && (door(F, 14, 2, 3.2, { color: "#3b2a1c", stone: S, light: false }), lantern(F, 12.3, 2.7), lantern(F, 15.7, 2.7)); else sash(F, m, 1.1, 1.3, 2.4, { stone: S, bars: [2, 4], seed: i }); sash(F, m, 5.1, 1.3, 2.5, { stone: S, bars: [2, 4], seed: i + 20 }); } }
      balcony(F, 14, 4.6, 7, 1.0, { stone: S }), F.cut("stone", S, 14, 9.15, 0.1, [[-5, 0], [5, 0], [0, 2.4]], 0.4), F.sign(14, 9.75, 0.56, [4.4, 0.7], words("SEND HALL", { fg: "#6b5a3a", font: "900", size: 0.7 }));
      roofOver(D, [-14, 29.6, 14, 40], 9.1, 3.6, { hip: 1, mat: VERDIGRIS, ov: 0.1, ridge: "#5a8a78" });
      for (const [a, c] of [[11.4, GREEN], [16.6, GOLD]]) F.tube("wood", "#8a6038", [[a, 5.2, 1], [a, 6.9, 2.1]], 0.035), F.surf("cloth", c, (u, v) => [a + 0.02 + 0.08 * Math.sin(v * 6 + u * 3), 5.5 + 1.35 * u - v * 1.5, 1.25 + 0.85 * u + 0.06 * Math.sin(v * 5)], 5, 8); }
    for (const [a, b, i] of [[[-14, 8, -17.6], [-26, 6, -12], 0], [[14, 8, -17.6], [26, 6, -12], 1], [[-5, 7.6, 15], [2, 5.4, 14], 2], [[-40, 7.6, -30], [-40, 6, -21], 3], [[40, 7.6, -30], [40, 6, -21], 4]]) strung(D, a, b, { kind: i > 2 ? "wash" : "flags", n: i > 2 ? 7 : 13, sag: 0.7, colors: i > 2 ? ["#f1ead9", "#b9cbd6", "#e2b7a0", "#dfe7d0"] : ["#137a35", "#f4efe4", "#e2b65a"] });
    for (let i = 0; i < 14; i++) { const s = i % 2 ? 1 : -1, x = s * (17 + 38 * h1(i, 8)); if (Math.abs(Math.abs(x) - 40) > 4) pot(D, x, 0, 30.5, 0.55, "#a8593a", 2), leaves(D, Array.from({ length: D.phone ? 8 : 26 }, (_, k) => ({ p: [x + (h1(k, i) - 0.5) * 0.7, 0.6 + 0.5 * h1(k, i + 1), 30.5 + (h1(k, i + 2) - 0.5) * 0.6], n: [0, 1, 0], l: 0.24, c: k % 5 ? pick(GREENS, k) : pick(["#d8394a", "#f3f0ea", "#e9b52f"], k) })), i); }
    D.plants.woods = { n: 1500, r0: 150, r1: 1100, s: [6, 11], colors: ["#4a6b2c", "#6b8a3a", "#8a8f3f", "#a8893a"] };
    void night, palace(D);
  },

  *suburb(D) {
    openEdge(D), trees(D), benches(D), palace(D), orders(D, (m) => m === "marble", "#ece5d8");
    const [W2, Z2] = [59, 42], WHITE = "#f1ede4";
    yield;
    // the back fences, on the edge's own line; a gate where the road runs out
    for (const [a, b] of [[-W2, -21], [-21, 21], [21, W2]]) fence(D, [[a, -Z2 - 0.14, b, -Z2, 0, 2.2]], { color: "#a57f56" }), fence(D, [[a, Z2, b, Z2 + 0.14, 0, 2.2]], { color: "#a57f56" });
    for (const s of [-1, 1]) for (const [a, b] of [[-Z2, -13.4], [13.4, Z2]]) fence(D, [[s > 0 ? W2 : -W2 - 0.14, a, s > 0 ? W2 + 0.14 : -W2, b, 0, 2.2]], { color: "#a57f56" });
    for (const s of [-1, 1]) {
      const F = front(D, [s * W2 - (s > 0 ? 0 : 1), -13.4, s * W2 + (s > 0 ? 1 : 0), 13.4, 0, 2.2], s > 0 ? "x0" : "x1");
      for (const a of [0.5, 9.1, 17.7, 26.3]) laidOn(F, "brick", a, 1.25, -0.4, [0.9, 2.5, 0.9]), F.box("stone", "#cfc6b4", a, 2.58, -0.4, [1.12, 0.16, 1.12]), F.ball("stone", "#cfc6b4", a, 2.9, -0.4, 0.26, { seg: 14 });
      for (const [p, q] of [[1, 8.6], [9.6, 17.2], [18.2, 25.8]]) rail(F, p, q, 0.05, -0.4, 2.05, "#1e2427", 0.16);
      F.sign(13.4, 1.4, -0.3, [3.4, 0.7], words("SENDY COURT", { bg: GREEN, fg: "#f7f3e8", edge: "#f7f3e8", font: "900", size: 0.56 }));
    }
    yield;
    // a house as it's lived in: its roof, porch, shutters, chimney; room by room it's the layout's own
    siding(D, (b, m) => m === "white" && b[4] < 6 && b[5] - b[4] > 0.24 && Math.min(b[2] - b[0], b[3] - b[1]) < 0.4, "#f1ede4"), siding(D, (b, m) => m === "ochre", "#d8b777"), siding(D, (b, m) => m === "plaster" && b[5] - b[4] > 0.24, "#a9bcc4");
    const TONE = { white: "white", ochre: "ochre", plaster: "white", brick: "brick" }, PAINT = { white: ["#2f4a5a", "#f4f1ea"], brick: ["#2f5a48", "#efe7d6"], ochre: ["#7a3f2a", "#f4ead6"], plaster: ["#3b4f6b", "#f1ede4"] };
    const lived = (x0, z0, x1, z1, mat, roof, seed) => {
      const north = z0 < 0, [shut, trim] = PAINT[mat], w = x1 - x0;
      roofOver(D, [x0, z0, x1, z1], 5.9, 2.9, { mat: roof === "copper" ? "terracotta@#66707a" : aged(seed), gable: TONE[mat], trim, ov: 0.55, along: seed % 2 ? "x" : "z", ridge: "#6e6660" }), chimney(D, x0 + (seed % 2 ? 2 : w - 2), z0 + 3, 6.6, 2.9);
      for (const s of ["z0", "z1", "x0", "x1"]) { const F = front(D, [x0, z0, x1, z1, 0, 5.9], s, WALL); F.box("painted", trim, F.L / 2, 3.02, 0.03, [F.L + 0.06, 0.18, 0.08]), F.box("stone", "#a79e8e", F.L / 2, 0.16, 0.02, [F.L, 0.32, 0.06]); for (const a of [0.08, F.L - 0.08]) F.box("painted", trim, a, 2.95, 0.02, [0.18, 5.9, 0.06]); }
      // (the layout's windows, front: shutters and boxes of flowers)
      const F = front(D, [x0, z0, x1, z1, 0, 5.9], "z1", WALL), B = front(D, [x0, z0, x1, z1, 0, 5.9], "z0", WALL);
      for (const a of [2.5, w - 2.5]) { for (const s of [-1, 1]) { F.box("wood", shut, a + s * 1.32, 4.5, 0.05, [0.52, 1.4, 0.05]); if (!D.phone) for (let q = 0; q < 11; q++) F.tilt("painted", shut, a + s * 1.32, 3.9 + q * 0.12, 0.09, [0.42, 0.08, 0.018], 0.6); } flowers(F, a, 3.62, 0.16, 2.1, ["#d8394a", "#f3f0ea", "#e9b52f", "#ef7fae"], seed + a); }
      for (const a of [2, w - 2]) flowers(F, a, 0.62, 0.16, 2, ["#8a5fc0", "#f3f0ea", "#e9b52f"], seed + a + 3);
      // the porch: two posts, a small roof, a step, a lantern, a mat
      const m = w / 2; for (const s of [-1, 1]) F.turn("painted", trim, m + s * 1.25, 0, 1.25, [[0.13, 0], [0.13, 0.12], [0.075, 0.18], [0.075, 2.5], [0.12, 2.56], [0.13, 2.7]], { seg: 12 });
      F.tilt(`mat:${aged(seed)}`, "#ffffff", m, 2.98, 0.78, [3.2, 0.12, 1.75], 0.22), F.box("painted", trim, m, 2.72, 1.25, [2.9, 0.16, 0.16]), F.box("stone", "#c2b8a8", m, 0.04, 0.7, [3, 0.08, 1.5]), F.box("cloth", "#7a5a38", m, 0.1, 0.8, [1, 0.03, 0.6]), lantern(F, m + 1.0, 2.0, 0.2), F.sign(m - 1.05, 1.7, 0.04, [0.34, 0.2], words(String(10 + seed * 2), { bg: "#1e2427", fg: "#f7f3e8", size: 0.8 }));
      lantern(B, w - 2.3 + 1.1, 2.1, 0.2), void north;
      for (const [a, h] of [[0.6, 0.8], [w - 0.6, 0.9], [w / 2 - 2.6, 0.6], [w / 2 + 2.6, 0.7]]) hedge(D, (() => { const [x, , z] = F.at(a, 0, 0.5); return [x - 0.45, z - 0.36, x + 0.45, z + 0.36, 0, h]; })(), { seed: a + seed, blooms: seed % 2 ? ["#ef7fae", "#f3f0ea"] : ["#8a5fc0", "#e9b52f"], l: 0.17 });
    };
    for (const s of [-1, 1]) {
      const X = (a, b) => (s < 0 ? [a, b] : [-b, -a]), at = (a, z0, b, z1, ...r) => { const [p, q] = X(a, b); lived(p, z0, q, z1, ...r); };
      at(-46, -26, -36, -16, "white", "terracotta", 1 + (s > 0 ? 4 : 0)), at(-26, -26, -16, -16, "brick", "copper", 2 + (s > 0 ? 4 : 0)), at(-46, 16, -36, 26, "ochre", "terracotta", 3 + (s > 0 ? 4 : 0)), at(-26, 16, -16, 26, "plaster", "terracotta", 4 + (s > 0 ? 4 : 0));
      const [g0, g1] = X(-34, -28); roofOver(D, [g0, -24, g1, -16], 3.05, 1.9, { mat: aged(s + 4), gable: "white", along: "z", ov: 0.4 });
      { const F = front(D, [g0, -24, g1, -16, 0, 3], "z1", WALL); F.box("painted", "#e9e4d8", 3, 2.55, 0.03, [4.8, 0.24, 0.12]); for (let q = 0; q < 3; q++) F.box("painted", "#dfe3e6", 3, 2.62, -0.4 - q * 0.62, [4.3, 0.05, 0.58]); F.geo("painted", "#f4f1ea", 3, 3.55, 0.45, new THREE.BoxGeometry(1.5, 1, 0.05)), F.geo("painted", "#c8452f", 3, 3.12, 0.72, new THREE.TorusGeometry(0.23, 0.018, 6, 20).rotateX(PI / 2)), F.geo("cloth", "#f7f3e8", 3, 2.92, 0.72, new THREE.CylinderGeometry(0.22, 0.14, 0.36, 12, 1, true)), lantern(F, 0.5, 2.2, 0.2), lantern(F, 5.5, 2.2, 0.2); }
      // the shed, the trampoline, the paddling pool, the mailboxes and bins
      const [h0, h1x] = X(-44, -40); roofOver(D, [h0, -38, h1x, -34], 2.5, 1.2, { mat: "darkwood", gable: "darkwood", ov: 0.3, ridge: "#5a4630" });
      const [t0, t1] = X(-24, -20); at2(D, t0, -36, t1, -32), D.box("matte", "#17191b", [(t0 + t1) / 2, 1.07, -34], [3.3, 0.03, 3.3], { r: 0.01 });
      for (const q of [-1, 1]) D.box("cloth", "#2b6f9e", [(t0 + t1) / 2, 1.07, -34 + q * 1.8], [4, 0.09, 0.4], { r: 0.04 }), D.box("cloth", "#2b6f9e", [(t0 + t1) / 2 + q * 1.8, 1.07, -34], [0.4, 0.09, 3.3], { r: 0.04 }), D.tube("metal", "#aab1b8", [[(t0 + t1) / 2 + q * 1.8, 1.02, -35.8], [(t0 + t1) / 2 + q * 1.8, 0.05, -35.8], [(t0 + t1) / 2 + q * 1.8, 0.05, -32.2], [(t0 + t1) / 2 + q * 1.8, 1.02, -32.2]], 0.035);
      const [p0, p1] = X(-34, -28); at2(D, p0, 32, p1, 36); { const x = (p0 + p1) / 2; for (const [y, c] of [[0.13, "#2f8fc4"], [0.32, "#f3f1ea"], [0.49, "#2f8fc4"]]) for (const q of [-1, 1]) D.box("gloss", c, [x, y, 34 + q * 1.86], [6, 0.22, 0.28], { r: 0.1, seg: 3 }), D.box("gloss", c, [x + q * 2.86, y, 34], [0.28, 0.22, 4], { r: 0.1, seg: 3 }); D.put("pane", "#3fa0c0", new THREE.PlaneGeometry(5.5, 3.5).rotateX(-PI / 2), [x, 0.5, 34]), D.ball("gloss", "#e9b52f", [x + 1.2, 0.62, 34.6], 0.2, { seg: 14 }), D.tube("gloss", "#c8452f", Array.from({ length: 13 }, (_, i) => [x - 1.2 + Math.cos((i / 12) * TAU) * 0.42, 0.56, 33.4 + Math.sin((i / 12) * TAU) * 0.42]), 0.12); }
      for (const x of [-41, -21]) { const X0 = s < 0 ? x : -x; D.put("painted", "#2f4a5a", new THREE.CylinderGeometry(0.13, 0.13, 0.5, 14, 1, false, 0, PI).rotateZ(PI / 2).rotateY(PI / 2).rotateX(0), [X0, 1.22, -13.4]), D.box("painted", "#2f4a5a", [X0, 1.16, -13.4], [0.26, 0.14, 0.5], { r: 0.01 }), D.box("painted", "#c8452f", [X0 + 0.15, 1.34, -13.3], [0.02, 0.2, 0.06], { r: 0.005 }); }
      for (const b of take(D, (b, n) => (n === "green" || n === "blue") && Math.abs(b[2] - b[0] - 1) < 0.02 && b[5] < 1.2 && b[0] * s > 0)) bin(D, b, MATS[b[6]] === "green" ? "#2f6b43" : "#2b5f9e");
      // boards between the gardens
      for (const b of take(D, (b, n) => n === "darkwood" && Math.min(b[2] - b[0], b[3] - b[1]) < 0.2 && b[5] > 1.7 && b[0] * s > 0)) fence(D, [b], { color: "#b08a5e" });
    }
    for (const b of take(D, (b, n) => n === "moss")) hedge(D, b, { seed: Math.round(Math.abs(b[0] * 3 + b[1])), colors: ["#3f6b2c", "#4a7a32", "#5a8a3a"], blooms: b[5] < 1.5 ? ["#f3f0ea", "#ef7fae"] : null });
    yield;
    // the island: a stone curb, grass and flowers round the column
    { const b = at2(D, -4, -4, 4, 4)[0]; void b; for (const s of [-1, 1]) D.box("stone", "#c9bfae", [s * 3.8, 0.25, 0], [0.4, 0.5, 8], { r: 0.05 }), D.box("stone", "#c9bfae", [0, 0.25, s * 3.8], [7.2, 0.5, 0.4], { r: 0.05 }); D.laid("grass", new THREE.BoxGeometry(7.3, 0.1, 7.3), [0, 0.45, 0]); const L = []; for (let i = 0; i < (D.phone ? 80 : 620); i++) { const a = h1(i, 1) * TAU, r = 1 + 2.4 * h1(i, 2) ** 0.6; L.push({ p: [Math.cos(a) * r, 0.56 + 0.1 * h1(i, 3), Math.sin(a) * r], n: [0, 1, 0], l: 0.2, c: i % 3 ? pick(GREENS, i) : pick(["#d8394a", "#f3f0ea", "#e9b52f", "#8a5fc0"], Math.floor(a * 2)) }); } leaves(D, L, 9); }
    yield;
    // the playground: a decked tower with its roof, a chute, a sandpit either side
    boards(D, at2(D, -4, -30, 4, -26), "#b08a5e"), roofOver(D, [-4, -30, 4, -26], 3, 1.5, { mat: "red", gable: "yellow", ov: 0.3, along: "x", ridge: "#e9b52f", trim: "#e9b52f" });
    { at2(D, 4, -28.6, 9, -27.4); const Y = (t) => 0.5 + 1.3 * (0.5 + 0.5 * Math.cos(Math.min(1, t * 1.08) * PI)); surf(D, "gloss", "#c8452f", (u, v) => { const k = (u - 0.5) * 2; return [4 + v * 5, Y(v) + 0.2 * Math.max(0, Math.abs(k) - 0.72) / 0.28, -28 + k * 0.58]; }, 14, 24), surf(D, "gloss", "#a83a28", (u, v) => { const k = (0.5 - u) * 2; return [4 + v * 5, Y(v) - 0.03 + 0.2 * Math.max(0, Math.abs(k) - 0.72) / 0.28, -28 + k * 0.6]; }, 14, 24); for (const [x, y] of [[6.5, 1.05], [8.7, 0.48]]) for (const q of [-0.45, 0.45]) D.tube("painted", "#e9b52f", [[x, 0, -28 + q], [x, y, -28 + q]], 0.035); }
    for (const z of [-30, -26]) rail(front(D, [-4, Math.min(z, -28), 4, Math.max(z, -28), 1.8, 3], z < -28 ? "z0" : "z1"), 0.1, 7.9, 0, -0.02, 0.9, "#2b6f9e", 0.2);
    for (const b of take(D, (b, n) => n === "darkwood" && is(b, 4, 2, 0.45))) { const [x, z] = cxz(b); for (const s of [-1, 1]) D.box("wood", "#a97c4e", [x, 0.225, z + s * 0.9], [4, 0.45, 0.2], { r: 0.03 }), D.box("wood", "#a97c4e", [x + s * 1.9, 0.225, z], [0.2, 0.45, 1.6], { r: 0.03 }); surf(D, "matte", "#dcc398", (u, v) => [x - 1.8 + 3.6 * u, 0.36 + 0.07 * Math.sin(u * 7) * Math.cos(v * 5), z + 0.8 - 1.6 * v], 14, 8), D.turn("gloss", "#c8452f", [x + 0.6, 0.4, z + 0.2], [[0.1, 0], [0.14, 0.2], [0.12, 0.2], [0.08, 0.03]], { seg: 12 }); }
    yield;
    // the splash deck: blue mosaic under a film of water, loungers' towels, the pool house
    { at2(D, -8, 24, 8, 32), D.box("stone", "#e6dfd0", [0, 0.15, 28], [16, 0.3, 8], { r: 0.05 }); D.box("gloss", "#2f8fc4", [0, 0.3, 28], [13.6, 0.03, 5.6], { r: 0.01 }), D.box("gloss", "#5fb8dc", [0, 0.305, 28], [12.8, 0.03, 4.8], { r: 0.01 }); if (!D.phone) for (let i = -9; i <= 9; i++) D.box("gloss", "#2f8fc4", [i * 0.7, 0.323, 28], [0.03, 0.004, 4.8], { r: 0.001 }); for (let i = -3; i <= 3; i++) D.box("gloss", "#2f8fc4", [0, 0.323, 28 + i * 0.7], [12.8, 0.004, 0.03], { r: 0.001 }); D.sign([0, 0.335, 28], [6, 2], words("SEND IT", { fg: "rgba(255,255,255,0.92)", font: "900", size: 0.8 }), { rot: [-PI / 2, 0, 0] }); }
    roofOver(D, [-4, 34, 4, 40], 3.05, 1.7, { mat: "terracotta@#66707a", gable: "white", ov: 0.5, along: "x" }), front(D, [-4, 34, 4, 40, 0, 3], "z0", WALL).sign(4, 2.55, 0.05, [3, 0.42], words("POOL HOUSE", { bg: "#2f6f8f", fg: "#ffffff", size: 0.66 }));
    yield;
    // the neighbors: more houses past the fences, along streets of their own
    const villa = (x, z, w, d, h, mat, roof, side, seed) => { const b = [x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0, h]; D.def.boxes.push([...b, MATS.indexOf(mat)]), roofOver(D, b.slice(0, 4), h, 2.8, { mat: aged(seed), ridge: "#6e6660", gable: mat, ov: 0.5, trim: WHITE }), chimney(D, x + w * 0.28, z, h + 0.8, 2.6), town(front(D, b, side), seed, { shops: false, top: false, stone: WHITE }); };
    let n = 0; for (const [z, side] of [[-56, "z1"], [56, "z0"], [-82, "z1"], [82, "z0"]]) for (let x = -66 + (Math.abs(z) > 60 ? 9 : 0); x <= 70; x += 19, n++) villa(x + 3 * h1(n, 1), z + 3 * h1(n, 2), 10 + 2 * h1(n, 3), 9, 5.6 + 0.8 * h1(n, 4), pick(["white", "brick", "ochre", "plaster", "white"], n, 5), h1(n, 6) < 0.25 ? "copper" : "terracotta", side, n * 3 + 1);
    for (const s of [-1, 1]) for (const x of [74, 93, 112]) for (const z of [-22, 22]) n++, villa(s * x, z, 11, 9, 5.8, pick(["white", "brick", "ochre", "plaster"], n, 5), h1(n, 6) < 0.25 ? "copper" : "terracotta", z < 0 ? "z1" : "z0", n * 3 + 2);
    for (let i = 0; i < 46; i++) { const a = h1(i, 21) * TAU, r = 1.12 + 0.5 * h1(i, 22), x = Math.cos(a) * 66 * r, z = Math.sin(a) * 52 * r; if (Math.abs(x) < 61 && Math.abs(z) < 44) continue; if (Math.abs(z) < 14) continue; D.plants.trees.push({ x, z, h: 6 + 3.4 * h1(i, 23) }); }
    D.plants.woods = { n: 1900, r0: 120, r1: 1200, s: [6, 11], colors: ["#3f6b2c", "#567f33", "#77953f", "#4a7538"], keep: (x, z) => Math.abs(z) > 24 };
    D.plants.tufts = [["#4a6b28", "#8fae4e"], 1500, 0.24, (x, z) => Math.abs(z) > 14 && !(Math.abs(x) > 27 && Math.abs(x) < 35 && z < -10)];
  },

  *temple(D) {
    openEdge(D), trees(D), palace(D);
    (D.def.marks.openings = []), (D.def.marks.rooms = []); // (no frames, no gutters: it's older than those)
    const STONE = "#928e7d", BIG = [1.5, 0.75];
    yield;
    // the walls round it: cliffs of the old city, green coming down them
    const [W2, Z2] = [60, 42], edge = [[-W2 - 1, -Z2 - 3, W2 + 1, -Z2, 0, 9.4], [-W2 - 1, Z2, W2 + 1, Z2 + 3, 0, 9.4], [-W2 - 3, -Z2, -W2, Z2, 0, 9.4], [W2, -Z2, W2 + 3, Z2, 0, 9.4]];
    for (const [i, b] of edge.entries()) { yield; const L = Math.max(b[2] - b[0], b[3] - b[1]), n = Math.round(L / 11), ax = b[2] - b[0] > 10; for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, h = 9.4 + 3.5 * h1(k, i + 3), q = ax ? [b[0] + L * t0 - 0.5, b[1], b[0] + L * t1 + 0.5, b[3], 0, h] : [b[0], b[1] + L * t0 - 0.5, b[2], b[1] + L * t1 + 0.5, 0, h]; D.rock(q, { step: D.phone ? 2 : 1, seed: k * 7 + i * 31 + 3, colors: ["#6f6d5c", "#838069"] }); } }
    for (let i = 0; i < 26; i++) { const s = i % 4, u = h1(i, 41) * 2 - 1, w = 3 + 5 * h1(i, 42), h = 4 + 5 * h1(i, 43), [at, n] = [[(a, y) => [u * 56 + a, 9.6 - h + y, -Z2 + 0.35], [0, 0, 1]], [(a, y) => [u * 56 + a, 9.6 - h + y, Z2 - 0.35], [0, 0, -1]], [(a, y) => [-W2 + 0.35, 9.6 - h + y, u * 38 + a], [1, 0, 0]], [(a, y) => [W2 - 0.35, 9.6 - h + y, u * 38 + a], [-1, 0, 0]]][s]; creeper(D, at, n, w, h, { seed: i * 3 + 1, colors: JUNGLE, down: true, thick: 16, l: 0.42 }); }
    yield;
    // everything of stone, built of its blocks
    const stones = take(D, (b, n) => n === "stone" && !isEdge(D.def)(b) && !(is(b, 8, 1.2, 1) || is(b, 2, 2, 0.9)) && (D.def.marks.stairs ?? []).length >= 0 && !(b[5] - b[4] < 0.35));
    for (const [i, b] of stones.entries()) { yield; const pyramid = Math.max(Math.abs(b[0]), Math.abs(b[2])) <= 12.01 && Math.max(Math.abs(b[1]), Math.abs(b[3])) <= 12.01, narrow = Math.min(b[2] - b[0], b[3] - b[1]) < 1; masonry(D, b, { size: pyramid || b[5] > 5 ? BIG : [1.1, 0.6], color: pyramid ? "#a09a86" : STONE, moss: pyramid ? 0.3 : 0.5, seed: i + 1, deep: narrow ? 0.4 : 0.5 }); }
    yield;
    // the great mounds of green stone: rock below, growth over the top
    for (const b of take(D, (b, n) => n === "moss" && b[5] > 3)) { const big = b[3] - b[1] > 4; big ? D.rock(b, { step: D.phone ? 2 : 0.9, seed: Math.round(Math.abs(b[0]) + 5), colors: ["#6f6d5c", "#838069"] }) : masonry(D, b, { moss: 0.9, seed: 4 }); hedge(D, [b[0] + 0.1, b[1] + 0.1, b[2] - 0.1, b[3] - 0.1, b[5] - 0.35, b[5] + 0.05], { colors: JUNGLE, l: 0.36, thick: 9, seed: Math.round(Math.abs(b[0])) }); const north = b[1] < 0, L = b[2] - b[0], m = Math.max(1, Math.round(L / 9)); for (let k = 0; k < m; k++) { const h = 1.6 + (b[5] - 2) * h1(k, b[0]), w = 3 + 3 * h1(k, b[0] + 1), x = b[0] + ((k + 0.5) * L) / m; creeper(D, (a, y) => [x + a, b[5] - h + y, north ? b[3] : b[1]], [0, 0, north ? 1 : -1], Math.min(w, L), h, { seed: k + 11, colors: JUNGLE, down: true, l: 0.34, thick: 18 }); } }
    for (const b of take(D, (b, n) => n === "moss" && b[5] - b[4] < 0.6 && b[4] > 3)) masonry(D, [...b.slice(0, 4), b[4], b[5]], { moss: 0.9, size: [1.6, 0.4], seed: 8 }), hedge(D, [b[0] + 0.3, b[1] + 0.3, b[2] - 0.3, b[3] - 0.3, b[5] - 0.2, b[5] + 0.12], { colors: JUNGLE, l: 0.34, thick: 11, seed: 9 }), [["z1", 0, 1], ["z0", 0, -1]].forEach(([s, , n], k) => creeper(D, (a, y) => [(b[0] + b[2]) / 2 + a, b[5] - 2.2 + y, n > 0 ? b[3] + 0.05 : b[1] - 0.05], [0, 0, n], 14, 2.2, { seed: 21 + k, colors: JUNGLE, down: true, l: 0.34, thick: 13 }));
    yield;
    // the columns in drums, the short ones broken; one lying where it fell; the well
    D.skip({ post: (p, n) => n === "stone" });
    D.def.posts.forEach((p, i) => { if (MATS[p[5]] === "stone") drums(D, p, { broken: p[4] - p[3] < 4, seed: i + 2 }); });
    for (const b of take(D, (b) => is(b, 8, 1.2, 1))) { const [x, z] = cxz(b); for (let i = 0; i < 8; i++) D.put("rock", new THREE.Color(STONE).multiplyScalar(0.85 + 0.3 * h1(i, 3)), new THREE.CylinderGeometry(0.52, 0.52, 0.94, 18).rotateZ(PI / 2 + 0.04 * (h1(i, 4) - 0.5)), [x - 3.5 + i, 0.5, z + 0.06 * (h1(i, 5) - 0.5)]); hedge(D, [x - 3, z - 0.45, x - 0.4, z + 0.5, 0.86, 1.06], { colors: JUNGLE, l: 0.2, seed: 5 }); }
    for (const b of take(D, (b) => is(b, 2, 2, 0.9))) { const [x, z] = cxz(b); for (const s of [-1, 1]) masonry(D, [x + (s < 0 ? -1 : 0.62), z - 1, x + (s < 0 ? -0.62 : 1), z + 1, 0, 0.9], { size: [0.6, 0.3], seed: 3 }), masonry(D, [x - 0.62, z + (s < 0 ? -1 : 0.62), x + 0.62, z + (s < 0 ? -0.62 : 1), 0, 0.9], { size: [0.6, 0.3], seed: 5 }); D.put("pane", "#1f4a48", new THREE.PlaneGeometry(1.3, 1.3).rotateX(-PI / 2), [x, 0.5, z]); }
    yield;
    // the pyramid's carving: sun discs beside the flights, fire bowls at the tunnel's mouths, the gilt cap
    for (const s of [-1, 1]) { const F = front(D, [-12, -12, 12, 12, 0, 2], s > 0 ? "z1" : "z0"); for (const a of [4, 20]) { F.geo("rock", "#b3ab94", a, 1.05, 0.02, new THREE.CylinderGeometry(0.72, 0.72, 0.16, 28).rotateX(PI / 2)), F.geo("rock", "#8a826c", a, 1.05, 0.11, new THREE.TorusGeometry(0.48, 0.07, 8, 28)), F.ball("rock", "#b3ab94", a, 1.05, 0.09, [0.26, 0.26, 0.1], { seg: 12 }); for (let i = 0; i < 12; i++) { const q = (i / 12) * TAU; F.geo("rock", "#b3ab94", a + Math.cos(q) * 0.86, 1.05 + Math.sin(q) * 0.86, 0.04, new THREE.BoxGeometry(0.2, 0.1, 0.12).rotateZ(q)); } }
      for (const z of [-2.3, 2.3]) { const x = s * 12.5; D.turn("rock", "#8a826c", [x, 0, z], [[0.34, 0], [0.34, 0.16], [0.2, 0.3], [0.18, 0.86], [0.42, 1.08], [0.44, 1.2], [0.34, 1.16], [0, 1.08]], { seg: 16 }); for (let k = 0; k < 7; k++) D.put("glow", k % 2 ? "#ff9a2e" : "#ffd36b", new THREE.ConeGeometry(0.09 + 0.04 * h1(k, 2), 0.42 + 0.3 * h1(k, 3), 6), [x + 0.22 * (h1(k, 4) - 0.5), 1.36 + 0.1 * h1(k, 5), z + 0.22 * (h1(k, 6) - 0.5)]); } }
    at2(D, -1, -1, 1, 1), D.put("gold", GOLD, new THREE.CylinderGeometry(0.62, 1.41, 0.95, 4, 1).rotateY(PI / 4), [0, 8.475, 0]), D.box("gold", GOLD, [0, 8.05, 0], [2.02, 0.1, 2.02], { r: 0.02 });
    yield;
    // the jungle: giants past the cliffs, palms and broad leaves at their feet, ferns through the ruins
    const spot = (i, r0, r1) => { const a = h1(i, 61) * TAU, r = r0 + (r1 - r0) * h1(i, 62); return { x: Math.cos(a) * (W2 + 8) * r, z: Math.sin(a) * (Z2 + 8) * r }; }, out = (p) => Math.abs(p.x) > W2 + 3 || Math.abs(p.z) > Z2 + 3, B = (kind, n, r0, r1, s, i0, o) => [kind, Array.from({ length: n * 2 }, (_, i) => ({ ...spot(i + i0, r0, r1), s: s * (0.8 + 0.5 * h1(i, i0)) })).filter(out).slice(0, n), o];
    const own = D.plants.trees.map((p) => ({ x: p.x, z: p.z, y: 0, s: p.h / 11 }));
    (D.plants.trees = []), (D.plants.big = [["canopy", own, {}], B("kapok", 16, 1.05, 1.7, 0.9, 100, { far: 260 }), B("canopy", 34, 1.0, 1.6, 0.9, 200, { far: 260 }), ["banana", Array.from({ length: 34 }, (_, i) => { const side = i % 4, u = h1(i, 71) * 2 - 1; return { x: side < 2 ? u * 55 : (side === 2 ? -1 : 1) * (W2 - 1.1), z: side < 2 ? (side ? 1 : -1) * (Z2 - 1.1) : u * 38, s: 0.7 + 0.5 * h1(i, 72) }; }).filter((p) => !D.def.boxes.some((b) => p.x > b[0] - 0.6 && p.x < b[2] + 0.6 && p.z > b[1] - 0.6 && p.z < b[3] + 0.6 && b[4] < 1 && !isEdge(D.def)(b))), {}]]);
    D.plants.woods = { n: 3000, r0: 72, r1: 700, s: [5, 11], colors: ["#24501f", "#3a7029", "#5a8a34", "#2f6030"] };
    D.plants.tufts = [["#2f5320", "#7aa03c"], 4200, 0.6, (x, z) => Math.abs(z) > 3 && Math.abs(x) > 3 && !(Math.abs(x) < 14 && Math.abs(z) < 14)];
    void rocks, void near;
  },
  ...WORKS,
};
