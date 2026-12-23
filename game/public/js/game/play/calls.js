// The Calls Exchange: SendRH's Send Calls and "Sent It" (rhCalls,
// contracts/sendrh/CALLS.md), played in Send Town.
//   Make a Send Call   go on the record that a coin will run, through its WETH pair
//   Your calls         each call's live card: entry, Now, peak, the X ladder, grade, steps to settle
//   The calls board    everyone's calls: Send It!, the Senders, 🔥/🚀 reactions and comments
//   The trading floor  the cast call, Send It, cheer and comment too
//   The observatory    the pairs' 15-minute price observations; observe and settle
//   The rule book      the daily allowance, the grades and the module's numbers
//   👑 Owner's desk    the floors, what a Sender's holding must be worth, and the factories
// Prices are honest about time: a call's entry is the average from the call to
// the first observation 15 minutes or more later, and an X rung pays only when
// the price held across two observations after an hour of history. On the
// testnet that is real time, so every wait is a countdown with the next thing
// to do beside it.
import { keccak256, toUtf8Bytes, concat } from "/vendor/ethers.min.js";
import { C, NET, TxError, ZeroAddress, bytes32Text, call, send, timeTravel } from "../../chain.js";
import { CAST, G, act, me, pointsShown, quietly, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { ago, clear, h, toast } from "../../ui.js";
import { isOwner, live as kitLive, now, refuse } from "../../screens/kit.js";
import { burst, floatText, flyTo, pulse } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhJoined, rhRead, rhRefresh, rhSignInWithWallet, rhSignedIn, rhWrite, rhWriteAsCast } from "../../sendrh/rh.js";
import { PERSONAS, castTrade, renounceAsk, tiny } from "./memes.js";
import { mustConfirm } from "../../screens/forge.js";
import { idWay } from "./idoffice.js";
import { shortAddr as short } from "../../helpers.js";

/** A readout that redraws itself (the game's reads, never the player's Codex); a detached one stops reading. */
const live = (draw, tag) => {
  let el = null;
  el = kitLive(quietly(async (e) => (el && !el.isConnected ? undefined : draw(e))), tag);
  return el;
};

const E18 = 10n ** 18n;
const Q112 = 2 ** 112;
const SQUAD_SPACE = 2n; // rhSpaceId(SQUAD, sid) = (2 << 248) | sid
const memes = () => P.world.seeds?.sendrh?.memes ?? [];
const memeOf = (token) => memes().find((m) => m.token.toLowerCase() === String(token).toLowerCase());
const symOf = (token) => memeOf(token)?.symbol ?? `${String(token).slice(0, 6)}…`;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const meIdx = () => (NET.testnet ? 0 : P.player ?? 0);
const price = (uq) => Number(uq) / Q112; // UQ112x112 → WETH per coin
const xn = (wad) => Number(wad) / 1e18; // WAD X: 1 = +100%
const fmtX = (wad) => {
  const x = xn(wad);
  return `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}x`;
};
const pctOf = (wad) => `${xn(wad) >= 0 ? "+" : "−"}${Math.abs(xn(wad) * 100).toFixed(0)}%`;
const fmtW = (wei, d = 3) => (Number(wei) / 1e18).toLocaleString("en-US", { maximumFractionDigits: d });
const gradeOf = (b) => {
  const s = String(b ?? "");
  if (!s.startsWith("0x")) return s || "-";
  const c = parseInt(s.slice(2, 4), 16);
  return c ? String.fromCharCode(c) : "-";
};
const rungPays = (m) => 170 + 17 * (m - 1);
const squadSpace = (sid) => (BigInt(sid) ? (SQUAD_SPACE << 248n) | BigInt(sid) : 0n);

const st = {
  coin: 0,
  looked: new Set(), // coins whose details the player opened before calling (the site's viewedDetail)
  squad: "0",
  board: "new",
  open: new Set(), // cards and threads the player has open, kept across redraws
  drafts: new Map(), // unsent comments
  pending: [], // the player's own calls on their way to the chain
  cast: 1,
  skew: 0, // chain time − wall time, from the last read
};
const chainNow = () => Date.now() / 1000 + st.skew;
const tick = async () => {
  const t = await now();
  st.skew = t - Date.now() / 1000;
  return t;
};
const when = (ts) => {
  const d = Number(ts) - chainNow();
  return d <= 0 ? "now" : `in ${ago(d)}`;
};

// --- who is who -----------------------------------------------------------------------------
const handles = new Map();
/** An account's @handle (cached). */
function handleOf(id) {
  id = Number(id);
  if (!id) return Promise.resolve("nobody");
  if (!handles.has(id)) handles.set(id, view("RhAccountsViewFacet", "rhAccount", [BigInt(id)]).then((a) => a.handle || `#${id}`).catch(() => `#${id}`));
  return handles.get(id);
}
const at = (handle, id) => (Number(id) === RH.account ? "you" : `@${handle}`);

// --- words ---------------------------------------------------------------------------------------
// The cast's lines are kept by the game server like anyone's (rhWriteAsCast, under a fresh random
// salt). Older lines were hashed with a public salt (CAST_SALT): those are still read back from the
// dictionary below, shown only after checking keccak256(salt ‖ words) against the hash the chain holds.
// New lines never use it: a public salt lets anyone store the words first.
const CAST_SALT = keccak256(toUtf8Bytes("send-town:cast-words:v1"));
const castHash = (text) => keccak256(concat([CAST_SALT, toUtf8Bytes(text)])).toLowerCase();
/** A cast member's new line, stored by the game server: { hash, bytes } for the move. */
async function castLine(i, kind, text) {
  try {
    return { ...(await rhWriteAsCast(C.accounts[i], kind, text)), text };
  } catch (e) {
    throw Object.assign(new Error(`The game server could not keep ${CAST[i].name()}'s words just now (${e.message ?? e}), so nothing was sent. Try again in a moment.`), { userFacing: true });
  }
}
/** keccak256(salt ‖ text) === hash: the store's words are the ones the chain committed to. */
function matches(it, hash) {
  try {
    return Boolean(it?.salt && typeof it.text === "string") && keccak256(concat([it.salt, toUtf8Bytes(it.text)])).toLowerCase() === hash;
  } catch {
    return false;
  }
}
const CALL_LINES = {
  1: "Called $SYM, Just Send It. 🚀",
  2: "Trust me bro, $SYM is going to 50x. 😈",
  3: "$SYM looks good… I think? Calling it before I chicken out.",
  4: "$SYM. I'm holding this one forever. 💎",
  5: "Planted a little $SYM. Let's see it grow. 🌱",
  6: "The runes say $SYM. 🔮",
  7: "Aped $SYM. Wen moon, ser? 🐸",
};
const CHEERS = ["Diamond hands! 💎", "LFG 🚀", "Holding with you.", "This is the way.", "Sent it too! 🔥", "Wen moon? 🐸"];
let castDict = null;
function castDictionary() {
  if (castDict) return castDict;
  castDict = new Map();
  for (const m of memes()) for (const line of Object.values(CALL_LINES)) castDict.set(castHash(line.replace("$SYM", `$${m.symbol}`)), line.replace("$SYM", `$${m.symbol}`));
  for (const line of CHEERS) castDict.set(castHash(line), line);
  return castDict;
}
const words = new Map(); // hash → { text, cast? } | { deleted }
/** The words of hashes the chain holds: from the content store, or a cast line checked against its hash. */
async function readWords(hashes) {
  const want = [...new Set(hashes.map((x) => String(x).toLowerCase()))].filter((x) => /^0x[0-9a-f]{64}$/.test(x) && !words.has(x));
  if (!want.length) return;
  const got = await rhRead(want).catch(() => new Map());
  const dict = castDictionary();
  for (const x of want) {
    const it = got.get(x);
    if (it?.text && !it.deleted && matches(it, x)) words.set(x, { text: it.text });
    else if (dict.has(x)) words.set(x, { text: dict.get(x), cast: true });
    else if (it?.deleted) words.set(x, { deleted: true });
    // not readable (yet): an unconfirmed or private item is asked again on the next redraw
  }
}
function wordsEl(hash, fallback = "Words not readable here (a private squad's, or removed).") {
  const w = words.get(String(hash).toLowerCase());
  if (!w) return h("p.pl-calls-note.is-hidden", fallback);
  if (w.deleted) return h("p.pl-calls-note.is-hidden", "Removed by a moderator (the hash stays on-chain).");
  return h("p.pl-calls-note", { "data-tip": w.cast ? "An older cast line: the page checked keccak256(public salt ‖ words) against the hash on-chain" : "The words from the content store; their salted hash is on-chain" }, w.text);
}

// --- friendlier refusals ------------------------------------------------------------------------
const WHY = {
  RhCallsDuplicate: (a) => `You already called this coin here (call #${a[0]}). A call is permanent: one per coin, per wall.`,
  RhCallsDailyLimit: (a) => `You've made ${a[1]} of today's ${a[0]} calls. The next slot frees ${when(a[2])}.`,
  RhCallsOwnToken: (a) => `That coin's owner() is one of your wallets (${short(a[1])}): no calling your own token. Renounce it at the Meme Market's dev desk first, or call a coin you don't own.`,
  RhCallsThinPool: (a) => `The pool holds ${fmtW(a[0])} WETH of value, under the ${fmtW(a[1])} WETH floor.`,
  RhCallsTooSoon: (a) => `This pair was observed less than 15 minutes ago. The next observation is possible ${when(a[1])}.`,
  RhCallsOwnCall: () => "That's your own call: you can't Send It on it.",
  RhCallsNotSender: () => "They haven't Sent It on this call.",
  RhCallsNotSquadMember: (a) => `Only verified members of squad #${a[0]} can do that.`,
  RhCallsSquadsUnavailable: () => "Squad calls need Squad HQ in this diamond.",
  RhCallsUnknownCall: (a) => `There is no call #${a[0]}.`,
  RhCallsNoPrice: () => "That pair holds no reserves, so it has no price.",
  RhCallsEmptyText: () => "Say something first.",
  RhCallsSameValue: () => "Nothing to change: it's already set that way.",
  RhCallsBadFloors: () => "Those floors don't fit together: the rug floor can't be above the pool floor, and neither the pool floor nor the depth per X may be zero.",
  RhCallsUnknownFactory: (a) => `${short(a[0])} isn't a pair factory the owner has named.`,
  RhTokenNotListed: (a) => `$${symOf(a[0])} isn't on the listed tokens: calls and Sent Its take only coins the owner or a moderator listed (the curation that stands in for SendRH.com's price, liquidity and holder checks, which a chain can't read). Nothing was sent. A moderator lists coins at the Lodge.`,
  RhTokenIsQuote: (a) => `${short(a[0])} is a quote asset (WETH or a pin quote), never a coin of its own here.`,
  RhCallsBadHoldFloors: () => "The funded minimum must be above 0 and no more than the crew minimum.",
  RhRateLimited: (a) => `Slow down: the ${bytes32Text(a[1])} limit resets ${when(a[2])}.`,
  RhReadOnly: () => "Your account is read-only right now (see the Moderators' Lodge).",
  RhNoAccount: () => "This wallet has no Send ID yet: get one at the Send ID Office.",
};
/** A refusal's arguments in order, whether they came from the chain (a list) or the relay (named). */
function argsOf(d) {
  if (Array.isArray(d.args)) return d.args;
  const frag = [...C.errors.values()].find((x) => x.fragment.name === d.name)?.fragment;
  return frag ? frag.inputs.map((i) => d.args?.[i.name]) : Object.values(d.args ?? {});
}
async function explain(p) {
  try {
    return await p;
  } catch (e) {
    if (e instanceof TxError && WHY[e.decoded?.name]) {
      try {
        e.decoded.text = WHY[e.decoded.name](argsOf(e.decoded));
      } catch {}
    }
    throw e;
  }
}
let linked = { acct: -1, ok: false };
/**
 * A SendRH move, checked first with a free eth_call from the player's wallet (which
 * acts as their account), so a refusal is answered here and never reaches the relay.
 * An email account without a linked wallet skips the check (the relay checks too).
 */
async function check(contract, fn, args) {
  if (linked.acct !== RH.account) linked = { acct: RH.account, ok: Number(await view("RhAccountsViewFacet", "rhAccountOf", [me()]).catch(() => 0n)) === RH.account };
  if (!linked.ok) return;
  try {
    await call(G.diamond, contract, fn, args, me());
  } catch (e) {
    if (e instanceof TxError) e.preflight = true;
    throw e;
  }
}
async function move(contract, fn, args, o) {
  await check(contract, fn, args);
  return rhAct(contract, fn, args, o);
}
/** A stand-in hash for checking a move before its words are stored (any non-zero hash passes the same checks). */
const PROBE = "0x" + "11".repeat(32);
const eventOf = (r, name) => r?.logs?.find((l) => l?.name === name)?.args;
/** The XP a move paid the player, for its float (marked shown, so act() doesn't float it again). */
const pointsIn = (r, account = RH.account) => {
  const n = (r?.logs ?? []).filter((l) => l?.name === "RhPointsAwarded" && Number(l.args.account) === Number(account)).reduce((a, l) => a + Number(l.args.amount), 0);
  if (n && r.logs) pointsShown.add(r.logs);
  return n;
};

// --- the cast in SendRH --------------------------------------------------------------------------------
const CAST_HANDLES = { 1: "Sendy", 2: "Rugger", 3: "PaperHands", 4: "DiamondDave", 5: "FarmerSend", 6: "Merlina", 7: "PepeTheHodler" };
/** A cast member's Send ID, joining SendRH from their own wallet first if they never have (rhJoin). */
async function castAccount(i) {
  const from = C.accounts[i];
  if (!from) throw refuse(`${CAST[i].name()} isn't in this world.`);
  let id = Number(await view("RhAccountsViewFacet", "rhAccountOf", [from]));
  if (id) return id;
  let handle = CAST_HANDLES[i] ?? `cast${i}`;
  if (Number(await view("RhAccountsViewFacet", "rhHandleStatus", [handle, 0n]))) handle = `${handle}_${i}${Math.floor(Math.random() * 90 + 10)}`;
  await sendAs("RhAccountsFacet", "rhJoin", [handle, 3, "0x"], { from, label: `${nm(i)} joins SendRH as @${handle}` });
  id = Number(await view("RhAccountsViewFacet", "rhAccountOf", [from]));
  if (!id) throw refuse(`${CAST[i].name()} couldn't join SendRH.`);
  return id;
}

// --- the gate ------------------------------------------------------------------------------------
function gate(ctx) {
  if (!RH.ready) return station({ icon: "🏚️", title: "SendRH isn't in this world", desc: "This diamond has no SendRH modules, so there is nothing to call here." });
  if (!rhJoined())
    return station({
      icon: "🪪",
      title: "First, your Send ID",
      desc: `Every Send Call is made by a SendRH account, never by a bare wallet. ${idWay(ctx).guest ? idWay(ctx).how : "Join at the Send ID Office (one wallet transaction), then come back and sign in."}`,
      glow: true,
      actions: [h("button.btn.btn-primary.verb.verb-big", { type: "button", "data-tip": idWay(ctx).tip, "data-step": "rh-call", onclick: idWay(ctx).go }, h("span.verb-icon", { "aria-hidden": "true" }, idWay(ctx).guest ? "🆔" : "🪪"), h("span.verb-label", idWay(ctx, { label: "Get your Send ID →" }).words))],
    });
  if (!rhSignedIn())
    return station({
      icon: "🔑",
      title: "Sign in to SendRH",
      desc: "One signature, no gas. Then the game server relays your calls, Sent Its, reactions and comments: no wallet pop-up for each tap. Your notes are stored as words with their salted hash on-chain.",
      glow: true,
      actions: [verb("Sign in (one signature)", "rhSignInWithWallet: your wallet signs a sign-in message (EIP-4361). It never moves funds, grants no approvals and costs no gas.", () => rhSignInWithWallet(), { icon: "🔑", big: true, step: ["rh-signin", "rh-call"], sound: "unlock", done: "Signed in to SendRH" })],
    });
  return null;
}

// =================================================================================================
export default {
  host: () => (memes().length ? "Welcome to the Calls Exchange. Go on the record: call a coin, and when it runs, the chain pays your ladder. One call per coin, five a day, and no take-backs." : "The exchange is quiet: this world has no coins to call."),
  intro: [
    { who: 5, text: "Farmer Send here. This is where Send Town puts its money where its mouth is. Well, its reputation: nothing here costs a thing." },
    { who: 5, text: "Make a call on a coin and it's on-chain forever. Your entry is the average price from the moment you call to the first observation 15 minutes later, so nobody can pump the second they call." },
    { act: "point", text: "Every whole X it climbs pays a rung, once the price holds across two observations with an hour of history behind it. Others can Send It on your call, and if they hold the coin, they earn too." },
  ],

  async ready() {
    if (!RH.ready || !rhJoined() || !memes().length) return null;
    const ids = await view("RhCallsViewFacet", "rhCallsOf", [BigInt(RH.account), 0n, 100n]).catch(() => []);
    if (!ids.length) return null;
    const t = await now();
    const infos = await Promise.all([...ids].slice(-12).map((id) => view("RhCallsViewFacet", "rhCallInfo", [id]).catch(() => null)));
    const pairs = new Map();
    let n = 0;
    for (const c of infos.filter(Boolean)) {
      if (c.entryFixed) {
        if (Number(c.pendingSteps) > 0) n++;
        continue;
      }
      if (!pairs.has(c.pair)) pairs.set(c.pair, await view("RhCallsViewFacet", "rhPairInfo", [c.pair]).catch(() => null));
      const p = pairs.get(c.pair);
      if (p && Number(p.latest.timestamp) >= Number(c.createdAt) + 900 && t >= Number(c.createdAt) + 900) n++;
    }
    return n ? { count: n, text: `${n} call${n > 1 ? "s" : ""} of yours can be settled now` } : null;
  },

  play(root, ctx) {
    useCss("css/play/calls.css");
    root.append(grid(station({ icon: "⏳", title: "Opening the exchange…", desc: "Reading your Send ID and the board from the chain." })));
    let alive = true;
    const draw = async () => {
      if (!alive) return;
      await tick().catch(() => {});
      clear(root, view_(ctx));
    };
    rhRefresh().then(draw, draw);
    const off = onRh(() => draw());
    return () => {
      alive = false;
      off();
    };
  },
};

function view_(ctx) {
  if (!memes().length) return grid(station({ icon: "🏚️", title: "No coins to call", desc: "This world was deployed without the SendRH seed's test coins (lib/seeds/sendrh.ts), so there are no pairs to call." }));
  const g = gate(ctx);
  const note = h(
    "div.pl-calls-banner",
    { role: "note", "data-tip": "Each pair is observed at most every 15 minutes. A call's entry is the average up to the first observation 15 minutes or more after it; a rung pays once the price held across two observations with an hour of history. The game server observes every 15 minutes and settles hourly; you can do either yourself whenever it's due." },
    h("b", "⏱️ Prices are time-averaged:"),
    h("span", ` an entry fixes 15 minutes after the call, and a rung needs two observations 15 minutes apart${NET.testnet ? ". On the testnet that's real time." : "."}`),
  );
  return h("div", note, grid(g ?? makeCall(ctx), myCalls(ctx), board(ctx), floor(), observatory(), rules()), ownerDesk());
}

// --- make a call ------------------------------------------------------------------------------------
function makeCall(ctx) {
  const tiles = h("div.pl-calls-coins", { role: "radiogroup", "aria-label": "Which coin" });
  const note = h("textarea.pl-calls-text", { rows: 2, maxlength: 280, "aria-label": "Your call note", "data-tip": "Your note on the call: up to 280 characters, stored as words with their salted hash on-chain. Leave it empty for the default." });
  const count = h("small.pl-calls-count", "0 / 280");
  const where = h("select", { "aria-label": "Where to post the call", "data-tip": "The public wall, or a squad you may call in (rhSquadCanCall)" }, h("option", { value: "0" }, "📣 The public wall"));
  const look = h("details.pl-calls-look");
  const allowance = live(async () => {
    const a = await view("RhCallsViewFacet", "rhCallAllowance", [BigInt(RH.account)]);
    const left = Number(a.remaining);
    return h(
      "div.stack",
      meter({ label: "Calls left today", value: left, max: Number(a.limit), kind: left ? "gold" : "red", icon: "📣", text: `${left} of ${a.limit}`, tip: "rhCallAllowance: your earned daily limit (1 to 5) and how many calls you made today (the day turns at 00:00 UTC)" }),
      left ? null : h("div.row", countdown(Number(a.resetAt), { prefix: "All your calls are back in", ready: "Your calls are back", tip: "At 00:00 UTC, with every other daily thing", onReady: () => allowance.redraw() })),
      a.evalDue && Number(a.unscored) > 0 ? h("small.pl-calls-hint", `⚖️ ${a.unscored} matured call${Number(a.unscored) > 1 ? "s are" : " is"} due for today's judgement: +1 to your limit if one peaked at 1x or more, else −1. It reads each call's last settled peak, so settle them first.`) : null,
    );
  });
  const drawCount = () => (count.textContent = `${note.value.length} / 280`);
  note.addEventListener("input", drawCount);
  const pick = () => memes()[st.coin];
  const defaultNote = () => `Called $${pick().symbol}, Just Send It.`;
  const drawTiles = async () => {
    const list = memes();
    const mine = await Promise.all(list.map((m) => view("RhCallsViewFacet", "rhCallOf", [BigInt(RH.account), m.token, BigInt(st.squad)]).catch(() => 0n)));
    note.placeholder = defaultNote();
    clear(
      tiles,
      list.map((m, i) =>
        h(
          "button.pl-calls-coin",
          { type: "button", role: "radio", "aria-checked": String(i === st.coin), "data-tip": mine[i] ? `You called ${m.symbol} here already (call #${mine[i]})` : `${m.name}: call it through its WETH pair`, onclick: () => ((st.coin = i), drawTiles(), drawLook()) },
          h("b", `$${m.symbol}`),
          h("small", mine[i] ? `✅ called #${mine[i]}` : m.name.replace(" (test)", "")),
        ),
      ),
    );
  };
  const drawLook = async () => {
    const m = pick();
    clear(look, h("summary", { "data-tip": "Opens the coin's facts. Calls made without looking carry the site's “no DYOR” badge (viewedDetail = false)." }, `🔍 Look at $${m.symbol} first`, st.looked.has(m.token) ? h("small.good", " ✓ looked") : null));
    look.open = false;
  };
  look.addEventListener("toggle", async () => {
    if (!look.open || look.querySelector(".pl-calls-facts")) return;
    const m = pick();
    st.looked.add(m.token);
    const [info, owner, held, paying] = await Promise.all([view("RhCallsViewFacet", "rhPairInfo", [m.pair]), call(m.token, "TestMemeToken", "owner"), call(m.token, "TestMemeToken", "balanceOf", [me()]), view("RhCallsViewFacet", "rhHopPayingCall", [BigInt(RH.account), m.token]).catch(() => 0n)]);
    const [r0, r1] = await call(m.pair, "MockV2Pair", "getReserves");
    const t0 = await call(m.pair, "MockV2Pair", "token0");
    const coin0 = t0.toLowerCase() === m.token.toLowerCase();
    const spot = Number(coin0 ? r1 : r0) / Number(coin0 ? r0 : r1);
    look.append(
      h(
        "div.pl-calls-facts",
        stat({ label: "Spot price", value: tiny(spot), unit: "WETH", icon: "💱", tip: "From the pair's reserves right now" }),
        stat({ label: "Pool value", value: fmtW(info.latest.poolValue || 2n * BigInt(coin0 ? r1 : r0), 2), unit: "WETH", icon: "💧", tip: "Both sides, in WETH: the call needs at least the floor, and every X needs depth" }),
        stat({ label: "Observations", value: String(info.count), icon: "🔭", tip: "rhPairInfo: how many 15-minute observations the ring holds (up to 96: a day)" }),
        stat({ label: "You hold", value: (Number(held) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 0 }), unit: m.symbol, icon: "👛", tip: "In your own wallet" }),
      ),
      h("small.dim", { "data-tip": "rhHopPayingCall: your first Sent It on a coin is your one paying position on it (its hold bonus, while you hold)" }, Number(paying) ? `💰 Your paying Sent It on $${m.symbol} is on call #${paying}.` : `No paying Sent It on $${m.symbol} yet: your first one becomes it.`),
      listedLine(m),
      h("small.dim", owner === ZeroAddress ? "👑 Renounced: no owner." : owner.toLowerCase() === me().toLowerCase() ? "👑 You own this coin: the exchange will refuse your call on it. Renounce it at the Meme Market's dev desk." : `👑 Owner ${short(owner)}.`),
    );
    drawLook2();
  });
  const drawLook2 = () => {
    const sum = look.querySelector("summary");
    if (sum && !sum.querySelector(".good")) sum.append(h("small.good", " ✓ looked"));
  };
  where.addEventListener("change", () => ((st.squad = where.value), drawTiles()));
  // the squads the player may call in
  (async () => {
    const sids = await view("RhSquadViewFacet", "rhSquadMemberOf", [BigInt(RH.account)]).catch(() => []);
    for (const sid of sids) {
      const ok = await view("RhSquadViewFacet", "rhSquadCanCall", [sid, BigInt(RH.account)]).catch(() => false);
      const sq = await view("RhSquadViewFacet", "rhSquad", [sid]).catch(() => null);
      where.append(h("option", { value: String(sid), disabled: ok ? null : true }, `🔒 Squad: ${sq?.name ?? "#" + sid}${ok ? "" : " (members only)"}`));
    }
    where.value = st.squad;
  })();
  drawTiles();
  drawLook();
  const make = verb(
    "Make the call",
    "rhWrite stores your note's words, then rhCall(token, pair, noteHash, noteLen, squad, viewedDetail) puts the call on-chain for good, relayed by the game server (no pop-up). It pays the opening award, posts the call to the wall, and starts the entry window.",
    async () => {
      const m = pick();
      const squad = BigInt(st.squad);
      const a = await view("RhCallsViewFacet", "rhCallAllowance", [BigInt(RH.account)]);
      if (Number(a.remaining) === 0) throw refuse(`You've used today's ${a.limit} calls. They're all back ${when(a.resetAt)}.`);
      const dup = await view("RhCallsViewFacet", "rhCallOf", [BigInt(RH.account), m.token, squad]);
      if (dup) throw refuse(`You already called $${m.symbol} ${squad ? "in this squad" : "on the wall"} (call #${dup}). Calls are permanent: one per coin.`);
      const text = note.value.trim() || defaultNote();
      const pend = { symbol: m.symbol, text, squad, at: chainNow() };
      st.pending.push(pend);
      st.mine?.redraw();
      try {
        await check("RhCallsFacet", "rhCall", [m.token, m.pair, PROBE, BigInt(new TextEncoder().encode(text).length), squad, st.looked.has(m.token)]);
        const w = await rhWrite("callnote", text, squadSpace(squad));
        const r = await explain(move("RhCallsFacet", "rhCall", [m.token, m.pair, w.hash, BigInt(w.bytes), squad, st.looked.has(m.token)], { label: `📣 Call $${m.symbol}` }));
        words.set(String(w.hash).toLowerCase(), { text });
        note.value = "";
        drawCount();
        return r;
      } finally {
        st.pending = st.pending.filter((p) => p !== pend);
        drawTiles();
      }
    },
    {
      icon: "📣",
      big: true,
      fn: "RhCallsFacet.rhCall",
      step: "rh-call",
      xp: 25,
      sound: "launch",
      done: "Your call is on-chain",
      float: (r) => {
        const p = pointsIn(r);
        return p ? `+${p} XP` : "Called!";
      },
      after: (r, b) => {
        burst(b, { kind: "confetti", count: 30 });
        flyTo(b, "#hud-send", { icon: "⚡", count: 6 });
      },
    },
  );
  // A coin the player owns (the seed renounces every test coin, but one could still belong to them) would be refused (not your own
  // token): the big button becomes the renounce that makes it possible, then the call itself.
  const renounce = verb("Renounce it first", "TestMemeToken.transferOwnership(0x0) from your wallet: you own this test coin, and the exchange refuses a call on a coin whose owner() is one of your wallets. Renouncing gives up ownership for good (it has no other power), so you're asked to confirm; then the call can go through.", async () => {
    const m = pick();
    await mustConfirm(renounceAsk(m));
    return send({ from: me(), to: m.token, contract: "TestMemeToken", fn: "transferOwnership", args: [ZeroAddress], label: `Renounce $${m.symbol}` });
  }, { icon: "🔓", big: true, kind: "gold", step: "rh-call", xp: 10, sound: "stamp", done: "Renounced: now you can call it", after: () => drawActs() });
  const ownLine = h("small.pl-calls-hint");
  const acts = h("div.row.wrap");
  async function drawActs() {
    const m = pick();
    const owner = await quietly(() => call(m.token, "TestMemeToken", "owner"))().catch(() => ZeroAddress);
    const wallets = await quietly(() => view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)]))().catch(() => [me()]);
    // a renounced coin (owner 0x0) is nobody's, even for an email-only player whose me() is 0x0
    const mine = String(owner) !== ZeroAddress && [...wallets, me()].some((w) => String(w).toLowerCase() === String(owner).toLowerCase());
    renounce.querySelector(".verb-label").textContent = `Renounce $${m.symbol} first`;
    clear(ownLine, mine ? `👑 You own $${m.symbol} (its owner() is one of your wallets), so the exchange won't take your call on it: renounce it first (one wallet transaction), or pick a coin you don't own.` : "");
    clear(acts, mine ? renounce : make);
  }
  drawActs();
  tiles.addEventListener("click", () => setTimeout(drawActs, 0));
  return station({
    icon: "📣",
    title: "Make a Send Call",
    desc: "Pick a coin, say why, and go on the record. The note is permanent, the call can never be edited or deleted, and you get one per coin.",
    glow: true,
    wide: true,
    children: [allowance, tiles, look, h("label.field", h("span", "Your note ", count), note), h("label.field", "Where", where), ownLine],
    actions: [acts],
  });
}

// --- a call's card ----------------------------------------------------------------------------------------
/** Everything a card needs, read in one go (pair reads shared between cards of a redraw). */
async function loadCall(id, memo) {
  const c = await view("RhCallsViewFacet", "rhCallInfo", [BigInt(id)]);
  if (!Number(c.account)) return null;
  if (!memo.pairs.has(c.pair)) memo.pairs.set(c.pair, view("RhCallsViewFacet", "rhPairInfo", [c.pair]));
  const [pair, handle, mine] = await Promise.all([memo.pairs.get(c.pair), handleOf(c.account), RH.account ? view("RhCallsViewFacet", "rhHopInfo", [BigInt(id), BigInt(RH.account)]).catch(() => null) : null]);
  return { c, pair, handle, myHop: mine?.exists ? mine : null };
}

function gradeChip(c) {
  const g = gradeOf(c.grade);
  return h(`span.pl-calls-grade.is-${g === "-" ? "none" : g.toLowerCase()}`, { "data-tip": c.entryFixed ? `Grade ${g} from the peak (rhCallGrade): S ≥ 20x, A ≥ 10x, B ≥ 5x, C ≥ 2x, D ≥ 0.5x, E below` : "No grade until the entry is fixed" }, g);
}

/** The entry window, or where the call stands now, with the next useful action. */
function entryBlock(d, cfg) {
  const { c, pair } = d;
  const t = chainNow();
  const due = Number(c.createdAt) + Number(cfg.entryWindow);
  const latest = Number(pair.latest.timestamp);
  const next = Number(pair.nextObserveAt);
  if (c.entryFixed) return null;
  let line;
  let act_ = null;
  if (t < due) {
    line = h("span", "⏳ Entry window open: the entry is the average price until the first observation ", countdown(due, { prefix: "in", ready: "now due", tip: "createdAt + 15 minutes: an observation at or after this closes the entry window" }), " or later.");
  } else if (latest >= due) {
    line = h("span", "✅ An observation closed the entry window. Settle the call to fix its entry.");
    act_ = settleVerb(c, "Fix the entry");
  } else if (next <= t) {
    line = h("span", "🔭 The entry window has passed: the next observation of this pair fixes the entry. It's due now.");
    act_ = observeVerb(c.pair, symOf(c.token));
  } else {
    line = h("span", "🔭 Waiting for the pair's next observation ", countdown(next, { prefix: "in", ready: "due now", tip: "rhPairInfo.nextObserveAt: observations are at least 15 minutes apart" }), ". The game server makes one every 15 minutes; you can too once it's due.");
  }
  return h("div.pl-calls-entry", line, act_);
}

/** The X ladder: rungs paid lit, the next rung, the depth cap. */
function ladder(c, pair, cfg) {
  const depth = BigInt(cfg.depthPerX) > 0n ? Number(BigInt(pair.latest.poolValue) / BigInt(cfg.depthPerX)) : 50;
  const cap = Math.max(1, Math.min(50, depth));
  const paid = Number(c.awardedX);
  const now_ = xn(c.nowX);
  const show = Math.min(cap, Math.max(5, paid + 3));
  const rungs = [];
  for (let m = 1; m <= show; m++) {
    const lit = m <= paid;
    const near = !lit && now_ >= m;
    rungs.push(h(`span.pl-calls-rung${lit ? ".is-paid" : near ? ".is-near" : ""}`, { "data-tip": lit ? `Rung ${m}x paid ${rungPays(m)} XP` : near ? `The price is above ${m}x now: it pays ${rungPays(m)} once it holds across two observations` : `Rung ${m}x: pays ${rungPays(m)} (170 + 17 × ${m - 1})` }, `${m}x`));
  }
  if (show < cap) rungs.push(h("span.pl-calls-rung.is-more", { "data-tip": `The depth cap: one X per ${fmtW(cfg.depthPerX)} WETH of pool value, so this pool allows ${cap}x (50x at most)` }, `… ${cap}x`));
  return h("div.pl-calls-ladder", { role: "list", "aria-label": `X ladder: ${paid} rung${paid === 1 ? "" : "s"} paid` }, rungs);
}

function callCard(d, cfg, { mine = false } = {}) {
  const { c, pair, handle, myHop } = d;
  const id = Number(c.id);
  const sym = symOf(c.token);
  const t = chainNow();
  const squad = Number(c.squad);
  const chips = [
    squad ? h("span.chip.ice", { "data-tip": "A squad call: its note and its Senders' words are for members only" }, `🔒 squad #${squad}`) : null,
    c.noDyor ? h("span.chip", { "data-tip": "Called without opening the coin's details first (viewedDetail = false), as the site marks it" }, "no DYOR") : null,
    c.rugged ? h("span.chip.red", { "data-tip": "The pool's value fell under the rug floor: the call is rugged and its caller's limit drops by 2" }, "🩸 rugged") : null,
    c.dead ? h("span.chip.red", { "data-tip": "The pair has an empty side, so it can't be observed: dead until it holds again" }, "💀 dead") : null,
    c.entryFixed && Number(c.pendingSteps) > 0 ? h("span.chip.gold", { "data-tip": "Observations since its last settlement: settling walks them, paying the ladder and the hold bonus" }, `⏳ ${c.pendingSteps} to settle`) : null,
  ];
  const body = c.entryFixed
    ? h(
        "div.stack",
        h(
          "div.pl-calls-nums",
          stat({ label: "Entry", value: tiny(price(c.entry)), unit: "WETH", icon: "🎯", tip: `The average from the call to the observation at ${new Date(Number(c.entryAt) * 1000).toLocaleTimeString("en-US")}` }),
          stat({ label: "Now", value: fmtX(c.nowX), icon: xn(c.nowX) >= 0 ? "📈" : "📉", kind: xn(c.nowX) >= 0 ? "green" : "red", tip: `At its last settlement (${pctOf(c.nowX)}); the pair's newest observation says ${fmtX(c.pairX)}` }),
          stat({ label: "Peak", value: fmtX(c.peakX), icon: "🏔️", kind: "gold", tip: c.peakAt > 0n ? `The highest interval average while the pool was above the floor (${pctOf(c.peakX)})` : "No peak recorded yet" }),
          stat({ label: "Paid", value: Number(c.pointsPaid).toLocaleString("en-US"), unit: "XP", icon: "⚡", tip: `XP this call has paid: ladder ${c.ladderPaid}, hold ${c.holdPaid} (budget ${cfg.callPointsCap})` }),
        ),
        ladder(c, pair, cfg),
        h("small.dim", Number(c.awardedX) >= 50 ? "The ladder is complete." : `Next rung: ${Number(c.awardedX) + 1}x pays ${rungPays(Number(c.awardedX) + 1)}. It needs the price above it across two observations, with an hour of history behind them.`),
        c.dead || c.rugged || Number(c.pendingSteps) > 0
          ? null
          : Number(pair.nextObserveAt) > t
            ? h("div.row.wrap", countdown(Number(pair.nextObserveAt), { prefix: "Next observation in", ready: "An observation is due", tip: "rhPairInfo.nextObserveAt: the pair's next price reading may come then (the game server makes one every 15 minutes)" }))
            : h("div.row.wrap", h("small.dim", "An observation is due: "), observeVerb(c.pair, sym)),
      )
    : h("div.stack", h("div.pl-calls-nums", stat({ label: "Last observed", value: tiny(price(c.pairPrice)), unit: "WETH", icon: "🔭", tip: "The pair's newest observed average price (rhPairInfo): what the exchange goes by, not the spot price" })), entryBlock(d, cfg));
  const actions = [];
  if (!mine && Number(c.account) !== RH.account && !myHop) actions.push(hopVerb(d));
  if (c.entryFixed && Number(c.pendingSteps) > 0) actions.push(settleVerb(c));
  if (myHop && (Number(myHop.pendingSteps) > 0 || (!myHop.entryFixed && t >= Number(myHop.createdAt) + 900))) actions.push(settleHopVerb(c, myHop));
  const senders = Number(c.senders);
  const thread = h("details.pl-calls-senders", { open: st.open.has(`c${id}`) || null, "data-call": String(id) });
  thread.append(h("summary", { "data-tip": "rhHoppers: everyone who Sent It on this call, with their reactions and comments" }, `🚀 Senders (${senders})`));
  thread.addEventListener("toggle", () => {
    if (thread.open) {
      st.open.add(`c${id}`);
      if (!thread.querySelector(".pl-calls-sendlist")) thread.append(sendersList(d, cfg));
    } else st.open.delete(`c${id}`);
  });
  if (thread.open) thread.append(sendersList(d, cfg));
  return h(
    `article.pl-calls-card${mine ? ".is-mine" : ""}`,
    { "data-call": String(id) },
    h("header.pl-calls-head", h("b.pl-calls-sym", `$${sym}`), h("span.dim", `${at(handle, c.account)} · ${ago(Math.max(0, t - Number(c.createdAt)))} ago · #${id}`), gradeChip(c)),
    wordsEl(c.noteHash, squad ? "🔒 This squad call's note is for its members only." : "The note's words aren't readable from the content store (not confirmed yet, or removed); its hash is on-chain."),
    chips.some(Boolean) ? h("div.row.wrap.pl-calls-chips", chips) : null,
    body,
    myHop ? h("small.pl-calls-mine", `🚀 You Sent It ${myHop.funded ? "(funded" + (myHop.paying ? ", your paying position on this coin" : "") + (myHop.crew ? ", a crew seat)" : ")") : myHop.paying ? "(not funded when last read: hold the coin and settle your Sent It, it earns from then on)" : "(not your paying position on this coin)"}${myHop.entryFixed ? ` · your X ${fmtX(myHop.nowX)}` : ""}`) : null,
    actions.length ? h("div.row.wrap.pl-calls-acts", actions) : null,
    thread,
  );
}

function pendingCard(p) {
  return h("article.pl-calls-card.is-pending", h("header.pl-calls-head", h("b.pl-calls-sym", `$${p.symbol}`), h("span.dim", "you · just now"), h("span.chip.gold", "⏳ pending")), h("p.pl-calls-note", p.text), h("small.dim", "On its way to the chain: words are stored, the call is being relayed."));
}

/** Is the coin listed? Calls and Sent Its take listed coins only (rhTokenIsListed, rhCommunity's curation). */
function listedLine(m) {
  const el = h("small.dim", "…");
  quietly(() => view("RhCommunityViewFacet", "rhTokenIsListed", [m.token]))()
    .then((on) => clear(el, on ? `✅ $${m.symbol} is a listed coin: it can be called and Sent It on.` : `⛔ $${m.symbol} isn't listed: a call or Sent It on it is refused until the owner or a moderator lists it (the Lodge).`))
    .catch(() => clear(el, ""));
  return el;
}

// --- verbs on a call -----------------------------------------------------------------------------------
function settleVerb(c, label = "Settle") {
  return verb(label, `rhSettleCall(${c.id}): walks the call forward one observation interval at a time (at most 96): fixes the entry, records the peak, pays every rung the price held and the hold bonus. Anyone may; it's a wallet transaction (you pay the gas), which the game server also does hourly.`, async () => {
    const r = await explain(sendAs("RhCallsSettleFacet", "rhSettleCall", [BigInt(c.id)], { label: `Settle call #${c.id}` }));
    return r;
  }, { icon: "⚖️", kind: "gold", fn: "RhCallsSettleFacet.rhSettleCall", xp: 10, sound: "stamp", done: "Settled", float: (r) => {
    const rung = (r.logs ?? []).filter((l) => l?.name === "RhCallRung");
    const e = eventOf(r, "RhCallEntry");
    return rung.length ? `🪜 ${rung.length} rung${rung.length > 1 ? "s" : ""}!` : e ? "🎯 Entry fixed" : "Up to date";
  }, win: (r) => (r.logs ?? []).some((l) => l?.name === "RhCallRung") });
}
function settleHopVerb(c, hop) {
  return verb("Settle my Sent It", `rhSettleHop(${c.id}, you): reads what your wallets hold of the coin now, at the pair's observed average. Worth the funded minimum, your Sent It is funded (bought after you Sent It? it earns from here) and takes a free crew seat if it's worth the crew minimum; worth less, the intervals since your last settle pass unpaid. Then it walks forward like a call and pays the hold bonus. A wallet transaction anyone may send.`, () => explain(sendAs("RhCallsHopFacet", "rhSettleHop", [BigInt(c.id), BigInt(RH.account)], { label: `Settle your Sent It on #${c.id}` })), { icon: "⚖️", kind: "ghost", fn: "RhCallsHopFacet.rhSettleHop", xp: 8, sound: "stamp", done: "Your Sent It is settled", float: (r) => { const e = eventOf(r, "RhHopFunded"); return e ? (e.funded ? "💰 funded now" : "not holding: unpaid") : "settled"; }, floatKind: "info" });
}
function observeVerb(pair, sym, kind = "primary") {
  return verb(`Observe $${sym}`, `rhObserve(pair): records the ${sym} pair's cumulative prices now (at most every 15 minutes; sooner is refused with no gas spent). Anyone may: a wallet transaction with no tip. This is the observation that fixes entries and lets rungs pay.`, () => explain(sendAs("RhCallsSettleFacet", "rhObserve", [pair], { label: `Observe the ${sym} pair` })), { icon: "🔭", kind, fn: "RhCallsSettleFacet.rhObserve", xp: 6, sound: "magic", done: "Observed" });
}
function hopVerb(d) {
  const { c, myHop } = d;
  const sym = symOf(c.token);
  let b = null;
  b = verb(
    myHop ? "Sent ✓" : "Send It!",
    myHop ? "You already Sent It on this call (a repeat changes nothing)." : `rhHop(${c.id}): you're in on this call, relayed (no pop-up). It's funded, and pays 30 XP, only if your linked wallets hold $${sym} worth the funded minimum now (dust isn't a position); your first Sent It on a coin is your paying position, and it earns the hold bonus whenever a settle finds you holding.`,
    async () => {
      if (myHop) throw refuse("You already Sent It on this call.");
      b.querySelector(".verb-label").textContent = "Sent ✓";
      b.classList.add("is-sent");
      try {
        return await explain(move("RhCallsHopFacet", "rhHop", [BigInt(c.id)], { label: `🚀 Send It on $${sym}` }));
      } catch (e) {
        b.querySelector(".verb-label").textContent = "Send It!";
        b.classList.remove("is-sent");
        throw e;
      }
    },
    {
      icon: "🚀",
      kind: myHop ? "ghost" : "primary",
      fn: "RhCallsHopFacet.rhHop",
      xp: 12,
      sound: "launch",
      done: "Sent It!",
      float: (r) => {
        const e = eventOf(r, "RhHopped");
        return e?.funded ? `+${pointsIn(r) || 30} SP · funded` : "Sent · unfunded";
      },
      after: (r, btn) => {
        const e = eventOf(r, "RhHopped");
        burst(btn, { kind: "sparks", count: 22 });
        if (e && !e.funded) floatText(btn, `Hold $${sym} to earn: Meme Market`, { kind: "info" });
      },
    },
  );
  return b;
}

// --- the Senders list --------------------------------------------------------------------------------------
function sendersList(d, cfg) {
  const { c } = d;
  const id = BigInt(c.id);
  const box = live(async () => {
    const all = await view("RhCallsViewFacet", "rhHopCount", [id]);
    if (!Number(all)) return h("p.dim.pl-calls-sendlist", Number(c.account) === RH.account ? "Nobody has Sent It yet. Ask the cast at the trading floor below, or share it on the Send Wall." : "Nobody has Sent It yet: be the first.");
    const ids = await view("RhCallsViewFacet", "rhHoppers", [id, 0n, 30n]);
    const rows = await Promise.all(
      ids.map(async (a) => {
        const [hi, rx, handle, n] = await Promise.all([view("RhCallsViewFacet", "rhHopInfo", [id, a]), RH.account ? view("RhCallsViewFacet", "rhHopReactions", [id, a, BigInt(RH.account)]) : null, handleOf(a), view("RhCallsViewFacet", "rhHopCommentCount", [id, a])]);
        return { a: Number(a), hi, rx, handle, n: Number(n) };
      }),
    );
    return h(
      "ul.pl-calls-sendlist",
      { "aria-label": `${all} Senders` },
      rows.map((r) =>
        h(
          "li.pl-calls-sender",
          h(
            "div.pl-calls-srow",
            h("b", at(r.handle, r.a)),
            h("span.chip", { "data-tip": r.hi.funded ? "Funded: their wallets held the coin, worth the funded minimum, when last read (the Sent It or a settle)" : "Not funded when last read: it pays nothing until a settle finds them holding" }, r.hi.funded ? (r.hi.paying ? "💰 paying" : "funded") : "unfunded"),
            r.hi.crew ? h("span.chip.gold", { "data-tip": "A crew seat: one of the call's 32, for a Sender holding the crew minimum. Crew in profit raise the caller's hold bonus." }, "🧑‍🚀 crew") : null,
            r.hi.entryFixed ? h("span.chip", { "data-tip": `Their entry ${tiny(price(r.hi.entry))} WETH; X at their last settlement` }, fmtX(r.hi.nowX)) : h("span.chip", { "data-tip": "Their entry fixes at the first observation 15 minutes or more after they Sent It" }, "entry pending"),
            Number(r.hi.pointsPaid) ? h("span.chip.gold", { "data-tip": "XP their Sent It has paid" }, `⚡ ${r.hi.pointsPaid}`) : null,
            h("span.pl-calls-react", reactBtn(c, r, 1), reactBtn(c, r, 2)),
          ),
          commentThread(c, r),
        ),
      ),
      Number(all) > 30 ? h("li.dim", `…and ${Number(all) - 30} more on SendRH.com's Senders list.`) : null,
    );
  });
  box.classList.add("pl-calls-sendwrap");
  return box;
}

/** 🔥 / 🚀 on a Sent It: the count moves the moment it's tapped, then the chain confirms (or it moves back). */
function reactBtn(c, r, kind) {
  const icon = kind === 1 ? "🔥" : "🚀";
  let n = Number(kind === 1 ? r.rx?.fire ?? r.hi.fire : r.rx?.rocket ?? r.hi.rocket);
  let on = Boolean(Number(r.rx?.mine ?? 0) & kind);
  const label = h("span", `${icon} ${n}`);
  const b = h("button.chip.btnlike.pl-calls-rbtn", { type: "button", "aria-pressed": String(on), "data-tip": `rhHopReact(${c.id}, ${r.handle}, ${kind}): ${kind === 1 ? "fire" : "rocket"} on this Sent It, a toggle, relayed (no pop-up). Giving pays 6 XP once; they get 9.`, "data-fn": "RhCallsReactFacet.rhHopReact" }, label);
  b.addEventListener("click", async () => {
    if (!rhJoined()) return;
    const was = { n, on };
    on = !on;
    n += on ? 1 : -1;
    b.setAttribute("aria-pressed", String(on));
    label.textContent = `${icon} ${n}`;
    pulse(b);
    const res = await act(`${icon} on @${r.handle}'s Sent It`, () => explain(move("RhCallsReactFacet", "rhHopReact", [BigInt(c.id), BigInt(r.a), kind], { label: `${icon} react` })), { near: b, xp: 3, sound: on ? "select" : "tap", okText: on ? `${icon} sent` : `${icon} taken back` });
    if (!res) {
      ({ n, on } = was);
      b.setAttribute("aria-pressed", String(on));
      label.textContent = `${icon} ${n}`;
    } else {
      const e = eventOf(res, "RhHopReacted");
      if (e && Boolean(e.on) !== on) {
        on = Boolean(e.on);
        b.setAttribute("aria-pressed", String(on));
      }
    }
  });
  return b;
}

/** A Sent It's comments: confirmed words, the player's own pending one, and the composer. */
function commentThread(c, r) {
  const key = `t${c.id}:${r.a}`;
  const box = h("details.pl-calls-thread", { open: st.open.has(key) || null });
  const sum = h("summary", { "data-tip": "rhHopComments: the comments on this Sent It (words from the content store, hashes on-chain)" }, `💬 ${r.n}`);
  box.append(sum);
  const fill = async () => {
    const list = h("div.pl-calls-comments", h("small.dim", "Reading…"));
    box.append(list);
    const ids = r.n ? await view("RhCallsViewFacet", "rhHopComments", [BigInt(c.id), BigInt(r.a), 0n, 50n]) : [];
    const infos = await Promise.all(ids.map((cid) => view("RhCallsViewFacet", "rhHopCommentInfo", [cid])));
    await readWords(infos.map((x) => x.textHash));
    const names = await Promise.all(infos.map((x) => handleOf(x.author)));
    const input = h("input.pl-calls-cin", { type: "text", maxlength: 300, value: st.drafts.get(key) ?? "", "aria-label": "Your comment", "data-tip": "Your comment: up to 300 characters, stored as words with their salted hash on-chain", placeholder: "Say something nice…" });
    input.addEventListener("input", () => st.drafts.set(key, input.value));
    const mineBox = h("div");
    const send_ = verb("Comment", `rhHopComment(${c.id}, ${r.handle}, textHash, textLen): rhWrite stores your words, then the comment goes on-chain, relayed (no pop-up). Pays 24 XP.`, async () => {
      const text = input.value.trim();
      if (!text) throw refuse("Say something first.");
      if ([...text].length > 300) throw refuse("Comments are 300 characters at most.");
      clear(mineBox, h("p.pl-calls-comment.is-pending", h("b", "you"), " ", text, h("small.chip.gold", "pending")));
      try {
        await check("RhCallsReactFacet", "rhHopComment", [BigInt(c.id), BigInt(r.a), PROBE, BigInt(new TextEncoder().encode(text).length)]);
        const w = await rhWrite("hopcomment", text, squadSpace(c.squad));
        const res = await explain(move("RhCallsReactFacet", "rhHopComment", [BigInt(c.id), BigInt(r.a), w.hash, BigInt(w.bytes)], { label: "💬 Comment" }));
        words.set(String(w.hash).toLowerCase(), { text });
        st.drafts.delete(key);
        input.value = "";
        return res;
      } catch (e) {
        clear(mineBox);
        throw e;
      }
    }, { icon: "💬", kind: "ghost", fn: "RhCallsReactFacet.rhHopComment", xp: 6, sound: "select", done: "Commented" });
    clear(
      list,
      infos.length
        ? infos.map((x, i) => {
            const w = words.get(String(x.textHash).toLowerCase());
            return h("p.pl-calls-comment", { "data-tip": `rhHopCommentInfo(${x.id})` }, h("b", at(names[i], x.author)), " ", w?.text ?? h("i.dim", "words not readable here"));
          })
        : h("small.dim", "No comments yet: start the thread."),
      mineBox,
      rhSignedIn() ? h("div.pl-calls-compose", input, send_) : h("small.dim", "Sign in to SendRH to comment."),
    );
  };
  box.addEventListener("toggle", () => {
    if (box.open) {
      st.open.add(key);
      if (!box.querySelector(".pl-calls-comments")) fill();
    } else st.open.delete(key);
  });
  if (box.open) fill();
  return box;
}

// --- your calls ---------------------------------------------------------------------------------------------
function myCalls() {
  const box = live(async () => {
    if (!rhJoined()) return h("p.dim", "Your calls show here once you have a Send ID.");
    await tick();
    const [cfg, n] = await Promise.all([view("RhCallsViewFacet", "rhCallsConfig"), view("RhCallsViewFacet", "rhCallsOfCount", [BigInt(RH.account)])]);
    const total = Number(n);
    const ids = total ? await view("RhCallsViewFacet", "rhCallsOf", [BigInt(RH.account), BigInt(Math.max(0, total - 10)), 10n]) : [];
    const memo = { pairs: new Map() };
    const ds = (await Promise.all([...ids].reverse().map((id) => loadCall(id, memo)))).filter(Boolean);
    await readWords(ds.map((d) => d.c.noteHash));
    const pend = st.pending.map(pendingCard);
    if (!ds.length && !pend.length) return h("div.pl-calls-empty", h("b", "No calls yet."), h("span", " Pick a coin above and make your first call. Need the coin in your wallet for Sent Its? The Meme Market's taps pour some every day."));
    return h("div.pl-calls-list", pend, ds.map((d) => callCard(d, cfg, { mine: true })), total > 10 ? h("small.dim", `Your ${total - 10} older calls are on SendRH.com.`) : null);
  });
  st.mine = box;
  return station({ icon: "🗂️", title: "Your calls", desc: "Each call's live card: the entry once it's fixed, where it stands now, its peak and grade, the rungs it has climbed, and what to do next.", wide: true, children: [box] });
}

// --- the calls board -----------------------------------------------------------------------------------------
function board() {
  const tabs = h("div.pl-calls-tabs", { role: "tablist", "aria-label": "Sort the board" });
  const TABS = [
    ["new", "🆕 New", "The newest calls first"],
    ["top", "🏔️ Top", "The highest peak first (calls with a fixed entry)"],
    ["hot", "🚀 Most Sent", "The most Senders first"],
  ];
  const drawTabs = () => clear(tabs, TABS.map(([k, l, tip]) => h("button.chip.btnlike", { type: "button", role: "tab", "aria-selected": String(st.board === k), "aria-pressed": String(st.board === k), "data-tip": tip, onclick: () => ((st.board = k), drawTabs(), box.redraw()) }, l)));
  drawTabs();
  const box = live(async () => {
    await tick();
    const [cfg, count] = await Promise.all([view("RhCallsViewFacet", "rhCallsConfig"), view("RhCallsViewFacet", "rhCallCount")]);
    const n = Number(count);
    if (!n) return h("div.pl-calls-empty", h("b", "The board is empty."), h("span", " Be the first to call a coin, or ask the cast at the trading floor to make a call so you can Send It on theirs."));
    const ids = [];
    for (let i = n; i >= 1 && ids.length < 16; i--) ids.push(i);
    const memo = { pairs: new Map() };
    let ds = (await Promise.all(ids.map((id) => loadCall(id, memo)))).filter(Boolean);
    if (st.board === "top") ds = ds.filter((d) => d.c.entryFixed).sort((a, b) => Number(b.c.peakX - a.c.peakX));
    if (st.board === "hot") ds = ds.sort((a, b) => Number(b.c.senders) - Number(a.c.senders));
    await readWords(ds.map((d) => d.c.noteHash));
    if (!ds.length) return h("div.pl-calls-empty", h("b", "No call has a fixed entry yet."), h("span", " Entries fix 15 minutes after a call, at the next observation. Check the New tab meanwhile."));
    return h("div.pl-calls-list", ds.map((d) => callCard(d, cfg, { mine: Number(d.c.account) === RH.account })), n > 16 ? h("small.dim", `${n - 16} older calls are on SendRH.com's calls board.`) : null);
  });
  return station({ icon: "📋", title: "The calls board", desc: "Everyone's calls, newest first. Tap Send It! to back one (hold the coin and it's funded), then cheer the Senders with 🔥 and 🚀 and talk in their threads.", wide: true, children: [tabs, box] });
}

// --- the trading floor: the cast ------------------------------------------------------------------------------
function floor() {
  const line = h("div.pl-calls-line", { "aria-live": "polite" });
  const avail = () => [1, 2, 3, 4, 5, 6, 7].filter((i) => C.accounts[i] && i !== meIdx());
  if (!avail().includes(st.cast)) st.cast = avail()[0] ?? 1;
  const drawLine = () => clear(line, say(st.cast, CALL_LINES[st.cast]?.replace("$SYM", "$" + (memes()[st.coin]?.symbol ?? "ROCKET")) ?? "gm"));
  drawLine();
  const picker = castPicker({ value: st.cast, skip: CAST.map((_, i) => i).filter((i) => !avail().includes(i)), onPick: (i) => ((st.cast = i), drawLine()), label: "Who acts?" });
  const from = () => C.accounts[st.cast];
  /** The newest call to back: the player's own if they have one, else the newest not the cast member's. */
  const target = async (castId) => {
    if (rhJoined()) {
      const n = Number(await view("RhCallsViewFacet", "rhCallsOfCount", [BigInt(RH.account)]));
      if (n) {
        const [id] = await view("RhCallsViewFacet", "rhCallsOf", [BigInt(RH.account), BigInt(n - 1), 1n]);
        if (!Number(await view("RhCallsViewFacet", "rhCallInfo", [id]).then((c) => c.squad))) return id;
      }
    }
    const n = Number(await view("RhCallsViewFacet", "rhCallCount"));
    for (let i = n; i >= 1 && i > n - 30; i--) {
      const c = await view("RhCallsViewFacet", "rhCallInfo", [BigInt(i)]);
      if (Number(c.account) !== castId && !Number(c.squad)) return BigInt(i);
    }
    return null;
  };
  const myHopTarget = async () => {
    if (!rhJoined()) throw refuse("You need a Send ID and a Sent It first.");
    const n = Number(await view("RhCallsViewFacet", "rhCallCount"));
    for (let i = n; i >= 1 && i > n - 40; i--) {
      const hi = await view("RhCallsViewFacet", "rhHopInfo", [BigInt(i), BigInt(RH.account)]);
      if (hi.exists) return BigInt(i);
    }
    throw refuse("You haven't Sent It on any call yet: tap Send It! on the board first, then the cast can cheer you.");
  };
  return station({
    icon: "🎭",
    title: "The trading floor",
    desc: "The cast are SendRH members too (each joins from their own wallet the first time). They call coins, Send It on calls (yours first), and cheer and comment on your Sent Its, so the board is never empty.",
    children: [picker, line],
    actions: [
      verb("Make a call", "The character picks a coin they haven't called and calls it from their own wallet: rhCall with one of their own lines (kept by the game server, its salted hash on chain).", async () => {
        const i = st.cast;
        const acct = await castAccount(i);
        let m = null;
        for (const x of [...memes()].sort(() => Math.random() - 0.5)) if (!Number(await view("RhCallsViewFacet", "rhCallOf", [BigInt(acct), x.token, 0n]))) (m ??= x);
        if (!m) throw refuse(`${CAST[i].name()} has called every coin already. Pick someone else.`);
        const a = await view("RhCallsViewFacet", "rhCallAllowance", [BigInt(acct)]);
        if (!Number(a.remaining)) throw refuse(`${CAST[i].name()} has used today's calls (back ${when(a.resetAt)}).`);
        const w = await castLine(i, "callnote", CALL_LINES[i].replace("$SYM", `$${m.symbol}`));
        clear(line, say(i, w.text));
        return explain(sendAs("RhCallsFacet", "rhCall", [m.token, m.pair, w.hash, BigInt(w.bytes), 0n, true], { from: from(), label: `${nm(i)} calls $${m.symbol}` }));
      }, { icon: "📣", kind: "ghost", xp: 8, sound: "launch", done: "A new call on the board" }),
      verb("Send It on a call", "The character backs your newest public call (or the newest one that isn't theirs): rhHop from their own wallet. They hold every coin, so it's funded.", async () => {
        const i = st.cast;
        const acct = await castAccount(i);
        const id = await target(acct);
        if (!id) throw refuse("There's no call for them to back yet: make one first.");
        const hi = await view("RhCallsViewFacet", "rhHopInfo", [id, BigInt(acct)]);
        if (hi.exists) throw refuse(`${CAST[i].name()} already Sent It on call #${id}.`);
        clear(line, say(i, "Sending it! 🚀"));
        return explain(sendAs("RhCallsHopFacet", "rhHop", [id], { from: from(), label: `${nm(i)} Sends It on #${id}` }));
      }, { icon: "🚀", kind: "ghost", xp: 8, sound: "launch", done: "They Sent It" }),
      verb("Cheer your Sent It", "The character puts 🔥 on your newest Sent It from their own wallet (rhHopReact): you earn 9 XP the first time each of them reacts.", async () => {
        const i = st.cast;
        await castAccount(i);
        const id = await myHopTarget();
        clear(line, say(i, "🔥🔥🔥"));
        return explain(sendAs("RhCallsReactFacet", "rhHopReact", [id, BigInt(RH.account), 1], { from: from(), label: `${nm(i)} 🔥 your Sent It` }));
      }, { icon: "🔥", kind: "ghost", xp: 4, sound: "select", done: "Cheered" }),
      verb("Comment on it", "The character comments on your newest Sent It from their own wallet (rhHopComment, with a line kept by the game server).", async () => {
        const i = st.cast;
        await castAccount(i);
        const id = await myHopTarget();
        const w = await castLine(i, "hopcomment", CHEERS[Math.floor(Math.random() * CHEERS.length)]);
        clear(line, say(i, w.text));
        return explain(sendAs("RhCallsReactFacet", "rhHopComment", [id, BigInt(RH.account), w.hash, BigInt(w.bytes)], { from: from(), label: `${nm(i)} comments` }));
      }, { icon: "💬", kind: "ghost", xp: 4, sound: "select", done: "They commented" }),
      verb("Pump a coin", "A buyer from the cast (Pepe first, then Diamond Dave, then Farmer Send: whoever still has WETH) buys the coin you picked above from their own wallet (MockV2Pair.swapExactIn, as at the Meme Market). A run of buys climbs the ladder once the price holds across two observations; buys inside a call's first 15 minutes raise its entry too.", async () => {
        const m = memes()[st.coin];
        const { balOf } = await import("./memes.js");
        let p = null;
        for (const x of PERSONAS.filter((q) => q.buy && C.accounts[q.i] && q.i !== meIdx())) if (!p && (await balOf(C.manifest.weth, C.accounts[x.i])) >= E18 / 20n) p = x;
        if (!p) throw refuse("The cast's buyers are out of WETH: sell them some coins at the Meme Market, or buy it yourself there.");
        clear(line, say(p.i, `Buying $${m.symbol}! ${p.line}`));
        return castTrade(p, m);
      }, { icon: "📈", kind: "ghost", xp: 6, sound: "swap", done: "The price moved", float: (r) => `📈 ${(((r.after - r.before) / (r.before || 1)) * 100).toFixed(1)}%`, floatKind: "info" }),
    ],
  });
}

// --- the observatory --------------------------------------------------------------------------------------------
const FLAGS = [
  [1, "first", "The pair's first observation: no interval yet"],
  [2, "creditable", "Creditable: an hour of history, an interval of 2 hours at most, no spike"],
  [4, "gap too long", "More than 2 hours since the one before: never credited"],
  [8, "no hour yet", "No observation an hour back yet: nothing is credited until there is"],
  [16, "spike", "The interval ran above 3× the hour average: not credited"],
  [32, "k carried", "The pool changed in the observing second: its liquidity reading was carried from before"],
];
function observatory() {
  const box = live(async () => {
    const t = await tick();
    const rows = await Promise.all(memes().map(async (m) => ({ m, p: await view("RhCallsViewFacet", "rhPairInfo", [m.pair]) })));
    return h(
      "div.pl-calls-obs",
      rows.map(({ m, p }) => {
        const flags = Number(p.latest.flags);
        return h(
          "div.pl-calls-obsrow",
          h("div", h("b", `$${m.symbol}`), h("small.dim", p.registered ? ` · ${p.count} observations · last ${ago(Math.max(0, t - Number(p.latest.timestamp)))} ago` : " · not watched yet")),
          p.registered ? h("div.row.wrap", FLAGS.filter(([f]) => flags & f).map(([, l, tip]) => h(`span.chip${l === "creditable" ? ".green" : ""}`, { "data-tip": tip }, l)), p.dead ? h("span.chip.red", "dead") : null) : null,
          p.registered ? h("small.dim", `Average ${tiny(price(p.latest.average))} · credited ${tiny(price(p.latest.credited))} WETH · pool ${fmtW(p.latest.poolValue, 2)} WETH`) : null,
          p.registered && Number(p.count) > 1 ? ringOf(m, p) : null,
          Number(p.nextObserveAt) > t ? countdown(Number(p.nextObserveAt), { prefix: "Next observation in", ready: "Due now", tip: "rhPairInfo.nextObserveAt: 15 minutes after the last", onReady: () => box.redraw() }) : h("span.chip.gold", "Due now"),
          observeVerb(m.pair, m.symbol, "ghost"),
        );
      }),
    );
  });
  return station({
    icon: "🔭",
    title: "The observatory",
    desc: "Every price here comes from the pairs' cumulative prices, recorded at most every 15 minutes into a day-long ring. One block can't move them. The game server observes every 15 minutes; anyone may when one is due.",
    children: [box],
    actions: [
      verb("Observe every due pair", "rhObserveMany(pairs): records each pair that is due (up to 32), skipping any observed in the last 15 minutes. One wallet transaction, no tip.", async () => {
        const r = await explain(sendAs("RhCallsSettleFacet", "rhObserveMany", [memes().map((m) => m.pair)], { label: "Observe the pairs" }));
        const n = (r.logs ?? []).filter((l) => l?.name === "RhCallObserved").length;
        if (!n) toastLater("None was due: each pair waits 15 minutes between observations.");
        return { ...r, n };
      }, { icon: "🔭", kind: "ghost", fn: "RhCallsSettleFacet.rhObserveMany", xp: 6, sound: "magic", done: "Observed", float: (r) => `${r.n} recorded`, floatKind: "info" }),
      verb("15 minutes later", "Time machine (practice chain only): moves the clock 15 minutes, so the next observation is due. The testnet runs on real time.", async () => (await timeTravel(900), true), { icon: "⏩", kind: "ghost", xp: 3, quest: "time", sound: "time", done: "15 minutes pass", local: true }),
      verb("An hour of observations", "Time machine (practice chain only): four times over, the clock moves 15 minutes and every pair is observed (rhObserveMany). An hour of history is what lets calls be credited.", async () => {
        let r = null;
        for (let k = 0; k < 4; k++) {
          await timeTravel(900);
          r = await sendAs("RhCallsSettleFacet", "rhObserveMany", [memes().map((m) => m.pair)], { label: "Observe the pairs" });
        }
        return r;
      }, { icon: "⏩", kind: "ghost", xp: 6, quest: "time", sound: "time", done: "An hour of prices", local: true }),
    ],
  });
}
/** The pair's last few observations (rhObservation), opened on demand. */
function ringOf(m, p) {
  const box = h("details.pl-calls-ring", h("summary", { "data-tip": "rhObservation: the newest entries of this pair's ring of 96" }, "Last observations"));
  box.addEventListener("toggle", async () => {
    if (!box.open || box.querySelector("ol")) return;
    const last = Number(p.latest.seq);
    const seqs = [];
    for (let s = last; s >= Math.max(Number(p.oldestSeq), last - 5); s--) seqs.push(s);
    const obs = await Promise.all(seqs.map((s) => quietly(() => view("RhCallsViewFacet", "rhObservation", [m.pair, BigInt(s)]))().catch(() => null)));
    box.append(
      h(
        "ol.pl-calls-ringlist",
        obs.filter(Boolean).map((o) =>
          h("li", h("b", `#${o.seq}`), ` ${new Date(Number(o.timestamp) * 1000).toLocaleTimeString("en-US")} · ${Number(o.interval) ? `${Math.round(Number(o.interval) / 60)} min interval · avg ${tiny(price(o.average))}` : "first sight"} `, o.creditable ? h("span.chip.green", "creditable") : h("span.chip", FLAGS.filter(([f]) => Number(o.flags) & f).map(([, l]) => l).join(", ") || "not creditable")),
        ),
      ),
    );
  });
  return box;
}
function toastLater(text) {
  setTimeout(() => toast(text, { kind: "gold" }), 400);
}

// --- the rule book ----------------------------------------------------------------------------------------------
function rules() {
  const box = live(async () => {
    const [a, cfg] = await Promise.all([rhJoined() ? view("RhCallsViewFacet", "rhCallAllowance", [BigInt(RH.account)]) : null, view("RhCallsViewFacet", "rhCallsConfig")]);
    const grades = await Promise.all([20, 10, 5, 2, 0.5, 0].map(async (x) => [x, gradeOf(await view("RhCallsViewFacet", "rhCallGrade", [BigInt(Math.round(x * 1e6)) * 10n ** 12n]))]));
    const factory = C.manifest?.v2Factory;
    const allowed = factory ? await view("RhCallsViewFacet", "rhCallsFactoryAllowed", [factory]).catch(() => false) : false;
    return h(
      "div.stack",
      a
        ? rewards([
            { icon: "📣", text: `Your limit: ${a.limit} a day (earned ${a.earned}, base ${a.base})` },
            { icon: "🕒", text: `Used ${a.used} in the last 24 h` },
            { icon: "💎", text: `Diamond level ${a.diamondLevel}: Diamond Hands is SendRH.com only, so no doubling here` },
            { icon: "⚖️", text: `${a.unscored} matured call${Number(a.unscored) === 1 ? "" : "s"} awaiting judgement${a.evalDue ? " (due)" : ""}` },
          ])
        : null,
      h("div.pl-calls-grades", { "aria-label": "Grades by peak" }, grades.map(([x, g]) => h(`span.pl-calls-grade.is-${g.toLowerCase()}`, { "data-tip": `rhCallGrade(${x}x) = ${g}` }, g, h("small", ` ≥ ${x}x`)))),
      rewards([
        { icon: "💧", text: `Pool floor ${fmtW(cfg.minLiquidity)} WETH · rug floor ${fmtW(cfg.rugLiquidity)} WETH · one X per ${fmtW(cfg.depthPerX)} WETH of depth` },
        { icon: "🔭", text: `Observations ${Number(cfg.observationGap) / 60} min apart, a ring of ${cfg.observationRing} · entry window ${Number(cfg.entryWindow) / 60} min · an hour average over ${Number(cfg.hourWindow) / 60} min · gaps over ${Number(cfg.maxInterval) / 3600} h never credited` },
        { icon: "⚡", text: `A call can pay ${Number(cfg.callPointsCap).toLocaleString("en-US")} XP in all, a Sent It ${Number(cfg.hopPointsCap).toLocaleString("en-US")} · ${cfg.callCount} calls and ${cfg.commentCount} comments so far` },
        { icon: "👛", text: `A Sent It is funded while its Sender holds ${fmtW(cfg.fundMin, 5)} WETH of the coin, read at every settle; a crew seat needs ${fmtW(cfg.crewMin, 4)} WETH (the site's $20)` },
        { icon: "✅", text: "Only listed coins can be called or Sent It on: the owner and the moderators curate them, standing in for SendRH.com's USD floors and $100 bought check" },
        factory ? { icon: "🏭", text: `This world's pair factory ${short(factory)} is ${allowed ? "named" : "NOT named"} by the owner`, kind: allowed ? "green" : "" } : null,
      ]),
    );
  });
  return station({ icon: "📜", title: "The rule book", desc: "The site's rules, on-chain: five calls a day earned up or down by how your calls do, grades from the peak, and floors in WETH (no USD here: dollar figures stay on SendRH.com).", children: [box] });
}

// --- 👑 owner's desk -------------------------------------------------------------------------------------------
function ownerDesk() {
  const minL = h("input", { type: "number", min: 0, step: "any", "aria-label": "Pool floor (WETH)", "data-tip": "The least pool value (both sides, WETH) a pair needs to be called and credited" });
  const rugL = h("input", { type: "number", min: 0, step: "any", "aria-label": "Rug floor (WETH)", "data-tip": "Below this pool value a call is rugged" });
  const depth = h("input", { type: "number", min: 0, step: "any", "aria-label": "Depth per X (WETH)", "data-tip": "One X of the ladder per this much pool value" });
  const fac = h("input", { type: "text", value: C.manifest?.v2Factory ?? "", "aria-label": "Factory address", "data-tip": "A Uniswap-v2-style factory whose WETH pairs may be called" });
  const allow = h("input", { type: "checkbox", checked: true, "aria-label": "Allowed", "data-tip": "Name the factory (checked) or retire it (unchecked). It starts at the opposite of what the chain has now, so a press changes something." });
  const fundMin = h("input", { type: "number", min: 0, step: "any", "aria-label": "Funded minimum (WETH)", "data-tip": "What a Sender's holding must be worth, in WETH at the pair's observed average, to count as funded" });
  const crewMin = h("input", { type: "number", min: 0, step: "any", "aria-label": "Crew minimum (WETH)", "data-tip": "What a Sender's holding must be worth to sit in one of the call's 32 crew seats (the site's $20)" });
  if (C.manifest?.v2Factory) quietly(() => view("RhCallsViewFacet", "rhCallsFactoryAllowed", [C.manifest.v2Factory]))().then((on) => (allow.checked = !on)).catch(() => {});
  quietly(() => view("RhCallsViewFacet", "rhCallsConfig"))().then((c) => {
    minL.value = String(Number(c.minLiquidity) / 1e18);
    rugL.value = String(Number(c.rugLiquidity) / 1e18);
    depth.value = String(Number(c.depthPerX) / 1e18);
    fundMin.value = String(Number(c.fundMin) / 1e18);
    crewMin.value = String(Number(c.crewMin) / 1e18);
  }).catch(() => {});
  const wei = (inp) => {
    const v = Number(inp.value);
    if (!Number.isFinite(v) || v < 0) throw refuse(`"${inp.value}" is not an amount`);
    return BigInt(Math.round(v * 1e6)) * 10n ** 12n;
  };
  const owner = () => isOwner();
  return h(
    "details.pl-calls-fold",
    h("summary", { "data-tip": "The owner's levers: the floors, the holding minimums and the factories" }, "👑 Owner's desk ", h("small", "floors, holdings and factories")),
    grid(
      station({
        icon: "👑",
        title: "The exchange's levers",
        desc: `Only the diamond's owner may pull these${owner() ? "" : ": try, and the diamond refuses (nothing is sent)"}. The defaults are the site's dollar floors at $2,700 an ETH, in WETH.`,
        children: [h("div.row.wrap", h("label.field", "Pool floor (WETH)", minL), h("label.field", "Rug floor (WETH)", rugL), h("label.field", "Depth per X (WETH)", depth)), h("div.row.wrap", h("label.field", "Funded minimum (WETH)", fundMin), h("label.field", "Crew minimum (WETH)", crewMin)), h("div.row.wrap", h("label.field", "Factory", fac), h("label.field.pl-calls-check", allow, " allowed"))],
        actions: [
          verb("Set the floors", "rhCallsSetFloors(minLiquidity, rugLiquidity, depthPerX): owner only. Every later interval is credited against them.", () => explain(sendAs("RhCallsSettleFacet", "rhCallsSetFloors", [wei(minL), wei(rugL), wei(depth)], { label: "Set the calls floors" })), { icon: "💧", kind: "ghost", fn: "RhCallsSettleFacet.rhCallsSetFloors", xp: 5, done: "Floors set" }),
          verb("Set the holding minimums", "rhCallsSetHoldFloors(fundMin, crewMin): owner only. What a Sender's holding must be worth in WETH, at the pair's observed average, to be funded and to sit in the crew. Every later Sent It and settle reads against them.", () => explain(sendAs("RhCallsSettleFacet", "rhCallsSetHoldFloors", [wei(fundMin), wei(crewMin)], { label: "Set the holding minimums" })), { icon: "👛", kind: "ghost", fn: "RhCallsSettleFacet.rhCallsSetHoldFloors", xp: 5, done: "Minimums set" }),
          verb("Name the factory", "rhCallsSetFactory(factory, allowed): owner only. Only pairs a named factory made can be called: getPair must return the pair. Retiring one asks the owner first.", async () => {
            // retiring the world's factory stops every new call on its pairs, for every player
            if (!allow.checked && owner()) await mustConfirm({ title: "Retire this pair factory?", lines: [`rhCallsSetFactory(${short(fac.value.trim())}, false): no new call or Sent It can use a pair it made, for any player, until you name it again.`, "Calls already made keep settling."], ok: "Retire it" });
            return explain(sendAs("RhCallsSettleFacet", "rhCallsSetFactory", [fac.value.trim(), allow.checked], { label: "Set a calls factory" }));
          }, { icon: "🏭", kind: "ghost", fn: "RhCallsSettleFacet.rhCallsSetFactory", xp: 5, done: "Factory set" }),
        ],
      }),
    ),
  );
}

export { castAccount, readWords, handleOf };
