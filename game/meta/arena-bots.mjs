/**
 * Send Royale Arenas' computer players (arena-match.mjs runs them): they play the mode. In Search and Destroy the
 * attackers pick a site together and plant, the defenders hold both sites and go to defuse; in Domination they take the
 * flags their team doesn't hold; in Hardpoint they go to the hill; in Capture the Flag some go for the flag while the rest
 * guard their own, and the carrier runs home; in Kill Confirmed they grab tags near them; everywhere else they hunt.
 *
 * Fair the island's way (royale-bots.mjs): they see only in front of them (a 150° view, close by or a shot heard turns
 * them), never through walls (the bullets' own sight lines: trace.js), react like a person before the first shot, and aim
 * with the island's own error (aimDir: loose at first, tightening while they keep you in view). They walk the map's floor
 * graph (arena-map.js nav: A* over every floor and stair) and shoot real shots (royale-core.mjs fire).
 */
import { GUNS } from "../public/js/meta/royale/arsenal.js";
import { MODES, KITS } from "../public/js/meta/royale/modes.js";
import { BODY } from "../public/js/meta/royale/trace.js";
import { BOT, aimDir } from "./royale-bots.mjs";

export const ABOT = {
  think: 0.25, look: 0.25, sight: 150, notice: 18, close: 9, react: [0.3, 0.65], forget: 3, hear: 70,
  run: 8.2, walk: 4.6, replan: 3, stuckS: 1.4,
  // how often each kit is chosen (the kits a person picks from)
  kits: { rifle: 30, carbine: 15, smg: 15, shotgun: 9, marksman: 9, sniper: 8, battle: 8, lmg: 6 },
};
const EYE = 1.5, TAU = Math.PI * 2;
const PUSH = /^(take|home|return|chase|escort|site|charge|flag|hill|tag)/;
const angleTo = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export function createArenaBots(M, api) {
  const { map, W, rand } = M, MODE = MODES[M.mode], nav = map.nav();
  const bots = M.all.filter((p) => p.bot);
  const between = (a, b) => a + rand() * (b - a);
  const kitTotal = Object.values(ABOT.kits).reduce((s, w) => s + w, 0);
  for (const [i, p] of bots.entries()) {
    let r = rand() * kitTotal;
    p.kit = KITS.find((k) => (r -= ABOT.kits[k.id] ?? 0) <= 0)?.id ?? "rifle";
    p.brain = { next: rand() * ABOT.think, look: rand() * ABOT.look, skill: between(...BOT.aim.base), foe: null, seen: 0, react: 0, track: 0, lastSeen: null, strafe: 1, strafeT: 0, burst: 0, rest: 0, path: [], goal: null, goalKey: "", plannedAt: -99, stuck: 0, lastPos: null, lastPosT: 0, role: i, hold: 0, heard: null, hurtBy: null };
  }
  const eye = (q) => ({ x: q.x, y: q.y + EYE, z: q.z });
  const enemies = (p) => M.all.filter((q) => q.alive && q.team !== p.team);
  const teamBots = (p) => bots.filter((q) => q.team === p.team);
  const roleOf = (p) => teamBots(p).indexOf(p);

  /* ---------- seeing ---------- */
  function look(p) {
    const B = p.brain;
    let best = null, bd = Infinity;
    for (const q of enemies(p)) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > ABOT.sight || d > bd) continue;
      const inView = d < ABOT.close || Math.abs(angleTo(p.yaw, Math.atan2(q.x - p.x, q.z - p.z))) < BOT.view / 2 || B.heard === q || B.hurtBy === q;
      if (!inView) continue;
      if (q !== B.foe && q !== B.hurtBy && B.heard !== q && d > ABOT.notice) {
        const moving = Math.hypot(q.vx ?? 0, q.vz ?? 0) > 1.5 ? 1.5 : 1;
        if (rand() > Math.min(1, (ABOT.notice / d) ** 1.6 * moving)) continue;
      }
      if (!W.clear(eye(p), { x: q.x, y: q.y + 1, z: q.z }) && !W.clear(eye(p), { x: q.x, y: q.y + 1.5, z: q.z })) continue;
      best = q; bd = d;
    }
    if (best) {
      if (B.foe !== best) (B.foe = best), (B.react = M.t + between(...ABOT.react)), (B.track = 0);
      B.seen = M.t;
      B.lastSeen = { x: best.x, y: best.y, z: best.z, t: M.t };
    } else if (B.foe && (M.t - B.seen > ABOT.forget || !B.foe.alive)) (B.foe = null), (B.hurtBy = null);
    B.heard = null;
  }

  /* ---------- where to be ---------- */
  const spot = (x, z, r) => { const n = nav.spotNear(x, z, r, rand); return n ? { x: n.x, y: n.y, z: n.z } : { x, y: 0, z }; };
  function goalFor(p) {
    const B = p.brain, G = M.G, role = roleOf(p);
    const enemySide = () => { const list = map.spawns[1 - sideOfTeam(p)] ?? map.spawns.ffa; const s = list[Math.floor(rand() * list.length)]; return s; };
    const hunt = () => {
      if (B.lastSeen && M.t - B.lastSeen.t < 8) return ["seen", spot(B.lastSeen.x, B.lastSeen.z, 4)];
      const pool = [...map.spawns.ffa, ...map.hills.map((h) => [h.x, h.z]), ...Object.values(map.flags).map((f) => [f.x, f.z])];
      const s = MODE.rounds ? (rand() < 0.5 ? enemySide() : pool[Math.floor(rand() * pool.length)]) : pool[Math.floor(rand() * pool.length)];
      return [`roam${Math.floor(M.t / 20)}:${role}`, spot(s[0], s[1], 5)];
    };
    if (M.mode === "sd") {
      const atk = M.attackers(), ch = G.charge;
      if (p.team === atk) {
        if (ch) return ["guard", spot(ch.x, ch.z, 7)];
        const site = map.sites[siteOfRound(p)];
        return [`site${siteOfRound(p)}`, spot(site.x, site.z, site.r * 0.5)];
      }
      if (ch) return ["charge", { x: ch.x, y: ch.y, z: ch.z }];
      const names = Object.keys(map.sites), s = role === teamBots(p).length - 1 && role > 1 ? null : map.sites[names[role % names.length]];
      return s ? [`hold${role}`, spot(s.x, s.z, s.r + 4)] : hunt();
    }
    if (M.mode === "dom") {
      const keys = Object.keys(map.flags), want = keys.filter((k) => G.flags[k].owner !== p.team);
      const k = want.length ? want.sort((a, b) => Math.hypot(map.flags[a].x - p.x, map.flags[a].z - p.z) - Math.hypot(map.flags[b].x - p.x, map.flags[b].z - p.z))[role % 3 === 2 && want.length > 1 ? 1 : 0] : keys[role % keys.length];
      return [`flag${k}`, spot(map.flags[k].x, map.flags[k].z, MODE.flag.r * 0.6)];
    }
    if (M.mode === "hp") { const h = M.hillAt(); if (h) return [`hill${G.hill}`, spot(h.x, h.z, h.r * 0.7)]; }
    if (M.mode === "ctf") {
      const mine = G.ctf[p.team], theirs = G.ctf[1 - p.team], base = map.bases[p.team];
      if (theirs.by === p) return ["home", { x: base.x, y: 0, z: base.z }];
      if (mine.at === "carried" && mine.by) return ["chase", { x: mine.by.x, y: mine.by.y, z: mine.by.z }];
      if (mine.at === "dropped") return ["return", { x: mine.x, y: mine.y, z: mine.z }];
      if (role % 3 === 0) return [`guard${role}`, spot(base.x, base.z, 8)];
      if (theirs.at === "carried" && theirs.by) return ["escort", { x: theirs.by.x, y: theirs.by.y, z: theirs.by.z }];
      return ["take", { x: theirs.x, y: theirs.y, z: theirs.z }];
    }
    if (M.mode === "kc") {
      const tag = G.tags.filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < 25).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (tag) return [`tag${tag.id}`, { x: tag.x, y: tag.y, z: tag.z }];
    }
    return hunt();
  }
  const sideOfTeam = (p) => (M.spawnOf ? (Math.hypot(p.spawn[0] - map.spawns[0][0][0], p.spawn[1] - map.spawns[0][0][1]) < Math.hypot(p.spawn[0] - map.spawns[1][0][0], p.spawn[1] - map.spawns[1][0][1]) ? 0 : 1) : 0);
  /** The site the attackers go for this round (all of them, most rounds; one in five, a split). */
  function siteOfRound(p) {
    const names = Object.keys(map.sites), r = (Math.abs(Math.sin((M.G.round + 1) * 12.9898 + M.seed) * 43758.5453) % 1);
    const main = names[Math.floor(r * names.length) % names.length];
    return r > 0.8 && roleOf(p) % 2 ? names.find((n) => n !== main) ?? main : main;
  }

  /* ---------- moving on the floor graph ---------- */
  function plan(p, key, goal) {
    const B = p.brain, from = { x: p.x, y: p.y, z: p.z }, cx = map.center[0];
    B.goalKey = key;
    B.goal = goal;
    B.plannedAt = M.t;
    // across the middle and a good way: by its lane (a life's choice), not always the shortest way (where everyone meets)
    const L = map.lanes.length && (p.x - cx) * (goal.x - cx) < 0 && Math.hypot(goal.x - p.x, goal.z - p.z) > 40 ? map.lanes[(B.lane ??= Math.floor(rand() * map.lanes.length)) % map.lanes.length] : null;
    const via = L && Math.abs(L.x - p.x) > 8 ? spot(L.x, L.z, 3) : null;
    const a = via ? nav.path(from, via) : null, b = via && a ? nav.path(via, goal) : null;
    B.path = a && b ? [...a, ...b] : nav.path(from, goal) ?? [];
  }
  function step(p, tx, tz, speed, dt) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.25) return (p.spd = 0), true;
    const want = Math.atan2(dx, dz), s = Math.min(speed * dt, d);
    for (const off of [0, 0.5, -0.5, 1.1, -1.1]) {
      const a = want + off * (p.brain.side ?? 1), nx = p.x + Math.sin(a) * s, nz = p.z + Math.cos(a) * s;
      const ny = map.floorAt(nx, nz, p.y);
      if (ny - p.y > 0.62) continue;
      if (map.solidAt(nx, ny + 0.9, nz, BODY.r - 0.12) || map.solidAt(nx, ny + 1.6, nz, BODY.r - 0.12) || map.postAt(nx, ny + 1, nz, BODY.r - 0.1)) continue;
      p.x = nx; p.z = nz; p.y = ny; p.spd = speed;
      if (!p.brain.foe) p.yaw = a;
      if (off) p.brain.side = off > 0 ? 1 : -1;
      return !off && d <= s + 0.01;
    }
    p.spd = 0;
    p.brain.stuck += dt;
    return false;
  }
  function walk(p, dt, speed = ABOT.run) {
    const B = p.brain;
    if (!B.path.length) return void (p.spd = 0);
    const w = B.path[0];
    if (step(p, w.x, w.z, speed, dt) || Math.hypot(w.x - p.x, w.z - p.z) < 0.35) (B.path.shift(), (B.stuck = 0));
  }

  /* ---------- fighting ---------- */
  function gunOf(p) {
    let s = p.slots[p.cur];
    if (s && s.mag <= 0 && !(p.ammo[GUNS[s.id].ammo] > 0)) {
      const i = p.slots.findIndex((x) => x && (x.mag > 0 || p.ammo[GUNS[x.id].ammo] > 0));
      if (i >= 0 && i !== p.cur) (p.cur = i), (p.reloadAt = 0), (s = p.slots[i]);
    }
    return s;
  }
  function fight(p, dt) {
    const B = p.brain, q = B.foe, s = gunOf(p);
    if (!q || !s) return false;
    const d = Math.hypot(q.x - p.x, q.z - p.z), G = GUNS[s.id];
    p.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    if ((B.strafeT -= dt) <= 0) (B.strafe = rand() < 0.5 ? -1 : 1), (B.strafeT = between(0.5, 1.2));
    const ideal = G.cls === "shotgun" ? 6 : G.cls === "smg" || G.cls === "pistol" ? 12 : G.cls === "sniper" || G.cls === "marksman" ? Math.max(d, 40) : 22;
    const fwd = d > ideal * 1.6 ? 1 : d < ideal * 0.4 ? -1 : 0, sx = Math.cos(p.yaw) * B.strafe, sz = -Math.sin(p.yaw) * B.strafe;
    const mx = Math.sin(p.yaw) * fwd + sx * 0.8, mz = Math.cos(p.yaw) * fwd + sz * 0.8, ml = Math.hypot(mx, mz) || 1;
    // on the way to an objective they keep going while they shoot (a flag runner, a planter, a hill taker); else they strafe
    const push = PUSH.test(B.goalKey) && B.path.length && d > 7;
    if (push) walk(p, dt, ABOT.walk);
    else if (G.cls !== "sniper") step(p, p.x + (mx / ml) * 2, p.z + (mz / ml) * 2, ABOT.walk, dt);
    p.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    if (M.t - B.seen <= 0.35) B.track += dt;
    else B.track = Math.max(0, B.track - dt * 2);
    if (M.t < B.react || M.t - B.seen > 0.35 || p.reloadAt) return true;
    if (s.mag <= 0) return void api.reload(p), true;
    if (B.rest > 0) return void (B.rest -= dt), true;
    const dir = aimDir(p, q, d, G, B, rand);
    if (M.shoot(p, dir, true)) {
      if (G.auto && (B.burst = (B.burst || Math.ceil(between(3, 7))) - 1) <= 0) B.rest = between(0.18, 0.45) + d * 0.004;
      if (!G.auto && G.burst === 1) B.rest = between(0.08, 0.3) + (G.cls === "sniper" ? between(0.5, 1.2) : 0);
    }
    return true;
  }

  /* ---------- the objective in hand ---------- */
  function objective(p) {
    const G = M.G;
    if (M.mode !== "sd" || p.brain.foe) { if (G.act?.p === p) api.act(p, false); return false; }
    if (G.act?.p === p) return true; // (planting or defusing: still)
    const atk = M.attackers();
    if (!G.charge && p.team === atk) {
      const s = Object.values(map.sites).find((x) => Math.hypot(p.x - x.x, p.z - x.z) <= x.r - 0.3);
      if (s && !G.act) return api.act(p, true);
    }
    if (G.charge && !G.charge.defused && p.team !== atk && Math.hypot(p.x - G.charge.x, p.z - G.charge.z) <= MODE.charge.r && !G.act) return api.act(p, true);
    return false;
  }

  return {
    tick(dt) {
      for (const p of bots) {
        if (!p.alive) continue;
        const B = p.brain, ox = p.x, oz = p.z;
        if ((B.look -= dt) <= 0) (B.look = ABOT.look), look(p);
        if ((B.next -= dt) <= 0) {
          B.next = ABOT.think;
          const [key, goal] = goalFor(p);
          const moved = goal && B.goal && Math.hypot(goal.x - B.goal.x, goal.z - B.goal.z) > 3;
          if (key !== B.goalKey || (moved && M.t - B.plannedAt > 1) || (!B.path.length && M.t - B.plannedAt > ABOT.replan) || B.stuck > ABOT.stuckS) (plan(p, key, goal), (B.stuck = 0));
        }
        // (a flag within reach is grabbed before any fight: a runner runs)
        const grab = M.mode === "ctf" && (B.goalKey === "take" || B.goalKey === "home" || B.goalKey === "return") && B.goal && Math.hypot(B.goal.x - p.x, B.goal.z - p.z) < (B.goalKey === "home" ? 1e9 : 8); // (the carrier runs for home)
        if (grab || (!fight(p, dt) && !objective(p))) walk(p, dt, B.foe && !grab ? ABOT.walk : ABOT.run);
        p.vx = (p.x - ox) / dt; p.vz = (p.z - oz) / dt;
        // (a dropped gun underfoot, where they may be picked up)
        if (MODE.pickup && !p.slots[2]) for (const dr of M.drops.values()) if (Math.abs(dr.x - p.x) < 1.5 && Math.abs(dr.z - p.z) < 1.5) { api.pick(p, dr.id); break; }
      }
    },
    /** In a freeze: they stand on their spawns, looking the way they'll go. */
    idle() { for (const p of bots) if (p.alive) p.spd = 0; },
    spawned(p) {
      if (!p.bot) return;
      Object.assign(p.brain, { foe: null, hurtBy: null, heard: null, path: [], goal: null, goalKey: "", plannedAt: -99, stuck: 0, burst: 0, rest: 0, track: 0, lane: undefined });
    },
    heard(p, o) {
      for (const q of bots) {
        if (!q.alive || q.team === p.team || Math.hypot(q.x - o.x, q.z - o.z) > ABOT.hear) continue;
        q.brain.heard = p;
        if (!q.brain.foe) q.yaw = Math.atan2(o.x - q.x, o.z - q.z);
        if (!q.brain.lastSeen || M.t - q.brain.lastSeen.t > 4) q.brain.lastSeen = { x: o.x, y: o.y - EYE, z: o.z, t: M.t };
      }
    },
    hurt(q, by) {
      if (!q.bot || !by || by.team === q.team) return;
      q.brain.heard = by;
      q.brain.hurtBy = by;
      q.yaw = Math.atan2(by.x - q.x, by.z - q.z);
      q.brain.look = 0;
    },
  };
}
