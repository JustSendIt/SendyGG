/**
 * Send Surfing's server half (UNIVERSE.md §4 "Send Surfing"), for one chain: surf heats at the ten spots
 * (public/js/surfing/spots.js) by party code, the way Send Racing, Send Skiing, Send Golf and the Colosseum are played.
 * The page is /surfing (public/sendsurfing/, js/surfing/).
 *
 * - **A party**: six letters (one code space with the other games), its host, its spot, how long its heats are (spots.js
 *   HEATS), how they're judged (FORMATS: the best two waves; every wave; seconds in the tube; the best three airs) and its
 *   NPC surfers (0–7, a level: surfing/npc.js), up to RULES.slots in the water, anyone past that watching. Guests surf
 *   too (their waves go on no board).
 * - **The ready room**, **late join** and **rejoin** are Send Racing's: everyone Ready starts it, `anywayMs` later you may
 *   start without the rest; a seat is kept for whoever's page drops till the heat is over, their waves as they were; with
 *   nobody's page there the heat waits; a server restart takes it up again (keep.mjs).
 * - **The heat**: the count (`countMs`), then the horn. The waves come from the heat's seed and its clock (surfing/wave.js
 *   createTrain), so every page and this server have the same sea without a wave ever being sent. Everyone surfs the same
 *   waves, side by side. A page says where its surfer is ~10 times a second (`mv`: shown to the room, and what tells this
 *   server how long they were up on which wave), and, a wave over, the moves they did on it (`wave`): scored again here
 *   (tricks.js checkWave: only moves there are, in order, no more than fit in the time they were seen riding it, one ride
 *   a wave), so nothing a page says about its score is ever taken. The clock out, whoever is still up has `graceMs` to
 *   finish that wave. The best total wins (tricks.js heatTotal); level totals go to the best single wave, then to whoever
 *   had it first.
 * - **NPC surfers** surf here at 30 Hz with the same physics (rider.js) and the same scoring.
 * - **The boards**: each Send ID's best wave at each spot, and its best heat (surfing_waves, surfing_heats; PRIVACY.md).
 *   Guests' waves aren't kept.
 */
import { KEEP, createShelf, fillIn, hashToken as hash, newToken, plain, shiftTimes } from "./keep.mjs";
import { HttpError, LIMIT, MIN, fail, ipTag, noteRefusal, sendJson } from "../sendrh/util.mjs";
import { FORMATS, FORMAT_IDS, HEATS, RULES, SPOTS, SPOTS_VERSION, SPOT_IDS, cleanBoard, spotCard, spotOf } from "../public/js/surfing/spots.js";
import { TRAIN, createTrain } from "../public/js/surfing/wave.js";
import { createRider } from "../public/js/surfing/rider.js";
import { SURFER_LEVEL_IDS, createSurfer, surferInput } from "../public/js/surfing/npc.js";
import { checkWave, heatTotal } from "../public/js/surfing/tricks.js";
import { DRAFT } from "./cast.mjs";
import { CUPGAME, CUP_OFF, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupRank, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { normCode } from "./sports.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode } from "../public/js/partycode.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";

export const SURFING_SCHEMA = `
-- Send Surfing: one row per wave a Send ID rode in a party's heat (score out of 10; tube: its seconds in the tube; best:
-- its best move), and one per heat they finished (total out of 20: its best two waves), at a spot and its version
CREATE TABLE IF NOT EXISTS surfing_waves (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, spot TEXT NOT NULL, version INTEGER NOT NULL, score REAL NOT NULL, tube REAL NOT NULL, best TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS surfing_waves_spot ON surfing_waves(spot, version, score);
CREATE TABLE IF NOT EXISTS surfing_heats (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, spot TEXT NOT NULL, version INTEGER NOT NULL, secs INTEGER NOT NULL, total REAL NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS surfing_heats_spot ON surfing_heats(spot, version, total);
`;
export const SURFING = {
  max: RULES.slots, // surfers in the water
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
  placeMs: RULES.placeMs, // from the start to the count (the pages get to the spot)
  anywayMs: 45_000,
  awayMs: 60_000, // a dropped page's seat is kept this long
  graceMs: 14_000, // the horn's gone: who's still up finishes that wave
  overMs: 14_000, // the results, then the room again
  roomIdleMs: 20 * MIN,
  emptyMs: 90_000, // nobody's page in it: closed
  waves: RULES.maxWaves, // a surfer's in a heat
  slackS: 2.5, // s of ride a page may say it had past what was seen of it (its first and last moves, a stalled network)
};
// a surfer's place as it's sent: its phase, its wave, then metres along the shore, up and out from the crest, the place on
// the wall, the heading, the lean, the speed, the crouch, the spin, the flip, a grab, s in the tube, the wave's score so far
const ROW = 15;
const r2 = (v) => Math.round(v * 100) / 100;
const clampN = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
const num = (v) => typeof v === "number" && Number.isFinite(v);

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [
  { id: "spot", name: "Spot", options: SPOTS.map((s) => ({ id: s.id, name: s.name, icon: s.emoji, about: s.blurb })) },
  { id: "format", name: "Heat", std: FORMAT_IDS[0], options: FORMAT_IDS.map((id) => ({ id, name: FORMATS[id].name, icon: FORMATS[id].emoji, about: FORMATS[id].blurb })) },
  { id: "secs", name: "Minutes", amount: true, std: String(HEATS[0]), options: HEATS.map((s) => ({ id: String(s), name: String(s / 60), say: `${s / 60} minutes` })) },
];

/**
 * @param o.db        the net's meta store (store.mjs) for the board, or null
 * @param o.codeTaken (code) → the page of another kind of party holding that code ("golf", "colosseum", a sport's id), else false
 */
export function createSurfing({ db = null, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, draft = DRAFT, score = () => 0, stakes = null, looksOf = null, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(SURFING_SCHEMA);
  const q = db
    ? {
        wave: db.prepare("INSERT INTO surfing_waves (account, spot, version, score, tube, best, at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
        heat: db.prepare("INSERT INTO surfing_heats (account, spot, version, secs, total, at) VALUES (?, ?, ?, ?, ?, ?)"),
        // each Send ID's best wave at a spot, and best heat there, since a span's start (a tie: the one ridden first)
        board: db.prepare("SELECT account, MAX(score) AS score, best, at FROM surfing_waves WHERE spot = ? AND version = ? AND at >= ? GROUP BY account ORDER BY score DESC, at LIMIT 10"),
        heats: db.prepare("SELECT account, MAX(total) AS total, secs, at FROM surfing_heats WHERE spot = ? AND version = ? AND at >= ? GROUP BY account ORDER BY total DESC, at LIMIT 10"),
        mine: db.prepare("SELECT spot, MAX(score) AS score FROM surfing_waves WHERE account = ? AND version = ? GROUP BY spot"),
      }
    : null;
  const rooms = new Map(); // code → room
  const desk = stakes ?? createStakes({ db, clock, log }); // what a party plays for (stakes.mjs)
  const players = new Set();
  let seq = 0, heatN = 0, timers = [], savedAt = 0, saveDue = false;
  const shelf = createShelf({ db, game: "surfing", clock, log });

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
    return Math.max(0, SURFING.anywayMs - (clock() - Math.max(s.ready, ...seatsOf(R).map((x) => x.joined))));
  }
  function view(R) {
    return {
      code: R.code, host: R.host, spot: R.spot, secs: R.secs, format: R.format, npcs: R.npcs, level: R.level, phase: R.phase, max: SURFING.max, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}),
      // (each one's chosen Sendling, its look, and the board they ride)
      members: seatsOf(R).map((s) => ({ id: s.id, name: s.name, guest: !s.account, sendId: s.account || null, locked: R.table.isIn(s.account), ready: Boolean(s.ready), away: !s.pl, board: s.board, surfing: Boolean(R.heat?.surfers.has(s.id)), ...(s.look ? { sendling: s.look } : {}) })),
      watchers: R.watchers.size,
      stake: R.table.view(),
      stakes: desk.limits(),
      ...(R.last ? { last: R.last } : {}),
      ...holdView(R),
    };
  }
  /** A heat that's waiting for someone to be back, or counting in again (the page says so over the water). */
  function holdView(R) {
    if (R.heldAt == null) return {};
    if (R.goAgain) return { hold: { ms: Math.max(0, R.goAgain - clock()) } };
    return { hold: { for: seatsOf(R).filter((s) => !s.pl && R.heat?.surfers.has(s.id)).map((s) => s.name) } };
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
    const s = { id: ++seq, token: kept, name: pl.name, account: pl.account, board: cleanBoard(pl.board ?? null), ready: 0, joined: t, pl, awayAt: 0 };
    R.seats.set(s.id, s);
    Object.assign(pl, { room: R, seat: s, watching: false });
    lookFor(s, R);
    return { s, token };
  }
  // --- whose rooms (SURFING.guestRooms) ---------------------------------------------------------------------------------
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
      if (n >= SURFING.guestRooms) {
        const out = quietestGuestRoom(t, SURFING.guestQuietMs, mine);
        if (!out) return noteRefusal(LIMIT.surfingGuests), say(pl, "Send Surfing is full for guests just now: sign up (free) and a party is always yours, or try again in a minute."), false;
        closeRoom(out, "This party sat quiet while Send Surfing was full, so it made room: start another any time.");
      }
    }
    if (rooms.size - (mine ? 1 : 0) >= SURFING.rooms) {
      const out = pl.account ? quietestGuestRoom(t, 0, mine) : null;
      if (!out) return say(pl, "Send Surfing is full just now: try again in a minute."), false;
      closeRoom(out, "Send Surfing is full, so this party made room for a signed-in player: sign up (free) to keep yours.");
    }
    return true;
  }
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: "surfing", seats: () => SURFING.max, push: () => rooms.get(R.code) === R && push(R), reset: () => seatsOf(R).forEach((x) => (x.ready = 0)), live: () => rooms.get(R.code) === R, kept });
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
    const x = R.heat?.surfers.get(s.id);
    if (x && !x.left) (x.left = true), (R.heat.dirty = true);
    unseat(R, s);
    if (!R.seats.size && !R.watchers.size) return close(R);
    push(R);
    maybeStart(R);
  }
  function make(pl, m) {
    if (!roomFor(pl)) return;
    leave(pl);
    letGo(pl);
    if (m.board) pl.board = cleanBoard(m.board);
    const R = { code: newCode(), host: null, spot: SPOT_IDS.includes(m.spot) ? m.spot : SPOT_IDS[0], secs: HEATS.includes(Number(m.secs)) ? Number(m.secs) : HEATS[0], format: FORMAT_IDS.includes(m.format) ? m.format : FORMAT_IDS[0], npcs: clampN(m.npcs, 0, SURFING.max - 1, 0) | 0, level: SURFER_LEVEL_IDS.includes(m.level) ? m.level : "normal", seats: new Map(), watchers: new Set(), phase: "room", heat: null, touched: clock(), overAt: 0, emptyAt: 0, last: null };
    R.table = tableFor(R);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    rooms.set(R.code, R);
    const { s, token } = seatFor(pl, R);
    R.host = s.id;
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    log(`surfing: party ${R.code}: ${R.spot}, ${R.secs} s`);
  }
  function enter(pl, m) {
    const code = normCode(m.code), R = rooms.get(code);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    // wrong codes are counted (codemiss.mjs): past ten in ten minutes a page is told to wait, and nothing about the code
    if (!R) {
      if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
      misses.miss(...missKeys(pl), code);
      if (m.back) return send(pl, { op: "gone", code }); // (a page asking for its old heat, over by now)
      const page = codeTaken(code);
      return page ? send(pl, { op: "elsewhere", code, page: page === true ? "golf" : page }) : say(pl, `No party has the code ${code}: check the letters, or start your own.`);
    }
    if (m.board) pl.board = cleanBoard(m.board);
    // yours already (your page dropped, or you left this tab for another): back in your seat, where you were
    const kept = m.seat ? R.seats.get(Number(m.seat) | 0) : null;
    const mine = (kept && kept.token === hash(String(m.token ?? "")) ? kept : null) ?? (pl.account ? seatsOf(R).find((s) => s.account === pl.account) : null) ?? (R.cup && pl.cup?.key === R.cup.key ? seatsOf(R).find((s) => cupSeatOf(R, s.id) === pl.cup.seat) : null);
    if (mine) return back(pl, R, mine);
    if (pl.room === R) return push(R);
    if (m.back) return send(pl, { op: "gone", code });
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    // its host locked it ({ op: "lock" }): nobody new gets in, to surf or to watch (a kept seat came back above)
    if (R.locked) return say(pl, PARTY_LOCKED);
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (!R.table.free && !pl.account) return say(pl, `Party ${code} plays for a stake: sign up (free) to join it, or start a party of your own.`);
    leave(pl);
    letGo(pl, R);
    if (R.seats.size >= SURFING.max) {
      if (R.watchers.size >= SURFING.watchers) return say(pl, `Party ${code} is full.`);
      R.watchers.add(pl);
      Object.assign(pl, { room: R, seat: null, watching: true });
      say(pl, `Party ${code} has ${SURFING.max} surfers already: you're watching.`);
      push(R);
      if (R.heat) send(pl, { op: "heat", heat: heatView(R) });
      return;
    }
    const { s, token } = seatFor(pl, R);
    cupIn(R, s.id, pl);
    R.emptyAt = 0;
    if (R.cup && isOn(R)) addSurfer(R, s, true); // (a tournament's surfer, late: straight in)
    send(pl, { op: "seat", code: R.code, seat: s.id, token });
    push(R);
    if (R.heat) send(pl, { op: "heat", heat: heatView(R) });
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
    if (R.heat) R.heat.dirty = true;
    if (s.account === 0 && pl.name) s.name = pl.name;
    R.emptyAt = 0;
    Object.assign(pl, { room: R, seat: s, watching: false });
    const { token, hash: kept } = newToken();
    s.token = kept;
    send(pl, { op: "seat", code: R.code, seat: s.id, token, back: true });
    push(R);
    if (R.heat) send(pl, { op: "heat", heat: heatView(R) });
  }
  /** Seat `s` gone for good: the next one hosts. Before a heat, a host's going calls the stake off; anyone else's goes back to them. */
  function unseat(R, s) {
    R.seats.delete(s.id);
    const wasHost = R.host === s.id;
    if (wasHost) R.host = seatsOf(R).find(here)?.id ?? seatsOf(R)[0]?.id ?? null;
    if (!R.table.pot) return;
    if (wasHost) R.table.off("the host left", `${s.name} (the host) left: every stake went back.`);
    else R.table.out(s.account);
  }
  /** Out of the party: a surfer mid-heat is out of it (they can come back while the seat is kept: rejoin, not leave). */
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.watching) R.watchers.delete(pl);
    else if (pl.seat) {
      const s = pl.seat, x = R.heat?.surfers.get(s.id);
      if (x && !x.left) (x.left = true), (R.heat.dirty = true);
      unseat(R, s);
    }
    Object.assign(pl, { room: null, seat: null, watching: false });
    if (!R.seats.size && !R.watchers.size) return close(R);
    push(R);
    maybeStart(R);
  }
  /** A page dropped: its seat is kept till the heat is over (a waiting room: awayMs), to come back to. */
  function dropped(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.watching || !pl.seat) return leave(pl);
    const s = pl.seat;
    s.pl = null;
    s.awayAt = clock();
    if (R.heat) R.heat.dirty = true;
    if (!seatsOf(R).some(here) && !R.watchers.size) R.emptyAt = clock();
    if (isOn(R) && !seatsOf(R).some(here)) R.heldAt ??= clock(); // (nobody surfing is there: it waits from now)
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
  /** Everyone in the room (whose page is there) ready: the heat. */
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
  /** A heat, its surfer and its NPC as each begins (one from the save has whatever's since been added to them, too: wake). */
  const blank = () => ({ n: 0, spot: null, seed: 1, secs: HEATS[0], format: FORMAT_IDS[0], train: null, at: 0, goAt: 0, surfers: new Map(), npcs: [], winner: null, dirty: true, slots: new Set(), horn: false });
  const surfer0 = () => ({ seat: null, slot: 0, late: false, left: false, waves: [], ride: null, lastRide: 0, mv: null, xp: 0 });
  const npc0 = () => ({ id: 0, name: "", cast: null, colors: null, board: null, slot: 0, waves: [], rider: null, brain: null, inp: {} });
  const endAt = (heat) => heat.goAt + heat.secs * 1000;
  function start(R, seats) {
    const t = clock(), surfers = new Map();
    const heat = { ...blank(), n: ++heatN, spot: R.spot, seed: 1 + Math.floor(random() * 0x7ffffffe), secs: R.secs, format: R.format, at: t, goAt: t + SURFING.placeMs + SURFING.countMs, surfers };
    heat.train = createTrain(spotOf(heat.spot), heat.seed);
    R.heat = heat;
    R.phase = "count";
    R.last = null;
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    seats.forEach((s) => addSurfer(R, s, false));
    // NPCs in the places left (never more than the host asked for): Sendy Universe NPCs from the server's draft (none
    // surfing or playing anywhere else)
    draft.release(R);
    const free = [...Array(SURFING.max).keys()].filter((n) => !heat.slots.has(n)).slice(0, R.npcs), cast = R.cup ? cupNpcs(R).map((s) => ({ id: s.npc, name: s.name, colors: s.colors })) : free.length ? draft.take(R, free.length) : [];
    free.forEach((slot, k) => {
      const c = cast[k] ?? null, x = { ...npc0(), id: -(k + 1), name: c?.name ?? `Surfer ${k + 1}`, cast: c?.id ?? null, colors: c?.colors ?? null, board: cleanBoard({ kind: ["short", "fish", "short", "long"][Math.floor(random() * 4)], colour: Math.floor(random() * 5), stance: random() < 0.3 ? -1 : 1 }), slot };
      wakeNpc(heat, R.level, x);
      heat.npcs.push(x);
      heat.slots.add(slot);
    });
    cupOn(R, R.secs * 1000, cups, heat.goAt);
    log(`surfing: party ${R.code}: heat ${heat.n} at ${R.spot}, ${surfers.size} surfing, ${heat.npcs.length} NPCs`);
    push(R);
    toRoom(R, { op: "heat", heat: heatView(R) });
  }
  /** Seat s into the water (late: the heat's on already; they've what's left of it). */
  function addSurfer(R, s, late) {
    const heat = R.heat;
    let slot = [...Array(SURFING.max).keys()].find((n) => !heat.slots.has(n));
    if (slot === undefined) {
      // no place free: the NPC doing worst goes in
      const last = standings(heat).findLast((r) => r.npc);
      if (!last) return false;
      heat.npcs.splice(heat.npcs.indexOf(last.x), 1);
      draft.release(R, [last.x.cast]);
      slot = last.x.slot;
    }
    heat.slots.add(slot);
    heat.surfers.set(s.id, { ...surfer0(), seat: s, slot, late });
    heat.dirty = true;
    return true;
  }

  // --- the heat ---------------------------------------------------------------------------------------------------------
  /** The standings: by total, then the best single wave, then whoever had it first; who left, last. */
  function standings(heat) {
    const of = (x) => ({ ...heatTotal(heat.format, x.waves), top: x.waves.reduce((m, w) => Math.max(m, w.score), 0), at: x.waves.at(-1)?.at ?? Infinity });
    const rows = [...[...heat.surfers.values()].map((x) => ({ id: x.seat.id, name: x.seat.name, board: x.seat.board, x, ...of(x) })), ...heat.npcs.map((x) => ({ id: x.id, name: x.name, board: x.board, npc: true, x, ...of(x) }))];
    return rows.sort((a, b) => (a.x.left ? 1 : 0) - (b.x.left ? 1 : 0) || b.total - a.total || b.top - a.top || a.at - b.at);
  }
  function heatView(R) {
    const heat = R.heat;
    if (!heat) return null;
    const t = R.heldAt ?? clock(); // (a heat that waits: its clock stands still with it)
    return {
      n: heat.n, spot: heat.spot, seed: heat.seed, secs: heat.secs, format: heat.format, phase: R.phase, now: t, goAt: heat.goAt, winner: heat.winner,
      surfers: standings(heat).map((r, k) => ({ id: r.id, name: r.name, board: r.board, place: k + 1, slot: r.x.slot, total: r.total, counts: r.waves, waves: r.x.waves.map((w) => [w.score, w.tube, w.best]), ...(r.npc ? { npc: true, ...(r.x.colors ? { colors: r.x.colors } : {}) } : {}), ...(r.x.late ? { late: true } : {}), ...(r.x.left ? { left: true } : {}), ...(r.npc ? {} : { rides: Math.max(r.x.lastRide, r.x.ride?.n ?? 0) }), ...(!r.npc && !r.x.seat.pl ? { away: true } : {}) })),
    };
  }
  const PH = ["wait", "paddle", "ride", "air", "wipe"];
  /** Where seat s's surfer is, as its page says: kept for the room, and what's seen of its ride counted. */
  function moved(R, s, m) {
    if (R.heldAt != null || R.phase !== "heat") return;
    const heat = R.heat, x = heat?.surfers.get(s.id), t = clock(), p = m.p;
    if (!x || x.left || !Array.isArray(p) || p.length !== ROW || !p.every(num)) return;
    const ph = PH[p[0]], j = p[1] | 0;
    if (!ph || j < -1 || j * TRAIN.gap > (t - heat.goAt) / 1000 + 2) return;
    x.mv = [p[0], j, ...p.slice(2).map((v) => r2(Math.max(-9999, Math.min(9999, v))))];
    x.mvAt = t;
    const up = ph === "ride" || ph === "air", n = m.n | 0;
    if (!up) return;
    const w = heat.train.wave(Math.max(0, j)), a = (t - heat.goAt) / 1000 - w.at;
    // a new ride: after the last one, on a wave that's there, and before the horn
    if (n > x.lastRide && (!x.ride || x.ride.n !== n)) {
      if (t > endAt(heat) + 400 || a < 0 || a > w.life + TRAIN.fade + 3) return;
      x.ride = { n, j, from: t, to: t, airs: 0, tube: 0, was: "ride" };
    }
    const d = x.ride;
    if (!d || d.n !== n || d.j !== j) return;
    if (ph === "air" && d.was !== "air") d.airs++;
    if (p[ROW - 2] > 0) d.tube += Math.min(500, t - d.to) / 1000;
    d.was = ph;
    d.to = t;
  }
  /** Seat s's wave over: the moves its page says they did on it, scored here. */
  function rode(R, s, m) {
    const heat = R.heat, x = heat?.surfers.get(s.id), d = x?.ride;
    if (!d || x.left || (m.n | 0) !== d.n || R.phase !== "heat") return;
    x.ride = null;
    x.lastRide = d.n;
    if (x.waves.length >= SURFING.waves) return;
    const secs = Math.min(clock() - d.from, d.to - d.from + SURFING.slackS * 1000) / 1000, c = checkWave(m.list, secs);
    const why = !c.ok ? c.why : c.airs.length > d.airs ? "airs nobody saw" : c.tube > d.tube + 0.8 ? "more tube than was seen" : null;
    if (why) {
      log(`surfing: seat ${s.id} (#${s.account}): a wave not counted (${why})`);
      return say(s.pl, "That wave didn't count: the server didn't see it the way your page did.");
    }
    bank(R, x, c, { id: s.id, name: s.name });
    if (s.account && q && c.score > 0) q.wave.run(s.account, heat.spot, SPOTS_VERSION, c.score, c.tube, c.best, clock()), c.score >= 5 && (x.xp += score(s.account, "surfingWave") || 0); // (and Universe XP: xp.mjs SCORE_XP)
  }
  /** A scored wave onto x's card, and the room told. */
  function bank(R, x, c, who) {
    if (!c.ok || !(c.score > 0)) return;
    x.waves.push({ score: c.score, tube: c.tube, airs: c.airs, best: c.best, at: clock() });
    R.heat.dirty = true;
    toRoom(R, { op: "wave", ...who, score: c.score, tube: c.tube, best: c.best, top: x.waves.every((w) => w.score <= c.score) });
  }
  function endHeat(R, why = "") {
    const heat = R.heat, t = clock();
    for (const x of heat.npcs) x.rider = x.brain = null;
    draft.release(R);
    const rows = standings(heat);
    heat.winner = rows[0]?.total > 0 && !rows[0].x.left ? rows[0].id : null;
    for (const x of heat.surfers.values()) {
      const two = heatTotal("heat", x.waves).total;
      if (x.seat.account && q && two > 0) q.heat.run(x.seat.account, heat.spot, SPOTS_VERSION, heat.secs, two, t);
    }
    const v = heatView(R);
    R.last = { n: heat.n, spot: heat.spot, secs: heat.secs, format: heat.format, winner: heat.winner, rows: rows.map((r, k) => ({ id: r.id, name: r.name, place: k + 1, total: r.total, counts: r.waves, waves: r.x.waves.map((w) => [w.score, w.tube, w.best]), npc: r.npc ?? false, late: r.x.late ?? false, left: r.x.left ?? false, xp: r.x.xp ?? 0 })) };
    // what it was surfed for: the best of those who locked in (nobody caught a wave: everyone's own back)
    const first = rows.find((r) => !r.npc && !r.x.left && r.total > 0 && R.table.playing?.stakers.some((k) => k.account === r.x.seat.account));
    const won = R.table.finish(first ? [first.x.seat.account] : [], (msg) => {
      if (R.last?.n === heat.n) R.last.stakes = msg;
      toRoom(R, { op: "stakes", stakes: msg });
    });
    if (won) R.last.stakes = won;
    R.phase = "over";
    R.overAt = t;
    saveDue = true; // (a heat that's over is never taken up again)
    toRoom(R, { op: "heat", heat: { ...v, phase: "over" } });
    toRoom(R, { op: "over", last: R.last });
    cupOver(R, cupRank(rows.map((r) => ({ ...(r.npc ? { npc: r.x.cast } : { id: r.id }), out: Boolean(r.x.left), total: r.total, top: r.top })), (a, b) => b.total - a.total || b.top - a.top), cups);
    log(`surfing: party ${R.code}: heat ${heat.n} over${why ? ` (${why})` : ""}`);
    push(R);
  }

  // --- the NPCs: surfed here ----------------------------------------------------------------------------------------------
  function drive(R, t, dt) {
    const heat = R.heat, T = (t - heat.goAt) / 1000, dir = spotOf(heat.spot).dir;
    if (T < 0) return;
    // everyone up on a wave now, the players as their pages last said: nobody surfs through anybody (rider.js bump)
    const up = [];
    for (const x of heat.npcs) if (x.rider?.state.phase === "ride") up.push(x.rider.state);
    for (const x of heat.surfers.values()) if (x.mv?.[0] === 2 && t - x.mvAt < 400) up.push({ phase: "ride", j: x.mv[1], X: x.mv[2], y: x.mv[3], z: x.mv[4], psi: x.mv[6], V: x.mv[8] });
    for (const x of heat.npcs) {
      if (!x.rider) continue;
      const s = x.rider.state, out = T > heat.secs && s.phase !== "ride" && s.phase !== "air";
      const evs = out ? x.rider.stop() : x.rider.step(dt, T, surferInput(x.brain, s, dir, dt, x.inp));
      for (const e of evs) if (e.type === "bank") bank(R, x, checkWave(e.list, e.secs), { id: x.id, name: x.name, npc: true });
      if (out) x.rider = null;
      else if (up.length > 1) x.rider.bump(up, dt, T);
    }
  }
  const rowOf = (s) => [Math.max(0, PH.indexOf(s.phase)), s.j, s.X, s.y, s.z, s.v, s.psi, s.lean, s.V, s.crouch, s.spin, s.flip, s.grabT > 0 && s.phase === "air" ? 1 : 0, s.tube, s.score];
  /** Is x still up on a wave it caught before the horn (its page there and saying so)? */
  const stillUp = (x, t) => !x.left && Boolean(x.seat.pl) && Boolean(x.ride) && t - x.ride.to < 1500;

  // --- the clock ----------------------------------------------------------------------------------------------------------
  const isOn = (R) => R.phase === "count" || R.phase === "heat";
  /**
   * Does R's heat stand still now? With no surfer's page there it waits for the first one back (KEEP.pauseMs, then it's
   * called off); after a restart, a moment for the rest too; then a count, and it goes on as if no time had passed.
   */
  function waits(R, t) {
    const seats = seatsOf(R), n = seats.filter(here).length;
    if (!n) {
      R.heldAt ??= t;
      R.goAgain = 0;
      if (t - Math.max(R.heldAt, ...seats.map((s) => s.awayAt)) > KEEP.pauseMs) closeRoom(R, "Nobody came back to this heat, so it was called off.");
      return true;
    }
    if (R.heldAt == null) return false;
    if (!R.goAgain) {
      if (n < seats.length && t < (R.waitTill ?? 0)) return true;
      R.goAgain = t + KEEP.countMs;
      push(R);
    }
    if (t < R.goAgain) return true;
    shiftTimes(R.heat, t - R.heldAt, STILL);
    Object.assign(R, { heldAt: null, goAgain: 0, waitTill: 0 });
    R.heat.dirty = true;
    push(R);
    return false;
  }
  // --- kept over a restart (keep.mjs) -----------------------------------------------------------------------------------
  // (what isn't the heat's own time: a seat's, and what's worked out afresh)
  const STILL = new Set(["seat", "train", "rider", "brain"]), NOT_KEPT = new Set(["pl", "train", "rider", "brain", "inp", "table", "watchers"]);
  /** An NPC surfer put in the water (at the start, or taken up again: it catches its next wave afresh). */
  function wakeNpc(heat, level, x) {
    x.rider = createRider({ train: heat.train, dir: spotOf(heat.spot).dir, g: spotOf(heat.spot).g, slot: x.slot });
    x.brain = createSurfer(level, random);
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
    log(`surfing: party ${R.code} ended: ${e?.stack ?? e}`);
    rooms.delete(R.code);
    saveDue = true;
    try {
      R.table?.drop("the game broke off");
    } catch {}
    draft.release(R);
    for (const p of R.watchers && R.seats ? everyone(R) : []) Object.assign(p, { room: null, seat: null, watching: false }), say(p, "Something broke in this heat, so it ended here. Nothing was lost: start another any time."), send(p, { op: "room", room: null });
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
    if (rooms.size) log(`surfing: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
  }
  function wake(code, at, state, t) {
    const { R, table } = state;
    if (rooms.has(code) || !R.seats.size || !SPOT_IDS.includes(R.spot)) return;
    for (const s of R.seats.values()) Object.assign(s, { pl: null, awayAt: t }), (seq = Math.max(seq, s.id));
    Object.assign(R, { watchers: new Set(), touched: t, overAt: t, emptyAt: t });
    R.table = tableFor(R, table);
    if (R.heat) {
      heatN = Math.max(heatN, R.heat.n);
      fillIn(R.heat, blank()).train = createTrain(spotOf(R.heat.spot), R.heat.seed);
      for (const x of R.heat.surfers.values()) Object.assign(fillIn(x, surfer0()) ?? x, { ride: null });
      for (const x of R.heat.npcs) fillIn(x, npc0()), wakeNpc(R.heat, R.level, x);
      draft.adopt(R, R.heat.npcs.map((x) => x.cast).filter(Boolean));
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
    const t = clock(), { spot, secs, format } = cupWay(CUP_WAYS, way, seats, random);
    const npcs = seats.filter((s) => s.npc).length;
    const R = { code: newCode(), host: null, spot, secs: Number(secs), format, npcs, level: SURFER_LEVEL_IDS.includes(level) ? level : "normal", phase: "room", seats: new Map(), watchers: new Set(), heat: null, last: null, touched: t, overAt: 0, emptyAt: 0, cup: cupOf({ key, seats }, t) };
    R.table = tableFor(R);
    rooms.set(R.code, R);
    return R.code;
  }
  function tick(t = clock()) {
    if (saveDue || t - savedAt > KEEP.saveMs) save(t);
    for (const R of [...rooms.values()]) try {
      // a heat keeps every seat till it's over; a waiting room (and the results) keep one awayMs
      if (isOn(R)) {
        if (waits(R, t)) continue;
      } else
        for (const s of seatsOf(R))
          if (!s.pl && t - Math.max(s.awayAt, R.overAt ?? 0) > SURFING.awayMs) {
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
      if (!isOn(R) && R.emptyAt && t - R.emptyAt > SURFING.emptyMs && !seatsOf(R).some(here) && !R.watchers.size) {
        close(R);
        continue;
      }
      const heat = R.heat;
      if (R.phase === "count" && t >= heat.goAt) (R.phase = "heat"), (heat.dirty = true), push(R);
      if (R.phase === "heat") {
        const people = [...heat.surfers.values()], over = t - endAt(heat);
        if (over >= 0 && !heat.horn) (heat.horn = true), toRoom(R, { op: "horn" });
        if (!people.some((x) => !x.left)) endHeat(R, "nobody surfing");
        else if (over > SURFING.graceMs || (over > 900 && !people.some((x) => stillUp(x, t)) && !heat.npcs.some((x) => x.rider))) endHeat(R, "time");
        else {
          const rows = [...people.filter((x) => x.mv && !x.left && x.seat.pl).map((x) => [x.seat.id, ...x.mv]), ...heat.npcs.filter((x) => x.rider).map((x) => [x.id, ...rowOf(x.rider.state).map(r2)])];
          toRoom(R, { op: "st", t, rows });
          if (heat.dirty) (heat.dirty = false), toRoom(R, { op: "heat", heat: heatView(R) });
        }
      } else if (R.phase === "count" && heat.dirty) (heat.dirty = false), toRoom(R, { op: "heat", heat: heatView(R) });
      else if (R.phase === "over" && t - R.overAt > SURFING.overMs) {
        R.phase = "room";
        R.heat = null;
        R.touched = t;
        // "Play again" on the results screen: whoever tapped it is ready already, so when everyone here did the next
        // heat starts now, with no second tap
        for (const s of seatsOf(R)) (s.ready = R.table.free && s.again && here(s) ? t : 0), (s.again = false);
        R.table.again(); // (the rematch plays for the same: everyone locks in again)
        push(R);
        maybeStart(R);
      } else if (R.phase === "room" && R.table.tick(t)) push(R);
      else if (R.phase === "room" && t - R.touched > SURFING.roomIdleMs) {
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
    const step = 1 / SURFING.driveHz;
    for (; owed >= step; owed -= step) for (const R of [...rooms.values()]) try {
      if (R.phase === "heat" && R.heldAt == null && R.heat?.npcs.length) drive(R, t - (owed - step) * 1000, step);
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ----------------------------------------------------------------------------------------------------
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!bucket(pl, SURFING.opsPerSec)) return m.op === "mv" ? undefined : say(pl, "One thing at a time.");
    const R = pl.room, s = pl.seat;
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    if (R) R.active = clock(); // (its last word from a page: the quietest guest party is the one that makes room)
    switch (m.op) {
      case "mv":
        return R && s && (R.phase === "count" || R.phase === "heat") ? moved(R, s, m) : undefined;
      case "wave":
        return R && s ? rode(R, s, m) : undefined;
      case "new":
        return make(pl, m);
      case "join":
        return enter(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null });
      case "board": {
        pl.board = cleanBoard(m.board);
        if (!R || !s) return;
        if (R.heat?.surfers.has(s.id) && R.phase !== "over") return say(pl, "You're in the water: change your board after the heat.");
        s.board = pl.board;
        return push(R);
      }
      case "ready": {
        if (!R || !s) return;
        const want = Boolean(m.ready);
        // the heat is on: Ready puts you in the water at once, for what's left of it
        if ((R.phase === "count" || R.phase === "heat") && want && !R.heat.surfers.has(s.id)) {
          if (clock() > endAt(R.heat) - 10_000) return say(pl, "This heat is nearly over: you're in the next one.");
          if (!addSurfer(R, s, R.phase === "heat")) return say(pl, "The line-up's full: you're in the next heat.");
          s.ready = clock();
          push(R);
          return toRoom(R, { op: "heat", heat: heatView(R) });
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
        return void R.table.set(m.kind, m.amount, { accounts: seatsOf(R).map((x) => x.account), blocked: pl.blocked }).then((no) => no && say(pl, no)).catch((e) => (log(`surfing: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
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
        if (!R.table.free) return say(pl, "Playing for something, the heat starts when everyone's locked in and ready.");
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
        if (R.host !== s?.id) return say(pl, "The party's host picks the spot, the heat and the NPCs.");
        if (SPOT_IDS.includes(m.spot)) R.spot = m.spot;
        if (HEATS.includes(Number(m.secs))) R.secs = Number(m.secs);
        if (FORMAT_IDS.includes(m.format)) R.format = m.format;
        if (m.npcs !== undefined) R.npcs = clampN(m.npcs, 0, SURFING.max - 1, R.npcs) | 0;
        if (SURFER_LEVEL_IDS.includes(m.level)) R.level = m.level;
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
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, seat: null, watching: false, board: null, closed: false, alive: true, missKey: `surfing:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, ops: { n: SURFING.opsPerSec * 2, at: clock() } };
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
    const mayRead = frameGate(ws, FRAMES.surfing, clock); // (a flood is cut off before anything is read: frames.mjs)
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
        if (!(e instanceof HttpError)) log(`surfing: ${e.stack ?? e.message}`);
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
    cup: { games: ["surfing"], most: () => SURFING.max, ways: () => CUP_WAYS, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The party `account` (or a page's `token`, with its code) has a seat in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const R0 = code ? rooms.get(normCode(code)) : null, h = token ? hash(String(token).slice(0, 64)) : null;
      const mine = (s) => Boolean((h && s.token === h) || (account && s.account === account));
      const R = (h && R0 && seatsOf(R0).some((s) => s.token === h) ? R0 : null) ?? (account ? [...rooms.values()].find((x) => seatsOf(x).some((s) => s.account === account)) : null);
      return R ? { code: R.code, live: isOn(R), away: seatsOf(R).some((s) => mine(s) && !s.pl) } : null;
    },
    save,
    load,
    /** The spots and their boards (each Send ID's best wave and best heat there since a span's start: rank.js SPANS), and your best wave at each. */
    boards(account = 0, span = "all") {
      const mine = account && q ? Object.fromEntries(q.mine.all(account, SPOTS_VERSION).map((r) => [r.spot, r.score])) : {}, from = spanStart(span, clock());
      return { version: SPOTS_VERSION, span, spots: SPOTS.map((c) => ({ ...spotCard(c), board: q ? q.board.all(c.id, SPOTS_VERSION, from) : [], heats: q ? q.heats.all(c.id, SPOTS_VERSION, from) : [], ...(mine[c.id] ? { mine: mine[c.id] } : {}) })) };
    },
    start() {
      load();
      timers = [setInterval(() => tick(), SURFING.tickMs), setInterval(() => driveAll(), 1000 / SURFING.driveHz), setInterval(ping, SURFING.pingMs)];
    },
    stop() {
      if (timers.length) save();
      for (const t of timers) clearInterval(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/surfing: the spots and their boards (best waves and best heats by Send ID). */
export async function surfingRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/surfing") return false;
  if (!m.surfing) fail(503, "Send Surfing isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metasurfing:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.surfing.boards(who.account | 0, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  for (const c of b.spots) {
    c.board = await Promise.all(c.board.map(async (r) => ({ name: await name(r.account), score: r.score, best: r.best })));
    c.heats = await Promise.all(c.heats.map(async (r) => ({ name: await name(r.account), total: r.total, secs: r.secs })));
  }
  sendJson(res, 200, b);
  return true;
}
