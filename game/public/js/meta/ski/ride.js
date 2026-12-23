// Skiing (UNIVERSE.md §4 "The mountains and the ski resort"): the physics of a Sendling on skis and the tricks it
// lands, as pure maths over the ground's height (no three.js, no DOM: node tests ski the trails with it). ski/index.js
// runs it in the player's place while you ski, through player.js `hooks.ski`.
//
// On the snow: gravity along the slope, the skis' grip turning the speed the way they point (a carve keeps most of
// it, a skid scrubs it), the snow's friction and the air's drag (tuck to go faster), steering that tightens at
// speed, a pole push on the flat, a snowplough to slow down; nitro (input.rocket) a rocket pack's push. Off a lip, a cliff or a hop: a ballistic arc in
// which you spin (left/right), flip (forward/back) and grab (held); the landing is clean when you come down square
// (spins in halves, flips in wholes, within a margin), sketchy a little past that, a crash past that or onto the
// flat from too high. Trees are trunks you crash into.
//
// Rails and boxes are ridden as a park rider rides them: you lock on in the stance you come down in (along it, a 50-50,
// or switch; across it, a boardslide, or a lipslide when you came round the other way), and a spin in the air before
// counts as the spin on (a 270 on). On it, W or S presses the nose or the tail (on a 50-50), and you keep your balance
// with A/D: it tips away by itself, and past the edge you fall off that side. Off the end (or popped off with Space) the
// spin you add is the spin off (to 270 out); come off across it and let go, and you turn back square to land. In the
// superpipe a wall's lip sends you straight up (the pipe's vert): what carried you out over the deck is gone, and you
// come back down onto the wall.
//
//   const r = createRide({ heightAt, normalAt, railAt, treeAt, pipeAt }); r.place(x, y, z, heading); r.step(dt, input) → events
import { trickScore, TRICK } from "./resort.js";
import { wrapAngle as wrapPi } from "../../helpers.js";

export const SKI = {
  g: 9.81,
  glide: 0.035, // the snow's friction (μ) on a flat ski
  brake: 0.5, // more μ in a snowplough
  dragStand: 0.0072, // the air's drag per (m/s)² standing up; tucked it's less
  dragTuck: 0.0042,
  powderMu: 0.07, // deep powder's extra friction (all of it at depth 1) ...
  powderDrag: 0.004, // ... and drag per (m/s)²: pushing through it
  sinkMax: 0.22, // m your skis go down in the deepest of it
  maxSpeed: 33, // m/s, everything included (the server allows 40 across)
  rocket: 12, // m/s² from the rocket pack while nitro burns (along the skis; in the air, the way you're going)
  rocketMax: 37, // m/s at most while it burns; after, back down to maxSpeed at ...
  overEase: 6, // ... m/s² (not all at once)
  grip: 8, // how fast the edges turn the speed the way the skis point (1/s)
  gripSkid: 2.4, // braking: the skis skid sideways
  carve: 0.72, // how much of the sideways speed a carve turns into speed along the skis
  turnSlow: 2.6, // rad/s at a standstill
  turnFast: 1.35, // rad/s flat out
  pop: 5.4, // m/s up off the snow (Space)
  push: 3.4, // m/s² of pole push on the flat (forward, under pushMax)
  pushMax: 6.5,
  spinRate: 6.8, // rad/s in the air (about 390°/s)
  flipRate: 5.4,
  settle: 3.2, // rad/s a spin or flip eases toward square when you let go
  landSpin: 38, // degrees off square that still lands clean (sketchy to 72)
  landFlip: 52, // (sketchy to 90)
  hardLand: 16, // m/s straight into the snow that a landing can take (sketchy to 21)
  crashT: 1.6, // s on the snow after a crash
  sub: 1 / 120, // the longest step
};
/**
 * A snowboard's feel against skis: its whole edge bites (more grip, a carve keeps more), it turns quicker and pops a
 * little higher off its tail, spins come round faster, it skids wider when you brake (a heelside slide) and floats
 * higher in powder (it sinks less and drags less there); a little more drag standing sideways.
 */
export const BOARD = { ...SKI, grip: 9.5, gripSkid: 3.1, carve: 0.8, turnSlow: 3.0, turnFast: 1.6, pop: 6.0, spinRate: 7.8, dragStand: 0.0078, powderMu: 0.045, powderDrag: 0.003, sinkMax: 0.16 };
const TAU = Math.PI * 2;
const toDeg = (r) => (r * 180) / Math.PI;

/**
 * @param o.heightAt (x, z) → the snow's height
 * @param o.normalAt (x, z, out) → its normal [x, y, z]
 * @param o.railAt   (x, z, y) → { rail, top, k } when feet at y are on a rail or box, else null
 * @param o.treeAt   (x, z) → truthy where a trunk stands (or what it is: "tree", "post", "lodge": the crash's `why`)
 * @param o.powderAt (x, z) → how deep the loose snow is there, 0..1 (powder.js: none on the groomed trails): it slows you
 *                   and takes your skis a little way down into it (`sink`, m: for the pose, not the physics)
 */
/** A rail's point d m along it (level metres, resort.js rails' `pts` and `at`): { x, y, z, dx, dy, dz (its way, unit) }. */
function railPoint(r, d, out) {
  let i = 1;
  while (i < r.pts.length - 1 && r.at[i] < d) i++;
  const p = r.pts[i - 1], q = r.pts[i], L = r.at[i] - r.at[i - 1], k = Math.max(0, Math.min(1, (d - r.at[i - 1]) / L));
  out.x = p.x + (q.x - p.x) * k;
  out.y = p.y + (q.y - p.y) * k;
  out.z = p.z + (q.z - p.z) * k;
  const ex = q.x - p.x, ey = q.y - p.y, ez = q.z - p.z, n = Math.hypot(ex, ey, ez);
  out.dx = ex / n;
  out.dy = ey / n;
  out.dz = ez / n;
  return out;
}
// the rails' feel: how fast a rider's balance tips away by itself (1/s; a box's flat top is steadier), how hard A/D bring
// it back, the wobble that starts it; a press's tilt (rad); the time you have to let a slide across the rail turn square
export const RAIL = { tip: [1.6, 1.0], hold: 2.6, wobble: [0.5, 0.3], lean: [0.12, 0.08], press: 0.3, square: 0.9 };

export function createRide({ heightAt, normalAt, railAt = () => null, treeAt = () => false, powderAt = () => 0, pipeAt = () => null, kind = "ski" }) {
  let K = kind === "board" ? BOARD : SKI; // the tuning: skis, or a snowboard
  let st = 1; // a board's stance (1 regular, −1 goofy): a spin's frontside or backside
  const s = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    heading: 0, // where the skis point (yaw: facing (sin, cos))
    onSnow: true,
    air: 0, // s in the air (or on a rail since the last landing)
    spin: 0, flip: 0, spinV: 0, flipV: 0,
    spinTotal: 0, flipTotal: 0, // degrees turned this air (abs)
    flipDir: 1,
    grab: 0, grabKind: 0, grabbing: false,
    armSpin: 0, armFlip: 0, // s before a steer or a lean held from the snow starts a spin or a flip (a mogul's hop isn't a trick)
    apexY: 0,
    clear: 0, // the most air under you this flight (m over the snow below)
    rail: null, railT: 0, railKind: "rail",
    // on a rail: its profile, how far along it (m, level), which way you ride it (±1), your stance across it (rad off
    // the way you go: 0 a 50-50, π switch, ±π/2 across), the slide's name, a press held (s) and which (0 nose, 1 tail),
    // the balance (−1..1: past it you fall off), the spin on (degrees, from the air before); since coming off one, how
    // long a slide across it may still turn square, and whether you fell off
    railProf: "down", railD: 0, railDir: 1, stance: 0, slide: "", slideSw: false, press: 0, pressKind: 0, pressing: 0, bal: 0, balPhase: 0, spinOn: 0, railOut: 0, fell: false,
    vert: false, // sent up off the superpipe's wall
    offRail: null, offT: 0, // a rail you just fell off (out of reach a moment: you don't land back on it)
    crash: 0, crashSpin: 0,
    tuck: 0, brake: 0, edge: 0, push: 0, // 0..1, 0..1, −1..1, 0 or 1: poling or skating on the flat (for the pose)
    speed: 0,
    sw: false,
    n: [0, 1, 0],
    powder: 0, // how deep the snow under you is (0..1)
    sink: 0, // m your skis are down in it (eased)
  };
  const N = [0, 1, 0], N2 = [0, 1, 0];
  const events = [];

  function place(x, y, z, heading = s.heading, v = 0) {
    s.x = x;
    s.z = z;
    s.y = Math.max(y, heightAt(x, z));
    s.heading = heading;
    s.vx = Math.sin(heading) * v;
    s.vz = Math.cos(heading) * v;
    s.vy = 0;
    s.onSnow = true;
    s.air = s.spin = s.flip = s.spinV = s.flipV = s.spinTotal = s.flipTotal = s.grab = s.crash = 0;
    s.grabbing = false;
    s.rail = null;
    s.railT = 0;
    s.sw = false;
    s.slide = "";
    s.press = s.bal = s.spinOn = s.railOut = 0;
    s.fell = s.vert = false;
  }

  function takeOff() {
    // off the superpipe's wall: straight up (what would carry you out over its deck is gone)
    const pp = pipeAt(s.x, s.z);
    s.vert = Boolean(pp && pp.wall > 0.55);
    if (s.vert) {
      const ox = Math.sign(pp.l) * pp.ax, oz = Math.sign(pp.l) * pp.az, out = s.vx * ox + s.vz * oz;
      if (out > 0) (s.vx -= ox * out * 1.06), (s.vz -= oz * out * 1.06);
    }
    s.onSnow = false;
    s.air = s.rail ? s.air : 0;
    s.spin = s.flip = s.spinV = s.flipV = 0;
    s.spinTotal = s.flipTotal = 0;
    s.grab = 0;
    s.grabbing = false;
    s.apexY = s.y;
    s.clear = 0;
    s.armSpin = 0.1;
    s.armFlip = 0.22;
    events.push({ type: "takeoff", y: s.y });
  }

  function land(n) {
    const spinDir = Math.sign(s.spin) || 1; // which way round (on a board: frontside or backside)
    const into = -(s.vx * n[0] + s.vy * n[1] + s.vz * n[2]);
    const halves = Math.round(s.spin / Math.PI), wholes = Math.round(s.flip / TAU);
    const spinOff = Math.abs(toDeg(wrapPi(s.spin - halves * Math.PI)));
    const flipOff = Math.abs(toDeg(s.flip - wholes * TAU));
    const clean = spinOff <= K.landSpin && flipOff <= K.landFlip && into <= K.hardLand && !s.grabbing;
    const sketchy = !clean && spinOff <= 72 && flipOff <= 90 && into <= K.hardLand + 5;
    // keep the speed along the slope, lose the part into it
    const vn = s.vx * n[0] + s.vy * n[1] + s.vz * n[2];
    if (vn < 0) (s.vx -= vn * n[0]), (s.vy -= vn * n[1]), (s.vz -= vn * n[2]);
    s.heading = wrapPi(s.heading + halves * Math.PI);
    const sw = halves % 2 !== 0;
    const air = s.air, height = s.clear, railT = s.railT;
    s.onSnow = true;
    s.spin = s.flip = s.spinV = s.flipV = 0;
    const rail = railT >= 0.3 ? { slide: s.slide, slideSw: s.slideSw, press: Math.round(s.press * 100) / 100, pressKind: s.pressKind, spinOn: Math.round(s.spinOn), prof: s.railProf } : {};
    const stats = { air: Math.round(air * 100) / 100, spin: Math.round(s.spinTotal), flip: Math.round(s.flipTotal), flipDir: s.flipDir, grab: Math.round(s.grab * 100) / 100, grabKind: s.grabKind, rail: Math.round(railT * 100) / 100, railKind: s.railKind, height: Math.round(height * 10) / 10, sw, spinDir, ...rail };
    const fell = s.fell;
    s.air = 0;
    s.railT = 0;
    s.grabbing = false;
    s.slide = "";
    s.press = s.spinOn = s.railOut = 0;
    s.fell = s.vert = false;
    if (!clean && !sketchy) return crash(into > K.hardLand + 5 ? "flat" : "rotation", stats);
    if (sketchy) (s.vx *= 0.7), (s.vz *= 0.7), (s.vy *= 0.7);
    // after a switch landing you ride on facing the way you're going (a revert)
    if (sw) s.heading = Math.atan2(s.vx, s.vz);
    s.sw = sw;
    const counts = air >= TRICK.minAir || railT >= 0.3;
    // (a fall off the side of a rail lands sketchy at best)
    const ok = clean && !fell;
    events.push({ type: "land", impact: Math.min(1, into / 20), trick: counts ? { ...stats, clean: ok, ...trickScore({ ...stats, clean: ok, board: K === BOARD, stance: st }) } : null });
  }

  function crash(why, stats = null) {
    s.crash = K.crashT;
    s.crashSpin = 0;
    s.onSnow = true;
    s.rail = null;
    s.slide = "";
    s.press = s.spinOn = s.railOut = 0;
    s.fell = s.vert = false;
    s.air = s.spin = s.flip = s.spinV = s.flipV = s.grab = s.railT = 0;
    s.grabbing = false;
    s.vx *= 0.35;
    s.vz *= 0.35;
    s.vy = Math.min(0, s.vy * 0.35);
    events.push({ type: "crash", why, stats });
  }

  /** The speed limit on speed v: maxSpeed (rocketMax while nitro burns); over it after a boost, eased back down. */
  function overCap(v, h, rocket) {
    const top = rocket ? K.rocketMax : K.maxSpeed;
    return v <= top ? v : rocket ? top : Math.max(top, v - K.overEase * h);
  }
  function onSnowStep(h, input) {
    normalAt(s.x, s.z, N, 0.15);
    const nx = N[0], ny = N[1], nz = N[2];
    s.n[0] = nx, s.n[1] = ny, s.n[2] = nz;
    // the skis' direction along the snow, and across it
    let fx = Math.sin(s.heading), fy = 0, fz = Math.cos(s.heading);
    const fn = fx * nx + fz * nz;
    (fx -= fn * nx), (fy -= fn * ny), (fz -= fn * nz);
    const fl = Math.hypot(fx, fy, fz) || 1;
    (fx /= fl), (fy /= fl), (fz /= fl);
    const cx = ny * fz - nz * fy, cy = nz * fx - nx * fz, cz = nx * fy - ny * fx; // n × f
    // the speed along the skis, across them, and off the snow (the last is left alone: the snow only pushes)
    const vn = s.vx * nx + s.vy * ny + s.vz * nz;
    let vf = s.vx * fx + s.vy * fy + s.vz * fz, vs = s.vx * cx + s.vy * cy + s.vz * cz;
    const crashing = s.crash > 0;
    const steer = crashing ? 0 : input.steer, fwd = crashing ? 0 : input.fwd;
    s.brake = fwd < -0.2 ? Math.min(1, -fwd) : 0;
    s.tuck = fwd > 0.2 && Math.abs(vf) >= K.pushMax ? Math.min(1, fwd) : 0;
    // the edges: sideways speed dies away, a carve keeps most of it along the skis
    const grip = crashing ? 1.2 : s.brake ? K.gripSkid : K.grip;
    const keep = Math.exp(-grip * h);
    const lost = Math.abs(vs) * (1 - keep);
    vs *= keep;
    if (!s.brake && !crashing) vf += Math.sign(vf || 1) * lost * K.carve;
    s.vx = vf * fx + vs * cx + vn * nx;
    s.vy = vf * fy + vs * cy + vn * ny;
    s.vz = vf * fz + vs * cz + vn * nz;
    // gravity, all of it: the snow holds you up where it's under you, and isn't where it falls away faster
    const g = K.g;
    s.vy -= g * h;
    // a pole push on the flat, the way the skis point
    s.push = fwd > 0.2 && Math.abs(vf) < K.pushMax ? 1 : 0;
    if (s.push) (s.vx += fx * K.push * h), (s.vy += fy * K.push * h), (s.vz += fz * K.push * h);
    // nitro: the rocket pack pushes along the skis, the way they're going (switch too)
    const rocket = Boolean(input.rocket) && !crashing;
    if (rocket) {
      const a = K.rocket * h * Math.sign(vf || 1);
      (s.vx += fx * a), (s.vy += fy * a), (s.vz += fz * a);
    }
    // friction, drag, the cap
    let sp = Math.hypot(s.vx, s.vy, s.vz);
    const pw = (s.powder = powderAt(s.x, s.z));
    s.sink += (pw * K.sinkMax - s.sink) * Math.min(1, h * 5);
    if (sp > 1e-4) {
      // deep powder: more friction, and more drag the faster you push through it
      const mu = K.glide + s.brake * K.brake + (crashing ? 0.9 : 0) + pw * K.powderMu;
      const k = K.dragStand + (K.dragTuck - K.dragStand) * s.tuck + pw * K.powderDrag;
      const dec = (mu * g * ny + k * sp * sp) * h;
      const ns = overCap(Math.max(0, sp - dec), h, rocket);
      const r = ns / sp;
      (s.vx *= r), (s.vy *= r), (s.vz *= r);
      sp = ns;
    }
    // steering: quick when slow, wider at speed; a snowplough turns too
    const rate = K.turnSlow + (K.turnFast - K.turnSlow) * Math.min(1, sp / 28);
    s.heading = wrapPi(s.heading - steer * rate * h);
    s.edge += (-steer * Math.min(1, sp / 12) - s.edge) * Math.min(1, h * 8);
    // a hop
    if (input.jump && !crashing) {
      s.vx += nx * K.pop;
      s.vy += ny * K.pop;
      s.vz += nz * K.pop;
      input.jump = false;
      s.x += s.vx * h;
      s.y += s.vy * h + 0.02;
      s.z += s.vz * h;
      takeOff();
      return;
    }
    // move, then follow the snow, leave it, or meet a rail
    const px = s.x, pz = s.z;
    s.x += s.vx * h;
    s.z += s.vz * h;
    s.y += s.vy * h;
    // a trunk: you bounce off it and fall where you were (never inside it, so getting up isn't another crash);
    // already inside one (put there), you ski out
    const hit = !crashing && sp > 2 && treeAt(s.x, s.z);
    if (hit && !treeAt(px, pz)) {
      (s.x = px), (s.z = pz), (s.y = heightAt(px, pz));
      (s.vx = -s.vx), (s.vz = -s.vz);
      return crash(hit === true ? "tree" : hit);
    }
    const rl = !crashing && railAt(s.x, s.z, s.y);
    if (rl && rl.rail !== s.offRail) return startRail(rl);
    // the snow can hold you up but never pull you down: where it falls away faster than gravity
    // could follow (a lip, a cliff's edge, a mogul's crest at speed) you're in the air
    const g2 = heightAt(s.x, s.z);
    if (s.y > g2 + 0.002) return takeOff();
    s.y = g2;
    normalAt(s.x, s.z, N2, 0.15);
    const vn2 = s.vx * N2[0] + s.vy * N2[1] + s.vz * N2[2];
    if (vn2 < 0) (s.vx -= vn2 * N2[0]), (s.vy -= vn2 * N2[1]), (s.vz -= vn2 * N2[2]);
  }

  // locking on: your stance from where your body faces (the skis' heading and the spin in the air) against the way you
  // go along it; the spin you came round with is the spin on
  const RP = {};
  function startRail(rl) {
    const sg = s.vx * rl.dx + s.vz * rl.dz >= 0 ? 1 : -1, tYaw = Math.atan2(rl.dx * sg, rl.dz * sg);
    if (!s.rail) {
      const fromAir = !s.onSnow;
      if (s.onSnow) (s.air = 0), (s.spinTotal = s.flipTotal = s.grab = 0), (s.apexY = s.y);
      s.railT = 0;
      const rel = wrapPi(s.heading + s.spin - tYaw), a = Math.abs(rel);
      if (a < (40 * Math.PI) / 180 || a > (140 * Math.PI) / 180) {
        s.slide = "5050";
        s.slideSw = a > Math.PI / 2;
        s.stance = s.slideSw ? Math.PI : 0;
      } else {
        // across it: a boardslide when you turned toward the side you came from, a lipslide the other way round
        const lat = s.vx * Math.cos(tYaw) - s.vz * Math.sin(tYaw);
        s.slide = Math.sign(rel) === Math.sign(lat || 1) ? "board" : "lip";
        s.slideSw = false;
        s.stance = Math.sign(rel) * (Math.PI / 2);
      }
      s.spinOn = fromAir ? s.spinTotal : 0;
      s.spinTotal = 0; // (from here, what you spin is the spin off)
      s.press = s.pressing = 0;
      s.pressKind = 0;
      s.balPhase = (rl.d * 1.7 + rl.top * 3.1) % 6.28;
      s.offRail = null;
      // you never land on one dead centre: a little lean one way or the other to start
      s.bal = RAIL.lean[rl.rail.kind === "box" ? 1 : 0] * (Math.sin(s.balPhase * 3.7) >= 0 ? 1 : -1);
    }
    s.rail = rl.rail;
    s.railKind = rl.rail.kind;
    s.railProf = rl.rail.prof ?? "down";
    s.railD = rl.d ?? 0;
    s.railDir = sg;
    s.onSnow = false;
    s.y = rl.top;
    s.heading = tYaw;
    s.spin = s.stance;
    s.flip = s.spinV = s.flipV = 0;
  }
  function railStep(h, input) {
    const r = s.rail, sg = s.railDir;
    railPoint(r, s.railD, RP);
    const dx = RP.dx * sg, dy = RP.dy * sg, dz = RP.dz * sg, box = r.kind === "box";
    // along it: gravity down it, the rail's (or the box's) rub
    let v = s.vx * dx + s.vy * dy + s.vz * dz;
    v += -K.g * dy * h - Math.sign(v) * (box ? 0.07 : 0.05) * K.g * h;
    s.railD += sg * v * Math.hypot(RP.dx, RP.dz) * h;
    s.railT += h;
    s.air += h;
    // a press: W the nose, S the tail (on a 50-50)
    s.pressing = s.slide === "5050" && Math.abs(input.fwd) > 0.5 ? Math.sign(input.fwd) : 0;
    if (s.pressing) (s.press += h), (s.pressKind = s.pressing > 0 ? 0 : 1);
    // your balance tips away by itself (a wobble starts it, more on a rail than on a box's flat top); A/D lean back
    const tip = RAIL.tip[box ? 1 : 0], wob = RAIL.wobble[box ? 1 : 0];
    s.bal += (s.bal * tip + wob * (Math.sin(s.railT * 5.3 + s.balPhase) + 0.6 * Math.sin(s.railT * 8.7 + s.balPhase * 2)) + input.steer * RAIL.hold) * h;
    railPoint(r, Math.max(0, Math.min(r.hlen, s.railD)), RP);
    s.x = RP.x;
    s.z = RP.z;
    s.y = RP.y;
    const ndx = RP.dx * sg, ndy = RP.dy * sg, ndz = RP.dz * sg;
    s.vx = ndx * v;
    s.vy = ndy * v;
    s.vz = ndz * v;
    s.heading = Math.atan2(ndx, ndz);
    s.spin = s.stance;
    // off the end, popped off (Space), or fallen off the side you tipped to
    const end = s.railD > r.hlen || s.railD < 0, fall = Math.abs(s.bal) > 1;
    if (!end && !input.jump && !fall) return;
    if (input.jump) (s.vy += K.pop * 0.8), (input.jump = false);
    if (fall) {
      const side = Math.sign(s.bal), rx = Math.cos(s.heading) * side, rz = -Math.sin(s.heading) * side;
      (s.vx += rx * 2.2), (s.vz += rz * 2.2), (s.vy += 1);
      s.fell = true;
      s.offRail = r;
      s.offT = 0.8;
    }
    s.rail = null;
    s.onSnow = false;
    s.apexY = s.y;
    s.spinV = s.flipV = 0;
    s.armSpin = 0.12; // (the balance you were holding isn't a spin)
    s.railOut = Math.abs(Math.sin(s.stance)) > 0.5 ? RAIL.square : 0;
  }

  function airStep(h, input) {
    s.air += h;
    s.vy -= K.g * h;
    s.x += s.vx * h;
    s.y += s.vy * h;
    s.z += s.vz * h;
    s.apexY = Math.max(s.apexY, s.y);
    // nitro: the rocket pack pushes the way you're going across (the way the skis point, if you're not)
    const hs0 = Math.hypot(s.vx, s.vz), rocket = Boolean(input.rocket) && s.crash === 0;
    if (rocket) {
      const a = K.rocket * h, ux = hs0 > 0.5 ? s.vx / hs0 : Math.sin(s.heading), uz = hs0 > 0.5 ? s.vz / hs0 : Math.cos(s.heading);
      (s.vx += ux * a), (s.vz += uz * a);
    }
    // the air keeps you under the snow's speed limit across (the world's check)
    const hs = Math.hypot(s.vx, s.vz), cap = overCap(hs, h, rocket);
    if (hs > cap) (s.vx *= cap / hs), (s.vz *= cap / hs);
    // spins (left/right), flips (forward: a frontflip, back: a backflip), a grab while held
    const grabbing = Boolean(input.grab);
    if (grabbing && !s.grabbing) s.grabKind = Math.abs(input.steer) > 0.5 ? (input.steer < 0 ? 1 : 2) : input.fwd > 0.5 ? 3 : input.fwd < -0.5 ? 4 : 0;
    s.grabbing = grabbing;
    if (grabbing) s.grab += h;
    const slow = grabbing ? 0.7 : 1;
    // held from the snow, a steer or a lean waits a moment; let go and press again and it's at once
    if (Math.abs(input.steer) < 0.2) s.armSpin = 0;
    if (Math.abs(input.fwd) < 0.2) s.armFlip = 0;
    s.armSpin = Math.max(0, s.armSpin - h);
    s.armFlip = Math.max(0, s.armFlip - h);
    const spinWant = s.armSpin > 0 ? 0 : -input.steer * K.spinRate * slow, flipWant = s.armFlip > 0 ? 0 : -input.fwd * K.flipRate * slow;
    s.spinV += (spinWant - s.spinV) * Math.min(1, h * 10);
    s.flipV += (flipWant - s.flipV) * Math.min(1, h * 10);
    // let go and it eases toward square (a half turn of spin, a whole flip); off a rail you rode across, all the way
    // back round to the way you go
    s.railOut = Math.max(0, s.railOut - h);
    if (Math.abs(input.steer) < 0.15 || s.armSpin > 0) {
      const sq = s.railOut > 0 && Math.abs(wrapPi(s.spin)) > 1 ? (Math.abs(wrapPi(s.spin)) <= Math.PI / 2 + 0.05 ? 0 : Math.sign(s.spin) * Math.PI) : Math.round(s.spin / Math.PI) * Math.PI;
      const off = wrapPi(s.spin - sq);
      if (Math.abs(off) < 1 || s.railOut > 0) s.spinV += (-Math.sign(off) * Math.min(K.settle * (s.railOut > 0 ? 1.8 : 1), Math.abs(off) * 8) - s.spinV) * Math.min(1, h * 12);
    }
    if (Math.abs(input.fwd) < 0.15 || s.armFlip > 0) {
      const off = s.flip - Math.round(s.flip / TAU) * TAU;
      if (Math.abs(off) < 1.2) s.flipV += (-Math.sign(off) * Math.min(K.settle, Math.abs(off) * 6) - s.flipV) * Math.min(1, h * 12);
    }
    s.spin += s.spinV * h;
    s.flip += s.flipV * h;
    s.spinTotal += Math.abs(toDeg(s.spinV * h));
    s.flipTotal += Math.abs(toDeg(s.flipV * h));
    if (Math.abs(s.flipV) > 1) s.flipDir = s.flipV > 0 ? -1 : 1;
    // a rail on the way down; the snow
    if (s.vy < 0) {
      const rl = railAt(s.x, s.z, s.y);
      if (rl && rl.rail !== s.offRail && Math.abs(wrapPi(s.flip)) < 0.6) return startRail(rl);
    }
    const g = heightAt(s.x, s.z);
    if (s.y - g > s.clear) s.clear = s.y - g;
    if (s.y <= g) {
      s.y = g;
      normalAt(s.x, s.z, N, 0.15);
      land(N);
    }
  }

  function step(dt, input) {
    events.length = 0;
    let left = Math.min(0.1, dt);
    while (left > 1e-6) {
      const h = Math.min(K.sub, left);
      left -= h;
      if (s.crash > 0) {
        s.crash = Math.max(0, s.crash - h);
        s.crashSpin += h * 9 * (s.crash / K.crashT);
        if (s.crash === 0) {
          // back up, facing down the fall line
          normalAt(s.x, s.z, N, 0.15);
          if (Math.hypot(N[0], N[2]) > 0.05) s.heading = Math.atan2(N[0], N[2]);
          events.push({ type: "up" });
        }
      }
      if ((s.offT = Math.max(0, s.offT - h)) === 0) s.offRail = null;
      if (s.rail) railStep(h, input);
      else if (s.onSnow) onSnowStep(h, input);
      else airStep(h, input);
    }
    s.speed = Math.hypot(s.vx, s.vy, s.vz);
    return events;
  }

  return {
    s,
    place,
    step,
    crash,
    /** Skis or a snowboard ("ski" | "board"): its own grip, carve, turn, pop and spin (BOARD). */
    setKind(k, stance = 1) {
      K = k === "board" ? BOARD : SKI;
      st = stance === -1 ? -1 : 1;
    },
    get kind() {
      return K === BOARD ? "board" : "ski";
    },
    /** Where the body faces now: the skis' heading plus the spin in the air. */
    get yaw() {
      return wrapPi(s.heading + s.spin);
    },
  };
}
