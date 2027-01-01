/**
 * Send Royale's server half (the page is /royale: js/meta/land/royale.js, js/meta/royale/): the lobbies, the parties and
 * the matches. Its socket is /api/rh/royale, of its own, the way Send Sports', Send Racing's and Send Skiing's are.
 *
 * - **A party** (optional): six letters, one code space with the other games (codeTaken), up to 10 people; its host
 *   queues it and it plays as one team (a duo's or a squad's: bigger than the mode's team, it's split).
 * - **The lobby**: one a mode (solo, duo, squad). It starts ROYALE_SERVER.quietMs after the last person came in, at
 *   most lobbyMs after the first, or at once with ROYALE.players people in it; computer players fill the rest.
 * - **Send Royale Arenas** (royale/modes.js MODES: sd, elim, pro, tdm, ffa, kc, dom, hp, ctf, gun, duel): a lobby a mode
 *   the same way (ARENA's waits, its seats: 5 a side, 8 alone, 2 in a duel), on the map the first in it picked (or any);
 *   "just my party" starts at once with the party alone (two or more of them, split into even teams), no computer
 *   players. The match runs in the same worker (arena-match.mjs), at most `arenas` at once.
 * - **The match** runs in a worker thread of its own (royale-worker.mjs: royale-match.mjs), at most `matches` at once
 *   (past that, a lobby waits its turn), so a match of 100 never holds up the game server. Every page's message goes to
 *   its match; what the match says goes back to that page alone, a batch a tick.
 * - **A seat is kept**: the page leaves for the match's island (/royale?match=…&seed=…) and comes back with its seat's
 *   token ({ t: "back", token }); a page that drops comes back the same way within `awayMs`, else it's out of the match.
 * - **What counts**: for a Send ID, Universe XP (xp.mjs SCORE_XP royaleMatch, royaleWin) and a row in royale_games for
 *   the board to come. Guests play the same, with nothing kept.
 */
import { Worker } from "node:worker_threads";
import { randomBytes } from "node:crypto";
import { ROYALE } from "../public/js/meta/royale/rules.js";
import { ARENA, MODES as ARENA_MODES, seatsOf } from "../public/js/meta/royale/modes.js";
import { ARENAS, ARENA_IDS } from "../public/js/meta/royale/arenas/index.js";
import { CODE_WORDS, isCode, makeCode } from "../public/js/partycode.js";
import { normCode } from "./sports.mjs";
import { FRAMES, frameGate } from "./frames.mjs";
import { ipTag } from "../sendrh/util.mjs";
import { CODE_MISSES_TEXT, createCodeMisses, missKeys } from "./codemiss.mjs";
import { CUPGAME, cupAlone, cupEmpty, cupIn, cupNo, cupNpcs, cupOf, cupOn, cupOver, cupPeople, cupReady, cupWay, seatOf as cupSeatOf } from "./cupgame.mjs";

export const ROYALE_SCHEMA = `
-- Send Royale: one row per match a Send ID played (its place of how many, its kills and damage)
CREATE TABLE IF NOT EXISTS royale_games (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, mode TEXT NOT NULL, place INTEGER NOT NULL, players INTEGER NOT NULL, kills INTEGER NOT NULL, dmg INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS royale_games_account ON royale_games(account, at);
`;
export const ROYALE_SERVER = {
  matches: 3, // battle royales at once, a worker thread each
  arenas: 4, // arena matches at once (a tenth of one's cost: ten players on a small map)
  lobbyMs: ROYALE.lobbyMs, // the longest a lobby waits for more
  quietMs: ROYALE.minLobbyMs, // …or this long after the last person came in
  partyMax: 10,
  parties: 400,
  pages: 600,
  awayMs: 120_000,
  tickMs: 500,
  pingMs: 25_000,
  stuckMs: 30_000, // a match whose worker sent no stats this long is ended
};
const BACK_MS = 1000, SEND_BUFFER = 256 * 1024;
/** A page's match message with only plain values (numbers, short strings, true/false, up to 3 numbers): nothing else crosses. */
function plain(m) {
  const out = {};
  for (const [k, v] of Object.entries(m).slice(0, 16)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string") out[k] = v.slice(0, 64);
    else if (Array.isArray(v) && v.length <= 3 && v.every((n) => typeof n === "number")) out[k] = v.slice();
  }
  return out;
}
// a page's messages for its match (anything else is the lobby's)
export const MATCH_OPS = new Set(["mv", "ride", "jump", "glide", "stow", "shot", "blow", "pick", "open", "use", "stop", "slot", "reload", "drop", "leave", "kit", "act"]);
const isArena = (mode) => Object.hasOwn(ARENA_MODES, mode);
/** The arena modes and maps, as the lobby card lists them. */
export const ARENA_MENU = { modes: Object.entries(ARENA_MODES).map(([id, m]) => ({ id, name: m.name, short: m.short, teams: m.teams, seats: seatsOf(id), blurb: m.blurb })), maps: ARENA_IDS.map((id) => ({ id, name: ARENAS[id].name, blurb: ARENAS[id].blurb })) };

/**
 * How a tournament can have it (public/js/tournaments/ways.js): every arena mode on any map, or the battle royale itself,
 * alone or with a team of computer players at each one's side. A team mode's empty places are filled with computer players
 * (five a side, always); everyone for themselves is the tournament's own players alone.
 */
const ICONS = { sd: "💣", elim: "🛡️", pro: "🎖️", tdm: "⚔️", ffa: "🔥", kc: "🏷️", dom: "🚩", hp: "👑", ctf: "🏁", gun: "🔫", duel: "🤺", market: "🏜️", quarter: "🏰", port: "⚓", station: "❄️", tower: "🏢", subway: "🚇", hangar: "✈️", temple: "🌴", railyard: "🚂", suburb: "🏡" };
const ROYALE_WAYS = { solo: ["Solo", "🚀", "You alone against 99. The last of you standing wins."], duo: ["Duo", "👥", "You and a computer teammate. The last of you standing wins."], squad: ["Squad", "🪖", "You lead four. The last of you standing wins."] };
const CUP_WAYS = [
  {
    id: "mode", name: "Mode", any: "any arena mode", // (a surprise never draws the long ones)
    tabs: [{ name: "Arenas", icon: "🎯", of: Object.keys(ARENA_MODES) }, { name: "Battle Royale", icon: "🚀", of: Object.keys(ROYALE_WAYS) }],
    options: [
      ...ARENA_MENU.modes.map((m) => ({ id: m.id, name: m.name, icon: ICONS[m.id], about: m.id === "ffa" ? "Everyone for themselves. First to 25." : m.blurb, ...(m.id === "duel" ? { most: 2 } : {}) })),
      ...Object.entries(ROYALE_WAYS).map(([id, [name, icon, about]]) => ({ id, name, say: `Battle Royale ${name}`, icon, about, long: true })),
    ],
  },
  { id: "map", name: "Map", when: { group: "mode", of: Object.keys(ARENA_MODES) }, options: ARENA_MENU.maps.map((m) => ({ id: m.id, name: m.name, icon: ICONS[m.id], about: m.blurb })) },
];

const defaultSpawn = (data) => new Worker(new URL("./royale-worker.mjs", import.meta.url), { workerData: data });

export function createRoyale({ db = null, clock = Date.now, log = () => {}, random = Math.random, score = () => 0, looksOf = null, codeTaken = () => false, spawn = defaultSpawn, misses = createCodeMisses({ clock }), cups = null } = {}) {
  if (db) db.exec(ROYALE_SCHEMA);
  const q = db ? { game: db.prepare("INSERT INTO royale_games (account, mode, place, players, kills, dmg, at) VALUES (?, ?, ?, ?, ?, ?, ?)") } : null;
  const pages = new Set();
  const parties = new Map(); // code → { code, host, members: Set<page> }
  const finals = new Map(); // a seat's token → its final ({ id, r, xp, at }): a page back after the match ended still sees it
  const lobbies = new Map(); // mode → { mode, groups: [[page…]…], first, last, arena, map }
  const matches = new Map(); // id → { id, seed, mode, worker, seats: Map<pid, seat>, started, stats, done, arena, map }
  let seq = 0, mseq = 0, timers = [], stopped = false;

  const send = (pl, obj) => {
    if (!pl || pl.closed) return;
    if (pl.ws.bufferedAmount > SEND_BUFFER) return; // (a page that doesn't read is sent nothing more till it does)
    try {
      pl.ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
    } catch {}
  };
  const say = (pl, text) => send(pl, { t: "say", text });

  /* ---------- parties ---------- */
  const partyView = (P) => ({ t: "party", code: P.code, host: P.host?.id ?? null, ...(P.cup ? { cup: true } : {}), members: [...P.members].map((p) => ({ id: p.id, name: p.name, look: p.look })) });
  const toParty = (P) => { const v = JSON.stringify(partyView(P)); for (const p of P.members) send(p, v); };
  function newParty(pl) {
    if (pl.party) return toParty(pl.party);
    if (parties.size >= ROYALE_SERVER.parties) return say(pl, "Every party room is taken: try again in a minute.");
    let code;
    do code = makeCode(random); while (parties.has(code) || codeTaken(code));
    const P = { code, host: pl, members: new Set([pl]) };
    parties.set(code, P);
    pl.party = P;
    toParty(P);
  }
  function joinParty(pl, raw) {
    const code = normCode(raw);
    if (!isCode(code)) return say(pl, CODE_WORDS);
    if (!misses.allowed(...missKeys(pl))) return say(pl, CODE_MISSES_TEXT);
    const P = parties.get(code);
    if (!P) return misses.miss(...missKeys(pl), code), say(pl, "No party has that code.");
    if (P === pl.party) return toParty(P);
    if (cupNo(P, pl)) return say(pl, cupNo(P, pl));
    if (P.cup && P.on) {
      // (a tournament's match is on: their pass is their way back to their place in it)
      const M = [...matches.values()].find((x) => x.cup === P), s = M && [...M.seats.values()].find((x) => cupSeatOf(P, String(x.pid).slice(1)) === pl.cup.seat);
      if (!s) return say(pl, "This match started without you: you're in the next game.");
      send(pl, { t: "start", id: M.id, seed: M.seed, mode: M.mode, token: s.token, pid: s.pid, ...(M.arena ? { arena: true, map: M.map } : {}) });
      return back(pl, s.token);
    }
    if (P.members.size >= ROYALE_SERVER.partyMax) return say(pl, "That party is full.");
    if (pl.lobby) unqueue(pl);
    leaveParty(pl);
    P.members.add(pl);
    cupIn(P, pl.id, pl);
    pl.party = P;
    if (P.host && lobbyOf(P.host)) unqueue(P.host); // (the party's changed: its host queues it again)
    toParty(P);
  }
  function leaveParty(pl) {
    const P = pl.party;
    if (!P) return;
    pl.party = null;
    P.members.delete(pl);
    if (lobbyOf(pl)) unqueue(pl);
    send(pl, { t: "party", code: null }); // (told first: the last one out empties the party, and still hears it)
    if (P.cup) return P.members.size ? toParty(P) : undefined; // (a tournament's: its clock lets it go)
    if (!P.members.size) return void parties.delete(P.code);
    if (P.host === pl) P.host = [...P.members][0];
    toParty(P);
  }

  /* ---------- lobbies ---------- */
  const lobbyOf = (pl) => pl.lobby ?? null;
  const humansIn = (L) => L.groups.reduce((s, g) => s + g.length, 0);
  const startsAt = (L) => (L.arena ? Math.min(L.first + ARENA.lobbyMs, L.last + ARENA.quietMs) : Math.min(L.first + ROYALE_SERVER.lobbyMs, L.last + ROYALE_SERVER.quietMs));
  const seatsIn = (L) => (L.arena ? seatsOf(L.mode) : ROYALE.players);
  const running = (arena) => [...matches.values()].filter((M) => Boolean(M.arena) === arena).length;
  const full = (arena) => running(arena) >= (arena ? ROYALE_SERVER.arenas : ROYALE_SERVER.matches);
  function lobbyView(L) {
    return { t: "lobby", mode: L.mode, map: L.map ?? null, people: humansIn(L), of: seatsIn(L), at: startsAt(L), now: clock(), busy: full(Boolean(L.arena)) };
  }
  const toLobby = (L) => { const v = JSON.stringify(lobbyView(L)); for (const g of L.groups) for (const p of g) send(p, v); };
  function queue(pl, mode, { map = "any", fill = true } = {}) {
    const arena = isArena(mode);
    if (!arena && !Object.hasOwn(ROYALE.teams, mode)) return say(pl, "Pick a mode.");
    if (pl.seat) return say(pl, "You're in a match.");
    if (pl.party?.cup) return; // (it starts by itself)
    if (pl.party && pl.party.host !== pl) return say(pl, "Your party's host starts it.");
    const group = pl.party ? [...pl.party.members].filter((p) => !p.seat && !p.closed) : [pl];
    if (arena && group.length > seatsOf(mode)) return say(pl, `Your party's too big for ${ARENA_MODES[mode].name}: ${seatsOf(mode)} at most.`);
    for (const p of group) if (p.lobby) unqueue(p);
    const pick = ARENAS[map] ? map : null;
    // just my party: at once, alone (two or more of them)
    if (arena && fill === false) {
      if (group.length < 2) return say(pl, "Just your party needs two or more of you: share your party code, or fill with computer players.");
      if (ARENA_MODES[mode].teams === 1 && group.length !== 2) return say(pl, "A duel is two of you.");
      if (full(true)) return say(pl, "Every arena is busy: try again in a minute.");
      return start({ mode, groups: [group], first: clock(), last: clock(), arena: true, map: pick ?? anyMap(), fill: false });
    }
    const key = arena ? `arena:${mode}` : mode;
    const L = lobbies.get(key) ?? lobbies.set(key, { key, mode, groups: [], first: clock(), last: clock(), arena, map: null }).get(key);
    if (arena && !L.groups.length) L.map = pick; // (the first one in picks the map; any, if they didn't)
    else if (arena && !L.map) L.map = pick;
    if (humansIn(L) + group.length > seatsIn(L)) return say(pl, "That lobby's full: it starts in a moment, then try again.");
    if (!L.groups.length) L.first = clock();
    L.groups.push(group);
    L.last = clock();
    for (const p of group) p.lobby = L;
    toLobby(L);
    tick();
  }
  function unqueue(pl) {
    const L = pl.lobby;
    if (!L) return;
    const g = L.groups.find((x) => x.includes(pl));
    L.groups = L.groups.filter((x) => x !== g);
    for (const p of g ?? [pl]) (p.lobby = null), send(p, { t: "lobby", mode: null });
    if (!L.groups.length) lobbies.delete(L.key ?? L.mode);
    else toLobby(L);
  }
  const anyMap = () => ARENA_IDS[Math.floor(random() * ARENA_IDS.length)], newSeed = () => Math.floor(random() * 2 ** 31) >>> 0;

  /* ---------- matches ---------- */
  function start(L) {
    if (stopped) return;
    if (L.key) lobbies.delete(L.key);
    else if (!L.arena) lobbies.delete(L.mode);
    const map = L.arena ? (L.map ?? anyMap()) : null;
    const id = `r${(++mseq).toString(36)}${randomBytes(3).toString("hex")}`, seed = L.seed ?? newSeed();
    const seats = new Map(), people = [];
    L.groups.forEach((g, gi) =>
      g.forEach((pl) => {
        const pid = `p${pl.id}`, seat = { pid, pl, account: pl.account, name: pl.name, token: randomBytes(18).toString("base64url"), away: 0, recorded: false };
        seats.set(pid, seat);
        people.push({ pid, name: pl.name, party: `g${gi}`, look: pl.look ?? null });
        pl.lobby = null;
        pl.seat = seat;
      }),
    );
    let worker;
    try {
      worker = spawn({ id, seed, mode: L.mode, people, ...(L.arena ? { arena: true, map, fill: L.fill !== false } : {}), ...(L.cup ? { bots: cupNpcs(L.cup).map((s) => s.name) } : {}) });
    } catch (e) {
      log(`royale: a match wouldn't start: ${e.message}`);
      for (const s of seats.values()) (s.pl.seat = null), send(s.pl, { t: "lobby", mode: null }), say(s.pl, "The match didn't start: queue again.");
      return;
    }
    const botSeats = !L.arena ? ROYALE.players - people.length : L.fill !== false ? Math.max(0, seatsOf(L.mode) - people.length) : L.cup ? cupNpcs(L.cup).length : 0;
    const M = { id, seed, mode: L.mode, worker, seats, started: clock(), stats: null, done: false, cup: L.cup ?? null, arena: Boolean(L.arena), map, botSeats };
    matches.set(id, M);
    worker.on("message", (m) => fromWorker(M, m));
    worker.on("error", (e) => {
      log(`royale ${id}: ${e.stack ?? e.message}`);
      for (const s of seats.values()) say(s.pl, "The match hit a snag and ended.");
      close(M);
    });
    worker.on("exit", () => close(M));
    for (const s of seats.values()) send(s.pl, { t: "start", id, seed, mode: L.mode, token: s.token, pid: s.pid, ...(map ? { arena: true, map } : {}) }), worker.postMessage({ t: "hello", pid: s.pid });
    log(`royale ${id}: ${L.mode}${map ? ` on ${map}` : ""}, ${people.length} ${people.length === 1 ? "person" : "people"} and ${botSeats} computer players (seed ${seed})`);
  }
  function fromWorker(M, m) {
    if (m.t === "out") {
      for (const [pid, msgs] of m.batch) {
        const s = M.seats.get(pid);
        if (!s) continue;
        // (a final place only: out with the team still fighting waits for the team's, in a "you")
        for (const x of msgs) if (x.t === "you" || (x.t === "out" && !x.wait)) record(M, s, x);
        if (s.pl) send(s.pl, { t: "b", m: msgs });
      }
    } else if (m.t === "fell") {
      const k = Number(String(m.pid).replace(/^\D+/, ""));
      if (M.cup) cups?.fell?.(M.cup.cup.key, String(m.pid).startsWith("bot") ? cupNpcs(M.cup)[k]?.seat : cupSeatOf(M.cup, k));
    } else if (m.t === "stats") M.stats = { ms: m.ms, alive: m.alive, t: m.at, seen: clock() };
    else if (m.t === "over") {
      M.done = true;
      if (M.cup) {
        // (its people by their page, its computer players in the order they were named; whoever left has no place)
        const npcs = cupNpcs(M.cup), of = (p) => (p.bot ? { npc: npcs[Number(String(p.pid).slice(3))]?.npc } : { id: Number(String(p.pid).slice(1)) });
        cupOver(M.cup, (m.over?.cup ?? m.over?.places ?? []).map((p) => ({ ...of(p), place: p.gone ? null : p.place })), cups);
        M.cup.overAt = clock();
      }
      const w = m.over?.places?.find((p) => p.place === 1);
      log(`royale ${M.id}: over at ${Math.round(m.at)} s${w ? `, won by ${w.bot ? "a computer player" : "a person"}` : ""}`);
    }
  }
  /** A person's match is over (out, or the end): their XP and their row, once. */
  function record(M, s, r) {
    if (s.recorded) return;
    s.recorded = true;
    keepFinal(s.token, { id: M.id, r, xp: 0, at: clock() });
    if (!s.account) return;
    // (left on the rocket: no match played, no XP, no row)
    if (r.played === false) return;
    let xp = Number(score(s.account, M.arena ? "arenaMatch" : "royaleMatch")) || 0;
    if (M.arena ? r.won === true : r.place === 1) xp += Number(score(s.account, M.arena ? "arenaWin" : "royaleWin")) || 0;
    try {
      q?.game.run(s.account, M.mode, Math.max(1, r.place | 0), M.arena ? M.seats.size + M.botSeats : ROYALE.players, r.kills | 0, r.dmg | 0, clock());
    } catch (e) {
      log(`royale: a result wasn't kept: ${e.message}`);
    }
    if (xp) finals.get(s.token) && (finals.get(s.token).xp = xp);
    if (xp && s.pl) send(s.pl, { t: "xp", xp });
  }
  function keepFinal(token, f) {
    finals.set(token, f);
    for (const [k, v] of finals) if (finals.size > 2000 || clock() - v.at > ROYALE_SERVER.awayMs * 5) finals.delete(k); else break;
  }
  function close(M) {
    if (!matches.has(M.id)) return;
    matches.delete(M.id);
    if (M.cup && !M.cup.overAt) dropCup(M.cup); // (it broke off: the tournament sees it gone, and picks again)
    for (const s of M.seats.values()) {
      if (s.pl?.seat === s) (s.pl.seat = null), send(s.pl, { t: "closed", id: M.id });
      letGo(s);
    }
    try {
      M.worker.terminate();
    } catch {}
    tick(); // (a lobby waiting its turn)
  }
  function back(pl, token) {
    const t = typeof token === "string" ? token.slice(0, 64) : "";
    if (!t) return;
    if (pl.backAt && clock() - pl.backAt < BACK_MS) return; // (a match's whole story, at most once a second)
    pl.backAt = clock();
    for (const M of matches.values()) {
      if (M.done) continue;
      for (const s of M.seats.values()) {
        if (s.token !== t) continue;
        if (s.pl && s.pl !== pl) (s.pl.seat = null), send(s.pl, { t: "closed", id: M.id, why: "elsewhere" });
        s.pl = pl;
        s.away = 0;
        pl.seat = s;
        if (pl.lobby) unqueue(pl);
        // its party place, kept while it moved to the match's island (a new page): this page takes it
        const old = s.prev;
        s.prev = null;
        if (old && old !== pl && old.party && !pl.party) {
          const P = old.party;
          P.members.delete(old);
          P.members.add(pl);
          pl.party = P;
          old.party = null;
          if (P.host === old) P.host = pl;
          toParty(P);
        }
        M.worker.postMessage({ t: "hello", pid: s.pid });
        return;
      }
    }
    const f = finals.get(t);
    if (f) return void send(pl, { t: "closed", id: f.id, why: "over", final: f.r, xp: f.xp }); // (its match ended while it was away)
    send(pl, { t: "closed", id: null, why: "gone" });
  }
  /** A seat its page never came back to: the party place it kept goes. */
  function letGo(s) {
    if (s.prev?.closed) leaveParty(s.prev);
    s.prev = null;
  }
  const matchOf = (s) => [...matches.values()].find((M) => M.seats.get(s.pid) === s) ?? null;

  /* ---------- the socket ---------- */
  function onMsg(pl, m) {
    if (!m || typeof m !== "object") return;
    const t = typeof m.t === "string" ? m.t : "";
    if (MATCH_OPS.has(t)) {
      const M = pl.seat && matchOf(pl.seat);
      if (M && !M.done) M.worker.postMessage({ t: "in", pid: pl.seat.pid, msg: plain(m) });
      if (t === "leave" && pl.seat) (pl.seat.pl = null), (pl.seat = null); // (its seat sends it nothing more: it's in the lobby)
      return;
    }
    switch (t) {
      case "queue": return queue(pl, typeof m.mode === "string" ? m.mode : "solo", { map: typeof m.map === "string" ? m.map.slice(0, 24) : "any", fill: m.fill !== false });
      case "cancel": return unqueue(pl);
      case "party": return newParty(pl);
      case "join": return joinParty(pl, m.code);
      case "unparty": return leaveParty(pl);
      case "back": return back(pl, m.token);
    }
  }
  function dropped(pl) {
    if (pl.lobby) unqueue(pl);
    // in a match, its party place waits for its page to come back (the move to the match's island is a new page)
    if (pl.seat) (pl.seat.prev = pl), (pl.seat.pl = null), (pl.seat.away = clock());
    else leaveParty(pl);
  }
  async function connect(ws, req, identify) {
    if (pages.size >= ROYALE_SERVER.pages) return void ws.close(1013, "Send Royale is full: try again soon");
    const pl = { id: ++seq, ws, account: 0, name: `Guest ${1000 + (seq % 9000)}`, look: null, party: null, lobby: null, seat: null, closed: false, alive: true, missKey: `royale:${seq}`, ip: req?.socket ? ipTag(req) : null, cup: req?.sendCup ?? null };
    if (pl.cup) pl.name = pl.cup.name;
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
    const mayRead = frameGate(ws, FRAMES.royale, clock);
    let ready = false;
    const early = []; // (what it says before its hello: who it is decides a join or a queue, so they wait for it)
    const handle = (m) => {
      try {
        onMsg(pl, m);
      } catch (e) {
        log(`royale: ${e.stack ?? e.message}`);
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
      if (pl.account && looksOf) pl.look = (await looksOf(pl.account)) ?? null;
    } catch {}
    send(pl, { t: "hello", you: pl.id, name: pl.name, guest: !pl.account, modes: Object.keys(ROYALE.teams), arenas: ARENA_MENU, now: clock() });
    ready = true;
    for (const m of early.splice(0)) if (!pl.closed) handle(m);
    return pl;
  }

  /* ---------- a tournament's match (cupgame.mjs): CUP_WAYS, above ---------- */
  function openCup({ key, seats, way }) {
    const { mode, map = null } = cupWay(CUP_WAYS, way, seats, random), arena = isArena(mode), seed = newSeed();
    if (full(arena)) throw new Error(arena ? "every arena is busy" : "every island is busy");
    let code;
    do code = makeCode(random); while (parties.has(code) || codeTaken(code));
    parties.set(code, { code, host: null, members: new Set(), map, mode, seed, overAt: 0, on: false, cup: cupOf({ key, seats }, clock()) });
    return { code, page: arena ? `/arenas?map=${map}` : `/royale?seed=${seed}` }; // (its own island already: nobody loads two)
  }
  function dropCup(P) {
    parties.delete(P.code);
    for (const M of matches.values()) if (M.cup === P && !M.done) (P.overAt ||= clock()), close(M);
    for (const p of [...P.members]) (p.party = null), send(p, { t: "party", code: null });
  }
  function cupTick(P, t) {
    if (P.on) return P.overAt && t - P.overAt > CUPGAME.afterMs ? dropCup(P) : undefined;
    const here = [...P.members].filter((p) => !p.closed);
    if (cupEmpty(P, here.length, t)) return cupOver(P, [], cups), dropCup(P);
    if (!cupReady(P, here.length, t)) return;
    if (cupAlone(P, here.map((p) => p.id), cups)) return dropCup(P);
    const arena = isArena(P.mode);
    if (full(arena)) return; // (the next one that's free is theirs)
    P.on = true;
    // (each of them a party of their own, in no order: a team mode puts them on its two sides in turn, a battle royale at the head of a team each)
    const groups = here.map((p) => [p, random()]).sort((a, b) => a[1] - b[1]).map(([p]) => [p]);
    const on = (ms) => {
      cupOn(P, ms, cups, t);
      for (const s of cupPeople(P)) if (!here.some((p) => p.cup.seat === s.seat)) cups?.fell?.(P.cup.key, s.seat, true); // (nobody drops in halfway: they're told, and wait in the hall)
    };
    if (!arena) {
      start({ mode: P.mode, groups, first: t, last: t, seed: P.seed, cup: P });
      return on(ROYALE.matchMs + 30_000);
    }
    const { rounds, timeS, roundS, to, teams, size } = ARENA_MODES[P.mode];
    start({ mode: P.mode, groups, first: t, last: t, arena: true, map: P.map, seed: P.seed, fill: teams === 2 && size > 1, cup: P });
    on((rounds ? (2 * to - 1) * (roundS + ARENA.freeze + ARENA.between) : timeS) * 1000);
  }

  /* ---------- the clock: lobbies that are due, seats long away ---------- */
  function tick() {
    if (stopped) return;
    const now = clock();
    // a match whose worker stopped answering (its stats come every 5 s): ended, so its slot frees
    for (const M of [...matches.values()])
        if (now - (M.stats?.seen ?? M.started) > ROYALE_SERVER.stuckMs) {
        log(`royale ${M.id}: no word from its worker in ${Math.round((now - (M.stats?.seen ?? M.started)) / 1000)} s: ended`);
        for (const s of M.seats.values()) say(s.pl, "The match hit a snag and ended.");
        close(M);
      }
    for (const P of [...parties.values()]) if (P.cup) cupTick(P, now);
    for (const L of [...lobbies.values()]) {
      const due = now >= startsAt(L) || humansIn(L) >= seatsIn(L);
      if (!due) continue;
      if (full(Boolean(L.arena))) { if (!L.told) (L.told = true), toLobby(L); continue; }
      start(L);
    }
    for (const M of matches.values()) for (const s of M.seats.values()) if (!s.pl && s.away && now - s.away > ROYALE_SERVER.awayMs) (s.away = 0), letGo(s), M.worker.postMessage({ t: "in", pid: s.pid, msg: { t: "leave" } });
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
    /** A party holds this code. */
    has: (code) => parties.has(normCode(code)),
    /** Send Tournaments' side of it (cupgame.mjs). */
    cup: { games: ["royale"], most: () => ARENA.ffa, ways: () => CUP_WAYS, open: openCup, has: (code) => parties.has(code), drop: (code) => parties.has(code) && dropCup(parties.get(code)) },
    /** A party's code as the invites read it (invites.mjs partyPeek): who's in, and room for one more. */
    peek(code) {
      const P = parties.get(normCode(code));
      if (!P) return null;
      const members = [...P.members];
      return { count: members.length, max: ROYALE_SERVER.partyMax, accounts: [...new Set(members.map((m) => m.account).filter(Boolean))], ...(P.cup ? { cup: true } : {}), open: members.length < ROYALE_SERVER.partyMax && !members.some((m) => m.seat) };
    },
    /** How it's going: the pages, the lobbies, the matches (and each one's cost a tick). */
    stats: () => ({ pages: pages.size, lobbies: [...lobbies.values()].map((L) => ({ mode: L.mode, people: humansIn(L), ...(L.arena ? { map: L.map } : {}) })), matches: [...matches.values()].map((M) => ({ id: M.id, mode: M.mode, people: M.seats.size, ...(M.arena ? { map: M.map } : {}), ...(M.stats ?? {}) })) }),
    start() {
      stopped = false;
      timers = [setInterval(tick, ROYALE_SERVER.tickMs), setInterval(ping, ROYALE_SERVER.pingMs)];
    },
    stop() {
      stopped = true; // (closing a match frees a slot: no lobby may take it now)
      for (const t of timers) clearInterval(t);
      timers = [];
      for (const M of [...matches.values()]) close(M);
    },
  };
}
