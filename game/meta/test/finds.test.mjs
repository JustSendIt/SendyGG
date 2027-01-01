// Map finds (game/meta/finds.json, wearables.mjs): thirteen wearables, each found only at its own spot, once per Send ID;
// never a welcome-back gift; every find is a catalogue piece of its own (event "find") and gift of the seed's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWearables } from "../wearables.mjs";
import { GIFTS } from "../../../lib/seeds/wearables.ts";
import { CATALOGUE } from "../../../lib/seeds/wardrobe.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOC = JSON.parse(readFileSync(path.join(HERE, "..", "finds.json"), "utf8"));
const T0 = Date.UTC(2026, 11, 4) / 1000;
const pieces = new Map(CATALOGUE.fits.filter((t) => t.event).map((t) => [t.id, { name: t.name, tier: t.tier }]));

function fakeChain() {
  const got = new Set(), sent = [];
  return {
    sent,
    has: () => true,
    deployed: async () => true,
    async view(fn, args = []) {
      if (fn === "wearablesGifts") return BigInt(GIFTS.length);
      if (fn === "wearablesGiftOf") {
        const g = GIFTS.find((x) => x.id === Number(args[0]));
        return { gift: { typeId: BigInt(g.typeId), start: BigInt(g.start), end: 0n, given: 0n }, got: got.has(`${g.id}:${Number(args[1])}`) };
      }
      throw new Error(fn);
    },
    async send(fn, args) {
      const [account, giftId] = args.map(Number);
      if (got.has(`${giftId}:${account}`)) throw Object.assign(new Error("reverted"), { refusal: { name: "WearablesAlreadyGiven" } });
      got.add(`${giftId}:${account}`);
      sent.push([fn, account, giftId]);
      return "0xhash";
    },
  };
}

test("thirteen finds, each its own catalogue piece at its own spot, gifts 2–14 in the seed's order", () => {
  const finds = DOC.finds;
  assert.equal(finds.length, 13);
  assert.equal(new Set(finds.map((f) => f.id)).size, 13);
  const cat = CATALOGUE.fits.filter((t) => t.event === "find");
  assert.deepEqual(finds.map((f) => f.typeId).sort((a, b) => a - b), cat.map((t) => t.id));
  for (const f of finds) {
    const t = cat.find((x) => x.id === f.typeId);
    assert.equal(t.find, f.id, `${t.name} names its spot`);
    assert.ok(GIFTS.some((g) => g.id === f.giftId && g.typeId === f.typeId), `${f.id}: gift ${f.giftId} gives ${t.name}`);
    assert.ok(f.region || (Number.isFinite(f.x) && Number.isFinite(f.z)), `${f.id} has a spot`);
    assert.ok(f.hint.length > 20 && f.where, `${f.id} has a hint`);
  }
  assert.deepEqual(GIFTS[0], { id: 1, typeId: 355, start: 1796083200 }, "the Sendmas Wrap stays gift 1");
  // the places the owner named, each once
  for (const id of ["wrecks", "spire", "shredlands", "circuit", "holomoon", "xmastrees", "surf", "quadlands", "golf", "sendlands", "leaves"]) assert.ok(finds.some((f) => f.id === id), id);
});

test("the Falling Leaves: a trail found under a maple in Send Valley, gift 14", async () => {
  const f = DOC.finds.find((x) => x.id === "leaves");
  const t = CATALOGUE.fits.find((x) => x.id === f.typeId);
  assert.equal(t.slot, "trail", "a trail piece: it goes in the trail slot (7)");
  assert.equal(t.trail, "fallingLeaves", "drawn by trails.js's falling leaves");
  assert.equal(t.forSale, false);
  assert.equal(f.giftId, 14);
  assert.ok(f.tree && f.y === null, "a tree's spot: anywhere round its trunk, and the tree sheds its leaves");
  const { hasStyle } = await import("../../public/js/meta/social/trails.js");
  assert.ok(hasStyle(t.trail));
  // the server hands the client the tree, so its marker stands beside the trunk and the tree keeps shedding
  const W = createWearables({ chain: fakeChain(), pieces, finds: DOC, where: () => null, clock: () => T0 * 1000 });
  const seen = (await W.finds(0)).find((x) => x.id === "leaves");
  assert.deepEqual([seen.x, seen.z, seen.tree, seen.name], [f.x, f.z, true, "Falling Leaves"]);
});

test("a find is picked up only at its spot, once per Send ID, and never given as a player comes back", async () => {
  const chain = fakeChain();
  let at = null;
  const logs = [];
  const W = createWearables({ chain, pieces, finds: DOC, where: () => at, clock: () => T0 * 1000, log: (l) => logs.push(l) });
  assert.deepEqual(await W.welcome(7), [], "no gift on arrival: the wrap is earned, the finds are found");
  assert.deepEqual(chain.sent, []);
  const spire = DOC.finds.find((f) => f.id === "spire");
  await assert.rejects(W.pickUp(7, "spire"), /isn't here/, "nowhere: refused");
  at = { region: "town", p: [spire.x + 30, spire.y, spire.z] };
  await assert.rejects(W.pickUp(7, "spire"), /isn't here/, "30 m away: refused");
  at = { region: "town", p: [spire.x + 3, spire.y - 40, spire.z] };
  await assert.rejects(W.pickUp(7, "spire"), /isn't here/, "40 m under the summit: refused");
  at = { region: "town", p: [spire.x + 3, spire.y + 1, spire.z - 2] };
  assert.deepEqual(await W.pickUp(7, "spire"), { find: "spire", typeId: spire.typeId, name: "Summit Flag" });
  assert.deepEqual(chain.sent, [["wearablesGive", 7, spire.giftId]]);
  await assert.rejects(W.pickUp(7, "spire"), /already/, "once");
  assert.match(logs.join("\n"), /#7 found Summit Flag at the top of the Send Spire/);
  // a spot with no height: anywhere over it; a region's: anywhere in it
  const tree = DOC.finds.find((f) => f.id === "xmastrees");
  at = { region: "town", p: [tree.x + 4, 3, tree.z] };
  assert.equal((await W.pickUp(8, "xmastrees")).name, "Bauble Earrings");
  at = { region: "town", p: [0, 0, 0] };
  await assert.rejects(W.pickUp(8, "holomoon"), /go there first/);
  at = { region: "space", p: [9000, 900, 9000] };
  assert.equal((await W.pickUp(8, "holomoon")).name, "Holo Moon Wrap");
  await assert.rejects(W.pickUp(8, "nowhere"), /no such find/);
  // what a player sees: hints and spots, which they found
  const list = await W.finds(8);
  assert.equal(list.length, 13);
  assert.deepEqual(list.filter((f) => f.got).map((f) => f.id).sort(), ["holomoon", "xmastrees"]);
  assert.ok(list.every((f) => f.hint && (f.region || Number.isFinite(f.x))));
  assert.equal((await W.gifts(8)).filter((g) => g.earned).length, 15, "the wrap, the thirteen finds and the New Year's wings are earned, never welcome gifts");
});
