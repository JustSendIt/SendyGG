// A surfboard on the surf (UNIVERSE.md §4 "Surfing"): pure physics (no three.js, no DOM; the tests surf with it).
//
//   paddle  lying on the board: the stick paddles (2.6 m/s, 3.6 with Shift) and steers; pointed out to sea you push
//           through the swell and the whitewater (S ducks under it); lying still, it washes you in. Pointed in on a
//           wave's face and paddling, the wave helps you along and takes you: Space pops you up (ready: a wave that's
//           got you). Space a little early is kept until it has you (no wipeout for being early).
//   ride    stood up: the face's slope pulls you down it (g × its gradient), the water drags you toward its own speed
//           (the face's orbital push in, the whitewater's shove), the rails grip (sideways speed dies away, turned into
//           speed along the board), A/D lean it onto its rail (feel.js, as in Send Surfing: it rolls in, bites, and tightens the
//           longer you hold it; a loaded turn at the bottom of the face gives speed back as you come off the rail; hands off,
//           it settles into the line that keeps you on the wave), W pumps, S stalls. Off the lip fast
//           enough you're in the air; Space at the lip ollies.
//   air     falling free; A/D spins you. Land near lined up with where you're going, or you wipe out.
//   wipe    a real one: the wave holds you under (longer the bigger it is), tumbling; the board's thrown and cartwheels on
//           its leash; you come up for air, pull it back by the leash and climb on: always back on it, paddling.
// Wipeouts: a bad landing, pearling (nose in at the bottom of a face that's too steep for your speed), the lip landing on
// you, the barrel closing on you, the whitewater hitting you side-on or facing out.
// Tricks: an Air (and a 360 or 720 spun in it), a Floater (along the top of the breaking lip, then back on the face), a
// Barrel (inside the curl of a pitching section; out the end of it for the bonus), a Bottom turn, a Snap (off the top) and
// a Cutback (back toward the curl). Each ride's tricks add up, ×1 more for each trick in a row; a wipeout loses the lot.
//
//   const b = createBoard({ sea });   sea.at(x, z, t, out) → { y (the water's height), phase, x, H, p, c, nx, nz }
//   b.step(dt, t, input)  → events [{ type: "pop" | "trick" | "wipe" | "air" | "land" | "ready" | "bank" | "washed" | "through" | "spit" | "touch" | "early" ...}]
//   input: { steer, push, sprint, jump, duck, boost (nitro burning), touch (a hand reaching for the wall) }
import { clamp, wrapAngle as wrapA } from "../../helpers.js";
import { FEEL, railLean, railTurn } from "../../surfing/feel.js"; // (the rail, the pump, the drive out of a turn: Send Surfing's own numbers)

export const BOARD = {
  paddle: 2.6,
  sprint: 3.6,
  paddleAcc: 3.0, // m/s² (×1.4 with Shift): up to speed in about a second
  proneDrag: 0.5, // 1/s lying down: a board glides
  outK: 0.4, // pointed out to sea, the swell's slope and push on you (the nose goes through it)
  turnPaddle: 2.6, // rad/s lying down: about face in a bit over a second
  catch: 1.3, // m/s in toward the shore on a wave's face: it's got you
  take: 1.6, // m/s² the face helps you along while you paddle in on it
  popEarly: 3.0, // s an early Space is kept for
  popSpeed: 3.6, // m/s along the board at least, once you're up (the wave's push)
  pop: 0.25, // s to stand up
  grace: 1.0, // s after standing up before you can pearl
  g: 9.81,
  grip: 6, // 1/s: sideways speed gone (into speed along the board)
  carve: 0.55, // ... and how much of it comes back along the board
  drag: 0.32, // planing drag (1/s) ...
  drag2: 0.028, // ... and its quadratic part (1/m)
  airMin: 2.1, // m/s up off the lip: airborne
  ollie: 2.6, // m/s up from Space at the lip
  spin: 10, // rad/s spinning in the air (a 360 in a good air)
  airMax: 5.2, // m/s up at most off a lip (about 1.4 m of air)
  landTol: 0.8, // rad off your line on landing: clean
  duckT: 1.6, // s you can stay under
  wash: 4.5, // m/s² the whitewater shoves you in ...
  through: 2.0, // ... paddling at it pointed out, you push through it, slowed (×0.4 with Shift)
  boost: 7.5, // m/s² nitro's push along the board (a Send rocket on its tail)
  touchDrag: 0.2, // 1/s: a hand trailing on the wall slows you a little (it keeps you deep in the barrel)
  spit: 3.4, // m/s: the barrel spits you out
  holdMax: 2.4, // s at most a wave holds you under
  climbT: 0.9, // s to pull the board back by its leash and climb on
  leash: 2.6, // m
};
export const TRICK_POINTS = { Air: 150, "360": 600, "720": 1500, Floater: 300, Barrel: 500, "Spat out": 400, "Wall drag": 250, Carve: 90, "Bottom turn": 120, Snap: 200, Cutback: 250, "Late drop": 200 };

export function createBoard({ sea }) {
  const b = {
    x: 0, z: 0, y: 0,
    vx: 0, vz: 0, vy: 0,
    yaw: 0,
    phase: "paddle", // paddle | pop | ride | air | wipe
    t: 0, // s in this phase
    duck: 0, // s under, duck-diving
    ready: false, // a wave has you (Space pops up)
    popWant: 0, // s left of an early Space
    spin: 0, // rad spun in this air
    airT: 0, airY0: 0, airTop: 0,
    barrel: 0, // s inside the barrel
    float: 0, // s on the lip
    carveAcc: 0, carveSign: 0, carveAt: "", carveV: 0, // the turn being carved
    lean: 0, held: 0, load: 0, // the rail: how far over (−1 … 1, + to your right), how long it's been held there, the drive stored in it
    ride: 0, // this ride's points
    combo: 0, // tricks in a row
    lastTrick: "",
    rideT: 0,
    best: 0, // best ride's points this session
    flat: 0, // s going nowhere on flat water
    touching: false, // a hand on the wall
    touchT: 0, // s of it in this barrel
    dragged: false, // this barrel's wall drag counted
    loose: null, // the board while you're off it in a wipeout: { x, y, z, yaw, pitch, roll }
    holdT: 0, holdD: 0, wipeT: 0, surfaced: false,
    why: "",
  };
  const W = {}, Wa = {}, Wb = {}, ev = [];
  const emit = (type, data) => ev.push({ type, ...data });
  const go = (phase) => ((b.phase = phase), (b.t = 0));
  function trick(name, pts) {
    b.combo++;
    const got = Math.round(pts * b.combo);
    b.ride += got;
    b.lastTrick = name;
    emit("trick", { name, points: got, combo: b.combo, ride: b.ride });
  }
  function wipe(why) {
    if (b.phase === "wipe") return;
    const lost = b.ride;
    b.ride = 0;
    b.combo = 0;
    b.barrel = b.float = 0;
    b.why = why;
    b.vy = Math.min(b.vy, 0);
    // held under for longer by a bigger wave; the board thrown up and on ahead of you, tumbling, on its leash
    const Hw = Math.max(0.5, W.H || 0);
    b.holdT = Math.min(BOARD.holdMax, 0.8 + Hw * 0.32);
    b.holdD = Math.min(2.6, 0.6 + Hw * 0.42);
    b.wipeT = b.holdT + BOARD.climbT + 0.5;
    const sp = Math.hypot(b.vx, b.vz);
    b.loose = { x: b.x, y: b.y + 0.2, z: b.z, vx: b.vx * 0.7, vy: 3.2 + Math.min(3, sp * 0.25), vz: b.vz * 0.7, yaw: b.yaw, pitch: 0, roll: 0, spin: 7 + sp * 0.6, flip: 5 + sp * 0.4, wet: false };
    b.surfaced = false;
    go("wipe");
    emit("wipe", { why, lost, hold: b.holdT });
  }
  function bank(why) {
    if (b.ride > 0) {
      b.best = Math.max(b.best, b.ride);
      emit("bank", { points: b.ride, why, best: b.best });
    }
    b.ride = 0;
    b.combo = 0;
  }
  /** The surface's slope (dy/dx, dy/dz) at (x, z) by differences. */
  function slope(x, z, t) {
    const e = 0.35;
    sea.at(x + e, z, t, Wa);
    const ax = Wa.y;
    sea.at(x - e, z, t, Wa);
    const gx = (ax - Wa.y) / (2 * e);
    sea.at(x, z + e, t, Wb);
    const az = Wb.y;
    sea.at(x, z - e, t, Wb);
    return [gx, (az - Wb.y) / (2 * e)];
  }

  /**
   * input: { steer (−1 left … 1 right), push (−1 … 1: W forward, S back), sprint, jump (pressed this frame), duck (held) }
   * (steer: + turns to your right, i.e. the heading's yaw goes down)
   */
  function step(dt, t, input = {}) {
    ev.length = 0;
    b.t += dt;
    const steer = clamp(input.steer ?? 0, -1, 1), push = clamp(input.push ?? 0, -1, 1);
    sea.at(b.x, b.z, t, W);
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw); // the board's nose
    const inx = -W.nx, inz = -W.nz; // toward the shore
    const speed = Math.hypot(b.vx, b.vz);
    const H = Math.max(W.H, 0.01);

    if (b.phase === "wipe") {
      // you: tumbling under, carried in by the whitewater, then up for air
      const k = Math.exp(-dt * 1.5);
      b.vx = b.vx * k + inx * W.c * (W.phase === 3 ? 0.5 : 0.05) * dt;
      b.vz = b.vz * k + inz * W.c * (W.phase === 3 ? 0.5 : 0.05) * dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      const under = b.t < b.holdT ? Math.sin(Math.min(1, b.t / 0.35) * Math.PI * 0.5) : Math.max(0, 1 - (b.t - b.holdT) / 0.35);
      b.y = W.y - 0.2 - b.holdD * under;
      if (b.t < b.holdT) b.yaw += dt * 4.5;
      if (!b.surfaced && b.t >= b.holdT + 0.3) (b.surfaced = true), emit("surface");
      // the board: up in the air, cartwheeling, down onto the water, then dragged back to you by the leash
      const L = b.loose;
      if (L) {
        const ws = sea.at(L.x, L.z, t, Wa).y;
        if (!L.wet || L.y > ws + 0.05) {
          L.vy -= BOARD.g * dt;
          L.x += L.vx * dt;
          L.y += L.vy * dt;
          L.z += L.vz * dt;
          L.yaw += L.spin * dt;
          L.pitch += L.flip * dt;
          if (L.y <= ws && L.vy < 0) (L.wet = true), (L.y = ws), (L.vy = 0), emit("boardDown", { x: L.x, z: L.z });
        } else {
          L.y = ws + 0.02;
          L.pitch *= Math.exp(-dt * 6);
          L.roll *= Math.exp(-dt * 6);
          L.vx *= Math.exp(-dt * 2);
          L.vz *= Math.exp(-dt * 2);
          L.x += L.vx * dt;
          L.z += L.vz * dt;
        }
        // the leash: never further than its length; after you're up, you pull it back in and climb on
        const dx = L.x - b.x, dz = L.z - b.z, d = Math.hypot(dx, dz) || 1e-3;
        const reel = b.t > b.holdT + 0.3 ? Math.min(1, (b.t - b.holdT - 0.3) / BOARD.climbT) : 0;
        const len = BOARD.leash * (1 - reel);
        if (d > len) (L.x = b.x + (dx / d) * len), (L.z = b.z + (dz / d) * len);
        if (reel > 0) (L.yaw += wrapA(b.yaw - L.yaw) * Math.min(1, dt * 6)), (L.pitch *= 0.85);
      }
      if (b.t >= b.wipeT) {
        // back on: lying on it, pointed the way it lay
        if (L) (b.x = L.x), (b.z = L.z), (b.yaw = L.yaw);
        b.loose = null;
        b.vx = b.vz = 0;
        go("paddle");
        emit("back");
      }
      return ev;
    }

    if (b.phase === "air") {
      b.vy -= BOARD.g * dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y += b.vy * dt;
      b.airT += dt;
      b.airTop = Math.max(b.airTop, b.y - b.airY0);
      const dyaw = -steer * BOARD.spin * dt;
      b.yaw += dyaw;
      b.spin += Math.abs(dyaw);
      sea.at(b.x, b.z, t, W);
      if (b.y <= W.y && b.vy < 0) {
        // down: clean only lined up with your travel (a full spin's last bit counts)
        const travel = Math.atan2(b.vx, b.vz), off = Math.abs(wrapA(b.yaw - travel));
        b.y = W.y;
        b.vy = 0;
        if (off > BOARD.landTol) return wipe("landed sideways"), ev;
        go("ride");
        emit("land", { air: b.airT, height: b.airTop, spin: b.spin });
        if (b.airT > 0.35) trick("Air", TRICK_POINTS.Air + 300 * Math.min(1.2, b.airT) + 120 * Math.min(1.5, b.airTop));
        if (b.spin > 4 * Math.PI * 0.9) trick("720", TRICK_POINTS["720"]);
        else if (b.spin > 2 * Math.PI * 0.85) trick("360", TRICK_POINTS["360"]);
      }
      return ev;
    }

    // --- on the water: lying down (paddle, pop) or stood up (ride) -------------------------------------------------
    const [gx, gz] = slope(b.x, b.z, t);
    const prone = b.phase === "paddle" || b.phase === "pop";
    // gravity down the slope (a body on a slope: g·sinθ·cosθ, near g × the gradient on a wave's face)
    // (lying down pointed out to sea, the nose goes through the swell: it barely pushes you back)
    const facing = fx * inx + fz * inz, outK = prone && facing < -0.3 ? BOARD.outK : 1;
    const gl2 = gx * gx + gz * gz, gk = (BOARD.g / (1 + gl2)) * (prone ? 0.9 * outK : 1);
    let ax = -gx * gk, az = -gz * gk;
    // the water's own speed: the face's orbital push in, the whitewater's shove
    const vw = (W.phase === 3 ? W.c * 0.7 : W.phase >= 1 ? W.c * clamp(W.y0 / 2.5, 0, 0.6) : 0) * outK;
    const rx = b.vx - inx * vw, rz = b.vz - inz * vw, rv = Math.hypot(rx, rz);
    const dk = (prone ? BOARD.proneDrag : BOARD.drag) + BOARD.drag2 * rv;
    ax -= rx * dk;
    az -= rz * dk;

    if (prone) {
      // paddling and steering lying down
      b.yaw -= steer * BOARD.turnPaddle * dt;
      const top = input.sprint ? BOARD.sprint : BOARD.paddle;
      const along = b.vx * fx + b.vz * fz;
      const pa = BOARD.paddleAcc * push * (input.sprint ? 1.4 : 1) * (b.duck > 0 ? 0.8 : 1); // (under, you keep kicking)
      if (push > 0.05 && along < top) (ax += fx * pa), (az += fz * pa);
      if (input.boost && along < top + 4) (ax += fx * BOARD.boost * 0.6), (az += fz * BOARD.boost * 0.6); // (nitro out through the lineup)
      // duck-diving: under the whitewater for a moment
      if (input.duck && b.duck < BOARD.duckT) b.duck += dt;
      else b.duck = Math.max(0, b.duck - dt * 2);
      const under = b.duck > 0.15 && b.duck < BOARD.duckT;
      // the whitewater: under it you're fine; paddling at it pointed out you push through (Shift, hardly slowed);
      // otherwise it washes you in (and turns you)
      if (W.phase === 3 && W.x > -1.6 && W.x < 0.6 && !under) {
        const through = push > 0.5 && facing < -0.3;
        if (!b.washed) emit(through ? "through" : "washed");
        b.washed = true;
        const k = through ? BOARD.through * (input.sprint || input.boost ? 0.4 : 1) : BOARD.wash;
        ax += inx * k;
        az += inz * k;
        if (!through) b.yaw += wrapA(Math.atan2(inx, inz) - b.yaw) * Math.min(1, dt * 2);
      } else b.washed = false;
      // a wave that's got you: on its face, pointed in, moving in fast enough
      const inSpeed = b.vx * inx + b.vz * inz;
      // (anywhere on its face that's tipping you in toward the shore: the lower slopes of a big wave count)
      const downIn = -(gx * inx + gz * inz);
      const onFace = (W.phase === 1 || W.phase === 2) && W.x < 0.5 && downIn > 0.02 && facing > 0.35;
      const ready = onFace && inSpeed > BOARD.catch;
      if (ready && !b.ready) emit("ready");
      b.ready = ready;
      // paddling in on its face, the wave helps you along
      if (onFace && push > 0.05 && b.phase === "paddle") (ax += inx * BOARD.take * push), (az += inz * BOARD.take * push);
      // Space early is kept a moment (it stands you up once the wave has you): no wipeout for being early
      if (b.phase === "paddle" && input.jump && !ready) {
        const there = (W.phase === 1 || W.phase === 2) && W.x > -8 && W.x < 10 && facing > 0.35;
        b.popWant = BOARD.popEarly;
        emit("early", { why: there ? "paddle in (W): it'll stand you up when it's got you" : "wait for a wave, then paddle in on it" });
      } else b.popWant = Math.max(0, b.popWant - dt);
      if (b.phase === "paddle" && ready && (input.jump || b.popWant > 0)) {
        b.popWant = 0;
        go("pop");
        emit("pop", { late: W.phase === 2 });
      }
      if (b.phase === "pop" && b.t >= BOARD.pop) {
        // stood up: really late, down a pitching face with no speed, you go over the falls
        const down = -(gx * fx + gz * fz);
        if (W.phase === 2 && down > 1.5 && speed < 2) return wipe("too late: over the falls"), ev;
        // up: the wave's push carries the board
        const par = b.vx * fx + b.vz * fz;
        if (par < BOARD.popSpeed) (b.vx += fx * (BOARD.popSpeed - par)), (b.vz += fz * (BOARD.popSpeed - par));
        go("ride");
        b.rideT = 0;
        b.lean = b.held = b.load = 0;
        b.ride = 0;
        b.combo = 0;
        if (W.phase === 2) trick("Late drop", TRICK_POINTS["Late drop"]);
      }
      b.vx += ax * dt;
      b.vz += az * dt;
      // a board lying down goes where it's pointed
      const par = b.vx * fx + b.vz * fz, lat = b.vx * Math.cos(b.yaw) - b.vz * Math.sin(b.yaw);
      const latK = Math.exp(-dt * 3);
      b.vx = fx * par + Math.cos(b.yaw) * lat * latK;
      b.vz = fz * par - Math.sin(b.yaw) * lat * latK;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      sea.at(b.x, b.z, t, W);
      b.y = W.y - (under ? 0.8 * Math.min(1, b.duck / 0.3) : 0);
      return ev;
    }

    // --- riding ---------------------------------------------------------------------------------------------------
    b.rideT += dt;
    // carving: onto the rail, and round it, faster the faster you go and the longer it's held (feel.js)
    const leanWas = b.lean, hk0 = W.y0 / Math.max(W.H, 0.01);
    b.lean = railLean(b.lean, steer, dt);
    b.held = Math.abs(steer) > 0.75 && steer * b.lean > 0 ? b.held + dt : Math.max(0, b.held - dt * 3);
    let dyaw = -railTurn(b.lean, speed, b.held) * dt;
    // hands off, going along the face: it settles into the line that keeps pace with the wave (never if you point it straight in)
    const along = fx * -inz + fz * inx;
    if (Math.abs(steer) < 0.12 && (W.phase === 1 || W.phase === 2) && Math.abs(along) > 0.35 && facing > -0.3) {
      const a = Math.asin(clamp(W.c / Math.max(speed, W.c + 0.6), 0, 0.92)) * (hk0 > 0.8 ? 1.12 : hk0 < 0.25 ? 0.8 : 1), sg = Math.sign(along);
      const wx = -inz * sg * Math.cos(a) + inx * Math.sin(a), wz = inx * sg * Math.cos(a) + inz * Math.sin(a);
      dyaw += clamp(wrapA(Math.atan2(wx, wz) - b.yaw) * 2.2, -1.6, 1.6) * dt;
    }
    b.yaw += dyaw;
    ax -= b.vx * FEEL.scrub * b.lean * b.lean;
    az -= b.vz * FEEL.scrub * b.lean * b.lean;
    // the drive: stored in a hard turn at the bottom of the face, back as speed as you come off the rail
    if (hk0 < 0.45 && gl2 > 0.0025) b.load = Math.min(1, b.load + Math.abs(b.lean) * dt * 1.7);
    if (b.load > 0.12 && Math.abs(b.lean) < Math.abs(leanWas) && Math.abs(b.lean) < 0.6) {
      const k = FEEL.squeeze * b.load * clamp(1.6 - speed / 9, 0, 1);
      b.vx += Math.sin(b.yaw) * k;
      b.vz += Math.cos(b.yaw) * k;
      emit("drive", { k: b.load });
      b.load = 0;
    }
    b.load = Math.max(0, b.load - dt * 0.25);
    // pumping down the face, stalling with S, nitro's rocket, a hand trailing on the wall
    if (push > 0.05 && gl2 > 0.0025) (ax += fx * FEEL.pump * push * clamp(1.6 - speed / 9, 0, 1)), (az += fz * FEEL.pump * push * clamp(1.6 - speed / 9, 0, 1));
    if (push < -0.05) (ax -= b.vx * FEEL.stall * -push), (az -= b.vz * FEEL.stall * -push);
    if (input.boost) (ax += fx * BOARD.boost), (az += fz * BOARD.boost);
    // (on the face, or in the tube under the lip: the wall's within reach)
    const onFace = (W.phase === 1 || W.phase === 2) && (W.y0 > 0.25 * H || (W.x < 0 && W.x > -1.1 * H));
    const touching = Boolean(input.touch) && onFace;
    if (touching) (ax -= b.vx * BOARD.touchDrag), (az -= b.vz * BOARD.touchDrag), (b.touchT += dt);
    if (touching !== b.touching) (b.touching = touching), emit("touch", { on: touching });
    b.vx += ax * dt;
    b.vz += az * dt;
    // the rails grip: sideways speed dies away, some of it coming back along the board
    {
      const nfx = Math.sin(b.yaw), nfz = Math.cos(b.yaw), rgx = Math.cos(b.yaw), rgz = -Math.sin(b.yaw);
      let par = b.vx * nfx + b.vz * nfz;
      const lat = b.vx * rgx + b.vz * rgz, keep = Math.exp(-dt * BOARD.grip);
      par += Math.sign(par || 1) * Math.abs(lat) * (1 - keep) * BOARD.carve;
      b.vx = nfx * par + rgx * lat * keep;
      b.vz = nfz * par + rgz * lat * keep;
    }
    const y0 = b.y;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    sea.at(b.x, b.z, t, W);
    const vyS = (W.y - y0) / Math.max(dt, 1e-4); // how fast the water under you rises
    b.y = W.y;
    const v = Math.hypot(b.vx, b.vz), hk = W.y0 / Math.max(W.H, 0.01);

    // off the lip: rising fast at the top of the wave, it lets go of you (or you ollie)
    const atLip = (W.phase === 1 || W.phase === 2) && hk > 0.72 && W.x > -1.2 && W.x < 2.2;
    if (atLip && (vyS > BOARD.airMin || (input.jump && vyS > 0.2))) {
      b.vy = Math.min(BOARD.airMax, Math.max(vyS, 0) + (input.jump ? BOARD.ollie : 0)); // (a lip throws you a metre or two, never more)
      b.airT = 0;
      b.airY0 = b.y;
      b.airTop = 0;
      b.spin = 0;
      go("air");
      emit("air");
      return ev;
    }
    // the curl: inside a pitching section under the lip, the barrel
    const inBarrel = W.phase === 2 && W.p < 0.85 && W.x < -0.12 * H && W.x > -0.95 * H && H > 1.1;
    if (inBarrel) {
      if (b.barrel === 0) (emit("barrel"), (b.dragged = false), (b.touchT = 0));
      b.barrel += dt;
      // a hand trailing on the wall in there: counted once a barrel
      if (!b.dragged && b.touchT > 0.4) (b.dragged = true), trick("Wall drag", TRICK_POINTS["Wall drag"]);
    } else if (b.barrel > 0) {
      // out of it: onto the open face, spat out with the spray; or it closed on you
      if (W.phase === 3) return wipe("the barrel closed on you"), ev;
      if (b.barrel > 0.5) {
        trick("Barrel", TRICK_POINTS.Barrel * Math.min(6, b.barrel));
        if (W.phase === 1) {
          const nfx0 = Math.sin(b.yaw), nfz0 = Math.cos(b.yaw);
          b.vx += nfx0 * BOARD.spit;
          b.vz += nfz0 * BOARD.spit;
          emit("spit", { x: b.x, z: b.z });
          trick("Spat out", TRICK_POINTS["Spat out"]);
        }
      }
      b.barrel = 0;
    }
    // the lip landing on you
    if (W.phase === 2 && W.p > 0.55 && W.x < -0.95 * H && W.x > -1.35 * H) return wipe("the lip landed on you"), ev;
    // the whitewater: ridden in, fine; side-on or facing out, it takes you
    const nfx = Math.sin(b.yaw), nfz = Math.cos(b.yaw), facingIn = nfx * inx + nfz * inz;
    if (W.phase === 3 && W.x > -1.2 && W.x < 0.5 && facingIn < 0.15 && W.y0 > 0.45) return wipe("the whitewater took you"), ev;
    // along the top of the breaking lip: a floater (counted once you're back on the face)
    const onTop = (W.phase === 3 || (W.phase === 2 && W.p > 0.55)) && W.x > -0.6 && W.x < 1.8 && hk > 0.6;
    if (onTop) b.float += dt;
    else if (b.float > 0) {
      if (b.float > 0.5 && W.phase === 1) trick("Floater", TRICK_POINTS.Floater);
      b.float = 0;
    }
    // pearling: nose-first down a face too steep for your speed
    const down = -(gx * nfx + gz * nfz);
    if (down > 1.6 && v < 2.5 && W.phase >= 1 && b.rideT > BOARD.grace) return wipe("pearled"), ev;
    // the turns: a carve's angle, counted when you straighten up or change edge
    const sg = Math.abs(b.lean) > 0.3 ? Math.sign(b.lean) : 0; // (by the rail: a turn lasts till you're off it)
    if (sg !== 0 && (sg === b.carveSign || b.carveSign === 0)) {
      if (b.carveSign === 0) b.carveV = v;
      if (b.carveSign === 0) b.carveAt = hk < 0.35 && W.x < 0 ? "bottom" : hk > 0.7 ? "top" : "face";
      b.carveSign = sg;
      b.carveAcc += Math.abs(dyaw);
    } else {
      if (b.carveAcc > 0 && Math.max(v, b.carveV) > 3.5) {
        // back toward the breaking part of the wave (the curl's side) after going away from it: a cutback
        if (b.carveAcc > 2.3) trick("Cutback", TRICK_POINTS.Cutback);
        else if (b.carveAcc > 1.1 && b.carveAt === "bottom") trick("Bottom turn", TRICK_POINTS["Bottom turn"]);
        else if (b.carveAcc > 1.1 && b.carveAt === "top") trick("Snap", TRICK_POINTS.Snap);
        else if (b.carveAcc > 1.0) trick("Carve", TRICK_POINTS.Carve);
      }
      b.carveAcc = 0;
      b.carveSign = sg;
      b.carveV = v;
      if (sg !== 0) b.carveAt = hk < 0.35 && W.x < 0 ? "bottom" : hk > 0.7 ? "top" : "face";
    }
    // off the wave and going nowhere: sit back down (and bank the ride)
    if (v < 1.3 && gl2 < 0.004 && W.phase !== 3) b.flat += dt;
    else b.flat = 0;
    if (b.flat > 1.2) {
      bank("kick out");
      go("paddle");
      emit("sit");
    }
    return ev;
  }

  return {
    state: b,
    step,
    /** On the board at (x, z), lying down, pointed yaw. */
    place(x, z, yaw, t = 0) {
      sea.at(x, z, t, W);
      Object.assign(b, { x, z, y: W.y, vx: 0, vz: 0, vy: 0, yaw, duck: 0, ready: false, popWant: 0, ride: 0, combo: 0, barrel: 0, float: 0, carveAcc: 0, carveSign: 0, flat: 0, lean: 0, held: 0, load: 0 });
      go("paddle");
    },
    /** Off the board (onto the sand, or it's put down): the ride's points are banked. */
    end(why = "off") {
      if (b.phase === "ride" || b.phase === "air") bank(why);
      go("paddle");
    },
    get speed() {
      return Math.hypot(b.vx, b.vz);
    },
  };
}
