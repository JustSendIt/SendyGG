/**
 * A Send ID's quest in the browser (public/js/kit/progress.js): each step goes to the server in order with where the
 * player stood; "a moment" (429) or no answer sends the same step again; a step it refuses takes the quest back to the
 * server's record, so the browser and the server never drift apart (the rest of the quest's XP isn't lost).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { clientUrl, real, stub } from "./client-harness.mjs";

real("kit/progress.js");
stub("net.js", { NET: { testnet: false } });
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const { createProgress } = await import(clientUrl("kit/progress.js"));

const STEPS = [{ id: "s1" }, { id: "s2" }, { id: "s3" }];
function rig(answers) {
  const sent = [], judged = [];
  let resynced = 0;
  globalThis.fetch = async (url, init) => {
    const op = new URL(url, "http://x").searchParams.get("op");
    if (init?.body) sent.push(JSON.parse(init.body));
    const a = answers[op].shift();
    if (a === "down") throw new Error("offline");
    return { ok: a.status === 200, status: a.status, json: async () => a.body ?? {} };
  };
  const p = createProgress({ slug: "robinhood", steps: () => STEPS, pos: () => ({ x: 4, z: 5 }), onJudged: (r) => judged.push(r), onResync: () => resynced++, wait: async () => {} });
  const settle = () => new Promise((r) => setTimeout(r, 20));
  return { p, sent, judged, settle, resynced: () => resynced };
}

test("kit progress: a Send ID's steps, judged in order, again after a moment or a dropped connection", async () => {
  store.clear();
  const r = rig({
    progress: [{ status: 200, body: { done: [], judged: true } }],
    step: [{ status: 200, body: { xp: 10 } }, { status: 429 }, "down", { status: 200, body: { xp: 10 } }],
  });
  await r.p.load();
  r.p.done("s1");
  r.p.done("s2");
  assert.equal(r.p.current().id, "s3", "the quest goes on at once");
  await r.settle();
  assert.deepEqual(r.sent.map((b) => [b.step, b.x, b.z]), [["s1", 4, 5], ["s2", 4, 5], ["s2", 4, 5], ["s2", 4, 5]]);
  assert.deepEqual(r.judged.map((j) => [j.ok, j.xp]), [[true, 10], [true, 10]]);
});

test("kit progress: a step the server refuses takes the quest back to its record; a Send ID's record beats the browser's", async () => {
  store.clear();
  store.set("kit.loop.robinhood", JSON.stringify(["s1", "s2"])); // (kept here before: the server never judged s2)
  const r = rig({
    progress: [{ status: 200, body: { done: ["s1"], judged: true } }, { status: 200, body: { done: ["s1"], judged: true } }],
    step: [{ status: 409, body: { error: "go to it first" } }],
  });
  await r.p.load();
  assert.equal(r.p.current().id, "s2", "the server's record, not the browser's");
  r.p.done("s2");
  assert.equal(r.p.current().id, "s3");
  await r.settle();
  assert.equal(r.p.current().id, "s2", "back where the server has it");
  assert.equal(r.resynced(), 1);
  assert.deepEqual(JSON.parse(store.get("kit.loop.robinhood")), ["s1"]);
});

test("kit progress: a guest's quest stays in the browser", async () => {
  store.clear();
  store.set("kit.loop.robinhood", JSON.stringify(["s1"]));
  const r = rig({ progress: [{ status: 200, body: { done: [] } }], step: [{ status: 200, body: { guest: true, xp: 0 } }] });
  await r.p.load();
  assert.equal(r.p.current().id, "s2");
  r.p.done("s2");
  await r.settle();
  assert.equal(r.p.current().id, "s3");
  assert.equal(r.sent.length, 1);
});
