// Send Royale's server half (meta/royale.mjs): a party queues as one team, the lobby starts when it's due, the match
// runs in its own thread (royale-worker.mjs) and talks to each page alone; a page that drops comes back with its token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { partyPeek } from "../invites.mjs";
import { createRoyale, ROYALE_SERVER } from "../royale.mjs";

function fakeWs() {
  const ws = new EventEmitter();
  ws.sent = [];
  ws.send = (s) => ws.sent.push(JSON.parse(s));
  ws.ping = () => {};
  ws.close = () => ws.emit("close");
  ws.terminate = () => ws.emit("close");
  ws.say = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
  ws.last = (t) => [...ws.sent].reverse().find((m) => m.t === t);
  ws.batched = () => ws.sent.filter((m) => m.t === "b").flatMap((m) => m.m);
  return ws;
}
const until = async (f, ms = 8000) => {
  const t0 = Date.now();
  while (!f()) {
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

test("royale server: a party queues as one team; the lobby starts when due; the match talks to each page; a dropped page comes back", async (t) => {
  let now = 1_000_000;
  const xp = [];
  const R = createRoyale({ clock: () => now, score: (a, k) => (xp.push([a, k]), 20), log: () => {} });
  t.after(() => R.stop()); // (never a match thread left running)
  const a = fakeWs(), b = fakeWs(), c = fakeWs();
  await R.connect(a, {}, async () => ({ account: 7, name: "Ann" }));
  await R.connect(b, {}, async () => null);
  await R.connect(c, {}, async () => null);
  assert.equal(a.last("hello").guest, false);
  assert.equal(b.last("hello").guest, true);
  // a party of two
  a.say({ t: "party" });
  const code = a.last("party").code;
  assert.match(code, /^[A-Z]{6}$/);
  assert.equal(R.has(code), true);
  b.say({ t: "join", code: code.toLowerCase() });
  assert.equal(b.last("party").members.length, 2);
  // an invite reads the party by its code (invites.mjs partyPeek): who's in, room for more, its page
  assert.deepEqual(R.peek(code), { count: 2, max: ROYALE_SERVER.partyMax, accounts: [7], open: true });
  assert.equal(partyPeek({ royale: R })(code).page, "/royale");
  assert.equal(R.peek("ZZZZZZ"), null);
  // a party of one left: its one member hears it's gone
  const solo = fakeWs();
  await R.connect(solo, {}, async () => null);
  solo.say({ t: "party" });
  const soloCode = solo.last("party").code;
  solo.say({ t: "unparty" });
  assert.equal(solo.last("party").code, null);
  assert.equal(R.has(soloCode), false);
  b.say({ t: "queue", mode: "duo" });
  assert.match(b.last("say").text, /host/);
  a.say({ t: "queue", mode: "duo" });
  assert.equal(a.last("lobby").people, 2);
  assert.equal(b.last("lobby").people, 2);
  c.say({ t: "queue", mode: "duo" });
  assert.equal(c.last("lobby").people, 3);
  // not due yet; then due (quiet long enough)
  R.tick();
  assert.equal(R.stats().matches.length, 0);
  now += ROYALE_SERVER.quietMs + 1;
  R.tick();
  const st = R.stats();
  assert.equal(st.matches.length, 1);
  assert.equal(st.matches[0].people, 3);
  const sa = a.last("start"), sb = b.last("start"), sc = c.last("start");
  assert.ok(sa && sb && sc && sa.id === sb.id && sa.seed === sc.seed && sa.token !== sb.token);
  // each page gets its own match intro (the party on one team, the other person on another)
  await until(() => a.batched().some((m) => m.t === "match") && b.batched().some((m) => m.t === "match") && c.batched().some((m) => m.t === "match"));
  const ma = a.batched().find((m) => m.t === "match"), mb = b.batched().find((m) => m.t === "match"), mc = c.batched().find((m) => m.t === "match");
  assert.equal(ma.players, 100);
  assert.equal(ma.team, mb.team);
  assert.notEqual(ma.team, mc.team);
  assert.equal(ma.mates.length, 2);
  await until(() => a.batched().some((m) => m.t === "s"));
  // b drops and comes back with its token on a new page
  b.emit("close");
  const b2 = fakeWs();
  await R.connect(b2, {}, async () => null);
  b2.say({ t: "back", token: sb.token });
  await until(() => b2.batched().some((m) => m.t === "match" && m.you === sb.pid));
  // a stranger's token gets nothing
  const d = fakeWs();
  await R.connect(d, {}, async () => null);
  d.say({ t: "back", token: "nope" });
  assert.equal(d.last("closed").why, "gone");
  // everyone leaves on the rocket: the match ends and its thread with it; no match was played, so no XP
  a.say({ t: "leave" });
  b2.say({ t: "leave" });
  c.say({ t: "leave" });
  await until(() => R.stats().matches.length === 0);
  assert.deepEqual(xp, []);
  assert.equal(a.batched().some((m) => m.t === "out"), false, "a page that left (Play again) hears nothing more of its match");
  R.stop();
});

test("royale server: a lobby waits its turn when every match thread is busy", async () => {
  let now = 0;
  const spawned = [];
  const fakeWorker = () => { const w = new EventEmitter(); w.postMessage = () => {}; w.terminate = () => w.emit("exit"); spawned.push(w); return w; };
  const R = createRoyale({ clock: () => now, spawn: fakeWorker, log: () => {} });
  const pages = [];
  for (let i = 0; i <= ROYALE_SERVER.matches; i++) {
    const w = fakeWs();
    await R.connect(w, {}, async () => null);
    w.say({ t: "queue", mode: "solo" });
    now += ROYALE_SERVER.quietMs + 1;
    for (const x of spawned) x.emit("message", { t: "stats", ms: 1, alive: 100, at: 1 }); // (each thread still answering)
    R.tick();
    pages.push(w);
  }
  assert.equal(spawned.length, ROYALE_SERVER.matches);
  assert.equal(pages.at(-1).last("lobby").busy, true);
  // one ends: the waiting lobby starts
  spawned[0].emit("exit");
  assert.equal(spawned.length, ROYALE_SERVER.matches + 1);
  assert.ok(pages.at(-1).last("start"));
  R.stop();
});

test("royale server: a match whose thread stops answering is ended and its slot freed; a page's odd values never reach it", async () => {
  let now = 0;
  const spawned = [], posted = [];
  const fakeWorker = () => { const w = new EventEmitter(); w.postMessage = (m) => posted.push(m); w.terminate = () => w.emit("exit"); spawned.push(w); return w; };
  const R = createRoyale({ clock: () => now, spawn: fakeWorker, log: () => {} });
  const w = fakeWs();
  await R.connect(w, {}, async () => null);
  w.say({ t: "queue", mode: "solo" });
  now += ROYALE_SERVER.quietMs + 1;
  R.tick();
  assert.equal(R.stats().matches.length, 1);
  // what crosses to the thread: plain values only (an object with its own toString never does)
  w.say({ t: "pick", id: { toString: 0 }, k: 1 });
  w.say({ t: "mv", p: [1, { valueOf: 0 }, 3], r: 0.5 });
  const sent = posted.filter((m) => m.t === "in").map((m) => m.msg);
  assert.deepEqual(sent, [{ t: "pick", k: 1 }, { t: "mv", r: 0.5 }]);
  // a status every 5 s keeps it; none for stuckMs ends it
  now += ROYALE_SERVER.stuckMs - 1000;
  spawned[0].emit("message", { t: "stats", ms: 2, alive: 99, at: 30 });
  now += ROYALE_SERVER.stuckMs - 1000;
  R.tick();
  assert.equal(R.stats().matches.length, 1);
  now += 2000;
  R.tick();
  assert.equal(R.stats().matches.length, 0);
  assert.match(w.last("say").text, /snag/);
  R.stop();
});

/** A server with match threads that do nothing on their own: the test says what each one sends. */
async function fakeServer() {
  let now = 1_000_000;
  const spawned = [], xp = [];
  const fakeWorker = (spec) => { const w = new EventEmitter(); w.spec = spec; w.posted = []; w.postMessage = (m) => w.posted.push(m); w.terminate = () => w.emit("exit"); spawned.push(w); return w; };
  const R = createRoyale({ clock: () => now, spawn: fakeWorker, score: (acc, k) => (xp.push([acc, k]), 20), log: () => {} });
  const page = async (who = null) => { const w = fakeWs(); await R.connect(w, {}, async () => who); return w; };
  return { R, spawned, xp, page, later: (ms) => (now += ms) };
}

test("royale server: a party outlives the move to its match's island (a new page each), and queues together again after", async () => {
  const { R, spawned, page, later } = await fakeServer();
  const a = await page(), b = await page(), c = await page();
  a.say({ t: "party" });
  const code = a.last("party").code;
  b.say({ t: "join", code });
  c.say({ t: "join", code });
  a.say({ t: "queue", mode: "squad" });
  later(ROYALE_SERVER.quietMs + 1);
  R.tick();
  const [ta, tb] = [a.last("start").token, b.last("start").token];
  // each page goes to the match's island (a new page); a and b come back, c never does
  for (const w of [a, b, c]) w.emit("close");
  const b2 = await page(), a2 = await page();
  b2.say({ t: "back", token: tb });
  a2.say({ t: "back", token: ta });
  assert.equal(a2.last("party").code, code, "still in the party");
  assert.equal(a2.last("party").host, a2.last("hello").you, "and still its host");
  assert.equal(a2.last("party").members.length, 3, "c's place waits for its page");
  // the match ends: c's page never came back, so its place goes; the two left queue as one
  spawned[0].emit("exit");
  assert.equal(a2.last("party").members.length, 2);
  a2.say({ t: "queue", mode: "squad" });
  assert.equal(b2.last("lobby").people, 2);
  R.stop();
});

test("royale server: what a page says before its hello waits for it (who it is decides a join)", async () => {
  const { R, page } = await fakeServer();
  const host = await page();
  host.say({ t: "party" });
  const code = host.last("party").code;
  const w = fakeWs();
  let letIn;
  const joined = R.connect(w, {}, () => new Promise((r) => (letIn = r)));
  w.say({ t: "join", code }); // (before the server knows who it is)
  assert.equal(w.sent.length, 0);
  letIn({ account: 9, name: "Bo" });
  await joined;
  const order = w.sent.map((m) => m.t);
  assert.ok(order.indexOf("hello") < order.indexOf("party"), `hello, then the party (${order.join(", ")})`);
  assert.equal(w.last("party").members.length, 2);
  R.stop();
});

test("royale server: a match that ends while a page is away hands it its result when it comes back; Play again lets go of the match", async () => {
  const { R, spawned, page, later, xp } = await fakeServer();
  const a = await page({ account: 7, name: "Ann" }), b = await page();
  a.say({ t: "queue", mode: "solo" });
  b.say({ t: "queue", mode: "solo" });
  later(ROYALE_SERVER.quietMs + 1);
  R.tick();
  const sa = a.last("start"), sb = b.last("start"), W = spawned[0];
  // Play again: b leaves; what its match says after is not sent to it
  b.say({ t: "leave" });
  const nb = b.sent.length;
  W.emit("message", { t: "out", batch: [[sb.pid, [{ t: "s", c: 1 }]]] });
  assert.equal(b.sent.length, nb, "nothing more of its match");
  // a's page reloads; meanwhile it wins and the match ends
  a.emit("close");
  W.emit("message", { t: "out", batch: [[sa.pid, [{ t: "you", place: 1, kills: 3, dmg: 240, played: true }]]] });
  W.emit("exit");
  assert.equal(xp.length, 2, "its XP (match and win) once");
  const a2 = await page({ account: 7, name: "Ann" });
  a2.say({ t: "back", token: sa.token });
  const c = a2.last("closed");
  assert.equal(c.why, "over");
  assert.equal(c.final.place, 1);
  assert.equal(c.xp, 40);
  R.stop();
});

test("royale server: a match that won't start sends its lobby's pages back to Play", async () => {
  let now = 0;
  const R = createRoyale({ clock: () => now, spawn: () => { throw new Error("no thread"); }, log: () => {} });
  const w = fakeWs();
  await R.connect(w, {}, async () => null);
  w.say({ t: "queue", mode: "solo" });
  assert.ok(w.last("lobby").mode);
  now += ROYALE_SERVER.quietMs + 1;
  R.tick();
  assert.equal(w.last("lobby").mode, null, "off the lobby");
  assert.match(w.last("say").text, /didn't start/);
  w.say({ t: "queue", mode: "solo" });
  assert.ok(w.last("lobby").mode, "and Play works again");
  R.stop();
});
