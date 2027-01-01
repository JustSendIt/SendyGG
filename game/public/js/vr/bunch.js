// What's small goes in bunches. In a picture of a town there are seven stickers on each of a dozen cars, the four parts of
// every gun on the ground, forty wheels: each was handed to the chip on its own, once for each eye, with all there is to say
// about it, and a headset's processor takes longer for that than for anything else in a picture. Here whatever is of one
// stuff (one material, its points kept the same way) goes over in one send, each at its own place, which the chip looks up
// (three.js's BatchedMesh). It's the same material that draws it, so it looks the same; and the scene stays as the game has
// it, only three.js's list of what's to be drawn gets shorter.
//
// And the sky goes last of all that's solid, not first: then it's painted only where there's sky to see, not under half a town.
//
//   const B = createBunches(renderer, says, oops)   says(material): what its shaders say of one thing alone (vr/thin.js), or
//                                                   null: they aren't there yet
//   for (const o of B.meant(scene)) …               ahead, before a place is shown: something of every bunch there'll be, for
//                                                   its shader to be made and used once; B.asked(o): it's on its way
//   B.round(scene, target, eye, paint)              the picture itself
//   B.rest(ask)                                     after it: what has come up since. ask(o): have its shader made
//   B.stop()
import * as THREE from "three";
import { SEE } from "./see.js";

/** As many of one stuff in a picture, and they go together from then on. */
export const TOGETHER = 3;
const POINTS = 12000; // of one thing, at most: a big one is worth a send of its own
const MOST = 180000; // of a whole bunch: past that it starts over, with what's in view then
const LATELY = 90; // pictures
const TAKES = 4000; // points taken into bunches between two pictures, about
const STEP = 32; // m: from how far off places are counted (from the middle of an island they'd be too coarse at arm's length)
const [BEFORE, AFTER] = [THREE.Object3D.prototype.onBeforeRender, THREE.Object3D.prototype.onAfterRender], f32 = Math.fround;

/** A bunch: which of it are drawn is said once a picture, for both eyes (three.js would go through all of it for each). */
class Bunch extends THREE.BatchedMesh {
  bunch = true;
  onBeforeRender() {}
  onBeforeShadow() {}
}

// ---- who may ------------------------------------------------------------------------------------------------------------

const store = (t) => t.data ?? t;
/** How a shape's points are kept, in a word; "": it can't join. (Only shapes that keep them the same way go together.) */
export function layoutOf(geo) {
  const P = geo.attributes.position, { start, count } = geo.drawRange, list = Object.entries(geo.attributes);
  if (!P || P.count > POINTS || geo.isInstancedBufferGeometry || start > 0 || count < (geo.index ?? P).count || Object.keys(geo.morphAttributes).length) return "";
  if (list.some(([, t]) => t.isInstancedBufferAttribute || t.data?.isInstancedInterleavedBuffer || store(t).usage !== THREE.StaticDrawUsage || !store(t).array || t.count !== P.count)) return "";
  return `${geo.index ? "i" : ""}|${list.map(([k, t]) => `${k}${t.itemSize}${store(t).array.constructor.name}${t.normalized ? "n" : ""}`).sort().join()}`;
}
/** Another number whenever a shape's points have changed. */
function versionOf(geo) {
  let v = geo.index ? geo.index.version : 0;
  for (const k in geo.attributes) v += store(geo.attributes[k]).version;
  return v;
}
/**
 * Whether what's of this material may go together: solid (the nearest shows, whichever was drawn first), or a sticker, which
 * lies on something solid (or a light on it: a car's beams on the road). All else you see through has to be drawn from the
 * back to the front, one by one.
 */
export function goes(m) {
  if (Array.isArray(m) || m.wireframe || m.transmission > 0 || m.stencilWrite || !m.depthTest || !m.colorWrite || m.depthFunc !== THREE.LessEqualDepth) return false;
  return m.transparent ? (m.blending === THREE.NormalBlending || m.blending === THREE.AdditiveBlending) && !m.depthWrite && m.polygonOffset && m.polygonOffsetFactor < 0 : m.depthWrite && m.blending !== THREE.AdditiveBlending;
}
/** (a mirrored one has its faces turned round, and that's said for one send at a time) */
const mirrored = (e) => e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2]) < 0;

// ---- three.js's list ------------------------------------------------------------------------------------------------------

/** Solid, and nothing else: wherever it is, nothing that was drawn before shows. */
const solid = (m) => m.depthTest && m.depthWrite && m.colorWrite && m.depthFunc === THREE.LessEqualDepth && (m.blending === THREE.NormalBlending || m.blending === THREE.NoBlending) && !m.stencilWrite;
/** The sky (a box round your eyes, as far off as can be) goes behind as many solid things as come one after the other. */
function skyLast(list, sky) {
  let to = 1;
  while (to < list.length && solid(list[to].material)) to++;
  for (let i = 1; i < to; i++) list[i - 1] = list[i];
  (list[to - 1] = sky), (sky.material.depthTest = true);
}

const HEARS = new WeakMap(); // renderer → { scene, full(list), sky }: who's told when that scene's list for a picture is complete
function listen(r) {
  const h = HEARS.get(r) ?? HEARS.set(r, { lists: null, scene: null, full: null, sky: null }).get(r);
  if (h.lists === r.renderLists) return h; // (others once the chip has started again)
  const { get } = (h.lists = r.renderLists), heard = new WeakSet();
  h.lists.get = (scene, depth) => {
    const L = get(scene, depth);
    if (scene !== h.scene || depth !== 0 || heard.has(L)) return L;
    const { finish, unshift } = L;
    heard.add(L), (L.finish = () => (h.full?.(L), finish()));
    // (three.js has the sky ready once the list is sorted, and puts it first)
    L.unshift = (o, geo, m, ...more) => {
      unshift(o, geo, m, ...more);
      if (h.full && L.opaque[0]?.object === o && m.name === "BackgroundCubeMaterial") skyLast(L.opaque, L.opaque[0]), (h.sky = m);
    };
    return L;
  };
  return h;
}

export function createBunches(r, says, oops = () => {}) {
  const pool = Object.assign(new THREE.Group(), { name: "bunches" }), all = new Set(), of = new WeakMap(), layouts = new WeakMap(), mine = new WeakMap(), few = new Set();
  let recs = new WeakMap(), bad = 0, pic = 0, ax = 0, ay = 0, az = 0;

  /** The bunch a thing would go in (null: none), looked up once for as long as it stays what it is. */
  function bunchOf(o, m, geo, order) {
    const had = recs.get(o);
    if (had !== undefined && had.m === m && had.geo === geo && had.order === order && had.shade === o.receiveShadow && had.mask === o.layers.mask) return had.g;
    const k = { m, geo, order, shade: o.receiveShadow, mask: o.layers.mask, g: null };
    recs.set(o, k);
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || o.onBeforeRender !== BEFORE || o.onAfterRender !== AFTER || !goes(m)) return null;
    if (!layouts.has(geo)) layouts.set(geo, layoutOf(geo));
    const how = layouts.get(geo);
    if (!how) return null;
    const key = `${how}|${order}|${k.shade}|${k.mask}`, by = of.get(m) ?? of.set(m, new Map()).get(m);
    // (state: 0 too few so far, 1 its shader is being made, 2 goes together, -1 never)
    if (!by.has(key)) by.set(key, { m, order, shade: k.shade, mask: k.mask, state: 0, asked: false, mesh: null, shape: null, want: new Set(), item: null, n: 0, bytes: 1, z: 0, fresh: false, tight: false, pic: 0, seen: 0, born: 0, over: 0, gone: null });
    return (k.g = by.get(key));
  }

  // ---- a bunch's own things ---------------------------------------------------------------------------------------------
  /** The first one drawn has the first place, and so on; as many as there's room for. */
  function room(o) {
    const { data } = o._indirectTexture.image;
    for (let i = 0; i < data.length; i++) data[i] = i;
    o._indirectTexture.needsUpdate = o._matricesTexture.needsUpdate = true;
  }
  /** Begun with this shape. → false: its shader doesn't do for that (or nobody knows yet) */
  function begin(g, geo) {
    const s = says(g.m);
    if (!s) return false;
    if (!s.bunch) return (g.state = -1), g.want.clear(), false;
    const P = geo.attributes.position.count, I = geo.index?.count ?? 0, o = new Bunch(32, Math.max(2048, P * 2), Math.max(4096, I * 2), g.m);
    Object.assign(o, { name: "bunch", receiveShadow: g.shade, renderOrder: g.order, frustumCulled: false, visible: false, matrixAutoUpdate: false, matrixWorldAutoUpdate: false, parent: pool });
    (o.layers.mask = g.mask), room(o), mine.set(o, g), all.add(g), pool.children.push(o);
    Object.assign(g, { mesh: o, shape: new WeakMap(), state: 1, asked: false, born: pic, pic }), g.want.clear(), take(g, geo);
    // (one of it, for its shader's first use: vr/firsts.js)
    const { start, count } = o.getGeometryRangeAt(0);
    (o._multiDrawStarts[0] = start * bytesOf(o)), (o._multiDrawCounts[0] = count), (o._multiDrawCount = 1), new THREE.Matrix4().toArray(o._matricesTexture.image.data, 0);
    g.m.addEventListener("dispose", (g.gone ??= () => drop(g)));
    return true;
  }
  const bytesOf = (o) => (o.geometry.index ? o.geometry.index.array.BYTES_PER_ELEMENT : 1);
  function drop(g) {
    all.delete(g), few.delete(g), g.m.removeEventListener("dispose", g.gone);
    const i = pool.children.indexOf(g.mesh);
    if (i >= 0) pool.children.splice(i, 1);
    if (g.mesh) g.mesh.dispose(), g.mesh.geometry.dispose();
    (g.mesh = g.shape = g.item = null), (g.state = 0), g.want.clear();
  }
  /** A shape joins. → false: there's no room left for it */
  function take(g, geo) {
    const o = g.mesh, P = geo.attributes.position.count, I = geo.index?.count ?? 0, turn = (g.shape.get(geo)?.turn ?? 0) + 1;
    if (o._nextVertexStart + P > MOST) return false;
    if (turn > 3) return layouts.set(geo, ""), g.shape.delete(geo), (recs = new WeakMap()), true; // (its points go on changing: alone from now on)
    if (o.unusedVertexCount < P || o.unusedIndexCount < I) o.setGeometrySize(Math.max(o._maxVertexCount * 2, o._nextVertexStart + P), Math.max(o._maxIndexCount * 2, o._nextIndexStart + I));
    const { start, count } = o.getGeometryRangeAt(o.addGeometry(geo));
    return g.shape.set(geo, { start, count, v: versionOf(geo), pic, turn }), true;
  }

  // ---- in a picture ------------------------------------------------------------------------------------------------------
  /** One of it goes on its bunch's list, at its place. → false: alone, this time */
  function put(g, o, geo, z) {
    const s = g.shape.get(geo), b = g.mesh, e = o.matrixWorld.elements, n = g.n;
    if (s === undefined || (s.pic !== pic && s.v !== versionOf(geo))) return g.want.add(geo), false;
    s.pic = pic;
    if (n >= b._maxInstanceCount) return (g.tight = true), false;
    if (mirrored(e)) return false;
    const A = b._matricesTexture.image.data, j = n * 16, x = f32(e[12] - ax), y = f32(e[13] - ay), t = f32(e[14] - az);
    let other = A[j + 12] !== x || A[j + 13] !== y || A[j + 14] !== t || A[j + 15] !== e[15];
    for (let i = 0; !other && i < 12; i++) other = A[j + i] !== f32(e[i]);
    if (other) {
      for (let i = 0; i < 12; i++) A[j + i] = e[i];
      (A[j + 12] = x), (A[j + 13] = y), (A[j + 14] = t), (A[j + 15] = e[15]), (g.fresh = true);
    }
    (b._multiDrawStarts[n] = s.start * g.bytes), (b._multiDrawCounts[n] = s.count), (g.n = n + 1);
    // (solid: as near as its nearest. Stickers: before all else you see through that's nearer than the farthest of them, for
    // they're as good as the solid things they lie on)
    g.z = n === 0 ? z : g.m.transparent ? Math.max(g.z, z) : Math.min(g.z, z);
    return true;
  }
  /** three.js's list for this picture is complete: what goes in a bunch is taken off it, for one of the whole bunch. */
  function gather(L, main) {
    // (they come last on it. One that isn't there takes nothing in, or that would be missing)
    for (const g of all) (g.item = null), (g.n = 0), (g.fresh = false), (g.bytes = bytesOf(g.mesh));
    for (const list of [L.opaque, L.transmissive, L.transparent]) while (list.length && list[list.length - 1].object.bunch === true) {
      const it = list.pop(), g = mine.get(it.object);
      if (g !== undefined) g.item = it;
    }
    if (!main) return;
    pool.visible = false; // (they throw no shadow, each thing throws its own; nor are they in what's reflected)
    for (const list of [L.opaque, L.transparent]) {
      let k = 0;
      for (let i = 0; i < list.length; i++) {
        const it = list[i], g = it.group === null && it.groupOrder === 0 ? bunchOf(it.object, it.material, it.geometry, it.renderOrder) : null;
        if (g !== null) {
          if (g.pic !== pic) (g.pic = pic), (g.seen = 0);
          g.seen++;
          if (g.state === 2) {
            if (g.item !== null && put(g, it.object, it.geometry, it.z)) continue;
          } else if (g.state === 0) few.add(g), g.want.add(it.geometry);
        }
        list[k++] = it;
      }
      list.length = k;
    }
    for (const g of all) {
      if (g.n === 0) continue;
      (g.item.z = g.z), (g.mesh._multiDrawCount = g.n), g.mesh.matrixWorld.makeTranslation(ax, ay, az);
      if (g.fresh) g.mesh._matricesTexture.needsUpdate = true;
      (g.m.transparent ? L.transparent : L.opaque).push(g.item);
    }
  }

  const off = () => SEE.lone || bad > 2;
  /** Every shader of its material is there. */
  const there = (m) => {
    for (const p of r.properties.get(m).programs?.values() ?? []) if (!p.isReady()) return false;
    return true;
  };
  return {
    all,
    meant(scene) {
      const many = new Map();
      if (!off()) scene.traverse((o) => {
        const g = o.isMesh && o.material && o.geometry?.attributes.position ? bunchOf(o, o.material, o.geometry, o.renderOrder) : null;
        if (g?.state === 0) many.set(g, (many.get(g) ?? 0) + 1), g.want.add(o.geometry);
      });
      for (const [g, n] of many) {
        const [geo, ...others] = g.want;
        if (n >= TOGETHER && begin(g, geo)) for (const x of others) g.want.add(x);
        else g.want.clear();
      }
      return [...all].map((g) => g.mesh);
    },
    asked(o) {
      const g = mine.get(o);
      if (g) g.asked = true;
    },
    round(scene, target, eye, paint) {
      if (off() || !r.renderLists) return paint();
      const h = listen(r), list = scene.children;
      pic++;
      // (places are counted from near you, and anew only once you've gone a way)
      if (Math.abs(eye.x - ax) > STEP || Math.abs(eye.y - ay) > STEP || Math.abs(eye.z - az) > STEP) (ax = Math.round(eye.x)), (ay = Math.round(eye.y)), (az = Math.round(eye.z));
      // (one there's been nothing of for a while isn't even asked for: what comes back goes alone in one picture)
      for (const g of all) g.mesh.visible = g.state === 2 && pic - g.pic < LATELY;
      (h.scene = scene), (pool.visible = true), list.push(pool);
      // (what's seen through frosted glass is a picture of its own on the way: whoever has that in it, gets all one by one)
      h.full = (L) => gather(L, r.getRenderTarget() === target && !L.transmissive.length);
      try {
        return paint();
      } catch (e) {
        throw (bad++, e);
      } finally {
        if (h.sky) h.sky.depthTest = false; // (as three.js has it)
        h.scene = h.full = h.sky = null;
        const i = list.lastIndexOf(pool);
        if (i >= 0) list.splice(i, 1);
      }
    },
    /** Takes in what has been asked to join, about so many points of it. → whether there's more */
    fill(points = TAKES) {
      for (const g of [...all]) for (const geo of g.want) {
        if (points <= 0) return true;
        g.want.delete(geo);
        if (!geo.attributes.position) continue;
        points -= geo.attributes.position.count;
        if (take(g, geo)) continue;
        // (full, of what was here before: it starts over. If that comes too often, it's too much for one)
        const over = pic - g.born < 2000 ? g.over + 1 : 0;
        drop(g), (g.over = over);
        if (over > 3) g.state = -1;
        else if (begin(g, geo)) (g.asked = true), (g.state = 2);
        break;
      }
      return false;
    },
    rest(ask) {
      if (off()) return;
      try {
        // (one new one at a time: to read what its shader says takes a moment)
        for (const g of few) {
          few.delete(g);
          const [geo] = g.want;
          g.want.clear();
          if (g.state !== 0 || g.seen < TOGETHER) continue;
          if (begin(g, geo)) ask(g.mesh), (g.asked = true);
          break;
        }
        for (const g of all) {
          if (g.state === 1 && g.asked && there(g.m)) g.state = 2;
          if (g.tight) (g.tight = false), g.mesh.setInstanceCount(g.mesh._maxInstanceCount * 2), room(g.mesh);
        }
        this.fill();
        // (one nobody has seen for a minute or so goes)
        if (pic % 512 === 0) for (const g of [...all]) if (pic - g.pic > 4096) drop(g);
      } catch (e) {
        bad++, oops(e);
      }
    },
    stop() {
      for (const g of [...all]) drop(g);
    },
  };
}
