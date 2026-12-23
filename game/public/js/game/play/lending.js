// The Credit Union: two pools at one counter. Lenders put ETH or SEND in the
// vault for a share of the interest; borrowers post the other currency and
// borrow at the oracle's 30-minute average price. Every loan has a health
// meter: below 1.00 anyone may repay part of it and take the collateral, plus
// a bonus. Rugger is always first in line. Diamond Dave runs the counter.
//   The teller window    your loan: post collateral, borrow, repay, take it back
//   The vault            lend to a pool and watch the interest come in
//   The price board      the oracle's average against spot; feed it, ring the interest bell
//   The collections desk every loan's health; Paper Hands borrows, Rugger crashes SEND and liquidates
//   Owner's desk         risk, rates, caps, reserves, strays (owner only)
import { C, NET, ethAmount, fmtAmount, formatUnits, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view, walletSend } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, fmtSend, isOwner, live, pct, refuse, span } from "../../screens/kit.js";
import { E18, ensureEth, ensureSend, ethShortfall, hasModule, now, tryView } from "../../screens/farms/common.js";
import { TWAP_STATUS, castSwap } from "../../screens/farms/dex.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";

const ETH = 1n;
const SEND = 2n;
const MAX = (1n << 256n) - 1n;
const UNIT = 10n ** 24n; // prices are wei of ETH per 1,000,000 SEND
const RUGGER = 2;
const PAPER = 3;
const DAVE = 4;
const st = { pool: null, chat: null, go: null, target: null };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** SEND the cast move: their testnet wallets hold 20,000,000, so far less there. */
const castSend = (local, testnet) => (NET.testnet ? testnet : local) * E18;
/** The teller's boxes for a pool: [collateral, loan]. On the testnet a faucet's SEND borrows SEND against ETH more easily than the other way round. */
const DEFAULTS = (a) => (NET.testnet ? (a === ETH ? ["30000000", ethText(1)] : [ethText(2), "5000000"]) : a === ETH ? ["50000000", "1"] : ["2", "5000000"]);
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const castIndex = (a) => C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
const nameOfAddr = (a) => (CAST[castIndex(a)] ? nm(castIndex(a)) : `${String(a).slice(0, 8)}…`); // the practice chain has more accounts than the cast
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const cur = (asset) => (BigInt(asset) === ETH ? "ETH" : "SEND");
const other = (asset) => (BigInt(asset) === ETH ? SEND : ETH);
const fmtCur = (wei, asset, d) => (BigInt(asset) === ETH ? fmtEth(wei, d ?? 4) : fmtSend(wei, d ?? 0));
const fold = (title, sub, tip, ...stations) => h("details.pl-lending-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const hfText = (hf) => (BigInt(hf) === MAX ? "∞" : BigInt(hf) > 1000n * 10n ** 18n ? "1,000+" : (Number(BigInt(hf) / 10n ** 14n) / 10000).toFixed(2));
const hfNum = (hf) => (BigInt(hf) === MAX ? 99 : Number(BigInt(hf) / 10n ** 14n) / 10000);
const perEth = (price) => (BigInt(price) ? `1 ETH ≈ ${compact(Number(UNIT / BigInt(price)))} SEND` : "—");
const compact = (n) => n.toLocaleString("en-US", { notation: n >= 1e5 ? "compact" : "standard", maximumFractionDigits: n >= 1e5 ? 2 : 0 });
const priceStatus = (s) => ({ 253: "No SEND/ETH pool yet", 254: "No market built", 255: "No oracle built" })[Number(s)] ?? TWAP_STATUS[Number(s)] ?? `status ${s}`;
const bps = (input, what) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  return BigInt(Math.round(v * 100));
};
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** Tops `who`'s ledger up with `amount` of `asset` from their wallet (SEND), or says how much ETH to attach. */
async function fund(asset, amount, who = me()) {
  if (BigInt(asset) === SEND) {
    await ensureSend(amount, who);
    return 0n;
  }
  if (who === me()) return ethShortfall(amount, who);
  await ensureEth(amount, who);
  return 0n;
}

/** The SEND/ETH pool id and its last trade, for keeping the oracle fed. */
async function market() {
  const id = (await tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n)) ?? 0n;
  if (!id) return { id };
  const [pool, can, cfg, o] = await Promise.all([view("AmmViewFacet", "ammPool", [id]), view("TwapFacet", "twapCanUpdate", [id]), view("TwapFacet", "twapConfig"), view("TwapFacet", "twapOracle", [id])]);
  return { id, pool, can, cfg, o };
}

/**
 * Feeds the oracle the way a keeper would, one real call at a time: a
 * snapshot (twapUpdate) whenever one is allowed, then 15 minutes on the time
 * machine, until the credit union can read a 30-minute average (and for at
 * least `min` snapshots, so a fresh price move reaches the average).
 */
async function feedOracle(min = 1) {
  if (!NET.timeMachine) return snapshot(); // real time (the testnet, the shared practice world): one snapshot a turn
  let took = 0;
  for (let round = 0; round < 12; round++) {
    const p = await view("LendingViewFacet", "lendingPrice");
    if (p.ok && took >= min) break;
    const m = await market();
    if (!m.id) throw refuse("There is no SEND/ETH pool for the oracle to watch: open the Riverside Market first.");
    if (m.o.ownerOnlyNext && !isOwner()) throw refuse("The oracle's first four snapshots are the owner's: ask the owner to start it at the Oracle Tower.");
    const t = await now();
    if (t - Number(m.pool.blockTimestampLast) > Number(m.cfg.maxBridgingGap) - 120) await castSwap(PAPER, "buy", E18 / 1000n);
    if (m.can.ok) {
      await sendAs("TwapFacet", "twapUpdate", [m.id], { value: await ethShortfall(m.cfg.updateFee), label: `Oracle snapshot ${took + 1}` });
      took++;
    }
    await timeTravel(900);
  }
  const p = await view("LendingViewFacet", "lendingPrice");
  if (!p.ok) throw refuse(`The oracle still can't answer (${priceStatus(p.twapStatus)}). Try again.`);
  return true;
}

/**
 * One oracle snapshot, as a keeper takes it on the testnet, which runs on real
 * time: twapUpdate is allowed once every 15 minutes, and a 30-minute average
 * needs snapshots that span 30 minutes. The pool must have traded within 2
 * hours for a snapshot to count, so Paper Hands makes a crumb of a trade first
 * when it has been quiet.
 */
async function snapshot() {
  const m = await market();
  if (!m.id) throw refuse("There is no SEND/ETH pool for the oracle to watch: open the Riverside Market first.");
  if (m.o.ownerOnlyNext && !isOwner()) throw refuse(`The oracle's first four snapshots are the owner's (${m.o.count} of 4 taken): only the diamond's owner can start it at the Oracle Tower.`);
  const t = await now();
  if (!m.can.ok) throw refuse(`The oracle takes one snapshot every 15 minutes: the next is allowed in ${span(Math.max(1, Number(m.can.readyAt) - t))}.`);
  if (t - Number(m.pool.blockTimestampLast) > Number(m.cfg.maxBridgingGap) - 120) await castSwap(PAPER, "buy", ethAmount(0.05));
  return sendAs("TwapFacet", "twapUpdate", [m.id], { value: await ethShortfall(m.cfg.updateFee), label: "Oracle snapshot" });
}
/** The oracle on the testnet: why there is no price, and the one thing to do about it now (a snapshot, or a countdown to the next). */
async function oracleStep(pr, t, lend) {
  const m = await market();
  const wrap = (...v) => h("div.stack", ...v);
  if (!m.id) return null;
  if (m.o.ownerOnlyNext && !isOwner()) {
    return wrap(
      h("p.pl-lending-alarm", `🔭 No price: the oracle's first four snapshots are the owner's, and ${m.o.count} of 4 are taken. Until the owner starts it, nobody can borrow here.`),
      h("div.station-actions", lend(true)),
    );
  }
  const snap = verb("Take an oracle snapshot", `twapUpdate: one snapshot of the SEND/ETH pool for the Oracle Tower (fee ${fmtEth(m.cfg.updateFee, 5)}). The credit union reads a 30-minute average, so it needs snapshots 15 minutes apart that span half an hour: about three in a row after a quiet spell (now: ${priceStatus(pr.twapStatus)}).`, snapshot, { icon: "🔭", big: true, kind: "gold", fn: "TwapFacet.twapUpdate", xp: 15, sound: "magic", done: "Snapshot taken", after: () => chat(DAVE, "One more snapshot for the average. The oracle needs half an hour of them before it trusts a price.") });
  if (m.can.ok) return wrap(h("div.station-actions", snap));
  return wrap(
    h("div.row", clock(m.can.readyAt, t, { prefix: "Next oracle snapshot in", ready: "🔭 A snapshot may be taken", tip: "twapCanUpdate: snapshots are 15 minutes apart, on the chain's real clock" })),
    h("small.mute", `No price yet (${priceStatus(pr.twapStatus)}). Come back for the next snapshot; meanwhile you can lend.`),
    h("div.station-actions", lend(true)),
  );
}

/** On the testnet, where the oracle stands: how many snapshots it has, and when the next may be taken. */
async function oracleChip(t) {
  const m = await market().catch(() => null);
  if (!m?.id) return null;
  return h(
    "div.row",
    h("span.chip", { "data-tip": "twapOracle: snapshots of the SEND/ETH pool so far (the first four are the owner's)" }, `🔭 ${m.o.count} snapshot${Number(m.o.count) === 1 ? "" : "s"}`),
    m.can.ok ? h("span.chip.is-ready", { "data-tip": "twapCanUpdate: anyone past the first four may take one" }, "A snapshot may be taken now") : clock(m.can.readyAt, t, { prefix: "Next snapshot in", ready: "A snapshot may be taken", tip: "twapCanUpdate: snapshots are 15 minutes apart, on the chain's real clock" }),
  );
}

/** Diamond Dave opens the SEND/ETH pool with 50,000,000 SEND at about $SEND's real price (13,200,000 SEND per game ETH). */
async function openMarket() {
  const from = C.accounts[DAVE];
  const sendIn = castSend(50_000_000n, 5_000_000n);
  const ethIn = (sendIn * ethAmount(1)) / (13_200_000n * E18);
  await ensureSend(sendIn, from);
  await ensureEth(ethIn, from);
  return sendAs("AmmFacet", "ammAddLiquidity", [SEND, ETH, sendIn, ethIn, 0n, 0n, from], { from, label: `${nm(DAVE)} opens the SEND/ETH pool` });
}

export default {
  hostWho: DAVE,
  host: () => "Welcome to the Credit Union. Lend and earn, or borrow against what you hold. Keep your health above one and we stay friends. Drop below it, and Rugger collects.",
  intro: [
    { who: DAVE, text: "Two pools, one counter. The ETH pool lends ETH against SEND; the SEND pool lends SEND against ETH." },
    { who: DAVE, text: "Prices come from the Oracle Tower's 30-minute average, so one big trade can't knock you over. But when you borrow, I count your collateral at the worse of the average and the market's price right now." },
    { who: DAVE, text: "Your health is what your collateral is worth at the liquidation line, over what you owe. Under 1.00, anyone may repay part of your loan and take your collateral, with a bonus. And after an outage, the Sequencer Beacon makes everyone wait." },
  ],

  async ready() {
    for (const a of [ETH, SEND]) {
      const p = await view("LendingViewFacet", "lendingPosition", [a, me()]);
      if (p.liquidatable) return { count: 1, text: `Your ${cur(a)} loan is below the line: repay some or post more collateral before Rugger does` };
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/lending.css");
    st.go = ctx?.go ?? null;
    // on the testnet a faucet's SEND (10,000,000 a day) is worth well under the ETH pool's smallest loan, so the SEND pool comes first
    st.pool ??= NET.testnet ? SEND : ETH;
    st.chat = h("div.pl-lending-chat", { "aria-live": "polite" });
    root.append(grid(teller(), vault(), board(), collections(), fold("👑 Owner's desk", "risk, rates, caps, reserves, strays", "Settings only the diamond's owner can change; anyone else is refused", boardRoom())));
  },
};

// --- the teller window: your loan --------------------------------------------------------------------
function teller() {
  const coll = h("input", { type: "number", min: 0, step: "any", value: DEFAULTS(st.pool)[0], "aria-label": "Collateral amount", "data-tip": "How much collateral to post or take back, in whole tokens" });
  const amt = h("input", { type: "number", min: 0, step: "any", value: DEFAULTS(st.pool)[1], "aria-label": "Loan amount", "data-tip": "How much to borrow or repay, in whole tokens" });
  amt.addEventListener("input", () => (amt.dataset.typed = "1")); // typed, or a preset picked: the player's amount stands
  const tabs = h("div.row.pl-lending-tabs", { role: "tablist", "aria-label": "Which pool" });
  const drawTabs = () =>
    clear(
      tabs,
      [[ETH, "💎 Borrow ETH", "Post SEND, borrow ETH"], [SEND, "🪙 Borrow SEND", "Post ETH, borrow SEND"]].map(([a, l, tip]) =>
        h("button.chip.btnlike", { type: "button", role: "tab", "aria-selected": String(st.pool === a), "data-tip": tip, onclick: () => {
          st.pool = a;
          [coll.value, amt.value] = DEFAULTS(a);
          delete amt.dataset.typed;
          drawTabs();
          body.redraw();
        } }, l)),
    );
  drawTabs();
  const collField = h("label.field", "Coins you put up", coll);
  const amtField = h("label.field", "Borrow, or pay back", amt);
  const gauge = h("div.pl-lending-gauge", h("div.pl-lending-needle", { "aria-hidden": "true" }), h("b.pl-lending-hf"));
  const body = live(async () => {
    const a = st.pool;
    const [p, pool, pr, g, t] = await Promise.all([view("LendingViewFacet", "lendingPosition", [a, me()]), view("LendingViewFacet", "lendingPool", [a]), view("LendingViewFacet", "lendingPrice"), view("LendingViewFacet", "lendingSequencerGate"), now()]);
    const hf = hfNum(p.healthFactor);
    // (the simple card shows the amount the one button uses: what you put up first, then what you borrow)
    collField.toggleAttribute("data-more", p.collateral > 0n);
    amtField.toggleAttribute("data-more", p.collateral === 0n);
    gauge.classList.toggle("is-red", p.debt > 0n && hf < 1.1);
    gauge.classList.toggle("is-amber", p.debt > 0n && hf >= 1.1 && hf < 1.4);
    gauge.classList.toggle("is-blind", p.debt > 0n && !p.priceOk);
    gauge.style.setProperty("--hf", p.priceOk ? String(Math.max(0, Math.min(1, (Math.min(hf, 3) - 0.5) / 2.5))) : "0.5");
    clear(gauge.querySelector(".pl-lending-hf"), p.debt === 0n ? "no loan" : p.priceOk ? hfText(p.healthFactor) : "no price");
    return h(
      "div.stack",
      p.debt > 0n
        ? meter({ label: "Health", value: p.priceOk ? Math.min(hf, 3) : 0, max: 3, kind: !p.priceOk ? "ice" : hf < 1.1 ? "red" : hf < 1.4 ? "gold" : "green", icon: p.priceOk && hf < 1 ? "🚨" : "❤️", text: p.priceOk ? hfText(p.healthFactor) : "no price", tip: "lendingPosition.healthFactor: collateral at the liquidation threshold over debt, at the oracle's average. Below 1.00 anyone may liquidate." })
        : null,
      h(
        "div.pl-lending-stats",
        p.debt > 0n ? { "data-front": "" } : { "data-more": "" },
        stat({ label: "Collateral", value: fmtCur(p.collateral, other(a), a === ETH ? 0 : 4), icon: "🔐", tip: `Your ${cur(other(a))} posted in this pool${p.priceOk ? ` (worth ${fmtEth(p.collateralValue)})` : ""}` }),
        stat({ label: "You owe", value: fmtCur(p.debt, a), icon: "🧾", kind: p.debt ? "red" : "", tip: "lendingPosition.debt: borrowed plus interest so far" }),
        stat({ label: "Can borrow", value: p.priceOk ? fmtCur(p.maxBorrow, a) : "—", icon: "💸", kind: "green", tip: `More you could borrow now, at ${pct(pool.ltvBps)} LTV and the worse of spot and average for you` }),
        stat({ label: "Liquidated at", value: p.liquidationPrice ? perEth(p.liquidationPrice) : "—", icon: "📉", kind: "gold", tip: `The average price at which this loan crosses the line (liquidation threshold ${pct(pool.liqThresholdBps)})` }),
      ),
      p.liquidatable ? h("p.pl-lending-alarm", "🚨 Below the line: anyone may liquidate this loan now. Repay some, or post more collateral.") : null,
      await bigVerb(a, p, pool, pr, g, t, coll, amt),
    );
  });
  const actions = [
    verb("Put up coins", `lendingDepositCollateral: moves that much of your ledger collateral into your position (SEND for the ETH pool, ETH for the SEND pool), topped up from your wallet`, async () => {
      const a = st.pool;
      const x = wei(coll, "Collateral");
      return sendAs("LendingFacet", "lendingDepositCollateral", [a, x], { value: await fund(other(a), x), label: `Post ${cur(other(a))} collateral` });
    }, { icon: "🔐", kind: "ghost", fn: "LendingFacet.lendingDepositCollateral", xp: 10, sound: "coin", done: "Collateral posted" }),
    verb("Repay", "lendingRepay: pays that much of your debt (more than you owe repays it all). Works even while the credit union is paused or the beacon is down.", async () => {
      const a = st.pool;
      const p = await view("LendingViewFacet", "lendingPosition", [a, me()]);
      if (!p.debt) throw refuse("You owe nothing in this pool.");
      const x = wei(amt, "Repayment");
      const pay = x >= p.debt ? (p.debt * 1001n) / 1000n + 1n : x;
      return sendAs("LendingFacet", "lendingRepay", [a, me(), x >= p.debt ? MAX : x], { value: await fund(a, pay), label: `Repay ${cur(a)}` });
    }, { icon: "🧾", kind: "ghost", fn: "LendingFacet.lendingRepay", xp: 15, sound: "coin", done: "Repaid", after: (r, b) => {
      const e = eventOf(r, "LendingRepaid");
      if (e) floatText(b, e.debt ? `owe ${fmtCur(e.debt, st.pool)}` : "debt-free!", { kind: "gain" });
      chat(DAVE, "Paid down. Your health thanks you.");
    } }),
    verb("Take collateral back", "lendingWithdrawCollateral: takes that much collateral back, as long as what stays still covers your debt at the pool's LTV", () => {
      const a = st.pool;
      return sendAs("LendingFacet", "lendingWithdrawCollateral", [a, wei(coll, "Collateral")], { label: `Take ${cur(other(a))} collateral back` });
    }, { icon: "📤", kind: "ghost", fn: "LendingFacet.lendingWithdrawCollateral", xp: 10, sound: "purse", done: "Collateral back in your ledger" }),
  ];
  return station({
    icon: "💳",
    title: "The teller window",
    desc: "Post collateral, borrow up to the pool's loan-to-value, and keep your health above 1.00. Interest runs every second.",
    wide: true,
    glow: true,
    children: [tabs, h("div.pl-lending-scene", gauge, h("div.stack", body, h("div.pl-lending-form", collField, amtField), presets(amt, [["Max", async () => {
      const p = await view("LendingViewFacet", "lendingPosition", [st.pool, me()]);
      return fmtAmount((p.maxBorrow * 98n) / 100n, 18, 6).replace(/,/g, "");
    }], ["All I owe", async () => fmtAmount((await view("LendingViewFacet", "lendingPosition", [st.pool, me()])).debt, 18, 6).replace(/,/g, "")]]))), st.chat],
    actions,
  });
}

/** The one big verb: the next thing that can succeed at the teller window. */
async function bigVerb(a, p, pool, pr, g, t, coll, amt) {
  // the story's "Go" lands on whatever the teller's main button is right now
  const wrap = (v) => (v?.dataset && (v.dataset.step = [v.dataset.step, "fr-lending"].filter(Boolean).join(" ")), h("div.station-actions", v));
  // what can be done while the credit union waits on the oracle or the beacon: lend to the pool picked
  const lendNow = (big) => verb(`Lend ${cur(a)} while you wait`, `lendingSupply: puts ${a === ETH ? ethText(1) : "1,000,000"} ${cur(a)} of yours into the ${cur(a)} pool for a share of its interest (lending needs no price)`, async () => {
    const x = a === ETH ? ethAmount(1) : 1_000_000n * E18;
    return sendAs("LendingFacet", "lendingSupply", [a, x], { value: await fund(a, x), label: `Lend ${cur(a)}` });
  }, { icon: "🫙", big, kind: big ? "primary" : "ghost", fn: "LendingFacet.lendingSupply", xp: 15, sound: "coin", done: "Lent to the pool", fx: "coins" });
  if (p.collateral === 0n) {
    return wrap(verb(`Put up ${cur(other(a))}`, `lendingDepositCollateral: posts your ${cur(other(a))} so you can borrow ${cur(a)} against it`, async () => {
      const x = wei(coll, "Collateral");
      return sendAs("LendingFacet", "lendingDepositCollateral", [a, x], { value: await fund(other(a), x), label: `Post ${cur(other(a))} collateral` });
    }, { icon: "🔐", big: true, fn: "LendingFacet.lendingDepositCollateral", xp: 15, sound: "coin", done: "Collateral posted", after: () => chat(DAVE, "Locked in the vault. Now you can borrow against it.") }));
  }
  if (Number(pr.twapStatus) === 254 || Number(pr.twapStatus) === 255) {
    const what = Number(pr.twapStatus) === 254 ? ["amm", "Riverside Market"] : ["twap", "Oracle Tower"];
    return wrap(verb(`Build the ${what[1]} →`, `The credit union prices loans off the ${what[1]}, which isn't built in this diamond yet. Walk over and build it.`, async () => (st.go ? st.go(what[0]) : (go(`#loc/${what[0]}`)), true), { icon: "🏗️", big: true, kind: "gold", done: `To the ${what[1]}` }));
  }
  if (Number(pr.twapStatus) === 253) {
    return wrap(verb("Dave opens the market →", `There is no SEND/ETH pool to price SEND by. ${CAST[DAVE].name()} opens one at the Riverside Market from his own account (ammAddLiquidity: 50,000,000 SEND and ETH at 13,200,000 SEND per ETH).`, openMarket, { icon: "🐳", big: true, kind: "gold", xp: 10, sound: "coin", done: "The SEND/ETH pool is open", after: () => chat(DAVE, "There's a market now. The oracle still needs half an hour of snapshots before it trusts it.") }));
  }
  if (!pr.ok && !NET.timeMachine) {
    const step = await oracleStep(pr, t, lendNow);
    if (step) return step;
  }
  if (!pr.ok) {
    return wrap(verb("Feed the oracle →", `The credit union can't read a price (${priceStatus(pr.twapStatus)}). Takes oracle snapshots (twapUpdate) 15 minutes apart on the time machine until a 30-minute average answers.`, () => feedOracle(1), { icon: "🔭", big: true, kind: "gold", xp: 20, sound: "magic", done: "The oracle has a price" }));
  }
  if (!g.ok) {
    if (Number(g.reason) === 1) return wrap(verb("The beacon says down →", "The Sequencer Beacon shows an outage: borrowing waits until it is back up and settled. Walk over to the beacon.", async () => (st.go ? st.go("sequencer") : (go("#loc/sequencer")), true), { icon: "📡", big: true, kind: "gold", done: "To the beacon" }));
    const left = Math.max(1, Number(g.readyAt) - t);
    if (!NET.timeMachine) return h("div.stack", h("div.row", clock(g.readyAt, t, { prefix: "Beacon settles in", ready: "🟢 Settled", tip: "lendingSequencerGate: after the sequencer comes back, prices wait out a grace period, on the chain's real clock" })), h("small.mute", "The Sequencer Beacon is in its grace period: borrowing opens when it turns green. Meanwhile you can lend."), wrap(lendNow(true)));
    return h("div.stack", h("div.row", clock(g.readyAt, t, { prefix: "Beacon settles in", ready: "🟢 Settled", tip: "lendingSequencerGate: after the sequencer comes back, prices wait out a grace period" })), wrap(verb("Wait out the beacon's grace →", `The Sequencer Beacon is in its grace period: no borrowing for ${span(left)}. Time machine: moves the clock to the end of it (no transaction).`, async () => (await timeTravel(left + 1), true), { icon: "⏩", big: true, kind: "gold", quest: "time", sound: "time", done: "The beacon is green" })));
  }
  if (pool.available < pool.minAmount && NET.testnet && a === ETH) return wrap(lendNow(true)); // the cast keeps its test ETH for gas
  if (pool.available < pool.minAmount) {
    return wrap(verb("Dave fills the vault →", `The ${cur(a)} pool has nothing to lend. ${CAST[DAVE].name()} supplies from his own account (lendingSupply).`, async () => {
      const x = a === ETH ? 10n * E18 : castSend(200_000_000n, 2_000_000n);
      await fund(a, x, C.accounts[DAVE]);
      return sendAs("LendingFacet", "lendingSupply", [a, x], { from: C.accounts[DAVE], label: `${nm(DAVE)} lends ${cur(a)}` });
    }, { icon: "🐳", big: true, kind: "gold", xp: 10, sound: "coin", done: "The vault is full", after: () => chat(DAVE, "My coins, your loans. Pay me back with interest.") }));
  }
  if (p.maxBorrow < pool.minAmount) {
    return wrap(verb("Put up more", `You have no borrowing room left (the least loan is ${fmtCur(pool.minAmount, a, a === ETH ? 3 : 0)}). lendingDepositCollateral: posts more ${cur(other(a))}.`, async () => {
      const x = wei(coll, "Collateral");
      return sendAs("LendingFacet", "lendingDepositCollateral", [a, x], { value: await fund(other(a), x), label: `Post ${cur(other(a))} collateral` });
    }, { icon: "🔐", big: true, fn: "LendingFacet.lendingDepositCollateral", xp: 10, sound: "coin", done: "Collateral posted" }));
  }
  // until the player types an amount, never offer to borrow more than the room left
  if (!amt.dataset.typed) {
    let want = 0n;
    try {
      want = wei(amt, "Loan");
    } catch {}
    if (want > p.maxBorrow) amt.value = fmtAmount((p.maxBorrow * 98n) / 100n, 18, a === ETH ? 6 : 0).replace(/,/g, "");
  }
  return wrap(verb(`Borrow ${cur(a)}`, `lendingBorrow: borrows that much ${cur(a)} into your ledger, up to ${pct(pool.ltvBps)} of your collateral's value (at the worse of spot and the average, for you). Interest starts now at ${pct(pool.borrowAprBps)} a year.`, async () => {
    const x = wei(amt, "Loan");
    const room = (await view("LendingViewFacet", "lendingPosition", [a, me()])).maxBorrow;
    if (x > room) throw refuse(`You can borrow at most ${fmtCur(room, a, a === ETH ? 6 : 0)} now: type less, or press Max.`);
    return sendAs("LendingFacet", "lendingBorrow", [a, x], { label: `Borrow ${cur(a)}` });
  }, {
    icon: "💸", big: true, fn: "LendingFacet.lendingBorrow", xp: 30, sound: "cashout", done: "Loan granted", fly: { icon: a === ETH ? "Ξ" : "🪙", to: "#hud-send", count: 8 },
    after: (r) => {
      const e = eventOf(r, "LendingBorrowed");
      chat(DAVE, e ? `There you go. You owe ${fmtCur(e.debt, a)} now, and it grows by the second.` : "There you go.");
    },
  }));
}

// --- the vault: lenders --------------------------------------------------------------------------------
function vault() {
  const amt = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "1000000" : "1", "aria-label": "Amount to lend", "data-tip": "How much to supply or withdraw, in whole tokens of the pool picked above" });
  const body = live(async () => {
    const rows = await Promise.all(
      [ETH, SEND].map(async (a) => {
        const [p, [shares, assets]] = await Promise.all([view("LendingViewFacet", "lendingPool", [a]), view("LendingViewFacet", "lendingSupplyOf", [a, me()])]);
        return h(
          `div.pl-lending-pool${a === st.pool ? ".is-on" : ""}`,
          h("div.pl-lending-poolhead", h("b", a === ETH ? "💎 ETH pool" : "🪙 SEND pool"), h("span.chip.green", { "data-tip": "lendingPool.supplyAprBps: what lenders earn a year at today's use, after the treasury's cut" }, `earns ${pct(p.supplyAprBps)} a year now`), h("span.chip", { "data-tip": "lendingPool.borrowAprBps: base + slope × utilization" }, `costs ${pct(p.borrowAprBps)} a year now`)),
          meter({ label: "Lent out", value: Number(p.utilizationBps), max: 10000, kind: Number(p.utilizationBps) > 8000 ? "red" : "ice", text: pct(p.utilizationBps), tip: "lendingPool.utilizationBps: debt over what the lenders own" }),
          rewards([
            { icon: "🏦", text: `${fmtCur(p.totalAssets, a)} owned by lenders` },
            { icon: "🧾", text: `${fmtCur(p.totalDebt, a)} borrowed` },
            { icon: "💧", text: `${fmtCur(p.available, a)} free` },
            shares ? { icon: "🫙", text: `yours: ${fmtCur(assets, a)}`, kind: "green" } : null,
          ]),
        );
      }),
    );
    return h("div.pl-lending-pools", rows);
  });
  return station({
    icon: "🏦",
    title: "The vault",
    desc: "Lend to a pool for shares of everything it owns: its cash plus what borrowers owe. Interest flows to the shares; the treasury keeps a small cut.",
    children: [body, h("label.field", "Amount (pool picked at the teller window)", amt), presets(amt, NET.testnet ? [[ethText(1), ethText(1)], [ethText(10), ethText(10)], ["1M", "1000000"], ["10M", "10000000"]] : [["1", "1"], ["10", "10"], ["1M", "1000000"], ["100M", "100000000"]])],
    actions: [
      verb("Lend it", "lendingSupply: moves that much of your ledger ETH or SEND (the pool picked at the teller window) into the pool for shares; topped up from your wallet", async () => {
        const a = st.pool;
        const x = wei(amt, "Supply");
        return sendAs("LendingFacet", "lendingSupply", [a, x], { value: await fund(a, x), label: `Lend ${cur(a)}` });
      }, { icon: "🫙", fn: "LendingFacet.lendingSupply", xp: 20, sound: "coin", done: "Lent to the pool", fx: "coins" }),
      verb("Take it out", "lendingWithdraw: takes that much out of your supply (as far as the pool's free cash allows); more than you have takes all of it", async () => {
        const a = st.pool;
        const [, assets] = await view("LendingViewFacet", "lendingSupplyOf", [a, me()]);
        if (!assets) throw refuse(`You have nothing in the ${cur(a)} pool.`);
        const x = wei(amt, "Withdrawal");
        return sendAs("LendingFacet", "lendingWithdraw", [a, x >= assets ? MAX : x], { label: `Withdraw ${cur(a)} supply` });
      }, { icon: "📤", kind: "ghost", fn: "LendingFacet.lendingWithdraw", xp: 15, sound: "purse", done: "Withdrawn", fly: { icon: "🪙", to: "#hud-send", count: 6 } }),
      verb(NET.testnet ? "Dave lends SEND" : "Dave lends too", NET.testnet ? `${CAST[DAVE].name()} supplies ${fmtSend(castSend(0n, 2_000_000n), 0)} to the SEND pool from his own account (lendingSupply); he keeps his test ETH for gas` : `${CAST[DAVE].name()} supplies 10 ETH or 200,000,000 SEND to the pool picked, from his own account (lendingSupply)`, async () => {
        const a = NET.testnet ? SEND : st.pool;
        const x = a === ETH ? 10n * E18 : castSend(200_000_000n, 2_000_000n);
        await fund(a, x, C.accounts[DAVE]);
        return sendAs("LendingFacet", "lendingSupply", [a, x], { from: C.accounts[DAVE], label: `${nm(DAVE)} lends ${cur(a)}` });
      }, { icon: "🐳", kind: "ghost", xp: 5, sound: "coin", done: "Dave lent" }),
    ],
  });
}

// --- the price board: the oracle and the interest bell -----------------------------------------------
function board() {
  const body = live(async () => {
    const [pr, g, t] = await Promise.all([view("LendingViewFacet", "lendingPrice"), view("LendingViewFacet", "lendingSequencerGate"), now()]);
    const gap = pr.ok && pr.spot ? (Number(pr.spot) - Number(pr.twap)) / Number(pr.twap) : 0;
    return h(
      "div.stack",
      h(
        "div.pl-lending-stats",
        stat({ label: "Oracle average", value: pr.ok ? perEth(pr.twap) : "—", icon: "🔭", kind: "ice", tip: "lendingPrice.twap: the Oracle Tower's 30-minute average of the SEND/ETH pool. Health and liquidations use only this." }),
        stat({ label: "Market right now", value: pr.spot ? perEth(pr.spot) : "—", icon: "🔁", tip: "lendingPrice.spot: the pool's price this second. Borrowing uses the worse of the two for you." }),
      ),
      pr.ok ? (Math.abs(gap) > 0.02 ? h("p.pl-lending-alarm", `${gap < 0 ? "📉 SEND trades below the average" : "📈 SEND trades above the average"} (${(gap * 100).toFixed(1)}%): the average follows as the oracle is fed.`) : h("p.dim", "Spot and the average agree.")) : h("p.pl-lending-alarm", `🔭 No price: ${priceStatus(pr.twapStatus)}. Nobody can borrow or liquidate until the oracle answers.`),
      g.installed ? h("div.row", h("span.chip", { "data-tip": "lendingSequencerGate: the Sequencer Beacon's answer" }, g.ok ? "📡 Beacon: green" : Number(g.reason) === 1 ? "📡 Beacon: down" : "📡 Beacon: grace"), !g.ok && Number(g.reason) === 2 ? clock(g.readyAt, t, { prefix: "settles in", ready: "settled", tip: "When the grace period ends" }) : null) : h("p.dim", "No Sequencer Beacon in this diamond: nothing waits."),
      !NET.timeMachine ? await oracleChip(t) : null,
    );
  });
  return station({
    icon: "🔭",
    title: "The price board",
    desc: "The credit union never takes the market's word for a price: it asks the oracle for a 30-minute average. Keep the oracle fed, and ring the bell to book the interest.",
    children: [body],
    actions: [
      !NET.timeMachine
        ? verb("Take an oracle snapshot", "twapUpdate: one snapshot of the SEND/ETH pool for the Oracle Tower. They are 15 minutes apart on the chain's real clock; the credit union's 30-minute average needs a row of them, so a fresh price move reaches it half an hour later", snapshot, { icon: "🔭", kind: "gold", fn: "TwapFacet.twapUpdate", xp: 15, sound: "magic", done: "Snapshot taken", after: () => chat(DAVE, "Another snapshot. The average follows the market, half an hour behind.") })
        : verb("Feed the oracle", "Oracle snapshots (twapUpdate), 15 minutes apart on the time machine, for an hour or until the average answers: how a fresh price move reaches the credit union", () => feedOracle(4), { icon: "🔭", kind: "gold", xp: 20, sound: "magic", done: "The oracle caught up", after: () => chat(DAVE, "The average has caught up with the market. Let's see whose loans still stand.") }),
      verb("Ring the interest bell", NET.testnet ? "lendingAccrue: books the interest of the pool picked at the teller window up to now (every action does this anyway; this is for keepers)" : "lendingAccrue: books both pools' interest up to now (every action does this anyway; this is for keepers)", async () => {
        if (NET.testnet) return sendAs("LendingFacet", "lendingAccrue", [st.pool], { label: `Accrue the ${cur(st.pool)} pool` }); // one wallet pop-up
        await sendAs("LendingFacet", "lendingAccrue", [ETH], { label: "Accrue the ETH pool" });
        return sendAs("LendingFacet", "lendingAccrue", [SEND], { label: "Accrue the SEND pool" });
      }, { icon: "🔔", kind: "ghost", fn: "LendingFacet.lendingAccrue", xp: 5, sound: "coin", done: "Interest booked" }),
      verb("A month passes", "Time machine: 30 days forward (no transaction). Watch the interest grow, then feed the oracle (it goes stale after 2 hours).", async () => (await timeTravel(30 * 86400), true), { icon: "📅", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A month later", local: true }),
    ],
  });
}

// --- the collections desk: every loan's health, and Rugger -------------------------------------------
function collections() {
  const quote = h("div.pl-lending-quote", { "aria-live": "polite" });
  const body = live(async () => {
    const g = await view("LendingViewFacet", "lendingSequencerGate");
    const lists = await Promise.all([ETH, SEND].map((a) => view("LendingViewFacet", "lendingBorrowers", [a]).then((l) => [...l].map((who) => ({ a, who })))));
    const loans = (await Promise.all(lists.flat().map(async (l) => ({ ...l, p: await view("LendingViewFacet", "lendingPosition", [l.a, l.who]) })))).filter((l) => l.p.debt > 0n);
    loans.sort((x, y) => hfNum(x.p.healthFactor) - hfNum(y.p.healthFactor));
    if (!loans.length) return h("p.dim", "No loans out. Paper Hands is eyeing the counter…");
    return h(
      "div.pl-lending-loans",
      loans.map(({ a, who, p }) => {
        const hf = hfNum(p.healthFactor);
        const hft = p.priceOk ? hfText(p.healthFactor) : "no price";
        return h(
          `div.pl-lending-loan${p.liquidatable ? ".is-red" : ""}`,
          h("div.pl-lending-poolhead", h("b", nameOfAddr(who)), h("span.chip", `${cur(a)} loan`), h("span.chip", { "data-tip": "Health factor at the oracle's average (unknown while the oracle can't answer)" }, `❤️ ${hft}`)),
          meter({ label: "Health", value: p.priceOk ? Math.min(hf, 3) : 0, max: 3, kind: !p.priceOk ? "ice" : hf < 1 ? "red" : hf < 1.4 ? "gold" : "green", text: hft, tip: "Below 1.00 the loan may be liquidated" }),
          h("small.dim", `owes ${fmtCur(p.debt, a)} on ${fmtCur(p.collateral, other(a), a === ETH ? 0 : 4)}`),
          p.liquidatable
            ? h(
                "div.station-actions",
                verb("Quote it", "lendingQuoteLiquidation: what liquidating this loan now would repay and seize (bonus included)", async () => {
                  const q = await view("LendingViewFacet", "lendingQuoteLiquidation", [a, who, MAX]);
                  clear(quote, rewards([{ icon: "💸", text: `repay ${fmtCur(q.repay, a)}` }, { icon: "🎁", text: `seize ${fmtCur(q.seize, other(a), a === ETH ? 0 : 4)}`, kind: "green" }, q.badDebt ? { icon: "🕳️", text: `bad debt ${fmtCur(q.badDebt, a)}` } : null]));
                  return true;
                }, { icon: "🧮", kind: "ghost", fn: "LendingViewFacet.lendingQuoteLiquidation", xp: 3, done: "Quoted" }),
                verb("Rugger collects", `${CAST[RUGGER].name()} repays as much of the loan as allowed from his own account and takes the collateral plus the bonus (lendingLiquidate). ${g.ok ? "" : "The Sequencer Beacon isn't green, so the contract makes him wait."}`, async () => {
                  const q = await view("LendingViewFacet", "lendingQuoteLiquidation", [a, who, MAX]);
                  if (NET.testnet && a === ETH && q.repay > ethAmount(1)) throw refuse(`${CAST[RUGGER].name()} would need ${fmtEth(q.repay, 5)} of his test ETH, which he keeps for gas: beat him to it.`);
                  await fund(a, (q.repay * 102n) / 100n + 1n, C.accounts[RUGGER]);
                  return sendAs("LendingLiquidateFacet", "lendingLiquidate", [a, who, MAX], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} liquidates ${nameOfAddr(who)}` });
                }, { icon: "🦹", kind: "danger", xp: 10, sound: "crash", done: "Rugger collected", after: (r, b) => {
                  const e = eventOf(r, "LendingLiquidated");
                  shake(b.closest(".pl-lending-loan") ?? b, 8, 360);
                  burst(b, { kind: "smoke", count: 26 });
                  if (e) floatText(b, `+${fmtCur(e.seized, other(a), a === ETH ? 0 : 4)}`, { kind: "loss" });
                  chat(RUGGER, "Below the line is below the line. Thanks for the bonus!");
                } }),
                verb("Beat him to it", "lendingLiquidate: you repay as much as allowed of this loan from your ledger and take its collateral plus the bonus", async () => {
                  const q = await view("LendingViewFacet", "lendingQuoteLiquidation", [a, who, MAX]);
                  const need = (q.repay * 102n) / 100n + 1n;
                  await (BigInt(a) === SEND ? ensureSend(need) : ensureEth(need));
                  return sendAs("LendingLiquidateFacet", "lendingLiquidate", [a, who, MAX], { label: `Liquidate ${nameOfAddr(who)}` });
                }, { icon: "⚖️", kind: "gold", fn: "LendingLiquidateFacet.lendingLiquidate", xp: 40, sound: "cashout", done: "Liquidated", fx: "coins", win: true }),
              )
            : null,
        );
      }),
    );
  });
  return station({
    icon: "🚨",
    title: "The collections desk",
    desc: "Every loan's health at the oracle's average. Below 1.00, anyone may repay half of it (all of it under 0.95) and take that much collateral plus the bonus. When the collateral runs out, the rest is bad debt: the reserves pay first, then the lenders.",
    children: [body, quote],
    actions: [
      NET.testnet
        ? verb("Paper Hands borrows", `${CAST[PAPER].name()} posts ${ethText(0.5)} ETH and borrows SEND up to 95% of what the SEND pool allows, from their own account (he keeps the rest of his test ETH for gas)`, async () => {
            const from = C.accounts[PAPER];
            const x = ethAmount(0.5);
            // ask for a price first: without one he would post his test ETH and then be refused the loan
            if (!(await view("LendingViewFacet", "lendingPrice")).ok) throw refuse("The oracle has no price yet: take a snapshot at the price board first.");
            const ready = await view("LendingViewFacet", "lendingPool", [SEND]);
            if (ready.available < ready.minAmount) throw refuse("The SEND pool has nothing to lend: have Dave lend SEND first.");
            await fund(ETH, x, from);
            await sendAs("LendingFacet", "lendingDepositCollateral", [SEND, x], { from, label: `${nm(PAPER)} posts ETH` });
            const p = await view("LendingViewFacet", "lendingPosition", [SEND, from]);
            if (!p.priceOk) throw refuse("The oracle has no price yet: take a snapshot at the price board first.");
            const pool = await view("LendingViewFacet", "lendingPool", [SEND]);
            if (p.maxBorrow < pool.minAmount) throw refuse("The SEND pool has nothing to lend: have Dave lend SEND first.");
            return sendAs("LendingFacet", "lendingBorrow", [SEND, (p.maxBorrow * 95n) / 100n], { from, label: `${nm(PAPER)} borrows SEND` });
          }, { icon: "🧻", kind: "ghost", xp: 10, sound: "coin", done: "Paper Hands has a loan", after: () => chat(PAPER, "Borrowed to the hilt. What could possibly go wrong?") })
        : verb("Paper Hands borrows", `${CAST[PAPER].name()} posts 50,000,000 SEND and borrows ETH up to 95% of what the ETH pool allows, from their own account`, async () => {
        const from = C.accounts[PAPER];
        if (!(await view("LendingViewFacet", "lendingPrice")).ok) throw refuse("The oracle has no price yet: feed it at the price board first.");
        const ready = await view("LendingViewFacet", "lendingPool", [ETH]);
        if (ready.available < ready.minAmount) throw refuse("The ETH pool has nothing to lend: have Dave fill the vault first.");
        await fund(SEND, 50_000_000n * E18, from);
        await sendAs("LendingFacet", "lendingDepositCollateral", [ETH, 50_000_000n * E18], { from, label: `${nm(PAPER)} posts SEND` });
        const p = await view("LendingViewFacet", "lendingPosition", [ETH, from]);
        if (!p.priceOk) throw refuse("The oracle has no price yet: feed it at the price board first.");
        if (p.maxBorrow < 10n ** 15n) throw refuse("The ETH pool has nothing to lend: have Dave fill the vault first.");
        return sendAs("LendingFacet", "lendingBorrow", [ETH, (p.maxBorrow * 95n) / 100n], { from, label: `${nm(PAPER)} borrows ETH` });
      }, { icon: "🧻", kind: "ghost", xp: 10, sound: "coin", done: "Paper Hands has a loan", after: () => chat(PAPER, "Borrowed to the hilt. What could possibly go wrong?") }),
      verb("Rugger crashes SEND", NET.testnet ? `${CAST[RUGGER].name()} dumps SEND into the Riverside Market (a tenth of the pool's SEND, at most ${fmtSend(castSend(0n, 5_000_000n), 0)}: the testnet's pool is everyone's), dragging the price down. Loans backed by SEND turn red once the oracle's average follows, half an hour later.` : `${CAST[RUGGER].name()} dumps SEND into the Riverside Market (up to a third of the pool's SEND), dragging the price down. Loans backed by SEND turn red once the oracle's average follows: feed it at the price board.`, async () => {
        const m = await market();
        if (!m.id) throw refuse("There is no SEND/ETH pool to crash.");
        const reserve = m.pool.token0 === ETH ? m.pool.reserve1 : m.pool.reserve0;
        // at most what he can bring: his ledger SEND, and his wallet's less the 1% transfer fee on the way in
        const [w, l] = await Promise.all([walletSend(C.accounts[RUGGER]), view("LedgerFacet", "balanceOf", [C.accounts[RUGGER], SEND])]);
        const can = l + (w * 98n) / 100n;
        const want = NET.testnet ? (reserve / 10n < castSend(0n, 5_000_000n) ? reserve / 10n : castSend(0n, 5_000_000n)) : reserve / 3n;
        const x = want < can ? want : can;
        if (x < E18) throw refuse(`${CAST[RUGGER].name()} has no SEND left to dump.`);
        return castSwap(RUGGER, "sell", x);
      }, { icon: "📉", kind: "danger", xp: 10, sound: "crash", done: "SEND crashed", after: (r, b) => {
        flash("rgba(255,64,64,.3)", 420);
        shake(document.querySelector(".pl-lending-loans") ?? b, 6, 360);
        chat(RUGGER, "Oops, my finger slipped. Now let's wait for that average to catch up…");
      } }),
    ],
  });
}

// --- owner's desk -----------------------------------------------------------------------------------------
function boardRoom() {
  const owner = "Only the diamond's owner may; anyone else is refused.";
  const f = (label, value, tip) => {
    const input = h("input", { type: "number", min: 0, step: "any", value, "aria-label": label, "data-tip": tip });
    return { input, el: h("label.field", label, input) };
  };
  const ltv = f("LTV %", "50", "Loan-to-value: the most a borrower may borrow, as a share of collateral value (at most 80%)");
  const lt = f("Liquidation at %", "65", "The liquidation threshold: above LTV, at most 90%");
  const bonus = f("Bonus %", "10", "What a liquidator gets on top: 1% to 15%, and threshold × (1 + bonus) below 100%");
  const base = f("Base APR %", "2", "The borrow rate at no use (at most 50%)");
  const slope = f("Slope APR %", "20", "Added at full use (at most 500%; base + slope at most 500%)");
  const rf = f("Treasury cut %", "5", "The reserves' share of interest (at most 10%)");
  // caps run 0.01 to 100,000 ETH, or 100,000 to 10,000,000,000 SEND: start inside the pool picked
  const capDef = st.pool === SEND ? "1000000000" : "100";
  const supplyCap = f("Supply cap", capDef, "What lenders may own in all, in whole tokens of the pool picked");
  const borrowCap = f("Borrow cap", capDef, "What borrowers may owe in all, in whole tokens of the pool picked");
  const info = live(async () => {
    const a = st.pool;
    const [p, c, heldE, heldS] = await Promise.all([view("LendingViewFacet", "lendingPool", [a]), view("LendingViewFacet", "lendingConfig"), view("LendingViewFacet", "lendingHeld", [ETH]), view("LendingViewFacet", "lendingHeld", [SEND])]);
    return h(
      "div.stack",
      h("p.dim", `Settings of the ${cur(a)} pool (switch at the teller window). Now: LTV ${pct(p.ltvBps)}, liquidation at ${pct(p.liqThresholdBps)}, bonus ${pct(p.liqBonusBps)}, ${pct(p.baseAprBps)} + ${pct(p.slopeAprBps)} × use, treasury ${pct(p.reserveFactorBps)}, caps ${fmtCur(p.supplyCap, a)} / ${fmtCur(p.borrowCap, a)}.`),
      rewards([
        { icon: "🏛️", text: `reserves ${fmtCur(p.reserves, a, 6)}` },
        { icon: "🕳️", text: `bad debt ${fmtCur(p.badDebt, a, 6)}` },
        { icon: "🔐", text: `escrow books: ${fmtEth(heldE)} · ${fmtSend(heldS, 0)}` },
      ]),
      h("small.dim", `Bounds (lendingConfig): LTV ≤ ${pct(c.maxLtvBps)}, threshold ≤ ${pct(c.maxLiqThresholdBps)}, bonus ${pct(c.minLiqBonusBps)}–${pct(c.maxLiqBonusBps)}, APR ≤ ${pct(c.maxAprBps)}, treasury ≤ ${pct(c.maxReserveFactorBps)}; close factor ${pct(c.closeFactorBps)}.`),
    );
  });
  const capWei = (x) => wei(x.input, "Cap");
  return station({
    icon: "👑",
    title: "The board room",
    desc: "The owner sets each pool's risk and rates within fixed bounds, and they apply at once: lowering the threshold can put loans below the line on the spot.",
    children: [info, h("div.pl-lending-form", ltv.el, lt.el, bonus.el), h("div.pl-lending-form", base.el, slope.el, rf.el), h("div.pl-lending-form", supplyCap.el, borrowCap.el)],
    actions: [
      verb("Set the risk", `lendingSetRisk: LTV, liquidation threshold and bonus of the pool picked. ${owner}`, () => sendAs("LendingAdminFacet", "lendingSetRisk", [st.pool, bps(ltv.input, "LTV"), bps(lt.input, "Threshold"), bps(bonus.input, "Bonus")], { label: `Set ${cur(st.pool)} pool risk` }), { icon: "⚖️", kind: "gold", fn: "LendingAdminFacet.lendingSetRisk", xp: 10, done: "Risk set" }),
      verb("Set the rates", `lendingSetRates: base, slope and the treasury's cut (interest so far is booked at the old rates first). ${owner}`, () => sendAs("LendingAdminFacet", "lendingSetRates", [st.pool, bps(base.input, "Base"), bps(slope.input, "Slope"), bps(rf.input, "Treasury cut")], { label: `Set ${cur(st.pool)} pool rates` }), { icon: "📈", kind: "gold", fn: "LendingAdminFacet.lendingSetRates", xp: 10, done: "Rates set" }),
      verb("Set the caps", `lendingSetCaps: 0.01 to 100,000 ETH, or 100,000 to 10,000,000,000 SEND. ${owner}`, async () => {
        const [sc, bc, c] = [capWei(supplyCap), capWei(borrowCap), await view("LendingViewFacet", "lendingConfig")];
        const [lo, hi] = st.pool === ETH ? [c.capFloorEth, c.capCeilingEth] : [c.capFloorSend, c.capCeilingSend];
        if (sc < lo || sc > hi || bc < lo || bc > hi) throw refuse(`The ${cur(st.pool)} pool's caps run ${fmtCur(lo, st.pool, 2)} to ${fmtCur(hi, st.pool, 0)}.`);
        return sendAs("LendingAdminFacet", "lendingSetCaps", [st.pool, sc, bc], { label: `Set ${cur(st.pool)} pool caps` });
      }, { icon: "🧢", kind: "gold", fn: "LendingAdminFacet.lendingSetCaps", xp: 10, done: "Caps set" }),
      verb("Pay the reserves out", `lendingWithdrawReserves: pays the pool's reserves (as far as its cash allows) to the treasury. ${owner}`, async () => {
        if (isOwner() && !(await view("LendingViewFacet", "lendingPool", [st.pool])).reserves) throw refuse(`The ${cur(st.pool)} pool has no reserves to pay out yet: they build up from the treasury's cut of interest.`);
        return sendAs("LendingAdminFacet", "lendingWithdrawReserves", [st.pool, MAX], { label: `Pay ${cur(st.pool)} reserves to the treasury` });
      }, { icon: "🏛️", kind: "gold", fn: "LendingAdminFacet.lendingWithdrawReserves", xp: 10, done: "Reserves paid out" }),
      verb("Sweep strays", `lendingSweepStranded: sends ${cur(st.pool)} that reached the credit union's escrow outside its books to you (pools and collateral are never touched; refused when there is none). ${owner}`, () => sendAs("LendingAdminFacet", "lendingSweepStranded", [st.pool, me()], { label: "Sweep the credit union's strays" }), { icon: "🧹", kind: "ghost", fn: "LendingAdminFacet.lendingSweepStranded", xp: 5, done: "Strays swept" }),
      verb("Read the bounds", "lendingConfig: the fixed bounds every owner setting must keep", async () => (await view("LendingViewFacet", "lendingConfig"), true), { icon: "📜", kind: "ghost", fn: "LendingViewFacet.lendingConfig", xp: 3, done: "Bounds read" }),
    ],
  });
}
