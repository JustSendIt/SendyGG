/**
 * Send Royale's computer players (royale-match.mjs runs them): good at the game, never unfair. Each picks a place to
 * land as the rocket crosses, loots it (into the rooms by their doors), heads into the zone in time, fights what it sees,
 * heals when it's safe, and moves on.
 *
 * Fair by design, and the tests hold them to it (royale-bots.test.mjs):
 * - They see only what's in front of them (a 150° view; close by, or a shot heard, turns them) and never through walls
 *   or hills (the same sight lines as the bullets: trace.js).
 * - A human's reaction before the first shot at someone new (0.25–0.6 s), and aim that starts loose and tightens while
 *   they keep you in view, looser at range and on a moving target; they shoot bursts, not lasers.
 * - They lose you when you're out of sight for a while, and go where they last saw you.
 * - Their shots are real shots (royale-match.mjs fire): the same guns, spread, walls and damage as anyone's.
 */
import { GUNS, ITEMS } from "../public/js/meta/royale/arsenal.js";
import { VEHICLE, rocketAt, zoneAt } from "../public/js/meta/royale/rules.js";
import { BODY } from "../public/js/meta/royale/trace.js";

export const BOT = {
  think: 0.2, // s between decisions (staggered)
  look: 0.3, // s between looks round
  view: (150 * Math.PI) / 180, // their field of view
  sight: 260, // m they notice someone in the open
  hear: 110, // m a shot is heard
  react: [0.25, 0.6], // s before the first shot at someone new
  aim: { base: [0.3, 0.65], loose: 2.6, settle: 0.7, range: 0.0022, moving: 0.2, lag: [0.04, 0.08], sweepMax: 3 }, // degrees: the skill's own error, the first look's, how fast it tightens (s), more a metre off, on a moving target; and its tracking: how far behind its hand runs (s) on a target crossing its view (the faster across, the more it trails: close, strafing fights are missy, as people's are)
  forget: 4, // s out of sight before they give up and go to where they saw you last
  walk: 4.6, run: 8.8,
  // the will to fight: a bot takes on someone it sees only within its gun's reach (times its boldness), closer while
  // it's still gearing up after landing; always when it's shot at or they're on top of it
  reach: { pistol: 40, smg: 55, shotgun: 22, rifle: 160, lmg: 150, marksman: 220, sniper: 300, launcher: 70 },
  bold: [0.45, 1], // a bot's own boldness (its reach's share)
  settle: [40, 110], // s after landing it loots first (its reach a third)
  close: 9, // m: too near to let be
  notice: 15, // m within which it spots someone in view at once; past it, a chance each look that falls off with the
  //            distance (about 2 s to spot someone 50 m off, 6 s at 100 m, 20 s at 200 m; sooner if they move or shoot)
  breakOff: [50, 80], // hp + shield under which a losing bot breaks off to heal (if it has something to heal with)
  late: 15, // this few left: everyone heads in, bolder
};
const EYE = 1.5, TAU = Math.PI * 2;
const angleTo = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export function createBots(M, api) {
  const { map, W } = M, rand = M.rand;
  const bots = M.all.filter((p) => p.bot);
  const between = (a, b) => a + rand() * (b - a);
  // the places, and how much loot each holds (where to drop)
  const placeLoot = new Map(map.places.map((p) => [p.id, 0]));
  for (const s of [...map.loot, ...map.chests]) if (s.place) placeLoot.set(s.place, placeLoot.get(s.place) + (s.inside !== undefined && map.chests.includes(s) ? 3 : 1));
  const heading = new Map(map.places.map((p) => [p.id, 0]));
  const insideOfSpot = new Map(map.loot.map((l) => [l.id, l.inside ?? null]));
  for (const p of bots) {
    p.brain = { next: rand() * BOT.think, look: rand() * BOT.look, skill: between(...BOT.aim.base), mode: "ride", path: [], foe: null, seen: 0, react: 0, track: 0, lastSeen: null, strafe: 0, strafeT: 0, burst: 0, rest: 0, stuck: 0, lastPos: null, done: new Set(), dropAt: null, place: null };
    // where it lands: a place weighted by its loot and how few are already heading there (and a few into the wild)
    const choices = map.places.map((pl) => [pl, placeLoot.get(pl.id) / (1 + heading.get(pl.id)) ** 2.4]);
    let r = rand() * choices.reduce((s, [, w]) => s + w, 0), pick = choices[0][0];
    for (const [pl, w] of choices) if ((r -= w) <= 0) { pick = pl; break; }
    heading.set(pick.id, heading.get(pick.id) + 1);
    const a = rand() * TAU, d = Math.sqrt(rand()) * pick.r * 0.95;
    p.brain.bold = between(...BOT.bold);
    p.brain.place = pick;
    p.goal = { x: pick.x + Math.cos(a) * d, z: pick.z + Math.sin(a) * d };
    if (M.blocked(p.goal.x, p.goal.z)) { const [x, z] = M.freeNear(p.goal.x, p.goal.z); p.goal = { x, z }; }
    // a squad's mates drop together, on the first one's choice
  }
  for (const p of bots) {
    const lead = M.all.find((q) => q.team === p.team && q.bot);
    if (lead && lead !== p && rand() < 0.85) {
      p.brain.place = lead.brain.place;
      p.goal = { x: lead.goal.x + between(-12, 12), z: lead.goal.z + between(-12, 12) };
      if (M.blocked(p.goal.x, p.goal.z)) { const [x, z] = M.freeNear(p.goal.x, p.goal.z); p.goal = { x, z }; }
    }
  }

  /* ---------- seeing ---------- */
  const grid = new Map(), G = 64;
  function rebuild() {
    grid.clear();
    for (const q of M.all) if (q.alive && q.state !== "rocket") { const k = `${Math.floor(q.x / G)},${Math.floor(q.z / G)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(q); }
  }
  function around(x, z, r) {
    const out = [], n = Math.ceil(r / G);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const l = grid.get(`${Math.floor(x / G) + i},${Math.floor(z / G) + j}`); if (l) out.push(...l); }
    return out;
  }
  const eye = (q) => ({ x: q.x, y: q.y + EYE, z: q.z });
  const chest = (q) => ({ x: q.x, y: q.y + 1.0, z: q.z });
  function look(p) {
    const B = p.brain;
    let best = null, bd = Infinity;
    for (const q of around(p.x, p.z, BOT.sight)) {
      if (q === p || q.team === p.team || !q.alive || q.state === "rocket") continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > BOT.sight || d > bd) continue;
      const inView = d < 10 || Math.abs(angleTo(p.yaw, Math.atan2(q.x - p.x, q.z - p.z))) < BOT.view / 2 || B.heard === q;
      if (!inView) continue;
      if (q.state === "fall" || q.state === "glide" ? d > 90 : false) continue;
      // spotting them: at once near, by chance far (someone it's after, shot at it or that it heard: at once)
      if (q !== B.foe && q !== B.hurtBy && B.heard !== q && d > BOT.notice) {
        const moving = Math.hypot(q.vx ?? 0, q.vz ?? 0) > 1.5 ? 1.5 : 1;
        if (rand() > Math.min(1, (BOT.notice / d) ** 1.6 * moving)) continue;
      }
      if (!takesOn(p, q, d)) {
        if (d < 70 && (!B.wary || d < Math.hypot(B.wary.x - p.x, B.wary.z - p.z) || M.t > B.wary.until)) B.wary = { q, x: q.x, z: q.z, until: M.t + 6 };
        continue;
      }
      if (!W.clear(eye(p), chest(q)) && !W.clear(eye(p), { x: q.x, y: q.y + 1.5, z: q.z })) continue;
      best = q; bd = d;
    }
    if (best) {
      if (B.foe !== best) { B.foe = best; B.react = M.t + between(...BOT.react); B.track = 0; }
      B.seen = M.t;
      B.lastSeen = { x: best.x, z: best.z };
    } else if (B.foe && M.t - B.seen > BOT.forget) { B.foe = null; B.hurtBy = null; }
    B.heard = null;
  }

  /** Geared up enough to go looking for trouble: its time after landing gone by, and a gun with a magazine's worth and a
   *  shield or something to heal with (or a good while longer whatever it has). */
  function settled(p) {
    const B = p.brain;
    if (B.settle == null || M.t < B.settle) return false;
    if (M.t > B.settle + 120) return true;
    const s = gun(p);
    return Boolean(s && s.mag + p.ammo[GUNS[s.id].ammo] >= GUNS[s.id].mag && (p.sh >= 25 || hasHeal(p)));
  }
  /** Would p take q on, d away? (Shot at by them, or they're close: always. Unarmed: it notes them, to run for a gun.) */
  function takesOn(p, q, d) {
    const B = p.brain;
    if (B.hurtBy === q) return (B.why = "hurt"), true;
    if (d < BOT.close) return (B.why = "close"), true;
    const s = gun(p);
    if (!s) return (B.why = "unarmed"), d < 40;
    B.why = "reach";
    const late = M.alive() <= BOT.late;
    let reach = BOT.reach[GUNS[s.id].cls] * (late ? Math.min(1, B.bold * 1.4) : B.bold);
    if (!settled(p) && !late) reach *= 0.35;
    if (B.foe === q) reach *= 1.6; // (in a fight: it doesn't let go at the edge)
    return d < reach;
  }

  /* ---------- moving ---------- */
  function step(p, tx, tz, speed, dt) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.2) return (p.spd = 0), true;
    const want = Math.atan2(dx, dz), s = Math.min(speed * dt, d);
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6]) {
      const a = want + off * (p.brain.side ?? 1), nx = p.x + Math.sin(a) * s, nz = p.z + Math.cos(a) * s;
      const ny = floorAt(p, nx, nz);
      if (ny == null || ny - p.y > 1.2) continue;
      if (map.solidAt(nx, ny + 0.9, nz, BODY.r) || map.postAt(nx, ny + 0.9, nz, BODY.r)) continue;
      p.x = nx; p.z = nz; p.y = ny; p.spd = speed;
      if (!p.brain.foe) p.yaw = a;
      if (off) p.brain.side = off > 0 ? 1 : -1;
      return !off && d <= s + 0.01;
    }
    p.spd = 0;
    p.brain.stuck += dt;
    return false;
  }
  /**
   * The floor under (x, z) for a body at p: the ground (a building's rooms stand on its place's level), a place's step or
   * deck a stride up from it (it climbs a place's stairs as it walks), or null in the sea.
   */
  function floorAt(p, x, z) {
    const h = map.floorAt(x, z, p.y);
    if (h < 0.3) return null;
    return h;
  }

  /* ---------- deciding ---------- */
  function gun(p) { return p.slots[p.cur]; }
  /** Somewhere near p that q can't see (behind a wall, a building, a rise): the nearest of a ring of tries; else straight away. */
  function coverFrom(p, q) {
    const from = eye(q);
    for (const r of [10, 18, 28]) {
      const a0 = rand() * TAU;
      for (let k = 0; k < 10; k++) {
        const a = a0 + (k / 10) * TAU, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        if (Math.hypot(x - q.x, z - q.z) < Math.hypot(p.x - q.x, p.z - q.z)) continue; // (never toward them)
        if (M.blocked(x, z)) continue;
        const y = map.heightAt(x, z);
        if (!W.clear(from, { x, y: y + 1.2, z })) return { x, z };
      }
    }
    const a = Math.atan2(p.x - q.x, p.z - q.z) + between(-0.6, 0.6), r = between(25, 40);
    return { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r };
  }
  const gunNear = (p, r) => { for (const dr of M.drops.values()) if (Math.abs(dr.x - p.x) < r && Math.abs(dr.z - p.z) < r && Math.hypot(dr.x - p.x, dr.z - p.z) < r && dr.items.some((i) => i.kind === "gun")) return true; return false; };
  const hasHeal = (p) => ["bandage", "medkit", "shieldcell", "shieldjar", "crystalbrew"].some((k) => p.items[k] > 0);
  function bestSlot(p, d) {
    let best = -1, score = -Infinity;
    p.slots.forEach((s, i) => {
      if (!s) return;
      const G = GUNS[s.id], ammo = s.mag + p.ammo[G.ammo];
      if (ammo <= 0) return;
      const ideal = G.cls === "shotgun" ? 8 : G.cls === "smg" || G.cls === "pistol" ? 18 : G.cls === "sniper" ? 220 : G.cls === "marksman" ? 120 : G.cls === "launcher" ? 40 : 60;
      const sc = -Math.abs(Math.log((d + 5) / (ideal + 5))) * 3 + s.rarity * 0.3 + (s.mag > 0 ? 1 : 0);
      if (sc > score) (score = sc), (best = i);
    });
    return best;
  }
  /** How much loot is left in a place (a second's count is kept for a few seconds). */
  const stocks = new Map();
  function stock(pl) {
    const k = stocks.get(pl.id);
    if (k && M.t - k.t < 5) return k.n;
    let n = 0;
    for (const d of M.drops.values()) if (Math.hypot(d.x - pl.x, d.z - pl.z) < pl.r + 10) n++;
    for (const c of M.chests) if (!c.open && c.place === pl.id) n += 2;
    stocks.set(pl.id, { t: M.t, n });
    return n;
  }
  /** The loot worth a walk (near, in its place, not seen to before), the shut chests first. */
  function lootTarget(p) {
    const B = p.brain;
    let best = null, bd = Infinity;
    const W2 = B.wary && M.t < B.wary.until && B.wary.q.alive ? B.wary : null;
    const near = (x, z) => (W2 && Math.hypot(x - W2.x, z - W2.z) < 35) || byFire(x, z); // (someone it won't take on is there, or a vehicle about to go up: elsewhere)
    const wantGun = !p.slots.some((s) => s && s.mag + p.ammo[GUNS[s.id].ammo] > 0);
    const up = (q) => q.y > p.y + 1.2 && q.y > map.heightAt(q.x, q.z) + 1.2; // (up on a place's deck: it walks the ground)
    for (const c of M.chests) {
      if (c.open || B.done.has(`c${c.i}`) || near(c.x, c.z) || up(c)) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z) * 0.6;
      if (d < bd && d < 70) (bd = d), (best = { kind: "chest", c, x: c.x, z: c.z, inside: c.inside });
    }
    for (const dr of M.drops.values()) {
      if (B.done.has(dr.id) || near(dr.x, dr.z) || up(dr)) continue;
      const d = Math.hypot(dr.x - p.x, dr.z - p.z) * (wantGun && dr.items.some((i) => i.kind === "gun") ? 0.5 : 1);
      if (d < bd && d < 80) (bd = d), (best = { kind: "drop", dr, x: dr.x, z: dr.z, inside: insideOfSpot.get(dr.id) ?? null });
    }
    return best;
  }
  /** A way to a spot: inside a building, by its door (outside it, the door, then in). */
  function routeTo(p, t) {
    const out = [];
    if (t.inside) {
      const b = map.buildings.find((x) => x.id === t.inside);
      if (b && !insideOf(p, b)) {
        const fx = Math.sin(b.ry), fz = Math.cos(b.ry), V = b.room.vest ?? [b.room.box[0], b.room.box[1], b.room.box[3], b.body[3]];
        const lx = (Math.max(V[0], b.room.box[0]) + Math.min(V[1], b.room.box[1])) / 2, c = Math.cos(b.ry), s = Math.sin(b.ry);
        const w = (lx2, lz) => ({ x: b.x + lx2 * c + lz * s, z: b.z - lx2 * s + lz * c });
        out.push(w(lx, V[3] + 2.5), w(lx, V[3] + 0.4), w(lx, (b.room.box[2] + b.room.box[3]) / 2));
        void fx; void fz;
      }
    }
    out.push({ x: t.x, z: t.z });
    return out;
  }
  function insideOf(p, b) {
    const dx = p.x - b.x, dz = p.z - b.z, c = Math.cos(b.ry), s = Math.sin(b.ry), lx = dx * c - dz * s, lz = dx * s + dz * c;
    const [x0, x1, z0, z1] = b.body;
    return lx > x0 && lx < x1 && lz > z0 && lz < z1 + 0.5;
  }
  /** Out of a building first (by its door), when it's in one and wants to go somewhere outside. */
  function leaveFirst(p, path) {
    const b = map.buildings.find((x) => Math.hypot(x.x - p.x, x.z - p.z) < 14 && insideOf(p, x));
    if (!b || !b.room) return path;
    const V = b.room.vest ?? [b.room.box[0], b.room.box[1], b.room.box[3], b.body[3]];
    const lx = (Math.max(V[0], b.room.box[0]) + Math.min(V[1], b.room.box[1])) / 2, c = Math.cos(b.ry), s = Math.sin(b.ry);
    const w = (lx2, lz) => ({ x: b.x + lx2 * c + lz * s, z: b.z - lx2 * s + lz * c });
    return [w(lx, V[3] - 0.3), w(lx, V[3] + 2.5), ...path];
  }

  /** The burning vehicle whose blast reaches (x, z), or null. */
  function byFire(x, z) {
    for (const v of M.burning) if (Math.hypot(v.x - x, v.z - z) < VEHICLE.blast + 3) return v;
    return null;
  }

  function think(p) {
    const B = p.brain, Z = zoneAt(M.plan, M.t), target = Z.next ?? Z;
    const hpAll = p.hp + p.sh;
    // a vehicle burning by it: clear of it before it goes up, some sooner than others
    const fire = M.burning.size ? byFire(p.x, p.z) : null;
    if (fire && fire.boomAt - M.t < (B.nerve ??= between(8, 20))) {
      if (B.mode !== "flee" || !B.path.length) {
        const a = Math.atan2(p.x - fire.x, p.z - fire.z) + between(-0.4, 0.4), r = VEHICLE.blast + between(6, 14), x = fire.x + Math.sin(a) * r, z = fire.z + Math.cos(a) * r;
        const [fx, fz] = M.blocked(x, z) ? M.freeNear(x, z) : [x, z];
        B.mode = "flee";
        B.goalLoot = null;
        B.path = leaveFirst(p, [{ x: fx, z: fz }]);
      }
      return;
    }
    if (B.mode === "flee") (B.mode = "loot"), (B.path = []);
    // the zone: in the next circle in good time (the closer its close, the sooner)
    // (never a circle under 8 m to make for: the last one closes to a point; and a foe in its sights comes first)
    const dz = Math.hypot(p.x - target.x, p.z - target.z), margin = Math.max(8, target.r * 0.85);
    const late = Z.shrinking || (Z.until - M.t) < (dz - margin) / BOT.run + 15;
    const engaged = B.foe && B.foe.alive && M.t - B.seen < 1 && bestSlot(p, Math.hypot(B.foe.x - p.x, B.foe.z - p.z)) >= 0;
    if (!engaged && ((dz > margin && late) || Math.hypot(p.x - Z.x, p.z - Z.z) > Math.max(8, Z.r))) {
      if (B.mode !== "zone" || !B.path.length) {
        const a = Math.atan2(p.x - target.x, p.z - target.z) + between(-0.3, 0.3), r = target.r * between(0.55, 0.8); // (just inside its edge, on its own side, as people go)
        B.path = leaveFirst(p, [{ x: target.x + Math.sin(a) * r, z: target.z + Math.cos(a) * r }]);
        B.mode = "zone";
        B.goalLoot = null;
      }
      return;
    }
    if (B.mode === "zone" && dz < margin) (B.mode = "loot"), (B.path = []);
    // a losing fight: break off, out of their sight, and heal (most do; the rest fight on)
    if (B.mode === "break") {
      if (B.path.length && M.t < B.breakUntil) return;
      B.mode = "loot";
      B.path = [];
      if (B.foe && M.t - B.seen > 1) B.foe = null; // (out of sight now: heal first)
    } else if (B.foe && B.foe.alive && hpAll < (B.breakAt ??= between(...BOT.breakOff)) && hpAll < B.foe.hp + B.foe.sh && B.foe !== B.brokeFrom && hasHeal(p) && rand() < 0.75) {
      const q = B.foe;
      B.mode = "break";
      B.brokeFrom = q; // (once per foe: cornered again, it fights)
      B.breakUntil = M.t + 6;
      B.goalLoot = null;
      B.path = leaveFirst(p, [coverFrom(p, q)]);
      return;
    }
    // someone it won't take on, close and coming its way: give them room (a new goal, away)
    if (!B.foe && B.wary && M.t < B.wary.until && B.wary.q.alive && B.mode !== "zone") {
      const w = B.wary, d = Math.hypot(w.q.x - p.x, w.q.z - p.z);
      if (d < 28 && (!B.goalLoot || Math.hypot(B.goalLoot.x - w.q.x, B.goalLoot.z - w.q.z) < 35)) {
        const t = lootTarget(p);
        if (t) { B.goalLoot = t; B.path = leaveFirst(p, routeTo(p, t)); B.mode = "loot"; }
        else {
          const a = Math.atan2(p.x - w.q.x, p.z - w.q.z) + between(-0.6, 0.6);
          B.goalLoot = null;
          B.path = leaveFirst(p, [{ x: p.x + Math.sin(a) * 40, z: p.z + Math.cos(a) * 40 }]);
          B.mode = "roam";
        }
        return;
      }
    }
    // a fight: the right gun for the range
    if (B.foe && B.foe.alive) {
      const d = Math.hypot(B.foe.x - p.x, B.foe.z - p.z), i = bestSlot(p, d);
      if (i >= 0 && i !== p.cur && !p.reloadAt) (p.cur = i), (p.dirty = true);
      if (i >= 0) { B.mode = "fight"; return; }
      // nothing to shoot with: armed and close, run from them (unless a gun is a step away); else loot on the run, a gun first
      const q = B.foe, dq = Math.hypot(q.x - p.x, q.z - p.z);
      if (gun(q) && dq < 35 && !gunNear(p, 8)) {
        B.mode = "break";
        B.breakUntil = M.t + 5;
        B.goalLoot = null;
        B.path = leaveFirst(p, [coverFrom(p, q)]);
        return;
      }
      B.hurry = true;
    } else if (B.foe) B.foe = null;
    if (B.mode === "fight") (B.mode = B.lastSeen && M.t - B.seen < 12 ? "hunt" : "loot"), (B.path = B.mode === "hunt" ? leaveFirst(p, [B.lastSeen]) : []), (B.goalLoot = null);
    // hurt and nobody about: heal up
    if (!B.foe && hpAll < 140 && !p.using) {
      const want = p.sh < 50 && (p.items.shieldcell > 0) ? "shieldcell" : p.sh < 100 && p.items.shieldjar > 0 ? "shieldjar" : p.hp < 75 && p.items.bandage > 0 ? "bandage" : p.hp < 60 && p.items.medkit > 0 ? "medkit" : (p.hp < 90 || p.sh < 90) && p.items.crystalbrew > 0 ? "crystalbrew" : null;
      if (want && api.use(p, want)) { B.path = []; return; }
    }
    // an empty magazine and nobody about: reload
    const s = gun(p);
    if (s && s.mag < GUNS[s.id].mag * 0.5 && !B.foe) api.reload(p);
    // loot (it's what to do when there's nothing else)
    if (B.mode !== "hunt" || !B.path.length) {
      if (!B.path.length || B.mode !== "loot") {
        const t = lootTarget(p);
        if (t) { B.goalLoot = t; B.path = leaveFirst(p, routeTo(p, t)); B.mode = "loot"; }
        else if (B.mode !== "roam" || !B.path.length) { // (a place picked is walked to, not picked again every think)
          // nothing near: the nearest place with loot left in it (and in the zone to come), else toward the zone's middle
          const cost = (x) => Math.hypot(x.x - p.x, x.z - p.z) + 0.5 * Math.max(0, Math.hypot(x.x - target.x, x.z - target.z) - target.r) + (stock(x) < 3 ? 5000 : 0);
          const pl = M.alive() <= BOT.late ? null : map.places.filter((x) => x !== B.place || stock(x) >= 3).sort((a, b) => cost(a) - cost(b))[0];
          if (!pl) {
            // few left (or nowhere to go): in toward the zone's middle, where the rest will be
            const a = rand() * TAU, r = target.r * Math.sqrt(rand()) * 0.5;
            B.path = leaveFirst(p, [{ x: target.x + Math.sin(a) * r, z: target.z + Math.cos(a) * r }]);
            B.mode = "roam";
            B.goalLoot = null;
          } else if (pl) { B.place = pl; B.path = leaveFirst(p, [{ x: pl.x + between(-pl.r, pl.r) * 0.5, z: pl.z + between(-pl.r, pl.r) * 0.5 }]); B.mode = "roam"; B.goalLoot = null; }
        }
      }
    }
  }

  function fight(p, dt) {
    const B = p.brain, q = B.foe, s = gun(p);
    if (!q || !s) return;
    const d = Math.hypot(q.x - p.x, q.z - p.z), G = GUNS[s.id];
    p.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    // move: hold its gun's range, side to side
    if ((B.strafeT -= dt) <= 0) (B.strafe = rand() < 0.5 ? -1 : 1), (B.strafeT = between(0.6, 1.4));
    const ideal = G.cls === "shotgun" ? 7 : G.cls === "smg" || G.cls === "pistol" ? 14 : G.cls === "sniper" ? Math.max(d, 120) : 30;
    const fwd = d > ideal * 1.5 ? 1 : d < ideal * 0.35 ? -1 : 0, sx = Math.cos(p.yaw) * B.strafe, sz = -Math.sin(p.yaw) * B.strafe;
    const mx = Math.sin(p.yaw) * fwd + sx * 0.8, mz = Math.cos(p.yaw) * fwd + sz * 0.8, ml = Math.hypot(mx, mz) || 1;
    step(p, p.x + (mx / ml) * 3, p.z + (mz / ml) * 3, G.cls === "sniper" ? 0 : BOT.walk * 1.1, dt);
    p.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    // its aim settles the longer it keeps them in view
    if (M.t - B.seen <= 0.35) B.track += dt;
    else B.track = Math.max(0, B.track - dt * 2);
    // shoot: after its reaction, in bursts, while it can see them
    if (M.t < B.react || M.t - B.seen > 0.35 || p.reloadAt || p.using) return;
    if (s.mag <= 0) return void api.reload(p);
    if (B.rest > 0) return void (B.rest -= dt);
    const dir = aimDir(p, q, d, G, B, rand);
    if (api.fire(p, dir, true, null)) {
      if (G.auto && (B.burst = (B.burst || Math.ceil(between(3, 8) * (d > 60 ? 0.6 : 1))) - 1) <= 0) B.rest = between(0.15, 0.4) + d * 0.003;
      if (!G.auto && G.burst === 1) B.rest = between(0.05, 0.25) + (G.cls === "sniper" ? between(0.4, 1.2) : 0);
    }
  }

  function walk(p, dt) {
    const B = p.brain;
    // its loot gone from under its nose (someone else got there first): something else
    const G = B.goalLoot;
    if (G && (G.kind === "chest" ? G.c.open : !M.drops.has(G.dr.id))) { B.done.add(G.kind === "chest" ? `c${G.c.i}` : G.dr.id); B.goalLoot = null; B.path = []; return void (p.spd = 0); }
    if (!B.path.length) return void (p.spd = 0);
    const w = B.path[0], speed = B.mode === "zone" || B.mode === "break" || B.mode === "flee" || B.hurry ? BOT.run : B.mode === "hunt" ? BOT.walk * 1.4 : BOT.run * 0.8;
    B.hurry = false;
    if (step(p, w.x, w.z, speed, dt)) {
      B.path.shift();
      B.stuck = 0;
      if (!B.path.length && B.mode === "loot" && B.goalLoot && Math.hypot(B.goalLoot.x - p.x, B.goalLoot.z - p.z) < 2.8) {
        const t = B.goalLoot;
        if (t.kind === "chest") { api.open(p, t.c.i); B.done.add(`c${t.c.i}`); }
        else { api.pick(p, t.dr.id); B.done.add(t.dr.id); }
        // and whatever the chest let out
        for (const dr of M.drops.values()) if (Math.hypot(dr.x - p.x, dr.z - p.z) < 3) (api.pick(p, dr.id), B.done.add(dr.id));
        B.goalLoot = null;
      }
    }
    if (B.stuck > 1.2) { B.path = []; B.stuck = 0; if (B.goalLoot) B.done.add(B.goalLoot.kind === "chest" ? `c${B.goalLoot.c.i}` : B.goalLoot.dr.id); B.goalLoot = null; }
  }

  let lookT = 0;
  return {
    tick(dt) {
      const R = rocketAt(M.plan, M.t);
      if ((lookT -= dt) <= 0) (lookT = 0.1), rebuild();
      for (const p of bots) {
        if (!p.alive) continue;
        const B = p.brain;
        if (p.state === "rocket") {
          // off when the rocket's nearest its place (it can steer to it), or at once if it's passed
          if (!R.over) continue;
          const d = Math.hypot(p.goal.x - R.x, p.goal.z - R.z);
          if (d < 650 + (B.jitter ??= between(-150, 200)) || R.f > M.plan.rocket.jumpTo - 0.05) api.jump(p);
          continue;
        }
        if (p.state !== "ground") continue;
        if (B.settle == null) B.settle = M.t + between(...BOT.settle);
        if ((B.look -= dt) <= 0) (B.look = BOT.look), look(p);
        if ((B.next -= dt) <= 0) (B.next = BOT.think), think(p);
        const ox = p.x, oz = p.z;
        if (B.mode === "fight") fight(p, dt);
        else walk(p, dt);
        p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt; // (its own speed: others lead it, and its own moving spoils its aim)
      }
    },
    /** A shot fired from o: whoever's near enough hears it and turns that way (and knows who it was, if it can see). */
    heard(p, o) {
      for (const q of around(o.x, o.z, BOT.hear)) {
        if (!q.bot || q.team === p.team || !q.alive || q.state !== "ground") continue;
        if (Math.hypot(q.x - o.x, q.z - o.z) > BOT.hear) continue;
        q.brain.heard = p;
        if (!q.brain.foe) q.yaw = Math.atan2(o.x - q.x, o.z - q.z);
        // a bold one, geared up and healthy, goes to see (the rest let it be)
        const Q = q.brain;
        if (!Q.foe && Q.mode !== "zone" && Q.mode !== "hunt" && settled(q) && q.hp + q.sh >= 100 && rand() < Q.bold * 0.5) {
          Q.mode = "hunt";
          Q.lastSeen = { x: o.x, z: o.z };
          Q.seen = M.t;
          Q.goalLoot = null;
          Q.path = leaveFirst(q, [{ x: o.x + between(-15, 15), z: o.z + between(-15, 15) }]);
        }
      }
    },
    /** Hurt by someone: they're the one to deal with (if it can see them, a beat sooner). */
    hurt(q, by) {
      if (!q.bot || !by || by.team === q.team) return;
      q.brain.heard = by;
      q.brain.hurtBy = by;
      q.yaw = Math.atan2(by.x - q.x, by.z - q.z);
      q.brain.look = 0;
    },
  };
}

/**
 * Where a computer player's shot goes, aiming at q from p (d m off) with gun G: the true line (a head now and then, the
 * bullet's drop and travel led), spoiled by its aim's error, a normal spread whose width is its skill, its first look's
 * looseness (tightening the longer it keeps q in view: B.track), the range, a moving target, and its hand trailing one
 * that crosses its view. (The arena bots aim the same way: arena-bots.mjs.)
 */
export function aimDir(p, q, d, G, B, rand) {
  const A = BOT.aim, moving = Math.hypot(q.vx ?? 0, q.vz ?? 0) > 2 || q.spd > 2 ? A.moving : 0;
  // how fast they cross its view (both of them moving), and its hand trailing that
  const rvx = (q.vx ?? 0) - (p.vx ?? 0), rvz = (q.vz ?? 0) - (p.vz ?? 0), lx = (q.x - p.x) / (d || 1), lz = (q.z - p.z) / (d || 1);
  const sweep = Math.min(A.sweepMax, (Math.abs(rvx * lz - rvz * lx) / Math.max(d, 2)) * (B.lag ??= A.lag[0] + rand() * (A.lag[1] - A.lag[0])) * (180 / Math.PI));
  const sigma = ((B.skill + A.loose * Math.exp(-B.track / A.settle) + d * A.range + moving + sweep) * Math.PI) / 180;
  const head = rand() < 0.15, ty = q.y + (head ? 1.42 : 1.0) + (G.drop ? (G.drop * (d / G.speed) ** 2) / 2 : 0);
  const ox = p.x, oy = p.y + EYE, oz = p.z, lead = G.speed ? d / G.speed : 0;
  let dx = q.x + (q.vx ?? 0) * lead - ox, dy = ty - oy, dz = q.z + (q.vz ?? 0) * lead - oz;
  const L = Math.hypot(dx, dy, dz);
  dx /= L; dy /= L; dz /= L;
  // its aim's error: a normal spread round the true line
  const g1 = gauss(rand) * sigma, g2 = gauss(rand) * sigma, ux = -dz, uz = dx, ul = Math.hypot(ux, uz) || 1;
  const dir = { x: dx + (ux / ul) * g1, y: dy + g2, z: dz + (uz / ul) * g1 }, dl = Math.hypot(dir.x, dir.y, dir.z);
  dir.x /= dl; dir.y /= dl; dir.z /= dl;  return dir;
}
/** A normal deviate (Box–Muller) from a uniform source. */
export function gauss(rand) { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }
