/**
 * A stub chain for the SendRH server's tests: a chain adapter (chain.mjs's shape)
 * over a JavaScript "diamond" that answers with the SendRH modules' own
 * signatures (contracts/sendrh/, 2026-10-28) for the parts the server uses. It
 * keeps blocks, logs and receipts, checks every send with a preflight like the
 * real adapters (a refusal is never broadcast), and counts what was broadcast.
 */
import { AbiCoder, Interface, Transaction, TypedDataEncoder, Wallet, getAddress, keccak256, verifyTypedData } from "ethers";
import { mergeAbis } from "../abi.mjs";

export const STUB_ABI = [
  // the diamond's loupe (ERC-2535)
  "function facetAddress(bytes4 selector) view returns (address)",
  // AdminFacet's read of a module's pause
  "function adminIsPaused(bytes32 module) view returns (bool)",
  // rhAccounts
  "function rhRelay(uint256 account, bytes call) returns (bytes result)",
  "function rhIsRelayable(bytes4 selector) view returns (bool)",
  "function rhIsOperator(address who) view returns (bool)",
  "function rhIsModerator(address who) view returns (bool)",
  "function rhSetOperator(address operator, bool allowed)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccountWallets(uint256 id) view returns (address[])",
  "function rhAccount(uint256 id) view returns ((uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, bool relayOptIn) v)",
  "event RhRelayOptIn(uint256 indexed account, bool on)",
  "error RhRelayOptedOut(uint256 account)",
  "event RhModeratorSet(address indexed moderator, bool allowed)",
  "event RhFlagForReview(uint256 indexed account, bytes32 reason, uint8 why)",
  "event RhConnectTokenSet(address indexed token)",
  "function rhVouch(string handle, uint32 flags, bytes invite, (address wallet, uint256 deadline, bytes signature) consent) returns (uint256 id)",
  "event RhAccountCreated(uint256 indexed account, uint8 kind, address indexed wallet, address indexed by)",
  "event RhRelayed(uint256 indexed account, address indexed operator, bytes4 indexed selector)",
  "event RhWalletLinked(uint256 indexed account, address indexed wallet)",
  "event RhWalletUnlinked(uint256 indexed account, address indexed wallet)",
  "function rhInviteDigest(address redeemer) view returns (bytes32)",
  "function rhConsentNonce(address wallet) view returns (uint256)",
  "function rhLinkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function rhVouchOffer(uint256 account, address wallet)",
  "function rhVouchLink(uint256 account, (address wallet, uint256 deadline, bytes signature) consent)",
  "function rhLinkWallet((address wallet, uint256 deadline, bytes signature) consent)",
  "function rhVouchUnlink(uint256 account, address wallet)",
  "function rhProbationCheck(uint256 account) returns (uint8 result)",
  "event RhLinkOffered(uint256 indexed account, address indexed wallet, uint64 expiresAt)",
  "event RhBoughtOut(uint256 indexed account, address indexed payer, uint256 cost, uint64 holdUntil, uint256 floor)",
  "event RhProbationCleared(uint256 indexed account)",
  "error RhNeedInvite()",
  "error RhBadConsent(address wallet)",
  // rhSocial: the follow graph (game/meta/friends.mjs reads it both ways)
  "function rhSocialFollowSince(uint256 follower, uint256 followee) view returns (uint64)",
  // rhPoints
  "function rhPointsOf(uint256 account) view returns (uint256 points)",
  "function rhLevelForXp(uint256 xp) pure returns (uint256)",
  "function rhTitleForLevel(uint256 level) pure returns (string)",
  "event RhPointsAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount, uint256 mult100)",
  // rhCommunity
  "function rhRecheck(uint256 account, uint256 space) returns (bool standing)",
  "function rhCommunitiesOf(uint256 account) view returns (uint256[])",
  "function rhSquadMemberOf(uint256 account) view returns (uint256[])",
  "function rhCommunityMember(uint256 cid, uint256 account) view returns ((uint256 account, bool member, bool verified, bool founder, uint64 joinedAt, uint64 checkedAt, uint256 convictionXp, uint256 convictionLevel))",
  "function rhSquadMember(uint256 sid, uint256 account) view returns ((uint256 account, bool member, bool verified, uint8 role, uint64 joinedAt, uint64 checkedAt))",
  "function rhSquad(uint256 sid) view returns ((uint256 id, uint256 level) v)",
  "function rhProposal(uint256 pid) view returns ((uint256 id, uint256 community, uint8 status, uint8 round, uint64 resolvedAt, uint64 deadline, bool due) v)",
  "function rhProposalResolve(uint256 pid) returns (bool changed)",
  "event RhCommunityStarted(uint256 indexed community, address indexed token, uint256 indexed founder, uint8 gateKind, uint256 gateValue, uint32 flags)",
  "event RhCommunityInvite(uint256 indexed community, uint256 indexed founder, uint8 kind)",
  "event RhCommunitySlotLost(uint256 indexed community, uint256 indexed account, uint256 held, uint256 need)",
  "event RhSquadCreated(uint256 indexed squad, uint256 indexed owner, address indexed gateToken, uint8 gateKind, uint256 gateValue)",
  "event RhSquadJoined(uint256 indexed squad, uint256 indexed account, bool requalified)",
  "event RhSquadPaused(uint256 indexed squad, uint256 indexed account, uint256 held, uint256 need)",
  "event RhSquadXp(uint256 indexed squad, uint256 indexed account, bytes32 indexed ref, uint256 amount, uint256 xp)",
  "event RhProposalResolved(uint256 indexed proposal, uint256 round, uint8 status, uint8 reason, uint256 yes, uint256 no, uint256 abstain)",
  // rhCalls
  "function rhObserveMany(address[] pairs) returns (uint256 recorded)",
  "function rhSettleCall(uint256 id) returns (uint256 steps)",
  "function rhSettleHop(uint256 callId, uint256 account) returns (uint256 steps)",
  "function rhCallInfo(uint256 id) view returns ((uint256 id, bool dead, bool rugged) v)",
  "event RhCallMade(uint256 indexed id, uint256 indexed account, address indexed token, address pair, uint256 squad, bytes32 noteHash, uint256 postId, bool noDyor, uint256 opened)",
  "event RhHopped(uint256 indexed callId, uint256 indexed account, uint256 indexed caller, bool paying, bool funded, uint256 paid)",
  "event RhHopFunded(uint256 indexed callId, uint256 indexed account, bool funded, uint256 value)",
  "event RhCrewSeat(uint256 indexed callId, uint256 indexed account, bool seated, uint256 value)",
  "event RhCallHoldFloorsSet(uint256 fundMin, uint256 crewMin)",
  "event RhTokenListed(address indexed token, bool listed, address indexed by)",
  "event RhCommunityGateReset(uint256 indexed community, uint8 oldKind, uint256 oldValue, uint8 gateKind, uint256 gateValue)",
  "event RhCallPairDead(address indexed pair, bool dead)",
  // a gate token (another contract's event, at its own address)
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "error RhReadOnly(uint256 account, uint64 until)",
  "error RhNotRelayable(bytes4 selector)",
  "error RhNotOperator(address caller)",
  "error RhHandleTaken(string handle)",
  "error RhNeedAge()",
  // spaces
  "function rhSpaceIsPrivate(uint256 space) pure returns (bool)",
  // an ERC-20's symbol (a community's token)
  "function symbol() view returns (string)",
  "function rhSpaceCanPost(uint256 space, uint256 account) view returns (bool)",
  "function rhSpaceCanRead(uint256 space, uint256 account) view returns (bool)",
  // the diamond's owner (ERC-173, the core OwnershipFacet: the server reads it raw)
  "function owner() view returns (address)",
  // follows and the profile (post alerts, profile pictures)
  "function rhSocialFollow(uint256 account) returns (bool on)",
  "event RhFollowed(uint256 indexed follower, uint256 indexed followee, bool on, uint32 followers)",
  "function rhSetProfile((bytes32 avatar, bytes32 bio, bytes32 twitter, bytes32 instagram, bytes32 avatarImg, bytes32 headerImg, bytes32 bgImg) p)",
  "event RhProfileSet(uint256 indexed account, (bytes32 avatar, bytes32 bio, bytes32 twitter, bytes32 instagram, bytes32 avatarImg, bytes32 headerImg, bytes32 bgImg) profile)",
  // the wall
  "function rhSocialPost(bytes32 contentHash, uint256 len, bytes32 media, uint256 space, bool board, address[] tokens) returns (uint256 id)",
  "function rhSocialReact(uint256 id, bool rocket) returns (bool on, uint32 count)",
  "function rhDeposit(uint256 amount) payable",
  "event RhPostCreated(uint256 indexed id, uint256 indexed author, uint256 indexed space, uint8 kind, uint8 flags, bytes32 contentHash, uint16 len, bytes32 media, uint256 link, address[] tokens)",
  "event RhReacted(uint256 indexed post, uint256 indexed account, uint256 indexed postAuthor, bool rocket, bool on, uint32 count)",
  "error RhSocialTooLong(uint256 len, uint256 max)",
  "event RhPostDeleted(uint256 indexed id, uint256 indexed author)",
  "event RhPostHidden(uint256 indexed id, uint256 indexed author, address indexed moderator, uint8 reason)",
  "event RhCommentCreated(uint256 indexed id, uint256 indexed post, uint256 indexed author, uint256 postAuthor, bytes32 contentHash, uint16 len, address[] tokens)",
  // communities and proposals (events only: tests emit them with emitLog)
  "event RhCommunityJoined(uint256 indexed community, uint256 indexed account, bool verified, bool requalified)",
  "event RhCommunityLeft(uint256 indexed community, uint256 indexed account, bool hadSlot)",
  "event RhProposalCreated(uint256 indexed proposal, uint256 indexed community, uint256 indexed author, bytes32 textHash)",
  "event RhProposalOpened(uint256 indexed proposal, uint256 electorate, uint256 quorumR1, uint256 quorumR2, uint256 endsAt)",
  "event RhProposalWithdrawn(uint256 indexed proposal)",
  "event RhProposalVoted(uint256 indexed proposal, uint256 indexed account, uint256 round, uint8 choice)",
  "event RhCommentHidden(uint256 indexed id, uint256 indexed post, address indexed moderator, uint256 author, uint8 reason)",
  "event RhStruck(uint256 indexed account, uint8 strikes, uint8 level, uint64 until, bytes32 reason, bool sybil, address indexed by)",
  // rhPoints: decay and the Biggest Sender week
  "function rhSettleDecay(uint256 account) returns (uint256 drained)",
  "function rhDecayForecast(uint256 account) view returns ((uint256 points, uint256 pending, uint256 settledThrough, bool showedUp, uint256 streak, uint256 awayPct10, uint256 readOnlyPct10, uint256 pct10, bool readOnly, bool protectedByFloor, uint256 drain, uint256 nextSweepAt) v)",
  "function rhSettleWeek(uint256 week) returns (uint256 winners)",
  "function rhBiggestSender(uint256 week) view returns ((uint256 week, uint256 startsAt, uint256 endsAt, bool settled, uint256 settledAt, uint256 until, (uint256 account, uint256 score, uint256 rank, uint256 level, uint256 boost100)[] standings) v)",
  "event RhPointsDecayed(uint256 indexed account, uint256 indexed day, bytes32 indexed ref, uint256 amount, uint256 pct10, uint256 streak)",
  "event RhWeekPrize(uint256 indexed week, uint256 indexed account, uint256 rank, uint256 score, uint256 boost100, uint256 until, bool applied)",
  "error RhWeekNotOver(uint256 week, uint256 endsAt)",
  "error RhWeekAlreadySettled(uint256 week)",
  "error RhWeekNotOpen(uint256 week, uint256 firstWeek)",
  // Rocket Run (ARCADE.md)
  "function rhRocketCommit(bytes32[] hashes) returns (uint256 firstIndex)",
  "function rhRocketQueue() view returns (uint256 next, uint256 committed, uint256 pending, uint256 revealWindow)",
  "function rhRocketLaunch(bytes32 playerSalt) returns (uint256 flightId)",
  "function rhRocketClaim(uint256 flightId)",
  "function rhRocketBacklog() view returns (uint256 oldestOpen, uint256 overdueAt, bool paused)",
  "function rhRocketCashOut() returns (uint256 flightId, uint256 cashedX)",
  "function rhRocketReveal(uint256 flightId, bytes32 seed)",
  "function rhRocketCrashFor(bytes32 seed, bytes32 playerSalt, uint256 account, uint256 flightId) pure returns (uint256 crashX, uint256 crashSecond)",
  "function rhRocketFlight(uint256 flightId) view returns ((uint256 id, uint256 account, uint256 day, uint256 launchedAt, uint256 deadline, uint8 status, bool cashed, uint256 cashSecond, uint256 cashedAt, uint256 cashedX, uint256 crashX, uint256 boost100, uint256 settledAt, bool byClaim, bool over, bool claimable, bytes32 commitment, bytes32 playerSalt) v)",
  "event RhRocketLaunched(uint256 indexed flightId, uint256 indexed account, uint256 day, uint256 launchedAt, uint256 deadline, uint256 commitIndex, bytes32 commitment, bytes32 playerSalt)",
  "event RhRocketCashedOut(uint256 indexed flightId, uint256 indexed account, uint256 second, uint256 cashedX)",
  "event RhRocketSettled(uint256 indexed flightId, uint256 indexed account, bool won, bool byClaim, uint256 cashedX, uint256 crashX, uint256 boost100)",
  "function rhArcadeState(uint256 account) view returns ((uint256 boost100, uint256 boostUntil, bool playedToday, uint256 lastFlight, bool cashedToday, bool onBoard, bool boardOff, uint256 resetsAt) v)",
  "function rhArcadeBoardHint(uint256 day, uint256 flightId, uint256 from) view returns (uint256 hint, bool complete)",
  "function rhRocketBoard(bool on, uint256 hint)",
  "event RhRocketBoardSet(uint256 indexed day, uint256 indexed account, bool on)",
  "error RhRocketBoardHint(uint256 hint)",
  "error RhRocketNoSeed()",
  "error RhRocketStillFlying(uint256 flightId)",
  "error RhRocketNotOpen(uint256 flightId)",
  "error RhRocketWrongSeed(uint256 flightId)",
  "error RhRocketRevealClosed(uint256 flightId, uint256 deadline)",
  "error RhRocketRevealPending(uint256 flightId, uint256 deadline)",
  "error RhRocketOperatorBehind(uint256 flightId, uint256 overdueAt)",
];

class Revert extends Error {
  constructor(iface, name, args = []) {
    super(`execution reverted: ${name}`);
    this.data = iface.encodeErrorResult(name, args);
  }
}

/**
 * @param o.extraAbi  more ABI (another module's, from the build) the stub's diamond answers
 * @param o.extra     (call, { relayed, sender, write, emit, revert }) => outputs | undefined: what it answers for a
 *                    function of extraAbi (undefined: "no such function"); `revert(name, args)` throws its error
 */
export function stubChain({ chainId = 31337, revealWindow = 3600, extraAbi = [], extra = null } = {}) {
  const iface = new Interface(extraAbi.length ? mergeAbis([STUB_ABI, extraAbi]) : STUB_ABI);
  const diamond = getAddress("0x00000000000000000000000000000000000d1a30");
  const operator = Wallet.createRandom().address;
  const owner = Wallet.createRandom().address;
  const st = {
    timeOffset: 0,
    block: 1,
    blocks: [{ number: 0, timestamp: Math.floor(Date.now() / 1000) }],
    logs: [],
    receipts: new Map(),
    broadcast: [], // every tx that reached the chain
    estimates: 0,
    relayable: new Set(),
    operators: new Set([operator.toLowerCase()]),
    moderators: new Set(),
    follows: new Set(), // "follower>followee" (rhSocialFollowSince)
    accounts: new Map(), // wallet -> id
    wallets: new Map(), // id -> [wallet]
    handles: new Map(), // id -> handle
    lastId: 0,
    readOnly: new Map(), // id -> until
    privateSpaces: new Set(),
    members: new Map(), // space -> Set(account)
    posts: [],
    commits: [], // { hash, used }
    flights: new Map(), // id -> { account, hash, launchedAt, deadline, cashedOut, settled, seed }
    lastFlight: 0,
    revealWindow,
    missing: new Set(), // function names in the build but not cut into this diamond
    pausedModules: new Set(), // the modules the owner paused (their bytes32 ids)
    inviteGate: false,
    codes: new Set(), // invite code key addresses (lower case)
    nonces: new Map(), // wallet -> consent nonce
    offers: [],
    unlinked: [],
    probation: new Map(), // account -> RH_PROBATION_* result
    points: new Map(), // account -> points
    places: new Map(), // `${kind}:${id}:${account}` -> { verified, holds }
    proposals: new Map(), // pid -> { deadline, resolvedAt, round }
    squadLevels: new Map(),
    observedAt: new Map(), // pair -> chain time of its last observation
    callSteps: new Map(), // call id -> steps a settlement would walk
    hopSteps: new Map(), // `${call}:${account}` -> steps
    deadCalls: new Set(),
    boardHint: 9n, // where the next line goes on the Rocket Riders board
    board: [],
    balance: 10n ** 21n, // every address's ETH (the operator's floor tests lower it)
    decay: new Map(), // account -> Send Power its missed days would take now
    noRelay: new Set(), // accounts that turned relaying off (rhSetRelayOptIn(false))
    symbols: new Map(), // token address (lower case) -> symbol
    revertNext: null, // (data) => true: the next matching send is mined and reverts (status 0, no effect)
    weeks: new Map(), // week -> { standings: [{ account, score }], settled }
    profiles: new Map(), // account -> profile tuple
    diamondOwner: null, // owner(): the stub's `owner` address unless a test names another
    created: new Map(), // account -> its creation (chain seconds); 0 (long ago) unless a test sets it
  };
  let blockAt = null; // a call run against the latest block sees that block's time
  const now = () => blockAt ?? Math.floor(Date.now() / 1000) + st.timeOffset;
  const latestTs = () => st.blocks[st.block - 1].timestamp;
  const REVEAL_GRACE = 66 + 120; // LibRhArcade: second 66 plus the grace
  /** The oldest flight waiting for a result, and whether launches are paused for it. */
  const backlog = () => {
    const open = [...st.flights].find(([, f]) => !f.settled);
    if (!open) return [0n, 0n, false];
    const overdueAt = open[1].launchedAt + REVEAL_GRACE;
    return [BigInt(open[0]), BigInt(overdueAt), now() > overdueAt];
  };
  const sel = (name) => iface.getFunction(name).selector;
  for (const fn of ["rhSocialPost", "rhSocialReact", "rhRocketLaunch", "rhRocketCashOut", "rhRocketBoard", "rhSocialFollow", "rhSetProfile"]) st.relayable.add(sel(fn));

  function signUp(wallet, name) {
    const id = ++st.lastId;
    st.accounts.set(wallet.toLowerCase(), id);
    st.wallets.set(id, [wallet.toLowerCase()]);
    st.handles.set(id, name ?? `user${id}`);
    return id;
  }
  const sendToken = getAddress("0x00000000000000000000000000000000005e0d00");
  const domain = { name: "SendRH", version: "1", chainId, verifyingContract: diamond };
  const INVITE = { RhInvite: [{ name: "redeemer", type: "address" }] };
  const LINK = { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
  const places = (kind, account) => [...st.places].filter(([k]) => k.startsWith(`${kind}:`) && k.endsWith(`:${account}`)).map(([k]) => BigInt(k.split(":")[1]));
  const handleTaken = (h) => [...st.handles.values()].some((x) => x.toLowerCase() === h.toLowerCase());
  /** The crash second: 1 to 3 s after launch, from the seed and the player's salt (the real module: rhRocketCrashFor). */
  const crashSecondOf = (seed, salt, account, flight) => 1 + Number(BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32", "bytes32", "uint256", "uint256"], [seed, salt, account, flight]))) % 3n);

  /** Runs a call: `write` false for eth_call/eth_estimateGas, true to apply it. Answers { out, logs }. */
  function run({ from, data, value = 0n, to }, write) {
    const tx = iface.parseTransaction({ data, value });
    if (!tx) throw new Error("execution reverted: unknown selector");
    const sender = String(from ?? "").toLowerCase();
    const logs = [];
    const emit = (name, args) => {
      const e = iface.encodeEventLog(name, args);
      logs.push({ topics: e.topics, data: e.data });
    };
    const exec = (t, relayed) => {
      const a = t.args;
      const actor = () => {
        const id = relayed ?? st.accounts.get(sender) ?? 0;
        if (!id) throw new Error("execution reverted: RhNoAccount");
        return id;
      };
      if (st.missing.has(t.name)) throw new Error(`execution reverted: FunctionNotFound(${t.selector})`);
      switch (t.name) {
        case "symbol":
          return [st.symbols.get(String(to ?? "").toLowerCase()) ?? "TKN"];
        case "facetAddress": {
          const f = iface.getFunction(a[0]);
          return [f && !st.missing.has(f.name) ? diamond : "0x0000000000000000000000000000000000000000"];
        }
        case "rhIsRelayable":
          return [st.relayable.has(a[0])];
        case "rhIsOperator":
          return [st.operators.has(a[0].toLowerCase())];
        case "rhIsModerator":
          return [st.moderators.has(a[0].toLowerCase())];
        case "rhSocialFollowSince":
          return [st.follows.has(`${a[0]}>${a[1]}`) ? 1_700_000_000 : 0];
        case "rhAccountOf":
          return [st.accounts.get(a[0].toLowerCase()) ?? 0];
        case "rhAccountWallets":
          return [st.wallets.get(Number(a[0])) ?? []];
        case "rhAccount":
          return [[a[0], st.wallets.get(Number(a[0]))?.length ? 1 : 2, st.created.get(Number(a[0])) ?? 0, 3, st.handles.get(Number(a[0])) ?? "", !st.noRelay.has(Number(a[0]))]];
        case "rhSpaceIsPrivate":
          return [st.privateSpaces.has(a[0].toString())];
        case "owner":
          return [st.diamondOwner ?? owner];
        case "rhSocialFollow": {
          // a toggle, as the facet's; the graph is st.follows ("follower>followee")
          const me = actor();
          const k = `${me}>${a[0]}`;
          const on = !st.follows.has(k);
          if (write) {
            if (on) st.follows.add(k);
            else st.follows.delete(k);
            emit("RhFollowed", [me, a[0], on, [...st.follows].filter((x) => x.endsWith(`>${a[0]}`)).length]);
          }
          return [on];
        }
        case "rhSetProfile": {
          const me = actor();
          if (write) {
            st.profiles.set(me, a[0]);
            emit("RhProfileSet", [me, a[0]]);
          }
          return [];
        }
        case "rhSpaceCanPost":
        case "rhSpaceCanRead":
          return [!st.privateSpaces.has(a[0].toString()) || !!st.members.get(a[0].toString())?.has(Number(a[1]))];
        case "adminIsPaused":
          return [st.pausedModules.has(a[0])];
        case "rhRocketQueue": {
          const pending = st.commits.filter((c) => !c.used).length;
          return [st.commits.length - pending, st.commits.length, pending, st.revealWindow];
        }
        case "rhRocketCrashFor":
          return [2n * 10n ** 18n, crashSecondOf(a[0], a[1], a[2], a[3])];
        case "rhRocketBacklog":
          return backlog();
        case "rhRocketFlight": {
          const f = st.flights.get(a[0].toString());
          const z = "0x" + "00".repeat(32);
          return [[a[0], f?.account ?? 0, Math.floor((f?.launchedAt ?? 0) / 86400), f?.launchedAt ?? 0, f?.deadline ?? 0, 0, !!f?.cashedOut, 0, 0, 0, 0, 0, f?.settledAt ?? 0, !!f?.byClaim, false, false, f?.hash ?? z, f?.salt ?? z]];
        }
        case "rhArcadeState": {
          const last = [...st.flights].filter(([, f]) => f.account === Number(a[0])).map(([id]) => BigInt(id)).pop() ?? 0n;
          return [[0, 0, last > 0n, last, false, false, false, 0]];
        }
        case "rhArcadeBoardHint":
          // two pages: the walk from the top stops at 7, the next one finds the place
          return a[2] === 0n ? [7n, false] : [st.boardHint, true];
        case "rhRocketBoard": {
          const me = actor();
          if (a[0] && a[1] !== st.boardHint) throw new Revert(iface, "RhRocketBoardHint", [a[1]]);
          if (write) st.board.push({ account: me, on: a[0], hint: a[1] }), emit("RhRocketBoardSet", [0, me, a[0]]);
          return [];
        }
        case "rhInviteDigest":
          return [TypedDataEncoder.hash(domain, INVITE, { redeemer: a[0] })];
        case "rhConsentNonce":
          return [st.nonces.get(a[0].toLowerCase()) ?? 0];
        case "rhLinkDigest":
          return [TypedDataEncoder.hash(domain, LINK, { account: a[0], wallet: a[1], nonce: a[2], deadline: a[3] })];
        case "rhVouchOffer":
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          if (write) st.offers.push({ account: Number(a[0]), wallet: a[1] }), emit("RhLinkOffered", [a[0], a[1], now() + 600]);
          return [];
        case "rhVouchLink": {
          // the wallet's consent, as RhAccountsRules.useConsent checks it: its RhLink signature at its current nonce
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          const [account, c] = a;
          const nonce = st.nonces.get(c.wallet.toLowerCase()) ?? 0;
          let signer = null;
          try {
            signer = verifyTypedData(domain, LINK, { account, wallet: c.wallet, nonce, deadline: c.deadline }, c.signature);
          } catch {}
          if (!signer || signer.toLowerCase() !== c.wallet.toLowerCase()) throw new Revert(iface, "RhBadConsent", [c.wallet]);
          if (write) {
            st.nonces.set(c.wallet.toLowerCase(), nonce + 1);
            (st.wallets.get(Number(account)) ?? st.wallets.set(Number(account), []).get(Number(account))).push(c.wallet.toLowerCase());
            st.linked = [...(st.linked ?? []), { account: Number(account), wallet: c.wallet }];
            emit("RhWalletLinked", [account, c.wallet]);
          }
          return [];
        }
        case "rhVouchUnlink":
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          if (write) st.unlinked.push({ account: Number(a[0]), wallet: a[1] }), emit("RhWalletUnlinked", [a[0], a[1]]);
          return [];
        case "rhProbationCheck": {
          const r = st.probation.get(Number(a[0])) ?? 0;
          if (write && r >= 2) (st.probation.delete(Number(a[0])), emit("RhProbationCleared", [a[0]]));
          return [r];
        }
        case "rhPointsOf":
          return [st.points.get(Number(a[0])) ?? 0];
        case "rhLevelForXp":
          return [1n + a[0] / 100n];
        case "rhTitleForLevel":
          return [`Rank ${a[0]}`];
        case "rhCommunitiesOf":
          return [places(1, Number(a[0]))];
        case "rhSquadMemberOf":
          return [places(2, Number(a[0]))];
        case "rhCommunityMember":
          return [[a[1], true, !!st.places.get(`1:${a[0]}:${a[1]}`)?.verified, false, 0, 0, 0, 0]];
        case "rhSquadMember":
          return [[a[1], true, !!st.places.get(`2:${a[0]}:${a[1]}`)?.verified, 0, 0, 0]];
        case "rhRecheck": {
          const kind = Number(a[1] >> 248n);
          const id = a[1] & ((1n << 248n) - 1n);
          const p = st.places.get(`${kind === 3 ? 1 : kind}:${id}:${a[0]}`);
          const standing = !!p?.verified && p.holds;
          if (write && p && !standing && p.verified) {
            p.verified = false;
            if (kind === 2) emit("RhSquadPaused", [id, a[0], 0, 1]);
            else emit("RhCommunitySlotLost", [id, a[0], 0, 1]);
          }
          return [standing];
        }
        case "rhObserveMany": {
          const due = a[0].filter((p) => now() - (st.observedAt.get(p.toLowerCase()) ?? -1e12) >= 900);
          if (write) for (const p of due) st.observedAt.set(p.toLowerCase(), now());
          return [due.length];
        }
        case "rhSettleCall": {
          const n = st.callSteps.get(a[0].toString()) ?? 0;
          if (write) st.callSteps.set(a[0].toString(), 0);
          return [n];
        }
        case "rhSettleHop": {
          const k = `${a[0]}:${a[1]}`;
          const n = st.hopSteps.get(k) ?? 0;
          if (write) st.hopSteps.set(k, 0);
          return [n];
        }
        case "rhCallInfo":
          return [[a[0], st.deadCalls.has(a[0].toString()), false]];
        case "rhSquad":
          return [[a[0], st.squadLevels.get(a[0].toString()) ?? 1]];
        case "rhProposal": {
          const p = st.proposals.get(a[0].toString());
          const round = p ? (p.round === 2 ? 2 : 1) : 0;
          return [[a[0], p?.community ?? 0, p ? (p.resolvedAt ? 4 : round === 2 ? 3 : 2) : 0, round, p?.resolvedAt ?? 0, p?.deadline ?? 0, !!p && !p.resolvedAt && now() >= p.deadline]];
        }
        case "rhDecayForecast": {
          const pending = st.decay.get(Number(a[0])) ?? 0;
          return [[st.points.get(Number(a[0])) ?? 0, pending, 0, false, 4, 8, 0, 8, false, false, pending, 0]];
        }
        case "rhSettleDecay": {
          const pending = st.decay.get(Number(a[0])) ?? 0;
          if (write && pending > 0) {
            st.decay.set(Number(a[0]), 0);
            emit("RhPointsDecayed", [a[0], Math.floor(now() / 86400), "0x" + "00".repeat(32), pending, 8, 4]);
          }
          return [pending];
        }
        case "rhBiggestSender": {
          const w = st.weeks.get(Number(a[0]));
          const standings = (w?.standings ?? []).map((x, i) => [x.account, x.score, i + 1, 0, w?.settled ? 300 - 20 * i : 0]);
          return [[a[0], (Number(a[0]) * 7 - 3) * 86400, (Number(a[0]) * 7 + 4) * 86400, !!w?.settled, 0, 0, standings]];
        }
        case "rhSettleWeek": {
          const endsAt = (Number(a[0]) * 7 + 4) * 86400;
          if (now() < endsAt) throw new Revert(iface, "RhWeekNotOver", [a[0], endsAt]);
          const w = st.weeks.get(Number(a[0])) ?? { standings: [] };
          if (w.settled) throw new Revert(iface, "RhWeekAlreadySettled", [a[0]]);
          if (write) {
            w.settled = true;
            st.weeks.set(Number(a[0]), w);
            w.standings.forEach((x, i) => emit("RhWeekPrize", [a[0], x.account, i + 1, x.score, 300 - 20 * i, endsAt + 7 * 86400, true]));
          }
          return [w.standings.length];
        }
        case "rhProposalResolve": {
          const p = st.proposals.get(a[0].toString());
          const due = !!p && !p.resolvedAt && now() >= p.deadline;
          if (write && due) {
            if (p.round === 1) Object.assign(p, { round: 2, deadline: now() + 48 * 3600 }); // round 1 settled: round 2 runs 48 h
            else p.resolvedAt = now();
            emit("RhProposalResolved", [a[0], p.round, 1, 0, 0, 0, 0]);
          }
          return [due];
        }
        case "rhSetOperator":
          if (sender !== owner.toLowerCase()) throw new Revert(iface, "RhNotOperator", [from]);
          if (write) a[1] ? st.operators.add(a[0].toLowerCase()) : st.operators.delete(a[0].toLowerCase());
          return [];
        case "rhVouch": {
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          if ((Number(a[1]) & 1) === 0) throw new Revert(iface, "RhNeedAge", []);
          if (a[2] !== "0x") {
            const code = verifyTypedData(domain, INVITE, { redeemer: from }, a[2]).toLowerCase();
            if (!st.codes.has(code)) throw new Revert(iface, "RhNeedInvite", []);
            if (write) st.codes.delete(code);
          } else if (st.inviteGate) throw new Revert(iface, "RhNeedInvite", []);
          if (handleTaken(a[0])) throw new Revert(iface, "RhHandleTaken", [a[0]]);
          if (write) {
            const id = ++st.lastId;
            st.handles.set(id, a[0]);
            st.wallets.set(id, []);
            emit("RhAccountCreated", [id, 2, "0x0000000000000000000000000000000000000000", from]);
          }
          return [st.lastId + (write ? 0 : 1)];
        }
        case "rhRelay": {
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          if (st.noRelay.has(Number(a[0]))) throw new Revert(iface, "RhRelayOptedOut", [a[0]]);
          const inner = iface.parseTransaction({ data: a[1] });
          if (!inner || !st.relayable.has(inner.selector)) throw new Revert(iface, "RhNotRelayable", [a[1].slice(0, 10)]);
          exec(inner, Number(a[0]));
          if (write) emit("RhRelayed", [a[0], from, inner.selector]);
          return ["0x"];
        }
        case "rhSocialPost": {
          const me = actor();
          const until = st.readOnly.get(me) ?? 0;
          if (until > now()) throw new Revert(iface, "RhReadOnly", [me, until]);
          if (a[1] > 1500n) throw new Revert(iface, "RhSocialTooLong", [a[1], 1500]);
          const space = a[3].toString();
          const priv = st.privateSpaces.has(space);
          if (priv && !st.members.get(space)?.has(me)) throw new Error("execution reverted: RhSocialBadSpace");
          if (write) {
            st.posts.push({ author: me, hash: a[0], space });
            emit("RhPostCreated", [st.posts.length, me, a[3], 1, priv ? 4 : 0, a[0], a[1], a[2], 0, a[5]]);
          }
          return [st.posts.length + (write ? 0 : 1)];
        }
        case "rhSocialReact": {
          const me = actor();
          const post = st.posts[Number(a[0]) - 1];
          if (!post) throw new Error("execution reverted: no such post");
          if (write) emit("RhReacted", [a[0], me, post.author, a[1], true, 1]);
          return [true, 1];
        }
        case "rhDeposit":
          return [];
        case "rhRocketCommit":
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          if (write) for (const h of a[0]) st.commits.push({ hash: h.toLowerCase(), used: false });
          return [st.commits.length];
        case "rhRocketLaunch": {
          const me = actor();
          const [behind, overdueAt, paused] = backlog();
          if (paused) throw new Revert(iface, "RhRocketOperatorBehind", [behind, overdueAt]);
          const i = st.commits.findIndex((x) => !x.used);
          if (i < 0) throw new Revert(iface, "RhRocketNoSeed", []);
          const c = st.commits[i];
          if (write) {
            c.used = true;
            const id = String(++st.lastFlight);
            st.flights.set(id, { account: me, hash: c.hash, salt: a[0], launchedAt: now(), deadline: now() + st.revealWindow, cashedOut: false, settled: false });
            emit("RhRocketLaunched", [BigInt(id), me, Math.floor(now() / 86400), now(), now() + st.revealWindow, i, c.hash, a[0]]);
          }
          return [st.lastFlight + (write ? 0 : 1)];
        }
        case "rhRocketClaim": {
          const f = st.flights.get(a[0].toString());
          if (!f || f.settled) throw new Revert(iface, "RhRocketNotOpen", [a[0]]);
          if (now() <= f.deadline) throw new Revert(iface, "RhRocketRevealPending", [a[0], f.deadline]);
          if (write) {
            Object.assign(f, { settled: true, byClaim: true, settledAt: now() });
            emit("RhRocketSettled", [a[0], f.account, f.cashedOut, true, f.cashedOut ? 15n * 10n ** 17n : 0n, 0n, f.cashedOut ? 113 : 0]);
          }
          return [];
        }
        case "rhRocketCashOut": {
          const me = actor();
          const [id, f] = [...st.flights].reverse().find(([, x]) => x.account === me && !x.settled) ?? [];
          if (!f) throw new Error("execution reverted: RhRocketNoFlight");
          if (write) (f.cashedOut = true), emit("RhRocketCashedOut", [BigInt(id), me, now() - f.launchedAt, 15n * 10n ** 17n]);
          return [BigInt(id), 15n * 10n ** 17n];
        }
        case "rhRocketReveal": {
          if (!st.operators.has(sender)) throw new Revert(iface, "RhNotOperator", [from]);
          const f = st.flights.get(a[0].toString());
          if (!f || f.settled) throw new Revert(iface, "RhRocketNotOpen", [a[0]]);
          if (now() > f.deadline) throw new Revert(iface, "RhRocketRevealClosed", [a[0], f.deadline]);
          if (keccak256(a[1]).toLowerCase() !== f.hash) throw new Revert(iface, "RhRocketWrongSeed", [a[0]]);
          const crashAt = f.launchedAt + crashSecondOf(a[1], f.salt, f.account, a[0]);
          if (!f.cashedOut && now() < crashAt) throw new Revert(iface, "RhRocketStillFlying", [a[0]]);
          if (write) {
            Object.assign(f, { settled: true, seed: a[1], revealedAt: now(), settledAt: now() });
            emit("RhRocketSettled", [a[0], f.account, f.cashedOut, false, f.cashedOut ? 15n * 10n ** 17n : 0n, 2n * 10n ** 18n, f.cashedOut ? 113 : 0]);
          }
          return [];
        }
      }
      if (extra) {
        const out = extra(t, { relayed, sender, write, emit, revert: (name, args = []) => { throw new Revert(iface, name, args); } });
        if (out !== undefined) return out;
      }
      throw new Error(`stub: no ${t.name}`);
    };
    const out = exec(tx);
    const fn = tx.fragment;
    return { out: fn.outputs?.length ? iface.encodeFunctionResult(fn, out) : "0x", logs };
  }

  function mine(tx, logs, ok = true) {
    const number = st.block++;
    st.blocks.push({ number, timestamp: now() });
    const hash = tx.hash ?? keccak256(AbiCoder.defaultAbiCoder().encode(["uint256", "bytes"], [number, tx.data]));
    const full = logs.map((l, i) => ({ address: diamond, ...l, blockNumber: "0x" + number.toString(16), logIndex: "0x" + i.toString(16), transactionHash: hash, removed: false }));
    st.logs.push(...full);
    st.receipts.set(hash, { status: ok ? "0x1" : "0x0", blockNumber: "0x" + number.toString(16), transactionHash: hash, logs: full });
    st.broadcast.push({ hash, from: tx.from, data: tx.data });
    return hash;
  }

  const hex = (n) => "0x" + BigInt(n).toString(16);
  async function rpc(method, params = []) {
    switch (method) {
      case "eth_chainId":
        return hex(chainId);
      case "eth_blockNumber":
        return hex(st.block - 1);
      case "eth_getBlockByNumber": {
        const n = params[0] === "latest" ? st.block - 1 : Number(BigInt(params[0]));
        const b = st.blocks[n];
        return b ? { number: hex(b.number), timestamp: hex(b.timestamp) } : null;
      }
      case "eth_getTransactionReceipt":
        return st.receipts.get(params[0]) ?? null;
      case "eth_getCode":
        return "0x";
      case "eth_getBalance":
        return hex(st.balance);
      case "eth_call":
        if (!params[0].to) return hex(now()); // the TIMESTAMP probe
        return run(params[0], false).out;
      case "eth_estimateGas":
        st.estimates++;
        if (params[1] === "latest") {
          // against the latest block: its time, not the next block's
          blockAt = latestTs();
          try {
            run(params[0], false);
          } finally {
            blockAt = null;
          }
        } else run(params[0], false);
        return hex(100_000);
      case "eth_gasPrice":
        return hex(10_000_000);
      case "eth_getTransactionCount":
        return hex(st.broadcast.filter((t) => t.from.toLowerCase() === String(params[0]).toLowerCase()).length);
      case "eth_sendRawTransaction": {
        // a signed transaction, as Robinhood Chain gets it from testnet.mjs's signedSend
        const t = Transaction.from(params[0]);
        const expected = st.broadcast.filter((b) => b.from.toLowerCase() === t.from.toLowerCase()).length;
        if (t.nonce !== expected) throw Object.assign(new Error(`nonce too ${t.nonce < expected ? "low" : "high"}`), { code: -32000 });
        if (Number(t.chainId) !== chainId) throw Object.assign(new Error("wrong chain id"), { code: -32000 });
        const { logs } = run({ from: t.from, data: t.data }, true);
        const h = mine({ from: t.from, data: t.data, hash: t.hash }, logs);
        st.broadcast.at(-1).nonce = t.nonce;
        return h;
      }
      case "eth_getLogs": {
        const f = params[0];
        const from = Number(BigInt(f.fromBlock));
        const to = Number(BigInt(f.toBlock));
        const t0 = f.topics?.[0];
        const t1 = f.topics?.[1];
        const addrs = f.address ? [].concat(f.address).map((x) => x.toLowerCase()) : null;
        const match = (want, got) => !want || (Array.isArray(want) ? want.map((x) => x.toLowerCase()).includes(String(got).toLowerCase()) : want.toLowerCase() === String(got).toLowerCase());
        return st.logs.filter((l) => {
          const n = Number(BigInt(l.blockNumber));
          return n >= from && n <= to && (!addrs || addrs.includes(l.address.toLowerCase())) && match(t0, l.topics[0]) && match(t1, l.topics[1]);
        });
      }
    }
    throw new Error(`stub rpc: ${method}`);
  }

  const addressOf = (role) => (role === "operator" ? operator : role === "owner" ? owner : null);
  const adapter = {
    net: "local",
    logSpan: 1000,
    world: async () => ({ diamond, chainId, startBlock: 0, sendToken }),
    rpc,
    address: addressOf,
    async sendAs(role, tx) {
      const from = addressOf(role);
      try {
        run({ from, data: tx.data }, false);
      } catch (e) {
        const err = new Error(e.message);
        err.data = e.data;
        err.preflight = true;
        throw err;
      }
      if (st.revertNext?.(tx.data)) {
        st.revertNext = null;
        return mine({ from, data: tx.data }, [], false);
      }
      const { logs } = run({ from, data: tx.data }, true);
      return mine({ from, data: tx.data }, logs);
    },
    now: async () => now(),
    /** A block now, with no transaction in it (what chain.nudge asks for on a chain that mines only on transactions). */
    nudge: async () => mine({ from: operator, data: "0x" }, []),
  };

  /** A player's own wallet send (not through the server). */
  function playerSend(wallet, fn, args = []) {
    const data = iface.encodeFunctionData(fn, args);
    const { logs } = run({ from: wallet, data }, true);
    return mine({ from: wallet, data }, logs);
  }
  /** Mines a block holding one event, as if a module had emitted it. */
  function emitLog(name, args) {
    const e = iface.encodeEventLog(name, args);
    return mine({ from: owner, data: "0x" }, [{ topics: e.topics, data: e.data }]);
  }
  /** An ERC-20 Transfer at a token's own address (a sale from a member's wallet). */
  function tokenTransfer(token, from, to, value) {
    const e = iface.encodeEventLog("Transfer", [from, to, value]);
    return mine({ from, data: "0x" }, [{ address: getAddress(token), topics: e.topics, data: e.data }]);
  }
  /** rhSocialPost calldata for words the store answered (and a picture's hash, when it carries one). */
  const postData = (put, space = 0n, media = "0x" + "00".repeat(32)) => iface.encodeFunctionData("rhSocialPost", [put.hash, put.bytes, media, BigInt(space), false, []]);

  return { adapter, iface, st, diamond, operator, owner, sendToken, signUp, playerSend, emitLog, tokenTransfer, postData, sel, now, timeTravel: (s) => (st.timeOffset += s) };
}
