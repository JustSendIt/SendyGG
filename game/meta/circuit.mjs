/**
 * Sendy's Universe: the Send Sky Circuit's server half (UNIVERSE.md §4 "The Send Sky Circuit", §6 "Racing"), for one
 * chain. The track, its gates and the cars are `public/js/meta/circuit/track.js` and `cars.js`, shared with the 3D
 * client, so both time the same line.
 *
 * The car: each driver's choice (`{ t: "circuit", k: "car", car: { id, paint, mods } }`, cars.js cleanCar: the Pit Stop's
 * mods, every one checked against cars.js MODS) rides on the world
 * card (`car`), so everyone in the instance draws it under them while their move carries a car's code (CAR_ANIM,
 * 66–69). It's kept for this connection only, never on disk.
 *
 * Laps: timed from the moves the world already checked and clamped for speed (world.mjs `mv`: a car's code in the
 * circuit's region may go `LAP.vmax`, the fastest car's nitro and a margin), never from what the client says. A lap
 * starts when a kept move crosses the start line going round and ends when one crosses it again with every one of the
 * 16 gates crossed in order between; each crossing's time is interpolated along its move. A lap is thrown out when
 * - a move carries anything but a car's code, a warp lands one (a move the world didn't check), or the driver leaves the
 *   circuit;
 * - a move leaves the deck (more than `LAP.deck` m past a barrier, or `LAP.below`/`LAP.above` m off its height), or
 *   crosses a gate further round than the next one (a cut);
 * - a sector is quicker than its length at `LAP.vmax`, or the lap quicker than `LAP.minMs` (no car laps that fast:
 *   the tests drive every car round), or slower than `LAP.maxMs`.
 * Good laps are kept in `circuit_laps` (Send ID, car, ms, the sector splits, the race, the UTC day); the board is the
 * fastest lap per Send ID, all time and today, and per car. Guests' laps stay in their browser (the world ignores
 * their moves).
 *
 * Races: drivers on the circuit (the `circuit` region) of one instance drive up to the start line and take a box
 * on the grid (E: `k: "race"`, within `RACE.lineR` m of one; a move into your own box lands there: world.mjs
 * gridLeap). Up to eight; each says Go (`k: "go"`), and when every one in a box has, the count: 3, 2, 1 (`countMs`),
 * and Send It. One who hasn't said Go `goWaitMs` after the first did, or drives off the grid, is out of it. A move more
 * than `RACE.creep` m from its box in the count is a jump start (`RACE.jumpMs` added). The race's first lap runs from
 * GO (the grid stands behind the line); the first to `RACE.laps` laps wins, the rest have `afterWinMs` to finish (or
 * `maxMs` in all). A lap thrown out in a race is a DNF for that racer.
 *
 * Items (track.js ITEMS, KIT): a Send crate gives its driver an item when one of their kept moves passes through it
 * (one at a time; the crate is gone `crateMs` for everyone). `k: "use"` spends it: a rocket at the nearest car ahead
 * on the track (within `rocketReach` m), a slick left 7 m behind (`slickMs`, `slicksMax` an instance), a pulse, nitro,
 * a shield, each told to everyone on the circuit (`circuitFx`); each screen does to its own car what lands on it (kit.js).
 *
 * NPC racers (`k: "npcs"`, n 1–7 and a level: npc.js): on a grid nobody else is on, its racer may fill the boxes with
 * NPCs (always ready: the count starts at the people's Go). The server drives them at 30 Hz (`drive`) with the same car
 * physics (physics.js), bumping off each other and the people's cars as they're seen (bump.js), and tells everyone there
 * where they are 10 times a second (`circuitNpcSt`, rows as the world's `st`; `circuitNpc` adds and drops them).
 * They time their own laps from their progress round the track, take crates, spend items and take hits (track.js
 * HITS) as a screen does to its car. Their laps never go on the board; the race's results say `vsNpcs`. Someone
 * driving up to the line before the start takes an NPC's place (the last box's). Past the people's finish, an NPC
 * still on the track is placed by its pace (`est`).
 *
 * A dropped page or a restart (keep.mjs): a race stands still till its racers are back (`hold` in `circuitRace`), each put
 * where their car was (`circuitBack`, asked for with `k: "mine"`); a lap on your own picks up its clock the same way.
 */
import { MIN, fail, ipTag, sendJson, utcDay } from "../sendrh/util.mjs";
import { CIRCUIT, CIRCUIT_REGION, HITS, ITEM_IDS, KIT, TRACK, crossAt } from "../public/js/meta/circuit/track.js";
import { CARS, CAR_ANIM, CAR_VMAX, carCode, cleanCar, carById } from "../public/js/meta/circuit/cars.js";
import { createCar, placeCar, speeds, stepCar, wearOff } from "../public/js/meta/circuit/physics.js";
import { NPC_LEVELS, NPC_MAX, createDriver, lapAt, npcInput, npcLineup, npcUseItem, refLap } from "../public/js/meta/circuit/npc.js";
import { bump } from "../public/js/meta/bump.js";
import { DRAFT } from "./cast.mjs";
import { spanStart } from "../public/js/results/rank.js";
import { KEEP, createShelf, nearBy, owed, plain, roamers, shiftTimes, solos } from "./keep.mjs";

export const CIRCUIT_SCHEMA = `
-- the Send Sky Circuit: one row per good lap (ms; sectors: the 16 splits' ms, as JSON; race: the race it was in, or null)
CREATE TABLE IF NOT EXISTS circuit_laps (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, car TEXT NOT NULL, ms INTEGER NOT NULL, sectors TEXT NOT NULL, race INTEGER, day TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS circuit_laps_ms ON circuit_laps(ms);
CREATE INDEX IF NOT EXISTS circuit_laps_day ON circuit_laps(day, ms);
CREATE INDEX IF NOT EXISTS circuit_laps_car ON circuit_laps(car, ms);
CREATE INDEX IF NOT EXISTS circuit_laps_account ON circuit_laps(account, car, ms);
`;
export { CIRCUIT_REGION };
export const RACE = { countMs: 3_000, goWaitMs: 45_000, idleMs: 5 * 60_000, maxMs: 7 * 60_000, afterWinMs: 60_000, keepMs: 30_000, max: 8, laps: CIRCUIT.laps, creep: 4, jumpMs: 5_000, lineR: 30, leaveR: 25 };
export const LAP = { vmax: CAR_VMAX + 8, minMs: 40_000, maxMs: 10 * 60_000, deck: 3, below: 4, above: 14 };
/** NPC racers: their step (s), how often everyone there hears where they are (ms; 1 s on the grid), a stuck one's wait. */
export const NPC = { step: 1 / 30, snapMs: 100, gridSnapMs: 1000, stuckS: 5, lagS: 0.06, seatY: 0.5 /* entities.js CAR_SEAT.y */ };
export const BOARD_SIZE = 25;
export const CAR_BOARD = 10;

const G = TRACK.gates, NG = G.length, SECTOR = TRACK.length / NG;
const flat = (p) => [p[0], p[2]];
const forward = (from, to, g) => (to[0] - from[0]) * g.fx + (to[2] - from[2]) * g.fz > 0;
const minSectorMs = Math.floor(((SECTOR / LAP.vmax) * 1000) * 0.98);
// the crates where they stand on the deck
const CRATES = KIT.crates.map((c) => {
  const f = TRACK.at(c.s, {});
  return { i: c.i, x: f.x + f.rx * c.off, y: f.y + c.off * Math.tan(f.bank), z: f.z + f.rz * c.off };
});
const segDist = (a, b, p) => {
  const dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz, k = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[2]) * dz) / L2)) : 0;
  return Math.hypot(a[0] + dx * k - p.x, a[2] + dz * k - p.z);
};
const sOf = (p) => TRACK.nearest(p[0], p[2], -1, {}).s ?? 0;
const L_TRACK = TRACK.length;
const wrapS = (ds) => ds - Math.round(ds / L_TRACK) * L_TRACK; // (−L/2..L/2)
const round2 = (v) => Math.round(v * 100) / 100;
// the crates' rows as a driver looks for them (npc.js)
const ROWS = [...new Set(KIT.crates.map((c) => c.row))].map((row) => ({ s: KIT.crates.find((c) => c.row === row).s, list: KIT.crates.filter((c) => c.row === row).map((c) => ({ i: c.i, off: c.off, gone: false })) }));

/**
 * @param o.db  the net's meta store (store.mjs); the circuit's table is made here
 */
export function createCircuit({ db, clock = Date.now, log = () => {}, random = Math.random, draft = DRAFT, score = () => 0 }) {
  db.exec(CIRCUIT_SCHEMA);
  // each car's lap of the line (npc.js lapAt: what the NPCs' pace is set from), measured a lap at a time after boot
  // (~35 ms each) so the first race against them doesn't hold the server up
  const warm = CARS.flatMap((S) => [[S, 1], [S, 0.7]]);
  const warmStep = () => warm.length && (lapAt(warm[0][0], TRACK, warm.shift()[1]), setTimeout(warmStep, 400).unref?.());
  setTimeout(warmStep, 4000).unref?.();
  const q = {
    lap: db.prepare("INSERT INTO circuit_laps (account, car, ms, sectors, race, day, at) VALUES (?,?,?,?,?,?,?)"),
    // (each Send ID's best lap; a tie: the one set first)
    bestAll: db.prepare("SELECT account, car, MIN(ms) AS ms, at FROM circuit_laps GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    bestDay: db.prepare("SELECT account, car, MIN(ms) AS ms, at FROM circuit_laps WHERE day = ? GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    bestSince: db.prepare("SELECT account, car, MIN(ms) AS ms, at FROM circuit_laps WHERE at >= ? GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    bestCar: db.prepare("SELECT account, MIN(ms) AS ms, at FROM circuit_laps WHERE car = ? GROUP BY account ORDER BY ms ASC, at ASC LIMIT ?"),
    mine: db.prepare("SELECT MIN(ms) AS ms, COUNT(*) AS laps FROM circuit_laps WHERE account = ?"),
    mineCar: db.prepare("SELECT car, MIN(ms) AS ms FROM circuit_laps WHERE account = ? GROUP BY car"),
    mineDay: db.prepare("SELECT MIN(ms) AS ms FROM circuit_laps WHERE account = ? AND day = ?"),
    rank: db.prepare("SELECT COUNT(*) AS k FROM (SELECT MIN(ms) AS ms FROM circuit_laps GROUP BY account) WHERE ms < ?"),
  };
  let out = { toInstance: () => {}, one: () => {}, look: () => {}, leap: () => {}, open: (region) => ({ region, players: new Map() }), shut: () => {} }; // world.mjs attaches its senders
  const races = new Set(); // instances with a race
  // a racer whose page dropped keeps their place, a race with nobody there stands still, a restart takes both up again (keep.mjs)
  const shelf = createShelf({ db, game: "circuit", clock, log });
  const roam = roamers({ clock, key: "circS", tell: (r) => sendRace(r), goOn: (r, dt, t) => goOn(r, dt, t), off: (r) => { for (const x of [...r.racers.values()]) if (!x.result) leaveRace(x.pl, r.inst); } });
  const alone = solos({ clock }); // (…and a lap of your own)
  let savedAt = clock(), saveDue = false;

  // --- each driver's state ----------------------------------------------------------------------------------------
  const stOf = (pl) => (pl.circS ??= { lap: null, hint: -1, carBucket: { tokens: 3, at: clock() } });
  const raceOf = (pl) => {
    const r = pl.instance?.circuitRace;
    return r && r.racers.has(pl.id) ? r : null;
  };

  /**
   * A move the world kept (world.mjs onMove): its time and the one before, its animation code and heading.
   * leap: a move the world didn't check (a warp's landing, a hello, the grid): any lap ends, nothing is crossed.
   */
  function moved(pl, from, to, t, prevT, a, ry, leap) {
    if (pl.guest) return;
    const st = stOf(pl);
    if (pl.region !== CIRCUIT_REGION) {
      if (st.lap) st.lap = null;
      st.hint = -1; // (back on the track anywhere: looked for all round it)
      return;
    }
    const race = raceOf(pl), racer = race?.racers.get(pl.id);
    if (racer?.far) {
      // back after their page dropped: nothing counts till they're in their car where it was (their page puts them there)
      if (!carCode(a) || !roam.placed(racer, to)) return;
      if (race.heldAt == null && race.state === "go") (from = racer.last.p), (prevT = racer.last.t), (leap = false); // (the others raced on, its clock too: on from there)
      tellLap(pl, st, race.heldAt ?? t); // (held: its clock stands at the drop)
    }
    if (racer && !racer.result && race.heldAt != null) return; // (the race stands still)
    if (st.kept) {
      // a lap of their own, its clock stopped while their page was gone: on from where it was, the metres between charged
      const k = st.kept;
      st.kept = null;
      if (carCode(a) && nearBy(to, k.p)) {
        const owe = owed(k.p, to, LAP.vmax);
        st.lap = shiftTimes(k.state.lap, Math.max(0, t - k.at - owe));
        (from = k.p), (prevT = t - owe), (leap = false);
        tellLap(pl, st, t);
      } else out.one(pl, { t: "circuitLap", ok: false, why: "warped" });
    }
    if (!leap && t > prevT) pl.circV = [(to[0] - from[0]) / ((t - prevT) / 1000), (to[2] - from[2]) / ((t - prevT) / 1000)]; // (as an NPC's car sees it: bump.js)
    // on the grid: in your box once a move lands there (the box's own leap, most often); off it again, you're out
    const fromBox = racer?.slot ? Math.hypot(to[0] - racer.slot.x, to[2] - racer.slot.z) : Infinity;
    if (racer && race.state === "grid") {
      if (fromBox < RACE.creep + 2) racer.inBox = true;
      else if (racer.inBox && fromBox > RACE.leaveR) return void leaveRace(pl);
    }
    if (leap) {
      if (st.lap) endLap(pl, st, null, "warped");
      st.hint = -1;
      return;
    }
    // before GO: a racer who leaves their box has jumped the start
    if (racer?.slot && race.state === "count" && !racer.jump && fromBox > RACE.creep) {
      racer.jump = true;
      sendRace(race);
    }
    if (carCode(a) && !pl.circItem) crates(pl, from, to, t);
    if (!carCode(a)) return void (st.lap && endLap(pl, st, null, "out of the car"));
    // on the deck (or the garage's apron), at its height
    const d = TRACK.deckAt(to[0], to[2], st.hint, {});
    st.hint = d.i;
    const onIt = d.i >= 0 && (d.on || Math.abs(d.off) < TRACK.half + LAP.deck) && to[1] >= d.y - LAP.below && to[1] <= d.y + LAP.above;
    if (!onIt) return void (st.lap && endLap(pl, st, null, "off the track"));
    if (racer && race.state === "go" && !racer.result) (racer.prog += wrapS(d.s - (racer.lastS ?? d.s))), (racer.lastS = d.s); // (how far round: the NPCs' pace by it)
    const A = flat(from), B = flat(to);
    const at = (f) => prevT + (t - prevT) * f;
    for (const g of G) {
      const f = crossAt(A, B, g.a, g.b);
      if (f < 0 || !forward(from, to, g)) continue;
      const tc = at(f);
      const lap = st.lap;
      if (!lap) {
        // a flying lap starts at the line (in a race, only after GO: the race's own lap was set going then)
        if (g.k === 0 && (!racer || racer.result)) st.lap = { t0: tc, cp: 1, last: tc, splits: [], race: null, armed: true };
        continue;
      }
      if (!lap.armed) {
        // a race's first lap: from GO, across the line just ahead of the grid
        if (g.k === 0) (lap.armed = true), (lap.cp = 1), (lap.last = tc);
        continue;
      }
      if (g.k === lap.cp) {
        const split = tc - lap.last;
        if (split < minSectorMs) return endLap(pl, st, null, "too fast");
        lap.splits.push(Math.round(split));
        lap.last = tc;
        if (g.k === 0) {
          // the line: this lap's time, and straight into the next (the race's next, or a flying lap)
          const next = endLap(pl, st, tc);
          if (next) st.lap = { t0: tc, cp: 1, last: tc, splits: [], race: next.race, armed: true };
        } else lap.cp = (lap.cp + 1) % NG;
      } else if (ahead(lap.cp, g.k)) return endLap(pl, st, null, "missed a checkpoint");
    }
    if (st.lap && t - st.lap.t0 > LAP.maxMs) endLap(pl, st, null, "too slow");
  }
  /** Their page's clock set by the lap as it stands here (it was away: a reload knows nothing of it). */
  function tellLap(pl, st, t) {
    const l = st.lap;
    if (l) out.one(pl, { t: "circuitBack", lap: { ms: Math.round(t - l.t0), gateMs: Math.round(t - l.last), cp: l.cp, splits: l.splits, armed: l.armed } });
  }
  /** Is gate k past the next one, cp (going round: up to half a lap on)? */
  const ahead = (cp, k) => {
    const d = (k - cp + NG) % NG;
    return d > 0 && d < NG / 2;
  };

  /** Ends the lap: thrown out (tEnd null, why), or timed. Answers what comes next ({ race }) after a good one, else null. */
  function endLap(pl, st, tEnd, why = "") {
    const lap = st.lap;
    st.lap = null;
    if (!lap) return null;
    const race = lap.race != null ? raceOf(pl) : null;
    const racer = race && race.n === lap.race ? race.racers.get(pl.id) : null;
    const car = cleanCar(pl.car).id; // (the client always says which car; a lap before it did counts for the first)
    if (tEnd == null) {
      if (racer && !racer.result) (racer.result = { dnf: why || "out" }), sendRace(race);
      out.one(pl, { t: "circuitLap", ok: false, why });
      return null;
    }
    const ms = Math.round(tEnd - lap.t0);
    if (lap.splits.length !== NG) return out.one(pl, { t: "circuitLap", ok: false, why: "missed a checkpoint" }), null;
    // (a race's first lap includes the run from the grid: never under a flying lap's floor either way)
    if (ms < LAP.minMs) {
      log(`circuit: #${pl.account} lap of ${ms} ms thrown out (under ${LAP.minMs})`);
      if (racer && !racer.result) (racer.result = { dnf: "too fast" }), sendRace(race);
      return out.one(pl, { t: "circuitLap", ok: false, why: "too fast" }), null;
    }
    const before = q.mine.get(pl.account);
    q.lap.run(pl.account, car, ms, JSON.stringify(lap.splits), racer ? race.uid : null, utcDay(clock()), clock()); // (race: its own id, never reused across restarts as its number is)
    const best = q.mine.get(pl.account);
    const rank = best.ms != null ? q.rank.get(best.ms).k + 1 : null;
    const uxp = score(pl.account, "circuitLap") || 0; // Universe XP toward the level (xp.mjs SCORE_XP), capped a day
    out.one(pl, { t: "circuitLap", ok: true, ms, car, sectors: lap.splits, best: best.ms, pb: before.ms == null || ms < before.ms, rank, n: racer ? racer.laps + 1 : null, uxp });
    if (pl.instance) out.toInstance(pl.instance, { t: "circuitLap", id: pl.id, name: pl.name, ms, car }, { except: pl });
    if (!racer || racer.result) return { race: null };
    racer.laps++;
    racer.splits.push(ms);
    racer.xp += uxp;
    racer.best = Math.min(racer.best ?? Infinity, ms);
    if (racer.laps >= RACE.laps) racer.result = { ms: Math.round(tEnd - race.goAt) + (racer.jump ? RACE.jumpMs : 0), best: racer.best, jump: Boolean(racer.jump) };
    if (racer.result && !race.winner) race.winner = pl.id; // (first past the flag)
    if (racer.result && !race.winAt) race.winAt = clock(); // (the first person home: the rest have afterWinMs; an NPC's flag cuts nobody off)
    sendRace(race);
    return { race: racer.result ? null : race.n }; // (past the flag, a flying lap of their own)
  }

  // --- races ------------------------------------------------------------------------------------------------------
  let raceN = Math.floor(clock() / 1000) % 1e7; // (never one a page has seen from the server before this one: it puts you in your box once a race)
  const raceMsg = (r) => ({
    t: "circuitRace",
    n: r.n,
    state: r.state,
    now: clock(),
    goAt: r.goAt,
    firstGoAt: r.firstGoAt || 0,
    goWaitMs: RACE.goWaitMs,
    laps: RACE.laps,
    winner: r.winner ?? null,
    racers: [
      ...[...r.racers.values()].map((x) => ({ id: x.pl.id, name: x.pl.name, car: x.pl.car ?? null, slot: x.slot?.n ?? null, laps: x.laps, ...(x.go ? { go: true } : {}), ...(x.jump ? { jump: true } : {}), ...(x.result ? { result: x.result } : {}) })),
      ...r.npcs.map((x) => ({ id: x.id, name: x.name, car: x.car, slot: x.slot.n, laps: x.laps, go: true, npc: true, ...(x.result ? { result: x.result } : {}) })),
    ],
    ...(r.npcs.length ? { vsNpcs: true, level: r.level } : {}),
    ...roam.view(r),
  });
  function sendRace(r) {
    if (r.inst.players.size) out.toInstance(r.inst, raceMsg(r));
    if (r.state === "go" && [...r.racers.values()].every((x) => x.result)) finishRace(r);
  }
  function finishRace(r) {
    r.state = "done";
    r.endAt = clock();
    r.heldAt = null;
    saveDue = true; // (a race that's over is never taken up again)
    for (const x of r.racers.values()) if (!x.result) x.result = { dnf: "did not finish" };
    // an NPC still out there: placed by its pace so far (what it has left at its average speed)
    for (const x of r.npcs) {
      if (x.result) continue;
      const ran = x.prog - x.prog0, ms = r.endAt - r.goAt, left = RACE.laps * L_TRACK - x.prog;
      x.result = r.goAt && ran > 50 && ms > 0 ? { ms: Math.round(ms + (left / ran) * ms), best: x.best, est: true } : { dnf: "did not finish" };
    }
    const rows = [...[...r.racers.values()].map((x) => ({ id: x.pl.id, name: x.pl.name, car: x.pl.car?.id ?? null, ...x.result, laps: x.splits, xp: x.xp, ...(x.pl.sendling ? { sendling: x.pl.sendling } : {}) })), ...r.npcs.map((x) => ({ id: x.id, name: x.name, car: x.car.id, npc: true, ...x.result }))];
    rows.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || (b.laps?.length ?? 0) - (a.laps?.length ?? 0));
    rows.forEach((x, k) => (x.place = k + 1)); // (the results screen's: results/games.js circuitSheet)
    r.results = rows;
    out.toInstance(r.inst, { ...raceMsg(r), results: rows });
  }
  /** A race as it opens, and a racer as they take their box (a race from the save has whatever's since been added to one, too). */
  const blank = () => ({ n: 0, uid: 0, inst: null, state: "grid", racers: new Map(), npcs: [], level: null, gridAt: 0, firstGoAt: 0, goAt: 0, endAt: 0, winner: null, winAt: 0, npcT: 0, snapAt: 0, heldAt: null, heldFrom: 0, waitTill: 0, goAgain: 0 });
  const inBox = (slot) => ({ result: null, laps: 0, splits: [], xp: 0, slot, inBox: false, go: false, jump: false, best: null, prog: 0, lastS: null });
  const lineFar = (p) => Math.min(...TRACK.grid.map((b) => Math.hypot(p[0] - b.x, p[2] - b.z)));
  /** E at the start line: a box on the grid (a new race if none is on), the nearest free one to you. */
  function joinRace(pl) {
    if (pl.region !== CIRCUIT_REGION || !carCode(pl.a)) return out.one(pl, { t: "err", code: "circuitRace", msg: "Races start on the Send Sky Circuit's grid: drive up to the start line in a car, then E." });
    if (lineFar(pl.p) > RACE.lineR) return out.one(pl, { t: "err", code: "circuitRace", msg: "Drive up to the start line (the grid's boxes) and press E there." });
    const inst = pl.instance;
    let r = inst.circuitRace;
    if (r && r.state !== "grid" && r.state !== "done") return out.one(pl, { t: "err", code: "circuitRace", msg: "A race is on: the next grid opens when it's over." });
    if (!r || r.state === "done") {
      if (r) dropNpcs(r);
      r = inst.circuitRace = { ...blank(), n: ++raceN, uid: clock(), inst, gridAt: clock() };
      races.add(inst);
    }
    if (r.racers.has(pl.id)) return sendRace(r);
    if (r.racers.size >= RACE.max) return out.one(pl, { t: "err", code: "circuitRace", msg: `The grid is full (${RACE.max} cars): the next opens when this race is over.` });
    if (r.npcs.length) dropNpcs(r, [r.npcs.reduce((a, b) => (b.slot.n > a.slot.n ? b : a))]); // (someone real: they take an NPC's place)
    const used = new Set([...r.racers.values(), ...r.npcs].map((x) => x.slot.n));
    const slot = TRACK.grid.filter((b) => !used.has(b.n)).sort((a, b) => Math.hypot(pl.p[0] - a.x, pl.p[2] - a.z) - Math.hypot(pl.p[0] - b.x, pl.p[2] - b.z))[0];
    r.racers.set(pl.id, { pl, ...inBox(slot) });
    if (pl.circS) pl.circS.lap = null;
    sendRace(r);
  }
  /** Go: when everyone in a box has said it, the count. */
  function goRace(pl) {
    const r = raceOf(pl), x = r?.racers.get(pl.id);
    if (!x || r.state !== "grid" || x.go) return;
    x.go = true;
    r.firstGoAt ||= clock();
    if (![...r.racers.values()].every((y) => y.go)) return sendRace(r);
    count(r);
  }
  function count(r) {
    r.state = "count";
    r.goAt = clock() + RACE.countMs;
    sendRace(r);
  }
  function leaveRace(pl, inst = pl.instance) {
    const r = inst?.circuitRace;
    const x = r?.racers.get(pl.id);
    if (!x) return;
    if (r.state === "grid") r.racers.delete(pl.id);
    else if (!x.result) x.result = { dnf: "left" };
    if (!r.racers.size) {
      over(r);
      return void out.toInstance(inst, { t: "circuitRace", n: r.n, state: "gone", now: clock(), racers: [] });
    }
    // the one who hadn't said Go has gone: the rest may be all set
    if (r.state === "grid" && r.firstGoAt && [...r.racers.values()].every((y) => y.go)) return count(r);
    sendRace(r);
  }
  /** The race is off the track, and its instance with it when nobody's left there. */
  function over(r) {
    dropNpcs(r);
    r.inst.circuitRace = null;
    races.delete(r.inst);
    out.shut(r.inst);
    saveDue = true;
  }
  /** The race stood still `dt` ms and goes on at `t`: it has lost no time, and nobody has gained any. */
  function goOn(r, dt, t) {
    for (const k of ["goAt", "winAt"]) if (r[k]) r[k] += dt;
    r.npcT = 0;
    for (const x of r.npcs) shiftTimes(x, dt, NPC_STILL);
    for (const x of r.racers.values()) {
      if (x.result) continue;
      const lap = x.pl.circS?.lap, owe = roam.here(x) ? Math.min(dt, owed(x.last?.p ?? x.pl.p, x.pl.p, LAP.vmax)) : 0;
      if (lap) shiftTimes(lap, dt - owe);
      if (roam.here(x) && x.last && r.state === "go") moved(x.pl, x.last.p, x.pl.p, t, t - owe, x.pl.a, x.pl.ry, false), tellLap(x.pl, stOf(x.pl), t);
    }
  }
  // --- kept over a restart (keep.mjs) -------------------------------------------------------------------------------
  const NPC_STILL = new Set(["spec", "L", "slot", "car"]), NPC_DROP = new Set(["spec", "random"]);
  /** The races on now and the laps of those whose page is gone, written to the save. */
  function save(t = clock()) {
    (savedAt = t), (saveDue = false);
    const rows = [];
    for (const inst of races) {
      const r = inst.circuitRace;
      if (!r || r.state === "done") continue;
      const { inst: _, racers, npcs, ...rest } = r, won = racers.get(r.winner);
      rows.push({ code: `race${r.uid}.${r.n}`, state: { r: { ...rest, winner: won ? `h${won.pl.account}` : r.winner }, kit: plain(inst.circKit ?? null), npcs: npcs.map((x) => plain(x, NPC_DROP)), racers: [...racers.values()].map(({ pl, slot, last: _l, goneAt: _g, far: _f, farTill: _t, ...x }) => ({ ...roam.pack(racers.get(pl.id), t), car: pl.car ?? null, item: pl.circItem ?? null, slot: slot.n, x: plain(x) })) } });
    }
    const laps = alone.rows();
    if (laps.length) rows.push({ code: "laps", state: laps });
    shelf.save(rows);
  }
  /** What the server before this one had on: every race stands still where it was till its racers' pages are back. */
  function load() {
    const t = clock();
    let n = 0;
    for (const { code, at, state } of shelf.load()) {
      try {
        if (code === "laps") alone.load(state);
        else wake(state, at, t), n++;
      } catch (e) {
        log(`circuit: ${code} wasn't taken up again (${e.message})`);
      }
    }
    if (n) log(`circuit: ${n} race${n === 1 ? "" : "s"} taken up again after the restart`);
  }
  function wake(S, at, t) {
    const racers = new Map();
    for (const o of S.racers) {
      const x = roam.wake(o, { ...inBox(null), ...o.x, slot: TRACK.grid[o.slot], was: { car: o.car, item: o.item } }, t);
      x.pl.car = o.car;
      racers.set(x.pl.id, x);
    }
    const npcs = S.npcs.map((x) => {
      const spec = carById(x.car.id);
      return { ...x, slot: TRACK.grid[x.slot.n], c: Object.assign(createCar(spec, x.c), x.c), d: Object.assign(createDriver(spec, x.level, random), x.d, { spec, random }) };
    });
    const inst = out.open(CIRCUIT_REGION), dt = t - at;
    const r = (inst.circuitRace = { ...blank(), ...S.r, inst, racers, npcs, npcT: 0, snapAt: 0 });
    if (S.kit) inst.circKit = shiftTimes(S.kit, dt);
    if (r.state === "grid") (r.gridAt += dt), r.firstGoAt && (r.firstGoAt += dt);
    else Object.assign(r, { heldAt: r.heldAt ?? at, heldFrom: t, waitTill: 0, goAgain: 0 });
    raceN = Math.max(raceN, r.n);
    npcN = Math.max(npcN, ...npcs.map((x) => -x.id));
    draft.adopt(r, npcs.map((x) => x.cast).filter(Boolean));
    races.add(inst);
  }

  /** Something in one race went wrong: it's called off alone, everyone there told; the rest of the world goes on. */
  function broke(inst, e) {
    const r = inst.circuitRace;
    log(`circuit: race ${r?.n} ended: ${e?.stack ?? e}`);
    if (r) draft.release(r);
    inst.circuitRace = null;
    races.delete(inst);
    saveDue = true;
    out.toInstance(inst, { t: "circuitRace", n: r?.n ?? 0, state: "gone", now: clock(), racers: [] });
  }
  function tick(t = clock()) {
    if (saveDue || (races.size && t - savedAt > KEEP.saveMs)) save(t);
    for (const inst of races) try {
      const r = inst.circuitRace;
      if (!r) {
        races.delete(inst);
        continue;
      }
      // NPCs with nobody they race left on the circuit: gone, and the race with them
      if ((r.state === "count" || r.state === "go") && roam.waits(r, t)) continue; // (nobody's there, or a restart: it stands still)
      for (const x of [...r.racers.values()]) if (roam.late(x, t, r.state === "grid" ? KEEP.gridMs : KEEP.roamMs)) (x.goneAt = 0), (x.far = false), leaveRace(x.pl, inst);
      if (inst.circuitRace !== r) continue;
      if (r.npcs.length && ![...r.racers.values()].some((x) => (x.goneAt && !x.result) || (inst.players.get(x.pl.id) === x.pl && x.pl.region === CIRCUIT_REGION))) {
        if (r.state !== "done") finishRace(r);
        over(r);
        continue;
      }
      if (r.state === "grid") {
        // one who hasn't said Go a while after the first did is out of it; a grid nobody starts closes
        const late = r.firstGoAt ? t >= r.firstGoAt + RACE.goWaitMs : t >= r.gridAt + RACE.idleMs;
        if (late) for (const x of [...r.racers.values()]) if (!x.go) leaveRace(x.pl, inst);
      } else if (r.state === "count" && t >= r.goAt) {
        r.state = "go";
        for (const x of r.racers.values()) {
          const st = stOf(x.pl);
          st.lap = { t0: r.goAt, cp: 0, last: r.goAt, splits: [], race: r.n, armed: false };
          (x.prog = x.slot.s - L_TRACK), (x.lastS = x.slot.s);
        }
        for (const x of r.npcs) (x.startAt = r.goAt + x.d.react * 1000), (x.prog = x.prog0 = x.slot.s - L_TRACK), (x.lastS = x.slot.s), (x.lapAt = r.goAt);
        sendRace(r);
      } else if (r.state === "go" && (t >= r.goAt + RACE.maxMs || (r.winAt && t >= r.winAt + RACE.afterWinMs))) finishRace(r);
      else if (r.state === "done" && t >= r.endAt + RACE.keepMs) over(r);
    } catch (e) {
      broke(inst, e);
    }
  }

  // --- the crates and the items ------------------------------------------------------------------------------------
  const kitOf = (inst) => (inst.circKit ??= { crates: new Map(), slicks: [], n: 0 });
  /** A kept move (or an NPC's step) through a crate that's there: an item, and the crate gone a while for everyone. */
  function crates(pl, from, to, t, inst = pl.instance) {
    if (!inst) return;
    const K = kitOf(inst);
    for (const c of CRATES) {
      if ((K.crates.get(c.i) ?? 0) > t || Math.abs(to[1] - c.y) > 4 || segDist(from, to, c) > KIT.crateR + 0.8) continue;
      K.crates.set(c.i, t + KIT.crateMs);
      pl.circItem = ITEM_IDS[Math.min(ITEM_IDS.length - 1, Math.floor(random() * ITEM_IDS.length))];
      if (pl.npc) (pl.d.item = pl.circItem), (pl.d.itemAt = pl.clockS + lerpR(pl.d.L.item)); // (an NPC spends it when it helps: npc.js)
      else out.one(pl, { t: "circuitItem", item: pl.circItem });
      out.toInstance(inst, { t: "circuitCrate", i: c.i, ms: KIT.crateMs });
      return;
    }
  }
  const lerpR = ([a, b]) => a + (b - a) * random();
  /**
   * An item spent (yours, or an NPC's: `pl` is then the NPC): what it does goes to everyone on the circuit (each screen
   * does what lands on its own car; the server, what lands on an NPC's).
   */
  function useItem(pl, inst = pl.instance) {
    const item = pl.circItem;
    if (!item || !inst || (!pl.npc && (pl.region !== CIRCUIT_REGION || !carCode(pl.a) || raceOf(pl)?.heldAt != null))) return;
    pl.circItem = null;
    if (pl.npc) pl.d.item = null;
    const t = clock(), fx = { t: "circuitFx", kind: item, by: pl.id }, npcs = inst.circuitRace?.npcs ?? [];
    if (item === "rocket") {
      // the nearest car ahead on the track (someone's, or an NPC's: that one's hit lands here when the rocket does)
      const L = TRACK.length, s0 = sOf(pl.p);
      let best = null, bd = Infinity;
      for (const q of [...inst.players.values(), ...npcs]) {
        if (q === pl || (!q.npc && (!carCode(q.a) || q.region !== CIRCUIT_REGION))) continue;
        const ds = (((sOf(q.p) - s0) % L) + L) % L;
        if (ds > 3 && ds < KIT.rocketReach && ds < bd) (bd = ds), (best = q);
      }
      fx.to = best?.id ?? null;
      if (best?.npc) best.hits.push({ at: t + Math.min(4000, (Math.hypot(best.p[0] - pl.p[0], best.p[2] - pl.p[2]) / 150) * 1000), kind: "rocket" });
    } else if (item === "slick") {
      const K = kitOf(inst), id = `${pl.id}.${++K.n}`, p = [pl.p[0] - Math.sin(pl.ry) * 7, pl.p[1] - 0.5, pl.p[2] - Math.cos(pl.ry) * 7].map(round2);
      K.slicks = K.slicks.filter((x) => x.until > t).slice(-(KIT.slicksMax - 1));
      K.slicks.push({ id, p, until: t + KIT.slickMs });
      Object.assign(fx, { id, p, ms: KIT.slickMs });
    } else if (item === "pulse") {
      fx.p = pl.p;
      for (const q of npcs) if (q !== pl && Math.hypot(q.p[0] - pl.p[0], q.p[2] - pl.p[2]) < KIT.pulseR) q.hits.push({ at: t, kind: "pulse" });
    } else if (item === "shield") {
      fx.ms = KIT.shieldMs;
      if (pl.npc) pl.shieldUntil = t + KIT.shieldMs;
    } else if (item === "nitro" && pl.npc) pl.boostUntil = Math.max(pl.boostUntil, t + KIT.nitroS * 1000);
    out.toInstance(inst, fx);
  }

  // --- NPC racers (npc.js) ------------------------------------------------------------------------------------------
  let npcN = 0;
  const npcCard = (x) => ({ id: x.id, name: x.name, car: x.car, level: x.level, p: x.p, ry: round2(x.c.yaw), a: x.a });
  /** Fills race r's free boxes with n NPCs at a level (n 0 sends them all home). */
  function setNpcs(r, n, level, avoid) {
    dropNpcs(r);
    const used = new Set([...r.racers.values()].map((x) => x.slot.n)), free = TRACK.grid.filter((b) => !used.has(b.n));
    const k = Math.max(0, Math.min(n, NPC_MAX, free.length));
    r.level = NPC_LEVELS[level] ? level : "normal";
    const t = clock();
    const ref = carById(avoid), target = ref ? refLap(ref, TRACK) * NPC_LEVELS[r.level].rel : Infinity;
    // at the wheel: Sendy Universe NPCs from the server's draft (none racing or playing anywhere else)
    const cast = draft.take(r, k);
    r.npcs = npcLineup(k, random, avoid, (S) => refLap(S, TRACK) <= target * 1.03).map((o, j) => {
      const slot = free[j], S = carById(o.car.id), c = createCar(S, { x: slot.x, y: slot.y, z: slot.z, yaw: slot.yaw });
      (c.s = slot.s), (c.off = slot.off);
      const x = { npc: true, id: -++npcN, cast: cast[j]?.id ?? null, name: cast[j]?.name ?? o.name, car: o.car, level: r.level, slot, c, d: createDriver(S, r.level, random, carById(avoid), TRACK), p: [slot.x, slot.y + NPC.seatY, slot.z], ry: slot.yaw, a: CAR_ANIM.drive };
      return Object.assign(x, { laps: 0, best: null, result: null, prog: 0, prog0: 0, lastS: slot.s, lapAt: 0, startAt: Infinity, circItem: null, hits: [], shieldUntil: 0, boostUntil: 0, padAt: 0, slickAt: 0, stuckT: 0, clockS: t / 1000 });
    });
    if (r.npcs.length) out.toInstance(r.inst, { t: "circuitNpc", k: "add", npcs: r.npcs.map(npcCard) });
  }
  /** NPCs gone (all of race r's, or `which`). */
  function dropNpcs(r, which = r.npcs) {
    if (!which.length) return;
    const ids = which.map((x) => x.id);
    draft.release(r, which.map((x) => x.cast));
    r.npcs = r.npcs.filter((x) => !ids.includes(x.id));
    out.toInstance(r.inst, { t: "circuitNpc", k: "gone", ids });
  }
  /** `k: "npcs"`: race NPCs; off the grid, a box first. */
  function npcRace(pl, m) {
    if (!raceOf(pl)) joinRace(pl);
    const r = raceOf(pl);
    if (!r) return;
    if (r.state !== "grid") return out.one(pl, { t: "err", code: "circuitRace", msg: "The NPCs line up on the grid, before the start." });
    const n = Math.max(0, Math.min(NPC_MAX, Math.floor(Number(m.n) || 0)));
    setNpcs(r, n, String(m.level ?? ""), cleanCar(pl.car).id);
    sendRace(r);
  }

  /** 30 Hz: every NPC racer drives a step; everyone there hears where they are 10 times a second. */
  function drive(t = clock()) {
    for (const inst of races) try {
      const r = inst.circuitRace;
      if (!r?.npcs.length) continue;
      const dt = Math.min(0.1, r.npcT ? (t - r.npcT) / 1000 : NPC.step);
      r.npcT = t;
      if ((r.state === "go" || r.state === "done") && r.heldAt == null) driveRace(r, inst, t, dt);
      if (t >= r.snapAt) {
        r.snapAt = t + (r.state === "go" || r.state === "done" ? NPC.snapMs : NPC.gridSnapMs);
        out.toInstance(inst, { t: "circuitNpcSt", n: t, s: r.npcs.map((x) => [x.id, round2(x.p[0]), round2(x.p[1]), round2(x.p[2]), round2(x.c.yaw), x.a, 0]) });
      }
    } catch (e) {
      broke(inst, e);
    }
  }
  const D = {};
  function driveRace(r, inst, t, dt) {
    // the people's cars as the NPCs see them: on the track (how far round, across), how fast, and solid (bump.js); each
    // run on from its last move by that move's age and half a round trip (their screen has it there by now)
    const people = [];
    for (const pl of inst.players.values()) {
      if (pl.region !== CIRCUIT_REGION || !carCode(pl.a)) continue;
      const v = pl.circV ?? [0, 0], ahead = Math.min(0.35, Math.max(0, t - (pl.lastMvAt ?? t)) / 1000 + NPC.lagS), x = pl.p[0] + v[0] * ahead, z = pl.p[2] + v[1] * ahead;
      const n = TRACK.nearest(x, z, -1, D);
      people.push({ id: pl.id, s: n.s ?? 0, off: n.off ?? 0, u: Math.hypot(v[0], v[1]), h: { x, y: pl.p[1] - NPC.seatY, z, yaw: pl.ry, vx: v[0], vz: v[1] } });
    }
    const lead = Math.max(-Infinity, ...[...r.racers.values()].filter((x) => !x.result).map((x) => x.prog));
    const K = kitOf(inst);
    for (const row of ROWS) for (const cr of row.list) cr.gone = (K.crates.get(cr.i) ?? 0) > t;
    for (const x of r.npcs) {
      const c = x.c, ts = t / 1000;
      x.clockS = ts;
      wearOff(c, dt);
      // what lands on it: a rocket arriving, a pulse; a slick under it
      for (let i = x.hits.length - 1; i >= 0; i--) if (x.hits[i].at <= t) npcHit(x, x.hits.splice(i, 1)[0].kind, t);
      for (const sl of K.slicks) if (sl.until > t && t > x.slickAt && Math.hypot(c.x - sl.p[0], c.z - sl.p[2]) < KIT.slickR && Math.abs(c.y - sl.p[1]) < 3) (x.slickAt = t + 1500), npcHit(x, "slick", t);
      const cars = [...people, ...r.npcs.filter((q) => q !== x).map((q) => ({ id: q.id, s: q.c.s ?? 0, off: q.c.off ?? 0, u: speeds(q.c).u }))];
      const ctx = { t: ts, cars, lead: Number.isFinite(lead) ? x.prog - lead : 0, crates: ROWS };
      let inp;
      if (t < x.startAt) inp = { thr: 0, brake: 1, steer: 0, handbrake: false, boost: false, hold: true }; // (the lights: off the line on its reaction)
      else {
        inp = npcInput(x.d, c, TRACK, ctx, dt);
        if (x.result) (inp.thr *= 0.5), (inp.brake = Math.max(inp.brake, speeds(c).u > 30 ? 0.3 : 0)); // (past the flag: a cool-down lap)
        if (x.circItem && npcUseItem(x.d, c, TRACK, ctx)) useItem(x, inst);
      }
      // a boost pad under it, or its nitro
      if (!c.air && c.on === "deck")
        for (const P of KIT.pads) if (Math.abs(wrapS((c.s ?? 0) - P.s)) < P.len / 2 && Math.abs((c.off ?? 0) - P.off) < P.w / 2 + 0.6 && t > x.padAt) (x.padAt = t + 400), (x.boostUntil = Math.max(x.boostUntil, t + KIT.padS * 1000));
      inp.boost = t < x.boostUntil && t >= x.startAt;
      const from = [c.x, c.y, c.z];
      stepCar(c, dt, inp, TRACK);
      const { u, v } = speeds(c);
      // stuck (in a barrier, spun across the deck): back on the line where it is
      x.stuckT = t >= x.startAt && Math.abs(u) < 2 ? x.stuckT + dt : 0;
      if (x.stuckT > NPC.stuckS) {
        const f = TRACK.at(c.s ?? 0, {});
        placeCar(c, { x: f.x, y: f.y, z: f.z, yaw: f.yaw });
        x.stuckT = 0;
      }
      x.p = [c.x, c.y + NPC.seatY, c.z];
      x.ry = c.yaw;
      x.a = c.air ? CAR_ANIM.air : inp.boost ? CAR_ANIM.nitro : Math.abs(Math.atan2(v, Math.max(Math.abs(u), 0.1))) > 0.24 && Math.abs(u) > 8 ? CAR_ANIM.drift : CAR_ANIM.drive;
      if (!x.circItem && t >= x.startAt) crates(x, from, [c.x, c.y, c.z], t, inst);
      // how far round, its laps (a crossing's time between its steps)
      if (r.state !== "go" || t < x.startAt) continue;
      const p0 = x.prog;
      x.prog += wrapS((c.s ?? 0) - x.lastS);
      x.lastS = c.s ?? 0;
      if (!x.result && x.prog >= (x.laps + 1) * L_TRACK && x.prog > p0) {
        const tc = t - dt * 1000 * ((x.prog - (x.laps + 1) * L_TRACK) / (x.prog - p0));
        const ms = Math.round(tc - x.lapAt);
        x.lapAt = tc;
        x.laps++;
        x.best = Math.min(x.best ?? Infinity, ms);
        if (x.laps >= RACE.laps) {
          x.result = { ms: Math.round(tc - r.goAt), best: x.best };
          if (!r.winner) r.winner = x.id;
        }
        sendRace(r);
      }
    }
    // the cars bump: NPC off NPC (both move), NPC off someone's car (as it's seen: their screen moves theirs)
    for (let i = 0; i < r.npcs.length; i++) {
      const A = { kind: "car", h: r.npcs[i].c };
      for (let j = i + 1; j < r.npcs.length; j++) bump(A, { kind: "car", h: r.npcs[j].c, moves: true });
      for (const q of people) bump(A, { kind: "car", h: q.h, moves: false });
    }
  }
  const heldIn = (pl) => (pl.account ? [...races].find((i) => [...(i.circuitRace?.racers.values() ?? [])].some((x) => x.goneAt && x.pl.account === pl.account)) ?? null : null);
  /** `k: "mine"`: a page just opened, or just back: is there a race of mine on? Where my car is in it, so it puts me there. */
  function mineNow(pl) {
    const inst = raceOf(pl) ? pl.instance : heldIn(pl), x = [...(inst?.circuitRace?.racers.values() ?? [])].find((y) => y.pl.account === pl.account && !y.result && (y.goneAt || y.far));
    if (x) out.one(pl, { t: "circuitBack", p: x.last.p, ry: x.last.ry, v: x.last.v ?? null, car: (x.goneAt ? x.was?.car ?? x.pl.car : pl.car) ?? null });
  }
  /** A hit on an NPC's car (its shield takes it instead), as a screen does to its own (index.js onHit). */
  function npcHit(x, kind, t) {
    const H = HITS[kind], c = x.c;
    if (!H || x.result) return;
    if (x.shieldUntil > t) return void (x.shieldUntil = 0);
    (c.vx *= H.keep), (c.vz *= H.keep);
    c.stun = Math.max(c.stun ?? 0, H.stun);
    if (H.slip) c.slipT = H.slip;
    c.r += (random() < 0.5 ? -1 : 1) * H.spin;
  }

  return {
    attach(senders) {
      out = { ...out, ...senders };
    },
    moved,
    /** What a player arriving on the circuit is told: the race on in their instance, if one is. */
    hello(pl) {
      const r = pl.instance?.circuitRace, K = pl.instance?.circKit, t = clock();
      const mine = r && roam.back(r, pl), kept = mine ? null : alone.take(pl);
      if (kept) stOf(pl).kept = kept;
      if (mine || kept) {
        // (their car and what was in their hand: this page's, or a fresh one's that knows of neither)
        const was = mine ? mine.was ?? {} : kept.state;
        pl.car ??= was.car ?? null;
        pl.circItem ??= was.item ?? null;
        if (pl.car) out.look(pl);
        if (pl.circItem) out.one(pl, { t: "circuitItem", item: pl.circItem });
      }
      if (mine) sendRace(r);
      const kit = K ? { t: "circuitKit", crates: [...K.crates].filter(([, u]) => u > t).map(([i, u]) => [i, u - t]), slicks: K.slicks.filter((x) => x.until > t).map((x) => ({ id: x.id, p: x.p, ms: x.until - t })) } : null;
      return [...(r ? [raceMsg(r)] : []), ...(r?.npcs.length ? [{ t: "circuitNpc", k: "add", npcs: r.npcs.map(npcCard) }] : []), ...(kit && (kit.crates.length || kit.slicks.length) ? [kit] : [])];
    },
    /** The instance a Send ID's race goes on in (their page dropped out of it): the world puts them back there. */
    heldIn,
    left(pl, inst, dropped = false) {
      const r = inst?.circuitRace, x = r?.racers.get(pl.id);
      const was = { car: pl.car ?? null, item: pl.circItem ?? null };
      if (dropped && x && r.state !== "done" && roam.gone(x, pl)) return void (x.was = was);
      if (dropped && pl.circS?.kept) alone.again(pl, pl.circS.kept);
      else if (dropped && pl.circS?.lap?.race === null) alone.put(pl, { lap: pl.circS.lap, ...was }), (pl.circS.lap = null); // (a lap of their own: keep.mjs solos)
      if (pl.circS?.lap) endLap(pl, pl.circS, null, "warped"); // (a region change is a warp: the lap ends there)
      leaveRace(pl, inst);
    },
    /**
     * A move into a racer's own grid box while the grid and the lights are on lands there, whenever it comes (a move sent
     * before their screen heard of the grid may arrive after it: the box's one leap mustn't be spent on that).
     */
    gridLeap(pl, p) {
      const r = raceOf(pl), x = r?.racers.get(pl.id);
      if (x?.far) return nearBy(p, x.last.p); // (a racer back after their page dropped: put where their car was)
      return Boolean(x?.slot && (r.state === "grid" || r.state === "count") && Math.hypot(p[0] - x.slot.x, p[2] - x.slot.z) < RACE.creep + 2);
    },
    /**
     * The fastest a move to `p` may go across (m/s) with code `a`: a car's in the circuit's region, on or right by the deck
     * or the apron (anywhere else, a car's code buys nothing); else 0 (the world's own).
     */
    cap(pl, a, p) {
      if (pl.region !== CIRCUIT_REGION || !carCode(a) || !p) return 0;
      const st = stOf(pl), d = TRACK.deckAt(p[0], p[2], st.hint, {});
      if (d.i >= 0) st.hint = d.i;
      return d.i >= 0 && (d.on || Math.abs(d.off) < TRACK.half + 12) && Math.abs(p[1] - d.y) < 25 ? LAP.vmax : 0;
    },
    /** `{ t: "circuit", k: "car" | "race" | "leave" }`. */
    onMsg(pl, m) {
      if (pl.guest) return;
      if (m.k === "car") {
        const b = stOf(pl).carBucket, t = clock();
        b.tokens = Math.min(3, b.tokens + (t - b.at) / 2000);
        b.at = t;
        if (b.tokens < 1) return out.one(pl, { t: "err", code: "slow", msg: "One car at a time: give it a moment." });
        b.tokens -= 1;
        const car = cleanCar(m.car), mine = raceOf(pl)?.racers.get(pl.id);
        if (JSON.stringify(pl.car) === JSON.stringify(car)) return;
        if (pl.car && mine && (mine.far || raceOf(pl).heldAt != null)) return; // (a page just back: the race is on in the car it was in)
        pl.car = car;
        if (pl.circS?.lap) pl.circS.lap = null; // (a lap is driven in one car)
        return out.look(pl);
      }
      if (m.k === "mine") return mineNow(pl);
      if (m.k === "race") return joinRace(pl);
      if (m.k === "npcs") return npcRace(pl, m);
      if (m.k === "go") return goRace(pl);
      if (m.k === "use") return useItem(pl);
      if (m.k === "leave") return leaveRace(pl);
    },
    tick,
    drive,
    save,
    load,
    /** The boards: the fastest lap per Send ID (all time, this week from Monday UTC, today UTC) and per car. */
    board(n = BOARD_SIZE, t = clock()) {
      const day = utcDay(t);
      const cars = {};
      for (const c of [...new Set(db.prepare("SELECT DISTINCT car FROM circuit_laps").all().map((r) => r.car))]) if (carById(c)) cars[c] = q.bestCar.all(c, CAR_BOARD);
      return { day, all: q.bestAll.all(n), week: q.bestSince.all(spanStart("week", t), n), today: q.bestDay.all(day, n), cars };
    },
    mine(account, t = clock()) {
      const best = q.mine.get(account);
      return { best: best.ms ?? null, laps: best.laps, today: q.mineDay.get(account, utcDay(t)).ms ?? null, cars: Object.fromEntries(q.mineCar.all(account).map((r) => [r.car, r.ms])), rank: best.ms != null ? q.rank.get(best.ms).k + 1 : null };
    },
    /** Tests only. */
    _races: races,
  };
}

// --- HTTP (routes.mjs hands /api/rh/meta/circuit here) ------------------------------------------------------------
/**
 * GET /api/rh/meta/circuit   the boards (names filled in) and, signed in, your bests
 * Answers false for any other path.
 */
export async function circuitRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/circuit") return false;
  if (!m.circuit) fail(503, "the Send Sky Circuit isn't open on this chain yet");
  if (req.method !== "GET") fail(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.limit(`metacircuit:${key}`, 60, MIN)) fail(429, "slow down");
  const b = m.circuit.board();
  const name = (a) => m.facts.name(a).catch(() => `Send ID #${a}`);
  const named = (rows) => Promise.all(rows.map(async (r) => ({ account: r.account, name: await name(r.account), ms: r.ms, ...(r.car ? { car: r.car } : {}) })));
  const [all, week, today] = await Promise.all([named(b.all), named(b.week), named(b.today)]);
  const cars = Object.fromEntries(await Promise.all(Object.entries(b.cars).map(async ([c, rows]) => [c, await named(rows)])));
  return sendJson(res, 200, { day: b.day, all, week, today, cars, ...(who.account ? { me: { account: who.account, ...m.circuit.mine(who.account) } } : {}) });
}
