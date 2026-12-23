/**
 * The Sendy World Kit's server half (kitworlds.mjs) through the real meta routes (routes.mjs): three private slots a
 * Send ID, every save through the sanitiser, publishing only when it's open, visiting and finding worlds, reports,
 * the owner's and moderators' takedown and restore, a quest's progress, the size and rate limits, and nothing for a
 * guest but looking and reporting.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { rateLimiter } from "../../sendrh/util.mjs";
import { KIT, createKitWorlds } from "../kitworlds.mjs";
import { metaRoute } from "../routes.mjs";
import { LIMITS, blankWorld } from "../../public/js/kit/format.js";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

const SHOW = new Map([["robinhood", { ...blankWorld("Robinhood World"), slug: "robinhood", banner: "Unofficial fan world" }]]);

process.env.TRUST_PROXY = "cloudflare"; // (the tunnel's header is believed from loopback: a test names a visitor's line by it)

async function rig({ publish = true, moderators = [9], readOnly = [], verified = null } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const m = { verified, xp: { seenAt: () => 0 }, sessions: fakeSessions(), facts: fakeFacts({ moderators, readOnly }), progress: s.progress, db: s.db, clock, limit: rateLimiter(clock), kit: createKitWorlds({ db: s.db, showcases: SHOW, clock, publish }) };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if ((await metaRoute(m, req, res, url)) === false) res.writeHead(404).end("{}");
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/rh/meta/kit`;
  const head = (a) => (a ? { cookie: `rh_local=${a}` } : {});
  const post = async (a, body, ip) => {
    const res = await fetch(base, { method: "POST", headers: { ...head(a), ...(ip ? { "cf-connecting-ip": ip } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const get = async (a, qs) => {
    const res = await fetch(`${base}?${qs}`, { headers: head(a) });
    return { status: res.status, body: await res.json() };
  };
  const send = async (a, qs, body) => {
    const res = await fetch(base + qs, { method: "POST", headers: { ...head(a), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { clock, m, post, get, send, base, close: () => (server.close(), s.close()) };
}

test("kit worlds: a Send ID makes, saves and publishes a world; it's private until then; a guest can only look", async () => {
  const r = await rig();
  try {
    assert.equal((await r.post(0, { op: "create", name: "Guest Land" })).status, 401, "a guest needs a Send ID");
    const made = await r.post(1, { op: "create", name: "Captain's Land" });
    assert.equal(made.status, 200);
    assert.equal(made.body.slug, "captainsland");
    // a second world of the same name gets a letter more; the showcases' and the guest draft's words are never given
    assert.equal((await r.post(2, { op: "create", name: "Captains Land" })).body.slug, "captainslanda");
    assert.equal((await r.post(3, { op: "create", name: "Robinhood" })).body.slug, "robinhooda");
    assert.equal((await r.post(3, { op: "create", name: "Sandbox" })).body.slug, "sandboxa");
    // private: only its maker sees it
    assert.equal((await r.get(2, "op=get&slug=captainsland")).status, 404);
    assert.equal((await r.get(0, "op=get&slug=captainsland")).status, 404);
    const mine = await r.get(1, "op=get&slug=captainsland");
    assert.equal(mine.body.mine, true);
    assert.equal(mine.body.status, "private");
    // saved through the sanitiser: bad links, unknown keys and markup-as-code never survive
    const doc = { ...mine.body.doc, name: "Captain's <b>Land</b>", evil: 1, banner: "The official Robinhood world!", objects: [...mine.body.doc.objects, { id: "x", kind: "kit", ref: "hall", act: { type: "link", url: "javascript:alert(1)" } }] };
    const saved = await r.post(1, { op: "save", slug: "captainsland", doc });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.doc.evil, undefined);
    assert.equal(saved.body.doc.banner, undefined, "a player can't give their world a banner");
    assert.equal(saved.body.doc.objects.find((o) => o.id === "x").act.url, undefined);
    assert.ok(saved.body.problems.length);
    assert.equal((await r.post(2, { op: "save", slug: "captainsland", doc })).status, 404, "nobody saves another's world");
    // published: everyone sees it, in the list too
    assert.equal((await r.post(1, { op: "publish", slug: "captainsland" })).body.status, "published");
    const seen = await r.get(0, "op=get&slug=captainsland");
    assert.equal(seen.body.status, "published");
    assert.equal(seen.body.mine, false);
    assert.equal(seen.body.owner, "@player1");
    const list = await r.get(0, "op=list");
    assert.deepEqual(list.body.featured.map((w) => w.slug), ["robinhood"]);
    assert.deepEqual(list.body.worlds.map((w) => w.slug), ["captainsland"]);
    assert.equal((await r.get(0, "op=list&q=capta")).body.worlds.length, 1);
    assert.equal((await r.get(0, "op=list&q=%25")).body.worlds.length, 0, "a % is a letter to search for, not a wildcard");
    // unpublished: private again
    await r.post(1, { op: "unpublish", slug: "captainsland" });
    assert.equal((await r.get(0, "op=get&slug=captainsland")).status, 404);
    // the showcase: everyone's, nobody's to save
    const show = await r.get(0, "op=get&slug=robinhood");
    assert.equal(show.body.showcase, true);
    assert.equal((await r.post(1, { op: "save", slug: "robinhood", doc })).status, 404);
  } finally {
    r.close();
  }
});

test("kit worlds: three slots, a remix of a published world, delete; read-only Send IDs can't write; publishing waits until it's open", async () => {
  const r = await rig({ publish: false, readOnly: [5] });
  try {
    for (const n of ["One World", "Two World", "Three World"]) assert.equal((await r.post(1, { op: "create", name: n })).status, 200);
    assert.equal((await r.post(1, { op: "create", name: "Four World" })).status, 409);
    assert.equal((await r.get(1, "op=mine")).body.worlds.length, KIT.slots);
    assert.equal((await r.post(1, { op: "delete", slug: "oneworld" })).body.deleted, true);
    const remix = await r.post(1, { op: "create", name: "My Robin", from: "robinhood" });
    assert.equal(remix.status, 200);
    assert.equal(remix.body.doc.name, "My Robin");
    assert.equal(remix.body.doc.banner, "Unofficial fan world", "a showcase's remix keeps its unofficial line");
    assert.equal((await r.post(2, { op: "create", name: "Copy", from: "twoworld" })).status, 404, "a private world isn't anyone else's to copy");
    assert.equal((await r.post(5, { op: "create", name: "Read Only" })).status, 403);
    const pub = await r.post(1, { op: "publish", slug: "twoworld" });
    assert.equal(pub.status, 503);
    assert.match(pub.body.error, /publishing opens soon/);
    r.m.kit.publishOpen = true;
    assert.equal((await r.post(1, { op: "publish", slug: "twoworld" })).status, 200);
  } finally {
    r.close();
  }
});

test("kit worlds: reports from anyone, a few a day; the owner and moderators take a world down (its maker keeps it) and put it back", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "create", name: "Shady World" });
    await r.post(1, { op: "publish", slug: "shadyworld" });
    for (let i = 0; i < KIT.reportsPerDay; i++) assert.equal((await r.post(0, { op: "report", slug: "shadyworld", reason: `bad ${i}` })).status, 200);
    assert.equal((await r.post(0, { op: "report", slug: "shadyworld", reason: "again" })).status, 429);
    assert.equal((await r.post(2, { op: "report", slug: "nosuchworld", reason: "?" })).status, 404);
    assert.equal((await r.get(2, "op=reports")).status, 403);
    const q = await r.get(9, "op=reports");
    assert.equal(q.status, 200);
    assert.equal(q.body.reports.length, 1, "one report a visitor a world (the latest)");
    assert.equal((await r.post(2, { op: "takedown", slug: "shadyworld", why: "no" })).status, 403);
    assert.equal((await r.post(9, { op: "takedown", slug: "shadyworld", why: "Phishing link" })).body.status, "removed");
    assert.equal((await r.get(0, "op=get&slug=shadyworld")).status, 410);
    assert.deepEqual((await r.get(0, "op=list")).body.worlds, []);
    const maker = await r.get(1, "op=get&slug=shadyworld");
    assert.equal(maker.body.status, "removed");
    assert.equal(maker.body.why, "Phishing link");
    assert.equal((await r.post(1, { op: "publish", slug: "shadyworld" })).status, 409, "its maker can't put it back up");
    assert.equal((await r.post(1, { op: "delete", slug: "shadyworld" })).status, 409, "nor delete it and make it again at the same address");
    assert.equal((await r.get(9, "op=reports")).body.reports.length, 0, "the takedown closed its reports");
    assert.equal((await r.post(9, { op: "restore", slug: "shadyworld" })).body.status, "private");
    assert.equal((await r.post(1, { op: "publish", slug: "shadyworld" })).status, 200);
    assert.equal((await r.post(9, { op: "takedown", slug: "robinhood" })).status, 409, "a house world is edited (or its edits undone), never taken down");
  } finally {
    r.close();
  }
});

test("kit worlds: only Send IDs' reports take a world off the list; a remix starts with no diamond of its own; progress is for a real world", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "create", name: "Busy World" });
    const d = (await r.get(1, "op=get&slug=busyworld")).body.doc;
    await r.post(1, { op: "save", slug: "busyworld", doc: { ...d, diamond: { local: "0x" + "ab".repeat(20) } } });
    await r.post(1, { op: "publish", slug: "busyworld" });
    // five guests (five addresses' tags) report it: still listed; five Send IDs: off the list until a moderator looks
    for (let i = 0; i < 5; i++) r.m.kit.report("busyworld", `ipguest${i}`, "meh");
    assert.equal((await r.get(0, "op=list")).body.worlds.length, 1);
    // (Send IDs the game has known a while, each on a line of its own: kit-reports.test.mjs has the rule)
    for (let a = 20; a < 25; a++) await r.post(a, { op: "report", slug: "busyworld", reason: "bad" }, `203.0.113.${a}`);
    assert.equal((await r.get(0, "op=list")).body.worlds.length, 0);
    assert.equal((await r.get(9, "op=reports")).body.reports.length, 10, "every report is still in the queue");
    const remix = await r.post(2, { op: "create", name: "Busy Copy", from: "busyworld" });
    assert.equal(remix.body.doc.diamond, undefined);
    assert.equal((await r.post(1, { op: "step", slug: "nosuchworld", step: "s1", x: 0, z: 0 })).status, 404);
  } finally {
    r.close();
  }
});

test("kit worlds: a quest's progress is the Send ID's; saves and bodies are limited; addresses are letters only", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "create", name: "Quest World" });
    assert.deepEqual((await r.post(0, { op: "step", slug: "questworld", step: "s1", x: 0, z: 6 })).body, { guest: true, xp: 0 });
    // (a blank world's first step is its welcome sign at (0, 6); the page asks for its progress when it opens)
    await r.get(1, "op=progress&slug=questworld");
    r.clock.advance(4000);
    assert.equal((await r.post(1, { op: "step", slug: "questworld", step: "s1", x: 0, z: 8 })).status, 200);
    assert.equal((await r.post(1, { op: "progress", slug: "questworld", done: ["s1", "s2"] })).status, 400, "progress is only ever a judged step");
    assert.deepEqual((await r.get(1, "op=progress&slug=questworld")).body.done, ["s1"]);
    assert.deepEqual((await r.get(0, "op=progress&slug=questworld")).body.done, []);
    assert.equal((await r.get(1, "op=get&slug=../etc")).status, 400);
    assert.equal((await r.get(1, "op=get&slug=QUESTWORLD")).status, 400);
    const big = { name: "Big", islands: [{ id: "a", r: 40 }], about: "x".repeat(LIMITS.bytes + 40_000) };
    assert.equal((await r.post(1, { op: "save", slug: "questworld", doc: big })).status, 413, "over the body limit");
    let last;
    for (let i = 0; i <= KIT.savesPerMin; i++) last = await r.post(1, { op: "save", slug: "questworld", doc: { name: "Quest World" } });
    assert.equal(last.status, 429);
    r.clock.advance(61_000);
    assert.equal((await r.post(1, { op: "save", slug: "questworld", doc: { name: "Quest World" } })).status, 200);
  } finally {
    r.close();
  }
});

test("kit worlds: a picture goes up through the route (read in the picture desk's thread) and comes back as a PNG; a guest's and a stranger's are refused", async () => {
  const { writePng } = await import("../kitimages.mjs");
  const r = await rig();
  try {
    await r.post(1, { op: "create", name: "Pic World" });
    const rows = Buffer.alloc(8 * (8 * 4 + 1), 200);
    for (let y = 0; y < 8; y++) rows[y * 33] = 0;
    const png = writePng(8, 8, rows).toString("base64");
    const up = (a, body) => r.send(a, "?op=upload", body);
    const ok = await up(1, { slug: "picworld", png });
    assert.equal(ok.status, 200, ok.body.error);
    assert.deepEqual([ok.body.w, ok.body.h, typeof ok.body.id], [8, 8, "string"]);
    const img = await fetch(`${r.base}?op=img&id=${ok.body.id}`);
    assert.deepEqual([img.status, img.headers.get("content-type")], [200, "image/png"]);
    assert.ok(Buffer.from(await img.arrayBuffer()).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
    assert.equal((await up(1, { slug: "picworld", png: Buffer.from("not a picture, only words, long enough to be read as one").toString("base64") })).status, 400);
    assert.equal((await up(0, { slug: "picworld", png })).status, 401, "a guest has no worlds");
    assert.equal((await up(2, { slug: "picworld", png })).status, 403, "nor may a stranger add to yours");
  } finally {
    r.close();
  }
});

test("kit worlds: making one and publishing one are for verified SendRH.com members; what's already made stays, and stays its maker's to edit", async () => {
  const standing = new Map([[1, "ok"], [2, "ok"]]);
  const r = await rig({ verified: async (_req, account) => standing.get(account) ?? "connect" });
  try {
    for (const a of [1, 2]) assert.equal((await r.post(a, { op: "create", name: `Old World ${"ab"[a - 1]}` })).status, 200);
    assert.equal((await r.post(1, { op: "publish", slug: "oldworlda" })).status, 200);
    // each thing left to do is named, and nothing is made
    for (const need of ["connect", "share", "verify"]) {
      standing.set(3, need);
      const no = await r.post(3, { op: "create", name: "New World" });
      assert.deepEqual([no.status, no.body.needVerify, no.body.error], [403, need, "Verify your SendRH account to build your own world."]);
      const mine = await r.get(3, "op=mine");
      assert.deepEqual([mine.status, mine.body.standing, mine.body.worlds.length], [200, need, 0]);
    }
    assert.equal((await r.post(3, { op: "create", name: "Robin Copy", from: "robinhood" })).status, 403, "a remix is a world made too");
    // SendRH.com not answering is never "not verified"
    standing.set(3, "later");
    const later = await r.post(3, { op: "create", name: "New World" });
    assert.deepEqual([later.status, later.body.needVerify], [503, "later"]);
    assert.doesNotMatch(later.body.error, /verif/i);
    // a guest still needs a Send ID first; they and everyone else still look around and visit
    assert.equal((await r.post(0, { op: "create", name: "Guest Land" })).status, 401);
    assert.equal((await r.get(0, "op=get&slug=oldworlda")).status, 200);
    assert.ok((await r.get(3, "op=list")).body.worlds.some((w) => w.slug === "oldworlda"));
    // a maker no longer verified (or never): their worlds stay up, and stay theirs to change, hide and delete
    standing.set(1, "verify").set(2, "connect");
    assert.equal((await r.get(0, "op=get&slug=oldworlda")).status, 200, "still visitable");
    assert.equal((await r.post(1, { op: "save", slug: "oldworlda", doc: { ...blankWorld("Old World A"), about: "still mine" } })).status, 200);
    assert.equal((await r.get(1, "op=get&slug=oldworlda")).body.doc.about, "still mine");
    assert.equal((await r.post(2, { op: "publish", slug: "oldworldb" })).body.needVerify, "connect", "publishing waits for it");
    assert.equal((await r.post(1, { op: "unpublish", slug: "oldworlda" })).body.status, "private");
    assert.equal((await r.post(2, { op: "delete", slug: "oldworldb" })).status, 200);
    standing.set(1, "ok");
    assert.equal((await r.post(1, { op: "publish", slug: "oldworlda" })).body.status, "published", "verified: up again");
  } finally {
    r.close();
  }
});
