// The Sunken Treasure's server half (game/meta/sunken.mjs): the chests on the deep sea floor, and opening one only for
// a Send ID right by it (across and in depth), once, with a piece it doesn't have yet and another when one has sold out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSunken } from "../sunken.mjs";
import { SUNKEN_CHESTS, SUNKEN_POOL, sunkenCalls } from "../../../lib/seeds/sunken.ts";
import { STADIUMS } from "../../public/js/meta/sports/stadiums.js";
import { WRECKS, rocksOf } from "../../public/js/meta/sea/wreckspec.js";

const doc = JSON.parse(readFileSync(new URL("../sunken.json", import.meta.url), "utf8"));
const catalogue = JSON.parse(readFileSync(new URL("../../../lib/seeds/wardrobe-catalogue.json", import.meta.url), "utf8"));
const treasure = catalogue.fits.filter((t) => t.event === "sunken");
const pieces = new Map(treasure.map((t) => [t.id, { name: t.name, tier: t.tier, ...(t.wreck ? { wreck: t.wreck } : {}) }]));

function fakeChain({ soldOut = new Set(), chests = SUNKEN_CHESTS } = {}) {
  const opened = new Map(); // account -> Map(chest -> type)
  const sent = [];
  return {
    sent,
    has: () => true,
    deployed: async () => true,
    async view(fn, args = []) {
      if (fn === "sunkenInfo") return { chests: BigInt(chests), pool: treasure.map((t) => BigInt(t.id)), opened: 0n, finders: 0n };
      if (fn === "sunkenOf") {
        const m = opened.get(Number(args[0])) ?? new Map();
        let mask = 0n;
        const got = Array.from({ length: chests }, (_, i) => (m.has(i) ? ((mask |= 1n << BigInt(i)), BigInt(m.get(i))) : 0n));
        return { mask, got };
      }
      throw new Error(fn);
    },
    async send(fn, [account, chest, typeId]) {
      if (soldOut.has(typeId)) throw Object.assign(new Error("refused"), { refusal: { name: "WardrobeSoldOut" } });
      sent.push([fn, account, chest, typeId]);
      if (!opened.has(account)) opened.set(account, new Map());
      opened.get(account).set(chest, typeId);
      return "0xhash";
    },
  };
}

test("the chests: one spot for each of the chain's, on the deep floor or a wreck, apart, with a hint; the pool is the catalogue's treasure", () => {
  assert.equal(doc.spots.length, SUNKEN_CHESTS);
  assert.ok(doc.reach > 3 && doc.reach < 12 && doc.reachY > 3 && doc.reachY < 10);
  for (const s of doc.spots) {
    assert.ok(s.y < -100 && s.y > -140, `deep down: ${s.y}`);
    assert.ok(Math.hypot(s.x, s.z) > 150 && Math.hypot(s.x, s.z) < 520, "out past the shelf, inside the mountains");
    assert.ok(s.hint.length > 20 && s.where);
  }
  const loose = doc.spots.filter((s) => !s.wreck);
  assert.equal(loose.length, 12);
  for (let i = 0; i < doc.spots.length; i++)
    for (let j = i + 1; j < doc.spots.length; j++) {
      const d = Math.hypot(doc.spots[i].x - doc.spots[j].x, doc.spots[i].z - doc.spots[j].z);
      assert.ok(d > (doc.spots[i].wreck || doc.spots[j].wreck ? 8 : 80), `chests ${i} and ${j} apart (${d.toFixed(0)} m)`);
    }
  // two at every wreck, the wrecks' pieces three each, of that ship and its time
  for (const w of WRECKS) {
    assert.equal(doc.spots.filter((s) => s.wreck === w.id).length, 2, w.id);
    assert.equal(treasure.filter((t) => t.wreck === w.id).length, 3, `${w.id}'s pieces`);
  }
  assert.equal(treasure.filter((t) => !t.wreck).length, 12);
  assert.deepEqual(SUNKEN_POOL, treasure.map((t) => t.id));
  assert.ok(SUNKEN_POOL.length <= 32, "the chain's pool holds 32 at most");
  for (const t of treasure) assert.ok(!t.forSale && t.tier >= 1, `${t.name}: only from a chest, never common`);
});

test("every chest can be reached: clear of the stadiums' rock and the wrecks', with open water over it", () => {
  for (const [i, s] of doc.spots.entries()) {
    for (const st of STADIUMS) assert.ok(Math.hypot(s.x - st.at[0], s.z - st.at[1]) > st.R + 3, `chest ${i + 1} is clear of ${st.name} (its rock goes down to the floor)`);
    for (const w of WRECKS) {
      // the wreck's sand: its sand chest's (a deck chest stands on the rock's top, never in it)
      const sand = doc.spots.find((q) => q.wreck === w.id && Math.abs(q.y - Math.min(...doc.spots.filter((x) => x.wreck === w.id).map((x) => x.y))) < 0.01);
      for (const r of rocksOf(w, sand.y)) {
        const across = Math.hypot(s.x - r.x, s.z - r.z) < r.r + 0.6;
        assert.ok(!(across && r.y1 > s.y + 0.4), `chest ${i + 1}: not inside or under ${w.name}'s hull (rock to ${r.y1.toFixed(1)}, chest at ${s.y})`);
      }
    }
  }
});

test("opening: only right by the chest (across and in depth), once, a piece you don't have yet, another when one has sold out", async () => {
  const spot = doc.spots[4];
  let at = { region: "x", p: [spot.x + 20, spot.y, spot.z] };
  const chain = fakeChain({ soldOut: new Set([treasure[0].id]) });
  const S = createSunken({ chain, where: () => at, doc, pieces, random: () => 0 });
  await assert.rejects(S.open(7, 4), /swim right down/);
  at = { region: "x", p: [spot.x + 1, spot.y + 30, spot.z] }; // right over it, but up at the surface
  await assert.rejects(S.open(7, 4), /swim right down/);
  at = { region: "x", p: [spot.x + 2, spot.y + 1.5, spot.z - 1] };
  await assert.rejects(S.open(7, 99), /which chest/);
  const r = await S.open(7, 4);
  assert.equal(r.chest, 4);
  assert.notEqual(r.typeId, treasure[0].id, "that one has sold out: another");
  assert.ok(pieces.has(r.typeId));
  assert.deepEqual(chain.sent, [["sunkenOpen", 7, 4, r.typeId]]);
  await assert.rejects(S.open(7, 4), /already opened/);
  // the next chest: a piece it doesn't have yet; another Send ID may open the same chest
  const s1 = doc.spots[11];
  at = { region: "x", p: [s1.x, s1.y + 0.5, s1.z] };
  const r2 = await S.open(7, 11);
  assert.notEqual(r2.typeId, r.typeId, "one it doesn't have yet");
  at = { region: "x", p: [spot.x, spot.y + 0.5, spot.z] };
  const r3 = await S.open(8, 4);
  assert.equal(r3.chest, 4);
  // a wreck's chest holds that ship's and its time's pieces
  const tc = doc.spots.findIndex((q) => q.wreck === "titanic");
  at = { region: "x", p: [doc.spots[tc].x, doc.spots[tc].y + 0.5, doc.spots[tc].z] };
  const t1 = await S.open(9, tc);
  assert.equal(pieces.get(t1.typeId).wreck, "titanic", `${t1.name} is the Titanic's`);
  assert.ok(!pieces.get(r.typeId).wreck, "a chest on the sand holds the treasure's own");
  // GET: the chests the chain knows (fewer on the chain: only those)
  const few = createSunken({ chain: fakeChain({ chests: 5 }), where: () => null, doc, pieces });
  assert.equal(few.spots(await few.info()).length, 5);
  await assert.rejects(few.open(7, 6), /which chest/);
});

test("the update a live world needs: the new wardrobe types, then the chests and pool; nothing once it has them", async () => {
  const chain = (types, chests, pool) => async (contract, fn) => {
    if (fn === "sunkenInfo") return { chests: BigInt(chests), pool: pool.map(BigInt), opened: 0n, finders: 0n };
    if (fn === "wardrobeConfig") return { types: BigInt(types) };
    throw new Error(fn);
  };
  const old = treasure.filter((t) => !t.wreck).map((t) => t.id);
  const calls = await sunkenCalls(chain(339, 12, old));
  assert.equal(calls.at(-1).fn, "sunkenAdminSet");
  assert.deepEqual(calls.at(-1).args, [SUNKEN_CHESTS, SUNKEN_POOL]);
  assert.ok(calls.slice(0, -1).every((c) => c.fn === "wardrobeAdminAddTypes"), "the types first");
  assert.equal(calls.slice(0, -1).reduce((n, c) => n + c.args[0].length, 0), catalogue.fits.length - 339);
  assert.deepEqual((await sunkenCalls(chain(339, 12, old), { types: false })).map((c) => c.fn), ["sunkenAdminSet"], "the Present Hunt adds the types");
  assert.deepEqual(await sunkenCalls(chain(catalogue.fits.length, SUNKEN_CHESTS, SUNKEN_POOL)), []);
});
