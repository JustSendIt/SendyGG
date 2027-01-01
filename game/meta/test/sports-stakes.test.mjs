// Send Sports' ready room and stakes (game/meta/sports.mjs; contracts/sports/STAKES.md): each member's Send ID and active
// Sendling in the room, a place kept while a page reloads, and the pot's whole life against a stand-in for the diamond:
// the host's pick, the operator's open, Ready only once the chain has your seat, the start, the result, refunds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOCKED_TEXT, SPORTS, STAKES, createSports, placeBlocked, placeOf, toWei } from "../sports.mjs";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

const E18 = 10n ** 18n;
const flush = () => new Promise((r) => setImmediate(r));
const settle = async () => {
  for (let i = 0; i < 8; i++) await flush();
};

/** The diamond's stakes module as the server sees it: pots, seats (a player's own stakesLock is `lock`), refusals. */
function fakeChain() {
  const C = { pots: new Map(), n: 0, sent: [], fail: new Set(), cfg: { maxSend: 10_000n * E18, maxEth: 5n * 10n ** 16n, maxSeats: 22 } };
  const pot = (id) => C.pots.get(Number(id));
  C.has = () => true;
  C.deployed = async () => true;
  C.view = async (fn, args = []) => {
    if (fn === "stakesOnThisChain") return true;
    if (fn === "stakesConfig") return C.cfg;
    if (fn === "stakesSeatOf") return BigInt(pot(args[0])?.seats.indexOf(Number(args[1])) + 1 || 0);
    throw new Error(`no view ${fn}`);
  };
  C.send = async (fn, args) => {
    C.sent.push([fn, ...args.map((x) => (typeof x === "bigint" ? String(x) : Array.isArray(x) ? [...x] : x))]);
    if (C.fail.has(fn)) throw Object.assign(new Error(`${fn} refused`), { refusal: { name: "Refused" } });
    const p = pot(args[0]);
    switch (fn) {
      case "stakesOpen":
        C.pots.set(++C.n, { state: "open", seats: [], terms: args.map(String) });
        return `0xopen${C.n}`;
      case "stakesStart":
        p.state = "started";
        break;
      case "stakesSettle":
        p.state = "settled";
        p.winners = args[1].map(Number);
        break;
      case "stakesRelease":
        p.seats = p.seats.filter((a) => a !== Number(args[1]));
        break;
      case "stakesCancel":
        if (p.state !== "open" && p.state !== "started") throw Object.assign(new Error("StakesNotOpen"), { refusal: { name: "StakesNotOpen" } });
        p.state = "refunded";
        break;
    }
    return `0x${C.sent.length}`;
  };
  C.receipt = async (hash) => ({ hash });
  C.eventsOf = (rc) => (rc.hash.startsWith("0xopen") ? [{ ev: { name: "StakesOpened", args: { id: BigInt(rc.hash.slice(6)) } } }] : []);
  C.lock = (id, account) => pot(id).seats.push(account);
  return C;
}

const look = (a) => ({ id: a * 10, name: `Sendling ${a}`, level: 2, tint: 3, eyeShape: 1, eyeColour: 2, worn: Array(16).fill(0) });
function world({ stakesOn = true, chain = fakeChain() } = {}) {
  const clock = clockAt(), st = store(clock);
  const sp = createSports({ db: st.db, clock, codeTaken: () => false, chain, stakesOn, looksOf: async (a) => look(a) });
  const join = async (account, req = {}) => sp.connect(fakeSocket(), req, async () => (account ? { account, name: `@p${account}` } : null));
  const of = (pl, op) => pl.ws.sent.filter((m) => m.op === op);
  const room = (pl) => of(pl, "room").at(-1)?.room;
  const said = (pl) => of(pl, "say").at(-1)?.text ?? "";
  const send = (pl, m) => (clock.advance(300), sp.onMsg(pl, m));
  return { clock, sp, chain, join, of, room, said, send, done: () => st.close() };
}

test("ready room: each member's Send ID and active Sendling go out with the room; a guest has neither; the host can't force a start", async () => {
  const w = world({ stakesOn: false });
  try {
    const a = await w.join(7), b = await w.join(8), g = await w.join(0);
    w.send(a, { op: "new", sport: "soccer", size: 3 });
    const code = w.room(a).code;
    w.send(b, { op: "join", code });
    w.send(g, { op: "join", code });
    await settle();
    const r = w.room(g);
    assert.deepEqual(r.members.map((m) => [m.sendId, m.sendling?.name ?? null, m.guest]), [[7, "Sendling 7", false], [8, "Sendling 8", false], [null, null, true]]);
    assert.deepEqual(r.stake, { kind: "free" });
    assert.equal(r.stakes, null, "no stakes on this chain: the picker shows bragging rights only");
    w.send(a, { op: "ready", ready: true });
    w.send(a, { op: "start" });
    assert.equal(w.room(a).phase, "room", "the host can't force it");
    w.send(b, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "room");
    w.send(g, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "live", "everyone ready: it starts");
  } finally {
    w.done();
  }
});

test("ready room: a Send ID whose page drops keeps its place a while (side, Ready); a reload takes it back; past the wait it's gone", async () => {
  const w = world({ stakesOn: false });
  try {
    const a = await w.join(7), b = await w.join(8);
    w.send(a, { op: "new", sport: "tennis", size: 1 });
    const code = w.room(a).code;
    w.send(b, { op: "join", code });
    w.send(b, { op: "ready", ready: true });
    b.ws.emit("close");
    let r = w.room(a);
    assert.deepEqual(r.members.map((m) => [m.sendId, m.away, m.side, m.ready]), [[7, false, 0, false], [8, true, 1, true]]);
    w.send(a, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "room", "nobody starts while someone is away");
    const b2 = await w.join(8);
    r = w.room(b2);
    assert.equal(r.code, code, "straight back into the room");
    assert.deepEqual(r.members.map((m) => [m.id, m.away, m.side]), [[a.id, false, 0], [b2.id, false, 1]]);
    assert.equal(r.phase, "room");
    w.send(b2, { op: "ready", ready: true });
    assert.equal(w.room(a).phase, "live");
    // a guest's place is kept as long as a Send ID's (its page has the token), and gone after the wait
    for (const account of [0, 10]) {
      const c = await w.join(9), d = await w.join(account);
      w.send(c, { op: "new", sport: "tennis", size: 1 });
      w.send(d, { op: "join", code: w.room(c).code });
      d.ws.emit("close");
      w.clock.advance(SPORTS.awayMs - 1000);
      w.sp.tick();
      assert.deepEqual(w.room(c).members.map((m) => [m.sendId, m.away]), [[9, false], [account || null, true]]);
      w.clock.advance(2000);
      w.sp.tick();
      assert.deepEqual(w.room(c).members.map((m) => m.sendId), [9]);
    }
  } finally {
    w.done();
  }
});

test("stakes: the host picks $SEND; the server opens the pot; Ready counts only once the chain has your seat; the match starts the pot and its result pays the winners; a rematch opens a fresh pot", async () => {
  const w = world();
  try {
    const a = await w.join(7), b = await w.join(8), c = await w.join(9);
    w.send(a, { op: "new", sport: "hoops", size: 2 });
    const code = w.room(a).code;
    w.send(b, { op: "join", code });
    w.send(c, { op: "join", code });
    await settle();
    assert.deepEqual(w.room(a).stakes, { maxSend: String(10_000n * E18), maxEth: String(5n * 10n ** 16n) });
    w.send(b, { op: "stake", kind: "send", amount: "100" });
    await settle();
    assert.match(w.said(b), /host picks/);
    w.send(a, { op: "stake", kind: "send", amount: "10001" });
    await settle();
    assert.match(w.said(a), /up to 10000 \$SEND/);
    w.send(a, { op: "stake", kind: "send", amount: "100" });
    await settle();
    let r = w.room(c);
    assert.deepEqual(r.stake, { kind: "send", amount: String(100n * E18), pot: 1, opening: false, error: null });
    assert.deepEqual(w.chain.sent[0], ["stakesOpen", 2, String(100n * E18), 10, STAKES.lockS]);
    // Ready before locking in is refused; the page's lock (its own wallet) then "locked" makes it count
    w.send(b, { op: "ready", ready: true });
    assert.match(w.said(b), /Lock in your stake first/);
    w.send(b, { op: "locked", ready: true });
    await settle();
    assert.match(w.said(b), /isn't in the pot yet/);
    for (const [pl, acc] of [[a, 7], [b, 8], [c, 9]]) {
      w.chain.lock(1, acc);
      w.send(pl, { op: "locked", ready: true });
      await settle();
    }
    // everyone ready (c on a's side): the pot starts on the chain, then the match
    await settle();
    r = w.room(a);
    assert.equal(r.phase, "live");
    assert.ok(w.chain.sent.some((x) => x[0] === "stakesStart" && x[1] === 1));
    // a's side wins: a and c split the pot
    const R = w.sp.rooms.get(code);
    R.match.S.over = true;
    R.match.S.winner = 0;
    w.sp.tick();
    await settle();
    // the match's end says the pot is settling (it claims nothing yet); the "stakes" message once the diamond has paid
    const over = w.of(b, "over").at(-1);
    assert.deepEqual({ ...over.stakes, stakers: over.stakes.stakers.map((x) => x.account) }, { state: "pending", kind: "send", amount: String(100n * E18), stakers: [7, 8, 9], winners: [7, 9], share: String(150n * E18), tie: false });
    assert.deepEqual(w.chain.pots.get(1).winners, [7, 9]);
    const paid = w.of(b, "stakes").at(-1)?.stakes;
    assert.equal(paid?.state, "settled");
    assert.deepEqual(paid.winners, [7, 9]);
    // the rematch: a fresh pot on the same terms, everyone locks in again
    w.clock.advance(13_000);
    w.sp.tick();
    await settle();
    r = w.room(a);
    assert.equal(r.phase, "room");
    assert.equal(r.stake.pot, 2);
    assert.ok(r.members.every((m) => !m.locked && !m.ready));
  } finally {
    w.done();
  }
});

test("stakes: a tie pays everyone back; a player who leaves before the match gets their stake back; a host who leaves calls it off for everyone", async () => {
  const w = world();
  try {
    const a = await w.join(7), b = await w.join(8), c = await w.join(9);
    w.send(a, { op: "new", sport: "tennis", size: 2 });
    const code = w.room(a).code;
    w.send(b, { op: "join", code });
    w.send(c, { op: "join", code });
    w.send(a, { op: "stake", kind: "eth", amount: "0.01" });
    await settle();
    for (const [pl, acc] of [[a, 7], [b, 8], [c, 9]]) w.chain.lock(1, acc), w.send(pl, { op: "locked" });
    await settle();
    assert.ok(w.room(a).members.every((m) => m.locked));
    // c leaves before the match: stakesRelease for c alone
    w.send(c, { op: "leave" });
    await settle();
    assert.deepEqual(w.chain.sent.at(-1), ["stakesRelease", 1, 9]);
    assert.deepEqual(w.chain.pots.get(1).seats, [7, 8]);
    // a tie: both back
    for (const pl of [a, b]) w.send(pl, { op: "ready", ready: true });
    await settle();
    const R = w.sp.rooms.get(code);
    R.match.S.over = true;
    R.match.S.winner = -1;
    w.sp.tick();
    await settle();
    assert.deepEqual(w.of(a, "over").at(-1).stakes.winners, [7, 8]);
    assert.equal(w.of(a, "over").at(-1).stakes.tie, true);
    // back in the room with a fresh pot; now the host leaves: everyone's stake back, and the room plays for bragging rights
    w.clock.advance(13_000);
    w.sp.tick();
    await settle();
    w.chain.lock(2, 8);
    w.send(b, { op: "locked" });
    await settle();
    w.send(a, { op: "leave" });
    await settle();
    assert.deepEqual(w.chain.sent.at(-1), ["stakesCancel", 2]);
    assert.equal(w.chain.pots.get(2).state, "refunded");
    const r = w.room(b);
    assert.equal(r.host, b.id);
    assert.equal(r.stake.kind, "free");
    assert.match(r.stake.note, /host\) left: every stake went back/);
  } finally {
    w.done();
  }
});

test("stakes: guests, a blocked place and a one-sided room can't play for a stake; an empty room, a lock window that runs out and a restart call pots off", async () => {
  const w = world();
  try {
    const a = await w.join(7), g = await w.join(0);
    w.send(a, { op: "new", sport: "tennis", size: 1 });
    const code = w.room(a).code;
    w.send(g, { op: "join", code });
    w.send(a, { op: "stake", kind: "send", amount: "5" });
    await settle();
    assert.match(w.said(a), /guests play for bragging rights/);
    w.send(g, { op: "leave" });
    w.send(a, { op: "stake", kind: "send", amount: "5" });
    await settle();
    const g2 = await w.join(0);
    w.send(g2, { op: "join", code });
    assert.match(w.said(g2), /plays for a stake: sign up/);
    // a visitor from a blocked place (Cloudflare's headers, from the tunnel only) can't ready for a stake
    const env = { TRUST_PROXY: "cloudflare" };
    const crimea = { socket: { remoteAddress: "127.0.0.1" }, headers: { "cf-ipcountry": "UA", "cf-region-code": "43" } };
    assert.equal(placeBlocked(placeOf(crimea, env)), true);
    assert.equal(placeBlocked(placeOf({ ...crimea, socket: { remoteAddress: "203.0.113.9" } }, env)), false, "headers from anyone but the tunnel are ignored");
    assert.equal(placeBlocked(placeOf({ ...crimea, headers: { "cf-ipcountry": "UA", "cf-region-code": "30" } }, env)), false, "Kyiv plays");
    for (const cc of ["CU", "IR", "KP"]) assert.equal(placeBlocked({ country: cc, region: "" }), true);
    const keepEnv = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = "cloudflare";
    const x = await w.join(11, crimea);
    process.env.TRUST_PROXY = keepEnv ?? "";
    if (keepEnv === undefined) delete process.env.TRUST_PROXY;
    assert.equal(w.of(x, "hello")[0].stakesBlocked, true);
    w.send(x, { op: "join", code });
    w.chain.lock(1, 11);
    w.send(x, { op: "ready", ready: true });
    assert.equal(w.said(x), BLOCKED_TEXT);
    // one-sided: both on Home vs NPCs is refused
    w.send(x, { op: "leave" });
    await settle();
    const y = await w.join(12);
    w.send(y, { op: "join", code });
    for (const [pl, acc] of [[a, 7], [y, 12]]) w.chain.lock(1, acc), w.send(pl, { op: "locked" });
    await settle();
    // (tennis 1 a side puts them on opposite sides; make a doubles room to test one side)
    const h = await w.join(20), k = await w.join(21);
    w.send(h, { op: "new", sport: "tennis", size: 2 });
    const code2 = w.room(h).code;
    w.send(k, { op: "join", code: code2 });
    w.send(k, { op: "side", side: 0 });
    w.send(h, { op: "stake", kind: "send", amount: "1" });
    await settle();
    const pot2 = w.room(h).stake.pot;
    for (const [pl, acc] of [[h, 20], [k, 21]]) w.chain.lock(pot2, acc), w.send(pl, { op: "locked", ready: true });
    await settle();
    assert.equal(w.room(h).phase, "room");
    assert.match(w.said(h), /both sides/);
    // everyone leaves: the pot is called off
    w.send(h, { op: "leave" });
    w.send(k, { op: "leave" });
    await settle();
    assert.equal(w.chain.pots.get(pot2).state, "refunded");
    // the lock window runs out
    w.clock.advance(STAKES.lockS * 1000);
    w.sp.tick();
    await settle();
    assert.equal(w.chain.pots.get(1).state, "refunded");
    assert.match(w.room(a).stake.note, /ran out/);
    // a restart: a pot a room took with it is called off by the sweep
    w.send(a, { op: "stake", kind: "send", amount: "2" });
    await settle();
    const left = w.room(a).stake.pot;
    w.sp.rooms.clear();
    await w.sp.sweep();
    assert.equal(w.chain.pots.get(left).state, "refunded");
    await w.sp.sweep(); // nothing left to do
    assert.equal(w.chain.sent.filter((s) => s[0] === "stakesCancel" && s[1] === left).length, 1);
  } finally {
    w.done();
  }
});

test("stakes: amounts are read exactly; a chain without the module offers bragging rights only", async () => {
  assert.equal(toWei("100"), 100n * E18);
  assert.equal(toWei("0.01"), 10n ** 16n);
  assert.equal(toWei(" 1.000000000000000001 "), E18 + 1n);
  for (const bad of ["0", "-1", "1e3", "abc", "", "1.0000000000000000001", "1,5"]) assert.equal(toWei(bad) > 0n, false, bad);
  const chain = fakeChain();
  chain.deployed = async () => false;
  const w = world({ chain });
  try {
    const a = await w.join(7);
    w.send(a, { op: "new", sport: "tennis", size: 1 });
    w.send(a, { op: "stake", kind: "eth", amount: "0.01" });
    await settle();
    assert.match(w.said(a), /aren't open on this world/);
    assert.equal(w.room(a).stakes, null);
  } finally {
    w.done();
  }
});
