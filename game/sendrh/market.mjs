/**
 * The Trading Desk's data: SendRH.com's own public market figures, read by the game server and handed to the page
 * (GET /api/rh/market) for the Trading Desk (public/js/game/play/trading.js) and the live board on its roof
 * (public/js/meta/trading-board.js). The owner, 2026-12-10: "add in everything new that has been added into SendRH into
 * the main world". It is for looking at only: nothing here reaches the chain, no contract reads it, and DESIGN.md's
 * decision 2 (no oracle is added) stands. The browser can't read SendRH.com itself (its API answers its own pages), so
 * the server reads three addresses there, only while someone is looking, each no oftener than its `every`:
 *   /api/feargreed?sym=ALL                   the Send Fear & Greed Index: its score, and the six things it's made of
 *   /api/liquidity/markets                   BTC, ETH and SOL: the price, the day's change, who's long and who's short
 *   /api/live/candles?sym=&venue=all&tf=1h   the live chart's candles, the average of its venues
 * Everything is checked on the way in (numbers are numbers, words are short and plain) and only what the page shows is
 * kept. A read that fails leaves the last good one; one older than `late` says so, and past `gone` it's dropped.
 *   createMarket({ site, fetch, clock, on }).read() → { on, at, late, fg, coins, candles, site }
 */
export const MARKET = {
  syms: ["ETH", "BTC", "SOL"],
  names: { ETH: "Ethereum", BTC: "Bitcoin", SOL: "Solana" },
  bars: 96, // candles kept a coin: four days of hours
  every: { fg: 5 * 60_000, coins: 60_000, candles: 2 * 60_000 }, // ms between reads of each
  retry: 60_000, // after a read that failed
  timeout: 8_000,
  late: 10 * 60_000, // figures older than this are called late (the practice desk stops trading on them)
  stale: 3 * 60_000, // a look that finds figures this old waits for the new ones
  gone: 6 * 3_600_000, // and past this they're not shown at all
  maxBytes: 600_000,
  perMin: 40, // reads of /api/rh/market a minute an address
};

const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
/** A short plain line from SendRH.com (its words are drawn as text, never as HTML; this keeps them short too). */
const line = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The Fear & Greed answer, checked: { score, label, parts: [{ name, weight, score, reading }] } or null. */
export function cleanFg(b) {
  const score = num(b?.score, 0, 100);
  const label = line(b?.label, 24);
  if (score === null || !label) return null;
  const parts = (Array.isArray(b.parts) ? b.parts : [])
    .slice(0, 8)
    .map((p) => ({ name: line(p?.name, 32), weight: num(p?.weight, 0, 100), score: num(p?.score, 0, 100), reading: line(p?.reading, 90), what: line(p?.what, 220) }))
    .filter((p) => p.name);
  return { score: Math.round(score * 10) / 10, label, parts };
}
/** The coins' answer, checked: { ETH: { price, changePct, longPct, venue }, … } with the ones it has, or null. */
export function cleanCoins(b) {
  const out = {};
  for (const m of Array.isArray(b?.markets) ? b.markets : []) {
    if (!MARKET.syms.includes(m?.sym)) continue;
    const price = num(m.mark, 1e-9, 1e9);
    if (price === null) continue;
    out[m.sym] = { price, changePct: num(m.changePct, -100, 1e6), longPct: num(m.longShort?.longPct, 0, 100), venue: line(m.longShort?.venue, 20) };
  }
  return Object.keys(out).length ? out : null;
}
/** A coin's candles, checked: [[ms, open, high, low, close], …] oldest first, or null. */
export function cleanCandles(b) {
  const out = [];
  for (const c of Array.isArray(b?.candles) ? b.candles.slice(-MARKET.bars) : []) {
    if (!Array.isArray(c)) continue;
    const t = num(c[0], 1e12, 1e14), [o, hi, lo, cl] = [1, 2, 3, 4].map((i) => num(c[i], 1e-9, 1e9));
    if (t === null || [o, hi, lo, cl].includes(null) || hi < lo) continue;
    if (out.length && t <= out[out.length - 1][0]) continue;
    out.push([t, o, hi, lo, cl]);
  }
  return out.length >= 2 ? out : null;
}

/** @param on false: never reads (a test's server, or SENDRH_MARKET=off) */
export function createMarket({ site, fetch = globalThis.fetch, clock = Date.now, on = process.env.SENDRH_MARKET !== "off" && !process.env.NODE_TEST_CONTEXT } = {}) {
  const base = /^https:\/\/[a-z0-9.-]+$/.test(site ?? "") ? site : null;
  const jobs = [
    { key: "fg", every: MARKET.every.fg, path: "/api/feargreed?sym=ALL", clean: cleanFg },
    { key: "coins", every: MARKET.every.coins, path: "/api/liquidity/markets", clean: cleanCoins },
    ...MARKET.syms.map((sym) => ({ key: `candles.${sym}`, every: MARKET.every.candles, path: `/api/live/candles?sym=${sym}&venue=all&tf=1h`, clean: cleanCandles })),
  ].map((j) => ({ ...j, value: null, at: 0, next: 0, busy: null }));

  async function get(path) {
    const r = await fetch(base + path, { redirect: "error", signal: AbortSignal.timeout(MARKET.timeout), headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const text = await r.text();
    if (text.length > MARKET.maxBytes) throw new Error("too long");
    return JSON.parse(text);
  }
  /** One job's read, if it's due: one at a time, and never a throw. */
  function due(j) {
    if (j.busy) return j.busy;
    const t = clock();
    if (t < j.next) return null;
    j.next = t + MARKET.retry;
    j.busy = get(j.path)
      .then((b) => {
        const v = j.clean(b);
        if (v) (j.value = v), (j.at = clock()), (j.next = clock() + j.every);
      })
      .catch(() => {})
      .finally(() => (j.busy = null));
    return j.busy;
  }
  const keep = (j) => (j.value && clock() - j.at <= MARKET.gone ? j.value : null);

  return {
    /** What's known now, reading what's due. A look that finds nothing, or only old figures, waits (at most MARKET.timeout). */
    async read() {
      const empty = { on: Boolean(on && base), at: 0, late: true, fg: null, coins: null, candles: {}, site: base };
      if (!empty.on) return empty;
      const waits = jobs.map(due).filter(Boolean);
      if (clock() - Math.max(0, ...jobs.map((j) => j.at)) > MARKET.stale) await Promise.all(waits);
      const by = Object.fromEntries(jobs.map((j) => [j.key, j]));
      const at = by.coins.at;
      return {
        ...empty,
        at,
        late: !at || clock() - at > MARKET.late,
        fg: keep(by.fg),
        coins: keep(by.coins),
        candles: Object.fromEntries(MARKET.syms.map((s) => [s, keep(by[`candles.${s}`])]).filter(([, v]) => v)),
      };
    },
  };
}
