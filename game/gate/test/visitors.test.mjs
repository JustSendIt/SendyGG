/**
 * The shared practice world's visitors: an account per browser, its key sealed at rest, funded once,
 * signed for only as itself, the creation and move limits, and an email login keeping it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wallet, getBytes, hexlify, toUtf8Bytes, verifyMessage, verifyTypedData } from "ethers";
import { readConfig } from "../config.mjs";
import { NO_WAY_BACK, OWNER_COOKIE, VISITOR_COOKIE, createVisitors } from "../visitors.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

const FAUCET = "0x00000000000000000000000000000000000000fa";
function setup(env = {}, clock = Date.now) {
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env });
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "gate-visitors-")), "visitors");
  const chain = { funds: [], sends: [], world: async () => ({ faucet: FAUCET }), rpc: async () => "0x", fund: async (a, wei) => void chain.funds.push([a, wei]), send: async (tx) => (chain.sends.push(tx), "0x" + "11".repeat(32)) };
  const vs = createVisitors({ dir, cfg, chain, clock });
  const reqOf = (setCookie) => ({ headers: { cookie: setCookie ? setCookie.split(";")[0] : "" } });
  return { cfg, dir, chain, vs, reqOf };
}

test("visitors: one account per browser cookie, its key sealed in a 0600 file in a 0700 folder", async () => {
  const { dir, vs, reqOf } = setup();
  const { visitor, setCookie } = vs.create("203.0.113.9");
  assert.match(setCookie, new RegExp(`^${VISITOR_COOKIE}=[0-9a-f]{64}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000; Secure$`));
  assert.equal(vs.current(reqOf(setCookie)).address, visitor.address);
  assert.equal(vs.current(reqOf("")), null);
  assert.equal(vs.current({ headers: { cookie: `${VISITOR_COOKIE}=${"0".repeat(64)}` } }), null, "an unknown cookie is nobody");
  assert.ok(vs.has(visitor.address.toLowerCase()));
  const key = vs.signer(visitor).privateKey;
  assert.equal(new Wallet(key).address, visitor.address);
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    assert.equal(statSync(p).mode & 0o777, 0o600, f);
    const text = readFileSync(p).toString("latin1");
    assert.ok(!text.includes(key.slice(2)), `${f} never holds the key in the clear`);
    assert.ok(!text.includes(setCookie.split(";")[0].split("=")[1]), `${f} never holds the cookie`);
  }
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  const other = vs.create("203.0.113.10").visitor;
  assert.notEqual(other.address, visitor.address);
});

test("visitors: funded once (ETH, then the faucet's drip from the account itself), even when asked twice at once", async () => {
  const { vs, chain } = setup({ PRACTICE_VISITOR_ETH: "100" });
  const { visitor } = vs.create("203.0.113.9");
  const [a, b] = await Promise.all([vs.fund(visitor), vs.fund(visitor)]);
  assert.ok(a.funded && a.fundedSend && b.funded);
  await vs.fund(visitor);
  assert.equal(chain.funds.length, 1, "practice ETH once");
  assert.deepEqual(chain.funds[0], [visitor.address, "0x" + (100n * 10n ** 18n).toString(16)]);
  assert.equal(chain.sends.length, 1, "one drip");
  assert.equal(chain.sends[0].from, visitor.address);
  assert.equal(chain.sends[0].to, FAUCET);
  assert.equal(chain.sends[0].data, "0x9f678cca", "SendFaucet.drip()");
});

test("visitors: a drip that fails is tried again next time; the ETH is not given twice", async () => {
  const { vs, chain } = setup();
  let fail = true;
  chain.send = async (tx) => {
    if (fail) throw new Error("FaucetEmpty");
    chain.sends.push(tx);
    return "0xh";
  };
  const { visitor } = vs.create("203.0.113.9");
  const first = await vs.fund(visitor);
  assert.equal(first.funded, true);
  assert.equal(first.fundedSend, false);
  fail = false;
  const second = await vs.fund(visitor);
  assert.equal(second.fundedSend, true);
  assert.equal(chain.funds.length, 1);
  assert.equal(chain.sends.length, 1);
});

test("visitors: the server signs only as the visitor's own account", async () => {
  const { vs } = setup();
  const { visitor } = vs.create("203.0.113.9");
  const msg = "play.example.test wants you to sign in";
  const sig = await vs.sign(visitor, "personal_sign", [hexlify(toUtf8Bytes(msg)), visitor.address.toLowerCase()]);
  assert.equal(verifyMessage(msg, sig), visitor.address);
  await assert.rejects(vs.sign(visitor, "personal_sign", [hexlify(toUtf8Bytes(msg)), "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"]), /only for your own practice account/, "never the practice owner (#0)");
  const other = vs.create("203.0.113.10").visitor;
  await assert.rejects(vs.sign(visitor, "personal_sign", ["0x00", other.address]), /only for your own/, "never another visitor");
  const td = { domain: { name: "SendRH", version: "1", chainId: 31337, verifyingContract: "0x0165878A594ca255338adfa4d48449f69242Eb8F" }, types: { EIP712Domain: [{ name: "name", type: "string" }], RhLink: [{ name: "account", type: "uint256" }] }, primaryType: "RhLink", message: { account: "5" } };
  const tsig = await vs.sign(visitor, "eth_signTypedData_v4", [visitor.address, JSON.stringify(td)]);
  assert.equal(verifyTypedData(td.domain, { RhLink: td.types.RhLink }, td.message, tsig), visitor.address);
  await assert.rejects(vs.sign(visitor, "eth_signTypedData_v4", [other.address, JSON.stringify(td)]), /only for your own/);
  await assert.rejects(vs.sign(visitor, "eth_sign", [visitor.address, "0x00"]), /not available/);
  assert.ok(getBytes(sig).length === 65);
});

test("visitors: new accounts are limited per address (an hour, a day) and for everyone a day", () => {
  let now = Date.UTC(2026, 9, 29, 12);
  const { vs } = setup({ PRACTICE_NEW_PER_IP_HOUR: "2", PRACTICE_NEW_PER_IP_DAY: "3", PRACTICE_NEW_GLOBAL_DAY: "5" }, () => now);
  vs.create("10.0.0.1");
  vs.create("10.0.0.1");
  assert.throws(() => vs.create("10.0.0.1"), (e) => e.status === 429 && /for this hour.*in a little while/.test(e.message));
  vs.create("10.0.0.2");
  now += 3601_000;
  vs.create("10.0.0.1");
  assert.throws(() => vs.create("10.0.0.1"), (e) => e.status === 429 && /for today.*tomorrow/.test(e.message), "three a day from one address");
  vs.create("10.0.0.3");
  assert.throws(() => vs.create("10.0.0.4"), (e) => e.status === 503, "five a day for everyone");
});

test("visitors: by default an address makes 10 practice accounts a day, with no hourly cap; 0 lifts a cap", () => {
  let now = Date.UTC(2026, 9, 29, 0, 5);
  const a = setup({}, () => now).vs;
  for (let i = 0; i < 10; i++) a.create("10.0.0.1"); // all within minutes: no hourly cap
  assert.throws(() => a.create("10.0.0.1"), (e) => e.status === 429 && /for today.*tomorrow/.test(e.message));
  a.create("10.0.0.2");
  now += 86_400_000;
  a.create("10.0.0.1"); // a new day
  const b = setup({ PRACTICE_NEW_PER_IP_DAY: "0", PRACTICE_NEW_GLOBAL_DAY: "40" }, () => Date.UTC(2026, 9, 29, 12)).vs;
  for (let i = 0; i < 40; i++) b.create("10.0.0.1");
  assert.throws(() => b.create("10.0.0.1"), (e) => e.status === 503, "everyone's ceiling still holds");
});

test("visitors: a visitor's own moves are limited a minute, a day, and for everyone a day", () => {
  let now = Date.UTC(2026, 9, 29, 12);
  const { vs } = setup({ PRACTICE_TX_PER_MIN: "3", PRACTICE_TX_PER_DAY: "5", PRACTICE_TX_GLOBAL_DAY: "7" }, () => now);
  const a = vs.create("10.0.0.1").visitor;
  const b = vs.create("10.0.0.2").visitor;
  for (let i = 0; i < 3; i++) vs.takeTx(a);
  assert.throws(() => vs.takeTx(a), (e) => e.code === -32005 && /3 moves a minute/.test(e.message));
  vs.takeTx(b);
  now += 61_000;
  vs.takeTx(a);
  vs.takeTx(a);
  assert.throws(() => vs.takeTx(a), /5 moves today/);
  vs.takeTx(b);
  assert.throws(() => vs.takeTx(b), (e) => e.data.global === true);
  // contracts: a few a day (each deploy's bytecode is a line of the journal)
  const d = setup({ PRACTICE_DEPLOYS_PER_DAY: "2" }, () => now).vs;
  const c = d.create("10.0.0.9").visitor;
  d.takeTx(c, { deploy: true });
  d.takeTx(c, { deploy: true });
  assert.throws(() => d.takeTx(c, { deploy: true }), /2 contracts today/);
  d.takeTx(c);
});

test("visitors: an email login keeps the account: bound on the first sign-in, handed to the next browser", () => {
  const { vs, reqOf } = setup();
  const one = vs.create("10.0.0.1");
  const bound = vs.claim(vs.current(reqOf(one.setCookie)), 42);
  assert.equal(bound.visitor.address, one.visitor.address);
  assert.equal(bound.setCookie, undefined);
  // a new browser (its own fresh account) signs in with the same login: it gets the kept account
  const two = vs.create("10.0.0.2");
  const moved = vs.claim(vs.current(reqOf(two.setCookie)), 42);
  assert.equal(moved.visitor.address, one.visitor.address);
  assert.equal(moved.switched, true);
  assert.equal(vs.current(reqOf(moved.setCookie)).address, one.visitor.address);
  assert.equal(vs.current(reqOf(one.setCookie)), null, "one browser at a time holds it");
  assert.equal(vs.claim(null, 99).visitor, null, "a login with nothing kept, and no account here");
});

test("visitors: a move that fails its preflight spends the minute's pace only, never the day's budgets (paceTx, then chargeTx)", () => {
  let now = Date.UTC(2026, 11, 8, 12);
  const { vs } = setup({ PRACTICE_TX_PER_MIN: "30", PRACTICE_TX_PER_DAY: "5", PRACTICE_TX_GLOBAL_DAY: "8", PRACTICE_DEPLOYS_PER_DAY: "1" }, () => now);
  const a = vs.create("10.0.0.1").visitor;
  const b = vs.create("10.0.0.2").visitor;
  // 100 moves that would revert: each is paced (30 a minute), none reaches chargeTx
  let paced = 0;
  for (let i = 0; i < 100; i++) {
    if (i && i % 30 === 0) now += 61_000;
    vs.paceTx(a, { deploy: i % 2 === 0 });
    paced++;
  }
  assert.equal(paced, 100);
  assert.deepEqual({ moves: vs.dayUse().moves, max: vs.dayUse().movesMax }, { moves: 0, max: 8 }, "everyone's day is untouched");
  now += 61_000;
  for (let i = 0; i < 31; i++) i < 30 ? vs.paceTx(a) : assert.throws(() => vs.paceTx(a), (e) => e.code === -32005 && e.data.rateLimited === true, "the minute's pace still holds for them");
  // moves that pass are counted: the account's day, then everyone's
  for (let i = 0; i < 5; i++) vs.chargeTx(a);
  assert.throws(() => vs.chargeTx(a), /5 moves today/);
  assert.throws(() => vs.paceTx(a), /5 moves today/, "a spent day refuses before the preflight, and takes no pace");
  assert.equal(vs.dayUse().moves, 5);
  vs.chargeTx(b, { deploy: true });
  assert.throws(() => vs.chargeTx(b, { deploy: true }), /1 contracts today/);
  assert.equal(vs.dayUse().moves, 6, "a move one budget refuses is counted on none");
  vs.chargeTx(b);
  vs.chargeTx(b);
  assert.throws(() => vs.chargeTx(b), (e) => e.data.global === true, "everyone's ceiling is the backstop");
  assert.throws(() => vs.paceTx(b), (e) => e.data.global === true);
});

test("visitors: a day's moves per address and per wider network; another address still passes; 0 lifts either", () => {
  const now = Date.UTC(2026, 11, 8, 12);
  const { vs } = setup({ PRACTICE_TX_PER_DAY: "4", PRACTICE_TX_PER_IP_DAY: "6", PRACTICE_TX_PER_NET_DAY: "9", PRACTICE_TX_PER_MIN: "1000" }, () => now);
  const acct = (ip) => vs.create(ip).visitor;
  const home = { ip: "ip:aaa", net: "net:n1" };
  const [a, b, c] = [acct("ip:aaa"), acct("ip:aaa"), acct("ip:aaa")];
  for (let i = 0; i < 4; i++) vs.takeTx(a, home);
  vs.takeTx(b, home);
  vs.takeTx(b, home);
  assert.throws(() => vs.takeTx(b, home), (e) => e.code === -32005 && e.data.network === true && /from your network today/.test(e.message), "the address's six are spent, whatever account asks");
  assert.throws(() => vs.takeTx(c, home), (e) => e.data.network === true);
  // the same line's next /64 (another ip tag, the same wider network): three more, then the network's nine are spent
  const next = { ip: "ip:bbb", net: "net:n1" };
  for (let i = 0; i < 3; i++) vs.takeTx(c, next);
  assert.throws(() => vs.takeTx(c, next), (e) => e.data.network === true);
  // someone else entirely
  const d = acct("ip:zzz");
  vs.takeTx(d, { ip: "ip:zzz", net: "net:n2" });
  assert.equal(vs.dayUse().moves, 10);
  // the defaults: four accounts' whole days per address, twice that per wider network, under everyone's ceiling
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" }).visitor;
  assert.deepEqual([cfg.txPerDay, cfg.txPerIpDay, cfg.txPerNetDay, cfg.globalTxDay], [1500, 6000, 12_000, 50_000]);
  const open = setup({ PRACTICE_TX_PER_DAY: "50", PRACTICE_TX_PER_IP_DAY: "0", PRACTICE_TX_PER_NET_DAY: "0", PRACTICE_TX_PER_MIN: "1000" }, () => now).vs;
  const e = open.create("ip:aaa").visitor;
  for (let i = 0; i < 50; i++) open.takeTx(e, home);
});

test("visitors: new practice accounts per wider network a day (an IPv6 line's many /64s count together); a sign-in is never counted", () => {
  const now = Date.UTC(2026, 11, 8, 12);
  const { vs } = setup({ PRACTICE_NEW_PER_IP_DAY: "2", PRACTICE_NEW_PER_NET_DAY: "5", PRACTICE_NEW_GLOBAL_DAY: "100" }, () => now);
  for (let i = 0; i < 5; i++) vs.create(`ip:line-${i}`, { net: "net:home" }); // five /64s of one line, one account each
  assert.throws(() => vs.create("ip:line-5", { net: "net:home" }), (e) => e.status === 429 && /^Your network has made enough new practice accounts for today/.test(e.message));
  vs.create("ip:line-5", { net: "net:home", signIn: true }); // "Sign in with SendRH.com" makes theirs all the same
  vs.create("ip:other", { net: "net:elsewhere" });
  vs.create("ip:old-caller"); // (no wider tag given: the address's own cap alone)
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" }).visitor;
  assert.deepEqual([cfg.perIpDay, cfg.perNetDay, cfg.globalDay], [10, 100, 1000]);
});

test("visitors: signing out replaces the stored cookie, so the old one (and any copy of it) is no account; an account with no other way in is never locked out", () => {
  const { vs, reqOf } = setup();
  const a = vs.create("203.0.113.9"), b = vs.create("203.0.113.10");
  // no email sign-in, no SendRH.com link: a plain sign-out would lose the account for good, so it is refused
  assert.throws(() => vs.signOut(a.visitor), (e) => e.status === 409 && e.noWayBack === true && e.message === NO_WAY_BACK);
  assert.equal(vs.current(reqOf(a.setCookie)).address, a.visitor.address, "nothing changed");
  // "sign out everywhere else": this browser gets a new cookie, the old one is dead
  const stayed = vs.signOut(a.visitor, { stay: true });
  assert.match(stayed.setCookie, new RegExp(`^${VISITOR_COOKIE}=[0-9a-f]{64}; .*Max-Age=31536000`));
  assert.equal(vs.current(reqOf(a.setCookie)), null, "the cookie from before (a copy in a backup, another profile) is nobody");
  assert.equal(vs.current(reqOf(stayed.setCookie)).address, a.visitor.address);
  // with an email sign-in bound, the account signs out; signing in again brings it back with a new cookie
  vs.claim(vs.current(reqOf(stayed.setCookie)), 77);
  const out = vs.signOut(a.visitor);
  assert.match(out.setCookie, new RegExp(`^${VISITOR_COOKIE}=; .*Max-Age=0`));
  assert.equal(vs.current(reqOf(stayed.setCookie)), null, "signed out");
  const again = vs.claim(null, 77);
  assert.equal(again.visitor.address, a.visitor.address);
  assert.equal(vs.current(reqOf(again.setCookie)).address, a.visitor.address);
  // a guest may leave an account behind for good, if they say so
  assert.match(vs.signOut(b.visitor, { forget: true }).setCookie, /Max-Age=0/);
  assert.equal(vs.current(reqOf(b.setCookie)), null);
});

test("visitors: the owner's cookie lives 30 days from its last use, kept in the save (a restart signs nobody out); only while the owner has another way in", () => {
  let t = Date.UTC(2026, 11, 8, 12);
  const clock = () => t;
  const DAY = 86_400_000;
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "gate-visitors-")), "visitors");
  const chain = { world: async () => ({ faucet: FAUCET }), rpc: async () => "0x", fund: async () => {}, send: async () => "0x" + "11".repeat(32) };
  let owner = null;
  const open = () => createVisitors({ dir, cfg, chain, clock, ownerWallet: () => owner });
  const reqOf = (setCookie) => ({ headers: { cookie: setCookie.split(";")[0] } });
  let vs = open();
  const me = vs.create("203.0.113.9"), player = vs.create("203.0.113.10");
  owner = me.visitor.address.toLowerCase(); // (@send is claimed by this practice account: gate/owner.mjs wallet())
  assert.deepEqual(OWNER_COOKIE, { days: 30, renewEveryMs: 3_600_000 });
  // with no other way in, the owner's cookie keeps the year every account has: 30 days unused must not lock @send out
  assert.equal(vs.renewal(reqOf(me.setCookie)), null);
  t += 200 * DAY;
  assert.equal(vs.current(reqOf(me.setCookie)).address, me.visitor.address, "no way back in: never expired");
  // once it has one (a SendRH.com link; an email sign-in counts too), the 30 days apply, counted from its next use
  vs.sendrhLink(vs.current(reqOf(me.setCookie)), { sub: "owner-sub", send_no: 1, username: "send" }, "203.0.113.9", { keep: true });
  assert.equal(vs.current(reqOf(me.setCookie)).address, me.visitor.address, "the first use after the rule starts the count: nobody is signed out by the change");
  assert.match(vs.renewal(reqOf(me.setCookie)), new RegExp(`^${me.setCookie.split(";")[0]}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$`), "the browser's copy: the same cookie, 30 days from now");
  assert.equal(vs.renewal(reqOf(player.setCookie)), null, "nobody else's cookie is touched");
  // used every few days: it never ends
  for (let i = 0; i < 20; i++) {
    t += 10 * DAY;
    assert.ok(vs.current(reqOf(me.setCookie)), `day ${10 * (i + 1)}`);
  }
  // a restart or a deploy in between changes nothing: the count is in the save
  t += 29 * DAY;
  vs.close();
  vs = open();
  assert.ok(vs.current(reqOf(me.setCookie)), "29 days, then a restart: still signed in");
  t += 29 * DAY;
  vs.close();
  vs = open();
  assert.ok(vs.current(reqOf(me.setCookie)), "the use before the restart counted");
  // 30 days unused: the cookie is nobody, here and after a restart; a player's cookie that old is still theirs
  t += 30 * DAY + 1;
  assert.equal(vs.current(reqOf(me.setCookie)), null);
  assert.equal(vs.renewal(reqOf(me.setCookie)), null);
  vs.close();
  vs = open();
  assert.equal(vs.current(reqOf(me.setCookie)), null);
  assert.equal(vs.current(reqOf(player.setCookie)).address, player.visitor.address);
  // the owner signs in again with SendRH.com: a new cookie (30 days), the count starts again
  const back = vs.sendrhLink(null, { sub: "owner-sub", send_no: 1, username: "send" }, "203.0.113.9");
  assert.equal(back.visitor.address, me.visitor.address);
  assert.match(back.setCookie, /Max-Age=2592000/);
  assert.equal(vs.current(reqOf(back.setCookie)).address, me.visitor.address);
  assert.equal(vs.current(reqOf(me.setCookie)), null, "the old cookie stays dead");
  // and may now sign out outright
  assert.equal(vs.signOut(back.visitor).owner, true);
  assert.equal(vs.current(reqOf(back.setCookie)), null);
  vs.close();
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["movesDay"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
