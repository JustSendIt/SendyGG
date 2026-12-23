/**
 * SendRH server: what the operator may spend, per chain. Every operator send goes
 * through rhChain.sendData, which asks `guard(fn)` first:
 *
 *   - Rocket Run's seed commits, reveals and claims come first: they go out whatever
 *     the balance (a flight nobody reveals pauses every launch until it is claimed,
 *     so the keeper must never be the one that runs dry).
 *   - The settles of the Sendlings group's rolls (a Toy Box, a Capsule Egg's crack, a
 *     Prize Draw), the keeper's (its passes, and on the practice chain its settles before
 *     each move, which ask `allows` through chain.allows) and a player's relayed one
 *     alike, go out under the
 *     floor too, but only down to SETTLE_FLOOR (half of it): one that waits past 256
 *     blocks lapses, and a lapsed roll costs its player (a box's one forced choice, an
 *     egg's lowest tier; game/meta/sendlings.mjs), yet the reserve below SETTLE_FLOOR
 *     is Rocket Run's reveals' alone, however many settles are due (R42, the owner's
 *     decision: "the settle exemption must not eat the Rocket Run reveal reserve").
 *     The first settle that spends under the floor logs a WARNING (once a UTC day) to
 *     top the operator up; under SETTLE_FLOOR they wait, and the keeper's lag alarm
 *     names why.
 *   - A nudge (the empty block the operator sends itself so the block a roll or a ghost's
 *     reveal waits for exists: rhChain.nudge) is spent like a settle (NUDGE_FN), both the
 *     keeper's and a player's POST /api/rh/nudge: under the floor down to SETTLE_FLOOR,
 *     never the reveals' reserve (T5/T10 of the a00ccec check, the owner's decision). Rocket
 *     Run's own keeper (keeper.mjs) nudges for its reveals at any balance, as it sends them.
 *     A player's nudges also have a daily budget per Send ID and one for everyone
 *     (NUDGE_ACCOUNT_DAY_MAX, NUDGE_GLOBAL_DAY_MAX; nudgeTake).
 *   - Everything else (relays, vouches, the duties, the public game's name clears) stops at
 *     OPERATOR_FLOOR, so the floor stays for the keeper.
 *
 * On top of the floor, two daily budgets per UTC day, kept in the store so a restart
 * does not reset them:
 *   - relays, all accounts together (count and gas), besides each account's own
 *     (relay.mjs); reserved before the send and settled or refunded after it;
 *   - duties (duties.mjs), a count, with a share per kind of chore so no one kind
 *     (an attacker's flood of calls to settle, say) can use up what the others need.
 */
import { NAMES } from "./glue.mjs";
import { fail, now, utcDay } from "./util.mjs";

/** The Sendlings group's settles: not held back by the floor, down to SETTLE_FLOOR (a late one lapses, at its player's cost). */
export const SETTLE_FNS = ["sendlingSettle", "workshopCrackSettle", "prizeDrawSettle"];
/** Below this balance only Rocket Run's commits, reveals and claims (and, down to SETTLE_FLOOR, the Sendlings' settles) go out. */
export const OPERATOR_FLOOR = { local: 10n ** 17n, testnet: BigInt(process.env.SEND_RH_OPERATOR_FLOOR_WEI ?? 2n * 10n ** 14n) };
/** Below this (half the floor) the settles wait too: what is left is kept for Rocket Run's reveals alone (R42). */
export const SETTLE_FLOOR = { local: OPERATOR_FLOOR.local / 2n, testnet: OPERATOR_FLOOR.testnet / 2n };
const env = (k, d) => (process.env[k] ? Number(process.env[k]) : d);
/** An env count kept within [lo, hi] (its default when unset or not a number). */
const bounded = (k, d, lo, hi) => {
  const n = env(k, d);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n))) : d;
};
/** The purse's name for a nudge: guarded like a settle (down to SETTLE_FLOOR). */
export const NUDGE_FN = "nudge";
/** Blocks one Send ID may ask for (POST /api/rh/nudge) a UTC day: SEND_RH_NUDGE_DAY_MAX, default 30, never above 500. */
export const NUDGE_ACCOUNT_DAY_MAX = bounded("SEND_RH_NUDGE_DAY_MAX", 30, 1, 500);
/** ...and every Send ID together: SEND_RH_NUDGE_GLOBAL_DAY_MAX on the testnet, default 500, never above 20,000. */
export const NUDGE_GLOBAL_DAY_MAX = { local: 5000, testnet: bounded("SEND_RH_NUDGE_GLOBAL_DAY_MAX", 500, 1, 20_000) };
/** Relays per UTC day, every account together (each account has its own cap too: glue RELAY_DAY_MAX). */
export const RELAY_GLOBAL_DAY_MAX = { local: 20_000, testnet: env("SEND_RH_RELAY_DAY_MAX", 3000) };
export const RELAY_GLOBAL_DAY_GAS = { local: 4_000_000_000n, testnet: BigInt(env("SEND_RH_RELAY_DAY_GAS", 600_000_000)) };
/**
 * The public practice world's name check (gate/handle-watch.mjs): its clear transactions per UTC day, each taking back
 * up to 16 SendRH.com members' names (SEND_RH_HANDLE_CLEAR_DAY_MAX, default 2,000, never above 20,000). A budget of its
 * own, so a flood of names never eats the duties' budget, and the journal's growth from it has a ceiling.
 */
export const HANDLE_CLEAR_DAY_MAX = bounded("SEND_RH_HANDLE_CLEAR_DAY_MAX", 2000, 1, 20_000);
/**
 * Round 6 (V1): the budget is a backstop only (each visitor's and network's own daily allowance comes first,
 * gate/handle-watch.mjs), and its last fifth is kept for clears of Send IDs not cleared earlier that day, so repeat
 * offenders can never use up what a first squat needs.
 */
export const HANDLE_CLEAR_RESERVE = Math.max(1, Math.floor(HANDLE_CLEAR_DAY_MAX / 5));
/** Operator sends the duties may make per UTC day, and each kind's share of them. */
export const DUTY_DAY_MAX = { local: 5000, testnet: env("SEND_RH_DUTY_DAY_MAX", 400) };
export const DUTY_SHARE = { calls: 0.4, recheck: 0.25, decay: 0.2 }; // the rest (deadlines, weeks, probation) keep at least 15 %

export function createPurse({ db, chain, clock = now, log = () => {} }) {
  db.exec("CREATE TABLE IF NOT EXISTS operator_usage (what TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, gas TEXT NOT NULL DEFAULT '0', PRIMARY KEY (what, day))");
  const net = chain.net;
  const floor = OPERATOR_FLOOR[net] ?? OPERATOR_FLOOR.testnet;
  const settleFloor = SETTLE_FLOOR[net] ?? SETTLE_FLOOR.testnet;
  let bal = { at: 0, wei: null };
  const rocket = new Set([...NAMES.rocketCommit, ...NAMES.rocketReveal, ...NAMES.rocketClaim]); // claims unpause launches
  const settles = new Set(SETTLE_FNS);
  const warned = new Map(); // what the log was told today: once a UTC day each

  async function balance() {
    if (bal.wei !== null && clock() - bal.at < 30_000) return bal.wei;
    const op = chain.operator();
    if (!op) fail(503, net === "testnet" ? "no SendRH operator key on this machine: run node game/tools/testnet-operator.mjs" : "no operator account on the practice chain");
    bal = { at: clock(), wei: await chain.balance(op) };
    return bal.wei;
  }
  /** Is the operator above its floor (so non-priority sends may go)? */
  async function aboveFloor() {
    return (await balance()) >= floor;
  }
  const once = (what, line) => {
    const day = utcDay(clock());
    if (warned.get(what) !== day) warned.set(what, day), log(line);
  };
  /** The lowest balance `fn` may still go out at: 0 for Rocket Run's, SETTLE_FLOOR for a settle or a nudge, else the floor. */
  const floorOf = (fn) => (rocket.has(fn) ? 0n : settles.has(fn) || fn === NUDGE_FN ? settleFloor : floor);
  /** Does `fn` go out under the floor at all (Rocket Run's, and a settle or a nudge down to SETTLE_FLOOR)? */
  const first = (fn) => rocket.has(fn) || settles.has(fn) || fn === NUDGE_FN;
  /** May `fn` go out now? Answers without throwing (the relay asks this before reserving its budgets). */
  async function allows(fn) {
    const min = floorOf(fn);
    if (min === 0n) return true;
    const wei = await balance();
    if (wei >= floor) return true;
    if (wei < min) return false;
    once("settles", `WARNING: SendRH: the operator is under its floor (${floor} wei, ${wei} left): the Sendlings' settles are spending it, down to ${settleFloor} wei (the rest is Rocket Run's reveals'); top the operator up`);
    return true;
  }
  /** Called by rhChain.sendData before every operator send: throws 503 when `fn` may not go out at this balance. */
  async function guard(fn) {
    if (await allows(fn)) return;
    if (settles.has(fn)) {
      once("settleFloor", `WARNING: SendRH: the operator is under half its floor (${settleFloor} wei): the Sendlings' settles wait too, so what is left stays for Rocket Run's reveals; top the operator up`);
      fail(503, "the operator is low on test ETH: rolls wait to be settled until it is topped up (what is left is kept for Rocket Run's reveals)");
    }
    once("floor", `SendRH: the operator is under its floor (${floor} wei): only Rocket Run's commits and reveals (and, down to ${settleFloor} wei, the Sendlings' settles) go out until it is topped up`);
    fail(503, "the operator is low on test ETH: only Rocket Run's reveals go out until it is topped up");
  }
  /** After a send: read the balance again next time. */
  const spent = () => (bal.at = 0);

  const day = () => utcDay(clock());
  const prune = () => db.prepare("DELETE FROM operator_usage WHERE day < ?").run(utcDay(clock() - 8 * 86_400_000));
  const bump = db.prepare(
    "INSERT INTO operator_usage (what, day, count, gas) VALUES (?, ?, 1, ?) ON CONFLICT(what, day) DO UPDATE SET count = count + 1, gas = CAST(CAST(gas AS INTEGER) + CAST(excluded.gas AS INTEGER) AS TEXT) WHERE count < ? AND CAST(gas AS INTEGER) + CAST(excluded.gas AS INTEGER) <= ?",
  );
  const unbump = db.prepare("UPDATE operator_usage SET count = MAX(0, count - ?), gas = CAST(MAX(0, CAST(gas AS INTEGER) - ?) AS TEXT) WHERE what = ? AND day = ?");
  const BIG = 1n << 62n;

  /**
   * Takes one unit (and `gas`) from budget `what` for today, atomically: false when it is used up.
   * Runs inside the caller's transaction when there is one.
   */
  function take(what, max, maxGas = BIG, gas = 0n) {
    return Number(bump.run(what, day(), gas.toString(), max, maxGas.toString()).changes) === 1;
  }
  function give(what, d, n = 1, gas = 0n) {
    unbump.run(n, gas.toString(), what, d);
  }
  function used(what) {
    return db.prepare("SELECT count, gas FROM operator_usage WHERE what = ? AND day = ?").get(what, day()) ?? { count: 0, gas: "0" };
  }

  /** One relay against today's global relay budget: { ok, day } (keep `day` to refund it). */
  function relayTake(gas) {
    const d = day();
    return { ok: take("relay", RELAY_GLOBAL_DAY_MAX[net] ?? RELAY_GLOBAL_DAY_MAX.testnet, RELAY_GLOBAL_DAY_GAS[net] ?? RELAY_GLOBAL_DAY_GAS.testnet, gas), day: d };
  }

  /**
   * One duty send of `kind` (calls, recheck, decay, or anything else) against today's duty budget,
   * both the total and the kind's share: false when either is used up. Atomic.
   */
  function duty(kind) {
    const max = DUTY_DAY_MAX[net] ?? DUTY_DAY_MAX.testnet;
    const share = DUTY_SHARE[kind];
    db.exec("BEGIN IMMEDIATE");
    try {
      const ok = take("duty", max) && (share === undefined || take(`duty:${kind}`, Math.max(1, Math.floor(max * share))));
      db.exec(ok ? "COMMIT" : "ROLLBACK"); // a used-up share gives the total's unit back
      if (ok) prune();
      return ok;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  /**
   * One clear transaction of the name check against today's budget: { ok, reserve, refund } (refund when nothing was
   * sent). Past HANDLE_CLEAR_DAY_MAX - HANDLE_CLEAR_RESERVE only a batch of `firstOnly` Send IDs (none cleared earlier
   * today) goes, from the reserve (`reserve: true`).
   */
  function clearTake({ firstOnly = false } = {}) {
    const d = day();
    let ok = take("handle-clear", HANDLE_CLEAR_DAY_MAX - HANDLE_CLEAR_RESERVE);
    let reserve = false;
    if (!ok && firstOnly) ok = reserve = take("handle-clear", HANDLE_CLEAR_DAY_MAX);
    if (ok) prune();
    return { ok, reserve, refund: () => give("handle-clear", d) };
  }

  /**
   * One player's nudge (POST /api/rh/nudge) against today's budgets, the Send ID's and everyone's, atomically:
   * { ok, which: "account"|"global"|null, refund } (refund gives both back when no block was made).
   */
  function nudgeTake(account) {
    const d = day();
    const each = `nudge:${account}`;
    db.exec("BEGIN IMMEDIATE");
    let which = null;
    try {
      if (!take("nudge", NUDGE_GLOBAL_DAY_MAX[net] ?? NUDGE_GLOBAL_DAY_MAX.testnet)) which = "global";
      else if (!take(each, NUDGE_ACCOUNT_DAY_MAX)) which = "account";
      db.exec(which ? "ROLLBACK" : "COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    if (!which) prune();
    return { ok: !which, which, refund: () => (give("nudge", d), give(each, d)) };
  }

  function status() {
    return {
      floor: floor.toString(),
      settleFloor: settleFloor.toString(),
      relays: used("relay"),
      duties: { ...used("duty"), max: DUTY_DAY_MAX[net] ?? DUTY_DAY_MAX.testnet },
      nudges: { ...used("nudge"), max: NUDGE_GLOBAL_DAY_MAX[net] ?? NUDGE_GLOBAL_DAY_MAX.testnet, perAccount: NUDGE_ACCOUNT_DAY_MAX },
      handleClears: { ...used("handle-clear"), max: HANDLE_CLEAR_DAY_MAX, reserve: HANDLE_CLEAR_RESERVE },
    };
  }

  return { guard, allows, first, spent, balance, aboveFloor, floor, settleFloor, relayTake, give, duty, nudgeTake, clearTake, used, status, prune };
}
