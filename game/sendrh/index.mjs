/**
 * SendRH server: the off-chain half of Send Town (the SendRH modules), for both
 * chains. Wired into game/server.mjs: every /api/rh/... route lands in
 * `handle()`, after server.mjs's Host and Origin checks; `?net=testnet` picks
 * Robinhood Chain Testnet, anything else the practice chain.
 *
 * Per chain (state in game/.save/rh/ or game/.testnet/rh/, 0700; its keys in the save's keyring,
 * game/.save/keys/ or game/.testnet/keys/, keyring.mjs and atrest.mjs, game/PRIVACY.md):
 *   sessions.mjs       wallet (SIWE) and email (scrypt + TOTP) sign-in, the sudo window
 *   relay.mjs          POST /api/rh/relay: an account's social taps, signed by the operator
 *   content.mjs        the words behind on-chain content hashes
 *   media.mjs          pictures (a post's, a profile's): re-encoded, encrypted, shown once the owner approves
 *                      (picture.mjs decodes and draws them again, in picture-worker.mjs's thread)
 *   notifications.mjs  the bell, from the modules' events; mutes
 *   alerts.mjs         "tell me when this person posts": a switch per follow, ringing the bell
 *   keeper.mjs         Rocket Run: seed commitments and reveals
 *   handles.mjs        the @handles Send IDs take, recorded for the public game's name rule (gate/handle-watch.mjs)
 *   indexer.mjs        the one log walker feeding the ones above
 *   glue.mjs           the modules' names (the only module-specific file)
 *   links.json         SendRH.com pages for the website-only features
 *   market.mjs         SendRH.com's public market figures, for the Trading Desk to show
 *
 * The operator: on the testnet a testnet-only key (game/.testnet/operator-key.json,
 * made by game/tools/testnet-operator.mjs); on the practice chain built-in
 * account 9, which server.mjs keeps out of the page's /rpc. What it may spend is
 * purse.mjs's (a floor kept for Rocket Run's reveals, daily budgets).
 *
 * Who may call what: the routes that act for an account need its session. Two
 * have no session to ask for and are for this machine only (util.isLocal: a
 * loopback peer, no proxy headers): the cast's words (/api/rh/cast/content) and
 * the keeper's details (/api/rh/keeper?detail=1). server.mjs adds the same check
 * for its own unauthenticated routes (game/TESTNET.md, "Serving the game to other
 * machines").
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { getAddress } from "ethers";
import { fileURLToPath } from "node:url";
import { abiSource } from "./abi.mjs";
import { localAdapter, rhChain, testnetAdapter } from "./chain.mjs";
import { createAlerts } from "./alerts.mjs";
import { createContent } from "./content.mjs";
import { openDb } from "./db.mjs";
import { NAMES, accountOf as accountOfWallet, arcadeAdapter, isOperator, linkTypedData, need, pick, rocketBoardData, vouchLink, vouchOffer, vouchUnlink } from "./glue.mjs";
import { createDuties } from "./duties.mjs";
import { HANDLE_SET_TOPIC, createHandleLog } from "./handles.mjs";
import { createIndexer } from "./indexer.mjs";
import { SEED_QUEUE, createKeeper } from "./keeper.mjs";
import { createBell } from "./notifications.mjs";
import { createMedia, pictureHeaders, readPicture } from "./media.mjs";
import { MARKET, createMarket } from "./market.mjs";
import { createRelay } from "./relay.mjs";
import { NUDGE_ACCOUNT_DAY_MAX, NUDGE_FN, createPurse } from "./purse.mjs";
import { createSessions } from "./sessions.mjs";
import { HELD_WORDS, heldRefusal } from "./signed.mjs";
import { keyDirOf, openKeyring } from "./keyring.mjs";
import { GENERIC_ERROR, HOUR, HttpError, MIN, fail, hideErrors, ipTag, isAddress, isLocal, publicHost, rateLimiter, readBody, sendJson } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LINKS = JSON.parse(readFileSync(path.join(HERE, "links.json"), "utf8"));
/** SendRH.com's public market figures, for the Trading Desk (market.mjs): one for both chains, they're the same figures. */
const market = createMarket({ site: LINKS.site });

/**
 * Builds one chain's SendRH half from an adapter (also what the tests use, with a stub adapter).
 *   o.adapter   a chain adapter (chain.mjs)
 *   o.abi       an ABI source (abi.mjs)
 *   o.dir       where its state lives (<save>/rh)
 *   o.keys      the save's keyring (default: <save>/keys, beside `dir`)
 */
export function createNet({ adapter, abi, dir, keys = openKeyring(keyDirOf(path.dirname(dir))), log = () => {}, clock, intervals = {}, handleGuard = null, refuseWallet = null, watchHandles = false, visitorOf = null, mediaOpts = {}, alertOpts = {} }) {
  const chain = rhChain(adapter, abi);
  const db = openDb(dir, keys);
  const limit = rateLimiter(clock);
  const opts = clock ? { clock } : {};
  const purse = createPurse({ db, chain, log, ...opts });
  chain.setPurse(purse);
  let bell;
  const notify = (account, row) => bell?.notify(account, row);
  const content = createContent({ db, chain, limit, notify, keys, ...opts });
  bell = createBell({ db, chain, content, limit, keys, ...opts });
  const media = createMedia({ db, chain, limit, dir, keys, notify, canRead: (row, viewer) => content.canRead(row, viewer), refuseWallet, ...opts, ...mediaOpts });
  const alerts = createAlerts({ db, chain, bell, content, limit, keys, ...opts, ...alertOpts });
  // the public practice world's name rule after the fact (gate/handle-watch.mjs judges what this records)
  const handles = watchHandles ? createHandleLog({ db, net: adapter.net, ...opts }) : null;
  const noteMove = handles ? (hash, note) => handles.noteMove(hash, note) : null;
  const sessions = createSessions({ db, keys, chain, limit, notify, handleGuard, refuseWallet, noteMove, ...opts });
  const keeper = createKeeper({ dir, keys, chain, adapter: arcadeAdapter(chain), log, tickMs: intervals.keeper ?? 2000, ...SEED_QUEUE[adapter.net], ...opts });
  const duties = createDuties({ db, chain, bell, purse, log, intervalMs: intervals.duties ?? (adapter.net === "testnet" ? 8000 : 2000), ...opts });
  let relay;
  // other halves built on this one (game/meta/: the Sendlings keeper, the world's looks) hear the same logs; a
  // listener's failure is its own (logged), never the walker's, so the cursor still moves
  const listeners = new Set();
  const toListeners = async (l, ev, ctx) => {
    for (const h of listeners) {
      try {
        await h(l, ev, ctx);
      } catch (e) {
        log(`indexer listener: ${e.message}`);
      }
    }
  };
  // the bell's and post alerts' high-water marks: never below what the walker already handled (a replay rings nothing)
  const handledUpTo = (block) => (bell.handledUpTo(block, adapter.net), alerts.handledUpTo(block, adapter.net), handles?.handledUpTo(block));
  const indexer = createIndexer({ db, chain, handlers: [content.onLog, media.onLog, alerts.onLog, bell.onLog, keeper.onLog, duties.onLog, (l, ev) => relay?.onLog(l, ev), ...(handles ? [handles.onLog] : []), toListeners], intervalMs: intervals.indexer ?? (adapter.net === "testnet" ? 6000 : 1500), log, handledUpTo, track: handles ? [HANDLE_SET_TOPIC] : [], ...opts });
  // a relayed rename the name rule checked before the move: noted, so the check after the fact keeps it (round 6, V5)
  relay = createRelay({ db, chain, limit, purse, handleGuard, noteMove, onSent: () => setTimeout(() => indexer.poke(), adapter.net === "testnet" ? 1500 : 50), ...opts });
  let chores = null;
  let roleChecked = false;

  /** The practice chain's owner is the player's account 0, which the server signs for: it names the operator itself. */
  async function ensureOperatorRole() {
    if (roleChecked || adapter.net !== "local") return;
    const w = await chain.ready();
    if (!w?.diamond || !pick(chain, NAMES.isOperator) || !pick(chain, NAMES.setOperator)) return;
    roleChecked = true;
    const op = chain.operator();
    if (!op || (await isOperator(chain, op))) return;
    try {
      await chain.send(pick(chain, NAMES.setOperator), [op, true], "owner");
      log(`SendRH: named ${op} (practice account 9) the operator`);
    } catch (e) {
      log(`SendRH: could not name the operator: ${e.message}`);
    }
  }

  return {
    net: adapter.net,
    chain,
    /** Is `address` one the game itself holds (refuseWallet: the practice chain's published accounts on the public game)? */
    held: (address) => Boolean(refuseWallet && refuseWallet(address)),
    db,
    keys,
    limit,
    clock: clock ?? Date.now,
    sessions,
    content,
    media,
    alerts,
    bell,
    relay,
    keeper,
    indexer,
    duties,
    purse,
    handles,
    /** The practice visitor of a request (the public game's: gate/index.mjs visitorOf), or null. */
    visitorOf: (req) => (visitorOf ? visitorOf(req) : null),
    /** H7 (round 7): the handle log's walked-to mark set at the walker's saved cursor now, if it has none (the upgrade's hook). */
    markHandles: () => (handles ? indexer.markTracked(HANDLE_SET_TOPIC) : false),
    ensureOperatorRole,
    /** Hears every log the walker reads, decoded, in block order, from now on: (log, ev, ctx) => Promise. Returns an unsubscribe. */
    listen(h) {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    start() {
      indexer.start();
      keeper.start();
      duties.start();
      chores = setInterval(() => {
        try {
          content.prune();
          media.prune();
          sessions.sweep();
        } catch (e) {
          log(`SendRH chores: ${e.message}`);
        }
      }, MIN);
      chores.unref?.();
      ensureOperatorRole().catch(() => {});
    },
    async stop() {
      clearInterval(chores);
      await indexer.stop();
      await keeper.stop();
      await duties.stop();
      db.close();
    },
  };
}

/**
 * The caller, for rate limits: util.ipTag, a tag of the socket's address, or behind Cloudflare's tunnel
 * (public mode, game/PUBLIC.md) of the tunnel's CF-Connecting-IP, believed only from a loopback peer. Never
 * the address itself: the tag's key lives in memory and changes every UTC day (game/PRIVACY.md). The routes
 * that must stay on this machine check isLocal(), which refuses any request carrying a proxy header.
 */
const ip = (req) => ipTag(req);
/** R1: a wallet the game itself holds (the practice chain's published accounts on the public game) never joins a Send ID. */
const HELD_WALLET = "this wallet belongs to the game itself (its key is published): it can't be linked to a Send ID here";
const HELD_UNLINK = "this wallet belongs to the game itself (its key is published): it stays in the Send ID that holds it, where nobody else can link it";
/** R1: an operator call carrying a signature one of the game's own published keys made is refused before it is sent. */
async function refuseHeldSigner(n, data) {
  const diamond = await n.chain.diamond();
  const hit = await heldRefusal(data, n.chain.operator() ?? diamond, { held: n.held, call: (d) => n.chain.adapter.rpc("eth_call", [{ to: diamond, data: d }, "latest"]) });
  if (hit) fail(403, hit.address === null ? hit.why : `that consent was signed by ${HELD_WORDS}`, { heldWallet: true, heldSigner: true });
}
/** rhVouchLink(account, consent) calldata, as glue.vouchLink sends it. */
const vouchLinkData = (c, account, consent) => c.encode(need(c, "vouchLink"), [account, consent]);
/** Who the wallet sign-in message names (EIP-4361): the public origin for a visitor through it, else this page's own host. */
export function siteOf(req) {
  const pub = publicHost();
  if (pub && !isLocal(req) && String(req.headers.host ?? "").toLowerCase() === pub) return { host: pub, uri: new URL(process.env.PUBLIC_ORIGIN).origin };
  const host = String(req.headers.host ?? "");
  return { host, uri: `http://${host}` };
}
/** Email sign-up on the public site waits for a privacy notice (PUBLIC_EMAIL=1 opens it); this machine's page always has it. */
const emailOpen = (req) => !process.env.PUBLIC_ORIGIN || isLocal(req) || process.env.PUBLIC_EMAIL === "1";
/** At most this many rhArcadeBoardHint pages in one Rocket Riders board walk. */
const BOARD_WALK_PAGES = 32;

/**
 * /api/rh/status: its chain half (is the diamond there, which of ~50 functions are deployed, is the operator named) is
 * about 50 chain lookups, so it is read once in cacheMs for everyone who asks (and once at a time: askers in the same
 * moment share the one reading); none of it changes faster than a deploy.
 */
export const STATUS = { cacheMs: 10_000, perMin: 600, indexerError: "the indexer hit an error (its text is in this machine's log)" };
const statusCache = new WeakMap(); // net → { at, body, busy }
async function statusOf(n, clock = n.clock ?? Date.now) {
  const c = statusCache.get(n) ?? statusCache.set(n, { at: -Infinity, body: null, busy: null }).get(n);
  if (c.body && clock() - c.at < STATUS.cacheMs) return c.body;
  c.busy ??= (async () => {
    const w = await n.chain.ready().catch(() => null);
    const have = {};
    for (const [k, v] of Object.entries(NAMES)) {
      const name = pick(n.chain, v);
      have[k] = name ? { name, deployed: w?.diamond ? await n.chain.deployed(name) : false } : null;
    }
    const op = n.chain.operator();
    let operatorRole = null;
    if (w?.diamond && op && have.isOperator?.deployed) operatorRole = await isOperator(n.chain, op).catch(() => null);
    c.body = { net: n.net, ready: !!w?.diamond, diamond: w?.diamond ?? null, operator: op, operatorRole, functions: have };
    c.at = clock();
    return c.body;
  })().finally(() => (c.busy = null));
  return c.busy;
}

/** The routes, for one chain's half. Answers false when the path is not SendRH's. */
export async function route(n, req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const ok = (body, headers) => sendJson(res, 200, body, headers);
  const body = () => readBody(req);
  const S = n.sessions;

  // --- what is here ---------------------------------------------------------------
  if (m === "GET" && p === "/api/rh/status") {
    // a page asks once as it opens (for the operator's address: rh.js, sendlings/chain.js, the ID Office); STATUS.perMin
    // a minute an address is a whole school opening the game at once, several times over
    if (!n.limit(`status:${ip(req)}`, STATUS.perMin, MIN)) fail(429, "the game's status was asked for too often from this connection: try again in a minute");
    const chainPart = await statusOf(n);
    const indexer = n.indexer.status(), keeper = n.keeper.status();
    // this machine sees all of it; a visitor sees that the indexer has an error (never its text, which can name a
    // node's address) and the keeper's health and queue depth (never its seeds, backlog or last tick)
    const mine = isLocal(req);
    return ok({
      ...chainPart,
      indexer: mine ? indexer : { ...indexer, error: indexer.error ? STATUS.indexerError : null },
      keeper: mine ? keeper : { available: keeper.available, running: keeper.running, paused: keeper.paused, waiting: keeper.waiting },
      duties: n.duties.pending(),
      ...(n.handles ? { handles: n.handles.counts() } : {}),
    });
  }
  if (m === "GET" && p === "/api/rh/links") return ok(LINKS);
  // the Trading Desk's figures, SendRH.com's own (market.mjs): to look at only, never read by a contract
  if (m === "GET" && p === "/api/rh/market") {
    if (!n.limit(`market:${ip(req)}`, MARKET.perMin, MIN)) fail(429, "slow down");
    return ok(await market.read());
  }
  // Rocket Run's keeper: its health and queue depth for anyone; the per-flight details for this machine only.
  // Neither ever holds a flight's crash time before its reveal (keeper.mjs).
  if (m === "GET" && p === "/api/rh/keeper") {
    if (url.searchParams.get("detail")) {
      if (!isLocal(req)) fail(403, "the keeper's details are for this machine only");
      return ok({ ...n.keeper.details(), purse: n.purse.status() });
    }
    return ok(n.keeper.status());
  }
  // founders' invite posts (RhCommunityInvite), for the walls to show as the founder's post
  if (m === "GET" && p === "/api/rh/invites") return ok({ invites: n.duties.invites({ before: url.searchParams.get("before"), limit: url.searchParams.get("limit") }) });
  // the page's own move just landed (a launch, a cash-out, a post signed in the wallet): read the chain now, not at the next poll
  if (m === "POST" && p === "/api/rh/poke") {
    if (!n.limit(`poke:${ip(req)}`, 60, MIN)) fail(429, "slow down");
    return ok({ ok: true, handled: await n.indexer.poke() });
  }

  // --- sessions -------------------------------------------------------------------
  if (m === "GET" && p === "/api/rh/me") {
    const r = await S.me(req);
    return sendJson(res, r.status, r.body, r.headers);
  }
  if (m === "POST" && p === "/api/rh/auth/nonce") {
    if (!n.limit(`wnonce:${ip(req)}`, 60, 15 * MIN)) fail(429, "slow down");
    const b = await body();
    // the challenge is this browser's (a short-lived pre-session cookie), so nobody else's requests can evict it
    const pre = S.preSession(req);
    return ok({ message: await S.challenge(b.address, b.purpose, siteOf(req), pre) }, { "Set-Cookie": pre.setCookie });
  }
  if (m === "POST" && p === "/api/rh/auth/wallet") {
    if (!n.limit(`wverify:${ip(req)}`, 60, 15 * MIN)) fail(429, "slow down");
    const b = await body();
    const r = await S.walletSignIn(b.address, b.signature, S.browserOf(req), siteOf(req).host);
    return ok({ ok: true, wallet: r.wallet, account: r.account, signedUp: r.account > 0 }, { "Set-Cookie": S.cookie(r.token) });
  }
  if (m === "POST" && p === "/api/rh/auth/register") {
    if (!emailOpen(req)) fail(403, "email sign-up isn't open on the public site yet: sign in with a wallet", { emailClosed: true });
    const r = await S.register(await body(), ip(req));
    return ok({ ok: true, username: r.username, account: r.account, newAccount: true, ...(r.emailNotAdded ? { emailNotAdded: true } : {}) }, { "Set-Cookie": S.cookie(r.token) });
  }
  if (m === "POST" && p === "/api/rh/auth/login") {
    const r = await S.login(await body(), ip(req));
    if (r.twofa) return ok({ twofa: r.twofa, pending: r.pending });
    return ok({ ok: true, username: r.username, account: r.account }, { "Set-Cookie": S.cookie(r.token) });
  }
  if (m === "POST" && p === "/api/rh/auth/login/totp") {
    const r = await S.loginTotp(await body(), ip(req));
    return ok({ ok: true, username: r.username, account: r.account }, { "Set-Cookie": S.cookie(r.token) });
  }
  if (m === "POST" && p === "/api/rh/auth/logout") {
    const s = S.current(req);
    if (s && !s.stale) S.logout(s);
    return ok({ ok: true }, { "Set-Cookie": S.clearCookie() });
  }
  if (p === "/api/rh/auth/sessions" && (m === "GET" || m === "DELETE")) {
    const s = S.requireSession(req);
    await S.accountFor(s);
    return m === "GET" ? ok({ sessions: S.list(s) }) : ok({ ok: true, endedOthers: S.endOthers(s) });
  }
  if (p === "/api/rh/auth/verify" && m === "POST") {
    const s = S.requireSession(req);
    await S.accountFor(s);
    const b = await body().catch(() => ({}));
    await S.requireOwnership(s, b);
    return ok({ ok: true, sudoUntil: s.sudo_until });
  }
  if (p === "/api/rh/auth/verify/keep" && m === "POST") {
    const s = S.requireSession(req);
    if (!n.limit(`sudokeep:${s.token}`, 30, HOUR)) fail(429, "slow down");
    const until = S.keepSudo(s);
    return ok(until ? { ok: true, sudoUntil: until } : { ok: false, sudoUntil: null });
  }
  if (p === "/api/rh/auth/verify" && m === "DELETE") {
    S.endSudo(S.requireSession(req));
    return ok({ ok: true, sudoUntil: null });
  }
  if (m === "POST" && p === "/api/rh/2fa/totp/setup") {
    const s = S.requireSession(req);
    await S.accountFor(s);
    return ok(await S.totpSetup(s, await body().catch(() => ({}))));
  }
  if (m === "POST" && p === "/api/rh/2fa/totp/enable") {
    const s = S.requireSession(req);
    await S.accountFor(s);
    return ok(S.totpEnable(s, await body()));
  }
  if (m === "POST" && p === "/api/rh/2fa/disable") {
    const s = S.requireSession(req);
    await S.accountFor(s);
    return ok(await S.totpDisable(s, await body()));
  }
  if (m === "POST" && p === "/api/rh/account/password") {
    const s = S.requireSession(req);
    await S.accountFor(s);
    return ok(await S.changePassword(s, await body()));
  }
  // A6 for a vouched account: link a wallet with that wallet's EIP-712 consent; the owner proves it is them first.
  // Never one of the game's own wallets, nor a consent one of them signed (R1: their keys are published)
  if (m === "POST" && p === "/api/rh/account/link") {
    const { s, account } = await S.requireAccount(req);
    if (!S.loginOf(s)) fail(400, "a wallet account links more wallets by signing with them on-chain");
    const b = await body();
    if (!n.limit(`link:${account}`, 10, HOUR)) fail(429, "slow down");
    await S.requireOwnership(s, b);
    if (!isAddress(b.wallet)) fail(400, "wallet must be an address");
    if (n.held(b.wallet)) fail(403, HELD_WALLET, { heldWallet: true });
    const consent = { wallet: getAddress(b.wallet), deadline: BigInt(b.deadline ?? 0), signature: b.signature };
    await refuseHeldSigner(n, vouchLinkData(n.chain, account, consent));
    const hash = await vouchLink(n.chain, { account, ...consent });
    return ok({ hash });
  }

  // what the new wallet signs for that link: the RhLink typed data at its current consent nonce
  if (m === "GET" && p === "/api/rh/account/link") {
    const { s, account } = await S.requireAccount(req);
    if (!S.loginOf(s)) fail(400, "a wallet account links more wallets by signing with them on-chain");
    const wallet = url.searchParams.get("wallet");
    if (!isAddress(wallet)) fail(400, "wallet must be an address");
    if (n.held(wallet)) fail(403, HELD_WALLET, { heldWallet: true });
    const deadline = Number(url.searchParams.get("deadline") ?? Math.floor((await n.chain.now()) + 600));
    return ok(await linkTypedData(n.chain, { account, wallet, deadline }));
  }
  // the other two doors for a vouched account: an offer the wallet accepts itself (rhLinkAccept, 10 min), and unlinking
  if (m === "POST" && (p === "/api/rh/account/offer" || p === "/api/rh/account/unlink")) {
    const { s, account } = await S.requireAccount(req);
    if (!S.loginOf(s)) fail(400, "a wallet account manages its wallets by signing with them on-chain");
    const b = await body();
    if (!n.limit(`link:${account}`, 10, HOUR)) fail(429, "slow down");
    await S.requireOwnership(s, b);
    if (!isAddress(b.wallet)) fail(400, "wallet must be an address");
    if (p.endsWith("offer") && n.held(b.wallet)) fail(403, HELD_WALLET, { heldWallet: true });
    // round 6 (the coordinator's decision 3): nor unlinking one (a link made before the rule reached the world, U12): a
    // published wallet out of a Send ID is a wallet anyone could link into theirs (game/gate/published-guard.mjs)
    if (p.endsWith("unlink") && n.held(b.wallet)) fail(403, HELD_UNLINK, { heldWallet: true });
    const hash = await (p.endsWith("offer") ? vouchOffer : vouchUnlink)(n.chain, { account, wallet: b.wallet });
    return ok({ hash });
  }

  // A move that must land in a later block than the last one (a ghost's reveal after its commit) on a
  // chain that only mines when something is sent (the local stand-in, an idle testnet): the operator
  // sends itself nothing so a new block exists. Signed-in accounts only, and rate-limited: one every 3 s a Send ID
  // (one every 1.5 s in all), and today's budgets (purse.mjs NUDGE_ACCOUNT_DAY_MAX a Send ID, NUDGE_GLOBAL_DAY_MAX in
  // all). The operator pays, so it is spent like a settle (T5 of the a00ccec check): never under SETTLE_FLOOR, the
  // reserve kept for Rocket Run's reveals (503, nothing sent). The one global slot is taken last, only by a request
  // that will send (U20 of the e099c46 check): a Send ID over its daily budget, or a request the floor stops, never
  // takes it from a player whose block is needed.
  if (m === "POST" && p === "/api/rh/nudge") {
    const { account } = await S.requireAccount(req);
    if (!n.limit(`nudge:${account}`, 1, 3000)) fail(429, "a block is on its way: try again in a moment");
    if (!(await n.purse.allows(NUDGE_FN))) fail(503, "the operator is low on test ETH: blocks aren't made on request until it is topped up (what is left is kept for Rocket Run's reveals)", { floor: true });
    const took = n.purse.nudgeTake(account);
    if (!took.ok) fail(429, took.which === "account" ? `that's today's ${NUDGE_ACCOUNT_DAY_MAX} blocks on request for your Send ID: come back tomorrow (UTC)` : "the game server has made all the blocks it makes on request today: come back tomorrow (UTC)", { daily: true, global: took.which === "global" });
    if (!n.limit("nudge:all", 1, 1500)) {
      took.refund(); // someone else's block is on its way: today's budgets don't count this one
      fail(429, "a block is on its way: try again in a moment");
    }
    const made = await n.chain.nudge().catch(() => false);
    if (!made) took.refund();
    return ok({ ok: made });
  }

  // --- the relay ------------------------------------------------------------------
  if (m === "POST" && p === "/api/rh/relay") {
    const { account } = await S.requireAccount(req);
    const b = await body();
    return ok(await n.relay.relay(account, b.data, { ip: ip(req), visitor: n.visitorOf(req) }));
  }

  // Rocket Riders board: the server walks the insert hint (ARCADE.md) and relays rhRocketBoard(on, hint)
  if (m === "POST" && p === "/api/rh/rocket/board") {
    const { account } = await S.requireAccount(req);
    const on = (await body()).on !== false;
    // each walk is up to BOARD_WALK_PAGES chain reads: as many walks as the relay allows toggles (20 per 10 min)
    if (!n.limit(`boardwalk:${account}`, 20, 10 * MIN)) fail(429, "slow down: at most 20 board changes per 10 min");
    try {
      return ok(await n.relay.relay(account, await rocketBoardData(n.chain, account, on, BOARD_WALK_PAGES), { ip: ip(req), visitor: n.visitorOf(req) }));
    } catch (e) {
      if (e.refusal?.name !== "RhRocketBoardHint") throw e;
      return ok(await n.relay.relay(account, await rocketBoardData(n.chain, account, on, BOARD_WALK_PAGES), { ip: ip(req), visitor: n.visitorOf(req) })); // the board moved under the hint: read a fresh one
    }
  }

  // --- the content store ------------------------------------------------------------
  const viewer = async () => {
    const s = S.current(req);
    return s && !s.stale ? S.accountFor(s) : 0;
  };
  if (m === "POST" && p === "/api/rh/content") {
    const { account } = await S.requireAccount(req);
    return ok(await n.content.put(account, await body()));
  }
  // reads: up to 100 hashes each, and a private space's answer from the chain is reused for a few seconds (content.mjs)
  const readLimit = () => {
    if (!n.limit(`contentget:${ip(req)}`, 600, MIN)) fail(429, "slow down: too many reads of words");
  };
  if (m === "GET" && p === "/api/rh/content") {
    readLimit();
    return ok(await n.content.getMany(url.searchParams.get("hashes"), await viewer()));
  }
  // The cast's words (Sendy, Rugger…): the game server signs the cast's moves, so it keeps their words
  // too, under the same rules and limits as a player's. Only the world's own cast wallets, only once
  // they have a Send ID, and only for the game page on this machine: there is no session to ask for
  // (the cast has none), so a request from anywhere else is refused (isLocal; server.mjs checks too).
  if (m === "POST" && p === "/api/rh/cast/content") {
    if (!isLocal(req)) fail(403, "the cast's words are written by the game on this machine only");
    if (!n.limit("castwords", 600, HOUR)) fail(429, "the cast is writing too fast");
    const b = await body();
    const w = await n.chain.ready();
    const cast = (w?.cast ?? []).map((a) => String(a).toLowerCase());
    const who = String(b.cast ?? "").toLowerCase();
    if (!cast.includes(who)) fail(403, "only the game's cast can write here");
    const account = await accountOfWallet(n.chain, who);
    if (!account) fail(409, "that cast member has no Send ID yet");
    if (!n.limit(`castwords:${who}`, 120, HOUR)) fail(429, "the cast is writing too fast");
    return ok(await n.content.put(account, b));
  }
  const cm = /^\/api\/rh\/content\/(0x[0-9a-fA-F]{64})$/.exec(p);
  if (cm && m === "GET") {
    readLimit();
    const item = await n.content.get(cm[1], await viewer());
    return sendJson(res, item.deleted ? 410 : 200, item);
  }
  if (cm && m === "DELETE") {
    const { s, account } = await S.requireAccount(req);
    const moderator = await S.isModeratorSession(s, account);
    return ok(await n.content.remove(cm[1], account, { moderator }));
  }

  // --- pictures (media.mjs): uploads, the review gate, serving ------------------------------------------------
  /** The caller's session, Send ID and picture roles (this machine's own page reviews without a session). */
  const mediaWho = async () => {
    const s = S.current(req);
    const live = s && !s.stale ? s : null;
    const account = live ? await S.accountFor(live) : 0;
    return { s: live, account, role: await n.media.rolesOf(live, account, { local: isLocal(req) }) };
  };
  if (p === "/api/rh/media" && m === "POST") {
    const { s, account } = await S.requireAccount(req);
    if (!n.limit(`mediaup:${ip(req)}`, 30, HOUR)) fail(429, "slow down: too many pictures from here");
    const role = await n.media.rolesOf(s, account, { local: isLocal(req) });
    // every cap is asked before the picture is read
    return ok(await n.media.put(account, () => readPicture(req, n.media.limits.maxBytes), { use: url.searchParams.get("use") ?? "post", role, ip: ip(req) }));
  }
  if (p === "/api/rh/media" && m === "GET") {
    readLimit();
    const { account, role } = await mediaWho();
    return ok(await n.media.info(url.searchParams.get("hashes"), account, role));
  }
  if (p === "/api/rh/media/review" && (m === "GET" || m === "POST")) {
    const { s, role } = await mediaWho();
    if (!s && !isLocal(req)) fail(401, "sign in first");
    if (m === "GET") return ok(role.reviewer ? n.media.queue() : { reviewer: false, items: [] });
    if (!role.reviewer) fail(403, "only the owner reviews pictures");
    const b = await body();
    return ok(n.media.decide(b.hash, b.decision, b.reason, role));
  }
  const mh = /^\/api\/rh\/media\/(0x[0-9a-fA-F]{64})$/.exec(p);
  if (mh && m === "GET") {
    if (!n.limit(`mediaget:${ip(req)}`, 600, MIN)) fail(429, "slow down: too many pictures");
    const { account, role } = await mediaWho();
    // a 304 is answered from the row (nothing read); a 200 spends the address's bytes a minute
    const f = await n.media.file(mh[1], account, role, {
      ifNoneMatch: String(req.headers["if-none-match"] ?? "") || null,
      budget: (bytes) => n.limit(`mediabytes:${ip(req)}`, n.media.limits.bytesPerMin, MIN, bytes),
    });
    const headers = pictureHeaders(f);
    if (f.notModified) {
      const { "content-length": _, "content-type": __, ...rest } = headers;
      res.writeHead(304, rest);
      return void res.end();
    }
    res.writeHead(200, headers);
    return void res.end(f.bytes);
  }
  if (mh && m === "DELETE") {
    const { s, account } = await S.requireAccount(req);
    return ok(await n.media.remove(mh[1], account, await n.media.rolesOf(s, account, { local: isLocal(req) })));
  }

  // --- post alerts (alerts.mjs): "tell me when this person posts" ------------------------------------------
  if (p === "/api/rh/alerts" && m === "GET") {
    const { account } = await S.requireAccount(req);
    return ok(n.alerts.list(account));
  }
  if (p === "/api/rh/alerts" && m === "POST") {
    const { account } = await S.requireAccount(req);
    const b = await body();
    return ok(await n.alerts.set(account, b.account, b.on !== false));
  }

  // --- the bell and mutes ---------------------------------------------------------------
  if (p === "/api/rh/notifications" && m === "GET") {
    const { account } = await S.requireAccount(req);
    return ok(n.bell.list(account));
  }
  if (p === "/api/rh/notifications/read" && m === "POST") {
    const { account } = await S.requireAccount(req);
    const b = await body().catch(() => ({}));
    return ok({ ok: true, marked: n.bell.markRead(account, b.ids) });
  }
  const nm = /^\/api\/rh\/notifications(?:\/(\d+))?$/.exec(p);
  if (nm && m === "DELETE") {
    const { account } = await S.requireAccount(req);
    return ok({ ok: true, cleared: n.bell.clear(account, nm[1]) });
  }
  if (p === "/api/rh/mutes" && m === "GET") {
    const { account } = await S.requireAccount(req);
    return ok({ muted: n.bell.mutes(account) });
  }
  if (p === "/api/rh/mutes" && m === "POST") {
    const { account } = await S.requireAccount(req);
    return ok(n.bell.mute(account, (await body()).account, true));
  }
  const mm = /^\/api\/rh\/mutes\/(\d+)$/.exec(p);
  if (mm && m === "DELETE") {
    const { account } = await S.requireAccount(req);
    return ok(n.bell.mute(account, mm[1], false));
  }
  return false;
}

/** Answers one /api/rh/... request for a chain's half: the route, or the error as JSON. */
export async function serve(n, req, res, url, log = () => {}) {
  try {
    await n.chain.ready().catch(() => null);
    const done = await route(n, req, res, url);
    if (done === false) sendJson(res, 404, { error: "no such SendRH route" });
  } catch (e) {
    if (e instanceof HttpError) sendJson(res, e.status, { error: e.message, ...(e.extra ?? {}) });
    else {
      log(`${req.method} ${url.pathname}: ${e.message}`);
      // a JSON-RPC error from the chain (negative code) is the chain's trouble, not ours
      sendJson(res, typeof e.code === "number" && e.code < 0 ? 502 : 500, { error: hideErrors(req) ? GENERIC_ERROR : e.message });
    }
  }
}

/**
 * The game server's SendRH half for both chains.
 *   o.local    { dir, rpc, serialized, sendTransaction, accounts, world }   (server.mjs)
 *   o.watchHandles  record the practice world's RhHandleSet for gate/handle-watch.mjs (public mode with the practice world)
 *   o.testnet  { stateDir, upstream, signedSend, world }                    (testnet.mjs)
 *   o.artifactsDir, o.extraAbis () => Promise<abi[]>
 */
export function createRh(o) {
  const log = o.log ?? ((...a) => console.log(`[sendrh ${new Date().toISOString().slice(11, 19)}]`, ...a));
  const abi = abiSource({ artifactsDir: o.artifactsDir, extra: o.extraAbis });
  const nets = {};
  const closed = new Set();

  function make(net) {
    if (net === "local") {
      // the practice world: the public game's name rule (before a move, and after it: watchHandles), its own wallets refused
      return createNet({ adapter: localAdapter(o.local), abi, dir: o.local.dir(), log, handleGuard: o.handleGuard ?? null, refuseWallet: o.refuseWallet ?? null, watchHandles: Boolean(o.watchHandles), visitorOf: o.visitorOf ?? null });
    }
    return createNet({ adapter: testnetAdapter(o.testnet), abi, dir: path.join(o.testnet.stateDir, "rh"), log });
  }
  function get(net) {
    if (closed.has(net)) throw new HttpError(503, "the world is being reset: try again in a moment");
    if (!nets[net]) {
      nets[net] = make(net);
      nets[net].start();
    }
    return nets[net];
  }

  return {
    /** Handles /api/rh/...; answers false for any other path. */
    async handle(req, res, url, net) {
      if (!url.pathname.startsWith("/api/rh/")) return false;
      let n;
      try {
        n = get(net);
      } catch (e) {
        sendJson(res, e.status ?? 500, { error: e.message });
        return true;
      }
      await serve(n, req, res, url, log);
      return true;
    },
    /** Starts a chain's background work (the indexer, the keeper) without waiting for a request. */
    start(net) {
      closed.delete(net);
      get(net);
    },
    /** Stops and closes a chain's half (before its save folder is moved by a reset). */
    async close(net) {
      closed.add(net);
      const n = nets[net];
      delete nets[net];
      await n?.stop();
    },
    /** The chain moved (a send landed, or the time machine jumped): look now. */
    poke(net) {
      const n = nets[net];
      n?.indexer.poke();
      n?.keeper.poke();
      n?.duties.poke();
    },
    operator: (net) => (net === "local" ? localAdapter(o.local).address("operator") : testnetAdapter(o.testnet).address("operator")),
    /** One chain's half (its sessions, chain and store), started if it was not; 503 while a reset closes it. For game/meta/. */
    net: (net) => get(net),
    async stopAll() {
      for (const net of Object.keys(nets)) await this.close(net);
    },
    nets,
  };
}
