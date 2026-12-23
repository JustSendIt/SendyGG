/**
 * The operator's chores (duties.mjs) and the account doors that landed with
 * rhAccounts: rechecks on unlinks and sales, proposal deadlines, probation,
 * level-ups, founders' invite posts; invite codes, link offers and unlinks.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, ZeroHash, verifyTypedData } from "ethers";
import { inviteKey, normInviteCode, raceWeek, raceWeekEnd, spaceId } from "../glue.mjs";
import { CALLS_PER_ACCOUNT, HOPS_PER_ACCOUNT, SETTLE_MAX_AGE, SETTLE_MIN_STEPS, VOTER_RECHECK_LEAD } from "../duties.mjs";
import { DUTY_DAY_MAX, DUTY_SHARE, OPERATOR_FLOOR } from "../purse.mjs";
import { harness } from "./harness.mjs";

async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  h.stub.emitLog("RhWalletLinked", [account, w.address]);
  const c = h.client();
  await h.walletSignIn(c, w);
  return { w, c, account };
}
const sent = (h, fn) => h.stub.st.broadcast.filter((t) => t.data !== "0x" && h.stub.iface.parseTransaction({ data: t.data })?.name === fn);

test("duties: an unlinked wallet or a sale rechecks the account's places, sending only when it no longer stands", async () => {
  const h = await harness();
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bob");
    const st = h.stub.st;
    st.places.set(`1:3:${a.account}`, { verified: true, holds: false }); // community 3: sold below the floor
    st.places.set(`2:5:${a.account}`, { verified: true, holds: true }); // squad 5: still holds
    st.places.set(`1:3:${b.account}`, { verified: true, holds: true });
    await h.n.indexer.tick();
    await h.n.duties.tick(); // the first pass only notes where sales start
    h.stub.emitLog("RhWalletUnlinked", [a.account, Wallet.createRandom().address]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    const re = sent(h, "rhRecheck");
    assert.equal(re.length, 1, "one send: the place it lost; the squad it still holds cost nothing");
    assert.equal(h.stub.iface.parseTransaction({ data: re[0].data }).args[1], BigInt(spaceId(1, 3)));
    assert.equal(st.places.get(`1:3:${a.account}`).verified, false);
    // a sale of the gate token from a member's wallet
    st.places.get(`1:3:${b.account}`).holds = false;
    h.stub.tokenTransfer(h.stub.sendToken, b.w.address, Wallet.createRandom().address, 5n);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    assert.equal(sent(h, "rhRecheck").length, 2);
    assert.equal(st.places.get(`1:3:${b.account}`).verified, false);
    // and the member hears of it from the event (N2)
    await h.n.indexer.tick();
    assert.ok((await b.c.get("/api/rh/notifications")).body.items.some((n) => /verified place in a community was paused/.test(n.text)));
    // a transfer from a wallet nobody tracks asks nothing
    h.stub.tokenTransfer(h.stub.sendToken, Wallet.createRandom().address, b.w.address, 5n);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhRecheck").length, 2);
  } finally {
    await h.close();
  }
});

test("duties: proposals are settled at each deadline (draft, round 1, round 2), never before", async () => {
  const h = await harness();
  try {
    const a = await member(h, "cat");
    h.stub.st.proposals.set("7", { deadline: h.stub.now() + 72 * 3600, round: 1 });
    h.stub.emitLog("RhProposalCreated", [7n, 3n, a.account, ZeroHash]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    assert.equal(sent(h, "rhProposalResolve").length, 0, "not before its deadline");
    h.stub.timeTravel(72 * 3600 + 1);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhProposalResolve").length, 1, "round 1 settled at its deadline");
    await h.n.indexer.tick();
    await h.n.duties.tick();
    assert.equal(sent(h, "rhProposalResolve").length, 1, "round 2 runs its 48 h first");
    h.stub.timeTravel(48 * 3600 + 1);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhProposalResolve").length, 2);
    assert.ok(h.stub.st.proposals.get("7").resolvedAt > 0);
    assert.equal(h.n.duties.pending().proposals, 0, "done");
  } finally {
    await h.close();
  }
});

test("duties: probation is checked on a schedule and settled only when it changes", async () => {
  const h = await harness();
  try {
    const a = await member(h, "dee");
    h.stub.st.probation.set(a.account, 1); // holding
    h.stub.emitLog("RhBoughtOut", [a.account, a.w.address, 1n, h.stub.now() + 86400, 1n]);
    await h.n.indexer.tick();
    await h.n.duties.tick({ forceProbation: true });
    assert.equal(sent(h, "rhProbationCheck").length, 0);
    h.stub.st.probation.set(a.account, 2); // the hold time passed: cleared
    await h.n.duties.tick({ forceProbation: true });
    assert.equal(sent(h, "rhProbationCheck").length, 1);
    assert.equal(h.n.duties.pending().probation, 0);
  } finally {
    await h.close();
  }
});

test("duties: level-ups for accounts and squads, from the views; founders' invite posts", async () => {
  const h = await harness();
  try {
    const a = await member(h, "eve");
    const b = await member(h, "fay");
    h.stub.st.points.set(a.account, 250n);
    h.stub.emitLog("RhPointsAwarded", [a.account, ZeroHash, ZeroHash, 250n, 250n, 100n]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    h.stub.emitLog("RhPointsAwarded", [a.account, ZeroHash, ZeroHash, 1n, 1n, 100n]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    const ups = (await a.c.get("/api/rh/notifications")).body.items.filter((n) => n.icon === "⬆️");
    assert.deepEqual(ups.map((n) => n.text), ["You reached level 3: Rank 3"], "once per new level");
    // a squad's level-up reaches its members
    h.stub.emitLog("RhSquadCreated", [5n, a.account, "0x0000000000000000000000000000000000000000", 0, 0n]);
    h.stub.emitLog("RhSquadJoined", [5n, b.account, false]);
    h.stub.st.squadLevels.set("5", 2);
    h.stub.emitLog("RhSquadXp", [5n, b.account, ZeroHash, 10n, 300n]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    for (const who of [a, b]) assert.ok((await who.c.get("/api/rh/notifications")).body.items.some((n) => n.text === "Your squad reached level 2"));
    // invite posts
    h.stub.emitLog("RhCommunityInvite", [3n, a.account, 1]);
    await h.n.indexer.tick();
    const inv = (await a.c.get("/api/rh/invites")).body.invites;
    assert.equal(inv.length, 1);
    assert.deepEqual([inv[0].community, inv[0].founder, inv[0].kind], ["3", a.account, 1]);
  } finally {
    await h.close();
  }
});

test("accounts: an invite code signs RhInvite for the operator; link typed data; offers and unlinks for vouched accounts", async () => {
  const h = await harness();
  try {
    const st = h.stub.st;
    st.inviteGate = true;
    const code = "send-it-2026-rocket-pilots";
    assert.equal(normInviteCode(code), "SENDIT2026ROCKETPILOTS");
    st.codes.add(inviteKey(code).address.toLowerCase());
    const c = h.client();
    const base = { email: "g@x.io", username: "gus", password: "a long password", adult: true, terms: true };
    const wrong = await c.post("/api/rh/auth/register", { ...base, inviteCode: "not-a-code-at-all" });
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.refusal.name, "RhNeedInvite");
    const ok = await c.post("/api/rh/auth/register", { ...base, inviteCode: "Send It 2026 rocket pilots" }); // the site's normalising
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(st.codes.size, 0, "the code was spent");
    // a wallet to link: the typed data it signs matches the chain's digest
    const w = Wallet.createRandom();
    const td = await c.get(`/api/rh/account/link?wallet=${w.address}`);
    assert.equal(td.status, 200, JSON.stringify(td.body));
    assert.equal(td.body.primaryType, "RhLink");
    assert.equal(td.body.domain.name, "SendRH");
    assert.equal(td.body.message.account, String(ok.body.account));
    const sig = await w.signTypedData(td.body.domain, td.body.types, td.body.message);
    assert.equal(verifyTypedData(td.body.domain, td.body.types, td.body.message, sig), w.address);
    // offers and unlinks: the operator sends them for the vouched account (inside its new-account window)
    const off = await c.post("/api/rh/account/offer", { wallet: w.address });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual(st.offers.at(-1), { account: ok.body.account, wallet: w.address });
    assert.equal((await c.post("/api/rh/account/unlink", { wallet: w.address })).status, 200);
    assert.equal(st.unlinked.at(-1).wallet, w.address);
    // a wallet account has no such doors
    const g = await member(h, "hal");
    assert.equal((await g.c.post("/api/rh/account/offer", { wallet: w.address })).status, 400);
  } finally {
    await h.close();
  }
});

test("duties: Send Calls: their pairs observed every 15 chain minutes, calls and funded Sent Its settled when due, only when there is work", async () => {
  const h = await harness();
  try {
    const a = await member(h, "ivy");
    const b = await member(h, "jon");
    const pair = Wallet.createRandom().address;
    h.stub.emitLog("RhCallMade", [4n, a.account, h.stub.sendToken, pair, 0n, ZeroHash, 1n, false, BigInt(h.stub.now())]);
    h.stub.emitLog("RhHopped", [4n, b.account, a.account, true, true, 0n]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, 1, "the call's pair observed");
    assert.equal(sent(h, "rhSettleCall").length, 0, "nothing to settle: no send");
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, 1, "not again within 15 minutes");
    // a few intervals waiting an hour in: read (free), not worth a transaction yet
    h.stub.st.callSteps.set("4", 3);
    h.stub.st.hopSteps.set(`4:${b.account}`, 2);
    h.stub.timeTravel(3601);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, 2);
    assert.equal(sent(h, "rhSettleCall").length, 0, "3 steps after an hour: not due");
    assert.equal(sent(h, "rhSettleHop").length, 0);
    // SETTLE_MAX_AGE since the last settlement: due, whatever the steps
    h.stub.timeTravel(SETTLE_MAX_AGE);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleCall").length, 1);
    assert.equal(sent(h, "rhSettleHop").length, 1);
    // SETTLE_MIN_STEPS waiting: due at the next hourly read, however recent the last settlement
    h.stub.st.callSteps.set("4", SETTLE_MIN_STEPS);
    h.stub.timeTravel(3601);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleCall").length, 2);
    assert.equal(sent(h, "rhSettleHop").length, 1, "the Sent It's 0 steps: nothing");
    // a dead pair stops the cadence
    const observed = sent(h, "rhObserveMany").length;
    h.stub.emitLog("RhCallPairDead", [pair, true]);
    await h.n.indexer.tick();
    h.stub.timeTravel(3601);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, observed);
    assert.equal(h.n.duties.pending().calls, 0);
  } finally {
    await h.close();
  }
});

// --- the security review (2026-10-28) and the rules-fidelity items --------------------------------------

test("duties: every send counts against today's duty budget and its kind's share; under the operator's floor nothing goes", async () => {
  const h = await harness();
  try {
    const a = await member(h, "kay");
    const pair = Wallet.createRandom().address;
    h.stub.emitLog("RhCallMade", [5n, a.account, h.stub.sendToken, pair, 0n, ZeroHash, 1n, false, BigInt(h.stub.now())]);
    await h.n.indexer.tick();
    // the calls' share is used up: the observation waits (and nothing was sent)
    const day = new Date(h.clock()).toISOString().slice(0, 10);
    h.n.db.prepare("INSERT INTO operator_usage (what, day, count) VALUES ('duty:calls', ?, ?)").run(day, Math.floor(DUTY_DAY_MAX.local * DUTY_SHARE.calls));
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, 0);
    assert.ok(h.logs.some((l) => /budget for calls is used up/.test(l)));
    // another kind still has its share: a probation that clears is settled
    h.stub.st.probation.set(a.account, 2);
    h.stub.emitLog("RhBoughtOut", [a.account, a.w.address, 1n, h.stub.now(), 1n]);
    await h.n.indexer.tick();
    await h.n.duties.tick({ forceProbation: true });
    assert.equal(sent(h, "rhProbationCheck").length, 1);
    assert.equal(h.n.purse.used("duty").count, 1, "one duty send counted");
    // the next day the calls' share is back
    h.advance(24 * 3600_000);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhObserveMany").length, 1);
    // under the floor: no chore sends (Rocket Run's reveals keep what is left)
    h.stub.st.balance = OPERATOR_FLOOR.local - 1n;
    h.advance(31_000);
    h.stub.timeTravel(3600);
    const before = h.stub.st.broadcast.length;
    await h.n.duties.tick();
    assert.equal(h.stub.st.broadcast.length, before);
    assert.ok(h.logs.some((l) => /under its floor/.test(l)));
  } finally {
    await h.close();
  }
});

test("duties: calls and Sent Its kept up are capped per account", async () => {
  const h = await harness();
  try {
    const a = await member(h, "flood");
    const b = await member(h, "hopper");
    for (let i = 1; i <= CALLS_PER_ACCOUNT + 5; i++) h.stub.emitLog("RhCallMade", [BigInt(i), a.account, h.stub.sendToken, Wallet.createRandom().address, 0n, ZeroHash, 0n, false, BigInt(h.stub.now())]);
    await h.n.indexer.tick();
    assert.equal(h.n.duties.pending().calls, CALLS_PER_ACCOUNT, "the rest of a's calls are not kept up by the server");
    for (let i = 1; i <= CALLS_PER_ACCOUNT + 5; i++) h.stub.emitLog("RhHopped", [BigInt(i), b.account, a.account, true, true, 0n]);
    await h.n.indexer.tick();
    assert.equal(h.n.duties.pending().hops, CALLS_PER_ACCOUNT, "Sent Its on calls the server does not keep up are not kept either");
    const c = await member(h, "caller2");
    for (let i = 100; i < 100 + CALLS_PER_ACCOUNT; i++) h.stub.emitLog("RhCallMade", [BigInt(i), c.account, h.stub.sendToken, Wallet.createRandom().address, 0n, ZeroHash, 0n, false, BigInt(h.stub.now())]);
    for (let i = 100; i < 100 + CALLS_PER_ACCOUNT; i++) h.stub.emitLog("RhHopped", [BigInt(i), b.account, c.account, true, true, 0n]);
    await h.n.indexer.tick();
    assert.equal(h.n.duties.pending().hops, HOPS_PER_ACCOUNT, "at most HOPS_PER_ACCOUNT Sent Its per account");
  } finally {
    await h.close();
  }
});

test("duties: the Biggest Sender week is settled just after Monday 00:00 UTC, once, only when it pays someone; winners hear of it", async () => {
  const h = await harness();
  try {
    const a = await member(h, "winner");
    const b = await member(h, "second");
    const week = raceWeek(h.stub.now());
    h.stub.st.weeks.set(week, { standings: [{ account: a.account, score: 9000 }, { account: b.account, score: 4000 }] });
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleWeek").length, 0, "the week is not over");
    // to just after its end, on the chain's clock
    h.stub.timeTravel(raceWeekEnd(week) - h.stub.now() + 5);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleWeek").length, 1);
    assert.equal(h.stub.iface.parseTransaction({ data: sent(h, "rhSettleWeek")[0].data }).args[0], BigInt(week));
    await h.n.indexer.tick();
    const told = (await a.c.get("/api/rh/notifications")).body.items.find((n) => n.icon === "🏆");
    assert.match(told.text, /^Biggest Sender: you finished #1 this week with 9,000 XP\. Your prize: a 3× XP boost/);
    assert.ok((await b.c.get("/api/rh/notifications")).body.items.some((n) => /#2/.test(n.text)));
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleWeek").length, 1, "once");
    // a week nobody scored in costs nothing
    h.stub.timeTravel(7 * 86400);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleWeek").length, 1);
  } finally {
    await h.close();
  }
});

test("duties: decay is settled once a UTC day for accounts it would take from, and the bell says so", async () => {
  const h = await harness();
  try {
    const away = await member(h, "away");
    const here = await member(h, "here");
    for (const m of [away, here]) h.stub.emitLog("RhPointsAwarded", [m.account, ZeroHash, ZeroHash, 1n, 1n, 100n]);
    await h.n.indexer.tick();
    h.stub.st.decay.set(away.account, 480);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleDecay").length, 0, "settled through today by the award itself");
    h.stub.timeTravel(86400);
    await h.n.duties.tick();
    const settles = sent(h, "rhSettleDecay");
    assert.equal(settles.length, 1, "only the account that has something due");
    assert.equal(Number(h.stub.iface.parseTransaction({ data: settles[0].data }).args[0]), away.account);
    await h.n.indexer.tick();
    const told = (await away.c.get("/api/rh/notifications")).body.items.find((n) => n.icon === "📉");
    assert.equal(told.text, "Your on-chain XP counter decayed by 480 (0.8%; your level stays) — 4 days without checking in. Check in to stop it.");
    h.stub.st.decay.set(away.account, 100);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleDecay").length, 1, "once a day");
  } finally {
    await h.close();
  }
});

test("duties: a round's voters are re-read just before its deadline, so a sold slot's ballot does not stay in the tally", async () => {
  const h = await harness();
  try {
    const author = await member(h, "proposer");
    const kept = await member(h, "holder");
    const sold = await member(h, "seller");
    const cid = 6n;
    h.stub.st.proposals.set("12", { community: cid, deadline: h.stub.now() + 72 * 3600, round: 1 });
    h.stub.st.places.set(`1:${cid}:${kept.account}`, { verified: true, holds: true });
    h.stub.st.places.set(`1:${cid}:${sold.account}`, { verified: true, holds: true });
    h.stub.emitLog("RhProposalCreated", [12n, cid, author.account, ZeroHash]);
    h.stub.emitLog("RhProposalVoted", [12n, kept.account, 1n, 1]);
    h.stub.emitLog("RhProposalVoted", [12n, sold.account, 1n, 2]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    h.stub.st.places.get(`1:${cid}:${sold.account}`).holds = false; // sold after voting
    await h.n.duties.tick();
    assert.equal(sent(h, "rhRecheck").length, 0, "not before the last minutes of the round");
    h.stub.timeTravel(72 * 3600 - VOTER_RECHECK_LEAD + 30);
    await h.n.duties.tick();
    const re = sent(h, "rhRecheck");
    assert.equal(re.length, 1, "only the voter who no longer stands");
    assert.deepEqual(h.stub.iface.parseTransaction({ data: re[0].data }).args.map(String), [String(sold.account), String(spaceId(1, cid))]);
    assert.equal(h.stub.st.places.get(`1:${cid}:${sold.account}`).verified, false);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhRecheck").length, 1, "once per round");
    assert.equal(sent(h, "rhProposalResolve").length, 0, "the deadline itself has not come");
  } finally {
    await h.close();
  }
});

test("duties: every paying Sent It is kept up, funded or not; funding and crew seats follow their events", async () => {
  const h = await harness();
  try {
    const a = await member(h, "caller3");
    const b = await member(h, "unfunded");
    const c = await member(h, "notpaying");
    h.stub.emitLog("RhCallMade", [7n, a.account, h.stub.sendToken, Wallet.createRandom().address, 0n, ZeroHash, 1n, false, BigInt(h.stub.now())]);
    h.stub.emitLog("RhHopped", [7n, b.account, a.account, true, false, 0n]); // paying, not funded when made
    h.stub.emitLog("RhHopped", [7n, c.account, a.account, false, false, 0n]); // a second Sent It on the token: never pays
    await h.n.indexer.tick();
    assert.equal(h.n.duties.pending().hops, 1);
    h.stub.st.hopSteps.set(`7:${b.account}`, SETTLE_MIN_STEPS);
    h.stub.timeTravel(3601);
    await h.n.duties.tick();
    assert.equal(sent(h, "rhSettleHop").length, 1, "settled though it was not funded: the settle re-reads its funding");
    h.stub.emitLog("RhHopFunded", [7n, b.account, true, 10n ** 16n]);
    h.stub.emitLog("RhCrewSeat", [7n, b.account, true, 10n ** 16n]);
    await h.n.indexer.tick();
    const row = h.n.db.prepare("SELECT funded, crew FROM hops WHERE call = '7' AND account = ?").get(b.account);
    assert.deepEqual({ ...row }, { funded: 1, crew: 1 });
  } finally {
    await h.close();
  }
});

test("duties: a community's gate reset rechecks its members; a module's flag for review reaches the moderators' bell", async () => {
  const h = await harness();
  try {
    const m1 = await member(h, "gm1");
    const m2 = await member(h, "gm2");
    const mod = await member(h, "modbell");
    const st = h.stub.st;
    for (const m of [m1, m2]) {
      h.stub.emitLog("RhCommunityJoined", [9n, m.account, true, false]);
      st.places.set(`1:9:${m.account}`, { verified: true, holds: true });
    }
    await h.n.indexer.tick();
    await h.n.duties.tick();
    st.places.get(`1:9:${m2.account}`).holds = false; // the new gate is above what m2 holds
    h.stub.emitLog("RhCommunityGateReset", [9n, 1, 10n, 1, 1000n]);
    await h.n.indexer.tick();
    await h.n.duties.tick();
    const re = sent(h, "rhRecheck");
    assert.equal(re.length, 1, "only the member who no longer stands");
    assert.equal(Number(h.stub.iface.parseTransaction({ data: re[0].data }).args[0]), m2.account);
    // the review queue
    st.moderators.add(mod.w.address.toLowerCase());
    h.stub.emitLog("RhModeratorSet", [mod.w.address, true]);
    h.stub.emitLog("RhFlagForReview", [m1.account, ZeroHash, 1]);
    await h.n.indexer.tick();
    const bell = (await mod.c.get("/api/rh/notifications")).body.items.find((n) => n.icon === "🚩");
    assert.match(bell.text, /^For review: @gm1 was flagged by a module's trap inside a relayed move/);
    assert.equal((await m2.c.get("/api/rh/notifications")).body.items.filter((n) => n.icon === "🚩").length, 0, "moderators only");
  } finally {
    await h.close();
  }
});
