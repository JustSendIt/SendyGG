// What of a thing is drawn. three.js draws a thing whole as soon as any of it may be in view: the whole range for one
// summit, all two thousand balusters for the three before you. A computer doesn't mind; a headset's chip has 14 ms for both
// eyes. Here a big mesh is drawn in lots (its triangles sorted, neighbors together) and one that stands in many places only
// where it's in view, from the game's own points and with its own shaders: nothing you'd see is missing.
import * as THREE from "three";

/** Half as wide as this at a meter's distance is about a dot in a headset, and smaller isn't drawn (a light a good deal later: it glows). */
export const DOT = 0.001, SPARK = 0.0004;
const HEAVY = 3000; // triangles from which a thing is worth it
const LOTS = 200; // lots a mesh is cut in, about
const EVERY = 4096; // points or triangles from one breath to the next

// ---- does a shader leave a mesh's points where they are? ---------------------------------------------------------------

/** The lines of a shader that count: without what its #ifdefs leave out (what can't be told stays in). */
function live(src) {
  const on = new Set(), stack = [], out = [], has = (s) => on.has(s);
  const says = (e) => {
    const list = e.replace(/\bdefined\s*\(\s*(\w+)\s*\)|\bdefined\s+(\w+)/g, (_, a, b) => (has(a ?? b) ? "1" : "0")).replace(/\s+/g, "");
    if (/^[01](\|\|[01])*$/.test(list)) return list.includes("1");
    if (/^[01](&&[01])*$/.test(list)) return !list.includes("0");
    const n = /^(\d+)([<>]=?|[!=]=)(\d+)$/.exec(list), [a, b] = n ? [Number(n[1]), Number(n[3])] : [];
    return n ? { ">": a > b, "<": a < b, ">=": a >= b, "<=": a <= b, "==": a === b, "!=": a !== b }[n[2]] : null; // (null: maybe)
  };
  for (const line of src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").split("\n")) {
    const m = /^\s*#\s*(\w+)\s*(.*)$/.exec(line), top = stack[stack.length - 1], off = stack.some((s) => s === false);
    if (!m) off || out.push(line);
    else if (m[1] === "ifdef") stack.push(has(m[2].trim()));
    else if (m[1] === "ifndef") stack.push(!has(m[2].trim()));
    else if (m[1] === "if") stack.push(says(m[2]));
    else if (m[1] === "else") stack[stack.length - 1] = top === null ? null : !top;
    else if (m[1] === "elif") stack[stack.length - 1] = top === true ? false : null;
    else if (m[1] === "endif") stack.pop();
    else if (m[1] === "define" && !off) on.add(/^\w+/.exec(m[2])?.[0]);
  }
  return out.join("\n");
}
const PLACE = /^(projectionMatrix|viewMatrix|modelViewMatrix|modelMatrix|instanceMatrix|position)$/;
/** A vertex shader's text → { stays: its points stay where the model has them (or go altogether), less: or nearer its middle, rows: each of many where its row says, ids: it asks which of many it is, many: it's made for many }. */
export function reads(src, text = live(src)) {
  const from = Math.max(0, text.search(/void\s+main\s*\(/)), main = text.slice(from), head = text.slice(0, from);
  // (what main hands to a function that may change it)
  const lent = new Set();
  for (const [, f] of head.matchAll(/(\w+)\s*\([^(){}]*\b(?:inout|out)\b[^(){}]*\)\s*\{/g)) for (const [, list] of main.matchAll(new RegExp(`\\b${f}\\s*\\(([^;]*)\\)`, "g"))) for (const n of list.match(/[a-zA-Z_]\w*/g) ?? []) lent.add(n);
  const all = main.split(/[;{}]/).map((s) => /^(.*?)\b(\w+)(\.\w+|\[.*?\])?\s*([-+*/]?=)(?!=)([\s\S]+)$/.exec(s.trim().replace(/\s+/g, " "))).filter(Boolean)
    .map((m) => ({ if: /\b(if|else|for|while)\b/.test(m[1]), to: m[2], part: m[3] ?? "", by: m[4], what: m[5].replace(/\s+/g, "") }));
  const seen = new Set(), by = new Set();
  let less = false;
  const whole = (e) => e.split("*").every((f) => {
    const name = /^vec[34]\((\w+)(?:,1\.0*)?\)$/.exec(f)?.[1] ?? f;
    by.add(name);
    return PLACE.test(name) || (/^[a-zA-Z_]\w*$/.test(name) && fine(name));
  });
  const fine = (name) => {
    if (seen.has(name)) return true;
    if (lent.has(name) || new RegExp(`\\b${name}\\b[\\w.\\[\\]]*\\s*[-+*/]?=(?!=)`).test(head)) return false;
    seen.add(name);
    const list = all.filter((p) => p.to === name);
    return list.length > 0 && list.every((p) => {
      if (p.part) return false;
      if (name === "transformed" && /^(=vec3\(0\.0*\)|\*=0\.0*)$/.test(p.by + p.what)) return true;
      if (name === "transformed" && /^\*=1\.0-[\w.]+$/.test(p.by + p.what)) return (less = true);
      return !p.if && p.by === "=" && whole(p.what);
    });
  };
  // (one that leaves out where the model stands puts it somewhere else)
  const stays = fine("gl_Position") && (by.has("modelViewMatrix") || by.has("modelMatrix"));
  return { stays, less, rows: by.has("instanceMatrix"), ids: /\bgl_(InstanceID|VertexID)\b/.test(text), many: /^[ \t]*#[ \t]*define[ \t]+USE_INSTANCING\b/m.test(src) };
}
// Where a thing stands, three.js says in these lines, and with each comes one for many in one send (USE_BATCHING).
const LINES = [
  ["project_vertex", "mvPosition = modelViewMatrix * mvPosition;"],
  ["defaultnormal_vertex", "transformedNormal = normalMatrix * transformedNormal;"],
  ["defaultnormal_vertex", "transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;"],
  ["worldpos_vertex", "worldPosition = modelMatrix * worldPosition;"],
];
/** (One of those pieces has a number in its first line that's filled in on the way: what's between that and its last.) */
const piece = (k) => (/NUM_/.test(THREE.ShaderChunk[k]) ? THREE.ShaderChunk[k].split("\n").slice(1, -1).join("\n") : THREE.ShaderChunk[k]);
const OWN = /\b(modelMatrix|modelViewMatrix|normalMatrix)\b/, TOLD = /uniform\s+(?:highp\s+)?mat[34]\s+(?:modelMatrix|modelViewMatrix|normalMatrix)\s*;/g;
const times = (text, s) => text.split(s).length - 1, without = (text, list) => list.reduce((t, s) => t.split(s).join(""), text).replace(TOLD, "");
/**
 * Whether a thing with this vertex shader is drawn the same as one of many in one send (vr/bunch.js): nothing but three.js's own
 * lines asks where it stands (or what does knows of that, too), and it doesn't count its points.
 */
export function bunches(src, text = live(src)) {
  if (/\bgl_(InstanceID|VertexID)\b/.test(text) || !src.includes("getBatchingMatrix( getIndirectIndex( gl_DrawID ) )")) return false;
  if (LINES.some(([k, line]) => times(src, line) !== times(src, piece(k)))) return false;
  return !OWN.test(without(text, LINES.map(([, line]) => line))) || times(src, "batchingMatrix *") > times(src, piece("project_vertex")) + times(src, piece("worldpos_vertex"));
}
const SEEN = ["normalmap_pars_fragment", "normal_fragment_maps", "transmission_pars_fragment", "transmission_fragment"].map(piece);
const ALONE = new WeakSet(); // fragment shaders that ask where the thing stands
const SAID = new WeakMap(); // a shader on the chip → its text, then what reads() says of it
const FACES = new WeakSet(); // those that work out from one dot to the next how a face is turned
/** Hears each shader's text on its way to the chip, while the headset's picture is made. as(text): what the chip gets for one that places points. → the way back. */
export function hears(g, as = null) {
  const say = g.shaderSource, own = Object.hasOwn(g, "shaderSource");
  g.shaderSource = function (shader, text) {
    if (text.includes("gl_Position")) SAID.has(shader) || SAID.set(shader, text), as && (text = as(text)); // (whoever hears it first: later on it may be made over for two eyes)
    else {
      if (/#define FLAT_SHADED|cross\(\s*dFd[xy]/.test(text)) FACES.add(shader);
      if (OWN.test(text) && OWN.test(without(text, SEEN))) ALONE.add(shader);
    }
    return say.call(this, shader, text);
  };
  return () => (own ? (g.shaderSource = say) : delete g.shaderSource);
}

// ---- a mesh in lots ----------------------------------------------------------------------------------------------------

/** What holds an attribute's numbers, and says how often they've changed and how they're used: itself, or a store it shares. */
const store = (t) => t.data ?? t;
/** How to read an attribute's numbers: number k of point i is a[i * s + o + k] * by. */
function rows(t) {
  const d = t.isInterleavedBufferAttribute ? { a: t.data.array, s: t.data.stride, o: t.offset } : { a: t.array, s: t.itemSize, o: 0 };
  (d.n = t.itemSize), (d.by = t.normalized ? 1 / ({ Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 }[d.a.constructor.name] ?? 1) : 1);
  return d;
}
/** For a mesh with no index, three points to a triangle: which of them are the same in everything (each as its first). */
export function* same(geo) {
  const n = geo.attributes.position.count, list = Object.values(geo.attributes).filter((t) => !t.isInstancedBufferAttribute).map(rows);
  for (const d of list) if (d.a.BYTES_PER_ELEMENT === 4) d.a = new Uint32Array(d.a.buffer, d.a.byteOffset, d.a.length); // (to the bit)
  const mask = (1 << (33 - Math.clz32(n))) - 1, at = new Int32Array(mask + 1).fill(-1), to = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let h = 0x2f;
    for (const { a, s, o, n: k } of list) for (let j = i * s + o, e = j + k; j < e; j++) (h = Math.imul(h ^ a[j], 0x9e3779b1)), (h ^= h >>> 15);
    for (h &= mask; ; h = (h + 1) & mask) {
      const f = at[h];
      if (f < 0) {
        at[h] = to[i] = i;
        break;
      }
      let is = true;
      for (const { a, s, o, n: k } of list) for (let j = 0; is && j < k; j++) is = a[i * s + o + j] === a[f * s + o + j];
      if (is) {
        to[i] = f;
        break;
      }
    }
    if (i % EVERY === EVERY - 1) yield;
  }
  return to;
}
const indexOf = (list, n) => new THREE.BufferAttribute(n > 65535 ? list : new Uint16Array(list), 1);

/**
 * A mesh's triangles sorted so that neighbors stand together, and cut in lots. The points are the game's own, not touched.
 * asIs: one you see through is cut in the order it has, or what's laid over what would change. flat: its faces share no points
 * (a chip takes faces that do together at their edges, and a flat one would have dots there that are lit like neither).
 * → { index, n: how many lots, first, many: where each begins in it and how long it is, ball: the one each fits in, x y z r }
 */
export function* cut(geo, asIs = false, flat = false) {
  const P = geo.attributes.position, X = geo.index?.array, p = rows(P), to = X || flat ? null : yield* same(geo);
  const a = Math.max(0, geo.drawRange.start), T = Math.max(0, Math.floor((Math.min(X ? geo.index.count : P.count, a + geo.drawRange.count) - a) / 3));
  const at = X ? (i) => X[a + i] : to ? (i) => to[a + i] : (i) => a + i;
  // where each triangle is: its middle (three times it), on a grid with 1024 cells along the longest side, numbered so that
  // near ones have near numbers
  const mid = new Float32Array(T * 3), low = [Infinity, Infinity, Infinity], top = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < T; i++) {
    const u = at(i * 3) * p.s + p.o, v = at(i * 3 + 1) * p.s + p.o, w = at(i * 3 + 2) * p.s + p.o;
    for (let k = 0; k < 3; k++) {
      const m = (mid[i * 3 + k] = p.a[u + k] + p.a[v + k] + p.a[w + k]);
      if (m < low[k]) low[k] = m;
      if (m > top[k]) top[k] = m;
    }
    if (i % EVERY === EVERY - 1) yield;
  }
  const f = 1023 / Math.max(1e-9, top[0] - low[0], top[1] - low[1], top[2] - low[2]);
  const spread = (v) => ((v = (v | (v << 16)) & 0x30000ff), (v = (v | (v << 8)) & 0x300f00f), (v = (v | (v << 4)) & 0x30c30c3), (v | (v << 2)) & 0x9249249);
  const key = new Uint32Array(T);
  let order = new Uint32Array(T), other = new Uint32Array(T);
  for (let i = 0; i < T; i++) {
    (order[i] = i), (key[i] = spread((mid[i * 3] - low[0]) * f) | (spread((mid[i * 3 + 1] - low[1]) * f) << 1) | (spread((mid[i * 3 + 2] - low[2]) * f) << 2));
    if (i % EVERY === EVERY - 1) yield;
  }
  for (let s = 0; s < 30 && !asIs; s += 10) {
    const sum = new Uint32Array(1025);
    for (let i = 0; i < T; i++) sum[((key[i] >>> s) & 1023) + 1]++;
    for (let i = 0; i < 1024; i++) sum[i + 1] += sum[i];
    yield;
    for (let i = 0; i < T; i++) {
      other[sum[(key[order[i]] >>> s) & 1023]++] = order[i];
      if (i % EVERY === EVERY - 1) yield;
    }
    [order, other] = [other, order];
  }
  const size = Math.max(128, Math.ceil((T * 1.5) / LOTS)), starts = [];
  const halve = (i, j) => {
    if (j - i <= size) return void starts.push(i);
    const x = asIs ? 0 : key[order[i]] ^ key[order[j - 1]];
    let m = (i + j) >> 1;
    if (x) {
      // (where the grid's biggest line between them runs)
      const bit = 1 << (31 - Math.clz32(x));
      let lo = i, hi = j - 1;
      while (lo + 1 < hi) (m = (lo + hi) >> 1), key[order[m]] & bit ? (hi = m) : (lo = m);
      m = hi;
    }
    halve(i, m), halve(m, j);
  };
  if (T) halve(0, T);
  const list = new Uint32Array(T * 3), n = starts.length, first = new Int32Array(n), many = new Int32Array(n), ball = new Float32Array(n * 4);
  for (let l = 0; l < n; l++) {
    const i = starts[l], j = starts[l + 1] ?? T;
    // (inside a lot in the game's own order: what lies on something else stays there, and a chip, which remembers the last
    // points it worked out, finds more of them again)
    order.subarray(i, j).sort();
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, r = 0;
    for (let t = i; t < j; t++)
      for (let k = 0; k < 3; k++) {
        const v = (list[t * 3 + k] = at(order[t] * 3 + k)) * p.s + p.o, x = p.a[v], y = p.a[v + 1], z = p.a[v + 2];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    for (let t = i * 3; t < j * 3; t++) {
      const v = list[t] * p.s + p.o;
      r = Math.max(r, (p.a[v] - cx) ** 2 + (p.a[v + 1] - cy) ** 2 + (p.a[v + 2] - cz) ** 2);
    }
    (first[l] = i * 3), (many[l] = (j - i) * 3);
    (ball[l * 4] = cx * p.by), (ball[l * 4 + 1] = cy * p.by), (ball[l * 4 + 2] = cz * p.by), (ball[l * 4 + 3] = Math.sqrt(r) * p.by * 1.0001);
    if (l % 8 === 7) yield;
  }
  return { index: indexOf(list, P.count), n, first, many, ball };
}

// ---- in view? ----------------------------------------------------------------------------------------------------------

/** A frustum's six sides, four numbers each: how far a point is inside them. */
function sides(frustum, out) {
  frustum.planes.forEach(({ normal: v, constant }, i) => ((out[i * 4] = v.x), (out[i * 4 + 1] = v.y), (out[i * 4 + 2] = v.z), (out[i * 4 + 3] = constant)));
}
const touches = (V, x, y, z, r) => {
  for (let i = 0; i < 24; i += 4) if (V[i] * x + V[i + 1] * y + V[i + 2] * z + V[i + 3] < -r) return false;
  return true;
};
/** Balls (x y z r, one after another) through a mesh's place in the world. */
function carry(from, n, m, to) {
  const big = Math.sqrt(Math.max(m[0] ** 2 + m[1] ** 2 + m[2] ** 2, m[4] ** 2 + m[5] ** 2 + m[6] ** 2, m[8] ** 2 + m[9] ** 2 + m[10] ** 2));
  for (let i = 0; i < n * 4; i += 4) {
    const x = from[i], y = from[i + 1], z = from[i + 2];
    (to[i] = m[0] * x + m[4] * y + m[8] * z + m[12]), (to[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]), (to[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]);
    to[i + 3] = from[i + 3] * big;
  }
}
/** A place as it was? If not, that's how it is from here on. */
const placed = (at, m) => {
  let is = true;
  for (let i = 0; i < 16; i++) if (at[i] !== m[i]) (at[i] = m[i]), (is = false);
  return is;
};
/** What's behind it shows through, so the order its triangles come in shows too. (Added light is the same in any order.) */
const seenThrough = (m) => m.transparent && m.blending !== THREE.AdditiveBlending;
let dots = 1; // (how wide a dot of this picture is, × a headset's: a screen's are finer)
const dotOf = (m) => dots * (m && (m.blending === THREE.AdditiveBlending || m.isMeshBasicMaterial) ? SPARK : DOT);
const ballOf = (o) => {
  const has = o.boundingSphere !== undefined ? o : o.geometry;
  if (!has.boundingSphere) has.computeBoundingSphere();
  return has.boundingSphere;
};
const F = new THREE.Frustum(), PM = new THREE.Matrix4(), B = new THREE.Sphere();

/** A mesh with no index, but for faces that share no points: with one, its points are worked out once each. */
function* joined(geo, flat) {
  if (geo.index || flat) return { index: geo.index };
  const to = yield* same(geo);
  return { index: indexOf(to, to.length) };
}
/** What's made of a geometry, and what of it is kept for the next visit. */
const HOW = { lots: (g) => cut(g), lotsFlat: (g) => cut(g, false, true), asIs: (g) => cut(g, true), asIsFlat: (g) => cut(g, true, true), rows: (g) => joined(g), rowsFlat: (g) => joined(g, true) };
const KEPT = Object.fromEntries(Object.keys(HOW).map((k) => [k, new WeakMap()]));

/** A renderer's own: what's heavy in what it draws, and how much of it goes to the chip. */
export function createThin(r) {
  const g = r.getContext(), some = g.getExtension("WEBGL_multi_draw");
  const known = new WeakMap(), again = new WeakMap(), stays = new WeakMap(), wait = [], unread = new Set(), lots = new Set(), places = new Set(), byThing = new WeakMap(), byShape = new WeakMap(), all = new Set();
  const has = Object.fromEntries(Object.keys(HOW).map((k) => [k, new WeakMap()]));
  const V = new Float64Array(24), W = new Float64Array(24), Y = new Float64Array(24), eye = new THREE.Vector3(), turn = new Float64Array(14), AT = new Int32Array(4096), aim = new Float64Array(16);
  const used = []; // (those that gave way to what's left of them in this picture)
  let job = null, rested = 0, pic = 0, main = null, light = 0, farthest = 4000, own = null, asks = null, pick = new Uint32Array(4096);

  /** Something of the scene's: is it worth it? (Looked into bit by bit: work().) */
  function meet(o) {
    if (!o.isMesh || o.isSkinnedMesh || o.isBatchedMesh || Array.isArray(o.material) || known.get(o) === o.geometry) return;
    known.set(o, o.geometry);
    const { geometry: geo, material: m } = o, P = geo?.attributes?.position;
    if (!P || geo.isInstancedBufferGeometry || Object.keys(geo.morphAttributes).length || m.wireframe || o.morphTexture || (again.get(geo) ?? 0) > 2) return;
    if (Object.values(geo.attributes).some((t) => t.data?.isInstancedInterleavedBuffer || t.meshPerAttribute > 1)) return;
    const t = (geo.index ?? P).count / 3;
    if (o.isInstancedMesh ? o.instanceMatrix.count > 2 && t * o.instanceMatrix.count >= HEAVY : t >= HEAVY) wait.push(o);
  }
  const shaders = (m) => r.properties.get(m).programs;
  /**
   * What a material's shaders for the headset say, all of them taken together (null: none is there yet). many: only what's
   * made for many places, or only what isn't. Reading one takes a while: in the middle of a picture (now: false) it's put off.
   */
  function saysOf(m, many = null, now = true) {
    let said = null;
    for (const p of shaders(m)?.values() ?? []) {
      let s = SAID.get(p.vertexShader);
      if (typeof s === "string") {
        if (!now) return unread.add(m), null;
        try {
          // (one made for a bunch says nothing of a thing alone)
          const text = live(s);
          s = /^[ \t]*#[ \t]*define[ \t]+USE_BATCHING\b/m.test(s) ? { batch: true } : { ...reads(s, text), flat: FACES.has(p.fragmentShader), bunch: bunches(s, text) && !ALONE.has(p.fragmentShader) };
        } catch {
          s = { stays: false }; // (a text this can't read: its points may be anywhere)
        }
        SAID.set(p.vertexShader, s);
      }
      if (s && !s.batch && (many === null || s.many === many)) said = said ? { stays: said.stays && s.stays, less: said.less || s.less, rows: said.rows || s.rows, ids: said.ids || s.ids, flat: said.flat || s.flat, bunch: said.bunch && s.bunch } : s;
    }
    return said;
  }
  /** Whether only some of a thing may be drawn, by what its shaders say. */
  const may = (o, s) => s.stays && !s.ids && (o.isInstancedMesh ? s.rows : !s.less);
  /** What's made from a geometry is made once, for all that have it, and goes when it does. */
  function* from(geo, kind) {
    const by = has[kind];
    if (by.has(geo)) return by.get(geo);
    let made = KEPT[kind].get(geo);
    if (!made || !asWas(made)) {
      // (as it is before that begins. Points that were taken together were the same in everything, and have to stay so)
      const { index, drawRange: { start, count } } = geo, joins = !index && !kind.endsWith("Flat"), was = { index, version: index?.version, start, count, joins, of: Object.entries(geo.attributes).filter(([k, t]) => k === "position" || (joins && !t.isInstancedBufferAttribute)).map(([k, t]) => [k, t, store(t).version]) };
      KEPT[kind].set(geo, (made = Object.assign(yield* HOW[kind](geo), { geo, was })));
    }
    const s = { ...made, users: new Set(), shape: null };
    by.set(geo, s), all.add(s);
    // (event: it's the game that has done with it. Then its points go off the chip as well: three.js may know them by this shape alone)
    s.gone = (event) => {
      geo.removeEventListener("dispose", s.gone), by.delete(geo), all.delete(s);
      for (const e of s.users) leave(e);
      if (s.shape) event ? s.shape.dispose() : drop(s.shape, s.index !== geo.index);
    };
    geo.addEventListener("dispose", s.gone);
    return s;
  }
  function asWas({ geo, was }) {
    if (geo.index !== was.index || geo.index?.version !== was.version || geo.drawRange.start !== was.start || geo.drawRange.count !== was.count) return false;
    for (const [k, t, v] of was.of) if (geo.attributes[k] !== t || store(t).version !== v) return false;
    if (was.joins) for (const k in geo.attributes) if (!geo.attributes[k].isInstancedBufferAttribute && !was.of.some((a) => a[0] === k)) return false;
    return true;
  }
  /** Off the chip again, but for what's the game's own: its points (and its index). */
  function drop(shape, index) {
    const rows = byShape.get(shape)?.list ?? [];
    shape.attributes = Object.fromEntries(rows.map(([, mine], i) => [i, mine]));
    if (!index) shape.index = null;
    shape.dispose();
  }

  /** One entry for a thing, and only if it's still what was sorted: a game may give it another shape meanwhile (snow, near and far). */
  function enter(e, list) {
    const { o, s } = e, had = byThing.get(o);
    if (o.geometry !== s.geo || o.material !== e.m) return void (known.delete(o), meet(o));
    if (had) leave(had);
    s.users.add(e), list.add(e), byThing.set(o, e), known.set(o, s.geo);
  }
  function* take(o, { flat }) {
    const { geometry: geo, material: m } = o, as = flat && !geo.index ? "Flat" : "", kinds = shaders(m)?.size;
    if (o.isInstancedMesh) {
      const s = yield* from(geo, `rows${as}`), e = { o, s, m, kinds, in: 0, seen: false, n: -1, at: new Float64Array(16), rows: [], says: [], names: 0, balls: null, ball: new Float64Array(4), eyes: null, shade: null, byPic: 0, calm: 0, culled: true };
      return enter(e, places);
    }
    if (store(geo.attributes.position).usage !== THREE.StaticDrawUsage) return;
    const s = yield* from(geo, `${seenThrough(m) ? "asIs" : "lots"}${as}`);
    if (s.n < 3 || s.n > AT.length) return;
    s.shape ??= Object.assign(new THREE.BufferGeometry(), { attributes: geo.attributes, index: s.index });
    const side = () => ({ pic: 0, n: 0, from: new Int32Array(s.n), many: new Int32Array(s.n) });
    const e = { o, s, m, kinds, through: seenThrough(m), in: 0, at: new Float64Array(16).fill(NaN), balls: new Float32Array(s.n * 4), eyes: side(), shade: side() };
    enter(e, lots);
  }
  /** Is it as it was when it was taken? If not, it's drawn as ever again, and taken anew. (One whose points go on changing: not for ever.) */
  function fits(e) {
    const { o, s } = e;
    if (!asWas(s)) {
      const them = [...s.users];
      again.set(s.geo, (again.get(s.geo) ?? 0) + 1), s.gone();
      for (const x of them) meet(x.o);
      return false;
    }
    let as = o.geometry === s.geo && o.material === e.m && !e.m.wireframe && (e.through ?? false) === (o.isInstancedMesh ? false : seenThrough(e.m));
    const n = shaders(e.m)?.size;
    if (as && e.kinds !== n) {
      // (another shader for it: does that one leave its points alone too? Till it's been read, it's drawn as it was)
      const says = saysOf(e.m, o.isInstancedMesh === true, false);
      if (says) (as = may(o, says)), (e.kinds = n);
      else as = n > 0;
    }
    if (as) return true;
    leave(e), meet(o);
    return false;
  }
  /** Drawn as ever again. */
  function leave(e) {
    back(e), lots.delete(e), places.delete(e), e.s.users.delete(e);
    if (known.get(e.o) === e.s.geo) known.delete(e.o);
    if (byThing.get(e.o) === e) byThing.delete(e.o);
    for (const k of [e.eyes, e.shade]) if (k?.shape) k.shape === e.s.shape || drop(k.shape, false);
  }
  /** In a picture: as the game has it again. */
  function back(e) {
    const { o, s } = e;
    if (e.in !== pic) return;
    if (o.geometry === s.shape || o.geometry === e.eyes?.shape || o.geometry === e.shade?.shape) o.geometry = s.geo;
    if (o.isInstancedMesh) o.frustumCulled = e.culled;
    e.in = 0;
  }

  // ---- one that stands in many places ----------------------------------------------------------------------------------

  /** Where each of them is, as balls in the world. */
  function measure(e) {
    const { o } = e, { center: c, radius } = ballOf({ geometry: o.geometry }), a = o.instanceMatrix.array, n = o.count;
    // (what it has one of for each place it stands. Other ones than before: other shapes)
    const list = [["instanceMatrix", o.instanceMatrix], ["instanceColor", o.instanceColor], ...Object.entries(o.geometry.attributes)].filter(([, t]) => t?.isInstancedBufferAttribute);
    if (list.length !== e.rows.length || list.some(([, t], i) => t !== e.rows[i][1])) {
      for (const k of [e.eyes, e.shade]) if (k) k.shape === e.s.shape ? (e.s.shape = null) : 0, drop(k.shape, false);
      e.eyes = e.shade = null;
    }
    (e.rows = list), (e.says = list.map(([, t]) => t.version)), (e.color = o.instanceColor), (e.names = Object.keys(o.geometry.attributes).length), (e.n = n);
    if (!e.balls || e.balls.length < n * 4) e.balls = new Float32Array(o.instanceMatrix.count * 4);
    const b = e.balls, w = e.ball;
    for (let i = 0, j = 0, k = 0; i < n; i++, j += 16, k += 4) {
      (b[k] = a[j] * c.x + a[j + 4] * c.y + a[j + 8] * c.z + a[j + 12]), (b[k + 1] = a[j + 1] * c.x + a[j + 5] * c.y + a[j + 9] * c.z + a[j + 13]), (b[k + 2] = a[j + 2] * c.x + a[j + 6] * c.y + a[j + 10] * c.z + a[j + 14]);
      b[k + 3] = radius * Math.sqrt(Math.max(a[j] ** 2 + a[j + 1] ** 2 + a[j + 2] ** 2, a[j + 4] ** 2 + a[j + 5] ** 2 + a[j + 6] ** 2, a[j + 8] ** 2 + a[j + 9] ** 2 + a[j + 10] ** 2));
    }
    placed(e.at, o.matrixWorld.elements), carry(b, n, e.at, b);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < n * 4; k += 4) {
      const x = b[k], y = b[k + 1], z = b[k + 2], q = b[k + 3];
      // (put away: it has no size. Or no place that's a number, and then it's nowhere)
      if (!(q > 0 && Number.isFinite(x + y + z + q))) {
        b[k + 3] = -1;
        continue;
      }
      (x0 = Math.min(x0, x - q)), (y0 = Math.min(y0, y - q)), (z0 = Math.min(z0, z - q)), (x1 = Math.max(x1, x + q)), (y1 = Math.max(y1, y + q)), (z1 = Math.max(z1, z + q));
    }
    if (x1 >= x0) (w[0] = (x0 + x1) / 2), (w[1] = (y0 + y1) / 2), (w[2] = (z0 + z1) / 2), (w[3] = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    else w[3] = -Infinity;
    if (e.eyes) e.eyes.good = false;
  }
  /** All of it as it was measured? */
  function current(e) {
    const { o, rows, says } = e, { attributes: A } = o.geometry;
    if (e.n !== o.count || rows[0]?.[1] !== o.instanceMatrix || e.color !== o.instanceColor) return false;
    for (let i = 0; i < says.length; i++) if (rows[i][1].version !== says[i] || (rows[i][0] in A && A[rows[i][0]] !== rows[i][1])) return false;
    let names = 0;
    for (const _ in A) names++;
    if (names !== e.names) return false;
    for (let i = 0, m = o.matrixWorld.elements; i < 16; i++) if (e.at[i] !== m[i]) return false;
    return true;
  }
  /** A shape for some of its places: the game's own points, and rows of its own for the places. */
  function side(e) {
    const { o, s } = e, shape = new THREE.BufferGeometry(), list = [];
    for (const [name, t] of Object.entries(s.geo.attributes)) if (!t.isInstancedBufferAttribute) shape.setAttribute(name, t);
    for (const [name, t] of e.rows) {
      const mine = new THREE.InstancedBufferAttribute(new t.array.constructor(o.instanceMatrix.count * t.itemSize), t.itemSize, t.normalized).setUsage(THREE.DynamicDrawUsage);
      (mine.gpuType = t.gpuType), list.push([t, mine]), shape.setAttribute(name, mine);
    }
    shape.setIndex(s.index), shape.setDrawRange(s.was.start, s.was.count);
    s.shape ??= shape; // (the one that takes a joined index along when the game's done with it)
    const k = { shape, list, n: 0, good: false, eye: new THREE.Vector3(), turn: new Float64Array(14), step: 0, bend: 0, pic: 0 };
    byShape.set(shape, k);
    return k;
  }
  /** Its places that keep(x, y, z, r) holds for, in their order. */
  function fill(k, e, keep) {
    const { balls: b, n } = e;
    let m = 0;
    if (pick.length < n) pick = new Uint32Array(n * 2);
    for (let i = 0; i < n; i++) if (keep(b[i * 4], b[i * 4 + 1], b[i * 4 + 2], b[i * 4 + 3])) pick[m++] = i;
    if (m) for (const [t, mine] of k.list) {
      const { itemSize: q, array: a } = t, to = mine.array;
      for (let i = 0, j = 0; i < m; i++) for (let v = pick[i] * q, z = v + q; v < z; v++) to[j++] = a[v];
      mine.clearUpdateRanges(), mine.addUpdateRange(0, m * q), (mine.needsUpdate = true);
    }
    (k.n = m), (k.good = true);
  }
  /** Those your eyes may see, until you've moved or turned a little: so not all of them gone through for every picture. */
  function choose(e) {
    const k = (e.eyes ??= side(e)), w = e.ball, slow = e.calm > 20;
    if (k.good && pic - k.pic < 400 && k.eye.distanceTo(eye) <= k.step && k.turn[9] === turn[9] && k.turn[10] === turn[10] && k.turn[11] === turn[11] && k.turn[12] === turn[12] && k.turn[13] === turn[13]) {
      let t = 0;
      for (let i = 0; i < 9; i++) t += k.turn[i] * turn[i];
      if ((t - 1) / 2 >= Math.cos(k.bend) - 1e-12) return;
    }
    // (one that moves is gone through every time. One that's far off can wait longer: a step is less there)
    const step = slow ? Math.min(40, Math.max(0.75, (Math.hypot(w[0] - eye.x, w[1] - eye.y, w[2] - eye.z) - w[3]) * 0.03)) : 0, bend = slow ? 0.09 + (e.o.id % 6) * 0.017 : 0;
    const { x: ex, y: ey, z: ez } = eye, dot = dotOf(e.m);
    fill(k, e, (x, y, z, q) => {
      if (!(q > 0)) return false;
      const d = Math.hypot(x - ex, y - ey, z - ez), room = q * 1.2 + step + d * bend;
      if (q < dot * (d - step) || d - q - step > farthest) return false;
      for (let i = 0; i < 16; i += 4) if (V[i] * x + V[i + 1] * y + V[i + 2] * z + V[i + 3] < -room) return false;
      return true;
    });
    (k.step = step), (k.bend = bend), (k.pic = pic), k.eye.copy(eye), k.turn.set(turn);
  }
  /** Those whose shadow falls in the light's box. */
  function casts(e, frustum) {
    const { o } = e;
    if (e.byPic === pic) return (o.geometry = e.s.geo), true; // (a second light, or a lamp's next side, and a row goes to the chip once a picture: all of them)
    sides(frustum, Y), (e.byPic = pic);
    const k = (e.shade ??= side(e));
    fill(k, e, (x, y, z, q) => q > 0 && touches(Y, x, y, z, q * 1.2));
    o.geometry = k.shape;
    return k.n > 0;
  }

  // ---- a picture -------------------------------------------------------------------------------------------------------

  /** What's left of a heavy thing takes its place for this picture. (Only of one three.js has come to: with most of a world out of your view that's a few of them.) */
  function ready(e) {
    if (!fits(e)) return false;
    const { o, s } = e;
    (e.in = pic), used.push(e);
    if (!o.isInstancedMesh) return (s.shape.boundingSphere = ballOf({ geometry: s.geo })), (o.geometry = s.shape), true;
    if (current(e)) e.calm++;
    else measure(e), (e.calm = 0);
    const w = e.ball;
    if ((e.seen = touches(V, w[0], w[1], w[2], w[3] * 1.2))) choose(e);
    ballOf(o); // (three.js's own for the whole of it, for its order: worked out while all of them are there)
    (e.culled = o.frustumCulled), (o.frustumCulled = true);
    if (e.seen) o.geometry = e.eyes.shape;
    return true;
  }
  /** three.js asks each mesh whether it's in view; then, for the shadows, whether it's in the light's box. */
  function inView(frustum) {
    main ??= frustum;
    const e = byThing.get(this);
    if (e && this.isInstancedMesh && (e.in === pic || ready(e))) return frustum === main ? e.seen && e.eyes.n > 0 : casts(e, frustum);
    B.copy(ballOf(this)).applyMatrix4(this.matrixWorld);
    if (!frustum.intersectsSphere(B) || (frustum === main && B.radius < dotOf(this.material) * B.center.distanceTo(eye) && still(this.material))) return false;
    if (e && !this.isInstancedMesh && e.in !== pic) ready(e);
    return true;
  }
  /** Whether a material's points stay where they are (one that grows with the distance is never too small). */
  function still(m) {
    if (Array.isArray(m)) return m.every(still);
    const n = shaders(m)?.size, had = stays.get(m);
    if (had && had.n === n) return had.is;
    const says = saysOf(m, null, false);
    if (says) stays.set(m, { n, is: says.stays });
    return says ? says.stays : false;
  }
  /** The lots of a mesh inside some sides, as runs. (Small ones too: a tower far off is made of nothing else.) */
  function runs(e, k, S) {
    const { s, balls: b } = e;
    if (!placed(e.at, e.o.matrixWorld.elements)) carry(s.ball, s.n, e.at, b);
    let n = 0, last = -2;
    for (let i = 0, j = 0; i < s.n; i++, j += 4) {
      if (!touches(S, b[j], b[j + 1], b[j + 2], b[j + 3])) continue;
      if (last === i - 1) k.many[n - 1] += s.many[i];
      else (k.from[n] = s.first[i]), (k.many[n++] = s.many[i]);
      last = i;
    }
    k.n = n;
  }
  /** three.js's one way to draw a thing, with what's left of it. (No scene: it's a shadow.) */
  function draws(camera, scene, geo, m, o, group) {
    const e = byThing.get(o);
    if (!e || e.in !== pic) return own.call(this, camera, scene, geo, m, o, group);
    if (o.isInstancedMesh) {
      const k = byShape.get(geo), was = o.count;
      if (k && !k.n) return;
      o.count = k ? k.n : e.n;
      const got = own.call(this, camera, scene, geo, m, o, group);
      return (o.count = was), got;
    }
    // (each light looks at a place of its own, and a lamp six ways one after the other, with the same camera)
    if (!scene && !placed(aim, PM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements)) light++, sides(F.setFromProjectionMatrix(PM, camera.coordinateSystem, camera.reversedDepth), W);
    const k = scene ? e.eyes : e.shade, now = scene ? pic : light;
    if (k.pic !== now) runs(e, k, scene ? V : W), (k.pic = now);
    if (!k.n) return;
    // (the first run as three.js does it, which sets it all up; the others in one go)
    (geo.drawRange.start = k.from[0]), (geo.drawRange.count = k.many[0]);
    // (false: its shader isn't there yet, engine/patient.js, and the chip holds another thing's)
    if (own.call(this, camera, scene, geo, m, o, group) === false || k.n === 1) return;
    const { array } = geo.index, size = array.BYTES_PER_ELEMENT, type = size === 2 ? g.UNSIGNED_SHORT : g.UNSIGNED_INT;
    let sum = 0;
    for (let i = 1; i < k.n; i++) (AT[i - 1] = k.from[i] * size), (sum += k.many[i]);
    if (some) some.multiDrawElementsWEBGL(g.TRIANGLES, k.many, 1, type, AT, 0, k.n - 1);
    else for (let i = 1; i < k.n; i++) g.drawElements(g.TRIANGLES, k.many[i], type, AT[i - 1]);
    r.info.update(sum, g.TRIANGLES, 1), r.info.render.calls--;
  }

  /** Heavy things made ready, for about so many ms. → whether there's more to do now. */
  function work(ms) {
    const t = performance.now(), over = () => performance.now() - t >= ms;
    for (const m of unread) if (unread.delete(m), saysOf(m), over()) return true;
    for (let idle = 0; ; ) {
      if (!job) {
        if (idle >= wait.length) return false;
        const o = wait.shift(), says = known.get(o) === o.geometry ? saysOf(o.material, o.isInstancedMesh === true) : { stays: false };
        if (!says) wait.push(o), idle++; // (its shader isn't there yet: another time)
        else if (may(o, says)) (job = take(o, says)), (idle = 0);
      } else {
        let done = true;
        try {
          ({ done } = job.next());
        } catch {} // (one that can't be sorted is drawn whole, as ever)
        if (done) job = null;
      }
      if (over()) return Boolean(job) || idle < wait.length;
    }
  }
  /** Whether a thing is in the world (or what it's in). */
  function home(o) {
    while (o.parent) o = o.parent;
    return o.isScene;
  }

  return {
    meet,
    work,
    /** A material's shaders are in: read now, there's no time for it in a picture. */
    read: (m) => void saysOf(m),
    /** What they say of a thing that's alone in its place (null: not there yet). */
    says: (m) => saysOf(m, false),
    /** Both eyes' view (or a screen's), for this picture. dot: how wide one of its dots is, × a headset's. */
    look(both, dot = 1) {
      pic++, aim.fill(NaN), (dots = dot);
      sides(F.setFromProjectionMatrix(PM.multiplyMatrices(both.projectionMatrix, both.matrixWorldInverse), THREE.WebGLCoordinateSystem, both.reversedDepth), V);
      eye.setFromMatrixPosition(both.matrixWorld), (farthest = both.far);
      const m = both.matrixWorld.elements, p = both.projectionMatrix.elements;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) turn[i * 3 + j] = m[i * 4 + j];
      (turn[9] = p[0]), (turn[10] = p[5]), (turn[11] = p[8]), (turn[12] = p[9]), (turn[13] = farthest);
      return eye;
    },
    /** Whether a ball [x, y, z, r] is in it. */
    sees: (b) => touches(V, b[0], b[1], b[2], b[3]),
    /** Then, with everything in its place: three.js is told of what's left of each heavy thing as it comes to it (ready). */
    before() {
      // (of one that's always drawn it never asks whether it's in view: those now)
      for (const list of [lots, places]) for (const e of list) {
        let top = e.o;
        if (top.frustumCulled) continue;
        while (top.visible && top.parent) top = top.parent;
        if (top.visible && top.isScene) ready(e); // (not one that's off, or taken out)
      }
      (own = r.renderBufferDirect), (r.renderBufferDirect = draws);
      (asks = THREE.Mesh.prototype.intersectsFrustum), (THREE.Mesh.prototype.intersectsFrustum = inView);
    },
    /** After it: all as the game has it. */
    after() {
      if (own) r.renderBufferDirect = own;
      if (asks) THREE.Mesh.prototype.intersectsFrustum = asks;
      own = asks = null;
      for (const e of used) back(e);
      used.length = 0;
    },
    /**
     * Between two pictures: a little of what has joined since, and now and then what has gone is let go of. (The longer a
     * picture takes, the more: there's time then, and that's just where the next ones have to get lighter.)
     */
    rest() {
      const t = performance.now(), ms = Math.max(0.5, Math.min(3, (t - rested) * 0.04));
      rested = t;
      if (job || unread.size || pic % 16 === 0) work(ms);
      if (pic % 600) return;
      for (const list of [lots, places]) for (const e of list) home(e.o) || leave(e);
      for (const s of all) s.users.size || s.gone();
      for (let i = wait.length; i--; ) if (!home(wait[i])) known.delete(wait[i]), wait.splice(i, 1);
    },
    lots, places, wait,
    stop() {
      for (const s of all) s.gone();
      (wait.length = 0), (job = null), unread.clear();
    },
  };
}
