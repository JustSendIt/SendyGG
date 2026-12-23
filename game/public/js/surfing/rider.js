// A surfer on a wave of Send Surfing: pure physics (no three.js, no DOM). The page rides with it, the server's NPC surfers
// ride with it (game/meta/surfing.mjs), and the tests do.
//
// You're on the wave's own surface (wave.js): X along the shore, v across the section. The board points `psi` across the
// face (0 straight down the line, + up it, − down it) and goes `V` m/s through the water that way; the water itself runs
// up the face at about the wave's own speed (that's what a wave is), so to hold your height you point a little down it,
// and that slope is what keeps you moving. Drop and you gain speed; climb and you spend it; far out on the shoulder the
// wall leans back and you slow; the breaking point comes after you along the shore, and its tube with it.
//   Turning is the rail's (feel.js): it leans in, bites, and tightens the longer you hold it. A loaded bottom turn gives
// speed back as you come off the rail. At the lip you're turned back down it (a snap), or with the jump held you leave it.
//   Phases: "paddle" (the wave's lifting you: jump to pop up; it happens by itself if you're late), "ride", "air", "wipe",
// "wait" (between waves: the next one is picked up a moment later). Nobody paddles back out: you're put on the next wave.
//
//   const r = createRider({ train, dir, g, slot, startAt });   r.step(dt, t, input) → events; r.state; r.pose(t, out)
//   input: { steer (−1 left … 1 right), push (−1 stall … 1 pump), jump (held), grab (held), skip (let this wave go) }
import { FEEL, railLean, railTurn } from "./feel.js";
import { MOVES, TUBE_MAX, scoreWave } from "./tricks.js";
import { TRAIN, V, breakAt, faceV, heightAt, peelAt, section, stageAt, surfaceAt, tubeEnd } from "./wave.js";
import { pin as clamp, wrapAngle as wrap } from "../helpers.js";

export const RIDE = {
  paddleT: 1.9, // s till the wave stands you up by itself
  popAt: 1.05, // the moment to pop up ...
  popIn: 0.6, // ... and how far off it still counts for something
  wipeT: 2, // s under
  waitT: 0.9, // s to the next wave
  lead: 9.5, // m ahead of the breaking point you're put in at
  lane: 2.1, // ... and each place in the line-up further
  popV: 7.4, // m/s as you stand up
  body: 1.3, // m: two surfers' boards and shoulders keep this far apart
};
const A = {}, B = {}, C = {};

export function createRider({ train, dir = 1, g = 9.81, slot = 0, feel = FEEL, random = Math.random } = {}) {
  const F = feel;
  const r = {
    phase: "wait", T: 0, // the phase, and the time in it
    j: -1, // the wave you're on
    X: 0, v: 9, V: 0, psi: 0, lean: 0, held: 0, load: 0,
    // the air: metres from the wave's crest line, and the speeds
    z: 0, y: 0, vx: 0, vy: 0, vz: 0, spin: 0, flip: 0, top: 0, grabT: 0, psi0: 0,
    q: 0, h: 0, st: 0, H: 0, tube: 0, tubeT: 0, float: 0, crouch: 0,
    list: [], score: 0, wave: null, rideT: 0, why: "", popQ: 0, slow: 0, waves: 0, dragged: false,
    turn: { acc: 0, sign: 0, psi0: 0, hi: 0, v0: 0, q: 0, t: 0 }, lastTurn: null, up: 0, jumped: false, landT: -9, foamed: false, lift: 0,
  };
  const ev = [];
  const emit = (type, o) => ev.push({ type, ...o });
  const go = (p) => ((r.phase = p), (r.T = 0));
  function move(id, q, o = {}) {
    q = clamp(q, 0, 1);
    r.list.push({ id, q: Math.round(q * 100) / 100, t: Math.round(r.rideT * 100) / 100 });
    const s = scoreWave(r.list), was = r.score;
    r.score = s.score;
    emit("move", { id, name: o.name ?? MOVES[id].name, q, score: s.score, plus: Math.round((s.score - was) * 100) / 100, ...o });
  }
  function end(why) {
    if (r.wave) {
      const s = scoreWave(r.list);
      emit("bank", { j: r.j, list: r.list.map((m) => [m.id, m.q, m.t]), secs: r.rideT, why, ...s });
    }
    r.wave = null;
    r.list = [];
    r.score = 0;
  }
  function wipe(why) {
    // (what you'd done before it still counts: you just don't get the rest of the wave; the last move half done does not)
    emit("wipe", { why });
    r.why = why;
    r.tube = r.float = 0;
    end("wipeout");
    r.V *= 0.4;
    go("wipe");
  }
  /** Onto the next wave: the newest that has stood up. */
  function catchWave(t) {
    let j = Math.floor(t / TRAIN.gap);
    if (j < 0) j = 0;
    if (j === r.j && t - train.wave(j).at < 6) j = r.j; // (straight back onto the one you fell off, if it has only just stood up)
    const w = train.wave(j);
    r.j = j;
    r.wave = w;
    r.waves++;
    Object.assign(r, { V: w.c * 0.6, psi: -1.2, lean: 0, held: 0, load: 0, list: [], score: 0, rideT: 0, tube: 0, tubeT: 0, float: 0, spin: 0, flip: 0, slow: 0, popQ: 0, dragged: false, lastTurn: null, landT: -9, foamed: false, lane: RIDE.lead * w.len + slot * RIDE.lane, crouch: 1 });
    r.turn.acc = r.turn.sign = 0;
    go("paddle");
    emit("wave", { j, H: w.H, bomb: w.bomb });
  }
  /** The slope where you are: how steep the way up the face is, metres to one of v. */
  function ground(w, a, X, v) {
    surfaceAt(w, a, X, v, A);
    const e = 0.06, lo = Math.min(V.end, v + e), hi = Math.max(0, v - e);
    surfaceAt(w, a, X, lo, B);
    surfaceAt(w, a, X, hi, C);
    const dz = C.z - B.z, dy = C.y - B.y, L = Math.hypot(dz, dy) || 1e-4;
    return { z: A.z, y: A.y, q: A.q, H: A.H, st: A.st, shade: A.shade, tz: dz / L, ty: dy / L, per: L / (lo - hi) };
  }
  const flowAt = (w, h) => w.c * (1 - 0.34 * clamp(h, 0, 1));

  // --- the turns: what they were, once they're over -------------------------------------------------------------------------
  function turnDone() {
    const T = r.turn, d = Math.abs(T.acc), up = T.sign > 0;
    if (d > 0.75 && r.phase === "ride") {
      const q01 = clamp((d - 0.75) / 1.9, 0, 1) * 0.55 + clamp((T.v0 - 6) / 7, 0, 1) * 0.45;
      const back = Math.cos(r.psi) < -0.15 || Math.cos(T.back) < -0.45;
      if (d > 5.2) move("carve360", clamp(T.v0 / 12, 0, 1));
      else if (!up && T.hi > 0.74 && T.psi0 > 0.1 && d > 1.15) move(T.hi > 0.92 && T.q > -9 * r.wave.len && d > 1.5 ? "smack" : "snap", q01);
      else if (!up && back && d > 1.7) move("cutback", q01);
      else if (up && r.lastTurn === "cutback" && d > 1.5 && T.hi > 0.3) {
        // round off a cutback into the foam and back: a roundhouse (the cutback becomes it)
        const k = r.list.findLastIndex((m) => m.id === "cutback");
        if (k >= 0) r.list.splice(k, 1);
        move("round", q01);
      } else if (up && T.lo < 0.34 && d > 0.95) move("bottom", q01);
      else if (d > 1.15) move("carve", q01);
      r.lastTurn = !up && back && d > 1.7 ? "cutback" : up ? "up" : "down";
    }
    T.acc = T.sign = 0;
  }

  function ride(dt, t, inp) {
    const w = r.wave, a = t - w.at, up = -dir;
    r.rideT += dt;
    let G = ground(w, a, r.X, r.v);
    const H = Math.max(0.2, G.H), h = clamp(G.y / H, -0.1, 1.05), L = w.len;
    r.q = G.q;
    r.st = G.st;
    r.H = H;
    r.h = h;
    const steer = clamp(inp.steer ?? 0, -1, 1) * up, push = clamp(inp.push ?? 0, -1, 1);
    // the rail
    const was = r.lean;
    r.lean = railLean(r.lean, steer, dt, F);
    r.held = Math.abs(steer) > 0.75 && steer * r.lean > 0 ? r.held + dt : Math.max(0, r.held - dt * 3);
    let dpsi = railTurn(r.lean, r.V, r.held, F) * dt;
    const U = flowAt(w, h);
    // hands off: it settles into the line that holds your height
    const trim = -Math.asin(clamp(U / Math.max(U + 0.5, r.V), 0, 0.96));
    if (Math.abs(steer) < 0.12) {
      const off = wrap(trim * (h < 0.3 ? 0.7 : h > 0.8 ? 1.15 : 1) - r.psi);
      dpsi += clamp(off * 2.6, -2.4, 2.4) * dt * (Math.cos(r.psi) > 0.1 ? 1 : 0.55);
    }
    // --- the lip
    const vsUp = r.V * Math.sin(r.psi) + U;
    const atLip = r.v < V.lip + 0.55 && G.st < 3;
    if (atLip && vsUp > 0.4) {
      if (inp.jump && vsUp > F.airMin * 0.55) return launch(w, a, G, vsUp, true);
      if (steer > 0.35 && G.st > 2.25) r.float = Math.max(r.float, 1e-3); // (over the falling lip: a floater)
      else if (vsUp > F.airMin * 4) return launch(w, a, G, vsUp, false);
      else dpsi -= (6.5 + r.V * 0.35) * dt * clamp((V.lip + 0.55 - r.v) / 0.5, 0.25, 1); // (the lip turns you back down)
    }
    const psiWas = r.psi;
    r.psi = wrap(r.psi + dpsi);
    // --- speed: the slope, the drag, the pump, the stall
    const sin = Math.sin(r.psi), cos = Math.cos(r.psi);
    let acc = -g * G.ty * sin;
    acc -= r.V * (F.drag + F.drag2 * r.V * (g < 7 ? 0.7 : 1) * (H > 4 ? 0.72 : 1));
    acc -= F.scrub * r.lean * r.lean * r.V;
    if (push > 0.05) acc += F.pump * push * clamp(1.6 - r.V / (12 + 1.1 * H), 0, 1) * (0.7 + 0.6 * Math.abs(Math.sin(r.rideT * 6)));
    const stall = push < -0.05 ? -push : 0;
    acc -= F.stall * stall * Math.max(0, r.V - 3.2);
    // (a hand from the wave: the wall just ahead of the breaking point pushes hardest, so you keep up with it)
    if (!stall && G.q > -6 * L && cos > 0.2 && r.v > V.roof) acc += 1.5 * clamp((peelAt(w, a) + 2.4 - r.V * cos) / 3, 0, 1);
    // (in the tube the spray and the foam ball drag at you, the more the further off the good line, halfway up the wall:
    // left alone you slip deeper; pump, or hold the line, and you come out)
    if (r.tube) acc -= F.tubeDrag * (0.7 + 1.6 * Math.abs(h - 0.42)) * (push > 0.2 ? 0.1 : 0.55 + 0.2 * r.tube) * (r.V / 10);
    r.V = clamp(r.V + acc * dt, 0.5, 26);
    // a loaded turn at the bottom: it comes back as speed when you come off the rail
    if (h < 0.42) r.load = Math.min(1, r.load + Math.abs(r.lean) * dt * 1.7);
    if (r.load > 0.12 && Math.abs(r.lean) < Math.abs(was) && Math.abs(r.lean) < 0.6) (r.V += F.squeeze * r.load * clamp(1.7 - r.V / 14, 0, 1)), emit("drive", { k: r.load }), (r.load = 0);
    r.load = Math.max(0, r.load - dt * 0.25);
    r.crouch += ((r.tube ? 1 : clamp(Math.abs(r.lean) * 0.75 + (h < 0.4 ? 0.2 : 0) + (inp.jump ? 0.5 : 0) + stall * 0.4 + (push > 0 ? 0.35 * (0.5 + 0.5 * Math.sin(r.rideT * 12)) : 0), 0, 1)) - r.crouch) * Math.min(1, dt * 9);
    // --- on over the water
    r.X += r.V * cos * dt;
    const rise = r.V * Math.sin(r.psi) + U * (1 - 0.35 * Math.abs(r.lean));
    r.up = rise;
    let v1 = r.v - (rise * dt) / Math.max(0.05, G.per);
    const onTop = r.float > 0;
    if (onTop) {
      // over the top of the falling lip, along it, and off its edge onto the flat in front
      r.float += dt;
      const slide = (0.5 + 1.3 * smoothstep(2.6, 4, G.st)) * dt;
      v1 = clamp(r.v + slide * (r.float > 0.35 ? 1 : -0.3), V.crest + 0.1, V.end);
      r.psi += wrap(0 - r.psi) * Math.min(1, dt * 4);
      if (G.st < 2.05 && r.float > 0.25) (v1 = V.lip + 0.7), (r.psi = -0.7), floated(); // (the green wall again)
      else if (v1 > V.tip - 0.05 || G.st > 5.4) {
        const s = surfaceAt(w, a, r.X, Math.min(v1, V.tip), A);
        r.z = s.z + 0.15;
        r.y = s.y;
        floated();
        return fall(w, a);
      }
    } else {
      // the way up stops at the lip, or under it (you can't ride up its underside)
      const top = G.st > 2.35 ? V.high - 0.35 + 0.5 * smoothstep(2.35, 3.2, G.st) : V.crest + 0.55;
      if (v1 < top) (v1 = top), r.psi > trim && (r.psi += (trim - r.psi) * Math.min(1, dt * 9));
      if (v1 > V.front + 0.7) (v1 = V.front + 0.7), (r.psi += wrap(0.1 - r.psi) * Math.min(1, dt * 1.5));
    }
    r.v = v1;
    G = ground(w, a, r.X, r.v);
    r.z = G.z;
    r.y = G.y;
    r.q = G.q;
    r.st = G.st;
    // --- the turn going on
    dpsi = wrap(r.psi - psiWas); // (what it really turned, the lip and the roof's say in it too)
    const T = r.turn, sg = Math.abs(dpsi / dt) > 0.7 ? Math.sign(dpsi) : 0;
    if (sg && (sg === T.sign || !T.sign)) {
      if (!T.sign) Object.assign(T, { sign: sg, acc: 0, psi0: r.psi, hi: h, lo: h, v0: r.V, q: G.q, back: r.psi, t: 0 });
      T.acc += dpsi;
      T.hi = Math.max(T.hi, h);
      T.lo = Math.min(T.lo, h);
      if (Math.cos(r.psi) < Math.cos(T.back)) T.back = r.psi;
      T.t += dt;
    } else if (T.sign) turnDone();
    // --- the tube
    const lipZ = section(G.st, V.tip, B).z * G.H + (G.z - section(G.st, r.v, C).z * G.H);
    const inside = G.st > 2.85 && G.st < 4.75 && r.v > V.roof && r.v < 11.35 && r.z < lipZ + 0.1 && !onTop;
    if (inside) {
      if (!r.tube) emit("tube", {});
      r.tube += dt;
      r.tubeT += dt;
      r.slow = 0;
      if (inp.grab && r.tube > 0.5 && !r.dragged) (r.dragged = true), move("claw", 0.7);
    } else if (r.tube) {
      const secs = r.tube;
      r.tube = 0;
      r.dragged = false;
      if (secs > 0.45) {
        move("tube", secs / TUBE_MAX, { secs });
        if (secs > 1.1 && G.st < 3) (r.V += 2.2), move("spit", clamp(secs / 5, 0, 1)), emit("spat", { secs });
      }
    }
    // --- the end of it
    const end_ = tubeEnd(w);
    if (r.v > V.roof && !onTop && G.q > end_ + 2.2 * L) {
      // the foam's on you: up on the wall it takes you; low down, or fresh out of the air, it shoves you out in front
      if (r.v < 10.4 && r.rideT - r.landT > 0.9) return shut(w, a);
      if (r.v < 11.9) (r.v = Math.min(11.9, r.v + dt * 7)), (r.psi += wrap(-0.45 - r.psi) * Math.min(1, dt * 6)), r.foamed || ((r.foamed = true), emit("foam", {}));
      if (push > 0.2 || cos > 0.6) r.V += 5.5 * dt * clamp((peelAt(w, a) + 5 - r.V) / 4, 0, 1); // (its push: drive back out to the wall)
    } else r.foamed = false;
    if (G.q > end_ + 9 * L) {
      // in front of the whitewater: it shoves you in, and the wave's gone without you
      r.slow += dt;
      if (r.slow > 2.6) return finish("The wave ran away from you");
    } else if (r.V < 2.6 || G.q < -70 * L) {
      r.slow += dt;
      if (r.slow > 1.8) return finish("Off the back");
    } else r.slow = Math.max(0, r.slow - dt);
    if (a > w.life + 2.5) return finish("Rode it all the way in");
    if (inp.skip) return finish("Kicked out");
  }
  function shut(w, a) {
    if (r.tube > 0.45) move("tube", r.tube / TUBE_MAX, { secs: r.tube });
    return wipe(r.tube ? "The tube shut on you" : "The foam caught you");
  }
  function floated() {
    if (r.float > 0.45) move("floater", clamp(r.float / 1.8, 0, 1));
    r.float = 0;
  }
  function finish(why) {
    if (r.turn.sign) turnDone();
    if (r.tube > 0.45) move("tube", r.tube / TUBE_MAX, { secs: r.tube });
    r.tube = r.float = 0;
    end(why);
    emit("done", { why });
    go("wait");
  }
  /** Off the lip into the air. */
  function launch(w, a, G, vs, popped) {
    if (r.turn.sign) r.turn.acc = r.turn.sign = 0;
    r.vx = Math.max(r.V * Math.cos(r.psi), Math.cos(r.psi) > -0.2 ? peelAt(w, a) * 0.8 : -9); // (thrown on down the line)
    r.vy = Math.min(3.4 + 0.5 * Math.min(6.5, r.H), vs * 0.66) + (popped ? F.pop : 0);
    r.vz = 0.75 + 0.1 * vs;
    Object.assign(r, { z: G.z, y: G.y + 0.05, spin: 0, flip: 0, top: 0, grabT: 0, psi0: r.psi, y0: G.y, jumped: popped, load: 0, float: 0, fell: false });
    go("air");
    emit("launch", { vy: r.vy, popped });
  }
  /** Off the edge of the lip: a drop, not a trick. */
  function fall(w, a) {
    r.vx = r.V * Math.cos(r.psi);
    r.vy = -0.4;
    r.vz = 1.4;
    Object.assign(r, { spin: 0, flip: 0, top: 0, grabT: 0, psi0: r.psi, y0: r.y, jumped: false, fell: true });
    go("air");
  }
  function air(dt, t, inp) {
    const w = r.wave, a = t - w.at;
    r.rideT += dt;
    const steer = clamp(inp.steer ?? 0, -1, 1) * -dir;
    r.vy -= g * dt;
    r.X += r.vx * dt;
    r.y += r.vy * dt;
    r.z += r.vz * dt;
    r.top = Math.max(r.top, r.y - r.y0);
    r.grabT += inp.grab ? dt : 0;
    r.lean += (steer * 0.6 - r.lean) * Math.min(1, dt * 8);
    r.crouch += ((inp.grab ? 1 : 0.45) - r.crouch) * Math.min(1, dt * 10);
    const q = breakAt(w, a) - r.X, H = Math.max(0.2, heightAt(w, q, a));
    // the spin: with you while you hold it, and brought round to the nearest half turn as you let go
    const want = steer * F.spin * (inp.grab ? F.tuck : 1) * (g < 7 ? 0.8 : 1);
    if (!r.fell) {
      if (inp.push < -0.6 && (r.flip || r.T < 0.35)) r.flip += (F.spin * 0.95 + 0.6) * dt;
      else if (r.flip) r.flip += clamp((Math.round((r.flip + 0.9) / 6.2832) * 6.2832 - r.flip) * 9, -F.spin, F.spin * 1.35) * dt;
      if (Math.abs(steer) > 0.15) r.spin += want * dt;
      else r.spin += clamp((Math.round(r.spin / Math.PI) * Math.PI - r.spin) * 9, -F.spin, F.spin) * dt;
    }
    // (it never carries you off the back of the wave)
    const v = faceV(w, a, r.X, r.z);
    const s = surfaceAt(w, a, r.X, v < 0 ? V.crest + 0.6 : v, A);
    if (v < 0) r.z = Math.max(r.z, s.z);
    r.q = q;
    r.H = H;
    r.st = s.st;
    r.h = clamp(s.y / H, 0, 1);
    r.lift = r.y - s.y;
    if (r.y <= s.y && r.vy < 0) return land(w, a, v < 0 ? V.crest + 0.6 : v, t);
    if (r.y < -1) return wipe("Over the back");
  }
  function land(w, a, v, t) {
    r.v = clamp(v, V.crest + 0.6, V.front + 0.5);
    if (stageAt(w, r.q, a) > 2.4 && r.v < V.high) r.v = V.high + 0.4;
    const G = ground(w, a, r.X, r.v), U = flowAt(w, G.y / Math.max(0.2, G.H));
    const up = r.vy * G.ty + r.vz * G.tz - U, hit = Math.abs(r.vy * G.tz - r.vz * G.ty);
    const sp = Math.hypot(r.vx, up), way = Math.atan2(up, r.vx);
    const turns = Math.abs(r.spin) / Math.PI, off = Math.abs(r.spin - Math.round(r.spin / Math.PI) * Math.PI);
    const offFlip = r.flip ? Math.abs(r.flip - Math.round(r.flip / 6.2832) * 6.2832) : 0;
    r.V = clamp(Math.max(sp * 0.86, Math.abs(r.vx) * 0.95, 6), 3, 24);
    r.psi = clamp(way, -1.15, 0.2);
    r.lean = 0;
    r.held = 0;
    r.z = G.z;
    r.y = G.y;
    r.landT = r.rideT;
    if (r.fell) return go("ride"), emit("land", { hit, clean: true });
    if (off > F.landMax * 0.8 || offFlip > 1.5) return wipe(offFlip > 1.5 ? "Not enough flip" : "Landed sideways");
    const clean = off < F.land * 0.62 && offFlip < 0.8, n = Math.round(turns);
    go("ride");
    emit("land", { hit, clean });
    if (r.T_air > 0.4 || r.top > 0.35) {
      const id = r.flip > 4 ? "flip" : n >= 4 ? "air720" : n === 3 ? "air540" : n === 2 ? "air360" : n === 1 ? "air180" : "air";
      move(id, (clean ? 0.35 : 0) + clamp((r.top / (1.6 + 0.3 * r.H)) * (g / 9.81), 0, 1) * 0.65, { height: r.top, clean });
      if (r.grabT > 0.25) move("grab", clamp(r.grabT / 0.9, 0, 1));
    }
    if (!clean) r.V *= 0.7;
  }

  function step(dt, t, inp = {}) {
    ev.length = 0;
    r.T += dt;
    switch (r.phase) {
      case "wait":
        if (r.T >= RIDE.waitT && t >= 0) catchWave(t);
        break;
      case "paddle": {
        const w = r.wave, a = t - w.at, k = clamp(r.T / RIDE.paddleT, 0, 1);
        r.X = breakAt(w, a) + r.lane - 2.5 * k * w.len;
        r.v = 9.9 - 1.9 * k * k;
        const G = ground(w, a, r.X, r.v);
        Object.assign(r, { z: G.z, y: G.y, q: G.q, st: G.st, H: G.H, h: clamp(G.y / Math.max(0.2, G.H), 0, 1), crouch: 1 });
        r.psi = -1.2 + 0.25 * k;
        const press = inp.jump && !r.jumpWas && r.T > 0.3;
        if (press || r.T >= RIDE.paddleT) {
          const q = press ? clamp(1 - Math.abs(r.T - RIDE.popAt) / RIDE.popIn, 0, 1) : 0;
          r.popQ = q;
          r.V = RIDE.popV * (0.86 + 0.14 * Math.sqrt(w.H / 2.2)) + 1.6 * q + Math.max(0, w.peel - 7) * 0.7;
          r.psi = -0.85;
          go("ride");
          emit("pop", { q });
          if (q > 0.7) move("drop", q);
        }
        break;
      }
      case "ride":
        ride(dt, t, inp);
        break;
      case "air":
        r.T_air = r.T;
        air(dt, t, inp);
        break;
      case "wipe": {
        const w = train.wave(Math.max(0, r.j)), a = t - w.at;
        r.X += r.V * 0.3 * dt;
        r.v += (11.6 - r.v) * Math.min(1, dt * 2);
        const s = surfaceAt(w, a, r.X, r.v, A);
        Object.assign(r, { z: s.z, y: s.y - 0.5 * Math.sin(Math.min(1, r.T / 1.2) * Math.PI), q: s.q, st: s.st, H: s.H });
        if (r.T >= RIDE.wipeT) go("wait"), (r.T = RIDE.waitT * 0.4);
        break;
      }
    }
    r.jumpWas = Boolean(inp.jump);
    return ev;
  }
  /**
   * The others on your wave, their boards as solid as yours. list: states like r. Whoever's come together is pushed off
   * the other, along the wall and up or down it, trades a little speed, and is knocked off balance; nobody is put in the foam by it.
   * share: how much of the way apart is yours (the other moves the rest, where it's surfed). → [{ o, k: how hard, side }]
   */
  function bump(list, dt, t, share = 0.6) {
    knocks.length = 0;
    if (r.phase !== "ride" || r.float > 0) return knocks;
    const w = r.wave, a = t - w.at;
    for (const o of list) {
      if (o === r || o.phase !== "ride" || o.j !== r.j) continue;
      const dX = r.X - o.X, dy = r.y - o.y, dz = r.z - o.z, d = Math.hypot(dX, dy, dz);
      if (d >= RIDE.body) continue;
      const G = ground(w, a, r.X, r.v), up = dy * G.ty + dz * G.tz, L = Math.hypot(dX, up);
      // (right on top of each other: the one further out on the wall keeps going that way)
      const nx = L > 0.02 ? dX / L : r.q < (o.q ?? r.q) ? 1 : -1, nu = L > 0.02 ? up / L : 0, deep = RIDE.body - d;
      // (the one further out is moved on down the line; the one inside hardly gives ground, with the foam right behind them)
      const by = Math.min(deep, dt * (1.2 + 5 * deep)) * (nx > 0 ? Math.min(1, share * 1.6) : share * 0.3), close = -((r.V * Math.cos(r.psi) - o.V * Math.cos(o.psi)) * nx + (r.V * Math.sin(r.psi) - o.V * Math.sin(o.psi)) * nu);
      r.X += nx * by;
      r.v = clamp(r.v - (nu * by) / Math.max(0.05, G.per), G.st > 2.35 ? V.high : V.crest + 0.55, V.front + 0.7);
      if (close > 0) {
        const cos = Math.cos(r.psi) * nx + Math.sin(r.psi) * nu;
        r.V = clamp(r.V + clamp(close * cos * share, -0.6, 3) * Math.min(1, dt * 14), 2.8, 26);
        r.psi = wrap(r.psi + clamp(nu * close * 0.12, -0.5, 0.5) * Math.min(1, dt * 8));
      }
      Object.assign(r, { z: (surfaceAt(w, a, r.X, r.v, A), A.z), y: A.y });
      knocks.push({ o, k: clamp(0.15 + Math.max(0, close) * 0.16, 0, 1), side: Math.sign(nx) });
    }
    return knocks;
  }
  const knocks = [];
  return {
    state: r,
    step,
    bump,
    /** The heat's over: what you were riding is banked. */
    stop() {
      ev.length = 0;
      if (r.wave && (r.phase === "ride" || r.phase === "air")) {
        if (r.tube > 0.45) move("tube", r.tube / TUBE_MAX, { secs: r.tube });
        r.tube = 0;
        end("The horn");
      }
      go("wait");
      return ev;
    },
    random,
  };
}
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** The world's place and frame of a rider at (j, X, v or z/y): metres, y up, z to the beach, x along the shore (dir applied). */
export function worldOf(train, dir, s, t, out = {}) {
  const w = train.wave(Math.max(0, s.j)), a = t - w.at;
  out.x = dir * s.X;
  out.z = w.c * a + s.z;
  out.y = s.y;
  return out;
}
/** The surface's frame under a rider: the unit vector up the face (ty, tz), for drawing them on it. */
export function frameOf(train, s, t, out = {}) {
  const w = train.wave(Math.max(0, s.j)), a = t - w.at, v = clamp(s.v, 0.1, V.end - 0.1);
  surfaceAt(w, a, s.X, Math.min(V.end, v + 0.12), B);
  surfaceAt(w, a, s.X, Math.max(0, v - 0.12), C);
  const dz = C.z - B.z, dy = C.y - B.y, L = Math.hypot(dz, dy) || 1;
  out.ty = dy / L;
  out.tz = dz / L;
  return out;
}
