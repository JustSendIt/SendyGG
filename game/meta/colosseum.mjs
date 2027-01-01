/**
 * The Send Colosseum's server half (UNIVERSE.md §4 "The Send Colosseum"), for one chain: its fights by party code, the
 * way Send Sports' matches are. The page is /colosseum (a land on the Universe's engine: js/meta/colosseum/); the
 * fighting is the Kingdom Realm's (js/meta/combat/), its blows checked here.
 *
 * - **A party**: six letters (one code space with Send Sports and Send Golf), its host, its mode (duel, free-for-all,
 *   team fight: public/js/meta/colosseum/rules.js MODES), its rounds (best of 1, 3 or 5), up to the mode's fighters and
 *   up to COLOSSEUM.watchers watching from the stands. Only a Send ID fights (the realm's rule: a guest watches); a
 *   fight starts when every fighter has tapped Ready.
 * - **Two sockets**: this file's own, GET /api/rh/colosseum (WebSocket), carries the party: {op: new | join | watch |
 *   team | ready | set | leave}; the server answers {op: hello | room | fight | over | say | elsewhere}. The fight's
 *   frames (moves, blows, what a blow cost, a knockout, chat, tomatoes) ride the realm socket's room
 *   `colosseum-<code>` (realm.mjs ROOM), which only the party's own Send IDs (and guests, who send nothing) may open:
 *   this file hooks that room and checks every frame there.
 * - **The checks** (the Colosseum pit's, realm.mjs): a blow passes only in a round's fight, between two fighters still
 *   standing on the sand (their last moves, in the last 5 s), not team-mates, within reach (5 m, a spell 20), no harder
 *   than the attacker's on-chain stats allow, no faster than a hero swings. The target takes it through its own guard
 *   and says what it cost (`ouch`); the server keeps its own count too: every blow that passed costs at least a quarter
 *   of its weight (FIGHT.floor), so a page that never owns up to a hit still goes down.
 * - A fighter off the sand mid-round for FIGHT.fledMs (out a gate, up in the stands) is down: the page holds its own
 *   fighter in, so only a page that doesn't is.
 * - **A dropped page keeps its place** (keep.mjs): the fight stands still for a fighter whose page has gone, a minute in
 *   all for each of them (COLOSSEUM.waitMs), and goes on when they're back (a Send ID, from any page: where they stood,
 *   with the health they had); past it they have left. With every fighter's page gone it waits KEEP.pauseMs, and a server
 *   restart takes it up again where it stood.
 * - **Rounds**: the trapdoors (COUNT_MS, no blows), the fight (ROUND_MS at most), the round's result (BREAK_MS); the
 *   match goes to the first to need(rounds) round wins, else the most after its rounds (then knockouts, then damage).
 *   Its scoreboard (rounds, knockouts, downs, damage) is the party's until the next fight.
 * - **The board** (kept on disk, COLOSSEUM_SCHEMA): each Send ID's party fights, wins, knockouts and downs, counted
 *   at a match's end; GET /api/rh/meta/colosseum?span=today|week|all the top fighters (and yours). Only fights fought
 *   out count: a fighter who left mid-match has nothing from it, and a walkover (the other side all gone) is on nobody's.
 *   The "over" message carries each fighter's row (their Sendling's look, the Universe XP they got): the results screen.
 * - **Computer fighters** (colosseum-bots.mjs, the Universe's own NPCs from the one draft): `{op: "quick", mode, rounds}` is
 *   a fight now, in any mode. Live players first: it joins an open quick fight of that mode (in at its next round), and
 *   only when there is none does it start one of its own, its empty places filled (FILL). A party's host may fill theirs
 *   too (`{op: "set", fill}`). Someone who joins a fight that has computer fighters in it takes the stands until the
 *   round is over, then the fight starts afresh with them in it. A fight with computer fighters is for fun: never for
 *   stakes, and on nobody's board (Universe XP as any fight, within its daily cap).
 * - **A guest** (no Send ID) may fight computer fighters, alone in a party of their own: their page gets a seat pass
 *   (`seat`) that lets its realm socket send that fight's frames and nothing else (no chat).
 */
import { randomUUID } from "node:crypto";
import { KEEP, createShelf, fillIn, plain, shiftTimes } from "./keep.mjs";
import { HttpError, MIN, fail, ipTag, sendJson } from "../sendrh/util.mjs";
import { BREAK_MS, CENTER, COUNT_MS, FIGHT, MODES, MODE_IDS, ROUNDS, ROUND_MS, TEAMS, inSand, matchWinner, onSand, pads, roundWinner } from "../public/js/meta/colosseum/rules.js";
import { normCode } from "./sports.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode } from "../public/js/partycode.js";
import { PACE, paced } from "./realm.mjs";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { CUPGAME, CUP_OFF, cupAlone, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupRank, cupReady, cupSides, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { BOT_WEAPONS, CBOT, createMinds, shownHp } from "./colosseum-bots.mjs";
import { DRAFT } from "./cast.mjs";
import { lineOf } from "../public/js/meta/npc-draft.js";

export const COLOSSEUM = { waitMs: 60_000, awayMs: 30_000, overMs: 15_000, roomIdleMs: 20 * MIN, rooms: 300, watchers: 60, opsPerSec: 6, pingMs: 25_000, tickMs: 200, stateMs: 1000, maxHp: 600, guestRooms: 40, guestCap: 101, quietMs: 3000, watchMs: 15_000 };
export const ROOM_PREFIX = "colosseum-";
/** A party's room on the realm socket. */
export const roomOf = (code) => `${ROOM_PREFIX}${code}`;
export const COLOSSEUM_SCHEMA = `
-- the Send Colosseum's board: each Send ID's party fights (colosseum.mjs): their totals, and each fight on its own row
-- (the board's today and this week; a fight won by a walkover, or one a fighter left, is in neither)
CREATE TABLE IF NOT EXISTS colosseum_records (account INTEGER PRIMARY KEY, played INTEGER NOT NULL, won INTEGER NOT NULL, kos INTEGER NOT NULL, downs INTEGER NOT NULL, dmg INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS colosseum_records_board ON colosseum_records (won DESC, kos DESC);
CREATE TABLE IF NOT EXISTS colosseum_fights (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, won INTEGER NOT NULL, kos INTEGER NOT NULL, downs INTEGER NOT NULL, dmg INTEGER NOT NULL, mode TEXT NOT NULL, rounds INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS colosseum_fights_at ON colosseum_fights (at);
`;
/** The computer fighters' ids: their account (never a Send ID's) and their socket id in the party's room (never a page's). */
const npcAccount = (k) => -1 - k, npcConn = (k) => 9e9 + k;
const FIRST_LEVEL = 0.12; // how sharp the first ones you meet are (0..1)
/** Who a page fights as: its Send ID, or a guest's own number for the visit. */
const keyOf = (p) => p.account || -100_000 - p.id;
const clampN = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : lo);

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [
  // (a free-for-all of two is a duel)
  { id: "mode", name: "Fight", options: MODE_IDS.map((id) => ({ id, name: MODES[id].name, icon: MODES[id].icon, about: MODES[id].blurb, ...(id === "duel" ? { most: 2 } : id === "ffa" ? { least: 3 } : {}) })) },
  { id: "rounds", name: "Rounds", amount: true, std: "3", options: ROUNDS.map((n) => ({ id: String(n), name: n === 1 ? "1" : `Best of ${n}`, say: n === 1 ? "1 round" : `best of ${n}` })) },
];

/**
 * @param o.realm     realm.mjs createRealm: its socket's rooms (hook, hitCap)
 * @param o.codeTaken (code) → "golf" or a sport's id when a Send Golf or Send Sports party holds that code, else false
 * @param o.lookOf    (account) → its active Sendling's look (sendlings.mjs), shown in the ready room
 * @param o.db        the chain's store (the board's table); without one nothing is kept
 */
export function createColosseum({ db = null, realm = null, pets = null, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, misses = createCodeMisses({ clock }), lookOf = null, score = () => 0, stakes = null, draft = DRAFT, cups = null } = {}) {
  const desk = stakes ?? createStakes({ db, clock, log }); // what a party fights for (stakes.mjs)
  const rooms = new Map(); // code → room
  const minds = createMinds({ random });
  const castKey = (R) => `colosseum:${R.code}`; // (its hold on the NPC draft)
  if (db) db.exec(COLOSSEUM_SCHEMA);
  const q = db && {
    record: db.prepare("INSERT INTO colosseum_records (account, played, won, kos, downs, dmg, at) VALUES (?, 1, ?, ?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET played = played + 1, won = won + excluded.won, kos = kos + excluded.kos, downs = downs + excluded.downs, dmg = dmg + excluded.dmg, at = excluded.at"),
    fight: db.prepare("INSERT INTO colosseum_fights (account, won, kos, downs, dmg, mode, rounds, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    // the board for a span: wins, then knockouts, then fewer fights for them, then who got there first
    board: db.prepare("SELECT account, COUNT(*) AS played, SUM(won) AS won, SUM(kos) AS kos, SUM(downs) AS downs, MAX(at) AS last FROM colosseum_fights WHERE at >= ? GROUP BY account ORDER BY won DESC, kos DESC, played ASC, last ASC, account ASC LIMIT 10"),
    mine: db.prepare("SELECT COUNT(*) AS played, COALESCE(SUM(won), 0) AS won, COALESCE(SUM(kos), 0) AS kos, COALESCE(SUM(downs), 0) AS downs FROM colosseum_fights WHERE account = ? AND at >= ?"),
  };
  const players = new Set();
  let seq = 0, timers = [], savedAt = 0, saveDue = false;
  const shelf = createShelf({ db, game: "colosseum", clock, log });

  const send = (pl, obj) => {
    if (pl.closed) return;
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { op: "say", text });
  const everyone = (R) => [...R.members, ...R.watchers];
  const bucket = (pl, per) => {
    const b = pl.ops, t = clock();
    b.n = Math.min(per * 2, b.n + ((t - b.at) / 1000) * per);
    b.at = t;
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  };

  // --- parties --------------------------------------------------------------------------------------------------------
  function newCode() {
    for (let k = 0; k < 40; k++) {
      const code = makeCode(random);
      if (!rooms.has(code) && !codeTaken(code)) return code;
    }
    fail(503, "no free code just now: try again");
  }
  const sideOf = (R, f) => (MODES[R.mode].teams ? `t${f.team}` : `f${f.key}`);
  /** The party as everyone in it sees it. */
  function view(R) {
    return {
      code: R.code, mode: R.mode, rounds: R.rounds, host: R.host?.id ?? null, phase: R.phase, max: MODES[R.mode].max, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}), fill: Boolean(R.fill), quick: Boolean(R.quick),
      members: R.members.map((p) => ({ id: p.id, name: p.name, team: p.team, ready: p.ready, look: p.look ?? null, sendId: p.account || null, locked: R.table.isIn(p.account), away: Boolean(p.away) })),
      stake: R.table.view(),
      stakes: desk.limits(),
      watchers: R.watchers.map((p) => ({ id: p.id, name: p.name, ...(p.next ? { next: true } : {}) })),
      ...(R.last ? { last: R.last } : {}),
    };
  }
  function push(R) {
    const v = view(R);
    for (const p of everyone(R)) send(p, { op: "room", room: v, you: p.id, role: p.role, ...(p.seat ? { seat: p.seat } : {}) });
  }
  function hookRoom(R) {
    realm?.hook(roomOf(R.code), {
      // only the party's own Send IDs (and guests: they receive, never send) into its room
      join: (conn) => {
        const ok = conn.guest || everyone(R).some((p) => p.account === conn.account);
        for (const f of R.match?.fighters.values() ?? []) if (f.mind) (f.mind.lookAt = 0), (f.mind.sent = ""); // (the computer fighters say who they are again)
        if (ok && !conn.guest) realm.hitCap?.(conn.account), pets?.warm(conn.account); // (its on-chain stats and its pet read now, before its first blow)
        return ok;
      },
      frame: (conn, e, p) => frame(R, conn, e, p),
      // a guest's seat pass: whose fighter that page moves (0: nobody's)
      seat: (pass) => {
        const p = R.members.find((q) => !q.account && q.seat && q.seat === pass);
        return p ? keyOf(p) : 0;
      },
      leave: (conn) => {
        const f = R.match?.byConn.get(conn.id);
        if (f) R.match.byConn.delete(conn.id), (f.conn = null);
      },
    });
  }
  function close(R) {
    rooms.delete(R.code);
    saveDue = true;
    draft.release(castKey(R));
    R.table.drop("the party emptied");
    realm?.hook(roomOf(R.code), null);
    realm?.kick?.(roomOf(R.code));
  }
  async function dress(pl) {
    if (!lookOf || !pl.account || pl.look !== undefined) return;
    pl.look = null;
    try {
      const s = await lookOf(pl.account);
      pl.look = s ? { name: String(s.name ?? "").slice(0, 32), tint: s.tint ?? null, eyeShape: s.eyeShape ?? null, eyeColour: s.eyeColour ?? null, level: s.level ?? null } : null;
      if (pl.room) push(pl.room);
    } catch {}
  }
  const needsId = (pl) => (pl.account ? false : (say(pl, "Fighting needs a Send ID (sign in at Sendy Universe). You can watch a fight with its code."), true));
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: "colosseum", seats: () => MODES[R.mode].max, push: () => rooms.get(R.code) === R && push(R), reset: () => R.members.forEach((p) => (p.ready = false)), live: () => rooms.get(R.code) === R, kept });
  /** A Send ID in another party now: the one its page dropped out of goes on without it. */
  function letGo(pl, but = null) {
    for (const R of pl.account ? [...rooms.values()] : []) {
      const old = R === but ? null : R.members.find((p) => p.away && p.account === pl.account);
      if (old) leave(old);
    }
  }
  /** A guest's own fight with computer fighters is all a guest may host (`quick`). */
  function make(pl, m, quick = false) {
    if (!quick && needsId(pl)) return;
    if (rooms.size >= COLOSSEUM.rooms || (!pl.account && [...rooms.values()].filter((R) => R.members.some((p) => !p.account)).length >= COLOSSEUM.guestRooms)) return say(pl, "The Colosseum is full just now: try again in a minute.");
    leave(pl);
    letGo(pl);
    pl.seat = pl.account ? null : randomUUID();
    const mode = MODE_IDS.includes(m.mode) ? m.mode : "duel", rounds = ROUNDS.includes(Number(m.rounds)) ? Number(m.rounds) : 3;
    const R = { code: newCode(), host: pl, mode, rounds, members: [pl], watchers: [], phase: "room", match: null, touched: clock(), overAt: 0, last: null, fill: quick, quick: quick && Boolean(pl.account), level: pl.level ?? FIRST_LEVEL };
    R.table = tableFor(R);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    Object.assign(pl, { room: R, role: "fighter", team: 0, ready: false });
    rooms.set(R.code, R);
    hookRoom(R);
    dress(pl);
    push(R);
    log(`colosseum: party ${R.code}: ${mode}, best of ${rounds}${quick ? ", a quick fight" : ""}`);
    return R;
  }
  // --- computer fighters: a fight now, whoever is here ------------------------------------------------------------------
  /** How many fight in each mode when computer fighters fill it (a team fight: so many a side). */
  const FILL = { duel: 2, ffa: 5, teams: 3 };
  const filled = (R) => Boolean(R.fill && R.table.free);
  /** The computer fighters R's fight needs, by the team each is on (`own`: a tournament's own computer players, who have their places already). */
  function toFill(R, own = []) {
    if (R.cup ? !MODES[R.mode].teams : !filled(R)) return [];
    if (!MODES[R.mode].teams) return Array(Math.max(0, FILL[R.mode] - R.members.length)).fill(0);
    const n = TEAMS.map((t) => R.members.filter((p) => p.team === t.id).length + own.filter((k) => k === t.id).length), side = Math.max(FILL.teams, ...n);
    return TEAMS.flatMap((t) => Array(side - n[t.id]).fill(t.id));
  }
  const hasNpcs = (R) => Boolean(R.match && [...R.match.fighters.values()].some((f) => f.npc));
  const coming = (R) => R.watchers.filter((p) => p.next);
  /** May a live player still come into R's fight, in a computer fighter's place? */
  const opens = (R) => !R.locked && filled(R) && (R.phase === "over" || (R.phase === "live" && hasNpcs(R))) && R.members.every((p) => p.account) && R.members.length + coming(R).length < MODES[R.mode].max;
  /** A fight now: an open one of this mode with a live player in it, else one of your own with computer fighters. */
  function quick(pl, m) {
    const mode = MODE_IDS.includes(m.mode) ? m.mode : "duel";
    const live = pl.account ? [...rooms.values()].find((R) => R.quick && R.mode === mode && opens(R) && R.members.some((p) => !p.away) && !everyone(R).some((p) => p.account === pl.account)) : null;
    if (live) return comeIn(live, pl);
    const R = make(pl, { ...m, mode }, true);
    if (!R) return;
    pl.ready = true;
    maybeStart(R);
  }
  /** `pl` takes a seat in the stands, and a computer fighter's place when this round is over (letIn). */
  function comeIn(R, pl) {
    leave(pl);
    letGo(pl, R);
    Object.assign(pl, { room: R, role: "watcher", team: 0, ready: false, next: true, seat: null });
    R.watchers.push(pl);
    dress(pl);
    R.touched = clock();
    for (const p of R.members) say(p, `${pl.name} is here to fight: a fresh match starts after this round.`);
    say(pl, "A live fight! You're in as soon as this round is over.");
    push(R);
    if (R.match) sendFight(R, pl);
  }
  /** Everyone waiting to come in, in. → how many */
  function letIn(R) {
    let n = 0;
    for (const p of coming(R)) {
      p.next = false;
      if (R.members.length >= MODES[R.mode].max || !filled(R)) continue;
      const count = (t) => R.members.filter((q) => q.team === t).length;
      R.watchers = R.watchers.filter((q) => q !== p);
      Object.assign(p, { role: "fighter", team: count(1) < count(0) ? 1 : 0, ready: true });
      R.members.push(p);
      n++;
    }
    return n;
  }
  function enter(pl, m, watch) {
    const code = normCode(m.code), R = rooms.get(code);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    // yours already: a fighter back on a new page takes their own place
    const mine = pl.account && R && !watch && R.members.find((p) => p !== pl && p.account === pl.account && (p.away || m.back));
    if (mine) return takePlace(R, mine, pl);
    // (a tournament's fighter, a guest too: their pass is their way back)
    const own = R?.cup && pl.cup?.key === R.cup.key && R.members.find((p) => p !== pl && cupSeatOf(R, p.id) === pl.cup.seat);
    if (own) return takePlace(R, own, pl);
    if (m.back && pl.room !== R) return send(pl, { op: "gone", code });
    // wrong codes are counted (codemiss.mjs): past ten in ten minutes a page is told to wait, and nothing about the code
    if (pl.room !== R || !R) {
      if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    }
    if (!R) {
      misses.miss(...missKeys(pl), code);
      const page = codeTaken(code);
      return page ? send(pl, { op: "elsewhere", code, page: page === true ? "golf" : page }) : say(pl, `No party has the code ${code}: check the letters.`);
    }
    // its host locked it ({ op: "lock" }): nobody new gets in, to fight or to watch. Whoever is in it already may still
    // change seats, and a Send ID fighting in its match comes back (to the stands) when their page dropped
    if (R.locked && pl.room !== R && !(pl.account && R.match?.fighters.has(pl.account))) return say(pl, PARTY_LOCKED);
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (pl.room === R && (watch ? pl.role === "watcher" : pl.role === "fighter")) return push(R);
    if (pl.room === R && R.members.length === 1 && pl.role === "fighter") return say(pl, "You're this party's only fighter: leave it to watch another.");
    if (pl.account && everyone(R).some((p) => p !== pl && p.account === pl.account)) return say(pl, `You're already in party ${code} (another tab?).`);
    const fight = R.cup ? !watch && R.phase === "room" : !watch && pl.account && R.phase === "room" && R.members.length < MODES[R.mode].max && R.members.every((p) => p.account);
    if (!watch && !fight && pl.account && opens(R)) return pl.room === R && pl.next ? push(R) : comeIn(R, pl); // (a computer fighter gives up its place)
    if (!watch && !fight) {
      // (a guest, a full party, a fight going on: a seat in the stands instead)
      say(pl, R.cup ? "The fight's on already: you're watching from the stands." : !pl.account ? "Fighting needs a Send ID: you're watching from the stands." : R.phase !== "room" ? `Party ${code} is mid-fight: you're watching from the stands until it's over.` : `Party ${code} is full: you're watching from the stands.`);
    }
    if (!fight && R.watchers.length >= COLOSSEUM.watchers) return say(pl, `The stands of party ${code} are full.`);
    leave(pl);
    letGo(pl, R);
    if (fight) {
      const count = (t) => R.members.filter((p) => p.team === t).length;
      Object.assign(pl, { room: R, role: "fighter", team: count(1) < count(0) ? 1 : 0, ready: false });
      if (R.cup) cupIn(R, pl.id, pl), (pl.team = R.cup.sides[pl.cup.seat] ?? pl.team), (pl.seat = pl.account ? null : randomUUID());
      R.members.push(pl);
      dress(pl);
    } else {
      Object.assign(pl, { room: R, role: "watcher", team: 0, ready: false, next: false });
      R.watchers.push(pl);
    }
    R.touched = clock();
    push(R);
    if (R.match) sendFight(R, pl);
  }
  /** `pl` (the same Send ID, on a new page) has the place `old` had: its id there too, its fighter where it stood. */
  function takePlace(R, old, pl) {
    leave(pl);
    const { id, team, ready, again, look } = old;
    old.room = null;
    if (!old.closed) {
      old.id = ++seq;
      say(old, "You picked this fight up on another page.");
      send(old, { op: "room", room: null, you: old.id });
    }
    Object.assign(pl, { id, room: R, role: "fighter", team, ready, again, look: look ?? pl.look, away: false });
    R.members[R.members.indexOf(old)] = pl;
    if (R.host === old) R.host = pl;
    if (R.cup && !pl.account) pl.seat = randomUUID();
    R.touched = clock();
    const f = R.match?.fighters.get(keyOf(pl));
    if (f) f.pl = pl;
    push(R);
    if (R.match) sendFight(R, pl);
  }
  /** A page dropped: a watcher's seat is let go, a fighter's kept (the fight waits for them: waits()). */
  function dropped(pl) {
    const R = pl.room;
    if (!R) return;
    if (pl.role !== "fighter" || (!pl.account && !R.cup)) return leave(pl); // (a guest has no way back to a place)
    pl.away = true;
    pl.awayAt = clock();
    if (R.phase === "live" && R.match.stage !== "break") hold(R, pl.awayAt);
    push(R);
  }
  /** The fight stands still from now: no blow lands, no clock runs. */
  function hold(R, t) {
    if (R.heldAt == null) R.heldAt = t;
    R.goAgain = 0;
    R.match.dirty = true;
  }
  /** It goes on, as if no time had passed. */
  function goOn(R, t) {
    shiftTimes(R.match, t - R.heldAt, NOT_TIMED);
    Object.assign(R, { heldAt: null, goAgain: 0 });
    R.match.dirty = true;
    // (the computer fighters stood still too: nothing they had begun lands out of nowhere)
    for (const f of R.match.fighters.values()) if (f.mind) Object.assign(f.mind, { swing: null, guardAt: 0, guardTill: 0, nextAt: t + 900 + random() * 900 });
  }
  /** Does R's fight stand still now? For a fighter who's away (their minute), or the count after. A break between rounds
   *  runs out first (unless nobody's here), and a fight that's decided waits for nobody. */
  function waits(R, t, dt) {
    const M = R.match, away = R.members.filter((p) => p.away), left = R.members.length - away.length;
    if (M.winner) return R.heldAt != null && goOn(R, t), false;
    if (R.heldAt == null && away.length && (M.stage !== "break" || !left)) hold(R, t);
    if (R.heldAt == null) return false;
    if (!left) {
      // nobody's page: a while for anyone, then it's called off (every stake back)
      if (t - Math.max(...away.map((p) => p.awayAt)) > KEEP.pauseMs) for (const p of [...away]) leave(p);
      return true;
    }
    if (away.length) {
      for (const p of away) {
        const f = M.fighters.get(keyOf(p));
        if (!f) continue;
        f.waited = (f.waited ?? 0) + dt;
        if (f.waited > COLOSSEUM.waitMs) say(R.members.find((q) => !q.away) ?? p, `${p.name} didn't make it back.`), leave(p);
        if (R.phase !== "live" || R.match !== M) return true;
      }
      if (M.dirty || t - M.sentAt >= COLOSSEUM.stateMs) sendFight(R);
      return true;
    }
    if (!R.goAgain) (R.goAgain = t + KEEP.countMs), sendFight(R);
    if (t < R.goAgain) return true;
    goOn(R, t);
    return false;
  }
  const holdView = (R) => (R.heldAt == null ? {} : { hold: R.goAgain ? { ms: Math.max(0, R.goAgain - clock()) } : { for: R.members.filter((p) => p.away).map((p) => p.name), ms: Math.max(0, COLOSSEUM.waitMs - Math.max(0, ...R.members.filter((p) => p.away).map((p) => R.match?.fighters.get(keyOf(p))?.waited ?? 0))) } });
  // --- kept over a restart (keep.mjs) -----------------------------------------------------------------------------------
  const NOT_TIMED = new Set(["pl", "mind"]), NOT_KEPT = new Set(["ws", "room", "table", "ops", "watchers", "mind", "seat"]);
  function save(t = clock()) {
    savedAt = t;
    saveDue = false;
    shelf.save([...rooms.values()].map((R) => ({ code: R.code, state: { R: plain(R, NOT_KEPT), table: R.table.keep() } })));
  }
  /** Something in party R's own fight went wrong (a bug, or a save this build reads differently): it ends alone, everyone told, any stake back; every other party fights on. */
  function broke(R, e) {
    log(`colosseum: party ${R.code} ended: ${e?.stack ?? e}`);
    rooms.delete(R.code);
    draft.release(castKey(R));
    saveDue = true;
    try {
      R.table?.drop("the game broke off");
    } catch {}
    realm?.hook(roomOf(R.code), null);
    realm?.kick?.(roomOf(R.code));
    for (const p of [...(R.members ?? []), ...(R.watchers ?? [])]) (p.room = null), say(p, "Something broke in this fight, so it ended here. Nothing was lost: start another any time."), send(p, { op: "room", room: null, you: p.id });
  }
  function load() {
    const t = clock();
    for (const { code, at, state } of shelf.load()) {
      try {
        wake(code, at, state, t);
      } catch (e) {
        broke(state.R ?? { code }, e);
      }
    }
    if (rooms.size) log(`colosseum: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
  }
  function wake(code, at, state, t) {
    const { R, table } = state;
    R.members = R.members.filter((p) => p.account); // (a guest's fight ends with the page)
    if (rooms.has(code) || !R.members.length || !MODES[R.mode]) return;
    for (const p of R.members) Object.assign(p, { ws: null, closed: true, away: true, awayAt: t, room: R }), (seq = Math.max(seq, p.id));
    Object.assign(R, { watchers: [], touched: t, overAt: t });
    R.table = tableFor(R, table);
    rooms.set(code, R);
    hookRoom(R);
    if (!R.match) return;
    fillIn(R.match, fight0()).byConn = new Map();
    for (const f of R.match.fighters.values()) {
      fillIn(f, fighter0()).conn = null;
      if (!f.npc) continue;
      // a computer fighter: up where it stood, with the health it had
      f.conn = npcConn(-1 - f.account);
      f.mind = minds.fresh(R.level ?? FIRST_LEVEL);
      const hp = f.hp, at = f.at;
      minds.place(f, at ? [at.x, at.z, 0] : f.pad ?? [CENTER.x, CENTER.z, 0], t);
      f.hp = hp;
      R.match.byConn.set(f.conn, f);
      draft.adopt(castKey(R), [f.npc]);
    }
    Object.assign(R, { heldAt: R.heldAt ?? at, goAgain: 0 });
  }
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    R.members = R.members.filter((p) => p !== pl);
    R.watchers = R.watchers.filter((p) => p !== pl);
    Object.assign(pl, { room: null, next: false, seat: null });
    const f = R.match?.fighters.get(keyOf(pl));
    if (f && pl.role === "fighter") {
      if (R.heldAt != null) goOn(R, clock()); // (what their leaving decides happens now; it waits again for anyone else)
      f.gone = true;
      if (f.alive) down(R, f, null);
    }
    if (R.cup && !R.members.length && R.phase === "room") return; // (a tournament's party waits for its players: cupTick)
    if (!R.members.length) {
      for (const w of [...R.watchers]) (w.room = null), say(w, `Party ${R.code} ended: everyone fighting left.`), send(w, { op: "room", room: null, you: w.id });
      return close(R);
    }
    const wasHost = R.host === pl;
    if (wasHost) R.host = R.members[0];
    // before the fight: the host's leaving calls the stake off; another fighter's goes back to them
    if (R.table.pot && pl.role === "fighter") {
      if (wasHost) R.table.off("the host left", `${pl.name} (the host) left: every stake went back.`);
      else R.table.out(pl.account);
    }
    push(R);
    if (R.phase === "live") settle(R);
    else if (R.phase === "room" && coming(R).length && letIn(R)) push(R), maybeStart(R);
    else maybeStart(R);
  }
  /** Can the party start? Everyone fighting ready, enough of them, both teams manned in a team fight. → why not, or "" */
  function blocked(R) {
    const md = MODES[R.mode], n = R.members.length;
    if (filled(R)) return ""; // (computer fighters take the empty places)
    if (n < md.min) return `${md.name}: waiting for ${md.min - n} more fighter${md.min - n > 1 ? "s" : ""}.`;
    if (md.teams && TEAMS.some((t) => !R.members.some((p) => p.team === t.id))) return "Each team needs a fighter.";
    return "";
  }
  function maybeStart(R) {
    if (R.cup || R.phase !== "room" || !R.members.length || !R.members.every((p) => p.ready && !p.away) || blocked(R)) return;
    if (R.table.free) return start(R);
    if (R.table.starting || !R.members.every((p) => R.table.isIn(p.account))) return;
    R.table.begin(R.members.map((p) => ({ account: p.account, name: p.name }))).then((ok) => {
      if (rooms.get(R.code) !== R || R.phase !== "room") return;
      if (ok) return start(R);
      for (const p of R.members) (p.ready = false), say(p, "The pot couldn't start just now: tap Ready again.");
      push(R);
    });
  }

  // --- a fight --------------------------------------------------------------------------------------------------------
  /** A fight and a fighter as each begins (one from the save has whatever's since been added to them, too: wake). */
  const fight0 = () => ({ round: 0, stage: "count", stageAt: 0, fighters: new Map(), byConn: new Map(), wins: {}, tally: {}, results: [], winner: null, sentAt: 0, dirty: true });
  const fighter0 = () => ({ key: "", account: 0, id: 0, name: "", team: 0, pl: null, conn: null, at: null, alive: true, gone: false, hp: 100, mhp: 100, srv: 100, kos: 0, downs: 0, dmg: 0, wins: 0, lastBy: null, lastHit: 0, pad: null, npc: null, look: null, weapon: null });
  function start(R) {
    const t = clock(), md = MODES[R.mode];
    const fighters = new Map();
    for (const p of R.members) fighters.set(keyOf(p), { ...fighter0(), key: String(keyOf(p)), account: keyOf(p), id: p.id, name: p.name, team: md.teams ? p.team : 0, pl: p });
    // the empty places: the Universe's own NPCs, as strong as the strongest person here (fifteen or so of their blows)
    draft.release(castKey(R));
    // (a tournament's own computer players first, each on their side; then whoever a team fight is short of)
    const npcs = cupNpcs(R), sides = npcs.map((s) => (md.teams ? R.cup.sides[s.seat] ?? 0 : 0)), more = toFill(R, sides), seats = [...sides, ...more];
    const cast = [...npcs.map((s) => ({ id: s.npc, name: s.name, colors: s.colors })), ...draft.take(castKey(R), more.length)], byConn = new Map();
    const caps = R.members.map((p) => (p.account ? realm?.hitCap?.(p.account) : COLOSSEUM.guestCap) ?? COLOSSEUM.guestCap);
    const hp = Math.round(clampN((Math.max(...caps) / FIGHT.capMult) * 16, 130, COLOSSEUM.maxHp)), arms = Math.floor(random() * BOT_WEAPONS.length);
    cast.forEach((c, k) => {
      const f = { ...fighter0(), key: String(npcAccount(k)), account: npcAccount(k), id: npcAccount(k), name: c.name, team: seats[k], conn: npcConn(k), npc: c.id, look: { colors: c.colors, loadout: {}, sendling: null }, weapon: BOT_WEAPONS[(arms + k) % BOT_WEAPONS.length], hp, mhp: hp, srv: hp, mind: minds.fresh(R.level) };
      fighters.set(f.account, f);
      byConn.set(f.conn, f);
    });
    const wins = {}, tally = {};
    for (const f of fighters.values()) {
      const s = md.teams ? `t${f.team}` : `f${f.key}`;
      wins[s] = 0;
      tally[s] = { kos: 0, dmg: 0 };
    }
    const was = R.match;
    R.match = { ...fight0(), stageAt: t, fighters, byConn, wins, tally };
    if (was) for (const f of was.fighters.values()) if (f.npc) bye(R, f);
    R.phase = "live";
    R.touched = t;
    Object.assign(R, { heldAt: null, goAgain: 0 });
    push(R);
    nextRound(R);
    cupOn(R, R.rounds * (ROUND_MS + 8000), cups, clock());
    log(`colosseum: party ${R.code} fights: ${R.mode}, ${fighters.size} fighters, best of ${R.rounds}`);
  }
  function nextRound(R) {
    const M = R.match, t = clock(), md = MODES[R.mode];
    M.round++;
    M.stage = "count";
    M.stageAt = t;
    M.roundWinner = null;
    const list = [...M.fighters.values()].filter((f) => !f.gone);
    const spots = md.teams ? pads(list.length, list.map((f) => f.team)) : pads(list.length);
    list.forEach((f, i) => {
      f.pad = spots[i].map((v) => Math.round(v * 100) / 100);
      f.alive = true;
      f.hp = f.mhp;
      f.srv = Math.min(COLOSSEUM.maxHp, f.mhp);
      f.lastBy = null;
      if (f.mind) minds.place(f, f.pad, t);
    });
    M.standAt = 0;
    M.dirty = true;
    sendFight(R);
  }
  /** A fighter goes down: by a knockout (`by`: the fighter who landed the last blow), the server's count, or leaving. */
  function down(R, f, by) {
    const M = R.match;
    if (!M || !f.alive) return;
    f.alive = false;
    f.hp = 0;
    f.downs++;
    if (by && by !== f) {
      by.kos++;
      M.tally[sideOf(R, by)].kos++;
    }
    M.dirty = true;
    M.events = [...(M.events ?? []), { e: "down", id: f.id, by: by?.id ?? null }].slice(-8);
    settle(R);
  }
  /** After anything that could end a round (a knockout, someone leaving): end it if one side is left. */
  function settle(R) {
    const M = R.match;
    if (!M || M.stage !== "fight") return sendFight(R);
    const list = [...M.fighters.values()];
    const w = roundWinner(list, MODES[R.mode].teams);
    // the last person down with computer fighters still at it: a moment more to watch, then the round is called
    if (!w && !M.standAt && !list.some((f) => f.alive && !f.npc)) M.standAt = clock() + (MODES[R.mode].teams ? COLOSSEUM.watchMs : COLOSSEUM.quietMs);
    if (w) endRound(R, w);
    else sendFight(R);
  }
  function endRound(R, w) {
    const M = R.match;
    M.stage = "break";
    M.stageAt = clock();
    M.roundWinner = w;
    if (w !== "draw" && Object.hasOwn(M.wins, w)) {
      M.wins[w]++;
      for (const f of M.fighters.values()) if (sideOf(R, f) === w) f.wins++;
    }
    M.results.push(w);
    if (w !== "draw" && random() < 0.6) {
      // (one of the round's winners has a word: their own lines, npcs.json)
      const who = [...M.fighters.values()].filter((f) => f.npc && f.alive && sideOf(R, f) === w)[0], text = who ? lineOf(draft.byId(who.npc), random) : "";
      if (text) emit(R, "chat", who, { msg: text });
    }
    // the match is over when a side has its rounds, or the rounds are played, or nobody's left to fight one side
    const sides = new Set([...M.fighters.values()].filter((f) => !f.gone).map((f) => sideOf(R, f)));
    M.walkover = sides.size < 2;
    M.winner = M.walkover ? ([...sides][0] ?? "draw") : matchWinner(M.wins, M.round, R.rounds, M.tally);
    M.dirty = true;
    sendFight(R);
  }
  function finish(R) {
    const M = R.match, t = clock(), xp = new Map(), npcs = hasNpcs(R);
    // the board and Universe XP: each Send ID that fought it out to the end (a fighter who left has nothing, and a fight
    // won by a walkover, the other side gone, is on nobody's board)
    if (q) {
      try {
        for (const f of M.fighters.values()) {
          if (!(f.account > 0) || f.gone) continue;
          const won = M.winner !== "draw" && sideOf(R, f) === M.winner;
          if (!M.walkover && !npcs) {
            q.record.run(f.account, won ? 1 : 0, f.kos, f.downs, Math.round(f.dmg), t);
            q.fight.run(f.account, won ? 1 : 0, f.kos, f.downs, Math.round(f.dmg), R.mode, M.results.length, t);
          }
          if (npcs && !(f.dmg > 0)) continue; // (stood there: nothing)
          xp.set(f.id, (score(f.account, "colosseumMatch", t) || 0) + (won ? score(f.account, "colosseumWin", t) || 0 : 0)); // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
        }
      } catch (e) {
        log(`colosseum: board: ${e.message}`);
      }
    }
    const lookOfId = (id) => R.members.find((p) => p.id === id)?.look ?? null;
    const table = [...M.fighters.values()].map((f) => ({ id: f.id, side: sideOf(R, f), name: f.name, team: f.team, wins: f.wins, kos: f.kos, downs: f.downs, dmg: Math.round(f.dmg), gone: f.gone, guest: !(f.account > 0) && !f.npc, ...(f.npc ? { npc: f.npc, colors: f.look?.colors ?? null } : {}), look: lookOfId(f.id), xp: xp.get(f.id) ?? 0 }));
    const res = { winner: M.winner, mode: R.mode, rounds: M.results.length, walkover: Boolean(M.walkover), ...(npcs ? { npcs: true } : {}), table, line: line(R, M) };
    // the computer fighters keep up with you: a little sharper after your win, a little easier after a loss
    if (npcs && M.winner !== "draw") R.level = clampN((R.level ?? FIRST_LEVEL) + ([...M.fighters.values()].some((f) => !f.npc && !f.gone && sideOf(R, f) === M.winner) ? 0.14 : -0.18), 0, 1);
    if (npcs) for (const p of R.members) p.level = R.level; // (theirs for the visit: the next fight starts from it)
    // what it was fought for: the winning side's fighters share it; a draw sends everyone their own back
    const stakes = R.table.finish(M.winner === "draw" ? [] : [...M.fighters.values()].filter((f) => sideOf(R, f) === M.winner).map((f) => f.account), (msg) => {
      for (const p of everyone(R)) send(p, { op: "stakes", stakes: msg });
    });
    if (R.cup) {
      // (a team fight: the winning side's all first; else a round won first, then takedowns, then the blows landed)
      const rows = [...M.fighters.values()].map((f) => ({ ...(f.npc ? { npc: f.npc } : { id: f.id }), out: f.gone, won: M.winner === "draw" ? 0 : Number(sideOf(R, f) === M.winner), wins: f.wins, kos: f.kos, dmg: Math.round(f.dmg) }));
      cupOver(R, cupRank(rows, M.fighters.size === 2 || MODES[R.mode].teams ? (a, b) => b.won - a.won : (a, b) => b.won - a.won || b.wins - a.wins || b.kos - a.kos || b.dmg - a.dmg), cups);
    }
    for (const p of everyone(R)) send(p, { op: "over", res, ...(stakes ? { stakes } : {}) });
    R.last = { line: res.line, winner: res.winner };
    for (const f of M.fighters.values()) if (f.npc) bye(R, f);
    draft.release(castKey(R));
    R.match = null;
    R.phase = "over";
    R.overAt = clock();
    saveDue = true; // (a fight that's over is never taken up again)
    for (const p of R.members) p.ready = false;
    log(`colosseum: party ${R.code}: ${res.line}`);
  }
  const sideName = (R, M, s) => (s === "draw" ? "A draw" : s[0] === "t" ? `${TEAMS[Number(s.slice(1))].name}` : M.fighters.get(Number(s.slice(1)))?.name ?? "Someone");
  function line(R, M) {
    if (M.winner === "draw") return `A draw after ${M.results.length} round${M.results.length > 1 ? "s" : ""}`;
    const w = M.wins[M.winner] ?? 0, rest = Math.max(0, ...Object.entries(M.wins).filter(([s]) => s !== M.winner).map(([, n]) => n));
    return `${sideName(R, M, M.winner)} wins ${w}–${rest}`;
  }
  /** The fight as everyone sees it: the round, its stage and time left, every fighter's state, the rounds won. */
  function fightView(R) {
    const M = R.match, t = R.heldAt ?? clock(); // (a fight that waits: its clock stands still with it)
    const len = M.stage === "count" ? COUNT_MS : M.stage === "fight" ? ROUND_MS : BREAK_MS;
    return {
      round: M.round, rounds: R.rounds, mode: R.mode, stage: M.stage, left: Math.max(0, M.stageAt + len - t),
      fighters: [...M.fighters.values()].map((f) => ({ id: f.id, side: sideOf(R, f), conn: f.conn, name: f.name, team: f.team, alive: f.alive, gone: f.gone, hp: shownHp(f.hp), mhp: Math.round(f.mhp), kos: f.kos, downs: f.downs, dmg: Math.round(f.dmg), wins: f.wins, pad: f.pad, ...(f.npc ? { npc: true, w: f.weapon } : {}) })),
      wins: M.wins, roundWinner: M.roundWinner, winner: M.stage === "break" ? M.winner : null, results: M.results,
      ...(M.events?.length ? { ev: M.events } : {}),
      ...holdView(R),
    };
  }
  function sendFight(R, only = null) {
    const M = R.match;
    if (!M) return;
    const view = fightView(R), f = only && M.fighters.get(keyOf(only));
    // (one fighter back on a new page: where they stood)
    if (f?.at && only.role === "fighter") view.back = { x: f.at.x, z: f.at.z };
    const msg = JSON.stringify({ op: "fight", f: view });
    for (const p of only ? [only] : everyone(R)) send(p, msg);
    if (!only) (M.sentAt = clock()), (M.dirty = false), (M.events = []);
  }

  // --- the fight's frames (the realm socket's room colosseum-<code>) -------------------------------------------------
  function frame(R, conn, e, p) {
    if (conn.guest ? !R.members.some((q) => !q.account && keyOf(q) === conn.seat) : !everyone(R).some((q) => q.account === conn.account)) return false; // (one who left the party: nothing more from it here)
    const M = R.match, t = clock();
    const f = M ? M.fighters.get(conn.guest ? conn.seat : conn.account) : null;
    if (f && !f.gone && !f.pl.closed) {
      if (f.conn !== conn.id) {
        if (f.conn != null) M.byConn.delete(f.conn);
        f.conn = conn.id;
        M.byConn.set(conn.id, f);
        M.dirty = true;
      }
    }
    if (e === "move" || e === "join") {
      if (!f) return true;
      const x = Number(p.x), z = Number(p.z), y = Number(p.y) || 0;
      if (Number.isFinite(x) && Number.isFinite(z)) {
        // (realm.mjs paced: a spot no hero could have got to since its last frame stands, and its blows wait 2 s)
        const step = paced(f.at ? { ...f.at, at: f.at.t } : null, x, z, t);
        // (`a`: its move, and when a swing began: a computer fighter gets its guard up at it)
        const a = Number(p.a) || 0, swings = a >= 70 && a <= 74;
        f.at = { x, z, y, t, a, swungAt: swings && a !== f.at?.a ? t : f.at?.swungAt ?? 0, hid: Boolean(p.hid), slack: step.slack, hold: step.jumped ? t + PACE.holdMs : f.at?.hold ?? 0 };
        // off the sand mid-round (a page that let its fighter out through a gate, up into the stands): down after 3 s
        if (M.stage === "fight" && R.heldAt == null && f.alive && !inSand(x, z, -0.5)) {
          f.offAt ??= t;
          if (t - f.offAt > FIGHT.fledMs) down(R, f, f.lastBy && t - f.lastBy.at < 5000 ? M.fighters.get(f.lastBy.account) : null);
        } else f.offAt = null;
      }
      // on the trapdoors: the page's own top health (held to what a hero can have), and full of it
      if (Number.isFinite(Number(p.mhp)) && M.stage === "count" && f.alive) (f.mhp = clampN(p.mhp, 20, COLOSSEUM.maxHp)), (f.hp = f.mhp), (f.srv = f.mhp);
      return true;
    }
    if (R.heldAt != null && (e === "hit" || e === "ouch" || e === "ko")) return false; // (it stands still)
    if (e === "hit") return hitOk(R, f, p, t);
    if (e === "ouch") {
      if (!f || !f.alive || M.stage !== "fight") return false;
      const dmg = clampN(p.dmg, 0, 500), hp = clampN(p.hp, 0, f.mhp);
      f.hp = hp;
      const by = !p.pet && f.lastBy && t - f.lastBy.at < 3000 ? M.fighters.get(f.lastBy.account) : null; // (a pet's blow credits nobody)
      if (by && dmg > 0) (by.dmg += dmg), (M.tally[sideOf(R, by)].dmg += dmg);
      if (p.res === "parry" && f.lastBy && t - f.lastBy.at < 1500) {
        const foe = M.fighters.get(f.lastBy.account);
        if (foe?.mind && foe.alive) minds.parried(foe, t), show(R, foe, t); // (its blow thrown back: it reels, open for a riposte)
      }
      M.dirty = true;
      if (hp <= 0) down(R, f, by);
      return true;
    }
    if (e === "ko") {
      if (!f || !f.alive || M.stage !== "fight") return false;
      const by = f.lastBy && t - f.lastBy.at < 5000 ? M.fighters.get(f.lastBy.account) : null;
      if (by?.npc) (p.by = by.conn), (p.byName = by.name); // (the socket only knows the blows pages sent)
      down(R, f, by);
      return true;
    }
    if (e === "smash" || e === "claim") return false; // (no hazards in a party's fight)
    return true; // chat, tomatoes
  }
  function hitOk(R, a, p, t) {
    const M = R.match;
    if (!a || !a.alive || M.stage !== "fight") return false;
    const b = M.byConn.get(Number(p.to));
    if (!b || b === a || !b.alive || (MODES[R.mode].teams && b.team === a.team)) return false;
    const fresh = (q) => q && t - q.t <= FIGHT.freshMs && onSand(q.x, q.z, q.y) && !q.hid;
    if (!fresh(a.at) || !fresh(b.at) || Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) > (p.magic ? FIGHT.spell : FIGHT.melee)) return false;
    if (t < a.at.hold) return false; // it only just appeared there
    const dmg = Number(p.dmg), cap = !(a.account > 0) ? COLOSSEUM.guestCap : realm?.hitCap ? realm.hitCap(a.account) : 100;
    if (!Number.isFinite(dmg) || dmg <= 0 || cap === null || dmg > cap) return false;
    if (t - a.lastHit < FIGHT.gapMs) return false;
    a.lastHit = t;
    b.lastBy = { account: a.account, at: t };
    if (b.mind) return onNpc(R, a, b, dmg, t), true;
    b.srv -= dmg * FIGHT.floor;
    if (b.srv <= 0) down(R, b, a);
    else queueMicrotask(() => petBack(R, b, a)); // (its pet answers after the blow goes out)
    return true;
  }
  /**
   * A blow that passed on one with a pet: once its cooldown the pet hits the attacker back, the same for every pet
   * (pets.mjs). Never a knockout: the server's floor keeps at least a point, the attacker's page holds its health over 0
   * (pets/rules.js petBlow) and owns up with an `ouch` marked pet, which credits nobody's damage.
   */
  function petBack(R, b, a) {
    const M = R.match;
    if (!M || R.heldAt != null || M.stage !== "fight" || !a.alive || !b.alive || a.conn == null || b.conn == null) return;
    const dmg = b.account > 0 ? pets?.pvp(b.account) : 0;
    if (!dmg) return;
    if (a.mind) (a.hp = Math.max(1, a.hp - dmg)), emit(R, "ouch", a, { dmg, hp: shownHp(a.hp), mhp: a.mhp, pet: true });
    else a.srv = Math.max(1, a.srv - dmg * FIGHT.floor);
    realm?.toRoom?.(roomOf(R.code), { e: "pet", p: { owner: b.conn, to: a.conn, dmg } });
  }

  // --- the computer fighters' half of a fight (colosseum-bots.mjs) -------------------------------------------------------
  /** A frame from one of them to the party's room, as a page's own would come. */
  function emit(R, e, f, p) {
    realm?.toRoom?.(roomOf(R.code), { e, id: f.conn, name: f.name, p: { ...p, id: f.conn, name: f.name } });
  }
  /** Where it is and what it's doing, when that's news. */
  function show(R, f, t) {
    const p = minds.frame(f, t);
    if (p) emit(R, "move", f, { room: roomOf(R.code), ...p });
  }
  /** It's gone from the sand (the fight is over, or someone live has its place). */
  const bye = (R, f) => emit(R, "leave", f, { npc: true });
  /** `a`'s blow on a computer fighter: through its own guard, and everyone sees what it cost. */
  function onNpc(R, a, b, raw, t) {
    const q = a.mind ?? a.at, M = R.match, was = b.hp;
    const { res, dmg } = minds.struck(b, { raw, x: q.x, z: q.z, t });
    const cost = Math.min(was, dmg);
    a.dmg += cost;
    M.tally[sideOf(R, a)].dmg += cost;
    M.dirty = true;
    emit(R, "ouch", b, { dmg, hp: shownHp(b.hp), mhp: b.mhp, res, by: a.conn });
    if (b.hp <= 0) emit(R, "ko", b, { by: a.conn, byName: a.name, weapon: "", magic: false }), down(R, b, a);
    if (R.match === M && b.mind) show(R, b, t);
  }
  /** Every party's computer fighters, CBOT.tickMs apart. */
  let lastStep = 0;
  function step() {
    const t = clock(), dt = Math.min(0.25, lastStep ? (t - lastStep) / 1000 : 0.1);
    lastStep = t;
    for (const R of [...rooms.values()]) try {
      const M = R.match;
      if (R.phase !== "live" || !M || R.heldAt != null || !hasNpcs(R)) continue;
      const list = [...M.fighters.values()];
      if (M.stage === "fight") {
        minds.step({
          list, teams: MODES[R.mode].teams, t, dt,
          emit: (e, f, p) => emit(R, e, f, p),
          onHit(f, g, { kind, raw }) {
            if (R.match !== M || M.stage !== "fight" || !g.alive || !f.alive) return;
            g.lastBy = { account: f.account, at: t };
            if (g.mind) return onNpc(R, f, g, raw, t);
            // a person takes it on their own page, through their own guard (and it counts here whatever the page says)
            if (g.conn == null || !g.at || t - g.at.t > FIGHT.freshMs) return;
            g.srv -= raw * FIGHT.floor * 0.5;
            emit(R, "hit", f, { to: g.conn, by: f.conn, dmg: raw, x: f.at.x, z: f.at.z, weapon: f.weapon.replace("_", " "), magic: false, kind });
            if (g.srv <= 0) down(R, g, f);
            else queueMicrotask(() => petBack(R, g, f));
          },
        });
        if (R.match === M && M.stage === "fight" && M.standAt && t >= M.standAt) endRound(R, roundWinner(list, MODES[R.mode].teams, true));
      } else for (const f of list) if (f.mind && f.alive) f.mind.a = 0;
      if (R.match === M) for (const f of list) if (f.mind && !f.gone) show(R, f, t);
    } catch (e) {
      broke(R, e);
    }
  }

  // --- the clock ------------------------------------------------------------------------------------------------------
  let lastTick = 0;
  /** A tournament's party (cupgame.mjs) before and after its fight: off when everyone's in, away once they've had the results. */
  function cupTick(R, t) {
    const n = R.members.filter((p) => !p.away).length;
    if (R.phase === "over") return t - R.overAt > CUPGAME.afterMs ? shut(R) : undefined;
    if (cupEmpty(R, n, t)) return cupOver(R, [], cups), shut(R);
    if (!cupReady(R, n, t)) return;
    if (cupAlone(R, R.members.map((p) => p.id), cups)) return shut(R);
    start(R);
  }
  function shut(R) {
    for (const p of everyone(R)) (p.room = null), send(p, { op: "room", room: null, you: p.id });
    close(R);
  }
  const CUP_SHARP = { easy: FIRST_LEVEL, normal: 0.45, hard: 0.85 };
  function openCup({ key, seats, level, way }) {
    const t = clock(), { mode, rounds } = cupWay(CUP_WAYS, way, seats, random);
    if (rooms.size >= COLOSSEUM.rooms) fail(503, "The Colosseum is full just now");
    const R = { code: newCode(), host: null, mode, rounds: Number(rounds), members: [], watchers: [], phase: "room", match: null, touched: t, overAt: 0, last: null, fill: false, quick: false, level: CUP_SHARP[level] ?? CUP_SHARP.normal, cup: { ...cupOf({ key, seats }, t), sides: Object.fromEntries(cupSides(seats, random)) } };
    R.table = tableFor(R);
    rooms.set(R.code, R);
    hookRoom(R);
    return R.code;
  }
  function tick() {
    const t = clock(), dt = lastTick ? Math.min(2000, t - lastTick) : 0;
    lastTick = t;
    if (saveDue || t - savedAt > KEEP.saveMs) save(t);
    for (const R of [...rooms.values()]) try {
      if (R.cup && R.phase !== "live") {
        cupTick(R, t);
        continue;
      }
      if (R.phase === "live") {
        if (waits(R, t, dt)) continue;
      } else for (const p of [...R.members]) if (p.away && t - Math.max(p.awayAt, R.overAt ?? 0) > COLOSSEUM.awayMs) leave(p);
      if (rooms.get(R.code) !== R) continue;
      const M = R.match;
      if (R.phase === "live" && M) {
        if (M.stage === "count" && t - M.stageAt >= COUNT_MS) {
          M.stage = "fight";
          M.stageAt = t;
          M.dirty = true;
          settle(R);
        } else if (M.stage === "fight" && t - M.stageAt >= ROUND_MS) endRound(R, roundWinner([...M.fighters.values()], MODES[R.mode].teams, true));
        else if (M.stage === "break" && t - M.stageAt >= BREAK_MS) {
          if (M.winner) finish(R);
          else if (coming(R).length && letIn(R)) start(R); // (a live fighter in a computer fighter's place: a fresh match)
          else nextRound(R);
        } else if (M.dirty || t - M.sentAt >= COLOSSEUM.stateMs) sendFight(R);
      } else if (R.phase === "over" && t - R.overAt > COLOSSEUM.overMs) {
        R.phase = "room";
        R.touched = t;
        // "Play again" on the results screen: whoever tapped it is ready already, so when every fighter did the next
        // fight starts now, with no second tap
        for (const p of R.members) (p.ready = R.table.free && Boolean(p.again) && !p.away), (p.again = false);
        R.table.again(); // (the rematch is for the same: everyone locks in again)
        letIn(R);
        push(R);
        maybeStart(R);
      } else if (R.phase === "room" && R.table.tick(t)) push(R);
      else if (R.phase === "room" && t - R.touched > COLOSSEUM.roomIdleMs) {
        for (const p of everyone(R)) say(p, "This party sat idle too long: start a new one."), (p.room = null), send(p, { op: "room", room: null, you: p.id });
        close(R);
      }
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ------------------------------------------------------------------------------------------------
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!bucket(pl, COLOSSEUM.opsPerSec)) return say(pl, "One thing at a time.");
    const R = pl.room;
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    switch (m.op) {
      case "new":
        return void make(pl, m);
      case "quick":
        return quick(pl, m);
      case "join":
        return enter(pl, m, false);
      case "watch":
        return enter(pl, m, true);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null, you: pl.id });
      case "team": {
        if (!R || R.phase !== "room" || pl.role !== "fighter" || !MODES[R.mode].teams) return;
        pl.team = m.team === 1 ? 1 : 0;
        pl.ready = false;
        return push(R);
      }
      case "ready":
        if (R?.phase === "over" && pl.role === "fighter") {
          // Play again, tapped on the results: kept for the room; once every fighter has tapped it the wait is over
          pl.again = Boolean(m.ready);
          if (R.members.every((p) => p.again && !p.away)) R.overAt = -Infinity;
          return;
        }
        if (!R || R.phase !== "room" || pl.role !== "fighter") return;
        if (m.ready && desk.notYet(R.table, pl.account, pl.blocked)) return say(pl, desk.notYet(R.table, pl.account, pl.blocked));
        pl.ready = Boolean(m.ready);
        R.touched = clock();
        push(R);
        if (pl.ready && R.members.every((p) => p.ready)) {
          const why = blocked(R);
          if (why) for (const p of R.members) say(p, why);
        }
        return maybeStart(R);
      case "stake":
        // the host's pick: bragging rights, Send Power, or practice $SEND or ETH, and an amount
        if (!R || R.phase !== "room" || R.table.starting) return;
        if (R.host !== pl) return say(pl, "The party's host picks what it fights for.");
        R.touched = clock();
        return void R.table.set(m.kind, m.amount, { accounts: R.members.map((p) => p.account), blocked: pl.blocked }).then((no) => no && say(pl, no)).catch((e) => (log(`colosseum: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
      case "locked": {
        if (!R || R.phase !== "room" || R.table.free || pl.role !== "fighter") return;
        if (pl.blocked) return say(pl, BLOCKED_TEXT);
        const still = () => pl.room === R && pl.role === "fighter";
        return void R.table.lockIn(pl.account, { ip: pl.ip, still }).then((r) => {
          if (!still()) return;
          if (!r.ok && (r.text || r.need)) send(pl, { op: "say", text: r.text ?? "That didn't work: try again.", ...(r.need ? { need: r.need } : {}) });
          if (r.ok && m.ready) pl.ready = true;
          push(R);
          maybeStart(R);
        });
      }
      case "lock":
        // the host locks the party to who is in it now (fighters and stands), or opens it again; the lock is the
        // party's, so it passes with the host when they leave
        if (!R) return;
        if (R.host !== pl) return say(pl, "The party's host locks and unlocks it.");
        R.locked = m.on === true;
        R.touched = clock();
        return push(R);
      case "set": {
        if (!R || R.phase !== "room") return;
        if (R.host !== pl) return say(pl, "The party's host picks the mode and the rounds.");
        const mode = MODE_IDS.includes(m.mode) ? m.mode : R.mode;
        if (R.table.starting) return;
        if (R.members.length > MODES[mode].max) return say(pl, `${MODES[mode].name} is for ${MODES[mode].max} fighters: there are ${R.members.length} here.`);
        R.mode = mode;
        if (ROUNDS.includes(Number(m.rounds))) R.rounds = Number(m.rounds);
        // computer fighters in the empty places: never when it's fought for something
        if (typeof m.fill === "boolean") {
          if (m.fill && !R.table.free) return say(pl, "Computer fighters only join fights for bragging rights: set the stake to nothing first.");
          R.fill = m.fill;
        }
        for (const p of R.members) p.ready = false;
        return push(R);
      }
      default:
        return say(pl, "Unknown.");
    }
  }
  /** A page's socket: who it is (a Send ID's name, else a guest), then its messages. */
  async function connect(ws, req, identify) {
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, role: null, team: 0, ready: false, closed: false, alive: true, missKey: `colosseum:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, ops: { n: COLOSSEUM.opsPerSec * 2, at: clock() } };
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
    const mayRead = frameGate(ws, FRAMES.colosseum, clock); // (a flood is cut off before anything is read: frames.mjs)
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
        if (!(e instanceof HttpError)) log(`colosseum: ${e.message}`);
      }
    });
    try {
      const who = (await identify?.(req)) ?? null;
      if (who?.account) (pl.account = who.account), (pl.name = String(who.name ?? `Send ID #${who.account}`).slice(0, 32));
    } catch {}
    if (pl.cup && !pl.account) pl.name = pl.cup.name;
    pl.blocked = placeBlocked(placeOf(req));
    send(pl, { op: "hello", you: pl.id, name: pl.name, guest: !pl.account, sendId: pl.account || null, ...(pl.blocked ? { stakesBlocked: true } : {}) });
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
    tick,
    step,
    leave,
    rooms,
    /** A party (any phase) holds this code. */
    has: (code) => rooms.has(normCode(code)),
    /** Send Tournaments' side of it (cupgame.mjs). */
    cup: { games: ["colosseum"], most: () => MODES.ffa.max, ways: () => CUP_WAYS, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The party `account` fights in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account) {
      const R = account ? [...rooms.values()].find((x) => x.members.some((p) => p.account === account)) : null;
      return R ? { code: R.code, live: R.phase === "live", away: R.members.some((p) => p.away && p.account === account) } : null;
    },
    save,
    load,
    /** How many parties are fighting now. */
    live: () => [...rooms.values()].filter((R) => R.phase === "live").length,
    /** The board for a span (rank.js SPANS): the top ten by party wins (then knockouts), and yours. */
    board(account = 0, span = "all") {
      const live = [...rooms.values()].filter((R) => R.phase === "live").length;
      if (!q) return { span, board: [], mine: null, live };
      const from = spanStart(span, clock()), mine = account ? { ...q.mine.get(account, from) } : null;
      return { span, board: q.board.all(from).map((r) => ({ ...r })), mine: mine?.played ? mine : null, live };
    },
    start() {
      load();
      timers = [setInterval(tick, COLOSSEUM.tickMs), setInterval(step, CBOT.tickMs), setInterval(ping, COLOSSEUM.pingMs)];
    },
    stop() {
      if (timers.length) save();
      for (const t of timers) clearInterval(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/colosseum: the Colosseum's board (and your record). */
export async function colosseumRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/colosseum") return false;
  if (!m.colosseum) fail(503, "The Send Colosseum isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metacolosseum:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.colosseum.board(who.account, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  return sendJson(res, 200, { ...b, board: await Promise.all(b.board.map(async (r) => ({ ...r, name: await name(r.account) }))) });
}
