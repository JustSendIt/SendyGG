/**
 * Sendy Skate's server half (the pages: /skate, js/meta/land/skate.js, and the Skate Island in Sendy Universe,
 * js/meta/skate/island.js; the client is js/meta/skate/net.js). Its socket is /api/rh/skate, of its own, the way Send
 * Sports', Send Racing's, Send Skiing's and Send Royale's are.
 *
 * - **Open rooms**: anyone skating the park (where "park") or the island (where "island") is in an open room of up to
 *   SKATE_SERVER.roomCap; past that a second room opens, and so on. Everyone in a room sees everyone else ride.
 * - **A party** (optional): six letters, one code space with the other games (codeTaken), up to partyMax people, in a
 *   room of its own. Its host can start a timed session: every line each member lands counts, the highest total wins.
 * - **Moves**: at most 15 a second; a position has to be a number inside the world and no faster than a board goes
 *   (a drop-in or a respawn says so, at most once a second). The room hears everyone's newest move 10 times a second.
 * - **Lines**: each landed line is checked again here (skate/tricks.js checkLine: known tricks, held times and spins a
 *   body can do in the time it took, and the points they add up to) before it counts for anything.
 * - **What counts**: for a Send ID, Universe XP (xp.mjs SCORE_XP skateLine, skateSession, skateWin) and its best line in
 *   skate_best, the board everyone reads ({ t: "board" }). Guests skate the same, with nothing kept.
 * - **Board looks** (skate/deck.js lookOk): a graphic from the list and a colour for every part, shown to the room.
 */
import { checkLine } from "../public/js/meta/skate/tricks.js";
import { lookOk } from "../public/js/meta/skate/deck.js";
import { CODE_WORDS, isCode, makeCode } from "../public/js/partycode.js";
import { normCode } from "./sports.mjs";
import { FRAMES, frameGate } from "./frames.mjs";
import { ipTag } from "../sendrh/util.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { CUPGAME, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupRank, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";

export const SKATE_SCHEMA = `
-- Sendy Skate: a Send ID's best line (its points, the tricks' names) and when
CREATE TABLE IF NOT EXISTS skate_best (account INTEGER PRIMARY KEY, best INTEGER NOT NULL, tricks TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS skate_best_best ON skate_best(best);
`;
export const SKATE_SERVER = {
  roomCap: 24, // an open room
  partyMax: 8,
  parties: 300,
  pages: 800,
  wheres: ["park", "island"],
  sessions: [60, 120, 180, 300], // seconds a party's session can run
  bound: 6000, // m from the middle: nothing is further out
  maxSpeed: 60, // m/s (the mega ramp's roll-in tops out near 30)
  warpMs: 1000, // a drop-in or a respawn, at most this often
  lineMs: 300, // a landed line, at most this often
  lineXp: 2000, // a line worth this much pays skateLine
  board: 10,
  tickMs: 100,
  cupSecs: 120, // a tournament's session, when nobody says
  pingMs: 25_000,
};
const SEND_BUFFER = 256 * 1024;
const num = (v) => typeof v === "number" && Number.isFinite(v);

// a computer skater's lines in a tournament's session: how much one is worth, and how long till the next (s)
const NPC_LINES = { easy: [250, 1100, 9, 16], normal: [600, 2400, 7, 13], hard: [1500, 4800, 6, 11] };
const NPC_TRICKS = ["Kickflip", "Heelflip", "Pop shove-it", "50-50", "Boardslide", "Nosegrind", "Manual", "Indy grab", "Melon", "360 flip", "Tailslide", "Backside air"];

/** How a tournament can have it (public/js/tournaments/ways.js): what a party's host picks in the lobby. */
const CUP_WAYS = [{ id: "secs", name: "Minutes", amount: true, std: String(SKATE_SERVER.cupSecs), options: SKATE_SERVER.sessions.map((s) => ({ id: String(s), name: String(s / 60), say: s === 60 ? "1 minute" : `${s / 60} minutes` })) }];

export function createSkate({ db = null, clock = Date.now, log = () => {}, random = Math.random, score = () => 0, looksOf = null, codeTaken = () => false, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(SKATE_SCHEMA);
  const q = db
    ? {
        best: db.prepare("SELECT best FROM skate_best WHERE account = ?"),
        put: db.prepare("INSERT INTO skate_best (account, best, tricks, at) VALUES (?, ?, ?, ?) ON CONFLICT(account) DO UPDATE SET best = excluded.best, tricks = excluded.tricks, at = excluded.at WHERE excluded.best > skate_best.best"),
        top: db.prepare(`SELECT account, best, tricks, at FROM skate_best ORDER BY best DESC, at ASC LIMIT ${SKATE_SERVER.board}`),
      }
    : null;
  const names = new Map(); // account → the name it skated under (for the board, without a database)
  const guestBest = new Map(); // (without a database: the bests this server saw, for its board)
  const pages = new Set();
  const rooms = new Map(); // key → { key, where, code, host, members: Set<page>, session }
  let seq = 0, timers = [], stopped = false;

  const send = (pl, obj) => {
    if (!pl || pl.closed) return;
    if (pl.ws.bufferedAmount > SEND_BUFFER) return; // (a page that doesn't read is sent nothing more till it does)
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { t: "say", text });
  const toRoom = (R, obj, but = null) => {
    const s = JSON.stringify(obj);
    for (const p of R.members) if (p !== but) send(p, s);
  };
  const card = (p) => ({ id: p.id, name: p.name, look: p.look, guest: !p.account });

  /* ---------- rooms ---------- */
  function roomView(R) {
    return { t: "room", key: R.key, where: R.where, code: R.code, host: R.host?.id ?? null, ...(R.cup ? { cup: true } : {}), max: R.code ? SKATE_SERVER.partyMax : SKATE_SERVER.roomCap, members: [...R.members].map(card), session: R.session ? { ends: R.session.ends, secs: R.session.secs } : null };
  }
  function enter(pl, R) {
    leave(pl);
    R.members.add(pl);
    cupIn(R, pl.id, pl);
    pl.room = R;
    pl.last = null;
    toRoom(R, { t: "in", p: card(pl) }, pl);
    send(pl, roomView(R));
  }
  function leave(pl) {
    const R = pl.room;
    if (!R) return;
    pl.room = null;
    R.members.delete(pl);
    if (R.session) R.session.totals.delete(pl.id);
    if (!R.members.size && !R.cup) return void rooms.delete(R.key);
    if (R.host === pl) R.host = [...R.members][0];
    toRoom(R, { t: "out", id: pl.id, host: R.host?.id ?? null });
  }
  function openRoom(pl, where) {
    if (!SKATE_SERVER.wheres.includes(where)) where = "park";
    for (let n = 1; ; n++) {
      const key = `${where}:${n}`;
      const R = rooms.get(key);
      if (R === pl.room) return send(pl, roomView(R));
      if (!R) {
        const fresh = { key, where, code: null, host: null, members: new Set(), session: null };
        rooms.set(key, fresh);
        return enter(pl, fresh);
      }
      if (R.members.size < SKATE_SERVER.roomCap) return enter(pl, R);
    }
  }
  function newParty(pl) {
    if (pl.room?.code) return send(pl, roomView(pl.room));
    if ([...rooms.values()].filter((R) => R.code).length >= SKATE_SERVER.parties) return say(pl, "Every party room is taken: try again in a minute.");
    let code;
    do code = makeCode(random); while (rooms.has(code) || codeTaken(code));
    const R = { key: code, where: pl.where, code, host: pl, members: new Set(), session: null };
    rooms.set(code, R);
    enter(pl, R);
  }
  function joinParty(pl, raw) {
    const code = normCode(raw);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    const R = rooms.get(code);
    if (!R?.code) return misses.miss(...missKeys(pl), code), say(pl, "No skate session has that code.");
    if (R === pl.room) return send(pl, roomView(R));
    if (cupNo(R, pl)) return say(pl, cupNo(R, pl));
    if (R.members.size >= SKATE_SERVER.partyMax) return say(pl, "That skate session is full.");
    enter(pl, R);
  }

  /* ---------- a timed session (a party's host starts it) ---------- */
  function go(pl, secs) {
    const R = pl.room;
    if (!R?.code) return say(pl, "Make or join a party first: a session is a party's.");
    if (R.cup) return; // (it starts by itself)
    if (R.host !== pl) return say(pl, "Only the party's host starts a session.");
    if (R.session) return say(pl, "A session is already running.");
    begin(R, SKATE_SERVER.sessions.includes(secs) ? secs : 120);
  }
  function begin(R, s) {
    R.session = { secs: s, ends: clock() + s * 1000, totals: new Map([...R.members].map((p) => [p.id, 0])) };
    toRoom(R, { t: "go", secs: s, ends: R.session.ends, now: clock() });
  }
  function endSession(R) {
    const S = R.session;
    R.session = null;
    const ranks = [...R.members].map((p) => ({ id: p.id, name: p.name, total: R.cup ? (R.cup.totals[pl2seat(R, p)] ?? 0) : S.totals.get(p.id) ?? 0, account: p.account }));
    if (R.cup) for (const s of cupNpcs(R)) ranks.push({ id: -s.seat, name: s.name, total: R.cup.totals[s.seat] ?? 0, account: 0 });
    ranks.sort((a, b) => b.total - a.total);
    const winner = ranks.length > 1 && ranks[0].total > 0 && ranks[0].total > (ranks[1]?.total ?? 0) ? ranks[0] : null;
    const xp = new Map();
    for (const r of ranks) {
      if (!r.account || r.total <= 0) continue;
      let got = Number(score(r.account, "skateSession")) || 0;
      if (winner === r) got += Number(score(r.account, "skateWin")) || 0;
      xp.set(r.id, got);
    }
    for (const p of R.members) send(p, { t: "end", ranks: ranks.map(({ id, name, total }) => ({ id, name, total })), winner: winner?.id ?? null, xp: xp.get(p.id) ?? 0 });
  }

  /* ---------- a tournament's session (cupgame.mjs) ---------- */
  const pl2seat = (R, p) => cupSeatOf(R, p.id);
  function openCup({ key, seats, level, way }) {
    let code;
    do code = makeCode(random); while (rooms.has(code) || codeTaken(code));
    const t = clock(), cup = { ...cupOf({ key, seats }, t), secs: Number(cupWay(CUP_WAYS, way, seats, random).secs), totals: {}, next: {}, level: NPC_LINES[level] ? level : "normal", came: [], on: false, overAt: 0 };
    rooms.set(code, { key: code, where: "park", code, host: null, members: new Set(), session: null, cup });
    return code;
  }
  function cupTick(R, t) {
    const C = R.cup, here = R.members.size;
    if (C.overAt) return t - C.overAt > CUPGAME.afterMs ? shut(R) : undefined;
    if (C.on) return npcLines(R, t);
    if (cupEmpty(R, here, t)) return cupOver(R, [], cups), shut(R);
    if (!cupReady(R, here, t)) return;
    C.on = true;
    for (const s of cupNpcs(R)) C.next[s.seat] = t + (4 + random() * 8) * 1000;
    begin(R, C.secs);
    cupOn(R, C.secs * 1000, cups, t);
  }
  /** The computer skaters land theirs as the session goes, so everyone sees who's ahead. */
  function npcLines(R, t) {
    const C = R.cup, [lo, hi, a, b] = NPC_LINES[C.level];
    for (const s of cupNpcs(R)) {
      if (t < C.next[s.seat]) continue;
      C.next[s.seat] = t + (a + random() * (b - a)) * 1000;
      const total = Math.round((lo + random() * (hi - lo)) / 10) * 10, tricks = Array.from({ length: 1 + Math.floor(random() * 3) }, () => NPC_TRICKS[Math.floor(random() * NPC_TRICKS.length)]).join(" + ");
      C.totals[s.seat] = (C.totals[s.seat] ?? 0) + total;
      toRoom(R, { t: "line", id: -s.seat, name: s.name, total, tricks, session: C.totals[s.seat] });
    }
  }
  function cupEnd(R) {
    const C = R.cup;
    C.overAt = clock();
    // (whoever skated any of it has their total, their page there at the end or not)
    const rows = C.seats.filter((s) => s.npc || Object.values(C.who).includes(s.seat)).map((s) => ({ seat: s.seat, total: C.totals[s.seat] ?? 0 }));
    cupOver(R, cupRank(rows, (a, b) => b.total - a.total), cups);
  }
  function shut(R) {
    rooms.delete(R.key);
    for (const p of [...R.members]) (p.room = null), send(p, { t: "party", code: null }), openRoom(p, p.where);
  }

  /* ---------- a line landed ---------- */
  function line(pl, m) {
    const now = clock();
    if (now - pl.lineAt < SKATE_SERVER.lineMs) return;
    pl.lineAt = now;
    const r = checkLine(m.entries, num(m.secs) ? m.secs : NaN);
    if (!r.ok) return send(pl, { t: "nope", why: r.why });
    const total = Math.round(r.total);
    const tricks = r.names.slice(0, 6).join(" + ").slice(0, 200);
    let xp = 0, best = false;
    if (pl.account) {
      if (total >= SKATE_SERVER.lineXp) xp = Number(score(pl.account, "skateLine")) || 0;
      names.set(pl.account, pl.name);
      if (q) {
        const was = q.best.get(pl.account)?.best ?? 0;
        if (total > was) q.put.run(pl.account, total, tricks, now), (best = true);
      } else if (total > (guestBest.get(pl.account)?.best ?? 0)) guestBest.set(pl.account, { account: pl.account, best: total, tricks, at: now }), (best = true);
    }
    pl.best = Math.max(pl.best, total);
    const R = pl.room;
    if (R?.session) R.session.totals.set(pl.id, (R.session.totals.get(pl.id) ?? 0) + total);
    if (R?.session && R.cup) R.cup.totals[pl2seat(R, pl)] = (R.cup.totals[pl2seat(R, pl)] ?? 0) + total;
    send(pl, { t: "ok", total, xp, best });
    if (R) toRoom(R, { t: "line", id: pl.id, name: pl.name, total, tricks, session: R.session ? R.session.totals.get(pl.id) : null }, pl);
  }
  function board() {
    const rows = q ? q.top.all() : [...guestBest.values()].sort((a, b) => b.best - a.best || a.at - b.at).slice(0, SKATE_SERVER.board);
    return rows.map((r) => ({ name: names.get(r.account) ?? `Send ID #${r.account}`, account: r.account, best: r.best, tricks: r.tricks }));
  }

  /* ---------- a move ---------- */
  function move(pl, m) {
    const p = m.p;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(num) || !num(m.ry)) return;
    if (Math.hypot(p[0], p[2]) > SKATE_SERVER.bound || Math.abs(p[1]) > 2000) return;
    const now = clock();
    if (pl.last && !m.w) {
      const dt = Math.max(0.05, (now - pl.last.at) / 1000);
      if (Math.hypot(p[0] - pl.last.p[0], p[1] - pl.last.p[1], p[2] - pl.last.p[2]) / dt > SKATE_SERVER.maxSpeed && dt < 3) return;
    }
    if (m.w) {
      if (now - pl.warpAt < SKATE_SERVER.warpMs) return;
      pl.warpAt = now;
    }
    const a = Number.isInteger(m.a) && m.a >= 0 && m.a < 256 ? m.a : 0;
    pl.last = { p: p.map((v) => Math.round(v * 100) / 100), ry: Math.round(m.ry * 1000) / 1000, a, at: now };
    pl.fresh = true;
  }

  /* ---------- a page's messages ---------- */
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    switch (m.t) {
      case "join":
        pl.where = SKATE_SERVER.wheres.includes(m.where) ? m.where : "park";
        return m.code ? joinParty(pl, m.code) : openRoom(pl, pl.where);
      case "party":
        return newParty(pl);
      case "code":
        return joinParty(pl, m.code);
      case "unparty":
        if (pl.room?.cup) return;
        if (pl.room?.code) send(pl, { t: "party", code: null });
        return openRoom(pl, pl.where);
      case "go":
        return go(pl, Number(m.secs));
      case "mv":
        return move(pl, m);
      case "look":
        if (!lookOk(m.look)) return;
        pl.look = { graphic: m.look.graphic, base: m.look.base, ink: m.look.ink, ink2: m.look.ink2, grip: m.look.grip, wheels: m.look.wheels, trucks: m.look.trucks };
        if (pl.room) toRoom(pl.room, { t: "look", id: pl.id, look: pl.look }, pl);
        return;
      case "line":
        return line(pl, m);
      case "board":
        return send(pl, { t: "board", rows: board() });
      case "ping":
        return send(pl, { t: "pong", now: clock() });
    }
  }
  function dropped(pl) {
    leave(pl);
  }
  async function connect(ws, req, identify) {
    if (pages.size >= SKATE_SERVER.pages) return void ws.close(1013, "Sendy Skate is full: try again soon");
    const pl = { id: ++seq, ws, account: 0, name: `Guest ${1000 + (seq % 9000)}`, look: null, sendling: null, where: "park", room: null, last: null, fresh: false, best: 0, lineAt: -Infinity, warpAt: -Infinity, closed: false, alive: true, missKey: `skate:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null };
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
    const mayRead = frameGate(ws, FRAMES.skate, clock);
    let ready = false;
    const early = []; // (what it says before its hello waits for it: who it is decides its name in the room)
    const handle = (m) => {
      try {
        onMsg(pl, m);
      } catch (e) {
        log(`skate: ${e.stack ?? e.message}`);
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
      if (!ready) return void (early.length < 20 && early.push(m));
      handle(m);
    });
    try {
      const who = (await identify?.(req)) ?? null;
      if (who?.account) (pl.account = who.account), (pl.name = String(who.name ?? `Send ID #${who.account}`).slice(0, 32));
      if (pl.cup && !pl.account) pl.name = pl.cup.name;
      if (pl.account && looksOf) pl.sendling = (await looksOf(pl.account)) ?? null;
    } catch {}
    send(pl, { t: "hello", you: pl.id, name: pl.name, guest: !pl.account, sessions: SKATE_SERVER.sessions, now: clock() });
    ready = true;
    for (const m of early.splice(0)) if (!pl.closed) handle(m);
    return pl;
  }

  /* ---------- the clock: every room hears its moves; sessions that are over ---------- */
  function tick() {
    if (stopped) return;
    const now = clock();
    for (const R of [...rooms.values()]) {
      if (R.session && now >= R.session.ends) endSession(R), R.cup && cupEnd(R);
      if (R.cup) cupTick(R, now);
      if (rooms.get(R.key) !== R) continue;
      const ps = [];
      for (const p of R.members) if (p.fresh && p.last) (p.fresh = false), ps.push([p.id, ...p.last.p, p.last.ry, p.last.a]);
      if (ps.length) toRoom(R, { t: "st", ps });
    }
  }
  function ping() {
    for (const pl of pages) {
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
    board,
    /** A party holds this code. */
    has: (code) => {
      const R = rooms.get(normCode(code));
      return Boolean(R?.code);
    },
    /** Send Tournaments' side of it (cupgame.mjs). */
    rooms,
    cup: { games: ["skate"], most: () => SKATE_SERVER.partyMax, ways: () => CUP_WAYS, open: openCup, has: (code) => Boolean(rooms.get(code)?.code), drop: (code) => rooms.has(code) && shut(rooms.get(code)) },
    /** A party's code as the invites read it (invites.mjs partyPeek): who's in, and room for one more. */
    peek(code) {
      const R = rooms.get(normCode(code));
      if (!R?.code) return null;
      const members = [...R.members];
      return { count: members.length, max: SKATE_SERVER.partyMax, accounts: [...new Set(members.map((m) => m.account).filter(Boolean))], ...(R.cup ? { cup: true } : {}), open: members.length < SKATE_SERVER.partyMax, where: R.where };
    },
    /** How it's going: the pages and the rooms. */
    stats: () => ({ pages: pages.size, rooms: [...rooms.values()].map((R) => ({ key: R.code ? "party" : R.key, people: R.members.size, session: Boolean(R.session) })) }),
    start() {
      stopped = false;
      timers = [setInterval(tick, SKATE_SERVER.tickMs), setInterval(ping, SKATE_SERVER.pingMs)];
    },
    stop() {
      stopped = true;
      for (const t of timers) clearInterval(t);
      timers = [];
    },
  };
}
