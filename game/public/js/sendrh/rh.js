// SendRH in the game: the player's SendRH session, their account on chain,
// moves the game server relays (no wallet pop-up), and the words of posts,
// comments, notes and bios, which live in the server's content store while the
// chain keeps their salted hash (contracts/sendrh/DESIGN.md, decision 1).
//
// The rule every SendRH place follows:
//   - social moves (post, react, follow, check in, join, launch, cash out…)
//     go through rhAct(), which relays them when the player is signed in to
//     SendRH and the function is relayable, and asks the wallet otherwise;
//   - anything that moves SEND or ETH is never relayed: it is sendAs(), signed
//     in the player's own wallet (or sent by the practice chain's account).
import { C, LEDGER, NET, TxError, api, decodeRevert, emitTx, getAddress, iface, rpc, ZeroAddress } from "../chain.js";
import { G, act, fnId, me, sendAs, view } from "../game.js";
import { Wallet } from "../net.js";
import { P, adoptServerSave, master } from "../state.js";

/** What SendRH knows about the player right now. */
export const RH = {
  /** The SendRH modules are in this world's diamond. */
  ready: false,
  /** The server session (`/api/rh/me`): { signedIn, kind, wallet, account, username, moderator, … }. */
  session: { signedIn: false },
  /** The player's Send ID on chain (0 = not joined yet). */
  account: 0,
  /** Selector → relayable, as the chain says (cached). */
  relayable: new Map(),
  /** The Send ID whose relay is switched off (rhSetRelayOptIn(false)), learnt from the chain's refusal; 0 = none known. */
  relayOff: 0,
  listeners: new Set(),
};
G.sendId = () => Number(RH.account || 0); // game.js's act() reads it for the XP pop-up

const route = (p) => `/api/rh/${p}${NET.q}`;
const onChange = () => RH.listeners.forEach((fn) => fn(RH));
/** Redraws `fn` whenever the SendRH session or account changes; returns the unsubscribe. */
export const onRh = (fn) => (RH.listeners.add(fn), () => RH.listeners.delete(fn));

/** A SendRH server call; a refusal comes back as the game's TxError, so act() shows it like any other. */
async function rhApi(p, body, method) {
  const res = await fetch(route(p), {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (j.refusal) throw new TxError({ name: j.refusal.name ?? "Refused", args: j.refusal.args ?? [], text: j.refusal.message ?? j.error }, { preflight: true });
    throw Object.assign(new Error(j.error ?? `HTTP ${res.status}`), { userFacing: true, status: res.status, body: j });
  }
  return j;
}
export { rhApi };

// ---------------------------------------------------------------------------------
// who the player is
// ---------------------------------------------------------------------------------

let claimedFor = null; // the practice email login this page already asked to keep its account
/** Reads the session and the player's account; call at boot and after a sign-in or wallet change. */
export async function rhRefresh() {
  RH.ready = Boolean(P.world?.modules?.rhAccounts);
  if (!RH.ready) return RH;
  RH.session = await rhApi("me").catch(() => ({ signedIn: false }));
  const fromWallet = me() && me() !== ZeroAddress ? Number(await view("RhAccountsViewFacet", "rhAccountOf", [me()]).catch(() => 0n)) : 0;
  RH.account = RH.session.signedIn && RH.session.account ? Number(RH.session.account) : fromWallet;
  // the public testnet: signing in moves this browser's progress to the server's save (state.js)
  if (NET.public && NET.testnet && RH.session.signedIn && (RH.session.kind === "email" ? !Wallet.account : String(RH.session.wallet).toLowerCase() === String(Wallet.account).toLowerCase())) await adoptServerSave().catch(() => {});
  // the shared practice world: an email sign-in keeps this browser's practice account with the login (game/gate/visitors.mjs)
  if (NET.visitor && NET.email && RH.session.signedIn && RH.session.kind === "email" && claimedFor !== RH.session.username) {
    claimedFor = RH.session.username;
    const r = await fetch("/api/visitor/claim", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (r?.switched) return void location.reload(); // this login keeps another browser's account: play that one
  }
  onChange();
  return RH;
}

/** Whether the player has a Send ID (joined SendRH). */
export const rhJoined = () => RH.account > 0;
/** Whether moves can be relayed for the player (signed in to SendRH as their account). */
export const rhSignedIn = () => Boolean(RH.session.signedIn && RH.session.account);
/** The player's wallet account turned the relay off (rhSetRelayOptIn(false)): its moves are its wallet's own. */
export const rhRelayOff = () => Boolean(RH.account) && RH.relayOff === RH.account;

/**
 * Signs the player in to SendRH with their wallet: one signature (no gas) on
 * a sign-in message (EIP-4361). On the practice chain the game server's
 * unlocked account signs it.
 */
export async function rhSignInWithWallet() {
  const address = me();
  const { message } = await rhApi("auth/nonce", { address, purpose: "signin" });
  const hex = "0x" + [...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, "0")).join("");
  let signature;
  if (NET.testnet) {
    dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "asking" } }));
    try {
      signature = await Wallet.provider.request({ method: "personal_sign", params: [hex, address] });
    } finally {
      dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "done" } }));
    }
  } else signature = await rpc("personal_sign", [hex, address]);
  await rhApi("auth/wallet", { address, signature });
  return rhRefresh();
}

/** An email account, vouched on chain by the game server (decision 4). `form` follows the site's sign-up fields. */
export async function rhRegister(form) {
  const r = await rhApi("auth/register", form);
  await rhRefresh();
  return r;
}
export async function rhSignOut() {
  await rhApi("auth/logout", {});
  await rhRefresh();
}

// ---------------------------------------------------------------------------------
// moves
// ---------------------------------------------------------------------------------

/** Whether the chain lets the game server relay this function (cached per selector). */
export async function rhIsRelayable(contract, fn) {
  const sel = iface(contract).getFunction(fn).selector;
  if (!RH.relayable.has(sel)) RH.relayable.set(sel, Boolean(await view("RhAccountsViewFacet", "rhIsRelayable", [sel]).catch(() => false)));
  return RH.relayable.get(sel);
}

/**
 * One SendRH move by the player. Relayed by the game server (no pop-up, no gas)
 * when the player is signed in to SendRH and the function is relayable; else
 * sent from the player's wallet like any other move. Use inside a verb (it
 * runs in act()), like sendAs: the Codex marks the function either way.
 * @param o.skipCheck skip the free pre-check (only where a round trip matters: the cash-out)
 * @returns { hash, relayed, logs, status }
 */
export async function rhAct(contract, fn, args = [], o = {}) {
  if (rhSignedIn() && !rhRelayOff() && (await rhIsRelayable(contract, fn))) {
    const data = iface(contract).encodeFunctionData(fn, args);
    let hash;
    try {
      if (!o.skipCheck) await relayCheck(data); // a refusal is answered here, for free, and never reaches the server
      ({ hash } = await rhApi("relay", { data }));
    } catch (e) {
      // the account turned the relay off (rhSetRelayOptIn): the move is the wallet's own, as for a signed-out player
      if (!(e instanceof TxError && e.decoded?.name === "RhRelayOptedOut")) throw e;
      RH.relayOff = RH.account;
      const r = await sendAs(contract, fn, args, o);
      rhApi("poke", {}).catch(() => {});
      return r;
    }
    const receipt = await waitReceipt(hash);
    if (Number(receipt.status) !== 1) throw new TxError({ name: "Reverted", args: [], text: `The relayed ${fn} reverted on chain.` });
    master(fnId(contract, fn), null, 5);
    rhApi("poke", {}).catch(() => {}); // the bell and the keeper look at the chain now
    const { decodeLog } = await import("../chain.js");
    const result = { hash, relayed: true, status: 1, gasUsed: BigInt(receipt.gasUsed), block: Number(receipt.blockNumber), logs: receipt.logs.map(decodeLog), label: `${o.label ?? fn} (relayed by the game server)` };
    emitTx({ ...result, from: me(), to: G.diamond }); // the activity feed and the Chronicle see it like any move
    return result;
  }
  const r = await sendAs(contract, fn, args, o);
  rhApi("poke", {}).catch(() => {});
  return r;
}

/** The game server's operator address (for the free check below), read once per page. */
let operator = null;
async function operatorAddress() {
  operator ??= rhApi("status").then((s) => s.operator ?? null, () => null);
  return operator;
}

/**
 * Runs the relay as an eth_call from the operator: exactly what the server
 * would send, so a move the diamond would refuse is refused here with its
 * reason, without a request or a broadcast. `o.skipCheck` skips it where speed
 * is the whole point (a tap that can't wait).
 */
async function relayCheck(data) {
  const from = await operatorAddress();
  if (!from) return;
  const call = iface("RhAccountsFacet").encodeFunctionData("rhRelay", [RH.account, data]);
  try {
    await rpc("eth_call", [{ from, to: G.diamond, data: call }, NET.testnet ? "latest" : "pending"]);
  } catch (err) {
    const d = typeof err?.data === "string" ? err.data : err?.data?.data;
    throw new TxError(decodeRevert(d), { preflight: true });
  }
}

async function waitReceipt(hash) {
  for (let i = 0; i < 240; i++) {
    const r = await rpc("eth_getTransactionReceipt", [hash]);
    if (r) return r;
    await new Promise((res) => setTimeout(res, i < 10 ? 300 : 700));
  }
  throw Object.assign(new Error(`No receipt for ${hash} yet: it may still land.`), { userFacing: true });
}

// ---------------------------------------------------------------------------------
// words (decision 1: the chain keeps the salted hash, the server keeps the words)
// ---------------------------------------------------------------------------------

/**
 * Stores words for a post, comment, call note, bio… and returns what goes on chain:
 * `{ hash, bytes }` (the salted keccak256 and the UTF-8 length). Kinds and limits:
 * post 500, comment 300, hopcomment 300 (code points), callnote 280, bio 200,
 * avatar 8, twitter 30, instagram 30, squadbio 280, proposal (title 4–120, body ≤ 2,000).
 * @param fields `{ text }`, or `{ title, body }` for a proposal
 * @param space  0 for the main wall, or a community / squad space id
 */
export async function rhWrite(kind, fields, space = 0) {
  return rhApi("content", { kind, ...(typeof fields === "string" ? { text: fields } : fields), space: String(space) });
}

/**
 * Stores words for one of the game's cast (their moves are signed by the game
 * server, so their words are kept there too). `castAddress` is the cast
 * member's wallet (C.accounts[i]); they need a Send ID first.
 */
export async function rhWriteAsCast(castAddress, kind, fields, space = 0) {
  return rhApi("cast/content", { cast: castAddress, kind, ...(typeof fields === "string" ? { text: fields } : fields), space: String(space) });
}

/** Reads words by hash: Map(hash → { text?, title?, body?, deleted?, … }); words the player may not read, or that were never stored, are absent. */
export async function rhRead(hashes) {
  const want = [...new Set(hashes.filter((h) => h && /^0x[0-9a-fA-F]{64}$/.test(String(h))).map((h) => String(h).toLowerCase()))];
  const out = new Map();
  for (let i = 0; i < want.length; i += 50) {
    const res = await fetch(`/api/rh/content?hashes=${want.slice(i, i + 50).join(",")}${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" });
    const { items } = res.ok ? await res.json() : { items: {} };
    for (const [hash, it] of Object.entries(items ?? {})) if (it) out.set(hash.toLowerCase(), it);
  }
  return out;
}

// ---------------------------------------------------------------------------------
// the bell
// ---------------------------------------------------------------------------------

export const rhNotifications = () => (rhSignedIn() ? rhApi("notifications").catch(() => ({ items: [] })) : Promise.resolve({ items: [] }));
export const rhMarkRead = (ids) => rhApi("notifications/read", { ids });

/** Asks the game server for a new block (an idle chain mines only when something is sent): for a move that must land after the last one. */
export const rhNudge = () => rhApi("nudge", {}).catch(() => null);

/** SendRH.com pages for the website-only features (scanner, tracker, market, charts). */
let links = null;
export async function rhLinks() {
  links ??= await rhApi("links").catch(() => ({}));
  return links;
}

export { G, LEDGER, act, getAddress };
