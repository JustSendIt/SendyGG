// The Citadel, built (realm/citadel/art.js asks for it; the plan is realm/citadel/land.js citadelPlan, and its solids are
// what you bump into): cut limestone walls with their buttresses and battlements, round towers under slate and gilt, four
// gatehouses, the Send Flame in its crown of gilt ribs over four columns, the market street under a vault of iron and
// glass, the Hall of Legends across the north avenue, the Shrine, the Sage's Garden, five great houses, and the guilds'
// timber pavilions. Its stone is the Colosseum's (colosseum/mason.js cuts it, surfaces.js weathers it).
//
//   const town = yield* townSteps({ plan, at, base, sun, low, night })         (a wall, a tower, a house a step: engine/breath.js inSteps)
//   town.group, town.update(dt, t), town.night(n)
//   town.steps [{ x, z, r, y }], town.posts [{ x, z, r, h }]     what else you stand on and bump into
import * as THREE from "three";
import { arch, entablature, mesher } from "../colosseum/mason.js";
import { bannerPicture, picture, statueOf } from "../colosseum/cloths.js";
import { CLOCK, fires, sailcloth } from "../colosseum/surfaces.js";
import { folkBake } from "../folk.js";
import { NOISE, fairDice } from "../../engine/land.js";
import { DARK, DEEP, GOLD, GREEN, IRON, LIGHT, MARBLE, OAK, PLASTER, SLATE, STONE, TAU, createBuilders, leaves, rnd } from "./builders.js";
import { AVENUE_HALF, WALL_H } from "/realm/citadel/land.js";
import { GATE_HALF, WALL_THICK } from "/realm/citadel/geo.js";

export function* townSteps({ plan, at, base, sun, mats, paving, low = false, night = 0 }) {
  const root = new THREE.Group(), [BX, BY, BZ] = base, steps = [], posts = [], trees = [], statues = [], hearth = [], pennants = [], banners = [[], []];
  root.name = "citadel-town", root.position.set(BX, BY, BZ);
  const B = createBuilders({ root, base, at, sun, low, mats });
  const { MAT, keep, add, put, pose, shift, set, stamp, cutL, along, round, face, tube, ball, jewel, finial, awning, win, col, brazier, flowers, spray, boothOf, shell, porch, hip, dome, doors, balustrade, frame, sconce, lamppost, bench, flames, marks, porchPosts, finishing } = B;

  // --- the walls ---
  const T = WALL_THICK / 2, H = WALL_H, merlon = (M) => { M("plain").block(0, 0, 0, 1.18, 0.92, 0.6, LIGHT, { r: 0.03 }), M("plain").block(0, 0.92, 0, 1.3, 0.1, 0.74, LIGHT, { r: 0.03, bottom: true }); };
  const MERLON = { reach: 80, far: (M) => { const g = new THREE.BoxGeometry(1.24, 1.02, 0.66).translate(0, 0.51, 0); M("plain").take(g, LIGHT), g.dispose(); } };
  for (const w of plan.walls) {
    yield;
    const [ax, az] = w.a, [bx, bz] = w.b, L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2, yaw0 = Math.atan2(-(bz - az), bx - ax);
    // (its face, +z, turned to the country outside)
    const outX = mx - BX, outZ = mz - BZ, yaw = Math.sin(yaw0) * outX + Math.cos(yaw0) * outZ > 0 ? yaw0 : yaw0 + Math.PI, y = Math.min(at(...w.a), at(...w.b)) - BY, m = pose(mx - BX, y, mz - BZ, yaw), n = Math.max(1, Math.round(L / 8.2)), step = L / n;
    set(m, (M) => {
      const A = M("ashlar"), P = M("plain");
      for (const s of [1, -1]) { // (outside, then the side that looks on the town)
        const flip = s > 0 ? (p) => p : (p) => [-p[0], p[1], -p[2]], one = mesher(), body = mesher();
        along(body, [[T, H - 0.75], [T, 1.55]], L, 0, { color: STONE, foot: 0, head: H }), along(body, cutL([[T + 0.13, 1.35], [T + 0.42, -0.4], [T + 0.42, -3]]), L, 0, { color: DEEP, foot: 0 });
        along(one, cutL([[T - 0.4, H], [T - 0.4, H + (s > 0 ? 1.0 : 0.95)], [T + 0.24, H + (s > 0 ? 1.0 : 0.95), 0.02], [T + 0.24, H - 0.3, 0], [T + 0.32, H - 0.32, 0.015], [T + 0.32, H - 0.48, 0.015], [T + 0.12, H - 0.62], [T, H - 0.75]]), L, 0, { color: LIGHT });
        along(one, cutL([[T, 1.55], [T + 0.17, 1.52, 0.015], [T + 0.17, 1.37, 0.015], [T + 0.13, 1.35]]), L, 0, { color: LIGHT });
        const r = s > 0 ? null : new THREE.Matrix4().makeRotationY(Math.PI);
        for (const [to, g] of [[A, body.geo()], [P, one.geo()]]) to.take(g, null, r), g.dispose();
        for (let i = 0; i <= n; i++) { const b = flip([(-L / 2 + i * step) * s, 0, T]); if (i % n || L > 30) A.block(b[0], -1, b[2] * 1, 1.15, H - 0.0, 0.92, STONE, { r: 0.03, v0: 0.2 }), P.block(b[0], H - 1.0, b[2], 1.3, 0.22, 1.08, LIGHT, { r: 0.03, bottom: true }); }
      }
      P.quad([-L / 2, H + 0.02, T - 0.3], [L / 2, H + 0.02, T - 0.3], [L / 2, H + 0.02, -T + 0.3], [-L / 2, H + 0.02, -T + 0.3], [0, 1, 0], STONE);
    });
    for (let x = -L / 2 + 1.1; x < L / 2 - 0.5; x += 2.15) stamp("merlon", shift(m, x, H + 0.98, T - 0.08), merlon, MERLON);
    if (!low) for (let x = -L / 2 + 0.6; x < L / 2 - 0.3; x += 0.92) stamp("corbel", shift(m, x, H - 1.12, T + 0.1), (M) => M("plain").block(0, 0, 0, 0.3, 0.5, 0.34, LIGHT, { r: 0.05, bottom: true }), { cast: false, reach: 90 });
    for (let i = 0; i < n; i++) {
      const x = -L / 2 + (i + 0.5) * step;
      win(m, x, 3.2, T, 0, 0.34, 1.9), win(m, -x, 3.0, -T, Math.PI, 1.05, 2.3);
      if (i % 2) stamp("walllamp", shift(m, x + step / 2, 4.3, -T - 0.5, Math.PI), (M) => { // a lantern on its bracket
        const I = M("iron"); I.block(0, -0.3, 0, 0.12, 0.6, 0.06, GREEN, { r: 0.01, bottom: true }), tube(I, [[0, -0.2, 0], [0, -0.1, 0.24], [0, 0.18, 0.44], [0, 0.3, 0.62]], 0.03, GREEN), I.lathe(0, -0.3, 0.62, [[0.02, 0.62], [0.2, 0.46, 1], [0.21, 0.42]], { seg: 8, color: GREEN }), I.lathe(0, -0.36, 0.62, [[0.15, 0.08], [0.09, 0]], { seg: 8, color: GREEN }), M("lamp").lathe(0, -0.28, 0.62, [[0.17, 0.4], [0.13, 0]], { seg: 8 });
      }, { cast: false });
    }
  }

  // --- the towers, and the gate towers a little less ---
  const towerOf = (r, h) => (M) => {
    const A = M("ashlar"), P = M("plain"), seg = low ? 18 : 36, n = Math.round((r * TAU) / 2.05), o = { seg };
    const body = [[r, h - 1.5], [r, h * 0.56 + 0.2]], lower = [[r, h * 0.56 - 0.12], [r, 2.0]], foot = cutL([[r + 0.14, 1.75], [r + 0.62, -0.4], [r + 0.62, -3]]);
    for (const p of [body, lower, foot]) (p.r = r), A.lathe(0, 0, 0, p, { ...o, color: p === foot ? DEEP : STONE });
    const ring = (y, k = 1) => { const p = cutL([[r, y + 0.3 * k], [r + 0.22 * k, y + 0.24 * k, 0.02], [r + 0.22 * k, y + 0.06 * k, 0.02], [r, y]]); (p.r = r), P.lathe(0, 0, 0, p, { ...o, color: LIGHT }); };
    ring(h * 0.56 - 0.12), ring(1.75, 1.0);
    // its head stands out on corbels
    const R = r + 0.62, head = cutL([[R - 0.55, h + 0.02], [R - 0.55, h + 1.02], [R, h + 1.02, 0.02], [R, h - 0.55, 0.02], [R + 0.1, h - 0.6, 0.02], [R + 0.1, h - 0.78, 0.02], [R - 0.12, h - 0.86], [r, h - 1.5]]);
    (head.r = R), P.lathe(0, 0, 0, head, { ...o, color: LIGHT }), P.lathe(0, 0, 0, [[0, h + 0.03], [R - 0.5, h + 0.03]], { ...o, color: STONE });
    for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * TAU; P.block(Math.sin(a) * (r + 0.24), h - 1.42, Math.cos(a) * (r + 0.24), 0.3, 0.6, 0.62, LIGHT, { ry: a, r: 0.05, bottom: true }); }
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; P.block(Math.sin(a) * (R - 0.27), h + 1.0, Math.cos(a) * (R - 0.27), 1.1, 0.85, 0.56, LIGHT, { ry: a, r: 0.03 }), P.block(Math.sin(a) * (R - 0.27), h + 1.85, Math.cos(a) * (R - 0.27), 1.22, 0.1, 0.7, LIGHT, { ry: a, r: 0.03, bottom: true }); }
    // the lantern room, its roof of slates swept out at the eave, a gilt finial with a crystal
    const q = r * 0.72, y0 = h, y1 = h + 3.1, drum = [[q, y1 - 0.4], [q, y0]], top = y1 + r * 2.15 + 1.2;
    (drum.r = q), A.lathe(0, 0, 0, drum, { ...o, color: STONE });
    const eave = cutL([[q + 0.2, y1 + 0.06], [q + 0.52, y1 + 0.02, 0.02], [q + 0.52, y1 - 0.12, 0.02], [q + 0.24, y1 - 0.24], [q, y1 - 0.42]]); (eave.r = q), P.lathe(0, 0, 0, eave, { ...o, color: LIGHT });
    const roof = []; for (let i = 0; i <= 8; i++) { const t = i / 8; roof.push([0.1 + (q + 0.72 - 0.1) * (0.8 * t + 0.2 * t ** 5), top - (top - y1 - 0.02) * t, 1]); } (roof[0][2] = 0), (roof[8][2] = 0), (roof.r = q);
    M("slate").lathe(0, 0, 0, roof, { ...o, color: SLATE });
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * TAU; tube(M("gold"), roof.filter((_, j) => j % 2 === 0).map(([x, y]) => [Math.sin(a) * (x + 0.02), y + 0.02, Math.cos(a) * (x + 0.02)]), 0.05, GOLD, 10, 5); }
    finial(M, 0, top - 0.25, 0, 1.0), jewel(M, 0, top + 0.95, 0, 0.42);
  };
  const tower = (x, z, r, h) => {
    const m = put(x, z, Math.atan2(x - BX, z - BZ));
    stamp(`tower${r}`, m, towerOf(r, h));
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + Math.PI / 4; win(m, Math.sin(a) * (r - 0.03), h * 0.56 + 1.1, Math.cos(a) * (r - 0.03), a, 0.8, 1.9), k % 2 && win(m, Math.sin(a) * (r - 0.03), 3.4, Math.cos(a) * (r - 0.03), a, 0.34, 1.9); }
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; win(m, Math.sin(a) * (r * 0.72 - 0.03), h + 0.75, Math.cos(a) * (r * 0.72 - 0.03), a, 0.8, 1.6); }
    pennants.push(shift(m, 0, h + 3.1 + r * 2.15 + 1.2 + 2.0, 0));
  };
  for (const t of plan.towers) tower(t.x, t.y, t.r, t.h);
  yield;

  // --- the gatehouses: the way in under one great arch, the portcullis up, the Send mark in gilt over the key ---
  for (const gh of plan.gatehouses) {
    yield;
    for (const [x, z] of gh.towers) tower(x, z, 3.2, 12.5);
    const m = put(gh.x, gh.y, (-gh.dir * Math.PI) / 180 + Math.PI), D = WALL_THICK + 1, half = GATE_HALF, R = half - 0.45, sp = 3.5, top = 11.0; // (+z: the country)
    set(m, (M) => {
      const A = M("ashlar"), P = M("plain"), w = half + 0.5;
      const s = new THREE.Shape(); s.moveTo(-w, -1), s.lineTo(-R, -1), s.lineTo(-R, sp), s.absarc(0, sp, R, Math.PI, 0, true), s.lineTo(R, -1), s.lineTo(w, -1), s.lineTo(w, top), s.lineTo(-w, top), s.lineTo(-w, -1);
      for (const f of [1, -1]) { const g = mesher(); g.plate(s, D / 2, STONE, { curve: 24, head: top }); const q = g.geo(); A.take(q, null, f > 0 ? null : new THREE.Matrix4().makeRotationY(Math.PI)), q.dispose(); }
      const g = mesher(); arch(g, R, sp, { ring: 0.72, deep: D, n: 23, out: 0.1, color: LIGHT, inner: DEEP, low, y0: -1, dark: 0.75 });
      const back = mesher(); arch(back, R, sp, { ring: 0.72, deep: 0.02, n: 23, out: 0.1, color: LIGHT, inner: DEEP, low, y0: -1 });
      for (const [q, r, z] of [[g.geo(), 0, D / 2], [back.geo(), Math.PI, -D / 2]]) P.take(q, null, new THREE.Matrix4().makeRotationY(r).setPosition(0, 0, z)), q.dispose();
      round(P, entablature(top, 1.15, 0.75), w * 2, D, { color: LIGHT });
      P.block(0, top + 1.12, 0, w * 2 - 0.1, 0.5, D - 0.2, STONE, { r: 0.03 });
      // the raised portcullis: its teeth show under the arch
      const I = M("metal"); for (let x = -R + 0.5; x < R - 0.2; x += 0.72) { const y = sp + Math.sqrt(Math.max(0, R * R - x * x)); I.block(x, y - 1.15, 0, 0.11, 1.4, 0.11, "#4c5352", { r: 0.01, bottom: true }), I.take(new THREE.ConeGeometry(0.09, 0.3, 4).rotateX(Math.PI), "#6d7573", new THREE.Matrix4().makeTranslation(x, y - 1.3, 0)); }
      // the mark in its wreath
      for (const f of [1, -1]) { const d = mesher(); d.lathe(0, 0, 0, [[0, 0.2, 0], [0.86, 0.18, 1], [0.95, 0.26, 1], [1.12, 0.26, 1], [1.24, 0.12, 1], [1.26, 0]], { seg: 40, color: GOLD }); const q = d.geo(); M("gold").take(q, null, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, f > 0 ? 0 : Math.PI, 0, "YXZ")).setPosition(0, top + 1.55, f * (D / 2 + 0.1))), q.dispose(); P.block(0, top + 0.4, f * (D / 2 - 0.25), 3.1, 2.5, 0.6, LIGHT, { r: 0.05, bottom: true }); }
    });
    for (let x = -half + 0.1; x <= half; x += 1.9) if (Math.abs(x) > 1.7) for (const f of [1, -1]) stamp("merlon", shift(m, x, top + 1.6, f * (D / 2 - 0.35)), merlon, MERLON);
    for (const f of [1, -1]) { marks.push([shift(m, 0, top + 1.55, f * (D / 2 + 0.31), f > 0 ? 0 : Math.PI), 1.55]); }
    for (const [x, z] of gh.towers) for (const f of [1, -1]) { // a banner down each tower, either face, a fire at its foot
      const p = new THREE.Vector3(x - BX, 0, z - BZ), d = new THREE.Vector3(0, 0, f).transformDirection(m), y = at(x, z) - BY, yaw = Math.atan2(d.x, d.z);
      banners[f > 0 ? 0 : 1].push(pose(p.x + d.x * 3.45, y + 10.6, p.z + d.z * 3.45, yaw, 1.7, 2.1, 1.7));
      brazier(pose(p.x + d.x * 4.6, y, p.z + d.z * 4.6, yaw), 0, 0, 0, 1.25), posts.push({ x: x + d.x * 4.6, z: z + d.z * 4.6, r: 0.5, h: 1.6 });
    }
  }

  yield;
  // --- the Send Flame: a dais of three steps, its floor inlaid; four great columns; the crown ---
  {
    const f = plan.flame, m = put(f.x, f.y), y0 = 0.72;
    for (const [r, y] of [[f.r, 0.24], [f.r - 0.75, 0.48], [f.r - 1.5, y0]]) steps.push({ x: f.x, z: f.y, r, y: at(f.x, f.y) + y });
    set(m, (M) => {
      const Q = M("marble"), P = M("plain"), seg = low ? 48 : 96, G = M("gold");
      for (const [r, y] of [[f.r, 0], [f.r - 0.75, 0.24], [f.r - 1.5, 0.48]]) { const p = cutL([[r - 0.8, y + 0.24], [r, y + 0.24, 0.02], [r, y + 0.16, 0], [r - 0.05, y + 0.14], [r - 0.05, y - (y ? 0 : 1)]]); (p.r = r), P.lathe(0, 0, 0, p, { seg, color: LIGHT }); }
      const r1 = f.r - 1.5, bands = [[0, 3.1, MARBLE], [3.1, 3.4, GREEN], [3.4, 5.6, "#d9c9a6"], [5.6, 5.85, GREEN], [5.85, 9.6, MARBLE], [9.6, 9.95, GREEN], [9.95, r1 - 0.7, "#d9c9a6"]];
      for (const [a, b, c] of bands) { const p = [[a, y0 + 0.004, 0], [b, y0 + 0.004, 0]]; (p.r = (a + b) / 2), Q.lathe(0, 0, 0, p, { seg, color: c }); }
      for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, l = k % 2 ? 4.7 : 5.5, w = k % 2 ? 0.16 : 0.24, c = Math.cos(a), s = Math.sin(a), p = (d, e) => [s * d + c * e, y0 + 0.012, c * d - s * e]; Q.quad(p(1.2, 0), p(3.0, -w), p(l, 0), p(3.0, w), [0, 1, 0], k % 2 ? GREEN : "#b98c3c"); }
      for (const r of [3.25, 5.72, 9.78]) G.lathe(0, y0, 0, [[r - 0.03, 0.02], [r + 0.03, 0.02, 0], [r + 0.04, 0]], { seg, color: GOLD });
      // the ring they carry
      const p = entablature(24.6, 2.6, 0.9).map(([o, y, k]) => [9.1 + o, y, k]), i = entablature(24.6, 2.6, 0.7).map(([o, y, k]) => [6.9 - o, y, k]).reverse();
      (p.r = 9), (i.r = 7), P.lathe(0, 0, 0, p, { seg, color: LIGHT }), P.lathe(0, 0, 0, i, { seg, color: LIGHT }), P.lathe(0, 0, 0, [[6.5, 24.6], [9.0, 24.6]], { seg, color: STONE }), P.lathe(0, 0, 0, [[9.1, 22.0], [6.9, 22.0]], { seg, color: STONE });
      for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU; G.lathe(Math.sin(a) * 9.28, 0, Math.cos(a) * 9.28, [[0, 23.36], [0.2, 23.24, 1], [0.24, 23.06, 1], [0.2, 22.88, 1], [0, 22.76]], { seg: 8, color: GOLD }); }
      // the bowl it burns in, held by four arms
      G.lathe(0, 21.9, 0, [[0, 0.7], [2.3, 0.86], [2.95, 1.3], [3.15, 1.26, 1], [3.1, 1.1, 1], [2.5, 0.5, 1], [1.3, 0.05, 1], [0.5, -0.35, 1], [0.34, -0.8, 1], [0.55, -1.05, 1], [0.3, -1.35, 1], [0, -1.6]], { seg: 48, color: "#d6a94f" });
      for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, c = Math.cos(a), s = Math.sin(a), at2 = (r, y) => [s * r, y, c * r]; tube(G, [at2(7.2, 23.4), at2(5.8, 22.4), at2(4.3, 21.9), at2(2.9, 22.4)], 0.13, GOLD, 16, 8); }
      // the crown: eight gilt ribs drawn in to the finial, two hoops, a crystal at every rib's foot
      const rib = [[8.0, 24.6], [8.5, 27.2], [8.0, 30.4], [6.1, 33.6], [3.2, 35.9], [0.9, 37.4]];
      for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * TAU; tube(G, rib.map(([r, y]) => [Math.sin(a) * r, y, Math.cos(a) * r]), 0.2, GOLD, 30, 8), jewel(M, Math.sin(a) * 8.0, 24.6, Math.cos(a) * 8.0, 0.62); for (const [r, y] of rib.slice(1, 5)) ball(G, Math.sin(a) * (r + 0.12), y, Math.cos(a) * (r + 0.12), 0.3, "#f0d48a", 10); }
      for (const [r, y] of [[8.35, 28.6], [6.1, 33.6], [3.2, 35.9]]) G.take(new THREE.TorusGeometry(r, 0.12, 8, low ? 40 : 72).rotateX(Math.PI / 2), GOLD, new THREE.Matrix4().makeTranslation(0, y, 0));
      G.lathe(0, 37.0, 0, [[0.2, 1.3], [0.8, 1.0, 1], [1.05, 0.55, 1], [0.8, 0.1, 1], [0.4, 0]], { seg: 24, color: GOLD }), jewel(M, 0, 38.1, 0, 1.25, "#dcffd0");
    });
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180, x = Math.sin(a) * f.col, z = -Math.cos(a) * f.col;
      stamp("pedestal", shift(m, x, y0, z, Math.PI / 4), (M) => {
        const P = M("plain"), box = (w, y, h, r = 0.03) => P.block(0, y, 0, w, h, w, LIGHT, { r, bottom: true });
        box(2.5, 0, 0.3), box(2.32, 0.3, 0.16), box(2.02, 0.46, 1.9, 0.02), box(2.2, 2.36, 0.12), box(2.44, 2.48, 0.2), box(2.24, 2.68, 0.14);
        for (let k = 0; k < 4; k++) { const c = Math.cos((k * Math.PI) / 2), s = Math.sin((k * Math.PI) / 2), t = (u, y, d) => [u * c + d * s, y, -u * s + d * c]; M("gold").take(new THREE.TorusGeometry(0.5, 0.05, 6, 28), GOLD, new THREE.Matrix4().makeRotationY((k * Math.PI) / 2).setPosition(...t(0, 1.4, 1.03))), ball(M("gold"), ...t(0, 1.4, 1.02), 0.2, GOLD); }
      });
      col(m, "corinthian", x, y0 + 2.82, z, 18.48, 0.82, MARBLE);
      for (const s of [-1, 1]) { const b = a + s * 0.36, px = Math.sin(b) * 10.7, pz = -Math.cos(b) * 10.7; brazier(m, px, y0 - 0.01, pz, 1.15), posts.push({ x: f.x + px, z: f.y + pz, r: 0.45, h: 2.2 }); }
    }
  }

  yield;
  // --- the market street: iron columns, ribs and a vault of glass over the east avenue ---
  {
    const roof = plan.market.find((o) => o.roof).roof, [x0, x1, half, h] = roof, z0 = BZ, m = pose((x0 + x1) / 2 - BX, 0, z0 - BZ), L = x1 - x0, nz = low ? 12 : 20, rise = 6.6, y0 = h - 0.05, a2 = half - 0.8, at2 = (t) => [-Math.cos(t * Math.PI) * a2, y0 + 0.55 + Math.sin(t * Math.PI) * rise];
    for (const o of plan.market) if (o.post) stamp("marketpost", put(o.post[0], o.post[1]), (M) => {
      const I = M("iron"), G = M("gold");
      I.lathe(0, 0, 0, [[0.13, h - 0.6], [0.15, 1.7, 1], [0.19, 1.6, 1], [0.2, 1.3, 1], [0.24, 1.2], [0.24, 0.5], [0.33, 0.42, 1], [0.36, 0.2, 1], [0.38, 0]], { seg: 16, color: IRON });
      for (const y of [1.55, 3.6, h - 1.1]) G.lathe(0, y, 0, [[0.15, 0.12], [0.21, 0.08, 1], [0.21, 0.03, 1], [0.15, 0]], { seg: 16, color: GOLD });
      G.lathe(0, h - 0.95, 0, [[0.42, 0.5], [0.4, 0.42, 1], [0.24, 0.2, 1], [0.15, 0]], { seg: 16, color: GOLD }), I.block(0, h - 0.46, 0, 0.9, 0.16, 0.9, IRON, { r: 0.02, bottom: true });
    });
    const nx = Math.round(L / 2.16), rib = (x, big, M) => {
      const I = M("iron"), w = big ? 0.2 : 0.075, d = big ? 0.42 : 0.14;
      for (let j = 0; j < nz; j++) { const [za, ya] = at2(j / nz), [zb, yb] = at2((j + 1) / nz), l = Math.hypot(zb - za, yb - ya), n = [0, (zb - za) / l, -(yb - ya) / l], c = (p, s, e) => [p[2] + s * w / 2, p[1] + n[1] * e, p[0] + n[2] * e]; const A = [za, ya, x], B = [zb, yb, x];
        for (const s of [-1, 1]) I.quad(c(A, s, -d), c(B, s, -d), c(B, s, 0.03), c(A, s, 0.03), [s, 0, 0], IRON);
        for (const [e, k] of [[-d, -1], [0.03, 1]]) I.quad(c(A, -1, e), c(A, 1, e), c(B, 1, e), c(B, -1, e), [0, n[1] * k, n[2] * k], IRON); }
    };
    const vault = (M) => {
      for (let i = 0; i <= nx; i++) { const x = -L / 2 + (i / nx) * L; rib(x, i % 5 === 0, M); }
      const I = M("iron"), g = M("glass");
      for (let j = 0; j <= nz; j += 1) { const [z, y] = at2(j / nz); if (j % 2 === 0 || j === nz) I.block(0, y - 0.05, z, L, 0.07, 0.07, IRON, { r: 0.006, bottom: true }); }
      for (let j = 0; j < nz; j++) { const [za, ya] = at2(j / nz), [zb, yb] = at2((j + 1) / nz), l = Math.hypot(zb - za, yb - ya), n = [0, (zb - za) / l, -(yb - ya) / l]; g.quad([-L / 2, ya, za], [L / 2, ya, za], [L / 2, yb, zb], [-L / 2, yb, zb], n, j % 4 === 1 ? "#bfe8d2" : "#e6f6f0"); }
      // the beams down both sides, a frieze of rings between their rails, crystal along the crest
      for (const s of [-1, 1]) { const z = s * a2; I.block(0, y0 - 0.02, z, L + 0.3, 0.12, 0.34, IRON, { r: 0.015, bottom: true }), I.block(0, y0 + 0.5, z, L + 0.3, 0.1, 0.3, IRON, { r: 0.015, bottom: true }); for (let x = -L / 2 + 0.3; x < L / 2; x += 0.6) I.take(new THREE.TorusGeometry(0.17, 0.028, 5, low ? 8 : 14), x % 1.2 < 0.6 ? GOLD : IRON, new THREE.Matrix4().makeTranslation(x, y0 + 0.3, z)); }
      I.block(0, y0 + 0.55 + rise, 0, L, 0.2, 0.26, IRON, { r: 0.02, bottom: true });
      for (let i = 0; i <= nx; i += 5) finial(M, -L / 2 + (i / nx) * L, y0 + 0.75 + rise, 0, 0.75);
      // both ends: a fan of glass, open below for the street
      for (const s of [-1, 1]) {
        const x = (s * L) / 2, r2 = 0.55; let last = null;
        for (let j = 0; j <= nz; j++) { const [z, y] = at2(j / nz), i = [z * r2, y0 + 0.55 + (y - y0 - 0.55) * r2]; if (last) g.quad([x, last[0][1], last[0][0]], [x, y, z], [x, i[1], i[0]], [x, last[1][1], last[1][0]], [s, 0, 0], j % 2 ? "#ffe2a4" : "#c9f0dc"); if (j % 2 === 0) tube(I, [[x, y, z], [x, (y + i[1]) / 2, (z + i[0]) / 2], [x, i[1], i[0]]], 0.045, IRON, 2, 4); last = [[z, y], i]; }
        tube(I, Array.from({ length: 13 }, (_, k) => { const t = k / 12, [z, y] = at2(t); return [x, y0 + 0.55 + (y - y0 - 0.55) * r2, z * r2]; }), 0.07, IRON, 28, 6);
        I.block(x, y0 + 0.5, 0, 0.16, 0.12, a2 * 2, IRON, { r: 0.015, bottom: true });
      }
    };
    set(m, vault);
    for (let i = 1; i < nx; i += 5) stamp("hanglamp", shift(m, -L / 2 + ((i + 1.5) / nx) * L, y0 + 0.55 + rise - 0.4, 0), (M) => { const I = M("iron"); I.lathe(0, -3.4, 0, [[0.012, 3.4], [0.012, 0.6]], { seg: 5, color: GREEN }), I.lathe(0, -3.4, 0, [[0.03, 0.72], [0.36, 0.52, 1], [0.38, 0.47]], { seg: 6, color: GREEN }), I.lathe(0, -3.5, 0, [[0.27, 0.1], [0.1, 0]], { seg: 6, color: GREEN }), M("lamp").lathe(0, -3.4, 0, [[0.3, 0.48], [0.23, 0]], { seg: 6 }); }, { cast: false });
  }

  // --- a stall or a guild's pavilion: turned posts, a paneled counter, shelves of what it sells, a striped awning ---
  for (const [i, o] of plan.stalls.entries()) { yield; const m = put(o.x, o.y, o.ry); set(m, boothOf({ w: o.w, d: o.d, h: o.h, seed: i + 3 })), awning(m, o.w + 0.9, o.d + 1.5, o.h - 0.9, o.h + 0.6, [o.color, "#fbf4e2"], { z: 0.3, n: 14 }); }
  for (const [i, o] of plan.booths.entries()) {
    yield;
    const m = put(o.x, o.y, o.ry);
    set(m, (M) => {
      boothOf({ w: o.w, d: o.d, h: o.h - 0.7, seed: i + 21, guild: true })(M);
      // the guild's sign, over its front: a gilt ring, the enamel in its color, what it teaches
      const G = M("gold"), y = o.h + 1.0, z = o.d / 2 + 0.3;
      M("wood").block(0, o.h - 1.2, z - 0.25, 0.16, 1.4, 0.16, DARK, { r: 0.02 });
      for (const [r, c, e, n] of [[1.0, GOLD, 0.0, "gold"], [0.84, o.color, 0.075, "marble"]]) { const q = new THREE.CylinderGeometry(r, r, 0.14, 40).rotateX(Math.PI / 2); M(n).take(q, c, new THREE.Matrix4().makeTranslation(0, y, z + e)), q.dispose(); }
      G.take(new THREE.TorusGeometry(0.98, 0.09, 8, 44), GOLD, new THREE.Matrix4().makeTranslation(0, y, z + 0.08)), emblem(G, o.emblem, y, z + 0.2);
    });
    awning(m, o.w + 0.9, o.d + 1.3, o.h - 1.3, o.h + 0.15, [o.color, "#fbf4e2"], { z: 0.2, n: 11 });
  }
  /** What a guild teaches, in relief. */
  function emblem(G, kind, y, z) {
    const c = "#fff0c4", b = (x, y2, w, h, d = 0.08, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); G.take(g, c, new THREE.Matrix4().makeRotationZ(rz).setPosition(x, y + y2, z)), g.dispose(); }, t = (g, x = 0, y2 = 0) => { G.take(g, c, new THREE.Matrix4().makeTranslation(x, y + y2, z)), g.dispose(); };
    if (kind === "sword") b(0, 0.12, 0.12, 0.84), b(0, -0.28, 0.46, 0.09), b(0, -0.45, 0.09, 0.26);
    else if (kind === "shield") { const s = new THREE.Shape(); s.moveTo(-0.38, 0.42), s.lineTo(0.38, 0.42), s.lineTo(0.38, -0.02), s.quadraticCurveTo(0.34, -0.36, 0, -0.52), s.quadraticCurveTo(-0.34, -0.36, -0.38, -0.02), t(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 })); }
    else if (kind === "heart") { const s = new THREE.Shape(); s.moveTo(0, -0.45), s.bezierCurveTo(-0.75, 0.05, -0.4, 0.62, 0, 0.24), s.bezierCurveTo(0.4, 0.62, 0.75, 0.05, 0, -0.45), t(new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 })); }
    else if (kind === "orb") t(new THREE.SphereGeometry(0.34, 20, 14).scale(1, 1, 0.5)), t(new THREE.TorusGeometry(0.52, 0.035, 6, 32).rotateX(1.1));
    else if (kind === "gem") t(new THREE.OctahedronGeometry(0.44, 0).scale(1, 1.1, 0.4));
    else if (kind === "cube") t(new THREE.BoxGeometry(0.5, 0.5, 0.5).rotateY(Math.PI / 4).rotateX(0.6).scale(1, 1, 0.4));
    else if (kind === "leaf") { const s = new THREE.Shape(); s.moveTo(0, -0.5), s.quadraticCurveTo(-0.5, 0, 0, 0.52), s.quadraticCurveTo(0.5, 0, 0, -0.5), t(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).rotateZ(-0.5)); }
    else if (kind === "fish") { const s = new THREE.Shape(); s.moveTo(0.5, 0), s.quadraticCurveTo(0.1, 0.36, -0.24, 0.04), s.lineTo(-0.52, 0.24), s.lineTo(-0.44, 0), s.lineTo(-0.52, -0.24), s.lineTo(-0.24, -0.04), s.quadraticCurveTo(0.1, -0.36, 0.5, 0), t(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 })); }
    else if (kind === "coin") t(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 30).rotateX(Math.PI / 2)), t(new THREE.TorusGeometry(0.33, 0.03, 6, 28)), b(0, 0, 0.08, 0.4, 0.2);
    else if (kind === "eye") t(new THREE.TorusGeometry(0.4, 0.05, 8, 32).scale(1.25, 0.66, 1)), t(new THREE.SphereGeometry(0.17, 16, 10));
    else if (kind === "arch") t(new THREE.TorusGeometry(0.4, 0.09, 8, 20, Math.PI), 0, -0.12), b(-0.4, -0.28, 0.18, 0.34), b(0.4, -0.28, 0.18, 0.34);
    else b(0, 0.1, 0.62, 0.2), b(0, -0.12, 0.26, 0.26), b(0, -0.32, 0.5, 0.14), t(new THREE.ConeGeometry(0.1, 0.34, 10).rotateZ(Math.PI / 2), -0.44, 0.13);
  }

  // --- the great houses ---
  const HOUSES = {
    vault(M, m, o) { // the Vault: a strongroom of a house; four plain columns, a low gilt dome
      const { w, d, h } = o, z = d / 2;
      shell(M, w, d, h - 3.4), porch(M, m, { w: 11, z: z + 1.4, h: 6.1, n: 4, order: "tuscan", r: 0.5, dep: 1.4 }), doors(M, 3.0, 4.6, z);
      for (const e of [-1, 1]) win(m, e * 6.8, 2.6, z, 0, 1.2, 2.9);
      for (const e of [-1, 1]) for (const q of [-4.5, 0, 4.5]) win(m, e * w / 2, 2.6, q, (e * Math.PI) / 2, 1.2, 2.9);
      balustrade(M, w - 0.6, d - 0.6, h - 3.4), dome(M, 4.4, h - 3.4, { k: 0.72, drum: 1.5, mat: "gold", color: "#d9b155" });
    },
    exchange(M, m, o) { // the Exchange: six tall columns, a hall roofed in glass
      const { w, d, h } = o, z = d / 2;
      shell(M, w, d, h - 5.2), porch(M, m, { w: w - 0.6, z: z + 1.5, h: 7.4, n: 6, order: "corinthian", r: 0.46, dep: 1.5, gable: 0.2 }), doors(M, 3.0, 5.2, z);
      for (const e of [-1, 1]) for (const [q, y] of [[-5, 2.2], [0, 2.2], [5, 2.2], [-5, 6.0], [0, 6.0], [5, 6.0]]) win(m, (e * w) / 2, y, q, (e * Math.PI) / 2, 1.3, 2.6);
      for (const e of [-1, 1]) win(m, e * 4.6, 2.2, z, 0, 1.3, 3.0), win(m, e * 4.6, 6.0, z, 0, 1.3, 2.4);
      balustrade(M, w - 0.6, d - 0.6, h - 5.2), dome(M, 5.6, h - 5.2, { k: 0.78, drum: 1.3, glazed: true, n: 16 });
    },
    council(M, m, o) { // the Council Hall: scrolled columns all across, a copper dome gone green
      const { w, d, h } = o, z = d / 2;
      shell(M, w, d, h - 1.6), porch(M, m, { w: w - 1, z: z + 1.6, h: 6.0, n: 8, order: "ionic", r: 0.4, dep: 1.6, gable: 0.15 }), doors(M, 2.8, 4.6, z);
      for (const e of [-1, 1]) for (const q of [-5, -1.7, 1.7, 5]) win(m, (e * w) / 2, 2.6, q, (e * Math.PI) / 2, 1.2, 3.2);
      for (const e of [-1, 1]) for (const x of [3.6, 6.6]) win(m, e * x, 2.6, z, 0, 1.1, 2.7);
      balustrade(M, w - 0.6, d - 0.6, h - 1.6), dome(M, 5.4, h - 1.6, { k: 0.8, drum: 1.8, color: "#6fae96", n: 16 });
    },
    tavern(M, m, o) { // the Lantern Tavern: a stone ground floor, oak and plaster over it, a steep roof with its dormers
      const { w, d, h } = o, z = d / 2, y1 = 4.3, y2 = 7.6, W = M("wood");
      shell(M, w, d, y1, { corn: 0, quoins: true }), doors(M, 2.8, 3.7, z, "#6a4326");
      const w2 = w + 0.9, d2 = d + 0.9; W.block(0, y1 - 0.14, 0, w2 + 0.1, 0.34, d2 + 0.1, DARK, { r: 0.03, bottom: true });
      frame(M, w2, d2, y1 + 0.18, y2, { bays: (i, x, dep, yaw) => i % 2 === 0 && (win(m, x * Math.cos(yaw) + (dep / 2) * Math.sin(yaw), y1 + 1.0, -x * Math.sin(yaw) + (dep / 2) * Math.cos(yaw), yaw, 1.3, 1.45, false), true) });
      for (const e of [-1, 1]) win(m, e * 3.7, 1.5, z, 0, 1.6, 1.7, false), win(m, e * 6.6, 1.5, z, 0, 1.2, 1.7, false);
      for (const e of [-1, 1]) for (const q of [-4, 0, 4]) win(m, (e * w) / 2, 1.5, q, (e * Math.PI) / 2, 1.3, 1.7, false);
      const [rx, ry] = hip(M, w2, d2, y2 - 0.12, h - y2 + 1.4, { over: 0.75, ridge: 0.05, color: "#8a5f48" });
      for (const x of [-4.2, 0, 4.2]) { // dormers
        const zz = d2 / 2 - 1.1, yy = y2 + 0.55; M("plaster").block(x, yy, zz - 0.9, 1.7, 1.5, 2.6, PLASTER, { r: 0.02 }), win(m, x, yy + 0.16, zz + 0.4, 0, 1.0, 1.1, false);
        face(M("slate"), [[x - 1.15, yy + 1.4, zz - 2.2], [x - 1.15, yy + 1.4, zz + 0.65], [x, yy + 2.4, zz + 0.65], [x, yy + 2.4, zz - 2.2]], "#8a5f48"), face(M("slate"), [[x + 1.15, yy + 1.4, zz + 0.65], [x + 1.15, yy + 1.4, zz - 2.2], [x, yy + 2.4, zz - 2.2], [x, yy + 2.4, zz + 0.65]], "#8a5f48");
        const s = new THREE.Shape(); s.moveTo(x - 0.95, yy + 1.45), s.lineTo(x + 0.95, yy + 1.45), s.lineTo(x, yy + 2.3), M("plaster").plate(s, zz + 0.42, PLASTER);
      }
      for (const e of [-1, 1]) { M("ashlar").block(e * (rx + 1.6), ry - 3.2, -2.5, 1.3, 4.6, 1.1, DEEP, { r: 0.03 }), M("plain").block(e * (rx + 1.6), ry + 1.4, -2.5, 1.55, 0.24, 1.35, LIGHT, { r: 0.03, bottom: true }); for (const q of [-0.3, 0.3]) M("goods").lathe(e * (rx + 1.6) + q, ry + 1.6, -2.5, [[0.15, 0.6], [0.19, 0.55, 1], [0.2, 0]], { seg: 10, color: "#b0653f" }); }
      for (const e of [-1, 1]) sconce(shift(m, e * 2.2, 3.5, z + 0.1));
    },
    forge(M, m, o) { // the Forge: a hall of dark stone, three arches with the fire behind them, a great chimney
      const { w, d, h } = o, z = d / 2, y1 = 6.4;
      shell(M, w, d, y1, { color: "#bcae94", corn: 0.7 });
      const g = mesher(); arch(g, 1.7, 2.6, { ring: 0.46, deep: 0.05, n: 15, out: 0.14, color: LIGHT, inner: DEEP, low, y0: 0 }); const q = g.geo(); for (const x of [-4.6, 0, 4.6]) M("plain").take(q, null, new THREE.Matrix4().makeTranslation(x, 0, z)); q.dispose();
      for (const x of [-4.6, 0, 4.6]) { const s = new THREE.Shape(); s.moveTo(-1.7, 0), s.lineTo(1.7, 0), s.lineTo(1.7, 2.6), s.absarc(0, 2.6, 1.7, 0, Math.PI), s.lineTo(-1.7, 0); if (x) M("goods").plate(s, z + 0.03, "#17100c", { x0: x }), hearth.push(shift(m, x, 0, z + 0.06)); else { M("wood").plate(s, z + 0.03, "#5a3a22"); for (const e of [-1, 1]) for (const y of [0.7, 2.2]) M("metal").block(e * 0.95, y, z + 0.05, 1.4, 0.12, 0.05, "#5a5f5e", { r: 0.01 }); ball(M("gold"), 0.2, 1.4, z + 0.12, 0.08, GOLD); } }
      for (const e of [-1, 1]) for (const p of [-4.4, 0, 4.4]) win(m, (e * w) / 2, 2.6, p, (e * Math.PI) / 2, 1.2, 2.3);
      hip(M, w, d, y1 - 0.02, 3.4, { over: 0.5, ridge: 0.35, color: "#66706e" });
      M("ashlar").block(3.4, y1 - 1, -3.2, 3.0, h - y1 + 3.2, 2.6, "#a8987c", { r: 0.04 }), M("plain").block(3.4, h + 2.2, -3.2, 3.4, 0.36, 3.0, LIGHT, { r: 0.04, bottom: true }), M("plain").block(3.4, h + 2.56, -3.2, 2.8, 0.5, 2.4, DEEP, { r: 0.04 });
      // out in front: the anvil on its block, a trough, bars and wheels against the wall
      const W = M("wood"), I = M("metal"); W.lathe(-2.4, 0, z + 1.5, [[0, 0.62], [0.42, 0.62], [0.46, 0.3, 1], [0.44, 0]], { seg: 14, color: OAK }), I.block(-2.4, 0.62, z + 1.5, 0.4, 0.14, 0.34, "#59605f", { r: 0.02 }), I.block(-2.4, 0.76, z + 1.5, 0.22, 0.16, 0.24, "#59605f", { r: 0.02 }), I.block(-2.4, 0.92, z + 1.5, 0.82, 0.17, 0.3, "#717877", { r: 0.03, bottom: true }), I.take(new THREE.ConeGeometry(0.1, 0.42, 12).rotateZ(-Math.PI / 2), "#717877", new THREE.Matrix4().makeTranslation(-1.8, 1.01, z + 1.5));
      W.block(2.3, 0, z + 0.9, 1.9, 0.62, 0.8, DARK, { r: 0.03 }), M("glass").quad([1.42, 0.55, z + 1.24], [3.18, 0.55, z + 1.24], [3.18, 0.55, z + 0.56], [1.42, 0.55, z + 0.56], [0, 1, 0], "#7fa8b0");
    },
  };
  for (const o of plan.buildings) { yield; const m = put(o.x, o.y, o.ry); set(m, (M) => HOUSES[o.id]?.(M, m, o)); }

  yield;
  // --- the Hall of Legends: two temple fronts, and one arch across the avenue between them ---
  {
    const L = plan.legends, m = put(L.x, L.y);
    for (const s of [-1, 1]) { const q = shift(m, s * L.wing, 0, -3); set(q, (M) => { shell(M, L.w, L.d, 10.6), porch(M, q, { w: L.w - 0.4, z: L.d / 2 + 1.3, h: 8.0, n: 4, order: "corinthian", r: 0.52, dep: 1.3, gable: 0.2 }), doors(M, 2.8, 5.0, L.d / 2); hip(M, L.w, L.d, 10.55, 2.4, { over: 0.35, ridge: 0.4 }); }); for (const e of [-1, 1]) win(q, e * 4.6, 2.4, L.d / 2, 0, 1.2, 3.4); for (const p of [-5, 0, 5]) win(q, (s * L.w) / 2, 2.4, p, (s * Math.PI) / 2, 1.3, 3.4); }
    set(shift(m, 0, 0, -3), (M) => {
      const A = M("ashlar"), P = M("plain"), w = AVENUE_HALF + 0.55, R = AVENUE_HALF - 0.55, sp = 0.9, D = 14, top = 14.2;
      const s = new THREE.Shape(); s.moveTo(-w, -1), s.lineTo(-R, -1), s.lineTo(-R, sp), s.absarc(0, sp, R, Math.PI, 0, true), s.lineTo(R, -1), s.lineTo(w, -1), s.lineTo(w, top), s.lineTo(-w, top), s.lineTo(-w, -1);
      const g = mesher(), k = mesher(), b = mesher(); g.plate(s, D / 2, STONE, { curve: 40, head: top }), arch(k, R, sp, { ring: 1.0, deep: D, n: 37, out: 0.12, color: LIGHT, inner: DEEP, low, y0: -1, dark: 0.8 }), arch(b, R, sp, { ring: 1.0, deep: 0.02, n: 37, out: 0.12, color: LIGHT, inner: DEEP, low, y0: -1 });
      const q = g.geo(), q2 = k.geo(), q3 = b.geo(), back = new THREE.Matrix4().makeRotationY(Math.PI); A.take(q, null), A.take(q, null, back), P.take(q2, null, new THREE.Matrix4().makeTranslation(0, 0, D / 2)), P.take(q3, null, back.clone().setPosition(0, 0, -D / 2)), q.dispose(), q2.dispose(), q3.dispose();
      round(P, entablature(top + 1.3, 1.3, 0.85), w * 2, D, { color: LIGHT }), P.block(0, top + 1.2, 0, w * 2 - 0.6, 2.2, D - 1.2, STONE, { r: 0.04 }), P.block(0, top + 3.4, 0, w * 2 - 0.2, 0.26, D - 0.8, LIGHT, { r: 0.05, bottom: true });
      for (const z of [D / 2 + 0.02, -D / 2 - 0.02]) for (let i = 0; i < 15; i++) if (Math.abs(i - 7) > 0) ball(M("gold"), -w + 0.9 + (i * (w * 2 - 1.8)) / 14, top + 0.42, z + Math.sign(z) * 0.08, 0.15, GOLD, 8);
      for (const x of [-9, 9]) M("marble").block(x, top + 3.66, 0, 1.9, 0.7, 1.9, MARBLE, { r: 0.04 });
      jewel(M, 0, top + 3.66, 0, 1.4, "#ffe9b0");
    });
    for (const x of [-9, 9]) statues.push(shift(m, x, 18.56, -3, 0, 3.4));
    for (const s of [-1, 1]) brazier(m, s * (AVENUE_HALF + 0.6), 0, 7.2, 1.3), posts.push({ x: L.x + s * (AVENUE_HALF + 0.6), z: L.y + 7.2, r: 0.5, h: 2 });
  }

  yield;
  // --- the Shrine of Return: six columns in a ring, open to the sky, the circle you wake on ---
  {
    const S = plan.shrine, m = put(S.x, S.y), y0 = 0.3;
    steps.push({ x: S.x, z: S.y, r: S.r + 2, y: at(S.x, S.y) + 0.15 }, { x: S.x, z: S.y, r: S.r + 1.3, y: at(S.x, S.y) + y0 });
    set(m, (M) => {
      const P = M("plain"), Q = M("marble"), G = M("gold"), seg = low ? 48 : 96;
      for (const [r, y] of [[S.r + 2, 0], [S.r + 1.3, 0.15]]) { const p = cutL([[r - 0.75, y + 0.15], [r, y + 0.15, 0.02], [r, y - (y ? 0 : 1)]]); (p.r = r), P.lathe(0, 0, 0, p, { seg, color: LIGHT }); }
      for (const [a, b, c] of [[0, 2.2, "#bfe0dc"], [2.2, 2.5, "#2e6f78"], [2.5, 3.6, MARBLE], [3.6, 3.9, "#2e6f78"], [3.9, 6.6, "#d9c9a6"], [6.6, 7.0, "#2e6f78"], [7.0, S.r + 0.6, MARBLE]]) { const p = [[a, y0 + 0.004], [b, y0 + 0.004]]; (p.r = (a + b) / 2), Q.lathe(0, 0, 0, p, { seg, color: c }); }
      for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU, c = Math.cos(a), s = Math.sin(a), l = k % 3 ? 5.0 : 6.3, p = (d, e) => [s * d + c * e, y0 + 0.012, c * d - s * e]; Q.quad(p(4.1, 0), p(4.6, -0.13), p(l, 0), p(4.6, 0.13), [0, 1, 0], k % 3 ? "#2e6f78" : "#b98c3c"); }
      for (const r of [2.35, 3.75, 6.8]) G.lathe(0, y0, 0, [[r - 0.03, 0.02], [r + 0.03, 0.02], [r + 0.04, 0]], { seg, color: GOLD });
      const o = entablature(S.h + 1.5, 1.5, 0.75).map(([e, y, f]) => [S.r + 0.72 + e, y, f]), i = entablature(S.h + 1.5, 1.5, 0.6).map(([e, y, f]) => [S.r - 0.72 - e, y, f]).reverse(); (o.r = S.r), (i.r = S.r);
      P.lathe(0, 0, 0, o, { seg, color: LIGHT }), P.lathe(0, 0, 0, i, { seg, color: LIGHT }), P.lathe(0, 0, 0, [[S.r - 1.1, S.h + 1.5], [S.r + 1.0, S.h + 1.5]], { seg, color: STONE }), P.lathe(0, 0, 0, [[S.r + 0.72, S.h], [S.r - 0.72, S.h]], { seg, color: STONE });
    });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + Math.PI / 6, x = Math.cos(a) * S.r, z = Math.sin(a) * S.r; col(m, "ionic", x, y0, z, S.h - y0, 0.62, MARBLE), stamp("urn", shift(m, x, S.h + 1.5, z), (M) => { M("plain").block(0, 0, 0, 0.9, 0.3, 0.9, LIGHT, { r: 0.03 }), jewel(M, 0, 0.3, 0, 0.55, "#c9f2ff"); }); }
  }

  yield;
  // --- the Sage's Garden: clipped hedges, a glasshouse of a pavilion, beds in flower ---
  {
    const G2 = plan.garden, m = put(G2.x, G2.y), hedges = plan.solids.filter((o) => o.hedge != null), leaf = leaves;
    steps.push({ x: G2.x, z: G2.y, r: G2.pavilion + 0.6, y: at(G2.x, G2.y) + 0.16 }, { x: G2.x, z: G2.y, r: G2.pavilion, y: at(G2.x, G2.y) + 0.32 });
    { // a length of hedge, its leaves close to: plain clipped faces further off
      const W = 2.02, H2 = 2.05, core = (M) => M("hedge").block(0, 0, 0, W + 0.14, H2, 1.5, "#a9c98a", { r: 0.12 }), length = (M) => {
        const F2 = M("leaf"), r = rnd(91); core(M);
        for (let i = 0; i < (low ? 26 : 92); i++) { const u = (r() - 0.5) * W, q = r(), top = q < 0.36, e = q < 0.68 ? 1 : -1, y = top ? H2 + 0.01 + r() * 0.03 : 0.12 + r() * (H2 - 0.2), d = top ? (r() - 0.5) * 1.5 : e * (0.76 + r() * 0.03), n = top ? [(r() - 0.5) * 0.9, 1, (r() - 0.5) * 0.9] : [(r() - 0.5) * 0.9, 0.2 + r() * 0.5, e]; spray(F2, u, y, d, n, 0.34 + r() * 0.16, leaf[Math.floor(r() * 3)], 0.8 + 0.3 * (y / H2)); }
      };
      hedges.forEach((h, i) => { const x = h.disc[0] - G2.x, z = h.disc[1] - G2.y; stamp("hedge", shift(m, x, (i % 2) * -0.012, z, Math.atan2(x, z) + (i % 2) * Math.PI), length, { reach: 42, far: core }); });
    }
    set(m, (M) => {
      // the pavilion
      const P = M("plain"), Q = M("marble"), R = G2.pavilion; for (const [q, y] of [[R + 0.6, 0], [R, 0.16]]) { const p = cutL([[q - 0.7, y + 0.16], [q, y + 0.16, 0.02], [q, y - (y ? 0 : 1)]]); (p.r = q), P.lathe(0, 0, 0, p, { seg: 48, color: LIGHT }); }
      for (const [a, b, c] of [[0, 1.6, GREEN], [1.6, 4.2, MARBLE], [4.2, 4.5, GREEN], [4.5, R - 0.65, "#d9c9a6"]]) { const p = [[a, 0.325], [b, 0.325]]; (p.r = (a + b) / 2), Q.lathe(0, 0, 0, p, { seg: 48, color: c }); }
      const e = entablature(7.5, 0.95, 0.5).map(([o, y, f]) => [6.75 + o, y, f]), i = entablature(7.5, 0.95, 0.3).map(([o, y, f]) => [6.05 - o, y, f]).reverse(); (e.r = 6.7), (i.r = 6); P.lathe(0, 0, 0, e, { seg: 48, color: LIGHT }), P.lathe(0, 0, 0, i, { seg: 48, color: LIGHT }), P.lathe(0, 0, 0, [[6.75, 6.55], [6.05, 6.55]], { seg: 48, color: STONE });
      dome(M, 6.3, 7.45, { k: 0.66, glazed: true, n: 12 });
      // the Sage's seat
      Q.block(0, 0.32, -1.3, 1.7, 0.42, 0.7, MARBLE, { r: 0.05 }), Q.block(0, 0.74, -1.3, 1.95, 0.12, 0.86, MARBLE, { r: 0.05, bottom: true }), Q.block(0, 0.86, -1.68, 1.8, 0.95, 0.16, MARBLE, { r: 0.05 }); for (const s of [-1, 1]) Q.block(s * 0.88, 0.86, -1.32, 0.18, 0.42, 0.8, MARBLE, { r: 0.05 });
    });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.26; col(m, "ionic", Math.cos(a) * 6.4, 0.32, Math.sin(a) * 6.4, 6.24, 0.27, MARBLE); }
    const r = rnd(17);
    for (let k = 0; k < 8; k++) { // the beds between the paths, a low box edge round each
      const a0 = (k / 8) * TAU + 0.2, a1 = a0 + TAU / 8 - 0.4;
      set(m, (M) => { const C = M("hedge"), F2 = M("leaf"); for (const [R2, d] of [[10.8, 0.3], [15.6, 0.3]]) for (let i = 0; i < 9; i++) { const a = a0 + ((a1 - a0) * (i + 0.5)) / 9, x = Math.sin(a) * R2, z = Math.cos(a) * R2, w = ((a1 - a0) * R2) / 9 + 0.03; C.block(x, 0, z, w, 0.32, d, "#a9c98a", { ry: a, r: 0.05 }); for (let j = 0; j < (low ? 3 : 7); j++) spray(F2, x + (r() - 0.5) * w * Math.cos(a), 0.18 + r() * 0.2, z - (r() - 0.5) * w * Math.sin(a), [(r() - 0.5) * 1.6, 1, (r() - 0.5) * 1.6], 0.27, leaf[j % 3]); } });
      for (let i = 0; i < (low ? 16 : 46); i++) { const a = a0 + 0.03 + (a1 - a0 - 0.06) * r(), R2 = 11.3 + Math.sqrt(r()) * 3.9; flowers(m, Math.sin(a) * R2, 0, Math.cos(a) * R2, 1.0 + r() * 0.7, (k * 2 + Math.floor((R2 - 11) / 1.4)) % 6, r() * 6); }
    }
  }
  // the flower beds round the plaza: a curb of stone, a small clipped tree in the middle
  for (const [i, o] of plan.beds.entries()) {
    yield;
    const m = put(o.x, o.y), r = rnd(i + 40);
    stamp("bed", m, (M) => {
      const p = cutL([[o.r - 0.42, 0.5], [o.r - 0.42, 0.62], [o.r + 0.02, 0.62, 0.03], [o.r + 0.02, 0.46, 0.02], [o.r - 0.08, 0.42], [o.r - 0.08, 0.12], [o.r + 0.06, 0.08, 0.02], [o.r + 0.06, -0.6]]); (p.r = o.r), M("plain").lathe(0, 0, 0, p, { seg: low ? 28 : 56, color: LIGHT });
      M("goods").lathe(0, 0, 0, [[0, 0.62], [o.r * 0.6, 0.57, 1], [o.r - 0.4, 0.48]], { seg: 24, color: "#4a3626" });
      const q = rnd(5); M("wood").lathe(0, 0.5, 0, [[0.07, 1.5], [0.09, 0.8, 1], [0.13, 0]], { seg: 8, color: "#6b5038" }), ball(M("goods"), 0, 2.45, 0, 0.72, "#41672f", 12);
      for (let k = 0; k < (low ? 40 : 110); k++) { const u = q() * 2 - 1, a = q() * TAU, s = Math.sqrt(1 - u * u), n = [Math.cos(a) * s, u, Math.sin(a) * s]; spray(M("leaf"), n[0] * 0.78, 2.45 + n[1] * 0.78, n[2] * 0.78, [n[0] + (q() - 0.5) * 0.8, n[1] + 0.35, n[2] + (q() - 0.5) * 0.8], 0.5, leaves[k % 3], 0.8 + 0.3 * u); }
    });
    for (let k = 0; k < (low ? 26 : 74); k++) { const a = r() * TAU, d = 0.5 + Math.sqrt(r()) * (o.r - 1.1); flowers(m, Math.cos(a) * d, 0.56, Math.sin(a) * d, 0.95 + r() * 0.6, (Math.floor(d / 0.8) + i) % 6, r() * 6); }
  }

  yield;
  // --- the lawns' trees, and flowers along their curbs ---
  for (const t of plan.trees) trees.push({ sp: "cherry", x: t.x, y: at(t.x, t.y), z: t.y, s: 1.15, r: t.x });
  { const r = rnd(2024), KINDS = ["oak", "maple", "birch", "oak", "cherry"], clear = (x, z, d) => plan.solids.every((o) => !o.disc || Math.hypot(o.disc[0] - x, o.disc[1] - z) > d) && trees.every((o) => Math.hypot(o.x - x, o.z - z) > 8.5);
    for (let k = 0; k < 1500 && trees.length < 72; k++) { const x = BX + (r() - 0.5) * 240, z = BZ + (r() - 0.5) * 240; if (paving.at(x, z) < -3.1 && clear(x, z, 4)) { trees.push({ sp: KINDS[Math.floor(r() * 5)], x, y: at(x, z), z, s: 0.95 + r() * 0.45, r: r() * TAU }), posts.push({ x, z, r: 0.34, h: 5 }); } }
    for (let k = 0; k < 9000; k++) { const x = BX + (r() - 0.5) * 240, z = BZ + (r() - 0.5) * 240, d = paving.at(x, z); if (d < -0.5 && d > -1.7 && Math.sin(x * 0.21) + Math.sin(z * 0.17 + 1) > 0.55) flowers(put(x, z), 0, 0, 0, 0.9 + r() * 0.6, Math.floor(Math.sin(x * 0.09 + z * 0.07) * 3 + 3 + r() * 1.4), r() * TAU); } }

  yield;
  // --- lamps down the avenues, benches round the plaza, boards for the names ---
  for (const l of plan.lamps) lamppost(put(l.x, l.y));
  for (const o of plan.benches) bench(put(o.x, o.y, o.ry));
  for (const s of plan.signs) set(put(s.x, s.y, s.ry), (M) => {
    const w = s.w + 0.5, W = M("wood"), G = M("gold");
    W.block(0, s.z - 0.62, -0.1, w, 1.24, 0.16, "#1f3a2b", { r: 0.03, bottom: true });
    for (const y of [s.z - 0.62, s.z + 0.55]) G.block(0, y, -0.06, w, 0.08, 0.14, GOLD, { r: 0.02, bottom: true }); for (const e of [-1, 1]) G.block((e * (w - 0.08)) / 2, s.z - 0.62, -0.06, 0.08, 1.24, 0.14, GOLD, { r: 0.02, bottom: true }), ball(G, (e * w) / 2, s.z + 0.62, -0.06, 0.09, GOLD, 8);
    if (s.posts) for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) W.lathe(x, 0, -0.1, [[0.07, s.z - 0.6], [0.1, 0.3, 1], [0.12, 0]], { seg: 10, color: DARK });
  });
  for (const m of porchPosts) posts.push({ x: m.elements[12] + BX, z: m.elements[14] + BZ, r: 0.5, h: 7 });

  for (const m of hearth) flames.push([m.elements[12], m.elements[13] + 0.1, m.elements[14], 1.5]);
  yield* finishing();
  yield;
  { // banners and pennants
    const flag = (w, h, nu, nv, across) => { const g = keep(new THREE.PlaneGeometry(w, h, nu, nv).translate(across ? w / 2 : 0, across ? 0 : -h / 2, 0)), p = g.attributes.position, A = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = across ? p.getX(i) / w : -p.getY(i) / h; A[i * 3 + 2] = (across ? 0.3 : 0.09) * k; } g.setAttribute("aFlap", new THREE.BufferAttribute(A, 3)); return g; };
    const pics = [["#2f7a48", "#143222"], ["#f5f0e2", "#1f5a34"]].map(([c, i]) => keep(sailcloth({ sun, map: keep(bannerPicture(c, i)), name: "banner", low })));
    const many = (g, mat, list, o) => { if (!list.length) return; const I = add(new THREE.InstancedMesh(g, mat, list.length), o); list.forEach((m, i) => I.setMatrixAt(i, m)), I.computeBoundingSphere(); };
    banners.forEach((l, k) => many(flag(1.24, 2.42, 6, 12), pics[k], l));
    const rod = mesher(); rod.take(new THREE.CylinderGeometry(0.028, 0.028, 1.44, 8).rotateZ(Math.PI / 2), GOLD); for (const s of [-1, 1]) ball(rod, s * 0.74, 0, 0, 0.055, GOLD, 8), rod.block(s * 0.5, -0.03, -0.2, 0.05, 0.06, 0.42, GOLD, { r: 0.005, bottom: true }); many(keep(rod.geo()), MAT.gold, banners.flat(), { cast: false });
    const pc = keep(sailcloth({ sun, map: keep(picture(128, 64, (g, done) => { g.beginPath(), g.moveTo(0, 0), g.lineTo(128, 32), g.lineTo(0, 64), (g.fillStyle = "#9be23a"), g.fill(), (g.fillStyle = "#1f5a34"), g.fillRect(0, 0, 14, 64), done(); })), name: "pennant", low }));
    many(flag(2.6, 1.05, 10, 2, true), pc, pennants, { cast: false });
  }
  { // the Forge's fires, behind its arches
    const glow = add(new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(3.2, 2.6).translate(0, 1.3, 0)), keep(new THREE.ShaderMaterial({ name: "ct-hearth", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: CLOCK }, vertexShader: "varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }", fragmentShader: `uniform float uT; varying vec2 vU;\n${fairDice(NOISE)}\nvoid main() { float n = n21(vec2(vU.x * 5.0, vU.y * 3.0 - uT * 1.4)), r = length((vU - vec2(0.5, 0.08)) * vec2(1.5, 1.05)), f = smoothstep(0.75, 0.0, r + (n - 0.5) * 0.35); gl_FragColor = vec4(mix(vec3(0.5, 0.06, 0.0), vec3(1.7, 0.7, 0.13), f * f) * f, 1.0); }` })), hearth.length), { cast: false, receive: false });
    hearth.forEach((m, i) => glow.setMatrixAt(i, m)), glow.computeBoundingSphere();
  }

  // gilt Sendlings over the Hall of Legends
  let gone = false;
  folkBake("cheer", "crowd", false).then((b) => { if (!b || gone) return; const I = add(new THREE.InstancedMesh(keep(statueOf(b)), MAT.gold, statues.length)); statues.forEach((m, i) => I.setMatrixAt(i, m)), I.computeBoundingSphere(); });

  const light = low ? null : new THREE.PointLight("#ffb468", 0, 70, 1.6); // the Flame, on the plaza by night
  if (light) light.position.set(plan.flame.x - BX, 19, plan.flame.y - BZ), root.add(light);
  return {
    group: root, steps, posts, trees,
    /** The Flame itself, over its bowl: { group, ring } (art.js turns the ring). */
    flame() {
      const g = new THREE.Group(), r = new THREE.Group(), M = mesher(), F3 = keep(fires([[0, -0.6, 0, 7.4], [0.7, -0.4, 0.5, 5.4], [-0.6, -0.4, -0.6, 5.0]]));
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; M.take(new THREE.OctahedronGeometry(0.5, 0).scale(0.7, 1.5, 0.7), k % 2 ? "#c9ff7a" : "#ffe6a0", new THREE.Matrix4().makeTranslation(Math.cos(a) * 5.0, 2 + (k % 2) * 1.2, Math.sin(a) * 5.0)); }
      r.add(new THREE.Mesh(keep(M.geo()), MAT.crystal)), g.add(F3, r);
      return { group: g, ring: r };
    },
    update(dt, t, p) { CLOCK.value = t, B.update(p.x, p.z); if (light) light.intensity = night * (420 + 60 * Math.sin(t * 7.3) + 40 * Math.sin(t * 13.1)); },
    night(n) { night = n; },
    dispose() { (gone = true), B.dispose(); },
  };
}
