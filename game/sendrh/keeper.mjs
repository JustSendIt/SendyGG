/**
 * SendRH server: the Rocket Run keeper (contracts/sendrh/DESIGN.md decision 3,
 * inventory-arcade.md §2-3, design B).
 *
 * The operator commits seed hashes ahead of flights. A player launches on-chain
 * with a salt of their own (the launch takes one of the operator's commitments;
 * the crash is keccak256(seed, playerSalt, account, flightId)) and may cash out
 * on-chain; the keeper reveals the flight's seed
 *   - at the flight's crash moment, which is the flight's live end (the site's
 *     /api/arcade/watch, S:19620-19638), or
 *   - at once, for a flight that cashed out.
 * A reveal is broadcast only once the latest block's time has reached the crash
 * moment, and only after the reveal passes an eth_estimateGas against that latest
 * block, so it never reverts for being early, and a reverted one is never simply
 * sent again. On a chain that mines only on transactions (the practice chain, a
 * local stand-in) the keeper asks for a block (chain.nudge) once the crash moment
 * has passed without one.
 *
 * Rocket Run pauses every launch while a flight is unrevealed 120 s past its
 * second 66, so 186 s after its launch (rhRocketBacklog().paused); every crash
 * comes by second 66, so a keeper that keeps up never pauses it. If no reveal
 * comes by the flight's deadline, the keeper sends rhRocketClaim(flightId), which
 * settles it in the player's favour and lets launches go on.
 *
 * Rocket Run retired on 2026-12-13 (ARCADE.md, "Retired"): its module is paused, so nothing launches, and the keeper
 * commits no more seeds. A flight that was up at the time is still revealed or claimed as above.
 *
 * Seeds are secrets: they live in rocket-seeds.json (0600, written atomically and
 * flushed, encrypted under the save's keyring: atrest.mjs) and every seed is on disk BEFORE its hash is sent, so a crash never
 * leaves a commitment the keeper cannot reveal. The file also holds every flight
 * the keeper is waiting on, so a restart picks the reveals up again.
 *
 * The chain side (function and event names, crash-time view) is
 * glue.arcadeAdapter(); this file is the loop. The crash time is computed in one
 * place only, arcadeAdapter().crashAt(launch, seed), from the launch event as
 * launchOf() read it (kept whole with the flight, so a launch field the crash comes
 * to depend on is one change there).
 *
 * A flight's crash time is a secret until its seed is revealed: knowing it is a
 * sure win. status() is what anyone may see (the queue's depth and the keeper's
 * health, never a flight's crash time or anything that follows from it);
 * details() is for the loopback page only, and leaves it out too.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { openText, sealText } from "./atrest.mjs";
import { seedHash } from "./glue.mjs";
import { Refusal } from "./chain.mjs";
import { memKeyring } from "./keyring.mjs";
import { now, writeSecretFile } from "./util.mjs";

const KEEP_DONE_MS = 7 * 86_400_000;
/** Chain seconds past a crash moment with no block yet before the keeper asks the chain for one, and how often it may. */
const NUDGE_AFTER = 0;
const NUDGE_EVERY_MS = 2000;

/** How many commitments to keep queued, and how many to send at once (ARCADE.md: under 100 pending, commit 256). */
export const SEED_QUEUE = {
  local: { low: 100, batch: 256 },
  testnet: { low: Number(process.env.SEND_RH_SEEDS_LOW ?? 24), batch: Number(process.env.SEND_RH_SEEDS_BATCH ?? 64) }, // the operator's test ETH is scarce
};

export function createKeeper({ dir, keys = memKeyring(dir), chain, adapter, log = () => {}, clock = now, low = 8, batch = 16, tickMs = 2000, topUpEveryMs = 30_000, maxTries = 30 }) {
  const file = path.join(dir, "rocket-seeds.json");
  let state = load();
  const timers = new Map(); // flight -> timeout
  let loop = null;
  let stopped = true;
  let lastTopUp = 0;
  let ticking = null;
  let toppingUp = null;
  let available = false;
  let retired = false; // as last read
  let lastTick = null;
  let backlog = null; // rhRocketBacklog, read each tick: { oldestOpen, overdueAt, paused, at }
  let lastNudge = null; // { at, target }

  function load() {
    if (!existsSync(file)) return { v: 1, seeds: {}, flights: {} };
    // sealed (or, from before the keyring, plain JSON: sealed at the next save)
    const text = openText(keys, readFileSync(file, "utf8"));
    if (text === null) throw new Error("rocket keeper: the seeds file does not open with this save's keyring");
    const s = JSON.parse(text);
    s.seeds ??= {};
    s.flights ??= {};
    for (const f of Object.values(s.flights)) f.revealing = false; // a reveal cut off by a stop is read again from its tx
    return s;
  }
  const save = () => writeSecretFile(file, sealText(keys, JSON.stringify(state)) + "\n");

  const seeds = (status) => Object.entries(state.seeds).filter(([, s]) => s.status === status);

  // --- commitments ---------------------------------------------------------------
  async function reconcileSent() {
    for (const [hash, s] of seeds("sent")) {
      const r = await chain.adapter.rpc("eth_getTransactionReceipt", [s.tx]).catch(() => null);
      if (!r) {
        if (clock() - s.at > 15 * 60_000) s.status = "new"; // never landed: send it again
        continue;
      }
      s.status = Number(r.status) === 1 ? "committed" : "new";
      if (s.status === "new") delete s.tx;
      state.seeds[hash] = s;
    }
  }

  /** Keeps at least `low` unused commitments on-chain (or on their way). */
  async function topUp(force = false) {
    if (!(available = await adapter.available().catch(() => false)) || !chain.operator()) return 0;
    if (!force && clock() - lastTopUp < topUpEveryMs) return 0;
    lastTopUp = clock();
    await reconcileSent();
    // retired (the module is paused for good, ARCADE.md): no launch takes a seed, so none is made. Every flight already up
    // is still revealed or claimed below, whatever this says.
    if (adapter.retired) retired = await adapter.retired().catch(() => retired);
    if (retired) return save(), 0;
    let left = await adapter.seedsLeft().catch(() => null);
    if (left === null) left = seeds("committed").length;
    const inFlight = seeds("sent").length;
    if (left + inFlight >= low) return save(), 0;
    // fresh seeds join any that were made but never sent; all are on disk before the hashes leave
    const fresh = seeds("new").map(([h]) => h);
    const older = new Set(fresh);
    while (fresh.length < batch) {
      const seed = "0x" + randomBytes(32).toString("hex");
      const hash = seedHash(seed);
      state.seeds[hash] = { seed, status: "new", at: clock() };
      fresh.push(hash);
    }
    const hashes = fresh.slice(0, Math.min(batch, adapter.maxBatch ?? batch));
    save();
    try {
      const tx = await adapter.commit(hashes);
      for (const h of hashes) Object.assign(state.seeds[h], { status: "sent", tx, at: clock() });
      save();
      log(`rocket keeper: committed ${hashes.length} seed hashes (${tx})`);
      await reconcileSent();
      save();
      return hashes.length;
    } catch (e) {
      if (e instanceof Refusal) {
        // a refusal was never broadcast: seeds made for this try are not on-chain and go; an older one may have been
        // committed by a send whose answer was lost, so it stays (a launch finds its seed by hash)
        for (const h of hashes) {
          if (state.seeds[h]?.status !== "new") continue;
          if (older.has(h)) state.seeds[h].status = "unknown";
          else delete state.seeds[h];
        }
        save();
      } else if (e.status === 503) {
        for (const h of hashes) if (!older.has(h) && state.seeds[h]?.status === "new") delete state.seeds[h];
        save();
      }
      log(`rocket keeper: could not commit seeds: ${e.message}`);
      return 0;
    }
  }

  // --- flights ---------------------------------------------------------------------
  /** The flight's crash time in chain seconds (null when the chain cannot say yet): the one place it is computed. */
  function crashOf(id, f, seed) {
    const launch = f.launch ?? { flight: id, hash: f.hash, account: f.account, launchedAt: f.launchedAt, deadline: f.deadline };
    return adapter.crashAt(launch, seed).catch(() => null);
  }

  /** Runs due(id) after `delayMs`, or when the flight next needs a look (its crash moment, a retry), at least every second. */
  function schedule(id, delayMs) {
    clearTimeout(timers.get(id));
    const f = state.flights[id];
    if (!f || f.done || stopped) return;
    const go = async () => {
      timers.delete(id);
      await due(id);
    };
    if (delayMs !== undefined) return void timers.set(id, setTimeout(go, delayMs));
    if (f.cashedOut || f.crashAt === null || f.crashAt === undefined) return void timers.set(id, setTimeout(go, f.cashedOut && !f.nextTry ? 0 : 1000));
    chain
      .now()
      .then((t) => {
        if (stopped || state.flights[id]?.done) return;
        const wait = f.nextTry && f.nextTry > clock() ? f.nextTry - clock() : Math.max(0, (f.crashAt - t) * 1000);
        // look at the chain's clock again at least every second: it can run ahead of the wall's (the practice
        // chain mines one block per move, each a second after the last; the time machine jumps)
        timers.set(id, setTimeout(go, Math.min(wait, 1000)));
      })
      .catch(() => timers.set(id, setTimeout(go, 1000)));
  }

  /**
   * Asks the chain for a block past `target` (a chain time): one that mines only on transactions has none past a
   * crash moment (or a deadline) yet. At most once every NUDGE_EVERY_MS for the same or an earlier target.
   */
  async function nudge(target) {
    if (lastNudge && clock() - lastNudge.at < NUDGE_EVERY_MS && lastNudge.target >= target) return false;
    lastNudge = { at: clock(), target };
    return chain.nudge().catch((e) => (log(`rocket keeper: could not ask the chain for a block: ${e.message}`), false));
  }

  /**
   * A flight's next step: past its deadline, the claim; else its reveal once it is due (cashed out, or the
   * latest block has reached its crash moment).
   */
  async function due(id) {
    const f = state.flights[id];
    if (!f || f.done || f.revealing) return;
    if (f.nextTry && f.nextTry > clock()) return schedule(id);
    const t = await chain.now().catch(() => null);
    if (f.deadline && t !== null && t > f.deadline) return claim(id); // a reveal is refused now; the claim settles it, in the player's favour
    const seed = state.seeds[f.hash]?.seed;
    if (!seed) return schedule(id, 5000); // not ours to reveal (the claim comes at its deadline)
    if (f.crashAt === null || f.crashAt === undefined) {
      f.crashAt = await crashOf(id, f, seed);
      if (f.crashAt === null && !f.cashedOut) return schedule(id, 1000); // the chain cannot say yet: ask again
      save();
    }
    if (!f.cashedOut) {
      if (t === null || t < f.crashAt) return schedule(id);
      // never broadcast before the latest block's time has reached the crash moment
      let latest = await chain.latestTime().catch(() => null);
      if (latest !== null && latest < f.crashAt && t >= f.crashAt + NUDGE_AFTER && (await nudge(f.crashAt))) latest = await chain.latestTime().catch(() => null);
      if (latest === null || latest < f.crashAt) return schedule(id, 250);
    }
    await reveal(id, seed);
  }

  /** How long to wait after a failed try: short, so a reveal stays well inside the 186 s before launches pause. */
  const backoff = (tries) => Math.min(5000, 500 * 2 ** Math.min(tries, 4));

  async function reveal(id, seed) {
    const f = state.flights[id];
    f.revealing = true;
    try {
      if (f.revealTx) {
        // a reveal already sent (before a restart, say): see how it went before anything else
        const r = await chain.adapter.rpc("eth_getTransactionReceipt", [f.revealTx]).catch(() => null);
        if (r && Number(r.status) === 1) return finish(id, "revealed");
        if (!r && clock() - (f.revealAt ?? 0) < 60_000) return void (f.nextTry = clock() + 2000);
        if (r) {
          f.reverted = (f.reverted ?? 0) + 1;
          log(`rocket keeper: reveal ${f.revealTx} of flight ${id} reverted; another goes out only if one passes against the latest block`);
        }
        delete f.revealTx;
      }
      if (await adapter.settled(id).catch(() => false)) return finish(id, "settled");
      // the check against the latest block: only a reveal that passes there is broadcast
      try {
        await chain.estimate(adapter.revealData(id, seed), "operator", "latest");
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        return refused(id, e);
      }
      const tx = await adapter.reveal(id, seed);
      Object.assign(f, { revealTx: tx, revealAt: clock() });
      save();
      const r = await chain.receipt(tx, { timeoutMs: 60_000 });
      if (Number(r.status) === 1) return finish(id, "revealed");
      f.reverted = (f.reverted ?? 0) + 1;
      delete f.revealTx;
      throw new Error(`reveal ${tx} reverted`);
    } catch (e) {
      f.tries = (f.tries ?? 0) + 1;
      f.nextTry = clock() + backoff(f.tries);
      if (f.tries === 1 || f.tries % 10 === 0) log(`rocket keeper: revealing flight ${id}: ${e.message} (try ${f.tries})`);
    } finally {
      f.revealing = false;
      save();
      if (!f.done) schedule(id);
    }
  }

  /** The chain refused a reveal in the check against the latest block: nothing was sent. */
  function refused(id, e) {
    const f = state.flights[id];
    const name = e.refusal?.name;
    if (name === "RhRocketNotOpen") return finish(id, "settled"); // revealed or claimed already
    if (name === "RhRocketStillFlying") return void (f.nextTry = clock() + 500); // the latest block is a moment short of the crash
    if (name === "RhRocketRevealClosed") return void (f.nextTry = 0); // past the deadline: the claim is next
    f.tries = (f.tries ?? 0) + 1;
    f.nextTry = clock() + backoff(f.tries);
    if (f.tries === 1 || f.tries % 10 === 0) log(`rocket keeper: the chain refuses the reveal of flight ${id}: ${e.message} (try ${f.tries})`);
  }

  /**
   * Past its deadline, unrevealed: rhRocketClaim(flightId) settles the flight in the player's favour, and lets
   * launches go on (they pause while it is overdue). Checked against the latest block first, like a reveal.
   */
  async function claim(id) {
    const f = state.flights[id];
    if (f.claiming) return;
    f.claiming = true;
    try {
      if (await adapter.settled(id).catch(() => false)) return finish(id, "settled");
      const check = () => chain.estimate(adapter.claimData(id), "operator", "latest");
      try {
        await check().catch(async (e) => {
          // RhRocketRevealPending: the latest block is not past the deadline yet; ask for one and look again
          if (e instanceof Refusal && e.refusal?.name === "RhRocketRevealPending" && (await nudge(f.deadline + 1))) return check();
          throw e;
        });
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        if (e.refusal?.name === "RhRocketNotOpen") return finish(id, "settled");
        return void (f.nextTry = clock() + 1000);
      }
      const tx = await adapter.claim(id);
      const r = await chain.receipt(tx, { timeoutMs: 60_000 });
      if (Number(r.status) !== 1) throw new Error(`claim ${tx} reverted`);
      log(`rocket keeper: flight ${id} passed its deadline unrevealed: claimed it for the player (${tx}), so launches go on`);
      return finish(id, "claimed");
    } catch (e) {
      f.tries = (f.tries ?? 0) + 1;
      f.nextTry = clock() + Math.min(30_000, 1000 * 2 ** Math.min(f.tries, 5));
      if (f.tries >= maxTries) {
        f.done = true;
        f.gaveUp = e.message;
        log(`rocket keeper: gave up claiming flight ${id}: ${e.message}`);
      }
    } finally {
      f.claiming = false;
      save();
      if (!f.done) schedule(id);
    }
  }

  /** A flight the keeper has no seed for (another keeper's, a lost store) that pauses launches: claimed once its deadline passes. */
  async function claimForeign(flight) {
    const check = () => chain.estimate(adapter.claimData(flight), "operator", "latest");
    try {
      await check().catch(async (e) => {
        if (e instanceof Refusal && e.refusal?.name === "RhRocketRevealPending" && (await nudge(Number(e.refusal.args?.deadline ?? 0) + 1))) return check();
        throw e;
      });
    } catch {
      return; // not claimable yet (or already settled)
    }
    const tx = await adapter.claim(flight).catch((e) => (log(`rocket keeper: claiming flight ${flight}: ${e.message}`), null));
    if (tx) log(`rocket keeper: claimed flight ${flight}, which held up every launch (${tx})`);
  }

  function finish(id, how) {
    const f = state.flights[id];
    Object.assign(f, { done: true, doneAt: clock(), how });
    if (state.seeds[f.hash]) state.seeds[f.hash].status = "revealed";
    clearTimeout(timers.get(id));
    timers.delete(id);
    save();
  }

  /** The indexer's handler. */
  async function onLog(log_, ev) {
    if (!ev) return;
    const launch = adapter.launchOf(ev);
    if (launch) {
      const s = state.seeds[launch.hash];
      if (!s || state.flights[launch.flight]) return; // not one of ours, or known already
      s.status = "used";
      const f = { hash: launch.hash, account: launch.account, launchedAt: launch.launchedAt, deadline: launch.deadline ?? null, launch, crashAt: null, cashedOut: false, done: false, tries: 0 };
      state.flights[launch.flight] = f;
      f.crashAt = await crashOf(launch.flight, f, s.seed);
      save();
      lastTopUp = 0; // one commitment fewer: check soon
      schedule(launch.flight);
      return;
    }
    const out = adapter.cashOutOf(ev);
    if (out && state.flights[out.flight] && !state.flights[out.flight].done) {
      state.flights[out.flight].cashedOut = true;
      save();
      schedule(out.flight); // at once
      return;
    }
    const end = adapter.settleOf(ev);
    if (end && state.flights[end.flight] && !state.flights[end.flight].done) finish(end.flight, "settled");
  }

  async function tick() {
    if (ticking) return ticking;
    lastTick = clock();
    ticking = (async () => {
      if (!(available = await adapter.available().catch(() => false))) return;
      // the health gate: launches pause while a reveal is overdue
      const b = await adapter.backlog?.().catch(() => null);
      if (b) {
        if (b.paused && !backlog?.paused) log(`rocket keeper: Rocket Run is PAUSED: flight ${b.oldestOpen} is overdue for its reveal (since ${b.overdueAt})`);
        backlog = { ...b, at: clock() };
        if (b.paused && b.oldestOpen !== "0") {
          const f = state.flights[b.oldestOpen];
          if (f && !f.done) (f.nextTry = 0), schedule(b.oldestOpen, 0);
          else if (!f) await claimForeign(b.oldestOpen);
        }
      }
      toppingUp ??= topUp().finally(() => (toppingUp = null));
      await toppingUp;
      for (const [id, f] of Object.entries(state.flights)) {
        if (!f.done && !f.revealing && !timers.has(id)) schedule(id);
        if (f.done && clock() - (f.doneAt ?? 0) > KEEP_DONE_MS) {
          delete state.seeds[f.hash];
          delete state.flights[id];
        }
      }
    })()
      .catch((e) => log(`rocket keeper: ${e.message}`))
      .finally(() => (ticking = null));
    return ticking;
  }

  function start() {
    stopped = false;
    for (const id of Object.keys(state.flights)) schedule(id);
    const run = async () => {
      await tick();
      if (!stopped) loop = setTimeout(run, tickMs);
    };
    loop = setTimeout(run, 10);
  }
  async function stop() {
    stopped = true;
    clearTimeout(loop);
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    await ticking?.catch(() => {});
  }
  /** The chain clock jumped (the practice chain's time machine): look at every flight again now. */
  function poke() {
    for (const [id, f] of Object.entries(state.flights)) if (!f.done) (f.nextTry = 0), schedule(id);
  }

  /**
   * What anyone may see: whether the keeper runs, the queue's depth (seeds by status, how
   * many flights wait for a reveal) and its health. Never a crash time, a seed, or a
   * per-flight anything (a reveal's timing follows from the crash).
   */
  function status() {
    const count = (st) => seeds(st).length;
    const flights = Object.values(state.flights);
    return {
      available,
      retired,
      running: !stopped,
      operator: chain.operator(),
      queue: { low, batch, ready: count("committed"), sending: count("sent") },
      seeds: { new: count("new"), sent: count("sent"), committed: count("committed"), used: count("used"), revealed: count("revealed"), unknown: count("unknown") },
      waiting: flights.filter((f) => !f.done).length,
      done: flights.filter((f) => f.done).length,
      gaveUp: flights.filter((f) => f.done && f.gaveUp).length,
      claimed: flights.filter((f) => f.done && f.how === "claimed").length,
      // the health gate (rhRocketBacklog): launches pause while a flight's reveal is overdue
      paused: backlog ? backlog.paused : null,
      backlog,
      lastTick,
    };
  }
  /**
   * For the loopback page (index.mjs serves it to local requests only): the flights waiting,
   * still without their crash times, tries or retry times, and why any were given up.
   */
  function details() {
    const flights = Object.entries(state.flights);
    return {
      ...status(),
      flights: flights
        .filter(([, f]) => !f.done)
        .map(([id, f]) => ({ flight: id, account: f.account, launchedAt: f.launchedAt, deadline: f.deadline, cashedOut: !!f.cashedOut, revealSent: !!f.revealTx })),
      gaveUpOn: flights.filter(([, f]) => f.done && f.gaveUp).map(([id, f]) => ({ flight: id, why: f.gaveUp, at: f.doneAt ?? null })),
    };
  }

  return { start, stop, tick, topUp, onLog, poke, status, details, due, file, state: () => state };
}
