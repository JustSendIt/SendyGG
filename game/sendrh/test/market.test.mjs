// The Trading Desk's figures from SendRH.com (../market.mjs): only the three public addresses, no oftener than each is
// due, everything checked on the way in, and a failed read never throws nor loses the last good one. No network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MARKET, cleanCandles, cleanCoins, cleanFg, createMarket } from "../market.mjs";

const H = 3_600_000, T0 = 1_790_000_000_000;
const candles = (n = 120) => ({ candles: Array.from({ length: n }, (_, i) => [T0 + i * H, 100 + i, 102 + i, 99 + i, 101 + i, 5]) });
const ANSWERS = {
  "/api/feargreed?sym=ALL": { score: 26.48, label: "Fear", parts: [{ name: "Momentum", weight: 25, score: 12, reading: "Down 3%", what: "The last week" }] },
  "/api/liquidity/markets": { markets: [{ sym: "ETH", mark: 1461.24, changePct: -3, longShort: { venue: "OKX", longPct: 71 } }, { sym: "DOGE", mark: 1 }, { sym: "BTC", mark: "lots" }] },
};
function site(over = {}) {
  const asked = [];
  let now = T0, down = false;
  const fetch = async (url, o) => {
    asked.push(url);
    if (down) throw new Error("down");
    assert.equal(o.redirect, "error");
    const path = url.slice("https://sendrh.com".length);
    const body = over[path] ?? ANSWERS[path] ?? candles();
    return { ok: true, text: async () => JSON.stringify(body) };
  };
  const m = createMarket({ site: "https://sendrh.com", fetch, clock: () => now, on: true });
  return { m, asked, tick: (ms) => (now += ms), fail: (v) => (down = v) };
}

test("market: the three public addresses, read when due and no oftener", async () => {
  const S = site();
  const a = await S.m.read();
  assert.equal(S.asked.length, 5);
  assert.ok(S.asked.every((u) => /^https:\/\/sendrh\.com\/api\/(feargreed\?sym=ALL|liquidity\/markets|live\/candles\?sym=(ETH|BTC|SOL)&venue=all&tf=1h)$/.test(u)), S.asked.join(" "));
  assert.deepEqual(a.coins, { ETH: { price: 1461.24, changePct: -3, longPct: 71, venue: "OKX" } }, "only a coin it knows, with a real price");
  assert.equal(a.fg.score, 26.5);
  assert.equal(a.candles.ETH.length, MARKET.bars);
  assert.equal(a.late, false);
  await Promise.all(Array.from({ length: 20 }, () => S.m.read()));
  assert.equal(S.asked.length, 5, "twenty more looks, not one more read");
  S.tick(61_000);
  await Promise.all([S.m.read(), S.m.read()]);
  assert.equal(S.asked.length, 6, "a minute on, only the prices are due");
});

test("market: SendRH.com down keeps the last good figures, calls them late, and drops them in the end", async () => {
  const S = site();
  await S.m.read();
  S.fail(true);
  S.tick(11 * 60_000);
  const late = await S.m.read();
  assert.equal(late.late, true);
  assert.equal(late.coins.ETH.price, 1461.24);
  const n = S.asked.length;
  for (let i = 0; i < 10; i++) await S.m.read();
  assert.equal(S.asked.length, n, "a read that failed waits before it's tried again");
  S.tick(MARKET.gone);
  const gone = await S.m.read();
  assert.equal(gone.coins, null);
  assert.deepEqual(gone.candles, {});
  S.fail(false);
  S.tick(MARKET.retry + 1);
  const back = await S.m.read();
  assert.equal(back.late, false, "an old look waits for the new figures");
});

test("market: nothing odd gets through", () => {
  assert.equal(cleanFg(null), null);
  assert.equal(cleanFg({ score: 900, label: "Fear" }), null);
  assert.equal(cleanFg({ score: "26", label: "Fear" }), null);
  assert.doesNotMatch(JSON.stringify(cleanFg({ score: 5, label: "<b>Fear</b>", parts: [{ name: "<script>", reading: "x".repeat(900) }] })), /[<>]/);
  assert.ok(cleanFg({ score: 5, label: "Fear", parts: [{ name: "M", reading: "x".repeat(900) }] }).parts[0].reading.length <= 90);
  assert.equal(cleanCoins({ markets: "no" }), null);
  assert.equal(cleanCoins({ markets: [{ sym: "__proto__", mark: 1 }, { sym: "ETH", mark: -1 }] }), null);
  assert.equal(cleanCandles({ candles: [[T0, 1, 2, 0.5, 1]] }), null, "one candle is no chart");
  assert.deepEqual(cleanCandles({ candles: [[T0, 1, 2, 0.5, 1], [T0, 1, 2, 0.5, 1], ["x"], null, [T0 + H, 1, 0.5, 2, 1], [T0 + H, 1, 2, 0.5, 1.5]] }), [[T0, 1, 2, 0.5, 1], [T0 + H, 1, 2, 0.5, 1.5]]);
});

test("market: off in a test's server, and off without a plain https site", async () => {
  for (const o of [{ site: "https://sendrh.com" }, { site: "http://sendrh.com", on: true }, { site: "https://sendrh.com/x", on: true }, { on: true }]) {
    const a = await createMarket({ ...o, fetch: () => assert.fail("no read") }).read();
    assert.equal(a.on, false);
    assert.equal(a.coins, null);
  }
});

test("market: the links and the Kiosk's directory agree, and every new SendRH.com feature is in both", () => {
  const links = JSON.parse(readFileSync(new URL("../links.json", import.meta.url), "utf8"));
  const ids = links.links.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, "ids once each");
  const dir = readFileSync(new URL("../../public/js/sendrh/directory.js", import.meta.url), "utf8");
  for (const [, id] of dir.matchAll(/\{ link: "(\w+)"/g)) assert.ok(ids.includes(id), `the directory's ${id} has no link`);
  for (const id of ["market", "feargreed", "liquidity", "charttools", "paper", "perps"]) assert.match(dir, new RegExp(`link: "${id}"`), id);
  const desk = readFileSync(new URL("../../public/js/game/play/trading.js", import.meta.url), "utf8");
  for (const [, id] of desk.matchAll(/outLink\("[^"]*", "[^"]*", "(\w+)"/g)) assert.ok(ids.includes(id), `the Trading Desk's ${id} has no link`);
  assert.equal(links.links.find((f) => f.id === "arcade").games.length, 11);
  // the arcade's and the desk's words: SendRH.com's own rule (no gambling terms, nothing said to be the fastest, no call to buy or sell)
  for (const s of [dir.slice(dir.indexOf('id: "desk"'), dir.indexOf('id: "social"')), desk]) assert.doesNotMatch(s.replace(/^\s*\/\/.*$/gm, ""), /\b(stake[sd]?|at stake|bets?|wager|odds|payout|jackpot|casino|fastest|should (buy|sell)|good time to)\b/i);
});
