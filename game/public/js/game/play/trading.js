// The Trading Desk (Send Town; in Sendy Universe, in the Market Quarter): SendRH.com's Market Data and Paper
// Trading, in the world. The owner, 2026-12-10: "add in everything new that has been added into SendRH into the main world".
//   🕯️ Market     live, SendRH.com's own figures (sendrh/market.js): the ETH, BTC and SOL charts, the Send Fear & Greed
//                  Index and the six things it's made of, and who's long or short
//   💵 Practice    a desk of play dollars: buy and sell the three coins at those prices. Kept in this browser; never
//                  money, SEND or Send Power
//   🌐 On SendRH   the rest of it, each a link: Market Data's desk, the Liquidity Map, the chart tools, Paper Trading
//                  (the same rows as the Kiosk's: sendrh/directory.js)
// It's for looking at and practising: no contract reads a price here (contracts/sendrh/DESIGN.md decision 2), nothing
// is sent to the chain, and nothing on it tells anyone to buy or sell.
import { burst, floatText } from "../../engine/juice.js";
import { grid, presets, station, useCss } from "../../engine/ui-game.js";
import { directoryRows, outLink, tabs } from "../../sendrh/directory.js";
import { DOWN, NAMES, STEPS, SYMS, UP, candleBoxes, dialAngle, market, moodOf, pct, usd } from "../../sendrh/market.js";
import { clear, h, toast } from "../../ui.js";
import { START, fresh, readDesk, trade } from "../paper-desk.js";
import { store } from "./idoffice.js";
import { escHtml as esc } from "../../helpers.js";

const REFRESH = 60_000;

export default {
  hostWho: 5,
  host: "Welcome to the desk! The real market's on the screens, and the dollars are pretend. Best of both.",
  intro: [
    { who: 5, text: "This is SendRH.com's Market Data, live: three charts, the Fear & Greed dial, and who's long or short." },
    { who: 5, text: "Want to try your hand? The Practice desk gives you play dollars. They aren't real, they aren't SEND, and they can't leave the room." },
    { act: "point", text: "Paper bots, the Liquidity Map and the chart tools are on SendRH.com, a tab away." },
  ],
  ready: () => null, // always open, nothing to collect

  play(root) {
    useCss("css/play/trading.css");
    const desk = marketDesk(), practice = practiceDesk();
    const T = tabs(
      [
        { id: "market", label: "🕯️ Market", tip: "SendRH.com's Market Data, live: the charts, Fear & Greed, long or short", view: () => desk.el },
        { id: "practice", label: "💵 Practice", tip: "Buy and sell at the live price with play dollars", view: () => practice.el },
        { id: "sendrh", label: "🌐 SendRH", tip: "The whole Market Data desk, the Liquidity Map, the chart tools and Paper Trading", view: () => sendrh() },
      ],
      { label: "The Trading Desk", start: "market", cls: "pl-trading-tabs" },
    );
    root.append(T.el);
    let stopped = false, shown = null;
    const draw = async () => {
      if (stopped || document.hidden) return;
      const m = await market(REFRESH - 5_000);
      if (stopped) return;
      if (m !== shown) desk.draw((shown = m)), practice.draw(m);
      else desk.note(), practice.note();
    };
    draw();
    const t = setInterval(draw, 15_000); // (the figures are read again only once they're a minute old)
    return () => ((stopped = true), clearInterval(t));
  },
};

const agoOf = (ms) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} minutes ago` : `${Math.round(s / 3600)} hours ago`;
};
/** The line under live figures: how old they are, and whose. */
const asOf = (m) => (!m?.on ? "SendRH.com's figures are switched off here." : !m.at ? "SendRH.com's figures aren't in yet: they'll show as soon as they are." : `${m.late ? "Late: from" : "From"} SendRH.com, ${agoOf(m.at)}. For looking at, not advice.`);

/** Words changed only when they differ (a line redrawn every quarter minute shouldn't be read out again). */
const say = (el, text) => el.textContent !== text && (el.textContent = text);
/** The three coins' buttons, made once (so the keyboard's place is kept): the returned function shows which is on. */
function symChips(box, tip, pick) {
  const btns = SYMS.map((s) => h("button.chip.btnlike", { type: "button", "aria-pressed": "false", "data-tip": tip(s), onclick: () => pick(s) }, s));
  clear(box, btns);
  return (on, label = (s) => s) => btns.forEach((b, i) => (b.setAttribute("aria-pressed", String(SYMS[i] === on)), say(b, label(SYMS[i]))));
}

// --- the market -----------------------------------------------------------------------------------------
function marketDesk() {
  let sym = "ETH", m = null, drawn = 0;
  const chips = h("div.pl-trading-syms", { role: "group", "aria-label": "Coin" });
  const chart = h("div.pl-trading-chart"), price = h("div.pl-trading-price");
  const dial = h("div.pl-trading-dial"), parts = h("ul.pl-trading-parts", { "aria-label": "What the index is made of" });
  const balls = h("div.pl-trading-balls"), notes = [h("p.pl-trading-asof"), h("p.pl-trading-asof"), h("p.pl-trading-asof")];
  const wait = (what) => h("p.dim.pl-trading-wait", what);

  const chip = symChips(chips, (s) => `${NAMES[s]}'s live chart`, (s) => ((sym = s), drawChart()));
  const widthNow = () => (chart.clientWidth ? Math.max(280, Math.min(900, Math.round(chart.clientWidth - 18))) : 720);
  function drawChart() {
    chip(sym);
    const c = m?.coins?.[sym], all = m?.candles?.[sym];
    clear(price, c ? [h("b.display", usd(c.price)), c.changePct === null ? null : h(`span.pl-trading-chg${c.changePct < 0 ? ".is-down" : ""}`, { "data-tip": "The last 24 hours" }, `${c.changePct < 0 ? "▼" : "▲"} ${pct(c.changePct)} today`)] : wait("The price will show here."));
    if (!all) return clear(chart, wait("The chart will show here."));
    // at its box's own size: two days of it on a phone, four where there's room; as low as the page's cards are
    const W = widthNow(), H = W < 480 ? 170 : Math.max(120, Math.min(220, innerHeight - 700)), R = 74, list = W < 480 ? all.slice(-48) : all;
    drawn = W;
    const B = candleBoxes(list, W - R, H), fmt = (v) => usd(v, v < 1000);
    let s = `<svg viewBox="0 0 ${W} ${H + 22}" role="img" aria-label="${esc(`${NAMES[sym]}'s price, hour by hour over ${Math.round(list.length / 24)} days: from ${usd(list[0][1])} to ${usd(list[list.length - 1][4])}`)}">`;
    for (let i = 0; i < 3; i++) {
      const p = B.lo + ((B.hi - B.lo) * (i + 0.5)) / 3, y = B.y(p).toFixed(1);
      s += `<line x1="0" x2="${W - R}" y1="${y}" y2="${y}" class="pl-tg"/><text x="${W - R + 8}" y="${Number(y) + 5}" class="pl-tx">${fmt(p)}</text>`;
    }
    for (const b of B.bars) {
      const top = Math.min(b.o, b.c), col = b.up ? UP : DOWN;
      s += `<line x1="${b.x.toFixed(1)}" x2="${b.x.toFixed(1)}" y1="${b.h.toFixed(1)}" y2="${b.l.toFixed(1)}" stroke="${col}" stroke-width="1.2"/><rect x="${(b.x - b.w / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${b.w.toFixed(1)}" height="${Math.max(1, Math.abs(b.o - b.c)).toFixed(1)}" fill="${col}"/>`;
    }
    for (const k of [0.04, 0.36, 0.68]) {
      const b = B.bars[Math.floor(B.bars.length * k)];
      s += `<text x="${b.x.toFixed(1)}" y="${H + 17}" class="pl-tx">${esc(new Date(b.t).toLocaleString("en-US", { weekday: "short", hour: "numeric" }))}</text>`;
    }
    const lastY = B.bars[B.bars.length - 1].c.toFixed(1);
    s += `<line x1="0" x2="${W - R}" y1="${lastY}" y2="${lastY}" stroke="#f4f6f0" stroke-width="1" stroke-dasharray="4 4" opacity="0.7"/></svg>`;
    clear(chart, h("div", { html: s }));
  }
  function drawDial() {
    const f = m?.fg;
    if (!f) return clear(dial, wait("The index will show here.")), clear(parts);
    const C = 120, R = 92, pt = (a, r) => `${(C + Math.cos(a) * r).toFixed(1)} ${(C + Math.sin(a) * r).toFixed(1)}`;
    let s = `<svg viewBox="0 0 240 150" role="img" aria-label="${esc(`Send Fear & Greed Index: ${Math.round(f.score)} of 100, ${f.label}`)}">`;
    for (const [lo, hi, col] of STEPS) s += `<path d="M${pt(dialAngle(lo + 0.8), R)} A${R} ${R} 0 0 1 ${pt(dialAngle(hi - 0.8), R)}" fill="none" stroke="${col}" stroke-width="20"/>`;
    s += `<path d="M${pt(dialAngle(f.score) - Math.PI / 2, 6)} L${pt(dialAngle(f.score), R - 4)} L${pt(dialAngle(f.score) + Math.PI / 2, 6)} Z" fill="#f4f6f0"/><circle cx="${C}" cy="${C}" r="9" fill="#f4f6f0"/></svg>`;
    clear(dial, h("div", { html: s }), h("div.pl-trading-score", h("b.display", { style: { color: moodOf(f.score) } }, String(Math.round(f.score))), h("span", f.label)));
    clear(parts, f.parts.map((p) => h("li", { "data-tip": p.what || null }, h("span.pl-trading-pn", p.name), h("span.pl-trading-bar", { "aria-hidden": "true" }, h("i", { style: { width: `${p.score ?? 0}%`, background: moodOf(p.score ?? 0) } })), h("small", p.reading || (p.score === null ? "No reading now" : `${Math.round(p.score)} of 100`)))));
  }
  function drawBalls() {
    const list = SYMS.filter((s) => Number.isFinite(m?.coins?.[s]?.longPct));
    if (!list.length) return clear(balls, wait("Who's long and who's short will show here."));
    clear(balls, list.map((s) => {
      const L = m.coins[s].longPct, d = (p) => `${(1.5 + 2.6 * Math.sqrt(p / 100)).toFixed(2)}rem`;
      return h("div.pl-trading-pair", { role: "img", "aria-label": `${NAMES[s]}: ${Math.round(L)}% of accounts are long, ${Math.round(100 - L)}% are short` },
        h("b", s),
        h("div.pl-trading-ballrow", { "aria-hidden": "true" }, h("span.pl-trading-ball", { style: { width: d(L), height: d(L) } }, `${Math.round(L)}%`), h("span.pl-trading-ball.is-short", { style: { width: d(100 - L), height: d(100 - L) } }, `${Math.round(100 - L)}%`)));
    }));
  }
  const draw = (next) => {
    if (next) m = next;
    drawChart();
    drawDial();
    drawBalls();
    note();
  };
  const note = () => notes.forEach((n) => say(n, asOf(m)));
  draw(null);
  const el = grid(
    station({ icon: "🕯️", title: "The live chart", desc: "Hour by hour, the average of Coinbase, Kraken and Hyperliquid.", wide: true, children: [h("div.pl-trading-top", chips, price), chart, notes[0]], actions: [outLink("Open the full chart", "Opens SendRH.com's Market Data in a new tab: every timeframe, 43 indicators and lines you draw", "market", {}, "btn-primary")] }),
    station({ icon: "🌡️", title: "Send Fear & Greed Index", desc: "0 is fear, 100 is greed. SendRH.com's own index, from six readings.", wide: true, children: [h("div.pl-trading-fg", dial, parts), notes[1]], actions: [outLink("Its history", "Opens the index on SendRH.com in a new tab", "feargreed")] }),
    station({ icon: "⚖️", title: "Long or short?", desc: "Of the accounts trading each coin's perps on OKX: green is long, pink is short.", children: [balls, notes[2]], actions: [outLink("The Liquidity Map", "Opens SendRH.com's Liquidity Map in a new tab: where the orders are waiting", "liquidity")] }),
  );
  new ResizeObserver(() => m && chart.clientWidth && Math.abs(widthNow() - drawn) > 20 && drawChart()).observe(chart);
  return { el, draw, note };
}

// --- the practice desk: play dollars, in this browser ---------------------------------------------------
const KEY = "trading.desk:v1";

function practiceDesk() {
  let m = null, sym = "ETH";
  let desk = readDesk(store.get(KEY, null));
  const priceOf = (s) => m?.coins?.[s]?.price ?? null;
  /** What it's all worth now, or null while a coin it holds has no price. */
  const worth = () => (SYMS.some((s) => desk.held[s] > 0 && !priceOf(s)) ? null : SYMS.reduce((t, s) => t + (desk.held[s] ? desk.held[s] * priceOf(s) : 0), desk.cash));
  const chips = h("div.pl-trading-syms", { role: "group", "aria-label": "Coin" });
  const stats = h("div.pl-trading-stats"), table = h("div.pl-trading-held"), note = h("p.pl-trading-asof");
  const amount = h("input", { type: "number", min: "1", step: "1", value: "500", inputmode: "decimal", "aria-label": "Play dollars", "data-tip": "How many play dollars to trade" });
  const save = () => store.set(KEY, desk);
  async function go(sign, e) {
    m = (await market(REFRESH)) ?? m;
    const p = priceOf(sym), want = Number(amount.value);
    if (!p || m.late) return toast("The price is late, so the desk is paused. Try again in a minute.", { kind: "warn" });
    if (!(want >= 1)) return toast("Trade at least 1 play dollar.", { kind: "warn" });
    // selling nearly all of it sells the lot (no dust left by a price that moved)
    const all = desk.held[sym] * p, d = sign < 0 && want > all * 0.995 && want <= all * 1.02 ? all : want;
    const next = trade(desk, sym, sign * d, p);
    if (!next) return toast(sign > 0 ? `That's more than your ${usd(desk.cash)} of play dollars.` : `That's more ${sym} than you hold (${usd(all)}).`, { kind: "warn" });
    desk = next;
    save();
    burst(e.currentTarget ?? e.target, { kind: "sparks", count: 14 });
    floatText(e.currentTarget ?? e.target, `${sign > 0 ? "Bought" : "Sold"} ${usd(d)} of ${sym}`, { kind: "gain" });
    draw();
  }
  const btn = (label, sign, cls, tip) => h(`button.btn.${cls}.pl-trading-go`, { type: "button", "data-tip": tip, onclick: (e) => go(sign, { currentTarget: e.currentTarget }) }, label);
  const chip = symChips(chips, (s) => `Trade ${NAMES[s]}`, (s) => ((sym = s), draw()));
  function draw(next) {
    if (next) m = next;
    chip(sym, (s) => `${s}${priceOf(s) ? ` ${usd(priceOf(s))}` : ""}`);
    const w = worth(), chg = w === null ? null : ((w - START) / START) * 100;
    const cell = (label, value, tip, cls = "") => h(`div${cls}`, { "data-tip": tip }, h("small", label), h("b", value));
    clear(stats,
      cell("Play dollars", usd(desk.cash, false), "Pretend money: it's only in this browser"),
      cell("Worth now", w === null ? "…" : usd(w, false), "Your play dollars and coins at the live price"),
      cell("Since the start", chg === null ? "…" : pct(chg), `You began with ${usd(START, false)}, ${desk.trades} trade${desk.trades === 1 ? "" : "s"} ago`, chg !== null && chg < 0 ? ".is-down" : ".is-up"),
    );
    const held = SYMS.filter((s) => desk.held[s] > 0);
    clear(table, held.length
      ? h("table.pl-trading-table", h("caption.sr-only", "What you hold"), h("thead", h("tr", ["Coin", "You hold", "Worth", "Change"].map((t) => h("th", { scope: "col" }, t)))), h("tbody", held.map((s) => {
          const v = priceOf(s) ? desk.held[s] * priceOf(s) : null, c = v !== null && desk.spent[s] > 0 ? ((v - desk.spent[s]) / desk.spent[s]) * 100 : null;
          return h("tr", h("th", { scope: "row" }, s), h("td", desk.held[s].toLocaleString("en-US", { maximumSignificantDigits: 5 })), h("td", v === null ? "…" : usd(v)), h(`td${c !== null && c < 0 ? ".is-down" : ".is-up"}`, c === null ? "…" : pct(c)));
        })))
      : h("p.dim", "You hold no coins yet. Buy some with your play dollars."));
    aged();
  }
  const aged = () => say(note, `${asOf(m)} Play dollars are pretend: never money, SEND or Send Power.`);
  draw();
  const el = grid(
    station({
      icon: "💵",
      title: "The practice desk",
      desc: "Ten thousand play dollars and the live price. Nothing's real but the market.",
      wide: true,
      children: [stats, chips, h("label.field", "Play dollars", amount), presets(amount, [["$100", "100"], ["$500", "500"], ["$1,000", "1000"], ["All my cash", () => String(Math.floor(desk.cash))], ["All I hold", () => String(Math.floor((desk.held[sym] || 0) * (priceOf(sym) ?? 0) * 100) / 100)]]), h("div.pl-trading-gos", btn("Buy", 1, "btn-primary", "Buys the coin at the live price, with play dollars"), btn("Sell", -1, "btn-ghost", "Sells what you hold at the live price")), table, note],
      actions: [h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Back to ten thousand play dollars and no coins", onclick: () => ((desk = fresh()), save(), draw(), toast("A fresh desk: ten thousand play dollars.")) }, "Start again")],
    }),
    station({ icon: "🤖", title: "Let a bot do it", desc: "SendRH.com's Paper Trading runs bots with pretend cash on nine chains, and replays a strategy over old prices. For verified members.", children: [], actions: [outLink("Paper Trading", "Opens SendRH.com's Paper Trading in a new tab", "paper", {}, "btn-primary")] }),
  );
  return { el, draw, note: aged };
}

// --- the rest of it, on SendRH.com ------------------------------------------------------------------------
const sendrh = () => h("div.stack", h("p.rhd-lede", "The whole of SendRH.com's Market Data and Paper Trading. Each opens in a new tab."), directoryRows("desk"));
