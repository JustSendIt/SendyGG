// Where you stand in VR, and which way is forward. Your head and hands move in a space of their own (the rig); this says
// where in the game that space sits, frame by frame:
//   your eyes      the rig stands where your Sendling does. In the Universe and the lands you turn it (your head and the
//                  right stick), on a ride it turns with the ride; in a race it goes with the car or the skis
//   behind you     the rig sits where the game's own camera does, brought down so the horizon stays level, and turns only
//                  when the camera has swung well away
// The right stick turns your whole view, round and up and down, as far as you like either way: like a ball in your hands,
// about your own head, and it keeps the horizon level as it goes. Only the stick ever tilts it: while your head moves the
// room stands still round you, whichever way it's turned, which is what keeps a stomach settled. A jump from place to
// place levels it, and that and a turn in steps happen in a blink.
import * as THREE from "three";
import { SEE } from "./see.js";

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LOW = 0.3; // rad: the steepest the "behind" view looks down
const ROOM = 0.5; // m you can lean or step from the middle before the world comes with you (a wall is never walked through)

/** Where a camera looking down goes so that it looks down no more than `most`: along the arc round what it looks at. */
export function lowered(at, dir, ground, most = LOW, out = {}) {
  const pitch = Math.asin(Math.max(-1, Math.min(1, -dir.y)));
  (out.x = at.x), (out.y = at.y), (out.z = at.z);
  if (!(pitch > most) || !(at.y > ground + 0.5)) return out;
  const d = (at.y - ground) / Math.sin(pitch), flat = Math.hypot(dir.x, dir.z) || 1e-6, fx = dir.x / flat, fz = dir.z / flat;
  const run = d * Math.cos(pitch), tx = at.x + fx * run, tz = at.z + fz * run;
  // (nearer too: from a stadium's roof it comes down to a good seat)
  const near = Math.min(d, 6 + d * 0.62);
  (out.x = tx - fx * near * Math.cos(most)), (out.y = Math.max(ground + 1.4, ground + near * Math.sin(most) + 1.1)), (out.z = tz - fz * near * Math.cos(most));
  return out;
}

export function createView() {
  const rig = new THREE.Group();
  rig.name = "vr-rig";
  const base = { x: 0, y: 1.6, z: 0, yaw: 0, set: false }; // your head when you started (or pressed Recenter), in the room
  let yaw = 0, homed = false, kind = "", engine = null, wasYaw = null, rideYaw = null, camYaw = null, turn = null, set = null, speed = 0, spin = 0, hid = null, still = false;
  const at = new THREE.Vector3(), was = new THREE.Vector3(), F = new THREE.Vector3(), low = {};
  const tilt = new THREE.Quaternion(); // what the stick's up and down has done to the room, on top of its yaw
  const Q = new THREE.Quaternion(), wasQ = new THREE.Quaternion(), K = new THREE.Quaternion(), H = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), U = new THREE.Vector3(), X = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const WAS = new THREE.Quaternion(), B = new THREE.Vector3(), STAY = new THREE.Matrix4();
  let level = true, idle = 0;
  const flat = () => (tilt.identity(), (level = true));
  /** The room as it's turned now. */
  const turned = (out) => out.setFromAxisAngle(UP, yaw - base.yaw).multiply(tilt);
  /** Your head without its own lean to a side. */
  const headQ = (head, out) => out.setFromEuler(E.set(head.pitch, head.yaw, 0));
  /** How far a view leans to a side, against the level one that looks the same way (whichever way up it is): rad. */
  function lean(q) {
    F.set(0, 0, -1).applyQuaternion(q), U.set(0, 1, 0).applyQuaternion(q), X.set(1, 0, 0).applyQuaternion(q);
    const out = Math.hypot(F.x, F.z), s = (U.y < 0 ? -1 : 1) / (out || 1e-9); // (the level right: ahead × up)
    return { out, high: F.y * s, by: Math.atan2(X.y * s, (X.z * F.x - X.x * F.z) * s) };
  }

  /** Which way a camera looks, as our yaw (0 is -z). */
  const yawOf = (cam) => (cam.getWorldDirection(F), Math.atan2(-F.x, -F.z));
  const world = () => (SEE.world && SEE.engine === SEE.world.api.engine ? SEE.world : null);
  const riding = (w) => {
    const st = w.player.state, s = w.cam.state;
    if (s.seat) return s.seat.face;
    if (s.chase) return s.chase.yaw;
    if (st.mount || st.inCar) return st.yaw ?? w.player.yaw;
    return null;
  };

  /** Your look in the world: yaw is where the room's ahead points, your head turns from there. */
  const lookYaw = (head) => (level ? wrap(yaw - base.yaw + head.yaw) : look(head).yaw);
  /** Where you look: yaw, and pitch up (past straight up it's the way you came, upside down). */
  function look(head) {
    if (level) return { yaw: wrap(yaw - base.yaw + head.yaw), pitch: head.pitch };
    F.set(0, 0, -1).applyQuaternion(turned(Q).multiply(headQ(head, H)));
    return { yaw: Math.atan2(-F.x, -F.z), pitch: Math.asin(Math.max(-1, Math.min(1, F.y))) };
  }

  return {
    rig,
    base,
    get yaw() {
      return yaw;
    },
    lookYaw,
    look,
    get kind() {
      return kind;
    },
    /** How fast it all goes by, 0 … 1 (the comfort tunnel's). */
    get rush() {
      return Math.max(Math.min(1, Math.max(0, speed - 3.5) / 14), Math.min(1, spin / 4.5));
    },
    /** The way what you ride goes, on the floor of your room: a unit { x, z }, or null when nothing carries you. */
    ahead(out) {
      const w = world(), st = w?.player.state, to = rideYaw ?? (w && kind ? wrap((st.yaw ?? w.player.yaw) + Math.PI) : null);
      if (to == null) return null;
      F.set(-Math.sin(to), 0, -Math.cos(to)).applyQuaternion(turned(Q).invert());
      const d = Math.hypot(F.x, F.z) || 1;
      return (out.x = F.x / d), (out.z = F.z / d), out;
    },
    /** From here on, your head as it is now stands in the middle, looking ahead. */
    recenter() {
      base.set = false;
      homed = false;
      flat();
    },
    /** Your head is out of the middle it was given: by 15 cm or 15 degrees, or k times that. */
    strays(head, k = 1) {
      const p = head.p;
      return !base.set || Math.hypot(p.x - base.x, p.y - base.y, p.z - base.z) > 0.15 * k || Math.abs(wrap(head.yaw - base.yaw)) > 0.26 * k;
    },
    /** To face the other way, as level as you are. */
    about() {
      yaw = wrap(yaw + Math.PI);
    },
    /**
     * The right stick's look, from where your head has it now: by to the left and tip up, rad. Always round your view's own
     * up and across, so right is right and up is up wherever you look, straight up and upside down too. What lean a turn
     * would leave is taken out as it goes, and what your head left in it while the room was tilted, bit by bit. → what keeps
     * a thing that stands in the room where it is in the world: a matrix for it, in the room's own space.
     */
    turn(by, tip, head) {
      idle = 0;
      const p = head.p, all = Math.abs(by) + Math.abs(tip);
      turned(WAS), B.set(base.x, base.y, base.z);
      const kept = () => (turned(Q).invert().multiply(WAS), STAY.makeRotationFromQuaternion(Q).setPosition(F.set(base.x, base.y, base.z).sub(B.applyQuaternion(Q))));
      // (about your own head: the middle comes under it as you turn)
      if (base.set) {
        const k = 1 - Math.exp(-all * (tip || !level ? 5 : 1.5));
        (base.x += (p.x - base.x) * k), (base.z += (p.z - base.z) * k);
        if (tip || !level) base.y += (p.y - base.y) * k;
      }
      if (level && !tip) return (yaw = wrap(yaw + by)), kept();
      const v = turned(Q).multiply(headQ(head, H)), n = Math.ceil(all / 0.03);
      for (let i = 0; i < n; i++) {
        const had = lean(v), keep = had.out < 0.12 ? 1 : Math.exp((-all / n) * 2.5);
        v.multiply(K.setFromAxisAngle(U.set(0, 1, 0), by / n)).multiply(K.setFromAxisAngle(X.set(1, 0, 0), tip / n + (had.out < 0.12 ? 0 : (had.high * (by / n) ** 2) / 2))); // (a turn keeps you looking as high as you did)
        const now = lean(v), k = Math.min(1, Math.max(0, now.out - 0.12) / 0.25); // (straight up there's no level to keep)
        v.multiply(K.setFromAxisAngle(F.set(0, 0, 1), -(now.by - had.by * keep) * k));
      }
      // the room's own heading again (across your view is level: it turns past straight up without a jump), and what's left is tilt
      X.set(1, 0, 0).applyQuaternion(v);
      yaw = wrap(Math.atan2(-X.z, X.x) - head.yaw + base.yaw);
      tilt.setFromAxisAngle(UP, base.yaw - yaw).multiply(v).multiply(headQ(head, H).invert()).normalize();
      level = false;
      return kept();
    },
    /**
     * Before the game's frame: your look, given to the world as its camera's own. head: { p, yaw, pitch } in the rig's
     * space; eyes: the view you chose.
     */
    before(head, eyes, aiming) {
      const w = world();
      set = null;
      if (!w) return;
      const s = w.cam.state;
      // (the first frame here: the game's own way of facing is where you start)
      if (!homed || engine !== SEE.engine) return void ((w.view = eyes ? "first" : aiming ? "shoulder" : "third"), (s.aimedAt = 1e9), (set = { yaw: s.yaw }));
      w.view = eyes ? "first" : aiming ? "shoulder" : "third";
      s.aimedAt = 1e9; // (never drifts or swings in by itself: your head does the looking)
      const ride = riding(w);
      if (eyes && !(ride != null)) {
        const l = look(head);
        s.yaw = l.yaw; // (the camera looks down its own -dir: at yaw 0, along -z, as ours)
        s.pitch = Math.max(-1.3, Math.min(1.3, -l.pitch));
      } else if (eyes) (s.yaw = ride + Math.PI), (s.pitch = 0.1);
      else if (ride == null) (s.yaw = wrap(yaw)), (s.pitch = 0.3);
      else (s.yaw = ride + Math.PI), (s.pitch = 0.22);
      set = { yaw: s.yaw, ride };
    },
    /**
     * After it: the rig, where the game says you are now. blink(k): a step of dark. page: SEE.page for this engine or
     * null. Answers nothing; rig is placed.
     */
    after(dt, head, eyes, blink) {
      const E0 = SEE.engine, cam = E0?.camera, w = world(), page = w ? null : SEE.page;
      if (!cam) return;
      if (!base.set) Object.assign(base, { x: head.p.x, y: head.p.y, z: head.p.z, yaw: head.yaw, set: true });
      if (engine !== E0) (engine = E0), (homed = false), blink(1);
      cam.updateMatrixWorld?.();
      const look = yawOf(cam), me = (eyes && page?.me?.()) || null, ride = w ? riding(w) : null;
      const now = w ? (eyes ? (ride != null ? "ride" : "you") : ride != null ? "behind-ride" : "behind") : me ? (me.goes ? "ride" : "field") : "behind";
      (SEE.eyes = Boolean(me)), (SEE.who = me?.who ?? -1), (still = Boolean(me?.fixed));
      const snap = !homed || now !== kind;
      let want = null;
      // where you stand
      // (floor: the ground you stand on is your own floor, so your eyes are as high over it as they really are)
      if (me) at.set(me.x, me.floor != null && base.y > 1.15 && base.y < 2.3 ? me.floor + base.y : me.y, me.z);
      else if (w && eyes) at.copy(cam.position);
      else {
        const p = w?.player.pos;
        // (what it looks at stands on the ground: your own feet in the world, a page's field at 0 or where it says)
        lowered(cam.position, cam.getWorldDirection(F), p ? p.y : page?.ground?.() ?? 0, LOW, low);
        at.set(low.x, low.y, low.z);
      }
      // which way is ahead
      if (now === "you" || now === "behind") {
        if (w && set) {
          // the game turned you itself (a door, a warp, a respawn): you turn with it
          const d = wrap(w.cam.state.yaw - set.yaw);
          if (Math.abs(d) > 0.15) (yaw = wrap(yaw + d)), flat(), blink(1);
        }
        if (snap) want = w ? wrap(w.cam.state.yaw - (eyes ? head.yaw - base.yaw : 0)) : look;
        if (!w) {
          // a field seen from the camera's place: it turns only when the camera has gone well round (by itself: where
          // you've turned to since stays yours)
          const d = snap || camYaw == null ? 0 : wrap(look - camYaw);
          if (Math.abs(d) > 0.7) (yaw = wrap(yaw + d)), flat(), blink(1);
          if (snap || camYaw == null || Math.abs(d) > 0.7) camYaw = look;
        }
      } else if (now === "field") {
        // (put somewhere else, a kickoff, your turn to bat: you face what they face)
        if (snap || at.distanceTo(was) > 4 || (me.turn && me.turn !== turn)) want = me.yaw ?? look;
        turn = me.turn ?? null;
      } else {
        // aboard something: its heading is yours, and the stick looks round from there
        const head0 = w ? wrap((ride ?? look - Math.PI) + Math.PI) : me?.yaw ?? look;
        if (snap || rideYaw == null) want = head0;
        else yaw = wrap(yaw + wrap(head0 - rideYaw));
        rideYaw = head0;
      }
      if (now !== "ride" && now !== "behind-ride") rideYaw = null;
      if (want != null) (yaw = wrap(want)), flat(), blink(1);
      // (left all but level, it settles level)
      if (!level && (idle += dt) > 0.15 && tilt.angleTo(K.identity()) < 0.03) {
        tilt.slerp(K, Math.min(1, dt * 6));
        if (tilt.angleTo(K) < 0.002) flat();
      }
      homed = true;
      kind = now;
      // how fast you go, and jumps
      // (the launch pad flings you at 115 m/s and the fastest car does 120: on a slow headset that's 6 m a picture, or 12 in
      // the world, whose own step goes up to 0.1 s (engine/loop.js) where dt stops at 0.05. That's no jump: taken for one,
      // every picture would be a blink, and the whole ride dark)
      const moved = at.distanceTo(was), jump = moved > Math.max(4, 160 * (dt < 0.05 ? dt : 0.1));
      if (jump) blink(1), (speed *= 0.5);
      else if (dt > 0) speed += (moved / dt - speed) * Math.min(1, dt * 6);
      turned(Q);
      const dy = wasYaw == null ? 0 : wasQ.angleTo(Q);
      if (dt > 0) spin += ((dy < 0.2 ? dy / dt : 0) - spin) * Math.min(1, dt * 6);
      (wasYaw = yaw), wasQ.copy(Q);
      was.copy(at);
      // (out of the middle, the middle comes along)
      const ox = head.p.x - base.x, oz = head.p.z - base.z, off = Math.hypot(ox, oz);
      if (off > ROOM) (base.x += ox * (1 - ROOM / off)), (base.z += oz * (1 - ROOM / off));
      // the room's middle on that spot, its ahead that way
      rig.quaternion.copy(Q);
      rig.position.copy(at).sub(F.set(base.x, base.y, base.z).applyQuaternion(Q));
      rig.updateMatrixWorld(true);
      hid = me?.hide ?? null;
    },
    /** On a page with nothing in 3D: in the middle of its deck, the page ahead. */
    stand(head) {
      if (!base.set) Object.assign(base, { x: head.p.x, y: head.p.y, z: head.p.z, yaw: head.yaw, set: true });
      flat();
      (engine = null), (homed = false), (kind = "lobby"), (hid = null), (SEE.eyes = false), (speed = spin = 0);
      const c = Math.cos(-base.yaw), s = Math.sin(-base.yaw);
      rig.rotation.set(0, -base.yaw, 0);
      rig.position.set(-(base.x * c + base.z * s), 1.6 - base.y, -(-base.x * s + base.z * c));
      rig.updateMatrixWorld(true);
    },
    /** Your own Sendling, not drawn while you look from its eyes. */
    get hides() {
      return hid;
    },
    /** How much to turn the stick so that forward is where you look: rad (a page's stick goes by its camera). */
    stickTurn(head) {
      const w = world();
      if (kind === "ride" || kind === "behind-ride" || still || !SEE.engine) return 0;
      return wrap(lookYaw(head) - (w ? w.cam.state.yaw : yawOf(SEE.engine.camera)));
    },
    forget() {
      homed = false;
      base.set = false;
      kind = "";
      flat();
      rideYaw = wasYaw = camYaw = hid = null;
      speed = spin = 0;
    },
  };
}
