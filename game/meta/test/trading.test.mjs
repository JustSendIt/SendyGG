// The Trading Desk (public/js/game/play/trading.js): the practice desk's play dollars, the chart's and dial's sums, and
// the building itself in both worlds, in a spot of its own.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { START, fresh, readDesk, trade } from "../../public/js/game/paper-desk.js";
import { STEPS, candleBoxes, dialAngle, moodOf, pct, usd } from "../../public/js/sendrh/market.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => readFileSync(path.join(GAME, f), "utf8");
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

test("trading: buying and selling play dollars adds up, and nothing goes below nothing", () => {
  let d = trade(fresh(), "ETH", 5000, 1000);
  assert.deepEqual([d.cash, d.held.ETH, d.spent.ETH, d.trades], [5000, 5, 5000, 1]);
  assert.equal(trade(d, "ETH", 5001, 1000), null, "more than the cash");
  assert.equal(trade(d, "ETH", -5001, 1000), null, "more than it holds");
  assert.equal(trade(d, "BTC", -10, 1000), null, "none held");
  d = trade(d, "ETH", -3000, 2000); // the price doubled: 1.5 of the 5
  near(d.held.ETH, 3.5), near(d.cash, 8000), near(d.spent.ETH, 3500);
  d = trade(d, "ETH", -7000, 2000);
  assert.deepEqual([d.held.ETH, d.spent.ETH], [0, 0], "sold out to the last");
  near(d.cash, 15000);
  for (const [s, $, p] of [["DOGE", 5, 1], ["ETH", NaN, 1], ["ETH", 5, 0], ["ETH", 5, NaN], ["ETH", 0.5, 1], ["ETH", Infinity, 1]]) assert.equal(trade(fresh(), s, $, p), null);
  assert.equal(fresh().cash, START);
});

test("trading: a desk read back from the browser is checked", () => {
  for (const bad of [null, 4, "x", [], { cash: -5 }, { cash: "lots", held: 7 }, { held: { ETH: Infinity, __proto__: 4 } }]) assert.deepEqual(readDesk(bad), fresh());
  const d = trade(fresh(), "SOL", 100, 25);
  assert.deepEqual(readDesk(JSON.parse(JSON.stringify(d))), d);
});

test("trading: the chart's candles and the dial stay inside their boxes", () => {
  const list = Array.from({ length: 40 }, (_, i) => [i, 10 + Math.sin(i), 12 + Math.sin(i), 8 + Math.sin(i), 10 + Math.cos(i)]);
  const B = candleBoxes(list, 600, 200);
  for (const b of B.bars) for (const y of [b.o, b.h, b.l, b.c]) assert.ok(y >= 0 && y <= 200);
  for (const b of B.bars) assert.ok(b.x - b.w / 2 >= 0 && b.x + b.w / 2 <= 600 && b.h <= b.l);
  assert.ok(candleBoxes([[0, 5, 5, 5, 5], [1, 5, 5, 5, 5]], 10, 10).bars.every((b) => Number.isFinite(b.o)), "a flat price");
  near(dialAngle(0), Math.PI), near(dialAngle(100), Math.PI * 2), near(dialAngle(999), Math.PI * 2);
  assert.equal(STEPS[0][0], 0), assert.equal(STEPS[STEPS.length - 1][1], 100);
  assert.ok([0, 25, 50, 99, 100].every((s) => /^#/.test(moodOf(s))));
  assert.equal(usd(1461.239), "$1,461.24"), assert.equal(pct(-3.04), "−3.0%"), assert.equal(pct(2), "+2.0%");
});

test("trading: the building stands in both worlds, with its page, and its board fits the model's chart", () => {
  for (const f of ["public/js/game/play/trading.js", "public/css/play/trading.css", "public/models/meta/place-trading.glb", "public/models/meta/classic/place-trading.glb", "public/img/meta/places/trading.png"]) assert.ok(existsSync(path.join(GAME, f)), f);
  const u = JSON.parse(read("public/meta/universe3d.json"));
  assert.match(JSON.stringify(u), /"trading"/);
  // trading-board.js's plane against the chart part it covers (landmarks.json)
  const chart = JSON.stringify(JSON.parse(read("assets-src/landmarks.json"))).match(/"p":"chart","at":\[0,6\.15,0\.4\],"w":7\.6,"h":3\.8/);
  assert.ok(chart, "the chart moved: move trading-board.js's BOARD too");
  assert.match(read("public/js/meta/trading-board.js"), /w: 7\.6, h: 3\.8/);
});
