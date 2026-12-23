// Send Town's shell: who you are in SendRH, everywhere in the game.
//
//   - Your Send ID: "Get your Send ID" (rhJoin from the wallet, then the
//     sign-in signature: one step), wallet sign-in, and "Continue with email"
//     (sign up, log in, the authenticator code) for players without a wallet.
//   - The account sheet (the HUD avatar): Send ID, handle, your Sendy Universe level
//     and title (the game server's count of everything you earn here: meta/uxp.js),
//     your Send Power from SendRH.com (the only Send Power the game shows:
//     meta/sendpower.js), linked wallets ("Link this wallet" for an email account),
//     sessions, two-factor, password, mutes, sign out.
//   - The HUD chip, the SendRH bell folded into the 🔔 sheet, and the one daily
//     check-in (the calendar's shards plus the on-chain rhCheckIn, relayed).
//   - The ghost hunt: SendRH.com's 100 eggs (ghosts.json) hidden across every
//     building. A ghost shows itself when you do what its hint says; tapping it
//     claims it with rhEggCommit, then rhEggReveal a block later, both relayed.
//   - An email-only player on the testnet has no wallet (me() is the zero
//     address): places that move money say "Connect a wallet to play this".
//
// The chain does the rules (contracts/sendrh/POINTS.md, ACCOUNTS.md); this file
// only asks it, and shows what it answers.
import { AbiCoder, Wallet as KeyWallet, keccak256, toUtf8Bytes } from "/vendor/ethers.min.js";
import { C, NET, TxError, rpc, short } from "../chain.js";
import { G, act, me, quietly, sendAs, view, walletless } from "../game.js";
import { Wallet, isRejection } from "../net.js";
import { SFX } from "../sfx.js";
import { P, checkedInToday, master, save, setEmailSaveKey, setPublicSession } from "../state.js";
import { clear, h, toast } from "../ui.js";
import { burst, floatText, pulse, reveal } from "../engine/juice.js";
import { SENDRH, SIGN_UP_LABEL, SIGN_UP_TIP, isGuest, signUp } from "../engine/guest.js";
import { canConnect, connectCard } from "./connect.js";
import { loadUxp, myLevel } from "../meta/uxp.js";
import { compactPower, mySendPower, sendPowerLine } from "../meta/sendpower.js";
import { myRhPicture, rhPictureAgainNote, withRhFace } from "./face.js";
import { reducedMotion } from "../engine/loop.js";
import { countdown } from "../engine/ui-game.js";
import { RH, onRh, rhAct, rhApi, rhJoined, rhMarkRead, rhNotifications, rhNudge, rhRefresh, rhRegister, rhSignInWithWallet, rhSignOut, rhSignedIn } from "./rh.js";
import { go as goRoute } from "../nav.js";

const coder = AbiCoder.defaultAbiCoder();
const quiet = (fn) => quietly(fn)();
/** Hooks the HUD fills in (it imports this file, so this file never imports it). */
export const Shell = { open: (name) => {}, redraw: () => {} };

/** What the shell has read from the chain about the player (refreshed on the HUD's tick and after moves). */
export const RHX = { id: 0, points: null, account: null, checkin: null, eggs: null, bell: { items: [], unread: 0 }, at: 0, bellAt: 0 };

// ------------------------------------------------------------------------------------
// who you are
// ------------------------------------------------------------------------------------

/** SendRH is in this world (the rhAccounts module is cut in). */
export const rhReady = () => Boolean(P.world?.modules?.rhAccounts) && RH.ready;
/** On the testnet with no wallet, signed in to Send Town with email: me() is the zero address. */
export const emailOnly = () => NET.testnet && !Wallet.account && rhSignedIn();
/**
 * The player's Send ID number as they see it. One Send ID, SendRH.com's (the owner, 2026-12-15: "the only Send ID is
 * the one tied to the SendRH account"): with Sign in with SendRH.com set up it is the member's SendRH.com number, or null
 * (not connected yet, or they didn't share it there); the game's own account number stays inside the game. A game
 * without SendRH.com set up (a practice chain on its own computer) shows its own.
 */
export const mySendNo = () => (NET.sendrh ? (SENDRH.me?.linked ? (Number(SENDRH.me.sendNo) || null) : null) : RH.account || null);
/** "Send ID #n" (the number above), or "" without one. */
export const mySendIdWords = () => (mySendNo() ? `Send ID #${mySendNo()}` : "");
/** The player's SendRH name: "@handle", or their Send ID while the account has no handle. */
export const rhName = () => (RHX.account?.handle ? `@${RHX.account.handle}` : RH.session.username ? `@${RH.session.username}` : RH.account ? mySendIdWords() || "Player" : "");
import { fmtN } from "../engine/fmt.js";
import { randomHex32, sleep } from "../helpers.js";

/**
 * Before the save loads (main.js enter): an email-only testnet player's save is
 * filed under their Send ID, so read the session first. No chain reads here.
 */
export async function rhPeekSession() {
  setEmailSaveKey(null);
  if (NET.public && NET.testnet) {
    // the public game files a testnet save under the session itself (game/gate/saves.mjs): signed in to the wallet playing, or with email
    const s = await rhApi("me").catch(() => null);
    setPublicSession(Boolean(s?.signedIn && (s.kind === "email" ? !Wallet.account : String(s.wallet).toLowerCase() === String(Wallet.account).toLowerCase())));
    return;
  }
  if (!NET.testnet || Wallet.account) return;
  const s = await rhApi("me").catch(() => null);
  if (s?.signedIn && s.kind === "email" && Number(s.account) > 0) setEmailSaveKey(s.account);
}

/** After the world is applied: the session, the account, the chain's XP counter. */
export async function rhBoot() {
  G.needWallet = () => Shell.open("wallet");
  G.needSignIn = () => Shell.open("account"); // the public game's cast acts only for a signed-in Send ID
  await rhRefresh().catch(() => {});
  await readMe(true);
}
onRh(() => Shell.redraw());

/** Reads the player's account and points (quietly: the game's reads, never the player's Codex). */
export async function readMe(force = false) {
  if (!rhReady() || !RH.account) {
    RHX.points = RHX.account = RHX.checkin = null;
    RHX.eggs = null;
    return RHX;
  }
  if (RHX.id !== RH.account) {
    // another Send ID (a sign-in, a switch of character): nothing of the last one carries over
    Object.assign(RHX, { id: RH.account, points: null, account: null, checkin: null, eggs: null, bell: { items: [], unread: 0 }, at: 0, bellAt: 0 });
    force = true;
  }
  if (!force && Date.now() - RHX.at < 12_000) return RHX;
  RHX.at = Date.now();
  const id = BigInt(RH.account);
  await quiet(async () => {
    const [pts, acc, ci] = await Promise.all([
      P.world.modules.rhPoints ? view("RhPointsViewFacet", "rhPoints", [id]).catch(() => null) : null,
      view("RhAccountsViewFacet", "rhAccount", [id]).catch(() => null),
      P.world.modules.rhPoints ? view("RhPointsViewFacet", "rhCheckInState", [id]).catch(() => null) : null,
    ]);
    if (pts) RHX.points = { points: pts.points, level: Number(pts.level), title: pts.title, levelXp: pts.levelXp, nextLevelXp: pts.nextLevelXp, weekScore: pts.weekScore, eggsFound: Number(pts.eggsFound) };
    if (acc) RHX.account = { id: Number(acc.id), kind: Number(acc.kind), handle: acc.handle, primary: acc.primary, wallets: [...acc.wallets], linkedAt: [...acc.linkedAt].map(Number), createdAt: Number(acc.createdAt), readOnly: acc.readOnly, readOnlyUntil: Number(acc.readOnlyUntil), strikes: Number(acc.strikes) };
    if (ci) RHX.checkin = { open: ci.open, nextAt: Number(ci.nextAt), checkinAt: Number(ci.checkinAt), showedUp: ci.showedUp };
  });
  // what the trophies read (they are sync, over the save)
  // (level: your Sendy Universe level, the server's; the chain's own before it is read)
  P.rh = { id: RH.account, handle: RHX.account?.handle ?? "", level: myLevel()?.level ?? RHX.points?.level ?? 0, xp: Number(RHX.points?.points ?? 0), ghosts: RHX.points?.eggsFound ?? P.rh?.ghosts ?? 0, kind: RH.session.kind ?? null };
  if (RH.account) master("rh-joined", null, 0);
  if (rhSignedIn()) master("rh-signin", null, 0);
  return RHX;
}

/** The HUD's tick: the account now and then, the bell when signed in. */
export async function rhTick() {
  if (!rhReady()) return;
  await readMe().catch(() => {});
  if (rhSignedIn() && Date.now() - RHX.bellAt > 14_000) {
    RHX.bellAt = Date.now();
    const b = await rhNotifications().catch(() => null);
    if (b?.items) RHX.bell = { items: b.items, unread: Number(b.unread ?? 0) };
  } else if (!rhSignedIn()) RHX.bell = { items: [], unread: 0 };
}

// ------------------------------------------------------------------------------------
// creating your Send ID and signing in
// ------------------------------------------------------------------------------------

const RH_FLAG_ADULT = 1;
const RH_FLAG_TERMS = 2;
const HANDLE_RE = /^[a-zA-Z0-9_.-]{3,24}$/;
const HANDLE_WORDS = ["available", "not a valid handle (3–24 letters, numbers, _ . -)", "reserved: pick another", "taken: pick another"];
/** A handle suggestion from the player's name. */
export const suggestHandle = () => {
  const base = String(P.name || "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 20);
  return base.length >= 3 ? base : `${base || "sender"}${Math.floor(1000 + Math.random() * 9000)}`;
};
/** The invite code's key signs RhInvite(redeemer) (ACCOUNTS.md: the code never goes on-chain). */
async function inviteSignature(code, redeemer) {
  const norm = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);
  if (norm.length < 4) throw Object.assign(new Error("That invite code is too short."), { userFacing: true });
  const key = new KeyWallet(keccak256(toUtf8Bytes("SendRH invite:" + norm)));
  return key.signTypedData({ name: "SendRH", version: "1", chainId: C.chainId, verifyingContract: G.diamond }, { RhInvite: [{ name: "redeemer", type: "address" }] }, { redeemer });
}

/** Signs in with the wallet: one signature, no gas (the practice chain's server signs for its accounts). */
export async function signIn() {
  await rhSignInWithWallet();
  await readMe(true);
  master("rh-signin", null, 0);
  Shell.redraw();
}

/**
 * The one step: rhJoin from the player's wallet (one pop-up on the testnet),
 * then the sign-in signature, so every SendRH tap after it is relayed.
 */
export async function createSendId({ handle, adult, terms, invite }) {
  if (!HANDLE_RE.test(handle)) throw Object.assign(new Error("Pick a handle of 3–24 letters, numbers, _ . or -."), { userFacing: true });
  if (!adult) throw Object.assign(new Error("Confirm you are 18 or older."), { userFacing: true });
  if (!terms) throw Object.assign(new Error("Accept the Send Town terms first."), { userFacing: true });
  const sig = invite ? await inviteSignature(invite, me()) : "0x";
  const r = await rhAct("RhAccountsFacet", "rhJoin", [handle, RH_FLAG_ADULT | RH_FLAG_TERMS, sig], { label: "🆔 Get your Send ID" });
  await rhRefresh();
  master("rh-joined", null, 0);
  try {
    await signIn();
  } catch (e) {
    // the Send ID is made either way; the signature only spares later pop-ups
    toast(isRejection(e) ? "Your Send ID is made. Sign in any time from your account (one signature, no gas)." : `Your Send ID is made, but signing in failed: ${e.message ?? e}`, { kind: "gold", ms: 5200 });
  }
  return r;
}

/** A live "@handle is available" line under a handle field (rhHandleStatus, the site's /api/username-check). */
function handleCheck(input) {
  const line = h("small.rh-hint", "3–24 letters, numbers, _ . -");
  let t = 0;
  const check = async () => {
    const v = input.value.trim();
    if (!v) return clear(line, "3–24 letters, numbers, _ . -");
    if (!HANDLE_RE.test(v)) return (line.className = "rh-hint bad"), clear(line, HANDLE_WORDS[1]);
    if (!rhReady()) return;
    const s = Number(await quiet(() => view("RhAccountsViewFacet", "rhHandleStatus", [v, BigInt(RH.account || 0)])).catch(() => 0));
    if (input.value.trim() !== v) return;
    line.className = `rh-hint ${s === 0 ? "good" : "bad"}`;
    clear(line, s === 0 ? `✓ @${v} is available` : `@${v} is ${HANDLE_WORDS[s] ?? "not available"}`);
  };
  input.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(check, 300);
  });
  setTimeout(check, 50);
  return line;
}

const TERMS = "Send Town is a game on a test network. Your Send ID, handle, XP and moves are public on the chain. The words you post live on this game server, which checks them against their on-chain hashes; moderators may remove them, and repeated abuse makes an account read-only. Test tokens have no value, and nothing here is financial advice. Send Sports stakes are practice $SEND and ETH on the practice world only, for Send IDs of 18 or older; real-money stakes stay off until the owner approves them after a legal check.";
function gateChecks() {
  const adult = h("input", { type: "checkbox", "data-tip": "SendRH is for adults: the chain records that you said so (RH_FLAG_ADULT)" });
  const terms = h("input", { type: "checkbox", "data-tip": "The Send Town terms (RH_FLAG_TERMS)" });
  return {
    adult,
    terms,
    el: h(
      "div.rh-checks",
      h("label.check", adult, " I'm 18 or older"),
      h("label.check", terms, " I accept the Send Town terms"),
      // outside the label: opening the terms must not tick the box
      h("details.rh-terms", h("summary", { "data-tip": "Read the Send Town terms" }, "Read the terms"), h("p.dim", TERMS)),
    ),
  };
}
const errLine = () => h("p.rh-err", { role: "alert" });
const showErr = (el, e) => clear(el, e ? (e instanceof TxError ? e.decoded.text : String(e.message ?? e)) : "");

/** "Get your Send ID": a handle, the age and terms checkboxes, one button (`cta`: its words). */
export function joinPanel({ onDone, compact: small = false, cta = "🆔 Get your Send ID" } = {}) {
  const handle = h("input", { value: suggestHandle(), maxlength: 24, autocomplete: "username", spellcheck: "false", "aria-label": "Your handle", "data-tip": "Your @handle in Send Town: 3–24 letters, numbers, _ . -" });
  const status = handleCheck(handle);
  const gate = gateChecks();
  const code = h("input", { maxlength: 32, placeholder: "Optional", "aria-label": "Invite code", "data-tip": "An invite code someone gave you (optional: the game's gate is open). The chain records who invited you." });
  const err = errLine();
  const pops = NET.testnet ? "Your wallet asks twice: once to create it (a transaction), then a free sign-in signature, so your taps after this need no pop-ups." : "The practice chain signs for you: no pop-ups.";
  const go = h(
    "button.btn.btn-primary.verb-big.rh-join-go",
    { type: "button", "data-step": "rh-join", "data-fn": "RhAccountsFacet.rhJoin", "data-tip": "rhJoin: opens your Send ID (numbered in joining order) with this handle, from your own wallet. Then one sign-in signature (no gas)." },
    cta,
  );
  go.onclick = async () => {
    showErr(err, null);
    go.disabled = true;
    const r = await act("Created your Send ID", () => createSendId({ handle: handle.value.trim(), adult: gate.adult.checked, terms: gate.terms.checked, invite: code.value.trim() }), { xp: 60, win: true, sound: "unlock" });
    go.disabled = false;
    if (r) {
      await readMe(true);
      burst(go, { kind: "stars", count: 30 });
      onDone?.(r);
      reveal({ title: `Send ID #${RH.account}`, subtitle: rhName(), icon: "🆔", rarity: "epic", note: "Welcome to Send Town. Your taps there are relayed: no pop-ups." }).catch(() => {});
    }
  };
  return h(
    `div.rh-join${small ? ".rh-small" : ""}`,
    h("label.field", "Pick your handle", handle, status),
    gate.el,
    h("details.rh-more", h("summary", { "data-tip": "Add an invite code" }, "Have an invite code?"), h("label.field", "Invite code", code)),
    go,
    h("small.rh-hint", pops),
    err,
  );
}

/** "Sign in to Send Town": one signature, no gas. */
export function signInButton({ onDone, big = true, kind = "primary" } = {}) {
  const b = h(
    `button.btn.btn-${kind}${big ? ".verb-big" : ".btn-sm"}`,
    { type: "button", "data-step": "rh-signin", "data-tip": NET.testnet ? "Sign a sign-in message in your wallet (EIP-4361): no gas, no approvals. Your SendRH taps are then relayed by the game server, with no pop-ups." : "Sign in to Send Town: the practice chain signs for you" },
    "🔑 Sign in to Send Town",
  );
  b.onclick = async () => {
    b.disabled = true;
    try {
      await signIn();
      SFX.play("unlock");
      toast(`🔑 Signed in as ${rhName()}: your SendRH taps need no pop-ups now.`);
      onDone?.();
    } catch (e) {
      toast(isRejection(e) ? "👛 You said no in the wallet: still signed out." : `⚠️ ${e.message ?? e}`, { kind: isRejection(e) ? "gold" : "bad" });
    } finally {
      b.disabled = false;
    }
  };
  return b;
}

// ------------------------------------------------------------------------------------
// email accounts (owner decision 4): the server checks the password and 2FA, then vouches on-chain
// ------------------------------------------------------------------------------------

/** Sign up, log in and the authenticator step; onDone runs once signed in. */
export function emailPanel({ onDone, start = "signup", primary = true } = {}) {
  const main = primary ? "primary" : "ghost";
  const box = h("div.rh-email");
  const tabs = h("div.rh-tabs", { role: "tablist", "aria-label": "Email account" });
  const body = h("div.rh-email-body");
  let mode = start;
  const tab = (id, label) =>
    h("button.chip.btnlike", { type: "button", role: "tab", "aria-selected": String(mode === id), "aria-pressed": String(mode === id), "data-tip": id === "signup" ? "Make a Send Town account with your email" : "Log in to your Send Town email account", onclick: () => ((mode = id), draw()) }, label);
  const finish = async (r) => {
    await rhRefresh();
    await readMe(true);
    if (RH.account) master("rh-joined", null, 0);
    master("rh-signin", null, 0);
    Shell.redraw();
    onDone?.(r);
  };
  const draw = () => {
    clear(tabs, tab("signup", "Sign up"), tab("login", "Log in"));
    clear(body, mode === "signup" ? signupForm() : mode === "login" ? loginForm() : null);
    body.querySelector("input")?.focus();
  };
  function signupForm() {
    const email = h("input", { type: "email", autocomplete: "email", required: true, maxlength: 254, "aria-label": "Email", "data-tip": "Your email: it signs you in. It stays on this game server (never on-chain), stored as a blind index." });
    const user = h("input", { autocomplete: "username", required: true, maxlength: 24, spellcheck: "false", value: suggestHandle(), "aria-label": "Handle", "data-tip": "Your @handle: 3–24 letters, numbers, _ . -" });
    const pw = h("input", { type: "password", autocomplete: "new-password", required: true, minlength: 8, maxlength: 1024, "aria-label": "Password", "data-tip": "At least 8 characters" });
    const show = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Show or hide the password", onclick: () => (pw.type = pw.type === "password" ? "text" : "password") }, "👁");
    const rule = h("small.rh-hint", "At least 8 characters.");
    pw.addEventListener("input", () => ((rule.className = `rh-hint ${pw.value.length >= 8 ? "good" : ""}`), clear(rule, pw.value.length >= 8 ? "✓ At least 8 characters." : `At least 8 characters (${pw.value.length} so far).`)));
    const gate = gateChecks();
    const code = h("input", { maxlength: 32, placeholder: "Optional", "aria-label": "Invite code", "data-tip": "An invite code (optional: the game's gate is open)" });
    const err = errLine();
    const go = h(`button.btn.btn-${main}.verb-big`, { type: "submit", "data-step": "rh-join", "data-tip": "Creates your account on this server; the game server then vouches it on-chain (rhVouch), which gives you a Send ID. No wallet, no gas." }, "✉️ Create account");
    const form = h(
      "form.rh-form",
      { novalidate: true },
      h("label.field", "Email", email),
      h("label.field", "Handle", user, handleCheck(user)),
      h("label.field", "Password", h("div.rh-pw", pw, show), rule),
      gate.el,
      h("details.rh-more", h("summary", { "data-tip": "Add an invite code" }, "Have an invite code?"), h("label.field", "Invite code", code)),
      go,
      err,
    );
    form.onsubmit = async (e) => {
      e.preventDefault();
      showErr(err, null);
      if (pw.value.length < 8) return showErr(err, new Error("Your password needs at least 8 characters."));
      if (!gate.adult.checked) return showErr(err, new Error("Confirm you are 18 or older."));
      if (!gate.terms.checked) return showErr(err, new Error("Accept the Send Town terms first."));
      go.disabled = true;
      clear(go, "Creating your account…");
      try {
        const body = { email: email.value.trim(), username: user.value.trim(), password: pw.value, adult: true, terms: true };
        if (code.value.trim()) body.inviteCode = code.value.trim();
        const r = await rhRegister(body);
        SFX.play("unlock");
        toast(r.account ? `✉️ Welcome, @${r.username}: you're Send ID #${r.account}.` : `✉️ Welcome, @${r.username}: your Send ID is being written on-chain.`, { ms: 4200 });
        if (r.emailNotAdded) toast("That email is already on another account, so this one was made without it: sign in with your handle.", { kind: "gold", ms: 6000 });
        await finish(r);
      } catch (e2) {
        showErr(err, e2);
      } finally {
        go.disabled = false;
        clear(go, "✉️ Create account");
      }
    };
    return form;
  }
  function loginForm() {
    const idf = h("input", { autocomplete: "username", required: true, maxlength: 254, spellcheck: "false", "aria-label": "Email or handle", "data-tip": "The email or the @handle you signed up with" });
    const pw = h("input", { type: "password", autocomplete: "current-password", required: true, maxlength: 1024, "aria-label": "Password", "data-tip": "Your password" });
    const err = errLine();
    const go = h(`button.btn.btn-${main}.verb-big`, { type: "submit", "data-step": "rh-signin", "data-tip": "Log in to Send Town with your email account" }, "🔑 Log in");
    const form = h("form.rh-form", { novalidate: true }, h("label.field", "Email or handle", idf), h("label.field", "Password", pw), go, err);
    form.onsubmit = async (e) => {
      e.preventDefault();
      showErr(err, null);
      go.disabled = true;
      try {
        const r = await rhApi("auth/login", { identifier: idf.value.trim(), password: pw.value });
        if (r.twofa) return clear(body, totpForm(r.pending));
        toast(`🔑 Welcome back, @${r.username}.`);
        await finish(r);
      } catch (e2) {
        showErr(err, e2);
      } finally {
        go.disabled = false;
      }
    };
    return form;
  }
  function totpForm(pending) {
    const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]*", maxlength: 6, required: true, "aria-label": "Authenticator code", "data-tip": "The 6-digit code your authenticator app shows for Send Town" });
    const err = errLine();
    const go = h("button.btn.btn-primary.verb-big", { type: "submit", "data-tip": "Check the code and finish signing in" }, "✅ Verify");
    const form = h(
      "form.rh-form",
      { novalidate: true },
      h("p", "Two-factor is on for this account. Enter the 6-digit code from your authenticator app."),
      h("label.field", "Code", code),
      go,
      h("small.rh-hint", "The code changes every 30 seconds. Five wrong tries and you start again."),
      err,
    );
    code.addEventListener("input", () => code.value.replace(/\D/g, "").length === 6 && form.requestSubmit());
    form.onsubmit = async (e) => {
      e.preventDefault();
      showErr(err, null);
      go.disabled = true;
      try {
        const r = await rhApi("auth/login/totp", { pending, code: code.value.replace(/\D/g, "") });
        toast(`🔐 Welcome back, @${r.username}.`);
        await finish(r);
      } catch (e2) {
        showErr(err, e2);
        if (/expired|sign in again/i.test(e2.message ?? "")) setTimeout(() => ((mode = "login"), draw()), 1500);
      } finally {
        go.disabled = false;
      }
    };
    return form;
  }
  box.append(tabs, body);
  draw();
  return box;
}

// ------------------------------------------------------------------------------------
// a wallet for an email-only player
// ------------------------------------------------------------------------------------

/** Connects a wallet (the testnet): the page starts again as that wallet's player; the email session stays. */
export async function connectWallet(w) {
  await Wallet.connect(w);
  toast("👛 Wallet connected: starting again as that wallet's player.");
  setTimeout(() => location.reload(), 600);
}
/** Buttons for each wallet in this browser (or a word on getting one). */
export function connectButtons() {
  const box = h("div.stack", h("p.dim", "Looking for wallets in this browser…"));
  Wallet.list().then((ws) => {
    if (!ws.length) {
      clear(box, h("p.dim", "No wallet in this browser yet. Brave has one built in (the wallet icon in the toolbar); MetaMask works too. Make an account there, then come back."));
      return;
    }
    clear(
      box,
      ws.map((w) =>
        h(
          "button.btn.btn-primary",
          {
            type: "button",
            "data-tip": `Connect ${w.info.name}: it asks you to share one account, then to switch to ${NET.name}`,
            onclick: async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              try {
                await connectWallet(w);
              } catch (err) {
                b.disabled = false;
                toast(isRejection(err) ? "You said no in the wallet." : String(err?.message ?? err), { kind: "gold" });
              }
            },
          },
          w.info.icon ? h("img.title-wallet-icon", { src: w.info.icon, alt: "", width: 22, height: 22 }) : "🔗 ",
          `Connect ${w.info.name}`,
        ),
      ),
    );
  });
  return box;
}
/** For places that move money: an honest "Connect a wallet to play this", with the button. */
export function walletGate(what = "This place moves SEND or ETH") {
  return h(
    "div.rh-wallet-gate",
    { role: "note" },
    h("b", "👛 Connect a wallet to play this"),
    h("p.dim", `${what}, which only your own wallet can sign. You're signed in with email as ${rhName() || "your Send ID"}: your Send Town taps work without one.`),
    connectButtons(),
  );
}

// Send Town's places where an email account plays fully (taps relayed); everything else moves money
const SOCIAL = new Set(["idoffice", "power", "ghosts", "lodge", "kiosk", "wall", "plaza", "halls", "squads", "forum", "calls", "trading", "arcade", "codex", "chronicle", "crier", "stats"]);
function walletBanner(scene, id) {
  if (!walletless() || SOCIAL.has(id) || scene.querySelector(".rh-wallet-gate")) return;
  scene.querySelector(".scene-head")?.after(walletGate("This building's moves send SEND, ETH or items from your own wallet"));
}

// ------------------------------------------------------------------------------------
// the account sheet (the HUD avatar)
// ------------------------------------------------------------------------------------

const when = (ts) => (ts ? new Date(Number(ts) * (ts < 1e12 ? 1000 : 1)).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
const go = (loc) => () => {
  Shell.open(null);
  goRoute(`loc/${loc}`);
};

/** The account sheet: { title, content, redraw }. */
export function accountSheet() {
  const body = h("div.stack.rh-account", h("p.dim", "Reading your Send ID…"));
  const draw = async () => {
    if (!rhReady()) {
      clear(body, h("p.dim", "Send Town (the SendRH modules) isn't in this world."), playAs());
      return;
    }
    await readMe(true).catch(() => {});
    const parts = [];
    if (!rhJoined()) {
      parts.push(...(NET.sendrh ? sendrhWayIn() : joinParts(draw)));
    } else {
      parts.push(identityCard());
      if (canConnect()) parts.push(connectCard({ compact: true })); // your SendRH.com account: connect it, or ✓ Connected (sendrh/connect.js)
      if (!rhSignedIn()) parts.push(h("div.rh-callout", h("p", "You have a Send ID, but you're signed out here. Sign in once (no gas) and your Send Town taps are relayed: no pop-ups."), signInButton({ onDone: draw })));
      parts.push(walletsPart(draw));
      if (rhSignedIn()) parts.push(securityPart(draw), mutesPart());
      if (rhSignedIn())
        parts.push(
          h(
            "button.btn.btn-ghost",
            {
              type: "button",
              "data-tip": "Sign out of Send Town on this browser (your Send ID stays on-chain)",
              onclick: async () => {
                const wasEmailOnly = emailOnly();
                await rhSignOut().catch(() => {});
                RHX.bell = { items: [], unread: 0 };
                toast("Signed out of Send Town.");
                if (wasEmailOnly) location.reload();
                else draw();
                Shell.redraw();
              },
            },
            "🚪 Sign out",
          ),
        );
    }
    parts.push(playAs());
    clear(body, parts);
  };
  draw();
  return { title: rhJoined() ? "Your Send ID" : NET.sendrh ? "Your Send ID" : "Join Send Town", content: [body], redraw: draw };
}

/** The one way to a Send ID where SendRH.com is set up: sign in there (or make an account, free), and back here, in. */
function sendrhWayIn() {
  return [
    h(
      "div.rh-callout",
      h("p", "Your Send ID is your SendRH.com account. Sign in there, or make one free, and you come straight back here with your @handle, Send ID and Send Power."),
      h("p.dim", "Anything you already played in this browser stays yours."),
      h("button.btn.btn-primary", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL),
    ),
  ];
}

function joinParts(redraw) {
  const out = [h("p", "Send Town is SendRH.com, on-chain: a Send ID numbered in joining order, XP toward one level for everything you do, the Wall, communities, calls and 100 ghosts to find.")];
  const hasWallet = !NET.testnet || Boolean(Wallet.account);
  if (hasWallet) {
    out.push(h("h3.sheet-sub", NET.testnet ? "With your wallet" : "With your practice account"), h("small.dim", NET.testnet ? `${Wallet.info?.name ?? "Your wallet"} · ${short(me())}` : `${short(me())}, signed by the practice chain`));
    out.push(joinPanel({ onDone: redraw }));
    // the wallet is the main way in here; email waits behind a fold (one glowing action)
    out.push(h("details.rh-more.rh-email-fold", h("summary", { "data-tip": "Sign up or log in with an email account instead (the game server vouches for it on-chain)" }, "✉️ Or use an email account instead"), emailPanel({ onDone: redraw, primary: false })));
  } else {
    out.push(h("h3.sheet-sub", "With email"), h("p.dim", "No wallet connected. An email account plays every Send Town social place (your taps are relayed); places that move money ask for a wallet, and you can link one later."));
    out.push(emailPanel({ onDone: redraw }));
  }
  if (NET.testnet && !Wallet.account) out.push(h("h3.sheet-sub", "Or connect a wallet"), connectButtons());
  return out;
}

function identityCard() {
  const p = RHX.points;
  const a = RHX.account;
  // your level: the server's count of everything you earn in Sendy Universe (meta/uxp.js), never going down
  const u = myLevel();
  if (!u) loadUxp().then(() => myLevel() && Shell.redraw()).catch(() => {});
  const lvl = u?.level ?? 1;
  const into = u ? Math.max(0, u.xp - u.at) : 0;
  const span = u?.next ? u.next - u.at : 0;
  const kind = RH.session.kind === "email" || a?.kind === 2 ? "✉️ Email account" : "👛 Wallet account";
  return h(
    "div.rh-id-card",
    h(
      "div.rh-id-top",
      withRhFace(h("span.rh-id-badge", { "aria-hidden": "true" }, "🆔"), myRhPicture()), // your SendRH.com picture (sendrh/face.js)
      h("div", h("b.rh-id-handle", rhName()), mySendNo() ? h("div.rh-id-no", mySendIdWords()) : null, rhPictureAgainNote()),
    ),
    h(
      "div.rh-id-chips",
      h("span.chip.green", { "data-tip": "Your Sendy Universe level: XP from everything you earn here, counted by the game server (it never goes down)" }, u ? `Lv ${lvl} · ${u.title}` : "Lv …"),
      h("span.chip", { "data-tip": "How you joined" }, kind),
      RH.session.moderator ? h("span.chip.ice", { "data-tip": "This account holds the moderator role on-chain" }, "🛡️ Moderator") : null,
      a?.readOnly ? h("span.chip.red", { "data-tip": "rhAccountStanding: read-only accounts can't post, react or claim" }, `🔒 Read-only until ${a.readOnlyUntil > 3e10 ? "forever" : when(a.readOnlyUntil)}`) : null,
      rhSignedIn() ? h("span.chip.green", { "data-tip": "Your SendRH taps are relayed by the game server: no pop-ups" }, "🔑 Signed in") : h("span.chip.gold", { "data-tip": "Sign in to relay your taps" }, "Signed out"),
    ),
    h(
      "div.rh-power",
      // Send Power: SendRH.com's number, the only one the game shows (meta/sendpower.js)
      sendPowerLine({ back: "idoffice" }),
      h("span.rh-power-num", { "data-tip": "Your Universe XP: everything you earn in Sendy Universe (every place's actions, check-ins, ghosts, the Wall, calls, follows, the scores the game keeps, and what your Sendlings earn)" }, "✨ ", h("b", fmtN(u?.xp)), h("small", " XP")),
      span
        ? h("div.meter.meter-xp", { "data-tip": `${fmtN(into)} of ${fmtN(span)} XP into level ${lvl}` }, h("div.meter-label", h("span", `To level ${lvl + 1}`), h("b.meter-val", `${fmtN(into)} / ${fmtN(span)}`)), h("div.meter-track", h("i.meter-fill", { style: { width: `${Math.min(100, (100 * into) / span)}%` } })))
        : null,
      h("small.dim", `This week's Biggest Sender XP: ${fmtN(p?.weekScore)} · Ghosts found: ${p?.eggsFound ?? 0}/100`),
    ),
    h(
      "div.row.wrap",
      h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your profile, handle, invites and wallets", onclick: go("idoffice") }, "🏢 Send ID Office"),
      h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your Send Power from SendRH.com, your level, the XP boards and the boost stack", onclick: go("power") }, "⚡ Send Power Tower"),
      h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your ghost collection and hints", onclick: go("ghosts") }, "👻 Ghost Gallery"),
    ),
  );
}

function walletsPart(redraw) {
  const a = RHX.account;
  const wallets = a?.wallets ?? [];
  const email = RH.session.kind === "email" || a?.kind === 2;
  const here = NET.testnet ? Wallet.account : me();
  const linked = here && wallets.some((w) => w.toLowerCase() === String(here).toLowerCase());
  return h(
    "section.rh-section",
    h("h3.sheet-sub", "Your wallets"),
    wallets.length
      ? h(
          "ul.rh-list",
          wallets.map((w, i) =>
            h("li", h("code", short(w)), String(w).toLowerCase() === String(a.primary).toLowerCase() ? h("span.chip.gold", { "data-tip": "The primary wallet: it can't be unlinked by the account's own wallets" }, "★ Primary") : null, h("small.dim", ` linked ${when(a.linkedAt[i])}`)),
          ),
        )
      : h("p.dim", email ? "No wallet linked yet. An email account plays Send Town without one; link a wallet to move money with it." : "—"),
    email && rhSignedIn() && here && !linked && wallets.length < 5 ? linkPanel(here, redraw) : null,
    email && !here && NET.testnet ? h("div.stack", h("p.dim", "Connect a wallet in this browser to link it to your Send ID."), connectButtons()) : null,
    !email ? h("p.dim", "Link more wallets (up to five), choose the primary or unlink at the Send ID Office: each change is signed by your own wallets on-chain.") : null,
  );
}

/** A proof field ("confirm it's you") for an email session outside its sudo window. */
function proofFields() {
  const open = RH.session.sudoUntil && Number(RH.session.sudoUntil) > Date.now();
  if (open) return { el: null, read: () => ({}) };
  const pw = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Your password", "data-tip": "Confirm it's you: your Send Town password" });
  const code = RH.session.twofa ? h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, "aria-label": "Authenticator code", "data-tip": "And a fresh code from your authenticator app" }) : null;
  return {
    el: h("div.rh-proof", h("small.rh-hint", "Confirm it's you first (opens a 30-minute window):"), h("label.field", "Password", pw), code ? h("label.field", "Authenticator code", code) : null),
    read: () => ({ password: pw.value, ...(code ? { code: code.value.replace(/\D/g, "") } : {}) }),
  };
}

/** "Link this wallet": the wallet signs RhLink (EIP-712, no gas); the operator links it (rhVouchLink). */
function linkPanel(wallet, redraw) {
  const proof = proofFields();
  const err = errLine();
  const b = h(
    "button.btn.btn-primary",
    { type: "button", "data-fn": "RhAccountsLinkFacet.rhLinkAccept", "data-tip": `Link ${short(wallet)} to your Send ID: the wallet signs its consent (EIP-712 RhLink, no gas) and the game server links it on-chain (rhVouchLink)` },
    `🔗 Link this wallet (${short(wallet)})`,
  );
  b.onclick = async () => {
    showErr(err, null);
    b.disabled = true;
    const r = await act("Linked this wallet to your Send ID", () => linkWallet(wallet, proof.read()), { xp: 30, sound: "unlock" });
    b.disabled = false;
    if (r) {
      await rhRefresh();
      await readMe(true);
      redraw();
    }
  };
  return h("div.rh-callout", h("p", `This browser's wallet ${short(wallet)} isn't linked to your Send ID yet.`), proof.el, b, err);
}

/** The EIP-712 door (testnet wallets); the practice chain's server signs no typed data, so there the operator offers and the wallet accepts (rhLinkAccept). */
async function linkWallet(wallet, proof) {
  // no deadline of ours: the server sets it ten minutes after the chain's own clock, which a time machine may have moved past this computer's
  const res = await fetch(`/api/rh/account/link?wallet=${wallet}${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" });
  const td = await res.json();
  if (!res.ok) throw Object.assign(new Error(td.error ?? `HTTP ${res.status}`), { userFacing: true });
  const json = JSON.stringify({
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...td.types },
    domain: td.domain,
    primaryType: td.primaryType,
    message: td.message,
  });
  let signature = null;
  if (NET.testnet) {
    dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "asking" } }));
    try {
      signature = await Wallet.provider.request({ method: "eth_signTypedData_v4", params: [wallet, json] });
    } catch (e) {
      if (isRejection(e)) throw new TxError({ name: "Canceled", args: [], text: "You canceled it in your wallet." }, { preflight: true, cancelled: true });
      throw e;
    } finally {
      dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "done" } }));
    }
  } else {
    signature = await rpc("eth_signTypedData_v4", [wallet, json]).catch(() => null);
  }
  if (signature) return rhApi("account/link", { wallet, deadline: String(td.message.deadline), signature, ...proof });
  // the practice chain: the operator offers (rhVouchOffer), the wallet accepts within 10 minutes (rhLinkAccept)
  await rhApi("account/offer", { wallet, ...proof });
  return sendAs("RhAccountsLinkFacet", "rhLinkAccept", [BigInt(RH.account)], { from: wallet, label: "🔗 Accept the link to your Send ID" });
}

function securityPart(redraw) {
  const box = h("section.rh-section", h("h3.sheet-sub", "Sign-in and security"), h("p.dim", "Reading your sessions…"));
  (async () => {
    const list = await rhApi("auth/sessions").then((r) => r.sessions ?? []).catch(() => []);
    const email = RH.session.kind === "email" || RHX.account?.kind === 2;
    const parts = [
      h("h3.sheet-sub", "Sign-in and security"),
      h(
        "ul.rh-list",
        list.map((s) => h("li", h("span", s.kind === "email" ? "✉️" : "👛"), h("span", s.current ? h("b", " This browser") : ` Session ${s.id}`), h("small.dim", ` · started ${when(s.startedAt)} · last seen ${when(s.lastSeen)}`))),
      ),
      list.length > 1
        ? h(
            "button.btn.btn-ghost.btn-sm",
            {
              type: "button",
              "data-tip": "Signs out every other browser that's signed in to this Send ID",
              onclick: async () => {
                const r = await rhApi("auth/sessions", undefined, "DELETE").catch((e) => (toast(`⚠️ ${e.message}`, { kind: "bad" }), null));
                if (r) toast(`Signed out ${r.endedOthers} other session${r.endedOthers === 1 ? "" : "s"}.`);
                redraw();
              },
            },
            "End other sessions",
          )
        : null,
    ];
    if (email) parts.push(twoFactor(redraw), passwordChange());
    else parts.push(h("p.dim", "Your wallet is your key: every security change is signed by it, so there's no password or authenticator here."));
    clear(box, parts);
  })();
  return box;
}

function twoFactor(redraw) {
  const on = RH.session.twofa === "totp";
  const err = errLine();
  const box = h("div.rh-callout", h("b", on ? "🔐 Two-factor is on" : "Two-factor is off"), h("p.dim", on ? "Every sign-in asks for a code from your authenticator app." : "Add an authenticator app (Google Authenticator, 1Password, Authy…): every sign-in then needs its 6-digit code too."));
  if (on) {
    const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, "aria-label": "Authenticator code", "data-tip": "A fresh code from your authenticator app" });
    box.append(
      h("label.field", "Code to turn it off", code),
      h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Turns two-factor off (needs a fresh code)", onclick: async () => { showErr(err, null); try { await rhApi("2fa/disable", { code: code.value.replace(/\D/g, "") }); await rhRefresh(); toast("🔓 Two-factor is off."); redraw(); } catch (e) { showErr(err, e); } } }, "Turn off two-factor"),
      err,
    );
    return box;
  }
  const proof = proofFields();
  const start = h(
    "button.btn.btn-primary.btn-sm",
    {
      type: "button",
      "data-tip": "Makes a secret for your authenticator app",
      onclick: async () => {
        showErr(err, null);
        try {
          const r = await rhApi("2fa/totp/setup", proof.read());
          const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, "aria-label": "Authenticator code", "data-tip": "The 6-digit code the app shows now" });
          clear(
            box,
            h("b", "Add Send Town to your authenticator"),
            h("p.dim", "In the app, add an account by key (or open the link on this device), then type the code it shows."),
            h("label.field", "Secret key", h("input", { readonly: true, value: r.secret, "aria-label": "Secret key", "data-tip": "Type this key into your authenticator app", onfocus: (e) => e.target.select() })),
            h("a.btn.btn-ghost.btn-sm", { href: r.uri, "data-tip": "Opens your authenticator app with this key, if it's on this device" }, "Open in my authenticator app"),
            h("label.field", "Code from the app", code),
            h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Turns two-factor on once the code checks out", onclick: async () => { showErr(err, null); try { await rhApi("2fa/totp/enable", { code: code.value.replace(/\D/g, "") }); await rhRefresh(); toast("🔐 Two-factor is on."); redraw(); } catch (e) { showErr(err, e); } } }, "Turn on"),
            err,
          );
        } catch (e) {
          showErr(err, e);
        }
      },
    },
    "Set up two-factor",
  );
  box.append(proof.el ?? "", start, err);
  return box;
}

function passwordChange() {
  const cur = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Current password", "data-tip": "Your password now" });
  const next = h("input", { type: "password", autocomplete: "new-password", minlength: 8, "aria-label": "New password", "data-tip": "At least 8 characters" });
  const code = RH.session.twofa ? h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, "aria-label": "Authenticator code", "data-tip": "A fresh code from your authenticator app" }) : null;
  const err = errLine();
  return h(
    "details.rh-more",
    h("summary", { "data-tip": "Change your Send Town password" }, "Change password"),
    h("label.field", "Current password", cur),
    h("label.field", "New password (at least 8 characters)", next),
    code ? h("label.field", "Authenticator code", code) : null,
    h(
      "button.btn.btn-primary.btn-sm",
      {
        type: "button",
        "data-tip": "Changes your password and signs out your other sessions",
        onclick: async () => {
          showErr(err, null);
          if (next.value.length < 8) return showErr(err, new Error("The new password needs at least 8 characters."));
          try {
            const r = await rhApi("account/password", { currentPassword: cur.value, password: next.value, ...(code ? { code: code.value.replace(/\D/g, "") } : {}) });
            toast(`🔑 Password changed; ${r.endedOthers ?? 0} other session(s) signed out.`);
            cur.value = next.value = "";
          } catch (e) {
            showErr(err, e);
          }
        },
      },
      "Change password",
    ),
    err,
  );
}

function mutesPart() {
  const box = h("section.rh-section", h("h3.sheet-sub", "Muted"), h("p.dim", "…"));
  rhApi("mutes")
    .then(({ muted = [] }) =>
      clear(
        box,
        h("h3.sheet-sub", "Muted"),
        muted.length
          ? h(
              "ul.rh-list",
              muted.map((a) =>
                h(
                  "li",
                  h("span", `Send ID #${a}`),
                  h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Unmute Send ID #${a}: their notifications reach your bell again`, onclick: async (e) => { await rhApi(`mutes/${a}`, undefined, "DELETE").catch(() => {}); e.target.closest("li").remove(); toast(`Unmuted Send ID #${a}.`); } }, "Unmute"),
                ),
              ),
            )
          : h("p.dim", "Nobody. Mute someone from a notification in the 🔔 bell: their doings stop reaching it."),
      ),
    )
    .catch(() => clear(box));
  return box;
}

function playAs() {
  if (NET.visitor) return h("section.rh-section", h("h3.sheet-sub", "The cast"), h("p.dim", "On the shared practice world you are your own account; the cast are the game's characters, played by the server."), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "See the cast", onclick: () => Shell.open("cast") }, "🎭 The cast"));
  return h(
    "section.rh-section",
    h("h3.sheet-sub", NET.testnet ? "The cast" : "Play as"),
    h("p.dim", NET.testnet ? "On the testnet you are your own wallet; the cast are the game's characters, played by the server." : "Switch the practice account you play as: each character is one of the chain's built-in accounts."),
    h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": NET.testnet ? "See the cast" : "Choose a character", onclick: () => Shell.open("cast") }, NET.testnet ? "🎭 The cast" : "🎭 Switch character"),
  );
}

// ------------------------------------------------------------------------------------
// the HUD chip and the bell
// ------------------------------------------------------------------------------------

/** What the chip and the who-line say of you: "12,345 Send Power (from SendRH.com) · level 7 Coin Curious". */
function meWords() {
  const sp = mySendPower(), u = myLevel();
  return `${sp.state === "connect" ? "no Send Power yet: connect SendRH.com to bring it" : `${fmtN(sp.points)} Send Power (from SendRH.com${sp.state === "live" ? "" : ", reconnect to keep it live"})`} · ${u ? `level ${u.level} ${u.title}` : "level …"}`;
}
/** The chip's Send Power (SendRH.com's, when connected) and level (the server's). */
const chipNums = (cls) => {
  const sp = mySendPower(), u = myLevel();
  return [sp.state === "connect" ? null : h(`span.${cls}`, "⚡", h("b#hud-power", compactPower(sp.points))), h("span.rh-chip-lv", u ? `Lv ${u.level}` : "Lv …")];
};
/** The HUD's SendRH chip: handle, Send ID, Send Power (from SendRH.com) and level (or "Get your Send ID"). */
export function hudChip() {
  if (!rhReady()) return null;
  if (isGuest())
    return NET.sendrh
      ? h("button.hud-pill.rh-chip.rh-chip-join", { type: "button", "data-tip": `You're exploring as a guest. ${SIGN_UP_TIP}`, "aria-label": "Sign in with SendRH.com", onclick: () => signUp() }, "🔗 ", h("b", "Sign in", h("span.rh-chip-free", " with SendRH")))
      : h("button.hud-pill.rh-chip.rh-chip-join", { type: "button", "data-tip": "You're exploring as a guest: sign up free (no wallet) to play, be seen and chat", "aria-label": "Sign up free", onclick: signUp }, "🆔 ", h("b", "Sign up", h("span.rh-chip-free", " free"))); // (a narrow phone shows "Sign up": sendrh.css)
  if (!rhJoined())
    return NET.sendrh
      ? h("button.hud-pill.rh-chip.rh-chip-join", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, "🔗 ", h("b", "Sign in", h("span.rh-chip-free", " with SendRH")))
      : h(
          "button.hud-pill.rh-chip.rh-chip-join",
          { type: "button", "data-tip": "Get your Send ID: join Send Town with your wallet or email", onclick: () => Shell.open("account") },
          "🆔 ",
          h("b", "Get your Send ID"),
        );
  return h(
    `button.hud-pill.rh-chip${rhSignedIn() ? "" : ".rh-chip-out"}`,
    { type: "button", "data-tip": `${rhName()}${mySendNo() ? ` · ${mySendIdWords()}` : ""} · ${meWords()}${SENDRH.me?.linked ? " · ✓ signed in with SendRH.com" : NET.sendrh ? " · connect SendRH.com for your Send ID" : ""}${rhSignedIn() ? "" : " · signed out: click to sign in"}`, onclick: () => Shell.open("account") },
    h("span.rh-chip-who", h("b.rh-chip-handle", rhName()), SENDRH.me?.linked ? h("small.rh-chip-rh", { "aria-label": "signed in with SendRH.com" }, "✓") : null, mySendNo() ? h("small.rh-chip-no", `#${mySendNo()}`) : null),
    h("span.rh-chip-l2", ...chipNums("rh-chip-power")),
    rhSignedIn() ? null : h("i.rh-chip-dot", { "aria-label": "signed out" }),
  );
}

/** On wide screens the Send ID rides in the HUD's name block (a third line under your name and title). */
export function hudWhoLine() {
  if (!rhReady()) return null;
  if (isGuest()) return h("small.rh-who.rh-who-join", "👀 Guest");
  if (!rhJoined()) return h("small.rh-who.rh-who-join", NET.sendrh ? "🔗 Sign in with SendRH" : "🆔 Get your Send ID");
  const sp = mySendPower();
  // as wide as the title line above it: the handle joins on very wide screens (it's in the tooltip and the account sheet)
  return h(
    "small.rh-who",
    { title: `${rhName()}${mySendNo() ? ` · ${mySendIdWords()}` : ""} · ${meWords()}` },
    h("b.rh-who-handle", `${rhName()} `),
    mySendNo() ? h("span.rh-who-no", `#${mySendNo()}`) : null,
    sp.state === "connect" ? null : " · ⚡",
    sp.state === "connect" ? null : h("b", compactPower(sp.points)),
    rhSignedIn() ? null : h("i.rh-who-out", { "aria-label": "signed out" }),
  );
}

/** The bell's unread count (the SendRH half). */
export const bellUnread = () => (rhSignedIn() ? RHX.bell.unread : 0);

const HREF = [
  [/^\/p\//, "wall"],
  [/^\/u\//, "plaza"],
  [/^\/calls\//, "calls"],
  [/^\/squad\//, "squads"],
  [/^\/community\//, "halls"],
  [/^\/arcade/, "arcade"],
  [/^\/idoffice/, "idoffice"], // a @handle taken back (gate/handle-watch.mjs): pick another there
];
const placeOf = (href) => HREF.find(([re]) => re.test(String(href ?? "")))?.[1] ?? null;
/** A line of the Support board's (an answer to your feedback): its page, /support#c12. */
const supportOf = (href) => (/^\/support(?:#c\d{1,12})?$/.test(String(href ?? "")) ? String(href) : null);
/** A party invite's line (meta/invites.js): /<page>?party=CODE → its code. */
const partyOf = (href) => /^\/[a-z]+\?party=([A-Z]{6}|[A-Z]{4})$/.exec(String(href ?? ""))?.[1] ?? null;

/** The SendRH half of the 🔔 sheet: notifications, mark read, mute. */
export function bellSection() {
  if (!rhReady()) return null;
  if (!rhSignedIn())
    return h("section.rh-bell", h("h3.sheet-sub", "Send Town"), h("p.dim", rhJoined() ? "Sign in to see your Send Town notifications here." : "Get a Send ID and your Send Town notifications (likes, replies, follows, calls) land here."), rhJoined() ? signInButton({ big: false, onDone: () => Shell.redraw() }) : h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Get your Send ID: one screen", onclick: () => Shell.open("account") }, "🆔 Get your Send ID"));
  const items = RHX.bell.items;
  const box = h(
    "section.rh-bell",
    h(
      "div.row",
      h("h3.sheet-sub", "Send Town"),
      h("span.spacer"),
      RHX.bell.unread
        ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Mark every Send Town notification read", onclick: async () => { await rhMarkRead().catch(() => {}); RHX.bell.items.forEach((i) => (i.read = true)); RHX.bell.unread = 0; Shell.redraw(); } }, "Mark all read")
        : null,
    ),
    items.length
      ? h(
          "ul.rh-notes",
          items.map((n) =>
            h(
              `li.rh-note${n.read ? "" : ".unread"}`,
              h("span.rh-note-icon", { "aria-hidden": "true" }, n.icon ?? "🔔"),
              h(
                "button.rh-note-text",
                {
                  type: "button",
                  "data-tip": partyOf(n.href) ? "Join the party (while it has room)" : supportOf(n.href) ? "See it on the Support page" : placeOf(n.href) ? "Open it" : "Mark it read",
                  onclick: async () => {
                    if (!n.read) {
                      await rhMarkRead([n.id]).catch(() => {});
                      n.read = true;
                      RHX.bell.unread = Math.max(0, RHX.bell.unread - 1);
                    }
                    if (supportOf(n.href)) return void (location.href = supportOf(n.href));
                    const party = partyOf(n.href);
                    if (party) {
                      const why = await import("../meta/invites.js").then((m) => m.joinByCode(party));
                      if (why) toast(`⚠️ ${why}`, { kind: "bad" });
                      return Shell.redraw();
                    }
                    const loc = placeOf(n.href);
                    if (loc) {
                      Shell.open(null);
                      goRoute(`loc/${loc}`);
                    } else Shell.redraw();
                  },
                },
                n.text,
                h("small.dim", ` · ${when(Math.floor(n.createdAt / 1000))}`),
              ),
              n.actor
                ? h("button.btn.btn-ghost.btn-sm.rh-mute", { type: "button", "data-tip": `Mute Send ID #${n.actor}: their doings stop reaching your bell (you can unmute in your account)`, onclick: async () => { try { await rhApi("mutes", { account: n.actor }); RHX.bell.items = RHX.bell.items.filter((x) => x.actor !== n.actor); toast(`🔇 Muted Send ID #${n.actor}.`); Shell.redraw(); } catch (e) { toast(`⚠️ ${e.message}`, { kind: "bad" }); } } }, "🔇")
                : null,
            ),
          ),
        )
      : h("p.dim", "No Send Town notifications yet. Post on the Wall, follow someone or make a call, and replies, likes and follows land here."),
  );
  return box;
}

// ------------------------------------------------------------------------------------
// one daily check-in: the calendar's (shards, local) and the on-chain one (XP, relayed)
// ------------------------------------------------------------------------------------

/** Whether anything is left to check in today: the calendar, or the on-chain check-in. */
export const checkInWaiting = () => !checkedInToday() || Boolean(rhSignedIn() && RHX.checkin?.open);

/** The on-chain half's state, in words, for the calendar sheet. */
export function chainCheckInLine() {
  if (!rhReady() || !P.world.modules.rhPoints) return null;
  if (!rhJoined()) return h("p.dim.rh-ci", "⚡ XP check-in: get your Send ID and the same press also checks it in for +60 XP, once a day.");
  if (!rhSignedIn()) return h("div.rh-ci", h("p.dim", "⚡ XP check-in: sign in and the same press also checks in your Send ID for XP (sent for you: no pop-up)."), signInButton({ big: false, onDone: () => Shell.redraw() }));
  const c = RHX.checkin;
  if (!c) return h("p.dim.rh-ci", "⚡ Reading your XP check-in…");
  if (c.open) return h("p.rh-ci.good", "⚡ XP check-in is open: +60 XP for your Send ID (sent for you: no pop-up).");
  // the chain's clock (the practice chain's time machine moves it), not this computer's
  return h(
    "p.dim.rh-ci",
    "⚡ XP check-in: done. The next one ",
    countdown(c.nextAt, { prefix: "opens in", ready: "is open now", onReady: () => readMe(true).then(() => Shell.redraw()), tip: "At 00:00 UTC, on the chain's clock, with every other daily thing" }),
    ".",
  );
}

/**
 * One press, both check-ins: the on-chain rhCheckIn (relayed, only when signed in
 * and open), then the calendar's reward. Returns whether either happened.
 */
export async function checkInBoth(near, localCheckIn) {
  let any = false;
  if (rhSignedIn() && P.world.modules.rhPoints) {
    await readMe(true).catch(() => {});
    if (RHX.checkin?.open) {
      const r = await act("Checked in on-chain: XP", () => rhAct("RhPointsFacet", "rhCheckIn", [], { label: "⚡ XP check-in" }), { sound: "coin" });
      const ev = r?.logs?.find((l) => l.name === "RhCheckedIn");
      if (ev) {
        any = true;
        floatText(near, `+${fmtN(ev.args.awarded ?? ev.args[1])} ⚡`, { kind: "xp", big: true });
        master("rh-checkin", null, 0);
      }
      await readMe(true).catch(() => {});
    }
  }
  if (!checkedInToday() && (await localCheckIn(near))) any = true;
  return any;
}

// ------------------------------------------------------------------------------------
// the ghost hunt (rhPoints eggs)
// ------------------------------------------------------------------------------------

let CATALOG = null;
/** The 100 ghosts: { ghosts: [{ id, place, how, hint, name, line, secret }] }. */
export const ghostCatalog = () => (CATALOG ??= fetch(new URL("./ghosts.json", import.meta.url)).then((r) => r.json()));
/** Finds kept in the save: spotted before you had a Send ID, and claims halfway done (committed, not revealed). */
export const ghostSave = () => {
  P.ghosts ??= { pending: [], claims: {} };
  P.ghosts.pending ??= [];
  P.ghosts.claims ??= {};
  return P.ghosts;
};

/** The player's finds on-chain (rhEggs): { found: Set, unpaid: Set }. */
export async function readEggs(force = false) {
  if (!RH.account || !P.world.modules.rhPoints) return { found: new Set(), unpaid: new Set() };
  if (!force && RHX.eggs && Date.now() - RHX.eggs.at < 10_000) return RHX.eggs;
  const v = await quiet(() => view("RhPointsViewFacet", "rhEggs", [BigInt(RH.account)]));
  RHX.eggs = { found: new Set([...v.found].map(Number)), unpaid: new Set([...v.unpaid].map(Number)), at: Date.now() };
  return RHX.eggs;
}

/** The commitment, computed here (asking a node would show it the secret): keccak256(abi.encode(account, id, secret, salt)). */
export const commitmentOf = (account, id, secret, salt) => keccak256(coder.encode(["uint256", "uint256", "bytes32", "bytes32"], [BigInt(account), BigInt(id), secret, salt]));
/** The hash the owner hid: keccak256(abi.encode(id, secret)). */
export const ghostHash = (id, secret) => keccak256(coder.encode(["uint256", "bytes32"], [BigInt(id), secret]));

/** Waits until a transaction sent now lands in a block after `block` (Robinhood Chain's block.number is the parent chain's). */
async function untilAfter(block, onStatus) {
  for (let i = 0; i < 90; i++) {
    const b = await rpc("eth_getBlockByNumber", ["latest", false]);
    // an automining chain mines the reveal in the next block; an Arbitrum chain reads the parent block number
    const next = b.l1BlockNumber != null ? Number(b.l1BlockNumber) : Number(b.number) + 1;
    if (next > Number(block)) return;
    onStatus?.(`waiting for the next block (${i * 2}s)…`);
    await sleep(2000);
  }
}

/**
 * Claims a ghost: rhEggCommit(commitment), then in a later block
 * rhEggReveal(id, secret, salt), both relayed when signed in (no pop-ups).
 * A claim halfway done (the save keeps its salt) picks up at the reveal.
 * Use inside act(). Returns { id, awarded, found }.
 */
export async function claimGhost(g, onStatus) {
  if (!RH.account) throw Object.assign(new Error("Get your Send ID first: a ghost is kept by a Send ID."), { userFacing: true });
  const st = ghostSave();
  const account = BigInt(RH.account);
  let c = st.claims[g.id];
  if (c && c.account !== String(account)) c = null;
  let at = 0;
  if (c) {
    const [who, blockNo] = await view("RhPointsViewFacet", "rhEggCommitment", [c.commitment]);
    if (BigInt(who) !== account) c = null;
    else at = Number(blockNo);
  }
  if (!c) {
    const salt = randomHex32();
    c = { account: String(account), salt, commitment: commitmentOf(account, g.id, g.secret, salt) };
    onStatus?.("sealing your claim…");
    await rhAct("RhPointsFacet", "rhEggCommit", [c.commitment], { label: `👻 Ghost #${g.id}: commit` });
    st.claims[g.id] = c;
    save();
    const [, blockNo] = await view("RhPointsViewFacet", "rhEggCommitment", [c.commitment]);
    at = Number(blockNo);
  }
  await untilAfter(at, onStatus);
  onStatus?.("revealing…");
  let r;
  for (let tries = 0; ; tries++) {
    try {
      r = await rhAct("RhPointsFacet", "rhEggReveal", [BigInt(g.id), g.secret, c.salt], { label: `👻 Ghost #${g.id}: reveal` });
      break;
    } catch (e) {
      if (!(e instanceof TxError) || e.decoded?.name !== "RhEggRevealTooSoon" || tries >= 8) throw e;
      onStatus?.("one more block…");
      await rhNudge(); // an idle chain makes no block by itself; on Robinhood Chain the parent block (~12 s) must move too
      await sleep(2500);
    }
  }
  delete st.claims[g.id];
  st.pending = st.pending.filter((x) => x !== g.id);
  save();
  const paid = r.logs?.find((l) => l.name === "RhEggPaid");
  const eggs = await readEggs(true).catch(() => null);
  if (eggs) P.rh = { ...(P.rh ?? {}), ghosts: eggs.found.size };
  master(`ghost:${g.id}`, null, 0);
  return { id: g.id, awarded: paid ? Number(paid.args.amount ?? paid.args[2]) : 0, found: eggs?.found.size ?? null, unpaid: eggs?.unpaid.has(g.id) ?? false };
}

/** Claims inside act(), with the find's own words in the toast. Returns the result or null. */
export async function catchGhost(g, near, onStatus) {
  const o = { xp: 20, sound: "rare" };
  const r = await act(`👻 Ghost #${g.id} caught: ${g.name}`, async () => {
    const out = await claimGhost(g, onStatus);
    o.okText = `👻 Ghost #${g.id}: ${g.line} ${out.awarded ? `+${fmtN(out.awarded)} XP` : "(the day is full: it pays later)"} · ${out.found ?? "?"}/100`;
    return out;
  }, o);
  if (r) {
    burst(near, { kind: "magic", count: 34 });
    if (r.awarded) floatText(near, `+${fmtN(r.awarded)} ⚡`, { kind: "xp", big: true });
    if (r.found === 100) reveal({ title: "All 100 ghosts!", subtitle: "The hunt is complete", icon: "👻", rarity: "legendary", note: "Every ghost in Sendy Universe, found." }).catch(() => {});
  }
  return r;
}

const TARGET = { art: ".scene-art", name: ".scene-name", host: ".scene-host-face, .scene-host .say-bubble", blurb: ".scene-blurb" };
const typingIn = (t) => t?.closest?.("input, textarea, select, [contenteditable]");
const overlayUp = () => document.querySelector(".dlg, .fx-reveal, .modal, .title-screen");
const KONAMI = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"];
const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[.,!?;:"“”]+$/g, "").trim();

/**
 * The scene hook (engine/scene.js calls it for every building): arms the place's
 * unfound ghosts' detectors, and for an email-only player in a place that moves
 * money, shows "Connect a wallet to play this". Returns the cleanup.
 */
export function sceneHook(scene, id) {
  const offs = [];
  let dead = false;
  const cleanup = () => {
    dead = true;
    offs.splice(0).forEach((f) => f());
  };
  if (!P.world?.modules?.rhAccounts) return cleanup;
  try {
    walletBanner(scene, id);
  } catch {}
  if (!P.world.modules.rhPoints) return cleanup;
  (async () => {
    const cat = await ghostCatalog().catch(() => null);
    const mine = cat?.ghosts.filter((g) => g.place === id) ?? [];
    if (!mine.length || dead) return;
    const eggs = await readEggs().catch(() => ({ found: new Set() }));
    const st = ghostSave();
    const open = mine.filter((g) => !eggs.found.has(g.id) && !st.pending.includes(g.id));
    if (dead || !open.length) return;
    armAll(scene, open, offs, () => dead);
  })();
  return cleanup;
}

function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

function armAll(scene, list, offs, isDead) {
  const shown = new Set();
  const fire = (g, near) => {
    if (isDead() || shown.has(g.id)) return;
    shown.add(g.id);
    offs.push(summon(scene, g, near));
  };
  const parsed = list.map((g) => {
    const [kind, ...rest] = g.how.split(":");
    return { g, kind, rest };
  });
  // typed words and the Konami code share one key listener (capture: a key mid-word is the hunt's, not M/J/Q's shortcut)
  const words = parsed.filter((p) => p.kind === "typed").map((p) => ({ g: p.g, word: p.rest.join(":").toLowerCase() }));
  const konami = parsed.find((p) => p.kind === "konami");
  if (words.length || konami) {
    let buf = "";
    let kpos = 0;
    offs.push(
      on(
        window,
        "keydown",
        (e) => {
          if (e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target) || overlayUp()) return;
          const k = String(e.key ?? "").toLowerCase();
          if (konami) {
            kpos = k === KONAMI[kpos] ? kpos + 1 : k === KONAMI[0] ? 1 : 0;
            if (kpos === KONAMI.length) {
              kpos = 0;
              fire(konami.g);
            }
          }
          if (k.length !== 1 || !words.length) return;
          buf = (buf + k).slice(-24);
          let mid = false;
          for (const w of words) {
            if (buf.endsWith(w.word)) fire(w.g);
            for (let i = 2; i <= Math.min(w.word.length, buf.length) && !mid; i++) if (buf.endsWith(w.word.slice(0, i))) mid = true;
          }
          if (mid && "mjq".includes(k)) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        true,
      ),
    );
  }
  for (const { g, kind, rest } of parsed) {
    if (kind === "console") {
      const name = rest[0];
      const fn = () => (fire(g), "nice.");
      window[name] = fn;
      offs.push(() => window[name] === fn && delete window[name]);
    } else if (kind === "taps") {
      const [where, n, ms] = [rest[0], Number(rest[1]), Number(rest[2])];
      let hits = [];
      offs.push(
        on(scene, "pointerdown", (e) => {
          const el = e.target.closest?.(TARGET[where]);
          if (!el) return;
          const t = performance.now();
          hits = [...hits.filter((x) => !ms || t - x <= ms), t];
          if (hits.length >= n) {
            hits = [];
            fire(g, el);
          }
        }),
      );
    } else if (kind === "hold") {
      const [where, ms] = [rest[0], Number(rest[1])];
      let timer = 0;
      const stop = () => clearTimeout(timer);
      offs.push(
        on(scene, "pointerdown", (e) => {
          const el = e.target.closest?.(TARGET[where]);
          if (!el) return;
          stop();
          timer = setTimeout(() => fire(g, el), ms);
        }),
        on(window, "pointerup", stop),
        on(window, "pointercancel", stop),
        stop,
      );
    } else if (kind === "dwell") {
      const [where, ms] = [rest[0], Number(rest[1])];
      let timer = 0;
      let cur = null;
      const start = (el) => {
        if (cur === el) return;
        cur = el;
        clearTimeout(timer);
        timer = setTimeout(() => fire(g, el), ms);
      };
      const stop = () => {
        cur = null;
        clearTimeout(timer);
      };
      offs.push(
        on(scene, "pointerover", (e) => {
          const el = e.target.closest?.(TARGET[where]);
          if (el) start(el);
        }),
        on(scene, "pointerout", (e) => {
          const el = e.target.closest?.(TARGET[where]);
          if (el && !el.contains(e.relatedTarget)) stop();
        }),
        on(scene, "focusin", (e) => {
          const el = e.target.closest?.(TARGET[where]);
          if (el) start(el);
        }),
        on(scene, "focusout", stop),
        stop,
      );
    } else if (kind === "bottom") {
      const root = () => document.scrollingElement ?? document.documentElement;
      const atEnd = () => Math.ceil(scrollY + innerHeight) >= root().scrollHeight - 4;
      const scrolls = () => root().scrollHeight > innerHeight + 4;
      let travelled = 0;
      let last = scrollY;
      const check = () => {
        travelled += Math.max(0, scrollY - last);
        last = scrollY;
        if (atEnd() && (travelled >= 120 || !scrolls())) fire(g);
      };
      // a page too short to scroll: a downward scroll (wheel, keys, swipe) at its end counts
      const push = (down) => down && atEnd() && fire(g);
      offs.push(
        on(window, "scroll", check, { passive: true }),
        on(window, "wheel", (e) => push(e.deltaY > 0), { passive: true }),
        on(window, "keydown", (e) => !typingIn(e.target) && push(["End", "PageDown", "ArrowDown", " "].includes(e.key))),
      );
      let ty = null;
      offs.push(
        on(window, "touchstart", (e) => (ty = e.touches[0]?.clientY ?? null), { passive: true }),
        on(window, "touchmove", (e) => ty != null && push(ty - (e.touches[0]?.clientY ?? ty) > 30), { passive: true }),
      );
    } else if (kind === "stay") {
      const ms = Number(rest[0]);
      let seen = 0;
      const iv = setInterval(() => {
        if (document.visibilityState === "visible") seen += 1000;
        if (seen >= ms) {
          clearInterval(iv);
          fire(g);
        }
      }, 1000);
      offs.push(() => clearInterval(iv));
    } else if (kind === "select") {
      const phrase = norm(rest.join(":"));
      offs.push(
        on(document, "selectionchange", () => {
          const s = getSelection();
          if (!s || s.isCollapsed || !scene.contains(s.anchorNode)) return;
          if (norm(s.toString()) === phrase) fire(g, s.anchorNode.parentElement);
        }),
      );
    }
  }
}

/** Shows a ghost near `near` (or somewhere on screen): small, playful, still under reduced motion. Returns its remover. */
function summon(scene, g, near) {
  const el = h(
    "button.rh-ghost",
    { type: "button", "aria-label": `A ghost! Catch Ghost #${g.id}`, "data-tip": `Ghost #${g.id}: tap to catch it (rhEggCommit, then rhEggReveal a block later${rhSignedIn() ? ", relayed: no pop-ups" : ""})` },
    h("span.rh-ghost-body", { "aria-hidden": "true" }, "👻"),
    h("small.rh-ghost-say", "Boo!"),
  );
  if (reducedMotion()) el.classList.add("still");
  // place it: by what you touched, else a free spot on screen (clear of the HUD and the dock)
  const hud = document.querySelector(".hud")?.getBoundingClientRect().bottom ?? 60;
  const r = near?.getBoundingClientRect?.();
  let x = r ? r.right - 10 : innerWidth * (0.25 + Math.random() * 0.5);
  let y = r ? r.top + r.height / 2 - 30 : hud + 40 + Math.random() * Math.max(40, innerHeight - hud - 220);
  x = Math.max(8, Math.min(innerWidth - 80, x));
  y = Math.max(hud + 8, Math.min(innerHeight - 140, y));
  el.style.left = `${Math.round(x)}px`;
  el.style.top = `${Math.round(y)}px`;
  const status = (s) => {
    el.querySelector(".rh-ghost-say").textContent = s;
  };
  el.onclick = async () => {
    if (el.classList.contains("busy")) return;
    if (!rhJoined()) {
      const st = ghostSave();
      if (!st.pending.includes(g.id)) st.pending.push(g.id);
      save();
      SFX.play("reveal");
      toast(`👻 You spotted Ghost #${g.id}, “${g.name}”! Get a Send ID to keep it: it waits for you in the Ghost Gallery.`, { kind: "gold", ms: 6000 });
      el.remove();
      Shell.open("account");
      return;
    }
    if (!rhSignedIn()) {
      status("sign in first…");
      try {
        await signIn();
      } catch (e) {
        status("Boo?");
        toast(isRejection(e) ? "👛 Signing in keeps ghost claims free of pop-ups. Tap the ghost again when you're ready." : `⚠️ ${e.message ?? e}`, { kind: "gold" });
        return;
      }
    }
    el.classList.add("busy");
    const r = await catchGhost(g, el, status);
    el.classList.remove("busy");
    if (r) {
      el.classList.add("caught");
      setTimeout(() => el.remove(), 700);
    } else status("Boo? Try again");
  };
  document.body.append(el);
  SFX.play("magic");
  if (!reducedMotion()) pulse(el);
  toast(`👻 Something stirs… a ghost appeared!`, { kind: "gold" });
  return () => el.remove();
}
