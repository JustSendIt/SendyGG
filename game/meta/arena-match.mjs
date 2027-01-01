/**
 * One Send Royale Arenas match (royale-worker.mjs runs it as it runs a battle royale; the tests run it fast-forwarded): a
 * hand-laid map (public/js/meta/royale/arenas/), a mode's rules (royale/modes.js), up to ten people with computer players
 * in the empty seats (arena-bots.mjs). The same guns, shots and damage as the island's (royale-core.mjs); the same honest
 * moves (no faster than a run, no higher than a jump over the last floor, never through a wall), over floors and stairs
 * as well as the ground.
 *
 *   const M = createArenaMatch({ id, seed, mode, map, people: [{ pid, name, party, look }], botNames, fill, bots })
 *                       (bots: a tournament's own computer players by name, seated before the empty seats' own)
 *   M.input(pid, msg)   mv, shot, reload, slot, pick, kit (your kit from your next spawn: now, in a freeze), act (held:
 *                       plant or defuse the charge), leave
 *   M.tick(dt) · M.out(pid) · M.hello(pid) · M.over (null, or { winner, places, t, score })
 *
 * Round modes: a freeze (pick a kit, nobody leaves their spawn or shoots), the round (one life), a few seconds after it,
 * then the next; first to the mode's rounds wins; the sides swap at half. Score modes: a short freeze, then back a few
 * seconds after you fall (safe until you shoot or for ARENA.protect), first to the score or the most at the clock.
 */
import { ARENAS, ARENA_IDS } from "../public/js/meta/royale/arenas/index.js";
import { buildArena } from "../public/js/meta/royale/arena-map.js";
import { ARENA, KIT, LADDER, MODES, gunsFor, sideOf } from "../public/js/meta/royale/modes.js";
import { AMMO, GUNS } from "../public/js/meta/royale/arsenal.js";
import { worldOf } from "../public/js/meta/royale/trace.js";
import { mulberry } from "../public/js/helpers.js";
import { createCore } from "./royale-core.mjs";
import { createArenaBots } from "./arena-bots.mjs";

const built = new Map();
/** A map, built once a thread (its walk graph with it, when the bots first ask). */
export const arenaMap = (id) => built.get(id) ?? built.set(id, buildArena(ARENAS[id])).get(id);

const SLOTS = 5, EYE = 1.5;
// moves (player.js TUNE: run 8.8 m/s, jump 9.2 m/s against 26 m/s²: 1.6 m over the floor)
const CLIMB_UP = 10, RISE_SLACK = 1.5, HOP = 2.6, HOP_T = 0.9, SINK = 3, BANK = 2.5, FREEZE_R = 3.5;
// m/s at most on foot: the nitro (W W, player.js TUNE.nitroWalk 14) with a tenth's slack, as on the island (a run's 1.15×
// left a nitro's page snapped back each time its slack ran out: the rubber band)
const TOP = 14 * 1.1;
const SNAP_WAIT = 2; // s a snap waits for its page to hear it (its moves sent before then are let by, unheard: move())
const BLAST = { r: 14, dmg: 260 }; // the charge going off: everyone near, through nothing solid
const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.length < 32 ? Number(v) : NaN);
const str = (v) => (typeof v === "string" ? v.slice(0, 64) : typeof v === "number" ? String(v) : "");
const vec3 = (a) => (Array.isArray(a) && a.length === 3 ? a.map(num) : null);
const r2 = (v) => Math.round(v * 100) / 100;

export function createArenaMatch({ id, seed = 1, mode = "tdm", map: mapId, people = [], botNames = [], fill = true, bots: named = null }) {
  const MODE = MODES[mode];
  if (!MODE) throw new Error(`no arena mode "${mode}"`);
  const map = arenaMap(ARENAS[mapId] ? mapId : ARENA_IDS[0]), W = worldOf(map);
  const rand = mulberry((seed ^ 0x2a7e11d3) >>> 0);
  const TEAMS = MODE.teams === 2;
  const C = MODE.charge, FL = MODE.flag, HL = MODE.hill, CT = MODE.ctf, TG = MODE.tags;

  /* ---------- who plays ---------- */
  const players = new Map(), all = [];
  const newPlayer = (o, team) => {
    const p = {
      pid: o.pid, name: o.name, bot: Boolean(o.bot), look: o.look ?? null, team, hp: ARENA.health, sh: 0,
      alive: false, state: "dead", x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, spd: 0, anim: 0,
      slots: Array(SLOTS).fill(null), cur: 0, ammo: Object.fromEntries(Object.keys(AMMO).map((k) => [k, 0])), items: {}, jet: null,
      kills: 0, deaths: 0, dmg: 0, obj: 0, score: 0, level: 0, kit: "rifle", place: 0,
      nextShot: 0, burstLeft: 0, reloadAt: 0, using: null, hist: [], bank: BANK, ub: RISE_SLACK, ceil: Infinity, floorY: 0, airT: 0,
      lastMv: 0, mvAt: null, sent: 0, dirty: true, out: [], gone: false, safe: 0, hurtAt: -99, respawnAt: 0, spawn: [0, 0], ride: null,
    };
    players.set(p.pid, p);
    all.push(p);
    return p;
  };
  let n = 0;
  const pool = named ? botNames.filter((name) => !named.includes(name)) : botNames; // (nobody twice)
  const botName = () => { const N = pool.length ? pool : ["Sender"], i = n++; return i < N.length ? N[i] : `${N[i % N.length]} ${Math.floor(i / N.length) + 1}`; };
  if (TEAMS) {
    // parties stay together (filled, a party is one team's), else everyone is split evenly (just my party: two teams of it)
    const size = [0, 0];
    const groups = [];
    if (fill) { const by = new Map(); for (const h of people) (by.get(h.party ?? h.pid) ?? by.set(h.party ?? h.pid, []).get(h.party ?? h.pid)).push(h); groups.push(...[...by.values()].sort((a, b) => b.length - a.length)); }
    else for (const h of people) groups.push([h]);
    for (const g of groups) {
      // the team with room for the whole group (the emptier first), else one by one into the emptier
      const t = (size[0] <= size[1] ? [0, 1] : [1, 0]).find((k) => size[k] + g.length <= MODE.size);
      for (const h of g) { const team = t ?? (size[0] <= size[1] ? 0 : 1); newPlayer(h, team); size[team]++; }
    }
    if (named) for (const name of named) { const t = size[0] <= size[1] ? 0 : 1; newPlayer({ pid: `bot${n++}`, name, bot: true }, t); size[t]++; }
    if (fill) for (const t of [0, 1]) while (size[t] < MODE.size) (newPlayer({ pid: `bot${n}`, name: botName(), bot: true }, t), size[t]++);
  } else {
    people.forEach((h, i) => newPlayer(h, i));
    if (named) for (const name of named) newPlayer({ pid: `bot${n++}`, name, bot: true }, all.length);
    else if (fill) while (all.length < MODE.size) newPlayer({ pid: `bot${n}`, name: botName(), bot: true }, all.length);
  }

  /* ---------- the floor (dropped guns) and the broadcast ---------- */
  const drops = new Map(), takenIds = new Set();
  const say = (msg, to = null) => { for (const p of to ? [to] : all) if (!p.bot && !p.gone) p.out.push(msg); };
  const mates = (p) => all.filter((q) => q.team === p.team);

  /* ---------- the game's own state ---------- */
  const G = {
    phase: "freeze", until: 0, round: -1, score: TEAMS ? [0, 0] : null, acc: [0, 0], liveAt: 0,
    charge: null, act: null, // Search and Destroy: { site, x, y, z, boom, defused } · the plant or defuse in hand
    flags: FL ? Object.fromEntries(Object.keys(map.flags).map((k) => [k, { owner: -1, capT: -1, prog: 0 }])) : null,
    hill: -1, hillTeam: -1,
    ctf: CT ? [0, 1].map((t) => ({ team: t, at: "home", x: map.bases[t].x, y: map.bases[t].y, z: map.bases[t].z, by: null, dropAt: 0 })) : null,
    tags: [], tagN: 0,
  };
  const M = {
    id, seed, mode, map, W, t: 0, over: null, players, drops, rand, all, G, arena: true, vehs: new Map(), chests: [],
    input(pid, msg) {
      const p = players.get(pid);
      if (!p || p.bot || p.gone || !msg || typeof msg !== "object") return;
      if (msg.t === "leave") return leave(p);
      if (msg.t === "kit") return setKit(p, str(msg.id));
      if (!p.alive) return;
      switch (msg.t) {
        case "mv": return move(p, msg);
        case "shot": return G.phase === "live" ? humanShot(p, msg) : undefined;
        case "blow": return G.phase === "live" ? blow(p, msg) : undefined; // (a gun swung in your own hand)
        case "reload": return reload(p);
        case "slot": if (Number.isInteger(msg.i) && msg.i >= 0 && msg.i < SLOTS && p.slots[msg.i]) (p.cur = msg.i), (p.reloadAt = 0), (p.burstLeft = 0), (p.dirty = true); return;
        case "pick": return MODE.pickup ? pick(p, str(msg.id), Number.isInteger(msg.k) ? msg.k : null) : undefined;
        case "act": return act(p, msg.on === true || msg.on === 1);
      }
    },
    tick(dt) {
      if (M.over) return;
      M.t += dt;
      flow();
      if (M.over) return;
      for (const p of all) if (p.alive && !p.bot && M.t - p.lastMv > 1.5 && !hasFooting(p.x, p.y, p.z)) toFloor(p);
      if (G.phase === "live") bots.tick(dt);
      else bots.idle(dt);
      projectiles(dt);
      timers(dt);
      if (G.phase === "live") objectives(dt);
      for (const p of all) if (p.alive) (p.hist.push([M.t, p.x, p.y, p.z]), p.hist.length > 12 && p.hist.shift());
    },
    out(pid) {
      const p = players.get(pid);
      if (!p || p.bot) return [];
      const msgs = p.out;
      p.out = [];
      if (M.t - p.sent >= 1 / ARENA.sendHz - 1e-6) (p.sent = M.t), msgs.push(snapshot(p));
      // the scoreboard, every 2 s: [pid, takedowns, times down, score, up (1/0), objectives]
      if (M.t - (p.boardAt ?? -9) >= 2) (p.boardAt = M.t), msgs.push({ t: "board", b: all.map((q) => [q.pid, q.kills, q.deaths, scoreOf(q), q.alive ? 1 : 0, q.obj]) });
      return msgs;
    },
    alive: () => all.filter((p) => p.alive).length,
    hello(pid) {
      const p = players.get(pid);
      if (p) p.dirty = true;
      if (p?.alive) p.out.push({ t: "spawn", p: [p.x, p.y, p.z], r: p.yaw });
      if (p?.final) p.out.push(p.final);
      return {
        t: "match", arena: true, id, seed, mode, map: map.id, you: pid, team: p?.team ?? null, clock: M.t, players: all.length,
        mates: p ? mates(p).map((q) => ({ pid: q.pid, name: q.name, bot: q.bot })) : [],
        roster: all.map((q) => [q.pid, q.name, q.bot ? 1 : 0, q.team, q.look ?? null]),
        dropped: [...drops.values()].map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, items: d.items })), opened: [], taken: [], rides: [],
      };
    },
    settle() { for (const p of all) if (!p.bot && !p.final) tell(p, result(p, null)); },
    // (for the bots and the tests)
    shoot: (p, d, ads) => G.phase === "live" && fire(p, d, ads, null),
    act: (p, on) => act(p, on),
    pick: (p, id) => MODE.pickup && pick(p, id),
    reload: (p) => reload(p),
    hurt: (p, n, by, how) => hurt(p, n, by, how),
    attackers: () => attackTeam(),
    hillAt: () => (G.hill >= 0 ? map.hills[G.hill] : null),
    spawnOf: (p) => spawnFor(p),
  };
  const { blow, pick, gunItem, dropItems, reload, humanShot, fire, hurt, projectiles } = createCore(M, { all, say, W, map, rand, drops, takenIds, bots: () => bots, die: (q, by, how, head) => die(q, by, how, head) });

  /* ---------- the flow: freeze, live, after; rounds or the clock ---------- */
  function flow() {
    if (G.round < 0) return MODE.rounds ? startRound() : startScore();
    if (G.phase === "freeze" && M.t >= G.until) {
      G.phase = "live";
      G.liveAt = M.t;
      G.until = M.t + (MODE.rounds ? MODE.roundS : MODE.timeS);
      say({ t: "round", n: G.round, ph: "live" });
      return;
    }
    if (G.phase === "live") {
      if (MODE.rounds) roundCheck();
      else {
        for (const p of all) if (!p.alive && !p.gone && p.respawnAt && M.t >= p.respawnAt) spawn(p);
        if (M.t >= G.until) finish(leader());
      }
      return;
    }
    if (G.phase === "post" && M.t >= G.until) startRound();
  }
  function startRound() {
    G.round++;
    G.phase = "freeze";
    G.until = M.t + ARENA.freeze;
    G.charge = null;
    G.act = null;
    for (const d of drops.keys()) takenIds.add(d);
    drops.clear();
    const order = shuffled(all);
    for (const p of order) if (!p.gone) spawn(p, true);
    say({ t: "round", n: G.round, ph: "freeze", until: ARENA.freeze, atk: C ? attackTeam() : null, half: MODE.half && G.round === MODE.half ? 1 : 0, clear: 1 });
  }
  function startScore() {
    G.round = 0;
    G.phase = "freeze";
    G.until = M.t + Math.min(4, ARENA.freeze);
    for (const p of shuffled(all)) if (!p.gone) spawn(p, true);
    say({ t: "round", n: 0, ph: "freeze", until: Math.min(4, ARENA.freeze) });
  }
  /** The team attacking this round (Search and Destroy): the one on side 0. */
  const attackTeam = () => (sideOf(mode, 0, Math.max(0, G.round)) === 0 ? 0 : 1);
  const aliveOf = (t) => all.filter((p) => p.alive && p.team === t);
  function roundCheck() {
    const a = [aliveOf(0).length, aliveOf(1).length];
    if (C) {
      const atk = attackTeam(), def = 1 - atk, ch = G.charge;
      if (ch && !ch.defused && M.t >= ch.boom) return boom(ch, atk);
      if (ch) { if (!a[def]) return endRound(atk, "down"); return; } // (planted: the defenders must stop it, the clock waits)
      if (!a[atk]) return endRound(def, "down");
      if (!a[def]) return endRound(atk, "down");
      if (M.t >= G.until) return endRound(def, "time");
      return;
    }
    if (!a[0] || !a[1]) return endRound(a[0] ? 0 : a[1] ? 1 : null, "down");
    if (M.t >= G.until) {
      if (a[0] !== a[1]) return endRound(a[0] > a[1] ? 0 : 1, "time");
      const hp = (t) => aliveOf(t).reduce((s, p) => s + p.hp, 0);
      return endRound(hp(0) === hp(1) ? null : hp(0) > hp(1) ? 0 : 1, "time");
    }
  }
  function endRound(win, why) {
    G.phase = "post";
    G.until = M.t + ARENA.between;
    G.act = null;
    if (win != null) G.score[win]++;
    say({ t: "round", n: G.round, ph: "post", win, why, sc: G.score.slice() });
    if (win != null && G.score[win] >= MODE.to) finish(win);
  }
  function boom(ch, atk) {
    say({ t: "boom", p: [r2(ch.x), r2(ch.y + 0.4), r2(ch.z)], g: "charge" });
    for (const q of all) {
      if (!q.alive) continue;
      const d = Math.hypot(q.x - ch.x, q.y - ch.y, q.z - ch.z);
      if (d > BLAST.r || !W.clear({ x: ch.x, y: ch.y + 0.5, z: ch.z }, { x: q.x, y: q.y + 1, z: q.z })) continue;
      hurt(q, Math.round(BLAST.dmg * (1 - d / BLAST.r)), null, "charge");
    }
    G.charge.done = true;
    endRound(atk, "charge");
  }
  /** The best placed when the clock runs out: a team (or a player, alone), or null on a tie. */
  function leader() {
    if (TEAMS) return G.score[0] === G.score[1] ? null : G.score[0] > G.score[1] ? 0 : 1;
    const s = standings();
    return s.length > 1 && s[0].score === s[1].score ? null : s[0]?.team ?? null;
  }
  const standings = () => [...all].sort((a, b) => scoreOf(b) - scoreOf(a) || b.kills - a.kills || a.deaths - b.deaths);
  // a player's score: Gun Game's level, free for all's takedowns, and in the team modes 100 a takedown and 150 an
  // objective (a plant, a defuse, a capture, a confirmed tag, a hill tick), so the scoreboard ranks who helped most
  const scoreOf = (p) => (mode === "gun" ? p.level : mode === "ffa" ? p.score : TEAMS ? p.kills * 100 + p.obj * 150 : p.score);

  /* ---------- spawning ---------- */
  function spawnFor(p) {
    const side = sideOf(mode, p.team, Math.max(0, G.round));
    if (MODE.rounds || (G.phase === "freeze" && TEAMS)) {
      const list = map.spawns[side], i = Math.max(0, mates(p).filter((q) => !q.gone).indexOf(p));
      return list[(i + Math.max(0, G.round) * 3) % list.length];
    }
    // back in a match: the spot furthest from danger (its side's, and the open spots on its own half; anywhere alone)
    const half = (x) => (side === 0 ? x < map.center[0] + 6 : x > map.center[0] - 6);
    const cands = TEAMS ? [...map.spawns[side], ...map.spawns.ffa.filter(([x]) => half(x))] : [...map.spawns.ffa, ...map.spawns[0], ...map.spawns[1]];
    let best = cands[0], bs = -Infinity;
    for (const s of cands) {
      let near = Infinity;
      for (const q of all) {
        if (!q.alive || q === p) continue;
        const d = Math.hypot(q.x - s[0], q.z - s[1]);
        if (q.team === p.team) { if (d < 1.2) near = -1; continue; }
        near = Math.min(near, d - (d < 40 && W.clear({ x: q.x, y: q.y + EYE, z: q.z }, { x: s[0], y: 1.2, z: s[1] }) ? 25 : 0));
      }
      const sc = Math.min(near, 80) + rand() * 6;
      if (sc > bs) (bs = sc), (best = s);
    }
    return best;
  }
  function spawn(p, fresh = false) {
    const [x, z, yaw] = spawnFor(p);
    p.x = x; p.z = z; p.y = map.standAt(x, z); p.yaw = yaw;
    p.vx = p.vy = p.vz = p.spd = 0;
    p.alive = true; p.state = "ground"; p.hp = ARENA.health; p.sh = 0;
    p.ceil = Infinity; p.airT = 0; p.floorY = p.y; p.bank = BANK; p.ub = RISE_SLACK; p.mvAt = M.t; p.lastMv = M.t; p.hist = [];
    p.snapAt = { x: p.x, z: p.z, t: M.t }; // (a spawn is a snap: its page's moves from where it died are let by, unheard)
    p.reloadAt = 0; p.burstLeft = 0; p.nextShot = M.t + 0.3; p.respawnAt = 0; p.spawn = [x, z];
    p.safe = !fresh && !MODE.rounds ? M.t + ARENA.protect : 0;
    p.hurtAt = -99;
    if (fresh || !MODE.rounds) loadout(p);
    p.dirty = true;
    if (!p.bot) p.out.push({ t: "spawn", p: [r2(x), r2(p.y), r2(z)], r: yaw });
    bots.spawned(p);
  }
  function loadout(p) {
    const guns = gunsFor(mode, { kit: p.kit, round: Math.max(0, G.round), level: p.level });
    p.slots = Array(SLOTS).fill(null);
    for (const k of Object.keys(p.ammo)) p.ammo[k] = 0;
    guns.forEach((g, i) => { const Gn = GUNS[g]; p.slots[i] = { id: g, rarity: 0, mag: Gn.mag }; p.ammo[Gn.ammo] += Gn.mag * ARENA.reserve; });
    p.cur = 0;
    p.dirty = true;
  }
  function setKit(p, k) {
    if (MODE.kits !== "pick" || !KIT[k]) return;
    p.kit = k;
    // in a freeze, at once (still on its spawn); else from its next spawn
    if (p.alive && G.phase === "freeze") loadout(p);
    p.dirty = true;
  }

  /* ---------- moving (the island's rules, over floors) ---------- */
  function hasFooting(x, y, z) { const f = map.floorAt(x, z, y); return y - f <= 0.6 && y >= f - 0.4; }
  function toFloor(p) {
    p.y = map.floorAt(p.x, p.z, p.y);
    p.vy = 0; p.ceil = Infinity; p.airT = 0; p.floorY = p.y; p.dirty = true;
  }
  function move(p, msg) {
    const [x, y, z] = vec3(msg.p) ?? [];
    if (![x, y, z].every(Number.isFinite)) return;
    // just put back (a snap): the moves its page sent before it heard are from where it had got to, not wrong again: let
    // them by unheard, so no second snap pulls it back from where it has gone on from since (the rubber band); the first
    // move it could have made from the snap clears it, and one still far after SNAP_WAIT is checked (and snapped) again
    if (p.snapAt) {
      const s = p.snapAt, since = M.t - s.t;
      if (since < SNAP_WAIT && Math.hypot(x - s.x, z - s.z) > 1.5 + since * TOP) return void (p.lastMv = M.t);
      p.snapAt = null;
    }
    const el = Math.max(0, M.t - (p.mvAt ?? M.t - 0.1)), dt = Math.max(1 / 60, el);
    p.mvAt = M.t;
    p.lastMv = M.t;
    const flat = Math.hypot(x - p.x, z - p.z), dy = y - p.y;
    const bank = Math.min(BANK, p.bank + el) - flat / TOP;
    const ub = Math.min(RISE_SLACK, p.ub + el * CLIMB_UP) - Math.max(0, dy);
    const floor = map.floorAt(x, z, y), footing = y - floor <= 0.6 && y >= floor - 0.4;
    let ceil = p.ceil, airT = (p.airT ?? 0) + el;
    if (footing) (ceil = Infinity), (airT = 0);
    else {
      if (ceil === Infinity) ceil = (p.floorY ?? floor) + HOP;
      if (airT > HOP_T) ceil -= SINK * el;
    }
    const held = G.phase === "freeze" && Math.hypot(x - p.spawn[0], z - p.spawn[1]) > FREEZE_R;
    if (
      bank < 0 || ub < 0 || held || y < -1 || y > 40 || x < 0 || z < 0 || x > map.size[0] || z > map.size[1] ||
      (!footing && y > ceil + 0.01 && (toFloor(p), true)) || dy < -80 * dt - 2 || blockedPath(p, x, y, z, flat)
    ) return snap(p);
    p.bank = bank; p.ub = ub; p.ceil = ceil; p.airT = airT;
    if (footing) p.floorY = y;
    p.vx = (x - p.x) / dt; p.vy = dy / dt; p.vz = (z - p.z) / dt;
    p.x = x; p.y = y; p.z = z;
    p.yaw = Number.isFinite(msg.r) ? msg.r : p.yaw;
    p.anim = Number.isInteger(msg.a) ? msg.a : p.anim;
    p.spd = flat / dt;
    if (G.act?.p === p && Math.hypot(x - G.act.x, z - G.act.z) > 0.8) G.act = null; // (a plant or a defuse needs you still)
  }
  /** A wall anywhere along a move (every 20 cm at the waist: the arenas' walls are thin)? The box it starts in doesn't count. */
  function blockedPath(p, x, y, z, flat) {
    const k = Math.min(200, Math.ceil(flat / 0.2)), from = map.solidAt(p.x, p.y + 1, p.z, 0.02);
    for (let i = 1; i <= k; i++) {
      const f = i / k, o = map.solidAt(p.x + (x - p.x) * f, p.y + (y - p.y) * f + 1, p.z + (z - p.z) * f, 0.02);
      if (o && o !== from) return true;
    }
    return false;
  }
  function snap(p) { p.out.push({ t: "snap", p: [p.x, p.y, p.z] }); p.snapAt = { x: p.x, z: p.z, t: M.t }; }

  /* ---------- reloads and health ---------- */
  function timers(dt) {
    for (const p of all) {
      if (!p.alive) continue;
      if (p.reloadAt && M.t >= p.reloadAt) {
        const s = p.slots[p.cur];
        p.reloadAt = 0;
        if (s) { const Gn = GUNS[s.id], got = Math.min(Gn.mag - s.mag, p.ammo[Gn.ammo]); s.mag += got; p.ammo[Gn.ammo] -= got; }
        p.dirty = true;
      }
      if (MODE.regen && p.hp < ARENA.health && M.t - p.hurtAt > ARENA.regen.after) (p.hp = Math.min(ARENA.health, p.hp + ARENA.regen.rate * dt)), (p.dirty = true);
    }
  }

  /* ---------- the objectives ---------- */
  function act(p, on) {
    if (!on) { if (G.act?.p === p) G.act = null; return false; }
    if (!C || G.phase !== "live" || !p.alive || G.act) return false;
    const atk = attackTeam(), ch = G.charge;
    if (!ch && p.team === atk) {
      const site = Object.entries(map.sites).find(([, s]) => Math.hypot(p.x - s.x, p.z - s.z) <= s.r && Math.abs(p.y - (s.y ?? 0)) < 2.5);
      if (!site) return false;
      G.act = { p, kind: "plant", site: site[0], x: p.x, z: p.z, from: M.t, done: M.t + C.plant };
    } else if (ch && !ch.done && !ch.defused && p.team !== atk && Math.hypot(p.x - ch.x, p.z - ch.z) <= C.r + 0.6 && Math.abs(p.y - ch.y) < 1.5) {
      G.act = { p, kind: "defuse", x: p.x, z: p.z, from: M.t, done: M.t + C.defuse };
    } else return false;
    say({ t: "act", pid: p.pid, kind: G.act.kind, s: G.act.done - M.t });
    return true;
  }
  function objectives(dt) {
    // the charge: a plant or a defuse in hand
    const A = G.act;
    if (A && (!A.p.alive || G.phase !== "live")) G.act = null;
    else if (A && M.t >= A.done) {
      G.act = null;
      if (A.kind === "plant") {
        G.charge = { site: A.site, x: A.p.x, y: A.p.y, z: A.p.z, boom: M.t + C.fuse, by: A.p.pid };
        A.p.obj++;
        say({ t: "planted", site: A.site, by: A.p.pid, p: [r2(A.p.x), r2(A.p.y), r2(A.p.z)], s: C.fuse });
      } else {
        G.charge.defused = true;
        A.p.obj++;
        say({ t: "defused", by: A.p.pid });
        return endRound(1 - attackTeam(), "defused");
      }
    }
    // Domination: each flag goes to the team alone on it (faster with more of them), and scores while held
    if (FL) {
      for (const [k, F] of Object.entries(G.flags)) {
        const at = map.flags[k], on = [0, 0];
        for (const p of all) if (p.alive && Math.hypot(p.x - at.x, p.z - at.z) <= FL.r && Math.abs(p.y - (at.y ?? 0)) < 2.5) on[p.team]++; // (on its floor, not a roof above)
        if (on[0] && on[1]) continue;
        const T = on[0] ? 0 : on[1] ? 1 : -1;
        if (T < 0 || F.owner === T) { F.prog = Math.max(0, F.prog - dt / FL.cap); if (F.prog === 0) F.capT = -1; continue; }
        if (F.capT !== T) (F.capT = T), (F.prog = 0);
        F.prog += (dt / FL.cap) * Math.min(2, 1 + 0.35 * (on[T] - 1));
        if (F.prog >= 1) {
          F.owner = T; F.prog = 0; F.capT = -1;
          for (const p of all) if (p.alive && p.team === T && Math.hypot(p.x - at.x, p.z - at.z) <= FL.r) p.obj++;
          say({ t: "flag", k, team: T });
        }
      }
      for (const F of Object.values(G.flags)) if (F.owner >= 0) G.acc[F.owner] += FL.rate * dt;
      bank();
    }
    // Hardpoint: the hill moves every `every` s; a team alone on it scores
    if (HL && map.hills.length) {
      const h = Math.floor((M.t - G.liveAt) / HL.every) % map.hills.length;
      if (h !== G.hill) (G.hill = h), say({ t: "hill", i: h });
      const at = map.hills[h], on = [0, 0];
      for (const p of all) if (p.alive && Math.hypot(p.x - at.x, p.z - at.z) <= at.r && Math.abs(p.y - (at.y ?? 0)) < 2.5) on[p.team]++;
      G.hillTeam = on[0] && on[1] ? 2 : on[0] ? 0 : on[1] ? 1 : -1;
      if (G.hillTeam === 0 || G.hillTeam === 1) (G.acc[G.hillTeam] += HL.rate * dt), bank();
    }
    // Capture the Flag
    if (CT) {
      for (const F of G.ctf) {
        if (F.at === "carried") { const b = F.by; if (b?.alive) (F.x = b.x), (F.y = b.y), (F.z = b.z); else drop(F); }
        if (F.at === "dropped" && M.t - F.dropAt > CT.back) home(F, null);
      }
      for (const p of all) {
        if (!p.alive) continue;
        const E = G.ctf[1 - p.team], O = G.ctf[p.team], base = map.bases[p.team];
        if (E.at !== "carried" && Math.hypot(p.x - E.x, p.z - E.z) <= CT.r && Math.abs(p.y - E.y) < 2) (E.at = "carried"), (E.by = p), say({ t: "ctf", k: "took", team: E.team, pid: p.pid });
        if (O.at === "dropped" && Math.hypot(p.x - O.x, p.z - O.z) <= CT.r && Math.abs(p.y - O.y) < 2) home(O, p);
        if (E.by === p && O.at === "home" && Math.hypot(p.x - base.x, p.z - base.z) <= CT.r + 0.6) {
          G.score[p.team]++;
          p.obj++;
          home(E, null, true);
          say({ t: "ctf", k: "scored", team: p.team, pid: p.pid, sc: G.score.slice() });
          if (G.score[p.team] >= MODE.to) return finish(p.team);
        }
      }
    }
    // Kill Confirmed: a fallen player's tag, taken by a foe (it counts) or a mate (it doesn't)
    if (TG) {
      G.tags = G.tags.filter((g) => M.t < g.until);
      for (const p of all) {
        if (!p.alive) continue;
        for (let i = G.tags.length - 1; i >= 0; i--) {
          const g = G.tags[i];
          if (Math.hypot(p.x - g.x, p.z - g.z) > TG.r || Math.abs(p.y - g.y) > 2) continue;
          G.tags.splice(i, 1);
          const confirm = g.team !== p.team;
          if (confirm) (G.score[p.team]++, p.obj++);
          say({ t: "tag", id: g.id, k: confirm ? "confirmed" : "denied", pid: p.pid, sc: G.score.slice() });
          if (confirm && G.score[p.team] >= MODE.to) return finish(p.team);
        }
      }
    }
  }
  /** Whole points from the flags' and the hill's running count into the score (and the end, at the mode's score). */
  function bank() {
    for (const t of [0, 1]) {
      const w = Math.floor(G.acc[t]);
      if (w > 0) (G.acc[t] -= w), (G.score[t] = Math.min(MODE.to, G.score[t] + w));
    }
    if (G.score[0] >= MODE.to || G.score[1] >= MODE.to) finish(G.score[0] >= MODE.to ? 0 : 1);
  }
  function drop(F) {
    F.at = "dropped";
    F.dropAt = M.t;
    F.y = map.floorAt(F.x, F.z, F.y + 0.3);
    F.by = null;
    say({ t: "ctf", k: "dropped", team: F.team, p: [r2(F.x), r2(F.y), r2(F.z)] });
  }
  function home(F, p, quiet = false) {
    F.at = "home"; F.by = null; F.x = map.bases[F.team].x; F.z = map.bases[F.team].z; F.y = map.bases[F.team].y;
    if (p) p.obj++;
    if (!quiet) say({ t: "ctf", k: "home", team: F.team, pid: p?.pid ?? null });
  }

  /* ---------- falling ---------- */
  function die(q, by, how, head = false) {
    if (!q.alive) return;
    q.alive = false; q.hp = 0; q.state = "dead"; q.deaths++; q.reloadAt = 0; q.using = null;
    if (G.act?.p === q) G.act = null;
    const foe = by && by !== q && by.team !== q.team ? by : null;
    if (foe) {
      foe.kills++;
      if (mode === "tdm") G.score[foe.team]++;
      if (mode === "ffa") foe.score++;
      if (mode === "gun") {
        foe.level++;
        foe.score = foe.level;
        if (foe.level >= LADDER.length) { say(killMsg(q, by, how, head)); return finish(foe.team); }
        loadout(foe); // (the next gun, at once)
        say({ t: "level", pid: foe.pid, level: foe.level, gun: LADDER[foe.level] });
      }
    }
    if (MODE.pickup) { const s = q.slots[q.cur] ?? q.slots.find(Boolean); if (s) { const Gn = GUNS[s.id]; dropItems(q.x, map.floorAt(q.x, q.z, q.y + 0.3), q.z, [gunItem(s), { kind: "ammo", id: Gn.ammo, n: Math.max(Gn.mag, q.ammo[Gn.ammo]) }]); } }
    if (TG) G.tags.push({ id: G.tagN++, team: q.team, x: q.x, y: map.floorAt(q.x, q.z, q.y + 0.3), z: q.z, until: M.t + TG.life });
    if (CT) for (const F of G.ctf) if (F.by === q) drop(F);
    if (!MODE.rounds && !q.gone) q.respawnAt = M.t + MODE.respawn;
    q.dirty = true;
    say(killMsg(q, by, how, head));
    if (mode === "tdm" && foe && G.score[foe.team] >= MODE.to) return finish(foe.team);
    if (mode === "ffa" && foe && foe.score >= MODE.to) return finish(foe.team);
  }
  const killMsg = (q, by, how, head) => ({ t: "kill", pid: q.pid, by: by?.pid ?? null, how: how ?? null, head: head ? 1 : 0, left: TEAMS ? [aliveOf(0).length, aliveOf(1).length] : M.alive(), sc: G.score?.slice() });
  function leave(p) {
    if (p.gone) return;
    if (p.alive) die(p, null, "left");
    p.gone = true;
    p.respawnAt = 0;
    // (everyone on the other side has left, or everyone else: whoever's still there has won it, and isn't left alone till the time's up)
    const sides = new Set(all.filter((q) => !q.gone).map((q) => q.team));
    if (sides.size === 1) finish([...sides][0]);
  }

  /* ---------- the end ---------- */
  function finish(winner) {
    if (M.over) return;
    G.phase = "over";
    G.act = null;
    const order = standings();
    const places = order.map((p, i) => ({ pid: p.pid, name: p.name, bot: p.bot, team: p.team, place: placeOf(p, winner, i), ...(p.gone ? { gone: true } : {}), kills: p.kills, deaths: p.deaths, score: scoreOf(p), obj: p.obj, dmg: Math.round(p.dmg) }));
    M.over = { winner, places, t: M.t, score: G.score?.slice() ?? null };
    say({ t: "end", winner, sc: G.score?.slice() ?? null, places: places.slice(0, 12) });
    for (const p of all) if (!p.bot && !p.final) tell(p, result(p, winner));
  }
  function placeOf(p, winner, i) {
    if (TEAMS) return winner == null ? 2 : p.team === winner ? 1 : 2;
    return i + 1;
  }
  function result(p, winner) {
    const i = standings().indexOf(p);
    return { t: "you", place: M.over ? placeOf(p, winner, i) : TEAMS ? 2 : i + 1, won: winner != null && p.team === winner, kills: p.kills, deaths: p.deaths, dmg: Math.round(p.dmg), score: scoreOf(p), obj: p.obj, sc: G.score?.slice() ?? null, played: p.lastMv > 0 || p.kills > 0 || p.deaths > 0 };
  }
  function tell(p, msg) { p.final = msg; p.out.push(msg); }

  /* ---------- what a page is told ---------- */
  function gameState(p) {
    const g = { ph: G.phase, c: Math.max(0, Math.ceil(G.until - M.t)), r: G.round };
    if (G.score) g.sc = G.score;
    else { const s = standings(); g.ld = s[0] ? [s[0].pid, scoreOf(s[0])] : null; }
    if (C) {
      g.atk = attackTeam();
      if (G.charge) g.ch = [G.charge.site, r2(G.charge.x), r2(G.charge.y), r2(G.charge.z), G.charge.defused ? -1 : Math.max(0, Math.ceil(G.charge.boom - M.t))];
      if (G.act) g.act = [G.act.p.pid, G.act.kind, r2((M.t - G.act.from) / (G.act.done - G.act.from))];
    }
    if (FL) g.fl = Object.values(G.flags).map((F) => [F.owner, r2(F.prog), F.capT]);
    if (HL) (g.hl = G.hill), (g.ht = G.hillTeam), (g.hn = Math.max(0, Math.ceil(HL.every - ((M.t - G.liveAt) % HL.every))));
    if (CT) g.cf = G.ctf.map((F) => [F.at === "home" ? 0 : F.at === "carried" ? 1 : 2, r2(F.x), r2(F.y), r2(F.z), F.by?.pid ?? null]);
    if (TG) g.tg = G.tags.map((t) => [t.id, t.team, r2(t.x), r2(t.y), r2(t.z)]);
    void p;
    return g;
  }
  function snapshot(p) {
    const near = [];
    for (const q of all) {
      if (q === p || !q.alive) continue;
      const s = q.slots[q.cur];
      near.push([q.pid, r2(q.x), r2(q.y), r2(q.z), r2(q.yaw), 4, r2(q.spd), s ? s.id : 0, q.anim | 0, q.team === p.team ? Math.round(q.hp) : -1]);
    }
    const msg = { t: "s", c: r2(M.t), n: M.alive(), p: near, g: gameState(p) };
    if (p.dirty || !p.alive) {
      p.dirty = false;
      msg.me = { hp: Math.max(0, Math.round(p.hp)), sh: 0, sn: p.shotN ?? 0, st: p.state, p: [r2(p.x), r2(p.y), r2(p.z)], slots: p.slots, cur: p.cur, ammo: p.ammo, items: {}, jet: null, using: null, reload: p.reloadAt ? r2(p.reloadAt - M.t) : 0, kills: p.kills, deaths: p.deaths, alive: p.alive, kit: p.kit, level: p.level, score: scoreOf(p), safe: p.safe > M.t ? r2(p.safe - M.t) : 0, back: !p.alive && p.respawnAt ? r2(Math.max(0, p.respawnAt - M.t)) : 0, side: sideOf(mode, p.team, Math.max(0, G.round)) };
    }
    return msg;
  }
  function shuffled(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const bots = createArenaBots(M, { fire: (p, d, ads, from) => fire(p, d, ads, from), act, pick, reload });
  return M;
}
