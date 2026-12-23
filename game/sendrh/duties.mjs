/**
 * SendRH server: the operator's standing chores, besides the relay and Rocket
 * Run. Each one is asked of the chain first (an eth_call) and sent only when it
 * changes something, so the operator's ETH pays for nothing that would be a no-op.
 *
 *   - Rechecks (COMMUNITY.md): when a wallet leaves an account (RhWalletUnlinked),
 *     or a gate token leaves a member's wallet (an ERC-20 Transfer of $SEND or of
 *     a community or squad gate token), rhRecheck(account, space) for each place
 *     the account holds verified; sent only when it no longer stands.
 *   - Proposal deadlines (COMMUNITY.md, P1): rhProposalResolve(pid) at each
 *     deadline (draft 24 h, round 1 72 h, round 2 48 h), read from rhProposal.
 *   - Probation (ACCOUNTS.md): rhProbationCheck(account) every 5 minutes for
 *     accounts on probation after a buy-out, as the site's sweep does.
 *   - Level-ups for the bell (POINTS.md, E1; COMMUNITY.md, N2): after
 *     RhPointsAwarded, the account's level from the views; after RhSquadXp, the
 *     squad's, told to its members (at most 200).
 *   - Founders' invites (COMMUNITY.md): RhCommunityInvite events whose real invite
 *     post never went up (GET /api/rh/invites; the posts themselves are walls' posts).
 *   - Proposal voters (COMMUNITY.md): just before each round's deadline, rhRecheck
 *     for each account that voted in that round, so a slot sold since its ballot is
 *     dropped (and its ballot with it) before the tally freezes; sent only for a voter
 *     who no longer stands.
 *   - Send Calls (CALLS.md): rhObserveMany every 15 chain minutes for the pairs of
 *     calls still earning (32 a transaction), and rhSettleCall / rhSettleHop for each
 *     active call and paying Sent It (funded or not: a settle re-reads its funding) when it is due: its steps read first every hour,
 *     sent once SETTLE_MIN_STEPS intervals wait or the last settlement is
 *     SETTLE_MAX_AGE old (well inside the ring's 24 hours), so the ring never forgets
 *     an interval and the daily judgement reads a recent peak. At most
 *     CALLS_PER_ACCOUNT calls and HOPS_PER_ACCOUNT Sent Its per account, and PAIRS_MAX
 *     pairs in all, are kept up.
 *   - Biggest Sender (POINTS.md): rhSettleWeek for the week that just ended, just
 *     after Monday 00:00 UTC on the chain's clock, when it has winners to pay.
 *   - Decay (POINTS.md): once a UTC day, rhSettleDecay for each account whose missed
 *     days would take something now (rhDecayForecast's pending: above the 5,000
 *     floor and away, or read-only), so the bell can say so (RhPointsDecayed).
 *
 * What it may spend: every send asks the purse (purse.mjs) for a unit of today's
 * duty budget, and nothing here sends once the operator is under its floor (that is
 * kept for Rocket Run's reveals).
 *
 * Proposals, probation, calls and decay are on disk, so a restart picks them up.
 */
import { ZeroAddress, getAddress, zeroPadValue } from "ethers";
import {
  PROBATION,
  TRANSFER_TOPIC,
  arg,
  callEarning,
  communitySpace,
  observeMany,
  settleCall,
  settleDecay,
  settleHop,
  settleWeek,
  levelOf,
  pick,
  NAMES,
  probationCheck,
  proposalClock,
  proposalResolve,
  raceWeek,
  recheck,
  squadLevel,
  verifiedSpacesOf,
} from "./glue.mjs";
import { MIN, addColumn, lc, now, utcDay } from "./util.mjs";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS wallets (wallet TEXT PRIMARY KEY, account INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS gate_tokens (token TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS proposals (pid TEXT PRIMARY KEY, deadline INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS probation (account INTEGER PRIMARY KEY, since INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS levels (key TEXT PRIMARY KEY, level INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, pair TEXT NOT NULL, opened INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, next_settle INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS hops (call TEXT NOT NULL, account INTEGER NOT NULL, next_settle INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (call, account));
CREATE TABLE IF NOT EXISTS invites (src TEXT PRIMARY KEY, community TEXT NOT NULL, founder INTEGER NOT NULL, kind INTEGER NOT NULL, block INTEGER NOT NULL, tx TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS proposal_voters (pid TEXT NOT NULL, round INTEGER NOT NULL, account INTEGER NOT NULL, PRIMARY KEY (pid, round, account));
CREATE TABLE IF NOT EXISTS point_accounts (account INTEGER PRIMARY KEY, day INTEGER NOT NULL DEFAULT -1);
CREATE TABLE IF NOT EXISTS listed_tokens (token TEXT PRIMARY KEY, listed INTEGER NOT NULL, block INTEGER);
`;
const WALLETS_PER_QUERY = 200;
const OBSERVE_EVERY = 15 * 60; // chain seconds (CALLS.md: a slower cadence loses resolution)
const SETTLE_EVERY = 3600; // a call's steps are read this often (an eth_call: free)...
export const SETTLE_MIN_STEPS = 24; // ...and it is settled once this many intervals (6 hours of observations) wait,
export const SETTLE_MAX_AGE = 6 * 3600; // or its last settlement is this old (the ring forgets after 24 hours)
const CALL_DAYS = Number(process.env.SEND_RH_CALL_DAYS ?? 30); // how long the server keeps a call's pair observed
const SETTLES_PER_TICK = 20;
/** What the server keeps up per account, and in all (every one costs the operator transactions). */
export const CALLS_PER_ACCOUNT = 10;
export const HOPS_PER_ACCOUNT = 20;
export const PAIRS_MAX = 128; // 4 observations of 32 per 15 minutes
/** Voters re-read before a round's deadline: how long before it (chain seconds), and how many per round. */
export const VOTER_RECHECK_LEAD = 10 * 60;
export const VOTERS_MAX = 500;
const DECAY_PER_TICK = 20;

export function createDuties({ db, chain, bell, purse = null, log = () => {}, clock = now, intervalMs = 3000, probationEveryMs = 5 * MIN, maxTries = 20 }) {
  db.exec(SCHEMA);
  // columns a store made by an older server lacks
  addColumn(db, "calls", "account", "INTEGER");
  addColumn(db, "calls", "settled_at", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "hops", "settled_at", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "hops", "funded", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "hops", "crew", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "proposals", "rechecked", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS calls_account ON calls(account, active); CREATE INDEX IF NOT EXISTS hops_account ON hops(account)");
  const rechecks = new Map(); // account -> tries
  const levels = new Set();
  const squads = new Set();
  const refresh = new Set();
  let timer = null;
  let running = null;
  let stopped = true;
  let lastProbation = 0;
  const n0 = (v) => Number(v ?? 0);
  const told = new Map(); // what the log was told today (budget used up, under the floor), once a day each

  /** Once a day per `what`: a line in the log. */
  function once(what, line) {
    const d = utcDay(clock());
    if (told.get(what) === d) return;
    told.set(what, d);
    log(line);
  }
  /** The purse's duty budget, asked just before each send: false skips it (the chore waits for tomorrow's budget). */
  const gate = (kind) => () => {
    if (!purse || purse.duty(kind)) return true;
    once(`budget:${kind}`, `SendRH: today's operator budget for ${kind} is used up; the rest waits for tomorrow (UTC)`);
    return false;
  };

  /** The indexer's handler: what each SendRH event asks of the chores. */
  function onLog(l, ev, ctx) {
    if (!ev) return;
    const a = (...k) => arg(ev, ...k);
    switch (ev.name) {
      case "RhAccountCreated":
      case "RhWalletLinked":
        if (a("wallet") && a("wallet") !== ZeroAddress) db.prepare("INSERT INTO wallets (wallet, account) VALUES (?, ?) ON CONFLICT(wallet) DO UPDATE SET account = excluded.account").run(lc(a("wallet")), n0(a("account")));
        break;
      case "RhWalletUnlinked":
        db.prepare("DELETE FROM wallets WHERE wallet = ?").run(lc(a("wallet")));
        rechecks.set(n0(a("account")), 0);
        break;
      case "RhCommunityStarted":
        if (a("token")) db.prepare("INSERT OR IGNORE INTO gate_tokens (token) VALUES (?)").run(lc(a("token")));
        break;
      case "RhSquadCreated":
        if (a("gateToken") && a("gateToken") !== ZeroAddress) db.prepare("INSERT OR IGNORE INTO gate_tokens (token) VALUES (?)").run(lc(a("gateToken")));
        break;
      case "RhProposalCreated":
      case "RhProposalOpened":
      case "RhProposalResolved":
      case "RhProposalWithdrawn":
        db.prepare("INSERT OR IGNORE INTO proposals (pid) VALUES (?)").run(String(a("proposal")));
        refresh.add(String(a("proposal")));
        break;
      case "RhProposalVoted": {
        const pid = String(a("proposal"));
        const round = n0(a("round"));
        if (db.prepare("SELECT COUNT(*) AS n FROM proposal_voters WHERE pid = ? AND round = ?").get(pid, round).n < VOTERS_MAX) {
          db.prepare("INSERT OR IGNORE INTO proposal_voters (pid, round, account) VALUES (?, ?, ?)").run(pid, round, n0(a("account")));
        }
        break;
      }
      case "RhBoughtOut":
        db.prepare("INSERT OR IGNORE INTO probation (account, since) VALUES (?, ?)").run(n0(a("account")), clock());
        break;
      case "RhProbationCleared":
      case "RhProbationBroken":
        db.prepare("DELETE FROM probation WHERE account = ?").run(n0(a("account")));
        break;
      case "RhCommunityInvite":
        db.prepare("INSERT OR IGNORE INTO invites (src, community, founder, kind, block, tx, at) VALUES (?,?,?,?,?,?,?)").run(
          `${ctx.block}:${ctx.logIndex}`,
          String(a("community")),
          n0(a("founder")),
          n0(a("kind")),
          ctx.block,
          l.transactionHash,
          ctx.time ? ctx.time * 1000 : clock(),
        );
        break;
      case "RhCallMade": {
        // kept up only within the caps: CALLS_PER_ACCOUNT per caller, PAIRS_MAX pairs in all
        const account = n0(a("account"));
        const pair = lc(a("pair"));
        const mine = db.prepare("SELECT COUNT(*) AS n FROM calls WHERE account = ? AND active = 1").get(account).n;
        const known = db.prepare("SELECT 1 FROM calls WHERE pair = ? AND active = 1").get(pair);
        const pairs = known ? 0 : db.prepare("SELECT COUNT(DISTINCT pair) AS n FROM calls WHERE active = 1").get().n;
        if (mine >= CALLS_PER_ACCOUNT || pairs >= PAIRS_MAX) break;
        const opened = ctx.time ?? Math.floor(clock() / 1000);
        db.prepare("INSERT OR IGNORE INTO calls (id, pair, opened, account, settled_at) VALUES (?, ?, ?, ?, ?)").run(String(a("id")), pair, opened, account, opened);
        break;
      }
      case "RhHopped": {
        // every paying Sent It (an account's first on a token): its funding is read again at each settle
        if (!a("paying")) break;
        const account = n0(a("account"));
        const call = db.prepare("SELECT active FROM calls WHERE id = ?").get(String(a("callId")));
        if (!call?.active) break; // a call the server does not keep up: its Sent Its are not either
        if (db.prepare("SELECT COUNT(*) AS n FROM hops h JOIN calls c ON c.id = h.call WHERE h.account = ? AND c.active = 1").get(account).n >= HOPS_PER_ACCOUNT) break;
        db.prepare("INSERT OR IGNORE INTO hops (call, account, settled_at, funded) VALUES (?, ?, ?, ?)").run(String(a("callId")), account, ctx.time ?? Math.floor(clock() / 1000), a("funded") ? 1 : 0);
        break;
      }
      // a settle re-read the Sender's holding: funded or not, and the crew seat (what the status shows)
      case "RhHopFunded":
        db.prepare("UPDATE hops SET funded = ? WHERE call = ? AND account = ?").run(a("funded") ? 1 : 0, String(a("callId")), n0(a("account")));
        break;
      case "RhCrewSeat":
        db.prepare("UPDATE hops SET crew = ? WHERE call = ? AND account = ?").run(a("seated") ? 1 : 0, String(a("callId")), n0(a("account")));
        break;
      // a community's gate changed: its verified members may no longer stand (rechecked, sent only for those who don't)
      case "RhCommunityGateReset":
        for (const { account } of db.prepare("SELECT account FROM members WHERE grp = ? LIMIT 500").all(`community:${a("community")}`)) rechecks.set(account, rechecks.get(account) ?? 0);
        break;
      case "RhModeratorSet":
        if (a("allowed")) db.prepare("INSERT OR IGNORE INTO moderators (address) VALUES (?)").run(lc(a("moderator")));
        else db.prepare("DELETE FROM moderators WHERE address = ?").run(lc(a("moderator")));
        break;
      case "RhTokenListed":
        db.prepare("INSERT INTO listed_tokens (token, listed, block) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET listed = excluded.listed, block = excluded.block").run(lc(a("token")), a("listed") ? 1 : 0, ctx.block);
        break;
      case "RhConnectTokenSet":
        db.meta.set(`connectToken:${chain.net}`, lc(a("token")));
        break;
      case "RhCallHoldFloorsSet":
        db.meta.set(`holdFloors:${chain.net}`, JSON.stringify({ fundMin: String(a("fundMin")), crewMin: String(a("crewMin")) }));
        break;
      case "RhCallRugged":
        db.prepare("UPDATE calls SET active = 0 WHERE id = ?").run(String(a("id")));
        break;
      case "RhCallPairDead":
        db.prepare("UPDATE calls SET active = ? WHERE pair = ?").run(a("dead") ? 0 : 1, lc(a("pair")));
        break;
      case "RhPointsAwarded":
      case "RhPointsDecayed": {
        if (ev.name === "RhPointsAwarded") levels.add(n0(a("account")));
        // an award settles the account's decay first (LibRhPoints.sync): it is up to date for that day
        const day = Math.floor((ctx.time ?? Math.floor(clock() / 1000)) / 86400);
        db.prepare("INSERT INTO point_accounts (account, day) VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET day = MAX(day, excluded.day)").run(n0(a("account")), day);
        break;
      }
      case "RhSquadXp":
        squads.add(String(a("squad")));
        break;
    }
  }

  // --- sales: a gate token leaving a member's wallet ------------------------------------------------
  async function walkTransfers() {
    const world = await chain.ready();
    const tokens = [...new Set([...db.prepare("SELECT token FROM gate_tokens").all().map((r) => r.token), ...(world?.sendToken ? [lc(world.sendToken)] : [])])];
    const wallets = db.prepare("SELECT wallet, account FROM wallets").all();
    const head = await chain.blockNumber();
    const key = `tcursor:${chain.net}`;
    let from = db.meta.get(key);
    if (from === null || from === "") {
      db.meta.set(key, head); // history is the lazy recheck's: only sales from now on
      return;
    }
    from = Number(from) + 1;
    if (!tokens.length || !wallets.length || from > head) return void db.meta.set(key, head);
    const byWallet = new Map(wallets.map((w) => [w.wallet, w.account]));
    const span = Math.min(chain.adapter.logSpan ?? 100_000, 100_000);
    for (let lo = from; lo <= head; lo += span) {
      const hi = Math.min(head, lo + span - 1);
      for (let i = 0; i < wallets.length; i += WALLETS_PER_QUERY) {
        const senders = wallets.slice(i, i + WALLETS_PER_QUERY).map((w) => zeroPadValue(getAddress(w.wallet), 32).toLowerCase());
        const logs = await chain.adapter.rpc("eth_getLogs", [{ address: tokens.map((t) => getAddress(t)), fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16), topics: [TRANSFER_TOPIC, senders] }]);
        for (const t of logs) {
          const account = byWallet.get("0x" + String(t.topics[1]).slice(26).toLowerCase());
          if (account) rechecks.set(account, rechecks.get(account) ?? 0);
        }
      }
      db.meta.set(key, hi);
    }
  }

  async function doRechecks() {
    if (!pick(chain, NAMES.recheck) || !(await chain.deployed(pick(chain, NAMES.recheck)))) return rechecks.clear();
    for (const [account, tries] of [...rechecks]) {
      try {
        let waiting = false;
        for (const space of await verifiedSpacesOf(chain, account)) {
          const r = await recheck(chain, account, space, gate("recheck"));
          if (r.skipped) waiting = true;
          if (r.hash) log(`SendRH: rechecked Send ID ${account} in space ${space}: no longer standing (${r.hash})`);
        }
        if (waiting) return; // today's budget is used: the account stays queued
        rechecks.delete(account);
      } catch (e) {
        if (tries >= 3) rechecks.delete(account);
        else rechecks.set(account, tries + 1);
        log(`SendRH: recheck of Send ID ${account}: ${e.message}`);
      }
    }
  }

  // --- level-ups ---------------------------------------------------------------------------------------
  const stored = (k) => db.prepare("SELECT level FROM levels WHERE key = ?").get(k)?.level ?? 1;
  const store = (k, level) => db.prepare("INSERT INTO levels (key, level) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET level = excluded.level").run(k, level);
  async function doLevels() {
    for (const account of [...levels]) {
      levels.delete(account);
      try {
        const { level, title } = await levelOf(chain, account);
        if (level > stored(`a:${account}`)) bell.notify(account, { kind: "levelup", icon: "⬆️", text: `You reached level ${level}${title ? `: ${title}` : ""}`, href: `/u/${account}` });
        if (level !== stored(`a:${account}`)) store(`a:${account}`, level);
      } catch (e) {
        log(`SendRH: level of Send ID ${account}: ${e.message}`);
      }
    }
    for (const sid of [...squads]) {
      squads.delete(sid);
      try {
        const level = await squadLevel(chain, sid);
        if (level > stored(`s:${sid}`)) {
          const members = db.prepare("SELECT account FROM members WHERE grp = ? ORDER BY account LIMIT 200").all(`squad:${sid}`).map((r) => r.account);
          for (const m of members) bell.notify(m, { kind: "points", icon: "🛡️", text: `Your squad reached level ${level}`, href: `/squad/${sid}` });
        }
        if (level !== stored(`s:${sid}`)) store(`s:${sid}`, level);
      } catch (e) {
        log(`SendRH: level of squad ${sid}: ${e.message}`);
      }
    }
  }

  // --- proposal deadlines -------------------------------------------------------------------------------
  async function readClock(pid) {
    const c = await proposalClock(chain, pid);
    db.prepare("UPDATE proposals SET deadline = ?, done = ? WHERE pid = ?").run(c.deadline, c.over ? 1 : 0, pid);
    if (c.over) db.prepare("DELETE FROM proposal_voters WHERE pid = ?").run(pid);
    return c;
  }
  /**
   * Just before a round's deadline: every account that voted in it is re-read (rhRecheck, sent only for one
   * that no longer stands), so a slot sold after its ballot does not stay in the tally the deadline freezes.
   */
  async function doVoters(t) {
    if (!pick(chain, NAMES.recheck)) return;
    for (const row of db.prepare("SELECT * FROM proposals WHERE done = 0 AND deadline > ? AND deadline <= ? AND rechecked < deadline").all(t, t + VOTER_RECHECK_LEAD)) {
      const c = await readClock(row.pid).catch(() => null);
      if (!c || c.over || !c.round || c.community === null || c.deadline !== row.deadline) continue;
      const space = communitySpace(c.community);
      let complete = true;
      for (const { account } of db.prepare("SELECT account FROM proposal_voters WHERE pid = ? AND round = ? ORDER BY account LIMIT ?").all(row.pid, c.round, VOTERS_MAX)) {
        const r = await recheck(chain, account, space, gate("recheck")).catch((e) => (log(`SendRH: re-reading voter ${account} of proposal ${row.pid}: ${e.message}`), null));
        if (r?.skipped) {
          complete = false;
          break;
        }
        if (r?.hash) log(`SendRH: voter Send ID ${account} of proposal ${row.pid} no longer stands: its slot and ballot dropped before the deadline (${r.hash})`);
      }
      if (complete) db.prepare("UPDATE proposals SET rechecked = ? WHERE pid = ?").run(row.deadline, row.pid);
    }
  }
  async function doProposals() {
    if (!pick(chain, NAMES.proposal)) return;
    for (const pid of [...refresh]) {
      refresh.delete(pid);
      await readClock(pid).catch((e) => log(`SendRH: proposal ${pid}: ${e.message}`));
    }
    const t = await chain.now();
    await doVoters(t);
    for (const row of db.prepare("SELECT * FROM proposals WHERE done = 0 AND deadline > 0 AND deadline <= ? AND next_at <= ?").all(t, clock())) {
      try {
        const c = await readClock(row.pid);
        if (c.over) continue;
        if (c.due) {
          if (!gate("proposals")()) return; // the budget: settled tomorrow (anyone may settle it before then)
          const hash = await proposalResolve(chain, row.pid);
          log(`SendRH: settled proposal ${row.pid} at its deadline (${hash})`);
        }
        const after = await readClock(row.pid);
        if (after.over || after.deadline > row.deadline) {
          db.prepare("UPDATE proposals SET tries = 0, next_at = 0 WHERE pid = ?").run(row.pid);
          continue;
        }
        throw new Error("nothing to settle yet");
      } catch (e) {
        const tries = row.tries + 1;
        db.prepare("UPDATE proposals SET tries = ?, next_at = ?, done = ? WHERE pid = ?").run(tries, clock() + Math.min(10 * MIN, 5000 * 2 ** Math.min(tries, 7)), tries >= maxTries ? 2 : 0, row.pid);
        if (tries >= maxTries) log(`SendRH: gave up settling proposal ${row.pid}: ${e.message}`);
      }
    }
  }

  // --- Send Calls: observations and settlement ---------------------------------------------------------
  /** Worth a transaction now: enough intervals waiting, or the last settlement getting old. */
  const dueAt = (settledAt, t) => (steps) => steps >= SETTLE_MIN_STEPS || t - Number(settledAt ?? 0) >= SETTLE_MAX_AGE;
  async function doCalls() {
    if (!pick(chain, NAMES.observeMany)) return;
    const t = await chain.now();
    db.prepare("UPDATE calls SET active = 0 WHERE active = 1 AND opened < ?").run(t - CALL_DAYS * 86400);
    db.prepare("DELETE FROM hops WHERE call IN (SELECT id FROM calls WHERE active = 0)").run();
    db.prepare("DELETE FROM calls WHERE active = 0 AND opened < ?").run(t - 2 * CALL_DAYS * 86400);
    const last = Number(db.meta.get(`observed:${chain.net}`) ?? 0);
    if (t - last >= OBSERVE_EVERY) {
      const pairs = db.prepare("SELECT DISTINCT pair FROM calls WHERE active = 1 ORDER BY pair LIMIT ?").all(PAIRS_MAX).map((r) => r.pair);
      let waiting = false;
      for (let i = 0; i < pairs.length && !waiting; i += 32) {
        const r = await observeMany(chain, pairs.slice(i, i + 32), gate("calls")).catch((e) => (log(`SendRH: observing pairs: ${e.message}`), null));
        if (r?.skipped) waiting = true;
        if (r?.hash) log(`SendRH: observed ${r.recorded} call pair(s) (${r.hash})`);
      }
      if (!waiting) db.meta.set(`observed:${chain.net}`, t);
    }
    let budget = SETTLES_PER_TICK;
    for (const row of db.prepare("SELECT * FROM calls WHERE active = 1 AND next_settle <= ? ORDER BY next_settle LIMIT ?").all(t, budget)) {
      budget--;
      try {
        const r = await settleCall(chain, row.id, { gate: gate("calls"), due: dueAt(row.settled_at || row.opened, t) });
        if (r.skipped) return;
        const earning = await callEarning(chain, row.id).catch(() => true);
        db.prepare("UPDATE calls SET next_settle = ?, active = ?, settled_at = ? WHERE id = ?").run(t + SETTLE_EVERY, earning ? 1 : 0, r.hash ? t : row.settled_at || row.opened, row.id);
      } catch (e) {
        db.prepare("UPDATE calls SET next_settle = ? WHERE id = ?").run(t + 600, row.id);
        log(`SendRH: settling call ${row.id}: ${e.message}`);
      }
    }
    for (const row of db.prepare("SELECT h.* FROM hops h JOIN calls c ON c.id = h.call WHERE c.active = 1 AND h.next_settle <= ? ORDER BY h.next_settle LIMIT ?").all(t, Math.max(0, budget))) {
      try {
        const r = await settleHop(chain, row.call, row.account, { gate: gate("calls"), due: dueAt(row.settled_at, t) });
        if (r.skipped) return;
        db.prepare("UPDATE hops SET next_settle = ?, settled_at = ? WHERE call = ? AND account = ?").run(t + SETTLE_EVERY, r.hash ? t : row.settled_at, row.call, row.account);
      } catch (e) {
        db.prepare("UPDATE hops SET next_settle = ? WHERE call = ? AND account = ?").run(t + 600, row.call, row.account);
        log(`SendRH: settling a Sent It on call ${row.call}: ${e.message}`);
      }
    }
  }

  // --- Biggest Sender: the week that just ended -------------------------------------------------------
  async function doWeek() {
    const fn = pick(chain, NAMES.settleWeek);
    if (!fn || !(await chain.deployed(fn))) return;
    const week = raceWeek(await chain.now()) - 1; // ended at the last Monday 00:00 UTC
    const key = `week:${chain.net}`;
    if (week < 1 || Number(db.meta.get(key) ?? 0) >= week || clock() < Number(db.meta.get(`${key}:retry`) ?? 0)) return;
    try {
      const r = await settleWeek(chain, week, gate("weeks"));
      if (r.skipped) return;
      if (r.notOver) return void db.meta.set(`${key}:retry`, clock() + MIN);
      if (r.hash) log(`SendRH: settled Biggest Sender week ${week}: ${r.winners} winner(s) (${r.hash})`);
      if (r.refused) log(`SendRH: Biggest Sender week ${week} was not settled: ${r.refused}`);
      db.meta.set(key, week); // settled, already settled, nobody to pay, or refused for good
    } catch (e) {
      db.meta.set(`${key}:retry`, clock() + 5 * MIN);
      log(`SendRH: settling Biggest Sender week ${week}: ${e.message}`);
    }
  }

  // --- decay: once a UTC day, the accounts it would take from ------------------------------------------
  async function doDecay() {
    const fn = pick(chain, NAMES.settleDecay);
    if (!fn || !(await chain.deployed(fn))) return;
    const today = Math.floor((await chain.now()) / 86400);
    for (const { account } of db.prepare("SELECT account FROM point_accounts WHERE day < ? ORDER BY day, account LIMIT ?").all(today, DECAY_PER_TICK)) {
      try {
        const r = await settleDecay(chain, account, gate("decay"));
        if (r.skipped) return; // today's share is used: the rest wait for tomorrow
        if (r.hash) log(`SendRH: settled the decay of Send ID ${account} (${r.pending} XP off the counter) (${r.hash})`);
      } catch (e) {
        log(`SendRH: decay of Send ID ${account}: ${e.message}`);
      }
      db.prepare("UPDATE point_accounts SET day = ? WHERE account = ?").run(today, account);
    }
  }

  // --- probation ------------------------------------------------------------------------------------------
  async function doProbation(force = false) {
    if (!pick(chain, NAMES.probationCheck) || (!force && clock() - lastProbation < probationEveryMs)) return;
    lastProbation = clock();
    for (const { account } of db.prepare("SELECT account FROM probation").all()) {
      try {
        const r = await probationCheck(chain, account, true, gate("probation"));
        if (r.skipped) return;
        if (r.result !== PROBATION.HOLDING) db.prepare("DELETE FROM probation WHERE account = ?").run(account);
        if (r.hash) log(`SendRH: settled the probation of Send ID ${account} (${r.hash})`);
      } catch (e) {
        log(`SendRH: probation of Send ID ${account}: ${e.message}`);
      }
    }
  }

  async function tick({ forceProbation = false } = {}) {
    const w = await chain.ready();
    if (!w?.diamond) return;
    await doLevels();
    if (!chain.operator()) return; // the rest sends
    await walkTransfers().catch((e) => log(`SendRH: reading gate-token transfers: ${e.message}`));
    // under the floor, the operator's ETH is Rocket Run's reveals': no chore sends anything
    if (purse && !(await purse.aboveFloor().catch(() => false))) return void once("floor", "SendRH: the operator is under its floor: the duties wait until it is topped up");
    await doRechecks();
    await doProposals().catch((e) => log(`SendRH: proposals: ${e.message}`));
    await doWeek().catch((e) => log(`SendRH: Biggest Sender: ${e.message}`));
    await doDecay().catch((e) => log(`SendRH: decay: ${e.message}`));
    await doCalls().catch((e) => log(`SendRH: calls: ${e.message}`));
    await doProbation(forceProbation);
  }
  function poke(opts) {
    running ??= tick(opts)
      .catch((e) => log(`SendRH duties: ${e.message}`))
      .finally(() => (running = null));
    return running;
  }
  function start() {
    stopped = false;
    const loop = async () => {
      await poke();
      if (!stopped) timer = setTimeout(loop, intervalMs);
    };
    timer = setTimeout(loop, 200);
  }
  async function stop() {
    stopped = true;
    clearTimeout(timer);
    await running?.catch(() => {});
  }

  /**
   * Founders' invites that have no wall post of their own, newest first. The invite post is a real RhPostCreated
   * post now (kind ANNOUNCE, in every wall's feed, content.mjs renders its sentence); only an invite whose post
   * never went up (rhSocial not cut in or paused when the community started) is listed here.
   */
  function invites({ before, limit = 30 } = {}) {
    const rows = db
      .prepare(
        `SELECT * FROM invites i WHERE NOT EXISTS (SELECT 1 FROM invite_posts p WHERE p.community = i.community AND p.kind = i.kind) ${before ? "AND block < ?" : ""} ORDER BY block DESC, src DESC LIMIT ?`,
      )
      .all(...(before ? [Number(before)] : []), Math.min(100, Math.max(1, Number(limit) || 30)));
    return rows.map((r) => ({ community: r.community, founder: r.founder, kind: r.kind, block: r.block, tx: r.tx, at: r.at }));
  }

  return {
    onLog,
    tick,
    poke,
    start,
    stop,
    invites,
    pending: () => ({
      rechecks: rechecks.size,
      levels: levels.size + squads.size,
      proposals: db.prepare("SELECT COUNT(*) AS n FROM proposals WHERE done = 0").get().n,
      probation: db.prepare("SELECT COUNT(*) AS n FROM probation").get().n,
      calls: db.prepare("SELECT COUNT(*) AS n FROM calls WHERE active = 1").get().n,
      hops: db.prepare("SELECT COUNT(*) AS n FROM hops").get().n,
    }),
  };
}
