// A Kingdom Realm area drawn on the Universe's engine (land mode: js/meta/land/realm-install.js), in Sendy's toy style:
// the ground painted from the area's own queries (paths, cobbles, the Avenues' roads, ponds, the sea, sand, the Mine's
// rock, the pit's sand), every building, prop and tree the old engine placed (realm/areas/grid.js `placed`: the town's
// named buildings are the Kingdom's landmark models, the trees Sendy's props instanced per chunk), the Mine's walls,
// torches and ladders, the Blacksmith's room, the Colosseum and its pit, the fences and plots, the boats in the bay.
// The builders are world3d/main.js's, moved here as they were; the static geometry is merged per material and per
// 40-tile chunk, and the chunks and the landmarks stream by distance (js/meta/stream.js).
//
//   const art = await buildRealmArt({ scene, renderer, stream, g, P, progress })
//   art.gates, art.signs   the doors' and the named buildings' labels { x, y, z, name, hint? }
//   art.update(dt, t, camera)   the torches flicker, the boats bob and sail, a ladder's ceiling hides from above
//   art.minimap(px)        the area's picture, px a tile (the minimap's ground; the Menu's map)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sendyMat, propParts, landmark } from '/realm/lib/sendy3d.js';
import { makeSafeCamp } from '/realm/world3d/safe.js';
import { standY } from '/realm/world3d/arena.js';
import { liteOf, streamObject, swap } from '/js/meta/stream.js';
import { cluster } from '/js/meta/lod.js';
import { lightChip } from '/js/vr/see.js';
import { bakedNature, bakedPlant } from '/js/meta/nature.js';
import { CRYSTAL, GILT, LIME, RUG, dressWall, finishOf, pendant, shade } from '/js/meta/land/house-shell.js';
import { T, hash, distSeg } from './data.js';
import { vnoise } from './grid.js';
import { wrapAngle, mix3 as mix, damp } from '../../js/helpers.js';

const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
/** A model's small parts cast no shadow (the Universe's rule: a shadow pass draws only what shows in one). */
export function smallCastNoShadow(root, min = 1.2) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    o.geometry.boundingSphere ?? o.geometry.computeBoundingSphere();
    const s = new THREE.Vector3();
    o.getWorldScale(s);
    if ((o.geometry.boundingSphere?.radius ?? 0) * Math.max(s.x, s.y, s.z) < min) o.castShadow = false;
  });
}
const CHUNK = 40; // tiles: the static batch is merged per chunk, so a chunk streams (and culls) on its own

export async function buildRealmArt({ scene, renderer, stream = null, g, P, progress = async () => {} }) {
  const { A, W: MAP_W, H: MAP_H, MINE, CAVE, LADDERS, HATCHES, blocked, placed, PATHS, PONDS, TALL, FLOWERS, PLANKS, q } = g;
  const { DAY, TOWN, INDOOR, UNDER, COLO, STANDS, PIT } = g.flags;
  const { x: ARENA_X, z: ARENA_Z, r: ARENA_R, pads: ARENA_PADS, cols: ARENA_COLS } = g.arena;
  const { pathEdge, plankAt, waterAt, gridKind, plotAt } = q;
  const gateAt = (x1, x2) => Math.floor((x1 + x2) / 2) - 1; // first of the three open gate tiles (grid.js's)
  const LOAD = { tick: (k) => progress(k) };
  const pieces = []; // what streams: { id, root, at, r }

  /* ---------- materials ---------- */
  // Sendy's toy finish (js/meta/mats.js): glossy flat colour with a soft lime rim, for all the realm's own geometry
  const toon = (opts) => sendyMat(opts);

  /* ---------- static batch: merged per material, per chunk ---------- */
  const V2 = (x, y) => new THREE.Vector2(x, y);
  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 14, 10), cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
    trunk: new THREE.CylinderGeometry(0.7, 1, 1, 8), cone: new THREE.ConeGeometry(1, 1, 10), pyr: new THREE.ConeGeometry(1, 1, 4),
    tri: new THREE.ConeGeometry(1, 1, 3), dod: new THREE.DodecahedronGeometry(1, 0), oct: new THREE.OctahedronGeometry(1, 0),
    tor: new THREE.TorusGeometry(1, 0.28, 8, 20), half: new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    cyl6: new THREE.CylinderGeometry(1, 1, 1, 6), ring: new THREE.TorusGeometry(1, 0.08, 4, 32),
    star: new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: 10 }, (_, i) => V2(Math.sin(i * Math.PI / 5) * (i % 2 ? 0.45 : 1), Math.cos(i * Math.PI / 5) * (i % 2 ? 0.45 : 1))))),
  };
  for (const k in GEO) if (GEO[k].index) GEO[k] = GEO[k].toNonIndexed();
  const BATCH_MATS = {
    toon: toon({ vertexColors: true }),
    flat: toon({ vertexColors: true, flatShading: true }),
    gem: toon({ vertexColors: true, flatShading: true, emissive: '#3a3cff', emissiveIntensity: 0.55 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  let chunks = new Map(); // "cx,cz" → { kind: [geometry] }
  let own = null; // buildGroup's own parts, while it runs
  const BASE = new THREE.Matrix4(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SV = new THREE.Vector3();
  // Sets the transform every following put() is relative to.
  const at = (x, z, ry = 0, s = 1, y = 0) => BASE.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), SV.set(s, s, s));
  // Sendy's tone for the realm's own buildings and props: greys and stone lean lilac and plum, colours get more punch
  const TONES = new Map(), HSL = {};
  function sendyTone(color) {
    let c = TONES.get(color);
    if (c) return c;
    if (color[0] === '=') { // (as it is: the house style's colours, js/meta/land/house-shell.js)
      TONES.set(color, c = new THREE.Color(color.slice(1)));
      return c;
    }
    c = new THREE.Color(color);
    c.getHSL(HSL);
    if (HSL.s < 0.25 && HSL.l > 0.08 && HSL.l < 0.92) c.setHSL(0.73, 0.2 + HSL.s, HSL.l);
    else c.setHSL(HSL.h, Math.min(1, HSL.s * 1.15), HSL.l);
    TONES.set(color, c);
    return c;
  }
  function put(kind, geo, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
    M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), SV.set(sx, sy, sz)).premultiply(BASE);
    const gm = GEO[geo].clone().applyMatrix4(M4), c = sendyTone(color), n = gm.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    gm.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    let bucket = own;
    if (!bucket) {
      const key = `${Math.floor(M4.elements[12] / CHUNK)},${Math.floor(M4.elements[14] / CHUNK)}`; // (by where the part stands)
      bucket = chunks.get(key) ?? chunks.set(key, {}).get(key);
    }
    (bucket[kind] ||= []).push(gm);
  }
  /** A natural shape (js/meta/nature.js's { pos, nrm, col }: its colours baked in) at (x, y, z), scale s (sy up), turn ry. */
  function putNature(part, x, y, z, s, sy = s, ry = 0) {
    M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), SV.set(s, sy, s)).premultiply(BASE);
    const gm = new THREE.BufferGeometry();
    gm.setAttribute('position', new THREE.BufferAttribute(part.pos.slice(), 3));
    gm.setAttribute('normal', new THREE.BufferAttribute(part.nrm.slice(), 3));
    gm.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((part.pos.length / 3) * 2), 2));
    gm.applyMatrix4(M4);
    gm.setAttribute('color', new THREE.BufferAttribute(part.col.slice(), 3));
    let bucket = own;
    if (!bucket) {
      const key = `${Math.floor(M4.elements[12] / CHUNK)},${Math.floor(M4.elements[14] / CHUNK)}`;
      bucket = chunks.get(key) ?? chunks.set(key, {}).get(key);
    }
    (bucket.toon ||= []).push(gm);
  }
  function mergeInto(target, parts) {
    for (const [kind, list] of Object.entries(parts)) {
      const m = new THREE.Mesh(mergeGeometries(list), BATCH_MATS[kind]);
      m.castShadow = kind !== 'glow';
      m.receiveShadow = true;
      target.add(m);
      list.forEach((gm) => gm.dispose());
    }
  }
  function flushBatch() {
    for (const [key, parts] of chunks) {
      const [cx, cz] = key.split(',').map(Number);
      const grp = new THREE.Group();
      grp.name = `realm-chunk-${key}`;
      mergeInto(grp, parts);
      scene.add(grp);
      pieces.push({ id: `realm:chunk:${key}`, root: grp, at: [(cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK], r: CHUNK * 0.71 });
    }
    chunks = new Map();
  }
  // Runs a builder into its own merged group instead of the static batch.
  function buildGroup(fn) {
    const saved = own, grp = new THREE.Group();
    own = {};
    at(0, 0);
    fn();
    mergeInto(grp, own);
    own = saved;
    return grp;
  }

    /* ---------- the tall grass (the ground painter and the flowers keep out of it) ---------- */
  const tallType = (cx, cy) => {
    for (const [x1, y1, x2, y2, type] of TALL) {
      if (cx < x1 || cx > x2 || cy < y1 || cy > y2) continue;
      const border = cx === x1 || cx === x2 || cy === y1 || cy === y2;
      if (!border || hash(cx, cy, 31) > 0.35) return type;
    }
    return null;
  };

  /* ---------- ground texture: painted once from the world queries, 32 px per tile ----------
     Painted in 1024 px chunks (one texture each), so the big stitched map stays fast to paint and
     within GPU texture limits; each chunk only checks the paths that come near it. */
  const S = 2, CH = 1024, GW = MAP_W * T * S, GH = MAP_H * T * S;
  const groundChunks = []; // { canvas, glow, x, y } in texture pixels
  /* Painting the ground is most of the load time (seconds for the big map), and it comes out the same
     every time until the page or the map changes. So the finished chunks are kept in the browser's
     cache under a fingerprint of this page and the map, and the next load (leaving the arena, a
     reload) just draws them back. Any change to the page or map makes a new fingerprint and a repaint. */
  const GROUND_CACHE = 'realm-ground', GROUND_AREA = `/__ground/land/${g.id === 'fields' || A.parts ? 'world' : g.id}`;
  const fingerprint = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
  const GROUND_KEY = fingerprint(JSON.stringify([A.title, PATHS, PONDS, PLANKS, A.grid ?? null, A.plots ?? null, MINE?.rows ?? null]) + `${MAP_W}x${MAP_H}|${S}|land-1`); // (the area's own layout: a change repaints)
  async function loadGround() {
    try {
      const c = await caches.open(GROUND_CACHE), meta = await c.match(`${GROUND_AREA}/meta`);
      if (!meta || !GROUND_KEY) return null;
      const m = await meta.json();
      if (m.key !== GROUND_KEY) return null;
      const draw = async (url, w, h) => {
        const r = await c.match(url);
        if (!r) throw new Error('missing chunk');
        const bmp = await createImageBitmap(await r.blob()), cv = canvasOf(w, h);
        cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close();
        return cv;
      };
      return await Promise.all(m.chunks.map(async (ch, i) => ({ x: ch.x, y: ch.y,
        canvas: await draw(`${GROUND_AREA}/${i}`, ch.w, ch.h), glow: ch.glow ? await draw(`${GROUND_AREA}/${i}g`, ch.w, ch.h) : null })));
    } catch (e) { return null; }
  }
  async function saveGround() { // after the first frame, in the background
    try {
      if (!GROUND_KEY) return;
      const c = await caches.open(GROUND_CACHE), put = (url, cv) => new Promise((r) => cv.toBlob((b) => r(b && c.put(url, new Response(b))), 'image/webp', 0.92)); // near-lossless, and far quicker to encode than PNG
      for (const [i, ch] of groundChunks.entries()) { await put(`${GROUND_AREA}/${i}`, ch.canvas); if (ch.glow) await put(`${GROUND_AREA}/${i}g`, ch.glow); }
      await c.put(`${GROUND_AREA}/meta`, new Response(JSON.stringify({ key: GROUND_KEY, chunks: groundChunks.map((ch) => ({ x: ch.x, y: ch.y, w: ch.canvas.width, h: ch.canvas.height, glow: !!ch.glow })) })));
    } catch (e) {}
  }
  const cachedGround = await loadGround();
  if (cachedGround) groundChunks.push(...cachedGround);
  else {
    const GRASS = { grass: [rgb('#69c24a'), rgb('#58ac3e')], town: [rgb('#72c64c'), rgb('#5cb040')], forest: [rgb('#4fa23e'), rgb('#3f8c34')] }; // the Kingdom island's
    const PATH = [rgb('#f1e4c1'), rgb('#e8d3a2')], PATH_LIP = rgb('#c9a86a');
    const BEACH = [rgb('#f4dca4'), rgb('#e6c98c')], SAND = rgb('#eed39a');
    const ASPHALT = [rgb('#2a2450'), rgb('#211c42')], PAINT = rgb('#c6f000'), CURB = rgb('#4f4390'), BRICK = [rgb('#efe0f8'), rgb('#dcc8ee')], BRICK_J = rgb('#a88ac8'); // Send Town's streets
    const DIRT = [rgb('#8a6440'), rgb('#7a5636')], FURROW = rgb('#5a3e28');
    const PLANK = [rgb('#b07a48'), rgb('#946238')], PLANK_J = rgb('#5a3a22');
    const COBBLE = [rgb('#f1e4c1'), rgb('#e2cc9c')], COBBLE_J = rgb('#b8955e'), COBBLE_K = rgb('#fff4dc');
    const ROCK_D = [rgb('#241c34'), rgb('#1a1428')], ROCK_F = [rgb('#4a405e'), rgb('#3c344e')], POOL = [rgb('#1a6a8a'), rgb('#124a6a')];
    const SAND_A = [rgb('#e8cc92'), rgb('#d8b67a')], SAND_RIM = rgb('#c8a66c'), SAND_RED = rgb('#b8452e');
    const DEEP = rgb('#2f6cc0'), RIPPLE = rgb('#6aa8e8'), SHALLOW = rgb('#4c96d6'), FOAM = rgb('#dcf4ff');
    const NONE = [0, 0, 0], G_FOAM = rgb('#2ac8ff'), G_WATER = rgb('#0a1c50'); // glow only underground
    const styleAt = A.groundAt || (() => (TOWN ? 'town' : A.ground || 'grass'));
    const PAD = 10;
    // Per-tile pre-pass: tiles with no water or planks within a tile of them, and tiles well clear of
    // every path, skip those per-pixel queries (most of a big map is plain grass or forest).
    const styleT = [], beachT = new Uint8Array(MAP_W * MAP_H); // beach: 0 none, 1 whole tile, 2 check per pixel
    const dryT = new Uint8Array(MAP_W * MAP_H), farT = new Uint8Array(MAP_W * MAP_H), clearT = new Uint8Array(MAP_W * MAP_H);
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      const dry = !PLANKS.some(([x1, y1, x2, y2]) => tx + 2 > x1 && tx - 1 < x2 + 1 && ty + 2 > y1 && ty - 1 < y2 + 1)
        && !PONDS.some((p) => Math.abs(tx + 0.5 - p.cx) < p.rx + 1.6 && Math.abs(ty + 0.5 - p.cy) < p.ry + 1.6)
        && !(A.sea && [[-1, -1], [2, -1], [-1, 2], [2, 2], [0.5, 0.5], [0.5, -1], [0.5, 2], [-1, 0.5], [2, 0.5]].some(([ox, oy]) => A.sea(tx + ox, ty + oy)));
      dryT[ty * MAP_W + tx] = dry ? 1 : 0;
      let d = 1e9;
      for (const sg of PATHS) d = Math.min(d, distSeg(tx + 0.5, ty + 0.5, sg) - sg[4]);
      clearT[ty * MAP_W + tx] = d > 1.4 ? 1 : 0;
      styleT[ty * MAP_W + tx] = styleAt(tx + 0.5, ty + 0.5);
      const b = A.beach ? [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([ox, oy]) => A.beach(tx + ox, ty + oy)).length : 0;
      beachT[ty * MAP_W + tx] = b === 4 ? 1 : b ? 2 : 0;
    }
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx, y = ty + dy;
        if (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && !dryT[y * MAP_W + x]) { all = 0; break; }
      }
      farT[ty * MAP_W + tx] = all;
    }
    const tileOf = (px, py) => Math.min(MAP_H - 1, Math.max(0, Math.floor(py / T))) * MAP_W + Math.min(MAP_W - 1, Math.max(0, Math.floor(px / T)));
    const chunkCount = Math.ceil(GH / CH) * Math.ceil(GW / CH);
    for (let cy0 = 0; cy0 < GH; cy0 += CH) for (let cx0 = 0; cx0 < GW; cx0 += CH) {
      await LOAD.tick(28 + 22 * groundChunks.length / chunkCount); // keep the bar moving through the long paint
      const w = Math.min(CH, GW - cx0), h = Math.min(CH, GH - cy0), PW = w + PAD * 2, PH = h + PAD * 2;
      const bx1 = cx0 / S / T - 1, by1 = cy0 / S / T - 1, bx2 = (cx0 + w) / S / T + 1, by2 = (cy0 + h) / S / T + 1;
      q.setPaths(PATHS.filter(([x1, y1, x2, y2, r]) => Math.max(x1, x2) + r + 1 > bx1 && Math.min(x1, x2) - r - 1 < bx2 && Math.max(y1, y2) + r + 1 > by1 && Math.min(y1, y2) - r - 1 < by2));
      // water / plank masks with a margin, so shore foam and sand look across chunk edges (off-map = neither)
      const wet = new Uint8Array(PW * PH), plk = new Int8Array(PW * PH);
      for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
        const gx = cx0 + x - PAD, gy = cy0 + y - PAD, i = y * PW + x;
        if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) { plk[i] = 1; continue; }
        if (dryT[tileOf(gx / S, gy / S)]) { plk[i] = -1; continue; }
        plk[i] = PLANKS.length ? plankAt(gx / S, gy / S) : -1;
        wet[i] = waterAt(gx / S, gy / S) + 1;
      }
      const isDry = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && !wet[y * PW + x] && plk[y * PW + x] < 0;
      const isWet = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && wet[y * PW + x] > 0;
      const near = (x, y, test, max) => { for (let d = 1; d <= max; d++) if (test(x, y - d) || test(x - d, y) || test(x + d, y) || test(x, y + d)) return d; return 99; };
      const canvas = canvasOf(w, h), glowC = UNDER ? canvasOf(w, h) : null;
      const img = canvas.getContext('2d').createImageData(w, h), glow = UNDER ? glowC.getContext('2d').createImageData(w, h) : null;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const gx = cx0 + x, gy = cy0 + y, mx = x + PAD, my = y + PAD, mi = my * PW + mx, px = gx / S, py = gy / S;
        const tile = tileOf(px, py), n = vnoise((gx & ~1) / S, (gy & ~1) / S, 22), style = styleT[tile], G = GRASS[style] || GRASS.grass;
        let c = beachT[tile] === 1 || (beachT[tile] === 2 && A.beach(px / T, py / T)) ? mix(BEACH[0], BEACH[1], n) : mix(G[0], G[1], n), g = NONE;
        const e = clearT[tile] ? 9 : pathEdge(px, py);
        if (e < 0 && style === 'town') {
          // cobblestones: staggered rows of rounded grey stones with dark mortar, a lighter kerb at the edge
          const row = Math.floor(py / 5), sx = px + (row % 2) * 3.5, col = Math.floor(sx / 7), fx = sx % 7, fy = py % 5;
          c = e > -0.1 ? COBBLE_K : fx < 0.8 || fy < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(col, row, 43));
          if (fx > 1.5 && fx < 3 && fy > 1.2 && fy < 2.2 && e <= -0.1) c = mix(c, [255, 255, 255], 0.12); // highlight
        } else if (e < 0) {
          c = e > -0.07 ? PATH_LIP : mix(PATH[0], PATH[1], vnoise(px, py, 9));
          if (hash(gx >> 2, gy >> 2, 44) > 0.94) c = mix(c, [255, 240, 210], 0.25); // pebbles
        } else if (e < 0.08) c = mix(c, [40, 60, 20], 0.3); // soft grass shadow along the edge
        if (wet[mi]) {
          const d = near(mx, my, isDry, 7);
          const ripple = Math.sin(px * 0.32 + Math.sin(py * 0.21) * 2.5 + n * 5) > 0.93;
          c = d <= 2 ? FOAM : d <= 6 ? SHALLOW : ripple ? RIPPLE : DEEP;
          if (PONDS[wet[mi] - 1] && PONDS[wet[mi] - 1].murky) c = [c[0] * 0.5, c[1] * 0.9, c[2] * 0.75];
        } else if (!farT[tile] && plk[mi] < 0 && near(mx, my, isWet, 9) <= 9) c = SAND;
        if (A.grid && !(A.grid.box && (px / T < A.grid.box[0] || py / T < A.grid.box[1] || px / T >= A.grid.box[2] || py / T >= A.grid.box[3]))) {
          const tx = px / T, ty = py / T, kind = gridKind(tx, ty), plot = plotAt(tx, ty);
          if (kind === 'road' || kind === 'cross') c = mix(ASPHALT[0], ASPHALT[1], vnoise(px, py, 6));
          else if (kind === 'line' || kind === 'zebra') c = PAINT;
          else if (kind === 'curb') c = CURB;
          else if (kind === 'walk') {
            const row = Math.floor(py / 8), bx = (px + (row % 2) * 8) % 16;
            c = py % 8 < 0.75 || bx < 0.75 ? BRICK_J : mix(BRICK[0], BRICK[1], hash(Math.floor((px + (row % 2) * 8) / 16), row, 41));
          } else if (plot) c = plot[4] !== 'dirt' && ty % 1 < 0.22 ? FURROW : mix(DIRT[0], DIRT[1], vnoise(px, py, 5));
        }
        if (INDOOR) {
          const row = Math.floor(py / 6), off = (row * 37) % 32, pl = Math.floor((px + off) / 32);
          c = py % 6 < 0.6 || (px + off) % 32 < 0.6 ? PLANK_J : mix(PLANK[0], PLANK[1], hash(pl, row, 51));
        }
        if (CAVE) {
          const cell = (a, b) => (CAVE[Math.floor(b / (S * T))] || '')[Math.floor(a / (S * T))] || '#', ch = cell(gx, gy), n2 = vnoise(px, py, 7);
          if (ch === '#') c = mix(ROCK_D[0], ROCK_D[1], n2);
          else if (ch === '~') {
            const d = near(gx, gy, (a, b) => cell(a, b) !== '~', 6);
            c = d <= 2 ? FOAM : mix(POOL[0], POOL[1], n2); g = d <= 2 ? G_FOAM : G_WATER;
          } else { c = mix(ROCK_F[0], ROCK_F[1], n2); if (hash(px >> 3, py >> 3, 77) > 0.93) c = mix(c, [255, 255, 255], 0.08); }
        }
        if (PIT) { // raked sand in the pit with a painted emblem in the middle; flagstones outside
          const r = Math.hypot(px / T - ARENA_X, py / T - ARENA_Z);
          if (r < ARENA_R) {
            c = mix(SAND_A[0], SAND_A[1], vnoise(px, py, 8));
            if (Math.sin(r * 9) > 0.85) c = mix(c, [150, 110, 60], 0.12); // rake rings
            if (r > 2.9 && r < 3.2) c = SAND_RIM; else if (r > 0.95 && r < 1.2) c = SAND_RED;
            else if (r > ARENA_R - 0.35) c = mix(c, [60, 40, 20], 0.25);
          } else {
            const row = Math.floor(py / 8), bx = (px + (row % 2) * 6) % 12;
            c = py % 8 < 0.8 || bx < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(Math.floor((px + (row % 2) * 6) / 12), row, 46));
          }
        }
        const k = (y * w + x) * 4;
        img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
        if (glow) { glow.data[k] = g[0]; glow.data[k + 1] = g[1]; glow.data[k + 2] = g[2]; glow.data[k + 3] = 255; }
      }
      canvas.getContext('2d').putImageData(img, 0, 0);
      if (glow) glowC.getContext('2d').putImageData(glow, 0, 0);
      groundChunks.push({ canvas, glow: glowC, x: cx0, y: cy0 });
    }
    q.setPaths(null);
  }

  const WOOD = '#b0703e', WOOD_DK = '#7a4428', ROCK = TOWN ? '#a09c94' : '#a49ad6', ROCK_DK = TOWN ? '#827e78' : '#8a80c0';
  // the rocks' stone (nature.js's looks): a grey granite in town, Sendy's lilac-grey out in the realm, the Mine's darker
  const STONE = { rock: TOWN ? '#a09c94' : '#9d97ab', rock2: TOWN ? '#6e6a64' : '#686276', moss: '#4f7a3a', mossAmt: 0.35, lichen: 0.3, lichenCol: '#c9cdb0', strata: 0.2 };
  const MINE_STONE = { rock: '#5a5470', rock2: '#34304a', lichen: 0.15, lichenCol: '#8a86a8', strata: 0.35 };
  const BUILD = {
    tree_round(r) {
      put('toon', 'trunk', '#8a4a2c', 0, 1.0, 0, 0.3, 2.0, 0.3);
      put('toon', 'sph', '#46bb3c', 0, 2.7, 0, 1.3, 1.15, 1.3);
      put('toon', 'sph', '#5ad048', 0.55, 3.3, 0.3, 0.85);
      put('toon', 'sph', '#38a636', -0.65, 2.45, -0.3, 0.95);
      put('toon', 'sph', '#4fc542', 0.2, 2.35, 0.8, 0.8);
    },
    tree_oak(r) {
      put('toon', 'trunk', '#6a3a24', 0, 1.1, 0, 0.38, 2.2, 0.38);
      put('toon', 'sph', '#2f9a36', 0, 3.0, 0, 1.55, 1.25, 1.55);
      put('toon', 'sph', '#3aae3c', 0.8, 3.4, -0.2, 1.0);
      put('toon', 'sph', '#25862e', -0.8, 2.8, 0.4, 1.05);
    },
    tree_pine(r) {
      put('toon', 'trunk', '#7a3e26', 0, 0.5, 0, 0.24, 1.0, 0.24);
      put('flat', 'cone', '#2fa45a', 0, 2.3, 0, 1.35, 3.4, 1.35);
      put('flat', 'cone', '#3cba66', 0, 3.6, 0, 0.9, 2.2, 0.9);
    },
    bush() {
      put('toon', 'sph', '#3fb83a', 0, 0.35, 0, 0.5, 0.42, 0.5);
      put('toon', 'sph', '#52cc44', 0.25, 0.48, 0.1, 0.32);
      put('toon', 'sph', '#33a032', -0.25, 0.38, 0.15, 0.3);
    },
    stump_tall() { putNature(bakedPlant('stump', 2), 0, 0, 0, 1, 1.7); },
    stump_short() { putNature(bakedPlant('stump', 3), 0, 0, 0, 1.05, 0.9); },
    boulder(r) { putNature(bakedNature('boulder', STONE, 1 + Math.floor(r * 3)), 0, 0, 0, 0.62, 0.75, r * 6); putNature(bakedNature('pebbles', STONE, 2), 0.32, 0, 0.22, 0.5); },
    crystal(r) {
      put('flat', 'dod', '#6a5aa8', 0, 0.1, 0, 0.42, 0.2, 0.42);
      put('gem', 'oct', '#7ac8ff', 0, 0.75, 0, 0.26, 0.85, 0.26, 0, r * 3, 0.1);
      put('gem', 'oct', '#a08aff', 0.28, 0.45, 0.1, 0.17, 0.55, 0.17, 0.2, 0, -0.35);
      put('gem', 'oct', '#8ad8ff', -0.25, 0.4, -0.05, 0.15, 0.5, 0.15, -0.1, 0, 0.4);
    },
    house(w, d, wall, roof, trim) {
      const W = w - 0.6, D = d - 0.6, H = 2.4, f = D / 2 + 0.02;
      put('toon', 'box', '#3a2a5a', 0, 0.15, 0, W + 0.2, 0.3, D + 0.2);
      put('toon', 'box', wall, 0, H / 2, 0, W, H, D);
      put('flat', 'pyr', roof, 0, H + 0.95, 0, (W + 0.6) / 1.414, 1.9, (D + 0.6) / 1.414, 0, Math.PI / 4, 0);
      put('glow', 'box', trim, 0, H + 0.02, f + 0.28, W + 0.5, 0.08, 0.08);
      put('toon', 'box', '#5a4a7a', W / 4, H + 1.3, -D / 6, 0.5, 1.3, 0.5);
      put('toon', 'box', '#2a1030', 0, 0.75, f, 0.85, 1.5, 0.06);
      put('glow', 'box', '#ffd84a', 0.25, 0.8, f + 0.04, 0.08, 0.08, 0.04);
      for (const x of [-W / 3, W / 3]) {
        put('toon', 'box', '#2a1838', x, 1.55, f, 0.85, 0.85, 0.06);
        put('glow', 'box', '#ffe56a', x, 1.55, f + 0.02, 0.66, 0.66, 0.06);
      }
      for (const s of [-1, 1]) put('glow', 'box', '#ffe56a', s * (W / 2 + 0.02), 1.55, 0, 0.06, 0.6, 0.6);
    },
    house_a(r, w, d) { BUILD.house(w, d, '#4a3fa8', '#f4f6f0', '#f4f6f0'); },
    house_b(r, w, d) { BUILD.house(w, d, '#3a4a9a', '#2ad0ff', '#c8ff2e'); },
    tavern(r, w, d) {
      BUILD.house(w, d, '#5a2e6a', '#ffb02a', '#ffcf3a');
      put('toon', 'box', WOOD_DK, w / 2 - 0.5, 2.0, d / 2, 0.06, 0.06, 0.7);
      put('glow', 'box', '#c8ff2e', w / 2 - 0.5, 1.65, d / 2 + 0.3, 0.7, 0.45, 0.06);
    },
    cave_entrance(r, w, d) {
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (i / 8), x = -Math.cos(a) * 1.7, y = Math.sin(a) * 1.4;
        put('flat', 'dod', i % 2 ? ROCK : '#8a80c0', x, y + 0.3, -0.1, 0.7, 0.65, 0.7, i, i * 0.7, 0);
      }
      put('flat', 'dod', '#7a70b0', 0, 1.2, -0.7, 2.0, 1.4, 0.9);
      put('toon', 'box', '#10041a', 0, 0.7, 0.05, 2.0, 1.4, 0.5);
      put('gem', 'oct', '#7ac8ff', -1.9, 0.5, 0.5, 0.18, 0.6, 0.18, 0, 0, 0.3);
      put('gem', 'oct', '#a08aff', 1.9, 0.55, 0.5, 0.2, 0.7, 0.2, 0, 0, -0.3);
      put('glow', 'box', '#f4f6f0', 0, 1.62, 0.36, 2.2, 0.08, 0.08);
    },
    log() { putNature(bakedPlant('log', 1), 0, -0.04, 0, 1.05, 1.4); }, // (bark, moss, its rings at the cut ends: nature.js)
    lighthouse() {
      for (let i = 0; i < 5; i++) put('toon', 'cyl', i % 2 ? '#ff3a6a' : '#f8f0ff', 0, 0.5 + i, 0, 0.8 - i * 0.08, 1, 0.8 - i * 0.08);
      put('toon', 'cyl', '#2a1a3a', 0, 5.1, 0, 0.75, 0.15, 0.75);
      put('glow', 'cyl', '#ffe56a', 0, 5.5, 0, 0.42, 0.7, 0.42);
      put('flat', 'pyr', '#ff3a6a', 0, 6.2, 0, 0.6, 0.7, 0.6);
    },
    ship(len, beam, sail, masts) {
      put('toon', 'box', '#6a3420', 0, 0.1, 0, beam, 0.9, len);
      put('flat', 'pyr', '#6a3420', 0, 0.1, len / 2 + 0.4, beam / 1.414, 0.9, 1.2, Math.PI / 2, Math.PI / 4, 0);
      put('toon', 'box', '#c08a5a', 0, 0.57, 0, beam - 0.2, 0.05, len - 0.2);
      put('glow', 'box', '#ffcf3a', 0, 0.6, 0, beam + 0.04, 0.06, len + 0.04);
      masts.forEach((z, i) => {
        put('toon', 'cyl', WOOD_DK, 0, 2.2, z, 0.08, 3.4, 0.08);
        if (sail) put('toon', 'box', sail, 0, 2.4 - i * 0.2, z + 0.05, beam * 0.9, 2.0, 0.05);
      });
    },
    pirate_ship(r, w, d) { BUILD.ship(d * 1.4, 2.4, '#2a1a2a', [-1.2, 1.0]); },
    sloop(r, w, d) { BUILD.ship(d * 1.4, 1.4, '#fff4e0', [0]); },
    rowboat() { BUILD.ship(1.6, 0.8, null, []); },
    palm(r) {
      for (let i = 0; i < 5; i++) put('toon', 'cyl', i % 2 ? '#c08a5a' : '#a8744a', i * i * 0.04, 0.4 + i * 0.72, 0, 0.17 - i * 0.012, 0.75, 0.17 - i * 0.012, 0, 0, -0.08 * i);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        put('flat', 'tri', i % 2 ? '#3fcf4a' : '#2fb042', 0.64 + Math.cos(a) * 0.75, 3.55, Math.sin(a) * 0.75, 0.32, 1.7, 0.1, 0, -a, -1.15);
      }
      put('toon', 'sph', '#6a3a24', 0.7, 3.6, 0, 0.16);
    },
    barrel() {
      put('toon', 'cyl', WOOD, 0, 0.42, 0, 0.32, 0.84, 0.32);
      for (const y of [0.18, 0.66]) put('toon', 'cyl', '#3a2a4a', 0, y, 0, 0.335, 0.06, 0.335);
    },
    crate() { put('toon', 'box', '#c88a52', 0, 0.38, 0, 0.75); put('toon', 'box', WOOD_DK, 0, 0.38, 0, 0.78, 0.1, 0.78); },
    sack() { put('toon', 'sph', '#e0c08a', 0, 0.32, 0, 0.36, 0.34, 0.32); },
    cannon() { put('toon', 'box', WOOD_DK, 0, 0.25, 0, 0.8, 0.4, 0.6); put('toon', 'cyl', '#2a2438', 0, 0.55, 0.2, 0.2, 1.4, 0.2, Math.PI / 2 - 0.2, 0, 0); },
    rope_coil() { put('toon', 'tor', '#d8b07a', 0, 0.1, 0, 0.3, 0.3, 0.5, Math.PI / 2, 0, 0); },
    anchor() { put('toon', 'box', '#3a3450', 0, 0.5, 0, 0.12, 0.9, 0.12); put('toon', 'tor', '#3a3450', 0, 0.25, 0, 0.32, 0.32, 0.5, 0, 0, 0); },
    chest() { put('toon', 'box', '#8a4a2c', 0, 0.25, 0, 0.8, 0.5, 0.55); put('toon', 'box', '#ffcf3a', 0, 0.52, 0, 0.84, 0.1, 0.6); put('glow', 'box', '#ffe56a', 0, 0.35, 0.29, 0.14, 0.16, 0.04); },
    bollard() { put('toon', 'cyl', '#2a2438', 0, 0.25, 0, 0.15, 0.5, 0.15); put('toon', 'sph', '#2a2438', 0, 0.52, 0, 0.18, 0.1, 0.18); },
    buoy() { put('toon', 'sph', '#ff3a5a', 0, 0.1, 0, 0.32); put('toon', 'cyl', '#f8f0ff', 0, 0.1, 0, 0.33, 0.12, 0.33); put('glow', 'sph', '#ffe56a', 0, 0.55, 0, 0.08); },

    // farm
    barn(r, w, d) {
      const W = w - 0.6, D = d - 0.6, H = 2.6, f = D / 2 + 0.02, run = D / 2 + 0.35, L = Math.hypot(run, 1.4), th = Math.atan2(1.4, run);
      put('toon', 'box', '#c8362e', 0, H / 2, 0, W, H, D);
      for (const k of [-1, 1]) put('toon', 'box', '#4a3a4a', 0, H + 0.68, k * run / 2, W + 0.4, 0.14, L, k * th, 0, 0);
      put('toon', 'box', '#f4f0e8', 0, H + 1.42, 0, W + 0.45, 0.14, 0.2);
      put('toon', 'pyr', '#c8362e', 0, H + 0.62, 0, W / 2, 1.3, D / 2 + 0.02, 0, Math.PI / 4, 0);
      put('toon', 'box', '#8a2a24', 0, 1.05, f, 1.8, 2.1, 0.08);
      put('toon', 'box', '#f4f0e8', 0, 1.05, f + 0.05, 1.9, 0.12, 0.04);
      for (const k of [-1, 1]) put('toon', 'box', '#f4f0e8', 0, 1.05, f + 0.06, 2.3, 0.1, 0.04, 0, 0, k * 0.85);
      put('glow', 'box', '#ffe56a', 0, H + 0.45, f + 0.02, 0.6, 0.5, 0.05);
      put('toon', 'cyl', '#e8c860', W / 2 + 0.55, 0.45, f - 0.4, 0.45, 0.9, 0.45);
      put('toon', 'cyl', '#d8b048', W / 2 + 0.5, 0.35, f + 0.45, 0.4, 0.7, 0.4, Math.PI / 2, 0, 0);
    },
    signpost() {
      put('toon', 'box', WOOD_DK, 0, 0.6, 0, 0.12, 1.2, 0.12);
      put('toon', 'box', '#d8a868', 0, 1.15, 0.05, 0.9, 0.45, 0.06);
    },

    // workshop interior
    craft_table(r, w, d) {
      const W = w - 0.3, D = d - 0.5, top = 0.95, wood = '#8a5a32', dark = '#5a3a22';
      put('toon', 'box', wood, 0, top, 0.2, W, 0.14, D);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', dark, x * (W / 2 - 0.1), top / 2, 0.2 + z * (D / 2 - 0.1), 0.14, top, 0.14);
      put('toon', 'box', dark, 0, 0.3, 0.2, W - 0.2, 0.08, D - 0.2);
      put('toon', 'box', dark, 0, 1.75, -0.45, W, 1.5, 0.08);
      put('toon', 'box', '#a8743f', 0, 1.75, -0.4, W - 0.2, 1.35, 0.03);
      // tools on the pegboard
      put('toon', 'box', '#9aa3b0', -0.8, 1.9, -0.36, 0.08, 0.5, 0.04);
      put('toon', 'box', '#6a4426', -0.8, 1.55, -0.36, 0.07, 0.3, 0.05);
      put('toon', 'box', '#9aa3b0', 0.85, 2.0, -0.36, 0.5, 0.18, 0.03);
      put('toon', 'box', '#6a4426', 1.15, 2.0, -0.36, 0.14, 0.16, 0.05);
      put('toon', 'tor', '#d8b07a', 0.1, 1.95, -0.36, 0.16, 0.16, 0.3);
      // on the bench: hammer, saw, scroll, jars, vise and a glowing rune circle with a floating crystal
      put('toon', 'cyl', '#6a4426', -0.9, top + 0.1, 0.3, 0.03, 0.45, 0.03, 0, 0.4, Math.PI / 2);
      put('toon', 'box', '#5a5c66', -0.75, top + 0.12, 0.45, 0.12, 0.1, 0.24, 0, 0.4, 0);
      put('toon', 'cyl', '#f2e6c8', 0.75, top + 0.1, 0.45, 0.07, 0.6, 0.07, 0, 0.3, Math.PI / 2);
      put('toon', 'cyl', '#5ab4ff', 1.05, top + 0.18, -0.05, 0.09, 0.22, 0.09);
      put('toon', 'cyl', '#6aff8a', 0.85, top + 0.15, -0.1, 0.07, 0.18, 0.07);
      put('toon', 'box', '#3a3a44', -1.15, top + 0.15, -0.05, 0.25, 0.2, 0.3);
      put('glow', 'tor', '#7ae0ff', 0, top + 0.09, 0.15, 0.32, 0.32, 0.2, Math.PI / 2, 0, 0);
      put('gem', 'oct', '#7ac8ff', 0, top + 0.5, 0.15, 0.12, 0.2, 0.12);
    },
    shelf() {
      const dark = '#6a4426';
      put('toon', 'box', dark, 0, 1.25, -0.1, 1.8, 2.5, 0.5);
      put('toon', 'box', '#8a5a32', 0, 1.25, 0.0, 1.62, 2.3, 0.4);
      for (const y of [0.45, 1.1, 1.75]) put('toon', 'box', dark, 0, y, 0.05, 1.66, 0.06, 0.42);
      const jar = ['#c06aff', '#5ab4ff', '#ff4a6a', '#6aff8a', '#ffd23a'];
      for (let i = 0; i < 5; i++) put('toon', 'cyl', jar[i], -0.62 + i * 0.31, 0.62, 0.08, 0.09, 0.26, 0.09);
      for (let i = 0; i < 7; i++) put('toon', 'box', ['#8a2a24', '#2f4ea0', '#3f8a3a', '#a8743f'][i % 4], -0.66 + i * 0.22, 1.33, 0.08, 0.14, 0.4 - (i % 3) * 0.05, 0.3);
      put('toon', 'sph', '#e8dcc0', -0.4, 1.95, 0.08, 0.14);
      put('toon', 'box', '#8a4a2c', 0.4, 1.92, 0.08, 0.5, 0.28, 0.3);
    },
    fireplace() {
      put('toon', 'box', '#8c8478', 0, 1.3, -0.15, 2.0, 2.6, 0.7);
      put('toon', 'box', '#1a120c', 0, 0.6, 0.12, 1.1, 1.0, 0.3);
      put('toon', 'box', '#6a4426', 0, 1.45, 0.25, 2.2, 0.14, 0.4);
      put('toon', 'box', '#8c8478', 0, 2.6, -0.2, 0.9, 1.6, 0.5);
      for (const k of [-1, 1]) put('toon', 'cyl', '#5a3a22', k * 0.15, 0.2, 0.2, 0.08, 0.7, 0.08, 0, k * 0.5, Math.PI / 2);
      put('glow', 'cone', '#ff7a2a', 0, 0.45, 0.2, 0.3, 0.55, 0.3);
      put('glow', 'cone', '#ffd84a', 0, 0.38, 0.22, 0.17, 0.35, 0.17);
    },
    bed() {
      put('toon', 'box', '#6a4426', 0, 0.25, 0, 1.6, 0.5, 2.7);
      put('toon', 'box', '#f2ead8', 0, 0.55, 0, 1.45, 0.2, 2.55);
      put('toon', 'box', '#b8322e', 0, 0.62, 0.35, 1.5, 0.12, 1.8);
      put('toon', 'box', '#ffffff', 0, 0.72, -0.95, 0.9, 0.18, 0.45);
      put('toon', 'box', '#6a4426', 0, 0.7, -1.35, 1.6, 1.0, 0.12);
    },
    table() {
      put('toon', 'cyl', '#9a6a3a', 0, 0.75, 0, 0.8, 0.08, 0.8);
      put('toon', 'cyl', '#6a4426', 0, 0.37, 0, 0.1, 0.74, 0.1);
      for (const k of [-1, 1]) { put('toon', 'cyl', '#8a5a32', k * 1.0, 0.4, 0.1, 0.25, 0.06, 0.25); put('toon', 'cyl', '#6a4426', k * 1.0, 0.2, 0.1, 0.05, 0.4, 0.05); }
      put('toon', 'cyl', '#f2ead8', 0.2, 0.9, 0.1, 0.05, 0.22, 0.05);
      put('glow', 'cone', '#ffd84a', 0.2, 1.06, 0.1, 0.04, 0.1, 0.04);
      put('toon', 'cyl', '#8a5a32', -0.3, 0.86, -0.1, 0.09, 0.16, 0.09);
    },

    // mine
    crystal_blue(r) { BUILD.crystals(r, '#7ac8ff', '#a8e4ff'); },
    crystal_purple(r) { BUILD.crystals(r, '#a08aff', '#d0b8ff'); },
    crystals(r, a, b) {
      put('flat', 'dod', '#3a3050', 0, 0.15, 0, 0.8, 0.3, 0.5);
      [[0, 0, 1.6, 0], [-0.45, 0.1, 1.0, 0.4], [0.5, -0.1, 1.2, -0.35], [0.2, 0.25, 0.8, -0.2], [-0.2, -0.2, 0.9, 0.25]].forEach(([x, z, h, tilt], i) =>
        put('gem', 'oct', i % 2 ? b : a, x, 0.2 + h / 2, z, 0.22, h / 2, 0.22, tilt * 0.6, i, tilt));
    },
    stalagmite_big(r) {
      // the cave's stone grown up in spires (nature.js outcrops, drawn tall)
      putNature(bakedNature('outcrop', MINE_STONE, 7 + Math.floor(r * 3)), 0, 0, 0, 0.85, 2.1, r * 5);
      putNature(bakedNature('outcrop', MINE_STONE, 11), 0.35, 0, 0.2, 0.42, 0.95, 1.3);
      putNature(bakedNature('outcrop', MINE_STONE, 12), -0.3, 0, -0.15, 0.34, 0.76, 2.6);
    },
    stalagmite_small(r) { putNature(bakedNature('outcrop', MINE_STONE, 13 + Math.floor(r * 2)), 0, 0, 0, 0.56, 0.95, r * 5); putNature(bakedNature('outcrop', MINE_STONE, 15), 0.25, 0, 0.1, 0.28, 0.48, 0.8); },
    node_gold(r) { BUILD.ore(r, '#ffcf3a', true); },
    node_iron(r) { BUILD.ore(r, '#c8d0dc', false); },
    node_crystal(r) { BUILD.ore(r, '#7ac8ff', true); },
    ore(r, c, shiny) {
      put('flat', 'dod', '#52466e', -0.3, 0.4, 0, 0.6, 0.5, 0.55, 0, r * 4, 0);
      put('flat', 'dod', '#463c60', 0.4, 0.3, 0.1, 0.45, 0.4, 0.45, 0, r * 7, 0);
      for (let i = 0; i < 6; i++) put(shiny ? 'gem' : 'flat', 'oct', c, -0.6 + i * 0.22, 0.45 + (i % 2) * 0.25, 0.35 - (i % 3) * 0.12, 0.09);
    },
    boulders(r) { putNature(bakedNature('boulder', MINE_STONE, 4), -0.4, 0, 0, 0.75, 1.1, r * 5); putNature(bakedNature('outcrop', MINE_STONE, 5), 0.4, 0, 0.15, 0.7, 0.75); putNature(bakedNature('boulder', MINE_STONE, 6), 0.05, 0, -0.35, 0.42, 0.6, 2.1); },
    minecart() {
      put('toon', 'box', '#6a4a3a', 0, 0.5, 0, 1.3, 0.5, 0.8);
      put('toon', 'box', '#9aa3b0', 0, 0.76, 0, 1.36, 0.06, 0.86);
      for (const [x, z] of [[-0.4, 0.42], [0.4, 0.42], [-0.4, -0.42], [0.4, -0.42]]) put('toon', 'cyl', '#2a2438', x, 0.2, z, 0.17, 0.06, 0.17, Math.PI / 2, 0, 0);
      for (let i = 0; i < 5; i++) put('gem', 'oct', '#ffcf3a', -0.4 + i * 0.2, 0.8, (i % 2) * 0.15 - 0.07, 0.12);
    },
    // city pieces
    streetlamp() {
      put('toon', 'cyl', '#2a2a36', 0, 0.1, 0, 0.16, 0.2, 0.16);
      put('toon', 'cyl', '#2a2a36', 0, 1.25, 0, 0.055, 2.3, 0.055);
      put('toon', 'box', '#2a2a36', 0, 2.42, 0, 0.28, 0.06, 0.28);
      put('glow', 'box', '#ffe08a', 0, 2.62, 0, 0.18, 0.34, 0.18);
      put('flat', 'pyr', '#2a2a36', 0, 2.92, 0, 0.22, 0.24, 0.22, 0, Math.PI / 4, 0);
    },
    fountain() {
      put('toon', 'cyl', '#8a7ab8', 0, 0.25, 0, 1.45, 0.5, 1.45);
      put('glow', 'cyl', '#c8ff2e', 0, 0.51, 0, 1.47, 0.03, 1.47);
      put('gem', 'cyl', '#5ab4ff', 0, 0.52, 0, 1.28, 0.04, 1.28);
      put('toon', 'cyl', '#b4a8e0', 0, 1.0, 0, 0.22, 1.1, 0.22);
      put('toon', 'cyl', '#8a7ab8', 0, 1.55, 0, 0.62, 0.14, 0.62);
      put('gem', 'cyl', '#7ac8ff', 0, 1.63, 0, 0.52, 0.03, 0.52);
      put('glow', 'cone', '#bff8ff', 0, 2.0, 0, 0.18, 0.7, 0.18);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put('glow', 'sph', '#bff8ff', Math.cos(a) * 0.5, 1.3, Math.sin(a) * 0.5, 0.05); }
    },
    lamp() {
      put('toon', 'cyl', '#2a1648', 0, 0.12, 0, 0.18, 0.24, 0.18);
      put('toon', 'cyl', '#2a1648', 0, 1.35, 0, 0.06, 2.5, 0.06);
      put('toon', 'cyl', '#2a1648', 0, 2.62, 0, 0.2, 0.06, 0.2);
      put('glow', 'sph', '#ffe56a', 0, 2.82, 0, 0.2);
      put('glow', 'cyl', '#c8ff2e', 0, 1.3, 0, 0.075, 0.9, 0.075);
    },
    shop(r, w, d) {
      BUILD.house(w, d, '#3a3a8a', '#f4f6f0', '#f4f6f0');
      const W = w - 0.6, f = (d - 0.6) / 2, n = 7, sw = (W + 0.4) / n;
      for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? '#fff0f8' : '#c8ff2e', -W / 2 - 0.2 + (i + 0.5) * sw, 2.05, f + 0.5, sw, 0.07, 1.0, 0.35, 0, 0);
      put('toon', 'box', WOOD, 0, 0.45, f + 0.7, W * 0.7, 0.9, 0.5);
      ['#ff4a6a', '#ffd23a', '#6aff8a', '#5ab4ff', '#c06aff'].forEach((c, i) => put('toon', 'sph', c, -W * 0.28 + i * W * 0.14, 1.0, f + 0.7, 0.12));
    },
    armoury(r, w, d) {
      BUILD.house(w, d, '#2e2a5a', '#5a5a7a', '#ff9a3a');
      const f = (d - 0.6) / 2;
      put('toon', 'box', '#c0c8e0', -w / 2 + 1.1, 1.5, f + 0.12, 0.7, 0.85, 0.1);
      put('glow', 'box', '#ff9a3a', -w / 2 + 1.1, 1.55, f + 0.18, 0.2, 0.5, 0.04);
      put('glow', 'box', '#c8ff2e', 0, 3.1, f + 0.35, 0.08, 1.4, 0.06, 0, 0, 0.6);
      put('glow', 'box', '#c8ff2e', 0, 3.1, f + 0.35, 0.08, 1.4, 0.06, 0, 0, -0.6);
    },
    hall(r, w, d) {
      const W = w - 0.6, D = d - 0.6, H = 3.6, f = D / 2;
      put('toon', 'box', '#5a4a9a', 0, 0.2, 0.3, W + 0.6, 0.4, D + 1.2);
      put('toon', 'box', '#3a2a7a', 0, 0.4 + H / 2, -0.3, W, H, D - 0.6);
      put('flat', 'pyr', '#ffcf3a', 0, 0.4 + H + 1.2, -0.3, (W + 0.8) / 1.414, 2.4, (D + 0.2) / 1.414, 0, Math.PI / 4, 0);
      put('toon', 'sph', '#ffcf3a', 0, 0.4 + H + 2.6, -0.3, 0.35);
      put('glow', 'box', '#c8ff2e', 0, 0.4 + H, f - 0.6 + 0.02, W + 0.3, 0.1, 0.1);
      for (let i = 0; i < 6; i++) put('toon', 'cyl', '#f0e8ff', -W / 2 + 0.5 + i * (W - 1) / 5, 0.4 + H / 2, f + 0.1, 0.2, H, 0.2);
      put('toon', 'box', '#f0e8ff', 0, 0.45 + H, f + 0.1, W + 0.2, 0.25, 0.6);
      put('toon', 'box', '#1a0a2a', 0, 1.4, f - 0.58, 1.4, 2.0, 0.06);
      put('glow', 'box', '#ffd84a', 0, 2.5, f - 0.56, 1.5, 0.08, 0.06);
      for (const s of [-1, 1]) {
        put('glow', 'box', '#f4f6f0', s * (W / 2 - 1.6), 2.4, f - 0.56, 0.6, 1.6, 0.04);
        put('glow', 'box', '#ffe56a', s * (W / 2 - 1.6), 2.4, f - 0.54, 0.25, 0.25, 0.04);
      }
    },
    crystal_pad() {
      put('glow', 'cyl', '#d08aff', 0, 0.08, 0, 1.6, 0.16, 1.6);
      put('toon', 'cyl', '#5a3aa8', 0, 0.12, 0, 1.42, 0.2, 1.42);
      put('glow', 'cyl', '#b45aff', 0, 0.23, 0, 0.9, 0.02, 0.9);
      put('toon', 'cyl', '#6a4ab8', 0, 0.24, 0, 0.75, 0.04, 0.75);
      [[-0.9, -0.6, 1.1, 0.1], [-0.4, -0.95, 0.8, -0.2], [0.5, -0.9, 1.3, 0.15], [1.0, -0.4, 0.7, -0.25]].forEach(([x, z, h, tilt], i) =>
        put('gem', 'oct', i % 2 ? '#a08aff' : '#7ac8ff', x, 0.2 + h / 2, z, 0.22, h, 0.22, tilt, i, -tilt));
    },
  };
  // walk-through mine decor (no collision)
  // Town pieces in the Phaser city's style: half-timbered cottages with tile roofs, flower boxes and
  // blue windows; striped market stalls; a stone town hall with a clock tower; stone fountain and well.
  const ROOFS = ['#f4f6f0', '#8e4dff', '#2ed3e6', '#ffb340']; // Sendy's candy roofs
  const TOWN_BUILD = {
    cottage(w, d, roof, stone, floors = 1) {
      const W = w - 0.7, D = d - 0.7, H = 2.3 + (floors - 1) * 1.4, f = D / 2 + 0.01, wall = stone ? '#b2ac9e' : '#ecdcb8', beam = '#6a4426';
      put('toon', 'box', '#8c8478', 0, 0.25, 0, W + 0.16, 0.5, D + 0.16);
      put('toon', 'box', wall, 0, 0.5 + (H - 0.5) / 2, 0, W, H - 0.5, D);
      put('toon', 'box', wall, 0, H, 0, W, D / Math.SQRT2, D / Math.SQRT2, Math.PI / 4, 0, 0); // attic gables
      if (!stone) {
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', beam, x * W / 2, 0.5 + (H - 0.5) / 2, z * D / 2, 0.14, H - 0.5, 0.14);
        for (const y of floors > 1 ? [0.55, H / 2 + 0.3, H] : [0.55, H]) for (const k of [-1, 1]) put('toon', 'box', beam, 0, y, k * f, W + 0.04, 0.12, 0.06);
        for (const k of [-1, 1]) put('toon', 'box', beam, k * W * 0.3, 1.45, f + 0.01, 0.1, 1.5, 0.05, 0, 0, k * 0.55);
      }
      const run = D / 2 + 0.38, L = run * Math.SQRT2;
      for (const k of [-1, 1]) put('toon', 'box', roof, 0, H + D / 2 - run / 2, k * run / 2, W + 0.55, 0.16, L, k * Math.PI / 4, 0, 0);
      put('toon', 'box', mixHex(roof, '#2a1a20', 0.35), 0, H + D / 2 + 0.03, 0, W + 0.6, 0.14, 0.22);
      put('toon', 'box', '#8c8478', W / 4, H + D / 2 - 0.1, -D / 6, 0.42, 1.2, 0.42);
      put('toon', 'box', '#5a5652', W / 4, H + D / 2 + 0.52, -D / 6, 0.48, 0.1, 0.48);
      // door with frame and step
      put('toon', 'box', beam, 0, 0.95, f, 0.95, 1.5, 0.08);
      put('toon', 'box', '#8a5230', 0, 0.92, f + 0.03, 0.75, 1.36, 0.06);
      put('toon', 'sph', '#e0b048', 0.24, 0.9, f + 0.08, 0.04);
      put('toon', 'box', '#8c8478', 0, 0.06, f + 0.3, 1.2, 0.12, 0.5);
      // windows: wood frame, blue glass, flower box
      const xs = W > 3.4 ? [-W / 3, W / 3] : [-W / 3.2, W / 3.2];
      for (const fy of floors > 1 ? [1.55, H - 0.55] : [1.6]) for (const x of xs) {
        put('toon', 'box', beam, x, fy, f + 0.01, 0.74, 0.74, 0.07);
        put('toon', 'box', '#7aaee0', x, fy, f + 0.04, 0.56, 0.56, 0.05);
        put('toon', 'box', beam, x, fy, f + 0.07, 0.05, 0.56, 0.03);
        put('toon', 'box', beam, x, fy, f + 0.07, 0.56, 0.05, 0.03);
        put('toon', 'box', '#7a4a28', x, fy - 0.44, f + 0.12, 0.72, 0.14, 0.18);
        for (let i = 0; i < 4; i++) put('toon', 'sph', ['#ff7aa8', '#ffe066', '#ffffff', '#c08aff'][i], x - 0.26 + i * 0.17, fy - 0.33, f + 0.14, 0.06);
      }
      for (const k of [-1, 1]) {
        put('toon', 'box', beam, k * (W / 2 + 0.01), 1.6, 0, 0.07, 0.7, 0.7);
        put('toon', 'box', '#7aaee0', k * (W / 2 + 0.04), 1.6, 0, 0.05, 0.52, 0.52);
      }
    },
    agent_house(r, w, d) { // a navy-roofed cottage with a glowing door (decor)
      TOWN_BUILD.cottage(w, d, '#2e3f78', false);
      const f = (d - 0.7) / 2 + 0.01;
      put('glow', 'box', '#7fd8ff', 0, 0.92, f + 0.09, 0.62, 1.2, 0.03);
      put('glow', 'box', '#d8f4ff', 0, 0.92, f + 0.11, 0.38, 1.0, 0.02);
      put('toon', 'box', '#6a4426', 0, 2.0, f + 0.18, 1.5, 0.3, 0.06); // the sign board over the door
      put('glow', 'box', '#7fd8ff', 0, 2.0, f + 0.22, 1.3, 0.04, 0.02);
    },
    house_a(r, w, d) { TOWN_BUILD.cottage(w, d, ROOFS[Math.floor(r * 4)], false); },
    house_b(r, w, d) { TOWN_BUILD.cottage(w, d, ROOFS[(Math.floor(r * 4) + 1) % 4], r > 0.5); },
    tavern(r, w, d) {
      TOWN_BUILD.cottage(w, d, '#4f8a3a', false, 2);
      const W = w - 0.7, f = (d - 0.7) / 2;
      for (let i = 0; i < 7; i++) put('toon', 'box', i % 2 ? '#f2ead8' : '#3f8a3a', -W / 2 + (i + 0.5) * (W / 7), 2.0, f + 0.45, W / 7, 0.06, 0.9, 0.4, 0, 0);
      put('toon', 'cyl', '#8a5a32', W / 2 - 0.2, 0.42, f + 0.6, 0.3, 0.84, 0.3);
      put('toon', 'cyl', '#8a5a32', W / 2 - 0.85, 0.42, f + 0.7, 0.3, 0.84, 0.3);
    },
    stall(w, d, a, b, goods) {
      const W = w - 0.6, D = d - 0.6, f = D / 2;
      put('toon', 'box', '#8a5a32', 0, 1.1, -f + 0.1, W, 2.2, 0.14);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('toon', 'box', '#6a4426', x * (W / 2 - 0.07), 1.15, z * (f - 0.07), 0.14, 2.3, 0.14);
      put('toon', 'box', '#9a6a3a', 0, 0.45, f - 0.35, W - 0.3, 0.9, 0.55);
      put('toon', 'box', '#b07a48', 0, 0.92, f - 0.35, W - 0.2, 0.08, 0.65);
      const n = 8;
      for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? b : a, -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / n), 2.3, 0.1, (W + 0.3) / n, 0.07, D + 0.5, 0.18, 0, 0);
      for (let i = 0; i < n; i++) put('toon', 'box', i % 2 ? b : a, -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / n), 2.05, f + 0.38, (W + 0.3) / n, 0.32, 0.05);
      put('toon', 'box', '#6a4426', 0, 2.75, f + 0.05, Math.min(1.8, W * 0.6), 0.42, 0.08);
      put('toon', 'box', '#a8784a', 0, 2.75, f + 0.1, Math.min(1.6, W * 0.55), 0.3, 0.04);
      goods.forEach((c, i) => put('toon', 'sph', c, -W * 0.32 + (i % 5) * W * 0.16, 1.05 + Math.floor(i / 5) * 0.02, f - 0.45 + Math.floor(i / 5) * 0.2, 0.11));
    },
    shop(r, w, d, name = '') {
      if (/potion/i.test(name)) TOWN_BUILD.stall(w, d, '#7a4aa8', '#f2ead8', ['#c06aff', '#5ab4ff', '#ff4a6a', '#6aff8a', '#ffd23a', '#c06aff', '#5ab4ff']);
      else if (/seed/i.test(name)) TOWN_BUILD.stall(w, d, '#3f8a3a', '#f2ead8', ['#8a6440', '#e8c860', '#6aa83f', '#8a6440', '#e8c860']);
      else TOWN_BUILD.stall(w, d, '#c8383a', '#f2ead8', ['#e0402e', '#f0952a', '#7ac23a', '#ffd84a', '#e0402e', '#f0952a', '#7ac23a']);
    },
    armoury(r, w, d) { // the smithy: stone cottage, red roof, anvil and forge glow out front
      TOWN_BUILD.cottage(w, d, '#b8432e', true);
      const f = (d - 0.7) / 2;
      put('toon', 'box', '#3a3638', 1.2, 0.35, f + 0.8, 0.5, 0.2, 0.25);
      put('toon', 'box', '#4a4648', 1.2, 0.18, f + 0.8, 0.25, 0.36, 0.2);
      put('toon', 'box', '#6a6260', -1.3, 0.45, f + 0.75, 0.7, 0.9, 0.6);
      put('glow', 'box', '#ff7a2a', -1.3, 0.55, f + 1.06, 0.4, 0.25, 0.02);
    },
    // The arena's public face, standing where Hero Hall used to: a curved two-storey
    // travertine arcade with two arched ways in, red for the sand and blue for the seats.
    colosseum(r, w, d) {
      const W = w - 0.4, f = d / 2 - 0.2, BAYS = 9, bw = W / BAYS;
      put('toon', 'box', '#b3a994', 0, 0.2, 0, W + 1.0, 0.4, d + 0.4); // the stylobate it sits on
      put('toon', 'box', '#c4bba6', 0, 3.7, f - 0.45, W + 0.6, 6.6, 0.5); // the wall the arches are cut into
      for (let t = 0; t < 2; t++) {
        const y0 = 0.4 + t * 3.1, h = 3.1;
        for (let i = 0; i <= BAYS; i++) {
          const x = -W / 2 + bw * i;
          put('toon', 'box', i % 2 ? '#d6cdb9' : '#cfc5af', x, y0 + h / 2, f, bw * 0.34, h, 1.0); // pier
        }
        for (let i = 0; i < BAYS; i++) {
          const x = -W / 2 + bw * (i + 0.5);
          if (t === 0 && (Math.abs(x) < bw * 0.6 || Math.abs(x - 2) < bw * 0.6)) continue; // leave the two ways in
          put('toon', 'box', '#5a5147', x, y0 + h * 0.33, f + 0.46, bw * 0.62, h * 0.66, 0.16);
          put('toon', 'sph', '#5a5147', x, y0 + h * 0.66, f + 0.46, bw * 0.31, bw * 0.34, 0.14);
        }
        put('toon', 'box', '#efe7d4', 0, y0 + h - 0.12, f, W + 0.9, 0.34, 1.3); // storey cornice
      }
      put('toon', 'box', '#dbd2bd', 0, 7.4, f, W + 0.9, 1.6, 1.0); // attic wall
      put('toon', 'box', '#efe7d4', 0, 8.3, f, W + 1.2, 0.3, 1.3);
      for (let i = 0; i <= 6; i++) { // velarium masts along the top
        const x = -W / 2 + (W / 6) * i;
        put('toon', 'cyl', '#8a6a3a', x, 9.1, f, 0.1, 1.4, 0.1);
        put('toon', 'box', '#c8383a', x, 9.9, f, 0.42, 0.42, 0.07);
      }
      // the two ways in, each flagged like the gate it leads to
      for (const [dx, band] of [[0, '#a8302c'], [2, '#3a5ad8']]) {
        put('toon', 'box', '#241f1a', dx, 1.25, f + 0.5, bw * 0.86, 2.1, 0.2);
        put('toon', 'sph', '#241f1a', dx, 2.3, f + 0.5, bw * 0.44, 1.1, 0.18);
        put('toon', 'box', band, dx, 3.3, f + 0.3, 1.5, 0.55, 0.08);
        put('toon', 'box', '#e0b450', dx, 3.3, f + 0.33, 0.34, 0.34, 0.06);
      }
      // the far side of the bowl rising behind the front
      for (const k of [-1, 1]) put('toon', 'box', '#cfc5af', k * (W / 2 - 0.6), 3.8, f - d * 0.8, 1.6, 7.0, 1.6);
    },
    hall(r, w, d) { // stone town hall with a blue roof and a clock tower
      const W = w - 0.6, D = d - 0.6, H = 3.6, f = D / 2 - 0.3;
      put('toon', 'box', '#8c8478', 0, 0.2, 0.3, W + 0.6, 0.4, D + 1.2);
      put('toon', 'box', '#b8b2a4', 0, 0.4 + H / 2, -0.3, W, H, D - 0.6);
      const run = (D - 0.6) / 2 + 0.4;
      for (const k of [-1, 1]) put('toon', 'box', '#3f5ea8', 0, 0.4 + H + (D - 0.6) / 2 - run / 2, -0.3 + k * run / 2, W + 0.5, 0.18, run * Math.SQRT2, k * Math.PI / 4, 0, 0);
      put('toon', 'box', '#b8b2a4', 0, 0.4 + H, -0.3, W, (D - 0.6) / Math.SQRT2, (D - 0.6) / Math.SQRT2, Math.PI / 4, 0, 0);
      put('toon', 'box', '#b8b2a4', 0, 0.4 + H + 1.6, f - 0.4, 1.6, 3.2, 1.4);
      put('flat', 'pyr', '#3f5ea8', 0, 0.4 + H + 3.85, f - 0.4, 1.25, 1.3, 1.15, 0, Math.PI / 4, 0);
      put('toon', 'cyl', '#f4f0e6', 0, 0.4 + H + 2.4, f + 0.31, 0.45, 0.04, 0.45, Math.PI / 2, 0, 0);
      put('toon', 'box', '#2a2420', 0, 0.4 + H + 2.52, f + 0.34, 0.04, 0.3, 0.02);
      put('toon', 'box', '#2a2420', 0.1, 0.4 + H + 2.4, f + 0.34, 0.22, 0.04, 0.02);
      put('toon', 'box', '#6a4426', 0, 1.35, f + 0.01, 1.3, 1.9, 0.1);
      put('toon', 'box', '#8a5230', 0, 1.3, f + 0.05, 1.1, 1.75, 0.06);
      for (let i = 0; i < 3; i++) put('toon', 'box', '#9a968c', 0, 0.12 + i * 0.1, f + 0.5 + i * 0.12 - 0.36, 2.2 - i * 0.3, 0.12, 0.5);
      for (const x of [-W / 3, -W / 6 * 0.9, W / 6 * 0.9, W / 3]) if (Math.abs(x) > 1) for (const y of [1.5, 3.1]) {
        put('toon', 'box', '#6a6460', x, y, f + 0.01, 0.7, 0.85, 0.07);
        put('toon', 'box', '#7aaee0', x, y, f + 0.04, 0.52, 0.66, 0.05);
      }
      for (const k of [-1, 1]) {
        put('toon', 'cyl', '#2a2420', k * 1.5, 1.6, f + 0.5, 0.04, 3.2, 0.04);
        put('toon', 'box', '#2f4ea0', k * 1.5 + k * 0.3, 2.6, f + 0.5, 0.5, 0.9, 0.04);
        put('toon', 'box', '#e0b048', k * 1.5 + k * 0.3, 2.6, f + 0.53, 0.14, 0.2, 0.02);
      }
    },
    fountain() {
      put('toon', 'cyl', '#9a968c', 0, 0.28, 0, 1.45, 0.56, 1.45);
      put('toon', 'cyl', '#b4b0a6', 0, 0.57, 0, 1.5, 0.06, 1.5);
      put('toon', 'cyl', '#5a9ae0', 0, 0.54, 0, 1.28, 0.04, 1.28);
      put('toon', 'cyl', '#9a968c', 0, 1.0, 0, 0.2, 1.1, 0.2);
      put('toon', 'cyl', '#b4b0a6', 0, 1.56, 0, 0.6, 0.14, 0.6);
      put('toon', 'cyl', '#6aaee8', 0, 1.64, 0, 0.5, 0.03, 0.5);
      put('toon', 'cone', '#dff2ff', 0, 1.95, 0, 0.12, 0.55, 0.12);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; put('toon', 'sph', '#cfe8ff', Math.cos(a) * 0.55, 1.3, Math.sin(a) * 0.55, 0.05); }
    },
    crystal_pad() { // the plaza well
      put('toon', 'cyl', '#9a968c', 0, 0.42, 0, 0.85, 0.84, 0.85);
      put('toon', 'cyl', '#2a4a6a', 0, 0.85, 0, 0.68, 0.02, 0.68);
      for (const k of [-1, 1]) put('toon', 'box', '#6a4426', k * 0.75, 1.1, 0, 0.14, 1.9, 0.14);
      for (const k of [-1, 1]) put('toon', 'box', '#8a3a2a', 0, 2.1, k * 0.32, 2.0, 0.1, 0.85, k * 0.6, 0, 0);
      put('toon', 'cyl', '#8a5a32', 0, 1.5, 0, 0.06, 1.5, 0.06, 0, 0, Math.PI / 2);
      put('toon', 'cyl', '#8a5a32', 0.2, 1.2, 0, 0.13, 0.22, 0.13);
    },
    lamp() { BUILD.streetlamp(); },
    bench() {
      put('toon', 'box', '#9a6a3a', 0, 0.42, 0, 1.0, 0.08, 0.38);
      put('toon', 'box', '#9a6a3a', 0, 0.72, -0.17, 1.0, 0.3, 0.06);
      for (const k of [-1, 1]) put('toon', 'box', '#2a2a30', k * 0.42, 0.22, 0, 0.06, 0.44, 0.34);
    },
    planter() {
      put('toon', 'box', '#7a4a28', 0, 0.2, 0, 0.9, 0.4, 0.6);
      put('toon', 'sph', '#4f9a3a', 0, 0.45, 0, 0.42, 0.22, 0.28);
      for (let i = 0; i < 6; i++) put('toon', 'sph', ['#ff8ab4', '#ffffff', '#ffe066'][i % 3], -0.3 + (i % 3) * 0.3, 0.6, (i < 3 ? -0.1 : 0.12), 0.07);
    },
    banner() {
      put('toon', 'cyl', '#2a2420', 0, 1.5, 0, 0.05, 3.0, 0.05);
      put('toon', 'box', '#2a2420', 0.3, 2.9, 0, 0.6, 0.05, 0.05);
      put('toon', 'box', '#2f4ea0', 0.4, 2.35, 0, 0.5, 1.0, 0.04);
      put('toon', 'box', '#e0b048', 0.4, 2.4, 0.03, 0.16, 0.24, 0.02);
    },
    barn: (...a) => BUILD.barn(...a),
  };
  const mixHex = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

  const PROPS = {
    glowshrooms(r) {
      [[0, 0, 1], [0.25, 0.15, 0.7], [-0.2, 0.2, 0.6]].forEach(([x, z, k]) => {
        put('toon', 'cyl', '#e8f0ff', x, 0.12 * k, z, 0.035 * k, 0.24 * k, 0.035 * k);
        put('glow', 'half', '#5affd8', x, 0.23 * k, z, 0.14 * k, 0.09 * k, 0.14 * k);
      });
    },
    bones() { put('toon', 'cyl', '#f2ead8', 0, 0.04, 0, 0.03, 0.5, 0.03, 0, 0.6, Math.PI / 2); put('toon', 'sph', '#f2ead8', 0.2, 0.06, 0.12, 0.07); put('toon', 'sph', '#f2ead8', -0.2, 0.06, -0.12, 0.07); },
    puddle() { put('gem', 'cyl', '#3a8ac8', 0, 0.01, 0, 0.7, 0.02, 0.5); },
    pickaxe() { put('toon', 'cyl', '#8a5a32', 0, 0.05, 0, 0.03, 0.8, 0.03, 0, 0.5, Math.PI / 2); put('toon', 'box', '#9aa3b0', 0.3, 0.06, 0.18, 0.08, 0.06, 0.5, 0, 0.5, 0); },
    beam() {
      for (const x of [-2.35, 2.35]) put('toon', 'box', '#7a4a2a', x, 1.3, 0, 0.25, 2.6, 0.25);
      put('toon', 'box', '#7a4a2a', 0, 2.55, 0, 5.0, 0.28, 0.28);
      put('glow', 'sph', '#ffb03a', 0, 2.3, 0.18, 0.08);
    },
  };

  /* ---------- build the world ---------- */
  // ground: a thick slab, with each painted chunk laid on top as its own textured plane
  const seaMat = DAY ? toon({ color: '#3f86d8', emissive: '#0a2850' }) : toon({ color: '#4a2ac0', emissive: '#1a0a50' });
  {
    const side = toon({ color: UNDER ? '#1a1424' : '#6a5038' });
    const g = new THREE.Mesh(new THREE.BoxGeometry(MAP_W, 2, MAP_H), side);
    g.position.set(MAP_W / 2, -1.001, MAP_H / 2);
    g.receiveShadow = true;
    scene.add(g);
    const px2tile = 1 / (S * T);
    for (const ch of groundChunks) {
      const tex = new THREE.CanvasTexture(ch.canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      let mat = toon({ map: tex });
      if (ch.glow) { const gt = new THREE.CanvasTexture(ch.glow); gt.colorSpace = THREE.SRGBColorSpace; mat = toon({ map: tex, emissive: '#ffffff', emissiveMap: gt }); }
      const w = ch.canvas.width * px2tile, h = ch.canvas.height * px2tile;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(ch.x * px2tile + w / 2, 0, ch.y * px2tile + h / 2);
      m.receiveShadow = true;
      scene.add(m);
    }
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(MAP_W / 2, -0.7, MAP_H / 2);
    if (!UNDER && !INDOOR) scene.add(sea);
  }

  const signs = [...(A.signs || [])]; // named buildings get a floating sign (the Sendlands list theirs; `near` = how close it shows)
  const circles = []; // round colliders [x, z, r] on top of the tile grid
  const boats = [];   // { g, x, y, z, ph, sail? } bob on the water; sailing ones cruise back and forth
  // Trees are Sendy's props (crystal trees, neon palms and puff bushes from Sendy's Universe), instanced: each part
  // of each kind is one geometry drawn hundreds of times.
  // [prop, scale, how fine it is (m): near you on a phone's or a headset's own chip, and far off]
  const SENDY_TREES = { tree_pine: ['crystalTree', 1.0, 0, 0.24], tree_oak: ['neonPalm', 0.8, 0.16, 0.36], tree_round: ['bush', 3.2, 0, 0.9] };
  const TREE_KIT = {};
  /** A tree's part in fewer triangles, its own colours kept: corners closer than `cell` are one. */
  const thin = (geo, cell) => {
    if (!cell) return geo;
    const c = cluster(geo, cell), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
    if (c.col) g.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
    return g.setIndex(c.index);
  };
  await Promise.all(Object.entries(SENDY_TREES).map(async ([k, [prop, s, near, far]]) => {
    const parts = await propParts(prop);
    if (parts) TREE_KIT[k] = { parts: parts.map(({ geo, mat }) => ({ geo: thin(geo, lightChip() ? near / s : 0), lite: thin(geo, far / s), mat })), s, spots: [] };
  }));
  // The town's named buildings are Sendy's own (the Kingdom's Armoury, Hero Hall, Blacksmith… from Sendy's Universe)
  const LANDMARKS = { 'The Armory': 'equip', 'Hero Hall': 'hero', 'The Blacksmith': 'craft', 'General Store': 'shop', 'Seed Shop': 'harvest',
    'Fruit Stall': 'kiosk', 'Glowcap Tavern': 'lodge', 'Harvest Inn': 'lodge' };
  const BUILT = {};
  await Promise.all(placed.filter((p) => TOWN && LANDMARKS[p.name]).map(async (p) => { BUILT[p.name] = await landmark(LANDMARKS[p.name], p.w, p.h); }));
  placed.forEach(({ key, tx, ty, w, h, name, ry }) => {
    const r = hash(tx, ty, 71);
    if (BUILT[name]) {
      const m = BUILT[name];
      m.position.set(tx + w / 2, 0, ty + h / 2);
      m.rotation.y = ry || 0;
      scene.add(m);
      smallCastNoShadow(m);
      pieces.push({ id: `realm:landmark:${name}`, root: m, at: [tx + w / 2, ty + h / 2], r: Math.max(w, h), near: 45 });
      signs.push({ x: tx + w / 2, z: ty + h / 2, y: m.userData.height + 0.6, name });
      return;
    }
    if (TREE_KIT[key]) {
      TREE_KIT[key].spots.push([tx + w / 2, ty + h / 2, r * Math.PI * 2, TREE_KIT[key].s * (0.85 + hash(tx, ty, 72) * 0.35)]);
      return;
    }
    if (A.sailing && /ship|sloop|rowboat/.test(key)) {
      boats.push({ g: buildGroup(() => BUILD[key](r, w, h)), x: tx + w / 2, y: 0, z: ty + h / 2, ph: r * 6 });
      return;
    }
    if (name) signs.push({ x: tx + w / 2, z: ty + h / 2, y: key === 'hall' ? 8.2 : 4.9, name });
    if (key === 'fountain') circles.push([tx + w / 2, ty + h / 2, 1.5]);
    if (key === 'fence') {
      const z = ty + 0.65;
      at(0, 0);
      for (let x = tx; x <= tx + w; x++) put('toon', 'box', '#e0a060', x, 0.4, z, 0.14, 0.8, 0.14);
      for (const y of [0.32, 0.62]) put('toon', 'box', WOOD, tx + w / 2, y, z, w, 0.09, 0.06);
      return;
    }
    const tree = key.startsWith('tree');
    at(tx + w / 2, ty + h / 2, tree || key === 'boulder' || key === 'crystal' ? r * Math.PI * 2 : ry || 0, tree ? 0.85 + hash(tx, ty, 72) * 0.35 : 1);
    ((TOWN && TOWN_BUILD[key]) || BUILD[key] || BUILD.crate)(r, w, h, name || '');
  });

  // The trees per 40-tile chunk, one instanced mesh per part of a kind: a chunk off screen (or outside the shadow camera)
  // is culled, and one far off is its stand-in, every tree of it in one light mesh.
  const groves = new Map();
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const { parts, spots } of Object.values(TREE_KIT)) {
      const chunks = new Map();
      for (const sp of spots) { const k = `${Math.floor(sp[0] / CHUNK)},${Math.floor(sp[1] / CHUNK)}`; (chunks.get(k) || chunks.set(k, []).get(k)).push(sp); }
      for (const [key, list] of chunks) {
        const grove = groves.get(key) ?? groves.set(key, { root: new THREE.Group(), far: new THREE.Group() }).get(key);
        for (const { geo, lite, mat } of parts) {
          const im = new THREE.InstancedMesh(geo, mat, list.length), far = new THREE.InstancedMesh(lite, mat, 0);
          list.forEach(([x, z, ry, s], i) => im.setMatrixAt(i, m.compose(p.set(x, 0, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(s, s, s))));
          im.computeBoundingSphere();
          im.castShadow = im.receiveShadow = true;
          grove.root.add(im);
          far.instanceMatrix = im.instanceMatrix, far.count = list.length;
          grove.far.add(far);
        }
      }
    }
    for (const [key, { root }] of groves) (root.name = `realm-trees-${key}`), scene.add(root);
  }

  // piers and the quay: plank boards (alternating tones) on posts over the water
  PLANKS.forEach(([x1, y1, x2, y2, kind]) => {
    at(0, 0);
    for (let y = y1; y <= y2; y++) {
      const face = kind === 'quay' && y === y2;
      put('toon', 'box', face ? '#8a7ab8' : y % 2 ? '#c8925e' : '#b98452', (x1 + x2 + 1) / 2, face ? -0.3 : 0.02, y + 0.5, x2 - x1 + 1, face ? 0.7 : 0.1, 0.94);
    }
    if (kind === 'dock') for (let y = y1 + 1; y <= y2 + 1; y += 2) for (const x of [x1 + 0.1, x2 + 0.9]) put('toon', 'cyl', WOOD_DK, x, -0.3, y, 0.1, 0.8, 0.1);
  });

  // mine: rock walls along every floor edge, mine-cart rails, decor, wall torches and coloured lights

  const flicker = [];
  const ceilings = [];
  if (CAVE) {
    const cell = (x, y) => (CAVE[y] || '')[x] || '#';
    at(0, 0);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (cell(x, y) !== '#') continue;
      let edge = false;
      for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) if (cell(x + dx, y + dy) !== '#') { edge = true; break; }
      if (!edge) continue;
      const h = 2.3 + hash(x, y, 601) * 1.5;
      put('flat', 'box', hash(x, y, 602) > 0.5 ? '#3a3050' : '#463a5e', x + 0.5, h / 2, y + 0.5, 1.04, h, 1.04);
      if (hash(x, y, 603) > 0.5) put('flat', 'dod', '#54486e', x + 0.5 + (hash(x, y, 604) - 0.5) * 0.4, h, y + 0.5, 0.45 + hash(x, y, 605) * 0.3, 0.32, 0.45);
      if (hash(x, y, 606) > 0.7) put('flat', 'dod', '#2e2642', x + 0.5, 0.15, y + 0.5 + (hash(x, y, 607) - 0.5) * 0.8, 0.45, 0.3, 0.45);
    }
    (A.tracks || []).forEach(([x1, y1, x2, y2]) => {
      const horiz = y1 === y2;
      for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) for (const o of [0.25, 0.75])
        put('toon', 'box', '#6a4428', horiz ? x + o : x + 0.5, 0.03, horiz ? y + 0.5 : y + o, horiz ? 0.12 : 0.85, 0.05, horiz ? 0.85 : 0.12);
      for (const d of [-0.25, 0.25]) put('toon', 'box', '#a8b0bc', horiz ? (x1 + x2 + 1) / 2 : x1 + 0.5 + d, 0.08, horiz ? y1 + 0.5 + d : (y1 + y2 + 1) / 2, horiz ? x2 - x1 + 1 : 0.05, 0.05, horiz ? 0.05 : y2 - y1 + 1);
    });
    (A.props || []).forEach(([key, tx, ty]) => { at(tx + 0.5, ty + 0.5, key === 'beam' ? 0 : hash(tx, ty, 610) * 6); PROPS[key](); });
    (A.torches || []).forEach(([tx, ty]) => {
      at(tx + 0.5, ty + 0.5);
      put('toon', 'cyl', '#5a3a22', 0, 1.5, 0.5, 0.045, 0.45, 0.045, 0.45, 0, 0);
      put('glow', 'cone', '#ffb03a', 0, 1.8, 0.6, 0.1, 0.24, 0.1);
      put('glow', 'sph', '#fff0a0', 0, 1.74, 0.59, 0.055);
      const l = new THREE.PointLight('#ff9a3a', 9, 8, 1.5);
      l.position.set(tx + 0.5, 1.9, ty + 1.4);
      scene.add(l);
      flicker.push(l);
    });
    (A.lights || []).forEach(([tx, ty, r]) => {
      const l = new THREE.PointLight(r >= 60 ? '#c8d8ff' : r >= 44 ? '#7ab8ff' : '#5affc8', r >= 60 ? 5 : 6, (r / 16) * 1.7, 1.5);
      l.position.set(tx + 0.5, 1.2, ty + 0.5);
      scene.add(l);
    });
    const TIMBER = '#7a4a28', RAIL = '#a06e46';

    const ladder = (h, y0, rungs) => { // two rails and rungs, centred on the origin, facing +z
      for (const sx of [-0.28, 0.28]) put('toon', 'box', RAIL, sx, y0 + h / 2, 0, 0.08, h, 0.08);
      for (let i = 0; i < rungs; i++) put('toon', 'box', RAIL, 0, y0 + 0.25 + (i * (h - 0.4)) / Math.max(1, rungs - 1), 0, 0.56, 0.06, 0.07);
    };
    LADDERS.forEach((l) => {
      const cx = l.x + 0.5, cz = l.y + 0.5;
      if (l.dir === 'down') {
        // a dark square shaft in the floor, a timber collar round it, and the top of the ladder showing
        at(cx, cz);
        put('flat', 'box', '#000000', 0, 0.015, 0, 1.3, 0.02, 1.3);
        for (const [x, z, w, d] of [[0, -0.72, 1.6, 0.16], [0, 0.72, 1.6, 0.16], [-0.72, 0, 0.16, 1.28], [0.72, 0, 0.16, 1.28]])
          put('toon', 'box', TIMBER, x, 0.09, z, w, 0.18, d);
        for (const [x, z] of [[-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]]) put('toon', 'box', '#5a3a22', x, 0.16, z, 0.22, 0.32, 0.22);
        at(cx, cz - 0.25);
        ladder(0.9, -0.3, 3);
      } else {
        // a ladder all the way up into a framed square opening, with daylight-ish glow from the floor above
        const H = 4.6;
        at(cx, cz);
        ladder(H + 0.6, 0, 11);
        const group = buildGroup(() => {
          at(cx, cz);
          for (const [x, z, w, d] of [[0, -1.05, 2.5, 0.6], [0, 1.05, 2.5, 0.6], [-1.05, 0, 0.6, 1.5], [1.05, 0, 0.6, 1.5]])
            put('flat', 'box', '#3a3050', x, H + 0.25, z, w, 0.5, d); // the rock round the hole
          for (const [x, z, w, d] of [[0, -0.7, 1.6, 0.14], [0, 0.7, 1.6, 0.14], [-0.7, 0, 0.14, 1.26], [0.7, 0, 0.14, 1.26]])
            put('toon', 'box', TIMBER, x, H - 0.05, z, w, 0.2, d); // timber frame under the lip
          for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) put('toon', 'box', '#5a3a22', x, H / 2, z, 0.14, H, 0.14);
          for (const [x, z, w, d] of [[0, -0.66, 1.3, 0.06], [0, 0.66, 1.3, 0.06], [-0.66, 0, 0.06, 1.3], [0.66, 0, 0.06, 1.3]])
            put('flat', 'box', '#2e2642', x, H + 1.0, z, w, 1.5, d); // the shaft walls above
          put('glow', 'box', '#fff2c8', 0, H + 1.7, 0, 1.3, 0.04, 1.3); // the lit floor above
        });
        scene.add(group); // its own group: kept out of the camera's line-of-sight test, so it never pulls the camera in
        group.userData.at = [cx, cz];
        ceilings.push(group); // and hidden while the camera is up above the ceiling, looking down through it
        const sun = new THREE.SpotLight('#ffe6b0', 18, 9, 0.5, 0.6, 1.2);
        sun.position.set(cx, 6.2, cz);
        sun.target.position.set(cx, 0, cz);
        scene.add(sun, sun.target);
      }
    });
  }

  // room shell in the house style (js/meta/land/house-shell.js): plaster over a wainscot with windows, a frieze of gilt
  // rings and lime stars under a white cornice, crystal lights; the front wall is low with a door gap
  if (INDOOR) {
    const Wd = MAP_W, H = 3.4, F = finishOf('lodge'), wall = shade(F.wall, 1), beam = shade(F.trim, 0.98), [g0, g1] = A.exits[0].range;
    at(0, 0);
    put('toon', 'box', wall, Wd / 2, H / 2, 0.25, Wd, H, 0.5);
    for (const x of [0.25, Wd - 0.25]) put('toon', 'box', wall, x, H / 2, MAP_H / 2, 0.5, H, MAP_H);
    const trim = { H, finish: 'lodge', high: 1.05, band: 2.9, tall: 0.3, every: 1.6 };
    dressWall(put, { x: Wd / 2, z: 0.5, len: Wd - 1, ...trim });
    for (const s of [-1, 1]) dressWall(put, { x: s < 0 ? 0.5 : Wd - 0.5, z: MAP_H / 2, ry: (-s * Math.PI) / 2, len: MAP_H, ...trim });
    const win = (x, z, side) => {
      const o = side ? [x, z] : [x, z];
      put('toon', 'box', beam, o[0], 2.0, o[1], side ? 0.1 : 1.35, 1.25, side ? 1.35 : 0.1);
      put('glow', 'box', '#d6eeff', o[0] + (side ? side * 0.04 : 0), 2.0, o[1] + (side ? 0 : 0.05), side ? 0.04 : 1.1, 1.0, side ? 1.1 : 0.04);
      put('toon', 'box', beam, o[0] + (side ? side * 0.07 : 0), 2.0, o[1] + (side ? 0 : 0.08), side ? 0.03 : 0.06, 1.0, side ? 0.06 : 0.03);
      put('toon', 'box', beam, o[0] + (side ? side * 0.07 : 0), 2.0, o[1] + (side ? 0 : 0.08), side ? 0.03 : 1.1, 0.06, side ? 1.1 : 0.03);
    };
    win(3.2, 0.52, 0); win(8.6, 0.52, 0); win(0.52, 4.6, 1); win(Wd - 0.52, 4.6, -1);
    for (const [a, b] of [[0, g0], [g1 + 1, Wd]]) {
      put('toon', 'box', shade(F.wains, 1), (a + b) / 2, 0.5, MAP_H - 0.25, b - a, 1.0, 0.5);
      put('toon', 'box', beam, (a + b) / 2, 1.04, MAP_H - 0.25, b - a, 0.08, 0.58);
    }
    for (const x of [g0, g1 + 1]) {
      put('toon', 'box', beam, x, 1.3, MAP_H - 0.25, 0.24, 2.6, 0.55);
      put('glow', 'oct', CRYSTAL, x, 2.84, MAP_H - 0.25, 0.1, 0.18, 0.1);
    }
    put('toon', 'cyl', GILT, 6.5, 0.012, 5.6, 2.6, 0.02, 1.8);
    put('toon', 'cyl', RUG, 6.5, 0.02, 5.6, 2.4, 0.03, 1.6);
    put('toon', 'star', LIME, 6.5, 0.04, 5.6, 0.7, 0.7, 1, -Math.PI / 2);
    const fire = new THREE.PointLight('#ff9a4a', 6, 9, 1.5);
    fire.position.set(12, 1.0, 2.2);
    fire.userData.base = 6;
    scene.add(fire);
    flicker.push(fire);
    const lamp = new THREE.PointLight('#ffd8a0', 5, 14, 1.4);
    lamp.position.set(6.5, 3.0, 5);
    scene.add(lamp);
    at(6.5, 5);
    pendant(put, 0, 0, 3.5, 0.45);
    put('toon', 'ring', GILT, 0, 3.0, 0, 0.34, 0.34, 0.34, Math.PI / 2);
    HATCHES.forEach((h) => { // a trapdoor in the floor: a dark shaft in a timber collar, the top of a ladder, and the lid propped open against the wall
      at(h.x + 0.5, h.y + 0.5);
      put('flat', 'box', '#000000', 0, 0.015, 0, 1.3, 0.02, 1.3);
      for (const [x, z, w, d] of [[0, -0.72, 1.6, 0.16], [0, 0.72, 1.6, 0.16], [-0.72, 0, 0.16, 1.28], [0.72, 0, 0.16, 1.28]]) put('toon', 'box', '#7a4a28', x, 0.07, z, w, 0.14, d);
      for (const sx of [-0.28, 0.28]) put('toon', 'box', '#a06e46', sx, 0.15, -0.25, 0.08, 0.9, 0.08);
      for (let i = 0; i < 3; i++) put('toon', 'box', '#a06e46', 0, -0.05 + i * 0.28, -0.25, 0.56, 0.06, 0.07);
      put('toon', 'box', '#8a5a30', 0, 0.74, -0.44, 1.4, 0.07, 1.3, -1.2);
    });
  }

  // arena: stone pit wall, three tiers of stands with a crowd, a gatehouse on the south side,
  // broken columns for cover, braziers, red and blue banners and glowing spawn pads
  if (PIT) {
    const R = ARENA_R, gap = (a, half) => Math.abs(wrapAngle(a - Math.PI / 2)) < half; // the gate faces south (+z)
    const ring = (n, rad, fn, half = 0) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; if (!half || !gap(a, half)) fn(a, ARENA_X + Math.cos(a) * rad, ARENA_Z + Math.sin(a) * rad, i); } };
    const along = (a) => -a - Math.PI / 2; // turns a box so its x axis runs along the ring
    at(0, 0);
    // The podium: a smooth travertine barrier around the sand with a painted band and a
    // cornice, the way the real thing separates the arena floor from the first row.
    ring(72, R + 0.4, (a, x, z) => {
      put('toon', 'box', '#d6cdb9', x, 1.15, z, 1.3, 2.3, 0.8, 0, along(a));
      put('toon', 'box', '#a8302c', x, 1.75, z, 1.32, 0.5, 0.86, 0, along(a));  // the painted podium band
      put('toon', 'box', '#efe7d4', x, 2.42, z, 1.34, 0.22, 1.02, 0, along(a)); // cornice
    }, 0.16);

    /* The outer facade: three storeys of arcades, each stepped back a little, with an attic
       wall and the velarium masts on top. The arches are a dark recess with a round head, so
       the rhythm of openings reads as a colosseum rather than a castle wall. */
    const BAYS = 30, RO = R + 6.3, SH = 3.5;
    const wedge = (a, half) => Math.abs(wrapAngle(a - Math.PI / 2)) < half || Math.abs(wrapAngle(a + Math.PI / 2)) < half;
    const bayW = (Math.PI * 2 * RO) / BAYS;
    for (let t = 0; t < 3; t++) {
      const rad = RO - t * 0.35, y0 = t * SH, h = SH, open = h * (t === 2 ? 0.52 : 0.62);
      for (let i = 0; i < BAYS; i++) {
        const a = (i / BAYS) * Math.PI * 2;
        if (wedge(a, 0.26)) continue;
        const x = ARENA_X + Math.cos(a) * rad, z = ARENA_Z + Math.sin(a) * rad, ry = along(a);
        put('toon', 'box', i % 2 ? '#d6cdb9' : '#cfc5af', x, y0 + h / 2, z, bayW * 0.34, h, 1.1, 0, ry); // pier
        const ix = ARENA_X + Math.cos(a + Math.PI / BAYS) * (rad - 0.3), iz = ARENA_Z + Math.sin(a + Math.PI / BAYS) * (rad - 0.3);
        const ia = a + Math.PI / BAYS;
        put('toon', 'box', '#6b6051', ix, y0 + open * 0.42, iz, bayW * 0.52, open * 0.84, 0.5, 0, along(ia)); // the opening
        put('toon', 'sph', '#6b6051', ix, y0 + open * 0.84, iz, bayW * 0.26, bayW * 0.26, 0.25, 0, along(ia)); // its round head
        if (t < 2) put('toon', 'sph', '#e8dfc9', ix, y0 + h * 0.86, iz, 0.26, 0.26, 0.18, 0, along(ia)); // a shield between the storeys
      }
      // the cornice that caps each storey
      ring(BAYS * 2, rad + 0.12, (a, x, z) => {
        if (wedge(a, 0.24)) return;
        put('toon', 'box', '#efe7d4', x, y0 + h - 0.1, z, bayW * 0.56, 0.3, 1.4, 0, along(a));
      });
    }
    // attic wall and the velarium masts that carried the awning
    ring(BAYS * 2, RO - 1.05, (a, x, z) => {
      if (wedge(a, 0.24)) return;
      put('toon', 'box', '#dbd2bd', x, SH * 3 + 0.9, z, bayW * 0.56, 1.8, 1.0, 0, along(a));
    });
    ring(16, RO - 1.0, (a, x, z) => {
      if (wedge(a, 0.3)) return;
      put('toon', 'cyl', '#8a6a3a', x, SH * 3 + 3.1, z, 0.12, 2.6, 0.12);
      put('toon', 'box', '#c8383a', x, SH * 3 + 4.3, z, 0.5, 0.5, 0.08, 0, along(a));
    });
    // Three tiers of stone seating. The seats stay empty: the crowd is other players.
    for (let t = 0; t < 3; t++) {
      const rad = R + 1.6 + t * 1.6, top = 2.6 + t * 1.2;
      ring(72, rad, (a, x, z, i) => {
        put('toon', 'box', t % 2 ? '#c9c0ad' : '#d6cdb9', x, top / 2, z, rad * 0.092, top, 1.6, 0, along(a));
        put('toon', 'box', '#b3a994', x, top + 0.04, z, rad * 0.092, 0.08, 1.62, 0, along(a)); // the lip of the row
      }, 0.24);
    }
    // gatehouse: two towers, a lintel and a raised portcullis over the passage south
    // The two entrances: a Roman triumphal gate, not a castle turret. Piers, an arched
    // head, an entablature and a painted panel over it; the fighters' one keeps its grille.
    const gate = (gx, gz, flip, band, bars) => {
      const f = flip ? -1 : 1;
      for (const sx of [-1, 1]) {
        put('toon', 'box', '#d6cdb9', gx + sx * 2.9, 3.4, gz, 1.7, 6.8, 1.8);
        put('toon', 'box', '#efe7d4', gx + sx * 2.9, 6.95, gz, 2.0, 0.34, 2.1);
        put('toon', 'cyl', '#cfc5af', gx + sx * 2.9, 7.35, gz, 0.9, 0.5, 0.9); // a drum, like a column cap
      }
      put('toon', 'sph', '#6b6051', gx, 4.0, gz - f * 0.12, 2.05, 2.05, 0.3); // the arch head
      put('toon', 'box', '#d6cdb9', gx, 5.9, gz, 7.6, 1.5, 1.5);
      put('toon', 'box', '#efe7d4', gx, 6.8, gz, 8.0, 0.36, 1.8);
      put('toon', 'box', band, gx, 5.9, gz - f * 0.78, 3.0, 0.8, 0.06);
      put('toon', 'box', '#e0b450', gx, 5.9, gz - f * 0.81, 0.55, 0.55, 0.06);
      if (bars) {
        for (let i = 0; i < 7; i++) put('toon', 'box', '#3a3640', gx - 1.8 + i * 0.6, 4.35, gz - f * 0.1, 0.12, 1.5, 0.2);
        put('toon', 'box', '#3a3640', gx, 3.6, gz - f * 0.1, 4.2, 0.12, 0.2);
      }
    };
    gate(ARENA_X, ARENA_Z + R + 0.6, false, '#a8302c', true);
    // broken columns
    ARENA_COLS.forEach(([x, z], i) => {
      const h = 1.6 + hash(i, 0, 133) * 1.4;
      put('toon', 'cyl', '#a8a296', x, 0.18, z, 0.9, 0.36, 0.9);
      put('toon', 'cyl', '#c8c2b6', x, 0.36 + h / 2, z, 0.6, h, 0.6);
      put('toon', 'cyl', '#b0aa9e', x, 0.36 + h + 0.12, z, 0.68, 0.24, 0.68, 0.12, 0, 0.1);
      put('toon', 'box', '#a8a296', x + 1.0, 0.22, z - 0.3, 0.7, 0.44, 0.5, 0.3, i, 0.2); // a fallen chunk
      circles.push([x, z, 0.75]);
    });
    // braziers (a few carry real light) and banners hung on the inner wall face
    let lit = 0;
    ring(8, R - 0.6, (a, x, z, i) => {
      put('toon', 'cyl', '#3a3640', x, 0.7, z, 0.12, 1.4, 0.12);
      put('toon', 'cone', '#3a3640', x, 1.52, z, 0.42, 0.34, 0.42, Math.PI);
      put('glow', 'cone', '#ff8a2a', x, 1.95, z, 0.3, 0.6, 0.3);
      put('glow', 'cone', '#ffe08a', x, 1.85, z, 0.16, 0.36, 0.16);
      circles.push([x, z, 0.35]);
      if (i % 2 === 0 && lit++ < 4) {
        const l = new THREE.PointLight('#ffa050', 6, 9, 1.5);
        l.position.set(x, 2.3, z);
        l.userData.base = 6;
        scene.add(l);
        flicker.push(l);
      }
    }, 0.3);
    ring(8, R - 0.06, (a, x, z) => {
      const team = Math.cos(a) > 0 ? '#c8383a' : '#3a5ad8';
      put('toon', 'box', team, x, 1.55, z, 1.0, 1.6, 0.06, 0, along(a));
      put('toon', 'box', '#e0b450', x - Math.cos(a) * 0.04, 1.7, z - Math.sin(a) * 0.04, 0.4, 0.4, 0.06, 0, along(a));
    }, 0.5);
    // the spectators' entrance on the north side, and the ramp up to the back row
    const sz = ARENA_Z - (R + 5.6) - 0.6;
    gate(ARENA_X, sz, true, '#3a5ad8', false);
    for (let i = 0; i <= 12; i++) { // the ramp deck, drawn as steps
      const t = i / 12, rr = ARENA_R + 5.6 + 2.4 * t;
      put('toon', 'box', i % 2 ? '#b4aea2' : '#a8a296', ARENA_X, 5.0 * (1 - t) / 2, ARENA_Z - rr, 5.0, Math.max(0.08, 5.0 * (1 - t)), 0.3);
    }

    /* A lit lane of chevrons pointing at the way out. The fighters' lane is painted on the
       sand; the crowd's climbs the tiers and the ramp, so each chevron sits at the height of
       the step it is on — sampled at the tile centre, the same basis the floor uses. */
    {
      const dir = STANDS ? -1 : 1; // the crowd leaves north, the fighters south
      const chev = (x, y, z, flip) => {
        for (const sx of [-1, 1]) put('glow', 'box', '#ffd23a', x + sx * 0.75, y, z, 1.5, 0.04, 0.34, 0, sx * flip * 0.62);
      };
      if (STANDS) {
        for (let i = 0; i < 9; i++) {
          const rad = R + 1.2 + i * 0.9, z = ARENA_Z - rad;
          const y = standY(Math.floor(ARENA_X) + 0.5, Math.floor(z) + 0.5);
          chev(ARENA_X, y + 0.07, z, -1);
        }
      } else {
        for (let i = 0; i < 7; i++) chev(ARENA_X, 0.05, ARENA_Z + R - 5.5 + i * 1.7, 1);
      }
      put('glow', 'box', '#ffd23a', ARENA_X, 5.6, ARENA_Z + dir * (R + 0.4), 3.2, 0.5, 0.08); // a lit bar over the arch
    }

    // spawn pads
    ARENA_PADS.forEach(([x, z]) => {
      put('glow', 'tor', '#5affc8', x, 0.06, z, 0.9, 0.9, 0.35, Math.PI / 2);
      put('toon', 'cyl', '#c8e8d8', x, 0.02, z, 0.75, 0.03, 0.75);
    });
  }

  /* ---------- the colosseum ----------
     Three storeys of arcade on a stepped base, an attic wall above them and the masts that
     carried the awning, all the way round. Each bay is a pair of piers with an engaged column,
     a dark recess and a round head, which is what reads as an arch at this scale — real
     voussoirs cost 7x the geometry and look the same from the ground. The two gates are one
     bay each, taller, flagged red for the sand and blue for the seats. */
  if (COLO) {
    const CX = COLO.x, CZ = COLO.z, RO = COLO.r;
    const BAYS = 16, SH = 2.3, bw = (Math.PI * 2 * RO) / BAYS;
    const STONE = ['#cfc3a6', '#c2b699', '#b5a98c'], TRIM = '#e4dbc6', DARK = '#5a5147';
    const along = (a) => -a - Math.PI / 2;
    // west (back down the street) is angle PI, bay 8 of 16: the red gate; the blue is bay 6
    const GATES = [8, 6];
    const bayAngle = (i) => (i / BAYS) * Math.PI * 2;
    at(0, 0);

    // the stepped base it stands on
    for (let k = 0; k < 2; k++) {
      const rad = RO + 0.9 - k * 0.45;
      for (let i = 0; i < BAYS * 2; i++) {
        const a = (i / (BAYS * 2)) * Math.PI * 2;
        put('toon', 'box', k ? '#c6bdac' : '#b9b0a0', CX + Math.cos(a) * rad, 0.12 + k * 0.16, CZ + Math.sin(a) * rad,
          bw * 0.54, 0.2 + k * 0.24, 1.0, 0, along(a));
      }
    }

    for (let i = 0; i < BAYS; i++) {
      const a = bayAngle(i), ry = along(a);
      const x = CX + Math.cos(a) * RO, z = CZ + Math.sin(a) * RO;
      const gate = GATES.includes(i);
      for (let t = 0; t < 3; t++) {
        const y0 = 0.4 + t * SH, face = STONE[t % 3];
        if (gate && t < 2) continue; // the gate takes the bottom two storeys as one opening
        // the piers either side, with an engaged column and its cap on the outer face
        for (const sy of [-1, 1]) {
          const px = CX + Math.cos(a + sy * (bw * 0.33) / RO) * RO, pz = CZ + Math.sin(a + sy * (bw * 0.33) / RO) * RO; // from the centre, not from x
          put('toon', 'box', face, px, y0 + SH / 2, pz, bw * 0.3, SH, 1.0, 0, ry);
          put('toon', 'cyl', STONE[0], px + Math.cos(a) * 0.48, y0 + SH * 0.45, pz + Math.sin(a) * 0.48, bw * 0.1, SH * 0.82, bw * 0.1);
          put('toon', 'cyl', TRIM, px + Math.cos(a) * 0.48, y0 + SH * 0.89, pz + Math.sin(a) * 0.48, bw * 0.13, SH * 0.07, bw * 0.13);
        }
        // the opening: a dark recess with a round head
        put('toon', 'box', DARK, x + Math.cos(a) * 0.3, y0 + SH * 0.33, z + Math.sin(a) * 0.3, bw * 0.5, SH * 0.66, 0.5, 0, ry);
        put('toon', 'sph', DARK, x + Math.cos(a) * 0.3, y0 + SH * 0.66, z + Math.sin(a) * 0.3, bw * 0.25, bw * 0.28, 0.25, 0, ry);
        put('toon', 'box', TRIM, x + Math.cos(a) * 0.1, y0 + SH - 0.1, z + Math.sin(a) * 0.1, bw * 1.02, 0.22, 1.25, 0, ry);
      }
      if (gate) { // one tall arch, flagged for where it leads
        const band = i === GATES[0] ? '#a8302c' : '#3a5ad8';
        for (const sy of [-1, 1]) {
          const px = CX + Math.cos(a + sy * (bw * 0.36) / RO) * RO, pz = CZ + Math.sin(a + sy * (bw * 0.36) / RO) * RO;
          put('toon', 'box', STONE[0], px, 0.4 + SH, pz, bw * 0.36, SH * 2, 1.15, 0, ry);
        }
        put('toon', 'box', DARK, x + Math.cos(a) * 0.4, 0.4 + SH * 0.62, z + Math.sin(a) * 0.4, bw * 0.56, SH * 1.24, 0.5, 0, ry);
        put('toon', 'sph', DARK, x + Math.cos(a) * 0.4, 0.4 + SH * 1.24, z + Math.sin(a) * 0.4, bw * 0.28, bw * 0.34, 0.25, 0, ry);
        put('toon', 'box', TRIM, x + Math.cos(a) * 0.1, 0.4 + SH * 2 - 0.12, z + Math.sin(a) * 0.1, bw * 1.04, 0.28, 1.35, 0, ry);
        put('toon', 'box', band, x + Math.cos(a) * 0.66, 0.4 + SH * 1.62, z + Math.sin(a) * 0.66, bw * 0.5, 0.9, 0.08, 0, ry);
        put('toon', 'box', '#e0b450', x + Math.cos(a) * 0.7, 0.4 + SH * 1.62, z + Math.sin(a) * 0.7, 0.3, 0.3, 0.06, 0, ry);
      }
    }

    // attic wall, its cornice, and the velarium masts
    const top = 0.4 + 3 * SH;
    for (let i = 0; i < BAYS; i++) {
      const a = bayAngle(i), ry = along(a), x = CX + Math.cos(a) * RO, z = CZ + Math.sin(a) * RO;
      put('toon', 'box', STONE[1], x, top + SH * 0.38, z, bw * 1.02, SH * 0.76, 0.9, 0, ry);
      put('toon', 'box', STONE[0], x + Math.cos(a) * 0.14, top + SH * 0.38, z + Math.sin(a) * 0.14, bw * 0.18, SH * 0.76, 0.75, 0, ry);
      if (i % 2 === 0) put('toon', 'box', DARK, x + Math.cos(a) * 0.43, top + SH * 0.45, z + Math.sin(a) * 0.43, bw * 0.28, SH * 0.24, 0.2, 0, ry);
      put('toon', 'box', TRIM, x + Math.cos(a) * 0.08, top + SH * 0.8, z + Math.sin(a) * 0.08, bw * 1.04, 0.3, 1.2, 0, ry);
      if (i % 2 === 0) {
        put('toon', 'cyl', '#8a6a3a', x - Math.cos(a) * 0.2, top + SH * 0.8 + 0.9, z - Math.sin(a) * 0.2, 0.08, 1.7, 0.08);
        put('toon', 'box', '#c8383a', x - Math.cos(a) * 0.2, top + SH * 0.8 + 1.75, z - Math.sin(a) * 0.2, 0.36, 0.36, 0.06, 0, ry);
      }
    }
    // the inner face, so looking in over the gate shows seating and not an empty shell
    for (let i = 0; i < BAYS * 2; i++) {
      const a = (i / (BAYS * 2)) * Math.PI * 2, rad = RO - 1.5;
      put('toon', 'box', STONE[2], CX + Math.cos(a) * rad, 2.2, CZ + Math.sin(a) * rad, bw * 0.54, 4.4, 1.0, 0, along(a));
      put('toon', 'box', STONE[1], CX + Math.cos(a) * (rad - 1.0), 1.5, CZ + Math.sin(a) * (rad - 1.0), bw * 0.54, 3.0, 1.0, 0, along(a));
      put('toon', 'box', '#d8b878', CX + Math.cos(a) * (rad - 2.0), 0.05, CZ + Math.sin(a) * (rad - 2.0), bw * 0.6, 0.1, 1.6, 0, along(a));
    }
    put('toon', 'cyl', '#d8b878', CX, 0.06, CZ, RO - 3.2, 0.12, RO - 3.2); // a glimpse of sand inside
  }

  // flowers: little lollipops in clusters, like the 2D page
  const FLOWER_COLORS = ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff'];
  FLOWERS.forEach(([fx, fy], n) => {
    for (let k = 0; k < 6; k++) {
      const a = hash(n, k, 51) * Math.PI * 2, rr = hash(n, k, 52) * 2.2;
      const x = fx + 0.5 + Math.cos(a) * rr, z = fy + 0.5 + Math.sin(a) * rr, cx = Math.floor(x), cy = Math.floor(z);
      if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H || blocked[cy][cx] || tallType(cx, cy)) continue;
      if (pathEdge(x * T, z * T) < 0.35 || waterAt(x * T, z * T) >= 0 || gridKind(x, z) || plotAt(x, z)) continue;
      const hgt = 0.3 + hash(n, k, 54) * 0.3;
      at(x, z);
      put('toon', 'cyl', '#2f8a2a', 0, hgt / 2, 0, 0.022, hgt, 0.022);
      put('toon', 'sph', FLOWER_COLORS[Math.floor(hash(n, k, 53) * 4)], 0, hgt + 0.06, 0, 0.1);
    }
  });

  // woods decor: mushroom trios (ferns become grass tufts below)
  const tuftSpots = [];
  (A.decorList || Object.entries(A.decor || {}).map(([key, count]) => ({ key, count, box: [0, 0, MAP_W, MAP_H] }))).forEach(({ key, count, box: [bx1, by1, bx2, by2] }, s) => {
    for (let n = 0, tries = 0; n < count && tries < count * 20; tries++) {
      const x = bx1 + hash(tries, s, 101) * (bx2 - bx1), z = by1 + hash(tries, s, 102) * (by2 - by1), cx = Math.floor(x), cy = Math.floor(z);
      if (blocked[cy][cx] || pathEdge(x * T, z * T) < 0.3 || waterAt(x * T, z * T) >= 0) continue;
      n++;
      if (key === 'fern') { for (let i = 0; i < 7; i++) tuftSpots.push([x + (hash(n, i, 103) - 0.5) * 0.4, z + (hash(n, i, 104) - 0.5) * 0.4, 1.3]); continue; }
      at(x, z, hash(n, s, 105) * 6);
      [[0, 0, 1], [0.18, 0.1, 0.7], [-0.12, 0.16, 0.6]].forEach(([ox, oz, k]) => {
        put('toon', 'cyl', '#fff0d8', ox, 0.09 * k, oz, 0.04 * k, 0.18 * k, 0.04 * k);
        put('toon', 'half', '#ff4a6a', ox, 0.17 * k, oz, 0.13 * k, 0.09 * k, 0.13 * k);
      });
    }
  });

  // exit gates: neon arches at each opening, with a floating label
  const gates = [];
  A.exits.forEach(({ edge, range: [a, b], name }) => {
    const mid = (a + b + 1) / 2, half = (b - a + 1) / 2;
    const [x, z, ry] = edge === 'n' ? [mid, 0.4, 0] : edge === 's' ? [mid, MAP_H - 0.4, 0] : edge === 'w' ? [0.4, mid, Math.PI / 2] : [MAP_W - 0.4, mid, Math.PI / 2];
    // its own group, so it can hide whenever the camera is behind it (outside the map)
    const arch = buildGroup(TOWN ? () => {
      for (const s of [-1, 1]) {
        put('toon', 'box', '#a8a294', s * half, 1.4, 0, 0.6, 2.8, 0.6);
        put('toon', 'box', '#8c8478', s * half, 2.86, 0, 0.72, 0.14, 0.72);
        put('flat', 'pyr', '#7a7268', s * half, 3.12, 0, 0.5, 0.4, 0.5, 0, Math.PI / 4, 0);
      }
      put('toon', 'box', '#6a4426', 0, 2.55, 0, half * 2, 0.24, 0.24);
      put('toon', 'box', '#8a5a32', 0, 2.15, 0.14, 1.6, 0.45, 0.06);
    } : () => {
      for (const s of [-1, 1]) {
        put('toon', 'box', '#2a1648', s * half, 1.5, 0, 0.32, 3, 0.32);
        put('glow', 'box', '#c8ff2e', s * half, 1.5, 0.17, 0.08, 2.9, 0.04);
        put('glow', 'box', '#c8ff2e', s * half, 1.5, -0.17, 0.08, 2.9, 0.04);
      }
      put('toon', 'box', '#2a1648', 0, 3.1, 0, half * 2 + 0.5, 0.36, 0.36);
      put('glow', 'box', '#f4f6f0', 0, 3.1, 0.19, half * 2 + 0.4, 0.1, 0.04);
      put('glow', 'box', '#f4f6f0', 0, 3.1, -0.19, half * 2 + 0.4, 0.1, 0.04);
    });
    arch.position.set(x, 0, z);
    arch.rotation.y = ry;
    if (!INDOOR) scene.add(arch);
    gates.push({ x, z, y: INDOOR ? 2.2 : 3.6, name, arch: INDOOR ? null : arch, edge });
  });
  (A.doors || []).forEach((d) => gates.push({ x: d.x + d.w / 2, z: d.y, y: 2.4, name: d.name }));

  // backdrop: spiky purple mountains and neon towers at night; by day Sendy's mountain ring, violet with neon crests
  at(0, 0);
  for (let i = 0; i < (UNDER || INDOOR ? 0 : 140); i++) {
    const a = (i / 140) * Math.PI * 2 + hash(i, 1, 201) * 0.04, rr = Math.hypot(MAP_W, MAP_H) / 2 + 32 + hash(i, 2, 202) * 26, h = 9 + hash(i, 3, 203) * 20;
    const x = MAP_W / 2 + Math.cos(a) * rr, z = MAP_H / 2 + Math.sin(a) * rr * 0.85, sx = 2 + hash(i, 5, 205) * 2.5, sz = 2 + hash(i, 6, 206) * 2.5, ry = hash(i, 7, 207) * 3;
    if (DAY) {
      const w = 2.2;  // broader peaks by day
      put('flat', 'pyr', hash(i, 4, 204) > 0.5 ? '#5a4a9a' : '#6a58b0', x, h / 2 - 1, z, sx * w, h, sz * w, 0, ry, 0);
      put('glow', 'pyr', hash(i, 8, 208) > 0.5 ? '#f4f6f0' : '#00e5ff', x, h - 1 - h * 0.1, z, sx * w * 0.2, h * 0.2, sz * w * 0.2, 0, ry, 0);
    } else put('flat', 'pyr', hash(i, 4, 204) > 0.5 ? '#6a2aa8' : '#8a3abe', x, h / 2 - 1, z, sx, h, sz, 0, ry, 0);
  }
  for (let i = 0; i < (DAY || UNDER || INDOOR ? 0 : 9); i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3, rr = 40 + hash(i, 8, 208) * 8, h = 6 + hash(i, 9, 209) * 12, w = 2.5 + hash(i, 10, 210) * 2;
    const x = MAP_W / 2 + Math.cos(a) * rr, z = MAP_H / 2 + Math.sin(a) * rr * 0.8;
    at(x, z, a);
    put('toon', 'box', '#2a2060', 0, h / 2 - 0.7, 0, w, h, w);
    for (let k = 1; k < h - 1; k += 1.6) put('glow', 'box', k % 3.2 < 1.6 ? '#c8ff2e' : '#ffe56a', 0, k, 0, w + 0.06, 0.18, w + 0.06);
    put('glow', 'cyl', '#c8ff2e', 0, h - 0.4, 0, 0.12, 1.4, 0.12);
  }
  // fenced plots: posts and rails, with brick gate pillars topped by lamps; crops inside
  (A.fenceRects || []).forEach(([x1, y1, x2, y2, side]) => {
    const g0 = gateAt(x1, x2), X0 = x1 + 0.1, X1 = x2 + 0.9, Z0 = y1 + 0.1, Z1 = y2 + 0.9, gap = [g0, g0 + 3];
    at(0, 0);
    const run = (ax, az, bx, bz, cut) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len)), along = az === bz;
      const inGap = (x) => cut && x > cut[0] + 0.05 && x < cut[1] - 0.05;
      for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (!inGap(x)) put('toon', 'box', '#8a5632', x, 0.45, z, 0.13, 0.9, 0.13); }
      for (let i = 0; i < n; i++) {
        const x = ax + ((bx - ax) * (i + 0.5)) / n, z = az + ((bz - az) * (i + 0.5)) / n;
        if (!inGap(x)) for (const y of [0.34, 0.66]) put('toon', 'box', '#b87a48', x, y, z, along ? len / n : 0.07, 0.08, along ? 0.07 : len / n);
      }
    };
    run(X0, Z0, X1, Z0, side === 'n' ? gap : null); run(X0, Z1, X1, Z1, side === 's' ? gap : null);
    run(X0, Z0, X0, Z1); run(X1, Z0, X1, Z1);
    const gz = side === 'n' ? Z0 : Z1;
    for (const x of gap) {
      put('toon', 'box', '#c87848', x, 0.6, gz, 0.34, 1.2, 0.34);
      put('toon', 'box', '#8e8a9a', x, 1.24, gz, 0.4, 0.08, 0.4);
      put('glow', 'sph', '#ffe08a', x, 1.38, gz, 0.08);
    }
  });
  (A.plots || []).forEach(([x1, y1, x2, y2, type]) => {
    if (type === 'dirt' || type === 'player' || type === 'crops') return; // player plots grow what their owners plant; decor crops are drawn with the crop models (farm section)
    at(0, 0);
    for (let z = y1 + 1.5; z < y2 + 0.6; z += 1) for (let x = x1 + 1; x < x2 + 0.6; x += 0.7) {
      const r = hash(Math.round(x * 10), Math.round(z * 10), 401);
      if (placed.some((o) => x > o.tx - 0.5 && x < o.tx + o.w + 0.5 && z > o.ty - 0.5 && z < o.ty + o.h + 1)) continue;
      if (type === 'wheat' || (type === 'mega' && x > (x1 + x2) / 2 + 1)) put('toon', 'cone', r > 0.5 ? '#e8c860' : '#d8b048', x, 0.28, z - 0.25, 0.09, 0.56 + r * 0.2, 0.09);
      else if (r > 0.82) put('toon', 'sph', '#ff8a2a', x, 0.14, z - 0.25, 0.2, 0.15, 0.2);
      else put('toon', 'sph', r > 0.4 ? '#3fae3a' : '#2f9a34', x, 0.12, z - 0.25, 0.17, 0.13, 0.17);
    }
  });
  flushBatch();

  const [HX, HZ] = A.harbour || [0, 0]; // where the docks sit on a stitched map
  // harbour: moored ships bob; three boats sail back and forth (one in the bay, two beyond the edge)
  if (A.sailing) {
    [['sloop', 3, 2, 34, 34.8, 0, 0.13, 9], ['pirate_ship', 6, 4, 24, 44, -0.7, 0.05, 36], ['rowboat', 2, 1, 24, 49, -0.7, 0.16, 28]].forEach(([key, w, h, x, z, y, speed, amp], i) =>
      boats.push({ g: buildGroup(() => BUILD[key](0, w, h)), x: x + HX, y, z: z + HZ, ph: i * 2.1, sail: { speed, amp } }));
    // your own sloop, moored at the end of the west pier: walk up and press F to set sail
    boats.push({ g: buildGroup(() => BUILD.sloop(0, 3, 2)), x: 20.5 + HX, y: 0, z: 33.6 + HZ, ph: 0.7, mine: true });
  }

  const SAFE = A.safe ? { ...A.safe, camp: makeSafeCamp(A.safe.r) } : null;
  if (SAFE) { SAFE.camp.position.set(SAFE.x, 0, SAFE.y); scene.add(SAFE.camp); }
  boats.forEach((b) => { b.g.position.set(b.x, b.y, b.z); scene.add(b.g); });

  /* ---------- streaming: the chunks and the landmarks full near you, a stand-in further out ---------- */
  const entries = stream ? pieces.map((p) => streamObject(stream, p.root, { id: p.id, at: p.at, r: p.r, near: p.near ?? 60, far: Infinity, cell: 0.6 })) : [];
  for (const [key, { root, far }] of stream ? groves : []) {
    const [cx, cz] = key.split(',').map(Number), show = swap(root);
    const lite = () => {
      const l = liteOf(far, { name: 'trees' });
      if (l) (l.visible = false), root.add(l);
      show.lite = l;
    };
    entries.push(stream.add({ id: `realm:trees:${key}`, at: [(cx + 0.5) * CHUNK, (cz + 0.5) * CHUNK], r: CHUNK * 0.71, near: 60, far: Infinity, lite, show }));
  }

  /* ---------- the area's picture: the painted ground, what stands on it ---------- */
  const pictures = new Map();
  function minimap(px = 3) {
    if (pictures.has(px)) return pictures.get(px);
    const cv = canvasOf(MAP_W * px, MAP_H * px), x = cv.getContext('2d');
    x.imageSmoothingEnabled = true;
    const k = px / (S * T);
    for (const ch of groundChunks) x.drawImage(ch.canvas, ch.x * k, ch.y * k, ch.canvas.width * k, ch.canvas.height * k);
    for (const o of placed) {
      const tree = /^tree|bush/.test(o.key);
      x.fillStyle = tree ? 'rgba(30,90,50,0.85)' : o.key === 'fence' ? 'rgba(120,80,50,0.9)' : o.name ? 'rgba(255,90,200,0.9)' : 'rgba(70,50,120,0.85)';
      if (tree) { x.beginPath(); x.arc((o.tx + o.w / 2) * px, (o.ty + o.h / 2) * px, (o.w / 2) * px * 0.9, 0, Math.PI * 2); x.fill(); }
      else x.fillRect(o.tx * px, o.ty * px, o.w * px, o.h * px);
    }
    pictures.set(px, cv);
    return cv;
  }
  /** The Menu's map: the whole area, fitted, with you on it. */
  const fullMap = {
    draw(cv) {
      const x = cv.getContext('2d'), base = minimap(6), s = Math.min(cv.width / MAP_W, cv.height / MAP_H);
      const ox = (cv.width - MAP_W * s) / 2, oz = (cv.height - MAP_H * s) / 2;
      x.fillStyle = '#120a24';
      x.fillRect(0, 0, cv.width, cv.height);
      x.drawImage(base, ox, oz, MAP_W * s, MAP_H * s);
      x.font = `bold ${Math.max(14, Math.round(cv.width / 40))}px system-ui, sans-serif`;
      x.textAlign = 'center';
      for (const sg of signs) { x.fillStyle = '#fff4dc'; x.strokeStyle = '#1a0a2a'; x.lineWidth = 4; x.strokeText(sg.name, ox + sg.x * s, oz + sg.z * s); x.fillText(sg.name, ox + sg.x * s, oz + sg.z * s); }
      for (const r of A.regions || []) {
        const [x1, z1, x2, z2] = r.box;
        if (r.title === 'Kingdom Wilds') continue;
        x.fillStyle = 'rgba(255,255,255,0.75)';
        x.fillText(r.title.replace('Kingdom ', ''), ox + ((x1 + x2) / 2) * s, oz + ((z1 + z2) / 2) * s + 30);
      }
      if (P) { x.fillStyle = '#c8ff2e'; x.strokeStyle = '#1a0a2a'; x.lineWidth = 3; x.beginPath(); x.arc(ox + P.x * s, oz + P.z * s, Math.max(6, s * 1.2), 0, Math.PI * 2); x.fill(); x.stroke(); }
    },
  };

  return {
    gates, signs, boats, flicker, ceilings, safe: SAFE, circles, entries, minimap, fullMap,
    /** Keeps the painted ground in the browser's cache for the next visit (after the first frame, in the background). */
    saveGround: () => (cachedGround ? Promise.resolve() : saveGround()),
    inSafe: (x, z, pad = 0) => !!SAFE && Math.hypot(x - SAFE.x, z - SAFE.y) < SAFE.r + pad,
    update(dt, t, camera) {
      flicker.forEach((l, i) => { l.intensity = (l.userData.base || 8) + Math.sin(t * 13 + i * 2) * 0.8 + Math.sin(t * 7.1 + i) * 0.9; });
      for (const b of boats) {
        if (b.sail) {
          const a = t * b.sail.speed + b.ph;
          b.g.position.x = b.x + Math.sin(a) * b.sail.amp;
          b.g.rotation.y = damp(b.g.rotation.y, Math.cos(a) > 0 ? Math.PI / 2 : -Math.PI / 2, 1.2, dt);
        }
        b.g.position.y = b.y + Math.sin(t * 1.3 + b.ph) * 0.05;
        b.g.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.04;
        b.g.rotation.x = Math.sin(t * 0.7 + b.ph * 2) * 0.02;
      }
      // a ladder's ceiling hides while the camera is up above it, looking down through it
      for (const c of ceilings) c.visible = camera.position.y < 4.4;
      for (const gt of gates) if (gt.arch) {
        const c = camera.position;
        gt.arch.visible = !(gt.edge === 'n' ? c.z < gt.z + 0.6 : gt.edge === 's' ? c.z > gt.z - 0.6 : gt.edge === 'w' ? c.x < gt.x + 0.6 : c.x > gt.x - 0.6);
      }
    },
    dispose() { for (const e of entries) e.remove?.(); },
  };
}
