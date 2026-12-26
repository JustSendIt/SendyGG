// The Send Spire drawn (UNIVERSE.md §4 "The Send Spire"): the granite tower from site.js's own table (so what you see is
// what you stand on and climb), its face streaked and speckled, snow on its ledges high up and on its summit; every
// route's holds (chalked where hands go), bolts and anchors, the crack you jam; the BASE prow over the face, the kiosks
// on the base ledge and the summit, the haul line between them, and the landing zone's target and windsock on the field.
//
//   const sc = buildSpire({ scene, S, groundAt });  sc.update(camera, t, reduced);  sc.target(hold | null, kind);  sc.dispose()
import * as THREE from "three";
import { HAUL_U, HOLDS } from "./site.js";
import { pin as clamp } from "../../helpers.js";

const TAU = Math.PI * 2;
function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** A tileable granite speckle (canvas), shared. */
let GRANITE = null;
function granite() {
  if (GRANITE) return GRANITE;
  const N = 256, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const g = cv.getContext("2d"), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      // grains: feldspar (pinkish), quartz (pale), biotite (dark flecks), over a soft mottle (tileable: wrapped noise)
      const m = 0.5 * vnoise((x / N) * 8, (y / N) * 8) + 0.5 * vnoise(((x + N / 2) % N) / 16, ((y + N / 3) % N) / 16);
      const r = hash(x * 7 + 3, y * 13 + 5), dark = r < 0.05 ? 0.72 : r > 0.94 ? 1.12 : 1;
      const v = (0.82 + 0.22 * m) * dark;
      img.data[k] = clamp(232 * v + (r > 0.85 && r < 0.93 ? 14 : 0), 0, 255);
      img.data[k + 1] = clamp(226 * v, 0, 255);
      img.data[k + 2] = clamp(220 * v - (r > 0.85 && r < 0.93 ? 8 : 0), 0, 255);
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  GRANITE = new THREE.CanvasTexture(cv);
  GRANITE.wrapS = GRANITE.wrapT = THREE.RepeatWrapping;
  GRANITE.colorSpace = THREE.SRGBColorSpace;
  GRANITE.anisotropy = 4;
  return GRANITE;
}
/** A sign's face: a canvas with its lines (the first big). */
function signTex(lines, { w = 512, h = 256, bg = "#160b2e", fg = "#f4f7ff", accent = "#9ee81f" } = {}) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = accent;
  g.lineWidth = 10;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((t, i) => {
    g.fillStyle = i === 0 ? accent : fg;
    g.font = `${i === 0 ? 900 : 700} ${i === 0 ? 52 : 30}px system-ui, sans-serif`;
    g.fillText(t, w / 2, i === 0 ? h * 0.3 : h * 0.3 + 26 + i * 40);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildSpire({ scene, S, groundAt = () => 0 }) {
  const group = new THREE.Group();
  group.name = "sendSpire";
  scene.add(group);
  const [cx, cz] = S.center, NT = S.nt, Y = S.rows, NY = Y.length;
  const disposables = [];
  const keep = (o) => (disposables.push(o), o);

  // --- the rock: the table's grid (θ round × rows up), closed round ----------------------------------------------------
  const pos = new Float32Array((NT + 1) * NY * 3), uv = new Float32Array((NT + 1) * NY * 2), col = new Float32Array((NT + 1) * NY * 3);
  for (let i = 0; i <= NT; i++) {
    const th = (i / NT) * TAU, ct = Math.cos(th), st = Math.sin(th);
    for (let j = 0; j < NY; j++) {
      const r = S.rhoIJ(i % NT, j), k = i * NY + j;
      pos[k * 3] = cx + ct * r;
      pos[k * 3 + 1] = Y[j];
      pos[k * 3 + 2] = cz + st * r;
      // the texture: round the spire by arc length and up by height on its walls; from above on the summit's cap and
      // the base's scree (a wall's mapping would smear there)
      const flat = Y[j] > S.top - 0.01 || Y[j] < S.base;
      uv[k * 2] = flat ? (cx + ct * r) / 4 : (th * 70) / 4;
      uv[k * 2 + 1] = flat ? (cz + st * r) / 4 : Y[j] / 4;
    }
  }
  const idx = [];
  for (let i = 0; i < NT; i++)
    for (let j = 0; j < NY - 1; j++) {
      const a = i * NY + j, b = (i + 1) * NY + j, c = a + 1, d = b + 1;
      idx.push(a, c, b, b, c, d);
    }
  const geo = keep(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // the colours: warm granite, darker water streaks down the face, lichen on the low ledges, snow where it's flat up high
  const nrm = geo.attributes.normal.array;
  for (let i = 0; i <= NT; i++) {
    const th = (i / NT) * TAU;
    for (let j = 0; j < NY; j++) {
      const k = i * NY + j, y = Y[j], ny = nrm[k * 3 + 1];
      const streak = vnoise(th * 60, y / 140) * vnoise(th * 23 + 5, y / 40);
      const band = 0.06 * Math.sin(y / 23 + vnoise(th * 4, y / 60) * 3);
      let r = 0.6 + band, g = 0.56 + band, b = 0.52 + band;
      const dark = 0.75 + 0.25 * (1 - streak * 1.4);
      r *= dark;
      g *= dark;
      b *= dark * 1.02;
      if (ny > 0.55 && y < 300) {
        const l = vnoise(th * 30, y / 7) * 0.6;
        (r = r * (1 - l) + 0.42 * l), (g = g * (1 - l) + 0.5 * l), (b = b * (1 - l) + 0.3 * l);
      }
      const snow = clamp((ny - 0.55) / 0.25, 0, 1) * clamp((y - 220) / 140, 0, 1) + (y > S.top - 0.1 ? 1 : 0);
      if (snow > 0) {
        const s = clamp(snow, 0, 1);
        (r = r * (1 - s) + 0.95 * s), (g = g * (1 - s) + 0.97 * s), (b = b * (1 - s) + 1 * s);
      }
      col[k * 3] = r;
      col[k * 3 + 1] = g;
      col[k * 3 + 2] = b;
    }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const rockMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, map: granite(), roughness: 0.93, metalness: 0 }));
  const rock = new THREE.Mesh(geo, rockMat);
  rock.castShadow = rock.receiveShadow = true;
  rock.name = "spireRock";
  group.add(rock);

  // --- the BASE prow over the face at the summit ------------------------------------------------------------------------
  const bx = S.exit.box;
  const prowGeo = keep(new THREE.BoxGeometry(bx.hw * 2, bx.y1 - bx.y0, bx.hd * 2, 4, 2, 8));
  {
    // knock its corners about a little (rock, not a plank), and keep the deck flat
    const p = prowGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 0) p.setXYZ(i, x * (0.85 + 0.15 * hash(i, 3)), y - 0.6 * hash(i, 9) * (z / bx.hd + 1), z);
    }
    prowGeo.computeVertexNormals();
  }
  const prow = new THREE.Mesh(prowGeo, keep(new THREE.MeshStandardMaterial({ color: 0x9d948b, map: granite(), roughness: 0.9 })));
  prow.position.set(bx.x, (bx.y0 + bx.y1) / 2, bx.z);
  prow.rotation.y = bx.ry;
  prow.castShadow = prow.receiveShadow = true;
  group.add(prow);
  // the exit's lip, painted: where you stand to go
  const lip = new THREE.Mesh(keep(new THREE.PlaneGeometry(bx.hw * 2 - 0.2, 0.35)), keep(new THREE.MeshBasicMaterial({ color: 0xff2bd6 })));
  lip.rotation.x = -Math.PI / 2;
  lip.position.set(S.exit.tip.x - S.exit.dir[0] * 0.3, S.top + 0.02, S.exit.tip.z - S.exit.dir[1] * 0.3);
  lip.rotation.z = -bx.ry;
  group.add(lip);

  // --- the holds, the bolts, the anchors, the cracks --------------------------------------------------------------------
  const blob = keep(new THREE.IcosahedronGeometry(1, 1));
  {
    const p = blob.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 0.75 + 0.45 * hash(Math.round(p.getX(i) * 50), Math.round(p.getY(i) * 50 + p.getZ(i) * 31));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, Math.max(-0.15, p.getZ(i) * k));
    }
    blob.computeVertexNormals();
  }
  const all = S.routes.flatMap((R) => R.holds.map((h) => ({ R, h })));
  const holdMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, map: granite() }));
  const holds = new THREE.InstancedMesh(blob, holdMat, all.length);
  holds.name = "spireHolds";
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), C3 = new THREE.Color();
  const P = { x: 0, y: 0, z: 0 }, N = { x: 0, y: 0, z: 0 };
  const placeOn = (u, y, out = 0) => {
    S.facePoint(u, y, P);
    S.faceNormal(u, y, N);
    V.set(P.x + N.x * out, P.y + N.y * out, P.z + N.z * out);
    Q.setFromUnitVectors(Z, Sc.set(N.x, N.y, N.z));
    return V;
  };
  all.forEach(({ h }, i) => {
    const K = HOLDS[h.kind], s = K.size;
    placeOn(h.u, h.y, s * 0.25);
    const wide = h.kind === "lip" ? 2.2 : h.kind === "crack" ? 0.7 : h.kind === "sloper" ? 1.3 : 1.15;
    Sc.set(s * wide, s * (h.kind === "crimp" || h.kind === "edge" ? 0.42 : 0.8), s * 0.55);
    M4.compose(V, Q, Sc);
    holds.setMatrixAt(i, M4);
    // hand holds chalked white (you can see the line), feet's nubs the rock's own
    const chalk = K.footOnly ? 0 : h.kind === "lip" ? 0.25 : 0.75;
    C3.setRGB(0.66 + 0.33 * chalk, 0.62 + 0.36 * chalk, 0.58 + 0.4 * chalk);
    holds.setColorAt(i, C3);
  });
  holds.castShadow = true;
  group.add(holds);
  const boltList = S.routes.flatMap((R) => R.bolts.map((b) => ({ ...b, anchor: false })).concat(R.anchors.flatMap((a) => [{ u: a.u - 0.15, y: a.y, anchor: true }, { u: a.u + 0.15, y: a.y + 0.05, anchor: true }])));
  const boltGeo = keep(new THREE.TorusGeometry(0.035, 0.011, 6, 12));
  const bolts = new THREE.InstancedMesh(boltGeo, keep(new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 0.85, roughness: 0.3 })), boltList.length);
  boltList.forEach((b, i) => {
    placeOn(b.u, b.y, 0.03);
    Sc.setScalar(b.anchor ? 1.4 : 1);
    M4.compose(V, Q, Sc);
    bolts.setMatrixAt(i, M4);
  });
  group.add(bolts);
  // the cracks: dark seams where the crack route and the Big Send's crack pitches run
  {
    const pts = [], ix = [];
    for (const R of S.routes) {
      if (R.style !== "crack" && R.style !== "big") continue;
      const segs = R.style === "crack" ? [[R.y0, R.y1]] : [[R.y0, R.y0 + 91], [R.y0 + 91 * 4, R.y0 + 91 * 5]];
      for (const [a, b] of segs)
        for (let y = a; y < Math.min(b, R.y1) - 0.4; y += 0.8) {
          const u = R.line(y) + 0.1 * Math.sin(y * 1.7), base = pts.length / 3, w = 0.035 + 0.02 * hash(Math.round(y * 10), 7);
          for (const [du, dy] of [[-w, 0], [w, 0], [-w, 0.82], [w, 0.82]]) {
            S.facePoint(u + du, y + dy, P);
            S.faceNormal(u, y + dy, N);
            pts.push(P.x + N.x * 0.012, P.y, P.z + N.z * 0.012);
          }
          ix.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    g.setIndex(ix);
    group.add(new THREE.Mesh(g, keep(new THREE.MeshBasicMaterial({ color: 0x1a1512, side: THREE.DoubleSide }))));
  }

  // --- the kiosks: the base ledge's board and crate, the summit's, the haul line between them ---------------------------
  const kiosk = (x, y, z, ry, lines, accent) => {
    const g = new THREE.Group();
    const post = keep(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8));
    const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x3a2a55, roughness: 0.6 }));
    for (const dx of [-0.9, 0.9]) {
      const m = new THREE.Mesh(post, postMat);
      m.position.set(dx, 1.1, 0);
      g.add(m);
    }
    const tex = keep(signTex(lines, { accent }));
    const board = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.1, 1.05)), keep(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })));
    board.position.y = 1.75;
    g.add(board);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    group.add(g);
    return g;
  };
  const faceYaw = Math.atan2(S.n[0], S.n[1]); // (a sign facing out from the face: toward the islands)
  const bs = S.baseSpot;
  const baseSign = kiosk(bs.x + S.n[0] * 1.6, S.base, bs.z + S.n[1] * 1.6, faceYaw, ["🧗 SEND SPIRE", "4 routes · 5.6 to 5.11c", "E: routes · haul line up"], "#9ee81f");
  const crate = new THREE.Mesh(keep(new THREE.BoxGeometry(1.1, 0.7, 0.7)), keep(new THREE.MeshStandardMaterial({ color: 0xff8a3d, roughness: 0.7 })));
  crate.position.set(bs.x - S.t[0] * 2.5 + S.n[0] * 1.2, S.base + 0.35, bs.z - S.t[1] * 2.5 + S.n[1] * 1.2);
  crate.rotation.y = faceYaw;
  crate.castShadow = true;
  group.add(crate);
  const ss = S.summitSpot;
  // (facing back in over the summit: you read it walking out to the prow)
  const summitSign = kiosk(ss.x - S.t[0] * 3.5 + S.n[0] * 2, S.top, ss.z - S.t[1] * 3.5 + S.n[1] * 2, faceYaw + Math.PI, ["🪂 BASE EXIT", `Send Spire summit · ${S.top} m`, "E on the prow: jump"], "#ff2bd6");
  // the haul line: a rope from the base ledge up the face to a pulley on the summit's rim
  {
    const a = S.facePoint(HAUL_U, S.base + 1.4), b = S.facePoint(HAUL_U, S.top + 1.2);
    const pts = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40, y = a.y + (b.y - a.y) * t, p = S.facePoint(HAUL_U, Math.min(y, S.top), { x: 0, y: 0, z: 0 });
      pts.push(new THREE.Vector3(p.x + S.n[0] * (0.9 + 0.4 * Math.sin(Math.PI * t)), y, p.z + S.n[1] * (0.9 + 0.4 * Math.sin(Math.PI * t))));
    }
    const rope = new THREE.Mesh(keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.025, 5)), keep(new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6 })));
    group.add(rope);
  }

  // --- the landing zone: target rings on the field, a windsock -----------------------------------------------------------
  const lz = new THREE.Group();
  {
    const R = S.lz.r, rings = S.lz.rings, n = 64;
    for (let k = 0; k < rings.length; k++) {
      const r0 = k === 0 ? 0 : rings[k - 1], r1 = rings[k], pts = [], ix = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TAU;
        for (const r of [r0, r1]) {
          const x = S.lz.x + Math.cos(a) * r, z = S.lz.z + Math.sin(a) * r;
          pts.push(x, groundAt(x, z) + 0.09 + k * 0.004, z);
        }
      }
      for (let i = 0; i < n; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, keep(new THREE.MeshStandardMaterial({ color: k % 2 ? 0xf4f7ff : k === 0 ? 0xff2bd6 : 0x9ee81f, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide })));
      m.receiveShadow = true;
      lz.add(m);
    }
    void R;
  }
  const sockAt = { x: S.lz.x + S.lz.r + 6, z: S.lz.z };
  const sockY = groundAt(sockAt.x, sockAt.z);
  const pole = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.06, 0.08, 6, 8)), keep(new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.4 })));
  pole.position.set(sockAt.x, sockY + 3, sockAt.z);
  lz.add(pole);
  const sock = new THREE.Mesh(keep(new THREE.ConeGeometry(0.45, 2.4, 12, 1, true).rotateZ(Math.PI / 2).translate(1.2, 0, 0)), keep(new THREE.MeshStandardMaterial({ color: 0xff8a3d, side: THREE.DoubleSide, roughness: 0.7 })));
  sock.position.set(sockAt.x, sockY + 5.6, sockAt.z);
  lz.add(sock);
  const lzSign = kiosk(S.lz.x - S.lz.r - 4, groundAt(S.lz.x - S.lz.r - 4, S.lz.z), S.lz.z, faceYaw, ["🪂 LANDING ZONE", "Send Spire BASE · flare at 2 m", "Pull high: live to jump again"], "#00e5ff");
  group.add(lz);

  // --- the target the aim picks (a ring on its hold), the reach line -----------------------------------------------------
  const ringMat = keep(new THREE.MeshBasicMaterial({ color: 0x9ee81f, transparent: true, opacity: 0.9, depthTest: false }));
  const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.16, 0.022, 6, 24)), ringMat);
  ring.renderOrder = 10;
  ring.visible = false;
  group.add(ring);
  let ringPulse = 0;
  function target(h, kind = "move") {
    if (!h) return void (ring.visible = false);
    placeOn(h.u, h.y, 0.08);
    ring.position.copy(V);
    ring.quaternion.copy(Q);
    ringMat.color.set(kind === "dyno" ? 0xff8a3d : kind === "foot" ? 0x00e5ff : kind === "lip" ? 0xff2bd6 : 0x9ee81f);
    ring.visible = true;
  }

  /** The ring at a world point on the rock (climbflow.js's leap: where it lands). */
  function targetAt(p, n) {
    ring.position.set(p.x + n.x * 0.1, p.y, p.z + n.z * 0.1);
    ring.quaternion.setFromUnitVectors(Z, Sc.set(n.x, n.y, n.z));
    ringMat.color.set(0x9ee81f);
    ring.visible = true;
  }

  // --- the rock's own small holds, near whoever's climbing: edges, knobs and dishes in the granite (rock.js's grid: the
  // ones their hands and feet go to), a window of them that moves with you -----------------------------------------------
  const NW = 12, NUB = (NW * 2 + 1) ** 2;
  const nub = new THREE.InstancedMesh(blob, holdMat, NUB);
  nub.name = "spireNubs";
  nub.frustumCulled = false;
  nub.castShadow = true;
  nub.receiveShadow = true;
  nub.visible = false;
  group.add(nub);
  let nubAt = "";
  function nubs(rock, a = 0, y = 0) {
    nub.visible = Boolean(rock);
    if (!rock) return;
    const ci = Math.round(a / rock.CELL / 3) * 3, cj = Math.round(y / rock.CELL / 3) * 3, at = `${ci},${cj}`;
    if (at === nubAt) return;
    nubAt = at;
    let n = 0;
    for (let i = -NW; i <= NW; i++)
      for (let j = -NW; j <= NW; j++) {
        const h = rock.cell(ci + i, cj + j), edge = Math.hypot(i, j) / NW + (h.r - 0.5) * 0.35; // (round, its edge ragged)
        if (h.y < S.base + 0.15 || h.y > S.top - 0.1) continue;
        rock.point(h.a, h.y, P);
        rock.normal(h.a, h.y, N);
        const s = h.s * (edge > 0.7 ? Math.max(0, 1 - (edge - 0.7) / 0.3) : 1); // (they shrink away at the window's edge: no pop)
        if (s < 0.01) continue;
        V.set(P.x + N.x * s * 0.2, P.y, P.z + N.z * s * 0.2);
        Q.setFromUnitVectors(Z, Sc.set(N.x, N.y, N.z));
        Sc.set(s * (h.foot ? 0.8 : 1.7), s * (h.foot ? 0.7 : 0.62 + 0.3 * h.r), s * 0.8);
        nub.setMatrixAt(n, M4.compose(V, Q, Sc));
        const c = 0.5 + 0.2 * h.r + (h.foot ? 0 : 0.1);
        nub.setColorAt(n++, C3.setRGB(c, c * 0.95, c * 0.89));
      }
    nub.count = n;
    nub.instanceMatrix.needsUpdate = true;
    if (nub.instanceColor) nub.instanceColor.needsUpdate = true;
  }

  const near = new THREE.Vector3();
  return {
    group,
    rock,
    signs: { base: baseSign, summit: summitSign, lz: lzSign, crate },
    target,
    targetAt,
    nubs,
    /** The holds and bolts only near (they're small): within 260 m of the camera. */
    update(camera, t, reduced) {
      near.set(cx, camera.position.y, cz);
      const d = camera.position.distanceTo(near);
      holds.visible = bolts.visible = d < 320;
      lz.visible = camera.position.distanceTo(V.set(S.lz.x, camera.position.y, S.lz.z)) < 900;
      if (ring.visible) {
        ringPulse += 1 / 60;
        const s = reduced ? 1 : 1 + 0.12 * Math.sin(ringPulse * 8);
        ring.scale.setScalar(s);
      }
      // the windsock: no wind out here but the mountain's breath (it swings slowly)
      sock.rotation.y = reduced ? 0.4 : 0.4 + 0.35 * Math.sin(t * 0.3) + 0.08 * Math.sin(t * 2.3);
    },
    dispose() {
      scene.remove(group);
      for (const d of disposables) d.dispose?.();
      holds.dispose();
      nub.dispose();
      bolts.dispose();
    },
  };
}
