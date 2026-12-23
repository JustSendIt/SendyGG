/**
 * Games that outlive a dropped connection, and the server's own restart (the owner, 2026-12-11: "Make sure no games
 * disconnect before they are completed. If they do, let users rejoin their previous game."). One set of rules for every
 * game whose rooms live in memory: Send Sports, Send Racing, Send Skiing, the Send Colosseum (Send Golf's rounds are
 * rows in the save already: golf.mjs).
 *
 * - **A seat is its player's till the game is over.** A page that drops is *away*: its token (only its hash is kept) or
 *   its Send ID, from any page, takes the same seat back, where it was. Only Leave gives a seat up.
 * - **Nobody there: the game waits.** With every player's page gone a match or a race stops where it is, for
 *   KEEP.pauseMs, and carries on when the first one is back (KEEP.countMs later, so nobody comes back to a lost point).
 * - **A restart is a drop for everyone.** Every room is written to the save (`live_games`) as the server stops, and every
 *   KEEP.saveMs while a game is on (a crash loses that much of it); the next server takes them up again, gives everyone
 *   KEEP.waitMs to be back, and plays on. A room is read once and its row deleted; one older than KEEP.oldMs is let go.
 *   One that can't be taken up (the new build reads it differently) is let go alone, never the rest with it.
 * - **The open world's the same** (the owner, 2026-12-12: "make sure open-world races don't end when the server restarts"):
 *   the Sky Circuit's races and the Send Cup's heats stand still till their racers are back (`roamers`), and what one
 *   player is in the middle of alone (a lap, a run down the Cup, a BASE jump) waits for them, its clock stopped (`solos`).
 *
 * Table (PRIVACY.md): live_games.
 */
import { createHash, randomBytes } from "node:crypto";
import v8 from "node:v8";

const MIN = 60_000;
export const KEEP = {
  pauseMs: 10 * MIN, waitMs: 15_000, countMs: 3_000, saveMs: 10_000, oldMs: 60 * MIN,
  // out in the world: a racer's place (the others race on), one on a start grid, a race with nobody back to it, how near
  // their last page's spot someone has to turn up for it to be theirs still (m)
  roamMs: 60_000, gridMs: 20_000, openMs: 2 * MIN, roamM: 60,
};

/** A seat's secret: what the page keeps, and the hash the room keeps. */
export const hashToken = (t) => createHash("sha256").update(String(t)).digest("hex");
export function newToken() {
  const token = randomBytes(12).toString("hex");
  return { token, hash: hashToken(token) };
}

/** A deep copy of `o` with no functions in it, nor anything under a key in `drop` (shared and circular parts stay shared). */
export function plain(o, drop = new Set(), seen = new Map()) {
  if (o === null || typeof o !== "object") return typeof o === "function" ? undefined : o;
  if (seen.has(o)) return seen.get(o);
  if (ArrayBuffer.isView(o)) return o;
  let out;
  if (Array.isArray(o)) {
    seen.set(o, (out = []));
    for (const v of o) out.push(plain(v, drop, seen));
    return out;
  }
  if (o instanceof Map) {
    seen.set(o, (out = new Map()));
    for (const [k, v] of o) out.set(plain(k, drop, seen), plain(v, drop, seen));
    return out;
  }
  if (o instanceof Set) {
    seen.set(o, (out = new Set()));
    for (const v of o) out.add(plain(v, drop, seen));
    return out;
  }
  seen.set(o, (out = {}));
  for (const k of Object.keys(o)) if (!drop.has(k) && typeof o[k] !== "function") out[k] = plain(o[k], drop, seen);
  return out;
}

// a clock's reading (ms since 1970), told from every other number a game holds (metres, seconds, seeds under 2^32)
const CLOCK_FROM = 1e11;
/** Every clock reading in `o` moved on by `dt` ms: a game that stood still that long has lost no time. `skip`: keys left alone. */
export function shiftTimes(o, dt, skip = new Set(), seen = new Set()) {
  if (!dt || o === null || typeof o !== "object" || seen.has(o) || ArrayBuffer.isView(o)) return o;
  seen.add(o);
  const isTime = (v) => typeof v === "number" && v > CLOCK_FROM && Number.isFinite(v);
  if (o instanceof Map) {
    for (const [k, v] of o) isTime(v) ? o.set(k, v + dt) : shiftTimes(v, dt, skip, seen);
    return o;
  }
  if (o instanceof Set) {
    for (const v of o) shiftTimes(v, dt, skip, seen);
    return o;
  }
  for (const k of Object.keys(o)) {
    if (skip.has(k)) continue;
    if (isTime(o[k])) o[k] += dt;
    else shiftTimes(o[k], dt, skip, seen);
  }
  return o;
}

export const KEEP_SCHEMA = `
-- the games on now (keep.mjs), so a restart doesn't end them: each room's game, its party code and its state (who is in
-- it, the score, where everyone stands). Written while a game is on, read once by the next server, then deleted
CREATE TABLE IF NOT EXISTS live_games (game TEXT NOT NULL, code TEXT NOT NULL, at INTEGER NOT NULL, state BLOB NOT NULL, PRIMARY KEY (game, code));
`;

const apart = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** Is `p` near enough to the spot `at` for the one who left there to be the one here? */
export const nearBy = (p, at) => apart(p, at) < KEEP.roamM;
/** The ms that metres `a` → `b` take at `vmax` m/s: what's charged for ground covered while a clock stood still, so dropping out never gains any. */
export const owed = (a, b, vmax) => (apart(a, b) / vmax) * 1000;

/**
 * A race out in the world (the Sky Circuit's, a Send Cup heat) and its racers' places.
 * r: { racers: Map(player id → { pl, result, … }), … }; `key`: that race's own state on the player (pl[key]), carried to the new page.
 * - One page drops: its racer's place is kept KEEP.roamMs, the others race on (x.goneAt, x.last: where they were).
 * - Back: the place is theirs at once, but they're `far` till a move of theirs is where they were (their page puts them there).
 * - Nobody's there (every racer's page dropped, or the server restarted): the race stands still (r.heldAt), KEEP.openMs at
 *   most; the first one back waits KEEP.waitMs for the rest, then a count, then goOn(r, dt, t): every clock on by dt.
 * o.tell(r): the racers hear it; o.off(r): nobody came back.
 */
export function roamers({ clock, key, tell = () => {}, goOn = () => {}, off = () => {} }) {
  const here = (x) => !x.goneAt && !x.far;
  const racing = (r) => [...r.racers.values()].filter((x) => !x.result);
  return {
    here,
    /** A racer's page dropped. Is it one whose place is kept? */
    gone(x, pl) {
      if (!x || !pl.account) return false;
      if (!x.far) x.last = { p: pl.p, ry: pl.ry ?? 0, t: pl.lastMvAt ?? clock(), v: pl.circV ?? null }; // (dropped again before they were back in it: it's still where it was)
      Object.assign(x, { goneAt: clock(), far: false });
      return true;
    },
    /** `pl`, arriving: their place in race `r`, if their last page (or the last server) left one: theirs again, its state with it. */
    back(r, pl) {
      const e = pl.account ? [...r.racers].find(([, x]) => x.goneAt && x.pl.account === pl.account) : null;
      if (!e) return null;
      const [id, x] = e, all = [...r.racers];
      r.racers.clear();
      for (const [k, v] of all) r.racers.set(k === id ? pl.id : k, v);
      if (r.winner === id) r.winner = pl.id;
      if (x.pl[key]) pl[key] = x.pl[key];
      x.pl = pl;
      Object.assign(x, { goneAt: 0, far: !x.result, farTill: clock() + KEEP.roamMs });
      return x;
    },
    /** A move of a racer who's `far`: in their place again? */
    placed(x, to) {
      if (!nearBy(to, x.last.p)) return false;
      x.far = false;
      return true;
    },
    late: (x, t, ms = KEEP.roamMs) => !x.result && (x.goneAt ? t - x.goneAt > ms : Boolean(x.far) && t > x.farTill),
    /** Does race `r` stand still at `t`? (Asked every tick while it's on.) */
    waits(r, t) {
      const on = racing(r), inn = on.filter(here);
      if (!on.length) return (r.heldAt = null), false;
      if (r.heldAt == null) {
        if ([...r.racers.values()].some(here)) return false; // (one who's home already is there to see it end: the others have their minute)
        Object.assign(r, { heldAt: t, heldFrom: t, waitTill: 0, goAgain: 0 });
        tell(r);
      }
      if (!inn.length) {
        if (r.waitTill) Object.assign(r, { waitTill: 0, goAgain: 0, heldFrom: t }), tell(r);
        if (t - r.heldFrom > KEEP.openMs) off(r);
        return true;
      }
      if (!r.waitTill) (r.waitTill = t + KEEP.waitMs), tell(r);
      if (inn.length < on.length && t < r.waitTill) return true;
      if (!r.goAgain) (r.goAgain = t + KEEP.countMs), tell(r);
      if (t < r.goAgain) return true;
      const dt = t - r.heldAt;
      Object.assign(r, { heldAt: null, waitTill: 0, goAgain: 0 });
      // (one still away has their minute from now: the race left them where they were)
      for (const x of on) if (!here(x)) (x.last.t = t), x.goneAt ? (x.goneAt = t) : (x.farTill = t + KEEP.roamMs);
      goOn(r, dt, t);
      tell(r);
      return false;
    },
    /** What the pages are told of it: { hold: { for: [names], ms? } } waiting for them, { hold: { ms } } on again in that long, {} racing. */
    view(r, t = clock()) {
      if (r.heldAt == null) return {};
      if (r.goAgain) return { hold: { ms: Math.max(0, r.goAgain - t) } };
      return { hold: { for: racing(r).filter((x) => !here(x)).map((x) => x.pl.name), ...(r.waitTill ? { ms: Math.max(0, r.waitTill - t) } : {}) } };
    },
    /** A racer for the save: who, and where they are (`x`: the rest, without its player). */
    pack: (x, t = clock()) => ({ who: { account: x.pl.account, name: x.pl.name, sendling: x.pl.sendling ?? null }, st: plain(x.pl[key] ?? null), last: x.goneAt || x.far ? x.last : { p: x.pl.p, ry: x.pl.ry ?? 0, t, v: x.pl.circV ?? null } }),
    /** …and the racer again, away till their page is back, under an id no page has. */
    wake({ who, st, last }, rest, t = clock()) {
      const pl = { id: `h${who.account}`, account: who.account, name: who.name, sendling: who.sendling, guest: false, p: last.p, ry: last.ry, ...(st ? { [key]: st } : {}) };
      return { ...rest, pl, last, goneAt: t, far: false };
    },
  };
}

/**
 * What one player was in the middle of alone when their page dropped (or the server stopped): kept KEEP.roamMs for them,
 * its clock stopped the moment they dropped.
 */
export function solos({ clock }) {
  const kept = new Map(); // account → { state, p, at (the moment they dropped), till }
  return {
    put(pl, state) {
      if (!pl.account) return;
      kept.delete(pl.account);
      if (kept.size >= 5000) kept.delete(kept.keys().next().value);
      kept.set(pl.account, { state, p: pl.p, at: clock(), till: clock() + KEEP.roamMs });
    },
    /** …and one they'd come back to but not gone on with (dropped again): as it was. */
    again: (pl, k) => void kept.set(pl.account, { ...k, till: clock() + KEEP.roamMs }),
    /** Theirs, once; null when there's none, or it's too old. */
    take(pl) {
      const k = pl.account ? kept.get(pl.account) : null;
      if (!k) return null;
      kept.delete(pl.account);
      return clock() > k.till ? null : k;
    },
    rows: () => [...kept].filter(([, k]) => clock() <= k.till).map(([account, k]) => [account, plain(k)]),
    /** A restart: their minute starts when the server's up again. */
    load(rows) {
      for (const [account, k] of rows) kept.set(account, { ...k, till: clock() + KEEP.roamMs });
    },
  };
}

/**
 * A saved state with whatever the build that reads it has since added to one: `saved`'s own values, the rest from `fresh`
 * (lists of the same length, one by one: an athlete, a pin). Never a function: those close over the fresh one's state.
 */
export function fillIn(saved, fresh, depth = 4) {
  const isObj = (v) => v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
  if (!depth) return saved;
  if (Array.isArray(saved) && Array.isArray(fresh)) {
    if (saved.length === fresh.length) saved.forEach((v, k) => fillIn(v, fresh[k], depth - 1));
    return saved;
  }
  if (!isObj(saved) || !isObj(fresh)) return saved;
  for (const k of Object.keys(fresh)) {
    if (typeof fresh[k] === "function") continue;
    if (!(k in saved)) saved[k] = fresh[k];
    else fillIn(saved[k], fresh[k], depth - 1);
  }
  return saved;
}

/** One game's shelf in the save: `save([{ code, state }])` (all of its rooms, each time), `load()` → the states, once. */
export function createShelf({ db, game, clock = Date.now, log = () => {} }) {
  if (!db) return { save() {}, load: () => [] };
  db.exec(KEEP_SCHEMA);
  const q = {
    put: db.prepare("INSERT OR REPLACE INTO live_games (game, code, at, state) VALUES (?, ?, ?, ?)"),
    clear: db.prepare("DELETE FROM live_games WHERE game = ?"),
    all: db.prepare("SELECT code, at, state FROM live_games WHERE game = ?"),
  };
  let had = true; // (rows may be there from the server before)
  return {
    save(list) {
      if (!list.length && !had) return;
      const at = clock(), rows = [];
      for (const x of list) {
        try {
          rows.push([x.code, v8.serialize(x.state)]);
        } catch (e) {
          log(`${game}: party ${x.code} wasn't kept (${e.message})`); // (it alone: the rest are)
        }
      }
      try {
        db.exec("SAVEPOINT live_games_save");
        q.clear.run(game);
        for (const [code, state] of rows) q.put.run(game, code, at, state);
        db.exec("RELEASE live_games_save");
        had = rows.length > 0;
      } catch (e) {
        try {
          db.exec("ROLLBACK TO live_games_save; RELEASE live_games_save");
        } catch {}
        log(`${game}: the games on now weren't kept (${e.message})`);
      }
    },
    load() {
      const out = [], t = clock();
      try {
        for (const r of q.all.all(game)) {
          if (t - r.at > KEEP.oldMs) continue;
          try {
            out.push({ code: r.code, at: r.at, state: v8.deserialize(r.state) });
          } catch (e) {
            log(`${game}: party ${r.code} wasn't taken up again (${e.message})`);
          }
        }
        q.clear.run(game);
      } catch (e) {
        log(`${game}: no games taken up again (${e.message})`);
      }
      had = false;
      return out;
    },
  };
}
