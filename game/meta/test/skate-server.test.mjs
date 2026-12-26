// Sendy Skate's server half (meta/skate.mjs): open rooms for the park and the island, party rooms by code with a timed
// session, moves held to what a board can do, every landed line checked again before it counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { partyPeek } from "../invites.mjs";
import { createSkate, SKATE_SERVER } from "../skate.mjs";
import { DEFAULT_LOOK } from "../../public/js/meta/skate/deck.js";
import { GAME_SOCKETS } from "../index.mjs";

function fakeWs() {
  const ws = new EventEmitter();
  ws.sent = [];
  ws.send = (s) => ws.sent.push(JSON.parse(s));
  ws.ping = () => {};
  ws.close = () => ws.emit("close");
  ws.terminate = () => ws.emit("close");
  ws.say = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
  ws.last = (t) => [...ws.sent].reverse().find((m) => m.t === t);
  ws.all = (t) => ws.sent.filter((m) => m.t === t);
  return ws;
}
// a line as the rider banks it (skate/tricks.js entries): a kickflip, a 360 and a 50-50 held 2 s
const LINE = [{ id: "kickflip", air: 1 }, { id: "spin", deg: 360, air: 1 }, { id: "fiftyfifty", t: 2 }];

async function setup(opts = {}) {
  let now = 1_000_000;
  const xp = [];
  const S = createSkate({ clock: () => now, score: (a, k) => (xp.push([a, k]), 5), log: () => {}, ...opts });
  const join = async (who, where = "park") => {
    const ws = fakeWs();
    await S.connect(ws, {}, async () => who);
    ws.say({ t: "join", where });
    return ws;
  };
  return { S, xp, join, step: (ms) => ((now += ms), S.tick()), now: () => now };
}

test("skate server: the park and the island are open rooms; everyone in one sees the others ride", async () => {
  const { join, step } = await setup();
  const a = await join({ account: 7, name: "Ann" });
  const b = await join(null);
  const c = await join(null, "island");
  assert.equal(a.last("hello").guest, false);
  assert.equal(b.last("hello").guest, true);
  assert.equal(a.last("room").key, "park:1");
  assert.equal(b.last("room").members.length, 2, "the second skater sees the first");
  assert.equal(c.last("room").key, "island:1", "the island's room is its own");
  assert.equal(a.last("in").p.id, b.last("hello").you);
  a.say({ t: "mv", p: [10, 0, 10], ry: 1, a: 107 });
  step(100);
  const st = b.last("st");
  assert.deepEqual(st.ps[0], [a.last("hello").you, 10, 0, 10, 1, 107]);
  assert.equal(c.last("st"), undefined, "the island hears nothing of the park");
  // a look goes to the room; a made-up graphic doesn't
  a.say({ t: "look", look: { ...DEFAULT_LOOK, base: "#123456" } });
  assert.equal(b.last("look").look.base, "#123456");
  a.say({ t: "look", look: { ...DEFAULT_LOOK, graphic: "not-a-graphic" } });
  assert.equal(b.all("look").length, 1);
  // a skater who leaves is gone from the room
  a.close();
  assert.equal(b.last("out").id, a.last("hello").you);
});

test("skate server: a full open room opens the next one", async () => {
  const { join } = await setup();
  const ws = [];
  for (let i = 0; i <= SKATE_SERVER.roomCap; i++) ws.push(await join(null));
  assert.equal(ws[SKATE_SERVER.roomCap - 1].last("room").key, "park:1");
  assert.equal(ws[SKATE_SERVER.roomCap].last("room").key, "park:2");
});

test("skate server: moves stay inside the world and no faster than a board; a drop-in says so, once a second", async () => {
  const { join, step } = await setup();
  const a = await join(null), b = await join(null);
  const moved = () => b.last("st")?.ps.at(-1);
  a.say({ t: "mv", p: [0, 0, 0], ry: 0, a: 107 });
  step(100);
  a.say({ t: "mv", p: [500, 0, 0], ry: 0, a: 107 }); // 500 m in 0.1 s
  step(100);
  assert.equal(moved()[1], 0, "a teleport is dropped");
  a.say({ t: "mv", p: [500, 0, 0], ry: 0, a: 107, w: 1 }); // a drop-in
  step(100);
  assert.equal(moved()[1], 500);
  a.say({ t: "mv", p: [0, 0, 0], ry: 0, a: 107, w: 1 }); // a second warp at once
  step(100);
  assert.equal(moved()[1], 500, "one warp a second");
  a.say({ t: "mv", p: [9e9, 0, 0], ry: 0, w: 1 });
  a.say({ t: "mv", p: ["x", 0, 0], ry: 0 });
  a.say({ t: "mv", p: [NaN, 0, 0], ry: 0 });
  step(1100);
  assert.equal(moved()[1], 500, "nothing past the edge, nothing that isn't a number");
  a.say({ t: "mv", p: [502, 1, 0], ry: 0.5, a: 108 });
  step(100);
  assert.deepEqual(moved().slice(1), [502, 1, 0, 0.5, 108]);
});

test("skate server: a landed line is checked again; a Send ID's best is kept and pays XP; a made-up one counts for nothing", async () => {
  const { S, xp, join, step } = await setup();
  const a = await join({ account: 7, name: "Ann" }), b = await join(null);
  a.say({ t: "line", entries: LINE, secs: 4 });
  const ok = a.last("ok");
  assert.ok(ok.total > 0 && ok.best, "it counts, and it's Ann's best");
  assert.equal(b.last("line").name, "Ann");
  assert.match(b.last("line").tricks, /Kickflip/);
  // too soon after the last one: not heard
  a.say({ t: "line", entries: LINE, secs: 4 });
  assert.equal(a.all("ok").length, 1);
  step(400);
  // a trick that isn't one, a spin past what a body does, a grind held longer than the line took
  a.say({ t: "line", entries: [{ id: "moonwalk9000" }], secs: 1 });
  assert.equal(a.last("nope").why, "trick");
  step(400);
  a.say({ t: "line", entries: [{ id: "spin", deg: 7200 }], secs: 1 });
  assert.equal(a.last("nope").why, "spin");
  step(400);
  a.say({ t: "line", entries: [{ id: "fiftyfifty", t: 60 }], secs: 3 });
  assert.equal(a.last("nope").why, "time");
  // a big line pays skateLine (a small one doesn't)
  step(400);
  const big = [{ id: "kickflip", air: 1 }, { id: "spin", deg: 720, air: 1 }, { id: "indy", t: 2, air: 1 }, { id: "boardslide", t: 4 }, { id: "manual", t: 3 }, { id: "treflip", air: 2 }];
  a.say({ t: "line", entries: big, secs: 14 });
  assert.ok(a.last("ok").total >= SKATE_SERVER.lineXp, `a big line (${a.last("ok").total})`);
  assert.ok(xp.some(([acc, k]) => acc === 7 && k === "skateLine"));
  // a guest skates the same, with nothing kept
  b.say({ t: "line", entries: big, secs: 14 });
  assert.equal(b.last("ok").xp, 0);
  assert.equal(xp.filter(([acc]) => acc !== 7).length, 0);
  // the board: Ann's best line
  b.say({ t: "board" });
  const rows = b.last("board").rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Ann");
  assert.deepEqual(S.board(), rows);
});

test("skate server: a party by code, one code space with the other games; its host starts a session and the highest total wins", async () => {
  const { S, xp, join, step } = await setup({ codeTaken: (c) => c === "TAKENS" });
  const a = await join({ account: 7, name: "Ann" }), b = await join({ account: 8, name: "Bo" }), c = await join(null);
  a.say({ t: "party" });
  const code = a.last("room").code;
  assert.match(code, /^[A-Z]{6}$/);
  assert.notEqual(code, "TAKENS");
  assert.equal(S.has(code), true);
  b.say({ t: "code", code: code.toLowerCase() });
  assert.equal(b.last("room").members.length, 2);
  assert.equal(b.last("room").code, code);
  c.say({ t: "code", code: "NOBODY" });
  assert.match(c.last("say").text, /No skate session/);
  // what the invites read
  assert.deepEqual(S.peek(code), { count: 2, max: SKATE_SERVER.partyMax, accounts: [7, 8], open: true, where: "park" });
  assert.equal(partyPeek({ skate: S })(code).page, "/skate");
  // only the host starts it
  b.say({ t: "go", secs: 60 });
  assert.match(b.last("say").text, /host/);
  a.say({ t: "go", secs: 60 });
  assert.equal(b.last("go").secs, 60);
  a.say({ t: "line", entries: LINE, secs: 4 });
  b.say({ t: "line", entries: [{ id: "kickflip", air: 1 }], secs: 1 });
  assert.equal(a.last("line").session, b.last("ok").total, "the room hears each one's session total");
  step(61_000);
  const end = a.last("end");
  assert.equal(end.winner, a.last("hello").you);
  assert.equal(end.ranks[0].name, "Ann");
  assert.ok(xp.some(([acc, k]) => acc === 7 && k === "skateWin"));
  assert.ok(xp.some(([acc, k]) => acc === 8 && k === "skateSession"));
  assert.ok(!xp.some(([acc, k]) => acc === 8 && k === "skateWin"));
  // the party empties: its code is free again
  b.say({ t: "unparty" });
  assert.equal(b.last("party").code, null);
  assert.equal(b.last("room").key, "park:1");
  a.close();
  assert.equal(S.has(code), false);
});

test("skate server: wired like the other game servers (its socket, its frames, its XP, one code space)", () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  const index = read("meta/index.mjs");
  assert.match(index, /skate = createSkate\(\{[^\n]*\bscore\b[^\n]*codeTaken: takenBut\("skate"\)/);
  assert.match(index, /const holds = \{[^}]*skate: \(c\) => skate\?\.has\(c\)/, "the one list every other game asks");
  for (const game of ["sports", "golf", "colosseum", "racing", "skiing", "royale", "surfing", "climbing", "tournaments"]) assert.ok(index.includes(`takenBut("${game}")`), `${game} asks it`);
  assert.ok(GAME_SOCKETS.has("/api/rh/skate"));
  assert.match(read("server.mjs"), /!GAME_SOCKETS\.has\(url\.pathname\)/);
});
