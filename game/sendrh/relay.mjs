/**
 * SendRH server: the relay. A signed-in account's social taps (posts,
 * reactions, votes, follows, check-ins, joins) go on-chain as
 * rhRelay(account, call) from the operator, so they cost the player no pop-up.
 *
 *   POST /api/rh/relay {data}   ->  {hash, fn}
 *
 * In order:
 *   1. the session's account (a wallet without one must sign up first);
 *   2. the selector must be relayable, read from the chain (the owner's list;
 *      nothing that moves SEND or ETH is ever on it, and value is always 0) and
 *      never a diamond-only hook (glue NEVER_RELAY, refused whatever the list says), nor a call that carries a
 *      signature or links a wallet (signed.mjs SIGNED: rhLinkWallet, rhJoin, the vouches, the offers), and
 *      calldata that is not exactly the standard ABI encoding of its arguments (canonical.mjs) is refused, and
 *      the account must not have turned relaying off (rhAccount's relayOptIn: a
 *      wallet account may, with rhSetRelayOptIn; the answer is cached a moment and
 *      updated from RhRelayOptIn);
 *   3. the account's limits: the site's per-action buckets (glue RELAY_BUCKETS);
 *   4. the operator's floor (purse.mjs: what Rocket Run's reveals need stays; a Sendlings settle may spend under it,
 *      down to SETTLE_FLOOR, never the reveals' reserve);
 *   5. today's budgets, RESERVED before anything is awaited, in one transaction:
 *      the account's count and gas (RELAY_DAY_MAX, RELAY_DAY_GAS) and every
 *      account's together (purse RELAY_GLOBAL_DAY_*), each reserving its gas cap (RELAY_GAS_CAP, or glue
 *      relayGasCap's for the moves that may use more)
 *      of gas, so relays sent at once cannot all pass a check none of them has
 *      counted yet;
 *   6. eth_estimateGas of rhRelay(account, data) from the operator: a refusal comes
 *      back decoded (422, preflight: true) and is never broadcast; a call that needs
 *      more than that cap is refused too;
 *   7. the operator signs and sends it; the answer is the transaction hash.
 * The reservation is then settled to the estimate, or refunded when nothing was
 * broadcast (a send that failed in a way that may have reached the chain keeps it),
 * and once the receipt is in, to the gas it really used: a move that earns XP
 * estimates past 3M (LibSendPower's self-call must see EARN_GAS_NEEDED left before it
 * starts) and burns a fraction of that, so the day's budgets count what the operator
 * pays, not the allowance.
 */
import { NEVER_RELAY_SELECTORS, RELAY_BUCKETS, RELAY_DAY_GAS, RELAY_DAY_MAX, arg, isRelayable, relayData, relayGasCap, relayOptIn } from "./glue.mjs";
import { WORDS } from "./abi.mjs";
import { Refusal } from "./chain.mjs";
import { nonCanonical, nonCanonicalWords } from "./canonical.mjs";
import { SIGNED_SELECTORS } from "./signed.mjs";
import { HttpError, fail, now, utcDay } from "./util.mjs";

const RELAYABLE_TTL = 60_000;
const OPT_IN_TTL = 30_000;

/** Raised inside the reservation's transaction, so it rolls back. */
class Over extends Error {
  constructor(which) {
    super(which);
    this.which = which;
  }
}

export function createRelay({ db, chain, limit, purse, onSent = () => {}, clock = now, handleGuard = null, noteMove = null }) {
  const relayable = new Map(); // selector -> { at, ok }
  const optIn = new Map(); // account -> { at, on }: may the game server relay for it?

  async function accountRelays(account) {
    const hit = optIn.get(account);
    if (hit && clock() - hit.at < OPT_IN_TTL) return hit.on;
    const on = await relayOptIn(chain, account);
    if (optIn.size > 5000) optIn.clear();
    optIn.set(account, { at: clock(), on });
    return on;
  }
  /** The indexer's handler: an account turning relaying on or off is followed at once. */
  function onLog(l, ev) {
    if (ev?.name === "RhRelayOptIn") optIn.set(Number(arg(ev, "account")), { at: clock(), on: !!arg(ev, "on") });
  }

  async function selectorRelayable(selector) {
    const hit = relayable.get(selector);
    if (hit && clock() - hit.at < RELAYABLE_TTL) return hit.ok;
    const ok = await isRelayable(chain, selector);
    relayable.set(selector, { at: clock(), ok });
    return ok;
  }

  function usage(account) {
    return db.prepare("SELECT count, gas FROM relay_usage WHERE account = ? AND day = ?").get(account, utcDay(clock())) ?? { count: 0, gas: "0" };
  }

  const reserveAccount = db.prepare(
    "INSERT INTO relay_usage (account, day, count, gas) VALUES (?, ?, 1, ?) ON CONFLICT(account, day) DO UPDATE SET count = count + 1, gas = CAST(CAST(gas AS INTEGER) + CAST(excluded.gas AS INTEGER) AS TEXT) WHERE count < ? AND CAST(gas AS INTEGER) + CAST(excluded.gas AS INTEGER) <= ?",
  );
  const adjustAccount = db.prepare("UPDATE relay_usage SET count = MAX(0, count + ?), gas = CAST(MAX(0, CAST(gas AS INTEGER) + ?) AS TEXT) WHERE account = ? AND day = ?");

  /** Reserves one relay and `cap` of gas for `account` and for all accounts, atomically. */
  function reserve(account, cap) {
    const day = utcDay(clock());
    return db.tx(() => {
      if (Number(reserveAccount.run(account, day, cap.toString(), RELAY_DAY_MAX, RELAY_DAY_GAS.toString()).changes) !== 1) throw new Over("account");
      if (!purse.relayTake(cap).ok) throw new Over("global");
      return day;
    });
  }
  /** Replaces the reserved gas with what the relay used (an estimate), or gives the reservation back. */
  function settle(account, day, gas, cap) {
    db.tx(() => {
      adjustAccount.run(0, (gas - cap).toString(), account, day);
      db.prepare("UPDATE operator_usage SET gas = CAST(MAX(0, CAST(gas AS INTEGER) + ?) AS TEXT) WHERE what = 'relay' AND day = ?").run((gas - cap).toString(), day);
    });
    db.prepare("DELETE FROM relay_usage WHERE day < ?").run(utcDay(clock() - 8 * 86_400_000));
  }
  /** The receipt's gas, once it is in, replaces the estimate in today's budgets (best effort; the estimate stands otherwise). */
  function settleUsed(account, day, gas, hash) {
    chain
      .receipt(hash)
      .then((r) => {
        const used = r?.gasUsed === undefined || r?.gasUsed === null ? gas : BigInt(r.gasUsed);
        if (used >= gas) return;
        db.tx(() => {
          adjustAccount.run(0, (used - gas).toString(), account, day);
          db.prepare("UPDATE operator_usage SET gas = CAST(MAX(0, CAST(gas AS INTEGER) + ?) AS TEXT) WHERE what = 'relay' AND day = ?").run((used - gas).toString(), day);
        });
      })
      .catch(() => {}); // no receipt in time, or the store closed: the estimate stays counted
  }
  function refund(account, day, cap) {
    db.tx(() => {
      adjustAccount.run(-1, (-cap).toString(), account, day);
      purse.give("relay", day, 1, cap);
    });
  }

  /** Relays `data` for `account`. `who`: { ip, visitor } of the request (the name rule's limits on new names: H5). */
  async function relay(account, data, who = {}) {
    data = String(data ?? "").toLowerCase();
    if (!/^0x[0-9a-f]{8,}$/.test(data) || data.length % 2) fail(400, "data must be the calldata of one SendRH function");
    if (data.length > 2 + 2 * 16_384) fail(413, "that call is too large to relay");
    const selector = data.slice(0, 10);
    let fn = null;
    try {
      fn = chain.iface().getFunction(selector)?.name ?? null;
    } catch {}
    // a diamond-only hook is never relayed, even if the chain's list says so (glue NEVER_RELAY); nor the name clear, a
    // role read from its caller's own address (round 5)
    if (NEVER_RELAY_SELECTORS.has(selector)) {
      const sig = NEVER_RELAY_SELECTORS.get(selector);
      const role = sig.startsWith("rhAdminClearHandles(");
      fail(403, role ? `${fn ?? sig} is a moderator's, the owner's or the game operator's own move: it is never relayed` : `${fn ?? sig} is the diamond's own hook: it is never relayed`, { relayable: false, selector, diamondOnly: true });
    }
    // a call that carries a wallet's or an invite key's signature, or names a wallet to link (signed.mjs, R1): only ever
    // a wallet's own move (the chain's walletActor refuses it inside a relay too), never the operator's
    if (SIGNED_SELECTORS.has(selector)) {
      fail(403, `${SIGNED_SELECTORS.get(selector)} carries a wallet's own signature or links a wallet: it is never relayed, sign it with your own wallet`, { relayable: false, selector, signed: true });
    }
    if (!(await selectorRelayable(selector))) {
      fail(403, `${fn ?? selector} is not relayable: sign it with your own wallet`, { relayable: false, selector });
    }
    // round 4's canonical rule (canonical.mjs, the owner's decision (a) on T1/T7): the operator signs only calldata that
    // is exactly the standard encoding of a function the server's ABI has, so what the server reads from it (the name
    // rule below, the buckets) is what the chain runs
    const odd = nonCanonical(chain.iface(), data);
    if (odd) fail(400, nonCanonicalWords(odd), { nonCanonical: true, selector });
    // the public game's name rule (gate/sendrh-connect.mjs): a SendRH.com member's @handle is theirs
    // round 7 (H5): the account's opt-in and the relay's buckets first, so a relay that would be refused anyway never
    // costs a look-up of a new name
    if (!(await accountRelays(account))) fail(403, WORDS.RhRelayOptedOut({ account }), { relayOptIn: false, refusal: { name: "RhRelayOptedOut", args: { account: String(account) }, message: WORDS.RhRelayOptedOut({ account }) } });
    const [, bucket, max, windowMs] = RELAY_BUCKETS.find(([re]) => re.test(fn ?? "")) ?? RELAY_BUCKETS[RELAY_BUCKETS.length - 1];
    if (!limit(`relay:${bucket}:${account}`, max, windowMs)) fail(429, `slow down: at most ${max} of those per ${Math.round(windowMs / 60_000)} min`, { bucket });
    let checked = null; // the handle the name rule allowed before the move (noted with the move's hash: V5 of round 6)
    if (handleGuard && fn === "rhSetHandle") {
      let handle;
      try {
        handle = String(chain.iface().decodeFunctionData(fn, data)[0] ?? "");
      } catch {
        fail(400, "that rhSetHandle doesn't decode: the name can't be checked", { nonCanonical: true, selector }); // T7: fail closed
      }
      // the asker: the Send ID, the practice visitor of the request, and their network (each one's new names a minute)
      const why = await handleGuard(handle, { account }, { asker: { account, ...(who.visitor ? { visitor: who.visitor } : {}), ...(who.ip ? { ip: who.ip } : {}) } });
      if (why) fail(403, why, { handleReserved: true });
      checked = handle;
    }
    // under the floor only what must never wait goes (a Sendlings roll's settle, down to the reveals' reserve: purse.mjs)
    if (!(await purse.allows(fn))) fail(503, purse.first(fn) ? "the operator is low on test ETH: rolls wait to be settled until it is topped up" : "the operator is low on test ETH: relays are paused until it is topped up");

    // today's budgets: reserved now, before any other await, so concurrent relays see each other
    const cap = relayGasCap(fn);
    let day;
    try {
      day = reserve(account, cap);
    } catch (e) {
      if (!(e instanceof Over)) throw e;
      if (e.which === "account") fail(429, "you have used today's relays: sign further moves with your own wallet, or come back tomorrow (UTC)", { daily: true });
      fail(503, "the game server has relayed all it may today: sign your moves with your own wallet, or come back tomorrow (UTC)", { daily: true, global: true });
    }
    let maybeSent = false;
    try {
      const call = relayData(chain, account, data);
      // the preflight: a refusal is the answer, decoded, and nothing is broadcast
      const gas = await chain.estimate(call, "operator").catch((e) => {
        if (e instanceof Refusal) throw new Refusal(e.refusal, fn ?? selector);
        throw e;
      });
      if (gas > cap) fail(422, `${fn ?? selector} needs ${gas} gas, more than a relay may use (${cap}): sign it with your own wallet`, { gasCap: cap.toString() });
      maybeSent = true;
      const hash = await chain.sendData(call, "operator", fn ?? selector);
      noteMove?.(hash, { account, ...(who.visitor ? { visitor: who.visitor } : {}), ...(checked ? { handle: checked, verdict: "allowed" } : {}) });
      settle(account, day, gas, cap);
      settleUsed(account, day, gas, hash);
      onSent(hash);
      return { hash, fn, selector, gas: gas.toString() };
    } catch (e) {
      // nothing left this machine (a refusal, the floor, a check here): the reservation goes back;
      // a send that failed some other way may still land, so it stays counted at the cap
      if (!maybeSent || e instanceof HttpError) refund(account, day, cap);
      throw e;
    }
  }

  return { relay, usage, onLog, forget: () => (relayable.clear(), optIn.clear()) };
}
