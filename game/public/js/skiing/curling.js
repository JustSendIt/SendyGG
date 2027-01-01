// Send Skiing's curling (UNIVERSE.md §4 "Send Skiing"), as pure maths (no three.js, no DOM): the sheet, a stone's slide,
// its curl, the sweeping, stones knocking each other about, the count at the end, and the game itself (whose stone it
// is, the clock on each throw). The server plays every stone (game/meta/skiing.mjs); the page (skiing/main.js) shows
// what the server says; the NPCs pick their throws with the same sums (bestThrow); node tests use them too.
//
// The sheet runs down +z from the hack: the hog line a stone is let go at, the far hog line it must cross to stay in
// play, the house (four rings round the button) and the back line behind it. A stone slows on the ice, faster as it
// dies; turned as it's let go, it curls that way, more the slower it goes. Sweeping in front of it warms the ice: it
// runs further and curls less. Stones are all one weight: one that hits another gives it what it had along the line
// between them. A stone that touches a side line or crosses the back line is out; so is one short of the far hog line
// that touched nothing.
//
// Four a side, as the real game is played: a lead, a second, a third and a skip, two stones each, the sides in turn:
// sixteen stones an end. One side throws, two of its four sweep and its skip holds the broom in the house; then the
// other side does. The end counts the real way (`endOf`): the side with the stone nearest the button gets a point for
// every stone of its own that's nearer than the other side's best. A stone's `owner` is its side (0 green, 1 white),
// `by` whoever threw it.
import { clamp } from "../helpers.js";

/**
 * The sheet (m; x across from its middle line, z down it from the hack: a real one's lines, a house at each end) and a stone. `r`: a stone's radius. `slow`,
 * `die`: m/s² the ice takes off, and how much more as the stone dies (this ice is quicker to stop a stone than a real
 * sheet, so an end isn't a long wait). `curl`: m/s² across, at a crawl; `sweep`: what sweeping leaves of the ice's
 * drag and of the curl. `bounce`: what a knock keeps. `v`: the lightest and the heaviest throw. `aim`: how far either
 * side of the middle the broom can be set, at the tee. `rest`: m/s under which a stone has stopped. `maxS`: no end
 * runs longer. `deliverMs`: from the hack to letting go at the hog line. `aimMs`: the clock on a throw; `npcMs`: an
 * NPC's. `each`: stones a player.
 */
export const SHEET = {
  half: 2.375, hack: 0, nearBack: 1.829, nearTee: 3.658, hog: 10.06, farHog: 32.01, tee: 38.41, back: 40.24, house: 1.829, rings: [0.152, 0.61, 1.219, 1.829], r: 0.145, len: 42,
  slow: 0.4, die: 0.12, curl: 0.115, sweep: { slow: 0.84, curl: 0.5 }, bounce: 0.92, v: [3.9, 7.4], aim: 1.9, rest: 0.04, maxS: 24,
  deliverMs: 1300, aimMs: 15000, npcMs: 1700, restMs: 900, each: 2,
  hand: { v: 0.011, aim: 0.05 }, // no throw leaves a hand quite as it was meant: the weight (× 1 ± this) and the line (± m), at most
};
/** The weight that stops a stone on the tee line, thrown down the middle (found once: the ice's own sums). */
export const TEE_WEIGHT = (() => {
  let lo = SHEET.v[0], hi = SHEET.v[1];
  for (let k = 0; k < 30; k++) {
    const v = (lo + hi) / 2, s = { x: 0, z: SHEET.hog, vx: 0, vz: v, turn: 0, moving: true, out: false, hit: true };
    for (let t = 0; t < 60 && s.moving; t += 1 / 60) stepStones([s], 1 / 60);
    if (s.z < SHEET.tee) lo = v;
    else hi = v;
  }
  return Math.round(((lo + hi) / 2) * 1000) / 1000;
})();
/** A thrown stone: from the hog line's middle toward the broom (x at the tee line), at `v` m/s, turned `turn` (+1: it curls to the right going down the sheet, toward −x; −1: left). */
export function throwStone(owner, { aim = 0, v = TEE_WEIGHT, turn = 1 } = {}, k = 0) {
  const ax = clamp(Number(aim) || 0, -SHEET.aim, SHEET.aim), sp = clamp(Number(v) || TEE_WEIGHT, SHEET.v[0], SHEET.v[1]), dz = SHEET.tee - SHEET.hog, n = Math.hypot(ax, dz);
  return { k, owner, x: 0, z: SHEET.hog, vx: (ax / n) * sp, vz: (dz / n) * sp, turn: turn < 0 ? -1 : 1, moving: true, out: false, hit: false, swept: false };
}
/**
 * One step of every stone on the sheet (dt s; `sweep`: the stones marked `swept` are being swept). Back: events
 * ({ type: "knock", a, b, v }, { type: "out", k, why }, { type: "rest" } once nothing moves).
 */
export function stepStones(stones, dt, sweep = false, evs = []) {
  for (const s of stones) {
    if (s.out || !s.moving) continue;
    const v = Math.hypot(s.vx, s.vz);
    if (v < SHEET.rest) {
      (s.vx = s.vz = 0), (s.moving = false);
      continue;
    }
    const swept = sweep && s.swept && !s.hit, slow = (SHEET.slow + SHEET.die / (1 + v)) * (swept ? SHEET.sweep.slow : 1), curl = (SHEET.curl / (0.6 + v)) * (swept ? SHEET.sweep.curl : 1) * (s.turn ?? 0);
    const tx = s.vx / v, tz = s.vz / v, nv = Math.max(0, v - slow * dt);
    // (the curl: across the way it goes; a + turn bends it toward −x going down the sheet)
    (s.vx = tx * nv - tz * curl * dt), (s.vz = tz * nv + tx * curl * dt);
    (s.x += s.vx * dt), (s.z += s.vz * dt);
  }
  // knocks: two stones touching and closing swap what they have along the line between them
  for (let i = 0; i < stones.length; i++) {
    const a = stones[i];
    if (a.out) continue;
    for (let j = i + 1; j < stones.length; j++) {
      const b = stones[j];
      if (b.out || (!a.moving && !b.moving)) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= 2 * SHEET.r || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d, rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz, push = (2 * SHEET.r - d) / 2;
      (a.x -= nx * push), (a.z -= nz * push), (b.x += nx * push), (b.z += nz * push); // (apart again, each half the overlap)
      if (rel <= 0) continue;
      const j2 = (rel * (1 + SHEET.bounce)) / 2;
      (a.vx -= nx * j2), (a.vz -= nz * j2), (b.vx += nx * j2), (b.vz += nz * j2);
      (a.moving = b.moving = true), (a.hit = b.hit = true), (a.turn = (a.turn ?? 0) * 0.5), (b.turn = (b.turn ?? 0) * 0.5);
      evs.push({ type: "knock", a: a.k, b: b.k, v: rel });
    }
  }
  // out: a side line touched, the back line crossed
  for (const s of stones) {
    if (s.out) continue;
    if (Math.abs(s.x) > SHEET.half - SHEET.r) (s.out = true), (s.moving = false), evs.push({ type: "out", k: s.k, why: "side" });
    else if (s.z > SHEET.back + SHEET.r) (s.out = true), (s.moving = false), evs.push({ type: "out", k: s.k, why: "back" });
  }
  if (!stones.some((s) => s.moving && !s.out)) {
    // at rest: a stone short of the far hog line that touched nothing is out
    for (const s of stones) if (!s.out && !s.hit && s.z < SHEET.farHog + SHEET.r) (s.out = true), evs.push({ type: "out", k: s.k, why: "hog" });
    evs.push({ type: "rest" });
  }
  return evs;
}
/** Plays the stones on until they rest (at most SHEET.maxS s), sweeping the thrown one while `sweepWhile(stone, t)` says so. Back: the events. */
export function runStones(stones, sweepWhile = null, step = 1 / 60) {
  const evs = [], thrown = stones.find((s) => s.moving && !s.hit) ?? null;
  for (let t = 0; t < SHEET.maxS; t += step) {
    const sw = Boolean(sweepWhile && thrown && !thrown.hit && sweepWhile(thrown, t));
    if (thrown) thrown.swept = sw;
    stepStones(stones, step, sw, evs);
    if (evs.length && evs.at(-1).type === "rest") return evs;
  }
  for (const s of stones) (s.moving = false), (s.vx = s.vz = 0); // (the clock's out: where they are is where they lie)
  evs.push({ type: "rest" });
  return evs;
}
/** How much further a stone going v m/s runs before the ice stops it (m, not swept). */
export function runOut(v) {
  let d = 0;
  for (; v > SHEET.rest; v -= (SHEET.slow + SHEET.die / (1 + v)) / 30) d += v / 30;
  return d;
}
/** A stone's distance from the button (m, to its middle), and whether it's in the house (any of it over the outer ring). */
export const fromButton = (s) => Math.hypot(s.x, s.z - SHEET.tee);
export const inHouse = (s) => !s.out && fromButton(s) <= SHEET.house + SHEET.r;
/** A stone's score: the centimetres it lies inside the house's edge (a stone on the button the most), 0 out of the house. */
export const stoneScore = (s) => (inHouse(s) ? Math.max(1, Math.round((SHEET.house + SHEET.r - fromButton(s)) * 100)) : 0);
/** A side's four, and what the sides are called (their stones' handles: `tone`). */
export const TEAM = 4;
export const SIDES = [{ name: "Green", tone: "#9ee81f" }, { name: "White", tone: "#f4f6f0" }];
/** The end as the stones lie: { side (the one that scores; null: nobody), n (its points), d (m: its best stone from the button) }. */
export function endOf(stones) {
  const near = [0, 1].map((side) => stones.filter((s) => s.owner === side && inHouse(s)).map(fromButton).sort((a, b) => a - b)), [a = Infinity, b = Infinity] = near.map((l) => l[0]);
  if (a === b) return { side: null, n: 0, d: null };
  const side = a < b ? 0 : 1;
  return { side, n: near[side].filter((d) => d < Math.max(a, b)).length, d: Math.round(near[side][0] * 100) / 100 };
}
/** One owner's count: their best stone's score, its distance from the button (m), and how many they have in the house. */
export function scoreOf(stones, owner, key = "owner") {
  let best = 0, d = null, n = 0;
  for (const s of stones) {
    if (s[key] !== owner || !inHouse(s)) continue;
    n++;
    const sc = stoneScore(s);
    if (sc > best) (best = sc), (d = fromButton(s));
  }
  return { score: best, d: d == null ? null : Math.round(d * 100) / 100, n };
}
/** How rough each level's hand is (bestThrow). */
export const CURL_LEVELS = { easy: 0.9, normal: 0.42, hard: 0.08 };
/**
 * The throw a careful hand would make now, for `owner`, with the stones as they lie: tries the brooms, the weights and
 * both turns, plays each to rest, and keeps the one that leaves `owner` (a side) the best end: its points, or the other
 * side's taken off, and how near its best stone lies. `rough`: 0 a master's … 1 a beginner's (fewer tries, and what it throws is off
 * by more, and nobody sweeps it). `rnd`: its dice. Back: { aim, v, turn, rest: { x, z } (where the stone was meant to
 * lie: sweep it there), sweeps }.
 */
export function bestThrow(stones, owner, rough = 0, rnd = Math.random) {
  const lie = stones.filter((s) => !s.out).map((s) => ({ ...s, moving: false, vx: 0, vz: 0, swept: false }));
  const T = TEE_WEIGHT, aims = rough > 0.6 ? [-0.8, 0, 0.8] : [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], vs = rough > 0.6 ? [T * 0.99, T * 1.02, T * 1.3] : [T * 0.97, T * 0.99, T * 1.01, T * 1.03, T * 1.06, T * 1.25, T * 1.45];
  let best = null;
  const tryIt = (aim, v, turn) => {
    const all = lie.map((s) => ({ ...s })), mine = throwStone(owner, { aim, v, turn }, 999);
    all.push(mine);
    runStones(all, null, 1 / 30);
    let other = 0;
    for (const s of all) if (s.owner !== owner) other = Math.max(other, stoneScore(s));
    const end = endOf(all), val = scoreOf(all, owner).score - other * 0.4 + (end.side === owner ? end.n : -end.n) * 40;
    if (!best || val > best.val) best = { val, aim, v, turn, rest: { x: mine.x, z: mine.out ? SHEET.tee : mine.z } };
  };
  for (const turn of rough > 0.6 ? [1] : [1, -1]) for (const aim of aims) for (const v of vs) tryIt(aim, v, turn);
  // (a master looks again, closer, round the best of those)
  if (rough < 0.3) {
    const b = { ...best };
    for (const da of [-0.33, -0.17, 0, 0.17, 0.33]) for (const dv of [0.994, 1, 1.006]) if (da || dv !== 1) tryIt(b.aim + da, b.v * dv, b.turn);
  }
  // a hand's own error: the broom missed by a little, the weight a little off (a careful hand throws a touch light: there's the sweeping)
  const e = 0.03 + rough * 0.42, sweeps = rough <= 0.6;
  return { aim: clamp(best.aim + (rnd() - 0.5) * 2 * e, -SHEET.aim, SHEET.aim), v: clamp(best.v * (1 - (sweeps ? e * 0.03 : 0) + (rnd() - 0.5) * 2 * e * (sweeps ? 0.075 : 0.13)), SHEET.v[0], SHEET.v[1]), turn: best.turn, rest: best.rest, sweeps };
}
/** Whether a careful sweeper would sweep stone s now, to bring it to `rest`: it looks like stopping short of it. */
export const wouldSweep = (s, plan) => Boolean(plan.sweeps) && !s.hit && s.moving && s.z + runOut(Math.hypot(s.vx, s.vz)) < plan.rest.z - 0.25;

/**
 * A game: `sides` are the two fours, each [{ id, npc }] from its lead to its skip; they throw in turn, `first` before the
 * other. A side's players take its stones two each, in their order; its computer players throw only where it has nobody
 * else (one player alone throws all eight). State: { stones, sides, first, n (throws made), of, phase ("aim": the thrower
 * has the clock; "deliver": out of the hack; "slide"; "lie": at rest, a breath; "done"), side (whose stone it is), by (who
 * throws it), auto (the server throws it), at (ms the phase began), sweep, brooms (who sweeps), plan (a computer player's) }.
 */
export function createGame(sides, t = 0, { first = 0 } = {}) {
  const G = { stones: [], sides, first, n: 0, of: 2 * TEAM * SHEET.each, phase: "aim", side: first, by: null, auto: false, at: t, sweep: false, brooms: [], plan: null, k: 0 };
  return handOn(G, () => false), G;
}
/** Who throws stone n (`gone(id)`: a player who isn't there), and whether the server throws it for them: { by, auto }. */
export function throwerOf(G, n, gone = () => false) {
  const four = G.sides[(G.first + n) % 2], here = four.filter((p) => !p.npc && !gone(p.id)), bots = four.filter((p) => p.npc), from = here.length ? here : bots.length ? bots : four;
  return { by: from[(n >> 2) % from.length]?.id ?? null, auto: !here.length };
}
/** Gives the stone to whoever's turn it is on its side. */
const handOn = (G, gone) => Object.assign(G, throwerOf(G, G.n, gone), { plan: null });
/**
 * A throw as it leaves a real hand: a little off the weight and the line it was meant to have (rnd: 0 to 1; the middle
 * likelier than the ends). Sweeping is how a light one is brought home.
 */
export function handThrow({ aim = 0, v = TEE_WEIGHT, turn = 1 } = {}, rnd = Math.random) {
  const off = () => rnd() + rnd() - 1;
  return { aim: aim + SHEET.hand.aim * off(), v: v * (1 + SHEET.hand.v * off()), turn };
}
/** The thrower's stone goes: params as throwStone's. False if it isn't theirs to throw now. */
export function gameThrow(G, owner, params, t) {
  if (G.phase !== "aim" || G.by !== owner) return false;
  G.thrown = { ...throwStone(G.side, params, ++G.k), by: owner };
  (G.phase = "deliver"), (G.at = t), (G.sweep = false), (G.brooms = []);
  return true;
}
/** Somebody on the throwing side sweeps, or stops: only their side's stone, only while it slides (swept while anybody does). */
export function gameSweep(G, who, on) {
  if (G.phase !== "slide" || !G.sides[G.side].some((p) => p.id === who)) return false;
  G.brooms = [...(G.brooms ?? []).filter((id) => id !== who), ...(on ? [who] : [])];
  G.sweep = G.brooms.length > 0;
  return true;
}
/**
 * The game's clock to t (ms): `skip(id)` says a player has gone (the next on their side has the stone, or the server);
 * `late(id)` a throw for a player whose clock ran out ({ aim, v, turn }). Back: events ({ type: "thrown" | "go" | "knock" |
 * "out" | "rest" | "turn" | "done", … }).
 */
export function gameStep(G, t, { skip = () => false, late = () => ({}), aimMs = () => SHEET.aimMs, step = 1 / 60 } = {}) {
  const evs = [];
  for (let guard = 0; guard < 40; guard++) {
    if (G.phase === "done") break;
    if (G.phase === "aim") {
      if (!G.auto && skip(G.by)) handOn(G, skip), (G.at = t), evs.push({ type: "turn", by: G.by });
      else if (t - G.at >= aimMs(G.by)) gameThrow(G, G.by, late(G.by) ?? {}, G.at + aimMs(G.by)), evs.push({ type: "thrown", by: G.by, late: true });
      else break;
    } else if (G.phase === "deliver") {
      if (t - G.at < SHEET.deliverMs) break;
      G.stones.push(G.thrown);
      (G.phase = "slide"), (G.at += SHEET.deliverMs), (G.ran = 0);
      evs.push({ type: "go", by: G.by }); // (let go at the hog line)
    } else if (G.phase === "slide") {
      // (in whole steps, so the same throw lies the same wherever the clock's ticks fall)
      const until = (t - G.at) / 1000;
      let rest = false;
      while (!rest && G.ran + step <= until + 1e-9) {
        G.thrown.swept = G.sweep;
        const e = stepStones(G.stones, step, G.sweep, []);
        G.ran += step;
        for (const q of e) q.type === "rest" ? (rest = true) : evs.push(q);
        if (G.ran >= SHEET.maxS) {
          for (const s of G.stones) (s.moving = false), (s.vx = s.vz = 0);
          rest = true;
        }
      }
      if (!rest) break;
      evs.push({ type: "rest", by: G.by });
      (G.phase = "lie"), (G.at += G.ran * 1000), (G.sweep = false), (G.brooms = []), (G.thrown = null);
    } else if (G.phase === "lie") {
      if (t - G.at < SHEET.restMs) break;
      G.at += SHEET.restMs;
      if (++G.n >= G.of) (G.phase = "done"), (G.by = null), evs.push({ type: "done" });
      else {
        G.side = (G.first + G.n) % 2;
        handOn(G, skip);
        G.phase = "aim";
        evs.push({ type: "turn", by: G.by });
      }
    }
  }
  return evs;
}
/** Someone stood in their place (nobody skis here): a ride's shape, so what shows a racer can show them. */
export function createStand() {
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, onSnow: true, rail: null, grabbing: false, air: 0, crash: 0, crashSpin: 0, tuck: 0, brake: 0, edge: 0, push: 0, flip: 0, spin: 0, sink: 0 };
  return {
    s,
    get yaw() {
      return s.heading;
    },
    place(x, y, z, heading = 0) {
      Object.assign(s, { x, y, z, heading });
    },
    step: () => [],
  };
}
/** The stones as rows for a page: [k, its side, x, z, out (1 | 0)] (cm kept). */
export const stoneRows = (G) => G.stones.map((s) => [s.k, s.owner, Math.round(s.x * 100) / 100, Math.round(s.z * 100) / 100, s.out ? 1 : 0]);
