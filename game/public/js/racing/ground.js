// Send Racing's country (UNIVERSE.md §4 "Send Racing"): each course's ground, from the road's shoulder to the mountains on
// the horizon, the road itself, its kerbs, zones and pads, and its water. The surfaces are engine/land.js's; the shapes
// are themes.js's relief over the track's own heights.
import * as THREE from "three";
import { landMaterial, roadMaterial, waterMaterial, tiledLand, farSteps, scan, NOISE } from "../engine/land.js";
import { fbm } from "./themes.js";
import { acc, std } from "./build.js";
import { pin as clamp, smooth, lerp } from "../helpers.js";

/** (a generator: engine/breath.js) */
export function* buildGround({ K, TH, tier, root, lit = null }) {
  const T = K.T, def = K.def, half = T.half, L = T.length, low = tier === 1, f = {}, g = {};
  const S = [];
  for (let i = 0; i < T.N; i++) S.push({ x: T.X[i], z: T.Z[i], y: T.Y[i] });
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of S) (minX = Math.min(minX, p.x)), (maxX = Math.max(maxX, p.x)), (minZ = Math.min(minZ, p.z)), (maxZ = Math.max(maxZ, p.z));
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, MARGIN = low ? 330 : 470, SPAN = Math.max(maxX - minX, maxZ - minZ) + MARGIN * 2, x0 = cx - SPAN / 2, z0 = cz - SPAN / 2;

  // --- the road near a point: exact close by, from a net of 30 m squares far off -----------------------------------------
  const NET = 30, NN = Math.ceil((SPAN * 1.3) / NET) + 2, nx0 = cx - (NN * NET) / 2, nz0 = cz - (NN * NET) / 2, netD = new Float32Array(NN * NN), netY = new Float32Array(NN * NN);
  for (let j = 0; j < NN; j++, yield)
    for (let i = 0; i < NN; i++) {
      const x = nx0 + i * NET, z = nz0 + j * NET;
      let d = Infinity, w = 0, y = 0;
      for (let k = 0; k < S.length; k += 5) {
        const p = S[k], d2 = (p.x - x) ** 2 + (p.z - z) ** 2, q = 1 / (d2 + 900);
        (d = Math.min(d, d2)), (w += q), (y += q * p.y);
      }
      (netD[j * NN + i] = Math.sqrt(d)), (netY[j * NN + i] = y / w);
    }
  const net = (A, x, z) => {
    const u = clamp((x - nx0) / NET, 0, NN - 1.001), v = clamp((z - nz0) / NET, 0, NN - 1.001), i = Math.floor(u), j = Math.floor(v), k = j * NN + i;
    return lerp(lerp(A[k], A[k + 1], u - i), lerp(A[k + NN], A[k + NN + 1], u - i), v - j);
  };
  const CELL = 40, grid = new Map(), gk = (a, b) => (a + 512) * 1024 + b + 512;
  S.forEach((p, i) => {
    if (i % 2) return;
    const k = gk(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    (grid.get(k) ?? grid.set(k, []).get(k)).push(p);
  });
  const nr = {};
  /** The road from (x, z): d m to its middle, y its height across from there, far the country's own height. */
  function road(x, z, out = {}) {
    const dn = net(netD, x, z);
    (out.far = net(netY, x, z)), (out.d = dn), (out.y = out.far), (out.s = -1);
    if (dn > 78) return out;
    // the roads round here, each weighing by how close it is (between two of them the ground eases from one to the other)
    let w = 0, y = 0, m = Infinity;
    const a = Math.floor(x / CELL), b = Math.floor(z / CELL);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        for (const p of grid.get(gk(a + i, b + j)) ?? []) {
          const d2 = (p.x - x) ** 2 + (p.z - z) ** 2, q = 1 / (d2 + 16) ** 1.5;
          (m = Math.min(m, d2)), (w += q), (y += q * p.y);
        }
    if (w) (out.y = y / w), (out.d = lerp(Math.sqrt(m), dn, smooth(52, 78, dn)));
    T.nearest(x, z, -1, nr);
    if (nr.i >= 0 && nr.d < 26) {
      T.at(nr.s, g);
      const e = g.y + clamp(nr.off, -half - 1, half + 1) * Math.tan(g.bank);
      (out.y = lerp(e, out.y, smooth(half + 5, 24, nr.d))), (out.d = lerp(nr.d, out.d, smooth(18, 26, nr.d))), (out.s = nr.s);
    }
    return out;
  }

  // --- the ground's height ------------------------------------------------------------------------------------------------
  const tun = K.tunnel ? { s0: K.tunnel.s - K.tunnel.len / 2, s1: K.tunnel.s + K.tunnel.len / 2 } : null, inTunnel = (s) => Boolean(tun && s > tun.s0 && s < tun.s1);
  const sea = TH.sea, canals = def.theme === "canal" ? K.jumps.filter((j) => j.bridge).map((j) => ({ ...T.at(j.s, {}) })) : [];
  const river = def.theme === "jungle" ? K.zones.filter((z) => z.k === "water").map((z) => T.at((z.s0 + z.s1) / 2, {})) : [];
  const lake = def.theme === "snow" ? K.zones.filter((z) => z.k === "ice").sort((a, b) => b.s1 - b.s0 - (a.s1 - a.s0))[0] : null, lakeAt = lake ? T.at((lake.s0 + lake.s1) / 2, {}) : null;
  // the oasis, on the inside of the long sweep
  const oasis = def.theme === "desert" ? (() => { const b = T.at(L * 0.35, {}); return { x: b.x - b.rx * (half + 60), z: b.z - b.rz * (half + 60), y: b.y - 1.4 }; })() : null;
  /** m across a canal or the river from its middle line (its bends: the river wanders). */
  const waterLine = (x, z, lines) => {
    let m = Infinity;
    for (const c of lines) {
      const along = (x - c.x) * c.rx + (z - c.z) * c.rz, across = (x - c.x) * c.fx + (z - c.z) * c.fz;
      m = Math.min(m, Math.abs(across - (lines === river ? 26 * Math.sin(along / 95) * smooth(20, 90, Math.abs(along)) : 0)));
    }
    return m;
  };
  const R = {};
  const deck = def.theme === "neon"; // (its road climbs onto an overpass: the street stays down)
  function groundAt(x, z) {
    road(x, z, R);
    const d = R.d, under = d < half + 0.45;
    let h;
    if (TH.flatY != null) h = deck ? (under ? Math.min(TH.flatY - 0.16, R.y - 0.16) : TH.flatY) : under ? R.y - 0.16 : Math.max(TH.flatY, R.y + 0.15);
    else {
      const e = under ? R.y - 0.16 : R.y - 0.06 - 0.5 * smooth(half + 1.2, half + 4.5, d); // (a shoulder, then a ditch)
      h = lerp(e, R.far + TH.relief(x, z, d), smooth(half + 3, half + 3 + TH.blend, d));
    }
    if (sea) {
      const sd = sea.side(x, z);
      // a cliff road: the land falls away from the road to the cliff's edge, so the sea is in view
      if (def.theme === "coast" && sd > 0 && d > half + 3) h = lerp(Math.min(h, R.y - (3 + (1 - smooth(0, 90, sd)) * 9) * smooth(half + 3, half + 14, d)), h, smooth(40, 170, sd));
      if (sd < 0 && d > half + 6) h = lerp(h, -10 - 5 * fbm(x / 40, z / 40), smooth(0, def.theme === "coast" ? 16 : 34, -sd + 5 * fbm(x / 13, z / 13, 3)));
      else if (sd < 0) h = Math.max(h, 1.2);
    }
    if (canals.length && d > half + 0.45) {
      const w = waterLine(x, z, canals);
      if (w < 7.2) h = -2.2;
    }
    if (river.length && !under) {
      const w = waterLine(x, z, river);
      if (w < 24) h = Math.min(h, lerp(R.y - 2.6, h, smooth(8, 24, w)));
    }
    if (lakeAt && !under) {
      const ld = Math.hypot(x - lakeAt.x, z - lakeAt.z) + 9 * fbm(x / 34, z / 34, 3);
      if (ld < 165) h = lerp(lakeAt.y - 1.1, h, smooth(118, 165, ld));
    }
    if (oasis && d > half + 6) {
      const od = Math.hypot(x - oasis.x, z - oasis.z) + 4 * fbm(x / 18, z / 18, 3);
      if (od < 52) h = lerp(oasis.y - 1.7, h, smooth(20, 52, od));
    }
    // over the tunnel: the headland's rock
    if (tun && R.s >= 0 && inTunnel(R.s) && d < half + 44) h = Math.max(h, R.y + lerp(15, 4, smooth(half + 6, half + 44, d)) + 3 * fbm(x / 14, z / 14, 3));
    return h;
  }
  const far = {};
  const beyond = (x, z) => {
    const r = Math.max(Math.abs(x - cx), Math.abs(z - cz)) / (SPAN / 2), rise = smooth(0.9, 2.3, r);
    let h = groundAt(x, z) + rise * TH.far(x, z);
    if (sea) {
      const sd = sea.side(x, z);
      if (sd < 140) h = lerp(-24, h, smooth(-10, 140, sd));
    }
    return r < 0.985 ? h - 5 : h;
  };

  const land = landMaterial(TH.land, { low, lit });
  const cells = low ? [12, 6, 3] : tier === 2 ? [18, 9, 5] : [24, 12, 6];
  const tiles = yield* tiledLand({ x0, z0, size: SPAN, heightAt: groundAt, nearAt: (x, z) => road(x, z, far).d - half, material: land, cells });
  root.add(tiles.group);
  const horizon = yield* farSteps({ cx, cz, r0: SPAN * 0.46, r1: low ? 2400 : 4200, heightAt: beyond, material: land, around: low ? 160 : 360, rings: low ? 18 : 40 });
  root.add(horizon);
  const heightAt = tiles.heightAt;

  // --- water ----------------------------------------------------------------------------------------------------------------
  const waters = [];
  /** The land's height as a picture, for the water's shallows. */
  const bed = function* () {
    const n = 320, data = new Float32Array(n * n);
    for (let j = 0; j < n; j++, yield) for (let i = 0; i < n; i++) data[j * n + i] = heightAt(x0 + ((i + 0.5) / n) * SPAN, z0 + ((j + 0.5) / n) * SPAN);
    const h = new Uint16Array(n * n);
    for (let i = 0; i < data.length; i++) h[i] = THREE.DataUtils.toHalfFloat(data[i]);
    const t = new THREE.DataTexture(h, n, n, THREE.RedFormat, THREE.HalfFloatType);
    (t.minFilter = t.magFilter = THREE.LinearFilter), (t.needsUpdate = true);
    return { tex: t, box: [x0, z0, SPAN, SPAN] };
  };
  const pool = (geo, x, y, z, o) => {
    const m = waterMaterial({ level: y, ...o }), w = new THREE.Mesh(geo.rotateX(-Math.PI / 2), m);
    w.position.set(x, y, z);
    w.receiveShadow = true;
    waters.push(m.userData.U.uT), root.add(w);
    return w;
  };
  const depth = sea || river.length || oasis ? yield* bed() : null;
  if (sea) pool(new THREE.PlaneGeometry(9000, 9000), cx, sea.level, cz, { c: sea.c, depth, wave: 1.1 });
  for (const c of canals) pool(new THREE.PlaneGeometry(16, 300), c.x, 0.55, c.z, { c: ["#56705c", "#243c38"], wave: 0.55, foam: 0.3, flow: [0.1, 0.06] }).rotation.y = Math.atan2(-c.fz, c.fx);
  if (river.length) {
    const c = river[0];
    pool(new THREE.PlaneGeometry(150, 900), c.x, c.y - 0.75, c.z, { c: ["#7d7a4c", "#2f4632"], depth, wave: 0.9, flow: [c.rx * 1.6, c.rz * 1.6] }).rotation.y = Math.atan2(-c.fz, c.fx);
  }
  if (oasis) pool(new THREE.CircleGeometry(48, 48), oasis.x, oasis.y, oasis.z, { c: ["#4fb0a2", "#0f5a62"], depth, wave: 0.4, foam: 0.25 });
  if (lakeAt) {
    const ice = new THREE.Mesh(new THREE.CircleGeometry(160, 64).rotateX(-Math.PI / 2), iceMaterial());
    ice.position.set(lakeAt.x, lakeAt.y - 0.42, lakeAt.z);
    ice.receiveShadow = true;
    root.add(ice);
  }

  // --- the road -------------------------------------------------------------------------------------------------------------
  const edge = (s, off, out = {}) => {
    T.at(s, f);
    (out.x = f.x + f.rx * off), (out.z = f.z + f.rz * off), (out.y = f.y + off * Math.tan(f.bank));
    return out;
  };
  // the racing line (inside at the apex, wide before and after) and how hard cars turn or brake
  const N = T.N, wide = (r) => {
    const o = new Float32Array(N);
    let s = 0;
    for (let i = -r; i <= r; i++) s += T.K[((i % N) + N) % N];
    for (let i = 0; i < N; i++) (o[i] = s / (2 * r + 1)), (s += T.K[(i + r + 1) % N] - T.K[(i - r + N) % N]);
    return o;
  };
  const kn = wide(8), kw = wide(38), line = new Float32Array(N), wear = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    line[i] = clamp(-(kn[i] - 0.62 * kw[i]) * 330, -(half - 2.4), half - 2.4);
    let ahead = 0;
    for (let k = 0; k < 26; k++) ahead = Math.max(ahead, Math.abs(kn[(i + k) % N]));
    wear[i] = clamp(Math.abs(kn[i]) * 32 + Math.max(0, ahead - Math.abs(kn[i])) * 26, 0, 1);
  }
  yield;
  const ways = function* () {
    const across = [-half - 0.75], cut = low ? 6 : 10;
    for (let k = 0; k <= cut; k++) across.push(-half - 0.75 + ((2 * half + 1.5) * k) / cut);
    across.push(half + 0.75);
    const W = across.length, pos = [], way = [], we = [], idx = [], p = {};
    for (let i = 0; i <= N; i++)
      across.forEach((o, k) => {
        edge(i * T.step, o, p);
        pos.push(p.x, p.y + (k === 0 || k === W - 1 ? (deck ? -1.1 : -0.7) : 0.03), p.z), way.push(o, i * T.step), we.push(line[i % N], wear[i % N]);
      });
    yield;
    for (let i = 0; i < N; i++) for (let k = 0; k < W - 1; k++) { const a = i * W + k; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
    const q = new THREE.BufferGeometry();
    q.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), q.setAttribute("aWay", new THREE.Float32BufferAttribute(way, 2)), q.setAttribute("aWear", new THREE.Float32BufferAttribute(we, 2));
    q.setIndex(idx);
    q.computeVertexNormals();
    yield;
    // (the deck's own edge is lit as the deck, not as its side)
    const nn = q.attributes.normal;
    for (let i = 0; i <= N; i++) for (const [a, b] of [[1, 2], [W - 2, W - 3]]) nn.setXYZ(i * W + a, nn.getX(i * W + b), nn.getY(i * W + b), nn.getZ(i * W + b));
    return q;
  };
  const roadM = roadMaterial(TH.road, { half, len: L, low, lit }), deckMesh = new THREE.Mesh(yield* ways(), roadM);
  deckMesh.receiveShadow = true;
  deckMesh.name = "road";
  root.add(deckMesh);
  waters.push(roadM.userData.U.uT);

  /** A strip along the deck from s0 to s1 between offsets a and b, lifted: UVs (0 … 1 across, m along). */
  function strip(A, s0, s1, a, b, lift = 0.02, color = "#ffffff", cut = 1) {
    const n = Math.max(1, Math.ceil((s1 - s0) / T.step));
    for (let k = 0; k < n; k++)
      for (let c = 0; c < cut; c++) {
        const sa = s0 + ((s1 - s0) * k) / n, sb = s0 + ((s1 - s0) * (k + 1)) / n, u0 = c / cut, u1 = (c + 1) / cut, oa = lerp(a, b, u0), ob = lerp(a, b, u1);
        const v = [[sa, oa], [sa, ob], [sb, ob], [sb, oa]].map(([s, o]) => { const p = edge(s, o); return [p.x, p.y + lift, p.z]; });
        A.quad(...v, [u0, sa - s0, u1, sa - s0, u1, sb - s0, u0, sb - s0], color);
      }
  }

  yield;
  // --- kerbs: a saw-toothed lip of green and white blocks round every corner of a hard road --------------------------------
  if (TH.road === "asphalt" || TH.road === "wet") {
    const A = acc();
    let run = null;
    for (let i = 0; i <= N; i++) {
      const on = Math.abs(kn[i % N]) > 1 / 105;
      if (on && run == null) run = i;
      if ((!on || i === N) && run != null) {
        const s0 = run * T.step, s1 = i * T.step, B = 1.6, n = Math.floor((s1 - s0) / B);
        if (n > 5)
          for (const sd of [-1, 1])
            for (let k = 0; k < n; k++) {
              const c = k % 2 ? "#eef1ec" : "#1f8f3f", fade = Math.min(1, (k + 1) / 3, (n - k) / 3), hi = 0.075 * fade;
              for (let t = 0; t < 2; t++) {
                // (each block two teeth: up its face, down its back)
                const a = s0 + k * B + t * 0.8, b = a + 0.62, e = a + 0.8, i0 = sd * (half - 1.35), i1 = sd * (half - 0.12);
                const V = (s, o, y) => { const p = edge(s, o); return [p.x, p.y + 0.035 + y, p.z]; };
                const q = (p1, p2, p3, p4) => (sd > 0 ? A.quad(p1, p2, p3, p4, undefined, c) : A.quad(p2, p1, p4, p3, undefined, c));
                q(V(a, i0, 0.0), V(a, i1, hi * 0.45), V(b, i1, hi), V(b, i0, 0.012));
                q(V(b, i0, 0.012), V(b, i1, hi), V(e, i1, hi * 0.45), V(e, i0, 0.0));
              }
            }
        run = null;
        yield;
      }
    }
    if (!A.empty) {
      const m = new THREE.Mesh(A.geometry(), wornPaint({ vertexColors: true, roughness: 0.55 }));
      (m.castShadow = false), (m.receiveShadow = true);
      root.add(m);
    }
  }
  yield;
  // --- the grid's boxes ----------------------------------------------------------------------------------------------------
  {
    const A = acc();
    for (const b of T.grid) {
      strip(A, b.s + 2.25, b.s + 2.45, b.off - 1.45, b.off + 1.45, 0.045);
      for (const o of [-1.45, 1.27]) strip(A, b.s + 0.6, b.s + 2.45, b.off + o, b.off + o + 0.18, 0.045);
    }
    root.add(Object.assign(new THREE.Mesh(A.geometry(), wornPaint({ color: "#eef0ea", roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 })), { receiveShadow: true }));
  }
  // --- the zones: ice, mud, sand, a ford, their edges ragged ----------------------------------------------------------------
  for (const z of K.zones) {
    yield;
    const A = acc();
    strip(A, z.s0 - 1.5, z.s1 + 1.5, Math.max(-half - 0.6, z.o0 - 0.8), Math.min(half + 0.6, z.o1 + 0.8), 0.05, "#ffffff", 6);
    const m = spill(z.k, z.s1 - z.s0 + 3);
    waters.push(m.userData.uT);
    root.add(Object.assign(new THREE.Mesh(A.geometry(), m), { receiveShadow: true }));
  }
  // --- boost pads: chevrons of light running forward ----------------------------------------------------------------------
  if (K.pads.length) {
    const A = acc();
    for (const p of K.pads) strip(A, p.s - p.len / 2, p.s + p.len / 2, p.off - p.w / 2, p.off + p.w / 2, 0.055);
    const m = padMaterial(K.pads[0].w);
    waters.push(m.userData.uT);
    root.add(Object.assign(new THREE.Mesh(A.geometry(), m), { receiveShadow: true }));
  }

  /** Clear of the water (its beach too). */
  const dry = (x, z) => (!sea || sea.side(x, z) > 6) && (!canals.length || waterLine(x, z, canals) > 9) && (!river.length || waterLine(x, z, river) > 20) && (!lakeAt || Math.hypot(x - lakeAt.x, z - lakeAt.z) > 172) && (!oasis || Math.hypot(x - oasis.x, z - oasis.z) > 36);
  return { heightAt, groundAt, road, edge, strip, waters, dry, sea, canals, river, lakeAt, oasis, inTunnel, tun, land, cx, cz, SPAN, box: { x0, z0, x1: x0 + SPAN, z1: z0 + SPAN }, line, kn, bounds: { minX, maxX, minZ, maxZ }, deck };
}

// --- small surfaces ---------------------------------------------------------------------------------------------------------
/** Road paint that's been driven over: chipped, scuffed, the grain of what's under it showing. */
export function wornPaint(o) {
  const m = std({ normalMap: scan("Asphalt031", "n"), ...o });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uA = { value: scan("Asphalt031") };
    sh.uniforms.uAn = { value: scan("Asphalt031", "n") };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vG; uniform sampler2D uA, uAn;\n${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      float w = n21(vG.xz * 2.3) * 0.5 + n21(vG.xz * 19.0) * 0.5;
      diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(1.0), grain(uA, vG.xz * 0.42, w), 0.35), vec3(0.075, 0.078, 0.085), smoothstep(0.76, 0.86, w) * 0.6 + smoothstep(0.45, 0.8, n21(vG.xz * 0.35 + 4.0)) * 0.14);`)
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4((texture2D(uAn, vG.xz * 0.42).xy * 2.0 - 1.0) * vec2(-0.5, 0.5), 0.0, 0.0).xzyw).xyz);");
  };
  m.customProgramCacheKey = () => `wornPaint1${Boolean(o.vertexColors)}`;
  return m;
}
/** What lies across the deck: "ice", "mud", "sand" or "water" (uv: 0 … 1 across, m along). */
function spill(kind, len) {
  const S = { ice: ["#cfe4f2", 0.06, 0.82], mud: ["#4a2e18", 0.28, 0.96], sand: ["#dfba7c", 0.97, 0.97], water: ["#33505a", 0.03, 0.86] }[kind];
  const m = new THREE.MeshPhysicalMaterial({ color: S[0], roughness: S[1], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, envMapIntensity: 1.1 }), uT = { value: 0 };
  m.userData.uT = uT;
  m.defines = { ...m.defines, [kind.toUpperCase()]: "" };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uT, uLen: { value: len }, uMax: { value: S[2] } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 uv; varying vec2 vUvS; varying vec3 vG;".replace("attribute vec2 uv; ", "")).replace("#include <begin_vertex>", "#include <begin_vertex>\nvUvS = uv; vG = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vUvS; varying vec3 vG; uniform float uT, uLen, uMax; float zH, zThin;\n${NOISE}`)
      .replace("#include <color_fragment>", `
      vec2 q = vG.xz; float n = n21(q * 0.7) * 0.5 + n21(q * 2.3 + 3.0) * 0.32 + n21(q * 8.0) * 0.18;
      float e = min(min(vUvS.x, 1.0 - vUvS.x) * 9.0, min(vUvS.y, uLen - vUvS.y) * 0.42);
      float on = smoothstep(0.0, 0.32, e - n * 0.95 + 0.1); zThin = 1.0 - on; zH = 0.0;
      #ifdef ICE
        vec2 w = vec2(n21(q * 1.7), n21(q * 1.7 + 31.0)) * 0.2; float k = smoothstep(0.03, 0.0, crackAt(q * 0.3 + w)) + 0.55 * smoothstep(0.045, 0.0, crackAt(q * 1.1 + w)) * smoothstep(0.4, 0.65, n21(q * 0.35 + 5.0));
        diffuseColor.rgb = mix(diffuseColor.rgb * mix(vec3(0.5, 0.68, 0.82), vec3(1.0), n), vec3(0.95), clamp(k, 0.0, 1.0) * 0.6);
      #elif defined(MUD)
        zH = n * 0.16 + 0.05 * sin(vUvS.x * 34.0 + n * 6.0); diffuseColor.rgb *= 0.65 + 0.7 * n;
      #elif defined(SAND)
        zH = 0.05 * sin((q.x * 0.8 + q.y * 0.6 + 1.6 * n) * 9.0) + n * 0.14; diffuseColor.rgb *= 0.84 + 0.3 * n;
      #else
        diffuseColor.rgb *= 0.7 + 0.5 * n;
      #endif
      diffuseColor.a = on * uMax;
      if (diffuseColor.a < 0.01) discard;`)
      .replace("#include <normal_fragment_maps>", `
      #ifdef WATER
        vec2 r = vec2(n21(q0(vG.xz) + vec2(0.1, 0.0)) - n21(q0(vG.xz)), n21(q0(vG.xz) + vec2(0.0, 0.1)) - n21(q0(vG.xz))) * 1.6;
        normal = normalize(normal + (viewMatrix * vec4(r.x, 0.0, r.y, 0.0)).xyz);
      #else
        normal = bumped(normal, -vViewPosition, zH);
      #endif`)
      .replace("void main() {", "vec2 q0(vec2 p) { return p * 1.9 + vec2(uT * 0.7, uT * 0.4); }\nvoid main() {");
  };
  m.customProgramCacheKey = () => `spill1${kind}`;
  return m;
}
function padMaterial(w) {
  const m = std({ color: "#0c1410", roughness: 0.35, metalness: 0.5, polygonOffset: true, polygonOffsetFactor: -5 }), uT = { value: 0 };
  m.userData.uT = uT;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uT, uW: { value: w } });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = uv;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vP; uniform float uT, uW;").replace("#include <emissivemap_fragment>", `
      float x = (vP.x - 0.5) * uW, v = (vP.y + abs(x) * 0.62) / 1.15 - uT * 2.6, f = fract(v), a = fwidth(v) + 0.02;
      float ch = smoothstep(0.0, a, f) * (1.0 - smoothstep(0.42, 0.42 + a, f)) * (0.35 + 0.65 * f / 0.42), rim = smoothstep(uW * 0.5 - 0.16, uW * 0.5 - 0.1, abs(x)) * (1.0 - smoothstep(uW * 0.5 - 0.05, uW * 0.5, abs(x)));
      ch *= 1.0 - smoothstep(uW * 0.5 - 0.3, uW * 0.5 - 0.22, abs(x));
      totalEmissiveRadiance += vec3(0.42, 1.0, 0.03) * (ch * 3.4 + rim * 2.6);`);
  };
  m.customProgramCacheKey = () => "racePad1";
  return m;
}
/** A lake frozen hard: deep and clear, cracks running through it, snow blown over it in drifts. */
function iceMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: "#7fa9c4", roughness: 0.08, envMapIntensity: 1.2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vG; float iSnow;\n${NOISE}`)
      .replace("#include <color_fragment>", `
      vec2 q = vG.xz, p = q - (cameraPosition.xz - q) * 0.02; // (the cracks lie under the surface)
      vec2 w = vec2(n21(p * 0.9), n21(p * 0.9 + 31.0)) * 0.22; float a = smoothstep(0.035, 0.0, crackAt(p * 0.11 + w)), b = smoothstep(0.05, 0.0, crackAt(p * 0.42 + w)) * smoothstep(0.35, 0.65, n21(p * 0.12 + 5.0)) * 0.55;
      iSnow = smoothstep(0.5, 0.72, n21(q * vec2(0.03, 0.08)) * 0.6 + n21(q * 0.4) * 0.25 + n21(q * 2.0) * 0.15);
      diffuseColor.rgb = mix(mix(vec3(0.05, 0.13, 0.2), vec3(0.18, 0.34, 0.45), n21(p * 0.05)), vec3(0.75, 0.86, 0.93), clamp(a + b, 0.0, 1.0) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.96), iSnow);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, iSnow);");
  };
  m.customProgramCacheKey = () => "raceIce2";
  return m;
}
