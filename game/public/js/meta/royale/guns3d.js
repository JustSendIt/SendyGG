// Send Royale's guns, drawn: every gun in the arsenal modeled from its real-world parts in Sendy's toy finish (the
// shapes are gunparts.js's), its rarity a colored band (glowing on an epic or a legendary gun), the SEND sticker on its
// receiver. Its paint (the receiver, the handguard, the stock, the grip: a light and a graphite tone) is what a Vehicle
// wrap covers (wrap.js): your Sendling's wrap goes on your guns as it does on your rides, and everyone's on theirs. Held
// on your Sendling's hand (and on everyone's near you), a view model in first person; and the shots: tracers, muzzle
// flashes, sparks off walls and the ground, explosions. Pooled; nothing made per shot.
//
//   const g3 = createGuns3d({ meta, scene });
//   g3.model(id, rarity)               a new Group (muzzle forward along +z, grip at the origin, userData.muzzle) in its
//                                      own paint (the floor loot's: loot3d.js); null for an id the arsenal doesn't have
//   g3.hold(avatar, key, slot, wrap)   slot { id, rarity } | null: what that Sendling holds. wrap (optional): the wrap key
//                                      its guns wear from now on (null: their own paint). Left out: as last set for that
//                                      Sendling; until one is set, your own (meta.avatar) follows myWrap(), others none.
//   g3.wrap(avatar, wrap)              the same, on its own (undefined: back to that default)
//   g3.view(slot, on, wrap)            your first-person view model; wrap (optional) as hold's (left out: myWrap())
//   g3.viewWrap(wrap)                  the view model's wrap on its own (undefined: follows myWrap() again)
//   g3.tracer(o, end, color)  g3.flash(p, dir)  g3.spark(p, wall)  g3.boom(p)  g3.update(dt, t, camera, kick)
//
// (e.g. g3.hold(r.e.avatar, "royale-gun", slot, r.e.wrap ?? null) for a player: players.js keeps each one's wrap on its
// entity.) A wrap is laid in the model's own space, from three sides, at a skin's 0.6 to 0.9 tiles a meter (wrapskin.js):
// under one tile across a gun. So each gun's paint is built wrapUnits(id) times bigger (3 to 12: gunparts.js) and its
// mesh scaled back down by as much, and the skin's pattern repeats along a gun about as it does along a car, with
// nothing changed in wrap.js. Every paint material is plain (no vertex colors), so the skin shows at its own colors.
import { SEE } from "../../vr/see.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GUNS, RARITY_COLOR } from "./arsenal.js";
import { GUN_TONES, gunRecipe, wrapUnits } from "./gunparts.js";
import { neon, paint, toy } from "../mats.js";
import { brandMats } from "../brand.js";
import { myWrap, paintable, wrapVehicle } from "../wrap.js";

/** Where a gun's own middle is from the hand that aims it in VR (that hand's frame, -z ahead), m. */
export const HELD_AT = [0, 0.015, -0.05];
const HAND = 1.6; // a gun's size in a Sendling's hand (the Universe's toy scale)
const wrapKey = (w) => (typeof w === "string" && w ? w : null);

/** Rays of light from one point, each [the way it goes, the way it's wide, how long, how wide]: hot along its middle, nothing at its edges (its light adds to what's behind). */
function rays(list, hot = []) {
  const pos = [], col = [];
  const put = (p, k) => (pos.push(...p), col.push(k, k ** 1.35, k ** 2));
  for (const [u, v, len, wide] of list) {
    const at = (a, b) => u.map((n, i) => n * a + v[i] * b), c = at(0, 0), mid = at(len * 0.5, 0), tip = at(len, 0);
    for (const s of [1, -1]) {
      const edge = at(len * 0.24, wide * s);
      put(c, 1), put(edge, 0), put(mid, 0.5), put(mid, 0.5), put(edge, 0), put(tip, 0);
    }
  }
  for (const [p, k] of hot) put(p, k);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A muzzle flash: rays of fire round the bore and a tongue of it along the barrel (+z): a burst from behind the gun as from beside it. */
export function flashShape() {
  const list = [[[0, 0, 1], [1, 0, 0], 0.5, 0.06], [[0, 0, 1], [0, 1, 0], 0.5, 0.06]], hot = [];
  for (const [deg, len] of [[8, 0.25], [57, 0.16], [103, 0.22], [158, 0.15], [204, 0.24], [262, 0.17], [311, 0.2]]) {
    const a = (deg * Math.PI) / 180;
    list.push([[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], len, 0.034]);
  }
  for (let i = 0; i < 12; i++) for (const [r, n] of [[0, 0], [0.075, i], [0.075, i + 1]]) hot.push([[Math.cos((n * Math.PI) / 6) * r, Math.sin((n * Math.PI) / 6) * r, 0.01], r ? 0 : 1]);
  return rays(list, hot);
}

/** A spark: fine rays every way from its point (each two crossed ones, so it's a spark from wherever you look). */
export function sparkShape() {
  const list = [], n = 13;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = i * 2.4, u = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const v = new THREE.Vector3(0, 1, 0).cross(u).normalize(), w = u.clone().cross(v);
    for (const side of [v, w]) list.push([u.toArray(), side.toArray(), 0.1 + 0.09 * ((i * 0.618) % 1), 0.017]);
  }
  return rays(list);
}

export function createGuns3d({ meta, scene }) {
  const mat = toy(undefined, { vertexColors: true, rough: 0.45, metal: 0.55, name: "royale-gun" });
  // the paint, in two tones: a wrap's skin takes the place of both (wrap.js makes each one's wrapped twin, once a skin)
  const paintLight = paintable(toy(GUN_TONES.light, { rough: 0.34, rimStrength: 0.14, name: "royale-gun-paint" }));
  const paintDark = paintable(toy(GUN_TONES.dark, { rough: 0.4, rimStrength: 0.12, name: "royale-gun-paint2" }));
  const kits = new Map(); // id -> the paint (built big for the wrap), the sticker's planes
  const geos = new Map(); // id|rarity -> the detail with its band, or the glowing band apart
  function kitOf(id) {
    if (kits.has(id)) return kits.get(id);
    const R = gunRecipe(id), k = wrapUnits(id);
    const big = (g) => (g ? g.clone().scale(k, k, k) : null);
    const planes = R.stickers.flatMap((s) => [1, -1].map((sd) => new THREE.PlaneGeometry(s.w, s.h).rotateY((sd * Math.PI) / 2).translate(sd * s.x, s.y, s.z)));
    const K = { k, paint: big(R.paint), paint2: big(R.paint2), sticker: planes.length ? mergeGeometries(planes) : null };
    kits.set(id, K);
    return K;
  }
  function geoOf(id, rarity) {
    const r = RARITY_COLOR[rarity] ? rarity : 0, key = `${id}|${r}`;
    if (geos.has(key)) return geos.get(key);
    const R = gunRecipe(id), glow = r >= 3 && R.band;
    const G = { detail: R.band && !glow ? mergeGeometries([R.detail, paint(R.band.clone(), RARITY_COLOR[r], 1.15)]) : R.detail, glow: glow ? R.band : null, color: RARITY_COLOR[r] };
    geos.set(key, G);
    return G;
  }
  // a gun without its magazine, and the magazine alone (round its own middle): cut from the same points, for your own hands
  const cuts = new Map();
  let byOwn = false, magIn = null, fell = null, fallT = 0, latch = null, shell = null;
  function cutOf(key, M) {
    if (!M) return null;
    if (cuts.has(key)) return cuts.get(key);
    const [id, r] = key.split("|"), g = geoOf(id, Number(r)).detail, pick = (keep) => {
      const out = new THREE.BufferGeometry();
      for (const [n, a] of Object.entries(g.attributes)) {
        const k = a.itemSize, src = a.array, from = M.from * k, to = M.to * k;
        const arr = keep ? src.slice(from, to) : new src.constructor(src.length - (to - from));
        if (!keep) arr.set(src.subarray(0, from)), arr.set(src.subarray(to), from);
        out.setAttribute(n, new THREE.BufferAttribute(arr, k, a.normalized));
      }
      return out;
    };
    const cut = { bare: pick(false), mag: pick(true).translate(-M.mid[0], -M.mid[1], -M.mid[2]) };
    return cuts.set(key, cut), cut;
  }
  /** A round in your hand, for a gun with no magazine. */
  const round = () => (shell ??= paint(new THREE.CapsuleGeometry(0.011, 0.045, 4, 12).rotateX(Math.PI / 2).toNonIndexed(), "#c9962e"));
  function model(id, rarity = 0) {
    if (!GUNS[id]) return null;
    const R = gunRecipe(id), K = kitOf(id), G = geoOf(id, rarity);
    const grp = new THREE.Group();
    grp.name = "royale-gun";
    const add = (geo, m, shadow = true) => {
      const o = new THREE.Mesh(geo, m);
      o.castShadow = shadow;
      grp.add(o);
      return o;
    };
    if (K.paint) add(K.paint, paintLight).scale.setScalar(1 / K.k);
    if (K.paint2) add(K.paint2, paintDark).scale.setScalar(1 / K.k);
    const detail = add(G.detail, mat);
    Object.assign(grp.userData, { detail, whole: G.detail, mag: R.mag, key: `${id}|${rarity}` }); // (cutOf: its magazine out by hand)
    if (G.glow) add(G.glow, neon(G.color, 1.6), false); // (an epic's, a legendary's band: lit, the bloom's)
    const B = brandMats();
    if (B && K.sticker) add(K.sticker, B.word, false).renderOrder = 2;
    grp.userData.muzzle = new THREE.Vector3(...R.muzzle);
    grp.userData.sight = R.sight; // (an optic's middle; null: iron sights)
    return grp;
  }

  // ---- wraps: whose skin each held gun wears ----
  const wraps = new WeakMap(); // avatar -> its wrap key (or null), once set
  const wrapOf = (avatar) => (wraps.has(avatar) ? wraps.get(avatar) : avatar === meta?.avatar ? myWrap() : null);
  function setWrap(avatar, w) {
    if (!avatar) return;
    if (w === undefined) wraps.delete(avatar);
    else wraps.set(avatar, wrapKey(w));
    const h = heldBy.get(avatar);
    if (h) wrapVehicle(h.g, wrapOf(avatar));
  }

  // ---- held: a Sendling's hand (yours and everyone's near) ----
  // In the hand, but aimed where the Sendling faces each frame (whatever the arm's swing): held at the ready.
  const sides = new WeakMap(); // avatar -> the other hand's slot, while it leans out of a car with it (leanout.js)
  const heldBy = new Map(); // avatar -> { key: "id|rarity", g }
  function hold(avatar, key, slot, wrap) {
    if (!avatar?.hangObject) return;
    if (wrap !== undefined) wraps.set(avatar, wrapKey(wrap));
    const want = slot && GUNS[slot.id] ? `${slot.id}|${slot.rarity ?? 0}${sides.has(avatar) ? "|out" : ""}` : "";
    const was = heldBy.get(avatar);
    if ((was?.key ?? "") === want) return void (was && wrapVehicle(was.g, wrapOf(avatar)));
    if (!want) return void (heldBy.delete(avatar), avatar.unhang?.(key), avatar.aimArms?.(0));
    const g = model(slot.id, slot.rarity ?? 0);
    g.scale.setScalar(HAND);
    wrapVehicle(g, wrapOf(avatar));
    avatar.hangObject(key, sides.get(avatar) ?? "handL", g); // (the screen's right from behind: in sight over the shoulder; avatar.js gunArms)
    heldBy.set(avatar, { key: want, g });
  }
  const qn = new THREE.Quaternion(), qr = new THREE.Quaternion(), qp = new THREE.Quaternion(), XA = new THREE.Vector3(1, 0, 0);
  const aims = new WeakMap(); // avatar -> { raise 0 (at the ready) … 1 (aimed), pitch (the look's; up negative) }
  function aimHeld() {
    for (const [avatar, h] of heldBy) {
      if (!h.g.parent || !avatar.root?.parent) { heldBy.delete(avatar); avatar.aimArms?.(0); continue; } // (unhung by someone else, or the Sendling's gone)
      if (!avatar.root?.visible) continue;
      if (avatar === meta?.avatar && !wraps.has(avatar)) wrapVehicle(h.g, myWrap()); // (yours follows your wrap as it loads)
      const A = aims.get(avatar) ?? { raise: 0, pitch: 0 };
      h.g.parent.getWorldQuaternion(qn);
      avatar.root.getWorldQuaternion(qr);
      if (A.world) { // (out of a car's window: along the shot, however its body leans; its arms are leanpose.js's)
        h.g.quaternion.copy(qn.invert()).multiply(A.world);
        avatar.aimArms?.(0);
        continue;
      }
      // the gun points where the body faces, tipped up or down with the look as it's raised
      h.g.quaternion.copy(qn.invert()).multiply(qr).multiply(qp.setFromAxisAngle(XA, A.pitch * (0.35 + 0.65 * A.raise)));
      avatar.aimArms?.(1, A.raise, A.pitch * (0.35 + 0.65 * A.raise), true);
    }
  }

  // ---- your first-person view model ----
  let vm = null, vmKey = "", vmWrap; // (vmWrap undefined: follows myWrap())
  const vmPos = new THREE.Vector3(), vmQ = new THREE.Quaternion(), vmOff = new THREE.Vector3();
  const dressView = () => vm && wrapVehicle(vm, vmWrap === undefined ? myWrap() : vmWrap);
  let kickK = 0;
  // the view model's moves (update's `pose`): aimed down the sights (the sight to your eye, in the gun class's time),
  // the walk's bob, the sway as you turn, the kick, the reload's dip, the draw, lowered at a sprint
  const ADS_T = { pistol: 0.14, smg: 0.17, rifle: 0.22, shotgun: 0.22, marksman: 0.28, lmg: 0.32, sniper: 0.34, launcher: 0.36 };
  const V = { ads: 0, sprint: 0, draw: 1, bob: 0, swayX: 0, swayY: 0, yaw: null, pitch: 0, roll: 0, sight: 0.09, cls: "rifle", scoped: false };
  const qa = new THREE.Quaternion(), ea = new THREE.Euler(0, 0, 0, "XYZ"), FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const ease = (x) => x * x * (3 - 2 * x);
  // the sight line, in the model's frame (+z to the muzzle): an optic's middle (gunparts.js records it), else the
  // iron sights' front post (the highest point over the front third: its top in the rear sight's notch, on your eye line)
  function sightOf(grp) {
    if (grp.userData.sight != null) return grp.userData.sight;
    const zm = grp.userData.muzzle?.z ?? 0.5;
    let front = -Infinity, top = -Infinity;
    const v = new THREE.Vector3();
    grp.updateMatrixWorld(true);
    for (const m of grp.children) {
      const p = m.geometry?.attributes?.position;
      if (!p) continue;
      for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrix);
        if (v.z > -0.1 && v.z < zm) top = Math.max(top, v.y);
        if (v.z > zm * 0.62 && v.z < zm + 0.02) front = Math.max(front, v.y);
      }
    }
    // (a rear sight or carry handle well over the front post would block the view: look just over the gun instead)
    const y = Number.isFinite(front) && top - front <= 0.025 ? front : top + 0.002;
    return Math.max(0.03, Math.min(0.16, Number.isFinite(y) ? y : 0.09));
  }
  let scopeEl = null;
  const cross = () => (typeof document !== "undefined" && document.querySelector ? document.querySelector(".meta-crosshair") : null); // (none in a test)
  function scopeView(on) {
    if (on && !scopeEl && document.querySelector) {
      scopeEl = document.createElement("div");
      scopeEl.className = "ry-scope";
      scopeEl.setAttribute("aria-hidden", "true");
      scopeEl.innerHTML = "<i></i>";
      // (in the play view's own layer, under the HUD: centered where the crosshair is, so where the bullets go)
      (cross()?.parentElement ?? document.body).prepend(scopeEl);
    }
    if (scopeEl) scopeEl.hidden = !on;
    cross()?.classList.toggle("ry-scoped", on);
  }
  function view(slot, on, wrap) {
    if (wrap !== undefined) vmWrap = wrapKey(wrap);
    const key = on && slot && GUNS[slot.id] ? `${slot.id}|${slot.rarity ?? 0}` : "";
    if (key !== vmKey) {
      vmKey = key;
      if (vm) scene.remove(vm), (vm = null);
      if (key) {
        vm = model(slot.id, slot.rarity ?? 0);
        vm.traverse((o) => { if (o.isMesh) (o.castShadow = false), (o.renderOrder = o.material.transparent ? 11 : 10); });
        scene.add(vm);
        const G = GUNS[slot.id];
        V.cls = G.cls;
        V.scoped = (G.zoom ?? 1) >= 3;
        V.sight = sightOf(vm);
        V.draw = 1; // (it comes up from below)
      }
    }
    dressView();
  }

  // ---- shots: tracers, flashes, sparks, booms (pools) ----
  const tracerGeo = new THREE.BoxGeometry(0.03, 0.03, 1).translate(0, 0, 0.5);
  const tracers = Array.from({ length: 48 }, () => {
    const m = new THREE.Mesh(tracerGeo, neon("#ffe9a8", 2.6, { transparent: true, opacity: 0.85, depthWrite: false, additive: true }));
    m.visible = false;
    m.frustumCulled = false;
    scene.add(m);
    return { m, life: 0 };
  });
  const flashGeo = flashShape();
  const flashes = Array.from({ length: 24 }, () => {
    const m = new THREE.Mesh(flashGeo, neon("#ffcf80", 3.4, { transparent: true, opacity: 0.95, depthWrite: false, additive: true, vertexColors: true, side: THREE.DoubleSide }));
    m.visible = false;
    scene.add(m);
    return { m, life: 0 };
  });
  const sparkGeo = sparkShape();
  const sparks = Array.from({ length: 40 }, () => {
    const m = new THREE.Mesh(sparkGeo, neon("#ffe2a6", 3, { transparent: true, opacity: 0.95, depthWrite: false, additive: true, vertexColors: true, side: THREE.DoubleSide }));
    m.visible = false;
    scene.add(m);
    return { m, life: 0, max: 0.12 };
  });
  const boomGeo = new THREE.IcosahedronGeometry(1, 2);
  const booms = Array.from({ length: 8 }, () => {
    const m = new THREE.Mesh(boomGeo, neon("#ff9a3c", 2.2, { transparent: true, opacity: 0.8, depthWrite: false, additive: true }));
    m.visible = false;
    scene.add(m);
    return { m, life: 0 };
  });
  let ti = 0, fi = 0, si = 0, bi = 0;
  const Z = new THREE.Vector3(0, 0, 1), tmp = new THREE.Vector3();

  return {
    model,
    hold,
    view,
    wrap: setWrap,
    /** The view model's wrap from now on (null: its own paint; undefined: follows myWrap() again). */
    viewWrap(w) {
      vmWrap = w === undefined ? undefined : wrapKey(w);
      dressView();
    },
    /** Your gun just fired: the view model kicks back. */
    kick(k = 1) {
      kickK = Math.min(1.5, kickK + k);
    },
    /** The view model's muzzle in the world (first person), into out. */
    muzzle(out) {
      if (!vm) return null;
      return out.copy(vm.userData.muzzle).applyMatrix4(vm.matrixWorld);
    },
    /** The muzzle of the gun in a Sendling's hand, in the world, into out. */
    muzzleOf(avatar, out) {
      const g = heldBy.get(avatar)?.g;
      return g?.parent ? (g.updateWorldMatrix(true, false), out.copy(g.userData.muzzle).applyMatrix4(g.matrixWorld)) : null;
    },
    /** v (a tracer's and a flash's): the way whoever shot is going (a car's window): it goes along, or they'd drive into it. */
    tracer(o, end, v = null) {
      const T = tracers[ti++ % tracers.length];
      tmp.set(end.x - o.x, end.y - o.y, end.z - o.z);
      const L = tmp.length();
      if (L < 0.5) return;
      T.m.position.set(o.x, o.y, o.z);
      T.m.quaternion.setFromUnitVectors(Z, tmp.multiplyScalar(1 / L));
      T.m.scale.set(1, 1, L);
      T.m.visible = true;
      T.life = 0.06 + Math.min(0.08, L / 3000);
      T.v = v && { x: v.x, y: v.y, z: v.z };
    },
    flash(p, dir, v = null) {
      const F = flashes[fi++ % flashes.length];
      F.m.position.set(p.x, p.y, p.z);
      F.m.quaternion.setFromUnitVectors(Z, tmp.set(dir.x, dir.y, dir.z).normalize());
      F.m.rotation.z = Math.random() * 6.28; // (no two alike: turned about the barrel, and a little bigger or smaller)
      F.m.scale.setScalar(0.8 + Math.random() * 0.45);
      F.m.visible = true;
      F.life = 0.045;
      F.v = v && { x: v.x, y: v.y, z: v.z };
    },
    spark(p, wall) {
      for (let k = 0; k < 3; k++) {
        const S = sparks[si++ % sparks.length];
        S.m.position.set(p.x + (Math.random() - 0.5) * 0.2, p.y + Math.random() * 0.2, p.z + (Math.random() - 0.5) * 0.2);
        S.m.rotation.set(Math.random() * 6.28, Math.random() * 6.28, 0);
        S.m.scale.setScalar(wall ? 0.8 : 1.2);
        S.m.visible = true;
        S.life = S.max = 0.1 + Math.random() * 0.08;
      }
    },
    boom(p, r = 5) {
      const B = booms[bi++ % booms.length];
      B.m.position.set(p.x, p.y, p.z);
      B.m.visible = true;
      B.life = 0.55;
      B.r = r;
    },
    /** Is the scope's view up (a scoped gun aimed in first person: the model hidden, the scope's ring drawn)? */
    get scoped() {
      return Boolean(scopeEl && !scopeEl.hidden);
    },
    /** How far a Sendling's gun is raised (0 at the ready … 1 aimed) and the look's pitch (up negative): their arms and the gun follow. world: the way it points, whatever its body does (a quaternion, or null). */
    aim(avatar, raise, pitch = 0, world = null) {
      if (avatar) aims.set(avatar, { raise, pitch, world });
    },
    /** Which hand its gun is in: "hand" (the window's, leaning out of a car) or null, its usual one. */
    side(avatar, slot) {
      if (slot) sides.set(avatar, slot);
      else sides.delete(avatar);
    },
    /**
     * Your gun as your own hands have it (VR: handplay.js): R (gunhands.js), the other hand, the gun's spots. Its magazine is out
     * of it, or in that hand; the slide you still have to pull glows. null: whole again.
     */
    byHand(R, off = null, spots = null, mine = false) {
      byOwn = mine; // (reloading by hand: it's held still where your hands go)
      const d = vm?.userData, whole = !R || R.state === "in";
      if (d?.detail) {
        const cut = !whole && R.state !== "rack" && d.mag ? cutOf(d.key, d.mag) : null, geo = cut?.bare ?? d.whole;
        if (d.detail.geometry !== geo) d.detail.geometry = geo;
      }
      const m = R?.holds && d ? cutOf(d.key, d.mag)?.mag ?? round() : null;
      if (m && !magIn) (magIn = new THREE.Mesh(m, mat)), (magIn.castShadow = false), scene.add(magIn);
      if (magIn) {
        magIn.visible = Boolean(m) && Boolean(vm?.visible);
        if (m) (magIn.geometry = m), magIn.quaternion.copy(vm.quaternion).slerp(qa.copy(off.q).multiply(FLIP), 0.5), magIn.position.set(0, R.holds === "new" ? 0.055 : 0.03, 0).applyQuaternion(magIn.quaternion).add(off.p); // (held by its foot: its top shows over your mitten)
      }
      const rack = R?.state === "rack" && vm;
      if (rack && !latch) (latch = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.03, 4, 10).rotateZ(Math.PI / 2), neon("#c6f000", 1.4)));
      if (latch) {
        latch.visible = Boolean(rack);
        if (rack) { if (latch.parent !== vm) vm.add(latch); latch.position.set(spots.rack[0], spots.rack[1] + 0.012, spots.rack[2] - R.slide); }
      }
    },
    /** The magazine let go: it falls from there. */
    dropMag(p, q) {
      const d = vm?.userData, geo = d ? cutOf(d.key, d.mag)?.mag ?? round() : null;
      if (!geo) return;
      if (!fell) (fell = new THREE.Mesh(geo, mat)), scene.add(fell);
      (fell.geometry = geo), fell.position.copy(p), fell.quaternion.copy(q).multiply(FLIP), (fell.visible = true), (fallT = 0);
    },
    /** The view model itself, or null. */
    get viewed() { return vm; },
    update(dt, t, camera, first, pose = null) {
      if (fell?.visible) (fallT += dt), (fell.position.y -= (0.4 + 9.8 * fallT) * dt), fell.rotateX(dt * 4), (fell.visible = fallT < 0.7);
      for (const L of [tracers, flashes]) for (const F of L) {
        if (!F.m.visible) continue;
        if ((F.life -= dt) <= 0) F.m.visible = false;
        else if (F.v) (F.m.position.x += F.v.x * dt), (F.m.position.y += F.v.y * dt), (F.m.position.z += F.v.z * dt);
      }
      for (const S of sparks) if (S.m.visible) { if ((S.life -= dt) <= 0) S.m.visible = false; else S.m.scale.multiplyScalar(0.9), (S.m.position.y += dt * 1.5); }
      for (const B of booms) if (B.m.visible) {
        if ((B.life -= dt) <= 0) { B.m.visible = false; continue; }
        const k = 1 - B.life / 0.55;
        B.m.scale.setScalar(B.r * (0.3 + 0.9 * Math.sqrt(k)));
        B.m.material.opacity = 0.8 * (1 - k);
      }
      aimHeld();
      // the view model: under your right hand, a little sway, the kick
      kickK = Math.max(0, kickK - dt * 9);
      if (vm) {
        dressView(); // (free unless the wrap changed: wrap.js)
        const P = pose ?? {}, speed = P.speed ?? 0, reload = P.reload ?? 0;
        V.ads = Math.max(0, Math.min(1, V.ads + (P.ads && !reload ? 1 : -1) * dt / (ADS_T[V.cls] ?? 0.22)));
        V.sprint += ((speed > 6.5 && !P.ads && !reload ? 1 : 0) - V.sprint) * Math.min(1, dt * 7);
        V.draw = Math.max(0, V.draw - dt * 4);
        if (P.grounded !== false && speed > 0.3) V.bob += dt * (4 + speed * 0.9);
        // the sway: the gun lags the turn a little
        const yaw = P.yaw ?? 0, pitch = P.pitch ?? 0;
        if (V.yaw == null) (V.yaw = yaw), (V.pitch = pitch);
        let dy = yaw - V.yaw;
        if (dy > Math.PI) dy -= Math.PI * 2;
        if (dy < -Math.PI) dy += Math.PI * 2;
        const dp = pitch - V.pitch;
        V.yaw = yaw; V.pitch = pitch;
        V.swayX += (Math.max(-0.05, Math.min(0.05, dy * 1.6)) - V.swayX) * Math.min(1, dt * 9);
        V.swayY += (Math.max(-0.04, Math.min(0.04, dp * 1.2)) - V.swayY) * Math.min(1, dt * 9);
        const e = ease(V.ads), free = 1 - e * 0.85, dip = Math.sin(Math.PI * Math.min(1, reload)), walk = Math.min(1, speed / 5);
        const bx = Math.sin(V.bob) * 0.011 * walk, by = Math.abs(Math.cos(V.bob)) * 0.009 * walk;
        vmOff.set(
          0.2 * (1 - e) + (bx + V.swayX) * free + V.sprint * 0.03,
          -0.2 * (1 - e) - V.sight * e + (by + V.swayY) * free + 0.004 * Math.sin(t * 1.7) * (1 - e) - dip * 0.13 - V.sprint * 0.06 - V.draw * 0.22,
          -0.42 * (1 - e) - 0.38 * e + kickK * (0.06 - 0.03 * e),
        );
        // (in a car it's in your outside hand, up from under the sill as you lean out: leanout.js)
        const C = P.car;
        if (C) (vmOff.x = -vmOff.x), (vmOff.y -= (1 - C.k) * 0.5), (vmOff.z += (1 - C.k) * 0.16);
        vmOff.applyQuaternion(vmQ.copy(camera.getWorldQuaternion(vmQ)));
        camera.getWorldPosition(vmPos);
        vm.position.copy(vmPos).add(vmOff);
        const hand = SEE.gun; // (in VR it's in your own hand, and goes where you point it: no bob, no sway)
        SEE.held = hand && first ? vm : null;
        if (hand) vm.position.set(0, HELD_AT[1], HELD_AT[2] + kickK * 0.05).applyQuaternion(vmQ.copy(hand.q)).add(hand.p);
        V.roll += ((dip * 0.55 + V.sprint * 0.35 - V.swayX * 3) - V.roll) * Math.min(1, dt * 10);
        if (hand) (V.roll = 0), ea.set(-kickK * 0.1 + (byOwn ? 0 : dip * 0.35), 0, 0);
        else ea.set(-kickK * (0.12 - 0.06 * e) + dip * 0.45 + V.sprint * 0.55 + V.draw * 0.7 + V.swayY * 2, V.sprint * 0.45 + V.swayX * 2, V.roll + kickK * (Math.random() - 0.5) * 0.02);
        if (C && !hand) (ea.x += (1 - C.k) * 1.1), (ea.z -= (1 - C.k) * 0.5);
        vm.quaternion.copy(vmQ).multiply(FLIP).multiply(qa.setFromEuler(ea));
        // a scope aimed: its own view (the model away, the scope's ring and reticle on the screen)
        const scoped = first && V.scoped && V.ads > 0.86 && !hand; // (in VR you look along the gun itself)
        vm.visible = first && !scoped && (!C || C.k > 0.02 || Boolean(hand));
        scopeView(scoped);
        cross()?.classList.toggle("ry-ads", first && e > 0.6 && !scoped);
      } else if (scopeEl && !scopeEl.hidden) scopeView(false);
    },
    dispose() {
      for (const a of heldBy.keys()) (a.unhang?.("royale-gun"), a.aimArms?.(0)); // (the guns off every Sendling's hand)
      scopeEl?.remove();
      cross()?.classList.remove("ry-ads", "ry-scoped");
      heldBy.clear();
      if (vm) scene.remove(vm);
      for (const o of [magIn, fell, latch]) o?.removeFromParent();
      for (const c of cuts.values()) c.bare.dispose(), c.mag.dispose();
      shell?.dispose(), latch?.geometry.dispose();
      for (const L of [tracers, flashes, sparks, booms]) for (const x of L) scene.remove(x.m);
      void meta;
    },
  };
}
