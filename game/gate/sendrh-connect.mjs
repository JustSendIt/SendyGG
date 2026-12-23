/**
 * "Sign in with SendRH.com" on the public game (game/PUBLIC.md, "Sign in with SendRH.com"). Owner, 2026-11-03:
 * "allow a guest account to connect their send ID to their gameplay from the SendRH.com account handling system so
 * that accounts are shared between the two platforms". SendRH.com's side is its "Sign in with Send" provider
 * (OAuth 2.0 + PKCE + OpenID Connect): this game is a confidential client of it (client_secret_basic, S256). The
 * endpoints, scope and claim names are config (gate/config.mjs `connect`), so the provider's final names are a
 * setting, not a code change.
 *
 *   GET /api/sendrh/connect    a state and a PKCE verifier, sealed in a short HttpOnly cookie, then off to
 *                              sendrh.com/connect, where the visitor signs in there and presses Allow (or Cancel);
 *                              ?back=<place> comes back to that place (/<place>: the Send ID Office's connect card);
 *                              ?only=verified asks a connected member one thing, whether a wallet of theirs passed the
 *                              holder check there (VERIFIED_SCOPE, verifiedOf: who may make worlds with the World Kit)
 *   GET /api/sendrh/callback   back from sendrh.com: the state checked, the code traded server to server (this game's
 *                              secret, the verifier) for an access token, the claims read from userinfo
 *                              ({ sub, handle, Send ID, Send Power, level, title }), then the link
 *                              (visitors.sendrhLink) and the practice Send ID in their sendrh.com name
 *   GET /api/sendrh/me         this browser's link: the badge, Send Power, level and title from SendRH.com (read again
 *                              first when they are over LIVE_MS old and the member let the game stay up to date), and when;
 *                              `live` (a refresh token is kept: the number is kept up to date) or `reconnect` (linked
 *                              before the game asked for offline_access, or SendRH.com refused the token: the number is
 *                              the one from the last sign-in, and a trip there makes it live again)
 *   GET /api/sendrh/badges     ?accounts=1,2: the "✓ sendrh.com #N" badge of practice Send IDs (other people's profiles),
 *                              with their SendRH.com profile picture when they shared it
 *   GET /api/sendrh/picture/<name>  a member's SendRH.com profile picture, fetched here (never by the player's browser)
 *   GET  /api/sendrh/wallet    ?address=0x…: "Connect wallet (SendRH account)" (owner, 2026-12-02: "Allow users to connect to
 *                              the game with their wallet that verifies their SendRH.com account if a user used their
 *                              wallet to create an account"): an EIP-4361 message for that wallet to sign, for this game's
 *                              own host, its hash sealed in a short HttpOnly cookie (WALLET_MSG_S)
 *   POST /api/sendrh/wallet    { address, message, signature }: that message, signed in the player's wallet on this page,
 *                              goes to sendrh.com's POST /oauth/wallet with this game's secret; sendrh.com proves the
 *                              signature, then names the member the wallet is on (the same claims as userinfo), and the link
 *                              is the callback's. Nothing goes to sendrh.com in the browser, so a phone whose browser drops
 *                              the trip cookie on the way back (Safari, a wallet's own browser) signs in too. Its answer
 *                              ({ outcome }, WALLET_OUTCOMES): ok, consent (the member hasn't let the game in, or their
 *                              account has a second step: the page takes the usual trip once), none (the wallet is on no
 *                              SendRH.com account: the page offers to make one with it), bad, expired, busy, and the
 *                              callback's taken / taken-other / full / error
 *   POST /api/sendrh/post      a screenshot or clip the player took in the world (js/meta/capture.js) and chose to post: the
 *                              raw picture or clip as the body (its type in Content-Type), the caption in X-Caption
 *                              (URI-encoded); it goes to sendrh.com's POST /oauth/wall with this game's secret, naming the
 *                              member by their id here (visitors.sendrhPoster), only while they allow it (send.post)
 *
 *   POST /oauth/play there     a Send Power match in a sports game (power; meta/stakes.mjs; owner, 2026-12-11): a member who ticked
 *                              send.play locks in, and their amount waits at sendrh.com until the match says who took it
 *
 * Connecting an account that already plays (owner, 2026-11-03: "If someone already has an account made without using
 * their Send ID, allow them to connect their SendRH account easily"): a browser whose practice account already has
 * a Send ID is linked to the SendRH.com account it brings, never swapped for another practice account; when that
 * SendRH.com account is already connected to a different practice account, the answer says so and both stay as
 * they are (visitors.sendrhLink `keep`).
 *
 * Send Power is SendRH.com's alone (owner, 2026-12-04: "make a user's send power in the game be tied to the user's actually
 * send power from their Verified SendRH.com Account. Only send power earned on SendRH.com counts"): the game shows no other.
 * With offline_access the member's refresh token is kept sealed (visitors.db, the save's keyring), and while they play the
 * game reads their Send Power, level and title again from userinfo at most every LIVE_MS (live(): the world's looks ask
 * through badgeOf, the page through me); a refusal (revoked, past its 30 days, used twice: invalid_grant) drops the token,
 * and the last number stands with a "Reconnect". No route takes a number from a page.
 *
 * The owner's choices: the game gets the @handle, Send ID, Send Power and level (read at each sign-in), and a
 * SendRH.com member's @handle is theirs on the game too: handleGuard() refuses it to anyone else on every path that
 * sets a practice handle (the visitor's own rhJoin/rhSetHandle in gate/index.mjs, the relay, the email sign-up),
 * asking sendrh.com's /oauth/handles (cached 10 minutes). If sendrh.com can't be reached the name is
 * refused for now: a reservation must not lapse with an outage. A handle set where no check before a move can see it
 * (from inside a contract: a forwarder, a constructor, a factory, a callback; G2 of the a00ccec check; and, as a
 * backstop, any door into visitor code a check before the move misses: round 4's H1 is closed at the cast guard now) is
 * judged after the fact, from the chain's own events, by gate/handle-watch.mjs: it asks sendrh.com
 * the same question in batches (checkNames, answered name by name) and takes the name back only on a positive answer,
 * never on an outage, and never a name the game checked before the move (round 6, V5). sendrh.com's own limit, 120
 * handle checks a minute for the game, is kept with room to spare (HANDLES_PER_MIN, with a share the checks before a
 * move can't use), and a new name is checked before a move only within a few a minute for one visitor, network or
 * Send ID (FRESH_NAMES_PER_MIN), after the contract's own rules for a handle (couldBeHandle): a flood of fresh names
 * can't blind the check after the fact (V2).
 * A Send ID's own names are its member's: the SendRH.com link of any practice account whose wallet is one of the Send
 * ID's wallets (ownNames), so a member who plays from two browsers is never refused (or cleared) their own @handle.
 *
 * The client id and secret live in game/.public-connect/sendrh-client.json (0600, never in git). Without that file
 * the button doesn't show and nothing here is reserved: the game plays as before.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { Interface, getAddress } from "ethers";
import { HttpError, MIN, isAddress, lc, now, parseCookies, rateLimiter, sendJson, sha256 } from "../sendrh/util.mjs";
import { KIT_HUB, isGamePage, placeOf, placePath } from "../public/js/routes.js";

const COOKIE = "forge_sendrh";
const WALLET_COOKIE = "forge_wallet";
export const OUTCOME_COOKIE = "sendrh_outcome"; // what the trip came to, for the page (never in the address)
/** Names sent to sendrh.com's handles check in one request, at most (checkNames). */
export const NAMES_PER_ASK = 50;
const COOKIE_AGE = 600; // seconds: from leaving for sendrh.com to coming back
// "Connect" refused because the member's SendRH.com account already plays on another practice account (taken): what
// moving the link to THIS account needs (the member, as sendrh.com just named them), sealed, for MOVE_AGE seconds. The
// owner, 2026-12-15: "keep existing players progress when they connect their SendRH account"
const MOVE_COOKIE = "forge_sendrh_move";
const MOVE_AGE = 600;
/**
 * One Send ID, SendRH.com's (the owner, 2026-12-15: "the only Send ID is the one tied to the SendRH account"): with Sign
 * in with SendRH.com set up, a visitor's own move never makes a Send ID (the trip there makes theirs: ensureSendId), and
 * a connected member's @handle is SendRH.com's.
 */
export const SEND_ID_IS_SENDRH = "Your Send ID is your SendRH.com account: sign in with SendRH.com (free) and the game makes your account here.";
export const HANDLE_IS_SENDRH = "Your @handle comes from SendRH.com: change it there, then sign in with SendRH.com again.";
const NAME_CACHE_MS = 10 * 60_000;
/**
 * The game's own ceiling on sendrh.com's handles check (round 6, V2/V5/C1). sendrh.com takes 120 requests a minute from
 * one app and answers 429 past it (JustSendIt lib/oidc.js LIMITS.handlesApp, a fixed 60 s window that counts refused hits
 * too), so the game sends at most HANDLES_PER_MIN in any 60 s (a sliding window: no two windows of ours add up past
 * theirs). Of those, the checks before a move may use HANDLES_GUARD_PER_MIN; the rest is the name check's after the fact
 * (gate/handle-watch.mjs), which a flood of pre-move lookups can never use up.
 */
export const HANDLES_PER_MIN = 100;
export const HANDLES_GUARD_PER_MIN = 70;
/** New names (not in the cache) one visitor, one network or one Send ID may have checked before a move, a minute. */
export const FRESH_NAMES_PER_MIN = { visitor: 10, ip: 30, account: 10 };
/** What a move is told when its asker has had too many new names checked this minute. */
export const TOO_MANY_NAMES = "You've had a lot of new names checked in a short time: wait a minute, then try again.";
const BADGE_CACHE_MS = 60_000;
/** Send Power is read again from SendRH.com at most this often per member (the Send Power plan: every 10 minutes). */
export const LIVE_MS = 10 * 60_000;
/** How long the page's /me waits for a read that is due before it answers with the last number. */
const LIVE_WAIT_MS = 4000;
/**
 * The one-box trip (?only=verified): "has a wallet of yours passed the holder check", yes or no, and nothing else. It is asked
 * apart from the sign-in because every box there starts unticked: in the sign-in's own list, a new question would have every
 * member tick all the others again. Their earlier answers, and the tokens that go with them, stand.
 */
const VERIFIED_SCOPE = "openid send.verified";
/** SendRH.com's answers that mean a refresh token will never work again: it is dropped ("Reconnect"). */
const DEAD_GRANT = new Set(["invalid_grant", "unauthorized_client", "invalid_scope"]);
const BADGES_KEPT = 5000; // badges remembered at most (oldest first out)
const BADGE_IDS_PER_MIN = 600; // ids one address may ask about a minute
/**
 * What the callback says (the sendrh_outcome cookie; an old link's ?sendrh=<code>): a code only, never words from the
 * address, so a link can't put someone else's sentence on the game's page; the page has its own sentence for each
 * (js/sendrh/connect.js).
 */
export const OUTCOMES = ["ok", "cancelled", "expired", "busy", "taken", "taken-other", "unticked", "full", "error"];
/** "Connect wallet (SendRH account)": how long the message lives (sendrh.com takes up to 10 minutes), the chain it names
 * (sendrh.com checks a smart-contract account's signature on Robinhood Chain), and the game's own limit a minute. */
export const WALLET_MSG_S = 300;
export const WALLET_CHAIN_ID = 4663;
export const WALLET_PER_MIN = 30; // per address (a phone network puts many players behind one)
export const WALLET_OUTCOMES = ["ok", "consent", "none", "bad", "expired", "busy", "taken", "taken-other", "full", "error"];
/** The EIP-4361 message the player's wallet signs: for this game's own host (`origin`), naming the wallet and a nonce. */
export function walletMessage({ origin, address, nonce, at, site = "https://sendrh.com" }) {
  const u = new URL(origin);
  return (
    `${u.host} wants you to sign in with your Ethereum account:\n${getAddress(address)}\n\n` +
    "Sign in to Sendy Universe with the wallet on your SendRH.com account. This signature never moves funds and grants no token approvals.\n\n" +
    `URI: ${u.origin}\nVersion: 1\nChain ID: ${WALLET_CHAIN_ID}\nNonce: ${nonce}\nIssued At: ${new Date(at).toISOString()}\nExpiration Time: ${new Date(at + WALLET_MSG_S * 1000).toISOString()}\n` +
    `Resources:\n- ${site}`
  );
}
const UA = "SendDiamondForge/1.0 (+https://sendy.gg)"; // honest about what is calling, as testnet.mjs is
/**
 * The member's SendRH.com profile picture (owner, 2026-12-04: "If a user has signed in with their SendRH account, display
 * their profile picture from SendRH as their Profile picture on Sendy.gg"). send.picture's claim is its address on
 * sendrh.com (<base>/uploads/<name>: JustSendIt lib/oidc.js pictureOf, public there next to the handle); the link keeps
 * the name only. The page never loads it from sendrh.com (its CSP is img-src 'self', and a player's browser never tells
 * sendrh.com whose picture it looks at): GET /api/sendrh/picture/<name> fetches it server to server, only a name some
 * link holds now, an image by its bytes (PICTURE_TYPE), at most PICTURE_MAX, kept in memory (PICTURE_CACHE_BYTES) and
 * read again at most every PICTURE_MS.
 */
export const PICTURE_RE = /^[A-Za-z0-9._-]{1,120}\.(?:jpe?g|png|webp|gif|avif)$/i;
export const PICTURE_MAX = 3 * 1048576;
export const PICTURE_CACHE_BYTES = 16 * 1048576;
const PICTURE_MS = 60 * 60_000;
export const PICTURE_FETCH_PER_MIN = { ip: 60, all: 120 }; // reads from sendrh.com a minute (a picture in memory isn't one)
/** The picture's type by its bytes (whatever its name or sendrh.com's header says), or null: not an image this serves. */
export function pictureType(b) {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (b.length > 6 && /^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return "image/gif";
  if (b.length > 12 && b.toString("latin1", 4, 8) === "ftyp" && /^avi[fs]$/.test(b.toString("latin1", 8, 12))) return "image/avif";
  return null;
}
/** Where the game serves a picture it keeps the name of. */
export const pictureUrl = (name) => (name ? `/api/sendrh/picture/${name}` : null);
const RH_FLAGS = 3; // ADULT | TERMS: a SendRH.com account said both there
const BACK_RE = /^[a-z][a-zA-Z0-9]{0,23}$/; // a place id (js/game/play/<id>.js)
/**
 * Posting to the player's Send Wall (owner, 2026-11-25: "take a short video or screenshot from where ever they are on the
 * map and post it to a users SendRH.com Connected profile"). What may go, by its type, and how big (sendrh.com takes the
 * same: lib/oidc.js WALL_MEDIA); the caption's length; and the game's own limits, under sendrh.com's (30 a day per member
 * from one app, 12 posts in ten minutes per member, 300 an hour per app).
 */
export const POST_MEDIA = {
  "image/png": { max: 8 * 1048576, magic: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 },
  "image/jpeg": { max: 8 * 1048576, magic: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 },
  "image/webp": { max: 8 * 1048576, magic: (b) => b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
  "video/webm": { max: 16 * 1048576, magic: (b) => b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3 },
  "video/mp4": { max: 16 * 1048576, magic: (b) => b.length > 8 && b.toString("latin1", 4, 8) === "ftyp" },
};
export const CAPTION_MAX = 280;
export const POST_LIMITS = { visitor10m: 5, visitorDay: 20, ip10m: 10, hour: 200, inFlight: 3 };
/** What the player is told when sendrh.com says the member no longer allows posting (a revoke, an unticked box). */
export const POST_ALLOW_AGAIN = "SendRH.com says posting isn't allowed for this game. Connect again and tick \"Post pictures and clips you choose to your Send Wall\", or download it instead.";

const IFACE = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhSetHandle(string handle)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccountCount() view returns (uint256)",
  "function rhAccountWallets(uint256 id) view returns (address[])",
  "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
]);
const HANDLE_FNS = new Map([
  [IFACE.getFunction("rhJoin").selector, "rhJoin"],
  [IFACE.getFunction("rhSetHandle").selector, "rhSetHandle"],
]);
/**
 * handleOf's answer for an rhJoin / rhSetHandle to the diamond whose calldata doesn't decode strictly (T7 of the a00ccec
 * check): the chain's looser decoder may still read a handle out of it, so the name rule refuses it (fail closed).
 */
export const UNREAD_HANDLE = Symbol("an unreadable handle");
/** The kind of device and browser a request came from, coarsely (iPhone Safari, Mac Chrome…): for the connect log only. */
export function deviceOf(req) {
  const ua = String(req.headers?.["user-agent"] ?? "");
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac or iPad" : /Windows/.test(ua) ? "Windows" : "other";
  const app = /CriOS|EdgiOS|FxiOS/.test(ua) ? "another browser's iOS app" : /\bwv\b|FBAN|FBAV|Instagram|Twitter|Telegram|Discord|Line\//.test(ua) ? "an in-app browser" : /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome or Brave" : /Safari\//.test(ua) ? "Safari" : /AppleWebKit/.test(ua) ? "an app's web view" : "a browser";
  return `${os}, ${app}`;
}
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** The contracts' owner-name folding (RhAccountsRules.isOwnerName): @send in any disguise is never renamed away. */
const ownerName = (h) => String(h).toLowerCase().replace(/[_.-]/g, "").replace(/0/g, "o").replace(/[1l]/g, "i").replace(/5/g, "s").replace(/3/g, "e").replace(/7/g, "t").replace(/4/g, "a") === "send";

/**
 * @param o.cfg       gate/config.mjs readConfig() (origin, https, connect)
 * @param o.practice  server.mjs's practice hooks (rpc, serialized, sendTransaction, world)
 * @param o.visitors  () => gate/visitors.mjs
 * @param o.keys      () => the practice save's keyring (seals the state cookie)
 * @param o.fetch     fetch (tests pass a stub)
 */
export function createSendrhConnect({ cfg, practice: P, visitors, keys, fetch: fetchImpl = globalThis.fetch, clock = now, log = () => {}, noteMove = null }) {
  const C = cfg.connect ?? {};
  const names = new Map(); // lower-case handle -> { at, taken }
  const sent = []; // when each handles request went to sendrh.com in the last minute: [{ at, guard }]
  const badges = new Map(); // practice Send ID -> { at, badge }, the oldest first (BADGES_KEPT at most)
  const limit = rateLimiter(clock);
  let count = { at: -Infinity, n: 0 };
  let client = null;
  let clientAt = 0;

  /** The client id and secret, re-read when the file changes; null when it's missing or unsafe. */
  function creds() {
    try {
      if (!C.secretFile || !existsSync(C.secretFile)) return null;
      const st = statSync(C.secretFile);
      if (st.mode & 0o077) {
        log("sendrh connect: the client file must be 0600; ignoring it");
        return null;
      }
      if (client && st.mtimeMs === clientAt) return client;
      const j = JSON.parse(readFileSync(C.secretFile, "utf8"));
      if (!j.client_id || !/^[0-9a-f]{64}$/.test(String(j.secret))) return null;
      client = { id: String(j.client_id), secret: String(j.secret) };
      clientAt = st.mtimeMs;
      return client;
    } catch {
      return null;
    }
  }
  const enabled = () => Boolean(cfg.public && cfg.practice && cfg.origin && creds());
  const redirectUri = () => `${cfg.origin}/api/sendrh/callback`;
  const basic = (c) => "Basic " + Buffer.from(`${c.id}:${c.secret}`).toString("base64");
  const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api/sendrh; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.https ? "; Secure" : ""}`;
  /** What the trip to sendrh.com came to, for the page (js/sendrh/connect.js takeOutcome): a code only, read once. */
  const moveCookie = (value, maxAge) => `${MOVE_COOKIE}=${value}; Path=/api/sendrh; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cfg.https ? "; Secure" : ""}`;
  const outcomeCookie = (outcome) => `${OUTCOME_COOKIE}=${OUTCOMES.includes(outcome) ? outcome : "error"}; Path=/; SameSite=Lax; Max-Age=120${cfg.https ? "; Secure" : ""}`;

  /** One request to sendrh.com: `form` (OAuth's token endpoint), `json` (the handles check) or a Bearer GET. */
  async function call(path, { form, json, bearer, timeout = 10_000 } = {}) {
    const c = creds();
    if (!c) throw new HttpError(503, "Sign in with SendRH.com isn't set up on this game");
    const headers = { "user-agent": UA, accept: "application/json" };
    let body;
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    else headers.authorization = basic(c);
    if (form) {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(form).toString();
    } else if (json) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(json);
    }
    const r = await fetchImpl(C.base + path, { method: body === undefined ? "GET" : "POST", headers, body, signal: AbortSignal.timeout(timeout) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(j?.error_description ?? j?.error ?? `sendrh.com answered ${r.status}`), { status: r.status, code: j?.error ?? null });
    return j;
  }
  /** The picture claim's file name: only an address on sendrh.com's own /uploads/ (anything else is dropped), or null. */
  function pictureName(v) {
    try {
      const u = new URL(String(v ?? ""));
      const name = u.pathname.startsWith("/uploads/") ? u.pathname.slice(9) : "";
      return u.origin === new URL(C.base).origin && !u.search && !u.hash && PICTURE_RE.test(name) ? name : null;
    } catch {
      return null;
    }
  }
  const asksPicture = () => String(C.scope ?? "").split(" ").includes("send.picture");
  /** The provider's claims, whatever it names them: { sub, username, send_no, points, level, title, picture }. */
  const claims = (j) => ({
    sub: j?.sub ?? null,
    username: j?.handle ?? j?.preferred_username ?? j?.username ?? null,
    send_no: Number(j?.send_id ?? j?.send_no ?? j?.sendNo) || null,
    points: Number(j?.send_power ?? j?.points ?? 0) || 0,
    level: Number(j?.level ?? j?.send_level ?? 0) || 0,
    title: j?.title ?? j?.send_title ?? null,
    picture: pictureName(j?.picture),
    verified: typeof j?.send_verified === "boolean" ? j.send_verified : null, // (null: not shared)
  });

  // --- the chain: read, and moves made for the visitor's own practice account -----------------------------------
  async function diamond() {
    return (await P.world())?.diamond ?? null;
  }
  async function read(fn, args = []) {
    const out = await P.rpc("eth_call", [{ to: await diamond(), data: IFACE.encodeFunctionData(fn, args) }, "latest"]);
    return IFACE.decodeFunctionResult(fn, out)[0];
  }
  async function mined(from, fn, args) {
    const tx = { from: lc(from), to: await diamond(), data: IFACE.encodeFunctionData(fn, args) };
    const gas = BigInt(await P.rpc("eth_estimateGas", [tx])); // a move that would revert throws here, unmined
    const hash = await P.serialized(() => P.sendTransaction({ ...tx, gas: "0x" + ((gas * 13n) / 10n + 30_000n).toString(16) }));
    const rc = await P.rpc("eth_getTransactionReceipt", [hash]);
    if (Number(BigInt(rc?.status ?? 0)) !== 1) throw new Error(`${fn} did not go through`);
    return hash;
  }
  /** A move of the server's for the visitor that names their own sendrh.com @handle: the name check keeps it (V5). */
  const mineOwn = async (visitor, addr, fn, args) => {
    const hash = await mined(addr, fn, args);
    if (args[0]) noteMove?.(hash, { visitor: visitor.id, handle: String(args[0]), verdict: "own" });
    return hash;
  };
  /** Their practice Send ID, in their sendrh.com name when it's free (the owner's @send is never renamed away). */
  async function ensureSendId(visitor, username) {
    const addr = getAddress(visitor.address);
    const account = Number(await read("rhAccountOf", [addr]));
    if (!account) {
      try {
        await mineOwn(visitor, addr, "rhJoin", [username, RH_FLAGS, "0x"]); // "" when they didn't share their @handle: a name later
      } catch {
        await mined(addr, "rhJoin", ["", RH_FLAGS, "0x"]).catch((e) => log(`sendrh connect: no Send ID made: ${e.message}`)); // a name later
      }
      return;
    }
    if (!username) return; // they didn't share their @handle: keep the practice one
    const cur = String((await read("rhAccount", [account])).handle ?? "");
    if (cur.toLowerCase() !== username.toLowerCase() && !ownerName(cur)) await mineOwn(visitor, addr, "rhSetHandle", [username]).catch(() => {}); // taken there: keep theirs
  }

  // --- the routes ----------------------------------------------------------------------------------------------
  function start(req, res) {
    if (!enabled()) throw new HttpError(404, "Sign in with SendRH.com isn't set up on this game");
    // started from the game's own page (or typed in), never by another site: a top-level cross-site GET has no Origin,
    // but the browser says where it came from
    const site = String(req.headers?.["sec-fetch-site"] ?? "");
    if (site && site !== "same-origin" && site !== "none") throw new HttpError(403, "start Sign in with SendRH.com from the game itself");
    const state = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    // where to come back to: a place of the game, by its id (nothing else is ever put in the address)
    const back = new URL(req.url ?? "/", "http://x").searchParams.get("back");
    const only = new URL(req.url ?? "/", "http://x").searchParams.get("only") === "verified"; // (the one-box trip: VERIFIED_SCOPE)
    const sealed = encodeURIComponent(keys().seal(JSON.stringify({ state, verifier, at: clock(), ...(only ? { only } : {}), ...(BACK_RE.test(back ?? "") ? { back } : {}) })));
    const q = new URLSearchParams({ response_type: "code", client_id: creds().id, redirect_uri: redirectUri(), scope: only ? VERIFIED_SCOPE : C.scope, state, code_challenge: challenge, code_challenge_method: "S256" });
    // "Reconnect to keep it live" (?live=1): SendRH.com shows its boxes again, so a member who left "Stay up to date"
    // unticked before can tick it now (prompt=consent; without it, their earlier answer stands and no refresh token comes)
    if (new URL(req.url ?? "/", "http://x").searchParams.get("live") === "1") q.set("prompt", "consent");
    res.writeHead(302, { Location: `${C.base}${C.authorizePath}?${q}`, "Set-Cookie": cookie(sealed, COOKIE_AGE), "Cache-Control": "no-store" });
    res.end();
    log(`sendrh connect: off to sendrh.com (${deviceOf(req)})`);
  }

  async function callback(req, res, url, { current, ipTag, fund }) {
    let saved = null;
    const had = Boolean(parseCookies(req.headers.cookie)[COOKIE]);
    try {
      saved = JSON.parse(keys().open(decodeURIComponent(parseCookies(req.headers.cookie)[COOKIE] ?? "")));
    } catch {}
    // back to the place it left (its one word: public/js/routes.js), or (back=world: a picture or clip's "Connect",
    // js/capture.js) to the 3D world; what happened goes in a cookie the page reads once, never in the address
    const landing = saved?.back === "world" || saved?.back === KIT_HUB ? `/${saved.back}` : isGamePage(saved?.back) ? `/${saved.back}` : BACK_RE.test(saved?.back ?? "") && placeOf(saved.back) ? placePath(placeOf(saved.back)) : "/";
    // every way back is logged (the outcome and the device, never the code, the state or who): a sign-in that fails on
    // one kind of phone shows up here as that phone's outcome
    const home = (outcome, why = "", more = null) => {
      log(`sendrh connect: back from sendrh.com: ${outcome}${why ? ` (${why})` : ""} (${deviceOf(req)})`);
      res.writeHead(302, { Location: landing, "Set-Cookie": [cookie("", 0), outcomeCookie(outcome), ...(more ? [more] : [])], "Cache-Control": "no-store" });
      res.end();
    };
    const state = String(url.searchParams.get("state") ?? "");
    const fresh = saved && clock() - Number(saved.at) < COOKIE_AGE * 1000;
    const same = saved && state.length === String(saved.state).length && timingSafeEqual(Buffer.from(state), Buffer.from(String(saved.state)));
    if (!fresh || !same) return home("expired", !had ? "the browser sent no trip cookie" : !saved ? "the trip cookie didn't open" : !fresh ? "the trip took over 10 minutes" : "the state didn't match");
    if (url.searchParams.get("error")) return home("cancelled", String(url.searchParams.get("error")).replace(/[^a-z_]/g, "").slice(0, 40));
    let ident;
    try {
      const tok = await call(C.tokenPath, { form: { grant_type: "authorization_code", code: String(url.searchParams.get("code") ?? ""), code_verifier: saved.verifier, redirect_uri: redirectUri() } });
      // the identity: from userinfo with the access token (a provider that answers the claims with the token is read as is)
      ident = claims(tok?.access_token && C.userinfoPath ? await call(C.userinfoPath, { bearer: tok.access_token }) : tok);
      // what the member allowed: the token answer's scope (RFC 6749 §5.1) says whether they ticked posting to their Wall
      ident.postOk = String(tok?.scope ?? "").split(" ").includes("send.post");
      ident.playOk = String(tok?.scope ?? "").split(" ").includes("send.play");
      // the trip shows sendrh.com's box for every scope the member hasn't answered yet: after it, no picture is their answer
      ident.pictureAsked = asksPicture();
      // "Stay up to date" ticked (offline_access): a refresh token, kept sealed, keeps their Send Power live
      ident.refresh = typeof tok?.refresh_token === "string" && tok.refresh_token ? tok.refresh_token : null;
    } catch (e) {
      log(`sendrh connect: the code could not be traded (${e.status ?? "no answer"})`);
      return home(e.status ? "error" : "busy");
    }
    if (saved.only) {
      // the one-box trip: the yes or no alone, on the link this player already has (never a sign-in, nor a new link)
      const v = current(req);
      const kept = v && ident?.sub ? visitors().sendrhVerified(v.id, ident.sub, ident.verified) : "none";
      if (kept !== "ok") return home(kept === "other" ? "taken-other" : "error", `verified: ${kept}`);
      return home(ident.verified === null ? "unticked" : "ok", `verified: ${ident.verified === null ? "not shared" : ident.verified ? "yes" : "not yet"}`);
    }
    const r = await linkIdent(req, ident, { current, ipTag, fund });
    if (r.outcome !== "ok") return home(r.outcome, r.why, r.setCookie);
    log(`sendrh connect: back from sendrh.com: ok${r.how ? ` (${r.how})` : ""} (${deviceOf(req)})`);
    res.writeHead(302, { Location: landing, "Set-Cookie": [cookie("", 0), outcomeCookie("ok"), ...(r.setCookie ? [r.setCookie] : [])], "Cache-Control": "no-store" });
    res.end();
  }

  /** The member sendrh.com named (by the trip there or by their wallet), linked here: { outcome, why?, how?, setCookie? }. */
  async function linkIdent(req, ident, { current, ipTag, fund }) {
    // only `sub` is certain: a member may untick sharing their @handle, Send ID or Send Power on sendrh.com
    if (!ident?.sub) return { outcome: "error", why: "sendrh.com named nobody" };
    let r;
    // a practice account that already has a Send ID is linked, never swapped (and never takes over another's link);
    // when the chain can't say whether it has one, nothing is guessed: try again
    const v = current(req);
    let keep = false;
    if (v) {
      try {
        keep = Number(await read("rhAccountOf", [getAddress(v.address)])) > 0;
      } catch {
        log("sendrh connect: the practice chain didn't answer; nothing linked");
        return { outcome: "busy" };
      }
    }
    try {
      r = visitors().sendrhLink(v, ident, ipTag(req), { keep });
      await fund(r.visitor);
      await ensureSendId(r.visitor, String(ident.username ?? ""));
    } catch (e) {
      log(`sendrh connect: the link failed: ${e.message}`);
      // this browser's account plays already and the member's SendRH.com account plays on another: they may move the
      // link here (POST /api/sendrh/move), keeping this account's progress; nothing changes until they say so
      if (e.status === 409 && e.outcome === "taken" && v && keep) return { outcome: "taken", setCookie: moveCookie(encodeURIComponent(keys().seal(JSON.stringify({ visitor: v.id, at: clock(), ident: moveIdent(ident) }))), MOVE_AGE) };
      return { outcome: e.status === 409 ? (e.outcome ?? "taken") : e.status === 503 || e.status === 429 ? "full" : "error" };
    }
    badges.clear();
    return { outcome: "ok", how: r.switched ? "signed in to its practice account" : r.created ? "a new practice account" : "", setCookie: r.setCookie };
  }

  // --- "Connect wallet (SendRH account)": the wallet on the member's SendRH.com account signs here, no trip there ----
  const walletCookie = (value, maxAge) => `${WALLET_COOKIE}=${value}; Path=/api/sendrh; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cfg.https ? "; Secure" : ""}`;
  const fromHere = (req, what) => {
    if (String(req.headers?.["sec-fetch-site"] ?? "same-origin") !== "same-origin") throw new HttpError(403, `${what} from the game itself`);
  };
  /** GET /api/sendrh/wallet?address=0x…: the message for that wallet to sign; its hash, the wallet and when, sealed in a cookie. */
  function walletStart(req, res, url, ip = "?") {
    if (!enabled()) throw new HttpError(404, "Sign in with SendRH.com isn't set up on this game");
    fromHere(req, "connect a wallet");
    if (!limit(`wallet:${ip}`, WALLET_PER_MIN, MIN)) throw new HttpError(429, "Lots of wallet sign-ins from here: wait a minute, then try again.");
    const address = String(url.searchParams.get("address") ?? "");
    if (!isAddress(address)) throw new HttpError(400, "that isn't a wallet address");
    const at = clock();
    const message = walletMessage({ origin: cfg.origin, address, nonce: randomBytes(12).toString("hex"), at, site: C.base });
    const sealed = encodeURIComponent(keys().seal(JSON.stringify({ a: lc(address), h: sha256(message), at })));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": walletCookie(sealed, WALLET_MSG_S), "Cache-Control": "no-store" });
    res.end(JSON.stringify({ message }));
  }
  /** POST /api/sendrh/wallet { address, message, signature }: sendrh.com proves it and names the wallet's member. */
  async function walletSignIn(req, res, { current, ipTag, fund }) {
    if (!enabled()) throw new HttpError(404, "Sign in with SendRH.com isn't set up on this game");
    fromHere(req, "sign in");
    if (!limit(`wallet:${ipTag(req)}`, WALLET_PER_MIN, MIN)) throw new HttpError(429, "Lots of wallet sign-ins from here: wait a minute, then try again.");
    let b = null;
    try {
      b = JSON.parse((await readRaw(req, 32 * 1024, 15_000)).toString("utf8"));
    } catch {}
    const address = lc(String(b?.address ?? ""));
    const message = String(b?.message ?? "");
    const signature = String(b?.signature ?? "");
    let saved = null;
    try {
      saved = JSON.parse(keys().open(decodeURIComponent(parseCookies(req.headers.cookie)[WALLET_COOKIE] ?? "")));
    } catch {}
    // every answer is logged (the outcome and the device, never the wallet or who), and the message cookie is spent
    const answer = (outcome, { why = "", text = "", cookies = [] } = {}) => {
      log(`sendrh connect: wallet sign-in: ${outcome}${why ? ` (${why})` : ""} (${deviceOf(req)})`);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": [walletCookie("", 0), ...cookies], "Cache-Control": "no-store" });
      res.end(JSON.stringify({ outcome, ...(text ? { text } : {}) }));
    };
    const fresh = saved && clock() - Number(saved.at) < WALLET_MSG_S * 1000;
    if (!fresh || saved.a !== address || saved.h !== sha256(message)) return answer("expired", { why: !saved ? "no message cookie" : !fresh ? "the message is over 5 minutes old" : "not the message this page was given" });
    if (!/^0x[0-9a-fA-F]{2,16384}$/.test(signature)) return answer("bad", { why: "not a signature" });
    let j;
    try {
      j = await call(C.walletPath, { json: { address, message, signature, scope: C.scope } });
    } catch (e) {
      // sendrh.com's answers (JustSendIt lib/oidc.js POST /oauth/wallet): the member's claims, or why not
      if (e.code === "consent_required" || e.code === "login_required") return answer("consent", { why: e.code });
      if (e.code === "no_account") return answer("none", { why: e.code });
      if (e.code === "invalid_signature") return answer("bad", { why: e.code, text: String(e.message ?? "").slice(0, 240) });
      if (e.code === "invalid_request") return answer("expired", { why: String(e.message ?? "").slice(0, 80) });
      return answer(!e.status || e.status === 429 || e.status >= 500 ? "busy" : "error", { why: `sendrh.com answered ${e.status ?? "nothing"}${e.code ? ` ${e.code}` : ""}` });
    }
    const ident = claims(j);
    // what the member allowed: posting to their Wall only when they ticked it
    ident.postOk = String(j?.scope ?? "").split(" ").includes("send.post");
    ident.playOk = String(j?.scope ?? "").split(" ").includes("send.play");
    // a box the member was never shown isn't in the answer's scope either: only a scope that came back says they answered
    ident.pictureAsked = String(j?.scope ?? "").split(" ").includes("send.picture");
    const r = await linkIdent(req, ident, { current, ipTag, fund });
    if (r.outcome !== "ok") return answer(r.outcome, { why: r.why, cookies: r.setCookie ? [r.setCookie] : [] });
    answer("ok", { why: r.how, cookies: [outcomeCookie("ok"), ...(r.setCookie ? [r.setCookie] : [])] });
  }

  /** What a link needs of the member sendrh.com named (never their refresh token: the link keeps its own). */
  const moveIdent = (x) => ({ sub: String(x.sub), username: x.username ?? "", send_no: x.send_no ?? null, points: x.points ?? 0, level: x.level ?? 0, title: x.title ?? null, postOk: Boolean(x.postOk), playOk: Boolean(x.playOk), picture: x.picture ?? null, pictureAsked: Boolean(x.pictureAsked) });
  /** The refused "Connect" this browser may finish by moving the link here: { visitor, ident } while fresh, else null. */
  function moveOf(req, v) {
    try {
      const m = JSON.parse(keys().open(decodeURIComponent(parseCookies(req.headers.cookie)[MOVE_COOKIE] ?? "")));
      return v && m?.visitor === v.id && clock() - Number(m.at) < MOVE_AGE * 1000 && m.ident?.sub ? m : null;
    } catch {
      return null;
    }
  }
  const handleOfVisitor = async (visitor) => {
    if (!visitor) return "";
    const id = Number(await read("rhAccountOf", [getAddress(visitor.address)]));
    return id ? String((await read("rhAccount", [id])).handle ?? "") : "";
  };
  /** GET /api/sendrh/move: the two accounts the card names ({ here, there }: their @handles), or 404 (nothing to move). */
  async function moveAsk(req, res, current) {
    const v = current(req);
    const m = moveOf(req, v);
    const l = m ? visitors().sendrhLinkBySub(m.ident.sub) : null;
    if (!m || !l || l.visitor_id === v.id) throw new HttpError(404, "nothing to move");
    sendJson(res, 200, { here: { handle: await handleOfVisitor(v) }, there: { handle: await handleOfVisitor(visitors().byId(l.visitor_id)) }, sendNo: m.ident.send_no ?? null });
  }
  /**
   * POST /api/sendrh/move: the member's SendRH.com link moves to this browser's account (its Send ID and all its progress
   * stay as they are; it takes the member's @handle where it can). The other account stays as it is, without the link: its
   * browser keeps playing it, and it gives up the member's @handle (@<name>-old) so this one can take it.
   */
  async function move(req, res, current, fund) {
    const v = current(req);
    const m = moveOf(req, v);
    if (!m) throw new HttpError(409, "That choice expired: connect with SendRH.com again.");
    let r;
    try {
      r = visitors().sendrhMove(v, m.ident);
    } catch (e) {
      throw new HttpError(e.status ?? 500, e.message);
    }
    await fund(r.visitor);
    const name = String(m.ident.username ?? "");
    if (r.from && name) {
      const had = await handleOfVisitor(r.from).catch(() => "");
      if (had.toLowerCase() === name.toLowerCase() && !ownerName(had)) await mined(getAddress(r.from.address), "rhSetHandle", [`${name.slice(0, 20)}-old`]).catch((e) => log(`sendrh connect: the other account kept @${had}: ${e.message}`));
    }
    await ensureSendId(r.visitor, name).catch((e) => log(`sendrh connect: after the move: ${e.message}`));
    badges.clear();
    log("sendrh connect: a member's link moved to the practice account they played before");
    sendJson(res, 200, { ok: true }, { "Set-Cookie": [moveCookie("", 0), outcomeCookie("ok")] });
  }
  /** A visitor's own move that would make a second Send ID, or rename a connected member away from SendRH.com's name: why not, or null. */
  async function ownMoveRefusal(tx, v) {
    if (!enabled()) return null;
    const data = String(tx?.data ?? tx?.input ?? "");
    const fn = HANDLE_FNS.get(data.slice(0, 10).toLowerCase());
    if (!fn || !tx?.to || lc(tx.to) !== lc((await diamond()) ?? "")) return null;
    if (fn === "rhJoin") return SEND_ID_IS_SENDRH;
    return v && visitors().sendrhLinkOf(v.id) ? HANDLE_IS_SENDRH : null;
  }

  async function me(req, res, current) {
    const v = current(req);
    let l = v ? visitors().sendrhLinkOf(v.id) : null;
    // their Send Power, read again from SendRH.com when it's due (a short wait: past it, the last number now, the new one next time)
    if (l?.refresh && enabled()) l = (await Promise.race([live(v.id), new Promise((r) => setTimeout(r, LIVE_WAIT_MS).unref?.())]).catch(() => null)) ?? visitors().sendrhLinkOf(v.id);
    // picture: their SendRH.com profile picture (served here), or null; pictureAgain: linked before the game asked for it,
    // so a sign-in would bring it
    const pic = l ? { picture: pictureUrl(l.picture), pictureAgain: !l.picture_asked && asksPicture() } : {};
    const kept = l ? { live: Boolean(l.refresh), reconnect: !l.refresh, liveAt: l.live_at ?? l.seen_at } : {};
    sendJson(res, 200, { enabled: enabled(), linked: Boolean(l), ...(l ? { username: l.username, sendNo: l.send_no, points: l.points, level: l.level, title: l.title, linkedAt: l.linked_at, seenAt: l.seen_at, canPost: Boolean(l.post_ok && l.post_sub), canPlay: Boolean(l.play_ok && l.play_sub), ...kept, ...pic } : {}) });
  }

  // --- Send Power kept live: SendRH.com's number, read again while the member plays ------------------------------
  const reading = new Map(); // visitor id -> the read in flight (one at a time: a refresh token is good for one use)
  const tried = new Map(); // visitor id -> when the last read was tried (a failure waits LIVE_MS too)
  const access = new Map(); // visitor id -> { token, until }: the access token, in memory only (an hour at SendRH.com)
  /**
   * The member's link, with Send Power, level and title read again from SendRH.com when the last read is LIVE_MS old and
   * a refresh token is kept: the access token in memory while it lasts, else a refresh (the new refresh token sealed in
   * place of the old at once: SendRH.com rotates it, and a second use of an old one revokes every token of the sign-in),
   * then userinfo. invalid_grant (revoked, over 30 days, used twice) drops the token: the last number stands, with
   * "Reconnect". Anything else (SendRH.com down, slow, busy) keeps the token and tries again LIVE_MS later.
   */
  function live(visitorId, { force = false } = {}) {
    if (reading.has(visitorId)) return reading.get(visitorId); // (a read in flight: its answer, for every asker)
    const l = visitors().sendrhLinkOf(visitorId);
    if (!l?.refresh || !enabled()) return Promise.resolve(l);
    const last = Math.max(Number(l.live_at ?? 0), tried.get(visitorId) ?? 0);
    if (!force && clock() - last < LIVE_MS) return Promise.resolve(l);
    tried.set(visitorId, clock());
    if (tried.size > 20_000) for (const [k, t] of tried) if (clock() - t > LIVE_MS) tried.delete(k);
    const p = (async () => {
      const refresh = async () => {
        const rt = visitors().sendrhRefreshOf(visitorId);
        if (!rt) throw Object.assign(new Error("the refresh token can't be opened"), { code: "invalid_grant" });
        const tok = await call(C.tokenPath, { form: { grant_type: "refresh_token", refresh_token: rt } });
        if (!tok?.access_token) throw new Error("sendrh.com's refresh answered no access token");
        // rotation: the new one replaces the old before anything else (the old one is spent at SendRH.com)
        if (typeof tok.refresh_token === "string" && tok.refresh_token) visitors().sendrhLive(visitorId, { refresh: tok.refresh_token });
        const at = { token: tok.access_token, until: clock() + Math.max(60, Number(tok.expires_in) || 3600) * 1000 - 30_000 };
        access.set(visitorId, at);
        if (access.size > 20_000) for (const [k, x] of access) if (x.until <= clock()) access.delete(k); // (an hour each: the stale ones go)
        return at;
      };
      try {
        let at = access.get(visitorId);
        if (!at || at.until <= clock()) at = await refresh();
        let j;
        try {
          j = await call(C.userinfoPath, { bearer: at.token });
        } catch (e) {
          if (e.status !== 401) throw e;
          access.delete(visitorId); // that access token ended early (a revoke): one refresh, once
          j = await call(C.userinfoPath, { bearer: (await refresh()).token });
        }
        const c = claims(j);
        visitors().sendrhLive(visitorId, { seen: { points: c.points, level: c.level, title: c.title } });
        log("sendrh connect: Send Power read again from sendrh.com");
      } catch (e) {
        if (DEAD_GRANT.has(e.code) || (e.status === 401 && e.code === "invalid_token")) {
          access.delete(visitorId);
          visitors().sendrhDropRefresh(visitorId);
          log(`sendrh connect: sendrh.com refused a member's refresh token (${e.code}): their Send Power stays as last read, with Reconnect`);
        } else log(`sendrh connect: Send Power not read again now (${e.status ?? "no answer"}${e.code ? ` ${e.code}` : ""}): the last number stands`);
      }
      return visitors().sendrhLinkOf(visitorId);
    })().finally(() => reading.delete(visitorId));
    reading.set(visitorId, p);
    return p;
  }

  // --- the SendRH.com profile picture, served from here ------------------------------------------------------------
  const pics = new Map(); // name -> { at, type, body }, the least recently served first
  let picBytes = 0;
  const picReads = new Map(); // name -> the read from sendrh.com in flight
  const dropPic = (name) => {
    const hit = pics.get(name);
    if (hit) (picBytes -= hit.body.length), pics.delete(name);
  };
  const keepPic = (name, hit) => {
    dropPic(name);
    pics.set(name, hit);
    picBytes += hit.body.length;
    for (const k of pics.keys()) {
      if (picBytes <= PICTURE_CACHE_BYTES) break;
      dropPic(k);
    }
  };
  /** One read of a picture from sendrh.com: its bytes, checked (an image, at most PICTURE_MAX); one at a time per name. */
  function readPicture(name, ip) {
    if (picReads.has(name)) return picReads.get(name);
    if (!limit(`pic:${ip}`, PICTURE_FETCH_PER_MIN.ip, MIN) || !limit("pic:all", PICTURE_FETCH_PER_MIN.all, MIN)) return Promise.reject(new HttpError(429, "slow down"));
    const p = (async () => {
      const r = await fetchImpl(`${C.base}/uploads/${name}`, { headers: { "user-agent": UA, accept: "image/*" }, redirect: "error", signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new HttpError(r.status === 404 || r.status === 410 ? 404 : 502, `sendrh.com answered ${r.status}`);
      if (Number(r.headers.get("content-length") ?? 0) > PICTURE_MAX) throw new HttpError(502, "that picture is too big to show here");
      const chunks = [];
      let size = 0;
      for await (const c of r.body ?? []) {
        size += c.length;
        if (size > PICTURE_MAX) throw new HttpError(502, "that picture is too big to show here"); // (leaving the loop cancels the read)
        chunks.push(Buffer.from(c));
      }
      const body = Buffer.concat(chunks);
      const type = pictureType(body);
      if (!type) throw new HttpError(502, "sendrh.com's answer isn't a picture");
      const hit = { at: clock(), type, body };
      keepPic(name, hit);
      return hit;
    })().finally(() => picReads.delete(name));
    picReads.set(name, p);
    return p;
  }
  /**
   * GET /api/sendrh/picture/<name>: a member's SendRH.com profile picture, when some link holds that name now (a name
   * nobody's link holds is never fetched, and one dropped is forgotten here). Served as the bytes say it is, never
   * framed or run as anything else, and kept by the browser only (private: not a shared cache, so a picture taken back
   * is gone from here at once).
   */
  async function picture(req, res, name, ip = "?") {
    if (!enabled()) throw new HttpError(404, "Sign in with SendRH.com isn't set up on this game");
    if (!PICTURE_RE.test(name) || !visitors().sendrhPictureKnown(name)) {
      dropPic(name);
      throw new HttpError(404, "no such picture");
    }
    let hit = pics.get(name);
    if (!hit || clock() - hit.at > PICTURE_MS) {
      try {
        hit = await readPicture(name, ip);
      } catch (e) {
        if (!hit || e.status === 404) throw e instanceof HttpError ? e : new HttpError(502, "sendrh.com didn't answer");
        hit.at = clock(); // sendrh.com is slow or down: the copy here stands for another while
      }
    } else keepPic(name, hit); // (the most recently served last)
    res.writeHead(200, {
      "Content-Type": hit.type,
      "Content-Length": String(hit.body.length),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    res.end(req.method === "HEAD" ? undefined : hit.body);
  }

  /** The raw body, up to `max` bytes, within `ms` (a stalled upload doesn't hold a slot). */
  function readRaw(req, max, ms = 60_000) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let done = false;
      const end = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(v);
      };
      const timer = setTimeout(() => {
        end(reject, new HttpError(408, "the upload took too long: try again"));
        req.destroy?.();
      }, ms);
      req.on("data", (c) => {
        size += c.length;
        if (size > max) {
          end(reject, new HttpError(413, "too large"));
          req.destroy?.();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => end(resolve, Buffer.concat(chunks)));
      req.on("error", () => end(reject, new HttpError(400, "the upload broke off")));
    });
  }
  let posting = 0;
  const postingBy = new Set();
  /**
   * POST /api/sendrh/post: a picture or clip the player took (js/meta/capture.js) and chose to post to their own Send Wall.
   * Only for a practice account connected to SendRH.com whose member ticked send.post; the type is checked by its bytes and
   * its size before anything leaves, then it goes to sendrh.com (POST /oauth/wall) with this game's secret, which applies
   * the site's own rules (the $100 check, the media checks, the member's posting limit). Answers { ok, url } or an error
   * with a flag the page acts on: connect (not connected), allow (connect again and tick posting), proof (the $100 check).
   */
  async function post(req, res, current, ip = "?") {
    if (!enabled()) throw new HttpError(404, "Sign in with SendRH.com isn't set up on this game");
    if (String(req.headers?.["sec-fetch-site"] ?? "same-origin") !== "same-origin") throw new HttpError(403, "post from the game itself");
    const v = current(req);
    if (!v) throw new HttpError(401, "Sign in with SendRH.com to post");
    const who = visitors().sendrhLinkOf(v.id);
    if (!who) throw new HttpError(403, "Connect your SendRH.com account to post there, or download it instead.", { connect: true });
    const poster = visitors().sendrhPoster(v.id);
    if (!poster) throw new HttpError(403, POST_ALLOW_AGAIN, { allow: true });
    const type = String(req.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    const kind = Object.hasOwn(POST_MEDIA, type) ? POST_MEDIA[type] : null; // its own keys only: "constructor" is not a type
    if (!kind) throw new HttpError(415, "Only a PNG, JPEG or WebP picture, or a WebM or MP4 clip, can be posted.");
    const len = Number(req.headers?.["content-length"] ?? NaN);
    if (!(len > 0)) throw new HttpError(411, "send the picture or clip with its length");
    if (len > kind.max) throw new HttpError(413, `That's too big to post: ${type.startsWith("video/") ? "a clip" : "a picture"} can be up to ${kind.max / 1048576} MB. Download it instead, or record a shorter clip.`);
    let caption = "";
    try {
      caption = decodeURIComponent(String(req.headers?.["x-caption"] ?? "")).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
    } catch {
      throw new HttpError(400, "the caption couldn't be read");
    }
    if (caption.length > CAPTION_MAX) throw new HttpError(400, `A caption can be up to ${CAPTION_MAX} characters.`);
    const L = POST_LIMITS;
    if (postingBy.has(v.id)) throw new HttpError(429, "Your last post is still on its way: wait for it.");
    if (posting >= L.inFlight) throw new HttpError(503, "Lots of posts right now: try again in a moment, or download it instead.");
    if (!limit(`post:v:${v.id}`, L.visitor10m, 10 * MIN)) throw new HttpError(429, "You've posted a lot in a short time: wait a few minutes.");
    if (!limit(`post:d:${v.id}`, L.visitorDay, 24 * 60 * MIN)) throw new HttpError(429, `That's ${L.visitorDay} posts today from the game: try again tomorrow, or download it instead.`);
    if (!limit(`post:ip:${ip}`, L.ip10m, 10 * MIN) || !limit("post:all", L.hour, 60 * MIN)) throw new HttpError(429, "Lots of posts right now: try again in a few minutes.");
    posting++;
    postingBy.add(v.id);
    try {
      const body = await readRaw(req, kind.max);
      if (body.length !== len || !kind.magic(body)) throw new HttpError(400, "That file isn't the picture or clip it says it is.");
      let r;
      try {
        r = await call(C.wallPath, { json: { sub: poster.sub, text: caption, media: `data:${type};base64,${body.toString("base64")}` }, timeout: 60_000 });
      } catch (e) {
        if (e.code === "not_allowed") {
          visitors().sendrhPostRevoked(v.id);
          throw new HttpError(403, POST_ALLOW_AGAIN, { allow: true });
        }
        if (e.code === "needs_proof") throw new HttpError(403, "SendRH.com puts pictures and clips on a Send Wall once your linked wallets show $100 of $SEND bought. Your profile there shows how. You can download it meanwhile.", { proof: true });
        if (e.status === 429) throw new HttpError(429, "SendRH.com says you're posting fast: wait a few minutes.");
        if (e.status === 413 || e.status === 415 || e.code === "invalid_media") throw new HttpError(400, `SendRH.com couldn't take it (${String(e.message).slice(0, 120)}). Download it instead.`);
        log(`sendrh post: sendrh.com answered ${e.status ?? "nothing"}${e.code ? ` (${e.code})` : ""}`);
        throw new HttpError(503, "SendRH.com didn't take it just now: try again in a moment, or download it instead.");
      }
      const url = String(r?.post?.url ?? "");
      sendJson(res, 200, { ok: true, url: url.startsWith(C.base + "/") ? url : `${C.base}/u/${encodeURIComponent(poster.username)}` });
    } finally {
      posting--;
      postingBy.delete(v.id);
    }
  }
  // --- Send Power matches in the sports games (meta/stakes.mjs) -----------------------------------------------------------
  /** sendrh.com's POST /oauth/play; each member's Send Power in its answer is the game's number from now. */
  async function play(body) {
    const j = await call(C.playPath, { json: body });
    for (const p of j?.players ?? []) {
      const id = p?.sub ? visitors().sendrhPoints(p.sub, p.balance) : null;
      if (id != null) live(id, { force: true }).catch(() => {}); // (their level and title with it)
    }
    if (j?.players?.length) badges.clear();
    return j;
  }
  const subOf = async (account, o) => {
    const v = await visitorOfAccount(account);
    return v ? visitors().sendrhPlayer(v.id, o) : null;
  };
  /**
   * Send Power put up for a match (owner, 2026-12-11): SendRH.com holds it, by a name for the match. `hold` answers
   * { ok, text?, need?: "connect" | "allow", unsure? (no answer: it may or may not be in) }; the others throw when SendRH.com
   * didn't answer, and are safe to ask again.
   */
  const power = {
    on: () => enabled(),
    async hold(match, game, amount, account) {
      const v = await visitorOfAccount(account);
      if (!v || !visitors().sendrhLinkOf(v.id)) return { ok: false, need: "connect", text: "Send Power comes from SendRH.com: connect your account there to play with it." };
      const sub = visitors().sendrhPlayer(v.id);
      if (!sub) return { ok: false, need: "allow", text: "Let the game play with your Send Power first: one box to tick on SendRH.com." };
      try {
        await play({ op: "hold", match, game, amount, sub });
        return { ok: true };
      } catch (e) {
        if (e.code === "not_allowed") {
          visitors().sendrhPlayRevoked(v.id);
          return { ok: false, need: "allow", text: "SendRH.com says the game may not play with your Send Power: allow it there, then lock in." };
        }
        if (e.status === 429) return { ok: false, text: "That's a lot of matches in a short time: wait a little, then lock in." };
        if (e.status >= 400 && e.status < 500) return { ok: false, text: String(e.message).slice(0, 160) };
        log(`sendrh play: no answer to a lock-in (${e.status ?? "nothing"})`);
        return { ok: false, unsure: true, text: "SendRH.com didn't answer just now: nothing was put up. Try again in a moment." };
      }
    },
    async back(match, account) {
      const sub = await subOf(account, { now: false });
      if (sub) await play({ op: "back", match, sub });
    },
    /** `accounts` took it; `players`: everyone who played (anyone else SendRH.com has in gets their own back). */
    async settle(match, accounts, players = null) {
      const winners = [];
      for (const a of accounts) {
        const sub = await subOf(a, { now: false });
        if (!sub) throw new Error(`Send ID #${a} has no SendRH.com account here now`);
        winners.push(sub);
      }
      // (someone who played and has since disconnected: SendRH.com isn't told who played, so leaving that way gives nothing back)
      const who = players && (await Promise.all(players.map((a) => subOf(a, { now: false }))));
      await play({ op: "settle", match, winners, ...(who?.length && who.every(Boolean) ? { players: who } : {}) });
    },
    async off(match) {
      await play({ op: "off", match });
    },
  };

  /**
   * The badges of up to 50 practice Send IDs: { badges: { id: { site, sendNo, points, level } | null } }. `ip` (util.ipTag):
   * BADGE_IDS_PER_MIN ids a minute per address; ids past the chain's last Send ID are answered null without a read.
   */
  async function badges_(list, ip = "?") {
    const ids = [...new Set(String(list ?? "").split(",").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
    if (ids.length > 50) throw new HttpError(400, "at most 50 accounts at once");
    if (!limit(`badges:${ip}`, BADGE_IDS_PER_MIN, MIN, Math.max(1, ids.length))) throw new HttpError(429, "slow down");
    if (clock() - count.at > 30_000) count = { at: clock(), n: Number(await read("rhAccountCount").catch(() => count.n)) };
    const out = {};
    for (const id of ids) out[id] = enabled() && id <= count.n ? await badgeOf(id) : null;
    return { badges: out };
  }

  // --- the name rule (the owner's choice: a member's @handle is theirs) ----------------------------------------
  /** Room in the game's own ceiling for one more handles request: `guard` (a check before a move) or the name check's. */
  function room(guard) {
    const t = clock();
    while (sent.length && t - sent[0].at >= MIN) sent.shift();
    if (sent.length >= HANDLES_PER_MIN) return false;
    if (guard && sent.filter((x) => x.guard).length >= HANDLES_GUARD_PER_MIN) return false;
    sent.push({ at: t, guard: Boolean(guard) });
    return true;
  }
  /**
   * SendRH.com's answer for each of `handles`, name by name (V5 of round 6): { answers, missing, error }. `answers` maps a
   * lower-case name to true (a member's) or false (free): from the cache (NAME_CACHE_MS) or from requests of
   * NAMES_PER_ASK. A name whose request failed (sendrh.com down, slow, a 429, an answer that isn't a handles answer, or
   * no room in the game's own ceiling: HANDLES_PER_MIN) is in `missing`, with the last `error`; the others keep their
   * answers. An outage is never read as "free" nor as "a member's". `guard`: asked for a check before a move (its share
   * of the ceiling, HANDLES_GUARD_PER_MIN); the name check after the fact (gate/handle-watch.mjs) has the rest.
   */
  async function checkNames(handles, { guard = false } = {}) {
    const answers = new Map();
    const ask = new Map(); // lower case -> the name as sent
    for (const raw of handles) {
      const h = String(raw ?? "").trim();
      const k = h.toLowerCase();
      if (!h || answers.has(k) || ask.has(k)) continue;
      const hit = names.get(k);
      if (hit && clock() - hit.at < NAME_CACHE_MS) answers.set(k, hit.taken);
      else ask.set(k, h);
    }
    const list = [...ask.values()];
    const missing = [];
    let error = null;
    for (let i = 0; i < list.length; i += NAMES_PER_ASK) {
      const chunk = list.slice(i, i + NAMES_PER_ASK);
      try {
        if (!room(guard)) throw Object.assign(new Error("the game's own limit of sendrh.com handle checks for this minute is used up"), { status: 429, local: true });
        const j = await call(C.handlesPath, { json: { handles: chunk } });
        // { handles: { "<lower case>": true|false }, taken: ["<lower case>"] }: matched case-insensitively there, so here too
        const map = j && typeof j.handles === "object" && j.handles !== null && !Array.isArray(j.handles) ? j.handles : null;
        if (!map && !Array.isArray(j?.taken)) throw new Error("sendrh.com's handles check answered something that isn't a handles answer");
        const taken = new Set((Array.isArray(j.taken) ? j.taken : []).map((t) => String(t).toLowerCase()));
        for (const h of chunk) {
          const k = h.toLowerCase();
          const yes = map?.[h] === true || map?.[k] === true || taken.has(k);
          answers.set(k, yes);
          names.set(k, { at: clock(), taken: yes });
        }
        if (names.size > 5000) names.clear();
      } catch (e) {
        error = e;
        missing.push(...chunk);
      }
    }
    return { answers, missing, error };
  }
  /** Is `handle` a member's (true/false); throws when sendrh.com can't say now. */
  async function isMemberName(handle, opts) {
    const { answers, error } = await checkNames([handle], opts);
    const k = handle.toLowerCase();
    if (!answers.has(k)) throw error ?? new Error("sendrh.com didn't answer for that name");
    return answers.get(k) === true;
  }
  /**
   * Could `h` be a handle at all, by the contract's own rules (RhAccountsRules.parseHandle: 3 to 24 of a-z A-Z 0-9 _ . -,
   * not one of the site's names in any disguise, not a deleted account's `deleted-<id>` name, not @send in any disguise
   * unless the owner's)? A name the chain refuses anyway is never asked about (V2): the move's own preflight says why.
   */
  const fold = (h) => h.toLowerCase().replace(/[_.-]/g, "").replace(/0/g, "o").replace(/[1l]/g, "i").replace(/5/g, "s").replace(/3/g, "e").replace(/7/g, "t").replace(/4/g, "a");
  const RESERVED = new Set(["justsendit", "sendrh", "senditrh", "justsend", "justsenditrh"]);
  function couldBeHandle(h) {
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(h)) return false;
    const f = fold(h);
    if (RESERVED.has(f) || f === "send") return false;
    return !/^deleted-\d+(-[0-9a-f]+)?$/i.test(h);
  }
  /**
   * May `asker` ({ visitor, ip, account }: who wants a move judged) have one more new name checked this minute? Every key
   * it has is counted (FRESH_NAMES_PER_MIN); the server's own doors pass none and aren't counted.
   */
  function freshRoom(asker) {
    const keys = [];
    if (asker?.visitor) keys.push([`fresh:v:${asker.visitor}`, FRESH_NAMES_PER_MIN.visitor]);
    if (asker?.ip) keys.push([`fresh:ip:${asker.ip}`, FRESH_NAMES_PER_MIN.ip]);
    if (asker?.account) keys.push([`fresh:a:${asker.account}`, FRESH_NAMES_PER_MIN.account]);
    if (keys.some(([k, max]) => limit.peek(k) >= max)) return false;
    for (const [k, max] of keys) limit(k, max, MIN);
    return true;
  }
  /**
   * The SendRH.com names (lower case) that are a Send ID's own: the link of `visitor` (the mover) and of every
   * practice account whose wallet is one of the Send ID's wallets (`account`, else the visitor's own Send ID): U8 of
   * round 4, a member's second browser holds the link and their first doesn't. A chain read that fails counts no wallet.
   */
  // a Send ID's wallets as the chain read them a few seconds ago (a flood of moves reads them once); the links are
  // read fresh every time
  const walletsSeen = new Map(); // `${visitor id}|${account}` -> { at, wallets }
  const WALLETS_MS = 5_000;
  async function walletsOf({ visitor, account }) {
    const memo = `${visitor?.id ?? ""}|${account ?? ""}`;
    const hit = walletsSeen.get(memo);
    if (hit && clock() - hit.at < WALLETS_MS) return hit.wallets;
    const id = account ? BigInt(account) : visitor ? await read("rhAccountOf", [getAddress(visitor.address)]).catch(() => 0n) : 0n;
    const wallets = id ? [...(await read("rhAccountWallets", [BigInt(id)]).catch(() => []))] : [];
    if (walletsSeen.size > 5000) walletsSeen.clear();
    walletsSeen.set(memo, { at: clock(), wallets });
    return wallets;
  }
  async function ownNames({ visitor, account } = {}) {
    const out = new Set();
    const add = (v) => {
      const l = v ? visitors().sendrhLinkOf(v.id) : null;
      if (l?.username) out.add(String(l.username).toLowerCase());
    };
    add(visitor);
    for (const w of await walletsOf({ visitor, account })) add(visitors().byAddress(w));
    return out;
  }
  async function visitorOfAccount(account) {
    if (!account) return null;
    const ws = await read("rhAccountWallets", [BigInt(account)]).catch(() => []);
    for (const w of ws) {
      const v = visitors().byAddress(w);
      if (v) return v;
    }
    return null;
  }
  /**
   * Why `handle` may not be set by this visitor (or account), or null. ctx: { visitor?, account? } | { email }: the name
   * is theirs when the visitor's link, or the link of any practice account among the Send ID's wallets, carries it.
   * When sendrh.com can't be asked, a move is refused for now; with `{ outage: "throw" }` (the published accounts' own
   * step, game/published.mjs: U13) an error marked `outage: true` is thrown instead, so the caller waits and asks again
   * rather than read the outage as a member's name. `asker` ({ visitor, ip, account }): who the move is for, counted
   * against FRESH_NAMES_PER_MIN for a name not in the cache, before anything is asked (round 6, V2); a name the
   * contract's rules refuse anyway is never asked about.
   */
  async function handleGuard(handle, ctx = {}, { outage = "refuse", asker = null } = {}) {
    if (!enabled()) return null;
    if (handle === UNREAD_HANDLE) return "That name can't be read from the move (its calldata doesn't decode strictly): send it as the game's page encodes it.";
    const h = String(handle ?? "").trim();
    if (!h) return null;
    if (!couldBeHandle(h)) return null; // the chain refuses it (or keeps @send for the owner): nothing to ask sendrh.com
    if ((await ownNames(ctx)).has(h.toLowerCase())) return null; // their own sendrh.com name
    const hit = names.get(h.toLowerCase());
    if (asker && !(hit && clock() - hit.at < NAME_CACHE_MS) && !freshRoom(asker)) return TOO_MANY_NAMES; // before any ask
    let taken;
    try {
      taken = await isMemberName(h, { guard: true });
    } catch (e) {
      if (outage === "throw") throw Object.assign(new Error(`SendRH.com can't be asked about @${h} now: ${String(e?.message ?? e).slice(0, 160)}`), { outage: true });
      return "Names can't be checked with SendRH.com right now: try again in a minute.";
    }
    return taken ? `@${h} belongs to a SendRH.com account: sign in with SendRH.com to use it.` : null;
  }
  /**
   * The handle a visitor's own move sets (rhJoin or rhSetHandle to the diamond), or null; UNREAD_HANDLE when its
   * calldata doesn't decode strictly (handleGuard refuses that). A handle set from inside a contract never shows here:
   * gate/handle-watch.mjs judges every name the chain's events show, whichever transaction set it (G2, H1).
   */
  async function handleOf(tx) {
    const data = String(tx?.data ?? tx?.input ?? "");
    const fn = HANDLE_FNS.get(data.slice(0, 10).toLowerCase());
    if (!fn || !tx?.to || lc(tx.to) !== lc((await diamond()) ?? "")) return null;
    try {
      return String(IFACE.decodeFunctionData(fn, data)[0] ?? "");
    } catch {
      return UNREAD_HANDLE;
    }
  }

  /**
   * The "✓ sendrh.com #N" badge of a practice Send ID, or null (the world socket's player card, the badges route): the
   * member's Send Power, level and title from SendRH.com (`live`: kept up to date). The world asks for its players' every
   * 30 seconds, so a member who plays has their Send Power read again (live) at most every LIVE_MS: the badge shows it on
   * the next ask after the read.
   */
  async function badgeOf(account) {
    if (!enabled()) return null;
    const hit = badges.get(account);
    if (hit && clock() - hit.at < BADGE_CACHE_MS) return hit.badge;
    const v = await visitorOfAccount(account);
    const l = v ? visitors().sendrhLinkOf(v.id) : null;
    if (l?.refresh) live(v.id).then((after) => after && after.live_at !== l.live_at && badges.delete(account)).catch(() => {});
    const badge = l ? { site: "sendrh.com", sendNo: l.send_no, points: Number(l.points) || 0, level: Number(l.level) || 0, title: l.title ?? null, live: Boolean(l.refresh), ...(l.picture ? { picture: pictureUrl(l.picture) } : {}) } : null;
    badges.delete(account);
    badges.set(account, { at: clock(), badge });
    for (const k of badges.keys()) {
      if (badges.size <= BADGES_KEPT) break;
      badges.delete(k);
    }
    return badge;
  }

  /**
   * Is this player a verified SendRH.com member (a wallet of theirs passed the holder check there)? Making a world with the
   * World Kit is for them (owner, 2026-12-13; game/meta/kitworlds.mjs). By their Send ID on the practice world (`account`),
   * or by this browser's practice account (`visitorId`: on another chain). Answers, as SendRH.com last said (the one-box
   * trip above):
   *   "ok"       yes;
   *   "connect"  no SendRH.com account is connected;
   *   "share"    connected, but SendRH.com was never allowed to say;
   *   "verify"   not yet, when it was last asked;
   *   "later"    nobody can say now (the chain doesn't answer, or there's no Sign in with SendRH.com): never "not verified".
   */
  async function verifiedOf({ account = 0, visitorId = null } = {}) {
    if (!enabled()) return "later";
    let id = visitorId;
    if (account) {
      const ws = await read("rhAccountWallets", [BigInt(account)]).catch(() => null);
      if (!ws) return "later";
      const mine = ws.map((w) => visitors().byAddress(w)).filter(Boolean);
      id = (mine.find((v) => visitors().sendrhLinkOf(v.id)) ?? mine[0])?.id ?? null;
    }
    const l = id == null ? null : visitors().sendrhLinkOf(id);
    return !l ? "connect" : l.verified === 1 ? "ok" : l.verified === 0 ? "verify" : "share";
  }

  return { enabled, start, callback, verifiedOf, walletStart, walletSignIn, me, moveAsk, move, ownMoveRefusal, live, picture, picturesKept: () => pics.size, post, handleGuard, handleOf, checkNames, ownNames, couldBeHandle, badgeOf, power, badges: badges_, badgesKept: () => badges.size };
}
