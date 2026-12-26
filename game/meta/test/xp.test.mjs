// Sendy Universe's one level (game/meta/xp.mjs, public/js/meta/levels.js): the table is the chain's own, the chain's
// rewards are summed by a walker with its own cursor (never twice, never a bridge award, never lowered by decay), the
// server's scores pay a fixed XP under a daily cap, and the switch floors every Send ID so nobody drops a level.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbiCoder, encodeBytes32String, id as keccakId, zeroPadValue, toBeHex } from "ethers";
import { AWARDED, EXTRA_EVENTS, EXTRA_XP, PASS_STEP, SCORE_XP, SEASON_LEFT_OUT, SEASON_XP, SENDLING_REASONS, SITE_AWARDED, createUniverseXp, legacyLevel, savedLevels, savedPasses, seasonRef } from "../xp.mjs";
import { Readable } from "node:stream";
import { metaRoute } from "../routes.mjs";
import { MAX_LEVEL, levelForXp, levelInfo, titleOf, xpForLevel } from "../../public/js/meta/levels.js";
import { openStore } from "../store.mjs";
import { createWorld } from "../world.mjs";
import { keyDirOf, openKeyring } from "../../sendrh/keyring.mjs";
import { sealText } from "../../sendrh/atrest.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store, tmpDir } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..", "..");
const coder = AbiCoder.defaultAbiCoder();
const DIAMOND = "0x0165878a594ca255338adfa4d48449f69242eb8f";

test("levels: the chain's own table, bit for bit (LibRhPoints.XP_TABLE), the site's published thresholds and its titles", () => {
  const sol = readFileSync(path.join(ROOT, "contracts", "sendrh", "libraries", "LibRhPoints.sol"), "utf8");
  const hex = /bytes internal constant XP_TABLE = hex"([0-9a-f]+)"/.exec(sol)[1];
  assert.equal(hex.length / 16, MAX_LEVEL - 1, "levels 2..381");
  for (let L = 2; L <= MAX_LEVEL; L++) assert.equal(BigInt(xpForLevel(L)), BigInt("0x" + hex.slice((L - 2) * 16, (L - 1) * 16)), `level ${L}`);
  const PUBLISHED = { 2: 83, 5: 388, 10: 1154, 20: 4470, 30: 13363, 40: 37224, 50: 101333, 70: 737627, 100: 14391160, 150: 2033749558 };
  for (const [L, xp] of Object.entries(PUBLISHED)) assert.equal(xpForLevel(Number(L)), xp, `level ${L}`);
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(82), 1);
  assert.equal(levelForXp(83), 2);
  assert.equal(levelForXp(1153), 9);
  assert.equal(levelForXp(1154), 10);
  assert.equal(levelForXp(1e30), MAX_LEVEL);
  // the titles are LibRhPoints.titleOf's, every one
  for (const [, L, title] of sol.matchAll(/if \(level >= (\d+)\) return (?:unicode)?"([^"]+)";/g)) assert.equal(titleOf(Number(L)), title, `title at ${L}`);
  assert.equal(titleOf(1), "Fresh Sender");
  assert.deepEqual(levelInfo(1154), { xp: 1154, level: 10, title: "Send Apprentice", at: 1154, next: xpForLevel(11) });
  assert.equal(levelInfo(0, 12).level, 12, "never shown below its floor");
  assert.equal(levelInfo(xpForLevel(20), 12).level, 20, "past the floor, the XP's own");
});

/** A chain with RhPointsAwarded / RhSiteAwarded / RhPointsDecayed logs at blocks, read by range. */
function fakeChain({ world = { diamond: DIAMOND, startBlock: 10 }, levels = {}, accounts = 0 } = {}) {
  const c = { logs: [], head: 10, reads: [], world, levels, accounts, down: false };
  let ix = 0;
  const log = (topic0, topics, data, block, tx) => c.logs.push({ topics: [topic0, ...topics], data, blockNumber: toBeHex(block), logIndex: toBeHex(ix++), transactionHash: tx ?? "0x" + String(c.logs.length).padStart(64, "0"), removed: false });
  c.award = (account, amount, block, tx) => (log(AWARDED, [zeroPadValue(toBeHex(account), 32), "0x" + "ab".repeat(32), "0x" + "cd".repeat(32)], coder.encode(["uint256", "uint256", "uint256"], [amount, amount, 100]), block, tx), (c.head = Math.max(c.head, block)));
  c.site = (account, amount, block, tx) => (log(SITE_AWARDED, [zeroPadValue(toBeHex(account), 32), "0x" + "ab".repeat(32), "0x" + "ef".repeat(32)], coder.encode(["uint256", "uint256"], [amount, amount]), block, tx), c.award(account, amount, block, tx));
  c.decay = (account, amount, block) => (log("0x" + "de".repeat(32), [zeroPadValue(toBeHex(account), 32)], coder.encode(["uint256"], [amount]), block), (c.head = Math.max(c.head, block)));
  // the Sendlings' events, each transaction's in the order the contracts emit them
  const idx = (v) => zeroPadValue(toBeHex(v), 32);
  const nums = (...v) => coder.encode(v.map(() => "uint256"), v);
  let txs = 0;
  const inTx = (block, fn) => (fn("0x" + "7".repeat(56) + String(++txs).padStart(8, "0")), (c.head = Math.max(c.head, block)));
  const gain = (id, amount, reason, block, tx) => log(EXTRA_EVENTS.xp, [idx(id), encodeBytes32String(reason)], nums(amount, amount), block, tx);
  const rode = (id, account, amount, block, tx) => (gain(id, amount, "rideAlong", block, tx), log(EXTRA_EVENTS.rode, [idx(id), idx(account)], nums(amount * 5, 0, amount), block, tx));
  c.ride = (id, account, amount, block) => inTx(block, (tx) => rode(id, account, amount, block, tx));
  c.treat = (id, account, amount, block, { rider = 0, ride = 0 } = {}) => inTx(block, (tx) => {
    if (ride) rode(id, rider, ride, block, tx); // feeding settles the ride first
    if (amount) gain(id, amount, "treat", block, tx);
    log(EXTRA_EVENTS.fed, [idx(id), idx(account)], nums(amount === 500 ? 2 : amount ? 1 : 3), block, tx);
  });
  c.drop = (id, account, amount, block) => inTx(block, (tx) => (gain(id, amount, "drop", block, tx), log(EXTRA_EVENTS.dropped, [idx(1), idx(id), idx(account)], nums(amount), block, tx)));
  c.build = (id, account, amount, block) => inTx(block, (tx) => (log(EXTRA_EVENTS.built, [idx(9), idx(account), idx(5)], nums(3, 0), block, tx), gain(id, amount, "workshop.build", block, tx)));
  c.adopt = (id, account, amount, block) => inTx(block, (tx) => (amount && gain(id, amount, "start", block, tx), log(EXTRA_EVENTS.adopted, [idx(id), idx(account)], nums(0, 0, 0, 0, 0, 0, 0, 0, 0), block, tx)));
  c.raise = (rows, block) => inTx(block, (tx) => rows.forEach(([id, amount]) => gain(id, amount, "start", block, tx))); // an upgrade's start levels
  c.sendOff = (to, amount, block) => inTx(block, (tx) => gain(to, amount, "sendOff", block, tx));
  c.challenge = (account, amount, block) => inTx(block, (tx) => log(EXTRA_EVENTS.challenge, [idx(1), idx(0), idx(account)], nums(amount, 0), block, tx));
  c.chain = {
    adapter: { logSpan: 5 },
    ready: async () => c.world,
    blockNumber: async () => c.head,
    has: (fn) => fn === "rhPoints" || fn === "rhAccountCount",
    view: async (fn, args) => {
      if (c.down) throw new Error("the chain didn't answer");
      if (fn === "rhAccountCount") return BigInt(c.accounts);
      if (fn === "rhPoints") return { level: BigInt(c.levels[Number(args[0])] ?? 1) };
      if (fn === "rhAccountOf") return BigInt(c.wallets?.[String(args[0]).toLowerCase()] ?? 0);
      throw new Error("no " + fn);
    },
    logs: async (from, to, filter) => {
      c.reads.push([from, to]);
      const want = new Set(filter[0]);
      return c.logs.filter((l) => want.has(l.topics[0]) && Number(BigInt(l.blockNumber)) >= from && Number(BigInt(l.blockNumber)) <= to);
    },
  };
  return c;
}
function setup(o = {}) {
  const clock = clockAt();
  const dir = tmpDir("uxp-");
  const db = openStore(dir);
  const c = fakeChain(o);
  const xp = createUniverseXp({ db, chain: c.chain, clock, saved: o.saved, intervalMs: 60_000 });
  return { clock, db, c, xp, dir, reopen: (more = {}) => createUniverseXp({ db, chain: c.chain, clock, saved: o.saved, ...more }) };
}

test("universe xp: the chain's rewards are summed from a cursor, a range at a time; decay never lowers them; a bridge award isn't the game's", async () => {
  const t = setup();
  t.c.award(7, 60, 11);
  t.c.award(7, 25, 12);
  t.c.award(8, 40, 12);
  t.c.decay(7, 30, 13); // the chain's balance fades: the level's XP doesn't
  t.c.site(7, 5000, 14, "0x" + "5".repeat(64)); // SendRH.com's operator through the bridge: SendRH.com's, not the game's
  t.c.head = 22;
  assert.equal(await t.xp.tick(), 3);
  assert.equal(t.xp.of(7).chain, 85);
  assert.equal(t.xp.of(8).chain, 40);
  assert.equal(t.xp.cursor(), 22);
  assert.deepEqual(t.c.reads[0], [10, 14], "from the world's start block, the adapter's span at a time");
  // the next pass reads only what is new, from the cursor on
  t.c.reads.length = 0;
  t.c.award(7, 15, 23);
  await t.xp.tick();
  assert.deepEqual(t.c.reads, [[23, 23]]);
  assert.equal(t.xp.of(7).xp, 100);
  // the cursor persists: a server started again carries on from it
  t.c.reads.length = 0;
  const again = t.reopen();
  t.c.head = 24;
  await again.tick();
  assert.deepEqual(t.c.reads, [[24, 24]]);
  assert.equal(again.of(7).xp, 100);
});

test("universe xp: a cursor that goes back never counts an event twice (each Send ID keeps its last counted event)", async () => {
  const t = setup();
  t.c.award(7, 60, 11);
  t.c.award(7, 25, 12);
  await t.xp.tick();
  assert.equal(t.xp.of(7).xp, 85);
  t.db.prepare("UPDATE uxp_meta SET v = '' WHERE k = 'cursor'").run(); // read everything again
  await t.xp.tick();
  assert.equal(t.xp.of(7).xp, 85, "nothing twice");
  t.c.award(7, 10, 30);
  await t.xp.tick();
  assert.equal(t.xp.of(7).xp, 95);
});

test("universe xp: another world on the store (a redeployed diamond) starts its rewards over; the floors stay", async () => {
  const t = setup();
  t.c.award(7, 60, 11);
  await t.xp.tick();
  t.db.prepare("INSERT INTO uxp_floor (account, level, at) VALUES (7, 9, 0)").run();
  t.c.world = { diamond: "0x" + "9".repeat(40), startBlock: 0 };
  t.c.logs.length = 0;
  t.c.award(7, 5, 3);
  await t.xp.tick();
  assert.equal(t.xp.of(7).chain, 5);
  assert.equal(t.xp.of(7).level, 9);
});

const credits = (db) => db.prepare("SELECT account, before, added, after, level_before, level_after, why FROM uxp_credit ORDER BY account").all().map((r) => ({ ...r }));

test("extra xp: what a player's Sendlings earned is theirs too, one for one, to whoever earned it; their own XP is only read", async () => {
  const t = setup();
  const big = 2713877091499598330239944961141122840311015265601094194336568509640703213569n; // a real Sendling's id
  t.c.award(7, 100, 11);
  t.c.adopt(big, 7, 2450, 11);
  t.c.ride(big, 7, 20, 12);
  t.c.treat(big, 8, 100, 13, { rider: 7, ride: 5 }); // the renter feeds it; the rider's share is the rider's
  t.c.treat(big, 8, 0, 14); // a Frenship treat gives no XP
  t.c.drop(big + 1n, 9, 40, 15);
  t.c.build(big, 7, 60, 16);
  t.c.sendOff(big, 900, 17); // moved, not new
  await t.xp.tick();
  assert.deepEqual(t.xp.extraBy(7), { rideAlong: 25, workshop: 60 });
  assert.deepEqual([t.xp.of(7).xp, t.xp.of(7).chain, t.xp.of(7).extra], [185, 100, 85]);
  assert.equal(t.xp.of(7).level, levelForXp(185));
  assert.deepEqual([t.xp.of(8).xp, t.xp.of(9).xp], [100, 40]);
  assert.deepEqual(t.xp.board().map((r) => [r.account, r.xp]), [[7, 185], [8, 100], [9, 40]], "the board counts it");
});

test("extra xp: the past lands once, all together, with a record before and after; a restart or a second read adds nothing", async () => {
  const t = setup();
  t.c.award(7, 1000, 11);
  t.c.award(8, 50, 11);
  for (let i = 0; i < 4; i++) t.c.ride(3, 7, 100, 12 + i * 3); // over several ranges (the span is 5)
  t.c.ride(4, 8, 2, 22);
  const reads = t.c.chain.logs;
  let left = 2;
  t.c.chain.logs = async (...a) => (left-- > 0 ? reads(...a) : Promise.reject(new Error("the chain didn't answer")));
  await assert.rejects(t.xp.tick());
  assert.equal(t.xp.of(7).xp, 1000, "half read: nothing of it shows yet");
  assert.deepEqual(credits(t.db), []);
  t.c.chain.logs = reads;
  const again = t.reopen();
  await again.tick();
  const row = { account: 7, before: 1000, added: 400, after: 1400, level_before: levelForXp(1000), level_after: levelForXp(1400), why: '{"rideAlong":400}' };
  assert.deepEqual(credits(t.db), [row, { account: 8, before: 50, added: 2, after: 52, level_before: 1, level_after: 1, why: '{"rideAlong":2}' }]);
  for (const x of [again, t.reopen()]) await x.tick();
  t.db.prepare("UPDATE uxp_meta SET v = '' WHERE k IN ('cursor', 'extraCursor')").run(); // and everything read again
  await t.reopen().tick();
  assert.equal(t.reopen().of(7).xp, 1400);
  assert.equal(credits(t.db).length, 2);
  // what comes after is counted as it comes, and is no part of the record
  t.c.ride(3, 7, 30, 25);
  const x = t.reopen();
  await x.tick();
  assert.deepEqual([x.of(7).xp, x.credited(7)], [1430, 400]);
  assert.equal(x.withoutCredit(7).xp, 1030);
});

test("extra xp: a build without it can run in between: what it missed is read afterwards, its own awards not twice", async () => {
  const t = setup();
  t.c.award(7, 60, 11);
  t.c.ride(3, 7, 10, 12);
  await t.xp.tick();
  t.c.award(7, 5, 20);
  t.c.ride(3, 7, 7, 21);
  // the older build: it counted the award and moved the one cursor it knows
  t.db.prepare("UPDATE uxp_chain SET xp = 65, n = 2, block = 20, ix = (SELECT MAX(ix) + 100 FROM uxp_chain) WHERE account = 7").run();
  t.db.prepare("UPDATE uxp_meta SET v = '21' WHERE k = 'cursor'").run();
  const back = t.reopen();
  await back.tick();
  assert.deepEqual([back.of(7).chain, back.of(7).extra], [65, 17]);
});

test("extra xp: start levels and past challenges are counted but left out; putting either in is one word, and is recorded", async () => {
  const t = setup();
  t.c.adopt(3, 7, 50, 11);
  t.c.adopt(4, 8, 0, 11); // adopted with no start level
  t.c.raise([[3, 200], [4, 450]], 13); // an upgrade's: to who adopted each
  t.c.challenge(7, 4500, 14);
  t.c.ride(3, 7, 10, 15);
  await t.xp.tick();
  assert.equal(t.xp.of(7).xp, 10);
  assert.equal(t.xp.of(8).xp, 0);
  t.c.challenge(7, 300, 20); // from now on a challenge counts
  await t.xp.tick();
  assert.deepEqual(t.xp.extraBy(7), { rideAlong: 10, challenge: 300 });
  // the owner says start levels count too: the next start gives them, once, and says so
  const on = t.reopen({ extra: { ...EXTRA_XP, start: { past: true, now: true } } });
  assert.equal(on.of(7).xp, 310, "not before it is put in force");
  await on.tick();
  assert.deepEqual([on.of(7).xp, on.of(8).xp], [560, 450]);
  assert.deepEqual([on.credited(7), on.credited(8)], [260, 450]);
  await on.tick();
  assert.equal(on.of(7).xp, 560);
  // a table that would take XP away is refused: everyone keeps what they have
  const off = t.reopen();
  await off.tick();
  assert.deepEqual([off.of(7).xp, off.of(8).xp], [560, 450]);
});

test("extra xp: born at zero's one-time move takes birth XP off Sendlings, never off a player; a new adoption gives none", async () => {
  const t = setup();
  const [quiet, played] = [101n, 102n];
  t.c.adopt(quiet, 7, 2450, 11); // adopted before born at zero, never played with
  t.c.adopt(played, 7, 800, 11);
  t.c.ride(played, 7, 30, 12);
  await t.xp.tick();
  const before = t.xp.of(7);
  assert.equal(before.extra, 30, "only what its Sendling earned");
  // the move (SendlingZeroStartInit): one event per Sendling put back to 0 XP; the counter never reads it
  const ZERO = keccakId("SendlingBornAtZero(uint256,uint256,uint8)").toLowerCase();
  assert.ok(!Object.values(EXTRA_EVENTS).includes(ZERO));
  t.c.logs.push({ topics: [ZERO, zeroPadValue(toBeHex(quiet), 32)], data: AbiCoder.defaultAbiCoder().encode(["uint256", "uint8"], [2450, 8]), blockNumber: toBeHex(13), logIndex: toBeHex(900), transactionHash: "0x" + "9".repeat(64), removed: false });
  t.c.adopt(103n, 7, 0, 14); // a Sendling adopted now: no start XP at all
  t.c.head = 14;
  await t.xp.tick();
  const after = t.xp.of(7);
  assert.deepEqual([after.xp, after.level, after.extra], [before.xp, before.level, 30], "the player's level is where it was");
  assert.ok(t.c.reads.length > 0);
});

test("extra xp: every way the contracts give a Sendling XP is known here, and every event is the contracts' own", () => {
  const sol = ["LibSendling", "LibWorkshop"].map((f) => readFileSync(path.join(ROOT, "contracts", "sendlings", "libraries", `${f}.sol`), "utf8")).join("\n") + readFileSync(path.join(ROOT, "contracts", "seasons", "libraries", "LibSeasons.sol"), "utf8");
  const reasons = [...sol.matchAll(/bytes32 internal constant XP_[A-Z_]+ = "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(reasons.sort(), Object.keys(SENDLING_REASONS).sort());
  for (const k of Object.values(SENDLING_REASONS)) assert.ok(k === null || Object.hasOwn(EXTRA_XP, k), String(k));
  const names = { rode: "SendlingRideSettled", xp: "SendlingXp", fed: "SendlingTreatFed", dropped: "SendlingXpDropClaimed", adopted: "SendlingAdopted", built: "WorkshopBuildDelivered", challenge: "SeasonChallengeClaimed" };
  assert.deepEqual(Object.keys(names).sort(), Object.keys(EXTRA_EVENTS).sort());
  for (const [k, name] of Object.entries(names)) {
    const args = new RegExp(`event ${name}\\(([^)]*)\\)`).exec(sol)[1];
    assert.equal(EXTRA_EVENTS[k], keccakId(`${name}(${args.split(",").map((a) => a.trim().split(/\s+/)[0]).join(",")})`).toLowerCase(), name);
  }
});

test("extra xp: a page from before it is told its level without the past's XP, so it celebrates nothing; this build's page gets it all", async () => {
  const t = setup();
  t.c.award(7, 1000, 11);
  t.c.ride(3, 7, 400, 12);
  await t.xp.tick();
  const m = { xp: t.xp, clock: t.clock, limit: () => true, sessions: fakeSessions(), facts: fakeFacts() };
  const ask = async (q) => {
    let body = "";
    const res = { writeHead: () => res, setHeader: () => {}, end: (b) => ((body = String(b ?? "")), res) };
    await metaRoute(m, Object.assign(reqAs(7), { method: "GET" }), res, new URL(`http://x/api/rh/meta/xp${q}`));
    return JSON.parse(body).me;
  };
  const old = await ask("");
  assert.deepEqual([old.xp, old.level], [1000, levelForXp(1000)]);
  const now = await ask("?v=2");
  assert.deepEqual([now.xp, now.level, now.credited, now.extra], [1400, levelForXp(1400), 400, 400]);
  assert.match(readFileSync(path.join(ROOT, "game", "public", "js", "meta", "uxp.js"), "utf8"), /rhApi\("meta\/xp\?v=2"\)/);
});

test("universe xp: the scores pay a fixed XP up to each kind's daily cap; a guest, or a kind not in the table, gets nothing", () => {
  const t = setup();
  const { xp: each, cap } = SCORE_XP.ring;
  let paid = 0;
  for (let i = 0; i < cap + 5; i++) paid += t.xp.score(7, "ring");
  assert.equal(paid, each * cap, "capped a day");
  assert.equal(t.xp.score(7, "ring"), 0);
  assert.deepEqual(t.xp.today(7).ring, { n: cap + 6, xp: each * cap, cap });
  t.clock.advance(86_400_000); // a new UTC day
  assert.equal(t.xp.score(7, "ring"), each);
  assert.equal(t.xp.score(0, "ring"), 0, "a guest");
  assert.equal(t.xp.score(7, "points"), 0, "not a kind");
  assert.equal(t.xp.score(7, "constructor"), 0, "only the table's own keys");
  assert.equal(t.xp.of(7).scores, each * cap + each);
  for (const [kind, rule] of Object.entries(SCORE_XP)) {
    assert.ok(Number.isInteger(rule.xp) && rule.xp > 0 && Number.isInteger(rule.cap) && rule.cap > 0, kind);
    for (let i = 0; i < rule.cap; i++) t.xp.score(9, kind);
    assert.equal(t.xp.score(9, kind), 0, `${kind}: past its cap`);
  }
  assert.equal(t.xp.of(9).scores, Object.values(SCORE_XP).reduce((s, r) => s + r.xp * r.cap, 0));
});

test("universe xp: every kind of the table is paid by the module that keeps that score", () => {
  const src = Object.fromEntries(["rings", "progress", "ski", "golf", "circuit", "sports", "peak", "party", "quirks", "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skate", "kitworlds"].map((f) => [f, readFileSync(path.join(HERE, "..", `${f}.mjs`), "utf8")]));
  const payer = { ring: "rings", star: "progress", skiRun: "ski", skiTrick: "ski", golfRound: "golf", circuitLap: "circuit", sportsWin: "sports", baseJump: "peak", partyCatch: "party", quirkFind: "quirks", huntComplete: "quirks", colosseumMatch: "colosseum", colosseumWin: "colosseum", racingLap: "racing", skiingRun: "skiing", surfingWave: "surfing", climbTop: "climbing", royaleMatch: "royale", royaleWin: "royale", arenaMatch: "royale", arenaWin: "royale", skateLine: "skate", skateSession: "skate", skateWin: "skate", kitStep: "kitworlds", kitQuest: "kitworlds" };
  assert.deepEqual(Object.keys(payer).sort(), Object.keys(SCORE_XP).sort(), "every kind has its module");
  for (const [kind, f] of Object.entries(payer)) assert.match(src[f], new RegExp(`score\\([^)]*"${kind}"`), `${f}.mjs pays ${kind}`);
  const index = readFileSync(path.join(HERE, "..", "index.mjs"), "utf8");
  for (const fn of ["createRingRace", "createProgress", "createSki", "createGolf", "createCircuit", "createSports", "createPeak", "createParties", "createQuirkHunt", "createColosseum", "createRacing", "createSkiing", "createSurfing", "createClimbing", "createRoyale", "createSkate", "createKitWorlds"]) assert.match(index, new RegExp(`${fn}\\(\\{[^\\n]*\\bscore\\b`), `${fn} is given the score hook`);
});

test("universe xp: the switch floors every Send ID at the higher of its on-chain level and its save's old level, once", async () => {
  const t = setup({ accounts: 3, levels: { 1: 12, 2: 3, 3: 1 }, saved: async () => new Map([[2, 7], [3, 2]]) });
  assert.equal(await t.xp.floorAll(), true);
  assert.equal(t.xp.of(1).level, 12, "its on-chain level");
  assert.equal(t.xp.of(2).level, 7, "its save's old level, higher than the chain's");
  assert.equal(t.xp.of(3).level, 2);
  // the XP climbs past a floor; a floor never lowers it
  t.c.award(3, xpForLevel(5), 11);
  await t.xp.tick();
  assert.equal(t.xp.of(3).level, 5);
  // once: a second run changes nothing, even if the chain says more now
  t.c.levels[1] = 40;
  await t.xp.floorAll();
  assert.equal(t.xp.of(1).level, 12);
  // a Send ID made after the switch: its on-chain level then, once
  t.c.accounts = 4;
  t.c.levels[4] = 6;
  assert.equal((await t.xp.ensure(4)).level, 6);
  t.c.levels[4] = 30;
  assert.equal((await t.xp.ensure(4)).level, 6, "floored once");
  // when the game first knew a Send ID (a world report counts by it, kitworlds.mjs): kept, never moved; null if never seen
  const seen = t.xp.seenAt(4);
  assert.equal(typeof seen, "number");
  await t.xp.ensure(4);
  assert.equal(t.xp.seenAt(4), seen);
  assert.equal(t.xp.seenAt(999), null);
});

test("universe xp: the switch waits when the chain can't be read (nobody floored at a guess)", async () => {
  const t = setup({ accounts: 2, levels: { 1: 12 } });
  t.c.down = true;
  assert.equal(await t.xp.floorAll(), false);
  assert.equal(t.xp.of(1).level, 1);
  t.c.down = false;
  assert.equal(await t.xp.floorAll(), true);
  assert.equal(t.xp.of(1).level, 12);
});

test("universe xp: the saves' old levels, opened with the save's keyring and matched to Send IDs", async () => {
  const save = tmpDir("uxp-save-");
  const keys = openKeyring(keyDirOf(save));
  const put = (dir, name, body) => (mkdirSync(path.join(save, ...dir), { recursive: true }), writeFileSync(path.join(save, ...dir, name), sealText(keys, JSON.stringify(body))));
  const w1 = "0x" + "1".repeat(40), w2 = "0x" + "2".repeat(40), w3 = "0x" + "3".repeat(40);
  put(["visitors", "saves"], `${w1}.json`, { xp: 550, saveId: DIAMOND }); // level 3
  put(["visitors", "saves"], `${w2}.json`, { xp: 199 }); // level 1 (no Send ID either)
  put(["players"], `${w3}.json`, { xp: 2000, saveId: "0xOLD" }); // an earlier world's
  put(["players"], "acct-5.json", { xp: 1100, saveId: DIAMOND }); // level 4 (200 + 350 + 500 = 1050)
  writeFileSync(path.join(save, "players", "acct-6.json"), "not sealed, not JSON");
  const wallets = { [w1]: 4, [w3]: 9 };
  const out = await savedLevels({ saveDir: save, keys, accountOf: async (w) => BigInt(wallets[w] ?? 0), saveId: DIAMOND });
  assert.deepEqual([...out].sort(), [[4, 3], [5, 4]]);
  assert.equal(legacyLevel(0), 1);
  assert.equal(legacyLevel(199), 1);
  assert.equal(legacyLevel(200), 2);
  assert.equal(legacyLevel(549), 2);
  assert.equal(legacyLevel(550), 3);
});

test("universe xp: no page can raise a level: the world takes no level or Send Power from a client's frames", async () => {
  const clock = clockAt();
  const s = store(clock);
  const levels = { 7: { level: 3, title: "Fresh Sender" } };
  const xp = { plate: (a) => levels[a] ?? null, ensure: async (a) => levels[a] ?? null };
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, xp, badgeOf: async () => null });
  try {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(7));
    ws.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0, lv: { level: 380, title: "Sender Singularity 🌌" }, power: { points: 1e12, level: 380 }, badge: { site: "sendrh.com", points: 1e12 } });
    ws.msg({ t: "look", lv: { level: 380 }, power: { points: 1e12 }, badge: { points: 1e12 } });
    await world.refreshLooks();
    const b = fakeSocket();
    await world.connect(b, reqAs(8));
    b.msg({ t: "hello", v: 1, region: "town", p: [1, 0, 1], ry: 0 });
    const seen = b.last("welcome").players.find((p) => p.account === 7);
    assert.deepEqual(seen.lv, { level: 3, title: "Fresh Sender" });
    assert.equal(seen.badge, undefined);
    assert.equal(seen.power, undefined);
    assert.deepEqual(pl.lv, { level: 3, title: "Fresh Sender" });
  } finally {
    world.stop();
    s.close();
  }
});

// --- season XP and the Starter Pass move with the overall XP (owner, 2026-12-14), from the switch on ------------------

/** The chain's seasonServerCredit as the contract runs it: operator rows, each ref once, a day cap, house accounts nothing. */
function seasonChain(t, { cap = 6000, house = [], season = 1 } = {}) {
  const ch = { seen: new Set(), paid: new Map(), credited: new Map(), sends: [], fail: null, lose: false, cap, season };
  const dayNo = () => Math.floor(t.clock() / 86_400_000);
  const base = t.c.chain;
  Object.assign(base, {
    deployed: async (fn) => fn === "seasonServerCredit",
    view: async (fn, args) => {
      if (fn === "seasonNow") return [BigInt(ch.season), 1n, 0n, 0n];
      if (fn === "seasonServerCreditRefSeen") return ch.seen.has(args[0]);
      if (fn === "seasonServerCreditToday") return { paid: BigInt(ch.paid.get(`${Number(args[0])}:${dayNo()}`) ?? 0), cap: BigInt(ch.cap) };
      if (fn === "rhAccount") return { flags: BigInt(house.includes(Number(args[0])) ? 16 : 0) };
      if (fn === "rhAccountCount") return BigInt(t.c.accounts);
      if (fn === "rhPoints") return { level: 1n };
      throw new Error("no " + fn);
    },
    send: async (fn, [s, rows]) => {
      assert.equal(fn, "seasonServerCredit");
      if (ch.fail) throw new Error(ch.fail);
      assert.equal(Number(s), ch.season, "posted in the season running now");
      ch.sends.push(rows.map((r) => [Number(r[0]), Number(r[1])]));
      for (const [account, amount, ref] of rows) {
        if (ch.seen.has(ref)) continue;
        ch.seen.add(ref);
        if (house.includes(Number(account))) continue;
        const k = `${Number(account)}:${dayNo()}`;
        const room = Math.max(0, ch.cap - (ch.paid.get(k) ?? 0));
        const got = Math.min(Number(amount), room);
        ch.paid.set(k, (ch.paid.get(k) ?? 0) + got);
        ch.credited.set(Number(account), (ch.credited.get(Number(account)) ?? 0) + got);
      }
      if (ch.lose) throw new Error("the receipt never came"); // (it landed; this server never heard)
      return "0xhash";
    },
    receipt: async () => ({ status: 1 }),
  });
  return ch;
}

test("season xp: what counts (SEASON_XP) and what never does, each with its reason; the chain's own part and challenges already are season XP", () => {
  assert.deepEqual(Object.keys(SEASON_XP).sort(), ["drop", "score", "treat", "workshop"]);
  assert.deepEqual(Object.keys(SEASON_LEFT_OUT).sort(), ["chain", "challenge", "rideAlong", "start"]);
  for (const k of Object.keys(EXTRA_XP)) assert.ok(Object.hasOwn(SEASON_XP, k) !== Object.hasOwn(SEASON_LEFT_OUT, k), `${k}: posted or left out, never both`);
  const sol = readFileSync(path.join(ROOT, "contracts", "sendrh", "libraries", "LibRhPoints.sol"), "utf8");
  assert.match(sol, /_season\(account, amount\)/, "every paid award is season XP already (LibRhPoints' hook)");
  const fac = readFileSync(path.join(ROOT, "contracts", "seasons", "SeasonsFacet.sol"), "utf8");
  assert.match(fac, /LibSeasons\.credit\(season, account, c\.xp\)/, "a challenge is season XP already");
});

test("season xp: only what's earned after the switch; scores and treats, drops and builds, never ride-along, challenges, start levels or the chain's awards", async () => {
  const t = setup({ accounts: 9 });
  const early = t.clock() - 60_000;
  assert.equal(t.xp.score(7, "ring", early), SCORE_XP.ring.xp, "an overall score from before the switch");
  t.c.treat(4, 7, 200, 11);
  t.c.drop(5, 7, 300, 11);
  await t.xp.tick(); // the switch's block: the head now (11)
  assert.equal(t.xp.seasonOf(7).earned, 0, "nothing from before the switch");
  t.clock.advance(1000);
  t.xp.score(7, "ring");
  t.xp.score(7, "golfRound");
  t.c.treat(4, 7, 50, 12);
  t.c.drop(5, 7, 70, 12);
  t.c.build(6, 7, 80, 13);
  t.c.ride(3, 7, 400, 13);
  t.c.challenge(7, 500, 14);
  t.c.award(7, 1000, 14);
  t.c.adopt(8, 7, 900, 14);
  await t.xp.tick();
  assert.equal(t.xp.seasonOf(7).earned, SCORE_XP.ring.xp + SCORE_XP.golfRound.xp + 50 + 70 + 80);
  await t.xp.tick();
  assert.equal(t.xp.seasonOf(7).earned, SCORE_XP.ring.xp + SCORE_XP.golfRound.xp + 200, "read again: never twice");
  for (let i = 0; i < SCORE_XP.golfRound.cap + 2; i++) t.xp.score(7, "golfRound");
  assert.equal(t.xp.seasonOf(7).earned, SCORE_XP.ring.xp + SCORE_XP.golfRound.xp * SCORE_XP.golfRound.cap + 200, "a score's own daily cap holds");
  assert.equal(t.xp.score(0, "ring"), 0, "a guest: nothing");
});

test("season xp: each post written before it goes and sent once (its ref), the day cap carried to the next day, house accounts never sent, a lost answer never posts twice", async () => {
  const t = setup({ accounts: 9 });
  const ch = seasonChain(t, { cap: 30, house: [8] });
  await t.xp.tick();
  t.clock.advance(1000);
  t.xp.score(7, "ring"); // 10
  t.xp.score(7, "star"); // 15
  t.xp.score(8, "ring"); // the house's
  assert.equal(await t.xp.postSeason(), 1);
  assert.deepEqual(ch.sends, [[[7, 25]]], "the house account's isn't sent");
  assert.deepEqual(t.xp.seasonOf(8), { earned: 10, posted: 0, pending: 0, house: 10 });
  assert.equal(await t.xp.postSeason(), 0, "nothing more owed");
  t.xp.score(7, "star"); // 15 more: 5 fits today's cap of 30
  assert.equal(await t.xp.postSeason(), 1);
  assert.deepEqual(ch.sends.at(-1), [[7, 5]]);
  assert.equal(await t.xp.postSeason(), 0, "the day is full");
  t.clock.advance(86_400_000);
  assert.equal(await t.xp.postSeason(), 1, "the rest goes the next day");
  assert.deepEqual(ch.sends.at(-1), [[7, 10]]);
  assert.equal(ch.credited.get(7), 40);
  assert.deepEqual(t.xp.seasonOf(7), { earned: 40, posted: 40, pending: 0, house: 0 });
  // the chain took it but the answer was lost: kept as pending, found landed, never sent again
  t.xp.score(7, "ring");
  ch.lose = true;
  await assert.rejects(t.xp.postSeason(), /receipt/);
  ch.lose = false;
  assert.equal(t.xp.seasonOf(7).pending, 10);
  const sends = ch.sends.length;
  assert.equal(await t.xp.postSeason(), 0);
  assert.equal(ch.sends.length, sends, "landed already: not sent again");
  assert.deepEqual(t.xp.seasonOf(7), { earned: 50, posted: 50, pending: 0, house: 0 });
  // refused before it went (paused): sent again later with the same ref
  t.xp.score(7, "ring");
  ch.fail = "paused";
  await assert.rejects(t.xp.postSeason(), /paused/);
  ch.fail = null;
  assert.equal(await t.xp.postSeason(), 1);
  assert.equal(ch.credited.get(7), 60);
  // each post's ref is (account, day, its number that day)
  assert.equal(seasonRef(7, "2026-10-29", 0), seasonRef(7, "2026-10-29", 0));
  assert.notEqual(seasonRef(7, "2026-10-29", 0), seasonRef(7, "2026-10-29", 1));
  assert.notEqual(seasonRef(7, "2026-10-29", 0), seasonRef(7, "2026-10-30", 0));
});

test("season xp: a chain without the module, or before season 1, is posted nothing (it waits)", async () => {
  const t = setup({ accounts: 9 });
  const ch = seasonChain(t, { season: 0 });
  await t.xp.tick();
  t.clock.advance(1000);
  t.xp.score(7, "ring");
  assert.equal(await t.xp.postSeason(), 0);
  t.c.chain.deployed = async () => false;
  ch.season = 1;
  assert.equal(await t.xp.postSeason(), 0);
  assert.equal(ch.sends.length, 0);
  t.c.chain.deployed = async (fn) => fn === "seasonServerCredit";
  assert.equal(await t.xp.postSeason(), 1, "once it's cut in, what was owed goes");
});

test("starter pass: the saves' page XP at the switch (at most the whole pass) plus the overall XP since; claims kept for good; one first seen later starts at 0", async () => {
  const saves = new Map([
    [1, { xp: 5000, claimed: [1, 2, 3] }],
    [2, { xp: 99_999, claimed: [] }],
  ]);
  const clock = clockAt();
  const db = openStore(tmpDir("uxp-pass-"));
  const c = fakeChain({ accounts: 2 });
  const xp = createUniverseXp({ db, chain: c.chain, clock, savedPass: async () => saves, intervalMs: 60_000 });
  c.award(1, 700, 11);
  assert.equal(xp.pass(1), null, "before the switch the page counts it");
  await xp.tick();
  await xp.floorAll();
  await xp.passAll();
  assert.deepEqual(xp.pass(1), { xp: 5000, open: 4, into: 200, step: PASS_STEP, tiers: 30, claimed: [1, 2, 3] }, "the overall XP from before isn't pass XP");
  assert.equal(xp.pass(2).xp, PASS_STEP * 30, "at most the whole pass");
  c.award(1, 1300, 12);
  await xp.tick();
  xp.score(1, "golfRound");
  assert.equal(xp.pass(1).xp, 5000 + 1300 + SCORE_XP.golfRound.xp);
  assert.equal(xp.pass(1).open, 5);
  assert.equal(xp.claimPass(1, 6), null, "not reached");
  assert.deepEqual(xp.claimPass(1, 5).claimed, [1, 2, 3, 5]);
  assert.deepEqual(xp.claimPass(1, 2).claimed, [1, 2, 3, 5], "claimed before: as it is");
  assert.equal(xp.claimPass(1, 0), null);
  assert.equal(xp.claimPass(1, 31), null);
  assert.equal(xp.claimPass(1, "5; drop"), null);
  // one first seen after the switch: its save's page XP isn't counted
  c.accounts = 3;
  c.award(3, 500, 13);
  await xp.tick();
  await xp.ensure(3);
  assert.equal(xp.pass(3).xp, 0);
  c.award(3, 1250, 14);
  await xp.tick();
  assert.deepEqual([xp.pass(3).xp, xp.pass(3).open], [1250, 1]);
  // a new world: the pass keeps what it had, and counts on
  const had = xp.pass(1).xp;
  c.world = { diamond: "0x" + "9".repeat(40), startBlock: 100 };
  c.head = 100;
  await xp.tick();
  assert.equal(xp.pass(1).xp, had, "kept across a new world");
  assert.deepEqual(xp.pass(1).claimed, [1, 2, 3, 5]);
  c.award(1, 1200, 101);
  await xp.tick();
  assert.equal(xp.pass(1).xp, had + 1200);
});

test("starter pass: the saves' passes are read like their levels: the highest page XP of a Send ID's saves (capped) and every tier any of them claimed", async () => {
  const dir = tmpDir("uxp-pass-saves-");
  const keys = openKeyring(keyDirOf(dir));
  const put = (sub, name, save) => {
    mkdirSync(path.join(dir, sub), { recursive: true });
    writeFileSync(path.join(dir, sub, name), sealText(keys, JSON.stringify(save)));
  };
  const w = "0x" + "a".repeat(40);
  put(path.join("visitors", "saves"), `${w}.json`, { xp: 2600, meta: { pass: { 1: 1, 2: 1 } } });
  put("players", "acct-5.json", { xp: 900, meta: { pass: { 1: 1, 4: 1, 40: 1, x: 1 } } });
  put("players", "acct-6.json", { xp: 10_000_000, meta: { pass: {} } });
  const got = await savedPasses({ saveDir: dir, keys, accountOf: async (x) => (x === w ? 5n : 0n) });
  assert.deepEqual(got.get(5), { xp: 2600, claimed: [1, 2, 4] });
  assert.deepEqual(got.get(6), { xp: PASS_STEP * 30, claimed: [] });
});

test("starter pass: the page reads it from the server for a Send ID, claims through it, and keeps a guest's its own", async () => {
  const t = setup({ accounts: 9 });
  await t.xp.tick();
  await t.xp.floorAll();
  await t.xp.passAll();
  t.c.award(7, 2500, 12);
  await t.xp.tick();
  const m = { xp: t.xp, clock: t.clock, limit: () => true, sessions: fakeSessions(), facts: fakeFacts() };
  const call = async (method, url, body) => {
    let out = "", code = 200;
    const res = { writeHead: (c) => ((code = c), res), setHeader: () => {}, end: (b) => ((out = String(b ?? "")), res) };
    const req = Object.assign(body === undefined ? {} : Readable.from([Buffer.from(JSON.stringify(body))]), reqAs(7), { method, headers: { ...reqAs(7).headers, "content-type": "application/json" } });
    try {
      await metaRoute(m, req, res, new URL(`http://x${url}`));
    } catch (e) {
      return { code: e.status ?? 500, body: { error: e.message } };
    }
    return { code, body: JSON.parse(out || "{}") };
  };
  const me = (await call("GET", "/api/rh/meta/xp?v=2")).body.me;
  assert.deepEqual([me.pass.xp, me.pass.open], [2500, 2]);
  assert.deepEqual((await call("POST", "/api/rh/meta/pass/claim", { tier: 2 })).body.pass.claimed, [2]);
  assert.equal((await call("POST", "/api/rh/meta/pass/claim", { tier: 3 })).code, 409);
  const page = readFileSync(path.join(ROOT, "game", "public", "js", "engine", "meta.js"), "utf8");
  assert.match(page, /myLevel\(\)\?\.pass/, "a Send ID's pass is the server's");
  assert.match(page, /rhApi\("meta\/pass\/claim"/, "and its claims are kept there");
  assert.match(page, /Math\.floor\(P\.xp \/ PASS_STEP\)/, "a guest's is the page's own");
});
