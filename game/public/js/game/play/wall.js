// The Send Wall (Send Town, module rhSocial): SendRH.com's wall, played the way
// people already know X or Farcaster.
//   The wall       a feed with Top, New, Following and the support board, built
//                  from on-chain posts (rhSocialPostsBefore pages, RhPostCreated
//                  events for the $TICKER mentions) with the words from the
//                  game server's content store, checked against their hash
//   The composer   rhWrite("post") stores the words, then a relayed rhSocialPost
//                  puts the salted hash on chain (no wallet pop-up when signed in);
//                  a picture goes up first (sendrh/media.js) and its hash rides as
//                  the post's `media`: others see it once the owner approves it
//   Every post     🔥 and 🚀 (rhSocialReact), ▲/▼ and the score (rhSocialVote),
//                  replies (rhSocialComment), delete as a tombstone
//                  (rhSocialDeletePost; a Send Call's post is final), and the
//                  moderator's hide (rhSocialHidePost / rhSocialHideComment)
//   The cast       Sendy, Rugger and the rest post and reply from their own
//                  wallets (sendAs { from }), so the wall is never empty
//
// This file also exports the social kit the other Send Town places share: the
// feed, the composer, people and profile sheets, follow buttons, words, $TICKER
// chips and the cast's Send IDs (Frens Plaza, Community Halls, Squad HQ and
// The Forum import it).
import { C, NET, TxError, ZeroAddress, decodeLog, iface, rpc } from "../../chain.js";
import { CAST, G, castOf, me, pointsShown, sendAs, view } from "../../game.js";
import { P, master } from "../../state.js";
import { SFX } from "../../sfx.js";
import { errorBox } from "../../engine/oops.js";
import { clear, h, modal, toast } from "../../ui.js";
import { live as kitLive, now, refuse } from "../../screens/kit.js";
import { burst, floatText, pulse } from "../../engine/juice.js";
import { grid, meter, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhRead, rhRefresh, rhSignedIn, rhWrite, rhWriteAsCast } from "../../sendrh/rh.js";
import { joinPanel } from "../../sendrh/shell.js";
import { badgeChip, badgesOf, canConnect, connectCard } from "../../sendrh/connect.js";
import { rhPictures, withRhFace } from "../../sendrh/face.js";
import { PICTURE_ACCEPT, deletePicture, dropPrepared, forgetAlert, myAlerts, pictureInfo, pictureOf, preparePicture, setAlert, uploadPicture } from "../../sendrh/media.js";
import { idWay, rhBar, signInNow } from "./idoffice.js";
import { concat, encodeBytes32String, keccak256, toBeHex, toUtf8Bytes, zeroPadValue } from "/vendor/ethers.min.js";
import { pick, num } from "../../helpers.js";

/** A station readout that redraws itself (its reads are the game's, never the player's); never blank while it loads. */
export const live = (draw, tag) => {
  const el = kitLive(draw, tag);
  if (!el.childNodes.length) el.append(h("p.dim.pl-wall-loading", { "aria-busy": "true" }, "Reading the chain…"));
  return el;
};

// ---------------------------------------------------------------------------------
// constants (contracts/sendrh/libraries/LibRhSocial.sol, LibRhCommunity.sol)
// ---------------------------------------------------------------------------------
export const ZERO32 = "0x" + "00".repeat(32);
export const ITEM = { DELETED: 1, HIDDEN: 2, PRIVATE: 4, MEDIA: 8 };
export const POST_KIND = { WALL: 1, BOARD: 2, CALL: 3, ANNOUNCE: 4 };
export const SPACE = { COMMUNITY: 1, SQUAD: 2, HOLDERS: 3 };
export const POST_MAX = 500; // characters (UTF-16 units, as the site counts them); 1,500 UTF-8 bytes on chain
export const COMMENT_MAX = 300;
/** A moderator's takedown reason codes, the same as the Moderators' Lodge's (the chain keeps only the number). */
export const HIDE_REASONS = [[1, "Spam"], [2, "Scam or phishing"], [3, "Abuse or harassment"], [4, "Illegal or NSFW"], [5, "Impersonation"], [6, "Other"]];

export const spaceOf = (kind, id) => (BigInt(kind) << 248n) | BigInt(id);
export const splitSpace = (s) => ({ kind: Number(BigInt(s) >> 248n), id: BigInt(s) & ((1n << 248n) - 1n) });
const sameAddr = (a, b) => Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();
const topicNum = (n) => zeroPadValue(toBeHex(BigInt(n)), 32);
const firstBlock = () => (NET.testnet ? Number(C.manifest?.startBlock ?? 0) : 0);

/** The player's Send ID (0: none yet). */
export const myId = () => Number(RH.account || 0);

// ---------------------------------------------------------------------------------
// reads: batched views and the diamond's events
// ---------------------------------------------------------------------------------

/**
 * Many views in one JSON-RPC batch: [[contract, fn, args], …] → decoded results
 * (an Error in place of a view that reverted). Reads only; they never count in the Codex.
 */
export async function views(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 40) {
    const part = list.slice(i, i + 40);
    const body = part.map(([c, fn, args], k) => ({ jsonrpc: "2.0", id: k + 1, method: "eth_call", params: [{ from: me() || ZeroAddress, to: G.diamond, data: iface(c).encodeFunctionData(fn, args ?? []) }, NET.testnet ? "latest" : "pending"] }));
    let answers = [];
    try {
      const res = await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      answers = await res.json();
    } catch {}
    const byId = new Map((Array.isArray(answers) ? answers : []).map((r) => [r.id, r]));
    part.forEach(([c, fn], k) => {
      const r = byId.get(k + 1);
      if (!r || r.error || !r.result) return out.push(new Error(r?.error?.message ?? `${fn} did not answer`));
      try {
        const d = iface(c).decodeFunctionResult(fn, r.result);
        out.push(d.length === 1 ? d[0] : d);
      } catch (e) {
        out.push(e);
      }
    });
  }
  return out;
}
const ok = (v) => !(v instanceof Error);

/** The diamond's events of one kind since the world was deployed (decoded, in chain order). */
export async function rhLogs(contract, event, topics = []) {
  const ev = iface(contract).getEvent(event);
  const raw = await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: "0x" + firstBlock().toString(16), toBlock: "latest", topics: [ev.topicHash, ...topics] }]);
  return raw.map((l) => ({ ...decodeLog(l), block: Number(l.blockNumber), tx: l.transactionHash, i: Number(l.logIndex) })).filter((l) => l.name === event);
}
export { topicNum };

/** Who follows whom, replayed from RhFollowed: `{ following: Set, followers: Set }` of an account. */
export async function graphOf(account) {
  if (!account) return { following: new Set(), followers: new Set() };
  const [outs, ins] = await Promise.all([rhLogs("RhGraphFacet", "RhFollowed", [topicNum(account)]), rhLogs("RhGraphFacet", "RhFollowed", [null, topicNum(account)])]);
  const following = new Set();
  const followers = new Set();
  for (const l of outs) (l.args.on ? following.add(num(l.args.followee)) : following.delete(num(l.args.followee)));
  for (const l of ins) (l.args.on ? followers.add(num(l.args.follower)) : followers.delete(num(l.args.follower)));
  return { following, followers };
}

// ---------------------------------------------------------------------------------
// tokens: the test coins (P.world.seeds.sendrh.memes) and $SEND, as $TICKER chips
// ---------------------------------------------------------------------------------
export function tokenList() {
  const memes = P.world?.seeds?.sendrh?.memes ?? [];
  const send = P.world?.contracts?.MockSendToken;
  return [...(send ? [{ symbol: "SEND", name: "$SEND (stand-in)", token: send, pair: null, faucet: P.world.contracts.SendFaucet }] : []), ...memes.map((m) => ({ ...m }))];
}
export const tokenBy = (addr) => tokenList().find((t) => sameAddr(t.token, addr)) ?? null;
export const tokenBySymbol = (s) => tokenList().find((t) => t.symbol.toLowerCase() === String(s).toLowerCase()) ?? null;
const TICKER = /\$([A-Za-z][A-Za-z0-9]{1,11})\b/g;
/** The known tokens a text mentions as $TICKER, distinct, at most three (the chain's limit). */
export function mentionsIn(text) {
  const out = [];
  for (const m of String(text).matchAll(TICKER)) {
    const t = tokenBySymbol(m[1]);
    if (t && !out.some((x) => sameAddr(x, t.token))) out.push(t.token);
  }
  return out.slice(0, 3);
}
let goTo = () => {};
/** A $TICKER chip: the token, and a door to the Meme Market where it trades. */
export function tickerChip(addr) {
  const t = tokenBy(addr);
  const label = t ? `$${t.symbol}` : `${String(addr).slice(0, 6)}…`;
  return h("button.chip.btnlike.pl-wall-ticker", { type: "button", "data-tip": t ? `${t.name}: mentioned on chain in this post. Opens the Meme Market, where it trades.` : `A token mentioned on chain: ${addr}`, onclick: (e) => (e.stopPropagation(), goTo(t?.symbol === "SEND" ? "ledger" : "memes", t?.symbol)) }, label);
}
/** Words with every $TICKER the chain lists for them as a chip; the rest stays text. */
function richText(text, tokens) {
  const el = h("p.pl-wall-text");
  let last = 0;
  const listed = (tokens ?? []).map((a) => tokenBy(a)).filter(Boolean);
  for (const m of String(text).matchAll(TICKER)) {
    const t = listed.find((x) => x.symbol.toLowerCase() === m[1].toLowerCase());
    if (!t) continue;
    el.append(text.slice(last, m.index), tickerChip(t.token));
    last = m.index + m[0].length;
  }
  el.append(text.slice(last));
  return el;
}

// ---------------------------------------------------------------------------------
// words: the content store's, checked against the on-chain hash, plus the cast's lines
// ---------------------------------------------------------------------------------

/**
 * The cast's lines. The cast signs on chain from their own wallets (the server holds
 * their testnet keys), and the game server keeps their words like anyone's
 * (rhWriteAsCast, under a fresh random salt). Older lines were hashed with a public
 * salt (keccak256 of the text: castWords below); those are still read from this
 * phrasebook, and shown only when keccak256(salt ‖ text) is the hash the chain holds.
 * New lines never use it: a public salt lets anyone store the words first.
 */
const CAST_LINES = {
  1: ["gm Send Town! Who's sending it today? 🚀", "Just Send It. That's the whole plan.", "$ROCKET is warming up on the pad. Engines at 90% 🔥", "New here? Post something. The wall loves a first post.", "Conviction is a pin you never take off 📌 $SEND"],
  2: ["Trust me, this one is totally safe 🦹 $DDOG", "Liquidity? Never heard of her.", "If a Rug Raid fails, it was a stress test. Obviously.", "Who left their keys on the wall? Asking for a friend."],
  3: ["Sold the top! …it went up right after 😭 $FROG", "Is it too late to buy $ROCKET? Asking for my nerves.", "My hands are made of paper and I'm at peace with it 🧻"],
  4: ["Never selling. Not even a little. 💎", "Holding $SEND since block one. Diamond hands only.", "The best trade is the one you never make."],
  5: ["Planted $FROG at dawn, harvesting memes by dusk 🧑‍🌾", "Rain on the fields today. Good for the yields.", "Proof of work: my back hurts 🌾"],
  6: ["The crystal ball says $ROCKET 🔮", "I foresee a great many reactions on this post ✨", "Mana full, wallet fuller 🧙"],
  7: ["Bought every launch today 🐸 $FROG obviously", "Hodl is a lifestyle 🐸", "Pepe's rule: if it has a ticker, I own some. $DDOG"],
};
const CAST_REPLIES = ["🔥🔥🔥", "Sending it! 🚀", "LFG", "This is the way.", "Saved to my Conviction Plays 📌", "Ser, this is a Send Wall 😂", "Big if true.", "Diamond hands approve 💎", "gm gm", "Following for more 👀"];
const PHRASES = new Map();
/** The hash an older cast line went on chain with (public salt): for reading those lines back only. */
export function castWords(text) {
  const salt = keccak256(toUtf8Bytes("send-town/cast/" + text));
  const bytes = toUtf8Bytes(text);
  return { salt, text, bytes: bytes.length, hash: keccak256(concat([salt, bytes])).toLowerCase() };
}
function phrasebook() {
  if (!PHRASES.size) for (const t of [...Object.values(CAST_LINES).flat(), ...CAST_REPLIES]) PHRASES.set(castWords(t).hash, t);
  return PHRASES;
}
/** keccak256(salt ‖ text) === hash: the words are the ones the chain committed to. */
function matches(item, hash) {
  try {
    return Boolean(item?.salt && typeof item.text === "string") && keccak256(concat([item.salt, toUtf8Bytes(item.text)])).toLowerCase() === hash;
  } catch {
    return false;
  }
}
/**
 * A founder's invite post (an ANNOUNCE post): the chain holds the template's hash,
 * keccak256(abi.encode(bytes32("cinvite"), community, kind)), and the server renders the site's sentence.
 * The page checks the hash is that community's and kind's before it shows the sentence.
 */
function isInvite(item, hash) {
  try {
    const word = (v) => zeroPadValue(toBeHex(BigInt(v)), 32);
    return keccak256(concat([encodeBytes32String("cinvite"), word(item.community), word(item.inviteKind)])).toLowerCase() === hash;
  } catch {
    return false;
  }
}
const WORDS = new Map(); // hash -> { text, title?, body?, cast? } | { deleted: true }
/** Words for on-chain hashes: Map(hash → { text, … }). Words the player may not read, or whose hash does not match, are left out. */
export async function wordsOf(hashes) {
  const want = [...new Set(hashes.map((x) => String(x).toLowerCase()))].filter((x) => x !== ZERO32 && !WORDS.has(x));
  if (want.length) {
    const got = await rhRead(want).catch(() => new Map());
    const book = phrasebook();
    for (const hash of want) {
      const it = got.get(hash);
      if (it?.deleted) WORDS.set(hash, { deleted: true });
      else if (it && matches(it, hash)) WORDS.set(hash, it);
      else if (it?.template === "cinvite" && isInvite(it, hash)) WORDS.set(hash, it);
      else if (book.has(hash)) WORDS.set(hash, { text: book.get(hash), cast: true });
    }
  }
  const out = new Map();
  for (const x of hashes) {
    const k = String(x).toLowerCase();
    if (WORDS.has(k)) out.set(k, WORDS.get(k));
  }
  return out;
}
/** Words the player just wrote (shown as pending until the chain has their hash). */
const remember = (hash, text) => WORDS.set(String(hash).toLowerCase(), { text, mine: true });

// ---------------------------------------------------------------------------------
// people: handle, avatar, the cast
// ---------------------------------------------------------------------------------
const PEOPLE = new Map(); // account -> { id, handle, primary, wallets, cast, avatar, picture, rhPicture, readOnly }
/** Profiles for Send IDs (cached for the session; `fresh` re-reads them). */
export async function people(ids, { fresh = false } = {}) {
  const want = [...new Set(ids.map(Number))].filter((n) => n > 0 && (fresh || !PEOPLE.has(n)));
  if (want.length) {
    const rs = await views(want.flatMap((n) => [["RhAccountsViewFacet", "rhAccount", [n]], ["RhAccountsViewFacet", "rhAccountProfile", [n]]]));
    const avatars = [];
    const pictures = [];
    want.forEach((n, k) => {
      const a = rs[2 * k];
      const pr = rs[2 * k + 1];
      if (!ok(a)) return PEOPLE.set(n, { id: n, handle: "", wallets: [], cast: -1 });
      const wallets = [...(a.wallets ?? [])].map(String);
      const cast = wallets.some((w) => sameAddr(w, me())) ? 0 : wallets.map((w) => castOf(w)).find((i) => i >= 1 && i <= 7) ?? -1;
      const avatar = ok(pr) ? String(pr[0]?.avatar ?? pr.profile?.avatar ?? ZERO32).toLowerCase() : ZERO32;
      if (avatar !== ZERO32) avatars.push(avatar);
      const picture = ok(pr) ? String(pr[0]?.avatarImg ?? pr.profile?.avatarImg ?? ZERO32).toLowerCase() : ZERO32;
      if (picture !== ZERO32) pictures.push(picture);
      PEOPLE.set(n, { id: n, handle: String(a.handle ?? ""), primary: String(a.primary ?? ""), wallets, cast, avatarHash: avatar, pictureHash: picture, readOnly: Boolean(a.readOnly) });
    });
    if (pictures.length) {
      const info = await pictureInfo(pictures, { fresh });
      for (const n of want) {
        const p = PEOPLE.get(n);
        const v = p?.pictureHash ? info.get(p.pictureHash) : null;
        // only a picture uploaded as a profile picture, by this account: never someone else's under its hash
        if (v?.url && v.use === "avatar" && Number(v.author) === n) p.picture = v.url;
      }
    }
    // signed in with SendRH.com and shared their picture there: that's their profile picture here (sendrh/face.js)
    const rh = await rhPictures(want);
    for (const n of want) {
      const p = PEOPLE.get(n);
      if (p && rh.get(n)) p.rhPicture = rh.get(n);
    }
    if (avatars.length) {
      const w = await wordsOf(avatars);
      for (const n of want) {
        const p = PEOPLE.get(n);
        const it = p?.avatarHash ? w.get(p.avatarHash) : null;
        // an avatar shows only words stored as an avatar (at most 8 UTF-16 units), by that account: never a post's words under its hash
        if (it?.text && it.kind === "avatar" && Number(it.author) === n && it.text.length <= 8) p.avatar = it.text;
      }
    }
  }
  return new Map(ids.map((n) => [Number(n), PEOPLE.get(Number(n)) ?? { id: Number(n), handle: "", wallets: [], cast: -1 }]));
}
export const person = async (id) => (await people([id])).get(Number(id));
/** "@handle", or "Send ID #n" before the account has picked one. */
export const handleOf = (p) => (p?.handle ? `@${p.handle}` : `Send ID #${p?.id ?? "?"}`);
/** The name people see: the cast by their names, everyone else by handle. */
export const nameOfPerson = (p) => (p?.cast >= 1 ? CAST[p.cast].name() : p?.id === myId() ? "You" : p?.handle ? p.handle : `Send ID #${p?.id}`);
/**
 * A round avatar: the account's SendRH.com picture when they signed in with it (laid over the rest, which shows if it
 * won't load), else its profile picture (once approved), its avatar emoji, the cast's face, or its initial on a colour of its own.
 */
export const avatarOf = (p, size = "") => withRhFace(gameAvatar(p, size), p?.rhPicture);
function gameAvatar(p, size) {
  if (p?.picture) return h(`span.pl-wall-ava.has-pic${size ? ".pl-wall-ava-" + size : ""}`, { "aria-hidden": "true" }, h("img", { src: p.picture, alt: "", loading: "lazy", decoding: "async" }));
  const face = p?.avatar || (p?.cast >= 0 ? CAST[p.cast].emoji : null);
  const hue = ((p?.id ?? 0) * 137) % 360;
  return h(`span.pl-wall-ava${size ? ".pl-wall-ava-" + size : ""}`, { "aria-hidden": "true", style: face ? null : { "--ava-hue": String(hue) } }, face ?? (p?.handle?.[0]?.toUpperCase() ?? "#"));
}

// ---------------------------------------------------------------------------------
// the cast: Send IDs on their own wallets, posts, replies, reactions, follows
// ---------------------------------------------------------------------------------
const CAST_HANDLES = ["", "Sendy", "Rugger", "PaperHands", "DiamondDave", "FarmerSend", "Merlina", "PepeTheHodler"];
/** Cast indexes who can act (not the player's own character on the practice chain, and with a signer on the testnet). */
export const castIndexes = () => [1, 2, 3, 4, 5, 6, 7].filter((i) => C.accounts[i] && (NET.testnet || i !== (P.player ?? 0)));
const castLabel = (i, what) => `${CAST[i].emoji} ${CAST[i].name()} ${what}`;
const castIds = new Map();
/** A cast member's Send ID (0 if they have none yet). */
export async function castAccount(i) {
  if (castIds.get(i)) return castIds.get(i);
  const id = Number(await view("RhAccountsViewFacet", "rhAccountOf", [C.accounts[i]]).catch(() => 0n));
  if (id) castIds.set(i, id);
  return id;
}
/** Joins a cast member to SendRH from their own wallet if they have no Send ID yet (one rhJoin). */
export async function ensureCast(i) {
  let id = await castAccount(i);
  if (id) return id;
  let handle = CAST_HANDLES[i];
  const st = Number(await view("RhAccountsViewFacet", "rhHandleStatus", [handle, 0n]).catch(() => 3));
  if (st !== 0) handle = `${handle}_${(Date.now() % 900) + 100}`;
  const r = await sendAs("RhAccountsFacet", "rhJoin", [handle, 3, "0x"], { from: C.accounts[i], label: castLabel(i, "gets a Send ID") });
  id = num(r.logs.find((l) => l.name === "RhAccountCreated")?.args?.account) || (await castAccount(i));
  castIds.set(i, id);
  return id;
}
/**
 * The cast's words: kept by the game server like anyone's, under a fresh random salt (so the bell can
 * quote them, and nobody can store them first). When the server can't take them, the move is not made:
 * the old public-salt phrasebook (castWords) is for reading older lines back only.
 */
async function castStored(i, kind, line, space = 0) {
  try {
    return await rhWriteAsCast(C.accounts[i], kind, line, space);
  } catch (e) {
    throw Object.assign(new Error(`The game server could not keep ${CAST[i].name()}'s words just now (${e.message ?? e}), so nothing was posted. Try again in a moment.`), { userFacing: true });
  }
}

/** A cast member posts one of their lines (in `space`, 0 the Send Wall). */
export async function castPost(i, { space = 0n, text } = {}) {
  await ensureCast(i);
  const lines = CAST_LINES[i] ?? CAST_LINES[1];
  const line = text ?? lines[Math.floor(Math.random() * lines.length)];
  const w = await castStored(i, "post", line, space);
  return sendAs("RhWallFacet", "rhSocialPost", [w.hash, w.bytes, ZERO32, space, false, mentionsIn(line)], { from: C.accounts[i], label: castLabel(i, "posts on the wall") });
}
export async function castReply(i, postId) {
  await ensureCast(i);
  const line = CAST_REPLIES[Math.floor(Math.random() * CAST_REPLIES.length)];
  const w = await castStored(i, "comment", line);
  return sendAs("RhWallFacet", "rhSocialComment", [postId, w.hash, w.bytes, []], { from: C.accounts[i], label: castLabel(i, "replies") });
}
export async function castReact(i, postId, rocket = true) {
  await ensureCast(i);
  return sendAs("RhWallFacet", "rhSocialReact", [postId, rocket], { from: C.accounts[i], label: castLabel(i, rocket ? "reacts 🚀" : "reacts 🔥") });
}
export async function castFollow(i, account) {
  await ensureCast(i);
  return sendAs("RhGraphFacet", "rhSocialFollow", [account], { from: C.accounts[i], label: castLabel(i, "follows") });
}

// ---------------------------------------------------------------------------------
// taps: instant, optimistic, then confirmed; a refusal is said plainly
// ---------------------------------------------------------------------------------
/** The refusal of a move, in words a player understands. */
export function refusal(e) {
  if (e instanceof TxError) return e.cancelled ? "canceled in your wallet: nothing was sent" : e.decoded?.text ?? e.message;
  return e?.message ?? String(e);
}
/** Send ID first: what to say (and where to go) when the player has none. */
export function needId() {
  toast("🪪 You need a Send ID for that: create one with the gold button (one wallet signature).", { kind: "gold", ms: 4200 });
  openJoin();
  return null;
}
/**
 * One instant tap (a reaction, a vote, a follow): the screen changes at once, the move
 * is relayed (or sent from the wallet), and a refusal rolls the screen back and says why.
 */
export async function tap(label, run, { optimistic, rollback, done } = {}) {
  if (!myId()) return needId();
  optimistic?.();
  try {
    const r = await run();
    done?.(r);
    return r;
  } catch (e) {
    rollback?.();
    if (!(e instanceof TxError) && !e?.userFacing) console.error(e);
    toast(`⛔ ${label}: ${refusal(e)}`, { kind: e?.cancelled ? "gold" : "bad", ms: 5200 });
    return null;
  }
}
/** XP the player just earned in a move's events, floated over `at`. */
export function showPoints(r, at) {
  const mine = (r?.logs ?? []).filter((l) => l.name === "RhPointsAwarded" && num(l.args?.account) === myId()).reduce((a, l) => a + num(l.args.amount), 0);
  if (mine > 0 && at) {
    floatText(at, `+${mine.toLocaleString("en-US")} ⚡`, { kind: "xp" });
    pointsShown.add(r.logs); // act() would float it again
  }
  return mine;
}
const eventOf = (r, name) => r?.logs?.find((l) => l.name === name)?.args;

/**
 * One relayable SendRH move by the player: signs them in first when they have a Send ID but no
 * session (one signature, no gas, once), so the move is relayed instead of costing a wallet
 * transaction; then rhAct. A refused signature sends nothing.
 */
export async function rhMove(contract, fn, args, o) {
  if (myId() && !rhSignedIn()) await ensureSession();
  return rhAct(contract, fn, args, o);
}
/** Signs the player in to SendRH (one signature, no gas) when they have a Send ID but no session. */
export async function ensureSession() {
  if (rhSignedIn()) return true;
  if (!myId()) return false;
  await signInNow(); // the shell's sign-in: it records the campaign's step and redraws the HUD
  if (rhSignedIn()) master("rh-signin", null, 0);
  return rhSignedIn();
}

// ---------------------------------------------------------------------------------
// the identity strip: who you are on the wall, and the one step you need next
// ---------------------------------------------------------------------------------
export function identityStrip(ctx) {
  // the bar every Send Town place shares (places-A's rhBar): who you are, how your moves travel, sign in
  useCss("css/play/idoffice.css");
  const cleanups = [];
  const el = rhBar(ctx, cleanups);
  el._off = () => cleanups.forEach((f) => f());
  return el;
}

/** The big "Create my Send ID" button a guest sees where a place's main action would be. */
export const getIdButton = (what = "to take part", cls = "") => {
  // (a guest has no wallet to sign the join with: theirs is the sign-up; an account creates its Send ID right here)
  // (one Send ID, SendRH.com's, where it's set up: everyone's way is Sign in with SendRH.com, guest or account alike)
  const way = idWay(null, { here: () => openJoin() });
  const theirs = way.guest || NET.sendrh;
  return h(`button.btn.btn-gold.verb.verb-big${cls}`, { type: "button", "data-step": "rh-join", "data-tip": theirs ? way.tip : `Everything here needs a Send ID: create yours right here (rhJoin, one wallet signature, then a free sign-in)`, onclick: way.go }, h("span.verb-icon", { "aria-hidden": "true" }, theirs ? way.icon : "🪪"), h("span.verb-label", theirs ? `${way.words} ${what}` : `Create my Send ID ${what}`));
};
/** "Get your Send ID" right here (the shell's join panel: rhJoin, then the free sign-in). */
export function openJoin(onDone) {
  const m = modal("Get your Send ID", h("div.stack", h("p.dim", "Everything in Send Town is done by a Send ID: your @handle, numbered in joining order."), joinPanel({ compact: true, onDone: (r) => (m.close(), onDone?.(r)) })));
  return m;
}

// ---------------------------------------------------------------------------------
// posts: reading, normalising, the store every card on screen shares
// ---------------------------------------------------------------------------------
const POSTS = new Map(); // id -> post
const CARDS = new Map(); // id -> Set(card element)
const MINE = new Map(); // id -> { vote, fire, rocket } for the player's account
const TOKENS = new Map(); // post id -> address[] (from RhPostCreated)
const MEDIA = new Map(); // post id -> its picture's hash (RhPostCreated.media; the zero hash for none)
const CTOKENS = new Map(); // comment id -> address[] (from RhCommentCreated)

function normPost(v) {
  return {
    id: num(v.id),
    author: num(v.author),
    createdAt: num(v.createdAt),
    kind: num(v.kind),
    flags: num(v.flags),
    len: num(v.len),
    comments: num(v.comments),
    score: num(v.score),
    fire: num(v.fire),
    rocket: num(v.rocket),
    link: BigInt(v.link ?? 0),
    space: BigInt(v.space ?? 0),
    hash: String(v.contentHash).toLowerCase(),
  };
}
const gone = (p) => (p.flags & (ITEM.DELETED | ITEM.HIDDEN)) !== 0;
const isPrivate = (p) => (p.flags & ITEM.PRIVATE) !== 0;

/** The $TICKER mentions of posts, from their RhPostCreated events (one read for the lot). */
async function loadTokens(ids) {
  const want = ids.filter((id) => !TOKENS.has(id));
  if (!want.length) return;
  for (let i = 0; i < want.length; i += 30) {
    const part = want.slice(i, i + 30);
    const logs = await rhLogs("RhWallFacet", "RhPostCreated", [part.map(topicNum)]).catch(() => null);
    if (!logs) return;
    for (const id of part) TOKENS.set(id, []);
    for (const l of logs) {
      TOKENS.set(num(l.args.id), [...(l.args.tokens ?? [])].map(String));
      MEDIA.set(num(l.args.id), String(l.args.media ?? ZERO32).toLowerCase());
    }
  }
}
/** Fills a list of posts in: words, authors, the player's own reactions and votes, mentions. */
export async function hydrate(list) {
  const live = list.filter((p) => !gone(p));
  const hashes = live.map((p) => p.hash).filter((x) => x !== ZERO32);
  const me_ = myId();
  const [, , mine] = await Promise.all([
    wordsOf(hashes),
    people(live.map((p) => p.author)),
    me_ ? views(live.map((p) => ["RhSocialViewFacet", "rhSocialMineOn", [p.id, me_]])) : Promise.resolve([]),
    // the mentions and pictures ride in RhPostCreated: read those, then what each picture is to this player
    loadTokens(live.map((p) => p.id)).then(() => pictureInfo(live.filter((p) => p.flags & ITEM.MEDIA).map((p) => MEDIA.get(p.id)).filter(Boolean))),
  ]);
  live.forEach((p, k) => {
    const m = mine[k];
    if (m && ok(m)) MINE.set(p.id, { vote: num(m[0]), fire: Boolean(m[1]), rocket: Boolean(m[2]) });
  });
  for (const p of list) POSTS.set(p.id, p);
  return list;
}
/** A page of the newest posts below `before` (0 = from the newest). */
export async function postsBefore(before, limit = 30) {
  const page = await view("RhSocialViewFacet", "rhSocialPostsBefore", [before, limit]);
  return [...page].map(normPost);
}
/** Posts by id (fresh from the chain). */
export async function postsById(ids) {
  const rs = await views(ids.map((id) => ["RhSocialViewFacet", "rhSocialPostView", [id]]));
  return rs.filter(ok).map(normPost);
}
/** A space's posts, newest first: the ids from the space's RhPostCreated events, the records from the chain. */
export async function postsInSpace(space, limit = 30) {
  const logs = await rhLogs("RhWallFacet", "RhPostCreated", [null, null, topicNum(space)]);
  for (const l of logs) {
    TOKENS.set(num(l.args.id), [...(l.args.tokens ?? [])].map(String));
    MEDIA.set(num(l.args.id), String(l.args.media ?? ZERO32).toLowerCase());
  }
  const ids = logs.map((l) => num(l.args.id)).sort((a, b) => b - a).slice(0, limit);
  return postsById(ids);
}

/**
 * Can the player see this post on a wall? Gone posts never; a private one (a squad or
 * holders-only wall) only when the server gave the player its words (the chain said
 * they may read it); a post whose words never reached the store shows as such.
 */
function visible(p, inSpace = false) {
  if (gone(p)) return false;
  if (isPrivate(p)) return inSpace || WORDS.get(p.hash)?.text !== undefined;
  return true;
}

// ---------------------------------------------------------------------------------
// the post card
// ---------------------------------------------------------------------------------
let chainNow = Math.floor(Date.now() / 1000);
const refreshNow = () => now().then((t) => (chainNow = Number(t) || chainNow)).catch(() => {});
const since = (t) => {
  const s = Math.max(0, chainNow - t);
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const SPACE_LABEL = new Map(); // space -> label, filled by the places that know (halls, squads)
/** A label for a post's space ("🏛️ $FROG Hall"), learnt lazily from the chain. */
async function spaceLabel(space) {
  const k = space.toString();
  if (SPACE_LABEL.has(k)) return SPACE_LABEL.get(k);
  const { kind, id } = splitSpace(space);
  let label = null;
  try {
    if (kind === SPACE.COMMUNITY || kind === SPACE.HOLDERS) {
      const c = await view("RhCommunityViewFacet", "rhCommunity", [id]);
      const t = tokenBy(c.token);
      label = c.sandbox ? "🧪 Sandbox" : `${kind === SPACE.HOLDERS ? "🔒 " : "🏛️ "}${t ? "$" + t.symbol : String(c.token).slice(0, 8) + "…"} ${kind === SPACE.HOLDERS ? "holders" : "Hall"}`;
    } else if (kind === SPACE.SQUAD) {
      const q = await view("RhSquadViewFacet", "rhSquad", [id]);
      label = `🛡️ ${q.name}`;
    }
  } catch {}
  SPACE_LABEL.set(k, label);
  return label;
}

const SHARED = { ctx: null, moderator: false };
const register = (id, el) => (CARDS.has(id) ? CARDS.get(id) : CARDS.set(id, new Set()).get(id)).add(el);
/** Redraws a post's picture on every card of it on screen (it was approved, deleted or taken down). */
function patchPicture(id) {
  for (const el of CARDS.get(id) ?? []) if (el.isConnected) el._picture?.();
}
/** Redraws every card of a post on screen (counts and pressed states) after a change. */
function patch(id) {
  for (const el of CARDS.get(id) ?? []) {
    if (!el.isConnected) {
      CARDS.get(id).delete(el);
      continue;
    }
    el._acts?.();
  }
}

/** A post as a card: author, words, mentions, reactions, votes, replies, and the ⋯ menu. */
export function postCard(p, { pending = false, onGone } = {}) {
  const author = PEOPLE.get(p.author) ?? { id: p.author, cast: -1 };
  const w = WORDS.get(p.hash);
  const card = h(`article.pl-wall-post${pending ? ".is-pending" : ""}`, { "data-post": String(p.id ?? "pending") });
  const tokens = TOKENS.get(p.id) ?? p.tokens ?? [];
  const head = h(
    "header.pl-wall-head",
    h("button.pl-wall-name", { type: "button", "data-tip": `Opens ${nameOfPerson(author)}'s profile: posts, followers and a follow button`, onclick: () => openProfile(p.author) }, h("b", nameOfPerson(author)), author.cast >= 1 || author.handle ? h("small.dim", handleOf(author)) : null),
    h("small.mute.pl-wall-when", { "data-tip": pending ? "Not on chain yet" : `On chain since ${new Date(p.createdAt * 1000).toLocaleString("en-US")}` }, pending ? "now" : since(p.createdAt)),
  );
  if (p.space && p.space !== 0n) {
    const chip = h("span.chip.pl-wall-space", { "data-tip": isPrivate(p) ? "Written on a private wall: the words show only to its members (the chain lists them); the record itself is public" : "Written on a community wall" }, "…");
    head.append(chip);
    spaceLabel(p.space).then((l) => (l ? (chip.textContent = l) : chip.remove()));
  }
  if (p.kind === POST_KIND.CALL) head.append(h("button.chip.gold.btnlike", { type: "button", "data-tip": "A Send Call's post: permanent (its author cannot delete it). Opens the Calls Exchange", onclick: () => SHARED.ctx?.go("calls") }, "📞 Send Call"));
  if (p.kind === POST_KIND.BOARD) head.append(h("span.chip.ice", { "data-tip": "A question on the support board: it earns no XP" }, "🛟 Question"));
  if (p.kind === POST_KIND.ANNOUNCE) head.append(h("span.chip.green", { "data-tip": "An announcement another module posted for its author" }, "📣 Announcement"));
  const media = (p.flags & ITEM.MEDIA) !== 0 ? (MEDIA.get(p.id) ?? p.media ?? null) : null;
  let picture = media ? pictureBlock(p, media, author) : null;
  // a picture-only post: its content hash is the picture's own, with no words behind it
  const wordless = Boolean(media) && p.len === 0 && p.hash === media;

  let body;
  if (wordless) body = null;
  else if (w?.deleted) body = h("p.dim.pl-wall-text", "🪦 Its words were deleted.");
  else if (w?.text !== undefined) body = richText(w.text, tokens);
  else if (isPrivate(p)) body = h("p.dim.pl-wall-text", rhSignedIn() ? "🔒 Only members can read this." : "🔒 Members only: sign in to read the words (the server checks the chain's member list first).");
  else body = h("p.dim.pl-wall-text", { "data-tip": "The chain holds this post's hash, but the content store has no words that match it" }, "… (no words on file for this hash)");
  const extra = w?.text === undefined ? [] : tokens.filter((a) => !w.text.toLowerCase().includes(`$${tokenBy(a)?.symbol?.toLowerCase()}`));
  const mentions = extra.length ? h("div.row.pl-wall-mentions", extra.map(tickerChip)) : null;
  const acts = h("footer.pl-wall-acts");
  const thread = h("div.pl-wall-thread", { hidden: true });
  card.append(h("button.pl-wall-ava-btn", { type: "button", "data-tip": `${nameOfPerson(author)}'s profile`, onclick: () => openProfile(p.author) }, avatarOf(author)), h("div.pl-wall-main", head, body, picture, mentions, pending ? h("small.mute.pl-wall-pending", "⏳ On its way to the chain: only you can see it until it lands") : acts, thread));
  if (pending) return card;

  const drawActs = () => {
    const post = POSTS.get(p.id) ?? p;
    const mine = MINE.get(p.id) ?? { vote: 0, fire: false, rocket: false };
    const own = post.author === myId();
    const btnTo = (cls, tip, label, pressed, onclick, extraAttrs = {}) => h(`button.pl-wall-act.${cls}`, { type: "button", "data-tip": tip, "aria-pressed": pressed === null ? null : String(Boolean(pressed)), onclick, ...extraAttrs }, label);
    const voteUp = btnTo("is-up", own ? "You can't vote on your own post" : "rhSocialVote(+1): an upvote (12 XP to the author). Tap again to clear it", "▲", mine.vote === 1, () => vote(post.id, 1), own ? { disabled: true, title: "You can't vote on your own post" } : {});
    const voteDown = btnTo("is-down", own ? "You can't vote on your own post" : "rhSocialVote(−1): a downvote. Tap again to clear it", "▼", mine.vote === -1, () => vote(post.id, -1), own ? { disabled: true, title: "You can't vote on your own post" } : {});
    clear(
      acts,
      btnTo("is-reply", "Replies (rhSocialComment): read them and add yours", h("span", "💬 ", h("b", String(post.comments))), !thread.hidden, () => toggleThread()),
      btnTo("is-fire", "rhSocialReact(🔥): toggles your fire on this post", h("span", "🔥 ", h("b", String(post.fire))), mine.fire, (e) => react(post.id, false, e.currentTarget)),
      btnTo("is-rocket", "rhSocialReact(🚀): toggles your rocket on this post", h("span", "🚀 ", h("b", String(post.rocket))), mine.rocket, (e) => react(post.id, true, e.currentTarget)),
      h("span.pl-wall-vote", voteUp, h("b.pl-wall-score", { "data-tip": "The post's score: upvotes minus downvotes, kept on chain" }, String(post.score)), voteDown),
      moreMenu(post, () => onGone?.(post)),
    );
  };
  card._acts = drawActs;
  card._picture = () => {
    if (!picture) return;
    const next = pictureBlock(POSTS.get(p.id) ?? p, media, author);
    picture.replaceWith(next);
    picture = next;
  };
  drawActs();
  register(p.id, card);

  let threadLoaded = false;
  const toggleThread = async () => {
    thread.hidden = !thread.hidden;
    drawActs();
    if (!thread.hidden && !threadLoaded) {
      threadLoaded = true;
      clear(thread, h("p.dim", "Reading the replies…"));
      await drawThread(p.id, thread);
    }
  };
  return card;
}

/**
 * A post's picture as this player may see it: the picture (theirs, or approved), or what stands for it while it
 * waits for the owner's review, after it was turned down, or once it is gone. Only a picture uploaded for a post
 * by the post's own author shows (the server confirms the same; another account's hash never borrows it).
 */
function pictureBlock(p, hash, author) {
  if (p.localPicture) return h("figure.pl-wall-pic", h("img.pl-wall-pic-img", { src: p.localPicture, alt: "Your picture, on its way", decoding: "async" }), h("figcaption.pl-wall-pic-note", "⏳ Only you see it until the owner approves it"));
  const v = pictureOf(hash);
  const mine = p.author === myId();
  if (!v || v.use !== "post" || Number(v.author) !== p.author) return h("p.dim.pl-wall-pic-wait", { "data-tip": "The chain holds this post's picture hash, but the game server has no picture for it that this post may show" }, "🖼️ No picture on file");
  if (v.url) {
    const alt = `A picture ${nameOfPerson(author)} posted`;
    const img = h("img.pl-wall-pic-img", { src: v.url, alt, loading: "lazy", decoding: "async", width: v.width, height: v.height });
    return h(
      "figure.pl-wall-pic",
      h("button.pl-wall-pic-btn", { type: "button", "data-tip": "Opens the picture full size", onclick: () => openPicture(v.url, alt) }, img),
      v.status === "pending" ? h("figcaption.pl-wall-pic-note", { "data-tip": "The owner looks at every picture before anyone else sees it" }, mine ? "⏳ Waiting for review: only you see it so far" : "⏳ Waiting for review") : null,
    );
  }
  if (v.status === "pending") return h("p.dim.pl-wall-pic-wait", { "data-tip": "The owner looks at every picture before anyone else sees it" }, "🖼️ A picture is waiting for the owner's review");
  if (v.status === "rejected" && mine) return h("p.dim.pl-wall-pic-wait", `🧹 Your picture wasn't approved${v.reason ? ` (${v.reason})` : ""}, so nobody else sees it`);
  if (v.status === "expired" && mine) return h("p.dim.pl-wall-pic-wait", "🖼️ Nobody reviewed your picture in time, so it was taken off: you can post it again");
  return h("p.dim.pl-wall-pic-wait", v.status === "deleted" ? "🖼️ Its picture was deleted" : "🖼️ Its picture was removed");
}
/** A picture full size, in a sheet. */
export function openPicture(src, alt) {
  modal("Picture", h("div.pl-wall-pic-full", h("img", { src, alt, decoding: "async" })), { wide: true });
}

/** The ⋯ menu: delete your own post (a tombstone), a moderator's hide. */
function moreMenu(post, onGone) {
  const own = post.author === myId();
  const items = [];
  const media = (post.flags & ITEM.MEDIA) !== 0 ? MEDIA.get(post.id) : null;
  const pic = media ? pictureOf(media) : null;
  if (media && pic && !["rejected", "removed", "deleted"].includes(pic.status) && (own || SHARED.moderator))
    items.push(
      confirmButton(own ? "🖼️ Delete the picture" : "🧹 Take the picture down", own ? "Deletes this post's picture for good (the words stay); the chain keeps only its hash" : "A moderator's takedown of this post's picture: the file is deleted at once and its author is told", "Tap again", async () => {
        try {
          await deletePicture(media);
          await pictureInfo([media], { fresh: true });
          toast(own ? "🖼️ Picture deleted" : "🧹 Picture taken down");
          patchPicture(post.id);
        } catch (e) {
          toast(`⛔ ${refusal(e)}`, { kind: "bad" });
        }
      }),
    );
  if (own && post.kind !== POST_KIND.CALL)
    items.push(
      confirmButton("🗑️ Delete", "rhSocialDeletePost: deletes your post. A tombstone stays on chain; its words are deleted from the store and its reactions, votes and replies stop counting", "Tap again to delete", async () => {
        const r = await tap("Delete", () => rhMove("RhWallFacet", "rhSocialDeletePost", [post.id]));
        if (!r) return;
        POSTS.set(post.id, { ...post, flags: post.flags | ITEM.DELETED });
        WORDS.set(post.hash, { deleted: true });
        toast("🪦 Deleted: a tombstone stays on chain, the words are gone");
        onGone?.();
      }),
    );
  if (own && post.kind === POST_KIND.CALL) items.push(h("span.chip", { "data-tip": "rhSocialDeletePost refuses a Send Call's post: calls are permanent" }, "📞 Calls are final"));
  if (SHARED.moderator && !own)
    items.push(
      hideControl("Hide post", (reason) => sendAs("RhWallFacet", "rhSocialHidePost", [post.id, reason]), () => {
        POSTS.set(post.id, { ...post, flags: post.flags | ITEM.HIDDEN });
        onGone?.();
      }),
    );
  if (!items.length) return null;
  const d = h("details.pl-wall-more", h("summary", { "data-tip": "More: delete your own post, or a moderator's hide", "aria-label": "More actions" }, "⋯"), h("div.pl-wall-more-menu", items));
  return d;
}
/** A two-step button: the first tap arms it, the second does it (the site's two-tap ✕). */
export function confirmButton(label, tip, armed, run, { kind = "ghost" } = {}) {
  const b = h(`button.btn.btn-${kind}.btn-sm`, { type: "button", "data-tip": tip }, label);
  let timer = 0;
  b.addEventListener("click", async () => {
    if (!b.classList.contains("is-armed")) {
      b.classList.add("is-armed");
      b.textContent = armed;
      b.className = "btn btn-danger btn-sm is-armed";
      timer = setTimeout(() => {
        b.classList.remove("is-armed");
        b.className = `btn btn-${kind} btn-sm`;
        b.textContent = label;
      }, 4000);
      return;
    }
    clearTimeout(timer);
    b.disabled = true;
    try {
      await run();
    } finally {
      b.disabled = false;
      b.className = `btn btn-${kind} btn-sm`;
      b.textContent = label;
    }
  });
  return b;
}
/** A moderator's takedown: a reason, then the hide (sent from the moderator's own wallet). */
function hideControl(label, send, after) {
  const sel = h("select", { "aria-label": "Reason", "data-tip": "The reason code the chain keeps with the takedown" }, HIDE_REASONS.map(([v, l]) => h("option", { value: String(v) }, l)));
  const b = h("button.btn.btn-danger.btn-sm", { type: "button", "data-tip": `${label}: a moderator's takedown (moderators only; signed in your own wallet, never relayed). Final: the server deletes the words` }, `🧹 ${label}`);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await send(Number(sel.value));
      toast("🧹 Taken down: the words are deleted from the store");
      after?.();
    } catch (e) {
      toast(`⛔ ${label}: ${refusal(e)}`, { kind: "bad" });
    } finally {
      b.disabled = false;
    }
  });
  return h("div.row.pl-wall-hide", sel, b);
}

async function react(id, rocket, at) {
  const before = { ...(MINE.get(id) ?? { vote: 0, fire: false, rocket: false }) };
  const post = POSTS.get(id);
  const key = rocket ? "rocket" : "fire";
  await tap(rocket ? "Rocket" : "Fire", () => rhMove("RhWallFacet", "rhSocialReact", [id, rocket]), {
    optimistic: () => {
      MINE.set(id, { ...before, [key]: !before[key] });
      if (post) POSTS.set(id, { ...post, [key]: Math.max(0, post[key] + (before[key] ? -1 : 1)) });
      patch(id);
      SFX.play(before[key] ? "tap" : "coin");
      if (!before[key] && at) burst(at, { kind: rocket ? "sparks" : "smoke", count: 10 });
    },
    rollback: () => {
      MINE.set(id, before);
      if (post) POSTS.set(id, post);
      patch(id);
    },
    done: (r) => {
      const ev = eventOf(r, "RhReacted");
      if (ev) {
        MINE.set(id, { ...(MINE.get(id) ?? before), [key]: Boolean(ev.on) });
        const cur = POSTS.get(id);
        if (cur) POSTS.set(id, { ...cur, [key]: num(ev.count) });
        patch(id);
      }
      showPoints(r, at);
    },
  });
}
async function vote(id, dir) {
  const before = { ...(MINE.get(id) ?? { vote: 0, fire: false, rocket: false }) };
  const post = POSTS.get(id);
  const next = before.vote === dir ? 0 : dir;
  const at = [...(CARDS.get(id) ?? [])][0]?.querySelector(".pl-wall-score");
  await tap("Vote", () => rhMove("RhWallFacet", "rhSocialVote", [id, next]), {
    optimistic: () => {
      MINE.set(id, { ...before, vote: next });
      if (post) POSTS.set(id, { ...post, score: post.score - before.vote + next });
      patch(id);
      SFX.play("tap");
    },
    rollback: () => {
      MINE.set(id, before);
      if (post) POSTS.set(id, post);
      patch(id);
    },
    done: (r) => {
      const ev = eventOf(r, "RhVoted");
      if (ev) {
        MINE.set(id, { ...(MINE.get(id) ?? before), vote: num(ev.vote) });
        const cur = POSTS.get(id);
        if (cur) POSTS.set(id, { ...cur, score: num(ev.score) });
        patch(id);
        if (at) pulse(at);
      }
      showPoints(r, at);
    },
  });
}

// --- replies ---------------------------------------------------------------------------------
async function drawThread(postId, box) {
  let list = [];
  let total = 0;
  try {
    const [page, t] = await view("RhSocialViewFacet", "rhSocialCommentsOf", [postId, 0, 100]);
    total = num(t);
    list = [...page].map((c) => ({ id: num(c.id), post: num(c.post), author: num(c.author), createdAt: num(c.createdAt), flags: num(c.flags), len: num(c.len), hash: String(c.contentHash).toLowerCase() }));
  } catch (e) {
    return clear(box, h("p.dim", `Couldn't read the replies: ${refusal(e)}`));
  }
  const shown = list.filter((c) => !(c.flags & ITEM.HIDDEN));
  const [, , logs] = await Promise.all([wordsOf(shown.map((c) => c.hash)), people(shown.map((c) => c.author)), shown.length ? rhLogs("RhWallFacet", "RhCommentCreated", [null, topicNum(postId)]).catch(() => []) : []]);
  for (const l of logs) CTOKENS.set(num(l.args.id), [...(l.args.tokens ?? [])].map(String));
  const rows = h("ol.pl-wall-replies");
  const draw = () =>
    clear(
      rows,
      shown.length
        ? shown.map((c) => commentRow(c, () => {
            shown.splice(shown.indexOf(c), 1);
            draw();
          }))
        : h("li.dim.pl-wall-empty-li", "No replies yet. Be the first."),
    );
  draw();
  const input = h("textarea.pl-wall-input", { rows: 2, maxlength: 600, placeholder: "Post your reply", "aria-label": "Your reply", "data-tip": `Your reply: at most ${COMMENT_MAX} characters. $TICKERs become chips` });
  const count = h("small.mute.pl-wall-count", `0 / ${COMMENT_MAX}`);
  input.addEventListener("input", () => {
    const n = input.value.trim().length;
    count.textContent = `${n} / ${COMMENT_MAX}`;
    count.classList.toggle("bad", n > COMMENT_MAX);
  });
  const send = verb("Reply", "rhWrite(\"comment\") stores your words, then rhSocialComment puts their hash on chain (24 XP). Relayed when you are signed in", async () => {
    const text = input.value.trim();
    if (!myId()) throw refuse("You need a Send ID to reply: the Send ID Office makes one.");
    if (!text) throw refuse("Write something first.");
    if (text.length > COMMENT_MAX) throw refuse(`A reply is at most ${COMMENT_MAX} characters (this one is ${text.length}).`);
    if (!(await ensureSession())) throw refuse("Sign in to SendRH first (one signature): your words are stored under your Send ID.");
    const w = await rhWrite("comment", { text }, POSTS.get(postId)?.space ?? 0n);
    remember(w.hash, text);
    const mine = { id: 0, post: postId, author: myId(), createdAt: chainNow, flags: 0, hash: String(w.hash).toLowerCase(), pending: true, tokens: mentionsIn(text) };
    const row = commentRow(mine);
    rows.querySelector(".pl-wall-empty-li")?.remove();
    rows.append(row);
    input.value = "";
    count.textContent = `0 / ${COMMENT_MAX}`;
    try {
      const r = await rhAct("RhWallFacet", "rhSocialComment", [postId, w.hash, w.bytes, mentionsIn(text)]);
      const ev = eventOf(r, "RhCommentCreated");
      const c = ev ? await view("RhSocialViewFacet", "rhSocialCommentView", [ev.id]) : null;
      const real = c ? { id: num(c.id), post: postId, author: num(c.author), createdAt: num(c.createdAt), flags: num(c.flags), len: num(c.len), hash: String(c.contentHash).toLowerCase(), tokens: mine.tokens } : { ...mine, pending: false };
      shown.push(real);
      row.replaceWith(commentRow(real));
      const cur = POSTS.get(postId);
      if (cur) POSTS.set(postId, { ...cur, comments: cur.comments + 1 });
      patch(postId);
      showPoints(r, send);
      return r;
    } catch (e) {
      row.remove();
      input.value = text;
      throw e;
    }
  }, { icon: "💬", kind: "primary", fn: "RhWallFacet.rhSocialComment", sound: "success", done: "Reply posted" });
  clear(box, total > 100 ? h("small.mute", `Showing the first 100 of ${total} replies.`) : null, rows, h("div.pl-wall-reply-box", input, h("div.row.between", count, send)));
}
function commentRow(c, onGone) {
  const p = PEOPLE.get(c.author) ?? { id: c.author, cast: -1 };
  const w = WORDS.get(c.hash);
  const li = h(`li.pl-wall-reply${c.pending ? ".is-pending" : ""}`);
  li.append(
    h("button.pl-wall-ava-btn", { type: "button", "data-tip": `${nameOfPerson(p)}'s profile`, onclick: () => openProfile(c.author) }, avatarOf(p, "sm")),
    h(
      "div.pl-wall-main",
      h("header.pl-wall-head", h("b", nameOfPerson(p)), h("small.dim", handleOf(p)), h("small.mute", c.pending ? "sending…" : since(c.createdAt))),
      w?.text !== undefined ? richText(w.text, CTOKENS.get(c.id) ?? c.tokens ?? []) : h("p.dim.pl-wall-text", w?.deleted ? "🪦 Its words were deleted." : "… (no words on file for this hash)"),
      SHARED.moderator && !c.pending && c.author !== myId()
        ? hideControl("Hide reply", (reason) => sendAs("RhWallFacet", "rhSocialHideComment", [c.id, reason]), () => onGone?.())
        : null,
    ),
  );
  return li;
}

// ---------------------------------------------------------------------------------
// the composer
// ---------------------------------------------------------------------------------
/**
 * What's happening? A text box with a live character count, $TICKER chips, and the
 * Post verb: rhWrite("post") stores the words, a relayed rhSocialPost puts their hash on
 * chain. `space` is the wall it writes on (0 the Send Wall); `board` asks the support board.
 */
export function composer({ ctx, space = 0n, board = false, placeholder, big = true, label, onPending, onPosted, onFailed, castAfter = true, step } = {}) {
  const input = h("textarea.pl-wall-input.pl-wall-compose-input", { rows: 3, maxlength: 1000, placeholder: placeholder ?? (board ? "Ask the community a question…" : "What's happening in Send Town?"), "aria-label": board ? "Your question" : "Your post", "data-tip": `Your ${board ? "question" : "post"}: at most ${POST_MAX} characters. Type $ROCKET, $FROG, $DDOG or $SEND to mention a token (three at most)` });
  const count = h("small.mute.pl-wall-count", `0 / ${POST_MAX}`);
  const chips = h("div.row.pl-wall-compose-chips");
  const drawChips = () => {
    const text = input.value;
    const n = text.trim().length;
    count.textContent = `${n} / ${POST_MAX}`;
    count.classList.toggle("bad", n > POST_MAX);
    const m = mentionsIn(text);
    clear(chips, m.length ? [h("small.mute", "Mentions:"), ...m.map((a) => h("span.chip.green", { "data-tip": "This token goes on chain with your post (rhSocialPost tokens)" }, `$${tokenBy(a)?.symbol}`))] : null);
  };
  input.addEventListener("input", drawChips);
  // a picture: picked, drawn again in the browser, sent with the post (sendrh/media.js); others see it once the owner approves it
  let pic = null; // { prepared, hash? }
  const fileIn = h("input.pl-wall-file", { type: "file", accept: PICTURE_ACCEPT, hidden: true, "aria-label": "Pick a picture", tabindex: "-1" });
  const picBox = h("div.pl-wall-compose-pic", { hidden: true });
  const drawPic = () => {
    picBox.hidden = !pic;
    clear(
      picBox,
      pic
        ? [
            h("img", { src: pic.prepared.url, alt: "The picture you picked" }),
            h("button.pl-wall-pic-x", { type: "button", "aria-label": "Take the picture off this post", "data-tip": "Takes the picture off this post", onclick: () => (dropPrepared(pic.prepared), (pic = null), drawPic()) }, "✕"),
            h("small.dim", `${pic.prepared.width}×${pic.prepared.height} · only you see it until the owner approves it`),
          ]
        : null,
    );
  };
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files?.[0];
    fileIn.value = "";
    if (!f) return;
    try {
      const prepared = await preparePicture(f, "post");
      dropPrepared(pic?.prepared);
      pic = { prepared };
      drawPic();
    } catch (e) {
      toast(`⛔ ${e.message ?? e}`, { kind: "bad", ms: 5200 });
    }
  });
  const picBtn = h("button.btn.btn-ghost.btn-sm.pl-wall-picbtn", { type: "button", "data-tip": "Add a picture: PNG, JPEG, WebP or GIF (its first frame). The game server redraws it from its pixels alone (no location or camera data survives), and nobody else sees it until the owner approves it", onclick: () => fileIn.click() }, "🖼️ Picture");
  const me_ = h("span.pl-wall-compose-ava");
  person(myId()).then((p) => clear(me_, myId() ? avatarOf(p) : h("span.pl-wall-ava", "🪪"))).catch(() => {});
  const post = verb(label ?? (board ? "Ask" : "Post"), board
    ? "rhWrite(\"post\") stores your question, then rhSocialPost(…, board = true) puts its hash on the support board. Questions earn no XP. Relayed (no pop-up) when you are signed in"
    : "rhWrite(\"post\") stores your words, then rhSocialPost puts their salted hash on chain: 75 XP (150 more for your first). Relayed (no pop-up) when you are signed in", async () => {
    const text = input.value.trim();
    if (!myId()) throw refuse("You need a Send ID to post: the Send ID Office makes one (one wallet signature).");
    if (!text && !pic) throw refuse("Write something or add a picture first.");
    if (text.length > POST_MAX) throw refuse(`A post is at most ${POST_MAX} characters (this one is ${text.length}).`);
    if (!(await ensureSession())) throw refuse("Sign in to SendRH first (one signature): your words are stored under your Send ID.");
    // the picture first (a refusal, a cap, leaves the words untouched), then the words
    const sent = pic;
    if (sent && !sent.hash) sent.hash = (await uploadPicture(sent.prepared)).hash;
    const media = sent ? String(sent.hash).toLowerCase() : ZERO32;
    const w = text ? await rhWrite("post", { text }, space) : null;
    if (w) remember(w.hash, text);
    // a picture with no words: the post's content hash is the picture's own, its length 0
    const hash = w ? String(w.hash).toLowerCase() : media;
    const bytes = w ? w.bytes : 0;
    const tokens = mentionsIn(text);
    const pend = { id: 0, author: myId(), createdAt: chainNow, kind: board ? POST_KIND.BOARD : POST_KIND.WALL, flags: sent ? ITEM.MEDIA : 0, len: bytes, comments: 0, score: 0, fire: 0, rocket: 0, link: 0n, space: BigInt(space), hash, tokens, media, localPicture: sent?.prepared.url };
    const pendingCard = onPending?.(pend);
    input.value = "";
    drawChips();
    pic = null;
    drawPic();
    try {
      const r = await rhAct("RhWallFacet", "rhSocialPost", [hash, bytes, media, space, board, tokens]);
      const ev = eventOf(r, "RhPostCreated");
      const [real] = ev ? await postsById([num(ev.id)]) : [];
      if (real) {
        TOKENS.set(real.id, tokens);
        MEDIA.set(real.id, media);
        await hydrate([real]);
      }
      onPosted?.(real ?? null, pendingCard, r);
      showPoints(r, post);
      if (sent) setTimeout(() => dropPrepared(sent.prepared), 4000); // the real card loads it from the server
      return { r, real };
    } catch (e) {
      onFailed?.(pendingCard);
      input.value = text;
      drawChips();
      if (sent) ((pic = sent), drawPic()); // kept, with its hash: a retry doesn't send it again
      throw e;
    }
  }, {
    icon: board ? "🛟" : "📣",
    big,
    kind: "primary",
    fn: "RhWallFacet.rhSocialPost",
    step,
    xp: 12,
    sound: "success",
    done: board ? "Question on the board" : "Posted on chain",
    fx: "sparks",
    after: (res) => {
      if (castAfter && res?.real && !board) castCheers(res.real.id);
    },
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) post.click();
  });
  // no Send ID yet: the one useful step is the Send ID Office (the big button must be able to succeed)
  const main = myId()
    ? post
    : getIdButton("to post", ".pl-wall-getid");
  if (myId() && !rhSignedIn()) post.querySelector(".verb-label")?.after(h("small.verb-sub", "signs you in first: 1 signature, no gas"));
  return h("div.pl-wall-composer", h("div.pl-wall-compose-row", me_, input), picBox, fileIn, h("div.row.between.pl-wall-compose-foot", h("div.row", myId() ? picBtn : null, count, chips), main));
}
/** After the player's post lands: one of the cast who already has a Send ID cheers it (a 🚀 from their own wallet). */
async function castCheers(postId) {
  try {
    const ready = [];
    for (const i of castIndexes()) if (await castAccount(i)) ready.push(i);
    if (!ready.length) return;
    const i = pick(ready);
    await castReact(i, postId, true);
    const cur = POSTS.get(postId);
    if (cur) POSTS.set(postId, { ...cur, rocket: cur.rocket + 1 });
    patch(postId);
    toast(`${CAST[i].emoji} ${CAST[i].name()} reacted 🚀 to your post`, { kind: "good" });
  } catch {}
}

// ---------------------------------------------------------------------------------
// the feed
// ---------------------------------------------------------------------------------
const TABS = [
  { id: "top", label: "🔥 Top", tip: "The best of the latest 150 posts: highest score first, then newest (score is upvotes minus downvotes, on chain)" },
  { id: "new", label: "🆕 New", tip: "Every post, newest first (rhSocialPostsBefore, 30 a page)" },
  { id: "following", label: "🤝 Frens", tip: "Posts by your Frens and the people you sent Fren requests (your follows, from RhFollowed events; their posts from rhSocialPostsByAuthor)" },
  { id: "board", label: "🛟 Support board", tip: "Questions for the community: they earn no XP, and live apart from the wall" },
];

/**
 * A feed. On the Send Wall (`space` null) it has the four tabs and the composer; on a
 * community or squad wall (`space` given) it lists that space's posts with a composer
 * bound to it. `canPost` (async) decides whether the composer is offered there.
 */
export function feed({ ctx, space = null, tabs = space === null, startTab = "new", emptyText, canPost, lockedText, step, composerLabel } = {}) {
  SHARED.ctx = ctx;
  goTo = (where, sym) => ctx.go(where, null, sym ? { pick: sym } : {});
  let tab = startTab;
  let cursor = 0; // the next page's `before`
  let exhausted = false;
  let newest = 0;
  let loading = false;
  const shown = new Set();
  const root = h("div.pl-wall-feed");
  const tabRow = tabs ? h("div.pl-wall-tabs", { role: "tablist", "aria-label": "Feeds" }) : null;
  const compBox = h("div.pl-wall-compose-box");
  const pill = h("button.chip.btnlike.pl-wall-newpill", { type: "button", hidden: true, "data-tip": "New posts landed on chain: show them", onclick: () => reload() }, "");
  const list = h("div.pl-wall-list", { "aria-live": "polite" });
  const more = h("button.btn.btn-ghost.btn-sm.pl-wall-more-btn", { type: "button", hidden: true, "data-tip": "Reads the next 30 posts from the chain (rhSocialPostsBefore)", onclick: () => loadMore() }, "Load older posts");
  const note = h("small.mute.pl-wall-note");
  root.append(...[tabRow, compBox, pill, list, more, note].filter(Boolean));

  const skeleton = () => clear(list, [0, 1, 2].map(() => h("div.pl-wall-post.is-skeleton", { "aria-hidden": "true" }, h("span.pl-wall-ava"), h("div.pl-wall-main", h("i"), h("i"), h("i.short")))));
  const drawTabs = () =>
    tabRow &&
    clear(tabRow, TABS.map((t) => h("button.chip.btnlike.pl-wall-tab", { type: "button", role: "tab", "aria-selected": String(t.id === tab), "aria-pressed": String(t.id === tab), "data-tip": t.tip, onclick: () => ((tab = t.id), SFX.play("select"), drawTabs(), drawComposer(), reload()) }, t.label)));

  const placeCard = (post, { top = false } = {}) => {
    const card = postCard(post, { onGone: () => card.remove() });
    if (top) list.prepend(card);
    else list.append(card);
    shown.add(post.id);
    return card;
  };
  const drawComposer = async () => {
    const board = tab === "board";
    // canPost may answer at once or with a promise (Community Halls passes either)
    const allowed = space === null ? true : canPost ? await Promise.resolve().then(canPost).catch(() => false) : true;
    clear(
      compBox,
      allowed
        ? composer({
            ctx,
            space: space ?? 0n,
            board,
            step,
            label: composerLabel,
            onPending: (p) => {
              list.querySelector(".pl-wall-empty")?.remove();
              const c = postCard(p, { pending: true });
              list.prepend(c);
              return c;
            },
            onPosted: (real, pendingCard) => {
              if (real && visible(real, space !== null)) {
                const c = postCard(real, { onGone: () => c.remove() });
                shown.add(real.id);
                newest = Math.max(newest, real.id);
                pendingCard?.replaceWith(c);
                c.classList.add("is-new");
              } else pendingCard?.remove();
            },
            onFailed: (pendingCard) => pendingCard?.remove(),
          })
        : h("p.msg.warn.pl-wall-locked", "🔒 ", (typeof lockedText === "function" ? await lockedText().catch(() => null) : lockedText) ?? "Only members who hold the gate now can write here. Join (or join again to re-check) to post."),
    );
  };

  let again = false;
  /** Loads posts for the tab (or space) from scratch (a reload asked for mid-load runs right after). */
  async function reload() {
    if (loading) return void (again = true);
    loading = true;
    again = false;
    pill.hidden = true;
    shown.clear();
    cursor = 0;
    exhausted = false;
    skeleton();
    refreshNow();
    try {
      const posts = await fetchFirst();
      clear(list);
      for (const p of posts) placeCard(p);
      if (!posts.length) list.append(emptyState());
    } catch (e) {
      clear(list, errorBox("Couldn't read the wall", refusal(e), { retry: () => reload() }));
    } finally {
      loading = false;
      more.hidden = exhausted || tab === "top" || tab === "following" || space !== null;
      if (again) reload();
    }
  }
  async function loadMore() {
    if (loading || exhausted) return;
    loading = true;
    more.disabled = true;
    try {
      const posts = await fetchPage();
      for (const p of posts) if (!shown.has(p.id)) placeCard(p);
    } finally {
      loading = false;
      more.disabled = false;
      more.hidden = exhausted;
    }
  }
  /** Walks pages of the newest posts until a screenful passes the tab's filter. */
  async function fetchPage(want = 10, maxPages = 4) {
    const out = [];
    for (let k = 0; k < maxPages && out.length < want && !exhausted; k++) {
      const page = await postsBefore(cursor, 30);
      if (!page.length) {
        exhausted = true;
        break;
      }
      newest = Math.max(newest, page[0]?.id ?? 0);
      cursor = page[page.length - 1].id;
      if (cursor <= 1) exhausted = true;
      const pass = page.filter((p) => (tab === "board" ? p.kind === POST_KIND.BOARD : p.kind !== POST_KIND.BOARD));
      await hydrate(pass);
      out.push(...pass.filter((p) => visible(p)));
    }
    return out;
  }
  async function fetchFirst() {
    if (space !== null) {
      const posts = await postsInSpace(space, 40);
      newest = posts[0]?.id ?? 0;
      exhausted = true;
      await hydrate(posts);
      return posts.filter((p) => visible(p, true));
    }
    if (tab === "top") {
      const all = [];
      for (let k = 0; k < 5 && !exhausted; k++) {
        const page = await postsBefore(cursor, 30);
        if (!page.length) break;
        if (!k) newest = page[0].id;
        cursor = page[page.length - 1].id;
        if (cursor <= 1) exhausted = true;
        all.push(...page.filter((p) => p.kind !== POST_KIND.BOARD && !gone(p)));
      }
      // rank first, then read words and your reactions for the ones that can show (not all 150)
      const ranked = all.sort((a, b) => b.score - a.score || b.id - a.id).slice(0, 45);
      await hydrate(ranked);
      note.textContent = all.length >= 120 ? "Top ranks the latest 150 posts by score." : "";
      return ranked.filter((p) => visible(p)).slice(0, 30);
    }
    if (tab === "following") {
      note.textContent = "";
      if (!myId()) return [];
      const { following } = await graphOf(myId());
      if (!following.size) return [];
      const ids = [...following].slice(0, 40);
      const pages = await views(ids.map((a) => ["RhSocialViewFacet", "rhSocialPostsByAuthor", [a, 0, 10]]));
      const all = pages.filter(ok).flatMap((r) => [...r[0]].map(normPost)).filter((p) => p.kind !== POST_KIND.BOARD);
      await hydrate(all);
      return all.filter((p) => visible(p)).sort((a, b) => b.id - a.id).slice(0, 40);
    }
    note.textContent = "";
    return fetchPage(10, 4);
  }
  function emptyState() {
    if (space !== null) return h("div.pl-wall-empty", h("b", "No posts on this wall yet."), h("p.dim", emptyText ?? "Write the first one: members see it here."));
    if (tab === "following")
      return h("div.pl-wall-empty", h("b", myId() ? "No Frens yet." : "Add Frens to fill this tab."), h("p.dim", "Tap a name on any post and press ＋ Add Fren, or meet everyone at Frens Plaza."), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Walks to Frens Plaza: profiles and Fren buttons", onclick: () => ctx.go("plaza") }, "Find people →"));
    if (tab === "board") return h("div.pl-wall-empty", h("b", "No questions on the support board."), h("p.dim", "Ask one above: it earns no XP, but someone will answer."));
    return h("div.pl-wall-empty", h("b", "The wall is quiet."), h("p.dim", "Post the first words above, or wake the town: the cast will post a few lines of their own."), wakeVerb(ctx, () => reload()));
  }

  /** After any action and on the 15 s tick: fresh counts for the cards on screen, and a pill when new posts landed. */
  const sync = async (o) => {
    if (!root.isConnected || loading || (o?.tick && document.hidden)) return;
    try {
      refreshNow();
      // the cards near the top: counts there move most, and the node is shared
      const ids = [...shown].slice(0, 20);
      const fresh = await postsById(ids);
      const me_ = myId();
      const mine = me_ ? await views(ids.map((id) => ["RhSocialViewFacet", "rhSocialMineOn", [id, me_]])) : [];
      fresh.forEach((p) => {
        if (gone(p)) {
          for (const el of CARDS.get(p.id) ?? []) el.remove();
          shown.delete(p.id);
        }
        POSTS.set(p.id, p);
      });
      ids.forEach((id, k) => mine[k] && ok(mine[k]) && MINE.set(id, { vote: num(mine[k][0]), fire: Boolean(mine[k][1]), rocket: Boolean(mine[k][2]) }));
      ids.forEach(patch);
      // pictures still waiting for review: asked again, and redrawn once the owner decided
      const waiting = ids.filter((id) => pictureOf(MEDIA.get(id))?.status === "pending");
      if (waiting.length) {
        const before = new Map(waiting.map((id) => [id, pictureOf(MEDIA.get(id))?.status]));
        await pictureInfo(waiting.map((id) => MEDIA.get(id)), { fresh: true });
        for (const id of waiting) if (pictureOf(MEDIA.get(id))?.status !== before.get(id)) patchPicture(id);
      }
      if (space === null) {
        const [top] = await postsBefore(0, 1);
        const landed = top && top.id > newest ? top.id - newest : 0;
        pill.hidden = !landed || tab === "board";
        pill.textContent = landed === 1 ? "↑ 1 new post" : `↑ ${landed} new posts`;
      }
    } catch {}
  };
  G.refreshers.add(sync);
  // a new account (joined, or another wallet) re-reads the feed; signing in mid-post must not wipe the post in flight
  let who = myId();
  const off = onRh(() => {
    if (myId() === who) return;
    who = myId();
    drawComposer();
    reload();
  });
  root._cleanup = () => (G.refreshers.delete(sync), off());
  drawTabs();
  drawComposer();
  reload();
  root.reload = reload;
  return root;
}

/** Wake up the town: up to three of the cast (joining SendRH first if they must) post a line each. */
export function wakeVerb(ctx, after) {
  return verb("Wake up the town", "Three of the cast post a line each from their own wallets (rhSocialPost; a cast member without a Send ID joins first with rhJoin). On the testnet the game server signs for them: no pop-up for you", async () => {
    const who = castIndexes().sort(() => Math.random() - 0.5).slice(0, 3);
    let posted = 0;
    for (const i of who) {
      await castPost(i);
      posted++;
    }
    return posted;
  }, { icon: "📣", kind: "ghost", xp: 5, done: "The cast is posting", fx: "confetti", after: () => after?.() });
}

// ---------------------------------------------------------------------------------
// follow buttons and profile sheets
// ---------------------------------------------------------------------------------
const FOLLOWS = new Map(); // account -> following (bool), the player's view
const FOLLOWED_BY = new Map(); // account -> follows the player (bool): with FOLLOWS, the Fren state
/** Is the player following `account`? (rhSocialFollowSince, cached until a follow move) */
export async function followsOf(accounts) {
  const me_ = myId();
  if (!me_) return new Map();
  const want = accounts.filter((a) => a !== me_ && !FOLLOWS.has(a));
  if (want.length) {
    const rs = await views(want.map((a) => ["RhSocialViewFacet", "rhSocialFollowSince", [me_, a]]));
    want.forEach((a, k) => FOLLOWS.set(a, ok(rs[k]) && num(rs[k]) > 0));
  }
  return new Map(accounts.map((a) => [a, Boolean(FOLLOWS.get(a))]));
}
/** Does `account` follow the player? (rhSocialFollowSince the other way, cached a page) */
async function followedBy(account) {
  const me_ = myId();
  if (!me_ || account === me_) return false;
  if (!FOLLOWED_BY.has(account)) FOLLOWED_BY.set(account, await view("RhSocialViewFacet", "rhSocialFollowSince", [account, me_]).then((v) => num(v) > 0).catch(() => false));
  return FOLLOWED_BY.get(account);
}
/** Tells the follow buttons on screen what a follow move did (for moves sent outside them). */
export const markFollowing = (account, on) => FOLLOWS.set(Number(account), Boolean(on));
/**
 * The Fren button (SendRH.com's, owner 2026-12-04: "Make all follows Frens"): a follow is a Fren request, a follow back
 * accepts it, both ways and you're Frens. Its four states and words are SendRH.com's (public/upage.js FREN_UI); taking a
 * request back and unfrenning ask for a second tap, as there. rhSocialFollow toggles the follow on chain, instantly.
 */
export const FREN_UI = {
  none: ["＋ Add Fren", "Sends them a Fren request (rhSocialFollow: 18 XP to you, 15 to them, once per pair); once they follow back, you're Frens and their posts show in your Frens feed"],
  requested: ["⏳ Requested", "Your Fren request is waiting for them; press twice to take it back"],
  incoming: ["✓ Accept Fren", "They asked to be Frens: press to accept (rhSocialFollow, 18 XP to you)"],
  frens: ["🤝 Frens", "You're Frens; press twice to unfren"],
};
export const frenState = (mine, theirs) => (mine ? (theirs ? "frens" : "requested") : theirs ? "incoming" : "none");
export function followButton(account, { onChange, size = "sm" } = {}) {
  const b = h(`button.btn.btn-${size === "sm" ? "primary" : "primary"}.btn-sm.pl-wall-follow`, { type: "button", "data-tip": FREN_UI.none[1] }, FREN_UI.none[0]);
  let theirs = false;
  let armed = 0;
  const draw = (on) => {
    const [label, tip] = FREN_UI[frenState(on, theirs)];
    b.textContent = label;
    b.dataset.tip = tip;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
  };
  if (account === myId()) {
    b.disabled = true;
    b.textContent = "You";
    b.title = "That's you";
    b.dataset.tip = "That's you";
    return b;
  }
  Promise.all([followsOf([account]), followedBy(account)]).then(([m, t]) => ((theirs = t), draw(Boolean(m.get(account)))));
  b.addEventListener("click", async () => {
    const was = Boolean(FOLLOWS.get(account));
    if (was && Date.now() > armed) {
      // taking a request back or unfrenning: a second tap within 4 s, as on SendRH.com
      armed = Date.now() + 4000;
      b.textContent = theirs ? "Tap again to unfren" : "Tap again to take it back";
      setTimeout(() => Date.now() >= armed && draw(Boolean(FOLLOWS.get(account))), 4100);
      return;
    }
    armed = 0;
    b.disabled = true;
    await tap(was ? (theirs ? "Unfren" : "Take back the request") : theirs ? "Accept Fren" : "Add Fren", () => rhMove("RhGraphFacet", "rhSocialFollow", [account]), {
      optimistic: () => (FOLLOWS.set(account, !was), draw(!was), SFX.play(was ? "tap" : "coin")),
      rollback: () => (FOLLOWS.set(account, was), draw(was)),
      done: (r) => {
        const ev = eventOf(r, "RhFollowed");
        const on = ev ? Boolean(ev.on) : !was;
        FOLLOWS.set(account, on);
        if (!on) forgetAlert(account); // the server drops the switch with the follow
        draw(on);
        if (on) burst(b, { kind: "hearts", count: 12 });
        showPoints(r, b);
        onChange?.(on, ev ? num(ev.followers) : null);
      },
    });
    b.disabled = false;
  });
  return b;
}

/**
 * 🔔 "Tell me when they post": a switch on a follow, kept private by the game server; their new posts ring the
 * bell (rate-limited). Shown only to a signed-in player who follows them; `following` false hides it.
 */
export function alertButton(account, { following } = {}) {
  account = Number(account);
  const b = h("button.btn.btn-ghost.btn-sm.pl-wall-alert", { type: "button", hidden: true, "aria-pressed": "false", "data-tip": "Tell me when they post: their new posts ring your 🔔 (at most a few an hour). Only you know it's on: the game server keeps it, never the chain" }, "🔕 Notify me");
  const draw = (on) => {
    b.textContent = on ? "🔔 Notifying" : "🔕 Notify me";
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", on ? "Post alerts on: tap to stop them" : "Notify me when they post");
  };
  const show = async (isFollowing) => {
    b.hidden = !(rhSignedIn() && myId() && account !== myId() && isFollowing);
    if (!b.hidden) draw((await myAlerts().catch(() => new Set())).has(account));
  };
  b.addEventListener("click", async () => {
    const was = b.getAttribute("aria-pressed") === "true";
    b.disabled = true;
    draw(!was);
    try {
      draw(await setAlert(account, !was));
      SFX.play(was ? "tap" : "coin");
      toast(was ? "🔕 Post alerts off" : `🔔 You'll hear when they post`, { kind: was ? "" : "good" });
    } catch (e) {
      draw(was);
      toast(`⛔ ${refusal(e)}`, { kind: "bad", ms: 5200 });
    } finally {
      b.disabled = false;
    }
  });
  b.follow = (on) => show(on);
  if (following === undefined) followsOf([account]).then((m) => show(Boolean(m.get(account)))).catch(() => {});
  else show(following);
  return b;
}

/** A person's profile card: avatar, handle, Send ID, counts and a follow button (X's profile header). */
export async function profileCard(account, { compact = false, onFollow } = {}) {
  useCss("css/play/wall.css");
  const [p, prof] = await Promise.all([person(account), view("RhSocialViewFacet", "rhSocialProfile", [account]).catch(() => null)]);
  const n = (k, i) => num(prof?.[k] ?? prof?.[i]);
  const counts = h(
    "div.pl-wall-counts",
    [["Posts", n("posts", 0), "Live posts outside private walls (rhSocialProfile.posts)"], ["Followers", n("followers", 2), "Accounts following them"], ["Following", n("following", 3), "Accounts they follow"], ["Reactions", n("reactionsReceived", 4), "🔥 and 🚀 their live posts received"]].map(([l, v, tip]) => h("span", { "data-tip": tip }, h("b", v.toLocaleString("en-US")), " ", h("small.dim", l))),
  );
  const followers = counts.children[1]?.querySelector("b");
  const bell = alertButton(account);
  const big = p.rhPicture ?? p.picture;
  const picture = big ? h("button.pl-wall-ava-btn", { type: "button", "data-tip": "Opens their profile picture full size", onclick: () => openPicture(big, `${nameOfPerson(p)}'s profile picture`) }, avatarOf(p, "lg")) : avatarOf(p, "lg");
  return h(
    `div.pl-wall-profile${compact ? ".is-compact" : ""}`,
    h("div.pl-wall-profile-top", picture, h("div.pl-wall-profile-names", h("b.pl-wall-profile-name", nameOfPerson(p)), h("small.dim", NET.sendrh ? handleOf(p) : `${handleOf(p)} · Send ID #${account}`), p.cast >= 1 ? h("small.mute", CAST[p.cast].role) : null), h("div.pl-wall-profile-btns", followButton(account, { onChange: (on, total) => (total !== null && followers ? (followers.textContent = total.toLocaleString("en-US")) : null, bell.follow(on), onFollow?.(on)) }), bell)),
    counts,
    p.readOnly ? h("span.chip.red", { "data-tip": "A read-only sanction: they can't post, react or follow until it ends" }, "🔇 Read-only") : null,
    sendrhLine(account),
  );
}
/** SendRH.com on a profile: your own shows the connect button or ✓ Connected; anyone else's the read-only badge when they're connected. */
function sendrhLine(account) {
  if (!NET.sendrh) return null;
  if (account === myId()) return canConnect() ? connectCard({ compact: true }) : null;
  const slot = h("div.row.pl-wall-sendrh");
  badgesOf([account]).then((m) => clear(slot, badgeChip(m.get(account)))).catch(() => {});
  return slot;
}
/** The profile sheet: the card, their Conviction Plays and their latest posts. */
export async function openProfile(account) {
  useCss("css/play/wall.css"); // the sheet opens from any place (the Send ID Office, the Lodge…), not only the Wall's
  const body = h("div.stack.pl-wall-sheet", h("p.dim", "Reading their profile from the chain…"));
  modal("Profile", body, { wide: true });
  return readProfile(account, body);
}
/** Fills a profile sheet (and again, from its "Try again"). */
async function readProfile(account, body) {
  try {
    const [card, pageR, pinsR] = await Promise.all([
      profileCard(account),
      view("RhSocialViewFacet", "rhSocialPostsByAuthor", [account, 0, 10]),
      view("RhSocialViewFacet", "rhSocialPins", [account]).catch(() => []),
    ]);
    const posts = [...pageR[0]].map(normPost).filter((p) => p.kind !== POST_KIND.BOARD);
    await hydrate(posts);
    const visibleOnes = posts.filter((p) => visible(p));
    const pins = [...pinsR];
    clear(
      body,
      card,
      pins.length ? h("div.row.pl-wall-pins", h("small.mute", "📌 Conviction Plays:"), pins.map((x) => tickerChip(x.token))) : null,
      h("h4.pl-wall-sub", `Latest posts (${num(pageR[2])} written in all)`),
      visibleOnes.length ? h("div.pl-wall-list", visibleOnes.map((p) => postCard(p))) : h("p.dim", "No posts to show yet."),
    );
  } catch (e) {
    clear(body, errorBox("Couldn't read this profile", refusal(e), { retry: () => readProfile(account, body) }));
  }
}

// ---------------------------------------------------------------------------------
// moderator status (shown on content everywhere in Send Town)
// ---------------------------------------------------------------------------------
export async function checkModerator() {
  SHARED.moderator = Boolean(RH.session?.moderator) || Boolean(await view("RhAccountsViewFacet", "rhIsModerator", [me()]).catch(() => false));
  return SHARED.moderator;
}
export const setContext = (ctx) => {
  SHARED.ctx = ctx;
  goTo = (where, sym) => ctx.go(where, null, sym ? { pick: sym } : {});
};

/** The collapsed owner's desk every Send Town place ends with (README rule 5). */
export function ownersDesk(title, desc, children, actions) {
  return h("details.pl-wall-desk", h("summary", { "data-tip": "Owner and moderator levers: everyone may look; only the owner (or a moderator) may pull them" }, title), h("p.dim", desc), children, h("div.station-actions", actions.filter(Boolean)));
}

// =================================================================================
// the place: The Send Wall
// =================================================================================
export default {
  hostWho: 7,
  host: () => "Welcome to the Send Wall! Say gm, mention a $TICKER, and tap 🔥 or 🚀 on what you like. Signed in, every tap is free: the game server relays it.",
  intro: [
    { who: 7, text: "Pepe here. This is the Send Wall: SendRH.com's wall, on chain. Every post, reaction and vote is a real move on the diamond." },
    { who: 7, text: "Your words live in the game server's store; the chain keeps their salted hash, so nobody can change them, and a moderator can still delete them for real." },
    { act: "point", text: "Sign in once (one signature, no gas) and posting, reacting and following cost you no pop-ups at all." },
  ],

  /** The badge: a Send ID with no post yet (the first post pays 150 XP more). */
  async ready() {
    if (!RH.ready) return null;
    if (!myId()) await rhRefresh().catch(() => {});
    if (!myId()) return null;
    const prof = await view("RhSocialViewFacet", "rhSocialProfile", [myId()]).catch(() => null);
    if (prof && num(prof.authored ?? prof[5]) === 0) return { count: 1, text: "Post your first words on the Send Wall (+150 XP bonus)" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/wall.css");
    setContext(ctx);
    const strip = identityStrip(ctx);
    const wall = feed({ ctx, tabs: true, startTab: "new", step: "rh-post" });
    root.append(
      grid(
        station({ icon: "🧱", title: "The Send Wall", desc: "Posts from everyone in Send Town, newest first or best first. Your words are stored by the game server and their salted hash goes on chain; signed in, every tap is relayed with no pop-up.", wide: true, glow: true, children: [strip, wall] }),
        statsStation(),
        castStation(ctx, () => wall.reload()),
        modStation(),
      ),
    );
    rhRefresh().then(() => checkModerator()).then(() => wall.reload()).catch(() => {});
    return () => {
      strip._off?.();
      wall._cleanup?.();
    };
  },
};

// --- your numbers: the wall's counters, your profile, the rate limits ---------------------------
function statsStation() {
  const body = live(async () => {
    const [counts, cfg] = await Promise.all([view("RhSocialViewFacet", "rhSocialCounts", []), view("RhSocialViewFacet", "rhSocialConfig", [])]);
    const top = h("div.pl-wall-stats", stat({ label: "Posts ever", value: num(counts[0]).toLocaleString("en-US"), icon: "🧱", tip: "rhSocialCounts: every post ever written (tombstones too)" }), stat({ label: "Replies ever", value: num(counts[1]).toLocaleString("en-US"), icon: "💬", tip: "rhSocialCounts: every reply ever written" }));
    if (!myId()) return h("div.stack", top, h("p.dim", "With a Send ID you'll see your own numbers here: posts, followers, reactions, and how much of each rate limit you have left."));
    const buckets = [["post", "Posts", "12 per 10 minutes on every wall"], ["react", "Reactions", "60 per 10 minutes"], ["vote", "Votes", "50 per 10 minutes"], ["cmt", "Replies", "25 per 10 minutes"]];
    const [prof, ...rates] = await Promise.all([view("RhSocialViewFacet", "rhSocialProfile", [myId()]), ...buckets.map(([b]) => view("RhSocialViewFacet", "rhSocialRateOf", [myId(), encodeBytes32String(b)]))]);
    return h(
      "div.stack",
      top,
      rewards([
        { icon: "📝", text: `${num(prof.posts)} live posts`, kind: "green" },
        { icon: "👥", text: `${num(prof.followers)} followers · ${num(prof.following)} following` },
        { icon: "🔥", text: `${num(prof.reactionsReceived)} reactions received`, kind: num(prof.reactionsReceived) ? "gold" : "" },
        { icon: "📌", text: `${num(prof.pins)} / ${num(cfg.maxPins)} Conviction Plays` },
      ]),
      ...buckets.map(([, label, tip], k) => {
        const [used, max, , resetAt] = rates[k];
        return meter({ label: `${label} this window`, value: num(used), max: num(max), kind: num(used) >= num(max) ? "red" : "green", text: `${num(used)} / ${num(max)}`, icon: "⏱️", tip: `rhSocialRateOf: the site's limit, ${tip}. Resets ${new Date(num(resetAt) * 1000).toLocaleTimeString("en-US")}` });
      }),
      h("small.mute", `Limits on chain (rhSocialConfig): ${num(cfg.maxPostBytes).toLocaleString("en-US")} bytes a post (${POST_MAX} characters), ${num(cfg.maxCommentBytes)} a reply (${COMMENT_MAX}), ${num(cfg.maxTokens)} $TICKERs each, pages of ${num(cfg.postsPage)}.`),
    );
  });
  return station({ icon: "📊", title: "Your numbers", desc: "The wall's counters and yours, straight from the chain, with what is left of each rate limit.", children: [body] });
}

// --- the cast: wake the town, ask for replies ------------------------------------------------
function castStation(ctx, after) {
  const body = live(async () => {
    const rows = [];
    for (const i of castIndexes()) rows.push({ i, id: await castAccount(i) });
    return h("div.pl-wall-cast", rows.map(({ i, id }) => h("span.chip" + (id ? ".green" : ""), { "data-tip": id ? `${CAST[i].name()} has Send ID #${id}` : `${CAST[i].name()} has no Send ID yet: they join the first time they post` }, `${CAST[i].emoji} ${CAST[i].name()}${id ? ` #${id}` : ""}`)));
  });
  const ask = verb("Ask the cast to reply", "Two of the cast reply to your latest post from their own wallets (rhSocialComment). Their words are the game's script, kept by the game server like yours, and checked against the hash on chain", async () => {
    if (!myId()) throw refuse("Post something first: you need a Send ID.");
    const [page] = await view("RhSocialViewFacet", "rhSocialPostsByAuthor", [myId(), 0, 5]);
    const mine = [...page].map(normPost).find((p) => !gone(p) && p.kind !== POST_KIND.BOARD && !isPrivate(p));
    if (!mine) throw refuse("You have no live post on the wall yet: post one first.");
    const who = castIndexes().sort(() => Math.random() - 0.5).slice(0, 2);
    for (const i of who) await castReply(i, mine.id);
    return who.length;
  }, { icon: "💬", kind: "ghost", fn: "RhWallFacet.rhSocialComment", done: "The cast replied", after: () => after?.() });
  return station({ icon: "🎭", title: "The cast", desc: "Sendy, Rugger and the rest have Send IDs on their own wallets. Wake them and the wall fills up; ask them and they reply to you.", children: [body], actions: [wakeVerb(ctx, after), ask] });
}

// --- moderators: the broom, and the modules' own door (both refused for everyone else) ---------------
function modStation() {
  const id = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Post or reply id", "data-tip": "The id of the post (or reply) to take down" });
  const reason = h("select", { "aria-label": "Reason", "data-tip": "The reason code the chain keeps with the takedown" }, HIDE_REASONS.map(([v, l]) => h("option", { value: String(v) }, l)));
  const who = live(async () => {
    const mod = await checkModerator();
    return h("p", mod ? h("span.chip.green.pl-wall-wrap", "🧹 You are a moderator: a Hide button shows on every post and reply") : h("span.dim", "You are not a moderator, so the chain will refuse these (rhIsModerator). The owner names moderators at the Moderators' Lodge."));
  });
  return station({
    icon: "🧹",
    title: "The moderator's broom",
    desc: "A moderator's takedown is final: the post or reply is flagged hidden on chain and the server deletes its words. Moderators sign these in their own wallet (never relayed).",
    children: [
      who,
      h("div.row", h("label.field", "Id", id), h("label.field", "Reason", reason)),
      ownersDesk("🔩 The modules' door", "rhSocialModulePost is how Send Calls and community announcements post for their authors. Only the diamond itself may call it, so a call from anyone (the owner too) is refused.", null, [
        verb("Try the modules' door", "rhSocialModulePost(author, kind, link, space, hash, len): only other SendRH modules (a self-call) may post this way; the chain refuses you", () => sendAs("RhWallFacet", "rhSocialModulePost", [Math.max(1, myId()), POST_KIND.ANNOUNCE, 0, 0, keccak256(toUtf8Bytes("modules only")), 12]), { icon: "🔩", kind: "ghost", fn: "RhWallFacet.rhSocialModulePost", expectRevert: true, revertText: "Only the diamond's modules may post this way" }),
      ]),
    ],
    actions: [
      verb("Hide post", "rhSocialHidePost(id, reason): a moderator's takedown of a post (moderators only)", () => sendAs("RhWallFacet", "rhSocialHidePost", [BigInt(id.value || 0), Number(reason.value)]), { icon: "🧹", kind: "danger", fn: "RhWallFacet.rhSocialHidePost", done: "Post taken down" }),
      verb("Hide reply", "rhSocialHideComment(id, reason): a moderator's takedown of a reply (moderators only)", () => sendAs("RhWallFacet", "rhSocialHideComment", [BigInt(id.value || 0), Number(reason.value)]), { icon: "🧹", kind: "ghost", fn: "RhWallFacet.rhSocialHideComment", done: "Reply taken down" }),
    ],
  });
}

