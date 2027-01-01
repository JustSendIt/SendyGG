// A sport's own page played by hand, in VR: the racket, the bat, the ball are in your hands, and what they do is what
// your arms do. The page watches your hands against the ball as it's drawn. The moment they meet it's hit: felt, heard and
// seen flying here at once, and told to the server, which plays the same thing from that same moment
// (game/meta/sports-rewind.mjs); its picture takes over as soon as it has it. vr/motion.js says how your hands move.
import * as THREE from "three";
import { G, RUN, ballStep } from "../meta/sports/core.js";
import { PITCHES, flyOn } from "../meta/sports/rules/batball.js";
import { nearRod, offFace } from "../meta/sports/rules/hand.js";
import { fieldToWorld, worldToField } from "../meta/sports/stadiums.js";
import * as BALLS from "./hands-ball.js";
import { ahead, local, toss } from "./hands-kit.js";

const RACKET = 0.44, BLEND = 0.13, PATIENCE = 0.9; // m from the hand to the strings' middle; s: into the server's picture; s it's waited for
const V = new THREE.Vector3(), W = new THREE.Vector3();

/**
 * o: { sport, rules (its module), field (view.js's id), F (fieldOf), view, snd, base (m: the field's 0 in the world),
 *      idx() (your athlete), side(), sideOf(i), keeper(i), size() (a side's players), flush() (send what you have) }
 */
export function createHands(o) {
  const play = PLAY[o.sport];
  if (!play) return null;
  const was = [{ p: new THREE.Vector3(), q: new THREE.Quaternion() }, { p: new THREE.Vector3(), q: new THREE.Quaternion() }], ballWas = new THREE.Vector3();
  let seen = -1e9, n = 0, queue = [], mine = null, last = null, right = true, age = 0, up = false, run = false;
  const pressed = new Map(); // a button your arms press by themselves → ms, when it's let go
  // --- the field's frame ---
  const toField = (p) => (([x, z]) => [x, p.y - o.base(p), z])(worldToField(o.F, p.x, p.z));
  const [ox, oz] = worldToField(o.F, 0, 0), dirToField = (v) => (([x, z]) => [x - ox, v.y, z - oz])(worldToField(o.F, v.x, v.z));
  const toWorld = (b, out = new THREE.Vector3()) => ((w) => out.set(w.x, b[1] + o.base({ x: w.x, z: w.z, fz: b[2] }), w.z))(fieldToWorld(o.F, b[0], b[2]));

  /** The ball where your hand has it: at() → [x, y, z]; null lets it go. */
  const hold = (at) => (mine = at ? { at, held: true } : mine?.held ? null : mine);
  /** Told to the server, and flown here till its picture has it: fly(b, dt) moves b, which left at `out`. */
  function sent(kind, b, v, w, fly, out = v) {
    if (last?.t == null) return; // (the server's first word of its time is still on its way)
    queue.push({ n: ++n, at: cm(last.t), s: kind, b: b.map(cm), v: v.map(cm), w: cm(w) });
    const ball = { x: b[0], y: b[1], z: b[2], vx: out[0], vy: out[1], vz: out[2], spin: 0 };
    mine = { n, ball, fly, t: 0, blend: 0 };
    o.flush();
  }
  const cm = (x) => Math.round(x * 1000) / 1000;
  const T = {
    o, was, toField, dirToField, toWorld, hold, sent,
    get right() { return right; },
    /** s since this part of the match (a serve, a pitch) began in your picture. */
    get age() { return age; },
    get flying() { return Boolean(mine && !mine.held); },
    /** A knock you feel (vr/feel.js FEELS) and hear, now. k: how hard, 0 … 1. */
    knock(h, feel, k, name = null) {
      h.buzz(feel, 0.35 + 0.65 * k);
      o.snd.mine(name, h.p, 0.35 + 0.65 * k);
    },
    /** Only told (no ball of yours in the air): a swing at nothing, a hand on somebody else's ball. */
    tell(kind, b, v = [0, 0, 0]) {
      if (last?.t != null) queue.push({ n: ++n, at: cm(last.t), s: kind, b: b.map(cm), v: v.map(cm), w: 0 }), o.flush();
    },
    /** A button (its bit) pressed for you: your arms went up, so you jump. */
    press: (bit) => void (pressed.set(bit, performance.now() + 130), o.flush()),
    head: null,
  };

  /** What the view draws your ball as, if it's yours to say (view.js mine()): [x, y, z] in the field, or null. */
  function drawn(fr, dt, at) {
    if (performance.now() - seen > 300) mine = null;
    if (!mine) return null;
    if (mine.held) return mine.at();
    mine.t += dt;
    mine.fly(mine.ball, dt);
    const b = [mine.ball.x, mine.ball.y, mine.ball.z];
    // (both the pictures it's between know of it: over to them)
    if (fr.a.vr?.mv?.[o.you()] >= mine.n || mine.t > PATIENCE) mine.blend += dt / BLEND;
    if (!(mine.blend > 0)) return b;
    const k = Math.min(1, mine.blend);
    if (k >= 1) return (mine = null), null;
    return b.map((c, i) => c + (at[i] - c) * k * k * (3 - 2 * k));
  }
  o.view.mine(o.field, drawn);

  return {
    /** Your hands play now (false: buttons, or no headset). */
    get on() { return performance.now() - seen < 300; },
    /** The buttons your hands have taken over. */
    mask: play.mask ?? 0,
    /** Your buttons (the bits) with that in them: those let be, those your arms press, and a run that lasts till the stick's back. */
    keys(k, push) {
      const now = performance.now();
      k &= ~this.mask;
      for (const [bit, till] of pressed) now < till ? (k |= bit) : pressed.delete(bit);
      run = push > 0.3 && (run || Boolean(k & RUN));
      return run ? k | RUN : k;
    },
    /** Is there a move to tell? */
    get ready() { return queue.length > 0; },
    /** What goes with your input: which hand, the time in your picture, a move. */
    word() {
      if (!this.on) return null;
      const m = queue.shift();
      return { hv: right ? 1 : 2, ...(last?.t != null ? { at: cm(last.t) } : {}), ...(up ? { c: 1 } : {}), ...(m ? { m } : {}) };
    },
    /** Each of the headset's frames, once the page has drawn its own: your main hand, the other, your head (vr/motion.js). */
    step(dt, main, off, head) {
      seen = performance.now();
      right = main.side !== "left";
      T.head = head;
      up = [main, off].some((h) => h.on && head && h.p.y > head.p.y + 0.12);
      const now = o.view.drawn(o.field);
      if (!now || !main.on || o.idx() < 0) return void ((last = now), hold(null));
      if (last?.s.ph !== now.s.ph) age = 0;
      else age += dt;
      last = now;
      const ball = toWorld(now.b, V.clone());
      if (was[0].set && dt > 0) play.step(T, dt, main, off, now, ball, ballWas);
      ballWas.copy(ball);
      [main, off].forEach((h, i) => (was[i].p.copy(h.p), was[i].q.copy(h.q), (was[i].set = h.on)));
    },
  };
}

// --- a racket --------------------------------------------------------------------------------------------------------
const A = new THREE.Vector3(), B = new THREE.Vector3();
/** Did the strings meet the ball between the last frame and this one? Answers how the ball leaves them (the field's), or null. */
function strings(T, main, ball, ballWas, v, e) {
  // (the ball's way as the racket sees it: x through the strings, z along the handle)
  local(ballWas, T.was[0], A), local(ball, main, B);
  (A.z += RACKET), (B.z += RACKET);
  const k = A.x * B.x < 0 ? A.x / (A.x - B.x) : Math.abs(A.x) < Math.abs(B.x) ? 0 : 1;
  const x = A.x + (B.x - A.x) * k, y = A.y + (B.y - A.y) * k, z = A.z + (B.z - A.z) * k;
  // (the strings and a hand's width around: a ball weighs nothing in a headset, and nobody sees the last few centimeters)
  if (!((Math.abs(x) < 0.09 && (y / 0.25) ** 2 + (z / 0.29) ** 2 < 1) || Math.hypot(x, y, z) < 0.17)) return null;
  const r = main.velocityAt(ahead(main, RACKET, W), new THREE.Vector3());
  return offFace(v, T.dirToField(r), T.dirToField(new THREE.Vector3(1, 0, 0).applyQuaternion(main.q)), e);
}

const tennis = {
  mask: 7,
  up: null, // the ball you tossed: { p, v } (the world's)
  step(T, dt, main, off, now, ball, ballWas) {
    const s = now.s, { rules, idx, side } = T.o, me = [s.a[idx() * 5], s.a[idx() * 5 + 1]], f = side() ? -1 : 1;
    if (s.ph === "serve" && s.srv === side() && Math.hypot(s.b[0] - me[0], s.b[2] - me[1]) < 1) return this.serve(T, dt, main, off, me, f);
    this.up = null;
    T.hold(null);
    if (s.ph !== "rally" || T.flying || !s.ry || s.ry[0] === side() || !s.ry[1]) return;
    const out = strings(T, main, ball, ballWas, now.v, rules.STRINGS);
    if (!out) return;
    const b = { x: now.b[0], y: now.b[1], z: now.b[2] }, v = rules.offRacket(b, out, side(), (s.a.length > 10 ? rules.COURT.double : rules.COURT.single) - 0.1);
    T.knock(main, "strings", Math.min(1, Math.hypot(...v) / 30), "spPock");
    T.sent("hit", now.b, v, 0, (p, h) => ballStep(p, h, rules.BALL));
  },
  serve(T, dt, main, off, me, f) {
    if (T.flying) return;
    const { rules, side } = T.o, hand = off.on ? off : main, palm = () => ahead(hand, off.on ? 0.05 : 0.3).add(V.set(0, 0.05, 0));
    const u = toss(this, T, dt, main, off, palm, T.toWorld([me[0] - f * (T.right ? 0.22 : -0.22), 0, me[1] + f * 0.5]));
    if (!u || main.velocityAt(ahead(main, RACKET, W), V).length() < 2) return;
    const at = T.toField(u.p), out = strings(T, main, u.p, u.was, T.dirToField(u.v), rules.STRINGS);
    if (!out) return;
    const v = rules.offServe({ x: at[0], y: at[1], z: at[2] }, out, side(), me[0]);
    T.knock(main, "strings", Math.min(1, Math.hypot(...v) / 30), "spPock");
    this.up = null;
    T.sent("serve", at, v, 0, (p, h) => ballStep(p, h, rules.BALL));
  },
};

// --- a bat, and a pitch ----------------------------------------------------------------------------------------------
const HELP = 0.16; // m: the wood, the ball, and a hand's width
const baseball = {
  mask: 7,
  swung: false, done: false, ready: 0,
  step(T, dt, main, off, now, ball, ballWas) {
    const s = now.s, { rules, idx } = T.o, i = idx(), me = [s.a[i * 5], s.a[i * 5 + 1]];
    if (s.bat === i && s.ph === "flight") return this.bat(T, main, now, ball, ballWas);
    this.swung = this.done = false;
    const mound = rules.FIELD.mound, pitching = s.ph === "pitch" && s.pt === i && Math.hypot(me[0] - mound[0], me[1] - mound[1]) < 1;
    if (!pitching) return (this.had = false), T.hold(null);
    if (T.flying) return;
    this.throws(T, main);
  },
  bat(T, main, now, ball, ballWas) {
    const { rules } = T.o, { BAT, FIELD } = rules, w = T.was[0], z = now.b[2] - FIELD.home[1];
    if (this.done || T.flying) return;
    const sweet = main.velocityAt(ahead(main, BAT.sweet, W), new THREE.Vector3()).length();
    if (sweet > 6.5 && z < 5 && z > -1) this.swung = true;
    // the ball against the wood, in four steps of this frame: a bat turns a long way in one
    const N = 4, a = [ballWas, ball], P0 = new THREE.Vector3(), q = new THREE.Quaternion(), pose = (k) => ({ p: P0.clone().lerpVectors(w.p, main.p, k), q: q.clone().slerpQuaternions(w.q, main.q, k) });
    let h0 = pose(0), l0 = local(a[0], h0, new THREE.Vector3());
    for (let k = 1; k <= N; k++) {
      const h1 = pose(k / N), at = new THREE.Vector3().lerpVectors(a[0], a[1], k / N), l1 = local(at, h1, new THREE.Vector3());
      const hit = nearRod(l0.toArray(), l1.toArray(), [0, 0, -BAT.from], [0, 0, -BAT.end]);
      if (hit.d < HELP) {
        const along = BAT.from + (BAT.end - BAT.from) * hit.at, on = ahead(h1, along), r = main.velocityAt(ahead(main, along, W), new THREE.Vector3());
        const b = T.toField(at.lerpVectors(a[0], a[1], (k - 1 + hit.k) / N)), out = rules.offBat(now.v, T.dirToField(r), along, at.y - on.y);
        this.done = true;
        T.knock(main, "bat", out.bunt ? 0.1 : 0.4 + 0.6 * out.q, out.bunt ? "spThud" : "spCrack");
        return T.sent(out.bunt ? "bunt" : "hit", [b[0], Math.max(0.2, b[1]), b[2]], out.v, out.q, (p, h) => flyOn(p.up == null ? Object.assign(p, rules.spinOf(out.v)) : p, h));
      }
      (h0 = h1), (l0 = l1);
    }
    if (z < -1 && this.swung) (this.done = true), T.tell("miss", now.b);
  },
  throws(T, main) {
    const { rules } = T.o, at = () => T.toField(ahead(main, 0.06, new THREE.Vector3()));
    T.hold(at);
    const let_go = this.had && !main.squeeze;
    this.had = main.squeeze && !main.ui;
    if (!let_go || T.age < 1.3) return;
    const f = main.fling(), v = T.dirToField(f);
    if (v[2] > -1.5) return; // (not toward the plate: it's still in your hand)
    const b = at(), w = -main.w.dot(W.copy(f).normalize()), { kind, power, aim } = rules.offHand(b, v, w);
    // (as the rules will have it: its pace by the level, and by how hard it was thrown)
    const P = PITCHES[kind], mph = P.mph[0] + (P.mph[1] - P.mph[0]) * power, T0 = (((rules.PACE[T.o.level?.()] ?? rules.PACE.pro) * P.slow * (P.mph[1] / mph)) * (b[2] - rules.FIELD.home[1])) / (rules.FIELD.mound[1] - 1.8 - rules.FIELD.home[1]);
    T.knock(main, "loose", 1);
    T.sent("pitch", b, v, w, (p, h) => ((p.x += ((aim[0] - b[0]) / T0) * h), (p.y += ((aim[1] - b[1]) / T0) * h), (p.z += ((rules.FIELD.home[1] - b[2]) / T0) * h)));
  },
};

// --- a bowling ball --------------------------------------------------------------------------------------------------
const bowling = {
  mask: 7,
  step(T, dt, main, off, now) {
    const s = now.s, { rules, idx } = T.o, { LANE } = rules;
    if (s.ph !== "aim" || s.turn !== idx()) return (this.had = false), T.hold(null);
    if (T.flying) return;
    // (it hangs from your hand, under it)
    const at = () => ((b) => [b[0], Math.max(LANE.ballR, b[1] - 0.06), b[2]])(T.toField(ahead(main, 0.07, new THREE.Vector3())));
    T.hold(at);
    const let_go = this.had && !main.squeeze;
    this.had = main.squeeze && !main.ui;
    if (!let_go || !s.go) return;
    const f = main.fling(), v = T.dirToField(f), b = at();
    if (v[2] < rules.LET_GO) return; // (put down, or on its way back: it's still in your hand)
    // (a wrist that turns in, thumb to the pins, hooks it in)
    const w = -main.w.dot(W.copy(T.toWorld([0, 0, 1], new THREE.Vector3())).sub(T.toWorld([0, 0, 0], V)).normalize());
    const { x, ang, speed } = rules.offSwing(b, v, w);
    T.knock(main, "roll", 1, "spThud");
    T.sent("bowl", b, v, w, (p, h) => {
      p.vy = p.y > LANE.ballR ? (p.vy ?? 0) - G * h : 0;
      (p.y = Math.max(LANE.ballR, p.y + p.vy * h)), (p.z += Math.cos(ang) * speed * h);
      p.x += (x + Math.tan(ang) * Math.max(0, p.z - LANE.foul) - p.x) * Math.min(1, h * 9);
    });
  },
};

const { hoops, volley, football, hockey, soccer } = BALLS;
const PLAY = { tennis, slugger: baseball, bowling, hoops, volley, football, hockey, soccer };
/** Is it one of the sports your hands play? */
createHands.plays = (sport) => Boolean(PLAY[sport]);
const HOW = {
  ...BALLS.HOW,
  tennis: [["Your racket", "Swing it at the ball: the harder, the faster"], ["To serve", "Squeeze your other hand, toss the ball up, hit it"], ["Left stick", "Move (you run to the ball by yourself)"]],
  slugger: [["At bat", "Swing when the pitch reaches you"], ["Under the ball", "It flies. Over it, it rolls"], ["Pitching", "Squeeze, throw, let go. Turn your wrist: a curve"]],
  bowling: [["Your ball", "Squeeze, swing it back and through, let go"], ["Turn your wrist", "It hooks"], ["Left stick", "Line up"]],
};
/** Its how-to card's rows. */
createHands.how = (sport) => HOW[sport] ?? [];
/** What your arms do right now, short; "" while it's nobody's turn, null in a sport played with buttons. */
createHands.say = (sport, s, i, side, sideOf) => {
  if (!PLAY[sport]) return null;
  if (!s) return "";
  if (BALLS.SAY[sport]) return BALLS.SAY[sport](s, i, side, sideOf);
  if (sport === "tennis") return s.ph === "serve" && s.srv === side ? "Squeeze, toss it up, hit it" : "Swing at the ball";
  if (sport === "slugger") return s.bat === i ? "Swing your bat" : s.pt === i && s.ph === "pitch" ? "Squeeze, throw, let go" : "";
  return s.turn === i && s.ph === "aim" ? "Squeeze, swing, let go" : "";
};
