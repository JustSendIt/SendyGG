// SendRH.com's Market Data in this game: the figures the game server reads from SendRH.com's public pages
// (game/sendrh/market.mjs, GET /api/rh/market), for the Trading Desk (game/play/trading.js) and the live board on its
// roof (meta/trading-board.js). Nothing here touches the chain, and no contract reads any of it.
//   market(maxAge)      the figures, read again once they're older than maxAge ms (one read at a time)
//   usd(v), pct(v)      "$1,461.24", "−3.0%"
//   moodOf(score)       the Fear & Greed score's colour
//   dialAngle, candleBoxes   the drawing sums the page (SVG) and the board (a canvas) share

export const SYMS = ["ETH", "BTC", "SOL"];
export const NAMES = { ETH: "Ethereum", BTC: "Bitcoin", SOL: "Solana" };

let last = null, at = 0, busy = null;
/** The figures: { on, at, late, fg, coins, candles, site }, or null when the game server can't be reached yet. */
export function market(maxAge = 50_000) {
  if (last && Date.now() - at < maxAge) return Promise.resolve(last);
  return (busy ??= import("./rh.js")
    .then(({ rhApi }) => rhApi("market")) // (loaded when it's asked: the sums below need no page)
    .then((b) => ((at = Date.now()), (last = b)))
    .catch(() => last)
    .finally(() => (busy = null)));
}

export const usd = (v, cents = true) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;
export const pct = (v) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}%`;
export const UP = "#c6f000", DOWN = "#ff6fb5", GOLD = "#ffb340", WHITE = "#f4f6f0";
/** The index's own five steps (SendRH.com's): under 25 and under 45 are fear, over 55 and over 75 greed. */
export const STEPS = [[0, 25, DOWN], [25, 45, GOLD], [45, 55, WHITE], [55, 75, "#d8ff3c"], [75, 100, UP]];
export const moodOf = (score) => (STEPS.find(([, hi]) => score < hi) ?? STEPS[STEPS.length - 1])[2];
/** A score's angle on the dial (radians; 0 is π, the left end; 100 is 2π, the right), y down. */
export const dialAngle = (score) => Math.PI * (1 + Math.max(0, Math.min(100, score)) / 100);

/** Where each candle goes in a w × h box: { lo, hi, y(price), bars: [{ x, w, o, c, h, l, up }] }. */
export function candleBoxes(list, w, h, pad = 0.06) {
  let lo = Infinity, hi = -Infinity;
  for (const c of list) (lo = Math.min(lo, c[3])), (hi = Math.max(hi, c[2]));
  const gap = (hi - lo || hi * 0.01) * pad;
  (lo -= gap), (hi += gap);
  const y = (p) => h - ((p - lo) / (hi - lo)) * h, step = w / list.length;
  return { lo, hi, y, step, bars: list.map((c, i) => ({ t: c[0], x: step * (i + 0.5), w: Math.max(1, step * 0.66), o: y(c[1]), h: y(c[2]), l: y(c[3]), c: y(c[4]), up: c[4] >= c[1] })) };
}
