// The Send DEX (amm), its price oracle (twap) and the fee router: a swap
// card with a live quote, price impact and slippage; LP add/remove with pool
// share; the x·y=k curve; oracle snapshots; and the fee jar's split.
import {
  C, CAST, E18, ETH, HOUR, SEND, ZERO,
  actions, amt, bar, bpsOf, card, castName, chip, chips, choice, doBtn, empty, ensureEth, ensureSend, eventOf, fields,
  fillBtn, fmtCur, fmtEth, fmtSend, h, integer, isOwner, kv, ledgerEth, ledgerSend, live, me, minus, moneyStrip, note, now,
  num, otherThan, ownerTools, pct, plus, price, reactive, resultBox, sendAs, setAmt, sig, span, sub, sym, tiles, timeBtn,
  tryView, view, watch, when, who, ethShortfall, peekBtn, strayBtn, fromChain, hasModule, msg, bal, makeId, KIND, isMe,
  castScale, ethAmount, ethText,
} from "./common.js";

const pathOf = (dir) => (dir === "buy" ? [ETH, SEND] : [SEND, ETH]);
const tokIn = (dir) => (dir === "buy" ? ETH : SEND);
const tokOut = (dir) => (dir === "buy" ? SEND : ETH);

/** The SEND/ETH pool id, or 0n when nobody has opened it. */
export const poolId = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
/** What opening the pool costs its opener now (ammOpeningFee, to the treasury): 0 once it exists, or on a diamond from before the fee. */
export const openingFee = async () => ((await poolId()) ? 0n : BigInt((await tryView("AmmViewFacet", "ammOpeningFee")) ?? 0n));
/** The pool struct (AmmViewFacet.ammPool) or null. */
export async function poolInfo() {
  const id = await poolId();
  if (!id) return null;
  return view("AmmViewFacet", "ammPool", [id]);
}
/** ETH and SEND reserves of a pool struct (token0 is ETH: ids sort 1 < 2). */
export const reservesOf = (p) => (p.token0 === ETH ? { eth: p.reserve0, send: p.reserve1 } : { eth: p.reserve1, send: p.reserve0 });

// --- the x·y=k curve ---------------------------------------------------------------------
function kCurve(eth, send, after) {
  const W = 320, H = 160, pad = 10;
  const x0 = num(eth), y0 = num(send);
  if (!(x0 > 0 && y0 > 0)) return null;
  const k = x0 * y0;
  const lo = x0 * 0.2, hi = x0 * 2.6;
  const ymin = k / hi, ymax = k / lo;
  const X = (x) => pad + ((x - lo) / (hi - lo)) * (W - 2 * pad);
  const Y = (y) => H - pad - ((y - ymin) / (ymax - ymin)) * (H - 2 * pad);
  const d = Array.from({ length: 81 }, (_, i) => lo + ((hi - lo) * i) / 80).map((x, i) => `${i ? "L" : "M"}${X(x).toFixed(1)},${Y(k / x).toFixed(1)}`).join(" ");
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
    return e;
  };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "fx-kcurve", role: "img", "aria-label": `The pool's curve x times y equals k, with the pool at ${sig(x0)} ETH and ${sig(y0)} SEND` });
  svg.append(el("path", { d: `M${pad},${pad} L${pad},${H - pad} L${W - pad},${H - pad}`, class: "fx-kaxes" }), el("path", { d, class: "fx-kline" }));
  let moved = false;
  if (after && after.eth > 0n && after.send > 0n) {
    const xa = num(after.eth), ya = num(after.send);
    if (xa > lo && xa < hi) {
      svg.append(el("line", { x1: X(x0), y1: Y(y0), x2: X(xa), y2: Y(ya), class: "fx-kmove" }), el("circle", { cx: X(xa), cy: Y(ya), r: 6, class: "fx-kafter" }));
      moved = true;
    }
  }
  svg.append(el("circle", { cx: X(x0), cy: Y(y0), r: 6, class: "fx-know" }));
  return h(
    "figure.fx-kfig",
    svg,
    h("figcaption.legend", h("span", h("i.fx-l1"), "the pool now"), moved ? h("span", h("i.fx-l3"), "after your trade") : null, h("span", "→ ETH in pool, ↑ SEND in pool, x·y = k")),
  );
}

// --- the swap card (direct AMM or through the fee router) ------------------------------------
function impactChip(bps) {
  const p = Number(bps) / 100;
  const kind = p < 1 ? "green" : p < 5 ? "gold" : "red";
  return chip(`${p.toFixed(2)}% impact`, kind, "How far your trade moves the price, on top of the fee. Bigger trades move a constant-product pool further.");
}

export function swapCard({ router = false } = {}) {
  const st = { dir: "buy", mode: "in", slip: 100n, wallet: false };
  const amount = amt("You pay", ethText(0.1), "How much you put in, in whole tokens");
  const label = amount.el.firstChild;
  const balLine = h("div.dim.fx-small");
  const res = resultBox();
  let last = null; // the latest quote, for the button

  const quote = reactive(async () => {
    label.textContent = st.mode === "in" ? `You pay (${sym(tokIn(st.dir))})` : `You get (${sym(tokOut(st.dir))})`;
    const id = await poolId();
    const [bIn, bOut] = await Promise.all([bal(tokIn(st.dir)), bal(tokOut(st.dir))]);
    balLine.textContent = `In your ledger: ${fmtCur(bIn, tokIn(st.dir), 4)} · ${fmtCur(bOut, tokOut(st.dir), 4)}`;
    last = null;
    if (!id) return msg("warn", "No pool yet", "Nobody has opened the SEND/ETH pool. Plant it in the liquidity card below.");
    const pe = await view("AmmViewFacet", "ammPool", [id]);
    if (!pe.reserve0 || !pe.reserve1) return msg("warn", "The pool is empty", "Add the first liquidity before anyone can trade.");
    const a = amount.safe();
    if (a <= 0n) return note("Type an amount to see a live quote.");
    const path = pathOf(st.dir);
    const spot = await view("AmmViewFacet", "ammSpotPrice", [path[0], path[1]]);
    const p = await view("AmmViewFacet", "ammPool", [id]);
    const r = reservesOf(p);
    let pay, get, fee = 0n, feeBps = 0n, min, maxIn;
    if (router) {
      const q = await view("FeeRouterFacet", "feeRouterQuote", [path, a]);
      pay = a;
      get = q.amountOut;
      fee = q.fee;
      feeBps = q.feeBps;
      min = minus(get, st.slip);
    } else if (st.mode === "in") {
      pay = a;
      get = await view("AmmFacet", "ammQuoteExactIn", [path, a]);
      min = minus(get, st.slip);
    } else {
      get = a;
      pay = await view("AmmFacet", "ammQuoteExactOut", [path, a]);
      maxIn = plus(pay, st.slip);
    }
    // price impact: what the pool pays vs the spot price, after its 0.3% fee
    const ideal = (pay * spot) / E18;
    const routerFeeOnIn = router && st.dir === "buy" ? fee : 0n;
    const idealAfterFee = ((ideal - (routerFeeOnIn * spot) / E18) * 997n) / 1000n;
    const gotBeforeRouterFee = router && st.dir === "sell" ? get + fee : get;
    const impact = idealAfterFee > 0n && gotBeforeRouterFee < idealAfterFee ? ((idealAfterFee - gotBeforeRouterFee) * 10000n) / idealAfterFee : 0n;
    // where the pool ends up
    const inEth = st.dir === "buy";
    const after = inEth ? { eth: r.eth + pay - routerFeeOnIn, send: r.send - get } : { eth: r.eth - gotBeforeRouterFee, send: r.send + pay };
    last = { path, pay, get, min, maxIn, fee };
    const ownLedger = st.mode === "in" ? bIn : bIn;
    const short = !st.wallet && ownLedger < (maxIn ?? pay);
    return h(
      "div.stack",
      h(
        "div.fx-quote",
        h("div.fx-qbig", h("span", st.mode === "in" ? "You get about" : "You pay about"), h("b", st.mode === "in" ? fmtCur(get, tokOut(st.dir), 6) : fmtCur(pay, tokIn(st.dir), 6))),
        kv([
          ["Spot price", st.dir === "buy" ? `1 ETH = ${price(spot)} SEND` : `1 SEND = ${price(spot)} ETH`, "The pool's price right now, before your trade"],
          ["Pool fee", "0.3% (0.25% to LPs, 0.05% to the treasury)", "Taken from what you put in, as in Uniswap V2"],
          router ? ["Router fee", `${fmtEth(fee, 6)} (${pct(feeBps)})`, "The fee router's cut, always in ETH: it goes to referrers, stakers, POL and the treasury"] : null,
          st.mode === "in" || router ? ["Minimum you accept", fmtCur(min, tokOut(st.dir), 6), "If the price moves against you by more than your slippage, the swap reverts instead"] : ["Most you pay", fmtCur(maxIn, tokIn(st.dir), 6), "If the price moves against you by more than your slippage, the swap reverts instead"],
        ]),
        h("div.row", impactChip(impact), impact > 1500n ? chip("⚠️ big trade for this pool", "red", "More than 15% price impact: you would pay far over spot") : null),
      ),
      kCurve(r.eth, r.send, after),
      short ? msg("warn", "Not enough in your ledger", `You have ${fmtCur(bIn, tokIn(st.dir), 4)}. Deposit above${tokIn(st.dir) === ETH ? ", or tick \"pay from wallet\"" : ""}.`) : null,
    );
  });
  watch(quote, amount);

  const dirChips = chips(
    [
      { value: "buy", label: "🌾 Buy SEND with ETH", tip: "ETH in, SEND out" },
      { value: "sell", label: "💎 Sell SEND for ETH", tip: "SEND in, ETH out" },
    ],
    st.dir,
    (v) => {
      st.dir = v;
      amount.input.value = v === "buy" ? (st.mode === "in" ? ethText(0.1) : "1000000") : st.mode === "in" ? "1000000" : ethText(0.05);
      quote.now();
    },
  );
  const modeChips = router
    ? null
    : chips(
        [
          { value: "in", label: "Exact in", tip: "You fix what you pay; the pool decides what you get (ammSwapExactIn)" },
          { value: "out", label: "Exact out", tip: "You fix what you get; the pool decides what you pay (ammSwapExactOut)" },
        ],
        st.mode,
        (v) => {
          st.mode = v;
          amount.input.value = st.dir === "buy" ? (v === "in" ? ethText(0.1) : "1000000") : v === "in" ? "1000000" : ethText(0.05);
          quote.now();
        },
      );
  const slipChips = chips(
    [
      { value: 50n, label: "0.5%" },
      { value: 100n, label: "1%" },
      { value: 300n, label: "3%" },
    ],
    st.slip,
    (v) => {
      st.slip = v;
      quote.now();
    },
    (it) => `Slippage ${it.label}: the swap reverts if the price moves against you by more than this before it lands`,
  );
  const walletBox = h("input", { type: "checkbox", "data-tip": "Pay the ETH from your wallet with the call (msg.value) instead of your ledger ETH; anything unused stays in your ledger", "aria-label": "Pay ETH from wallet" });
  walletBox.addEventListener("change", () => {
    st.wallet = walletBox.checked;
    quote.now();
  });
  const maxBtn = fillBtn("Max", "Fills in your whole ledger balance of the token you pay", async () => {
    const b = await bal(tokIn(st.dir));
    if (st.mode === "out") return;
    setAmt(amount, b);
  });

  const go = doBtn(
    router ? "🔁 Swap through the router" : "🔁 Swap",
    router ? "Swaps on the SEND/ETH pool through the fee router (feeRouterSwap): you pay its fee, which feeds referrers, stakers and POL" : "Swaps on the SEND/ETH pool at the quote above, protected by your slippage (ammSwapExactIn / ammSwapExactOut / their ETH-from-wallet versions)",
    async () => {
      const { path, pay, get, min, maxIn } = last;
      const ethIn = path[0] === ETH;
      let r;
      if (router) {
        const value = ethIn && st.wallet ? pay : 0n;
        const cfg = await view("FeeRouterAdminFacet", "feeRouterConfig");
        r = await sendAs("FeeRouterFacet", "feeRouterSwap", [path, pay, min, me(), cfg.maxFeeBps], { value, label: "Swap through the fee router" });
        const e = eventOf(r, "FeeRouterSwapExecuted");
        res.show("win", "Swapped", `You paid ${fmtCur(e.amountIn, path[0], 6)} and got ${fmtCur(e.amountOut, path[1], 6)}. Router fee: ${fmtEth(e.fee, 6)}.`);
      } else if (st.mode === "in") {
        r = ethIn && st.wallet ? await sendAs("AmmFacet", "ammSwapExactEthIn", [path, min, me()], { value: pay, label: "Swap ETH from wallet" }) : await sendAs("AmmFacet", "ammSwapExactIn", [path, pay, min, me()], { label: "Swap" });
      } else {
        r = ethIn && st.wallet ? await sendAs("AmmFacet", "ammSwapEthForExactOut", [path, get, me()], { value: maxIn, label: "Buy exact SEND with wallet ETH" }) : await sendAs("AmmFacet", "ammSwapExactOut", [path, get, maxIn, me()], { label: "Swap for an exact amount" });
      }
      if (!router) {
        const e = eventOf(r, "AmmSwap");
        const ethMoved = e.amount0In > 0n ? e.amount0In : e.amount0Out;
        const sendMoved = e.amount1In > 0n ? e.amount1In : e.amount1Out;
        res.show("win", "Swapped", ethIn ? `You paid ${fmtEth(ethMoved, 6)} and got ${fmtSend(sendMoved, 4)}.` : `You paid ${fmtSend(sendMoved, 4)} and got ${fmtEth(ethMoved, 6)}.`);
      }
      return r;
    },
    {
      xp: 25,
      quest: "swap",
      sound: "swap",
      check: async () => {
        await quote.now();
        if (!last) return quote.error ? `No quote: ${quote.error}` : "Type an amount first (and make sure the pool is open).";
      },
    },
  );
  return card(
    router ? "🧾" : "🔁",
    router ? "Swap through the fee router" : "Swap",
    note(router ? "The router takes its fee in ETH, then trades on the same SEND/ETH pool. If you have a referrer, they earn a share of that fee." : "Constant-product trading on the SEND/ETH pool, as in Uniswap V2. The quote below is read from the chain as you type."),
    h("div.stack", dirChips, modeChips, h("div.row.top", h("div", { style: { flex: "1 1 200px" } }, amount.el), h("div.row", { style: { alignSelf: "end" } }, maxBtn)), balLine, h("div.row", h("span.dim", "Slippage"), slipChips), h("label.row.fx-check", walletBox, "Pay ETH from my wallet with the call")),
    quote.el,
    actions(go),
    res.el,
  );
}

// --- AMM: pool card, liquidity, cast, keeper, owner ----------------------------------------
function poolCard() {
  return live(async () => {
    const id = await poolId();
    if (!id) return card("🌱", "The SEND/ETH pool", msg("warn", "Not planted yet", "Every Valley trade runs through one pool: SEND against ETH. Open it in the liquidity card: the first deposit sets the starting price."));
    const p0 = await view("AmmViewFacet", "ammPool", [id]);
    if (!p0.reserve0 || !p0.reserve1) return card("🌱", `Pool #${id}: SEND/ETH`, msg("warn", "Open, but empty", "The pool exists with nothing in it yet. Add the first SEND and ETH in the liquidity card: that deposit sets the starting price."));
    const [p, mine, spot, cfg, t] = await Promise.all([p0, view("AmmViewFacet", "ammPositionsOf", [me()]), view("AmmViewFacet", "ammSpotPrice", [SEND, ETH]), view("AmmViewFacet", "ammConfig"), now()]);
    const r = reservesOf(p);
    const pos = mine.find((x) => x.poolId === id);
    const share = pos && p.totalSupply ? bpsOf(pos.liquidity, p.totalSupply) : 0n;
    return card(
      "🌾",
      `Pool #${id}: SEND/ETH ${p.disabled ? "⛔ disabled" : ""}`,
      tiles([
        { k: "SEND in pool", v: fmtSend(r.send, 0), tip: "The pool's SEND reserve" },
        { k: "ETH in pool", v: fmtEth(r.eth, 4), tip: "The pool's ETH reserve" },
        { k: "1 SEND", v: `${price(spot)} ETH`, small: true, tip: "Spot price from the reserves (ammSpotPrice)" },
        { k: "1 ETH", v: `${price(r.send * E18 / (r.eth || 1n))} SEND`, small: true, tip: "The same price the other way round" },
        { k: "Your share", v: pct(share), tip: pos ? `${fmtAmountLp(pos.liquidity)} of ${fmtAmountLp(p.totalSupply)} LP shares` : "You hold no LP shares" },
        { k: "Your SEND + ETH", v: pos ? `${fmtSend(pos.amount1 ?? 0n, 0)} + ${fmtEth(pos.amount0 ?? 0n, 4)}` : "—", small: true, tip: "What your LP shares are worth in the pool now (ammPositionsOf)" },
      ]),
      h("div.row", { style: { marginTop: "0.6rem" } }, chip(`${pct(cfg.feeBps)} fee`, "green", `The Uniswap V2 fee: ${pct(cfg.lpFeeBps)} to LPs, ${pct(cfg.protocolFeeBps)} to the treasury (1/6 of fee growth, minted as LP)`), chip(`Opened ${when(p.createdAt, t, { past: true })}`, "", "When the pool was created")),
      kCurve(r.eth, r.send),
    );
  });
}
const fmtAmountLp = (x) => `${sig(num(x))}`;

function liquidityCard() {
  const sendF = amt("SEND", "10000000", "SEND to deposit, in whole tokens (at the real price, about 10,000,000 SEND per ETH)");
  const ethF = amt("ETH", "1", "ETH to deposit, in whole tokens");
  const st = { slip: 100n, pctOut: 50n };
  const addRes = resultBox();
  let addQ = null, remQ = null;

  const addQuote = reactive(async () => {
    const id = await poolId();
    const a = sendF.safe(), b = ethF.safe();
    addQ = null;
    if (a <= 0n || b <= 0n) return note("Type both amounts to see what you would deposit.");
    const q = await view("AmmViewFacet", "ammQuoteAddLiquidity", [SEND, ETH, a, b]);
    let shareAfter = 10000n;
    if (id) {
      const p = await view("AmmViewFacet", "ammPool", [id]);
      const myLp = await bal(makeId(KIND.LP, id));
      shareAfter = bpsOf(myLp + q.liquidity, p.totalSupply + q.liquidity);
    }
    addQ = { a: q.amountA, b: q.amountB };
    return kv([
      ["Deposits", `${fmtSend(q.amountA, 2)} + ${fmtEth(q.amountB, 6)}`, "The pool takes both at its current ratio; the rest stays in your ledger"],
      ["LP shares minted", sig(num(q.liquidity)), "Your claim on the pool (ledger id LP #pool)"],
      ["Your share after", pct(shareAfter), "Your part of the pool once this lands"],
      id ? null : ["First deposit", "sets the price; 1,000 wei of LP is locked forever", "MINIMUM_LIQUIDITY, as in Uniswap V2"],
    ]);
  });
  watch(addQuote, sendF, ethF);

  const addCheck = async () => {
    await addQuote.now();
    if (!addQ) return addQuote.error ? `No quote: ${addQuote.error}` : "Type both amounts first.";
  };
  const match = fillBtn("⚖️ Match the pool", "Sets the ETH amount to match your SEND at the pool's current ratio", async () => {
    const p = await poolInfo();
    if (!p) return;
    const r = reservesOf(p);
    if (r.send) setAmt(ethF, (sendF.safe() * r.eth) / r.send);
  });

  const add = doBtn("💧 Add liquidity", "Deposits SEND and ETH from your ledger into the pool for LP shares (ammAddLiquidity). Opens the pool if it does not exist yet, for the 0.006 ETH opening fee from your ledger ETH.", async () => {
    const r = await sendAs("AmmFacet", "ammAddLiquidity", [SEND, ETH, sendF.read(), ethF.read(), minus(addQ.a, st.slip), minus(addQ.b, st.slip), me()], { label: "Add liquidity" });
    const e = eventOf(r, "AmmMint");
    addRes.show("win", "Liquidity added", `${fmtEth(e.amount0, 6)} and ${fmtSend(e.amount1, 2)} went in; you got ${sig(num(e.liquidity))} LP shares.`);
    return r;
  }, { xp: 40, quest: "lp", sound: "coin", check: addCheck });
  const addEth = doBtn("💧 Add, ETH from wallet", "Same deposit, but the ETH comes from your wallet with the call; unused ETH stays in your ledger (ammAddLiquidityEth)", async () => {
    const r = await sendAs("AmmFacet", "ammAddLiquidityEth", [SEND, sendF.read(), minus(addQ.a, st.slip), minus(addQ.b, st.slip), me()], { value: ethF.read() + (await openingFee()), label: "Add liquidity (wallet ETH)" });
    const e = eventOf(r, "AmmMint");
    addRes.show("win", "Liquidity added", `${fmtEth(e.amount0, 6)} and ${fmtSend(e.amount1, 2)} went in; you got ${sig(num(e.liquidity))} LP shares.`);
    return r;
  }, { xp: 40, quest: "lp", sound: "coin", kind: "ghost", check: addCheck });
  const create = doBtn("🌱 Open an empty pool", "Creates the SEND/ETH pool with no liquidity (ammCreatePool), for the 0.006 ETH opening fee to the treasury (ammOpeningFee). Anyone may; only SEND/ETH is allowed.", async () => sendAs("AmmFacet", "ammCreatePool", [SEND, ETH], { value: await ethShortfall(await openingFee()), label: "Create the SEND/ETH pool" }), { xp: 20, kind: "ghost" });

  const remQuote = reactive(async () => {
    const id = await poolId();
    remQ = null;
    if (!id) return note("No pool yet.");
    const lp = await bal(makeId(KIND.LP, id));
    if (lp === 0n) return note("You hold no LP shares to remove.");
    const liq = (lp * st.pctOut) / 100n;
    const q = await view("AmmViewFacet", "ammQuoteRemoveLiquidity", [SEND, ETH, liq]);
    remQ = { liq, a: q.amountA, b: q.amountB };
    return kv([
      ["LP shares burned", `${sig(num(liq))} of ${sig(num(lp))}`, "LP shares you give back"],
      ["You get back", `${fmtSend(q.amountA, 2)} + ${fmtEth(q.amountB, 6)}`, "Your share of both reserves now (ammQuoteRemoveLiquidity)"],
    ]);
  });
  const pctChips = chips(
    [25n, 50n, 75n, 100n].map((v) => ({ value: v, label: `${v}%` })),
    st.pctOut,
    (v) => {
      st.pctOut = v;
      remQuote.now();
    },
    (it) => `Remove ${it.label} of your LP shares`,
  );
  const remove = doBtn("🏃 Remove liquidity", "Burns that part of your LP shares for SEND and ETH (ammRemoveLiquidity). Always open, even while paused.", async () => {
    const r = await sendAs("AmmFacet", "ammRemoveLiquidity", [SEND, ETH, remQ.liq, minus(remQ.a, st.slip), minus(remQ.b, st.slip), me()], { label: "Remove liquidity" });
    const e = eventOf(r, "AmmBurn");
    addRes.show("win", "Liquidity removed", `You got ${fmtEth(e.amount0, 6)} and ${fmtSend(e.amount1, 2)} back.`);
    return r;
  }, { xp: 25, sound: "cashout", kind: "gold", check: async () => {
    await remQuote.now();
    if (!remQ) return "You hold no LP shares in this pool.";
  } });

  return card(
    "💧",
    "Liquidity",
    note("Deposit both sides at the pool's ratio to earn 0.25% of every trade. Your LP shares are a ledger token you can see in the token cards."),
    sub("Add"),
    fields(sendF, ethF),
    h("div.row", match),
    addQuote.el,
    actions(add, addEth, create),
    sub("Remove"),
    pctChips,
    remQuote.el,
    actions(remove),
    addRes.el,
  );
}

/** A cast member trades: tops up their ledger from their wallet, then swaps exact in at 3% slippage. */
export async function castSwap(i, dir, amountIn, { router = false } = {}) {
  const from = C.accounts[i];
  const path = pathOf(dir);
  if (dir === "buy") await ensureEth(amountIn, from);
  else await ensureSend(amountIn, from);
  if (router) {
    const q = await view("FeeRouterFacet", "feeRouterQuote", [path, amountIn]);
    const cfg = await view("FeeRouterAdminFacet", "feeRouterConfig");
    return sendAs("FeeRouterFacet", "feeRouterSwap", [path, amountIn, minus(q.amountOut, 300n), from, cfg.maxFeeBps], { from, label: `${castName(i)} swaps through the router` });
  }
  const out = await view("AmmFacet", "ammQuoteExactIn", [path, amountIn]);
  return sendAs("AmmFacet", "ammSwapExactIn", [path, amountIn, minus(out, 300n), from], { from, label: `${castName(i)} swaps` });
}

function castMarket() {
  const res = resultBox();
  const scene = (i, text, dir, wei, extra = {}) =>
    doBtn(`${castName(i)} ${text}`, `${CAST[i].name()} trades from their own account (topping up their ledger from their own wallet first). It moves the price for everyone.`, async () => {
      const r = await castSwap(i, dir, wei, extra);
      const e = eventOf(r, "AmmSwap");
      const ethMoved = e.amount0In > 0n ? e.amount0In : e.amount0Out;
      const sendMoved = e.amount1In > 0n ? e.amount1In : e.amount1Out;
      res.show("win", `${castName(i)} traded`, dir === "buy" ? `Paid ${fmtEth(ethMoved, 4)} for ${fmtSend(sendMoved, 0)}.` : `Sold ${fmtSend(sendMoved, 0)} for ${fmtEth(ethMoved, 5)}.`);
      return r;
    }, { xp: 15, sound: "swap", kind: "ghost", check: async () => ((await poolId()) ? null : "Open the pool first."), ...extra });
  const lp = (i) =>
    doBtn(`${castName(i)} adds liquidity`, `${CAST[i].name()} deposits ${fmtSend(castScale(5_000_000n * E18), 0)} and matching ETH from their own account`, async () => {
      const from = C.accounts[i];
      const p = await poolInfo();
      const r0 = reservesOf(p);
      const s = castScale(5_000_000n * E18);
      const e = (s * r0.eth) / r0.send + 1n;
      await ensureSend(s, from);
      await ensureEth(e + (await openingFee()), from);
      const r = await sendAs("AmmFacet", "ammAddLiquidity", [SEND, ETH, s, e, minus(s, 300n), minus(e, 300n), from], { from, label: `${castName(i)} adds liquidity` });
      res.show("win", `${castName(i)} joined the pool`, `Minted ${sig(num(eventOf(r, "AmmMint").liquidity))} LP shares.`);
      return r;
    }, { xp: 15, sound: "coin", kind: "ghost", check: async () => ((await poolId()) ? null : "Open the pool first.") });
  return card(
    "🎭",
    "The cast trades too",
    note("Each button is a real trade from that character's own account. Use them to move the price, then watch your quote, the oracle and the curve react."),
    h("div.row", scene(otherThan(3), "panic-sells 2,000,000 SEND", "sell", 2_000_000n * E18), scene(otherThan(4), `buys with ${ethText(0.2)} ETH`, "buy", ethAmount(0.2)), scene(otherThan(7), `apes ${ethText(0.05)} ETH`, "buy", ethAmount(0.05)), lp(otherThan(5))),
    res.el,
  );
}

function keeperCard() {
  const res = resultBox();
  return card(
    "🧹",
    "Keeper jobs",
    note("Anyone may do these. Harvest mints the treasury's 0.05% (1/6 of fee growth) as LP, at most every 5 minutes. Skim pays out tokens that reached the AMM's escrow by a plain transfer."),
    live(async () => {
      const id = await poolId();
      if (!id) return empty("No pool yet.");
      const [p, cfg, t, accE, accS] = await Promise.all([view("AmmViewFacet", "ammPool", [id]), view("AmmViewFacet", "ammConfig"), now(), view("AmmViewFacet", "ammAccounted", [ETH]), view("AmmViewFacet", "ammAccounted", [SEND])]);
      const next = Number(p.lastHarvestAt) + Number(cfg.harvestInterval);
      return kv([
        ["Treasury LP waiting", sig(num(p.pendingProtocolFeeLp)), "LP the next harvest would mint to the treasury"],
        ["Next harvest", p.lastHarvestAt ? when(next, t) : "ready now", "At most once every 5 minutes"],
        ["ETH: reserves / escrow", `${fmtEth(accE.reserves, 6)} / ${fmtEth(accE.escrowBalance, 6)}`, "ammAccounted: what the pools count vs what the escrow holds"],
        ["SEND: reserves / escrow", `${fmtSend(accS.reserves, 2)} / ${fmtSend(accS.escrowBalance, 2)}`, "Any excess is skimmable"],
      ]);
    }),
    actions(
      doBtn("🌾 Harvest protocol fee", "Mints the treasury's protocol-fee LP for the pool (ammHarvest)", async () => {
        const r = await sendAs("AmmAdminFacet", "ammHarvest", [await poolId()], { label: "Harvest the protocol fee" });
        const e = eventOf(r, "AmmProtocolFeeHarvested");
        res.show("win", "Harvested", `${sig(num(e?.lpMinted ?? 0n))} LP minted to the treasury.`);
        return r;
      }, { xp: 15, kind: "ghost" }),
      doBtn("🧲 Skim stray SEND", "Pays you any SEND in the AMM escrow above the reserves (ammSkim)", () => sendAs("AmmAdminFacet", "ammSkim", [SEND, me()], { label: "Skim SEND" }), { xp: 10, kind: "ghost" }),
      doBtn("🧲 Skim stray ETH", "Pays you any ETH in the AMM escrow above the reserves (ammSkim)", () => sendAs("AmmAdminFacet", "ammSkim", [ETH, me()], { label: "Skim ETH" }), { xp: 10, kind: "ghost" }),
      strayBtn("🪙 Drop 10,000 SEND in", async () => (await view("AmmViewFacet", "ammConfig")).escrow, async () => SEND, async () => 10_000n * E18, "10,000 SEND"),
    ),
    res.el,
  );
}

function ammInternals() {
  return h(
    "details.card.flat",
    h("summary", { "data-tip": "The pool list, cumulative prices, config and breakers as the chain reports them" }, "🔬 Pool internals"),
    live(async () => {
      const [n, cfg, ofSend, blockedS, blockedE] = await Promise.all([view("AmmViewFacet", "ammPoolCount"), view("AmmViewFacet", "ammConfig"), view("AmmViewFacet", "ammPoolsOfToken", [SEND]), view("AmmViewFacet", "ammIsTokenBlocked", [SEND]), view("AmmViewFacet", "ammIsTokenBlocked", [ETH])]);
      const rows = [];
      for (let i = 0n; i < n; i++) {
        const p = await view("AmmViewFacet", "ammPoolAt", [i]);
        const [res, cum, lpId] = await Promise.all([view("AmmFacet", "ammReserves", [p.poolId]), view("AmmViewFacet", "ammCumulativePrices", [p.poolId]), view("AmmFacet", "ammLpTokenId", [p.poolId])]);
        rows.push(
          kv([
            [`Pool #${p.poolId}`, `token ${res.token0} / token ${res.token1}`, "ammPoolAt + ammReserves"],
            ["LP ledger id", `0x${lpId.toString(16)}`, "ammLpTokenId: kind LP (top byte 1), sub-id = pool id"],
            ["Cumulative prices", `${sig(Number(cum.price0Cumulative) / 2 ** 112)} · ${sig(Number(cum.price1Cumulative) / 2 ** 112)}`, "UQ112x112 × seconds, read by the TWAP (ammCumulativePrices)"],
            ["k at last mint/burn", sig(num(p.kLast, 36)), "kLast, for the protocol fee"],
          ]),
        );
      }
      return h(
        "div.stack",
        kv([
          ["Pools", `${n} (SEND is in ${ofSend.length})`, "ammPoolCount / ammPoolsOfToken"],
          ["Min liquidity locked", `${cfg.minimumLiquidity} wei`, "Locked in the keyless dead escrow at the first deposit"],
          ["Max path", `${cfg.maxPathLength} tokens`, "Multi-hop routes are supported, though only SEND/ETH exists"],
          ["Paused", cfg.paused ? "yes" : "no", "The module pause stops trades and deposits, never withdrawals"],
          ["Blocked", `SEND ${blockedS ? "yes" : "no"} · ETH ${blockedE ? "yes" : "no"}`, "ammIsTokenBlocked"],
          ["Treasury", who(cfg.treasury), "Receives the protocol fee"],
        ]),
        rows,
      );
    }),
  );
}

export function ammPanel(root) {
  root.append(
    moneyStrip(),
    h("div.grid.cols-2", h("div.stack", poolCard(), castMarket()), swapCard()),
    h("div.grid.cols-2", liquidityCard(), h("div.stack", keeperCard(), ammInternals())),
    ownerTools(
      "DEX breakers",
      note("Instant owner switches. A disabled pool or a blocked token stops swaps, deposits and harvests; withdrawals stay open."),
      live(async () => {
        const id = await poolId();
        if (!id) return empty("No pool yet.");
        const p = await view("AmmViewFacet", "ammPool", [id]);
        const [bs, be] = await Promise.all([view("AmmViewFacet", "ammIsTokenBlocked", [SEND]), view("AmmViewFacet", "ammIsTokenBlocked", [ETH])]);
        return actions(
          doBtn(p.disabled ? "✅ Enable the pool" : "⛔ Disable the pool", "Flips the pool's breaker (ammSetPoolDisabled)", () => sendAs("AmmAdminFacet", "ammSetPoolDisabled", [id, !p.disabled]), { xp: 10, kind: p.disabled ? "primary" : "danger" }),
          doBtn(bs ? "✅ Unblock SEND" : "⛔ Block SEND", "Blocks or unblocks SEND in every pool (ammSetTokenBlocked)", () => sendAs("AmmAdminFacet", "ammSetTokenBlocked", [SEND, !bs]), { xp: 10, kind: "ghost" }),
          doBtn(be ? "✅ Unblock ETH" : "⛔ Block ETH", "Blocks or unblocks ETH in every pool (ammSetTokenBlocked)", () => sendAs("AmmAdminFacet", "ammSetTokenBlocked", [ETH, !be]), { xp: 10, kind: "ghost" }),
        );
      }),
    ),
  );
}

// --- TWAP -------------------------------------------------------------------------------------------
export const TWAP_STATUS = ["Ready", "Unknown pool", "Pool disabled", "Invalid amount", "Period too long (max 12 h)", "Pool below the liquidity floor", "Not enough observations in that window", "A window end is a bypassed observation (bootstrap or a big price step)", "Stale: no observation in 2 h", "Window too wide: a gap in updates", "Not a token of this pool"];

function ring(list, max = 48) {
  return h(
    "div.fx-ring",
    { role: "img", "aria-label": `${list.length} of ${max} observation slots used` },
    Array.from({ length: max }, (_, i) => {
      const o = list[i];
      return h(`span.fx-slot${o ? (o.bypassed ? ".bypass" : ".on") : ""}${i === list.length - 1 ? ".newest" : ""}`, { "data-tip": o ? `Observation ${i + 1}${o.bypassed ? " (bypassed: not used as an average end)" : ""}` : "Empty slot" });
    }),
  );
}

export function twapPanel(root) {
  const res = resultBox();
  const amountF = amt("Amount", "1000000", "How much to price");
  const tokenF = choice("Of", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "Which token you are pricing");
  const periodF = choice("Averaged over", [{ value: 1800n, label: "30 minutes" }, { value: 900n, label: "15 minutes" }, { value: 3600n, label: "1 hour" }, { value: 43200n, label: "12 hours (max)" }], "The averaging window");

  const state = live(async () => {
    const id = await poolId();
    if (!id) return msg("warn", "No pool to watch", "Open the SEND/ETH pool on the DEX first. The oracle reads its cumulative prices.");
    const [o, list, cfg, t, latest, can, pool] = await Promise.all([view("TwapFacet", "twapOracle", [id]), view("TwapFacet", "twapObservations", [id]), view("TwapFacet", "twapConfig"), now(), view("TwapFacet", "twapLatest", [id]), view("TwapFacet", "twapCanUpdate", [id]), view("AmmViewFacet", "ammPool", [id])]);
    const floorOk = o.liquidity >= o.minLiquidity;
    const quiet = t - Number(pool.blockTimestampLast) > Number(cfg.maxBridgingGap);
    return h(
      "div.stack",
      h("div.row", chip(Number(o.consultStatus) === 0 ? "✅ Oracle answering" : `⏳ ${TWAP_STATUS[o.consultStatus] ?? "status " + o.consultStatus}`, Number(o.consultStatus) === 0 ? "green" : "gold", "Whether a 30-minute average can be read right now"), o.ownerOnlyNext ? chip("👑 Bootstrap: owner's turn", "gold", "Observations 1-4 are the owner's to write; 1-3 are bypassed") : null, chip(`${o.count}/48 slots`, "ice", "The ring keeps the 48 newest observations")),
      ring([...list]),
      tiles([
        { k: "Next snapshot", v: can.ok ? "ready now" : when(can.readyAt, t), small: true, tip: "Observations are at least 15 minutes apart (twapCanUpdate)" },
        { k: "Newest", v: latest.exists ? when(latest.obs.timestamp, t, { past: true }) : "none", small: true, tip: "twapLatest: averages refuse to answer once this is over 2 h old" },
        { k: "Update fee", v: fmtEth(cfg.updateFee, 5), small: true, tip: cfg.updateFeeConfigured ? "Set by the owner" : "The source's minimum until the owner sets one" },
        { k: "Liquidity floor", v: floorOk ? "cleared" : "below", small: true, tip: `√(r0·r1) is ${sig(num(o.liquidity))}; the floor is ${sig(num(o.minLiquidity))}` },
      ]),
      bar(o.minLiquidity ? Math.min(100, (num(o.liquidity) / num(o.minLiquidity)) * 100) : 100, floorOk ? "" : "gold", "Pool depth against the oracle's liquidity floor"),
      quiet
        ? msg("warn", `No trade for ${span(t - Number(pool.blockTimestampLast))}`, "A pool untouched for over 2 hours integrates a price nobody arbitraged, so every snapshot is bypassed until someone trades. Make a trade (or have the cast make one), then snapshot.")
        : note(`Last trade ${when(pool.blockTimestampLast, t, { past: true })}: snapshots can be clean.`),
      list.length
        ? h(
            "div.fx-obs",
            [...list]
              .slice(-6)
              .reverse()
              .map((x, i) => h("div.row.between", h("span", `#${list.length - i}`), h("span.dim", when(x.timestamp, t, { past: true })), x.bypassed ? chip("bypassed", "gold", "Not used as an end of an average") : chip("clean", "green", "Counts as an end of an average"))),
          )
        : empty("No observations yet. The owner writes the first four."),
    );
  });

  const consult = reactive(async () => {
    const id = await poolId();
    if (!id) return empty("No pool.");
    const a = amountF.safe();
    if (a <= 0n) return note("Type an amount.");
    const tok = tokenF.read();
    const [r, spot] = await Promise.all([view("TwapFacet", "twapTryConsult", [id, tok, a, periodF.read()]), view("AmmViewFacet", "ammSpotPrice", [tok, tok === SEND ? ETH : SEND])]);
    const spotOut = (a * spot) / E18;
    const other = tok === SEND ? ETH : SEND;
    if (Number(r.status) !== 0) return msg("warn", "The oracle can't answer yet", `${TWAP_STATUS[r.status] ?? r.status}. Spot right now: ${fmtCur(spotOut, other, 6)}.`);
    const dev = spotOut ? Number(bpsOf(spotOut > r.amountOut ? spotOut - r.amountOut : r.amountOut - spotOut, r.amountOut || 1n)) : 0;
    return kv([
      ["Average price says", fmtCur(r.amountOut, other, 6), "twapTryConsult: time-weighted over the window"],
      ["Spot says", fmtCur(spotOut, other, 6), "The pool's price this second"],
      ["Spot vs average", pct(dev), "POL refuses to run when spot is over 0.5% away from the 30-minute average"],
    ]);
  });
  watch(consult, amountF, tokenF, periodF);

  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "📸",
        "Price oracle",
        note("A keeper-fed time-weighted average price for the SEND/ETH pool. Anyone pays a small ETH fee to take a snapshot, at most every 15 minutes. POL and the fee router trust these averages, not the spot price."),
        state,
        actions(
          doBtn("📸 Take a snapshot", "Appends an observation of the pool's cumulative prices (twapUpdate); the fee is paid from your ledger ETH, topped up from your wallet", async () => {
            const id = await poolId();
            const cfg = await view("TwapFacet", "twapConfig");
            const r = await sendAs("TwapFacet", "twapUpdate", [id], { value: await ethShortfall(cfg.updateFee), label: "Oracle snapshot" });
            const e = eventOf(r, "TwapUpdated");
            res.show("win", "Snapshot taken", e?.bypassed ? "Written as a bypassed observation (bootstrap, a big step, or a long gap): it re-anchors the baseline." : "A clean observation: it can be the end of an average.");
            return r;
          }, { xp: 20, sound: "powerup" }),
          timeBtn(900),
          timeBtn(3 * HOUR),
          doBtn(`${castName(otherThan(7))} trades a little`, `${CAST[otherThan(7)].name()} buys SEND with ${ethText(0.01)} ETH from their own account, so the pool counts as traded`, () => castSwap(otherThan(7), "buy", ethAmount(0.01)), { xp: 10, kind: "ghost", sound: "swap", check: async () => ((await poolId()) ? null : "Open the pool first.") }),
        ),
        res.el,
      ),
      card(
        "🔮",
        "Ask the oracle",
        note("Read straight from the chain as you type. A refusal says why."),
        fields(amountF, tokenF, periodF),
        consult.el,
        actions(
          peekBtn("🔮 Strict consult", "Calls twapConsult (a read), which reverts with the reason instead of returning a status", async () => {
            const id = await poolId();
            const out = await view("TwapFacet", "twapConsult", [id, tokenF.read(), amountF.read(), periodF.read()]);
            res.show("win", "The oracle answered", `${fmtCur(amountF.read(), tokenF.read(), 4)} is worth ${fmtCur(out, tokenF.read() === SEND ? ETH : SEND, 6)} on average.`);
          }, res),
        ),
      ),
    ),
    h(
      "details.card.flat",
      h("summary", { "data-tip": "The oracle's fixed numbers and every observed pool" }, "🔬 Oracle internals"),
      live(async () => {
        const [cfg, n] = await Promise.all([view("TwapFacet", "twapConfig"), view("TwapFacet", "twapCount")]);
        const pools = [];
        for (let i = 0n; i < n; i++) pools.push(await view("TwapFacet", "twapAt", [i]));
        return h(
          "div.stack",
          kv([
            ["Spacing", dur15(cfg.minPeriod), "Minimum time between observations"],
            ["Max staleness", dur15(cfg.maxStaleness), "Averages refuse once the newest is older"],
            ["Big step", `${pct(cfg.maxDeviationBps)} → bypassed`, "A bigger jump re-anchors instead of bricking updates"],
            ["Fees waiting", fmtEth(cfg.accumulatedFees, 6), "Update fees the owner can withdraw to the treasury"],
            ["Observed pools", String(n), "twapCount / twapAt"],
          ]),
          pools.map((p) => kv([[`Pool #${p.poolId}`, `${p.count} observations, ${TWAP_STATUS[p.consultStatus]}`, "twapAt"]])),
        );
      }),
    ),
    ownerTools(
      "Oracle settings",
      ...twapOwner(),
    ),
  );
}
const dur15 = (s) => span(Number(s));

function twapOwner() {
  let resetArmed = 0;
  const fee = amt("Update fee (ETH)", ethText(0.0001), "0 makes updates free; at most 0.01 ETH");
  const floor = fromChain(amt("Liquidity floor (√(r0·r1), whole units)", "1000", "0 restores the default; otherwise at least 1,000 wei"), async () => {
    const c = await view("TwapFacet", "twapConfig");
    return { value: c.defaultMinLiquidity, tip: `The pool's √(reserve0 × reserve1) must reach this before snapshots count. 0 restores the default (${sig(num(c.defaultMinLiquidity))}, about 0.3 ETH a side at the real price); otherwise at least 1,000 wei.` };
  });
  return [
    fields(fee, floor),
    actions(
      doBtn("💲 Set update fee", "twapSetUpdateFee", () => sendAs("TwapFacet", "twapSetUpdateFee", [fee.read()]), { xp: 10, kind: "ghost" }),
      doBtn("📏 Set floor", "twapSetMinLiquidity for the SEND/ETH pool", async () => sendAs("TwapFacet", "twapSetMinLiquidity", [await poolId(), floor.read()]), { xp: 10, kind: "ghost" }),
      doBtn("🧺 Withdraw fees", "Pays the accumulated update fees to the treasury (twapWithdrawFees)", () => sendAs("TwapFacet", "twapWithdrawFees", []), { xp: 10, kind: "ghost" }),
      doBtn("♻️ Reset the oracle", "Wipes the pool's observations so it bootstraps again (twapResetPool). Click twice to confirm.", async () => sendAs("TwapFacet", "twapResetPool", [await poolId()]), {
        xp: 10,
        kind: "danger",
        check: async () => {
          if (Date.now() - resetArmed > 5000) {
            resetArmed = Date.now();
            return "This wipes every snapshot and the oracle bootstraps again. Click again within 5 seconds to reset it.";
          }
          resetArmed = 0;
          return null;
        },
      }),
    ),
  ];
}

// --- fee router ---------------------------------------------------------------------------------------
function splitBar(staker, pol, treasury) {
  const t = Number(staker + pol + treasury) || 1;
  const seg = (v, cls, label) => (v > 0n ? h(`i.${cls}`, { style: { width: `${(Number(v) / t) * 100}%` }, "data-tip": `${label}: ${pct(v)}` }) : null);
  return h("div.fx-split", { role: "img", "aria-label": `Split: stakers ${pct(staker)}, POL ${pct(pol)}, treasury ${pct(treasury)}` }, seg(staker, "s1", "Stakers (revenue inbox)"), seg(pol, "s2", "Protocol-owned liquidity"), seg(treasury, "s3", "Treasury"));
}

export function feeRouterPanel(root) {
  const res = resultBox();
  const giftTok = choice("Token", [{ value: SEND, label: "SEND" }, { value: ETH, label: "ETH" }], "Which currency to add to the fees");
  const giftAmt = amt("Amount", "1000000", "How much to add");
  root.append(
    moneyStrip(),
    h(
      "div.grid.cols-2",
      card(
        "🫙",
        "The fee jar",
        note("Every router swap pays 0.5% in ETH. A referrer's share leaves at once; the rest waits here until anyone splits it between the stakers' revenue inbox, protocol-owned liquidity and the treasury."),
        live(async () => {
          const [s, cfg, t, eff1, eff2] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterStats"), view("FeeRouterAdminFacet", "feeRouterConfig"), now(), view("FeeRouterAdminFacet", "feeRouterEffectiveFeeBps", [ETH]), view("FeeRouterAdminFacet", "feeRouterEffectiveFeeBps", [SEND])]);
          return h(
            "div.stack",
            tiles([
              { k: "ETH fees waiting", v: fmtEth(s.accumulatedETHFees, 5), tip: "Split by the next distribute" },
              { k: "SEND fees waiting", v: fmtSend(s.accumulatedSendFees, 0), tip: "Sold for ETH by a conversion" },
              { k: "Distributed", v: fmtEth(s.totalDistributed, 4), tip: `${s.distributions} splits so far` },
              { k: "Fee", v: `${pct(eff1)} · ${pct(eff2)}`, small: true, tip: "Effective fee for ETH-in and SEND-in swaps (feeRouterEffectiveFeeBps)" },
            ]),
            h("div.dim", "Where the jar goes"),
            splitBar(cfg.stakerShareBps, cfg.polShareBps, cfg.treasuryShareBps),
            h("div.legend", h("span", h("i.fx-l1"), `Stakers ${pct(cfg.stakerShareBps)}`), h("span", h("i.fx-l2"), `POL ${pct(cfg.polShareBps)}`), h("span", h("i.fx-l3"), `Treasury ${pct(cfg.treasuryShareBps)}`)),
            kv([
              ["To stakers so far", fmtEth(s.totalToStakers, 5), "Into the revenue inbox"],
              ["To POL so far", fmtEth(s.totalToPol, 5), "Becomes protocol-owned liquidity"],
              ["To treasury so far", fmtEth(s.totalToTreasury, 5), ""],
              ["Next SEND conversion", s.lastConvertedAt ? when(s.nextConversionAt, t) : "ready now", "At most once an hour"],
            ]),
          );
        }),
        actions(
          doBtn("💸 Split the jar", "Pays the waiting ETH fees out by the split (feeRouterDistribute). Anyone may.", async () => {
            const r = await sendAs("FeeRouterFacet", "feeRouterDistribute", [], { label: "Distribute router fees" });
            const e = eventOf(r, "FeeRouterDistributed");
            res.show("win", "Jar split", `Stakers ${fmtEth(e.stakerAmount, 6)}, POL ${fmtEth(e.polAmount, 6)}, treasury ${fmtEth(e.treasuryAmount, 6)}.`);
            return r;
          }, { xp: 20, sound: "cashout" }),
        ),
        res.el,
      ),
      swapCard({ router: true }),
    ),
    h(
      "div.grid.cols-2",
      card(
        "🔄",
        "Sell the SEND fees",
        note("SEND that lands in the jar is sold for ETH on the pool: at most once an hour, at most 1% of the pool's SEND per run, and never under an oracle-priced floor."),
        live(async () => {
          const [p, st] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterConvertPreview"), view("FeeRouterAdminFacet", "feeRouterStats")]);
          const left = st.accumulatedSendFees > p.sendAmount ? st.accumulatedSendFees - p.sendAmount : 0n;
          return kv([
            ["This run sells", `${fmtSend(p.sendAmount, 2)} now, ${fmtSend(left, 2)} left in the pile`, "Each conversion sells at most 1% of the pool's SEND reserve, so a big pile is sold over several hourly runs"],
            ["Spot would pay", fmtEth(p.spotQuote, 6), "What the pool pays right now"],
            ["Oracle floor", Number(p.twapStatus) === 0 ? fmtEth(p.twapFloor, 6) : TWAP_STATUS[p.twapStatus], "Non-owners need the oracle; the owner may sell at their own minimum"],
          ]);
        }),
        actions(
          doBtn("🔄 Convert SEND fees", "Sells the jar's SEND for ETH (feeRouterConvertSendFees) at no less than the oracle floor", async () => {
            const p = await view("FeeRouterAdminFacet", "feeRouterConvertPreview");
            const min = Number(p.twapStatus) === 0 ? p.twapFloor : minus(p.spotQuote, 150n);
            const r = await sendAs("FeeRouterFacet", "feeRouterConvertSendFees", [min], { label: "Convert SEND fees" });
            const e = eventOf(r, "FeeRouterSendFeesConverted");
            const after = await view("FeeRouterAdminFacet", "feeRouterStats");
            res.show("win", "Converted", `${fmtSend(e.sendAmount, 2)} sold for ${fmtEth(e.ethReceived, 6)}; ${fmtSend(after.accumulatedSendFees, 2)} still in the pile for later runs.`);
            return r;
          }, { xp: 20, sound: "swap", kind: "gold", check: async () => {
            const p = await view("FeeRouterAdminFacet", "feeRouterConvertPreview");
            if (!p.sendAmount) return "There are no SEND fees to sell.";
            if (Number(p.twapStatus) === 0 && p.spotQuote < p.twapFloor) return `The pool pays ${fmtEth(p.spotQuote, 6)} right now, under the oracle floor of ${fmtEth(p.twapFloor, 6)}: the sale would be refused. Wait for the price to recover or the average to catch up.`;
          } }),
        ),
      ),
      card(
        "🎁",
        "Tip the jar",
        note("Gifts and other modules' fees enter here. A plain ledger transfer to the router's escrow is not counted until someone books it with Absorb."),
        fields(giftTok, giftAmt),
        actions(
          doBtn("🎁 Add to the fees", "feeRouterDepositFees: moves your ledger SEND or ETH into the jar (ETH is topped up from your wallet)", async () => {
            const tok = giftTok.read(), a = giftAmt.read();
            return sendAs("FeeRouterFacet", "feeRouterDepositFees", [tok, a], { value: tok === ETH ? await ethShortfall(a) : 0n, label: "Tip the fee jar" });
          }, { xp: 15, sound: "coin" }),
          doBtn("🪙 Toss into the escrow", "A plain ledger transfer to the router's escrow, which the counters do not see yet (LedgerFacet.transfer)", async () => {
            const cfg = await view("FeeRouterAdminFacet", "feeRouterConfig");
            return sendAs("LedgerFacet", "transfer", [cfg.escrow, giftTok.read(), giftAmt.read()], { label: "Transfer to the router escrow" });
          }, { xp: 10, kind: "ghost" }),
          doBtn("📒 Absorb strays", "Books whatever sits in the escrow above the counters as fees (feeRouterAbsorb). Anyone may.", async () => {
            const r = await sendAs("FeeRouterFacet", "feeRouterAbsorb", [giftTok.read()], { label: "Absorb stray fees" });
            res.show("win", "Booked", `${fmtCur(eventOf(r, "FeeRouterAbsorbed").amount, giftTok.read(), 4)} counted as fees.`);
            return r;
          }, { xp: 15, kind: "ghost" }),
        ),
      ),
    ),
    ownerTools("Fee router settings", ...routerOwner()),
  );
}

function routerOwner() {
  const fee = integer("Fee (bps, 1-100)", "50", "The router fee in basis points: 50 = 0.5%");
  const tok = choice("Override for input", [{ value: ETH, label: "ETH in" }, { value: SEND, label: "SEND in" }], "Which input token the override applies to");
  const tokFee = integer("Override fee (bps)", "30", "A per-input-token fee (0 is refused; clear it instead)");
  const st = integer("Stakers (bps, ≥ 5,000)", "8000", "Share of each split to the revenue inbox");
  const pol = integer("POL (bps, ≤ 2,500)", "1000", "Share of each split to protocol-owned liquidity; the rest goes to the treasury");
  return [
    fields(fee, tok, tokFee),
    actions(
      doBtn("Set fee", "feeRouterSetFeeBps", () => sendAs("FeeRouterAdminFacet", "feeRouterSetFeeBps", [fee.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Set override", "feeRouterSetInputTokenFee", () => sendAs("FeeRouterAdminFacet", "feeRouterSetInputTokenFee", [tok.read(), tokFee.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Clear override", "feeRouterClearInputTokenFee", () => sendAs("FeeRouterAdminFacet", "feeRouterClearInputTokenFee", [tok.read()]), { xp: 10, kind: "ghost" }),
    ),
    fields(st, pol),
    actions(
      doBtn("Set split", "feeRouterSetSplit (stakers, POL; treasury gets the rest)", () => sendAs("FeeRouterAdminFacet", "feeRouterSetSplit", [st.read(), pol.read()]), { xp: 10, kind: "ghost" }),
      doBtn("Withdraw SEND fees", "feeRouterWithdrawSendFees: only while no SEND/ETH pool exists; otherwise the fees must be converted", () => sendAs("FeeRouterAdminFacet", "feeRouterWithdrawSendFees", []), { xp: 10, kind: "ghost" }),
    ),
  ];
}
