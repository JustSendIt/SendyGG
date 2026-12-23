/**
 * The shared practice world's one owner: @send (game/PUBLIC.md, "The owner: @send").
 *
 * The server's key builds the world, so it starts as the diamond's owner. Here it takes the handle `send`
 * as a Send ID straight away (#1 on a fresh world), and the contracts keep that name, in any disguise,
 * for the owner's account alone (RhAccountsRules.isOwnerName). So nobody who plays is the owner: the first
 * visitor to forge is a practice account like any other.
 *
 * The person who runs this machine claims @send once, from their own browser on the public game, with a
 * one-time code that exists only here (<save>/owner/OWNER-CODE.txt, 0600; only its SHA-256 is kept after).
 * The claim links their practice account to @send as its primary wallet, makes it a moderator, hands it the
 * diamond (transferOwnership, then acceptOwnership from their account: the two-step ERC-173) and unlinks
 * the server's key, so @send is theirs alone; the key then holds a Send ID of its own, as every published
 * account does on the public game (game/published.mjs). The code file is then
 * deleted and a second claim refused. A reset builds a new world, with a new @send and a new code.
 *
 * Even the owner's browser can't replace the world's code or give the diamond away or up (MACHINE_ONLY_CALLS):
 * a stolen browser session must not be able to swap the contracts. Those happen on this machine.
 *
 * The server's key is the practice chain's accounts[0], from a published test mnemonic: anyone can sign as it. The
 * world's seed names it a moderator (lib/seeds/sendrh.ts), so once @send is someone's, that role is taken back:
 * the claim's last step revokes it, and a world claimed before that rule has it revoked once at the next start
 * (setUp), each time sent by the diamond's owner (@send's practice account), journaled like any move, and only
 * when the chain says the key still holds it.
 */
import { randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Interface, getAddress } from "ethers";
import { CAST_INDEXES, createPublished, publishedRecord } from "../published.mjs";
import { DAY, HOUR, HttpError, lc, now, privateDir, rateLimiter, sha256 } from "../sendrh/util.mjs";

export const OWNER_HANDLE = "send";
const RH_FLAG_ADULT = 1;
const RH_FLAG_TERMS = 2;
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L: read off a screen, typed on a phone

const IFACE = new Interface([
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
  "function renounceOwnership()",
  "function diamondCut((address facetAddress, uint8 action, bytes4[] functionSelectors)[] cut, address init, bytes data)",
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhAccountByHandle(string handle) view returns (uint256)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
  "function rhIsModerator(address who) view returns (bool)",
  "function rhLinkOffer(address wallet)",
  "function rhLinkAccept(uint256 account)",
  "function rhSetPrimary(address wallet)",
  "function rhUnlinkWallet(address wallet)",
  "function rhSetModerator(address moderator, bool allowed)",
  "function rhSetOperator(address operator, bool allowed)",
  "function rhSetRelayable(bytes4[] selectors, bool allowed)",
]);

/** Selectors a visitor's own move may never call on the diamond, even as its owner: [selector, what it does]. */
export const MACHINE_ONLY_CALLS = new Map([
  [IFACE.getFunction("diamondCut").selector, "replacing the world's code"],
  [IFACE.getFunction("transferOwnership").selector, "giving the world to someone else"],
  [IFACE.getFunction("renounceOwnership").selector, "giving the world up"],
  // an operator relays for every account, and the relayable list says which moves: a stolen owner's session must not
  // name one of its own (the private game and the testnet keep the ID Office's buttons)
  [IFACE.getFunction("rhSetOperator").selector, "naming who may act for every account"],
  [IFACE.getFunction("rhSetRelayable").selector, "changing which moves can be made for others"],
]);

/** While a published account's step waits on SendRH.com (U13), it is tried again this often (ms), page loads or not. */
export const PUBLISHED_RETRY_MS = 30_000;
/**
 * How long a cast member waits for its Send ID while SendRH.com can't be asked (ms): visitor moves wait with it (the
 * gate's WorldSetup), so after this the cast member joins with no @handle and gets it once SendRH.com answers.
 */
export const CAST_HANDLE_WAIT_MS = 10 * 60_000;

/** P3: how long the house record waits for the RhHouseSet logs to go quiet (ms), and the longest it waits from the first. */
export const HOUSE_SETTLE_MS = 250;
export const HOUSE_SETTLE_MAX_MS = 2_000;

/** The typed code as the hash reads it: capitals, letters and digits only. */
/** The claim's limits (claim below): an address's tries an hour, everyone's wrong codes a day, and what both say. */
export const CLAIM = { perHour: 5, wrongPerDay: 30, wait: "too many tries: wait a while before trying the owner code again" };
export const normalizeCode = (code) => String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A new code: 20 characters (about 99 bits) in groups of five. */
export function newCode() {
  let s = "";
  for (let i = 0; i < 20; i++) s += CODE_ABC[randomInt(CODE_ABC.length)];
  return s.match(/.{5}/g).join("-");
}

/**
 * @param o.practice     { rpc, accounts, serialized, sendTransaction, world, saveDir, saveId, recordPublished? } (server.mjs;
 *                       recordPublished(record) writes world.json `published`)
 * @param o.handleGuard  (handle) => why a SendRH.com member's name rule refuses it, or null; throws an error marked
 *                       `outage` when SendRH.com can't be asked (sendrh-connect.mjs handleGuard, outage "throw")
 * @param o.nameCheck    (handles) => { answers, missing, error } (sendrh-connect.mjs checkNames), or null: the cast's names
 *                       asked of SendRH.com in one batch, so a hanging sendrh.com holds a step for one timeout
 * @param o.retryMs      how often a step left waiting on SendRH.com is tried again (PUBLISHED_RETRY_MS)
 */
export function createOwner({ practice: P, clock = now, log = () => {}, handleGuard = async () => null, nameCheck = null, retryMs = PUBLISHED_RETRY_MS, castWaitMs = CAST_HANDLE_WAIT_MS, houseSettleMs = HOUSE_SETTLE_MS, houseSettleMaxMs = HOUSE_SETTLE_MAX_MS }) {
  const limit = rateLimiter(clock);
  let state = { sid: null, p: null };
  let retry = null; // the timer of a step left waiting on SendRH.com (U13)
  let healing = null; // the gate's self-heal in flight (round 6: one at a time)
  let healAgain = null; // the one after it, for callers that came while it ran

  const dir = () => privateDir(path.join(P.saveDir(), "owner"));
  const codeFile = () => path.join(dir(), "OWNER-CODE.txt");
  // V18 of round 5's check: when a cast member was first left waiting on SendRH.com, kept in the save (not in memory),
  // so a restart doesn't start the CAST_HANDLE_WAIT_MS wait over; gone once nothing waits (a new save has none)
  const waitFile = () => path.join(dir(), "cast-wait.json");
  const waitingSince = () => {
    try {
      const at = Number(JSON.parse(readFileSync(waitFile(), "utf8")).at);
      return Number.isFinite(at) ? at : null;
    } catch {
      return null;
    }
  };
  const setWaiting = (on) => {
    if (on && waitingSince() === null) writeFileSync(waitFile(), JSON.stringify({ at: clock() }) + "\n", { mode: 0o600 });
    if (!on) rmSync(waitFile(), { force: true });
  };
  const recordFile = () => path.join(dir(), "owner.json");
  const record = () => (existsSync(recordFile()) ? JSON.parse(readFileSync(recordFile(), "utf8")) : null);
  const writeRecord = (r) => (writeFileSync(recordFile(), JSON.stringify(r, null, 2) + "\n", { mode: 0o600 }), (walletAt = null));
  // the claimed owner's practice account (lower case), or null: read from the record at most once a minute
  let walletAt = null;
  function wallet() {
    const t = clock(), sid = P.saveId();
    if (walletAt && walletAt.sid === sid && t - walletAt.t < 60_000) return walletAt.v;
    let v = null;
    try {
      const r = record();
      v = r?.claimedAt && r.wallet ? lc(r.wallet) : null;
    } catch {}
    walletAt = { t, sid, v };
    return v;
  }

  async function diamond() {
    const w = await P.world();
    return w?.diamond ? w.diamond : null;
  }
  async function read(fn, args = []) {
    const out = await P.rpc("eth_call", [{ to: await diamond(), data: IFACE.encodeFunctionData(fn, args) }, "latest"]);
    return IFACE.decodeFunctionResult(fn, out)[0];
  }
  /** One step, journaled like every move: a preflight first, so a step that would revert is never mined. */
  async function mined(from, fn, args) {
    await minedTogether(from, [[fn, args]]);
  }
  /** Steps from one account in one turn of the queue (nothing else is mined between them), each preflighted. */
  async function minedTogether(from, steps) {
    const to = await diamond();
    await P.serialized(async () => {
      for (const [fn, args] of steps) {
        const call = { from: lc(from), to, data: IFACE.encodeFunctionData(fn, args) };
        const gas = BigInt(await P.rpc("eth_estimateGas", [call]));
        const hash = await P.sendTransaction({ ...call, gas: "0x" + ((gas * 13n) / 10n + 30_000n).toString(16) });
        const rc = await P.rpc("eth_getTransactionReceipt", [hash]);
        if (Number(BigInt(rc?.status ?? 0)) !== 1) throw new Error(`${fn} did not go through`);
      }
    });
  }
  const serverKey = () => lc(P.accounts()[0]);
  /** The server's key keeps no moderator role on a claimed world; `by` is the diamond's owner. True when it was revoked now. */
  async function revokeServerKey(by) {
    const key = serverKey();
    if (!(await read("rhIsModerator", [key]))) return false;
    await mined(by, "rhSetModerator", [key, false]);
    log("practice: the server's key (a published test key) is no longer a moderator; @send's owner revoked it");
    return true;
  }

  /** @send on this world, and the code to claim it while it is unclaimed. Runs once per save. */
  async function ensure() {
    if (!(await diamond())) return null;
    const sid = P.saveId();
    if (state.sid === sid) return state.p;
    state = { sid, p: setUp() };
    return state.p.catch((e) => {
      state = { sid: null, p: null };
      throw e;
    });
  }
  async function setUp() {
    let id = Number(await read("rhAccountByHandle", [OWNER_HANDLE]));
    const owner = lc(await read("owner"));
    if (!id && owner === serverKey()) {
      await mined(owner, "rhJoin", [OWNER_HANDLE, RH_FLAG_ADULT | RH_FLAG_TERMS, "0x"]);
      id = Number(await read("rhAccountByHandle", [OWNER_HANDLE]));
      log(`practice: @send is Send ID #${id}, kept for the owner`);
    }
    const r = record();
    // a claim that stopped after the diamond changed hands (only a claim with the code moves it to @send): finish it
    if (r && !r.claimedAt && id && owner !== serverKey() && Number(await read("rhAccountOf", [owner])) === id) await finish(r, id, owner);
    // a world claimed before the server's key lost its moderator role: revoked once, by the owner (a no-op after)
    else if (r?.claimedAt && owner !== serverKey()) await revokeServerKey(owner);
    if (!r && owner === serverKey()) {
      const code = newCode();
      writeFileSync(
        codeFile(),
        `The one-time owner code for this practice world (sendy.gg):\n\n    ${code}\n\n` +
          "On https://sendy.gg: Play practice, type the handle send, then enter this code.\n" +
          "Claim it from a practice account that has no Send ID yet. It works once, and this file is deleted when it is used.\n",
        { mode: 0o600 },
      );
      writeRecord({ hash: sha256(normalizeCode(code)), createdAt: clock(), sendId: id });
      log("practice: a one-time owner code is in the save's owner folder (OWNER-CODE.txt)");
    }
    // the practice chain's published accounts (game/published.mjs, the owner's decision 1(b)): on a world nobody has
    // claimed yet, each holds a Send ID of its own right after @send's (so @send stays #1 on a new world, the cast
    // following with their @handles), all in one turn of the queue, before any visitor can have a practice account
    // (POST /api/visitor waits for this setup), and the house's are marked. A claimed world built before the rule gets
    // them once from PRACTICE_UPGRADE (recorded in world.json), the server's key at the claim (finish); here only a cast
    // member the upgrade left waiting on SendRH.com (U13). Last, so a failure here (logged, tried again at the next page
    // load) never holds up @send or its code
    await publishedIds({ claimed: owner !== serverKey() });
    return { sendId: id };
  }

  /**
   * Every published account without a Send ID gets its own (the deployer only once @send is set up or claimed; at a
   * claimed world's start only the cast: the rest are the upgrade's step, or the gate's self-heal, below), the house's
   * are marked, a cast member with no @handle gets its own when it can (U13), and world.json `published` records it. A
   * cast member whose name can't be checked with SendRH.com now waits: a timer tries again (retryMs) until nothing waits,
   * page loads or not; after castWaitMs from the first wait (kept in the save, so a restart doesn't start it over: V18)
   * it joins with no @handle instead. Returns { joined, missing }: missing, the accounts still without a Send ID.
   */
  async function publishedIds({ claimed = false } = {}) {
    const since = waitingSince();
    const late = since !== null && clock() - since >= castWaitMs;
    const pub = createPublished({
      rpc: P.rpc,
      send: (tx) => P.sendTransaction(tx),
      diamond: await diamond(),
      accounts: P.accounts(),
      handles: true,
      handleGuard,
      nameCheck, // the cast's names in one ask of SendRH.com (the V18 side effect)
      noHandleOnOutage: late,
      only: claimed ? (i) => CAST_INDEXES.includes(i) : () => true,
      log: (m) => log(`practice: ${m}`),
    });
    const look = await pub.inspect();
    let out = { joined: [], skipped: [], marked: [] };
    if (look.todo.some((x) => !claimed || CAST_INDEXES.includes(x.index)) || look.unmarked.length) {
      const given = await pub.names(); // SendRH.com asked outside the queue
      out = await P.serialized(() => pub.run({ given }));
    }
    const fix = await pub.castHandles((f) => P.serialized(f));
    await recordHouse(pub);
    setWaiting(out.skipped.length > 0);
    if (out.skipped.length > 0 || fix.waiting.length > 0) later(claimed);
    const after = await pub.inspect();
    return { joined: out.joined, missing: after.todo.map((x) => x.index) };
  }

  /**
   * The gate's self-heal (round 6, the coordinator's decision 3, on V6, V9 and V29 of round 5's check): on ANY world,
   * claimed or not, every published account with no Send ID (a published wallet a Send ID unlinked; a save whose
   * published step never ran) takes one of its own now, through the queue, as published.mjs does: rhJoin("", 3, "0x")
   * from it (the cast with their @handles, U13's rules), then the house's are marked and world.json records it. The
   * gate calls it before it refuses a move (gate/published-guard.mjs) and when the log walker sees a published wallet
   * unlinked. One at a time; every caller waits for the same one. → { joined, missing } (missing: still without one:
   * a cast member waiting on SendRH.com, or a join the chain refused, logged).
   */
  function heal() {
    // one in flight may have read the chain before what this caller saw (the walker's heal of an older unlink): the
    // caller gets the next one, which starts after it (round 7: never a stale "nothing to do")
    if (healing) return (healAgain ??= healing.catch(() => {}).then(() => ((healAgain = null), heal())));
    healing = (async () => {
      if (!(await diamond())) return { joined: [], missing: ["(no world yet)"] };
      await ensure(); // @send first: a world nobody has set up gets everything from @send's setup
      const r = await publishedIds({ claimed: false });
      for (const x of r.joined) log(`practice: self-heal: published account #${x.index} (${x.address}) had no Send ID; it holds Send ID #${x.id} of its own now (no restart, no PRACTICE_UPGRADE)`);
      return r;
    })().finally(() => (healing = null));
    return healing;
  }

  /**
   * world.json `published` as the chain holds it now (server.mjs writes it; the page and the reconciler read it), the
   * owner's marks with it (V25: the chain's RhHouseSet events; without them, the record as before).
   */
  async function recordHouse(pub) {
    if (!P.recordPublished) return;
    const { list } = await pub.inspect();
    const marks = await pub.houseMarks().catch(() => null);
    await P.recordPublished(publishedRecord(list, new Date(clock()).toISOString(), marks));
  }
  /**
   * The owner marked or unmarked Send IDs (an RhHouseSet event, gate/index.mjs hears it): world.json `published` again,
   * so every page's lists follow the owner's lever at once (V25). Nothing is sent, and nothing is returned for the log
   * walker to wait on (P3, round 7: it awaited each record, so 64 marks were 64 records of about 42 reads in a row): the
   * record waits until the logs have been quiet for houseSettleMs (at most houseSettleMaxMs from the first), so a burst
   * records once; a change while it records records once more after it.
   */
  let recording = null;
  let again = false;
  let settle = null;
  let firstAt = 0;
  function houseChanged() {
    if (recording) return void (again = true);
    const now = Date.now();
    if (!settle) firstAt = now;
    else if (now - firstAt >= houseSettleMaxMs) return; // a long burst: the timer already set records it
    else clearTimeout(settle);
    settle = setTimeout(recordNow, houseSettleMs);
    settle.unref?.();
  }
  function recordNow() {
    settle = null;
    recording = (async () => {
      do {
        again = false;
        const to = await diamond();
        if (!to) return;
        await recordHouse(createPublished({ rpc: P.rpc, send: async () => { throw new Error("recording only"); }, diamond: to, accounts: P.accounts() }));
      } while (again);
    })()
      .catch((e) => log(`practice: world.json's house record waits for the next pass: ${e.message ?? e}`))
      .finally(() => (recording = null));
  }

  /** The step again in retryMs (once at a time; the timer never keeps the process alive). */
  function later(claimed) {
    if (retry) return;
    const sid = P.saveId();
    retry = setTimeout(async () => {
      retry = null;
      if (P.saveId() !== sid) return;
      try {
        await publishedIds({ claimed });
      } catch (e) {
        log(`practice: the published accounts' step will be tried again: ${e.message ?? e}`);
        later(claimed);
      }
    }, retryMs);
    retry.unref?.();
  }

  /**
   * The claim: `v` is the visitor's practice account, `code` what they typed, `ip` util.ipTag's tag; `local`: asked on
   * this machine itself (util.isLocal), which is never limited.
   *
   * The code is 20 letters of 31 (99 bits): no number of tries finds it, so the limits are there to keep the route
   * cheap and must never keep the owner out. An address has CLAIM.perHour tries an hour. The day's CLAIM.wrongPerDay
   * across everyone counts wrong codes only and is asked after the code is read: the right code is never refused for
   * what other people typed (before, six addresses' wrong tries used up everyone's day, the owner's included).
   */
  async function claim(v, code, ip, { local = false } = {}) {
    if (!v) throw new HttpError(400, "start a practice game first: the game makes you an account");
    if (!local && !limit(`claim:h:${ip}`, CLAIM.perHour, HOUR)) throw new HttpError(429, CLAIM.wait);
    const { sendId: id } = (await ensure()) ?? {};
    if (!id) throw new HttpError(503, "the practice world is still being built: try again in a minute");
    const r = record();
    if (r?.claimedAt) throw new HttpError(409, "@send is already claimed on this world");
    if (!r?.hash) throw new HttpError(409, "this world has no owner code");
    const want = Buffer.from(r.hash, "hex");
    const got = Buffer.from(sha256(normalizeCode(code)), "hex");
    if (!normalizeCode(code) || !timingSafeEqual(want, got)) {
      if (!local && !limit("claim:d", CLAIM.wrongPerDay, DAY)) throw new HttpError(429, CLAIM.wait);
      throw new HttpError(403, "That isn't the owner code.");
    }

    const wallet = getAddress(v.address);
    const mine = Number(await read("rhAccountOf", [wallet]));
    if (mine && mine !== id) throw new HttpError(409, "This practice account already has its own Send ID. Claim @send from a new one: open sendy.gg in a private window and claim it before making a Send ID.");
    // each step checks first, so a claim cut short carries on where it stopped
    const key = serverKey();
    if (!mine) {
      await mined(key, "rhLinkOffer", [wallet]);
      await mined(wallet, "rhLinkAccept", [id]);
    }
    const primary = lc((await read("rhAccount", [id])).primary);
    if (primary !== lc(wallet)) await mined(primary, "rhSetPrimary", [wallet]); // sent by the primary: the server's key
    if (!(await read("rhIsModerator", [wallet]))) await mined(await read("owner"), "rhSetModerator", [wallet, true]);
    if (lc(await read("owner")) !== lc(wallet)) {
      if (lc(await read("pendingOwner")) !== lc(wallet)) await mined(await read("owner"), "transferOwnership", [wallet]);
      await mined(wallet, "acceptOwnership", []);
    }
    await finish(r, id, wallet);
    return { sendId: id, handle: OWNER_HANDLE };
  }

  /** The claim's last step and its record: the server's key leaves @send for a Send ID of its own, the code file goes. */
  async function finish(r, id, wallet) {
    // sent by the server's key itself, @send's founding wallet: a wallet linked less than a day ago may not
    // unlink another (RhWalletTooNew, the site's guard against a hijacker locking the owner out). It is a published
    // test key, so in the same turn of the queue it takes a Send ID of its own: no visitor's move can ever find it
    // outside one and link it into theirs (game/published.mjs, the owner's decision 1(b))
    const key = serverKey();
    const pub = createPublished({ rpc: P.rpc, send: (tx) => P.sendTransaction(tx), diamond: await diamond(), accounts: P.accounts(), log: (m) => log(`practice: ${m}`) });
    // V14: the boards before the key's join (its 150 can push a player off a full one), put back after the mark
    const before = await pub.places();
    const keyId = Number(await read("rhAccountOf", [key]));
    if (keyId === id) await minedTogether(key, [["rhUnlinkWallet", [key]], ["rhJoin", ["", RH_FLAG_ADULT | RH_FLAG_TERMS, "0x"]]]);
    else if (!keyId) await mined(key, "rhJoin", ["", RH_FLAG_ADULT | RH_FLAG_TERMS, "0x"]); // a claim stopped between the two
    // the seed's moderator role for the server's key goes with it: its key is a published test key
    await revokeServerKey(lc(await read("owner")));
    // its new Send ID is the house's: marked by the new owner, and recorded (game/published.mjs)
    await P.serialized(() => pub.mark({ before }));
    await recordHouse(pub);
    writeRecord({ hash: r.hash, createdAt: r.createdAt, sendId: id, claimedAt: clock(), wallet: lc(wallet) });
    rmSync(codeFile(), { force: true });
    log(`practice: @send (Send ID #${id}) claimed by its owner's practice account`);
  }

  const stop = () => {
    if (retry) clearTimeout(retry);
    retry = null;
  };
  return {
    ensure,
    claim,
    /** A world whose @send nobody has claimed yet (an owner code waits): its owner may still make the practice account the claim needs. */
    open: () => {
      const r = record();
      return Boolean(r?.hash && !r.claimedAt);
    },
    wallet,
    houseChanged,
    heal,
    reset: () => {
      stop();
      state = { sid: null, p: null };
    },
    stop,
  };
}
