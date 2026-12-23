/**
 * Sendy's Universe: the Send Spire's server half (UNIVERSE.md §4 "The Send Spire"), for one chain: the board of the
 * lowest safe BASE pulls. The spire, its exit and its landing zone are `public/js/meta/peak/site.js`, the opening's
 * physics `freefall.js`, shared with the 3D client.
 *
 * A jump is read from the moves the world already checked and clamped for speed (world.mjs `mv`: 80 m/s down, 40
 * across), and their codes (peak/site.js PEAK_ANIM: 82 freefall, 83 tracking, 84 the pull and the canopy, 85 a crash),
 * never from what the client says:
 * - the exit: the first freefall move, straight from standing on the summit within `JUMP.exitR` m of the prow's tip;
 * - the pull: the first canopy move; its height over the ground there is the pull, its
 *   time since the exit the delay (over the field: the ground you'll land on, not the spire's ledges). A pull lower than an opening from that speed needs (freefall.js minOpenAlt, less
 *   `JUMP.slack`) is thrown out;
 * - the landing: a move on foot (idle, walk, run) within `JUMP.land` m of the ground, straight after the canopy, coming
 *   down no faster than `JUMP.sink` m/s over the last canopy moves. A crash's code, any other code, a warp in between,
 *   or `JUMP.maxMs` from the exit, and the jump doesn't count. A page that drops mid-jump (the server's own restart too)
 *   hangs where it is till it's back, and the jump goes on from there, its clock stopped meanwhile (keep.mjs solos).
 * Good jumps are kept in `base_jumps` (Send ID, the pull's height, the delay, how far from the target it landed, the
 * UTC day); the board is the lowest pull per Send ID, all time and today. Guests' jumps stay in their browser.
 */
import { MIN, fail, ipTag, sendJson, utcDay } from "../sendrh/util.mjs";
import { CENTER, PEAK_ANIM, spireOf } from "../public/js/meta/peak/site.js";
import { minOpenAlt } from "../public/js/meta/peak/freefall.js";
import { mountainsOf } from "../public/js/meta/ski/resort.js";
import { createShelf, nearBy, shiftTimes, solos } from "./keep.mjs";

export const PEAK_SCHEMA = `
-- the Send Spire's BASE jumps: one row per safe landing (pull: m over the ground at the pull; delay_ms: exit to pull;
-- land: m from the landing zone's target)
CREATE TABLE IF NOT EXISTS base_jumps (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, pull REAL NOT NULL, delay_ms INTEGER NOT NULL, land REAL NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS base_jumps_pull ON base_jumps(pull);
CREATE INDEX IF NOT EXISTS base_jumps_day ON base_jumps(day, pull);
CREATE INDEX IF NOT EXISTS base_jumps_account ON base_jumps(account, pull);
`;
export const CODE = PEAK_ANIM;
export const JUMP = { exitR: 9, exitDrop: 3, land: 2.5, sink: 7, slack: 0.8, minDelayMs: 800, maxMs: 6 * 60_000 };
export const BOARD_SIZE = 25;
const ON_FOOT = new Set([0, 1, 2]);

/**
 * @param o.db   the net's meta store (store.mjs); the table is made here
 * @param o.sky  the sky (rings.mjs loadSky): the mountains' ground under a pull and a landing
 */
export function createPeak({ db, sky = null, clock = Date.now, log = () => {}, score = () => 0 }) {
  db.exec(PEAK_SCHEMA);
  const alone = solos({ clock }), shelf = createShelf({ db, game: "peak", clock, log });
  const q = {
    jump: db.prepare("INSERT INTO base_jumps (account, pull, delay_ms, land, day, at) VALUES (?,?,?,?,?,?)"),
    bestAll: db.prepare("SELECT account, MIN(pull) AS pull, delay_ms FROM base_jumps GROUP BY account ORDER BY pull ASC LIMIT ?"),
    bestDay: db.prepare("SELECT account, MIN(pull) AS pull, delay_ms FROM base_jumps WHERE day = ? GROUP BY account ORDER BY pull ASC LIMIT ?"),
    mine: db.prepare("SELECT MIN(pull) AS pull, COUNT(*) AS jumps FROM base_jumps WHERE account = ?"),
    rank: db.prepare("SELECT COUNT(*) AS k FROM (SELECT MIN(pull) AS pull FROM base_jumps GROUP BY account) WHERE pull < ?"),
  };
  const M = sky?.doc ? mountainsOf(sky.doc) : null;
  const S = spireOf(...(M?.center ?? CENTER));
  // a pull's height is over the ground you'll land on (the field below, as a BASE jumper's altimeter reads), not over
  // the spire's own ledges; a landing is on whatever's there (the field, or the spire)
  const fieldAt = (x, z) => Math.max(0, M ? M.heightAt(x, z) : 0);
  const groundAt = (x, z) => Math.max(fieldAt(x, z), S.heightAt(x, z));

  /** A move the world kept (world.mjs onMove): its time and the one before, its code; leap: one it didn't check. */
  function moved(pl, from, to, t, prevT, a, ry, leap) {
    if (pl.guest || !pl.account) return;
    const air = a === CODE.freefall || a === CODE.track, k = pl.jumpKept;
    if (k) {
      // back after their page dropped in the air: on from where they hung
      pl.jumpKept = null;
      if ((air || a === CODE.canopy) && nearBy(to, k.p) && Math.abs(to[1] - k.p[1]) < 60) (pl.baseJump = shiftTimes(k.state.jump, t - k.at)), (pl.peakA = k.state.a), (leap = false);
    }
    const J = pl.baseJump, before = pl.peakA;
    pl.peakA = a;
    if (leap) return void (pl.baseJump = null);
    if (!J) {
      if (!air || !from || !ON_FOOT.has(before)) return; // (off your feet on the prow, not flying or falling in)
      const tip = S.exit.tip, d = Math.hypot(from[0] - tip.x, from[2] - tip.z);
      if (d > JUMP.exitR || from[1] < S.top - JUMP.exitDrop) return; // (not off the exit: freefall from anywhere else isn't a jump here)
      pl.baseJump = { exitT: prevT, pull: null, pullT: 0, lastT: t, lastY: to[1], lastCanopyV: 0 };
      return;
    }
    if (t - J.exitT > JUMP.maxMs) return void (pl.baseJump = null);
    if (air) {
      if (J.pull) pl.baseJump = null; // (back to freefall after the pull: not a jump the board knows)
      else (J.v = (J.lastY - to[1]) / Math.max(1e-3, (t - J.lastT) / 1000)), (J.lastT = t), (J.lastY = to[1]);
      return;
    }
    if (a === CODE.canopy) {
      if (!J.pull) {
        const agl = to[1] - fieldAt(to[0], to[2]), dt = Math.max(1e-3, (t - J.lastT) / 1000), v = Math.max(J.v ?? 0, (J.lastY - to[1]) / dt);
        if (t - J.exitT < JUMP.minDelayMs || agl < JUMP.slack * minOpenAlt(Math.max(0, v))) return void (pl.baseJump = null);
        J.pull = agl;
        J.pullT = t;
      } else J.lastCanopyV = (J.lastY - to[1]) / Math.max(1e-3, (t - J.lastT) / 1000);
      J.lastT = t;
      J.lastY = to[1];
      return;
    }
    // on your feet again: a landing (safe if it came down gently, on the ground, straight from the canopy)
    if (ON_FOOT.has(a) && J.pull != null) {
      const g = groundAt(to[0], to[2]);
      if (Math.abs(to[1] - g) <= JUMP.land && J.lastCanopyV <= JUMP.sink) {
        const land = Math.hypot(to[0] - S.lz.x, to[2] - S.lz.z);
        q.jump.run(pl.account, Math.round(J.pull * 10) / 10, Math.round(J.pullT - J.exitT), Math.round(land * 10) / 10, utcDay(t), Math.round(t));
        score(pl.account, "baseJump", t); // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
      }
    }
    pl.baseJump = null; // (a crash, or anything else: over)
  }

  return {
    moved,
    /** A page gone in the middle of a jump: it's kept a minute for the next one (hello). */
    left(pl) {
      if (pl.jumpKept) alone.again(pl, pl.jumpKept);
      else if (pl.baseJump) alone.put(pl, { jump: pl.baseJump, a: pl.peakA });
    },
    hello(pl) {
      pl.jumpKept ??= alone.take(pl);
    },
    save() {
      const rows = alone.rows();
      shelf.save(rows.length ? [{ code: "jumps", state: rows }] : []);
    },
    load() {
      for (const { state } of shelf.load()) alone.load(state);
    },
    board(t = clock()) {
      const day = utcDay(t);
      return { day, all: q.bestAll.all(BOARD_SIZE), today: q.bestDay.all(day, BOARD_SIZE) };
    },
    mine(account) {
      const r = q.mine.get(account);
      return { pull: r.pull ?? null, jumps: r.jumps, rank: r.pull != null ? q.rank.get(r.pull).k + 1 : null };
    },
    spire: S,
  };
}

// --- HTTP (routes.mjs hands /api/rh/meta/peak here) ------------------------------------------------------------------
/**
 * GET /api/rh/meta/peak   the lowest safe pulls (names filled in) and, signed in, yours
 * Answers false for any other path.
 */
export async function peakRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/peak") return false;
  if (!m.peak) fail(503, "the Send Spire isn't open on this chain yet");
  if (req.method !== "GET") fail(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metapeak:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.peak.board();
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  const named = (rows) => Promise.all(rows.map(async (r) => ({ account: r.account, name: await name(r.account), pull: r.pull, delay: r.delay_ms })));
  const [all, today] = await Promise.all([named(b.all), named(b.today)]);
  const me = who.account ? m.peak.mine(who.account) : null;
  return sendJson(res, 200, { day: b.day, all, today, ...(me?.pull != null ? { me: { account: who.account, ...me } } : {}) });
}
