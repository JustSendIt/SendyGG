// The Lock Vault: Diamond Dave's wall of lockers. Lock SEND, ETH or LP shares
// until a date anyone can read, so a launch can show its liquidity can't walk
// out before then. Only a locker's owner opens it, and only once its time is up;
// the time only ever moves later. Keys change hands in two steps.
//   The vault door        pick what to lock, how much and until when: lockVaultLock
//   Your lockers          a wall of doors with countdowns: open, top up, extend, offer the key
//   Keys offered to you   lockers someone wants to hand you: take the key
//   The public register   anyone checks how much of an item is locked, and until when
//   The vault regulars    the cast lock things too, and Rugger tries a door that isn't his
//   👑 Owner's desk       the longest lock, the lock fee, strays
import { C, KIND, NET, TOKEN, ethAmount, formatUnits, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { btn, clear, h } from "../../ui.js";
import { bal, eventOf, fmtEth, fmtSend, live, refuse } from "../../screens/kit.js";
import { ensureEth, ensureSend, now, num, tryView, who } from "../../screens/farms/common.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { castPicker, countdown, fmtLeft, grid, presets, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { sameText as same } from "../../helpers.js";

const DAVE = 4;
const PEPE = 7;
const RUGGER = 2;
const DAY = 86400;
const YEAR = 365 * DAY;
const E18 = 10n ** 18n;
const LENGTHS = [[DAY, "1 day"], [7 * DAY, "7 days"], [30 * DAY, "30 days"], [180 * DAY, "6 months"], [YEAR, "1 year"], [4 * YEAR, "4 years"]];
const st = { item: "SEND", dur: null, give: DAVE, reg: "SEND", chat: null, go: null };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** SEND the cast lock: their testnet wallets hold 20,000,000, so a tenth there. */
const castSend = (local, testnet) => (NET.testnet ? testnet : local) * E18;
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const chat = (i, text) => st.chat && clear(st.chat, say(i, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-lockVault-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
/** "14 Nov 27": a chain timestamp as a short date. */
const day = (ts) => new Date(Number(ts) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const compact = (wei) => {
  const n = num(wei);
  return n.toLocaleString("en-US", { notation: n >= 1e5 ? "compact" : "standard", maximumFractionDigits: n >= 1e5 ? 2 : n >= 1 ? 2 : 6 });
};
const wei = (value, what) => {
  try {
    const v = parseUnits(String(value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${value}" is not an amount above 0`);
  }
};

// --- what can be locked ---------------------------------------------------------------------------
/** The market's LP share id, when the Riverside Market has a pool. */
async function lpId() {
  const p = await tryView("AmmViewFacet", "ammPoolAt", [0n]);
  return p?.lpTokenId ? BigInt(p.lpTokenId) : null;
}
const ITEMS = {
  SEND: { icon: "🪙", name: "SEND", id: async () => TOKEN.SEND, presets: [["1M", "1000000"], ["10M", "10000000"], ["50M", "50000000"]], get def() { return NET.testnet ? "1000000" : "10000000"; } },
  ETH: { icon: "💠", name: "ETH", id: async () => TOKEN.ETH, get presets() { return [0.01, 0.1, 1].map((n) => [ethText(n), ethText(n)]); }, get def() { return ethText(0.1); } },
  LP: { icon: "💧", name: "LP shares", id: lpId, presets: [10, 50, 100].map((p) => [p === 100 ? "All" : `${p}%`, () => share(p)]), def: "" },
};
/** `pct` percent of the player's LP shares, as a number for the amount box. */
async function share(pct) {
  const id = await lpId();
  const have = id ? await bal(id) : 0n;
  return formatUnits((have * BigInt(pct)) / 100n, 18);
}
/** "🪙 SEND" / "💧 LP shares" / "item 4:3" for any ledger id. */
function itemName(id) {
  const n = BigInt(id);
  if (n === TOKEN.SEND) return "🪙 SEND";
  if (n === TOKEN.ETH) return "💠 ETH";
  const kind = Number(n >> 248n);
  if (kind === KIND.LP) return "💧 LP shares";
  return `📦 item ${kind}:${n & ((1n << 248n) - 1n)}`;
}
const amountText = (id, wei) => `${compact(wei)} ${BigInt(id) === TOKEN.SEND ? "SEND" : BigInt(id) === TOKEN.ETH ? "ETH" : "shares"}`;

export default {
  hostWho: DAVE,
  host: () => "A lock you can check is worth more than a promise you can't. Put SEND or LP shares in a locker with a date on the door: nobody, me included, opens it a second early.",
  intro: [
    { who: DAVE, text: "This is the Lock Vault. Lock SEND, ETH or LP shares until a date, and the date is written on the door for everyone to read." },
    { who: DAVE, text: "Only the owner opens a locker, and only once its time is up. You can add more, or push the date later, but never earlier." },
    { who: DAVE, text: "A launch that locks its LP here can prove its liquidity stays put. Anyone can check the public register." },
  ],

  async ready() {
    const mine = await view("LockVaultViewFacet", "lockVaultLockDetailsOf", [me()]);
    const open = mine.filter((l) => l.matured);
    if (open.length) return { count: open.length, text: `${open.length} of your lockers in the Lock Vault ${open.length === 1 ? "has" : "have"} come unlocked: open ${open.length === 1 ? "it" : "them"}` };
    const offered = await offers(20);
    return offered.length ? { count: offered.length, text: `${who(offered[0].owner)} is offering you a locker's key at the Lock Vault` } : null;
  },

  play(root, ctx) {
    useCss("css/play/lockVault.css");
    st.go = ctx?.go ?? null;
    // the testnet runs on real time: a new lock starts at the contract's shortest (1 day)
    st.dur ??= NET.testnet ? DAY : 30 * DAY;
    st.chat = h("div.pl-lockVault-chat", { "aria-live": "polite" });
    root.append(grid(door(), lockers(), offered(), register(), regulars(), fold("👑 Owner's desk", "longest lock, lock fee, strays", "Settings only the diamond's owner can change; anyone else is refused", desk())));
  },
};

/** Live lockers among the newest `scan` whose key is being offered to the player. */
async function offers(scan) {
  const count = Number(await view("LockVaultViewFacet", "lockVaultCount"));
  const ids = [];
  for (let id = count; id >= 1 && ids.length < scan; id--) ids.push(BigInt(id));
  const all = await Promise.all(ids.map((id) => view("LockVaultViewFacet", "lockVaultGet", [id])));
  return all.filter((l) => !l.withdrawn && same(l.pendingOwner, me()));
}

// --- the vault door: lock something ---------------------------------------------------------------------
function door() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: ITEMS[st.item].def, "aria-label": "Amount to lock", "data-tip": "How much of the item to lock (from your ledger)" });
  const pre = h("div");
  const kinds = h("div.row.pl-lockVault-chips");
  const lens = h("div.row.pl-lockVault-chips");
  const amountOf = async () => {
    if (st.item === "LP") {
      const id = await lpId();
      if (!id) throw refuse("The Riverside Market has no pool yet, so there are no LP shares to lock.");
      if (!(await bal(id))) throw refuse("You hold no LP shares. Pour liquidity at the Riverside Market first.");
    }
    return wei(amount.value, "Amount");
  };
  const drawKinds = () => {
    clear(kinds, Object.entries(ITEMS).map(([k, it]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.item === k), "data-tip": `Lock ${it.name}`, onclick: async () => ((st.item = k), (amount.value = k === "LP" ? await share(50) : it.def), drawKinds(), preview.redraw()) }, `${it.icon} ${it.name}`)));
    clear(pre, presets(amount, ITEMS[st.item].presets));
  };
  const drawLens = () => clear(lens, LENGTHS.map(([s, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.dur === s), "data-tip": `The door opens ${l} from now`, onclick: () => ((st.dur = s), drawLens(), preview.redraw()) }, l)));
  const preview = live(async () => {
    const [cfg, t] = await Promise.all([view("LockVaultViewFacet", "lockVaultConfig"), now()]);
    const id = await ITEMS[st.item].id();
    const ok = id ? await view("LockVaultViewFacet", "lockVaultLockable", [id]) : false;
    const have = id ? await bal(id) : 0n;
    let a = null;
    try {
      a = await amountOf();
    } catch {}
    const noLp = st.item === "LP" && !have;
    return h(
      "div.pl-lockVault-preview",
      noLp && st.go ? btn("💧 Get LP shares at the Riverside Market →", "Opens the Riverside Market, where pouring SEND and ETH into the pool gives you LP shares to lock here", () => st.go("amm", "play"), { kind: "gold", sm: false }) : null,
      stat({ label: "You hold", value: id ? compact(have) : "—", unit: ITEMS[st.item].name, icon: ITEMS[st.item].icon, tip: "Your ledger balance of this item" }),
      stat({ label: "Locking", value: a ? compact(a) : "—", unit: ITEMS[st.item].name, icon: "🔐", kind: "gold", tip: ok ? "lockVaultLockable: this item can be locked" : "lockVaultLockable says no (or there is no such item yet)" }),
      stat({ label: "Opens", value: day(t + st.dur), icon: "📅", kind: "ice", tip: `In ${fmtLeft(st.dur)}. Locks run ${fmtLeft(Number(cfg.minLockDuration))} to ${fmtLeft(Number(cfg.maxLockDuration))} (lockVaultConfig)` }),
      cfg.lockFee ? stat({ label: "Lock fee", value: fmtEth(cfg.lockFee, 4), icon: "🧾", kind: "red", tip: "The owner's flat fee per new locker, paid from your ledger ETH to the treasury" }) : null,
    );
  });
  drawKinds();
  drawLens();
  const lock = verb(
    "Lock it",
    "lockVaultLock: moves that much of the item from your ledger into the vault until the date picked (SEND and ETH topped up from your wallet if short). Only you can open it, and only from that date on.",
    async () => {
      const id = await ITEMS[st.item].id();
      if (!id) throw refuse("The Riverside Market has no pool yet, so there are no LP shares to lock.");
      const a = await amountOf();
      const cfg = await view("LockVaultViewFacet", "lockVaultConfig");
      if (id === TOKEN.SEND) await ensureSend(a);
      if (id === TOKEN.ETH) await ensureEth(a + cfg.lockFee);
      else if (cfg.lockFee) await ensureEth(cfg.lockFee);
      // on the testnet the block lands a little after the chain time read here: a margin keeps the shortest lock valid
      return sendAs("LockVaultFacet", "lockVaultLock", [id, a, BigInt((await now()) + st.dur + (NET.testnet ? 300 : 0))], { label: `Lock ${ITEMS[st.item].name} for ${fmtLeft(st.dur)}` });
    },
    {
      icon: "🔐", big: true, fn: "LockVaultFacet.lockVaultLock", xp: 40, sound: "shield", done: "Locked in the vault",
      after: (r, b) => {
        const e = eventOf(r, "LockVaultLocked");
        const wall = document.querySelector(".pl-lockVault-wall");
        flyTo(b, wall ?? b, { icon: ITEMS[st.item].icon, count: 8 });
        flash("rgba(159,224,255,.25)", 360);
        if (e) floatText(b, `Locker #${e.id}`, { kind: "gain" });
        chat(DAVE, st.dur >= YEAR ? "Now that's commitment. The register will show it to anyone who asks." : "Locked. The date's on the door for everyone to see.");
      },
    },
  );
  return station({
    icon: "🚪",
    title: "The vault door",
    desc: "Pick what to lock, how much, and when the door may open. The date goes on the door, and it can only ever move later.",
    wide: true,
    glow: true,
    children: [h("div.pl-lockVault-vaultart", { "aria-hidden": "true" }, h("span.pl-lockVault-wheel", "☸️"), h("span", "🔐")), kinds, h("div.pl-lockVault-form", h("label.field", "Amount", amount), pre), h("small.mute", "Opens in"), lens, preview, st.chat, h("div.station-actions", lock)],
  });
}

// --- your lockers: a wall of doors ---------------------------------------------------------------------
function lockers() {
  const add = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "100000" : "1000000", "aria-label": "Top-up amount", "data-tip": "How much a top-up adds to a locker (in its own item)" });
  const giveTo = castPicker({ value: st.give, skip: [meIdx()], onPick: (i) => (st.give = i), label: "Offer keys to" });
  const body = live(async () => {
    const [mine, ids, cfg, t] = await Promise.all([view("LockVaultViewFacet", "lockVaultLockDetailsOf", [me()]), view("LockVaultViewFacet", "lockVaultLocksOf", [me()]), view("LockVaultViewFacet", "lockVaultConfig"), now()]);
    if (!mine.length) return h("div.pl-lockVault-none", h("span", { "aria-hidden": "true" }, "🗄️"), h("p", "Your wall is empty. Lock something at the vault door."));
    const doors = mine.map((l) => {
      const open = l.matured; // the chain's own clock, not this page's
      const later = BigInt(Math.min(Number(l.unlockAt) + 30 * DAY, t + Number(cfg.maxLockDuration)));
      return h(
        `div.pl-lockVault-locker${open ? ".is-open" : ""}${l.pendingOwner !== "0x0000000000000000000000000000000000000000" ? ".is-offered" : ""}`,
        h("div.pl-lockVault-doorface", { "aria-hidden": "true" }, h("span.pl-lockVault-dial", open ? "🔓" : "🔒"), h("span.pl-lockVault-plate", `#${l.id}`)),
        h("b.pl-lockVault-what", `${itemName(l.item)}`),
        h("span.pl-lockVault-amt", { "data-tip": `lockVaultLockDetailsOf: this locker holds ${amountText(l.item, l.amount)}` }, compact(l.amount)),
        clock(l.unlockAt, t, { prefix: "Opens in", ready: "🔓 Unlocked", tip: "The door opens at this time on the chain's clock", onReady: () => chat(DAVE, `Locker #${l.id}'s time is up. It's yours to open.`) }),
        l.pendingOwner !== "0x0000000000000000000000000000000000000000" ? h("span.chip.gold", { "data-tip": "Waiting for them to accept the key (lockVaultAcceptOwner)" }, `🔑 offered to ${who(l.pendingOwner)}`) : null,
        h(
          "div.pl-lockVault-acts",
          open
            ? verb("Open it", "lockVaultWithdraw: the time is up, so the whole locker comes back to you", () => sendAs("LockVaultFacet", "lockVaultWithdraw", [l.id], { label: `Open locker #${l.id}` }), {
                icon: "🔓", kind: "gold", fn: "LockVaultFacet.lockVaultWithdraw", xp: 30, sound: "cashout", done: "Locker opened", win: true, fly: { icon: "🪙", to: "#hud-send", count: 8 },
                after: (r, b) => {
                  const e = eventOf(r, "LockVaultWithdrawn");
                  if (e) floatText(b, `+${amountText(e.item, e.amount)}`, { kind: "gain", big: true });
                  burst(b, { kind: "sparks", count: 24 });
                },
              })
            : verb("Open it", "lockVaultWithdraw: try the door before its time. The vault refuses: not even the owner opens it early.", () => sendAs("LockVaultFacet", "lockVaultWithdraw", [l.id], { label: `Try locker #${l.id} early` }), { icon: "🚫", kind: "ghost", fn: "LockVaultFacet.lockVaultWithdraw", xp: 5, expectRevert: true, revertText: "Not yet", done: "The door held", after: (r, b) => shake(b.closest(".pl-lockVault-locker") ?? b, 6, 300) }),
          verb("Top up", "lockVaultIncrease: adds the amount in the box above (in this locker's own item) under the same date. No fee.", async () => {
            const a = wei(add.value, "Top-up");
            if (BigInt(l.item) === TOKEN.SEND) await ensureSend(a);
            if (BigInt(l.item) === TOKEN.ETH) await ensureEth(a);
            return sendAs("LockVaultFacet", "lockVaultIncrease", [l.id, a], { label: `Top up locker #${l.id}` });
          }, { icon: "➕", kind: "ghost", fn: "LockVaultFacet.lockVaultIncrease", xp: 10, sound: "coin", done: "Locker topped up" }),
          verb("+30 days", "lockVaultExtend: moves the date on the door 30 days later (never earlier, at most the owner's longest lock from now). Works after the date too, to renew it.", () => sendAs("LockVaultFacet", "lockVaultExtend", [l.id, later], { label: `Extend locker #${l.id}` }), { icon: "📅", kind: "ghost", fn: "LockVaultFacet.lockVaultExtend", xp: 10, done: "Date moved later" }),
          l.pendingOwner !== "0x0000000000000000000000000000000000000000"
            ? verb("Take the offer back", "lockVaultCancelOwner: withdraws the key you offered before it is accepted", () => sendAs("LockVaultFacet", "lockVaultCancelOwner", [l.id], { label: `Take back the offer on locker #${l.id}` }), { icon: "↩️", kind: "ghost", fn: "LockVaultFacet.lockVaultCancelOwner", xp: 5, done: "Offer withdrawn" })
            : verb("Offer key", "lockVaultProposeOwner: offers this locker to the one picked above. Nothing changes until they accept (lockVaultAcceptOwner); the date stays the same.", () => sendAs("LockVaultFacet", "lockVaultProposeOwner", [l.id, C.accounts[st.give]], { label: `Offer locker #${l.id} to ${CAST[st.give].name()}` }), {
                icon: "🔑", kind: "ghost", sub: `to ${CAST[st.give].name()}`, fn: "LockVaultFacet.lockVaultProposeOwner", xp: 10, done: "Key offered",
                after: () => chat(DAVE, `Two steps: you've offered it. ${CAST[st.give].name()} has to come and take the key.`),
              }),
        ),
      );
    });
    return h("div.stack", h("small.mute", { "data-tip": "lockVaultLocksOf: your active lockers" }, `${ids.length} locker${ids.length === 1 ? "" : "s"} on your wall.`), h("div.pl-lockVault-wall", doors));
  });
  return station({
    icon: "🗄️",
    title: "Your lockers",
    desc: "Every lock you own is a door with a date. Open it when the time is up; until then you can add to it, push the date later or offer the key to someone.",
    wide: true,
    children: [h("div.pl-lockVault-tools", h("label.field", "Top up by", add), h("div.stack", h("small.mute", "Offer keys to"), giveTo)), body, NET.testnet ? h("small.mute", { "data-tip": "The testnet runs on real time: every wait here is a real one" }, "Each door opens on its date, on the chain's real clock: come back when its countdown ends. Until then you can top it up, push its date later or offer its key.") : null],
    actions: [
      verb("Wait a day", "Time machine: moves your private chain's clock forward a day", () => timeTravel(DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
      verb("Wait 30 days", "Time machine: moves your private chain's clock forward 30 days", () => timeTravel(30 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "30 days pass", local: true }),
    ],
  });
}

// --- keys offered to you -------------------------------------------------------------------------------------
function offered() {
  const body = live(async () => {
    const list = await offers(40);
    const t = await now();
    const rows = list.map((l) =>
      h(
        "div.pl-lockVault-row",
        h("span", { "aria-hidden": "true" }, "🔑"),
        h("b", `#${l.id} from ${who(l.owner)}`),
        h("small.mute", `${itemName(l.item)} · ${amountText(l.item, l.amount)}`),
        clock(l.unlockAt, t, { prefix: "opens in", ready: "unlocked", tip: "The date on the door comes with the key" }),
        verb("Take the key", "lockVaultAcceptOwner: you become this locker's owner, with its date unchanged", () => sendAs("LockVaultFacet", "lockVaultAcceptOwner", [l.id], { label: `Accept locker #${l.id}` }), {
          icon: "🗝️", kind: "gold", fn: "LockVaultFacet.lockVaultAcceptOwner", xp: 20, sound: "powerup", done: "Key taken",
          after: (r, b) => {
            burst(b, { kind: "sparks", count: 24 });
            chat(DAVE, "It's yours now. Same date on the door, new name on the key.");
          },
        }),
      ),
    );
    const dave = await view("LockVaultViewFacet", "lockVaultLockDetailsOf", [C.accounts[DAVE]]);
    const spare = dave.find((l) => same(l.pendingOwner, "0x0000000000000000000000000000000000000000"));
    return h(
      "div.stack",
      rows.length ? rows : h("p.dim", "Nobody is offering you a key right now."),
      h(
        "div.station-actions",
        spare
          ? verb("Dave offers you a locker", `Diamond Dave calls lockVaultProposeOwner on his locker #${spare.id}, naming you: take the key above to own it`, () => sendAs("LockVaultFacet", "lockVaultProposeOwner", [spare.id, me()], { from: C.accounts[DAVE], label: `${nm(DAVE)} offers you locker #${spare.id}` }), {
              icon: "💎", kind: "ghost", fn: "LockVaultFacet.lockVaultProposeOwner", xp: 10, done: "Dave offered you a key",
              after: () => chat(DAVE, "Here, a locker for you. Same date on the door. Take the key when you're ready."),
            })
          : null,
      ),
    );
  });
  return station({
    icon: "🗝️",
    title: "Keys offered to you",
    desc: "Lockers someone wants to hand you. Taking the key makes you the owner; the date on the door doesn't change.",
    children: [body],
  });
}

// --- the public register ------------------------------------------------------------------------------------
function register() {
  const picks = h("div.row.pl-lockVault-chips");
  const drawPicks = () => clear(picks, Object.entries(ITEMS).map(([k, it]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.reg === k), "data-tip": `Check the register for ${it.name}`, onclick: () => ((st.reg = k), drawPicks(), body.redraw()) }, `${it.icon} ${it.name}`)));
  const body = live(async () => {
    const id = await ITEMS[st.reg].id();
    if (!id) return h("p.dim", "No LP shares exist yet: the Riverside Market has no pool.");
    const [locked, sum, res, t] = await Promise.all([view("LockVaultViewFacet", "lockVaultTotalLocked", [id]), view("LockVaultViewFacet", "lockVaultItemSummary", [id, 0n, 200n]), view("LockVaultViewFacet", "lockVaultLocksOfItem", [id, 0n, 0n]), now()]);
    const total = Number(res.total);
    const page = total ? (await view("LockVaultViewFacet", "lockVaultLocksOfItem", [id, BigInt(Math.max(0, total - 6)), 6n])).page : [];
    const rows = await Promise.all([...page].reverse().map((lid) => view("LockVaultViewFacet", "lockVaultGet", [lid])));
    return h(
      "div.stack",
      h("div.pl-lockVault-preview",
        stat({ label: "Locked now", value: compact(locked), unit: ITEMS[st.reg].name, icon: "🔐", kind: "gold", tip: "lockVaultTotalLocked: what active lockers of this item hold" }),
        stat({ label: "Active lockers", value: String(sum.activeCount), icon: "🗄️", tip: `lockVaultItemSummary over the first 200 of ${total}${sum.next ? " (more beyond: a partial answer)" : ""}` }),
        stat({ label: "First opens", value: sum.earliestUnlock ? day(sum.earliestUnlock) : "—", icon: "📅", kind: "ice", tip: "lockVaultItemSummary.earliestUnlock: the soonest any active locker of this item can open" }),
        stat({ label: "Last opens", value: sum.latestUnlock ? day(sum.latestUnlock) : "—", icon: "🗓️", tip: "lockVaultItemSummary.latestUnlock" }),
      ),
      rows.length
        ? h("div.pl-lockVault-ledger", rows.map((l) => h(`div.pl-lockVault-row${l.withdrawn ? ".is-gone" : ""}`, h("span", { "aria-hidden": "true" }, l.withdrawn ? "📭" : l.matured ? "🔓" : "🔒"), h("b", `#${l.id} ${who(l.owner)}`), h("small.mute", l.withdrawn ? "opened and emptied" : amountText(l.item, l.amount)), l.withdrawn ? null : clock(l.unlockAt, t, { prefix: "opens in", ready: "unlocked", tip: "lockVaultGet: the date on its door" }))))
        : h("p.dim", "Nothing of this item has ever been locked here."),
      h("small.mute", { "data-tip": "lockVaultLocksOfItem" }, `${total} locker${total === 1 ? "" : "s"} of this item ever made (newest 6 shown, emptied ones included).`),
    );
  });
  drawPicks();
  return station({
    icon: "📖",
    title: "The public register",
    desc: "Anyone can check how much of an item is locked here and when it can first walk out. This is what a launch points to.",
    children: [picks, body],
  });
}

// --- the vault regulars: the cast ------------------------------------------------------------------------
function regulars() {
  const body = live(async () => {
    const rows = await Promise.all(
      [DAVE, PEPE, RUGGER].map(async (i) => {
        const ls = await view("LockVaultViewFacet", "lockVaultLockDetailsOf", [C.accounts[i]]);
        const send = ls.filter((l) => BigInt(l.item) === TOKEN.SEND).reduce((a, l) => a + l.amount, 0n);
        return h("div.pl-lockVault-row", h("span", { "aria-hidden": "true" }, CAST[i].emoji), h("b", CAST[i].name()), h("small.mute", ls.length ? `${ls.length} locker${ls.length === 1 ? "" : "s"} · ${compact(send)} SEND` : "nothing locked"));
      }),
    );
    return h("div.stack", rows);
  });
  const castLock = (i, amt, dur, label) => async () => {
    const from = C.accounts[i];
    await ensureSend(amt, from);
    const cfg = await view("LockVaultViewFacet", "lockVaultConfig");
    if (cfg.lockFee) await ensureEth(cfg.lockFee, from);
    return sendAs("LockVaultFacet", "lockVaultLock", [TOKEN.SEND, amt, BigInt((await now()) + dur)], { from, label: `${nm(i)} ${label}` });
  };
  const bar = live(async () => {
    const [dave, pepe] = await Promise.all([view("LockVaultViewFacet", "lockVaultLockDetailsOf", [C.accounts[DAVE]]), view("LockVaultViewFacet", "lockVaultLockDetailsOf", [C.accounts[PEPE]])]);
    const pepeOpen = pepe.find((l) => l.matured);
    const target = dave.length ? dave[0] : null; // (an ethers Result throws on an index past its end)
    return h(
      "div.station-actions.pl-lockVault-castbar",
      verb("Dave locks a year", `Diamond Dave calls lockVaultLock: ${fmtSend(castSend(10_000_000n, 1_000_000n), 0)} for a year. He never sells anyway.`, castLock(DAVE, castSend(10_000_000n, 1_000_000n), YEAR, `locks ${fmtSend(castSend(10_000_000n, 1_000_000n), 0)} for a year`), { icon: "💎", kind: "ghost", fn: "LockVaultFacet.lockVaultLock", xp: 10, sound: "shield", done: "Dave locked a year", after: () => chat(DAVE, "A year. Write it on the door.") }),
      pepeOpen
        ? verb("Pepe opens his locker", `Pepe calls lockVaultWithdraw on his locker #${pepeOpen.id}: its time is up`, () => sendAs("LockVaultFacet", "lockVaultWithdraw", [pepeOpen.id], { from: C.accounts[PEPE], label: `${nm(PEPE)} opens locker #${pepeOpen.id}` }), { icon: "🐸", kind: "ghost", fn: "LockVaultFacet.lockVaultWithdraw", xp: 10, sound: "coin", done: "Pepe opened his locker", after: () => chat(PEPE, "Right on time. Now, what's launching today?") })
        : verb("Pepe locks a week", `Pepe calls lockVaultLock: ${fmtSend(castSend(5_000_000n, 500_000n), 0)} for 7 days`, castLock(PEPE, castSend(5_000_000n, 500_000n), 7 * DAY, `locks ${fmtSend(castSend(5_000_000n, 500_000n), 0)} for a week`), { icon: "🐸", kind: "ghost", fn: "LockVaultFacet.lockVaultLock", xp: 10, sound: "shield", done: "Pepe locked a week", after: () => chat(PEPE, "One week. Long enough to look serious.") }),
      target
        ? verb("Rugger picks Dave's lock", `Rugger calls lockVaultWithdraw on Dave's locker #${target.id}. Only a locker's owner can open it, so the vault refuses.`, () => sendAs("LockVaultFacet", "lockVaultWithdraw", [target.id], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries Dave's locker #${target.id}` }), {
            icon: "🦹", kind: "danger", fn: "LockVaultFacet.lockVaultWithdraw", xp: 15, expectRevert: true, revertText: "The door holds", done: "Rugger was refused",
            after: (r, b) => {
              shake(b.closest(".station") ?? b, 6, 300);
              chat(DAVE, "Not your door, Rugger. Not even mine until the date says so.");
            },
          })
        : null,
    );
  });
  return station({
    icon: "👥",
    title: "The vault regulars",
    desc: "The cast lock their own SEND too. See who keeps what behind which door, and watch Rugger try one that isn't his.",
    children: [body, bar],
  });
}

// --- the owner's desk --------------------------------------------------------------------------------------
function desk() {
  const maxDays = h("input", { type: "number", min: 1, max: 3650, step: 1, value: "3650", "aria-label": "Longest lock in days", "data-tip": "The longest a new lock or an extension may run from now, in days (1 to 3,650)" });
  const fee = h("input", { type: "number", min: 0, max: 0.02, step: "any", value: "0", "aria-label": "Lock fee in ETH", "data-tip": "The flat fee per new locker, in ETH (0 to 0.02), paid to the treasury" });
  const info = live(async () => {
    const cfg = await view("LockVaultViewFacet", "lockVaultConfig");
    return h("small.mute", { "data-tip": "lockVaultConfig" }, `Locks run ${fmtLeft(Number(cfg.minLockDuration))} to ${fmtLeft(Number(cfg.maxLockDuration))} (never more than ${fmtLeft(Number(cfg.maxLockDurationCap))}). Lock fee ${fmtEth(cfg.lockFee, 4)} (cap ${fmtEth(cfg.maxLockFee, 2)}). Escrow ${who(cfg.escrow)}. The owner has no key to any locker.`);
  });
  return station({
    icon: "🏛️",
    title: "The vault's charter",
    desc: "The diamond's owner sets the longest lock and the lock fee. The owner can't open, shorten or move anyone's locker.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("div.pl-lockVault-form", h("label.field", "Longest lock (days)", maxDays), h("label.field", "Lock fee (ETH)", fee))],
    actions: [
      verb("Set the longest lock", "lockVaultSetMaxDuration: the longest a new lock or an extension may run from now (1 day to 10 years). Existing dates never change. Only the diamond's owner may.", () => sendAs("LockVaultFacet", "lockVaultSetMaxDuration", [BigInt(Math.round(Number(maxDays.value) * DAY))], { label: "Set the longest lock" }), { icon: "📏", kind: "ghost", fn: "LockVaultFacet.lockVaultSetMaxDuration", xp: 10, done: "Longest lock set" }),
      verb("Set the lock fee", "lockVaultSetFee: a flat fee in ledger ETH each new locker pays the treasury (at most 0.02 ETH; top-ups pay nothing). Only the diamond's owner may.", () => sendAs("LockVaultFacet", "lockVaultSetFee", [parseUnits(String(fee.value || "0"), 18)], { label: "Set the lock fee" }), { icon: "🧾", kind: "ghost", fn: "LockVaultFacet.lockVaultSetFee", xp: 10, done: "Fee set" }),
      verb("Drop 10,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 10,000 SEND straight into the vault's escrow: no locker counts it, so the sweep beside this can return it", async () => sendAs("LedgerFacet", "transfer", [(await view("LockVaultViewFacet", "lockVaultConfig")).escrow, TOKEN.SEND, 10_000n * E18], { label: "Drop SEND into the vault escrow" }), { icon: "🪙", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "lockVaultSweepStranded: returns SEND that reached the escrow outside any locker to you (never what lockers hold). Only the diamond's owner may.", () => sendAs("LockVaultFacet", "lockVaultSweepStranded", [TOKEN.SEND, me()], { label: "Sweep stray SEND" }), { icon: "🧹", kind: "ghost", fn: "LockVaultFacet.lockVaultSweepStranded", xp: 10, sound: "coin", done: "Strays swept" }),
    ],
  });
}
