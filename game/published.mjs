/**
 * The practice chain's own accounts come from Hardhat's published test mnemonic (eth_accounts of the in-process
 * chain: the deployer #0, the cast #1-7, #8, the SendRH operator #9 and #10-19), so anyone can sign as any of them.
 * On a public practice world each holds a Send ID of its own (the owner's decision 1(b), round 4): a wallet in a Send
 * ID can't be linked into another one (RhWalletTaken, on-chain), so no path a visitor can take, a contract of theirs
 * forwarding the call included, puts a key anyone can sign with into their Send ID.
 *
 * One `rhJoin` from each account that has no Send ID yet, through the server's journaled send (a restart replays it),
 * each preflighted so a refusal is never mined, all in one turn of the server's queue:
 *   - a new public world gets it right after its build, from @send's setup (gate/owner.mjs, which first makes the
 *     server's key @send, Send ID #1), before any visitor can have a practice account; the cast take the @handles the
 *     game gives them (CAST_HANDLES, the client's own list in game/public/js/game/play/wall.js) when those are free
 *     and the SendRH.com name rule allows them, so the client's ensureCast finds them in and sends nothing;
 *   - a claimed world built before it (sendy.gg) gets it as a one-time upgrade step (game/upgrade.mjs, PRACTICE_UPGRADE,
 *     after the modules), recorded in the save's world.json (`published`), so update-live.sh's rehearsal runs exactly
 *     the step the live run will (a cast member that never joined takes its @handle there too; an unclaimed world also
 *     gets it from @send's setup, at the next start);
 *   - @send's claim (gate/owner.mjs) gives the server's key its own in the same turn of the queue that takes it out
 *     of @send.
 * The deployer is skipped while it still holds the diamond and @send isn't set up: @send's setup takes it then.
 * Every account that already has a Send ID is skipped, so the step is idempotent. This machine's own game (not
 * public) is left alone: its player plays as one of these accounts.
 *
 * Each step checks what the chain holds first, so it is idempotent and a run cut short carries on where it stopped.
 *
 * House Send IDs (round 5, the owner's decision on U14; game/public/js/house.js is the one list): a published account's
 * OWN Send ID (a wallet account whose only wallet, and primary, is that account; never the owner's @send) is the house's.
 * After the joins, in the same turn, the diamond's owner marks every house Send ID not yet marked
 * (RhPointsFacet.rhSetHouse): the points module takes it off the all-time board and the week's Biggest Sender board and
 * keeps it off, and a week's settle passes it over (no rung, no prize, the players below keep their order). The record
 * (world.json `published`) lists the house's Send IDs for the page's lists (the boards, the ID Office's newest, the
 * Frens Plaza's suggestions) and the handle reconciler (gate/handle-watch.mjs).
 *
 * Round 6: the joins pay each new Send ID 150 for the race before it can be marked, so on a full board they push every
 * player under 150 off this week's Biggest Sender board and the all-time top, and before the step the house's Send IDs
 * already kept players off them. After its marks, mark() moves every non-house Send ID with points that is off a board
 * its points give it a claim on (rhSettleDecay, from the owner, same turn: V14), so the places the marks free go to the
 * players; run() and gate/owner.mjs's claim read the boards first (places()) to check that nobody who held a place lost
 * it. A mark the owner took off on the Owner's desk (rhSetHouse(ids, false): the latest RhHouseSet of that Send ID is
 * false) is never put back (V25), and the record lists the owner's marks (houseOff, houseOn) so the page's lists follow
 * the chain.
 *
 * U12: a published account already inside a Send ID that isn't its own (linked into a visitor's before the rule) is
 * never recorded as done: inspect() names it (`notHouse`, with why), the upgrade's plan and run log a WARNING for it,
 * and the record keeps it under `notHouse`. Nothing unlinks it here, and since round 6 the gate refuses that Send ID's
 * own unlink of it (gate/published-guard.mjs; a contract of the Send ID's can still send one, and the gate's self-heal
 * then gives the freed wallet a Send ID of its own before the next move). It does not stop the step (the coordinator's
 * decision 3 of round 6): the account is in a Send ID, so the chain refuses to link it anywhere else.
 *
 * U13: a cast @handle is checked with SendRH.com's name rule (`handleGuard`). A member's name is left off (the Send ID
 * still comes, "Send ID #n"); a name taken on-chain gets the client's fallback, `<handle>_NNN` (ensureCast); but when
 * SendRH.com can't be asked (`handleGuard` throws an error marked `outage`), that cast member is skipped this turn
 * (`skipped`), never joined with no handle: gate/owner.mjs asks again (a timer, not only a page load). After
 * CAST_HANDLE_WAIT_MS of asking, the caller may pass `noHandleOnOutage` and it joins with none; castHandles() then gives
 * a cast member that holds no @handle its own once SendRH.com answers that it isn't a member's (the same fallback,
 * `<handle>_NNN`, when someone took the name first: V17 of round 5's check).
 *
 * What a Send ID changes for these accounts (test/published-accounts.ts proves it on a real world): rhJoin pays each
 * new Send ID `connect_wallet` (150 Send Power, once per wallet ever); the deployer's own ledger deposits
 * (lib/seeds/owner-funds.ts, when the owner isn't the deployer) earn `game.ledger.deposit` for its Send ID; others'
 * moves pay a house Send ID as they pay anyone (a follow's `be_followed`, a reaction's `react_get`, the cast's own NFT
 * loan offers' `game.nftLoan.lend`). Marked, none of it reaches a board or a prize. No operator transaction reads the
 * operator's own Send ID.
 */
import { Interface, Wallet, getAddress } from "ethers";
import { RH_FLAG_HOUSE, houseRecord, judgeHouse } from "./public/js/house.js";

const RH_FLAG_ADULT = 1;
const RH_FLAG_TERMS = 2;
/** The most Send IDs one rhSetHouse marks (RhPointsFacet RH_HOUSE_BATCH_MAX). */
const HOUSE_BATCH = 64;
/** The boards' sizes (LibRhPoints RH_TOP_ALL_TIME, RH_WEEK_WINNERS). */
const ALL_TIME_TOP = 20;
const WEEK_WINNERS = 10;
/** V14: the most rhSettleDecay moves one resync sends before it keeps to the boards' worth, highest points first. */
export const RESYNC_MAX = 60;

/** The cast's @handles (index 1-7): the game's own, as game/public/js/game/play/wall.js CAST_HANDLES gives them. */
export const CAST_HANDLES = ["", "Sendy", "Rugger", "PaperHands", "DiamondDave", "FarmerSend", "Merlina", "PepeTheHodler"];
/** The cast's indexes among the published accounts. */
export const CAST_INDEXES = [1, 2, 3, 4, 5, 6, 7];

const ACCOUNT_TUPLE = "tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn)";
const STANDING = "tuple(uint256 account, uint256 score, uint256 rank, uint256 level, uint256 boost100)";
const IFACE = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhSetHandle(string handle)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  `function rhAccount(uint256 id) view returns (${ACCOUNT_TUPLE})`,
  "function rhHandleStatus(string handle, uint256 asAccount) view returns (uint8)",
  "function rhSetHouse(uint256[] accounts, bool house)",
  "function facetAddress(bytes4 selector) view returns (address)",
  "function owner() view returns (address)",
  // the Send Power boards (V14): who holds a place, and the move that puts an account back on them
  "function rhRaceWeek() view returns (uint256 week, uint256 startsAt, uint256 endsAt)",
  `function rhBiggestSender(uint256 week) view returns (tuple(uint256 week, uint256 startsAt, uint256 endsAt, bool settled, uint256 settledAt, uint256 until, ${STANDING}[] standings, uint256 settleClosesAt))`,
  `function rhAllTimeTop() view returns (${STANDING}[])`,
  "function rhAccountCount() view returns (uint256)",
  "function rhPointsOf(uint256 account) view returns (uint256 points)",
  "function rhWeekScoreOf(uint256 week, uint256 account) view returns (uint256)",
  "function rhSettleDecay(uint256 account) returns (uint256 drained)",
  "event RhHouseSet(uint256 indexed account, bool house)",
  // S3: the invite gate, and the owner's admin codes for the published accounts' joins while it is on
  "function rhAccountsConfig() view returns (tuple(uint256 accounts, bool inviteGate, bool termsGate, bytes32 termsVersion, uint256 buyOutPerDay, uint256 buyOutPermanent, uint256 permanentHold, uint256 inviteGrant, uint256 adminCodes, uint256 adminCodeBatch, uint256 adminCodeMax, uint256 maxWallets, uint256 linkOfferTtl, bytes32 domainSeparator, address connectToken))",
  "function rhInviteAdminBatch(address[] codes)",
  "function rhInviteDigest(address redeemer) view returns (bytes32)",
]);
const SET_HOUSE = IFACE.getFunction("rhSetHouse").selector;
const CREATED = new Interface(["event RhAccountCreated(uint256 indexed account, uint8 kind, address indexed wallet, address indexed by)"]);
const CREATED_TOPIC = CREATED.getEvent("RhAccountCreated").topicHash;
/**
 * S2 of round 6's review: the wallet that founded Send ID `id` (its RhAccountCreated `wallet`; an email account's is
 * the zero address), lower case, or null when the chain's log can't be read. `cache` (a Map, the caller's: one world's)
 * keeps each answer, since a founder never changes.
 */
export async function founderOf(rpc, diamond, id, cache = null) {
  const key = `${lc(diamond)}:${Number(id)}`;
  if (cache?.has(key)) return cache.get(key);
  try {
    const logs = await rpc("eth_getLogs", [{ address: diamond, fromBlock: "0x0", toBlock: "latest", topics: [CREATED_TOPIC, "0x" + BigInt(id).toString(16).padStart(64, "0")] }]);
    if (!logs?.length) return null;
    const w = lc(CREATED.parseLog(logs[0]).args.wallet);
    if (cache) {
      if (cache.size > 10_000) cache.clear();
      cache.set(key, w);
    }
    return w;
  } catch {
    return null;
  }
}
const ZERO = "0x0000000000000000000000000000000000000000";
const lc = (a) => String(a).toLowerCase();
/** handleGuard threw this: SendRH.com couldn't be asked (an outage is never a verdict). */
const isOutage = (e) => Boolean(e?.outage);

/**
 * @param o.rpc              (method, params) => the practice chain
 * @param o.send             (tx) => hash: the server's journaled send (already inside its queue, or one that queues itself)
 * @param o.diamond          the world's diamond
 * @param o.accounts         the practice chain's published accounts, in eth_accounts order
 * @param o.handleGuard      (handle) => why it may not be used (a SendRH.com member's), or null; THROWS an error with
 *                           `outage: true` when SendRH.com can't be asked (sendrh-connect.mjs handleGuard, outage "throw")
 * @param o.nameCheck        (handles) => { answers, missing, error } (sendrh-connect.mjs checkNames), or null: the cast's
 *                           names asked in one batch before each is judged (handleGuard then reads the cached answers)
 * @param o.handles          give the cast their @handles (a fresh world, an upgrade): true
 * @param o.noHandleOnOutage join a cast member whose name can't be checked with none, instead of skipping it (owner.mjs,
 *                           after CAST_HANDLE_WAIT_MS of asking; castHandles() gives it its name later)
 * @param o.only             (index) => whether this step may join that account (default: all): owner.mjs's retry on a
 *                           claimed world joins only the cast
 * @param o.canSendAs        (address) => whether `send` can send as it (the diamond's owner, for the marks)
 * @param o.log              (line) => void
 */
export function createPublished({ rpc, send, diamond, accounts, handleGuard = async () => null, nameCheck = null, handles = false, noHandleOnOutage = false, only = () => true, canSendAs = () => true, log = () => {} }) {
  const ownJoins = new Map(); // published wallet -> the Send ID this step's own rhJoin gave it (S2's "recorded" half)
  const founded = new Map(); // founderOf's answers on this world
  const read = async (fn, args = []) => IFACE.decodeFunctionResult(fn, await rpc("eth_call", [{ to: diamond, data: IFACE.encodeFunctionData(fn, args) }, "latest"]))[0];
  const mined = async (tx, what) => {
    try {
      await rpc("eth_estimateGas", [tx]);
    } catch (e) {
      throw new Error(`${what} would be refused: ${e.message ?? e}`);
    }
    const hash = await send(tx);
    const rc = await rpc("eth_getTransactionReceipt", [hash]);
    if (Number(BigInt(rc?.status ?? 0)) !== 1) throw new Error(`${what} reverted (${hash})`);
    return hash;
  };

  /** Can this world mark house Send IDs (RhPointsFacet.rhSetHouse cut in)? */
  async function canMark() {
    const at = await read("facetAddress", [SET_HOUSE]).catch(() => ZERO);
    return lc(at) !== ZERO;
  }

  /**
   * Every published account, whether the deployer waits for @send, and what is left to do:
   *   list      [{ index, address, id, house, why?, warn?, marked, handle }] (id 0: none yet; house: its own Send ID)
   *   todo      the accounts to join (no Send ID yet; not the deployer while it waits for @send)
   *   notHouse  those inside a Send ID that isn't their own (U12): never recorded as done
   *   unmarked  house Send IDs not yet marked on-chain (rhSetHouse), when this world can mark them (`marks`)
   */
  async function inspect() {
    const list = [];
    for (const [index, a] of accounts.entries()) {
      const address = getAddress(a);
      const id = Number(await read("rhAccountOf", [a]));
      const x = { index, address, id, house: false, marked: false, handle: "" };
      if (id) {
        const acc = await read("rhAccount", [BigInt(id)]);
        // S2: the house's only if this wallet founded it (or this server's own join made it)
        Object.assign(x, judgeHouse(address, acc, { founder: await founderOf(rpc, diamond, id, founded), joined: ownJoins.get(lc(address)) === id }));
        x.marked = (Number(acc.flags) & RH_FLAG_HOUSE) !== 0;
        x.handle = String(acc.handle ?? "");
      }
      list.push(x);
    }
    const owner = lc(await read("owner"));
    // a new world whose @send isn't set up yet: the server's key holds the diamond and no Send ID; @send's setup takes it
    const waitsForSend = list[0] && !list[0].id && owner === lc(list[0].address);
    const todo = list.filter((x) => !x.id && !(x.index === 0 && waitsForSend));
    const notHouse = list.filter((x) => x.id && !x.house && x.warn);
    const marks = await canMark();
    const unmarked = marks ? [...new Set(list.filter((x) => x.house && !x.marked).map((x) => x.id))] : [];
    return { list, todo, waitsForSend, notHouse, unmarked, marks };
  }

  /** A cast @handle that is free on-chain: `h`, or the client's fallback `h_NNN` (ensureCast) when `h` is taken. */
  async function freeName(h) {
    if (Number(await read("rhHandleStatus", [h, 0n]).catch(() => 1)) === 0) return h;
    for (let n = 100; n < 120; n++) if (Number(await read("rhHandleStatus", [`${h}_${n}`, 0n]).catch(() => 1)) === 0) return `${h}_${n}`;
    return "";
  }

  /**
   * The @handle account `index` joins with: the cast's own when allowed (its fallback when taken on-chain), else none
   * ("Send ID #n"). Throws an `outage` error when SendRH.com can't be asked.
   */
  async function handleFor(index) {
    const h = handles ? (CAST_HANDLES[index] ?? "") : "";
    if (!h) return "";
    const name = await freeName(h);
    if (!name) return "";
    return (await handleGuard(name)) ? "" : name;
  }

  /**
   * The V18 side effect of round 6's review: the cast's names asked of SendRH.com in ONE batch (`nameCheck`: sendrh-
   * connect.mjs checkNames, { answers, missing, error }) before each is judged, so a hanging sendrh.com holds a step for
   * one request's timeout, not one per cast member. → { missing: Set of lower-case names it didn't answer, error }.
   */
  async function asked(list) {
    const want = list.filter(Boolean);
    if (!nameCheck || !want.length) return { missing: new Set(), error: null };
    try {
      const r = await nameCheck(want);
      return r ? { missing: new Set((r.missing ?? []).map((h) => String(h).toLowerCase())), error: r.error ?? null } : { missing: new Set(), error: null };
    } catch (e) {
      return { missing: new Set(want.map((h) => h.toLowerCase())), error: e };
    }
  }
  const outage = (name, error) => Object.assign(new Error(`SendRH.com can't be asked about @${name} now: ${String(error?.message ?? error ?? "no answer").slice(0, 160)}`), { outage: true });
  /** A name `asked` answered, judged by the name rule (from the answers just cached); an outage error when it didn't. */
  async function judged(name, batch) {
    if (batch.missing.has(name.toLowerCase())) throw outage(name, batch.error);
    return handleGuard(name);
  }

  /**
   * The @handles the accounts to do would join with, asked before the queue's turn (SendRH.com is never asked inside
   * it: a slow answer must hold no one's move), all of them in one batch: Map index -> handle, or an Error marked
   * `outage`.
   */
  async function names() {
    const out = new Map();
    const cands = [];
    for (const x of (await inspect()).todo) {
      if (!only(x.index)) continue;
      const h = handles ? (CAST_HANDLES[x.index] ?? "") : "";
      cands.push({ index: x.index, name: h ? await freeName(h) : "" });
    }
    const batch = await asked(cands.map((c) => c.name));
    for (const { index, name } of cands) {
      if (!name) {
        out.set(index, "");
        continue;
      }
      try {
        out.set(index, (await judged(name, batch)) ? "" : name);
      } catch (e) {
        if (!isOutage(e)) throw e;
        out.set(index, e);
      }
    }
    return out;
  }

  /**
   * Joins every account inspect() lists as to do (a cast member whose name can't be checked now is skipped), then marks
   * the house: { joined: [{ index, address, id, handle, tx }], skipped: [{ index, address, handle, why }], marked: [ids] }.
   * `given`: names() asked before the queue's turn; without it each name is asked here.
   */
  async function run({ given = null } = {}) {
    const before = await places(); // V14: the boards before any join can push a player off them
    const { todo } = await inspect();
    const joined = [];
    const skipped = [];
    const plan = [];
    for (const x of todo) {
      if (!only(x.index)) continue;
      let handle;
      try {
        handle = given?.has(x.index) ? given.get(x.index) : await handleFor(x.index);
        if (handle instanceof Error) throw handle;
      } catch (e) {
        if (!isOutage(e)) throw e;
        if (!noHandleOnOutage) {
          skipped.push({ index: x.index, address: x.address, handle: CAST_HANDLES[x.index] ?? "", why: String(e.message ?? e) });
          log(`published account #${x.index} (${x.address}) waits for its Send ID: its @${CAST_HANDLES[x.index]} can't be checked with SendRH.com now (${e.message ?? e}); asked again later`);
          continue;
        }
        handle = "";
        log(`published account #${x.index} (${x.address}) joins with no @handle: SendRH.com still can't be asked (${e.message ?? e}); it gets @${CAST_HANDLES[x.index]} once SendRH.com answers`);
      }
      plan.push({ x, handle });
    }
    // S3 of round 6's review: with the invite gate on, rhJoin with no invite is refused (RhNeedInvite), so the diamond's
    // owner adds one admin code per join in the same turn (rhInviteAdminBatch), each a key made here and used at once
    // for its RhInvite signature (the chain's own digest for that wallet), then forgotten
    const invites = await invitesFor(plan.map((p) => p.x));
    for (const { x, handle } of plan) {
      const tx = { from: lc(x.address), to: diamond, data: IFACE.encodeFunctionData("rhJoin", [handle, RH_FLAG_ADULT | RH_FLAG_TERMS, invites.get(x.index) ?? "0x"]) };
      const hash = await mined(tx, `a Send ID for published account #${x.index} (${x.address})`);
      const id = Number(await read("rhAccountOf", [x.address]));
      ownJoins.set(lc(x.address), id);
      joined.push({ index: x.index, address: x.address, id, handle, tx: hash });
      log(`published account #${x.index} (${x.address}) holds Send ID #${id}${handle ? ` (@${handle})` : ""}${invites.has(x.index) ? " (the invite gate is on: an admin code the owner added for it)" : ""}`);
    }
    const marked = await mark({ before });
    return { joined, skipped, marked };
  }

  /**
   * S3: while the invite gate is on, an admin code for each of `xs` (Map index -> its RhInvite signature), added by the
   * diamond's owner in one rhInviteAdminBatch; an empty Map while the gate is off (or nobody joins). A world whose owner
   * this server can't send for gets none: its joins are refused, and the gate's log says so.
   */
  async function invitesFor(xs) {
    const out = new Map();
    if (!xs.length) return out;
    const cfg = await read("rhAccountsConfig").catch(() => null);
    if (!cfg?.inviteGate) return out;
    const owner = lc(await read("owner"));
    if (!canSendAs(owner)) {
      log(`WARNING: the invite gate is on and the diamond's owner ${owner} isn't an account this server sends for: published account${xs.length === 1 ? "" : "s"} #${xs.map((x) => x.index).join(", #")} can't join until the owner adds admin codes or turns the gate off`);
      return out;
    }
    const keys = xs.map(() => Wallet.createRandom());
    await mined({ from: owner, to: diamond, data: IFACE.encodeFunctionData("rhInviteAdminBatch", [keys.map((k) => k.address)]) }, `the owner's admin code${xs.length === 1 ? "" : "s"} for published account${xs.length === 1 ? "" : "s"} #${xs.map((x) => x.index).join(", #")} (the invite gate is on)`);
    for (const [k, x] of xs.entries()) out.set(x.index, keys[k].signingKey.sign(await read("rhInviteDigest", [x.address])).serialized);
    log(`the invite gate is on: the diamond's owner added ${xs.length} admin code${xs.length === 1 ? "" : "s"} (rhInviteAdminBatch) for published account${xs.length === 1 ? "" : "s"} #${xs.map((x) => x.index).join(", #")}, each used at once by its join`);
    return out;
  }

  /**
   * The diamond's owner marks every house Send ID not marked yet (rhSetHouse), except one whose mark the owner took off
   * (V25: its latest RhHouseSet is false; the Owner's desk's unmark holds); returns the ids it marked. Then, in the same
   * turn, every player off a Send Power board its points give it a claim on is moved again (resync, V14). `before`:
   * places() read before the step's joins, checked afterwards (every player who held a place holds one again).
   */
  async function mark({ before = null } = {}) {
    const { unmarked: due, marks } = await inspect();
    if (!marks || !due.length) return [];
    const off = await unmarks();
    const unmarked = due.filter((id) => !off.includes(id));
    const kept = due.filter((id) => off.includes(id));
    if (kept.length) log(`house Send IDs #${kept.join(", #")} stay unmarked: the diamond's owner took their mark off (rhSetHouse(ids, false)), so the server leaves them on the boards`);
    if (!unmarked.length) return [];
    const owner = lc(await read("owner"));
    if (!canSendAs(owner)) {
      log(`WARNING: house Send IDs #${unmarked.join(", #")} aren't marked: the diamond's owner ${owner} isn't an account this server sends for; mark them from the owner's own wallet (rhSetHouse(ids, true))`);
      return [];
    }
    for (let i = 0; i < unmarked.length; i += HOUSE_BATCH) {
      const ids = unmarked.slice(i, i + HOUSE_BATCH);
      await mined({ from: owner, to: diamond, data: IFACE.encodeFunctionData("rhSetHouse", [ids.map(BigInt), true]) }, `marking house Send IDs #${ids.join(", #")}`);
    }
    log(`house Send IDs #${unmarked.join(", #")} marked (rhSetHouse): off the Send Power boards, never a Biggest Sender prize`);
    await resync(before, owner);
    return unmarked;
  }

  /**
   * The owner's marks as the chain's RhHouseSet events leave them: Map Send ID -> its latest mark (true: marked, false:
   * the owner took it off). Only the owner sends rhSetHouse, and the server only ever marks (true), so a latest false is
   * the owner's unmark on the Owner's desk (V25).
   */
  async function houseMarks() {
    const topic = IFACE.getEvent("RhHouseSet").topicHash;
    const logs = await rpc("eth_getLogs", [{ address: diamond, fromBlock: "0x0", toBlock: "latest", topics: [topic] }]);
    const out = new Map();
    for (const l of logs) {
      const { args } = IFACE.parseLog(l);
      out.set(Number(args.account), Boolean(args.house));
    }
    return out;
  }
  /** The Send IDs whose mark the owner took off ([] when the events can't be read: logged, and marked as before). */
  async function unmarks() {
    try {
      return [...(await houseMarks())].filter(([, m]) => !m).map(([id]) => id);
    } catch (e) {
      log(`WARNING: the owner's unmarks (RhHouseSet events) couldn't be read (${e.message ?? e}): every unmarked house Send ID is marked`);
      return [];
    }
  }

  /**
   * V14: who holds a place on the Send Power boards now: { week, now (this week's Biggest Sender), last (last week's,
   * while it waits to be settled), allTime } (Send IDs), or null (a world that can't mark the house, or boards that can't
   * be read: logged). Read before the joins: each join pays its new Send ID 150 for the race (connect_wallet), which
   * pushes any player under 150 off a full board before the mark takes the house's Send IDs off.
   */
  async function places() {
    if (!(await canMark())) return null;
    try {
      const week = await read("rhRaceWeek");
      const ids = (rows) => [...rows].map((s) => Number(s.account)).filter(Boolean);
      const now = await read("rhBiggestSender", [week]);
      const last = week > 0n ? await read("rhBiggestSender", [week - 1n]) : null;
      return { week: Number(week), now: ids(now.standings), last: last && !last.settled ? ids(last.standings) : [], allTime: ids(await read("rhAllTimeTop")) };
    } catch (e) {
      log(`WARNING: the Send Power boards couldn't be read (${e.message ?? e}): a player the published accounts' joins push off them comes back only at its next award`);
      return null;
    }
  }

  /**
   * V14 (round 6, the coordinator's decision): after the marks, every non-house Send ID with points this week or all-time
   * that is off a board its points give it a claim on is moved again with rhSettleDecay (open to anyone: LibRhPoints.sync
   * places it by its points), from `from`, in the same turn of the queue: the players the joins pushed off, and the ones
   * the house's Send IDs kept off before they were marked, so the places the marks free go to the players they were kept
   * from. One already on every board it has points for is in place and left alone. Over RESYNC_MAX moves: only the
   * boards' worth (the all-time top's 20 and this week's 10, highest points first), the rest logged: they come back at
   * their next award. Last week's board takes nobody back on-chain (sync places this week's), and the step takes only the
   * house's places on it. `before` (places() before the step, optional): checked afterwards. Returns the Send IDs moved;
   * a move that fails is logged, never fatal.
   */
  async function resync(before, from) {
    const now = await places();
    if (!now) return [];
    let cands = [];
    try {
      const count = Number(await read("rhAccountCount"));
      const week = BigInt(now.week);
      for (let id = 1; id <= count; id++) {
        const points = BigInt(await read("rhPointsOf", [BigInt(id)]));
        const ws = BigInt(await read("rhWeekScoreOf", [week, BigInt(id)]));
        const offAll = points > 0n && !now.allTime.includes(id);
        const offWeek = ws > 0n && !now.now.includes(id);
        if (!offAll && !offWeek) continue;
        if (Number((await read("rhAccount", [BigInt(id)])).flags) & RH_FLAG_HOUSE) continue; // the house's: off for good
        cands.push({ id, points, ws, offAll, offWeek });
      }
    } catch (e) {
      log(`WARNING: the Send Power boards' players couldn't be read after the marks (${e.message ?? e}): a player off a board comes back at its next award`);
      return [];
    }
    const desc = (k) => (p, q) => (q[k] > p[k] ? 1 : q[k] < p[k] ? -1 : p.id - q.id);
    if (cands.length > RESYNC_MAX) {
      const keep = new Set([...cands.filter((c) => c.offAll).sort(desc("points")).slice(0, ALL_TIME_TOP), ...cands.filter((c) => c.offWeek).sort(desc("ws")).slice(0, WEEK_WINNERS)].map((c) => c.id));
      const skipped = cands.filter((c) => !keep.has(c.id)).map((c) => c.id);
      cands = cands.filter((c) => keep.has(c.id));
      log(`Send Power boards: ${skipped.length} players off a board are left for their next award (more than ${RESYNC_MAX} moves: only the boards' worth, highest points first): Send IDs #${skipped.join(", #")}`);
    }
    const moved = [];
    for (const c of cands.sort(desc("points"))) {
      try {
        await mined({ from, to: diamond, data: IFACE.encodeFunctionData("rhSettleDecay", [BigInt(c.id)]) }, `moving Send ID #${c.id} on the Send Power boards`);
        moved.push(c.id);
      } catch (e) {
        log(`WARNING: Send ID #${c.id} is off a Send Power board its points give it a claim on and couldn't be moved (${e.message ?? e}): it comes back at its next award`);
      }
    }
    if (!moved.length) return moved;
    log(`Send Power boards: Send IDs #${moved.join(", #")} moved again after the house's marks (rhSettleDecay): every player is in its place, those the joins pushed off and those the house kept off`);
    const back = before ? await places() : null;
    const missing = back ? before.allTime.filter((id) => !back.allTime.includes(id)).concat(before.week === back.week ? before.now.filter((id) => !back.now.includes(id)) : []) : [];
    const lost = [];
    for (const id of new Set(missing)) if (!(Number((await read("rhAccount", [BigInt(id)])).flags) & RH_FLAG_HOUSE)) lost.push(id);
    if (lost.length) log(`WARNING: Send IDs #${lost.join(", #")} are still off a board they held before the published accounts' joins`);
    return moved;
  }

  /**
   * U13's repair: a cast member that holds a Send ID with no @handle gets its own (rhSetHandle, from its own wallet)
   * once SendRH.com answers that it isn't a member's: its name, or the client's fallback `<handle>_NNN` when someone took
   * the name first (V17). → { set: [{ index, id, handle }],
   * waiting: [index] } (waiting: SendRH.com couldn't be asked). SendRH.com is asked outside the queue; each send goes
   * through `serialized` (the server's queue), its name read again there first.
   */
  async function castHandles(serialized = (f) => f()) {
    const set = [];
    const waiting = [];
    if (!handles) return { set, waiting };
    // who needs a name: then their names asked in one batch (the V18 side effect), each judged after
    const due = [];
    for (const index of CAST_INDEXES) {
      const a = accounts[index];
      const h = CAST_HANDLES[index];
      if (!a || !h) continue;
      const id = Number(await read("rhAccountOf", [a]));
      if (!id) continue;
      const acc = await read("rhAccount", [BigInt(id)]);
      if (String(acc.handle ?? "") || !judgeHouse(a, acc, { founder: await founderOf(rpc, diamond, id, founded), joined: ownJoins.get(lc(a)) === id }).house) continue;
      // its own name, or (V17 of round 5's check) the client's fallback when someone took it first: <handle>_NNN
      const name = await freeName(h);
      if (name) due.push({ index, a, h, id, name });
    }
    const batch = await asked(due.map((d) => d.name));
    for (const { index, a, h, id, name } of due) {
      let why;
      try {
        why = await judged(name, batch);
      } catch (e) {
        if (!isOutage(e)) throw e;
        waiting.push(index);
        continue;
      }
      if (why) continue; // a SendRH.com member's: the cast keeps none
      const done = await serialized(async () => {
        if (String((await read("rhAccount", [BigInt(id)])).handle ?? "")) return false;
        if (Number(await read("rhHandleStatus", [name, BigInt(id)]).catch(() => 1)) !== 0) return false;
        await mined({ from: lc(a), to: diamond, data: IFACE.encodeFunctionData("rhSetHandle", [name]) }, `@${name} for cast member #${index} (Send ID #${id})`);
        return true;
      });
      if (!done) continue;
      set.push({ index, id, handle: name });
      log(`cast member #${index} (Send ID #${id}) held no @handle: it takes @${name} now that SendRH.com answers${name === h ? "" : ` (@${h} was taken)`}`);
    }
    return { set, waiting };
  }

  return { inspect, names, run, mark, castHandles, places, houseMarks, unmarks };
}

/**
 * The save's record of the step (world.json `published`): every published account's Send ID, the house's, and why not;
 * with `marks` (houseMarks()), the owner's unmarks and other marks too (house.js houseRecord, V25).
 */
export function publishedRecord(list, at, marks = null) {
  return houseRecord(list, at, marks);
}
