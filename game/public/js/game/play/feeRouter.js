// The Fee Mill: Send Valley's fee router (FeeRouterFacet + FeeRouterAdminFacet),
// run by Farmer Send. Swaps that cross the toll bridge pay a small ETH fee; a
// referrer's share leaves at once and the rest waits in the hopper until anyone
// grinds it into three sacks: the stakers (the Revenue Well), protocol-owned
// liquidity (the POL Reservoir) and the treasury.
//   The mill           the hopper, the wheel and the three sacks; split the pile
//   The toll bridge    swap through the router with a live quote of the toll
//   Rush hour          the cast cross the bridge, so the hopper fills
//   The SEND sack      SEND fees sold for ETH under the oracle's floor; tips; strays
//   The mill's levers  the owner's toll, per-token tolls and the split
import { C, parseUnits } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { P } from "../../state.js";
import { eventOf, live, pct, refuse, span } from "../../screens/kit.js";
import { E18, ETH, SEND, ensureSend, ethAmount, ethPresets, ethShortfall, ethText, isOwner, minus, num, otherThan, sig, tryView, now, who, ZERO } from "../../screens/farms/common.js";
import { TWAP_STATUS, castSwap } from "../../screens/farms/dex.js";
import { burst, countUp, floatText, flyTo, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, presets, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { whole as int } from "../../helpers.js";

const poolIdOf = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-feeRouter-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value) {
    el.classList.add(value > prev ? "pl-feeRouter-up" : "pl-feeRouter-down");
    requestAnimationFrame(() => countUp(el, prev, value, { ms: 900, format }));
  }
  return el;
}
const eth6 = (n) => `${n.toLocaleString("en-US", { maximumFractionDigits: 6 })}`;
const amountOf = (input, what = "amount") => {
  let w;
  try {
    w = parseUnits(String(input.value || "0").trim(), 18);
  } catch {
    throw refuse(`"${input.value}" is not an ${what}`);
  }
  if (w <= 0n) throw refuse(`Type an ${what} above zero first.`);
  return w;
};
const bpsOf = (input) => BigInt(Math.max(0, Math.floor(Number(input.value || 0))));
const OWNER = "Only the diamond's owner may; anyone else is refused (onlyOwner).";
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-feeRouter-fold", h("summary.pl-feeRouter-foldsum", { "data-tip": tip }, title), grid(...stations));
/** Every owner-only station, folded away at the bottom: shown to everyone, playable by the owner. */
const ownerDesk = (...stations) => fold("👑 Owner's desk", "The mill's levers: the toll and the split. Anyone may look; only the diamond's owner may pull them (others are refused by the contract).", ...stations);
const SACKS = [
  { k: "stakers", icon: "⛲", name: "Stakers", place: "Revenue Well", loc: "revenue", tip: "The staker share goes to the Revenue Well's inbox, shared by veSEND every epoch" },
  { k: "pol", icon: "🌊", name: "POL", place: "POL Reservoir", loc: "pol", tip: "The POL share goes to protocol-owned liquidity, which the owner turns into SEND/ETH liquidity the protocol keeps" },
  { k: "treasury", icon: "🏦", name: "Treasury", place: "the treasury", loc: null, tip: "Whatever is left goes to the diamond's treasury" },
];

export default {
  hostWho: 5,
  host: async () => {
    const s = await view("FeeRouterAdminFacet", "feeRouterStats", []).catch(() => null);
    if (s && s.accumulatedETHFees > 0n) return `There's ${sig(num(s.accumulatedETHFees), 4)} ETH of fees in the hopper. Pull the lever and the mill grinds it into the stakers', POL's and the treasury's sacks.`;
    return "Every swap over the toll bridge drops a little ETH in my hopper. Get some traffic going, then grind it up.";
  },
  intro: [
    { who: 5, text: "Welcome to the Fee Mill. Swaps that cross my toll bridge pay a small fee in ETH, and it all lands in this hopper." },
    { who: 5, text: "If the trader named a referrer at the Crossroads Inn, the referrer's cut leaves right away. The rest waits for the grind." },
    { act: "point", text: "Anyone can pull the lever (feeRouterDistribute): the pile splits into the stakers' sack, the POL sack and the treasury's, by the owner's settings." },
  ],

  /** The badge: fees waiting in the hopper. */
  async ready() {
    const s = await view("FeeRouterAdminFacet", "feeRouterStats", []);
    return s.accumulatedETHFees > 0n ? { count: 1, text: `The Fee Mill: ${sig(num(s.accumulatedETHFees), 4)} ETH of fees to split` } : null;
  },

  play(root, ctx) {
    useCss("css/play/feeRouter.css");
    const mill = theMill(ctx);
    const bridge = tollBridge(mill);
    // the big button is the one that can succeed: grind when the hopper holds fees, else cross the bridge to fill it
    mill.link(bridge.station, bridge.cross);
    root.append(grid(mill.station, bridge.station, rushHour(mill), sendSack(mill)), ownerDesk(leversStation()));
  },
};

// --- the mill: hopper, wheel, sacks ----------------------------------------------------------------
function wheelSvg() {
  const NS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const svg = el("svg", { viewBox: "-60 -60 120 120", class: "pl-feeRouter-wheelsvg", role: "img", "aria-label": "The mill's water wheel" });
  const spin = el("g", { class: "pl-feeRouter-spin" });
  spin.append(el("circle", { r: 46, class: "pl-feeRouter-rim" }), el("circle", { r: 30, class: "pl-feeRouter-rim2" }));
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    spin.append(el("line", { x1: 0, y1: 0, x2: (46 * Math.cos(a)).toFixed(2), y2: (46 * Math.sin(a)).toFixed(2), class: "pl-feeRouter-spoke" }));
    const px = 50 * Math.cos(a), py = 50 * Math.sin(a);
    spin.append(el("rect", { x: (px - 7).toFixed(2), y: (py - 4).toFixed(2), width: 14, height: 8, rx: 2, class: "pl-feeRouter-paddle", transform: `rotate(${(a * 180) / Math.PI} ${px.toFixed(2)} ${py.toFixed(2)})` }));
  }
  spin.append(el("circle", { r: 8, class: "pl-feeRouter-hub" }));
  svg.append(spin);
  return svg;
}

function theMill(ctx) {
  const wheel = h("div.pl-feeRouter-wheel", wheelSvg());
  const hopper = h("div.pl-feeRouter-hopper");
  const sacks = h("div.pl-feeRouter-sacks");
  const sackEls = {};
  const box = h("div.pl-feeRouter-mill", h("div.pl-feeRouter-top", wheel, hopper), h("div.pl-feeRouter-chute", { "aria-hidden": "true" }), sacks);
  let full = false;
  let linked = null;
  let self = null;
  const apply = () => {
    if (!self) return;
    self.station.classList.toggle("station-glow", full);
    self.grind.classList.toggle("verb-big", full);
    if (!linked) return;
    linked.station.classList.toggle("station-glow", !full);
    linked.verb.classList.toggle("verb-big", !full);
    if (full) linked.verb.removeAttribute("data-step");
    else linked.verb.setAttribute("data-step", "f-fees");
  };
  const draw = async () => {
    const [s, cfg] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterStats", []), view("FeeRouterAdminFacet", "feeRouterConfig", [])]);
    box.classList.toggle("is-full", s.accumulatedETHFees > 0n);
    full = s.accumulatedETHFees > 0n;
    apply();
    clear(
      hopper,
      h("small.pl-feeRouter-label", "In the hopper"),
      h("b.display.pl-feeRouter-big", rolling("acc", num(s.accumulatedETHFees), eth6), h("small", " ETH")),
      rewards([
        { icon: "🪙", text: `${sig(num(s.accumulatedSendFees), 6)} SEND in the sack`, kind: "green" },
        { icon: "🧾", text: `${sig(num(s.totalETHFees), 6)} ETH tolled so far`, kind: "" },
        { icon: "🌀", text: `${s.distributions} grind${s.distributions === 1n ? "" : "s"}`, kind: "ice" },
      ]),
    );
    const shares = { stakers: cfg.stakerShareBps, pol: cfg.polShareBps, treasury: cfg.treasuryShareBps };
    const totals = { stakers: s.totalToStakers, pol: s.totalToPol, treasury: s.totalToTreasury };
    clear(
      sacks,
      SACKS.map((x) => {
        const el = h(
          `div.pl-feeRouter-sack.pl-feeRouter-sack-${x.k}${shares[x.k] === 0n ? ".dry" : ""}`,
          { style: { flexGrow: String(1 + Number(shares[x.k]) / 10000) }, "data-tip": `${x.tip}. ${pct(shares[x.k])} of every grind (feeRouterConfig).` },
          h("span.pl-feeRouter-sackicon", { "aria-hidden": "true" }, x.icon),
          h("b", x.name),
          h("span.pl-feeRouter-pct", pct(shares[x.k])),
          h("small", rolling(`tot-${x.k}`, num(totals[x.k]), eth6), " ETH so far"),
          x.loc ? h("button.chip.btnlike.pl-feeRouter-go", { type: "button", "data-tip": `Walk to the ${x.place}`, onclick: () => ctx.go(x.loc) }, `Visit ${x.icon}`) : null,
        );
        sackEls[x.k] = el;
        return el;
      }),
    );
  };
  G.refreshers.add(draw);
  draw().catch(() => {});
  const spinFast = () => {
    wheel.classList.remove("fast");
    void wheel.offsetWidth;
    wheel.classList.add("fast");
    setTimeout(() => wheel.classList.remove("fast"), 2600);
  };
  const grind = verb(
    "Grind & split the fees",
    "feeRouterDistribute: splits every ETH fee in the hopper between the stakers' inbox (Revenue Well), protocol-owned liquidity (POL Reservoir) and the treasury, by the owner's split. Anyone may.",
    async () => {
      const s = await view("FeeRouterAdminFacet", "feeRouterStats", []);
      if (!s.accumulatedETHFees) throw refuse("The hopper is empty. Get traffic over the toll bridge (or tip the mill), then grind.");
      return sendAs("FeeRouterFacet", "feeRouterDistribute", [], { label: "Grind the fees" });
    },
    {
      icon: "🌀",
      fn: "FeeRouterFacet.feeRouterDistribute",
      xp: 25,
      sound: "mill",
      done: "The mill ground the fees",
      after: (r) => {
        spinFast();
        const e = eventOf(r, "FeeRouterDistributed");
        if (!e) return;
        const parts = { stakers: e.stakerAmount, pol: e.polAmount, treasury: e.treasuryAmount };
        setTimeout(() => {
          for (const x of SACKS) {
            const target = sackEls[x.k];
            if (!target || !parts[x.k]) continue;
            flyTo(hopper, target, { icon: "🌾", count: 7 });
            setTimeout(() => floatText(target, `+${sig(num(parts[x.k]), 4)} ETH`, { kind: "gain", big: true }), 650);
          }
          burst(hopper, { kind: "coins", count: 22, up: 0.4 });
        }, 120);
      },
    },
  );
  self = {
    hopper,
    spinFast,
    grind,
    link(st, v) {
      linked = { station: st, verb: v };
      apply();
    },
    station: station({
      icon: "🌀",
      title: "The mill",
      desc: "Every toll lands in the hopper. Grind it and the pile splits three ways: the stakers' sack runs to the Revenue Well, the POL sack to the reservoir, the rest to the treasury.",
      wide: true,
      children: [box],
      actions: [grind],
    }),
  };
  apply();
  return self;
}

// --- the toll bridge: a swap through the router ---------------------------------------------------
function tollBridge(mill) {
  const st = { dir: "buy" };
  const amount = h("input", { type: "number", min: 0, step: "any", value: ethText(0.1), "aria-label": "Amount", "data-tip": "How much you put in, in whole tokens" });
  const label = h("span", "You pay (ETH)");
  const dirChips = h("div.row", { role: "group", "aria-label": "Buy or sell" });
  const presetBox = h("div");
  const quoteBox = h("div.pl-feeRouter-quote", { "aria-live": "polite" });
  const pathOf = () => (st.dir === "buy" ? [ETH, SEND] : [SEND, ETH]);
  const read = () => {
    try {
      return parseUnits(String(amount.value || "0"), 18);
    } catch {
      return 0n;
    }
  };
  let run = 0;
  async function quote() {
    if (!(await poolIdOf())) return { why: "The pool isn't open: the bridge crosses the Riverside Market's pool." };
    const a = read();
    if (a <= 0n) return { why: "Type an amount to see the toll." };
    const q = await view("FeeRouterFacet", "feeRouterQuote", [pathOf(), a]);
    const mineRef = await tryView("ReferralFacet", "referralInfo", [me()]);
    const share = mineRef && mineRef.referrer !== ZERO ? await tryView("ReferralFacet", "referralPreviewShare", [me(), q.fee], 0n) : 0n;
    return { a, out: q.amountOut, fee: q.fee, bps: q.feeBps, ref: mineRef?.referrer, share };
  }
  async function draw() {
    const mine = ++run;
    clear(dirChips, [["buy", "🌾 Buy SEND", "ETH in: the toll comes off your ETH"], ["sell", "💎 Sell SEND", "SEND in: the toll comes off the ETH you receive"]].map(([v, l, t]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.dir === v), "data-tip": t, onclick: () => ((st.dir = v), (amount.value = v === "buy" ? ethText(0.1) : "1000000"), draw()) }, l)));
    label.textContent = `You pay (${st.dir === "buy" ? "ETH" : "SEND"})`;
    clear(presetBox, presets(amount, st.dir === "buy" ? ethPresets(0.05, 0.1, 0.5) : [["500k", "500000"], ["1M", "1000000"], ["5M", "5000000"]]));
    let q;
    try {
      q = await quote();
    } catch (e) {
      q = { why: e?.decoded?.text ?? String(e.message ?? e) };
    }
    if (mine !== run) return;
    if (q.why) return clear(quoteBox, h("p.dim", q.why));
    clear(
      quoteBox,
      h("div.pl-feeRouter-qbig", h("small", "You get about"), h("b.display", `${sig(num(q.out), 6)} ${st.dir === "buy" ? "SEND" : "ETH"}`)),
      h("div.pl-feeRouter-toll", h("span", "🧾 Fee"), h("b", `${sig(num(q.fee), 6)} ETH`), h("span.chip.gold", { "data-tip": "feeRouterQuote's feeBps: the router's fee for this input token" }, pct(q.bps))),
      q.ref && q.ref !== ZERO ? h("p.pl-feeRouter-ref", `🪧 ${who(q.ref)} named as your referrer gets ${sig(num(q.share), 6)} ETH of it${q.share ? "" : " (they don't qualify yet: under the veSEND minimum)"}.`) : h("p.dim", "No referrer named: the whole toll goes to the hopper. Name one at the Crossroads Inn."),
    );
  }
  amount.addEventListener("input", () => draw().catch(() => {}));
  G.refreshers.add(() => draw().catch(() => {}));
  draw().catch(() => {});
  const cross = verb(
    "Swap",
    "feeRouterSwap: swaps on the SEND/ETH pool through the router at the live quote (1% slippage guard), paying its ETH toll. ETH comes from your ledger, topped up from your wallet; SEND from your ledger, topped up from your wallet.",
    async () => {
      const q = await quote();
      if (q.why) throw refuse(q.why);
      const path = pathOf();
      let value = 0n;
      if (path[0] === ETH) value = await ethShortfall(q.a);
      else await ensureSend(q.a);
      return sendAs("FeeRouterFacet", "feeRouterSwap", [path, q.a, minus(q.out, 100n), me(), q.bps], { value, label: "Swap through the fee router" });
    },
    {
      icon: "🌉",
      fn: "FeeRouterFacet.feeRouterSwap",
      xp: 25,
      quest: "swap",
      sound: "swap",
      done: "Crossed the toll bridge",
      after: (r, b) => {
        const e = eventOf(r, "FeeRouterSwapExecuted");
        if (!e) return;
        flyTo(b, mill.hopper, { icon: "💠", count: 5 });
        setTimeout(() => floatText(mill.hopper, `+${sig(num(e.fee), 4)} ETH toll`, { kind: "gain" }), 700);
        flyTo(b, e.tokenOut === SEND ? "#hud-send" : "#hud-eth", { icon: e.tokenOut === SEND ? "🪙" : "💠", count: 6 });
        mill.spinFast();
      },
    },
  );
  return {
    cross,
    station: station({
      icon: "🌉",
      title: "The toll bridge",
      desc: "The same SEND/ETH pool as the market, crossed through the router: you pay a small toll in ETH, and the toll drops into the mill's hopper (and feeds your referrer, if you named one).",
      children: [dirChips, h("label.field", label, amount), presetBox, quoteBox],
      actions: [cross],
    }),
  };
}

// --- rush hour: the cast crosses the bridge -----------------------------------------------------------
function rushHour(mill) {
  // ETH in game units (a thousandth on the testnet, where the cast's pocket money is shared)
  const crowd = [
    { i: 3, dir: "sell", amt: 1_000_000n * E18, line: "Selling a million before it dumps!" },
    { i: 4, dir: "buy", amt: ethAmount(0.1), line: "Another bag, please." },
    { i: 7, dir: "buy", amt: ethAmount(0.05), line: "Ser, the toll is worth it." },
    { i: 6, dir: "buy", amt: ethAmount(0.04), line: "A small spell of buying." },
  ].filter((c) => c.i !== (P.player ?? 0) && C.accounts[c.i]);
  const byI = (i) => crowd.find((c) => c.i === i);
  const what = (c) => (c.dir === "buy" ? `buys SEND with ${sig(num(c.amt), 3)} ETH` : `sells ${sig(num(c.amt), 3)} SEND`);
  let pick = crowd[0]?.i ?? 1;
  const face = h("span.pl-feeRouter-face", { "aria-hidden": "true" });
  const line = h("div", { "aria-live": "polite" });
  const traveller = h("div.pl-feeRouter-traveller", face, line);
  const drawLine = () => {
    const c = byI(pick);
    if (!c) return;
    face.textContent = CAST[c.i].emoji;
    clear(line, h("b", CAST[c.i].name()), h("small", `“${c.line}” ${CAST[c.i].name()} ${what(c)} over the bridge.`));
  };
  drawLine();
  const picker = castPicker({ value: pick, skip: CAST.map((_, i) => i).filter((i) => !byI(i)), onPick: (i) => ((pick = i), drawLine()), label: "Who crosses?" });
  const cross = async (c) => {
    if (!(await poolIdOf())) throw refuse("The pool isn't open: open the Riverside Market first.");
    const r = await castSwap(c.i, c.dir, c.amt, { router: true });
    const e = eventOf(r, "FeeRouterSwapExecuted");
    if (e) {
      traveller.classList.remove("go");
      void traveller.offsetWidth;
      traveller.classList.add("go");
      flyTo(traveller, mill.hopper, { icon: "💠", count: 4 });
      setTimeout(() => floatText(mill.hopper, `+${sig(num(e.fee), 4)} ETH`, { kind: "gain" }), 700);
    }
    return r;
  };
  return station({
    icon: "🚶",
    title: "Rush hour",
    desc: "The valley folk cross the bridge from their own accounts (feeRouterSwap), each paying the toll. Watch the hopper fill.",
    children: [picker, traveller],
    actions: [
      verb("Send them over", "The character you picked swaps through the fee router from their own account (feeRouterSwap), topping their ledger up from their wallet first", () => cross(byI(pick)), { icon: "🌉", xp: 8, sound: "swap", done: "Crossed the bridge" }),
      verb("Rush hour!", "Everyone in the picker crosses the bridge, one real feeRouterSwap after another", async () => {
        let r = null;
        for (const c of crowd) {
          pick = c.i;
          drawLine();
          r = await cross(c);
          await new Promise((res) => setTimeout(res, 500));
        }
        return r;
      }, { icon: "🚦", kind: "gold", xp: 25, sound: "coins", done: "Rush hour is over", after: () => shake(mill.hopper, 6, 300) }),
    ],
  });
}

// --- the SEND sack: conversions, tips and strays -------------------------------------------------------
function sendSack(mill) {
  let tok = SEND;
  const amount = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "Tip amount", "data-tip": "How much to tip or toss, in whole tokens" });
  const tokChips = h("div.row", { role: "group", "aria-label": "Which currency" });
  const drawChips = () => clear(tokChips, [[SEND, "🪙 SEND"], [ETH, "💠 ETH"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(tok === v), "data-tip": `Tip or toss ${v === SEND ? "SEND" : "ETH"}`, onclick: () => ((tok = v), (amount.value = v === SEND ? "1000000" : ethText(0.05)), drawChips()) }, l)));
  drawChips();
  const preview = live(async () => {
    const [p, s, cfg, t] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterConvertPreview", []), view("FeeRouterAdminFacet", "feeRouterStats", []), view("FeeRouterAdminFacet", "feeRouterConfig", []), now()]);
    const left = s.accumulatedSendFees > p.sendAmount ? s.accumulatedSendFees - p.sendAmount : 0n;
    const ok = Number(p.twapStatus) === 0;
    return h(
      "div.stack",
      h(
        "div.pl-feeRouter-sackrow",
        stat({ label: "This run sells", value: rolling("conv", num(p.sendAmount), int), unit: "SEND", icon: "🪙", kind: "green", tip: "At most 1% of the pool's SEND per run, so a big sack is sold over several hourly runs (feeRouterConvertPreview)" }),
        stat({ label: "Spot would pay", value: sig(num(p.spotQuote), 6), unit: "ETH", icon: "💠", kind: "ice", tip: "What the pool pays for it right now" }),
      ),
      ok
        ? meter({ label: "Spot against the floor", value: p.twapFloor ? Math.min(100, (num(p.spotQuote) / num(p.twapFloor)) * 50) : 0, max: 100, kind: p.spotQuote >= p.twapFloor ? "green" : "red", icon: "🔭", text: `floor ${sig(num(p.twapFloor), 4)} ETH`, tip: "Half the bar is the floor: the 30-minute average, priced with impact, less 1.5%. A conversion never sells under it." })
        : h("p.pl-feeRouter-warn", `🔭 The oracle can't vouch for a price (${TWAP_STATUS[Number(p.twapStatus)] ?? p.twapStatus}). Only the owner may sell now, at their own minimum.`),
      h("div.row", left ? h("span.chip", { "data-tip": "What stays in the sack for later runs" }, `${sig(num(left), 6)} SEND waits for later`) : null, s.lastConvertedAt && Number(s.nextConversionAt) > t ? countdown(Number(s.nextConversionAt), { prefix: "Next sale in", ready: "Sale ready", tip: `At most once every ${span(Number(cfg.conversionCooldown))}` }) : h("span.chip.green", { "data-tip": "No conversion cooldown is running" }, "Sale ready")),
    );
  });
  const sack = station({
    icon: "🪙",
    title: "The SEND sack",
    desc: "SEND that lands in the mill (tips, other buildings' fees, strays) is sold for ETH on the pool, at most once an hour and never under the oracle's floor. The ETH joins the next grind.",
    children: [preview],
    actions: [
      verb("Sell the SEND sack", "feeRouterConvertSendFees: sells this run's SEND for ETH at no less than the oracle-priced floor; the ETH joins the hopper. Anyone may, while the oracle answers; without it only the owner, at their own minimum.", async () => {
        const [p, cfg] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterConvertPreview", []), view("FeeRouterAdminFacet", "feeRouterConfig", [])]);
        if (!p.sendAmount) throw refuse("The SEND sack is empty: tip some SEND in first.");
        if (!isOwner() && Number(p.twapStatus) !== 0) throw refuse(`The Oracle Tower can't vouch for a price yet (${TWAP_STATUS[Number(p.twapStatus)] ?? p.twapStatus}), so only the owner may sell the sack now. Feed the oracle at the Oracle Tower, then come back.`);
        let min = Number(p.twapStatus) === 0 ? p.twapFloor : minus(p.spotQuote, 150n);
        // anyone but the owner sells for at least feeRouterConfig.minConversionEthOut: ask for that much, so the sale's own floor is the refusal
        if (!isOwner() && Number(p.twapStatus) === 0 && min < cfg.minConversionEthOut) {
          if (p.spotQuote < cfg.minConversionEthOut) throw refuse(`This run would fetch ${sig(num(p.spotQuote), 4)} ETH, under the ${sig(num(cfg.minConversionEthOut), 4)} ETH a keeper's sale must reach (minConversionEthOut). A run sells at most 1% of the pool's SEND, so it needs a deeper pool or a bigger sack: more SEND, or more ETH in the river.`);
          min = cfg.minConversionEthOut;
        }
        return sendAs("FeeRouterFacet", "feeRouterConvertSendFees", [min], { label: "Sell the mill's SEND" });
      }, { icon: "🔄", big: false, kind: "primary", fn: "FeeRouterFacet.feeRouterConvertSendFees", xp: 20, sound: "swap", done: "SEND sold for the hopper", after: (r, b) => {
        const e = eventOf(r, "FeeRouterSendFeesConverted");
        if (!e) return;
        flyTo(b, mill.hopper, { icon: "💠", count: 6 });
        setTimeout(() => floatText(mill.hopper, `+${sig(num(e.ethReceived), 4)} ETH`, { kind: "gain", big: true }), 700);
        mill.spinFast();
      } }),
    ],
  });
  const tips = h(
    "details.pl-feeRouter-inner",
    h("summary.pl-feeRouter-innersum", { "data-tip": "Add SEND or ETH to the fees yourself, or toss some in unbooked and absorb it" }, "🎁 Tips and strays"),
    h("div.stack", tokChips, h("label.field", "Amount", amount), presets(amount, [...ethPresets(0.05), ["1M", "1000000"], ["5M", "5000000"]]), h("div.station-actions", tipVerbs())),
  );
  sack.insertBefore(tips, sack.querySelector(".station-actions"));
  return sack;
  function tipVerbs() {
    return [
      verb("Tip the mill", "feeRouterDepositFees: adds your SEND or ETH to the fees (ETH joins the next grind, SEND the next sale). Your ledger is topped up from your wallet if short.", async () => {
        const a = amountOf(amount);
        let value = 0n;
        if (tok === ETH) value = await ethShortfall(a);
        else await ensureSend(a);
        return sendAs("FeeRouterFacet", "feeRouterDepositFees", [tok, a], { value, label: "Tip the fee mill" });
      }, { icon: "🎁", kind: "ghost", fn: "FeeRouterFacet.feeRouterDepositFees", xp: 15, sound: "coin", done: "Tipped the mill", after: (r, b) => flyTo(b, mill.hopper, { icon: tok === ETH ? "💠" : "🪙", count: 6 }) }),
      verb("Toss into the escrow", "LedgerFacet.transfer straight into the mill's escrow: the counters don't see it until someone absorbs it", async () => {
        const a = amountOf(amount);
        const cfg = await view("FeeRouterAdminFacet", "feeRouterConfig", []);
        if (tok === SEND) await ensureSend(a);
        else {
          const v = await ethShortfall(a);
          if (v) await sendAs("LedgerFacet", "ledgerDepositEth", [], { value: v, label: "Deposit ETH" });
        }
        return sendAs("LedgerFacet", "transfer", [cfg.escrow, tok, a], { label: "Toss into the fee mill's escrow" });
      }, { icon: "🪙", kind: "ghost", xp: 5, sound: "coin", done: "Tossed in (not counted yet)" }),
      verb("Absorb strays", "feeRouterAbsorb: books whatever sits in the mill's escrow above its counters as fees. Anyone may.", async () => {
        const [cfg, s] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterConfig", []), view("FeeRouterAdminFacet", "feeRouterStats", [])]);
        const held = await view("LedgerFacet", "balanceOf", [cfg.escrow, tok]);
        const booked = tok === ETH ? s.accumulatedETHFees : s.accumulatedSendFees;
        if (held <= booked) throw refuse(`Nothing stray in the mill's escrow: every ${tok === ETH ? "ETH" : "SEND"} there is already counted. Toss some in first.`);
        return sendAs("FeeRouterFacet", "feeRouterAbsorb", [tok], { label: "Absorb stray fees" });
      }, { icon: "📒", kind: "ghost", fn: "FeeRouterFacet.feeRouterAbsorb", xp: 15, sound: "stamp", done: "Strays booked as fees" }),
    ];
  }
}

// --- the mill's levers: the owner's settings ----------------------------------------------------------
function leversStation() {
  const fee = h("input", { type: "number", min: 1, max: 100, step: 1, value: "50", "aria-label": "Toll in basis points", "data-tip": "The router's toll in basis points: 50 = 0.5%, at most 100" });
  const tokFee = h("input", { type: "number", min: 1, max: 100, step: 1, value: "30", "aria-label": "Per-token toll in basis points", "data-tip": "A toll just for swaps that start with this token (1-100 bps)" });
  const stakers = h("input", { type: "number", min: 5000, max: 10000, step: 100, value: "8000", "aria-label": "Stakers' share in basis points", "data-tip": "The stakers' share of each grind, in basis points: at least 5,000" });
  const pol = h("input", { type: "number", min: 0, max: 2500, step: 100, value: "1000", "aria-label": "POL share in basis points", "data-tip": "Protocol-owned liquidity's share, in basis points: at most 2,500. The treasury gets the rest." });
  let tok = ETH;
  const tokChips = h("div.row", { role: "group", "aria-label": "Which input token" });
  const drawTok = () => clear(tokChips, h("span.dim", "Swaps starting with"), [[ETH, "ETH"], [SEND, "SEND"]].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(tok === v), "data-tip": `The per-token toll for swaps that start with ${l}`, onclick: () => ((tok = v), drawTok()) }, l)));
  drawTok();
  const now_ = live(async () => {
    const [cfg, e, s] = await Promise.all([view("FeeRouterAdminFacet", "feeRouterConfig", []), view("FeeRouterAdminFacet", "feeRouterEffectiveFeeBps", [ETH]), view("FeeRouterAdminFacet", "feeRouterEffectiveFeeBps", [SEND])]);
    const split = [cfg.stakerShareBps, cfg.polShareBps, cfg.treasuryShareBps];
    return h(
      "div.stack",
      rewards([
        { icon: "🧾", text: `Toll ${pct(cfg.feeBps)}`, kind: "" },
        { icon: "💠", text: `ETH-in ${pct(e)}`, kind: "ice" },
        { icon: "🪙", text: `SEND-in ${pct(s)}`, kind: "green" },
      ]),
      h(
        "div.pl-feeRouter-splitbar",
        { role: "img", "aria-label": `Split: stakers ${pct(split[0])}, POL ${pct(split[1])}, treasury ${pct(split[2])}` },
        SACKS.map((x, i) => (split[i] > 0n ? h(`i.pl-feeRouter-seg.pl-feeRouter-seg-${x.k}`, { style: { width: `${Number(split[i]) / 100}%` }, "data-tip": `${x.name}: ${pct(split[i])}` }, Number(split[i]) >= 1200 ? `${x.icon} ${pct(split[i])}` : x.icon) : null)),
      ),
    );
  });
  const presetSplit = (label, a, b) => h("button.chip.btnlike", { type: "button", "data-tip": `Fill in stakers ${a / 100}%, POL ${b / 100}%, treasury ${(10000 - a - b) / 100}%`, onclick: () => ((stakers.value = String(a)), (pol.value = String(b))) }, label);
  return station({
    icon: "🎚️",
    title: "The mill's levers",
    desc: "The owner sets the toll, a special toll per input token, and how each grind is split. At least half always goes to the stakers; POL may take up to a quarter.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: OWNER }],
    wide: true,
    children: [
      now_,
      h(
        "div.pl-feeRouter-levers",
        h("div.stack", h("label.field", "Toll (bps)", fee), h("div.row", verb("Set the toll", `feeRouterSetFeeBps: the router's toll, 1-100 bps. ${OWNER}`, () => sendAs("FeeRouterAdminFacet", "feeRouterSetFeeBps", [bpsOf(fee)], { label: "Set the router toll" }), { icon: "🧾", kind: "ghost", fn: "FeeRouterAdminFacet.feeRouterSetFeeBps", xp: 10, sound: "stamp", done: "Toll set" }))),
        h(
          "div.stack",
          tokChips,
          h("label.field", "Per-token toll (bps)", tokFee),
          h(
            "div.row",
            verb("Set per-token toll", `feeRouterSetInputTokenFee: a special toll for swaps that start with this token. ${OWNER}`, () => sendAs("FeeRouterAdminFacet", "feeRouterSetInputTokenFee", [tok, bpsOf(tokFee)], { label: "Set a per-token toll" }), { icon: "🎟️", kind: "ghost", fn: "FeeRouterAdminFacet.feeRouterSetInputTokenFee", xp: 10, sound: "stamp", done: "Per-token toll set" }),
            verb("Clear it", `feeRouterClearInputTokenFee: back to the plain toll for this token. ${OWNER}`, () => sendAs("FeeRouterAdminFacet", "feeRouterClearInputTokenFee", [tok], { label: "Clear a per-token toll" }), { icon: "🧽", kind: "ghost", fn: "FeeRouterAdminFacet.feeRouterClearInputTokenFee", xp: 10, sound: "stamp", done: "Per-token toll cleared" }),
          ),
        ),
        h(
          "div.stack",
          h("div.row.pl-feeRouter-two", h("label.field", "Stakers (bps)", stakers), h("label.field", "POL (bps)", pol)),
          h("div.row", presetSplit("All to stakers", 10000, 0), presetSplit("80 / 10 / 10", 8000, 1000), presetSplit("60 / 25 / 15", 6000, 2500)),
          h("div.row", verb("Pull the split lever", `feeRouterSetSplit(stakers, POL): the treasury gets the rest. ${OWNER}`, () => sendAs("FeeRouterAdminFacet", "feeRouterSetSplit", [bpsOf(stakers), bpsOf(pol)], { label: "Set the fee split" }), { icon: "🎚️", kind: "ghost", fn: "FeeRouterAdminFacet.feeRouterSetSplit", xp: 10, sound: "mill", done: "The split moved" })),
        ),
      ),
    ],
    actions: [verb("Take the SEND sack home", `feeRouterWithdrawSendFees: only while no SEND/ETH pool exists; once the market is open the sack must be sold instead, and the mill refuses. ${OWNER}`, () => sendAs("FeeRouterAdminFacet", "feeRouterWithdrawSendFees", [], { label: "Withdraw the SEND fees" }), { icon: "🧺", kind: "ghost", fn: "FeeRouterAdminFacet.feeRouterWithdrawSendFees", xp: 10, done: "SEND fees withdrawn" })],
  });
}
