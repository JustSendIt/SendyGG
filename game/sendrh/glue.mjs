/**
 * SendRH server: the ONLY place that knows the SendRH modules' function and event
 * names (contracts/sendrh/, as built 2026-10-28). Everything else (sessions, the
 * relay, the content store, the indexer, the bell, the keeper) is generic and calls
 * these helpers.
 *
 * A function the merged ABI lacks (a module not in this build or world yet)
 * answers 503 "not in this world yet" instead of failing. PENDING (below) lists
 * what is still to confirm.
 */
import { AbiCoder, Interface, TypedDataEncoder, Wallet, encodeBytes32String, getAddress, keccak256, recoverAddress, toUtf8Bytes } from "ethers";
import { NotYet, Refusal } from "./chain.mjs";
import { DAY, HOUR, MIN } from "./util.mjs";

// ---------------------------------------------------------------------------
// names
// ---------------------------------------------------------------------------

export const NAMES = {
  // rhAccounts (RhAccountsFacet, RhAccountsLinkFacet, RhAccountsViewFacet, RhAccountsAdminFacet)
  relay: ["rhRelay"], // rhRelay(uint256 account, bytes call) returns (bytes)
  isRelayable: ["rhIsRelayable"], // (bytes4) view returns (bool)
  isOperator: ["rhIsOperator"], // (address) view returns (bool)
  isModerator: ["rhIsModerator"], // (address) view returns (bool)
  setOperator: ["rhSetOperator"], // (address, bool), owner
  accountOf: ["rhAccountOf"], // (address) view returns (uint256)
  walletsOf: ["rhAccountWallets"], // (uint256) view returns (address[])
  account: ["rhAccount"], // (uint256) view returns (RhAccountView: ... string handle ...)
  vouchAccount: ["rhVouch"], // (string handle, uint32 flags, bytes invite, (address wallet, uint256 deadline, bytes signature) consent) returns (uint256), operator
  vouchLink: ["rhVouchLink"], // (uint256 account, (address wallet, uint256 deadline, bytes signature) consent), operator
  vouchOffer: ["rhVouchOffer"], // (uint256 account, address wallet), operator: the wallet then sends rhLinkAccept within 10 min
  vouchUnlink: ["rhVouchUnlink"], // (uint256 account, address wallet), operator
  consentNonce: ["rhConsentNonce"], // (address wallet) view returns (uint256)
  linkDigest: ["rhLinkDigest"], // (uint256 account, address wallet, uint256 nonce, uint256 deadline) view returns (bytes32)
  inviteDigest: ["rhInviteDigest"], // (address redeemer) view returns (bytes32)
  probationCheck: ["rhProbationCheck"], // (uint256 account) returns (uint8 result), anyone
  // rhPoints (POINTS.md)
  pointsOf: ["rhPointsOf"], // (uint256 account) view returns (uint256)
  settleDecay: ["rhSettleDecay"], // (uint256 account) returns (uint256 drained), anyone
  decayForecast: ["rhDecayForecast"], // (uint256 account) view returns (RhDecayView: points, pending, ...)
  settleWeek: ["rhSettleWeek"], // (uint256 week) returns (uint256 winners), anyone, once the week is over
  biggestSender: ["rhBiggestSender"], // (uint256 week) view returns (RhWeekView: ... settled, ... standings)
  levelForXp: ["rhLevelForXp"], // (uint256 xp) pure returns (uint256)
  titleForLevel: ["rhTitleForLevel"], // (uint256 level) pure returns (string)
  // rhCommunity (COMMUNITY.md)
  recheck: ["rhRecheck"], // (uint256 account, uint256 space) returns (bool standing), anyone
  communitiesOf: ["rhCommunitiesOf"], // (uint256 account) view returns (uint256[])
  squadsOf: ["rhSquadMemberOf"], // (uint256 account) view returns (uint256[])
  communityMember: ["rhCommunityMember"], // (cid, account) view returns (... bool verified ...)
  squadMember: ["rhSquadMember"], // (sid, account) view returns (... bool verified ...)
  squad: ["rhSquad"], // (uint256 sid) view returns (RhSquadView: ... level ...)
  proposal: ["rhProposal"], // (uint256 pid) view returns (RhProposalView: ... resolvedAt, deadline, due ...)
  proposalResolve: ["rhProposalResolve"], // (uint256 pid) returns (bool changed), anyone
  // rhCalls (CALLS.md)
  observeMany: ["rhObserveMany"], // (address[] pairs) returns (uint256 recorded), anyone: at most 32, each at most every 15 min
  settleCall: ["rhSettleCall"], // (uint256 id) returns (uint256 steps), anyone
  settleHop: ["rhSettleHop"], // (uint256 callId, uint256 account) returns (uint256 steps), anyone
  callInfo: ["rhCallInfo"], // (uint256 id) view returns (RhCallView: ... dead, rugged ...)
  // rhSocial (SOCIAL.md)
  followSince: ["rhSocialFollowSince"], // (uint256 follower, uint256 followee) view returns (uint64): 0 when not following
  // spaces (RhCommunityViewFacet; IRhSpaces)
  spaceIsPrivate: ["rhSpaceIsPrivate"], // (uint256) pure returns (bool)
  spaceCanPost: ["rhSpaceCanPost"], // (uint256 space, uint256 account) view returns (bool)
  spaceCanRead: ["rhSpaceCanRead"], // (uint256 space, uint256 account) view returns (bool): what the server asks before showing private words
  // rhArcade (ARCADE.md)
  rocketCommit: ["rhRocketCommit"], // (bytes32[] hashes) returns (uint256 firstIndex), operator, 1-256
  rocketQueue: ["rhRocketQueue"], // () view returns (next, committed, pending, revealWindow)
  rocketReveal: ["rhRocketReveal"], // (uint256 flightId, bytes32 seed), operator
  rocketClaim: ["rhRocketClaim"], // (uint256 flightId), anyone, once the flight's deadline passed unrevealed
  rocketBacklog: ["rhRocketBacklog"], // () view returns (oldestOpen, overdueAt, paused): launches pause while a reveal is overdue
  rocketCrashFor: ["rhRocketCrashFor"], // (bytes32 seed, bytes32 playerSalt, uint256 account, uint256 flightId) pure returns (crashX, crashSecond)
  rocketFlight: ["rhRocketFlight"], // (uint256) view returns (RhFlightView)
  rocketBoard: ["rhRocketBoard"], // (bool on, uint256 hint), relayable
  arcadeState: ["rhArcadeState"], // (uint256 account) view returns (RhPilotView: ... lastFlight ...)
  boardHint: ["rhArcadeBoardHint"], // (uint256 day, uint256 flightId, uint256 from) view returns (hint, complete)
};

/** The first candidate the ABI has (or null). */
export function pick(c, names) {
  for (const n of names) if (c.has(n)) return n;
  return null;
}
export function need(c, key) {
  const n = pick(c, NAMES[key]);
  if (!n) throw new NotYet(NAMES[key][0]);
  return n;
}

/** An argument of a decoded event by any of its candidate names. */
export function arg(ev, ...names) {
  for (const n of names) if (ev?.args && ev.args[n] !== undefined) return ev.args[n];
  return undefined;
}
const num = (v) => (v === undefined || v === null ? null : Number(v));
/** A named field of a decoded struct (an ethers Result), by name first, else by position. */
function field(r, name, i) {
  if (r === null || typeof r !== "object") return undefined;
  try {
    const o = typeof r.toObject === "function" ? r.toObject(false) : r;
    if (o && name in o) return o[name];
  } catch {}
  return Number.isInteger(i) && i < r.length ? r[i] : undefined;
}

/** LibRhAccounts flags the operator vouches with: RH_FLAG_ADULT (1) | RH_FLAG_TERMS (2). */
export const RH_FLAG_ADULT = 1;
export const RH_FLAG_TERMS = 2;
const NO_CONSENT = { wallet: "0x0000000000000000000000000000000000000000", deadline: 0n, signature: "0x" };

// ---------------------------------------------------------------------------
// rhAccounts
// ---------------------------------------------------------------------------

/** The Send ID of a wallet (0 if it has none). */
export async function accountOf(c, wallet) {
  return num(await c.view(need(c, "accountOf"), [getAddress(wallet)]));
}
export async function walletsOf(c, account) {
  const n = pick(c, NAMES.walletsOf);
  if (!n) return [];
  return [...(await c.view(n, [account]))].map((a) => a.toLowerCase());
}
export async function isRelayable(c, selector) {
  return !!(await c.view(need(c, "isRelayable"), [selector]));
}
export async function isOperator(c, address) {
  return !!(await c.view(need(c, "isOperator"), [getAddress(address)]));
}
/**
 * May the game server relay for this account? A wallet account can turn relaying off (rhSetRelayOptIn;
 * rhAccount's `relayOptIn`, the view's last field); an email account always relays. A build without the
 * field relays.
 */
export async function relayOptIn(c, account) {
  const n = pick(c, NAMES.account);
  if (!n) return true;
  const v = await c.view(n, [account]);
  const on = field(v, "relayOptIn", 15);
  return on === undefined || on === null ? true : !!on;
}
export async function isModerator(c, address) {
  const n = pick(c, NAMES.isModerator);
  return n ? !!(await c.view(n, [getAddress(address)])) : false;
}
/** When a Send ID was made (chain seconds), or null when the view can't say. */
export async function accountCreatedAt(c, account) {
  const n = pick(c, NAMES.account);
  if (!n) return null;
  const v = await c.view(n, [account]);
  const at = field(v, "createdAt", 2);
  return at === undefined || at === null ? null : Number(at);
}
/** A readable name for a Send ID: its @handle when it has one, else "Send ID #n". */
export async function nameOf(c, account) {
  const n = pick(c, NAMES.account);
  if (n) {
    try {
      const v = await c.view(n, [account]);
      const h = field(v, "handle", 4);
      if (typeof h === "string" && h) return "@" + h;
    } catch {}
  }
  return `Send ID #${account}`;
}

/** rhRelay(account, call) calldata. */
export function relayData(c, account, data) {
  return c.encode(need(c, "relay"), [account, data]);
}

/**
 * Has the operator vouch an email account (the server checked its email, password
 * and age/terms answers): rhVouch(handle, ADULT|TERMS, invite, consent). Sends it
 * and reads RhAccountCreated from the receipt: { account, hash }.
 */
export async function vouchAccount(c, { username, invite = "0x", consent = NO_CONSENT }) {
  const fn = need(c, "vouchAccount");
  const hash = await c.sendData(c.encode(fn, [username, RH_FLAG_ADULT | RH_FLAG_TERMS, invite, consent]), "operator", fn);
  return { hash, ...(await vouchedAccountOf(c, hash)) };
}
/** The account a vouch transaction made (reverted: true when it did not land). */
export async function vouchedAccountOf(c, hash) {
  const r = await c.receipt(hash);
  if (Number(r.status) !== 1) return { account: null, reverted: true };
  const made = c.eventsOf(r).find((x) => x.ev.name === "RhAccountCreated");
  return { account: made ? num(arg(made.ev, "account")) : null };
}
/** Links a wallet to a vouched account with that wallet's EIP-712 consent (rhLinkDigest). */
export async function vouchLink(c, { account, wallet, deadline, signature }) {
  const fn = need(c, "vouchLink");
  return c.sendData(c.encode(fn, [account, { wallet: getAddress(wallet), deadline, signature }]), "operator", fn);
}

export async function vouchOffer(c, { account, wallet }) {
  const fn = need(c, "vouchOffer");
  return c.sendData(c.encode(fn, [account, getAddress(wallet)]), "operator", fn);
}
export async function vouchUnlink(c, { account, wallet }) {
  const fn = need(c, "vouchUnlink");
  return c.sendData(c.encode(fn, [account, getAddress(wallet)]), "operator", fn);
}

/** LibRhAccounts' EIP-712 domain (ACCOUNTS.md): { name "SendRH", version "1", chain id, the diamond }. */
async function domain(c) {
  return { name: "SendRH", version: "1", chainId: await c.chainId(), verifyingContract: await c.diamond() };
}
const LINK_TYPES = { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
const INVITE_TYPES = { RhInvite: [{ name: "redeemer", type: "address" }] };

/** What a wallet signs to consent to joining `account` (account 0: a new email account), checked against rhLinkDigest. */
export async function linkTypedData(c, { account, wallet, deadline }) {
  const nonce = BigInt(await c.view(need(c, "consentNonce"), [getAddress(wallet)]));
  const message = { account: BigInt(account), wallet: getAddress(wallet), nonce, deadline: BigInt(deadline) };
  const d = await domain(c);
  const n = pick(c, NAMES.linkDigest);
  if (n && TypedDataEncoder.hash(d, LINK_TYPES, message) !== (await c.view(n, [message.account, message.wallet, nonce, message.deadline]))) {
    throw new Error("glue: the RhLink digest does not match the chain's rhLinkDigest");
  }
  return { domain: d, types: LINK_TYPES, primaryType: "RhLink", message };
}

/** The site's invite-code rule (JustSendIt server.js:14667): upper case, letters and digits, at most 24. */
export const normInviteCode = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);
/** The key a code derives (ACCOUNTS.md): keccak256("SendRH invite:" || code). The chain keeps only its address. */
export const inviteKey = (code) => new Wallet(keccak256(toUtf8Bytes("SendRH invite:" + normInviteCode(code))));
/**
 * The code key's EIP-712 signature of RhInvite(redeemer): what rhJoin (redeemer = the wallet) and rhVouch
 * (redeemer = the operator) take as `invite`. Checked against the chain's rhInviteDigest when it has one.
 */
export async function inviteSignature(c, code, redeemer) {
  const d = await domain(c);
  const message = { redeemer: getAddress(redeemer) };
  const n = pick(c, NAMES.inviteDigest);
  if (n && TypedDataEncoder.hash(d, INVITE_TYPES, message) !== (await c.view(n, [message.redeemer]))) {
    throw new Error("glue: the RhInvite digest does not match the chain's rhInviteDigest");
  }
  return inviteKey(code).signTypedData(d, INVITE_TYPES, message);
}

/** The address an invite signature (RhInvite(redeemer)) recovers to, over the chain's own rhInviteDigest (lower case), or null. */
export async function inviteSigner(c, invite, redeemer) {
  const n = pick(c, NAMES.inviteDigest);
  if (!n || !/^0x[0-9a-fA-F]{130}$/.test(String(invite))) return null;
  try {
    return recoverAddress(await c.view(n, [getAddress(redeemer)]), invite).toLowerCase();
  } catch {
    return null;
  }
}

/*
 * The operator's chores below are each asked of the chain first (an eth_call) and sent only when they
 * would change something. `gate`, when given, is asked just before a send (the purse's duty budget,
 * purse.mjs): false skips the send and answers { skipped: true }.
 */
const gated = (gate) => !gate || gate();

/** RH_PROBATION_*: what rhProbationCheck would answer now (an eth_call), and the send when it changes something. */
export const PROBATION = { NONE: 0, HOLDING: 1, CLEARED: 2, BROKEN: 3 };
export async function probationCheck(c, account, send = false, gate) {
  const fn = need(c, "probationCheck");
  const result = Number(await c.view(fn, [account]));
  if (send && (result === PROBATION.CLEARED || result === PROBATION.BROKEN)) {
    if (!gated(gate)) return { result, skipped: true };
    return { result, hash: await c.send(fn, [account]) };
  }
  return { result };
}

// ---------------------------------------------------------------------------
// rhPoints: levels (for the bell's level-ups)
// ---------------------------------------------------------------------------

export async function levelOf(c, account) {
  const points = BigInt(await c.view(need(c, "pointsOf"), [account]));
  const level = Number(await c.view(need(c, "levelForXp"), [points]));
  const t = pick(c, NAMES.titleForLevel);
  return { points, level, title: t ? String(await c.view(t, [level])) : "" };
}
export async function squadLevel(c, sid) {
  return Number(field(await c.view(need(c, "squad"), [BigInt(sid)]), "level", 15));
}

/** rhSettleDecay, sent only when the account's missed days would take something (rhDecayForecast's `pending`). */
export async function settleDecay(c, account, gate) {
  const fn = need(c, "settleDecay");
  const f = pick(c, NAMES.decayForecast);
  // the forecast view; without it, the settle itself as an eth_call answers what it would drain
  const pending = f ? BigInt(field(await c.view(f, [BigInt(account)]), "pending", 1) ?? 0) : BigInt(await c.view(fn, [BigInt(account)]));
  if (pending <= 0n) return { pending };
  if (!gated(gate)) return { pending, skipped: true };
  return { pending, hash: await c.send(fn, [BigInt(account)]) };
}

/** The ISO race week of a chain time (LibRhPoints.week): weeks run Monday 00:00 UTC to the next. */
export const raceWeek = (t) => Math.floor((Math.floor(Number(t) / 86400) + 3) / 7);
export const raceWeekEnd = (w) => (Number(w) * 7 + 4) * 86400;
/**
 * rhSettleWeek for a finished Biggest Sender week, sent only when it pays someone: { settled } when it
 * already is, { winners: 0 } for an empty board, { refused } when the chain refuses it (not open, too
 * late...), { notOver } when it is not over yet.
 */
export async function settleWeek(c, week, gate) {
  const fn = need(c, "settleWeek");
  const v = pick(c, NAMES.biggestSender);
  if (v) {
    const w = await c.view(v, [BigInt(week)]);
    if (field(w, "settled", 3)) return { settled: true };
    if (!(field(w, "standings", 6)?.length > 0)) return { winners: 0 };
  }
  let winners;
  try {
    winners = Number(await c.view(fn, [BigInt(week)]));
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    if (e.refusal?.name === "RhWeekNotOver") return { notOver: true };
    return { refused: e.refusal?.name ?? e.message };
  }
  if (!winners) return { winners: 0 };
  if (!gated(gate)) return { winners, skipped: true };
  return { winners, hash: await c.send(fn, [BigInt(week)]) };
}

// ---------------------------------------------------------------------------
// rhCommunity: rechecks and proposal deadlines
// ---------------------------------------------------------------------------

/** The spaces where an account holds a verified place now: its communities (kind 1) and squads (kind 2). */
export async function verifiedSpacesOf(c, account) {
  const out = [];
  if (pick(c, NAMES.communitiesOf)) {
    for (const cid of await c.view(need(c, "communitiesOf"), [account])) {
      if (field(await c.view(need(c, "communityMember"), [cid, account]), "verified", 2)) out.push(spaceId(SPACE_COMMUNITY, cid));
    }
  }
  if (pick(c, NAMES.squadsOf)) {
    for (const sid of await c.view(need(c, "squadsOf"), [account])) {
      if (field(await c.view(need(c, "squadMember"), [sid, account]), "verified", 2)) out.push(spaceId(SPACE_SQUAD, sid));
    }
  }
  return out;
}
/** rhRecheck: asked first (an eth_call); sent only when the account no longer stands, so a holder costs no gas. */
export async function recheck(c, account, space, gate) {
  const fn = need(c, "recheck");
  const standing = !!(await c.view(fn, [account, BigInt(space)]));
  if (standing) return { standing };
  if (!gated(gate)) return { standing, skipped: true };
  return { standing, hash: await c.send(fn, [account, BigInt(space)]) };
}
/** A proposal's clock: { deadline (chain seconds, 0 none), due (a resolve would change it now), over, round, community }. */
export async function proposalClock(c, pid) {
  const v = await c.view(need(c, "proposal"), [BigInt(pid)]);
  const status = Number(field(v, "status", 4) ?? 0);
  const round = Number(field(v, "round", 6) ?? 0) || (status === 3 ? 2 : status === 2 ? 1 : 0); // RH_PROP_OPEN 2, RH_PROP_ROUND2 3
  const community = field(v, "community", 1);
  return {
    deadline: Number(field(v, "deadline", 19)),
    due: !!field(v, "due", 20),
    over: Number(field(v, "resolvedAt", 18)) > 0 || Number(field(v, "deadline", 19)) === 0,
    round,
    community: community === undefined || community === null ? null : BigInt(community).toString(),
  };
}
/** A community's space id (what rhRecheck takes for a place in it). */
export const communitySpace = (cid) => spaceId(SPACE_COMMUNITY, cid);
export async function proposalResolve(c, pid) {
  return c.send(need(c, "proposalResolve"), [BigInt(pid)]);
}

// ---------------------------------------------------------------------------
// rhCalls: the observation cadence and lazy settlement (CALLS.md, "for the game server")
// ---------------------------------------------------------------------------

/** rhObserveMany for up to 32 pairs: asked first, sent only when it would record something. */
export async function observeMany(c, pairs, gate) {
  const fn = need(c, "observeMany");
  const list = pairs.map((p) => getAddress(p));
  const recorded = Number(await c.view(fn, [list]));
  if (!(recorded > 0)) return { recorded };
  if (!gated(gate)) return { recorded, skipped: true };
  return { recorded, hash: await c.send(fn, [list]) };
}
/**
 * rhSettleCall / rhSettleHop: asked first (the steps a settlement would walk), sent only when there are
 * steps and `due(steps)` says they are worth a transaction now.
 */
export async function settleCall(c, id, { gate, due } = {}) {
  const fn = need(c, "settleCall");
  const steps = Number(await c.view(fn, [BigInt(id)]));
  if (!(steps > 0) || (due && !due(steps))) return { steps };
  if (!gated(gate)) return { steps, skipped: true };
  return { steps, hash: await c.send(fn, [BigInt(id)]) };
}
export async function settleHop(c, callId, account, { gate, due } = {}) {
  const fn = need(c, "settleHop");
  const steps = Number(await c.view(fn, [BigInt(callId), account]));
  if (!(steps > 0) || (due && !due(steps))) return { steps };
  if (!gated(gate)) return { steps, skipped: true };
  return { steps, hash: await c.send(fn, [BigInt(callId), account]) };
}
/** Is the call still earning (not dead, not rugged)? */
export async function callEarning(c, id) {
  const v = await c.view(need(c, "callInfo"), [BigInt(id)]);
  return !field(v, "dead", 27) && !field(v, "rugged", 28);
}

/** ERC-20 Transfer: a gate token leaving a member's wallet may cost them a place (COMMUNITY.md: recheck on a sale). */
export const TRANSFER_TOPIC = keccak256(toUtf8Bytes("Transfer(address,address,uint256)"));

// ---------------------------------------------------------------------------
// spaces: a space id is (kind << 248) | id; 0 is the main Send Wall
// ---------------------------------------------------------------------------

export async function spaceIsPrivate(c, space) {
  if (BigInt(space) === 0n) return false;
  return !!(await c.view(need(c, "spaceIsPrivate"), [BigInt(space)]));
}
/** May `account` write words in `space`? */
export async function spaceCanPost(c, space, account) {
  if (!account) return false;
  return !!(await c.view(need(c, "spaceCanPost"), [BigInt(space), account]));
}
/** May `account` read `space`'s words now (a verified member who still passes the gate)? */
export async function spaceCanRead(c, space, account) {
  if (!account) return false;
  const n = pick(c, NAMES.spaceCanRead) ?? need(c, "spaceCanPost");
  return !!(await c.view(n, [BigInt(space), account]));
}
const SPACE_COMMUNITY = 1n; // contracts/sendrh/interfaces/IRhSpaces.sol
const SPACE_SQUAD = 2n;
export const spaceId = (kind, id) => ((BigInt(kind) << 248n) | BigInt(id)).toString();

// ---------------------------------------------------------------------------
// founders' invite posts (COMMUNITY.md): real RhPostCreated posts of kind ANNOUNCE, words the site's sentence
// ---------------------------------------------------------------------------

export const POST_ANNOUNCE = 4; // LibRhSocial RH_POST_ANNOUNCE
export const INVITE_STARTED = 1;
export const INVITE_LIVE = 2;
const LIVE_THRESHOLD = 10; // LibRhCommunity RH_LIVE_THRESHOLD (the site's LIVE_THRESHOLD)
/** LibRhCommunity.inviteHash: keccak256(abi.encode(bytes32("cinvite"), community, kind)), the post's template hash. */
export const inviteHash = (cid, kind) => keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32", "uint256", "uint8"], [encodeBytes32String("cinvite"), BigInt(cid), Number(kind)])).toLowerCase();
/** The site's communityInvitePost sentence (S:4887-4890), from the community token's symbol. */
export function inviteText(kind, symbol) {
  const sym = `$${symbol || "?"}`;
  return Number(kind) === INVITE_LIVE
    ? `🎉 The ${sym} community is LIVE. Come say something — hold ${sym} and you are in.`
    : `🏘️ Started a community for ${sym}. It needs ${LIVE_THRESHOLD} holders to go live — if you hold ${sym}, come and join.`;
}
/** An invite post's community and kind, if a RhPostCreated is one: ANNOUNCE, no length, and the template's hash. */
export function invitePostOf(ev) {
  if (ev?.name !== "RhPostCreated" || Number(arg(ev, "kind")) !== POST_ANNOUNCE || Number(arg(ev, "len") ?? 0) !== 0) return null;
  const cid = arg(ev, "link");
  if (!cid) return null;
  const hash = String(arg(ev, "contentHash")).toLowerCase();
  for (const kind of [INVITE_STARTED, INVITE_LIVE]) if (inviteHash(cid, kind) === hash) return { community: BigInt(cid).toString(), kind, hash, post: String(arg(ev, "id")), founder: num(arg(ev, "author")), space: BigInt(arg(ev, "space") ?? 0).toString() };
  return null;
}
const ERC20_SYMBOL = "0x95d89b41"; // symbol()
/** An ERC-20's symbol (string or bytes32), or null. */
export async function tokenSymbol(c, token) {
  try {
    const out = await c.adapter.rpc("eth_call", [{ to: getAddress(token), data: ERC20_SYMBOL }, "latest"]);
    try {
      return AbiCoder.defaultAbiCoder().decode(["string"], out)[0] || null;
    } catch {
      return Buffer.from(String(out).slice(2, 66), "hex").toString("utf8").replace(/\0+$/, "") || null;
    }
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// the content store: events that carry a content hash, and what they say about it
// ---------------------------------------------------------------------------

const RH_ITEM_PRIVATE = 4; // LibRhSocial: written in a private space

/**
 * Per event: the hash's argument, its author (an argument, a ref the indexer
 * remembered, or the wallet that sent it), its space and privacy when the event
 * says, `hold` for words that stay with their author until a later event opens
 * them (a proposal draft: P1, a draft is visible only to its author), `kinds`: the
 * kinds of words that ride in it (a profile's fields match by kind), and `ref`: the on-chain item the words
 * become (post:7, comment:3, proposal:2, profile:5:bio...). A confirmed row keeps
 * its ref, and the release events below act on that ref and its author only, never
 * on a hash alone: another account's item carrying the same hash confirms, opens or
 * drops nothing of anyone else's. Only these events confirm words.
 */
export const CONTENT_EVENTS = {
  RhPostCreated: {
    hash: (ev) => arg(ev, "contentHash"),
    len: (ev) => arg(ev, "len"), // the UTF-8 bytes the author declared (SOCIAL.md: checked before the words are shown)
    author: (ev) => arg(ev, "author"),
    space: (ev) => arg(ev, "space"),
    private: (ev) => (Number(arg(ev, "flags")) & RH_ITEM_PRIVATE) !== 0,
    kinds: ["post", "callnote"], // a Send Call's note is its wall post too (rhCall posts it)
    ref: (ev) => `post:${arg(ev, "id")}`,
  },
  RhCommentCreated: { hash: (ev) => arg(ev, "contentHash"), len: (ev) => arg(ev, "len"), author: (ev) => arg(ev, "author"), kinds: ["comment"], ref: (ev) => `comment:${arg(ev, "id")}` },
  RhCallMade: {
    hash: (ev) => arg(ev, "noteHash"),
    author: (ev) => arg(ev, "account"),
    space: (ev) => (BigInt(arg(ev, "squad") ?? 0) ? spaceId(SPACE_SQUAD, arg(ev, "squad")) : "0"),
    private: (ev) => BigInt(arg(ev, "squad") ?? 0) !== 0n,
    kinds: ["callnote"],
    ref: (ev) => `call:${arg(ev, "id")}`,
  },
  RhHopCommented: { hash: (ev) => arg(ev, "textHash"), author: (ev) => arg(ev, "author"), kinds: ["hopcomment"], ref: (ev) => `hopcomment:${arg(ev, "id")}` },
  // the profile's words (ACCOUNTS.md): each field's hash, by the store's kind
  RhProfileSet: {
    hash: (ev) => {
      const p = arg(ev, "profile");
      return p ? { avatar: p.avatar, bio: p.bio, twitter: p.twitter, instagram: p.instagram } : {};
    },
    author: (ev) => arg(ev, "account"),
    ref: (ev, row) => `profile:${arg(ev, "account")}:${row.kind}`,
  },
  RhProposalCreated: { hash: (ev) => arg(ev, "textHash"), author: (ev) => arg(ev, "author"), hold: true, kinds: ["proposal"], ref: (ev) => `proposal:${arg(ev, "proposal")}` },
  RhSquadProfileSet: { hash: (ev) => arg(ev, "bio"), authorRef: (ev) => `squad:${arg(ev, "squad")}`, kinds: ["squadbio"], ref: (ev) => `squad:${arg(ev, "squad")}:bio` },
  // a moderator's own words for a strike or a restriction (lodge.js): the moderator's wallet sent it
  RhStruck: { hash: (ev) => arg(ev, "reason"), authorWallet: (ev) => arg(ev, "by"), kinds: ["reason"], ref: (ev, row, ctx) => `reason:${arg(ev, "account")}:${ctx?.block}:${ctx?.logIndex}` },
  RhRestricted: { hash: (ev) => arg(ev, "reason"), authorWallet: (ev) => arg(ev, "by"), kinds: ["reason"], ref: (ev, row, ctx) => `reason:${arg(ev, "account")}:${ctx?.block}:${ctx?.logIndex}` },
};

/**
 * What the indexer remembers for events that only name a thing later: refs
 * (`post:7` -> its author and space) and group members (who a fan-out reaches).
 * Each returns a list of { ref, author, space, hash } / { join | leave: group, account }.
 */
export const REMEMBER = {
  RhPostCreated: (ev) => [{ ref: `post:${arg(ev, "id")}`, author: arg(ev, "author"), space: arg(ev, "space"), hash: arg(ev, "contentHash") }],
  RhCommentCreated: (ev) => [{ ref: `comment:${arg(ev, "id")}`, author: arg(ev, "author"), hash: arg(ev, "contentHash") }],
  RhCallMade: (ev) => [{ ref: `call:${arg(ev, "id")}`, author: arg(ev, "account"), hash: arg(ev, "noteHash") }],
  RhProposalCreated: (ev) => [{ ref: `proposal:${arg(ev, "proposal")}`, author: arg(ev, "author"), space: arg(ev, "community"), hash: arg(ev, "textHash") }],
  RhCommunityStarted: (ev) => [{ ref: `community:${arg(ev, "community")}`, author: arg(ev, "founder") }, { community: arg(ev, "community"), token: arg(ev, "token") }],
  RhSquadCreated: (ev) => [{ ref: `squad:${arg(ev, "squad")}`, author: arg(ev, "owner") }, { join: `squad:${arg(ev, "squad")}`, account: arg(ev, "owner") }],
  RhSquadJoined: (ev) => [{ join: `squad:${arg(ev, "squad")}`, account: arg(ev, "account") }],
  RhSquadLeft: (ev) => [{ leave: `squad:${arg(ev, "squad")}`, account: arg(ev, "account") }],
  RhSquadPaused: (ev) => [{ leave: `squad:${arg(ev, "squad")}`, account: arg(ev, "account") }],
  RhCommunityJoined: (ev) => [arg(ev, "verified") ? { join: `community:${arg(ev, "community")}`, account: arg(ev, "account") } : { leave: `community:${arg(ev, "community")}`, account: arg(ev, "account") }],
  RhCommunityLeft: (ev) => [{ leave: `community:${arg(ev, "community")}`, account: arg(ev, "account") }],
  RhCommunitySlotLost: (ev) => [{ leave: `community:${arg(ev, "community")}`, account: arg(ev, "account") }],
};

/**
 * Events that open held words (`open`), or delete words for good (`drop`, `by`):
 * an author's delete and a moderator's takedown are on-chain flags, and the
 * server deletes the words (SOCIAL.md: "the server deletes the words"). Each names
 * the item's ref, and its author when the event carries one; the store acts only on
 * the row that ref confirmed, written by that author.
 */
export const RELEASE = {
  RhProposalOpened: (ev) => ({ open: `proposal:${arg(ev, "proposal")}` }),
  RhProposalWithdrawn: (ev) => ({ drop: `proposal:${arg(ev, "proposal")}`, by: "author" }),
  RhPostDeleted: (ev) => ({ drop: `post:${arg(ev, "id")}`, by: "author", author: arg(ev, "author") }),
  RhPostHidden: (ev) => ({ drop: `post:${arg(ev, "id")}`, by: "moderator", author: arg(ev, "author") }),
  RhCommentHidden: (ev) => ({ drop: `comment:${arg(ev, "id")}`, by: "moderator", author: arg(ev, "author") }),
};

// ---------------------------------------------------------------------------
// pictures (media.mjs): the events that carry a picture's hash, and the ones that end it
// ---------------------------------------------------------------------------

/**
 * Per event: the picture's hash, whose item it is, what the picture is for (`use`: a post's picture or
 * a profile picture), the item it becomes (`ref`), and its space and privacy. A picture is confirmed
 * only by its own uploader's item, for the use it was uploaded for. `replaces`: the ref's earlier
 * picture goes when a new one (or none) takes its place (a profile picture changed or cleared).
 */
export const MEDIA_EVENTS = {
  RhPostCreated: {
    media: (ev) => arg(ev, "media"),
    author: (ev) => arg(ev, "author"),
    use: "post",
    ref: (ev) => `post:${arg(ev, "id")}`,
    space: (ev) => arg(ev, "space"),
    private: (ev) => (Number(arg(ev, "flags")) & RH_ITEM_PRIVATE) !== 0,
  },
  RhProfileSet: {
    media: (ev) => arg(ev, "profile")?.avatarImg,
    author: (ev) => arg(ev, "account"),
    use: "avatar",
    ref: (ev) => `profile:${arg(ev, "account")}:avatarImg`,
    replaces: true,
  },
};
/** Events that end an item's picture for good: an author's delete, a moderator's takedown (the item's ref and author). */
export const MEDIA_DROP = {
  RhPostDeleted: (ev) => ({ ref: `post:${arg(ev, "id")}`, author: arg(ev, "author"), by: "author" }),
  RhPostHidden: (ev) => ({ ref: `post:${arg(ev, "id")}`, author: arg(ev, "author"), by: "moderator" }),
};

// ---------------------------------------------------------------------------
// post alerts (alerts.mjs): "tell me when this person posts"
// ---------------------------------------------------------------------------

/** A new post as an alert sees it: { id, author, space, private, hash, len, media, kind }, or null for any other event. */
export function postOf(ev) {
  if (ev?.name !== "RhPostCreated") return null;
  return {
    id: String(arg(ev, "id")),
    author: num(arg(ev, "author")),
    space: BigInt(arg(ev, "space") ?? 0).toString(),
    private: (Number(arg(ev, "flags")) & RH_ITEM_PRIVATE) !== 0,
    hash: String(arg(ev, "contentHash") ?? "").toLowerCase(),
    len: num(arg(ev, "len")) ?? 0,
    media: String(arg(ev, "media") ?? "").toLowerCase(),
    kind: num(arg(ev, "kind")) ?? 0,
  };
}
/** An unfollow (RhFollowed with `on` false): { follower, followee }, or null. */
export function unfollowOf(ev) {
  if (ev?.name !== "RhFollowed" || arg(ev, "on")) return null;
  return { follower: num(arg(ev, "follower")), followee: num(arg(ev, "followee")) };
}
/** Since when (chain seconds) `follower` follows `followee`; 0 when not. */
export async function followSince(c, follower, followee) {
  return num(await c.view(need(c, "followSince"), [BigInt(follower), BigInt(followee)]));
}

/** The diamond's owner (ERC-173 owner(), the core OwnershipFacet: not in the SendRH ABI, so a raw call), lower case; null if unreadable. */
export async function diamondOwner(c) {
  try {
    const out = await c.adapter.rpc("eth_call", [{ to: await c.diamond(), data: "0x8da5cb5b" }, "latest"]);
    const hex = String(out ?? "");
    return /^0x[0-9a-fA-F]{64}$/.test(hex) ? ("0x" + hex.slice(26)).toLowerCase() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// the relay: the site's per-account limits before the operator pays (by function name)
// ---------------------------------------------------------------------------

/** [function name or pattern, bucket, max, window]. The first match counts. */
export const RELAY_BUCKETS = [
  [/^rhSocial(Comment)$|^rhHopComment$/, "cmt", 25, 10 * MIN], // W8, C10: shared with Sent It comments (17813)
  [/^rhSocialReact$|^rhHopReact$/, "react", 60, 10 * MIN], // W7, C9 (17734, 18117)
  [/^rhSocialVote$/, "vote", 50, 10 * MIN], // W6 (17772)
  [/^rhSocialPost$/, "post", 12, 10 * MIN], // W2, K6, Q3: every wall (17683)
  [/^rhSocialFollow$/, "follow", 30, MIN], // G1 (17862)
  [/^rhSocial(Pin|Unpin)$/, "pin", 60, MIN], // X1 (19220)
  [/^rhSocial(Watch|Unwatch)$/, "wl", 60, MIN], // X3 (19160)
  [/^rhCheckIn$/, "checkin", 20, 10 * MIN], // C8
  [/^rhEgg/, "egg", 30, 10 * MIN], // C16
  [/^rh(Community|Squad)(Join|Leave)$/, "join", 30, 10 * MIN], // K2, Q2 (19938, 19956)
  [/^rhProposalVote$/, "pvote", 30, 10 * MIN], // P1
  [/^rhProposalCreate$/, "proposal", 5, DAY], // P1: 5 drafts a day
  [/^rhCommunityStart$/, "commstart", 3, DAY], // K1: 3 a day
  [/^rhSquadCreate$/, "squadstart", 3, DAY], // Q1: 3 a day (30 attempts an hour)
  [/^rhSquadSetProfile$/, "squadset", 20, HOUR], // Q1: settings 20 an hour
  [/^rhHop$/, "hop", 40, 10 * MIN], // C7 (18179)
  [/^rhCall$/, "call", 10, 10 * MIN], // C1 (17953)
  [/^rhRocketLaunch$/, "arcade", 10, 10 * MIN], // arcade /start (ARCADE.md)
  [/^rhRocketCashOut$/, "cashout", 30, 10 * MIN], // one open flight: this only stops a flood
  [/^rhRocketBoard$/, "board", 20, 10 * MIN], // also on-chain
  [/^rhSet(Profile|WallStyle|Handle)$|^rhShareTicket$|^rhAcceptTerms$/, "profile", 20, HOUR], // D1, W12
  [/^(sendling|wardrobe|workshop|prizeDraw|rally|rental)[A-Z]/, "sendlings", 40, 10 * MIN], // the Sendlings group (contracts/sendlings/): a full look is 10 equips
  [/^realm[A-Z]/, "realm", 40, 10 * MIN], // the Kingdom Realm (contracts/realm/): a hero, its outfit, a plot lease
  [/^citadel[A-Z]/, "citadel", 40, 10 * MIN], // the Sendlands (contracts/citadel/): a deposit into the pack, a withdrawal, a barter
  [/./, "other", 30, 10 * MIN],
];

/**
 * Diamond-only hooks: functions that trust `msg.sender == address(this)`, which inside `rhRelay` is the diamond
 * too, so a relayed one would run as the module that calls it. The relay refuses them by signature, whatever the
 * chain's relayable list says (a mistaken `rhSetRelayable` must never make the operator their caller): SendRH's
 * own (LibRhAccounts.diamondOnly refuses to mark them as well) and the Sendlings group's (every function ISendlings.sol
 * marks "Diamond only, never relayable", the Rally's two among them; the sendling, wardrobe and rally modules also refuse
 * a hook whose selector is marked, the prize draw's earn does not).
 * game/sendrh/test/sendlings-relay.test.mjs reads ISendlings.sol's hooks, finds every function of the group that trusts
 * a self-call (any module's requireDiamond() included) and checks each one is here. Also here: the role-gated name clear
 * (rhAdminClearHandles, round 5): its caller's role is read from its own address, the diamond's inside a relay, so the
 * relay never carries it (LibRhAccounts.diamondOnly refuses its mark too).
 */
export const NEVER_RELAY = [
  "rhRelay(uint256,bytes)",
  "rhFlagAccount(uint256,bytes32)",
  "rhSocialModulePost(uint256,uint8,uint256,uint256,bytes32,uint256)",
  "rhSpaceOnWall(uint256,uint8,uint256,uint256,uint256,uint256)",
  "rhCommunityOnCall(address,uint256,uint256)",
  "rhSpaceCredit(uint256,uint8,uint256,uint256,bytes32)",
  "rhSquadCredit(uint256,uint256,uint256,bytes32)",
  "seasonCredit(uint256,uint256)",
  "seasonServerCredit(uint256,(uint256,uint256,bytes32)[])",
  "rhAwardGame(address,bytes32,uint256,bytes32)",
  "sendlingGrantXp(uint256,uint256,bytes32)",
  "sendlingSetRenter(uint256,uint256,uint64)",
  "sendlingFuelCredit(uint256,uint256)",
  "sendlingFuelCreditEarned(uint256,uint256,uint256)",
  "sendlingFuelPay(uint256,address,uint256)",
  "wardrobeMintFor(address,uint256,uint256)",
  "wardrobeReleaseAll(uint256,address)",
  "prizeDrawEarn(uint256,uint256,bytes32)",
  "rallyOutfitChanged(uint256)",
  "rallySentOff(uint256)",
  "rhAdminClearHandles(uint256[],bytes32[])",
];
/** NEVER_RELAY's selectors: selector -> signature. */
export const NEVER_RELAY_SELECTORS = new Map(NEVER_RELAY.map((sig) => [keccak256(toUtf8Bytes(sig)).slice(0, 10), sig]));
/** Per account per UTC day, whatever the action: the operator's ETH is shared. */
export const RELAY_DAY_MAX = 400;
export const RELAY_DAY_GAS = 40_000_000n;
/** The most gas one relay may use (and what each relay reserves until it is settled). */
export const RELAY_GAS_CAP = 3_000_000n;
/**
 * LibSendPower.EARN_GAS_NEEDED: what a move that earns XP must have left before its self-call (EARN_GAS 3M,
 * plus 1/63 of it for the call's 63/64 rule, plus 10k), so its estimate is at least this whatever it burns.
 */
export const EARN_GAS_NEEDED = 3_000_000n + 3_000_000n / 63n + 10_000n;
/**
 * Moves that may use more, by function name: [pattern, cap]. The Sendlings group's relayable moves earn XP
 * (and Prize Tickets, a 300k-400k allowance of their own), so they estimate past RELAY_GAS_CAP: EARN_GAS_NEEDED plus
 * their own cost, the heaviest measured (test/practice-upgrade.ts prints each) well under 2M of its own. The
 * budgets count what a relay burns (relay.mjs settles them to the receipt), not this.
 */
export const RELAY_GAS_CAPS = [
  [/^(sendling|wardrobe|workshop|prizeDraw|rally|rental)[A-Z]/, EARN_GAS_NEEDED + 2_000_000n],
  [/^realm[A-Z]/, EARN_GAS_NEEDED + 1_000_000n], // the Kingdom Realm's relayable moves earn XP too
  [/^citadel[A-Z]/, EARN_GAS_NEEDED + 1_000_000n], // the Sendlands' barter earns XP; a 32-line deposit burns well under 1M
];
/** The most gas a relay of `fn` may use (and what it reserves until settled). */
export const relayGasCap = (fn) => RELAY_GAS_CAPS.find(([re]) => re.test(fn ?? ""))?.[1] ?? RELAY_GAS_CAP;

// ---------------------------------------------------------------------------
// Rocket Run (ARCADE.md): the keeper's adapter
// ---------------------------------------------------------------------------

/** keccak256(abi.encode(seed)) for a bytes32 seed: what the operator commits (rhRocketCommitmentOf). */
export const seedHash = (seed) => keccak256(seed).toLowerCase();

/** AdminFacet's read of a module's pause (it isn't one of the SendRH facets the server's own ABI is built from). */
const ADMIN = new Interface(["function adminIsPaused(bytes32 module) view returns (bool)"]);
const ARCADE_MODULE = encodeBytes32String("sendrh.arcade"); // LibRhArcade.MODULE
export function arcadeAdapter(c) {
  return {
    /** Rocket Run is retired on this world: the owner paused its module for good (lib/seeds/rocket.ts). No launch will ever take a seed. */
    async retired() {
      const out = await c.adapter.rpc("eth_call", [{ to: await c.diamond(), data: ADMIN.encodeFunctionData("adminIsPaused", [ARCADE_MODULE]) }, "latest"]);
      return ADMIN.decodeFunctionResult("adminIsPaused", out)[0];
    },
    /** The module is in the build AND cut into this world's diamond. */
    available: async () => {
      const commit = pick(c, NAMES.rocketCommit);
      const reveal = pick(c, NAMES.rocketReveal);
      return !!(commit && reveal && (await c.deployed(commit)) && (await c.deployed(reveal)));
    },
    /** Commitments queued and not yet taken by a launch. */
    async seedsLeft() {
      const n = pick(c, NAMES.rocketQueue);
      return n ? num(field(await c.view(n), "pending", 2)) : null;
    },
    maxBatch: 256,
    commit: (hashes) => c.send(need(c, "rocketCommit"), [hashes]),
    reveal: (flight, seed) => c.send(need(c, "rocketReveal"), [BigInt(flight), seed]),
    /** rhRocketReveal's calldata (for the keeper's check against the latest block before it sends). */
    revealData: (flight, seed) => c.encode(need(c, "rocketReveal"), [BigInt(flight), seed]),
    /** rhRocketClaim: a flight whose deadline passed unrevealed, settled in the player's favour (unpauses launches). */
    claim: (flight) => c.send(need(c, "rocketClaim"), [BigInt(flight)]),
    claimData: (flight) => c.encode(need(c, "rocketClaim"), [BigInt(flight)]),
    /**
     * The flight's crash time in chain seconds: launchedAt + crashSecond, from the module's own pure function
     * of the operator's seed and the player's salt (rhRocketCrashFor). The only place the crash is computed.
     */
    async crashAt(launch, seed) {
      const r = await c.view(need(c, "rocketCrashFor"), [seed, launch.playerSalt, BigInt(launch.account), BigInt(launch.flight)]);
      return launch.launchedAt + num(field(r, "crashSecond", 1));
    },
    /** rhRocketBacklog: the oldest flight waiting for a result, when its reveal is overdue, and whether launches are paused. */
    async backlog() {
      const n = pick(c, NAMES.rocketBacklog);
      if (!n) return null;
      const r = await c.view(n);
      return { oldestOpen: String(field(r, "oldestOpen", 0) ?? 0), overdueAt: num(field(r, "overdueAt", 1)), paused: !!field(r, "paused", 2) };
    },
    /** Is the flight over on-chain (revealed or claimed)? */
    async settled(flight) {
      const n = pick(c, NAMES.rocketFlight);
      if (!n) return null;
      const v = await c.view(n, [BigInt(flight)]);
      return num(field(v, "settledAt", 12)) > 0;
    },
    launchOf(ev) {
      if (ev?.name !== "RhRocketLaunched") return null;
      return {
        flight: String(arg(ev, "flightId")),
        hash: String(arg(ev, "commitment")).toLowerCase(),
        account: num(arg(ev, "account")),
        launchedAt: num(arg(ev, "launchedAt")),
        deadline: num(arg(ev, "deadline")),
        playerSalt: String(arg(ev, "playerSalt") ?? "0x" + "00".repeat(32)).toLowerCase(), // the player's half of the crash
      };
    },
    cashOutOf: (ev) => (ev?.name === "RhRocketCashedOut" ? { flight: String(arg(ev, "flightId")) } : null),
    settleOf: (ev) => (ev?.name === "RhRocketSettled" ? { flight: String(arg(ev, "flightId")) } : null),
  };
}

/**
 * rhRocketBoard(on, hint) calldata for an account's flight today, with the insert
 * hint walked to the end (ARCADE.md: rhArcadeBoardHint until `complete`), at most
 * `maxPages` reads (a board longer than that gets the hint reached so far, and the
 * chain answers RhRocketBoardHint if it is not good enough).
 */
export async function rocketBoardData(c, account, on, maxPages = 32) {
  const fn = need(c, "rocketBoard");
  let hint = 0n;
  if (on) {
    const state = await c.view(need(c, "arcadeState"), [account]);
    const flightId = BigInt(field(state, "lastFlight", 3));
    if (!flightId) return c.encode(fn, [true, 0n]); // no flight: the chain refuses it with its own reason
    const flight = await c.view(need(c, "rocketFlight"), [flightId]);
    const day = BigInt(field(flight, "day", 2));
    for (let i = 0; i < maxPages; i++) {
      const r = await c.view(need(c, "boardHint"), [day, flightId, hint]);
      hint = BigInt(field(r, "hint", 0));
      if (field(r, "complete", 1)) break;
    }
  }
  return c.encode(fn, [!!on, hint]);
}

// ---------------------------------------------------------------------------
// the bell: the catalogue (inventory-social.md N2, inventory-identity.md E1)
// ---------------------------------------------------------------------------

const RH_PERMANENT = 32_503_680_000;
const RH_DECAY_GRACE_DAYS = 2; // LibRhPoints: days away that cost nothing
const untilText = (s) => `${new Date(Number(s) * 1000).toUTCString().slice(0, 16)} 00:00 UTC`;
const x18 = (v) => (Number(BigInt(v) / 10n ** 14n) / 10_000).toFixed(2);
const short = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`;
const day = (s) => new Date(Number(s) * 1000).toISOString().slice(0, 10);

/**
 * One rule per event: `to` (the account or accounts told; `x.members(group)` for a
 * fan-out), the bucket `kind` (social | alert | anything else), `icon`, `text`,
 * `href` (a game path), `actor` (whose doing it was: the per-actor throttle and
 * the mute filter use it), and `once` (social rows go through notifyOnce). A rule
 * never tells an account about its own doing.
 */
export const NOTIFY = {
  RhReacted: {
    when: (ev) => !!arg(ev, "on"),
    to: (ev) => arg(ev, "postAuthor"),
    actor: (ev) => arg(ev, "account"),
    kind: "social",
    icon: (ev) => (arg(ev, "rocket") ? "🚀" : "🔥"),
    text: async (ev, x) => `${await x.name(arg(ev, "account"))} reacted ${arg(ev, "rocket") ? "🚀" : "🔥"} to your post`,
    href: (ev) => `/p/${arg(ev, "post")}`,
    once: true,
  },
  RhVoted: {
    when: (ev) => Number(arg(ev, "vote")) === 1 && Number(arg(ev, "previous")) !== 1,
    to: (ev) => arg(ev, "postAuthor"),
    actor: (ev) => arg(ev, "account"),
    kind: "social",
    icon: "⬆️",
    text: async (ev, x) => `${await x.name(arg(ev, "account"))} upvoted your post`,
    href: (ev) => `/p/${arg(ev, "post")}`,
    once: true,
  },
  RhCommentCreated: {
    to: (ev) => arg(ev, "postAuthor"),
    actor: (ev) => arg(ev, "author"),
    kind: "social",
    icon: "💬",
    text: async (ev, x) => {
      const quote = x.quote(arg(ev, "contentHash"), 60, arg(ev, "author"));
      return `${await x.name(arg(ev, "author"))} commented on your post${quote ? `: “${quote}”` : ""}`;
    },
    href: (ev) => `/p/${arg(ev, "post")}`,
    once: true,
  },
  RhFollowed: {
    when: (ev) => !!arg(ev, "on"),
    to: (ev) => arg(ev, "followee"),
    actor: (ev) => arg(ev, "follower"),
    kind: "social",
    icon: "⭐",
    text: async (ev, x) => `${await x.name(arg(ev, "follower"))} followed you`,
    href: (ev) => `/u/${arg(ev, "follower")}`,
    once: true,
  },
  RhHopReacted: {
    when: (ev) => !!arg(ev, "on"),
    to: (ev) => arg(ev, "hopper"),
    actor: (ev) => arg(ev, "reactor"),
    kind: "social",
    icon: (ev) => (Number(arg(ev, "kind")) === 2 ? "🚀" : "🔥"),
    text: async (ev, x) => `${await x.name(arg(ev, "reactor"))} reacted ${Number(arg(ev, "kind")) === 2 ? "🚀" : "🔥"} to your Sent It`,
    href: (ev) => `/calls/${arg(ev, "callId")}`,
    once: true,
  },
  RhHopCommented: {
    to: (ev) => arg(ev, "hopper"),
    actor: (ev) => arg(ev, "author"),
    kind: "social",
    icon: "💬",
    text: async (ev, x) => {
      const quote = x.quote(arg(ev, "textHash"), 60, arg(ev, "author"));
      return `${await x.name(arg(ev, "author"))} commented on your Sent It${quote ? `: “${quote}”` : ""}`;
    },
    href: (ev) => `/calls/${arg(ev, "callId")}`,
    once: true,
  },
  RhHopped: {
    to: (ev) => arg(ev, "caller"),
    actor: (ev) => arg(ev, "account"), // for "not about your own doing" only: the text names nobody (N2)
    kind: "points",
    icon: "🚀",
    text: () => "Someone Sent It on your call",
    href: (ev) => `/calls/${arg(ev, "callId")}`,
  },
  RhCallRung: {
    to: (ev, x) => x.ref(`call:${arg(ev, "id")}`)?.author,
    kind: "points",
    icon: "🚀",
    text: (ev) => `Your Send Call hit ${arg(ev, "x")}×`,
    href: (ev) => `/calls/${arg(ev, "id")}`,
  },
  RhCallRugged: {
    to: (ev) => arg(ev, "account"),
    kind: "restriction",
    icon: "💀",
    text: () => "A token you called was rugged: your daily call allowance went down",
    href: (ev) => `/calls/${arg(ev, "id")}`,
  },
  RhSquadJoined: {
    when: (ev) => !arg(ev, "requalified"),
    to: (ev, x) => x.ref(`squad:${arg(ev, "squad")}`)?.author,
    actor: (ev) => arg(ev, "account"),
    kind: "points",
    icon: "🛡️",
    text: async (ev, x) => `${await x.name(arg(ev, "account"))} joined your squad`,
    href: (ev) => `/squad/${arg(ev, "squad")}`,
  },
  RhSquadPaused: {
    to: (ev) => arg(ev, "account"),
    kind: "alert",
    icon: "🛡️",
    text: () => "Your squad place was paused: you no longer hold enough for its gate. Join again to re-check.",
    href: (ev) => `/squad/${arg(ev, "squad")}`,
  },
  RhProposalOpened: {
    // every other verified member (at most 200, no mute filter: N2)
    to: (ev, x) => {
      const p = x.ref(`proposal:${arg(ev, "proposal")}`);
      return p ? x.members(`community:${p.space}`, 200).filter((a) => a !== p.author) : [];
    },
    noMute: true,
    kind: "community",
    icon: "🗳️",
    text: () => "A new proposal is open for votes in your community",
    href: (ev, x) => `/community/${x.ref(`proposal:${arg(ev, "proposal")}`)?.space ?? ""}`,
  },
  RhCommunitySlotLost: {
    to: (ev) => arg(ev, "account"),
    kind: "alert",
    icon: "🏛️",
    text: () => "Your verified place in a community was paused: you hold less than its floor now. Join again to re-check.",
    href: (ev) => `/community/${arg(ev, "community")}`,
  },
  RhFounderBonus: {
    to: (ev) => arg(ev, "founder"),
    kind: "community",
    icon: "🏛️",
    text: () => "Your community went live, and the founder bonus is yours",
    href: (ev) => `/community/${arg(ev, "community")}`,
  },
  // the Fitting Room's lending desk: a loan offered to you waits until you take it (S15 of the 78d93b3 audit: an unasked
  // loan never fills your sixteen), so the bell tells you its number
  // anyone may offer anyone a loan, again and again (take it back, offer again): social, so the per-actor throttle
  // holds it to 3 rows in 10 minutes and it is trimmed with the social rows, never pushing out a wallet-linked or a
  // moderation notice (#26 of the f4d8199 check)
  WardrobeLent: {
    to: (ev) => arg(ev, "borrower"),
    actor: (ev) => arg(ev, "lender"),
    kind: "social",
    once: true,
    icon: "🤝",
    text: async (ev, x) => {
      const n = Number(arg(ev, "amount") ?? 1);
      const rent = BigInt(arg(ev, "rent") ?? 0);
      const price = rent ? `for ${(rent / 10n ** 18n).toLocaleString("en-US")} SEND` : "for free";
      return `${await x.name(arg(ev, "lender"))} offers you ${n} cop${n === 1 ? "y" : "ies"} of wardrobe item #${arg(ev, "typeId")} ${price} (loan #${arg(ev, "loanId")}): take it at the Fitting Room's lending desk`;
    },
  },
  RhPostHidden: { to: (ev) => arg(ev, "author"), kind: "alert", icon: "🧹", text: () => "A moderator removed your post" },
  RhCommentHidden: { to: (ev) => arg(ev, "author"), kind: "alert", icon: "🧹", text: () => "A moderator removed your comment" },
  // a module's automatic flag that struck nobody (inside a relay, or a protected account): the moderators' review queue
  RhFlagForReview: {
    to: (ev, x) => x.moderators(),
    noMute: true,
    kind: "alert",
    icon: "🚩",
    text: async (ev, x) =>
      `For review: ${await x.name(arg(ev, "account"))} was flagged by a module's trap` +
      (Number(arg(ev, "why")) === 1 ? " inside a relayed move (the game server acted, so nobody was struck)" : Number(arg(ev, "why")) === 2 ? " (a protected account: the owner's or a moderator's)" : "") +
      ". Have a look in the Lodge.",
    href: (ev) => `/u/${arg(ev, "account")}`,
  },
  RhRestricted: {
    to: (ev) => arg(ev, "account"),
    kind: "restriction",
    icon: "🔇",
    text: (ev) => (Number(arg(ev, "until")) >= RH_PERMANENT ? "Your account is read-only" : `Your account is read-only until ${day(arg(ev, "until"))}`),
  },
  RhStruck: {
    to: (ev) => arg(ev, "account"),
    kind: "restriction",
    icon: "🚫",
    text: (ev) => `A strike was added to your account (${arg(ev, "strikes")} in all)${Number(arg(ev, "until")) ? `: read-only until ${day(arg(ev, "until"))}` : ""}`,
  },
  RhUnrestricted: { to: (ev) => arg(ev, "account"), kind: "restriction", icon: "🔊", text: () => "Your account can post again" },
  RhWalletLinked: {
    to: (ev) => arg(ev, "account"),
    kind: "wallet",
    icon: "👛",
    text: (ev) => `A wallet was linked to your account: ${short(arg(ev, "wallet"))}`,
  },
  // Biggest Sender (S:12934): the week's winners, with their prize
  RhWeekPrize: {
    to: (ev) => arg(ev, "account"),
    kind: "points",
    icon: "🏆",
    text: (ev) =>
      `Biggest Sender: you finished #${arg(ev, "rank")} this week with ${Number(arg(ev, "score")).toLocaleString("en-US")} XP. ` +
      (arg(ev, "applied")
        ? `Your prize: a ${(Number(arg(ev, "boost100")) / 100).toFixed(2).replace(/\.?0+$/, "")}× XP boost added on top of everything you earn until ${untilText(arg(ev, "until"))}. The board has reset — the race is on again. 🚀`
        : "You already hold a later week's prize, so this one is not added. The board has reset — the race is on again. 🚀"),
    href: (ev) => `/u/${arg(ev, "account")}`,
  },
  // decay (S:21442): "losing Send Power silently would be the worst version of this" (here: the chain's XP counter; the level never drops)
  RhPointsDecayed: {
    when: (ev) => BigInt(arg(ev, "amount") ?? 0) > 0n,
    to: (ev) => arg(ev, "account"),
    kind: "points",
    icon: "📉",
    text: (ev) => {
      const away = Number(arg(ev, "streak")) > RH_DECAY_GRACE_DAYS;
      return (
        `Your on-chain XP counter decayed by ${Number(arg(ev, "amount")).toLocaleString("en-US")} (${Math.round(Number(arg(ev, "pct10"))) / 10}%; your level stays) — ` +
        (away ? `${arg(ev, "streak")} days without checking in. Check in to stop it.` : "read-only mode. This stops when your restriction lifts.")
      );
    },
    href: (ev) => `/u/${arg(ev, "account")}`,
  },
  RhRocketSettled: {
    when: (ev) => !!arg(ev, "won"),
    to: (ev) => arg(ev, "account"),
    kind: "points",
    icon: "🚀",
    text: (ev) => `Rocket Run: cashed out at ${x18(arg(ev, "cashedX"))}×, a ${(Number(arg(ev, "boost100")) / 100).toFixed(2)}× XP boost for the next 24h`,
    href: () => "/arcade",
  },
};

/** What still has to be confirmed with the module authors (the report lists it too). */
export const PENDING = [

  "RhCallRung's `x` unit (an integer multiple is assumed)",
  "the $100 holder proof ARCADE.md mentions for relayed launches is skipped: it needs a USD price, which the game server does not have (website-only, decision 2)",
];
