// Riverside Market: the SEND/ETH pool of Send Valley (AmmFacet, AmmViewFacet,
// AmmAdminFacet), kept by Farmer Send.
//   The scales          the pool's two reserves on a balance over the river;
//                       the beam tips as trades move the price
//   Trading post        swap with a live quote, price impact and a slippage guard
//   Liquidity dock      pour SEND + ETH in for LP shares, pull them back out
//   Market square       the cast trades from their own accounts, so the price moves
//   Harbourmaster       keeper jobs (harvest, skim) and the market's records
//   River Warden's desk the owner's gate and embargo switches
// Every verb is one real call (or a short chain of them) on the private chain.
import { C, fmtAmount, parseUnits } from "../../chain.js";
import { CAST, G, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { P } from "../../state.js";
import { eventOf, live, pct, refuse } from "../../screens/kit.js";
import { E18, ETH, NET, SEND, castScale, ensureEth, ensureSend, ethAmount, ethPresets, ethShortfall, ethText, hasModule, minus, num, otherThan, plus, sig, tryView, who, now } from "../../screens/farms/common.js";
import { castSwap } from "../../screens/farms/dex.js";
import { burst, countUp, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";

// --- small helpers ----------------------------------------------------------------------------
const wei = (input, what = "amount") => {
  const v = String(input.value || "0").trim();
  let out;
  try {
    out = parseUnits(v, 18);
  } catch {
    throw refuse(`"${v}" is not an ${what}`);
  }
  if (out <= 0n) throw refuse(`Type an ${what} above zero first.`);
  return out;
};
const safeWei = (input) => {
  try {
    const x = parseUnits(String(input.value || "0").trim(), 18);
    return x > 0n ? x : 0n;
  } catch {
    return 0n;
  }
};
const toInput = (w, maxFrac = 6) => {
  const s = fmtAmount(w, 18, maxFrac).replace(/,/g, "");
  return s;
};
const field = (label, input) => h("label.field", label, input);
const amountInput = (value, label, tip) => h("input", { type: "number", min: 0, step: "any", value, "aria-label": label, "data-tip": tip });
const hudSend = () => document.querySelector("#hud-send");
const hudEth = () => document.querySelector("#hud-eth");
const castLine = (i, label) => `${CAST[i].emoji} ${CAST[i].name()}: ${label}`;
/** A collapsed drawer of secondary stations under the main ones, so the page stays short (on phones most of all). */
const fold = (title, tip, ...stations) => h("details.pl-amm-fold", h("summary.pl-amm-foldsum", { "data-tip": tip }, title), grid(...stations));
/** Every owner-only station, folded away at the bottom: shown to everyone, playable by the owner. */
const ownerDesk = (...stations) => fold("👑 Owner's desk", "The owner's switches for this market. Anyone may look; only the diamond's owner may use them (others are refused by the contract).", ...stations);

/** A number that counts from what it showed last time to its new value (the chain's value, always). */
const shown = new Map();
function rolling(key, value, format) {
  const el = h("span.pl-amm-roll", format(value));
  const prev = shown.get(key);
  shown.set(key, value);
  if (prev !== undefined && prev !== value && Number.isFinite(prev)) {
    el.classList.add(value > prev ? "pl-amm-up" : "pl-amm-down");
    requestAnimationFrame(() => countUp(el, prev, value, { ms: 900, format }));
  }
  return el;
}
const fmtNum = (d) => (n) => n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });

/** The SEND/ETH pool id (0n when nobody has opened it). */
const poolIdOf = () => tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n).then((x) => x ?? 0n);
/** The pool's state, reserves by token, and the AMM's fee settings. */
async function market() {
  const id = await poolIdOf();
  if (!id) return { id: 0n, open: false };
  const [p, cfg] = await Promise.all([view("AmmViewFacet", "ammPool", [id]), view("AmmViewFacet", "ammConfig", [])]);
  const eth = p.token0 === ETH ? p.reserve0 : p.reserve1;
  const send = p.token0 === ETH ? p.reserve1 : p.reserve0;
  return { id, p, cfg, eth, send, open: eth > 0n && send > 0n };
}

/** What opening the pool costs its opener now (ammOpeningFee, to the treasury): 0 once it exists, or on a diamond from before the fee. */
async function openingFee() {
  if (await poolIdOf()) return 0n;
  return BigInt((await tryView("AmmViewFacet", "ammOpeningFee")) ?? 0n);
}

// --- the scales over the river (the stage) ------------------------------------------------------
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
};
// the session's price history (SEND per ETH) per pool, read from the chain on every redraw
const history = new Map();

const PIVOT = { x: 320, y: 78 };
const ARM = 150;

function scales() {
  const ethStack = svgEl("g", { class: "pl-amm-stack" });
  const sendStack = svgEl("g", { class: "pl-amm-stack" });
  const pan = (cls, stack, label) =>
    svgEl(
      "g",
      { class: `pl-amm-pan ${cls}` },
      svgEl("path", { d: "M0,0 L-52,92 M0,0 L52,92", class: "pl-amm-string" }),
      svgEl("circle", { cx: 0, cy: 0, r: 4, class: "pl-amm-hook" }),
      stack,
      svgEl("path", { d: "M-62,92 Q0,124 62,92 Z", class: "pl-amm-dish" }),
      svgEl("text", { x: 0, y: 140, class: "pl-amm-pantext", "text-anchor": "middle" }, label),
    );
  const ethPan = pan("pl-amm-pan-eth", ethStack, "ETH");
  const sendPan = pan("pl-amm-pan-send", sendStack, "SEND");
  const beam = svgEl(
    "g",
    { class: "pl-amm-beam" },
    svgEl("rect", { x: PIVOT.x - ARM - 8, y: PIVOT.y - 6, width: ARM * 2 + 16, height: 12, rx: 6, class: "pl-amm-beambar" }),
    svgEl("circle", { cx: PIVOT.x - ARM, cy: PIVOT.y, r: 7, class: "pl-amm-beamend" }),
    svgEl("circle", { cx: PIVOT.x + ARM, cy: PIVOT.y, r: 7, class: "pl-amm-beamend" }),
  );
  const needle = svgEl("path", { d: `M${PIVOT.x},${PIVOT.y} L${PIVOT.x},${PIVOT.y - 44}`, class: "pl-amm-needle" });
  const spark = svgEl("polyline", { class: "pl-amm-spark", points: "" });
  const sparkSvg = svgEl("svg", { viewBox: "0 0 150 40", class: "pl-amm-sparksvg", role: "img", "aria-label": "SEND per ETH on this visit" }, spark);
  const svg = svgEl(
    "svg",
    { viewBox: "0 0 640 300", preserveAspectRatio: "xMidYMax meet", class: "pl-amm-svg", role: "img", "aria-label": "The SEND/ETH pool as a balance over the river" },
    svgEl(
      "defs",
      {},
      grad("pl-amm-water", "#2a7fb0", "#0b2c44"),
      grad("pl-amm-bank", "#5c7d1d", "#22300b"),
      grad("pl-amm-wood", "#b07a3e", "#5e3a17"),
      grad("pl-amm-gem", "#d6f4ff", "#2a7fb0"),
      grad("pl-amm-coin", "#e6ff6a", "#7e9a00"),
    ),
    svgEl("circle", { cx: 92, cy: 52, r: 22, class: "pl-amm-moon" }),
    ...[[40, 30], [170, 22], [250, 60], [420, 26], [560, 48], [610, 18], [-120, 40], [-300, 70], [760, 36], [900, 64]].map(([x, y]) => svgEl("circle", { cx: x, cy: y, r: 1.6, class: "pl-amm-star" })),
    svgEl("path", { d: "M-700,236 L-700,180 Q-480,120 -260,170 Q-60,110 160,176 Q320,126 470,170 Q640,118 820,168 Q1080,120 1340,176 L1340,236 Z", class: "pl-amm-hills" }),
    svgEl("rect", { x: -700, y: 236, width: 2040, height: 64, fill: "url(#pl-amm-water)" }),
    svgEl("g", { class: "pl-amm-waves" }, svgEl("path", { d: wave(244), class: "pl-amm-wave" }), svgEl("path", { d: wave(262), class: "pl-amm-wave pl-amm-wave2" }), svgEl("path", { d: wave(280), class: "pl-amm-wave" })),
    svgEl("path", { d: "M-700,300 L-700,222 Q-300,206 0,224 Q60,214 150,222 Q190,228 210,246 L210,300 Z", fill: "url(#pl-amm-bank)" }),
    svgEl("path", { d: "M1340,300 L1340,222 Q940,206 640,224 Q580,214 490,222 Q450,228 430,246 L430,300 Z", fill: "url(#pl-amm-bank)" }),
    svgEl("path", { d: `M${PIVOT.x - 40},258 L${PIVOT.x + 40},258 L${PIVOT.x + 14},${PIVOT.y + 10} L${PIVOT.x - 14},${PIVOT.y + 10} Z`, fill: "url(#pl-amm-wood)", class: "pl-amm-post" }),
    svgEl("rect", { x: PIVOT.x - 56, y: 252, width: 112, height: 12, rx: 4, fill: "url(#pl-amm-wood)" }),
    needle,
    beam,
    ethPan,
    sendPan,
    svgEl("circle", { cx: PIVOT.x, cy: PIVOT.y, r: 10, class: "pl-amm-pivot" }),
  );
  const place = (deg) => {
    const r = (deg * Math.PI) / 180;
    const lx = PIVOT.x - ARM * Math.cos(r), ly = PIVOT.y - ARM * Math.sin(r);
    const rx = PIVOT.x + ARM * Math.cos(r), ry = PIVOT.y + ARM * Math.sin(r);
    beam.style.transform = `rotate(${deg}deg)`;
    needle.style.transform = `rotate(${deg}deg)`;
    ethPan.style.transform = `translate(${lx}px, ${ly}px)`;
    sendPan.style.transform = `translate(${rx}px, ${ry}px)`;
  };
  place(0);
  const fill = (stack, n, kind) => {
    stack.replaceChildren();
    for (let i = 0; i < n; i++) {
      const col = i % 5, row = Math.floor(i / 5);
      const x = -40 + col * 20 + (row % 2 ? 10 : 0), y = 80 - row * 15;
      stack.append(kind === "eth" ? svgEl("path", { d: `M${x},${y - 11} l8,9 l-8,11 l-8,-11 Z`, fill: "url(#pl-amm-gem)", class: "pl-amm-gemi" }) : svgEl("ellipse", { cx: x, cy: y, rx: 9, ry: 5, fill: "url(#pl-amm-coin)", class: "pl-amm-coini" }));
    }
  };
  return { svg, place, ethPan, sendPan, spark, sparkSvg, fill: (e, s) => (fill(ethStack, e, "eth"), fill(sendStack, s, "send")) };
}
function grad(id, a, b) {
  return svgEl("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl("stop", { offset: "0", "stop-color": a }), svgEl("stop", { offset: "1", "stop-color": b }));
}
const wave = (y) => {
  let d = `M-720,${y}`;
  for (let x = -720; x < 1400; x += 40) d += ` q10,-6 20,0 t20,0`;
  return d;
};

/** The pool on the scales; redraws in place (so the beam swings) after every action. */
function riverStage(ctx) {
  const sc = scales();
  const banner = h("div.pl-amm-banner");
  const readout = h("div.pl-amm-readout");
  const shout = h("div.pl-amm-shout", { "aria-live": "polite" });
  const closed = h("div.pl-amm-closed", h("b.display", "Market closed"), h("span", "Nobody has poured the first SEND and ETH yet. The first deposit sets the starting price."));
  const dockL = h("i.pl-amm-dock.pl-amm-dockl", { "aria-hidden": "true" });
  const dockR = h("i.pl-amm-dock.pl-amm-dockr", { "aria-hidden": "true" });
  const sparkChip = h("span.chip.pl-amm-sparkchip", { "data-tip": "SEND per ETH each time the market redrew on this visit, read from the pool's reserves" }, h("small", "this visit"), sc.sparkSvg);
  const box = h("div.pl-amm-stagebox", sc.svg, dockL, dockR, shout, closed);
  let first = true;
  const draw = async () => {
    const m = await market();
    box.classList.toggle("is-closed", !m.open);
    if (!m.open) {
      sc.place(0);
      sc.fill(0, 0);
      clear(banner, h("span.chip.gold", { "data-tip": "ammPoolOf(ETH, SEND) returns 0 until someone opens the pool" }, m.id ? `Pool #${m.id} is open but empty` : "No pool on the river yet"));
      clear(readout);
      return;
    }
    const sendPerEth = num(m.send) / num(m.eth);
    const key = String(m.id);
    if (!history.has(key)) history.set(key, []);
    const hist = history.get(key);
    if (!hist.length || hist[hist.length - 1] !== sendPerEth) hist.push(sendPerEth);
    if (hist.length > 40) hist.splice(0, hist.length - 40);
    const ref = hist[0];
    // ETH heavier (SEND got pricier) tips the ETH pan (left) down
    const drift = Math.log(ref / sendPerEth);
    const deg = Math.max(-16, Math.min(16, -drift * 40));
    sc.place(deg);
    const scale = Math.exp(drift / 2);
    sc.fill(Math.max(2, Math.min(15, Math.round(8 * scale))), Math.max(2, Math.min(15, Math.round(8 / scale))));
    // the sparkline
    const lo = Math.min(...hist), hi = Math.max(...hist);
    const pts = hist.map((v, i) => `${hist.length === 1 ? 75 : 4 + (i * 142) / (hist.length - 1)},${hi === lo ? 20 : 36 - ((v - lo) / (hi - lo)) * 32}`).join(" ");
    sc.spark.setAttribute("points", pts);
    const spot = await view("AmmViewFacet", "ammSpotPrice", [SEND, ETH]);
    const change = (ref / sendPerEth - 1) * 100;
    clear(
      banner,
      h("span.chip.green", { "data-tip": "ammSpotPrice(ETH, SEND) read from the reserves, before any fee" }, `1 ETH = ${sig(sendPerEth, 6)} SEND`),
      h("span.chip.ice", { "data-tip": "ammSpotPrice(SEND, ETH): the same price the other way round" }, `1 SEND = ${sig(num(spot), 4)} ETH`),
      hist.length > 1 ? sparkChip : null,
      Math.abs(change) >= 0.005 ? h(`span.chip.${change > 0 ? "green" : "red"}`, { "data-tip": "How far SEND's price has moved since you came into the market on this visit" }, `SEND ${change > 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(2)}% this visit`) : h("span.chip", { "data-tip": "SEND's price has not moved since you came in" }, "SEND steady this visit"),
      m.p.disabled ? h("span.chip.red", { "data-tip": "The owner closed this pool's gate (ammSetPoolDisabled): no swaps or deposits, withdrawals stay open" }, "⛔ Gate closed") : null,
    );
    clear(
      readout,
      stat({ label: "ETH on the scales", value: rolling(`${key}:eth`, num(m.eth), fmtNum(4)), unit: "ETH", icon: "💠", kind: "ice", tip: "The pool's ETH reserve (AmmViewFacet.ammPool)" }),
      stat({ label: "Pool depth", value: rolling(`${key}:lp`, num(m.p.totalSupply), fmtNum(2)), unit: "LP", icon: "💧", tip: "LP shares in existence, the dead escrow's locked 1,000 wei included" }),
      stat({ label: "SEND on the scales", value: rolling(`${key}:send`, num(m.send), fmtNum(0)), unit: "SEND", icon: "🪙", kind: "green", tip: "The pool's SEND reserve (AmmViewFacet.ammPool)" }),
    );
    if (!first) pulse(readout, 1.03);
    first = false;
  };
  G.refreshers.add(draw);
  draw().catch(() => {});
  const api = {
    el: h("div.stack", banner, box, readout),
    draw,
    /** A character's line over the scales for a few seconds. */
    shout(i, text) {
      clear(shout, say(i, text));
      shout.classList.remove("on");
      void shout.offsetWidth;
      shout.classList.add("on");
    },
    /** Coins and gems fly over the river for a trade: ethIn = ETH went into the pool. */
    flow(ethIn, ethAmt, sendAmt) {
      const left = sc.ethPan, right = sc.sendPan;
      const r = box.getBoundingClientRect();
      const edgeL = dockL, edgeR = dockR;
      if (ethIn) {
        flyTo(edgeL, left, { icon: "💠", count: 6 });
        flyTo(right, edgeR, { icon: "🪙", count: 6 });
        floatText(left, `+${sig(num(ethAmt), 4)} ETH`, { kind: "gain" });
        floatText(right, `−${sig(num(sendAmt), 4)} SEND`, { kind: "loss" });
      } else {
        flyTo(edgeR, right, { icon: "🪙", count: 6 });
        flyTo(left, edgeL, { icon: "💠", count: 6 });
        floatText(right, `+${sig(num(sendAmt), 4)} SEND`, { kind: "gain" });
        floatText(left, `−${sig(num(ethAmt), 4)} ETH`, { kind: "loss" });
      }
      burst({ x: r.left + r.width / 2, y: r.top + r.height * 0.88 }, { kind: "gems", count: 14, up: 0.6 });
    },
    pour(ethAmt, sendAmt) {
      flyTo(hudEth() ?? box, sc.ethPan, { icon: "💠", count: 7 });
      flyTo(hudSend() ?? box, sc.sendPan, { icon: "🪙", count: 7 });
      floatText(sc.ethPan, `+${sig(num(ethAmt), 4)} ETH`, { kind: "heal" });
      floatText(sc.sendPan, `+${sig(num(sendAmt), 4)} SEND`, { kind: "heal" });
    },
    shake: () => shake(box, 7, 380),
  };
  return api;
}

/** The SEND/ETH legs of an AmmSwap event: { ethIn, eth, send }. */
function swapLegs(r) {
  const e = eventOf(r, "AmmSwap");
  if (!e) return null;
  const ethIn = e.amount0In > 0n; // token0 is ETH (ids sort 1 < 2)
  return { ethIn, eth: ethIn ? e.amount0In : e.amount0Out, send: ethIn ? e.amount1Out : e.amount1In };
}

// --- the play layer -----------------------------------------------------------------------------
export default {
  hostWho: 5,
  host: async () => {
    const m = await market().catch(() => ({ open: false }));
    return m.open
      ? "Howdy, partner. SEND on one bank, ETH on the other, and the scales keep x times y the same. Trade, pour, or just watch the folks go at it."
      : "The market stall's built but the scales are empty. Pour in the first SEND and ETH and you set the starting price for the whole valley.";
  },
  intro: [
    { who: 5, text: "Howdy! Farmer Send. This here's the Riverside Market: one pool, SEND on one bank of the river, ETH on the other." },
    { who: 5, text: "Whatever you put in one pan comes out of the other, and the scales keep x times y the same. A big trade tips 'em hard." },
    { act: "point", text: "Pour both sides in at the dock and you earn 0.25% of every trade. Every button here is a real call to the diamond's AmmFacet." },
  ],

  /** The badge on the map: a market nobody has opened. */
  async ready() {
    const id = await poolIdOf();
    return id ? null : { count: 1, text: "Riverside Market: pour the first SEND and ETH to open the pool" };
  },

  async play(root, ctx) {
    useCss("css/play/amm.css");
    const m = await market().catch(() => ({ open: false }));
    const stage = riverStage(ctx);
    root.append(
      grid(
        station({
          icon: "⚖️",
          title: "The scales of the river",
          desc: "The pool, live from the chain: ETH in the left pan, SEND in the right. Trades push one pan down and lift the other; the beam shows how far the price has moved since you came in.",
          wide: true,
          children: [stage.el],
        }),
        tradingPost(stage, m.open),
        liquidityDock(stage, ctx, m.open),
        m.open ? marketSquare(stage) : null,
      ),
      fold("⚓ Harbormaster's office", "Keeper jobs anyone may do (harvest the treasury's cut, skim strays) and the market's records", harbourmaster()),
      ownerDesk(wardensDesk()),
    );
  },
};

// --- trading post: the swap ------------------------------------------------------------------
function tradingPost(stage, open) {
  const st = { dir: "buy", mode: "in", slip: 100n, wallet: true };
  const amount = amountInput(ethText(0.05), "Amount", "How much, in whole tokens");
  const amountLabel = h("span", "You pay (ETH)");
  const quoteBox = h("div.pl-amm-quote", { "aria-live": "polite" });
  const presetBox = h("div");
  const walletBox = h("input", { type: "checkbox", checked: true, "aria-label": "Pay ETH from my wallet", "data-tip": "On: the ETH comes from your wallet with the call (ammSwapExactEthIn / ammSwapEthForExactOut). Off: from your ETH in the ledger (ammSwapExactIn / ammSwapExactOut)." });
  const walletRow = h("label.row.pl-amm-check", walletBox, "Pay the ETH from my wallet");
  walletBox.addEventListener("change", () => ((st.wallet = walletBox.checked), requote()));
  const pathOf = () => (st.dir === "buy" ? [ETH, SEND] : [SEND, ETH]);
  const symIn = () => (st.dir === "buy" ? "ETH" : "SEND");
  const symOut = () => (st.dir === "buy" ? "SEND" : "ETH");

  let run = 0;
  let timer = 0;
  let last = null;
  /** Reads a fresh quote from the chain: what you pay, what you get, the guard, the impact. */
  async function quote() {
    const m = await market();
    if (!m.open) return { why: "The market is closed: open it first in the \"Open the market\" station." };
    const a = safeWei(amount);
    if (!a) return { why: "Type an amount to see a live quote." };
    const path = pathOf();
    const [spot, cfg] = await Promise.all([view("AmmViewFacet", "ammSpotPrice", [path[0], path[1]]), view("AmmViewFacet", "ammConfig", [])]);
    let pay, get;
    if (st.mode === "in") {
      pay = a;
      get = await view("AmmFacet", "ammQuoteExactIn", [path, a]);
    } else {
      get = a;
      pay = await view("AmmFacet", "ammQuoteExactOut", [path, a]);
    }
    const ideal = (((pay * spot) / E18) * (10000n - cfg.feeBps)) / 10000n;
    const impact = ideal > 0n && get < ideal ? Number(((ideal - get) * 10000n) / ideal) / 100 : 0;
    return { path, pay, get, impact, feeBps: cfg.feeBps, min: minus(get, st.slip), max: plus(pay, st.slip), spot };
  }
  const requote = () => {
    clearTimeout(timer);
    timer = setTimeout(drawQuote, 200);
  };
  async function drawQuote() {
    const mine = ++run;
    let q;
    try {
      q = await quote();
    } catch (e) {
      q = { why: e?.decoded?.text ?? String(e?.message ?? e) };
    }
    if (mine !== run) return;
    last = q.why ? null : q;
    if (q.why) return clear(quoteBox, h("p.dim", q.why));
    const kind = q.impact < 1 ? "green" : q.impact < 5 ? "gold" : "red";
    clear(
      quoteBox,
      h(
        "div.pl-amm-qbig",
        h("small", st.mode === "in" ? "You get about" : "You pay about"),
        h("b.display", st.mode === "in" ? `${sig(num(q.get), 6)} ${symOut()}` : `${sig(num(q.pay), 6)} ${symIn()}`),
      ),
      meter({ label: "Price impact", value: Math.min(q.impact, 15), max: 15, kind, text: `${q.impact.toFixed(2)}%`, icon: "🌊", tip: "How far your trade moves the pool's price, on top of the 0.3% fee (read from ammQuoteExactIn/Out against ammSpotPrice)" }),
      rewards([
        { icon: "🧾", text: `Fee ${pct(q.feeBps)}`, kind: "" },
        st.mode === "in" ? { icon: "🛡️", text: `At least ${sig(num(q.min), 6)} ${symOut()}`, kind: "green" } : { icon: "🛡️", text: `At most ${sig(num(q.max), 6)} ${symIn()}`, kind: "green" },
      ]),
      q.impact > 15 ? h("p.pl-amm-warn", "⚠️ A huge trade for this pool: you would pay far over the spot price.") : null,
    );
  }
  amount.addEventListener("input", requote);

  const dirChips = h("div.row.pl-amm-dir", { role: "group", "aria-label": "Buy or sell" });
  const modeChips = h("div.row", { role: "group", "aria-label": "Exact in or exact out" });
  const slipChips = h("div.row", { role: "group", "aria-label": "Slippage guard" });
  const drawChips = () => {
    clear(
      dirChips,
      [["buy", "🌾 Buy SEND", "ETH in, SEND out"], ["sell", "💎 Sell SEND", "SEND in, ETH out"]].map(([v, l, t]) => h("button.chip.btnlike.pl-amm-bigchip", { type: "button", "aria-pressed": String(st.dir === v), "data-tip": t, onclick: () => ((st.dir = v), resetAmount(), drawChips(), requote()) }, l)),
    );
    clear(
      modeChips,
      [["in", "Exact in", "You fix what you pay; the pool decides what you get (ammQuoteExactIn)"], ["out", "Exact out", "You fix what you get; the pool decides what you pay (ammQuoteExactOut)"]].map(([v, l, t]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.mode === v), "data-tip": t, onclick: () => ((st.mode = v), resetAmount(), drawChips(), requote()) }, l)),
    );
    clear(
      slipChips,
      h("span.dim", "Slippage guard"),
      [50n, 100n, 300n].map((v) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.slip === v), "data-tip": `The swap reverts if the price moves against you by more than ${Number(v) / 100}% before it lands`, onclick: () => ((st.slip = v), drawChips(), requote()) }, `${Number(v) / 100}%`)),
    );
    walletRow.hidden = st.dir !== "buy";
    amountLabel.textContent = st.mode === "in" ? `You pay (${symIn()})` : `You get (${symOut()})`;
    const list = st.mode === "in" ? (st.dir === "buy" ? ethPresets(0.01, 0.05, 0.1, 0.5) : [["100k", "100000"], ["500k", "500000"], ["1M", "1000000"], ["5M", "5000000"]]) : st.dir === "buy" ? [["100k", "100000"], ["500k", "500000"], ["1M", "1000000"]] : ethPresets(0.01, 0.05, 0.1);
    clear(presetBox, presets(amount, list));
  };
  const resetAmount = () => (amount.value = st.mode === "in" ? (st.dir === "buy" ? ethText(0.05) : "500000") : st.dir === "buy" ? "500000" : ethText(0.05));
  drawChips();
  drawQuote();
  G.refreshers.add(drawQuote);

  const swap = verb(
    "Swap",
    "Trades on the SEND/ETH pool at the live quote, guarded by your slippage: ammSwapExactIn / ammSwapExactOut from your ledger (topped up from your wallet first if it is short), or ammSwapExactEthIn / ammSwapEthForExactOut with ETH from your wallet",
    async () => {
      const q = await quote();
      if (q.why) throw refuse(q.why);
      const ethIn = q.path[0] === ETH;
      const fromWallet = ethIn && st.wallet;
      if (!fromWallet) {
        // short in the ledger? top it up from your own wallet first (ledgerDepositEth / approve + ledgerDepositSend)
        const need = st.mode === "in" ? q.pay : q.max;
        if (ethIn) await ensureEth(need);
        else await ensureSend(need);
      }
      let r;
      if (st.mode === "in") r = fromWallet ? await sendAs("AmmFacet", "ammSwapExactEthIn", [q.path, q.min, me()], { value: q.pay, label: "Swap ETH from wallet" }) : await sendAs("AmmFacet", "ammSwapExactIn", [q.path, q.pay, q.min, me()], { label: "Swap" });
      else r = fromWallet ? await sendAs("AmmFacet", "ammSwapEthForExactOut", [q.path, q.get, me()], { value: q.max, label: "Buy exact SEND with wallet ETH" }) : await sendAs("AmmFacet", "ammSwapExactOut", [q.path, q.get, q.max, me()], { label: "Swap for an exact amount" });
      return r;
    },
    {
      icon: "🔁",
      big: open,
      fn: ["AmmFacet.ammSwapExactIn", "AmmFacet.ammSwapExactOut", "AmmFacet.ammSwapExactEthIn", "AmmFacet.ammSwapEthForExactOut"],
      xp: 25,
      quest: "swap",
      sound: "swap",
      done: "Swapped on the river",
      after: (r, b) => {
        const legs = swapLegs(r);
        if (!legs) return;
        stage.flow(legs.ethIn, legs.eth, legs.send);
        stage.shake();
        if (legs.ethIn) flyTo(b, "#hud-send", { icon: "🪙", count: 8 });
        else flyTo(b, "#hud-eth", { icon: "💠", count: 8 });
        floatText(b, legs.ethIn ? `+${sig(num(legs.send), 4)} SEND` : `+${sig(num(legs.eth), 6)} ETH`, { kind: "gain", big: true });
      },
    },
  );
  return station({
    icon: "🔁",
    title: "Trading post",
    desc: "Trade one bank for the other. The quote is read from the chain as you type; the slippage guard makes the swap revert instead of filling at a worse price.",
    glow: open,
    tags: [{ text: "x · y = k", kind: "ice", tip: "Constant product: the pool's ETH times its SEND stays the same through every swap (it grows with the fee)" }, { text: "0.3% fee", kind: "gold", tip: "0.25% to liquidity providers, 0.05% to the treasury, as in Uniswap V2" }],
    children: [dirChips, modeChips, h("label.field", amountLabel, amount), presetBox, walletRow, slipChips, quoteBox],
    actions: [swap],
  });
}

// --- liquidity dock: pour in, pull out ------------------------------------------------------------
function liquidityDock(stage, ctx, open) {
  // on the testnet a player's SEND comes from the faucet (10,000,000 a day), so the default pour is smaller
  const sendIn = amountInput(NET.testnet ? "1000000" : "20000000", "SEND to pour", "SEND to pour in, in whole tokens");
  const ethIn = amountInput(ethText(2), "ETH to pour", "ETH to pour in, in whole tokens");
  const linked = h("input", { type: "checkbox", checked: true, "aria-label": "Keep the pool's ratio", "data-tip": "Fill the ETH in automatically at the pool's current ratio as you type the SEND" });
  const addQuote = h("div.pl-amm-quote", { "aria-live": "polite" });
  const position = h("div");
  let pctOut = 50n;
  const outChips = h("div.row", { role: "group", "aria-label": "How much to pull out" });
  const remQuote = h("div.pl-amm-quote", { "aria-live": "polite" });

  const match = async () => {
    if (!linked.checked) return;
    const m = await market();
    if (!m.open) return;
    const s = safeWei(sendIn);
    if (s) ethIn.value = toInput((s * m.eth) / m.send + 1n, 8);
  };
  let t1 = 0;
  sendIn.addEventListener("input", () => {
    clearTimeout(t1);
    t1 = setTimeout(async () => (await match().catch(() => {}), drawAdd()), 200);
  });
  ethIn.addEventListener("input", () => {
    linked.checked = false;
    clearTimeout(t1);
    t1 = setTimeout(drawAdd, 200);
  });
  let addRun = 0;
  async function drawAdd() {
    const mine = ++addRun;
    try {
      const a = safeWei(sendIn), b = safeWei(ethIn);
      if (!a || !b) return clear(addQuote, h("p.dim", "Type both amounts to see what you would get."));
      const m = await market();
      const q = await view("AmmViewFacet", "ammQuoteAddLiquidity", [SEND, ETH, a, b]);
      let share = 100;
      if (m.id) {
        const lp = await view("LedgerFacet", "balanceOf", [me(), await view("AmmFacet", "ammLpTokenId", [m.id])]);
        share = num(m.p.totalSupply + q.liquidity) ? (num(lp + q.liquidity) / num(m.p.totalSupply + q.liquidity)) * 100 : 100;
      }
      if (mine !== addRun) return;
      clear(
        addQuote,
        rewards([
          { icon: "🪙", text: `${sig(num(q.amountA), 6)} SEND in`, kind: "green" },
          { icon: "💠", text: `${sig(num(q.amountB), 6)} ETH in`, kind: "ice" },
          { icon: "💧", text: `${sig(num(q.liquidity), 6)} LP shares`, kind: "" },
        ]),
        meter({ label: "Your share of the pool after", value: share, max: 100, kind: "green", text: `${share.toFixed(2)}%`, icon: "🥧", tip: "Your LP shares over all LP shares once this lands (ammQuoteAddLiquidity)" }),
        m.open ? null : h("p.dim", "The first deposit sets the price: 1,000 wei of LP is locked forever in the dead escrow, as in Uniswap V2."),
      );
    } catch (e) {
      if (mine === addRun) clear(addQuote, h("p.pl-amm-warn", e?.decoded?.text ?? String(e?.message ?? e)));
    }
  }
  let remRun = 0;
  async function drawRemove() {
    const mine = ++remRun;
    const m = await market().catch(() => ({ id: 0n }));
    clear(outChips, [25n, 50n, 75n, 100n].map((v) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(pctOut === v), "data-tip": `Pull out ${v}% of your LP shares`, onclick: () => ((pctOut = v), drawRemove()) }, `${v}%`)));
    if (!m.id) return clear(remQuote, h("p.dim", "Nothing to pull out: the pool isn't open."));
    const [mine2] = await Promise.all([view("AmmViewFacet", "ammPositionsOf", [me()])]);
    const pos = [...mine2].find((x) => x.poolId === m.id);
    if (mine !== remRun) return;
    if (!pos || !pos.liquidity) {
      clear(position, tile({ icon: "💧", title: "No LP shares", sub: "Pour in to get some", rarity: "common", tip: "ammPositionsOf: you hold none in this pool" }));
      return clear(remQuote, h("p.dim", "You hold no LP shares to pull out."));
    }
    const share = (num(pos.liquidity) / num(m.p.totalSupply)) * 100;
    clear(
      position,
      h(
        "div.pl-amm-pos",
        tile({ icon: "💧", title: `${sig(num(pos.liquidity), 6)} LP`, sub: `${share.toFixed(2)}% of the pool`, rarity: share >= 50 ? "legendary" : share >= 10 ? "epic" : "rare", tip: `Ledger id ${"0x" + pos.lpTokenId.toString(16)} (ammLpTokenId): kind LP, sub-id = pool id` }),
        h("div.stack", stat({ label: "Worth now", value: `${sig(num(pos.amount1), 6)}`, unit: "SEND", icon: "🪙", kind: "green", tip: "What burning all your LP shares would pay now (ammPositionsOf)" }), stat({ label: "and", value: `${sig(num(pos.amount0), 6)}`, unit: "ETH", icon: "💠", kind: "ice", tip: "The ETH side of your position" })),
      ),
    );
    const liq = (pos.liquidity * pctOut) / 100n;
    const q = await view("AmmViewFacet", "ammQuoteRemoveLiquidity", [SEND, ETH, liq]);
    if (mine !== remRun) return;
    clear(remQuote, rewards([{ icon: "🔥", text: `Burn ${sig(num(liq), 6)} LP`, kind: "" }, { icon: "🪙", text: `${sig(num(q.amountA), 6)} SEND back`, kind: "green" }, { icon: "💠", text: `${sig(num(q.amountB), 6)} ETH back`, kind: "ice" }]));
  }
  const redraw = async () => {
    await match().catch(() => {});
    drawAdd();
    drawRemove().catch(() => {});
  };
  G.refreshers.add(() => match().catch(() => {}).then(drawAdd));
  G.refreshers.add(() => drawRemove().catch(() => {}));
  redraw();

  const pour = async (fromWallet) => {
    const a = wei(sendIn, "SEND amount"), b = wei(ethIn, "ETH amount");
    const q = await view("AmmViewFacet", "ammQuoteAddLiquidity", [SEND, ETH, a, b]);
    const fee = await openingFee(); // the first deposit opens the pool: its fee comes off the top
    await ensureSend(a);
    if (!fromWallet) await ensureEth(b + fee);
    const r = fromWallet
      ? await sendAs("AmmFacet", "ammAddLiquidityEth", [SEND, a, minus(q.amountA, 100n), minus(q.amountB, 100n), me()], { value: b + fee, label: "Pour liquidity (wallet ETH)" })
      : await sendAs("AmmFacet", "ammAddLiquidity", [SEND, ETH, a, b, minus(q.amountA, 100n), minus(q.amountB, 100n), me()], { label: "Pour liquidity" });
    return r;
  };
  const afterPour = (r, b) => {
    const e = eventOf(r, "AmmMint");
    if (e) {
      stage.pour(e.amount0, e.amount1);
      floatText(b, `+${sig(num(e.liquidity), 4)} LP`, { kind: "gain", big: true });
    }
    if (!open) {
      flash("rgba(198,240,0,.35)", 420);
      setTimeout(() => ctx.refresh(), 1400);
    }
  };
  // on the testnet the ETH goes with the call by default: one wallet pop-up fewer than topping the ledger up first
  const walletEth = h("input", { type: "checkbox", checked: NET.testnet || null, "aria-label": "ETH from my wallet", "data-tip": "On: the ETH comes from your wallet with the call (ammAddLiquidityEth). Off: from your ledger ETH, topped up from your wallet if short (ammAddLiquidity)." });
  const pourBtn = verb(open ? "Pour in" : "Open the market", `${open ? "" : "The first deposit opens the pool and sets its price; opening a pool that doesn't exist yet also pays the 0.006 ETH opening fee to the treasury (ammOpeningFee). "}ammAddLiquidity puts SEND and ETH from your ledger into the pool for LP shares (your ledger is topped up from your wallet first if short); with "ETH from my wallet" ticked it is ammAddLiquidityEth, the ETH sent with the call`, () => pour(walletEth.checked), {
    icon: open ? "💧" : "🌱",
    big: !open,
    kind: open ? "primary" : "gold",
    fn: ["AmmFacet.ammAddLiquidity", "AmmFacet.ammAddLiquidityEth"],
    step: open ? null : ["f-lp", "f-swap"],
    xp: 40,
    quest: "lp",
    sound: "pour",
    fx: "gems",
    win: !open,
    done: open ? "Liquidity poured in" : "The Riverside Market is open",
    after: afterPour,
  });
  const emptyPool = !open
    ? verb("Open an empty stall", "ammCreatePool(SEND, ETH): opens the pool with nothing in it, for the 0.006 ETH opening fee to the treasury (ammOpeningFee). Anyone may; only SEND/ETH is allowed. The first deposit still sets the price.", async () => sendAs("AmmFacet", "ammCreatePool", [SEND, ETH], { value: await ethShortfall(await openingFee()), label: "Open the SEND/ETH pool" }), { icon: "🏗️", kind: "ghost", fn: "AmmFacet.ammCreatePool", xp: 15, sound: "hammer", done: "The pool is open (and empty)" })
    : null;
  const pull = verb(
    "Pull out",
    "ammRemoveLiquidity: burns that part of your LP shares for your share of both reserves. Always open, even while the market is paused.",
    async () => {
      const m = await market();
      if (!m.id) throw refuse("The pool isn't open.");
      const pos = [...(await view("AmmViewFacet", "ammPositionsOf", [me()]))].find((x) => x.poolId === m.id);
      if (!pos || !pos.liquidity) throw refuse("You hold no LP shares in this pool.");
      const liq = (pos.liquidity * pctOut) / 100n;
      const q = await view("AmmViewFacet", "ammQuoteRemoveLiquidity", [SEND, ETH, liq]);
      return sendAs("AmmFacet", "ammRemoveLiquidity", [SEND, ETH, liq, minus(q.amountA, 100n), minus(q.amountB, 100n), me()], { label: "Pull liquidity out" });
    },
    {
      icon: "🪣",
      kind: "ghost",
      fn: "AmmFacet.ammRemoveLiquidity",
      xp: 25,
      sound: "cashout",
      done: "Liquidity pulled out",
      after: (r, b) => {
        const e = eventOf(r, "AmmBurn");
        if (!e) return;
        flyTo(b, "#hud-send", { icon: "🪙", count: 6 });
        flyTo(b, "#hud-eth", { icon: "💠", count: 5 });
        floatText(b, `+${sig(num(e.amount1), 4)} SEND · +${sig(num(e.amount0), 4)} ETH`, { kind: "gain" });
      },
    },
  );
  // Farm tools (optional module): a pool nobody owns any share of starts again at the price you pour
  const restartNote = h("div");
  const restart = hasModule("farmTools")
    ? verb(
        "Restart the market",
        "farmToolsAmmRestart: only when nobody owns any of the pool (farmToolsAmmRestartable: just the 1,000 shares locked at its first deposit). The dust its reserves still hold goes to the treasury, and your SEND and ETH become a fresh first deposit at exactly your ratio (your ledger is topped up from your wallet if short)",
        async () => {
          const m = await market();
          if (!m.id) throw refuse("There's no pool to restart: open the market instead.");
          const [can] = await view("FarmToolsFacet", "farmToolsAmmRestartable", [m.id]);
          if (!can) throw refuse("Someone still owns part of this pool, so it can't be restarted.");
          const a = wei(sendIn, "SEND amount"), b = wei(ethIn, "ETH amount");
          await ensureSend(a);
          return sendAs("FarmToolsFacet", "farmToolsAmmRestart", [SEND, ETH, a, b, me()], { value: await ethShortfall(b), label: "Restart the market" });
        },
        { icon: "🔁", kind: "gold", fn: "FarmToolsFacet.farmToolsAmmRestart", xp: 40, sound: "pour", fx: "gems", done: "The market starts again at your price", after: afterPour },
      )
    : null;
  if (restart) {
    (async () => {
      const m = await market();
      const r = m.id ? await tryView("FarmToolsFacet", "farmToolsAmmRestartable", [m.id]) : null;
      clear(restartNote, r?.[0] ? say(5, `Nobody owns this pool any more: only its locked 1,000 shares and ${sig(num(m.send), 4)} SEND / ${sig(num(m.eth), 6)} ETH of dust are left. Restart it at your own price.`) : null);
      restart.hidden = !r?.[0];
    })().catch(() => {});
  }
  const matchChip = h("div.row", h("label.row.pl-amm-check", linked, "Keep the pool's ratio"), h("label.row.pl-amm-check", walletEth, "ETH from my wallet"));
  return station({
    icon: open ? "💧" : "🌱",
    title: open ? "Liquidity dock" : "Open the market",
    desc: open ? "Pour SEND and ETH in together at the pool's ratio and earn 0.25% of every trade. Your LP shares live in the ledger; pull them out any time." : `The river is empty. Pour the first SEND and ETH: your ratio becomes the valley's price. Around 10,000,000 SEND per ${NET.testnet ? "0.001 ETH (one game ETH on the testnet)" : "ETH"} is the valley's.`,
    glow: !open,
    children: [position, h("div.row.pl-amm-two", field("SEND", sendIn), field("ETH", ethIn)), presets(sendIn, [["1M", "1000000"], ["5M", "5000000"], ["10M", "10000000"], ["25M", "25000000"]]), matchChip, addQuote, restartNote, open ? h("h4.pl-amm-sub", "Pull out") : null, open ? outChips : null, open ? remQuote : null],
    actions: [pourBtn, emptyPool, open ? pull : null, restart],
  });
}

// --- market square: the cast trades ------------------------------------------------------------
// ETH in game units (ethAmount: a thousandth on the testnet, where the cast's pocket money is shared)
const PERSONAS = () => [
  { i: 3, line: "Sell! Sell! It's going to zero!", what: "panic-sells 2,000,000 SEND", dir: "sell", amt: 2_000_000n * E18 },
  { i: 4, line: "Buying the dip. I never sell.", what: `buys SEND with ${ethText(0.2)} ETH`, dir: "buy", amt: ethAmount(0.2) },
  { i: 7, line: "Aping in, ser. Wen moon?", what: `apes in with ${ethText(0.05)} ETH`, dir: "buy", amt: ethAmount(0.05) },
  { i: 2, line: "Heh. Let's see who's holding the bag.", what: "dumps 3,000,000 SEND", dir: "sell", amt: 3_000_000n * E18 },
  { i: 5, line: "I keep a little honest liquidity in the river myself.", what: `pours ${(Number(castScale(5_000_000n * E18) / E18)).toLocaleString("en-US")} SEND and matching ETH into the pool`, lp: true },
];

function marketSquare(stage) {
  const cast = PERSONAS().filter((p) => p.i !== (P.player ?? 0) && C.accounts[p.i]);
  const byI = (i) => cast.find((p) => p.i === i);
  /** One character's move from their own account: a swap, or (the farmer) a deposit. */
  const move = async (p) => {
    const m = await market();
    if (!m.open) throw refuse("The market is closed: open it first in the \"Open the market\" station.");
    stage.shout(p.i, p.line);
    if (p.lp) {
      const from = C.accounts[p.i];
      const s = castScale(5_000_000n * E18);
      const e = (s * m.eth) / m.send + 1n;
      await ensureSend(s, from);
      await ensureEth(e, from);
      const r = await sendAs("AmmFacet", "ammAddLiquidity", [SEND, ETH, s, e, minus(s, 300n), minus(e, 300n), from], { from, label: castLine(p.i, "pours liquidity") });
      const ev = eventOf(r, "AmmMint");
      if (ev) stage.pour(ev.amount0, ev.amount1);
      return r;
    }
    const r = await castSwap(p.i, p.dir, p.amt);
    const legs = swapLegs(r);
    if (legs) {
      stage.flow(legs.ethIn, legs.eth, legs.send);
      await stage.draw();
    }
    return r;
  };
  let pick = cast[0]?.i ?? 1;
  const line = h("div.pl-amm-pickline", { "aria-live": "polite" });
  const drawLine = () => {
    const p = byI(pick);
    if (p) clear(line, say(pick, p.line), h("small.dim", `${CAST[pick].name()} ${p.what}, from their own account.`));
  };
  drawLine();
  const picker = castPicker({ value: pick, skip: CAST.map((_, i) => i).filter((i) => !byI(i)), onPick: (i) => ((pick = i), drawLine()), label: "Who makes a move?" });
  return station({
    icon: "🎭",
    title: "Market square",
    desc: "The valley folk trade too, each from their own account. Every trade is real and moves the price for you, the oracle and the fee mill.",
    children: [picker, line],
    actions: [
      verb("Make their move", "The character you picked acts from their own account (topping their ledger up from their own wallet first): a swap with ammSwapExactIn, or for the farmer a deposit with ammAddLiquidity. It moves the market for everyone.", () => move(byI(pick)), { icon: "🎲", xp: 10, sound: "swap", done: "The market moved", after: () => stage.shake() }),
      verb(
        "Market day!",
        "Three of the traders above swap one after another from their own accounts (ammSwapExactIn each). Watch the scales swing between trades.",
        async () => {
          const traders = cast.filter((p) => !p.lp).sort(() => Math.random() - 0.5).slice(0, 3);
          let r = null;
          for (const p of traders) {
            r = await move(p);
            await new Promise((res) => setTimeout(res, 700));
          }
          return r;
        },
        { icon: "🎪", kind: "gold", xp: 25, sound: "coins", done: "Market day is over" },
      ),
    ],
  });
}

// --- harbourmaster: keeper jobs and records ------------------------------------------------------
function harbourmaster() {
  const records = live(async () => {
    const [n, cfg, ofSend, blockedS, blockedE, accE, accS] = await Promise.all([
      view("AmmViewFacet", "ammPoolCount", []),
      view("AmmViewFacet", "ammConfig", []),
      view("AmmViewFacet", "ammPoolsOfToken", [SEND]),
      view("AmmViewFacet", "ammIsTokenBlocked", [SEND]),
      view("AmmViewFacet", "ammIsTokenBlocked", [ETH]),
      view("AmmViewFacet", "ammAccounted", [ETH]),
      view("AmmViewFacet", "ammAccounted", [SEND]),
    ]);
    const rows = [];
    if (n > 0n) {
      const p = await view("AmmViewFacet", "ammPoolAt", [0n]);
      const [res, cum, lpId, t] = await Promise.all([view("AmmFacet", "ammReserves", [p.poolId]), view("AmmViewFacet", "ammCumulativePrices", [p.poolId]), view("AmmFacet", "ammLpTokenId", [p.poolId]), now()]);
      const next = Number(p.lastHarvestAt) + Number(cfg.harvestInterval);
      rows.push(
        h(
          "div.pl-amm-book",
          kvRow("Pool on the river", `#${p.poolId}: token ${res.token0} (ETH) / token ${res.token1} (SEND)`, "ammPoolAt(0) and ammReserves: the pool's two tokens in id order"),
          kvRow("LP ledger id", `0x${lpId.toString(16).slice(0, 4)}…${lpId.toString(16).slice(-4)}`, "ammLpTokenId: kind LP in the top byte, the pool id below"),
          kvRow("Price memory", `${sig(Number(cum.price0Cumulative) / 2 ** 112, 4)} · ${sig(Number(cum.price1Cumulative) / 2 ** 112, 4)}`, "ammCumulativePrices: price × seconds since the pool opened, which the Oracle Tower reads"),
          kvRow("Treasury's cut waiting", `${sig(num(p.pendingProtocolFeeLp), 4)} LP`, "LP the next harvest mints to the treasury: 1/6 of the fee growth"),
          h("div.row", h("span.dim", "Next harvest"), p.lastHarvestAt && next > t ? countdown(next, { prefix: "in", ready: "ready now", tip: "ammHarvest at most every 5 minutes" }) : h("span.chip.green", { "data-tip": "ammHarvest can run now" }, "ready now")),
        ),
      );
    }
    return h(
      "div.stack",
      rewards([
        { icon: "🏞️", text: `${n} pool${n === 1n ? "" : "s"} on the river`, kind: "ice" },
        { icon: "🪙", text: `SEND trades in ${ofSend.length}`, kind: "" },
        blockedS || blockedE ? { icon: "⛔", text: `Embargo: ${[blockedS ? "SEND" : null, blockedE ? "ETH" : null].filter(Boolean).join(" + ")}`, kind: "" } : { icon: "✅", text: "No embargo", kind: "green" },
        cfg.paused ? { icon: "⏸", text: "Market paused", kind: "" } : null,
      ]),
      rows,
      h(
        "div.pl-amm-book",
        kvRow("ETH: counted / in the escrow", `${sig(num(accE.reserves), 6)} / ${sig(num(accE.escrowBalance), 6)}`, "ammAccounted(ETH): what the pools count against what the AMM's escrow holds; the excess is skimmable"),
        kvRow("SEND: counted / in the escrow", `${sig(num(accS.reserves), 6)} / ${sig(num(accS.escrowBalance), 6)}`, "ammAccounted(SEND)"),
        kvRow("Treasury", who(cfg.treasury), "Where the 0.05% protocol fee goes"),
      ),
    );
  });
  return station({
    icon: "⚓",
    title: "Harbormaster's office",
    desc: "Jobs anyone may do. Harvest mints the treasury's 0.05% as LP (at most every 5 minutes); skim pays out tokens that reached the AMM's escrow by a plain transfer.",
    children: [records],
    actions: [
      verb("Harvest the treasury's cut", "ammHarvest: mints the treasury's protocol-fee LP for the pool. Anyone may, at most every 5 minutes.", async () => {
        const id = await poolIdOf();
        if (!id) throw refuse("The pool isn't open.");
        const [p, cfg, t] = await Promise.all([view("AmmViewFacet", "ammPool", [id]), view("AmmViewFacet", "ammConfig", []), now()]);
        const next = Number(p.lastHarvestAt) + Number(cfg.harvestInterval);
        if (p.lastHarvestAt && t < next) throw refuse(`The treasury's cut was harvested less than 5 minutes ago: next one in ${next - t}s.`);
        if (!p.pendingProtocolFeeLp) throw refuse("No treasury cut has grown since the last deposit, withdrawal or harvest. Trades grow it: have the market square trade first.");
        return sendAs("AmmAdminFacet", "ammHarvest", [id], { label: "Harvest the protocol fee" });
      }, { icon: "🌾", kind: "ghost", fn: "AmmAdminFacet.ammHarvest", xp: 15, sound: "harvest", fx: "sparks", done: "Harvested for the treasury" }),
      verb("Toss 10,000 SEND in", "LedgerFacet.transfer of 10,000 SEND straight into the AMM's escrow: the pools do not count it, so a skim can pay it back out", async () => {
        const cfg = await view("AmmViewFacet", "ammConfig", []);
        return sendAs("LedgerFacet", "transfer", [cfg.escrow, SEND, 10_000n * E18], { label: "Toss SEND into the AMM escrow" });
      }, { icon: "🪙", kind: "ghost", xp: 5, sound: "coin", done: "10,000 SEND splashed into the escrow" }),
      verb("Skim the strays", "ammSkim(token, you) for SEND and for ETH: pays you whatever sits in the AMM's escrow above what the pools count (one call per token that has strays)", async () => {
        const found = [];
        for (const tok of [SEND, ETH]) {
          const a = await view("AmmViewFacet", "ammAccounted", [tok]);
          if (a.escrowBalance > a.reserves) found.push(tok);
        }
        if (!found.length) throw refuse("Nothing stray in the escrow: every SEND and ETH there belongs to the pool. Toss some in first.");
        let r = null;
        for (const tok of found) r = await sendAs("AmmAdminFacet", "ammSkim", [tok, me()], { label: `Skim stray ${tok === ETH ? "ETH" : "SEND"}` });
        return r;
      }, { icon: "🧲", kind: "ghost", fn: "AmmAdminFacet.ammSkim", xp: 10, sound: "coins", done: "Skimmed", fly: { icon: "🪙", to: "#hud-send", count: 5 } }),
    ],
  });
}
const kvRow = (k, v, tip) => h("div.pl-amm-kv", { "data-tip": tip }, h("span", k), h("b", v));

// --- the River Warden's desk: owner switches --------------------------------------------------------
function wardensDesk() {
  const status = live(async () => {
    const id = await poolIdOf();
    const [bs, be, p] = await Promise.all([view("AmmViewFacet", "ammIsTokenBlocked", [SEND]), view("AmmViewFacet", "ammIsTokenBlocked", [ETH]), id ? view("AmmViewFacet", "ammPool", [id]) : null]);
    return rewards([
      p ? { icon: p.disabled ? "⛔" : "🚪", text: p.disabled ? "Gate closed" : "Gate open", kind: p.disabled ? "" : "green" } : { icon: "🚪", text: "No pool yet", kind: "" },
      { icon: bs ? "⛔" : "🪙", text: bs ? "SEND embargoed" : "SEND trades", kind: bs ? "" : "green" },
      { icon: be ? "⛔" : "💠", text: be ? "ETH embargoed" : "ETH trades", kind: be ? "" : "ice" },
    ]);
  });
  const owner = "Only the diamond's owner may; anyone else is refused (onlyOwner).";
  return station({
    icon: "🛂",
    title: "The River Warden's desk",
    desc: "The owner's switches. A closed gate or an embargoed token stops swaps, deposits and harvests at once; withdrawals always stay open.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: owner }],
    children: [status],
    actions: [
      verb("Open / close the gate", `ammSetPoolDisabled: flips the SEND/ETH pool's breaker. ${owner}`, async () => {
        const id = await poolIdOf();
        if (!id) throw refuse("There is no pool to close yet.");
        const p = await view("AmmViewFacet", "ammPool", [id]);
        return sendAs("AmmAdminFacet", "ammSetPoolDisabled", [id, !p.disabled], { label: p.disabled ? "Open the market gate" : "Close the market gate" });
      }, { icon: "🚧", kind: "ghost", fn: "AmmAdminFacet.ammSetPoolDisabled", xp: 10, sound: "stamp", done: "The gate moved" }),
      verb("Embargo / free SEND", `ammSetTokenBlocked(SEND): blocks or unblocks SEND in every pool. ${owner}`, async () => sendAs("AmmAdminFacet", "ammSetTokenBlocked", [SEND, !(await view("AmmViewFacet", "ammIsTokenBlocked", [SEND]))], { label: "Toggle the SEND embargo" }), { icon: "🪙", kind: "ghost", fn: "AmmAdminFacet.ammSetTokenBlocked", xp: 10, sound: "stamp", done: "SEND embargo changed" }),
      verb("Embargo / free ETH", `ammSetTokenBlocked(ETH): blocks or unblocks ETH in every pool. ${owner}`, async () => sendAs("AmmAdminFacet", "ammSetTokenBlocked", [ETH, !(await view("AmmViewFacet", "ammIsTokenBlocked", [ETH]))], { label: "Toggle the ETH embargo" }), { icon: "💠", kind: "ghost", fn: "AmmAdminFacet.ammSetTokenBlocked", xp: 10, sound: "stamp", done: "ETH embargo changed" }),
    ],
  });
}
