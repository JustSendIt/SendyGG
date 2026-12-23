/**
 * The World Kit's quests, judged by the server (kitworlds.mjs step): each step only in its order, only from its place in
 * the world's own document, not sooner than a moment after the last; each pays kitStep XP the first time and a world's
 * whole loop kitQuest once (xp.mjs, its daily caps); a guest plays without XP; the showcases' castle quests are
 * walkable start to finish by these rules. XP only in a house world, never to one of its builders (a world you can edit
 * could put every step at your feet); a record the browser once kept for itself isn't counted; ids that left the quest
 * don't crowd out the rest.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rateLimiter } from "../../sendrh/util.mjs";
import { QUEST, createKitWorlds, loadShowcases } from "../kitworlds.mjs";
import { metaRoute } from "../routes.mjs";
import { SCORE_XP } from "../xp.mjs";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "kit");

async function rig({ moderators = [] } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const paid = [];
  const score = (account, kind) => (paid.push([account, kind]), SCORE_XP[kind]?.xp ?? 0);
  const m = { sessions: fakeSessions(), facts: fakeFacts({ moderators }), progress: s.progress, db: s.db, clock, limit: rateLimiter(clock), kit: createKitWorlds({ db: s.db, showcases: loadShowcases(DIR), clock, publish: true, score }) };
  const { createServer } = await import("node:http");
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
  const post = async (a, body) => {
    const res = await fetch(base, { method: "POST", headers: { ...(a ? { cookie: `rh_local=${a}` } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const get = async (a, qs) => {
    const res = await fetch(`${base}?${qs}`, { headers: a ? { cookie: `rh_local=${a}` } : {} });
    return { status: res.status, body: await res.json() };
  };
  return { clock, m, paid, post, get, close: () => (server.close(), s.close()) };
}
const placeOf = (doc, id) => doc.objects.find((o) => o.id === id) ?? doc.npcs.find((n) => n.id === id);
// the way between any two places of a world, at the server's speed: a world is ±420 m, so at most 1,188 m at 40 m/s
const WALK = 31_000;
/** Send ID `a` opens the world (its page asks for the progress), and walks to wherever the test stands it next. */
const arrive = (r, a, slug) => (r.m.kit.arrive(a, slug), r.clock.advance(WALK));

test("kit quests: a step only in order, only at its place, not too soon; XP once a step and once a loop", async () => {
  const r = await rig();
  try {
    const doc = r.m.kit.get("robinhood", 1).doc;
    const [s1, s2, s3] = doc.loop.steps;
    const at = (s) => placeOf(doc, s.target);
    arrive(r, 1, "robinhood");
    assert.equal((await r.post(1, { op: "step", slug: "robinhood", step: s2.id, x: at(s2).x, z: at(s2).z })).status, 409, "not the next one");
    assert.equal((await r.post(1, { op: "step", slug: "robinhood", step: s1.id, x: at(s1).x + 40, z: at(s1).z })).status, 409, "not at its place");
    const ok = await r.post(1, { op: "step", slug: "robinhood", step: s1.id, x: at(s1).x + 1, z: at(s1).z });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.xp, SCORE_XP.kitStep.xp);
    assert.equal((await r.post(1, { op: "step", slug: "robinhood", step: s2.id, x: at(s2).x, z: at(s2).z })).status, 429, "a moment between steps");
    r.clock.advance(WALK);
    assert.equal((await r.post(1, { op: "step", slug: "robinhood", step: s2.id, x: at(s2).x, z: at(s2).z })).status, 200);
    // done again (a replayed request): no second XP
    r.clock.advance(WALK);
    assert.equal((await r.post(1, { op: "step", slug: "robinhood", step: s2.id, x: at(s2).x, z: at(s2).z })).status, 409);
    assert.equal(r.paid.filter(([, k]) => k === "kitStep").length, 2);
    // a guest walks it in their browser: nothing paid
    assert.deepEqual((await r.post(0, { op: "step", slug: "robinhood", step: s3.id, x: 0, z: 0 })).body, { guest: true, xp: 0 });
  } finally {
    r.close();
  }
});

for (const slug of ["robinhood", "arbitrum"]) {
  test(`kit quests: ${slug}'s castle quest is walkable start to finish by the server's rules, the loop's XP paid once`, async () => {
    const r = await rig();
    try {
      const doc = r.m.kit.get(slug, 7).doc;
      arrive(r, 7, slug);
      let last;
      for (const s of doc.loop.steps) {
        const p = placeOf(doc, s.target);
        // standing at its door (a piece's) or beside it (a character's), as a player does
        r.clock.advance(WALK);
        last = await r.post(7, { op: "step", slug, step: s.id, x: p.x + 2, z: p.z + 2 });
        assert.equal(last.status, 200, `${s.id}: ${last.body.error}`);
      }
      assert.equal(last.body.finished, true);
      assert.equal(last.body.xp, SCORE_XP.kitStep.xp + SCORE_XP.kitQuest.xp);
      assert.equal(r.paid.filter(([, k]) => k === "kitQuest").length, 1);
    } finally {
      r.close();
    }
  });
}

test("kit quests: the house worlds take their files again until someone builds on them here", async () => {
  const r = await rig();
  try {
    const before = r.m.kit.get("arbitrum", 0).doc;
    assert.equal(before.theme.land, "contained", "seeded from the castle file");
    const file = JSON.parse(readFileSync(path.join(DIR, "arbitrum.json"), "utf8"));
    // a newer file: taken while nobody has edited it; kept once someone has
    const newer = new Map([["arbitrum", { ...loadShowcases(DIR).get("arbitrum"), about: "A newer about." }]]);
    let k2 = createKitWorlds({ db: r.m.db, showcases: newer, clock: r.clock, publish: true });
    assert.equal(k2.get("arbitrum", 0).doc.about, "A newer about.");
    k2.community.apply("arbitrum", 9, { admin: true, editor: true }, [{ kind: "meta", ref: "meta", value: { name: file.name, about: "Built here." } }]);
    k2 = createKitWorlds({ db: r.m.db, showcases: new Map([["arbitrum", { ...newer.get("arbitrum"), about: "Newer still." }]]), clock: r.clock, publish: true });
    assert.equal(k2.get("arbitrum", 0).doc.about, "Built here.");
  } finally {
    r.close();
  }
});

test("kit quests: XP only in a house world, and never to one who can build it", async () => {
  const r = await rig({ moderators: [9] });
  try {
    // your own world, published, a step at your feet: judged, nothing paid
    const made = await r.post(3, { op: "create", name: "Farm World" });
    assert.equal(made.status, 200, made.body.error);
    const slug = made.body.slug, doc = made.body.doc;
    const npc = { id: "n1", look: doc.npcs[0]?.look ?? "sendy", x: doc.spawn.x, z: doc.spawn.z, lines: ["hi"] };
    const saved = await r.post(3, { op: "save", slug, doc: { ...doc, npcs: [npc], loop: { ...doc.loop, steps: [{ id: "f1", title: "Talk", text: "Say hi.", target: "n1", do: "talk" }] } } });
    assert.equal(saved.status, 200, saved.body.error);
    assert.equal((await r.post(3, { op: "publish", slug })).status, 200);
    for (const a of [3, 4]) arrive(r, a, slug);
    arrive(r, 9, "robinhood");
    const own = await r.post(3, { op: "step", slug, step: "f1", x: npc.x, z: npc.z });
    assert.equal(own.status, 200, own.body.error);
    assert.deepEqual([own.body.xp, own.body.pays, own.body.finished], [0, false, true]);
    r.clock.advance(WALK);
    // someone else in that player's world: judged, nothing paid either (only the game's own worlds pay)
    assert.equal((await r.post(4, { op: "step", slug, step: "f1", x: npc.x, z: npc.z })).body.xp, 0);
    // a builder of the house world (a moderator): judged, nothing paid
    const hd = r.m.kit.get("robinhood", 9).doc, s1 = hd.loop.steps[0], at = placeOf(hd, s1.target);
    const mod = await r.post(9, { op: "step", slug: "robinhood", step: s1.id, x: at.x, z: at.z });
    assert.equal(mod.status, 200, mod.body.error);
    assert.equal(mod.body.xp, 0);
    assert.deepEqual(r.paid, []);
  } finally {
    r.close();
  }
});

test("kit quests: a record the browser kept for itself starts again; ids no longer in the quest are let go", async () => {
  const r = await rig();
  try {
    const doc = r.m.kit.get("robinhood", 5).doc, steps = doc.loop.steps;
    const put = (list) => r.m.db.prepare("INSERT INTO kit_progress (account, slug, done, at) VALUES (5, 'robinhood', ?, 0) ON CONFLICT (account, slug) DO UPDATE SET done = excluded.done").run(JSON.stringify(list));
    // the old build's own record of all but the last step: not counted (the server never judged it)
    put(steps.slice(0, -1).map((s) => s.id));
    assert.deepEqual(r.m.kit.progress(5, "robinhood"), []);
    const at = placeOf(doc, steps[0].target);
    arrive(r, 5, "robinhood");
    const first = await r.post(5, { op: "step", slug: "robinhood", step: steps[0].id, x: at.x, z: at.z });
    assert.equal(first.status, 200, first.body.error);
    assert.equal(first.body.finished, false, "no loop bonus off a record the browser wrote");
    // a judged record crowded with ids that left the quest: they go, the finished mark stays, nothing pays twice
    put(["#", ...Array.from({ length: 60 }, (_, k) => `old${k}`), steps[0].id, "*"]);
    r.clock.advance(WALK);
    const b = placeOf(doc, steps[1].target);
    const next = await r.post(5, { op: "step", slug: "robinhood", step: steps[1].id, x: b.x, z: b.z });
    assert.equal(next.status, 200, next.body.error);
    assert.deepEqual(next.body.done, [steps[0].id, steps[1].id]);
    assert.equal(next.body.finished, true);
    const row = JSON.parse(r.m.db.prepare("SELECT done FROM kit_progress WHERE account = 5").get().done);
    assert.deepEqual(row, ["#", steps[0].id, steps[1].id, "*"]);
    r.clock.advance(WALK);
    assert.equal((await r.post(5, { op: "step", slug: "robinhood", step: steps[1].id, x: b.x, z: b.z })).status, 409, "a step done isn't done again");
  } finally {
    r.close();
  }
});

test("kit quests: a step is timed by the way to it: a page posting each step's own coordinates a few seconds apart waits as long as the walk; a player at a run never does", async () => {
  const r = await rig();
  try {
    assert.equal(QUEST.speed, 40, "the world's own top speed (world.mjs LIMITS.maxSpeed); a run is 8.8");
    const slug = "robinhood", doc = r.m.kit.get(slug, 1).doc, steps = doc.loop.steps;
    const at = (s) => placeOf(doc, s.target);
    const post = (a, s) => r.post(a, { op: "step", slug, step: s.id, x: at(s).x, z: at(s).z });
    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    // a script: no page ever opened the world; it posts the first step's own coordinates at once, then every 3 s
    assert.equal((await post(1, steps[0])).status, 429, "it arrives now: nothing is judged in its first moments");
    let waited = 0, done = 0, from = doc.spawn;
    const t0 = r.clock();
    for (let k = 0; k < 2000 && done < steps.length; k++) {
      r.clock.advance(QUEST.gapMs);
      const res = await post(1, steps[done]);
      if (res.status === 429) waited++;
      else {
        assert.equal(res.status, 200, res.body.error);
        // never sooner than the way from the last place took at 40 m/s, less the two places' own reach (12 m and up)
        from = at(steps[done++]);
      }
    }
    assert.equal(done, steps.length, "it gets there in the end: at the pace of the way, no faster");
    const whole = steps.reduce((sum, s, i) => sum + Math.max(0, dist(i ? at(steps[i - 1]) : doc.spawn, at(s)) - 60), 0); // (60: two places' reach at the most here)
    assert.ok((r.clock() - t0) / 1000 >= whole / QUEST.speed, "the whole quest took at least its way at top speed");
    // the far pair: three seconds are not enough, the way's time is
    const far = steps.map((s, i) => (i ? dist(at(steps[i - 1]), at(s)) : dist(doc.spawn, at(s)))).reduce((m, d) => Math.max(m, d), 0);
    if (far > QUEST.gapMs / 1000 * QUEST.speed + 80) assert.ok(waited > 0, `a ${Math.round(far)} m leg was held`);
    // a player: opens the world, runs each leg at 8.8 m/s (never under the three seconds), and is never told to wait
    r.m.kit.arrive(2, slug);
    let was = doc.spawn;
    for (const s of steps) {
      r.clock.advance(Math.max(QUEST.gapMs, (dist(was, at(s)) / 8.8) * 1000));
      const res = await post(2, s);
      assert.equal(res.status, 200, `${s.id}: ${res.body.error}`);
      was = at(s);
    }
    assert.equal(r.m.kit.progressRow(2, slug).finished, true);
    // asking for the progress is the arrival (the page does at load); asking again never moves it
    const before = r.m.db.prepare("SELECT at FROM kit_progress WHERE account = 3 AND slug = ?").get(slug);
    assert.equal(before, undefined);
    await r.get(3, `op=progress&slug=${slug}`);
    const t1 = r.m.db.prepare("SELECT at FROM kit_progress WHERE account = 3 AND slug = ?").get(slug).at;
    r.clock.advance(60_000);
    await r.get(3, `op=progress&slug=${slug}`);
    assert.equal(r.m.db.prepare("SELECT at FROM kit_progress WHERE account = 3 AND slug = ?").get(slug).at, t1);
  } finally {
    r.close();
  }
});
