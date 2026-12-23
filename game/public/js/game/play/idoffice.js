// The Send ID Office (Send Town): SendRH accounts, played (contracts/sendrh/ACCOUNTS.md).
//   The front desk     join with your wallet (rhJoin), your @handle (rhSetHandle, live rhHandleStatus), the terms,
//                      and the relay switch (rhSetRelayOptIn: a wallet account may turn the game server's relay off)
//   Your ticket        the ticket card (rhAccountTicket) and its share switch (rhShareTicket); look up a shared one
//   The photo booth    avatar, bio, X and Instagram as hashed words (rhWrite + rhSetProfile), and a profile picture:
//                      uploaded to the game server, redrawn from its pixels, shown to others once the owner approves it
//                      (sendrh/media.js; its hash is the profile's avatarImg)
//   The paint shop     Wall Style colours with the chain's own readability check (rhWallStyleCheck, rhSetWallStyle)
//   The key rack       up to five wallets: consent, offer, accept, unlink, primary, cancel consents
//   The code press     your ten invite codes, long and random; the chain keeps only each code key's address
//   🔗 SendRH.com      connect the SendRH.com account you already have to this Send ID (the public game, with Sign in
//                      with SendRH.com set up): never swapped for another account; then ✓ Connected, its numbers, Refresh
//   The directory      members by @handle, Send ID or wallet
//   ✉️ Email accounts  sign up with email (the game server vouches: rhVouch) and manage an email account's wallets
//   👑 Owner's desk    operators, moderators, the relay switchboard, gates, admin codes, buy-out prices,
//                      the second connect token ($GWC on mainnet: rhSetConnectToken)
// Relayable moves (handle, terms, ticket, codes, profile, Wall Style) go through rhAct: no pop-up when signed in to
// SendRH. Joining and anything about wallets is the wallet's own signature.
//
// The other Send Town account places (power, lodge, kiosk) import the shared helpers exported here.
import { C, NET, TxError, ZeroAddress, fmtAmount, getAddress, iface } from "../../chain.js";
import { G, me, quietly, sendAs, view } from "../../game.js";
import { houseOf } from "../../house.js";
import { Wallet, isRejection } from "../../net.js";
import { P, master } from "../../state.js";
import { clear, h, toast } from "../../ui.js";
import { live as kitLive, isOwner, now, refuse } from "../../screens/kit.js";
import { burst, reveal } from "../../engine/juice.js";
import { countdown, grid, presets, rewards, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhApi, rhJoined, rhRead, rhRefresh, rhRegister, rhSignedIn, rhSignInWithWallet, rhWrite } from "../../sendrh/rh.js";
import { mustConfirm } from "../../screens/forge.js";
import { PICTURE_ACCEPT, dropPrepared, pictureInfo, preparePicture, uploadPicture } from "../../sendrh/media.js";
import { canConnect, connectCard } from "../../sendrh/connect.js";
import { myRhPicture } from "../../sendrh/face.js";
import { Wallet as KeyWallet, TypedDataEncoder, decodeBytes32String, encodeBytes32String, keccak256, toUtf8Bytes, verifyTypedData } from "/vendor/ethers.min.js";
import { colorInput } from "../../colorpick.js";
import { SENDRH, SIGN_UP, SIGN_UP_LABEL, SIGN_UP_TIP, isGuest, signUp } from "../../engine/guest.js";
import { mySendNo } from "../../sendrh/shell.js";

// =====================================================================================
// shared by the Send Town account places
// =====================================================================================

export const RHV = "RhAccountsViewFacet";
export const ZERO32 = "0x" + "0".repeat(64);
/** A station readout that redraws itself; its reads are the game's, never the player's. */
export const live = (draw, tag) => kitLive(quietly(draw), tag);
export const hasRh = () => Boolean(P.world?.modules?.rhAccounts);
export const hasPoints = () => Boolean(P.world?.modules?.rhPoints);
export const short = (a) => (a && a !== ZeroAddress ? `${String(a).slice(0, 6)}…${String(a).slice(-4)}` : "—");
export const fmtS = (w, d = 0) => fmtAmount(w ?? 0n, 18, d);
export const utcDay = (t) => Math.floor(Number(t) / 86400);
export const dateOf = (t) => (Number(t) ? new Date(Number(t) * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "—");
export const timeOf = (t) => (Number(t) ? new Date(Number(t) * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
export const isAddr = (s) => /^0x[0-9a-fA-F]{40}$/.test(String(s ?? "").trim());
export const sameAddr = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
export const debounce = (fn, ms = 250) => {
  let t = 0;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
/** localStorage, never trusted to be there (private windows, blocked storage). */
export const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};
/** A folded shelf (the owner's desk and other back rooms), styled by idoffice.css. */
export const fold = (title, sub, tip, ...stations) => h("details.pl-idoffice-fold", h("summary", { "data-tip": tip }, h("span.pl-idoffice-fold-t.display", title), h("small", sub)), grid(...stations));
/** A plain button that is not a chain verb (copy, pick, open); every control gets a tip. */
export const chipBtn = (label, tip, onclick, cls = "") => h(`button.chip.btnlike${cls ? "." + cls : ""}`, { type: "button", "data-tip": tip, onclick }, label);
export async function copyText(text, what = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(`📋 ${what}`);
  } catch {
    toast("Your browser didn't let the page copy: select the text and copy it yourself.", { kind: "gold" });
  }
}

// --- accounts and their names --------------------------------------------------------------
const acctCache = new Map();
/** rhAccount(id), cached for a few seconds (lists name many accounts at once). */
export async function rhAccountView(id, fresh = false) {
  id = Number(id);
  if (!id) return null;
  const c = acctCache.get(id);
  if (!fresh && c && Date.now() - c.at < 8000) return c.a;
  const a = await view("RhAccountsViewFacet", "rhAccount", [BigInt(id)]);
  acctCache.set(id, { at: Date.now(), a });
  return a;
}
export const forgetAccount = (id) => acctCache.delete(Number(id));
/** The name a Send ID goes by: its @handle, or "Send ID #n" while it has none (ACCOUNTS.md difference 4). */
export const nameFrom = (a, id) => (a?.handle ? `@${a.handle}` : `Send ID #${Number(id ?? a?.id ?? 0)}`);
export async function rhName(id) {
  if (!Number(id)) return "nobody";
  try {
    return nameFrom(await rhAccountView(id), id);
  } catch {
    return `Send ID #${Number(id)}`;
  }
}
export async function rhNames(ids) {
  const out = new Map();
  await Promise.all([...new Set(ids.map(Number).filter(Boolean))].map(async (i) => out.set(i, await rhName(i))));
  return out;
}
/** Avatars (the profile's avatar emoji, as confirmed words) for some Send IDs: Map(id → emoji | null). */
export async function rhAvatars(ids) {
  const list = [...new Set(ids.map(Number).filter(Boolean))];
  const profiles = await Promise.all(list.map((i) => view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(i)]).catch(() => null)));
  const words = await rhRead(profiles.map((p) => p?.[0]?.avatar).filter((x) => x && x !== ZERO32)).catch(() => new Map());
  const out = new Map();
  list.forEach((i, k) => {
    const hash = String(profiles[k]?.[0]?.avatar ?? "").toLowerCase();
    const w = words.get(hash);
    out.set(i, w && !w.deleted && w.confirmed ? w.text : null);
  });
  return out;
}
/** "@handle" or "Send ID #n" or a wallet, from what a player typed: answers the Send ID (0 = none). */
export async function resolveAccount(input) {
  const s = String(input ?? "").trim();
  if (!s) return 0;
  if (/^#?\d+$/.test(s)) return Number(s.replace("#", ""));
  if (isAddr(s)) return Number(await view("RhAccountsViewFacet", "rhAccountOf", [getAddress(s)]));
  return Number(await view("RhAccountsViewFacet", "rhAccountByHandle", [s.replace(/^@/, "")]));
}

// --- the player's SendRH session ---------------------------------------------------------
/** Refreshes RH when this page has not read it yet (or `force`), then answers it. */
let lastRefresh = 0;
export async function rhNow(force = false) {
  if (force || Date.now() - lastRefresh > 10000) {
    lastRefresh = Date.now();
    await rhRefresh().catch(() => {});
  }
  return RH;
}
/** Redraws `el` (a live()) whenever the SendRH session changes; the unsubscribe goes to `cleanups`. */
export const followRh = (el, cleanups) => cleanups.push(onRh(() => el.redraw()));
/** The shell's sign-in (it records the campaign step and redraws the HUD), or rh.js's own when the shell isn't there. */
export async function signInNow() {
  const sh = await import("../../sendrh/shell.js").catch(() => null);
  if (sh?.signIn) await sh.signIn();
  else await rhSignInWithWallet();
  lastRefresh = Date.now();
}
/** Signs the player in to SendRH (one signature, no gas), so relayable moves cost no pop-up. */
export const signInVerb = (o = {}) =>
  verb("Sign in to SendRH", `rhSignInWithWallet: one signature on a sign-in message (no gas, no approvals). After it, your social moves are relayed by the game server through rhRelay: no wallet pop-up.`, async () => {
    await signInNow();
    if (!rhSignedIn()) throw refuse("This wallet has no Send ID yet: get one at the Send ID Office first.");
    return RH;
  }, { icon: "🔑", kind: o.kind ?? "gold", step: "rh-signin", done: "Signed in: your taps are free now", sound: "magic", ...o });
/** The bar at the top of every account place: who you are in SendRH, and how your moves travel. */
export function rhBar(ctx, cleanups) {
  const el = live(async () => {
    await rhNow();
    if (!hasRh()) return h("p.dim", "This world has no SendRH accounts module.");
    const s = RH.session;
    if (!rhJoined()) {
      return h(
        "div.pl-idoffice-bar",
        h("span.pl-idoffice-bar-face", { "aria-hidden": "true" }, "🎟️"),
        h("div.pl-idoffice-bar-t", h("b", "No Send ID yet"), h("small.dim", `Everything in Send Town is done by a Send ID. ${idWay(ctx).how}`)),
        // (a guest gets the sign-up wherever they stand; an account is sent to the Office unless this is it)
        ctx.id === "idoffice" && !isGuest() ? null : chipBtn(idWay(ctx).words, idWay(ctx).tip, idWay(ctx).go),
      );
    }
    const a = await rhAccountView(RH.account).catch(() => null);
    // a wallet account that switched the relay off (rhSetRelayOptIn): its moves are its wallet's own, signed in or not
    const off = a && a.relayOptIn === false;
    if (a) RH.relayOff = off ? RH.account : RH.relayOff === RH.account ? 0 : RH.relayOff;
    return h(
      "div.pl-idoffice-bar",
      h("span.pl-idoffice-bar-face", { "aria-hidden": "true" }, "🪪"),
      h(
        "div.pl-idoffice-bar-t",
        h("b", `${nameFrom(a, RH.account)} · Send ID #${RH.account}`),
        h("small.dim", off ? "You switched the relay off: every move is your own wallet's signature (switch it back at the Send ID Office's front desk)." : rhSignedIn() ? `Signed in${s.kind === "email" ? " with email" : ""}: social taps are relayed (no pop-up). Money is always your wallet's own signature.` : "Not signed in: each move asks your wallet. Sign in once (no gas) and social taps are free."),
      ),
      a?.readOnly ? h("span.chip.red", { "data-tip": "rhAccount(...).readOnly: a read-only sanction runs. The Moderators' Lodge shows it and the way back." }, "🔇 Read-only") : null,
      s.moderator ? h("span.chip.ice", { "data-tip": "The chain lists a wallet of this account as a moderator (rhIsModerator)" }, "🛡️ Moderator") : null,
      off ? h("span.chip", { "data-tip": "rhAccount(...).relayOptIn is false: rhRelay refuses this account, so each move opens a wallet pop-up" }, "✋ Relay off") : rhSignedIn() ? h("span.chip.green", { "data-tip": "Signed in to SendRH: relayable moves go through the game server (rhRelay)" }, "⚡ Taps are free") : signInVerb(),
    );
  });
  followRh(el, cleanups);
  return el;
}
/**
 * The way to a Send ID for whoever is looking (engine/guest.js: one way in, said one way). A guest has no account to
 * join with, so the Send ID Office would only send them back: they get the sign-up (one screen, no wallet). An account
 * with no Send ID yet walks to the Office. `here` is a step that can be done on the spot, where a place has one.
 */
export const idWay = (ctx, { here = null, label = "Get a Send ID →" } = {}) =>
  // one Send ID, SendRH.com's (the owner, 2026-12-15): where it's set up, everyone's way is Sign in with SendRH.com
  NET.sendrh
    ? { guest: isGuest(), label: SIGN_UP_LABEL, icon: "🔗", words: SIGN_UP, tip: SIGN_UP_TIP, go: () => signUp(), need: "a Send ID (your SendRH.com account)", how: `${SIGN_UP}: free, and you come straight back.` }
    : isGuest()
    ? { guest: true, label: SIGN_UP_LABEL, icon: "🆔", words: SIGN_UP, tip: SIGN_UP_TIP, go: signUp, need: "a free account", how: `${SIGN_UP}: one screen, no wallet.` }
    : { guest: false, label: `🎟️ ${label}`, icon: "🎟️", words: label, tip: here ? "Make your Send ID right here (rhJoin, one wallet signature, then a free sign-in)" : "Walks to the Send ID Office: joining is one wallet signature", go: here ?? (() => ctx.go("idoffice")), need: "a Send ID", how: "The Send ID Office opens one in a single wallet signature." };
/** What a place shows instead of a station when the player has no Send ID yet. */
export const needJoin = (ctx, what, { big = false } = {}) => {
  const way = idWay(ctx);
  return h(
    "div.pl-idoffice-need",
    h("p.dim", `${what} needs ${way.need}.`),
    h(`button.btn.btn-primary.verb${big ? ".verb-big" : ".btn-sm"}`, { type: "button", "data-step": big ? "rh-join" : null, "data-tip": way.tip, onclick: way.go }, way.label),
  );
};

// --- reasons (moderation) -----------------------------------------------------------------
/** A strike's or restriction's short tag (on-chain readable, like the chain's own "probation-broken"). */
export const REASONS = [
  ["spam", "Spam"],
  ["scam", "Scam or phishing"],
  ["abuse", "Abuse or harassment"],
  ["bot", "Bot activity"],
  ["impersonation", "Impersonation"],
  ["other", "Other"],
];
const REASON_TAGS = { "probation-broken": "Probation broken: the account's SEND fell below 98% of its floor", "rhcalls.spam": "The Send Calls spam trap: a call allowance burned inside an hour", ...Object.fromEntries(REASONS) };
/** A short bytes32 tag the chain wrote itself (e.g. "probation-broken"), or null when it is a hash of words. */
export function reasonTag(b32) {
  if (!b32 || b32 === ZERO32) return null;
  try {
    const s = decodeBytes32String(b32);
    return /^[\x20-\x7e]{1,31}$/.test(s) ? s : null;
  } catch {
    return null;
  }
}
/** A reason, in words: a tag's meaning, the words behind a hash (when the store will show them), or what it is. */
export async function reasonText(b32) {
  if (!b32 || b32 === ZERO32) return null;
  const tag = reasonTag(b32);
  if (tag) return REASON_TAGS[tag] ?? tag;
  const w = (await rhRead([b32]).catch(() => new Map())).get(String(b32).toLowerCase());
  if (w?.deleted) return "A moderator's note (its words were deleted)";
  if (w?.text) return w.confirmed ? w.text : `${w.text} (pending)`;
  return "A moderator's note (the chain keeps only its hash)";
}
export const tagReason = (tag) => encodeBytes32String(String(tag).slice(0, 31));

// --- typed data: invite codes and link consents (ACCOUNTS.md) -----------------------------------
const INVITE_TYPES = { RhInvite: [{ name: "redeemer", type: "address" }] };
const LINK_TYPES = { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
const domainOf = () => ({ name: "SendRH", version: "1", chainId: BigInt(C.chainId), verifyingContract: G.diamond });
/** The site's 29 letters (no O/0/I/1/S/5/B/8), S:14661. */
const ALPHABET = "ACDEFGHJKLMNPQRTUVWXYZ2346789";
/** A new invite code: 24 letters (the most the site accepts), about 117 bits. An 8-letter code is about 39 bits, and its key's address is public, so it could be searched offline (ACCOUNTS.md difference 8). */
export function newCode(len = 24) {
  const out = [];
  const lim = Math.floor(2 ** 32 / ALPHABET.length) * ALPHABET.length;
  const buf = new Uint32Array(len * 2);
  while (out.length < len) {
    crypto.getRandomValues(buf);
    for (const v of buf) if (out.length < len && v < lim) out.push(ALPHABET[v % ALPHABET.length]);
  }
  return out.join("");
}
/** The site's normal form (upper case, letters and digits, at most 24). */
export const normCode = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);
export const prettyCode = (c) => normCode(c).replace(/(.{4})(?=.)/g, "$1-");
/** The key a code derives: keccak256("SendRH invite:" ‖ code). The chain stores only its address. */
export const codeKey = (code) => new KeyWallet(keccak256(toUtf8Bytes("SendRH invite:" + normCode(code))));
const codesKey = () => `sendrh.codes.${NET.id}`;
/** Codes this browser made: key address (lower case) → code. */
export const myCodes = () => store.get(codesKey(), {});
export function keepCodes(codes) {
  const all = myCodes();
  for (const c of codes) all[codeKey(c).address.toLowerCase()] = normCode(c);
  return store.set(codesKey(), all);
}
/** The code key's EIP-712 signature of RhInvite(redeemer), after checking the code with rhInviteCode and the domain with rhInviteDigest. */
export async function inviteSignature(code, redeemer) {
  const c = normCode(code);
  if (c.length < 4) throw refuse("That invite code is too short: copy it whole.");
  const key = codeKey(c);
  const info = await view("RhAccountsViewFacet", "rhInviteCode", [key.address]);
  if (!info.exists) throw refuse("No such invite code: check it letter by letter (dashes and case don't matter).");
  if (Number(info.usedBy)) throw refuse(`That invite code is spent: ${await rhName(info.usedBy)} joined with it.`);
  const msg = { redeemer: getAddress(redeemer) };
  const digest = await view("RhAccountsViewFacet", "rhInviteDigest", [msg.redeemer]);
  if (TypedDataEncoder.hash(domainOf(), INVITE_TYPES, msg).toLowerCase() !== String(digest).toLowerCase()) throw refuse("The invite's signing domain doesn't match this diamond.");
  return key.signTypedData(domainOf(), INVITE_TYPES, msg);
}
/** Asks the connected wallet for an EIP-712 signature (testnet only: the practice chain's server signs only sign-in messages). */
async function walletSignTyped(address, types, primaryType, message) {
  if (!NET.testnet) throw refuse("The practice chain's accounts sign only sign-in messages, so a typed-data consent needs a real wallet: play this on Robinhood Chain Testnet, or use an offer (it needs no signature).");
  if (!Wallet.provider) throw refuse("Connect your wallet first.");
  await Wallet.ensureChain();
  const d = domainOf();
  const json = JSON.stringify(
    {
      domain: { ...d, chainId: Number(d.chainId) },
      types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...types },
      primaryType,
      message,
    },
    (k, v) => (typeof v === "bigint" ? v.toString() : v),
  );
  dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "asking" } }));
  try {
    const sig = await Wallet.provider.request({ method: "eth_signTypedData_v4", params: [address, json] });
    if (!sameAddr(verifyTypedData(d, types, message, sig), address)) throw refuse("The wallet's signature doesn't recover to this wallet (a smart wallet? use an offer instead).");
    return sig;
  } catch (e) {
    if (isRejection(e)) throw refuse("Canceled in your wallet: nothing was signed.");
    throw e;
  } finally {
    dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "done" } }));
  }
}
/** The RhLink message for `wallet` joining `account`, checked against the chain's own rhLinkDigest. */
async function linkMessage(account, wallet, ttl = 3600) {
  const w = getAddress(wallet);
  const [nonce, t] = await Promise.all([view("RhAccountsViewFacet", "rhConsentNonce", [w]), now()]);
  const message = { account: BigInt(account), wallet: w, nonce: BigInt(nonce), deadline: BigInt(Math.floor(t) + ttl) };
  const digest = await view("RhAccountsViewFacet", "rhLinkDigest", [message.account, w, message.nonce, message.deadline]);
  if (TypedDataEncoder.hash(domainOf(), LINK_TYPES, message).toLowerCase() !== String(digest).toLowerCase()) throw refuse("The consent's signing domain doesn't match this diamond.");
  return message;
}
const slipsKey = () => `sendrh.slips.${NET.id}`;
/** Consent slips this browser holds: [{ account, wallet, nonce, deadline, signature }]. */
const slips = () => store.get(slipsKey(), []);
const keepSlip = (s) => store.set(slipsKey(), [...slips().filter((x) => !(sameAddr(x.wallet, s.wallet) && Number(x.account) === Number(s.account))), s]);
const dropSlip = (s) => store.set(slipsKey(), slips().filter((x) => !(sameAddr(x.wallet, s.wallet) && Number(x.account) === Number(s.account))));
const slipText = (s) => `SendRH-consent:${btoa(JSON.stringify(s))}`;
function parseSlip(text) {
  const m = /SendRH-consent:([A-Za-z0-9+/=]+)/.exec(String(text ?? ""));
  if (!m) throw refuse("Paste a whole consent slip: it starts with SendRH-consent:");
  try {
    const s = JSON.parse(atob(m[1]));
    if (!isAddr(s.wallet) || !/^0x[0-9a-fA-F]+$/.test(s.signature) || !Number(s.account)) throw new Error();
    return s;
  } catch {
    throw refuse("That consent slip is damaged: copy it again.");
  }
}

// --- practice-chain spare wallets ---------------------------------------------------------------
/** On the practice chain the server signs for every built-in account; 10–14 stand in for a player's other wallets. */
const SPARES = () => (NET.testnet || NET.visitor ? [] : C.accounts.slice(10, 15));
const isSpare = (a) => SPARES().some((s) => sameAddr(s, a));
const walletLabel = (a) => (sameAddr(a, me()) ? "this wallet" : isSpare(a) ? `spare wallet ${C.accounts.findIndex((x) => sameAddr(x, a)) - 9}` : short(a));

// =====================================================================================
// the place
// =====================================================================================

export default {
  hostWho: "sendy",
  host: () =>
    !hasRh()
      ? "The Send ID Office isn't open in this world."
      : rhJoined()
        ? `Welcome back, Send ID #${RH.account}! Your ticket, profile, wallets and invite codes are all here.`
        : "Welcome to Send Town! Everything here is done by a Send ID. One wallet signature and it's yours.",
  intro: [
    { who: "sendy", text: "This is the Send ID Office. A Send ID is you in Send Town: your @handle, your profile, your wallets and your ticket." },
    { who: "sendy", text: "Joining is one signature from your wallet. After that, sign in once (a message, no gas) and the game server relays your social taps: no pop-ups, like any social app." },
    { act: "point", text: "Money never goes through the relay. Anything that moves SEND or ETH is always your own wallet's signature." },
  ],

  async ready() {
    if (!hasRh()) return null;
    const w = me();
    if (!w || w === ZeroAddress) return null;
    const [acc, offer, t] = await Promise.all([view("RhAccountsViewFacet", "rhAccountOf", [w]).catch(() => 0n), view("RhAccountsViewFacet", "rhLinkOfferOf", [w]).catch(() => null), now().catch(() => 0)]);
    if (!Number(acc) && offer && Number(offer[0]) && Number(offer[1]) >= t) return { count: 1, text: `Send ID #${offer[0]} offered to link this wallet: accept it` };
    if (!Number(acc) && !(RH.session.signedIn && RH.account)) return { count: 1, text: "Get your Send ID: one wallet signature" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    const cleanups = [];
    if (!hasRh()) {
      root.append(h("p.dim", "This world's diamond has no SendRH accounts module."));
      return;
    }
    const F = {}; // stations and verbs the focus picks from
    const s = {
      desk: frontDesk(F),
      ticket: ticketStation(F),
      booth: photoBooth(F),
      paint: paintShop(F),
      keys: keyRack(F),
      press: codePress(F),
      dir: directory(),
      sendrh: NET.sendrh && NET.visitor ? sendrhStation(cleanups) : null,
    };
    root.append(
      rhBar(ctx, cleanups),
      grid(...[s.desk, s.sendrh, s.ticket, s.press, s.keys, s.booth, s.paint, s.dir].filter(Boolean)),
      fold("✉️ Email accounts", "sign up with email; an email account's wallets", "Email accounts are vouched for on-chain by the game server (rhVouch) after it checks the password; their wallets are linked by the operator with each wallet's consent", emailSignUp(), emailWallets()),
      fold("👑 Owner's desk", isOwner() ? "you hold the crown: roles, the relay, gates, codes and prices" : "only the diamond's owner may pull these; anyone may look", "The accounts module's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", rolesDesk(), relayDesk(), gatesDesk(), adminCodesDesk(), pricesDesk(), connectDesk(), operatorWindow()),
    );
    // one glowing station, one big verb: the next thing that can succeed
    const focus = async () => {
      await rhNow();
      let next = [s.desk, F.join];
      if (rhJoined()) {
        const [a, t, prof] = await Promise.all([rhAccountView(RH.account), view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(RH.account)]), view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(RH.account)]).catch(() => null)]);
        if (!a.handle) next = [s.desk, F.handle];
        else if (prof && prof[0].avatar === ZERO32 && prof[0].bio === ZERO32) next = [s.booth, F.save];
        else if (!Number(t.codesTotal) && Number(t.slotsLeft)) next = [s.press, F.make];
        else next = [s.ticket, F.share];
      } else {
        const offer = await view("RhAccountsViewFacet", "rhLinkOfferOf", [me()]).catch(() => null);
        if (offer && Number(offer[0]) && Number(offer[1]) >= (await now())) next = [s.keys, F.accept];
      }
      for (const st of Object.values(s)) st?.classList.toggle("station-glow", st === next[0]);
      for (const v of [F.join, F.handle, F.save, F.make, F.share, F.accept]) v?.classList.toggle("verb-big", v === next[1]);
    };
    G.refreshers.add(() => focus().catch(() => {}));
    cleanups.push(onRh(() => focus().catch(() => {})));
    focus().catch(() => {});
    return () => cleanups.forEach((f) => f());
  },
};

// --- the front desk: join, @handle, terms -------------------------------------------------------------
const HANDLE_SAYS = {
  0: ["✅", "Available", "good"],
  1: ["✋", "3–24 letters, numbers, _ . or - only", "bad"],
  2: ["⛔", "Unavailable: that name is kept for the site", "bad"],
  3: ["🙅", "Taken: someone already goes by that name", "bad"],
};
/** A handle box with a live availability check (rhHandleStatus, as /api/username-check). */
function handleBox(placeholder, asAccount = () => 0) {
  const input = h("input", { type: "text", maxlength: 24, placeholder, autocomplete: "off", spellcheck: "false", "aria-label": "Handle", "data-tip": "3–24 letters, numbers, _ . or -. One name whatever its capitals: the chain keys it in lower case and shows yours as typed." });
  const says = h("small.pl-idoffice-hcheck", { "aria-live": "polite" }, " ");
  let seq = 0;
  const check = debounce(async () => {
    const v = input.value.trim();
    const mine = ++seq;
    if (!v) return clear(says, " ");
    if (!/^[A-Za-z0-9_.-]{3,24}$/.test(v)) return clear(says, h("span.bad", "✋ 3–24 letters, numbers, _ . or - only"));
    clear(says, h("span.dim", "Checking…"));
    try {
      const code = Number(await quietly(() => view("RhAccountsViewFacet", "rhHandleStatus", [v, BigInt(asAccount())]))());
      if (mine !== seq) return;
      const [icon, text, kind] = HANDLE_SAYS[code] ?? ["❔", "Unknown", "dim"];
      clear(says, h(`span.${kind}`, `${icon} @${v}: ${text}`));
    } catch (e) {
      if (mine === seq) clear(says, h("span.dim", e instanceof TxError ? e.decoded.text : "Couldn't check right now"));
    }
  }, 280);
  input.addEventListener("input", check);
  return { input, says, check };
}
async function requireHandle(v, asAccount) {
  if (!v) return;
  const code = Number(await view("RhAccountsViewFacet", "rhHandleStatus", [v, BigInt(asAccount)]));
  if (code !== 0) throw refuse(`@${v}: ${HANDLE_SAYS[code]?.[1] ?? "not available"}`);
}

function frontDesk(F) {
  const join = handleBox("pick your @handle (or leave it for later)");
  const adult = h("input", { type: "checkbox", "aria-label": "I am 18 or older", "data-tip": "SendRH is for adults: the chain records your 18+ confirmation (RH_FLAG_ADULT)" });
  const terms = h("input", { type: "checkbox", "aria-label": "I accept the terms", "data-tip": "Accepting stamps the current terms version on your account (RH_FLAG_TERMS)" });
  const code = h("input", { type: "text", placeholder: "XXXX-XXXX-…", autocomplete: "off", spellcheck: "false", "aria-label": "Invite code", "data-tip": "An invite code from a member (or the owner). It never goes on-chain: its key signs your address, and the chain checks that signature." });
  const rename = handleBox("your new @handle", () => RH.account);

  const gate = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    return rewards([
      { icon: c.inviteGate ? "🔐" : "🔓", text: c.inviteGate ? "Invite gate on: joining needs a code" : "Invite gate off: anyone may join (a code is still redeemed)", kind: c.inviteGate ? "gold" : "green" },
      { icon: "📜", text: c.termsGate ? `Terms step on (version ${decodeTerms(c.termsVersion)})` : "Terms step off", kind: c.termsGate ? "gold" : "" },
      { icon: "🪪", text: `${Number(c.accounts).toLocaleString("en-US")} Send IDs so far` },
    ]);
  });

  F.join = verb("Get my Send ID", "rhJoin(handle, flags, invite): opens your SendRH account for this wallet, with the next Send ID. One wallet signature (joining is never relayed). Pays connect_wallet 150 XP. Your account starts opted in to the relay: once you sign in, the game server sends your social taps for you (no pop-up), never anything that moves money; you can turn that off at this desk any time.", async () => {
    if (!me() || me() === ZeroAddress) throw refuse("Connect your wallet first.");
    await rhNow(true);
    if (rhJoined()) throw refuse(`You already have Send ID #${RH.account}.`);
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    const v = join.input.value.trim();
    await requireHandle(v, 0);
    if (!adult.checked) throw refuse("Tick the 18+ box first: SendRH is for adults only.");
    if (c.termsGate && !terms.checked) throw refuse(`Accept the terms first (version ${decodeTerms(c.termsVersion)}).`);
    let invite = "0x";
    if (normCode(code.value)) invite = await inviteSignature(code.value, me());
    else if (c.inviteGate) throw refuse("The invite gate is on: enter an invite code from a member.");
    const r = await rhAct("RhAccountsFacet", "rhJoin", [v, 1 | (terms.checked ? 2 : 0), invite], { label: "🎟️ Join SendRH" });
    await rhNow(true);
    master("rh-joined", null, 0);
    // then the sign-in signature (no gas), so every tap after it is relayed; the Send ID is made either way
    try {
      await signInNow();
    } catch (e) {
      toast(isRejection(e) || e?.userFacing ? "Your Send ID is made. Sign in any time from the bar above (one signature, no gas)." : `Your Send ID is made, but signing in failed: ${e.message ?? e}`, { kind: "gold", ms: 5200 });
    }
    return r;
  }, {
    icon: "🎟️", kind: "primary", fn: "RhAccountsFacet.rhJoin", step: "rh-join", xp: 30, sound: "magic", fx: "stars", done: "You have a Send ID",
    after: () => reveal({ title: `Send ID #${RH.account}`, subtitle: join.input.value.trim() ? `@${join.input.value.trim()}` : "Pick a @handle any time", icon: "🎟️", rarity: "epic", note: "Sign in once (no gas) and your social taps are free." }),
  });
  F.handle = verb("Change my handle", "rhSetHandle(handle): picks or changes your @handle (new capitals of your own name are always fine). Relayed when you're signed in. Refused while read-only. Pays customize 30 once a day.", async () => {
    const v = rename.input.value.trim();
    if (!v) throw refuse("Type the @handle you want first.");
    await requireHandle(v, RH.account);
    const r = await rhAct("RhAccountsFacet", "rhSetHandle", [v], { label: `🪪 Handle @${v}` });
    forgetAccount(RH.account);
    rename.input.value = "";
    return r;
  }, { icon: "🪪", kind: "ghost", fn: "RhAccountsFacet.rhSetHandle", xp: 10, done: "Handle saved", float: () => `@${rename.input.value.trim() || "saved"}` });

  const linked = () => Boolean(NET.sendrh && SENDRH.me?.linked);
  const me$ = live(async () => {
    await rhNow();
    if (!rhJoined() && NET.sendrh) {
      // one Send ID, SendRH.com's (the owner, 2026-12-15): no Send ID of the game's own is made here
      return h(
        "div.stack",
        h("p", "Your Send ID is your SendRH.com account. Sign in there, or make one free, and you come straight back here with your @handle, Send ID and Send Power."),
        h("p.dim", "Anything you already played in this browser stays yours."),
        h("button.btn.btn-primary.verb-big", { type: "button", "data-step": "rh-join", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL),
      );
    }
    if (!rhJoined()) {
      return h(
        "div.stack",
        h("label.field", "Your @handle", join.input, join.says),
        h("label.pl-idoffice-check", adult, " I am 18 or older"),
        h("label.pl-idoffice-check", terms, " I accept the SendRH terms"),
        h("label.field", "Invite code (if you have one)", code),
        h("small.dim.pl-idoffice-relaynote", "⚡ About the relay: once you sign in (one signature, no gas), the game server sends your social taps (posts, reactions, follows) through rhRelay, so there's no wallet pop-up. It never moves SEND or ETH, it can never strike your account, and you can switch it off here any time: then every move is your own wallet's signature."),
        gate,
      );
    }
    const [a, c] = await Promise.all([rhAccountView(RH.account, true), view("RhAccountsViewFacet", "rhAccountsConfig")]);
    const stale = c.termsGate && a.termsVersion !== c.termsVersion;
    return h(
      "div.stack",
      h("div.pl-idoffice-idline", mySendNo() ? h("span.pl-idoffice-idnum.display", `#${mySendNo()}`) : null, h("div", h("b", nameFrom(a, RH.account)), h("small.dim", `${NET.sendrh ? (linked() ? "Your SendRH.com account" : "Not connected to SendRH.com yet") : Number(a.kind) === 2 ? "Email account" : "Wallet account"} · joined ${dateOf(a.createdAt)}`))),
      linked() ? h("p.dim", "Your @handle comes from SendRH.com: change it there, then sign in with SendRH.com again.") : h("label.field", a.handle ? "A new @handle" : "Pick your @handle", rename.input, rename.says),
      rewards([
        { icon: "📜", text: Number(a.flags) & 2 ? `Terms accepted (${decodeTerms(a.termsVersion) || "earlier version"})` : "Terms not accepted yet", kind: Number(a.flags) & 2 && !stale ? "green" : "gold" },
        { icon: "🔞", text: Number(a.flags) & 1 ? "18+ confirmed" : "18+ not confirmed", kind: Number(a.flags) & 1 ? "green" : "" },
        Number(a.flags) & 4 ? { icon: "💌", text: "Came in with an invite", kind: "ice" } : null,
        { icon: a.relayOptIn ? "⚡" : "✋", text: a.relayOptIn ? (Number(a.kind) === 2 ? "Relayed by the game server (an email account always is: the server is its way in)" : "The relay is on: the game server may send your social taps") : "The relay is off: every move is your own wallet's signature", kind: a.relayOptIn ? "green" : "" },
      ]),
    );
  });
  const relaySwitch = verb("Switch the relay", "rhSetRelayOptIn(on): a wallet account turns the game server's relay off (or back on). Always your own wallet's signature, never relayed. With it off, rhRelay refuses your account and every move opens a wallet pop-up; an email account can't turn it off (the server is its way in).", async () => {
    const a = await rhAccountView(RH.account, true);
    if (Number(a.kind) === 2) throw refuse("An email account is always relayed: the game server is its way in.");
    const r = await sendAs("RhAccountsFacet", "rhSetRelayOptIn", [!a.relayOptIn], { label: a.relayOptIn ? "✋ Relay off" : "⚡ Relay on" });
    RH.relayOff = a.relayOptIn ? RH.account : 0; // every move after this follows the switch (rh.js rhAct)
    forgetAccount(RH.account);
    me$.redraw();
    return r;
  }, { icon: "🔀", kind: "ghost", fn: "RhAccountsFacet.rhSetRelayOptIn", xp: 5, done: "Relay switched", float: (r) => ((r?.logs ?? []).find((l) => l?.name === "RhRelayOptIn")?.args?.on ? "⚡ relay on" : "✋ relay off"), floatKind: "info" });
  const termsV = verb("Accept the terms", "rhAcceptTerms(): stamps the current terms version on your account (the site's /api/gate/accept). Relayed when you're signed in.", () => rhAct("RhAccountsFacet", "rhAcceptTerms", [], { label: "📜 Accept the terms" }), { icon: "📜", kind: "ghost", fn: "RhAccountsFacet.rhAcceptTerms", xp: 5, done: "Terms accepted" });
  const acts = live(async () => {
    await rhNow();
    return h("div.station-actions", rhJoined() ? [linked() ? null : F.handle, termsV, relaySwitch] : NET.sendrh ? [] : [F.join]);
  });
  return station({
    icon: "🛎️",
    title: "The front desk",
    desc: NET.sendrh ? "Your Send ID is your SendRH.com account: one account on both, with your @handle and Send Power from there." : "Get your Send ID: numbered in joining order, never reused. Your @handle is one name whatever its capitals, and you can change it later.",
    children: [me$, acts],
  });
}
const decodeTerms = (b32) => reasonTag(b32) ?? (b32 && b32 !== ZERO32 ? String(b32).slice(0, 10) + "…" : "");

// --- your ticket -----------------------------------------------------------------------------------------
/** The ticket card for a Send ID (rhAccountTicket), drawn like an event ticket. */
export async function ticketCard(id, { mine = false } = {}) {
  const t = await view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(id)]);
  const words = await rhRead([t.avatar]).catch(() => new Map());
  const av = words.get(String(t.avatar).toLowerCase());
  const avatar = av && !av.deleted && (av.confirmed || mine) ? av.text : "🚀";
  const invited = Number(t.invitedBy) ? `@${t.invitedByHandle || `Send ID #${t.invitedBy}`}` : t.adminInvite ? "an admin code" : "nobody (open door)";
  return h(
    `div.pl-idoffice-ticket${t.shared ? ".is-shared" : ""}`,
    { "data-tip": `rhAccountTicket(${id}): the ticket card${t.shared ? ", shared by its owner" : ""}` },
    h("div.pl-idoffice-tstub", h("small", "SEND ID"), h("b.display", `#${t.sendId}`), h("span.pl-idoffice-tstar", { "aria-hidden": "true" }, "🎟️")),
    h(
      "div.pl-idoffice-tbody",
      h("div.pl-idoffice-thead", h("span.pl-idoffice-tav", { "aria-hidden": "true" }, avatar), h("div", h("b.pl-idoffice-thandle", t.handle ? `@${t.handle}` : `Send ID #${t.sendId}`), h("small.dim", "Admit one · Send Town"))),
      h(
        "dl.pl-idoffice-tfacts",
        h("dt", "Joined"), h("dd", dateOf(t.joinedAt)),
        h("dt", "Invited by"), h("dd", invited),
        h("dt", "Codes"), h("dd", Number(t.codesTotal) ? `${Number(t.codesLeft)} of ${Number(t.codesTotal)} unused${Number(t.slotsLeft) ? ` · ${Number(t.slotsLeft)} to make` : ""}` : `${Number(t.slotsLeft)} to make`),
        h("dt", "Shared"), h("dd", t.shared ? `yes, since ${dateOf(t.sharedAt)}` : "not yet"),
      ),
    ),
  );
}
function ticketStation(F) {
  const card = live(async () => {
    await rhNow();
    if (!rhJoined()) return h("div.pl-idoffice-ticket.is-blank", h("div.pl-idoffice-tstub", h("small", "SEND ID"), h("b.display", "#?")), h("div.pl-idoffice-tbody", h("p.dim", "Your ticket prints the moment you join: Send ID, @handle, avatar, who invited you, and your codes.")));
    const c = await ticketCard(RH.account, { mine: true });
    const shared = c.classList.contains("is-shared");
    const label = F.share?.querySelector(".verb-label");
    if (label) label.textContent = shared ? "Make it private" : "Share my ticket";
    return c;
  });
  F.share = verb("Share my ticket", "rhShareTicket(true/false): makes your ticket public, or private again. On a public chain the data is readable anyway; the flag is your consent, and the game shows your ticket to others only while it's on. Relayed when you're signed in.", async () => {
    if (!rhJoined()) throw refuse("Join first: your ticket prints when you get a Send ID.");
    const t = await view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(RH.account)]);
    card.classList.add("pl-idoffice-pending");
    try {
      return await rhAct("RhAccountsFacet", "rhShareTicket", [!t.shared], { label: t.shared ? "🔒 Ticket private" : "📣 Share ticket" });
    } finally {
      card.classList.remove("pl-idoffice-pending");
    }
  }, { icon: "📣", kind: "primary", fn: "RhAccountsFacet.rhShareTicket", xp: 8, sound: "magic", done: "Ticket switched", after: (r, b) => burst(b, { kind: "stars", count: 18 }) });
  const copy = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Copies a line to share your ticket: your Send ID and @handle", onclick: async () => {
    if (!rhJoined()) return toast("Join first: then there's a ticket to share.", { kind: "gold" });
    const a = await rhAccountView(RH.account);
    copyText(`I just got my ticket to Send Town! 🎟️🚀 Send ID #${RH.account}${a?.handle ? ` (@${a.handle})` : ""}`, "Share line copied");
  } }, "📋 Copy a share line");
  // anyone's ticket, but only while its owner shares it
  const who = h("input", { type: "text", placeholder: "@handle or Send ID", autocomplete: "off", "aria-label": "Whose ticket", "data-tip": "A @handle or a Send ID" });
  const other = h("div.pl-idoffice-other");
  const look = verb("Look up a ticket", "rhAccountByHandle / rhAccountTicket: shows a member's ticket if they shared it (the game honors the share switch)", async () => {
    const id = await resolveAccount(who.value);
    if (!id) throw refuse("Nobody goes by that.");
    const t = await view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(id)]);
    clear(other, t.shared ? await ticketCard(id) : h("p.dim", `🔒 ${await rhName(id)} hasn't shared their ticket.`));
    return t;
  }, { icon: "🔎", kind: "ghost", fn: ["RhAccountsViewFacet.rhAccountByHandle", "RhAccountsViewFacet.rhAccountTicket"], done: "Ticket desk answered" });
  return station({
    icon: "🎟️",
    title: "Your ticket",
    desc: "Your ticket to Send: Send ID, @handle, avatar, who invited you and your codes. Nothing shows to others until you share it.",
    children: [card, h("div.row", copy), h("div.row", h("label.field", { style: { flex: 1 } }, "Someone else's ticket", who)), other],
    actions: [F.share, look],
  });
}

// --- SendRH.com: connect the account you already have ------------------------------------------------
function sendrhStation(cleanups) {
  const body = h("div.stack");
  const draw = () =>
    clear(
      body,
      canConnect()
        ? connectCard({ back: "idoffice" })
        : h("p.dim", "Sign in with SendRH.com from the title to get your Send ID: one account on both."),
    );
  draw();
  followRh(body, cleanups);
  body.redraw = draw;
  return station({ icon: "🔗", title: "SendRH.com", desc: "Your Send ID is your SendRH.com account. Connect it here: your @handle, Send ID and Send Power come across (kept up to date while you play), and everything you have here stays yours.", children: [body] });
}

// --- the photo booth: avatar, bio, X, Instagram ----------------------------------------------------
const PROFILE_FIELDS = [
  { k: "avatar", label: "Avatar emoji", max: 8, tip: "Your avatar: an emoji (at most 8 characters)" },
  { k: "bio", label: "Bio", max: 200, tip: "Up to 200 characters", area: true },
  { k: "twitter", label: "X handle", max: 30, tip: "Your X handle (letters, numbers, _ and . only)", prefix: "@" },
  { k: "instagram", label: "Instagram handle", max: 30, tip: "Your Instagram handle (letters, numbers, _ and . only)", prefix: "@" },
];
function photoBooth(F) {
  const inputs = {};
  for (const f of PROFILE_FIELDS) {
    inputs[f.k] = h(f.area ? "textarea" : "input", { type: f.area ? null : "text", maxlength: f.max, rows: f.area ? 3 : null, autocomplete: "off", "aria-label": f.label, "data-tip": f.tip, placeholder: f.prefix ? "handle" : f.k === "avatar" ? "🚀" : "Say who you are" });
    inputs[f.k].addEventListener("input", () => {
      inputs[f.k].dataset.dirty = "1";
      drawPreview();
    });
  }
  const count = h("small.dim.pl-idoffice-count");
  inputs.bio.addEventListener("input", () => clear(count, `${inputs.bio.value.length} / 200`));
  const preview = h("div.pl-idoffice-pcard");
  let words = {};
  let handle = "";
  // the profile picture: what the account has (its hash and what the server says of it), and a new pick or a removal
  const pic = { hash: ZERO32, info: null, next: null, remove: false };
  const picNote = h("small.dim.pl-idoffice-picnote", { "aria-live": "polite" });
  const fileIn = h("input.pl-idoffice-file", { type: "file", accept: PICTURE_ACCEPT, hidden: true, "aria-label": "Pick a profile picture", tabindex: "-1" });
  const removePic = h("button.btn.btn-ghost.btn-sm", { type: "button", hidden: true, "data-tip": "Takes your profile picture off when you save (your avatar emoji shows instead)", onclick: () => {
    dropPrepared(pic.next);
    pic.next = null;
    pic.remove = true;
    drawPreview();
  } }, "Remove picture");
  const pickPic = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "A PNG, JPEG, WebP or GIF: its center square becomes your profile picture. The game server redraws it from its pixels alone (no location or camera data survives) and keeps it encrypted; others see it once the owner approves it", onclick: () => fileIn.click() }, "🖼️ Choose a picture");
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0];
    fileIn.value = "";
    if (!f) return;
    try {
      const next = await preparePicture(f, "avatar");
      dropPrepared(pic.next);
      pic.next = next;
      pic.remove = false;
      drawPreview();
    } catch (e) {
      toast(`⛔ ${e.message ?? e}`, { kind: "bad", ms: 5200 });
    }
  });
  /** What stands in the round frame: a new pick, the saved picture (theirs to see even while it waits), or the emoji. */
  const picSrc = () => (pic.next ? pic.next.url : !pic.remove && pic.info?.url ? pic.info.url : null);
  function drawPicNote() {
    removePic.hidden = !(pic.next || (!pic.remove && pic.hash !== ZERO32));
    const st = pic.info?.status;
    clear(
      picNote,
      pic.next
        ? "New picture: it goes up when you save, and others see it once the owner approves it."
        : pic.remove
          ? "Your picture comes off when you save."
          : pic.hash === ZERO32
            ? "No profile picture: your avatar emoji shows."
            : st === "pending"
              ? h("span.chip.gold", { "data-tip": "The owner looks at every picture before anyone else sees it" }, "⏳ Waiting for review: only you see it so far")
              : st === "approved"
                ? h("span.chip.green", "✅ Approved: everyone sees it")
                : st === "rejected"
                  ? h("span.chip.red", `🧹 Not approved${pic.info.reason ? ` (${pic.info.reason})` : ""}: pick another`)
                  : st
                    ? h("span.chip", "🖼️ That picture was removed: pick another")
                    : "Your profile's picture comes from elsewhere (SendRH.com): it stays as it is unless you choose one here.",
    );
    // signed in with SendRH.com and sharing its picture: that one is shown everywhere (sendrh/face.js)
    if (myRhPicture()) picNote.append(" ", h("small.dim", "While your SendRH.com account is connected, its profile picture shows instead."));
  }
  function drawPreview() {
    const v = (k) => inputs[k].value.trim();
    const src = picSrc();
    drawPicNote();
    clear(
      preview,
      h("div.pl-idoffice-pbanner", { "aria-hidden": "true" }),
      h(`div.pl-idoffice-pav${src ? ".has-pic" : ""}`, { "aria-hidden": "true" }, src ? h("img", { src, alt: "" }) : v("avatar") || "🚀"),
      h("b.pl-idoffice-pname", handle || "you"),
      h("p.pl-idoffice-pbio", v("bio") || h("span.dim", "No bio yet.")),
      h(
        "div.row",
        v("twitter") ? h("span.chip", { "data-tip": "Your X handle, as it will be stored" }, `𝕏 @${v("twitter").replace(/^@/, "")}`) : null,
        v("instagram") ? h("span.chip", { "data-tip": "Your Instagram handle, as it will be stored" }, `📸 @${v("instagram").replace(/^@/, "")}`) : null,
        ...PROFILE_FIELDS.filter((f) => words[f.k]?.pending).map((f) => h("span.chip.gold", { "data-tip": "Your words are stored; they show to others once the chain confirms their hash" }, `⏳ ${f.label} pending`)),
      ),
    );
  }
  const load = live(async () => {
    await rhNow();
    if (!rhJoined()) return h("p.dim", "Join first, then dress your profile: an avatar, a bio and your socials.");
    const [a, prof] = await Promise.all([rhAccountView(RH.account), view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(RH.account)])]);
    handle = nameFrom(a, RH.account);
    const p = prof[0];
    const got = await rhRead(PROFILE_FIELDS.map((f) => p[f.k]).filter((x) => x !== ZERO32)).catch(() => new Map());
    pic.hash = String(p.avatarImg ?? ZERO32).toLowerCase();
    pic.info = pic.hash !== ZERO32 ? ((await pictureInfo([pic.hash], { fresh: true }).catch(() => new Map())).get(pic.hash) ?? null) : null;
    if (pic.info && (pic.info.use !== "avatar" || Number(pic.info.author) !== RH.account)) pic.info = null; // never someone else's upload under its hash
    words = {};
    for (const f of PROFILE_FIELDS) {
      const w = got.get(String(p[f.k]).toLowerCase());
      words[f.k] = w && !w.deleted ? { text: w.text, pending: !w.confirmed } : p[f.k] !== ZERO32 ? { text: null } : { text: "" };
      if (!inputs[f.k].dataset.dirty) inputs[f.k].value = words[f.k].text ?? "";
    }
    clear(count, `${inputs.bio.value.length} / 200`);
    drawPreview();
    return h("small.dim", { "data-tip": "rhAccountProfile: the chain holds each field's salted hash, and your picture's hash; the game server holds the words and the picture" }, "Your profile picture is the game's own upload, shown to others once the owner approves it. The banner and wall background keep what your account has.");
  });
  F.save = verb("Save my profile", "rhWrite stores each changed field's words with the game server and returns its salted hash; rhSetProfile puts the hashes on-chain (relayed when you're signed in). A cleared field becomes a zero hash. Pays customize 30 once a day.", async () => {
    if (!rhJoined()) throw refuse("Join first: the profile belongs to a Send ID.");
    if (!rhSignedIn()) throw refuse("Sign in to SendRH first (one signature, no gas): the game server keeps your words and needs to know they're yours.");
    const prof = await view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(RH.account)]);
    const p = prof[0];
    const next = { avatar: p.avatar, bio: p.bio, twitter: p.twitter, instagram: p.instagram, avatarImg: p.avatarImg, headerImg: p.headerImg, bgImg: p.bgImg };
    let changed = 0;
    for (const f of PROFILE_FIELDS) {
      if (!inputs[f.k].dataset.dirty) continue;
      const v = inputs[f.k].value.trim();
      if (v === (words[f.k]?.text ?? "")) continue;
      next[f.k] = v ? (await rhWrite(f.k, v)).hash : ZERO32;
      changed++;
    }
    // the picture goes up first; its hash is what the profile holds (the old one is deleted when this one lands)
    let up = null;
    if (pic.next) {
      if (!pic.next.hash) pic.next.hash = (up = await uploadPicture(pic.next)).hash;
      next.avatarImg = pic.next.hash;
      changed++;
    } else if (pic.remove && String(p.avatarImg).toLowerCase() !== ZERO32) {
      next.avatarImg = ZERO32;
      changed++;
    }
    if (!changed) throw refuse("Nothing changed: edit a field or choose a picture first.");
    preview.classList.add("pl-idoffice-pending");
    try {
      const r = await rhAct("RhAccountsProfileFacet", "rhSetProfile", [next], { label: "🪞 Save profile" });
      for (const f of PROFILE_FIELDS) delete inputs[f.k].dataset.dirty;
      if (pic.next || pic.remove) {
        dropPrepared(pic.next);
        pic.next = null;
        pic.remove = false;
        load.redraw?.();
      }
      if (up?.status === "pending") toast("🖼️ Your picture is with the owner for review: until it's approved, only you see it.", { kind: "gold", ms: 5200 });
      return r;
    } finally {
      preview.classList.remove("pl-idoffice-pending");
    }
  }, { icon: "🪞", kind: "primary", fn: "RhAccountsProfileFacet.rhSetProfile", xp: 12, sound: "magic", fx: "sparks", done: "Profile saved" });
  return station({
    icon: "📸",
    title: "The photo booth",
    desc: "Your profile, like any social profile: an avatar, a bio, your X and Instagram. The words live with the game server; the chain keeps their salted hashes, so a moderator can truly delete them.",
    children: [
      h("div.pl-idoffice-booth", h("div.stack.pl-idoffice-boothside", preview, h("div.pl-idoffice-picfield", h("b", "Profile picture"), pickPic, removePic, picNote, fileIn)), h("div.stack", h("label.field", "Avatar emoji", inputs.avatar), presets(inputs.avatar, [["🚀", "🚀"], ["💎", "💎"], ["🐸", "🐸"], ["🔥", "🔥"], ["👑", "👑"], ["🐳", "🐳"]]), h("label.field", "Bio", inputs.bio, count), h("label.field", { "data-more": "" }, "X", inputs.twitter), h("label.field", { "data-more": "" }, "Instagram", inputs.instagram))),
      load,
    ],
    actions: [F.save],
  });
}

// --- the paint shop: Wall Style ----------------------------------------------------------------------
const SET = 1 << 24;
const toColour = (hex, on) => (on ? (SET | parseInt(String(hex).slice(1), 16)) >>> 0 : 0);
const fromColour = (v) => "#" + (Number(v) & 0xffffff).toString(16).padStart(6, "0");
function paintShop() {
  // (the wheel and a hex field: colorpick.js)
  const accent = colorInput({ value: "#c6f000", label: "Accent color", tip: "Your wall's accent: links, buttons and highlights", className: "pl-idoffice-colour" });
  const bg = colorInput({ value: "#0c0e09", label: "Wall background color", tip: "Your wall's background", className: "pl-idoffice-colour" });
  const useA = h("input", { type: "checkbox", checked: true, "aria-label": "Use an accent", "data-tip": "Off: no accent (the site's default)" });
  const useB = h("input", { type: "checkbox", checked: true, "aria-label": "Use a background", "data-tip": "Off: no background (the site's default)" });
  const wall = h("div.pl-idoffice-wall");
  const verdict = h("div.pl-idoffice-verdict", { "aria-live": "polite" });
  let seq = 0;
  const check = debounce(async () => {
    const mine = ++seq;
    const a = toColour(accent.value, useA.checked);
    const b = toColour(bg.value, useB.checked);
    wall.style.setProperty("--wall-bg", useB.checked ? bg.value : "#050604");
    wall.style.setProperty("--wall-accent", useA.checked ? accent.value : "#c6f000");
    try {
      const [bgOk, acOk] = await quietly(() => view("RhAccountsProfileFacet", "rhWallStyleCheck", [a, b]))();
      if (mine !== seq) return;
      clear(
        verdict,
        h(`span.chip.${bgOk ? "green" : "red"}`, { "data-tip": "The wall's text #f2f6ec needs 7:1 against the background, and the dim text #b6beac 4.5:1 (the site's rule, checked on-chain)" }, bgOk ? "✅ Background is readable" : "⛔ Background too light for the text"),
        h(`span.chip.${acOk ? "green" : "red"}`, { "data-tip": "The accent needs 4.49:1 against the background and both card surfaces" }, acOk ? "✅ Accent stands out" : "⛔ Accent too dark to read"),
      );
    } catch (e) {
      if (mine === seq) clear(verdict, h("span.chip.red", e instanceof TxError ? e.decoded.text : "Couldn't check"));
    }
  }, 200);
  for (const el of [accent, bg, useA, useB]) el.addEventListener("input", check);
  clear(wall, h("div.pl-idoffice-wallcard", h("b.pl-idoffice-wallname", "@you"), h("p", "gm Send Town 🚀 this is how my wall reads."), h("span.pl-idoffice-wallbtn", "Follow")));
  const cur = live(async () => {
    await rhNow();
    if (!rhJoined()) return h("small.dim", "Join first, then paint your wall.");
    const prof = await view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(RH.account)]);
    const st = prof[1];
    if (!cur.dataset.loaded) {
      cur.dataset.loaded = "1";
      useA.checked = Number(st.accent) !== 0;
      useB.checked = Number(st.wallBg) !== 0;
      if (Number(st.accent)) accent.value = fromColour(st.accent);
      if (Number(st.wallBg)) bg.value = fromColour(st.wallBg);
      check();
    }
    return h("small.dim", { "data-tip": "rhAccountProfile(...).style: your saved colors" }, `Saved: accent ${Number(st.accent) ? fromColour(st.accent) : "none"}, background ${Number(st.wallBg) ? fromColour(st.wallBg) : "none"}.`);
  });
  check();
  return station({
    icon: "🎨",
    title: "The paint shop",
    desc: "Your wall's colors. The chain itself refuses a background the wall's text can't be read on, or an accent that disappears (the site's readability rule, in exact on-chain arithmetic).",
    children: [
      wall,
      h("div.row", h("label.field", "Accent", h("span.row", accent, h("label.pl-idoffice-check", useA, " use"))), h("label.field", "Background", h("span.row", bg, h("label.pl-idoffice-check", useB, " use")))),
      presets(bg, [["Ink", "#050604"], ["Night", "#0b1430"], ["Forest", "#0d2414"], ["Plum", "#24102e"]]),
      verdict,
      cur,
    ],
    actions: [
      verb("Check the colors", "rhWallStyleCheck(accent, wallBg): asks the chain whether these colors pass the readability rule. A free read.", async () => {
        const r = await view("RhAccountsProfileFacet", "rhWallStyleCheck", [toColour(accent.value, useA.checked), toColour(bg.value, useB.checked)]);
        check();
        return r;
      }, { icon: "🔍", kind: "ghost", fn: "RhAccountsProfileFacet.rhWallStyleCheck", done: "Checked on-chain" }),
      verb("Paint my wall", "rhSetWallStyle(accent, wallBg): saves your colors (0 = none). The chain refuses unreadable ones. Relayed when you're signed in; refused while read-only. Pays customize 30 once a day.", () => {
        if (!rhJoined()) throw refuse("Join first: the wall belongs to a Send ID.");
        return rhAct("RhAccountsProfileFacet", "rhSetWallStyle", [toColour(accent.value, useA.checked), toColour(bg.value, useB.checked)], { label: "🎨 Wall Style" });
      }, { icon: "🎨", kind: "primary", fn: "RhAccountsProfileFacet.rhSetWallStyle", xp: 10, sound: "magic", fx: "sparks", done: "Wall painted" }),
    ],
  });
}

// --- the key rack: wallets ---------------------------------------------------------------------------
function keyRack(F) {
  const addr = h("input", { type: "text", placeholder: "0x… another wallet of yours", autocomplete: "off", spellcheck: "false", "aria-label": "Wallet to link", "data-tip": "The address of another wallet you own" });
  const target = h("input", { type: "text", placeholder: "@handle or Send ID", autocomplete: "off", "aria-label": "Account to join", "data-tip": "The Send ID (or @handle) this wallet should join" });
  const paste = h("textarea", { rows: 2, placeholder: "SendRH-consent:…", "aria-label": "Paste a consent slip", "data-tip": "A consent slip signed by your other wallet, copied from its browser" });
  const slipOut = h("div.pl-idoffice-slip");
  const spareRow = h("div.presets");
  if (SPARES().length) {
    SPARES().forEach((w, i) =>
      spareRow.append(chipBtn(`Spare wallet ${i + 1}`, `A practice wallet the server signs for (${short(w)}): stands in for a second wallet of yours`, () => {
        addr.value = w;
        addr.dispatchEvent(new Event("input", { bubbles: true }));
      })),
    );
  }

  const rack = live(async () => {
    await rhNow();
    const [mine, offer, nonce, t] = await Promise.all([view("RhAccountsViewFacet", "rhAccountOf", [me()]), view("RhAccountsViewFacet", "rhLinkOfferOf", [me()]), view("RhAccountsViewFacet", "rhConsentNonce", [me()]), now()]);
    const parts = [];
    if (Number(offer[0]) && Number(offer[1]) >= t && !Number(mine)) {
      parts.push(h("div.pl-idoffice-offer", h("b", `📨 ${await rhName(offer[0])} offered to link this wallet`), countdown(Number(offer[1]), { prefix: "Offer stands", ready: "Offer expired", tip: "rhLinkOfferOf(this wallet): an offer stands ten minutes", onReady: () => rack.redraw() })));
    }
    if (rhJoined()) {
      const [a, wallets] = await Promise.all([rhAccountView(RH.account, true), view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)])]);
      const can = await Promise.all(wallets.map((w) => view("RhAccountsViewFacet", "rhCanVouch", [w])));
      const rows = [...wallets].map((w, i) => {
        const primary = sameAddr(w, a.primary);
        return h(
          `div.pl-idoffice-key${primary ? ".is-primary" : ""}`,
          h("span.pl-idoffice-keyicon", { "aria-hidden": "true" }, primary ? "🗝️" : "🔑"),
          h("div.pl-idoffice-keyt", h("b.mono", walletLabel(w) === short(w) ? short(w) : `${walletLabel(w)} · ${short(w)}`), h("small.dim", `linked ${dateOf(a.linkedAt[i])}`)),
          primary ? h("span.chip.gold", { "data-tip": "The primary wallet stands in for the site's two-factor wallet: it can't be unlinked, and only it chooses another primary" }, "Primary") : null,
          can[i] ? h("span.chip.green", { "data-tip": "rhCanVouch: this wallet may link and unlink others (the founding wallet, or linked a day ago or more)" }, "Can vouch") : countdown(Number(a.linkedAt[i]) + 86400, { prefix: "Vouches in", ready: "Can vouch", tip: "A wallet linked less than a day ago can't vouch for changes yet (walletTooNew)" }),
          primary ? null : verb("Make primary", `rhSetPrimary(${short(w)}): makes this wallet the primary. Sent by the current primary wallet${NET.testnet ? " (switch your wallet to it)" : ""}.`, () => setPrimary(a, w), { icon: "🗝️", kind: "ghost", fn: "RhAccountsLinkFacet.rhSetPrimary", xp: 5, done: "Primary wallet changed" }),
          primary ? null : verb("Unlink", `rhUnlinkWallet(${short(w)}): takes this wallet out of your account. Sent by one of your wallets that may vouch; never the last or the primary wallet.`, () => unlink(a, w), { icon: "✂️", kind: "danger", fn: "RhAccountsLinkFacet.rhUnlinkWallet", xp: 5, done: "Wallet unlinked" }),
        );
      });
      parts.push(h("div.pl-idoffice-keys", rows, h("small.dim", { "data-tip": "rhAccountWallets: in the order they were linked" }, `${wallets.length} of 5 wallets`)));
      const waiting = slips().filter((x) => Number(x.account) === RH.account && Number(x.deadline) > t);
      if (waiting.length) parts.push(h("div.stack", h("b", "✍️ Consent slips waiting"), waiting.map((x) => h("div.row", h("span.mono", short(x.wallet)), countdown(Number(x.deadline), { prefix: "valid", ready: "expired" }), verb("Link it", "rhLinkWallet(consent): links that wallet with its signed consent. Sent by one of your wallets that may vouch.", () => linkSlip(x), { icon: "🔗", kind: "ghost", fn: "RhAccountsLinkFacet.rhLinkWallet", xp: 15, done: "Wallet linked", fx: "sparks" })))));
    } else if (!Number(mine)) {
      parts.push(h("p.dim", "This wallet isn't in any account. Join at the front desk, or have one of your accounts take it: they offer, you accept here; or you sign a consent slip for them."));
    }
    parts.push(h("small.dim", { "data-tip": "rhConsentNonce(this wallet): consents signed at an older nonce are void" }, `This wallet's consent nonce: ${nonce}`));
    return h("div.stack", parts);
  });

  async function setPrimary(a, w) {
    // on the practice chain the server signs for every built-in wallet, so the primary itself sends it
    const from = !NET.testnet && !sameAddr(a.primary, me()) && C.accounts.some((x) => sameAddr(x, a.primary)) ? a.primary : me();
    if (NET.testnet && !sameAddr(a.primary, me())) throw refuse(`Only the primary wallet (${short(a.primary)}) may choose another: switch your wallet to it.`);
    const r = await sendAs("RhAccountsLinkFacet", "rhSetPrimary", [w], { from, label: `🗝️ ${short(w)} is primary` });
    forgetAccount(a.id);
    return r;
  }
  async function unlink(a, w) {
    const r = await rhAct("RhAccountsLinkFacet", "rhUnlinkWallet", [w], { label: `✂️ Unlink ${short(w)}` });
    forgetAccount(a.id);
    return r;
  }
  async function linkSlip(x) {
    const r = await rhAct("RhAccountsLinkFacet", "rhLinkWallet", [{ wallet: x.wallet, deadline: BigInt(x.deadline), signature: x.signature }], { label: `🔗 Link ${short(x.wallet)}` });
    dropSlip(x);
    forgetAccount(RH.account);
    return r;
  }

  const offerV = verb("Offer a link (10 min)", "rhLinkOffer(wallet): your account offers to take that wallet; the wallet accepts within ten minutes with rhLinkAccept (for a wallet that can't sign typed data). Sent by one of your wallets that may vouch.", async () => {
    if (!rhJoined()) throw refuse("Join first: an account offers, a wallet accepts.");
    if (!isAddr(addr.value)) throw refuse("Paste the other wallet's address (0x…).");
    if (RH.session.kind === "email") throw refuse("An email account offers through the email desk below (the game server sends it).");
    const w = getAddress(addr.value.trim());
    return rhAct("RhAccountsLinkFacet", "rhLinkOffer", [w], { label: `📨 Offer ${short(w)}` });
  }, { icon: "📨", kind: "ghost", fn: "RhAccountsLinkFacet.rhLinkOffer", xp: 8, done: "Offer made: it stands ten minutes" });
  const spareAccept = SPARES().length
    ? verb("The spare wallet accepts", "rhLinkAccept(account), sent by the spare practice wallet: it joins your account while your offer stands", async () => {
        if (!isAddr(addr.value) || !isSpare(addr.value)) throw refuse("Pick a spare wallet and offer it first.");
        const w = getAddress(addr.value.trim());
        const r = await sendAs("RhAccountsLinkFacet", "rhLinkAccept", [BigInt(RH.account)], { from: w, label: `🔑 ${walletLabel(w)} accepts` });
        forgetAccount(RH.account);
        return r;
      }, { icon: "🤝", kind: "ghost", fn: "RhAccountsLinkFacet.rhLinkAccept", xp: 10, done: "Wallet linked", fx: "sparks" })
    : null;
  F.accept = verb("Accept the offer", "rhLinkAccept(account): this wallet joins the account that offered, while the offer stands (ten minutes). Sent by this wallet.", async () => {
    const offer = await view("RhAccountsViewFacet", "rhLinkOfferOf", [me()]);
    if (!Number(offer[0])) throw refuse("No account has offered to link this wallet. Ask it to offer from its own wallet first.");
    const r = await rhAct("RhAccountsLinkFacet", "rhLinkAccept", [offer[0]], { label: `🤝 Join ${await rhName(offer[0])}` });
    await rhNow(true);
    return r;
  }, { icon: "🤝", kind: "primary", fn: ["RhAccountsLinkFacet.rhLinkAccept", "RhAccountsViewFacet.rhLinkOfferOf"], xp: 15, done: "This wallet joined the account", fx: "sparks" });
  const signSlip = verb("Sign a consent slip", "Signs EIP-712 RhLink(account, this wallet, nonce, deadline) in your wallet (no gas): your consent for that account to link this wallet within an hour. The slip is kept in this browser and shown to copy. Checked against the chain's rhLinkDigest first.", async () => {
    const id = await resolveAccount(target.value);
    if (!id) throw refuse("Name the account this wallet should join: @handle or Send ID.");
    if (Number(await view("RhAccountsViewFacet", "rhAccountOf", [me()]))) throw refuse("This wallet already belongs to an account: unlink it there first.");
    const msg = await linkMessage(id, me());
    const signature = await walletSignTyped(me(), LINK_TYPES, "RhLink", msg);
    const slip = { account: Number(msg.account), wallet: msg.wallet, nonce: msg.nonce.toString(), deadline: Number(msg.deadline), signature };
    keepSlip(slip);
    clear(slipOut, h("p.dim", `Slip for ${await rhName(id)}: switch your wallet to one of that account's wallets and come back (this browser keeps the slip), or copy it to another browser.`), h("textarea.mono", { rows: 3, readonly: true, "aria-label": "Your consent slip", "data-tip": "Your signed consent: whoever holds it can link this wallet to that account until it expires" }, slipText(slip)), chipBtn("📋 Copy the slip", "Copies the consent slip", () => copyText(slipText(slip), "Consent slip copied")));
    return slip;
  }, { icon: "✍️", kind: "ghost", fn: ["RhAccountsViewFacet.rhLinkDigest", "RhAccountsViewFacet.rhConsentNonce"], xp: 5, done: "Consent signed (no gas)" });
  const linkPasted = verb("Link the pasted slip", "rhLinkWallet(consent): links the wallet that signed the slip to your account. Sent by one of your wallets that may vouch (never relayed).", async () => {
    if (!rhJoined()) throw refuse("Join first: only an account can take a wallet.");
    const x = parseSlip(paste.value);
    if (Number(x.account) !== RH.account) throw refuse(`That slip is for ${await rhName(x.account)}, not you.`);
    keepSlip(x);
    const r = await linkSlip(x);
    paste.value = "";
    return r;
  }, { icon: "🔗", kind: "ghost", fn: "RhAccountsLinkFacet.rhLinkWallet", xp: 15, done: "Wallet linked", fx: "sparks" });
  const cancelV = verb("Void my consents", "rhCancelConsents(): bumps this wallet's consent nonce, so every consent it signed and nobody used yet is void. Sent by this wallet.", () => sendAs("RhAccountsLinkFacet", "rhCancelConsents", [], { label: "🧯 Void consents" }), { icon: "🧯", kind: "ghost", fn: "RhAccountsLinkFacet.rhCancelConsents", xp: 5, done: "Every unused consent of this wallet is void" });
  return station({
    icon: "🗝️",
    title: "The key rack",
    desc: "Up to five wallets per Send ID. Linking takes both sides: the new wallet's consent (a signed slip, or accepting an offer) and one of your wallets that may vouch. The primary wallet can't be unlinked.",
    wide: true,
    children: [
      rack,
      h("div.pl-idoffice-cols",
        h("div.stack", h("b", "Add a wallet"), h("label.field", "Its address", addr), spareRow, h("label.field", "…or paste its consent slip", paste)),
        h("div.stack", h("b", "This wallet joins an account"), h("label.field", "Which account", target), slipOut),
      ),
    ],
    actions: [F.accept, offerV, spareAccept, linkPasted, signSlip, cancelV],
  });
}

// --- the code press: invite codes ------------------------------------------------------------------
function codePress(F) {
  const n = h("input", { type: "number", min: 1, max: 10, step: 1, value: 3, "aria-label": "How many codes", "data-tip": "How many of your codes to make (each account has ten)" });
  const check = h("input", { type: "text", placeholder: "an invite code", autocomplete: "off", spellcheck: "false", "aria-label": "Invite code to check", "data-tip": "Any invite code: dashes and case don't matter" });
  const checkOut = h("div");
  const list = live(async () => {
    await rhNow();
    if (!rhJoined()) return h("p.dim", "Members hand out invite codes: ten each. Join first, then press yours here.");
    const t = await view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(RH.account)]);
    const known = myCodes();
    const used = await rhNames(t.codes.map((c) => c.usedBy));
    return h(
      "div.stack",
      h("div.row", stat({ label: "Unused", value: `${Number(t.codesLeft)}`, unit: `of ${Number(t.codesTotal)}`, icon: "💌", tip: "rhAccountTicket: codes you registered that nobody has used yet" }), stat({ label: "Still to make", value: `${Number(t.slotsLeft)}`, unit: "of 10", icon: "🖨️", tip: "rhAccountTicket: of your ten, the codes you haven't registered yet" })),
      t.codes.length
        ? h(
            "div.pl-idoffice-codes",
            t.codes.map((c) => {
              const code = known[String(c.code).toLowerCase()];
              const spent = Number(c.usedBy);
              return h(
                `div.pl-idoffice-code${spent ? ".is-used" : ""}`,
                h("span.mono", code ? prettyCode(code) : `key ${short(c.code)}`),
                spent ? h("small.dim", `used by ${used.get(Number(c.usedBy))} · ${dateOf(c.usedAt)}`) : h("small.dim", code ? "unused: hand it to a friend" : "unused · its words are in the browser that made it"),
                code && !spent ? chipBtn("📋", "Copies this invite code", () => copyText(prettyCode(code), "Invite code copied")) : null,
              );
            }),
          )
        : h("p.dim", "No codes yet. Press some: each is 24 random letters, and only its key's address goes on-chain."),
    );
  });
  F.make = verb("Press new codes", "Makes long random codes (24 letters, about 117 bits: an 8-letter code is guessable offline from its public key address), keeps them in this browser, then rhInviteAdd(keys) registers each code key's address. The chain never sees a code. Relayed when you're signed in.", async () => {
    if (!rhJoined()) throw refuse("Join first: codes belong to a member.");
    const t = await view("RhAccountsViewFacet", "rhAccountTicket", [BigInt(RH.account)]);
    if (!Number(t.slotsLeft)) throw refuse("You've made all ten of your codes.");
    const k = Math.max(1, Math.min(Number(n.value) || 1, Number(t.slotsLeft)));
    const codes = Array.from({ length: k }, () => newCode());
    if (!keepCodes(codes)) throw refuse("This browser won't let the page keep your codes (private window?), so they'd be lost: allow site storage and try again.");
    return rhAct("RhAccountsFacet", "rhInviteAdd", [codes.map((c) => codeKey(c).address)], { label: `💌 ${k} invite code${k === 1 ? "" : "s"}` });
  }, { icon: "💌", kind: "primary", fn: "RhAccountsFacet.rhInviteAdd", xp: 10, sound: "coins", fx: "hearts", done: "Codes pressed: copy one to a friend" });
  const checkV = verb("Check a code", "rhInviteCode(key): derives the code's key address and asks the chain whether it exists, whose it is and whether it's spent. The code itself never leaves this page.", async () => {
    const c = normCode(check.value);
    if (c.length < 4) throw refuse("Type an invite code first.");
    const info = await view("RhAccountsViewFacet", "rhInviteCode", [codeKey(c).address]);
    clear(checkOut, !info.exists ? h("p.bad", "❌ No such code.") : Number(info.usedBy) ? h("p.gold", `🎉 Spent: ${await rhName(info.usedBy)} joined with it on ${dateOf(info.usedAt)}.`) : h("p.good", `✅ Good to use: ${info.admin ? "one of the owner's admin codes" : `from ${await rhName(info.owner)}`}.`));
    return info;
  }, { icon: "🔍", kind: "ghost", fn: "RhAccountsViewFacet.rhInviteCode", done: "Code checked" });
  return station({
    icon: "💌",
    title: "The code press",
    desc: "Every member may register ten invite codes. A code is single-use, records who invited whom (it pays nothing), and only its key's address goes on-chain.",
    children: [list, h("div.row", h("label.field", "How many", n)), h("label.field", "Check any code", check), checkOut],
    actions: [F.make, checkV],
  });
}

// --- the directory ------------------------------------------------------------------------------------
/** A member's public card: avatar, @handle, Send ID, bio, standing (the profile mental model). */
export async function memberCard(id, ctx) {
  const [a, prof, active, held] = await Promise.all([rhAccountView(id, true), view("RhAccountsViewFacet", "rhAccountProfile", [BigInt(id)]), view("RhAccountsViewFacet", "rhIsActive", [BigInt(id)]), view("RhAccountsViewFacet", "rhSendHeld", [BigInt(id)]).catch(() => null)]);
  const p = prof[0];
  const w = await rhRead([p.avatar, p.bio, p.twitter, p.instagram].filter((x) => x !== ZERO32)).catch(() => new Map());
  const say = (hash) => {
    const x = w.get(String(hash).toLowerCase());
    return x && !x.deleted && x.confirmed ? x.text : null;
  };
  const st = prof[1];
  return h(
    "div.pl-idoffice-pcard.is-member",
    { style: { "--wall-bg": Number(st.wallBg) ? fromColour(st.wallBg) : null, "--wall-accent": Number(st.accent) ? fromColour(st.accent) : null } },
    h("div.pl-idoffice-pbanner", { "aria-hidden": "true" }),
    h("div.pl-idoffice-pav", { "aria-hidden": "true" }, say(p.avatar) ?? "🚀"),
    h("b.pl-idoffice-pname", nameFrom(a, id)),
    h("small.dim", `Send ID #${id} · joined ${dateOf(a.createdAt)} · ${a.wallets.length} wallet${a.wallets.length === 1 ? "" : "s"}`),
    h("p.pl-idoffice-pbio", say(p.bio) ?? h("span.dim", "No bio.")),
    h(
      "div.row",
      say(p.twitter) ? h("span.chip", { "data-tip": "Their X handle" }, `𝕏 @${say(p.twitter)}`) : null,
      say(p.instagram) ? h("span.chip", { "data-tip": "Their Instagram handle" }, `📸 @${say(p.instagram)}`) : null,
      active ? h("span.chip.green", { "data-tip": "rhIsActive: not under a read-only sanction" }, "Active") : h("span.chip.red", { "data-tip": "rhIsActive: false, a read-only sanction runs" }, "Read-only"),
      held !== null ? h("span.chip", { "data-tip": "rhSendHeld: ledger SEND plus $SEND across this account's wallets" }, `🪙 ${fmtS(held)} SEND held`) : null,
      ctx && P.world.modules.rhSocial ? chipBtn("Their wall →", "Walks to Frens Plaza, where you can add members as Frens", () => ctx.go("plaza")) : null,
    ),
  );
}
function directory() {
  const q = h("input", { type: "text", placeholder: "@handle, Send ID or 0x wallet", autocomplete: "off", spellcheck: "false", "aria-label": "Find a member", "data-tip": "A @handle, a Send ID (#12) or a wallet address" });
  const out = h("div");
  const newest = live(async () => {
    const count = Number(await view("RhAccountsViewFacet", "rhAccountCount"));
    if (!count) return h("p.dim", "Nobody has joined yet. Be Send ID #1!");
    // the newest players: the house's Send IDs (game/public/js/house.js: the game's own accounts, the cast's included) aren't
    const { listed } = houseOf(C.manifest);
    const ids = [];
    for (let i = count; i >= 1 && ids.length < 8; i--) if (!listed.has(i)) ids.push(i);
    const [names, avs] = await Promise.all([rhNames(ids), rhAvatars(ids)]);
    return h(
      "div.stack",
      h("small.dim", { "data-tip": "rhAccountCount: every Send ID ever issued" }, `${count.toLocaleString("en-US")} Send IDs issued. The newest:`),
      h("div.loot-grid", ids.map((i) => tile({ icon: avs.get(i) ?? "🪪", title: names.get(i), sub: `#${i}`, tip: `Open ${names.get(i)}'s card`, onclick: async () => clear(out, await memberCard(i)) }))),
    );
  });
  return station({
    icon: "📇",
    title: "The directory",
    desc: "Every member, in joining order. Find anyone by @handle, Send ID or wallet.",
    children: [h("label.field", "Find a member", q), out, newest],
    actions: [
      verb("Find", "rhAccountByHandle / rhAccountOf / rhAccount, then rhAccountProfile, rhIsActive and rhSendHeld: the member's public card. Free reads.", async () => {
        const id = await resolveAccount(q.value);
        if (!id) throw refuse("Nobody goes by that.");
        clear(out, await memberCard(id));
        return id;
      }, { icon: "🔎", kind: "ghost", fn: ["RhAccountsViewFacet.rhAccountOf", "RhAccountsViewFacet.rhAccount", "RhAccountsViewFacet.rhAccountProfile", "RhAccountsViewFacet.rhIsActive", "RhAccountsViewFacet.rhSendHeld", "RhAccountsViewFacet.rhAccountCount"], done: "Found" }),
    ],
  });
}

// --- ✉️ email accounts --------------------------------------------------------------------------------
function emailSignUp() {
  const panel = h("div.stack", h("p.dim", "Opening the email desk…"));
  import("../../sendrh/shell.js")
    .then((m) => {
      if (typeof m.emailPanel !== "function") throw new Error("no email panel");
      clear(panel, m.emailPanel({ onDone: () => rhNow(true), primary: false }));
    })
    .catch(() => clear(panel, emailForm()));
  return station({
    icon: "✉️",
    title: "Sign up or log in with email",
    desc: "No wallet yet? The game server checks your email and password (and authenticator, if you turn one on), then vouches for you on-chain. You can link wallets later, each with its own consent.",
    tags: [{ text: "🛰️ rhVouch", kind: "ice", tip: "RhAccountsFacet.rhVouch(handle, flags, invite, consent): only an operator may call it; the game server is one, and calls it once your sign-up checks out" }],
    children: [panel],
  });
}
/** The fallback sign-up form (when the shell's email panel can't load): rhRegister, then the server's rhVouch. */
function emailForm() {
  const email = h("input", { type: "email", autocomplete: "email", "aria-label": "Email", "data-tip": "Your email: the game server keeps it (never the chain)" });
  const user = handleBox("@handle");
  const pw = h("input", { type: "password", autocomplete: "new-password", minlength: 8, "aria-label": "Password", "data-tip": "At least 8 characters. The game server keeps only its scrypt hash." });
  const adult = h("input", { type: "checkbox", "aria-label": "I am 18 or older", "data-tip": "Required: SendRH is for adults" });
  const terms = h("input", { type: "checkbox", "aria-label": "I accept the terms", "data-tip": "Required for an email account" });
  const code = h("input", { type: "text", autocomplete: "off", "aria-label": "Invite code", "data-tip": "An invite code, if the gate is on (the game server signs it for its own vouch)" });
  return h(
    "div.stack",
    h("label.field", "Email", email),
    h("label.field", "@handle", user.input, user.says),
    h("label.field", "Password", pw),
    h("label.pl-idoffice-check", adult, " I am 18 or older"),
    h("label.pl-idoffice-check", terms, " I accept the SendRH terms"),
    h("label.field", "Invite code (if the gate is on)", code),
    h(
      "div.station-actions",
      verb("Open an email account", "rhRegister: the game server checks the fields, keeps your password's scrypt hash, and calls rhVouch(handle, flags, invite, no wallet) as the operator. You're signed in after it.", async () => {
        if (rhJoined()) throw refuse(`You already have Send ID #${RH.account}.`);
        await requireHandle(user.input.value.trim(), 0);
        const r = await rhRegister({ email: email.value, username: user.input.value.trim(), password: pw.value, adult: adult.checked, terms: terms.checked, ...(normCode(code.value) ? { inviteCode: normCode(code.value) } : {}) });
        pw.value = "";
        lastRefresh = Date.now();
        master("rh-joined", null, 0);
        master("rh-signin", null, 0);
        return r;
      }, { icon: "✉️", kind: "ghost", fn: "RhAccountsFacet.rhVouch", step: "rh-join", xp: 20, done: "Email account opened" }),
    ),
  );
}
function emailWallets() {
  const w = h("input", { type: "text", placeholder: "0x… wallet", autocomplete: "off", spellcheck: "false", "aria-label": "Wallet", "data-tip": "The wallet to link, offer or unlink" });
  const pw = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Your password", "data-tip": "Confirm it's you: your email account's password (not needed again for a few minutes after)" });
  const code = h("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, "aria-label": "Authenticator code", "data-tip": "Only if your account has an authenticator: a fresh 6-digit code" });
  const proof = () => (pw.value ? { password: pw.value, ...(code.value ? { code: code.value } : {}) } : {});
  const isEmail = () => RH.session.signedIn && RH.session.kind === "email";
  const state = live(async () => {
    await rhNow();
    if (!isEmail()) return h("p.dim", "Signed in with an email account, its wallets are managed here: the game server stands in for the account's side, once you confirm it's you.");
    return h("p.dim", `Email account ${nameFrom(await rhAccountView(RH.account), RH.account)}. Linking this wallet (${short(me())}) needs its own signature too.`);
  });
  const wallet = () => {
    if (!isAddr(w.value)) throw refuse("Paste the wallet's address (0x…).");
    return getAddress(w.value.trim());
  };
  const need = () => {
    if (!isEmail()) throw refuse("Sign in with your email account first: wallet accounts manage wallets by signing with them, in the key rack.");
  };
  return station({
    icon: "📮",
    title: "An email account's wallets",
    desc: "The operator links, offers and unlinks for an email account (rhVouchLink, rhVouchOffer, rhVouchUnlink) after the game server checks it's you.",
    children: [state, h("label.field", "Wallet", w), presets(w, [["This wallet", () => me()]]), h("div.row", h("label.field", "Password", pw), h("label.field", "Code (if 2FA)", code))],
    actions: [
      verb("Link this wallet", "The wallet signs RhLink for your account (no gas); the game server then calls rhVouchLink(account, consent) as the operator.", async () => {
        need();
        if (Number(await view("RhAccountsViewFacet", "rhAccountOf", [me()]))) throw refuse("This wallet already belongs to an account.");
        const msg = await linkMessage(RH.account, me());
        const signature = await walletSignTyped(me(), LINK_TYPES, "RhLink", msg);
        const r = await rhApi("account/link", { wallet: me(), deadline: Number(msg.deadline), signature, ...proof() });
        pw.value = "";
        return r;
      }, { icon: "🔗", kind: "ghost", fn: "RhAccountsLinkFacet.rhVouchLink", xp: 15, done: "Linked by the operator" }),
      verb("Offer a wallet", "The game server calls rhVouchOffer(account, wallet); that wallet then accepts within ten minutes with rhLinkAccept (in the key rack, connected as it).", async () => {
        need();
        const r = await rhApi("account/offer", { wallet: wallet(), ...proof() });
        pw.value = "";
        return r;
      }, { icon: "📨", kind: "ghost", fn: "RhAccountsLinkFacet.rhVouchOffer", xp: 8, done: "Offer made by the operator" }),
      verb("Unlink a wallet", "The game server calls rhVouchUnlink(account, wallet): the password stays your way in, and the oldest remaining wallet becomes primary.", async () => {
        need();
        if (Number(await view("RhAccountsViewFacet", "rhAccountOf", [wallet()])) !== RH.account) throw refuse("That wallet isn't linked to your Send ID: nothing to unlink.");
        const r = await rhApi("account/unlink", { wallet: wallet(), ...proof() });
        pw.value = "";
        return r;
      }, { icon: "✂️", kind: "ghost", fn: "RhAccountsLinkFacet.rhVouchUnlink", xp: 5, done: "Unlinked by the operator" }),
    ],
  });
}

// --- 👑 the owner's desk ------------------------------------------------------------------------------
const ownerTag = { text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" };
function rolesDesk() {
  const who = h("input", { type: "text", placeholder: "0x… address", autocomplete: "off", spellcheck: "false", "aria-label": "Address", "data-tip": "The wallet to name or retire" });
  const out = h("div");
  const addr = () => {
    if (!isAddr(who.value)) throw refuse("Paste an address (0x…).");
    return getAddress(who.value.trim());
  };
  const roles = async () => {
    const a = addr();
    const [op, mod] = await Promise.all([view("RhAccountsViewFacet", "rhIsOperator", [a]), view("RhAccountsViewFacet", "rhIsModerator", [a])]);
    clear(out, rewards([{ icon: "🛰️", text: op ? "Operator" : "Not an operator", kind: op ? "green" : "" }, { icon: "🛡️", text: mod ? "Moderator" : "Not a moderator", kind: mod ? "ice" : "" }]));
    return { op, mod };
  };
  return station({
    icon: "🎖️",
    title: "Roles",
    desc: "Operators relay and vouch for email accounts; moderators strike, restrict and take content down.",
    tags: [ownerTag],
    children: [h("label.field", "Address", who), presets(who, [["You", () => me()], ["Rugger", () => C.accounts[2]]]), out],
    actions: [
      verb("Look up", "rhIsOperator / rhIsModerator: this address's roles. Free reads.", roles, { icon: "🔍", kind: "ghost", fn: ["RhAccountsViewFacet.rhIsOperator", "RhAccountsViewFacet.rhIsModerator"], done: "Roles read" }),
      verb("Name / retire operator", "rhSetOperator(address, allowed): flips the address's operator role. Only the diamond's owner may; retiring one asks first.", async () => {
        const a = addr();
        const on = await view("RhAccountsViewFacet", "rhIsOperator", [a]);
        if (on && isOwner()) {
          const server = (await rhApi("status").catch(() => null))?.operator;
          await mustConfirm({ title: "Retire this operator?", lines: [`rhSetOperator(${short(a)}, false): it can no longer relay or vouch for email accounts.`, sameAddr(a, server) ? "This is the game server's own operator: every relayed tap, every email account's move and every Rocket Run reveal stops until you name it again." : "Name it again any time with the same button."], ok: "Retire it" });
        }
        return sendAs("RhAccountsAdminFacet", "rhSetOperator", [a, !on], { label: "🛰️ Operator role" });
      }, { icon: "🛰️", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetOperator", xp: 8, done: "Operator role changed", after: () => roles().catch(() => {}) }),
      verb("Name / retire moderator", "rhSetModerator(address, allowed): flips the address's moderator role. Only the diamond's owner may.", async () => {
        const a = addr();
        return sendAs("RhAccountsAdminFacet", "rhSetModerator", [a, !(await view("RhAccountsViewFacet", "rhIsModerator", [a]))], { label: "🛡️ Moderator role" });
      }, { icon: "🛡️", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetModerator", xp: 8, done: "Moderator role changed", after: () => roles().catch(() => {}) }),
    ],
  });
}
/** Every write function of the SendRH facets (what the relay switchboard can mark). */
function sendrhWrites() {
  const out = [];
  for (const m of C.world?.modules ?? []) {
    if (m.group !== "SendRH" || !P.world.modules[m.id]) continue;
    for (const f of m.facets) {
      for (const fr of iface(f).fragments) if (fr.type === "function" && fr.stateMutability !== "view" && fr.stateMutability !== "pure") out.push({ facet: f, fn: fr.name, sel: fr.selector });
    }
  }
  return out;
}
function relayDesk() {
  const fns = sendrhWrites();
  const pick = h("select", { "aria-label": "Function", "data-tip": "A SendRH function the relay could carry" }, fns.map((f, i) => h("option", { value: String(i) }, `${f.fn} (${f.facet.replace(/^Rh|Facet$/g, "")})`)));
  const state = h("div");
  const read = async () => {
    const f = fns[Number(pick.value)];
    if (!f) return null;
    const on = await view("RhAccountsViewFacet", "rhIsRelayable", [f.sel]);
    clear(state, h(`span.chip.${on ? "green" : ""}`, { "data-tip": `rhIsRelayable(${f.sel})` }, on ? `⚡ ${f.fn} is relayable` : `✋ ${f.fn} is wallet-only`));
    return on;
  };
  pick.addEventListener("change", () => quietly(read)().catch(() => {}));
  const all = h("div.pl-idoffice-relaylist");
  return station({
    icon: "🔀",
    title: "The relay switchboard",
    desc: "Which functions the game server may carry for a signed-in account (rhRelay). Mark only social moves: anything that moves SEND or ETH must stay the wallet's own signature. rhRelay itself and the diamond-only hooks (rhFlagAccount, rhSocialModulePost, the hall and squad credits) can never be marked: inside a relay the sender is the diamond. A wallet account that turned the relay off is never relayed.",
    tags: [ownerTag],
    children: [h("label.field", "Function", pick), state, all],
    actions: [
      verb("Read the switch", "rhIsRelayable(selector): whether the relay may carry this function. A free read.", read, { icon: "🔍", kind: "ghost", fn: "RhAccountsViewFacet.rhIsRelayable", done: "Switch read" }),
      verb("Flip the switch", "rhSetRelayable([selector], allowed): marks the function relayable or not. Only the diamond's owner may.", async () => {
        const f = fns[Number(pick.value)];
        const on = await view("RhAccountsViewFacet", "rhIsRelayable", [f.sel]);
        return sendAs("RhAccountsAdminFacet", "rhSetRelayable", [[f.sel], !on], { label: `🔀 ${f.fn} relayable: ${!on}` });
      }, { icon: "🔀", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetRelayable", xp: 8, done: "Switch flipped", after: () => read().catch(() => {}) }),
      verb("List the relayable ones", "Reads rhIsRelayable for every SendRH write function. Free reads.", async () => {
        const on = [];
        for (const f of fns) if (await view("RhAccountsViewFacet", "rhIsRelayable", [f.sel])) on.push(f);
        clear(all, on.length ? h("div.row", on.map((f) => h("span.chip.green", { "data-tip": `${f.facet}.${f.fn}` }, f.fn))) : h("p.dim", "Nothing is relayable: every move is a wallet signature."));
        return on.length;
      }, { icon: "📋", kind: "ghost", done: "Switchboard read", float: (n) => `${n} relayable`, floatKind: "info" }),
    ],
  });
}
function gatesDesk() {
  const version = h("input", { type: "text", maxlength: 31, value: "2026-10-23", "aria-label": "Terms version", "data-tip": "The terms version to stamp (up to 31 characters, e.g. a date)" });
  const info = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    return rewards([{ icon: c.inviteGate ? "🔐" : "🔓", text: `Invite gate ${c.inviteGate ? "on" : "off"}`, kind: c.inviteGate ? "gold" : "green" }, { icon: "📜", text: `Terms step ${c.termsGate ? "on" : "off"} · version ${decodeTerms(c.termsVersion)}`, kind: c.termsGate ? "gold" : "" }]);
  });
  return station({
    icon: "🚪",
    title: "The gates",
    desc: "The invite gate (an invite code to join) and the terms step. SendRH.com opened sign-up on 24 November 2026 (no invite needed; a member's code still credits them), and the game's seed keeps the gate open the same way.",
    tags: [ownerTag],
    children: [info, h("label.field", "Terms version", version)],
    actions: [
      verb("Flip the invite gate", "rhSetInviteGate(on): joining needs an invite code while it's on. Only the diamond's owner may.", async () => {
        const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
        return sendAs("RhAccountsAdminFacet", "rhSetInviteGate", [!c.inviteGate], { label: `🚪 Invite gate ${c.inviteGate ? "off" : "on"}` });
      }, { icon: "🔐", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetInviteGate", xp: 8, done: "Invite gate flipped" }),
      verb("Flip the terms step", "rhSetTermsGate(on, version): joining needs the terms accepted while it's on, at this version. Only the diamond's owner may.", async () => {
        const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
        if (!version.value.trim()) throw refuse("Name a terms version first.");
        return sendAs("RhAccountsAdminFacet", "rhSetTermsGate", [!c.termsGate, tagReason(version.value.trim())], { label: `📜 Terms step ${c.termsGate ? "off" : "on"}` });
      }, { icon: "📜", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetTermsGate", xp: 8, done: "Terms step flipped" }),
    ],
  });
}
function adminCodesDesk() {
  const n = h("input", { type: "number", min: 1, max: 100, step: 1, value: 10, "aria-label": "Codes in the batch", "data-tip": "1–100 codes a batch, 1,000 in all, five batches an hour" });
  let page = 0;
  const list = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    const [codes, total] = await view("RhAccountsViewFacet", "rhAdminCodes", [BigInt(page * 10), 10n]);
    const known = myCodes();
    const used = await rhNames(codes.map((x) => x.usedBy));
    return h(
      "div.stack",
      h("small.dim", { "data-tip": "rhAccountsConfig / rhAdminCodes" }, `${Number(total)} of ${Number(c.adminCodeMax)} admin codes made (batches of up to ${Number(c.adminCodeBatch)}).`),
      codes.length ? h("div.pl-idoffice-codes", codes.map((x) => h(`div.pl-idoffice-code${Number(x.usedBy) ? ".is-used" : ""}`, h("span.mono", known[String(x.code).toLowerCase()] ? prettyCode(known[String(x.code).toLowerCase()]) : `key ${short(x.code)}`), h("small.dim", Number(x.usedBy) ? `used by ${used.get(Number(x.usedBy))}` : "unused"), known[String(x.code).toLowerCase()] && !Number(x.usedBy) ? chipBtn("📋", "Copies this admin code", () => copyText(prettyCode(known[String(x.code).toLowerCase()]), "Admin code copied")) : null))) : h("p.dim", "No admin codes yet."),
      Number(total) > 10 ? h("div.row", chipBtn("‹ Newer", "The previous page of admin codes", () => ((page = Math.max(0, page - 1)), list.redraw())), h("small.dim", `page ${page + 1} of ${Math.ceil(Number(total) / 10)}`), chipBtn("Older ›", "The next page of admin codes", () => ((page = Math.min(Math.ceil(Number(total) / 10) - 1, page + 1)), list.redraw()))) : null,
    );
  });
  return station({
    icon: "🏷️",
    title: "Admin codes",
    desc: "The owner's own invite codes: they don't count toward anyone's ten, and need no membership. Long and random, kept in this browser; only their keys go on-chain.",
    tags: [ownerTag],
    children: [list, h("label.field", "Codes in the batch", n)],
    actions: [
      verb("Mint a batch", "Makes the codes (24 random letters each), keeps them in this browser, then rhInviteAdminBatch(keys). Only the diamond's owner may.", async () => {
        const k = Math.max(1, Math.min(100, Number(n.value) || 1));
        const codes = Array.from({ length: k }, () => newCode());
        if (!keepCodes(codes)) throw refuse("This browser won't let the page keep the codes, so they'd be lost: allow site storage first.");
        return sendAs("RhAccountsAdminFacet", "rhInviteAdminBatch", [codes.map((c) => codeKey(c).address)], { label: `🏷️ ${k} admin codes` });
      }, { icon: "🏷️", kind: "ghost", fn: ["RhAccountsAdminFacet.rhInviteAdminBatch", "RhAccountsViewFacet.rhAdminCodes"], xp: 8, done: "Admin codes minted" }),
    ],
  });
}
function pricesDesk() {
  const perDay = h("input", { type: "number", min: 1, step: "any", value: "122000", "aria-label": "SEND per day", "data-tip": "The buy-out per day of a timed sanction, in SEND (the site's $25 at the reference price is 122,000)" });
  const perm = h("input", { type: "number", min: 1, step: "any", value: "4880000", "aria-label": "SEND for a permanent one", "data-tip": "The buy-out of a permanent sanction, in SEND (the site's $1,000 is 4,880,000)" });
  const info = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    return h("small.dim", { "data-tip": "rhAccountsConfig" }, `Now: ${fmtS(c.buyOutPerDay)} SEND a day, ${fmtS(c.buyOutPermanent)} SEND permanent; a permanent buy-out is held ${Math.round(Number(c.permanentHold) / 86400)} days. A sybil ring pays double.`);
  });
  const wei = (i) => {
    const v = String(i.value || "").trim();
    if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`"${i.value}" is not an amount`);
    const [a, b = ""] = v.split(".");
    return BigInt(a) * 10n ** 18n + BigInt((b + "0".repeat(18)).slice(0, 18));
  };
  return station({
    icon: "🏷️",
    title: "Buy-out prices",
    desc: "What a read-only account pays in SEND to lift its sanction. USD stays on the website, so the owner restates the site's dollars in SEND.",
    tags: [ownerTag],
    children: [info, h("div.row", h("label.field", "Per day (SEND)", perDay), h("label.field", "Permanent (SEND)", perm))],
    actions: [verb("Set the prices", "rhSetBuyOutPrice(perDay, permanent), in SEND. Only the diamond's owner may.", () => sendAs("RhAccountsAdminFacet", "rhSetBuyOutPrice", [wei(perDay), wei(perm)], { label: "🏷️ Buy-out prices" }), { icon: "🏷️", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetBuyOutPrice", xp: 8, done: "Prices set" })],
  });
}
function connectDesk() {
  const coins = P.world?.seeds?.sendrh?.memes ?? [];
  const tok = h("input", { type: "text", value: coins[0]?.token ?? "", placeholder: "0x… ($GWC on mainnet; empty for none)", autocomplete: "off", spellcheck: "false", "aria-label": "Second connect token", "data-tip": "A wallet holding any of this token, or $SEND, earns connect_wallet when it's linked" });
  const info = live(async () => {
    const c = await view("RhAccountsViewFacet", "rhAccountsConfig");
    const t = String(c.connectToken);
    return h("small.dim", { "data-tip": "rhAccountsConfig.connectToken" }, t === ZeroAddress ? "No second token: only $SEND pays connect_wallet on a link." : `A wallet holding any of ${t.slice(0, 10)}… (or $SEND) earns connect_wallet 150 when it's linked.`);
  });
  return station({
    icon: "🔗",
    title: "The second connect token",
    desc: "SendRH.com pays connect_wallet for a linked wallet that holds $SEND or $GWC. $GWC lives on mainnet, so the owner names the second token here: $GWC there, a test coin on the game's chains.",
    tags: [ownerTag],
    children: [info, h("label.field", "Token", tok)],
    actions: [verb("Set the token", "rhSetConnectToken(token): the second token whose holding (any amount) pays connect_wallet on a link; empty or 0x0 for none. Only the diamond's owner may.", async () => {
      const v = tok.value.trim() || ZeroAddress;
      if (!/^0x[0-9a-fA-F]{40}$/.test(v)) throw refuse("That isn't a token address.");
      const r = await sendAs("RhAccountsAdminFacet", "rhSetConnectToken", [v], { label: "🔗 Second connect token" });
      info.redraw();
      return r;
    }, { icon: "🔗", kind: "ghost", fn: "RhAccountsAdminFacet.rhSetConnectToken", xp: 8, done: "Connect token set" })],
  });
}
function operatorWindow() {
  const info = live(async () => {
    const [st, cfg, dom] = await Promise.all([rhApi("status").catch(() => null), view("RhAccountsViewFacet", "rhAccountsConfig"), view("RhAccountsViewFacet", "rhDomainSeparator")]);
    return h(
      "div.stack",
      rewards([
        { icon: "🛰️", text: st?.operator ? `The game server's operator: ${short(st.operator)}${st.operatorRole ? " (named on-chain)" : " (not named yet)"}` : "No operator reachable", kind: st?.operatorRole ? "green" : "gold" },
        { icon: "🔏", text: `Signing domain ${String(dom).slice(0, 10)}…`, kind: dom === cfg.domainSeparator ? "" : "red" },
        { icon: "🔑", text: `${Number(cfg.maxWallets)} wallets per account; offers stand ${Math.round(Number(cfg.linkOfferTtl) / 60)} min; ${Number(cfg.inviteGrant)} codes per member` },
      ]),
    );
  });
  const share = () => iface("RhAccountsFacet").encodeFunctionData("rhShareTicket", [true]);
  return station({
    icon: "🛰️",
    title: "The operator's window",
    desc: "The game server is the operator: it relays signed-in taps (rhRelay) and vouches for email accounts (rhVouch and its link functions). Try one yourself: unless you're an operator, the chain says no.",
    children: [info],
    actions: [
      verb("Try relaying yourself", "rhRelay(account, call): sends a relayed rhShareTicket as if you were the game server. Only an operator may: everyone else is refused (RhNotOperator).", async () => {
        if (await view("RhAccountsViewFacet", "rhIsOperator", [me()])) throw refuse("You are an operator: your relays are real. The game server sends them for signed-in players.");
        return sendAs("RhAccountsFacet", "rhRelay", [BigInt(RH.account || 1), share()], { label: "🛰️ Relay (try)" });
      }, { icon: "🛰️", kind: "ghost", fn: "RhAccountsFacet.rhRelay", expectRevert: true, revertText: "Only operators relay", xp: 5 }),
      verb("Read the domain", "rhDomainSeparator(): the EIP-712 domain every consent and invite signs ({SendRH, 1, chain id, this diamond}). A free read.", () => view("RhAccountsViewFacet", "rhDomainSeparator"), { icon: "🔏", kind: "ghost", fn: ["RhAccountsViewFacet.rhDomainSeparator", "RhAccountsViewFacet.rhAccountsConfig"], done: "Domain read" }),
    ],
  });
}
