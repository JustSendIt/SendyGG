// The Rocket Pad: a sale of treasury
// SEND. The owner fuels a rocket with SEND on a constant-product curve over
// virtual ETH; every buy pumps ETH in and lifts the price; the buy that reaches
// the target launches the rocket: the raised ETH and the unsold SEND go into
// the SEND/ETH pool and the LP is burned. Sendy runs mission control.
//   The launch pad      the rocket, its fuel gauge and the flight path; buy and sell
//   Mission control     the fee split (opener / treasury), claims, retries, Rugger
//   Launch control      open a sale and set the curve (owner only)
//   The flight log      every sale and your trades on it
import { C, fmtAmount, parseUnits } from "../../chain.js";
import { CAST, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, isOwner, live, pct, refuse } from "../../screens/kit.js";
import { fmtEth } from "../../screens/farms/common.js"; // three more ETH decimals on the testnet
import { NET, ZERO, ensureSend, ethAmount, ethPresets, ethShortfall, ethText, isMe, num, who } from "../../screens/farms/common.js";
import { gradWords } from "../../screens/farms/launch.js";
import { burst, flash, floatText, flyTo, pulse, reveal, shake } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { Story } from "../../engine/story.js";
import { castPicker, grid, meter, presets, rewards, say, stage, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";

const RUGGER = 2;
const PAPER = 3;
const DAVE = 4;
const PEPE = 7;
const E18 = 10n ** 18n;
const st = { load: null, sel: null, slip: 100n, chat: null, opener: 1 };
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-curve-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
/** A percent field as basis points. */
const bps = (input, what) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  return Math.round(v * 100);
};
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const minus = (a, bps) => (BigInt(a) * (10000n - BigInt(bps))) / 10000n;
const compact = (x) => (Number.isFinite(x) ? x.toLocaleString("en-US", { notation: x >= 1e6 ? "compact" : "standard", maximumFractionDigits: x >= 1e6 ? 2 : 0 }) : "—");
/** 1 ETH buys this much SEND at a price (ETH per SEND, 1e18-scaled). */
const perEth = (priceE18) => (priceE18 ? compact(1 / num(priceE18)) : "—");
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** Default selection: the newest sale still flying, else the newest. */
async function pick() {
  const n = await view("CurveViewFacet", "curveCount");
  if (!n) return (st.sel = null);
  if (st.sel !== null && st.sel < n) return st.sel;
  for (let id = n - 1n; id >= 0n; id--) if (!(await view("CurveViewFacet", "curveProgress", [id])).graduated) return (st.sel = id);
  return (st.sel = n - 1n);
}
const need = async () => {
  const id = await pick();
  if (id === null) throw refuse("No rocket on the pad: the owner fuels one at launch control (curveOpenSale).");
  return id;
};

export default {
  hostWho: "sendy",
  async host() {
    const id = await pick().catch(() => null);
    if (id === null) return "The pad is empty. Fuel a rocket with treasury SEND at launch control and we'll start the countdown.";
    const p = await view("CurveViewFacet", "curveProgress", [id]);
    return p.graduated ? "That one's in orbit! Its ETH and SEND are in the pool for good. Fuel another?" : `Rocket #${id} is ${pct(p.progressBps)} fuelled. Every ETH you pump in lifts the price. The buy that fills the tank launches it!`;
  },
  intro: [
    { act: "sendit", text: "Welcome to the Rocket Pad! This is where treasury SEND goes to the moon. Literally, sort of." },
    { act: "point", text: "The owner loads SEND onto a bonding curve. Buyers pump in ETH: the more fuel, the higher the price. Sell SEND back and the fuel drains a little." },
    { act: "grin", text: "When the tank hits the target, that buy launches the rocket: everything raised goes into the SEND/ETH pool and the LP is burned. Half the trading fees go to whoever opened the sale, half to the treasury." },
  ],

  async ready() {
    const n = await view("CurveViewFacet", "curveCount");
    if (!n) return null;
    const s = await view("CurveViewFacet", "curveAt", [n - 1n]);
    if (isMe(s.opener) && s.openerFees > 0n) return { count: 1, text: `Opener fees waiting at mission control: ${fmtEth(s.openerFees, 5)}` };
    if (!s.graduated) {
      const p = await view("CurveViewFacet", "curveProgress", [n - 1n]);
      if (p.complete && !gradWords(await view("CurveViewFacet", "curveGraduationStatus", [n - 1n]), p).blocks) return { count: 1, text: `Rocket #${n - 1n} is fuelled and cleared: retry the launch` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/curve.css");
    st.chat = h("div.pl-curve-chat", { "aria-live": "polite" });
    st.load = h("input", { type: "number", min: 0, step: "any", value: "300000000", "aria-label": "SEND to load", "data-tip": "Treasury SEND to load onto the curve; the reserve share is held back until launch" });
    root.append(grid(pad(), mission(), fold("📓 The flight log", "every rocket and your trades on it", "Every sale that has stood on this pad", flightLog()), fold("👑 Owner's desk", "load a rocket, set the curve", "Settings only the diamond's owner can change; anyone else is refused", launchControl())));
    return () => document.querySelector(".pl-curve-count")?.remove();
  },
};

// --- the rocket ----------------------------------------------------------------------------------------
const ROCKET_SVG = `<svg viewBox="0 0 120 230" class="pl-curve-rocketsvg" aria-hidden="true">
  <g class="pl-curve-flame"><path d="M44 182 Q60 238 76 182 Z" fill="#ffb340"/><path d="M51 182 Q60 220 69 182 Z" fill="#fff3c4"/></g>
  <path d="M60 8 C84 34 90 70 88 120 L88 178 L32 178 L32 120 C30 70 36 34 60 8 Z" fill="#eef3f7" stroke="#0b1622" stroke-width="3"/>
  <path d="M60 8 C72 21 79 34 83 50 L37 50 C41 34 48 21 60 8 Z" fill="#c6f000" stroke="#0b1622" stroke-width="3"/>
  <circle cx="60" cy="88" r="15" fill="#9fe0ff" stroke="#0b1622" stroke-width="3"/><circle cx="55" cy="83" r="5" fill="#fff" opacity=".7"/>
  <path d="M32 132 L10 170 L10 182 L32 170 Z M88 132 L110 170 L110 182 L88 170 Z" fill="#ff5d5d" stroke="#0b1622" stroke-width="3"/>
  <rect x="50" y="150" width="20" height="28" rx="4" fill="#ff5d5d" stroke="#0b1622" stroke-width="3"/>
  <text x="60" y="128" text-anchor="middle" font-family="Luckiest Guy, sans-serif" font-size="15" fill="#0b1622">SEND</text>
</svg>`;

/** The flight path: price along the curve, as a multiple of the opening price, from 0 to the target ETH. */
function flightPath(s, p, pos, spot) {
  const W = 400;
  const H = 170;
  const pad = 10;
  const V = num(s.virtualEth);
  const G = num(s.graduationEth);
  const mult = (e) => ((V + e) / V) ** 2;
  const top = mult(G);
  const X = (e) => pad + ((W - 2 * pad) * e) / G;
  const Y = (m) => H - pad - ((H - 2 * pad) * (m - 1)) / (top - 1 || 1);
  const pts = Array.from({ length: 41 }, (_, k) => (G * k) / 40);
  const path = pts.map((e, k) => `${k ? "L" : "M"}${X(e).toFixed(1)},${Y(mult(e)).toFixed(1)}`).join(" ");
  const raised = p.graduated ? G : Math.min(G, num(p.ethReserve));
  const nowX = X(raised);
  const nowY = Y(mult(raised));
  const area = `M${X(0)},${H - pad} ${pts.filter((e) => e <= raised).map((e) => `L${X(e).toFixed(1)},${Y(mult(e)).toFixed(1)}`).join(" ")} L${nowX.toFixed(1)},${nowY.toFixed(1)} L${nowX.toFixed(1)},${H - pad} Z`;
  // your average entry, placed where the curve's price equals it: e = sqrt(avg·V·S) − V
  let you = "";
  let youText = null;
  if (pos.bought > 0n) {
    const avg = num(pos.ethSpent) / num(pos.bought);
    const e = Math.max(0, Math.min(G, Math.sqrt(avg * V * num(s.saleSupply)) - V));
    you = `<circle class="pl-curve-you" cx="${X(e).toFixed(1)}" cy="${Y(mult(e)).toFixed(1)}" r="6"/>`;
    youText = h("span.pl-curve-key.is-you", `you: avg 1 ETH ≈ ${compact(1 / avg)} SEND`);
  }
  return h(
    "div.pl-curve-chart",
    { "data-tip": "The flight path: the curve's price (as a multiple of the opening price) against ETH raised, from curveAt; the bright dot is now (curveSpotPrice), the green one your average entry (curvePositionOf)" },
    h("div.pl-curve-legend", h("b", `Price ×1 → ×${top.toFixed(0)}`), h("span", `🚀 at ${fmtAmount(s.graduationEth, 18, 2)} ETH raised`)),
    h("div", {
      role: "img",
      "aria-label": `Price path of rocket #${st.sel}: the price rises ${top.toFixed(0)} times from opening to launch; ${pct(p.progressBps)} of the way there now`,
      html: `<svg viewBox="0 0 ${W} ${H}">
        <defs><linearGradient id="plcurvefill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffb340" stop-opacity=".55"/><stop offset="1" stop-color="#ffb340" stop-opacity="0"/></linearGradient></defs>
        <g class="pl-curve-grid">${[0.25, 0.5, 0.75].map((f) => `<line x1="${pad}" x2="${W - pad}" y1="${(pad + (H - 2 * pad) * f).toFixed(1)}" y2="${(pad + (H - 2 * pad) * f).toFixed(1)}"/>`).join("")}</g>
        <path d="${area}" fill="url(#plcurvefill)"/>
        <path d="${path}" class="pl-curve-line"/>
        <line x1="${X(G).toFixed(1)}" x2="${X(G).toFixed(1)}" y1="${pad}" y2="${H - pad}" class="pl-curve-goal"/>
        ${you}
        <circle class="pl-curve-nowdot" cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="7"/><circle class="pl-curve-ping" cx="${nowX.toFixed(1)}" cy="${nowY.toFixed(1)}" r="13"/>
      </svg>`,
    }),
    h("div.pl-curve-legend", h("span.pl-curve-key.is-now", p.graduated ? `launched into pool #${s.poolId}` : `now: 1 ETH ≈ ${perEth(spot)} SEND`), youText, h("span", `opened at ${perEth((s.virtualEth * E18) / (s.saleSupply || 1n))}`)),
  );
}

// --- the launch pad --------------------------------------------------------------------------------------
function pad() {
  const ethIn = h("input", { type: "number", min: 0, step: "any", value: ethText(0.1), "aria-label": "ETH to spend", "data-tip": "How much ETH to buy SEND with (from your ledger, topped up from your wallet)" });
  const sendIn = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "SEND to sell back", "data-tip": "How much SEND to sell back to the curve (from your ledger)" });
  const scene = stage({ height: 280, cls: "pl-curve-stage" });
  const view_ = live(async () => {
    const id = await pick();
    if (id === null) {
      return h("div.pl-curve-sky.is-empty", h("div.pl-curve-padbase"), h("div.pl-curve-empty", h("b", "The pad is empty"), h("span", "Fuel a rocket at launch control below (owner only).")));
    }
    const [s, p, spot, g, pos] = await Promise.all([view("CurveViewFacet", "curveAt", [id]), view("CurveViewFacet", "curveProgress", [id]), view("CurveViewFacet", "curveSpotPrice", [id]), view("CurveViewFacet", "curveGraduationStatus", [id]), view("CurveViewFacet", "curvePositionOf", [id, me()])]);
    const fuel = Number(p.progressBps) / 100;
    const gw = gradWords(g, p);
    return h(
      "div.pl-curve-padwrap",
      h(
        `div.pl-curve-sky${p.graduated ? ".is-orbit" : ""}`,
        h("div.pl-curve-stars", { "aria-hidden": "true" }),
        h("div.pl-curve-gantry", { "aria-hidden": "true" }),
        h(`div.pl-curve-rocket${p.graduated ? ".is-gone" : fuel > 0 ? ".is-fuelled" : ""}`, { html: ROCKET_SVG, style: { "--fuel": String(fuel / 100) } }),
        h("div.pl-curve-padbase", { "aria-hidden": "true" }),
        h("div.pl-curve-tank", { role: "img", "aria-label": `Fuel: ${pct(p.progressBps)} of the launch target`, "data-tip": "curveProgress: ETH raised against the launch target" }, h("i", { style: { height: `${Math.min(100, fuel)}%` } }), h("b", p.graduated ? "🚀" : `${Math.floor(fuel)}%`)),
        p.graduated ? h("div.pl-curve-orbit", h("b", "🛰️ In orbit"), h("span", `Launched into pool #${s.poolId}`)) : null,
      ),
      h(
        "div.stack",
        h("div.pl-curve-title", h("h4.display", `Rocket #${id}`), p.graduated ? h("span.chip.green", { "data-tip": "Graduated: its ETH and unsold SEND went into the SEND/ETH pool and the LP was burned" }, "🛰️ launched") : p.deferred ? h("span.chip.gold", { "data-tip": gw.text }, "⏸ launch on hold") : h("span.chip.green", "🟢 fuelling")),
        meter({ label: "Fuel", value: fuel, max: 100, kind: p.graduated ? "green" : "gold", icon: "⛽", text: p.graduated ? `${fmtEth(s.ethToPool + s.leftoverEth, 3)} raised · launched` : `${fmtEth(p.ethReserve, 4)} of ${fmtEth(p.graduationEth, 2)}`, tip: "curveProgress: ETH raised (after fees) against the launch target" }),
        flightPath(s, p, pos, spot),
        h(`p.pl-curve-status${gw.kind === "warn" ? ".is-warn" : ""}`, { "data-tip": "curveGraduationStatus: whether the launch can go through when the tank fills" }, gw.text),
      ),
    );
  });
  scene.append(view_);
  const quote = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const p = await view("CurveViewFacet", "curveProgress", [id]);
    if (p.graduated) return h("p.pl-curve-quote", "This rocket has launched: trade its SEND on the Riverside Market now.");
    let a = 0n;
    let b = 0n;
    try {
      a = wei(ethIn, "ETH");
    } catch {}
    try {
      b = wei(sendIn, "SEND");
    } catch {}
    const [qb, qs] = await Promise.all([a ? view("CurveViewFacet", "curveQuoteBuy", [id, a]) : null, b ? view("CurveViewFacet", "curveQuoteSell", [id, b]) : null]);
    if (p.complete && qb) return h("div.stack", h("p.pl-curve-quote", { "data-tip": "curveProgress: the target is reached, so curveBuy refuses (CurveComplete) until the launch goes through" }, "⛽ The tank is full: buys are closed until the launch goes through. Sells stay open."), qs ? h("p.pl-curve-quote", qs.payable_ ? `💸 ${fmtSend(b, 0)} sells back for about ${fmtEth(qs.ethOut, 6)} (fee ${fmtEth(qs.fee, 6)})` : `💸 The curve can't pay for ${fmtSend(b, 0)}`) : null);
    const hold = qb?.wouldGraduate ? gradWords(await view("CurveViewFacet", "curveGraduationStatus", [id]), p) : null;
    return h(
      "div.stack",
      qb
        ? h(
            `p.pl-curve-quote${qb.wouldGraduate && !hold.blocks ? ".is-launch" : ""}`,
            { "data-tip": "curveQuoteBuy: SEND out and the 1% fee; curveGraduationStatus: whether the launch can go through" },
            !qb.wouldGraduate ? `⛽ ${fmtEth(a, 4)} buys about ${fmtSend(qb.sendOut, 0)} (fee ${fmtEth(qb.fee, 5)})` : hold.blocks ? `🎯 ${fmtEth(a, 4)} fills the tank, but the launch will wait: ${hold.text}` : `🚀 ${fmtEth(a, 4)} fills the tank: this buy LAUNCHES the rocket (about ${fmtSend(qb.sendOut, 0)} to you)`,
          )
        : null,
      qs ? h("p.pl-curve-quote", { "data-tip": "curveQuoteSell: ETH out and the 1% fee" }, qs.payable_ ? `💸 ${fmtSend(b, 0)} sells back for about ${fmtEth(qs.ethOut, 6)} (fee ${fmtEth(qs.fee, 6)})` : `💸 The curve can't pay for ${fmtSend(b, 0)}: it only buys back what it sold`) : null,
    );
  });
  ethIn.addEventListener("input", () => quote.redraw());
  sendIn.addEventListener("input", () => quote.redraw());
  const fillPreset = async () => {
    const id = await need();
    const [s, p] = await Promise.all([view("CurveViewFacet", "curveAt", [id]), view("CurveViewFacet", "curveProgress", [id])]);
    const gap = p.graduationEth > p.ethReserve ? p.graduationEth - p.ethReserve : 0n;
    const gross = (gap * 10000n + (10000n - BigInt(s.feeBps)) - 1n) / (10000n - BigInt(s.feeBps)) + 10n ** 12n;
    return fmtAmount(gross, 18, 6).replace(/,/g, "");
  };
  const boughtPreset = async () => {
    const pos = await view("CurveViewFacet", "curvePositionOf", [await need(), me()]);
    return fmtAmount(pos.bought > pos.sold ? pos.bought - pos.sold : 0n, 18, 0).replace(/,/g, "");
  };
  // the main action fits the pad: fuel a rocket when it's empty, buy fuel while it fills, retry (or feed the oracle) when the launch is on hold
  const bar = live(async () => {
    const id = await pick();
    const p = id === null ? null : await view("CurveViewFacet", "curveProgress", [id]);
    if (!p || p.graduated) {
      if (isOwner()) return h("div.station-actions", openVerb(true));
      // only the owner fuels a rocket: anyone else's next useful move is the pool the last one launched into
      return h(
        "div.station-actions",
        verb("Trade SEND at the Riverside Market", `${p ? "This rocket has launched, so" : "No rocket is on the pad, so"} there is nothing to buy here until the owner fuels a new one (curveOpenSale). Walks to the Riverside Market, where SEND trades on the SEND/ETH pool.`, async () => true, { icon: "🔁", big: true, kind: "gold", done: "Off to the market", after: () => (go("loc/amm")) }),
        openVerb(false, true),
      );
    }
    const sell = verb("Sell SEND back", "curveSell: sells that much of your ledger SEND back to the curve for ETH, at least the quote minus 1%. The curve only pays out ETH it raised.", () => sellAs(meIdx(), wei(sendIn, "SEND")), { icon: "💸", kind: "ghost", fn: "CurveFacet.curveSell", xp: 20, quest: "curve", sound: "purse", done: "Sold back", after: (r, b) => afterSell(r, b, meIdx()) });
    const panic = verb("Paper Hands panic-sells", "Paper Hands calls curveSell with 2,000,000 SEND from his own account (depositing it from his wallet first)", async () => {
      await ensureSend(2_000_000n * E18, C.accounts[PAPER]);
      return sellAs(PAPER, 2_000_000n * E18);
    }, { icon: "🧻", kind: "ghost", fn: "CurveFacet.curveSell", xp: 10, sound: "purse", done: "Paper Hands sold", after: (r, b) => afterSell(r, b, PAPER) });
    if (p.complete) {
      const g = gradWords(await view("CurveViewFacet", "curveGraduationStatus", [id]), p);
      const big = g.blocks
        ? h("button.btn.btn-gold.verb.verb-big", { type: "button", "data-step": "f-curve", "data-tip": `The launch waits for the SEND/ETH pool's 30-minute price average. Walk to the Oracle Tower and feed it (twapUpdate), then come back and retry. ${g.text}`, onclick: () => (go("loc/twap")) }, h("span.verb-icon", { "aria-hidden": "true" }, "🔭"), h("span.verb-label", "Feed the oracle first"))
        : verb("Retry the launch", "curveFinalizeGraduation: the tank is full and the pool's price is steady, so anyone may launch the rocket now", async () => sendAs("CurveFacet", "curveFinalizeGraduation", [id], { label: "Retry the launch" }), { icon: "🚀", big: true, kind: "gold", fn: "CurveFacet.curveFinalizeGraduation", step: "f-curve", xp: 30, done: "Launched", win: (r) => Boolean(eventOf(r, "CurveGraduated")), after: (r) => (eventOf(r, "CurveGraduated") ? liftoff(eventOf(r, "CurveGraduated"), meIdx()) : null) });
      return h("div.station-actions", big, sell, panic);
    }
    const launched = (r) => Boolean(eventOf(r, "CurveGraduated"));
    return h(
      "div.station-actions",
      verb("Buy SEND", "curveBuy: buys SEND off the curve with that much ETH (from your ledger; any shortfall is sent from your wallet with the call), accepting at least the quote minus 1%. The buy that reaches the target launches the sale into the pool.", () => buyAs(meIdx(), wei(ethIn, "ETH")), { icon: "⛽", big: true, fn: "CurveFacet.curveBuy", step: "f-curve", xp: 30, quest: "curve", sound: "swap", done: "Fuel pumped", win: launched, after: (r, b) => afterBuy(r, b, meIdx()) }),
      sell,
      verb(`Pepe buys ${ethText(0.3)} ETH`, `Pepe calls curveBuy with ${ethText(0.3)} ETH from his own account. He buys every launch.`, () => buyAs(PEPE, ethAmount(0.3)), { icon: "🐸", kind: "ghost", fn: "CurveFacet.curveBuy", xp: 10, sound: "swap", done: `Pepe pumped ${ethText(0.3)} ETH`, win: launched, after: (r, b) => afterBuy(r, b, PEPE) }),
      verb(`Dave buys ${ethText(0.2)} ETH`, `Diamond Dave calls curveBuy with ${ethText(0.2)} ETH from his own account. He never sells.`, () => buyAs(DAVE, ethAmount(0.2)), { icon: "💎", kind: "ghost", fn: "CurveFacet.curveBuy", xp: 10, sound: "swap", done: `Dave pumped ${ethText(0.2)} ETH`, win: launched, after: (r, b) => afterBuy(r, b, DAVE) }),
      panic,
    );
  });
  return station({
    icon: "🚀",
    title: "The launch pad",
    desc: "Pump ETH in to buy SEND off the curve (curveBuy): the fuel rises and so does the price. The buy that fills the tank launches the rocket into the SEND/ETH pool.",
    wide: true,
    glow: true,
    children: [scene, h("div.pl-curve-trade", h("div.stack", h("label.field", "ETH to spend", ethIn), presets(ethIn, [...ethPresets(0.05, 0.1, 0.3), ["🚀 Fill the tank", fillPreset]])), h("div.stack", h("label.field", "SEND to sell back", sendIn), presets(sendIn, [["1M", "1000000"], ["10M", "10000000"], ["What I bought", boughtPreset]]))), quote, st.chat, bar],
  });
}

async function buyAs(i, a) {
  const id = await need();
  const from = C.accounts[i];
  const p = await view("CurveViewFacet", "curveProgress", [id]);
  if (p.graduated) throw refuse("This rocket already launched: open a new sale, or trade on the Riverside Market.");
  if (p.complete) throw refuse("The tank is full and the launch is on hold: buys are closed (sells stay open). Retry the launch at mission control once the pool's oracle agrees.");
  const q = await view("CurveViewFacet", "curveQuoteBuy", [id, a]);
  // the countdown plays only when this buy really launches: a live pool must first agree with its oracle
  const launches = q.wouldGraduate && !gradWords(await view("CurveViewFacet", "curveGraduationStatus", [id]), p).blocks;
  const tx = sendAs("CurveFacet", "curveBuy", [id, a, minus(q.sendOut, st.slip)], { from, value: await ethShortfall(a, from), label: `${nm(i)} buys on rocket #${id}` });
  if (!launches) return tx;
  const cd = launchCountdown();
  try {
    const [r] = await Promise.all([tx, cd.done]);
    return r;
  } catch (e) {
    cd.abort();
    throw e;
  }
}
async function sellAs(i, a) {
  const id = await need();
  const q = await view("CurveViewFacet", "curveQuoteSell", [id, a]);
  if (!q.payable_) throw refuse("The curve can't pay that much back: it only buys back the SEND it sold.");
  return sendAs("CurveFacet", "curveSell", [id, a, minus(q.ethOut, st.slip)], { from: C.accounts[i], label: `${nm(i)} sells on rocket #${id}` });
}

/** 3, 2, 1 over the pad while the launching buy is mined. */
function launchCountdown() {
  const el = h("div.pl-curve-count", { "aria-live": "assertive" });
  document.body.append(el);
  let stop = false;
  const done = (async () => {
    for (const n of ["3", "2", "1"]) {
      if (stop) return;
      el.textContent = n;
      el.classList.remove("is-tick");
      void el.offsetWidth;
      el.classList.add("is-tick");
      shake(document.querySelector(".pl-curve-stage"), 3 + Number(n), 300);
      await new Promise((r) => setTimeout(r, reducedMotion() ? 200 : 750));
    }
    el.remove();
  })();
  return { done, abort: () => ((stop = true), el.remove()) };
}

async function afterBuy(r, b, i) {
  const e = eventOf(r, "CurveBought");
  const g = eventOf(r, "CurveGraduated");
  const tank = document.querySelector(".pl-curve-tank");
  if (e) {
    flyTo(b, tank ?? b, { icon: "Ξ", count: 6 });
    floatText(b, `+${fmtSend(e.sendOut, 0)}`, { kind: "gain" });
    if (tank) setTimeout(() => (pulse(tank, 1.12), burst(tank, { kind: "sparks", count: 18 })), 700);
  }
  if (g) return liftoff(g, i);
  if (eventOf(r, "CurveGraduationDeferred")) {
    const why = gradWords(await view("CurveViewFacet", "curveGraduationStatus", [e.id]));
    chat(1, `Launch on hold! ${why.text}`);
    return;
  }
  if (i === PEPE) chat(PEPE, "Fuel's fuel. Pepe always buys the launch.");
  else if (i === DAVE) chat(DAVE, "Bought. Now I hold. Forever.");
  else chat(1, "Tank's filling! Keep pumping.");
}
function afterSell(r, b, i) {
  const e = eventOf(r, "CurveSold");
  if (e) {
    floatText(b, `+${fmtEth(e.ethOut, 5)}`, { kind: "gain" });
    const tank = document.querySelector(".pl-curve-tank");
    if (tank) (shake(tank, 4, 260), floatText(tank, "− fuel", { kind: "loss" }));
  }
  chat(i === PAPER ? PAPER : 1, i === PAPER ? "I'm out! Sorry! It was going up too fast!" : "Fuel drained a little. The price slides back down the curve.");
}

/** The big moment: the rocket lifts off, the sky flashes, and Sendy cheers. */
async function liftoff(g, i) {
  const rocket = document.querySelector(".pl-curve-rocket");
  const stg = document.querySelector(".pl-curve-stage");
  // the pad redraws as "in orbit" after every action, so the rocket that flies is a copy above the page
  if (rocket && !reducedMotion()) {
    const rc = rocket.getBoundingClientRect();
    const fly = rocket.cloneNode(true);
    fly.classList.add("pl-curve-flyer", "is-fuelled");
    Object.assign(fly.style, { left: `${rc.left + rc.width / 2}px`, top: `${rc.top}px`, width: `${rc.width}px`, bottom: "auto" });
    document.body.append(fly);
    requestAnimationFrame(() => fly.classList.add("is-liftoff"));
    setTimeout(() => fly.remove(), 2200);
  }
  burst(stg ? stg.fx.at(50, 92) : null, { kind: "smoke", count: 50 });
  shake(document.querySelector(".scene"), 12, 900);
  flash("rgba(255,179,64,.45)", 600);
  await new Promise((r) => setTimeout(r, reducedMotion() ? 50 : 1300));
  await reveal({ title: "LIFTOFF!", subtitle: `Rocket #${g.id} launched by ${nm(i)}`, icon: "🚀", rarity: "legendary", note: `${fmtEth(g.ethToPool, 3)} + ${fmtSend(g.sendToPool, 0)} into pool #${g.poolId}; LP burned` });
  refreshAll();
  await Story.say([
    { act: "cheer", text: `We have liftoff! Rocket #${g.id} graduated: ${fmtEth(g.ethToPool, 3)} and ${fmtSend(g.sendToPool, 0)} went into the SEND/ETH pool, and the LP went to a keyless dead account.` },
    { act: "point", text: "Nobody can pull that liquidity, ever. The reserve SEND went to the treasury. Fuel another rocket whenever you like." },
  ]);
}

// --- mission control: fees, claims, retries ---------------------------------------------------------------
function mission() {
  const picker = castPicker({ value: st.opener, skip: [meIdx()], onPick: (i) => (st.opener = i), label: "Hand the fee stream to" });
  const body = live(async () => {
    const id = await pick();
    const [f, acc] = await Promise.all([view("CurveViewFacet", "curveFees"), view("CurveViewFacet", "curveAccounts")]);
    const s = id === null ? null : await view("CurveViewFacet", "curveAt", [id]);
    const venue = f.treasuryFees + f.protocolFees;
    const total = (s?.openerFees ?? 0n) + venue;
    return h(
      "div.stack",
      s
        ? h(
            "div.pl-curve-split",
            { "data-tip": `Each trade's ${pct(s.feeBps)} fee splits ${pct(s.openerFeeShareBps)} to the sale's opener and ${pct(s.treasuryFeeShareBps)} to the treasury (curveAt)` },
            h("div.pl-curve-splitbar", h("i.is-opener", { style: { flexGrow: String(Number(s.openerFeeShareBps)) } }, `Opener ${pct(s.openerFeeShareBps)}`), h("i.is-treasury", { style: { flexGrow: String(Number(s.treasuryFeeShareBps)) } }, `Treasury ${pct(s.treasuryFeeShareBps)}`)),
          )
        : null,
      h(
        "div.pl-curve-purse",
        stat({ label: "Opener's share", value: s ? fmtEth(s.openerFees, 5) : "—", icon: "🧑‍🚀", kind: "gold", tip: s ? `Waiting for ${who(s.opener)}, the opener of rocket #${id}` : "No sale yet" }),
        stat({ label: "Treasury's share", value: fmtEth(venue, 5), icon: "🏛️", kind: "ice", tip: `curveFees: treasury ${fmtEth(f.treasuryFees, 6)}, protocol remainder ${fmtEth(f.protocolFees, 6)}; anyone sweeps them to the treasury` }),
      ),
      total ? null : h("small.mute", "No fees yet: every trade on the curve pays 1%."),
      h("small.mute", { "data-tip": `curveAccounts: the escrow is ${who(acc.escrow)}; burned LP sits with the keyless ${who(acc.dead)}` }, `🔐 The curve's escrow holds ${fmtEth(f.escrowEth, 4)} + ${fmtSend(f.escrowSend, 0)}; launched LP is burned to a keyless dead account.`),
      s ? h("small.mute", `🧑‍🚀 Opener of rocket #${id}: ${who(s.opener)}`) : null,
    );
  });
  return station({
    icon: "🛰️",
    title: "Mission control",
    desc: "Trading fees split between the sale's opener and the treasury, 50/50 by default. The opener claims their half; anyone can sweep the treasury's half home.",
    children: [body, picker],
    actions: [
      verb("Claim opener fees", "curveClaimOpenerFees: the sale's opener takes their share of the trading fees in ETH. Only the opener may.", async () => sendAs("CurveFacet", "curveClaimOpenerFees", [await need()], { label: "Claim opener fees" }), { icon: "🧑‍🚀", kind: "gold", fn: "CurveFacet.curveClaimOpenerFees", xp: 20, sound: "cashout", done: "Opener fees claimed", fly: { icon: "Ξ", to: "#hud-send", count: 6 } }),
      verb("Sweep to treasury", "curveSweepVenueFees: pays the treasury's share (and the protocol remainder) to the treasury. Anyone may.", () => sendAs("CurveFacet", "curveSweepVenueFees", [], { label: "Sweep curve fees to the treasury" }), { icon: "🧹", kind: "ghost", fn: "CurveFacet.curveSweepVenueFees", xp: 10, sound: "coins", fx: "coins", done: "Swept to the treasury" }),
      verb("Hand over the stream", "curveTransferOpener: the opener passes the sale's fee stream to the character picked. Only the opener may.", async () => sendAs("CurveFacet", "curveTransferOpener", [await need(), C.accounts[st.opener]], { label: "Hand over the opener's fees" }), { icon: "🤝", kind: "ghost", fn: "CurveFacet.curveTransferOpener", xp: 10, done: "Fee stream handed over", after: () => chat(st.opener, "Oh! The fee stream's mine now? I'll take it.") }),
      verb("Rugger grabs the fees", "Rugger calls curveClaimOpenerFees on this sale from his own account. He isn't the opener, so the contract refuses (CurveNotOpener).", async () => sendAs("CurveFacet", "curveClaimOpenerFees", [await need()], { from: C.accounts[RUGGER], label: "🦹 Rugger tries to claim the opener's fees" }), { icon: "🦹", kind: "danger", fn: "CurveFacet.curveClaimOpenerFees", expectRevert: true, revertText: "Rugger is refused", xp: 10, after: () => chat(RUGGER, "Curses! Only the opener? Who writes these rules?") }),
    ],
  });
}

// --- launch control (owner) -----------------------------------------------------------------------------
/** Loads treasury SEND onto a new curve (the owner's desk sets how much). */
const openVerb = (big, step = big) =>
  verb("Fuel a new rocket", "curveOpenSale: escrows the SEND set at the Owner's desk (300,000,000 by default) from your ledger onto a new curve (your ledger is topped up from your wallet first). Only the diamond's owner may.", async () => {
    const a = wei(st.load, "SEND to load");
    await ensureSend(a);
    return sendAs("CurveFacet", "curveOpenSale", [a], { label: "Fuel a new rocket" });
  }, {
    icon: "🚀", big, kind: big ? "primary" : "ghost", fn: "CurveFacet.curveOpenSale", step: step ? "f-curve" : null, xp: 40, sound: "launch", fx: "sparks", done: "A rocket is on the pad",
    after: (r) => {
      const e = eventOf(r, "CurveSaleOpened");
      if (e) st.sel = e.id;
      refreshAll();
      chat(1, `Rocket #${e?.id ?? ""} is on the pad with ${e ? fmtSend(e.saleSupply, 0) : "its SEND"} aboard. Start pumping!`);
    },
  });
function launchControl() {
  const amount = st.load;
  const ve = h("input", { type: "number", min: 0, step: "any", value: "0.0789473684", "aria-label": "Virtual ETH", "data-tip": "The curve's virtual ETH: sets the opening price (at least 0.005)" });
  const ge = h("input", { type: "number", min: 0, step: "any", value: "1.5", "aria-label": "Launch target ETH", "data-tip": "ETH raised that launches the rocket (0.1 to 100)" });
  const fee = h("input", { type: "number", min: 0, step: "any", value: "1", "aria-label": "Trading fee in percent", "data-tip": "The fee on every trade, in percent (at most 3%)" });
  const op = h("input", { type: "number", min: 0, step: "any", value: "50", "aria-label": "Opener's share of the fee in percent", "data-tip": "How much of each fee goes to the sale's opener, in percent (50 = half)" });
  const tr = h("input", { type: "number", min: 0, step: "any", value: "50", "aria-label": "Treasury's share of the fee in percent", "data-tip": "How much of each fee goes to the treasury, in percent (50 = half); any rest also goes to the treasury" });
  const rs = h("input", { type: "number", min: 0, step: "any", value: "3.69", "aria-label": "SEND held back in percent", "data-tip": "Share of the SEND held back until launch, in percent (at most 10%)" });
  let filled = false;
  const rules = live(async () => {
    const [c, l] = await Promise.all([view("CurveViewFacet", "curveConfig"), view("CurveViewFacet", "curveLimits")]);
    if (!filled) {
      filled = true;
      ve.value = fmtAmount(c.virtualEth, 18, 10).replace(/,/g, "");
      ge.value = fmtAmount(c.graduationEth, 18, 4).replace(/,/g, "");
      fee.value = String(Number(c.feeBps) / 100);
      op.value = String(Number(c.openerFeeShareBps) / 100);
      tr.value = String(Number(c.treasuryFeeShareBps) / 100);
      rs.value = String(Number(c.reserveBps) / 100);
    }
    return rewards([
      { icon: "🎯", text: `Launch at ${fmtEth(c.graduationEth, 2)}`, kind: "gold" },
      { icon: "💱", text: `Fee ${pct(c.feeBps)}: opener ${pct(c.openerFeeShareBps)} / treasury ${pct(c.treasuryFeeShareBps)}` },
      { icon: "🛡️", text: `Reserve ${pct(c.reserveBps)} (max ${pct(l.maxReserveBps)}) · launch guard: spot within ${pct(l.graduationSpotBandBps)} of the 30-min average`, kind: "ice" },
    ]);
  });
  return station({
    icon: "🎛️",
    title: "Launch control",
    desc: "The diamond's owner loads treasury SEND onto a new curve and sets the economics for sales opened from now on. Open sales keep the settings they started with.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [rules, h("label.field", "SEND to load", amount), presets(amount, [["100M", "100000000"], ["300M", "300000000"]]), h("details.pl-curve-more", h("summary", { "data-tip": "The curve's economics for new sales (curveSetConfig)" }, "⚙️ Curve settings"), h("div.pl-curve-form", h("label.field", "Virtual ETH (sets the opening price)", ve), h("label.field", "Launch at (ETH raised)", ge), h("label.field", "Trading fee (%)", fee), h("label.field", "Opener's share of it (%)", op), h("label.field", "Treasury's share of it (%)", tr), h("label.field", "SEND held back (%)", rs)))],
    actions: [
      openVerb(false),
      verb("Set the curve", "curveSetConfig: virtual ETH, launch target, fee and its opener/treasury split, and the reserve, for sales opened from now on. Only the diamond's owner may.", () => sendAs("CurveFacet", "curveSetConfig", [[wei(ve, "Virtual ETH"), wei(ge, "Launch target"), bps(fee, "Trading fee"), bps(op, "Opener's share"), bps(tr, "Treasury's share"), bps(rs, "SEND held back"), ZERO]], { label: "Set the curve" }), { icon: "⚙️", kind: "ghost", fn: "CurveFacet.curveSetConfig", xp: 10, done: "Curve set" }),
    ],
  });
}

// --- the flight log -------------------------------------------------------------------------------------
function flightLog() {
  const body = live(async () => {
    const [n, mine, traded] = await Promise.all([view("CurveViewFacet", "curveCount"), view("CurveViewFacet", "curveIdsOf", [me()]), view("CurveViewFacet", "curveIdsTradedBy", [me()])]);
    await pick();
    const tiles = [];
    for (let id = n - 1n; id >= 0n && tiles.length < 8; id--) {
      const [s, p] = await Promise.all([view("CurveViewFacet", "curveAt", [id]), view("CurveViewFacet", "curveProgress", [id])]);
      tiles.push(tile({ icon: p.graduated ? "🛰️" : "🚀", title: `Rocket #${id}`, sub: p.graduated ? `launched · ${s.trades} trades` : `${pct(p.progressBps)} fuel · ${s.trades} trades`, rarity: p.graduated ? "legendary" : "rare", selected: id === st.sel, tip: `Put rocket #${id} on the pad (opened by ${who(s.opener)})`, onclick: () => ((st.sel = id), refreshAll()) }));
    }
    const pos = st.sel === null ? null : await view("CurveViewFacet", "curvePositionOf", [st.sel, me()]);
    return h(
      "div.stack",
      tiles.length ? h("div.loot-grid", tiles) : h("p.dim", "No rockets yet."),
      pos ? rewards([
        { icon: "🛒", text: `Bought ${fmtSend(pos.bought, 0)} for ${fmtEth(pos.ethSpent, 4)}`, kind: pos.bought ? "green" : "" },
        { icon: "💸", text: `Sold ${fmtSend(pos.sold, 0)} for ${fmtEth(pos.ethReceived, 4)}`, kind: pos.sold ? "ice" : "" },
      ]) : null,
      h("small.mute", { "data-tip": "curveIdsOf / curveIdsTradedBy" }, `You opened ${mine.length} rocket${mine.length === 1 ? "" : "s"} and traded on ${traded.length}.`),
    );
  });
  return station({ icon: "📓", title: "The flight log", desc: "Every rocket that has stood on this pad. Pick one to put it back on the pad and see your trades on it (curvePositionOf).", children: [body] });
}
