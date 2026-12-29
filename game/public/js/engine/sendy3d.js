// sendy3d.js: the real-time 3D Sendy (WebGL2, zero dependencies).
//
// Loads the mascot's glTF 2.0 binary (models/Sendy.glb), plays its baked Idle
// clip and layers procedural reactions on the named rig nodes (see
// ~/Desktop/Sendy3D/README.md: Sendy, Sendy_Body, Sendy_Flame, Sendy_Eye_*,
// Sendy_Pupil_*, Sendy_Brow_*, Sendy_Shoulder_*). Y-up, facing +Z.
//
//   const sendy = createSendy3D(canvas, { turntable: false });
//   await sendy.ready;          // resolves on the first frame (or the fallback)
//   sendy.react("cheer");       // bounce | spin | boost | nod | shake | cheer | land | flip | dance | lift
//   sendy.camera(yaw, pitch, zoom); // moves the camera around him (a cut scene's orbit, tilt and push-in)
//   sendy.lookAt(nx, ny);       // -1..1, x right, y down (like clientX/clientY)
//
// Rendering: forward PBR-lite (GGX specular, a warm key, a cool fill, a
// diamond-blue and a green rim, hemisphere ambient, a studio softbox in the
// reflections, a point light from the flame), MSAA via the default
// framebuffer, AgX tone mapping straight to display-encoded output on a
// premultiplied transparent canvas. Every GPU buffer is built once; the frame
// loop creates no objects, arrays, closures or strings (state lives in typed
// arrays and uniforms upload from them).
//
// Without WebGL2, or if the model fails to load, /img/sendy.png is drawn into
// the same canvas and every method becomes a no-op (controller.fallback).

const TAU = Math.PI * 2;

const DEFAULT_SRC = "/models/Sendy.glb";
const DEFAULT_FALLBACK = "/img/sendy.png";

// Procedural reactions: name, duration (s).
const REACT_KINDS = ["bounce", "spin", "boost", "nod", "shake", "cheer", "land", "flip", "dance", "lift"];
const REACT_DUR = [0.8, 1.0, 1.1, 0.85, 0.9, 1.25, 1.0, 1.15, 1.6, 1.8];
const MAX_REACTS = 6;

// Reaction accumulator slots.
const A_LIFT = 0, A_YAW = 1, A_PITCH = 2, A_ROLL = 3, A_SQUASH = 4, A_FLAME = 5, A_ARMS = 6, A_BROWY = 7, A_BROWT = 8;
const A_COUNT = 9;

// Per-frame scalar state slots (see createSendy3D).
const S_CLIP = 0, S_BLEND = 1, S_LOOK_TX = 2, S_LOOK_TY = 3, S_LOOK_X = 4, S_LOOK_Y = 5, S_EYE_X = 6, S_EYE_Y = 7;
const S_TT_YAW = 8, S_TT_VEL = 9, S_THRUST = 10, S_LAST_T = 11, S_POSE_T = 12, S_DT = 13, S_COUNT = 14;

// Light rig colours (linear, intensity folded in): key, fill, diamond rim
// (#9fe0ff), green rim (#c6f000), sky, ground, softbox, flame.
const LIGHT = new Float32Array([
  3.5, 3.38, 3.15,
  0.62, 0.7, 0.82,
  0.346 * 2.4, 0.745 * 2.4, 2.4,
  0.565 * 1.5, 0.871 * 1.5, 0.0,
  0.5, 0.56, 0.66,
  0.22, 0.25, 0.15,
  3.2, 3.1, 2.9,
  1.0, 0.62, 0.2,
]);

const STATIC_TIME = 0.5; // Idle time used for the reduced-motion still (eyes open)
const STATIC_YAW = -0.36; // a gentle three-quarter turn for the still
const TURNTABLE_SPEED = TAU / 8; // the asset's own turntable is 8 s per turn

// --------------------------------------------------------------------------
// Feature test

let supportCache = null;

/** True when this browser can create a WebGL2 context. */
export function sendy3dSupported() {
  if (supportCache !== null) return supportCache;
  let ok = false;
  try {
    if (typeof document !== "undefined" && typeof WebGL2RenderingContext !== "undefined") {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2");
      ok = !!gl;
      if (gl) {
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    }
  } catch {
    ok = false;
  }
  supportCache = ok;
  return ok;
}

// --------------------------------------------------------------------------
// Small math kit. Matrices are column-major Float32Arrays addressed by offset
// so per-node data lives in one flat array and nothing is allocated per frame.

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
function smooth(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Smooth 0 → 1 → 0: rises over a..b, falls over b..c. */
function bump(x, a, b, c) {
  return smooth(a, b, x) * (1 - smooth(b, c, x));
}
function inOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) * (-2 * t + 2) * (-2 * t + 2)) / 2;
}
/** Frame-rate independent exponential approach factor. */
function approach(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

/** m[mo..] = matrix from TRS packed at p[po..] as [tx ty tz qx qy qz qw sx sy sz]. */
function composeTRS(m, mo, p, po) {
  const x = p[po + 3], y = p[po + 4], z = p[po + 5], w = p[po + 6];
  const sx = p[po + 7], sy = p[po + 8], sz = p[po + 9];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  m[mo] = (1 - (yy + zz)) * sx;
  m[mo + 1] = (xy + wz) * sx;
  m[mo + 2] = (xz - wy) * sx;
  m[mo + 3] = 0;
  m[mo + 4] = (xy - wz) * sy;
  m[mo + 5] = (1 - (xx + zz)) * sy;
  m[mo + 6] = (yz + wx) * sy;
  m[mo + 7] = 0;
  m[mo + 8] = (xz + wy) * sz;
  m[mo + 9] = (yz - wx) * sz;
  m[mo + 10] = (1 - (xx + yy)) * sz;
  m[mo + 11] = 0;
  m[mo + 12] = p[po];
  m[mo + 13] = p[po + 1];
  m[mo + 14] = p[po + 2];
  m[mo + 15] = 1;
}

/** o[oo..] = a[ao..] × b[bo..] (o must not alias a or b at the same offset). */
function mul4(o, oo, a, ao, b, bo) {
  const a00 = a[ao], a01 = a[ao + 1], a02 = a[ao + 2], a03 = a[ao + 3];
  const a10 = a[ao + 4], a11 = a[ao + 5], a12 = a[ao + 6], a13 = a[ao + 7];
  const a20 = a[ao + 8], a21 = a[ao + 9], a22 = a[ao + 10], a23 = a[ao + 11];
  const a30 = a[ao + 12], a31 = a[ao + 13], a32 = a[ao + 14], a33 = a[ao + 15];
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4], b1 = b[bo + c * 4 + 1], b2 = b[bo + c * 4 + 2], b3 = b[bo + c * 4 + 3];
    o[oo + c * 4] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    o[oo + c * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    o[oo + c * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    o[oo + c * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
}

/** out (mat3) = normal matrix of m[mo..] (inverse-transpose of the 3×3, up to a positive scale).
 *  Returns true when the transform mirrors (negative determinant). */
function normalMat3(out, m, mo) {
  const a00 = m[mo], a01 = m[mo + 1], a02 = m[mo + 2];
  const a10 = m[mo + 4], a11 = m[mo + 5], a12 = m[mo + 6];
  const a20 = m[mo + 8], a21 = m[mo + 9], a22 = m[mo + 10];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  const det = a00 * b01 + a01 * b11 + a02 * b21;
  const s = det < 0 ? -1 : 1; // the shader normalises, so the sign is all that matters
  out[0] = b01 * s;
  out[1] = (-a22 * a01 + a02 * a21) * s;
  out[2] = (a12 * a01 - a02 * a11) * s;
  out[3] = b11 * s;
  out[4] = (a22 * a00 - a02 * a20) * s;
  out[5] = (-a12 * a00 + a02 * a10) * s;
  out[6] = b21 * s;
  out[7] = (-a21 * a00 + a01 * a20) * s;
  out[8] = (a11 * a00 - a01 * a10) * s;
  // transpose in place → inverse-transpose
  let t = out[1]; out[1] = out[3]; out[3] = t;
  t = out[2]; out[2] = out[6]; out[6] = t;
  t = out[5]; out[5] = out[7]; out[7] = t;
  return det < 0;
}

/** p[po+3..6] = (ax,ay,az,aw) × p[po+3..6]: pre-rotate a node's local rotation. */
function premulQuat(p, po, ax, ay, az, aw) {
  const bx = p[po + 3], by = p[po + 4], bz = p[po + 5], bw = p[po + 6];
  p[po + 3] = aw * bx + ax * bw + ay * bz - az * by;
  p[po + 4] = aw * by - ax * bz + ay * bw + az * bx;
  p[po + 5] = aw * bz + ax * by - ay * bx + az * bw;
  p[po + 6] = aw * bw - ax * bx - ay * by - az * bz;
}

/** Rotate the vector p[po..po+2] in place by the quaternion (qx,qy,qz,qw). */
function rotateVec(p, po, qx, qy, qz, qw) {
  const vx = p[po], vy = p[po + 1], vz = p[po + 2];
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  p[po] = vx + qw * tx + (qy * tz - qz * ty);
  p[po + 1] = vy + qw * ty + (qz * tx - qx * tz);
  p[po + 2] = vz + qw * tz + (qx * ty - qy * tx);
}

/** Shortest-arc slerp of quaternions a[ai..] → b[bi..] into o[oi..]. */
function slerp(o, oi, a, ai, b, bi, t) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  let bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let k0, k1;
  if (cos > 0.9995) {
    k0 = 1 - t;
    k1 = t;
  } else {
    const th = Math.acos(cos), s = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / s;
    k1 = Math.sin(t * th) / s;
  }
  let x = ax * k0 + bx * k1, y = ay * k0 + by * k1, z = az * k0 + bz * k1, w = aw * k0 + bw * k1;
  const n = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  o[oi] = x * n; o[oi + 1] = y * n; o[oi + 2] = z * n; o[oi + 3] = w * n;
}

/** Decompose a column-major 4×4 (no shear) into TRS at out[oo..]. */
function decompose(m, out, oo) {
  out[oo] = m[12]; out[oo + 1] = m[13]; out[oo + 2] = m[14];
  let sx = Math.hypot(m[0], m[1], m[2]);
  const sy = Math.hypot(m[4], m[5], m[6]);
  const sz = Math.hypot(m[8], m[9], m[10]);
  const det = m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
  if (det < 0) sx = -sx;
  const r00 = m[0] / sx, r01 = m[1] / sx, r02 = m[2] / sx;
  const r10 = m[4] / sy, r11 = m[5] / sy, r12 = m[6] / sy;
  const r20 = m[8] / sz, r21 = m[9] / sz, r22 = m[10] / sz;
  // rotation matrix (column-major r[col][row]) → quaternion
  const tr = r00 + r11 + r22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (r12 - r21) / s; y = (r20 - r02) / s; z = (r01 - r10) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
    w = (r12 - r21) / s; x = 0.25 * s; y = (r10 + r01) / s; z = (r20 + r02) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
    w = (r20 - r02) / s; x = (r10 + r01) / s; y = 0.25 * s; z = (r21 + r12) / s;
  } else {
    const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
    w = (r01 - r10) / s; x = (r20 + r02) / s; y = (r21 + r12) / s; z = 0.25 * s;
  }
  out[oo + 3] = x; out[oo + 4] = y; out[oo + 5] = z; out[oo + 6] = w;
  out[oo + 7] = sx; out[oo + 8] = sy; out[oo + 9] = sz;
}

/** "#rgb" | "#rrggbb" | [r,g,b(,a)] in sRGB 0..1 → [r,g,b,a] sRGB, or null for transparent. */
function parseBackground(bg) {
  if (bg == null || bg === "transparent") return null;
  if (Array.isArray(bg)) return [bg[0] ?? 0, bg[1] ?? 0, bg[2] ?? 0, bg[3] ?? 1];
  if (typeof bg === "string") {
    let h = bg.trim().replace(/^#/, "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (/^[0-9a-f]{6}$/i.test(h)) {
      const n = parseInt(h, 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
    }
  }
  return null;
}

// --------------------------------------------------------------------------
// glTF 2.0 binary loader

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
// Extensions this loader understands well enough to honour "extensionsRequired".
const SUPPORTED_EXTENSIONS = new Set(["KHR_materials_emissive_strength", "KHR_materials_unlit", "KHR_mesh_quantization"]);

function parseGLB(ab) {
  if (ab.byteLength < 20) throw new Error("GLB: file too small");
  const dv = new DataView(ab);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error("GLB: bad magic");
  const version = dv.getUint32(4, true);
  if (version !== 2) throw new Error(`GLB: version ${version} is not 2`);
  const length = Math.min(dv.getUint32(8, true), ab.byteLength);
  let off = 12, json = null, bin = null;
  while (off + 8 <= length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const start = off + 8;
    if (start + len > length) throw new Error("GLB: chunk overruns the file");
    if (type === CHUNK_JSON && !json) json = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, start, len)));
    else if (type === CHUNK_BIN && !bin) bin = new Uint8Array(ab, start, len);
    off = start + ((len + 3) & ~3);
  }
  if (!json) throw new Error("GLB: no JSON chunk");
  return { json, bin };
}

async function resolveBuffers(json, bin, baseUrl, signal) {
  const list = json.buffers || [];
  const out = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.uri === undefined) {
      if (!bin) throw new Error("glTF: buffer without uri and no BIN chunk");
      out[i] = bin;
    } else if (b.uri.startsWith("data:")) {
      const comma = b.uri.indexOf(",");
      const raw = atob(b.uri.slice(comma + 1));
      const u8 = new Uint8Array(raw.length);
      for (let k = 0; k < raw.length; k++) u8[k] = raw.charCodeAt(k);
      out[i] = u8;
    } else {
      const res = await fetch(new URL(b.uri, baseUrl), { signal });
      if (!res.ok) throw new Error(`glTF: buffer ${b.uri} → HTTP ${res.status}`);
      out[i] = new Uint8Array(await res.arrayBuffer());
    }
  }
  return out;
}

/** Reads an accessor into a tightly packed typed array (strides, sparse, normalisation). */
function readAccessor(json, buffers, index, asFloat) {
  const a = json.accessors[index];
  if (!a) throw new Error(`glTF: accessor ${index} missing`);
  const n = COMPONENTS[a.type];
  const T = COMPONENT_ARRAYS[a.componentType];
  if (!n || !T) throw new Error(`glTF: accessor ${index} has an unknown type`);
  const count = a.count;
  let data = new T(count * n);
  if (a.bufferView !== undefined) {
    const bv = json.bufferViews[a.bufferView];
    const buf = buffers[bv.buffer];
    const rowBytes = n * T.BYTES_PER_ELEMENT;
    const stride = bv.byteStride || rowBytes;
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const need = start + (count - 1) * stride + rowBytes;
    if (count > 0 && need > (bv.byteOffset || 0) + bv.byteLength) throw new Error(`glTF: accessor ${index} overruns its bufferView`);
    const dst = new Uint8Array(data.buffer);
    if (stride === rowBytes) {
      dst.set(buf.subarray(start, start + count * rowBytes));
    } else {
      for (let i = 0; i < count; i++) {
        const s = start + i * stride;
        for (let k = 0; k < rowBytes; k++) dst[i * rowBytes + k] = buf[s + k];
      }
    }
  }
  if (a.sparse) {
    const sp = a.sparse;
    const ibv = json.bufferViews[sp.indices.bufferView];
    const vbv = json.bufferViews[sp.values.bufferView];
    const IT = COMPONENT_ARRAYS[sp.indices.componentType];
    const ib = buffers[ibv.buffer], vb = buffers[vbv.buffer];
    const iStart = (ibv.byteOffset || 0) + (sp.indices.byteOffset || 0);
    const vStart = (vbv.byteOffset || 0) + (sp.values.byteOffset || 0);
    const idx = new IT(sp.count);
    new Uint8Array(idx.buffer).set(ib.subarray(iStart, iStart + sp.count * IT.BYTES_PER_ELEMENT));
    const vals = new T(sp.count * n);
    new Uint8Array(vals.buffer).set(vb.subarray(vStart, vStart + sp.count * n * T.BYTES_PER_ELEMENT));
    for (let i = 0; i < sp.count; i++) for (let k = 0; k < n; k++) data[idx[i] * n + k] = vals[i * n + k];
  }
  if (asFloat && T !== Float32Array) {
    const f = new Float32Array(data.length);
    if (a.normalized) {
      const div = T === Int8Array ? 127 : T === Uint8Array ? 255 : T === Int16Array ? 32767 : T === Uint16Array ? 65535 : 4294967295;
      for (let i = 0; i < data.length; i++) f[i] = Math.max(data[i] / div, -1);
    } else {
      for (let i = 0; i < data.length; i++) f[i] = data[i];
    }
    data = f;
  }
  return { data, count, n, min: a.min, max: a.max };
}

function readMaterial(m) {
  const pbr = (m && m.pbrMetallicRoughness) || {};
  const base = pbr.baseColorFactor || [1, 1, 1, 1];
  const em = (m && m.emissiveFactor) || [0, 0, 0];
  const ext = (m && m.extensions) || {};
  const strength = ext.KHR_materials_emissive_strength ? ext.KHR_materials_emissive_strength.emissiveStrength ?? 1 : 1;
  return {
    name: (m && m.name) || "default",
    base: new Float32Array([base[0], base[1], base[2], base[3] ?? 1]),
    emissive: new Float32Array([em[0] * strength, em[1] * strength, em[2] * strength]),
    metallic: pbr.metallicFactor ?? 1,
    roughness: pbr.roughnessFactor ?? 1,
    alphaMode: m && m.alphaMode === "BLEND" ? 2 : m && m.alphaMode === "MASK" ? 1 : 0,
    alphaCutoff: (m && m.alphaCutoff) ?? 0.5,
    doubleSided: !!(m && m.doubleSided),
    unlit: !!ext.KHR_materials_unlit,
    // packed for uniform*v uploads (typed arrays pass to WebGL without boxing)
    mrc: new Float32Array([pbr.metallicFactor ?? 1, pbr.roughnessFactor ?? 1, (m && m.alphaCutoff) ?? 0.5]),
    flags: new Int32Array(3),
  };
}

/** Parses the GLB into CPU-side data: nodes (TRS), primitives, materials, clips. */
async function loadModel(src, signal) {
  const res = await fetch(src, { signal });
  if (!res.ok) throw new Error(`Sendy3D: ${src} → HTTP ${res.status}`);
  const ab = await res.arrayBuffer();
  const { json, bin } = parseGLB(ab);
  if (!json.asset || String(json.asset.version).split(".")[0] !== "2") throw new Error("glTF: asset.version is not 2.x");
  for (const ext of json.extensionsRequired || []) {
    if (!SUPPORTED_EXTENSIONS.has(ext)) throw new Error(`glTF: required extension ${ext} is not supported`);
  }
  const baseUrl = new URL(src, location.href);
  const buffers = await resolveBuffers(json, bin, baseUrl, signal);

  // Materials (index -1 → the spec's default material).
  const materials = (json.materials || []).map(readMaterial);
  const defaultMaterial = readMaterial(null);

  // Nodes, all normalised to TRS (matrix nodes are decomposed; the spec forbids animating those).
  const nodeDefs = json.nodes || [];
  const nodeCount = nodeDefs.length;
  const rest = new Float32Array(nodeCount * 10);
  const names = new Array(nodeCount);
  const parent = new Int32Array(nodeCount).fill(-1);
  for (let i = 0; i < nodeCount; i++) {
    const nd = nodeDefs[i];
    names[i] = nd.name || `node${i}`;
    const o = i * 10;
    if (nd.matrix) {
      decompose(nd.matrix, rest, o);
    } else {
      const t = nd.translation || [0, 0, 0], r = nd.rotation || [0, 0, 0, 1], s = nd.scale || [1, 1, 1];
      rest[o] = t[0]; rest[o + 1] = t[1]; rest[o + 2] = t[2];
      rest[o + 3] = r[0]; rest[o + 4] = r[1]; rest[o + 5] = r[2]; rest[o + 6] = r[3];
      rest[o + 7] = s[0]; rest[o + 8] = s[1]; rest[o + 9] = s[2];
    }
    for (const c of nd.children || []) parent[c] = i;
  }

  // Draw order: depth-first from the active scene's roots (parents before children).
  const scene = (json.scenes || [])[json.scene ?? 0];
  const roots = scene ? scene.nodes : nodeDefs.map((_, i) => i).filter((i) => parent[i] < 0);
  const order = [];
  const visit = (i, depth) => {
    if (depth > 64) throw new Error("glTF: node hierarchy too deep or cyclic");
    order.push(i);
    for (const c of nodeDefs[i].children || []) visit(c, depth + 1);
  };
  for (const r of roots) visit(r, 0);

  // Meshes → primitives. Vertex/index data is cached per accessor (shared index buffers stay shared).
  const attrCache = new Map();
  const getAttr = (idx, asFloat) => {
    const key = idx + (asFloat ? "f" : "i");
    if (!attrCache.has(key)) attrCache.set(key, readAccessor(json, buffers, idx, asFloat));
    return attrCache.get(key);
  };
  const meshes = (json.meshes || []).map((mesh) =>
    mesh.primitives.map((p) => {
      if (p.attributes.POSITION === undefined) return null;
      const mode = p.mode ?? 4;
      if (mode < 4) return null; // points and lines are not part of this art style
      const pos = getAttr(p.attributes.POSITION, true);
      if (pos.n !== 3) return null;
      const nrm = p.attributes.NORMAL !== undefined ? getAttr(p.attributes.NORMAL, true) : null;
      let idx = null;
      if (p.indices !== undefined) {
        idx = getAttr(p.indices, false);
        if (idx.data instanceof Uint8Array || idx.data instanceof Int8Array || idx.data instanceof Int16Array) idx = { ...idx, data: new Uint16Array(idx.data) };
      }
      // Local bounds (accessor min/max are required for POSITION; compute if absent).
      let mn = pos.min, mx = pos.max;
      if (!mn || !mx) {
        mn = [Infinity, Infinity, Infinity];
        mx = [-Infinity, -Infinity, -Infinity];
        for (let v = 0; v < pos.count; v++) for (let k = 0; k < 3; k++) {
          const x = pos.data[v * 3 + k];
          if (x < mn[k]) mn[k] = x;
          if (x > mx[k]) mx[k] = x;
        }
      }
      return {
        posKey: p.attributes.POSITION,
        nrmKey: p.attributes.NORMAL,
        idxKey: p.indices,
        pos: pos.data,
        nrm: nrm ? nrm.data : null,
        idx: idx ? idx.data : null,
        count: idx ? idx.count : pos.count,
        vertexCount: pos.count,
        mode,
        material: p.material !== undefined ? materials[p.material] : defaultMaterial,
        center: new Float32Array([(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2]),
        hasTargets: !!(p.targets && p.targets.length),
      };
    }).filter(Boolean),
  );
  const nodeMesh = new Int32Array(nodeCount).fill(-1);
  for (let i = 0; i < nodeCount; i++) if (nodeDefs[i].mesh !== undefined) nodeMesh[i] = nodeDefs[i].mesh;

  // Animations (translation / rotation / scale; LINEAR, STEP, CUBICSPLINE).
  const PATHS = { translation: 0, rotation: 1, scale: 2 };
  const INTERP = { LINEAR: 0, STEP: 1, CUBICSPLINE: 2 };
  const clips = (json.animations || []).map((an, ai) => {
    let start = Infinity, end = 0;
    const channels = [];
    for (const ch of an.channels) {
      const path = PATHS[ch.target.path];
      if (path === undefined || ch.target.node === undefined) continue; // morph weights: not used by this asset
      const s = an.samplers[ch.sampler];
      const times = readAccessor(json, buffers, s.input, true).data;
      const values = readAccessor(json, buffers, s.output, true).data;
      if (!times.length) continue;
      const interp = INTERP[s.interpolation || "LINEAR"] ?? 0;
      start = Math.min(start, times[0]);
      end = Math.max(end, times[times.length - 1]);
      channels.push({ node: ch.target.node, path, n: path === 1 ? 4 : 3, interp, times, values, last: 0 });
    }
    return { name: an.name || `clip${ai}`, channels, start: start === Infinity ? 0 : start, duration: end };
  });

  let triangles = 0;
  for (const prims of meshes) for (const p of prims) triangles += p.mode === 4 ? p.count / 3 : Math.max(0, p.count - 2);

  return {
    names,
    nodeCount,
    rest,
    parent,
    order: Int32Array.from(order),
    nodeMesh,
    meshes,
    materials,
    clips,
    info: {
      generator: json.asset.generator || "",
      nodes: nodeCount,
      meshes: meshes.length,
      primitives: meshes.reduce((n, m) => n + m.length, 0),
      materials: materials.length,
      triangles: Math.round(triangles),
      animations: clips.map((c) => `${c.name} (${c.channels.length} channels, ${c.duration.toFixed(2)} s)`),
      skins: (json.skins || []).length,
      morphTargets: meshes.some((m) => m.some((p) => p.hasTargets)),
      extensionsUsed: json.extensionsUsed || [],
    },
  };
}

// --------------------------------------------------------------------------
// Shaders

const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
uniform mat4 uModel;
uniform mat3 uNrmMat;
uniform mat4 uViewProj;
out vec3 vWPos;
out vec3 vNrm;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWPos = wp.xyz;
  vNrm = uNrmMat * aNrm;
  gl_Position = uViewProj * wp;
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vWPos;
in vec3 vNrm;
uniform vec3 uCamPos;
uniform vec4 uBase;        // linear base colour + alpha
uniform vec3 uEmissive;    // linear, strength applied (× thrust for the flame)
uniform vec3 uMRC;         // metallic, roughness, alpha cutoff
uniform ivec3 uFlags;      // x: flat normals, y: alpha mode (0 opaque, 1 mask, 2 blend), z: unlit
uniform vec3 uKeyDir;  uniform vec3 uKeyCol;
uniform vec3 uFillDir; uniform vec3 uFillCol;
uniform vec3 uRimDir;  uniform vec3 uRimCol;
uniform vec3 uRim2Dir; uniform vec3 uRim2Col;
uniform vec3 uSkyCol;  uniform vec3 uGndCol;
uniform vec3 uBoxDir;  uniform vec3 uBoxU; uniform vec3 uBoxV; uniform vec3 uBoxCol;
uniform vec4 uFlame;   uniform vec3 uFlameCol;  // xyz world position, w intensity
uniform vec3 uGrade;   // exposure, contrast power, saturation
out vec4 outColor;

const float PI = 3.14159265;

float D_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}
float V_Smith(float NoV, float NoL, float a) {
  float a2 = a * a;
  float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
  float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5);
}
vec3 F_Schlick(vec3 f0, float VoH) {
  float f = pow(1.0 - VoH, 5.0);
  return f0 + (1.0 - f0) * f;
}
// One analytic light: wrapped Lambert (soft toy-plastic falloff) + GGX specular.
vec3 shade(vec3 N, vec3 V, vec3 L, vec3 col, vec3 diff, vec3 f0, float a, float wrap) {
  float nl = dot(N, L);
  float NoLd = clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0);
  float NoL = clamp(nl, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float NoV = max(dot(N, V), 1e-4);
  float NoH = clamp(dot(N, H), 0.0, 1.0);
  float VoH = clamp(dot(V, H), 0.0, 1.0);
  vec3 F = F_Schlick(f0, VoH);
  vec3 spec = D_GGX(NoH, a) * V_Smith(NoV, NoL, a) * F;
  return col * (diff * (1.0 - F) * (NoLd / PI) + spec * NoL);
}
// Studio environment for reflections: a sky/ground gradient plus a rounded
// rectangular softbox whose edge blurs and whose peak dims with roughness.
vec3 environment(vec3 R, float rough) {
  vec3 grad = mix(uGndCol, uSkyCol, smoothstep(-0.35, 0.55, R.y)) * 0.35;
  float c = dot(R, uBoxDir);
  float box = 0.0;
  if (c > 0.0) {
    vec2 q = vec2(dot(R, uBoxU), dot(R, uBoxV)) / c;
    vec2 hs = vec2(0.42, 0.3);
    float blur = 0.03 + rough * rough * 2.2;
    vec2 e = abs(q) - hs;
    float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.08;
    box = (1.0 - smoothstep(-blur, blur, d)) * (hs.x * hs.y) / ((hs.x + blur) * (hs.y + blur));
  }
  float rimStrip = pow(clamp(dot(R, uRimDir), 0.0, 1.0), mix(24.0, 3.0, rough)) * 0.8;
  return grad + uBoxCol * box + uRimCol * rimStrip * 0.35;
}
// Karis' analytic environment BRDF.
vec3 envBRDF(vec3 f0, float rough, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * AB.x + AB.y;
}
// AgX (Blender 4's view transform, so the look matches the offline renders).
vec3 agxContrast(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 tonemap(vec3 c) {
  const mat3 agxIn = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                          0.0784335999999992, 0.878468636469772, 0.0784336,
                          0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 agxOut = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                           -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                           -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  c = agxIn * max(c, vec3(1e-10));
  c = clamp(log2(c), minEv, maxEv);
  c = (c - minEv) / (maxEv - minEv);
  c = agxContrast(c);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, vec3(0.0)), vec3(uGrade.y));
  c = luma + uGrade.z * (c - luma);
  return clamp(agxOut * c, 0.0, 1.0);
}

void main() {
  float alpha = uFlags.y == 2 ? uBase.a : 1.0;
  if (uFlags.y == 1) {
    if (uBase.a < uMRC.z) discard;
  }
  vec3 N;
  if (uFlags.x == 1) {
    N = normalize(cross(dFdx(vWPos), dFdy(vWPos)));  // glTF: no NORMAL → flat normals
  } else {
    N = normalize(vNrm);
    if (!gl_FrontFacing) N = -N;
  }
  vec3 V = normalize(uCamPos - vWPos);
  vec3 col;
  if (uFlags.z == 1) {
    col = uBase.rgb;
  } else {
    float metal = clamp(uMRC.x, 0.0, 1.0);
    float rough = clamp(uMRC.y, 0.06, 1.0);
    float a = rough * rough;
    vec3 diff = uBase.rgb * (1.0 - metal);
    vec3 f0 = mix(vec3(0.04), uBase.rgb, metal);
    float NoV = max(dot(N, V), 1e-4);

    col = shade(N, V, uKeyDir, uKeyCol, diff, f0, a, 0.45);
    col += shade(N, V, uFillDir, uFillCol, diff, f0, a, 0.5);
    col += shade(N, V, uRimDir, uRimCol, diff, f0, a, 0.0);
    col += shade(N, V, uRim2Dir, uRim2Col, diff, f0, a, 0.0);
    // The flame lights the hull from below.
    vec3 Lf = uFlame.xyz - vWPos;
    float d2 = dot(Lf, Lf);
    Lf *= inversesqrt(max(d2, 1e-4));
    col += shade(N, V, Lf, uFlameCol * (uFlame.w / (1.0 + 2.5 * d2)), diff, f0, a, 0.15);
    // Hemisphere ambient + the softbox environment for reflections.
    vec3 hemi = mix(uGndCol, uSkyCol, N.y * 0.5 + 0.5);
    vec3 eb = envBRDF(f0, rough, NoV);
    col += diff * hemi * (1.0 - eb);
    col += environment(reflect(-V, N), rough) * eb;
    // Neon edge: the diamond and green rims wrap the silhouette.
    float fr = pow(1.0 - NoV, 3.0);
    col += fr * (uRimCol * clamp(dot(N, uRimDir) * 0.9 + 0.1, 0.0, 1.0) + uRim2Col * clamp(dot(N, uRim2Dir) * 0.9 + 0.1, 0.0, 1.0)) * 0.3;
  }
  col += uEmissive;
  col = tonemap(col * uGrade.x);
  // Interleaved-gradient dither hides 8-bit banding on the smooth hull.
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col += (n - 0.5) / 255.0;
  outColor = vec4(col * alpha, alpha);  // premultiplied
}`;

const QUAD_VS = `#version 300 es
layout(location = 0) in vec2 aP;
uniform vec4 uRect;
out vec2 vUV;
void main() {
  vUV = vec2(aP.x * 0.5 + 0.5, 0.5 - aP.y * 0.5);
  gl_Position = vec4(aP * uRect.xy + uRect.zw, 0.0, 1.0);
}`;
const QUAD_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec2 vUV;
out vec4 o;
void main() { o = texture(uTex, vUV); }`;

function compileProgram(gl, vsSrc, fsSrc) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`Sendy3D shader: ${log}`);
    }
    return s;
  };
  const vs = make(gl.VERTEX_SHADER, vsSrc), fs = make(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    const log = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error(`Sendy3D link: ${log}`);
  }
  return p;
}

// --------------------------------------------------------------------------
// Animation sampling (no allocation)

// Doubles handed to the hot, non-inlined helpers travel in this array instead
// of as arguments (V8 boxes a double argument into a fresh HeapNumber).
const ARG = new Float64Array(2);

/** Writes channel ch at time ARG[0] (seconds, wrapped when looping; ARG[1] = loop period) into trs. */
function sampleChannel(ch, trs, loop) {
  const t = ARG[0], period = ARG[1];
  const times = ch.times, v = ch.values, n = ch.n, o = ch.node * 10 + (ch.path === 0 ? 0 : ch.path === 1 ? 3 : 7);
  const last = times.length - 1;
  const cubic = ch.interp === 2;
  if (last === 0 || t <= times[0]) {
    // Looping clips exported from frame 1 (Blender) leave a gap before the first key;
    // the loop continues from the last key into the first one across it.
    if (loop && last > 0 && t < times[0] && ch.interp !== 1) {
      const t0 = times[last] - period;
      const span = times[0] - t0;
      if (span > 1e-6) {
        const u = (t - t0) / span;
        if (ch.path === 1) {
          if (cubic) {
            // hand the endpoints to slerp via the scratch arrays
            for (let c = 0; c < 4; c++) { QA[c] = cubicValue(v, last, 4, c); QB[c] = cubicValue(v, 0, 4, c); }
            slerp(trs, o, QA, 0, QB, 0, u);
          } else slerp(trs, o, v, last * 4, v, 0, u);
        } else {
          for (let c = 0; c < n; c++) {
            const a = cubic ? cubicValue(v, last, n, c) : v[last * n + c];
            const b = cubic ? cubicValue(v, 0, n, c) : v[c];
            trs[o + c] = a + (b - a) * u;
          }
        }
        return;
      }
    }
    for (let c = 0; c < n; c++) trs[o + c] = cubic ? cubicValue(v, 0, n, c) : v[c];
    return;
  }
  if (t >= times[last]) {
    for (let c = 0; c < n; c++) trs[o + c] = cubic ? cubicValue(v, last, n, c) : v[last * n + c];
    return;
  }
  // Find k with times[k] <= t < times[k+1], starting from the cached key.
  let k = ch.last;
  if (k >= last || times[k] > t) k = 0;
  while (k < last - 1 && times[k + 1] <= t) k++;
  ch.last = k;
  const t0 = times[k], t1 = times[k + 1], dt = t1 - t0;
  const u = dt > 0 ? (t - t0) / dt : 0;
  if (ch.interp === 1) {
    for (let c = 0; c < n; c++) trs[o + c] = v[k * n + c];
  } else if (ch.interp === 0) {
    if (ch.path === 1) slerp(trs, o, v, k * 4, v, (k + 1) * 4, u);
    else for (let c = 0; c < n; c++) trs[o + c] = v[k * n + c] + (v[(k + 1) * n + c] - v[k * n + c]) * u;
  } else {
    // Cubic Hermite: [in-tangent, value, out-tangent] per key, tangents scaled by dt.
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    for (let c = 0; c < n; c++) {
      const p0 = v[(k * 3 + 1) * n + c];
      const m0 = v[(k * 3 + 2) * n + c] * dt;
      const p1 = v[((k + 1) * 3 + 1) * n + c];
      const m1 = v[(k + 1) * 3 * n + c] * dt;
      trs[o + c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
    }
    if (ch.path === 1) {
      const l = 1 / (Math.sqrt(trs[o] * trs[o] + trs[o + 1] * trs[o + 1] + trs[o + 2] * trs[o + 2] + trs[o + 3] * trs[o + 3]) || 1);
      trs[o] *= l; trs[o + 1] *= l; trs[o + 2] *= l; trs[o + 3] *= l;
    }
  }
}
const QA = new Float32Array(4), QB = new Float32Array(4);
/** The value (middle element) of key k in a CUBICSPLINE output. */
function cubicValue(v, k, n, c) {
  return v[(k * 3 + 1) * n + c];
}

// --------------------------------------------------------------------------
// Procedural reactions. Each adds into the accumulator for progress p ∈ [0,1]
// and returns everything to zero at p = 1, so layering stays continuous.

function reactBounce(p, a, k) {
  if (p > 0.16 && p < 0.72) {
    const q = (p - 0.16) / 0.56;
    a[A_LIFT] += 0.5 * k * 4 * q * (1 - q);
  }
  a[A_LIFT] -= 0.05 * bump(p, 0, 0.14, 0.22);
  const ks = Math.min(k, 1);
  a[A_SQUASH] += ks * (-0.14 * bump(p, 0, 0.14, 0.22) + 0.1 * bump(p, 0.16, 0.26, 0.48) - 0.13 * bump(p, 0.66, 0.74, 0.88));
  if (p > 0.74) {
    const w = (p - 0.74) / 0.26;
    a[A_SQUASH] += 0.035 * Math.sin(w * TAU * 1.5) * (1 - w);
  }
  a[A_ARMS] += 0.35 * k * bump(p, 0.14, 0.32, 0.75);
}
function reactSpin(p, a, k) {
  a[A_YAW] += TAU * inOutCubic(p);
  const s = Math.sin(Math.PI * p);
  a[A_LIFT] += 0.16 * k * s;
  a[A_SQUASH] += 0.03 * k * s;
  a[A_ARMS] += 0.45 * k * s; // arms swing out as he whirls
  a[A_ROLL] += 0.05 * k * Math.sin(TAU * p);
}
function reactBoost(p, a, k, liftK = 1) {
  const thrust = smooth(0, 0.15, p) * (1 - smooth(0.6, 1, p));
  const rise = smooth(0.05, 0.45, p) * (1 - smooth(0.62, 1, p));
  a[A_FLAME] += 0.55 * k * thrust;
  a[A_LIFT] += 0.36 * k * liftK * rise;
  a[A_SQUASH] += 0.04 * k * thrust;
  a[A_PITCH] -= 0.05 * k * rise;
  a[A_ROLL] += 0.012 * Math.sin(p * 95) * thrust; // engine rumble
  a[A_ARMS] -= 0.22 * k * thrust;
  a[A_BROWY] += 0.03 * k * thrust;
}
function reactNod(p, a) {
  const n = 0.22 * bump(p, 0, 0.2, 0.45) + 0.15 * bump(p, 0.45, 0.65, 1);
  a[A_PITCH] += n;
  a[A_LIFT] -= 0.1 * n;
  a[A_BROWY] += 0.04 * bump(p, 0, 0.3, 1);
}
function reactShake(p, a) {
  const env = smooth(0, 0.12, p) * (1 - smooth(0.55, 1, p));
  a[A_YAW] += 0.32 * Math.sin(3 * TAU * p) * env;
  a[A_ROLL] += 0.04 * Math.sin(3 * TAU * p + 0.5) * env;
  a[A_BROWT] += 0.26 * bump(p, 0, 0.2, 1); // worried brows
}
function reactCheer(p, a) {
  reactBounce(p, a, 0.85);
  reactSpin(clamp01((p - 0.1) / 0.75), a, 0.6);
  reactBoost(clamp01(p / 0.85), a, 0.8, 0.25);
  const up = smooth(0, 0.16, p) * (1 - smooth(0.78, 1, p));
  a[A_ARMS] += 1.1 * up + 0.12 * Math.sin(p * 30) * up;
  a[A_BROWY] += 0.06 * up;
}
function reactLand(p, a) {
  // A quick hop on thrust, the flame cuts, he drops, squashes on touchdown and settles.
  let h = 0;
  if (p < 0.16) {
    const q = 1 - p / 0.16;
    h = 1 - q * q;
  } else if (p < 0.44) {
    const q = (p - 0.16) / 0.28;
    h = 1 - q * q;
  }
  a[A_LIFT] += 0.6 * h - 0.06 * bump(p, 0.42, 0.48, 0.72);
  a[A_FLAME] += 0.5 * bump(p, 0, 0.08, 0.2) - 0.6 * bump(p, 0.18, 0.42, 0.85);
  a[A_SQUASH] += 0.08 * bump(p, 0.2, 0.38, 0.45) - 0.2 * bump(p, 0.42, 0.48, 0.72);
  if (p > 0.48) {
    const w = (p - 0.48) / 0.52;
    a[A_SQUASH] += 0.05 * Math.sin(w * TAU * 1.5) * (1 - w);
  }
  a[A_ARMS] += 0.5 * bump(p, 0.44, 0.52, 0.9) - 0.2 * bump(p, 0.18, 0.4, 0.46);
  a[A_PITCH] += 0.05 * bump(p, 0.42, 0.5, 0.8);
}
// The celebration kit's three (engine/celebrate.js): a forward flip on a burst of thrust, a side-to-side dance with
// his arms pumping, and both arms held high (a trophy lift).
function reactFlip(p, a) {
  const q = clamp01((p - 0.14) / 0.62);
  a[A_PITCH] += TAU * inOutCubic(q); // one whole turn, head over flame
  a[A_LIFT] += 0.5 * Math.sin(Math.PI * clamp01((p - 0.08) / 0.78)) - 0.05 * bump(p, 0, 0.08, 0.16);
  a[A_SQUASH] += -0.12 * bump(p, 0, 0.08, 0.16) + 0.06 * bump(p, 0.14, 0.3, 0.6) - 0.14 * bump(p, 0.78, 0.86, 1);
  a[A_FLAME] += 0.5 * bump(p, 0.04, 0.16, 0.5);
  a[A_ARMS] += 0.5 * bump(p, 0.1, 0.4, 0.84);
  a[A_BROWY] += 0.05 * bump(p, 0.1, 0.4, 0.9);
}
function reactDance(p, a) {
  const env = smooth(0, 0.1, p) * (1 - smooth(0.86, 1, p));
  const beat = p * 4; // four beats
  a[A_ROLL] += 0.2 * Math.sin(beat * Math.PI) * env;
  a[A_YAW] += 0.3 * Math.sin(beat * Math.PI * 0.5) * env;
  a[A_LIFT] += 0.12 * Math.abs(Math.sin(beat * Math.PI)) * env;
  a[A_SQUASH] += 0.05 * Math.cos(beat * TAU) * env;
  a[A_ARMS] += (0.55 + 0.4 * Math.sin(beat * TAU)) * env;
  a[A_BROWY] += 0.04 * env;
}
function reactLift(p, a) {
  const up = smooth(0.04, 0.24, p) * (1 - smooth(0.84, 1, p));
  a[A_ARMS] += 1.5 * up + 0.05 * Math.sin(p * 40) * up;
  a[A_LIFT] += 0.1 * up + 0.05 * Math.sin(p * TAU * 2) * up - 0.06 * bump(p, 0, 0.06, 0.14);
  a[A_SQUASH] += -0.1 * bump(p, 0, 0.06, 0.14) + 0.05 * up;
  a[A_PITCH] -= 0.07 * up; // chin up, looking at what he holds
  a[A_BROWY] += 0.06 * up;
}
function applyReact(kind, p, a) {
  switch (kind) {
    case 0: reactBounce(p, a, 1); break;
    case 1: reactSpin(p, a, 1); break;
    case 2: reactBoost(p, a, 1); break;
    case 3: reactNod(p, a); break;
    case 4: reactShake(p, a); break;
    case 5: reactCheer(p, a); break;
    case 6: reactLand(p, a); break;
    case 7: reactFlip(p, a); break;
    case 8: reactDance(p, a); break;
    case 9: reactLift(p, a); break;
  }
}

// --------------------------------------------------------------------------
// The controller

/**
 * Creates a Sendy renderer on `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {{src?: string, size?: number|[number, number], pose?: "idle"|"still", turntable?: boolean,
 *          background?: string|number[]|null, camera?: {yaw?: number, pitch?: number, distance?: number, fov?: number},
 *          quality?: "high"|"low", fallbackSrc?: string, exposure?: number, stats?: boolean}} [opts]
 */
export function createSendy3D(canvas, opts = {}) {
  const src = opts.src || DEFAULT_SRC;
  const fallbackSrc = opts.fallbackSrc || DEFAULT_FALLBACK;
  const quality = opts.quality === "low" ? "low" : "high";
  const capDpr = 3; // (the screen's own dots; "low" only holds how many in all)
  const maxPixels = quality === "low" ? 1000 * 1000 : 1600 * 1600;
  const cam = opts.camera || {};
  let camYaw = cam.yaw ?? 0;
  let camPitch = cam.pitch ?? 0.06;
  let camZoom = 1; // controller.camera(): under 1 pushes in, over 1 pulls back
  const camDistance = cam.distance ?? 0; // 0 = fit the model
  const fovY = ((cam.fov ?? 30) * Math.PI) / 180;
  const bg = parseBackground(opts.background ?? null);
  const bgA = bg ? bg[3] : 0, bgR = bg ? bg[0] * bgA : 0, bgG = bg ? bg[1] * bgA : 0, bgB = bg ? bg[2] * bgA : 0;
  const exposure = opts.exposure ?? 1;
  const posePreset = opts.pose === "still" ? "still" : "idle";
  const timing = !!opts.stats; // measure JS time per frame (dev overlays)

  // ---- lifecycle flags
  let disposed = false, paused = false, pageHidden = typeof document !== "undefined" && document.hidden;
  let onscreen = true, staticMode = false, loaded = false, lost = false, isFallback = false;
  let raf = 0;
  let readyResolve;
  const ready = new Promise((r) => (readyResolve = r));
  const abort = typeof AbortController !== "undefined" ? new AbortController() : null;

  // ---- GL + model state
  let gl = null, model = null, gpu = null, quad = null, fallbackImg = null, ctx2d = null;
  let trs = null, snap = null, world = null;
  const local = new Float32Array(16), rigM = new Float32Array(16), rigTRS = new Float32Array(10);
  const viewM = new Float32Array(16), projM = new Float32Array(16), viewProj = new Float32Array(16), nrm = new Float32Array(9);
  const camPos = new Float32Array(3), camTarget = new Float32Array(3), camR = new Float32Array(3), camU = new Float32Array(3), camF = new Float32Array(3);
  const L = new Float32Array(3 * 7); // world-space light / softbox directions
  const acc = new Float32Array(A_COUNT);
  const U3 = new Float32Array(3), U4 = new Float32Array(4);
  const grade = new Float32Array([exposure * 1.12, 1.0, 1.1]); // exposure, contrast power, saturation
  // bounds of the Idle loop in rig space: lowest and highest point, radial extent about Y
  let fitMinY = -2, fitMaxY = 2, fitRadius = 2;

  // node indices of the rig (-1 when absent)
  let iFlame = -1, iShL = -1, iShR = -1, iBrowL = -1, iBrowR = -1, iPupL = -1, iPupR = -1;

  // clip playback
  let clip = null, pendingClip = "Idle";
  const blendDur = 0.3;

  // reactions: fixed pool
  const rKind = new Int8Array(MAX_REACTS).fill(-1);
  const rTime = new Float32Array(MAX_REACTS);

  // look + turntable
  let turntable = !!opts.turntable;
  // Scalars that change every frame live in a Float64Array: a double kept in a
  // closure variable is boxed on every write, a typed-array slot is not.
  const st = new Float64Array(S_COUNT);
  st[S_BLEND] = 1;
  st[S_THRUST] = 1;

  // blend list scratch (sorted in place every frame)
  let blendItems = [];

  const stats = { fps: 0, frameMs: 0, cpuMs: 0, frames: 0, draws: 0, triangles: 0, width: 0, height: 0 };

  // ---- sizing
  if (opts.size) {
    const w = Array.isArray(opts.size) ? opts.size[0] : opts.size;
    const h = Array.isArray(opts.size) ? opts.size[1] : opts.size;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }
  let cssW = 0, cssH = 0;
  {
    const r = canvas.getBoundingClientRect();
    cssW = r.width || canvas.width;
    cssH = r.height || canvas.height;
  }

  function applySize() {
    if (cssW <= 0 || cssH <= 0) return false;
    const dpr = Math.min((typeof devicePixelRatio === "number" && devicePixelRatio) || 1, capDpr);
    let w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
    const px = w * h;
    if (px > maxPixels) {
      const s = Math.sqrt(maxPixels / px);
      w = Math.max(1, Math.floor(w * s));
      h = Math.max(1, Math.floor(h * s));
    }
    if (canvas.width === w && canvas.height === h) return false;
    canvas.width = w;
    canvas.height = h;
    stats.width = w;
    stats.height = h;
    return true;
  }
  // If the canvas has no CSS size of its own, its layout size follows the
  // width/height attributes and would grow every time the backing store does
  // (a ResizeObserver feedback loop). The first time the canvas is laid out,
  // resize the backing store and pin the CSS size if the layout moved.
  let pinChecked = false;
  function fitBackingStore() {
    if (pinChecked) return applySize();
    const before = canvas.getBoundingClientRect();
    if (!before.width || !before.height) return false;
    pinChecked = true;
    const changed = applySize();
    const after = canvas.getBoundingClientRect();
    if (Math.abs(after.width - before.width) > 0.5 || Math.abs(after.height - before.height) > 0.5) {
      canvas.style.width = `${before.width}px`;
      canvas.style.height = `${before.height}px`;
    }
    return changed;
  }
  fitBackingStore();

  // ---- reduced motion
  const mq = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const motionOff = () => (typeof document !== "undefined" && document.documentElement.classList.contains("motion-off")) || !!(mq && mq.matches);
  staticMode = posePreset === "still" || motionOff();

  // ---- observers
  let ro = null, io = null, mo = null;
  const onResize = (entries) => {
    const e = entries[entries.length - 1];
    const box = e.contentBoxSize && e.contentBoxSize[0];
    cssW = box ? box.inlineSize : e.contentRect.width;
    cssH = box ? box.blockSize : e.contentRect.height;
    if (fitBackingStore()) redraw();
  };
  const onIntersect = (entries) => {
    onscreen = entries[entries.length - 1].isIntersecting;
    sync();
  };
  const onVisibility = () => {
    pageHidden = document.hidden;
    sync();
  };
  const onMotion = () => {
    const s = posePreset === "still" || motionOff();
    if (s === staticMode) return;
    staticMode = s;
    if (s) rKind.fill(-1); // reactions in flight do not resume later
    sync();
    redraw();
  };
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(onResize);
    // device-pixel-content-box also fires when only the pixel ratio changes
    // (browser zoom, moving to another display); not every browser has it.
    try {
      ro.observe(canvas, { box: "device-pixel-content-box" });
    } catch {
      ro.observe(canvas);
    }
  }
  if (typeof IntersectionObserver !== "undefined") {
    io = new IntersectionObserver(onIntersect, { rootMargin: "64px" });
    io.observe(canvas);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
    if (typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(onMotion);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }
  }
  if (mq && mq.addEventListener) mq.addEventListener("change", onMotion);
  // Pixel-ratio changes (zoom, another display) re-size the backing store.
  let dprMq = null;
  const onDpr = () => {
    watchDpr();
    if (fitBackingStore()) redraw();
  };
  let watchedDpr = 0;
  function watchDpr() {
    watchedDpr = (typeof devicePixelRatio === "number" && devicePixelRatio) || 1;
    if (typeof matchMedia !== "function") return;
    if (dprMq) dprMq.removeEventListener("change", onDpr);
    dprMq = matchMedia(`(resolution: ${watchedDpr}dppx)`);
    dprMq.addEventListener("change", onDpr);
  }
  watchDpr();

  // ---- context
  const onLost = (e) => {
    e.preventDefault();
    lost = true;
    gpu = null;
    quad = null;
    sync();
  };
  const onRestored = () => {
    lost = false;
    try {
      if (isFallback) buildQuad();
      else if (model) buildGPU();
    } catch (err) {
      console.warn("Sendy3D: could not rebuild after context loss", err);
    }
    sync();
    redraw();
  };
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "default",
    });
  } catch {
    gl = null;
  }
  if (gl) {
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
  }

  // ---- GPU resources
  function buildGPU() {
    const program = compileProgram(gl, VS, FS);
    const u = {};
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(program, i);
      u[info.name] = gl.getUniformLocation(program, info.name);
    }
    const buffers = [];
    const vbo = new Map(), ibo = new Map();
    const getBuffer = (cache, key, target, data) => {
      if (!cache.has(key)) {
        const b = gl.createBuffer();
        gl.bindBuffer(target, b);
        gl.bufferData(target, data, gl.STATIC_DRAW);
        cache.set(key, b);
        buffers.push(b);
      }
      return cache.get(key);
    };
    const vaos = [];
    const opaque = [], blend = [];
    let tris = 0;
    for (let k = 0; k < model.order.length; k++) {
      const node = model.order[k];
      const mi = model.nodeMesh[node];
      if (mi < 0 || !model.meshes[mi]) continue;
      for (const p of model.meshes[mi]) {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, getBuffer(vbo, `p${p.posKey}`, gl.ARRAY_BUFFER, p.pos));
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        if (p.nrm) {
          gl.bindBuffer(gl.ARRAY_BUFFER, getBuffer(vbo, `n${p.nrmKey}`, gl.ARRAY_BUFFER, p.nrm));
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
        } else {
          gl.disableVertexAttribArray(1);
        }
        if (p.idx) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, getBuffer(ibo, p.idxKey, gl.ELEMENT_ARRAY_BUFFER, p.idx));
        gl.bindVertexArray(null);
        vaos.push(vao);
        const item = {
          node,
          vao,
          count: p.count,
          mode: p.mode,
          indexed: !!p.idx,
          indexType: p.idx ? (p.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT) : 0,
          flat: p.nrm ? 0 : 1,
          mat: p.material,
          center: p.center,
          depth: 0,
          flame: false,
        };
        (p.material.alphaMode === 2 ? blend : opaque).push(item);
        tris += p.mode === 4 ? p.count / 3 : p.count - 2;
      }
    }
    gl.vertexAttrib3f(1, 0, 0, 1);
    // Items under Sendy_Flame burn hotter with thrust.
    if (iFlame >= 0) {
      for (const it of opaque.concat(blend)) {
        for (let n = it.node; n >= 0; n = model.parent[n]) if (n === iFlame) it.flame = true;
      }
    }
    gpu = { program, u, buffers, vaos, opaque, blend };
    blendItems = blend.slice();
    stats.triangles = Math.round(tris);
    stats.draws = opaque.length + blend.length * 2;
  }

  function freeGPU() {
    if (!gl || !gpu || gl.isContextLost()) return;
    for (const b of gpu.buffers) gl.deleteBuffer(b);
    for (const v of gpu.vaos) gl.deleteVertexArray(v);
    gl.deleteProgram(gpu.program);
    gpu = null;
  }

  function buildQuad() {
    if (!gl || !fallbackImg) return;
    const program = compileProgram(gl, QUAD_VS, QUAD_FS);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fallbackImg);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    quad = { program, vao, buf, tex, uRect: gl.getUniformLocation(program, "uRect"), uTex: gl.getUniformLocation(program, "uTex") };
  }

  // ---- model setup (after load)
  function setupModel(m) {
    model = m;
    const find = (name) => m.names.indexOf(name);
    iFlame = find("Sendy_Flame");
    iShL = find("Sendy_Shoulder_L");
    iShR = find("Sendy_Shoulder_R");
    iBrowL = find("Sendy_Brow_L");
    iBrowR = find("Sendy_Brow_R");
    iPupL = find("Sendy_Pupil_L");
    iPupR = find("Sendy_Pupil_R");
    trs = new Float32Array(m.rest.length);
    snap = new Float32Array(m.rest.length);
    world = new Float32Array(m.nodeCount * 16);
    selectClip(pendingClip, false);
    computeBounds();
  }

  function selectClip(name, crossfade) {
    const c = model.clips.find((x) => x.name === name) || (name === "Idle" ? model.clips[0] : null) || null;
    if (!c) return false;
    if (c === clip) return true;
    if (crossfade && trs) {
      snap.set(trs);
      st[S_BLEND] = 0;
    } else st[S_BLEND] = 1;
    clip = c;
    st[S_CLIP] = 0;
    return true;
  }

  /** Bounds of the clip's whole loop in rig space (the flame breathes), used to frame the camera. */
  function computeBounds() {
    let minY = Infinity, maxY = -Infinity, rad = 0;
    const samples = clip && clip.duration > 0 ? 12 : 1;
    for (let sIdx = 0; sIdx < samples; sIdx++) {
      st[S_POSE_T] = clip ? (clip.duration * sIdx) / samples : 0;
      pose(false, false);
      for (let k = 0; k < model.order.length; k++) {
        const node = model.order[k], mi = model.nodeMesh[node];
        if (mi < 0) continue;
        const wo = node * 16;
        for (const p of model.meshes[mi]) {
          const pos = p.pos;
          for (let v = 0; v < p.vertexCount; v++) {
            const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
            const wx = world[wo] * x + world[wo + 4] * y + world[wo + 8] * z + world[wo + 12];
            const wy = world[wo + 1] * x + world[wo + 5] * y + world[wo + 9] * z + world[wo + 13];
            const wz = world[wo + 2] * x + world[wo + 6] * y + world[wo + 10] * z + world[wo + 14];
            if (wy < minY) minY = wy;
            if (wy > maxY) maxY = wy;
            const r = Math.hypot(wx, wz);
            if (r > rad) rad = r;
          }
        }
      }
    }
    if (minY === Infinity) return;
    fitMinY = minY;
    fitMaxY = maxY;
    fitRadius = rad;
  }

  // ---- pose: rest → clip → crossfade → procedural layers → world matrices
  /** Poses the rig at time st[S_POSE_T]. */
  function pose(still, withReacts) {
    trs.set(model.rest);
    if (clip) {
      const period = clip.duration;
      ARG[0] = period > 0 ? st[S_POSE_T] % period : 0;
      ARG[1] = period;
      for (let i = 0; i < clip.channels.length; i++) sampleChannel(clip.channels[i], trs, true);
    }
    if (st[S_BLEND] < 1) {
      const w = st[S_BLEND] * st[S_BLEND] * (3 - 2 * st[S_BLEND]);
      for (let i = 0; i < model.nodeCount; i++) {
        const o = i * 10;
        for (let c = 0; c < 3; c++) {
          trs[o + c] = snap[o + c] + (trs[o + c] - snap[o + c]) * w;
          trs[o + 7 + c] = snap[o + 7 + c] + (trs[o + 7 + c] - snap[o + 7 + c]) * w;
        }
        slerp(trs, o + 3, snap, o + 3, trs, o + 3, w);
      }
    }

    acc.fill(0);
    if (withReacts) {
      for (let i = 0; i < MAX_REACTS; i++) {
        if (rKind[i] < 0) continue;
        applyReact(rKind[i], clamp01(rTime[i] / REACT_DUR[rKind[i]]), acc);
      }
    }

    // Flame: thrust stretches it along its length and makes it burn hotter.
    const thrust = (st[S_THRUST] = Math.max(0.05, 1 + acc[A_FLAME]));
    if (iFlame >= 0) {
      const o = iFlame * 10;
      trs[o + 7] *= 1 + (thrust - 1) * 0.12;
      trs[o + 8] *= thrust;
      trs[o + 9] *= 1 + (thrust - 1) * 0.12;
    }
    // Arms: rotate the shoulders (raise = towards +Y on each side).
    const arms = clamp(acc[A_ARMS], -0.7, 1.9);
    if (arms !== 0) {
      const s = Math.sin(arms / 2), c = Math.cos(arms / 2);
      if (iShL >= 0) premulQuat(trs, iShL * 10, 0, 0, -s, c);
      if (iShR >= 0) premulQuat(trs, iShR * 10, 0, 0, s, c);
    }
    // Brows: lift and tilt (inner ends up = worried).
    if (acc[A_BROWY] !== 0 || acc[A_BROWT] !== 0) {
      const s = Math.sin(acc[A_BROWT] / 2), c = Math.cos(acc[A_BROWT] / 2);
      if (iBrowL >= 0) {
        trs[iBrowL * 10 + 1] += acc[A_BROWY];
        premulQuat(trs, iBrowL * 10, 0, 0, s, c);
      }
      if (iBrowR >= 0) {
        trs[iBrowR * 10 + 1] += acc[A_BROWY];
        premulQuat(trs, iBrowR * 10, 0, 0, -s, c);
      }
    }
    // Pupils roll around the eye centre towards the look target.
    if (!still && (st[S_EYE_X] !== 0 || st[S_EYE_Y] !== 0)) {
      const sy = Math.sin(st[S_EYE_X] / 2), cy = Math.cos(st[S_EYE_X] / 2), sx = Math.sin(st[S_EYE_Y] / 2), cx = Math.cos(st[S_EYE_Y] / 2);
      const qx = cy * sx, qy = sy * cx, qz = -sy * sx, qw = cy * cx;
      if (iPupL >= 0) {
        rotateVec(trs, iPupL * 10, qx, qy, qz, qw);
        premulQuat(trs, iPupL * 10, qx, qy, qz, qw);
      }
      if (iPupR >= 0) {
        rotateVec(trs, iPupR * 10, qx, qy, qz, qw);
        premulQuat(trs, iPupR * 10, qx, qy, qz, qw);
      }
    }

    // Rig transform above the scene roots: lift, yaw/pitch/roll about the body centre, squash.
    let yaw, pitch, roll, lift;
    if (still) {
      yaw = STATIC_YAW; pitch = 0; roll = 0; lift = 0;
    } else {
      yaw = st[S_TT_YAW] + st[S_LOOK_X] + acc[A_YAW];
      pitch = st[S_LOOK_Y] + acc[A_PITCH];
      roll = acc[A_ROLL] - st[S_LOOK_X] * 0.06;
      lift = acc[A_LIFT];
    }
    const sq = clamp(1 + acc[A_SQUASH], 0.72, 1.16);
    const sxz = 1 / Math.sqrt(sq);
    {
      const hy = yaw / 2, hp = pitch / 2, hr = roll / 2;
      const sY = Math.sin(hy), cY = Math.cos(hy), sP = Math.sin(hp), cP = Math.cos(hp), sR = Math.sin(hr), cR = Math.cos(hr);
      // q = qY · qX · qZ
      const x1 = cY * sP, y1 = sY * cP, z1 = -sY * sP, w1 = cY * cP;
      rigTRS[0] = 0; rigTRS[1] = lift; rigTRS[2] = 0;
      rigTRS[3] = x1 * cR + y1 * sR;
      rigTRS[4] = -x1 * sR + y1 * cR;
      rigTRS[5] = w1 * sR + z1 * cR;
      rigTRS[6] = w1 * cR - z1 * sR;
      rigTRS[7] = sxz; rigTRS[8] = sq; rigTRS[9] = sxz;
      composeTRS(rigM, 0, rigTRS, 0);
    }

    const order = model.order, parent = model.parent;
    for (let k = 0; k < order.length; k++) {
      const i = order[k], p = parent[i];
      composeTRS(local, 0, trs, i * 10);
      if (p < 0) mul4(world, i * 16, rigM, 0, local, 0);
      else mul4(world, i * 16, world, p * 16, local, 0);
    }
  }

  // ---- camera + lights
  let camW = 0, camH = 0; // backing-store size the camera was set up for
  function setDir(o, x, y, z) {
    // camera-space (right, up, towards the viewer) → world
    let wx = camR[0] * x + camU[0] * y - camF[0] * z;
    let wy = camR[1] * x + camU[1] * y - camF[1] * z;
    let wz = camR[2] * x + camU[2] * y - camF[2] * z;
    const l = 1 / Math.sqrt(wx * wx + wy * wy + wz * wz);
    L[o] = wx * l; L[o + 1] = wy * l; L[o + 2] = wz * l;
  }

  function setupCamera(w, h) {
    const aspect = w / h;
    const t = Math.tan(fovY / 2);
    // Fit the rest pose plus headroom above for hops (the reactions lift up to
    // ~0.6 units) and a little room below the flame; the radial extent keeps spins inside.
    const top = fitMaxY + 0.6, bottom = fitMinY - 0.22;
    const halfH = (top - bottom) / 2;
    const halfW = fitRadius * 1.02;
    const dist = (camDistance > 0 ? camDistance : Math.max(halfH / t, halfW / (t * aspect)) + fitRadius * 0.25) * camZoom;
    camTarget[0] = 0; camTarget[1] = (top + bottom) / 2; camTarget[2] = 0;
    const cp = Math.cos(camPitch);
    camPos[0] = camTarget[0] + dist * Math.sin(camYaw) * cp;
    camPos[1] = camTarget[1] + dist * Math.sin(camPitch);
    camPos[2] = camTarget[2] + dist * Math.cos(camYaw) * cp;
    // basis
    let fx = camTarget[0] - camPos[0], fy = camTarget[1] - camPos[1], fz = camTarget[2] - camPos[2];
    let l = 1 / Math.sqrt(fx * fx + fy * fy + fz * fz);
    fx *= l; fy *= l; fz *= l;
    let rx = -fz, ry = 0, rz = fx; // f × up(0,1,0)
    l = 1 / (Math.sqrt(rx * rx + ry * ry + rz * rz) || 1);
    rx *= l; ry *= l; rz *= l;
    const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
    camF[0] = fx; camF[1] = fy; camF[2] = fz;
    camR[0] = rx; camR[1] = ry; camR[2] = rz;
    camU[0] = ux; camU[1] = uy; camU[2] = uz;
    // view matrix
    viewM[0] = rx; viewM[1] = ux; viewM[2] = -fx; viewM[3] = 0;
    viewM[4] = ry; viewM[5] = uy; viewM[6] = -fy; viewM[7] = 0;
    viewM[8] = rz; viewM[9] = uz; viewM[10] = -fz; viewM[11] = 0;
    viewM[12] = -(rx * camPos[0] + ry * camPos[1] + rz * camPos[2]);
    viewM[13] = -(ux * camPos[0] + uy * camPos[1] + uz * camPos[2]);
    viewM[14] = fx * camPos[0] + fy * camPos[1] + fz * camPos[2];
    viewM[15] = 1;
    // projection
    const span = fitMaxY - fitMinY;
    const near = Math.max(0.05, dist - fitRadius * 3 - span), far = dist + fitRadius * 3 + span * 2;
    const f = 1 / t, nf = 1 / (near - far);
    projM.fill(0);
    projM[0] = f / aspect;
    projM[5] = f;
    projM[10] = (far + near) * nf;
    projM[11] = -1;
    projM[14] = 2 * far * near * nf;
    mul4(viewProj, 0, projM, 0, viewM, 0);
    // lights, defined relative to the camera so every framing is lit the same way
    setDir(0, -0.5, 0.52, 0.72); // key: upper left, in front
    setDir(3, 0.8, 0.05, 0.45); // fill: right
    setDir(6, 0.8, 0.45, -0.75); // diamond rim: behind right, high
    setDir(9, -0.85, -0.05, -0.55); // green rim: behind left, low
    setDir(12, -0.35, 0.5, 0.8); // softbox (reflections)
    // softbox basis: horizontal U, vertical V perpendicular to the box direction
    {
      const dx = L[12], dy = L[13], dz = L[14];
      let ux2 = dz, uy2 = 0, uz2 = -dx; // up × d
      let ll = 1 / (Math.sqrt(ux2 * ux2 + uy2 * uy2 + uz2 * uz2) || 1);
      ux2 *= ll; uy2 *= ll; uz2 *= ll;
      L[15] = ux2; L[16] = uy2; L[17] = uz2;
      let vx = dy * uz2 - dz * uy2, vy = dz * ux2 - dx * uz2, vz = dx * uy2 - dy * ux2;
      ll = 1 / (Math.sqrt(vx * vx + vy * vy + vz * vz) || 1);
      L[18] = vx * ll; L[19] = vy * ll; L[20] = vz * ll;
    }
  }

  // ---- draw
  function bindMaterial(u, m, flat, gain) {
    gl.uniform4fv(u.uBase, m.base);
    // Extra thrust burns hotter: brighter and towards orange-yellow.
    const hot = gain > 1 ? gain - 1 : 0;
    U3[0] = m.emissive[0] * gain + 1.1 * hot;
    U3[1] = m.emissive[1] * gain + 0.62 * hot;
    U3[2] = m.emissive[2] * gain + 0.06 * hot;
    gl.uniform3fv(u.uEmissive, U3);
    gl.uniform3fv(u.uMRC, m.mrc);
    const f = m.flags;
    f[0] = flat;
    f[1] = m.alphaMode;
    f[2] = m.unlit ? 1 : 0;
    gl.uniform3iv(u.uFlags, f);
  }

  function drawItem(u, it) {
    gl.frontFace(normalMat3(nrm, world, it.node * 16) ? gl.CW : gl.CCW);
    gl.uniformMatrix4fv(u.uModel, false, world, it.node * 16, 16);
    gl.uniformMatrix3fv(u.uNrmMat, false, nrm);
    gl.bindVertexArray(it.vao);
    if (it.indexed) gl.drawElements(it.mode, it.count, it.indexType, 0);
    else gl.drawArrays(it.mode, 0, it.count);
  }

  function clear() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (bg) gl.clearColor(bgR, bgG, bgB, bgA);
    else gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Draws the pose at st[S_POSE_T] (the still pose when `still`). */
  function render(still) {
    if (!gl || !gpu || lost || canvas.width < 1 || canvas.height < 1) return;
    pose(still, !still);
    // The camera and the camera-relative lights only change with the canvas size.
    if (canvas.width !== camW || canvas.height !== camH) {
      camW = canvas.width;
      camH = canvas.height;
      setupCamera(camW, camH);
    }
    clear();
    const u = gpu.u;
    gl.useProgram(gpu.program);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform3fv(u.uCamPos, camPos);
    gl.uniform3fv(u.uKeyDir, L, 0, 3);
    gl.uniform3fv(u.uFillDir, L, 3, 3);
    gl.uniform3fv(u.uRimDir, L, 6, 3);
    gl.uniform3fv(u.uRim2Dir, L, 9, 3);
    gl.uniform3fv(u.uBoxDir, L, 12, 3);
    gl.uniform3fv(u.uBoxU, L, 15, 3);
    gl.uniform3fv(u.uBoxV, L, 18, 3);
    gl.uniform3fv(u.uKeyCol, LIGHT, 0, 3);
    gl.uniform3fv(u.uFillCol, LIGHT, 3, 3);
    gl.uniform3fv(u.uRimCol, LIGHT, 6, 3);
    gl.uniform3fv(u.uRim2Col, LIGHT, 9, 3);
    gl.uniform3fv(u.uSkyCol, LIGHT, 12, 3);
    gl.uniform3fv(u.uGndCol, LIGHT, 15, 3);
    gl.uniform3fv(u.uBoxCol, LIGHT, 18, 3);
    gl.uniform3fv(u.uFlameCol, LIGHT, 21, 3);
    gl.uniform3fv(u.uGrade, grade);
    if (iFlame >= 0) {
      const o = iFlame * 16;
      U4[0] = world[o + 12];
      U4[1] = world[o + 13] + 0.05;
      U4[2] = world[o + 14];
      U4[3] = 4.5 * trs[iFlame * 10 + 8];
    } else {
      U4[0] = 0; U4[1] = -10; U4[2] = 0; U4[3] = 0;
    }
    gl.uniform4fv(u.uFlame, U4);

    // Opaque, culling single-sided materials.
    gl.disable(gl.BLEND);
    let lastMat = null, lastFlat = -1, lastFlame = false;
    const op = gpu.opaque;
    const flameGain = clamp(st[S_THRUST], 0.35, 2.5);
    for (let i = 0; i < op.length; i++) {
      const it = op[i];
      if (it.mat !== lastMat || it.flat !== lastFlat || it.flame !== lastFlame) {
        bindMaterial(u, it.mat, it.flat, it.flame ? flameGain : 1);
        lastFlame = it.flame;
        if (it.mat.doubleSided) gl.disable(gl.CULL_FACE);
        else {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.BACK);
        }
        lastMat = it.mat;
        lastFlat = it.flat;
      }
      drawItem(u, it);
    }

    // Transparent, sorted back to front; double-sided ones draw back faces first.
    const bl = blendItems;
    if (bl.length) {
      for (let i = 0; i < bl.length; i++) {
        const it = bl[i], o = it.node * 16, c = it.center;
        const x = world[o] * c[0] + world[o + 4] * c[1] + world[o + 8] * c[2] + world[o + 12];
        const y = world[o + 1] * c[0] + world[o + 5] * c[1] + world[o + 9] * c[2] + world[o + 13];
        const z = world[o + 2] * c[0] + world[o + 6] * c[1] + world[o + 10] * c[2] + world[o + 14];
        it.depth = (x - camPos[0]) * camF[0] + (y - camPos[1]) * camF[1] + (z - camPos[2]) * camF[2];
      }
      for (let i = 1; i < bl.length; i++) {
        const it = bl[i];
        let j = i - 1;
        while (j >= 0 && bl[j].depth < it.depth) {
          bl[j + 1] = bl[j];
          j--;
        }
        bl[j + 1] = it;
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      for (let i = 0; i < bl.length; i++) {
        const it = bl[i];
        bindMaterial(u, it.mat, it.flat, it.flame ? flameGain : 1);
        if (it.mat.doubleSided) {
          gl.cullFace(gl.FRONT);
          drawItem(u, it);
        }
        gl.cullFace(gl.BACK);
        drawItem(u, it);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  // ---- fallback image
  function drawFallback() {
    if (!fallbackImg || canvas.width < 1 || canvas.height < 1) return;
    const iw = fallbackImg.naturalWidth || 1, ih = fallbackImg.naturalHeight || 1;
    const s = Math.min(canvas.width / iw, canvas.height / ih) * 0.92;
    const dw = iw * s, dh = ih * s;
    if (ctx2d) {
      ctx2d.setTransform(1, 0, 0, 1, 0, 0);
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      if (bg) {
        ctx2d.fillStyle = `rgba(${bg[0] * 255},${bg[1] * 255},${bg[2] * 255},${bg[3]})`;
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx2d.imageSmoothingEnabled = true;
      ctx2d.imageSmoothingQuality = "high";
      ctx2d.drawImage(fallbackImg, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    } else if (gl && quad && !lost) {
      clear();
      gl.useProgram(quad.program);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, quad.tex);
      gl.uniform1i(quad.uTex, 0);
      gl.uniform4f(quad.uRect, dw / canvas.width, dh / canvas.height, 0, 0);
      gl.bindVertexArray(quad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }
  }

  async function enterFallback(reason) {
    if (isFallback) return;
    isFallback = true;
    loaded = false;
    stopLoop();
    if (reason) console.warn(`Sendy3D: showing the 2D fallback (${reason})`);
    if (gpu) freeGPU();
    if (!gl) {
      try {
        ctx2d = canvas.getContext("2d");
      } catch {
        ctx2d = null;
      }
    }
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = fallbackSrc;
      await img.decode();
      if (disposed) return;
      fallbackImg = img;
      if (gl && !ctx2d && !lost) buildQuad();
      drawFallback();
    } catch {
      /* no image either: leave the canvas clear */
    }
  }

  // ---- frame loop
  /** Advances clip, reactions, look and turntable by st[S_DT] seconds. */
  function update() {
    const dt = st[S_DT];
    if (clip) st[S_CLIP] += dt;
    if (st[S_BLEND] < 1) st[S_BLEND] = Math.min(1, st[S_BLEND] + dt / blendDur);
    for (let i = 0; i < MAX_REACTS; i++) {
      if (rKind[i] < 0) continue;
      rTime[i] += dt;
      if (rTime[i] >= REACT_DUR[rKind[i]]) rKind[i] = -1;
    }
    // Ease head and eyes towards the look target (skipped once settled).
    const dx = st[S_LOOK_TX] * 0.36 - st[S_LOOK_X], dy = st[S_LOOK_TY] * 0.2 - st[S_LOOK_Y];
    const ex = st[S_LOOK_TX] * 0.42 - st[S_EYE_X], ey = st[S_LOOK_TY] * 0.3 - st[S_EYE_Y];
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(ex) + Math.abs(ey) > 1e-5) {
      const kb = approach(5, dt), ke = approach(12, dt);
      st[S_LOOK_X] += dx * kb;
      st[S_LOOK_Y] += dy * kb;
      st[S_EYE_X] += ex * ke;
      st[S_EYE_Y] += ey * ke;
    }
    if (turntable) {
      st[S_TT_VEL] += (TURNTABLE_SPEED - st[S_TT_VEL]) * approach(2.5, dt);
      st[S_TT_YAW] += st[S_TT_VEL] * dt;
      if (st[S_TT_YAW] > TAU * 64) st[S_TT_YAW] -= TAU * 64;
    } else if (st[S_TT_YAW] !== 0 || st[S_TT_VEL] !== 0) {
      // Settle on the nearest front-facing angle on a critically damped spring.
      const target = Math.round(st[S_TT_YAW] / TAU) * TAU;
      const k = 5;
      st[S_TT_VEL] += ((target - st[S_TT_YAW]) * k * k - 2 * k * st[S_TT_VEL]) * dt;
      st[S_TT_VEL] = clamp(st[S_TT_VEL], -4, 4);
      st[S_TT_YAW] += st[S_TT_VEL] * dt;
      if (Math.abs(target - st[S_TT_YAW]) < 1e-4 && Math.abs(st[S_TT_VEL]) < 1e-3) {
        st[S_TT_YAW] = 0;
        st[S_TT_VEL] = 0;
      }
    }
  }

  function frame(now) {
    raf = 0;
    if (!running()) return;
    const t0 = timing ? performance.now() : 0;
    const dt = st[S_LAST_T] ? Math.min((now - st[S_LAST_T]) / 1000, 1 / 15) : 1 / 60;
    if (st[S_LAST_T]) {
      const ms = now - st[S_LAST_T];
      stats.frameMs = stats.frameMs ? stats.frameMs + (ms - stats.frameMs) * 0.08 : ms;
      stats.fps = stats.frameMs > 0 ? 1000 / stats.frameMs : 0;
    }
    st[S_LAST_T] = now;
    // Safety net for pixel-ratio changes that fire no event (about once a second).
    if ((stats.frames & 63) === 0 && devicePixelRatio !== watchedDpr) {
      watchDpr();
      fitBackingStore();
    }
    st[S_DT] = dt;
    update();
    st[S_POSE_T] = st[S_CLIP];
    render(false);
    stats.frames++;
    if (timing) {
      const cpu = performance.now() - t0;
      stats.cpuMs = stats.cpuMs ? stats.cpuMs + (cpu - stats.cpuMs) * 0.08 : cpu;
    }
    raf = requestAnimationFrame(frame);
  }

  function running() {
    return !disposed && !paused && !pageHidden && onscreen && !staticMode && loaded && !lost && !isFallback;
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    st[S_LAST_T] = 0;
  }
  function sync() {
    if (running()) {
      if (!raf) {
        st[S_LAST_T] = 0;
        raf = requestAnimationFrame(frame);
      }
    } else stopLoop();
  }
  /** Draw now without advancing time (after a resize, a motion change, a restore). */
  function redraw() {
    if (disposed) return;
    if (isFallback) drawFallback();
    else if (loaded) {
      st[S_POSE_T] = staticMode ? STATIC_TIME : st[S_CLIP];
      render(staticMode);
    }
  }

  // ---- boot
  (async () => {
    if (!gl) {
      await enterFallback("WebGL2 is not available");
      readyResolve();
      return;
    }
    try {
      const m = await loadModel(src, abort ? abort.signal : undefined);
      if (disposed) return readyResolve();
      setupModel(m);
      if (m.info.skins) console.warn(`Sendy3D: the model has ${m.info.skins} skin(s); they are drawn in bind pose.`);
      if (!lost) buildGPU();
      loaded = true;
      redraw();
      sync();
    } catch (err) {
      if (disposed) return readyResolve();
      await enterFallback(err && err.message ? err.message : String(err));
    }
    readyResolve();
  })();

  // where Sendy's head is on the canvas (a hat drawn over him follows it: engine/sendmas.js at Christmas)
  let headLocal = null;
  const project = (wo, x, y, z, out, o) => {
    const wx = world[wo] * x + world[wo + 4] * y + world[wo + 8] * z + world[wo + 12];
    const wy = world[wo + 1] * x + world[wo + 5] * y + world[wo + 9] * z + world[wo + 13];
    const wz = world[wo + 2] * x + world[wo + 6] * y + world[wo + 10] * z + world[wo + 14];
    const cx = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
    const cy = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
    const cw = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
    out[o] = (cx / cw + 1) / 2;
    out[o + 1] = (1 - cy / cw) / 2;
  };

  // ---- public API
  const controller = {
    ready,
    /**
     * Where Sendy's head is on the canvas now, as fractions of its size from the top left: [tipX, tipY, midX, midY]
     * (the top of Sendy_Body and its middle), into `out`; null before the model is up (or on the 2D fallback).
     */
    head(out = new Float32Array(4)) {
      if (!loaded || isFallback || !model || !world) return null;
      if (!headLocal) {
        const node = model.names.indexOf("Sendy_Body"), mi = node >= 0 ? model.nodeMesh[node] : -1;
        if (mi < 0) return null;
        let top = -Infinity, bot = Infinity, tx = 0, tz = 0;
        for (const p of model.meshes[mi]) for (let v = 0; v < p.vertexCount; v++) {
          const y = p.pos[v * 3 + 1];
          if (y > top) (top = y), (tx = p.pos[v * 3]), (tz = p.pos[v * 3 + 2]);
          if (y < bot) bot = y;
        }
        headLocal = { node, tip: [tx, top, tz], mid: [tx, (top + bot) / 2, tz] };
      }
      const wo = headLocal.node * 16;
      project(wo, headLocal.tip[0], headLocal.tip[1], headLocal.tip[2], out, 0);
      project(wo, headLocal.mid[0], headLocal.mid[1], headLocal.mid[2], out, 2);
      return out;
    },
    /** Plays a baked clip by name (crossfades 0.3 s). Returns false if there is no such clip. */
    play(name = "Idle") {
      if (disposed || isFallback) return false;
      if (!model) {
        pendingClip = name;
        return true;
      }
      return selectClip(name, true);
    },
    /** Layers a procedural reaction over the clip. Returns false for an unknown kind. */
    react(kind) {
      if (disposed || isFallback || !loaded || staticMode) return false;
      const k = REACT_KINDS.indexOf(kind);
      if (k < 0) return false;
      let slot = -1, oldest = -1, oldestT = -1;
      for (let i = 0; i < MAX_REACTS; i++) {
        if (rKind[i] < 0) {
          slot = i;
          break;
        }
        if (rTime[i] > oldestT) {
          oldestT = rTime[i];
          oldest = i;
        }
      }
      if (slot < 0) slot = oldest;
      rKind[slot] = k;
      rTime[slot] = 0;
      return true;
    },
    /** Turns head and body gently towards a point: nx -1 (left) … 1 (right), ny -1 (top) … 1 (bottom). */
    lookAt(nx, ny) {
      if (disposed || isFallback) return;
      st[S_LOOK_TX] = clamp(+nx || 0, -1, 1);
      st[S_LOOK_TY] = clamp(+ny || 0, -1, 1);
    },
    setTurntable(on) {
      if (disposed || isFallback) return;
      turntable = !!on;
    },
    /**
     * Moves the camera around him: yaw and pitch in radians (0, 0.06 is the front view), zoom as a share of the fitted
     * distance (0.8 pushes in, 1.2 pulls back). The next frame uses it; a cut scene calls it every frame.
     */
    camera(yaw = 0, pitch = 0.06, zoom = 1) {
      if (disposed || isFallback) return;
      camYaw = +yaw || 0;
      camPitch = clamp(+pitch || 0, -1.2, 1.2);
      camZoom = clamp(+zoom || 1, 0.5, 2.5);
      camW = 0; // (render() sets the camera up again)
    },
    pause() {
      paused = true;
      sync();
    },
    resume() {
      paused = false;
      sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      if (abort) abort.abort();
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      if (mo) mo.disconnect();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
      if (mq && mq.removeEventListener) mq.removeEventListener("change", onMotion);
      if (dprMq) dprMq.removeEventListener("change", onDpr);
      if (gl) {
        canvas.removeEventListener("webglcontextlost", onLost);
        canvas.removeEventListener("webglcontextrestored", onRestored);
        freeGPU();
        if (quad && !gl.isContextLost()) {
          gl.deleteProgram(quad.program);
          gl.deleteVertexArray(quad.vao);
          gl.deleteBuffer(quad.buf);
          gl.deleteTexture(quad.tex);
        }
        quad = null;
      }
      readyResolve();
    },
    /** True when the 2D image is shown instead of the 3D model. */
    get fallback() {
      return isFallback;
    },
    /** True while the reduced-motion still is shown. */
    get still() {
      return staticMode;
    },
    /** Live numbers for dev overlays (updated in place; never reallocated). */
    stats,
    /** What the loader found in the GLB (null until loaded). */
    get info() {
      return model ? model.info : null;
    },
    /** Dev only: render n frames back to back and return the mean ms per frame (GPU work included). */
    benchmark(n = 120) {
      if (!loaded || !gl || lost) return NaN;
      const px = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        st[S_DT] = 1 / 60;
        update();
        st[S_POSE_T] = st[S_CLIP];
        render(false);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return (performance.now() - t0) / n;
    },
  };
  return controller;
}

export const SENDY3D_REACTS = REACT_KINDS.slice();
