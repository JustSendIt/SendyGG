// Send Royale Arenas (meta/arena-match.mjs, public/js/meta/royale/arenas/, modes.js): every map's marks stand on floor a
// player can walk to; the modes' tables name real guns; moves are honest over floors (no faster than a run, no higher
// than a jump, never through a wall, nobody off their spawn in a freeze); the charge plants and defuses; a respawn is safe
// for a moment; guns drop where pickup's on; and the lobby starts arenas (filled, or just a party, split evenly).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { ARENAS, ARENA_IDS } from "../../public/js/meta/royale/arenas/index.js";
import { ARENA, MODES, MODE_IDS, checkModes, seatsOf, sideOf } from "../../public/js/meta/royale/modes.js";
import { arenaMap, createArenaMatch } from "../arena-match.mjs";
import { createRoyale, ROYALE_SERVER } from "../royale.mjs";

const DT = 1 / 30;
const run = (M, s) => { for (let i = 0; i < Math.round(s / DT) && !M.over; i++) M.tick(DT); };
const live = (M) => { while (M.G.phase !== "live" && !M.over) M.tick(DT); };
/** Two people, one a side, no computer players: the test moves them. */
const pair = (mode, map = ARENA_IDS[0]) => createArenaMatch({ id: "t", seed: 5, mode, map, people: [{ pid: "a", name: "A" }, { pid: "b", name: "B" }], fill: false });
const put = (M, p, x, z, y = null) => { p.x = x; p.z = z; p.y = y ?? M.map.floorAt(x, z, 0.3); p.mvAt = M.t; p.floorY = p.y; p.ceil = Infinity; p.airT = 0; p.snapAt = null; };

test("arenas: every map's spawns, sites, flags, hills and bases stand on the floor a player walks to", () => {
  assert.ok(ARENA_IDS.length >= 1);
  for (const id of ARENA_IDS) {
    const A = arenaMap(id), N = A.nav();
    assert.equal(A.id, id);
    assert.ok(A.solids.length > 60, `${id}: a real map`);
    // (within its own reach: a spawn where it stands; a site, flag or hill anywhere in its circle, its middle may be cover)
    const onFloor = (x, z, what, r = 1.2) => {
      const k = N.nearest(x, 0, z);
      assert.ok(k >= 0 && N.parts[k] === 1, `${id}: ${what} (${x.toFixed(1)}, ${z.toFixed(1)}) is on the main floor`);
      assert.ok(Math.hypot(N.nodes[k].x - x, N.nodes[k].z - z) <= r, `${id}: ${what} is walkable where it stands`);
    };
    for (const side of [0, 1]) {
      assert.ok(A.spawns[side].length >= 5, `${id}: five spawns for side ${side}`);
      for (const [x, z] of A.spawns[side]) onFloor(x, z, `side ${side}'s spawn`);
    }
    assert.ok(A.spawns.ffa.length >= 8, `${id}: free-for-all spawns`);
    for (const [x, z] of A.spawns.ffa) onFloor(x, z, "a free-for-all spawn");
    for (const k of ["A", "B"]) onFloor(A.sites[k].x, A.sites[k].z, `site ${k}`, A.sites[k].r - 0.6);
    for (const k of ["A", "B", "C"]) onFloor(A.flags[k].x, A.flags[k].z, `flag ${k}`, MODES.dom.flag.r - 1);
    assert.ok(A.hills.length >= 3, `${id}: a hill rotation`);
    for (const h of A.hills) onFloor(h.x, h.z, "a hill", h.r - 1);
    for (const s of [0, 1]) onFloor(A.bases[s].x, A.bases[s].z, `base ${s}`, MODES.ctf.ctf.r);
    // and a way between them: one spawn to the other side's, and to each site
    const a = { x: A.spawns[0][0][0], y: 0, z: A.spawns[0][0][1] }, b = { x: A.spawns[1][0][0], y: 0, z: A.spawns[1][0][1] };
    assert.ok(N.path(a, b)?.length, `${id}: a way across`);
    for (const k of ["A", "B"]) assert.ok(N.path(a, { x: A.sites[k].x, y: 0, z: A.sites[k].z })?.length, `${id}: a way to site ${k}`);
    assert.ok(ARENAS[id].name && ARENAS[id].blurb, `${id}: a name and a line`);
  }
});

test("arenas: the modes' tables are whole (every gun exists, seats, sides swap at half)", () => {
  assert.deepEqual(checkModes(), []);
  for (const id of ["sd", "elim", "pro", "tdm", "ffa", "kc", "dom", "hp", "ctf", "gun", "duel"]) assert.ok(MODE_IDS.includes(id), id);
  assert.equal(seatsOf("tdm"), 10);
  assert.equal(seatsOf("ffa"), 8);
  assert.equal(seatsOf("duel"), 2);
  assert.equal(sideOf("sd", 0, 0), 0);
  assert.equal(sideOf("sd", 0, MODES.sd.half), 1, "the sides swap at half");
  assert.equal(sideOf("tdm", 0, 9), 0);
});

test("arenas: teams of five, parties kept together, computer players in the empty seats", () => {
  const people = [{ pid: "a", name: "A", party: "g0" }, { pid: "b", name: "B", party: "g0" }, { pid: "c", name: "C", party: "g0" }, { pid: "d", name: "D", party: "g1" }];
  const M = createArenaMatch({ id: "t", seed: 1, mode: "tdm", map: ARENA_IDS[0], people, botNames: ["Sender"], fill: true });
  assert.equal(M.all.length, 10);
  const team = (pid) => M.players.get(pid).team;
  assert.equal(team("a"), team("b"));
  assert.equal(team("a"), team("c"));
  assert.equal([0, 1].map((t) => M.all.filter((p) => p.team === t).length).join(), "5,5");
  // just a party of four: two a side, no computer players
  const P = createArenaMatch({ id: "t", seed: 1, mode: "tdm", map: ARENA_IDS[0], people: people.map((p) => ({ ...p, party: "g0" })), fill: false });
  assert.equal(P.all.length, 4);
  assert.equal(P.all.filter((p) => p.team === 0).length, 2);
  assert.equal(P.all.some((p) => p.bot), false);
});

test("arenas: honest moves over floors (a run is fine; faster, higher than a jump, through a wall, or off your spawn in a freeze isn't)", () => {
  const M = pair("tdm");
  const a = M.players.get("a");
  const snaps = () => M.out("a").filter((m) => m.t === "snap").length;
  M.tick(DT);
  // in the freeze: a step is fine, five metres off the spawn isn't
  const [sx, sz] = a.spawn;
  M.out("a");
  M.input("a", { t: "mv", p: [a.x + 0.2, a.y, a.z], r: 0 });
  assert.equal(snaps(), 0);
  M.tick(0.6);
  M.input("a", { t: "mv", p: [sx + 4.2, a.y, sz], r: 0 });
  assert.equal(snaps(), 1, "held on the spawn in the freeze");
  live(M);
  // a run: 8.7 m/s for a second, along open ground
  const A = M.map, N = A.nav();
  const open = N.nodes.find((n) => n.y === 0 && [...Array(12)].every((_, i) => !A.solidAt(n.x + i * 0.3, 1, n.z, 0.45)) && A.floorAt(n.x + 3.6, n.z, 0.3) === 0);
  assert.ok(open, "open ground to run on");
  put(M, a, open.x, open.z, 0);
  M.out("a");
  for (let i = 1; i <= 12; i++) (M.t += DT), M.input("a", { t: "mv", p: [open.x + i * 0.29, 0, open.z], r: 0 });
  assert.equal(snaps(), 0, "a run is fine");
  // too fast: 3 m a tick
  put(M, a, open.x, open.z, 0);
  a.bank = 1.5;
  for (let i = 1; i <= 10; i++) (M.t += DT), M.input("a", { t: "mv", p: [open.x + ((i % 2) ? 3 : 0), 0, open.z], r: 0 });
  assert.ok(snaps() > 0, "faster than a run isn't");
  // up onto a ledge higher than a jump (1.8 m and over): refused
  const ledge = A.solids.find((o) => o.y1 >= 1.75 && o.y1 <= 4 && o.y0 <= 0.01 && o.maxX - o.minX > 1.5 && o.maxZ - o.minZ > 1.5 && A.floorAt(o.minX - 0.6, (o.minZ + o.maxZ) / 2, 0.3) === 0 && !A.solidAt(o.minX - 0.6, 1, (o.minZ + o.maxZ) / 2, 0.42));
  assert.ok(ledge, "a ledge to try");
  const lz = (ledge.minZ + ledge.maxZ) / 2;
  put(M, a, ledge.minX - 0.6, lz, 0);
  a.ub = 1.5;
  a.bank = 1.5;
  M.t += DT;
  M.input("a", { t: "mv", p: [ledge.minX + 0.4, ledge.y1, lz], r: 0 });
  assert.equal(snaps(), 1, "higher than a jump isn't");
  assert.ok(a.y < 0.1);
  // through a wall (a tall, thin one): refused
  const wall = A.solids.find((o) => o.y0 <= 0.01 && o.y1 >= 2.4 && o.maxX - o.minX <= 0.5 && o.maxZ - o.minZ >= 2 && [-0.7, 0.7].every((d) => A.floorAt(o.x + d, o.z, 0.3) === 0 && !A.solidAt(o.x + d, 1, o.z, 0.42)));
  assert.ok(wall, "a wall to try");
  put(M, a, wall.x - 0.7, wall.z, 0);
  a.bank = 1.5;
  M.t += 0.2;
  M.input("a", { t: "mv", p: [wall.x + 0.7, 0, wall.z], r: 0 });
  assert.equal(snaps(), 1, "through a wall isn't");
  assert.ok(a.x < wall.x);
});

test("arenas: Search and Destroy: the attackers plant at a site; the defenders defuse and take the round", () => {
  const M = pair("sd");
  live(M);
  const atk = M.attackers(), A = M.all.find((p) => p.team === atk), D = M.all.find((p) => p.team !== atk);
  const site = M.map.sites.A;
  put(M, D, site.x + 20, site.z); // (far off: not on the site)
  assert.equal(M.act(D, true), false, "a defender plants nothing");
  put(M, A, site.x, site.z);
  assert.equal(M.act(A, true), true);
  run(M, MODES.sd.charge.plant + 0.2);
  assert.ok(M.G.charge, "planted");
  assert.equal(M.G.charge.site, "A");
  put(M, D, M.G.charge.x + 0.5, M.G.charge.z);
  assert.equal(M.act(D, true), true);
  run(M, MODES.sd.charge.defuse - 1);
  assert.equal(M.G.phase, "live", "not yet");
  run(M, 1.3);
  assert.equal(M.G.phase, "post");
  assert.equal(M.G.score[D.team], 1, "defused: the round is the defenders'");
});

test("arenas: Search and Destroy: a charge left alone goes off and takes the round", () => {
  const M = pair("sd");
  live(M);
  const atk = M.attackers(), A = M.all.find((p) => p.team === atk), D = M.all.find((p) => p.team !== atk);
  put(M, A, M.map.sites.B.x, M.map.sites.B.z);
  put(M, D, M.map.spawns[1][0][0], M.map.spawns[1][0][1]);
  M.act(A, true);
  run(M, MODES.sd.charge.plant + 0.2);
  put(M, A, M.map.spawns[0][0][0], M.map.spawns[0][0][1]);
  run(M, MODES.sd.charge.fuse + 0.5);
  assert.equal(M.G.score[atk], 1);
});

test("arenas: a respawn is safe for a moment (until it shoots); a fallen player's gun drops where pickup's on, not in Pro", () => {
  const M = pair("tdm");
  live(M);
  const [a, b] = M.all;
  M.hurt(a, 500, b, "test");
  assert.equal(a.alive, false);
  assert.equal(M.drops.size, 1, "its gun on the floor");
  assert.equal(M.G.score[b.team], 1, "a takedown scores");
  run(M, MODES.tdm.respawn + 0.2);
  assert.equal(a.alive, true, "back");
  M.hurt(a, 40, b, "test");
  assert.equal(a.hp, ARENA.health, "safe just after");
  a.safe = 0;
  M.hurt(a, 40, b, "test");
  assert.equal(a.hp, ARENA.health - 40);
  run(M, ARENA.regen.after + 4);
  assert.equal(Math.round(a.hp), ARENA.health, "health comes back");
  const P = pair("pro");
  live(P);
  P.hurt(P.all[0], 500, P.all[1], "test");
  P.tick(DT);
  assert.equal(P.drops.size, 0, "no guns on the floor in Pro");
  assert.equal(P.G.phase, "post", "one life a round");
  assert.equal(P.G.score[P.all[1].team], 1);
});

test("arenas: nobody's left alone on a map: once everyone else, or the whole other side, has left, whoever's still there has won", () => {
  const M = createArenaMatch({ id: "t", seed: 2, mode: "ffa", map: ARENA_IDS[0], people: ["a", "b", "c"].map((pid) => ({ pid, name: pid })), fill: false });
  const go = (s) => { for (let t = 0; t < s && !M.over; t += 1 / 30) M.tick(1 / 30); };
  go(10), M.input("b", { t: "leave" }), go(10);
  assert.equal(M.over, null, "two are left");
  M.input("c", { t: "leave" }), M.input("c", { t: "leave" });
  assert.deepEqual(M.over.places.map((p) => [p.pid, p.place, Boolean(p.gone)]).slice(0, 1), [["a", 1, false]]);
  assert.equal(M.out("a").find((m) => m.t === "you")?.won, true);
  // a duel the same; and a side whose people have gone but not its computer players plays on
  const D = pair("duel");
  for (let t = 0; t < 8; t += 1 / 30) D.tick(1 / 30);
  D.input("b", { t: "leave" });
  assert.equal(D.over.places[0].pid, "a");
  const F = createArenaMatch({ id: "t", seed: 2, mode: "tdm", map: ARENA_IDS[0], people: [{ pid: "a", name: "A" }, { pid: "b", name: "B" }], fill: true });
  for (let t = 0; t < 8; t += 1 / 30) F.tick(1 / 30);
  F.input("b", { t: "leave" });
  assert.equal(F.over, null);
});

test("arenas: Gun Game: every takedown is the next gun; the last one wins", () => {
  const M = createArenaMatch({ id: "t", seed: 2, mode: "gun", map: ARENA_IDS[0], people: [{ pid: "a", name: "A" }, { pid: "b", name: "B" }], fill: false });
  live(M);
  const [a, b] = M.all;
  const first = a.slots[0].id;
  b.safe = 0;
  M.hurt(b, 500, a, "test");
  assert.notEqual(a.slots[0].id, first, "the next gun");
  assert.equal(a.level, 1);
  for (let i = 1; i < MODES.gun.to && !M.over; i++) { run(M, MODES.gun.respawn + 0.1); b.safe = 0; M.hurt(b, 500, a, "test"); }
  assert.ok(M.over);
  assert.equal(M.over.winner, a.team);
});

test("arenas: a duel's pages hear their match: the round, the snapshot with the game's state, the end with their result", () => {
  const M = pair("duel");
  M.tick(DT);
  const said = M.out("a");
  assert.ok(said.some((m) => m.t === "round" && m.ph === "freeze"));
  assert.ok(said.some((m) => m.t === "spawn"));
  const h = M.hello("a");
  assert.equal(h.arena, true);
  assert.equal(h.map, ARENA_IDS[0]);
  live(M);
  const [a, b] = M.all;
  for (let r = 0; r < MODES.duel.to && !M.over; r++) { live(M); M.hurt(b, 500, a, "test"); run(M, ARENA.between + 0.1); }
  assert.ok(M.over);
  const end = M.out("a").find((m) => m.t === "you");
  assert.equal(end.won, true);
  assert.equal(end.place, 1);
  assert.equal(M.out("b").find((m) => m.t === "you")?.won ?? M.players.get("b").final.won, false);
});

/* ---------- the lobby ---------- */
function fakeWs() {
  const ws = new EventEmitter();
  ws.sent = [];
  ws.send = (s) => ws.sent.push(JSON.parse(s));
  ws.ping = () => {};
  ws.close = () => ws.emit("close");
  ws.terminate = () => ws.emit("close");
  ws.say = (m) => ws.emit("message", Buffer.from(JSON.stringify(m)));
  ws.last = (t) => [...ws.sent].reverse().find((m) => m.t === t);
  return ws;
}
async function fakeServer() {
  let now = 1_000_000;
  const spawned = [], xp = [];
  const fakeWorker = (spec) => { const w = new EventEmitter(); w.spec = spec; w.posted = []; w.postMessage = (m) => w.posted.push(m); w.terminate = () => w.emit("exit"); spawned.push(w); return w; };
  const R = createRoyale({ clock: () => now, spawn: fakeWorker, score: (acc, k) => (xp.push([acc, k]), 10), log: () => {} });
  const page = async (who = null) => { const w = fakeWs(); await R.connect(w, {}, async () => who); return w; };
  return { R, spawned, xp, page, later: (ms) => (now += ms) };
}

test("arena lobby: the hello lists the modes and maps; a filled lobby starts on the first pick's map when due", async () => {
  const { R, spawned, page, later } = await fakeServer();
  const a = await page(), b = await page();
  const hi = a.last("hello");
  assert.ok(hi.arenas.modes.some((m) => m.id === "sd" && m.seats === 10));
  assert.ok(hi.arenas.maps.some((m) => m.id === ARENA_IDS[0]));
  a.say({ t: "queue", mode: "sd", map: ARENA_IDS[0] });
  b.say({ t: "queue", mode: "sd", map: "any" });
  assert.equal(b.last("lobby").people, 2);
  assert.equal(b.last("lobby").of, 10);
  assert.equal(b.last("lobby").map, ARENA_IDS[0]);
  later(ARENA.quietMs + 1);
  R.tick();
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].spec.arena, true);
  assert.equal(spawned[0].spec.map, ARENA_IDS[0]);
  assert.equal(spawned[0].spec.fill, true);
  assert.equal(spawned[0].spec.people.length, 2);
  const st = a.last("start");
  assert.equal(st.arena, true);
  assert.equal(st.map, ARENA_IDS[0]);
  // a kit and an act reach the match; nothing else odd does
  a.say({ t: "kit", id: "sniper" });
  a.say({ t: "act", on: true });
  assert.deepEqual(spawned[0].posted.filter((m) => m.t === "in").map((m) => m.msg), [{ t: "kit", id: "sniper" }, { t: "act", on: true }]);
  R.stop();
});

test("arena lobby: just my party starts at once (two or more), split evenly; a win's XP is the arena's", async () => {
  const { R, spawned, xp, page } = await fakeServer();
  const a = await page({ account: 7, name: "Ann" }), b = await page({ account: 8, name: "Bo" }), solo = await page();
  solo.say({ t: "queue", mode: "tdm", fill: false });
  assert.match(solo.last("say").text, /two or more/);
  a.say({ t: "party" });
  b.say({ t: "join", code: a.last("party").code });
  a.say({ t: "queue", mode: "tdm", map: "any", fill: false });
  assert.equal(spawned.length, 1, "at once");
  assert.equal(spawned[0].spec.fill, false);
  assert.equal(spawned[0].spec.people.length, 2);
  assert.ok(ARENA_IDS.includes(spawned[0].spec.map));
  const pid = a.last("start").pid;
  spawned[0].emit("message", { t: "out", batch: [[pid, [{ t: "you", place: 1, won: true, kills: 3, deaths: 1, dmg: 300, score: 3, played: true }]]] });
  assert.deepEqual(xp, [[7, "arenaMatch"], [7, "arenaWin"]]);
  assert.equal(R.stats().matches[0].map, spawned[0].spec.map);
  R.stop();
});

test("arena lobby: a party bigger than the mode's seats can't queue it; the arenas have their own match slots", async () => {
  const { R, spawned, page, later } = await fakeServer();
  const a = await page(), b = await page(), c = await page();
  a.say({ t: "party" });
  b.say({ t: "join", code: a.last("party").code });
  c.say({ t: "join", code: a.last("party").code });
  a.say({ t: "queue", mode: "duel" });
  assert.match(a.last("say").text, /too big/);
  // battle royales don't take the arenas' slots
  const pages = [];
  for (let i = 0; i < ROYALE_SERVER.matches; i++) { const w = await page(); w.say({ t: "queue", mode: "solo" }); later(ROYALE_SERVER.quietMs + 1); for (const x of spawned) x.emit("message", { t: "stats", ms: 1, alive: 9, at: 1 }); R.tick(); pages.push(w); }
  assert.equal(spawned.length, ROYALE_SERVER.matches);
  const d = await page();
  d.say({ t: "queue", mode: "ffa" });
  later(ARENA.quietMs + 1);
  R.tick();
  assert.equal(spawned.length, ROYALE_SERVER.matches + 1, "an arena still starts");
  assert.ok(d.last("start"));
  R.stop();
});

test("the page sets you down on the floor the match says, on every map: never the ceiling or the storey over it", async () => {
  const { createColliders } = await import("../../public/js/meta/collide.js"), { createPlayer } = await import("../../public/js/meta/player.js"), { landSpec } = await import("../../public/js/meta/land/arenas.js");
  const { ARENA_IDS: ids } = await import("../../public/js/meta/royale/arenas/index.js");
  globalThis.location ??= { search: "" };
  try {
    for (const id of ids) {
      globalThis.__arenaMap = id;
      const { map, layout, colliders } = await landSpec(), c = createColliders(layout);
      colliders(c);
      const player = createPlayer({ colliders: c, layout, bus: { emit() {} } });
      assert.equal(layout.launchpad.spawn.y, map.standAt(layout.launchpad.spawn.x, layout.launchpad.spawn.z), `${id}: the lobby's start has no floor`);
      for (const [k, list] of Object.entries(map.spawns)) for (const [x, z, ry] of list) {
        const y = map.standAt(x, z);
        player.place(x, y, z, ry);
        assert.ok(Math.abs(player.pos.y - y) < 0.3, `${id}, spawn ${k} at ${x}, ${z}: put at ${player.pos.y}, not ${y}`);
      }
    }
  } finally { delete globalThis.__arenaMap; }
});
