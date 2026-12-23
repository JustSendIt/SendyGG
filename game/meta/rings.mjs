/**
 * Sendy's Universe: the sky race and the stars of space (UNIVERSE.md §4 "The sky and space", §6
 * "Rings and sky stars"), for one chain. The shape of the sky (the moon, the airspace, the ring zones,
 * the stars) is `public/meta/sky.json`, shared with the 3D client.
 *
 * The race: one ring hangs somewhere in the sky at a time, the same for everyone in the world (every
 * region, guests too, see it). The server spawns it, and it is won by the first Send ID whose move
 * (`mv`, the movement world.mjs already checked and clamped for speed) carries the body's centre
 * (feet + 0.9 m) through the ring's disc: the segment from the last kept position to this one crosses
 * the ring's plane within its radius (+0.5 m); a clamped move counts only as far as the clamp kept it. A
 * move the world doesn't check (a hello, a warp's landing) never passes a ring, and one that lands in the air
 * within LEAP_NEAR (250 m) of a ring after it appeared sits that ring out, so a teleport can't win a race
 * (landing on the ground, as every warp and reload does, and climbing from there is fair). A
 * guest never wins (the world ignores their moves). The winner gets `ringWon` (with the XP the client adds
 * to its own XP) and everyone gets
 * the next ring at once, drawn from the zones by weight, at least `gap` m from the last one and as far
 * as the draw allows from where players are (no one gets one spawned on top of them). A ring nobody
 * takes in `ttl` seconds moves on. Wins are kept per Send ID (`ring_wins`, one row per ring), and the
 * board counts them all-time and for the UTC day.
 *
 * The moon circles the islands once a day (sky.json `moon.orbit`, public/js/meta/moonorbit.js): a ring is
 * never drawn where it will be during the ring's `ttl`, the "moon" zone's shell is round where the moon is when
 * the ring is drawn, and the stars of a group in `stars.ride` (the Moon's Crown) ride round with it.
 *
 * Sky stars: placed in space (sky.json `stars.list`), each collected once ever per Send ID into the
 * `stars` table as `sky:<id>`. The server takes one only when the Send ID's last position on the world
 * socket is within `STAR_NEAR` m of it (positions the socket checked for speed), so a star needs flying
 * to it. A guest's stars live in the browser (`saved: false`), as their shards do.
 */
import { readFileSync } from "node:fs";
import { HttpError, MIN, fail, ipTag, readBody, sendJson, utcDay } from "../sendrh/util.mjs";
import { hollowOf, orbitOf, toMoon } from "../public/js/meta/moonorbit.js";
import { createShelf } from "./keep.mjs";

export const RING_SCHEMA = `
-- the sky race: one row per ring won (the ring's id, who won it, the UTC day)
CREATE TABLE IF NOT EXISTS ring_wins (ring TEXT PRIMARY KEY, account INTEGER NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ring_wins_account ON ring_wins(account, at);
CREATE INDEX IF NOT EXISTS ring_wins_day ON ring_wins(day, account);
`;
export const BODY = 0.9; // the body's centre over the feet (a Sendling is 1.75 tall)
export const PASS_SLACK = 0.5; // m past the ring's radius that still counts (the body is round)
export const STAR_NEAR = 24; // m: how close the socket must last have seen you to a star you take
export const BOARD_SIZE = 25;
export const LEAP_NEAR = 250; // m: a warp or reconnect landing in the air this close to a ring after it appeared sits that ring out
export const GROUND_Y = 3; // m: a landing under this is on the ground (a door, a warp ring, the Launchpad, a reload)

/** sky.json, read once, with its lookups: { doc, stars (id → star), reachAt(y), floorAt(x, z), inAir(p), moonAt(ms), starAt(star, ms), inClub(p, ms) }. */
export function loadSky(file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  return skyOf(doc);
}
export function skyOf(doc) {
  const [bx0, bz0, bx1, bz1] = doc.bounds;
  const R = doc.reach;
  /** How far past the islands' bounds the airspace reaches at height y (player.js TUNE: the same numbers). */
  const reachAt = (y) => Math.min(R.max, R.margin + R.slope * Math.max(0, y - R.from));
  const excess = (x, z) => Math.max(bx0 - x, x - bx1, bz0 - z, z - bz1, 0);
  /** The lowest height you may fly at (x, z): -Infinity over the islands' airspace. */
  const floorAt = (x, z) => {
    const e = excess(x, z);
    return e <= R.margin ? -Infinity : R.from + (e - R.margin) / R.slope;
  };
  const m = doc.moon;
  const orbit = orbitOf(m);
  /** The moon's centre at ms ([x, y, z]); sky.json's p when it has no orbit. */
  const moonAt = (ms) => {
    if (!orbit) return m.p;
    const c = orbit.at(ms);
    return [c.x, c.y, c.z];
  };
  // how far the moon goes in a ring's life
  const drift = orbit ? ((2 * Math.PI * orbit.dist) / orbit.day) * (doc.rings?.ttl ?? 0) * 1000 : 0;
  /** In the moon (or within pad of it): at ms and for a ring's life after, or (no ms) anywhere it goes in its day. */
  const inMoon = (p, pad = 0, ms = null) => {
    if (orbit && ms == null) return orbit.near(p, pad);
    const c = moonAt(ms ?? 0);
    return Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < m.r + pad + drift;
  };
  /** A spot a flyer can be at: under the ceiling, over the airspace's floor, out of the moon. */
  const inAir = (p, pad = 0, ms = null) => p[1] <= doc.ceiling - pad && p[1] >= floorAt(p[0], p[2]) + pad && !inMoon(p, pad, ms);
  const ride = new Set(doc.stars.ride ?? []);
  /** Where a star is at ms: the Moon's Crown rides round with the moon. */
  const starAt = (s, ms) => (orbit && ride.has(s.group) ? orbit.carry(s.p, ms) : s.p);
  // the Holo Moon inside it: where a warp into space may land (world.mjs)
  const hollow = hollowOf(m);
  const lp = {};
  /** Feet p are in the Holo Moon (the club, or its door's tunnel) at ms. */
  const inClub = (p, ms) => {
    if (!hollow) return false;
    const c = moonAt(ms);
    toMoon({ x: c[0], y: c[1], z: c[2], yaw: orbit ? orbit.at(ms).yaw : 0 }, { x: p[0], y: p[1], z: p[2] }, lp);
    return hollow.inside(lp.x, lp.y, lp.z);
  };
  return { doc, stars: new Map(doc.stars.list.map((s) => [s.id, s])), reachAt, floorAt, inMoon, inAir, moonAt, starAt, inClub, orbit };
}

/** Does the body moving from feet `a` to feet `b` pass through `ring` ({ p, n, r })? */
export function passes(ring, a, b) {
  const [cx, cy, cz] = ring.p, [nx, ny, nz] = ring.n;
  const ax = a[0] - cx, ay = a[1] + BODY - cy, az = a[2] - cz;
  const bx = b[0] - cx, by = b[1] + BODY - cy, bz = b[2] - cz;
  const sa = ax * nx + ay * ny + az * nz, sb = bx * nx + by * ny + bz * nz;
  if (sa === sb) return false; // along the plane, or not moving through it
  if (sa > 0 === sb > 0 && sa !== 0 && sb !== 0) return false; // both on one side
  if (sa === 0 && sb === 0) return false;
  const k = sa / (sa - sb);
  const qx = ax + (bx - ax) * k, qy = ay + (by - ay) * k, qz = az + (bz - az) * k;
  return Math.hypot(qx, qy, qz) <= ring.r + PASS_SLACK;
}

/**
 * The race for one chain's world.
 * @param o.db      the net's meta store (store.mjs); ring_wins is made here
 * @param o.sky     loadSky()
 */
export function createRingRace({ db, sky, clock = Date.now, random = Math.random, log = () => {}, leapNear = LEAP_NEAR, score = () => 0 }) {
  db.exec(RING_SCHEMA);
  const R = sky.doc.rings;
  const q = {
    win: db.prepare("INSERT INTO ring_wins (ring, account, day, at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING"),
    all: db.prepare("SELECT account, COUNT(*) AS n, MAX(at) AS last FROM ring_wins GROUP BY account ORDER BY n DESC, last ASC LIMIT ?"),
    day: db.prepare("SELECT account, COUNT(*) AS n, MAX(at) AS last FROM ring_wins WHERE day = ? GROUP BY account ORDER BY n DESC, last ASC LIMIT ?"),
    mineAll: db.prepare("SELECT COUNT(*) AS n, MAX(at) AS last FROM ring_wins WHERE account = ?"),
    mineDay: db.prepare("SELECT COUNT(*) AS n, MAX(at) AS last FROM ring_wins WHERE account = ? AND day = ?"),
    aheadAll: db.prepare("SELECT COUNT(*) AS k FROM (SELECT account, COUNT(*) AS n, MAX(at) AS last FROM ring_wins GROUP BY account) WHERE n > ? OR (n = ? AND last < ?)"),
    aheadDay: db.prepare("SELECT COUNT(*) AS k FROM (SELECT account, COUNT(*) AS n, MAX(at) AS last FROM ring_wins WHERE day = ? GROUP BY account) WHERE n > ? OR (n = ? AND last < ?)"),
    total: db.prepare("SELECT COUNT(*) AS n FROM ring_wins"),
  };
  let ring = null; // { id, p, n, r, zone, born, until }
  let prev = null; // { id, account, name, at } of the last ring won (or { id, expired: true })
  let seq = 0;
  let out = { all: () => {}, one: () => {}, where: () => [] }; // world.mjs attaches its senders and where its Send IDs are
  const shelf = createShelf({ db, game: "rings", clock, log }); // (the ring you're racing to is still there after a restart: keep.mjs)
  const keep = () => shelf.save([{ code: "ring", state: { ring, prev } }]);

  // --- drawing a ring -----------------------------------------------------------------------------
  const pickZone = () => {
    const sum = R.zones.reduce((s, z) => s + z.w, 0);
    let k = random() * sum;
    for (const z of R.zones) if ((k -= z.w) < 0) return z;
    return R.zones.at(-1);
  };
  const span = ([a, b]) => a + random() * (b - a);
  function pointIn(z) {
    if (z.kind === "box") return [span(z.x), span(z.y), span(z.z)];
    if (z.kind === "cyl") {
      const a = random() * Math.PI * 2, d = z.r * Math.sqrt(random());
      return [z.c[0] + Math.cos(a) * d, span(z.y), z.c[1] + Math.sin(a) * d];
    }
    // a shell round a point (round the moon where it is now, for `on: "moon"`), its lower part cut off at dir.y < up
    const c = z.on === "moon" ? sky.moonAt(clock()) : z.c;
    const a = random() * Math.PI * 2, y = z.up + random() * (1 - z.up), s = Math.sqrt(1 - y * y), d = span(z.r);
    return [c[0] + Math.cos(a) * s * d, c[1] + y * d, c[2] + Math.sin(a) * s * d];
  }
  /** Which way the ring faces: level in the islands' sky (a hoop on its edge), tilted up to 50° in space. */
  function facing(z) {
    const yaw = random() * Math.PI * 2, tilt = z.kind === "box" && z.id === "islands" ? 0 : (random() * 2 - 1) * 0.87;
    return [Math.cos(tilt) * Math.sin(yaw), Math.sin(tilt), Math.cos(tilt) * Math.cos(yaw)];
  }
  const r3 = (p) => p.map((v) => Math.round(v * 100) / 100);
  function draw() {
    const players = out.where();
    let best = null, bestScore = -1;
    for (let i = 0; i < 40 && (bestScore < 0 || i < 8); i++) {
      const z = pickZone();
      const p = pointIn(z);
      if (!sky.inAir(p, R.r + 2, clock())) continue;
      if (ring && Math.hypot(p[0] - ring.p[0], p[1] - ring.p[1], p[2] - ring.p[2]) < R.gap) continue;
      // as far as the draw allows from every player (up to 300 m: past that it's a fair race anyway)
      const near = players.reduce((m, q) => Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])), Infinity);
      const score = Math.min(300, near);
      if (score > bestScore) (best = { p, z }), (bestScore = score);
    }
    if (!best) best = { p: [0, 60, 0], z: R.zones[0] }; // the islands' sky never fails, but just in case
    const born = clock();
    return { id: `${born.toString(36)}${(++seq).toString(36)}`, p: r3(best.p), n: r3(facing(best.z)), r: R.r, zone: best.z.id, born, until: born + R.ttl * 1000 };
  }
  const wire = (r) => (r ? { id: r.id, p: r.p, n: r.n, r: r.r, zone: r.zone, born: r.born, until: r.until } : null);
  /** A new ring for everyone (`why`: "won" after a pass, "moved" when one expired, "start"). */
  function spawn(why = "start") {
    ring = draw();
    keep();
    out.all({ t: "ring", ring: wire(ring), prev, why });
    return ring;
  }

  // --- counting -----------------------------------------------------------------------------------
  function countsOf(account, t = clock()) {
    const a = q.mineAll.get(account), d = q.mineDay.get(account, utcDay(t));
    return { all: a.n, today: d.n, rankAll: a.n ? q.aheadAll.get(a.n, a.n, a.last).k + 1 : null, rankToday: d.n ? q.aheadDay.get(utcDay(t), d.n, d.n, d.last).k + 1 : null };
  }

  return {
    /** world.mjs hands over its senders (all(obj): every socket in the world; one(pl, obj)) and where() its Send IDs are. */
    attach(senders) {
      out = senders;
      if (ring) return;
      const was = shelf.load()[0]?.state;
      if (!(was?.ring?.until > clock()) || was.ring.r !== R.r) return void spawn("start");
      ({ ring, prev = null } = was);
      keep();
    },
    /** What a socket hears on hello: the ring now (and who took the last one). */
    hello: () => ({ t: "ring", ring: wire(ring), prev, why: "hello" }),
    get ring() {
      return ring;
    },
    /**
     * A move the world didn't check (a hello, a warp's landing): one that lands in the air near a ring already up sits
     * that ring out. Landing on the ground is what every warp, door, respawn and reload does (and climbing from there
     * to a ring is the race), so it never counts against you.
     */
    leapt(pl, p) {
      if (p[1] < GROUND_Y) return;
      pl.raceLeap = { at: clock(), p };
    },
    /** A Send ID's move the world kept (from → to, feet): won when it passes through the ring. */
    moved(pl, from, to) {
      if (!ring || pl.guest || !pl.account) return false;
      const lp = pl.raceLeap;
      if (lp && lp.at >= ring.born && Math.hypot(lp.p[0] - ring.p[0], lp.p[1] - ring.p[1], lp.p[2] - ring.p[2]) < leapNear) return false;
      if (!passes(ring, from, to)) return false;
      const t = clock();
      if (q.win.run(ring.id, pl.account, utcDay(t), t).changes !== 1) return false;
      const won = ring;
      prev = { id: won.id, account: pl.account, name: pl.name, at: t };
      log(`rings: Send ID #${pl.account} took ring ${won.id} (${won.zone})`);
      const uxp = score(pl.account, "ring", t); // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
      out.one(pl, { t: "ringWon", id: won.id, xp: R.xp, uxp, p: won.p, ...countsOf(pl.account, t) });
      spawn("won");
      return true;
    },
    /** Once a second: a ring nobody took in its time moves on. */
    tick() {
      if (ring && clock() >= ring.until) {
        prev = { id: ring.id, expired: true, at: clock() };
        spawn("moved");
      }
    },
    countsOf,
    /** Tests only: hang the ring at p facing n (as if it had just appeared). */
    _place(p, n = [0, 0, 1]) {
      const born = clock();
      ring = { id: `${born.toString(36)}${(++seq).toString(36)}`, p, n, r: R.r, zone: "test", born, until: born + R.ttl * 1000 };
      return ring;
    },
    /** The board: all-time and today's (UTC) top `n`, by rings won (a tie goes to whoever got there first). */
    board(n = BOARD_SIZE, t = clock()) {
      const rows = (rs) => rs.map((r) => ({ account: r.account, n: r.n, last: r.last }));
      return { all: rows(q.all.all(n)), today: rows(q.day.all(utcDay(t), n)), day: utcDay(t), total: q.total.get().n };
    },
  };
}

// --- HTTP: the board and the stars (routes.mjs hands /api/rh/meta/rings and /skystar here) -----------------
/**
 * GET  /api/rh/meta/rings            the board: { ring, all: [{account, name, n}], today: […], day, me? }
 * POST /api/rh/meta/skystar {starId}  a star of space: { starId, saved, total, xp } (guests: saved false)
 * Answers false for any other path.
 */
export async function skyRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/rings" && p !== "/api/rh/meta/skystar") return false;
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.race || !m.sky) fail(503, "the sky isn't open on this chain yet");
  if (p === "/api/rh/meta/rings") {
    if (req.method !== "GET") fail(405, "method not allowed");
    if (!m.limit(`metarings:${key}`, 60, MIN)) fail(429, "slow down");
    const b = m.race.board();
    const named = (rows) => Promise.all(rows.map(async (r) => ({ account: r.account, name: await m.facts.name(r.account).catch(() => `Send ID #${r.account}`), n: r.n })));
    const [all, today] = await Promise.all([named(b.all), named(b.today)]);
    const ring = m.race.ring;
    return ok({ ring: ring ? { id: ring.id, p: ring.p, zone: ring.zone, until: ring.until } : null, all, today, day: b.day, total: b.total, xp: m.sky.doc.rings.xp, ...(who.account ? { me: { account: who.account, ...m.race.countsOf(who.account) } } : {}) });
  }
  // a star of space
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!m.limit(`metaskystar:${key}`, 40, MIN)) fail(429, "slow down");
  const { starId } = await readBody(req, 2048);
  const star = m.sky.stars.get(String(starId ?? ""));
  if (!star) fail(404, "no such star");
  const xp = m.sky.doc.stars.xp;
  if (!who.account) return ok({ starId: star.id, saved: false, xp });
  const at = m.world.whereIs(who.account);
  if (!at) throw new HttpError(409, "fly to it in the world: the world socket hasn't seen you", { notHere: true });
  const sp = m.sky.starAt(star, Date.now());
  const d = Math.hypot(at.p[0] - sp[0], at.p[1] - sp[1], at.p[2] - sp[2]);
  if (d > STAR_NEAR) throw new HttpError(409, "that star is too far from where the world last saw you", { notHere: true, d: Math.round(d) });
  if (!m.progress.star(who.account, `sky:${star.id}`)) throw new HttpError(409, "you already have this star", { already: true });
  return ok({ starId: star.id, saved: true, xp, total: m.progress.stars(who.account).length });
}
