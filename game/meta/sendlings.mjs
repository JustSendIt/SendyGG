/**
 * Sendy's Universe: the Sendlings group's server half (contracts/sendlings/SENDLINGS.md), for one chain. Two parts:
 *
 * THE KEEPER. Every roll of value in the group is commit, then settle from the hash of the block after the commit
 * (Robinhood Chain has no VRF and `prevrandao` is 1). Anyone may settle; the game server does it for everyone, at
 * once, so nobody can sit on an unwanted hash until the 256-block window passes and the roll re-arms from a fresh
 * block (a re-roll in all but name):
 *   - an opened Toy Box (SendlingOpened): `sendlingSettle(id)` from its commit block + 2;
 *   - a cracked Capsule Egg (WorkshopCrackCommitted): `workshopCrackSettle(crackId)` from its commit block + 2;
 *   - a Prize Draw (PrizeDrawCreated): `prizeDrawCommit(drawId)` once its entry window has closed with tickets in it,
 *     then `prizeDrawSettle(drawId)` from the commit block + 2.
 * And one that is no roll: a Sendling checked in at the Day Care (DayCareCheckedIn) gets `dayCareTend(id)` at each of its
 * 12-hour pat slots and once its paid time is over (the contract gives each pat at its own slot's time, so a late tend
 * leaves what punctual pats would; contracts/sendlings/DAYCARE.md). A tend pays nobody anything: no XP of any kind.
 * A re-armed one (…Rearmed) is settled again from its new block. Those are all the group's "anyone may, the game server
 * usually does" duties (SENDLINGS.md "Randomness"; Rally claims, expired offers and overdue rentals are anyone's too,
 * but nobody's roll depends on them: they are left to their players).
 *
 *   How it learns: the SendRH indexer's logs (game/sendrh/index.mjs `listen`), a catch-up walk of its own events from
 *   the block it last followed when it starts (so a half built after the walker passed some blocks misses none), and
 *   every few minutes the draw and crack counters (prizeDrawCount, workshopTotals), which find any it missed.
 *   What it sends: only from the server's own account (the operator: chain.send, so on the practice chain every send
 *   is journaled and a restart replays it), never a visitor's, each one preflighted (a refusal is never broadcast) and
 *   only after the view says it is due, so it is idempotent across restarts: a row whose box, egg or draw the chain
 *   already settled is closed without a send. Bounded: at most PER_TICK sends a pass; a UTC day, SETTLE_DAY_MAX settles
 *   (their own budget, so nothing else can use up what keeps a roll from lapsing) and DAY_MAX other sends (draw commits,
 *   nudges), both raised by SENDLINGS_KEEPER_SETTLE_DAY_MAX / SENDLINGS_KEEPER_DAY_MAX on either chain (the day's
 *   counts are kept, so a restart with a higher figure carries on at once); the purse's floor holds back its draw
 *   commits, and its settles only once the operator is down to the reserve kept for Rocket Run's reveals (sendrh/purse.mjs
 *   SETTLE_FLOOR, R42); retries backing off to 10 minutes. Every RECONCILE_MS it walks its
 *   own events again from where the last walk stopped, so a log no listener heard (a box opened, a crack, a draw) still
 *   gets its settle. On a chain that mines only on transactions (the practice chain) it asks for the one block a
 *   settle waits for (chain.nudge), at most every NUDGE_EVERY_MS; and there it does more (beforeMove): the practice
 *   queue (game/practice-queue.mjs, wired by server.mjs with wireMoveHooks) runs it at the start of every step, and
 *   between the transactions of a step that mines many (PRACTICE_UPGRADE's, stepSend), so every due roll is settled
 *   before the next move is mined, whoever queued how many (#3/#4 of the f4d8199 check); its half is built before
 *   PRACTICE_UPGRADE runs at boot and closed only after the queue has drained at shutdown (R14). Blocks are what `block.number` reads (chain.evmBlock): on Robinhood
 *   Chain the parent chain's block, which time moves; but a contract (and a settle's preflight) reads it from the
 *   latest L2 block's l1BlockNumber, which an idle chain never renews, so there, while a roll waits and the latest block
 *   is older than the parent needs to reach it (PARENT_BLOCK_MS a parent block, at least nudgeAfterMs), it makes a
 *   block itself (chain.nudge, under the same budget) and the next pass settles (#35). Rolls a settle could have reached
 *   BEHIND_BLOCKS ago and still hasn't (a spent budget, a failing send or nudge, the purse's reserve) get a WARNING line
 *   and status().behind; on a parent-chain clock "ago" is judged by the parent's block as the wall clock puts it (the
 *   latest block's time plus PARENT_BLOCK_MS a block), since on an idle chain l1BlockNumber stands still while the
 *   parent moves on (R13: a roll the keeper can't nudge is warned about before it lapses, not after).
 *   A roll that lapses anyway is worth nothing to wait for: the contracts settle a re-armed box to one forced choice,
 *   keep a lapsed crack whose row's lowest tier (the only tier a lapse takes, U24) has no stock waiting, cracked, for a
 *   restock (the keeper retries it every WAITING_RETRY_MS; the row's `waiting` mark, stored so it holds across a restart, keeps it out of the behind
 *   count, R37, and goes when the row closes or re-arms, whoever settled it, R12), and once stock is there this
 *   keeper's retry (the operator's settle: only the operator or the owner may re-arm a waiting crack, T12) re-arms it
 *   from a fresh block (WorkshopCrackRearmed: a new roll, kept open and settled from its new commit + 2 like any other);
 *   and they let only the operator or the owner re-arm a draw (this keeper does, so after an outage a draw is rolled
 *   again).
 *   Quiet: with nothing due it sends nothing and logs nothing (a pass reads its own table; the counters once in a while).
 *
 * THE LOOKS. A player's card in the world (world.mjs `card`) carries its active Sendling:
 *   { id, name, level, tint, eyeShape, eyeColour, worn: [16 ledger ids] } | null
 * read from `sendlingActiveOf`, `sendlingInfo` and `wardrobeWornOf`, cached LOOK_TTL, and dropped from the cache (and
 * re-sent to the world as `look`) when that account's or that Sendling's events arrive (LOOK_EVENTS).
 * game/public/js/meta/README.md "Other players' Sendlings" is the shape the client codes against.
 *
 * What it keeps (game/PRIVACY.md): per duty, the module's item id (a box, an egg or a draw), the block or time it is
 * due, its state, whether it waits for a restock, and its retry count; per day, how many sends. No Send ID, wallet or IP.
 */
import { NUDGE_FN } from "../sendrh/purse.mjs";
import { MIN, fail, ipTag, sendJson, utcDay } from "../sendrh/util.mjs";

export const SENDLINGS_SCHEMA = `
-- what the keeper settles for everyone: kind 'box' (a Toy Box), 'egg' (a Capsule Egg's crack), 'draw' (a Prize Draw) or
-- 'care' (a Day Care guest), the module's id, the block a send may land in (commit + 2) or the chain time a draw closes
-- or a guest's next pat comes, 0 open / 1 done, and
-- waiting 1 while a lapsed crack waits for a restock (WorkshopCrackWaiting: never counted as behind, R37)
CREATE TABLE IF NOT EXISTS sendling_duties (kind TEXT NOT NULL, id TEXT NOT NULL, due_block INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL DEFAULT 0, state INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL DEFAULT 0, waiting INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, id));
CREATE INDEX IF NOT EXISTS sendling_duties_open ON sendling_duties(state, due_block, due_at);
-- the block it followed the indexer to, the counters it reconciled to, and today's sends
CREATE TABLE IF NOT EXISTS sendling_keeper (k TEXT PRIMARY KEY, v TEXT);
`;

export const PER_TICK = 16;
/** Draw commits and nudges a UTC day (SENDLINGS_KEEPER_DAY_MAX raises it on either chain). */
export const DAY_MAX = { local: 5000, testnet: 400 };
/** Settles a UTC day: their own budget (SENDLINGS_KEEPER_SETTLE_DAY_MAX raises it on either chain). */
export const SETTLE_DAY_MAX = { local: 50000, testnet: 4000 };
/** Day Care tends a UTC day: their own budget, so guests never use up what keeps a roll from lapsing (two pats a day a guest). */
export const TEND_DAY_MAX = { local: 20000, testnet: 2000 };
/** Frenship credits a UTC day: their own budget (one a day a Send ID that played; contracts/sendlings/SENDLINGSTATS.md). */
export const PLAY_DAY_MAX = { local: 20000, testnet: 2000 };
/** The keeper's sends that settle a roll (what the settle budget is for). */
const SETTLES = new Set(["sendlingSettle", "workshopCrackSettle", "prizeDrawSettle"]);
/** The variables the keeper tells the operator to set (game/ops/public-run.sh must pass every one through). */
export const KEEPER_ENV = ["SENDLINGS_KEEPER_DAY_MAX", "SENDLINGS_KEEPER_SETTLE_DAY_MAX"];
/**
 * A day-max from the environment: unset or empty → null (the default); a whole number above 0, written plainly or with
 * thousands separators ("50000", "50,000", "50_000") → that number; anything else ("100k", "1e5", "-3", "50.5") throws,
 * naming the variable, so a figure the operator meant to raise is never silently ignored (server.mjs refuses to start).
 */
export function envMax(env, name) {
  const raw = env?.[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const t = String(raw).trim();
  if (!/^(\d+|\d{1,3}(,\d{3})+|\d{1,3}(_\d{3})+)$/.test(t)) throw new Error(`${name}=${JSON.stringify(t)} is not a whole number: write it like 100000 (or 100,000 / 100_000)`);
  const v = Number(t.replace(/[,_]/g, ""));
  if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`${name}=${JSON.stringify(t)} must be a whole number above 0`);
  return v;
}
/** Checks the keeper's variables at server start (throws on one it can't read); { dayMax, settleDayMax } as set, or null. */
export function keeperLimits(env = process.env) {
  return { dayMax: envMax(env, "SENDLINGS_KEEPER_DAY_MAX"), settleDayMax: envMax(env, "SENDLINGS_KEEPER_SETTLE_DAY_MAX") };
}
export const TICK_MS = { local: 1500, testnet: 4000 };
export const NUDGE_AFTER_MS = { local: 800, testnet: 20_000 }; // a block that waits this long for company is asked for
export const NUDGE_EVERY_MS = 2000;
/** A parent chain's block time (Robinhood Chain's parent is Ethereum-like: about 12 s). */
export const PARENT_BLOCK_MS = 12_000;
/**
 * Behind: an open roll whose settle could have landed this many blocks ago (a quarter of the 256-block window, after
 * which it lapses at its player's cost) gets a WARNING line, again every BEHIND_LOG_MS while any is, and status().behind.
 */
export const BEHIND_BLOCKS = 64;
export const BEHIND_LOG_MS = 10 * MIN;
export const RECONCILE_MS = 5 * MIN;
export const LOOK_TTL = 30_000;
export const MAX_BACKOFF_MS = 10 * MIN;
const KEEP_DONE_MS = 7 * 86_400_000;
const LOGSPAN_MAX = 1_000_000;
const TOO_BIG = /more than|too many|limit|exceed|range|timeout|timed out|response size|10000/i;

/** The group's modules and a function each is known by (presence on this world's diamond, via the loupe). */
export const MODULE_PROBES = {
  sendling: "sendlingActiveOf",
  wardrobe: "wardrobeWornOf",
  workshop: "workshopCrackSettle",
  prizeDraw: "prizeDrawCommit",
  rally: "rallySubmit",
  rental: "rentalList",
  offers: "offersPlaceItem",
  sendlingPocket: "sendlingPocketDeposit",
  dayCare: "dayCareTend",
  sendlingPlay: "sendlingPlayCredit",
  sendlingElements: "sendlingElementOf",
  sendlingElementSets: "sendlingElementSetGive",
};
/** The keeper's events: what each tells it. */
const DUTY_EVENTS = [
  "SendlingOpened",
  "SendlingRearmed",
  "SendlingSettled",
  "WorkshopCrackCommitted",
  "WorkshopCrackRearmed",
  "WorkshopCrackWon",
  "WorkshopCrackReturned",
  "WorkshopCrackPaid",
  "PrizeDrawCreated",
  "PrizeDrawCommitted",
  "PrizeDrawRearmed",
  "PrizeDrawSettled",
  "PrizeDrawReclaimed",
  "DayCareCheckedIn",
  "DayCareCheckedOut",
  "DayCareEnded",
];
/** Events that change how a Send ID's Sendling looks to others: [name, account arg or null, Sendling id arg or null]. */
export const LOOK_EVENTS = {
  SendlingActiveSet: ["account", "id"],
  SendlingAdopted: ["account", "id"],
  SendlingNamed: [null, "id"],
  SendlingLevelUp: [null, "id"],
  SendlingBornAtZero: [null, "id"], // (born at zero's one-time move: its level went back to 1)
  SendlingSentOff: ["account", "id"],
  SendlingRenterSet: ["account", "id"],
  SendlingRideStarted: ["account", "id"],
  SendlingRideEnded: ["account", "id"],
  WardrobeEquipped: [null, "sendlingId"],
  WardrobeUnequipped: [null, "sendlingId"],
  WardrobeLookWorn: [null, "sendlingId"],
  WardrobeReleased: [null, "sendlingId"],
  SendlingElementPicked: [null, "id"],
};
/** Is Send Power kind `kind` (bytes32, as the log carries it) one of the game's ("game.*"): XP from playing? */
const GAME_PREFIX = "0x" + Buffer.from("game.").toString("hex");
export const isGameKind = (kind) => String(kind ?? "").toLowerCase().startsWith(GAME_PREFIX);

/** A Sendling's ledger id: makeId(KIND_DROP, 7_777_777 << 64 | serial) (LibSendlingIds). */
const SENDLING_ID_BASE = (6n << 248n) | (7_777_777n << 64n); // LibLedger.KIND_DROP = 6
const SENDLING_ID_MASK = ~((1n << 64n) - 1n);
export const isSendlingId = (id) => {
  try {
    return (BigInt(id) & SENDLING_ID_MASK) === SENDLING_ID_BASE;
  } catch {
    return false;
  }
};

/** Refusals that only mean "not yet": wait for the next block or the window's end, no retry counted. */
const NOT_YET = new Set(["SendlingNotYet", "WorkshopTooEarly", "PrizeDrawTooEarly", "PrizeDrawNotOver"]);
/**
 * Refusals that mean "waiting for something only the owner brings": a lapsed Capsule Egg crack whose row's lowest tier
 * (the only tier a lapse takes, U24) has no stock (WORKSHOP.md: it never gives its egg back, it waits for a restock). Stored as `waiting` on its row,
 * retried every WAITING_RETRY_MS, never counted as behind (a restart included), never sent before a practice move again
 * until something changes (it closes, or re-arms).
 */
const WAITING = new Set(["WorkshopCrackWaiting"]);
export const WAITING_RETRY_MS = 10 * 60 * 1000;
/** Refusals that mean the duty is gone (settled by someone else, or no such thing): closed. */
const GONE = new Set(["SendlingBadStatus", "SendlingNoSuch", "WorkshopCrackNotPending", "WorkshopNoSuchCrack", "PrizeDrawBadState", "PrizeDrawNoSuch", "PrizeDrawNothingEntered", "DayCareNotStaying", "SendlingPlayNotActive", "SendlingPlayNoXpToday", "SendlingPlayedToday", "SendlingElementSetGiven"]);

const num = (v) => Number(v ?? 0);
const str = (v) => (typeof v === "bigint" ? v.toString() : String(v ?? "0"));
/** A named field of a decoded struct, by name first, else by position. */
function field(r, name, i) {
  if (r === null || typeof r !== "object") return undefined;
  try {
    const o = typeof r.toObject === "function" ? r.toObject(false) : r;
    if (o && name in o) return o[name];
  } catch {}
  return Number.isInteger(i) ? r[i] : undefined;
}
const argOf = (ev, name) => (ev?.args && ev.args[name] !== undefined ? ev.args[name] : undefined);

/**
 * @param o.db       the net's meta store (store.mjs); the keeper's tables are made here
 * @param o.chain    that net's rhChain (game/sendrh/chain.mjs): view, send (operator), receipt, eventsOf, deployed,
 *                   has, now, blockNumber, nudge, logs, parseLog, iface, ready
 * @param o.cursor   () => the SendRH indexer's cursor (the last block every listener heard), or null
 */
export function createSendlings({ db, chain, cursor = () => null, clock = Date.now, log = () => {}, perTick = PER_TICK, dayMax, settleDayMax, tendDayMax, tickMs, nudgeAfterMs, reconcileMs = RECONCILE_MS, env = process.env }) {
  db.exec(SENDLINGS_SCHEMA);
  // a store from before the waiting column (R37): added in place (an open row then reads as not waiting until its next try)
  if (!db.prepare("PRAGMA table_info(sendling_duties)").all().some((c) => c.name === "waiting")) db.exec("ALTER TABLE sendling_duties ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0");
  const net = chain.net ?? "local";
  dayMax ??= envMax(env, "SENDLINGS_KEEPER_DAY_MAX") ?? DAY_MAX[net] ?? DAY_MAX.testnet;
  settleDayMax ??= envMax(env, "SENDLINGS_KEEPER_SETTLE_DAY_MAX") ?? SETTLE_DAY_MAX[net] ?? SETTLE_DAY_MAX.testnet;
  tendDayMax ??= TEND_DAY_MAX[net] ?? TEND_DAY_MAX.testnet;
  const playDayMax = PLAY_DAY_MAX[net] ?? PLAY_DAY_MAX.testnet;
  tickMs ??= TICK_MS[net] ?? TICK_MS.testnet;
  nudgeAfterMs ??= NUDGE_AFTER_MS[net] ?? NUDGE_AFTER_MS.testnet;
  const q = {
    add: db.prepare("INSERT INTO sendling_duties (kind, id, due_block, due_at, state, at) VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT(kind, id) DO NOTHING"),
    rearm: db.prepare(
      "INSERT INTO sendling_duties (kind, id, due_block, due_at, state, at) VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT(kind, id) DO UPDATE SET due_block = excluded.due_block, due_at = 0, next_try = 0, waiting = 0, at = excluded.at WHERE state = 0",
    ),
    done: db.prepare("INSERT INTO sendling_duties (kind, id, state, at) VALUES (?, ?, 1, ?) ON CONFLICT(kind, id) DO UPDATE SET state = 1, waiting = 0, at = excluded.at"),
    // a Day Care guest checked in (again): open at its next pat's time, whatever an earlier stay left
    reopenAt: db.prepare(
      "INSERT INTO sendling_duties (kind, id, due_block, due_at, state, at) VALUES (?, ?, 0, ?, 0, ?) ON CONFLICT(kind, id) DO UPDATE SET state = 0, due_block = 0, due_at = excluded.due_at, tries = 0, next_try = 0, waiting = 0, at = excluded.at",
    ),
    due: db.prepare(
      "SELECT kind, id, due_block, due_at, tries FROM sendling_duties WHERE state = 0 AND next_try <= ? AND ((due_block > 0 AND due_block <= ?) OR (due_block = 0 AND due_at <= ?)) ORDER BY due_block = 0, due_block, due_at, kind, id LIMIT ?",
    ),
    waiting: db.prepare("SELECT COUNT(*) AS n FROM sendling_duties WHERE state = 0 AND next_try <= ? AND due_block = ?"),
    // the soonest block a roll waits for beyond `reach` (a parent-chain clock: what a nudge would let settle)
    nextDue: db.prepare("SELECT MIN(due_block) AS b FROM sendling_duties WHERE state = 0 AND next_try <= ? AND due_block > ?"),
    // rolls whose settle could have landed BEHIND_BLOCKS ago and still hasn't (backing off or not), never a crack the
    // stored row says waits for a restock (R37: read from the table, so a restart doesn't count it until a retry)
    late: db.prepare("SELECT COUNT(*) AS n, MIN(due_block) AS oldest FROM sendling_duties WHERE state = 0 AND waiting = 0 AND due_block > 0 AND due_block <= ?"),
    open: db.prepare("SELECT kind, COUNT(*) AS n FROM sendling_duties WHERE state = 0 GROUP BY kind"),
    anyDue: db.prepare("SELECT 1 AS y FROM sendling_duties WHERE state = 0 AND next_try <= ? LIMIT 1"),
    retry: db.prepare("UPDATE sendling_duties SET tries = tries + 1, next_try = ? WHERE kind = ? AND id = ?"),
    later: db.prepare("UPDATE sendling_duties SET next_try = ? WHERE kind = ? AND id = ?"),
    // a lapsed crack waiting for stock (WAITING): retried at next_try, and not behind while it waits
    wait: db.prepare("UPDATE sendling_duties SET waiting = 1, next_try = ? WHERE kind = ? AND id = ? AND state = 0"),
    unwait: db.prepare("UPDATE sendling_duties SET waiting = 0 WHERE kind = ? AND id = ?"),
    // a new commit block (a re-arm the view found) is a fresh roll: whatever it waited for, it doesn't now
    setBlock: db.prepare("UPDATE sendling_duties SET due_block = ?, due_at = 0, waiting = 0 WHERE kind = ? AND id = ? AND state = 0"),
    setAt: db.prepare("UPDATE sendling_duties SET due_at = ?, due_block = 0 WHERE kind = ? AND id = ? AND state = 0"),
    has: db.prepare("SELECT 1 AS y FROM sendling_duties WHERE kind = ? AND id = ?"),
    kvGet: db.prepare("SELECT v FROM sendling_keeper WHERE k = ?"),
    kvSet: db.prepare("INSERT INTO sendling_keeper (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
    prune: db.prepare("DELETE FROM sendling_duties WHERE state = 1 AND at < ?"),
    row: db.prepare("SELECT state, due_block, waiting FROM sendling_duties WHERE kind = ? AND id = ?"),
  };
  // the open rolls with a commit block, in memory (#3/#4: what beforeMove settles before a practice move is mined):
  // kept in step with the table by every write to it
  const rolls = new Map(); // "kind:id" -> { kind, id, commit }
  const syncRoll = (kind, id) => {
    const r = q.row.get(kind, String(id));
    if (r && r.state === 0 && r.due_block > 0) rolls.set(`${kind}:${id}`, { kind, id: String(id), commit: r.due_block - 2 });
    else rolls.delete(`${kind}:${id}`);
  };
  for (const [k, at] of [["add", 0], ["rearm", 0], ["done", 0], ["reopenAt", 0], ["setBlock", 1], ["setAt", 1]]) {
    const stmt = q[k];
    q[k] = {
      run: (...a) => {
        const out = stmt.run(...a);
        syncRoll(a[at], a[at + 1]);
        return out;
      },
    };
  }
  for (const r of db.prepare("SELECT kind, id FROM sendling_duties WHERE state = 0 AND due_block > 0").all()) syncRoll(r.kind, r.id);
  const kv = {
    get: (k) => q.kvGet.get(k)?.v ?? null,
    set: (k, v) => q.kvSet.run(k, String(v)),
  };

  let present = { at: -Infinity, modules: {} };
  let busy = false;
  let timer = null;
  let caughtUp = false;
  let lastHead = { n: -1, at: 0 };
  let lastNudge = 0;
  let lastPrune = -Infinity;
  let behind = null; // { n, oldest, reach, estimated, at, warnedAt, warnedN }
  let lastReconcile = -Infinity;
  let sentTotal = 0;
  let lastSend = null; // { kind, id, fn, hash, at }
  let lastError = null;
  const told = new Map(); // what the log was told today (budget, floor), once a day each

  /** Once a UTC day per `what`: a line in the log. */
  function once(what, line) {
    const d = utcDay(clock());
    if (told.get(what) === d) return;
    told.set(what, d);
    log(line);
  }

  // --- which modules this world has -------------------------------------------------------------
  /** { sendling: bool, wardrobe: bool, ... }: cut into this world's diamond (the loupe), cached a minute (five while it has none). */
  async function modules() {
    if (clock() - present.at < (Object.values(present.modules).some(Boolean) ? 60_000 : 5 * MIN)) return present.modules;
    await chain.ready?.().catch(() => null); // the server's ABI, read from the build (as every request does first)
    const out = {};
    for (const [id, fn] of Object.entries(MODULE_PROBES)) {
      try {
        out[id] = chain.has(fn) && (await chain.deployed(fn));
      } catch {
        out[id] = false;
      }
    }
    present = { at: clock(), modules: out };
    return out;
  }
  const keeperReady = (m) => !!(m.sendling || m.workshop || m.prizeDraw);

  // --- what the logs say ------------------------------------------------------------------------
  /** The duty row a keeper event names: [kind, id], or null. */
  function dutyOf(ev) {
    const n = String(ev?.name ?? "");
    if (n.startsWith("Sendling")) return ["box", str(argOf(ev, "id"))];
    if (n.startsWith("WorkshopCrack")) return ["egg", str(argOf(ev, "crackId"))];
    if (n.startsWith("PrizeDraw")) return ["draw", str(argOf(ev, "drawId"))];
    if (n.startsWith("DayCare")) return ["care", str(argOf(ev, "id"))];
    return null;
  }
  /** Is this event news to the keeper (no row for its box, egg or draw yet)? */
  const isNews = (ev) => {
    const d = dutyOf(ev);
    return !!d && !q.has.get(d[0], d[1]);
  };

  /** One decoded log (from the indexer, the catch-up walk or a receipt): the keeper's rows and the looks' news. */
  function onEvent(ev) {
    if (!ev?.name) return;
    const t = clock();
    switch (ev.name) {
      case "SendlingOpened":
        q.add.run("box", str(argOf(ev, "id")), num(argOf(ev, "commitBlock")) + 2, 0, t);
        break;
      case "SendlingRearmed":
        q.rearm.run("box", str(argOf(ev, "id")), num(argOf(ev, "commitBlock")) + 2, t);
        break;
      case "SendlingSettled":
        q.done.run("box", str(argOf(ev, "id")), t);
        break;
      case "WorkshopCrackCommitted":
        q.add.run("egg", str(argOf(ev, "crackId")), num(argOf(ev, "commitBlock")) + 2, 0, t);
        break;
      case "WorkshopCrackRearmed":
        q.rearm.run("egg", str(argOf(ev, "crackId")), num(argOf(ev, "commitBlock")) + 2, t);
        break;
      case "WorkshopCrackWon":
      case "WorkshopCrackReturned":
      case "WorkshopCrackPaid":
        q.done.run("egg", str(argOf(ev, "crackId")), t);
        break;
      case "PrizeDrawCreated":
        q.add.run("draw", str(argOf(ev, "drawId")), 0, num(argOf(ev, "endsAt")), t);
        break;
      case "PrizeDrawCommitted":
      case "PrizeDrawRearmed":
        q.rearm.run("draw", str(argOf(ev, "drawId")), num(argOf(ev, "commitBlock")) + 2, t);
        break;
      case "PrizeDrawSettled":
      case "PrizeDrawReclaimed":
        q.done.run("draw", str(argOf(ev, "drawId")), t);
        break;
      case "DayCareCheckedIn":
        q.reopenAt.run("care", str(argOf(ev, "id")), num(argOf(ev, "nextPat")), t);
        break;
      case "DayCareCheckedOut":
      case "DayCareEnded":
        q.done.run("care", str(argOf(ev, "id")), t);
        break;
      case "SendlingAdopted":
        // a new Sendling: its holder's element set (ELEMENTS.md "The element sets"), once
        q.reopenAt.run("set", str(argOf(ev, "id")), 0, t);
        break;
      case "SendlingElementSetGivenTo":
        q.done.run("set", str(argOf(ev, "id")), t);
        break;
      case "RhPointsAwarded":
        // a player earned game XP: its active Sendling's Frenship point for today, once (SENDLINGSTATS.md "Frenship")
        if (isGameKind(argOf(ev, "kind")) && BigInt(argOf(ev, "amount") ?? 0) > 0n) q.reopenAt.run("play", str(argOf(ev, "account")), 0, t);
        break;
    }
    lookNews(ev);
  }

  // --- the looks --------------------------------------------------------------------------------
  const looks = new Map(); // account -> { at, v }
  const news = { accounts: new Set(), ids: new Set(), timer: null };
  let onLooks = () => {};
  function lookNews(ev) {
    let account = null;
    let id = null;
    const spec = LOOK_EVENTS[ev.name];
    if (spec) {
      if (spec[0]) account = argOf(ev, spec[0]);
      if (spec[1]) id = argOf(ev, spec[1]);
    } else if (ev.name === "Transfer" && argOf(ev, "id") !== undefined && isSendlingId(argOf(ev, "id"))) {
      id = argOf(ev, "id"); // a Sendling changed hands: whoever showed it may not play it any more
    } else return;
    if (account !== null && account !== undefined && num(account) > 0) news.accounts.add(num(account));
    if (id !== null && id !== undefined && BigInt(id) !== 0n) news.ids.add(str(id));
    if (!news.timer) {
      // a burst (a look worn, a replay of old blocks) is one refresh
      news.timer = setTimeout(() => {
        news.timer = null;
        const accounts = new Set(news.accounts);
        const ids = new Set(news.ids);
        news.accounts.clear();
        news.ids.clear();
        for (const a of accounts) looks.delete(a);
        for (const [a, hit] of looks) if (hit.v && ids.has(hit.v.id)) looks.delete(a);
        try {
          onLooks({ accounts, ids });
        } catch (e) {
          log(`sendlings: looks: ${e.message}`);
        }
      }, 300);
      news.timer.unref?.();
    }
  }

  /** The look of `account`'s active Sendling now, or null (none, or the module isn't in this world). */
  async function readLook(account) {
    const m = await modules();
    if (!m.sendling) return null;
    const id = BigInt(await chain.view("sendlingActiveOf", [account]));
    if (id === 0n) return null;
    const info = await chain.view("sendlingInfo", [id]);
    const traits = field(info, "traits", 22) ?? [];
    let worn = Array(16).fill("0");
    if (m.wardrobe) worn = [...(await chain.view("wardrobeWornOf", [id]))].map(str);
    // its element, and its element gear as it shows: the highest skill-tree tier picked (0: the plain base set) and
    // the branch taken there (contracts/sendlings/ELEMENTS.md)
    let element = null;
    let gear = 0;
    let style = 0;
    if (m.sendlingElements) {
      const e = await chain.view("sendlingElementOf", [id]);
      element = num(field(e, "element", 1));
      const picked = field(e, "picked", 6) ?? [];
      const branch = field(e, "branch", 7) ?? [];
      for (let t = 9; t >= 1 && !gear; t--) if (picked[t - 1]) (gear = t), (style = num(branch[t - 1]));
    }
    return {
      id: id.toString(),
      name: String(field(info, "name", 12) ?? ""),
      level: num(field(info, "level", 31)),
      tint: num(field(info, "tint", 19)),
      eyeShape: num(traits[4]),
      eyeColour: num(traits[5]),
      worn,
      element,
      gear,
      style,
    };
  }
  /** Looks for many accounts: Map account -> look | null. The last answer stands while the chain can't be read. */
  async function looksOf(accounts) {
    const out = new Map();
    for (const a of new Set(accounts.filter((x) => x > 0))) {
      const hit = looks.get(a);
      if (hit && clock() - hit.at < LOOK_TTL) {
        out.set(a, hit.v);
        continue;
      }
      try {
        const v = await readLook(a);
        looks.set(a, { at: clock(), v });
        if (looks.size > 5000) looks.delete(looks.keys().next().value);
        out.set(a, v);
      } catch {
        out.set(a, hit ? hit.v : null);
      }
    }
    return out;
  }

  // --- the duties -------------------------------------------------------------------------------
  /** Today's count under `key` ("sends": commits and nudges; "settles"). */
  const usedToday = (key) => {
    const [day, n] = String(kv.get(key) ?? "").split(":");
    return day === utcDay(clock()) ? Number(n) || 0 : 0;
  };
  const maxOf = (key) => (key === "settles" ? settleDayMax : key === "tends" ? tendDayMax : key === "plays" ? playDayMax : dayMax);
  function takeBudget(key = "sends") {
    const used = usedToday(key);
    if (used >= maxOf(key)) return false;
    kv.set(key, `${utcDay(clock())}:${used + 1}`);
    return true;
  }
  function giveBudget(key = "sends") {
    const used = usedToday(key);
    if (used > 0) kv.set(key, `${utcDay(clock())}:${used - 1}`);
  }
  /** Once a day: the log says a budget is used up, and how to raise it. */
  function budgetSpent(key) {
    if (key === "settles") once("budget.settles", `sendlings keeper: today's ${settleDayMax} settles are used; what is due waits for tomorrow (UTC) or a restart with a higher SENDLINGS_KEEPER_SETTLE_DAY_MAX (today's count is kept, so it carries on at once)`);
    else if (key === "plays") once("budget.plays", `sendlings keeper: today's ${playDayMax} Frenship credits are used; today's other players get no point`);
    else if (key === "tends") once("budget.tends", `sendlings keeper: today's ${tendDayMax} Day Care tends are used; the guests' pats wait for tomorrow (UTC), each still given at its own slot's time`);
    else once("budget", `sendlings keeper: today's ${dayMax} draw commits and nudges are used; they wait for tomorrow (UTC) or a restart with a higher SENDLINGS_KEEPER_DAY_MAX (today's count is kept, so it carries on at once)`);
  }
  /**
   * The lag alarm: open rolls a settle could have reached BEHIND_BLOCKS ago (the keeper out of budget, the operator out
   * of gas for its nudges, a failing send). A WARNING line with what is likely why, again every BEHIND_LOG_MS or when
   * more fall behind; one line when they have caught up. `reach`: block.number a send lands at now. A crack the stored
   * row says waits for a restock is never counted (R37: from the table, so it holds across a restart; R12: a row that
   * closed, or re-armed, by anyone's settle stops counting as waiting at once).
   * `est`: on a parent-chain clock, the parent's block now as the wall clock puts it (R13: an idle Nitro chain's
   * latest l1BlockNumber stands still while the parent moves on, and a roll can lapse with `reach` never past its due).
   */
  function checkBehind(reach, est = reach) {
    const at = Math.max(reach, est);
    const r = q.late.get(at - BEHIND_BLOCKS);
    const n = num(r?.n);
    if (!n) {
      if (behind) log(`sendlings keeper: the settles have caught up (block.number ${reach})`);
      behind = null;
      return;
    }
    const oldest = num(r.oldest);
    const prev = behind;
    const estimated = at > reach;
    behind = { n, oldest, reach: at, estimated, at: clock(), warnedAt: prev?.warnedAt ?? 0, warnedN: prev?.warnedN ?? 0 };
    if (n > behind.warnedN || clock() - behind.warnedAt >= BEHIND_LOG_MS) {
      const why = usedToday("settles") >= settleDayMax ? `today's ${settleDayMax} settles are used (SENDLINGS_KEEPER_SETTLE_DAY_MAX)` : usedToday("sends") >= dayMax ? `today's ${dayMax} commits and nudges are used (SENDLINGS_KEEPER_DAY_MAX)` : lastError ? `the last error: ${lastError.why}` : "no error seen: is the keeper ticking?";
      const now = estimated ? `block.number is about ${at} by the clock (the chain's latest block still reads ${reach}: no block has been made since)` : `block.number is ${at}`;
      log(`WARNING: sendlings keeper: ${n} roll${n === 1 ? " is" : "s are"} behind: the oldest was due at block ${oldest}, ${now} (${Math.max(0, 256 - (at - oldest))} blocks before it lapses); ${why}`);
      behind.warnedAt = clock();
      behind.warnedN = n;
    }
  }

  /** A lapsed crack the chain says waits for a restock (WAITING): retried every WAITING_RETRY_MS, never behind; said once. */
  function markWaiting(kind, id) {
    const was = q.row.get(kind, String(id));
    q.wait.run(clock() + WAITING_RETRY_MS, kind, String(id));
    if (was && !was.waiting && was.state === 0) log(`sendlings keeper: ${kind} ${id} lapsed with no stock it can hatch: it waits, still cracked, for a restock (retried every ${WAITING_RETRY_MS / 60000} min)`);
  }

  /**
   * May the operator pay for a nudge now? Like a settle (purse.mjs NUDGE_FN, T10 of the a00ccec check): under the floor
   * only down to SETTLE_FLOOR, so a nudge never spends the reserve kept for Rocket Run's reveals for a settle that would
   * then be refused anyway. A balance that can't be read waits too.
   */
  const mayNudge = async () => (chain.allows ? await chain.allows(NUDGE_FN).catch(() => false) : true);
  /** The purse held a nudge back: named by the lag alarm (a roll waits for a top-up). */
  function nudgeHeld() {
    lastError = { why: "the operator is down to the reserve kept for Rocket Run's reveals: no block is made for a roll until it is topped up", at: clock() };
    once("nudgeHeld", `sendlings keeper: ${lastError.why}`);
  }
  /** A nudge the chain refused (the operator out of gas, the RPC down): logged, and named by the lag alarm. */
  function nudgeFailed(e) {
    log(`sendlings keeper: could not ask the chain for a block: ${e.message}`);
    lastError = { why: `asking for a block: ${String(e.message).slice(0, 180)}`, at: clock() };
  }

  function backoff(row, why) {
    const tries = num(row.tries) + 1;
    q.retry.run(clock() + Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(tries, 12)), row.kind, row.id);
    if (tries === 3 || tries % 10 === 0) log(`sendlings keeper: ${row.kind} ${row.id}: ${why} (try ${tries}; it keeps trying)`);
    lastError = { kind: row.kind, id: row.id, why: String(why).slice(0, 200), at: clock() };
  }

  /** Sends `fn(args)` from the operator for one duty; its events go through onEvent. Answers what came of it. */
  async function send(row, fn, args) {
    const key = SETTLES.has(fn) ? "settles" : fn === "dayCareTend" ? "tends" : fn === "sendlingPlayCredit" ? "plays" : "sends";
    if (!takeBudget(key)) {
      budgetSpent(key);
      return "budget";
    }
    let hash;
    try {
      hash = await chain.send(fn, args);
    } catch (e) {
      const name = e?.refusal?.name ?? null;
      if (e?.refusal || e?.status === 503) giveBudget(key); // never broadcast
      if (name && NOT_YET.has(name)) {
        q.later.run(clock() + 1000, row.kind, row.id);
        return "wait";
      }
      if (name && WAITING.has(name)) {
        markWaiting(row.kind, row.id);
        return "waiting";
      }
      if (name && GONE.has(name)) {
        q.done.run(row.kind, row.id, clock());
        return "gone";
      }
      if (e?.status === 503) {
        once("floor", `sendlings keeper: ${e.message}: settles wait`);
        q.later.run(clock() + MIN, row.kind, row.id);
        lastError = { kind: row.kind, id: row.id, why: `${fn}: ${String(e.message).slice(0, 180)}`, at: clock() }; // what the lag alarm names
        return "floor";
      }
      backoff(row, `${fn}: ${e.message}`);
      return "error";
    }
    sentTotal++;
    // mined: a crack that waited for stock has hatched (closed by its event) or re-armed (a fresh roll: its event sets
    // the new due block, and the row stays open until that one is settled)
    q.unwait.run(row.kind, row.id);
    lastSend = { kind: row.kind, id: row.id, fn, hash, at: clock() };
    try {
      const r = await chain.receipt(hash);
      if (num(r?.status) !== 1) {
        backoff(row, `${fn} reverted (${hash})`);
        return "reverted";
      }
      for (const { ev } of chain.eventsOf(r)) onEvent(ev);
    } catch (e) {
      backoff(row, `${fn}: waiting for ${hash}: ${e.message}`);
      return "unknown";
    }
    return "sent";
  }

  /** One duty's next step, from the view of it now. `reach`: the highest block.number a send now can land at. */
  async function step(row, reach, nowS) {
    const id = BigInt(row.id);
    if (row.kind === "box") {
      let v;
      try {
        v = await chain.view("sendlingInfo", [id]);
      } catch (e) {
        if (e?.refusal?.name && GONE.has(e.refusal.name)) return q.done.run("box", row.id, clock()), "gone";
        throw e;
      }
      if (num(field(v, "status", 3)) !== 2) return q.done.run("box", row.id, clock()), "gone"; // settled (or never opened)
      const due = num(field(v, "commitBlock", 14)) + 2;
      if (due !== num(row.due_block)) q.setBlock.run(due, "box", row.id);
      if (due > reach) return "wait";
      return send(row, "sendlingSettle", [id]);
    }
    if (row.kind === "egg") {
      const v = await chain.view("workshopCrackOf", [id]);
      if (num(field(v, "id", 0)) === 0 || num(field(v, "state", 4)) !== 1) return q.done.run("egg", row.id, clock()), "gone";
      const due = num(field(v, "commitBlock", 5)) + 2;
      if (due !== num(row.due_block)) q.setBlock.run(due, "egg", row.id);
      if (due > reach) return "wait";
      return send(row, "workshopCrackSettle", [id]);
    }
    if (row.kind === "draw") {
      const v = await chain.view("prizeDrawGet", [id]);
      const state = num(field(v, "state", 1));
      if (state === 0 || state >= 3) return q.done.run("draw", row.id, clock()), "gone";
      if (state === 1) {
        const endsAt = num(field(v, "endsAt", 3));
        if (nowS < endsAt) return q.setAt.run(endsAt, "draw", row.id), "wait";
        if (BigInt(field(v, "totalEntered", 6) ?? 0n) === 0n) return q.done.run("draw", row.id, clock()), "gone"; // nobody entered: the owner's to reclaim
        return send(row, "prizeDrawCommit", [id]);
      }
      const due = num(field(v, "commitBlock", 10)) + 2; // committed
      if (due !== num(row.due_block)) q.setBlock.run(due, "draw", row.id);
      if (due > reach) return "wait";
      return send(row, "prizeDrawSettle", [id]);
    }
    if (row.kind === "play") {
      // the Send ID's active Sendling, if a credit would give today's point (sendlingPlayDue); else nothing to do today
      if (!(await modules()).sendlingPlay) return q.done.run("play", row.id, clock()), "gone";
      const active = BigInt((await chain.view("sendlingActiveOf", [BigInt(row.id)])) ?? 0n);
      if (!active) return q.done.run("play", row.id, clock()), "gone";
      const d = await chain.view("sendlingPlayDue", [active]);
      if (!field(d, "due", 0)) return q.done.run("play", row.id, clock()), "gone";
      return send(row, "sendlingPlayCredit", [active]);
    }
    if (row.kind === "set") {
      // its element's set to its holder, once: waiting while its types aren't set yet or no Send ID holds it (an escrow)
      if (!(await modules()).sendlingElementSets) return q.done.run("set", row.id, clock()), "gone";
      let v;
      try {
        v = await chain.view("sendlingElementSetOf", [id]);
      } catch (e) {
        if (e?.refusal?.name && GONE.has(e.refusal.name)) return q.done.run("set", row.id, clock()), "gone";
        throw e;
      }
      if (field(v, "given", 2)) return q.done.run("set", row.id, clock()), "gone";
      const held = num(field(await chain.view("sendlingInfo", [id]), "holderAccount", 2)) > 0;
      if (!field(v, "ready", 3) || !held) return q.setAt.run(nowS + 3600, "set", row.id), "wait";
      return send(row, "sendlingElementSetGive", [id]);
    }
    if (row.kind === "care") {
      const v = await chain.view("dayCareOf", [id]);
      if (num(field(v, "until", 3)) === 0) return q.done.run("care", row.id, clock()), "gone"; // checked out, or closed
      // a pat owed, or the paid time over (the tend closes it): tend now; else wait for the next pat's slot
      if (!num(field(v, "owed", 6)) && !field(v, "ended", 1)) return q.setAt.run(num(field(v, "nextPat", 4)), "care", row.id), "wait";
      return send(row, "dayCareTend", [id]);
    }
    return q.done.run(row.kind, row.id, clock()), "gone";
  }

  // --- practice: nothing is mined before a due roll is settled (#3/#4) ----------------------------
  const SETTLE_OF = { box: "sendlingSettle", egg: "workshopCrackSettle", draw: "prizeDrawSettle" };
  let preSettled = 0;
  const stalled = new Map(); // "kind:id" -> the commit a mined settle left it at (still open): not sent again before moves
  /**
   * The practice chain mines one block per transaction, every one through server.mjs's queue (serialized()). At the
   * start of every step of that queue, before the step's move is mined, server.mjs calls this: every open roll whose
   * seed block exists is settled now, and a roll committed in the head block itself first gets that seed block from
   * the operator (a nudge), so its seed is never a visitor's block and the settle is never more than one step away.
   * A queue of visitor moves (a flood from many practice accounts) can therefore never push a roll past its 256-block
   * window, nor reach the settle-or-lapse choice before the keeper does. The rolls come from this keeper's in-memory
   * list (kept by its table's writes, and by `noteReceipt` from each mined move's own receipt, so a roll opened one
   * step ago is already known), never a scan of the chain. Each settle is preflighted (a refusal is never mined) and
   * sent through `send` (server.mjs's journaled send, already inside the queue: a restart replays it).
   *
   * Held back, like every operator settle, once the operator is down to the reserve kept for Rocket Run's reveals
 * (purse.mjs SETTLE_FLOOR, R42; chain.allows). Not counted against SETTLE_DAY_MAX or DAY_MAX: every roll is a player's own move (an opening, a crack) or a draw
   * the keeper committed under its budget, and the visitor limits (PRACTICE_TX_PER_MIN/_PER_DAY/_GLOBAL_DAY) already
   * bound those; a settle held back by a day cap would be the very lapse this exists to prevent. At most one nudge and
   * one settle per open roll per step, and three passes (a settle that found its window gone re-arms: it gets its new
   * seed block and settles in the next pass).
   * @param ctx.send  (tx) => hash: the queue's own journaled send (never serialized() again: that would wait on itself)
   * @returns how many transactions it sent
   */
  async function beforeMove({ send }) {
    if (!rolls.size || net !== "local") return 0;
    const operator = chain.operator?.();
    if (!operator) return 0;
    const to = await chain.diamond().catch(() => null);
    if (!to) return 0;
    let sent = 0;
    // the purse's rule for the operator's settles (R42): down to the reserve kept for Rocket Run's reveals, no further
    const allowed = new Map();
    const mayPay = async (fn) => {
      if (!allowed.has(fn)) allowed.set(fn, chain.allows ? await chain.allows(fn).catch(() => true) : true);
      return allowed.get(fn);
    };
    for (let pass = 0; pass < 3 && rolls.size; pass++) {
      let head = await chain.blockNumber();
      const list = [];
      for (const r of [...rolls.values()].filter((x) => stalled.get(`${x.kind}:${x.id}`) !== x.commit).sort((a, b) => a.commit - b.commit)) {
        if (await mayPay(SETTLE_OF[r.kind])) list.push(r);
        else lastError = { kind: r.kind, id: r.id, why: "the operator is down to the reserve kept for Rocket Run's reveals: settles wait for a top-up", at: clock() };
      }
      if (!list.length) break;
      if (list.some((r) => r.commit >= head)) {
        // its seed block is the next one: the operator's, before anyone else's
        await send({ from: operator, to: operator, value: "0x0", data: "0x" });
        sent++;
        head++;
      }
      let settled = 0;
      for (const r of list) {
        if (r.commit + 1 > head) continue; // seed block not made (a row whose commit the view hasn't confirmed yet)
        const key = `${r.kind}:${r.id}`;
        if (!rolls.has(key)) continue; // a receipt this pass closed it
        const fn = SETTLE_OF[r.kind];
        if (!fn || !chain.has(fn)) continue;
        const data = chain.encode(fn, [BigInt(r.id)]);
        try {
          await chain.estimate(data, "operator");
        } catch (e) {
          const name = e?.refusal?.name ?? null;
          if (name && GONE.has(name)) q.done.run(r.kind, r.id, clock()); // settled already, or no such roll
          if (name && WAITING.has(name)) {
            // a lapsed crack waiting for stock: the tick retries it, and it is not behind (R37), from now on
            stalled.set(key, r.commit);
            markWaiting(r.kind, r.id);
          }
          continue; // not yet (the tick reads its real commit), or another refusal: the tick's retries have it
        }
        let hash;
        try {
          hash = await send({ from: operator, to, data });
        } catch (e) {
          lastError = { kind: r.kind, id: r.id, why: `${fn} before a move: ${String(e.message).slice(0, 180)}`, at: clock() };
          continue;
        }
        sent++;
        settled++;
        preSettled++;
        lastSend = { kind: r.kind, id: r.id, fn, hash, at: clock() };
        try {
          for (const { ev } of chain.eventsOf(await chain.receipt(hash))) onEvent(ev); // settled, or re-armed
        } catch {}
        const left = rolls.get(key);
        if (left && left.commit === r.commit) stalled.set(key, r.commit); // neither: never mined again before every move
        else stalled.delete(key);
        if (stalled.size > 5000) stalled.delete(stalled.keys().next().value);
      }
      if (!settled) break;
    }
    return sent;
  }

  /**
   * Practice: a mined move's receipt (server.mjs, right after it lands): its rolls (a box opened, an egg cracked, a draw
   * committed or re-armed) join the in-memory list at once, before the next step of the queue. Only the diamond's logs.
   */
  async function noteReceipt(receipt) {
    const logs = receipt?.logs ?? [];
    if (!logs.length) return;
    const diamond = String((await chain.ready().catch(() => null))?.diamond ?? "").toLowerCase();
    if (!diamond) return;
    for (const l of logs) {
      if (String(l.address ?? "").toLowerCase() !== diamond) continue;
      let ev = null;
      try {
        ev = chain.parseLog(l);
      } catch {}
      if (ev && DUTY_EVENTS.includes(ev.name)) onEvent(ev);
    }
  }

  // --- finding what the logs didn't bring -------------------------------------------------------
  /** Walks this world's logs for the keeper's own events from the block it last followed (once per start). */
  async function catchUp() {
    const world = await chain.ready().catch(() => null);
    if (!world?.diamond) return false;
    const followed = kv.get("followed");
    const head = await chain.blockNumber();
    const n = await walk(followed === null ? Number(world.startBlock ?? 0) : Number(followed) + 1, head, "followed");
    if (n === null) return true;
    kv.set("walked", head);
    if (n) log(`sendlings keeper: caught up on ${n} event${n === 1 ? "" : "s"} up to block ${head}`);
    return true;
  }

  /**
   * Its own events in [from, head] (block heights), each through onEvent; `mark` is the kv key moved on as it goes.
   * The number of events, or null when this build has none of them.
   */
  async function walk(from, head, mark, counted = () => true) {
    const iface = chain.iface();
    const topics = [];
    for (const name of DUTY_EVENTS) {
      try {
        topics.push(iface.getEvent(name).topicHash);
      } catch {} // not in this build
    }
    if (!topics.length) return null;
    let span = Math.min(chain.adapter?.logSpan ?? 100_000, LOGSPAN_MAX);
    let n = 0;
    while (from <= head) {
      const to = Math.min(head, from + span - 1);
      let logs;
      try {
        logs = await chain.logs(from, to, [topics]);
      } catch (e) {
        if (TOO_BIG.test(String(e?.message)) && span > 1) {
          span = Math.max(1, Math.floor(span / 2));
          continue;
        }
        throw e;
      }
      for (const l of logs) {
        if (l.removed) continue;
        const ev = chain.parseLog(l);
        if (counted(ev)) n++;
        onEvent(ev);
      }
      kv.set(mark, to);
      from = to + 1;
    }
    return n;
  }

  /**
   * What the listeners may have missed: its own events again from where the last walk stopped (a box opened whose log
   * no listener heard), then draws and cracks by their counters (any the logs never brought gets a row; the step reads
   * what it is). `head`: block.number now (the egg rows' due block).
   */
  async function reconcile(m, head) {
    const world = await chain.ready().catch(() => null);
    if (world?.diamond) {
      const height = await chain.blockNumber();
      const walked = kv.get("walked") ?? kv.get("followed");
      const from = walked === null ? Number(world.startBlock ?? 0) : Number(walked) + 1;
      const n = await walk(from, height, "walked", isNews);
      if (n) log(`sendlings keeper: found ${n} event${n === 1 ? "" : "s"} no listener brought, up to block ${height}`);
    }
    if (m.prizeDraw) {
      const count = num(await chain.view("prizeDrawCount"));
      let known = Number(kv.get("draws") ?? 0);
      for (let i = known + 1; i <= count && i <= known + 200; i++) q.add.run("draw", String(i), 0, 1, clock());
      kv.set("draws", Math.min(count, known + 200));
    }
    if (m.workshop) {
      const totals = await chain.view("workshopTotals");
      const count = num(field(totals, "cracks", 3));
      let known = Number(kv.get("cracks") ?? 0);
      for (let i = known + 1; i <= count && i <= known + 200; i++) q.add.run("egg", String(i), Math.max(1, head + 1), 0, clock());
      kv.set("cracks", Math.min(count, known + 200));
    }
    if (m.dayCare) {
      // every guest the chain lists has an open row (a check-in whose log nobody heard, or one after a closed stay)
      for (let start = 0, total = 1; start < total && start < 10_000; start += 200) {
        const r = await chain.view("dayCareGuests", [start, 200]);
        total = num(field(r, "total", 1));
        for (const g of field(r, "ids", 0) ?? []) if (q.row.get("care", str(g))?.state !== 0) q.reopenAt.run("care", str(g), 1, clock());
      }
    }
  }

  /** block.number now (chain.evmBlock), and whether it is a parent chain's; a chain without evmBlock: its height. */
  async function headNow() {
    if (typeof chain.evmBlock === "function") return chain.evmBlock();
    return { n: await chain.blockNumber(), parent: false };
  }

  // --- the pass ---------------------------------------------------------------------------------
  /** One pass: catch up once, reconcile now and then, settle what is due, ask for a block when one is all a settle needs. */
  async function tick() {
    if (busy) return { busy: true };
    busy = true;
    const did = { sent: 0, gone: 0, waited: 0, nudged: false };
    try {
      const m = await modules();
      if (!keeperReady(m)) return did;
      // finished rows older than a week go, hourly, whatever else this pass does (#44: it used to sit below the
      // returns a parent-chain pass always takes)
      if (clock() - lastPrune >= 3600_000) {
        lastPrune = clock();
        q.prune.run(clock() - KEEP_DONE_MS);
      }
      if (!caughtUp) caughtUp = await catchUp();
      const c = cursor();
      if (caughtUp && c !== null && c !== undefined && Number(c) > Number(kv.get("followed") ?? -1)) kv.set("followed", c);
      const reconcileDue = clock() - lastReconcile >= reconcileMs;
      if (!reconcileDue && !q.anyDue.get(clock())) return did; // quiet: nothing open, so not even the chain's head is read
      const { n: head, parent, ts } = await headNow();
      if (head !== lastHead.n) lastHead = { n: head, at: clock() };
      // a send now lands at head + 1, or on a parent-chain clock (Nitro) at head itself
      const reach = parent ? head : head + 1;
      if (reconcileDue) {
        lastReconcile = clock();
        await reconcile(m, head).catch((e) => log(`sendlings keeper: reconciling: ${e.message}`));
      }
      const rows = q.due.all(clock(), reach, Math.floor((await chain.now()) ?? 0), perTick);
      if (!rows.length && !parent && !q.waiting.get(clock(), head + 2).n) return checkBehind(reach), did;
      const nowS = await chain.now();
      for (const row of rows) {
        let r;
        try {
          r = await step(row, reach, nowS);
        } catch (e) {
          backoff(row, e.message);
          continue;
        }
        if (r === "sent") did.sent++;
        else if (r === "gone") did.gone++;
        else did.waited++;
        if (r === "budget") break;
      }
      // after this pass's sends: what they settled, or found waiting for stock, isn't behind. On a parent-chain clock the
      // lag is judged by the parent's block as the wall clock puts it (R13): the latest block's l1BlockNumber (`reach`)
      // stands still on an idle chain, and a roll the keeper can't nudge would lapse with no alarm
      checkBehind(reach, parent && ts ? head + Math.max(0, Math.floor((clock() - ts * 1000) / PARENT_BLOCK_MS)) : reach);
      if (parent) {
        // a parent-chain clock (Nitro): time moves the parent's block, but block.number (and a settle's preflight) reads
        // the l1BlockNumber of the latest L2 block, which on an idle chain nothing renews. So when a roll waits and the
        // latest block is old enough for the parent to have reached it (PARENT_BLOCK_MS a block, and never sooner than
        // nudgeAfterMs), the keeper makes a block (#35); the next pass reads a fresh l1BlockNumber and settles
        const next = q.nextDue.get(clock(), reach)?.b;
        if (next) {
          const age = ts ? clock() - ts * 1000 : clock() - lastHead.at;
          const wait = Math.max(nudgeAfterMs, (Number(next) - head) * PARENT_BLOCK_MS);
          if (age >= wait && clock() - lastNudge >= Math.max(NUDGE_EVERY_MS, nudgeAfterMs)) {
            lastNudge = clock();
            if (!(await mayNudge())) nudgeHeld();
            else if (takeBudget()) {
              did.nudged = await chain.nudge().catch((e) => (giveBudget(), nudgeFailed(e), false));
            } else budgetSpent("sends");
          }
        }
        return did;
      }
      // what waits for just one more block on a chain that makes none until something is sent
      const { n: head2 } = await headNow();
      if (head2 !== lastHead.n) lastHead = { n: head2, at: clock() };
      if (q.waiting.get(clock(), head2 + 2).n && clock() - lastHead.at >= nudgeAfterMs && clock() - lastNudge >= NUDGE_EVERY_MS) {
        lastNudge = clock();
        if (!(await mayNudge())) nudgeHeld();
        else if (takeBudget()) {
          did.nudged = await chain.nudge().catch((e) => (giveBudget(), nudgeFailed(e), false));
        } else budgetSpent("sends");
      }
      return did;
    } catch (e) {
      lastError = { why: String(e.message).slice(0, 200), at: clock() };
      return did;
    } finally {
      busy = false;
    }
  }

  function status() {
    const open = Object.fromEntries(q.open.all().map((r) => [r.kind, r.n]));
    return {
      modules: present.modules,
      open: { box: open.box ?? 0, egg: open.egg ?? 0, draw: open.draw ?? 0, care: open.care ?? 0 },
      sendsToday: usedToday("sends"),
      dayMax,
      settlesToday: usedToday("settles"),
      settleDayMax,
      tendsToday: usedToday("tends"),
      tendDayMax,
      followed: kv.get("followed") === null ? null : Number(kv.get("followed")),
      lastSend: lastSend ? { kind: lastSend.kind, fn: lastSend.fn, at: lastSend.at } : null,
      lastError: lastError ? { kind: lastError.kind ?? null, why: lastError.why, at: lastError.at } : null,
      sentSinceStart: sentTotal,
      preSettled, // practice: settles sent before a move (beforeMove), since start
      // rolls a settle could have reached BEHIND_BLOCKS ago (null: none), as of the last pass that read the head
      // (estimated: on an idle parent-clock chain, block.number as the wall clock puts it, R13)
      behind: behind ? { n: behind.n, oldestDue: behind.oldest, blocksLeft: Math.max(0, 256 - (behind.reach - behind.oldest)), estimated: behind.estimated, at: behind.at } : null,
    };
  }

  return {
    /** The SendRH indexer's listener (index.mjs wires it with n.listen). */
    onLog: async (l, ev) => onEvent(ev),
    onEvent,
    beforeMove,
    noteReceipt,
    /** The open rolls in memory (tests, status). */
    rolls: () => [...rolls.values()],
    tick,
    catchUp,
    reconcile: async () => reconcile(await modules(), (await headNow()).n),
    modules,
    /**
     * Reads which modules the world has again at the next pass (server.mjs, after PRACTICE_UPGRADE cut some in), from
     * the loupe itself: the chain's own minute-long cache of each probe's answer goes too (T9 of the a00ccec check: a
     * first pass during the upgrade cached "not cut", and the keeper idled five minutes after the cut).
     */
    refreshModules: () => {
      chain.forgetDeployed?.(Object.values(MODULE_PROBES));
      present = { at: -Infinity, modules: present.modules };
    },
    looksOf,
    async lookOf(account) {
      return (await looksOf([account])).get(account) ?? null;
    },
    /** Drops a cached look (the account's colours or standing changed; tests). */
    forget: (account) => looks.delete(account),
    /** world.mjs: fn({ accounts: Set, ids: Set }) when Sendling or wardrobe events touched them. */
    attach(fn) {
      onLooks = fn;
    },
    status,
    /** The sendling module is on this world's diamond (as last read: the keeper reads it at its first pass). */
    get ready() {
      return !!present.modules.sendling;
    },
    start() {
      if (timer) return;
      const loop = async () => {
        await tick();
        if (timer) timer = setTimeout(loop, tickMs);
        timer?.unref?.();
      };
      timer = setTimeout(loop, 200);
      timer.unref?.();
    },
    stop() {
      clearTimeout(timer);
      timer = null;
      clearTimeout(news.timer);
      news.timer = null;
    },
    /** Tests only. */
    _db: db,
    _kv: kv,
  };
}

// --- HTTP (routes.mjs hands /api/rh/meta/sendlings here) --------------------------------------------
/**
 * GET /api/rh/meta/sendlings   { ready, modules: { sendling, wardrobe, workshop, prizeDraw, rally, rental, offers, sendlingPocket },
 *                              keeper: { open, sendsToday, ... }, me? }: which of the group's modules this world has,
 *                              what the keeper is doing, and for a Send ID its own card's `sendling`.
 * Answers false for any other path.
 */
export async function sendlingsRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/sendlings") return false;
  if (req.method !== "GET") fail(405, "method not allowed");
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (!m.limit(`metasendlings:${key}`, 60, MIN)) fail(429, "slow down");
  const S = m.sendlings;
  if (!S) fail(503, "the Sendlings aren't on this chain's server yet");
  const modules = await S.modules();
  const body = { ready: !!modules.sendling, modules, keeper: S.status() };
  if (who.account) body.me = { account: who.account, sendling: await S.lookOf(who.account) };
  return sendJson(res, 200, body);
}
