/**
 * Send Racing's server half (UNIVERSE.md §4 "Send Racing"), for one chain: races on the ten world courses
 * (public/js/racing/courses.js) by party code, the way Send Sports, Send Golf and the Colosseum are played. The page is
 * /racing (public/sendracing/, js/racing/); the cars and their physics are the Send Sky Circuit's.
 *
 * - **A party**: six letters (one code space with Send Sports, Send Golf and the Colosseum), its host, its course, its
 *   laps (courses.js LAPS) and its NPC racers (0–7, a level: circuit/npc.js), up to RACING.max racers on the grid's
 *   eight boxes (NPCs take the boxes nobody has), anyone past that watching. Guests race too (their laps go on no board).
 * - **The ready room**: the race starts when everyone in the room has tapped Ready. Nobody holds it up for long: once
 *   you've been ready `anywayMs` (and nobody new has come in) you may start without the rest, who stay in the room and,
 *   on Ready, start from the grid at once on their own count (late: they race the course, never for the win).
 * - **Late join and rejoin**: anyone may join a party with its code while it's on (in the room, counting down, racing:
 *   a racer joining mid-race starts late, as above). A seat is kept for whoever's page drops till the race is over (a
 *   waiting room: `awayMs`): back with its token (the page keeps it) or, a Send ID, from any page, they pick up where
 *   they were (in the race: their car where it stopped, their laps and checkpoints as they were). With nobody's page
 *   there the race waits, its clock standing still, and a server restart takes it up again where it stood (keep.mjs).
 * - **The race**: the count (`countMs`), then GO; every lap judged here from the moves each page sends (`mv`, ~10 a
 *   second), never from what a page says it did: a move faster than any car (`vmax`, with a little banked time for
 *   bunched packets), or off the deck (past the barriers, under or over it), isn't kept and the page is put back where
 *   it was (`snap`); the 12 gates are crossed in order (a crossing's time interpolated along its move); a sector or a lap
 *   quicker than the course allows isn't counted. Leaving your box in the count is a jump start (+`jumpMs`). The first
 *   on-time racer home wins; the rest have `afterWinMs` (or `maxMs` in all) to finish. Live positions go to the whole
 *   room ten times a second (`st`), the standings with every change (`race`).
 * - **NPC racers** are driven here at 30 Hz with the same physics and the course's obstacles, zones, pads and jumps
 *   (courses.js courseStep), bumping off each other and the people's cars as they're seen.
 * - **The board**: each Send ID's best lap on each course (racing_laps; PRIVACY.md). Guests' laps aren't kept.
 */
import { KEEP, createShelf, fillIn, hashToken as hash, newToken, plain, shiftTimes } from "./keep.mjs";
import { HttpError, LIMIT, MIN, fail, ipTag, noteRefusal, sendJson } from "../sendrh/util.mjs";
import { COURSES, COURSE_IDS, COURSES_VERSION, GATES, LAPS, courseCard, courseOf, courseStep, ds } from "../public/js/racing/courses.js";
import { crossAt } from "../public/js/meta/circuit/track.js";
import { CAR_VMAX, carById, cleanCar } from "../public/js/meta/circuit/cars.js";
import { createCar, speeds, stepCar, wearOff } from "../public/js/meta/circuit/physics.js";
import { NPC_LEVEL_IDS, NPC_MAX, createDriver, npcInput, npcLineup } from "../public/js/meta/circuit/npc.js";
import { bump } from "../public/js/meta/bump.js";
import { DRAFT } from "./cast.mjs";
import { CUPGAME, CUP_OFF, cupEmpty, cupIn, cupLate, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { normCode } from "./sports.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode } from "../public/js/partycode.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";

export const RACING_SCHEMA = `
-- Send Racing: one row per lap a Send ID drove in a party's race (ms; the course and its version; the car)
CREATE TABLE IF NOT EXISTS racing_laps (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, course TEXT NOT NULL, version INTEGER NOT NULL, car TEXT NOT NULL, ms INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS racing_laps_course ON racing_laps(course, version, ms);
`;
export const RACING = {
  max: 8, // racers on a grid (its boxes)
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
  countMs: 3_000,
  placeMs: 1_200, // from the start to the count (the pages put their cars in their boxes)
  anywayMs: 45_000,
  awayMs: 60_000, // a dropped page's seat is kept this long
  afterWinMs: 45_000,
  maxMs: 12 * MIN,
  cupMs: 3 * MIN, cupLapMs: 2 * MIN, // …and a tournament's race, and more for each lap
  overMs: 14_000, // the results, then the room again
  roomIdleMs: 20 * MIN,
  emptyMs: 90_000, // nobody's page in it: closed
  vmax: CAR_VMAX + 8, // m/s a kept move may go
  bankS: 1.2, // s of unused move time carried: a stalled server (or network) hands a page's moves over in a bunch
  deck: 3, // m past a barrier a move may be (a car's corner, a scrape)
  below: 4,
  above: 9, // (a jump's flight)
  creep: 4, // m from its box in the count: a jump start
  jumpMs: 5_000,
  strikes: 40, // moves put back before the page is told it's out of the race
};
const r2 = (v) => Math.round(v * 100) / 100;
const clampN = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [
  { id: "course", name: "Track", options: COURSES.map((c) => ({ id: c.id, name: c.name, icon: c.emoji, about: c.blurb })) },
  { id: "laps", name: "Laps", amount: true, std: "2", options: LAPS.map((n) => ({ id: String(n), name: String(n), say: n === 1 ? "1 lap" : `${n} laps` })) },
];

/**
 * @param o.db        the net's meta store (store.mjs) for the board, or null
 * @param o.codeTaken (code) → the page of another kind of party holding that code ("golf", "colosseum", a sport's id), else false
 */
export function createRacing({ db = null, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, draft = DRAFT, score = () => 0, stakes = null, looksOf = null, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(RACING_SCHEMA);
  const q = db
    ? {
        lap: db.prepare("INSERT INTO racing_laps (account, course, version, car, ms, at) VALUES (?, ?, ?, ?, ?, ?)"),
        // each Send ID's best lap on a course since a span's start (a tie: the one set first)
        board: db.prepare("SELECT account, car, MIN(ms) AS ms, at FROM racing_laps WHERE course = ? AND version = ? AND at >= ? GROUP BY account ORDER BY ms, at LIMIT 10"),
        mine: db.prepare("SELECT course, MIN(ms) AS ms FROM racing_laps WHERE account = ? AND version = ? GROUP BY course"),
      }
    : null;
  const rooms = new Map(); // code → room
  const desk = stakes ?? createStakes({ db, clock, log }); // what a party plays for (stakes.mjs)
  const players = new Set();
  let seq = 0, raceN = 0, timers = [], savedAt = 0, saveDue = false;
  const shelf = createShelf({ db, game: "racing", clock, log });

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
    return Math.max(0, RACING.anywayMs - (clock() - Math.max(s.ready, ...seatsOf(R).map((x) => x.joined))));
  }
  function view(R) {
    return {
      code: R.code, host: R.host, course: R.course, laps: R.laps, npcs: R.npcs, level: R.level, phase: R.phase, max: RACING.max, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}),
      // (each one's chosen Sendling, its look: its Vehicle wrap goes on their car, sendlings/chosen.js)
      members: seatsOf(R).map((s) => ({ id: s.id, name: s.name, guest: !s.account, sendId: s.account || null, locked: R.table.isIn(s.account), ready: Boolean(s.ready), away: !s.pl, car: s.car, racing: Boolean(R.race?.racers.has(s.id)), ...(s.look ? { sendling: s.look } : {}) })),
      watchers: R.watchers.size,
      stake: R.table.view(),
      stakes: desk.limits(),
      ...(R.last ? { last: R.last } : {}),
      ...holdView(R),
    };
  }
  /** A race that's waiting for someone to be back, or counting in again (the page says so over the course). */
  function holdView(R) {
    if (R.heldAt == null) return {};
    if (R.goAgain) return { hold: { ms: Math.max(0, R.goAgain - clock()) } };
    return { hold: { for: seatsOf(R).filter((s) => !s.pl && R.race?.racers.has(s.id)).map((s) => s.name) } };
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
    const s = { id: ++seq, token: kept, name: pl.name, account: pl.account, car: cleanCar(pl.car ?? null), ready: 0, joined: t, pl, awayAt: 0 };
    R.seats.set(s.id, s);
    Object.assign(pl, { room: R, seat: s, watching: false });
    lookFor(s, R);
    return { s, token };
  }
  // --- whose rooms (RACING.guestRooms) ---------------------------------------------------------------------------------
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
      if (n >= RACING.guestRooms) {
        const out = quietestGuestRoom(t, RACING.guestQuietMs, mine);
        if (!out) return noteRefusal(LIMIT.racingGuests), say(pl, "Send Racing is full for guests just now: sign up (free) and a party is always yours, or try again in a minute."), false;
        closeRoom(out, "This party sat quiet while Send Racing was full, so it made room: start another any time.");
      }
    }
    if (rooms.size - (mine ? 1 : 0) >= RACING.rooms) {
      const out = pl.account ? quietestGuestRoom(t, 0, mine) : null;
      if (!out) return say(pl, "Send Racing is full just now: try again in a minute."), false;
      closeRoom(out, "Send Racing is full, so this party made room for a signed-in player: sign up (free) to keep yours.");
    }
    return true;
  }
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: "racing", seats: () => RACING.max, push: () => rooms.get(R.code) === R && push(R), reset: () => seatsOf(R).forEach((x) => (x.ready = 0)), live: () => rooms.get(R.code) === R, kept });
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
    const x = R.race?.racers.get(s.id);
    if (x && !x.result) (x.result = { dnf: "left" }), (R.race.dirty = true);
    unseat(R, s);
    if (!R.seats.size && !R.watchers.size) return close(R);
    push(R);
    maybeStart(R);
  }
  function make(pl, m) {
    if (!roomFor(pl)) return;
    leave(pl);
    letGo(pl);
    if (m.car) pl.car = cleanCar(m.car);
    const R = { code: newCode(), host: null, course: COURSE_IDS.includes(m.course) ? m.course : COURSE_IDS[0], laps: LAPS.includes(Number(m.laps)) ? Number(m.laps) : 3, npcs: clampN(m.npcs, 0, NPC_MAX, 0) | 0, level: NPC_LEVEL_IDS.includes(m.level) ? m.level : "normal", seats: new Map(), watchers: new Set(), phase: "room", race: null, touched: clock(), overAt: 0, emptyAt: 0, last: null };
    R.table = tableFor(R);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    rooms.set(R.code, R);
    const { s, token } = seatFor(pl, R);
    R.host = s.id;
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    log(`racing: party ${R.code}: ${R.course}, ${R.laps} laps`);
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
    if (m.car) pl.car = cleanCar(m.car);
    // yours already (your page dropped, or you left this tab for another): back in your seat, where you were
    const kept = m.seat ? R.seats.get(Number(m.seat) | 0) : null;
    const mine = (kept && kept.token === hash(String(m.token ?? "")) ? kept : null) ?? (pl.account ? seatsOf(R).find((s) => s.account === pl.account) : null) ?? (R.cup && pl.cup?.key === R.cup.key ? seatsOf(R).find((s) => cupSeatOf(R, s.id) === pl.cup.seat) : null);
    if (mine) return back(pl, R, mine);
    if (pl.room === R) return push(R);
    if (m.back) return send(pl, { op: "gone", code });
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    // its host locked it ({ op: "lock" }): nobody new gets in, to race or to watch (a kept seat came back above)
    if (R.locked) return say(pl, PARTY_LOCKED);
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (!R.table.free && !pl.account) return say(pl, `Party ${code} plays for a stake: sign up (free) to join it, or start a party of your own.`);
    leave(pl);
    letGo(pl, R);
    if (R.seats.size >= RACING.max) {
      if (R.watchers.size >= RACING.watchers) return say(pl, `Party ${code} is full.`);
      R.watchers.add(pl);
      Object.assign(pl, { room: R, seat: null, watching: true });
      say(pl, `Party ${code} has ${RACING.max} racers already: you're watching.`);
      push(R);
      if (R.race) send(pl, { op: "race", race: raceView(R) });
      return;
    }
    const { s, token } = seatFor(pl, R);
    cupIn(R, s.id, pl);
    R.emptyAt = 0;
    if (R.cup && racing(R)) addRacer(R, s, true); // (a tournament's racer, late: straight onto the grid)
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
    const x = R.race?.racers.get(s.id);
    if (R.race) send(pl, { op: "race", race: raceView(R), ...(x ? { resume: { p: [x.pos.x, x.pos.y, x.pos.z], ry: x.pos.ry } } : {}) });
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
  /** Out of the party: a racer mid-race is out of it (they can come back while the seat is kept: rejoin, not leave). */
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.watching) R.watchers.delete(pl);
    else if (pl.seat) {
      const s = pl.seat, x = R.race?.racers.get(s.id);
      if (x && !x.result) (x.result = { dnf: "left" }), (R.race.dirty = true);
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
    if (racing(R) && !seatsOf(R).some(here)) R.heldAt ??= clock(); // (nobody racing is there: it waits from now)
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
  /** A race, its racer and its NPC as each begins (one from the save has whatever's since been added to them, too: wake). */
  const blank = () => ({ n: 0, course: null, K: null, laps: LAPS[0], at: 0, goAt: 0, racers: new Map(), npcs: [], winner: null, winAt: 0, dirty: true, slots: new Set() });
  const racer0 = () => ({ seat: null, slot: null, late: false, goAt: 0, laps: 0, cp: 0, started: false, lapT0: 0, best: null, result: null, jump: false, strikes: 0, bank: RACING.bankS, hint: -1, s: 0, pos: null, gates: 0 });
  const npc0 = () => ({ id: 0, name: "", cast: null, car: null, slot: 0, spec: null, d: null, c: null, knocked: new Set(), laps: 0, cp: 0, started: false, lapT0: 0, best: null, result: null, lastS: 0, prog: 0 });
  function start(R, seats) {
    const K = courseOf(R.course), T = K.T, t = clock();
    const racers = new Map();
    const race = { ...blank(), n: ++raceN, course: R.course, K, laps: R.laps, at: t, goAt: t + RACING.placeMs + RACING.countMs, racers };
    R.race = race;
    R.phase = "count";
    R.last = null;
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    seats.forEach((s) => addRacer(R, s, false));
    // NPCs in the boxes left (never more than the host asked for)
    const free = T.grid.filter((g) => !race.slots.has(g.n)).slice(0, R.npcs);
    if (free.length) {
      const line = npcLineup(free.length, random, seats[0]?.car?.id ?? null, null);
      // at the wheel: Sendy Universe NPCs from the server's draft (none racing or playing anywhere else)
      draft.release(R);
      (R.cup ? cupNpcs(R).map((s) => ({ id: s.npc, name: s.name })) : draft.take(R, line.length)).forEach((c, k) => Object.assign(line[k], { name: c.name, cast: c.id }));
      free.forEach((g, k) => {
        const spec = carById(line[k].car.id), d = createDriver(spec, R.level, random, null, T); // (its pace: the level's share of its own car's limit)
        d.L = { ...d.L, pads: 0 }; // (the Sky Circuit's pads aren't on these courses)
        const c = createCar(spec, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
        Object.assign(c, { s: g.s, padT: 0 });
        race.npcs.push({ ...npc0(), id: -(k + 1), name: line[k].name, cast: line[k].cast ?? null, car: line[k].car, slot: g.n, spec, d, c, lapT0: race.goAt, lastS: g.s });
        race.slots.add(g.n);
      });
    }
    cupOn(R, RACING.cupMs + race.laps * RACING.cupLapMs, cups, race.goAt);
    log(`racing: party ${R.code}: race ${race.n} on ${R.course}, ${racers.size} racing, ${race.npcs.length} NPCs`);
    push(R);
    toRoom(R, { op: "race", race: raceView(R) });
  }
  /** Seat s onto the race's grid (late: it's on already, so their own count starts now). */
  function addRacer(R, s, late) {
    const race = R.race, T = race.K.T, t = clock();
    const g = T.grid.find((b) => !race.slots.has(b.n)) ?? (late ? freeNpcBox(R) : null);
    if (!g) return false;
    race.slots.add(g.n);
    const goAt = late ? t + RACING.placeMs + RACING.countMs : race.goAt;
    race.racers.set(s.id, { ...racer0(), seat: s, slot: g, late, goAt, lapT0: goAt, s: g.s, pos: { x: g.x, y: g.y, z: g.z, ry: g.yaw, vx: 0, vz: 0, f: 0, t } });
    race.dirty = true;
    return true;
  }
  /** A late racer takes the box of an NPC that hasn't left it (that NPC drops out), if there's no free one. */
  function freeNpcBox(R, race = R.race) {
    const k = race.npcs.findIndex((x) => !x.started);
    if (k < 0) return null;
    const [x] = race.npcs.splice(k, 1);
    draft.release(R, [x.cast]);
    race.slots.delete(x.slot);
    return race.K.T.grid[x.slot];
  }

  // --- the race ---------------------------------------------------------------------------------------------------------
  /** The standings: the on-time racers home (by time), then the rest by how far round; late racers after; out last. */
  function standings(race) {
    const L = race.K.T.length, G = race.K.T.gates;
    const prog = (x) => (x.started ? x.laps * GATES + ((x.cp - 1 + GATES) % GATES) + 1 : 0) * L + (x.started ? ds(G[(x.cp - 1 + GATES) % GATES].s, x.s, L) : ds(0, x.s, L));
    const rows = [...[...race.racers.values()].map((x) => ({ id: x.seat.id, name: x.seat.name, car: x.seat.car, x })), ...race.npcs.map((x) => ({ id: x.id, name: x.name, car: x.car, npc: true, x }))];
    const rank = (r) => (r.x.result?.dnf ? 3 : r.x.late ? 2 : r.x.result ? 0 : 1);
    rows.sort((a, b) => rank(a) - rank(b) || (a.x.result?.ms ?? 0) - (b.x.result?.ms ?? 0) || prog(b.x) - prog(a.x));
    return rows;
  }
  function raceView(R) {
    const race = R.race;
    if (!race) return null;
    const t = R.heldAt ?? clock(); // (a race that waits: its clock stands still with it)
    return {
      n: race.n, course: race.course, laps: race.laps, phase: R.phase, now: t, goAt: race.goAt, winner: race.winner, winAt: race.winAt || 0, afterWinMs: RACING.afterWinMs,
      racers: standings(race).map((r, k) => ({ id: r.id, name: r.name, car: r.car, place: k + 1, slot: r.x.slot?.n ?? r.x.slot, laps: r.x.laps, cp: r.x.cp, best: r.x.best, ...(r.npc ? { npc: true } : {}), ...(r.x.late ? { late: true, goAt: r.x.goAt } : {}), ...(r.x.jump ? { jump: true } : {}), ...(r.x.result ? { result: r.x.result } : {}), ...(!r.npc && !r.x.seat.pl ? { away: true } : {}) })),
    };
  }
  /** A move from seat s's page: kept (and judged) or put back. */
  function moved(R, s, m) {
    if (R.heldAt != null) return; // (it waits: nobody moves)
    const race = R.race, x = race?.racers.get(s.id), t = clock();
    if (!x || x.result) return;
    const p = m.p;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(num) || !num(m.ry)) return;
    const K = race.K, T = K.T, last = x.pos;
    // in the count: anywhere but its box is a jump start (once), and it's put back
    if (t < x.goAt) {
      if (Math.hypot(p[0] - x.slot.x, p[2] - x.slot.z) > RACING.creep) {
        if (!x.jump) (x.jump = true), (race.dirty = true);
        return snap(s, x, { x: x.slot.x, y: x.slot.y, z: x.slot.z, ry: x.slot.yaw });
      }
      x.pos = { ...last, t };
      return;
    }
    // (the time since the last kept move, and what's banked from before it: a move put back banks nothing)
    const bank = Math.min(RACING.bankS, x.bank + (t - last.t) / 1000);
    const d = Math.hypot(p[0] - last.x, p[2] - last.z);
    if (d > RACING.vmax * bank + 1.5) return strike(s, x, `too fast: ${d.toFixed(1)} m on ${bank.toFixed(2)} s`);
    const e = T.deckAt(p[0], p[2], x.hint, {});
    x.hint = e.i;
    if (e.i < 0 || Math.abs(e.off) > T.half + RACING.deck || p[1] < e.y - RACING.below || p[1] > e.y + RACING.above) return strike(s, x, "off the track");
    const v = Array.isArray(m.v) && m.v.length === 2 && m.v.every(num) ? m.v : [0, 0];
    const now = { x: p[0], y: p[1], z: p[2], ry: m.ry, vx: Math.max(-RACING.vmax, Math.min(RACING.vmax, v[0])), vz: Math.max(-RACING.vmax, Math.min(RACING.vmax, v[1])), f: (m.f | 0) & 15, t };
    x.bank = Math.max(0, bank - d / RACING.vmax);
    gates(R, x, last, now);
    x.pos = now;
    x.s = e.s;
    x.off = e.off;
  }
  function strike(s, x, why) {
    x.strikes++;
    if (x.strikes === 1 || x.strikes % RACING.strikes === 0) log(`racing: seat ${s.id} (#${s.account}): ${x.strikes} move${x.strikes > 1 ? "s" : ""} put back (${why})`);
    snap(s, x, x.pos);
  }
  const snap = (s, x, p) => send(s.pl, { op: "snap", p: [p.x, p.y, p.z], ry: p.ry ?? x.pos.ry });
  /** The gates crossed between two kept moves, in order: checkpoints, laps, the finish. */
  function gates(R, x, a, b) {
    const race = R.race, K = race.K, T = K.T, A = [a.x, a.z], B = [b.x, b.z];
    for (let n = 0; n < GATES; n++) {
      const g = T.gates[x.cp], f = crossAt(A, B, g.a, g.b);
      if (f < 0 || (B[0] - A[0]) * g.fx + (B[1] - A[1]) * g.fz <= 0) return;
      const tc = a.t + (b.t - a.t) * f;
      if (!x.started) {
        // off the grid, over the line: the race's first lap runs from GO (the grid stands behind the line)
        if (x.cp !== 0) return;
        Object.assign(x, { started: true, cp: 1, lastGate: tc });
        race.dirty = true;
        continue;
      }
      if (tc - x.lastGate < K.minSectorMs) (x.quick = true), log(`racing: seat ${x.seat.id} (#${x.seat.account}): a sector in ${Math.round(tc - x.lastGate)} ms (its lap won't count)`);
      x.lastGate = tc;
      x.gates++;
      if (x.cp !== 0) {
        x.cp = (x.cp + 1) % GATES;
        race.dirty = true;
        continue;
      }
      // the line: a lap
      const ms = Math.round(tc - x.lapT0);
      if (ms < K.minLapMs || x.quick) {
        log(`racing: seat ${x.seat.id} (#${x.seat.account}): a lap of ${ms} ms on ${K.id} not counted (${x.quick ? "a sector too quick" : `under ${K.minLapMs}`})`);
        Object.assign(x, { lapT0: tc, cp: 1, quick: false });
        continue;
      }
      x.laps++;
      (x.splits ??= []).push(ms);
      const pb = x.best == null || ms < x.best;
      x.best = Math.min(x.best ?? Infinity, ms);
      x.lapT0 = tc;
      x.cp = 1;
      if (x.seat.account && q) q.lap.run(x.seat.account, K.id, COURSES_VERSION, x.seat.car?.id ?? "", ms, clock()), (x.xp = (x.xp ?? 0) + (score(x.seat.account, "racingLap") || 0)); // (and Universe XP: xp.mjs SCORE_XP)
      toRoom(R, { op: "lap", id: x.seat.id, name: x.seat.name, n: x.laps, ms, pb });
      if (x.laps >= race.laps) finish(R, x, tc);
      race.dirty = true;
    }
  }
  function finish(R, x, tc) {
    const race = R.race;
    x.result = { ms: Math.round(tc - x.goAt) + (x.jump ? RACING.jumpMs : 0), best: x.best, splits: x.splits ?? [], ...(x.jump ? { jump: true } : {}) };
    if (!x.late) (race.winner ??= x.seat.id), (race.winAt ||= clock());
    race.dirty = true;
  }
  function endRace(R, why = "") {
    const race = R.race;
    for (const x of race.racers.values()) if (!x.result) x.result = { dnf: x.seat.pl ? "time" : "left" };
    for (const x of race.npcs) if (!x.result) x.result = { dnf: "time" };
    draft.release(R);
    const v = raceView(R);
    const xpOf = (id) => race.racers.get(id)?.xp ?? 0; // (the Universe XP each lap gave: the results screen's)
    R.last = { n: race.n, course: race.course, laps: race.laps, winner: race.winner, rows: v.racers.map((r) => ({ id: r.id, name: r.name, place: r.place, result: r.result, best: r.best, npc: r.npc ?? false, late: r.late ?? false, xp: xpOf(r.id) })) };
    // what it was raced for: the first home of those who locked in (nobody home: everyone's own back)
    const first = standings(race).find((r) => !r.npc && !r.x.late && r.x.result?.ms && R.table.playing?.stakers.some((k) => k.account === r.x.seat.account));
    const won = R.table.finish(first ? [first.x.seat.account] : [], (msg) => {
      if (R.last?.n === race.n) R.last.stakes = msg;
      toRoom(R, { op: "stakes", stakes: msg });
    });
    if (won) R.last.stakes = won;
    R.phase = "over";
    R.overAt = clock();
    saveDue = true; // (a race that's over is never taken up again)
    toRoom(R, { op: "race", race: { ...v, phase: "over" } });
    toRoom(R, { op: "over", last: R.last });
    cupOver(R, standings(race).map((r) => (r.npc ? { npc: r.x.cast } : { id: r.id, ...(r.x.result?.dnf === "left" ? { place: null } : {}) })), cups);
    log(`racing: party ${R.code}: race ${race.n} over${why ? ` (${why})` : ""}`);
    push(R);
  }

  // --- the NPCs: driven here --------------------------------------------------------------------------------------------
  const hullA = {}, hullB = {};
  function drive(R, t, dt) {
    const race = R.race, K = race.K, T = K.T, L = T.length;
    if (!race.npcs.length || t < race.goAt) return;
    // what each NPC sees: the others, the people's cars (as their pages last said), the obstacles (to steer round)
    const cars = [
      ...race.npcs.map((x) => ({ id: x.id, s: x.c.s, off: x.c.off ?? 0, u: speeds(x.c).u })),
      ...[...race.racers.values()].map((x) => ({ id: x.seat.id, s: x.s, off: x.off ?? 0, u: Math.hypot(x.pos.vx, x.pos.vz) })),
      ...K.obstacles.map((o) => ({ id: `o${o.i}`, s: o.s, off: o.off, u: 0 })),
    ];
    for (const x of race.npcs) {
      if (x.result) {
        // home: it coasts to a stop
        stepCar(x.c, dt, { thr: 0, brake: 0.6, steer: 0, hold: true }, T);
        continue;
      }
      const c = x.c, inp = npcInput(x.d, c, T, { t: (t - race.goAt) / 1000, cars: cars.filter((q) => q.id !== x.id), lead: 0 }, dt);
      if (c.padT > 0) inp.boost = true;
      const sb = c.s;
      wearOff(c, dt); // (a patch of ice's slick wears off, as on a page)
      stepCar(c, dt, inp, T);
      courseStep(K, c, dt, sb, x.knocked);
      // bumps: another NPC (both move) or a person's car (as seen: only the NPC moves)
      Object.assign(hullA, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz, r: -c.r });
      for (const y of race.npcs) {
        if (y === x || Math.abs(y.c.x - c.x) > 6 || Math.abs(y.c.z - c.z) > 6) continue;
        Object.assign(hullB, { x: y.c.x, y: y.c.y, z: y.c.z, yaw: y.c.yaw, vx: y.c.vx, vz: y.c.vz, r: -y.c.r });
        if (bump({ kind: "car", h: hullA }, { kind: "car", h: hullB, moves: true })) Object.assign(y.c, { x: hullB.x, z: hullB.z, vx: hullB.vx, vz: hullB.vz, r: -hullB.r });
      }
      for (const y of race.racers.values()) {
        if (Math.abs(y.pos.x - c.x) > 6 || Math.abs(y.pos.z - c.z) > 6 || Math.abs(y.pos.y - c.y) > 2) continue;
        bump({ kind: "car", h: hullA }, { kind: "car", h: { x: y.pos.x, y: y.pos.y, z: y.pos.z, yaw: y.pos.ry, vx: y.pos.vx, vz: y.pos.vz }, moves: false });
      }
      Object.assign(c, { x: hullA.x, z: hullA.z, vx: hullA.vx, vz: hullA.vz, r: -hullA.r });
      // its laps, from its way round (it can't cut: it's driven here)
      const step = ds(x.lastS, c.s, L);
      x.prog += step;
      if (x.lastS > L * 0.75 && c.s < L * 0.25 && step > 0) {
        const tc = t;
        if (!x.started) Object.assign(x, { started: true, prog: 0 });
        else if (x.prog > L * 0.8) {
          x.laps++;
          const ms = Math.round(tc - x.lapT0);
          x.best = Math.min(x.best ?? Infinity, ms);
          x.lapT0 = tc;
          x.prog = 0;
          if (x.laps >= race.laps) {
            x.result = { ms: Math.round(tc - race.goAt), best: x.best };
            race.winner ??= x.id; // (an NPC home first wins it, but only a person's finish starts the clock on the rest)
            race.dirty = true;
          }
        }
      }
      x.lastS = c.s;
      x.s = c.s;
      x.cp = x.started ? (Math.floor(c.s / (L / GATES)) + 1) % GATES : 0;
    }
  }
  function npcRows(race) {
    return race.npcs.map((x) => [x.id, r2(x.c.x), r2(x.c.y), r2(x.c.z), r2(x.c.yaw), r2(x.c.vx), r2(x.c.vz), (x.c.air ? 1 : 0) | (x.c.padT > 0 || x.c.boost ? 2 : 0)]);
  }

  // --- the clock ----------------------------------------------------------------------------------------------------------
  const racing = (R) => R.phase === "count" || R.phase === "race";
  /**
   * Does R's race stand still now? With no racer's page there it waits for the first one back (KEEP.pauseMs, then it's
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
  // (what isn't the race's own time: a seat's, a course's)
  const STILL = new Set(["K", "seat", "spec", "slot"]), NOT_KEPT = new Set(["pl", "K", "table", "watchers"]);
  /** An NPC driver taken up again: its car and its place are numbers; only its luck is a function. */
  function wakeNpc(race, level, x) {
    const spec = (x.spec = carById(x.car.id));
    fillIn(x, npc0());
    fillIn(x.c, createCar(spec, x.c));
    fillIn(x.d, createDriver(spec, level, random, null, race.K.T));
    x.d.random = random;
  }
  /** Every party written to the save. */
  function save(t = clock()) {
    savedAt = t;
    saveDue = false;
    shelf.save([...rooms.values()].map((R) => ({ code: R.code, state: { R: plain(R, NOT_KEPT), table: R.table.keep() } })));
  }
  /** Something in party R's own game went wrong (a bug, or a save this build reads differently): it ends alone, everyone told, any stake back; every other party plays on. */
  function broke(R, e) {
    log(`racing: party ${R.code} ended: ${e?.stack ?? e}`);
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
    if (rooms.size) log(`racing: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
  }
  function wake(code, at, state, t) {
    const { R, table } = state;
    if (rooms.has(code) || !R.seats.size || !COURSE_IDS.includes(R.course)) return;
    for (const s of R.seats.values()) Object.assign(s, { pl: null, awayAt: t }), (seq = Math.max(seq, s.id));
    Object.assign(R, { watchers: new Set(), touched: t, overAt: t, emptyAt: t });
    R.table = tableFor(R, table);
    if (R.race) {
      raceN = Math.max(raceN, R.race.n);
      fillIn(R.race, blank()).K = courseOf(R.race.course);
      for (const x of R.race.racers.values()) fillIn(x, racer0());
      for (const x of R.race.npcs) wakeNpc(R.race, R.level, x);
      draft.adopt(R, R.race.npcs.map((x) => x.cast).filter(Boolean));
      // (it stood still from the moment it was written)
      if (racing(R)) Object.assign(R, { heldAt: R.heldAt ?? at, goAgain: 0, waitTill: t + KEEP.waitMs });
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
    const t = clock(), { course, laps } = cupWay(CUP_WAYS, way, seats, random);
    const npcs = seats.filter((s) => s.npc).length;
    const R = { code: newCode(), host: null, course, laps: Number(laps), npcs, level: NPC_LEVEL_IDS.includes(level) ? level : "normal", phase: "room", seats: new Map(), watchers: new Set(), race: null, last: null, touched: t, overAt: 0, emptyAt: 0, cup: cupOf({ key, seats }, t) };
    R.table = tableFor(R);
    rooms.set(R.code, R);
    return R.code;
  }
  function tick(t = clock()) {
    if (saveDue || t - savedAt > KEEP.saveMs) save(t);
    for (const R of [...rooms.values()]) try {
      // a race keeps every seat till it's over; a waiting room (and the results) keep one awayMs
      if (racing(R)) {
        if (waits(R, t)) continue;
      } else
        for (const s of seatsOf(R))
          if (!s.pl && t - Math.max(s.awayAt, R.overAt ?? 0) > RACING.awayMs) {
            unseat(R, s);
            push(R);
            maybeStart(R);
          }
      if (R.cup && !racing(R)) {
        cupTick(R, t);
        continue;
      }
      if (!R.seats.size && !R.watchers.size) {
        close(R);
        continue;
      }
      if (!racing(R) && R.emptyAt && t - R.emptyAt > RACING.emptyMs && !seatsOf(R).some(here) && !R.watchers.size) {
        close(R);
        continue;
      }
      const race = R.race;
      if (R.phase === "count" && t >= race.goAt) (R.phase = "race"), (race.dirty = true), push(R);
      if (R.phase === "race") {
        const all = [...race.racers.values(), ...race.npcs];
        const people = [...race.racers.values()];
        if (people.length && people.every((x) => x.result)) endRace(R, "everyone home");
        else if (!people.length) endRace(R, "nobody racing");
        else if (race.winAt && t - race.winAt > RACING.afterWinMs) endRace(R, "time");
        else if (t - race.goAt > RACING.maxMs || cupLate(R, t)) endRace(R, "too long");
        else if (all.length) {
          const rows = [...people.map((x) => [x.seat.id, r2(x.pos.x), r2(x.pos.y), r2(x.pos.z), r2(x.pos.ry), r2(x.pos.vx), r2(x.pos.vz), x.pos.f]), ...npcRows(race)];
          toRoom(R, { op: "st", t, rows });
          if (race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
        }
      } else if (R.phase === "count" && race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
      else if (R.phase === "over" && t - R.overAt > RACING.overMs) {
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
      else if (R.phase === "room" && t - R.touched > RACING.roomIdleMs) {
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
    const step = 1 / RACING.driveHz;
    for (; owed >= step; owed -= step) for (const R of [...rooms.values()]) try {
      if (R.phase === "race" && R.heldAt == null && R.race?.npcs.length) drive(R, t - (owed - step) * 1000, step);
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ----------------------------------------------------------------------------------------------------
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!bucket(pl, RACING.opsPerSec)) return m.op === "mv" ? undefined : say(pl, "One thing at a time.");
    const R = pl.room, s = pl.seat;
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    if (R) R.active = clock(); // (its last word from a page: the quietest guest party is the one that makes room)
    switch (m.op) {
      case "mv":
        return R && s && (R.phase === "count" || R.phase === "race") ? moved(R, s, m) : undefined;
      case "new":
        return make(pl, m);
      case "join":
        return enter(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null });
      case "car": {
        pl.car = cleanCar(m.car);
        if (!R || !s) return;
        if (R.race?.racers.has(s.id) && R.phase !== "over") return say(pl, "Your car's on the grid: change it after the race.");
        s.car = pl.car;
        return push(R);
      }
      case "ready": {
        if (!R || !s) return;
        const want = Boolean(m.ready);
        // the race is on: Ready puts you on the grid at once, on your own count (late)
        if ((R.phase === "count" || R.phase === "race") && want && !R.race.racers.has(s.id)) {
          if (R.race.winner) return say(pl, "This race is nearly over: you're in the next one.");
          if (!addRacer(R, s, R.phase === "race" || clock() > R.race.goAt - RACING.countMs)) return say(pl, "The grid's full: you're in the next race.");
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
        return void R.table.set(m.kind, m.amount, { accounts: seatsOf(R).map((x) => x.account), blocked: pl.blocked }).then((no) => no && say(pl, no)).catch((e) => (log(`racing: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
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
        if (R.host !== s?.id) return say(pl, "The party's host picks the course, the laps and the NPCs.");
        if (COURSE_IDS.includes(m.course)) R.course = m.course;
        if (LAPS.includes(Number(m.laps))) R.laps = Number(m.laps);
        if (m.npcs !== undefined) R.npcs = clampN(m.npcs, 0, NPC_MAX, R.npcs) | 0;
        if (NPC_LEVEL_IDS.includes(m.level)) R.level = m.level;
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
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, seat: null, watching: false, car: null, closed: false, alive: true, missKey: `racing:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, ops: { n: RACING.opsPerSec * 2, at: clock() } };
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
    const mayRead = frameGate(ws, FRAMES.racing, clock); // (a flood is cut off before anything is read: frames.mjs)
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
        if (!(e instanceof HttpError)) log(`racing: ${e.stack ?? e.message}`);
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
    cup: { games: ["racing"], most: () => RACING.max, ways: () => CUP_WAYS, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The party `account` (or a page's `token`, with its code) has a seat in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const R0 = code ? rooms.get(normCode(code)) : null, h = token ? hash(String(token).slice(0, 64)) : null;
      const mine = (s) => Boolean((h && s.token === h) || (account && s.account === account));
      const R = (h && R0 && seatsOf(R0).some((s) => s.token === h) ? R0 : null) ?? (account ? [...rooms.values()].find((x) => seatsOf(x).some((s) => s.account === account)) : null);
      return R ? { code: R.code, live: racing(R), away: seatsOf(R).some((s) => mine(s) && !s.pl) } : null;
    },
    save,
    load,
    /** The courses and their boards (best lap per Send ID since a span's start: rank.js SPANS), and yours. */
    boards(account = 0, span = "all") {
      const mine = account && q ? Object.fromEntries(q.mine.all(account, COURSES_VERSION).map((r) => [r.course, r.ms])) : {}, from = spanStart(span, clock());
      return { version: COURSES_VERSION, span, courses: COURSES.map((c) => ({ ...courseCard(c), length: Math.round(courseOf(c.id).T.length), board: q ? q.board.all(c.id, COURSES_VERSION, from) : [], ...(mine[c.id] ? { mine: mine[c.id] } : {}) })) };
    },
    start() {
      load();
      timers = [setInterval(() => tick(), RACING.tickMs), setInterval(() => driveAll(), 1000 / RACING.driveHz), setInterval(ping, RACING.pingMs)];
    },
    stop() {
      if (timers.length) save();
      for (const t of timers) clearInterval(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/racing: the courses and their boards (best laps by Send ID). */
export async function racingRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/racing") return false;
  if (!m.racing) fail(503, "Send Racing isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metaracing:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.racing.boards(who.account | 0, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  for (const c of b.courses) c.board = await Promise.all(c.board.map(async (r) => ({ name: await name(r.account), car: r.car, ms: r.ms })));
  sendJson(res, 200, b);
  return true;
}
