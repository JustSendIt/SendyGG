/**
 * Sendy Universe: flags on the Send Moon, the server half (UNIVERSE.md §4 "The Holo Moon"). The rules and the flag's
 * words are `public/js/meta/moonflag-site.js`, shared with the 3D client (moonflags.js draws them).
 *
 * - A visit: the first move the world kept (world.mjs onMove, never what the client says) within FLAG.touch of the
 *   moon's shell, or in the Holo Moon, at the server's clock, is a Send ID's first day on the moon (`moon_visits`, once).
 * - A flag: `{ t: "moonFlag", op: "plant" }` over the world socket plants it where the server last kept you, if that is
 *   the moon's walkable top (moon-local, so it rides the orbit), FLAG.gap from anyone else's; one per Send ID, a plant
 *   again moves it. It keeps the name then (@handle, or Send ID #n), the Send ID and the first visit's time. Everyone in
 *   the world hears `{ t: "moonFlagUp", flag }`. The name is the player's public one (@handle, or Send ID #n, as the
 *   world knows it), through the chat's cleaner; no text of the player's own. A plant that can't be (a guest: sign up
 *   free; off the top; by someone else's flag; too often) is answered `{ t: "moonFlagNo", why, msg }`, never an error.
 *   Guests and read-only accounts see the flags.
 * - The flags: `{ t: "moonFlag", op: "list" }` → `{ t: "moonFlags", flags }`, the newest FLAG.max.
 */
import { toMoon } from "../public/js/meta/moonorbit.js";
import { FLAG, onTop } from "../public/js/meta/moonflag-site.js";
import { cleanChat } from "./text.mjs";

export const MOONFLAG_SCHEMA = `
-- the Send Moon: each Send ID's first time on (or in) it, and its one flag (x, z: on the top, in the moon's frame; ry:
-- which way it faces, in the moon's frame; first_at: the visit; at: when it was planted or last moved)
CREATE TABLE IF NOT EXISTS moon_visits (account INTEGER PRIMARY KEY, first_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS moon_flags (account INTEGER PRIMARY KEY, name TEXT NOT NULL, x REAL NOT NULL, z REAL NOT NULL, ry REAL NOT NULL, first_at INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS moon_flags_at ON moon_flags(at);
`;

const r2 = (v) => Math.round(v * 100) / 100;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const asFlag = (r) => ({ id: r.account, name: r.name, x: r.x, z: r.z, ry: r.ry, first: r.first_at, at: r.at });

/**
 * @param o.db   the net's meta store (store.mjs); the tables are made here
 * @param o.sky  the sky (rings.mjs loadSky): the moon, its orbit, the club
 */
export function createMoonFlags({ db, sky, clock = Date.now }) {
  db.exec(MOONFLAG_SCHEMA);
  const q = {
    visit: db.prepare("INSERT OR IGNORE INTO moon_visits (account, first_at) VALUES (?, ?)"),
    first: db.prepare("SELECT first_at FROM moon_visits WHERE account = ?"),
    plant: db.prepare("INSERT INTO moon_flags (account, name, x, z, ry, first_at, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET name = excluded.name, x = excluded.x, z = excluded.z, ry = excluded.ry, first_at = excluded.first_at, at = excluded.at"),
    near: db.prepare("SELECT account, name, x, z FROM moon_flags WHERE account != ? AND x BETWEEN ? AND ? AND z BETWEEN ? AND ?"),
    list: db.prepare("SELECT account, name, x, z, ry, first_at, at FROM moon_flags ORDER BY at DESC LIMIT ?"),
    one: db.prepare("SELECT account, name, x, z, ry, first_at, at FROM moon_flags WHERE account = ?"),
  };
  const M = sky.doc.moon;
  const poseAt = (t) => (sky.orbit ? sky.orbit.at(t) : { x: M.p[0], y: M.p[1], z: M.p[2], yaw: 0 });
  const low = M.p[1] - M.r - FLAG.touch; // (it goes round level: nothing under this is near it)
  let io = null;

  /** A move the world kept: the first one at the moon is this Send ID's first visit (once a connection, then a no-op). */
  function moved(pl, from, to, t) {
    if (pl.guest || !pl.account || pl.moonSeen || to[1] < low) return;
    const c = poseAt(t);
    if (Math.hypot(to[0] - c.x, to[1] - c.y, to[2] - c.z) > M.r + FLAG.touch && !sky.inClub(to, t)) return;
    pl.moonSeen = true;
    q.visit.run(pl.account, Math.round(t));
  }

  const no = (pl, why, msg) => io?.one(pl, { t: "moonFlagNo", why, msg });
  function plant(pl, t) {
    if (pl.guest || !pl.account) return no(pl, "guest", "Sign in with SendRH.com to plant a flag on the Send Moon: it keeps your name and the day you first came.");
    if (pl.readOnly) return no(pl, "readonly", "Your account is read-only right now, so it can't plant a flag.");
    pl.flagTimes = (pl.flagTimes ?? []).filter((x) => x > t - 60_000);
    if (pl.flagTimes.length >= FLAG.perMinute) return no(pl, "slow", "Give it a moment before you move your flag again.");
    const c = poseAt(t), l = toMoon(c, { x: pl.p[0], y: pl.p[1], z: pl.p[2] });
    if (!onTop(M, l)) return no(pl, "top", "Stand on the top of the Send Moon to plant your flag.");
    const g = FLAG.gap;
    const close = q.near.all(pl.account, l.x - g, l.x + g, l.z - g, l.z + g).find((r) => Math.hypot(r.x - l.x, r.z - l.z) < g);
    if (close) return no(pl, "near", `That's right by ${close.name}'s flag: take a few steps and plant yours.`);
    pl.flagTimes.push(t);
    q.visit.run(pl.account, Math.round(t)); // (standing on it now: a visit, if the world hadn't counted one yet)
    pl.moonSeen = true;
    const moved = Boolean(q.one.get(pl.account));
    const first = q.first.get(pl.account)?.first_at ?? Math.round(t);
    const named = cleanChat(pl.name, 40);
    const name = named && !named.includes("[") ? named : `Send ID #${pl.account}`; // (the public name only; anything the cleaner hid: the Send ID)
    q.plant.run(pl.account, name, r2(l.x), r2(l.z), r2(wrap((pl.ry ?? 0) - c.yaw)), first, Math.round(t));
    io?.all({ t: "moonFlagUp", flag: asFlag(q.one.get(pl.account)), moved });
  }

  const list = () => q.list.all(FLAG.max).map(asFlag);
  return {
    moved,
    /** The world's sending (world.mjs): all(obj) every socket in the world; one(pl, obj); err(pl, code, msg). */
    attach(x) {
      io = x;
    },
    /** `{ t: "moonFlag", op }` from a socket. */
    onMsg(pl, m) {
      const t = clock();
      if (m.op === "plant") return plant(pl, t);
      if (m.op === "list") {
        if ((pl.flagListAt ?? -Infinity) > t - 3000) return; // (once every 3 s is plenty: they change rarely)
        pl.flagListAt = t;
        return io?.one(pl, { t: "moonFlags", flags: list() });
      }
    },
    /** The newest flags, for the client. */
    list,
    /** A Send ID's first visit (ms), or null. */
    firstVisit: (account) => q.first.get(account)?.first_at ?? null,
  };
}
