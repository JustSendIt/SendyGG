/**
 * Sendy's Universe: the Sendy Ski Resort's server half (UNIVERSE.md §4 "The mountains and the ski resort", §6
 * "Skiing"), for one chain. The mountains, the trails, the Send Cup's gates and the trick scoring are
 * `public/js/meta/ski/resort.js`, shared with the 3D client, so both stand on the same snow.
 *
 * The look: each Send ID's ski gear (skis, poles, suit, helmet, goggles: styles, sizes, colours) is kept in
 * `ski_gear` and rides on the world card (`ski`), so everyone in the instance draws it. POST /api/rh/meta/ski sets it.
 *
 * The Send Cup (slalom): timed from the moves the world already checked and clamped for speed (world.mjs `mv`),
 * never from what the client says. A run starts when a kept move crosses the start line going down (in a heat:
 * at the heat's GO), passes a gate when a move crosses the line between its two poles, and ends when a move
 * crosses the finish line; the time is interpolated along the crossing move. Every gate missed adds
 * `penaltyMs`; more than half missed is no time at all. A warp (a move the world doesn't check) ends the run, and so
 * does nitro (a move with a nitro code, SKI_ANIM.nitro…: no nitro in a timed run, nor across the
 * start). Times are kept in `ski_runs` (best per Send ID, all time and for the UTC day).
 *
 * Heats: racers in one instance (the same shard of the `ski` region) join at the start hut (within `near` m);
 * the heat stays open `openMs`, counts down `countMs`, then goes; crossing the start line before GO is a false
 * start. Results go to everyone in the instance when every racer is in or after `maxMs`. A dropped page or a restart
 * (keep.mjs): the heat stands still till its racers are back where they were (`hold`, `skiBack`); a run on your own too.
 *
 * Tricks: the client says what it landed (air, spins, flips, grabs, rails); the server keeps the last seconds of
 * each skier's kept moves and only scores what they bear out: the air time from the moves flagged in the air
 * (SKI_ANIM.air, nitro lit or not), the height from those moves over the snow below them, the spin from the turn of their headings,
 * a flip only with the air for it, a rail only along a rail's line at its height. It re-scores with
 * resort.js `trickScore` and keeps the day's points per Send ID (`ski_points`). Guests' runs and tricks stay in their
 * browser (the world ignores their moves).
 */
import { HttpError, MIN, fail, ipTag, readBody, sendJson, utcDay } from "../sendrh/util.mjs";
import { KEEP, createShelf, nearBy, owed, plain, roamers, shiftTimes, solos } from "./keep.mjs";
import { cleanGear, crossAt, mountainsOf, skiAirCode, skiNitroCode, SLIDES, TRICK, trickScore } from "../public/js/meta/ski/resort.js";

export const SKI_SCHEMA = `
-- the Ski Lodge: each Send ID's ski gear (resort.js cleanGear's shape, as JSON)
CREATE TABLE IF NOT EXISTS ski_gear (account INTEGER PRIMARY KEY, gear TEXT NOT NULL, at INTEGER NOT NULL);
-- the Send Cup: one row per finished run (ms: with penalties; raw: the clock alone)
CREATE TABLE IF NOT EXISTS ski_runs (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, course TEXT NOT NULL, ms INTEGER NOT NULL, raw INTEGER NOT NULL, missed INTEGER NOT NULL, top REAL NOT NULL, heat INTEGER, day TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ski_runs_course ON ski_runs(course, ms);
CREATE INDEX IF NOT EXISTS ski_runs_day ON ski_runs(course, day, ms);
CREATE INDEX IF NOT EXISTS ski_runs_account ON ski_runs(account, course, ms);
-- trick points per Send ID per UTC day, and the day's best trick (its score and its generated name)
CREATE TABLE IF NOT EXISTS ski_points (account INTEGER NOT NULL, day TEXT NOT NULL, pts INTEGER NOT NULL, tricks INTEGER NOT NULL, best INTEGER NOT NULL, best_label TEXT NOT NULL, PRIMARY KEY (account, day));
`;
export const SKI_REGION = "ski";
export const HEAT = { openMs: 15_000, countMs: 4_000, maxMs: 150_000, keepMs: 25_000, max: 8, near: 45 };
export const BOARD_SIZE = 25;
const KEEP_MS = 9_000; // how far back each skier's kept moves go
const GEAR_MAX = 1200; // bytes of gear JSON
const VMAX = 40; // m/s: the world's fastest across, but for a car (what the metres a page covered while its clock stood still are charged at)

const wrapPi = (r) => Math.atan2(Math.sin(r), Math.cos(r));
const flat = (p) => [p[0], p[2]];

/**
 * @param o.db   the net's meta store (store.mjs); the ski tables are made here
 * @param o.sky  rings.mjs loadSky() (its doc: the islands' bounds and the airspace, which place the mountains)
 */
export function createSki({ db, sky, clock = Date.now, log = () => {}, score = () => 0 }) {
  db.exec(SKI_SCHEMA);
  const M = mountainsOf(sky.doc);
  const C = M.course;
  const q = {
    gear: db.prepare("SELECT gear FROM ski_gear WHERE account = ?"),
    setGear: db.prepare("INSERT INTO ski_gear (account, gear, at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET gear = excluded.gear, at = excluded.at"),
    run: db.prepare("INSERT INTO ski_runs (account, course, ms, raw, missed, top, heat, day, at) VALUES (?,?,?,?,?,?,?,?,?)"),
    bestAll: db.prepare("SELECT account, MIN(ms) AS ms, MAX(at) AS at FROM ski_runs WHERE course = ? GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    bestDay: db.prepare("SELECT account, MIN(ms) AS ms, MAX(at) AS at FROM ski_runs WHERE course = ? AND day = ? GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    mineBest: db.prepare("SELECT MIN(ms) AS ms, COUNT(*) AS runs FROM ski_runs WHERE account = ? AND course = ?"),
    mineDay: db.prepare("SELECT MIN(ms) AS ms FROM ski_runs WHERE account = ? AND course = ? AND day = ?"),
    rankAll: db.prepare("SELECT COUNT(*) AS k FROM (SELECT MIN(ms) AS ms FROM ski_runs WHERE course = ? GROUP BY account) WHERE ms < ?"),
    addPts: db.prepare("INSERT INTO ski_points (account, day, pts, tricks, best, best_label) VALUES (?,?,?,1,?,?) ON CONFLICT(account, day) DO UPDATE SET pts = pts + excluded.pts, tricks = tricks + 1, best_label = CASE WHEN excluded.best > best THEN excluded.best_label ELSE best_label END, best = MAX(best, excluded.best)"),
    ptsDay: db.prepare("SELECT account, pts, tricks, best, best_label FROM ski_points WHERE day = ? ORDER BY pts DESC LIMIT ?"),
    bestTricks: db.prepare("SELECT account, MAX(best) AS best, best_label FROM ski_points GROUP BY account ORDER BY best DESC LIMIT ?"),
    minePts: db.prepare("SELECT pts, tricks, best, best_label FROM ski_points WHERE account = ? AND day = ?"),
  };
  let out = { toInstance: () => {}, one: () => {}, open: (region) => ({ region, players: new Map() }), shut: () => {} }; // world.mjs attaches its senders
  // a racer whose page dropped keeps their place, a heat with nobody there stands still, a restart takes both up again (keep.mjs)
  const shelf = createShelf({ db, game: "ski", clock, log });
  const roam = roamers({ clock, key: "skiS", tell: (h) => sendHeat(h), goOn: (h, dt, t) => goOn(h, dt, t), off: (h) => { for (const x of [...h.racers.values()]) if (!x.result) leaveHeat(x.pl, h.inst); } });
  const alone = solos({ clock }); // (…and a run of your own)
  let savedAt = clock(), saveDue = false;
  const heats = new Set(); // instances with a heat

  // --- the look ------------------------------------------------------------------------------------
  function gearOf(account) {
    const row = q.gear.get(account);
    if (!row) return null;
    try {
      return cleanGear(JSON.parse(row.gear));
    } catch {
      return null;
    }
  }
  /** Cleans and keeps a Send ID's gear: the clean gear, or null when it wasn't gear at all. */
  function setGear(account, g) {
    const clean = cleanGear(g);
    if (!clean) return null;
    q.setGear.run(account, JSON.stringify(clean), clock());
    return clean;
  }

  // --- each skier's state: their kept moves, their run ----------------------------------------------
  const stOf = (pl) => (pl.skiS ??= { trail: [], run: null, lastTrickAt: 0, trickBucket: { tokens: 4, at: clock() } });
  const near = (p, x, z, r) => (p[0] - x) ** 2 + (p[2] - z) ** 2 <= r * r;
  const goingDown = (from, to) => (to[0] - from[0]) * C.startLine.down[0] + (to[2] - from[2]) * C.startLine.down[1] > 0;
  const heatOf = (pl) => {
    const h = pl.instance?.skiHeat;
    return h && h.racers.has(pl.id) ? h : null;
  };

  /**
   * A move the world kept (world.mjs onMove): its time and the one before, its animation code and heading.
   * leap: a move the world didn't check (a warp's landing, a hello): the run ends, nothing is crossed.
   */
  function moved(pl, from, to, t, prevT, a, ry, leap) {
    if (pl.guest) return;
    const st = stOf(pl);
    if (pl.region !== SKI_REGION) {
      if (st.run) st.run = null;
      if (st.trail.length) st.trail.length = 0;
      return;
    }
    const heat = heatOf(pl), racer = heat?.racers.get(pl.id);
    if (racer?.far) {
      // back after their page dropped: nothing counts till they're where they were (their page puts them there)
      if (!roam.placed(racer, to)) return;
      if (heat.heldAt == null && heat.state === "go") (from = racer.last.p), (prevT = racer.last.t), (leap = false); // (the others raced on, the clock too: on from there)
      tellRun(pl, st, heat.heldAt ?? t); // (held: its clock stands at the drop)
    }
    if (racer && !racer.result && heat.heldAt != null) return; // (the heat stands still)
    if (st.kept) {
      // a run of their own, its clock stopped while their page was gone: on from where it was, the metres between charged
      const k = st.kept;
      st.kept = null;
      if (nearBy(to, k.p)) {
        const owe = owed(k.p, to, VMAX);
        st.run = shiftTimes(k.state.run, Math.max(0, t - k.at - owe));
        (from = k.p), (prevT = t - owe), (leap = false);
        tellRun(pl, st, t);
      } else out.one(pl, { t: "skiRun", ok: false, why: "warped" });
    }
    st.trail.push({ t, x: to[0], y: to[1], z: to[2], a, ry });
    while (st.trail.length && st.trail[0].t < t - KEEP_MS) st.trail.shift();
    if (leap) {
      if (st.run) endRun(pl, st, null, "warped");
      return;
    }
    const A = flat(from), B = flat(to);
    const at = (f) => prevT + (t - prevT) * f;
    // the start line, going down
    const fs = crossAt(A, B, C.startLine.a, C.startLine.b);
    if (fs >= 0 && goingDown(from, to)) {
      if (racer && !racer.result && (heat.state === "open" || heat.state === "count")) {
        racer.result = { dnf: "false start" };
        sendHeat(heat);
      } else if (racer && heat.state === "go" && !racer.result) {
        st.run = { t0: heat.goAt, passed: new Set(), top: 0, heat: heat.n, lastT: t };
      } else if (!racer) st.run = { t0: at(fs), passed: new Set(), top: 0, heat: null, lastT: t };
    }
    const run = st.run;
    if (!run) return;
    if (skiNitroCode(a)) return endRun(pl, st, null, "no nitro in a timed run"); // (nor across the start)
    const dt = Math.max(1, t - prevT) / 1000;
    run.top = Math.max(run.top, Math.min(40, Math.hypot(B[0] - A[0], B[1] - A[1], to[1] - from[1]) / dt));
    for (const g of C.gateList) if (!run.passed.has(g.i) && crossAt(A, B, g.a, g.b) >= 0) run.passed.add(g.i);
    const ff = crossAt(A, B, C.finishLine.a, C.finishLine.b);
    if (ff >= 0 && goingDown(from, to)) return endRun(pl, st, at(ff));
    if (t - run.t0 > C.maxMs) endRun(pl, st, null, "too slow");
  }

  /** Their page's clock and gates set by the run as it stands here (it was away: a reload knows nothing of it). */
  function tellRun(pl, st, t) {
    const r = st.run;
    if (r) out.one(pl, { t: "skiBack", run: { ms: Math.round(t - r.t0), passed: [...r.passed], heat: Boolean(r.heat) } });
  }
  function endRun(pl, st, tEnd, why = "") {
    const run = st.run;
    st.run = null;
    if (!run) return;
    const heat = run.heat ? heatOf(pl) : null;
    const racer = heat && heat.n === run.heat ? heat.racers.get(pl.id) : null;
    if (tEnd == null) {
      if (racer && !racer.result) (racer.result = { dnf: why || "out" }), sendHeat(heat);
      out.one(pl, { t: "skiRun", ok: false, why });
      return;
    }
    const raw = Math.round(tEnd - run.t0);
    const missed = C.gates - run.passed.size;
    if (missed > C.gates / 2) {
      if (racer && !racer.result) (racer.result = { dnf: `${missed} gates missed` }), sendHeat(heat);
      out.one(pl, { t: "skiRun", ok: false, why: `${missed} gates missed: no time`, missed, raw });
      return;
    }
    const ms = raw + missed * C.penaltyMs;
    const top = Math.round(run.top * 10) / 10;
    const before = q.mineBest.get(pl.account, C.id);
    q.run.run(pl.account, C.id, ms, raw, missed, top, run.heat, utcDay(clock()), clock());
    const best = q.mineBest.get(pl.account, C.id);
    const rank = q.rankAll.get(C.id, best.ms).k + 1;
    const uxp = score(pl.account, "skiRun"); // Universe XP toward the level (xp.mjs SCORE_XP)
    out.one(pl, { t: "skiRun", ok: true, ms, raw, missed, top, best: best.ms, pb: before.ms == null || ms < before.ms, rank, uxp });
    if (pl.instance) out.toInstance(pl.instance, { t: "skiRun", id: pl.id, name: pl.name, ms, missed, top }, { except: pl });
    if (racer && !racer.result) (racer.result = { ms, raw, missed, top }), sendHeat(heat);
  }

  // --- heats -------------------------------------------------------------------------------------
  let heatN = 0;
  const blank = () => ({ n: 0, inst: null, state: "open", racers: new Map(), openUntil: 0, goAt: 0, endAt: 0, heldAt: null, heldFrom: 0, waitTill: 0, goAgain: 0 });
  const heatMsg = (h) => ({
    t: "skiHeat",
    n: h.n,
    state: h.state,
    now: clock(),
    openUntil: h.openUntil,
    goAt: h.goAt,
    racers: [...h.racers.values()].map((r) => ({ id: r.pl.id, name: r.pl.name, ...(r.result ? { result: r.result } : {}) })),
    ...roam.view(h),
  });
  function sendHeat(h) {
    if (h.inst.players.size) out.toInstance(h.inst, heatMsg(h));
    if (h.state === "go" && [...h.racers.values()].every((r) => r.result)) finishHeat(h);
  }
  function finishHeat(h) {
    h.state = "done";
    h.endAt = clock();
    h.heldAt = null;
    saveDue = true; // (a heat that's over is never taken up again)
    for (const r of h.racers.values()) if (!r.result) r.result = { dnf: "did not finish" };
    const rows = [...h.racers.values()].map((r) => ({ id: r.pl.id, name: r.pl.name, ...r.result }));
    rows.sort((x, y) => (x.ms ?? Infinity) - (y.ms ?? Infinity));
    h.results = rows;
    out.toInstance(h.inst, { ...heatMsg(h), results: rows });
  }
  function joinHeat(pl) {
    if (!near(pl.p, C.hut.x, C.hut.z, HEAT.near)) return out.one(pl, { t: "err", code: "skiHeat", msg: "Heats start at the Send Cup's start hut: ski or ride there first." });
    const inst = pl.instance;
    let h = inst.skiHeat;
    if (h && (h.state === "count" || h.state === "go")) return out.one(pl, { t: "err", code: "skiHeat", msg: "A heat is on its way down: the next one opens when it's done." });
    if (!h || h.state === "done") {
      h = inst.skiHeat = { ...blank(), n: ++heatN, inst, openUntil: clock() + HEAT.openMs };
      heats.add(inst);
    }
    if (h.racers.has(pl.id)) return sendHeat(h);
    if (h.racers.size >= HEAT.max) return out.one(pl, { t: "err", code: "skiHeat", msg: `This heat is full (${HEAT.max} racers): the next opens when it's done.` });
    h.racers.set(pl.id, { pl, result: null });
    stOf(pl).run = null;
    sendHeat(h);
  }
  function leaveHeat(pl, inst = pl.instance) {
    const h = inst?.skiHeat;
    const r = h?.racers.get(pl.id);
    if (!r) return;
    if (h.state === "open") h.racers.delete(pl.id);
    else if (!r.result) r.result = { dnf: "left" };
    if (!h.racers.size) return over(inst);
    sendHeat(h);
  }
  function over(inst) {
    inst.skiHeat = null;
    heats.delete(inst);
    out.shut(inst);
    saveDue = true;
  }
  /** The heat stood still `dt` ms and goes on at `t`: it has lost no time, and nobody has gained any. */
  function goOn(h, dt, t) {
    if (h.goAt) h.goAt += dt;
    for (const x of h.racers.values()) {
      const st = x.pl.skiS, run = st?.run, owe = roam.here(x) ? Math.min(dt, owed(x.last?.p ?? x.pl.p, x.pl.p, VMAX)) : 0;
      if (x.result || !st) continue;
      if (run) shiftTimes(run, dt - owe);
      st.trail = [];
      if (roam.here(x) && x.last && h.state === "go") moved(x.pl, x.last.p, x.pl.p, t, t - owe, x.pl.a, x.pl.ry, false), tellRun(x.pl, st, t);
    }
  }
  // --- kept over a restart (keep.mjs) -------------------------------------------------------------------------------
  /** The heats on now and the runs of those whose page is gone, written to the save. */
  function save(t = clock()) {
    (savedAt = t), (saveDue = false);
    const rows = [];
    for (const { skiHeat: h } of heats) {
      if (!h || h.state === "done") continue;
      const { inst: _, racers, ...rest } = h;
      rows.push({ code: `heat${h.n}`, state: { h: rest, racers: [...racers.values()].map((x) => ({ ...roam.pack(x, t), result: plain(x.result) })) } });
    }
    const runs = alone.rows();
    if (runs.length) rows.push({ code: "runs", state: runs });
    shelf.save(rows);
  }
  /** What the server before this one had on: every heat stands still where it was till its racers' pages are back. */
  function load() {
    const t = clock();
    let n = 0;
    for (const { code, at, state } of shelf.load()) {
      try {
        if (code === "runs") alone.load(state);
        else wake(state, at, t), n++;
      } catch (e) {
        log(`ski: ${code} wasn't taken up again (${e.message})`);
      }
    }
    if (n) log(`ski: ${n} heat${n === 1 ? "" : "s"} taken up again after the restart`);
  }
  function wake(S, at, t) {
    const racers = new Map();
    for (const o of S.racers) {
      const x = roam.wake(o, { result: o.result ?? null }, t);
      racers.set(x.pl.id, x);
    }
    const inst = out.open(SKI_REGION), h = (inst.skiHeat = { ...blank(), ...S.h, inst, racers });
    if (h.state === "open") h.openUntil = Math.max(h.openUntil + t - at, t + KEEP.waitMs);
    else Object.assign(h, { heldAt: h.heldAt ?? at, heldFrom: t, waitTill: 0, goAgain: 0 });
    heatN = Math.max(heatN, h.n);
    heats.add(inst);
  }

  function tick(t = clock()) {
    if (saveDue || (heats.size && t - savedAt > KEEP.saveMs)) save(t);
    for (const inst of heats) try {
      const h = inst.skiHeat;
      if (!h) {
        heats.delete(inst);
        continue;
      }
      if ((h.state === "count" || h.state === "go") && roam.waits(h, t)) continue; // (nobody's there, or a restart: it stands still)
      for (const r of [...h.racers.values()]) if (roam.late(r, t, h.state === "open" ? KEEP.gridMs : KEEP.roamMs)) (r.goneAt = 0), (r.far = false), leaveHeat(r.pl, inst);
      if (inst.skiHeat !== h) continue;
      if (h.state === "open" && t >= h.openUntil) {
        h.state = "count";
        h.goAt = t + HEAT.countMs;
        sendHeat(h);
      } else if (h.state === "count" && t >= h.goAt) {
        h.state = "go";
        sendHeat(h);
      } else if (h.state === "go" && t >= h.goAt + HEAT.maxMs) finishHeat(h);
      else if (h.state === "done" && t >= h.endAt + HEAT.keepMs) over(inst);
    } catch (e) {
      // (something in one heat went wrong: it's called off alone)
      log(`ski: heat ${inst.skiHeat?.n} ended: ${e?.stack ?? e}`);
      over(inst);
    }
  }

  // --- tricks: only what the kept moves bear out ------------------------------------------------------
  function trick(pl, m) {
    const st = stOf(pl);
    const t = clock();
    const b = st.trickBucket;
    b.tokens = Math.min(4, b.tokens + (t - b.at) / 500);
    b.at = t;
    if (b.tokens < 1) return;
    b.tokens -= 1;
    const n = (v, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(hi, v)) : 0);
    const claim = { air: n(m.air, 12), spin: n(m.spin, 2160), flip: n(m.flip, 1440), flipDir: m.flipDir === -1 ? -1 : 1, grab: n(m.grab, 12), grabKind: Number.isInteger(m.grabKind) ? Math.max(0, Math.min(4, m.grabKind)) : 0, rail: n(m.rail, 12), railKind: m.railKind === "box" ? "box" : "rail", height: n(m.height, 60), clean: m.clean !== false, sw: m.sw === true, board: m.board === true, stance: m.stance === -1 ? -1 : 1, spinDir: m.spinDir === -1 ? -1 : 1, slide: SLIDES.includes(m.slide) ? m.slide : "", slideSw: m.slideSw === true, press: n(m.press, 12), pressKind: m.pressKind === 1 ? 1 : 0, spinOn: n(m.spinOn, 1080) };
    if (claim.air < TRICK.minAir && claim.rail < 0.3) return;
    // this air's moves: from just before it left the snow to now
    const from = Math.max(st.lastTrickAt, t - (claim.air + 1.2) * 1000);
    const win = st.trail.filter((e) => e.t >= from);
    const inAir = (e) => skiAirCode(e.a); // (on skis or a snowboard, nitro lit or not)
    const air = win.filter(inAir);
    const span = air.length >= 2 ? (air.at(-1).t - air[0].t) / 1000 : 0;
    const okAir = air.length >= (claim.air >= 0.6 ? 2 : 1) ? Math.min(claim.air, span + 0.35) : 0;
    let height = 0;
    for (const e of air) height = Math.max(height, e.y - M.heightAt(e.x, e.z));
    let turned = 0;
    for (let i = 1; i < win.length; i++) if (inAir(win[i]) || inAir(win[i - 1])) turned += Math.abs(wrapPi(win[i].ry - win[i - 1].ry));
    const spin = Math.min(claim.spin, (turned * 180) / Math.PI + 100, okAir * TRICK.maxSpinRate);
    const flip = okAir >= TRICK.flipAir ? Math.min(claim.flip, (okAir - 0.25) * TRICK.maxFlipRate) : 0;
    // a rail: its time along the rail's line at its height; its kind and profile the rail's own; the slide across it only
    // if the moves on it faced across it (a 50-50 otherwise); a press no longer than the slide; the spin on what the
    // headings turned that the spin off didn't use
    let rail = 0, slide = "", railKind = claim.railKind, prof = "down";
    if (claim.rail >= 0.3) {
      const on = [];
      for (const e of win) {
        const rl = M.railAt(e.x, e.z, e.y, 1, 1);
        if (rl) on.push({ e, rl });
      }
      rail = on.length >= 2 ? Math.min(claim.rail, (on.at(-1).e.t - on[0].e.t) / 1000 + 0.3) : 0;
      if (on.length) {
        railKind = on[0].rl.rail.kind;
        prof = on[0].rl.rail.prof ?? "down";
        const across = on.reduce((a, { e, rl }) => a + Math.abs(Math.sin(e.ry - Math.atan2(rl.dx, rl.dz))), 0) / on.length > 0.6;
        slide = !claim.slide ? "" : across ? (claim.slide === "lip" ? "lip" : "board") : "5050";
      }
    }
    const spinOn = Math.min(claim.spinOn, Math.max(0, (turned * 180) / Math.PI + 100 - spin));
    const checked = { ...claim, air: okAir, height: Math.min(claim.height, height + 0.5), spin, flip, grab: Math.min(claim.grab, okAir), rail, railKind, prof, slide, slideSw: slide === "5050" && claim.slideSw, press: Math.min(claim.press, rail), spinOn };
    const sc = trickScore(checked);
    st.lastTrickAt = t;
    if (sc.pts <= 0) return out.one(pl, { t: "skiTrick", ok: false, label: sc.label });
    const day = utcDay(t);
    q.addPts.run(pl.account, day, sc.pts, sc.pts, sc.label);
    const mine = q.minePts.get(pl.account, day);
    const uxp = score(pl.account, "skiTrick", t); // Universe XP toward the level (xp.mjs SCORE_XP)
    out.one(pl, { t: "skiTrick", ok: true, pts: sc.pts, label: sc.label, send: sc.send, total: mine.pts, tricks: mine.tricks, uxp });
    if (pl.instance) out.toInstance(pl.instance, { t: "skiTrick", id: pl.id, name: pl.name, pts: sc.pts, label: sc.label, send: sc.send }, { except: pl });
  }

  // --- the world socket's `ski` messages ----------------------------------------------------------------
  function onMsg(pl, m) {
    if (pl.guest) return;
    if (m.k === "mine") return mineNow(pl);
    if (pl.region !== SKI_REGION || !pl.instance) return out.one(pl, { t: "err", code: "skiWhere", msg: "That's for the mountains: take the Sky Gondola to the Sendy Ski Lodge." });
    if (m.k === "heat") return joinHeat(pl);
    if (m.k === "leave") return leaveHeat(pl);
    if (m.k === "trick") return trick(pl, m);
  }
  /** What a player arriving in an instance needs: its heat now, if there is one. */
  function hello(pl) {
    const h = pl.instance?.skiHeat;
    if (h && roam.back(h, pl)) sendHeat(h);
    else {
      const kept = alone.take(pl);
      if (kept) stOf(pl).kept = kept;
    }
    return h ? [{ ...heatMsg(h), ...(h.results ? { results: h.results } : {}) }] : [];
  }

  const heldIn = (pl) => (pl.account ? [...heats].find((i) => [...(i.skiHeat?.racers.values() ?? [])].some((r) => r.goneAt && r.pl.account === pl.account)) ?? null : null);
  /** `k: "mine"`: a page just opened, or just back: is there a heat of mine on? Where I am in it, so it puts me there. */
  function mineNow(pl) {
    const inst = heatOf(pl) ? pl.instance : heldIn(pl), x = [...(inst?.skiHeat?.racers.values() ?? [])].find((y) => y.pl.account === pl.account && !y.result && (y.goneAt || y.far));
    if (x) out.one(pl, { t: "skiBack", p: x.last.p, ry: x.last.ry });
  }

  return {
    M,
    attach(o) {
      out = { ...out, ...o };
    },
    gearOf,
    setGear,
    moved,
    onMsg,
    hello,
    /** A player left an instance (a region change, a reconnect, gone): out of its heat, no run carried along. */
    left(pl, inst, dropped = false, stay = false) {
      const h = inst?.skiHeat, x = h?.racers.get(pl.id), st = pl.skiS;
      if (dropped && x && h.state !== "done" && roam.gone(x, pl)) return;
      if (dropped && st?.kept) alone.again(pl, st.kept);
      else if (dropped && st?.run && !st.run.heat) alone.put(pl, { run: st.run }); // (a run of their own: keep.mjs solos)
      if (st) st.run = null;
      if (stay && x && h.state === "count") return; // (a warp within the mountains while it counts down: their page has put them on the start line)
      leaveHeat(pl, inst);
    },
    /** A racer back after their page dropped: the move that puts them where they were may land there from anywhere. */
    backLeap(pl, p) {
      const x = heatOf(pl)?.racers.get(pl.id);
      return Boolean(x?.far) && nearBy(p, x.last.p);
    },
    tick,
    save,
    load,
    /** The instance a Send ID's heat goes on in (their page dropped out of it): the world puts them back there. */
    heldIn,
    /** The boards: the Send Cup's best times (all time and today) and the day's trick points and the best tricks. */
    board(n = BOARD_SIZE, t = clock()) {
      const day = utcDay(t);
      return {
        day,
        slalom: { all: q.bestAll.all(C.id, n), today: q.bestDay.all(C.id, day, n) },
        tricks: { today: q.ptsDay.all(day, n), best: q.bestTricks.all(n) },
      };
    },
    mine(account, t = clock()) {
      const day = utcDay(t);
      const best = q.mineBest.get(account, C.id);
      return { best: best.ms ?? null, runs: best.runs, today: q.mineDay.get(account, C.id, day).ms ?? null, points: q.minePts.get(account, day) ?? null };
    },
    /** Tests only. */
    _heats: heats,
  };
}

// --- HTTP (routes.mjs hands /api/rh/meta/ski here) ----------------------------------------------------------
/**
 * GET  /api/rh/meta/ski          the boards (names filled in), your gear and your bests
 * POST /api/rh/meta/ski {gear}   your gear (resort.js cleanGear: anything unknown takes the default), shown to your instance at once
 * Answers false for any other path.
 */
export async function skiRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/ski") return false;
  if (!m.ski) fail(503, "the mountains aren't open on this chain yet");
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (req.method === "GET") {
    if (!m.limit(`metaski:${key}`, 60, MIN)) fail(429, "slow down");
    const b = m.ski.board();
    const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
    const named = (rows, f) => Promise.all(rows.map(async (r) => ({ account: r.account, name: await name(r.account), ...f(r) })));
    const [all, today, pts, best] = await Promise.all([
      named(b.slalom.all, (r) => ({ ms: r.ms })),
      named(b.slalom.today, (r) => ({ ms: r.ms })),
      named(b.tricks.today, (r) => ({ pts: r.pts, tricks: r.tricks, best: r.best, label: r.best_label })),
      named(b.tricks.best, (r) => ({ best: r.best, label: r.best_label })),
    ]);
    return ok({ day: b.day, slalom: { all, today }, tricks: { today: pts, best }, ...(who.account ? { me: { account: who.account, gear: m.ski.gearOf(who.account), ...m.ski.mine(who.account) } } : {}) });
  }
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!who.account) fail(401, "saving your gear needs a Send ID: a guest's stays in this browser", { needAccount: true });
  if (!m.limit(`metaskigear:${key}`, 20, MIN)) fail(429, "slow down");
  const raw = await readBody(req, 4096);
  if (JSON.stringify(raw?.gear ?? null).length > GEAR_MAX) fail(400, "that gear is too big");
  const gear = m.ski.setGear(who.account, raw?.gear);
  if (!gear) throw new HttpError(400, "gear is an object: { skis, poles, suit, helmet, goggles }");
  m.world.skiGearChanged(who.account, gear);
  return ok({ gear });
}
