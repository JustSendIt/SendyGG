// Lighthouse ladders (lock SEND, earn SEND), NFT pools (Sudoswap-style
// curves for drops, heroes, gear and stake positions), NFT loans between the
// cast, and token cards rendered from the uri module.
import {
  C, CAST, DAY, E18, ETH, KIND, SEND, ZERO,
  actions, amt, bar, card, castName, castPick, chainSelect, chip, chips, choice, clear, collectionName, collections, doBtn,
  dur, empty, ensureEth, ensureSend, ethShortfall, eventOf, fields, fmtCur, fmtEth, fmtSend, h, integer, isMe, kindOf, kv,
  live, makeId, me, moneyStrip, msg, nftName, nftPicker, nftsOf, note, now, num, ownerTools, pct, reactive, resultBox,
  sendAs, sig, sub, subOf, tiles, timeBtn, tokenImg, tryView, view, watch, when, who, KIND_NAME, KIND_EMOJI, decodeJsonUri,
  peekBtn, hasModule, minus, plus, liveKeep, text, redrawOnChange, strayBtn, POOLS_TAKE_STAKE_POSITIONS, fromChain, sendWords,
  NET, castScale, ethText,
} from "./common.js";
import { isSendlingId } from "../../meta/sendlings/data.js";
import { timesOf as x } from "../../helpers.js";

const RUNGS = [7 * DAY, 30 * DAY, 90 * DAY, 182 * DAY, 365 * DAY, 2 * 365 * DAY, 4 * 365 * DAY];
const EXIT = ["Sliding penalty (up to 75%)", "Flat 25% before the lock ends"];

// --- ladders --------------------------------------------------------------------------------------------------
export function ladderPanel(root) {
  const res = resultBox();
  const st = { dur: 90 * DAY };
  const poolF = chainSelect("Ladder", "Which ladder pool", async () => {
    const n = await view("LadderViewFacet", "ladderPoolCount");
    const out = [];
    for (let i = 0n; i < n; i++) {
      const p = await view("LadderViewFacet", "ladderPoolAt", [i]);
      out.push({ value: p.id, label: `Ladder #${p.id} (${Number(p.exitRule) ? "flat 25%" : "sliding"})` });
    }
    return out;
  }, { fallback: 1n });
  const amountF = fromChain(amt("SEND to lock", "1000000", "SEND for a new rung"), async () => ({ tip: `SEND for a new rung: at least ${sendWords((await view("LadderViewFacet", "ladderConfig")).minStake)} per position` }));
  const fundF = amt("SEND for the pot", "10000000", "Anyone may fund a ladder's reward pot");
  const notifyF = amt("Reward for 60 days", "5000000", "Distributor: at most what the pot can cover");

  const preview = reactive(async () => {
    const t = await now();
    const [boost, penalty] = await Promise.all([view("LadderViewFacet", "ladderBoostFor", [BigInt(st.dur)]), view("LadderViewFacet", "ladderPenaltyFor", [poolF.read(), amountF.read(), BigInt(t + st.dur)])]);
    return kv([
      ["Weight", `${x(boost)} → ${sig(num((amountF.read() * boost) / 10000n))} boosted`, "ladderBoostFor: 0.4x at 7 days to 4.0x at 4 years"],
      ["Leaving the moment you lock", `costs ${fmtSend(penalty, 2)}`, "ladderPenaltyFor: the penalty shrinks as the lock runs down (or is a flat 25% on flat ladders); it stays in the pot for those who stay"],
      ["Unlocks", `in ${dur(st.dur)}`, ""],
    ]);
  });
  watch(preview, amountF, poolF);
  const rungEl = h("div.fx-rungs", { role: "group", "aria-label": "Lock length" });
  const drawRungs = () =>
    clear(rungEl, RUNGS.map((s) => h("button.fx-rung", { type: "button", "aria-pressed": String(s === st.dur), "data-tip": `Lock for ${dur(s)}`, onclick: () => { st.dur = s; drawRungs(); preview.now(); } }, h("b", s >= 365 * DAY ? `${s / (365 * DAY)}y` : `${s / DAY}d`), dur(s))));
  drawRungs();

  const pools = live(async () => {
    const [n, t] = await Promise.all([view("LadderViewFacet", "ladderPoolCount"), now()]);
    const out = [];
    for (let i = 0n; i < n; i++) {
      const p = await view("LadderViewFacet", "ladderPoolAt", [i]);
      const [acct, rpt, last] = await Promise.all([view("LadderViewFacet", "ladderAccount", [p.id, me()]), view("LadderViewFacet", "ladderRewardPerToken", [p.id]), view("LadderViewFacet", "ladderLastTimeRewardApplicable", [p.id])]);
      const running = Number(p.periodFinish) > t;
      out.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `🗼 Ladder #${p.id}`), h("div.row", chip(EXIT[Number(p.exitRule)], Number(p.exitRule) ? "gold" : "ice", "How early exits are charged"), running ? chip(`paying until ${when(p.periodFinish, t)}`, "green", "A 60-day reward period is running") : chip("no period running", "", "The distributor starts 60-day periods from the pot"))),
          tiles([
            { k: "Locked", v: fmtSend(p.totalSupply, 0), small: true, tip: `${p.openPositions} open positions; boosted ${sig(num(p.totalBoosted))}` },
            { k: "Pays per day", v: fmtSend(p.rewardRate * 86400n, 0), small: true, tip: "Shared by boosted weight" },
            { k: "Pot", v: fmtSend(p.rewardPot, 0), small: true, tip: `Owed ${fmtSend(p.rewardsOutstanding, 2)}; can still fund ${fmtSend(p.fundableBudget, 0)}` },
            { k: "Yours", v: `${fmtSend(acct.balance, 0)} · earned ${fmtSend(acct.earned, 2)}`, small: true, tip: `Payable now ${fmtSend(acct.payableNow, 2)} (capped by the pot)` },
          ]),
          note(`Distributor ${who(p.distributor)} · funded ${fmtSend(p.totalFunded, 0)} · penalties kept ${fmtSend(p.totalPenalties, 0)} · per-token ${sig(num(rpt))} (ladderRewardPerToken, as of ${when(last, t, { past: true, ready: "now" })}).`),
        ),
      );
    }
    return h("div.fx-list", out);
  });

  const positions = live(async () => {
    const id = poolF.read();
    const [ps, t, ids] = await Promise.all([view("LadderViewFacet", "ladderPositionDetailsOf", [id, me()]), now(), view("LadderViewFacet", "ladderPositionsOf", [id, me()])]);
    if (!ps.length) return empty(`No positions on ladder #${id}.`);
    const out = [];
    for (const p of ps) {
      const [ex, one] = await Promise.all([view("LadderViewFacet", "ladderExitPreview", [p.id]), view("LadderViewFacet", "ladderPosition", [p.id])]);
      const total = Number(p.lockEnd) - Number(p.startedAt);
      out.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `🪜 Position #${p.id}`), ex.matured ? chip("🔓 unlocked", "green") : chip(`unlocks ${when(p.lockEnd, t)}`, "ice", "Honest countdown against chain time")),
          bar(total ? (1 - Number(ex.timeLeft) / total) * 100 : 100, "ice", "How much of the lock has passed"),
          kv([
            ["Locked", `${fmtSend(p.amount, 2)} (weight ${sig(num(one.boosted))})`, "ladderPosition"],
            ["Leave now", ex.matured ? `${fmtSend(ex.principalOut, 2)}, no penalty` : `${fmtSend(ex.principalOut, 2)} back, ${fmtSend(ex.penalty, 2)} penalty`, "ladderExitPreview"],
            ["Rewards with it", fmtSend(ex.rewardsPayable, 2), "Paid at most from the pot; the rest stays owed"],
          ]),
          actions(
            ex.matured
              ? doBtn("🔓 Withdraw", "ladderWithdraw: principal in full plus rewards", () => sendAs("LadderFacet", "ladderWithdraw", [p.id], { label: "Withdraw a ladder position" }), { xp: 30, sound: "cashout", kind: "gold" })
              : doBtn("🏃 Leave early", "ladderEarlyExit: principal minus the penalty, plus rewards", async () => {
                  const r = await sendAs("LadderFacet", "ladderEarlyExit", [p.id], { label: "Leave a ladder early" });
                  const e = eventOf(r, "LadderWithdrawn");
                  res.show("warn", "Left early", `${fmtSend(e.amount, 2)} back; ${fmtSend(e.penalty, 2)} stays in the pot for the others.`);
                  return r;
                }, { xp: 10, kind: "danger" }),
            doBtn("🆘 Emergency", "ladderEmergencyWithdraw: any time, principal minus the same penalty, no reward transfer", () => sendAs("LadderFacet", "ladderEmergencyWithdraw", [p.id], { label: "Emergency ladder exit" }), { xp: 10, kind: "ghost" }),
          ),
        ),
      );
    }
    return h("div.stack", note(`${ids.length} open (ladderPositionsOf), at most 20 per ladder.`), h("div.fx-list", out));
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🗼",
        "Climb the ladder",
        note("LighthouseLadder, ported. Lock SEND for 7 days to 4 years; longer locks weigh more (0.4x to 4.0x) in sharing the pot's 60-day reward periods. Every lock is its own rung. Leaving early pays a penalty into the pot."),
        fields(poolF, amountF),
        rungEl,
        preview.el,
        actions(
          doBtn("🪜 Lock on the ladder", "ladderStake: moves SEND from your ledger into a new position", async () => {
            const r = await sendAs("LadderFacet", "ladderStake", [poolF.read(), amountF.read(), BigInt(st.dur)], { label: "Climb the ladder" });
            const e = eventOf(r, "LadderStaked");
            res.show("win", `Rung #${e.positionId}`, `${fmtSend(e.amount, 0)} locked for ${dur(e.duration)}, weight ${sig(num(e.boosted))}.`);
            return r;
          }, { xp: 40, quest: "stake", sound: "powerup" }),
          doBtn(`${castName(4)} locks 4 years`, `${CAST[4].name()} locks ${fmtSend(castScale(20_000_000n * E18), 0)} for 4 years on this ladder`, async () => {
            const from = C.accounts[4];
            const a = castScale(20_000_000n * E18);
            await ensureSend(a, from);
            return sendAs("LadderFacet", "ladderStake", [poolF.read(), a, BigInt(4 * 365 * DAY)], { from, label: `${CAST[4].name()} climbs the ladder` });
          }, { xp: 10, kind: "ghost", sound: "powerup" }),
        ),
        res.el,
      ),
      card("🏮", "The ladders", pools),
    ),
    h(
      "div.grid.cols-2",
      card("🪜", "Your rungs", positions, actions(timeBtn(DAY), timeBtn(30 * DAY))),
      card(
        "🧺",
        "Rewards and the pot",
        live(async () => {
          const id = poolF.read();
          const [a, e, held, cfg, ever] = await Promise.all([view("LadderViewFacet", "ladderAccount", [id, me()]), view("LadderViewFacet", "ladderEarned", [id, me()]), view("LadderViewFacet", "ladderHeld"), view("LadderViewFacet", "ladderConfig"), view("LadderViewFacet", "ladderPositionCount")]);
          return kv([
            ["Earned on this ladder", fmtSend(e, 4), "ladderEarned"],
            ["Payable now", fmtSend(a.payableNow, 4), "Capped by the pot; the rest stays owed until it is topped up"],
            ["All ladders hold", `${fmtSend(held, 0)} over ${ever} positions ever opened`, "ladderHeld: principal and pots; ladderPositionCount"],
            ["Period length", dur(cfg.rewardsDuration), `Min stake ${fmtSend(cfg.minStake, 0)}; nothing accrues below ${sig(num(cfg.minBoost))} total weight`],
          ]);
        }),
        actions(
          doBtn("🧺 Claim", "ladderGetReward: pays what you have earned on this ladder (at most the pot)", async () => {
            const r = await sendAs("LadderFacet", "ladderGetReward", [poolF.read()], { label: "Claim ladder rewards" });
            const e = eventOf(r, "LadderRewardPaid");
            res.show(e?.stillOwed ? "warn" : "win", "Claimed", `${fmtSend(e?.reward ?? 0n, 4)} paid.${e?.stillOwed ? ` ${fmtSend(e.stillOwed, 4)} is still owed: the pot ran short.` : ""}`);
            return r;
          }, { xp: 25, quest: "claim", sound: "cashout", check: async () => ((await view("LadderViewFacet", "ladderEarned", [poolF.read(), me()])) ? null : "Nothing earned yet: rewards flow while a 60-day period runs.") }),
        ),
        fields(fundF),
        actions(doBtn("🎁 Fund the pot", "ladderFund: anyone adds SEND to the ladder's reward pot", () => sendAs("LadderFacet", "ladderFund", [poolF.read(), fundF.read()], { label: "Fund a ladder" }), { xp: 15, sound: "coin" })),
        live(async () => {
          const p = await view("LadderViewFacet", "ladderPool", [poolF.read()]);
          return isMe(p.distributor) ? note(`You are this ladder's distributor: start a 60-day period of up to ${fmtSend(p.fundableBudget, 0)}.`) : note(`Only ${who(p.distributor)}, the distributor, starts reward periods.`);
        }),
        fields(notifyF),
        actions(doBtn("📣 Start a 60-day period", "ladderNotifyRewardAmount (distributor only): the rate may not exceed what the pot can cover", () => sendAs("LadderFacet", "ladderNotifyRewardAmount", [poolF.read(), notifyF.read()], { label: "Start a ladder period" }), { xp: 20, sound: "powerup", check: async () => {
          const p = await view("LadderViewFacet", "ladderPool", [poolF.read()]);
          if (!isMe(p.distributor)) return `Only ${who(p.distributor)}, the distributor, starts reward periods.`;
          if (notifyF.read() > p.fundableBudget) return `The pot can back at most ${fmtSend(p.fundableBudget, 0)} for a new 60-day period. Fund it first.`;
        } })),
      ),
    ),
    ownerTools("Ladder settings", ...ladderOwner(poolF)),
  );
}

function ladderOwner(poolF) {
  const dist = castPick("Distributor", { def: 0, tip: "Who starts the ladder's reward periods" });
  const rule = choice("Exit rule", [{ value: 0, label: EXIT[0] }, { value: 1, label: EXIT[1] }], "How early exits are charged");
  const to = castPick("Strays to", { def: 0, tip: "Where SEND sent outside the pools goes" });
  return [
    fields(dist, rule),
    actions(
      doBtn("🏗️ Open a ladder", "ladderCreatePool: a new SEND ladder", () => sendAs("LadderFacet", "ladderCreatePool", [dist.read().addr, rule.read()]), { xp: 20 }),
      doBtn("Set distributor", "ladderSetDistributor for the selected ladder", () => sendAs("LadderFacet", "ladderSetDistributor", [poolF.read(), dist.read().addr]), { xp: 10, kind: "ghost" }),
    ),
    fields(to),
    actions(
      strayBtn("🪙 Drop 10,000 SEND in", async () => (await view("LadderViewFacet", "ladderConfig")).escrow, async () => SEND, async () => 10_000n * E18, "10,000 SEND"),
      doBtn("🧹 Sweep strays", "ladderSweepStranded: SEND that reached the escrow outside the pools (never principal or pots)", () => sendAs("LadderFacet", "ladderSweepStranded", [to.read().addr]), { xp: 10, kind: "ghost" }),
    ),
  ];
}

// --- NFT pools ------------------------------------------------------------------------------------------------
const POOL_TYPE = ["Buys NFTs", "Sells NFTs", "Trades both ways"];
const CURVE = ["Linear", "Exponential"];
const QUOTE_STATUS = ["", "the spot price would go too high", "the price would hit zero", "the pool lacks the ETH", "the pool lacks the NFTs"];

function priceSteps(buys, sells, spot) {
  const all = [...buys.map((b) => b.price), ...sells.map((s) => s.price), spot];
  const max = all.reduce((a, v) => (v > a ? v : a), 1n);
  const row = (label, v, cls) => h(`div.fx-step${cls}`, h("span", label), bar((num(v) / num(max)) * 100, cls === ".spot" ? "gold" : cls === ".sell" ? "ice" : ""), h("b", fmtEth(v, 5)));
  return h(
    "div.fx-steps",
    { role: "img", "aria-label": "Prices along the pool's curve" },
    [...buys].reverse().map((b) => row(`buy #${b.n}`, b.price, ".buy")),
    row("spot", spot, ".spot"),
    sells.map((s) => row(`sell #${s.n}`, s.price, ".sell")),
  );
}

export function nftPoolPanel(root) {
  const res = resultBox();
  const st = { sel: null };
  const castF = redrawOnChange(castPick("Who trades", { def: C.accounts.indexOf(me()), tip: "You, or any of the cast from their own account" }));

  const list = live(async () => {
    const n = await view("NftPoolViewFacet", "nftPoolCount");
    if (!n) return empty("No pools yet. Open one below with NFTs or ETH.");
    if (st.sel === null) st.sel = n;
    const out = [];
    for (let i = n - 1n; i >= 0n && out.length < 8; i--) {
      const p = await view("NftPoolViewFacet", "nftPoolAt", [i]);
      out.push(
        h(
          `div.fx-item${p.id === st.sel ? ".sel" : ""}`,
          h("div.row.between", h("h4", `🏊 Pool #${p.id}: ${await collectionName(p.collection)}`), p.id === st.sel ? chip("selected", "green") : h("button.chip.btnlike", { type: "button", "data-tip": "Trade with this pool", onclick: () => { st.sel = p.id; import("../../game.js").then(({ refreshAll }) => refreshAll()); } }, "Open")),
          h("div.row", chip(POOL_TYPE[Number(p.poolType)], "ice"), chip(`${CURVE[Number(p.curve)]} ${Number(p.curve) ? `×${sig(num(p.delta))}` : `+${fmtEth(p.delta, 4)}`}`, "", "How the price moves per item"), chip(`spot ${fmtEth(p.spotPrice, 4)}`, "gold"), p.paused ? chip("paused", "red") : null),
          h("div.dim", `Holds ${p.heldCount} NFTs and ${fmtEth(p.ethBalance, 4)} · owner ${who(p.owner)} · LP fee ${pct(p.feeBps)}, protocol ${pct(p.protocolFeeBps)}`),
        ),
      );
    }
    return h("div.fx-list", out);
  });

  const pick = async () => st.sel ?? (st.sel = (await view("NftPoolViewFacet", "nftPoolCount")) || null);
  const trade = liveKeep(async () => {
    await pick();
    if (!st.sel) return empty("Pick a pool.");
    const id = st.sel;
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    const actor = castF.read();
    const buys = [], sells = [];
    let prev = 0n;
    for (let k = 1n; k <= 4n; k++) {
      const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, k]);
      if (Number(q.status)) break;
      buys.push({ n: k, price: q.total - prev, total: q.total });
      prev = q.total;
    }
    prev = 0n;
    const maxSell = await view("NftPoolViewFacet", "nftPoolMaxSellable", [id]);
    for (let k = 1n; k <= 4n && k <= maxSell; k++) {
      const q = await view("NftPoolViewFacet", "nftPoolSellQuote", [id, k]);
      if (Number(q.status)) break;
      sells.push({ n: k, price: q.total - prev, total: q.total });
      prev = q.total;
    }
    const held = await view("NftPoolViewFacet", "nftPoolHeldIds", [id]);
    const mine = await nftsOf(actor.addr, p.collection, { forPools: true });
    const buyPick = nftPicker([...held], { label: `In the pool (${held.length})`, empty: "The pool holds no NFTs." });
    const sellPick = nftPicker(mine, { label: `${castName(actor.i)}'s ${await collectionName(p.collection)} NFTs a pool takes`, empty: "None that a pool takes in that ledger (heroes go in bare: idle, no gear, no monster stake)." });
    const t = await now();
    const buyBtn = doBtn("🛒 Buy picked", "nftPoolBuy: pays the curve's price plus fees, at most the quote (ETH topped up from the wallet)", async () => {
      const ids = buyPick.read();
      const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, BigInt(ids.length)]);
      const r = await sendAs("NftPoolFacet", "nftPoolBuy", [id, ids, q.total, BigInt((await now()) + 600)], { from: actor.addr, value: await ethShortfall(q.total, actor.addr), label: `${CAST[actor.i].name()} buys from pool #${id}` });
      const e = eventOf(r, "NftPoolBought");
      res.show("win", `${castName(actor.i)} bought ${e.ids.length}`, `Paid ${fmtEth(e.cost, 5)} (LP fee ${fmtEth(e.lpFee, 5)}, protocol ${fmtEth(e.protocolFee, 5)}).`);
      return r;
    }, { xp: 35, quest: "nft-trade", sound: "coin", check: async () => (buyPick.count() ? null : "Tick the NFTs to buy.") });
    const sellBtn = doBtn("💸 Sell picked", "nftPoolSell: the pool pays the curve's price minus fees, at least the quote", async () => {
      const ids = sellPick.read();
      const q = await view("NftPoolViewFacet", "nftPoolSellQuote", [id, BigInt(ids.length)]);
      const r = await sendAs("NftPoolFacet", "nftPoolSell", [id, ids, q.total, BigInt((await now()) + 600)], { from: actor.addr, label: `${CAST[actor.i].name()} sells to pool #${id}` });
      const e = eventOf(r, "NftPoolSold");
      res.show("win", `${castName(actor.i)} sold ${e.ids.length}`, `Got ${fmtEth(e.payout, 5)}.`);
      return r;
    }, { xp: 35, quest: "nft-trade", sound: "cashout", check: async () => (sellPick.count() ? null : "Tick the NFTs to sell.") });
    return h(
      "div.stack",
      h("div.row", chip(`${POOL_TYPE[Number(p.poolType)]}`, "ice"), chip(`withdrawals ${Number(p.withdrawReadyAt) > t ? when(p.withdrawReadyAt, t) : "open"}`, "", "Owner withdrawals lock for 10 minutes after a swap")),
      sub("Prices along the curve"),
      buys.length || sells.length ? priceSteps(buys, sells, p.spotPrice) : note("No trade is possible right now: " + (held.length ? "the pool lacks ETH." : "the pool holds no NFTs and no ETH to buy with.")),
      buys.length ? note(`Buying ${buys.length}: ${fmtEth(buys.at(-1).total, 5)} in all (nftPoolBuyQuote).`) : null,
      sells.length ? note(`Selling ${sells.length}: ${fmtEth(sells.at(-1).total, 5)} in all; the pool can take ${maxSell} more before its price hits zero (nftPoolMaxSellable).`) : null,
      Number(p.poolType) !== 0 ? h("div.stack", buyPick.el, actions(buyBtn)) : null,
      Number(p.poolType) !== 1 ? h("div.stack", sellPick.el, actions(sellBtn)) : null,
    );
  });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card("🏊", "NFT pools", note(`A pool holds NFTs of one collection and/or ETH and quotes along a price curve: every buy moves the price up a step, every sell down a step. Collections: each NFT Gallery drop, every hero, every gear piece${POOLS_TAKE_STAKE_POSITIONS ? ", every stake position" : ""}.`), list, finder()),
      card("🛍️", "Trade", fields(castF), trade, res.el),
    ),
    h("div.grid.cols-2", card("🏗️", "Open a pool", createPool(res, st)), card("🧰", "Your pool", managePool(res, pick))),
    ownerTools("NFT pool settings", ...nftPoolOwner()),
  );
}

function finder() {
  const col = chainSelect("Collection", "Which collection to price", async () => (await collections({ forPools: true })).map((c) => ({ value: c.key, label: c.label })), { emptyText: "No collections yet" });
  const n = integer("Items", "1", "How many");
  const out = reactive(async () => {
    const key = col.read();
    if (!key) return note("Launch a drop to get a collection.");
    const pools = await view("NftPoolViewFacet", "nftPoolsOfCollection", [key]);
    const [b, s] = await Promise.all([view("NftPoolViewFacet", "nftPoolBestBuy", [key, n.read() || 1n, 0n, 50n]), view("NftPoolViewFacet", "nftPoolBestSell", [key, n.read() || 1n, 0n, 50n])]);
    return kv([
      ["Pools for it", String(pools.length), "nftPoolsOfCollection"],
      ["Cheapest buy", b.poolId ? `pool #${b.poolId}: ${fmtEth(b.cost, 5)}` : "none can sell", "nftPoolBestBuy"],
      ["Best sell", s.poolId ? `pool #${s.poolId}: ${fmtEth(s.payout, 5)}` : "none can buy", "nftPoolBestSell"],
    ]);
  });
  watch(out, col, n);
  return h("details", h("summary", { "data-tip": "Find the best pool for a collection" }, "🔎 Best price finder"), h("div.stack", { style: { marginTop: "0.5rem" } }, fields(col, n), out.el));
}

function createPool(res, st) {
  const col = chainSelect("Collection", "Which collection the pool trades", async () => (await collections({ forPools: true })).map((c) => ({ value: c.key, label: c.label })), { emptyText: "No collections yet: launch a drop" });
  const type = choice("Pool type", POOL_TYPE.map((l, i) => ({ value: i, label: l })), "Buys NFTs (holds ETH), sells NFTs (holds NFTs), or both with an LP fee");
  const curve = choice("Curve", [{ value: 0, label: "Linear: + delta ETH per item" }, { value: 1, label: "Exponential: × delta per item" }], "How the price moves");
  const spot = amt("Spot price (ETH)", ethText(0.01), "The first item's price");
  const delta = amt("Delta", ethText(0.002), "Linear: ETH per step (≤ 10). Exponential: a multiplier above 1 and at most 2, e.g. 1.1");
  const fee = integer("LP fee (bps, trade pools)", "300", "Trade pools only, at most 9,000");
  const eth = amt("ETH to deposit", NET.testnet ? "0" : "0.1", "At least 0.05 ETH or one NFT to open");
  const pickBox = h("div");
  let pick = null;
  const drawPick = async () => {
    const key = col.read();
    const mine = key ? await nftsOf(me(), key, { forPools: true }) : [];
    pick = nftPicker(mine, { label: "Your NFTs to deposit", empty: "None of yours in this collection." });
    clear(pickBox, pick.el);
  };
  col.sel.addEventListener("change", drawPick);
  return h(
    "div.stack",
    note("Pick a collection, a curve and a starting price; deposit NFTs to sell and/or ETH to buy with. The protocol fee is fixed at opening."),
    fields(col, type, curve, spot, delta, fee, eth),
    pickBox,
    actions(
      doBtn("🏗️ Open the pool", "nftPoolCreate: you own the pool and its deposits; opening costs 0.006 ETH to the treasury on top of them (nftPoolOpeningFee)", async () => {
        const ids = pick?.read() ?? [];
        const t = Number(type.read());
        const openingFee = BigInt((await tryView("NftPoolViewFacet", "nftPoolOpeningFee")) ?? 0n); // to the treasury, on top of the deposit
        const r = await sendAs("NftPoolFacet", "nftPoolCreate", [[col.read(), t, curve.read(), spot.read(), delta.read(), t === 2 ? fee.read() : 0n], ids, eth.read()], { value: await ethShortfall(eth.read() + openingFee), label: "Open an NFT pool" });
        const e = eventOf(r, "NftPoolCreated");
        st.sel = e.poolId;
        res.show("win", `Pool #${e.poolId} is open`, `${ids.length} NFTs and ${fmtEth(eth.read(), 4)} in; protocol fee ${pct(e.protocolFeeBps)}.`);
        return r;
      }, { xp: 40, quest: "nft-trade", sound: "launch", check: async () => (col.read() ? null : "Pick a collection.") }),
    ),
  );
}

function managePool(res, sel) {
  const ethF = amt("ETH", ethText(0.05), "ETH to add or take out");
  const param = choice("Change", [{ value: 0, label: "Spot price (ETH)" }, { value: 1, label: "Delta" }, { value: 2, label: "LP fee (bps)" }], "Which parameter to reprice (24 h timelock)");
  const val = text("New value", ethText(0.02), "For spot/delta in ETH (or the multiplier); for the fee in bps");
  const newOwner = castPick("New owner", { skip: [C.accounts.indexOf(me())], tip: "Hand the pool over (48 h timelock)" });
  const readVal = () => {
    const v = val.read();
    return Number(param.read()) === 2 ? BigInt(Math.floor(Number(v) || 0)) : BigInt(Math.round((Number(v) || 0) * 1e6)) * 10n ** 12n;
  };
  return liveKeep(async () => {
    const id = await sel();
    if (!id) return empty("Open or pick a pool.");
    const [p, pend, t, mine, prior] = await Promise.all([view("NftPoolViewFacet", "nftPoolGet", [id]), view("NftPoolViewFacet", "nftPoolPending", [id]), now(), view("NftPoolViewFacet", "nftPoolsOf", [me()]), view("NftPoolViewFacet", "nftPoolPriorOwnerOwed", [id, me()])]);
    const created = await view("NftPoolViewFacet", "nftPoolCreatedBy", [me(), p.collection]);
    const head = note(`You own ${mine.length} pool${mine.length === 1 ? "" : "s"} (nftPoolsOf) and opened ${created} for this collection (nftPoolCreatedBy, at most 20).`);
    if (isMe(pend.pendingOwner)) {
      return h("div.stack", head, msg("warn", `Pool #${id} is being handed to you`, `You can take it ${when(pend.ownerExecuteAfter, t)}.`), actions(doBtn("🤝 Accept the pool", "nftPoolAcceptOwner: after the 48 h timelock", () => sendAs("NftPoolManageFacet", "nftPoolAcceptOwner", [id]), { xp: 20 })));
    }
    if (!isMe(p.owner)) {
      return h("div.stack", head, note(`Pool #${id} belongs to ${who(p.owner)}.`), prior ? actions(doBtn("💰 Claim my old LP fees", "nftPoolClaimPriorOwnerFees: fees set aside for you when you handed the pool over", () => sendAs("NftPoolManageFacet", "nftPoolClaimPriorOwnerFees", [id]), { xp: 15, sound: "cashout" })) : null);
    }
    const held = await view("NftPoolViewFacet", "nftPoolHeldIds", [id]);
    const outPick = nftPicker([...held], { label: "NFTs to take out", empty: "The pool holds none." });
    const key = p.collection;
    const inPick = nftPicker(await nftsOf(me(), key, { forPools: true }), { label: "NFTs to add", empty: "You hold none of this collection that a pool takes." });
    const pendRows = [0, 1, 2].filter((k) => pend.executeAfter[k] > 0n).map((k) => [`Queued ${["spot", "delta", "fee"][k]}`, `${k === 2 ? pct(pend.value[k]) : sig(num(pend.value[k]))}, executable ${when(pend.executeAfter[k], t)}`, "nftPoolPending"]);
    return h(
      "div.stack",
      head,
      kv([["LP fees waiting", fmtEth(p.lpFees, 6), "Yours to claim as owner"], ["ETH in the pool", fmtEth(p.ethBalance, 5), ""], ...pendRows, pend.pendingOwner !== ZERO ? ["Hand-over", `to ${who(pend.pendingOwner)}, ${when(pend.ownerExecuteAfter, t)}`, ""] : null]),
      fields(ethF),
      inPick.el,
      actions(doBtn("➕ Add", "nftPoolAddLiquidity: deposits the ticked NFTs and the ETH", async () => sendAs("NftPoolFacet", "nftPoolAddLiquidity", [id, inPick.read(), ethF.read()], { value: await ethShortfall(ethF.read()), label: "Add to an NFT pool" }), { xp: 20, sound: "coin" })),
      outPick.el,
      actions(
        doBtn("➖ Take out", "nftPoolRemoveLiquidity: the ticked NFTs and the ETH back (locked 10 min after a swap)", () => sendAs("NftPoolFacet", "nftPoolRemoveLiquidity", [id, outPick.read(), ethF.read()], { label: "Take from an NFT pool" }), { xp: 15, kind: "ghost" }),
        doBtn("💰 Claim LP fees", "nftPoolClaimLpFees", () => sendAs("NftPoolManageFacet", "nftPoolClaimLpFees", [id], { label: "Claim pool LP fees" }), { xp: 15, sound: "cashout" }),
        doBtn(p.paused ? "▶️ Resume" : "⏸ Pause", "nftPoolSetPoolPaused: halts or resumes this pool's swaps at once", () => sendAs("NftPoolManageFacet", "nftPoolSetPoolPaused", [id, !p.paused]), { xp: 10, kind: "ghost" }),
      ),
      sub("Reprice (24 h timelock)"),
      fields(param, val),
      actions(
        doBtn("📝 Propose", "nftPoolPropose: queues the change", () => sendAs("NftPoolManageFacet", "nftPoolPropose", [id, param.read(), readVal()]), { xp: 10, kind: "ghost" }),
        doBtn("✅ Execute", "nftPoolExecute: after 24 h", () => sendAs("NftPoolManageFacet", "nftPoolExecute", [id, param.read()]), { xp: 15, kind: "ghost" }),
        doBtn("✖ Cancel", "nftPoolCancel", () => sendAs("NftPoolManageFacet", "nftPoolCancel", [id, param.read()]), { xp: 10, kind: "ghost" }),
        timeBtn(DAY),
      ),
      sub("Hand over (48 h timelock)"),
      fields(newOwner),
      actions(
        doBtn("🤝 Propose new owner", "nftPoolProposeOwner", () => sendAs("NftPoolManageFacet", "nftPoolProposeOwner", [id, newOwner.read().addr]), { xp: 10, kind: "ghost" }),
        doBtn("✖ Cancel hand-over", "nftPoolCancelOwner", () => sendAs("NftPoolManageFacet", "nftPoolCancelOwner", [id]), { xp: 10, kind: "ghost" }),
        doBtn(`${castName(1)} accepts`, `${CAST[1].name()} accepts a pool handed to them (nftPoolAcceptOwner, sent by ${CAST[1].name()})`, () => sendAs("NftPoolManageFacet", "nftPoolAcceptOwner", [id], { from: C.accounts[1], label: `${CAST[1].name()} accepts a pool` }), { xp: 10, kind: "ghost" }),
      ),
    );
  });
}

function nftPoolOwner() {
  const bps = integer("Protocol fee (bps)", "25", "At most 1,000; for pools opened from now on");
  const idF = text("Stray token id", "", "A ledger id that reached the escrow outside a pool", "e.g. 0x06…");
  return [
    live(async () => {
      const [c, held] = await Promise.all([view("NftPoolViewFacet", "nftPoolConfig"), view("NftPoolViewFacet", "nftPoolEthHeld")]);
      return kv([
        ["Protocol fee", pct(c.protocolFeeBps), `At most ${pct(c.maxProtocolFeeBps)}`],
        ["ETH in pools", fmtEth(held, 5), "nftPoolEthHeld"],
        ["Timelocks", `reprice ${dur(c.parameterTimelock)}, owner ${dur(c.ownerTimelock)}, withdraw cooldown ${dur(c.withdrawCooldown)}`, ""],
      ]);
    }),
    fields(bps, idF),
    live(async () => {
      const mine = await nftsOf(me());
      return mine.length ? h("p.dim.fx-break", `Your NFT ids, for trying a sweep: ${mine.slice(0, 4).map((i) => `0x${i.toString(16)}`).join(", ")}`) : null;
    }),
    actions(
      strayBtn("🪙 Drop that NFT in", async () => (await view("NftPoolViewFacet", "nftPoolConfig")).escrow, async () => BigInt(idF.read() || "0"), async () => 1n, "the NFT above"),
      doBtn("Set protocol fee", "nftPoolSetProtocolFee", () => sendAs("NftPoolManageFacet", "nftPoolSetProtocolFee", [bps.read()]), { xp: 10, kind: "ghost" }),
      doBtn("🧹 Sweep stray", "nftPoolSweepStranded: returns an id that reached the escrow outside a pool (never a pool's)", async () => {
        const id = BigInt(idF.read() || "0");
        const col = await view("NftPoolViewFacet", "nftPoolCollectionOf", [id]);
        return sendAs("NftPoolManageFacet", "nftPoolSweepStranded", [id, me()], { label: `Sweep a stray (collection key ${col ? "0x" + col.toString(16).slice(0, 6) + "…" : "none"})` });
      }, { xp: 10, kind: "ghost", check: async () => {
        if (!/^(0x[0-9a-fA-F]+|\d+)$/.test(idF.read())) return "Type a token id (decimal or 0x hex).";
        const pool = await view("NftPoolViewFacet", "nftPoolOfToken", [BigInt(idF.read())]);
        return pool ? `That token sits in pool #${pool}: pool NFTs are never swept.` : null;
      } }),
    ),
  ];
}

// --- NFT loans -------------------------------------------------------------------------------------------------
const LOAN_STATUS = ["", "Active", "Repaid", "Defaulted"];
/**
 * A Sendling offer's pin, in words (#8 of the f4d8199 check): read from nftLoanOfferPin, never from the offer struct
 * (it has no pin), and only for a Sendling offer; "" for anything else or a world whose NFT loan facet has no pins.
 */
async function sendlingPin(offerId, collection) {
  if (!isSendlingId(collection)) return "";
  try {
    const [pin, minFuel] = await view("NftLoanFacet", "nftLoanOfferPin", [offerId]);
    return BigInt(pin) ? ` · pinned: travel hash ${String(pin).slice(0, 10)}…, Fuel at least ${fmtSend(minFuel, 0)}` : "";
  } catch {
    return "";
  }
}

export function nftLoanPanel(root) {
  const res = resultBox();
  const actorF = redrawOnChange(castPick("Who acts", { def: C.accounts.indexOf(me()), tip: "You, or any of the cast from their own account" }));
  const col = chainSelect("Collateral", "Which collection the loan accepts (whitelisted only)", async () => {
    // outputs (keys, whitelisted): read by position, as ethers' Result.keys is the array method
    const r = await view("NftLoanViewFacet", "nftLoanCollections");
    const out = [];
    // a Sendling offer names one Sendling and pins what travels with it (#40): the Valley Bank's vault makes those
    for (const [k, key] of [...r[0]].entries()) if (r[1][k] && !isSendlingId(key)) out.push({ value: key, label: await collectionName(key) });
    return out;
  }, { emptyText: "None whitelisted" });
  const principal = amt("Lend (ETH)", NET.testnet ? ethText(1) : "0.2", "0.001 to 1,000 ETH, escrowed now");
  const apr = integer("APR (bps)", "1500", "Yearly interest in basis points: 1,500 = 15%");
  const days = integer("Length (days)", "14", "1 to 365 days");
  const expiry = integer("Offer open (days)", "7", "1 hour to 90 days");

  const offers = liveKeep(async () => {
    const [n, t] = await Promise.all([view("NftLoanViewFacet", "nftLoanOfferCount"), now()]);
    const a = actorF.read();
    const out = [];
    for (let k = n - 1n; k >= 0n && out.length < 8; k--) {
      const o = await view("NftLoanViewFacet", "nftLoanOfferAt", [k]);
      const i = o.id ?? k + 1n; // the struct carries its id; nftLoanOfferAt takes an index
      if (!o.active) continue;
      const mine = await nftsOf(a.addr, o.collection);
      const usable = o.tokenId ? mine.filter((id) => id === o.tokenId) : mine;
      const sel = h("select", { "aria-label": "NFT to pledge", "data-tip": "Which of the borrower's NFTs to pledge" }, usable.length ? await Promise.all(usable.map(async (id) => h("option", { value: String(id) }, await nftName(id)))) : h("option", { value: "" }, "none to pledge"));
      out.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `💸 Offer #${i}: ${fmtEth(o.principal, 4)} from ${who(o.lender)}`), chip(`${pct(o.aprBps)} APR · ${dur(o.duration)}`, "gold")),
          h("div.dim", `Against ${o.tokenId ? await nftName(o.tokenId) : `any of ${await collectionName(o.collection)}`} · offer closes ${when(o.expiry, t)} · interest on the full term ${fmtEth(await view("NftLoanViewFacet", "nftLoanInterest", [o.principal, o.aprBps, o.duration]), 6)}${await sendlingPin(i, o.collection)}`),
          h(
            "div.row",
            h("label.field", { style: { flex: "1 1 180px" } }, "Pledge", sel),
            doBtn("🤝 Borrow", "nftLoanAccept: the chosen character pledges the NFT and receives the ETH", async () => {
              const r = await sendAs("NftLoanFacet", "nftLoanAccept", [i, BigInt(sel.value)], { from: a.addr, label: `${CAST[a.i].name()} borrows against an NFT` });
              const e = eventOf(r, "NftLoanAccepted");
              res.show("win", `Loan #${e.loanId}`, `${castName(a.i)} got ${fmtEth(e.principal, 4)}; repay by ${when(e.deadline, await now())}.`);
              return r;
            }, { xp: 35, quest: "nft-trade", sound: "coin", check: async () => (sel.value ? null : `${CAST[a.i].name()} holds no NFT this offer accepts.`) }),
            isMe(o.lender) ? doBtn("✖ Withdraw offer", "nftLoanCancelOffer: refunds the whole deposit", () => sendAs("NftLoanFacet", "nftLoanCancelOffer", [i], { label: "Withdraw a loan offer" }), { xp: 10, kind: "ghost" }) : null,
          ),
        ),
      );
    }
    return out.length ? h("div.fx-list", out) : empty("No open offers. Make one, or have the cast make one.");
  });

  const loans = live(async () => {
    const [n, t] = await Promise.all([view("NftLoanViewFacet", "nftLoanCount"), now()]);
    const out = [];
    for (let k = n - 1n; k >= 0n && out.length < 8; k--) {
      const l = await view("NftLoanViewFacet", "nftLoanAt", [k]);
      const i = l.id ?? k + 1n; // the struct carries its id; nftLoanAt takes an index
      const st = Number(l.status);
      const due = st === 1 ? await view("NftLoanViewFacet", "nftLoanDue", [i]) : null;
      const btns = [];
      if (st === 1) {
        // another player's loan on the shared testnet is theirs to settle: the game sends only for you and the cast
        const canSign = (a) => C.accounts.some((x) => x.toLowerCase() === String(a).toLowerCase());
        btns.push(
          !canSign(l.borrower) ? note(`Only ${who(l.borrower)}, the borrower, can repay it.`) : doBtn("💵 Repay", `nftLoanRepay, sent by ${who(l.borrower)} (the borrower): principal plus interest; the NFT comes back`, async () => {
            const d = await view("NftLoanViewFacet", "nftLoanDue", [i]);
            const pay = plus(d.total, 50n);
            const r = await sendAs("NftLoanFacet", "nftLoanRepay", [i], { from: l.borrower, value: await ethShortfall(pay, l.borrower), label: `Repay loan #${i}` });
            const e = eventOf(r, "NftLoanRepaid");
            res.show("win", "Repaid", `${who(l.borrower)} paid ${fmtEth(e.principal + e.interest, 6)} (interest ${fmtEth(e.interest, 6)}, protocol ${fmtEth(e.protocolFee, 6)}). The NFT is back.`);
            return r;
          }, { xp: 30, sound: "cashout" }),
          !canSign(l.lender) ? note(`Only ${who(l.lender)}, the lender, can claim it once it defaults.`) : doBtn("⚖️ Claim default", `nftLoanClaimDefault, sent by ${who(l.lender)} (the lender): after the deadline plus 1 hour, the NFT is theirs`, async () => {
            const r = await sendAs("NftLoanFacet", "nftLoanClaimDefault", [i], { from: l.lender, label: `Claim default on loan #${i}` });
            res.show("warn", "Defaulted", `${who(l.lender)} took the NFT.`);
            return r;
          }, { xp: 20, kind: "ghost", check: async () => ((await view("NftLoanViewFacet", "nftLoanDue", [i])).defaulted ? null : "Not in default yet: the borrower can repay until the deadline plus 1 hour.") }),
        );
      }
      out.push(
        h(
          "div.fx-item",
          h("div.row.between", h("h4", `🏦 Loan #${i}: ${await nftName(l.tokenId)}`), chip(LOAN_STATUS[st], st === 1 ? "gold" : st === 2 ? "green" : "red")),
          h("div.row", h("div", { style: { width: "92px" } }, tokenImg(l.tokenId)), h("div.stack", { style: { flex: "1 1 200px" } },
            kv([
              ["Borrower → lender", `${who(l.borrower)} → ${who(l.lender)}`, ""],
              ["Principal", `${fmtEth(l.principal, 4)} at ${pct(l.aprBps)} APR`, ""],
              due ? ["Owed now", `${fmtEth(due.total, 6)} (interest ${fmtEth(due.interest, 6)})`, "nftLoanDue"] : ["Interest paid", fmtEth(l.interestPaid, 6), ""],
              due ? ["Repay by", due.defaulted ? "too late: in default" : when(due.repayBy, t), "Deadline plus a 1-hour grace"] : ["Closed", when(l.closedAt, t, { past: true }), ""],
            ]),
          )),
          btns.length ? actions(...btns) : null,
        ),
      );
    }
    return out.length ? h("div.fx-list", out) : empty("No loans yet.");
  });

  const offerAs = async (from, label) =>
    sendAs("NftLoanFacet", "nftLoanCreateOffer", [col.read(), 0n, principal.read(), apr.read(), days.read() * BigInt(DAY), BigInt((await now()) + Number(expiry.read()) * DAY)], { from, value: await ethShortfall(principal.read(), from), label });

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🏦",
        "Lend ETH against NFTs",
        note("A lender escrows ETH in an offer for any NFT of a collection; a holder pledges one and gets the ETH at once. Repay principal plus interest before the deadline (plus 1 hour), or the lender keeps the NFT."),
        fields(col, principal, apr, days, expiry),
        actions(
          doBtn("💸 Make an offer", "nftLoanCreateOffer: escrows the ETH (any token of the collection)", async () => {
            const r = await offerAs(me(), "Make a loan offer");
            res.show("win", `Offer #${eventOf(r, "NftLoanOfferCreated").offerId} is up`, `${fmtEth(principal.read(), 4)} for anyone with ${await collectionName(col.read())}.`);
            return r;
          }, { xp: 30, sound: "coin", check: async () => (col.read() ? null : "No collection is whitelisted yet: the owner whitelists drops below.") }),
          doBtn(`${castName(4)} offers`, `${CAST[4].name()} makes the same offer from his own ETH`, async () => {
            await ensureEth(principal.read(), C.accounts[4]);
            return offerAs(C.accounts[4], `${CAST[4].name()} offers a loan`);
          }, { xp: 10, kind: "ghost", sound: "coin", check: async () => (col.read() ? null : "No collection is whitelisted yet.") }),
        ),
        res.el,
      ),
      card("📋", "Open offers", fields(actorF), note("Borrowing sends from the character chosen here."), offers),
    ),
    h(
      "div.grid.cols-2",
      card("📒", "Loans", loans, actions(timeBtn(DAY), timeBtn(14 * DAY))),
      card(
        "🔍",
        "Your book",
        live(async () => {
          const [c, offersOf, open, asB, asL] = await Promise.all([view("NftLoanViewFacet", "nftLoanConfig"), view("NftLoanViewFacet", "nftLoanOffersOf", [me()]), view("NftLoanViewFacet", "nftLoanOpenOffersOf", [me()]), view("NftLoanViewFacet", "nftLoansOfBorrower", [me()]), view("NftLoanViewFacet", "nftLoansOfLender", [me()])]);
          const first = offersOf.length ? await view("NftLoanViewFacet", "nftLoanOffer", [offersOf[0]]) : null;
          const lastLoan = asB.length ? await view("NftLoanViewFacet", "nftLoanGet", [asB[asB.length - 1]]) : null;
          return kv([
            ["Your offers", `${offersOf.length} made, ${open} open (max ${c.maxOffersPerLender})`, "nftLoanOffersOf / nftLoanOpenOffersOf"],
            ["Your loans", `${asB.length} as borrower, ${asL.length} as lender`, "nftLoansOfBorrower / nftLoansOfLender"],
            first ? ["First offer", `${fmtEth(first.principal, 4)}, origination fee ${fmtEth(first.originationFee, 6)}`, "nftLoanOffer"] : null,
            lastLoan ? ["Latest loan of yours", `${await nftName(lastLoan.tokenId)}: ${LOAN_STATUS[Number(lastLoan.status)]}, loan for that token now #${await view("NftLoanViewFacet", "nftLoanOfToken", [lastLoan.tokenId])}`, "nftLoanGet / nftLoanOfToken"] : null,
            ["Fees", `protocol ${pct(c.protocolFeeBps)} of interest, origination ${pct(c.originationFeeBps)}, min APR ${pct(c.minAprBps)}`, "nftLoanConfig"],
            ["ETH in escrow", fmtEth(c.ethHeld, 4), `${c.openOffers} open offers`],
          ]);
        }),
      ),
    ),
    ownerTools("Loan settings", ...nftLoanOwner()),
  );
}

function nftLoanOwner() {
  const col = chainSelect("Collection", "Which collection to allow or forbid", async () => (await collections()).map((c) => ({ value: c.key, label: c.label })), { emptyText: "No collections yet" });
  const fee = integer("Protocol fee (bps)", "500", "Share of interest, at most 1,000");
  const orig = integer("Origination fee (bps)", "0", "Of the deposit, at most 200");
  const minApr = integer("Minimum APR (bps)", "0", "At most 1,000");
  const stray = text("Stray token id", "", "An id that reached the escrow outside a loan", "decimal or 0x hex");
  return [
    fields(col),
    live(async () => {
      const key = col.read();
      if (!key) return note("Launch a drop first.");
      const [w, active] = await Promise.all([view("NftLoanViewFacet", "nftLoanIsWhitelisted", [key]), view("NftLoanViewFacet", "nftLoanActiveLoansOf", [key])]);
      return note(`${await collectionName(key)} is ${w ? "whitelisted" : "not whitelisted"}; ${active} active loans (nftLoanIsWhitelisted / nftLoanActiveLoansOf).`);
    }),
    actions(
      doBtn("✅ Whitelist", "nftLoanSetCollection(true): new offers may name it", () => sendAs("NftLoanAdminFacet", "nftLoanSetCollection", [col.read(), true]), { xp: 15 }),
      doBtn("⛔ Remove", "nftLoanSetCollection(false): refused while it has active loans", () => sendAs("NftLoanAdminFacet", "nftLoanSetCollection", [col.read(), false]), { xp: 10, kind: "ghost" }),
    ),
    fields(fee, orig, minApr),
    actions(
      doBtn("Set protocol fee", "nftLoanSetProtocolFee", () => sendAs("NftLoanAdminFacet", "nftLoanSetProtocolFee", [fee.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set origination fee", "nftLoanSetOriginationFee", () => sendAs("NftLoanAdminFacet", "nftLoanSetOriginationFee", [orig.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set minimum APR", "nftLoanSetMinApr", () => sendAs("NftLoanAdminFacet", "nftLoanSetMinApr", [minApr.read()]), { xp: 10, kind: "ghost" }),
    ),
    fields(stray),
    actions(strayBtn("🪙 Drop that NFT in", async () => (await view("NftLoanViewFacet", "nftLoanConfig")).escrow, async () => BigInt(stray.read() || "0"), async () => 1n, "the NFT above"), doBtn("🧹 Sweep stray", "nftLoanSweepStranded: never collateral or offer ETH", () => sendAs("NftLoanAdminFacet", "nftLoanSweepStranded", [BigInt(stray.read()), me()]), { xp: 10, kind: "ghost", check: async () => (/^(0x[0-9a-fA-F]+|\d+)$/.test(stray.read()) ? null : "Type a token id (decimal or 0x hex).") })),
  ];
}

// --- token cards ----------------------------------------------------------------------------------------------
export function uriPanel(root) {
  const st = { sel: SEND };
  const kindF = choice("Kind", [{ value: 0, label: "Currency (1 ETH, 2 SEND)" }, { value: KIND.LP, label: "LP share" }, { value: KIND.STAKE, label: "Stake position" }, { value: KIND.HERO, label: "Hero" }, { value: KIND.GEAR, label: "Gear" }, { value: KIND.DROP, label: "Drop NFT (collection << 64 | serial)" }, { value: KIND.TREASURE, label: "Treasure" }], "The top byte of a ledger id");
  const subF = text("Sub-id", "2", "The rest of the id (for drops: collection × 2^64 + serial)");
  const res = resultBox();

  const binder = live(async () => {
    const ids = [ETH, SEND];
    const pools = await tryView("AmmViewFacet", "ammPositionsOf", [me()], []);
    for (const p of pools ?? []) ids.push(p.lpTokenId);
    ids.push(...(await nftsOf(me()))); // drops, stake positions, heroes
    return h(
      "div.fx-binder",
      await Promise.all(
        ids.slice(0, 24).map(async (id) => {
          const k = kindOf(id);
          const label = id === ETH ? "ETH" : id === SEND ? "$SEND" : k === KIND.DROP ? await nftName(id) : `${KIND_NAME[k] ?? "Token"} #${subOf(id)}`;
          return h(`button.fx-nft${id === st.sel ? ".sel" : ""}`, { type: "button", "data-tip": `Look at ${label}'s card`, onclick: () => { st.sel = id; import("../../game.js").then(({ refreshAll }) => refreshAll()); } }, tokenImgU(id), h("div.name", `${KIND_EMOJI[k] ?? "🪙"} ${label}`));
        }),
      ),
    );
  });

  const detail = live(async () => {
    const id = st.sel;
    let cardv, json, uri;
    try {
      [cardv, json, uri] = await Promise.all([view("UriCardFacet", "uriCardOf", [id]), view("UriFacet", "uriJsonOf", [id]), view("UriFacet", "uriOf", [id])]);
    } catch (e) {
      return msg("warn", "No card for that id yet", `${e?.decoded?.text ?? e.message}. A card exists once the ledger has minted the id: deposit SEND, add liquidity, lock SEND or mint a drop, then pick it in the binder.`);
    }
    let attrs = [];
    try {
      attrs = JSON.parse(json).attributes ?? [];
    } catch {}
    const decoded = decodeJsonUri(uri);
    return h(
      "div.fx-cardview",
      h("div", tokenImgU(id)),
      h(
        "div.stack",
        h("div.kicker", cardv.kicker),
        h("h3.display", { style: { color: cardv.accent } }, cardv.title),
        h("p.dim", cardv.description),
        h("div.fx-attrs", [...cardv.rows].map((r) => h("div.fx-attr", h("div.k", r.label), h("div.v", r.value)))),
        note(`uriJsonOf: ${attrs.length} OpenSea-style attributes. uriOf: a ${uri.length.toLocaleString("en-US")}-character data URI${decoded ? `, decoding to "${decoded.name}"` : ""}.`),
        h("details", h("summary", { "data-tip": "The raw JSON the chain returns" }, "Raw JSON"), h("pre.fx-raw", json.length > 1500 ? json.slice(0, 1500) + "…" : json)),
      ),
    );
  });

  root.append(
    card("🃏", "Your card binder", note("One renderer for every ledger id: each card below is an SVG drawn by the diamond itself (uriSvgOf), from on-chain data only."), binder),
    card("🔎", "Card", detail),
    card(
      "🧭",
      "Look up any id",
      fields(kindF, subF),
      actions(
        peekBtn("🔎 Show its card", "Reads the card of that ledger id; an id never minted is refused (UriNoSuchToken)", async () => {
          const k = Number(kindF.read());
          const id = k === 0 ? BigInt(subF.read() || "0") : makeId(k, BigInt(subF.read() || "0"));
          await view("UriCardFacet", "uriCardOf", [id]);
          st.sel = id;
          (await import("../../game.js")).refreshAll();
          res.show("win", "Found", `Showing ledger id 0x${id.toString(16)} above.`);
        }, res),
      ),
      res.el,
    ),
  );
}
/** Token card straight from UriFacet.uriSvgOf (the binder shows the uri module's own art). */
function tokenImgU(id) {
  const img = h("img.fx-nftimg", { alt: "Token card", decoding: "async" });
  view("UriFacet", "uriSvgOf", [BigInt(id)])
    .then((svg) => (img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`))
    .catch(() => img.replaceWith(h("div.fx-nftph", "🃏")));
  return img;
}
