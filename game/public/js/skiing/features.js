// What Send Skiing's special events stand on (scene.js): a park's rails, boxes and lips, a biathlon's ranges, a jump
// hill, an ice track, a curling sheet, an ice oval, a snow cross. Each from the course's own numbers (courses.js), the
// very ones its physics and the server's judging use.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTex, col, instanced, paintGeo, std } from "../racing/build.js";
import { lehmer as rngOf, pin as clamp, smooth } from "../helpers.js";
import { RULES } from "./courses.js";
import { RANGE } from "./nordic.js";
import { SLEDS } from "./sled.js";
import { SHEET } from "./curling.js";
import { iceMaterial } from "./snow.js";
import { LIME, arch, banner, bare, dyeMaterial, fence, merge, snowCap, softBox, steel, surface, tube } from "./dressing.js";

/** → { myTargets, stonePool, broomMark } (what the game moves), by a generator (engine/breath.js). ground: buildSnow's; dress: dressHill's. */
export function* buildFeatures({ K, TH, tier, root, keep, ground, dress, night }) {
  const R = RULES, L = K.L, { groundY, surfaceAt, rows, cols } = ground;
  /** Dye on the snow, from flat pieces. */
  const sprayed = (list, color) => {
    if (!list.length) return;
    const g = keep(mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q)).map((q) => (q.deleteAttribute("color"), q))));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, keep(dyeMaterial(color)));
    (m.renderOrder = 1), (m.frustumCulled = false), root.add(m);
    for (const q of list) q.dispose();
  };

  yield;
  // --- a park event's features: rails and boxes on their legs, dye lines on the kickers' lips and the pipe's, flags beside each --
  if (K.event === "park") {
    const ink = "#10141f", lime = "#c6f000", dye = "#1f6fff";
    const steel = keep(std({ vertexColors: true, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.1 }));
    const board = keep(std({ vertexColors: true, roughness: 0.55, metalness: 0.05 }));
    const parts = { steel: [], board: [] };
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1), ZF = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3();
    /** A beam from a to b (its top face at their heights): w wide, t thick. */
    const beam = (to, a, b, w, t, color) => {
      A.set(a.x, a.y - t / 2, a.z);
      B.set(b.x, b.y - t / 2, b.z);
      D.copy(B).sub(A);
      const len = D.length();
      Q.setFromUnitVectors(ZF, D.normalize());
      M.compose(A.add(B).multiplyScalar(0.5), Q, ONE);
      to.push(paintGeo(bare(softBox(w, t, len + 0.02, Math.min(w, t) * 0.32)).applyMatrix4(M), color));
    };
    const post = (to, x, y0, y1, z, w, color) => y1 - y0 > 0.04 && to.push(paintGeo(bare(new THREE.CylinderGeometry(w * 0.5, w * 0.5, y1 - y0, 14).translate(x, (y0 + y1) / 2, z)), color), paintGeo(bare(new THREE.CylinderGeometry(w * 1.3, w * 1.5, 0.05, 16).translate(x, Math.min(y1, surfaceAt(x, z)) + 0.02, z)), color));
    /** A round bar from a to b, r thick, its top at their heights, a collar at its joint. */
    const pipe = (to, a, b, r, color) => {
      A.set(a.x, a.y - r, a.z), B.set(b.x, b.y - r, b.z), D.copy(B).sub(A);
      const len = D.length();
      Q.setFromUnitVectors(UP, D.normalize()), M.compose(A.add(B).multiplyScalar(0.5), Q, ONE);
      to.push(paintGeo(bare(new THREE.CylinderGeometry(r, r, len + 0.02, 20)).applyMatrix4(M), color), paintGeo(bare(new THREE.SphereGeometry(r, 18, 10).translate(b.x, b.y - r, b.z)), color), paintGeo(bare(new THREE.SphereGeometry(r, 18, 10).translate(a.x, a.y - r, a.z)), color));
    };
    for (const r of K.rails) {
      const box = r.kind === "box", w = r.hw * 2;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i];
        if (box) {
          // a box: a wide slick top sheet, lime sides down to a frame, on feet
          beam(parts.board, a, b, w, 0.06, "#eef2f6");
          beam(parts.board, { x: a.x, y: a.y - 0.06, z: a.z }, { x: b.x, y: b.y - 0.06, z: b.z }, w + 0.04, 0.3, lime);
          beam(parts.steel, { x: a.x - r.hw, y: a.y + 0.005, z: a.z }, { x: b.x - r.hw, y: b.y + 0.005, z: b.z }, 0.05, 0.05, "#c9d2dc");
          beam(parts.steel, { x: a.x + r.hw, y: a.y + 0.005, z: a.z }, { x: b.x + r.hw, y: b.y + 0.005, z: b.z }, 0.05, 0.05, "#c9d2dc");
        } else {
          // a rail: a round steel bar on a spine
          pipe(parts.steel, a, b, 0.055, "#d6dde6");
          beam(parts.steel, { x: a.x, y: a.y - 0.11, z: a.z }, { x: b.x, y: b.y - 0.11, z: b.z }, 0.05, 0.16, lime);
        }
        // legs every couple of metres, down into the snow
        const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 2.4));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) {
          const f = k / n, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, y = a.y + (b.y - a.y) * f - (box ? 0.36 : 0.27), g = surfaceAt(x, z) - 0.3;
          if (box) (post(parts.steel, x - r.hw * 0.7, g, y, z, 0.09, ink), post(parts.steel, x + r.hw * 0.7, g, y, z, 0.09, ink));
          else post(parts.steel, x, g, y, z, 0.09, ink);
        }
      }
      // (a ride-on ramp of snow isn't needed: the down and flat shapes start at the snow; a gap rail is hopped onto)
    }
    for (const k of ["steel", "board"]) {
      if (!parts[k].length) continue;
      const m = new THREE.Mesh(keep(merge(parts[k])), k === "steel" ? steel : board);
      m.castShadow = tier >= 2;
      m.receiveShadow = true;
      root.add(m);
    }
    // dye on the snow (as a park crew sprays it): across each kicker's lip and its landing's start, along the pipe's lips
    const lines = [];
    const strip = (x0, z0, x1, z1, w) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5)), dx = (x1 - x0) / n, dz = (z1 - z0) / n, len = Math.hypot(dx, dz), nx = (-dz / len) * w * 0.5, nz = (dx / len) * w * 0.5;
      for (let i = 0; i < n; i++) {
        const ax = x0 + dx * i, az = z0 + dz * i, bx = ax + dx, bz = az + dz, g = new THREE.BufferGeometry();
        const P = [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz]].map(([x, z]) => [x, surfaceAt(x, z) + 0.04, z]); // (on the snow as it's drawn)
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]]), 3));
        lines.push(g);
      }
    };
    const flags = [];
    for (const q of K.jumps) {
      const c = K.cx(q.lip) + q.u, hw = q.K.hw;
      strip(c - hw, q.lip - 0.35, c + hw, q.lip - 0.35, 0.3);
      strip(c - hw, q.lip + q.K.T, c + hw, q.lip + q.K.T, 0.3);
      for (const sd of [-1, 1]) {
        strip(c + sd * hw, q.z + 1, c + sd * hw, q.lip - 0.35, 0.16);
        flags.push({ x: c + sd * (hw + 2.2), z: q.lip });
      }
    }
    for (const r of K.rails) for (const sd of [-1, 1]) flags.push({ x: r.pts[0].x + sd * 3.4, z: r.z - 1 });
    if (K.pipe) {
      for (const sd of [-1, 1]) {
        for (let z = K.pipe.from + 46; z < K.pipe.to - 46; z += 24) strip(K.cx(z) + sd * 17.25, z, K.cx(z + 24) + sd * 17.25, Math.min(K.pipe.to - 46, z + 24), 0.22);
        for (let z = K.pipe.from + 60; z < K.pipe.to - 50; z += 90) flags.push({ x: K.cx(z) + sd * 21, z });
      }
    }
    sprayed(lines, night > 0.8 ? "#3b86ff" : dye);
    dress.sails(flags);
  }

  yield;
  // --- a biathlon's ranges: a mat across the track to stop on, a sign, and beside the track beyond it a row of target ---------
  // boards, five black targets each, turned to the mat (the nearest board is yours: its targets go white as they fall)
  const myTargets = [];
  if (K.ranges.length) {
    const box = keep(softBox(1, 1, 1, 0.06)), flat = keep(std({ roughness: 0.6 })), boxes = [], dots = [];
    const dotGeo = keep(new THREE.CircleGeometry(1, tier === 1 ? 20 : 36)), black = keep(new THREE.MeshBasicMaterial({ color: "#0c0e09" })), white = keep(new THREE.MeshBasicMaterial({ color: "#ffffff" }));
    for (const r of K.ranges) {
      const x = K.cx(r.z), y = K.heightAt(x, r.z), half = K.halfAt(r.z) - 0.6, rad = r.kind === "standing" ? 0.13 : 0.085;
      boxes.push({ x, y: y + 0.02, z: r.z, sx: half * 2, sy: 0.06, sz: RANGE.mat * 2, color: "#16241c" });
      for (const s of [-1, 1]) boxes.push({ x, y: y + 0.03, z: r.z + s * RANGE.mat, sx: half * 2, sy: 0.07, sz: 0.22, color: "#c6f000" });
      for (let k = -3; k <= 3; k++) boxes.push({ x: x + (k * half * 2) / 7, y: y + 0.03, z: r.z, sx: 0.08, sy: 0.07, sz: RANGE.mat * 2, color: "#f4f6f0" });
      // the sign beside the mat: which range, and how you shoot at it
      const sx = x - half - 1.6;
      const sign = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.2, 1.1)), keep(new THREE.MeshBasicMaterial({ map: keep(canvasTex(512, 176, (g) => {
        g.fillStyle = "#0c0e09";
        g.fillRect(0, 0, 512, 176);
        g.strokeStyle = "#c6f000";
        g.lineWidth = 10;
        g.strokeRect(5, 5, 502, 166);
        g.fillStyle = "#c6f000";
        g.font = "900 64px system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(`RANGE ${r.i + 1}`, 256, 60);
        g.fillStyle = "#ffffff";
        g.font = "800 44px system-ui, sans-serif";
        g.fillText(`${RANGE.kinds[r.kind].name.toUpperCase()} · ${RANGE.shots} SHOTS`, 256, 126);
      }, { repeat: false })), side: THREE.DoubleSide })));
      sign.position.set(sx, K.heightAt(sx, r.z - RANGE.mat - 2) + 2.6, r.z - RANGE.mat - 2);
      sign.rotation.y = Math.PI;
      root.add(sign);
      for (const px of [-1.2, 1.2]) boxes.push({ x: sx + px, y: K.heightAt(sx + px, r.z - RANGE.mat - 2) + 1.3, z: r.z - RANGE.mat - 2, sx: 0.12, sy: 2.6, sz: 0.12, color: "#3a4052" });
      // the boards: four, the first nearest the track
      const mine = [];
      for (let n = 0; n < 4; n++) {
        const bx = x + half + 2.6 + n * 2.1, bz = r.z + 15 + n * 0.5, by = K.heightAt(bx, bz) + (r.kind === "standing" ? 1.5 : 0.75), ry = Math.atan2(x - bx, r.z - bz), c = Math.cos(ry), sn = Math.sin(ry);
        boxes.push({ x: bx, y: by, z: bz, ry, sx: 1.7, sy: 0.46, sz: 0.06, color: "#f4f6f0" });
        for (const px of [-0.7, 0.7]) boxes.push({ x: bx + px * c, y: by - (by - K.heightAt(bx, bz)) / 2 - 0.2, z: bz - px * sn, sx: 0.07, sy: by - K.heightAt(bx, bz) + 0.1, sz: 0.07, color: "#3a4052" });
        for (let k = 0; k < RANGE.shots; k++) {
          const lx = (k - 2) * 0.31, o = { x: bx + lx * c + 0.04 * sn, y: by, z: bz - lx * sn + 0.04 * c, ry, s: rad };
          if (n) dots.push(o);
          else {
            const m = new THREE.Mesh(dotGeo, black);
            m.position.set(o.x, o.y, o.z);
            m.rotation.y = ry;
            m.scale.setScalar(rad);
            root.add(m);
            mine.push(m);
          }
        }
      }
      myTargets.push(mine);
    }
    const bm = instanced(box, flat, boxes);
    bm.frustumCulled = false;
    bm.receiveShadow = true;
    root.add(bm);
    const dm = instanced(dotGeo, black, dots);
    dm.frustumCulled = false;
    root.add(dm);
    myTargets.white = white;
    myTargets.black = black;
  }
  yield;
  // --- a jump hill: the two tracks down the in-run, the table's end, the K line (lime) and the hill-size line (red) across
  // the landing hill, a mark and its number every 10 m beside it, and the judges' tower by the knoll
  if (K.hill) {
    const H = K.hill, ink = [], lime = [], red = [], boxes = [];
    const strip = (to, x0, z0, x1, z1, w) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5)), dx = (x1 - x0) / n, dz = (z1 - z0) / n, len = Math.hypot(dx, dz), nx = (-dz / len) * w * 0.5, nz = (dx / len) * w * 0.5;
      for (let i = 0; i < n; i++) {
        const ax = x0 + dx * i, az = z0 + dz * i, bx = ax + dx, bz = az + dz, g = new THREE.BufferGeometry();
        const P = [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz]].map(([x, z]) => [x, surfaceAt(x, z) + 0.05, z]);
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]]), 3));
        to.push(g);
      }
    };
    const across = (to, z, w) => strip(to, K.cx(z) - K.halfAt(z) + 0.5, z, K.cx(z) + K.halfAt(z) - 0.5, z, w);
    for (const sd of [-1, 1]) strip(ink, sd * 0.3, K.slots.at(-1).z - 1, sd * 0.3, H.lip, 0.14);
    across(lime, H.lip - 0.25, 0.4);
    across(lime, H.kz, 0.7);
    across(red, H.hsz, 0.7);
    const box = keep(softBox(1, 1, 1, 0.06)), flat = keep(std({ roughness: 0.6 }));
    const board = keep(new THREE.PlaneGeometry(2.4, 1.2));
    for (let d = 50; d <= H.hs + 0.01; d += 10) {
      const z = H.zAt(d), hw = K.halfAt(z) - 0.5, on = d === H.k ? lime : d === H.hs ? red : ink;
      for (const sd of [-1, 1]) {
        if (on === ink) strip(ink, K.cx(z) + sd * hw, z, K.cx(z) + sd * (hw - 2.6), z, 0.32);
        // its number, on a board beside the hill, facing up it
        const x = K.cx(z) + sd * (hw + 2.4), y = K.heightAt(x, z);
        const m = new THREE.Mesh(board, keep(new THREE.MeshBasicMaterial({ map: keep(canvasTex(256, 128, (g) => {
          g.fillStyle = "#0c0e09";
          g.fillRect(0, 0, 256, 128);
          g.strokeStyle = d === H.hs ? "#ff2f45" : "#c6f000";
          g.lineWidth = 8;
          g.strokeRect(4, 4, 248, 120);
          g.fillStyle = d === H.k ? "#c6f000" : "#ffffff";
          g.font = "900 84px system-ui, sans-serif";
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText(d === H.k ? `K ${d}` : `${d}`, 128, 68);
        }, { repeat: false })), side: THREE.DoubleSide })));
        m.position.set(x, y + 2.3, z);
        m.rotation.y = Math.PI;
        root.add(m);
        boxes.push({ x, y: y + 0.85, z, sx: 0.14, sy: 1.7, sz: 0.14, color: "#3a4052" });
      }
    }
    // the judges' tower: a glazed cabin on braced steel legs beside the knoll, snow on its roof
    {
      const z = H.zAt(H.k * 0.45), x = K.cx(z) + K.halfAt(z) + 7, y = K.heightAt(x, z + 2.2), T = new THREE.Group(), legs = [], c = [[-1.7, -1.7], [1.7, -1.7], [1.7, 1.7], [-1.7, 1.7]];
      c.forEach(([a, e], k) => {
        const [a2, e2] = c[(k + 1) % 4];
        legs.push(tube([[a * 1.2, -1, e * 1.2], [a, 7.6, e]], 0.1, 4, 14));
        for (let h = 0.4; h < 7; h += 2.3) legs.push(tube([[a * 1.15, h, e * 1.15], [a2 * 1.1, h + 2.3, e2 * 1.1]], 0.035, 3, 8), tube([[a2 * 1.15, h, e2 * 1.15], [a * 1.1, h + 2.3, e * 1.1]], 0.035, 3, 8));
      });
      const put = (g, m) => { const o = new THREE.Mesh(keep(g), m); (o.castShadow = tier >= 2), (o.receiveShadow = true), T.add(o); };
      put(merge(legs), steel());
      put(merge([softBox(4.7, 1.15, 4.7, 0.12).translate(0, 8.1, 0), softBox(5.3, 0.3, 5.3, 0.1).translate(0, 10.75, 0), ...c.map(([a, e]) => softBox(0.2, 2, 0.2, 0.05).translate(a * 1.3, 9.6, e * 1.3))]), surface("darkwood", { tint: "#8d7a64" }));
      put(softBox(4.86, 0.22, 4.86, 0.06).translate(0, 8.62, 0), keep(std({ color: LIME, roughness: 0.5 })));
      put(softBox(4.45, 1.95, 4.45, 0.05).translate(0, 9.62, 0), keep(new THREE.MeshPhysicalMaterial({ color: "#18303c", roughness: 0.05, metalness: 0.2, envMapIntensity: 1.6, emissive: "#ffcf8a", emissiveIntensity: night > 0.3 ? 0.9 : 0.12 })));
      put(snowCap(5.5, 5.5, 0.42, 20, 20).translate(0, 10.88, 0), keep(std({ color: TH.snow, roughness: 0.9 })));
      T.position.set(x, y, z), root.add(T);
      const side = K.cx(z) - K.halfAt(z) - 4, spots = [];
      for (let k = 0; k < 90; k++) { const zz = H.zAt(H.k * (0.35 + 0.9 * ((k * 0.618) % 1))); spots.push({ x: K.cx(zz) + (k % 3 ? -1 : 1) * (K.halfAt(zz) + 5.2 + (k % 4) * 0.9), z: zz, f: k % 3 ? Math.PI / 2 : -Math.PI / 2 }); }
      if (Number.isFinite(side)) dress.crowd(spots, 0.5);
    }
    sprayed(ink, "#16241c"), sprayed(lime, LIME), sprayed(red, "#ff2436");
    const bm = instanced(box, flat, boxes);
    bm.frustumCulled = false;
    bm.castShadow = tier >= 2;
    root.add(bm);
  }
  yield;
  // --- an ice track: the ice in its trough (on the snow's own rows and columns), a lime line down each lip, the block the
  // sleds start from, and a board every 200 m that says how far is left --------------------------------------------------------
  if (K.chute) {
    const C = K.chute, us = cols.filter((u) => Math.abs(u) <= C.w + 0.01), M = us.length, zs = rows.filter((z) => z >= C.from + 1 && z <= C.to - 1), N = zs.length;
    const P = new Float32Array(N * M * 3), CC = new Float32Array(N * M * 3), Q = new Float32Array(N * M * 2), I = new Uint32Array((N - 1) * (M - 1) * 6);
    const ice = col("#d4ebf6"), deep = col("#9fcbe6"), white = col("#ffffff"), c = new THREE.Color();
    for (let r = 0; r < N; r++) {
      const z = zs[r], c0 = K.cx(clamp(z, K.z0, K.z1)), k = smooth(C.from, C.from + 5, z) * (1 - smooth(C.to - 12, C.to - 1, z));
      for (let j = 0; j < M; j++) {
        const u = us[j], a = Math.abs(u), x = c0 + u, i = (r * M + j) * 3;
        P[i] = x;
        P[i + 1] = groundY(x, z) + 0.03;
        P[i + 2] = z;
        // blue where it's deep, paler up the walls, snow-white at the lips and where the track begins and ends
        c.copy(deep).lerp(ice, smooth(0, C.w * 0.75, a)).lerp(white, Math.max(smooth(C.w * 0.88, C.w, a) * 0.7, 1 - k));
        CC[i] = c.r;
        CC[i + 1] = c.g;
        CC[i + 2] = c.b;
        // (meters over the ice itself, so its cracks and cuts climb the walls at their own size)
        Q[(r * M + j) * 2] = j ? Q[(r * M + j - 1) * 2] + Math.hypot(P[i] - P[i - 3], P[i + 1] - P[i - 2]) : 0, Q[(r * M + j) * 2 + 1] = z;
      }
      for (let j = 0, mid = Q[(r * M + M - 1) * 2] / 2; j < M; j++) Q[(r * M + j) * 2] -= mid;
    }
    for (let r = 0, k = 0; r < N - 1; r++) for (let j = 0; j < M - 1; j++) {
      const a = r * M + j, b = a + 1, d = a + M, e = d + 1;
      I[k++] = a, I[k++] = d, I[k++] = b, I[k++] = b, I[k++] = d, I[k++] = e;
    }
    const ig = keep(new THREE.BufferGeometry());
    ig.setAttribute("position", new THREE.BufferAttribute(P, 3));
    ig.setAttribute("color", new THREE.BufferAttribute(CC, 3));
    ig.setAttribute("uv", new THREE.BufferAttribute(Q, 2));
    ig.setIndex(new THREE.BufferAttribute(I, 1));
    ig.computeVertexNormals();
    const iceM = new THREE.Mesh(ig, keep(iceMaterial({}, { cuts: 0.6, low: tier === 1, laid: true })));
    iceM.receiveShadow = true;
    iceM.frustumCulled = false;
    root.add(iceM);
    // the lips: a lime line down each, on the snow beside the ice
    const lp = [], li = [];
    for (const sd of [-1, 1]) {
      const at = lp.length / 3;
      zs.forEach((z, r) => {
        const c0 = K.cx(clamp(z, K.z0, K.z1));
        for (const u of [C.w + 0.05, C.w + 0.27]) lp.push(c0 + sd * u, groundY(c0 + sd * u, z) + 0.05, z);
        if (r < N - 1) sd > 0 ? li.push(at + r * 2, at + r * 2 + 2, at + r * 2 + 1, at + r * 2 + 1, at + r * 2 + 2, at + r * 2 + 3) : li.push(at + r * 2, at + r * 2 + 1, at + r * 2 + 2, at + r * 2 + 1, at + r * 2 + 3, at + r * 2 + 2);
      });
    }
    const lg = keep(new THREE.BufferGeometry());
    lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    lg.setIndex(li);
    lg.computeVertexNormals();
    const lips = new THREE.Mesh(lg, keep(std({ color: "#c6f000", emissive: "#c6f000", emissiveIntensity: night > 0.3 ? 0.5 : 0.06, roughness: 0.6 })));
    lips.frustumCulled = false;
    root.add(lips);
    // the start block the sleds push off from, and the boards beside the track: metres to go
    const box = keep(softBox(1, 1, 1, 0.06)), flat = keep(std({ roughness: 0.6 })), boxes = [];
    const bz = R.slotZ - ((SLEDS[K.sled]?.len ?? 1.2) / 2 + 1.5);
    boxes.push({ x: 0, y: K.heightAt(0, bz) + 0.14, z: bz, sx: 1.1, sy: 0.28, sz: 0.34, color: "#1b2030" });
    for (let left = Math.floor((L - 80) / 200) * 200; left >= 200; left -= 200) {
      const z = L - left, side = (left / 200) % 2 ? -1 : 1, x = K.cx(z) + side * (C.w + 1.5), y = K.heightAt(x, z);
      boxes.push({ x, y: y + 0.7, z, sx: 0.09, sy: 1.4, sz: 0.09, color: "#232a3a" });
      const sign = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.3, 0.43)), keep(new THREE.MeshBasicMaterial({ map: keep(banner(`${left} m`)), side: THREE.DoubleSide })));
      sign.position.set(x, y + 1.6, z);
      sign.rotation.y = Math.PI;
      root.add(sign);
    }
    const bm = instanced(box, flat, boxes);
    bm.frustumCulled = false;
    root.add(bm);
  }

  yield;
  // --- a curling sheet: the ice, the house at its far end, the lines, the hack, the stones and your broom -----------------
  let stonePool = null, broomMark = null;
  if (K.curl) {
    const z0 = K.curl.z0, SH = SHEET, y = 0.035, wide = 2 * SH.half;
    const flat = (geo, mat, x, yy, z) => {
      const m = new THREE.Mesh(keep(geo), mat);
      m.position.set(x, yy, z);
      m.receiveShadow = true;
      root.add(m);
      return m;
    };
    const inIce = (color, k) => keep(new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k }));
    // the ice, pebbled and pale; the house: blue, white, red, and the button
    flat(paintGeo(new THREE.PlaneGeometry(wide, SH.len + 2.6).rotateX(-Math.PI / 2), "#c3e2f1"), keep(iceMaterial({}, { cuts: 0, low: tier === 1 })), 0, y, z0 + SH.len / 2 - 1.3);
    // (a house at each end, as on a real sheet: you throw from behind the near one to the far one)
    const ends = [SH.tee, SH.nearTee];
    [[SH.rings[3], "#2f74ff"], [SH.rings[2], "#e9f3f8"], [SH.rings[1], "#ff2f45"], [SH.rings[0], "#e9f3f8"]].forEach(([r, c], k) => {
      const ring = new THREE.CircleGeometry(r, 96).rotateX(-Math.PI / 2), mat = inIce(c, k + 1);
      for (const z of ends) flat(ring, mat, 0, y + 0.002 * (k + 1), z0 + z);
    });
    // the lines: both hog lines (red, wide), the tee line and the back line, the line down the middle
    const ink = inIce("#141a2b", 6), redL = inIce("#ff2f45", 6);
    for (const z of [SH.hog, SH.farHog]) flat(new THREE.PlaneGeometry(wide, 0.1).rotateX(-Math.PI / 2), redL, 0, y + 0.012, z0 + z);
    for (const z of [SH.tee, SH.back, SH.nearTee, SH.nearBack]) flat(new THREE.PlaneGeometry(wide, 0.03).rotateX(-Math.PI / 2), ink, 0, y + 0.012, z0 + z);
    flat(new THREE.PlaneGeometry(0.025, SH.back + 1.2).rotateX(-Math.PI / 2), ink, 0, y + 0.011, z0 + (SH.back - 1.2) / 2);
    // the boards down each side and across the ends, the hack's two blocks
    const board = keep(std({ color: "#141a2b", roughness: 0.7 })), lime = keep(std({ color: "#c6f000", roughness: 0.6, emissive: "#c6f000", emissiveIntensity: night > 0.3 ? 0.4 : 0.08 }));
    for (const sx of [-1, 1]) flat(softBox(0.14, 0.18, SH.len + 2.9, 0.04), board, sx * (SH.half + 0.07), y + 0.05, z0 + SH.len / 2 - 1.3).castShadow = tier >= 2;
    for (const z of [-2.67, SH.len + 0.07]) flat(softBox(wide + 0.28, 0.18, 0.14, 0.04), lime, 0, y + 0.05, z0 + z);
    for (const sx of [-1, 1]) flat(softBox(0.12, 0.07, 0.2, 0.025), board, sx * 0.09, y + 0.035, z0 - 0.12);
    // the stones: granite, a handle in the thrower's colour (16 on the sheet at most, and the one in a hand)
    // (granite: speckled, polished, a rough band where they knock; a gooseneck handle on a cap)
    const prof = Array.from({ length: 25 }, (_, k) => { const a = -Math.PI / 2 + (Math.PI * k) / 24, c = Math.cos(a), s = Math.sin(a); return new THREE.Vector2(k === 0 || k === 24 ? 0.0001 : 0.09 + 0.055 * Math.sign(c) * Math.abs(c) ** 0.7, 0.0575 + 0.0575 * Math.sign(s) * Math.abs(s) ** 0.62); });
    prof.splice(1, 0, new THREE.Vector2(0.085, 0)), prof.splice(-1, 0, new THREE.Vector2(0.085, 0.115));
    const speck = keep(canvasTex(512, 128, (g, w, h) => {
      (g.fillStyle = "#8d939a"), g.fillRect(0, 0, w, h);
      const r = rngOf(12);
      for (let k = 0; k < 5200; k++) (g.fillStyle = ["#4c5157", "#c9cdd1", "#6d737a", "#e4e6e8", "#343a40"][Math.floor(r() * 5)]), g.fillRect(r() * w, r() * h, 1 + r() * 2.4, 1 + r() * 2);
      (g.fillStyle = "rgba(206,210,214,0.55)"), g.fillRect(0, h * 0.42, w, h * 0.14);
    }));
    const body = keep(new THREE.LatheGeometry(prof, 48)), granite = keep(new THREE.MeshPhysicalMaterial({ map: speck, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.15 }));
    const cap = keep(new THREE.CylinderGeometry(0.09, 0.098, 0.02, 40).translate(0, 0.124, 0)), grip = keep(tube([[0, 0.128, -0.055], [0, 0.165, -0.06], [0, 0.186, -0.03], [0, 0.188, 0.03], [0, 0.182, 0.075]], 0.0135, 26, 12));
    stonePool = Array.from({ length: 17 }, () => {
      const g = new THREE.Group(), mat = keep(new THREE.MeshPhysicalMaterial({ color: "#c6f000", roughness: 0.35, clearcoat: 0.6 }));
      const b = new THREE.Mesh(body, granite);
      b.castShadow = tier >= 2;
      g.add(b, new THREE.Mesh(cap, mat), new THREE.Mesh(grip, mat));
      g.userData = { mat, color: "" };
      g.scale.setScalar(1.12); // (a touch over life size: they're small beside a Sendling)
      g.visible = false;
      root.add(g);
      return g;
    });
    // your broom: a lime pole on the tee line where you've set it, and the line to it from the hog line
    broomMark = new THREE.Group();
    const glow = keep(new THREE.MeshBasicMaterial({ color: "#c6f000" }));
    const pole = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 8).translate(0, 0.75, 0)), glow), flag = new THREE.Mesh(keep(softBox(0.5, 0.26, 0.03, 0.012).translate(0.25, 1.35, 0)), glow);
    const line = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.05, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5)), keep(new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 })));
    line.position.set(0, y + 0.014, z0 + SH.hog);
    broomMark.add(pole, flag);
    broomMark.userData = { line };
    broomMark.visible = line.visible = false;
    root.add(broomMark, line);
  }

  yield;
  // --- an ice oval: the ice, its lines, the pads round the outside, the blocks round the inside of each turn, the line and
  // the arch over it ---------------------------------------------------------------------------------------------------------
  if (K.rink && !K.track) {
    const rk = K.rink, P = {}, n = Math.max(64, Math.ceil(rk.len / (tier === 1 ? 3 : 1.5)));
    /** A band round the track between two offsets from its middle, y m over the ground: the colour of each edge. */
    const band = (offs, y, colours) => {
      const M = offs.length, pos = new Float32Array((n + 1) * M * 3), cc = new Float32Array((n + 1) * M * 3), ix = [];
      for (let r = 0; r <= n; r++) for (let j = 0; j < M; j++) {
        rk.at((r / n) * rk.len, offs[j], P);
        const i = (r * M + j) * 3, c = colours[j];
        (pos[i] = P.x), (pos[i + 1] = K.heightAt(P.x, P.z) + y), (pos[i + 2] = P.z);
        (cc[i] = c.r), (cc[i + 1] = c.g), (cc[i + 2] = c.b);
      }
      for (let r = 0; r < n; r++) for (let j = 0; j < M - 1; j++) {
        const a = r * M + j, b = a + 1, d = a + M, e = d + 1;
        ix.push(a, b, d, b, e, d);
      }
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(cc, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      return g;
    };
    // the ice: bluer down its middle, where the blades have polished it; white where it meets the snow
    const ice = col("#dcf0f9"), deep = col("#a6d0ea"), white = col(TH.snow);
    const iceM = new THREE.Mesh(band([-rk.w - 0.7, -rk.w, -rk.w * 0.45, 0, rk.w * 0.45, rk.w, rk.w + 0.2], 0.035, [white, ice, deep, deep, deep, ice, ice]), keep(iceMaterial({}, { cuts: 1, low: tier === 1 })));
    iceM.receiveShadow = true;
    iceM.frustumCulled = false;
    root.add(iceM);
    // its lines, in the ice: blue round the inside, red round the outside
    const blue = col("#2f74ff"), redC = col("#ff2f45");
    const lines = new THREE.Mesh(keep(merge([band([-rk.w + 0.06, -rk.w + 0.16], 0.042, [blue, blue]), band([rk.w - 0.3, rk.w - 0.2], 0.042, [redC, redC])])), keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
    lines.frustumCulled = false;
    root.add(lines);
    // the pads round the outside, and the blocks that mark the inside of each turn
    const path = [], blocks = [], np = Math.round((2 * rk.S + 2 * Math.PI * (rk.R + rk.w)) / 1.2);
    for (let k = 0; k <= np; k++) rk.at(((k % np) / np) * rk.len, rk.w + 0.36, P), path.push([P.x, P.z]);
    dress.pads(path, { h: 1 });
    const fans = [];
    for (let k = 0; k < 260; k++) { const q = rk.at(((k * 0.618034) % 1) * rk.len, rk.w + 1.9 + (k % 3) * 1.0, {}), i = rk.at(((k * 0.618034) % 1) * rk.len, 0, {}); fans.push({ x: q.x, z: q.z, f: Math.atan2(i.x - q.x, i.z - q.z) }); }
    dress.crowd(fans, 0.5);
    for (let d = rk.S; d < rk.len; d += 1.15) {
      if (d > rk.S + Math.PI * rk.R && d < 2 * rk.S + Math.PI * rk.R) continue;
      rk.at(d, -rk.w - 0.06, P);
      blocks.push({ x: P.x, y: K.heightAt(P.x, P.z) + 0.09, z: P.z, ry: P.h, sx: 0.17, sy: 0.11, sz: 0.24, color: "#10131c" });
    }
    const blockM = instanced(keep(softBox(1, 1, 1, 0.2)), keep(std({ roughness: 0.6 })), blocks);
    blockM.frustumCulled = false;
    root.add(blockM);
    // the line across the home straight, and the arch over it: a pillar in the infield, one outside the pads
    const a = rk.at(rk.line, -rk.w - 1.1, {}), b = rk.at(rk.line, rk.w + 1.5, {}), wide = Math.abs(b.x - a.x), mid = (a.x + b.x) / 2;
    arch(root, keep, { x: mid, z: a.z, wide, h: 5.6, r: 0.5, front: banner("FINISH", "#0e3b1c", LIME, `${rk.laps} laps`), night, shadow: tier >= 2 });
    const e0 = rk.at(rk.line, -rk.w, {}), e1 = rk.at(rk.line, rk.w, {});
    const lg = keep(new THREE.PlaneGeometry(Math.abs(e1.x - e0.x), 0.3).rotateX(-Math.PI / 2));
    const line = new THREE.Mesh(lg, keep(new THREE.MeshStandardMaterial({ color: "#ff2436", roughness: 0.4, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false })));
    line.position.set((e0.x + e1.x) / 2, 0.045, e0.z);
    root.add(line);
  }

  yield;
  // --- snow cross: the groomed track over the mountain's snow (its lips and banks as they're ridden), the fences, the
  // line and its arch, a dyed line on every lip ----------------------------------------------------------------------------
  if (K.track) {
    const T = K.track, rk = K.rink, P = {}, n = Math.ceil(rk.len / (tier === 1 ? 1.5 : 0.75));
    /** A band round the track: one column per offset from its middle (m), each `ys[j]` m over the snow there, in its colour. */
    const band = (offs, ys, colours, rows = n) => {
      const M = offs.length, pos = new Float32Array((rows + 1) * M * 3), cc = new Float32Array((rows + 1) * M * 3), ix = [];
      for (let r = 0; r <= rows; r++) for (let j = 0; j < M; j++) {
        rk.at((r / rows) * rk.len, offs[j], P);
        const i = (r * M + j) * 3, c = colours[j];
        (pos[i] = P.x), (pos[i + 1] = K.heightAt(P.x, P.z) + ys[j]), (pos[i + 2] = P.z);
        (cc[i] = c.r), (cc[i + 1] = c.g), (cc[i + 2] = c.b);
      }
      for (let r = 0; r < rows; r++) for (let j = 0; j < M - 1; j++) {
        const a = r * M + j, b = a + 1, d = a + M, e = d + 1;
        ix.push(a, b, d, b, e, d);
      }
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(cc, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      return g;
    };
    // the groomed snow (the mountain's own surface, rutted where the machines run), a skirt down each side to the snow
    const w = rk.w, e = w + 0.5, W = col("#ffffff"), offs = [-e, -e, -w, -w * 0.75, -w * 0.5, -w * 0.25, 0, w * 0.25, w * 0.5, w * 0.75, w, e, e];
    const sg = band(offs, offs.map((_, j) => (j === 0 || j === offs.length - 1 ? -0.5 : 0)), offs.map(() => W)), at = new Float32Array((n + 1) * offs.length * 4), up = sg.attributes.normal;
    for (let r = 0; r <= n; r++) offs.forEach((o, j) => at.set([o, Math.abs(Math.abs(o) - w * 0.42) * 1.4, 1, 1], (r * offs.length + j) * 4));
    sg.setAttribute("aSnow", new THREE.BufferAttribute(at, 4));
    let sum = 0;
    for (let i = 0; i < up.count; i += 7) sum += up.getY(i);
    if (sum < 0) { const ix = sg.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; sg.computeVertexNormals(); } // (its face up)
    const snowM = new THREE.Mesh(sg, ground.mat);
    (snowM.receiveShadow = true), (snowM.frustumCulled = false), root.add(snowM);
    // the fences: netting on sprung poles down both sides, a lime tape along its top; the crowd behind them
    const fans = [];
    for (const sd of [-1, 1]) {
      const np = Math.round((2 * rk.S + 2 * Math.PI * (rk.R + sd * (w + 0.42))) / 2), path = [];
      for (let k = 0; k <= np; k++) rk.at(((k % np) / np) * rk.len, sd * (w + 0.42), P), path.push([P.x, P.z]);
      fence(root, keep, path, (x, z) => K.heightAt(x, z), { h: 1.05, shadow: tier >= 2 });
    }
    for (let k = 0; k < 320; k++) { const d = ((k * 0.618034) % 1) * rk.len, q = rk.at(d, w + 2.4 + (k % 3) * 1.05, {}), i = rk.at(d, 0, {}); fans.push({ x: q.x, z: q.z, f: Math.atan2(i.x - q.x, i.z - q.z) }); }
    dress.crowd(fans, 0.6);
    // a dyed line across every lip and every landing's knuckle, and the rollers' crests: where the snow turns is seen
    const blue = col("#1f62ff"), marks = [];
    const across = (d, c) => {
      const q = [];
      for (let j = 0; j <= 8; j++) {
        const off = -w + (j / 8) * 2 * w;
        for (const dd of [d - 0.13, d + 0.13]) {
          rk.at(dd, off, P);
          q.push(P.x, K.heightAt(P.x, P.z) + 0.03, P.z);
        }
      }
      const g = new THREE.BufferGeometry(), ix = [], cc = [];
      for (let j = 0; j < 8; j++) ix.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
      for (let j = 0; j < 18; j++) cc.push(c.r, c.g, c.b);
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(q), 3));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cc), 3));
      g.setIndex(ix);
      return g;
    };
    for (const L of T.lumps) {
      if (L.kind === "table") marks.push(across(L.d + L.up - 0.15, blue), across(L.d + L.up + L.top, blue));
      else for (let k = 0; k < L.n; k++) marks.push(across(L.d + (k + 0.5) * L.gap, blue));
    }
    sprayed(marks, "#1f62ff");
    // the line across the home straight, and the arch over it: a pillar in the infield, one outside the fence
    const a = rk.at(rk.line, -w - 1.3, {}), b = rk.at(rk.line, w + 1.3, {}), wide = Math.abs(b.x - a.x), mid = (a.x + b.x) / 2;
    arch(root, keep, { x: mid, z: a.z, wide, y: [K.heightAt(a.x, a.z), K.heightAt(b.x, b.z)], h: 6.4, r: 0.55, front: banner("FINISH", "#0e3b1c", LIME, `${rk.laps} laps`), night, shadow: tier >= 2 });
    const lg = keep(new THREE.PlaneGeometry(2 * w, 0.4).rotateX(-Math.PI / 2));
    const lineM = new THREE.Mesh(lg, keep(new THREE.MeshStandardMaterial({ color: "#ff2436", roughness: 0.4, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false })));
    lineM.position.set(mid, 0.03, a.z);
    root.add(lineM);
  }
  return { myTargets, stonePool, broomMark };
}
