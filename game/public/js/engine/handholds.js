// Climbing by hand, in VR: a hand that closes on a hold has it, and you go where that hand doesn't. Pull it down and up
// you go, hand over hand; pull hard and let go and you fly on, to catch the next one; open both and you fall till the rope
// has you. Pure (no three.js, no DOM): climbing/climber.js climbs its walls with it, the tests with arms of their own.
//
// It's all in the wall's own frame (engine/climbflow.js): a across, y up, w out from the wall's plane (`wall.out(a, y)` is
// the rock). A hand is where it is there now, and how far your arm alone took it since the last picture (da, dy, dw, m:
// the room coming along with you is no pull): { on, squeeze, ui, a, y, w, da, dy, dw }. `at` is where the middle of your
// room stands, y its floor; what step() answers is how far that moved, so the picture it's worked out in shows it.
//
//   const H = createHandholds();   const by = H.step(dt, [main, off], head, f, wall, { can, wind });   for (const e of H.take()) …
//
// `own`: your hands have you. Else your Sendling does (the stick's climbflow.js, a leap by button, the way over the top),
// and hangs on by itself till a hand takes a hold.
import { FLOW, leapTo, nearRock, regrab, stepGait } from "./climbflow.js";
import { pin, smooth } from "../helpers.js";

export const HAND = {
  reach: 0.36, far: 0.48, // m from your palm to a hold it takes; in the air, where there's no time to look
  deep: 0.45, // m your palm may be off the rock's face, in it or out from it
  early: 0.4, // s a hand that closed too soon still takes the first hold it comes to
  more: 1, soon: 0.5, hard: 1.7, // a hard pull takes you further than your arm went: this much of it on top, coming in between these m/s
  glide: 0.18, soft: 0.6, // s a pull runs on for once your arm's done, from this many m/s up (slower, you stop where it does)
  give: 0.07, // s your arms take to stop a fall
  off: 1.1, fling: 1.3, most: 6, // m/s you're going to fly as you let go; how much more that gives you; the fastest you leave at
  g: 9.81, rope: 3, fall: 9, // m/s²; m under where you were highest that it takes you; m/s
  face: 0.4, near: 0.6, // m your eyes stay off the rock (its holds stand out a good way), and about how far from it you hang
  lost: 0.5, // s a hand the headset has lost sight of still holds
  grip: { hang: 1 / 28, pull: 1 / 15, leap: 0.07, catch: 0.03, slip: 1 }, // a second by one hand, and of pulling with it; a leap; a catch; s spent arms still hold by one hand
};
const FOOT = FLOW.feet + 0.06, LOOK = 0.1; // the hips' height with your feet on the ground; s of a pull its throw is measured over
const BODY = [[0.12, HAND.face], [-0.2, HAND.face], [-0.6, 0.32], [-1, 0.24]]; // your eyes and what hangs under them: m over them, m it stays off the rock

/** The hold a hand could take: the nearest within r of it: { a, y, w, q, r, s (its own dice), d (m from it) } or null. */
export function holdBy(h, wall, r = HAND.reach) {
  const p = wall.hold(h.a, h.y, false);
  if (!p) return null;
  const d = Math.hypot((p.a - h.a) * wall.k(h.a, h.y), p.y - h.y), w = wall.out(p.a, p.y);
  return d <= r && Math.abs(h.w - w) <= HAND.deep ? { a: p.a, y: p.y, w, q: p.q ?? wall.grab(p.a, p.y), r: p.r, s: p.s, d } : null;
}

export function createHandholds() {
  const side = () => ({ hold: null, near: null, shut: false, shutT: 9, spent: false, lost: 0 });
  const past = []; // { t (s ago), va, vy }: how you've been going
  let ev = [], spot = null, still = 0, slip = 0, eyes = 0, stepT = 0, lately = 0, was = null;
  const H = {
    own: false, at: { a: 0, y: 0, w: 0 }, va: 0, vy: 0,
    pull: 0, // m/s your arm pulls down on a hold, whether it lifts you yet or not
    hands: [side(), side()], lead: 0,
    /** m your eyes are over your floor as you stand. */
    get eyes() { return eyes || 1.6; },
    get held() { return H.hands.filter((s) => s.hold).length; },
    /** What happened since you last asked: climbflow.js's events ("grab": a hand has a hold; "foot": a foot). */
    take() {
      const out = ev;
      ev = [];
      return out;
    },
    /** Where a climber is put (the start, a reload): your Sendling has you there. */
    put(f, wall) {
      Object.assign(H, { own: false, va: 0, vy: 0, at: { a: f.a, y: f.y - FOOT, w: wall.out(f.a, f.y) + HAND.near }, hands: [side(), side()] });
      (past.length = 0), (ev = []), (spot = was = null), (eyes = 0);
    },
    /** Everything out of your hands: nothing's taken again before they've opened. (va, vy): off you go with that. */
    drop(va = 0, vy = 0) {
      for (const s of H.hands) (s.hold = null), (s.spent = true);
      Object.assign(H, { va, vy }), (past.length = 0), (spot = null);
    },
    /** Your Sendling does the rest by itself (over the top). */
    done() { H.drop(), (H.own = false), (was = null); },
    /** The stick, or the button that leaps: your Sendling climbs on by itself, from here. */
    give(f, wall) {
      if (!H.own) return;
      const { va, vy } = H, air = f.phase === "leap" || f.phase === "fall";
      H.done();
      if (air) Object.assign(f, { phase: "fall", va, vy, leap: null });
      else if (f.phase !== "mantle" && f.phase !== "top") regrab(f, wall, { a: f.a, y: Math.max(FOOT, f.y) });
    },
    step,
  };

  function let_(i, f, wall) {
    H.hands[i].hold = null;
    const o = 1 - i;
    if (H.hands[o].hold) return void (H.lead = o);
    // nothing holds you now: off you go, as fast as that pull had you going
    const best = past.filter((r) => r.t <= LOOK).sort((p, q) => Math.hypot(q.va, q.vy) - Math.hypot(p.va, p.vy)).slice(0, 3), n = best.length || 1;
    let va = best.reduce((s, r) => s + r.va, 0) / n, vy = best.reduce((s, r) => s + r.vy, 0) / n;
    const v = Math.hypot(va, vy), go = v > HAND.off && !f.tired, k = go ? Math.min(HAND.fling, HAND.most / v) : 1;
    (H.va = va * k), (H.vy = vy * k), (f.top = f.y), (past.length = 0);
    if (go && vy > -0.3) {
      f.leaps++;
      f.grip = Math.max(0, f.grip - HAND.grip.leap);
      phase(f, "leap"), ev.push("leap");
    } else if (H.at.y > wall.floor(f.a, f.y) + 0.02) phase(f, "fall");
  }
  function hold(i, h, f, hit) {
    const s = H.hands[i], air = H.own && (f.phase === "leap" || f.phase === "fall"), hang = H.own ? f.phase === "hang" : false;
    Object.assign(s, { hold: hit, near: null });
    H.lead = lately = i;
    if (!H.own) (H.own = true), (past.length = 0);
    if (air) f.grip = Math.max(0.02, f.grip - HAND.grip.catch * Math.min(2, Math.hypot(H.va, H.vy) / 2));
    if (air && f.phase === "leap") f.flow = Math.min(1, f.flow + FLOW.flow.leap);
    // (your arms give a little: a flight runs out in them, and a fall)
    if (air) H.vy = Math.max(-3, H.vy);
    else H.va = H.vy = 0;
    (spot = null), (slip = 0);
    if (f.phase !== "on") phase(f, "on");
    ev.push(air && !hang ? "catch" : "grab");
  }
  const phase = (f, p) => { if (f.phase !== p) (f.phase = p), (f.t = 0), (f.leap = p === "leap" ? { T: FLOW.leap.tMax } : null); };

  /**
   * One picture. head: { a, y, w }, your eyes there; can: the race is on (before it a hand may take a hold, but you stay
   * down); wind: −1 … 1, across. Answers how far your room moved: { x (m across), y, w }, the same object each time.
   */
  const by = { x: 0, y: 0, w: 0 };
  function step(dt, two, head, f, wall, { can = true, wind = 0 } = {}) {
    by.x = by.y = by.w = H.pull = 0;
    if (!(dt > 0) || f.phase === "top") return by;
    if (f.phase === "mantle") return follow(dt, head, f, wall); // (over the edge, and your eyes with it)
    const k = wall.k(f.a, f.y), floor = wall.floor(f.a, f.y), up = head.y - H.at.y;
    // (how tall you stand: as you do on the ground, and never less for a crouch)
    if (!eyes || (!H.held && H.at.y <= floor + 0.01)) eyes = pin(eyes ? eyes + (up - eyes) * Math.min(1, dt * (up > eyes ? 4 : 0.3)) : up, 0.9, 2.2);
    const flying = H.own && (f.phase === "leap" || f.phase === "fall");
    // --- what each hand has
    let fresh = false;
    for (let i = 0; i < 2; i++) {
      const h = two[i], s = H.hands[i];
      if (!h?.on) {
        s.near = null;
        if (s.hold && (s.lost += dt) > HAND.lost) let_(i, f, wall);
        continue;
      }
      s.lost = 0;
      const shut = Boolean(h.squeeze) && !(h.ui && !s.hold);
      if (!shut) s.spent = false;
      s.shutT = shut ? (s.shut ? s.shutT + dt : 0) : 9;
      s.shut = shut;
      if (s.hold) {
        if (!shut) let_(i, f, wall);
        continue;
      }
      s.near = s.spent ? null : holdBy(h, wall, flying ? HAND.far : HAND.reach);
      if (s.near && shut && (flying || s.shutT <= HAND.early)) hold(i, h, f, s.near), (fresh = true);
    }
    if (!H.own) return follow(dt, head, f, wall);
    f.t += dt;
    const held = H.held;
    for (let i = 0; i < 2; i++) if (H.hands[i].hold && two[i]?.on && !(fresh && i === lately)) H.pull = Math.max(H.pull, -two[i].dy / dt);
    let da = 0, dy = 0, dw = 0;
    if (held) {
      // your own arm, the other way round. Two hands: the last one that took a hold, unless the other pulls harder
      const o = 1 - H.lead, vy = (i) => (two[i]?.on ? two[i].dy / dt : 0);
      if (!H.hands[H.lead].hold || (H.hands[o].hold && vy(o) < Math.min(-0.35, vy(H.lead) - 0.3))) H.lead = o;
      const h = two[H.lead];
      // (how it came to a hold it's only just taken is no pull on it)
      if (h?.on && can && !(fresh && H.lead === lately)) {
        const v = Math.hypot(h.da, h.dy) / dt, up = -h.dy > -0.7 * Math.abs(h.da);
        const more = up ? HAND.more * (1 + FLOW.flow.bonus * f.flow) * (f.tired ? 0 : smooth(HAND.soon, HAND.hard, v)) : 0;
        (da = -h.da * (1 + more)), (dy = -h.dy * (1 + more)), (dw = -h.dw);
      }
      // a pull runs on a little, and a catch gives: you've a weight of your own
      const e = Math.exp(-dt / (H.vy < 0 ? HAND.give : HAND.glide)), gy = H.vy * e, ga = H.va * e;
      if (Math.hypot(ga, gy) > HAND.soft && (gy < 0 ? dy > gy * dt : dy < gy * dt && dy > -0.3 * dt)) (dy = gy * dt), Math.abs(ga * dt) > Math.abs(da) && (da = ga * dt);
      (H.va = da / dt), (H.vy = dy / dt);
      for (const r of past) r.t += dt;
      past.push({ t: 0, va: da / dt, vy: dy / dt });
      while (past[0].t > LOOK * 1.5) past.shift();
    } else if (f.phase === "hang") {
      // on the rope, swung in to where there's rock: it waits for your hands
      spot ??= nearRock(wall, f.a, f.y) ?? { a: f.a, y: f.y };
      const e = Math.min(1, dt * 3.5);
      (da = (spot.a - f.a) * k * e), (dy = (spot.y - f.y) * e);
    } else if (f.phase !== "on") {
      H.vy = Math.max(-HAND.fall, H.vy - HAND.g * (wall.g ?? 1) * dt);
      H.va += (5 * wind - 0.4 * H.va) * dt;
      (da = H.va * dt), (dy = H.vy * dt);
      if (f.phase === "leap" && H.vy < 0) phase(f, "fall");
    }
    // --- where that leaves you: never under the ground, never off the wall's ends
    const across = pin(f.a + da / k, -wall.half + 0.3, wall.half - 0.3);
    (da = (across - f.a) * k), (dy = Math.max(floor - H.at.y, dy));
    const down = H.at.y + dy <= floor + 1e-4;
    if (down && !held && f.phase !== "on") phase(f, "on"), (H.va = H.vy = 0), ev.push("foot");
    else if (!down && !held && f.phase === "on") phase(f, "fall"), (f.top = f.y);
    off(dt, head, da, dy, dw, wall, held ? 0.6 : 1.4);
    // --- your Sendling there, for everyone else and for whatever comes down the wall
    const y = Math.max(FOOT, head.y + by.y - (H.eyes - FOOT)), e = Math.min(1, dt * 15);
    (f.a = across), (f.va += (da / dt - f.va) * e), (f.vy += (dy / dt - f.vy) * e), (f.climbed += Math.max(0, dy)), (f.y = y);
    f.top = held || f.phase === "on" ? y : Math.max(f.top, y);
    if (f.phase === "fall" && f.top - y > HAND.rope) phase(f, "hang"), (H.va = H.vy = 0), ev.push("caught");
    f.target = f.phase === "on" && !f.tired && held ? leapTo(f, 0, 1, wall) : null;
    f.blocked = 0;
    arms(dt, f, wall, held, Math.hypot(da, dy) / dt, down);
    if (stepGait(f.gait, dt, f.a, f.y, f.va, f.vy, wall, { free: f.phase !== "on" }) && held && (stepT += 1) % 2) ev.push("foot");
    return by;
  }
  /** Your room moves by (da, dy, dw) m, and stays clear of the rock: `at` and `by` have it. in_: m/s it comes in to where you'd hang. */
  function off(dt, head, da, dy, dw, wall, in_) {
    const a = head.a + da / wall.k(head.a, head.y), y = head.y + dy;
    let need = -Infinity;
    for (const [h, m] of BODY) if (y + h > 0) need = Math.max(need, wall.out(a, Math.min(wall.H - 0.05, y + h)) + m);
    const w = head.w + dw, want = need + HAND.near - HAND.face;
    if (w < need) dw += Math.min(need - w, 9 * dt);
    else if (w > want) dw -= Math.min(w - want, in_ * dt);
    (by.x = da), (by.y = dy), (by.w = dw);
    (H.at.a += da / wall.k(head.a, head.y)), (H.at.y += dy), (H.at.w += dw);
  }
  /** Your Sendling climbs by itself: your room goes where it does. */
  function follow(dt, head, f, wall) {
    // (as it goes, and what's left between you, eased: you may have leaned a way off)
    const go = was && was.f === f && Math.hypot(f.a - was.a, f.y - was.y) < 2 ? was : { a: f.a, y: f.y }, k = wall.k(f.a, f.y), e = Math.min(1, dt * 3);
    let da = (f.a - go.a) * k, dy = f.y - go.y;
    (da += (f.a - H.at.a - da / k) * k * e), (dy += (f.y - FOOT - H.at.y - dy) * e);
    was = { f, a: f.a, y: f.y };
    off(dt, head, da, dy, 0, wall, 1.4);
    return by;
  }
  /** What's left in your arms: one hand spends it, two bring it back, and the ground. */
  function arms(dt, f, wall, held, v, down) {
    const G = HAND.grip, hard = 1 + Math.max(0, wall.steep(f.a, f.y) - 88) * 0.018, q = Math.max(0.35, ...H.hands.map((s) => s.hold?.q ?? 0));
    const rest = (down || held === 2 || f.phase === "hang") && v < 0.6;
    if (rest) f.grip = Math.min(1, f.grip + (FLOW.grip.rest * dt * (0.45 + 0.55 * (down ? 1 : q))) / hard);
    else if (held) f.grip -= dt * (1.75 - q) * hard * hard * (held === 1 ? G.hang + G.pull * Math.min(1, v / 2) : G.pull * 0.5 * Math.min(1, v / 2));
    still = v > 0.25 ? 0 : still + dt;
    f.flow = pin(f.flow + (v > 0.25 ? FLOW.flow.gain : still > 0.8 ? -0.25 : 0) * dt, 0, 1);
    if (!f.tired && f.grip <= 0) (f.tired = true), (f.flow = 0), (slip = 0), ev.push("tired");
    else if (f.tired && f.grip >= FLOW.grip.back) (f.tired = false), ev.push("fresh");
    f.grip = Math.max(0, f.grip);
    // spent, and by one hand: it opens
    slip = f.tired && held === 1 && !down ? slip + dt : 0;
    if (slip > G.slip) H.drop(), phase(f, "fall"), (f.top = f.y), ev.push("slip");
  }
  return H;
}
