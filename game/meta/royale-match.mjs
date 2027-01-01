/**
 * One Send Royale match, simulated (royale-worker.mjs runs it on a timer, a match a worker thread; the tests run it
 * fast-forwarded). Everything that decides anything is here: where everyone is, the rocket and the drop, the loot and
 * the chests, every shot and what it hits (the server traces it: public/js/meta/royale/trace.js), health and shield, the
 * zone, the computer players (royale-bots.mjs) and the end.
 *
 *   const M = createMatch({ id, seed, mode, catalogue, people: [{ pid, name, party, look }], bots })
 *                            (bots: a tournament's match, its own computer players by name: each leads a team)
 *   M.input(pid, msg)        a person's page: mv (where it is; w: out of a car's window, aiming there: lean.js), jump, glide, shot, pick, open, use, slot, reload, leave
 *   M.tick(dt)               a step (1/30 s); M.t is the match's clock (s since the rocket set off)
 *   M.out(pid)               what that person's page is told now: [msg…] (the snapshot at 15 Hz, and every event)
 *   M.over                   null, or { winner, places, cup } (cup: a tournament's own players as they came: it's
 *                            called once one of them alone still stands)
 *
 * The page moves its own Sendling with the Universe's physics and says where it is (mv); the match keeps it honest: no
 * faster than the fastest run (with a little banked time), no flying without a jetpack's fuel, never inside a wall. Its
 * shots come with where from and which way; the match checks the gun, the magazine and the rate, adds the gun's spread,
 * and traces the shot against everyone as they stood when it was fired (rewound up to REWIND_MS).
 */
import { createIsland } from "../public/js/meta/royale/map.js";
import { DROP, ROYALE, VEHICLE, canStow, matchPlan, outsideDps, rocketAt, zoneAt } from "../public/js/meta/royale/rules.js";
import { AMMO, GUNS, ITEMS, tank, chestLoot, spotLoot } from "../public/js/meta/royale/arsenal.js";
import { BODY, worldOf } from "../public/js/meta/royale/trace.js";
import { mulberry, seedOf } from "../public/js/helpers.js";
import { createBots } from "./royale-bots.mjs";
import { RIDE, createCore } from "./royale-core.mjs";

export { REWIND_MS, RIDE } from "./royale-core.mjs";
const SLOTS = 5, NEAR = 360, FAR_SEE = 900, OPEN_R = 3.2;
const RUN = 8.8, NITRO = 14; // m/s (player.js TUNE)
// how a page may rise: stairs and jumps on foot, a jetpack's climb, nothing in the drop; how far over its last footing
// a jump reaches (player.js TUNE: jump 9.2 m/s, gravity 26 m/s²: 1.6 m, and slack), how fast it must come down after
const CLIMB_UP = 10, JET_UP = 16, HOP = 4.5, RISE_SLACK = HOP, SINK = 3, HOP_T = 1; // (the slack a whole jump: a phone's network may send all of it at once)
// a launch pad (royale/pois.js): up as fast as it throws (its up, m/s, under the page's gravity), for as long as that lasts
const PAD_UP = 36, PAD_SLACK = 8, PAD_T = 3, PAD_G = 26;
// the jetpack: the page flies the Universe's own flight (player.js) and says how long it flew since its last move. A second
// of it buys JET_RISE m of height (its climb, and a quarter over) and carries it as far as JP.top m/s goes
const JP = ITEMS.jetpack, JET_RISE = JP.climb * 1.25;
const FLYING = new Set([6, 9]); // (a page's anim: flying, and at nitro)
const BANK = 2.5; // s of horizontal slack (a page's moves come in bunches: a phone's network holds them back, then sends them all)
const SLOW_IN = 0.6; // s a runner has to slow to a walk after they start to heal, before running puts it away
const SNAP_WAIT = 2; // s a snap waits for its page to hear it (its moves sent before then are let by, unheard: move())
/**
 * The rides (the owner, 2026-12-15: "Add in all of our vehicles for users to ride around on in the Battle Royal also and
 * allow users to shoot while riding"): each kind's top speed (m/s, its page's own vMax, with RIDE_SLACK), how far it may
 * be from one to get on it, and its air: a jump off a ramp or a crest rides up to RIDE_HOP m over its last footing and
 * hangs RIDE_HOP_T s before it must come down. A rider's shot may come from a little off the stretch ahead of it that
 * its speed covers in a moment (a moving page's shot left from where it was), in sight of its eye (royale-core.mjs).
 */
const RIDE_WADE = 1.2; // m of water a land ride rolls through (deeper: its rider is off it)
const RIDE_SLACK = 1.12, RIDE_REACH = 4.5, RIDE_SEAT = 1.6, RIDE_HOP = 14, RIDE_HOP_T = 2.5, RIDE_RISE = 30, RIDE_UP = 3;
const DROP_LAG = 0.75; // s: how far a page's drop may run ahead of the server's clock, or behind it (its lag, its frames)
/** A page's number or string as itself, never an object (whose own toString would throw in String() or Number()). */
const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.length < 32 ? Number(v) : NaN);
const str = (v) => (typeof v === "string" ? v.slice(0, 64) : typeof v === "number" ? String(v) : "");
const vec3 = (a) => (Array.isArray(a) && a.length === 3 ? a.map(num) : null);
let BOT_NAMES = null;

export function createMatch({ id, seed, mode = "solo", catalogue, people = [], botNames = [], fill = true, bots: named = null }) {
  const map = createIsland(seed, catalogue), plan = matchPlan(seed, map), W = worldOf(map);
  const rand = mulberry((seed ^ 0x51ab7e11) >>> 0);
  const teamSize = ROYALE.teams[mode] ?? 1;
  BOT_NAMES = named ? botNames.filter((name) => !named.includes(name)) : botNames; // (nobody twice)

  /* ---------- who plays: the people in their parties' teams, the computer players in the rest ---------- */
  const players = new Map(); // pid → player
  const byParty = new Map();
  for (const h of people) (byParty.get(h.party ?? h.pid) ?? byParty.set(h.party ?? h.pid, []).get(h.party ?? h.pid)).push(h);
  const teams = [];
  for (const list of byParty.values()) for (let i = 0; i < list.length; i += teamSize) teams.push(list.slice(i, i + teamSize));
  let n = 0;
  for (const name of named ?? []) teams.push([{ pid: `bot${n++}`, name, bot: true }]);
  const own = named && teams.flat().map((h) => h.pid); // (a tournament's: its people and its computer players)
  // a party's team short of its size is filled with computer players (or kept short: "just my party")
  const newPlayer = (o) => ({
    pid: o.pid, name: o.name, bot: Boolean(o.bot), look: o.look ?? null, team: o.team, hp: ROYALE.health, sh: 0,
    alive: true, state: "rocket", x: 0, y: DROP.rocketY, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, spd: 0, anim: 0,
    slots: Array(SLOTS).fill(null), cur: 0, ammo: Object.fromEntries(Object.keys(AMMO).map((k) => [k, 0])), items: {},
    jet: null, // { fuel } with a jetpack
    kills: 0, dmg: 0, place: 0, tOut: 0, zoneDebt: 0, nextShot: 0, burstLeft: 0, reloadAt: 0, using: null,
    hist: [], bank: BANK, ub: RISE_SLACK, ceil: Infinity, floorY: null, jetIdle: 0, jumped: false, lastMv: 0, sent: 0, dirty: true, out: [], gone: false, outAt: 0,
  });
  teams.forEach((list, ti) => {
    for (const h of list) players.set(h.pid, newPlayer({ ...h, team: ti }));
    if (fill) for (let k = list.length; k < teamSize; k++) players.set(`bot${n}`, newPlayer({ pid: `bot${n}`, name: botName(n++), bot: true, team: ti }));
  });
  let ti = teams.length;
  if (fill) while (players.size < ROYALE.players) {
    for (let k = 0; k < teamSize && players.size < ROYALE.players; k++) players.set(`bot${n}`, newPlayer({ pid: `bot${n}`, name: botName(n++), bot: true, team: ti }));
    ti++;
  }
  const all = [...players.values()];

  /* ---------- the loot: every spot as the seed rolled it, the chests shut ---------- */
  const drops = new Map(); // id → { id, x, y, z, items }
  map.loot.forEach((s, i) => drops.set(s.id, { id: s.id, x: s.x, y: s.y, z: s.z, items: spotLoot(seed, i) }));
  const chests = map.chests.map((c, i) => ({ ...c, i, open: false }));
  // the rides, parked as the seed put them; `by` is its rider's pid while ridden, `sh` what its shield has left, `boomAt`
  // when a broken one goes up (0: it runs), `broke` who broke it, `gone` once it has
  const vehs = new Map(map.rides.map((v) => [v.id, { ...v, by: null, sh: VEHICLE.shield, boomAt: 0, broke: null, gone: false }]));
  const burning = new Set();

  /* ---------- the broadcast: what everyone hears (kills, chests, loot taken or dropped) ---------- */
  const say = (msg, to = null) => { for (const p of to ? [to] : all) if (!p.bot) p.out.push(msg); };
  const teamOf = (p) => all.filter((q) => q.team === p.team);
  const aliveTeams = () => new Set(all.filter((p) => p.alive).map((p) => p.team));

  const M = {
    id, seed, mode, map, plan, W, t: 0, over: null, fallen: [], players, drops, chests, rand, vehs, burning,
    /* ---------- the people's pages ---------- */
    input(pid, msg) {
      const p = players.get(pid);
      if (!p || p.bot || !msg || typeof msg !== "object") return;
      if (!p.alive) return;
      switch (msg.t) {
        case "mv": return move(p, msg);
        case "ride": return msg.v == null ? getOff(p) : getOn(p, str(msg.v));
        // (a tick of the page's clock ahead is fine; a jump refused tells the page, which puts you back on the deck)
        case "jump": return p.state === "rocket" && rocketAt(plan, M.t + 0.1).over ? ((p.jumped = true), jump(p)) : void (p.dirty = true);
        case "glide": return p.state === "fall" ? glide(p) : undefined;
        case "stow": return stow(p);
        case "shot": return humanShot(p, msg);
        case "blow": return blow(p, msg); // (a gun swung in your own hand)
        case "pick": return pick(p, str(msg.id), Number.isInteger(msg.k) ? msg.k : null);
        case "open": return open(p, num(msg.i));
        case "use": return use(p, str(msg.id));
        case "stop": if (p.using) (p.using = null), (p.dirty = true); return; // (put away: they'd rather shoot, or run)
        case "slot": if (Number.isInteger(msg.i) && msg.i >= 0 && msg.i < SLOTS) (p.cur = msg.i), (p.using = null), (p.reloadAt = 0), (p.burstLeft = 0), (p.dirty = true); return;
        case "reload": return reload(p);
        case "drop": return dropSlot(p, num(msg.i));
        case "leave": return die(p, null, "left");
      }
    },
    /* ---------- a step ---------- */
    tick(dt) {
      if (M.over) return;
      M.t += dt;
      const R = rocketAt(plan, M.t);
      for (const p of all) {
        if (!p.alive) continue;
        if (p.state === "rocket") { p.x = R.x; p.y = R.y; p.z = R.z; p.yaw = R.ry; if (R.gone && M.t >= (p.offAt ??= M.t + ((seedOf(p.pid) % 1000) / 1000) * DROP.doors)) jump(p); continue; }
        if (p.bot) continue; // (the bots move below)
        // a person's page that has said nothing for a while: falls as the drop does, else stands
        if (M.t - p.lastMv > 1.5 && (p.state === "fall" || p.state === "glide")) (fallStep(p, dt, null), (p.y = Math.min(p.y, dropBand(p)[1])));
        // (on foot in the air with no word, or held up by nothing: it comes down to its floor)
        // (flying a jetpack it hangs there while the tank lasts: a page that froze for a moment goes on from where it was)
        else if (p.state === "ground" && M.t - p.lastMv > 1.5 && !hasFooting(p.x, p.y, p.z)) {
          if (p.jet?.fuel > 0 && FLYING.has(p.anim)) (p.jet.fuel = Math.max(0, p.jet.fuel - dt)), (p.jetIdle = 0), (p.dirty = true);
          else toFloor(p);
        }
      }
      bots.tick(dt);
      for (const p of all) if (p.alive && p.bot && (p.state === "fall" || p.state === "glide")) fallStep(p, dt, p.goal);
      projectiles(dt);
      wrecks();
      zone(dt);
      timers(dt);
      for (const p of all) if (p.alive) (p.hist.push([M.t, p.x, p.y, p.z]), p.hist.length > 12 && p.hist.shift());
      const alive = aliveTeams();
      if (alive.size <= 1 && M.t > 5) finish(alive.size ? [...alive][0] : null);
      else if (M.t * 1000 >= ROYALE.matchMs) finish(bestTeam());
      else if (own && decided()) call();
    },
    /** What the person's page is told now: the snapshot (its sendHz) and everything said since. */
    out(pid) {
      const p = players.get(pid);
      if (!p || p.bot) return [];
      const msgs = p.out;
      p.out = [];
      if (M.t - p.sent >= 1 / ROYALE.sendHz - 1e-6) (p.sent = M.t), msgs.push(snapshot(p));
      return msgs;
    },
    alive: () => all.filter((p) => p.alive).length,
    hello(pid) {
      const p = players.get(pid);
      if (p) p.dirty = true; // (a page back: its own state with the next snapshot)
      if (p?.ride) getOff(p); // (and on foot: a page that comes back starts off any ride)
      if (p && !p.alive && p.final) p.out.push(p.final); // (out already: its results again, after this "match")
      return { t: "match", id, seed, mode, you: pid, team: p?.team ?? null, mates: p ? teamOf(p).map((q) => ({ pid: q.pid, name: q.name, bot: q.bot })) : [], clock: M.t, players: all.length, roster: all.map((q) => [q.pid, q.name, q.bot ? 1 : 0, q.team, q.look ?? null]), opened: chests.filter((c) => c.open).map((c) => c.i), taken: [...takenIds], dropped: [...drops.values()].filter((d) => d.dropped).map((d) => ({ id: d.id, x: d.x, y: d.y, z: d.z, items: d.items })) , rides: [...vehs.values()].map((v) => [v.id, v.by, v.x, v.y, v.z, v.yaw, Math.ceil(v.sh), r2(v.boomAt), v.gone ? 1 : 0]) };
    },
    // (for the bots and the tests)
    shoot: (p, d, ads) => fire(p, d, ads, null),
    pick: (p, id) => pick(p, id),
    open: (p, i) => open(p, i),
    use: (p, id) => use(p, id),
    reload: (p) => reload(p),
    jump: (p) => jump(p),
    hurt: (p, n, by, how) => hurt(p, n, by, how),
    settle: () => settle(),
    freeNear: (x, z) => freeNear(x, z),
    blocked: (x, z) => blocked(x, z),
    all,
  };
  const takenIds = new Set();
  // the shots, the damage and the loot's pick-ups (royale-core.mjs: the arenas share them)
  const { lean, blow, pick, take, gunItem, dropSlot, dropItems, reload, humanShot, fire, hurt, projectiles } = createCore(M, { all, say, W, map, rand, drops, takenIds, bots: () => bots, die: (q, by, how, head) => die(q, by, how, head), wreck: (v, by) => wreck(v, by) });

  /* ---------- moving: the page's word, kept honest ---------- */
  function move(p, msg) {
    const [x, y, z] = vec3(msg.p) ?? [];
    if (![x, y, z].every(Number.isFinite)) return;
    lean(p, msg.w);
    if (p.state === "rocket") return void (p.dirty = true); // (its page thinks it's off: it hears it's still aboard)
    // just put back (a snap): the moves its page sent before it heard are from where it had got to, not wrong again: let
    // them by unheard, so no second snap pulls it back from where it has gone on from since (the rubber band); the first
    // move it could have made from the snap clears it, and one still far after SNAP_WAIT is checked (and snapped) again
    if (p.snapAt) {
      const s = p.snapAt, since = M.t - s.t;
      if (since < SNAP_WAIT && Math.hypot(x - s.x, z - s.z) > 1.5 + since * (p.ride ? RIDE[p.ride.kind] * RIDE_SLACK : NITRO * 1.1)) return void (p.lastMv = M.t);
      p.snapAt = null;
    }
    // the time that really passed since its last move (several in one tick: none), and a floor of it for speeds only
    const el = Math.max(0, M.t - (p.mvAt ?? M.t - 0.1)), dt = Math.max(1 / 60, el);
    p.mvAt = M.t;
    p.lastMv = M.t; // (any move is word from the page: only a silent one is brought down by the server, fallStep)
    p.jumped = true; // (its page is here, off the rocket: a match played, for its XP; a forced jump of an empty seat isn't)
    if (p.state === "fall" || p.state === "glide") return dropMove(p, msg, x, y, z, el);
    if (p.ride) return rideMove(p, msg, x, y, z, el);
    // on foot (the drop has its own: dropMove)
    const flat = Math.hypot(x - p.x, z - p.z), dy = y - p.y, ground = map.heightAt(x, z);
    // the jetpack: how long its page says it flew since its last move, never more in all than the time that passed (banked:
    // a phone's network sends its moves in bunches), nor than what's in the tank
    const fuel = p.jet ? p.jet.fuel : 0, air = Math.min(BANK, (p.jetBank ?? BANK) + el);
    const said = Math.max(0, Math.min(air, fuel, num(msg.j) || 0));
    // how fast it may go: the run (or the nitro), a second of flight worth as much more as it's faster; the slack banks only
    // the time that passed, and pays for the whole distance
    const bank = Math.min(BANK, p.bank + el + said * (JP.top / NITRO - 1)) - flat / (NITRO * 1.1);
    // how fast it may rise (its own slack), and how high: never under the ground, and never hanging in the air on nothing:
    // a hop over its last footing (or where its jetpack left it), then down at least SINK m/s
    const pad = map.padAt(p.x, p.y, p.z) ?? map.padAt(x, y, z);
    if (pad) (p.padTo = pad.y + (pad.up * pad.up) / (2 * PAD_G) + 1.5), (p.padUntil = M.t + PAD_T);
    const padOn = p.padUntil > M.t;
    const ub = Math.min(padOn ? PAD_SLACK : RISE_SLACK, p.ub + el * (padOn ? PAD_UP : CLIMB_UP) + said * JET_UP) - Math.max(0, dy);
    const footing = hasFooting(x, y, z);
    // how high it may be: a hop over its last footing, and JET_RISE m more for each second flown since. airT: how long it
    // has been up on nothing (flying gives it back)
    let ceil = p.ceil, airT = Math.max(0, (p.airT ?? 0) + el - 2 * said), burn = said;
    if (footing) (ceil = Infinity), (airT = 0);
    else {
      if (ceil === Infinity) ceil = (p.floorY ?? ground) + HOP;
      if (padOn) ceil = Math.max(ceil, p.padTo);
      ceil += said * JET_RISE;
      if (airT > HOP_T) ceil -= SINK * Math.min(Math.max(0, el - said), airT - HOP_T);
      // higher than its flight explains, with fuel left: the rest is burned, at the climb's rate (a page that never says
      // how long it flew pays all the same), and its page hears what's left
      const owe = y > ceil ? Math.min(fuel - said, (y - ceil) / JP.climb + 0.02) : 0;
      if (owe > 0) (burn += owe), (ceil += owe * JP.climb), (airT = 0), (p.dirty = true);
    }
    if (
      bank < 0 || ub < 0 || y > DROP.rocketY + 60 || y < ground - 3 ||
      (!footing && y > ceil + 0.01 && (toFloor(p), true)) ||
      dy < -80 * dt - 2 || blockedPath(p, x, y, z, flat)
    ) return snap(p);
    p.bank = bank;
    p.ub = ub;
    p.ceil = footing || padOn || !p.jet ? ceil : Math.min(ceil, y + HOP); // (height given up isn't kept for later)
    p.airT = airT;
    p.stands = footing;
    p.jetBank = air - said;
    if (footing) p.floorY = y;
    if (p.jet) {
      if (burn > 0) (p.jet.fuel = Math.max(0, p.jet.fuel - burn)), (p.jetIdle = 0);
      else p.jetIdle = (p.jetIdle ?? 0) + el;
    }
    p.vx = (x - p.x) / dt; p.vy = dy / dt; p.vz = (z - p.z) / dt;
    p.x = x; p.y = y; p.z = z;
    p.yaw = Number.isFinite(msg.r) ? msg.r : p.yaw;
    p.anim = Number.isInteger(msg.a) ? msg.a : p.anim;
    p.spd = flat / dt;
  }
  /* ---------- the rides ---------- */
  /** Gets on ride `id`: alive, on the ground, close to it, and nobody on it already (the first to ask has it). */
  function getOn(p, id) {
    const v = vehs.get(id);
    if (!v || p.ride || p.state !== "ground" || p.using) return void (v && p.out.push(vehMsg(v)));
    if (v.by || v.sh <= 0 || Math.hypot(v.x - p.x, v.z - p.z) > RIDE_REACH || Math.abs(v.y - p.y) > 3) return void p.out.push(vehMsg(v)); // (its page hears where it really is)
    v.by = p.pid;
    p.ride = v;
    p.ceil = Infinity; // (the run it has, it keeps: in seconds, so it carries from foot to ride, never fresh for getting on)
    p.airT = 0;
    say(vehMsg(v));
    return true;
  }
  /** Off it: the ride parks where its rider is (a jet ski on the sea; anything else on the ground under it). */
  function getOff(p) {
    const v = p.ride;
    if (!v) return;
    p.ride = p.leans = null;
    v.by = null;
    p.ceil = Infinity; // (on foot from here: its own hop and fall)
    p.airT = 0;
    const g = map.heightAt(p.x, p.z);
    v.x = r2(p.x); v.z = r2(p.z); v.yaw = r3(p.yaw); v.y = r2(v.kind === "jetski" || g < map.SEA_Y ? Math.max(map.SEA_Y, g) : g);
    say(vehMsg(v));
  }
  // (s: its shield; b: when it goes up, on the match's clock; k: who broke it; x: it's gone)
  const vehMsg = (v) => ({ t: "veh", id: v.id, by: v.by, p: [v.x, v.y, v.z], r: v.yaw, s: Math.ceil(v.sh), ...(v.boomAt ? { b: r2(v.boomAt), k: v.broke?.pid ?? null } : {}), ...(v.gone ? { x: 1 } : {}) });
  /** Its shield spent (core hurt): it stops for good, its rider off it, and burns till it goes up (rules.js VEHICLE). */
  function wreck(v, by) {
    if (v.boomAt || v.gone) return;
    v.sh = 0;
    v.boomAt = M.t + VEHICLE.fuse;
    v.broke = by ?? null;
    burning.add(v);
    const p = v.by == null ? null : players.get(v.by) ?? all.find((q) => q.pid === v.by);
    if (p?.ride === v) getOff(p); // (that tells everyone)
    else say(vehMsg(v));
  }
  /** The burning ones whose time is up: everyone within the blast loses their health to it, whoever's side they're on and
   *  whatever's between (a vehicle of their own takes it first). Whoever broke it has it to their name. */
  function wrecks() {
    for (const v of burning) {
      if (M.t < v.boomAt) continue;
      burning.delete(v);
      v.boomAt = 0;
      v.gone = true;
      const at = [r2(v.x), r2(v.y + 0.6), r2(v.z)];
      say({ t: "boom", p: at, g: "vehicle", r: VEHICLE.blast });
      say(vehMsg(v));
      for (const q of all) {
        if (!q.alive || q.state === "rocket" || Math.hypot(q.x - v.x, q.y - v.y, q.z - v.z) > VEHICLE.blast) continue;
        hurt(q, VEHICLE.hurt, v.broke && v.broke !== q && v.broke.team !== q.team ? v.broke : null, "vehicle", false, { raw: true, at });
      }
    }
  }
  /**
   * A rider's move: its ride's top speed (banked as a run is), up any slope it can climb at speed, into the air off a
   * crest for a while, never through a wall. A jet ski stays on the sea; anything else wades no deeper than RIDE_WADE
   * (its page gets off, swimming, before that). The ride goes where its rider goes.
   */
  function rideMove(p, msg, x, y, z, el) {
    const v = p.ride, dt = Math.max(1 / 60, el), flat = Math.hypot(x - p.x, z - p.z), dy = y - p.y, g = map.heightAt(x, z);
    const bank = Math.min(BANK, p.bank + el) - flat / (RIDE[v.kind] * RIDE_SLACK);
    const climb = Math.min(RIDE_RISE, Math.max(CLIMB_UP, (0.9 * flat) / dt));
    const ub = Math.min(RIDE_UP, p.ub + el * climb) - Math.max(0, dy);
    const water = g < map.SEA_Y;
    const footing = y - Math.max(g, water ? map.SEA_Y : g) <= RIDE_SEAT;
    let ceil = p.ceil, airT = (p.airT ?? 0) + el;
    if (footing) (ceil = Infinity), (airT = 0);
    else {
      if (ceil === Infinity) ceil = (p.floorY ?? g) + RIDE_HOP;
      if (airT > RIDE_HOP_T) ceil -= SINK * el;
    }
    if (
      bank < 0 || ub < 0 || y < (water ? map.SEA_Y : g) - 3 || (!footing && y > ceil + 0.01) || dy < -80 * dt - 2 ||
      (v.kind === "jetski" ? g > map.SEA_Y + 1 : g < map.SEA_Y - RIDE_WADE) || blockedPath(p, x, y, z, flat)
    ) return snap(p);
    p.bank = bank;
    p.ub = ub;
    p.ceil = ceil;
    p.airT = airT;
    if (footing) p.floorY = y;
    p.vx = (x - p.x) / dt; p.vy = dy / dt; p.vz = (z - p.z) / dt;
    p.x = x; p.y = y; p.z = z;
    v.x = r2(x); v.y = r2(y); v.z = r2(z);
    p.yaw = v.yaw = Number.isFinite(msg.r) ? msg.r : p.yaw;
    p.anim = Number.isInteger(msg.a) ? msg.a : p.anim;
    p.spd = flat / dt;
  }
  /**
   * A move in the drop. Across: the fall's steer or the glide's speed, banked like a walk. Down: never refused, held to
   * what its fall can do since it jumped (or opened its glider): no faster than a dive, no slower than letting go, with
   * DROP_LAG of either way. Held means moved there: a page that hovers, or lands in one move, is put where its fall has
   * really brought it (a snap), and the server never waits on it, so the two never stick apart.
   */
  function dropMove(p, msg, x, y, z, el) {
    const dt = Math.max(1 / 60, el), flat = Math.hypot(x - p.x, z - p.z);
    const vmax = p.state === "fall" ? DROP.fall.steer * 1.5 : DROP.glide.speed * 1.4;
    const bank = Math.min(BANK, p.bank + el) - flat / vmax;
    const across = bank >= 0; // (no walls in the drop, as on the page: a landing in a building is moved out of it, land())
    if (across) (p.bank = bank), (p.vx = (x - p.x) / dt), (p.vz = (z - p.z) / dt), (p.x = x), (p.z = z), (p.spd = flat / dt);
    // inside its band: where it says; outside: put on its fall's own line (not the band's edge, where the next move, a
    // round trip late, would be outside again)
    const g = (p.bot ? map.floorAt : map.standAt)(p.x, p.z, Math.max(y, p.y - 40)), [lo, hi, fast, slow] = dropBand(p); // (a place's deck stops it too, and a roof)
    const held = Math.max(g, y > hi ? slow : y < lo ? fast : y);
    p.vy = (held - p.y) / dt;
    p.y = held;
    p.yaw = Number.isFinite(msg.r) ? msg.r : p.yaw;
    p.anim = Number.isInteger(msg.a) ? msg.a : p.anim;
    if (!across || held !== y) snap(p);
    if (p.y <= g + 0.3) land(p);
    else if (p.state === "fall" && !p.stowed && p.y - g < DROP.glideAt) glide(p);
  }
  /**
   * Where its drop may be now, from where and when it jumped (or opened its glider): [lowest, highest] with DROP_LAG of
   * slack either way, then the lines themselves: [a dive's, letting go's] now.
   */
  function dropBand(p) {
    const A = p.dropAt ?? { t: M.t, y: p.y, v: 8, kind: p.state }, t = M.t - A.t;
    if (A.kind === "glide") {
      const at = (s) => A.y - DROP.glide.sink * Math.max(0, s);
      return [at(t + DROP_LAG) - 2, at(t - DROP_LAG) + 2, at(t), at(t)];
    }
    const at = (vmax, s) => A.y - fallFor(A.v, vmax, Math.max(0, s));
    return [at(DROP.fall.dive, t + DROP_LAG) - 2, at(DROP.fall.terminal, t - DROP_LAG) + 2, at(DROP.fall.dive, t), at(DROP.fall.terminal, t)];
  }
  /** How far a fall from v0 (m/s down) goes in t s, speeding up at the drop's gravity to vmax. */
  function fallFor(v0, vmax, t) {
    const G = DROP.fall.gravity, tc = Math.max(0, (vmax - v0) / G);
    return t <= tc ? v0 * t + (G / 2) * t * t : v0 * tc + (G / 2) * tc * tc + vmax * (t - tc);
  }
  /** Is something under its feet here (the ground, a place's deck or step, or the water: it swims, as on swim.js)? */
  // (a building's roof and a post's top too, as on the page: its colliders' roof, land/royale.js)
  function hasFooting(x, y, z) {
    const g = map.standAt(x, z, y);
    return y - g <= 0.6 || (g < map.SEA_Y && y <= map.SEA_Y + 0.6);
  }
  /** Down to the floor under it (over water, the water's top, where it swims): a page held up by nothing is put there. */
  function toFloor(p) {
    const g = map.standAt(p.x, p.z, p.y);
    p.y = g < map.SEA_Y ? map.SEA_Y : g;
    p.vy = 0;
    p.ceil = Infinity;
    p.airT = 0;
    p.floorY = p.y;
    p.dirty = true;
  }
  /**
   * Does a wall stand anywhere along a move (every metre of it, at the chest), not only at its end? The wall it starts in
   * doesn't count (brought down over a building, it's put inside it, toFloor: the page's walls push it out, and it may go).
   */
  function blockedPath(p, x, y, z, flat) {
    const n = Math.min(120, Math.ceil(flat)), from = map.solidAt(p.x, p.y + 1, p.z, 0.05);
    for (let k = 1; k <= n; k++) {
      const f = k / n, o = map.solidAt(p.x + (x - p.x) * f, p.y + (y - p.y) * f + 1, p.z + (z - p.z) * f, 0.05);
      if (o && o !== from) return true;
    }
    return false;
  }
  function snap(p) {
    p.out.push({ t: "snap", p: [p.x, p.y, p.z] }); // (no slack given back: a refused move earns nothing)
    if (p.state === "ground") p.snapAt = { x: p.x, z: p.z, t: M.t };
  }

  /* ---------- the drop ---------- */
  function jump(p) {
    if (p.state !== "rocket") return;
    p.state = "fall";
    p.y += DROP.deckY; // (out of the hatch in the glass floor, where the page starts its fall)
    p.vy = -8;
    p.dropAt = { t: M.t, y: p.y, v: 8, kind: "fall" }; // (its fall is held to what a fall from here can do: dropBand)
    p.lastMv = p.mvAt = M.t;
    p.bank = BANK;
    p.ub = RISE_SLACK;
    p.dirty = true;
    say({ t: "jumped", pid: p.pid });
  }
  function glide(p) {
    if (p.state !== "fall") return;
    p.state = "glide";
    p.vy = -DROP.glide.sink;
    p.dropAt = { t: M.t, y: p.y, kind: "glide" };
    p.stowed = false;
    p.dirty = true;
  }
  /** The glider put away by hand (over DROP.stowAt m up): it falls on from here, and only its own hand opens it again. */
  function stow(p) {
    if (p.state !== "glide" || !canStow(p.y - Math.max(map.SEA_Y, map.standAt(p.x, p.z, p.y)), p.stows ?? 0)) return void (p.dirty = true); // (refused: its page hears the glider is open)
    p.state = "fall";
    p.stowed = true;
    p.stows = (p.stows ?? 0) + 1;
    p.vy = -DROP.glide.sink;
    p.dropAt = { t: M.t, y: p.y, v: DROP.glide.sink, kind: "fall" };
    p.dirty = true;
  }
  function land(p) {
    p.state = "ground";
    // on a place's deck or step, or a roof, where it came down (a computer player only where it can walk on from); never
    // inside a building: the nearest free ground
    const deck = (p.bot ? map.floorAt : map.standAt)(p.x, p.z, p.y + 0.3), pad = p.bot ? BODY.r + 0.1 : 0.05;
    if (deck > map.heightAt(p.x, p.z) + 0.05 && !map.solidAt(p.x, deck + 0.9, p.z, pad) && !map.postAt(p.x, deck + 0.9, p.z, pad)) {
      p.y = deck;
      p.vx = p.vy = p.vz = 0;
      p.dirty = true;
      return;
    }
    if (blocked(p.x, p.z)) {
      const f = freeNear(p.x, p.z);
      p.x = f[0]; p.z = f[1];
      if (!p.bot) (p.out.push({ t: "snap", p: [p.x, map.heightAt(p.x, p.z), p.z] }), (p.snapAt = { x: p.x, z: p.z, t: M.t }));
    }
    p.y = map.heightAt(p.x, p.z);
    p.vx = p.vy = p.vz = 0;
    p.dirty = true;
  }
  const blocked = (x, z, pad = BODY.r + 0.1) => { const y = map.heightAt(x, z); return y < 0.3 || Boolean(map.solidAt(x, y + 0.9, z, pad) || map.postAt(x, y + 0.9, z, pad)); };
  /** The nearest free ground to (x, z): rings outward. */
  function freeNear(x, z) {
    for (let r = 1; r < 60; r += 1) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, xx = x + Math.cos(a) * r, zz = z + Math.sin(a) * r; if (!blocked(xx, zz)) return [xx, zz]; }
    return nearestLand(x, z);
  }
  function fallStep(p, dt, goal) {
    const g = map.heightAt(p.x, p.z), F = DROP.fall;
    let sx = 0, sz = 0;
    if (goal) {
      const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz) || 1, v = p.state === "glide" ? DROP.glide.speed : F.steer;
      const s = Math.min(v, d / Math.max(dt, 0.001));
      sx = (dx / d) * s; sz = (dz / d) * s;
    }
    if (p.state === "fall") {
      const dive = goal && Math.hypot(goal.x - p.x, goal.z - p.z) < (p.y - g) * 0.4;
      p.vy = Math.max(-(dive ? F.dive : F.terminal), p.vy - F.gravity * dt);
      if (!p.stowed && p.y - g < DROP.glideAt) glide(p);
    } else p.vy = -DROP.glide.sink;
    p.x += sx * dt; p.z += sz * dt; p.y += p.vy * dt;
    p.spd = Math.hypot(sx, sz);
    if (sx || sz) p.yaw = Math.atan2(sx, sz);
    const under = (p.bot ? map.floorAt : map.standAt)(p.x, p.z, p.y - p.vy * dt); // (the floor it passed: a place's deck, a roof, or the ground)
    if (p.y <= under) (p.y = under), land(p);
    if (map.heightAt(p.x, p.z) < 0 && p.state === "ground") { const near = nearestLand(p.x, p.z); p.x = near[0]; p.z = near[1]; p.y = map.heightAt(p.x, p.z); }
  }
  function nearestLand(x, z) {
    const [cx, cz] = map.center;
    for (let k = 0; k < 200; k++) { const t = k / 200, xx = x + (cx - x) * t, zz = z + (cz - z) * t; if (map.heightAt(xx, zz) > 0.5) return [xx, zz]; }
    return [cx, cz];
  }

  /* ---------- loot ---------- */
  function open(p, i) {
    const c = chests[i];
    if (!c || c.open || p.state !== "ground" || p.ride || Math.hypot(c.x - p.x, c.z - p.z) > OPEN_R || Math.abs(c.y - p.y) > 3) return false;
    c.open = true;
    say({ t: "opened", i });
    const fx = Math.sin(c.ry ?? 0) * 0.9, fz = Math.cos(c.ry ?? 0) * 0.9;
    dropItems(c.x + fx, c.y, c.z + fz, chestLoot(seed, i, c.hub));
    return true;
  }

  /* ---------- gear ---------- */
  function use(p, id) {
    const I = ITEMS[id];
    if (!I || !(p.items[id] > 0) || p.state !== "ground" || p.ride || I.kind === "jetpack") return false;
    if (I.kind === "heal" && p.hp >= I.cap) return false;
    if (I.kind === "shield" && p.sh >= I.cap) return false;
    if (I.kind === "both" && p.hp >= 100 && p.sh >= 100) return false;
    p.using = { id, done: M.t + I.use, from: M.t };
    p.dirty = true;
    return true;
  }
  function timers(dt) {
    for (const p of all) {
      if (!p.alive) continue;
      if (p.reloadAt && M.t >= p.reloadAt) {
        const s = p.slots[p.cur];
        p.reloadAt = 0;
        if (s) { const G = GUNS[s.id], want = G.mag - s.mag, got = Math.min(want, p.ammo[G.ammo]); s.mag += got; p.ammo[G.ammo] -= got; }
        p.dirty = true;
      }
      if (p.using) {
        if (p.spd > RUN * 0.8 && M.t - p.using.from > SLOW_IN) (p.using = null), (p.dirty = true); // (running stops it, once they've had a moment to slow down)
        else if (M.t >= p.using.done) {
          const I = ITEMS[p.using.id];
          p.items[p.using.id]--;
          if (I.hp) p.hp = Math.min(I.kind === "both" ? 100 : I.cap, p.hp + I.hp);
          if (I.sh) p.sh = Math.min(I.kind === "both" ? 100 : I.cap, p.sh + I.sh);
          p.using = null;
          p.dirty = true;
        }
      }
      // (the page's rule, jetpack.js: it fills again once you're off it a moment, on your feet, swimming or riding)
      if (p.jet) p.jet.fuel = tank(p.jet.fuel, dt, { flying: false, stands: Boolean(p.ride) || p.stands, idle: p.ride ? 1 : p.jetIdle });
    }
  }

  function die(q, by, how, head = false) {
    if (!q.alive) return;
    const was = q.state;
    if (q.ride) getOff(q); // (its ride stays where it fell)
    q.alive = false;
    q.hp = 0;
    q.state = "dead";
    q.using = null;
    q.outAt = M.t;
    if (own?.includes(q.pid)) M.fallen.push(q.pid);
    if (how === "left") q.gone = true;
    if (by && by !== q) by.kills++;
    const left = new Set(all.filter((p) => p.alive).map((p) => p.team));
    if (!left.has(q.team))
      for (const m of teamOf(q)) {
        m.place = left.size + 1; // (the team's place: how many teams are left, and one)
        if (m !== q && !m.bot && m.waiting) (m.waiting = false), tell(m, { t: "you", place: m.place, kills: m.kills, dmg: Math.round(m.dmg), played: m.jumped });
      }
    // what it carried, where it fell
    if (was !== "rocket") {
      const items = [];
      for (const s of q.slots) if (s) items.push(gunItem(s));
      for (const [k, v] of Object.entries(q.ammo)) if (v > 0) items.push({ kind: "ammo", id: k, n: v });
      for (const [k, v] of Object.entries(q.items)) if (v > 0) items.push({ kind: "item", id: k, n: v });
      if (q.jet) items.push({ kind: "item", id: "jetpack", n: 1 });
      // (on the floor under it, or the roof it stood on: never hanging where it fell in the air)
      // (and off a roof, where only a jetpack reaches: down to the street by it)
      const g = map.floorAt(q.x, q.z, q.y + 0.1);
      if (!q.bot && map.standAt(q.x, q.z, q.y + 0.1) > g + 2.5) { const [x, z] = freeNear(q.x, q.z); dropItems(x, map.heightAt(x, z), z, items); }
      else dropItems(q.x, q.y - g > 2.5 && !map.solidAt(q.x, q.y - 0.4, q.z, 0.35) ? g : Math.max(q.y, g), q.z, items);
    }
    say({ t: "kill", pid: q.pid, by: by?.pid ?? null, how: how ?? null, head: head ? 1 : 0, left: M.alive() });
    // (out while the team fights on: its place comes with the team's, in a "you"; wait says so)
    if (!q.bot) (q.waiting = !q.place), tell(q, { t: "out", place: q.place || null, wait: q.place ? 0 : 1, kills: q.kills, dmg: Math.round(q.dmg), by: by?.pid ?? null, how: how ?? null, played: q.jumped });
  }

  /* ---------- the zone ---------- */
  function zone(dt) {
    const Z = zoneAt(plan, M.t);
    for (const p of all) {
      if (!p.alive || p.state === "rocket") continue;
      if (Math.hypot(p.x - Z.x, p.z - Z.z) > Z.r) {
        p.tOut += dt;
        p.zoneDebt += outsideDps(p.tOut) * dt;
        if (p.zoneDebt >= 1) {
          const n = Math.floor(p.zoneDebt);
          p.zoneDebt -= n;
          p.hp -= n;
          p.dirty = true;
          if (p.hp <= 0) die(p, null, "zone");
        }
      } else p.tOut = Math.max(0, p.tOut - dt);
    }
  }

  /* ---------- the end ---------- */
  function bestTeam() {
    const score = new Map();
    for (const p of all) if (p.alive) score.set(p.team, (score.get(p.team) ?? 0) + p.hp + p.sh + p.kills * 0.01);
    return [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  function finish(team) {
    if (M.over) return;
    const cup = own && standings(); // (as they stand, before the clock puts anyone out)
    for (const p of all) if (p.alive && p.team !== team) die(p, null, "time");
    for (const p of all) if (p.team === team) p.place = 1;
    const places = all.map((p) => ({ pid: p.pid, name: p.name, bot: p.bot, team: p.team, place: p.place || 1, kills: p.kills, dmg: Math.round(p.dmg) })).sort((a, b) => a.place - b.place || b.kills - a.kills);
    M.over = { winner: team, places, t: M.t, ...(cup ? { cup } : {}) };
    say({ t: "end", winner: team, places: places.slice(0, 20), t: Math.round(M.t) });
    for (const p of all) if (!p.bot && (p.alive || p.waiting || p.team === team)) (p.waiting = false), tell(p, { t: "you", place: p.place || 1, kills: p.kills, dmg: Math.round(p.dmg), played: p.jumped });
  }
  /* a tournament's match: its own players against each other, among everyone else */
  /** Is it settled between them? One left standing at most, or computer players alone. */
  function decided() {
    const up = own.map((pid) => players.get(pid)).filter((p) => p.alive);
    return up.length <= 1 || !up.some((p) => !p.bot);
  }
  /** How they came: whoever still stands first (the more health and shield, then takedowns), then by how long each lasted; level ones share a place. */
  function standings() {
    const rows = own.map((pid) => players.get(pid)).map((p) => ({ pid: p.pid, bot: p.bot, ...(p.gone ? { gone: true } : {}), by: p.alive ? [1, Math.round(p.hp + p.sh), p.kills] : [0, p.outAt, 0] }));
    const cmp = (a, b) => b.by[0] - a.by[0] || b.by[1] - a.by[1] || b.by[2] - a.by[2];
    rows.sort(cmp);
    return rows.map(({ by, ...r }, k) => ({ ...r, place: 1 + rows.findIndex((o) => cmp(o, rows[k]) === 0) }));
  }
  /** It's called there: nobody waits for the other ninety. Whoever's still in it is placed as the worst they could finish. */
  function call() {
    const cup = standings(), left = aliveTeams().size, best = new Set(cup.filter((r) => r.place === 1).map((r) => r.pid));
    M.over = { winner: null, places: [], cup, t: M.t };
    say({ t: "end", winner: null, places: [], t: Math.round(M.t) });
    for (const p of all) if (!p.bot && (p.alive || p.waiting)) (p.waiting = false), (p.place = left), tell(p, { t: "you", place: left, ...(best.has(p.pid) ? { won: 1 } : {}), kills: p.kills, dmg: Math.round(p.dmg), played: p.jumped });
  }
  /** A person's final word (out, or its place): sent, and kept for a page that comes back (hello). */
  function tell(p, msg) {
    p.final = msg;
    p.out.push(msg);
  }
  /**
   * Every person is out, but computer teammates fight on (the match ends here: nobody's left to watch it): each person
   * still waiting for the team's place gets the worst its team can still finish, the number of teams left.
   */
  function settle() {
    const left = new Set(all.filter((q) => q.alive).map((q) => q.team)).size;
    for (const p of all) if (!p.bot && p.waiting) (p.waiting = false), (p.place = left), tell(p, { t: "you", place: left, kills: p.kills, dmg: Math.round(p.dmg), played: p.jumped });
  }

  /* ---------- what a page is told ---------- */
  function snapshot(p) {
    const near = [];
    for (const q of all) {
      if (q === p || !q.alive) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (q.team !== p.team && d > FAR_SEE && q.state !== "rocket") continue;
      if (d > NEAR && q.team !== p.team && Math.round(M.t * ROYALE.sendHz) % 3) continue; // (far off: a third as often)
      const s = q.slots[q.cur];
      near.push([q.pid, r2(q.x), r2(q.y), r2(q.z), r2(q.yaw), STATE[q.state] ?? 0, r2(q.spd), s ? s.id : 0, q.anim | 0, q.team === p.team ? Math.round(q.hp + q.sh) : -1, q.jet ? 1 : 0, ...(q.leans ? [r2(Math.atan2(q.leans.x, q.leans.z)), r2(Math.asin(Math.max(-1, Math.min(1, q.leans.y))))] : [])]); // (then a jetpack on their back; and out of a car's window, where they aim)
    }
    const msg = { t: "s", c: r2(M.t), n: M.alive(), p: near };
    if (p.dirty || p.alive === false) {
      p.dirty = false;
      msg.me = { hp: Math.max(0, Math.round(p.hp)), sh: Math.round(p.sh), sn: p.shotN ?? 0, st: p.state, p: [r2(p.x), r2(p.y), r2(p.z)], slots: p.slots, cur: p.cur, ammo: p.ammo, items: p.items, jet: p.jet ? r2(p.jet.fuel) : null, vs: p.ride ? Math.ceil(p.ride.sh) : null, using: p.using, reload: p.reloadAt ? r2(p.reloadAt - M.t) : 0, kills: p.kills, alive: p.alive, out: r2(p.tOut) };
      if (p.state !== "ground") msg.me.p = [r2(p.x), r2(p.y), r2(p.z)];
    }
    return msg;
  }

  const bots = createBots(M, { fire: (p, d, ads, from) => fire(p, d, ads, from), pick, open, use, reload, jump, glide, take });
  return M;
}

const STATE = { rocket: 1, fall: 2, glide: 3, ground: 4, dead: 5 };
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
function botName(i) {
  const N = BOT_NAMES?.length ? BOT_NAMES : ["Sender"];
  const base = N[i % N.length];
  return i < N.length ? base : `${base} ${Math.floor(i / N.length) + 1}`;
}
