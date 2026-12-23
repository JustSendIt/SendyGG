// The Fee Locker: Diamond Dave's locker room. Lock SEND/ETH LP shares until a
// date, or for good, and keep collecting the trading fees they earn. The pool
// keeps its fees in its reserves, so a locked share grows; collecting burns
// only the growth (measured as √(SEND × ETH) per LP share), and the liquidity
// you locked stays in the locker until it opens.
//   The locker room     your lockers, the fees ready in each, collect / unlock / extend / top up / hand over
//   Rent a locker       pick LP, a term (or forever) and who shares the fees (feeLockerLock)
//   The trading floor   the cast trades so fees pile up; Dave locks for good; anyone may collect anyone's fees
//   The ledger board    every locker, the totals, the pool's fee-growth index
//   👑 Owner's desk      the shortest lock, strays
import { C, KIND, NET, TOKEN, ethAmount, fmtAmount, formatUnits, makeId, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, fmtSend, live, pct, refuse } from "../../screens/kit.js";
import { ensureEth, ensureSend, isMe, minus, now, who } from "../../screens/farms/common.js";
import { castSwap, poolId, poolInfo, reservesOf } from "../../screens/farms/dex.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { castPicker, countdown, fmtLeft, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";
import { sameText as same } from "../../helpers.js";

const DAVE = 4;
const PAPER = 3;
const FARMER = 5;
const DAY = 86400;
const E18 = 10n ** 18n;
const TERMS = [[DAY, "1 day"], [30 * DAY, "30 days"], [365 * DAY, "1 year"], [0, "Forever ♾️"]];
const st = { term: null, split: false, partner: DAVE, share: 2000, hand: FARMER, chat: null };
/** ETH a pour or a churn moves: whole tenths of an ETH on the practice chain; on the testnet game ETH (0.001 each), the cast keeping theirs for gas. */
const POUR = () => (NET.testnet ? ethAmount(0.1) : E18 / 10n);
const CHURN = (local, testnet) => (NET.testnet ? ethAmount(testnet) : local);
const ZERO = "0x0000000000000000000000000000000000000000";
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const chat = (i, text) => st.chat && clear(st.chat, say(i, text));
const fold = (title, sub, tip, ...stations) => h("details.pl-feeLocker-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const lpWords = (wei) => `${fmtAmount(wei ?? 0n, 18, 4)} LP`;
/** ETH as words, saying "under 0.000001" instead of a row of zeros for a real but tiny amount. */
const ethWords = (w) => (w > 0n && w < 10n ** 12n ? "under 0.000001 ETH" : fmtEth(w, 6));
const glow = (el, on) => el?.closest(".station")?.classList.toggle("station-glow", on);
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** The pool's LP id (0n when the pool is not open) and the player's LP balance. */
async function lpOf(addr = me()) {
  const id = await poolId();
  if (!id) return { pool: 0n, lpId: 0n, lp: 0n };
  const lpId = makeId(KIND.LP, id);
  return { pool: id, lpId, lp: await view("LedgerFacet", "balanceOf", [addr, lpId]) };
}
/** Every open locker of `addr`, with its live numbers (feeLockerGet). */
async function lockersOf(addr = me()) {
  const ids = [...(await view("FeeLockerViewFacet", "feeLockerLocksOf", [addr]))];
  return Promise.all(ids.map((id) => view("FeeLockerViewFacet", "feeLockerGet", [id])));
}

/** Character i (or the player) pours `ethWei` of ETH and the matching SEND into the pool. */
async function pour(i, ethWei) {
  const from = i == null ? me() : C.accounts[i];
  const p = await poolInfo();
  if (!p) throw refuse("The SEND/ETH pool isn't open yet: open it at the Riverside Market.");
  const r = reservesOf(p);
  const s = (ethWei * r.send) / r.eth + 1n;
  await ensureSend(s, from);
  // on the testnet the player's ETH goes with the call (ammAddLiquidityEth): one wallet pop-up fewer than a deposit first
  if (NET.testnet && i == null) return sendAs("AmmFacet", "ammAddLiquidityEth", [TOKEN.SEND, s, minus(s, 300n), minus(ethWei, 300n), from], { value: ethWei, label: "Pour liquidity for LP shares" });
  await ensureEth(ethWei, from);
  return sendAs("AmmFacet", "ammAddLiquidity", [TOKEN.SEND, TOKEN.ETH, s, ethWei, minus(s, 300n), minus(ethWei, 300n), from], { from, label: i == null ? "Pour liquidity for LP shares" : `${nm(i)} pours liquidity` });
}

/** Paper Hands buys SEND with ETH and sells it straight back: the pool keeps 0.3% of both trades. */
async function churn(i, eth = E18 / 2n) {
  const r = await castSwap(i, "buy", eth);
  const e = eventOf(r, "AmmSwap");
  const got = e ? (e.amount1Out > 0n ? e.amount1Out : e.amount0Out) : 0n;
  if (got > 0n) return castSwap(i, "sell", got);
  return r;
}

export default {
  hostWho: DAVE,
  host: async () => {
    const t = await view("FeeLockerViewFacet", "feeLockerTotals").catch(() => null);
    return t && t.openLocks > 0n
      ? `${t.openLocks} locker${t.openLocks === 1n ? "" : "s"} shut tight. The liquidity stays put; the fees pile up inside. That's the beauty of it.`
      : "Lock your LP and throw away the key, if you like. You'll still collect every fee it earns.";
  },
  intro: [
    { who: DAVE, text: "This is the Fee Locker. Lock your SEND/ETH LP shares here until a date, or forever." },
    { who: DAVE, text: "The pool keeps its trading fees inside, so a locked share keeps growing. Collect, and only the growth comes out, in SEND and ETH." },
    { who: DAVE, text: "The liquidity you locked never leaves before the date. A forever locker never opens at all, and still pays its fees, to you or whoever you named." },
  ],

  async ready() {
    const ls = await lockersOf();
    const due = ls.filter((l) => l.pendingLp > 0n || l.unlockable).length;
    return due ? { count: due, text: `${due} fee locker${due === 1 ? " has" : "s have"} fees to collect or a door to open` } : null;
  },

  play(root) {
    useCss("css/play/feeLocker.css");
    st.chat = h("div.pl-feeLocker-chat", { "aria-live": "polite" });
    // the testnet runs on real time: a new dated locker starts at the shortest term (1 day, the contract's default minimum)
    st.term ??= NET.testnet ? DAY : 30 * DAY;
    root.append(grid(room(), rent(), floor(), board(), fold("👑 Owner's desk", "the shortest lock, strays", "Settings only the diamond's owner can change; anyone else is refused", desk())));
  },
};

// --- the locker room -------------------------------------------------------------------------
function room() {
  const addIn = h("input", { type: "number", min: 0, step: "any", value: "1", "aria-label": "LP to add", "data-tip": "How many of your LP shares a top-up adds" });
  const handPick = castPicker({ value: st.hand, skip: [0], onPick: (i) => (st.hand = i), label: "Hand to" });
  const body = live(async (el) => {
    const [ls, t, mine] = await Promise.all([lockersOf(), now(), lpOf()]);
    if (!mine.pool) {
      glow(el, true);
      return h("div.stack", say(DAVE, "No pool, no lockers. The SEND/ETH pool has to be opened first, over at the Riverside Market."), h("div.station-actions", verb("Open the pool at the Riverside Market →", "The fee locker locks SEND/ETH LP shares; the pool is opened at the Riverside Market (amm)", () => (go("loc/amm")), { icon: "🔁", big: true, step: "fr-feeLocker" })));
    }
    glow(el, ls.length > 0);
    if (!ls.length) return h("div.pl-feeLocker-none", h("span", { "aria-hidden": "true" }, "🗄️"), h("p", "No lockers yet. Rent one below: lock LP shares, and their fees keep coming."));
    const firstFees = ls.find((l) => l.pendingLp > 0n)?.id;
    const cards = ls.map((l) => {
      const ripe = l.pendingLp > 0n;
      const total = Number(l.unlockAt) - Number(l.lockedAt);
      const passed = l.forever ? 1 : total > 0 ? Math.min(1, (t - Number(l.lockedAt)) / total) : 1;
      const youPay = l.payees.some((p) => isMe(p));
      const growth = l.principal > 0n ? Number(((l.value - l.principal) * 1_000_000n) / l.principal) / 10_000 : 0;
      return h(
        `article.pl-feeLocker-locker${ripe ? ".is-ripe" : ""}${l.unlockable ? ".is-open" : ""}${l.forever ? ".is-forever" : ""}`,
        h(
          "div.pl-feeLocker-door",
          { "aria-hidden": "true" },
          h("span.pl-feeLocker-plate", `#${l.id}`),
          h("span.pl-feeLocker-vent"),
          h("span.pl-feeLocker-lock", l.forever ? "♾️" : l.unlockable ? "🔓" : "🔒"),
          h("span.pl-feeLocker-jar", h("i", { style: { height: `${ripe ? Math.min(100, 30 + growth * 40) : 6}%` } })),
        ),
        h(
          "div.stack",
          h("div.pl-feeLocker-head", h("b", `Locker #${l.id}`), h("span.chip", { "data-tip": "feeLockerGet: LP shares inside, and what they stand for in √(SEND×ETH) units now, against the principal kept for good" }, `${lpWords(l.lp)} · +${growth.toFixed(3)}% grown`)),
          l.forever
            ? h("span.chip.gold", { "data-tip": "This locker never opens: its LP stays for good, its fees still flow" }, "♾️ Locked for good")
            : meter({ label: l.unlockable ? "Open" : "Locked", value: passed * 100, max: 100, kind: l.unlockable ? "gold" : "ice", icon: l.unlockable ? "🔓" : "⏳", text: l.unlockable ? "the door is open" : `${(passed * 100).toFixed(1)}%`, tip: "How much of the term has passed" }),
          !l.forever && !l.unlockable ? h("div.row", countdown(Number(l.unlockAt), { prefix: "Opens in", ready: "🔓 Open", tip: "When the owner may take the LP back", onReady: () => chat(DAVE, `Locker #${l.id} is open. Take your LP home, or lock it again.`) })) : null,
          rewards([
            { icon: "🪙", text: ripe ? `${fmtSend(l.pendingSend, 0)} ready` : "no fees yet", kind: ripe ? "green" : "" },
            { icon: "Ξ", text: ripe ? `${ethWords(l.pendingEth)} ready` : "trade to grow them", kind: ripe ? "green" : "" },
            l.collects ? { icon: "🧺", text: `collected ${fmtSend(l.collectedSend, 0)} + ${fmtEth(l.collectedEth, 5)}`, kind: "ice" } : null,
          ]),
          h("small.mute", `Fees go to ${l.payees.map((p, k) => `${isMe(p) ? "you" : who(p)} ${pct(l.sharesBps[k])}`).join(", ")}.`),
          h(
            "div.station-actions",
            verb("Collect fees", "feeLockerCollect: burns only the LP that carries the fees earned since the last collect and pays them, in SEND and ETH, to this locker's payees. The locked liquidity stays.", () => sendAs("FeeLockerFacet", "feeLockerCollect", [l.id, 0n, 0n], { label: `Collect the fees of locker #${l.id}` }), {
              icon: "🧺", kind: ripe ? "gold" : "ghost", big: l.id === firstFees, step: l.id === firstFees ? "fr-feeLocker" : null, fn: "FeeLockerFacet.feeLockerCollect", xp: 25, quest: "claim", sound: "cashout", done: "Fees collected",
              after: (r, b) => {
                const e = eventOf(r, "FeeLockerCollected");
                const card = b.closest(".pl-feeLocker-locker");
                card?.classList.add("is-popped");
                burst(card?.querySelector(".pl-feeLocker-jar") ?? b, { kind: "coins", count: 26 });
                if (youPay) flyTo(b, document.querySelector("#hud-send") ?? b, { icon: "🪙", count: 10 });
                if (e) floatText(b, `+${fmtSend(e.sendOut, 0)} · +${ethWords(e.ethOut)}`, { kind: "gain", big: true });
                chat(DAVE, "Only the fees came out. Look: the locker still holds every bit of liquidity you put in.");
              },
            }),
            l.unlockable
              ? verb("Open the door", "feeLockerUnlock: the date has passed, so any waiting fees go to the payees and your LP shares come back to you", () => sendAs("FeeLockerFacet", "feeLockerUnlock", [l.id], { label: `Unlock locker #${l.id}` }), { icon: "🔓", kind: "gold", fn: "FeeLockerFacet.feeLockerUnlock", xp: 30, win: true, sound: "unlock", done: "Locker opened: your LP is back" })
              : !l.forever
                ? verb("Try the door", "feeLockerUnlock: refused until the date (FeeLockerStillLocked): the principal cannot leave early", () => sendAs("FeeLockerFacet", "feeLockerUnlock", [l.id], { label: `Try to open locker #${l.id} early` }), { icon: "🚪", kind: "ghost", fn: "FeeLockerFacet.feeLockerUnlock", expectRevert: true, revertText: "Still locked", xp: 5, after: (r, b) => shake(b.closest(".pl-feeLocker-locker") ?? b, 6, 260) })
                : null,
          ),
          h(
            "details.pl-feeLocker-more",
            h("summary", { "data-tip": "Extend the date, lock for good, top up, hand the locker over or give your fee share away" }, "🛠️ Manage this locker"),
            h(
              "div.station-actions",
            !l.forever ? verb("+30 days", "feeLockerExtend: moves the date 30 days later (a date can only move later)", () => sendAs("FeeLockerFacet", "feeLockerExtend", [l.id, l.unlockAt + BigInt(30 * DAY)], { label: `Extend locker #${l.id}` }), { icon: "📅", kind: "ghost", fn: "FeeLockerFacet.feeLockerExtend", xp: 10, done: "Locked 30 days longer" }) : null,
            !l.forever ? verb("Lock for good", "feeLockerExtend(0): this locker never opens again. Its fees keep coming.", () => sendAs("FeeLockerFacet", "feeLockerExtend", [l.id, 0n], { label: `Lock locker #${l.id} for good` }), { icon: "♾️", kind: "ghost", fn: "FeeLockerFacet.feeLockerExtend", xp: 20, done: "Locked for good", after: () => chat(DAVE, "Forever. Now that's a diamond hand.") }) : null,
            verb("Top up", "feeLockerAdd: adds that many more of your LP shares; they join the principal at today's value, so fees already earned stay as they were", async () => sendAs("FeeLockerFacet", "feeLockerAdd", [l.id, wei(addIn, "LP to add")], { label: `Top up locker #${l.id}` }), { icon: "➕", kind: "ghost", fn: "FeeLockerFacet.feeLockerAdd", xp: 10, done: "More LP locked" }),
            verb(`Hand to ${CAST[st.hand].name()}`, "feeLockerTransfer: hands the locker (its LP at the end, and the right to manage it) to the character picked below. The fee split doesn't change.", () => sendAs("FeeLockerFacet", "feeLockerTransfer", [l.id, C.accounts[st.hand]], { label: `Hand locker #${l.id} over` }), { icon: "🤝", kind: "ghost", fn: "FeeLockerFacet.feeLockerTransfer", xp: 10, done: "Locker handed over" }),
            youPay ? verb(`Give my fee share to ${CAST[st.hand].name()}`, "feeLockerMovePayee: points your share of this locker's fees at the character picked below. Only a payee can move its own share.", () => sendAs("FeeLockerFacet", "feeLockerMovePayee", [l.id, C.accounts[st.hand]], { label: `Move the fee share of locker #${l.id}` }), { icon: "🎁", kind: "ghost", fn: "FeeLockerFacet.feeLockerMovePayee", xp: 10, done: "Fee share moved" }) : null,
            ),
          ),
        ),
      );
    });
    return h("div.pl-feeLocker-lockers", cards);
  });
  const lead = live(async (el) => {
    const [ls, mine] = await Promise.all([lockersOf(), lpOf()]);
    if (!mine.pool || !ls.length || ls.some((l) => l.pendingLp > 0n)) return null;
    return h("div.station-actions", verb("Paper Hands churns the market", `Paper Hands swaps ${fmtEth(CHURN(E18 / 2n, 0.1), 4)} for SEND and sells it straight back (AmmFacet.ammSwapExactIn, from his own account): the pool keeps 0.3% of both trades, and your lockers grow`, () => churn(PAPER, CHURN(E18 / 2n, 0.1)), { icon: "🧻", big: true, kind: "gold", step: "fr-feeLocker", xp: 10, sound: "swap", done: "The market traded", after: (r, b) => (burst(b, { kind: "coins", count: 18 }), chat(PAPER, "Buy! No, sell! No… Whatever, the pool takes its fee either way.")) }));
  });
  return station({
    icon: "🗄️",
    title: "The locker room",
    desc: "Your lockers. Each keeps its LP shut until its date (or for good) and shows the trading fees grown inside, ready to collect.",
    wide: true,
    children: [body, st.chat, lead, h("div.pl-feeLocker-tools", h("label.field", "Top up with", addIn), h("div.stack", h("small.mute", "Hand over, or give a fee share, to:"), handPick))],
    actions: [verb("Wait a week", "Time machine: moves your private chain's clock forward 7 days, so locker dates come closer", () => timeTravel(7 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A week passes", local: true })],
  });
}

// --- rent a locker -------------------------------------------------------------------------
function rent() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "10" : "1000", "aria-label": "LP shares to lock", "data-tip": "How many of your SEND/ETH LP shares to lock (at least 1)" });
  const opts = h("div.stack");
  const drawOpts = () =>
    clear(
      opts,
      h("div.row", TERMS.map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.term === v), "data-tip": v ? `The locker opens after ${l}` : "The locker never opens: the LP stays for good, its fees still flow", onclick: () => ((st.term = v), drawOpts(), quote.redraw()) }, l))),
      h("div.row", [[false, "All fees to me"], [true, "Share the fees"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.split === v), "data-tip": v ? "Up to five payees with fixed shares; here: you and one character" : "Every fee goes to you", onclick: () => ((st.split = v), drawOpts()) }, l))),
      st.split ? h("div.stack", castPicker({ value: st.partner, skip: [0], onPick: (i) => (st.partner = i), label: "Share with" }), h("div.row", [[1000, "10%"], [2000, "20%"], [5000, "50%"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.share === v), "data-tip": `They get ${l} of every collect, you the rest`, onclick: () => ((st.share = v), drawOpts()) }, `${l} to them`)))) : null,
    );
  const quote = live(async (el) => {
    const mine = await lpOf();
    if (!mine.pool) return h("p.dim", "The pool isn't open yet.");
    let lp = 0n;
    try {
      lp = wei(amount, "LP");
    } catch {}
    // until the player types an amount, never offer to lock more LP than they hold
    if (!amount.dataset.typed && mine.lp >= E18 && lp > mine.lp) {
      amount.value = formatUnits(mine.lp, 18);
      lp = mine.lp;
    }
    const [q, cfg] = await Promise.all([lp ? view("FeeLockerViewFacet", "feeLockerQuote", [lp]) : null, view("FeeLockerViewFacet", "feeLockerConfig")]);
    return h(
      "div.pl-feeLocker-quote",
      stat({ label: "Your LP shares", value: lpWords(mine.lp), icon: "💧", tip: "Your SEND/ETH LP shares in the ledger" }),
      stat({ label: "Stands for", value: q ? `${fmtSend(q.sendAmount, 0)} + ${fmtEth(q.ethAmount, 4)}` : "—", icon: "⚖️", tip: "feeLockerQuote: what that LP would withdraw now" }),
      stat({ label: "Principal kept", value: q ? `${(Number(q.principal / 10n ** 14n) / 1e4).toLocaleString("en-US", { maximumFractionDigits: 2 })} √k` : "—", icon: "🔐", kind: "ice", tip: "feeLockerQuote: the liquidity the locker keeps for good, in √(SEND×ETH) units; only growth above it can be collected" }),
      stat({ label: "Shortest dated lock", value: fmtLeft(Number(cfg.minLockDuration)), icon: "⏱️", tip: `feeLockerConfig: at least ${lpWords(cfg.minLockLp)}, dates up to ${Math.round(Number(cfg.maxLockDuration) / (365 * DAY))} years ahead, up to ${cfg.maxPayees} payees` }),
    );
  });
  amount.addEventListener("input", (e) => {
    if (e.isTrusted) amount.dataset.typed = "1";
    quote.redraw();
  });
  drawOpts();
  const bar = live(async (el) => {
    const [mine, ls] = await Promise.all([lpOf(), lockersOf()]);
    const lonely = !ls.length;
    glow(el, lonely && Boolean(mine.pool));
    if (!mine.pool) return null;
    if (mine.lp < E18)
      return h("div.station-actions", verb(`Add ${fmtEth(POUR(), 4)} first`, NET.testnet ? `AmmFacet.ammAddLiquidityEth: ${fmtEth(POUR(), 4)} from your wallet and the matching SEND (your ledger is topped up from your wallet first) into the SEND/ETH pool for LP shares` : "AmmFacet.ammAddLiquidity: deposits 0.1 ETH and the matching SEND into the SEND/ETH pool for LP shares (your ledger is topped up from your wallet first)", () => pour(null, POUR()), { icon: "💧", big: lonely, kind: lonely ? "gold" : "ghost", step: lonely ? "fr-feeLocker" : null, xp: 15, sound: "pour", done: "LP shares minted", after: (r, b) => burst(b, { kind: "sparks", count: 20 }) }));
    return h(
      "div.station-actions",
      verb("Lock it", "feeLockerLock: moves that many of your LP shares into a locker until the date picked (or for good) and records its principal; the fee split is fixed for the locker's life", async () => {
        const lp = wei(amount, "LP to lock");
        const [t, cfg] = await Promise.all([now(), view("FeeLockerViewFacet", "feeLockerConfig")]);
        if (st.term && st.term < Number(cfg.minLockDuration)) throw refuse(`The shortest dated lock is ${fmtLeft(Number(cfg.minLockDuration))} now (the owner sets it): pick a longer term, or forever.`);
        const unlockAt = st.term ? BigInt(t + st.term + (NET.testnet ? 300 : 60)) : 0n; // the testnet's block lands a little after the time read here
        let payees = [];
        let shares = [];
        if (st.split) {
          const other = C.accounts[st.partner];
          if (same(other, me())) throw refuse("Pick someone else to share with.");
          const pair = [[me(), 10000 - st.share], [other, st.share]].sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1));
          payees = pair.map((x) => x[0]);
          shares = pair.map((x) => BigInt(x[1]));
        }
        return sendAs("FeeLockerFacet", "feeLockerLock", [lp, unlockAt, payees, shares], { label: `Lock ${lpWords(lp)} in the fee locker` });
      }, {
        icon: "🔐", big: lonely, kind: lonely ? "gold" : "primary", step: lonely ? "fr-feeLocker" : null, fn: "FeeLockerFacet.feeLockerLock", xp: 40, quest: "stake", sound: "lock", done: "Locked in",
        after: (r, b) => {
          const e = eventOf(r, "FeeLockerLocked");
          flash("rgba(159,224,255,.3)", 340);
          flyTo(b, document.querySelector(".pl-feeLocker-lockers, .pl-feeLocker-none") ?? b, { icon: "💧", count: 8 });
          if (e) floatText(b, `Locker #${e.lockId}`, { kind: "gain", big: true });
          chat(DAVE, e?.unlockAt === 0n ? "Locked for good. The liquidity's staying, and the fees are yours forever." : "Locked. Come back for the fees whenever the market's been busy.");
        },
      }),
      verb(`Pour ${fmtEth(POUR(), 4)} more`, `AmmFacet.ammAddLiquidity${NET.testnet ? "Eth" : ""}: ${fmtEth(POUR(), 4)} and the matching SEND into the pool for more LP shares`, () => pour(null, POUR()), { icon: "💧", kind: "ghost", xp: 10, sound: "pour", done: "LP shares minted" }),
    );
  });
  return station({
    icon: "🔐",
    title: "Rent a locker",
    desc: "Lock LP shares until a date, or for good, and name who gets the fees. The principal is fixed the moment you lock; only growth above it ever comes out early.",
    wide: true,
    children: [h("label.field", "LP shares to lock", amount), presets(amount, [...(NET.testnet ? [["1", "1"], ["10", "10"]] : [["100", "100"], ["1,000", "1000"]]), ["All", async () => formatUnits((await lpOf()).lp, 18)]]), opts, quote, bar],
  });
}

// --- the trading floor: the cast -------------------------------------------------------------
function floor() {
  const body = live(async () => {
    const ls = await lockersOf(C.accounts[DAVE]);
    if (!ls.length) return h("p.dim", "Diamond Dave has no locker yet.");
    return h(
      "div.stack",
      ls.slice(0, 3).map((l) =>
        h(
          "div.pl-feeLocker-row",
          h("span", { "aria-hidden": "true" }, l.forever ? "♾️" : "🔒"),
          h("b", `Dave's #${l.id}`),
          h("small.mute", l.pendingLp > 0n ? `${fmtSend(l.pendingSend, 0)} + ${ethWords(l.pendingEth)} ready for ${l.payees.map(who).join(", ")}` : "no fees grown yet"),
          verb("Collect for him", "feeLockerCollect on Dave's locker: anyone may trigger it, but the fees only ever go to its payees (here: Dave)", () => sendAs("FeeLockerFacet", "feeLockerCollect", [l.id, 0n, 0n], { label: `Collect Dave's locker #${l.id}` }), { icon: "🫴", kind: "ghost", fn: "FeeLockerFacet.feeLockerCollect", xp: 10, sound: "coins", done: "Collected, for Dave", after: () => chat(DAVE, "Much obliged. Not a wei went to you, mind: the fees know where they belong.") }),
        ),
      ),
    );
  });
  return station({
    icon: "📈",
    title: "The trading floor",
    wide: true,
    desc: "Fees only grow when the market trades. The cast trades from their own accounts; Dave locks his LP for good; and anyone may collect anyone's locker, though the fees go only to its payees.",
    children: [body],
    actions: [
      verb("Paper Hands churns", `Paper Hands swaps ${fmtEth(CHURN(E18 / 2n, 0.1), 4)} for SEND and straight back (AmmFacet.ammSwapExactIn from his own account): 0.3% of each trade stays in the pool`, () => churn(PAPER, CHURN(E18 / 2n, 0.1)), { icon: "🧻", kind: "ghost", xp: 10, sound: "swap", done: "The market traded" }),
      verb(`Farmer trades ${fmtEth(CHURN(2n * E18, 0.3), 4)}`, `Farmer Send swaps ${fmtEth(CHURN(2n * E18, 0.3), 4)} for SEND and back, a bigger round trip, more fees`, () => churn(FARMER, CHURN(2n * E18, 0.3)), { icon: "🧑‍🌾", kind: "ghost", xp: 10, sound: "swap", done: "The market traded" }),
      verb("Dave locks LP for good", `Diamond Dave pours ${fmtEth(CHURN(E18 / 5n, 0.1), 4)} of liquidity and calls feeLockerLock with no date: his LP never comes out, his fees always do`, async () => {
        const from = C.accounts[DAVE];
        const r = await pour(DAVE, CHURN(E18 / 5n, 0.1));
        const lp = eventOf(r, "AmmMint")?.liquidity;
        if (!lp) throw refuse("Dave's deposit minted no LP.");
        return sendAs("FeeLockerFacet", "feeLockerLock", [lp, 0n, [], []], { from, label: `${nm(DAVE)} locks LP for good` });
      }, { icon: "💎", kind: "ghost", fn: "FeeLockerFacet.feeLockerLock", xp: 10, sound: "lock", done: "Dave locked for good", after: () => chat(DAVE, "Forever. I don't even own a key.") }),
    ],
  });
}

// --- the ledger board ----------------------------------------------------------------------
function board() {
  const body = live(async () => {
    const mine = await lpOf();
    if (!mine.pool) return h("p.dim", "The pool isn't open yet.");
    const [t, count, growth] = await Promise.all([view("FeeLockerViewFacet", "feeLockerTotals"), view("FeeLockerViewFacet", "feeLockerCount"), view("FeeLockerViewFacet", "feeLockerGrowth")]);
    let latest = null;
    if (count > 0n) {
      const p = await view("FeeLockerViewFacet", "feeLockerGet", [count]);
      const pend = p.open ? await view("FeeLockerViewFacet", "feeLockerPending", [count]) : null;
      latest = h("small.mute", { "data-tip": "feeLockerGet / feeLockerPending of the newest locker" }, `Newest: #${p.id} of ${who(p.owner)}, ${p.open ? (p.forever ? "locked for good" : "dated") : "opened"}${pend ? `; fee growth ${(Number(pend.feeValue / 10n ** 12n) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 4 })} √k above its principal` : ""}.`);
    }
    return h(
      "div.stack",
      h(
        "div.pl-feeLocker-stats",
        stat({ label: "Lockers", value: `${t.openLocks} open / ${count}`, icon: "🗄️", tip: "feeLockerCount and feeLockerTotals.openLocks" }),
        stat({ label: "LP locked", value: lpWords(t.lockedLp), icon: "💧", tip: `feeLockerTotals: ${lpWords(t.foreverLp)} of it for good` }),
        stat({ label: "Fees paid out", value: `${fmtSend(t.collectedSend, 0)}`, unit: `+ ${fmtEth(t.collectedEth, 5)}`, icon: "🧺", kind: "gold", tip: `feeLockerTotals: over ${t.collects} collects` }),
        stat({ label: "Fee-growth index", value: (Number(growth / 10n ** 12n) / 1e6).toFixed(6), icon: "📈", kind: "ice", tip: "feeLockerGrowth: √(SEND reserve × ETH reserve) per LP share. Every swap fee raises it; nothing lowers it." }),
      ),
      latest,
    );
  });
  return station({ icon: "📋", title: "The ledger board", wide: true, desc: "Every locker in the room, what they hold together, and the pool's fee-growth index that the lockers measure fees by.", children: [body] });
}

// --- the owner's desk ---------------------------------------------------------------------
function desk() {
  const info = live(async () => {
    const [cfg, mine] = await Promise.all([view("FeeLockerViewFacet", "feeLockerConfig"), lpOf()]);
    const strayLp = mine.pool ? await view("LedgerFacet", "balanceOf", [cfg.escrow, mine.lpId]) : 0n;
    const t = await view("FeeLockerViewFacet", "feeLockerTotals");
    return h("small.mute", { "data-tip": "feeLockerConfig" }, `Shortest dated lock ${fmtLeft(Number(cfg.minLockDuration))} (default ${fmtLeft(Number(cfg.defaultMinLockDuration))}, at most ${fmtLeft(Number(cfg.maxMinLockDuration))}). The escrow ${who(cfg.escrow)} holds ${lpWords(strayLp)}, ${lpWords(t.lockedLp)} of it locked.`);
  });
  const set = (sec, label) => verb(label, `feeLockerSetMinLockDuration: the shortest dated lock from now on${sec > 365 * DAY ? " (over a year: refused, FeeLockerMinDurationTooLong)" : ""}. Only the diamond's owner may.`, () => sendAs("FeeLockerFacet", "feeLockerSetMinLockDuration", [BigInt(sec)], { label: `Shortest lock: ${label}` }), { icon: "⏱️", kind: "ghost", fn: "FeeLockerFacet.feeLockerSetMinLockDuration", xp: 10, done: "Shortest lock set" });
  const sweep = (which, label) => verb(label, `feeLockerSweepStranded: returns ${which === "lp" ? "LP shares" : which.toUpperCase()} the escrow holds beyond the lockers to you; locked LP is never touched. Only the diamond's owner may.`, async () => {
    const mine = await lpOf();
    const id = which === "lp" ? mine.lpId : which === "eth" ? TOKEN.ETH : TOKEN.SEND;
    return sendAs("FeeLockerFacet", "feeLockerSweepStranded", [id, me()], { label: `Sweep stray ${which.toUpperCase()} from the fee locker` });
  }, { icon: "🧹", kind: "ghost", fn: "FeeLockerFacet.feeLockerSweepStranded", xp: 10, sound: "coins", done: "Strays swept" });
  return station({
    icon: "🧰",
    title: "The janitor's cupboard",
    desc: "The diamond's owner sets the shortest dated lock and returns what washed into the escrow outside any locker. Locked LP is out of reach, even for the owner.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info],
    actions: [
      set(0, "No minimum"),
      set(DAY, "1 day"),
      set(7 * DAY, "7 days"),
      set(400 * DAY, "400 days"),
      verb("Drop a stray LP share", "A plain ledger transfer (LedgerFacet.transfer) of 0.1 LP into the locker escrow: no locker counts it, so the sweep can return it", async () => {
        const mine = await lpOf();
        if (mine.lp < E18 / 10n) throw refuse("You need 0.1 LP shares for that: pour liquidity first.");
        return sendAs("LedgerFacet", "transfer", [(await view("FeeLockerViewFacet", "feeLockerConfig")).escrow, mine.lpId, E18 / 10n], { label: "Drop LP into the fee locker escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "LP washed in" }),
      sweep("lp", "Sweep stray LP"),
      sweep("send", "Sweep stray SEND"),
    ],
  });
}
