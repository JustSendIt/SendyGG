/**
 * Party invites (owner, 2026-12-06: "allow you to send an invite to another user in the game to join a sports game
 * party also that send then an invite in the game that they can join directly"). One for every party code: Send Golf,
 * Send Sports, Send Racing, Send Skiing, Send Surfing and the Colosseum share one code space, and an invite is to a code.
 *
 *   GET  /api/rh/meta/invites                      yours still open, and who may invite you: { invites, mode }. Every
 *        game page asks every few seconds (public/js/meta/invites.js); a Send ID's ask also marks it on a page now.
 *   GET  /api/rh/meta/invites/people?code=&q=      the picker: { frens, online, found } (q: an @handle to look up)
 *   POST /api/rh/meta/invites {code, to}           send one (to: a Send ID) → { invite }
 *   POST /api/rh/meta/invites/answer {id, join}    Not now, or Join → { href } (the party's page, while it takes you)
 *   POST /api/rh/meta/invites/mode {mode}          who may invite you: everyone | frens | off
 *   GET  /api/rh/meta/invites/where?code=          what a typed code leads to, whichever game's it is (every Join box,
 *        the launch pad's and the Menu's): { game, label, href, open, why, watch } or why not (owner, 2026-12-06: "Make
 *        sure users can type in the invite code to get into any sports server party")
 *
 * The rules, all judged here:
 *   - Only a Send ID sends, and only into a party it is in, which still takes a joiner, to a Send ID not in it.
 *   - The one invited decides who may: everyone (the default; and you're listed under "Online now" in party rooms
 *     while a game page is open), Frens only (Send IDs that follow each other, friends.mjs), or nobody. Someone they
 *     muted in the 🔔 (SendRH mutes) never reaches them.
 *   - At most PER_MIN a minute and PER_HOUR an hour from a sender, IN_MIN a minute to one player, the same player into
 *     the same party once a PAIR_MS, and OPEN_MAX open at once for one player (the oldest goes).
 *   - An invite goes when the party no longer takes a joiner (a match or fight that started, a full party, a party
 *     that's gone), when the one invited is in it, or after TTL_MS. Golf and racing take a joiner mid-round, so theirs
 *     last while there's room.
 *   - It shows the sender's handle (and Send ID number, for Block), the game and how many are in the party: nothing
 *     else about anyone.
 *
 * What it keeps: the mode per Send ID (invite_modes). Invites and who's on a page live in memory only; an invite's
 * line in the 🔔 is the bell's (sendrh/notifications.mjs), cleared with it.
 */
import { MIN, HOUR, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";
import { CODE_MISSES_TEXT } from "./codemiss.mjs";
import { CODE_WORDS, PARTY_LOCKED, isCode, readCode } from "../public/js/partycode.js";
import { SPORT_PAGES } from "../public/js/routes.js";
import { RACING } from "./racing.mjs";
import { SKIING } from "./skiing.mjs";
import { SURFING } from "./surfing.mjs";
import { CLIMBING } from "./climbing.mjs";
import { MODES } from "../public/js/meta/colosseum/rules.js";
import { RULES } from "../public/js/meta/sports/rules/index.js";

export const INVITES_SCHEMA = `
-- who may invite a Send ID to a party: everyone | frens | off (no row: everyone)
CREATE TABLE IF NOT EXISTS invite_modes (account INTEGER PRIMARY KEY, mode TEXT NOT NULL, at INTEGER NOT NULL);
`;
export const INVITES = { ttlMs: 10 * MIN, perMin: 8, perHour: 40, inMin: 6, pairMs: 30_000, openMax: 5, onlineMs: 40_000, listMax: 30, sweepMs: 15_000 };
export const MODE_IDS = ["everyone", "frens", "off"];
// six letters (partycode.js); four is a Send Golf party from before codes grew (golf.mjs keeps its rows): found or
// "no such party", like any other
const CODE = /^(?:[A-Z]{6}|[A-Z]{4})$/;
const norm = readCode;
const ids = (xs) => [...new Set(xs.map(Number).filter((a) => a > 0))];

/** A party's peek with its host's lock: `taking` is whether it would take a joiner unlocked; `open` is false while locked. */
// (a game a tournament sent its players to takes nobody else: cupgame.mjs)
const lockOf = (room, P) => ({ ...P, taking: P.open && !room.cup, locked: Boolean(room.locked), open: P.open && !room.locked && !room.cup });

/**
 * What a party code holds, from the five party servers' rooms: { game, label, page, accounts, count, max, open } or null.
 * Read only: each server keeps its own rooms (golf.peek; sports, racing, skiing and colosseum's `rooms` maps).
 */
export function partyPeek({ golf, sports, racing, skiing = null, colosseum, royale = null, skate = null, surfing = null, climbing = null, tournaments = null }) {
  return (code) => {
    code = norm(code);
    if (!CODE.test(code)) return null;
    const T = tournaments?.peek?.(code);
    if (T) return { game: "tournaments", label: "Send Tournaments", page: "/tournaments", ...T };
    const S = sports?.rooms?.get(code);
    if (S) {
      const count = S.members.length, max = 2 * S.size;
      return lockOf(S, { game: "sports", label: RULES[S.sport]?.SPORT?.name ?? "Send Sports", page: `/${SPORT_PAGES[S.sport] ?? S.sport}`, accounts: ids(S.members.map((p) => p.account)), count, max, open: S.phase === "room" && !S.solo && count < max });
    }
    const C = colosseum?.rooms?.get(code);
    if (C) {
      const count = C.members.length, max = MODES[C.mode]?.max ?? 2;
      return lockOf(C, { game: "colosseum", label: "the Send Colosseum", page: "/colosseum", accounts: ids(C.members.map((p) => p.account)), count, max, open: C.phase === "room" && count < max });
    }
    const R = racing?.rooms?.get(code);
    if (R) {
      const seats = [...R.seats.values()], count = seats.length, max = RACING.max;
      return lockOf(R, { game: "racing", label: "Send Racing", page: "/racing", accounts: ids(seats.map((s) => s.account)), count, max, open: R.phase !== "over" && count < max });
    }
    const K = skiing?.rooms?.get(code);
    if (K) {
      const seats = [...K.seats.values()], count = seats.length, max = SKIING.max;
      return lockOf(K, { game: "skiing", label: "Send Skiing", page: "/skiing", accounts: ids(seats.map((s) => s.account)), count, max, open: K.phase !== "over" && count < max });
    }
    const W = surfing?.rooms?.get(code);
    if (W) {
      const seats = [...W.seats.values()], count = seats.length, max = SURFING.max;
      return lockOf(W, { game: "surfing", label: "Send Surfing", page: "/surfing", accounts: ids(seats.map((s) => s.account)), count, max, open: W.phase !== "over" && count < max });
    }
    const L = climbing?.rooms?.get(code);
    if (L) {
      const seats = [...L.seats.values()], count = seats.length, max = CLIMBING.max;
      return lockOf(L, { game: "climbing", label: "Send Climbing", page: "/climbing", accounts: ids(seats.map((s) => s.account)), count, max, open: L.phase !== "over" && count < max });
    }
    const G = golf?.peek?.(code);
    if (G) return lockOf(G, { game: "golf", label: "Send Golf", page: "/golf", ...G });
    const Y = royale?.peek?.(code);
    if (Y) return lockOf(Y, { game: "royale", label: "Send Royale", page: "/royale", ...Y });
    const K2 = skate?.peek?.(code);
    if (K2) return lockOf(K2, { game: "skate", label: "Sendy Skate", page: "/skate", ...K2 });
    return null;
  };
}

/**
 * The invites. `peek(code)` is partyPeek's; `bell` the SendRH bell ({notify, clearSrc, muted}); `friends` friends.mjs's
 * ({mutual}); `nameOf(a)` "@handle"; `lookOf(a)` the active Sendling's look; `byHandle(h)` a Send ID or 0; `limit` the
 * rate limiter (sendrh/util.mjs rateLimiter).
 */
export function createInvites({ db, peek, bell = null, friends = null, nameOf = async (a) => `Send ID #${a}`, lookOf = async () => null, byHandle = async () => 0, limit, clock = Date.now, random = Math.random }) {
  db.exec(INVITES_SCHEMA);
  const q = {
    mode: db.prepare("SELECT mode FROM invite_modes WHERE account = ?"),
    setMode: db.prepare("INSERT INTO invite_modes (account, mode, at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET mode = excluded.mode, at = excluded.at"),
  };
  const open = new Map(); // id -> invite
  const seen = new Map(); // account -> when its page last asked
  const pairs = new Map(); // "from>to:code" -> when
  let timer = null;

  const modeOf = (a) => (MODE_IDS.includes(q.mode.get(a)?.mode) ? q.mode.get(a).mode : "everyone");
  const newId = () => {
    for (;;) {
      const id = Math.floor(random() * 2 ** 40).toString(36);
      if (!open.has(id)) return id;
    }
  };
  function drop(inv) {
    open.delete(inv.id);
    try {
      bell?.clearSrc?.(inv.to, `invite:${inv.id}`);
    } catch {}
  }
  /** Drops every invite that no longer stands; returns what's left for `account` (or nothing). */
  function sweep(account = 0) {
    const t = clock();
    const mine = [];
    for (const inv of [...open.values()]) {
      const P = t < inv.exp ? peek(inv.code) : null;
      // (a locked party's invites wait: they work again when its host unlocks it)
      if (!P || !(P.open || (P.locked && P.taking)) || P.accounts.includes(inv.to) || !P.accounts.includes(inv.from)) drop(inv);
      else if (inv.to === account) mine.push({ ...inv, count: P.count, max: P.max });
    }
    for (const [k, at] of pairs) if (t - at > INVITES.pairMs) pairs.delete(k);
    for (const [a, at] of seen) if (t - at > INVITES.onlineMs) seen.delete(a);
    return mine;
  }
  const show = (inv) => ({ id: inv.id, from: inv.fromName, by: inv.from, game: inv.game, label: inv.label, code: inv.code, count: inv.count, max: inv.max, exp: inv.exp });
  /** Whether `from` may invite `to` (their mode, their mutes), as a reason or null. */
  async function refused(from, to) {
    const mode = modeOf(to);
    if (mode === "off" || bell?.muted?.(to, from)) return "they aren't taking party invites";
    if (mode === "frens" && !(await friends?.mutual(from, to).catch(() => false))) return "they take party invites from their Frens only";
    return null;
  }
  async function person(a, extra = {}) {
    const look = await Promise.resolve().then(() => lookOf?.(a)).catch(() => null);
    const name = await Promise.resolve().then(() => nameOf(a)).catch(() => null);
    return { account: a, name: name || `Send ID #${a}`, sendling: look ? { tint: look.tint ?? null, eyeColour: look.eyeColour ?? null, element: look.element ?? null } : null, ...extra };
  }

  return {
    sweep,
    modeOf,
    /** What a typed code leads to: its game, its page, whether it takes a joiner now (and why not), or 404. */
    where(code) {
      const c = norm(code);
      if (!CODE.test(c)) fail(400, CODE_WORDS);
      const P = peek(c);
      if (!P) fail(404, isCode(c) ? `No party has the code ${c}: check the letters. (A party ends a little while after everyone's left it.)` : CODE_WORDS);
      const why = P.open ? null : P.locked ? "locked" : P.count >= P.max ? "full" : P.game === "golf" ? "finished" : "started";
      // the Colosseum seats a latecomer in the stands, racing, skiing, surfing and climbing a full start's too: they go anyway
      return { code: c, game: P.game, label: P.label, href: `${P.page}?party=${c}`, count: P.count, max: P.max, open: P.open, why, locked: Boolean(P.locked), watch: !P.open && !P.locked && (P.game === "colosseum" || ((P.game === "racing" || P.game === "skiing" || P.game === "surfing" || P.game === "climbing") && why === "full")) };
    },
    /** A page's ask: yours still open, newest first; a Send ID on a page now. */
    list(account) {
      if (!account) return { invites: [], mode: null };
      seen.set(account, clock());
      return { invites: sweep(account).sort((a, b) => b.at - a.at).map(show), mode: modeOf(account) };
    },
    setMode(account, mode) {
      if (!MODE_IDS.includes(mode)) fail(400, "who may invite you: everyone, frens or off");
      q.setMode.run(account, mode, clock());
      if (mode === "off") for (const inv of [...open.values()]) if (inv.to === account) drop(inv);
      return { mode };
    },
    /** The picker for a party's member `from`: Frens on a page now, then others on a page who take anyone's invites. */
    async people(from, code, handle = "") {
      const P = peek(code);
      if (!P || !P.accounts.includes(from)) fail(403, "you can invite players into a party you're in");
      sweep();
      const t = clock(), frens = [], online = [];
      const here = [...seen].filter(([a, at]) => a !== from && t - at <= INVITES.onlineMs && !P.accounts.includes(a)).sort((x, y) => y[1] - x[1]).slice(0, 200);
      for (const [a] of here) {
        if (frens.length >= INVITES.listMax && online.length >= INVITES.listMax) break;
        const mode = modeOf(a);
        if (mode === "off" || bell?.muted?.(a, from)) continue;
        if (await friends?.mutual(from, a).catch(() => false)) frens.length < INVITES.listMax && frens.push(await person(a));
        else if (mode === "everyone" && online.length < INVITES.listMax) online.push(await person(a));
      }
      let found = null;
      const h = String(handle ?? "").trim().replace(/^@/, "");
      if (h) {
        if (!/^[A-Za-z0-9_.-]{1,32}$/.test(h)) fail(400, "a handle is letters, numbers, _ . or -");
        const a = /^\d+$/.test(h) ? Number(h) : Number(await byHandle(h).catch(() => 0)) || 0;
        found = a > 0 && a !== from ? await person(a, { inParty: P.accounts.includes(a) }) : null;
      }
      return { code: norm(code), game: P.game, label: P.label, frens, online, found, searched: Boolean(h) };
    },
    /** Sends one: everything judged here. */
    async send(from, code, to) {
      code = norm(code);
      to = Number(to);
      if (!Number.isInteger(to) || to <= 0) fail(400, "invite whom? (a Send ID)");
      if (to === from) fail(400, "that's you");
      if (!limit(`invite:a${from}`, INVITES.perMin, MIN) || !limit(`invite1h:a${from}`, INVITES.perHour, HOUR)) fail(429, "That's a lot of invites: give it a minute.");
      const P = peek(code);
      if (!P) fail(404, `no party has the code ${code}`);
      if (!P.accounts.includes(from)) fail(403, "you can invite players into a party you're in");
      if (P.locked) fail(409, "This party is locked: its host unlocks it before anyone new is invited.");
      if (!P.open) fail(409, `party ${code} isn't taking players right now`);
      if (P.accounts.includes(to)) fail(409, "they're in this party already");
      const pair = `${from}>${to}:${code}`, t = clock();
      if (pairs.has(pair) && t - pairs.get(pair) < INVITES.pairMs) fail(429, "You just invited them: give them a moment.");
      const why = await refused(from, to);
      if (why) fail(403, `Can't invite them: ${why}.`);
      if (!limit(`invitein:a${to}`, INVITES.inMin, MIN)) fail(429, "They've had a lot of invites just now: try again in a minute.");
      pairs.set(pair, t);
      for (const old of [...open.values()]) if (old.to === to && old.code === code) drop(old); // a newer one replaces it
      const theirs = [...open.values()].filter((x) => x.to === to).sort((a, b) => a.at - b.at);
      while (theirs.length >= INVITES.openMax) drop(theirs.shift());
      const inv = { id: newId(), from, fromName: await nameOf(from), to, code, game: P.game, label: P.label, page: P.page, at: t, exp: t + INVITES.ttlMs };
      open.set(inv.id, inv);
      try {
        bell?.notify?.(to, { kind: "social", icon: "🎟️", text: `${inv.fromName} invites you to ${P.label}: party ${code}, ${P.count} in it so far. Tap to join while there's room.`, href: `${P.page}?party=${code}`, actor: from, src: `invite:${inv.id}` });
      } catch {}
      return { invite: { ...show(inv), count: P.count, max: P.max, to } };
    },
    /** Not now (gone from the list and the bell), or Join: where to go, while the party still takes them. */
    answer(account, id, join = false) {
      const inv = open.get(String(id ?? ""));
      if (!inv || inv.to !== account) fail(404, "That invite has gone: the party may have started or filled up.");
      const P = peek(inv.code);
      // a locked party's invite is kept for a Join: it works once the host unlocks (it still goes after its time)
      if (join && P?.locked && P.taking) fail(409, PARTY_LOCKED, { locked: true });
      drop(inv);
      if (!join) return { ok: true };
      if (P?.locked) fail(409, PARTY_LOCKED, { locked: true });
      if (!P || !P.open) fail(409, `Party ${inv.code} isn't taking players any more.`);
      return { ok: true, href: `${inv.page}?party=${inv.code}` };
    },
    /** Opening the 🔔's line for a party: the invite it was, answered as Join. */
    byCode(account, code) {
      code = norm(code);
      return [...open.values()].find((x) => x.to === account && x.code === code)?.id ?? null;
    },
    start() {
      if (timer) return;
      timer = setInterval(() => sweep(), INVITES.sweepMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    _open: open,
  };
}

/** The routes; false for any other path. `who` is routes.mjs's caller. */
export async function invitesRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (!p.startsWith("/api/rh/meta/invites") || !m.invites) return false;
  const I = m.invites;
  const ok = (b) => sendJson(res, 200, b);
  if (p === "/api/rh/meta/invites" && req.method === "GET") return ok(I.list(who.account));
  if (p === "/api/rh/meta/invites/where" && req.method === "GET") {
    if (!m.limit(`partywhere:${who.account ? `a${who.account}` : `ip${ipTag(req)}`}`, 60, MIN)) fail(429, "slow down");
    // what a typed code leads to is a guess at a code like a join is: wrong ones are counted, and past the count the
    // answer is "wait", right code or wrong (codemiss.mjs). A Send ID by itself; guests by address
    const guess = m.codeMisses ? (who.account ? [`a${who.account}`, null] : [null, ipTag(req)]) : null;
    if (guess && !m.codeMisses.allowed(...guess)) fail(429, CODE_MISSES_TEXT);
    try {
      return ok(I.where(url.searchParams.get("code")));
    } catch (e) {
      if (guess && e?.status === 404) m.codeMisses.miss(...guess, String(url.searchParams.get("code") ?? "").toUpperCase().replace(/[^A-Z]/g, ""));
      throw e;
    }
  }
  if (!who.account) fail(401, "Party invites need a Send ID: get one at the ID Office (one transaction)", { needAccount: true });
  if (p === "/api/rh/meta/invites/people" && req.method === "GET") {
    if (!m.limit(`invitepeople:a${who.account}`, 30, MIN)) fail(429, "slow down");
    return ok(await I.people(who.account, url.searchParams.get("code"), url.searchParams.get("q") ?? ""));
  }
  if (req.method !== "POST") fail(405, "method not allowed");
  const b = await readBody(req, 4 * 1024);
  if (p === "/api/rh/meta/invites") {
    if (who.readOnly) fail(403, "your Send ID is read-only for now");
    return ok(await I.send(who.account, b.code, b.to));
  }
  if (p === "/api/rh/meta/invites/answer") return ok(I.answer(who.account, b.id ?? I.byCode(who.account, b.code), Boolean(b.join)));
  if (p === "/api/rh/meta/invites/mode") {
    if (!m.limit(`invitemode:a${who.account}`, 20, MIN)) fail(429, "slow down");
    return ok(I.setMode(who.account, String(b.mode ?? "")));
  }
  fail(404, "no such invites route");
}
