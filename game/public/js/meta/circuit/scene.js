// The Send Sky Circuit drawn (UNIVERSE.md §4 "The Send Sky Circuit"): the deck on its pylons out over the sea (dark
// asphalt with a faint grid, white edge lines, kerbs striped in the corners), rainbow neon chasing round both edges, the
// barriers' glass and their rainbow rails, an arch over every gate, the start gantry with its five lights and the
// checkered line, the grid's boxes, and the garage: an apron off the main straight's outside and the pit building on it,
// a lit podium a car with the seventeen cars turning on them. Cut into chunks a sector long (culled one by one); the neon's
// brightness follows the night (neon.js). A browser module (canvas textures); its numbers are track.js's.
//
//   const sc = buildCircuit({ scene, T: TRACK });   sc.update(dt, t, night, reduced);  sc.lights(n, on)  sc.podiums
import * as THREE from "three";
import { PAL, toy, neon, whitenNeon } from "../mats.js";
import { neonTube } from "../neon.js";
import { brandMats, sticker } from "../brand.js";
import { CARS } from "./cars.js";

const HSV = /* glsl */ `
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}`;
/** The rainbow neon: its hue from the arc length (a full spectrum every `uWave` m), chasing round as time goes. */
function rainbowMat() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uGlow: { value: 2.4 }, uWave: { value: 220 }, ...THREE.UniformsLib.fog },
    vertexShader: /* glsl */ `
      attribute float aS;
      varying float vS;
      #include <fog_pars_vertex>
      void main() {
        vS = aS;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uGlow, uWave;
      varying float vS;
      #include <fog_pars_fragment>
      ${HSV}
      void main() {
        float h = fract(vS / uWave - uT * 0.05);
        gl_FragColor = vec4(hsv2rgb(vec3(h, 0.82, 1.0)) * uGlow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    fog: true,
  });
  m.name = "Neon_rainbow";
  return m;
}

function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** The deck's asphalt: dark, flecked, a faint cyan grid; across it the white edge lines (u: 0 the left footing … 1 the right). */
function asphalt(u0, u1) {
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#17142a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const v = 18 + Math.random() * 30;
      g.fillStyle = `rgb(${v},${v - 2},${v + 14})`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
    }
    g.fillStyle = "rgba(0,229,255,0.16)";
    for (let k = 0; k < 4; k++) g.fillRect(0, (k * h) / 4, w, 1.5);
    g.fillStyle = "#e9ecf6";
    for (const u of [u0, u1]) g.fillRect(u * w - 2, 0, 4, h);
    g.fillStyle = "#0c0a18";
    g.fillRect(0, 0, u0 * w - 3, h);
    g.fillRect(u1 * w + 3, 0, w, h);
  }, true);
  map.wrapS = THREE.ClampToEdgeWrapping;
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.62, metalness: 0.08, color: 0xffffff });
  m.name = "CircuitDeck";
  return m;
}

const vec = (a) => new THREE.Float32BufferAttribute(a, 3);
function geo(pos, idx, extra = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", vec(pos));
  for (const [k, [a, n]] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
/** A strip along samples [i0, i1] (wrapped): `across(i, f)` gives the point at sample i, f the cross-index; rows of `cols`. */
function strip(T, i0, i1, cols, across, attrs = {}) {
  const pos = [], idx = [], ex = Object.fromEntries(Object.entries(attrs).map(([k, [, n]]) => [k, [[], n]]));
  const rows = i1 - i0 + 1;
  for (let r = 0; r < rows; r++) {
    const i = (i0 + r) % T.N;
    for (let c = 0; c < cols; c++) {
      pos.push(...across(i, c));
      for (const [k, [fn]] of Object.entries(attrs)) ex[k][0].push(...[fn(i, c, i0 + r)].flat());
    }
  }
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  return geo(pos, idx, ex);
}

export function buildCircuit({ scene, T, colliders = null, stream = null }) {
  const group = new THREE.Group();
  group.name = "circuit";
  scene.add(group);
  const C = T.C, half = T.half, foot = 0.7, slab = C.slab, wallH = C.wall;
  const X = T.X, Y = T.Y, Z = T.Z, N = T.N, step = T.step;
  const fr = new Array(N);
  for (let i = 0; i < N; i++) fr[i] = T.at(i * step, {});
  const ap = T.apron;
  const inGap = (s) => s >= ap.gap[0] && s <= ap.gap[1];
  const point = (i, off, dy = 0) => {
    const f = fr[i], b = Math.tan(f.bank);
    return [f.x + f.rx * off, f.y + off * b + dy, f.z + f.rz * off];
  };
  const W0 = half + foot; // the deck's edge (the barriers stand on its footings)
  const u0 = foot / (2 * W0) + 0.012, u1 = 1 - u0;
  const deckMat = asphalt(u0, u1);
  const sideMat = toy(PAL.ink, { rough: 0.55, rim: PAL.cyan, rimStrength: 0.2 });
  const rainbow = rainbowMat();
  const glass = new THREE.MeshStandardMaterial({ color: new THREE.Color("#7fe8ff"), transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide });
  glass.name = "CircuitGlass";
  const kerbMat = toy("#ffffff", { vertexColors: true, rough: 0.45, rimStrength: 0 });
  const chunks = [];
  const per = Math.ceil(N / C.gates);
  for (let k = 0; k < C.gates; k++) {
    const i0 = k * per, i1 = Math.min(N, (k + 1) * per); // (rows i0..i1: the last row is the next chunk's first)
    const ch = new THREE.Group();
    ch.name = `circuit-${k}`;
    // the deck's top (five across: footing, edge line, middle, edge line, footing), its sides and its underside
    const cross = [-W0, -half, 0, half, W0];
    const top = strip(T, i0, i1, cross.length, (i, c) => point(i, cross[c]), { uv: [(i, c, r) => [[0, u0, 0.5, u1, 1][c], (r * step) / 9], 2] });
    ch.add(new THREE.Mesh(top, deckMat));
    const side = strip(T, i0, i1, 6, (i, c) => {
      const o = c < 3 ? -W0 : W0, dy = [0, -slab * 0.5, -slab, -slab, -slab * 0.5, 0][c];
      return point(i, o * (c === 2 || c === 3 ? 0.92 : 1), dy);
    });
    side.index.array.reverse(); // (faces out and down)
    side.computeVertexNormals();
    ch.add(new THREE.Mesh(side, sideMat));
    // the rainbow: a line on each edge of the deck, a band down each side of the slab, the barriers' rails
    for (const sx of [-1, 1]) {
      const line = strip(T, i0, i1, 2, (i, c) => point(i, sx * (half - 0.15 - c * 0.28), 0.012), { aS: [(i, c, r) => r * step, 1] });
      ch.add(new THREE.Mesh(line, rainbow));
      const band = strip(T, i0, i1, 2, (i, c) => point(i, sx * (W0 + 0.01), -slab * 0.18 - c * 0.22), { aS: [(i, c, r) => r * step, 1] });
      ch.add(new THREE.Mesh(band, rainbow));
    }
    // the barriers: glass, a rail on top (none across the apron's gap)
    for (const sx of [-1, 1]) {
      const runs = [];
      let start = -1;
      for (let r = i0; r <= i1; r++) {
        const i = r % N, open = sx === ap.side && inGap(i * step);
        if (!open && start < 0) start = r;
        if ((open || r === i1) && start >= 0) runs.push([start, open ? r - 1 : r]), (start = -1);
      }
      for (const [a, b] of runs) {
        if (b - a < 1) continue;
        const o = sx * (half + 0.2);
        ch.add(new THREE.Mesh(strip(T, a, b, 2, (i, c) => point(i, o, c * wallH)), glass));
        const rail = strip(T, a, b, 4, (i, c) => point(i, o + sx * [-0.09, -0.09, 0.09, 0.09][c], wallH + [0, 0.12, 0.12, 0][c]), { aS: [(i, c, r) => r * step, 1] });
        ch.add(new THREE.Mesh(rail, rainbow));
      }
    }
    // kerbs in the corners: stripes a sample long, white and the rainbow's colour there
    const kp = [], ki = [], kc = [];
    for (let r = i0; r < i1; r++) {
      const i = r % N;
      if (Math.abs(T.K[i]) < 1 / 170) continue;
      for (const sx of [-1, 1]) {
        const base = kp.length / 3;
        const j = (i + 1) % N;
        for (const [ii, o] of [[i, half - 1.15], [i, half - 0.05], [j, half - 1.15], [j, half - 0.05]]) kp.push(...point(ii, sx * o, 0.03));
        const white = (Math.floor(i / 2) & 1) === 0, c = new THREE.Color().setHSL(((i * step) / 220) % 1, 0.9, 0.55);
        for (let q = 0; q < 4; q++) kc.push(...(white ? [0.95, 0.95, 0.98] : [c.r, c.g, c.b]));
        ki.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    if (ki.length) ch.add(new THREE.Mesh(geo(kp, ki, { color: [kc, 3] }), kerbMat));
    // one draw each for the chunk's rainbow (edge lines, slab bands, rails) and its glass
    for (const m of [rainbow, glass]) {
      const parts = ch.children.filter((o) => o.material === m);
      if (parts.length < 2) continue;
      for (const o of parts) ch.remove(o);
      ch.add(new THREE.Mesh(mergeAll(parts.map((o) => o.geometry)), m));
      for (const o of parts) o.geometry.dispose();
    }
    for (const o of ch.children) (o.receiveShadow = o.material === deckMat), (o.frustumCulled = true);
    group.add(ch);
    chunks.push(ch);
  }
  // the distance streamer (stream.js): a chunk in full within 160 m; further out its deck, sides and kerbs merged into
  // one stand-in (the asphalt's colour) beside its own rainbow (the same neon, one draw), the faint glass left out
  if (stream) {
    const box = new THREE.Box3();
    chunks.forEach((ch, k) => {
      const rb = ch.children.find((o) => o.material === rainbow);
      const show = stream.swap(ch);
      box.setFromObject(ch);
      ch.userData.entry = stream.add({
        id: `circuit:${k}`,
        bounds: [box.min.x, box.min.z, box.max.x, box.max.z],
        y: box.max.y + 10,
        near: 160,
        far: 2400,
        lite: () => {
          const l = stream.liteOf(ch, { skip: (o) => o === rb, tint: (m) => (m === deckMat ? DECK_TINT : null) }) ?? new THREE.Group();
          l.userData.stream = true;
          if (rb) {
            const r = new THREE.Mesh(rb.geometry, rainbow);
            r.matrixAutoUpdate = false;
            l.add(r);
          }
          ch.add(l);
          show.lite = l;
        },
        show,
      });
    });
  }

  // --- the arches over the gates (one mesh, their colours per vertex) -------------------------------------------------
  const archMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1, 1, 1) });
  archMat.name = "Neon_arches";
  {
    const parts = [];
    for (const g of T.gates) {
      if (g.k === 0) continue;
      const f = T.at(g.s, {}), R = half + 1.4, tor = new THREE.TorusGeometry(R, 0.16, 6, 28, Math.PI);
      const c = new THREE.Color().setHSL(g.k / C.gates, 0.9, 0.55).multiplyScalar(1.6);
      const n = tor.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      tor.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const m = new THREE.Matrix4().makeRotationY(f.yaw + Math.PI / 2);
      m.premultiply(new THREE.Matrix4().makeRotationZ(0));
      tor.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(f.rx, f.rz)));
      tor.rotateZ(0);
      tor.applyMatrix4(new THREE.Matrix4().makeTranslation(f.x, f.y + 0.2, f.z));
      parts.push(tor);
      // its two feet
      for (const sx of [-1, 1]) {
        const ft = new THREE.CylinderGeometry(0.22, 0.3, 0.5, 8);
        const fc = new Float32Array(ft.attributes.position.count * 3).fill(0.06);
        ft.setAttribute("color", new THREE.BufferAttribute(fc, 3));
        ft.deleteAttribute("uv");
        ft.translate(f.x + f.rx * sx * R, f.y + 0.25 + sx * R * Math.tan(f.bank), f.z + f.rz * sx * R);
        parts.push(ft);
      }
    }
    for (const p of parts) p.deleteAttribute("uv");
    const merged = mergeAll(parts);
    const arches = new THREE.Mesh(merged, archMat);
    arches.name = "arches";
    whitenNeon(arches); // (a rainbow of gates: in the worlds, the pink ones are white; mats.js)
    group.add(arches);
  }

  // --- the pylons: a column under the deck every 44 m, down into the sea, a neon ring round its top --------------------
  {
    const every = Math.round(44 / step), list = [];
    for (let i = 0; i < N; i += every) list.push(fr[i]);
    const colG = new THREE.CylinderGeometry(1.0, 1.3, 1, 12, 1, true).translate(0, -0.5, 0);
    const capG = new THREE.BoxGeometry(W0 * 1.6, 0.8, 2.6);
    const ringG = new THREE.TorusGeometry(1.15, 0.09, 6, 20).rotateX(Math.PI / 2);
    const col = new THREE.InstancedMesh(colG, toy("#1b2a1d", { rough: 0.6, rim: PAL.lime, rimStrength: 0.25 }), list.length);
    const cap = new THREE.InstancedMesh(capG, sideMat, list.length);
    const ring = new THREE.InstancedMesh(ringG, neonTube("#ffffff"), list.length * 2);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((f, n) => {
      const bottom = f.y - slab - 0.4, h = bottom + 9;
      q.setFromAxisAngle(up, 0);
      mtx.compose(p.set(f.x, bottom, f.z), q, sc.set(1, h, 1));
      col.setMatrixAt(n, mtx);
      q.setFromAxisAngle(up, f.yaw);
      mtx.compose(p.set(f.x, f.y - slab - 0.1, f.z), q, sc.set(1, 1, 1));
      cap.setMatrixAt(n, mtx);
      mtx.compose(p.set(f.x, bottom - 0.6, f.z), new THREE.Quaternion(), sc.set(1, 1, 1));
      ring.setMatrixAt(n * 2, mtx);
      mtx.compose(p.set(f.x, bottom - h * 0.55, f.z), new THREE.Quaternion(), sc.set(1.08, 1, 1.08));
      ring.setMatrixAt(n * 2 + 1, mtx);
    });
    for (const m of [col, cap, ring]) (m.frustumCulled = false), group.add(m);
  }

  // --- the start: the checkered line, the grid's boxes, the gantry with its five lights and its sign ---------------------
  const startF = T.at(0, {});
  {
    const sq = 1.2, cols = Math.round((2 * half) / sq), pos = [], idx = [], col = [];
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < cols; c++) {
        const o0 = -half + c * sq, o1 = o0 + sq, s0 = -sq + r * sq, s1 = s0 + sq, base = pos.length / 3;
        for (const [s, o] of [[s0, o0], [s0, o1], [s1, o0], [s1, o1]]) {
          const f = T.at(s, {});
          pos.push(f.x + f.rx * o, f.y + o * Math.tan(f.bank) + 0.02, f.z + f.rz * o);
        }
        const w = (r + c) % 2 ? 0.95 : 0.04;
        for (let k = 0; k < 4; k++) col.push(w, w, w);
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    // the grid's boxes: a white bracket at each
    for (const g of T.grid) {
      for (const [a0, a1, b0, b1] of [[-1.3, 1.3, 1.6, 1.85], [-1.3, -1.12, -1.5, 1.85], [1.12, 1.3, -1.5, 1.85]]) {
        const base = pos.length / 3;
        for (const [s, o] of [[b0, a0], [b0, a1], [b1, a0], [b1, a1]]) {
          const f = T.at(g.s + s, {});
          pos.push(f.x + f.rx * (g.off + o), f.y + (g.off + o) * Math.tan(f.bank) + 0.02, f.z + f.rz * (g.off + o));
        }
        for (let k = 0; k < 4; k++) col.push(0.92, 0.93, 0.97);
        idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    group.add(new THREE.Mesh(geo(pos, idx, { color: [col, 3] }), kerbMat));
  }
  const gantry = new THREE.Group();
  gantry.name = "gantry";
  gantry.position.set(startF.x, startF.y, startF.z);
  gantry.rotation.y = startF.yaw;
  const frame = toy(PAL.ink2, { rough: 0.45, metal: 0.3, rim: PAL.cyan, rimStrength: 0.35 });
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8.2, 0.7), frame);
    leg.position.set(sx * (half + 1.3), 4.1, 0);
    gantry.add(leg);
  }
  const beamG = new THREE.Mesh(new THREE.BoxGeometry(2 * half + 3.4, 1.6, 0.9), frame);
  beamG.position.y = 8.6;
  gantry.add(beamG);
  const lightOff = toy("#3a0610", { rough: 0.3, rimStrength: 0 }), lightRed = neon("#ff1638", 4.5), lightGreen = neon("#39ff8a", 3.5);
  const bulbs = [];
  for (let n = 0; n < 5; n++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 10), lightOff);
    b.position.set((n - 2) * 1.3, 8.6, -0.52);
    gantry.add(b);
    bulbs.push(b);
  }
  const bm = brandMats();
  if (bm) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.1), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 128, (g, w, h) => {
      g.fillStyle = "#141a12";
      g.fillRect(0, 0, w, h);
      g.font = "italic 900 84px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = PAL.lime;
      g.fillText("SEND SKY CIRCUIT", w / 2, h / 2 + 4);
    }), transparent: false }));
    sign.material.color.setScalar(1.6);
    sign.position.set(0, 9.9, 0.46);
    sign.rotation.y = 0;
    gantry.add(sign);
    const back = sign.clone();
    back.position.z = -0.46;
    back.rotation.y = Math.PI;
    gantry.add(back);
    for (const sx of [-1, 1]) {
      const mk = sticker(bm.mark, 1.2, 1.2);
      if (!mk) continue;
      mk.position.set(sx * (half - 0.8), 9.9, -0.47);
      mk.rotation.y = Math.PI;
      gantry.add(mk);
    }
  }
  group.add(gantry);
  if (stream) stream.object(gantry, { id: "circuit:gantry", at: [startF.x, startF.z], y: startF.y + 12, near: 150, far: 1500 });

  // --- the apron and the garage ---------------------------------------------------------------------------------------
  const sd = ap.side, apF0 = T.at(ap.s0, {}), apF1 = T.at(ap.s1, {});
  const apPt = (f, o, dy = 0) => [f.x + f.rx * sd * o, ap.y + dy, f.z + f.rz * sd * o];
  {
    const o0 = W0, o1 = half + ap.depth;
    const quad = [apPt(apF0, o0), apPt(apF0, o1), apPt(apF1, o0), apPt(apF1, o1)];
    const len = ap.s1 - ap.s0;
    const top = geo(quad.flat(), sd > 0 ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2], { uv: [[0.5, 0, 1, 0, 0.5, len / 9, 1, len / 9], 2] });
    group.add(Object.assign(new THREE.Mesh(top, deckMat), { receiveShadow: true }));
    // its sides and underside: a box under it
    const mid = T.at((ap.s0 + ap.s1) / 2, {}), oc = (o0 + o1) / 2;
    const under = new THREE.Mesh(new THREE.BoxGeometry(o1 - o0, slab, len), sideMat);
    under.position.set(mid.x + mid.rx * sd * oc, ap.y - slab / 2 - 0.01, mid.z + mid.rz * sd * oc);
    under.rotation.y = mid.yaw;
    group.add(under);
    // its barrier: the ends and the back, glass and a rail; the deck's own barrier either side of the gap
    const edges = [
      [apPt(apF0, o0), apPt(apF0, o1)],
      [apPt(apF1, o0), apPt(apF1, o1)],
      [apPt(apF0, o1), apPt(apF1, o1)],
    ];
    for (const [a, b] of edges) {
      const g = geo([...a, ...b, a[0], a[1] + wallH, a[2], b[0], b[1] + wallH, b[2]], [0, 1, 2, 1, 3, 2]);
      group.add(new THREE.Mesh(g, glass));
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, Math.hypot(b[0] - a[0], b[2] - a[2])), neonTube(PAL.cyan));
      rail.position.set((a[0] + b[0]) / 2, a[1] + wallH + 0.06, (a[2] + b[2]) / 2);
      rail.rotation.y = Math.atan2(b[0] - a[0], b[2] - a[2]);
      group.add(rail);
    }
  }
  const G = ap.garage;
  const garage = new THREE.Group();
  garage.name = "garage";
  garage.position.set(G.x, G.y, G.z);
  garage.rotation.y = G.ry; // (its open front, local +z, faces the track)
  const ink = toy(PAL.ink, { rough: 0.5, rim: PAL.lime, rimStrength: 0.3 });
  const floorM = toy("#4a3f6e", { rough: 0.22, metal: 0.25, rimStrength: 0, emissive: "#1c1530" });
  const wallT = 0.5;
  const parts = [
    [G.w, G.h, wallT, 0, G.h / 2, -G.d / 2], // the back
    [wallT, G.h, G.d, -G.w / 2, G.h / 2, 0], // the ends
    [wallT, G.h, G.d, G.w / 2, G.h / 2, 0],
    [G.w + 1, 0.6, G.d + 2, 0, G.h + 0.3, 0.6], // the roof, out over the front
  ];
  for (const [w, h, d, x, y, z] of parts) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ink);
    b.position.set(x, y, z);
    garage.add(b);
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(G.w, 0.12, G.d), floorM);
  floor.position.y = 0.06;
  garage.add(floor);
  // neon along the roof's edge and the walls' fronts, the sign over the front
  for (const [w, h, d, x, y, z, c] of [[G.w + 1, 0.14, 0.14, 0, G.h - 0.02, G.d / 2 + 1.6, PAL.lime], [0.14, G.h, 0.14, -G.w / 2, G.h / 2, G.d / 2, "#ffffff"], [0.14, G.h, 0.14, G.w / 2, G.h / 2, G.d / 2, "#ffffff"]]) {
    const n = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), neonTube(c));
    n.position.set(x, y, z);
    garage.add(n);
  }
  if (bm) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(16, 2), new THREE.MeshBasicMaterial({ map: canvasTex(1024, 128, (g, w, h) => {
      g.fillStyle = "#141a12";
      g.fillRect(0, 0, w, h);
      g.font = "italic 900 88px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#ffffff";
      g.fillText("SEND GARAGE", w / 2, h / 2 + 4);
    }) }));
    sign.material.color.setScalar(1.5);
    sign.position.set(0, G.h - 1.4, G.d / 2 + 1.62);
    garage.add(sign);
  }
  // the podiums: one a car, lit, the cars turning on them, a name board over each
  const podiums = [];
  const podM = toy("#3b3158", { rough: 0.25, metal: 0.4, rim: PAL.cyan, rimStrength: 0.4 });
  const gap = G.w / CARS.length;
  const rowsN = Math.ceil(CARS.length / 2), TH = rowsN * 200; // (the name boards' atlas: two a row)
  const boards = [], boardTex = canvasTex(1024, TH, (g, w, h) => {
    CARS.forEach((c, i) => {
      const x = (i % 2) * 512, y = Math.floor(i / 2) * 200;
      g.fillStyle = "#141a12";
      g.fillRect(x, y, 512, 200);
      g.fillStyle = c.accent;
      g.fillRect(x, y + 186, 512, 14);
      g.textAlign = "center";
      g.fillStyle = "#ffffff";
      g.font = "italic 900 54px system-ui, sans-serif";
      g.fillText(c.name.replace(/^Send /, "").toUpperCase(), x + 256, y + 86);
      g.font = "600 34px system-ui, sans-serif";
      g.fillStyle = "#c9c2e8";
      g.fillText(c.cls, x + 256, y + 146);
    });
  });
  const boardMat = new THREE.MeshBasicMaterial({ map: boardTex });
  boardMat.color.setScalar(1.3);
  CARS.forEach((c, i) => {
    const x = -G.w / 2 + gap * (i + 0.5);
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 3.1, 0.22, 36), podM);
    pod.position.set(x, 0.23, -1.5);
    garage.add(pod);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.0, 0.06, 6, 48).rotateX(Math.PI / 2), neonTube(c.accent));
    rim.position.set(x, 0.34, -1.5);
    garage.add(rim);
    const turn = new THREE.Group();
    turn.position.set(x, 0.34, -1.5);
    garage.add(turn);
    const b = new THREE.PlaneGeometry(4.6, 1.8);
    const u = (i % 2) * 0.5, v = 1 - (Math.floor(i / 2) * 200) / TH;
    const uv = b.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u + uv.getX(k) * 0.5, v - (1 - uv.getY(k)) * (200 / TH));
    b.translate(x, G.h - 3.2, -3.5);
    boards.push(b);
    podiums.push({ i, car: c, turn, local: new THREE.Vector3(x, 0, 0.8) });
  });
  garage.add(new THREE.Mesh(mergeAll(boards), boardMat));
  // light panels in the ceiling over each podium (the bloom makes them glow; the garage is lit at night)
  const panels = CARS.map((c, i) => new THREE.PlaneGeometry(4.2, 7).rotateX(Math.PI / 2).translate(-G.w / 2 + gap * (i + 0.5), G.h - 0.02, -1.5));
  for (const p of panels) p.deleteAttribute("uv");
  const lightM = new THREE.MeshBasicMaterial({ color: new THREE.Color("#e9f4ff").multiplyScalar(1.7) });
  lightM.name = "Neon_garageLights";
  garage.add(new THREE.Mesh(mergeAll(panels), lightM));
  group.add(garage);
  garage.updateMatrixWorld(true);
  for (const p of podiums) p.world = garage.localToWorld(p.local.clone());
  // (the seventeen cars and the building: in full within 110 m, one merged stand-in to 900 m: index.js adds the cars first)
  const garageEntry = stream ? { add: () => stream.object(garage, { id: "circuit:garage", at: [G.x, G.z], r: G.w / 2, y: G.y + 20, near: 110, far: 900, cell: 0.08 }) } : null;

  // --- colliders for walkers: the garage's walls and roof -----------------------------------------------------------
  const cols = [];
  if (colliders) {
    const cs = Math.cos(G.ry), sn = Math.sin(G.ry);
    const toW = (x, z) => [G.x + x * cs + z * sn, G.z - x * sn + z * cs];
    for (const [w, h, d, x, y, z] of parts) {
      const [wx, wz] = toW(x, z);
      cols.push(colliders.box({ x: wx, z: wz, ry: G.ry, hw: w / 2, hd: d / 2, y0: G.y + y - h / 2, y1: G.y + y + h / 2, walk: true, wall: true }));
    }
  }

  // --- each frame: the neon's brightness and chase, the lights, the cars turning --------------------------------------
  let lightsN = -1, lightsGo = false;
  return {
    group,
    chunks,
    podiums,
    garage,
    garageEntry,
    gantry,
    /** The start lights: n red (0–5), or `go` (all green a moment, then out). */
    lights(n, go = false) {
      if (n === lightsN && go === lightsGo) return;
      lightsN = n;
      lightsGo = go;
      bulbs.forEach((b, k) => (b.material = go ? lightGreen : k < n ? lightRed : lightOff));
    },
    update(dt, t, night = 0, reduced = false) {
      rainbow.uniforms.uT.value = reduced ? 0 : t;
      rainbow.uniforms.uGlow.value = 1.5 + 2.2 * night;
      archMat.color.setScalar(0.7 + 1.1 * night);
      if (!reduced && this.garageEntry?.full !== false) for (const p of podiums) p.turn.rotation.y += dt * 0.25; // (not while the garage is a stand-in)
    },
    dispose() {
      for (const c of cols) colliders?.remove(c);
      scene.remove(group);
    },
  };
}

const DECK_TINT = new THREE.Color("#17142a");
function mergeAll(gs) {
  // (a small mergeGeometries: positions, normals and colours or uvs, all indexed)
  const keys = Object.keys(gs[0].attributes);
  let nv = 0, ni = 0;
  for (const g of gs) (nv += g.attributes.position.count), (ni += g.index ? g.index.count : g.attributes.position.count);
  const out = new THREE.BufferGeometry(), idx = new Uint32Array(ni), arrs = {};
  for (const k of keys) arrs[k] = new Float32Array(nv * gs[0].attributes[k].itemSize);
  let ov = 0, oi = 0;
  for (const g of gs) {
    for (const k of keys) arrs[k].set(g.attributes[k].array, ov * g.attributes[k].itemSize);
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi++] = g.index.array[i] + ov;
    else for (let i = 0; i < n; i++) idx[oi++] = i + ov;
    ov += n;
  }
  for (const k of keys) out.setAttribute(k, new THREE.BufferAttribute(arrs[k], gs[0].attributes[k].itemSize));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}
