// /api/rh/status: open to anyone (the pages read the operator's address from it as they open), so its chain half is
// read once in ten seconds for everyone, an address is held to a generous count a minute, and a visitor never sees the
// indexer's error text or the keeper's inner state.
import assert from "node:assert/strict";
import test from "node:test";
import { STATUS } from "../index.mjs";
import { harness } from "./harness.mjs";

test("status: the chain is read once in ten seconds however many ask, and once at a time", async () => {
  const h = await harness();
  try {
    assert.deepEqual([STATUS.cacheMs, STATUS.perMin], [10_000, 600]);
    let lookups = 0;
    const deployed = h.n.chain.deployed.bind(h.n.chain);
    h.n.chain.deployed = (fn) => (lookups++, deployed(fn));
    const c = h.client({ visitor: true });
    const first = await c.get("/api/rh/status");
    assert.equal(first.status, 200);
    assert.equal(typeof first.body.ready, "boolean");
    assert.ok(Object.keys(first.body.functions).length > 20, "which functions this world has");
    const each = lookups;
    assert.ok(each > 20, `a reading asks the chain about every function (${each})`);
    // forty more in the same ten seconds, at once: not one more lookup
    const more = await Promise.all(Array.from({ length: 40 }, () => c.get("/api/rh/status")));
    assert.ok(more.every((r) => r.status === 200 && r.body.operator === first.body.operator));
    assert.deepEqual(more[7].body.functions, first.body.functions);
    assert.equal(lookups, each);
    // ten seconds on, forty at once: one reading between them
    h.advance(STATUS.cacheMs + 1);
    await Promise.all(Array.from({ length: 40 }, () => c.get("/api/rh/status")));
    assert.equal(lookups, each * 2);
  } finally {
    await h.close();
  }
});

test("status: a visitor sees that the indexer has an error and the keeper's health, never the error's text or the keeper's inner state; this machine sees all of it", async () => {
  const h = await harness();
  try {
    const real = h.n.indexer.status.bind(h.n.indexer);
    h.n.indexer.status = () => ({ ...real(), error: "connect ECONNREFUSED 10.1.2.3:8545 (https://node.example/v2/its-key)" });
    const v = (await h.client({ visitor: true }).get("/api/rh/status")).body;
    assert.equal(v.indexer.error, STATUS.indexerError);
    assert.ok(!JSON.stringify(v).includes("10.1.2.3") && !JSON.stringify(v).includes("its-key"));
    assert.equal(typeof v.indexer.cursor, typeof real().cursor, "its progress is still there");
    assert.deepEqual(Object.keys(v.keeper).sort(), ["available", "paused", "running", "waiting"]);
    assert.equal(typeof v.operator, typeof h.n.chain.operator(), "what the pages read: the operator's address");
    assert.ok("operatorRole" in v && "duties" in v);
    const mine = (await h.client().get("/api/rh/status")).body;
    assert.match(mine.indexer.error, /ECONNREFUSED/);
    assert.ok("seeds" in mine.keeper && "queue" in mine.keeper);
    // no error: null for both
    h.n.indexer.status = () => ({ ...real(), error: null });
    assert.equal((await h.client({ visitor: true }).get("/api/rh/status")).body.indexer.error, null);
  } finally {
    await h.close();
  }
});

test("status: an address asks 600 times a minute, then is told to wait in words; the next minute it asks again", async () => {
  const h = await harness();
  try {
    const c = h.client({ visitor: true });
    for (let k = 0; k < STATUS.perMin / 50; k++) {
      const got = await Promise.all(Array.from({ length: 50 }, () => c.get("/api/rh/status")));
      assert.ok(got.every((r) => r.status === 200), `batch ${k}`);
    }
    const over = await c.get("/api/rh/status");
    assert.equal(over.status, 429);
    assert.match(over.body.error, /asked for too often from this connection: try again in a minute/);
    h.advance(60_001);
    assert.equal((await c.get("/api/rh/status")).status, 200);
  } finally {
    await h.close();
  }
});
