/**
 * Community worlds (kitcommunity.mjs, public/js/kit/collab.js; game/KIT.md) through the real meta routes: a live
 * level-10 SendRH community's founder opens its one world; its verified members build it together (two at once never
 * overwrite each other's things; on the same thing the later edit wins); anyone else plays it; every edit is kept and
 * attributed; a member undoes their own, an admin anyone's, all of one member's, or rolls back; admins lock islands,
 * the theme and the quest; the house worlds (the showcases) are built by the owner, moderators and their co-admins.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { rateLimiter } from "../../sendrh/util.mjs";
import { createKitWorlds } from "../kitworlds.mjs";
import { metaRoute } from "../routes.mjs";
import { applyEdit, diffDocs, lockOf } from "../../public/js/kit/collab.js";
import { blankWorld, normalise } from "../../public/js/kit/format.js";
import { clockAt, fakeFacts, fakeSessions, store } from "./helpers.mjs";

// community 7: live, level 12, founded by #1, verified members #1 #2 #3 (#4 a member who no longer holds);
// community 8: live but level 9, founded by #5
const COMMUNITIES = { 7: { id: 7n, founder: 1n, live: true, level: 12n }, 8: { id: 8n, founder: 5n, live: true, level: 9n } };
const VERIFIED = { 7: [1, 2, 3], 8: [5] };
const reader = {
  info: async (cid) => COMMUNITIES[Number(cid)] ?? { id: 0n, founder: 0n, live: false, level: 0n },
  member: async (cid, a) => ({ verified: (VERIFIED[Number(cid)] ?? []).includes(Number(a)) }),
  of: async (a) => Object.keys(COMMUNITIES).filter((c) => [...(VERIFIED[c] ?? []), 4].includes(Number(a))).map(BigInt),
};
const SHOW = new Map([["robinhood", { ...blankWorld("Robinhood World"), slug: "robinhood", banner: "Unofficial fan world" }]]);

async function rig() {
  const clock = clockAt();
  const s = store(clock);
  const m = { sessions: fakeSessions(), facts: fakeFacts({ moderators: [9] }), progress: s.progress, db: s.db, clock, limit: rateLimiter(clock), kit: createKitWorlds({ db: s.db, showcases: SHOW, clock, publish: true, community: reader }) };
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
  const post = async (a, body) => {
    const res = await fetch(base, { method: "POST", headers: { ...head(a), "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const get = async (a, qs) => {
    const res = await fetch(`${base}?${qs}`, { headers: head(a) });
    return { status: res.status, body: await res.json() };
  };
  return { clock, m, post, get, close: () => (server.close(), s.close()) };
}
const piece = (id, x, z, extra = {}) => ({ id, kind: "kit", ref: "tower", x, z, y: 0, ry: 0, s: 1, ...extra });

test("collab: a change is small edits; applying them gives the same world; locks cover a piece's island, the theme and the quest", () => {
  const a = blankWorld("Edit Me");
  const next = normalise({ ...a, name: "Edited", objects: [...a.objects.map((o) => ({ ...o, x: o.x + 3 })), piece("t1", 10, 0)], islands: [...a.islands, { id: "far", x: 120, z: 0, r: 20 }], bridges: [["home", "far"]] }).doc;
  const edits = diffDocs(a, next);
  assert.deepEqual(edits.map((e) => `${e.kind}:${e.ref}`).sort(), ["bridge:far:home", "island:far", "meta:meta", "object:t1", "object:welcome"].sort());
  let d = a;
  for (const e of edits) d = applyEdit(d, e).doc;
  const pairs = (x) => ({ ...x, bridges: x.bridges.map((b) => [...b].sort()) }); // (a bridge is a pair: either order)
  assert.deepEqual(pairs(d), pairs(next));
  assert.deepEqual(lockOf(a, { kind: "object", ref: "t1", value: piece("t1", 10, 0) }), ["i:home"]);
  assert.deepEqual(lockOf(a, { kind: "step", ref: "s1", value: null }), ["quest"]);
  assert.deepEqual(lockOf(a, { kind: "theme", ref: "theme", value: a.theme }), ["theme"]);
  // an edit can't make a world the sanitiser wouldn't
  assert.equal(applyEdit(a, { kind: "object", ref: "x", value: { kind: "kit", ref: "hall", act: { type: "link", url: "javascript:alert(1)" } } }).after.act.url, undefined);
});

test("community worlds: only a live level-10 community's founder (or a moderator) opens its one world; its verified members build it, others play it", async () => {
  const r = await rig();
  try {
    assert.equal((await r.post(2, { op: "open", community: 7, name: "Seven" })).status, 403, "a member, not the founder");
    assert.equal((await r.post(5, { op: "open", community: 8, name: "Eight" })).status, 409, "level 9");
    const made = await r.post(1, { op: "open", community: 7, name: "Seven Town" });
    assert.equal(made.status, 200);
    assert.equal(made.body.slug, "seventown");
    assert.equal((await r.post(9, { op: "open", community: 7, name: "Again" })).status, 409, "one world a community");
    // private until its admins publish it: its builders see it, nobody else does
    assert.equal((await r.get(2, "op=get&slug=seventown")).body.role.editor, true);
    assert.equal((await r.get(4, "op=get&slug=seventown")).status, 404, "a member who no longer holds isn't a builder");
    assert.equal((await r.get(0, "op=get&slug=seventown")).status, 404);
    assert.equal((await r.post(2, { op: "publish", slug: "seventown" })).status, 403, "only admins publish");
    assert.equal((await r.post(1, { op: "publish", slug: "seventown" })).body.status, "published");
    const g = await r.get(4, "op=get&slug=seventown");
    assert.equal(g.status, 200);
    assert.equal(g.body.role.editor, false);
    assert.equal((await r.post(4, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "t9", value: piece("t9", 5, 5) }] })).status, 403, "they play it, but can't build");
    assert.equal((await r.post(0, { op: "edit", slug: "seventown", edits: [] })).status, 403);
    // the players' list shows it as a community world; the house world is featured
    const list = (await r.get(0, "op=list")).body;
    assert.deepEqual(list.featured.map((w) => w.slug), ["robinhood"]);
    assert.ok(list.worlds.find((w) => w.slug === "seventown").community);
    const mine = (await r.get(2, "op=communities")).body.communities;
    assert.deepEqual(mine.map((c) => [c.community, c.eligible, c.world]), [[7, true, "seventown"]]);
    assert.deepEqual((await r.get(5, "op=communities")).body.communities.map((c) => [c.community, c.eligible, c.founder]), [[8, false, true]], "level 9: not yet");
  } finally {
    r.close();
  }
});

test("community worlds: two members at once keep both their things; the later edit wins the same thing; every edit is attributed and can be undone", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "open", community: 7, name: "Seven Town" });
    const v0 = (await r.get(2, "op=changes&slug=seventown&since=0")).body.version;
    // #2 and #3 edit at once from the same version: different things, then the same one
    const a = await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "a1", value: piece("a1", 6, 0) }] });
    const b = await r.post(3, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "b1", value: piece("b1", -6, 0) }] });
    assert.ok(a.body.results[0].ok && b.body.results[0].ok);
    await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "a1", value: piece("a1", 6, 0, { label: "Two's" }) }] });
    await r.post(3, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "a1", value: piece("a1", 6, 0, { label: "Three's" }) }] });
    const ch = (await r.get(2, `op=changes&slug=seventown&since=${v0}`)).body;
    assert.deepEqual(ch.edits.map((e) => [e.account, e.ref]), [[2, "a1"], [3, "b1"], [2, "a1"], [3, "a1"]]);
    assert.ok(ch.editing.includes(2), "#2 shows as editing now");
    let doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.equal(doc.objects.find((o) => o.id === "a1").label, "Three's", "the later edit wins");
    assert.ok(doc.objects.find((o) => o.id === "b1"), "and #3's own piece is kept");
    // undo: #2 can't undo #3's edit; #3 can; an admin can undo anyone's
    const last = ch.edits[3].seq;
    assert.equal((await r.post(2, { op: "undo", slug: "seventown", seq: last })).status, 403);
    assert.equal((await r.post(3, { op: "undo", slug: "seventown", seq: last })).status, 200);
    doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.equal(doc.objects.find((o) => o.id === "a1").label, "Two's");
    // an admin: everything #2 did, then roll back to before anyone built
    await r.post(1, { op: "undoall", slug: "seventown", account: 2 });
    doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.equal(doc.objects.find((o) => o.id === "a1"), undefined);
    assert.ok(doc.objects.find((o) => o.id === "b1"));
    await r.post(1, { op: "rollback", slug: "seventown", seq: v0 });
    doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.equal(doc.objects.find((o) => o.id === "b1"), undefined);
    const hist = (await r.get(1, "op=history&slug=seventown")).body.edits;
    assert.ok(hist.length >= 7 && hist.every((e) => e.account > 0));
  } finally {
    r.close();
  }
});

test("community worlds: admins lock islands, the theme and the quest; co-admins; the house world is the owner's, moderators' and their co-admins'", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "open", community: 7, name: "Seven Town" });
    assert.equal((await r.post(2, { op: "lock", slug: "seventown", key: "i:home" })).status, 403, "a member can't lock");
    assert.deepEqual((await r.post(1, { op: "lock", slug: "seventown", key: "i:home" })).body.locks, ["i:home"]);
    await r.post(1, { op: "lock", slug: "seventown", key: "theme" });
    const refused = await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "x1", value: piece("x1", 3, 3) }, { kind: "theme", ref: "theme", value: { accent: "#ff0000" } }] });
    assert.deepEqual(refused.body.results.map((x) => x.ok), [false, false], "a piece on a locked island, the locked theme");
    const admin = await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "x1", value: piece("x1", 3, 3) }] });
    assert.equal(admin.body.results[0].ok, true);
    assert.equal((await r.post(1, { op: "lock", slug: "seventown", key: "i:nowhere" })).status, 400);
    // co-admins: the founder names verified members only, five at most
    assert.equal((await r.post(1, { op: "coadmin", slug: "seventown", account: 4 })).status, 409, "not verified");
    assert.deepEqual((await r.post(1, { op: "coadmin", slug: "seventown", account: 2 })).body.admins, [2]);
    assert.equal((await r.post(2, { op: "coadmin", slug: "seventown", account: 3 })).status, 403, "a co-admin doesn't name others");
    assert.equal((await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "x2", value: piece("x2", 4, 4) }] })).body.results[0].ok, true, "a co-admin builds on locked parts");
    // the house world: players play it; the moderator builds it and names a co-admin, who builds too
    assert.equal((await r.get(2, "op=get&slug=robinhood")).body.role.editor, false);
    assert.equal((await r.post(2, { op: "edit", slug: "robinhood", edits: [{ kind: "object", ref: "h1", value: piece("h1", 2, 2) }] })).status, 403);
    assert.equal((await r.post(9, { op: "edit", slug: "robinhood", edits: [{ kind: "object", ref: "h1", value: piece("h1", 2, 2) }] })).body.results[0].ok, true);
    await r.post(9, { op: "coadmin", slug: "robinhood", account: 2 });
    assert.equal((await r.post(2, { op: "edit", slug: "robinhood", edits: [{ kind: "object", ref: "h2", value: piece("h2", 8, 2) }] })).body.results[0].ok, true);
    const show = (await r.get(0, "op=get&slug=robinhood")).body;
    assert.equal(show.showcase, true);
    assert.ok(show.doc.objects.find((o) => o.id === "h2"));
    assert.equal(show.doc.banner, "Unofficial fan world", "an edit never takes the banner off");
    // limits: a batch of edits counts against the minute's 120
    const many = Array.from({ length: 40 }, (_, k) => ({ kind: "object", ref: `m${k}`, value: piece(`m${k}`, 1, k % 10) }));
    let last;
    for (let k = 0; k < 4; k++) last = await r.post(3, { op: "edit", slug: "seventown", edits: many });
    assert.equal(last.status, 429);
  } finally {
    r.close();
  }
});

test("community worlds (review): an edit's side effects are its own rows and under the locks; island moves count the islands they cover; rollback restores the world as it was", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "open", community: 7, name: "Seven Town" });
    // a quest step at a new piece; the quest locked: a member deleting the piece would drop the step, so it's refused
    await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "p1", value: piece("p1", 6, 6) }, { kind: "step", ref: "s9", value: { id: "s9", title: "Go to p1", target: "p1", do: "visit" } }] });
    await r.post(1, { op: "lock", slug: "seventown", key: "quest" });
    const del = await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "p1", value: null }] });
    assert.equal(del.body.results[0].ok, false, "the step it would drop is in the locked quest");
    // the admin deletes it: two rows (the piece, the step), one change; undoing it puts both back
    const adm = await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "p1", value: null }] });
    const grp = adm.body.results[0].grp;
    const rows = (await r.get(1, "op=history&slug=seventown")).body.edits.filter((e) => e.grp === grp);
    assert.deepEqual(rows.map((e) => e.kind).sort(), ["object", "step"]);
    await r.post(1, { op: "undo", slug: "seventown", seq: grp });
    let doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.ok(doc.objects.find((o) => o.id === "p1") && doc.loop.steps.find((s) => s.id === "s9"), "the piece and its step are back");
    // islands: a second island, locked; moving the unlocked one over it is the locked one's business
    await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "island", ref: "far", value: { id: "far", name: "Far", x: 200, z: 0, r: 30 } }] });
    await r.post(1, { op: "lock", slug: "seventown", key: "i:far" });
    const home = doc.islands.find((i) => i.id === "home");
    const move = await r.post(2, { op: "edit", slug: "seventown", edits: [{ kind: "island", ref: "home", value: { ...home, x: 195 } }] });
    assert.equal(move.body.results[0].ok, false);
    // rollback: to before the island existed, undo rows and all
    const before = (await r.get(1, "op=changes&slug=seventown&since=0")).body.version;
    await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "z1", value: piece("z1", -5, -5) }] });
    const z = (await r.get(1, "op=history&slug=seventown")).body.edits[0].seq;
    await r.post(1, { op: "undo", slug: "seventown", seq: z });
    await r.post(1, { op: "edit", slug: "seventown", edits: [{ kind: "object", ref: "z1", value: piece("z1", -9, -9) }] });
    await r.post(1, { op: "rollback", slug: "seventown", seq: before });
    doc = (await r.get(1, "op=get&slug=seventown")).body.doc;
    assert.equal(doc.objects.find((o) => o.id === "z1"), undefined, "as it was at that point");
    assert.ok(doc.islands.find((i) => i.id === "far"));
    // more than 40 edits at once is refused, never cut short
    const many = Array.from({ length: 41 }, (_, k) => ({ kind: "object", ref: `n${k}`, value: piece(`n${k}`, 1, 1) }));
    assert.equal((await r.post(1, { op: "edit", slug: "seventown", edits: many })).status, 413);
  } finally {
    r.close();
  }
});

test("community worlds (review): a private world's history is its builders'; a co-admin who left isn't one; a new showcase never takes a house world's slot", async () => {
  const r = await rig();
  try {
    await r.post(1, { op: "open", community: 7, name: "Seven Town" });
    assert.equal((await r.get(0, "op=history&slug=seventown")).status, 404);
    assert.equal((await r.get(4, "op=history&slug=seventown")).status, 404);
    assert.equal((await r.get(2, "op=history&slug=seventown")).status, 200);
    await r.post(1, { op: "coadmin", slug: "seventown", account: 3 });
    VERIFIED[7] = [1, 2];
    r.clock.advance(61_000); // (the server reads the chain again after a minute)
    try {
      assert.equal((await r.get(3, "op=get&slug=seventown")).status, 404, "no longer holds: neither co-admin nor builder");
    } finally {
      VERIFIED[7] = [1, 2, 3];
    }
    // the same store again with a new showcase ahead of robinhood: no clash, both there
    const kit2 = createKitWorlds({ db: r.m.db, showcases: new Map([["aaa", { ...blankWorld("Aaa World"), slug: "aaa" }], ...SHOW]), clock: r.clock, publish: true, community: reader });
    assert.ok(kit2.community.isHouse("aaa") && kit2.community.isHouse("robinhood"));
  } finally {
    r.close();
  }
});
