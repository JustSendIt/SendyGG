// Sendy's Present Hunt's server half (game/meta/presents.mjs): which piece a present holds, the days a page is shown,
// and opening one only for a Send ID standing by it, once, with another piece when one has sold out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPresents, dayPiece, pickPiece, PRESENT_WEIGHT } from "../presents.mjs";

const doc = JSON.parse(readFileSync(new URL("../presents.json", import.meta.url), "utf8"));
const catalogue = JSON.parse(readFileSync(new URL("../../../lib/seeds/wardrobe-catalogue.json", import.meta.url), "utf8"));
const xmas = catalogue.fits.filter((t) => t.event === "christmas");
const pieces = new Map(xmas.map((t) => [t.id, { name: t.name, tier: t.tier }]));
const START = 1_796_083_200; // 2026-12-01T00:00:00Z
const DAY = 86_400_000;

function fakeChain({ soldOut = new Set() } = {}) {
  const opened = new Map(); // account -> Map(day -> type)
  const sent = [];
  return {
    sent,
    has: () => true,
    deployed: async () => true,
    async view(fn, args = []) {
      if (fn === "presentsHunt") return { hunt: 1n, start: BigInt(START), dayCount: 25n, day: 0n, pool: xmas.map((t) => BigInt(t.id)), opened: 0n, openers: 0n };
      if (fn === "presentsOf") {
        const m = opened.get(Number(args[0])) ?? new Map();
        let mask = 0;
        const got = Array.from({ length: 25 }, (_, i) => (m.has(i + 1) ? ((mask |= 1 << i), BigInt(m.get(i + 1))) : 0n));
        return { mask: BigInt(mask), got };
      }
      throw new Error(fn);
    },
    async send(fn, [account, day, typeId]) {
      if (soldOut.has(typeId)) throw Object.assign(new Error("refused"), { refusal: { name: "WardrobeSoldOut" } });
      sent.push([fn, account, day, typeId]);
      if (!opened.has(account)) opened.set(account, new Map());
      opened.get(account).set(day, typeId);
      return "0xhash";
    },
  };
}

test("the spots: 25 days, one each, on the map, with a hint", () => {
  assert.equal(doc.spots.length, 25);
  assert.deepEqual(doc.spots.map((s) => s.day), Array.from({ length: 25 }, (_, i) => i + 1));
  for (const s of doc.spots) {
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.y), `day ${s.day}`);
    assert.ok(s.hint.length > 10 && s.where.length > 3, `day ${s.day}'s hint`);
  }
  assert.equal(xmas.length, 25, "a Christmas piece for each of the 25 days");
  assert.deepEqual(xmas.map((t) => t.id), Array.from({ length: 25 }, (_, i) => 303 + i), "in day order: 303 on day 1, 327 on day 25");
});

test("a present holds a piece you don't have yet while one is left, the rarer less often", () => {
  const pool = [1, 2, 3];
  const tierOf = (t) => (t === 3 ? 3 : 0);
  assert.equal(pickPiece(pool, [1, 2], new Set(), tierOf, () => 0.99), 3);
  assert.equal(pickPiece(pool, [1, 2, 3], new Set([1, 2]), tierOf, () => 0.5), 3, "all owned: any, but never a sold-out one");
  assert.equal(pickPiece(pool, [], new Set([1, 2, 3]), tierOf), 0);
  let rare = 0;
  for (let i = 0; i < 2000; i++) if (pickPiece(pool, [], new Set(), tierOf, () => i / 2000) === 3) rare++;
  const want = PRESENT_WEIGHT[3] / (2 * PRESENT_WEIGHT[0] + PRESENT_WEIGHT[3]);
  assert.ok(Math.abs(rare / 2000 - want) < 0.01, `rare share ${rare / 2000} ≈ ${want}`);
});

test("day n's present holds the n-th piece; one you already got, or that has sold out, falls back to another", () => {
  const pool = xmas.map((t) => t.id), tierOf = (t) => pieces.get(t)?.tier ?? 0;
  for (let d = 1; d <= 25; d++) assert.equal(dayPiece(pool, d, [], new Set(), tierOf), 302 + d, `day ${d}`);
  assert.equal(dayPiece(pool, 14, [], new Set(), tierOf), 316, "day 14: the first of the twelve new pieces");
  assert.equal(dayPiece(pool, 25, [], new Set(), tierOf), 327, "Christmas Day: the Northern Lights Wrap");
  const got = [303, 0, 0];
  assert.notEqual(dayPiece(pool, 1, got, new Set(), tierOf, () => 0.5), 303, "already got day 1's: another");
  assert.ok(!got.includes(dayPiece(pool, 1, got, new Set(), tierOf, () => 0.5)));
  assert.notEqual(dayPiece(pool, 2, [], new Set([304]), tierOf, () => 0.5), 304, "sold out: another");
  assert.equal(dayPiece(pool.slice(0, 13), 20, [], new Set(), tierOf, () => 0) > 0, true, "a short pool still gives a piece");
});

const ENDS = Date.UTC(2027, 0, 1, 5); // midnight Eastern as Dec 31 ends

test("the 2026 hunt stays open until the year ends, on the server as on the chain; any other ends with its last day", async () => {
  const sol = readFileSync(new URL("../../../contracts/sendlings/libraries/LibPresents.sol", import.meta.url), "utf8");
  const num = (name) => Number(sol.match(new RegExp(`uint64 internal constant ${name} = ([0-9_]+);`))[1].replaceAll("_", ""));
  assert.deepEqual([num("SENDMAS_2026_START"), num("SENDMAS_2026_END")], [START, ENDS / 1000], "the chain's");
  assert.deepEqual([doc.open.start, Date.parse(doc.open.to)], [START, ENDS], "the server's");
  assert.equal(Date.parse(doc.decor.to), ENDS, "the decorations come down as the hunt ends");
  const P = createPresents({ chain: fakeChain(), where: () => null, doc, pieces });
  assert.equal(P.endsAt(await P.hunt()), ENDS / 1000);
  assert.equal(P.endsAt({ hunt: 2, start: START + 365 * 86_400, days: 25 }), START + 390 * 86_400);
});

test("a page sees only the days that have come, and none once the hunt is over", async () => {
  let now = START * 1000 - 1;
  const P = createPresents({ chain: fakeChain(), where: () => null, doc, pieces, clock: () => now });
  const h = await P.hunt();
  assert.deepEqual(P.shown(h), []);
  now = START * 1000 + 2 * DAY + 5;
  assert.equal(P.dayNow(h), 3);
  assert.deepEqual(P.shown(h).map((s) => s.day), [1, 2, 3]);
  now = START * 1000 + 25 * DAY; // 7 PM Eastern on Dec 25: the last day is over, the presents are still there
  assert.equal(P.dayNow(h), 25);
  assert.equal(P.shown(h).length, 25);
  now = ENDS - 1000;
  assert.equal(P.shown(h).length, 25, "to the last second of Dec 31");
  now = ENDS;
  assert.equal(P.dayNow(h), 26);
  assert.deepEqual(P.shown(h), []);
});

test("opening: only standing by it, once, and another piece when one has sold out", async () => {
  let now = START * 1000 + 4 * DAY;
  const spot = doc.spots[2]; // day 3
  let at = { region: "x", p: [spot.x + 30, 0, spot.z] };
  const chain = fakeChain({ soldOut: new Set([xmas[0].id]) });
  const P = createPresents({ chain, where: () => at, doc, pieces, clock: () => now, random: () => 0 });
  await assert.rejects(P.open(7, 3), /walk right up/);
  at = { region: "x", p: [spot.x + 2, 0, spot.z - 1] };
  await assert.rejects(P.open(7, 9), /hasn't appeared yet/);
  const r = await P.open(7, 3);
  assert.equal(r.day, 3);
  assert.equal(r.typeId, xmas[2].id, "day 3's own piece");
  assert.equal(r.name, pieces.get(r.typeId).name);
  assert.deepEqual(chain.sent, [["presentsOpen", 7, 3, r.typeId]]);
  await assert.rejects(P.open(7, 3), /already opened/);
  // the next one is a piece it doesn't have yet
  const at1 = doc.spots[0];
  at = { region: "x", p: [at1.x, 0, at1.z] };
  const r2 = await P.open(7, 1);
  assert.notEqual(r2.typeId, xmas[0].id, "day 1's piece has sold out: another");
  assert.notEqual(r2.typeId, r.typeId, "one it doesn't have yet");
  // after the 25 days, before the year ends: a day it missed still opens, and what it opened stays opened
  now = START * 1000 + 28 * DAY;
  at = { region: "x", p: [doc.spots[1].x, 0, doc.spots[1].z] };
  assert.equal((await P.open(7, 2)).day, 2);
  await assert.rejects(P.open(7, 26), /which day/);
  at = { region: "x", p: [spot.x, 0, spot.z] };
  await assert.rejects(P.open(7, 3), /already opened/);
  now = ENDS;
  await assert.rejects(P.open(7, 4), /over/);
});

test("opening: standing by it is not enough for someone who only just landed there (a warp, a hello): they walk a few steps first", async () => {
  const now = START * 1000 + 4 * DAY;
  const spot = doc.spots[2]; // day 3
  let at = { region: "x", p: [spot.x + 1, 0, spot.z], settled: false }; // (world.whereIs: beside it, not yet travelled there)
  const chain = fakeChain();
  const P = createPresents({ chain, where: () => at, doc, pieces, clock: () => now, random: () => 0 });
  await assert.rejects(P.open(7, 3), (e) => e.status === 409 && e.extra?.arrived === true && e.extra?.away === true && /only just arrived: walk a few steps/.test(e.message));
  assert.deepEqual(chain.sent, [], "nothing was sent to the chain");
  at = { ...at, settled: true };
  assert.equal((await P.open(7, 3)).day, 3, "having walked there, it opens");
});
