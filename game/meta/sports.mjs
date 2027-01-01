/**
 * Send Sports' server half (UNIVERSE.md §4 "Send Sports"), for one chain. Every sport is played on a page of its own
 * (/soccer, /hockey, /tennis, /volleyball, /bowling, /basketball, /baseball, /football: public/sendsports/) by party
 * code, the way Send Golf is; the stadium islands in the Universe are their pictures now, a kiosk at each opening its page.
 *
 * - **A room**: a party's code (six letters, public/js/partycode.js; one code space with Send Golf's parties: one code is one party), its
 *   sport, its host, the side size (as many a side as the professionals play it with; tennis: singles or doubles) and the NPCs' level,
 *   and up to that many players a side: NPCs have every place left. Everyone taps Ready; the match starts when everyone in the room is. "Play vs NPCs" is a room of
 *   one that starts at once.
 * - **A match**: this server steps it at 30 Hz with the sport's own rules (public/js/meta/sports/rules/<sport>.js),
 *   NPCs filling every empty place; the pages send only their sticks and buttons and get a snapshot of every step (30 a second: a press is on the
 *   screen within about a tenth of a second; the page draws one gap behind them, view.js). One
 *   who leaves mid-match is played by an NPC. After it, the result, then the room again for a rematch.
 * - **Ratings**: Elo per Send ID per sport (against the other side's rating), a board per sport.
 * - **The ready room** (owner, 2026-12-02: "show the other player's sendlings when they have joined the party link and
 *   show when everyone is ready, only start the game once everyone has hit ready"): each member's Send ID number and
 *   active Sendling's look (sendlings.mjs lookOf) go out with the room; the match starts only when every member is
 *   ready (the host can't force it). A Send ID whose page drops while the room waits keeps its place AWAY_MS (a reload
 *   comes straight back to it, with its side, Ready and stake).
 * - **Stakes** (stakes.mjs, every sports game's): the host picks bragging rights (free), Send Power, or practice $SEND or
 *   ETH, and an amount; each player locks the same in, and Ready counts only once they have. The winning side shares it,
 *   a tie gives everyone their own back. A player who leaves before the match gets theirs back; a host who leaves, a lock
 *   window that runs out and an empty room call it off.
 * - **A match is played to its end** (keep.mjs): a player whose page drops keeps their place till it's over, an NPC
 *   playing it meanwhile, and takes it back with the page's token or their Send ID. With nobody's page there the match
 *   waits (ten minutes), and a server restart takes every room up again where it stood. Only Leave gives a place up.
 * - The socket, GET /api/rh/sports (WebSocket; ?sport= the page's), says {op: new | solo | join | side | ready | set |
 *   stake | locked | leave | in}; the server answers {op: hello | seat | room | snap | over | say | elsewhere | gone}.
 *
 * Tables (PRIVACY.md): sport_matches, sport_players, sport_ratings, sport_pots, live_games (keep.mjs).
 */
import { KEEP as HOLD, createShelf, fillIn, hashToken, newToken, plain } from "./keep.mjs";
import { BLOCKED_TEXT, createStakes, placeBlocked, placeOf } from "./stakes.mjs";
import { HttpError, LIMIT, MIN, fail, ipTag, noteRefusal, sendJson } from "../sendrh/util.mjs";
import { SPORTS_REGION } from "../public/js/meta/sports/stadiums.js";
import { RULES } from "../public/js/meta/sports/rules/index.js";
import { LEVEL_IDS, TICK, eloP, sideRating } from "../public/js/meta/sports/core.js";
import { lineOf } from "../public/js/meta/npc-draft.js";
import { DRAFT } from "./cast.mjs";
import { CUPGAME, CUP_OFF, cupEmpty, cupIn, cupLate, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupPeople, cupRank, cupReady, cupSides, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";
import { gameTotal, scorecard } from "../public/js/meta/sports/rules/bowling.js";
import { spanOf, spanStart } from "../public/js/results/rank.js";
import { FRAMES, frameGate } from "./frames.mjs";
import { createRewind, goOf, handOf } from "./sports-rewind.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, makeCode, readCode } from "../public/js/partycode.js";

export { SPORTS_REGION };
export const SPORTS_SCHEMA = `
-- one row per match (score: JSON [a, b]; winner 0 | 1 | -1 a draw); field is the room's code
CREATE TABLE IF NOT EXISTS sport_matches (id INTEGER PRIMARY KEY, field TEXT NOT NULL, sport TEXT NOT NULL, size INTEGER NOT NULL, level TEXT NOT NULL, booking INTEGER, started INTEGER NOT NULL, ended INTEGER, winner INTEGER, score TEXT, line TEXT, humans INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS sport_matches_sport ON sport_matches(sport, ended);
CREATE TABLE IF NOT EXISTS sport_players (match INTEGER NOT NULL, account INTEGER NOT NULL, side INTEGER NOT NULL, PRIMARY KEY (match, account));
-- each Send ID's rating per sport (Elo, starting at 1000)
CREATE TABLE IF NOT EXISTS sport_ratings (account INTEGER NOT NULL, sport TEXT NOT NULL, rating REAL NOT NULL, played INTEGER NOT NULL, won INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, sport));
`;
/**
 * Each Send ID's own score in a match (sport_players.score: a bowler's game), added to saves from before it; a finished
 * one-a-side bowling match from before it had its one bowler's game as its side's score, so that's theirs.
 */
function addScoreColumn(db) {
  try {
    db.exec("ALTER TABLE sport_players ADD COLUMN score INTEGER");
  } catch {} // (it's there)
  db.exec("UPDATE sport_players SET score = (SELECT json_extract(m.score, '$[' || sport_players.side || ']') FROM sport_matches m WHERE m.id = sport_players.match) WHERE score IS NULL AND match IN (SELECT id FROM sport_matches WHERE sport = 'bowling' AND size = 1 AND ended IS NOT NULL AND score IS NOT NULL)");
}
export const SPORTS = {
  // a tournament's match is called as it stands after this many minutes (its longest game by computer players, and a quarter over; bowling's grows with its bowlers)
  cupMin: { soccer: 12, football: 12, volley: 10, tennis: 14, hockey: 15, hoops: 18, slugger: 23, bowling: 6 }, cupBowlerMin: 5,
  snapEvery: 1, overMs: 12_000, roomIdleMs: 20 * MIN, rooms: 500, K: 32, inPerSec: 40, opsPerSec: 6, pingMs: 25_000, awayMs: 30_000,
  // of the 500 stadiums, at most this many for games with no Send ID in them (a guest's practice game, a guests'
  // party): the other 350 are always a Send ID's to take. When the guests' share is full, a new guest game takes the
  // place of the guest game that has gone longest with no input (a minute at least); when every stadium is taken, a
  // Send ID's new game takes the place of the quietest guest game
  guestRooms: 150,
  guestQuietMs: 60_000,
};
export { BLOCKED_PLACES, BLOCKED_TEXT, POWER, STAKES, STAKE_CURRENCY, placeBlocked, placeOf, toWei } from "./stakes.mjs";
/** The sports with pages of their own (Send Putt became Send Golf: /golf). */
export const PLAYABLE = Object.keys(RULES).filter((s) => s !== "putt");
/** A party's code as typed: six letters, any case, spaces taken off (partycode.js). */
export const normCode = readCode;
// the events a page hears about (for its sounds and its line)
const KEEP = new Set(["goal", "score", "point", "game", "over", "whistle", "period", "overtime", "shootout", "soShot", "save", "strike", "spare", "split", "clock", "gutter", "homer", "out", "run", "walk", "holed", "hole", "serve", "fault", "block", "steal", "catch", "tiebreak", "side", "hit", "contact", "shot", "pass", "pin", "bowl", "putt", "bounce", "tackle", "check", "rim", "net", "spike", "set", "swingMiss", "ball", "foul", "thrownOut", "down", "first", "td", "fg", "xp", "kick", "punt", "sack", "int", "fumble", "snap", "safety", "turnover", "incomplete", "airball", "board", "crossover", "won", "mitt", "hbp", "bobble"]);

/**
 * @param o.db the net's meta store (store.mjs); the sports tables are made here
 * @param o.codeTaken (code) → the page of another kind of party holding that code ("golf", "colosseum"; true: golf), else false
 */
export function createSports({ db, clock = Date.now, log = () => {}, random = Math.random, codeTaken = () => false, chain = null, stakesOn = false, stakes = null, looksOf = null, draft = DRAFT, score = () => 0, misses = createCodeMisses({ clock }), cups = null } = {}) {
  db.exec(SPORTS_SCHEMA);
  addScoreColumn(db);
  const q = {
    rating: db.prepare("SELECT rating, played, won FROM sport_ratings WHERE account = ? AND sport = ?"),
    setRating: db.prepare("INSERT INTO sport_ratings (account, sport, rating, played, won, at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(account, sport) DO UPDATE SET rating = excluded.rating, played = played + 1, won = won + excluded.won, at = excluded.at"),
    ratingsOf: db.prepare("SELECT sport, rating, played, won FROM sport_ratings WHERE account = ?"),
    matchIn: db.prepare("INSERT INTO sport_matches (field, sport, size, level, booking, started, humans) VALUES (?, ?, ?, ?, NULL, ?, ?)"),
    matchOut: db.prepare("UPDATE sport_matches SET ended = ?, winner = ?, score = ?, line = ? WHERE id = ?"),
    player: db.prepare("INSERT OR IGNORE INTO sport_players (match, account, side) VALUES (?, ?, ?)"),
    playerScore: db.prepare("UPDATE sport_players SET score = ? WHERE match = ? AND account = ?"),
    unplayer: db.prepare("DELETE FROM sport_players WHERE match = ? AND account = ?"),
    // the boards (only matches played to their end, only Send IDs, since a span's start): a sport's most wins (then the
    // fewest games for them, then who got there first), and bowling's best single game (a tie: the one bowled first)
    wins: db.prepare("SELECT p.account, SUM(m.winner = p.side) AS won, COUNT(*) AS played, MAX(m.ended) AS last FROM sport_players p JOIN sport_matches m ON m.id = p.match WHERE m.sport = ? AND m.ended IS NOT NULL AND m.winner IS NOT NULL AND m.ended >= ? GROUP BY p.account HAVING won > 0 ORDER BY won DESC, played ASC, last ASC, p.account ASC LIMIT 10"),
    bestGame: db.prepare("SELECT account, best, ended, played FROM (SELECT p.account, p.score AS best, m.ended, COUNT(*) OVER (PARTITION BY p.account) AS played, ROW_NUMBER() OVER (PARTITION BY p.account ORDER BY p.score DESC, m.ended ASC, m.id ASC) AS k FROM sport_players p JOIN sport_matches m ON m.id = p.match WHERE m.sport = ? AND m.ended IS NOT NULL AND p.score IS NOT NULL AND m.ended >= ?) WHERE k = 1 ORDER BY best DESC, ended ASC, account ASC LIMIT 10"),
  };
  const rooms = new Map(); // code → room
  const players = new Set();
  let seq = 0, ticks = 0, timers = [], savedAt = 0, saveDue = false;
  const shelf = createShelf({ db, game: "sports", clock, log });

  const send = (pl, obj) => {
    if (pl.closed) return;
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { op: "say", text });
  const ratingOf = (account, sport) => q.rating.get(account, sport)?.rating ?? 1000;
  const bucket = (pl, k, per) => {
    const b = pl.buckets[k], t = clock();
    b.n = Math.min(per * 2, b.n + ((t - b.at) / 1000) * per);
    b.at = t;
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  };
  const sizes = (sport) => RULES[sport].SPORT.sizes;
  const clampSize = (sport, n) => Math.max(sizes(sport)[0], Math.min(sizes(sport)[1], Math.round(Number(n)) || RULES[sport].SPORT.real));

  // --- rooms --------------------------------------------------------------------------------------------------------
  function newCode() {
    for (let k = 0; k < 40; k++) {
      const code = makeCode(random);
      if (!rooms.has(code) && !codeTaken(code)) return code;
    }
    fail(503, "no free code just now: try again");
  }
  /** A room as everyone in it sees it. */
  function view(R) {
    const M = R.match;
    return {
      code: R.code, sport: R.sport, host: R.host?.id ?? null, size: R.size, level: R.level, phase: R.phase, solo: R.solo, locked: Boolean(R.locked), ...(R.cup ? { cup: true } : {}),
      members: R.members.map((p) => ({ id: p.id, name: p.name, side: p.side, ready: p.ready, guest: !p.account, sendId: p.account || null, sendling: p.look ?? null, locked: R.table.isIn(p.account), away: Boolean(p.away), canStake: Boolean(p.account) && !p.blocked })),
      stake: R.table.view(),
      stakes: desk.limits(),
      ...(M ? { live: { id: M.id, size: M.S.size, level: M.S.level, pre: M.pre, roster: M.roster, rv: M.rv } } : {}),
      ...(R.last ? { last: R.last } : {}),
      ...holdView(R),
    };
  }
  /** A match that's waiting for someone to be back, or counting in again (the page says so over the field). */
  function holdView(R) {
    if (R.phase !== "live") return {};
    if (R.heldAt != null) return { hold: { for: R.members.filter((p) => p.away).map((p) => p.name) } };
    const ms = (R.goAt ?? 0) - clock();
    return ms > 0 ? { hold: { ms } } : {};
  }
  function push(R) {
    const v = view(R);
    for (const p of R.members) send(p, { op: "room", room: v, you: p.id });
  }
  // --- whose stadiums (SPORTS.guestRooms) ----------------------------------------------------------------------------
  const guestRoom = (R) => !R.cup && R.members.every((p) => !p.account);
  const quietSince = (R) => R.active ?? R.touched;
  /** The guest game that has gone longest with no input (`quietMs` at least), other than `not`; or null. */
  function quietestGuestRoom(t, quietMs, not = null) {
    let out = null;
    for (const R of rooms.values()) if (R !== not && guestRoom(R) && t - quietSince(R) >= quietMs && (!out || quietSince(R) < quietSince(out))) out = R;
    return out;
  }
  function closeRoom(R, why) {
    for (const p of [...R.members]) say(p, why), leave(p), send(p, { op: "room", room: null, you: p.id });
  }
  /** A stadium for `pl`'s new game, making room among the guests' games if it must; false (told why) when there is none. */
  function stadiumFor(pl) {
    const t = clock(), mine = pl.room && pl.room.members.length === 1 ? pl.room : null; // (their own game ends as the new one starts)
    if (!pl.account) {
      let n = 0;
      for (const R of rooms.values()) if (R !== mine && guestRoom(R)) n++;
      if (n >= SPORTS.guestRooms) {
        const out = quietestGuestRoom(t, SPORTS.guestQuietMs, mine);
        if (!out) return noteRefusal(LIMIT.sportsGuests), say(pl, "The practice stadiums are full just now: sign up (free) and one is always yours, or try again in a minute."), false;
        closeRoom(out, "This game sat quiet while the stadiums were full, so it made room: start another any time.");
      }
    }
    if (rooms.size - (mine ? 1 : 0) >= SPORTS.rooms) {
      const out = pl.account ? quietestGuestRoom(t, 0, mine) : null;
      if (!out) return say(pl, "The stadiums are full just now: try again in a minute."), false;
      closeRoom(out, "The stadiums are full, so this game made room for a signed-in player: sign up (free) to keep yours.");
    }
    return true;
  }
  const tableFor = (R, kept = null) => desk.table({ code: R.code, game: R.sport, seats: () => 2 * R.size, push: () => rooms.get(R.code) === R && push(R), reset: () => R.members.forEach((p) => (p.ready = false)), live: () => rooms.get(R.code) === R, kept });
  /** `pl`'s own place in room R: the token its page keeps, to be back in it whatever happens to the page. */
  function giveSeat(R, pl) {
    const { token, hash } = newToken();
    pl.token = hash;
    send(pl, { op: "seat", code: R.code, sport: R.sport, token });
  }
  /** A Send ID in another game now: the one its page dropped out of goes on without it. */
  function letGo(pl, but = null) {
    if (!pl.account) return;
    for (const R of [...rooms.values()]) {
      const old = R === but ? null : R.members.find((p) => p.away && p.account === pl.account);
      if (old) leave(old);
    }
  }
  function make(pl, m, solo = false) {
    const sport = String(m.sport ?? "");
    if (!PLAYABLE.includes(sport)) return say(pl, "That isn't a sport here.");
    if (!stadiumFor(pl)) return;
    leave(pl);
    letGo(pl);
    const t = clock(), size = clampSize(sport, m.size ?? RULES[sport].SPORT.real);
    const R = { code: newCode(), sport, host: pl, size, level: LEVEL_IDS.includes(m.level) ? m.level : "pro", members: [pl], phase: "room", match: null, solo, touched: t, overAt: 0, last: null };
    R.table = tableFor(R);
    Object.assign(pl, { room: R, side: 0, ready: false });
    rooms.set(R.code, R);
    giveSeat(R, pl);
    if (solo) return start(R);
    lookFor(pl);
    desk.warm(() => rooms.get(R.code) === R && push(R));
    push(R);
  }
  function join(pl, m) {
    const code = normCode(m.code), R = rooms.get(code);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    if (R?.members.includes(pl)) return push(R);
    // yours already: with its page's token, or (a Send ID) from any page, once that page has dropped or a match is on
    const token = typeof m.token === "string" && m.token ? hashToken(m.token.slice(0, 64)) : null;
    const mine = R && ((token && R.members.find((p) => p.token === token)) || (pl.account && R.members.find((p) => p.account === pl.account && (p.away || R.phase === "live"))) || (R.cup && pl.cup?.key === R.cup.key && R.members.find((p) => cupSeatOf(R, p.id) === pl.cup.seat)));
    if (mine) return takePlace(R, mine, pl);
    // wrong codes are counted (codemiss.mjs): past ten in ten minutes a page is told to wait, and nothing about the code
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    if (!R) {
      misses.miss(...missKeys(pl), code);
      if (m.back) return send(pl, { op: "gone", code }); // (a page asking for its old game, over by now)
      const page = codeTaken(code);
      return page ? send(pl, { op: "elsewhere", code, page: page === true ? "golf" : page }) : say(pl, `No party has the code ${code}: check the letters.`);
    }
    if (m.sport && m.sport !== R.sport) return misses.miss(...missKeys(pl), code), send(pl, { op: "elsewhere", code, sport: R.sport });
    // its host locked it ({ op: "lock" }): nobody new gets in (one of its own coming back took their place above)
    if (m.back) return send(pl, { op: "gone", code });
    if (R.locked) return say(pl, PARTY_LOCKED);
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (R.solo) return say(pl, `Party ${code} is a practice game.`);
    if (R.phase === "live") return say(pl, `Party ${code} is in a match: join when it's over.`);
    if (R.members.length >= 2 * R.size) return say(pl, `Party ${code} is full (${R.size} a side).`);
    if (!R.table.free && !pl.account) return say(pl, `Party ${code} plays for a stake: sign up (free) to join it, or start a party of your own.`);
    leave(pl);
    letGo(pl, R);
    const count = (s) => R.members.filter((p) => p.side === s).length;
    Object.assign(pl, { room: R, side: count(1) < count(0) ? 1 : 0, ready: false });
    if (R.cup) cupIn(R, pl.id, pl), (pl.side = R.cup.sides[pl.cup.seat] ?? pl.side);
    R.members.push(pl);
    R.touched = clock();
    giveSeat(R, pl);
    lookFor(pl);
    push(R);
  }
  /**
   * `pl` (the same player, on a new page) takes the place `old` has in room R: its id there too, so the match, the
   * ratings and the roster know them as before. (Its other page, if that one is still open, is let go.)
   */
  function takePlace(R, old, pl) {
    if (old === pl) return push(R);
    leave(pl);
    const { id, side, ready, again, look } = old;
    old.room = null;
    if (!old.closed) {
      old.id = ++seq;
      say(old, "You picked this game up on another page.");
      send(old, { op: "room", room: null, you: old.id });
    }
    Object.assign(pl, { id, room: R, side, ready, again, look: look ?? pl.look, away: false });
    if (!pl.account) pl.name = old.name;
    R.members[R.members.indexOf(old)] = pl;
    if (R.host === old) R.host = pl;
    R.touched = clock();
    giveSeat(R, pl);
    const M = R.match;
    if (M?.players.delete(old)) {
      M.players.add(pl);
      M.callsSent?.delete(old);
      playOn(R, pl);
    }
    push(R);
    if (M) send(pl, { op: "snap", s: RULES[R.sport].snap(M.S), line: RULES[R.sport].result(M.S).line });
  }
  /** A page dropped: its place is kept (keep.mjs), an NPC playing it while a match is on. */
  function dropped(pl) {
    const R = pl.room;
    if (!R) return;
    pl.away = true;
    pl.awayAt = clock();
    if (R.match?.players.has(pl)) standIn(R, pl);
    if (R.match && R.members.every((p) => p.away)) R.heldAt ??= clock(); // (nobody there: the match waits from now)
    push(R);
  }
  /** Its active Sendling's look (sendlings.mjs), read once a page, then the room again. */
  function lookFor(pl) {
    if (!pl.account || !looksOf || pl.look !== undefined) return;
    pl.look = null;
    Promise.resolve(looksOf(pl.account))
      .then((l) => {
        pl.look = l ?? null;
        if (pl.room && l) push(pl.room);
      })
      .catch(() => {});
  }
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    R.members = R.members.filter((p) => p !== pl);
    if (R.match?.players.has(pl)) npcTakesOver(R, pl);
    pl.room = null;
    if (R.cup && R.members.length && R.members.every((p) => p.never)) return [...R.members].forEach(leave); // (nobody left but those who never came)
    if (R.cup && !R.members.length && R.phase === "room") return; // (a tournament's party waits for its players: cupTick)
    if (!R.members.length) {
      rooms.delete(R.code);
      saveDue = true;
      draft.release(castKey(R));
      return R.table.drop("the party emptied");
    }
    const wasHost = R.host === pl;
    if (wasHost) R.host = R.members[0];
    // before the match: the host's leaving calls the stake off for everyone; anyone else's stake goes back to them
    if (R.phase !== "live" && R.table.pot) {
      if (wasHost) R.table.off("the host left", `${pl.name} (the host) left: every stake went back.`);
      else R.table.out(pl.account);
    }
    push(R);
    maybeStart(R);
  }
  function maybeStart(R) {
    if (R.cup || R.phase !== "room" || R.starting || !R.members.length || !R.members.every((p) => p.ready && !p.away)) return;
    if (R.table.free) return start(R);
    if (!R.table.pot || !R.members.every((p) => R.table.isIn(p.account))) return;
    if (R.members.length < 2) return; // (locked in first: ready, and waiting for a Fren to play)
    if (![0, 1].every((s) => R.members.some((p) => p.side === s))) {
      for (const p of R.members) p.ready = false;
      say(R.host, "It takes players on both sides: someone switches sides first.");
      return push(R);
    }
    R.starting = true;
    R.table.begin(R.members.map((p) => ({ account: p.account, name: p.name }))).then((ok) => {
      R.starting = false;
      if (rooms.get(R.code) !== R || R.phase !== "room") return;
      if (ok) return start(R);
      for (const p of R.members) (p.ready = false), say(p, "The pot couldn't start just now: tap Ready again.");
      push(R);
    });
  }

  // --- what a party plays for (stakes.mjs) -------------------------------------------------------------------------------
  const desk = stakes ?? createStakes({ db, chain, stakesOn, clock, log });
  /** The host's pick: bragging rights (free), Send Power, or practice $SEND / ETH, and an amount. */
  async function setStake(pl, R, m) {
    if (R.host !== pl) return say(pl, "The party's host picks what it plays for.");
    const no = await R.table.set(m.kind, m.amount, { accounts: R.members.map((p) => p.account), blocked: pl.blocked });
    if (no) say(pl, no);
  }
  /** `pl` locks in (Send Power), or their page says its stake went in (the chain's seat says so, or not). */
  async function checkLocked(pl, R, ready = false) {
    if (!R.table.pot || !pl.account) return;
    const r = await R.table.lockIn(pl.account, { ip: pl.ip, still: () => pl.room === R });
    if (pl.room !== R) return;
    if (!r.ok && (r.text || r.need)) send(pl, { op: "say", text: r.text ?? "That didn't work: try again.", ...(r.need ? { need: r.need } : {}) });
    if (r.ok && ready && !pl.blocked) pl.ready = true;
    push(R);
    maybeStart(R);
  }

  // --- matches ------------------------------------------------------------------------------------------------------
  function start(R) {
    const rules = RULES[R.sport], t = clock();
    const sides = [0, 1].map((s) => R.members.filter((p) => p.side === s).map((p) => ({ key: String(p.id), name: p.name })));
    const S = rules.create({ size: R.size, level: R.level, sides, seed: Math.floor(random() * 2 ** 31) });
    // every NPC place: a Sendy Universe NPC from the server's draft, none of them playing anywhere else (their level is the match's)
    // a tournament's computer players first, each on their own side (in the field, not in goal, where there's a choice)
    for (const s of cupNpcs(R)) {
      const free = S.ath.filter((a) => !a.human && !a.npc && a.side === R.cup.sides[s.seat]), a = free.find((x) => x.role !== "gk") ?? free[0];
      if (a) castAs(a, { id: s.npc, name: s.name });
    }
    const npcs = S.ath.filter((a) => !a.human && !a.npc);
    draft.take(castKey(R), npcs.length).forEach((c, k) => castAs(npcs[k], c));
    const ratings = Object.fromEntries(R.members.map((p) => [String(p.id), p.account ? ratingOf(p.account, R.sport) : 1000]));
    const places = (s) => S.ath.filter((a) => a.side === s);
    const pre = eloP(sideRating(places(0), R.level, ratings), sideRating(places(1), R.level, ratings));
    const id = Number(q.matchIn.run(R.code, R.sport, S.size, R.level, t, R.members.length).lastInsertRowid);
    for (const p of R.members) if (p.account) q.player.run(id, p.account, p.side);
    const staked = R.table.playing;
    R.match = {
      id, S, pre, order: S.humans.map((h) => h.key), bench: new Map(), players: new Set(R.members), accounts: R.members.filter((p) => p.account).map((p) => p.account), inputs: {}, events: [], ratings, rv: 0,
      // (a human's place plays as the Sendling they chose: its look, as the ready room shows it, under the kit)
      roster: S.ath.map((a) => ({ side: a.side, name: a.name, human: Boolean(a.human), id: a.human ? Number(a.key) : null, gk: a.role === "gk", ...npcCard(a), ...(a.human ? sendlingCard(R, a) : {}) })),
      // who put up what the match is for, and on which side (one who leaves mid-match is played by an NPC and keeps theirs in)
      ...(staked ? { stakers: R.members.map((p) => ({ account: p.account, side: p.side })) } : {}),
    };
    R.phase = "live";
    R.touched = t;
    Object.assign(R, { heldAt: null, waitTill: 0, goAt: 0 });
    push(R);
    cupOn(R, ((SPORTS.cupMin[R.sport] ?? 15) + (R.sport === "bowling" ? R.size * SPORTS.cupBowlerMin : 0)) * MIN, cups, t);
    log(`sports: match ${id} (${R.code}): ${R.sport} ${S.size} a side, ${R.level}, ${R.members.length} human(s)`);
  }
  /** The room's hold on the draft (the room itself, one match at a time: unique on this server, whatever its code). */
  const castKey = (R) => R;
  const castAs = (a, c) => Object.assign(a, { name: c.name, npc: c.id });
  const npcCard = (a) => (a.npc ? { npc: a.npc, colors: draft.byId(a.npc)?.colors ?? null } : {});
  /** A human's place: the look of the Sendling they chose to play as (lookFor), when they have one. */
  const sendlingCard = (R, a) => {
    const look = R.members.find((p) => String(p.id) === String(a.key))?.look;
    return look ? { sendling: look } : {};
  };
  /** A player whose page is away: an NPC plays their place, which stays theirs (their name, their Sendling). */
  function standIn(R, pl) {
    const M = R.match, S = M.S, key = String(pl.id), h = S.humans.find((x) => x.key === key);
    M.hands?.back.clear();
    if (h) M.bench.set(key, h);
    S.humans = S.humans.filter((x) => x.key !== key);
    for (const a of S.ath) if (a.key === key) a.human = false;
    delete M.inputs[key];
    const r = M.roster.find((x) => x.id === pl.id);
    if (r) r.away = true;
    M.rv++;
  }
  /** Back: they play their own athlete again (or, in a sport where a mate took control of it, the nearest one free). */
  function playOn(R, pl) {
    const M = R.match, S = M.S, key = String(pl.id), h = M.bench.get(key);
    if (!h) return;
    M.bench.delete(key);
    M.hands?.back.clear();
    const own = S.ath.find((a) => a.key === key), taken = new Set(S.humans.map((x) => x.ath));
    for (const a of S.ath) if (a.key === key) a.human = true;
    const far = (a) => Math.hypot(a.x - own.x, a.z - own.z) + (a.role === "gk" ? 1000 : 0);
    const free = own && taken.has(own.i) ? S.ath.filter((a) => a.side === own.side && !taken.has(a.i)).sort((a, b) => far(a) - far(b))[0] : own;
    Object.assign(h, { ath: (free ?? own)?.i ?? h.ath, pk: 0 }, "target" in h ? { target: -1 } : {});
    S.humans.push(h);
    S.humans.sort((a, b) => M.order.indexOf(a.key) - M.order.indexOf(b.key)); // (a side's first player calls its plays)
    const r = M.roster.find((x) => x.id === pl.id);
    if (r) delete r.away;
    M.rv++;
  }
  /** One who left mid-match: an NPC from the draft plays on in their place. */
  function npcTakesOver(R, pl) {
    const M = R.match, key = String(pl.id), S = M.S, theirs = S.ath.filter((a) => a.key === key);
    M.hands?.back.clear();
    S.humans = S.humans.filter((h) => h.key !== key);
    M.bench.delete(key);
    const subs = draft.take(castKey(R), theirs.length);
    theirs.forEach((a, k) => ((a.human = false), subs[k] ? castAs(a, subs[k]) : (a.name = `${a.name} (NPC)`)));
    M.players.delete(pl);
    delete M.inputs[key];
    const r = M.roster.find((x) => x.id === pl.id);
    if (r) Object.assign(r, { human: false, id: null, sendling: undefined, name: theirs[0]?.name ?? r.name, ...(theirs[0] ? npcCard(theirs[0]) : {}), away: undefined });
    M.rv++;
  }
  /** A line of the scorer's own when an NPC scores (a goal always, a basket now and then). */
  function barkOn(S, e) {
    const a = Number.isInteger(e.by) && !e.own ? S.ath[e.by] : null, c = a?.npc && (e.e === "goal" || random() < 0.3) ? draft.byId(a.npc) : null, text = lineOf(c, random);
    if (text) e.bark = { name: c.name, text };
  }
  /**
   * The results screen's rows (results/games.js sportsSheet): every player of a sport whose sides are small (bowling,
   * one or two a side), else the people and each side of NPCs as one row; a bowler's own game and its frames.
   */
  function resultRows(R, M, xp) {
    const S = M.S, bowling = R.sport === "bowling", every = bowling || S.size <= 2, rows = [];
    S.ath.forEach((a, i) => {
      // (whose place it is, an NPC standing in for them or not)
      const r = M.roster[i], pl = a.human || M.bench.has(a.key) ? R.members.find((p) => String(p.id) === a.key) : null;
      if (!every && !pl) return;
      // a bowler's card as a real one reads: each frame's marks (X a strike, / a spare, - a miss, F a foul)
      const k = a.i ?? i, card = bowling ? scorecard(S.rolls[k] ?? [], S.fl?.[k] ?? []).frames.map((f) => ((m) => m.join(m.length > 1 && m.every((t) => /^\d$/.test(t)) ? "·" : ""))(f.box.map((b) => b.t).filter(Boolean))).filter(Boolean) : null;
      rows.push({ id: pl?.id ?? `npc${i}`, account: pl?.account || null, name: pl?.name ?? r?.name ?? a.name ?? "NPC", side: a.side, npc: !pl, guest: Boolean(pl && !pl.account), sendling: r?.sendling ?? null, score: bowling ? gameTotal(S.rolls[k] ?? []) : null, detail: card?.length ? `card ${card.join(" ")}` : null, xp: pl ? xp.get(pl.id) ?? 0 : 0 });
    });
    if (!every) for (const side of [0, 1]) if (!rows.some((x) => x.side === side)) rows.push({ id: `npcs${side}`, account: null, name: `${side ? "Away" : "Home"} NPCs`, side, npc: true, score: null, xp: 0 });
    return rows;
  }
  /** The match as a tournament scores it: a bowler by their own game, everyone else by their side's result. */
  function cupRows(R, M, res) {
    if (!R.cup) return [];
    const mine = (a, i) => ({ ...(a.npc && !a.human && !M.bench.has(a.key) ? { npc: a.npc } : { id: Number(a.key) }), side: a.side, pins: R.sport === "bowling" ? gameTotal(M.S.rolls[a.i ?? i] ?? []) : 0 });
    const rows = M.S.ath.map(mine).filter((r) => r.npc || R.members.some((p) => p.id === r.id));
    const won = (r) => (res.winner === -1 || r.side === res.winner ? 1 : 0);
    return cupRank(rows, R.sport === "bowling" ? (a, b) => b.pins - a.pins : (a, b) => won(b) - won(a));
  }
  function finish(R) {
    for (const p of R.members.filter((x) => x.never)) leave(p); // (never came: the NPC who stood in played for itself)
    const M = R.match, t = clock(), at = RULES[R.sport].result(M.S), [x, y] = at.score;
    // (a tournament's match called on time: the score as it stands)
    const res = M.S.over ? at : { ...at, over: true, winner: x === y ? -1 : x > y ? 0 : 1, line: `${x}–${y} (time)` };
    draft.release(castKey(R));
    // one of the winning side's NPCs has a word (a draw: anyone's)
    const cheer = M.S.ath.filter((a) => a.npc && (res.winner === -1 || a.side === res.winner)), who = cheer.length ? draft.byId(cheer[Math.floor(random() * cheer.length)].npc) : null, said = lineOf(who, random);
    const bark = said ? { name: who.name, text: said } : null;
    q.matchOut.run(t, res.winner, JSON.stringify(res.score), res.line, M.id);
    // ratings: every Send ID that played, against the other side's rating
    const sideR = [0, 1].map((s) => sideRating(M.S.ath.filter((a) => a.side === s), M.S.level, M.ratings));
    const xp = new Map(); // (the Universe XP each one got: the results screen's)
    for (const p of M.players) {
      if (!p.account || p.away) continue; // (away as it ends: they forfeited it, as one who left did)
      const r = M.ratings[String(p.id)], won = res.winner === -1 ? 0.5 : res.winner === p.side ? 1 : 0;
      q.setRating.run(p.account, R.sport, Math.round((r + SPORTS.K * (won - eloP(r, sideR[1 - p.side]))) * 10) / 10, won === 1 ? 1 : 0, t);
      if (won === 1) xp.set(p.id, score(p.account, "sportsWin", t) || 0); // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
    }
    const players = resultRows(R, M, xp);
    for (const r of players) if (r.account && r.score != null) q.playerScore.run(r.score, M.id, r.account);
    // one who left mid-match forfeited it: it's on nobody's board for them (an NPC played their place out)
    const stayed = new Set([...M.players].filter((p) => !p.away).map((p) => p.account).filter(Boolean));
    for (const a of M.accounts ?? []) if (!stayed.has(a)) q.unplayer.run(M.id, a);
    // what it was played for: the winning side's players share it, or everyone gets theirs back in a tie (the results
    // screen says "settling…" until it's done: then a "stakes" message says so)
    const stakes = M.stakers && R.table.finish(res.winner === -1 ? [] : M.stakers.filter((x) => x.side === res.winner).map((x) => x.account), (msg) => {
      if (R.last) R.last.stakes = msg;
      for (const p of R.members) send(p, { op: "stakes", stakes: msg });
    });
    for (const p of R.members) send(p, { op: "over", res, sport: R.sport, players, ...(stakes ? { stakes } : {}), ...(bark ? { bark } : {}) });
    cupOver(R, cupRows(R, M, res), cups);
    R.last = { line: res.line, winner: res.winner, score: res.score, ...(stakes ? { stakes } : {}) };
    R.match = null;
    R.phase = "over";
    R.overAt = t;
    saveDue = true; // (a match that's over is never taken up again)
    for (const p of R.members) p.ready = false;
    for (const p of R.members) if (p.away) p.awayAt = t;
  }
  /**
   * Does R's match stand still now? With nobody's page there it waits for the first one back (HOLD.pauseMs, then it's
   * called off and any stake goes back); after a restart, a moment for the rest too; then a count, and it plays on.
   */
  function waits(R, t) {
    const here = R.members.filter((p) => !p.away).length;
    if (!here) {
      R.heldAt ??= t;
      if (t - Math.max(R.heldAt, ...R.members.map((p) => p.awayAt ?? 0)) <= HOLD.pauseMs) return true;
      log(`sports: party ${R.code}: nobody came back to its match`);
      for (const p of [...R.members]) leave(p);
      return true;
    }
    if (R.heldAt != null) {
      if (here < R.members.length && t < (R.waitTill ?? 0)) return true;
      Object.assign(R, { heldAt: null, waitTill: 0, goAt: t + HOLD.countMs });
      push(R);
    }
    return t < (R.goAt ?? 0);
  }
  // --- kept over a restart (keep.mjs) -----------------------------------------------------------------------------------
  const NOT_KEPT = new Set(["ws", "room", "table", "buckets", "callsSent", "inputs", "hands"]);
  /** Every room written to the save. */
  function save(t = clock()) {
    savedAt = t;
    saveDue = false;
    shelf.save([...rooms.values()].map((R) => ({ code: R.code, state: { R: plain(R, NOT_KEPT), table: R.table.keep() } })));
  }
  /** Something in party R's own game went wrong (a bug, or a save this build reads differently): it ends alone, everyone told, any stake back; every other party plays on. */
  function broke(R, e) {
    log(`sports: party ${R.code} ended: ${e?.stack ?? e}`);
    rooms.delete(R.code);
    saveDue = true;
    try {
      R.table?.drop("the game broke off");
    } catch {}
    draft.release(castKey(R));
    for (const p of [...(R.members ?? [])]) (p.room = null), say(p, "Something broke in this game, so it ended here. Nothing was lost: start another any time."), send(p, { op: "room", room: null, you: p.id });
  }
  /** The rooms the server before this one had on: everyone in them is away, till their pages are back. */
  function load() {
    const t = clock();
    for (const { code, state } of shelf.load()) {
      try {
        wake(code, state, t);
      } catch (e) {
        broke(state.R ?? { code }, e);
      }
    }
    if (rooms.size) log(`sports: ${rooms.size} part${rooms.size === 1 ? "y" : "ies"} taken up again after the restart`);
  }
  function wake(code, state, t) {
    const { R, table } = state, rules = RULES[R.sport];
    if (!rules || rooms.has(code) || !R.members.length) return;
    for (const p of R.members) {
      Object.assign(p, { ws: null, closed: true, away: true, awayAt: t, room: R });
      seq = Math.max(seq, p.id);
    }
    R.table = tableFor(R, table);
    Object.assign(R, { starting: false, touched: t, overAt: t, size: clampSize(R.sport, R.size) }); // (a party from before every sport had its pro sides)
    rooms.set(code, R);
    const M = R.match;
    if (!M) return;
    Object.assign(M, { inputs: {} });
    fillIn(M.S, rules.create({ size: M.S.size, level: R.level, sides: [0, 1].map((s) => R.members.filter((p) => p.side === s).map((p) => ({ key: String(p.id), name: p.name }))), seed: 1 }));
    M.S.rnd = random;
    rules.wake?.(M.S);
    for (const p of M.players) if (!M.bench.has(String(p.id))) standIn(R, p);
    draft.adopt(castKey(R), M.S.ath.map((a) => a.npc).filter(Boolean));
    Object.assign(R, { heldAt: t, waitTill: t + HOLD.waitMs, goAt: 0 });
  }
  /** A tournament's party (cupgame.mjs) before and after its match: off when everyone's in, away once they've had the results. */
  function cupTick(R, t) {
    const n = R.members.filter((p) => !p.away).length;
    if (R.phase === "over") return t - R.overAt > CUPGAME.afterMs ? shut(R) : undefined;
    if (cupEmpty(R, n, t)) return cupOver(R, [], cups), shut(R);
    if (!cupReady(R, n, t)) return;
    // (whoever isn't here yet has their place all the same: an NPC stands in, and they take over as they come in, like one whose page dropped)
    for (const s of cupPeople(R)) if (!R.members.some((p) => cupSeatOf(R, p.id) === s.seat)) {
      const p = { id: ++seq, ws: null, account: 0, name: s.name, room: R, side: R.cup.sides[s.seat] ?? 0, ready: false, closed: true, away: true, awayAt: t, never: true, cup: { key: R.cup.key, seat: s.seat } };
      cupIn(R, p.id, p);
      R.members.push(p);
    }
    start(R);
    for (const p of R.members) if (p.away) standIn(R, p);
  }
  function shut(R) {
    for (const p of R.members) (p.room = null), send(p, { op: "room", room: null, you: p.id });
    R.members = [];
    rooms.delete(R.code);
    saveDue = true;
    draft.release(castKey(R));
    R.table.drop("the party emptied");
  }
  /** How a tournament can have it (public/js/tournaments/ways.js): the sports that come in more sizes than their pros' one. */
  const cupWays = (sport) => {
    const [lo, hi] = sizes(sport), tennis = sport === "tennis";
    if (lo === hi) return [];
    return [{ id: "size", name: tennis ? "Match" : "Players a side", std: true, ...(tennis ? {} : { amount: true }), options: Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((n) => ({ id: String(n), name: tennis ? ["", "Singles", "Doubles"][n] : String(n), ...(tennis ? { icon: ["", "🎾", "👥"][n], about: ["", "One on one", "Two a side: computer partners fill in"][n] } : { say: `${n} a side` }), most: 2 * n })) }];
  };
  /** The most a match of `sport` takes: both sides full. */
  const cupMost = (sport) => 2 * sizes(sport)[1];
  function openCup({ game, key, seats, level, way }) {
    const t = clock(), ways = cupWays(game), size = ways.length ? Number(cupWay(ways, way, seats, random).size) : sizes(game)[0];
    const cup = { ...cupOf({ key, seats }, t), sides: Object.fromEntries(cupSides(seats, random)) };
    const R = { code: newCode(), sport: game, host: null, size, level: LEVEL_IDS[["easy", "normal", "hard"].indexOf(level)] ?? "pro", members: [], phase: "room", match: null, solo: false, touched: t, overAt: 0, last: null, cup };
    R.table = tableFor(R);
    rooms.set(R.code, R);
    return R.code;
  }
  function tick() {
    ticks++;
    const t = clock();
    if (saveDue || t - savedAt > HOLD.saveMs) save(t);
    for (const R of [...rooms.values()]) try {
      if (R.cup && R.phase !== "live") {
        cupTick(R, t);
        continue;
      }
      // (a match keeps every place till it's over; a waiting room keeps one awayMs)
      if (R.phase !== "live") {
        for (const p of [...R.members]) if (p.away && t - p.awayAt > SPORTS.awayMs) leave(p);
        if (rooms.get(R.code) !== R) continue;
      } else if (waits(R, t)) continue;
      if (R.phase === "live") {
        const M = R.match, rules = RULES[R.sport];
        // (somebody plays by hand: their racket met the ball a moment ago here, so it's played from there: sports-rewind.mjs)
        const H = M.hands, ev = H ? H.back.step(rules, M.inputs, TICK) : rules.step(M.S, M.inputs, TICK), over = H ? H.back.over() : M.S.over;
        for (const e of ev) if (e.e === "goal" || e.e === "score") barkOn(M.S, e);
        if (ev.length) M.events.push(...ev.filter((e) => KEEP.has(e.e)));
        if (ticks % SPORTS.snapEvery === 0 && !M.S.over) sendCalls(R);
        if (ticks % SPORTS.snapEvery === 0 || over) {
          const line = ticks % 15 === 0 || M.events.length ? rules.result(M.S).line : undefined;
          const msg = JSON.stringify({ op: "snap", s: rules.snap(M.S), ...(line ? { line } : {}), ...(M.events.length ? { ev: M.events.splice(0) } : {}), ...(H ? { vr: { t: Math.round(M.S.t * 1000) / 1000, mv: H.moves } } : {}) });
          for (const p of R.members) send(p, msg);
        }
        if (over || cupLate(R, t)) finish(R);
      } else if (R.phase === "over" && t - R.overAt > SPORTS.overMs) {
        if (R.solo) {
          for (const p of [...R.members]) leave(p), send(p, { op: "room", room: null, you: p.id });
          continue;
        }
        R.phase = "room";
        R.touched = t;
        // "Play again" on the results screen (a free match): whoever tapped it is ready already, so when everyone did
        // the rematch starts here, with no second tap
        for (const p of R.members) (p.ready = R.table.free && Boolean(p.again) && !p.away), (p.again = false);
        // the rematch plays for the same stake: a fresh pot, everyone locks in again
        R.table.again();
        push(R);
        maybeStart(R);
      } else if (R.phase === "room" && R.table.tick(t)) {
        push(R);
      } else if (R.phase === "room" && t - R.touched > SPORTS.roomIdleMs) {
        for (const p of [...R.members]) say(p, "This party sat idle too long: start a new one."), leave(p), send(p, { op: "room", room: null, you: p.id });
      }
    } catch (e) {
      broke(R, e);
    }
  }

  // --- a page's socket ------------------------------------------------------------------------------------------------
  const clampN = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, Math.round(v * 100) / 100)) : 0);
  /**
   * A side's caller: its first player still in the match (the rules' first human on that side: the quarterback, the
   * captain). Only they pick the side's plays, formation or plan; the rest of the side see the card.
   */
  function callerOf(R, side) {
    const M = R.match;
    if (!M) return null;
    for (const h of M.S.humans) {
      if (h.side !== side) continue;
      const p = R.members.find((q) => String(q.id) === h.key && M.players.has(q));
      if (p) return p;
    }
    return null;
  }
  /** Each side its own call card (never the other side's: a defense mustn't see the play), when it changes. */
  function sendCalls(R, force = false) {
    const M = R.match, rules = RULES[R.sport];
    if (!M || !rules.calls) return;
    M.callsSent ??= new Map();
    for (const side of [0, 1]) {
      const c = rules.calls(M.S, side), caller = callerOf(R, side);
      for (const p of R.members) {
        if (p.side !== side || !M.players.has(p)) continue;
        const msg = JSON.stringify({ op: "calls", c, caller: caller?.name ?? null, mine: caller === p });
        if (!force && M.callsSent.get(p) === msg) continue;
        M.callsSent.set(p, msg);
        send(p, msg);
      }
    }
  }
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (pl.room) pl.room.active = clock(); // (its last word from a page: the quietest guest game is the one that makes room)
    if (m.op === "in") {
      if (!bucket(pl, "in", SPORTS.inPerSec)) return;
      const M = pl.room?.match;
      if (!M?.players.has(pl)) return;
      const key = String(pl.id), hand = handOf(m), was = M.inputs[key]?.m, go = goOf(m.go) ?? M.inputs[key]?.go;
      M.inputs[key] = { x: clampN(m.x), z: clampN(m.z), k: (m.k | 0) & 63, ...(Number.isFinite(m.ha) ? { ha: Math.max(0, Math.min(10, m.ha)) } : {}), ...(go ? { go } : {}) }; // (a swing or a pitch stays till the tick that plays it: the rules take each number once)
      if (!hand) return;
      // (by hand, in VR: a move waits for the tick that plays it, whatever comes after it)
      const H = (M.hands ??= { back: createRewind(M.S, { random }), moves: {} }), move = hand.m && hand.m.n > (H.moves[key] ?? 0) ? hand.m : null;
      if (move) H.moves[key] = move.n;
      Object.assign(M.inputs[key], { hv: hand.hv, ...(hand.c ? { c: 1 } : {}) }, move ?? was ? { m: move ?? was } : null);
      if (hand.at !== null) H.back.lag(hand.at);
      return;
    }
    if (!bucket(pl, "ops", SPORTS.opsPerSec)) return say(pl, "One thing at a time.");
    const R = pl.room;
    if (R?.cup && CUP_OFF.has(m.op)) return; // (a tournament's: decided there)
    switch (m.op) {
      case "new":
        return make(pl, m);
      case "solo":
        return make(pl, m, true);
      case "join":
        return join(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "room", room: null, you: pl.id });
      case "side": {
        if (!R || R.phase !== "room") return;
        const s = m.side === 1 ? 1 : 0;
        if (R.starting) return;
        if (s !== pl.side && R.members.filter((p) => p.side === s).length >= R.size) return say(pl, `That side is full (${R.size} a side).`);
        pl.side = s;
        pl.ready = false;
        return push(R);
      }
      case "ready": {
        if (R?.phase === "over" && !R.solo && R.table.free) {
          // Play again, tapped on the results: kept for the room; once everyone here has tapped it the wait is over
          pl.again = Boolean(m.ready);
          if (R.members.every((p) => p.again && !p.away)) R.overAt = -Infinity;
          return;
        }
        if (!R || R.phase !== "room") return;
        const wait = m.ready && desk.notYet(R.table, pl.account, pl.blocked);
        if (wait) return say(pl, wait);
        pl.ready = Boolean(m.ready);
        R.touched = clock();
        push(R);
        return maybeStart(R);
      }
      case "stake":
        if (!R || R.phase !== "room" || R.starting) return;
        R.touched = clock();
        return void setStake(pl, R, m).catch((e) => (log(`sports: stake: ${e.message}`), say(pl, "That didn't work: try again.")));
      case "lock":
        // the host locks the party to who is in it now, or opens it again; the lock is the room's, so it passes with
        // the host when they leave
        if (!R || R.solo) return;
        if (R.host !== pl) return say(pl, "The party's host locks and unlocks it.");
        R.locked = m.on === true;
        R.touched = clock();
        return push(R);
      case "locked":
        if (!R || R.phase !== "room" || R.table.free) return;
        if (pl.blocked) return say(pl, BLOCKED_TEXT);
        return void checkLocked(pl, R, Boolean(m.ready)).catch(() => {});
      case "call": {
        const M = R?.match, rules = R && RULES[R.sport];
        if (!M || R.phase !== "live" || !rules.call || !M.players.has(pl)) return;
        const caller = callerOf(R, pl.side);
        if (caller !== pl) return say(pl, caller ? `${caller.name} calls your side's plays.` : "NPCs call your side's plays.");
        M.hands?.back.clear();
        if (rules.call(M.S, pl.side, String(m.kind ?? "").slice(0, 12), String(m.id ?? "").slice(0, 16))) sendCalls(R, true);
        return;
      }
      case "set": {
        if (!R || R.phase !== "room") return;
        if (R.starting) return;
        if (R.host !== pl) return say(pl, "The party's host picks the size and the level.");
        const size = m.size === undefined ? R.size : clampSize(R.sport, m.size);
        if ([0, 1].some((s) => R.members.filter((p) => p.side === s).length > size)) return say(pl, `There are more than ${size} on a side: someone switches first.`);
        R.size = size;
        if (LEVEL_IDS.includes(m.level)) R.level = m.level;
        for (const p of R.members) p.ready = false;
        return push(R);
      }
      default:
        return say(pl, "Unknown.");
    }
  }
  /** A page's socket: who it is (a Send ID's name, else a guest), then its messages. */
  async function connect(ws, req, identify) {
    const pl = { id: ++seq, ws, account: 0, name: "Guest", room: null, side: 0, ready: false, closed: false, alive: true, missKey: `sports:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null, buckets: { in: { n: SPORTS.inPerSec, at: clock() }, ops: { n: SPORTS.opsPerSec * 2, at: clock() } } };
    players.add(pl);
    const drop = () => {
      if (pl.closed) return;
      pl.closed = true;
      players.delete(pl);
      dropped(pl);
    };
    ws.on("close", drop);
    ws.on("error", drop);
    ws.on("pong", () => (pl.alive = true));
    const mayRead = frameGate(ws, FRAMES.sports, clock); // (a flood is cut off before anything is read: frames.mjs)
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
        if (!(e instanceof HttpError)) log(`sports: ${e.message}`);
      }
    });
    try {
      const who = (await identify?.(req)) ?? null;
      if (who?.account) (pl.account = who.account), (pl.name = String(who.name ?? `Send ID #${who.account}`).slice(0, 32));
    } catch {}
    if (pl.cup && !pl.account) pl.name = pl.cup.name;
    pl.blocked = placeBlocked(placeOf(req));
    send(pl, { op: "hello", you: pl.id, name: pl.name, guest: !pl.account, sendId: pl.account || null, ...(pl.blocked ? { stakesBlocked: true } : {}) });
    // back on a new page of the same sport while its room kept its place: straight back to it
    if (pl.account && !pl.closed) {
      const page = new URL(req?.url ?? "/", "http://x").searchParams.get("sport");
      for (const R of rooms.values()) {
        const old = page && page !== R.sport ? null : R.members.find((p) => p.away && p.account === pl.account);
        if (old) {
          takePlace(R, old, pl);
          break;
        }
      }
    }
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
    leave,
    rooms,
    /** The party code's sport, if a room holds it (the golf page sends a sports code on to its page). */
    find: (code) => rooms.get(normCode(code))?.sport ?? null,
    has: (code) => rooms.has(normCode(code)),
    /** Send Tournaments' side of it (cupgame.mjs): every sport here. */
    cup: { games: PLAYABLE, most: cupMost, ways: cupWays, open: openCup, has: (code) => rooms.has(code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** The game `account` (or a page's `token`, with its code) has a place in: { code, sport, live } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const R0 = code ? rooms.get(normCode(code)) : null, h = token ? hashToken(String(token).slice(0, 64)) : null;
      const R = (h && R0?.members.some((p) => p.token === h) ? R0 : null) ?? (account ? [...rooms.values()].find((x) => x.members.some((p) => p.account === account)) : null);
      return R ? { code: R.code, sport: R.sport, live: R.phase === "live", away: R.members.some((p) => p.away && (p.token === h || (account && p.account === account))) } : null;
    },
    save,
    load,
    /** Each sport's board since a span's start (rank.js SPANS): bowling's best games, every other sport's most wins. */
    board(account = 0, span = "all") {
      const from = spanStart(span, clock());
      const rowsOf = (s) => (s === "bowling" ? q.bestGame.all(s, from).map((r) => ({ account: r.account, best: r.best, played: r.played })) : q.wins.all(s, from).map((r) => ({ account: r.account, won: r.won, played: r.played })));
      return { span, boards: Object.fromEntries(PLAYABLE.map((s) => [s, rowsOf(s)])), ...(account ? { mine: q.ratingsOf.all(account) } : {}), live: [...rooms.values()].filter((R) => R.phase === "live").length };
    },
    start() {
      load();
      timers = [setInterval(tick, 1000 / 30), setInterval(ping, SPORTS.pingMs)];
      if (!stakes) desk.start();
    },
    sweep: desk.sweep,
    stop() {
      if (timers.length) save();
      if (!stakes) desk.stop();
      for (const t of timers) clearInterval(t), clearTimeout(t);
      timers = [];
    },
  };
}

/** GET /api/rh/meta/sports: each sport's board (and your ratings); ?code=ABCDEF: that party's sport, if it's a sports one. */
export async function sportsRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/sports") return false;
  if (!m.sports) fail(503, "Send Sports isn't open on this chain yet");
  if (req.method !== "GET") throw new HttpError(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metasports:${key}`, 60, MIN)) fail(429, "slow down");
  if (url.searchParams.has("code")) return sendJson(res, 200, { sport: m.sports.find(url.searchParams.get("code")) });
  const b = m.sports.board(who.account, spanOf(url.searchParams.get("span")));
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  const boards = Object.fromEntries(await Promise.all(Object.entries(b.boards).map(async ([s, rows]) => [s, await Promise.all(rows.map(async (r) => ({ ...r, name: await name(r.account) })))])));
  return sendJson(res, 200, { ...b, boards });
}
