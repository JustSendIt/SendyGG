// How an item runs once it's out of a Send Block (UNIVERSE.md §4 "Send Blocks"). Pure: no three.js, no DOM.
//
// It hops out of the block and down onto the ground, runs round the block in a circle for `RUN.dodge` seconds and keeps
// away from you: it turns back when you're ahead of it, speeds up when you're near, and springs over to the far side
// when you're about to touch it. In those seconds only nitro catches it. Then it's out of breath: it stops where it is
// and a touch picks it up.
//
// It only ever stands on ground proved safe before it lands: `groundAround` walks out from under the block along 48
// spokes, and a spoke ends at the first step that is over water, off the island, in a wall or up a ledge (the caller's
// `probe` says). Every spoke starts under the block, where the player who hit it stands, so wherever the item is there
// is a clear way to it.
const TAU = Math.PI * 2;
export const RUN = {
  dodge: 3, // s it runs from you
  stay: 24, // s it waits, out of breath, before it goes home
  pop: 0.6, // s from the block to the ground
  spokes: 48,
  step: 0.4, // m between the points tried along a spoke
  rMin: 1.9, // m from the block: the inside of its circle…
  rMid: 3, // …where it likes to run…
  rMax: 4.4, // …and the outside
  speed: 6.8, // m/s round the circle: about one lap in its three seconds
  flee: 9.8, // m/s with you near (your run is 8.8, nitro 14)
  near: 3.6, // m: you're near
  juke: 1.5, // m: about to be touched, it springs across to the far side
  jukeS: 0.42,
  jukeCool: 0.35,
  touch: 1.15, // m: a touch picks it up once it's out of breath
  nitro: 1.9, // m: with nitro burning, while it runs
  up: 1.9, // m: the most your feet may be over (or under) it to touch it
};
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

/** Where an item may run round (x, z): { x, z, reach: m along each spoke }. probe(x, z) → the ground's height there, or null. */
export function groundAround(probe, x, z, R = RUN) {
  const reach = new Array(R.spokes).fill(0), y0 = probe(x, z);
  for (let i = 0; i < R.spokes; i++) {
    const a = (i / R.spokes) * TAU, sx = Math.sin(a), cz = Math.cos(a);
    let was = y0;
    for (let r = R.step; r <= R.rMax + 1e-6; r += R.step) {
      const y = probe(x + sx * r, z + cz * r);
      if (y == null || (was != null && Math.abs(y - was) > 0.4)) break;
      was = y;
      reach[i] = r;
    }
  }
  return { x, z, y: y0, reach };
}
/** How far out it may stand at angle a (the shorter of the two spokes either side). */
export function reachAt(G, a) {
  const n = G.reach.length, f = (((a / TAU) % 1) + 1) % 1 * n, i = Math.floor(f) % n;
  return Math.min(G.reach[i], G.reach[(i + 1) % n]);
}
const open = (G, a, R) => reachAt(G, a) >= R.rMin;
/** The share of the circle it can run (0 to 1). */
export const openShare = (G, R = RUN) => G.reach.filter((_, i) => open(G, ((i + 0.5) / G.reach.length) * TAU, R)).length / G.reach.length;

/** An item out of the block whose underside is at `top`, away from you (`you`: { x, z }). */
export function createRunner(G, { top = 2.5, you = null, dir = 1 } = {}, R = RUN) {
  const s = { x: G.x, z: G.z, h: top, a: 0, r: R.rMid, yaw: 0, phase: "pop", t: 0, ran: 0, v: 0, dir, stuck: false, jump: null, cool: 0, turn: 0 };
  /** The open angle furthest from (x, z), or null (nowhere to run at all: it hops on the spot under its block). */
  function far(x, z) {
    let best = null, bd = -1;
    for (let i = 0; i < R.spokes; i++) {
      const a = ((i + 0.5) / R.spokes) * TAU;
      if (!open(G, a, R)) continue;
      const r = Math.min(R.rMid, reachAt(G, a)), d = Math.hypot(G.x + Math.sin(a) * r - x, G.z + Math.cos(a) * r - z);
      if (d > bd) (bd = d), (best = a);
    }
    return best;
  }
  const put = () => ((s.x = G.x + Math.sin(s.a) * s.r), (s.z = G.z + Math.cos(s.a) * s.r));
  function leap(a, secs, h) {
    s.jump = { x0: s.x, z0: s.z, h0: s.h, a, r: Math.min(R.rMid, reachAt(G, a)), t: 0, secs, h };
  }
  const first = far(you?.x ?? G.x, you?.z ?? G.z);
  s.stuck = first === null;
  if (s.stuck) s.r = 0;
  leap(first ?? 0, R.pop, 0.7);
  if (s.stuck) s.jump.r = 0;

  /** One step; p: you, { x, z, up (m your feet are over its ground), nitro }. → null | "land" | "juke" | "turn" | "tired" | "caught" | "gone" */
  function step(dt, p) {
    if (s.phase === "caught" || s.phase === "gone") return null;
    s.t += dt;
    s.cool = Math.max(0, s.cool - dt);
    s.turn = Math.max(0, s.turn - dt);
    let said = null;
    const px = s.x, pz = s.z, running = s.phase === "run";
    if (running) s.ran += dt;
    if (s.jump) {
      const j = s.jump, k = Math.min(1, (j.t += dt) / j.secs), x1 = G.x + Math.sin(j.a) * j.r, z1 = G.z + Math.cos(j.a) * j.r;
      s.x = j.x0 + (x1 - j.x0) * k;
      s.z = j.z0 + (z1 - j.z0) * k;
      s.h = j.h0 * (1 - k) + Math.sin(k * Math.PI) * j.h;
      if (k >= 1) {
        (s.a = j.a), (s.r = j.r), (s.h = 0), (s.jump = null), (s.cool = R.jukeCool);
        if (s.phase === "pop") (s.phase = "run"), (said = "land");
      }
    } else if (running && !s.stuck) {
      const d = Math.hypot(p.x - s.x, p.z - s.z), near = d < R.near;
      const pa = Math.atan2(p.x - G.x, p.z - G.z), gap = wrap(s.a - pa), pr = Math.hypot(p.x - G.x, p.z - G.z);
      if (d < R.juke && !p.nitro && s.cool <= 0) {
        const a = far(p.x, p.z);
        if (a !== null) leap(a, R.jukeS, 1.15), (said = "juke");
      } else {
        if (near && pr > 0.8 && s.dir * gap < 0 && Math.abs(gap) < 2.2 && s.turn <= 0) (s.dir = Math.sign(gap) || 1), (s.turn = 0.4), (said = "turn");
        const v = near ? R.flee : R.speed;
        s.v += (v - s.v) * Math.min(1, dt * 9);
        let a = s.a + (s.dir * s.v * dt) / Math.max(R.rMin, s.r);
        if (!open(G, a, R)) (s.dir = -s.dir), (a = s.a), (s.turn = 0.5), (said = said ?? "turn");
        s.a = a;
        const want = near ? (pr > s.r ? R.rMin : R.rMax) : R.rMid;
        s.r += Math.max(-3 * dt, Math.min(3 * dt, want - s.r));
        s.r = Math.max(R.rMin, Math.min(s.r, reachAt(G, s.a)));
        put();
      }
    }
    const mx = s.x - px, mz = s.z - pz;
    if (Math.hypot(mx, mz) > 1e-4) {
      const w = wrap(Math.atan2(mx, mz) - s.yaw);
      s.yaw = wrap(s.yaw + w * Math.min(1, dt * 14));
    } else if (s.phase === "tired") s.yaw = wrap(s.yaw + wrap(Math.atan2(p.x - s.x, p.z - s.z) - s.yaw) * Math.min(1, dt * 5));
    if (dt > 0) s.speed = Math.hypot(mx, mz) / dt;
    if (s.phase === "pop") return said;
    const d = Math.hypot(p.x - s.x, p.z - s.z), level = Math.abs(p.up ?? 0) < R.up;
    if (level && ((s.phase === "run" && p.nitro && d < R.nitro) || (s.phase === "tired" && d < R.touch))) return (s.phase = "caught"), "caught";
    if (s.phase === "run" && s.ran >= R.dodge && !s.jump) return (s.phase = "tired"), (s.t = 0), "tired";
    if (s.phase === "tired" && s.t >= R.stay) return (s.phase = "gone"), "gone";
    return said;
  }
  return { s, step, ground: G };
}
