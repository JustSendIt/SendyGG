// P3 (round 7): the gate's RhHouseSet listener returned owner.houseChanged()'s promise, and the SendRH log walker awaits
// every listener (sendrh/index.mjs toListeners), so a burst of marks (rhSetHouse marks up to 64 Send IDs at once, one
// event each) became one full world.json house record per event, in a row: about 42 reads each, the walker held the
// whole time. Now the listener returns nothing and the record waits for the burst to go quiet: one record. The gate is
// the real one (createGate, started()), the walker's loop is toListeners' own (await each listener in turn).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Interface } from "ethers";
import { readConfig } from "../config.mjs";
import { createGate } from "../index.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIAMOND = "0x" + "d1".padStart(40, "0");
const OWNER = "0x" + "0e".repeat(20);
const I = new Interface(["function owner() view returns (address)", "function facetAddress(bytes4 selector) view returns (address)"]);
const fault = (message) => Object.assign(new Error(message), { code: -32601 });

test("P3: a burst of 64 RhHouseSet logs records world.json's house once, and the log walker never waits on it", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "house-burst-"));
  let reads = 0;
  const records = [];
  // the practice chain, as slow as a real read: what a house record reads (the owner, the mark's facet, the marks' logs)
  async function rpc(method, params = []) {
    await new Promise((r) => setTimeout(r, 2));
    reads++;
    if (method === "eth_getLogs") return [];
    if (method === "eth_call") {
      const call = I.parseTransaction({ data: params[0]?.data ?? "0x" });
      if (call?.name === "owner") return I.encodeFunctionResult("owner", [OWNER]);
      if (call?.name === "facetAddress") return I.encodeFunctionResult("facetAddress", [DIAMOND]);
    }
    throw fault(`the stand-in has no ${method}`);
  }
  let hear = null;
  const gate = createGate({
    cfg: readConfig({}),
    port: 4879,
    index: path.join(GAME, "public", "index.html"),
    practice: {
      rpc,
      accounts: () => [],
      serialized: (fn) => fn(),
      sendTransaction: async () => {
        throw fault("no moves on this stand-in");
      },
      fund: async () => {},
      world: async () => ({ diamond: DIAMOND, cast: [] }),
      recordPublished: async (rec) => void records.push(rec),
      saveDir: () => tmp,
      saveId: () => "save-1",
      poke: () => {},
    },
    testnet: { world: async () => null, read: rpc, fresh: rpc, castMove: async () => null, readPlayer: async () => ({}), writePlayer: async () => {}, stateDir: tmp },
    rh: { net: () => ({ sessions: { current: () => null, accountFor: async () => 0 }, listen: (h) => ((hear = h), () => {}) }) },
    artifacts: async () => ({ world: { core: { facets: [] }, modules: [] }, contracts: {} }),
    log: () => {},
  });
  try {
    await gate.started(); // the server is listening: the gate subscribes to the walker (and @send's setup is tried)
    assert.equal(typeof hear, "function", "the gate listens to the log walker");
    records.length = 0;
    // the walker's loop over one block's logs: rhSetHouse(64 Send IDs, true)
    const t0 = Date.now();
    for (let i = 0; i < 64; i++) await hear({ logIndex: i }, { name: "RhHouseSet", args: { account: BigInt(100 + i), house: true } }, { block: 1 });
    const walked = Date.now() - t0;
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(records.length, 1, `one record for the burst, not one per log (${records.length})`);
    assert.ok(walked < 200, `the walker went on at once (${walked} ms for 64 logs)`);
    // a later mark records again
    await hear({ logIndex: 0 }, { name: "RhHouseSet", args: { account: 7n, house: false } }, { block: 2 });
    await new Promise((r) => setTimeout(r, 800));
    assert.equal(records.length, 2);
    // other logs are none of its business
    for (let i = 0; i < 5; i++) await hear({ logIndex: i }, { name: "RhPointsAwarded", args: {} }, { block: 3 });
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(records.length, 2);
  } finally {
    gate.stop?.();
    rmSync(tmp, { recursive: true, force: true });
  }
});
