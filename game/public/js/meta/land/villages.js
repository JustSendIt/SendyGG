// The Sendlands' villages (land.js villagePlan says where everything stands): cottages in each region's own way of
// building, round a paved square with its well, a market stall or two, gardens behind split rails, lamps and benches.
// Built with the Citadel's own tools (builders.js), a house a frame.
//   const V = createVillages({ group, ground, colliders, mats, sun, low });   const job = V.build(plan)   (a generator)
//   … returns { group, colliders, update(x, z), dispose }
import * as THREE from "three";
import { DARK, DEEP, IRON, LIGHT, OAK, STONE, TAU, createBuilders, leaves, rnd } from "./builders.js";

const LOOKS = { // region → how it builds, its walls, its frame, its roof and that roof's color, its paint
  meadows: ["timber", "#f1e6cc", "#5a3d28", "thatch", "#b3985e", "#2f6a41"], lakes: ["timber", "#eef0e8", "#54483c", "slate", "#5b7480", "#2f5f7a"], whisperwood: ["log", "#8a6644", "#5a3d28", "slate", "#5f7048", "#3f6a30"],
  hashrock: ["stone", "#bcb6ab", "#5a4a3a", "slate", "#5f6980", "#46688a"], gorge: ["adobe", "#dcae80", "#6a4a2e", "flat", "#c07a4a", "#2f6a6a"], ruins: ["stone", "#cbc1a8", "#5a4630", "slate", "#857258", "#5c6a3a"],
  dunes: ["adobe", "#efdab0", "#7a5a38", "dome", "#3f8f96", "#2a7a8a"], spires: ["stone", "#e8e5da", "#5a5248", "slate", "#4f8a86", "#3a7a78"], peaks: ["timber", "#a98a66", "#4a3426", "slate", "#6c727c", "#8a3a30"],
  mire: ["log", "#75684e", "#4a3f2c", "thatch", "#93855a", "#66783c"], reef: ["adobe", "#f7f0e2", "#8a6240", "hip", "#c56f45", "#2f86a0"], void: ["stone", "#7c7684", "#3a3440", "slate", "#454060", "#7f66c0"],
};
const CLOTHS = ["#2f7a48", "#c8923a", "#3f7f9a", "#a8452f"];

export function createVillages({ group, ground, colliders, mats, sun, low = false }) {
  const at = (x, z) => ground.groundAt(x, z);
  function* build(v) {
    const g = new THREE.Group(), y0 = at(v.x, v.y), B = createBuilders({ root: g, base: [v.x, y0, v.y], at, sun, low, mats, whole: true }), cols = [], solid = (c) => cols.push(c), r = rnd((v.x * 3 + v.y * 5) | 0);
    const [kind, wall, beam, roof, rc, paint] = LOOKS[v.region] ?? LOOKS.meadows, { set, stamp, put, shift, round, cutL, slab, plank } = B, here = B.pose(0, 0, 0), P3 = (x, z, h = 0) => [x - v.x, at(x, z) - y0 + h, z - v.y];
    g.name = `village-${v.id}`, g.position.set(v.x, y0, v.y);

    // --- what every house has ---
    const pane = (m, x, y, z, yaw, w, h, shut = true) => stamp(`cwin${w}|${h}|${shut}|${kind}`, shift(m, x, y, z, yaw), (M) => {
      const W = M("wood"), F = kind === "adobe" ? LIGHT : beam;
      W.block(0, 0, 0.0, w, h, 0.05, "#1d2629", { r: 0.002 }), M("pane").quad([-w / 2, 0, 0.035], [w / 2, 0, 0.035], [w / 2, h, 0.035], [-w / 2, h, 0.035], [0, 0, 1], "#33454c");
      for (const s of [-1, 1]) W.block(s * (w / 2 + 0.05), -0.06, 0.03, 0.12, h + 0.12, 0.12, F, { r: 0.012 }); W.block(0, h, 0.03, w + 0.3, 0.13, 0.14, F, { r: 0.012, bottom: true }), W.block(0, -0.13, 0.08, w + 0.34, 0.1, 0.26, F, { r: 0.014, bottom: true });
      W.block(0, 0, 0.055, 0.045, h, 0.035, IRON, { r: 0.004 }); for (let k = 1; k < 3; k++) W.block(0, (k * h) / 3, 0.055, w, 0.035, 0.03, IRON, { r: 0.004, bottom: true });
      if (shut) for (const s of [-1, 1]) { const x2 = s * (w * 0.75 + 0.14); W.block(x2, 0, 0.05, w / 2, h, 0.045, paint, { r: 0.01 }); for (let k = 0; k < Math.round(h / 0.13); k++) W.block(x2, 0.07 + k * 0.13, 0.085, w / 2 - 0.12, 0.05, 0.03, paint, { r: 0.006, bottom: true }); }
    }, { cast: false, reach: 60, far: (M) => {
      const W = M("wood"), q = (x0, x1, y0, y1, zz, c) => W.quad([x0, y0, zz], [x1, y0, zz], [x1, y1, zz], [x0, y1, zz], [0, 0, 1], c); q(-w / 2 - 0.12, w / 2 + 0.12, -0.12, h + 0.13, 0.04, kind === "adobe" ? LIGHT : beam), M("pane").quad([-w / 2, 0, 0.055], [w / 2, 0, 0.055], [w / 2, h, 0.055], [-w / 2, h, 0.055], [0, 0, 1], "#33454c");
      if (shut) for (const s of [-1, 1]) q(s * (w * 0.75 + 0.14) - w / 4, s * (w * 0.75 + 0.14) + w / 4, 0, h, 0.05, paint);
    } });
    const chimney = (M, x, z, y, top) => { M("ashlar").block(x, y, z, 0.95, top - y, 0.85, DEEP, { r: 0.03 }), M("plain").block(x, top, z, 1.15, 0.16, 1.05, LIGHT, { r: 0.025, bottom: true }); for (const s of [-0.2, 0.2]) M("goods").lathe(x + s, top + 0.16, z, [[0.1, 0.42], [0.14, 0.38, 1], [0.13, 0]], { seg: 9, color: "#b0653f" }); };
    const gable = (M, w, d, y, rise, over = 0.55) => { // (its ridge runs front to back)
      const a = w / 2 + over, k = rise / (w / 2), b = d / 2 + over, ye = y - over * k, yr = y + rise + 0.1, th = roof === "thatch" ? 0.34 : 0.14, mat = roof === "thatch" ? "thatch" : "slate", under = beam;
      slab(M, mat, [[-a, ye, -b], [-a, ye, b], [0, yr, b], [0, yr, -b]], th, rc, under), slab(M, mat, [[a, ye, b], [a, ye, -b], [0, yr, -b], [0, yr, b]], th, rc, under);
      for (const s of [-1, 1]) { for (const e of [-1, 1]) plank(M("wood"), [e * (a + 0.02), ye - 0.1, s * (b + 0.02)], [0, yr - 0.1, s * (b + 0.02)], 0.24, 0.07, beam); }
      if (roof === "thatch") M("thatch").take(new THREE.CylinderGeometry(0.3, 0.3, 2 * b + 0.1, 8, 1).rotateX(Math.PI / 2), rc, new THREE.Matrix4().makeTranslation(0, yr - 0.04, 0)); else M("plain").block(0, yr - 0.08, 0, 0.3, 0.16, 2 * b + 0.06, DEEP, { r: 0.05 });
      return yr;
    };
    const gableWall = (M, w, d, y, rise, mat, color) => { for (const s of [1, -1]) B.face(M(mat), [[(-s * w) / 2, y, (s * d) / 2], [(s * w) / 2, y, (s * d) / 2], [0, y + rise, (s * d) / 2]], color); };
    const steps = (M, z) => { for (const [k, y] of [[0.42, 0.16], [0, 0.32]]) M("plain").block(0, -0.6, z + 0.5 + k * 0.5, 2.3 + k, 0.6 + y, 1.0 + k, LIGHT, { r: 0.03 }); };
    const footing = (M, w, d) => M("ashlar").block(0, -3, 0, w + 0.36, 3.48, d + 0.36, DEEP, { r: 0.04, v0: 0.02 });

    function house(M, m, o) {
      const { w, d } = o, z = d / 2, hall = o.kind === "hall", place = o.kind === "place", eave = Math.max(3.3, Math.min(o.h, hall ? 7 : 6.2)) + 0.3, two = eave > 5.1, mid = two ? 3.1 : 0.5;
      footing(M, w, d), steps(M, z);
      let top = eave, ww = w, dd = d;
      const wins = (y, h, W2, D2, front = true) => { // round a floor
        for (const [L, dep, yaw] of [[W2, D2, 0], [W2, D2, Math.PI], [D2, W2, Math.PI / 2], [D2, W2, -Math.PI / 2]]) { const n = Math.max(2, Math.round(L / 3.1)); for (let i = 0; i < n; i++) { const x = -L / 2 + ((i + 0.5) * L) / n; if (yaw === 0 && !front && Math.abs(x) < 1.7) continue; pane(m, x * Math.cos(yaw) + (dep / 2) * Math.sin(yaw), y, -x * Math.sin(yaw) + (dep / 2) * Math.cos(yaw), yaw, 0.95, h); if (yaw === 0 && kind !== "adobe" && r() < 0.7) box(x, y, dep / 2); } }
      };
      const box = (x, y, zz) => { M("wood").block(x, y - 0.36, zz + 0.2, 1.15, 0.24, 0.26, beam, { r: 0.02 }); for (let k = 0; k < 5; k++) B.flowers(m, x - 0.42 + k * 0.21, y - 0.16, zz + 0.2, 0.62 + r() * 0.2, Math.floor(r() * 6), r() * 6); };
      if (kind === "timber") {
        if (two) B.shell(M, w, d, mid, { color: STONE, corn: 0 }), (ww = w + 0.7), (dd = d + 0.7), M("wood").block(0, mid - 0.14, 0, ww + 0.1, 0.3, dd + 0.1, beam, { r: 0.03, bottom: true }), wins(1.3, 1.25, w, d, false);
        B.frame(M, ww, dd, two ? mid + 0.14 : 0.5, eave, { color: wall, beam, mat: v.region === "peaks" ? "wood" : "plaster" }), two ? wins(mid + 0.85, 1.25, ww, dd) : wins(1.35, 1.3, w, d, false);
      } else if (kind === "log") {
        const prof = []; for (let y = eave; y > 0.5; y -= 0.3) prof.push([0, y], [0.09, y - 0.07, 1], [0.12, y - 0.15, 1], [0.09, y - 0.23, 1]); prof.push([0, 0.48]);
        round(M("wood"), prof, w, d, { color: wall }); for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M("wood").block(i * w / 2, 0.45, j * d / 2, 0.42, eave - 0.45, 0.42, beam, { r: 0.05 });
        wins(1.35, 1.3, w + 0.2, d + 0.2, false), two && wins(mid + 0.8, 1.1, w + 0.2, d + 0.2);
      } else if (kind === "stone") B.shell(M, w, d, eave, { color: wall, corn: 0.36 }), wins(1.45, 1.3, w, d, false), two && wins(mid + 0.8, 1.15, w, d);
      else { // sun-dried walls, thick at the foot
        const yt = eave + (roof === "hip" ? 0 : 0.55), out = (y) => 2 * (0.03 + 0.22 - (0.2 * (y - 0.45)) / (yt - 0.45)); // (out: how far the wall stands out at that height)
        round(M("plaster"), [[0.02, yt], [0.22, 0.45]], w, d, { color: wall, foot: 0.4 }), wins(1.4, 1.2, w + out(1.3), d + out(1.3), false), two && wins(mid + 0.7, 1.1, w + out(mid + 0.6), d + out(mid + 0.6));
        if (roof !== "hip") round(M("plaster"), cutL([[-0.42, eave + 0.3], [-0.42, eave + 0.66, 0.08], [0.04, eave + 0.66, 0.08], [0.02, eave + 0.55]]), w, d, { color: wall }), M("plaster").quad([-w / 2 + 0.3, eave + 0.32, d / 2 - 0.3], [w / 2 - 0.3, eave + 0.32, d / 2 - 0.3], [w / 2 - 0.3, eave + 0.32, -d / 2 + 0.3], [-w / 2 + 0.3, eave + 0.32, -d / 2 + 0.3], [0, 1, 0], wall);
        if (roof !== "hip") for (let x = -w / 2 + 0.7; x < w / 2 - 0.4; x += 0.95) stamp("viga", shift(m, x, eave - 0.12, 0), (M2) => M2("wood").take(new THREE.CylinderGeometry(0.1, 0.1, d + 1.1, 9).rotateX(Math.PI / 2), beam));
      }
      B.doors(M, hall ? 2.2 : 1.6, hall ? 3.1 : 2.55, (kind === "log" ? 0.1 : 0) + z + (kind === "adobe" ? 0.2 : 0), paint);
      for (const s of hall || place ? [-1, 1] : [1]) B.sconce(shift(m, s * (hall ? 1.9 : 1.45), 2.35, z + (kind === "adobe" ? 0.2 : 0.06)));
      // the roof
      const face = kind === "timber" ? (v.region === "peaks" ? "wood" : "plaster") : kind === "log" ? "wood" : "ashlar", rise = ww * (v.region === "spires" || v.region === "peaks" ? 0.72 : 0.52);
      if (roof === "flat" || roof === "dome") {
        if (roof === "dome" || hall) B.dome(M, Math.min(w, d) * (hall ? 0.36 : 0.26), eave + 0.3, { k: 0.85, drum: hall ? 1.3 : 0.6, n: 8, color: rc }); else M("plaster").block(w / 2 - 1.5, eave + 0.3, -d / 2 + 1.4, 2.2, 1.9, 1.9, wall, { r: 0.12 });
        top = eave + 2;
      } else if (roof === "hip" || (o.roof === "hip" && !hall)) { const [, ry] = B.hip(M, ww, dd, top - 0.03, Math.min(ww, dd) * (roof === "hip" ? 0.28 : 0.46), { over: 0.6, ridge: 0.05, color: rc, mat: roof === "thatch" ? "thatch" : "slate", rib: beam }); chimney(M, w * 0.27, -d * 0.2, eave, ry + 0.5), (top = ry); }
      else {
        gableWall(M, ww, dd, eave - 0.02, rise, face, wall), (top = gable(M, ww, dd, eave, rise)), chimney(M, w * 0.27, -d * 0.18, eave, top + 0.5), pane(m, 0, eave + rise * 0.2, dd / 2 + 0.02, 0, 0.8, 1.0);
        if (kind === "timber") for (const s of [-1, 1]) { const zz = s * (dd / 2 + 0.03); plank(M("wood"), [-ww / 2, eave + 0.05, zz], [ww / 2, eave + 0.05, zz], 0.26, 0.12, beam); for (const e of [-1, 1]) plank(M("wood"), [e * ww * 0.36, eave, zz], [e * 0.62, eave + rise * 0.7, zz], 0.17, 0.12, beam); }
      }
      if (hall && roof !== "dome" && roof !== "flat") { // a bell turret on the ridge
        const y = top - 0.9; M("wood").block(0, y, 0, 2.0, 1.7, 2.0, beam, { r: 0.03 }); for (let k = 0; k < 4; k++) B.win(m, Math.sin((k * Math.PI) / 2) * 1.0, y + 0.75, Math.cos((k * Math.PI) / 2) * 1.0, (k * Math.PI) / 2, 0.8, 0.8, false);
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) M("wood").block(i * 0.86, y + 1.7, j * 0.86, 0.2, 1.5, 0.2, beam, { r: 0.02 }); M("gold").lathe(0, y + 2.1, 0, [[0.05, 0.75], [0.2, 0.7, 1], [0.27, 0.35, 1], [0.42, 0.02, 1], [0.4, 0]], { seg: 16, color: "#c99a45" });
        const S = roof === "thatch" ? "thatch" : "slate", h = y + 3.15, t = h + 2.3; for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, p = (x, yy, zz) => [x * Math.cos(a) + zz * Math.sin(a), yy, -x * Math.sin(a) + zz * Math.cos(a)]; B.face(M(S), [p(-1.4, h, 1.4), p(1.4, h, 1.4), p(0, t, 0)], rc), B.face(M("wood"), [p(1.4, h, 1.4), p(-1.4, h, 1.4), p(0, h, 0)], beam); } B.finial(M, 0, t - 0.15, 0, 0.55);
      }
      if (place) B.awning(m, w * 0.78, 1.8, 2.95, 3.45, [paint, "#fbf4e2"], { z: z + 1.0, n: 9 }), M("wood").block(-w * 0.32, 0.0, z + 1.15, 1.7, 0.86, 0.75, OAK, { r: 0.02 }), B.goods(M, 1.6, 0.86, z + 1.15, 0.5, Math.floor(r() * 90));
      for (let k = 0; k < 7; k++) { const s = r() < 0.5 ? -1 : 1, zz = (r() - 0.5) * d; B.flowers(m, s * (w / 2 + 0.55 + r() * 0.3), P3(o.x + Math.cos(o.ry) * s * w / 2 + Math.sin(o.ry) * zz, o.y - Math.sin(o.ry) * s * w / 2 + Math.cos(o.ry) * zz)[1] - (at(o.x, o.y) - y0), zz, 1 + r() * 0.6, Math.floor(r() * 6), r() * 6); } // (flowers along its sides)
    }

    // --- the square: rings of stone round the well ---
    { const q = v.square, R = q.r + 0.4;
      set(here, (M) => { const S = M("ashlar"); for (const [a, b, c] of [[1.6, 3.2, LIGHT], [3.2, 3.8, DEEP], [3.8, 6.6, STONE], [6.6, 9.4, LIGHT], [9.4, 10.0, DEEP]]) { const p = [[a, 0.14, 0], [b, 0.14, 0]]; (p.r = (a + b) / 2), S.lathe(0, 0, 0, p, { seg: low ? 36 : 64, color: c }); } const p = cutL([[10.0, 0.14], [R, 0.14, 0.03], [R, -2.4]]); (p.r = R), M("plain").lathe(0, 0, 0, p, { seg: low ? 36 : 64, color: LIGHT }); });
      solid(colliders.disc({ x: q.x, z: q.y, r: R, y: y0 + 0.14, tag: "land:square" })); }
    { const w = v.well, y = y0 + 0.14, m = shift(here, w.x - v.x, 0.14, w.y - v.y);
      set(m, (M) => {
        const S = M("ashlar"), W = M("wood"), p = cutL([[1.3, 0.94], [1.3, 1.0], [1.82, 1.0, 0.05], [1.82, 0.84, 0.04], [1.7, 0.8], [1.7, 0]]); (p.r = 1.8), S.lathe(0, 0, 0, p, { seg: 32, color: STONE }), S.lathe(0, 0, 0, [[1.3, 0], [1.3, 0.96]], { seg: 32, color: DEEP }), M("glass").lathe(0, 0, 0, [[0, 0.5], [1.32, 0.5]], { seg: 24, color: "#4a7f92" }), M("goods").lathe(0, 0, 0, [[0, 0.3], [1.32, 0.3]], { seg: 24, color: "#13252c" });
        for (const s of [-1, 1]) W.block(s * 1.5, 0.9, 0, 0.2, 2.2, 0.2, beam, { r: 0.02 }), plank(W, [s * 1.5, 2.3, 0], [s * 0.9, 2.95, 0], 0.13, 0.13, beam);
        W.take(new THREE.CylinderGeometry(0.13, 0.13, 2.9, 10).rotateZ(Math.PI / 2), OAK, new THREE.Matrix4().makeTranslation(0, 2.3, 0)), M("goods").lathe(0.25, 1.5, 0, [[0.013, 0.8], [0.013, 0]], { seg: 5, color: "#cdb58a" }), W.lathe(0.25, 1.12, 0, [[0.2, 0.36], [0.24, 0.36], [0.19, 0]], { seg: 12, color: OAK }); for (const h of [0.08, 0.27]) M("metal").lathe(0.25, 1.12 + h, 0, [[0.235, 0.04], [0.235, 0]], { seg: 12, color: "#5d6664" });
        const S2 = roof === "thatch" ? "thatch" : "slate"; for (const s of [1, -1]) slab(M, S2, s > 0 ? [[-2.0, 2.85, 1.35], [2.0, 2.85, 1.35], [2.0, 3.85, 0], [-2.0, 3.85, 0]] : [[2.0, 2.85, -1.35], [-2.0, 2.85, -1.35], [-2.0, 3.85, 0], [2.0, 3.85, 0]], 0.1, rc, beam); W.block(0, 3.78, 0, 4.1, 0.14, 0.2, beam, { r: 0.02 });
      });
      solid(colliders.circle({ x: w.x, z: w.y, r: 1.9, y0: y - 1, y1: y + 1.1, walk: true, wall: true, tag: "land:well" })); }
    yield;
    for (const h of v.houses) {
      const m = put(h.x, h.y, h.ry), y = at(h.x, h.y);
      set(m, (M) => house(M, m, h)), solid(colliders.box({ x: h.x, z: h.y, ry: h.ry, hw: h.w / 2, hd: h.d / 2, y0: y - 2, y1: y + h.h + 0.8, walk: true, wall: true, tag: "land:house" }));
      yield;
    }
    // --- stepping stones to every door, lamps, benches ---
    for (const [ax, az, bx, bz] of v.walks) { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 0.95)), ry = Math.atan2(bx - ax, bz - az); for (let k = 0; k <= n; k++) for (const s of [-0.5, 0.5]) { const x = ax + ((bx - ax) * k) / n + Math.cos(ry) * s * (1.0 + 0.14 * r()), z = az + ((bz - az) * k) / n - Math.sin(ry) * s * (1.0 + 0.14 * r()), j = Math.floor(r() * 3); stamp(`flag${j}`, put(x, z, ry + (r() - 0.5) * 0.3, 0.02), (M) => M("plain").block(0, -0.12, 0, [0.92, 0.8, 0.86][j], 0.18, [0.84, 0.9, 0.72][j], [STONE, LIGHT, DEEP][j], { r: 0.05 })); } }
    for (const l of v.lamps) B.lamppost(put(l.x, l.y)), solid(colliders.circle({ x: l.x, z: l.y, r: 0.2, y0: at(l.x, l.y) - 1, y1: at(l.x, l.y) + 4, tag: "land:lamp" }));
    for (const o of v.benches) B.bench(shift(here, o.x - v.x, 0.14, o.y - v.y, o.ry));
    v.stalls.forEach((o, i) => { const m = put(o.x, o.y, o.ry), y = at(o.x, o.y); set(m, B.boothOf({ w: 3.4, d: 2.7, h: 3.5, seed: i * 7 + ((v.x | 0) % 40) })), B.awning(m, 3.9, 3.3, 2.75, 3.5, [CLOTHS[Math.floor(o.tint * 4)], "#fbf4e2"], { z: 0.25, n: 7 }), solid(colliders.box({ x: o.x, z: o.y, ry: o.ry, hw: 1.7, hd: 1.3, y0: y - 1, y1: y + 1.1, walk: false, wall: true, tag: "land:stall" })); });
    yield;
    // --- gardens and paddocks: split rails, rows of green ---
    set(here, (M) => {
      const W = M("wood"), rail = (a, b, gate) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 1.9)), p = (k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]; for (let k = 0; k <= n; k++) { const [x, z] = p(k); stamp("post", put(x, z, r() * 0.4), (M2) => M2("wood").block(0, -0.4, 0, 0.15, 1.5, 0.15, OAK, { r: 0.03 })); if (k === n || (gate && k === n >> 1)) continue; const [x1, z1] = p(k + 1); for (const h of [0.42, 0.82]) plank(W, P3(x, z, h + (r() - 0.5) * 0.06), P3(x1, z1, h + (r() - 0.5) * 0.06), 0.12, 0.07, OAK); } };
      for (const f of v.fences) {
        if (f.run) { rail([f.run[0], f.run[1]], [f.run[2], f.run[3]]); continue; }
        const c = Math.cos(f.ry), s = Math.sin(f.ry), at2 = (u, w) => [f.x + u * c - w * s, f.y + u * s + w * c], C = [at2(-f.w / 2, -f.d / 2), at2(f.w / 2, -f.d / 2), at2(f.w / 2, f.d / 2), at2(-f.w / 2, f.d / 2)];
        for (let k = 0; k < 4; k++) rail(C[k], C[(k + 1) % 4], k === 2);
        for (let j = 0; j < 4; j++) { const w = -f.d / 2 + 1.2 + (j * (f.d - 2.4)) / 3; for (let i = 0; i < 6; i++) { const [x, z] = at2(-f.w / 2 + 1.4 + (i * (f.w - 2.8)) / 5, w), [px, py, pz] = P3(x, z); M("goods").take(new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2).scale(0.95, 0.16, 0.42), "#5a4028", new THREE.Matrix4().makeRotationY(-f.ry).setPosition(px, py - 0.03, pz)); if (j % 2) for (let q = 0; q < 2; q++) B.flowers(here, px + (q - 0.5) * 0.7 * c, py + 0.08, pz + (q - 0.5) * 0.7 * s, 1.1 + r() * 0.4, j + i, r() * 6); else for (let q = 0; q < 2; q++) stamp("cabbage", shift(here, px + (q - 0.5) * 0.8 * c, py + 0.06, pz + (q - 0.5) * 0.8 * s, r() * 6, 0.8 + r() * 0.5), (M2) => { for (let e = 0; e < 11; e++) { const a = e * 2.4, d = 0.05 + e * 0.017; B.spray(M2("leaf"), Math.cos(a) * d, 0.2 - e * 0.012, Math.sin(a) * d, [Math.cos(a) * (0.2 + e * 0.12), 1, Math.sin(a) * (0.2 + e * 0.12)], 0.34 + e * 0.012, leaves[e % 3], 1.1 - e * 0.03); } }, { cast: false }); } }
      }
    });
    for (const o of v.props) stamp(o.k, put(o.x, o.y, o.r), o.k === "barrel" ? (M) => {
      M("wood").lathe(0, 0, 0, [[0, 0.86], [0.27, 0.86], [0.29, 0.92], [0.31, 0.92], [0.37, 0.62, 1], [0.385, 0.46, 1], [0.37, 0.3, 1], [0.31, 0]], { seg: 18, color: OAK }); for (const y of [0.12, 0.32, 0.6, 0.8]) M("metal").lathe(0, y, 0, [[y < 0.2 || y > 0.7 ? 0.345 : 0.385, 0.05], [y < 0.2 || y > 0.7 ? 0.35 : 0.39, 0]], { seg: 18, color: "#5d6664" });
    } : (M) => { const W = M("wood"); W.block(0, 0.02, 0, 0.64, 0.62, 0.64, OAK, { r: 0.01, bottom: true }); for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a); for (const y of [0, 0.58]) W.block(s * 0.33, y, c * 0.33, 0.7, 0.1, 0.05, DARK, { ry: a, r: 0.01, bottom: true }); for (const e of [-1, 1]) W.block(s * 0.33 + c * e * 0.3, 0.05, c * 0.33 - s * e * 0.3, 0.09, 0.55, 0.05, DARK, { ry: a, r: 0.01 }); } });
    yield;
    B.finish(), group.add(g);
    return { group: g, colliders: cols, update: B.update, dispose: B.dispose };
  }
  return { build };
}
