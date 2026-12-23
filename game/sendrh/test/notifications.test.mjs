/**
 * The bell: built from events (the catalogue), the site's throttles and buckets,
 * mutes, mark-read and clearing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface, Wallet } from "ethers";
import { fixedAbi } from "../abi.mjs";
import { createIndexer } from "../indexer.mjs";
import { NOTIF_KEEP, NOTIF_KEEP_SYSTEM, notifyLink } from "../notifications.mjs";
import { harness } from "./harness.mjs";
import { STUB_ABI } from "./stub-chain.mjs";

async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client();
  await h.walletSignIn(c, w);
  return { w, c, account };
}

test("bell: a reaction tells the post's author, by name, with a game link; never about your own doing", async () => {
  const h = await harness();
  try {
    const a = await member(h, "ada");
    const b = await member(h, "bo");
    const put = (await a.c.post("/api/rh/content", { kind: "post", text: "rate my rocket" })).body;
    await a.c.post("/api/rh/relay", { data: h.stub.postData(put) });
    await b.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialReact", [1n, false]) });
    await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialReact", [1n, true]) }); // her own post
    await h.n.indexer.tick();
    const bell = await a.c.get("/api/rh/notifications");
    assert.equal(bell.body.items.length, 1);
    const n = bell.body.items[0];
    assert.equal(n.text, "@bo reacted 🔥 to your post");
    assert.equal(n.kind, "social");
    assert.equal(n.href, "/p/1");
    assert.equal(n.actor, b.account);
    assert.equal(bell.body.unread, 1);
    // read, then clear
    assert.equal((await a.c.post("/api/rh/notifications/read", {})).body.marked, 1);
    assert.equal((await a.c.get("/api/rh/notifications")).body.unread, 0);
    assert.equal((await a.c.del(`/api/rh/notifications/${n.id}`)).body.cleared, 1);
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 0);
    // a re-read of the same logs never rings again, not even for a row cleared since (S12 of the 78d93b3 audit: a
    // replay brought cleared bells back unread)
    h.n.db.meta.set("cursor:local", "");
    await h.n.indexer.tick();
    await h.n.indexer.tick();
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 0, "the cleared row stays cleared");
    // and what happens after the replay rings as ever
    await b.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialReact", [1n, true]) });
    await h.n.indexer.tick();
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 1);
  } finally {
    await h.close();
  }
});

test("bell: notifyOnce (same text in 10 min, 3 per actor), mutes, and the three buckets", async () => {
  const h = await harness();
  try {
    const a = await member(h, "cal");
    const b = await member(h, "dot");
    const bell = h.n.bell;
    const row = (text, extra = {}) => ({ kind: "social", icon: "🔥", text, actor: b.account, ...extra });
    assert.equal(bell.notifyOnce(a.account, row("same words")), true);
    assert.equal(bell.notifyOnce(a.account, row("same words")), false, "the same text within 10 minutes");
    assert.equal(bell.notifyOnce(a.account, row("two")), true);
    assert.equal(bell.notifyOnce(a.account, row("three")), true);
    assert.equal(bell.notifyOnce(a.account, row("four")), false, "a fourth row from one actor in the window");
    h.advance(10 * 60_000 + 1);
    assert.equal(bell.notifyOnce(a.account, row("four")), true);
    // a muted actor never reaches the bell, and their rows leave it
    assert.equal((await a.c.post("/api/rh/mutes", { account: b.account })).status, 200);
    assert.deepEqual((await a.c.get("/api/rh/mutes")).body.muted, [b.account]);
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 0);
    const put = (await a.c.post("/api/rh/content", { kind: "post", text: "quiet please" })).body;
    await a.c.post("/api/rh/relay", { data: h.stub.postData(put) });
    await b.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialReact", [1n, false]) });
    await h.n.indexer.tick();
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 0);
    assert.equal((await a.c.post("/api/rh/mutes", { account: a.account })).status, 400, "not yourself");
    assert.equal((await a.c.del(`/api/rh/mutes/${b.account}`)).status, 200);
    // buckets: social keeps 50, everything else 200, and social volume never pushes out a level-up
    bell.notify(a.account, { kind: "levelup", icon: "⬆️", text: "Level 2!" });
    for (let i = 0; i < NOTIF_KEEP + 10; i++) bell.notify(a.account, { kind: "social", text: `s${i}` });
    for (let i = 0; i < NOTIF_KEEP_SYSTEM + 10; i++) bell.notify(a.account, { kind: "points", text: `p${i}` });
    const count = (k) => h.n.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account = ? AND kind = ?").get(a.account, k).n;
    assert.equal(count("social"), NOTIF_KEEP);
    assert.equal(count("points") + count("levelup"), NOTIF_KEEP_SYSTEM);
    assert.equal((await a.c.get("/api/rh/notifications")).body.items.length, 50, "the newest 50");
    // text is cut to 240, links are game paths only
    bell.notify(a.account, { kind: "alert", text: "x".repeat(300), href: "//evil.example/p" });
    const last = h.n.db.prepare("SELECT text, href FROM notifications WHERE account = ? ORDER BY id DESC LIMIT 1").get(a.account);
    assert.ok(!last.text.includes("x".repeat(20)), "the bell's text is encrypted at rest");
    assert.equal(h.n.keys.open(last.text).length, 240);
    assert.equal(last.href, null);
    assert.equal(notifyLink("/p/12?x=1#c"), "/p/12?x=1#c");
    assert.equal(notifyLink("javascript:alert(1)"), null);
    assert.equal(notifyLink("/p/<b>"), null);
  } finally {
    await h.close();
  }
});

test("bell + store: a proposal draft stays with its author until it opens; members hear of it; comment quotes", async () => {
  const h = await harness();
  try {
    const author = await member(h, "pam");
    const voter = await member(h, "quin");
    const outsider = await member(h, "rex");
    const cid = 4n;
    const draft = (await author.c.post("/api/rh/content", { kind: "proposal", title: "Lock the LP", body: "For a year." })).body;
    for (const who of [author, voter]) h.stub.emitLog("RhCommunityJoined", [cid, who.account, true, false]);
    h.stub.emitLog("RhProposalCreated", [9n, cid, author.account, draft.hash]);
    await h.n.indexer.tick();
    const mine = await author.c.get(`/api/rh/content/${draft.hash}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.held, true);
    assert.equal((await voter.c.get(`/api/rh/content/${draft.hash}`)).status, 404, "a draft is only its author's (P1)");
    h.stub.emitLog("RhProposalOpened", [9n, 2n, 1n, 1n, BigInt(h.stub.now() + 72 * 3600)]);
    await h.n.indexer.tick();
    const open = await outsider.c.get(`/api/rh/content/${draft.hash}`);
    assert.equal(open.status, 200);
    assert.equal(open.body.title, "Lock the LP");
    const told = (await voter.c.get("/api/rh/notifications")).body.items;
    assert.equal(told.length, 1);
    assert.equal(told[0].icon, "🗳️");
    assert.equal(told[0].href, `/community/${cid}`);
    assert.equal((await author.c.get("/api/rh/notifications")).body.items.length, 0, "not the author");
    assert.equal((await outsider.c.get("/api/rh/notifications")).body.items.length, 0, "not a member");
    // a withdrawn draft's words go
    const second = (await author.c.post("/api/rh/content", { kind: "proposal", title: "Second try", body: "" })).body;
    h.stub.emitLog("RhProposalCreated", [10n, cid, author.account, second.hash]);
    h.stub.emitLog("RhProposalWithdrawn", [10n]);
    await h.n.indexer.tick();
    assert.equal((await author.c.get(`/api/rh/content/${second.hash}`)).status, 410);
    // a comment's notice quotes its first 60 code points
    const post = (await author.c.post("/api/rh/content", { kind: "post", text: "gm" })).body;
    await author.c.post("/api/rh/relay", { data: h.stub.postData(post) });
    const words = "🚀".repeat(70);
    const cmt = (await voter.c.post("/api/rh/content", { kind: "comment", text: words })).body; // 140 UTF-16 units: a wall comment's limit is 300
    h.stub.emitLog("RhCommentCreated", [1n, 1n, voter.account, author.account, cmt.hash, cmt.bytes, []]);
    await h.n.indexer.tick();
    const n = (await author.c.get("/api/rh/notifications")).body.items[0];
    assert.equal(n.text, `@quin commented on your post: “${"🚀".repeat(60)}…”`);
  } finally {
    await h.close();
  }
});

// S15 of the 78d93b3 audit: a loan is an offer the borrower takes now, so the bell tells them of it.
test("bell (S15): a wardrobe loan offered to you rings your bell with its number, free or for rent", async () => {
  const lent = "event WardrobeLent(uint256 indexed loanId, uint256 indexed lender, uint256 indexed borrower, uint256 typeId, uint256 amount, uint64 expiry, bool revocable, uint256 rent)";
  const h = await harness({ extraAbi: [lent] });
  try {
    const a = await member(h, "ada");
    const b = await member(h, "bo");
    h.stub.emitLog("WardrobeLent", [7n, b.account, a.account, 12n, 2n, 2_000_000_000n, true, 0n]);
    h.stub.emitLog("WardrobeLent", [8n, b.account, a.account, 3n, 1n, 2_000_000_000n, false, 5_000n * 10n ** 18n]);
    await h.n.indexer.tick();
    const items = (await a.c.get("/api/rh/notifications")).body.items.map((n) => n.text).sort();
    assert.deepEqual(items, [
      "@bo offers you 1 copy of wardrobe item #3 for 5,000 SEND (loan #8): take it at the Fitting Room's lending desk",
      "@bo offers you 2 copies of wardrobe item #12 for free (loan #7): take it at the Fitting Room's lending desk",
    ]);
    assert.equal((await b.c.get("/api/rh/notifications")).body.items.length, 0, "never about your own doing");
  } finally {
    await h.close();
  }
});

// U18: a loan offered while an older server ran (a rollback after the wardrobe was cut in) rings once the new build
// starts again, though the bell's mark is past its block; a late read that runs again never rings twice
test("bell (U18): a wardrobe loan offered while a rollback's older server ran rings at the next start of a build that knows the event, once", async () => {
  const lent = "event WardrobeLent(uint256 indexed loanId, uint256 indexed lender, uint256 indexed borrower, uint256 typeId, uint256 amount, uint64 expiry, bool revocable, uint256 rent)";
  const topic = new Interface([lent]).getEvent("WardrobeLent").topicHash;
  // the build's ABI marks the wardrobe's events fresh (abi.mjs: the Sendlings group came with this release)
  const h = await harness({ extraAbi: [lent], net: { abi: { ...fixedAbi([...STUB_ABI, lent]), fresh: () => [topic] } } });
  try {
    const a = await member(h, "ada");
    const b = await member(h, "bo");
    const offers = async () => (await a.c.get("/api/rh/notifications")).body.items.filter((n) => /offers you/.test(n.text)).map((n) => n.text);
    const chain = h.n.chain;
    // a start of a build: its own walker over this store, with the real bell (marked from the saved cursor, as at boot)
    const start = (topics, fresh) =>
      createIndexer({
        db: h.n.db,
        chain: { ...chain, topics: () => topics, freshTopics: () => fresh },
        handlers: [h.n.bell.onLog],
        handledUpTo: (blk) => h.n.bell.handledUpTo(blk, "local"),
      });
    const all = chain.topics();
    const older = all.filter((t) => t !== topic);
    // the new build runs (it learns the topic, its mark set), the first offer rings as ever
    await h.n.indexer.tick();
    h.stub.emitLog("WardrobeLent", [1n, b.account, a.account, 12n, 1n, 2_000_000_000n, true, 0n]);
    await h.n.indexer.tick();
    assert.equal((await offers()).length, 1);
    // a rollback: the older server reads every topic but the wardrobe's; an offer made then walks past it
    h.stub.emitLog("WardrobeLent", [2n, b.account, a.account, 3n, 1n, 2_000_000_000n, false, 0n]);
    const oldServer = start(older, []);
    await oldServer.tick();
    assert.equal((await offers()).length, 1, "the older server can't ring it");
    // the new build starts again: the bell's mark is raised to the cursor (past loan #2), and yet loan #2 rings
    const markBefore = JSON.parse(h.n.db.meta.get("walked:local"))[topic];
    assert.ok(markBefore < Number(h.n.db.meta.get("cursor:local")), "the topic's mark is behind the cursor");
    await start(all, [topic]).tick();
    const after = await offers();
    assert.equal(after.length, 2, after.join("\n"));
    assert.ok(after.some((x) => /loan #2\)/.test(x)));
    // cleared, and the late read made again (as if it had stopped before its mark was saved): nothing rings twice
    for (const n of (await a.c.get("/api/rh/notifications")).body.items) await a.c.del(`/api/rh/notifications/${n.id}`);
    h.n.db.meta.set("walked:local", JSON.stringify({ ...JSON.parse(h.n.db.meta.get("walked:local")), [topic]: markBefore }));
    await start(all, [topic]).tick();
    assert.deepEqual(await offers(), [], "a cleared bell stays cleared");
  } finally {
    await h.close();
  }
});

test("bell (#26): one lender's loan offers, again and again, ring at most 3 rows in 10 minutes and never push out a system row", async () => {
  const lent = "event WardrobeLent(uint256 indexed loanId, uint256 indexed lender, uint256 indexed borrower, uint256 typeId, uint256 amount, uint64 expiry, bool revocable, uint256 rent)";
  const h = await harness({ extraAbi: [lent] });
  try {
    const a = await member(h, "ada");
    const b = await member(h, "bo");
    // the notice a stolen session would want gone
    assert.equal(h.n.bell.notify(a.account, { kind: "wallet", icon: "🔗", text: "A wallet was linked to your account: 0xabc" }), true);
    for (let i = 1; i <= 200; i++) h.stub.emitLog("WardrobeLent", [BigInt(i), b.account, a.account, 12n, 1n, 2_000_000_000n, true, 0n]);
    await h.n.indexer.tick();
    const items = (await a.c.get("/api/rh/notifications")).body.items;
    assert.ok(items.some((n) => n.text === "A wallet was linked to your account: 0xabc"), "the wallet-linked notice stays");
    const offers = items.filter((n) => /offers you/.test(n.text));
    assert.equal(offers.length, 3, "three rows from one lender in the window");
    assert.ok(offers.every((n) => n.kind === "social"));
    // a real offer later still rings
    h.advance(11 * 60_000);
    h.stub.timeTravel(11 * 60);
    h.stub.emitLog("WardrobeLent", [201n, b.account, a.account, 3n, 1n, 2_000_000_000n, false, 0n]);
    await h.n.indexer.tick();
    assert.ok((await a.c.get("/api/rh/notifications")).body.items.some((n) => /loan #201/.test(n.text)));
  } finally {
    await h.close();
  }
});
