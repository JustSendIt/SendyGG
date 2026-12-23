// A World Kit world leaves the Worlds list at five open reports that count (KIT.hideAtReports). One counts only from a
// Send ID the game has known a few days, once a network a world a day: five Send IDs made for the purpose, or five on
// one line, queue for the moderators and hide nothing.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { rateLimiter } from "../../sendrh/util.mjs";
import { KIT, createKitWorlds, loadShowcases } from "../kitworlds.mjs";
import { metaRoute } from "../routes.mjs";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

process.env.TRUST_PROXY = "cloudflare"; // (the tunnel's header is believed from loopback: each test visitor has a line)
const SHOW = loadShowcases(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/meta/kit"));
const DAY = 86_400_000;

async function rig() {
  const clock = clockAt();
  const s = store(clock);
  const seen = new Map(); // Send ID → when the game first knew it (xp.mjs seenAt)
  const m = { xp: { seenAt: (a) => seen.get(a) ?? null }, sessions: fakeSessions(), facts: fakeFacts({ moderators: [9] }), progress: s.progress, db: s.db, clock, limit: rateLimiter(clock), kit: createKitWorlds({ db: s.db, showcases: SHOW, clock, publish: true }) };
  const server = createServer(async (req, res) => {
    try {
      if ((await metaRoute(m, req, res, new URL(req.url, "http://x"))) === false) res.writeHead(404).end("{}");
    } catch (e) {
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify({ error: e.message, ...(e.extra ?? {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/rh/meta/kit`;
  const head = (a, ip) => ({ ...(a ? { cookie: `rh_local=${a}` } : {}), ...(ip ? { "cf-connecting-ip": ip } : {}) });
  const post = async (a, body, ip) => {
    const res = await fetch(base, { method: "POST", headers: { ...head(a, ip), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const get = async (a, qs) => (await fetch(`${base}?${qs}`, { headers: head(a) })).json();
  const listed = async () => (await get(0, "op=list")).worlds.length;
  const counted = () => s.db.prepare("SELECT COUNT(*) AS n FROM kit_reports WHERE open = 1 AND counts = 1").get().n;
  return { clock, m, seen, post, get, listed, counted, close: () => (server.close(), s.close()) };
}

test("kit reports: five new Send IDs, or five on one line, hide nothing; five known Send IDs on five lines do, until a moderator looks", async () => {
  const r = await rig();
  try {
    assert.equal(KIT.reporterDays, 3);
    assert.equal(KIT.hideAtReports, 5);
    await r.post(1, { op: "create", name: "Fine World" });
    assert.equal((await r.post(1, { op: "publish", slug: "fineworld" })).status, 200);
    assert.equal(await r.listed(), 1);
    // five Send IDs made today (and ten the game has never seen play), each on a line of its own
    for (let a = 100; a < 105; a++) r.seen.set(a, r.clock() - 2 * DAY);
    for (let a = 100; a < 115; a++) assert.equal((await r.post(a, { op: "report", slug: "fineworld", reason: "bad" }, `198.51.100.${a}`)).status, 200);
    assert.equal(await r.listed(), 1, "new Send IDs only queue");
    assert.equal(r.counted(), 0);
    // five Send IDs the game has known for weeks, all on one line (an IPv6 /48: any /64 of it)
    for (let a = 200; a < 205; a++) r.seen.set(a, r.clock() - 30 * DAY);
    for (let a = 200; a < 205; a++) assert.equal((await r.post(a, { op: "report", slug: "fineworld", reason: "bad" }, `2001:db8:77:${a}::1`)).status, 200);
    assert.equal(r.counted(), 1, "one line counts once a world a day");
    assert.equal(await r.listed(), 1);
    // one of them says it again: still one
    await r.post(200, { op: "report", slug: "fineworld", reason: "still bad" }, "2001:db8:77:200::1");
    assert.equal(r.counted(), 1);
    // every one of them is in the moderators' queue
    assert.equal((await r.get(9, "op=reports")).reports.length, 20);
    // three more known Send IDs on lines of their own: four that count, still listed; a fifth: off the list
    for (let a = 300; a < 304; a++) r.seen.set(a, r.clock() - 3 * DAY);
    for (let a = 300; a < 303; a++) await r.post(a, { op: "report", slug: "fineworld", reason: "bad" }, `203.0.113.${a - 290}`);
    assert.equal(r.counted(), 4);
    assert.equal(await r.listed(), 1);
    await r.post(303, { op: "report", slug: "fineworld", reason: "bad" }, "203.0.113.99");
    assert.equal(r.counted(), 5);
    assert.equal(await r.listed(), 0, "five that count: off the list until a moderator looks");
    // a Send ID that reported when new counts once the game has known it long enough (and it says so again)
    r.clock.advance(2 * DAY);
    await r.post(100, { op: "report", slug: "fineworld", reason: "bad" }, "198.51.100.100");
    assert.equal(r.counted(), 6);
    // a guest's report never counts, whatever its line
    await r.post(0, { op: "report", slug: "fineworld", reason: "bad" }, "192.0.2.50");
    assert.equal(r.counted(), 6);
    // the world on another address is untouched by all of it
    await r.post(2, { op: "create", name: "Other World" });
    await r.post(2, { op: "publish", slug: "otherworld" });
    assert.equal(await r.listed(), 1);
  } finally {
    r.close();
  }
});

test("kit reports: a save from before the rule keeps its reports counting (the column's default)", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "create", name: "Old World" });
    await r.post(1, { op: "publish", slug: "oldworld" });
    for (let a = 40; a < 45; a++) r.m.db.prepare("INSERT INTO kit_reports (slug, reporter, reason, at) VALUES ('oldworld', ?, 'bad', 1)").run(`a${a}`);
    assert.equal(await r.listed(), 0);
    assert.equal(r.m.kit.report("oldworld", "ipguest", "meh").reported, true, "report() alone never counts one");
    assert.equal(r.counted(), 5);
  } finally {
    r.close();
  }
});
