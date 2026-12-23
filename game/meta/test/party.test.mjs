// AirDrop Parties over the world socket (game/meta/party.mjs, world.mjs): a running party's drops fall evenly
// over its time onto walked spots (or the Launchpad plaza), everyone sees them, the first Send ID whose kept move
// reaches one catches it (never a guest, the host, a warp's landing, a read-only Send ID, or past the per-player
// share), the catches reach the chain in batches and survive a restart, a drop the chain skips goes back on the
// ground, the price pair is kept observed, a finished party is closed, and GET /api/rh/meta/party shows it all.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "../world.mjs";
import { createParties, partyRoute, plazaOf, FALL, HOVER, SKY_UP, REACH, OBSERVE_EVERY } from "../party.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { TRAVEL } from "../travel.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

const STEP = 1000 / 15;
const E18 = 10n ** 18n;
const ZERO = "0x0000000000000000000000000000000000000000";

/**
 * A stub of the diamond's party module, enough for the server: open parties, the taken bits, the per-player cap,
 * the host and read-only skips, events in receipts, the price pair's observation clock and wallets.
 */
function stubChain(clock, { readOnly = [] } = {}) {
  const parties = new Map();
  const sends = [];
  const receipts = new Map();
  const wallets = new Map();
  let pairNext = 0;
  const nowS = () => Math.floor(clock() / 1000);
  const view = (pt) => ({ ...pt, closesAt: BigInt(pt.endsAt + 900), running: true });
  const c = {
    deployedOk: true,
    sends,
    parties,
    has: () => true,
    deployed: async () => c.deployedOk,
    now: async () => nowS(),
    async view(fn, args = []) {
      if (!c.deployedOk) throw Object.assign(new Error("FunctionNotFound"), { status: 503 });
      if (fn === "partyOpen") return [...parties.values()].filter((p) => p.state === 1).map(view);
      if (fn === "partyConfig") return { pricePair: "0x00000000000000000000000000000000000000aa", minDrops: 5, maxDrops: 500, minDuration: 300, maxDuration: 7200, grace: 900, maxLead: 86400, minDrop: E18, redeemFloor: 37n * 10n ** 14n, maxPriceAge: 10800 };
      if (fn === "partyTaken") {
        const p = parties.get(Number(args[0]));
        if (!p) return [];
        let w = 0n;
        for (const i of p.taken.keys()) w |= 1n << BigInt(i);
        return [w];
      }
      if (fn === "partyTotals") return [0n, [...wallets.values()].reduce((s, v) => s + v, 0n), 0n, 0n, 0n];
      if (fn === "rhPairInfo") return { nextObserveAt: BigInt(pairNext) };
      if (fn === "partyWalletOf") {
        const amount = wallets.get(Number(args[0])) ?? 0n;
        return { amount, valueWeth: amount / 10n ** 8n, floorWeth: 37n * 10n ** 14n, priced: true, priceReason: 0, canRedeem: amount / 10n ** 8n >= 37n * 10n ** 14n, priceAt: BigInt(nowS()) };
      }
      if (fn === "partyPrice") return { ok: true, reason: 0, price: 1n, at: BigInt(nowS()), poolValue: 20n * E18 };
      if (fn === "partyHostedBy") return [...parties.values()].find((p) => p.state === 1 && p.host === Number(args[0]))?.id ?? 0;
      if (fn === "partyCanHost") return [true, 0];
      throw new Error(`stub has no view ${fn}`);
    },
    async send(fn, args) {
      const hash = `0x${(sends.length + 1).toString(16).padStart(64, "0")}`;
      sends.push({ fn, args, hash });
      const logs = [];
      if (fn === "partyCollect") {
        const p = parties.get(Number(args[0]));
        if (!p || nowS() >= p.endsAt + 900) throw Object.assign(new Error("refused (partyCollect): PartyNotRunning"), { refusal: { name: "PartyNotRunning" } });
        args[1].forEach((account, k) => {
          const drop = args[2][k];
          let reason = 0;
          if (p.taken.has(drop)) reason = 1;
          else if (account === p.host) reason = 3;
          else if (readOnly.includes(account)) reason = 5;
          else if ((p.by.get(account) ?? 0) >= p.perPlayer) reason = 2;
          if (reason) return logs.push({ ev: { name: "PartyCollectSkipped", args: { id: BigInt(p.id), account: BigInt(account), drop: BigInt(drop), reason: BigInt(reason) } } });
          p.taken.set(drop, account);
          p.by.set(account, (p.by.get(account) ?? 0) + 1);
          wallets.set(account, (wallets.get(account) ?? 0n) + p.dropAmount);
          logs.push({ ev: { name: "PartyCollected", args: { id: BigInt(p.id), account: BigInt(account), drop: BigInt(drop), amount: p.dropAmount } } });
        });
      }
      if (fn === "rhObserveMany") pairNext = nowS() + OBSERVE_EVERY;
      if (fn === "partyClose") parties.get(Number(args[0])).state = 3;
      receipts.set(hash, { status: "0x1", logs });
      return hash;
    },
    receipt: async (hash) => receipts.get(hash),
    eventsOf: (r) => r.logs,
    /** A party of `drops` drops of 100,000 SEND, `minutes` long, starting `inS` seconds from now. */
    start({ id = parties.size + 1, host = 9, drops = 10, perPlayer = 3, minutes = 10, inS = 0 } = {}) {
      const startsAt = nowS() + inS;
      parties.set(id, { id, host, community: 0, funder: ZERO, total: BigInt(drops) * 100_000n * E18, dropAmount: 100_000n * E18, drops, taken: new Map(), by: new Map(), perPlayer, startsAt, endsAt: startsAt + minutes * 60, state: 1, refunded: 0n });
      return id;
    },
  };
  return c;
}

/** A seeded generator (mulberry32), so drops get spots of their own and every run is the same. */
function seeded(n = 7) {
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let x = Math.imul(n ^ (n >>> 15), 1 | n);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function setup({ readOnly = [], random = seeded() } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const chain = stubChain(clock, { readOnly });
  const party = createParties({ db: s.db, chain, clock, random, plaza: { c: [0, 0, -36.5], r: 6.5 } });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts({ readOnly }), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, party });
  /** Joins and says hello at `p`. As someone who walked there (travel.mjs: settled) unless `arrived` (a hello's landing, just now). */
  async function join(account, p = [0, 0, -36.5], region = "town", { arrived = false } = {}) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    if (!arrived && pl.travel) Object.assign(pl.travel, { at: -Infinity, m: Infinity, leaps: [] });
    return { ws, pl, at: [...p] };
  }
  /** Moves `who` to `to` in legal steps (≤ `speed` m/s), one every 1/15 s, with anim `a`. */
  function go(who, to, { speed = 6, a = 1 } = {}) {
    const step = (speed * STEP) / 1000;
    for (let i = 0; i < 5000; i++) {
      const d = Math.hypot(to[0] - who.at[0], to[1] - who.at[1], to[2] - who.at[2]);
      if (d < 1e-6) break;
      const k = Math.min(1, step / d);
      who.at = who.at.map((v, j) => Math.round((v + (to[j] - v) * k) * 100) / 100);
      clock.advance(STEP);
      who.ws.msg({ t: "mv", p: who.at, ry: 0, a });
    }
  }
  /** `who` stays where it is (as a hovering flyer does) for `ms`, still sending moves. */
  function hold(who, ms, a = 7) {
    for (let t = 0; t < ms; t += STEP) {
      t_advance(STEP);
      who.ws.msg({ t: "mv", p: who.at, ry: 0, a });
    }
  }
  const t_advance = (ms) => (clock.advance(ms), party.tick());
  /** Lets `ms` pass in the world's ticks (drops appear and land). */
  function wait(ms) {
    for (let t = 0; t < ms; t += 250) {
      clock.advance(250);
      party.tick();
    }
  }
  return { clock, s, chain, party, world, join, go, hold, wait, done: () => (world.stop(), s.close()) };
}

/** Where a drop is now (its centre), from the wire. */
const at = (d, fall = FALL) => [d.p[0], Math.max(d.g + HOVER, d.p[1] - (fall * d.age) / 1000), d.p[2]];

test("party: the plaza is the Launchpad's, short of its warp rings", () => {
  const p = plazaOf({ scale: 0.1, regions: { town: { origin: [3580, 1395], offset: [0, 0] } }, launchpad: { region: "town", at: [3580, 1030], radius: 11 } });
  assert.deepEqual(p.c, [0, 0, -36.5]);
  assert.equal(p.r, 6.5);
});

test("party: a running party's drops fall evenly over its time, for everyone to see", async () => {
  const t = setup();
  try {
    const guest = await t.join(0);
    const a = await t.join(1);
    await t.party.slow(); // the server was already running
    t.chain.start({ drops: 10, minutes: 10 }); // one every 60 s
    await t.party.slow();
    assert.match(a.ws.last("partyNews").text, /AirDrop Party: 10 drops/);
    assert.equal(a.ws.last("parties").parties.length, 1);
    t.wait(1000);
    assert.equal(guest.ws.of("drop").length, 1, "a guest sees the drops too");
    t.wait(58_000);
    assert.equal(a.ws.of("drop").length, 1, "the next one only after its share of the time");
    t.wait(2000);
    assert.equal(a.ws.of("drop").length, 2);
    const d = a.ws.of("drop")[0].d;
    assert.equal(d.p[1] - d.g, SKY_UP, "it appears high over its landing spot");
    // nobody walked yet: the plaza, inside its 6.5 m
    assert.ok(Math.hypot(d.p[0], d.p[2] + 36.5) <= 6.5 + 1e-9);
    // a newcomer hears every drop in the world, with its age
    const late = await t.join(3);
    const hello = late.ws.last("drops");
    assert.equal(hello.drops.length, 2);
    assert.equal(hello.fall, FALL);
    assert.ok(hello.drops[0].age >= 60_000);
  } finally {
    t.done();
  }
});

test("party: drops land where players walked", async () => {
  const t = setup({ random: () => 0.1 }); // 0.1 < 0.75: a walked spot
  try {
    const a = await t.join(1, [40, 0, 40]);
    t.go(a, [44, 0, 40], { a: 1 }); // walking on the ground leaves spots
    assert.ok(t.party._spots.length > 0);
    assert.ok(t.party._spots.every((s) => s.p[0] >= 40 && s.p[0] <= 44 && s.p[1] === 0));
    t.chain.start({ drops: 5 });
    await t.party.slow();
    t.wait(500);
    const d = a.ws.last("drop").d;
    assert.ok(Math.abs(d.p[0] - 42) <= 3.5 && Math.abs(d.p[2] - 40) <= 1.3, `near the walked spots: ${d.p}`);
    assert.equal(d.g, 0);
    // flying leaves no spots
    const n = t.party._spots.length;
    t.go(a, [44, 10, 40], { a: 6 });
    assert.equal(t.party._spots.length, n);
  } finally {
    t.done();
  }
});

test("party: the first Send ID to reach a drop catches it, in the air or on the ground", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    const b = await t.join(2, [0, 0, -36.5]);
    t.chain.start({ drops: 10, minutes: 10 });
    await t.party.slow();
    t.wait(250);
    const d0 = a.ws.last("drop").d;
    // in the air: fly up under it (10 m below where it appeared) and let it fall onto you
    t.go(a, [d0.p[0], d0.p[1] - 10, d0.p[2]], { speed: 20, a: 6 });
    assert.equal(a.ws.of("caught").length, 0, "not yet: it is still above");
    t.hold(a, 6000);
    assert.equal(a.ws.of("caught").length, 1, "caught in the air");
    const gone = b.ws.last("dropGone");
    assert.deepEqual([gone.party, gone.i, gone.why, gone.by], [1, d0.i, "caught", a.pl.id]);
    assert.equal(t.party._live.size, 0);
    // on the ground: the next one, after it lands
    t.wait(60_000);
    const d1 = b.ws.last("drop").d;
    t.wait(((SKY_UP - HOVER) / FALL) * 1000 + 500);
    t.go(b, [d1.p[0] + 1, d1.g, d1.p[2]], { speed: 6 });
    assert.equal(b.ws.of("caught").length, 1);
    assert.equal(b.ws.last("caught").amount, (100_000n * E18).toString());
  } finally {
    t.done();
  }
});

test("party: a near miss, a guest, the host, a read-only Send ID and a warp never catch", async () => {
  const t = setup({ readOnly: [4] });
  try {
    t.chain.start({ host: 9, drops: 10 });
    await t.party.slow();
    t.wait(30_000); // the first one has landed
    const d = [...t.party._live.values()][0];
    const g = [d.p[0], d.g, d.p[2]];
    const step = (who, dx) => t.go(who, [who.at[0] + dx, who.at[1], who.at[2]]);
    // just out of reach: a step beside it
    const a = await t.join(1, [g[0] + REACH + 0.6, 0, g[2]]);
    step(a, 0.05);
    // a guest, the host and a read-only Send ID stepping right over it
    for (const who of [await t.join(0, g), await t.join(9, g), await t.join(4, g)]) {
      who.ws.msg({ t: "mv", p: [g[0] + 0.1, g[1], g[2]], ry: 0, a: 1 });
      step(who, 0.2);
    }
    assert.equal(t.party._live.size, 1, "still there");
    // a warp's landing on top of it does not catch it either
    a.ws.msg({ t: "region", region: "town" });
    t.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: g, ry: 0, a: 0 });
    a.at = [...g];
    assert.equal(t.party._live.size, 1);
    // nor does its next step (it used to); walking off and back, ten metres and three seconds on, does
    step(a, 0.5);
    assert.equal(t.party._live.size, 1, "a warp, then one step: nothing");
    step(a, 7);
    t.wait(3000);
    step(a, -7.3);
    assert.equal(t.party._live.size, 0);
    assert.equal(a.ws.of("caught").length, 1);
  } finally {
    t.done();
  }
});

test("party: a Send ID catches at most the host's per-player share", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 6, perPlayer: 2, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000); // all six have fallen and landed
    assert.equal(t.party._live.size, 6);
    for (const d of [...t.party._live.values()]) t.go(a, [d.p[0], d.g, d.p[2]]);
    assert.equal(a.ws.of("caught").length, 2);
    assert.equal(a.ws.last("caught").mine, 2);
    assert.equal(t.party._live.size, 4, "the rest wait for others");
  } finally {
    t.done();
  }
});

test("party: catches reach the chain in batches, and the chain's skips put the drop back", async () => {
  const t = setup({ readOnly: [] });
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 6, perPlayer: 2, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    for (const d of [...t.party._live.values()]) t.go(a, [d.p[0], d.g, d.p[2]]);
    assert.equal(a.ws.of("caught").length, 2);
    // someone else's catch of one of them reached the chain first (a second server, a stale read)
    const second = a.ws.of("caught")[1].i;
    t.chain.parties.get(1).taken.set(second, 7);
    await t.party.slow();
    const collect = t.chain.sends.filter((x) => x.fn === "partyCollect");
    assert.equal(collect.length, 1);
    assert.deepEqual(collect[0].args[1], [1, 1]);
    assert.equal(a.ws.of("credited").length, 1);
    assert.equal(a.ws.last("slipped").why, "taken");
    // nothing left to send
    await t.party.slow();
    assert.equal(t.chain.sends.filter((x) => x.fn === "partyCollect").length, 1);
    const w = await t.party.walletOf(1);
    assert.equal(w.amount, (100_000n * E18).toString());
    assert.equal(w.pending, "0");
  } finally {
    t.done();
  }
});

test("party: a skip for the Send ID's own reasons puts the drop back for someone else", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 6, perPlayer: 1, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    const d = [...t.party._live.values()][0];
    t.go(a, [d.p[0], d.g, d.p[2]]);
    // the chain already counts one for Send ID 1 (caught through another server)
    t.chain.parties.get(1).by.set(1, 1);
    const before = t.party._live.size;
    await t.party.slow();
    assert.equal(a.ws.last("slipped").why, "cap");
    assert.equal(t.party._live.size, before + 1, "back on the ground");
  } finally {
    t.done();
  }
});

test("party: catches survive a restart, and a sent one the chain has is not sent again", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 6, perPlayer: 2, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    for (const d of [...t.party._live.values()]) t.go(a, [d.p[0], d.g, d.p[2]]);
    const ds = a.ws.of("caught");
    assert.equal(ds.length, 2);
    // the server died after sending the first (credited on the chain) and before the second went out
    t.s.db.prepare("UPDATE party_catches SET state = 3 WHERE drop_ix = ?").run(ds[0].i);
    t.chain.parties.get(1).taken.set(ds[0].i, 1);
    const again = createParties({ db: t.s.db, chain: t.chain, clock: t.clock });
    const heard = [];
    again.attach({ all: (m) => heard.push(m), toAccount: () => {} });
    await again.slow();
    const collect = t.chain.sends.filter((x) => x.fn === "partyCollect");
    assert.equal(collect.length, 1);
    assert.deepEqual(collect[0].args[2], [ds[1].i], "only the one the chain lacked");
    assert.equal(heard.filter((m) => m.t === "partyNews").length, 0, "a restart finds the party open: no second announcement");
    assert.equal(heard.filter((m) => m.t === "parties").length, 1);
    const rows = t.s.db.prepare("SELECT state FROM party_catches ORDER BY at").all().map((r) => r.state);
    assert.deepEqual(rows, [1, 1]);
    // and the new process knows both are taken: they never fall again
    assert.ok(again._parties.get(1).gone.has(ds[0].i) && again._parties.get(1).gone.has(ds[1].i));
  } finally {
    t.done();
  }
});

test("party: catches that reach the chain after the grace are refused, and the catcher is told", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    const d = [...t.party._live.values()][0];
    t.go(a, [d.p[0], d.g, d.p[2]]);
    t.clock.advance(20 * 60_000); // the server was stuck past the grace
    await t.party.flush();
    assert.equal(a.ws.last("slipped").why, "late");
    assert.equal(t.s.db.prepare("SELECT state FROM party_catches").get().state, 2);
  } finally {
    t.done();
  }
});

test("party: the price pair is kept observed while it matters, and a finished party is closed", async () => {
  const t = setup();
  try {
    await t.party.slow();
    assert.equal(t.chain.sends.filter((x) => x.fn === "rhObserveMany").length, 0, "nothing waits on a price");
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    assert.equal(t.chain.sends.filter((x) => x.fn === "rhObserveMany").length, 1);
    t.clock.advance(5 * 60_000);
    await t.party.slow();
    assert.equal(t.chain.sends.filter((x) => x.fn === "rhObserveMany").length, 1, "15 minutes apart");
    t.clock.advance(11 * 60_000);
    await t.party.slow();
    assert.equal(t.chain.sends.filter((x) => x.fn === "rhObserveMany").length, 2);
    // past the grace (5 min + 15 min): closed, so the host's leftovers go back
    t.clock.advance(5 * 60_000);
    await t.party.slow();
    assert.deepEqual(t.chain.sends.filter((x) => x.fn === "partyClose").map((x) => x.args[0]), [1]);
  } finally {
    t.done();
  }
});

test("party: a world whose diamond has no party module stays quiet", async () => {
  const t = setup();
  try {
    t.chain.deployedOk = false;
    const a = await t.join(1);
    await t.party.slow();
    t.wait(5000);
    assert.equal(t.chain.sends.length, 0);
    assert.deepEqual(a.ws.last("parties").parties, []);
    const res = fakeRes();
    await partyRoute(half(t), { method: "GET" }, res, new URL("http://x/api/rh/meta/party"), { account: 1 });
    assert.equal(res.body.ready, false);
  } finally {
    t.done();
  }
});

test("party: GET /api/rh/meta/party shows the parties and a Send ID's wallet with what is on its way", async () => {
  const t = setup();
  try {
    const a = await t.join(1, [0, 0, -36.5]);
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    const d = [...t.party._live.values()][0];
    t.go(a, [d.p[0], d.g, d.p[2]]);
    const res = fakeRes();
    await partyRoute(half(t), { method: "GET" }, res, new URL("http://x/api/rh/meta/party"), { account: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.ready, true);
    assert.equal(res.body.parties.length, 1);
    assert.equal(res.body.parties[0].hostName, "Send ID #9");
    assert.equal(res.body.config.redeemFloor, (37n * 10n ** 14n).toString());
    assert.equal(res.body.usdPerEth, 2700);
    assert.equal(res.body.me.wallet.pending, (100_000n * E18).toString(), "caught, not yet on the chain");
    assert.equal(res.body.me.wallet.amount, "0");
    const guest = fakeRes();
    await partyRoute(half(t), { method: "GET" }, guest, new URL("http://x/api/rh/meta/party"), { account: 0 });
    assert.equal(guest.body.me, undefined);
  } finally {
    t.done();
  }
});

function half(t) {
  return { party: t.party, rhNet: { chain: t.chain }, limit: rateLimiter(t.clock) };
}
function fakeRes() {
  const res = {
    status: 0,
    body: null,
    headersSent: false,
    writeHead(s) {
      res.status = s;
      return res;
    },
    setHeader() {},
    end(text) {
      res.body = JSON.parse(text);
      res.headersSent = true;
    },
  };
  return res;
}

test("party: standing still where a drop lands catches it, as walking over a shard does", async () => {
  const t = setup({ random: () => 0.1 }); // a walked spot, a step from where the player stood
  try {
    const a = await t.join(1, [10, 0, 10]);
    t.go(a, [10.5, 0, 10], { a: 1 }); // one step: now the server knows where they stand
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    t.wait(500);
    const d = a.ws.last("drop").d;
    assert.ok(Math.hypot(d.p[0] - 10.5, d.p[2] - 10) < 1.5, "it falls onto them");
    assert.equal(a.ws.of("caught").length, 0, "not while it is still high up");
    t.wait(30_000); // no move at all: it comes down into reach
    assert.equal(a.ws.of("caught").length, 1);
    assert.equal(a.ws.last("dropGone").by, a.pl.id);
    assert.ok(Array.isArray(a.ws.last("caught").p), "the catcher hears where it was (for the pick-up's sparkle)");
  } finally {
    t.done();
  }
});

test("party: a warp's landing on a drop waits for a real step, standing still or not", async () => {
  const t = setup();
  try {
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    t.wait(30_000);
    const d = [...t.party._live.values()][0];
    const g = [d.p[0], d.g, d.p[2]];
    const a = await t.join(1, [g[0] + 30, 0, g[2]]);
    t.go(a, [g[0] + 29, 0, g[2]]);
    a.ws.msg({ t: "region", region: "town" });
    t.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: g, ry: 0, a: 0 });
    a.at = [...g];
    t.wait(3000);
    assert.equal(a.ws.of("caught").length, 0, "a teleport onto it doesn't catch it");
    // one step used to lift that: now nothing is caught until ten metres of kept moves since the landing
    t.go(a, [g[0] + 0.3, 0, g[2]]);
    t.wait(1000);
    assert.equal(a.ws.of("caught").length, 0, "warp, then one step: nothing");
    for (let i = 0; i < 4; i++) t.go(a, [g[0] + (i % 2 ? 0.3 : 1.3), 0, g[2]]); // (a wiggle on the spot: 4 m, still short)
    t.wait(1000);
    assert.equal(a.ws.of("caught").length, 0, "nor from a wiggle on the spot");
    t.go(a, [g[0] + 8, 0, g[2]]);
    t.go(a, [g[0] + 0.3, 0, g[2]]);
    assert.equal(a.ws.of("caught").length, 1, "walked away and back (ten metres and more, three seconds on): caught");
  } finally {
    t.done();
  }
});

test("party: a Send ID's hello says how many of each party's drops it has caught", async () => {
  const t = setup();
  try {
    t.chain.start({ drops: 6, perPlayer: 2, minutes: 5 });
    await t.party.slow();
    t.wait(5 * 60_000 + 30_000);
    const a = await t.join(1, [0, 0, -36.5]);
    for (const d of [...t.party._live.values()]) t.go(a, [d.p[0], d.g, d.p[2]]);
    assert.equal(a.ws.of("caught").length, 2);
    a.ws.close();
    const again = await t.join(1, [0, 0, -36.5]);
    assert.deepEqual(again.ws.last("parties").mine, { 1: 2 });
    const guest = await t.join(0, [0, 0, -36.5]);
    assert.equal(guest.ws.last("parties").mine, undefined);
  } finally {
    t.done();
  }
});

test("party: a hello's landing catches nothing until the player has travelled; a page put back where it was is as settled as it left; many warps in a minute wait longer", async () => {
  const t = setup();
  try {
    t.chain.start({ drops: 5, minutes: 5 });
    await t.party.slow();
    t.wait(150_000); // (two drops down, at least)
    const d = [...t.party._live.values()][0];
    const g = [d.p[0], d.g, d.p[2]];
    // a new socket says hello right on a drop: nothing, moving a step or standing
    const a = await t.join(1, g, "town", { arrived: true });
    t.go(a, [g[0] + 0.4, 0, g[2]]);
    t.wait(4000);
    assert.equal(a.ws.of("caught").length, 0, "a hello on a drop, one step, a wait: nothing");
    // b walks up to another drop's spot, short of it, and reloads: the page says hello at the pad, then is put back
    const d2 = [...t.party._live.values()][1];
    const g2 = [d2.p[0] + 6, d2.g, d2.p[2]];
    const b = await t.join(2, [g2[0] + 20, 0, g2[2]]);
    t.go(b, g2);
    assert.equal(b.ws.of("caught").length, 0);
    b.ws.close(1001, "");
    const b2 = await t.join(2, [0, 0, 0], "town", { arrived: true });
    b2.ws.msg({ t: "region", region: "town" });
    t.clock.advance(STEP);
    b2.ws.msg({ t: "mv", p: g2, ry: 0, a: 0 });
    b2.at = [...g2];
    t.go(b2, [d2.p[0] + 0.3, d2.g, d2.p[2]]); // six metres on from where it was: no ten to walk again
    assert.equal(b2.ws.of("caught").length, 1, "back where the server last saw it, as settled as it left");
    // c warps four times in a minute (more than three): the fourth landing waits twenty seconds, not three
    const c = await t.join(3, [300, 0, 300]);
    for (let i = 0; i < 4; i++) {
      t.clock.advance(2500);
      c.ws.msg({ t: "region", region: "town" });
      t.clock.advance(STEP);
      c.at = [300 + i, 0, 300];
      c.ws.msg({ t: "mv", p: c.at, ry: 0, a: 0 });
    }
    t.go(c, [320, 0, 300]);
    t.clock.advance(4000);
    assert.equal(t.world.whereIs(3).settled, false, "twenty metres and four seconds on, after a fourth warp: not yet");
    t.clock.advance(17_000);
    assert.equal(t.world.whereIs(3).settled, true);
    assert.deepEqual(TRAVEL, { ms: 3000, m: 10, leaps: 3, windowMs: 60_000, manyMs: 20_000, backM: 3 });
  } finally {
    t.done();
  }
});
