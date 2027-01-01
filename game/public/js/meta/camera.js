// The follow camera: it orbits the Sendling (drag, right stick), zooms (wheel,
// pinch, triggers), springs after you with a little look-ahead, swings in
// behind you while you run unless you've just aimed it yourself, never lets a
// wall come between (it slides in front of what's in the way), and drifts
// gently round you when you stand still a while. Pitch runs almost pole to
// pole, so the view can sit overhead, level, or underneath. First person
// (Settings, or V) puts the lens at your eyes and looks where the orbit was
// looking; the body is hidden by the world. In rocket flight it follows
// a little tighter and sits a little further back, so the sky and the islands
// below fit in. A blast-off kicks the FOV wide and pulls back for a moment;
// nitro does it harder and holds a wider view while it lasts. Reduced motion:
// no drift, no shake, no FOV kick. Sat in something that carries you (a Sky
// Gondola's cabin: `seat`): in first person the lens is at your eyes on its
// bench, looking out the way it goes (drag to look round), rocking as the cabin
// swings; in the other views the camera orbits the cabin from outside, on it
// with no lag (drag round it, zoom).
//
// Three views (Settings → Camera, or V cycles them; P.settings.view keeps "third" | "shoulder" | "first"):
// - Free ("third"): everything above, unchanged.
// - Third person ("shoulder"): over the right shoulder, close behind you, no lag, no swing-in, no drift; the hero
//   faces where the camera looks, and a crosshair sits in the middle of the screen.
// - First person ("first"): from the eyes, the crosshair too.
// In the two aiming views the mouse looks (controls.js takes the pointer lock on a click; Esc lets it go), a finger
// drags the look, the right stick turns it; aim() is the crosshair's ray, for everything aimed (combat's swings and
// spells, a beach ball's throw).
// Riding in either (anything player.js's `mount` names, a gondola's seat too), the view's centre is the way the ride
// goes: look round freely, and a moment after you let go it eases back to straight ahead (ridecam.js; Settings →
// Controls turns it off or sets how quickly). The free camera keeps its own follow.
// In flight, in a long fall and at speed (a launch pad's blast, the time up in space, a fall from space, a BASE
// freefall and its canopy) the focus is carried along with your move each frame, so you stay in the middle of the view
// however fast you go; the spring smooths only what's left. A jump and a run keep their soft follow: on foot nothing is
// carried under 12 m/s (carry()), nor in the air unless it's a long fall (the ground far below: player.js's floating),
// something has you in the air (airborne(): a BASE jump) or you've been off the ground a while (AIRBORNE); a ride (skis,
// a bike, a jet ski: player.js's `mount`) keeps the follow it had, unless it's that long in the air.
// In a building's room (rooms-in.js; world.js says so every frame: `room(on)`), the free camera on foot eases lower,
// flatter and nearer at the door (ROOM), so the room's far wall and its centrepiece are in view as you come in, and
// back to how you had it as you leave; a look or a zoom of your own ends the easing (the view is yours). Out of rooms,
// and riding, driving, sat in a cabin, over the shoulder or from the eyes, nothing changes (camera-room.test).
import * as THREE from "three";
import { createRideCentre, returnRate } from "./ridecam.js";

/** Almost straight up and almost straight down, short of the poles so lookAt stays stable. */
export const PITCH_MIN = -1.48;
export const PITCH_MAX = 1.48;
const AXES = ["x", "y", "z"];
const DIST_MIN = 3.2, DIST_MAX = 16;
const AIRBORNE = 1.2; // s off the ground (a double jump's whole arc is shorter): a long fall from then on
const EYE = 1.55;
// over the shoulder: how far back, how far to the right, how high the pivot is (m)
const SHOULDER = { dist: 3.4, min: 2, max: 6, side: 0.8, y: 1.7 };
// and on a ride: this many times as far back (higher and further out with it), so you see what you're riding and past it
const RIDE_OUT = { car: 2.1, atv: 1.5, sled: 1.5, ride: 1.5, moto: 1.35, bike: 1.3 };
// riding: the level the view settles at (a little down at the way ahead), over the shoulder, in a car, from the eyes
const RIDE_PITCH = { shoulder: 0.2, car: 0.17, first: 0.08, seat: 0.16 };
// sat in a cabin, the view from outside starts three-quarters from behind on its left (a Sky Gondola's other cable runs
// on its right) and a little above, clear of the cable it hangs from (radians round from straight behind, and up)
const SEAT_OUT = { yaw: 0.8, pitch: 0.42 };
/** The three views, as Settings and V name them. */
export const VIEWS = ["third", "shoulder", "first"];
export const VIEW_LABEL = { third: "Free camera", shoulder: "Third person", first: "First person" };
/** V: free → third person (over the shoulder) → first person → free. */
export const nextView = (v) => VIEWS[(Math.max(0, VIEWS.indexOf(v)) + 1) % VIEWS.length]; // (unset is the free camera)
/** The crosshair's views. */
export const aimView = (v) => v === "shoulder" || v === "first";

/** How much of your move on foot the focus takes along at once (0..1), from how fast you've been going (m/s). */
export function carry(pace) {
  const t = Math.max(0, Math.min(1, (pace - 12) / 12));
  return Number.isFinite(t) ? t * t * (3 - 2 * t) : 0;
}

/** A pitch inside the orbit, in radians. */
export function clampPitch(pitch) {
  const n = Number(pitch);
  if (!Number.isFinite(n)) return 0.34;
  return Math.max(PITCH_MIN, Math.min(PITCH_MAX, n));
}

/** In a room: down to a little over head height behind you (its ceiling no longer squeezes the view into a steep look
 *  down at your feet), near enough to stay in a small room. */
export const ROOM = { pitch: 0.18, dist: 4.4, near: 0.9 };

/** The usual third-person view, an arrival's eases back to (createCamera's own start). */
const REST = { pitch: 0.34, dist: 8.6 };

export function createCamera(camera, colliders) {
  const s = {
    yaw: 0,
    pitch: 0.34,
    dist: 8.6,
    distNow: 8.6,
    focus: new THREE.Vector3(),
    fv: new THREE.Vector3(),
    aimedAt: -1e9,
    shake: 0,
    fov: 55,
    photo: false,
    fly: 0, // 0..1, eased: how far into the flying view
    kickFov: 0, // degrees of a blast-off's (or nitro's) kick, dying away
    pull: 0, // its pull-back, a fraction of the distance, dying away
    nitro: 0, // 0..1, eased: nitro's held wider view
    nitroOn: false,
    view: "third", // "first" looks from the eyes; photo mode stays third so you can see yourself
    eyes: null, // { x, y, z, roll, nod } your own eyes in a car you shoot from (eyes(): royale/leanout.js), first person
    steady: false, // and its look stays where you put it: you're out of the window, aiming
    seat: null, // { x, y, z: the eyes, roll, nod: the cabin's swing, mid: the cabin's middle } while you ride sat in a cabin
    deck: null, // { place, x, y, z, face, pitch, roll } while you stand in a ship's glass hall (deck(), royale/cabin.js)
    shoulder: false, // third person over the shoulder (the crosshair's third-person view)
    sDist: SHOULDER.dist,
    out: 1, // how far out a ride has it now (RIDE_OUT, eased)
    chase: null, // { x, y, z, yaw, speed } while you drive a car (circuit/index.js): the camera rides behind it
    ride: createRideCentre(), // riding in Third or First person: the look eases back to the way the ride goes
    rideOn: true, // Settings → Controls: Re-centre view when riding
    rideW: returnRate(), // and how quickly (rad/s)
    was: null, // where you were last frame (the move the focus is carried by), null after a snap
    pace: 0, // m/s, eased: how fast you've been going
    air: 0, // s since you were last on the ground or in the water
    along: 0, // 0..1, eased: how much of your move the focus is carried by
    gaze: 0, tilt: 0, // how far the lens tips up while you stand still, and how far it does now (gaze(), the fireworks)
    sky: null, // { yaw, pitch, dist, till } the view eases up to the sky (lookUp(), fireworks/index.js)
    wall: null, // { yaw, pitch, dist } the view a climb eases to while you don't aim it yourself (wall(), peak/index.js)
    wallWas: null, // { pitch, dist } how you had it before the climb
    airborne: false, // something has you in the air on purpose (a BASE jump, its canopy: peak/index.js)
    room: false, // in a building's room (room())
    roomEase: null, // { pitch, dist } the view eases to, at a room's door (in, and back out)
    roomWas: null, // { pitch, dist } how you had it before you came in
    roomRay: null, // (from, dir) => m to the room's doorway, while you're in it (room())
  };
  const camPos = new THREE.Vector3(), dir = new THREE.Vector3(), tmp = new THREE.Vector3(), from = new THREE.Vector3();
  const side = new THREE.Vector3(), AIM = { origin: new THREE.Vector3(), dir: new THREE.Vector3() };
  // sat in a cabin and looking from your eyes on its bench (first person); the other views orbit it from outside
  const inside = () => Boolean(s.seat) && s.view === "first";
  // where each view of a cabin starts (sat down, or V between first person and the others mid-ride): out the front from
  // your eyes, or the three-quarter view from outside
  function seatLook(inNow) {
    s.seat.in = inNow;
    s.yaw = s.seat.face + Math.PI + (inNow ? 0 : SEAT_OUT.yaw);
    s.pitch = inNow ? RIDE_PITCH.seat : SEAT_OUT.pitch;
    s.aimedAt = -1e9;
    if (!inNow) s.distNow = s.dist;
  }

  function snap(player) {
    s.focus.set(player.pos.x, player.pos.y + 1.35, player.pos.z);
    if (s.seat && !inside()) s.focus.set(s.seat.mid.x, s.seat.mid.y, s.seat.mid.z);
    s.fv.set(0, 0, 0);
    if (!s.seat) s.yaw = player.yaw + Math.PI; // (sat in a cabin, the view it started with stays)
    s.distNow = s.dist;
    s.was = null;
    s.pace = s.air = s.along = 0;
    apply(0, 0);
  }

  // your move this frame (into mv; a warp's jump is no move), and how much of it the focus takes along (s.along); returns
  // the change in that, which the spring hands over
  const mv = new THREE.Vector3();
  function moved(dt, player) {
    const p = player.pos, st = player.state, was = s.along;
    dt = dt > 0 ? dt : 0;
    mv.set(0, 0, 0);
    if (s.was && dt > 0) mv.subVectors(p, s.was);
    const step = mv.length();
    if (!Number.isFinite(step) || step > Math.max(30, 400 * dt)) mv.set(0, 0, 0);
    else if (dt > 0) s.pace += (step / dt - s.pace) * Math.min(1, dt * 8);
    if (!Number.isFinite(s.pace)) s.pace = 0;
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) (s.was ??= new THREE.Vector3()).copy(p);
    s.air = player.grounded || st.swim ? 0 : s.air + dt;
    const long = st.flying || (st.floating && !player.grounded) || s.airborne || s.air > AIRBORNE; // (flight, a long fall: from the first frame)
    const want = long ? 1 : st.mount ? 0 : carry(s.pace); // (a ride keeps its own follow, till it's a long time in the air)
    s.along = want > s.along ? want : s.along + (want - s.along) * Math.min(1, dt * 8); // (on at once, off gently)
    if (!Number.isFinite(s.along)) s.along = 0;
    return s.along - was;
  }

  function lookFrom(origin) {
    camera.position.copy(origin);
    camera.lookAt(origin.x - dir.x, origin.y - dir.y, origin.z - dir.z);
  }

  function apply(dt, t, player) {
    const cp = Math.cos(s.pitch);
    dir.set(Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp);
    if (s.deck) {
      // in a ship's glass hall: the ship says where the lens hangs, you say where it looks
      const D = s.deck;
      s.focus.set(D.x, D.y + 1.35, D.z);
      D.place(s.yaw, s.view === "first", camPos);
      lookFrom(camPos);
      if (D.roll) camera.rotateZ(D.roll);
      return;
    }
    if (inside()) {
      // sat in a cabin: from your eyes, the way you look, the cabin's swing nodding and rolling the view
      const e = s.seat;
      s.focus.set(e.x, e.y, e.z);
      camera.position.set(e.x, e.y, e.z);
      camera.lookAt(e.x - dir.x, e.y - dir.y + (e.nod ?? 0), e.z - dir.z);
      if (e.roll) camera.rotateZ(e.roll);
      return;
    }
    if (s.view === "first" && s.eyes) {
      const e = s.eyes;
      s.focus.set(e.x, e.y, e.z);
      camera.position.set(e.x, e.y, e.z);
      camera.lookAt(e.x - dir.x, e.y - dir.y + e.nod, e.z - dir.z);
      if (e.roll) camera.rotateZ(e.roll);
      return;
    }
    if (s.view === "first") {
      const eyeY = (player ? player.pos.y : s.focus.y - EYE) + EYE;
      s.focus.set(player ? player.pos.x : s.focus.x, eyeY, player ? player.pos.z : s.focus.z);
      lookFrom(s.focus);
      return;
    }
    if (s.shoulder && !s.chase && !s.seat) {
      // over the right shoulder: out to the side from the head, then back, each stopped short of a wall
      // (a phone held upright: a narrower view, so further back and nearer the middle)
      const tall = camera.aspect < 0.9, off = SHOULDER.side * (tall ? 0.5 : 1) * (1 + (s.out - 1) * 0.5);
      side.set(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      const sh = Math.min(off, colliders.ray(s.focus, side, off + 0.3) - 0.25);
      camPos.copy(s.focus).addScaledVector(side, Math.max(0, sh));
      const far = s.sDist * s.out * (tall ? 1.5 : 1), hit = colliders.ray(camPos, dir, far + 0.4);
      const target = Math.max(0.6, Math.min(far, hit - 0.35));
      s.distNow += (target - s.distNow) * Math.min(1, dt * (target < s.distNow ? 20 : 5));
      if (dt === 0) s.distNow = target;
      camPos.addScaledVector(dir, s.distNow);
      if (s.shake > 0) {
        camPos.x += (Math.sin(t * 91) * 0.5 + Math.sin(t * 57) * 0.5) * s.shake * 0.12;
        camPos.y += Math.sin(t * 73) * s.shake * 0.12;
        s.shake = Math.max(0, s.shake - dt * 2.5);
      }
      lookFrom(camPos);
      return;
    }
    // camera collision: start from the focus, stop short of whatever is in the way
    const want = s.dist * (camera.aspect < 0.9 ? 1.22 : 1) * (1 + s.fly * 0.14 + s.pull + s.nitro * 0.08) * (s.chase ? 0.78 + Math.min(0.45, s.chase.speed * 0.005) : 1);
    // in a room the free camera on foot also stops short of its doorway: out through it, it sat at arm's length from
    // the building's lit doorway arch (and the building's drawn from out there); walking in, that stop eases in from
    // where the camera would be anyway (rooms-in.js doorRay's `far`), so it follows you through the door
    const inRoom = s.roomRay && !s.chase && !s.seat && !s.photo && !player?.state.mount;
    const hit = inRoom ? Math.min(colliders.ray(s.focus, dir, want + 0.4), s.roomRay(s.focus, dir, want + 0.45)) : colliders.ray(s.focus, dir, want + 0.4);
    const target = Math.max(inRoom ? ROOM.near : DIST_MIN * 0.5, Math.min(want, hit - 0.45));
    // pull in fast, ease back out
    s.distNow += (target - s.distNow) * Math.min(1, dt * (target < s.distNow ? 18 : 3.5));
    if (dt === 0) s.distNow = target;
    camPos.copy(s.focus).addScaledVector(dir, s.distNow);
    camera.position.copy(camPos);
    if (s.shake > 0) {
      camera.position.x += (Math.sin(t * 91) * 0.5 + Math.sin(t * 57) * 0.5) * s.shake * 0.25;
      camera.position.y += Math.sin(t * 73) * s.shake * 0.25;
      s.shake = Math.max(0, s.shake - dt * 2.5);
    }
    camera.lookAt(s.focus);
    if (s.tilt > 0.002) camera.rotateX(s.tilt);
  }

  return {
    state: s,
    snap,
    get yaw() {
      return s.yaw;
    },
    get view() {
      return inside() ? "seat" : s.view;
    },
    /**
     * Sat in a cabin: { x, y, z } your eyes, `face` the way the cabin goes (the view starts looking out that way, a
     * little down), `roll` and `nod` its swing (radians), `mid` { x, y, z } the cabin's middle (the views from outside
     * orbit it); every frame while you ride. null: back to following you.
     */
    seat(o) {
      if (!o && s.seat) s.distNow = s.dist;
      if (!o) return void (s.seat = null);
      const m = o.mid ?? o, sat = !s.seat;
      s.seat ??= { mid: {} };
      Object.assign(s.seat, { x: o.x, y: o.y, z: o.z, face: o.face ?? 0, roll: o.roll ?? 0, nod: o.nod ?? 0 });
      Object.assign(s.seat.mid, { x: m.x, y: m.y, z: m.z });
      if (sat) seatLook(inside());
    },
    /**
     * Standing in a ship's glass hall (Send Royale's: royale/cabin.js), every frame: { x, y, z } your feet, `face` the
     * way the ship goes, `pitch` how far down it's best to look now (radians), `roll` its sway, `place(yaw, first, out)`
     * where the lens hangs. The view eases to `face` and `pitch` till you look round yourself. null: back to following you.
     */
    deck(o) {
      if (!o) {
        if (s.deck) (s.deck = null), (s.distNow = 1.4), (s.was = null), s.fv.set(0, 0, 0);
        return;
      }
      if (!s.deck) (s.deck = {}), (s.yaw = o.face + Math.PI), (s.pitch = o.pitch), (s.aimedAt = -1e9), (s.settle = null);
      Object.assign(s.deck, o);
    },
    /**
     * Driving a car: { x, y, z } its middle, `yaw` its heading, `speed` m/s; every frame while you drive (null: back to
     * following you). The focus sits on the car with no lag (at 100 m/s any spring trails it), the view swings in
     * behind it a little late (a slide shows), further back and wider the faster it goes.
     */
    chase(o) {
      if (o && !s.chase) {
        s.yaw = o.yaw + Math.PI;
        s.pitch = 0.2;
        s.aimedAt = -1e9;
        s.fv.set(0, 0, 0);
      }
      if (!o) return void (s.chase = null);
      s.chase ??= { x: 0, y: 0, z: 0, yaw: 0, speed: 0 };
      Object.assign(s.chase, { x: o.x, y: o.y, z: o.z, yaw: o.yaw, speed: o.speed ?? 0 });
    },
    /** Your eyes in a car in first person: { x, y, z, roll, nod } (rad), every frame; steady: the look doesn't ease back to the road. null: back over your feet. */
    eyes(o, steady = false) {
      (s.eyes = o), (s.steady = Boolean(o) && steady);
    },
    /**
     * "third" (the free camera), "shoulder" (third person over the shoulder) or "first". Photo mode keeps the free
     * orbit so the picture can include you. Returns true in the crosshair's views (aim()).
     */
    setView(mode) {
      s.view = mode === "first" && !s.photo ? "first" : "third";
      const sh = mode === "shoulder" && !s.photo;
      if (sh !== s.shoulder) (s.shoulder = sh), (s.distNow = sh ? s.sDist : s.dist);
      return this.aiming;
    },
    /** Settings → Controls: re-centre the view when riding (Third and First person), and the return speed (1–10). */
    setRideCentre(on, speed) {
      s.rideOn = on !== false;
      s.rideW = returnRate(speed);
    },
    /** The view by name: "free", "shoulder", "first" (or "seat": first person in a cabin). */
    get mode() {
      return inside() ? "seat" : s.view === "first" ? "first" : s.shoulder ? "shoulder" : "free";
    },
    /** The crosshair's views (over the shoulder, first person), when nothing else has the camera. */
    get aiming() {
      return (s.view === "first" || s.shoulder) && !s.seat && !s.chase && !s.photo && !s.deck;
    },
    /**
     * The crosshair's ray: { origin (the lens), dir (unit, through the middle of the screen) }, the same object each
     * call. In the free view it's the camera's own look too, for whoever wants it.
     */
    aim() {
      camera.getWorldPosition(AIM.origin);
      camera.getWorldDirection(AIM.dir);
      return AIM;
    },
    /** Where the crosshair's ray meets the world (the colliders) within `range` m: a point, written into out. */
    aimPoint(range = 60, out = new THREE.Vector3()) {
      const a = this.aim(), hit = colliders.ray(a.origin, a.dir, range);
      return out.copy(a.origin).addScaledVector(a.dir, Math.min(range, Number.isFinite(hit) ? hit : range));
    },
    /** After something else moves the camera (the sea), point it again for the current view. */
    reaim() {
      const cp = Math.cos(s.pitch);
      dir.set(Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp);
      if (s.view === "first" || (s.shoulder && !s.chase)) lookFrom(camera.position);
      else {
        camera.lookAt(s.focus);
        if (s.tilt > 0.002) camera.rotateX(s.tilt);
      }
    },
    /** Called every frame after the player moved. */
    update(dt, t, player, input, reduced = false, idle = 0) {
      // orbit and zoom from the input. Yaw is free all the way around; pitch runs pole to pole.
      if (s.seat && inside() !== s.seat.in) seatLook(inside()); // (V mid-ride, in a cabin)
      const o = input.orbit;
      const looked = Boolean(o.dx || o.dy);
      if (looked) {
        s.yaw -= o.dx * 0.0062;
        s.pitch = clampPitch(s.pitch + o.dy * 0.0045);
        s.aimedAt = t;
        s.settle = null; // (you looked round yourself: the view is yours)
      }
      if (s.deck && s.aimedAt < 0) { // (the ship's best view, till you look round yourself)
        const k = Math.min(1, dt * 0.9), d = s.deck.face + Math.PI - s.yaw;
        s.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * k;
        s.pitch += (s.deck.pitch - s.pitch) * k;
      }
      // a room's door: the free view on foot eases in (ROOM) and back out, till you look or zoom yourself
      if (s.roomEase) {
        const e = s.roomEase;
        if (looked || input.zoom || s.view === "first" || s.shoulder || s.chase || s.seat || s.photo || player.state.mount) s.roomEase = null;
        else {
          const k = Math.min(1, dt * 2.5);
          s.pitch += (e.pitch - s.pitch) * k;
          s.dist += (e.dist - s.dist) * k;
          if (Math.abs(e.pitch - s.pitch) < 0.002 && Math.abs(e.dist - s.dist) < 0.01) (s.pitch = e.pitch), (s.dist = e.dist), (s.roomEase = null);
        }
      }
      if (input.zoom && s.shoulder && !s.seat) s.sDist = Math.max(SHOULDER.min, Math.min(SHOULDER.max, s.sDist + input.zoom * 0.3));
      else if (input.zoom && s.view !== "first") s.dist = Math.max(DIST_MIN, Math.min(DIST_MAX * (s.photo ? 1.8 : 1), s.dist + input.zoom * 0.6));
      // the crosshair's views look a little short of the poles (a mouse flung up or down doesn't flip the aim)
      if (this.aiming) s.pitch = Math.max(-1.3, Math.min(1.3, s.pitch));
      // the focus springs after the player (critically damped), a little ahead of where they're going
      const ahead = Math.min(1.2, player.state.speed * 0.12);
      tmp.set(player.pos.x + Math.sin(player.yaw) * ahead, player.pos.y + 1.35, player.pos.z + Math.cos(player.yaw) * ahead);
      const flying = player.state.flying;
      s.fly += ((flying ? 1 : 0) - s.fly) * Math.min(1, dt * 1.6);
      const handed = moved(dt, player), along = s.along; // (in flight, a long fall, at speed: the focus goes with you)
      const ch = s.chase;
      // riding in Third or First person: the centre is the way the ride goes, the look eases back to it (ridecam.js)
      // (turned off in Settings, the look stays where you put it: a car's chase doesn't swing it back either). Sat in a
      // cabin only from your eyes: outside it the orbit stays where you put it
      const st = player.state, rideView = Boolean(s.seat ? inside() : st.mount) && (s.view === "first" || s.shoulder) && !s.photo, riding = rideView && s.rideOn;
      if (riding) {
        const v = player.vel, seat = s.seat;
        const r = s.ride.step(dt, {
          camYaw: s.yaw,
          pitch: s.pitch,
          looked: looked || s.steady || Boolean(input.lookHeld),
          pitch0: inside() ? RIDE_PITCH.seat : s.view === "first" ? RIDE_PITCH.first : ch ? RIDE_PITCH.car : RIDE_PITCH.shoulder,
          yaw: seat ? seat.face : st.yaw ?? player.yaw,
          vx: seat ? 0 : v?.x ?? 0,
          vz: seat ? 0 : v?.z ?? 0,
          w: s.rideW,
        });
        s.yaw = r.yaw;
        s.pitch = clampPitch(r.pitch);
      } else if (s.ride.on) s.ride.stop();
      if (ch) {
        // behind the car you drive: on it, swinging in after its heading (unless you looked round in the last second)
        const ah = Math.min(2.5, ch.speed * 0.03);
        s.focus.set(ch.x + Math.sin(ch.yaw) * ah, s.focus.y + (ch.y + 1.15 - s.focus.y) * Math.min(1, dt * 10), ch.z + Math.cos(ch.yaw) * ah);
        if (dt === 0 || Math.abs(ch.y + 1.15 - s.focus.y) > 6) s.focus.y = ch.y + 1.15;
        s.fv.set(0, 0, 0);
        if (t - s.aimedAt > 1.1 && !s.photo && !rideView) {
          const d = Math.atan2(Math.sin(ch.yaw + Math.PI - s.yaw), Math.cos(ch.yaw + Math.PI - s.yaw));
          s.yaw += d * Math.min(1, dt * (ch.speed > 3 ? 4.2 : 1.5));
          s.pitch += (0.17 - s.pitch) * Math.min(1, dt * 2);
        }
      } else if (s.seat) {
        // in a cabin: from your eyes (apply), or orbiting its middle with no lag (it carries you at the cable's speed)
        if (!inside()) s.focus.set(s.seat.mid.x, s.seat.mid.y, s.seat.mid.z);
        s.fv.set(0, 0, 0);
      } else if (s.view === "first") s.fv.set(0, 0, 0);
      else if (s.shoulder) {
        // over the shoulder: the pivot on your head, no lag (the crosshair stays where you put it), a softer climb
        s.focus.x = player.pos.x;
        s.focus.z = player.pos.z;
        const out = RIDE_OUT[player.state.mount] ?? 1;
        s.out = dt === 0 ? out : s.out + (out - s.out) * Math.min(1, dt * 3.5);
        const up = player.pos.y + SHOULDER.y + (s.out - 1) * 0.6;
        s.focus.y += mv.y * along;
        s.focus.y += (up - s.focus.y) * Math.min(1, dt * 18);
        if (dt === 0 || Math.abs(up - s.focus.y) > 4) s.focus.y = up;
        s.fv.set(0, 0, 0);
        // the hero faces where you look (on foot or flying: a ride, the sea and the snow steer themselves)
        const st = player.state;
        if (!st.swim && !st.ski && !st.ride && !st.inCar && !player.hooks?.sport && !st.frozen) {
          const y = s.yaw + Math.PI;
          st.yaw = Math.atan2(Math.sin(y), Math.cos(y));
        }
      } else {
        const w = player.grounded ? 11 : flying ? 9 : 7;
        const k = w * w, c = 2 * w;
        for (const ax of AXES) {
          // carried: the spring's own speed is what's on top of the carry. As the carry comes on it takes over what the
          // spring already had of your speed (none, at a launch: the view goes with you at once); as it goes off the
          // spring picks your speed up, so the focus never lurches
          s.focus[ax] += mv[ax] * along;
          const vt = dt > 0 ? mv[ax] / dt : 0;
          if (handed < 0) s.fv[ax] -= vt * handed;
          else if (handed > 0 && vt * s.fv[ax] > 0) s.fv[ax] -= handed * Math.sign(vt) * Math.min(Math.abs(vt), Math.abs(s.fv[ax]));
          const wy = ax === "y" ? (flying ? 0.8 : 0.6) : 1; // vertical is softer: jumps don't jerk the view (a climb keeps up)
          const acc = (tmp[ax] - s.focus[ax]) * k * wy - s.fv[ax] * c * Math.sqrt(wy);
          s.fv[ax] += acc * dt;
          s.focus[ax] += s.fv[ax] * dt;
        }
      }
      // swing in behind a runner, unless the player aimed the camera in the last 1.6 s.
      // First person keeps the look where you put it.
      const moving = player.state.speed > 1.2;
      if (s.view !== "first" && !s.shoulder && !ch && moving && t - s.aimedAt > 1.6 && !s.photo) {
        let d = player.yaw + Math.PI - s.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        // only when roughly going away from the camera or sideways: running at it keeps the view
        if (Math.abs(d) < 2.3) s.yaw += d * Math.min(1, dt * 0.9 * Math.min(1, player.state.speed / 6));
      }
      // on a rock wall: from low down and to one side, so your hands, the holds over you and the way up are in view
      if (s.wall && s.view !== "first" && !s.shoulder && !s.photo && t - s.aimedAt > 1.4) {
        const k = Math.min(1, dt * 1.8), d = s.wall.yaw - s.yaw;
        s.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * k;
        s.pitch += (s.wall.pitch - s.pitch) * k;
        s.dist += (s.wall.dist - s.dist) * k;
      }
      // an arrival's view eases back once you're on your way
      if (s.settle && moving) {
        const k = Math.min(1, dt * 1.2);
        s.pitch += (s.settle.pitch - s.pitch) * k;
        s.dist += (s.settle.dist - s.dist) * k;
        if (Math.abs(s.pitch - s.settle.pitch) < 0.01) s.settle = null;
      }
      // up at the sky (the fireworks): the view eases there, till you look round or walk off yourself
      if (s.sky) {
        if (looked || moving || s.seat || s.deck || s.wall || ch || s.photo || t > (s.sky.till ??= t + 5)) s.sky = null;
        else {
          const k = Math.min(1, dt * 1.9), d = s.sky.yaw === null ? 0 : s.sky.yaw - s.yaw;
          s.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * k;
          s.pitch += (s.sky.pitch - s.pitch) * k;
          if (s.sky.dist) s.dist += (s.sky.dist - s.dist) * k;
        }
      }
      const up = s.gaze && !moving && s.view !== "first" && !s.shoulder && !s.seat && !s.deck && !s.wall && !ch && !s.photo && !s.roomRay ? s.gaze : 0;
      s.tilt += (up - s.tilt) * Math.min(1, dt * (up ? 1.5 : 3));
      // idle drift
      if (s.view !== "first" && !s.shoulder && !s.seat && !s.deck && !s.gaze && !reduced && idle > 9 && !moving && !s.photo) s.yaw += dt * 0.05;
      // a touch wider when running; a phone held upright sees more around you (wider, a little further back)
      const portrait = camera.aspect < 0.9;
      const base = (portrait ? 66 : 55) + (inside() ? 12 : ch && s.view === "first" ? (portrait ? 10 : 7) : s.deck ? (portrait ? 14 : 19) : 0); // (wider in a cabin, in a car's seat, and in a ship's hall: its windows all round you)
      s.kickFov = Math.max(0, s.kickFov - dt * Math.max(6, s.kickFov * 3.2));
      s.pull = Math.max(0, s.pull - dt * Math.max(0.12, s.pull * 3));
      s.nitro += ((s.nitroOn && !reduced ? 1 : 0) - s.nitro) * Math.min(1, dt * 4);
      const fovT = reduced ? base : base + Math.min(5, Math.max(0, player.state.speed - 5) * 1.3) + s.kickFov + s.nitro * 7 + (ch ? Math.min(13, ch.speed * 0.11) : 0);
      s.fov += (fovT - s.fov) * Math.min(1, dt * (s.kickFov > 0.5 ? 12 : 3)); // a kick snaps wide, then eases back
      if (Math.abs(camera.fov - s.fov) > 0.01) {
        camera.fov = s.fov;
        camera.updateProjectionMatrix();
      }
      apply(dt, t, player);
    },
    shake(amount, reduced) {
      if (!reduced) s.shake = Math.max(s.shake, amount);
    },
    /** A boost's punch: the FOV kicks `fov` degrees wider and the camera pulls back `pull` (a fraction), both dying away. */
    kick(fov, pull, reduced) {
      if (reduced) return;
      s.kickFov = Math.max(s.kickFov, fov);
      s.pull = Math.max(s.pull, pull);
    },
    /** Something has you in the air (a BASE jump and its canopy: peak/index.js): the focus goes with you from the first frame. */
    airborne(on) {
      s.airborne = Boolean(on);
    },
    /**
     * In a building's room or not (rooms-in.js), every frame: going in, the free view eases to ROOM (never further
     * out than you had it); coming out, back to how you had it. ray (from, dir) => m: how far the room's doorway is
     * that way (the free camera stays inside). Nothing else changes.
     */
    room(on, ray = null) {
      on = Boolean(on);
      s.roomRay = on && typeof ray === "function" ? ray : null;
      if (on === s.room) return;
      s.room = on;
      if (on) {
        s.roomWas = { pitch: s.pitch, dist: s.dist };
        s.roomEase = { pitch: ROOM.pitch, dist: Math.min(s.dist, ROOM.dist) };
        s.settle = null; // (an arrival's view is over: you're indoors)
      } else (s.roomEase = s.roomWas), (s.roomWas = null);
    },
    /** Nitro on or off: a wider view held while it lasts (not under reduced motion). */
    setNitro(on) {
      s.nitroOn = on;
    },
    /**
     * Up at the sky (the New Year fireworks): the view eases to `pitch` (below 0 looks up), from `yaw` when there's one,
     * at `dist`; looking round or walking off ends it, and the usual view comes back once you're on your way.
     */
    lookUp({ yaw = null, pitch = 0.07, dist = null } = {}) {
      s.sky = { yaw, pitch, dist, till: null };
      s.settle = { pitch: REST.pitch, dist: REST.dist };
    },
    /** While the sky is the thing to see (radians, 0: no longer): the lens tips up by it whenever you stand still. */
    gaze(up = 0) {
      s.gaze = up;
    },
    /** True while the lens is tipped up at the sky (you stand still and watch). */
    get gazing() {
      return s.tilt > 0.12;
    },
    /** The orbit's pitch and distance now (for tools and tests). */
    get orbit() {
      return { pitch: s.pitch, dist: s.dist, settling: Boolean(s.settle) };
    },
    /** Ends an arrival's view at once (a warp away from it): back to the usual view. */
    unsettle() {
      if (!s.settle) return;
      s.pitch = s.settle.pitch;
      s.dist = s.settle.dist;
      s.settle = null;
    },
    /** Aims the camera to look from `yaw` (radians) — e.g. at a door, or behind you after a warp; a pitch and distance with it are an arrival's view (eases back once you walk off). */
    face(yaw, pitch = null, dist = null) {
      s.yaw = yaw;
      // a view to arrive to (the Ascension Deck's, looking down): once you walk off, back to how you had it
      if (pitch != null && dist != null) s.settle = { pitch: REST.pitch, dist: REST.dist }; // (then the usual view)
      if (pitch != null) s.pitch = clampPitch(pitch);
      if (dist != null) s.dist = Math.max(s.dist, Math.min(DIST_MAX, dist)); // (a wider view: never closer than you had it)
      s.aimedAt = -1e9;
    },
    /** On a rock wall (a climb): the view to ease to, { yaw, pitch, dist }; null: off it, and back to how you had it. */
    wall(v) {
      if (v && !s.wall) (s.wallWas = { pitch: s.pitch, dist: s.dist }), (s.settle = null);
      if (!v && s.wall) (s.settle = { pitch: Math.max(0.2, s.wallWas.pitch), dist: s.wallWas.dist }), (s.wallWas = null);
      s.wall = v;
    },
    setPhoto(on) {
      s.photo = on;
      if (on) s.view = "third";
      if (!on) s.dist = Math.min(s.dist, DIST_MAX);
    },
    /** The camera's position for the minimap and sounds. */
    get position() {
      return from.copy(camera.position);
    },
  };
}
