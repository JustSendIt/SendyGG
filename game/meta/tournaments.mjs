/**
 * Send Tournaments (owner, 2026-12-23: "setup a best of 3 best of 5 or 10 game gauntlet against other users where they
 * play against each other across all the game servers"): a party of two to eight plays 3, 5 or 10 different games of the
 * launch pad's one after another, with one table of points. The rules are public/js/tournaments/rules.js.
 *
 *   the party   a code of the one code space (partycode.js): the Menu's and the launch pad's Join boxes know it too. Its
 *               host picks how many games, how many computer players and how good they are.
 *   the toss    two: a coin, called by the one who didn't start the party. More: a die each, high to low. Judged here.
 *   the pick    round the party in that order: a game, and how it's played (owner, 2026-12-31: "pick from any mode of
 *               any game"): its modes, courses and lengths, as its own server lists them (public/js/tournaments/ways.js);
 *               what nobody says is the usual, or a surprise. A game is played once in the same way, and can be picked
 *               again in another. No pick in PICK time: what the picker had open, else a surprise. The games are the
 *               launch pad's own list (LAUNCH_SPORTS): one added there is in this too, and test/tournaments.test.mjs
 *               fails until its server can play one (cupgame.mjs).
 *   the game    a party of the tournament's own on that game's server; every page is sent there with a pass (?cup=) that
 *               is good for that game alone, and it begins when everyone's in.
 *   the points  one on one, the winner's; more, by place. Level at the top after the last game: one more between them.
 *
 * Socket /api/rh/tournaments (tournaments/main.js, party/cup.js): { op: "new" | "join" | "set" | "start" |
 * "call" | "pick" | "ways" | "leave" | "again" }; a page hears { op: "cup", cup, you } whenever anything changes, and the
 * games' ways once, when it asks ("ways"). A pick is { game, way: { group: option } }, with `hold` while it's only being
 * looked at (everyone sees it; it's what's played if the time runs out). A seat is its
 * player's till the tournament's over: a token (its page's) or their Send ID takes it back, from the tournament's page
 * or a game's.
 */
import { randomBytes } from "node:crypto";
import { KEEP, createShelf, hashToken, newToken, plain, shiftTimes } from "./keep.mjs";
import { ipTag } from "../sendrh/util.mjs";
import { CODE_WORDS, isCode, makeCode, readCode } from "../public/js/partycode.js";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { FRAMES, frameGate } from "./frames.mjs";
import { LAUNCH_SPORTS } from "../public/js/meta/sendlings/launchplan.js";
import { canBe, keyOf, known, refusal, sayWay, settle } from "../public/js/tournaments/ways.js";
import { PLAYERS_MAX, PLAYERS_MIN, lengthOf, openingToss, pickerOf, pointsFor, standings, tiebreak } from "../public/js/tournaments/rules.js";
import { CUP_LEVELS } from "./cupgame.mjs";
import { DRAFT } from "./cast.mjs";

export const TOURNAMENTS = {
  max: 60, // at once
  guestMax: 20, // …of guests' alone
  opsPerSec: 8,
  callMs: 15_000, // to call the coin
  coinMs: 5_000, // the coin in the air, and what it said
  diceMs: 7_500,
  pickMs: 60_000,
  awayPickMs: 12_000, // …for someone whose page isn't there
  npcPickMs: 3_500,
  playMs: 30 * 60_000, lateMs: 60_000, // a game that never begins is called off; one that's on, this long after it can take at most
  boardMs: 6_000, // the table after a game, at least
  backMs: 25_000, // …and at most, for everyone to be back
  overMs: 10 * 60_000, // the last table stays up
  lobbyMs: 30 * 60_000, // a party nobody starts
  lobbyAwayMs: 60_000, // a place in it, its page gone
  emptyMs: 5 * 60_000, // everyone's page gone
  lostMax: 3, // games that broke off, picked again; after that they just score nothing
  ties: 3, // tiebreakers at most: still level, they share it
};
const pageOf = new Map(LAUNCH_SPORTS.map((s) => [s.id, `/${s.word}`]));
const nameOf = new Map(LAUNCH_SPORTS.map((s) => [s.id, s.name]));
const LIVE = new Set(["call", "toss", "pick", "play", "board"]);

/** `servers`: every game server ({ cup } on each: cupgame.mjs). */
export function createTournaments({ db = null, servers = [], clock = Date.now, log = () => {}, random = Math.random, looksOf = null, codeTaken = () => false, misses = createCodeMisses({ clock }), draft = DRAFT } = {}) {
  const games = new Map(); // the launch pad's id → its server's cup
  for (const s of servers) for (const id of s?.cup?.games ?? []) games.set(id, s.cup);
  const cups = new Map(); // code → C
  const pages = new Set();
  const passes = new Map(); // pass → { key, seat, name } (good for one game)
  let seq = 0, timers = [], savedAt = 0, saveDue = false, waysWord = null;
  const shelf = createShelf({ db, game: "tournaments", clock, log });

  const send = (pl, obj) => {
    if (!pl || pl.closed) return;
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { op: "say", text });
  const people = (C) => C.seats.filter((s) => !s.npc && !s.gone);
  const playing = (C) => C.seats.filter((s) => !s.gone);
  const here = (s) => Boolean(s.pl && !s.pl.closed);
  const seatAt = (C, id) => C.seats.find((s) => s.id === id) ?? null;
  const ids = (C) => C.seats.map((s) => s.id);
  /** Who plays the next game: everyone still in it, or (a tiebreaker) those level at the top. */
  const inNext = (C) => (C.tie ? C.tie.map((id) => seatAt(C, id)).filter((s) => s && !s.gone) : playing(C));

  /* ---------- what a page sees ---------- */
  const waysOf = (id) => games.get(id)?.ways?.(id) ?? [];
  /** The ways of a game this tournament has had, each by its key (ways.js). */
  const playedOf = (C, id) => C.results.filter((r) => r.game === id).map((r) => keyOf(waysOf(id), r.way));
  function offers(C) {
    const n = inNext(C).length;
    return LAUNCH_SPORTS.map((g) => {
      const cup = games.get(g.id), most = cup?.most(g.id) ?? 0, played = playedOf(C, g.id);
      const why = !cup ? "Not open just now" : n > most ? `${most} at most` : canBe(waysOf(g.id), {}, n, played) ? "" : "Played";
      return { id: g.id, ...(why ? { why } : {}), ...(played.length ? { played } : {}) };
    });
  }
  function view(C) {
    const t = clock();
    return {
      code: C.code, phase: C.phase, host: C.host, games: C.games, npcs: C.npcs, level: C.level, max: PLAYERS_MAX,
      seats: C.seats.map((s) => ({ id: s.id, name: s.name, npc: Boolean(s.npc), colors: s.colors ?? null, look: s.look ?? null, sendId: s.account || null, here: s.npc ? true : here(s), back: Boolean(s.back), gone: Boolean(s.gone) })),
      left: C.until ? Math.max(0, C.until - t) : null,
      ...(C.phase === "call" ? { caller: C.caller } : {}),
      ...(C.toss ? { toss: C.toss } : {}),
      n: C.results.filter((r) => !r.tie).length, // (games played)
      ...(C.tie ? { tie: C.tie } : {}),
      ...(C.phase === "pick" ? { picker: C.picker, offers: offers(C), of: inNext(C).length, ...(C.draft ? { draft: { ...C.draft, says: sayWay(waysOf(C.draft.id), C.draft.way) } } : {}) } : {}), // (of: how many play it)
      ...(C.game ? { game: { id: C.game.id, name: nameOf.get(C.game.id), says: C.game.says ?? "", by: C.game.by, code: C.game.code, href: `${C.game.page ?? pageOf.get(C.game.id)}${C.game.page?.includes("?") ? "&" : "?"}party=${C.game.code}`, tie: Boolean(C.game.tie), ...(C.game.out ? { out: C.game.out } : {}), ...(C.game.late ? { late: C.game.late } : {}), ...(C.game.ends ? { left: Math.max(0, C.game.ends - t) } : {}) } } : {}),
      results: C.results,
      table: standings(ids(C), C.results.filter((r) => !r.tie)),
      ...(C.champs ? { champs: C.champs } : {}),
    };
  }
  function push(C) {
    saveDue = true;
    const v = view(C);
    for (const s of C.seats) if (here(s)) send(s.pl, { op: "cup", cup: v, you: s.id, ...(C.phase === "play" && C.game?.passes[s.id] ? { pass: C.game.passes[s.id] } : {}) });
  }

  /* ---------- the party ---------- */
  function newCode() {
    let code;
    do code = makeCode(random); while (cups.has(code) || codeTaken(code));
    return code;
  }
  const seatFor = (pl, token) => ({ id: ++seq, name: pl.name, account: pl.account, token, look: pl.look ?? null, colors: null, npc: null, pl, awayAt: 0, gone: false, back: true });
  function sit(C, pl) {
    const { token, hash } = newToken(), s = seatFor(pl, hash);
    if (!pl.account) s.name = `Guest ${1000 + (s.id % 9000)}`;
    C.seats.push(s);
    Object.assign(pl, { room: C, seat: s });
    send(pl, { op: "seat", code: C.code, seat: s.id, token });
    lookFor(C, s);
    return s;
  }
  function lookFor(C, s) {
    if (s.account && looksOf) Promise.resolve(looksOf(s.account)).then((look) => look && cups.get(C.code) === C && ((s.look = look), push(C))).catch(() => {});
  }
  function make(pl, m) {
    if (cups.size >= TOURNAMENTS.max) return say(pl, "Every tournament room is taken: try again in a minute.");
    if (!pl.account && [...cups.values()].filter((C) => people(C).every((s) => !s.account)).length >= TOURNAMENTS.guestMax) return say(pl, "The guests' tournament rooms are full just now: sign up (free) and one is always yours, or try again in a minute.");
    leave(pl);
    const t = clock();
    const C = { code: newCode(), phase: "lobby", host: 0, games: lengthOf(m.games).games, npcs: 0, level: "normal", seats: [], until: 0, at: t, touched: t, emptyAt: 0, caller: null, toss: null, picker: null, draft: null, tie: null, ties: 0, game: null, round: 0, lost: 0, results: [], champs: null };
    cups.set(C.code, C);
    C.host = sit(C, pl).id;
    set(C, m);
    push(C);
    log(`tournaments: party ${C.code}: ${C.games} games`);
  }
  function set(C, m) {
    if (m.games !== undefined) C.games = lengthOf(m.games).games;
    if (CUP_LEVELS.includes(m.level)) C.level = m.level;
    if (m.npcs !== undefined) C.npcs = Math.max(0, Math.min(PLAYERS_MAX - 1, Math.round(Number(m.npcs)) || 0));
    C.npcs = Math.min(C.npcs, PLAYERS_MAX - C.seats.length);
  }
  function join(pl, m) {
    const code = readCode(m.code), C = cups.get(code);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    if (C && pl.room === C) return push(C);
    // yours already: its page's token, or your Send ID from any page
    const token = typeof m.token === "string" && m.token ? hashToken(m.token.slice(0, 64)) : null;
    const mine = C?.seats.find((s) => !s.npc && !s.gone && ((token && s.token === token) || (pl.account && s.account === pl.account)));
    if (mine) return back(C, mine, pl, m);
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    if (!C) {
      if (m.token || m.quiet) return send(pl, { op: "gone", code });
      misses.miss(...missKeys(pl), code);
      return send(pl, { op: "gone", code, text: codeTaken(code) ? `${code} is a game's party, not a tournament's: join it from the Menu's Games page.` : `No tournament has the code ${code}: check the letters.` });
    }
    if (m.quiet) return send(pl, { op: "gone", code });
    if (C.phase !== "lobby") return send(pl, { op: "gone", code, text: `Tournament ${code} has started already: ask for the next one.` });
    if (C.seats.length >= PLAYERS_MAX) return send(pl, { op: "gone", code, text: `Tournament ${code} is full (${PLAYERS_MAX} players).` });
    leave(pl);
    sit(C, pl);
    C.npcs = Math.min(C.npcs, PLAYERS_MAX - C.seats.length); // (a person before a computer player)
    C.touched = clock();
    push(C);
  }
  /** Back in seat `s`, on a new page (the tournament's own, or a game's: `m.quiet`). */
  function back(C, s, pl, m) {
    if (pl.room && pl.seat !== s) leave(pl);
    if (s.pl && s.pl !== pl) {
      const old = s.pl;
      Object.assign(old, { room: null, seat: null });
      send(old, { op: "moved" }); // (another page of theirs has it now)
    }
    const { token, hash } = newToken();
    Object.assign(s, { pl, awayAt: 0, back: !m.quiet, ...(m.keep ? {} : { token: hash }) });
    if (pl.account && !s.account) Object.assign(s, { account: pl.account, name: pl.name }), lookFor(C, s); // (signed in on the way)
    Object.assign(pl, { room: C, seat: s });
    C.emptyAt = 0;
    if (!m.keep) send(pl, { op: "seat", code: C.code, seat: s.id, token });
    push(C);
  }
  function dropped(pl) {
    const C = pl.room, s = pl.seat;
    if (!C || !s || s.pl !== pl) return;
    Object.assign(s, { pl: null, awayAt: clock(), back: false });
    if (!people(C).some(here)) C.emptyAt = clock();
    push(C);
  }
  /** Out of it for good. */
  function leave(pl) {
    const C = pl.room, s = pl.seat;
    Object.assign(pl, { room: null, seat: null });
    if (C && s) quit(C, s);
  }
  function quit(C, s) {
    if (!cups.has(C.code) || s.gone) return;
    s.pl = null;
    if (C.phase === "lobby") C.seats = C.seats.filter((x) => x !== s);
    else s.gone = true;
    if (!people(C).length) return close(C, "everyone left");
    if (C.host === s.id) C.host = (people(C).find(here) ?? people(C)[0]).id;
    if (LIVE.has(C.phase) && playing(C).length < PLAYERS_MIN) return crown(C, [playing(C)[0].id]);
    if (C.phase === "pick" && C.picker === s.id) return toPick(C);
    if (C.phase === "call" && C.caller === s.id) return flip(C, null);
    push(C);
  }
  function close(C, why) {
    for (const s of C.seats) if (s.pl) (s.pl.room = s.pl.seat = null);
    callOff(C);
    draft.release(C);
    cups.delete(C.code);
    saveDue = true;
    log(`tournaments: party ${C.code} closed: ${why}`);
  }

  /* ---------- the toss ---------- */
  function begin(C) {
    const t = clock();
    // the computer players: the Universe's own NPCs, these ones for the whole tournament
    draft.release(C);
    for (const c of C.npcs ? draft.take(C, C.npcs) : []) C.seats.push({ id: ++seq, name: c.name, account: 0, token: null, look: null, colors: c.colors, npc: c.id, pl: null, awayAt: 0, gone: false, back: true });
    C.touched = t;
    if (C.seats.length === 2) {
      const [a, b] = C.seats;
      C.caller = b.npc ? a.id : b.id;
      C.phase = "call";
      C.until = t + TOURNAMENTS.callMs;
      return push(C);
    }
    C.toss = openingToss(ids(C), { random });
    C.phase = "toss";
    C.until = t + TOURNAMENTS.diceMs;
    push(C);
  }
  function flip(C, call) {
    const said = call === "heads" || call === "tails" ? call : random() < 0.5 ? "heads" : "tails";
    C.toss = openingToss(ids(C), { random, call: said, caller: C.caller });
    C.phase = "toss";
    C.until = clock() + TOURNAMENTS.coinMs;
    push(C);
  }

  /* ---------- the pick ---------- */
  function toPick(C) {
    const t = clock(), order = C.toss.order, gone = (id) => seatAt(C, id)?.gone;
    C.phase = "pick";
    C.game = C.draft = null;
    // (a tiebreaker's game is nobody's pick: Sendy draws it)
    C.picker = C.tie ? null : pickerOf(order, C.results.filter((r) => !r.tie).length, gone);
    const s = seatAt(C, C.picker);
    C.until = t + (!s || s.npc ? TOURNAMENTS.npcPickMs : here(s) ? TOURNAMENTS.pickMs : TOURNAMENTS.awayPickMs);
    push(C);
  }
  const open = (C) => offers(C).filter((o) => !o.why).map((o) => o.id);
  /** A game nobody had in mind, and a way to play it: { id, way }, or null. (One that hasn't been played yet, while there is one.) */
  function surprise(C) {
    const n = inNext(C).length, list = open(C), fresh = list.filter((id) => !playedOf(C, id).length);
    // (every game that takes this many has been played every way: any of them again)
    const all = fresh.length ? fresh : list.length ? list : LAUNCH_SPORTS.map((g) => g.id).filter((id) => games.get(id)?.most(id) >= n);
    const id = all[Math.floor(random() * all.length)];
    return id ? { id, way: settle(waysOf(id), null, n, { random, played: playedOf(C, id) }) ?? settle(waysOf(id), null, n, { random }) } : null;
  }
  /** The picker's word: `m.game` and `m.way`; with `m.hold` only what they have open now. */
  function pick(C, pl, m) {
    const o = offers(C).find((x) => x.id === m.game), n = inNext(C).length;
    if (m.hold) {
      C.draft = o && !o.why ? { id: o.id, way: known(waysOf(o.id), m.way) } : null;
      return push(C);
    }
    if (m.game !== "any" && !o) return;
    if (o?.why) return say(pl, `${nameOf.get(o.id)}: ${o.why.toLowerCase()}.`);
    const no = o && refusal(waysOf(o.id), m.way, n, playedOf(C, o.id));
    if (no) return say(pl, `${no}.`);
    const got = o ? { id: o.id, way: settle(waysOf(o.id), m.way, n, { random, played: playedOf(C, o.id) }) } : surprise(C);
    if (got?.way) play(C, got, pl.seat.id);
  }
  /** The time's up: what the picker had open (a part they hadn't named: the usual, or a surprise), else a surprise. */
  function timeUp(C) {
    const d = C.draft, way = d && settle(waysOf(d.id), d.way, inNext(C).length, { random, played: playedOf(C, d.id) });
    return way ? { id: d.id, way } : surprise(C);
  }
  function play(C, { id, way }, by) {
    const cup = games.get(id), who = inNext(C), t = clock(), says = sayWay(waysOf(id), way);
    const key = `${C.code}:${++C.round}`;
    let code, page = null;
    try {
      code = cup.open({ game: id, key, level: C.level, way, seats: who.map((s) => ({ seat: s.id, name: s.name, npc: s.npc, colors: s.colors })) });
      if (code?.code) ({ code, page } = code); // (a page of its own: an arena's map)
    } catch (e) {
      log(`tournaments: party ${C.code}: ${id} didn't open: ${e.message}`);
      for (const s of people(C)) say(s.pl, `${nameOf.get(id)}${says ? ` (${says})` : ""} is full just now: pick something else.`);
      C.draft = null;
      C.until = t + TOURNAMENTS.pickMs;
      return push(C);
    }
    C.game = { id, key, code, page, way, says, by, tie: Boolean(C.tie), passes: {} };
    for (const s of who) if (!s.npc) {
      const pass = randomBytes(15).toString("base64url");
      C.game.passes[s.id] = pass;
      passes.set(pass, { key, seat: s.id, name: s.name });
    }
    C.phase = "play";
    C.draft = null;
    C.until = 0;
    C.touched = t;
    push(C);
    log(`tournaments: party ${C.code}: game ${C.round} is ${id}${says ? `: ${says}` : ""} (${code})`);
  }
  function callOff(C) {
    if (!C.game) return;
    for (const p of Object.values(C.game.passes)) passes.delete(p);
    try {
      if (games.get(C.game.id)?.has(C.game.code)) games.get(C.game.id).drop(C.game.code);
    } catch (e) {
      log(`tournaments: ${C.game.id} ${C.game.code}: ${e.message}`);
    }
  }

  /** The game `key` is on: `ms` at most from now (its server: cupgame.mjs cupOn). */
  function begun(key, ms) {
    const C = cups.get(String(key).split(":")[0]);
    if (!C || C.phase !== "play" || C.game?.key !== key) return;
    C.game.ends = clock() + ms;
    push(C);
  }

  /** One of its players is out of the game `key` (or `missed` its start), and the rest play on: whoever's out is told who still stands. */
  function fell(key, seat, missed = false) {
    const C = cups.get(String(key).split(":")[0]);
    if (!C || C.phase !== "play" || C.game?.key !== key || !seatAt(C, seat) || C.game.out?.includes(seat)) return;
    (C.game.out ??= []).push(seat);
    if (missed) (C.game.late ??= []).push(seat);
    push(C);
  }

  /* ---------- the points ---------- */
  /** A game's end, from its server: [{ seat, place }]. (key: which game of which tournament; anything else is none of ours) */
  function over(key, places) {
    const C = cups.get(String(key).split(":")[0]);
    if (!C || C.phase !== "play" || C.game?.key !== key) return false;
    const g = C.game, rows = places.filter((p) => seatAt(C, p.seat)).map((p) => ({ id: p.seat, place: p.place }));
    for (const p of Object.values(g.passes)) passes.delete(p);
    C.results.push({ game: g.id, ...(g.says ? { way: g.way, says: g.says } : {}), by: g.by, places: rows, points: pointsFor(rows), ...(g.tie ? { tie: true } : {}) });
    C.phase = "board";
    C.until = clock() + TOURNAMENTS.backMs;
    C.at = clock();
    push(C);
    return true;
  }
  function next(C) {
    const main = C.results.filter((r) => !r.tie), last = C.results.at(-1);
    if (main.length < C.games) return toPick(C);
    // the last game's played: a champion, or those level at the top play one more
    let level;
    if (last?.tie) {
      const best = last.places.filter((p) => p.place === 1).map((p) => p.id);
      level = best.length ? best : C.tie;
    } else level = tiebreak(ids(C), main) ?? [standings(ids(C), main)[0].id];
    level = level.filter((id) => !seatAt(C, id)?.gone);
    if (level.length < 2 || C.ties >= TOURNAMENTS.ties || !level.some((id) => !seatAt(C, id).npc)) return crown(C, level.length ? level : [standings(ids(C), main)[0].id]);
    C.tie = level;
    C.ties++;
    toPick(C);
  }
  function crown(C, champs) {
    callOff(C);
    Object.assign(C, { phase: "over", champs, game: null, picker: null, until: clock() + TOURNAMENTS.overMs });
    draft.release(C);
    push(C);
    log(`tournaments: party ${C.code} over: ${C.results.length} games, won by ${champs.map((id) => seatAt(C, id)?.name).join(" and ")}`);
  }
  /** The same party, another tournament. */
  function again(C) {
    C.seats = people(C).filter(here);
    for (const s of C.seats) s.back = true;
    Object.assign(C, { phase: "lobby", until: 0, touched: clock(), caller: null, toss: null, picker: null, draft: null, tie: null, ties: 0, game: null, lost: 0, results: [], champs: null });
    if (!C.seats.some((s) => s.id === C.host)) C.host = C.seats[0]?.id ?? 0;
    set(C, {});
    push(C);
  }

  /* ---------- the clock ---------- */
  function tick(t = clock()) {
    if (saveDue || t - savedAt > KEEP.saveMs) save(t);
    for (const C of [...cups.values()]) try {
      if (C.phase === "lobby") {
        for (const s of [...C.seats]) if (!here(s) && s.awayAt && t - s.awayAt > TOURNAMENTS.lobbyAwayMs) quit(C, s);
        if (cups.has(C.code) && t - C.touched > TOURNAMENTS.lobbyMs) {
          for (const s of C.seats) say(s.pl, "This tournament sat idle too long: start a new one."), send(s.pl, { op: "gone", code: C.code });
          close(C, "idle");
        }
        continue;
      }
      if (C.phase !== "play" && C.emptyAt && t - C.emptyAt > TOURNAMENTS.emptyMs) {
        close(C, "nobody there");
        continue;
      }
      if (C.phase === "play") {
        const cup = games.get(C.game.id);
        // its server let it go (a restart that couldn't keep it, a bug), or it never ends: it's picked again
        if (t - C.touched > 5000 && !cup?.has(C.game.code)) lost(C, "broke off");
        else if (C.game.ends ? t > C.game.ends + TOURNAMENTS.lateMs : t - C.touched > TOURNAMENTS.playMs) callOff(C), lost(C, "ran too long");
        continue;
      }
      if (C.phase === "board") {
        const all = people(C).filter(here);
        if (t - C.at >= TOURNAMENTS.boardMs && ((all.length && people(C).every((s) => s.back)) || t >= C.until)) next(C);
        continue;
      }
      if (t < C.until) continue;
      if (C.phase === "call") flip(C, null);
      else if (C.phase === "toss") toPick(C);
      else if (C.phase === "pick") {
        const got = timeUp(C);
        if (got) play(C, got, C.picker);
        else crown(C, standings(ids(C), C.results).filter((r) => r.place === 1).map((r) => r.id));
      } else if (C.phase === "over") close(C, "done");
    } catch (e) {
      log(`tournaments: party ${C.code} ended: ${e.stack ?? e.message}`);
      for (const s of C.seats) say(s.pl, "The tournament hit a snag and ended: start another.");
      close(C, "a bug");
    }
  }
  function lost(C, why) {
    log(`tournaments: party ${C.code}: ${C.game.id} ${why}`);
    for (const p of Object.values(C.game.passes)) passes.delete(p);
    // (the same one picks again; a tournament this keeps happening to is scored without it)
    if (++C.lost < TOURNAMENTS.lostMax) {
      for (const s of people(C)) say(s.pl, `${nameOf.get(C.game.id)} ${why}: pick another game.`);
      return toPick(C);
    }
    for (const s of people(C)) say(s.pl, `${nameOf.get(C.game.id)} ${why}: no points for that one.`);
    over(C.game.key, inNext(C).map((s) => ({ seat: s.id, place: null })));
  }

  /* ---------- kept through a restart (keep.mjs) ---------- */
  const NOT_KEPT = new Set(["pl"]);
  function save(t = clock()) {
    savedAt = t;
    saveDue = false;
    shelf.save([...cups.values()].map((C) => ({ code: C.code, state: { C: plain(C, NOT_KEPT) } })));
  }
  function wake() {
    const t = clock();
    for (const { code, at, state } of shelf.load()) try {
      const C = shiftTimes(state.C, t - at);
      if (cups.has(code)) continue;
      for (const s of C.seats) {
        Object.assign(s, { pl: null, awayAt: s.npc ? 0 : t, back: Boolean(s.npc) });
        seq = Math.max(seq, s.id);
        if (s.npc) draft.adopt(C, [s.npc]);
      }
      C.emptyAt = t;
      if (C.phase === "play") {
        C.touched = t;
        for (const [id, pass] of Object.entries(C.game.passes)) passes.set(pass, { key: C.game.key, seat: Number(id), name: seatAt(C, Number(id))?.name ?? "Guest" });
      }
      cups.set(code, C);
    } catch (e) {
      log(`tournaments: party ${code} wasn't taken up again (${e.message})`);
    }
    if (cups.size) log(`tournaments: ${cups.size} taken up again after the restart`);
  }

  /* ---------- a page's socket ---------- */
  const spend = (pl) => {
    const t = clock(), b = pl.ops;
    b.n = Math.min(TOURNAMENTS.opsPerSec * 2, b.n + ((t - b.at) / 1000) * TOURNAMENTS.opsPerSec);
    b.at = t;
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  };
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    if (!spend(pl)) return say(pl, "One thing at a time.");
    const C = pl.room, s = pl.seat, host = C && C.host === s?.id;
    switch (m.op) {
      case "new":
        return make(pl, m);
      case "join":
        return join(pl, m);
      case "leave":
        leave(pl);
        return send(pl, { op: "left" });
      case "set":
        if (C?.phase !== "lobby") return;
        if (!host) return say(pl, "The tournament's host picks that.");
        set(C, m);
        C.touched = clock();
        return push(C);
      case "start":
        if (C?.phase !== "lobby") return;
        if (!host) return say(pl, "The tournament's host starts it.");
        if (C.seats.length + C.npcs < PLAYERS_MIN) return say(pl, "It takes two: share your code, or add a computer player.");
        return begin(C);
      case "call":
        return C?.phase === "call" && C.caller === s.id ? flip(C, m.side) : undefined;
      case "pick":
        return C?.phase === "pick" && C.picker === s.id ? pick(C, pl, m) : undefined;
      case "ways":
        return send(pl, (waysWord ??= JSON.stringify({ op: "ways", ways: Object.fromEntries(LAUNCH_SPORTS.map((g) => [g.id, waysOf(g.id)]).filter(([, w]) => w.length)) })));
      case "again":
        if (C?.phase !== "over") return;
        return host ? again(C) : say(pl, "The tournament's host starts the next one.");
    }
  }
  async function connect(ws, req, identify) {
    if (pages.size >= 1000) return void ws.close(1013, "Send Tournaments is full: try again soon");
    const pl = { id: ++seq, ws, account: 0, name: "Guest", look: null, room: null, seat: null, closed: false, alive: true, missKey: `tournaments:${seq}`, ip: req?.socket ? ipTag(req) : null, ops: { n: TOURNAMENTS.opsPerSec * 2, at: clock() } };
    pages.add(pl);
    const drop = () => {
      if (pl.closed) return;
      pl.closed = true;
      dropped(pl);
      pages.delete(pl);
    };
    ws.on("close", drop);
    ws.on("error", drop);
    ws.on("pong", () => (pl.alive = true));
    const mayRead = frameGate(ws, FRAMES.tournaments, clock);
    let ready = false;
    const early = []; // (what it says before its hello waits for it: who it is decides its name)
    const handle = (m) => {
      try {
        onMsg(pl, m);
      } catch (e) {
        log(`tournaments: ${e.stack ?? e.message}`);
        say(pl, "That didn't work: try again.");
      }
    };
    ws.on("message", (data) => {
      if (!mayRead()) return;
      let m;
      try {
        m = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!ready) return void (early.length < 10 && early.push(m));
      handle(m);
    });
    try {
      const who = (await identify?.(req)) ?? null;
      if (who?.account) (pl.account = who.account), (pl.name = String(who.name ?? `Send ID #${who.account}`).slice(0, 32));
    } catch {}
    send(pl, { op: "hello", name: pl.name, guest: !pl.account });
    ready = true;
    for (const m of early.splice(0)) if (!pl.closed) handle(m);
    return pl;
  }
  function ping() {
    for (const pl of pages) {
      if (!pl.alive) {
        pl.ws.terminate?.();
        continue;
      }
      pl.alive = false;
      try {
        pl.ws.ping?.();
      } catch {}
    }
  }

  return {
    connect, begun, fell, over, tick, save, wake, view,
    has: (code) => cups.has(code),
    /** A game page's pass (its socket's ?cup=, golf's `cup`): { key, seat, name }, or null. */
    pass: (p) => (typeof p === "string" && p.length < 64 && passes.get(p)) || null,
    /** What a code leads to (invites.mjs partyPeek). */
    peek(code) {
      const C = cups.get(code);
      return C ? { accounts: people(C).map((s) => s.account).filter(Boolean), count: people(C).length, max: PLAYERS_MAX, open: C.phase === "lobby" && C.seats.length < PLAYERS_MAX } : null;
    },
    /** The tournament `account` (or a page's `token`, with its code) is in: { code, live, away } (mygame.mjs), or null. */
    seatOf(account, code = null, token = null) {
      const h = token ? hashToken(String(token).slice(0, 64)) : null;
      for (const C of cups.values()) {
        const s = C.seats.find((x) => !x.npc && !x.gone && (h ? C.code === code && x.token === h : account && x.account === account));
        if (s) return { code: C.code, live: LIVE.has(C.phase), away: !here(s) };
      }
      return null;
    },
    start() {
      if (timers.length) return;
      wake();
      timers = [setInterval(tick, 250), setInterval(ping, 25_000)];
      for (const x of timers) x.unref?.();
    },
    stop() {
      timers.forEach(clearInterval);
      timers = [];
      save();
      for (const pl of pages) try {
        pl.ws.close(1012, "restarting");
      } catch {}
    },
    games: () => [...games.keys()],
    rooms: cups,
  };
}
