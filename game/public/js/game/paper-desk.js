// The Trading Desk's practice desk (game/play/trading.js): play dollars, kept in this browser. Pretend, always: nothing
// here is money, SEND or Send Power, and nothing is sent anywhere. Pure.
const SYMS = ["ETH", "BTC", "SOL"];
export const START = 10_000;
export const fresh = () => ({ cash: START, held: Object.fromEntries(SYMS.map((s) => [s, 0])), spent: Object.fromEntries(SYMS.map((s) => [s, 0])), trades: 0 });
/** The desk as it was left, checked (it's the browser's, so anything could be in it). */
export function readDesk(raw) {
  const d = fresh(), n = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e15 ? v : null);
  if (!raw || typeof raw !== "object") return d;
  d.cash = n(raw.cash) ?? d.cash;
  d.trades = Math.floor(n(raw.trades) ?? 0);
  for (const s of SYMS) (d.held[s] = n(raw.held?.[s]) ?? 0), (d.spent[s] = n(raw.spent?.[s]) ?? 0);
  return d;
}
/** Buys (dollars > 0) or sells (< 0) at `price`: the desk after it, or null if it can't be done. */
export function trade(desk, sym, dollars, price) {
  if (!SYMS.includes(sym) || !Number.isFinite(dollars) || !(price > 0) || Math.abs(dollars) < 1) return null;
  const d = structuredClone(desk);
  if (dollars > 0) {
    if (dollars > d.cash + 1e-6) return null;
    d.cash = Math.max(0, d.cash - dollars);
    d.held[sym] += dollars / price;
    d.spent[sym] += dollars;
  } else {
    const qty = -dollars / price;
    if (qty > d.held[sym] * (1 + 1e-9) + 1e-12) return null;
    const part = Math.min(1, qty / d.held[sym]);
    d.cash += -dollars;
    d.held[sym] = part > 1 - 1e-9 ? 0 : d.held[sym] - qty;
    d.spent[sym] = part > 1 - 1e-9 ? 0 : d.spent[sym] * (1 - part);
  }
  d.trades += 1;
  return d;
}
