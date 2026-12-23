// The Sendlands' rooms: every building's inside, and the stations of the daily loop played there (SPEC.md "Rooms").
// Pure data and maths, shared by the server (game/meta/citadel.mjs: the `work` act and its quest step, "at the Vault"
// counting inside the Vault), the client (js/meta/land/rooms-3d.js draws a room, takes you in and out, and plays each
// station) and the tests.
//
// A room is a pocket under its own building. Its way in lies exactly under the building's door (the same x and y, only
// lower), so the server, which keeps where heroes are in two dimensions, sees no jump going in or coming out, and a
// hero inside the Vault is at the Vault by where it stands. The pocket runs `d` metres in from the door (for the
// Citadel's buildings: away from the Send Flame, under the building), `w` across, `h` floor to ceiling; its floor is
// BELOW metres under the lowest ground over it. An open room (the Sage's Garden, Barter Row, the Shrine of Return) has
// no pocket: its stations stand in the town as it is, on its ground.
//
// A room's own frame: `lx` across (+ to your left as you walk in: facing +z, three.js's +x is screen-left), `ld` in from the door. toWorld turns it into the
// land's (x, y); a three.js group at the door turned by `ry` (rotation.y) maps its local (x, z) = (lx, ld) the same way.
//
//   ROOMS                   [{ id, kind, name, anchor, door: [x, y], ry, w, d, h, floor, keeper, open }]
//   SERVED                  Map(anchor id -> [x, y]): where an anchor's keeper (or station) serves from, inside
//   STATIONS                [{ id, kind, room, name, verb, x, y, lx, ld, r, secs, after?, minSecs?, within? }]
//   ROOM_BY_ID, STATION_BY_ID
//   JOBS                    what a sheet prepares and a room's stations then do by hand (the server commits on the last)
//   LESSON_AT               skill -> the station whose drill teaches its lessons
//   HAGGLE, haggleScore     Barter Row's haggle: how long it holds, the change it can win back, and how a haggle's taps
//                           score (the server's own replay of the play, from the seed it gave)
//   TRIAL                   the Hall of Legends' trial: gate to bell through its arches, and its floor
//   roomAt(x, y)            the pocket whose footprint holds (x, y), else null (open rooms have none)
//   atAnchor(id, x, y)      geo.js nearAnchor, or inside that anchor's own room
//   toWorld(room, lx, ld)   [x, y]
import { ANCHORS, LAND, SITES, TOWN, TUTOR_AT, nearAnchor } from './geo.js';
import { heightAt } from './terrain.js';
import { round1 as round } from '../../js/helpers.js';

/** Metres from the lowest ground over a pocket down to its floor. */
export const BELOW = 22;
/** Where you stand inside on the way in, and where the way out is offered (in from the door, metres). */
export const MAT_IN = 1.6;

/*
 * The rooms' plans. Stations: [kind, lx, ld, name, verb, { r, secs, after, minSecs, within }]. `kind` is what a quest
 * step names (`work` steps: 'forge:bellows'); a station's id is its kind, or `<room>:<kind's tail>` where one kind
 * stands in several rooms (the trading posts' cellars, the guilds' workshops). `after`: the kind a hero must have
 * worked last, in this room, at most WORK_AFTER_MS before (a deposit box carried from the counter to the dial).
 * `minSecs`/`within`: seconds since that last work, at least and at most (a timed trial). `secs`: the least time
 * between two works at one station by one hero. `r`: metres from the station a hero may work it (the server allows
 * WORK_PAD more).
 */
const PLANS = {
  forge: {
    w: 20, d: 22, h: 9, keeper: { npc: 'Forging Guild', at: [-5, 17] }, serves: { forge: [6, 17], tutor_forging: [-5, 17] }, // (the crafting bench; the guild's master)
    stations: [
      ['forge:bellows', -6, 9, 'The bellows', 'Pump the bellows', { secs: 2 }],
      ['forge:anvil', 0, 11, 'The anvil', 'Hammer on the beat', { secs: 2, after: 'forge:bellows|forge:anvil' }],
      ['forge:quench', 6, 9, 'The quench trough', 'Quench the blade', { secs: 3, after: 'forge:anvil' }],
      ['forge:rack', 2, 18, "The armsman's rack", 'Hand the blade over', { secs: 3, after: 'forge:quench' }],
    ],
  },
  vault: {
    w: 22, d: 30, h: 10, keeper: { npc: 'Vault Keeper', at: [-4, 5] },
    stations: [
      ['vault:counter', 4, 5, 'The deposit counter', 'Take a deposit box', { secs: 3 }],
      ['vault:dial', 0, 17.6, 'The vault door', 'Turn the lock dial', { secs: 3, after: 'vault:counter' }],
      ['vault:shelf', 6, 27, 'The box wall', 'Seat the box', { secs: 3, after: 'vault:dial' }],
    ],
  },
  exchange: {
    w: 24, d: 24, h: 12, keeper: { npc: 'Exchange Clerk', at: [0, 5] },
    stations: [
      ['exchange:board', 0, 21, 'The price board', 'Read the board', { secs: 3 }],
      ['exchange:lot', -8, 12, 'The lots', 'Pick up a lot', { secs: 2 }],
      ['exchange:drop', 8, 12, 'The buyers’ counter', 'Set down the lot', { secs: 2, after: 'exchange:lot' }],
      ['exchange:bell', -4, 4, 'The closing bell', 'Ring the closing bell', { secs: 5 }],
    ],
  },
  tavern: {
    w: 22, d: 22, h: 9, keeper: { npc: 'Tavern Keeper', at: [-6, 4] },
    stations: [
      ['tavern:orders', -6, 12, 'The long table', 'Take the orders', { secs: 3 }],
      ['tavern:hearth', 0, 18, 'The hearth', 'Cook at the hearth', { secs: 3, after: 'tavern:orders|tavern:serve' }],
      ['tavern:serve', 6, 9, 'The round table', 'Serve the table', { secs: 2, after: 'tavern:hearth' }],
    ],
  },
  council: {
    w: 24, d: 22, h: 11, keeper: { npc: 'Council Herald', at: [0, 18] },
    stations: [
      ['council:reports', 0, 13, 'The map table', 'Hear the region reports', { secs: 4 }],
      ['council:writ', 7, 8, 'The writ desk', 'Take a sealed writ', { secs: 3, after: 'council:reports' }],
    ],
  },
  legends: {
    w: 22, d: 34, h: 12, keeper: { npc: 'Steward of Legends', at: [-6, 4] },
    stations: [
      ['legends:start', 0, 4, 'The trial gate', 'Begin the trial', { secs: 5 }],
      // the gauntlet's arches (the gaps in its walls of light: rooms/legends.js), passed in order, each no sooner than
      // its lane can be run (its path at a hero's run, 8.8 m/s, less a little for corners); `pass`: taken as you go
      // through, no button
      ['legends:arch1', 9.25, 12.5, 'The sweepers’ arch', 'Pass the sweepers', { secs: 1, r: 1.8, after: 'legends:start', minSecs: 1.6, within: 100, pass: true }],
      ['legends:arch2', -9.25, 18.9, 'The pendulums’ arch', 'Pass the pendulums', { secs: 1, r: 1.8, after: 'legends:arch1', minSecs: 2.3, within: 100, pass: true }],
      ['legends:arch3', 9.25, 25.3, 'The risers’ arch', 'Pass the risers', { secs: 1, r: 1.8, after: 'legends:arch2', minSecs: 2.2, within: 100, pass: true }],
      ['legends:finish', 0, 31, 'The champion’s bell', 'Ring the champion’s bell', { secs: 5, after: 'legends:arch3', minSecs: 1.3, within: 100 }],
    ],
  },
  workshop: { // under each guild's booth: the tutor and one drill (the skill's own, art by skill)
    w: 14, d: 14, h: 7, keeper: { at: [-3, 11] },
    stations: [['guild:drill', 0, 7, 'The practice station', 'Run the drill', { secs: 4 }]],
  },
  post: { // a trading post's cellar: the caravans' warehouse (its keeper by the clerk's desk: POST_KEEPERS)
    w: 18, d: 18, h: 8, keeper: { at: [7.6, 5.1] },
    stations: [
      ['post:cargo', -5, 8, 'The cargo', 'Sort the cargo', { secs: 3 }],
      ['post:wagon', 4, 7.6, 'The caravan', 'Load the caravan', { secs: 3, after: 'post:cargo' }], // at the wagon's tailboard
      ['post:gate', 1, 15.6, 'The cellar gate', 'See the caravan out', { secs: 3, after: 'post:wagon' }], // at the winch, left of the gate
    ],
  },
  // open rooms: in the town as it is
  garden: {
    open: true, w: 40, d: 40,
    stations: [
      // (art: rooms/garden.js; each in a quadrant between the ways in, which run along the axes)
      ['garden:water', -4.9, -7.2, 'The herb beds', 'Water the beds', { secs: 2 }], // on the beds' inner side, r 8.7
      ['garden:prune', -12.2, 12.2, 'The hedge', 'Prune the hedge', { secs: 2 }], // 1.8 m in from the hedge's inner face
      ['garden:stones', 6.8, -6.8, 'The breathing stones', 'Breathe at the stones', { secs: 4, after: 'garden:prune' }], // the sitting stone
    ],
  },
  barter: {
    open: true, w: 44, d: 72,
    stations: [], // one haggle per stall, below
  },
  shrine: {
    open: true, w: 24, d: 24,
    stations: [
      ['shrine:candle', -5, 4, 'The candle rack', 'Light a candle', { secs: 2 }],
      ['shrine:bind', 0, -5, 'The return stone', 'Bind your return', { secs: 5, after: 'shrine:candle' }],
    ],
  },
};
/** The skills whose guild keeps a workshop under its booth (the Forge is the forgers' guild, the Sage teaches Spirit). */
export const WORKSHOPS = Object.keys(TUTOR_AT).filter((s) => TUTOR_AT[s] != null && s !== 'forging');
/** What each guild's drill is (rooms-3d.js draws and plays it). */
export const DRILLS = {
  attack: 'Strike the training dummy', defence: 'Block the swinging sack', magic: 'Hit the rune targets',
  vitality: 'Run the stepping stones', hashing: 'Split the practice crystal', farming: 'Plant the seed tray',
  fishing: 'Cast at the practice pool', trading: 'Weigh the coins true', warding: 'Spot the forged seal',
  validating: 'Stamp the honest ledger', bridging: 'Fit the span joint',
};
/** The trading posts' keepers, each in its own cellar (game/meta/npcs.json homes them there). */
export const POST_KEEPERS = { 'post-1': 'Post Keeper Odalie', 'post-3': 'Post Keeper Brann', 'post-5': 'Post Keeper Suli', 'post-7': 'Post Keeper Tamsin' };
/** The trading posts' names (two stand in the Dunes: the south one and the west one), for their rooms and the NPCs' brain. */
export const POST_NAMES = { 'post-1': 'The Meadows Trading Post', 'post-3': 'The South Dunes Trading Post', 'post-5': 'The West Dunes Trading Post', 'post-7': 'The Peaks Trading Post' };
/** ms: how long a station's `after` holds (a box carried from the counter to the dial). */
export const WORK_AFTER_MS = 120_000;
/** m: the server's give round a station's own reach. */
export const WORK_PAD = 1.5;
/*
 * The jobs a building's sheet prepares (what to bank, which recipe, which order) and its stations then do by hand: the
 * server keeps the job, follows the hero's own work at the job's stations in order from the moment it was placed
 * (one station may be worked again in a row: the anvil's strokes), and commits it on the last one, if the whole run
 * took at most JOB_MS. `where`: the words for where it's placed (a job is placed at its building, inside counts).
 */
export const JOBS = {
  bank: { room: 'vault', where: 'at the Vault', steps: ['vault:counter', 'vault:dial', 'vault:shelf'] },
  withdraw: { room: 'vault', where: 'at the Vault', steps: ['vault:counter', 'vault:dial', 'vault:shelf'] },
  forge: { room: 'forge', where: 'at the Forge', steps: ['forge:bellows', 'forge:anvil', 'forge:quench', 'forge:rack'] },
  cook: { room: 'tavern', where: 'at the Lantern Tavern', steps: ['tavern:orders', 'tavern:hearth'] },
  exchange: { room: 'exchange', where: 'at the Exchange', steps: ['exchange:lot', 'exchange:drop'] },
};
/** ms: a job's run, its first station to its last. */
export const JOB_MS = 240_000;
/** ms: a placed job waits this long for its run. */
export const JOB_WAIT_MS = 30 * 60_000;
/** Where each skill's lessons are learned by doing: its guild's workshop drill (the forgers' at the Forge's anvil, the
 *  Sage's at the breathing stones). A drill finished in the last WORK_AFTER_MS teaches one lesson. */
export const LESSON_AT = Object.fromEntries([...WORKSHOPS.map((s) => [s, `guild_${s}:drill`]), ['forging', 'forge:anvil'], ['spirit', 'garden:stones']]);
/**
 * Barter Row's haggle (a stall's `barter:haggle` station). Barter is the chain's (citadelBarter: Sparks for Sparks, at
 * the catalogue's price, no change); a haggle at that stall in the last `ms` wins back up to `quality` (0 to 1, in
 * steps of 0.05) of what you gave over the price, as change: whole `change` items, `maxChange` at most. So a barter's
 * price lands between the list price (a perfect haggle) and all you gave (none), never under the list price.
 */
export const HAGGLE = { ms: 600_000, change: 'trading_1', maxChange: 200, step: 0.05, beginMs: 120_000, skewMs: 15_000 };
/**
 * The haggle's play (js/meta/land/rooms/barter.js plays it; the server replays it): a price pointer sweeps
 * 0.5 − 0.5·cos(T), T running at the round's speed; three rounds, each its own mark (from the seed the server gave at
 * the haggle's start) and window. A tap within the window settles the round (its score: 1 dead level, 0.4 at the
 * window's edge); a tap outside is a miss (0.1 off the whole).
 */
export const HAGGLE_PLAY = { rounds: 3, windows: [0.085, 0.07, 0.06], speeds: [2.3, 2.7, 3.1] };
export const haggleMarks = (seed) => [0, 1, 2].map((i) => 0.28 + (((seed + i * 0.618) % 1) * 0.44));
/** A haggle's taps (seconds from its start, as the play counted them) replayed from its seed: { quality, hits, misses,
 *  secs } (quality 0 unless all three rounds settled; at most 40 taps, in order). */
export function haggleScore(seed, taps) {
  const P = HAGGLE_PLAY, marks = haggleMarks(seed);
  let r = 0, T = 0, at = 0, score = 0, misses = 0;
  for (const tap of (Array.isArray(taps) ? taps : []).slice(0, 40)) {
    const t = Number(tap);
    if (!Number.isFinite(t) || t < at || r >= P.rounds) break;
    T += (t - at) * P.speeds[r];
    at = t;
    const d = Math.abs(0.5 - 0.5 * Math.cos(T) - marks[r]);
    if (d <= P.windows[r]) (score += 1 - 0.6 * (d / P.windows[r])), r++;
    else misses++;
  }
  const quality = r < P.rounds ? 0 : Math.max(0, Math.min(1, score / P.rounds - 0.1 * misses));
  return { quality, hits: r, misses, secs: at };
}
/** Taps that settle a haggle dead level, the first from `from` s on (tests and playtests: a scripted perfect haggle):
 *  each round's first moment after the last tap that the pointer meets its mark. */
export function haggleTaps(seed, from = 0.5) {
  const P = HAGGLE_PLAY, marks = haggleMarks(seed), taps = [], TAU = Math.PI * 2;
  let T = 0, at = 0;
  for (let r = 0; r < P.rounds; r++) {
    const base = Math.acos(1 - 2 * marks[r]), T0 = T + ((r ? at + 0.2 : from) - at) * P.speeds[r];
    let best = Infinity;
    for (let k = Math.floor(T0 / TAU); k <= Math.floor(T0 / TAU) + 1; k++) for (const b of [base, TAU - base]) if (b + k * TAU >= T0) best = Math.min(best, b + k * TAU);
    at += (best - T) / P.speeds[r];
    T = best;
    taps.push(at);
  }
  return taps;
}
/** The Hall of Legends' trial: from its gate (`start`) to its bell (`end`) through each arch in order; a run no quicker
 *  than `minSecs` (the fastest honest run: rooms/legends.js EARLY) nor slower than `within`. */
export const TRIAL = { start: 'legends:start', end: 'legends:finish', minSecs: 12, within: 118 };

/** A room's local (across, in) as the land's (x, y). */
export function toWorld(room, lx, ld) {
  const ix = Math.sin(room.ry), iy = Math.cos(room.ry);
  return [room.door[0] + lx * iy + ld * ix, room.door[1] - lx * ix + ld * iy];
}
/** The land's (x, y) as a room's local [lx, ld]. */
export function toLocal(room, x, y) {
  const ix = Math.sin(room.ry), iy = Math.cos(room.ry), dx = x - room.door[0], dy = y - room.door[1];
  return [dx * iy - dy * ix, dx * ix + dy * iy];
}
const [CX, CY] = LAND.center;
const away = (x, y) => Math.atan2(x - CX, y - CY); // a turn whose in (+ld) points away from the Flame

export const ROOMS = [];
export const STATIONS = [];
export const SERVED = new Map();
function addRoom(id, kind, name, anchor, door, ry, extra = {}) {
  const P = PLANS[kind], room = { id, kind, name, anchor, door: door.map(round), ry, w: P.w, d: P.d, h: P.h ?? 0, open: !!P.open, keeper: null, ...extra };
  if (!room.open) {
    let low = Infinity; // the lowest ground over the pocket (and a little round it)
    for (let lx = -P.w / 2 - 2; lx <= P.w / 2 + 2; lx += 2) for (let ld = -2; ld <= P.d + 2; ld += 2) low = Math.min(low, heightAt(...toWorld(room, lx, ld)));
    room.floor = Math.round((low - BELOW) * 10) / 10;
  }
  const keeper = extra.keeper !== undefined ? extra.keeper : P.keeper;
  if (keeper?.npc) room.keeper = { npc: keeper.npc, at: toWorld(room, ...keeper.at).map(round), lx: keeper.at[0], ld: keeper.at[1] };
  if (!room.open) for (const [a, at] of Object.entries(P.serves ?? (room.keeper && room.anchor ? { [room.anchor]: keeper.at } : {}))) SERVED.set(a, toWorld(room, ...at).map(round));
  ROOMS.push(room);
  for (const [k, lx, ld, sname, verb, o = {}] of extra.stations ?? P.stations) {
    const [x, y] = toWorld(room, lx, ld), tail = k.split(':')[1];
    const sid = extra.shared ? `${id}:${tail}` : k;
    STATIONS.push({ id: sid, kind: k, room: id, name: o.name ?? sname, verb: o.verb ?? verb, x: round(x), y: round(y), lx, ld, r: o.r ?? 2.2, secs: o.secs ?? 2, ...(o.after ? { after: o.after } : {}), ...(o.minSecs ? { minSecs: o.minSecs } : {}), ...(o.within ? { within: o.within } : {}), ...(o.skill ? { skill: o.skill } : {}), ...(o.pass ? { pass: true } : {}) });
  }
  return room;
}
// the Citadel's own: under each building, in from its door, away from the Flame
for (const id of ['vault', 'exchange', 'council', 'tavern', 'forge']) {
  const A = ANCHORS[id];
  addRoom(id, id, A.name, id, A.at, away(...A.at));
}
{ // the Hall of Legends spans the north avenue: its room runs north under the arch and on
  const A = ANCHORS.legends;
  addRoom('legends', 'legends', A.name, 'legends', A.at, Math.PI);
}
// the guilds' workshops, under their booths
for (const skill of WORKSHOPS) {
  const A = ANCHORS[`tutor_${skill}`];
  addRoom(`guild_${skill}`, 'workshop', `${A.name} workshop`, `tutor_${skill}`, A.at, away(...A.at), {
    keeper: { npc: A.name, at: PLANS.workshop.keeper.at }, skill,
    stations: PLANS.workshop.stations.map(([k, lx, ld, n, , o]) => [k, lx, ld, n, DRILLS[skill], { ...o, skill }]), shared: true,
  });
}
// the trading posts' cellars: the way down a few metres from the post, away from the Flame
for (const p of SITES.posts) {
  const ry = away(p.x, p.y), door = [p.x + Math.sin(ry) * 5, p.y + Math.cos(ry) * 5];
  addRoom(p.id, 'post', POST_NAMES[p.id] ?? `The ${p.region[0].toUpperCase()}${p.region.slice(1)} Trading Post`, null, door, ry, { region: p.region, post: p.id, shared: true, keeper: { npc: POST_KEEPERS[p.id], at: PLANS.post.keeper.at } });
}
// the open rooms
addRoom('garden', 'garden', ANCHORS.garden.name, 'garden', ANCHORS.garden.at, away(...ANCHORS.garden.at));
addRoom('shrine', 'shrine', ANCHORS.shrine.name, 'shrine', ANCHORS.shrine.at, 0);
{ // Barter Row: a haggle at each stall's counter (its scale: rooms/barter.js), three metres east along the street from its
  // keeper's spot and a metre in from its anchor, towards the counter (whose front is 2.3 m in from the anchor)
  const room = addRoom('barter', 'barter', 'Barter Row', null, [CX + 12 * TOWN, CY], Math.PI / 2);
  for (const id of ['provisioner', 'toolwright', 'armourer', 'curio']) {
    const A = ANCHORS[id], x = A.at[0] + 3, y = A.at[1] + (A.at[1] < CY ? -1 : 1), [lx, ld] = toLocal(room, x, y);
    STATIONS.push({ id: `barter:${id}`, kind: 'barter:haggle', room: 'barter', name: `The ${A.name}'s counter`, verb: 'Haggle at the counter', x: round(x), y: round(y), lx: round(lx), ld: round(ld), r: 2.2, secs: 4, stall: id });
  }
}

export const ROOM_BY_ID = new Map(ROOMS.map((r) => [r.id, r]));
export const STATION_BY_ID = new Map(STATIONS.map((s) => [s.id, s]));
/** Every kind a quest step may name: the stations' kinds, and their ids. */
export const WORK_KINDS = new Set([...STATIONS.map((s) => s.kind), ...STATIONS.map((s) => s.id)]);

/** Is (x, y) inside a room's footprint (from a metre behind its door to its far wall)? Open rooms: within their w × d. */
export function inRoom(room, x, y, pad = 0) {
  const [lx, ld] = toLocal(room, x, y);
  if (room.open) return Math.abs(lx) <= room.w / 2 + pad && Math.abs(ld) <= room.d / 2 + pad;
  return Math.abs(lx) <= room.w / 2 + pad && ld >= -1 - pad && ld <= room.d + pad;
}
/** The pocket room whose footprint holds (x, y), or null. */
export function roomAt(x, y) {
  for (const r of ROOMS) if (!r.open && inRoom(r, x, y)) return r;
  return null;
}
/** At an anchor: nearAnchor, or anywhere inside the room behind it. */
export function atAnchor(id, x, y, pad) {
  if (nearAnchor(id, x, y, pad)) return true;
  for (const r of ROOMS) if (r.anchor === id && !r.open && inRoom(r, x, y)) return true;
  const s = SERVED.get(id), R = s && roomAt(...s); // (served in another building's room: the Forging Guild in the Forge)
  return Boolean(R && inRoom(R, x, y));
}
/** Does a station match a step's `station` (its kind, or its own id)? */
export const stationMatches = (want, st) => want === st.kind || want === st.id;
