// The ski areas round the ring drawn (UNIVERSE.md §4 "The mountains and the ski resort"): each area's snow over the
// ring (lit and hazed with the ranges' own uniforms, so it melts into them; groomed corduroy on the trails, rock where
// it's steep) in two levels of detail (a coarse mesh from afar; the fine one built a slice a frame as you come near,
// at once on a warp) and read back as the ground; the forest (ski/forest.js); the trails' signs and edge stakes; the
// parks' rails, boxes and kicker lips; the Send Cup's gates, start hut and finish arch; the chairlifts (towers, cables,
// chairs going round); the Sendy Ski Lodge and every area's two base lodges, every other area's gear hut and Sky Gondola
// kiosk, and the gondola's cable from Send Town. Original toy shapes; each area's static props are merged per material.
//
//   const R = buildResort({ meta, M, ranges }); R.groundAt(x, z); R.update(dt, t, reduced, player, onMtn); R.prepare(x, z)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cabinGeometries } from "./cabin.js";
import { createForest } from "./forest.js";
import { createDoors, HUT, HUT_FIT, hutShell, lodgeFit, lodgeShell } from "./houses.js";
import { createLamps, LAMP_GLSL, lampSpots, lampUniforms } from "./lamps.js";
import { SAND_GLSL, sandOf } from "../terrain.js";
import { DECK_GATE, gondolaRideTime, gondolaRope, GONDOLAS, KICKERS, KINDS, LIFT, overTrack, PIPE, PIPE_HALF, sealPatch, SKY_PORT, skyPortOf, snowSurface } from "./resort.js";
import { glowColor } from "../mats.js";
import { breath } from "../../engine/breath.js";

const vert = /* glsl */ `
  attribute float aAo;
  attribute float aGroom;
  attribute float aSummer;
  attribute float aSand;
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vGroom;
  varying float vSummer;
  varying float vSand;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vAo = aAo;
    vGroom = aGroom;
    vSummer = aSummer;
    vSand = aSand;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const frag = /* glsl */ `
  uniform vec3 uSun, uKey, uSkyAmb, uGroundAmb, uHaze, uCam;
  uniform float uNight, uSpace, uLow, uHazeK;
  uniform vec2 uAcross;${LAMP_GLSL.head}
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vGroom;
  varying float vSummer;
  varying float vSand;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }${SAND_GLSL}
  void main() {
    vec3 n = normalize(vN);
    float up = n.y;
    // snow, a little blue in the hollows; groomed corduroy down the fall line on the trails; rock where it's steep
    float spark = vn(vW.xz * 1.7);
    vec3 snow = mix(vec3(0.5, 0.56, 0.78), vec3(0.8, 0.83, 0.93), smoothstep(0.15, 0.85, vAo));
    float cord = 0.5 + 0.5 * sin(dot(vW.xz, uAcross) * 5.2);
    snow *= 1.0 - vGroom * 0.05 * cord;
    snow = mix(snow, snow * vec3(0.93, 0.95, 1.0), (1.0 - vGroom) * vn(vW.xz * 0.11) * 0.5);
    vec3 rock = mix(vec3(0.07, 0.055, 0.11), vec3(0.2, 0.165, 0.28), vn(vW.xz * 0.35 + vW.y * 0.2));
    float r = (1.0 - smoothstep(0.5, 0.66, up)) * (1.0 - 0.85 * vGroom); // (a groomed trail's banks stay snow)
    vec3 albedo = mix(snow, rock, r);
    // a summer mountain (Sendy's Shredlands): packed brown dirt on its trails (a little rutted), grass off them in
    // lighter and darker patches, grey rock where it's steep; melting into the snow round its edges (vSummer)
    vec3 grass = mix(vec3(0.19, 0.33, 0.12), vec3(0.36, 0.5, 0.2), vn(vW.xz * 0.07)) * (0.8 + 0.3 * vn(vW.xz * 0.9));
    vec3 dirt = mix(vec3(0.34, 0.24, 0.15), vec3(0.5, 0.37, 0.24), vn(vW.xz * 1.3)) * (0.88 + 0.12 * cord);
    vec3 stone = mix(vec3(0.33, 0.31, 0.29), vec3(0.52, 0.49, 0.46), vn(vW.xz * 0.35 + vW.y * 0.2));
    float rs = (1.0 - smoothstep(0.55, 0.7, up)) * (1.0 - 0.6 * vGroom);
    vec3 summer = mix(mix(grass, dirt, smoothstep(0.35, 0.75, vGroom)), stone, rs);
    albedo = mix(albedo, summer, vSummer);
    float ndl = max(0.0, (dot(n, uSun) + 0.12) / 1.12);
    vec3 amb = mix(uGroundAmb, uSkyAmb, up * 0.5 + 0.5) * (0.6 + 0.4 * vAo);
    // up close the snow is lit like the islands' own materials (its shading reads the slope: lit faces bright, the
    // rest a cool blue); far off, like the ranges round it, so the resort melts into them from Send Town
    float d = length(vW - uCam);
    float far = smoothstep(150.0, 650.0, d);
    albedo = mix(albedo, mix(mix(vec3(0.92, 0.9, 1.0), rock, r), mix(vec3(0.28, 0.4, 0.19), stone, rs), vSummer), far);
    // Sendy Beach along the plazas' feet (terrain.js BEACH): sand from under the water up to the mountain
    albedo = mix(albedo, beachSand(vW), vSand);
    float snowy = (1.0 - r) * (1.0 - vSummer) * (1.0 - vSand);
    vec3 col = albedo * mix(uKey * ndl * 0.34 + amb * 0.4, uKey * ndl * 0.8 + amb * 0.75, far);
    col = mix(col, col * vec3(0.8, 0.88, 1.1), (1.0 - ndl) * (1.0 - r) * (1.0 - vSand) * 0.5 * (1.0 - far));
    col += snowy * vec3(1.0, 0.36, 0.52) * uLow * ndl * 0.45; // alpenglow
    col += snowy * step(0.985, spark) * 0.25 * ndl; // a glint here and there (on snow)${LAMP_GLSL.body}
    col = min(col, vec3(1.3));
    float hz = 1.0 - exp(-d * uHazeK);
    hz *= 1.0 - 0.75 * uSpace;
    col = mix(col, uHaze, clamp(hz, 0.0, 0.94));
    gl_FragColor = vec4(col, 1.0);
  }`;


/** Meshes merged per material: a group's static props become a few draw calls. */
function bake(group, name) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(o.matrixWorld);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  const out = new THREE.Group();
  out.name = name;
  for (const [m, gs] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(gs), m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    out.add(mesh);
  }
  return out;
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const box = (m, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
};
/** g painted one colour per vertex, with only what mergeGeometries needs alike (position, normal, colour). */
const tintCol = new THREE.Color();
function tinted(g, hex) {
  tintCol.set(hex);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = tintCol.r), (a[i * 3 + 1] = tintCol.g), (a[i * 3 + 2] = tintCol.b);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute("uv");
  return g.index ? g.toNonIndexed() : g;
}
const cyl = (m, r0, r1, h, x, y, z, seg = 10) => {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m);
  o.position.set(x, y, z);
  return o;
};
/** A canvas-lettered panel (a sign), emissive enough to read at night. later: it's lettered by what goes on that list. */
function signMat(lines, { w = 384, h = 192, bg = "#141a12", fg = "#f4ecff", accent = "#c6f000", glow = 1.2, later = null } = {}) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let blank = true;
  const letter = () => blank && ((blank = false), paintSign(cv, lines, { w, h, bg, fg, accent }), (tex.needsUpdate = true));
  later ? later.push(letter) : letter();
  return { mat: new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow * 0.35, roughness: 0.5 }), cv, tex, letter };
}
function paintSign(cv, lines, { w, h, bg, fg, accent }) {
  const g = cv.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = accent;
  g.lineWidth = Math.max(6, w / 42);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
  g.textAlign = "center";
  g.textBaseline = "middle";
  // (each line as big as asked, or as its width allows; the lot sharing the height inside the frame, nothing touching)
  const inW = w - g.lineWidth * 2 - w * 0.06, inH = h - g.lineWidth * 2 - h * 0.08, font = (px) => `800 ${px}px system-ui, sans-serif`;
  const rows = lines.map(([text, size, color]) => {
    let px = (size * w) / 512;
    g.font = font(px);
    px *= Math.min(1, inW / g.measureText(text).width);
    return { text, px, color };
  });
  const k = Math.min(1, inH / rows.reduce((a, r) => a + r.px, 0)), gap = (inH - rows.reduce((a, r) => a + r.px * k, 0)) / (rows.length + 1);
  let y = (h - inH) / 2 + gap;
  for (const r of rows) {
    g.fillStyle = r.color ?? fg;
    g.font = font(r.px * k);
    g.fillText(r.text, w / 2, y + (r.px * k) / 2);
    y += r.px * k + gap;
  }
}

/**
 * @param o.meta    the world's API
 * @param o.M       ski/resort.js mountainsOf(sky)
 * @param o.ranges  mountains.js buildRanges (its light and haze uniforms, and `surfaceAt`: the ring as drawn)
 */
export async function buildResort({ meta, M, ranges }) {
  const { scene } = meta;
  const group = new THREE.Group();
  group.name = "ski-resort";
  scene.add(group);
  const U = ranges.uniforms;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  let tier = [1, 2, 3].includes(meta.engine.tier) ? meta.engine.tier : 3;
  const LAMP_U = lampUniforms(); // the night-ski floodlights' pools (ski/lamps.js), shared by every area's snow

  // --- the snow: per area a coarse mesh and, near you, the fine one (both read back as the ground) ----------------------
  /**
   * One grid of an area's plan (its lines at `as` across and `ds` out), a few rows at a time (yields between them), at
   * quality `tq` (its edge meets the field's mesh as drawn at it); a patch's border sealed to the big grid (`big`).
   */
  function* gridBuild(V, { as, ds, holes }, tq, big) {
    const { A, ux, uz } = V;
    const na = as.length - 1, nd = ds.length - 1;
    const nv = (na + 1) * (nd + 1);
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ao = new Float32Array(nv), gr = new Float32Array(nv), sm = new Float32Array(nv), sd = new Float32Array(nv), H = new Float32Array(nv);
    const [mx, mz] = M.center;
    const summer = A.spec?.summer ? 1 : 0; // (a summer area's ground: dirt and grass, melting into the snow at its edges)
    const info = { trail: null, s: 0, l: 0, groomed: 0 }, xz = [0, 0];
    for (let j = 0; j <= nd; j++) {
      for (let i = 0; i <= na; i++) {
        const k = j * (na + 1) + i;
        const [x, z] = A.toWorld(as[i], ds[j], xz);
        const m = A.mask(as[i], ds[j]);
        info.groomed = 0;
        const h = M.snowVertex(A, as[i], ds[j], x, z, info, tq);
        H[k] = h;
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        gr[k] = info.groomed * Math.min(1, m * 2);
        sm[k] = summer * Math.min(1, Math.max(0, (m - 0.15) / 0.45));
        sd[k] = sandOf(Math.hypot(x - mx, z - mz), h); // (Sendy Beach's sand)
      }
      if (j % 6 === 5) yield;
    }
    if (big) for (const k of sealPatch({ as, ds, H }, big)) pos[k * 3 + 1] = H[k];
    // normals and how sunken each point is, from the grid's own heights
    const wx = -uz, wz = ux;
    for (let j = 0; j <= nd; j++)
      for (let i = 0; i <= na; i++) {
        const k = j * (na + 1) + i;
        const il = Math.max(0, i - 1), ir = Math.min(na, i + 1), jd = Math.max(0, j - 1), ju = Math.min(nd, j + 1);
        const l = j * (na + 1) + il, r = j * (na + 1) + ir, dn = jd * (na + 1) + i, up = ju * (na + 1) + i;
        const ga = (H[r] - H[l]) / (as[ir] - as[il] || 1), gd = (H[up] - H[dn]) / (ds[ju] - ds[jd] || 1);
        const gx = ga * wx + gd * ux, gz = ga * wz + gd * uz, n = Math.hypot(gx, 1, gz);
        nor[k * 3] = -gx / n;
        nor[k * 3 + 1] = 1 / n;
        nor[k * 3 + 2] = -gz / n;
        ao[k] = Math.max(0, Math.min(1, 0.6 + (H[k] - (H[l] + H[r] + H[dn] + H[up]) * 0.25) / 1.6));
      }
    yield;
    const idx = [];
    for (let j = 0; j < nd; j++)
      for (let i = 0; i < na; i++) {
        const a = (as[i] + as[i + 1]) / 2, d = (ds[j] + ds[j + 1]) / 2;
        if (holes.some((b) => a > b.a0 && a < b.a1 && d > b.d0 && d < b.d1)) continue;
        // split on the (i+1, j)–(i, j+1) diagonal (resort.js snowSurface reads it back the same way)
        const p0 = j * (na + 1) + i, p1 = p0 + 1, p2 = p0 + na + 1, p3 = p2 + 1;
        idx.push(p0, p1, p2, p1, p3, p2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("aAo", new THREE.BufferAttribute(ao, 1));
    g.setAttribute("aGroom", new THREE.BufferAttribute(gr, 1));
    g.setAttribute("aSummer", new THREE.BufferAttribute(sm, 1));
    g.setAttribute("aSand", new THREE.BufferAttribute(sd, 1));
    g.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.userData.H = H;
    return g;
  }
  /** Builds a plan's grids into one mesh and its surface, within `budget` ms (job: where it got to); null until done. */
  function work(V, job, budget) {
    const t0 = performance.now();
    while (job.gs.length < job.plan.length) {
      const n = job.gs.length;
      job.gen ??= gridBuild(V, job.plan[n], job.tier, n ? { as: job.plan[0].as, ds: job.plan[0].ds, H: job.gs[0].userData.H } : null);
      for (;;) {
        const r = job.gen.next();
        if (r.done) {
          job.gs.push(r.value);
          job.gen = null;
          break;
        }
        if (performance.now() - t0 > budget) return null;
      }
    }
    const geo = job.gs.length > 1 ? mergeGeometries(job.gs) : job.gs[0];
    geo.computeBoundingSphere();
    const at = snowSurface(job.plan.map((p, i) => ({ as: p.as, ds: p.ds, H: job.gs[i].userData.H })));
    if (job.gs.length > 1) for (const g of job.gs) g.dispose();
    return { geo, at };
  }
  const views = [];
  for (const A of M.areas) {
    const ux = Math.cos(A.bearing), uz = Math.sin(A.bearing);
    const mat = new THREE.ShaderMaterial({ uniforms: { ...U, ...LAMP_U, uHazeK: { value: 0.1 / 900 }, uAcross: { value: new THREE.Vector2(-uz, ux) } }, vertexShader: vert, fragmentShader: frag, fog: false });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.name = `ski-snow-${A.id}`;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    const V = { A, ux, uz, mat, mesh, far: null, fine: null, fineTier: 0, job: null, state: "far", at: () => -Infinity, near: false };
    const job = { tier, plan: A.snowPlan("far"), gs: [], gen: null };
    while (!(V.far = work(V, job, 4))) await breath(); // (in short steps, a picture in between: engine/breath.js)
    V.farTier = tier;
    mesh.geometry = V.far.geo;
    V.at = V.far.at;
    views.push(V);
    await breath();
  }
  const viewOf = new Map(views.map((V) => [V.A, V]));
  /** The snow's height as drawn at an area's (a, d) (whichever of its meshes is drawn now). */
  const snowAt = (A, a, d) => viewOf.get(A).at(a, d);
  /** The ground as drawn at (x, z): the snow's triangles, the ring's (M.groundWith). */
  const groundAt = M.groundWith(ranges.surfaceAt, snowAt);
  let forest = null;
  function show(V, built, state) {
    V.mesh.geometry = built.geo;
    V.at = built.at;
    V.state = state;
    forest?.reground(V.A.id, groundAt);
  }
  const LOC = [0, 0];
  /** How far (x, z) is from an area's snow (0 on it). */
  function distTo(V, x, z) {
    const b = V.A.snow;
    V.A.toLocal(x, z, LOC);
    return Math.hypot(Math.max(b.a0 - LOC[0], 0, LOC[0] - b.a1), Math.max(b.d0 - LOC[1], 0, LOC[1] - b.d1));
  }
  /**
   * Each frame: an area within 420 m of you shows its fine snow; the nearest one within 520 m not yet built for this tier
   * is built a slice at a time (one at a time, so a phone never spends more); further than 520 m an area goes back to
   * coarse and its fine mesh is let go. The slices run in the browser's idle time through the streamer (stream.js
   * `idle`), so no frame waits on them; only `budget` Infinity (a warp's `prepare`) or an area you're about to step onto
   * with none built builds at once. A new quality tier keeps the old meshes drawn (they are the ground as drawn) until
   * the new ones are in.
   */
  const idle = meta.stream?.idle ? (fn) => meta.stream.idle(fn, "ski-snow") : null;
  let running = null; // the fine job the idle runner has
  const farJobs = new Map(); // V → its coarse mesh's rebuild for a new tier
  function finishFine(V, done) {
    V.job = null;
    const old = V.state === "fine" ? V.fine : null;
    V.fine = done;
    V.fineTier = done.tier;
    if (old) show(V, done, "fine"), old.geo.dispose();
  }
  function finishFar(V, far) {
    if (V.state === "far") show(V, far, "far");
    V.far.geo.dispose();
    (V.far = far), (V.farTier = far.tier);
  }
  function lod(x, z, budget = 3) {
    const now = budget === Infinity || !idle;
    let next = null, nextD = 520;
    for (const V of views) {
      // the coarse snow's edge meets the field's mesh as drawn at this tier: a new tier, a new coarse mesh
      if (V.farTier !== tier) {
        if (now) {
          farJobs.delete(V);
          const far = work(V, { tier, plan: V.A.snowPlan("far"), gs: [], gen: null }, Infinity);
          far.tier = tier;
          finishFar(V, far);
        } else if (farJobs.get(V)?.tier !== tier) {
          const job = { tier, plan: V.A.snowPlan("far"), gs: [], gen: null };
          farJobs.set(V, job);
          idle((ms) => {
            if (farJobs.get(V) !== job) return true; // (another tier since: that one's job does it)
            const far = work(V, job, ms);
            if (!far) return false;
            far.tier = job.tier;
            farJobs.delete(V);
            if (job.tier === tier) finishFar(V, far);
            else far.geo.dispose();
            return true;
          });
        }
      }
      const d = (V.dist = distTo(V, x, z));
      V.near = d < 700;
      if (V.state === "fine" && d > 520) {
        show(V, V.far, "far");
        V.fine.geo.dispose();
        V.fine = null;
      }
      if (V.state === "far" && V.fine && V.fineTier !== tier) (V.fine.geo.dispose(), (V.fine = null));
      if (V.job && (d > 800 || V.job.tier !== tier)) V.job = null;
      if ((!V.fine || V.fineTier !== tier) && d < nextD) (next = V), (nextD = d);
    }
    if (next) {
      const V = next;
      V.job ??= { tier, plan: V.A.snowPlan(tier), gs: [], gen: null };
      const job = V.job;
      // (about to step onto it with no fine snow at all: built now, the old way)
      if (now || (nextD < 40 && !V.fine)) {
        const done = work(V, job, now || nextD < 40 ? Infinity : budget);
        if (done) (done.tier = job.tier), finishFine(V, done);
      } else if (running !== job) {
        running = job;
        idle((ms) => {
          if (V.job !== job) return running === job && (running = null), true; // (gone too far, or another tier)
          const done = work(V, job, ms);
          if (!done) return false;
          done.tier = job.tier;
          if (running === job) running = null;
          finishFine(V, done);
          return true;
        });
      }
    }
    for (const V of views) if (V.state === "far" && V.fine && V.dist < 420) show(V, V.fine, "fine");
  }

  // --- what you can hit while skiing (a cell grid for the lookup): trunks, the lift towers, the stations' pillars and the
  // gondola kiosks' legs (each a wall to walk into too); the lodge's and the huts' walls on top -----------------------
  const trunkCells = new Map();
  function addTrunk(x, z, r, kind) {
    for (const cx of [Math.floor((x - r) / 8), Math.floor((x + r) / 8)])
      for (const cz of [Math.floor((z - r) / 8), Math.floor((z + r) / 8)]) {
        const key = `${cx},${cz}`;
        if (!trunkCells.has(key)) trunkCells.set(key, []);
        const arr = trunkCells.get(key);
        if (!arr.some((t) => t.x === x && t.z === z)) arr.push({ x, z, r, kind });
      }
  }
  function addPost(x, z, r, y0, y1) {
    addTrunk(x, z, r, "post");
    meta.colliders.circle({ x, z, r, y0, y1, walk: false, wall: true, tag: "ski-post" });
  }
  const walls = []; // { x, z, c, s, hw, hd, kind }: the lodge and the huts, for skis
  function addWalls(x, z, ry, hw, hd, y0, y1, kind) {
    meta.colliders.box({ x, z, ry, hw, hd, y0, y1, walk: false, wall: true });
    walls.push({ x, z, c: Math.cos(ry), s: Math.sin(ry), hw: hw + 0.3, hd: hd + 0.3, kind });
  }
  /** What's there to hit at (x, z): "tree", "post", "lodge", "hut", or false. */
  const treeAt = (x, z) => {
    const arr = trunkCells.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`);
    if (arr) for (const t of arr) if ((x - t.x) ** 2 + (z - t.z) ** 2 < t.r * t.r) return t.kind;
    for (const w of walls) {
      const dx = x - w.x, dz = z - w.z;
      if (Math.abs(dx * w.c - dz * w.s) < w.hw && Math.abs(dx * w.s + dz * w.c) < w.hd) return w.kind;
    }
    return false;
  };

  // --- the forest: the islands' pines with snow on them, on the ground as drawn ---------------------------------------
  const trees = [];
  for (const A of M.areas) {
    for (const t of A.trees()) {
      const g = groundAt(t.x, t.z);
      t.y = (Number.isFinite(g) ? g : t.y) - 0.3;
      addTrunk(t.x, t.z, 0.45 * t.s, "tree");
      trees.push(t);
    }
    await breath();
  }
  await breath();
  if (meta.trees?.materials) forest = createForest({ group, list: trees, trees: meta.trees, colliders: meta.colliders, summer: new Set(M.areas.filter((A) => A.spec.summer).map((A) => A.id)) });

  // --- static props, per area: signs, stakes, rails and kickers, lifts, the lodges and a hut, the gondola ----------------
  const wood = std("#6b4630"), dark = std("#141a12"), white = std("#f4ecff"), lime = std("#c6f000", { emissive: "#c6f000", emissiveIntensity: 0.6 });
  const neonLime = std("#9ee81f", { emissive: "#9ee81f", emissiveIntensity: 1.8 });
  const glass = std("#9fe0ff", { roughness: 0.1, metalness: 0.3, emissive: "#ffb340", emissiveIntensity: 0.25 });
  const railMat = std("#d9e1ff", { metalness: 0.8, roughness: 0.25 }), boxMat = std("#ff8a1f", { roughness: 0.3 });
  const gonColor = std("#00e5ff", { emissive: "#00e5ff", emissiveIntensity: 0.5 });
  const steel = std("#5c6170", { metalness: 0.6, roughness: 0.4 }), houseMat = std("#8a8296"), concrete0 = std("#a9a3b4", { roughness: 0.9 });
  const at = (x, z, dy = 0) => new THREE.Vector3(x, M.heightAt(x, z) + dy, z);
  // the lodges and the gear huts (houses.js): each a model of its own (it hides while the camera is in its room:
  // rooms-in.js house(), which index.js gives each of `houses`), its name in neon over the doors
  const HM = { wood, white, dark, lime, glass, stone: std("#5b5470"), skis: ["#c6f000", "#f4f6f0", "#9ee81f", "#ffb340", "#9fe0ff"].map((c) => std(c)) };
  const houses = [], doors = createDoors(group, M.areas.length * 3);
  function addHouse(signs, shell, fit, { id, name, kind, centre, x, y, z, ry, lines, sign: [sw, sh, sy, sz], terrace }) {
    shell.position.set(x, y, z);
    shell.rotation.y = ry;
    const model = bakeHouse(shell, `ski-house-${id}`), wrap = new THREE.Group();
    wrap.add(model);
    group.add(wrap);
    streamBaked(model, `ski-house:${id}`, 300, 2400, true);
    const ls = signMat(lines, { w: 768, h: 192, later: blank });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), ls.mat);
    plate.position.set(x + Math.sin(ry) * sz, y + sy, z + Math.cos(ry) * sz);
    plate.rotation.y = ry;
    signs.add(plate);
    // its walls for skis, and its floor and terrace to stand on; its walls to walk into come with its room (house()), or
    // where the world has no rooms, here, shut
    const [x0, x1, z0, z1] = fit.body, c = Math.cos(ry), sn = Math.sin(ry), floor = (a0, a1, b0, b1) => {
      const lx = (a0 + a1) / 2, lz = (b0 + b1) / 2;
      meta.colliders.box({ x: x + lx * c + lz * sn, z: z - lx * sn + lz * c, ry, hw: (a1 - a0) / 2, hd: (b1 - b0) / 2, y0: y - 1, y1: y + fit.floor, walk: true, wall: false });
    };
    floor(x0, x1, z0, z1);
    floor(...terrace);
    const mid = (z0 + z1) / 2;
    walls.push({ x: x + mid * sn, z: z + mid * c, c, s: sn, hw: (x1 - x0) / 2 + 0.3, hd: (z1 - z0) / 2 + 0.3, kind: kind === "hut" ? "hut" : "lodge" });
    if (!meta.rooms) meta.colliders.box({ x: x + mid * sn, z: z + mid * c, ry, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, y0: y - 1, y1: y + fit.H, walk: false, wall: true });
    houses.push({ id, name, centre, x, y, z, ry, ...fit, grp: wrap, door: doors.add({ x, y, z, ry, doorZ: fit.doorZ }) });
  }
  /** A lodge (W × D, H to the ridge) at x, y, z, its name hung across the roof's front ends: returns the spot in front of its terrace where E is (its door). */
  function buildLodge(signs, { id, name, x, y, z, ry, W, D, H: Hh, lines }) {
    addHouse(signs, lodgeShell(HM, { W, D, H: Hh }), lodgeFit({ W, D, H: Hh }), { id, name, centre: "ski-lodge", x, y, z, ry, lines, sign: [W / 2, W / 8, Math.max(Hh * 0.5, 5.2), D / 2 + 1.75], terrace: [-W / 2 - 2, W / 2 + 2, D / 2 + 0.6, D / 2 + 6.6] });
    return { x: x + Math.sin(ry) * (D / 2 + 6.2), z: z + Math.cos(ry) * (D / 2 + 6.2), y };
  }
  /** A house's model merged: its plain parts into one mesh with their colours in it, a mesh for each that glows. */
  const shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
  function bakeHouse(shell, name) {
    shell.updateMatrixWorld(true);
    const plain = [], lit = new THREE.Group();
    for (const o of [...shell.children]) {
      const m = o.material;
      if (m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0) {
        o.matrixWorld.decompose(o.position, o.quaternion, o.scale);
        lit.add(o);
      } else plain.push(tinted(o.geometry, m.color).applyMatrix4(o.matrixWorld));
    }
    const out = bake(lit, name), mesh = new THREE.Mesh(mergeGeometries(plain), shellMat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return out.add(mesh);
  }
  // the distance streamer (stream.js): a baked group in full within `near` of its box, one merged stand-in (lite) out to
  // `far`, else nothing
  function streamBaked(obj, id, near, far, lite) {
    if (!meta.stream) return;
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const show = meta.stream.swap(obj);
    meta.stream.add({
      id,
      bounds: [box.min.x, box.min.z, box.max.x, box.max.z],
      y: box.max.y + 20,
      near,
      far: lite ? far : near,
      show,
      lite: lite
        ? () => {
            const l = meta.stream.liteOf(obj);
            if (l) obj.add(l);
            show.lite = l;
          }
        : undefined,
    });
  }
  const stakes = [], towers = [], liftViews = [];
  const huts = [], kiosks = [], lodges = [];
  const blank = []; // (the ski areas' signs: lettered once the world's open, letter() below; nobody reads one from the islands)
  let boardSign = null, lodgeDoor = null, hutRy = 0;
  const C = M.course;
  for (const V of views) {
    const { A } = V;
    const props = new THREE.Group();
    const signs = new THREE.Group(); // lettered panels (each its own texture: drawn only while the area is near)
    signs.name = `ski-signs-${A.id}`;
    V.signs = signs;
    group.add(signs);
    const upRy = A.upRy;
    const addSign = (lines, x, z, ry, { w = 3.2, h = 1.6, post = 2.2, opts = {} } = {}) => {
      const p = at(x, z);
      props.add(cyl(wood, 0.09, 0.11, post + h, p.x, p.y + (post + h) / 2, p.z, 6));
      const s = signMat(lines, { ...opts, later: blank });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat);
      panel.position.set(p.x, p.y + post + h / 2, p.z);
      panel.rotation.y = ry;
      signs.add(panel);
      return s;
    };
    // each trail: a sign at its top (its mark, its name), stakes down both edges in its colour
    for (const T of A.trails) {
      await breath();
      const k = KINDS[T.kind];
      const top = M.along(T.id, 3, -T.w / 2 - 2);
      const ry = Math.atan2(-top.dx, -top.dz); // facing up the trail (you read it before you go)
      const expert = T.kind === "cliffs" || T.kind === "chutes";
      addSign([[k.sign, 64, k.color === "#16121f" ? "#f4ecff" : k.color], [T.name, 48], [expert ? "EXPERTS ONLY" : k.label, 28, expert ? "#ff5c5c" : "#c6b8e8"]], top.x, top.z, ry);
      for (let s = 12; s < T.len - 6; s += 26)
        for (const side of [-1, 1]) {
          const e = M.along(T.id, s, side * (T.w / 2 + 1));
          stakes.push({ x: e.x, z: e.z, color: k.color === "#16121f" ? "#2a2440" : k.color });
        }
      if (!T.kickers && !T.pipe && !T.rails) continue;
      // a park: an arch at its top, a lime edge on each kicker's lip so you can read it from up the hill (the superpipe:
      // a lime coping along both its lips)
      const a = M.along(T.id, 6, -T.w / 2 + 2), b = M.along(T.id, 6, T.w / 2 - 2);
      for (const p of [a, b]) props.add(cyl(dark, 0.3, 0.3, 7, p.x, M.heightAt(p.x, p.z) + 3.5, p.z));
      const c = M.along(T.id, 6), y = Math.max(M.heightAt(a.x, a.z), M.heightAt(b.x, b.z)) + 7;
      const what = T.pipe ? "∪ superpipe · ride it up the walls" : T.kind === "jumps" ? "🚵 dirt jumps · tabletops and doubles · bikes only" : T.kickers?.some((k) => k[1] === "XXL") ? "▬ big air · one booter, a long way up" : T.xpark ? "▬ rails · boxes · three booters" : "▬ kickers · rails · boxes";
      const s = signMat([[T.name.toUpperCase(), 110, "#ff8a1f"], [what, 34]], { w: 768, h: 192, accent: "#ff8a1f", later: blank });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(T.w - 6, (T.w - 6) / 4), s.mat);
      banner.position.set(c.x, y, c.z);
      banner.rotation.y = Math.atan2(-c.dx, -c.dz);
      signs.add(banner);
      for (const [s0, size, l] of T.kickers ?? []) {
        const K = KICKERS[size];
        const lip = M.along(T.id, s0 + K.L, l);
        props.add(box(lime, K.hw * 2, 0.08, 0.25, lip.x, M.heightAt(lip.x, lip.z) + 0.02, lip.z, Math.atan2(lip.dx, lip.dz)));
      }
      if (T.pipe)
        for (let s0 = PIPE.ends; s0 < T.len - PIPE.ends; s0 += 6)
          for (const side of [-1, 1]) {
            const p = M.along(T.id, s0 + 3, side * (PIPE_HALF + 0.15));
            props.add(box(lime, 0.16, 0.08, 6.02, p.x, M.heightAt(p.x, p.z) + 0.02, p.z, Math.atan2(p.dx, p.dz), Math.atan2(M.heightAt(M.along(T.id, s0, 0).x, M.along(T.id, s0, 0).z) - M.heightAt(M.along(T.id, s0 + 6, 0).x, M.along(T.id, s0 + 6, 0).z), 6)));
          }
    }
    // rails and boxes, segment by segment along their profile, on legs
    await breath();
    for (const r of A.rails) {
      for (let i = 1; i < r.pts.length; i++) {
        const p = r.pts[i - 1], q = r.pts[i], len = Math.hypot(q.x - p.x, q.z - p.z);
        const ry = Math.atan2(q.x - p.x, q.z - p.z), pitch = Math.atan2(p.y - q.y, len), sl = Math.hypot(len, q.y - p.y);
        props.add(box(r.kind === "box" ? boxMat : railMat, r.kind === "box" ? 0.9 : 0.12, 0.12, sl + (r.kind === "box" ? 0.02 : 0.1), (p.x + q.x) / 2, (p.y + q.y) / 2 - 0.06, (p.z + q.z) / 2, ry, pitch));
      }
      const legs = Math.max(3, Math.round(r.hlen / 5));
      for (let j = 0; j < legs; j++) {
        const d = r.hlen * (0.06 + (0.88 * j) / (legs - 1));
        let i = 1;
        while (i < r.pts.length - 1 && r.at[i] < d) i++;
        const p = r.pts[i - 1], q = r.pts[i], k = (d - r.at[i - 1]) / (r.at[i] - r.at[i - 1]);
        const x = p.x + (q.x - p.x) * k, z = p.z + (q.z - p.z) * k, y = p.y + (q.y - p.y) * k, g = M.heightAt(x, z);
        props.add(cyl(dark, 0.07, 0.07, Math.max(0.1, y - g), x, (y + g) / 2 - 0.06, z, 6));
      }
    }
    // the chairlifts: at each terminal a bullwheel level with the rope under a canopy in the lift's colour, the drive house
    // (bottom) or the tension house (top) past the wheel, an operator's hut and (at the bottom) a loading carpet; the towers
    // (footing, shaft, crossarm and sheave trains: instanced for every lift), the rope and the chairs (below)
    for (const L of A.lifts) {
      await breath();
      for (const p of L.path) if (p.tower) towers.push({ ...p, ry: upRy }), addPost(p.x, p.z, 0.4, p.g - 1, p.y - 0.4);
      const color = std(glowColor(L.color), { emissive: glowColor(L.color), emissiveIntensity: 0.3 });
      for (const [ti, st] of [[0, L.path[0]], [1, L.path.at(-1)]]) {
        const g = new THREE.Group();
        const R = st.y - st.g, back = ti === 0 ? -1 : 1; // the rope's height here; past the wheel: downhill at the bottom, uphill at the top
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(LIFT.gauge, 0.1, 6, 28), color);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.y = R + 0.05;
        g.add(wheel);
        for (let k = 0; k < 6; k++) g.add(box(steel, LIFT.gauge * 2, 0.07, 0.1, 0, R + 0.05, 0, (k * Math.PI) / 6));
        g.add(cyl(dark, 0.32, 0.32, 0.5, 0, R + 0.05, 0), cyl(steel, 0.26, 0.34, R + 1.7, 0, (R + 1.7) / 2, 0));
        g.add(box(color, 8.4, 0.45, 9, 0, R + 1.5, 0), box(dark, 8.2, 0.25, 8.8, 0, R + 1.82, 0), box(white, 8.3, 0.14, 8.9, 0, R + 2.0, 0));
        for (const [lx, lz] of [[-3.8, -4.1], [3.8, -4.1], [-3.8, 4.1], [3.8, 4.1]]) g.add(cyl(steel, 0.15, 0.15, R + 1.5, lx, (R + 1.5) / 2, lz, 6));
        g.add(box(houseMat, 3.4, 2.6, 2.6, 0, 1.3, back * 5.4), box(white, 3.8, 0.22, 3, 0, 2.72, back * 5.4), box(color, 3.5, 0.3, 2.7, 0, 2.4, back * 5.4));
        // the operator's hut on the up side (local −x is the up line's side), its window on the line
        g.add(box(wood, 2.2, 2.4, 2.2, -5.6, 1.2, back * -0.5), box(white, 2.6, 0.2, 2.6, -5.6, 2.5, back * -0.5), box(glass, 0.08, 0.9, 1.4, -4.48, 1.5, back * -0.5));
        if (ti === 0) g.add(box(dark, 1.7, 0.05, 4.6, -LIFT.gauge, 0.03, 3.1)); // the loading carpet, under where you sit down
        g.position.set(st.x, st.g, st.z);
        g.rotation.y = upRy;
        props.add(g);
        // what you walk or ski into: the column under the wheel, the canopy's legs, the houses (each turned with the terminal)
        const c = Math.cos(upRy), sn = Math.sin(upRy), w = (lx, lz) => [st.x + lx * c + lz * sn, st.z - lx * sn + lz * c];
        addPost(st.x, st.z, 0.36, st.g - 1, st.g + R + 1.7);
        for (const [lx, lz] of [[-3.8, -4.1], [3.8, -4.1], [-3.8, 4.1], [3.8, 4.1]]) addPost(...w(lx, lz), 0.18, st.g - 1, st.g + R + 1.5);
        addWalls(...w(0, back * 5.4), upRy, 1.7, 1.3, st.g - 1, st.g + 2.8, "hut");
        addWalls(...w(-5.6, back * -0.5), upRy, 1.1, 1.1, st.g - 1, st.g + 2.6, "hut");
        if (ti === 0) {
          // the lift's name on the canopy's front, facing the plaza
          const s = signMat([[L.name, 58, L.color], ["E by the carpet: ride", 30]], { accent: L.color, later: blank });
          const sg = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.1), s.mat);
          const [fx, fz] = w(0, -4.6);
          sg.position.set(fx, st.g + R + 2.9, fz);
          sg.rotation.y = upRy + Math.PI;
          signs.add(sg);
        }
      }
      liftViews.push({ L, color: new THREE.Color(glowColor(L.color)) });
    }
    await breath();
    if (A.lodge) {
      // the Send Cup: gates (two poles and a flag panel), the start hut, the finish arch and the board on the plaza
      const red = std("#ff2b4d"), blue = std("#2f6bff");
      for (const g of C.gateList) {
        const m = g.red ? red : blue;
        for (const p of [g.a, g.b]) props.add(cyl(m, 0.035, 0.035, 1.9, p[0], M.heightAt(p[0], p[1]) + 0.95, p[1], 6));
        const mid = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
        const ry = Math.atan2(g.b[0] - g.a[0], g.b[1] - g.a[1]) + Math.PI / 2;
        props.add(box(m, Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) - 0.1, 0.55, 0.02, mid[0], M.heightAt(mid[0], mid[1]) + 1.45, mid[1], ry));
      }
      const hut = C.hut;
      hutRy = Math.atan2(hut.dx, hut.dz); // its open side faces down the course
      const hg = new THREE.Group();
      hg.add(box(dark, 6, 3.2, 4, 0, 1.6, 0), box(std("#9ee81f"), 6.6, 0.3, 4.6, 0, 3.35, 0), box(white, 6.8, 0.2, 4.8, 0, 3.6, 0), box(neonLime, 6, 0.25, 0.1, 0, 2.9, 2.05));
      hg.position.copy(at(hut.x, hut.z));
      hg.rotation.y = hutRy;
      props.add(hg);
      const hs = signMat([["SEND CUP", 70, "#9ee81f"], ["START", 54]], { accent: "#9ee81f", later: blank });
      const hp = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), hs.mat);
      hp.position.copy(at(hut.x, hut.z, 4.9));
      hp.rotation.y = hutRy;
      signs.add(hp);
      const SL = C.startLine; // the start wand: a bar across the start line
      props.add(box(lime, Math.hypot(SL.b[0] - SL.a[0], SL.b[1] - SL.a[1]), 0.08, 0.08, SL.c[0], M.heightAt(SL.c[0], SL.c[1]) + 0.6, SL.c[1], Math.atan2(SL.b[0] - SL.a[0], SL.b[1] - SL.a[1]) + Math.PI / 2));
      const F = C.finishLine;
      for (const p of [F.a, F.b]) props.add(cyl(dark, 0.35, 0.35, 7, p[0], M.heightAt(p[0], p[1]) + 3.5, p[1]));
      const fry = Math.atan2(-F.down[0], -F.down[1]);
      const fs = signMat([["FINISH", 120, "#c6f000"]], { w: 768, h: 144, later: blank });
      const fw = Math.hypot(F.b[0] - F.a[0], F.b[1] - F.a[1]);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(fw, fw / 5.3), fs.mat);
      ban.position.set(F.c[0], Math.max(M.heightAt(F.a[0], F.a[1]), M.heightAt(F.b[0], F.b[1])) + 6.2, F.c[1]);
      ban.rotation.y = fry;
      signs.add(ban);
      props.add(box(lime, fw, 0.05, 0.3, F.c[0], M.heightAt(F.c[0], F.c[1]) + 0.03, F.c[1], fry + Math.PI / 2));
      const bp = A.spots.board;
      boardSign = addSign([["SEND CUP", 54, "#9ee81f"], ["today's best: loading…", 30]], bp.x, bp.z, upRy + Math.PI, { w: 4.4, h: 3, post: 1.6, opts: { w: 640, h: 448, accent: "#9ee81f" } });

      // the Sendy Ski Lodge (its glass front looks up the mountain)
      const lodge = A.spots.lodge;
      lodgeDoor = buildLodge(signs, { id: "sendy", name: "Sendy Ski Lodge", ...lodge, ry: upRy, W: 22, D: 16, H: 13, lines: [["SENDY SKI LODGE", 84, "#c6f000"], ["gear · boots · boards · cocoa", 34]] });
    } else {
      // a gear hut (the Lodge's gear, here too) and a welcome board (its Sky Dock: the gondolas, below)
      const h = A.spots.hut, hry = upRy + Math.PI / 2;
      addHouse(signs, hutShell(HM), HUT_FIT, { id: `hut:${A.id}`, name: `${A.name} Gear Hut`, kind: "hut", centre: "gear-hut", x: h.x, y: h.y, z: h.z, ry: hry, lines: [["GEAR HUT", 100, "#c6f000"], ["skis · suits · helmets", 40]], sign: [4.8, 1.2, HUT.H + 1.25, HUT.D / 2 + 0.6], terrace: [-2.1, 2.1, HUT.D / 2, HUT.D / 2 + 1.6] });
      huts.push({ area: A, x: h.x + Math.sin(hry) * (HUT.D / 2 + 1.8), z: h.z + Math.cos(hry) * (HUT.D / 2 + 1.8), y: h.y });
      const bp = A.spots.board;
      addSign([[A.name.toUpperCase(), 64, "#c6f000"], [A.blurb, 22, "#f4ecff"]], bp.x, bp.z, upRy + Math.PI, { w: 5, h: 2.2, post: 1.8, opts: { w: 640, h: 288 } });
    }
    // its base lodges: two at the foot of the hill below its lifts (Send Summit's second is the Lodge)
    await breath();
    for (const L of A.lodges ?? []) lodges.push({ ...L, area: A, door: buildLodge(signs, { ...L, lines: [[L.name.toUpperCase(), 72, "#c6f000"], ["boots · gear · cocoa", 34]] }) });
    // every panel reads from both sides (a back face turned round, not the front mirrored)
    for (const m of [...signs.children]) {
      if (!m.isMesh) continue;
      const b = m.clone();
      b.rotation.y += Math.PI;
      signs.add(b);
    }
    await breath();
    const baked = bake(props, `ski-props-${A.id}`);
    group.add(baked);
    streamBaked(baked, `ski-props:${A.id}`, 300, 2400, true); // (its lifts, kickers, rails, lodge: one stand-in far off)
    streamBaked(signs, `ski-signs:${A.id}`, 220, 0, false); // (lettered panels: nothing to read from further)
  }
  await breath();
  // the edge stakes (every area's, one instanced mesh)
  const stakeGeo = mergeGeometries([new THREE.CylinderGeometry(0.05, 0.05, 1.6, 5).translate(0, 0.8, 0), new THREE.BoxGeometry(0.18, 0.36, 0.06).translate(0, 1.5, 0)].map((g) => g.toNonIndexed()));
  const stakeMesh = new THREE.InstancedMesh(stakeGeo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), stakes.length);
  stakes.forEach((st, i) => {
    m4.makeTranslation(st.x, M.heightAt(st.x, st.z) - 0.1, st.z);
    stakeMesh.setMatrixAt(i, m4);
    stakeMesh.setColorAt(i, new THREE.Color(st.color));
  });
  stakeMesh.name = "ski-stakes";
  group.add(stakeMesh);
  // the night-ski floodlights down every trail (each pole a post to hit)
  const lampGround = (x, z) => {
    const g = groundAt(x, z);
    return Number.isFinite(g) ? g : M.heightAt(x, z);
  };
  await breath();
  const lampList = lampSpots(M, { treeAt });
  for (const p of lampList) addPost(p.x, p.z, 0.3, lampGround(p.x, p.z) - 1, lampGround(p.x, p.z) + 9.5);
  const lamps = createLamps({ group, spots: lampList, groundAt: lampGround, uniforms: LAMP_U, renderer: meta.engine.renderer });
  await breath();
  // the towers (every lift's): a concrete footing, a tapered steel shaft up to the crossarm, and the head: the crossarm
  // across the line with a sheave train under the rope at each end (four wheels on a rocking beam), the rope riding on them
  const footGeo = new THREE.BoxGeometry(1.3, 0.6, 1.3).translate(0, 0.2, 0);
  const shaftGeo = new THREE.CylinderGeometry(0.24, 0.36, 1, 10).translate(0, 0.5, 0);
  const headGeo = mergeGeometries(
    [
      new THREE.BoxGeometry(LIFT.gauge * 2 + 1.2, 0.3, 0.36).translate(0, -0.62, 0),
      new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0, -0.62, 0),
      ...[-1, 1].flatMap((sd) => [
        new THREE.BoxGeometry(0.12, 0.12, 1.5).translate(sd * LIFT.gauge, -0.36, 0),
        new THREE.BoxGeometry(0.08, 0.3, 0.08).translate(sd * LIFT.gauge, -0.5, 0),
        ...[-0.54, -0.18, 0.18, 0.54].map((z) => new THREE.CylinderGeometry(0.15, 0.15, 0.1, 10).rotateZ(Math.PI / 2).translate(sd * LIFT.gauge, -0.19, z)),
      ]),
    ].map((g) => g.toNonIndexed()),
  );
  const concrete = std("#a9a3b4", { roughness: 0.9 });
  const footMesh = new THREE.InstancedMesh(footGeo, concrete, towers.length), shaftMesh = new THREE.InstancedMesh(shaftGeo, steel, towers.length), headMesh = new THREE.InstancedMesh(headGeo, steel, towers.length);
  towers.forEach((p, i) => {
    q.setFromAxisAngle(v3.set(0, 1, 0), p.ry);
    footMesh.setMatrixAt(i, m4.compose(v3.set(p.x, p.g - 0.1, p.z), q, s3.set(1, 1, 1)));
    shaftMesh.setMatrixAt(i, m4.compose(v3.set(p.x, p.g + 0.3, p.z), q, s3.set(1, p.y - 0.62 - (p.g + 0.3), 1)));
    headMesh.setMatrixAt(i, m4.compose(v3.set(p.x, p.y, p.z), q, s3.set(1, 1, 1)));
  });
  for (const [m, name] of [[footMesh, "ski-tower-feet"], [shaftMesh, "ski-towers"], [headMesh, "ski-tower-heads"]]) {
    m.name = name;
    m.castShadow = true;
    m.computeBoundingSphere();
    group.add(m);
  }
  // the haul rope: one steel loop per lift, up one side, round the top wheel, down the other, round the bottom one
  {
    const ropes = [], pt = {};
    for (const { L } of liftViews) {
      const pts = [];
      await breath();
      for (let sl = 0; sl < L.loopLen; sl += 1.2) (L.onLoop(sl, pt), pts.push(new THREE.Vector3(pt.x, pt.y, pt.z)));
      ropes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), pts.length, 0.045, 5, true));
    }
    const rope = new THREE.Mesh(mergeGeometries(ropes), std("#3d4048", { metalness: 0.7, roughness: 0.35 }));
    rope.name = "ski-ropes";
    group.add(rope);
  }
  await breath();
  // the chairs: four-seaters on the rope (a grip, the hanger down behind the seat, a padded seat and back in the lift's
  // colour, armrests) with a safety bar and footrest that comes down out on the line and goes up in the terminals; the
  // origin is the grip on the rope, +z the way the seat faces (the way it's going)
  const tube = (r, len, ax = "y") => {
    const g = new THREE.CylinderGeometry(r, r, len, 6);
    if (ax === "x") g.rotateZ(Math.PI / 2);
    if (ax === "z") g.rotateX(Math.PI / 2);
    return g;
  };
  const SEAT = LIFT.hang; // the seat's top, under the rope
  const frameGeo = mergeGeometries(
    [
      new THREE.BoxGeometry(0.22, 0.3, 0.42).translate(0, -0.12, 0),
      new THREE.BoxGeometry(0.08, 0.08, 0.5).translate(0, -0.27, -0.23),
      tube(0.05, SEAT - 0.95).translate(0, -0.27 - (SEAT - 0.95) / 2, -0.46),
      tube(0.04, 2.3, "x").translate(0, -SEAT + 0.68, -0.46),
      ...[-1.15, 1.15].flatMap((x) => [tube(0.035, 0.8).translate(x, -SEAT + 0.28, -0.46), new THREE.BoxGeometry(0.06, 0.06, 0.62).translate(x, -SEAT + 0.22, -0.16), tube(0.03, 0.34).translate(x, -SEAT + 0.05, 0.12)]),
      new THREE.BoxGeometry(2.3, 0.05, 0.6).translate(0, -SEAT - 0.14, -0.16),
    ].map((g) => g.toNonIndexed()),
  );
  const padGeo = mergeGeometries([new THREE.BoxGeometry(2.2, 0.12, 0.56).translate(0, -SEAT - 0.06, -0.14), new THREE.BoxGeometry(2.2, 0.62, 0.09).rotateX(-0.17).translate(0, -SEAT + 0.34, -0.42)].map((g) => g.toNonIndexed()));
  // the safety bar, about its pivot on the hanger's top bar (down: over your lap, the footrest under your skis)
  const PIVOT = new THREE.Vector3(0, -SEAT + 0.68, -0.46);
  const barGeo = mergeGeometries(
    [
      ...[-1.08, 1.08].map((x) => new THREE.BoxGeometry(0.05, 0.05, 0.86).rotateX(Math.atan2(0.32, 0.78)).translate(x, -0.16, 0.39)),
      tube(0.035, 2.16, "x").translate(0, -0.32, 0.78),
      ...[-0.55, 0.55].map((x) => tube(0.03, 0.97).rotateX(-0.18).translate(x, -0.8, 0.86)),
      tube(0.035, 1.6, "x").translate(0, -1.28, 0.95),
    ].map((g) => g.toNonIndexed()),
  );
  const nChairs = liftViews.reduce((n, l) => n + l.L.chairs, 0), RIDERS = 16;
  const chairFrame = new THREE.InstancedMesh(frameGeo, steel, nChairs + RIDERS), chairPad = new THREE.InstancedMesh(padGeo, std("#ffffff", { roughness: 0.8 }), nChairs + RIDERS), chairBar = new THREE.InstancedMesh(barGeo, steel, nChairs + RIDERS);
  for (const [m, name] of [[chairFrame, "ski-chairs"], [chairPad, "ski-chair-pads"], [chairBar, "ski-chair-bars"]]) {
    m.name = name;
    m.frustumCulled = false;
    m.castShadow = true;
    group.add(m);
  }
  {
    let i = 0;
    for (const l of liftViews) for (let c = 0; c < l.L.chairs; c++) chairPad.setColorAt(i++, l.color);
    for (let r = 0; r < RIDERS; r++) chairPad.setColorAt(i++, liftViews[0]?.color ?? new THREE.Color("#c6f000"));
  }
  const cq = new THREE.Quaternion(), sw = new THREE.Quaternion(), bq = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), mb = new THREE.Matrix4();
  /** One chair at its grip (x, y, z), facing `face`, swung `swing` rad fore and aft, its bar `bar` of the way up (0..1). */
  function setChair(i, x, y, z, face, swing, bar) {
    cq.setFromAxisAngle(Y, face).multiply(sw.setFromAxisAngle(X, swing));
    m4.compose(v3.set(x, y, z), cq, s3.set(1, 1, 1));
    chairFrame.setMatrixAt(i, m4);
    chairPad.setMatrixAt(i, m4);
    bq.setFromAxisAngle(X, -1.85 * bar);
    mb.compose(pv.copy(PIVOT), bq, s3.set(1, 1, 1));
    chairBar.setMatrixAt(i, m4.multiply(mb));
  }
  let riders = [];
  const tint = new THREE.Color();
  const cp = {};
  function placeChairs(t, reduced) {
    let i = 0;
    for (const l of liftViews) {
      const L = l.L, gap = L.loopT / L.chairs;
      for (let c = 0; c < L.chairs; c++) {
        L.onLoop(L.sAtTime(t + c * gap), cp);
        setChair(i++, cp.x, cp.y, cp.z, cp.face, reduced ? 0 : Math.sin(t * 1.3 + c * 1.7) * 0.025, smoothK(cp.terminal));
      }
    }
    for (const r of riders.slice(0, RIDERS)) {
      if (r.color) chairPad.setColorAt(i, tint.set(r.color));
      setChair(i++, r.x, r.y, r.z, r.face, 0, r.bar ?? 0);
    }
    if (riders.length) chairPad.instanceColor.needsUpdate = true;
    for (const m of [chairFrame, chairPad, chairBar]) (m.count = i), (m.instanceMatrix.needsUpdate = true);
  }
  const smoothK = (k) => k * k * (3 - 2 * k);
  placeChairs(0, true);

  // --- the Sky Gondolas: the Send Town Sky Port by the Launchpad (a pylon carrying a deck of six bays 18 m up; in a
  // palace world, the palace's Ascension Deck) and a line from each bay to an area's Sky Dock. A line's cables climb from
  // its bay to a tall first tower just offshore, high enough that a cabin's floor clears every roof and tree under it,
  // then span the sea to the dock (another tower where a span would sag too low: over the sea or the mountains, never on
  // an island) -----------------------------------------------------------------------------------------------------------
  const SP = SKY_PORT;
  const lp = meta.placeToWorld("launchpad", 0, 0, 0);
  const sumGon = M.plaza.gondola;
  const toSummit = new THREE.Vector3(sumGon.x - lp.x, 0, sumGon.z - lp.z).normalize();
  // (skyPortOf: by the Launchpad, or on a palace's Ascension Deck, where a palace world's lines start high over its city:
  // no first tower there)
  const port = skyPortOf(meta.layout, sumGon), { deck, bayR, town } = port;
  const townStation = port; // (the map's mark, the Sky Port's own interaction)
  const topOf = (x, z) => Math.max(meta.colliders.ground(x, z, 1e4, 0.55, true), farOutXZ(x, z) ? groundAt(x, z) : -Infinity, 0);
  function farOutXZ(x, z) {
    const [cx, cz] = M.center;
    return (x - cx) ** 2 + (z - cz) ** 2 > 560 * 560;
  }
  const gondolas = GONDOLAS.map((G) => {
    const A = M.areas.find((a) => a.id === G.area), dk = A.spots.gondola;
    const d0 = Math.hypot(dk.x - port.x, dk.z - port.z);
    const bay = { x: port.x + ((dk.x - port.x) / d0) * bayR, z: port.z + ((dk.z - port.z) / d0) * bayR, y: port.y + SP.height };
    const dock = { x: dk.x, z: dk.z, y: dk.y + SP.dockRope };
    // (resort.js gondolaRope: over roofs and trees, towers off the islands; over the Send Sky Circuit with room for a car
    // flying off a crest, no tower on it)
    const { L, ux, uz, wx, wz, sup, ropeAt } = gondolaRope({ bay, dock, topAt: topOf, islandAt: (x, z) => Boolean(meta.layout.islandAt(x, z)), over: overTrack, high: Boolean(deck) });
    // its loop: out along +across from the bay to the dock, round the dock's wheel, back along −across, round the bay's
    const r = SP.gap, wheel = Math.PI * r, loopLen = 2 * L + 2 * wheel;
    const face = Math.atan2(ux, uz);
    function onLoop(sl, out = {}) {
      sl = ((sl % loopLen) + loopLen) % loopLen;
      if (sl < L || (sl >= L + wheel && sl < 2 * L + wheel)) {
        const outb = sl < L, h = outb ? sl : L - (sl - L - wheel), side = outb ? r : -r;
        out.x = bay.x + ux * h + wx * side;
        out.z = bay.z + uz * h + wz * side;
        out.y = ropeAt(h);
        out.face = outb ? face : face + Math.PI;
        out.out = outb;
        out.h = h;
        out.terminal = 1 - Math.min(1, Math.min(h, L - h) / SP.zone);
        return out;
      }
      const atDock = sl < 2 * L, f = (atDock ? sl - L : sl - 2 * L - wheel) / wheel, C = atDock ? dock : bay, ang = Math.PI * f, sg = atDock ? 1 : -1;
      out.x = C.x + (wx * r * Math.cos(ang) + ux * r * Math.sin(ang)) * sg;
      out.z = C.z + (wz * r * Math.cos(ang) + uz * r * Math.sin(ang)) * sg;
      out.y = C.y;
      out.face = (atDock ? face : face + Math.PI) + ang;
      out.out = false;
      out.h = atDock ? L : 0;
      out.terminal = 1;
      return out;
    }
    // its own line speed: the one that carries a cabin from one station to the other in gondolaRideTime (picking up out
    // of a station at SP.accel, easing into the next; slow round the wheels)
    const LP = {};
    const speedWith = (line, sl) => {
      const p = onLoop(sl, LP);
      if (p.terminal >= 1 && (p.h <= 0 || p.h >= L)) return SP.slow;
      return Math.min(line, Math.sqrt(SP.slow * SP.slow + 2 * SP.accel * Math.max(0, Math.min(p.h, L - p.h) - 2)));
    };
    const rideWith = (line) => {
      let t = 0;
      for (let sl = 2; sl < L - 2; sl += 1) t += 1 / speedWith(line, sl + 0.5);
      return t;
    };
    const rideT = gondolaRideTime(L);
    let lo = 1, hi = 80;
    for (let k = 0; k < 36; k++) {
      const m = (lo + hi) / 2;
      if (rideWith(m) > rideT) lo = m;
      else hi = m;
    }
    const line = (lo + hi) / 2, speedAt = (sl) => speedWith(line, sl);
    const ds = 1, steps = Math.ceil(loopLen / ds), time = new Float64Array(steps + 1);
    for (let i = 1; i <= steps; i++) time[i] = time[i - 1] + ds / speedAt((i - 0.5) * ds);
    const loopT = time[steps];
    const sAtTime = (tau) => {
      tau = ((tau % loopT) + loopT) % loopT;
      let lo = 0, hi = steps;
      while (lo < hi - 1) {
        const m = (lo + hi) >> 1;
        if (time[m] <= tau) lo = m;
        else hi = m;
      }
      return (lo + (tau - time[lo]) / (time[hi] - time[lo] || 1)) * ds;
    };
    return { ...G, dockName: G.dock, areaRef: A, bay, dock, L, ux, uz, wx, wz, sup, ropeAt, onLoop, speedAt, speed: line, rideT, sAtTime, loopLen, loopT, cabins: Math.max(4, Math.floor(loopLen / SP.spacing)), face, color3: new THREE.Color(G.color) };
  });
  // the Sky Port: a pylon in a glass lift, its deck and canopy, a bullwheel at each line's bay
  if (deck) {
    // (on the palace's Deck, a boarding gate in its railing for each line (the owner, 2026-12-07: "make entrances to the
    // gondolas in the railings on the ascension deck so users know they can enter the gondolas"): the palace leaves the
    // rail open there (resort.js deckGates, palace.js); here white posts with gilt caps either side of the way, a gilt arch
    // over it with a line of green light under it, a little balcony past the rail where the cabins sweep by round the
    // bay's wheel, the wheel hung from a beam out from the gate. Two draws for all six: the lit parts and the glowing
    // ones, painted per vertex)
    const solid = [], glows = [], GW = DECK_GATE.w, half = GW / 2 + 0.18, rr = deck.r - DECK_GATE.rail, y = deck.y, ph = 3.3;
    const PEARL = "#f6f3ec", GILT = "#f0cf7c", GREEN = "#9ee81f";
    for (const g of gondolas) {
      const ry = Math.atan2(g.ux, g.uz), top = g.bay.y + 2.2, out = deck.r + 0.45, deep = out - rr;
      const put = (geo, hex, list, along, across, yy) => list.push(tinted(geo.rotateY(ry).translate(deck.x + g.ux * along + g.wx * across, yy, deck.z + g.uz * along + g.wz * across), hex));
      for (const sd of [-1, 1]) {
        put(new THREE.CylinderGeometry(0.16, 0.2, ph, 10), PEARL, solid, rr, sd * half, y + ph / 2);
        put(new THREE.CylinderGeometry(0.26, 0.26, 0.18, 10), GILT, solid, rr, sd * half, y + ph + 0.09);
        put(new THREE.SphereGeometry(0.17, 8, 6), GILT, solid, rr, sd * half, y + ph + 0.34);
        // the balcony's side rails, out to the cabins
        put(new THREE.BoxGeometry(0.08, 0.08, deep), GILT, solid, rr + deep / 2, sd * half, y + 1.05);
        put(new THREE.CylinderGeometry(0.05, 0.05, 1.05, 6), PEARL, solid, out - 0.05, sd * half, y + 0.52);
      }
      put(new THREE.TorusGeometry(half, 0.09, 6, 24, Math.PI), GILT, solid, rr, 0, y + ph);
      put(new THREE.TorusGeometry(half - 0.16, 0.045, 4, 24, Math.PI), GREEN, glows, rr, 0, y + ph);
      // the balcony: a pearl slab past the rail, a gilt rail across its far end on little balusters
      put(new THREE.BoxGeometry(2 * half, 0.25, deep), PEARL, solid, rr + deep / 2, 0, y - 0.125);
      put(new THREE.BoxGeometry(2 * half, 0.08, 0.08), GILT, solid, out - 0.05, 0, y + 1.05);
      for (const k of [-0.6, 0, 0.6]) put(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 6), PEARL, solid, out - 0.05, k * half, y + 0.5);
      // the bay's wheel, hung from a beam out from the arch's crown
      const crown = y + ph + half, beam = bayR - rr;
      put(new THREE.CylinderGeometry(0.09, 0.09, top - crown, 6), PEARL, solid, rr, 0, (top + crown) / 2);
      put(new THREE.BoxGeometry(0.2, 0.2, beam), PEARL, solid, rr + beam / 2, 0, top);
      put(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 8), PEARL, solid, bayR, 0, g.bay.y + 1.1);
      put(new THREE.TorusGeometry(SP.gap, 0.09, 6, 24).rotateX(Math.PI / 2), g.color, glows, bayR, 0, g.bay.y + 0.05);
      put(new THREE.CylinderGeometry(0.45, 0.45, 0.24, 12), g.color, glows, bayR, 0, top + 0.12);
      // walking out onto the balcony: its floor, its far rail and sides (the palace's rail is open across the gate)
      const c = (along, across) => ({ x: deck.x + g.ux * along + g.wx * across, z: deck.z + g.uz * along + g.wz * across });
      meta.colliders.box({ ...c(rr + deep / 2, 0), ry, hw: half, hd: deep / 2, y0: y - 0.3, y1: y, walk: true, wall: false, tag: `ski:gate:${g.id}` });
      meta.colliders.box({ ...c(out - 0.05, 0), ry, hw: half + 0.1, hd: 0.12, y0: y, y1: y + 1.15, walk: false, wall: true, tag: `ski:gate:${g.id}` });
      for (const sd of [-1, 1]) meta.colliders.box({ ...c(rr + deep / 2, sd * half), ry, hw: 0.12, hd: deep / 2 + 0.1, y0: y, y1: y + 1.15, walk: false, wall: true, tag: `ski:gate:${g.id}` });
    }
    const gate = new THREE.Group();
    gate.add(new THREE.Mesh(mergeGeometries(solid), std("#ffffff", { vertexColors: true, roughness: 0.45, metalness: 0.25 })));
    gate.add(new THREE.Mesh(mergeGeometries(glows), new THREE.MeshBasicMaterial({ vertexColors: true })));
    gate.children.forEach((m, i) => (m.name = ["ski-deck-gates", "ski-deck-gates-glow"][i]));
    group.add(gate);
    streamBaked(gate, "ski-sky-port", 250, 2400, true);
    // "E to ride" glowing on the Deck's floor just inside each gate (one texture, one draw for all six)
    {
      const s = signMat([["🚡 E to ride", 70, GREEN]], { w: 384, h: 128, accent: GREEN, glow: 1.6 });
      const mats = gondolas.map((g) => {
        const ry = Math.atan2(g.ux, g.uz), along = rr - 1.5;
        return new THREE.PlaneGeometry(2.4, 0.8).rotateX(-Math.PI / 2).rotateY(ry + Math.PI).translate(deck.x + g.ux * along, y + 0.03, deck.z + g.uz * along);
      });
      const m = new THREE.Mesh(mergeGeometries(mats), s.mat);
      m.name = "ski-deck-gate-mats";
      m.renderOrder = 3;
      group.add(m);
    }
  } else {
    const props = new THREE.Group();
    // (a hub round the pylon, and out on an arm to each line's bay a loading platform just under a cabin's skirt, its
    // bullwheel hung over it under a canopy: the bays far enough apart that two lines' cabins never meet round them)
    const deckY = SP.height - SP.floor - 0.25, hub = 3.4, glassLift = std("#9fe0ff", { roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45 });
    props.add(cyl(steel, 1.1, 1.45, SP.height + 2.2, port.x, (SP.height + 2.2) / 2, port.z, 14));
    props.add(cyl(glassLift, 2.1, 2.1, deckY, port.x, deckY / 2, port.z, 18));
    props.add(cyl(concrete0, hub, hub, 0.5, port.x, deckY - 0.25, port.z, 24), cyl(white, hub + 0.6, hub + 0.6, 0.4, port.x, SP.height + 2.4, port.z, 24));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(hub + 0.6, 0.12, 6, 32), gonColor);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(port.x, SP.height + 2.2, port.z);
    props.add(ring);
    for (const g of gondolas) {
      const lineMat = std(glowColor(g.color), { emissive: glowColor(g.color), emissiveIntensity: 0.45 }), ry = Math.atan2(g.ux, g.uz);
      const across = 2 * (SP.gap + SP.cabin.reach) + 0.8, deep = 2 * SP.cabin.d + 1.2, arm = bayR - hub, mx = port.x + g.ux * (hub + arm / 2), mz = port.z + g.uz * (hub + arm / 2);
      const w = new THREE.Mesh(new THREE.TorusGeometry(SP.gap, 0.09, 6, 24), lineMat);
      w.rotation.x = Math.PI / 2;
      w.position.set(g.bay.x, g.bay.y + 0.05, g.bay.z);
      props.add(w, cyl(steel, 0.2, 0.2, 2.2, g.bay.x, g.bay.y + 1.1, g.bay.z, 8));
      props.add(box(concrete0, 1.6, 0.45, arm, mx, deckY - 0.25, mz, ry), box(steel, 0.5, 0.4, arm + hub, port.x + g.ux * ((hub + arm) / 2), SP.height + 2.3, port.z + g.uz * ((hub + arm) / 2), ry));
      props.add(box(concrete0, across, 0.45, deep, g.bay.x - g.ux * (deep / 2 - SP.gap), deckY - 0.25, g.bay.z - g.uz * (deep / 2 - SP.gap), ry));
      props.add(box(white, across + 0.4, 0.3, deep + 0.4, g.bay.x - g.ux * (deep / 2 - SP.gap), SP.height + 2.5, g.bay.z - g.uz * (deep / 2 - SP.gap), ry), box(lineMat, across + 0.5, 0.12, deep + 0.5, g.bay.x - g.ux * (deep / 2 - SP.gap), SP.height + 2.3, g.bay.z - g.uz * (deep / 2 - SP.gap), ry));
    }
    const portBaked = bake(props, "ski-sky-port");
    group.add(portBaked);
    streamBaked(portBaked, "ski-sky-port", 250, 2400, true);
    addPost(port.x, port.z, 2.2, -1, deckY);
  }
  // each area's Sky Dock: a bullwheel under a canopy in the line's colour, a loading deck at a cabin's floor
  for (const g of gondolas) {
    await breath();
    const props = new THREE.Group();
    const d = g.dock, gy = d.y - SP.dockRope, lineMat = std(g.color, { emissive: g.color, emissiveIntensity: 0.4 });
    const grp = new THREE.Group();
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(SP.gap, 0.1, 6, 24), lineMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.y = SP.dockRope + 0.05;
    grp.add(wheel, cyl(steel, 0.3, 0.38, SP.dockRope + 1.8, 0, (SP.dockRope + 1.8) / 2, 0));
    // (sized round a cabin swinging round its wheel: its posts clear of it, its loading deck just under a cabin's skirt)
    const hx = SP.gap + SP.cabin.reach + 0.6, hz = SP.gap + SP.cabin.d + 0.6;
    grp.add(box(lineMat, 2 * hx + 0.6, 0.45, 2 * hz + 0.8, 0, SP.dockRope + 1.6, 0), box(dark, 2 * hx + 0.4, 0.25, 2 * hz + 0.6, 0, SP.dockRope + 1.92, 0), box(white, 2 * hx + 0.5, 0.14, 2 * hz + 0.7, 0, SP.dockRope + 2.1, 0));
    for (const [lx, lz] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) grp.add(cyl(steel, 0.15, 0.15, SP.dockRope + 1.6, lx, (SP.dockRope + 1.6) / 2, lz, 6));
    const floorY = SP.dockRope - SP.floor - 0.22;
    grp.add(box(concrete0, 2 * (SP.gap + SP.cabin.reach), floorY, 4.4, 0, floorY / 2, -0.6));
    grp.position.set(d.x, gy, d.z);
    grp.rotation.y = g.face; // its +z toward the sea: the line comes in from that way
    props.add(grp);
    const dockBaked = bake(props, `ski-dock-${g.id}`);
    group.add(dockBaked);
    streamBaked(dockBaked, `ski-dock:${g.id}`, 250, 2400, true);
    const c = Math.cos(g.face), sn = Math.sin(g.face), w = (lx, lz) => [d.x + lx * c + lz * sn, d.z - lx * sn + lz * c];
    addPost(d.x, d.z, 0.4, gy - 1, d.y + 1.8);
    for (const [lx, lz] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) addPost(...w(lx, lz), 0.18, gy - 1, d.y + 1.6);
    addWalls(...w(0, -0.6), g.face, SP.gap + SP.cabin.reach, 2.2, gy - 1, gy + floorY, "hut");
    // its name over the plaza side (where you walk up to it; the line comes in from the sea side)
    const s = signMat([[`🚡 ${g.name.toUpperCase()}`, 52, g.color], [`${g.dock} · down to ${town.name}`, 30]], { w: 640, h: 192, accent: g.color });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.5), s.mat);
    const [px, pz] = w(0, hz + 0.7);
    panel.position.set(px, d.y + 2.6, pz);
    panel.rotation.y = g.face;
    const back = panel.clone();
    back.rotation.y = g.face + Math.PI;
    viewOf.get(g.areaRef).signs.add(panel, back);
    const [ix, iz] = w(0, hz - 0.8);
    kiosks.push({ area: g.areaRef, line: g, x: ix, z: iz, y: gy });
  }
  // the towers (lattice-grey, taller than the chairlifts'): footing, shaft, a crossarm with sheave trains at each cable
  {
    const tw = gondolas.flatMap((g) => g.sup.filter((p) => p.tower).map((p) => ({ x: g.bay.x + g.ux * p.h, z: g.bay.z + g.uz * p.h, y: p.y, ry: g.face })));
    for (const t of tw) t.g = Math.max(-4, topOf(t.x, t.z) > 0.5 ? topOf(t.x, t.z) : -4); // (out of the sea: from its floor)
    const head = mergeGeometries(
      [new THREE.BoxGeometry(SP.gap * 2 + 1.4, 0.36, 0.42).translate(0, -0.7, 0), ...[-1, 1].flatMap((sd) => [new THREE.BoxGeometry(0.14, 0.14, 1.8).translate(sd * SP.gap, -0.4, 0), ...[-0.6, -0.2, 0.2, 0.6].map((z) => new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10).rotateZ(Math.PI / 2).translate(sd * SP.gap, -0.2, z))])].map((x) => x.toNonIndexed()),
    );
    const shaftM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.7, 1, 8).translate(0, 0.5, 0), steel, tw.length), headM = new THREE.InstancedMesh(head, steel, tw.length);
    tw.forEach((t, i) => {
      q.setFromAxisAngle(v3.set(0, 1, 0), t.ry);
      shaftM.setMatrixAt(i, m4.compose(v3.set(t.x, t.g, t.z), q, s3.set(1, t.y - 0.7 - t.g, 1)));
      headM.setMatrixAt(i, m4.compose(v3.set(t.x, t.y, t.z), q, s3.set(1, 1, 1)));
      if (t.g > 0) addPost(t.x, t.z, 0.75, t.g - 1, t.y - 0.7);
    });
    for (const [mm, name] of [[shaftM, "ski-gondola-towers"], [headM, "ski-gondola-heads"]]) (mm.name = name), (mm.castShadow = true), mm.computeBoundingSphere(), group.add(mm);
  }
  // the cables: each line's loop, one tube
  {
    const ropes = [], pt = {};
    for (const g of gondolas) {
      const pts = [];
      await breath();
      for (let sl = 0; sl < g.loopLen; sl += 2.5) (g.onLoop(sl, pt), pts.push(new THREE.Vector3(pt.x, pt.y, pt.z)));
      ropes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), pts.length, 0.05, 5, true));
    }
    const rope = new THREE.Mesh(mergeGeometries(ropes), std("#3d4048", { metalness: 0.7, roughness: 0.35 }));
    rope.name = "ski-gondola-ropes";
    group.add(rope);
  }
  // the cabins (cabin.js: a rounded pod with curved glass, doors, benches, a palace crown and a scrolled hanger; a
  // Sendling in every piece it wears fits inside): the origin is the grip on the cable, +z the way it goes. Riders'
  // cabins too (you, and others riding)
  const { frame: cabinFrame, glass: cabinGlass, stripe: cabinStripe } = cabinGeometries();
  const nCab = gondolas.reduce((n, g) => n + g.cabins, 0), CAB_RIDERS = 16;
  const cabF = new THREE.InstancedMesh(cabinFrame, std("#ffffff", { roughness: 0.45, metalness: 0.08, vertexColors: true, emissive: "#2b2620", emissiveIntensity: 0.6 }), nCab + CAB_RIDERS); // (a little lit from within: its inside reads)
  const cabG = new THREE.InstancedMesh(cabinGlass, std("#9fe0ff", { roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }), nCab + CAB_RIDERS);
  const cabS = new THREE.InstancedMesh(cabinStripe, std("#ffffff", { emissive: "#ffffff", emissiveIntensity: 0.25 }), nCab + CAB_RIDERS);
  for (const [mm, name] of [[cabF, "ski-cabins"], [cabG, "ski-cabin-glass"], [cabS, "ski-cabin-stripes"]]) (mm.name = name), (mm.frustumCulled = false), group.add(mm);
  cabF.castShadow = true;
  {
    let i = 0;
    for (const g of gondolas) for (let c = 0; c < g.cabins; c++) cabS.setColorAt(i++, g.color3);
    for (let r = 0; r < CAB_RIDERS; r++) cabS.setColorAt(i++, gondolas[0].color3);
  }
  let cabRiders = [];
  const gp = {};
  function setCabin(i, x, y, z, face, swing, scale = 1) {
    q.setFromAxisAngle(v3.set(0, 1, 0), face).multiply(cq2.setFromAxisAngle(v3b.set(1, 0, 0), swing));
    m4.compose(v3.set(x, y, z), q, s3.set(scale, scale, scale));
    cabF.setMatrixAt(i, m4);
    cabG.setMatrixAt(i, m4);
    cabS.setMatrixAt(i, m4);
  }
  const cq2 = new THREE.Quaternion(), v3b = new THREE.Vector3();
  // (an empty cabin a rider's cabin has caught up with isn't drawn: two cabins in one place, or touching, all the way up
  // the line)
  const NEAR2 = (2 * SP.cabin.d + 0.6) ** 2;
  const riderIn = (x, y, z) => cabRiders.some((r) => (r.x - x) ** 2 + (r.y - y) ** 2 + (r.z - z) ** 2 < NEAR2);
  function placeCabins(t, reduced) {
    let i = 0;
    for (const g of gondolas) {
      const gap = g.loopT / g.cabins;
      for (let c = 0; c < g.cabins; c++) {
        g.onLoop(g.sAtTime(t + c * gap), gp);
        setCabin(i++, gp.x, gp.y, gp.z, gp.face, reduced ? 0 : Math.sin(t * 0.9 + c * 2.1) * 0.02, cabRiders.length && riderIn(gp.x, gp.y, gp.z) ? 0 : 1);
      }
    }
    for (const r of cabRiders.slice(0, CAB_RIDERS)) {
      if (r.color) cabS.setColorAt(i, tint.set(r.color));
      setCabin(i++, r.x, r.y, r.z, r.face, r.swing ?? 0);
    }
    if (cabRiders.length) cabS.instanceColor.needsUpdate = true;
    for (const mm of [cabF, cabG, cabS]) (mm.count = i), (mm.instanceMatrix.needsUpdate = true);
  }
  placeCabins(0, true);
  const townSigns = new THREE.Group();
  if (deck)
    // (on the Deck: over each gate's arch, where it goes, facing in across the Deck)
    for (const g of gondolas) {
      const s = signMat([["🚡 SKY GONDOLA", 50, "#9ee81f"], [`to ${g.areaRef.name} · ${g.name}`, 28]], { w: 640, h: 192, accent: "#9ee81f" });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.9), s.mat), along = deck.r - DECK_GATE.rail - 0.05;
      p.position.set(deck.x + g.ux * along, deck.y + 3.3 + DECK_GATE.w / 2 + 0.18 + 0.75, deck.z + g.uz * along);
      p.rotation.y = Math.atan2(-g.ux, -g.uz);
      townSigns.add(p);
    }
  else {
    const s = signMat([[`🚡 ${town.port.toUpperCase()}`, 54, "#00e5ff"], ["six gondolas to the ski mountains · E", 28]], { w: 640, h: 192, accent: "#00e5ff" });
    for (const k of [0, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.5), s.mat);
      const a = Math.atan2(toSummit.x, toSummit.z) + Math.PI * (k + 0.5);
      p.position.set(port.x + Math.sin(a) * 2.25, 3.4, port.z + Math.cos(a) * 2.25);
      p.rotation.y = a;
      townSigns.add(p);
    }
  }
  group.add(townSigns);

  // a shadow blob under you on the snow (the snow's shader doesn't take the shadow map)
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.75, 20), new THREE.MeshBasicMaterial({ color: "#141a12", transparent: true, opacity: 0.35, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.renderOrder = 2;
  group.add(blob);
  const nrm = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const groundNormal = (x, z) => {
    const e = 0.5, hx = groundAt(x + e, z) - groundAt(x - e, z), hz = groundAt(x, z + e) - groundAt(x, z - e);
    return nrm.set(-hx, 2 * e, -hz).normalize();
  };
  lod(meta.player.pos.x, meta.player.pos.z);
  // (the casters only out on the mountains, the small parts only near an area: update)
  const casters = [], smallParts = [];
  let castersOn = true, smallShown = true;
  for (const name of ["ski-stakes", "ski-chairs", "ski-chair-pads", "ski-chair-bars", "ski-tower-feet", "ski-lamp-lenses"]) {
    const m = group.getObjectByName(name);
    if (m) smallParts.push(m);
  }
  for (const V of views) group.getObjectByName(`ski-props-${V.A.id}`)?.traverse((o) => o.isMesh && o.castShadow && casters.push(o));
  for (const H of houses) H.grp.traverse((o) => o.isMesh && o.castShadow && casters.push(o));
  for (const name of ["ski-tower-feet", "ski-towers", "ski-tower-heads", "ski-chairs", "ski-chair-pads", "ski-chair-bars", "ski-lamp-poles"]) {
    const m = group.getObjectByName(name);
    if (m?.castShadow) casters.push(m);
  }

  return {
    group,
    treeAt,
    snowAt,
    groundAt,
    lodgeDoor,
    lodges,
    huts,
    houses,
    kiosks,
    townStation,
    town,
    hutRy,
    forest,
    lamps,
    /** The quality tier changed: the fine snow near you is rebuilt for it. */
    setTier(t) {
      const tt = [1, 2, 3].includes(t) ? t : 3;
      if (tt === tier) return;
      tier = tt;
      const p = meta.player.pos;
      lod(p.x, p.z); // (rebuilt in idle time: the old meshes stay till the new ones are in)
    },
    /** Before a warp to (x, z): that area's fine snow, now (the warp's flash covers the wait). */
    prepare(x, z) {
      lod(x, z, Infinity);
    },
    /** The Sky Gondolas: [{ id, name, area, color, dock, bay, L, onLoop(s), speedAt(s), ropeAt(h) … }]. */
    gondolas,
    /** The cabins that carry riders (you and others in a Sky Gondola): [{ x, y, z (the grip), face, color }]. */
    setCabinRiders(list) {
      cabRiders = list;
    },
    /** The chairs that carry riders (you and other skiers on a lift): [{ x, y, z (the grip), face, bar }]. */
    setRiders(list) {
      riders = list;
    },
    /** The day's best on Send Summit's board: lines of text. */
    /** The signs nobody could read from the islands, lettered in short steps. */
    async letter() {
      for (const l of blank.splice(0)) l(), await breath();
    },
    setBoard(lines) {
      const { cv, tex } = boardSign;
      boardSign.letter();
      const g = cv.getContext("2d");
      g.fillStyle = "#141a12";
      g.fillRect(12, 110, cv.width - 24, cv.height - 122);
      g.textAlign = "left";
      g.font = "700 30px system-ui, sans-serif";
      lines.slice(0, 7).forEach((l, i) => {
        g.fillStyle = i === 0 ? "#c6f000" : "#f4ecff";
        g.fillText(l, 30, 140 + i * 44, cv.width - 60);
      });
      tex.needsUpdate = true;
    },
    stats: () => ({ areas: views.map((V) => `${V.A.id}:${V.state}${V.job ? "+" : ""}`), forest: forest?.stats() ?? null, lamps: lamps.stats() }),
    /** Every frame: the snow's detail where you are, the forest's, the chairs and cabins, the blob under you. */
    update(dt, t, reduced, player, onMtn, camera) {
      lod(player.pos.x, player.pos.z);
      // the mountains' own shadow casters (the lifts, their chairs and props, the lamp poles: instanced or baked across a
      // whole area, so their bounds always meet the shadow map's box) cast only when you're out by the mountains; from the
      // islands their shadows can't reach the box round you
      const out = Math.hypot(player.pos.x - (M.center?.[0] ?? 0), player.pos.z - (M.center?.[1] ?? 0)) > 540;
      if (out !== castersOn) {
        castersOn = out;
        for (const m of casters) m.castShadow = out;
      }
      // the small parts every area shares one instanced draw of (the chairs, the stakes, the towers' feet, the lamps'
      // lenses): a few pixels from the islands, drawn once you're within 400 m of an area's snow (the towers, the
      // ropes, the lamps' glare and beams carry the view from further)
      let dMin = Infinity;
      for (const V of views) dMin = Math.min(dMin, V.dist ?? Infinity);
      const smallOn = dMin < 400;
      if (smallOn !== smallShown) {
        smallShown = smallOn;
        for (const m of smallParts) m.visible = smallOn;
      }
      for (const V of views) V.signs.visible = V.near;
      townSigns.visible = !onMtn;
      if (camera) forest?.update(camera, tier), forest?.camera(camera);
      lamps.update(dt, t, meta.daynight?.state?.night ?? U.uNight?.value ?? 0, camera, tier, reduced);
      const tt = reduced ? 0 : t;
      if (smallShown) placeChairs(tt, reduced); // (they're one of the small parts: placed while they're to be seen)
      placeCabins(tt, reduced);
      blob.visible = onMtn;
      if (onMtn) {
        const g = groundAt(player.pos.x, player.pos.z);
        blob.position.set(player.pos.x, g + 0.06, player.pos.z);
        blob.quaternion.setFromUnitVectors(up, groundNormal(player.pos.x, player.pos.z));
        blob.rotateX(-Math.PI / 2);
        const hgt = Math.max(0, player.pos.y - g);
        blob.material.opacity = 0.35 * Math.max(0, 1 - hgt / 14);
        blob.scale.setScalar(1 + hgt * 0.05);
      }
    },
    dispose() {
      forest?.dispose();
      lamps.dispose();
      group.removeFromParent();
      group.traverse((o) => o.geometry?.dispose?.());
    },
  };
}
