import { test } from "node:test";
import assert from "node:assert/strict";
import { ANIMS, LIMITS, createWorld } from "../world.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

/** The Universe level of each Send ID (xp.mjs's plate and ensure), from a table a test may change. */
function fakeXp(levels = {}) {
  const x = { levels, ensured: [] };
  x.plate = (a) => (a > 0 ? x.levels[a] ?? { level: 1 + a, title: "Fresh Sender" } : null);
  x.ensure = async (a) => (x.ensured.push(a), x.plate(a));
  return x;
}

/** A world over fakes; `join(account, region)` connects a socket and says hello. */
function setup({ facts = fakeFacts(), limits = {}, barks, xp = fakeXp(), badgeOf = null } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const logs = [];
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts, progress: s.progress, barks, clock, log: (m) => logs.push(m), limits: { helloMs: 60_000, ...limits }, random: () => 0.5, xp, badgeOf });
  async function join(account, region = "town", p = [0, 0, 0]) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p, ry: 0 });
    return { ws, pl };
  }
  return { clock, world, join, s, facts, logs, done: () => (world.stop(), s.close()) };
}

test("world: a Send ID is welcomed with its card; others see it join, move and leave", async () => {
  const w = setup({ facts: fakeFacts({ loadouts: { 7: { head: 65793 } } }), xp: fakeXp({ 7: { level: 12, title: "Send Apprentice" } }) });
  try {
    const a = await w.join(7);
    const hi = a.ws.last("welcome");
    assert.equal(hi.region, "town");
    assert.equal(hi.instance, 1);
    assert.deepEqual(hi.you, { id: a.pl.id, account: 7, name: "@player7", loadout: { head: 65793 }, colors: hi.you.colors, lv: { level: 12, title: "Send Apprentice" }, sendling: null, ski: null, car: null, guest: false, readOnly: false, moderator: false });
    assert.match(hi.you.colors.primary, /^#[0-9a-f]{6}$/);
    const b = await w.join(8);
    const join = a.ws.last("join");
    assert.equal(join.account, 8);
    assert.deepEqual(join.lv, { level: 9, title: "Fresh Sender" });
    assert.equal(join.power, undefined, "no on-chain points on a card: the level is the server's Universe level");
    assert.deepEqual(b.ws.last("welcome").players.map((p) => p.account), [7]);
    // a move goes out in the next 10 Hz snapshot, and only movers are in it
    w.clock.advance(100);
    b.ws.msg({ t: "mv", p: [1, 0, 1], ry: 1.5, a: 1 });
    w.world.tick();
    assert.deepEqual(a.ws.last("st").s, [[b.pl.id, 1, 0, 1, 1.5, 1, 0]]); // (the last: ms before the snapshot's n it was made)
    a.ws.clear();
    w.world.tick();
    assert.equal(a.ws.of("st").length, 0, "no movers, no snapshot");
    b.ws.close(1000, "bye");
    assert.deepEqual(a.ws.last("leave"), { t: "leave", id: b.pl.id });
    assert.equal(w.s.progress.position(8).region, "town", "the last position is saved on leave");
  } finally {
    w.done();
  }
});

test("world: a guest receives everything but is invisible, can't chat, and its moves only move its map dot", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const g = await w.join(0);
    const hi = g.ws.last("welcome");
    assert.equal(hi.you.guest, true);
    assert.equal(hi.you.account, 0);
    assert.deepEqual(hi.players.map((p) => p.account), [7]);
    assert.equal(a.ws.of("join").length, 0, "nobody sees a guest arrive");
    g.ws.msg({ t: "chat", text: "hello?" });
    assert.equal(g.ws.last("err").code, "guest");
    assert.equal(g.ws.last("err").msg, "Sign in with SendRH.com to chat.");
    g.ws.msg({ t: "mv", p: [3, 0, 3], ry: 0, a: 1 });
    w.world.tick();
    assert.equal(a.ws.of("st").length, 0);
    w.world.mapTick();
    assert.deepEqual(a.ws.last("map").s.find((r) => r[0] === g.pl.id), [g.pl.id, 3, 0, 3, 0], "only its white dot on the map follows it");
    a.ws.msg({ t: "chat", text: "gm" });
    assert.equal(g.ws.last("chat").text, "gm", "guests still receive chat");
  } finally {
    w.done();
  }
});

test("world: once a second the world map: every player in every region (guests last, SendRH-verified flagged), to every socket", async () => {
  const w = setup({ badgeOf: async (a) => (a === 8 ? { label: "✓ sendrh.com #8" } : null) });
  try {
    const a = await w.join(7, "town", [10.4, 2, -20.6]);
    w.world.mapTick();
    assert.equal(a.ws.of("map").length, 0, "nothing while there's no one else");
    const b = await w.join(8, "valley", [300, 5.6, 120]);
    const g = await w.join(0, "town", [0, 0, 0]);
    w.world.mapTick();
    const rows = [[a.pl.id, 10, 2, -21, 0], [b.pl.id, 300, 6, 120, 1], [g.pl.id, 0, 0, 0, 0]];
    for (const ws of [a.ws, b.ws, g.ws]) assert.deepEqual(ws.last("map").s, rows, "both regions, whole metres, the guest last (a white dot)");
    assert.equal(a.ws.of("st").length, 0, "the map rides apart from the snapshots");
    // it follows moves, and a slow socket skips it as it would a snapshot
    w.clock.advance(1000);
    b.ws.msg({ t: "mv", p: [310, 5.6, 120], ry: 0, a: 1 });
    b.ws.bufferedAmount = 128 * 1024;
    a.ws.clear();
    b.ws.clear();
    w.world.mapTick();
    assert.deepEqual(a.ws.last("map").s[1], [b.pl.id, 310, 6, 120, 1]);
    assert.equal(b.ws.of("map").length, 0);
  } finally {
    w.done();
  }
});

test("world: read-only accounts are visible but can't chat; banned ones play as guests", async () => {
  const w = setup({ facts: fakeFacts({ readOnly: [5], banned: [6] }) });
  try {
    const ro = await w.join(5);
    const ban = await w.join(6);
    assert.equal(ro.ws.last("welcome").you.readOnly, true);
    assert.equal(ro.ws.last("welcome").you.guest, false);
    ro.ws.msg({ t: "chat", text: "hi" });
    assert.equal(ro.ws.last("err").code, "readonly");
    assert.equal(ban.ws.last("welcome").you.guest, true);
    assert.equal(ban.ws.last("welcome").you.account, 0);
  } finally {
    w.done();
  }
});

test("world: chat is cleaned, length-checked, rate-limited (1 per 1.5 s, bursts of 5) and never logged", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    a.ws.msg({ t: "chat", text: "free stuff at https://scam.example now" });
    assert.equal(b.ws.last("chat").text, "free stuff at [link] now");
    assert.equal(b.ws.last("chat").name, "@player7");
    a.ws.msg({ t: "chat", text: "x".repeat(201) });
    assert.equal(a.ws.last("err").code, "long");
    for (let i = 0; i < 4; i++) a.ws.msg({ t: "chat", text: `line ${i}` });
    a.ws.msg({ t: "chat", text: "one too many" });
    assert.equal(a.ws.last("err").code, "slow");
    w.clock.advance(1500);
    a.ws.msg({ t: "chat", text: "after a breath" });
    assert.equal(b.ws.last("chat").text, "after a breath");
    assert.ok(!w.logs.some((l) => /free stuff|line 0|breath/.test(l)), "chat text never reaches the log");
  } finally {
    w.done();
  }
});

test("world: the daily chat budget", async () => {
  const w = setup({ limits: { chatDaily: 2, chatBurst: 10 } });
  try {
    const a = await w.join(7);
    a.ws.msg({ t: "chat", text: "one" });
    a.ws.msg({ t: "chat", text: "two" });
    a.ws.msg({ t: "chat", text: "three" });
    assert.equal(a.ws.last("err").code, "budget");
    assert.equal(w.s.db.prepare("SELECT count FROM chat_budget WHERE account = 7").get().count, 2);
    assert.deepEqual(w.s.db.prepare("PRAGMA table_info(chat_budget)").all().map((c) => c.name), ["account", "day", "count"], "the budget table holds counts, not words");
  } finally {
    w.done();
  }
});

test("world: a moderator mutes by Send ID; the muted can't chat until it ends; others can't mute", async () => {
  const w = setup({ facts: fakeFacts({ moderators: [1] }) });
  try {
    const mod = await w.join(1);
    const a = await w.join(7);
    a.ws.msg({ t: "chat", text: "/mute 1 10" });
    assert.equal(a.ws.last("err").code, "forbidden");
    mod.ws.msg({ t: "chat", text: "/mute #7 10" });
    assert.match(mod.ws.last("chat").text, /Muted Send ID #7 for 10 min/);
    assert.equal(mod.ws.last("chat").id, 0, "a system line");
    assert.equal(a.ws.last("err").code, "muted");
    a.ws.msg({ t: "chat", text: "let me talk" });
    assert.equal(a.ws.last("err").code, "muted");
    assert.ok(!mod.ws.of("chat").some((c) => c.text === "let me talk"));
    w.clock.advance(10 * 60_000 + 1);
    a.ws.msg({ t: "chat", text: "back" });
    assert.equal(mod.ws.last("chat").text, "back");
    mod.ws.msg({ t: "chat", text: "/mute 7 99999999" });
    assert.equal(mod.ws.last("err").code, "bad");
    assert.ok(w.logs.some((l) => /muted #7/.test(l)));
  } finally {
    w.done();
  }
});

test("world: anyone can /ignore a Send ID's chat for themselves, and /unignore it", async () => {
  const w = setup({ limits: { chatBurst: 10 } });
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    const c = await w.join(9);
    b.ws.msg({ t: "chat", text: "/ignore #7" });
    assert.match(b.ws.last("chat").text, /won't see Send ID #7's chat/);
    assert.equal(b.ws.last("chat").id, 0, "a system line, to b only");
    a.ws.msg({ t: "chat", text: "can you see me" });
    assert.ok(!b.ws.of("chat").some((m) => m.text === "can you see me"), "b ignores #7");
    assert.equal(c.ws.last("chat").text, "can you see me", "everyone else still does");
    assert.ok(!a.ws.of("chat").some((m) => /ignore/i.test(m.text)), "#7 isn't told");
    b.ws.msg({ t: "chat", text: "/ignore 8" });
    assert.equal(b.ws.last("err").code, "bad");
    b.ws.msg({ t: "chat", text: "/unignore 7" });
    w.clock.advance(1500);
    a.ws.msg({ t: "chat", text: "and now" });
    assert.equal(b.ws.last("chat").text, "and now");
  } finally {
    w.done();
  }
});

test("world: speed is clamped; a region message allows one warp", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "town", [0, 0, 0]);
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [1, 0, 0], ry: 0, a: 1 }); // 10 m/s: fine
    assert.equal(a.ws.of("err").length, 0);
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [500, 0, 0], ry: 0, a: 2 }); // a teleport
    const e = a.ws.last("err");
    assert.equal(e.code, "clamped");
    // a tenth of a second's worth, the time the 10 m/s move didn't need (banked: moves the network bunched pass), the slack
    const kept = 1 + LIMITS.maxSpeed * (0.1 + (0.1 - 1 / LIMITS.maxSpeed)) + LIMITS.slack;
    assert.ok(Math.abs(e.p[0] - kept) < 0.02, `clamped to ${e.p[0]}`);
    // idle for an hour does not bank distance: one move is at most a second's worth
    w.clock.advance(3_600_000);
    a.ws.msg({ t: "mv", p: [200, 0, 0], ry: 0, a: 2 });
    assert.ok(a.ws.last("err").p[0] <= kept + LIMITS.maxSpeed + LIMITS.slack + 0.01);
    a.ws.msg({ t: "region", region: "valley" });
    assert.equal(a.ws.last("welcome").region, "valley");
    a.ws.clear();
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [150, 0, -20], ry: 0, a: 0 });
    assert.equal(a.ws.of("err").length, 0, "the warp after a region message is allowed");
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [300, 0, -20], ry: 0, a: 0 });
    assert.equal(a.ws.last("err").code, "clamped", "but only one");
  } finally {
    w.done();
  }
});

test("world: a district's border crossed on foot or in flight is a step, not a leap: whoever flies in has travelled there; a warp still hasn't", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "town", [0, 12, 0]);
    let x = 0;
    const mv = (ms, m) => (w.clock.advance(ms), (x += m), a.ws.msg({ t: "mv", p: [x, 12, 0], ry: 0, a: 9 }));
    const fly = (m) => { for (let d = 0; d < m; d += 2) mv(1000 / 15, 2); }; // (nitro in flight: 30 m/s)
    const cross = (region) => a.ws.msg({ t: "region", region }); // (the page says so as it crosses: social/index.js enterRegion)
    for (const region of ["valley", "town", "valley", "town", "valley"]) fly(76), cross(region);
    fly(4);
    assert.equal(a.ws.last("welcome").region, "valley");
    assert.equal(w.world.whereIs(7).settled, true, "five borders in thirteen seconds, and there as they land");
    // a page that crosses many borders holds its moves back till its next region message may go: two seconds at nitro
    cross("town");
    mv(2000, 60);
    assert.deepEqual([w.world.whereIs(7).p[0], w.world.whereIs(7).settled], [x, true], "where they say, and still travelling");
    assert.equal(a.ws.of("err").length, 0, "nothing clamped, no message refused");
    // a warp to another district lands farther off than a step: the count starts again
    w.clock.advance(4000);
    cross("valley");
    mv(100, 300);
    assert.equal(a.ws.of("err").length, 0);
    assert.equal(w.world.whereIs(7).settled, false, "a warp");
    fly(100);
    assert.equal(w.world.whereIs(7).settled, true, "and three seconds and ten meters on, there");
    // a region message with no border to it (a door, a lift, a respawn in the same district) is a leap however near it lands
    cross("valley");
    mv(100, 2);
    assert.equal(w.world.whereIs(7).settled, false, "a door");
  } finally {
    w.done();
  }
});

test("world: rocket flight: codes 6 (fly) and 7 (float) go out; a blast-off passes, faster is clamped; climbs and falls keep their checks", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "town", [0, 10, 0]);
    const b = await w.join(8);
    assert.deepEqual(ANIMS.slice(5, 10), ["emote", "fly", "float", "nitro", "nitroFly"]);
    assert.ok(LIMITS.maxSpeed >= 20 * 1.3, "the blast-off (20 m/s) passes with room for lag");
    // 15 moves a second at the blast-off's 20 m/s, climbing at 8 m/s: never clamped, and seen as flying
    let x = 0, y = 10;
    for (let i = 0; i < 15; i++) {
      w.clock.advance(1000 / 15);
      x += 20 / 15;
      y += 8 / 15;
      a.ws.msg({ t: "mv", p: [Math.round(x * 100) / 100, Math.round(y * 100) / 100, 0], ry: 0, a: 6 });
    }
    assert.equal(a.ws.of("err").length, 0, "a blast-off is never clamped");
    w.world.tick();
    const row = b.ws.last("st").s.find((r) => r[0] === a.pl.id);
    assert.equal(row[5], 6, "the others see code 6");
    assert.ok(Math.abs(row[1] - 20) < 0.05 && Math.abs(row[2] - 18) < 0.05);
    // floating down at 5.5 m/s: code 7
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [20, 17.45, 0], ry: 0, a: 7 });
    w.world.tick();
    assert.equal(b.ws.last("st").s.find((r) => r[0] === a.pl.id)[5], 7);
    // codes past the list read as idle
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [20, 17, 0], ry: 0, a: ANIMS.length });
    w.world.tick();
    assert.equal(b.ws.last("st").s.find((r) => r[0] === a.pl.id)[5], 0);
    // half again over the fastest (nitro in flight, 30 m/s), for a whole second, is clamped
    w.clock.advance(1000);
    a.ws.msg({ t: "mv", p: [20 + 50, 17, 0], ry: 0, a: 9 });
    assert.equal(a.ws.last("err")?.code, "clamped", "50 m/s across is too fast");
    a.ws.clear();
    // rising and falling keep their own limits
    w.clock.advance(100);
    const p0 = a.pl.p;
    a.ws.msg({ t: "mv", p: [p0[0], p0[1] + LIMITS.maxRise * 0.1 + LIMITS.slack + 1, p0[2]], ry: 0, a: 6 });
    assert.equal(a.ws.last("err")?.code, "clamped", "a climb faster than maxRise is clamped");
    a.ws.clear();
    w.clock.advance(100);
    const p1 = a.pl.p;
    a.ws.msg({ t: "mv", p: [p1[0], p1[1] - LIMITS.maxFall * 0.1 - LIMITS.slack - 1, p1[2]], ry: 0, a: 7 });
    assert.equal(a.ws.last("err")?.code, "clamped", "a drop faster than maxFall is clamped");
  } finally {
    w.done();
  }
});

test("world: nitro: codes 8 (on foot) and 9 (flying) go out; 3 s at nitro speeds is never clamped; a sinking flyer (2 m/s down) neither", async () => {
  const w = setup();
  try {
    const a = await w.join(7, "town", [0, 0, 0]);
    const b = await w.join(8);
    assert.ok(LIMITS.maxSpeed >= 30 * 1.3, "nitro in flight (30 m/s) passes with room for lag");
    const fly = async (secs, vx, vy, code, y0) => {
      let [x, y, z] = a.pl.p;
      if (y0 != null) y = y0;
      for (let i = 0; i < secs * 15; i++) {
        w.clock.advance(1000 / 15);
        x += vx / 15;
        y += vy / 15;
        a.ws.msg({ t: "mv", p: [Math.round(x * 100) / 100, Math.round(y * 100) / 100, z], ry: 0, a: code });
      }
    };
    await fly(3, 14, 0, 8); // nitro on foot: 14 m/s
    w.world.tick();
    assert.equal(b.ws.last("st").s.find((r) => r[0] === a.pl.id)[5], 8, "the others see code 8");
    await fly(3, 30, 0, 9); // nitro flying: 30 m/s
    w.world.tick();
    assert.equal(b.ws.last("st").s.find((r) => r[0] === a.pl.id)[5], 9, "the others see code 9");
    await fly(2, 0, -2, 6); // nothing pressed in flight: a gentle sink
    assert.equal(a.ws.of("err").length, 0, "nitro and the sink are never clamped");
    assert.ok(Math.abs(a.pl.p[0] - 132) < 0.2, `${a.pl.p[0]} m along`);
    // jittery arrival (two moves at once, then a gap) at nitro speed: still within the slack
    w.clock.advance(1000 / 15);
    a.ws.msg({ t: "mv", p: [a.pl.p[0] + 2, a.pl.p[1], 0], ry: 0, a: 9 });
    a.ws.msg({ t: "mv", p: [a.pl.p[0] + 2, a.pl.p[1], 0], ry: 0, a: 9 });
    assert.equal(a.ws.of("err").length, 0, "a bunched pair of nitro moves passes");
  } finally {
    w.done();
  }
});

test("world: moves over 15 a second are dropped; bad frames are refused, then the socket is closed", async () => {
  const w = setup({ limits: { badFrames: 3 } });
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    for (let i = 1; i <= 20; i++) a.ws.msg({ t: "mv", p: [i * 0.01, 0, 0], ry: 0, a: 1 });
    w.world.tick();
    assert.equal(b.ws.last("st").s[0][1], 0.15, "the 16th move onwards in the same instant was dropped");
    w.clock.advance(1000);
    a.ws.msg("not json");
    a.ws.msg({ t: "mv", p: [NaN, 0, 0] });
    assert.equal(a.ws.of("err").filter((e) => e.code === "bad").length, 2);
    a.ws.msg({ t: "warp" });
    assert.equal(a.ws.closed.code, 1008);
  } finally {
    w.done();
  }
});

test("world: instances hold 60 visible players (guests don't count); the next opens when full", async () => {
  const w = setup({ limits: { instance: 3 } });
  try {
    const p = [];
    for (let i = 1; i <= 3; i++) p.push(await w.join(i));
    const g = await w.join(0);
    assert.equal(g.ws.last("welcome").instance, 1, "a guest still fits");
    const fourth = await w.join(4);
    assert.equal(fourth.ws.last("welcome").instance, 2);
    assert.deepEqual(fourth.ws.last("welcome").players, []);
    assert.equal(p[0].ws.of("join").filter((j) => j.account === 4).length, 0, "other instances don't see you");
    p[1].ws.close(1000, "");
    const fifth = await w.join(5);
    assert.equal(fifth.ws.last("welcome").instance, 1, "a freed place is reused");
    assert.deepEqual(w.world.stats().instances.town, [4, 1]);
  } finally {
    w.done();
  }
});

test("world: backpressure skips snapshots for a slow socket and drops a stuck one", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const slow = await w.join(8);
    const stuck = await w.join(9);
    slow.ws.bufferedAmount = 100 * 1024;
    stuck.ws.bufferedAmount = 2 * 1024 * 1024;
    slow.ws.clear();
    w.clock.advance(100);
    a.ws.msg({ t: "mv", p: [1, 0, 0], ry: 0, a: 1 });
    w.world.tick();
    assert.equal(slow.ws.of("st").length, 0, "a snapshot is skipped, not queued");
    a.ws.msg({ t: "emote", e: "wave" });
    assert.equal(slow.ws.last("emote").e, "wave", "events still go out");
    assert.equal(stuck.ws.terminated, true, "over 1 MB unsent: dropped");
  } finally {
    w.done();
  }
});

test("world: emotes, ping/pong, the heartbeat and one socket per Send ID", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    a.ws.msg({ t: "emote", e: "gm" });
    assert.deepEqual(b.ws.last("emote"), { t: "emote", id: a.pl.id, e: "gm" });
    a.ws.msg({ t: "emote", e: "floss" });
    assert.equal(a.ws.last("err").code, "bad");
    a.ws.msg({ t: "ping", at: 1234 });
    assert.deepEqual(a.ws.last("pong"), { t: "pong", at: 1234, now: w.clock() });
    w.world.heartbeat();
    assert.equal(a.ws.pings, 1);
    a.ws.emit("pong");
    w.world.heartbeat();
    assert.equal(a.ws.terminated, false);
    assert.equal(b.ws.terminated, true, "b never answered the ping");
    const again = await w.join(7);
    assert.equal(a.ws.closed.code, 4001, "the older window is told it was replaced");
    assert.equal(again.ws.last("welcome").you.account, 7);
  } finally {
    w.done();
  }
});

test("world: looks (loadout, colours, level, the SendRH.com badge) are re-read and sent when they change", async () => {
  const facts = fakeFacts();
  const xp = fakeXp();
  let badges = {};
  const w = setup({ facts, xp, badgeOf: async (a) => badges[a] ?? null });
  try {
    const a = await w.join(7);
    const b = await w.join(8);
    await w.world.refreshLooks();
    assert.equal(b.ws.of("look").length, 0, "nothing changed");
    // the player equipped two items, levelled up in Sendy Universe, and SendRH.com's Send Power was read again
    facts.loadouts = async (accounts) => new Map(accounts.map((x) => [x, x === 7 ? { head: 65793, trail: 66563 } : {}]));
    xp.levels[7] = { level: 14, title: "Send Apprentice" };
    badges = { 7: { site: "sendrh.com", sendNo: 3, points: 5000, level: 9, title: "Coin Curious", live: true } };
    await w.world.refreshLooks();
    const looks = b.ws.of("look").filter((l) => l.id === a.pl.id);
    assert.equal(looks.length, 1);
    assert.deepEqual(looks[0].loadout, { head: 65793, trail: 66563 });
    assert.deepEqual(looks[0].lv, { level: 14, title: "Send Apprentice" }, "the level is the server's");
    assert.deepEqual(looks[0].badge, badges[7], "Send Power is SendRH.com's, through the server");
    assert.equal(looks[0].power, undefined);
    w.world.colorsChanged(7, { primary: "#ff2bd6", secondary: "#1f1238", accent: "#00e5ff" });
    assert.equal(b.ws.last("look").colors.primary, "#ff2bd6");
  } finally {
    w.done();
  }
});

test("world: NPCs bark to busy instances now and then (no model call)", async () => {
  const w = setup({ barks: (r) => (r === "town" ? [{ npc: "rooster", text: "GM!" }] : []) });
  try {
    const a = await w.join(7);
    w.world.barkTick();
    assert.equal(a.ws.of("npc").length, 0, "not straight away");
    w.clock.advance(60_000);
    w.world.barkTick();
    assert.deepEqual(a.ws.last("npc"), { t: "npc", npc: "rooster", text: "GM!" });
  } finally {
    w.done();
  }
});

test("world: an NPC's lines are speech bubbles, never chat (the chat is the players')", async () => {
  const w = setup({ barks: () => [{ npc: "rooster", text: "GM!" }, { npc: "pepe", text: "Feels good." }] });
  try {
    const a = await w.join(7);
    a.ws.clear();
    for (let i = 0; i < 6; i++) {
      w.clock.advance(61_000);
      w.world.barkTick();
    }
    assert.ok(a.ws.of("npc").length >= 3, "the NPCs still bark (as bubbles)");
    assert.equal(a.ws.of("chat").length, 0, "not one NPC line reaches the chat");
    // a player's line is chat, and the barks around it stay out of it
    const b = await w.join(8);
    b.ws.msg({ t: "chat", text: "gm all" });
    await new Promise((r) => setImmediate(r));
    w.clock.advance(61_000);
    w.world.barkTick();
    const chat = a.ws.of("chat");
    assert.equal(chat.length, 1);
    assert.equal(chat[0].text, "gm all");
    assert.ok(!("npc" in chat[0]));
  } finally {
    w.done();
  }
});

test("world: hello must come first and only once", async () => {
  const w = setup();
  try {
    const ws = fakeSocket();
    await w.world.connect(ws, reqAs(7));
    ws.msg({ t: "mv", p: [0, 0, 0], ry: 0, a: 0 });
    assert.equal(ws.last("err").code, "bad");
    ws.msg({ t: "hello", v: 1, region: "atlantis", p: [0, 0, 0] });
    assert.equal(ws.last("err").msg, "unknown region");
    ws.msg({ t: "hello", v: 1, region: "forge", p: [0, 0, 0], ry: 0 });
    assert.equal(ws.last("welcome").region, "forge");
    ws.msg({ t: "hello", v: 1, region: "forge", p: [0, 0, 0], ry: 0 });
    assert.equal(ws.last("err").msg, "hello once");
  } finally {
    w.done();
  }
});

test("world: a socket that leaves while its Send ID is being read is never registered", async () => {
  let release;
  const facts = fakeFacts();
  const slow = new Promise((r) => (release = r));
  facts.name = async (a) => (await slow, `@player${a}`);
  const w = setup({ facts });
  try {
    const ws = fakeSocket();
    const pending = w.world.connect(ws, reqAs(7));
    ws.close(1000, "gone");
    release();
    await pending;
    assert.equal(w.world.whereIs(7), null);
    assert.equal(w.world.stats().connections, 0);
  } finally {
    w.done();
  }
});

test("world: guests hold only their share of the sockets, so a Send ID always gets in; a new guest takes the place of the guest that stood still longest", async () => {
  const w = setup({ limits: { connections: 7, guestConnections: 3, guestStillMs: 60_000 } });
  try {
    const g = [];
    for (let i = 0; i < 3; i++) g.push(await w.join(0));
    // the guests' share is full and all three just arrived: a fourth guest waits (told why), nobody is dropped
    const late = fakeSocket();
    assert.equal(await w.world.connect(late, reqAs(0)), null);
    assert.equal(late.closed.code, 1013);
    assert.match(late.closed.reason, /full for guests.*sign up free/);
    assert.ok(g.every((x) => !x.ws.closed));
    // Send IDs are not in that share: the four other sockets are all theirs
    const ids = [];
    for (let a = 1; a <= 4; a++) ids.push(await w.join(a));
    assert.ok(ids.every((x) => x.ws.last("welcome").you.account > 0));
    // every socket is taken: the next Send ID takes the place of the guest that has stood still longest
    w.clock.advance(5000);
    g[0].ws.msg({ t: "mv", p: [1, 0, 0], ry: 0, a: 1 });
    g[2].ws.msg({ t: "mv", p: [1, 0, 0], ry: 0, a: 1 });
    const fourth = await w.join(5);
    assert.equal(fourth.ws.last("welcome").you.account, 5);
    assert.equal(g[1].ws.closed?.code, 1013, "the still guest made room");
    assert.match(g[1].ws.closed.reason, /signed-in player/);
    assert.ok(!g[0].ws.closed && !g[2].ws.closed);
    // a session with no Send ID behind it is a guest too: it fits (two guests now, a socket free), and counts in the share
    ids.shift().ws.close(1000, "");
    const noId = fakeSocket();
    const pl = await w.world.connect(noId, { headers: { cookie: "rh_local=x0" } });
    assert.equal(pl.guest, true);
    assert.equal(noId.closed, null);
    const again = fakeSocket();
    assert.equal(await w.world.connect(again, reqAs(0)), null, "the share is full again, and nobody has stood a minute");
    // a minute on, one guest still walking: a new guest takes the place of the one that stood still longest
    w.clock.advance(61_000);
    g[0].ws.msg({ t: "mv", p: [2, 0, 0], ry: 0, a: 1 });
    noId.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 });
    noId.msg({ t: "mv", p: [2, 0, 0], ry: 0, a: 1 });
    const fresh = await w.join(0);
    assert.equal(fresh.ws.closed, null);
    assert.equal(g[2].ws.closed?.code, 1013, "the stillest of the three");
    assert.deepEqual([g[0].ws.closed, noId.closed], [null, null], "a guest who is looking around is never dropped for another");
    assert.ok(ids.every((x) => !x.ws.closed) && !fourth.ws.closed, "no Send ID was ever dropped");
    // with no guest left to drop, a full world is full
    const full = setup({ limits: { connections: 2, guestConnections: 1 } });
    try {
      await full.join(1);
      await full.join(2);
      const third = fakeSocket();
      assert.equal(await full.world.connect(third, reqAs(3)), null);
      assert.match(third.closed.reason, /^the world is full: try again/);
    } finally {
      full.done();
    }
    // the defaults keep 1,400 of the 2,000 for Send IDs
    assert.deepEqual([LIMITS.connections, LIMITS.guestConnections, LIMITS.guestStillMs, LIMITS.helloMs], [2000, 600, 60_000, 10_000]);
  } finally {
    w.done();
  }
});

test("world: a flood is cut off before a frame is read: a minute's backlog at once is all answered, the frames past it are dropped, and thirty of those close the socket", async () => {
  const w = setup();
  try {
    assert.deepEqual([LIMITS.framesPerSec, LIMITS.frameBurst, LIMITS.badFrames], [60, 960, 30]);
    const a = await w.join(7);
    a.ws.clear();
    // 960 frames in one instant (a stalled link letting go of a minute of moves and pings): every one is read
    for (let i = 0; i < 959; i++) a.ws.msg({ t: "ping", c: i }); // (the hello was the first)
    assert.equal(a.ws.of("pong").length, 959);
    // the next are dropped unread: no pong, no error line
    a.ws.clear();
    for (let i = 0; i < 29; i++) a.ws.msg({ t: "ping", c: i });
    assert.deepEqual(a.ws.sent, []);
    assert.equal(a.ws.closed, null);
    a.ws.msg({ t: "ping", c: 0 });
    assert.equal(a.ws.closed?.code, 1008);
    assert.match(a.ws.closed.reason, /too many frames/);
    // the page's own pace (15 moves a second and a ping every 10 s) for ten minutes never meets it
    const b = await w.join(8);
    for (let i = 0; i < 15 * 600; i++) {
      w.clock.advance(1000 / 15);
      b.ws.msg({ t: "mv", p: [(i % 20) * 0.1, 0, 0], ry: 0, a: 1 });
      if (i % 150 === 0) b.ws.msg({ t: "ping", c: i });
    }
    assert.equal(b.ws.closed, null);
    assert.equal(b.ws.of("pong").length, 60);
  } finally {
    w.done();
  }
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["worldGuests"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
