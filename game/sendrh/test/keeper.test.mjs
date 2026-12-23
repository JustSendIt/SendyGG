/**
 * The Rocket Run keeper loop against the stub chain: commitments kept topped up,
 * seeds on disk (0600) before their hashes leave, a reveal at the crash time and
 * not before, at once after a cash-out, a too-early refusal retried (never
 * broadcast), and a restart that picks waiting flights up again.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wallet, encodeBytes32String, hexlify, randomBytes } from "ethers";
import { fixedAbi } from "../abi.mjs";
import { rhChain } from "../chain.mjs";
import { openDb } from "../db.mjs";
import { arcadeAdapter, seedHash } from "../glue.mjs";
import { createIndexer } from "../indexer.mjs";
import { createKeeper } from "../keeper.mjs";
import { openText } from "../atrest.mjs";
import { memKeyring } from "../keyring.mjs";
import { STUB_ABI, stubChain } from "./stub-chain.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 6000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(25);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function rig({ adapter } = {}) {
  const stub = stubChain();
  const dir = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "sendrh-keeper-"));
  const a = adapter?.(stub) ?? stub.adapter;
  const chain = rhChain(a, fixedAbi(STUB_ABI));
  const db = openDb(dir);
  const logs = [];
  const make = () => createKeeper({ dir, chain, adapter: arcadeAdapter(chain), log: (m) => logs.push(m), tickMs: 50, topUpEveryMs: 0, low: 4, batch: 6 });
  let keeper = make();
  const indexer = createIndexer({ db, chain, handlers: [(l, ev, ctx) => keeper.onLog(l, ev, ctx)], intervalMs: 50 });
  const player = Wallet.createRandom().address;
  stub.signUp(player, "pilot");
  return {
    stub,
    dir,
    chain,
    logs,
    indexer,
    player,
    get keeper() {
      return keeper;
    },
    restart() {
      keeper = make();
      return keeper;
    },
    launch() {
      stub.playerSend(player, "rhRocketLaunch", [hexlify(randomBytes(32))]); // the player's own salt
      return String(stub.st.lastFlight);
    },
    async close() {
      await keeper.stop();
      await indexer.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("keeper: tops up commitments, with every seed on disk (0600) before its hash is sent", async () => {
  const r = rig();
  try {
    assert.equal(await r.keeper.topUp(true), 6);
    assert.equal(r.stub.st.commits.length, 6);
    const file = r.keeper.file;
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const raw = readFileSync(file, "utf8");
    const saved = JSON.parse(openText(memKeyring(r.dir), raw));
    for (const c of r.stub.st.commits) assert.ok(!raw.includes(saved.seeds[c.hash].seed.slice(2)), "the seeds are encrypted at rest");
    for (const c of r.stub.st.commits) {
      assert.ok(saved.seeds[c.hash], "the seed for every committed hash is on disk");
      assert.equal(seedHash(saved.seeds[c.hash].seed), c.hash);
      assert.equal(saved.seeds[c.hash].status, "committed");
    }
    assert.equal(await r.keeper.topUp(true), 0, "enough are left");
    // a commit that never reached the chain keeps its seeds, and the next top-up sends the same ones
    for (let i = 0; i < 4; i++) r.stub.st.commits[i].used = true; // 2 left < low (4)
    const realCommit = r.stub.adapter.sendAs;
    let calls = 0;
    r.stub.adapter.sendAs = async (role, tx) => {
      calls++;
      throw Object.assign(new Error("the testnet RPC did not answer"), { code: -32603 });
    };
    assert.equal(await r.keeper.topUp(true), 0);
    r.stub.adapter.sendAs = realCommit;
    const waiting = Object.entries(JSON.parse(openText(memKeyring(r.dir), readFileSync(file, "utf8"))).seeds).filter(([, s]) => s.status === "new").map(([h]) => h);
    assert.equal(waiting.length, 6, "made and kept, though the send failed");
    assert.equal(calls, 1);
    assert.equal(await r.keeper.topUp(true), 6);
    for (const h of waiting) assert.ok(r.stub.st.commits.some((c) => c.hash === h), "the same seeds went out");
  } finally {
    await r.close();
  }
});

test("keeper: a Rocket Run that is in the build but not cut into this world's diamond is left alone", async () => {
  const r = rig();
  try {
    r.stub.st.missing.add("rhRocketCommit");
    assert.equal(await r.keeper.topUp(true), 0);
    assert.equal(r.stub.st.commits.length, 0);
    assert.equal(Object.keys(r.keeper.state().seeds).length, 0, "no seeds made for a module that is not there");
    assert.equal(r.keeper.status().available, false);
  } finally {
    await r.close();
  }
});

test("keeper: once Rocket Run is retired no seed is made or sent, and a flight already up is still settled", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    const commits = r.stub.st.commits.length;
    const flight = r.launch();
    await r.indexer.tick();
    assert.ok(r.keeper.state().flights[flight], "the keeper saw the launch");
    r.stub.st.pausedModules.add(encodeBytes32String("sendrh.arcade"));
    const made = Object.keys(r.keeper.state().seeds).length;
    assert.equal(await r.keeper.topUp(true), 0);
    assert.equal(r.keeper.status().retired, true);
    assert.equal(r.stub.st.commits.length, commits, "no commitment after the pause");
    assert.equal(Object.keys(r.keeper.state().seeds).length, made, "no seed made after the pause");
    r.keeper.start();
    r.stub.timeTravel(70); // past the latest crash there is
    r.keeper.poke();
    await until(() => r.stub.st.flights.get(flight).settled, 6000, "the flight in the air to be settled");
    assert.equal(r.stub.st.commits.length, commits);
  } finally {
    await r.close();
  }
});

test("keeper: reveals a flight's seed at its crash time (the live end), not before", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    r.keeper.start();
    const flight = r.launch();
    await r.indexer.tick();
    const f = r.keeper.state().flights[flight];
    assert.ok(f, "the keeper saw the launch");
    assert.ok(f.crashAt > r.stub.now() - 1, "the crash time came from the chain's view");
    await sleep(200);
    if (r.stub.now() < f.crashAt) assert.equal(r.stub.st.flights.get(flight).settled, false, "not revealed before the crash");
    await until(() => r.stub.st.flights.get(flight).settled, 6000, "the reveal");
    assert.ok(r.stub.st.flights.get(flight).revealedAt >= f.crashAt, "revealed at or after the crash time");
    await r.indexer.tick();
    assert.equal(r.keeper.state().flights[flight].done, true);
    assert.equal(r.keeper.status().seeds.revealed, 1);
  } finally {
    await r.close();
  }
});

test("keeper: a flight that cashed out is revealed at once", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    r.keeper.start();
    r.stub.timeTravel(0);
    const flight = r.launch();
    await r.indexer.tick();
    const crashAt = r.keeper.state().flights[flight].crashAt;
    r.stub.playerSend(r.player, "rhRocketCashOut");
    const cashedAt = r.stub.now();
    await r.indexer.tick();
    // The crash second comes from the seed and may be only a second or two away: on a loaded machine a keeper that
    // does not wait can still reveal just after it. What must hold: when the crash is further off than the slack, the
    // reveal comes before it (a keeper that waited for the crash would miss the `until` below instead).
    const SLACK = 6;
    await until(() => r.stub.st.flights.get(flight).settled, SLACK * 1000, "the reveal after a cash-out");
    const revealedAt = r.stub.st.flights.get(flight).revealedAt;
    assert.ok(revealedAt < crashAt || crashAt <= cashedAt + SLACK, `before the crash time: it did not wait (revealed ${revealedAt - cashedAt}s after the cash-out, crash ${crashAt - cashedAt}s after)`);
  } finally {
    await r.close();
  }
});

test("keeper: a reveal the chain refuses as too early is never broadcast, and is tried again", async () => {
  // a keeper whose clock runs 5 s ahead of the chain's
  const r = rig({ adapter: (stub) => ({ ...stub.adapter, now: async () => stub.now() + 5 }) });
  try {
    await r.keeper.topUp(true);
    r.keeper.start();
    const flight = r.launch();
    await r.indexer.tick();
    const reveals = () => r.stub.st.broadcast.filter((t) => t.data !== "0x" && r.stub.iface.parseTransaction({ data: t.data })?.name === "rhRocketReveal");
    await sleep(300);
    assert.equal(reveals().length, 0, "refused in the preflight, so nothing was sent");
    await until(() => r.stub.st.flights.get(flight).settled, 7000, "the retried reveal");
    assert.equal(reveals().length, 1, "exactly one reveal reached the chain");
  } finally {
    await r.close();
  }
});

test("keeper: survives a restart: a flight launched before it stopped is revealed by the next one", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    const flight = r.launch();
    await r.indexer.tick();
    const crashAt = r.keeper.state().flights[flight].crashAt;
    await r.keeper.stop(); // the server goes down mid-flight
    const k2 = r.restart();
    assert.ok(k2.state().flights[flight], "the waiting flight was on disk");
    k2.start();
    await until(() => r.stub.st.flights.get(flight).settled, 6000, "the reveal after the restart");
    assert.ok(r.stub.st.flights.get(flight).revealedAt >= crashAt);
    // and a time-machine jump past the crash reveals at once
    const f2 = r.launch();
    await r.indexer.tick();
    r.stub.timeTravel(120);
    k2.poke();
    await until(() => r.stub.st.flights.get(f2).settled, 1500, "the reveal after a time jump");
  } finally {
    await r.close();
  }
});

// --- the security review (2026-10-28) -----------------------------------------------------------------

test("keeper: no route serves a flight's crash time; the details are for this machine only and leave it out too (review F2)", async () => {
  const { harness } = await import("./harness.mjs");
  const h = await harness();
  try {
    const w = Wallet.createRandom();
    const account = h.stub.signUp(w.address, "pilot");
    const c = h.client();
    await h.walletSignIn(c, w);
    assert.ok((await h.n.keeper.topUp(true)) > 0);
    assert.equal((await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhRocketLaunch", [hexlify(randomBytes(32))]) })).status, 200);
    await h.n.indexer.tick();
    const flight = h.stub.st.flights.get(String(h.stub.st.lastFlight));
    assert.equal(flight.settled, false, "still flying");
    const secret = h.n.keeper.state().flights[String(h.stub.st.lastFlight)];
    assert.ok(Number.isFinite(secret.crashAt), "the keeper knows it (to reveal on time)");
    const seed = h.n.keeper.state().seeds[flight.hash].seed;
    const leaks = (body) => {
      const text = JSON.stringify(body);
      return /"crash(At|Second|X)?"/i.test(text) || text.includes(String(secret.crashAt)) || text.includes(seed.slice(2).toLowerCase()) || /seed"?:\s*"0x/i.test(text);
    };
    const anon = h.client();
    const k = await anon.get("/api/rh/keeper");
    assert.equal(k.status, 200);
    assert.equal(k.body.waiting, 1, "the queue's depth: a count");
    assert.equal(k.body.available, true);
    assert.ok(k.body.queue.ready >= 0 && k.body.seeds.used === 1);
    assert.ok(!leaks(k.body), JSON.stringify(k.body));
    const s = await anon.get("/api/rh/status");
    assert.ok(!leaks(s.body), JSON.stringify(s.body.keeper));
    assert.equal(s.body.keeper.waiting, 1);
    // the details: refused through a proxy, and without crash times on this machine
    const proxied = await fetch(`${h.origin}/api/rh/keeper?detail=1`, { headers: { "x-forwarded-for": "203.0.113.9" } });
    assert.equal(proxied.status, 403);
    const d = await anon.get("/api/rh/keeper?detail=1");
    assert.equal(d.status, 200);
    assert.equal(d.body.flights.length, 1);
    assert.equal(d.body.flights[0].account, account);
    assert.ok(!leaks(d.body), JSON.stringify(d.body));
  } finally {
    await h.close();
  }
});

test("keeper: under the operator's floor, commits and reveals still go out while everything else stops", async () => {
  const { harness } = await import("./harness.mjs");
  const h = await harness();
  try {
    const w = Wallet.createRandom();
    h.stub.signUp(w.address, "lowfuel");
    h.stub.st.balance = 1n; // far under the floor
    assert.ok((await h.n.keeper.topUp(true)) > 0, "commits go out");
    h.stub.playerSend(w.address, "rhRocketLaunch", [hexlify(randomBytes(32))]);
    const id = String(h.stub.st.lastFlight);
    await h.n.indexer.tick();
    h.stub.timeTravel(10); // past any crash second
    await h.n.keeper.due(id); // no block since the crash moment yet: the keeper asks for one, then reveals
    assert.equal(h.stub.st.flights.get(id).settled, true, "the reveal went out");
    // a relay does not
    const c = h.client();
    await h.walletSignIn(c, w);
    const r = await c.post("/api/rh/relay", { data: h.stub.postData({ hash: "0x" + "12".repeat(32), bytes: 3 }) });
    assert.equal(r.status, 503);
  } finally {
    await h.close();
  }
});

// --- the arcade's new rules (2026-10-28): latest-block reveals, claims, the health gate -----------------------

const named = (stub, fn) => stub.st.broadcast.filter((t) => t.data !== "0x" && stub.iface.parseTransaction({ data: t.data })?.name === fn);

test("keeper: a reveal waits for a block at or past the crash moment (asking for one on an idle chain), and none ever reverts", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    const flight = r.launch();
    await r.indexer.tick();
    const f = r.keeper.state().flights[flight];
    assert.ok(f.launch.playerSalt && f.launch.playerSalt !== "0x" + "00".repeat(32), "the player's salt is part of the launch the keeper keeps");
    r.stub.timeTravel(10); // the chain's clock is past the crash, but its latest block is the launch's
    const blocks = r.stub.st.block;
    // checked against the latest block, the reveal would be refused (RhRocketStillFlying): the keeper asks for a block first
    const est = r.stub.st.estimates;
    await r.keeper.due(flight);
    assert.equal(r.stub.st.flights.get(flight).settled, true);
    const reveals = named(r.stub, "rhRocketReveal");
    assert.equal(reveals.length, 1);
    assert.equal(r.stub.st.block, blocks + 2, "an empty block, then the reveal's");
    assert.ok(r.stub.st.blocks[blocks].timestamp >= f.crashAt, "the block it asked for is at or past the crash moment");
    assert.equal(r.stub.st.broadcast.at(-2).data, "0x", "an empty transaction made it");
    assert.ok(r.stub.st.estimates > est, "the reveal was checked before it went");
    assert.equal(r.stub.st.receipts.get(reveals[0].hash).status, "0x1", "never a reverted reveal");
  } finally {
    await r.close();
  }
});

test("keeper: a reveal that reverted is sent again only when a check against the latest block passes", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    const a = r.launch();
    await r.indexer.tick();
    r.stub.playerSend(r.player, "rhRocketCashOut");
    await r.indexer.tick();
    r.stub.st.revertNext = (data) => data !== "0x" && r.stub.iface.parseTransaction({ data })?.name === "rhRocketReveal";
    await r.keeper.due(a);
    assert.equal(named(r.stub, "rhRocketReveal").length, 1);
    assert.equal(r.keeper.state().flights[a].reverted, 1, "the revert is noted");
    // meanwhile the flight was settled some other way: the check says so, and nothing more is sent
    r.stub.st.flights.get(a).settled = true;
    r.keeper.state().flights[a].nextTry = 0;
    await r.keeper.due(a);
    assert.equal(named(r.stub, "rhRocketReveal").length, 1, "no blind resend");
    assert.equal(r.keeper.state().flights[a].done, true);
  } finally {
    await r.close();
  }
});

test("keeper: past its deadline unrevealed, a flight is claimed for the player, and the health gate opens again", async () => {
  const r = rig();
  try {
    await r.keeper.topUp(true);
    const mine = r.launch();
    await r.indexer.tick();
    // another keeper's flight (a seed this one never had) on the same chain
    r.stub.st.commits.push({ hash: "0x" + "cd".repeat(32), used: false });
    const other = Wallet.createRandom().address;
    r.stub.signUp(other, "other");
    r.stub.st.commits.slice(0, -1).forEach((c) => (c.used = true));
    r.stub.playerSend(other, "rhRocketLaunch", [hexlify(randomBytes(32))]);
    const foreign = String(r.stub.st.lastFlight);
    delete r.keeper.state().seeds[r.keeper.state().flights[mine].hash]; // and this keeper lost the seed of its own: no reveal possible
    await r.indexer.tick();
    r.stub.timeTravel(200); // 186 s past second 0: overdue
    await r.keeper.tick();
    assert.equal(r.keeper.status().paused, true, "launches are paused while a reveal is overdue");
    assert.throws(() => r.stub.playerSend(r.player, "rhRocketLaunch", [hexlify(randomBytes(32))]), /OperatorBehind|execution reverted/);
    r.stub.timeTravel(3600); // past both deadlines
    await r.keeper.due(mine);
    assert.equal(r.stub.st.flights.get(mine).byClaim, true, "the keeper's own flight was claimed");
    await r.keeper.tick();
    assert.equal(r.stub.st.flights.get(foreign).byClaim, true, "and the one it had no seed for, which held up every launch");
    assert.equal(named(r.stub, "rhRocketClaim").length, 2);
    await r.keeper.tick();
    assert.equal(r.keeper.status().paused, false, "the gate is open again");
  } finally {
    await r.close();
  }
});
