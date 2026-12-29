/**
 * Public mode (game/PUBLIC.md): the game served to visitors through a public origin (Cloudflare's
 * tunnel to this machine), wired into game/server.mjs. Off unless PUBLIC_ORIGIN is set; with it set,
 * this machine's own page (127.0.0.1 / localhost) still plays exactly as before, and a visitor gets:
 *
 *   http.mjs      the Host/Origin rule, security headers, Secure session cookies, caching, quiet errors
 *   rpc.mjs       /rpc and /rpc/testnet as a read-only allowlist with rate limits and a shared cache
 *   cast.mjs      the cast's moves: a signed-in Send ID, the game's own targets and calls, budgets
 *   visitors.mjs  the shared practice world: an account of their own, funded once, signed for here
 *   saves.mjs     progress keyed by who they are, never by a parameter
 *   handle-watch.mjs  every @handle the chain's events show (whichever transaction set it), judged by the SendRH.com
 *                 name rule after the fact; a member's name held by someone else taken back by the operator
 *
 * Every move to the diamond, the visitor's own or the cast's, is canonical calldata (sendrh/canonical.mjs, round 4).
 *
 *   GET  /api/config          { public, origin, practice, email, testnetReady, sendlings, build, refresh? }: what the page offers
 *                             (build: the commit this server runs, or null; a page on another build refreshes itself)
 *                             (sendlings: { local, testnet }, the Sendlings group's modules each world has;
 *                             refresh: { at, note? }, a planned refresh of the practice world, config.mjs refreshNotice)
 *   GET  /api/visitor         this browser's practice account, if it has one
 *   POST /api/visitor         makes it (or returns it) and funds it once
 *   POST /api/visitor/claim   after a practice email sign-in: keep this account with the login
 *   POST /api/visitor/signout {everywhere?, stay?, forget?}  signs the account's cookie out (visitorRoute)
 *   POST /api/vr-report       how a visit in VR went, from the page itself: one line in the log, never who, answered 204 (vr-report.mjs)
 *   POST /api/csp-report      a browser's report of what the page's policy refused: counted for the log, answered 204 (http.mjs)
 *   POST /api/owner/claim     { code }: the owner's one-time code makes this account @send (owner.mjs)
 *   GET  /api/sendrh/connect | /callback | /me | /badges   "Sign in with SendRH.com" (sendrh-connect.mjs)
 *   GET  /api/sendrh/picture/<name>                        a member's SendRH.com profile picture, fetched here (sendrh-connect.mjs)
 *   GET|POST /api/sendrh/wallet                            "Connect wallet (SendRH account)": the message, then its signature (sendrh-connect.mjs)
 *   POST /api/sendrh/post                                  a screenshot or clip to the player's own Send Wall (sendrh-connect.mjs)
 *
 * Always this machine's only, even for a signed-in visitor: the time machine, the reset, the cast's
 * words, the keeper's details, and the practice chain's owner and built-in accounts.
 */
import path from "node:path";
import { Interface, ZeroAddress, getAddress } from "ethers";
import { keyDirOf, openKeyring } from "../sendrh/keyring.mjs";
import { HOUR, HttpError, LIMIT, MIN, ipTag, isAddress, isLocal, lc, netTag, noteRefusal, rateLimiter, sendJson } from "../sendrh/util.mjs";
import { NON_CANONICAL, nonCanonical, nonCanonicalWords } from "../sendrh/canonical.mjs";
import { heldRefusal } from "../sendrh/signed.mjs";
import { ARTIFACTS, createArtifactAnswer } from "./artifacts.mjs";
import { CastRefusal, castTargets, createCastGuard } from "./cast.mjs";
import { refreshNotice } from "./config.mjs";
import { createHandleWatch } from "./handle-watch.mjs";
import { PUBLISHED_RECHECK_MS, WORLD_SETUP, createPublishedGuard } from "./published-guard.mjs";
import { CSP_REPORT, allowedRequest, cspReports, errorAnswer, guardResponse, pageScriptHashes, visitorCache } from "./http.mjs";
import { VR_REPORT, vrReports } from "./vr-report.mjs";
import { RpcRefusal, createRpcGate } from "./rpc.mjs";
import { createSaveStore, saveLimits, testnetSaveKey } from "./saves.mjs";
import { MACHINE_ONLY_CALLS, createOwner } from "./owner.mjs";
import { SEND_ID_IS_SENDRH, createSendrhConnect } from "./sendrh-connect.mjs";
import { sendIdTimes } from "./stats.mjs";
import { createVisitors } from "./visitors.mjs";

/** The Sendlings group's modules and Bazaar Offers (contracts/sendlings/SENDLINGS.md), in lib/world.json's order. */
export const SENDLINGS_GROUP = ["sendling", "rental", "offers", "wardrobe", "workshop", "prizeDraw", "rally", "sendlingPocket"];
/** Which of them a world's manifest has (a world built before them, until PRACTICE_UPGRADE cuts them in: none). */
export const sendlingsIn = (w) => SENDLINGS_GROUP.filter((id) => w?.modules && Object.hasOwn(w.modules, id));

/** Routes a visitor never reaches: [test, why]. */
const MACHINE_ONLY = [
  [(p) => p === "/api/time", "the time machine is the game computer's own: the shared practice world runs on real time"],
  [(p) => p === "/api/reset", "only the game's own computer can start the practice world again"],
  [(p) => p === "/api/rh/cast/content", "the cast's words are written by the game on its own computer"],
  [(p, url) => p === "/api/rh/keeper" && url.searchParams.get("detail"), "the keeper's details are for the game's own computer"],
];
/** Paths whose answer depends on the practice chain when ?net isn't testnet. */
const PRACTICE_PATH = (p) => p === "/rpc" || p === "/api/world" || p === "/api/state" || p === "/api/progress" || p.startsWith("/api/rh/") || p.startsWith("/api/visitor") || p.startsWith("/api/owner") || p.startsWith("/api/sendrh/");
export const PRACTICE_PRIVATE = "the practice chain is only on the game's own computer: play the Robinhood Chain Testnet here";

const hex = (n) => "0x" + BigInt(n).toString(16);
// the published accounts' guard (published-guard.mjs): how long a full check stands, and the refusal's words
export { PUBLISHED_RECHECK_MS, WORLD_SETUP };
const revertDataOf = (e) => (typeof e?.data === "string" ? e.data : typeof e?.data?.data === "string" ? e.data.data : undefined);

async function readJsonBody(req, max) {
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) throw new HttpError(415, "send application/json");
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, "body too large");
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
  } catch {
    throw new HttpError(400, "the body is not JSON");
  }
}

/**
 * @param o.cfg       gate/config.mjs readConfig()
 * @param o.port      the server's port (this machine's own Host is 127.0.0.1:port / localhost:port)
 * @param o.index     the page's index.html (its inline import map's CSP hash)
 * @param o.practice  { rpc, accounts, serialized, sendTransaction, fund, world, saveDir, saveId, poke }
 * @param o.testnet   { world, read, fresh, castMove, readPlayer, writePlayer, stateDir } (read: testnet.mjs's cached reads; fresh: its upstream)
 * @param o.rh        game/sendrh createRh(): each net's sessions
 * @param o.artifacts () => Promise<{ world, contracts }> (server.mjs gameArtifacts)
 */
/** (meta/realm.mjs LANDS_CLOSED: the same words) */
const LANDS_CLOSED = "Coming soon: this land isn't open yet.";

export function createGate(o) {
  const cfg = o.cfg;
  const scriptHashes = pageScriptHashes(o.index);
  const P = o.practice;
  const T = o.testnet;
  let visitors = null;
  let practiceSaves = null;
  let idTimes = null; // when each practice account took its Send ID (stats.mjs), for the site's numbers
  const limits = saveLimits(cfg);
  const log = o.log ?? (() => {});
  const clock = o.clock ?? Date.now;

  const isVisitor = (req) => cfg.public && !isLocal(req);
  const limit = rateLimiter(clock); // the gate's own per-address counts (whole copies of /api/artifacts)
  const csp = cspReports({ limit, log: (line) => log(line), origin: cfg.origin ?? "" }); // what browsers say the page's policy refused: a log line a minute a kind
  const vr = vrReports({ limit, log: (line) => log(line) }); // how a visit in a headset went: a log line each
  const artifactAnswer = createArtifactAnswer({ artifacts: o.artifacts, build: o.build ?? null });
  const sockets = new Map();
  /** Send Tournaments' sockets are counted on their own, to the same numbers: a player in one has it open beside their game's. */
  const tally = (req) => (String(req.url).split("?")[0] === "/api/rh/tournaments" ? "t:" : "");
  /** The page carries a live SendRH session (either chain's): its sockets are a Send ID's, not a guest's. */
  const signedIn = (req) =>
    ["local", "testnet"].some((n) => {
      try {
        const s = o.rh.net(n).sessions.current(req);
        return Boolean(s && !s.stale);
      } catch {
        return false;
      }
    }); // a visitor's address tag (util.ipTag) -> world sockets open
  // each save's keyring (game/sendrh/keyring.mjs), asked for each time: a reset on this machine starts a new one
  const practiceKeys = () => openKeyring(keyDirOf(P.saveDir()));
  const testnetKeys = () => openKeyring(keyDirOf(T.stateDir));
  const openVisitors = () => (visitors ??= createVisitors({ dir: path.join(P.saveDir(), "visitors"), cfg, keys: practiceKeys(), chain: { world: P.world, rpc: P.rpc, fund: P.fund, send: (tx) => P.serialized(() => P.sendTransaction(tx)) }, log, ownerWallet: () => owner.wallet() }));
  // @send, the practice world's one owner (owner.mjs): set up on the first page load after a (re)build
  // the published accounts' own step (game/published.mjs) waits out a SendRH.com outage instead of reading it as a no (U13)
  const owner = createOwner({
    practice: P,
    log,
    clock,
    handleGuard: (h) => connect.handleGuard(h, {}, { outage: "throw" }),
    // the cast's names in ONE ask of sendrh.com, not one each (round 7: the V18 side effect)
    nameCheck: (hs) => (connect.enabled() ? connect.checkNames(hs, { guard: true }) : null),
    retryMs: o.publishedRetryMs,
  });
  // V25: the owner's marks on the Owner's desk (an RhHouseSet the log walker reads) record world.json `published` again at
  // once, so every page's lists follow the owner's lever (a reset's new SendRH half is heard as soon as a page asks)
  let houseNet = null;
  const hearHouse = () => {
    try {
      const n = o.rh?.net?.("local");
      if (!n?.listen || n === houseNet) return;
      houseNet = n;
      n.listen((l, ev) => void (ev?.name === "RhHouseSet" && owner.houseChanged())); // never awaited by the walker: P3
    } catch (e) {
      log(`practice: the house record won't follow the owner's marks until the next start: ${e.message ?? e}`);
    }
  };
  const ensureOwner = () => (cfg.practice ? (hearHouse(), owner.ensure().catch((e) => log(`practice: @send isn't set up yet: ${e.message ?? e}`))) : null);
  // "Sign in with SendRH.com" (sendrh-connect.mjs): one account on both, and members' @handles kept for them
  /** What a visitor with no account is told: SendRH.com is the way in where it's set up (the owner, 2026-12-15). */
  const noAccountYet = () => (connect.enabled() ? "sign in with SendRH.com first: your Send ID is your SendRH.com account" : "start a practice game first: the game makes you an account");
  const connect = createSendrhConnect({ cfg, practice: P, visitors: () => openVisitors(), keys: practiceKeys, log, noteMove: (hash, note) => handleWatch.noteMove(hash, note) });
  // every @handle the chain's events show, judged after the fact (round 5's G2: handle-watch.mjs), outside the queue
  const handleWatch = createHandleWatch({ net: () => o.rh.net("local"), connect, practice: P, visitors: () => openVisitors(), cfg, log, clock });
  /**
   * V1 of round 6: a visitor whose moves set too many members' names today makes no more moves until 00:00 UTC; round 7
   * (H1, H2, H4): names still waiting to be judged count too, a network past its allowance holds only its visitors whose
   * moves set one, and the owner and moderators are never held (handle-watch.mjs refusal). Called before a move and again
   * inside its queue turn.
   */
  const namesHeld = async (v, ip) => {
    const why = await handleWatch.refusal(v?.id ?? null, ip, { address: v?.address ?? null });
    if (why) throw new RpcRefusal(3, why, { preflight: true, refusal: { name: "NamesTakenBack", message: why } });
  };
  const saves = () => (practiceSaves ??= createSaveStore({ dir: path.join(P.saveDir(), "visitors", "saves"), keys: practiceKeys() }));

  const facets = async () => {
    const { world, contracts } = await o.artifacts();
    const names = [...world.core.facets, ...world.modules.flatMap((m) => m.facets)];
    return names.filter((n) => contracts[n]).map((n) => ({ name: n, abi: contracts[n].abi }));
  };
  /** Is `tx` a player's own move in the Kingdom Realm or the Sendlands (RealmFacet's, CitadelFacet's) on the diamond? */
  const landSels = new WeakMap();
  async function ownerLandCall(tx) {
    const data = String(tx?.data ?? tx?.input ?? "");
    if (data.length < 10 || !tx?.to || lc(tx.to) !== lc((await P.world().catch(() => null))?.diamond ?? "")) return false;
    const art = await o.artifacts();
    let set = landSels.get(art);
    if (!set) {
      set = new Set();
      for (const name of ["RealmFacet", "CitadelFacet"]) {
        const abi = art.contracts?.[name]?.abi;
        if (!abi) continue;
        for (const f of new Interface(abi).fragments) if (f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure") set.add(f.selector.toLowerCase());
      }
      landSels.set(art, set);
    }
    return set.has(data.slice(0, 10).toLowerCase());
  }
  /** Every function the diamond may serve (each facet of lib/world.json, the first by selector), kept per build. */
  const diamondIfaces = new WeakMap();
  async function diamondIface() {
    const art = await o.artifacts();
    let i = diamondIfaces.get(art);
    if (!i) {
      const seen = new Set();
      const fragments = [];
      for (const f of await facets()) {
        new Interface(f.abi).forEachFunction((fn) => {
          if (!seen.has(fn.selector)) seen.add(fn.selector), fragments.push(fn);
        });
      }
      diamondIfaces.set(art, (i = new Interface(fragments)));
    }
    return i;
  }
  /**
   * Round 4's canonical calldata rule (the owner's decision (a) on T1/T2/G2; sendrh/canonical.mjs): on the public
   * practice world a move to the diamond, the visitor's own or the cast's, carries exactly the standard ABI encoding of
   * a function the world has, or is refused before anything is read from it or estimated. Calls to anything else (the
   * visitor's own contract, a token, a pair) are not read by the server and are left to the chain.
   */
  async function canonicalCall(tx) {
    const diamond = lc((await P.world())?.diamond ?? "");
    if (!diamond || !tx.to || lc(tx.to) !== diamond) return;
    const r = nonCanonical(await diamondIface(), String(tx.data ?? tx.input ?? "0x"));
    if (r) throw new RpcRefusal(3, nonCanonicalWords(r), { preflight: true, refusal: { name: NON_CANONICAL, message: nonCanonicalWords(r), fn: r.fn } });
  }
  // H1: the runtime code hashes of the pocket diamonds this build forges (server.mjs gameArtifacts' pocketCode, from the
  // build's artifacts), kept with each save's record of every earlier build's (cast.mjs pocketCodeBook)
  const pocketCode = async () => (await o.artifacts()).pocketCode ?? null;
  const guards = {
    local: createCastGuard({ net: "local", cfg, world: P.world, facets, read: P.rpc, ethUnit: 10n ** 18n, recordFile: path.join(P.saveDir(), "visitors", "cast-moves.jsonl"), keys: practiceKeys, pocketCode, pocketFile: path.join(P.saveDir(), "visitors", "pocket-code.json") }),
    testnet: createCastGuard({ net: "testnet", cfg, world: T.world, facets, read: T.read, ethUnit: 10n ** 15n, recordFile: path.join(T.stateDir, "cast-moves.jsonl"), keys: testnetKeys, pocketCode, pocketFile: path.join(T.stateDir, "pocket-code.json") }),
  };
  const gates = {
    local: createRpcGate({ net: "local", cfg, read: P.rpc, head: async () => Number(BigInt(await P.rpc("eth_blockNumber", []))) }),
    testnet: createRpcGate({
      net: "testnet",
      cfg,
      read: T.read,
      addresses: async () => castTargets(await T.world()).world,
      head: async () => Number(BigInt(await T.read("eth_blockNumber", []))),
    }),
  };

  /**
   * R1 (the owner's decision): the practice chain's own accounts come from a published mnemonic, so a move on the
   * diamond that names one of them as a wallet to link, or carries a signature that recovers to one (a wallet's RhLink
   * consent, an invite code's RhInvite: sendrh/signed.mjs), is refused before anything is estimated, whether the
   * visitor sends it from their own account or asks the cast to. Their own second wallet (another practice account
   * of theirs, or a wallet of their own off this chain) signs consents as before.
   */
  async function heldSignature(tx, sender) {
    const diamond = lc((await P.world())?.diamond ?? "");
    if (!tx.to || lc(tx.to) !== diamond || !diamond) return;
    const held = new Set(P.accounts().map(lc));
    const hit = await heldRefusal(String(tx.data ?? tx.input ?? "0x"), sender, { held: (a) => held.has(lc(a)), call: (data) => P.rpc("eth_call", [{ to: diamond, data }, "latest"]) });
    if (hit) throw new RpcRefusal(3, hit.why, { preflight: true, refusal: { name: "PublishedKey", message: hit.why, fn: hit.fn } });
  }

  /**
   * (d) of round 5's G2 redesign, self-healing since round 6 (the coordinator's decision 3; published-guard.mjs): the
   * practice chain's published accounts (anyone can sign as them) each hold a Send ID before a visitor's move, or a cast
   * move for a visitor, is taken. Then the chain itself refuses to link one into any other Send ID (RhWalletTaken),
   * whoever sends the link and from inside whatever contract. One found without a Send ID (a wallet a Send ID unlinked,
   * a save whose published step never ran) is given one of its own first, through the queue, on any world (owner.mjs
   * heal: joined, marked the house's, logged); a move waits for that, and is refused (WorldSetup) only while the join is
   * pending or failing. The same freeable wallets are read again inside each move's own turn of the queue (V7), the
   * log walker's RhWalletUnlinked of one starts the heal at once, and an unlink naming one is refused outright.
   */
  const pubGuard = createPublishedGuard({ practice: P, heal: () => owner.heal(), net: () => o.rh.net("local"), log, clock });
  const publishedReady = () => pubGuard.ready();

  /** Who asks the cast to move: a signed-in Send ID of that net's SendRH, or a refusal in words. */
  async function castWho(net, req) {
    const S = o.rh.net(net).sessions;
    const s = S.current(req);
    if (!s || s.stale) throw new CastRefusal("Sign in so the cast can act for you", { needSignIn: true });
    const account = await S.accountFor(s);
    if (!account) throw new CastRefusal(connect.enabled() ? "Sign in with SendRH.com so the cast can act for you: your Send ID is your SendRH.com account" : "Create your Send ID so the cast can act for you: it takes one step", { needSignIn: true, needAccount: true });
    return { account, wallet: s.wallet ?? null, kind: s.kind };
  }

  /**
   * A cast move on the shared practice world: checked and priced, budgeted, preflighted, then journaled like any
   * move, with what it cost the cast measured around it in the same queue (nothing else moves in between).
   */
  async function practiceCast(req, tx, v) {
    const who = await castWho("local", req);
    const ip = ipTag(req);
    await namesHeld(v, ip);
    await canonicalCall(tx);
    await heldSignature(tx, lc(tx.from));
    await pubGuard.unlink(tx); // round 6: never a published wallet out of the Send ID that holds it
    await publishedReady(); // (d): the published wallets can't be linked anywhere first
    const g = guards.local;
    const { fn, costs, items, pocket } = await g.check(tx, { ...who, player: v?.address ?? null });
    // R9 of the c0b2dc9 check: a cast member's @handle (rhJoin; rhSetHandle is refused for the cast) passes the same
    // SendRH.com name rule as the visitor's own (sendrh-connect.mjs). No one's name is exempt: a cast wallet is
    // never the member, not even the visitor's own sendrh.com name
    const handle = await connect.handleOf(tx);
    if (handle !== null) {
      const why = await connect.handleGuard(handle, {}, { asker: { visitor: v?.id, ip, account: who.account } });
      if (why) throw new CastRefusal(why, { refusal: { name: "HandleReserved", message: why } });
    }
    const value = BigInt(tx.value ?? 0);
    const r = g.reserve(who.account, value, { costs, items });
    let sent = false;
    try {
      const call = { from: lc(tx.from), to: tx.to, data: tx.data ?? tx.input ?? "0x", ...(value ? { value: hex(value) } : {}) };
      let gas;
      try {
        gas = BigInt(await P.rpc("eth_estimateGas", [call]));
      } catch (e) {
        throw Object.assign(new Error(e.message ?? "execution reverted"), { code: 3, data: { data: revertDataOf(e), preflight: true } });
      }
      if (gas > BigInt(cfg.cast.gasMax)) throw new CastRefusal(`that move needs ${gas} gas, more than a cast move for a visitor may use`);
      const { hash, paid } = await P.serialized(async () => {
        // H1: a pocket diamond's crown function is read again inside the step, so no move (its owner's cut) lands
        // between that read and the send; a refusal here sends nothing and gives the budget back
        if (pocket) await g.pocketStill(pocket, P.rpc);
        await namesHeld(v, ip); // round 7, H4: again in this turn, with the names the visitor's earlier moves set counted
        await pubGuard.still(); // V7: no published wallet an earlier move freed is free as this one is sent
        sent = true;
        const before = await g.ledgerOf(call.from, P.rpc);
        const hash = await P.sendTransaction({ ...call, gas: hex((gas * 13n) / 10n + 20_000n) });
        const paid = g.paidOut(before, await g.ledgerOf(call.from, P.rpc), value, costs);
        // noted and its names recorded in this turn (H4), so the next move's turn counts them
        handleWatch.noteMove(hash, { visitor: v?.id ?? null, ip, account: who.account, handle: typeof handle === "string" ? handle : null, verdict: "allowed" });
        await handleWatch.record(hash);
        return { hash, paid };
      });
      g.countPaid(who.account, paid);
      P.poke();
      g.record({ account: who.account, wallet: who.wallet, cast: call.from, to: call.to, fn, value, hash, paid });
      return hash;
    } catch (e) {
      if (!sent) g.refund(r);
      throw e;
    }
  }

  /** The visitor's own move on the practice world: their limits, a preflight (nothing that would revert is mined), a gas ceiling. */
  async function practiceOwn(v, tx) {
    for (const k of ["value", "gas"]) if (tx[k] !== undefined && !/^0x[0-9a-fA-F]{1,64}$/.test(String(tx[k]))) throw new RpcRefusal(-32602, `${k} must be a hex quantity`);
    // not even the owner's browser: a stolen session must not swap the world's code or give it away
    const what = MACHINE_ONLY_CALLS.get(String(tx.data ?? tx.input ?? "").slice(0, 10).toLowerCase());
    if (what && tx.to && lc(tx.to) === lc((await P.world())?.diamond ?? "")) {
      throw new RpcRefusal(3, `${what} is done on the game's own computer, never from a browser`, { preflight: true, refusal: { name: "MachineOnly", message: `${what} is done on the game's own computer` } });
    }
    await namesHeld(v, v.ip);
    // calldata the chain and the server read alike (round 4: the canonical rule), then no published key's consent or
    // invite, and no game wallet to link (R1)
    await canonicalCall(tx);
    await heldSignature(tx, lc(v.address));
    await pubGuard.unlink(tx); // round 6: never a published wallet out of the Send ID that holds it
    // a SendRH.com member's @handle is theirs on the game too (the owner's choice; sendrh-connect.mjs); a new name is
    // asked about only within the visitor's and the network's lookups a minute (round 6, V2). One Send ID, SendRH.com's
    // (the owner, 2026-12-15): no second one made from the page, and a connected member's @handle is SendRH.com's
    const notHere = await connect.ownMoveRefusal(tx, v);
    if (notHere) throw new RpcRefusal(3, notHere, { preflight: true, refusal: { name: "SendIdIsSendRH", message: notHere } });
    // the Kingdom Realm and the Sendlands are the Send account's alone on the public game (the owner, 2026-12-15): their
    // players' own moves (a hero, gear for SEND, the forge, the Sendlands' bank) only from @send's account
    if (cfg.public && lc(v.address) !== owner.wallet() && (await ownerLandCall(tx))) {
      throw new RpcRefusal(3, LANDS_CLOSED, { preflight: true, refusal: { name: "LandClosed", message: LANDS_CLOSED } });
    }
    const handle = await connect.handleOf(tx);
    if (handle !== null) {
      const why = await connect.handleGuard(handle, { visitor: v }, { asker: { visitor: v.id, ip: v.ip } });
      if (why) throw new RpcRefusal(3, why, { preflight: true, refusal: { name: "HandleReserved", message: why } });
    }
    await publishedReady(); // (d): the published wallets can't be linked anywhere first
    // the minute's pace now; the day's budgets (the account's, its address's, everyone's) only once the preflight
    // passed, so a move that would revert spends none of them (visitors.mjs paceTx / chargeTx)
    const budget = { deploy: !tx.to, ip: v.ip, net: v.net };
    visitors.paceTx(v, budget);
    const value = tx.value === undefined ? 0n : BigInt(tx.value);
    const data = String(tx.data ?? tx.input ?? "0x");
    if (!/^0x([0-9a-fA-F]{2})*$/.test(data) || data.length > 2 + 2 * 256 * 1024) throw new RpcRefusal(-32602, "data must be hex, at most 256 KB");
    if (tx.to !== undefined && tx.to !== null && !isAddress(tx.to)) throw new RpcRefusal(-32602, "to must be an address");
    const call = { from: lc(v.address), ...(tx.to ? { to: tx.to } : {}), data, ...(value ? { value: hex(value) } : {}) };
    let gas;
    try {
      gas = BigInt(await P.rpc("eth_estimateGas", [call]));
    } catch (e) {
      throw Object.assign(new Error(e.message ?? "execution reverted"), { code: 3, data: { data: revertDataOf(e), preflight: true } });
    }
    const max = BigInt(cfg.visitor.gasMax);
    if (gas > max) throw new RpcRefusal(3, `that move needs ${gas} gas; a move on the shared practice world may use at most ${max}`, { preflight: true, refusal: { name: "PracticeLimit", message: "that move is too big for the shared practice world" } });
    visitors.chargeTx(v, budget);
    dayWatch();
    const want = tx.gas ? BigInt(tx.gas) : (gas * 13n) / 10n + 30_000n;
    // one step of the queue, the move alone: a name it sets anywhere (a contract's included) is judged after it, from
    // the chain's events, outside the queue (handle-watch.mjs)
    // V7: inside that step, before it is sent, no published wallet an earlier move freed is free (refused, nothing sent)
    // round 7, H4: the names the visitor's earlier moves set are counted again inside this turn, and this move's are
    // noted and recorded before the turn ends, so a batch of moves sent at once can't all pass the check before any lands
    const hash = await P.serialized(async () => {
      await namesHeld(v, v.ip);
      await pubGuard.still();
      const hash = await P.sendTransaction({ ...call, gas: hex(want > max ? max : want < gas ? gas : want) });
      // noted: whose move it was, and the name checked before it (kept by the check after the fact: round 6, V1/V5)
      handleWatch.noteMove(hash, { visitor: v.id, ip: v.ip, handle: typeof handle === "string" ? handle : null, verdict: "allowed" });
      await handleWatch.record(hash);
      return hash;
    });
    P.poke();
    return hash;
  }

  /** One line in the log when everyone's day of moves or of new accounts passes 80% (once a day each): the owner's early word. */
  const warned = new Set();
  function dayWatch() {
    const u = openVisitors().dayUse();
    for (const [what, n, max] of [["moves", u.moves, u.movesMax], ["new accounts", u.accounts, u.accountsMax]]) {
      const key = `${what}:${Math.floor(clock() / 86_400_000)}`;
      if (n >= 0.8 * max && !warned.has(key)) {
        if (warned.size > 8) warned.clear();
        warned.add(key);
        log(`practice world: ${n.toLocaleString("en-US")} of today's ${max.toLocaleString("en-US")} ${what} are used (80%)`);
      }
    }
  }

  async function practiceRpc(req, res) {
    const v = openVisitors().current(req);
    if (v) v.ip = ipTag(req); // their network's day-keyed tag (util.ipTag), for the name rule's limits (round 6)
    if (v) v.net = netTag(req); // and their wider network's (util.netTag), for the day's move budget
    const body = await readJsonBody(req, cfg.rpc.bodyMax);
    const cast = new Set(P.accounts().slice(1, 8).map(lc));
    const out = await gates.local.handle(body, {
      ip: ipTag(req),
      who: v ? `v${v.id}` : ipTag(req),
      visitor: Boolean(v), // (a deploy's estimate, an eth_estimateGas with no `to`, is for a visitor with an account)
      accounts: () => [...(v ? [v.address] : []), ...P.accounts().slice(1, 8).map((a) => getAddress(a))],
      send: async (tx) => {
        const from = lc(tx?.from);
        if (v && from === lc(v.address)) return practiceOwn(v, tx);
        if (cast.has(from)) return practiceCast(req, tx, v);
        throw new RpcRefusal(-32602, v ? "the game signs only for your own practice account and the cast" : noAccountYet());
      },
      sign: async (method, params) => {
        if (!v) throw new RpcRefusal(-32602, noAccountYet());
        return visitors.sign(v, method, params);
      },
    });
    sendJson(res, 200, out);
  }

  async function testnetRpc(req, res) {
    const body = await readJsonBody(req, cfg.rpc.bodyMax);
    const w = await T.world();
    const s = o.rh.net("testnet").sessions.current(req);
    const out = await gates.testnet.handle(body, {
      ip: ipTag(req),
      who: s && !s.stale ? `s${s.token}` : ipTag(req),
      accounts: () => w?.cast ?? [],
      send: async (tx) => {
        const from = lc(tx?.from);
        if (!castTargets(w).cast.has(from)) throw new RpcRefusal(-32602, "the game signs only for its cast; your own moves go through your wallet");
        const who = await castWho("testnet", req);
        const g = guards.testnet;
        const { fn, costs, items, pocket } = await g.check(tx, { ...who, player: who.wallet });
        const value = BigInt(tx.value ?? 0);
        const r = g.reserve(who.account, value, { costs, items });
        try {
          // what the move cost the cast: its ledger read fresh (never the shared cache) before it is signed and after its receipt, in that wallet's own queue
          let paid = null;
          const measure = { read: () => g.ledgerOf(from, T.fresh), done: ({ before, after }) => (paid = after ? g.paidOut(before, after, value, costs) : null) };
          // H1: a pocket diamond's crown function read again, fresh, in that queue just before the move is signed
          if (pocket) measure.ready = () => g.pocketStill(pocket, T.fresh);
          const hash = await T.castMove({ from, to: tx.to, data: tx.data ?? tx.input ?? "0x", value: hex(value) }, { maxGas: cfg.cast.gasMax, measure });
          // a move whose receipt never came is counted at its price (or, unpriced, at what it carried)
          const priced = (id) => costs.filter((c) => c.id === id && !c.now && !c.keep).reduce((n, c) => n + c.amount, 0n);
          paid ??= { send: priced(2n), eth: value + priced(1n) };
          g.countPaid(who.account, paid);
          g.record({ account: who.account, wallet: who.wallet, cast: from, to: tx.to, fn, value, hash, paid });
          return hash;
        } catch (e) {
          if (e?.data?.preflight || e?.code === -32000 || e?.code === -32602) g.refund(r); // never broadcast
          throw e;
        }
      },
    });
    sendJson(res, 200, out);
  }

  async function visitorState(req, res) {
    const v = openVisitors().current(req);
    const head = await P.rpc("eth_getBlockByNumber", ["latest", false]);
    sendJson(res, 200, {
      net: "local",
      ready: Boolean(await P.world()),
      chainId: Number(BigInt(await P.rpc("eth_chainId", []))),
      accounts: [v ? lc(v.address) : ZeroAddress, ...P.accounts().slice(1, 8)],
      block: Number(BigInt(head.number)),
      timestamp: Number(BigInt(head.timestamp)),
      shared: true,
      timeMachine: false,
      visitor: v ? { address: v.address, funded: v.funded, fundedSend: v.fundedSend } : null,
    });
  }

  async function progress(req, res, url, net) {
    if (net === "testnet") {
      const key = await testnetSaveKey(o.rh.net("testnet").sessions, req);
      if (req.method === "GET") return sendJson(res, 200, await T.readPlayer(key));
      if (req.method === "PUT") {
        limits.take(key);
        const body = await readJsonBody(req, cfg.saves.maxBytes);
        limits.check(body);
        await T.writePlayer(key, body);
        return sendJson(res, 200, { ok: true });
      }
      throw new HttpError(405, "method not allowed");
    }
    const v = openVisitors().current(req);
    if (!v) throw new HttpError(401, connect.enabled() ? "sign in with SendRH.com first: your progress is kept with your account" : "start a practice game first: your progress is kept with your practice account", { needVisitor: true });
    const key = lc(v.address);
    if (req.method === "GET") return sendJson(res, 200, await saves().read(key, P.saveId()));
    if (req.method === "PUT") {
      limits.take(key);
      const body = await readJsonBody(req, cfg.saves.maxBytes);
      limits.check(body);
      await saves().write(key, body, P.saveId());
      return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(405, "method not allowed");
  }

  async function visitorRoute(req, res, url) {
    const vs = openVisitors();
    if (url.pathname === "/api/visitor" && req.method === "GET") {
      const v = vs.current(req);
      const renew = v ? vs.renewal(req) : null; // (the owner's cookie: 30 more days from this use, visitors.mjs OWNER_COOKIE)
      return sendJson(res, 200, { visitor: v ? { address: v.address, funded: v.funded, fundedSend: v.fundedSend } : null }, renew ? { "Set-Cookie": renew } : {});
    }
    // signing out. {}: this browser (the cookie is cleared and, stored as it was, is no account any more, nor is any
    // copy of it). { everywhere: true }: and every session this account's wallet signed in, in any browser.
    // { everywhere: true, stay: true }: all of that, but this browser gets a new cookie and keeps its session ("sign
    // out everywhere else"). An account with no other way in (no SendRH.com link, no email sign-in) is only ever
    // signed out with `stay`; a guest's that isn't the owner's may be left for good with { forget: true }
    if (url.pathname === "/api/visitor/signout" && req.method === "POST") {
      const b = (await readJsonBody(req, 1024)) ?? {};
      const v = vs.current(req);
      if (!v) return sendJson(res, 200, { ok: true, signedOut: true, everywhere: false, sessionsEnded: 0 }, { "Set-Cookie": vs.clearCookie() });
      if (!vs.limit(`signout:${v.id}`, 10, HOUR)) throw new HttpError(429, "too many sign-outs: try again in an hour");
      const everywhere = b.everywhere === true, stay = everywhere && b.stay === true;
      let out;
      try {
        out = vs.signOut(v, { stay, forget: b.forget === true });
      } catch (e) {
        throw new HttpError(e.status ?? 500, e.message, e.noWayBack ? { noWayBack: true } : undefined);
      }
      // the SendRH half's sessions this account's wallet signed in: this browser's, or every browser's
      const S = o.rh?.net?.("local")?.sessions ?? null;
      const s = S?.current(req) ?? null;
      const mine = s && !s.stale && lc(s.wallet) === lc(v.address) ? s : null;
      let ended = 0;
      if (S && everywhere) ended = S.endWallet(v.address, stay ? mine?.token : null);
      else if (mine) S.logout(mine), (ended = 1);
      log(`practice: ${out.owner ? "@send's owner" : "a practice account"} signed out${everywhere ? (stay ? " everywhere else" : " everywhere") : ""} (${ended} session${ended === 1 ? "" : "s"} ended)`);
      const cookies = [out.setCookie, ...(!stay && S && s ? [S.clearCookie()] : [])];
      return sendJson(res, 200, { ok: true, signedOut: !stay, everywhere, sessionsEnded: ended }, { "Set-Cookie": cookies });
    }
    if (url.pathname === "/api/visitor" && req.method === "POST") {
      if (!(await P.world())) throw new HttpError(503, "the practice world is still being built: try again in a minute");
      await ensureOwner(); // @send first: no visitor's Send ID comes before it
      let v = vs.current(req);
      let setCookie;
      if (!v) {
        // one Send ID, SendRH.com's (the owner, 2026-12-15): with Sign in with SendRH.com set up, a new account comes from
        // that sign-in alone (it makes the practice account and its Send ID: sendrh-connect.mjs); only an unclaimed
        // world's owner still makes one here, to claim @send
        if (connect.enabled() && !owner.open()) throw new HttpError(403, SEND_ID_IS_SENDRH, { needSendrh: true });
        // round 7, H2: a network past today's allowance of members' names taken back makes no new practice account
        if (handleWatch.networkFull(ipTag(req))) throw new HttpError(429, "No new practice accounts from your network until 00:00 UTC: names set from it today belong to SendRH.com members, and a member's @handle is theirs on the game too.");
        try {
          ({ visitor: v, setCookie } = vs.create(ipTag(req), { net: netTag(req) }));
          dayWatch();
        } catch (e) {
          throw new HttpError(e.status ?? 500, e.message);
        }
      }
      v = await vs.fund(v);
      return sendJson(res, 200, { visitor: { address: v.address, funded: v.funded, fundedSend: v.fundedSend }, created: Boolean(setCookie) }, setCookie ? { "Set-Cookie": setCookie } : {});
    }
    if (url.pathname === "/api/visitor/claim" && req.method === "POST") {
      const s = o.rh.net("local").sessions.current(req);
      if (!s || s.stale || s.kind !== "email" || !s.login_id) throw new HttpError(400, "sign in with email first");
      const r = vs.claim(vs.current(req), s.login_id);
      return sendJson(res, 200, { visitor: r.visitor ? { address: r.visitor.address, funded: r.visitor.funded } : null, switched: Boolean(r.switched) }, r.setCookie ? { "Set-Cookie": r.setCookie } : {});
    }
    throw new HttpError(404, "no such route");
  }

  return {
    cfg,
    isVisitor,
    allowed: (req) => allowedRequest(req, { port: o.port, front: o.front, cfg }),
    /** Security headers and visitor cookies on this response (public mode). */
    wrap: (req, res) => guardResponse(req, res, cfg, { scriptHashes }),
    /** The practice visitor's id of a request (public mode), or null: the relay's name-rule limits (round 7, H5). */
    visitorOf: (req) => (cfg.public && cfg.practice ? (openVisitors().current(req)?.id ?? null) : null),
    /** Is `a` one of the practice visitors' accounts (server.mjs sendTransaction impersonates them)? */
    isVisitorAccount: (a) => Boolean(cfg.public && cfg.practice && openVisitors().has(a)),
    visitorAddresses: () => (cfg.public && cfg.practice ? openVisitors().addresses() : []),
    /** Cache-Control for a static file, for a visitor; null keeps server.mjs's own rules. */
    staticCache: (req, ext, vendor) => (isVisitor(req) ? visitorCache(ext, { vendor }) : null),
    error: (req, err) => errorAnswer(req, err, cfg),
    /** Why a visitor's world socket is refused, or null. */
    upgradeRefusal(req, net) {
      if (!isVisitor(req)) return null;
      if (net === "local" && !cfg.practice) return PRACTICE_PRIVATE;
      const t = tally(req);
      if ((sockets.get(t + ipTag(req)) ?? 0) >= cfg.socketsPerIp) return "too many world windows from your address: close one and try again";
      if (cfg.guestSocketsPerNet > 0 && !signedIn(req) && (sockets.get(`${t}g:${netTag(req)}`) ?? 0) >= cfg.guestSocketsPerNet) return noteRefusal(LIMIT.guestWindows), "too many guest windows from your network: sign up free, or close one and try again";
      return null;
    },
    /** Counts a visitor's open world socket until `socket` closes (a guest's on its wider network too). */
    socketOpened(req, socket) {
      if (!isVisitor(req)) return;
      const keys = [ipTag(req), ...(cfg.guestSocketsPerNet > 0 && !signedIn(req) ? [`g:${netTag(req)}`] : [])].map((k) => tally(req) + k);
      for (const k of keys) sockets.set(k, (sockets.get(k) ?? 0) + 1);
      socket.once("close", () => {
        for (const k of keys) {
          const n = (sockets.get(k) ?? 1) - 1;
          if (n > 0) sockets.set(k, n);
          else sockets.delete(k);
        }
      });
    },
    /** The practice save folder is about to move (a reset on this machine): let go of what lives in it. */
    onReset() {
      try {
        visitors?.close();
      } catch {}
      visitors = null;
      practiceSaves = null;
      idTimes = null;
      owner.reset();
    },
    /** Stops @send's retry timer (owner.mjs), for a server or a test that shuts down. */
    stop: () => owner.stop(),
    /**
     * Answers what is a visitor's (and /api/config for everyone); false lets server.mjs answer as before.
     */
    async handle(req, res, url, net) {
      const p = url.pathname;
      if (p === "/api/config" && req.method === "GET") {
        const visitor = isVisitor(req);
        ensureOwner();
        const [practiceWorld, testnetWorld] = await Promise.all([P.world().catch(() => null), T.world().catch(() => null)]);
        const refresh = cfg.practice ? refreshNotice(cfg.refresh, clock()) : null; // a planned refresh of the practice world, from a week ahead
        return sendJson(res, 200, {
          public: visitor,
          origin: cfg.origin || null,
          practice: !visitor || cfg.practice,
          email: !visitor || cfg.email,
          sendrhConnect: visitor && connect.enabled(),
          sendrhSite: visitor && connect.enabled() ? (cfg.connect?.base ?? null) : null, // "Create your SendRH account with this wallet" opens it
          ownerOpen: visitor && connect.enabled() && owner.open(), // (a new world's owner claims @send from the title: engine/title.js)
          testnetReady: Boolean(testnetWorld),
          sendlings: { local: sendlingsIn(practiceWorld), testnet: sendlingsIn(testnetWorld) },
          build: o.build ?? null,
          playground: o.playgroundOpen ? await o.playgroundOpen(req, net).catch(() => false) : true, // (@send's alone on the public game)
          ownerLands: o.ownerLandsOpen ? await o.ownerLandsOpen(req, net).catch(() => false) : true, // (the Kingdom Realm and the Sendlands: @send's alone on the public game)
          ...(refresh ? { refresh } : {}),
        }), true;
      }
      // the compiled contracts (artifacts.mjs): made into text once per build, a 304 for a page that has them, and for a
      // visitor at most ARTIFACTS.perIpMin whole copies a minute per address
      if ((p === "/api/artifacts" || p === "/api/abis") && req.method === "GET") {
        const visitor = isVisitor(req), what = p.slice(5);
        return await artifactAnswer(req, res, url, { abis: what === "abis", visitor, take: visitor ? () => limit(`${what}:${ipTag(req)}`, ARTIFACTS.perIpMin, MIN) : null }), true;
      }
      if (!isVisitor(req)) return false;
      for (const [test, why] of MACHINE_ONLY) if (test(p, url)) throw new HttpError(403, why);
      if (net === "local" && PRACTICE_PATH(p) && !cfg.practice) throw new HttpError(403, PRACTICE_PRIVATE, { practicePrivate: true });
      if (p.startsWith("/api/visitor")) return await visitorRoute(req, res, url), true;
      if (p === "/api/sendrh/connect" && req.method === "GET") return connect.start(req, res), true;
      if (p === "/api/sendrh/callback" && req.method === "GET") return await connect.callback(req, res, url, { current: (r) => openVisitors().current(r), ipTag, fund: (v) => openVisitors().fund(v) }), true;
      if (p === "/api/sendrh/wallet" && req.method === "GET") return connect.walletStart(req, res, url, ipTag(req)), true;
      if (p === "/api/sendrh/wallet" && req.method === "POST") return await connect.walletSignIn(req, res, { current: (r) => openVisitors().current(r), ipTag, fund: (v) => openVisitors().fund(v) }), true;
      if (p === "/api/sendrh/move" && req.method === "GET") return await connect.moveAsk(req, res, (r) => openVisitors().current(r)), true;
      if (p === "/api/sendrh/move" && req.method === "POST") return await connect.move(req, res, (r) => openVisitors().current(r), (v) => openVisitors().fund(v)), true;
      if (p === "/api/sendrh/me" && req.method === "GET") return await connect.me(req, res, (r) => openVisitors().current(r)), true;
      if (p === "/api/sendrh/post" && req.method === "POST") return await connect.post(req, res, (r) => openVisitors().current(r), ipTag(req)), true;
      if (p === "/api/sendrh/badges" && req.method === "GET") return sendJson(res, 200, await connect.badges(url.searchParams.get("accounts"), ipTag(req))), true;
      if (p.startsWith("/api/sendrh/picture/") && (req.method === "GET" || req.method === "HEAD")) return await connect.picture(req, res, p.slice(20), ipTag(req)), true;
      if (p === CSP_REPORT.path && req.method === "POST") return await csp.handle(req, res), true; // a browser's word of what the page's policy refused
      if (p === VR_REPORT.path && req.method === "POST") return await vr.handle(req, res), true;
      if (p === "/api/owner/claim" && req.method === "POST") {
        const body = await readJsonBody(req, 1024);
        return sendJson(res, 200, await owner.claim(openVisitors().current(req), body?.code, ipTag(req), { local: isLocal(req) })), true;
      }
      if (p === "/api/state" && net === "local" && req.method === "GET") return await visitorState(req, res), true;
      if (p === "/api/progress") return await progress(req, res, url, net), true;
      if (p === "/rpc" && req.method === "POST") return await practiceRpc(req, res), true;
      if (p === "/rpc/testnet" && req.method === "POST") return await testnetRpc(req, res), true;
      return false;
    },
    guards,
    gates,
    handleWatch,
    visitors: () => openVisitors(),
    /** The practice accounts for the site's numbers (stats.mjs): [{ created, joined, linked }] (ms; null: not yet); none off the public game. */
    async people() {
      if (!cfg.public || !cfg.practice) return [];
      const list = openVisitors().people();
      idTimes ??= sendIdTimes({ rpc: P.rpc, diamond: async () => (await P.world().catch(() => null))?.diamond ?? null });
      const joined = await idTimes(list.map((p) => p.address));
      return list.map((p) => ({ created: p.createdAt, joined: joined.get(p.address) ?? null, linked: p.linkedAt }));
    },
    /** The name rule for the relay and the email sign-up (sendrh-connect.mjs handleGuard), and the world's badge. */
    handleGuard: (handle, ctx, opts) => connect.handleGuard(handle, ctx, opts),
    badgeOf: (account) => connect.badgeOf(account),
    /**
     * A verified SendRH.com member? (sendrh-connect.mjs verifiedOf: "ok" | "connect" | "share" | "verify" | "later"); null on
     * a game of your own (no gate, no SendRH.com sign-in), where nothing is held back. Off the practice world, by this
     * browser's practice account: the one SendRH.com is connected to.
     */
    verifiedOf: ({ net, account, req }) => (cfg.public && cfg.practice ? connect.verifiedOf(net === "local" ? { account } : { visitorId: openVisitors().current(req)?.id ?? null }) : null),
    /** Send Power matches in the sports games (sendrh-connect.mjs power; meta/stakes.mjs). */
    power: connect.power,
    /**
     * The server is listening (its journal replayed): @send's one-time steps run now, not at the first page load
     * (owner.mjs), and the practice world's names are judged from here on (handle-watch.mjs).
     */
    started: () => {
      if (cfg.public && cfg.practice) handleWatch.start(), pubGuard.listen();
      return ensureOwner();
    },
  };
}
