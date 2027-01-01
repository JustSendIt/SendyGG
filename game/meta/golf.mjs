/**
 * Send Golf's server half (UNIVERSE.md §4 "Send Golf"), for one chain: rounds on the course
 * (public/js/golf/course.js), every shot played here with the ball's own physics (public/js/golf/physics.js) from the
 * swing a page sends (club, aim, the meter's power and accuracy, shape, spin). A page never says where a ball went,
 * how many strokes a hole took or which hole is next: the server plays it, counts it and keeps the order, so the
 * leaderboard's rounds are real.
 *
 * - A round: a secret token (only its hash is kept), its bag (14 clubs at most), its caddy (one of the NPCs), a wind for
 *   each hole (gusting a little shot to shot), the hole, the strokes on it, the scores so far. A hole picked up at 10.
 * - Parties (groups): up to 8 players on up to 4 sides; past four, players pair up into teams of two that share one ball
 *   and one score and take turns swinging it (alternate shot), the server saying whose swing it is. A team's round is on
 *   no leaderboard (it's nobody's own round). They meet in the party's room first, and it starts when everyone in the
 *   room (seen in the last 30 s) has said they're ready; no swing before that. Nobody holds the room up for long:
 *   once you've been ready 45 s (and nobody new has come in), you may start without the rest, who stay in the room
 *   till they're ready and then tee off after you. Then the one farthest from the pin plays first (level on the tee,
 *   any of them), and nobody tees off on the next hole until the party has holed out. Nobody waits on anyone for long:
 *   when nobody has swung for 45 s, whoever is up is passed over (a team's swing too: either partner may take it), and
 *   anyone whose page has gone (not seen for 30 s, no swing for 2 minutes) is left out; whoever the party went on
 *   without plays their own way round and holds nobody up, as does anyone who teed off after it.
 * - Anyone may join a party with its code until it has finished (eight at most): once it has teed off, they tee off at
 *   once on the 1st and play along. Anyone who left a party (or whose page did) comes back to their own round where
 *   they left off: with its token from that page, or, a Send ID, from any page. Everyone sees everyone's ball and last
 *   shot.
 * - A round is 18 holes or the front 9 (a party plays its starter's choice); a party's standings are kept as it plays
 *   (to par, then strokes) and its winner named once everyone in it has finished.
 * - The leaderboard: each Send ID's best full 18 (fewest strokes; a tie goes to the round finished first). Guests play the
 *   same rounds but post no score; nine-hole rounds aren't on it.
 *
 * - A Send Tournaments round (cupgame.mjs) is three holes, everyone on their own ball at their own pace (nobody waits a
 *   turn, eight sides at most), starting for all of them at once. Its computer golfers swing for real, a swing at a time,
 *   by the caddy's read and as true as their level. A hole not finished when time's up counts GOLF.maxStrokes.
 *
 * Tables (PRIVACY.md): golf_rounds, golf_shots.
 */
import { createHash, randomBytes } from "node:crypto";
import { HttpError, MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";
import { CODE_MISSES_TEXT } from "./codemiss.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode, readCode } from "../public/js/partycode.js";
import { COURSE_VERSION, buildCourse } from "../public/js/golf/course.js";
import { BAG_MAX, CLUB, DEFAULT_BAG, caddyRead, playShot } from "../public/js/golf/physics.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { CUPGAME, NOT_YOURS, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupRank, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { createShelf, shiftTimes } from "./keep.mjs";

export const GOLF_SCHEMA = `
-- a round: its token's hash, who (0 a guest), the group's code, the caddy, the bag and the course version; where it
-- stands (the hole, the strokes on it, the ball) and its scores (JSON, one a finished hole); state 0 playing, 1 done, 2 left;
-- in a party: ready in its room, last seen there, and go (when the party started; a solo round starts at once)
CREATE TABLE IF NOT EXISTS golf_rounds (id INTEGER PRIMARY KEY, token TEXT NOT NULL, account INTEGER NOT NULL, name TEXT NOT NULL, grp TEXT, caddy TEXT NOT NULL, bag TEXT NOT NULL, version INTEGER NOT NULL, hole INTEGER NOT NULL, strokes INTEGER NOT NULL, scores TEXT NOT NULL, ball TEXT NOT NULL, winds TEXT NOT NULL, state INTEGER NOT NULL, total INTEGER, started INTEGER NOT NULL, updated INTEGER NOT NULL, ended INTEGER, ready INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, go INTEGER NOT NULL DEFAULT 0, holes INTEGER NOT NULL DEFAULT 18, team INTEGER, last_by INTEGER);
-- team: a partner's seat on another's round (that round's id: it plays that ball); last_by: who of a team swung last
CREATE INDEX IF NOT EXISTS golf_rounds_board ON golf_rounds(state, total, ended);
CREATE INDEX IF NOT EXISTS golf_rounds_grp ON golf_rounds(grp, state);
-- a party its host has locked (nobody new joins it): its code, and when
CREATE TABLE IF NOT EXISTS golf_locks (grp TEXT PRIMARY KEY, at INTEGER NOT NULL);
-- every shot: the swing sent, where from and where to, the lie it found, a penalty
CREATE TABLE IF NOT EXISTS golf_shots (round INTEGER NOT NULL, hole INTEGER NOT NULL, n INTEGER NOT NULL, club TEXT NOT NULL, input TEXT NOT NULL, fromp TEXT NOT NULL, top TEXT NOT NULL, lie TEXT NOT NULL, penalty INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS golf_shots_round ON golf_shots(round);
`;
export const GOLF = { stakeGoneMs: 10 * MIN, stakePowerMs: 330 * MIN, stakeChainMs: 110 * MIN, // (a stake's: gone this long is out of it; how long it has)
  maxStrokes: 10, shotGapMs: 1200, groupMax: 8, sidesMax: 4, turnIdleMs: 45_000, groupIdleMs: 120_000, roomSeenMs: 30_000, anywayMs: 45_000, roundsPerDay: 30, windMax: 7.5, aimEveryMs: 1000, aimFreshMs: 8000,
  cupHoles: [3, 9, 18], cupMs: 2 * MIN, cupHoleMs: 4 * MIN, cupGoneMs: 90_000 }; // (a tournament's round: how many holes it can have, how long it may take and more for each hole, gone this long the others don't wait)
// a computer golfer in a tournament: how far off, about, its line (radians), its pace and its strike (the meter's -3 to 3) are, and the wait between its swings (s)
// (over the three holes, par 12: about 15, 13 and 12)
const GOLFERS = { easy: [0.075, 0.16, 1.4, 9, 15], normal: [0.032, 0.065, 0.6, 8, 13], hard: [0.01, 0.025, 0.2, 7, 11] };
// rooms came after the first rounds: a table from before them gets the columns (a round already there counts as started)
const LATER = ["ALTER TABLE golf_rounds ADD COLUMN ready INTEGER NOT NULL DEFAULT 0", "ALTER TABLE golf_rounds ADD COLUMN seen INTEGER NOT NULL DEFAULT 0", "ALTER TABLE golf_rounds ADD COLUMN go INTEGER NOT NULL DEFAULT 1", "ALTER TABLE golf_rounds ADD COLUMN holes INTEGER NOT NULL DEFAULT 18", "ALTER TABLE golf_rounds ADD COLUMN team INTEGER", "ALTER TABLE golf_rounds ADD COLUMN last_by INTEGER"];
const hash = (t) => createHash("sha256").update(String(t)).digest("hex");
/** How long a code newGroup() gave out waits for its party to be started (the page starts it at once). */
const ISSUED_MS = 10 * MIN;
/** A party's code from before codes grew to six letters: its rows are still in golf_rounds, so it is still read. */
const OLD_CODE = /^[A-Z]{4}$/;
/** A typed code as this module keeps it: six letters (partycode.js), or an old party's four; anything else is a 400. */
function codeOf(v) {
  const g = readCode(v);
  if (!isCode(g) && !OLD_CODE.test(g)) fail(400, CODE_WORDS);
  return g;
}

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [{ id: "holes", name: "Holes", amount: true, std: String(GOLF.cupHoles[0]), options: GOLF.cupHoles.map((n) => ({ id: String(n), name: String(n), say: `${n} holes` })) }];

/** @param o.caddies the NPCs a round may take as its caddy: [{ id, name }] */
export function createGolf({ db, clock = Date.now, random = Math.random, caddies = [], codeTaken = () => false, score = () => 0, stakes = null, log = () => {}, cups = null } = {}) {
  db.exec(GOLF_SCHEMA);
  for (const sql of LATER) {
    try {
      db.exec(sql);
    } catch {} // there already
  }
  const C = buildCourse();
  const issued = new Map(); // code -> when newGroup() gave it out (a new party is started with one of these, once)
  const q = {
    add: db.prepare("INSERT INTO golf_rounds (token, account, name, grp, caddy, bag, version, hole, strokes, scores, ball, winds, state, started, updated, seen, go, holes, team) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, '[]', ?, ?, 0, ?, ?, ?, ?, ?, ?)"),
    partner: db.prepare("SELECT * FROM golf_rounds WHERE team = ? AND state != 2 ORDER BY id LIMIT 1"),
    setTeam: db.prepare("UPDATE golf_rounds SET team = ? WHERE id = ?"),
    lastBy: db.prepare("UPDATE golf_rounds SET last_by = ? WHERE id = ?"),
    seatEnd: db.prepare("UPDATE golf_rounds SET state = ?, updated = ?, ended = ? WHERE team = ? AND state = 0"),
    takeOver: db.prepare("UPDATE golf_rounds SET team = NULL, hole = ?, strokes = ?, scores = ?, ball = ?, winds = ?, holes = ?, go = ?, updated = ?, last_by = NULL WHERE id = ?"),
    room: db.prepare("UPDATE golf_rounds SET seen = ?, ready = ? WHERE id = ?"),
    seen: db.prepare("UPDATE golf_rounds SET seen = ? WHERE id = ?"),
    unready: db.prepare("UPDATE golf_rounds SET ready = 0 WHERE grp = ? AND go = 0"),
    go: db.prepare("UPDATE golf_rounds SET go = ?, updated = ? WHERE grp = ? AND state = 0"),
    goOne: db.prepare("UPDATE golf_rounds SET go = ?, updated = ? WHERE id = ?"),
    back: db.prepare("UPDATE golf_rounds SET state = 0, ended = NULL, seen = ?, go = ? WHERE id = ?"),
    token: db.prepare("UPDATE golf_rounds SET token = ? WHERE id = ?"),
    get: db.prepare("SELECT * FROM golf_rounds WHERE id = ?"),
    save: db.prepare("UPDATE golf_rounds SET hole = ?, strokes = ?, scores = ?, ball = ?, state = ?, total = ?, updated = ?, ended = ? WHERE id = ?"),
    shot: db.prepare("INSERT INTO golf_shots (round, hole, n, club, input, fromp, top, lie, penalty, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
    group: db.prepare("SELECT * FROM golf_rounds WHERE grp = ? AND state = 0 ORDER BY id"),
    groupAll: db.prepare("SELECT * FROM golf_rounds WHERE grp = ? ORDER BY id"),
    locked: db.prepare("SELECT at FROM golf_locks WHERE grp = ?"),
    lock: db.prepare("INSERT INTO golf_locks (grp, at) VALUES (?, ?) ON CONFLICT(grp) DO UPDATE SET at = excluded.at"),
    unlock: db.prepare("DELETE FROM golf_locks WHERE grp = ?"),
    oldLocks: db.prepare("DELETE FROM golf_locks WHERE at < ?"),
    last: db.prepare("SELECT hole, n, club, fromp, top, lie, penalty, at FROM golf_shots WHERE round = ? ORDER BY rowid DESC LIMIT 1"),
    today: db.prepare("SELECT COUNT(*) AS n FROM golf_rounds WHERE account = ? AND started > ?"),
    // each Send ID's best full 18 since a span's start (rank.js SPANS), a tie to the round finished first: the best
    // round's own end (not the account's earliest of any round), by window (one row each)
    board: db.prepare("SELECT account, name, best, ended, rounds FROM (SELECT account, name, total AS best, ended, COUNT(*) OVER (PARTITION BY account) AS rounds, ROW_NUMBER() OVER (PARTITION BY account ORDER BY total, ended, id) AS k FROM golf_rounds r WHERE state = 1 AND account > 0 AND version = ? AND holes = 18 AND team IS NULL AND ended >= ? AND NOT EXISTS (SELECT 1 FROM golf_rounds p WHERE p.team = r.id)) WHERE k = 1 ORDER BY best, ended LIMIT 25"),
    best: db.prepare("SELECT MIN(total) AS best, COUNT(*) AS rounds FROM golf_rounds WHERE state = 1 AND account = ? AND version = ? AND holes = 18 AND team IS NULL AND NOT EXISTS (SELECT 1 FROM golf_rounds p WHERE p.team = golf_rounds.id)"),
  };
  const caddyIds = new Set(caddies.map((c) => c.id));
  // --- what a party plays for (stakes.mjs): a table a party, made when its host first picks something ---------------------
  const desk = stakes ?? createStakes({ db, clock, log });
  const tables = new Map(); // a party's code → its table
  const paid = new Map(); // ...and what its stake came to, once it's over (the results screen's)
  const tableOf = (grp) => (grp ? tables.get(grp) ?? null : null);
  function tableFor(grp) {
    if (!tables.has(grp)) tables.set(grp, desk.table({ code: grp, game: "golf", seats: () => GOLF.groupMax, reset: () => q.unready.run(grp), live: () => tables.has(grp) }));
    return tables.get(grp);
  }
  const dropTable = (grp, how) => (tables.get(grp)?.drop(how), tables.delete(grp));
  /**
   * Is a party's stake decided? The fewest strokes of those who locked in, once every one of them has finished; one who
   * quit, or hasn't been seen for GOLF.stakeGoneMs, has forfeited (one side left: it's theirs); past the time a stake has, the
   * best of those who finished. Nobody: everyone's own back.
   */
  function judge(grp) {
    const T = tableOf(grp), P = T?.playing, t = clock();
    if (!P) return;
    const rows = q.groupAll.all(grp);
    const on = [];
    for (const { account } of P.stakers) {
      const r = rows.filter((x) => x.account === account).at(-1), lead = r?.team ? rows.find((x) => x.id === r.team) : r;
      if (!r || r.state === 2 || lead?.state === 2) continue;
      if (lead.state === 0 && t - Math.max(r.seen, r.updated, lead.updated) > GOLF.stakeGoneMs) continue;
      on.push({ account, side: lead.id, done: lead.state === 1, strokes: JSON.parse(lead.scores).reduce((a, v) => a + v, 0) });
    }
    const late = t - P.at > (P.kind === "power" ? GOLF.stakePowerMs : GOLF.stakeChainMs);
    const sides = new Set(on.map((x) => x.side)), done = on.filter((x) => x.done);
    let won = null;
    if (!on.length) won = [];
    else if (sides.size === 1 && on.length < P.stakers.length) won = on;
    else if (done.length === on.length || late) won = done.filter((x) => x.strokes === Math.min(...done.map((d) => d.strokes)));
    if (!won) return;
    const msg = T.finish(won.map((x) => x.account), (m) => paid.set(grp, m));
    paid.set(grp, msg);
    for (const k of [...paid.keys()].slice(0, Math.max(0, paid.size - 500))) paid.delete(k);
    tables.delete(grp);
  }
  function cupsTick(t = clock()) {
    for (const R of [...cupRounds.values()]) try {
      cupTick(R, t);
    } catch (e) {
      log(`golf: tournament round ${R.code} ended: ${e.stack ?? e.message}`);
      dropCup(R);
    }
  }
  /** Every table: its lock window, its party gone, its stake decided. */
  function tick() {
    for (const [grp, T] of [...tables]) {
      if (T.playing) judge(grp);
      else if (!T.tick() && !q.group.all(grp).length) dropTable(grp, "the party emptied");
    }
  }
  let timer = null, cupTimer = null;

  /* ---------- a tournament's round (cupgame.mjs) ---------- */
  const cupRounds = new Map(); // the party's code → R { code, level, on, until, overAt, next: { a computer golfer's round: its next swing }, cup }
  const shelf = createShelf({ db, game: "golf", clock, log });
  const keepCups = () => shelf.save([...cupRounds.values()].map((R) => ({ code: R.code, state: { R } })));
  function openCup({ key, seats, level, way }) {
    const t = clock(), { code } = newGroup(), holes = Number(cupWay(CUP_WAYS, way, seats, random).holes);
    issued.delete(code);
    const R = { code, holes, level: GOLFERS[level] ? level : "normal", on: false, until: 0, overAt: 0, next: {}, cup: cupOf({ key, seats }, t) };
    cupRounds.set(code, R);
    const ids = [...caddyIds];
    for (const s of cupNpcs(R)) {
      const { id } = addRound({ account: 0, name: s.name }, { grp: code, caddy: ids[Math.floor(random() * ids.length)] ?? "sendy", bag: DEFAULT_BAG, holes, go: 0 });
      R.cup.who[id] = s.seat;
      R.next[id] = 0;
    }
    keepCups();
    return code;
  }
  /** One of the tournament's own, on the 1st tee: a new round, or theirs back (their pass is their way back to it). */
  function startCup(R, who, o, g) {
    if (cupNo(R, who)) fail(403, NOT_YOURS);
    const mine = g.find((r) => R.cup.who[r.id] === who.cup.seat), t = clock();
    if (mine) return rejoin(mine, g, null);
    const bag = [...new Set(Array.isArray(o.bag) ? o.bag.map(String) : DEFAULT_BAG)].filter((c) => CLUB.has(c)).slice(0, BAG_MAX);
    const r = addRound(who, { grp: R.code, caddy: caddyIds.has(o.caddy) ? o.caddy : [...caddyIds][0] ?? "sendy", bag: bag.length ? bag : DEFAULT_BAG, holes: R.holes ?? GOLF.cupHoles[0], go: R.on ? t : 0 });
    cupIn(R, r.id, who);
    keepCups();
    return r;
  }
  function cupTick(R, t) {
    if (R.overAt) return t - R.overAt > CUPGAME.afterMs ? dropCup(R) : undefined;
    const rows = q.groupAll.all(R.code), people = rows.filter((r) => !(r.id in R.next));
    if (!R.on) {
      const here = people.filter((r) => r.state === 0 && t - r.seen < 10_000).length;
      if (cupEmpty(R, here, t)) return cupOver(R, [], cups), dropCup(R);
      if (!cupReady(R, here, t)) return;
      const ms = GOLF.cupMs + (R.holes ?? GOLF.cupHoles[0]) * GOLF.cupHoleMs;
      Object.assign(R, { on: true, until: t + ms });
      q.go.run(t, t, R.code);
      cupOn(R, ms, cups, t);
      for (const id of Object.keys(R.next)) R.next[id] = t + (4 + random() * 8) * 1000;
      return keepCups();
    }
    const late = t >= R.until, playing = people.some((r) => r.state === 0 && t - Math.max(r.seen, r.updated) < GOLF.cupGoneMs);
    // (the people are done: the computer golfers play in, a few swings at a time)
    for (const r of rows) if (r.id in R.next) for (let k = 0; k < (playing ? 1 : 3) && (!playing || t >= R.next[r.id]); k++) {
      const now = q.get.get(r.id), [, , , a, b] = GOLFERS[R.level];
      if (now.state !== 0) break;
      play(now, null, npcSwing(now, R.level), t);
      R.next[r.id] = t + (a + random() * (b - a)) * 1000;
    }
    const after = q.groupAll.all(R.code);
    if (!late && (playing || after.some((r) => r.id in R.next && r.state === 0))) return;
    // fewest strokes; one who left has no place; a hole not finished is a full GOLF.maxStrokes
    const list = after.map((r) => { const s = JSON.parse(r.scores); return { seat: cupSeatOf(R, r.id), out: r.state === 2, strokes: s.reduce((x, v) => x + v, 0) + (r.holes - s.length) * GOLF.maxStrokes }; });
    for (const r of after) if (r.state === 0) q.save.run(r.hole, r.strokes, r.scores, r.ball, 2, null, t, t, r.id);
    R.overAt = t;
    cupOver(R, cupRank(list, (a, b) => a.strokes - b.strokes), cups);
    keepCups();
  }
  function dropCup(R) {
    const t = clock();
    for (const r of q.group.all(R.code)) q.save.run(r.hole, r.strokes, r.scores, r.ball, 2, null, t, t, r.id);
    cupRounds.delete(R.code);
    keepCups();
  }
  /** A computer golfer's swing: the caddy's club and line, off by as much as its level is. */
  function npcSwing(r, level) {
    const [line, pace, strike] = GOLFERS[level], ball = JSON.parse(r.ball), wind = JSON.parse(r.winds)[r.hole], hole = C.holes[r.hole], pin = hole.pin;
    const off = () => random() + random() + random() - 1.5; // (about a bell: ±1.5, most of it within ±0.5)
    const read = caddyRead(C, hole, ball, JSON.parse(r.bag), wind);
    if (read.club === "P") {
      // a few looks at it: where a putt that way at that pace stops, and as much the other way (a foot past the cup is right)
      let aim = read.aim, d = read.dist + 0.3;
      const ux = Math.sin(aim), uz = Math.cos(aim), want = read.dist + 0.3;
      for (let k = 0; k < 3; k++) {
        const rest = playShot(C, { ...ball }, { club: "P", aim, power: Math.sqrt(Math.max(0.05, d) / 32), acc: 0 }, null, wind, () => 0.5).rest;
        const x = rest.x - ball.x, z = rest.z - ball.z, along = x * ux + z * uz, across = x * uz - z * ux;
        aim -= Math.atan2(across, Math.max(0.3, along)) * 0.9;
        d = Math.max(0.1, Math.min(38, d * Math.max(0.5, Math.min(2, want / Math.max(0.1, along)))));
      }
      return { club: "P", aim: aim + off() * line * 0.5, power: Math.min(1.1, Math.sqrt(d / 32) * (1 + off() * pace * 0.8)), acc: off() * strike * 0.6 };
    }
    const c = CLUB.get(read.club), far = (c.carry + c.total) / 2;
    return { club: c.id, aim: read.aim + off() * line, power: Math.max(0.12, Math.min(1.05, (read.plays / far) * (1 + off() * pace))), acc: off() * strike };
  }
  const teeBall = (h) => ({ x: C.holes[h].tee.x, z: C.holes[h].tee.z, lie: "tee" });
  /** Who of a team swings next: the one who didn't last (the round's own player first); null (either) once nobody has
   *  swung for turnIdleMs, so a partner who went quiet holds nobody up. */
  const nextOf = (lead, seat) => (clock() - lead.updated >= GOLF.turnIdleMs ? null : lead.last_by === lead.id ? seat.id : lead.id);
  const view = (r) => {
    if (r.team) {
      const lead = q.get.get(r.team), v = base(lead);
      return { ...v, id: r.id, name: r.name, account: r.account, ready: Boolean(r.ready), here: clock() - r.seen < GOLF.roomSeenMs, state: r.state === 2 ? 2 : lead.state, lead: lead.id, partner: { id: lead.id, name: lead.name }, next: r.state === 0 ? nextOf(lead, r) : lead.id, label: `${lead.name} & ${r.name}` };
    }
    const v = base(r), p = q.partner.get(r.id);
    return { ...v, partner: p ? { id: p.id, name: p.name } : null, next: p ? nextOf(r, p) : null, label: p ? `${r.name} & ${p.name}` : r.name };
  };
  const base = (r) => {
    const scores = JSON.parse(r.scores), ball = JSON.parse(r.ball), winds = JSON.parse(r.winds);
    return { id: r.id, name: r.name, account: r.account, grp: r.grp, caddy: r.caddy, bag: JSON.parse(r.bag), hole: r.hole, strokes: r.strokes, scores, ball, wind: winds[Math.min(17, r.hole)], state: r.state, total: r.total, par: scores.reduce((s, v, k) => s + v - C.holes[k].par, 0), ready: Boolean(r.ready), go: r.go > 0, here: clock() - r.seen < GOLF.roomSeenMs, holes: r.holes };
  };
  function load(id, token) {
    const r = q.get.get(Number(id) | 0);
    if (!r || r.token !== hash(token)) fail(404, "no such round");
    return r;
  }

  function start(who, o = {}) {
    const t = clock();
    let grp = null, holes = Number(o.holes) === 9 ? 9 : 18, team = null, go = t, g = [];
    if (o.group) {
      grp = codeOf(o.group);
      g = q.groupAll.all(grp);
      // a new party's code is one newGroup() just gave out (used once); any other code is a party to join, so that
      // "start" with a guessed code is a guess like any other (the route counts the misses: codemiss.mjs)
      const cupR = cupRounds.get(grp);
      if (cupR) return startCup(cupR, who, o, g);
      const made = !o.join && !g.length && t - (issued.get(grp) ?? -Infinity) <= ISSUED_MS;
      issued.delete(grp);
      if (!made && !g.length) fail(404, isCode(grp) ? `no party has the code ${grp}: check the letters, or start your own` : CODE_WORDS);
      if (!made) o = { ...o, join: true };
      // yours already (you left it, or your page did): you pick up where you left off
      const kept = o.join && o.round ? g.find((r) => r.id === (Number(o.round) | 0) && r.token === hash(String(o.token ?? ""))) : null;
      const mine = kept ?? (o.join && who.account ? g.filter((r) => r.account === who.account).at(-1) : null);
      // its host locked it: nobody new joins. One of its own comes back to their round; one who quit it is new again
      const shut = !made && isLocked(grp);
      if (mine && !(shut && mine.state === 2)) return rejoin(mine, g, kept ? String(o.token) : null);
      if (shut) fail(409, PARTY_LOCKED, { locked: true });
      if (!who.account && tableOf(grp) && !tableOf(grp).free) fail(403, `Party ${grp} plays for a stake: sign up (free) to join it, or start a party of your own.`);
    }
    if (who.account && q.today.get(who.account, t - 24 * 60 * MIN).n >= GOLF.roundsPerDay) fail(429, "that's enough rounds for one day");
    const bag = [...new Set(Array.isArray(o.bag) ? o.bag.map(String) : DEFAULT_BAG)].filter((c) => CLUB.has(c));
    if (!bag.length || bag.length > BAG_MAX) fail(400, `a bag holds 1 to ${BAG_MAX} clubs`);
    const caddy = caddyIds.size ? (caddyIds.has(o.caddy) ? o.caddy : fail(400, "pick a caddy from the NPCs")) : String(o.caddy ?? "sendy").slice(0, 24);
    if (grp) {
      const on = g.filter((r) => r.state !== 2), sides = on.filter((r) => !r.team), started = g.some((r) => r.go > 0);
      if (started && on.length && on.every((r) => r.state === 1)) fail(409, `party ${grp} has finished its round: start your own`);
      if (on.length >= GOLF.groupMax) fail(409, `party ${grp} is full (eight to a party)`);
      if (g.length) holes = g[0].holes; // the party plays its starter's choice
      // four sides already: you're teamed with one that has no partner yet (you take turns with its ball)
      if (sides.length >= GOLF.sidesMax) team = sides.find((x) => !on.some((p) => p.team === x.id))?.id ?? fail(409, `party ${grp} is full`);
      go = started ? t : 0; // it has teed off: you tee off now, on the 1st, and play along (holding nobody up)
    }
    return addRound(who, { grp, caddy, bag, holes, go, team });
  }
  function addRound(who, { grp = null, caddy, bag, holes, go, team = null }) {
    const t = clock();
    // a wind for each hole: up to 7.5 m/s, any way
    const winds = C.holes.map(() => {
      const s = random() * GOLF.windMax * (0.4 + 0.6 * random()), a = random() * Math.PI * 2;
      return { x: Math.round(Math.sin(a) * s * 10) / 10, z: Math.round(Math.cos(a) * s * 10) / 10 };
    });
    const token = randomBytes(16).toString("hex");
    const name = String(who.name ?? (who.account ? `Send ID #${who.account}` : "Guest")).slice(0, 32);
    const id = Number(q.add.run(hash(token), who.account | 0, name, grp, caddy, JSON.stringify(bag), COURSE_VERSION, JSON.stringify(teeBall(0)), JSON.stringify(winds), t, t, t, go, holes, team).lastInsertRowid);
    return { id, token, ...view(q.get.get(id)) };
  }
  /** Back in a party you were in (`g`, all its rounds), on your own round where you left it: your old page's token
   *  when you have it, else (a Send ID on another page) a new one, which ends the old page's hold on it. */
  function rejoin(r, g, token) {
    const t = clock();
    if (r.state === 1) fail(409, `you've finished your round in party ${r.grp}`);
    let lead = r.team ? q.get.get(r.team) : null;
    if (lead?.state === 1) fail(409, `your team has finished its round in party ${r.grp}`);
    if (r.state === 2 && g.filter((m) => m.state !== 2).length >= GOLF.groupMax) fail(409, `party ${r.grp} is full (eight to a party)`);
    // your partner left with the ball, or found another partner while you were gone: you play on with the ball as it is
    const other = lead && q.partner.get(lead.id);
    if (lead && (lead.state === 2 || (other && other.id !== r.id))) q.takeOver.run(lead.hole, lead.strokes, lead.scores, lead.ball, lead.winds, lead.holes, lead.go, t, r.id), (lead = null);
    const now = q.get.get(r.id), started = g.some((m) => m.go > 0);
    q.back.run(t, started && !now.go ? t : now.go, r.id); // the party teed off while you were out of its room: you tee off now
    const tok = token ?? randomBytes(16).toString("hex");
    if (!token) q.token.run(hash(tok), r.id);
    return { id: r.id, token: tok, back: true, ...view(q.get.get(r.id)) };
  }
  /** A party's order (as `self` sees it: they're always in it): the hole it's on (the lowest any member still there is
   *  on), who's away there (the farthest from the pin and anyone level with them; all on the tee: any of them), and
   *  whether it has gone quiet (nobody has swung for turnIdleMs: then nobody is held to the order, and whoever has
   *  holed out may tee off on the next). Still there: their page asked in the last roomSeenMs, or they swung in the last
   *  groupIdleMs. Behind: one the party went on without (someone has teed off on a later hole than theirs), or one who
   *  teed off after it did while it's on a later hole, who plays their own way round and is in nobody's order. Not in
   *  it at all: anyone still in the room (not teed off). */
  function order(grp, self = null) {
    const t = clock(), all = q.group.all(grp), live = all.filter((m) => !m.team && m.go > 0 && (m.id === self?.id || t - m.seen < GOLF.roomSeenMs || t - m.updated < GOLF.groupIdleMs));
    const teed = Math.min(...all.filter((m) => m.go > 0).map((m) => m.go)); // when the party teed off
    const behind = new Set(live.filter((m) => live.some((o) => o.hole > m.hole + 1 || (o.hole > m.hole && (o.strokes > 0 || m.go > teed)))).map((m) => m.id));
    const mates = live.filter((m) => !behind.has(m.id));
    if (!mates.length) return { hole: null, away: null, first: null, behind, quiet: false };
    const hole = Math.min(...mates.map((m) => m.hole)), pin = C.holes[hole].pin;
    const on = mates.filter((m) => m.hole === hole).map((m) => ({ m, d: Math.hypot(JSON.parse(m.ball).x - pin.x, JSON.parse(m.ball).z - pin.z) })).sort((a, b) => b.d - a.d);
    const first = on[0], quiet = t - Math.max(...mates.map((m) => m.updated)) >= GOLF.turnIdleMs;
    const away = first && !quiet ? on.filter((o) => first.d - o.d < 0.5).map((o) => o.m) : null;
    return { hole, away: away?.map((m) => m.id) ?? null, names: away?.map(sideName) ?? [], first: first?.m ?? null, behind, quiet };
  }
  const sideName = (r) => { const p = q.partner.get(r.id); return p ? `${r.name} & ${p.name}` : r.name; };
  /** Whether a party's member (a side: a round, never a partner's seat) may play now: not while the party is still on
   *  the last hole, not while another is away; always, once the party went on without them or has gone quiet. */
  function groupTurn(r) {
    if (!r.grp || cupRounds.has(r.grp)) return null; // (a tournament's: each at their own pace)
    const o = order(r.grp, r);
    if (o.behind.has(r.id) || o.quiet) return null;
    if (r.hole > o.hole) return { wait: true, hole: o.hole };
    if (o.away && !o.away.includes(r.id)) return { turn: o.names.join(" or "), many: o.names.length > 1 };
    return null;
  }
  const lastShot = (id) => {
    const s = q.last.get(id);
    return s ? { hole: s.hole, n: s.n, club: s.club, from: JSON.parse(s.fromp), to: JSON.parse(s.top), lie: s.lie, penalty: s.penalty, at: s.at } : null;
  };
  /** The swing being lined up, as the side whose swing it is says it (club, aim, shape): what the rest of the party watch
   *  before the shot (their page's aim line and landing ring). Only shows; the shot itself is still played here, from
   *  its swing. Taken at most once per aimEveryMs per side, kept aimFreshMs, gone with the swing. */
  const aims = new Map(); // side id → { club, aim, shape, by, at }
  function lineUp(me, side, a) {
    if (!a || typeof a !== "object" || side.state !== 0 || !side.go || groupTurn(side)) return;
    const mate = me.team ? me : q.partner.get(side.id); // (teamed: the one who swings this one, as shot() judges it)
    if (mate && mate.state === 0) {
      const next = nextOf(side, mate);
      if (next != null && next !== me.id) return;
    }
    const t = clock(), was = aims.get(side.id);
    if (was && t - was.at < GOLF.aimEveryMs) return;
    const club = String(a.club ?? ""), aim = Number(a.aim), shape = Number(a.shape ?? 0);
    if (!JSON.parse(side.bag).includes(club) || !Number.isFinite(aim) || !Number.isFinite(shape)) return;
    aims.set(side.id, { club, aim: Math.round(Math.max(-Math.PI * 4, Math.min(Math.PI * 4, aim)) * 1000) / 1000, shape: Math.max(-1, Math.min(1, Math.round(shape * 10) / 10)), by: me.name, at: t });
  }
  const aimOf = (r) => {
    const a = aims.get(r.id);
    return a && r.state === 0 && clock() - a.at < GOLF.aimFreshMs ? { club: a.club, aim: a.aim, shape: a.shape, by: a.by } : null;
  };
  function shot(id, token, s) {
    let r = load(id, token), seat = null;
    if (r.team) (seat = r), (r = q.get.get(r.team));
    aims.delete(r.id);
    if (seat?.state === 2) fail(409, "you've left this party");
    const mate = seat ?? q.partner.get(r.id), mover = seat?.id ?? r.id;
    if (mate && mate.state === 0 && r.state === 0) {
      const next = nextOf(r, mate);
      if (next != null && next !== mover) fail(409, `${next === r.id ? r.name : mate.name} swings this one: you take turns`);
    }
    if (r.state !== 0) fail(409, "this round is over");
    if (clock() - r.updated < GOLF.shotGapMs && r.strokes + r.hole > 0) fail(429, "one swing at a time");
    return play(r, seat, s);
  }
  /** The ball of round `r` is hit: `s` the swing, `seat` the partner who took it. */
  function play(r, seat, s, t = clock()) {
    const mover = seat?.id ?? r.id;
    if (r.version !== COURSE_VERSION) fail(409, "the course has changed since this round began");
    const bag = JSON.parse(r.bag), club = String(s?.club ?? "");
    if (!bag.includes(club)) fail(400, "that club isn't in your bag");
    const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fail(400, "a swing is numbers"));
    const input = { club, aim: num(s.aim, -Math.PI * 4, Math.PI * 4), power: num(s.power, 0, 1.1), acc: num(s.acc, -3, 3), shape: num(s.shape ?? 0, -1, 1), spin: num(s.spin ?? 0, -1, 1) };
    if (!r.go) fail(409, q.group.all(r.grp).some((m) => m.go > 0) ? "you haven't teed off: tap Ready in your party's room" : "your party hasn't started: it does when everyone in its room is ready");
    const g = groupTurn(r);
    if (g?.wait) fail(409, "your party is still on the last hole");
    if (g?.turn) fail(409, `${g.turn} ${g.many ? "are" : "is"} away: they play first`);
    const ball = JSON.parse(r.ball), hole = C.holes[r.hole], winds = JSON.parse(r.winds);
    // the hole's wind, gusting a little
    const w0 = winds[r.hole], gust = 0.85 + random() * 0.3, turn = (random() - 0.5) * 0.35, cw = Math.cos(turn), sw = Math.sin(turn);
    const wind = { x: (w0.x * cw + w0.z * sw) * gust, z: (-w0.x * sw + w0.z * cw) * gust };
    const res = playShot(C, ball, input, hole.pin, wind, random);
    let strokes = r.strokes + 1 + res.penalty, next = { x: res.rest.x, z: res.rest.z, lie: res.lie };
    if (res.drop) next = res.drop.replay ? { ...ball } : { x: res.drop.x, z: res.drop.z, lie: res.drop.lie };
    q.shot.run(r.id, r.hole, strokes, club, JSON.stringify(input), JSON.stringify([ball.x, ball.z]), JSON.stringify([res.rest.x, res.rest.z]), res.lie, res.penalty, t);
    const scores = JSON.parse(r.scores);
    let h = r.hole, state = 0, total = null, ended = null, picked = false;
    if (res.holed || strokes >= GOLF.maxStrokes) {
      picked = !res.holed;
      scores.push(Math.min(strokes, GOLF.maxStrokes));
      h++;
      strokes = 0;
      if (h >= r.holes) (state = 1), (total = scores.reduce((a, v) => a + v, 0)), (ended = t), (h = r.holes - 1), (next = null);
      else next = teeBall(h);
    }
    q.save.run(h, strokes, JSON.stringify(scores), JSON.stringify(next ?? ball), state, total, t, ended, r.id);
    q.lastBy.run(mover, r.id);
    let uxp = 0;
    if (state === 1) {
      // a finished round: Universe XP toward the level for each Send ID that played it, a team's two (xp.mjs SCORE_XP),
      // capped a day; the answer carries what the swinger's own Send ID got
      for (const who of [r, q.partner.get(r.id)]) {
        if (!(who?.account > 0)) continue;
        const paid = score(who.account, "golfRound", t);
        if (who.id === (seat ?? r).id) uxp = paid;
      }
    }
    if (state === 1) q.seatEnd.run(1, t, t, r.id);
    if (state === 1) judge(r.grp);
    const after = { ...view(q.get.get(seat?.id ?? r.id)), ...(uxp ? { uxp } : {}) };
    return { shot: { ...res, wind: { x: Math.round(wind.x * 10) / 10, z: Math.round(wind.z * 10) / 10 }, picked, hole: r.hole }, round: after };
  }
  function quit(id, token) {
    const r = load(id, token), t = clock();
    if (r.state !== 0) return { ok: true };
    const T = tableOf(r.grp), hosts = T?.pot && hostOf(q.groupAll.all(r.grp)) === r.id;
    const p = r.team ? null : q.partner.get(r.id);
    if (p) q.takeOver.run(r.hole, r.strokes, r.scores, r.ball, r.winds, r.holes, r.go, t, p.id); // the partner plays on with the ball
    q.save.run(r.hole, r.strokes, r.scores, r.ball, 2, null, t, t, r.id);
    // before it tees off: the host's leaving calls the stake off; anyone else's goes back to them. After: it's forfeited
    if (hosts) T.off("the host left", `${r.name} (the host) left: every stake went back.`);
    else if (T?.pot) T.out(r.account);
    else judge(r.grp);
    if (T && !q.group.all(r.grp).length && !T.playing) dropTable(r.grp, "the party emptied");
    return { ok: true };
  }
  /** A party as everyone in it sees it: who's in and ready, whether it's started; each member's ball, scores and last
   *  shot, the hole it's on and who's away. A member's page asks with its round (id and token): that keeps them in the
   *  party (seen), and the answer says whether it's their swing (`turn`: null, or wait / away, as shot() judges it). */
  function group(code, id = null, token = null, aim = null) {
    const g = codeOf(code);
    let me = id ? q.get.get(Number(id) | 0) : null;
    if (me && (me.grp !== g || me.token !== hash(String(token ?? "")))) me = null;
    if (me?.state === 0) q.seen.run(clock(), me.id);
    const side = me ? (me.team ? q.get.get(me.team) : me) : null;
    if (me && side && aim) lineUp(me, side, aim);
    const rows = q.groupAll.all(g), o = order(g, side), started = rows.some((r) => r.go > 0), members = rows.filter((r) => !r.team).map((r) => ({ ...view(r), bag: undefined, last: lastShot(r.id), aim: aimOf(r) }));
    const people = rows.map((r) => ({ id: r.id, name: r.name, ready: Boolean(r.ready), here: clock() - r.seen < GOLF.roomSeenMs, state: r.state, team: r.team ?? null, sendId: r.account || null, locked: Boolean(tableOf(g)?.isIn(r.account)) }));
    // the standings: to par so far, then fewest strokes, then the furthest on; the winner once everyone still in has finished
    const playing = members.filter((m) => m.state !== 2);
    const strokes = (m) => m.scores.reduce((a, v) => a + v, 0);
    const standings = playing.map((m) => ({ id: m.id, name: m.label, par: m.par, strokes: strokes(m), thru: m.scores.length, done: m.state === 1 })).sort((a, b) => a.par - b.par || a.strokes - b.strokes || b.thru - a.thru);
    const done = started && playing.length > 0 && playing.every((m) => m.state === 1);
    const best = done ? Math.min(...standings.map((x) => x.strokes)) : null;
    return {
      code: g,
      host: hostOf(rows),
      locked: isLocked(g),
      members,
      people,
      sides: members.filter((m) => m.state !== 2).length,
      stake: tableOf(g)?.view() ?? { kind: "free" },
      stakes: desk.limits(),
      ...(paid.has(g) ? { paid: paid.get(g) } : {}),
      holes: rows[0]?.holes ?? 18,
      standings,
      result: { done, winners: done ? standings.filter((x) => x.strokes === best).map((x) => x.id) : [] },
      started,
      hole: o.hole,
      ...(cupRounds.has(g) ? { cup: true } : {}),
      away: cupRounds.has(g) ? null : o.away,
      next: o.away?.length === 1 && !cupRounds.has(g) ? o.names[0] : null,
      ...(side ? { turn: side.state === 0 && side.go ? groupTurn(side) : null } : {}),
      open: !done && !cupRounds.has(g) && !isLocked(g) && people.filter((r) => r.state !== 2).length < GOLF.groupMax,
      taking: !done && !cupRounds.has(g) && people.filter((r) => r.state !== 2).length < GOLF.groupMax, // (were it unlocked)
    };
  }
  /** Has the party's host locked it? */
  const isLocked = (grp) => Boolean(grp) && Boolean(q.locked.get(grp));
  /** A party's host: whoever has been in it longest and hasn't quit (their round's id); null when nobody is left. */
  const hostOf = (rows) => rows.find((r) => r.state !== 2)?.id ?? null;
  /** The host (round `id`, its page's `token`) locks the party to who is in it now, or opens it again: the party, as
   *  group() gives it. The lock is the party's (golf_locks), so it passes with the host when they quit. */
  function lock(id, token, on) {
    const r = load(id, token);
    if (!r.grp || cupRounds.has(r.grp)) fail(400, "a solo round has no party to lock");
    if (hostOf(q.groupAll.all(r.grp)) !== r.id) fail(403, "The party's host locks and unlocks it.");
    if (on === true) q.lock.run(r.grp, clock());
    else q.unlock.run(r.grp);
    return group(r.grp, id, token);
  }
  /** A member in the party's room: says it's still there (and whether it's ready), and the party starts once everyone
   *  in the room is ready, or (`anyway`) once one who has been ready anywayMs starts without the rest; after it has
   *  started, whoever says they're ready tees off at once. Answers the party as group() does, this round, and
   *  `anyway`: for one who's ready while others aren't, how long till they may start without them (0: now; else null). */
  function room(id, token, ready, team, anyway = false) {
    const r = load(id, token), t = clock();
    if (!r.grp) fail(400, "a solo round has no room");
    if (r.state !== 0) fail(409, "you've left this party");
    if (cupRounds.has(r.grp)) return q.seen.run(t, r.id), { party: group(r.grp), round: view(q.get.get(r.id)), anyway: null }; // (it starts by itself)
    if (team !== undefined && !r.go) {
      const on = q.group.all(r.grp);
      if (team) {
        const x = on.find((m) => m.id === Number(team) && !m.team && m.id !== r.id);
        if (!x || on.some((m) => m.team === x.id)) fail(409, "they're already in a team");
        if (on.some((m) => m.team === r.id)) fail(409, "you have a partner: they go solo first");
        q.setTeam.run(x.id, r.id);
      } else if (r.team) {
        if (on.filter((m) => !m.team).length >= GOLF.sidesMax) fail(409, "four sides already: stay in a team");
        q.setTeam.run(null, r.id);
      }
    }
    const T = tableOf(r.grp), forStake = Boolean(T && !T.free && !T.playing);
    if (forStake && ready && !r.go) {
      const wait = desk.notYet(T, r.account, false);
      if (wait) fail(409, wait);
    }
    if (forStake && anyway) fail(409, "Playing for something, the round starts when everyone's locked in and ready.");
    q.room.run(t, r.go || ready === undefined ? r.ready : ready ? r.ready || t : 0, r.id); // (ready: since when)
    const rows = q.group.all(r.grp), me = rows.find((m) => m.id === r.id), side = (m) => m.team ?? m.id;
    const tee = (sides) => rows.forEach((m) => sides.has(side(m)) && q.goOne.run(t, t, m.id)); // a side tees off together
    let wait = null;
    if (!rows.some((m) => m.go > 0)) {
      const here = rows.filter((m) => t - m.seen < GOLF.roomSeenMs);
      if (here.length && here.every((m) => m.ready)) {
        if (!forStake) q.go.run(t, t, r.grp);
        else if (!T.starting && here.every((m) => T.isIn(m.account)) && new Set(here.map(side)).size > 1) {
          // (one side alone waits for another: the room says so, public/js/golf/ui.js)
          T.begin(here.map((m) => ({ account: m.account, name: m.name }))).then((ok) => ok && q.go.run(clock(), clock(), r.grp));
        }
      }
      else if (me.ready) {
        wait = Math.max(0, GOLF.anywayMs - (t - Math.max(me.ready, ...rows.map((m) => m.started)))); // (someone new in: the wait starts again)
        if (anyway && wait > 0) fail(409, `you can start without them in ${Math.ceil(wait / 1000)} s`);
        if (anyway) tee(new Set(rows.filter((m) => m.ready).map(side))), (wait = null);
      } else if (anyway) fail(409, "tap Ready first");
    } else if (me.ready && !(me.team ? q.get.get(me.team) : me).go) tee(new Set([side(me)])); // it teed off without you: you tee off now
    return { party: group(r.grp), round: view(q.get.get(r.id)), anyway: wait };
  }
  /** A new group code (six letters, unused), good for one start() in the next ten minutes. */
  function newGroup() {
    const t = clock();
    for (const [c, at] of issued) if (t - at > ISSUED_MS) issued.delete(c);
    q.oldLocks.run(t - 30 * 24 * 60 * MIN); // (a lock nobody opened: its party is long over)
    if (issued.size >= 5000) fail(503, "try again in a minute");
    for (let k = 0; k < 20; k++) {
      const code = makeCode(random);
      if (!q.groupAll.all(code).length && !issued.has(code) && !codeTaken(code)) return issued.set(code, t), { code }; // one code space with Send Sports' rooms
    }
    fail(503, "try again");
  }
  /** Is round `id` (with its page's `token`) in party `code`? (the route's "is this your own party" for a look at it) */
  function inParty(code, id, token) {
    const r = q.get.get(Number(id) | 0);
    return Boolean(r) && r.grp === readCode(code) && r.token === hash(String(token ?? ""));
  }
  /** The host's pick of what the party plays for (before it tees off): bragging rights, Send Power, or practice $SEND or ETH. */
  async function stake(id, token, kind, amount, blocked = false) {
    const r = load(id, token);
    if (!r.grp || cupRounds.has(r.grp)) fail(400, "a solo round plays for bragging rights");
    const rows = q.groupAll.all(r.grp);
    if (hostOf(rows) !== r.id) fail(403, "The party's host picks what it plays for.");
    if (rows.some((m) => m.go > 0)) fail(409, "your party has teed off: the next round can play for something");
    const no = await tableFor(r.grp).set(kind, amount, { accounts: rows.filter((m) => m.state === 0).map((m) => m.account), blocked });
    if (no) fail(409, no);
    return group(r.grp, id, token);
  }
  /** A member locks in (Send Power), or their page says its stake went in (the chain's seat says so, or not): then they're ready. */
  async function lockIn(id, token, { ip = null, blocked = false } = {}) {
    const r = load(id, token), T = tableOf(r.grp);
    if (!T || T.free) fail(409, "your party plays for bragging rights");
    if (blocked) fail(403, BLOCKED_TEXT);
    const x = await T.lockIn(r.account, { ip, still: () => q.get.get(r.id)?.state === 0 });
    if (!x.ok) fail(409, x.text ?? "That didn't work: try again.", x.need ? { need: x.need } : {});
    return room(id, token, true);
  }
  return {
    stake,
    lockIn,
    tick,
    /** The stakes' clock (index.mjs): `run` and `halt`. */
    run() {
      timer = setInterval(tick, 15_000);
      timer.unref?.();
      // (a tournament's rounds from before a restart: the clock they had left)
      for (const { at, state } of shelf.load()) if (state?.R?.cup) cupRounds.set(state.R.code, shiftTimes(state.R, clock() - at));
      cupTimer = setInterval(cupsTick, 1000);
      cupTimer.unref?.();
    },
    halt() {
      clearInterval(timer);
      clearInterval(cupTimer);
      if (cupTimer) keepCups();
    },
    inParty,
    lock,
    /** Send Tournaments' side of it (cupgame.mjs). */
    cup: { games: ["golf"], most: () => GOLF.groupMax, ways: () => CUP_WAYS, open: openCup, has: (code) => cupRounds.has(code), drop: (code) => cupRounds.has(code) && dropCup(cupRounds.get(code)) },
    cupsTick,
    cupHas: (code) => cupRounds.has(readCode(code)),
    locked: (code) => isLocked(readCode(code)),
    C,
    /** For party invites (invites.mjs): a party's Send IDs, how many play, and whether it takes a joiner; null if none. */
    peek(code) {
      const g = readCode(code);
      const rows = OLD_CODE.test(g) || isCode(g) ? q.groupAll.all(g) : [];
      if (!rows.length) return null;
      const v = group(g);
      return { accounts: [...new Set(rows.map((r) => r.account).filter((a) => a > 0))], count: v.people.filter((r) => r.state !== 2).length, max: GOLF.groupMax, open: v.taking, locked: v.locked };
    },
    start,
    shot,
    quit,
    group,
    room,
    newGroup,
    state: (id, token) => view(load(id, token)),
    caddy: (id, token) => {
      const r = view(load(id, token));
      return caddyRead(C, C.holes[r.hole], r.ball, r.bag, r.wind);
    },
    board: (span = "all") => q.board.all(COURSE_VERSION, spanStart(span, clock())),
    best: (account) => q.best.get(account, COURSE_VERSION),
    course: () => ({ version: COURSE_VERSION, par: C.par, holes: C.holes.map((h) => ({ n: h.n, name: h.name, title: h.title, par: h.par, length: h.length })), caddies }),
    _q: q,
  };
}

/** GET /api/rh/meta/golf: the course and the leaderboard; POST {op: start | shot | state | caddy | quit | newgroup | group | room}. */
export async function golfRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/golf") return false;
  if (!m.golf) fail(503, "Send Golf isn't open on this chain yet");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  const ok = (body) => sendJson(res, 200, body);
  if (req.method === "GET") {
    if (!m.limit(`metagolf:${key}`, 60, MIN)) fail(429, "slow down");
    const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
    const span = spanOf(url.searchParams.get("span"));
    const board = await Promise.all(m.golf.board(span).map(async (r) => ({ ...r, name: await name(r.account) })));
    return ok({ course: m.golf.course(), span, board, ...(who.account ? { me: { account: who.account, ...m.golf.best(who.account) } } : {}) });
  }
  if (req.method !== "POST") throw new HttpError(405, "method not allowed");
  // per round when it's about one (friends on one Wi-Fi play a party as guests from one address), with a wide ceiling per address
  if (!m.limit(`metagolfip:${key}`, 900, MIN)) fail(429, "slow down");
  const b = await readBody(req, 4096);
  if (!m.limit(`metagolfpost:${b?.round ? `r${Number(b.round) | 0}` : key}`, 120, MIN)) fail(429, "slow down");
  switch (b?.op) {
    case "start": {
      const name = who.account ? await m.facts.name(who.account).catch(() => `Send ID #${who.account}`) : "Guest";
      // joining by code: wrong codes are counted, per caller and per address (codemiss.mjs). A round of your own that you
      // come back to (its token) is never a guess
      const cup = m.tournaments?.pass(b.cup) ?? null; // (a tournament's player: their pass, tournaments.mjs)
      const guess = Boolean(b.group && !b.round && !cup) && m.codeMisses ? (who.account ? [`a${who.account}`, null] : [null, ipTag(req)]) : null;
      if (guess && !m.codeMisses.allowed(...guess)) fail(429, CODE_MISSES_TEXT);
      try {
        return ok(m.golf.start({ account: who.account, name: who.account || !cup ? name : cup.name, cup }, b));
      } catch (e) {
        if (guess && e?.status === 404) m.codeMisses.miss(...guess, readCode(b.group));
        throw e;
      }
    }
    case "shot":
      return ok(m.golf.shot(b.round, b.token, b.swing ?? {}));
    case "state":
      return ok(m.golf.state(b.round, b.token));
    case "caddy":
      return ok(m.golf.caddy(b.round, b.token));
    case "quit":
      return ok(m.golf.quit(b.round, b.token));
    case "newgroup":
      return ok(m.golf.newGroup());
    case "group":
    {
      // a look at a code that isn't your own round's party is a guess like a join: counted when no party has it, and
      // refused (told nothing) once the misses are used (codemiss.mjs). Your own party's is asked every second or two:
      // never counted
      const own = b.round ? m.golf.inParty(b.code, b.round, b.token) : false;
      const guess = !own && m.codeMisses ? (who.account ? [`a${who.account}`, null] : [null, ipTag(req)]) : null;
      if (guess && !m.codeMisses.allowed(...guess)) fail(429, CODE_MISSES_TEXT);
      // a party its host locked shows itself only to its own (nobody new watches it either)
      if (!own && m.golf.locked(b.code)) fail(409, PARTY_LOCKED, { locked: true });
      const g = m.golf.group(b.code, b.round ?? null, b.token ?? null, b.aim ?? null);
      if (guess && !g.members.length && !(g.people ?? []).length) m.codeMisses.miss(...guess, g.code);
      // each side's Sendling (sendlings.mjs, cached there): the one a watcher sees at the ball when it's their swing
      await Promise.all(g.members.map(async (x) => x.account > 0 && m.sendlings?.lookOf && (x.look = await m.sendlings.lookOf(x.account).catch(() => null))));
      return ok(g);
    }
    case "stake":
      return ok(await m.golf.stake(b.round, b.token, String(b.kind ?? "free"), b.amount, placeBlocked(placeOf(req))));
    case "locked":
      return ok(await m.golf.lockIn(b.round, b.token, { ip: ipTag(req), blocked: placeBlocked(placeOf(req)) }));
    case "lock":
      return ok(m.golf.lock(b.round, b.token, b.on === true));
    case "room":
      return ok(m.golf.room(b.round, b.token, typeof b.ready === "boolean" ? b.ready : undefined, b.team === undefined ? undefined : Number(b.team) || 0, b.anyway === true));
    default:
      throw new HttpError(400, "unknown op");
  }
}
