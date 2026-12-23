// The Route Finder: Sendy's compass. Buy SEND with ETH (or sell it) wherever
// it pays more right now: the SEND/ETH pool at Riverside Market, the rocket's
// sale curve at the Rocket Pad, or both at once.
//   The compass            pick a direction and an amount; both venues quote, the needle
//                          swings to the winner (or to the split), and you follow it
//   The surveyor's table   the two venues as they stand: pour the pool's first liquidity,
//                          fuel a sale (owner), or walk there
//   The travellers         the cast take the compass's road; Rugger tries to raise the toll
//   The logbook            every route taken, and the toll collected
//   👑 Owner's desk        the toll (at most 1%), and strays in the escrow
// Every verb is one real call on the private chain.
import { C, NET, TOKEN, ethAmount, formatUnits } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, fmtSend, isOwner, live, refuse } from "../../screens/kit.js";
import { ensureSend, ethShortfall, tryView } from "../../screens/farms/common.js";
import { burst, flyTo, floatText, pulse } from "../../engine/juice.js";
import { grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { E18, compact, goVerb } from "./staking.js";

const RUGGER = 2;
const PAPER = 3;
const PEPE = 7;
const SEND = TOKEN.SEND;
const ETH = TOKEN.ETH;
const ROUTE = ["No road", "The pool", "The curve", "Split"];
const ROUTE_TIP = ["Neither venue can fill this trade right now", "Riverside Market's SEND/ETH pool pays more", "The Rocket Pad's sale curve pays more", "Part to each venue pays more than either alone"];
const ANGLE = [180, -90, 90, 0]; // south, west, east, north
const st = { dir: "buy", slip: 100n, chat: null, last: null };
/** What Pepe spends on SEND: half an ETH; on the testnet a fifth of a game ETH (he keeps his test ETH for gas). */
const PEPE_ETH = () => (NET.testnet ? ethAmount(0.2) : E18 / 2n);
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** The SEND a trade or a pour moves: on the testnet the cast's wallets hold 20,000,000, so less there. */
const sendAmt = (local, testnet) => (NET.testnet ? testnet : local) * E18;
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const fold = (title, sub, tip, ...stations) => h("details.pl-aggregator-fold", h("summary", { "data-tip": tip }, h("span.pl-aggregator-fold-t.display", title), h("small", sub)), grid(...stations));
const inTok = (dir) => (dir === "buy" ? "ETH" : "SEND");
const outTok = (dir) => (dir === "buy" ? "SEND" : "ETH");
const amt = (wei, tok) => (tok === "ETH" ? fmtEth(wei, BigInt(wei) < 10n ** 15n && BigInt(wei) > 0n ? 6 : 4) : fmtSend(wei, 0));
function wei(input, what) {
  const v = String(input.value || "0").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`${what}: "${input.value}" is not an amount`);
  const [w, f = ""] = v.split(".");
  const out = BigInt(w) * E18 + BigInt((f + "0".repeat(18)).slice(0, 18));
  if (out <= 0n) throw refuse(`${what}: type an amount above zero`);
  return out;
}
/** Both venues' quotes for a trade (AggregatorViewFacet). */
const quote = (dir, amount) => (dir === "buy" ? view("AggregatorViewFacet", "aggregatorQuoteBuy", [amount]) : view("AggregatorViewFacet", "aggregatorQuoteSell", [amount]));

/** Sends the trade along the compass's road as character i (or the player): ETH from the ledger or with the call, SEND topped up. */
async function travel(i, dir, amount, slipBps) {
  const from = i == null ? me() : C.accounts[i];
  const q = await quote(dir, amount);
  if (Number(q.route) === 0) throw refuse("Neither the pool nor the curve can fill that right now. Open a venue at the surveyor's table.");
  const min = (q.amountOut * (10000n - slipBps)) / 10000n;
  const label = `${i == null ? "" : `${nm(i)}: `}${dir === "buy" ? "buys SEND" : "sells SEND"} via ${ROUTE[Number(q.route)].toLowerCase()}`;
  if (dir === "buy") {
    const value = await ethShortfall(amount, from);
    return { q, r: await sendAs("AggregatorFacet", "aggregatorBuySend", [amount, min, q.feeBps], { from, value, label }) };
  }
  if (i == null) await ensureSend(amount, from);
  else await ensureSend(amount, C.accounts[i]); // the friendly "holds only" refusal, and the faucet top-up for the testnet cast
  return { q, r: await sendAs("AggregatorFacet", "aggregatorSellSend", [amount, min, q.feeBps], { from, label }) };
}

export default {
  hostWho: "sendy",
  host: async () => {
    const q = await quote("buy", ethAmount(0.1)).catch(() => null);
    if (!q || Number(q.route) === 0) return "My compass spins: no venue is open. Pour the pool's first liquidity or fuel a rocket, and it will find you a road.";
    return `For ${amt(ethAmount(0.1), "ETH")} right now the needle points to ${ROUTE[Number(q.route)].toLowerCase()}: ${compact(q.amountOut)} SEND. Two venues, one compass, never the worse road.`;
  },
  intro: [
    { who: "sendy", text: "This is the Route Finder. There are two places in the diamond to buy SEND with ETH: the pool at Riverside Market and the rocket's sale curve." },
    { who: "sendy", text: "Tell me how much, and I ask both. Sometimes one pays more; sometimes splitting the trade between them beats either. The needle points to the best road." },
    { act: "point", text: "I take a small toll, 0.25%, for the treasury, and you name the least you'll accept: if the road pays less, nothing happens." },
  ],

  /** Swaps settle at once: nothing waits to be collected. */
  async ready() {
    return null;
  },

  play(root) {
    useCss("css/play/aggregator.css");
    st.chat = h("div.pl-aggregator-chat", { "aria-live": "polite" });
    const g = grid(compass(), table(), travellers(), logbook(), fold("👑 Owner's desk", isOwner() ? "you hold the crown: the toll and the strays are yours" : "only the diamond's owner may pull these", "The route finder's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", desk()));
    g.classList.add("pl-aggregator-grid");
    root.append(g);
  },
};

// --- the compass ----------------------------------------------------------------------------------------
function compass() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? ethText(0.1) : "0.1", "aria-label": "Amount to trade", "data-tip": "How much to trade, in whole ETH (buying) or SEND (selling)" });
  const dirRow = h("div.row", { role: "radiogroup", "aria-label": "Direction" });
  const slipRow = h("div.row", { role: "radiogroup", "aria-label": "Slippage" });
  const needle = h("div.pl-aggregator-needle", { "aria-hidden": "true" });
  const dial = h("div.pl-aggregator-dial", { role: "img", "aria-label": "The compass" },
    h("span.pl-aggregator-pt.is-n", "⚖️ Split"), h("span.pl-aggregator-pt.is-w", "🔁 Pool"), h("span.pl-aggregator-pt.is-e", "🚀 Curve"), h("span.pl-aggregator-pt.is-s", "🚫"),
    needle, h("div.pl-aggregator-hub", { "aria-hidden": "true" }));
  const cards = h("div.pl-aggregator-cards");
  const verdict = h("div.pl-aggregator-verdict");
  const bar = h("div.station-actions");
  const drawDir = () => clear(dirRow, [["buy", "🪙 Buy SEND with ETH"], ["sell", "Ξ Sell SEND for ETH"]].map(([d, l]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(st.dir === d), "data-tip": l, onclick: () => ((st.dir = d), (amount.value = d === "buy" ? (NET.testnet ? ethText(0.1) : "0.1") : "1000000"), drawDir(), redraw()) }, l)));
  const drawSlip = () => clear(slipRow, [[50n, "0.5%"], [100n, "1%"], [300n, "3%"]].map(([b, l]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(st.slip === b), "data-tip": `Accept at most ${l} less than quoted (the floor the contract checks)`, onclick: () => ((st.slip = b), drawSlip(), redraw()) }, `slip ${l}`)));
  drawDir();
  drawSlip();
  const card = (title, icon, out, open, note, win) => h(`div.pl-aggregator-card${win ? ".is-win" : ""}${open ? "" : ".is-shut"}`, { "data-tip": note }, h("span.pl-aggregator-card-i", { "aria-hidden": "true" }, icon), h("b", title), h("strong", open && out ? amt(out, outTok(st.dir)) : open ? (title === "Split" ? "no gain" : "can't fill") : "closed"), h("small", note));
  let seq = 0;
  const redraw = async () => {
    const mine = ++seq;
    let a;
    try {
      a = wei(amount, "Amount");
    } catch (e) {
      clear(verdict, h("p.dim", e.message));
      return;
    }
    let q;
    try {
      q = await quote(st.dir, a);
    } catch (e) {
      if (mine === seq) clear(verdict, h("p.dim", "The compass can't read the venues right now."));
      return;
    }
    if (mine !== seq) return;
    st.last = q;
    const r = Number(q.route);
    needle.style.setProperty("--a", `${ANGLE[r]}deg`);
    dial.dataset.route = String(r);
    dial.setAttribute("aria-label", `The compass points to: ${ROUTE[r]}`);
    const o = outTok(st.dir);
    clear(cards,
      card("The pool", "🔁", q.ammOnlyOut, q.ammOpen, q.ammOpen ? `aggregatorQuote: all ${amt(q.net, inTok(st.dir))} through Riverside Market's pool` : "No SEND/ETH pool with liquidity (or it is paused)", r === 1),
      card("The curve", "🚀", q.curveOnlyOut, q.curveOpen, q.curveOpen ? `aggregatorQuote: all of it through sale #${q.saleId} on the Rocket Pad` : "No sale on the curve can take this side (none open, launched, full or paused)", r === 2),
      card("Split", "⚖️", q.splitOut, q.ammOpen && q.curveOpen, q.splitOut ? `${amt(q.splitAmmIn, inTok(st.dir))} to the pool + ${amt(q.splitCurveIn, inTok(st.dir))} to the curve, where both venues' prices meet` : "Splitting doesn't beat a single venue here", r === 3),
    );
    const min = (q.amountOut * (10000n - st.slip)) / 10000n;
    clear(verdict, r
      ? rewards([
          { icon: "🧭", text: `${ROUTE[r]}: ${amt(q.amountOut, o)}`, kind: "green" },
          { icon: "🎟️", text: `fee ${amt(q.fee, inTok(st.dir))} (${Number(q.feeBps) / 100}%)` },
          { icon: "🛡️", text: `floor ${amt(min, o)}`, kind: "ice" },
        ])
      : h("p.dim", ROUTE_TIP[0]));
    clear(bar, r
      ? verb(`${st.dir === "buy" ? "Buy" : "Sell"} SEND`, `${st.dir === "buy" ? "aggregatorBuySend(ethIn, minSendOut, maxFeeBps)" : "aggregatorSellSend(sendIn, minEthOut, maxFeeBps)"}: re-plans at the moment it runs, fills ${ROUTE[r].toLowerCase()} and refuses anything under your floor or above the toll you saw`, async () => travel(null, st.dir, wei(amount, "Amount"), st.slip), {
          icon: "🧭", big: true, kind: "gold", fn: st.dir === "buy" ? "AggregatorFacet.aggregatorBuySend" : "AggregatorFacet.aggregatorSellSend", xp: 30, sound: "swap", done: "Followed the compass",
          after: ({ r: rc }, b) => {
            const e = eventOf(rc, "AggregatorSwapped");
            if (!e) return;
            const hud = document.querySelector(st.dir === "buy" ? "#hud-send" : "#hud-eth");
            burst(b, { kind: st.dir === "buy" ? "coins" : "gems", count: 26 });
            if (hud) flyTo(b, hud, { icon: st.dir === "buy" ? "🪙" : "Ξ", count: 10 });
            floatText(b, `+${amt(e.amountOut, o)}`, { kind: "gain", big: true });
            pulse(dial);
            chat("sendy", Number(e.route) === 3 ? `Split it: ${amt(e.ammIn, inTok(st.dir))} through the pool and ${amt(e.curveIn, inTok(st.dir))} up the curve. ${amt(e.amountOut, o)} landed, more than either road alone.` : `Straight through ${ROUTE[Number(e.route)].toLowerCase()}: ${amt(e.amountOut, o)} landed.`);
          },
        })
      : h("div.row",
          goVerb("Open the pool →", "Walks to Riverside Market, where the first liquidity opens the SEND/ETH pool (or pour it at the surveyor's table here)", "amm", { big: true }),
          goVerb("Fuel a rocket →", "Walks to the Rocket Pad, where the owner opens a sale of SEND on the curve", "curve", { big: false, kind: "ghost" }),
        ));
  };
  amount.addEventListener("input", () => redraw());
  const body = live(async () => (redraw(), undefined));
  return station({
    icon: "🧭",
    title: "The compass",
    desc: "Pick a direction and an amount. The compass asks the pool and the curve what each would pay, works out whether splitting the trade beats both, and points to the best road.",
    wide: true,
    glow: true,
    children: [h("div.pl-aggregator-row", dial, h("div.stack", dirRow, h("label.field", "Amount", amount), presets(amount, [...[0.01, 0.1, 0.5].map((n) => (NET.testnet ? [ethText(n), ethText(n)] : [String(n), String(n)])), ["1M", "1000000"], ["10M", "10000000"]]), slipRow)), cards, verdict, st.chat, bar, body],
  });
}

// --- the surveyor's table: the venues ------------------------------------------------------------------------
function table() {
  const body = live(async () => {
    const pid = await tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n);
    let pool = null;
    if (pid) {
      const [t0, , r0, r1] = await view("AmmFacet", "ammReserves", [pid]);
      pool = t0 === ETH ? { eth: r0, send: r1 } : { eth: r1, send: r0 };
    }
    const n = await tryView("CurveViewFacet", "curveCount", [], 0n);
    const sale = n ? await view("CurveViewFacet", "curveAt", [n - 1n]) : null;
    return h("div.stack",
      h("div.pl-aggregator-venues",
        h("div.pl-aggregator-venue", h("b", "🔁 Riverside Market"), pool && pool.eth ? h("small", `${compact(pool.send)} SEND · ${fmtEth(pool.eth, 3)} · ${compact((pool.send * E18) / pool.eth)} SEND per ETH`) : h("small", "No pool yet")),
        h("div.pl-aggregator-venue", h("b", `🚀 Rocket Pad${sale ? ` · sale #${n - 1n}` : ""}`), sale
          ? sale.graduated
            ? h("small", "Launched into the pool: it trades there now")
            : h("div.stack", h("small", `${compact(sale.sendReserve)} SEND left on the curve · ${fmtEth(sale.ethReserve, 3)} raised`), meter({ label: "To launch", value: Number((sale.ethReserve * 1000n) / (sale.graduationEth || 1n)) / 10, max: 100, kind: "gold", text: `${fmtEth(sale.ethReserve, 3)} / ${fmtEth(sale.graduationEth, 2)}`, tip: "The buy that reaches the target launches the sale into the pool" }))
          : h("small", "No sale opened yet")),
      ),
    );
  });
  return station({
    icon: "🗺️",
    title: "The surveyor's table",
    desc: "The two venues the compass reads. The first liquidity opens the pool and sets its price; only the diamond's owner can fuel a rocket's sale.",
    children: [body],
    actions: [
      verb(NET.testnet ? `Pour 1.32M SEND + ${ethText(0.1)} ETH` : "Pour 132M SEND + 10 ETH", NET.testnet ? `AmmFacet.ammAddLiquidityEth: puts 1,320,000 SEND from your vault (topped up from your wallet) and ${ethText(0.1)} ETH from your wallet into the SEND/ETH pool for LP shares (the pool takes the pair at its own price and leaves the rest in your ledger)` : "AmmFacet.ammAddLiquidityEth: puts 132,000,000 SEND from your vault (topped up from your wallet) and 10 ETH from your wallet into the SEND/ETH pool, about 13.2M SEND per ETH, for LP shares", async () => {
        const s = sendAmt(132_000_000n, 1_320_000n);
        await ensureSend(s);
        return sendAs("AmmFacet", "ammAddLiquidityEth", [SEND, s, 0n, 0n, me()], { value: NET.testnet ? ethAmount(0.1) : 10n * E18, label: "Pours SEND and ETH into the pool" });
      }, { icon: "💧", kind: "ghost", xp: 15, sound: "pour", done: "Liquidity poured" }),
      verb("Fuel a sale: 100M SEND", "CurveFacet.curveOpenSale(100,000,000 SEND): puts treasury SEND on a new sale curve (your vault is topped up from your wallet). Only the diamond's owner may.", async () => {
        const s = 100_000_000n * E18;
        if (isOwner()) await ensureSend(s); // anyone else is refused: no deposit first for a call that can't succeed
        return sendAs("CurveFacet", "curveOpenSale", [s], { label: "Fuels a rocket" });
      }, { icon: "🚀", kind: "ghost", fn: "CurveFacet.curveOpenSale", xp: 15, sound: "launch", done: "A rocket is on the pad" }),
      goVerb("Riverside Market →", "Walks to the pool", "amm", { big: false, kind: "ghost" }),
      goVerb("Rocket Pad →", "Walks to the sale curve", "curve", { big: false, kind: "ghost" }),
    ],
  });
}

// --- the travellers ------------------------------------------------------------------------------------------
function travellers() {
  return station({
    icon: "🎒",
    title: "The travelers",
    desc: "The cast take the compass's road from their own accounts: Pepe buys SEND, Paper Hands sells it. Rugger thinks the toll should be higher.",
    actions: [
      verb(`Pepe buys ${amt(PEPE_ETH(), "ETH")} of SEND`, `Pepe calls aggregatorBuySend with ${amt(PEPE_ETH(), "ETH")} from his wallet, 1% slippage, along whatever road the compass picks`, () => travel(PEPE, "buy", PEPE_ETH(), 100n), {
        icon: "🐸", kind: "ghost", fn: "AggregatorFacet.aggregatorBuySend", xp: 10, sound: "swap", done: "Pepe bought SEND",
        after: ({ q }) => chat(PEPE, `Compass said ${ROUTE[Number(q.route)].toLowerCase()}. I said yes. I always say yes.`),
      }),
      verb(`Paper Hands sells ${compact(sendAmt(5_000_000n, 1_000_000n))} SEND`, `Paper Hands calls aggregatorSellSend with ${fmtSend(sendAmt(5_000_000n, 1_000_000n), 0)} (deposited from his wallet), 1% slippage`, () => travel(PAPER, "sell", sendAmt(5_000_000n, 1_000_000n), 100n), {
        icon: "🧻", kind: "ghost", fn: "AggregatorFacet.aggregatorSellSend", xp: 10, sound: "swap", done: "Paper Hands sold SEND",
        after: ({ q }) => chat(PAPER, `Out! Via ${ROUTE[Number(q.route)].toLowerCase()}. Was that the top? It's always the top.`),
      }),
      verb("Rugger raises the toll", "Rugger calls aggregatorSetFee(100): only the diamond's owner may set the toll, so the route finder refuses him", () => sendAs("AggregatorFacet", "aggregatorSetFee", [100n], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries to raise the toll` }), {
        icon: "🦹", kind: "ghost", fn: "AggregatorFacet.aggregatorSetFee", xp: 10, expectRevert: true, revertText: "The toll stays", done: "Rugger's toll grab",
      }),
    ],
  });
}

// --- the logbook ---------------------------------------------------------------------------------------------
function logbook() {
  const body = live(async () => {
    const c = await view("AggregatorViewFacet", "aggregatorConfig");
    const total = Number(c.swaps) || 1;
    return h("div.stack",
      h("div.pl-aggregator-stats",
        stat({ label: "Toll", value: `${Number(c.feeBps) / 100}%`, icon: "🎟️", kind: "gold", tip: `aggregatorConfig: at most ${Number(c.maxFeeBps) / 100}%` }),
        stat({ label: "Trips", value: String(c.swaps), icon: "🧭", tip: "aggregatorConfig.swaps" }),
      ),
      meter({ label: "🔁 Through the pool", value: Number(c.viaAmm), max: total, kind: "green", text: String(c.viaAmm), tip: "Trades the pool filled alone" }),
      meter({ label: "🚀 Up the curve", value: Number(c.viaCurve), max: total, kind: "gold", text: String(c.viaCurve), tip: "Trades the curve filled alone" }),
      meter({ label: "⚖️ Split", value: Number(c.viaSplit), max: total, kind: "ice", text: String(c.viaSplit), tip: "Trades split across both" }),
      rewards([
        { icon: "Ξ", text: `${fmtEth(c.ethIn, 3)} in → ${fmtSend(c.sendOut, 0)} out`, kind: "green" },
        { icon: "🪙", text: `${fmtSend(c.sendIn, 0)} in → ${fmtEth(c.ethOut, 4)} out`, kind: "ice" },
        { icon: "🏦", text: `tolls ${fmtEth(c.feesEth, 5)} + ${fmtSend(c.feesSend, 0)} to the treasury` },
      ]),
    );
  });
  return station({ icon: "📒", title: "The logbook", desc: "Every trip the compass sent, which road it took, and the toll it collected for the treasury.", children: [body] });
}

// --- the owner's desk ------------------------------------------------------------------------------------------
function desk() {
  const fee = h("input", { type: "number", min: 0, max: 1, step: 0.05, value: "0.25", "aria-label": "Toll in percent", "data-tip": "The route finder's toll, in percent (at most 1)" });
  const info = live(async () => {
    const c = await view("AggregatorViewFacet", "aggregatorConfig");
    const strays = await tryView("LedgerFacet", "balanceOf", [c.escrow, SEND], 0n);
    return h("small.mute", { "data-tip": "aggregatorConfig" }, `The route finder keeps nothing: its escrow ${String(c.escrow).slice(0, 10)}… is empty unless someone sends a stray (${fmtSend(strays, 0)} now). The split estimate assumes the pool keeps ${Number(c.ammKeepBps) / 100}% of an input; every plan is checked against the venues' own quotes.`);
  });
  return station({
    icon: "⚖️",
    title: "The toll booth",
    desc: "The owner sets the toll (at most 1%; traders name the most they accept, so a change never lands on a trade quoted before it) and returns anything sent to the escrow by mistake.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("label.field", "Toll (%)", fee), presets(fee, [["0%", "0"], ["0.25%", "0.25"], ["0.5%", "0.5"], ["1%", "1"]])],
    actions: [
      verb("Set the toll", "aggregatorSetFee(bps): the route finder's toll, at most 1%, at once. Only the diamond's owner may.", () => sendAs("AggregatorFacet", "aggregatorSetFee", [BigInt(Math.round(Number(fee.value) * 100))], { label: "Sets the route finder's toll" }), { icon: "🎟️", kind: "ghost", fn: "AggregatorFacet.aggregatorSetFee", xp: 10, done: "Toll set" }),
      verb("Drop 1,000 SEND in the escrow", "A plain ledger transfer (LedgerFacet.transfer) of 1,000 SEND into the route finder's escrow, which never keeps anything, so the sweep beside this can return it", async () => {
        const c = await view("AggregatorViewFacet", "aggregatorConfig");
        await ensureSend(1_000n * E18);
        return sendAs("LedgerFacet", "transfer", [c.escrow, SEND, 1_000n * E18], { label: "Drops SEND into the route finder's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "aggregatorSweepStranded(id, to): returns whatever reached the route finder's escrow to you. Only the diamond's owner may.", () => sendAs("AggregatorFacet", "aggregatorSweepStranded", [SEND, me()], { label: "Sweeps the route finder's escrow" }), { icon: "🧹", kind: "ghost", fn: "AggregatorFacet.aggregatorSweepStranded", xp: 10, sound: "coins", done: "Strays swept home" }),
    ],
  });
}
