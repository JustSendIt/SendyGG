// The team sports by hand, in VR (hands.js runs them): basketball's ball bounces under your hand till you squeeze it and
// throw; volleyball's meets your palms; football's is thrown, caught, and its carrier brought down with your arms;
// hockey's stick is in your hand, its blade on the ice; in soccer your leg swings as your arm does. Each says what your
// hands did (T.sent, T.tell); what comes of it is the rules' (rules/hoops.js, volley.js, football.js, goalgame.js).
import * as THREE from "three";
import { A, C, G, ballStep } from "../meta/sports/core.js";
import { ahead, createStroke, inHand, nearest, toss } from "./hands-kit.js";

const V = new THREE.Vector3(), W = new THREE.Vector3(), P0 = new THREE.Vector3(), P1 = new THREE.Vector3();
const PALM = 0.09, TOUCH = 0.21; // m: the hand's middle ahead of the grip; how near a ball it feels
const palm = (h, out) => ahead(h, PALM, out);
/** Where your hands have a ball that's in them. */
const between = (held, out = new THREE.Vector3()) => {
  out.set(0, 0, 0);
  for (const h of held) out.addScaledVector(palm(h, V), 1 / held.length);
  return out;
};
/** Your mates (never you), as they're drawn: { i, x, z, vx, vz }. */
function people(T, now, side, but = -1) {
  const out = [], { s } = now;
  for (let i = 0; i * 5 < s.a.length; i++) if (i !== but && T.o.sideOf(i) === side) out.push({ i, x: s.a[i * 5], z: s.a[i * 5 + 1], ...now.go(i) });
  return out;
}
/** Does it go the way you look, or across it? (An arm drawn back to swing sends nothing.) */
const onward = (T, go, least) => { const [x, , z] = T.dirToField(W.set(0, 0, -1).applyQuaternion(T.head.q)); return go[0] * x + go[2] * z > least * Math.hypot(go[0], go[2]) * Math.hypot(x, z); };
/** Is an arm up over your head? */
const raised = (T, h, by = 0.08) => h.on && h.p.y > T.head.p.y + by;
/** A hand on a ball that isn't yours (the ball as it's seen): it's felt, and told: "grab" with a closed hand, "tip" with an open one. */
function reach(T, dt, st, hands, wasAt, seen, wide = 0) {
  st.wait = Math.max(0, (st.wait ?? 0) - dt);
  if (st.wait > 0) return;
  hands.forEach((h, i) => {
    if (st.wait > 0 || !h.on || h.ui || !wasAt[i].set) return;
    const r = nearest(st.seen ?? seen, seen, ahead(wasAt[i], PALM, P0), palm(h, P1));
    if (r > 0.12 + TOUCH + wide || (!h.squeeze && h.v.length() < 0.8)) return;
    st.wait = 0.45;
    T.knock(h, h.squeeze ? "hold" : "slap", 0.4);
    T.tell(h.squeeze ? "grab" : "tip", T.toField(P1), T.dirToField(h.v));
  });
}

// --- basketball ------------------------------------------------------------------------------------------------------
const BOUNCE = 0.62; // s: a dribble, down and up
export const hoops = {
  beat: 0, last: null,
  step(T, dt, main, off, now) {
    const s = now.s, i = T.o.idx(), { rules } = T.o, both = [main, off];
    const line = s.ph === "ft" && s.ft === i, out = s.ph === "inbound" && s.ib?.[0] === i && s.ib[1];
    if (!((s.ph === "play" && s.o === i) || line || out)) return this.without(T, dt, both, now, s, i);
    if (T.flying) return;
    this.seen = null;
    const { held, let: v } = inHand(this, main, off);
    if (held.length) this.last = held[0];
    const low = this.last?.on ? this.last : main;
    // (squeezed, it's in your hand; else it bounces under it: at the line and out of bounds it waits there)
    if (held.length) (this.beat = 0), T.hold(() => T.toField(between(held)));
    else {
      const was = this.beat;
      this.beat = line || out ? 0 : (this.beat + dt / BOUNCE) % 1;
      if (this.beat < was && s.ph === "play") low.buzz("bounce");
      T.hold(() => {
        const p = T.toField(palm(low, W)), top = Math.max(0.5, Math.min(1.25, p[1] - 0.1));
        return [p[0], line || out ? top : rules.BALL.r + (top - rules.BALL.r) * Math.abs(Math.cos(Math.PI * this.beat)) ** 0.8, p[2]];
      });
    }
    if (!v || v.length() < 1.5) return; // (still in your hand, or put down to dribble on)
    const b = T.toField(between(both.filter((h) => h.on && h.v.length() > 0.8).length ? both.filter((h) => h.on && h.v.length() > 0.8) : [low])), side = T.o.side(), f = (side ? -1 : 1) * s.d;
    const go = T.dirToField(v), shot = rules.offShot(b, go, { x: 0, z: f * rules.COURT.hoopZ }), pass = shot ? null : rules.offPass(b, go, people(T, now, side, i));
    if (line && !shot) return; // (at the line it's a shot or it's nothing)
    if (out && !pass) return;
    T.knock(low, "loose", shot ? 1 : 0.6);
    T.sent("throw", b, go, 0, (p, h) => ballStep(p, h, rules.BALL), out ? pass.v : shot?.v ?? pass?.v ?? go.map((c) => c * rules.ARM));
  },
  /** Somebody else has it, or nobody: a hand on it, both up to jump. */
  without(T, dt, hands, now, s, i) {
    (this.held = []), T.hold(null);
    const mates = s.o >= 0 && T.o.sideOf(s.o) === T.o.side(), up = hands.every((h) => raised(T, h));
    if (up && !this.up && !mates) T.press(C);
    this.up = up;
    if (s.ph === "play" && !mates && !T.flying && now.seen) reach(T, dt, this, hands, T.was, now.seen);
    this.seen = now.seen ? (this.seen ?? new THREE.Vector3()).copy(now.seen) : null;
  },
};

// --- volleyball ------------------------------------------------------------------------------------------------------
export const volley = {
  up: null,
  step(T, dt, main, off, now, ball, ballWas) {
    const s = now.s, { rules, idx, side } = T.o, i = idx(), me = [s.a[i * 5], s.a[i * 5 + 1]], f = side() ? -1 : 1, fly = (p, h) => ballStep(p, h, rules.BALL);
    if (s.ph === "serve" && s.srv === side() && Math.hypot(s.b[0] - me[0], s.b[2] - me[1]) < 1.2) {
      if (T.flying) return;
      const hand = off.on ? off : main, at = () => palm(hand).add(V.set(0, 0.1, 0));
      const u = toss(this, T, dt, main, off, at, T.toWorld([me[0] - f * (T.right ? 0.2 : -0.2), 0, me[1] + f * 0.45]));
      if (!u || main.v.length() < 1.5 || nearest(u.was, u.p, ahead(T.was[0], PALM, P0), palm(main, P1)) > TOUCH + rules.BALL.r) return;
      const b = T.toField(u.p), v = T.dirToField(main.v), out = rules.offServe(b, v, side());
      if (!out) return;
      this.up = null;
      T.knock(main, "slap", Math.min(1, main.v.length() / 9), "spPock");
      return T.sent("serve", b, v, 0, fly, out.v);
    }
    (this.up = null), T.hold(null);
    // both arms up at the net while they have it: you're off the floor to block
    const theirs = s.b[2] * f > 0, wall = theirs && Math.abs(me[1]) < 1.7 && raised(T, main, 0.02) && raised(T, off, 0.02);
    if (wall && !this.wall && s.b[1] > 2.2) T.press(C);
    this.wall = wall;
    const mine = s.ts === side();
    if (s.ph !== "rally" || T.flying || s.b[2] * f > 0.3 || (mine && s.lb === i && s.n > 0)) return;
    const near = [main, off].filter((h, k) => h.on && !h.ui && T.was[k].set && nearest(ballWas, ball, ahead(T.was[k], PALM, P0), palm(h, P1)) < TOUCH + rules.BALL.r);
    if (!near.length) return;
    // (two hands close together are one platform)
    const with_ = main.on && off.on && main.p.distanceTo(off.p) < 0.5 ? [main, off] : near, v = [0, 0, 0];
    for (const h of with_) T.dirToField(h.v).forEach((c, k) => (v[k] += c / with_.length));
    const out = rules.offHands(now.b, v, side(), mine ? s.n : 0, s.a.length / 10);
    for (const h of with_) T.knock(h, "slap", out.kind === "spike" ? 1 : 0.35, h === with_[0] ? "spPock" : null);
    T.sent("touch", now.b, v, 0, fly, out.v);
  },
};

// --- football --------------------------------------------------------------------------------------------------------
export const football = {
  step(T, dt, main, off, now) {
    const s = now.s, i = T.o.idx(), { rules } = T.o, side = T.o.side(), offense = s.o === side, me = [s.a[i * 5], s.a[i * 5 + 1]], both = [main, off];
    this.wait = Math.max(0, (this.wait ?? 0) - dt);
    if (s.ph !== "play" || s.held !== i) T.hold(null);
    if (s.ph === "pre") {
      // the ball's snapped as you squeeze for it (once the play's had a moment to be read)
      const ask = main.squeeze && !main.ui;
      if (offense && ask && !this.asked && T.age > 0.9) T.press(A), main.buzz("hold");
      return (this.asked = ask), (this.held = []), void 0;
    }
    this.asked = main.squeeze;
    if (s.ph !== "play") return (this.held = []), void 0;
    if (s.held === i) {
      if (T.flying) return;
      const { held, let: v } = inHand(this, main, off), hand = held[0] ?? main;
      T.hold(() => T.toField(between([hand])));
      const pass = Object.values(rules.PLAYS).find((p) => p.name === s.call)?.pass && (me[1] - s.los) * s.dir < 0.5;
      if (v && pass && v.length() > 2.2) {
        const b = T.toField(between([hand])), go = T.dirToField(v), out = rules.offThrow(b, go, people(T, now, side, i).filter((p) => rules.catches(p.i, s.a.length / 10)));
        if (out) {
          T.knock(hand, "loose", 0.8);
          return T.sent("throw", b, go, 0, (p, h) => ((p.vy -= G * h), (p.x += p.vx * h), (p.y = Math.max(0.1, p.y + p.vy * h)), (p.z += p.vz * h)), out.v);
        }
      }
      // a straight arm: your other hand, pushed out
      const free = hand === main ? off : main, out = W.copy(free.v).setY(0).length();
      if (free.on && out > 2.2 && this.wait <= 0 && !free.squeeze && W.dot(P0.copy(free.p).sub(T.head.p).setY(0)) > 0) (this.wait = 1), T.knock(free, "strike", 0.5), T.tell("stiff", T.toField(free.p), T.dirToField(free.v));
      return;
    }
    this.held = [];
    if (s.held < 0) {
      if (now.seen && !T.flying) reach(T, dt, this, both, T.was, now.seen, 0.12);
      return;
    }
    if (offense || this.wait > 0) return;
    // the carrier in your arms' reach: hands on him
    const x = s.a[s.held * 5], z = s.a[s.held * 5 + 1];
    for (const h of both) {
      if (!h.on || h.ui) continue;
      const p = T.toField(palm(h, P0));
      if (Math.hypot(p[0] - x, p[2] - z) > 0.6 || p[1] > 2.2 || (h.v.length() < 0.9 && !h.squeeze)) continue;
      this.wait = 0.7;
      T.knock(h, "tackle", 0.8, "spThud");
      return T.tell("tackle", p, T.dirToField(h.v));
    }
  },
};

// --- hockey ----------------------------------------------------------------------------------------------------------
const STICK = 1.34; // m from your hand to the blade's middle
const drive = createStroke();
/** On the ice: the blade's point, never under it. */
const onIce = (b, r) => [b[0], Math.max(r, b[1]), b[2]];
export const hockey = {
  mask: 1, // (a stroke is your arm's; the pass, the switch and the check keep their buttons too)
  step(T, dt, main, off, now, ball, ballWas) {
    const s = now.s, i = T.o.idx(), { rules } = T.o, side = T.o.side(), me = [s.a[i * 5], s.a[i * 5 + 1]], R = rules.BALL.r, HAND = rules.HAND;
    const tip = ahead(main, STICK, P1), b = T.toField(tip), v = T.dirToField(main.velocityAt(tip, new THREE.Vector3())), low = b[1] < 0.55 && Math.hypot(b[0] - me[0], b[2] - me[1]) < HAND.arm;
    this.wait = Math.max(0, (this.wait ?? 0) - dt);
    const goal = rules.mouth(rules.field(), (side ? -1 : 1) * s.d), mates = () => people(T, now, side, i).filter((p) => !T.o.keeper(p.i));
    const strike = (at, go) => {
      const out = rules.offStroke(at, go, mates(), goal);
      T.knock(main, "stick", Math.min(1, Math.hypot(...go) / 11), out.shot ? "spSlap" : "spClack");
      T.sent("stroke", at, go, 0, (p, h) => ballStep(p, h, rules.BALL), out.v);
    };
    if (s.ph !== "play") return drive.reset(), T.hold(null);
    if (s.o === i) {
      if (T.flying) return;
      T.hold(low ? () => onIce(T.toField(ahead(main, STICK, W)), R).map((c, k) => (k === 1 ? R : c)) : null);
      const go = drive.step(dt, v, 3.2);
      if (!go || !low || !onward(T, go, -0.1)) return;
      const out = rules.offStroke([b[0], R, b[2]], go, mates(), goal);
      // (moving it from side to side is no pass: only toward somebody, or hard)
      if (out.shot || out.to || Math.hypot(...go) > 6.5) strike([b[0], R, b[2]], go);
      return;
    }
    T.hold(null), drive.reset();
    if (T.flying || this.wait > 0) return;
    const theirs = s.o >= 0 && T.o.sideOf(s.o) !== side, seen = now.seen;
    // the blade on a puck that's loose, or somebody else's
    if (seen && (s.o < 0 || theirs)) {
      const d = nearest(this.seen ?? seen, seen, ahead(T.was[0], STICK, P0), tip), fast = Math.hypot(...v), at = T.toField(seen);
      if (d < 0.34 && b[1] < 0.5 && (theirs || fast > 3.2)) {
        this.wait = 0.5;
        if (theirs) T.knock(main, "stick", 0.4, "spClack"), T.tell("stroke", [at[0], R, at[2]], v);
        else strike([at[0], Math.max(R, at[1]), at[2]], v);
      }
    }
    this.seen = seen ? (this.seen ?? new THREE.Vector3()).copy(seen) : null;
    // your other hand, into the one who has it: a check
    if (theirs && off.on && !off.ui && off.v.length() > 1.4 && this.wait <= 0) {
      const p = T.toField(palm(off, P0));
      if (Math.hypot(p[0] - s.a[s.o * 5], p[2] - s.a[s.o * 5 + 1]) < 0.65) (this.wait = 0.7), T.knock(off, "tackle", 0.6, "spThud"), T.tell("shove", p, T.dirToField(off.v));
    }
  },
};

// --- soccer ----------------------------------------------------------------------------------------------------------
const legs = [createStroke(), createStroke()];
export const soccer = {
  step(T, dt, main, off, now, ball) {
    const s = now.s, i = T.o.idx(), { rules } = T.o, side = T.o.side(), me = [s.a[i * 5], s.a[i * 5 + 1]], both = [main, off], R = rules.BALL.r;
    this.wait = Math.max(0, (this.wait ?? 0) - dt);
    const goal = rules.mouth(rules.field(T.o.size()), (side ? -1 : 1) * s.d), mates = () => people(T, now, side, i).filter((p) => !T.o.keeper(p.i));
    const fly = (p, h) => ballStep(p, h, rules.BALL);
    if (s.ph === "dead" && s.rs?.[0] === i && s.rs[1] && s.rs[3] === "throw") {
      // a throw-in: in your hands till you throw it
      if (T.flying) return;
      const { held, let: v } = inHand(this, main, off), at = () => T.toField(between(held.length ? held : [main]));
      T.hold(at);
      if (!v || v.length() < 1.8) return;
      const b = at(), go = T.dirToField(v);
      T.knock(main, "loose", 0.8);
      return T.sent("throw", b, go, 0, fly, rules.offThrow(b, go, mates()).v);
    }
    T.hold(null), (this.held = []);
    const mine = s.ph === "play" && s.o === i, kick = s.ph === "dead" && s.rs?.[0] === i && s.rs[1], near = Math.hypot(now.b[0] - me[0], now.b[2] - me[1]);
    // your head, to a ball in the air
    if (s.ph === "play" && s.o < 0 && !T.flying && this.wait <= 0 && now.b[1] > 1.1 && ball.distanceTo(T.head.p) < 0.42) {
      const look = T.dirToField(W.set(0, 0, -1).applyQuaternion(T.head.q)), k = 6 + Math.min(4, T.head.v.length() * 2);
      this.wait = 0.6;
      T.knock(main, "bump", 1, "spKick");
      return this.strike(T, now.b, look.map((c) => c * k), mates(), goal, fly);
    }
    both.forEach((h, k) => {
      if (!h.on || h.ui) return legs[k].reset();
      const go = legs[k].step(dt, T.dirToField(h.v), 2.6);
      // (a kick: your arm swung low and forward; not one lifted, or waved over your head)
      if (!go || T.flying || this.wait > 0 || h.p.y > T.head.p.y - 0.3 || Math.hypot(go[0], go[2]) < 2.2 || !onward(T, go, 0.15)) return;
      if (!(mine || kick || (s.ph === "play" && near < 1.5 && now.b[1] < 1.6))) return;
      if (s.o >= 0 && T.o.sideOf(s.o) === side && !mine) return;
      this.wait = 0.4;
      if (s.o >= 0 && !mine) return T.knock(h, "kick", 0.4, "spThud"), T.tell("stroke", [now.b[0], R, now.b[2]], go);
      T.knock(h, "kick", Math.min(1, Math.hypot(...go) / 8), "spKick");
      this.strike(T, [now.b[0], Math.max(R, now.b[1]), now.b[2]], go, mates(), goal, fly);
    });
  },
  strike(T, b, go, mates, goal, fly) {
    T.sent("stroke", b, go, 0, fly, T.o.rules.offStroke(b, go, mates, goal).v);
  },
};

export const HOW = {
  hoops: [["Your ball", "It bounces under your hand. Squeeze to hold it"], ["Shoot, or pass", "Throw it at the hoop, or at a mate, and let go"], ["Defend", "Reach for the ball. Both hands up: you jump"]],
  volley: [["Your hands", "Meet the ball: pass, set, then swing down hard"], ["To serve", "Squeeze your other hand, toss the ball up, hit it"], ["At the net", "Both hands up to block"]],
  football: [["Quarterback", "Squeeze for the snap, throw at a receiver, let go"], ["Run with it", "Push your free arm out: a stiff arm"], ["Defend", "Get your hands on whoever has the ball"]],
  hockey: [["Your stick", "The puck's on its blade. Swing it to pass or shoot"], ["Take the puck", "Put your blade on it"], ["Body check", "Push your other hand into them"]],
  soccer: [["To kick", "Swing an arm low: your leg swings with it"], ["Shoot, or pass", "Hard at the goal, or at a mate. Swing up: a lob"], ["Throw-in, header", "Squeeze, throw, let go. Your head meets a high ball"]],
};
/** What your arms do right now, short. */
export const SAY = {
  hoops: (s, i, side, of) => (s.ph === "ft" ? (s.ft === i ? "Squeeze, shoot, let go" : "") : s.ph === "inbound" ? (s.ib?.[0] === i ? "Throw it in to a mate" : "") : s.o === i ? "Squeeze, throw, let go" : s.o >= 0 && of(s.o) === side ? "Hold a hand up for the ball" : "Reach for the ball"),
  volley: (s, i, side) => (s.ph === "serve" ? (s.srv === side ? "Squeeze, toss it up, hit it" : "") : s.ts === side && s.n >= 2 ? "Swing down hard" : "Meet it with your hands"),
  football: (s, i, side) => (s.ph === "pre" ? (s.o === side ? "Squeeze for the snap" : "") : s.held === i ? "Throw at a receiver, let go" : s.held < 0 ? "Reach for the ball" : s.o !== side ? "Get your hands on them" : ""),
  hockey: (s, i, side, of) => (s.o === i ? "Swing your stick" : s.o >= 0 && of(s.o) === side ? "Hold a hand up for the puck" : "Put your blade on the puck"),
  soccer: (s, i, side, of) => (s.ph === "dead" && s.rs?.[0] === i ? (s.rs[3] === "throw" ? "Squeeze, throw, let go" : "Swing an arm low to kick") : s.o === i ? "Swing an arm low to kick" : s.o >= 0 && of(s.o) === side ? "Hold a hand up for the ball" : "Get to the ball"),
};
