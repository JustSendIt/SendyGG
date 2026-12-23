/**
 * The practice world's @handles, judged after the fact (round 5: the owner's redesign of G2; round 6: V1-V5, C1; game/
 * PUBLIC.md "Handles a Send ID took"). It replaced round 4's per-move receipt check (after-move.mjs), which ran inside the
 * visitor's queue step, asked sendrh.com there, impersonated the Send ID's own wallets and paid their gas from the
 * operator.
 *
 * The rule is the one before a move (sendrh-connect.mjs handleGuard): a SendRH.com member's @handle is theirs. The
 * checks before a move read only the call a visitor sends; a name set anywhere else (a contract's constructor or
 * forwarder, a factory, a callback: G2) shows only in the chain's events. So:
 *
 *   1. game/sendrh/handles.mjs records every RhHandleSet the log walker reads, from every transaction, in block order
 *      (and, through its own walked-to mark, the ones a rollback's older server walked past: C3). It only writes a row:
 *      no network inside the walk, so the walker's cursor never waits on sendrh.com. Reading every transaction's events
 *      is also the backstop for any door into visitor code a check before the move misses (round 4's H1, a cast move
 *      into a look-alike pocket diamond, is closed at the cast guard now: gate/cast.mjs isPocket).
 *   2. The game notes every move it sends (noteMove): who it was for (the visitor, their network, the Send ID) and, when
 *      a handle was checked before it (the gate's own moves, the cast's join, the relay, the email sign-up, "Sign in
 *      with SendRH.com"), that handle and the verdict. A name the game accepted is never taken back later (V5, C1).
 *      The gate's own moves are also recorded from their receipts inside the move's queue turn (record(): round 7,
 *      H4), so the next move's turn counts their names; the walker reads the same logs later and changes nothing.
 *   3. Here, a pass every 5 s (every second while names are left due), outside the practice queue: the rows that are
 *      due (in their place in line: H1), each Send ID's name as the chain holds it now, then ONE question to
 *      sendrh.com for the ones left (checkNames, cached 10 minutes, under the game's own ceiling with a share kept for
 *      this check: sendrh-connect.mjs HANDLES_PER_MIN), ROWS_PER_PASS rows at a time until CLEARS_PER_PASS names are
 *      to be taken back or ROWS_PER_PASS_MAX rows were read (H4).
 *        - kept: no name now, the owner's @send, a name the game checked before the move that set it, in a window an
 *          older build walked a name a top-level rhJoin/rhSetHandle to the diamond set (or the operator's relay or
 *          vouch of one: H3), a name that isn't a member's, or the Send ID's own member's (the SendRH.com link of any
 *          practice account whose wallet is one of the Send ID's wallets: U8);
 *        - waits: no answer for that name (sendrh.com down, slow, a 429, an answer that isn't a handles answer, the
 *          ceiling reached). Only those wait; the others are judged (V5). Nothing is done and the row is asked again
 *          later (RETRY_MS, doubling to RETRY_MAX_MS). An outage never clears a name. Rows waiting longer than
 *          UNANSWERED_ALERT_MS: a WARNING and @send's bell;
 *        - logged loudly, not cleared: a house Send ID's (the one list, game/public/js/house.js: world.json
 *          `published.house`, a published account's own Send ID: the cast, the deployer, the operator; a world with no
 *          record yet counts any Send ID with a published wallet among its wallets) and a protected one's (the diamond's
 *          owner's or a moderator's: the contract skips those for the operator anyway). The owner decides those;
 *        - cleared: a positive "a member's" for a Send ID that isn't that member's. At most CLEARS_PER_PASS a pass, in
 *          one operator transaction, RhAccountsAdminFacet.rhAdminClearHandles(ids, keys), Send IDs not cleared earlier
 *          today first, then oldest first; within the global daily budget (purse.mjs HANDLE_CLEAR_DAY_MAX: a backstop
 *          that alerts the owner, its last fifth kept for first clears), sent through the SendRH chain's operator send
 *          (sendrh/chain.mjs): the purse's floor first (under OPERATOR_FLOOR it waits, the reserve stays Rocket Run's),
 *          then one step of the practice queue, journaled like every operator move. The keys are the names as read just
 *          before, so a clear never hits a name the Send ID picked since; whether an entry was cleared is read from the
 *          clear's own receipt (RhHandleSet(id, 0, 0)), and an entry it skipped (renamed since) is settled quietly
 *          (V3). The cleared Send ID's bell says why.
 *   4. Each clear is charged to the visitor whose move set the name (the game's note of that move, else the
 *      transaction's sender when it is a practice visitor) and to their network, when that visitor's moves founded the
 *      Send ID (H6; else to no one: the global budget only). Past the visitor's daily allowance (cfg.visitor.clearsPerDay,
 *      names still waiting counted too: H4), that visitor's further moves, and the cast's for them, wait; past the
 *      network's (clearsPerIpDay), only its visitors with a name taken back (or waiting) do, and no new practice account
 *      is made from it (H2); the owner and moderators never (refusal(), networkFull(): gate/index.mjs). A network is a
 *      day-keyed tag (util.ipTag), kept in memory only, never written down: a restart forgets the networks' counts,
 *      never the visitors' (V1).
 *   5. Replay and restarts: the clear is an ordinary journaled transaction, replayed block for block. A restart keeps
 *      the rows, the notes, the clears (rh.db) and the walker's cursor, so nothing is recorded twice; a row whose clear
 *      landed just before a stop finds no name (or the same key cleared) when it is read again, so nothing is cleared
 *      twice.
 *
 * Nothing here runs a visitor's code or sends anyone ETH: the only transaction is the operator's own, to the diamond.
 */
import { Interface, encodeBytes32String, id as topicOf, toBeHex, zeroPadValue } from "ethers";
import { houseOf } from "../public/js/house.js";
import { lc, utcDay } from "../sendrh/util.mjs";

/** The most names one pass takes away (one operator transaction; RH_CLEAR_BATCH_MAX on-chain is 32). */
export const CLEARS_PER_PASS = 16;
/** Rows one pass reads and asks sendrh.com about at a time (one request: sendrh-connect.mjs NAMES_PER_ASK)... */
export const ROWS_PER_PASS = 50;
/** ...going on to the next ROWS_PER_PASS until it has CLEARS_PER_PASS names to take back, or this many rows (H4). */
export const ROWS_PER_PASS_MAX = 500;
/** A visitor whose moves set more names than this still waiting for a judgement makes no more moves (H1). */
export const UNJUDGED_MAX = 200;
const HANDLE_IFACE = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite)",
  "function rhSetHandle(string handle)",
  "function rhRelay(uint256 account, bytes call)",
  "function rhVouch(string handle, uint32 flags, bytes invite, (address wallet, uint256 deadline, bytes signature) consent)",
  "function rhIsModerator(address who) view returns (bool)",
]);
/** A pass every so often (ms), and after an unanswered ask, the first retry and the longest wait. */
export const PASS_MS = 5_000;
/** ...or this soon when the last pass left names due (a flood): sendrh.com is asked at most once a second. */
export const BEHIND_MS = 1_000;
export const RETRY_MS = 30_000;
export const RETRY_MAX_MS = 10 * 60_000;
/** A row waiting this long for sendrh.com's answer: a WARNING, and @send's bell (V2 (e)). */
export const UNANSWERED_ALERT_MS = 15 * 60_000;
const CROWN = new Interface(["function owner() view returns (address)"]);
const CREATED_TOPIC = topicOf("RhAccountCreated(uint256,uint8,address,address)");
/** Whether a wallet is the diamond's owner or a moderator (never refused: H2) is read again after this long. */
const EXEMPT_MS = 60_000;
/** The contracts' owner-name folding (RhAccountsRules.isOwnerName): @send is the chain's own to keep. */
const ownerName = (h) => String(h).toLowerCase().replace(/[_.-]/g, "").replace(/0/g, "o").replace(/[1l]/g, "i").replace(/5/g, "s").replace(/3/g, "e").replace(/7/g, "t").replace(/4/g, "a") === "send";
/** A handle's on-chain key: its lower-case name, left-aligned in 32 bytes (RhAccountsRules.parseHandle). */
export const handleKey = (h) => encodeBytes32String(String(h).toLowerCase()).toLowerCase();
const ZERO_KEY = /^0x0*$/;
const IPS_KEPT = 20_000; // transactions whose network is remembered (memory only), the oldest first out

/**
 * @param o.net       () => the practice chain's SendRH half (sendrh/index.mjs createNet: chain, handles, bell, purse)
 * @param o.connect   gate/sendrh-connect.mjs (enabled, checkNames, ownNames)
 * @param o.practice  { accounts, world }: the practice chain's published accounts and the world's manifest (server.mjs)
 * @param o.visitors  () => gate/visitors.mjs (byAddress): a transaction's sender as a practice visitor
 * @param o.cfg       gate/config.mjs readConfig(): visitor.clearsPerDay, visitor.clearsPerIpDay
 */
export function createHandleWatch({ net, connect, practice: P, visitors = () => null, cfg = null, log = () => {}, clock = Date.now, passMs = PASS_MS, clearsPerPass = CLEARS_PER_PASS }) {
  let running = null;
  let timer = null;
  let stopped = true;
  let lastWarn = new Map(); // what the log was told: once an hour each
  const allowance = { visitor: cfg?.visitor?.clearsPerDay ?? 3, ip: cfg?.visitor?.clearsPerIpDay ?? 10 };
  const ips = new Map(); // transaction -> the network that sent it (a day-keyed tag; memory only)
  const ipClears = new Map(); // `${UTC day}|${network}` -> clears charged to it (memory only)
  const warnOnce = (what, line) => {
    const at = lastWarn.get(what);
    if (at !== undefined && clock() - at < 3_600_000) return;
    if (lastWarn.size > 1000) lastWarn = new Map();
    lastWarn.set(what, clock());
    log(line);
  };
  const backoff = (tries) => Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** Math.min(10, Number(tries) || 0));
  const handlesOf = () => {
    try {
      return net()?.handles ?? null;
    } catch {
      return null; // the half is closed (a reset moves the save)
    }
  };

  /** The owner told: a line in the log (once an hour) and @send's bell (once a UTC day for each `what`). */
  async function alarm(n, what, line, text) {
    warnOnce(`alarm:${what}`, line);
    try {
      const send = Number(await n.chain.view("rhAccountByHandle", ["send"]));
      if (send) n.bell?.notify(send, { kind: "alert", icon: "🚨", text, src: `handles:${what}:${utcDay(clock())}` });
    } catch {}
  }

  /** A transaction as the chain has it ({ from, to, input }), or null. */
  const txOf = async (c, tx) => {
    try {
      return tx ? await c.adapter.rpc("eth_getTransactionByHash", [tx]) : null;
    } catch {
      return null;
    }
  };
  /** The practice visitor that sent transaction `tx`, or null. */
  const senderOf = async (c, tx) => {
    const t = await txOf(c, tx);
    return t?.from ? (visitors()?.byAddress(t.from)?.id ?? null) : null;
  };

  /**
   * Who a row's clear is charged to (round 7, H6): the mover (the game's note of the move that set the name, else its
   * sender when that is a practice visitor) only when the mover also founded the Send ID (its RhAccountCreated came from
   * a move of theirs: their own join, a factory of theirs). A name a third party's code set on someone else's Send ID
   * during the mover's move (a token's callback) is charged to no one: the global budget only, and the log says so.
   */
  async function chargeOf(c, W, r, note) {
    const mover = note?.visitor ? Number(note.visitor) : await senderOf(c, r.tx);
    const founder = await founderOf(c, W, r.account);
    const ip = r.tx ? (ips.get(lc(r.tx)) ?? null) : null;
    if (mover && founder !== null && Number(founder) === mover) return { visitor: mover, ip, mover };
    return { visitor: null, ip: null, mover };
  }

  /** The practice visitor whose move founded Send ID `account`, or null (kept in the store once known). */
  async function founderOf(c, W, account) {
    let f = W.founderOf(account);
    if (!f) {
      // founded before this build kept founders: its RhAccountCreated, read once from the chain
      try {
        const logs = await c.logs(0, await c.blockNumber(), [CREATED_TOPIC, zeroPadValue(toBeHex(BigInt(account)), 32)]);
        if (logs[0]?.transactionHash) W.addFounder(account, logs[0].transactionHash), (f = W.founderOf(account));
      } catch {}
    }
    if (!f) return null;
    if (f.visitor !== null && f.visitor !== undefined) return Number(f.visitor);
    const v = W.moveOf(f.tx)?.visitor ?? (await senderOf(c, f.tx));
    if (v === null || v === undefined) return null;
    W.setFounder(account, v);
    return Number(v);
  }

  /**
   * Round 7, H3/H7: a name read again for a window an older build walked (a late row with no note of this build's) that
   * a top-level rhJoin or rhSetHandle to the diamond set, or the operator's relay or vouch of one, with this very key:
   * the older build's own name rule read that call before the move, so it counts as checked before the move.
   */
  async function topLevelChecked(c, r, diamond) {
    const t = await txOf(c, r.tx);
    if (!t?.to || lc(t.to) !== lc(diamond)) return false;
    let p = null;
    try {
      p = HANDLE_IFACE.parseTransaction({ data: t.input ?? t.data });
    } catch {}
    if (!p) return false;
    const operator = lc(c.operator?.() ?? "");
    if (p.name === "rhJoin" || p.name === "rhSetHandle") return handleKey(String(p.args[0])) === r.key;
    if (p.name === "rhVouch" && lc(t.from) === operator) return handleKey(String(p.args[0])) === r.key;
    if (p.name === "rhRelay" && lc(t.from) === operator && BigInt(p.args[0]) === BigInt(r.account)) {
      try {
        const inner = HANDLE_IFACE.parseTransaction({ data: p.args[1] });
        return inner?.name === "rhSetHandle" && handleKey(String(inner.args[0])) === r.key;
      } catch {
        return false;
      }
    }
    return false;
  }

  /** One pass: what it did, by outcome ({ seen, kept, checked, own, cleared, waiting, house, protected, renamed, ... }). */
  async function tick() {
    const n = net();
    const W = n?.handles;
    const out = { seen: 0 };
    const bump = (k) => (out[k] = (out[k] ?? 0) + 1);
    if (!W) return out;
    const rows = W.due(clock(), ROWS_PER_PASS_MAX);
    if (!rows.length) return out;
    if (!connect.enabled()) {
      // no name rule on this game (Sign in with SendRH.com isn't set up): every name stands, as it did before the move
      for (const r of rows) W.settle(r, "kept: no name rule"), bump("kept");
      out.seen = rows.length;
      out.behind = rows.length >= ROWS_PER_PASS_MAX;
      return out;
    }
    const c = n.chain;
    // the house's Send IDs: the one list (world.json `published.house`); before it is recorded, a published wallet inside
    const H = houseOf(await Promise.resolve(P.world?.()).catch(() => null));
    const published = new Set(P.accounts().map(lc));
    const houseWallets = (account, wallets) => {
      const mine = wallets.filter((w) => published.has(w));
      if (!H.recorded) return mine;
      return H.house.has(Number(account)) ? (mine.length ? mine : wallets) : [];
    };
    const owner = lc(await c.diamond().then((to) => c.adapter.rpc("eth_call", [{ to, data: CROWN.encodeFunctionData("owner") }, "latest"])).then((r) => CROWN.decodeFunctionResult("owner", r)[0]).catch(() => ""));
    const diamond = await c.diamond().catch(() => "");
    const clear = [];
    let error = null;
    // rows in their place in line, ROWS_PER_PASS at a time (one ask each), until there are CLEARS_PER_PASS names to take
    // back or ROWS_PER_PASS_MAX rows were read (H4)
    for (let i = 0; i < rows.length && clear.length < clearsPerPass; i += ROWS_PER_PASS) {
      const chunk = rows.slice(i, i + ROWS_PER_PASS);
      out.seen += chunk.length;
      // 1. what each Send ID holds now (reads only)
      const cands = [];
      for (const r of chunk) {
        const a = await c.view("rhAccount", [BigInt(r.account)]);
        const handle = String(a.handle ?? "");
        if (!handle) {
          W.settle(r, "kept: no name now"), bump("kept");
          continue;
        }
        if (ownerName(handle)) {
          W.settle(r, "kept: the owner's name"), bump("kept");
          continue;
        }
        const key = handleKey(handle);
        // the game checked this very name before the move that set it (V5): never taken back later, nothing asked
        const note = W.moveOf(r.tx);
        if (note?.verdict && note.key === key && r.key === key) {
          W.settle(r, "kept: checked before the move"), bump("checked");
          continue;
        }
        // a window an older build walked: a top-level call its own name rule read (H3/H7), kept and charged to no one
        if (!note && r.late && r.key === key && (await topLevelChecked(c, r, diamond))) {
          W.settle(r, "kept: checked before the move (an older build's)"), bump("checked");
          continue;
        }
        const wallets = [...(a.wallets ?? [])].map(lc);
        if ((await connect.ownNames({ account: r.account })).has(handle.toLowerCase())) {
          W.settle(r, "kept: the member's own"), bump("own");
          continue;
        }
        cands.push({ r, handle, key, note, wallets, house: houseWallets(r.account, wallets) });
      }
      if (!cands.length) continue;
      // 2. one question to sendrh.com for the rest; a name with no answer waits, the others are judged now (V5)
      const got = await connect.checkNames(cands.map((x) => x.handle));
      const { answers, missing } = got;
      if (got.error) error = got.error;
      if (missing.length) warnOnce("ask", `practice: ${missing.length} name(s) set on the chain wait to be checked with SendRH.com: it didn't answer (${String(got.error?.message ?? got.error ?? "no answer").slice(0, 120)}); asking again later, nothing cleared meanwhile`);
      // 3. the verdicts
      for (const x of cands) {
        const taken = answers.get(x.handle.toLowerCase());
        if (taken === false) {
          W.settle(x.r, "kept: not a member's"), bump("kept");
          continue;
        }
        if (taken !== true) {
          W.retry(x.r, clock() + backoff(x.r.tries), String(got.error?.message ?? "no answer for that name"), { since: clock() }), bump("waiting");
          continue;
        }
        if (x.house.length) {
          log(`WARNING: practice: house Send ID #${x.r.account} (published wallet ${x.house.join(", ")}) holds @${x.handle}, a SendRH.com member's name: not cleared automatically, the owner decides (RhAccountsAdminFacet.rhAdminClearHandles)`);
          W.settle(x.r, "house: a member's name, the owner decides"), bump("house");
          continue;
        }
        const moderator = await Promise.all(x.wallets.map((w) => c.view("rhIsModerator", [w]).catch(() => false)));
        if (x.wallets.includes(owner) || moderator.some(Boolean)) {
          log(`WARNING: practice: Send ID #${x.r.account} holds @${x.handle}, a SendRH.com member's name, and is the owner's or a moderator's: not cleared automatically, the owner decides`);
          W.settle(x.r, "protected: a member's name, the owner decides"), bump("protected");
          continue;
        }
        x.first = !W.clearedToday(x.r.account);
        clear.push(x);
      }
      if (got.error && !answers.size) break; // sendrh.com answered nothing: the rest wait for the next pass, unasked
    }
    if (rows.length > out.seen || rows.length >= ROWS_PER_PASS_MAX) out.behind = true; // rows left for the next pass
    // rows waiting long for an answer: the owner is told (V2 (e))
    const since = W.oldestUnanswered();
    if (since !== null && clock() - since > UNANSWERED_ALERT_MS) {
      const mins = Math.round((clock() - since) / 60_000);
      await alarm(n, "unanswered", `WARNING: practice: names set on the chain have waited ${mins} minutes for SendRH.com's answer (it is down, or something uses up the game's handle checks); none is cleared meanwhile`, `Names on the practice world have waited ${mins} minutes for SendRH.com to say whether they are members' @handles: nothing is taken back meanwhile. Check SendRH.com and the game server's log.`);
    }
    // 4. the clears: Send IDs not cleared earlier today first, then oldest first; one operator transaction, at most
    // clearsPerPass, within the global budget (a backstop; its reserve is the first clears'); the rest next pass
    const order = [...clear.filter((x) => x.first), ...clear.filter((x) => !x.first)];
    if (!order.length) return out;
    let batch = order.slice(0, clearsPerPass);
    let budget = n.purse?.clearTake?.({ firstOnly: batch.every((x) => x.first) }) ?? { ok: true, refund: () => {} };
    if (!budget.ok && order[0].first && !batch.every((x) => x.first)) {
      batch = order.filter((x) => x.first).slice(0, clearsPerPass);
      budget = n.purse.clearTake({ firstOnly: true });
    }
    if (order.length > batch.length) out.later = order.length - batch.length;
    if (!budget.ok) {
      for (const x of order) W.retry(x.r, clock() + RETRY_MAX_MS, "today's budget of name clears is used up"), bump("waiting");
      await alarm(n, "budget", `ERROR: practice: today's whole budget of name clears is used up (SEND_RH_HANDLE_CLEAR_DAY_MAX); ${order.length} SendRH.com member's name(s) wait for tomorrow (UTC)`, `Today's whole budget of @handle clears on the practice world is used up: ${order.length} SendRH.com members' names wait for tomorrow (UTC). Someone may be flooding the game: check the game server's log.`);
      return out;
    }
    if (budget.reserve) await alarm(n, "reserve", `ERROR: practice: the general part of today's budget of name clears is used up; only Send IDs not cleared earlier today are cleared now (from the reserve)`, `Most of today's budget of @handle clears on the practice world is used up: only Send IDs not cleared earlier today are cleared now. Someone may be flooding the game: check the game server's log.`);
    let hash;
    try {
      hash = await c.send("rhAdminClearHandles", [batch.map((x) => BigInt(x.r.account)), batch.map((x) => x.key)], "operator");
    } catch (e) {
      budget.refund();
      for (const x of batch) W.retry(x.r, clock() + backoff(x.r.tries), e.message ?? e), bump("waiting");
      warnOnce("clear", `WARNING: practice: ${batch.length} SendRH.com member's name(s) couldn't be taken back yet (${String(e.message ?? e).slice(0, 160)}); trying again later`);
      return out;
    }
    // which entries the contract cleared: its receipt's RhHandleSet(id, 0, 0), entry by entry (V3)
    const cleared = new Set();
    try {
      for (const { ev } of c.eventsOf(await c.receipt(hash))) if (ev.name === "RhHandleSet" && ZERO_KEY.test(String(ev.args.key))) cleared.add(Number(ev.args.account));
    } catch {}
    for (const x of batch) {
      if (!cleared.has(Number(x.r.account))) {
        const now = String((await c.view("rhAccount", [BigInt(x.r.account)]).catch(() => ({ handle: "" }))).handle ?? "");
        if (now && handleKey(now) === x.key) W.retry(x.r, clock() + backoff(x.r.tries), "still held after the clear"), bump("waiting"); // skipped: read again next pass
        else W.settle(x.r, "kept: renamed before the clear"), bump("renamed"); // the contract skipped it: a newer row judges the new name
        continue;
      }
      W.settle(x.r, `cleared in ${hash}`), bump("cleared");
      const who = await chargeOf(c, W, x.r, x.note);
      W.noteClear({ tx: hash, account: x.r.account, visitor: who.visitor });
      if (!who.visitor) log(`practice: the clear of @${x.handle} from Send ID #${x.r.account} is charged to no visitor (global budget only): ${who.mover ? `visitor #${who.mover}'s move set it, on a Send ID their moves didn't found` : "no visitor's move is known to have set it"}`);
      if (who.ip) {
        const today = utcDay(clock());
        const k = `${today}|${who.ip}`;
        if (!ipClears.has(k)) for (const old of ipClears.keys()) if (!old.startsWith(`${today}|`)) ipClears.delete(old); // yesterday's networks are gone
        ipClears.set(k, (ipClears.get(k) ?? 0) + 1);
      }
      log(`practice: cleared @${x.handle} from Send ID #${x.r.account}: a SendRH.com member's name (set in ${x.r.tx ?? `block ${x.r.block}`}${who.visitor ? ` by visitor #${who.visitor}` : ""}; taken back in ${hash})`);
      n.bell?.notify(x.r.account, {
        kind: "account",
        icon: "🏷️",
        text: `Your @${x.handle} was taken back: it belongs to a SendRH.com member. Pick another name at the Send ID Office (or sign in with SendRH.com if it's yours).`,
        href: "/idoffice",
        src: `handle-clear:${hash}:${x.r.account}`,
      });
    }
    return out;
  }

  /**
   * A transaction the game sent (round 6): who it was for (`visitor`: a practice visitor's id; `ip`: their network's
   * day-keyed tag, kept in memory only; `account`: the Send ID) and, when a handle was checked before it, `handle` and
   * `verdict` (allowed | own). The name check keeps such a name without asking again, and charges a clear to that
   * visitor and network.
   */
  function noteMove(tx, { visitor = null, ip = null, account = null, handle = null, verdict = null } = {}) {
    if (!tx) return;
    try {
      handlesOf()?.noteMove(tx, { visitor, account, handle: handle || null, verdict: handle ? verdict : null });
    } catch {}
    if (ip) {
      ips.delete(lc(tx));
      ips.set(lc(tx), ip);
      for (const k of ips.keys()) {
        if (ips.size <= IPS_KEPT) break;
        ips.delete(k);
      }
    }
  }

  /**
   * A move's receipt, recorded as soon as the game sends it (round 7, H4), from inside the move's own queue step: the
   * names it set count against the visitor's allowance before their next move's turn, not only once the log walker
   * reads them. Only the diamond's own logs; never throws.
   */
  async function record(hash) {
    const n = net();
    const W = n?.handles;
    if (!W || !hash) return;
    try {
      const c = n.chain;
      const diamond = lc(await c.diamond());
      const rc = await c.adapter.rpc("eth_getTransactionReceipt", [hash]);
      for (const { log: l, ev } of c.eventsOf(rc)) if (lc(l.address) === diamond) W.recordNow(l, ev, { block: Number(BigInt(l.blockNumber)), logIndex: Number(BigInt(l.logIndex)) });
    } catch {}
  }

  const exempts = new Map(); // wallet -> { at, yes }: the diamond's owner or a moderator
  /** Is `address` the diamond's owner or a moderator? Those are never refused (H2). Read at most once a minute. */
  async function exempt(address) {
    if (!address) return false;
    const a = lc(address);
    const hit = exempts.get(a);
    if (hit && clock() - hit.at < EXEMPT_MS) return hit.yes;
    let yes = hit?.yes ?? false;
    try {
      const c = net()?.chain;
      if (c) {
        const to = await c.diamond();
        const owner = CROWN.decodeFunctionResult("owner", await c.adapter.rpc("eth_call", [{ to, data: CROWN.encodeFunctionData("owner") }, "latest"]))[0];
        yes = lc(owner) === a || Boolean(await c.view("rhIsModerator", [a]));
      }
    } catch {}
    if (exempts.size > 5000) exempts.clear();
    exempts.set(a, { at: clock(), yes });
    return yes;
  }

  /** What network `ip` was charged today: its clears, and the names its visitors' moves set still waiting (H4). */
  function networkCount(W, ip) {
    if (!ip) return 0;
    let count = ipClears.get(`${utcDay(clock())}|${ip}`) ?? 0;
    for (const tx of W.candidateTxs()) if (ips.get(lc(tx)) === ip) count++;
    return count;
  }

  /**
   * Why a visitor (id `visitor`, wallet `address`, on network `ip`) may make no move now, or null (V1; round 7, H1, H2,
   * H4). Called before a move and again inside its queue turn (gate/index.mjs namesHeld):
   *   - the diamond's owner and its moderators: never refused;
   *   - the visitor's own: the names their moves set that were taken back today, past cfg.visitor.clearsPerDay, wait
   *     until 00:00 UTC; counted with those still waiting to be judged (names their moves set on Send IDs their moves
   *     founded, not checked before the move), which wait only until they are judged;
   *   - more than UNJUDGED_MAX names their moves set still waiting for a judgement: until those are judged;
   *   - the network's: past clearsPerIpDay (its clears today and its visitors' names still waiting), only the network's
   *     visitors whose moves set a member's name today (or one still waiting) wait until 00:00 UTC; the others play on,
   *     and no new practice account is made from that network today (networkFull).
   */
  async function refusal(visitor, ip, { address = null } = {}) {
    const W = handlesOf();
    if (!W) return null;
    const why = reasonOf(W, visitor, ip);
    return why && !(await exempt(address)) ? why : null; // the chain is read only for a visitor about to be refused
  }
  function reasonOf(W, visitor, ip) {
    const cleared = visitor ? W.clearsOf(visitor) : 0;
    const rule = "a member's @handle is theirs on the game too";
    if (cleared >= allowance.visitor) return `Your moves on the practice world wait until 00:00 UTC: ${cleared} @handles your moves set were taken back today because they belong to SendRH.com members, and ${rule}.`;
    const waiting = visitor ? W.candidatesOf(visitor) : 0;
    if (cleared + waiting >= allowance.visitor) return `Your moves on the practice world wait a moment: ${waiting} @handle${waiting === 1 ? "" : "s"} your moves set ${waiting === 1 ? "is" : "are"} being checked with SendRH.com first (${cleared} taken back today; past ${allowance.visitor} a day your moves wait until 00:00 UTC, because ${rule}).`;
    const unjudged = visitor ? W.unjudgedOf(visitor) : 0;
    if (unjudged > UNJUDGED_MAX) return `Your moves on the practice world wait a moment: ${unjudged} @handles your moves set are being checked with SendRH.com first.`;
    if (ip && cleared + waiting >= 1) {
      const theirs = networkCount(W, ip);
      if (theirs >= allowance.ip) return `Your moves on the practice world wait until 00:00 UTC: ${theirs} @handles set from your network today belong to SendRH.com members (one of them from your moves), and ${rule}.`;
    }
    return null;
  }

  /** Is network `ip` past its allowance today (round 7, H2)? Then no new practice account is made from it until 00:00 UTC. */
  function networkFull(ip) {
    const W = handlesOf();
    return Boolean(W && ip && networkCount(W, ip) >= allowance.ip);
  }

  /**
   * A pass that starts after this call. While one is in flight (it may have read the due rows before the caller's
   * newest were recorded) the answer is the one more pass that follows it, shared by every caller meanwhile; a pass
   * never answers for rows it didn't read (they stay pending in the store either way).
   */
  let next = null;
  function pass() {
    if (!running) return (running = tick().finally(() => (running = null)));
    next ??= running.catch(() => {}).then(() => {
      next = null;
      return pass();
    });
    return next;
  }

  return {
    pass,
    noteMove,
    record,
    refusal,
    networkFull,
    start() {
      if (!stopped) return;
      stopped = false;
      const loop = async () => {
        let behind = false;
        try {
          const r = await pass();
          behind = Boolean(r.behind) || r.later > 0; // more is due now: the next pass soon (at most one ask a second)
        } catch (e) {
          warnOnce("pass", `WARNING: practice: the handle check stopped a pass: ${e.message ?? e}`);
        }
        if (!stopped) (timer = setTimeout(loop, behind ? BEHIND_MS : passMs)).unref?.();
      };
      (timer = setTimeout(loop, 50)).unref?.();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => {});
    },
  };
}
