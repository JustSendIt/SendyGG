/**
 * What a Send Royale match and an arena match share (royale-match.mjs, arena-match.mjs): every shot, checked and traced
 * (rewound up to REWIND_MS for the shooter's lag), the damage it does (a shield first), and the pick-ups of what lies on
 * the floor (a gun into a free slot, ammo and gear up to what's carried). The match keeps its people and its floor; this
 * reads and changes them, and calls the match's own die() when someone's health runs out.
 *
 *   const core = createCore(M, { all, say, W, map, rand, drops, takenIds, bots: () => bots, die, wreck })
 *     (wreck(v, by): the vehicle v's shield is spent; royale-match.mjs)
 */
import { AMMO, GUNS, ITEMS, damageAt, shotGap } from "../public/js/meta/royale/arsenal.js";
import { HULL } from "../public/js/meta/royale/rules.js";
import { bodyHit, hullHit } from "../public/js/meta/royale/trace.js";
import { LEAN, carAt, carDir, dirOf, leanShot, leanSpot, outHit } from "../public/js/meta/royale/lean.js";
import { coneOf, cool, heatAfter, seedOf, spreadDir as spreadOf } from "../public/js/meta/royale/aim.js";

export const REWIND_MS = 250;
const EYE = 1.5, PICK_R = 3;
/** A swing of the gun in your own hand (VR: gunhands.js): m it reaches, s between two, m/s it takes, its harm from and by how fast. */
export const BLOW = { reach: 1.9, gap: 0.6, least: 3, dmg: 25, more: 5, most: 45, wide: 0.55 };
export const RIDE = { bike: 30, moto: 40, atv: 34, sled: 37, jetski: 37, car: 45 };
const RIDE_SLACK = 1.12, RIDE_AIM = 3.5, RIDE_LAG = 0.3;
const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.length < 32 ? Number(v) : NaN);
const vec3 = (a) => (Array.isArray(a) && a.length === 3 ? a.map(num) : null);
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;

export function createCore(M, { all, say, W, map, rand, drops, takenIds, bots: botsOf, die, wreck = null }) {
  let dropN = 0;
  const bots = { heard: (p, o) => botsOf().heard(p, o), hurt: (q, by) => botsOf().hurt(q, by) };
  function pick(p, id, k = null) {
    const d = drops.get(id);
    if (!d || p.state !== "ground" || p.ride || Math.hypot(d.x - p.x, d.z - p.z) > PICK_R || Math.abs(d.y - p.y) > 3) return false;
    const keep = [];
    let changed = false;
    d.items.forEach((it, i) => {
      if (k != null && k !== i) return void keep.push(it);
      const left = take(p, it, k != null); // (what of it stays on the floor: none, some, or all of it)
      if (left !== it) changed = true;
      if (left) keep.push(left);
    });
    if (!changed) return false;
    d.items = keep;
    if (!keep.length) (drops.delete(id), takenIds.add(id), say({ t: "gone", id }));
    else (d.dropped = true), takenIds.add(id), say({ t: "drop", id, x: d.x, y: d.y, z: d.z, items: keep }); // (a page coming back sees what's left, not the spot as it began)
    p.dirty = true;
    return true;
  }
  /** One thing into a pack: a gun into a free slot (or, a person's page asking, in place of the one in hand), ammo and
   *  gear up to what's carried. Answers what's left of it on the floor: null (all taken), the rest, or itself (none). */
  function take(p, it, swap = false) {
    if (it.kind === "ammo") {
      const room = AMMO[it.id].max - p.ammo[it.id];
      if (room <= 0) return it;
      const got = Math.min(room, it.n);
      p.ammo[it.id] += got;
      return got < it.n ? { ...it, n: it.n - got } : null;
    }
    if (it.kind === "item") {
      const I = ITEMS[it.id];
      if (I.kind === "jetpack") { if (p.jet) return it; p.jet = { fuel: I.fuel }; return null; }
      const have = p.items[it.id] ?? 0, n = it.n ?? 1;
      if (have >= I.stack) return it;
      const got = Math.min(I.stack - have, n);
      p.items[it.id] = have + got;
      return got < n ? { ...it, n: n - got } : null;
    }
    if (it.kind === "gun") {
      let i = p.slots.findIndex((s) => !s);
      if (i < 0 && !p.bot) {
        // a person asked for this gun with their hands full: it takes the place of the one in hand
        if (!swap || !p.slots[p.cur]) return it;
        dropItems(p.x, p.y, p.z, [gunItem(p.slots[p.cur])]);
        i = p.cur;
        p.reloadAt = 0;
      } else if (i < 0) {
        // a computer player swaps its worst for a better one
        const worst = p.slots.reduce((w, s, k) => (gunScore(s) < gunScore(p.slots[w]) ? k : w), 0);
        if (gunScore(it) <= gunScore(p.slots[worst])) return it;
        dropItems(p.x, p.y, p.z, [gunItem(p.slots[worst])]);
        i = worst;
      }
      // (a gun keeps the rounds it was dropped with: never a full magazine for nothing)
      p.slots[i] = { id: it.id, rarity: it.rarity ?? 0, mag: Number.isInteger(it.mag) ? Math.max(0, Math.min(it.mag, GUNS[it.id].mag)) : GUNS[it.id].mag };
      if (!p.slots[p.cur]) p.cur = i;
      return null;
    }
    return it;
  }
  const gunItem = (s) => ({ kind: "gun", id: s.id, rarity: s.rarity, mag: s.mag });
  const gunScore = (s) => (s ? (GUNS[s.id].dmg * GUNS[s.id].pellets * GUNS[s.id].rpm) ** 0.5 * (1 + 0.1 * s.rarity) + (GUNS[s.id].cls === "sniper" ? 40 : 0) : -1);
  function dropSlot(p, i) {
    const s = p.slots[i];
    if (!s) return;
    p.slots[i] = null;
    dropItems(p.x, p.y, p.z, [gunItem(s)]);
    p.dirty = true;
  }
  function dropItems(x, y, z, items) {
    if (!items.length) return null;
    const id = `d${dropN++}`, d = { id, x, y, z, items, dropped: true };
    drops.set(id, d);
    say({ t: "drop", id, x, y, z, items });
    return d;
  }
  function reload(p) {
    const s = p.slots[p.cur];
    if (!s || p.reloadAt || s.mag >= GUNS[s.id].mag || !(p.ammo[GUNS[s.id].ammo] > 0)) return false;
    p.reloadAt = M.t + GUNS[s.id].reload;
    p.dirty = true;
    return true;
  }
  /* ---------- shooting ---------- */
  function humanShot(p, msg) {
    const o = vec3(msg.o), d = vec3(msg.d);
    if (!o || !d || ![...o, ...d].every(Number.isFinite)) return;
    if (p.ride?.kind === "car") {
      // (out of its window: said so first, from where that aim leans out to, past nothing of the car's own; lean.js)
      const L = Math.hypot(d[0], d[1], d[2]), k = Math.min(1, (RIDE.car * RIDE_SLACK) / (Math.hypot(p.vx ?? 0, p.vz ?? 0) || 1)) * RIDE_LAG;
      if (!p.leans || L < 0.5 || p.reloadAt) return;
      const aim = { x: d[0] / L, y: d[1] / L, z: d[2] / L };
      if (!leanShot(p, p.ride.yaw, { x: o[0], y: o[1], z: o[2] }, aim, (a, b) => W.clear(a, b), { x: (p.vx ?? 0) * k, z: (p.vz ?? 0) * k })) return;
      p.leans = aim;
    } else if (p.ride) {
      // (a rider's page may be a moment ahead along its way: no further than its ride goes in RIDE_LAG, never up or down
      // more than a step, and never from behind a wall it isn't behind)
      // (ahead along its own way: within RIDE_AIM of the stretch it covers in RIDE_LAG at its speed, held to its ride's top)
      const spd = Math.hypot(p.vx ?? 0, p.vz ?? 0), k = spd > RIDE[p.ride.kind] * RIDE_SLACK ? (RIDE[p.ride.kind] * RIDE_SLACK) / spd : 1;
      const ax = (p.vx ?? 0) * k * RIDE_LAG, az = (p.vz ?? 0) * k * RIDE_LAG, L2 = ax * ax + az * az, eye = { x: p.x, y: p.y + EYE, z: p.z };
      const f = L2 ? Math.max(0, Math.min(1, ((o[0] - p.x) * ax + (o[2] - p.z) * az) / L2)) : 0;
      if (Math.abs(o[1] - eye.y) > 3.5 || Math.hypot(o[0] - p.x - ax * f, o[2] - p.z - az * f) > RIDE_AIM) return;
      if (Math.hypot(o[0] - p.x, o[2] - p.z) > 0.5 && !W.clear(eye, { x: o[0], y: o[1], z: o[2] })) return;
    } else if (Math.hypot(o[0] - p.x, o[1] - (p.y + EYE), o[2] - p.z) > 3.5 + (p.jet ? 0.06 * Math.min(ITEMS.jetpack.top, p.spd ?? 0) : 0)) return; // (from where it is; flying, from a move further on)
    const L = Math.hypot(d[0], d[1], d[2]);
    if (L < 0.5) return;
    const lag = Math.max(0, Math.min(REWIND_MS, num(msg.lag) || 0)) / 1000;
    // (the shot's number: the page counts its shots up, and the spread comes from it, so its tracer is this shot's; a
    // number that doesn't count up gets the server's own roll)
    const n = Number.isInteger(msg.n) && msg.n > (p.shotN ?? 0) && msg.n < (p.shotN ?? 0) + 1e6 ? msg.n : null;
    const c = Number.isFinite(msg.c) && msg.c >= 0 ? msg.c : null;
    fire(p, { x: d[0] / L, y: d[1] / L, z: d[2] / L }, msg.ads === true || msg.ads === 1, { o: { x: o[0], y: o[1], z: o[2] }, lag, n, c });
  }
  /** A shot: the gun, its magazine and its rate checked, its spread added, then traced (or flying, for a slow bullet). */
  function fire(p, dir, ads, from) {
    const s = p.slots[p.cur];
    if (!s || !p.alive || p.state !== "ground" && p.state !== "jet" && !(p.jet && p.y > map.heightAt(p.x, p.z) + 0.5)) return false;
    if (p.reloadAt || p.using) return false;
    const G = GUNS[s.id];
    if (s.mag <= 0) return false;
    if (M.t < p.nextShot - 0.02) return false;
    s.mag--;
    if (p.ride?.kind === "car") (p.leans = dir), (p.leanTill = M.t + LEAN.least); // (out of the window, and seen there)
    p.safe = 0; // (shooting ends a respawn's safety)
    // (a burst's rounds 0.07 s apart, then the gun's own rest: the page's timing, round for round)
    p.burstLeft = G.burst > 1 ? (p.burstLeft > 0 ? p.burstLeft - 1 : G.burst - 1) : 0;
    p.nextShot = M.t + (G.burst > 1 ? (p.burstLeft > 0 ? 0.07 : shotGap(G) * G.burst) : shotGap(G));
    const o = from?.o ?? (p.ride?.kind === "car" ? carAt(p, p.ride.yaw, leanSpot(carDir(dir, p.ride.yaw))) : { x: p.x, y: p.y + EYE, z: p.z });
    // the spread: the gun's cone, wider moving and as it heats up, none for the first aimed shot standing still
    // (aim.js, the page's own sum); seeded by the shot's number when the page sent one, so its tracer is this shot
    // (the page's own cone, when it sent one near ours: its clock and speed differ from ours by a hair, and the same
    // cone is what makes its tracer this shot. Never tighter than 85% of ours; wider, it's only its own loss)
    const own = coneOf(G, { ads, spd: p.spd ?? 0, heat: cooled(p) }), pc = from?.c;
    const cone = pc == null ? own : Math.max(own * 0.85, Math.min(pc, Math.max(own * 1.5, own + 0.02)));
    p.heat = heatAfter(p.heat ?? 0, M.t - (p.heatAt ?? -9), G);
    p.heatAt = M.t;
    const n = from?.n ?? null, seed = n == null ? null : seedOf(p.pid, n);
    if (n != null) p.shotN = n;
    say({ t: "shot", pid: p.pid, g: s.id, o: [r2(o.x), r2(o.y), r2(o.z)], d: [r3(dir.x), r3(dir.y), r3(dir.z)], ...(n == null ? {} : { n, c: r3(cone * 1000) / 1000 }) });
    bots.heard(p, o);
    for (let k = 0; k < G.pellets; k++) {
      const d = spreadOf(dir, cone, seed, k, rand);
      if (G.speed) launched.push({ p, s: { ...s }, G, x: o.x, y: o.y, z: o.z, vx: d.x * G.speed, vy: d.y * G.speed, vz: d.z * G.speed, life: 4, from: o, lag: from?.lag ?? 0 });
      else hitscan(p, s, G, o, d, from?.lag ?? 0);
    }
    p.dirty = true;
    return true;
  }
  const spreadDir = (d, cone) => spreadOf(d, cone, null, 0, rand); // (a roll of the server's own: the bots' shots)
  const cooled = (p) => cool(p.heat ?? 0, M.t - (p.heatAt ?? -9));
  const rangeOf = (G) => (G.cls === "sniper" ? 1200 : G.cls === "marksman" ? 800 : G.cls === "shotgun" ? 80 : 500);
  /** Where everyone stood `lag` s ago (their history, between ticks). */
  function at(q, lag) {
    if (!lag || q.hist.length < 2) return q;
    const when = M.t - lag;
    for (let i = q.hist.length - 1; i > 0; i--) {
      const [t1, x1, y1, z1] = q.hist[i], [t0, x0, y0, z0] = q.hist[i - 1];
      if (t0 <= when) { const f = t1 > t0 ? (when - t0) / (t1 - t0) : 1; return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, z: z0 + (z1 - z0) * f }; }
    }
    const [, x, y, z] = q.hist[0];
    return { x, y, z };
  }
  /** The first body a ray meets before `far` (not the shooter's, not a teammate's): { q, t, head }. */
  function firstBody(p, o, d, far, lag) {
    let best = null;
    for (const q of all) {
      if (!q.alive || q === p || q.team === p.team || q.state === "rocket") continue;
      const b = at(q, lag), dx = b.x - o.x, dz = b.z - o.z;
      const along = dx * d.x + dz * d.z + (b.y + 1 - o.y) * d.y;
      const wide = q.ride ? 3 : 1;
      if (along < -wide || along > far + wide) continue;
      // (in a car they're sat inside it, but for what of them is out of its window)
      let h = q.ride?.kind !== "car" ? bodyHit(o, d, far, b) : q.leans ? outHit(o, d, far, b, q.ride.yaw, q.leans) : null;
      // (riding: what they ride is as good a mark; its shield takes it)
      const t = q.ride ? hullHit(o, d, far, b, q.ride.yaw, HULL[q.ride.kind]) : null;
      if (t != null && (!h || t < h.t)) h = { t, head: false };
      if (h && (!best || h.t < best.t)) best = { q, t: h.t, head: h.head };
    }
    return best;
  }
  function hitscan(p, s, G, o, d, lag) {
    const far = rangeOf(G), wall = W.ray(o, d, far), hit = firstBody(p, o, d, Math.min(far, wall.t), lag);
    if (hit) return strike(p, s, G, hit.q, hit.t, hit.head);
    if (wall.what) say({ t: "spark", p: [r2(o.x + d.x * wall.t), r2(o.y + d.y * wall.t), r2(o.z + d.z * wall.t)], w: wall.what === "wall" ? 1 : 0 });
  }
  const launched = [];
  function projectiles(dt) {
    for (let i = launched.length - 1; i >= 0; i--) {
      const b = launched[i];
      b.vy -= (b.G.drop ?? 0) * dt;
      const sp = Math.hypot(b.vx, b.vy, b.vz), d = { x: b.vx / sp, y: b.vy / sp, z: b.vz / sp }, step = sp * dt, o = { x: b.x, y: b.y, z: b.z };
      const wall = W.ray(o, d, step), hit = firstBody(b.p, o, d, Math.min(step, wall.t), b.lag);
      const gone = () => launched.splice(i, 1);
      if (hit) { if (b.G.splash) blast(b, o.x + d.x * hit.t, o.y + d.y * hit.t, o.z + d.z * hit.t); else strike(b.p, b.s, b.G, hit.q, Math.hypot(o.x + d.x * hit.t - b.from.x, o.z + d.z * hit.t - b.from.z), hit.head); gone(); continue; }
      if (wall.what) { if (b.G.splash) blast(b, o.x + d.x * wall.t, o.y + d.y * wall.t, o.z + d.z * wall.t); else say({ t: "spark", p: [r2(o.x + d.x * wall.t), r2(o.y + d.y * wall.t), r2(o.z + d.z * wall.t)], w: 1 }); gone(); continue; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if ((b.life -= dt) <= 0) gone();
    }
  }
  function blast(b, x, y, z) {
    say({ t: "boom", p: [r2(x), r2(y), r2(z)], g: b.s.id });
    for (const q of all) {
      if (!q.alive || q.state === "rocket" || (q.team === b.p.team && q !== b.p)) continue;
      const d = Math.hypot(q.x - x, q.y + 0.9 - y, q.z - z);
      if (d > b.G.splash) continue;
      if (!W.clear({ x, y: y + 0.3, z }, { x: q.x, y: q.y + 1, z: q.z })) continue;
      const n = Math.round(damageAt(b.G, b.s.rarity, 0) * (1 - (d / b.G.splash) * 0.7) * (q === b.p ? 0.5 : 1));
      hurt(q, n, q === b.p ? null : b.p, b.s.id);
    }
  }
  function strike(p, s, G, q, dist, head) {
    const n = damageAt(G, s.rarity, dist, head);
    if (!p.bot) p.out.push({ t: "hit", pid: q.pid, n, head: head ? 1 : 0, sh: q.sh > 0 || q.ride?.sh > 0 ? 1 : 0, ...(q.ride?.sh > 0 ? { v: 1 } : {}) }); // (v: on their vehicle)
    hurt(q, n, p, s.id, head);
  }
  /** n damage to q, by someone (or null), with what. A vehicle's shield takes it first, then theirs. o.raw: past their own
   *  shield, straight to their health; o.at [x, y, z]: where it came from, when that isn't where `by` is. */
  function hurt(q, n, by, how, head = false, { raw = false, at: from = null } = {}) {
    if (!q.alive || n <= 0 || q.safe > M.t) return; // (an arena's respawn is safe for a moment: q.safe)
    q.hurtAt = M.t; // (an arena's health comes back a while after the last hurt)
    const v = q.ride, onRide = v ? Math.min(v.sh, n) : 0, left = n - onRide, onShield = raw ? 0 : Math.min(q.sh, left);
    if (v) v.sh -= onRide;
    q.sh -= onShield;
    q.hp -= left - onShield;
    if (by) by.dmg += n;
    q.dirty = true;
    if (!q.bot) q.out.push({ t: "hurt", n: left, ...(onRide ? { v: r2(onRide) } : {}), by: by?.pid ?? null, from: from ?? (by ? [r2(by.x), r2(by.y), r2(by.z)] : null) });
    if (!from) bots.hurt(q, by);
    if (v && v.sh <= 0) wreck?.(v, by);
    if (q.hp <= 0) die(q, by, how, head);
  }
  /**
   * A swing (d: from the eyes to the gun's end as it hits, v: m/s): the nearest foe that way within a gun's length and an arm's,
   * with nothing solid between you. On foot only, once in BLOW.gap s, however fast a page says it was.
   */
  function blow(p, msg) {
    const d = vec3(msg.d), v = num(msg.v), L = d ? Math.hypot(d[0], d[2]) : 0;
    if (!d || !d.every(Number.isFinite) || !(L > 0.05) || !(v >= BLOW.least) || !p.alive || p.state !== "ground" || p.ride || p.using || !p.slots[p.cur] || M.t < (p.nextBlow ?? 0)) return;
    p.nextBlow = M.t + BLOW.gap;
    p.safe = 0;
    let best = null, near = BLOW.reach;
    for (const q of all) {
      if (q === p || !q.alive || q.team === p.team || q.ride) continue;
      const x = q.x - p.x, z = q.z - p.z, far = Math.hypot(x, z);
      if (far > near || Math.abs(q.y - p.y) > 1.5 || (far > 0.4 && (x * d[0] + z * d[2]) / (far * L) < BLOW.wide)) continue;
      if (W.clear({ x: p.x, y: p.y + EYE, z: p.z }, { x: q.x, y: q.y + 1.1, z: q.z })) (best = q), (near = far);
    }
    if (!best) return;
    const n = Math.round(Math.min(BLOW.most, BLOW.dmg + (Math.min(20, v) - BLOW.least) * BLOW.more));
    if (!p.bot) p.out.push({ t: "hit", pid: best.pid, n, head: 0, sh: best.sh > 0 ? 1 : 0, blow: 1 });
    hurt(best, n, p, "blow");
  }
  /** A driver's page says where they lean out and aim ([yaw, pitch]), or that they're sat inside: for a moment after a shot they're out all the same. */
  function lean(p, w) {
    const ok = p.ride?.kind === "car" && Array.isArray(w) && w.length === 2 && w.every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(w[1]) < 1.6 && !p.reloadAt;
    if (ok) p.leans = dirOf(w);
    else if (!(p.ride?.kind === "car" && p.leanTill > M.t)) p.leans = null;
  }
  return { lean, blow, pick, take, gunItem, gunScore, dropSlot, dropItems, reload, humanShot, fire, spreadDir, rangeOf, at, firstBody, hitscan, projectiles, blast, strike, hurt, launched };
}
