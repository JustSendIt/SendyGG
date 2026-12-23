// A Sendling's pet as a companion of its own: the piece worn in the pet slot (avatar.js hands it over) no longer sits
// stuck by the body but gets about beside its Sendling, at a real pet's size, its own look and colours kept.
//
// - Out in a world (world.js setPetWorld: its scene, ground, walls and camera) it is free: it follows on a lagging
//   spring (steer.js), falling back as you speed up, hurrying when it's behind and popping back in when it's lost (a
//   warp); a flyer flies at your shoulder, a ground pet hops, trots or waddles on the ground, keeping out of walls and
//   out of the camera's view of you. While you stand it idles: sits, looks about, wanders, grooms, does a trick, and a
//   light one perches on your head now and then.
// - It rides with you: on a chairlift, in a gondola's cabin and astride a vehicle it sits in your lap (inside your own
//   shape, so nothing pokes through a cabin); a ground pet that can't keep up (you fly, ski, swim, race off) hops up
//   onto your head and rides there.
// - Anywhere else (the launch pad's turntable, a card's picture, a page with no world) it stands by you on show.
// - In a fight it goes for whoever hit you (combat/index.js, the server names the blow: pets/rules.js): attack().
// Everyone sees the same pet: each page follows the Sendling's synced position, with idle acts from its seed.
//
// Detail: the nearest CAP pets move in full (wings, tails, blinks, breathing, the piece's own Idle clip), the rest only
// follow; past FAR_M none show. Nothing is made per frame; materials and geometry are the piece's own, shared.
import * as THREE from "three";
import { flies, petKind } from "./kinds.js";
import { ACT_S, FOLLOW, catchUp, clearOfView, hash01, idleAct, restSpot, springStep, stuckFor, turnTo } from "./steer.js";
import { smooth01 as smooth } from "../../helpers.js";

let W = null; // { scene, ground(x, z, yTop) -> y | -Infinity, push(v, r, yLo, yHi), camera, tier() }
/** The world free pets get about in (world.js; null when it goes): pets of avatars in its scene follow there. */
export function setPetWorld(w) {
  W = w;
}
const LIVE = new Set(); // every companion wearing a pet
const CAP = { phone: 6, low: 8, high: 16 };
const FAR_M = 110;
let rankAt = 0;
const ranked = [];
function rank(now) {
  if (now - rankAt < 300) return;
  rankAt = now;
  const cam = W?.camera;
  ranked.length = 0;
  for (const c of LIVE) {
    c.dCam = cam && c.free ? cam.position.distanceTo(c.holder.position) : 0;
    ranked.push(c);
  }
  ranked.sort((a, b) => a.dCam - b.dCam);
  const tier = W?.tier?.() ?? 3;
  const cap = coarse() ? CAP.phone : tier <= 1 ? CAP.low : CAP.high;
  ranked.forEach((c, i) => {
    c.full = i < cap && c.dCam < FAR_M * 0.6;
    c.far = c.dCam > FAR_M;
  });
  // a pet whose Sendling has left its world (another player gone, a page's avatar dropped): taken out of it (back if
  // its Sendling comes back and moves again)
  for (const c of LIVE) if (c.free && c.holder.parent && topOf(c.root) !== c.holder.parent) c.park();
}
let coarseQ = null;
const coarse = () => (coarseQ ??= globalThis.matchMedia?.("(pointer: coarse)") ?? { matches: false }).matches; // (a phone)
const topOf = (o) => {
  while (o.parent) o = o.parent;
  return o;
};
const shown = (o) => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};

// scratch (one pet is worked out at a time)
const V = new THREE.Vector3(), Q = new THREE.Quaternion(), M4 = new THREE.Matrix4(), S3 = new THREE.Vector3();
const TGT = { x: 0, y: 0, z: 0 }, CAM = { x: 0, y: 0, z: 0 }, HEAD = { x: 0, y: 0, z: 0 }, AIM = new THREE.Vector3();

/**
 * The pet of one avatar. `root` the avatar's root (at its feet, facing +z), `body` its posed body (squash, lean, a
 * seat's drop), `spots()` → { head (its head's attachment node), seatY }, `motion()` its motion state (avatar.setMotion).
 */
export function createCompanion({ root, body, spots, motion }) {
  const holder = new THREE.Group(); // where it is: in the world while free, on you while it rides, by you on show
  holder.name = "pet";
  const tilt = new THREE.Group(); // its hops, lean, bank, squash and tricks
  const pivot = new THREE.Group(); // the piece, its feet (a flyer: its middle) on the origin, at a pet's size
  holder.add(tilt);
  tilt.add(pivot);
  const c = {
    root,
    holder,
    free: false,
    gap: 0, // m from its spot (the last frame's)
    stuckT: 0, // s a wall has held it back (steer.js stuckFor)
    full: true,
    far: false,
    dCam: 0,
    key: null,
    obj: null,
    kind: null,
    mixer: null,
    scale: 1,
    h: 0.7, // how tall it stands (m, at its size)
    seed: 1,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    yawV: 0,
    last: { x: NaN, z: NaN }, // its Sendling, last frame (a warp)
    ovx: 0, // its Sendling's speed (m/s, eased), so the pet leads its spot as much as a spring lags (it keeps up)
    ovz: 0,
    idleT: 0,
    fastT: 0,
    on: null, // the spot on you it sits ("lap", "head") or null
    hop: null, // { from: Vector3, k, to } hopping on or off you
    phase: 0, // its gait
    blinkAt: 2,
    blinkK: 0,
    eyes: [],
    wings: [],
    popK: 1,
    atk: null, // { aim(out), t, hit, onHit }
    act: { act: "sit", angle: 0, k: 0, wander: { x: 0, z: 0 } },
    trickN: -1,
    yawT: 0,
    park() {
      holder.removeFromParent();
      c.free = false;
      LIVE.delete(c);
    },
  };

  /** Puts a pet on (the piece from the pet slot, hung under `key`): `typeId` its wardrobe type, `clip` its Idle. */
  function wear(key, obj, { typeId = null, clip = null } = {}) {
    drop();
    c.key = key;
    c.obj = obj;
    // its size at rest (before its clip moves it), and where its feet are
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    c.kind = petKind(typeId, { floats: box.min.y > 0.35 });
    const fly = flies(c.kind);
    c.scale = Math.max(1, Math.min(2.4, c.kind.size / Math.max(size.x, size.y, size.z, 0.05)));
    c.h = size.y * c.scale;
    pivot.scale.setScalar(c.scale);
    pivot.position.set(-mid.x * c.scale, -(fly ? mid.y : box.min.y) * c.scale, -mid.z * c.scale);
    pivot.add(obj);
    c.eyes.length = c.wings.length = 0;
    // its eyes (each blinks: the piece's eye parts squashed about their middle) and wings, by their names
    const eyeBox = new THREE.Box3();
    obj.traverse((o) => {
      if (o.isMesh && /^Eye_/.test([o.material].flat()[0]?.name ?? "")) c.eyes.push(o), eyeBox.expandByObject(o);
      if (/(^|_)Wing_[LR]$/.test(o.name)) c.wings.push({ o, side: /_L$/.test(o.name) ? 1 : -1, rz: o.rotation.z, animated: false });
    });
    if (c.eyes.length) {
      const inv = new THREE.Matrix4().copy(c.eyes[0].parent.matrixWorld).invert();
      c.eyeY = eyeBox.getCenter(new THREE.Vector3()).applyMatrix4(inv).y;
    }
    if (clip) {
      c.mixer = new THREE.AnimationMixer(obj);
      c.mixer.clipAction(clip).play();
      for (const w of c.wings) w.animated = clip.tracks.some((tr) => tr.name.startsWith(`${w.o.name}.`));
    }
    c.seed = c.seed || 1;
    c.popK = 1;
    LIVE.add(c);
    place(true);
  }
  /** Takes the pet off (unhang), or only if it's the one under `key`. */
  function drop(key = null) {
    if (key && key !== c.key) return;
    if (c.obj) pivot.remove(c.obj);
    c.mixer?.stopAllAction();
    c.mixer = null;
    c.obj = c.key = null;
    c.on = c.hop = c.atk = null;
    holder.removeFromParent();
    c.free = false;
    LIVE.delete(c);
  }

  // whether its Sendling is out in a world (in the world's scene): it is free there; anywhere else it is on show
  const inWorld = (top = topOf(root)) => Boolean(W) && W.scene === top && top !== root;
  // where it goes: free in its world, or on show by you (no world here), or at a spot on you
  function place(fresh = false) {
    const top = topOf(root);
    const world = inWorld(top);
    if (world && !c.on) {
      if (!c.free || holder.parent !== top) {
        // out into the world where it stands now (or, new, at its spot by you)
        if (fresh || !holder.parent) {
          owner();
          restSpot(c.pos, c.ox, c.oy, c.oz, c.oyaw, 0, flies(c.kind));
          if (!flies(c.kind)) c.pos.y = groundAt(c.pos.x, c.pos.z, c.oy);
          c.yaw = c.oyaw;
          top.add(holder);
        } else {
          top.attach(holder);
          V.copy(holder.position);
          (c.pos.x = V.x), (c.pos.y = V.y), (c.pos.z = V.z);
          c.yaw = holder.rotation.y;
          holder.scale.setScalar(1);
        }
        c.vel.x = c.vel.y = c.vel.z = 0;
        c.free = true;
      }
      return;
    }
    if (!world && !c.on) {
      // on show: by you, as the pet slot always stood it, at its new size
      c.free = false;
      if (holder.parent !== root) root.add(holder);
      restSpot(TGT, 0, 0, 0, 0, 0, flies(c.kind));
      holder.position.set(TGT.x, TGT.y, TGT.z);
      holder.rotation.set(0, 0, 0);
      holder.scale.setScalar(1);
    }
  }
  function groundAt(x, z, oy) {
    const g = W?.ground ? W.ground(x, z, oy + 1.6) : -Infinity;
    return g > -Infinity && g > oy - 6 ? g : oy;
  }
  // its Sendling: where it stands and faces (its root's world transform; the last frame's for one inside another group)
  function owner() {
    if (root.parent && !root.parent.parent) {
      (c.ox = root.position.x), (c.oy = root.position.y), (c.oz = root.position.z), (c.oyaw = root.rotation.y);
      return;
    }
    root.matrixWorld.decompose(V, Q, S3);
    (c.ox = V.x), (c.oy = V.y), (c.oz = V.z);
    V.set(0, 0, 1).applyQuaternion(Q);
    c.oyaw = Math.atan2(V.x, V.z);
  }

  // --- riding on you: the lap (seated: a chair, a cabin, astride) or your head ---------------------------------------
  function spotOn(m) {
    if (m.ski === 4 || m.cabin || (m.jet && !m.jetStand)) return "lap";
    if (m.jet) return "head"; // stood on a bike's pedals, a motorbike's pegs
    const fly = flies(c.kind);
    if (!fly && (m.fly || (m.float && !m.grounded) || (m.swim && !c.kind.swims) || (m.ski >= 1 && m.ski <= 3) || c.fastT > 1.2 || (root.userData.heightAboveGround ?? 0) > 3)) return "head";
    // (its idle perch on your head is out in a world; on show, the launch pad's card, it stands by you: the card frames
    // it there, and a pet hopping up after it framed went out of its top)
    if (c.kind.perch && c.idleT > 3 && c.act.act === "perch" && !c.atk && inWorld()) return "head";
    return null;
  }
  function boardOn(spot) {
    c.on = spot;
    const sp = spots();
    const node = spot === "head" && sp.head ? sp.head : body;
    node.attach(holder);
    c.hop = { k: 0, from: holder.position.clone(), node, s0: holder.scale.x };
    c.free = false;
  }
  function onSpot(dt) {
    const sp = spots(), h = c.hop;
    const node = h.node;
    node.updateWorldMatrix(true, false);
    const ns = node.getWorldScale(S3).x || 1;
    // the spot in the node's own frame: on top of the head, or in the lap (just over the seat, in front of the tummy)
    // (in the lap it's small enough to stay inside your own shape: nothing pokes through a cabin; on your head, a bit smaller)
    const small = c.on === "lap" ? Math.min(0.62, 0.42 / Math.max(0.3, c.h)) : Math.min(0.8, 0.62 / Math.max(0.3, c.h));
    const mid = flies(c.kind) ? (c.h * small) / 2 : 0; // (a flyer's origin is its middle)
    if (c.on === "lap") (TGT.x = 0), (TGT.y = (sp.seatY ?? 0.4) + 0.1 + mid), (TGT.z = 0.5);
    else (TGT.x = 0), (TGT.y = (0.04 + (sp.hatTop ?? 0) + mid) / ns), (TGT.z = -0.04 / ns);
    const k = Math.min(1, (h.k += dt / 0.42)), e = smooth(k);
    holder.position.set(h.from.x + (TGT.x - h.from.x) * e, h.from.y + (TGT.y - h.from.y) * e + Math.sin(k * Math.PI) * (0.5 / ns), h.from.z + (TGT.z - h.from.z) * e);
    holder.scale.setScalar((h.s0 + (small / ns - h.s0) * e));
    holder.rotation.set(0, c.on === "lap" ? 0 : (c.act.angle * 0.4) * (c.idleT > 1 ? 1 : 0), 0);
  }

  // --- the frame -------------------------------------------------------------------------------------------------------
  function update(dt, t, reduced = false) {
    if (!c.obj) return;
    if (!LIVE.has(c)) LIVE.add(c);
    const now = performance.now();
    rank(now);
    const m = motion();
    dt = Math.min(dt, 0.25);
    const sec = Date.now() / 1000;
    idleAct(c.seed, sec, c.act);
    const still = (m.speed ?? 0) < 0.3 && !m.fly && !m.float && !m.swim && !m.ski && !m.jet;
    c.idleT = still ? c.idleT + dt : 0;
    c.fastT = (m.speed ?? 0) > FOLLOW.vmax.hop - 1 && !flies(c.kind) ? c.fastT + dt : Math.max(0, c.fastT - dt * 2);
    // on you or off: where it should be now
    const want = c.atk ? null : spotOn(m);
    if (want && c.on !== want) boardOn(want);
    else if (!want && c.on) {
      c.on = null;
      c.hop = null;
      place();
    } else if (!c.on) place();
    if (c.on) onSpot(dt);
    else if (c.free) follow(dt, m);
    holder.visible = (c.on || !c.free ? true : shown(root)) && !c.far;
    if (holder.visible && (c.full || !c.free) && !reduced) animate(dt, t, m);
    else if (reduced) tilt.position.set(0, 0, 0), tilt.rotation.set(0, 0, 0), tilt.scale.setScalar(1);
  }

  function follow(dt, m) {
    owner();
    const fly = flies(c.kind), swim = Boolean(m.swim) && c.kind.swims;
    const jump = Number.isNaN(c.last.x) ? 0 : Math.hypot(c.ox - c.last.x, c.oz - c.last.z);
    if (!Number.isNaN(c.last.x) && jump <= FOLLOW.warp && dt > 0) {
      const e = Math.min(1, dt * 6);
      c.ovx += ((c.ox - c.last.x) / dt - c.ovx) * e;
      c.ovz += ((c.oz - c.last.z) / dt - c.ovz) * e;
    } else c.ovx = c.ovz = 0;
    (c.last.x = c.ox), (c.last.z = c.oz);
    let w = FOLLOW.w, vmax = FOLLOW.vmax[c.kind.move] ?? 11;
    if (c.atk) {
      // the fight: straight at what hit you, a lunge into it, then back to your side
      const a = c.atk;
      a.t += dt;
      a.aim(AIM);
      const dx = AIM.x - c.pos.x, dz = AIM.z - c.pos.z, d = Math.hypot(dx, dz) || 1;
      TGT.x = AIM.x - (dx / d) * 0.55;
      TGT.z = AIM.z - (dz / d) * 0.55;
      TGT.y = fly ? AIM.y : groundAt(TGT.x, TGT.z, c.oy);
      w = 14;
      vmax = 30;
      if (!a.hit && (d < 1.0 || a.t > 0.5)) (a.hit = true), (a.hitT = a.t), a.onHit?.();
      if (a.hit && a.t - a.hitT > 0.28) c.atk = null;
      c.yawT = Math.atan2(dx, dz);
    } else {
      restSpot(TGT, c.ox, c.oy, c.oz, c.oyaw, m.speed ?? 0, fly, Boolean(m.fly || m.float), c.idleT > 1 ? c.act.wander : null);
      // a spring following a moving spot lags it by 2v/w: lead the spot by most of that, so it keeps up beside you
      const lead = (0.8 * 2) / FOLLOW.w;
      TGT.x += c.ovx * lead;
      TGT.z += c.ovz * lead;
      if (swim) TGT.y = c.oy + (fly ? 0.9 : -0.15);
      else if (!fly) TGT.y = groundAt(TGT.x, TGT.z, c.oy);
      const gap = Math.hypot(TGT.x - c.pos.x, TGT.y - c.pos.y, TGT.z - c.pos.z), how = catchUp(gap, jump, c.stuckT);
      c.gap = gap;
      if (how === "pop") {
        c.stuckT = 0;
        (c.pos.x = TGT.x), (c.pos.y = TGT.y), (c.pos.z = TGT.z);
        c.vel.x = c.vel.y = c.vel.z = 0;
        c.popK = 0;
        c.yaw = c.oyaw;
      } else if (how === "hurry") (w = FOLLOW.wFar), (vmax *= 1.6);
    }
    springStep(c.pos, c.vel, TGT.x, TGT.y, TGT.z, dt, w, vmax);
    // out of walls (the world's colliders, as you are), on the ground (a ground pet: its feet on it)
    if (W?.push) {
      V.set(c.pos.x, c.pos.y, c.pos.z);
      W.push(V, 0.32, c.pos.y + 0.1, c.pos.y + Math.max(0.4, c.h));
      const pushed = Math.hypot(V.x - c.pos.x, V.z - c.pos.z);
      (c.pos.x = V.x), (c.pos.z = V.z);
      c.stuckT = c.atk ? 0 : stuckFor(c.stuckT, dt, pushed, c.gap);
    }
    if (!fly && !swim) {
      const g = groundAt(c.pos.x, c.pos.z, Math.max(c.oy, c.pos.y));
      c.pos.y += (g - c.pos.y) * Math.min(1, dt * 18);
    }
    // out of the camera's view of you (yours, and anyone's in front of your camera)
    const cam = W?.camera;
    if (cam && !c.atk) {
      (CAM.x = cam.position.x), (CAM.y = cam.position.y), (CAM.z = cam.position.z);
      (HEAD.x = c.ox), (HEAD.y = c.oy + 1.3), (HEAD.z = c.oz);
      clearOfView(c.pos, CAM, HEAD, 0.9);
    }
    // which way it faces: where it's going, else at what it looks at (you, or round about while it idles)
    const hs = Math.hypot(c.vel.x, c.vel.z);
    if (!c.atk) c.yawT = hs > 0.5 ? Math.atan2(c.vel.x, c.vel.z) : c.idleT > 1 && c.act.act === "look" ? c.oyaw + c.act.angle : Math.atan2(c.ox - c.pos.x, c.oz - c.pos.z) * 0.35 + c.oyaw * 0.65;
    const turn = turnTo(c.yaw, c.yawT);
    c.yawV = turn;
    c.yaw += turn * Math.min(1, dt * (hs > 3 ? 10 : 6));
    holder.position.set(c.pos.x, c.pos.y, c.pos.z);
    holder.rotation.set(0, c.yaw, 0);
  }

  // --- how it moves: gait, wings, breath, blinks, tricks ----------------------------------------------------------------
  function animate(dt, t, m) {
    if (c.mixer) c.mixer.update(dt);
    const k = c.kind, fly = flies(k);
    const hs = c.free ? Math.hypot(c.vel.x, c.vel.z) : c.on ? 0 : 0;
    const swim = Boolean(m.swim) && k.swims && !c.on;
    let y = 0, rx = 0, rz = 0, ry = 0, sy = 1, sxz = 1;
    const ph = c.seed * 0.37;
    if (fly && !c.on) {
      // flying: a bob, nose down into the way it goes, banked into a turn
      y = Math.sin(t * 1.9 + ph) * 0.07 + Math.sin(t * 0.7 + ph) * 0.04;
      rx = Math.max(-0.2, Math.min(0.45, hs * 0.035));
      rz = Math.max(-0.5, Math.min(0.5, -c.yawV * 0.9));
      if (k.pulse) sy = 1 + Math.sin(t * 4.2 + ph) * 0.09, (sxz = 1 - Math.sin(t * 4.2 + ph) * 0.06); // a jelly's bell
    } else if (swim) {
      y = Math.sin(t * 2.4 + ph) * 0.05;
      rz = Math.sin(t * 2.4 + ph) * 0.12;
      rx = Math.min(0.3, hs * 0.05);
    } else if (!c.on && k.move === "hop") {
      // a hop at a time, squashed as it lands and stretched as it leaves
      c.phase += dt * (hs > 0.3 ? 1.2 + hs * 0.42 : 0);
      const f = c.phase % 1;
      if (hs > 0.3 || f > 0.02) {
        y = Math.sin(f * Math.PI) * Math.min(0.45, 0.16 + hs * 0.05);
        const land = Math.max(0, 1 - Math.min(f, 1 - f) * 7);
        sy = 1 - land * 0.18 + Math.sin(f * Math.PI) * 0.08;
        sxz = 1 + land * 0.1;
        rx = (f - 0.5) * -0.3 * Math.min(1, hs / 3);
      }
      if (hs <= 0.3 && f < 0.02) c.phase = 0;
    } else if (!c.on && (k.move === "walk" || k.move === "glide")) {
      // a trot (a waddle, side to side; the boat rocks on its puddle)
      c.phase += dt * (hs > 0.2 ? 1.3 + hs * 0.55 : 0);
      const s = Math.sin(c.phase * Math.PI * 2);
      if (k.move === "glide") (rz = Math.sin(t * 1.6 + ph) * 0.07), (rx = Math.sin(t * 1.1 + ph) * 0.05 + Math.min(0.12, hs * 0.02));
      else {
        y = Math.abs(s) * Math.min(0.08, 0.02 + hs * 0.012);
        rz = s * (k.waddle ? 0.2 : 0.09) * Math.min(1, hs / 1.5);
        rx = Math.min(0.2, hs * 0.03);
      }
    }
    // breathing, always (a slow swell)
    const br = Math.sin(t * 1.5 + ph) * 0.022;
    sy *= 1 + br;
    sxz *= 1 + br * 0.6;
    // idle tricks: a spin, a flip for a flyer, a hop for joy (the trick act's first second and a bit)
    if (c.idleT > 1 && c.act.act === "trick" && !c.on) {
      const s = c.act.k * ACT_S;
      if (s < 1.1) {
        const e = smooth(s / 1.1);
        if (fly && hash01(c.seed, Math.floor(Date.now() / 1000 / ACT_S), 7) < 0.5) rx += e * Math.PI * 2;
        else (ry += e * Math.PI * 2), (y += Math.sin(e * Math.PI) * 0.35);
      }
    }
    if (c.idleT > 1 && c.act.act === "groom" && !c.on && !fly) rz += Math.sin(t * 9) * 0.06 * Math.sin(c.act.k * Math.PI), (rx += 0.15 * Math.sin(c.act.k * Math.PI));
    if (c.idleT > 1 && c.act.act === "sit" && !fly && !c.on) sy *= 0.94, (sxz *= 1.03);
    // the lunge
    if (c.atk?.hit) {
      const e = Math.sin(Math.min(1, (c.atk.t - c.atk.hitT) / 0.28) * Math.PI);
      tilt.position.z = e * 0.35;
      rx += e * 0.5;
      sxz *= 1 + e * 0.12;
    } else tilt.position.z = 0;
    // popping back in: grows from small
    if (c.popK < 1) {
      c.popK = Math.min(1, c.popK + dt / 0.35);
      const p = c.popK;
      const s = p < 1 ? 0.2 + 0.8 * p + Math.sin(p * Math.PI) * 0.25 : 1;
      sy *= s;
      sxz *= s;
    }
    tilt.position.y = y;
    tilt.rotation.set(rx, ry, rz);
    tilt.scale.set(sxz, sy, sxz);
    // wings flap (faster flying; a butterfly's flutter); its blinks
    for (const wg of c.wings) {
      if (wg.animated) continue;
      const rate = k.flutter ? 14 : fly ? 9 + Math.min(8, hs) : 0;
      wg.o.rotation.z = wg.rz + (rate ? Math.sin(t * rate + ph) * 0.7 * wg.side : 0);
    }
    c.blinkAt -= dt;
    if (c.blinkAt <= 0) (c.blinkK = 0.13), (c.blinkAt = 2.2 + hash01(c.seed, Math.floor(t * 3)) * 3.5);
    if (c.eyes.length) {
      const s = c.blinkK > 0 ? 0.12 : 1;
      c.blinkK = Math.max(0, c.blinkK - dt);
      for (const e of c.eyes) (e.scale.y = s), (e.position.y = (c.eyeY ?? 0) * (1 - s));
    }
  }

  return {
    wear,
    drop,
    update,
    /** The pet's public face (avatar.pet): whether one is out, its fight, its seed. */
    api: {
      get on() {
        return Boolean(c.obj);
      },
      get free() {
        return c.free;
      },
      get kind() {
        return c.kind;
      },
      /** Where it rides on you ("lap", "head"), or null on its own; whether it is going for a foe. */
      get riding() {
        return c.on;
      },
      get attacking() {
        return Boolean(c.atk);
      },
      /** Where it is (out: a Vector3), or null with no pet. */
      at(out) {
        return c.obj ? holder.getWorldPosition(out) : null;
      },
      /**
       * Goes for a foe: `aim(out)` writes where it is now (world space, at its middle); `onHit()` when the pet's blow
       * lands. Off your head or lap first. Returns false with no pet out in a world.
       */
      attack(aim, onHit = null) {
        if (!c.obj || !W || W.scene !== topOf(root)) return false;
        if (c.on) (c.on = null), (c.hop = null);
        place();
        if (!c.free) return false;
        c.atk = { aim, onHit, t: 0, hit: false, hitT: 0 };
        return true;
      },
      /** The seed its idle acts come from (the Sendling's id), the same on every page. */
      set seed(n) {
        c.seed = Number(n) % 2147483647 || 1;
      },
      get seed() {
        return c.seed;
      },
      /** Its stats for tests and checks: how many pets are out, how many move in full. */
      stats: () => ({ live: LIVE.size, full: [...LIVE].filter((x) => x.full).length }),
    },
  };
}
