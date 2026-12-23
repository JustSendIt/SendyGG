/**
 * The relay: only relayable selectors, a refusal is decoded and never broadcast,
 * the operator signs, and the per-account limits.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, hexlify, randomBytes } from "ethers";
import { RELAY_DAY_MAX, RELAY_GAS_CAP } from "../glue.mjs";
import { NUDGE_ACCOUNT_DAY_MAX, OPERATOR_FLOOR, RELAY_GLOBAL_DAY_MAX, SETTLE_FLOOR } from "../purse.mjs";
import { harness } from "./harness.mjs";

const MIN = 60_000;
const post = (h) => h.stub.postData({ hash: hexlify(randomBytes(32)), bytes: 5 });

async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client();
  await h.walletSignIn(c, w);
  return { w, c, account };
}

test("relay: signed by the operator as rhRelay(account, call), the account is the actor", async () => {
  const h = await harness();
  try {
    const a = await member(h, "amy");
    const r = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.fn, "rhSocialPost");
    const sent = h.stub.st.broadcast.at(-1);
    assert.equal(sent.hash, r.body.hash);
    assert.equal(sent.from.toLowerCase(), h.stub.operator.toLowerCase());
    const outer = h.stub.iface.parseTransaction({ data: sent.data });
    assert.equal(outer.name, "rhRelay");
    assert.equal(Number(outer.args[0]), a.account);
    assert.equal(h.stub.st.posts.at(-1).author, a.account);
    // no session, or a wallet without an account: nothing to relay for
    assert.equal((await h.client().post("/api/rh/relay", { data: post(h) })).status, 401);
    const s = h.client();
    await h.walletSignIn(s, Wallet.createRandom());
    assert.equal((await s.post("/api/rh/relay", { data: post(h) })).status, 403);
    assert.equal((await a.c.post("/api/rh/relay", { data: "0x1234" })).status, 400);
  } finally {
    await h.close();
  }
});

test("relay: a selector the chain does not list as relayable is refused, and nothing is estimated or sent", async () => {
  const h = await harness();
  try {
    const a = await member(h, "bea");
    const before = { sent: h.stub.st.broadcast.length, est: h.stub.st.estimates };
    const r = await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhDeposit", [5n]) });
    assert.equal(r.status, 403);
    assert.equal(r.body.relayable, false);
    assert.match(r.body.error, /rhDeposit is not relayable/);
    assert.equal(h.stub.st.broadcast.length, before.sent);
    assert.equal(h.stub.st.estimates, before.est, "not even a preflight");
    // the list is read from the chain: the owner marks it, the server follows (within its cache)
    h.stub.st.relayable.add(h.stub.sel("rhDeposit"));
    h.advance(61_000);
    assert.equal((await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhDeposit", [5n]) })).status, 200);
  } finally {
    await h.close();
  }
});

test("relay: a refusal comes back decoded and is never broadcast", async () => {
  const h = await harness();
  try {
    const a = await member(h, "cy");
    const until = h.stub.now() + 3600;
    h.stub.st.readOnly.set(a.account, until);
    const before = h.stub.st.broadcast.length;
    const r = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(r.status, 422);
    assert.equal(r.body.preflight, true);
    assert.equal(r.body.refusal.name, "RhReadOnly");
    assert.equal(r.body.refusal.args.account, String(a.account));
    assert.equal(r.body.refusal.args.until, String(until));
    assert.match(r.body.error, /RhReadOnly\(account \d+, until \d+\)/);
    assert.equal(h.stub.st.broadcast.length, before, "nothing reached the chain");
  } finally {
    await h.close();
  }
});

test("relay: the site's per-account buckets, and a daily cap so no account drains the operator", async () => {
  const h = await harness();
  // the test moves the clock 20 minutes: within an hour of midnight UTC that crossed into a new day, whose daily
  // cap rightly starts again (a flake at 23:41 UTC), so start at midday instead
  const into = h.clock() % (24 * 60 * MIN);
  if (into > 23 * 60 * MIN) h.advance(24 * 60 * MIN - into + 12 * 60 * MIN);
  try {
    const a = await member(h, "dee");
    const b = await member(h, "eli");
    for (let i = 0; i < 12; i++) assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200);
    const over = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(over.status, 429, "12 posts per 10 minutes (W2)");
    assert.equal(over.body.bucket, "post");
    assert.equal((await b.c.post("/api/rh/relay", { data: post(h) })).status, 200, "per account: another account is not held up");
    assert.equal((await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialReact", [1n, false]) })).status, 200, "reactions have their own bucket");
    h.advance(10 * MIN);
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200, "the window passed");
    // the daily cap: RELAY_DAY_MAX relays per UTC day, whatever the buckets say
    h.n.db.prepare("UPDATE relay_usage SET count = ? WHERE account = ?").run(RELAY_DAY_MAX, a.account);
    h.advance(10 * MIN);
    const day = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(day.status, 429);
    assert.equal(day.body.daily, true);
    assert.equal(h.n.relay.usage(b.account).count, 1);
  } finally {
    await h.close();
  }
});

test("relay: the Rocket Riders board toggle is relayed with the insert hint walked to the end", async () => {
  const h = await harness();
  try {
    const a = await member(h, "kit");
    h.stub.st.commits.push({ hash: "0x" + "ab".repeat(32), used: false });
    assert.equal((await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhRocketLaunch", [hexlify(randomBytes(32))]) })).status, 200, "a relayed launch");
    const r = await a.c.post("/api/rh/rocket/board", { on: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.fn, "rhRocketBoard");
    assert.deepEqual(h.stub.st.board.at(-1), { account: a.account, on: true, hint: 9n });
    // the board moved since: the next toggle walks a fresh hint
    h.stub.st.boardHint = 11n;
    assert.equal((await a.c.post("/api/rh/rocket/board", { on: true })).status, 200);
    assert.equal(h.stub.st.board.at(-1).hint, 11n);
  } finally {
    await h.close();
  }
});

// --- the security review (2026-10-28) -----------------------------------------------------------------

test("relay: today's cap is reserved before anything is awaited: with one relay left, 30 at once send exactly one (review F3)", async () => {
  const h = await harness();
  try {
    const a = await member(h, "racer");
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200);
    h.n.db.prepare("UPDATE relay_usage SET count = ? WHERE account = ?").run(RELAY_DAY_MAX - 1, a.account);
    const react = h.stub.iface.encodeFunctionData("rhSocialReact", [1n, true]);
    // a real chain answers eth_estimateGas over the network: 20 ms of latency there
    const orig = h.stub.adapter.rpc;
    h.stub.adapter.rpc = async (m, p) => (m === "eth_estimateGas" && (await new Promise((r) => setTimeout(r, 20))), orig(m, p));
    const before = h.stub.st.broadcast.length;
    const rs = await Promise.all(Array.from({ length: 30 }, () => a.c.post("/api/rh/relay", { data: react })));
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
    assert.equal(rs.filter((r) => r.status === 429 && r.body.daily).length, 29);
    assert.equal(h.stub.st.broadcast.length - before, 1, "one transaction reached the chain");
    assert.equal(h.n.relay.usage(a.account).count, RELAY_DAY_MAX);
  } finally {
    await h.close();
  }
});

test("relay: a refusal gives its reservation back; the gas cap; the global daily budget; the operator's floor", async () => {
  const h = await harness();
  try {
    const a = await member(h, "gus");
    const b = await member(h, "hal");
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200);
    const used = h.n.relay.usage(a.account);
    assert.equal(used.count, 1);
    assert.equal(used.gas, "100000", "settled to the estimate, not the reserved cap");
    // a refusal (never broadcast) is not counted
    h.stub.st.readOnly.set(a.account, h.stub.now() + 600);
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 422);
    assert.deepEqual({ ...h.n.relay.usage(a.account) }, { count: 1, gas: "100000" });
    h.stub.st.readOnly.delete(a.account);
    // a call that needs more gas than a relay may use is refused, and not counted
    const orig = h.stub.adapter.rpc;
    h.stub.adapter.rpc = async (m, p) => (m === "eth_estimateGas" ? "0x" + (RELAY_GAS_CAP + 1n).toString(16) : orig(m, p));
    const big = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(big.status, 422);
    assert.ok(big.body.gasCap);
    h.stub.adapter.rpc = orig;
    assert.equal(h.n.relay.usage(a.account).count, 1);
    // every account together: the global budget
    const day = new Date(h.clock()).toISOString().slice(0, 10);
    h.n.db.prepare("UPDATE operator_usage SET count = ? WHERE what = 'relay' AND day = ?").run(RELAY_GLOBAL_DAY_MAX.local, day);
    const global = await b.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(global.status, 503);
    assert.equal(global.body.global, true);
    assert.equal(h.n.relay.usage(b.account).count, 0, "the account's reservation rolled back with it");
    h.n.db.prepare("UPDATE operator_usage SET count = 0 WHERE what = 'relay'").run();
    // under the operator's floor: relays stop (Rocket Run's reveals keep the rest)
    h.stub.st.balance = OPERATOR_FLOOR.local - 1n;
    h.advance(31_000);
    const sent = h.stub.st.broadcast.length;
    const low = await b.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(low.status, 503);
    assert.equal(h.stub.st.broadcast.length, sent);
  } finally {
    await h.close();
  }
});

test("relay: an account that turned relaying off is refused in words before anything is estimated; the chain's own refusal is worded too", async () => {
  const h = await harness();
  try {
    const a = await member(h, "optout");
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200, "on by default");
    // the player turns it off from their wallet (rhSetRelayOptIn(false)): the event reaches the relay at once
    h.stub.st.noRelay.add(a.account);
    h.stub.emitLog("RhRelayOptIn", [a.account, false]);
    await h.n.indexer.tick();
    const est = h.stub.st.estimates;
    const sent = h.stub.st.broadcast.length;
    const r = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(r.status, 403);
    assert.equal(r.body.relayOptIn, false);
    assert.equal(r.body.refusal.name, "RhRelayOptedOut");
    assert.match(r.body.error, /relayed moves turned off.*sign this move in your own wallet/);
    assert.equal(h.stub.st.estimates, est, "not even a preflight");
    assert.equal(h.stub.st.broadcast.length, sent);
    assert.equal(h.n.relay.usage(a.account).count, 1, "nothing counted");
    // on again
    h.stub.st.noRelay.delete(a.account);
    h.stub.emitLog("RhRelayOptIn", [a.account, true]);
    await h.n.indexer.tick();
    assert.equal((await a.c.post("/api/rh/relay", { data: post(h) })).status, 200);
    // turned off on-chain before the server heard of it: the chain refuses, in words
    h.stub.st.noRelay.add(a.account);
    const late = await a.c.post("/api/rh/relay", { data: post(h) });
    assert.equal(late.status, 422);
    assert.equal(late.body.refusal.name, "RhRelayOptedOut");
    assert.match(late.body.refusal.message, /relayed moves turned off/);
    assert.match(late.body.refusal.call, /^RhRelayOptedOut\(account \d+\)$/);
  } finally {
    await h.close();
  }
});

// Round 4 of the a00ccec check (the owner's decision (a) on T1/T7): the relay signs only calldata that is exactly the
// standard ABI encoding of a function the server's ABI has, so what it reads from it (the name rule) is what the chain
// runs: before, an rhSetHandle whose string's padding was dropped read as no name at all and went out unchecked.
test("relay (round 4, T1/T7): calldata that isn't the standard ABI encoding is refused before anything is estimated or sent; an rhSetHandle that doesn't decode never reaches the name rule as no name", async () => {
  const names = [];
  const h = await harness({
    extraAbi: ["function rhSetHandle(string handle)"],
    extra: (t) => (t.name === "rhSetHandle" ? [] : undefined),
    net: { handleGuard: async (handle) => (names.push(handle), String(handle).toLowerCase() === "bob" ? "@bob belongs to a SendRH.com account: sign in with SendRH.com to use it." : null) },
  });
  try {
    const a = await member(h, "cat");
    h.stub.st.relayable.add(h.stub.sel("rhSetHandle"));
    const before = { sent: h.stub.st.broadcast.length, est: h.stub.st.estimates };
    const data = post(h);
    let r = await a.c.post("/api/rh/relay", { data: data + "00" });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.nonCanonical, true);
    assert.match(r.body.error, /^rhSocialPost: its calldata isn't the standard ABI encoding of its arguments \(1 bytes after the arguments\)/);
    const bob = h.stub.iface.encodeFunctionData("rhSetHandle", ["bob"]);
    r = await a.c.post("/api/rh/relay", { data: bob.slice(0, -58) }); // the string's padding dropped
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.nonCanonical, true);
    assert.deepEqual(names, [], "the name rule never saw it as no name");
    assert.equal(h.stub.st.broadcast.length, before.sent, "nothing sent");
    assert.equal(h.stub.st.estimates, before.est, "not even a preflight");
    // the standard encodings: the post goes; the member's name is the name rule's; another name goes
    assert.equal((await a.c.post("/api/rh/relay", { data })).status, 200);
    r = await a.c.post("/api/rh/relay", { data: bob });
    assert.equal(r.status, 403);
    assert.equal(r.body.handleReserved, true);
    assert.equal((await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSetHandle", ["carol"]) })).status, 200);
    assert.deepEqual(names, ["bob", "carol"]);
  } finally {
    await h.close();
  }
});

// T5 of the a00ccec check (the owner's decision 4): POST /api/rh/nudge makes the operator send a transaction, so it is
// spent like a settle (purse.mjs NUDGE_FN): never under SETTLE_FLOOR, the reserve kept for Rocket Run's reveals. And
// each Send ID has a daily budget of blocks on request (NUDGE_ACCOUNT_DAY_MAX, bounded), besides one every 3 s.
test("nudge (round 4, T5): under SETTLE_FLOOR a player's nudge answers 503 and sends nothing; above it a nudge goes; a Send ID's blocks on request have a bounded daily budget", async () => {
  const h = await harness();
  try {
    const a = await member(h, "nia");
    const nudge = (c = a.c) => c.post("/api/rh/nudge", {});
    const sent = () => h.stub.st.broadcast.length;
    // between the floor and SETTLE_FLOOR: a nudge goes, as a settle does
    h.stub.st.balance = SETTLE_FLOOR.local + 1n;
    let n0 = sent();
    let r = await nudge();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ok, true);
    assert.equal(sent(), n0 + 1);
    // under SETTLE_FLOOR: what is left is the reveals'; nothing is sent, nothing counted
    h.stub.st.balance = SETTLE_FLOOR.local - 1n;
    h.advance(31_000);
    n0 = sent();
    r = await nudge();
    assert.equal(r.status, 503, JSON.stringify(r.body));
    assert.equal(r.body.floor, true);
    assert.match(r.body.error, /kept for Rocket Run's reveals/);
    assert.equal(sent(), n0, "nothing broadcast");
    assert.equal(h.n.purse.used(`nudge:${a.account}`).count, 1, "the refused one wasn't counted");
    // topped up: the Send ID's daily budget (one already went today)
    h.stub.st.balance = 10n ** 21n;
    h.advance(31_000);
    for (let i = 1; i < NUDGE_ACCOUNT_DAY_MAX; i++) {
      h.advance(3_100);
      assert.equal((await nudge()).status, 200, `nudge ${i + 1}`);
    }
    h.advance(3_100);
    n0 = sent();
    r = await nudge();
    assert.equal(r.status, 429, JSON.stringify(r.body));
    assert.equal(r.body.daily, true);
    assert.match(r.body.error, new RegExp(`today's ${NUDGE_ACCOUNT_DAY_MAX} blocks on request for your Send ID`));
    assert.equal(sent(), n0);
    const b = await member(h, "oto");
    h.advance(1_600); // one block on request every 1.5 s, whoever asks
    assert.equal((await nudge(b.c)).status, 200, "another Send ID still may");
    assert.deepEqual(h.n.purse.status().nudges, { count: NUDGE_ACCOUNT_DAY_MAX + 1, gas: "0", max: 5000, perAccount: NUDGE_ACCOUNT_DAY_MAX });
  } finally {
    await h.close();
  }
});

// U20 of the e099c46 check: the one block on request every 1.5 s (for everyone) went to a Send ID already over its daily
// budget, which then got its 429 with no block made: two capped Send IDs taking turns kept every honest player's block
// from being made, all day, at no cost. The budgets are checked first now, and the slot is taken only by a request that
// sends; one the floor stops doesn't take it either.
test("nudge (U20): a Send ID at its daily cap asking every 1.5 s never takes the one global slot: another Send ID's request in between gets its block", async () => {
  const h = await harness();
  try {
    h.stub.st.balance = 10n ** 21n;
    const [a, a2, b] = [await member(h, "uma"), await member(h, "uri"), await member(h, "ves")];
    const nudge = (m) => m.c.post("/api/rh/nudge", {});
    const sent = () => h.stub.st.broadcast.length;
    // A and A2 use up their day's blocks (one every 3 s each)
    for (const m of [a, a2]) {
      for (let i = 0; i < NUDGE_ACCOUNT_DAY_MAX; i++) {
        h.advance(3_100);
        assert.equal((await nudge(m)).status, 200, `${m.account}: nudge ${i + 1}`);
      }
    }
    // from here A and A2 take turns, one every 1.5 s (each every 3 s, inside its own limit), and B asks in between
    for (let round = 0; round < 6; round++) {
      h.advance(1_600);
      const capped = round % 2 ? a2 : a;
      const n0 = sent();
      const r = await nudge(capped);
      assert.equal(r.status, 429, JSON.stringify(r.body));
      assert.equal(r.body.daily, true, "refused for its daily budget");
      assert.equal(sent(), n0, "no block for a capped Send ID");
      const rb = await nudge(b); // the same 1.5 s window the capped request opened, before the fix
      assert.equal(rb.status, 200, `round ${round}: the honest player's block is made (${JSON.stringify(rb.body)})`);
      assert.equal(sent(), n0 + 1);
      h.advance(1_600); // B's own limit (one every 3 s)
    }
    // the floor stops a request: it doesn't take the slot either
    h.advance(3_100);
    const c = await member(h, "wim");
    h.stub.st.balance = SETTLE_FLOOR.local - 1n;
    h.n.purse.spent(); // the balance is read again
    assert.equal((await nudge(a)).status, 503);
    h.stub.st.balance = 10n ** 21n;
    h.n.purse.spent();
    assert.equal((await nudge(c)).status, 200, "the floor's refusal held no slot");
    // a request inside someone else's window is refused, and today's budgets give it back
    const before = h.n.purse.used(`nudge:${b.account}`).count;
    h.advance(3_100);
    assert.equal((await nudge(c)).status, 200);
    const r = await nudge(b);
    assert.equal(r.status, 429);
    assert.match(r.body.error, /a block is on its way/);
    assert.equal(h.n.purse.used(`nudge:${b.account}`).count, before, "not counted against B's day");
  } finally {
    await h.close();
  }
});

test("nudge (round 4, T5): the daily budgets read from the environment stay within their bounds", async () => {
  const keep = { a: process.env.SEND_RH_NUDGE_DAY_MAX, g: process.env.SEND_RH_NUDGE_GLOBAL_DAY_MAX };
  try {
    for (const [a, g, want] of [
      [undefined, undefined, [30, 500]],
      ["100000", "9999999", [500, 20000]],
      ["0", "-5", [1, 1]],
      ["many", "lots", [30, 500]],
      ["12", "800", [12, 800]],
    ]) {
      if (a === undefined) delete process.env.SEND_RH_NUDGE_DAY_MAX;
      else process.env.SEND_RH_NUDGE_DAY_MAX = a;
      if (g === undefined) delete process.env.SEND_RH_NUDGE_GLOBAL_DAY_MAX;
      else process.env.SEND_RH_NUDGE_GLOBAL_DAY_MAX = g;
      const m = await import(`../purse.mjs?bounds=${a}-${g}`);
      assert.deepEqual([m.NUDGE_ACCOUNT_DAY_MAX, m.NUDGE_GLOBAL_DAY_MAX.testnet], want, `${a} / ${g}`);
    }
  } finally {
    for (const [k, v] of [["SEND_RH_NUDGE_DAY_MAX", keep.a], ["SEND_RH_NUDGE_GLOBAL_DAY_MAX", keep.g]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

// H5 of round 7 (the live check's P1): the account's opt-in and the relay's buckets come before the name rule, so a relay
// refused anyway never costs a look-up of a new name; the name rule's asker is the Send ID, the practice visitor of the
// request and their network (sendrh-connect.mjs counts each one's new names a minute)
test("relay (round 7, H5): an opted-out account or a full bucket is refused before the name rule is asked; the asker carries the visitor and the network", async () => {
  const calls = [];
  const h = await harness({
    extraAbi: ["function rhSetHandle(string handle)"],
    extra: (t) => (t.name === "rhSetHandle" ? [] : undefined),
    net: {
      handleGuard: async (handle, ctx, opts) => (calls.push({ handle, ctx, opts }), String(handle).startsWith("taken") ? `@${handle} belongs to a SendRH.com account` : null),
      visitorOf: () => 42,
    },
  });
  try {
    const a = await member(h, "dee");
    h.stub.st.relayable.add(h.stub.sel("rhSetHandle"));
    const setHandle = (name) => a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSetHandle", [name]) });
    // turned off: refused in words, the name rule never asked
    h.stub.st.noRelay.add(a.account);
    h.stub.emitLog("RhRelayOptIn", [a.account, false]);
    await h.n.indexer.tick();
    const off = await setHandle("fresh1");
    assert.equal(off.status, 403);
    assert.equal(off.body.refusal?.name, "RhRelayOptedOut");
    assert.equal(calls.length, 0, "no look-up for a relay refused anyway");
    h.stub.st.noRelay.delete(a.account);
    h.stub.emitLog("RhRelayOptIn", [a.account, true]);
    await h.n.indexer.tick();
    // the asker: the Send ID, the practice visitor of the request, their network
    assert.equal((await setHandle("fine1")).status, 200);
    const asker = calls.at(-1).opts.asker;
    assert.equal(asker.account, a.account);
    assert.equal(asker.visitor, 42);
    assert.match(String(asker.ip), /.+/, "the request's network tag");
    // the profile bucket (20 an hour) counts every try, refused names included; past it, no look-up either
    for (let i = 1; i < 20; i++) assert.equal((await setHandle(`taken${i}`)).status, 403, `try ${i}`);
    const before = calls.length;
    const full = await setHandle("fresh2");
    assert.equal(full.status, 429, JSON.stringify(full.body));
    assert.equal(full.body.bucket, "profile");
    assert.equal(calls.length, before, "the bucket refused it before the name rule was asked");
  } finally {
    await h.close();
  }
});
