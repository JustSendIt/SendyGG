/**
 * Send Climbing's server half (UNIVERSE.md §4 "Send Climbing"), for one chain: races up the ten walls
 * (public/js/climbing/walls.js) by party code, the way Send Surfing, Send Skiing and Send Racing are played. The page is
 * /climbing (public/sendclimbing/, js/climbing/).
 *
 * - **A party**: six letters (one code space with the other games), its host, its wall and its NPC climbers (0–7, a level:
 *   climbing/npc.js), up to RULES.slots on the wall, anyone past that watching. Guests climb too (their times go on no
 *   board).
 * - **The ready room**, **late join** and **rejoin** are Send Racing's: everyone Ready starts it, `anywayMs` later you may
 *   start without the rest; a seat is kept for whoever's page drops till the race is over, where they were on the wall;
 *   with nobody's page there the race waits; a server restart takes it up again (keep.mjs).
 * - **The race**: the count (`countMs`), then the horn: everyone up the same wall, first to the top. What the wall throws
 *   (rocks, icicles, steam, the wind) comes from the race's seed and its clock (climbing/climber.js createHazards), so
 *   every page and this server have the same ones without one ever being sent. A page climbs its own climber
 *   (engine/climbflow.js) and says where it is ~10 times a second (`mv`). This server lets it up no faster than anyone
 *   can climb (`seen`), and only where there's rock to hold. At the top (`top`) the page's own time counts to within
 *   `trustS` of when it was heard, once this server has seen it get there. Everyone up, or RULES.limit s (RULES.tail s
 *   after the first player's up) and it's over: by time, then by height.
 * - **NPC climbers** climb here at 30 Hz with the same climber and the same three controls.
 * - **The board**: each Send ID's best time up each wall (climbing_times; PRIVACY.md). Guests' times aren't kept.
 */
import { KEEP, createShelf, fillIn, hashToken as hash, newToken, plain, shiftTimes } from "./keep.mjs";
import { HttpError, LIMIT, MIN, fail, ipTag, noteRefusal, sendJson } from "../sendrh/util.mjs";
import { RULES, WALLS, WALLS_VERSION, WALL_IDS, cleanKit, startAt, wallCard, wallOf } from "../public/js/climbing/walls.js";
import { byPlace, createClimber, createHazards, jostle, soonest } from "../public/js/climbing/climber.js";
import { CLIMBER_LEVEL_IDS, climberInput, createBrain, wayUp } from "../public/js/climbing/npc.js";
import { FLOW } from "../public/js/engine/climbflow.js";
import { DRAFT } from "./cast.mjs";
import { CUPGAME, CUP_OFF, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupRank, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { normCode } from "./sports.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode } from "../public/js/partycode.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";

export const CLIMBING_SCHEMA = `
-- Send Climbing: one row per wall a Send ID climbed to the top in a party's race (ms: its time), at a wall and its version
CREATE TABLE IF NOT EXISTS climbing_times (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, wall TEXT NOT NULL, version INTEGER NOT NULL, ms INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS climbing_times_wall ON climbing_times(wall, version, ms);
`;
export const CLIMBING = {
  max: RULES.slots, // climbers on the wall
  watchers: 40,
  rooms: 300,
  // of those, at most this many for parties with no Send ID in them: the other 210 are always a Send ID's to take. When
  // the guests' share is full, a new guest party takes the place of the guest party that has gone longest with no word
  // from a page (a minute at least); when every room is taken, a Send ID's new party takes the quietest guest party's
  guestRooms: 90,
  guestQuietMs: 60_000,
  opsPerSec: 30, // (moves ~10 a second, and the rest)
  pingMs: 25_000,
  tickMs: 100, // the standings and the live positions: 10 a second
  driveHz: 30, // the NPCs' step
  countMs: RULES.countMs,
  placeMs: RULES.placeMs, // from the start to the count (the pages get to the wall)
  anywayMs: 45_000,
  awayMs: 60_000, // a dropped page's seat is kept this long
  lateMs: 25_000, // so long after the go, Ready still puts you on the wall
  trustS: 0.9, // s a page may say it was up before it was heard
  overMs: 14_000, // the results, then the room again
  roomIdleMs: 20 * MIN,
  emptyMs: 90_000, // nobody's page in it: closed
};
// a climber's place as it's sent: what it's doing (PH), meters across and up, how fast (across, up), its flow and its grip
const PH = ["on", "leap", "fall", "hang", "mantle", "top", "off"], ROW = 7;
const r2 = (v) => Math.round(v * 100) / 100;
const clampN = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [{ id: "wall", name: "Wall", options: WALLS.map((w) => ({ id: w.id, name: w.name, icon: w.emoji, about: w.blurb })) }];

/**
 * @param o.db        the net's meta store (store.mjs) for the board, or null
 * @param o.codeTaken (code) → the page of another kind of party holding that code ("golf", "colosseum", a sport's id), else false
 */
export function createClimbing({ db = null, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, draft = DRAFT, score = () => 0, stakes = null, looksOf = null, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(CLIMBING_SCHEMA);
  const q = db
    ? {
        time: db.prepare("INSERT INTO climbing_times (account, wall, version, ms, at) VALUES (?, ?, ?, ?, ?)"),
        // each Send ID's best time up a wall since a span's start (a tie: the one who did it first)
        board: db.prepare("SELECT account, MIN(ms) AS ms, at FROM climbing_times WHERE wall = ? AND version = ? AND at >= ? GROUP BY account ORDER BY ms, at LIMIT 10"),
        mine: db.prepare("SELECT wall, MIN(ms) AS ms FROM climbing_times WHERE account = ? AND version = ? GROUP BY wall"),
      }
    : null;
  const rooms = new Map(); // code → room
  const desk = stakes ?? createStakes({ db, clock, log }); // what a party plays for (stakes.mjs)
  const players = new Set();
  let seq = 0, raceN = 0, timers = [], savedAt = 0, saveDue = false;
  const warm = [];
  const shelf = createShelf({ db, game: "climbing", clock, log });

  const send = (pl, obj) => {
    if (!pl || pl.closed) return;
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { op: "say", text });
  const seatsOf = (R) => [...R.seats.values()];
  const here = (s) => Boolean(s.pl);
  const everyone = (R) => [...seatsOf(R).map((s) => s.pl).filter(Boolean), ...R.watchers];
  const toRoom = (R, obj) => {
    const msg = JSON.stringify(obj);
    for (const p of everyone(R)) send(p, msg);
  };
  const bucket = (pl, per) => {
    const b = pl.ops, t = clock();
    b.n = Math.min(per * 2, b.n + ((t - b.at) / 1000) * per);
    b.at = t;
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  };

  // --- parties ----------------------------------------------------------------------------------------------------------
  function newCode() {
    for (let k = 0; k < 40; k++) {
      const code = makeCode(random);
      if (!rooms.has(code) && !codeTaken(code)) return code;
    }
    fail(503, "no free code just now: try again");
  }
  /** How long till seat s may start without the rest (ms, 0 now), or null (not ready, or everyone is). */
  function anywayIn(R, s) {
    if (R.phase !== "room" || !s.ready || !R.table.free) return null; // (playing for something: everyone locks in)
    const present = seatsOf(R).filter(here);
    if (present.every((x) => x.ready)) return null;
    return Math.max(0, CLIMBING.anywayMs - (clock() - Math.max(s.ready, ...seatsOf(R).map((x) => x.joined))));
  }
  function view(R) {
    return {
      code: R.code, host: R.host, wall: R.wall, npcs: R.npcs, level: R.level, phase: R.phase, max: CLIMBING.max, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}),
      // (each one's chosen Sendling, its look, and the color of their rope)
      members: seatsOf(R).map((s) => ({ id: s.id, name: s.name, guest: !s.account, sendId: s.account || null, locked: R.table.isIn(s.account), ready: Boolean(s.ready), away: !s.pl, kit: s.kit, climbing: Boolean(R.race?.climbers.has(s.id)), ...(s.look ? { sendling: s.look } : {}) })),
      watchers: R.watchers.size,
      stake: R.table.view(),
      stakes: desk.limits(),
      ...(R.last ? { last: R.last } : {}),
      ...holdView(R),
    };
  }
  /** A race that's waiting for someone to be back, or counting in again (the page says so over the wall). */
  function holdView(R) {
    if (R.heldAt == null) return {};
    if (R.goAgain) return { hold: { ms: Math.max(0, R.goAgain - clock()) } };
    return { hold: { for: seatsOf(R).filter((s) => !s.pl && R.race?.climbers.has(s.id)).map((s) => s.name) } };
  }
  function push(R) {
    const v = view(R);
    for (const s of seatsOf(R)) if (s.pl) send(s.pl, { op: "room", room: v, seat: s.id, anyway: anywayIn(R, s) });
    for (const p of R.watchers) send(p, { op: "room", room: v, seat: null, watching: true });
  }
  /** A seat's chosen Sendling (sendlings.mjs lookOf), read once, then the room again. */
  function lookFor(s, R) {
    if (!s.account || !looksOf) return;
    Promise.resolve(looksOf(s.account))
      .then((l) => {
        s.look = l ?? null;
        if (l && R.seats.get(s.id) === s) push(R);
      })
      .catch(() => {});
  }
  function seatFor(pl, R) {
    const { token, hash: kept } = newToken(), t = clock();
    const s = { id: ++seq, token: kept, name: pl.name, account: pl.account, kit: cleanKit(pl.kit), ready: 0, joined: t, pl, awayAt: 0 };
    R.seats.set(s.id, s);
    Object.assign(pl, { room: R, seat: s, watching: false });
    lookFor(s, R);
    return { s, token };
  }
  // --- whose rooms (CLIMBING.guestRooms) ---------------------------------------------------------------------------------
  const guestRoom = (R) => !R.cup && seatsOf(R).every((s) => !s.account) && [...R.watchers].every((p) => !p.account);
  const quietSince = (R) => R.active ?? R.touched;
  function quietestGuestRoom(t, quietMs, not = null) {
    let out = null;
    for (const R of rooms.values()) if (R !== not && guestRoom(R) && t - quietSince(R) >= quietMs && (!out || quietSince(R) < quietSince(out))) out = R;
    return out;
  }
  function closeRoom(R, why) {
    for (const p of everyone(R)) {
      Object.assign(p, { room: null, seat: null, watching: false });
      say(p, why);
      send(p, { op: "room", room: null });
    }
    close(R);
  }
  /** A room for `pl`'s new party, making room among the guests' parties if it must; false (told why) when there is none. */
  function roomFor(pl) {
    const t = clock(), R0 = pl.room;
    const mine = R0 && everyone(R0).length === 1 && (pl.watching ? R0.seats.size === 0 : R0.seats.size === 1) ? R0 : null; // (theirs alone: it ends as the new one starts)
    if (!pl.account) {
      let n = 0;
      for (const R of rooms.values()) if (R !== mine && guestRoom(R)) n++;
      if (n >= CLIMBING.guestRooms) {
        const out = quietestGuestRoom(t, CLIMBING.guestQuietMs, mine);
        if (!out) return noteRefusal(LIMIT.climbingGuests), say(pl, "Send Climbing is full for guests just now: sign up (free) and a party is always yours, or try again in a minute."), false;
        closeRoom(out, "This party sat quiet while Send Climbing was full, so it made room: start another any time.");
      }
    }
    if (rooms.size - (mine ? 1 : 0) >= CLIMBING.rooms) {
      const out = pl.account ? quietestGuestRoom(t, 0, mine) : null;
      if (!out) return say(pl, "Send Climbing is full just now: try again in a minute."), false;
      closeRoom(out, "Send Climbing is full, so this party made room for a signed-in player: sign up (free) to keep yours.");
    }
    return true;
  }
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: "climbing", seats: () => CLIMBING.max, push: () => rooms.get(R.code) === R && push(R), reset: () => seatsOf(R).forEach((x) => (x.ready = 0)), live: () => rooms.get(R.code) === R, kept });
  /** A Send ID in another party now: the one its page dropped out of goes on without it. */
  function letGo(pl, but = null) {
    if (!pl.account) return;
    for (const R of [...rooms.values()]) {
      const s = R === but ? null : seatsOf(R).find((x) => !x.pl && x.account === pl.account);
      if (s) giveUp(R, s);
    }
  }
  /** Seat s left for good by a page that isn't there. */
  function giveUp(R, s) {
    const x = R.race?.climbers.get(s.id);
    if (x && !x.left) (x.left = true), (R.race.dirty = true);
    unseat(R, s);
    if (!R.seats.size && !R.watchers.size) return close(R);
    push(R);
    maybeStart(R);
  }
  function make(pl, m) {
    if (!roomFor(pl)) return;
    leave(pl);
    letGo(pl);
    if (m.kit) pl.kit = cleanKit(m.kit);
    const R = { code: newCode(), host: null, wall: WALL_IDS.includes(m.wall) ? m.wall : WALL_IDS[0], npcs: clampN(m.npcs, 0, CLIMBING.max - 1, 0) | 0, level: CLIMBER_LEVEL_IDS.includes(m.level) ? m.level : "normal", seats: new Map(), watchers: new Set(), phase: "room", race: null, touched: clock(), overAt: 0, emptyAt: 0, last: null };
    R.table = tableFor(R);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    rooms.set(R.code, R);
    const { s, token } = seatFor(pl, R);
    R.host = s.id;
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    log(`climbing: party ${R.code}: ${R.wall}`);
  }
  function enter(pl, m) {
    const code = normCode(m.code), R = rooms.get(code);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    // wrong codes are counted (codemiss.mjs): past ten in ten minutes a page is told to wait, and nothing about the code
    if (!R) {
      if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
      misses.miss(...missKeys(pl), code);
      if (m.back) return send(pl, { op: "gone", code }); // (a page asking for its old race, over by now)
      const page = codeTaken(code);
      return page ? send(pl, { op: "elsewhere", code, page: page === true ? "golf" : page }) : say(pl, `No party has the code ${code}: check the letters, or start your own.`);
    }
    if (m.kit) pl.kit = cleanKit(m.kit);
    // yours already (your page dropped, or you left this tab for another): back in your seat, where you were
    const kept = m.seat ? R.seats.get(Number(m.seat) | 0) : null;
    const mine = (kept && kept.token === hash(String(m.token ?? "")) ? kept : null) ?? (pl.account ? seatsOf(R).find((s) => s.account === pl.account) : null) ?? (R.cup && pl.cup?.key === R.cup.key ? seatsOf(R).find((s) => cupSeatOf(R, s.id) === pl.cup.seat) : null);
    if (mine) return back(pl, R, mine);
    if (pl.room === R) return push(R);
    if (m.back) return send(pl, { op: "gone", code });
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    // its host locked it ({ op: "lock" }): nobody new gets in, to climb or to watch (a kept seat came back above)
    if (R.locked) return say(pl, PARTY_LOCKED);
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (!R.table.free && !pl.account) return say(pl, `Party ${code} plays for a stake: sign up (free) to join it, or start a party of your own.`);
    leave(pl);
    letGo(pl, R);
    if (R.seats.size >= CLIMBING.max) {
      if (R.watchers.size >= CLIMBING.watchers) return say(pl, `Party ${code} is full.`);
      R.watchers.add(pl);
      Object.assign(pl, { room: R, seat: null, watching: true });
      say(pl, `Party ${code} has ${CLIMBING.max} climbers already: you're watching.`);
      push(R);
      if (R.race) send(pl, { op: "race", race: raceView(R) });
      return;
    }
    const { s, token } = seatFor(pl, R);
    cupIn(R, s.id, pl);
    R.emptyAt = 0;
    if (R.cup && isOn(R)) addClimber(R, s, true); // (a tournament's climber, late: straight in)
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    if (R.race) send(pl, { op: "race", race: raceView(R) });
  }
  /** Back in seat s (another page of yours had it: that page is let go). */
  function back(pl, R, s) {
    if (pl.room && (pl.room !== R || pl.seat !== s)) leave(pl);
    if (s.pl && s.pl !== pl) {
      const old = s.pl;
      Object.assign(old, { room: null, seat: null });
      say(old, "You picked this party up on another page.");
      send(old, { op: "room", room: null });
    }
    s.pl = pl;
    s.awayAt = 0;
    if (R.race) R.race.dirty = true;
    if (s.account === 0 && pl.name) s.name = pl.name;
    R.emptyAt = 0;
    Object.assign(pl, { room: R, seat: s, watching: false });
    const { token, hash: kept } = newToken();
    s.token = kept;
    send(pl, { op: "seat", code: R.code, seat: s.id, token, back: true });
    push(R);
    if (R.race) send(pl, { op: "race", race: raceView(R) });
  }
  /** Seat `s` gone for good: the next one hosts. Before a race, a host's going calls the stake off; anyone else's goes back to them. */
  function unseat(R, s) {
    R.seats.delete(s.id);
    const wasHost = R.host === s.id;
    if (wasHost) R.host = seatsOf(R).find(here)?.id ?? seatsOf(R)[0]?.id ?? null;
    if (!R.table.pot) return;
    if (wasHost) R.table.off("the host left", `${s.name} (the host) left: every stake went back.`);
    else R.table.out(s.account);
  }
  /** Out of the party: a climber mid-race is out of it (they can come back while the seat is kept: rejoin, not leave). */
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.watching) R.watchers.delete(pl);
    else if (pl.seat) {
      const s = pl.seat, x = R.race?.climbers.get(s.id);
      if (x && !x.left) (x.left = true), (R.race.dirty = true);
      unseat(R, s);
    }
    Object.assign(pl, { room: null, seat: null, watching: false });
    if (!R.seats.size && !R.watchers.size) return close(R);
    push(R);
    maybeStart(R);
  }
  /** A page dropped: its seat is kept till the race is over (a waiting room: awayMs), to come back to. */
  function dropped(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.watching || !pl.seat) return leave(pl);
    const s = pl.seat;
    s.pl = null;
    s.awayAt = clock();
    if (R.race) R.race.dirty = true;
    if (!seatsOf(R).some(here) && !R.watchers.size) R.emptyAt = clock();
    if (isOn(R) && !seatsOf(R).some(here)) R.heldAt ??= clock(); // (nobody climbing is there: it waits from now)
    if (R.host === s.id) R.host = seatsOf(R).find(here)?.id ?? R.host;
    push(R);
    maybeStart(R);
  }
  function close(R) {
    rooms.delete(R.code);
    saveDue = true;
    R.table.drop("the party emptied");
    draft.release(R);
  }

  // --- the start ----------------------------------------------------------------------------------------------------------
  /** Everyone in the room (whose page is there) ready: the race. */
  function maybeStart(R) {
    if (R.phase !== "room" || R.cup) return;
    const present = seatsOf(R).filter(here);
    if (!present.length || !present.every((s) => s.ready)) return;
    if (R.table.free) return start(R, present);
    // playing for something: two or more, everyone locked in
    if (R.table.starting || present.length < 2 || !present.every((s) => R.table.isIn(s.account))) return;
    R.table.begin(present.map((s) => ({ account: s.account, name: s.name }))).then((ok) => {
      if (rooms.get(R.code) !== R || R.phase !== "room") return;
      if (ok) return start(R, present.filter((s) => R.seats.get(s.id) === s));
      for (const s of present) (s.ready = 0), say(s.pl, "The pot couldn't start just now: tap Ready again.");
      push(R);
    });
  }
  /** A race, its climber and its NPC as each begins (one from the save has whatever's since been added to them, too: wake). */
  const blank = () => ({ n: 0, wall: null, seed: 1, hazards: null, at: 0, goAt: 0, endAt: 0, climbers: new Map(), npcs: [], winner: null, dirty: true, slots: new Set(), horn: false });
  const climber0 = () => ({ seat: null, slot: 0, late: false, left: false, y: 0, a: 0, best: 0, budget: 0, seenAt: 0, done: null, mv: null, xp: 0 });
  const npc0 = () => ({ id: 0, name: "", cast: null, colors: null, kit: null, slot: 0, a: 0, y: 0, best: 0, done: null, c: null, brain: null, inp: {} });
  function start(R, seats) {
    const t = clock(), climbers = new Map();
    const race = { ...blank(), n: ++raceN, wall: R.wall, seed: 1 + Math.floor(random() * 0x7ffffffe), at: t, goAt: t + CLIMBING.placeMs + CLIMBING.countMs, climbers };
    race.endAt = race.goAt + RULES.limit * 1000;
    race.hazards = createHazards(wallOf(race.wall), race.seed);
    R.race = race;
    R.phase = "count";
    R.last = null;
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    seats.forEach((s) => addClimber(R, s, false));
    // NPCs in the places left (never more than the host asked for): Sendy Universe NPCs from the server's draft (none
    // climbing or playing anywhere else)
    draft.release(R);
    const free = [...Array(CLIMBING.max).keys()].filter((n) => !race.slots.has(n)).slice(0, R.npcs), cast = R.cup ? cupNpcs(R).map((s) => ({ id: s.npc, name: s.name, colors: s.colors })) : free.length ? draft.take(R, free.length) : [];
    free.forEach((slot, k) => {
      const c = cast[k] ?? null, x = { ...npc0(), id: -(k + 1), name: c?.name ?? `Climber ${k + 1}`, cast: c?.id ?? null, colors: c?.colors ?? null, kit: cleanKit({ color: Math.floor(random() * 6) }), slot };
      wakeNpc(race, R.level, x);
      race.npcs.push(x);
      race.slots.add(slot);
    });
    cupOn(R, RULES.limit * 1000, cups, race.goAt);
    log(`climbing: party ${R.code}: race ${race.n} up ${R.wall}, ${climbers.size} climbing, ${race.npcs.length} NPCs`);
    push(R);
    toRoom(R, { op: "race", race: raceView(R) });
  }
  /** Seat s onto the wall (late: the race is on already; they've what's left of it). */
  function addClimber(R, s, late) {
    const race = R.race;
    let slot = [...Array(CLIMBING.max).keys()].find((n) => !race.slots.has(n));
    if (slot === undefined) {
      // no place free: the NPC doing worst goes in
      const last = standings(race).findLast((r) => r.npc);
      if (!last) return false;
      race.npcs.splice(race.npcs.indexOf(last.x), 1);
      draft.release(R, [last.x.cast]);
      slot = last.x.slot;
    }
    race.slots.add(slot);
    race.climbers.set(s.id, { ...climber0(), seat: s, slot, late, a: startAt(slot), seenAt: clock() });
    race.dirty = true;
    return true;
  }

  // --- the race ---------------------------------------------------------------------------------------------------------
  /** The standings: who's up, by time; then by how high they got (climber.js byPlace); who left, last. */
  function standings(race) {
    const rows = [...[...race.climbers.values()].map((x) => ({ id: x.seat.id, name: x.seat.name, kit: x.seat.kit, x, done: x.done, best: x.best, out: x.left })), ...race.npcs.map((x) => ({ id: x.id, name: x.name, kit: x.kit, npc: true, x, done: x.done, best: x.best, out: false }))];
    return rows.sort(byPlace);
  }
  function raceView(R) {
    const race = R.race;
    if (!race) return null;
    const t = R.heldAt ?? clock(); // (a race that waits: its clock stands still with it)
    return {
      n: race.n, wall: race.wall, seed: race.seed, phase: R.phase, now: t, goAt: race.goAt, endAt: race.endAt, winner: race.winner,
      climbers: standings(race).map((r, k) => ({ id: r.id, name: r.name, kit: r.kit, place: k + 1, slot: r.x.slot, done: r.done, best: r2(r.best), at: [r2(r.x.a), r2(r.x.y)], ...(r.npc ? { npc: true, ...(r.x.colors ? { colors: r.x.colors } : {}) } : {}), ...(r.x.late ? { late: true } : {}), ...(r.x.left ? { left: true } : {}), ...(!r.npc && !r.x.seat.pl ? { away: true } : {}) })),
    };
  }
  /** Is there anything to hold about there? (a page's hands, to within a step) */
  const rockBy = (wall, a, y) => {
    for (const dy of [0, 0.5, 1, -0.5]) for (const da of [0, 0.45, -0.45]) if (wall.grab(a + da, y + dy)) return true;
    return y > wall.H - 1.2;
  };
  /** Where seat s's climber is, as its page says: shown to the room, and believed as far as anyone could have climbed. */
  function moved(R, s, m) {
    if (R.heldAt != null || R.phase !== "race") return;
    const race = R.race, x = race?.climbers.get(s.id), t = clock(), p = m.p;
    if (!x || x.left || x.done != null || !Array.isArray(p) || p.length !== ROW || !p.every(num)) return;
    const ph = PH[p[0]], wall = wallOf(race.wall);
    if (!ph || Math.abs(p[1]) > wall.half + 1 || p[2] < 0 || p[2] > wall.H + 2) return;
    x.mv = [p[0] | 0, ...p.slice(1).map((v) => r2(clampN(v, -99, 999)))];
    x.mvAt = t;
    seen(x, wall, ph, p[1], p[2], t);
  }
  /** Climber x at (a, y) as far as this server believes it: up no faster than anyone can, and only on rock. */
  function seen(x, wall, ph, a, y, t) {
    const J = wall.spring ?? 1, rate = wall.H / soonest(wall);
    x.budget = Math.min(7 * J, x.budget + ((t - x.seenAt) / 1000) * rate);
    x.seenAt = t;
    if (ph === "on" && !rockBy(wall, a, y)) return;
    const up = Math.min(y - x.y, x.budget);
    if (up > 0) x.budget -= up;
    x.y += up;
    x.a = a;
    if (x.y > x.best) x.best = Math.min(x.y, wall.H);
  }
  /** Seat s over the top, its page says, at T s of the race. */
  function topped(R, s, m) {
    const race = R.race, x = race?.climbers.get(s.id);
    if (!x || x.left || x.done != null || R.phase !== "race" || R.heldAt != null) return;
    const wall = wallOf(race.wall), t = clock(), now = (t - race.goAt) / 1000;
    seen(x, wall, "top", x.a, wall.H + FLOW.feet, t);
    const T = clampN(m.T, now - CLIMBING.trustS, now, now);
    if (x.y < wall.H - 3 || T < soonest(wall)) {
      log(`climbing: seat ${s.id} (#${s.account}): a climb not counted (seen at ${x.y.toFixed(1)} m of ${wall.H}, ${T.toFixed(1)} s)`);
      return send(s.pl, { op: "back", at: [r2(x.a), r2(Math.min(x.y, wall.H - 2))], text: "That climb didn't count: the server didn't see it the way your page did." });
    }
    x.y = x.best = wall.H;
    up(R, x, Math.round(T * 1000) / 1000, { id: s.id, name: s.name });
    // (the first player up starts the clock for the rest)
    if (!x.late) race.endAt = Math.min(race.endAt, t + RULES.tail * 1000);
    if (s.account && q) q.time.run(s.account, race.wall, WALLS_VERSION, Math.round(x.done * 1000), t), (x.xp += score(s.account, "climbTop") || 0); // (and Universe XP: xp.mjs SCORE_XP)
  }
  /** Climber x is up, in T s: the room told, with its place. */
  function up(R, x, T, who) {
    x.done = T;
    R.race.dirty = true;
    toRoom(R, { op: "top", ...who, T, place: 1 + standings(R.race).findIndex((r) => r.x === x) });
  }
  function endRace(R, why = "") {
    const race = R.race, t = clock();
    if (why === "all up") climbOn(R);
    for (const x of race.npcs) x.c = x.brain = null;
    draft.release(R);
    const rows = standings(race), got = (r) => !r.out && (r.done != null || r.best > 3);
    race.winner = rows[0] && got(rows[0]) ? rows[0].id : null;
    const v = raceView(R);
    R.last = { n: race.n, wall: race.wall, winner: race.winner, rows: rows.map((r, k) => ({ id: r.id, name: r.name, place: k + 1, done: r.done, best: r2(r.best), npc: r.npc ?? false, late: r.x.late ?? false, left: r.x.left ?? false, xp: r.x.xp ?? 0 })) };
    // what it was climbed for: the best of those who locked in (nobody got off the ground: everyone's own back)
    const first = rows.find((r) => !r.npc && got(r) && R.table.playing?.stakers.some((k) => k.account === r.x.seat.account));
    const won = R.table.finish(first ? [first.x.seat.account] : [], (msg) => {
      if (R.last?.n === race.n) R.last.stakes = msg;
      toRoom(R, { op: "stakes", stakes: msg });
    });
    if (won) R.last.stakes = won;
    R.phase = "over";
    R.overAt = t;
    saveDue = true; // (a race that's over is never taken up again)
    toRoom(R, { op: "race", race: { ...v, phase: "over" } });
    toRoom(R, { op: "over", last: R.last });
    cupOver(R, cupRank(rows.map((r) => ({ ...(r.npc ? { npc: r.x.cast } : { id: r.id }), out: Boolean(r.x.left), done: r.done, best: r2(r.best) })), byPlace), cups);
    log(`climbing: party ${R.code}: race ${race.n} over${why ? ` (${why})` : ""}`);
    push(R);
  }

  // --- the NPCs: climbed here ---------------------------------------------------------------------------------------------
  function drive(R, t, dt) {
    const race = R.race, T = (t - race.goAt) / 1000, wall = wallOf(race.wall);
    const all = [...race.npcs.filter((x) => x.c && x.done == null), ...[...race.climbers.values()].filter((x) => x.done == null && !x.left && x.seat.pl)];
    for (const x of race.npcs) {
      if (!x.c || x.done != null) continue;
      const ev = x.c.step(dt, T, climberInput(x.brain, x.c, race.hazards, dt, x.inp));
      jostle(x.c.f, wall, all, x, dt);
      (x.a = x.c.f.a), (x.y = x.c.f.y), (x.best = Math.min(wall.H, x.c.best));
      if (ev.includes("bell")) (x.best = wall.H), up(R, x, x.c.done, { id: x.id, name: x.name, npc: true });
    }
  }
  /** Every player's up: the NPCs still on the wall climb on here, all at once, so each of them has a time of their own (or how high they got in the time a race has). */
  function climbOn(R) {
    const race = R.race, wall = wallOf(race.wall), dt = 1 / CLIMBING.driveHz, end = RULES.limit;
    for (const x of race.npcs) {
      if (!x.c || x.done != null) continue;
      for (let T = (clock() - race.goAt) / 1000; T < end && x.c.done == null; T += dt) x.c.step(dt, T, climberInput(x.brain, x.c, race.hazards, dt, x.inp));
      (x.done = x.c.done ?? null), (x.best = x.c.done != null ? wall.H : Math.min(wall.H, x.c.best));
    }
  }
  const rowOf = (f) => [Math.max(0, PH.indexOf(f.phase)), f.a, f.y, f.va, f.vy, f.flow, f.grip];

  // --- the clock ----------------------------------------------------------------------------------------------------------
  const isOn = (R) => R.phase === "count" || R.phase === "race";
  /**
   * Does R's race stand still now? With no climber's page there it waits for the first one back (KEEP.pauseMs, then it's
   * called off); after a restart, a moment for the rest too; then a count, and it goes on as if no time had passed.
   */
  function waits(R, t) {
    const seats = seatsOf(R), n = seats.filter(here).length;
    if (!n) {
      R.heldAt ??= t;
      R.goAgain = 0;
      if (t - Math.max(R.heldAt, ...seats.map((s) => s.awayAt)) > KEEP.pauseMs) closeRoom(R, "Nobody came back to this race, so it was called off.");
      return true;
    }
    if (R.heldAt == null) return false;
    if (!R.goAgain) {
      if (n < seats.length && t < (R.waitTill ?? 0)) return true;
      R.goAgain = t + KEEP.countMs;
      push(R);
    }
    if (t < R.goAgain) return true;
    shiftTimes(R.race, t - R.heldAt, STILL);
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    R.race.dirty = true;
    push(R);
    return false;
  }
  // --- kept over a restart (keep.mjs) -----------------------------------------------------------------------------------
  // (what isn't the race's own time: a seat's, and what's worked out afresh)
  const STILL = new Set(["seat", "hazards", "c", "brain"]), NOT_KEPT = new Set(["pl", "hazards", "c", "brain", "inp", "table", "watchers"]);
  /** An NPC climber put on the wall (at the start, or taken up again: where it was). */
  function wakeNpc(race, level, x) {
    const wall = wallOf(race.wall);
    x.c = createClimber(wall, race.hazards, { slot: x.slot });
    if (x.y > 2 && x.done == null) x.c.put({ a: x.a, y: x.y });
    x.brain = createBrain(level, random);
    x.inp = {};
  }
  /** Every party written to the save. */
  function save(t = clock()) {
    savedAt = t;
    saveDue = false;
    shelf.save([...rooms.values()].map((R) => ({ code: R.code, state: { R: plain(R, NOT_KEPT), table: R.table.keep() } })));
  }
  /** Something in party R's own game went wrong (a bug, or a save this build reads differently): it ends alone, everyone told, any stake back; every other party plays on. */
  function broke(R, e) {
    log(`climbing: party ${R.code} ended: ${e?.stack ?? e}`);
    rooms.delete(R.code);
    saveDue = true;
    try {
      R.table?.drop("the game broke off");
    } catch {}
    draft.release(R);
    for (const p of R.watchers && R.seats ? everyone(R) : []) Object.assign(p, { room: null, seat: null, watching: false }), say(p, "Something broke in this race, so it ended here. Nothing was lost: start another any time."), send(p, { op: "room", room: null });
  }
  /** The parties the server before this one had on: every seat is kept, till its page is back. */
  function load() {
    const t = clock();
    for (const { code, at, state } of shelf.load()) {
      try {
        wake(code, at, state, t);
      } catch (e) {
        broke(state.R ?? { code }, e);
      }
    }
    if (rooms.size) log(`climbing: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
  }
  function wake(code, at, state, t) {
    const { R, table } = state;
    if (rooms.has(code) || !R.seats.size || !WALL_IDS.includes(R.wall)) return;
    for (const s of R.seats.values()) Object.assign(s, { pl: null, awayAt: t }), (seq = Math.max(seq, s.id));
    Object.assign(R, { watchers: new Set(), touched: t, overAt: t, emptyAt: t });
    R.table = tableFor(R, table);
    if (R.race) {
      raceN = Math.max(raceN, R.race.n);
      fillIn(R.race, blank()).hazards = createHazards(wallOf(R.race.wall), R.race.seed);
      for (const x of R.race.climbers.values()) Object.assign(fillIn(x, climber0()) ?? x, { seenAt: t, budget: 0 });
      for (const x of R.race.npcs) fillIn(x, npc0()), wakeNpc(R.race, R.level, x);
      draft.adopt(R, R.race.npcs.map((x) => x.cast).filter(Boolean));
      // (it stood still from the moment it was written)
      if (isOn(R)) Object.assign(R, { heldAt: R.heldAt ?? at, goAgain: 0, waitTill: t + KEEP.waitMs });
    }
    rooms.set(code, R);
  }
  /** A tournament's party (cupgame.mjs) before and after its game: off when everyone's in, away once they've had the results. */
  function cupTick(R, t) {
    const present = seatsOf(R).filter(here);
    if (R.phase === "over") return t - R.overAt > CUPGAME.afterMs ? shut(R) : undefined;
    if (cupEmpty(R, present.length, t)) return cupOver(R, [], cups), shut(R);
    if (cupReady(R, present.length, t)) start(R, present);
  }
  function shut(R) {
    for (const p of everyone(R)) Object.assign(p, { room: null, seat: null, watching: false }), send(p, { op: "room", room: null });
    close(R);
  }
  function openCup({ key, seats, level, way }) {
    const t = clock(), { wall } = cupWay(CUP_WAYS, way, seats, random);
    const npcs = seats.filter((s) => s.npc).length;
    const R = { code: newCode(), host: null, wall, npcs, level: CLIMBER_LEVEL_IDS.includes(level) ? level : "normal", phase: "room", seats: new Map(), watchers: new Set(), race: null, last: null, touched: t, overAt: 0, emptyAt: 0, cup: cupOf({ key, seats }, t) };
    R.table = tableFor(R);
    rooms.set(R.code, R);
    return R.code;
  }
  function tick(t = clock()) {
    if (saveDue || t - savedAt > KEEP.saveMs) save(t);
    for (const R of [...rooms.values()]) try {
      // a race keeps every seat till it's over; a waiting room (and the results) keep one awayMs
      if (isOn(R)) {
        if (waits(R, t)) continue;
      } else
        for (const s of seatsOf(R))
          if (!s.pl && t - Math.max(s.awayAt, R.overAt ?? 0) > CLIMBING.awayMs) {
            unseat(R, s);
            push(R);
            maybeStart(R);
          }
      if (R.cup && !isOn(R)) {
        cupTick(R, t);
        continue;
      }
      if (!R.seats.size && !R.watchers.size) {
        close(R);
        continue;
      }
      if (!isOn(R) && R.emptyAt && t - R.emptyAt > CLIMBING.emptyMs && !seatsOf(R).some(here) && !R.watchers.size) {
        close(R);
        continue;
      }
      const race = R.race;
      if (R.phase === "count" && t >= race.goAt) (R.phase = "race"), (race.dirty = true), push(R);
      if (R.phase === "race") {
        const people = [...race.climbers.values()], still = people.filter((x) => !x.left && x.done == null);
        if (!race.horn) (race.horn = true), toRoom(R, { op: "horn" });
        if (!people.some((x) => !x.left)) endRace(R, "nobody climbing");
        else if (t >= race.endAt) endRace(R, "time");
        else if (!still.length) (race.upAt ??= t), t - race.upAt > 2600 && endRace(R, "all up"); // (a moment on top, to ring the bell)
        else {
          race.upAt = undefined;
          const rows = [...people.filter((x) => x.mv && !x.left && x.seat.pl).map((x) => [x.seat.id, ...x.mv]), ...race.npcs.filter((x) => x.c).map((x) => [x.id, ...rowOf(x.c.f).map(r2)])];
          toRoom(R, { op: "st", t, rows });
          if (race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
        }
      } else if (R.phase === "count" && race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
      else if (R.phase === "over" && t - R.overAt > CLIMBING.overMs) {
        R.phase = "room";
        R.race = null;
        R.touched = t;
        // "Play again" on the results screen: whoever tapped it is ready already, so when everyone here did the next
        // race starts now, with no second tap
        for (const s of seatsOf(R)) (s.ready = R.table.free && s.again && here(s) ? t : 0), (s.again = false);
        R.table.again(); // (the rematch plays for the same: everyone locks in again)
        push(R);
        maybeStart(R);
      } else if (R.phase === "room" && R.table.tick(t)) push(R);
      else if (R.phase === "room" && t - R.touched > CLIMBING.roomIdleMs) {
        for (const p of everyone(R)) say(p, "This party sat idle too long: start a new one."), Object.assign(p, { room: null, seat: null }), send(p, { op: "room", room: null });
        close(R);
      }
    } catch (e) {
      broke(R, e);
    }
  }
  // the NPCs keep real time: a late timer (a busy server) is made up in whole steps (a second at most)
  let lastDrive = clock(), owed = 0;
  function driveAll(t = clock()) {
    owed = Math.min(1, owed + Math.max(0, (t - lastDrive) / 1000));
    lastDrive = t;
    const step = 1 / CLIMBING.driveHz;
    for (; owed >= step; owed -= step) for (const R of [...rooms.values()]) try {
      if (R.phase === "race" && R.heldAt == null && R.race?.npcs.length) drive(R, t - (owed - step) * 1000, step);
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ----------------------------------------------------------------------------------------------------
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!bucket(pl, CLIMBING.opsPerSec)) return m.op === "mv" ? undefined : say(pl, "One thing at a time.");
    const R = pl.room, s = pl.seat;
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    if (R) R.active = clock(); // (its last word from a page: the quietest guest party is the one that makes room)
    switch (m.op) {
      case "mv":
        return R && s && (R.phase === "count" || R.phase === "race") ? moved(R, s, m) : undefined;
      case "top":
        return R && s ? topped(R, s, m) : undefined;
      case "new":
        return make(pl, m);
      case "join":
        return enter(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null });
      case "kit": {
        pl.kit = cleanKit(m.kit);
        if (!R || !s) return;
        s.kit = pl.kit;
        return push(R);
      }
      case "ready": {
        if (!R || !s) return;
        const want = Boolean(m.ready);
        // the race is on: Ready puts you on the wall at once, if it's only just gone
        if ((R.phase === "count" || R.phase === "race") && want && !R.race.climbers.has(s.id)) {
          if (clock() > R.race.goAt + CLIMBING.lateMs) return say(pl, "They're well up the wall by now: you're in the next race.");
          if (!addClimber(R, s, R.phase === "race")) return say(pl, "The wall's full: you're in the next race.");
          s.ready = clock();
          push(R);
          return toRoom(R, { op: "race", race: raceView(R) });
        }
        if (R.phase === "over") {
          // Play again, tapped on the results: kept for the room; once everyone here has tapped it the wait is over
          s.again = want;
          const present = seatsOf(R).filter(here);
          if (present.length && present.every((x) => x.again)) R.overAt = -Infinity;
          return;
        }
        if (R.phase !== "room") return;
        const wait = want && desk.notYet(R.table, s.account, pl.blocked);
        if (wait) return say(pl, wait);
        s.ready = want ? s.ready || clock() : 0;
        R.touched = clock();
        push(R);
        return maybeStart(R);
      }
      case "stake":
        // the host's pick: bragging rights, Send Power, or practice $SEND or ETH, and an amount
        if (!R || R.phase !== "room" || R.table.starting) return;
        if (R.host !== s?.id) return say(pl, "The party's host picks what it plays for.");
        R.touched = clock();
        return void R.table.set(m.kind, m.amount, { accounts: seatsOf(R).map((x) => x.account), blocked: pl.blocked }).then((no) => no && say(pl, no)).catch((e) => (log(`climbing: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
      case "locked":
        if (!R || !s || R.phase !== "room" || R.table.free) return;
        if (pl.blocked) return say(pl, BLOCKED_TEXT);
        return void R.table.lockIn(s.account, { ip: pl.ip, still: () => R.seats.get(s.id) === s }).then((r) => {
          if (R.seats.get(s.id) !== s) return;
          if (!r.ok && (r.text || r.need)) send(s.pl, { op: "say", text: r.text ?? "That didn't work: try again.", ...(r.need ? { need: r.need } : {}) });
          if (r.ok && m.ready) s.ready ||= clock();
          push(R);
          maybeStart(R);
        });
      case "anyway": {
        if (!R || !s || R.phase !== "room") return;
        if (!R.table.free) return say(pl, "Playing for something, the race starts when everyone's locked in and ready.");
        if (!s.ready) return say(pl, "Tap Ready first.");
        const wait = anywayIn(R, s);
        if (wait == null) return maybeStart(R);
        if (wait > 0) return say(pl, `You can start without them in ${Math.ceil(wait / 1000)} s.`);
        return start(R, seatsOf(R).filter((x) => x.ready && here(x)));
      }
      case "lock":
        // the host locks the party to who has a seat (or is watching) now, or opens it again; the lock is the party's,
        // so it passes with the host when they leave
        if (!R) return;
        if (R.host !== s?.id) return say(pl, "The party's host locks and unlocks it.");
        R.locked = m.on === true;
        R.touched = clock();
        return push(R);
      case "set": {
        if (!R || R.phase !== "room") return;
        if (R.host !== s?.id) return say(pl, "The party's host picks the wall and the NPCs.");
        if (WALL_IDS.includes(m.wall)) R.wall = m.wall;
        if (m.npcs !== undefined) R.npcs = clampN(m.npcs, 0, CLIMBING.max - 1, R.npcs) | 0;
        if (CLIMBER_LEVEL_IDS.includes(m.level)) R.level = m.level;
        for (const x of seatsOf(R)) x.ready = 0;
        R.touched = clock();
        return push(R);
      }
      default:
        return say(pl, "Unknown.");
    }
  }
  /** A page's socket: who it is (a Send ID's name, else a guest), then its messages. */
  async function connect(ws, req, identify) {
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, seat: null, watching: false, kit: null, closed: false, alive: true, missKey: `climbing:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, ops: { n: CLIMBING.opsPerSec * 2, at: clock() } };
    players.add(pl);
    const drop = () => {
      if (pl.closed) return;
      pl.closed = true;
      dropped(pl);
      players.delete(pl);
    };
    ws.on("close", drop);
    ws.on("error", drop);
    ws.on("pong", () => (pl.alive = true));
    const mayRead = frameGate(ws, FRAMES.climbing, clock); // (a flood is cut off before anything is read: frames.mjs)
    ws.on("message", (data) => {
      if (!mayRead()) return;
      let m;
      try {
        m = JSON.parse(String(data));
      } catch {
        return;
      }
      try {
        onMsg(pl, m);
      } catch (e) {
        say(pl, e instanceof HttpError ? e.message : "That didn't work: try again.");
        if (!(e instanceof HttpError)) log(`climbing: ${e.stack ?? e.message}`);
      }
    });
    try {
      const who = (await identify?.(req)) ?? null;
      if (who?.account) (pl.account = who.account), (pl.name = String(who.name ?? `Send ID #${who.account}`).slice(0, 32));
    } catch {}
    if (pl.cup && !pl.account) pl.name = pl.cup.name;
    pl.blocked = placeBlocked(placeOf(req));
    send(pl, { op: "hello", you: pl.id, name: pl.name, guest: !pl.account, now: clock(), sendId: pl.account || null, ...(pl.blocked ? { stakesBlocked: true } : {}) });
    return pl;
  }
  function ping() {
    for (const pl of players) {
      if (!pl.alive) {
        pl.ws.terminate?.();
        continue;
      }
      pl.alive = false;
      try {
        pl.ws.ping();
      } catch {}
    }
  }

  return {
    connect,
    onMsg,
    dropped,
    tick,
    driveAll,
    rooms,
    /** A party (any phase) holds this code. */
    has: (code) => rooms.has(normCode(code)),
    /** Send Tournaments' side of it (cupgame.mjs). */
    cup: { games: ["climbing"], most: () => CLIMBING.max, ways: () => CUP_WAYS, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The party `account` (or a page's `token`, with its code) has a seat in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const R0 = code ? rooms.get(normCode(code)) : null, h = token ? hash(String(token).slice(0, 64)) : null;
      const mine = (s) => Boolean((h && s.token === h) || (account && s.account === account));
      const R = (h && R0 && seatsOf(R0).some((s) => s.token === h) ? R0 : null) ?? (account ? [...rooms.values()].find((x) => seatsOf(x).some((s) => s.account === account)) : null);
      return R ? { code: R.code, live: isOn(R), away: seatsOf(R).some((s) => mine(s) && !s.pl) } : null;
    },
    save,
    load,
    /** The walls and their boards (each Send ID's best time up it since a span's start: rank.js SPANS), and your best up each (ms). */
    boards(account = 0, span = "all") {
      const mine = account && q ? Object.fromEntries(q.mine.all(account, WALLS_VERSION).map((r) => [r.wall, r.ms])) : {}, from = spanStart(span, clock());
      return { version: WALLS_VERSION, span, walls: WALLS.map((c) => ({ ...wallCard(c), board: q ? q.board.all(c.id, WALLS_VERSION, from) : [], ...(mine[c.id] ? { mine: mine[c.id] } : {}) })) };
    },
    start() {
      load();
      // (each wall is worked out once, a tenth of a second or two: one at a time, before anyone climbs it)
      WALL_IDS.forEach((id, k) => warm.push(setTimeout(() => wayUp(wallOf(id)), 4000 + k * 1500).unref()));
      timers = [setInterval(() => tick(), CLIMBING.tickMs), setInterval(() => driveAll(), 1000 / CLIMBING.driveHz), setInterval(ping, CLIMBING.pingMs)];
    },
    stop() {
      if (timers.length) save();
      for (const t of timers) clearInterval(t);
      for (const t of warm.splice(0)) clearTimeout(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/climbing: the walls and their boards (best times by Send ID). */
export async function climbingRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/climbing") return false;
  if (!m.climbing) fail(503, "Send Climbing isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metaclimbing:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.climbing.boards(who.account | 0, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  for (const c of b.walls) c.board = await Promise.all(c.board.map(async (r) => ({ name: await name(r.account), ms: r.ms })));
  sendJson(res, 200, b);
  return true;
}
