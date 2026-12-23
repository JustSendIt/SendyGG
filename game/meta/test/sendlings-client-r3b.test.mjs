// The farms' collection and NFT names for the Sendling collection (round 3's browser smoke found the NFT-loan vault's
// Sendling chip reading "Drop #…": the Sendling key is a drop-kind key with no launchpad drop behind it).
import test from "node:test";
import assert from "node:assert/strict";
import { clientUrl, real, stub } from "./client-harness.mjs";

real("screens/farms/common.js", "meta/sendlings/data.js");
stub("chain.js", { kindOf: (k) => BigInt(k) >> 248n, subOf: (k) => BigInt(k) & ((1n << 248n) - 1n), KIND: { DROP: 6n, HERO: 1n, GEAR: 2n, STAKE: 3n } });
const { collectionName, nftName } = await import(clientUrl("screens/farms/common.js"));
const { sendlingIdOf } = await import(clientUrl("meta/sendlings/data.js"));

test("farms names (round 3 smoke): the Sendling collection is named Sendlings, one Sendling by its number", async () => {
  const one = sendlingIdOf(7);
  const key = (one >> 64n) << 64n;
  assert.equal(await collectionName(key), "🧸 Sendlings");
  assert.equal(await nftName(one), "Sendling #7");
});
