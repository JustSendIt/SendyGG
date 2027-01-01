/**
 * Send Skiing's server half (UNIVERSE.md §4 "Send Skiing"), for one chain: park events scored on tricks (`trick`:
 * each re-scored from the moves kept; standings by score; `skiing_scores`), and ski races on the ten courses
 * (public/js/skiing/courses.js) by party code, the way Send Sports, Send Golf, Send Racing and the Colosseum are played.
 * The page is /skiing (public/sendskiing/, js/skiing/); the skiing is Sendy Universe's own (public/js/meta/ski/ride.js,
 * unchanged: the resort in the world is as it was, and nothing here touches it).
 *
 * - **A party**: six letters (one code space with the other games), its host, its course and its NPC racers (0–7, a
 *   level: skiing/npc.js), up to SKIING.max racers side by side at the start (NPCs take the places nobody has), anyone
 *   past that watching. Guests race too (their runs go on no board).
 * - **The ready room**: the race starts when everyone in the room has tapped Ready. Nobody holds it up for long: once
 *   you've been ready `anywayMs` (and nobody new has come in) you may start without the rest, who stay in the room and,
 *   on Ready, start at once on their own count (late: their time is their own run's).
 * - **Late join and rejoin**: anyone may join a party with its code while it's on. A seat is kept for whoever's page
 *   drops (`awayMs`): back with its token (the page keeps it) or, a Send ID, from any page, they pick up where they
 *   were (in the race: where they stopped, their gates as they were).
 * - **The race**: the helicopter's drop (`introMs`: every page shows it at the same moment), the count (`countMs`), then GO; everyone leaves the start together, and every run is judged here from
 *   the moves each page sends (`mv`, ~10 a second), never from what a page says it did: a move faster than skis go
 *   (`vmax`, with a little banked time for bunched packets), off the mountain, under the snow or far over it, or more
 *   than RULES.back (and `backMore`) m back up the hill from the furthest down they've been (downhill.js), isn't
 *   kept and the page is put back where it was (`snap`); a gate is passed when a move crosses between its two poles
 *   (courses.js judgeGates), in order down the hill; a missed gate adds RULES.penaltyMs, more than half of them missed
 *   is no time (the Send Cup's rules, ski.mjs); the finish is the move that crosses the line, its time interpolated
 *   along it; a run quicker than the course allows isn't counted. The best time wins. Once the first person is home
 *   with a time the rest have `afterWinMs` (or `maxMs` in all) to finish; when everyone is, the NPCs still on the hill
 *   are skied to the line at once (finishNpcs), so each has the time it would have set. Live positions go to the whole room ten times a second
 *   (`st`), the standings with every change (`race`).
 * - **Nordic** (courses.js NORDIC, nordic.js): a sprint spends the legs, which are counted here from the sprint each move
 *   says; nobody is kept going faster than gravity, a push and a sprint their legs had allow (paceBound), so a move
 *   that is gets put back. A biathlon's shots (`shot`) are judged here from the aim and the page's clock on the mat,
 *   checked against the server's; every miss, and every shot not taken, is RANGE.missMs on the time.
 * - **The ski jump** (courses.js JUMPS, jump.js): everyone goes in turn from one gate (`gapMs` apart, each on their
 *   own clock). The flight is read from the moves (in the air, in the V, the telemark, down): the distance is the
 *   page's own if it lies between the last move in the air and the first on the snow, the style is judged here.
 * - **Ice ovals** (courses.js RINKS, skate.js): speed skating and short track: laps of a flat oval, everyone at once.
 *   The laps are the metres each racer's moves cover on the ice of the track (lapStep: a cut across the middle counts
 *   for nothing); nobody is kept going faster than a stride and a sprint their legs had allow (skateBound).
 * - Snow cross (motor.js): snowmobiles and snow bikes on a fenced track, laps counted as on an ice oval. NPCs ride the
 *   main world's own machine physics here; a person is never faster than the engine makes them (motorBound), nor
 *   over the fences.
 * - **Curling** (courses.js CURLS, curling.js): two sides of four, as in the real game, computer players in every place
 *   left (the start's odd places are one side, its even ones the other), sixteen stones in turn; the thrower says only
 *   where the broom is, the weight and the turn (`throw`), and whether to sweep (`sweep`): every stone is played here
 *   (gameStep), so there is nothing a page can make up. The end counts the real way, for the whole side (endOf).
 * - **Sliding** (courses.js SLIDES, sled.js): a bobsled, a skeleton and a luge on ice tracks, one sled at a time from
 *   one block (`gapMs` apart, each on their own clock). The checks are a race's: on the track, no faster than a sled
 *   goes, and no time under the track's floor.
 * - **NPC racers** are skied here at 30 Hz with the same physics on the same snow (ride.js on the course's ground).
 * - **What it's raced for**: bragging rights, Send Power, or practice $SEND or ETH, the host's pick (stakes.mjs, as in every
 *   game): everyone locks in before Ready counts, and the best time of those who did takes it.
 * - **The board**: each Send ID's best time on each course (skiing_runs; PRIVACY.md). Guests' runs aren't kept.
 */
import { KEEP, createShelf, fillIn, hashToken as hash, newToken, plain, shiftTimes } from "./keep.mjs";
import { HttpError, LIMIT, MIN, fail, ipTag, noteRefusal, sendJson } from "../sendrh/util.mjs";
import { COURSES, COURSE_IDS, COURSES_VERSION, GROUPS, RULES, countTurn, courseCard, courseOf, featureAt, finishAt, judgeGates, onCourse, parkScore } from "../public/js/skiing/courses.js";
import { SKIER_LEVEL_IDS, createSkier, flank, jumpInput, makeRoom, nordicInput, parkInput, shoulders, skateInput, skierInput, sledInput } from "../public/js/skiing/npc.js";
import { createSled, sledFlags } from "../public/js/skiing/sled.js";
import { isDownhill } from "../public/js/skiing/downhill.js";
import { createLaps, createSkate, lapOf, lapStep, skateBound } from "../public/js/skiing/skate.js";
import { createMotor, motorBound, motorInput } from "../public/js/skiing/motor.js";
import { CURL_LEVELS, SHEET, TEE_WEIGHT, bestThrow, createGame, createStand, endOf, gameStep, gameSweep, gameThrow, handThrow, scoreOf, stoneRows, throwerOf, wouldSweep } from "../public/js/skiing/curling.js";
import { createFlight, createJump, flightJudge, flightMove, judgeSeed, jumpFlags, jumpPoints, jumpStep, styleOf } from "../public/js/skiing/jump.js";
import { PACE, RANGE, createShooting, hitsOf, legsKept, nordicStep, paceBound, penaltyOf, rangeStep, seedOf, shoot } from "../public/js/skiing/nordic.js";
import { SKI, createRide } from "../public/js/meta/ski/ride.js";
import { TRICK, cleanGear, trickScore } from "../public/js/meta/ski/resort.js";
import { DRAFT } from "./cast.mjs";
import { CUPGAME, CUP_OFF, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { normCode } from "./sports.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode } from "../public/js/partycode.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";

export const SKIING_SCHEMA = `
-- Send Skiing: one row per run a Send ID finished in a party's race (ms: with its missed gates' penalties; raw: the
-- clock alone; the course and its version; skis or a board)
CREATE TABLE IF NOT EXISTS skiing_runs (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, course TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL, ms INTEGER NOT NULL, raw INTEGER NOT NULL, missed INTEGER NOT NULL, top REAL NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS skiing_runs_course ON skiing_runs(course, version, ms);
-- a park event's run (courses.js PARK_EVENTS): its score (the tricks that counted), its clock, its best trick's name
CREATE TABLE IF NOT EXISTS skiing_scores (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, course TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL, score INTEGER NOT NULL, ms INTEGER NOT NULL, best TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS skiing_scores_course ON skiing_scores(course, version, score);
`;
export const SKIING = {
  max: RULES.slots, // racers at a start
  npcMax: RULES.slots - 1,
  watchers: 40,
  rooms: 300,
  // of those, at most this many for parties with no Send ID in them: the rest are always a Send ID's to take. When the
  // guests' share is full, a new guest party takes the place of the guest party that has gone longest with no word from
  // a page (a minute at least); when every room is taken, a Send ID's new party takes the quietest guest party's
  guestRooms: 90,
  guestQuietMs: 60_000,
  opsPerSec: 30, // (moves ~10 a second, and the rest)
  pingMs: 25_000,
  tickMs: 100, // the standings and the live positions: 10 a second
  driveHz: 30, // the NPCs' step
  countMs: 3_000,
  introMs: RULES.introMs, // before it: the helicopter's drop, the same moment on every page (public/js/skiing/heli.js)
  placeMs: 1_200, // from the start to the count (the pages put their skiers in the start)
  anywayMs: 45_000,
  awayMs: 60_000, // a dropped page's seat is kept this long
  afterWinMs: 40_000,
  maxMs: 6 * MIN,
  overMs: 14_000, // the results, then the room again
  // a park event: the kept moves a trick is checked against (16 s of them), the least time between two tricks, the most
  // tricks in a run, and the points from which the party hears of one
  vmaxPipe: 48, // m/s across the snow in the superpipe (dropping back in off a big air is faster than skis go on a piste)
  trail: 160,
  trickMs: 350,
  tricks: 60,
  cheerPts: 400,
  roomIdleMs: 20 * MIN,
  emptyMs: 90_000, // nobody's page in it: closed
  vmax: 40, // m/s a kept move may go (ride.js SKI.maxSpeed is 33 on the snow, a little more in the air)
  bankS: 1.2, // s of unused move time carried: a stalled server (or network) hands a page's moves over in a bunch
  backMore: 2, // m over RULES.back a move may be back up the hill before it's put back (the page holds you at RULES.back)
  below: 3, // m under the snow a move may be
  above: 45, // m over it (a jump's flight down a steep face)
  creep: 4, // m from its place in the count: put back
  resetMs: 1_500, // "back on the course", at most this often
  strikes: 40, // moves put back before it's logged again
  gearMax: 1200, // bytes of a racer's ski gear (ski.mjs GEAR_MAX)
};
const r2 = (v) => Math.round(v * 100) / 100;
const clampN = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const num = (v) => typeof v === "number" && Number.isFinite(v);
const wrapPi = (r) => Math.atan2(Math.sin(r), Math.cos(r));
/** A racer's ski gear as its page sent it (resort.js cleanGear's shape), or null: the page draws the plain set. */
function gearOf(g) {
  if (!g || typeof g !== "object") return null;
  try {
    if (JSON.stringify(g).length > SKIING.gearMax) return null;
    return cleanGear(g) ?? null;
  } catch {
    return null;
  }
}

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [
  {
    id: "course", name: "Event",
    tabs: GROUPS.map((g) => ({ name: g.tab, icon: g.emoji, of: g.list.map((c) => c.id) })),
    options: COURSES.map((c) => ({ id: c.id, name: c.name.replace(/^Send /, ""), say: c.name, icon: c.emoji, about: c.blurb })),
  },
];

/**
 * @param o.db        the net's meta store (store.mjs) for the board, or null
 * @param o.codeTaken (code) → the page of another kind of party holding that code ("golf", "colosseum", "racing", a sport's id), else false
 */
export function createSkiing({ db = null, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, draft = DRAFT, score = () => 0, stakes = null, looksOf = null, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(SKIING_SCHEMA);
  const q = db
    ? {
        run: db.prepare("INSERT INTO skiing_runs (account, course, version, kind, ms, raw, missed, top, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"),
        // each Send ID's best time on a course since a span's start (a tie: the one set first)
        board: db.prepare("SELECT account, kind, MIN(ms) AS ms, missed, at FROM skiing_runs WHERE course = ? AND version = ? AND at >= ? GROUP BY account ORDER BY ms, at LIMIT 10"),
        mine: db.prepare("SELECT course, MIN(ms) AS ms FROM skiing_runs WHERE account = ? AND version = ? GROUP BY course"),
        // a park event's: each Send ID's best score (a tie: the one set first)
        score: db.prepare("INSERT INTO skiing_scores (account, course, version, kind, score, ms, best, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
        scoreBoard: db.prepare("SELECT account, kind, MAX(score) AS score, best, at FROM skiing_scores WHERE course = ? AND version = ? AND at >= ? GROUP BY account ORDER BY score DESC, at LIMIT 10"),
        scoreMine: db.prepare("SELECT course, MAX(score) AS score FROM skiing_scores WHERE account = ? AND version = ? GROUP BY course"),
      }
    : null;
  const desk = stakes ?? createStakes({ db, clock, log }); // what a party plays for (stakes.mjs)
  const rooms = new Map(); // code → room
  const players = new Set();
  let seq = 0, raceN = 0, timers = [], savedAt = 0, saveDue = false;
  const shelf = createShelf({ db, game: "skiing", clock, log });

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
  const toRoom = (R, obj, except = null) => {
    const msg = JSON.stringify(obj);
    for (const p of everyone(R)) if (p !== except) send(p, msg);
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
    return Math.max(0, SKIING.anywayMs - (clock() - Math.max(s.ready, ...seatsOf(R).map((x) => x.joined))));
  }
  function view(R) {
    return {
      code: R.code, host: R.host, course: R.course, npcs: R.npcs, level: R.level, phase: R.phase, max: SKIING.max, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}),
      // (each one's chosen Sendling, its look, and the ski gear it races in)
      members: seatsOf(R).map((s) => ({ id: s.id, name: s.name, guest: !s.account, sendId: s.account || null, locked: R.table.isIn(s.account), ready: Boolean(s.ready), away: !s.pl, gear: s.gear, racing: Boolean(R.race?.racers.has(s.id)), ...(s.look ? { sendling: s.look } : {}) })),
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
    const s = { id: ++seq, token: kept, name: pl.name, account: pl.account, gear: pl.gear ?? null, ready: 0, joined: t, pl, awayAt: 0 };
    R.seats.set(s.id, s);
    Object.assign(pl, { room: R, seat: s, watching: false });
    lookFor(s, R);
    return { s, token };
  }
  // --- whose rooms (SKIING.guestRooms) ----------------------------------------------------------------------------------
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
      if (n >= SKIING.guestRooms) {
        const out = quietestGuestRoom(t, SKIING.guestQuietMs, mine);
        if (!out) return noteRefusal(LIMIT.skiingGuests), say(pl, "Send Skiing is full for guests just now: sign up (free) and a party is always yours, or try again in a minute."), false;
        closeRoom(out, "This party sat quiet while Send Skiing was full, so it made room: start another any time.");
      }
    }
    if (rooms.size - (mine ? 1 : 0) >= SKIING.rooms) {
      const out = pl.account ? quietestGuestRoom(t, 0, mine) : null;
      if (!out) return say(pl, "Send Skiing is full just now: try again in a minute."), false;
      closeRoom(out, "Send Skiing is full, so this party made room for a signed-in player: sign up (free) to keep yours.");
    }
    return true;
  }
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: "skiing", seats: () => SKIING.max, push: () => rooms.get(R.code) === R && push(R), reset: () => seatsOf(R).forEach((x) => (x.ready = 0)), live: () => rooms.get(R.code) === R, kept });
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
    if (m.gear !== undefined) pl.gear = gearOf(m.gear);
    const R = { code: newCode(), host: null, course: COURSE_IDS.includes(m.course) ? m.course : COURSE_IDS[0], npcs: clampN(m.npcs, 0, SKIING.npcMax, 0) | 0, level: SKIER_LEVEL_IDS.includes(m.level) ? m.level : "normal", seats: new Map(), watchers: new Set(), phase: "room", race: null, last: null, touched: clock(), emptyAt: 0, locked: false };
    R.table = tableFor(R);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    rooms.set(R.code, R);
    const { s, token } = seatFor(pl, R);
    R.host = s.id;
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    log(`skiing: party ${R.code}: ${R.course}`);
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
    if (m.gear !== undefined) pl.gear = gearOf(m.gear);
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
    if (R.seats.size >= SKIING.max) {
      if (R.watchers.size >= SKIING.watchers) return say(pl, `Party ${code} is full.`);
      R.watchers.add(pl);
      Object.assign(pl, { room: R, seat: null, watching: true });
      say(pl, `Party ${code} has ${SKIING.max} racers already: you're watching.`);
      push(R);
      if (R.race) send(pl, { op: "race", race: raceView(R) });
      return;
    }
    const { s, token } = seatFor(pl, R);
    cupIn(R, s.id, pl);
    R.emptyAt = 0;
    if (R.cup && racing(R)) addRacer(R, s, true); // (a tournament's racer, late: straight to the start)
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
    if (R.race) send(pl, { op: "race", race: raceView(R), ...(x && !x.result ? { resume: { p: [x.pos.x, x.pos.y, x.pos.z], ry: x.pos.ry, ...(x.low != null ? { low: x.low } : {}) } } : {}) });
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
      if (x && !x.result) {
        (x.result = { dnf: "left" }), (R.race.dirty = true);
        if (R.race.K?.curl && R.race.game) curlerFor(R, x.slot);
      }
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
    draft.release(R);
    R.table.drop("the party emptied");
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
  const blank = () => ({ n: 0, course: null, K: null, at: 0, goAt: 0, racers: new Map(), npcs: [], winner: null, winAt: 0, dirty: true, slots: new Set() });
  const racer0 = (K) => ({ seat: null, slot: null, late: false, goAt: 0, next: 0, passed: 0, missed: 0, top: 0, result: null, strikes: 0, bank: SKIING.bankS, resetAt: 0, tricks: [], score: 0, trail: [], trickAt: 0, turns: 0, tc: { side: 0, n: 0 }, legs: { e: 1, blown: false }, pace: SKI.pushMax + PACE.room, lead: 0, shoot: createShooting(K), shotAt: 0, fly: createFlight(), pos: null, low: null });
  const npc0 = (level) => ({ id: 0, name: "", cast: null, colors: null, slot: null, ride: null, d: createSkier(level, random), inp: {}, next: 0, passed: 0, missed: 0, top: 0, started: false, result: null, tricks: [], score: 0, fz: 0, was: true, turns: 0, tc: { side: 0, n: 0 }, goAt: 0, J: createJump(), jump: null });
  function start(R, seats) {
    const K = courseOf(R.course), t = clock();
    const race = { ...blank(), n: ++raceN, course: R.course, K, at: t, goAt: t + SKIING.placeMs + SKIING.introMs + SKIING.countMs };
    R.race = race;
    R.phase = "count";
    R.last = null;
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    seats.forEach((s) => addRacer(R, s, false));
    // NPCs in the places left (never more than the host asked for): Sendy Universe NPCs from the server's draft (none
    // racing or playing anywhere else), each on the same skis and the same snow
    // (curling: both sides are always four, so every place left)
    const free = K.slots.filter((g) => !race.slots.has(g.n)).slice(0, K.curl ? K.slots.length : R.npcs);
    if (free.length) {
      draft.release(R);
      const cast = R.cup ? cupNpcs(R).map((s) => ({ id: s.npc, name: s.name, colors: s.colors })) : [];
      if (cast.length < free.length) cast.push(...draft.take(R, free.length - cast.length));
      free.forEach((g, k) => {
        const c = cast[k] ?? null, ride = rideOf(K);
        ride.place(g.x, g.y, g.z, g.heading, 0);
        race.npcs.push({ ...npc0(R.level), id: -(k + 1), name: c?.name ?? `Racer ${k + 1}`, cast: c?.id ?? null, colors: c?.colors ?? null, slot: g, ride, goAt: race.goAt + g.n * K.gapMs });
        if (K.rink) race.npcs.at(-1).laps = createLaps(K.rink, g.x, g.z);
        race.slots.add(g.n);
      });
    }
    cupOn(R, race.K.maxMs || SKIING.maxMs, cups, race.goAt);
    log(`skiing: party ${R.code}: race ${race.n} on ${R.course}, ${race.racers.size} racing, ${race.npcs.length} NPCs`);
    push(R);
    toRoom(R, { op: "race", race: raceView(R) });
  }
  /** Curling: a computer player in the place of somebody who left, so their side is still four. */
  function curlerFor(R, slot) {
    const race = R.race, [c] = draft.take(R, 1), ride = rideOf(race.K);
    ride.place(slot.x, slot.y, slot.z, slot.heading, 0);
    race.npcs.push({ ...npc0(R.level), id: Math.min(0, ...race.npcs.map((x) => x.id)) - 1, name: c?.name ?? "Curler", cast: c?.id ?? null, colors: c?.colors ?? null, slot, ride, goAt: race.goAt });
  }
  /** An NPC's ride down (or round) course K: its own sport's physics. */
  const rideOf = (K) => K.motor ? createMotor({ K }) : K.curl ? createStand() : K.rink ? createSkate({ K }) : K.chute ? createSled({ K, kind: K.sled }) : createRide({ heightAt: K.heightAt, normalAt: K.normalAt, treeAt: K.treeAt, railAt: K.railAt, pipeAt: K.pipeAt });
  /** Seat s into the race's start (late: it's on already, so their own count starts now). */
  function addRacer(R, s, late) {
    const race = R.race, K = race.K, t = clock();
    // a free place; else an NPC's that hasn't left it (that NPC drops out); a late starter stands where one stood (the
    // start is empty by then)
    const g = K.slots.find((b) => !race.slots.has(b.n)) ?? freeNpcSlot(R) ?? (late ? K.slots[race.racers.size % K.slots.length] : null);
    if (!g) return false;
    race.slots.add(g.n);
    // (a jump hill, an ice track: one at a time, in the order of the start)
    const goAt = late ? t + SKIING.placeMs + SKIING.countMs : race.goAt + g.n * K.gapMs;
    race.racers.set(s.id, { ...racer0(K), seat: s, slot: g, late, goAt, pos: { x: g.x, y: g.y, z: g.z, ry: g.heading, vx: 0, vz: 0, f: 0, t } });
    if (K.rink) race.racers.get(s.id).laps = createLaps(K.rink, g.x, g.z);
    race.dirty = true;
    return true;
  }
  function freeNpcSlot(R, race = R.race) {
    const k = race.npcs.findIndex((x) => !x.started);
    if (k < 0) return null;
    const [x] = race.npcs.splice(k, 1);
    draft.release(R, [x.cast]);
    race.slots.delete(x.slot.n);
    return x.slot;
  }

  // --- the race ---------------------------------------------------------------------------------------------------------
  /** The standings: the ones home by their time (penalties in), then the rest by how far down they are; out last. */
  function standings(race) {
    const zOf = (x) => (x.laps ? x.laps.run : x.ride ? x.ride.s.z : x.pos.z); // (an ice oval: the metres skated)
    const rows = [...[...race.racers.values()].map((x) => ({ id: x.seat.id, name: x.seat.name, x })), ...race.npcs.map((x) => ({ id: x.id, name: x.name, npc: true, x }))];
    const rank = (r) => (r.x.result?.dnf ? 2 : r.x.result ? 0 : 1);
    // (curling: the side that's ahead, each in the order they stand; a park event: by the score, the ones still riding in
    // with theirs so far; out last)
    if (race.K.curl) rows.sort((a, b) => (a.x.result?.dnf ? 1 : 0) - (b.x.result?.dnf ? 1 : 0) || b.x.score - a.x.score || a.x.slot.n - b.x.slot.n);
    else if (race.K.event === "park") rows.sort((a, b) => (a.x.result?.dnf ? 1 : 0) - (b.x.result?.dnf ? 1 : 0) || (b.x.result?.score ?? b.x.score) - (a.x.result?.score ?? a.x.score) || rank(a) - rank(b) || (a.x.result?.ms ?? 0) - (b.x.result?.ms ?? 0) || zOf(b.x) - zOf(a.x));
    else rows.sort((a, b) => rank(a) - rank(b) || (a.x.result?.ms ?? 0) - (b.x.result?.ms ?? 0) || zOf(b.x) - zOf(a.x));
    return rows;
  }
  /** Each one's place in those standings: one after the other, but a curling side shares its own. */
  const placeIn = (race, rows, k) => (race.K.curl && !rows[k].x.result?.dnf ? (rows[k].x.score === rows[0].x.score ? 1 : 2) : k + 1);
  function raceView(R) {
    const race = R.race;
    if (!race) return null;
    const t = R.heldAt ?? clock(); // (a race that waits: its clock stands still with it)
    return {
      n: race.n, course: race.course, phase: R.phase, now: t, goAt: race.goAt, winner: race.winner, winAt: race.winAt || 0, afterWinMs: SKIING.afterWinMs, gates: race.K.gates.length, intro: SKIING.introMs, count: SKIING.countMs, event: race.K.event, ...(race.K.rink ? { laps: race.K.rink.laps } : {}), ...(race.K.curl ? { curl: curlView(race) } : {}),
      racers: standings(race).map((r, k, all) => ({ id: r.id, name: r.name, place: placeIn(race, all, k), slot: r.x.slot.n, gate: r.x.next, missed: r.x.missed, ...(r.x.laps ? { lap: lapOf(r.x.laps, race.K.rink) } : {}), ...(race.K.event === "park" ? { score: r.x.score } : {}), ...(race.K.ranges.length ? shotsOf(r) : {}), ...(r.npc ? { npc: true, ...(r.x.colors ? { colors: r.x.colors } : {}) } : {}), ...(r.x.late ? { late: true, goAt: r.x.goAt } : race.K.gapMs ? { goAt: r.x.goAt } : {}), ...(r.x.result ? { result: r.x.result } : {}), ...(!r.npc && !r.x.seat.pl ? { away: true } : {}) })),
    };
  }
  /** A move from seat s's page: kept (and judged) or put back. */
  function moved(R, s, m) {
    if (R.heldAt != null) return; // (it waits: nobody moves)
    const race = R.race, x = race?.racers.get(s.id), t = clock();
    if (!x || race.K.curl) return; // (curling: everyone stands where the server has them)
    const p = m.p;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(num) || !num(m.ry)) return;
    const K = race.K, last = x.pos;
    // in the count: anywhere but its place is put back
    if (t < x.goAt) {
      if (Math.hypot(p[0] - x.slot.x, p[2] - x.slot.z) > SKIING.creep) return snap(s, x, { x: x.slot.x, y: x.slot.y, z: x.slot.z, ry: x.slot.heading });
      x.pos = { ...last, t };
      return;
    }
    // (the time since the last kept move, and what's banked from before it: a move put back banks nothing)
    const bank = Math.min(SKIING.bankS, x.bank + (t - last.t) / 1000);
    const d = Math.hypot(p[0] - last.x, p[2] - last.z), vmax = K.pipe ? SKIING.vmaxPipe : SKIING.vmax;
    if (d > vmax * bank + 1.5) return strike(s, x, `too fast: ${d.toFixed(1)} m on ${bank.toFixed(2)} s`);
    if (!onCourse(K, p[0], p[2])) return strike(s, x, "off the mountain");
    // down the hill: only a little way back up from the furthest down they've been (downhill.js), so no jump, wall or
    // bump is skied twice (a race from before this rule was kept: from where they are)
    const low = Math.max(x.low ?? last.z, last.z);
    if (!x.result && isDownhill(K) && p[2] < low - RULES.back - SKIING.backMore) return strike(s, x, "back up the hill");
    const g = K.heightAt(p[0], p[2]);
    if (p[1] < g - SKIING.below || p[1] > g + SKIING.above) return strike(s, x, "off the snow");
    // (an ice track: a sled is in it, or it's a crash the page shows where it fell)
    if (K.chute && !x.result && Math.abs(p[0] - K.cx(p[2])) > K.chute.w + 1.2) return strike(s, x, "out of the track");
    if (K.motor && !x.result) {
      // snow cross (motor.js): nobody is faster than the engine makes them, and nobody is over the fences
      if (Math.abs(K.rink.locate(p[0], p[2]).off) > K.rink.w + 1.6) return strike(s, x, "over the fence");
      const dt = Math.max(0.02, (t - last.t) / 1000), pace = motorBound(x.pace, dt, K.motor), lead = Math.max(-PACE.lead, x.lead + d - (pace + PACE.tol) * dt);
      if (lead > PACE.lead) return strike(s, x, `faster than its engine: ${(d / dt).toFixed(1)} m/s, ${pace.toFixed(1)} at most`);
      (x.pace = pace), (x.lead = lead);
    } else if (K.rink && !x.result) {
      // an ice oval (skate.js): nobody is faster than their strides make them (a sprint's, if their legs had it)
      const dt = Math.max(0.02, (t - last.t) / 1000), legs = { ...x.legs };
      const pace = skateBound(x.pace, dt, legsKept(legs, dt, (m.f | 0) & 64)), lead = Math.max(-PACE.lead, x.lead + d - (pace + PACE.tol) * dt);
      if (lead > PACE.lead) return strike(s, x, `faster than a skater: ${(d / dt).toFixed(1)} m/s, ${pace.toFixed(1)} at most`);
      (x.legs = legs), (x.pace = pace), (x.lead = lead);
    }
    if (K.nordic && !x.result) {
      // a Nordic course (nordic.js): the legs are counted here too, from the sprint the move says, and nobody is faster
      // than gravity, a push and a sprint their legs had make them
      // (a move put back counts for nothing: the next is judged from the last one kept, so being put back wins no ground)
      const dt = Math.max(0.02, (t - last.t) / 1000), legs = { ...x.legs };
      const pace = paceBound(x.pace, dt, K.heightAt(last.x, last.z) - g, legsKept(legs, dt, (m.f | 0) & 64)), lead = Math.max(-PACE.lead, x.lead + d - (pace + PACE.tol) * dt);
      if (lead > PACE.lead) return strike(s, x, `faster than its legs: ${(d / dt).toFixed(1)} m/s, ${pace.toFixed(1)} at most`);
      (x.legs = legs), (x.pace = pace), (x.lead = lead);
      // a biathlon: stopped on a range's mat, its clock starts; a range left behind is done with
      if (K.ranges.length) {
        const was = penaltyOf(x.shoot);
        rangeStep(K, x.shoot, p[2], d / dt, t / 1000);
        if (penaltyOf(x.shoot) !== was) race.dirty = true;
      }
    }
    const v = Array.isArray(m.v) && m.v.length === 2 && m.v.every(num) ? m.v : [0, 0];
    const now = { x: p[0], y: p[1], z: p[2], ry: m.ry, vx: Math.max(-vmax, Math.min(vmax, v[0])), vz: Math.max(-vmax, Math.min(vmax, v[1])), f: (m.f | 0) & 127, fl: num(m.fl) ? Math.max(-40, Math.min(40, m.fl)) : 0, t };
    x.bank = Math.max(0, bank - d / vmax);
    x.low = Math.max(low, Math.min(now.z, K.L));
    // (home already: the others still see where they ski to a stop in the corral, but nothing more is judged)
    if (x.result) return void (x.pos = now);
    x.top = Math.max(x.top, Math.min(vmax, Math.hypot(now.vx, now.vz), d / Math.max(0.05, (t - last.t) / 1000) + 2)); // (the speed it says, never more than the moves show)
    if (K.hill) {
      // a jump (jump.js): the flight, where it came down and how, from the moves; the points once it has landed
      const had = x.fly.land;
      flightMove(x.fly, K.hill, now);
      if (x.fly.land && !had) (x.score = jumpOf(race, x, s.id).score), (race.dirty = true);
    } else if (K.event === "park") {
      x.trail.push(now);
      if (x.trail.length > SKIING.trail) x.trail.splice(0, x.trail.length - SKIING.trail);
      // moguls: a turn is the skis swung across the fall line, on the snow, in a bump field (courses.js countTurn)
      if (K.bumps && !(now.f & 3) && K.bumpAt(now.z) && countTurn(x.tc, now.ry - Math.atan2(K.cx(now.z + 1) - K.cx(now.z), 1), now.z) !== x.turns) {
        x.turns = x.tc.n;
        x.score = parkScore(K, x.tricks, x).score;
        race.dirty = true;
      }
    }
    if (K.rink) {
      // the laps: the metres skated on the ice of the track, move to move (a cut across the middle counts for nothing)
      const lap = lapOf(x.laps, K.rink), f = lapStep(x.laps, K.rink, now.x, now.z, vmax * SKIING.bankS + 1.5);
      if (lapOf(x.laps, K.rink) !== lap) race.dirty = true;
      if (f >= 0) finish(R, x, last.t + (t - last.t) * f);
    } else crossed(R, x, last, now);
    x.pos = now;
  }
  // --- a ski jump (jump.js): judged here from the moves; the page's own distance counts if the moves bear it out ---------
  /** Seat s's page says how far it jumped: kept for the judge (flightJudge), who holds it between the moves either side of the landing. */
  function jumped(R, s, m) {
    const race = R.race, x = race?.racers.get(s.id);
    if (!x || x.result || !race.K.hill || !num(m.d) || x.fly.claim != null) return;
    x.fly.claim = Math.max(0, Math.min(400, m.d));
    if (x.fly.land) (x.score = jumpOf(race, x, s.id).score), (race.dirty = true);
  }
  /** A person's jump as the judge has it: { d, style, tele, score }. */
  function jumpOf(race, x, id) {
    const j = flightJudge(x.fly, race.K.hill);
    if (j.d == null) return { d: 0, style: 0, tele: false, score: 0 };
    const style = styleOf({ tele: j.tele, lean: j.lean ? 1 : 0, crash: j.crash }, judgeSeed(race.n, id));
    return { d: j.d, style, tele: j.tele, score: jumpPoints(race.K.hill, j.d, style) };
  }
  // --- a biathlon's shots (nordic.js): judged here from where the page aimed and when ---------------------------------
  /**
   * A shot from seat s's page: `r` the range, `t` its own clock on the mat (s since it stopped: within RANGE.clockS of
   * the server's, which saw it stop from its moves), `ax`, `ay` the aim. The sway is the server's own sum.
   */
  function shot(R, s, m) {
    const race = R.race, x = race?.racers.get(s.id), t = clock();
    if (!x || x.result || R.phase !== "race" || !Number.isInteger(m.r) || !num(m.t) || !num(m.ax) || !num(m.ay) || t - x.shotAt < RANGE.gapS * 1000 - 150) return;
    const b = x.shoot[m.r];
    if (!b || b.at == null || b.done) return;
    const no = () => send(s.pl, { op: "shot", r: b.i, no: true, shots: b.shots, down: b.down, pen: penaltyOf(x.shoot) });
    if (Math.abs(m.t - (t / 1000 - b.at)) > RANGE.clockS) return no();
    const hit = shoot(b, seedOf(race.n, s.id, b.i), m.t, m.ax, m.ay);
    if (hit === null) return no();
    x.shotAt = t;
    race.dirty = true;
    send(s.pl, { op: "shot", r: b.i, hit, shots: b.shots, down: b.down, pen: penaltyOf(x.shoot) });
  }
  // --- a park event's tricks: only what the kept moves bear out (as the ski mountains' own are: meta/ski.mjs) -----------
  /** A trick seat s's page says it landed: re-scored from its kept moves (the air, the height, the turning, the rail), and counted. */
  function trick(R, s, m) {
    const race = R.race, x = race?.racers.get(s.id), t = clock();
    if (!x || x.result || R.phase !== "race" || race.K.event !== "park" || race.K.hill || t < x.goAt || t - x.trickAt < SKIING.trickMs || x.tricks.length >= SKIING.tricks) return;
    const K = race.K, n = (v, hi) => (num(v) ? Math.max(0, Math.min(hi, v)) : 0);
    const claim = { air: n(m.air, 12), spin: n(m.spin, 2160), flip: n(m.flip, 1440), flipDir: m.flipDir === -1 ? -1 : 1, grab: n(m.grab, 12), grabKind: Number.isInteger(m.grabKind) ? Math.max(0, Math.min(4, m.grabKind)) : 0, rail: n(m.rail, 12), height: n(m.height, 60), clean: m.clean !== false, sw: Boolean(m.sw), slide: ["5050", "board", "lip"].includes(m.slide) ? m.slide : "", slideSw: Boolean(m.slideSw), press: n(m.press, 12), pressKind: m.pressKind ? 1 : 0, spinOn: n(m.spinOn, 1080), spinDir: m.spinDir === -1 ? -1 : 1 };
    if (claim.air < TRICK.minAir && claim.rail < 0.3) return;
    // this trick's moves: from just before it left the snow to now
    const from = Math.max(x.trickAt, t - (claim.air + claim.rail + 1.5) * 1000), win = x.trail.filter((e) => e.t >= from);
    const air = win.filter((e) => e.f & 1), span = air.length >= 2 ? (air.at(-1).t - air[0].t) / 1000 : 0;
    const okAir = air.length >= (claim.air >= 0.6 ? 2 : 1) ? Math.min(claim.air, span + 0.35) : 0;
    let height = 0, turned = 0;
    for (const e of air) height = Math.max(height, e.y - K.heightAt(e.x, e.z));
    for (let i = 1; i < win.length; i++) if (win[i].f & 1 || win[i - 1].f & 1) turned += Math.abs(wrapPi(win[i].ry - win[i - 1].ry));
    const spin = Math.min(claim.spin, (turned * 180) / Math.PI + 100, okAir * TRICK.maxSpinRate);
    // (a flip and a grab are in the moves too: the flip so far with each one in the air, and a flag while a hand is on the skis)
    const flipSeen = (air.reduce((n, e) => Math.max(n, Math.abs(e.fl ?? 0)), 0) * 180) / Math.PI;
    const flip = okAir >= TRICK.flipAir ? Math.min(claim.flip, flipSeen + 70, (okAir - 0.25) * TRICK.maxFlipRate) : 0;
    const held = air.filter((e) => e.f & 16), grab = held.length ? Math.min(claim.grab, okAir, (held.at(-1).t - held[0].t) / 1000 + 0.25) : 0;
    // a rail: the time its moves were along the rail's line at its height; its kind and shape the rail's own; a slide across
    // it only if the moves on it faced across it
    let rail = 0, slide = "", railKind = "rail", prof = "down";
    const on = claim.rail >= 0.3 ? win.map((e) => ({ e, rl: K.railAt(e.x, e.z, e.y, 1, 1) })).filter((o) => o.rl) : [];
    if (on.length) {
      rail = on.length >= 2 ? Math.min(claim.rail, (on.at(-1).e.t - on[0].e.t) / 1000 + 0.3) : 0;
      railKind = on[0].rl.rail.kind;
      prof = on[0].rl.rail.prof;
      const across = on.reduce((a, { e, rl }) => a + Math.abs(Math.sin(e.ry - Math.atan2(rl.dx, rl.dz))), 0) / on.length > 0.6;
      slide = !claim.slide ? "" : across ? (claim.slide === "lip" ? "lip" : "board") : "5050";
    }
    const spinOn = Math.min(claim.spinOn, Math.max(0, (turned * 180) / Math.PI + 100 - spin));
    const sc = trickScore({ ...claim, air: okAir, height: Math.min(claim.height, height + 0.5), spin, flip, grab, rail, railKind, prof, slide, slideSw: slide === "5050" && claim.slideSw, press: Math.min(claim.press, rail), spinOn, board: s.gear?.ride === "board", stance: s.gear?.stance === -1 ? -1 : 1 });
    x.trickAt = t;
    const first = on[0]?.e ?? air[0] ?? x.pos, tk = { f: featureAt(K, first.z), z: r2(first.z), pts: sc.pts, label: sc.label };
    if (sc.pts > 0) x.tricks.push(tk);
    const total = parkScore(K, x.tricks, x);
    x.score = total.score;
    race.dirty = true;
    send(s.pl, { op: "trick", ok: sc.pts > 0, pts: sc.pts, label: sc.label, f: tk.f, counts: total.counted.includes(tk), score: x.score });
    if (sc.pts >= SKIING.cheerPts) toRoom(R, { op: "did", id: s.id, name: s.name, pts: sc.pts, label: sc.label }, s.pl);
  }
  function strike(s, x, why) {
    x.strikes++;
    if (x.strikes === 1 || x.strikes % SKIING.strikes === 0) log(`skiing: seat ${s.id} (#${s.account}): ${x.strikes} move${x.strikes > 1 ? "s" : ""} put back (${why})`);
    snap(s, x, x.pos);
  }
  const snap = (s, x, p, extra = null) => send(s.pl, { op: "snap", p: [p.x, p.y, p.z], ry: p.ry ?? x.pos.ry, ...(x.low != null ? { low: x.low } : {}), ...extra });
  /** "Back on the course": the racer stood on the racing line where they are down the hill, stopped (the page asks: R). */
  function reset(R, s) {
    const race = R.race, x = race?.racers.get(s.id), t = clock();
    if (!x || x.result || R.phase !== "race" || race.K.curl || t < x.goAt || t - x.resetAt < SKIING.resetMs) return;
    const K = race.K, z = Math.max(RULES.slotZ, Math.min(K.L - 1, x.pos.z)), px = K.xLine(z);
    x.resetAt = t;
    // (an ice oval: the middle of the track where they are round it, facing the way it goes)
    const a = K.rink ? K.rink.at(K.rink.locate(x.pos.x, x.pos.z).d, 0) : null;
    x.pos = a ? { x: a.x, y: K.heightAt(a.x, a.z), z: a.z, ry: a.h, vx: 0, vz: 0, f: 0, t } : { x: px, y: K.heightAt(px, z), z, ry: 0, vx: 0, vz: 0, f: 0, t };
    x.bank = SKIING.bankS;
    snap(s, x, x.pos, { reset: true });
  }
  /** The gates and the finish crossed between two kept moves, in order down the hill. */
  function crossed(R, x, a, b) {
    const race = R.race, K = race.K, before = x.next;
    x.next = judgeGates(K, x.next, a.x, a.z, b.x, b.z, (g, ok) => {
      if (ok) x.passed++;
      else x.missed++;
      send(x.seat.pl, { op: "gate", i: g.i, ok, missed: x.missed });
    });
    if (x.next !== before) race.dirty = true;
    const f = finishAt(K, a.z, b.z);
    if (f >= 0) finish(R, x, a.t + (b.t - a.t) * f);
  }
  function finish(R, x, tc) {
    const race = R.race, K = race.K, s = x.seat, raw = Math.round(tc - x.goAt);
    race.dirty = true;
    if (raw < K.minMs) {
      log(`skiing: seat ${s.id} (#${s.account}): ${K.id} in ${raw} ms not counted (under ${K.minMs})`);
      return void (x.result = { dnf: "too quick to be true" });
    }
    if (K.hill) {
      // a jump: its points (distance and style), and the clock for nothing but a tie
      const j = jumpOf(race, x, s.id);
      x.result = { score: j.score, ms: raw, d: j.d, style: j.style, tele: j.tele, tricks: j.d ? 1 : 0, best: j.d ? `${j.d} m` : "", top: r2(x.top) };
      x.score = j.score;
      race.winAt ||= clock();
      if (s.account && q) {
        const before = q.scoreMine.all(s.account, COURSES_VERSION).find((r) => r.course === K.id)?.score ?? null;
        q.score.run(s.account, K.id, COURSES_VERSION, s.gear?.ride === "board" ? "board" : "ski", j.score, raw, x.result.best, clock());
        x.xp = score(s.account, "skiingRun") || 0;
        if (j.score > 0 && (before == null || j.score > before)) x.result.pb = true;
      }
      return void toRoom(R, { op: "home", id: s.id, name: s.name, ms: raw, missed: 0, score: j.score });
    }
    if (K.event === "park") {
      // a park run: its score (the tricks that counted), and the clock for a tie
      const total = parkScore(K, x.tricks, { turns: x.turns, ms: raw }), best = total.counted[0]?.label ?? "";
      x.result = { score: total.score, ms: raw, tricks: total.counted.length, best, top: r2(x.top), ...(K.bumps ? { turns: x.turns } : {}) };
      race.winAt ||= clock();
      if (s.account && q) {
        const before = q.scoreMine.all(s.account, COURSES_VERSION).find((r) => r.course === K.id)?.score ?? null;
        q.score.run(s.account, K.id, COURSES_VERSION, s.gear?.ride === "board" ? "board" : "ski", total.score, raw, best.slice(0, 120), clock());
        x.xp = score(s.account, "skiingRun") || 0;
        if (total.score > 0 && (before == null || total.score > before)) x.result.pb = true;
      }
      return void toRoom(R, { op: "home", id: s.id, name: s.name, ms: raw, missed: 0, score: total.score });
    }
    if (x.missed > K.gates.length / 2) return void (x.result = { dnf: `${x.missed} gates missed`, missed: x.missed });
    // (a biathlon: every miss, and every shot not taken, is on the time)
    const pen = K.ranges.length ? penaltyOf(x.shoot, true) : 0, ms = raw + x.missed * RULES.penaltyMs + pen;
    x.result = { ms, raw, missed: x.missed, top: r2(x.top), ...(K.ranges.length ? { hits: hitsOf(x.shoot), shots: K.ranges.length * RANGE.shots, pen } : {}) };
    race.winAt ||= clock(); // (the first person home with a time: the rest have afterWinMs)
    if (s.account && q) {
      const before = q.mine.all(s.account, COURSES_VERSION).find((r) => r.course === K.id)?.ms ?? null;
      q.run.run(s.account, K.id, COURSES_VERSION, s.gear?.ride === "board" ? "board" : "ski", ms, raw, x.missed, r2(x.top), clock());
      x.xp = score(s.account, "skiingRun") || 0; // (Universe XP: xp.mjs SCORE_XP)
      if (before == null || ms < before) x.result.pb = true;
    }
    toRoom(R, { op: "home", id: s.id, name: s.name, ms, missed: x.missed });
  }
  function endRace(R, why = "") {
    const race = R.race;
    for (const x of race.racers.values()) if (!x.result) x.result = { dnf: x.seat.pl ? "time" : "left" };
    for (const x of race.npcs) if (!x.result) x.result = { dnf: "time" };
    draft.release(R);
    const v = raceView(R);
    race.winner = v.racers[0]?.result?.ms != null && !(race.K.curl && !v.racers[0].result.score) ? v.racers[0].id : null; // (the best time, penalties in; a park's best score; curling: nobody, with no stone in the house)
    v.winner = race.winner;
    const xpOf = (id) => race.racers.get(id)?.xp ?? 0; // (the Universe XP the run gave: the results screen's)
    R.last = { n: race.n, course: race.course, event: race.K.event, winner: race.winner, gates: race.K.gates.length, ...(race.K.sled ? { sled: race.K.sled } : {}), ...(race.K.rink ? { rink: race.K.rink.laps } : {}), ...(race.K.motor ? { motor: race.K.motor } : {}), ...(race.K.curl ? { curl: { side: race.end?.side ?? null, n: race.end?.n ?? 0 } } : {}), rows: v.racers.map((r) => ({ id: r.id, name: r.name, place: r.place, result: r.result, npc: r.npc ?? false, late: r.late ?? false, xp: xpOf(r.id) })) };
    // what it was raced for: the best time of those who locked in, or in a park event their best score (nobody home with
    // one, or a dead heat: everyone's own back)
    const park = race.K.event === "park", mark = (x) => (park ? x.result.score : x.result.ms);
    const on = R.table.playing?.stakers.map((k) => k.account) ?? [], home = [...race.racers.values()].filter((x) => on.includes(x.seat.account) && mark(x) != null);
    const best = park ? Math.max(...home.map(mark)) : Math.min(...home.map(mark));
    const won = R.table.finish(home.filter((x) => mark(x) === best).map((x) => x.seat.account), (msg) => {
      if (R.last?.n === race.n) R.last.stakes = msg;
      toRoom(R, { op: "stakes", stakes: msg });
    });
    if (won) R.last.stakes = won;
    R.phase = "over";
    R.overAt = clock();
    saveDue = true; // (a race that's over is never taken up again)
    toRoom(R, { op: "race", race: { ...v, phase: "over" } });
    toRoom(R, { op: "over", last: R.last });
    cupOver(R, standings(race).map((r, k, all) => ({ ...(r.npc ? { npc: r.x.cast } : { id: r.id }), ...(r.x.result?.dnf === "left" ? { place: null } : race.K.curl ? { place: placeIn(race, all, k) } : {}) })), cups);
    log(`skiing: party ${R.code}: race ${race.n} over${why ? ` (${why})` : ""}`);
    push(R);
  }

  // --- curling: every stone is played here ------------------------------------------------------------------------------
  const curlers = (race) => [...[...race.racers.values()].map((x) => ({ id: x.seat.id, x })), ...race.npcs.map((x) => ({ id: x.id, x, npc: true }))].sort((a, b) => a.x.slot.n - b.x.slot.n);
  /** The two fours, by where they stand at the start (whoever left is out of theirs: a computer player has the place). */
  const sidesOf = (race) => curlers(race).reduce((two, r) => (r.x.result?.dnf || two[r.x.slot.n % 2].push({ id: r.id, npc: Boolean(r.npc) }), two), [[], []]);
  /** A curler who isn't there to throw: out of it, or their page is away. */
  const curlerGone = (race) => (id) => { const x = race.racers.get(id); return x ? Boolean(x.result) || !x.seat.pl : id > 0; };
  /** The game for a page: whose stone, who's next, which of how many, the phase and when it began, the stones as they lie and the count so far. */
  function curlView(race) {
    const G = race.game;
    if (!G) return null;
    const end = endOf(G.stones);
    return { by: G.by, next: G.n + 1 < G.of ? throwerOf(G, G.n + 1, curlerGone(race)).by : null, side: G.side, n: G.n, of: G.of, phase: G.phase, at: Math.round(G.at), aimMs: SHEET.aimMs, deliverMs: SHEET.deliverMs, stones: stoneRows(G), end: [end.side, end.n], ...(G.plan && G.phase !== "done" ? { broom: r2(G.plan.aim) } : {}), ...(G.thrown && G.phase === "deliver" ? { thrown: [r2(G.thrown.vx), r2(G.thrown.vz), G.thrown.turn] } : {}) };
  }
  function curlTick(R, t) {
    const race = R.race, K = race.K, all = curlers(race);
    // the game begins at GO, the side of the start's first place before the other
    if (!race.game?.sides) (race.game = createGame(sidesOf(race), race.goAt)), (race.dirty = true); // (or one from before the sides were four: played anew)
    const G = race.game;
    G.sides = sidesOf(race);
    if (G.phase === "slide" && !G.stones.includes(G.thrown)) G.thrown = G.stones.find((s) => s.k === G.thrown?.k) ?? G.stones.at(-1); // (taken up again after a restart: the stone that's sliding)
    // a computer player's stone: thought out as its turn comes, thrown a moment later, swept to where it was meant to lie
    if (G.phase === "aim" && G.auto) {
      if (!G.plan) (G.plan = bestThrow(G.stones, G.side, CURL_LEVELS[R.level] ?? CURL_LEVELS.normal, random)), (race.dirty = true);
      if (t - G.at >= SHEET.npcMs && gameThrow(G, G.by, G.plan, t)) race.dirty = true;
    }
    if (G.phase === "slide" && G.plan && G.thrown) G.sweep = wouldSweep(G.thrown, G.plan);
    // (a player who has gone, or whose page is away: the stone's the next one's on their side; a clock run out throws a plain one down the middle)
    const evs = gameStep(G, t, { skip: curlerGone(race) });
    const count = () => {
      const end = endOf(G.stones);
      for (const r of all) r.x.score = end.side === r.x.slot.n % 2 ? end.n : 0;
      return end;
    };
    for (const e of evs) {
      if (e.type === "knock") toRoom(R, { op: "knock", v: r2(e.v) });
      else if (e.type === "thrown" || e.type === "go") race.dirty = true;
      else if (e.type === "rest" || e.type === "turn" || e.type === "done") {
        // the count so far, as they lie now
        count();
        race.dirty = true;
        if (e.type === "rest") toRoom(R, { op: "stones", t, rows: stoneRows(G), sweep: false, rest: true });
      }
    }
    // the count: when the last stone lies (or, a game that long, just before the server calls time: the stones as they lie)
    if (race.counted || (G.phase !== "done" && t - race.goAt < K.maxMs - 2000)) return;
    race.counted = true;
    race.end = count();
    const ms = Math.round(t - race.goAt);
    for (const r of all) {
      if (r.x.result) continue;
      // (each one's own best stone goes on the event's board; the game is the side's)
      const sc = scoreOf(G.stones, r.id, "by"), best = sc.d == null ? "" : `${Math.round(sc.d * 100)} cm from the button`, side = r.x.slot.n % 2;
      r.x.result = { score: r.x.score, side, ms, tricks: sc.n, best, ...(sc.d == null ? {} : { cm: Math.round(sc.d * 100) }) };
      const s = r.npc ? null : r.x.seat;
      if (s?.account && q) {
        const before = q.scoreMine.all(s.account, COURSES_VERSION).find((b) => b.course === K.id)?.score ?? null;
        q.score.run(s.account, K.id, COURSES_VERSION, "ski", sc.score, ms, best, clock());
        r.x.xp = score(s.account, "skiingRun") || 0;
        if (sc.score > 0 && (before == null || sc.score > before)) r.x.result.pb = true;
      }
    }
    race.winAt ||= clock();
  }

  // --- the NPCs: skied here ---------------------------------------------------------------------------------------------
  /** NPC x's step from t - dt to t (ms; s): its skis, its gates, the line. */
  function skiNpc(race, x, t, dt) {
    if (race.K.curl) return; // (curling: nobody skis; an NPC's stones are thrown in curlTick)
    const K = race.K, s = x.ride.s;
    if ((t - x.goAt) / 1000 < x.d.react) return; // (out of the start a beat after GO, each their own)
    if (x.result && Math.hypot(s.vx, s.vz) < 0.4 && s.onSnow) return; // (home and stopped)
    x.started = true;
    const ax = s.x, az = s.z, park = K.event === "park";
    let evs;
    if (K.hill) {
      evs = jumpStep(x.ride, x.J, K, dt, jumpInput(x.d, s, K, x.J, x.inp));
      for (const e of evs) {
        if (e.type !== "jumped") continue;
        const style = styleOf(e, judgeSeed(race.n, x.id));
        x.jump = { d: e.d, style, tele: e.tele, score: jumpPoints(K.hill, e.d, style) };
        x.score = x.jump.score;
        race.dirty = true;
      }
    } else if (K.nordic) {
      const i = nordicInput(x.d, s, K, dt, x.inp);
      evs = nordicStep(x.ride, x.d.legs, dt, i, i.sprint);
      if (i.shot) race.dirty = true;
    } else if (K.motor) {
      x.d.home = Boolean(x.result);
      evs = x.ride.step(dt, motorInput(x.d, s, K, dt, x.inp));
    } else if (K.rink) {
      (x.d.left = x.laps.need - x.laps.run), (x.d.home = Boolean(x.result));
      const i = skateInput(x.d, s, K, dt, x.inp);
      evs = x.ride.step(dt, i, x.d.legs, i.sprint);
    } else if (K.chute) evs = x.ride.step(dt, sledInput(x.d, s, K, dt, x.inp));
    else evs = x.ride.step(dt, park ? parkInput(x.d, s, K, dt, x.inp) : skierInput(x.d, s, K, dt, x.inp));
    if (x.result) return;
    if (park && !K.hill) {
      // its tricks, as its skis landed them: each on the feature it left the snow at
      if (x.was && (!s.onSnow || s.rail)) x.fz = az;
      x.was = s.onSnow && !s.rail;
      for (const e of evs) {
        if (e.type !== "land" || !e.trick || e.trick.pts <= 0 || x.tricks.length >= SKIING.tricks) continue;
        x.tricks.push({ f: featureAt(K, x.fz), z: r2(x.fz), pts: e.trick.pts, label: e.trick.label });
        x.score = parkScore(K, x.tricks, x).score;
        race.dirty = true;
      }
      if (K.bumps && s.onSnow && !(s.crash > 0) && K.bumpAt(s.z) && countTurn(x.tc, s.heading, s.z) !== x.turns) {
        x.turns = x.tc.n;
        x.score = parkScore(K, x.tricks, x).score;
        race.dirty = true;
      }
    }
    x.top = Math.max(x.top, Math.hypot(s.vx, s.vz));
    const before = x.next;
    x.next = judgeGates(K, x.next, ax, az, s.x, s.z, (g, ok) => (ok ? x.passed++ : x.missed++));
    if (x.next !== before) race.dirty = true;
    const lap = x.laps ? lapOf(x.laps, K.rink) : 0, f = x.laps ? lapStep(x.laps, K.rink, s.x, s.z) : finishAt(K, az, s.z);
    if (x.laps && lapOf(x.laps, K.rink) !== lap) race.dirty = true;
    if (f >= 0) {
      const raw = Math.round(t - dt * 1000 * (1 - f) - x.goAt), total = park ? parkScore(K, x.tricks, { turns: x.turns, ms: raw }) : null, pen = K.ranges.length ? penaltyOf(x.d.shoot ?? createShooting(K), true) : 0;
      x.result = K.hill ? { score: x.jump?.score ?? 0, ms: raw, d: x.jump?.d ?? 0, style: x.jump?.style ?? 0, tele: x.jump?.tele ?? false, tricks: x.jump ? 1 : 0, best: x.jump ? `${x.jump.d} m` : "", top: r2(x.top) } : park ? { score: total.score, ms: raw, tricks: total.counted.length, best: total.counted[0]?.label ?? "", top: r2(x.top), ...(K.bumps ? { turns: x.turns } : {}) } : x.missed > K.gates.length / 2 ? { dnf: `${x.missed} gates missed`, missed: x.missed } : { ms: raw + x.missed * RULES.penaltyMs + pen, raw, missed: x.missed, top: r2(x.top), ...(K.ranges.length ? { hits: hitsOf(x.d.shoot ?? []), shots: K.ranges.length * RANGE.shots, pen } : {}) };
      race.dirty = true; // (an NPC home first can win it, but only a person's finish starts the clock on the rest)
    } else if (!onCourse(K, s.x, s.z) || Math.abs(s.x - K.cx(s.z)) > RULES.out) {
      // off the course (it shouldn't be): back on its line, stopped
      const z = Math.max(0, Math.min(K.L - 1, s.z)), px = K.xLine(z);
      x.ride.place(px, K.heightAt(px, z), z, 0, 0);
    }
  }
  function drive(R, t, dt) {
    const race = R.race;
    if (!race.npcs.length || t < race.goAt) return;
    // in a pack each makes room for the others (and for you), and nobody skis through anybody
    const K = race.K, pack = !K.chute && !K.hill && !K.curl && !K.lanes && K.event !== "park";
    if (pack) {
      const all = [...race.npcs.map((x) => x.ride.s), ...[...race.racers.values()].filter((x) => x.pos && !x.result).map((x) => x.pos)];
      for (const x of race.npcs) makeRoom(x.d, x.ride.s, K, all, dt);
    }
    for (const x of race.npcs) skiNpc(race, x, t, dt);
    for (let pass = pack ? (K.motor ? 3 : 1) : 0; pass > 0; pass--) for (let i = 0; i < race.npcs.length; i++) for (let j = i + 1; j < race.npcs.length; j++) {
      const a = race.npcs[i], b = race.npcs[j];
      if (!a.started || !b.started) continue;
      if (!K.motor) shoulders(a.ride.s, b.ride.s);
      else {
        const p = flank(a.ride.s, b.ride.s), v = p ? Math.max(0, p.into) * 0.45 : 0;
        if (p) a.ride.nudge(p.x * 0.5, p.z * 0.5, p.nx * v, p.nz * v), b.ride.nudge(-p.x * 0.5, -p.z * 0.5, -p.nx * v, -p.nz * v);
      }
    }
  }
  /**
   * Everyone's home but some NPCs: the rest of each one's run is skied now, all at once (the same steps it would have
   * taken, so its time is the one it would have set), for the time the others would have been given (afterWinMs).
   */
  function finishNpcs(R, t) {
    const race = R.race, step = 1 / SKIING.driveHz;
    for (const x of race.npcs) for (let tt = t + step * 1000; !x.result && tt < t + SKIING.afterWinMs; tt += step * 1000) skiNpc(race, x, tt, step);
  }
  // (a row's flags: 1 in the air, 2 down, 4 tucked, 8 braking; in a park also 16 grabbing, 32 on a rail, and the flip so
  // far after them; on a Nordic course 64 sprinting)
  const flagsOf = (s) => (!s.onSnow && !s.rail ? 1 : 0) | (s.crash > 0 ? 2 : 0) | (s.tuck > 0.3 ? 4 : 0) | (s.brake > 0.3 ? 8 : 0) | (s.grabbing ? 16 : 0) | (s.rail ? 32 : 0);
  /** What a racer's shooting has cost so far, for the board (a biathlon). */
  const shotsOf = (r) => {
    const list = (r.npc ? r.x.d.shoot : r.x.shoot) ?? [];
    return { hits: hitsOf(list), pen: penaltyOf(list) };
  };
  function npcRows(race) {
    const park = race.K.event === "park" || Boolean(race.K.motor); // (a machine's flips show too)
    return race.npcs.map((x) => [x.id, r2(x.ride.s.x), r2(x.ride.s.y), r2(x.ride.s.z), r2(x.ride.yaw), r2(x.ride.s.vx), r2(x.ride.s.vz), race.K.chute ? sledFlags(x.ride.s) : race.K.hill ? jumpFlags(x.ride.s, x.J) : flagsOf(x.ride.s) | (x.d.legs.sprint ? 64 : 0), ...(park ? [r2(x.ride.s.onSnow ? 0 : x.ride.s.flip)] : [])]);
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
  /** An NPC racer taken up again: its ride is made anew and stood where it was, its luck its own. */
  function wakeNpc(race, level, x) {
    fillIn(x, npc0(level));
    const was = x.ride, ride = rideOf(race.K);
    for (const k of Object.keys(was)) if (was[k] && typeof was[k] === "object" && ride[k] && k !== "P") Object.assign(ride[k], was[k]);
    x.ride = ride;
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
    log(`skiing: party ${R.code} ended: ${e?.stack ?? e}`);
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
    if (rooms.size) log(`skiing: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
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
      for (const x of R.race.racers.values()) fillIn(x, racer0(R.race.K));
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
    const t = clock(), { course } = cupWay(CUP_WAYS, way, seats, random);
    const npcs = seats.filter((s) => s.npc).length;
    const R = { code: newCode(), host: null, course, npcs, level: SKIER_LEVEL_IDS.includes(level) ? level : "normal", phase: "room", seats: new Map(), watchers: new Set(), race: null, last: null, touched: t, overAt: 0, emptyAt: 0, cup: cupOf({ key, seats }, t) };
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
          if (!s.pl && t - Math.max(s.awayAt, R.overAt ?? 0) > SKIING.awayMs) {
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
      if (!racing(R) && R.emptyAt && t - R.emptyAt > SKIING.emptyMs && !seatsOf(R).some(here) && !R.watchers.size) {
        close(R);
        continue;
      }
      const race = R.race;
      if (R.phase === "count" && t >= race.goAt) (R.phase = "race"), (race.dirty = true), push(R);
      if (R.phase === "race") {
        if (race.K.curl) curlTick(R, t);
        const people = [...race.racers.values()];
        if (people.length && people.every((x) => x.result)) finishNpcs(R, t), endRace(R, "everyone home");
        else if (!people.length) endRace(R, "nobody racing");
        else if (race.winAt && t - race.winAt > SKIING.afterWinMs) endRace(R, "time");
        else if (t - race.goAt > (race.K.maxMs || SKIING.maxMs)) endRace(R, "too long");
        else {
          const park = race.K.event === "park" || Boolean(race.K.motor);
          const rows = [...people.map((x) => [x.seat.id, r2(x.pos.x), r2(x.pos.y), r2(x.pos.z), r2(x.pos.ry), r2(x.pos.vx), r2(x.pos.vz), x.pos.f, ...(park ? [r2(x.pos.fl ?? 0)] : [])]), ...npcRows(race)];
          toRoom(R, { op: "st", t, rows });
          // (curling: a sliding stone, and the ones it knocks, ten times a second)
          if (race.game?.phase === "slide") toRoom(R, { op: "stones", t, rows: stoneRows(race.game), sweep: race.game.sweep });
          if (race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
        }
      } else if (R.phase === "count" && race.dirty) (race.dirty = false), toRoom(R, { op: "race", race: raceView(R) });
      else if (R.phase === "over" && t - R.overAt > SKIING.overMs) {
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
      else if (R.phase === "room" && t - R.touched > SKIING.roomIdleMs) {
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
    const step = 1 / SKIING.driveHz;
    for (; owed >= step; owed -= step) for (const R of [...rooms.values()]) try {
      if (R.phase === "race" && R.heldAt == null && R.race?.npcs.length) drive(R, t - (owed - step) * 1000, step);
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ----------------------------------------------------------------------------------------------------
  const PLAYS = new Set(["mv", "reset", "trick", "shot", "jump", "throw", "sweep"]);
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!bucket(pl, SKIING.opsPerSec)) return m.op === "mv" ? undefined : say(pl, "One thing at a time.");
    const R = pl.room, s = pl.seat;
    if (R?.heldAt != null && PLAYS.has(m.op)) return; // (it waits: nothing counts till it goes on)
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    if (R) R.active = clock(); // (its last word from a page: the quietest guest party is the one that makes room)
    switch (m.op) {
      case "mv":
        return R && s && (R.phase === "count" || R.phase === "race") ? moved(R, s, m) : undefined;
      case "reset":
        return R && s ? reset(R, s) : undefined;
      case "trick":
        return R && s && R.phase === "race" ? trick(R, s, m) : undefined;
      case "shot":
        return R && s && R.phase === "race" ? shot(R, s, m) : undefined;
      case "jump":
        return R && s && R.phase === "race" ? jumped(R, s, m) : undefined;
      case "throw": {
        // curling: the thrower's stone, by where the broom is, the weight and the turn (and a hand's small error)
        const G = R?.race?.game, x = s && R?.race?.racers.get(s.id);
        if (R?.phase === "race" && G && x && !x.result && gameThrow(G, s.id, handThrow({ aim: clampN(m.aim, -SHEET.aim, SHEET.aim, 0), v: clampN(m.v, SHEET.v[0], SHEET.v[1], TEE_WEIGHT), turn: m.turn < 0 ? -1 : 1 }, random), clock())) R.race.dirty = true;
        return;
      }
      case "sweep":
        if (R?.phase === "race" && R.race?.game && s) gameSweep(R.race.game, s.id, Boolean(m.on));
        return;
      case "new":
        return make(pl, m);
      case "join":
        return enter(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null });
      case "gear": {
        pl.gear = gearOf(m.gear);
        if (!R || !s) return;
        if (R.race?.racers.has(s.id) && R.phase !== "over") return say(pl, "You're on the hill: change your gear after the race.");
        s.gear = pl.gear;
        return push(R);
      }
      case "ready": {
        if (!R || !s) return;
        const want = Boolean(m.ready);
        // the race is on: Ready puts you in the start at once, on your own count (late)
        if ((R.phase === "count" || R.phase === "race") && want && !R.race.racers.has(s.id)) {
          if (R.race.winAt) return say(pl, "This race is nearly over: you're in the next one.");
          if (!addRacer(R, s, R.phase === "race" || clock() > R.race.goAt - SKIING.countMs)) return say(pl, "The start's full: you're in the next race.");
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
        return void R.table.set(m.kind, m.amount, { accounts: seatsOf(R).map((x) => x.account), blocked: pl.blocked }).then((no) => no && say(pl, no)).catch((e) => (log(`skiing: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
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
        if (R.host !== s?.id) return say(pl, "The party's host picks the course and the NPCs.");
        if (COURSE_IDS.includes(m.course)) R.course = m.course;
        if (m.npcs !== undefined) R.npcs = clampN(m.npcs, 0, SKIING.npcMax, R.npcs) | 0;
        if (SKIER_LEVEL_IDS.includes(m.level)) R.level = m.level;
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
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, seat: null, watching: false, gear: null, closed: false, alive: true, missKey: `skiing:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, ops: { n: SKIING.opsPerSec * 2, at: clock() } };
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
    const mayRead = frameGate(ws, FRAMES.skiing, clock); // (a flood is cut off before anything is read: frames.mjs)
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
        if (!(e instanceof HttpError)) log(`skiing: ${e.stack ?? e.message}`);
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
    cup: { games: ["skiing"], most: () => SKIING.max, ways: () => CUP_WAYS, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The party `account` (or a page's `token`, with its code) has a seat in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const R0 = code ? rooms.get(normCode(code)) : null, h = token ? hash(String(token).slice(0, 64)) : null;
      const mine = (s) => Boolean((h && s.token === h) || (account && s.account === account));
      const R = (h && R0 && seatsOf(R0).some((s) => s.token === h) ? R0 : null) ?? (account ? [...rooms.values()].find((x) => seatsOf(x).some((s) => s.account === account)) : null);
      return R ? { code: R.code, live: racing(R), away: seatsOf(R).some((s) => mine(s) && !s.pl) } : null;
    },
    save,
    load,
    /** The courses and their boards (best time per Send ID since a span's start: rank.js SPANS), and yours. */
    boards(account = 0, span = "all") {
      const mine = account && q ? Object.fromEntries(q.mine.all(account, COURSES_VERSION).map((r) => [r.course, r.ms])) : {}, from = spanStart(span, clock());
      const myScore = account && q ? Object.fromEntries(q.scoreMine.all(account, COURSES_VERSION).map((r) => [r.course, r.score])) : {};
      return {
        version: COURSES_VERSION, span,
        // (a park event's board is its best scores, and yours your best score)
        courses: COURSES.map((c) => (c.event === "park" ? { ...courseCard(c), board: q ? q.scoreBoard.all(c.id, COURSES_VERSION, from) : [], ...(myScore[c.id] ? { mineScore: myScore[c.id] } : {}) } : { ...courseCard(c), board: q ? q.board.all(c.id, COURSES_VERSION, from) : [], ...(mine[c.id] ? { mine: mine[c.id] } : {}) })),
      };
    },
    start() {
      load();
      timers = [setInterval(() => tick(), SKIING.tickMs), setInterval(() => driveAll(), 1000 / SKIING.driveHz), setInterval(ping, SKIING.pingMs)];
    },
    stop() {
      if (timers.length) save();
      for (const t of timers) clearInterval(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/skiing: the courses and their boards (best times by Send ID). */
export async function skiingRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/skiing") return false;
  if (!m.skiing) fail(503, "Send Skiing isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metaskiing:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.skiing.boards(who.account | 0, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  for (const c of b.courses) c.board = await Promise.all(c.board.map(async (r) => (c.event === "park" ? { name: await name(r.account), kind: r.kind, score: r.score, best: r.best } : { name: await name(r.account), kind: r.kind, ms: r.ms, missed: r.missed })));
  sendJson(res, 200, b);
  return true;
}
