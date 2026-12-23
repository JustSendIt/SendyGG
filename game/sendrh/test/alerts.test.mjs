/**
 * "Tell me when this person posts" (alerts.mjs, /api/rh/alerts): the switch (signed in, only for someone you
 * follow, private), the bell on their posts, the flood guard (rows per window rolled up, a daily cap), mutes,
 * unfollows, private walls, announcements, and re-reads of old logs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { alertLimits } from "../alerts.mjs";
import { harness } from "./harness.mjs";

const ZERO = "0x" + "00".repeat(32);
const setup = (o = {}) => harness({ net: { alertOpts: { limits: { ...alertLimits({}), ...o } } } });

async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client({ visitor: true });
  await h.walletSignIn(c, w);
  return { w, c, account };
}
const follow = async (h, who, target) => {
  const r = await who.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialFollow", [target.account]) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await h.n.indexer.tick();
};
async function post(h, who, text, space = 0n) {
  const put = await who.c.post("/api/rh/content", { kind: "post", text, space: space.toString() });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal((await who.c.post("/api/rh/relay", { data: h.stub.postData(put.body, space) })).status, 200);
  await h.n.indexer.tick();
  return h.stub.st.posts.length;
}
const alertsOf = async (who) => (await who.c.get("/api/rh/notifications")).body.items.filter((n) => n.icon === "📣");

test("alerts: the switch is signed-in, for someone you follow, never yourself; it rings on their posts only", async () => {
  const h = await setup();
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const c = await member(h, "cy");
    const d = await member(h, "di");
    await follow(h, b, a);
    await follow(h, c, a);
    assert.equal((await h.client({ visitor: true }).post("/api/rh/alerts", { account: a.account })).status, 401);
    assert.equal((await d.c.post("/api/rh/alerts", { account: a.account })).status, 409, "follow them first");
    assert.equal((await b.c.post("/api/rh/alerts", { account: b.account })).status, 400, "not yourself");
    assert.equal((await b.c.post("/api/rh/alerts", { account: "x" })).status, 400);
    const on = await b.c.post("/api/rh/alerts", { account: a.account, on: true });
    assert.deepEqual([on.status, on.body.on, on.body.changed], [200, true, 1]);
    assert.equal((await b.c.post("/api/rh/alerts", { account: a.account })).body.changed, 0, "on already");
    assert.deepEqual((await b.c.get("/api/rh/alerts")).body.alerts.map((x) => x.account), [a.account]);
    assert.deepEqual((await c.c.get("/api/rh/alerts")).body.alerts, [], "private to each account");
    const id = await post(h, a, "gm Send Town, new rocket just landed 🚀");
    const got = await alertsOf(b);
    assert.equal(got.length, 1);
    assert.equal(got[0].text, "@ann posted: “gm Send Town, new rocket just landed 🚀”");
    assert.deepEqual([got[0].href, got[0].actor, got[0].kind, got[0].read], [`/p/${id}`, a.account, "social", false]);
    assert.deepEqual(await alertsOf(c), [], "following without the switch: no alert");
    assert.deepEqual(await alertsOf(a), [], "never about your own post");
    await post(h, b, "a post by bo");
    assert.equal((await alertsOf(b)).length, 1, "only the people you switched on");
    // a picture-only post
    await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialPost", ["0x" + "ab".repeat(32), 0, "0x" + "ab".repeat(32), 0, false, []]) });
    await h.n.indexer.tick();
    assert.equal((await alertsOf(b))[0].text, "@ann posted a picture");
    // off again
    assert.equal((await b.c.post("/api/rh/alerts", { account: a.account, on: false })).body.changed, 1);
    await post(h, a, "nobody's bell rings for this");
    assert.equal((await alertsOf(b)).length, 2);
  } finally {
    await h.close();
  }
});

test("alerts: the flood guard: a few rows a window, the rest rolled into the last one; a daily cap; a new window rings again", async () => {
  const h = await setup({ rows: 2, windowMs: 60 * 60_000, dayMax: 4 });
  try {
    h.stub.timeTravel(-((Math.floor(Date.now() / 1000) % 86400) - 3600)); // 01:00 UTC on the chain: the day's cap is the test's
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    await follow(h, b, a);
    await b.c.post("/api/rh/alerts", { account: a.account });
    for (let i = 1; i <= 5; i++) await post(h, a, `post number ${i}`);
    let got = await alertsOf(b);
    assert.equal(got.length, 2, "two rows in the window");
    assert.equal(got[1].text, "@ann posted: “post number 1”");
    assert.equal(got[0].text, "@ann posted 4 new posts. The latest: “post number 5”", "posts 2 to 5 rolled into the last row");
    assert.equal(got[0].href, `/p/${h.stub.st.posts.length}`);
    // read, then one more: the rolled-up row is unread again
    await b.c.post("/api/rh/notifications/read", {});
    await post(h, a, "post number 6");
    got = await alertsOf(b);
    assert.deepEqual([got.length, got[0].text, got[0].read], [2, "@ann posted 5 new posts. The latest: “post number 6”", false]);
    // a new window: rows again, up to the day's cap (4)
    h.stub.timeTravel(3601);
    for (let i = 7; i <= 9; i++) await post(h, a, `post number ${i}`);
    got = await alertsOf(b);
    assert.equal(got.length, 4);
    assert.equal(got[0].text, "@ann posted 2 new posts. The latest: “post number 9”");
    h.stub.timeTravel(3601);
    await post(h, a, "post number 10");
    assert.equal((await alertsOf(b)).length, 4, "the day's cap: no new row");
  } finally {
    await h.close();
  }
});

test("alerts: mutes, unfollows, private walls, announcements, and old logs read again", async () => {
  const h = await setup();
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const e = await member(h, "ed");
    const f = await member(h, "fay");
    for (const x of [b, e, f]) await follow(h, x, a);
    const early = await post(h, a, "before anyone switched alerts on");
    for (const x of [b, e, f]) assert.equal((await x.c.post("/api/rh/alerts", { account: a.account })).status, 200);
    // a squad's private wall: only a member hears of it, and without its words
    const space = (2n << 248n) | 9n;
    h.stub.st.privateSpaces.add(space.toString());
    h.stub.st.members.set(space.toString(), new Set([a.account, e.account]));
    await post(h, a, "squad-only words", space);
    assert.deepEqual(await alertsOf(b), [], "not a member: nothing");
    const eGot = await alertsOf(e);
    assert.equal(eGot.length, 1);
    assert.equal(eGot[0].text, "@ann posted", "a member hears of it, never its words");
    // a community founder's announcement doesn't ring
    h.stub.emitLog("RhPostCreated", [99, a.account, 0, 4, 0, "0x" + "cd".repeat(32), 0, ZERO, 1, []]);
    await h.n.indexer.tick();
    assert.deepEqual(await alertsOf(b), []);
    // muted: nothing
    await b.c.post("/api/rh/mutes", { account: a.account });
    await post(h, a, "b muted ann");
    assert.deepEqual(await alertsOf(b), []);
    assert.equal((await alertsOf(f)).length, 1);
    // unfollowed: the switch goes with the follow
    await follow(h, f, a); // a second tap unfollows
    assert.deepEqual((await f.c.get("/api/rh/alerts")).body.alerts, []);
    await post(h, a, "after fay unfollowed");
    assert.equal((await alertsOf(f)).length, 1);
    // every log read again: no second row, and nothing for the post from before the switch
    const before = (await alertsOf(e)).length;
    h.n.db.meta.set("cursor:local", "");
    await h.n.indexer.tick();
    const after = await alertsOf(e);
    assert.equal(after.length, before);
    assert.ok(!after.some((n) => n.href === `/p/${early}`), "the post from before the switch never rings");
  } finally {
    await h.close();
  }
});

test("alerts: a post its author deletes, or a moderator hides, leaves the bells it rang (the review's #7)", async () => {
  const h = await setup({ rows: 1 });
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    await follow(h, b, a);
    await b.c.post("/api/rh/alerts", { account: a.account });
    // deleted by its author: the row about it goes
    const first = await post(h, a, "my home address is 12 Example Road, oops");
    assert.equal((await alertsOf(b)).length, 1);
    h.stub.emitLog("RhPostDeleted", [first, a.account]);
    await h.n.indexer.tick();
    assert.deepEqual(await alertsOf(b), []);
    // hidden by a moderator, inside a rolled-up row: the count stays, the quote goes
    h.stub.timeTravel(3601);
    await post(h, a, "an ordinary post");
    const bad = await post(h, a, "an abusive line a moderator will hide");
    let rows = await alertsOf(b);
    assert.equal(rows.length, 1);
    assert.match(rows[0].text, /posted 2 new posts\. The latest: “an abusive line/);
    h.stub.emitLog("RhPostHidden", [bad, a.account, h.stub.owner, 3]);
    await h.n.indexer.tick();
    rows = await alertsOf(b);
    assert.deepEqual(rows.map((r) => r.text), ["@ann posted 2 new posts"]);
    for (const r of rows) assert.ok(!/abusive|Example Road/.test(r.text));
  } finally {
    await h.close();
  }
});

// S12 of the 78d93b3 audit: a replay of every block deleted the alert of anyone who unfollowed, followed again and
// switched it back on (the old unfollow log read again).
test("alerts (S12): an old unfollow read again never ends an alert switched on after it", async () => {
  const h = await setup();
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    await follow(h, b, a);
    assert.equal((await b.c.post("/api/rh/alerts", { account: a.account })).status, 200);
    await follow(h, b, a); // unfollow: the switch goes with it
    assert.deepEqual((await b.c.get("/api/rh/alerts")).body.alerts, []);
    await follow(h, b, a); // follows again
    assert.equal((await b.c.post("/api/rh/alerts", { account: a.account })).status, 200, "and switches it back on");
    h.n.db.meta.set("cursor:local", ""); // every block read again
    await h.n.indexer.tick();
    assert.equal((await b.c.get("/api/rh/alerts")).body.alerts.length, 1, "the old unfollow didn't end it");
    await post(h, a, "after the replay");
    assert.equal((await alertsOf(b)).length, 1, "and it rings");
  } finally {
    await h.close();
  }
});

// #22 of the f4d8199 check: post alerts call the bell's notify, not its onLog, so the bell's high-water mark never
// covered them: a replay brought a cleared alert back unread and raised a rolled-up row's count, unread again.
test("alerts (#22): a replay never rings a cleared alert again, nor raises a rolled-up row's count or marks it unread", async () => {
  const h = await setup({ rows: 2 });
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    await follow(h, b, a);
    await b.c.post("/api/rh/alerts", { account: a.account });
    for (let i = 1; i <= 4; i++) await post(h, a, `post number ${i}`);
    let got = await alertsOf(b);
    assert.deepEqual(got.map((n) => n.text), ["@ann posted 3 new posts. The latest: “post number 4”", "@ann posted: “post number 1”"]);
    // bo reads them all and clears the first
    await b.c.post("/api/rh/notifications/read", {});
    assert.equal((await b.c.del(`/api/rh/notifications/${got[1].id}`)).status, 200);
    const before = await alertsOf(b);
    assert.deepEqual(before.map((n) => [n.text, n.read]), [["@ann posted 3 new posts. The latest: “post number 4”", true]]);
    // every block read again (a reset, a rebuilt store)
    h.n.db.meta.set("cursor:local", "");
    await h.n.indexer.tick();
    const after = await alertsOf(b);
    assert.deepEqual(after.map((n) => [n.id, n.text, n.read]), before.map((n) => [n.id, n.text, n.read]), "nothing back, the count and the read state as they were");
    // a new post still rings (the window is full: it rolls into the row, unread)
    await post(h, a, "post number 5");
    got = await alertsOf(b);
    assert.deepEqual(got.map((n) => [n.text, n.read]), [["@ann posted 4 new posts. The latest: “post number 5”", false]]);
  } finally {
    await h.close();
  }
});

// #54: the deploy that ships the marks meets a store with a cursor and no marks; a reset then read every block again
// with nothing to stop the bell and post alerts. The walker now raises both marks to its cursor first, and says so.
test("alerts + bell (#54): a store with a cursor and no marks, then a reset: nothing rings again, and the reset is one log line", async () => {
  const h = await setup({ rows: 3 });
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    await follow(h, b, a); // a follow rings ann's bell (the bell's own rule)
    await follow(h, a, b);
    await b.c.post("/api/rh/alerts", { account: a.account });
    await post(h, a, "one post");
    const annBell = (await a.c.get("/api/rh/notifications")).body.items;
    assert.ok(annBell.some((n) => /follow/i.test(n.text)), JSON.stringify(annBell));
    assert.equal((await alertsOf(b)).length, 1);
    // both clear their bells; then the store is as an older build left it: a cursor, no marks
    await a.c.del("/api/rh/notifications");
    await b.c.del("/api/rh/notifications");
    h.n.db.meta.set("bell:hw:local", "");
    h.n.db.meta.set("alerts:hw:local", "");
    // the next build knows a topic of a module already here (not fresh): the walker reads every block again
    const known = JSON.parse(h.n.db.meta.get("topics:local"));
    h.n.db.meta.set("topics:local", JSON.stringify(known.slice(1)));
    const cursor = Number(h.n.db.meta.get("cursor:local"));
    await h.n.indexer.tick();
    assert.equal(Number(h.n.db.meta.get("cursor:local")) >= cursor, true, "it read up to the head again");
    assert.deepEqual((await a.c.get("/api/rh/notifications")).body.items, [], "the bell rang nothing again");
    assert.deepEqual(await alertsOf(b), [], "nor did post alerts");
    const line = h.logs.filter((l) => /index cursor reset/.test(l));
    assert.equal(line.length, 1, h.logs.join("\n"));
    assert.match(line[0], new RegExp(`index cursor reset: 1 new topic of a module already in this world \\(not fresh\\); reading again from block 0 to ${cursor}`));
    // and what is new still rings
    await post(h, a, "a new post");
    assert.equal((await alertsOf(b)).length, 1);
  } finally {
    await h.close();
  }
});
