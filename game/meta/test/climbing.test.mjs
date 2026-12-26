// Send Climbing (game/meta/climbing.mjs, public/js/climbing/): ten walls, each its own place and way up, the same rock on
// every page and the server; a way to the top from every start, chalked lines you can follow without a leap you can't make;
// what the walls throw, the same for everyone; the flying start; computer climbers who all get up, the better the sooner;
// parties by code; a race from the ready room to its results, a climb faster than anyone could climb refused; late joins,
// rejoins, a restart; the board.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KIT_COLORS, RULES, WALLS, WALL_IDS, cleanKit, startAt, wallOf } from "../../public/js/climbing/walls.js";
import { START, createClimber, createHazards, jostle, soonest } from "../../public/js/climbing/climber.js";
import { CLIMBER_LEVEL_IDS, climberInput, createBrain, sideWay, wayUp } from "../../public/js/climbing/npc.js";
import { FLOW } from "../../public/js/engine/climbflow.js";
import { CLIMBING, createClimbing } from "../climbing.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { mulberry } from "../../public/js/helpers.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

test("walls: ten, each its own place, height and shape, with names of our own", () => {
  assert.equal(WALLS.length, 10);
  assert.equal(new Set(WALL_IDS).size, 10);
  assert.equal(new Set(WALLS.map((w) => w.name)).size, 10);
  // no real route's, crag's or climber's name (or another game's)
  const deny = /dawn wall|el cap|captain|half dome|the nose|yosemite|fitz roy|cerro|eiger|matterhorn|everest|trango|biographie|action direct|silence|dreamtime|midnight lightning|fontaine|ceuse|kalymnos|railay|devil'?s tower|moai|burden of dreams|la dura|honnold|caldwell|ondra|the climb\b|jusant|new heights|gri-?gri|petzl/i;
  for (const w of WALLS) for (const t of [w.name, w.blurb]) assert.doesNotMatch(t, deny, `${w.id}: ${t}`);
  for (const w of WALLS) {
    assert.equal(w.route.reduce((n, q) => n + q.h, 0), w.H, `${w.id}: its route is its height`);
    assert.ok(w.blurb.length <= 110, `${w.id}: a short line`);
  }
  assert.equal(new Set(WALLS.map((w) => w.hazard?.what ?? "nothing")).size, 9, "what each throws (the wind blows on two)");
  assert.deepEqual(cleanKit({ color: 99 }), { color: 0 });
  assert.deepEqual(cleanKit({ color: KIT_COLORS.length - 1 }), { color: KIT_COLORS.length - 1 });
});

test("walls: a way to the top from every start; the chalked lines run foot to top on rock, over no gap past a leap", () => {
  for (const id of WALL_IDS) {
    const w = wallOf(id), W = wayUp(w), J = w.spring ?? 1;
    assert.equal(wallOf(id), w, "worked out once");
    for (let s = 0; s < RULES.slots; s++) {
      const a = startAt(s), t = W.t[W.at(a, 0.8)];
      assert.ok(Math.abs(a) < w.half - 0.8 && t > soonest(w) && t < 90, `${id}: from place ${s} ${t.toFixed(0)} s`);
    }
    for (const l of w.lines) {
      assert.ok(l[0][1] < 1 && l.at(-1)[1] > w.H - 2, `${id}: foot to top`);
      let gap = 0, worst = 0;
      for (let k = 1; k < l.length; k++) for (let i = 0; i < 6; i++) { const f = i / 6, a = l[k - 1][0] + (l[k][0] - l[k - 1][0]) * f, y = l[k - 1][1] + (l[k][1] - l[k - 1][1]) * f; gap = w.grab(a, y) ? 0 : gap + (l[k][1] - l[k - 1][1]) / 6; worst = Math.max(worst, gap); }
      assert.ok(worst < FLOW.leap.max * J + 0.4, `${id}: ${worst.toFixed(1)} m of nothing on a line`);
    }
    for (const c of w.chalk) assert.ok(w.grab(c.a, c.y), `${id}: chalk where you can hold on`);
    assert.ok(w.chalk.length >= 5, `${id}: ${w.chalk.length} chalk bags`);
    for (const h of w.holds(10, 20)) assert.ok(w.grab(h.a, h.y) > 0 && Number.isFinite(w.out(h.a, h.y)), id);
    for (let y = 0; y < w.H; y += 3.7) for (let a = -w.half; a <= w.half; a += 2.3) { const s = w.steep(a, y); assert.ok(s > 30 && s < 160 && Math.abs(w.out(a, y)) < 20, `${id}: ${s.toFixed(0)}° at ${a}, ${y.toFixed(0)}`); }
  }
});

test("walls: what they throw is the same for everyone, comes with a warning, and knocks you off", () => {
  for (const id of WALL_IDS) {
    const w = wallOf(id), p = createHazards(w, 777), q = createHazards(w, 777), r = createHazards(w, 778);
    const at = (h, T) => JSON.stringify([h.falls(T).map((x) => [x.id, x.a, x.y]), h.jets(T).map((x) => [x.id, x.on]), h.wind(T).k]);
    let same = true, warned = 0, came = 0;
    // (one asked in order, the other out of it)
    const back = [];
    for (let T = 100; T >= 0; T -= 0.5) back.unshift(at(q, T));
    for (let T = 0, k = 0; T <= 100; T += 0.5, k++) (assert.equal(at(p, T), back[k], `${id} at ${T}`)), (same &&= at(r, T) === back[k]);
    if (!w.hazard) continue;
    assert.ok(!same, `${id}: another race, others`);
    for (let T = 0; T < 60; T += 0.1) {
      const f = p.falls(T), j = p.jets(T), g = p.wind(T);
      if (f.some((x) => !x.out) || j.some((x) => x.warn > 0 && x.warn < 1) || (g.warn && !g.k)) warned++;
      if (f.some((x) => x.out) || j.some((x) => x.on > 0.5) || g.k) came++;
    }
    assert.ok(warned > 20 && came > 20, `${id}: ${warned} warnings, ${came} came`);
    if (w.hazard.kind === "gust") continue;
    // stood right under one
    let hit = false;
    for (let T = 0; T < 60 && !hit; T += 1 / 30) { const x = p.falls(T).find((o) => o.out) ?? p.jets(T).find((o) => o.on > 0.5); if (x) hit = Boolean(p.hits(x.a, x.y - 0.3, T, 1 / 30)); }
    assert.ok(hit, `${id}: it hits`);
  }
});

test("climbing: every level gets up every wall, the better the sooner, and none sooner than anyone could", () => {
  const sum = {};
  for (const id of WALL_IDS) {
    const w = wallOf(id);
    for (const lv of CLIMBER_LEVEL_IDS) {
      const T = [];
      for (let k = 0; k < 2; k++) {
        const hz = createHazards(w, 55 + k), c = createClimber(w, hz, { slot: k }), n = createBrain(lv, mulberry(9 + k)), inp = {};
        for (let t = -1; t < RULES.limit && c.done == null; t += 1 / 30) {
          c.step(1 / 30, t, climberInput(n, c, hz, 1 / 30, inp));
          assert.ok([c.f.a, c.f.y, c.f.va, c.f.vy, c.f.grip, c.f.flow].every(Number.isFinite) && Math.abs(c.f.a) < w.half + 1 && c.f.y > 0, `${id} ${lv}`);
        }
        assert.ok(c.done, `${id} ${lv}: stuck at ${c.best.toFixed(0)} of ${w.H} m`);
        T.push(c.done);
      }
      assert.ok(Math.min(...T) > soonest(w), `${id} ${lv}: ${T} s`);
      sum[lv] = (sum[lv] ?? 0) + T[0] + T[1];
    }
  }
  assert.ok(sum.easy > sum.normal * 1.1 && sum.normal > sum.hard * 1.05, JSON.stringify(sum));
});

test("climbing: a first-timer who holds up, jumps, rests and turns when the page says so gets up every wall", () => {
  for (const id of WALL_IDS) {
    const w = wallOf(id), hz = createHazards(w, 5), c = createClimber(w, hz, { slot: 2 });
    let T = 0, rest = false, side = 0, till = 0, wait = 0;
    for (; T < RULES.limit && c.done == null; T += 1 / 60) {
      const f = c.f, gap = f.phase === "on" && f.target && (f.target.gap || f.blocked > 0.1) && !f.tired;
      rest = rest ? f.grip < 0.7 : f.tired || f.grip < 0.22;
      wait = gap && !rest ? wait + 1 / 60 : 0;
      if (!gap && f.blocked > 0.35 && T > till) (side = sideWay(w, f.a, f.y) || 1), (till = T + 1.2);
      const go = T < till && !gap;
      c.step(1 / 60, T, { x: rest || !go ? 0 : side, y: rest ? 0 : go ? 0.45 : 1, leap: wait > 0.4 && ((wait = 0), true) });
    }
    assert.ok(c.done > 0, `${id}: up (${c.f.y.toFixed(1)} m of ${w.H} in ${RULES.limit} s)`);
  }
});

test("climbing: a leap pressed on the horn is a flying start; too soon isn't; two climbers never share a place", () => {
  const w = wallOf("arena"), hz = createHazards(w, 1);
  const run = (at) => { const c = createClimber(w, hz, { slot: 0 }), ev = []; for (let k = -60; k < 60; k++) ev.push(...c.step(1 / 60, k / 60, { y: k >= 0 ? 1 : 0, leap: k === at })); return { c, ev }; };
  const fly = run(-6), late = run(6), soon = run(-50), none = run(null);
  assert.ok(fly.ev.includes("start") && late.ev.includes("start"));
  assert.ok(!soon.ev.includes("start") && !none.ev.includes("start"));
  assert.ok(fly.c.f.y > none.c.f.y + 0.5 && fly.c.f.flow >= START.flow * 0.8, `${fly.c.f.y} / ${none.c.f.y}`);
  const p = createClimber(w, hz, { slot: 0 }).f, o = { a: p.a + 0.05, y: p.y };
  for (let k = 0; k < 120; k++) jostle(p, w, [o], null, 1 / 60);
  assert.ok(Math.abs(p.a - o.a) > 0.6, "moved aside");
});

// --- parties --------------------------------------------------------------------------------------------------------
function setup({ codeTaken = () => false, looksOf = null, st = null, clock = clockAt() } = {}) {
  st ??= store(clock);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cl = createClimbing({ db: st.db, clock, codeTaken, random, looksOf });
  async function page(account = 0) {
    const ws = fakeSocket();
    await cl.connect(ws, null, async () => (account ? { account, name: `@climber${account}` } : null));
    const p = { ws, account };
    p.op = (m) => ws.msg(m);
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.all = (op) => ws.sent.filter((m) => m.op === op);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    return p;
  }
  const wait = (ms, step = 100) => {
    for (let k = 0; k < ms; k += step) clock.advance(step), cl.driveAll(), cl.tick();
  };
  return { clock, cl, page, wait, st };
}
const PH = ["on", "leap", "fall", "hang", "mantle", "top", "off"];
/** A page climbing: climber.js at 60 a second by a computer climber's hands, a move ten times a second, `top` at the top. */
function climbing(env, p, level = "hard", seed = 3) {
  const h = p.last("race").race, w = wallOf(h.wall), me = h.climbers.find((x) => x.id === p.last("seat").seat), hz = createHazards(w, h.seed);
  const c = createClimber(w, hz, { slot: me.slot }), n = createBrain(level, mulberry(seed)), inp = {};
  let rang = false;
  return {
    c,
    go(ms, wait = env.wait) {
      for (let k = 0; k < ms; k += 100) {
        for (let i = 1; i <= 6; i++) if (c.step(1 / 60, (env.clock() - h.goAt) / 1000 + i / 60, climberInput(n, c, hz, 1 / 60, inp)).includes("bell")) rang = true;
        wait(100);
        if (rang) (rang = false), p.op({ op: "top", T: c.done });
        p.op({ op: "mv", p: [PH.indexOf(c.f.phase), c.f.a, c.f.y, c.f.va, c.f.vy, c.f.flow, c.f.grip] });
      }
    },
  };
}
const GO = CLIMBING.placeMs + CLIMBING.countMs;

test("climbing: a party by code, the ready room, the count, a race to the top, a winner, the board, the room again", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(2);
  a.op({ op: "new", wall: "temple", kit: { color: 2 } });
  const { code, seat: sa } = a.last("seat");
  assert.match(code, /^[A-Z]{6}$/);
  b.op({ op: "join", code: code.toLowerCase() });
  const room = a.last("room").room;
  assert.equal(room.members.length, 2);
  assert.equal(room.wall, "temple");
  assert.deepEqual(room.members[0].kit, { color: 2 });
  b.op({ op: "set", wall: "moon" });
  assert.match(b.says().at(-1), /host/);
  a.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "room");
  b.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "count");
  const A = climbing(env, a), B = climbing(env, b, "easy", 9);
  const both = (ms) => { for (let k = 0; k < ms && !a.last("over"); k += 100) A.go(100, () => {}), B.go(100); };
  both(GO + 12_000);
  assert.equal(a.last("room").room.phase, "race");
  assert.ok(a.last("st").rows.some((r) => r[0] === b.last("seat").seat && r[3] > 5), "A sees B up the wall");
  both(90_000);
  const last = a.last("over")?.last;
  assert.ok(last, "the race is over");
  assert.equal([...a.all("back"), ...b.all("back")].length, 0, "a fair climb always counts");
  assert.equal(last.winner, sa);
  assert.deepEqual(last.rows.map((r) => r.place), [1, 2]);
  assert.ok(last.rows[0].done < last.rows[1].done && Math.abs(last.rows[0].done - A.c.done) < 0.11, "their own time");
  assert.deepEqual(a.all("top").map((m) => m.place), [1, 2]);
  const bd = env.cl.boards(1).walls.find((s) => s.id === "temple");
  assert.deepEqual(bd.board.map((r) => r.account), [1, 2]);
  assert.equal(bd.mine, Math.round(last.rows[0].done * 1000));
  // Play again, tapped by everyone here: the next race counts down at once
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  env.wait(300);
  assert.equal(a.last("room").room.phase, "count");
});

test("climbing: up faster than anyone could, over smooth rock, or a time from the future counts for nothing", async () => {
  const env = setup();
  const a = await env.page(1);
  a.op({ op: "new", wall: "arena" });
  a.op({ op: "ready", ready: true });
  env.wait(GO + 2000);
  const x = () => env.cl.rooms.values().next().value.race.climbers.values().next().value, H = wallOf("arena").H;
  a.op({ op: "top", T: 2 });
  assert.equal(x().done, null);
  assert.match(a.last("back").text, /didn't count/);
  // straight to the top: believed only as far as two seconds' climbing
  a.op({ op: "mv", p: [0, 0, H, 0, 0, 0, 1] });
  assert.ok(x().y < 14, `${x().y}`);
  a.op({ op: "top", T: 2.1 });
  assert.equal(x().done, null);
  // rubbish is nobody's trouble
  const was = x().y;
  for (const p of [null, [], [1, 2], Array(7).fill("x"), Array(7).fill(1e9), Array(7).fill(NaN), [9, 0, 5, 0, 0, 0, 0], [0, 0, -50, 0, 0, 0, 0]]) a.op({ op: "mv", p });
  assert.equal(x().y, was);
  // a time from the future is now; one from long ago is a moment ago
  for (let k = 0; k < 400 && x().y < H - 1; k++) env.wait(100), a.op({ op: "mv", p: [1, 0, H, 0, 0, 0, 1] });
  assert.ok((env.clock() - env.cl.rooms.values().next().value.race.goAt) / 1000 > soonest(wallOf("arena")) - 3, "no sooner than anyone could");
  env.wait(3000);
  const now = (env.clock() - env.cl.rooms.values().next().value.race.goAt) / 1000;
  a.op({ op: "top", T: 1 });
  assert.ok(x().done > now - CLIMBING.trustS - 0.01, `${x().done} at ${now}`);
});

test("climbing: NPC climbers fill the wall and get up it, and give a place up to someone late; far into it a latecomer waits", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(0), c = await env.page(3);
  a.op({ op: "new", wall: "arena", npcs: 7, level: "normal" });
  const { code } = a.last("seat");
  a.op({ op: "ready", ready: true });
  env.wait(GO + 9000);
  let v = a.last("race").race;
  assert.equal(v.climbers.length, RULES.slots);
  assert.equal(new Set(v.climbers.map((s) => s.slot)).size, RULES.slots, "a place each");
  assert.equal(a.last("st").rows.length, 7);
  b.op({ op: "join", code });
  b.op({ op: "ready", ready: true });
  v = b.last("race").race;
  assert.equal(v.climbers.length, RULES.slots);
  assert.equal(v.climbers.filter((s) => s.npc).length, 6);
  assert.ok(v.climbers.find((s) => s.id === b.last("seat").seat).late);
  env.wait(40_000);
  assert.ok(a.last("race").race.climbers.filter((s) => s.npc && s.done).length >= 5, "they're up");
  assert.ok(!a.last("over"), "a player still on it: the race goes on");
  c.op({ op: "join", code });
  c.op({ op: "ready", ready: true });
  assert.match(c.says().at(-1), /next race/);
  env.wait(RULES.limit * 1000);
  const last = a.last("over").last;
  assert.ok(last.winner < 0, "an NPC takes it from two who never left the ground");
  assert.ok(last.rows.every((r, k) => !k || (last.rows[k - 1].done ?? 1e9) <= (r.done ?? 1e9)));
});

test("climbing: you're up before the NPCs: the race ends with you, and each of them still has a time", async () => {
  const env = setup(), a = await env.page(1);
  a.op({ op: "new", wall: "arena", npcs: 7, level: "easy" });
  a.op({ op: "ready", ready: true });
  env.wait(GO);
  climbing(env, a).go(60_000);
  const rows = a.last("over").last.rows, mine = rows.find((r) => !r.npc);
  assert.ok(mine.done > 0 && rows.filter((r) => r.npc).length === 7);
  for (const r of rows) assert.ok(r.done > 0 && r.done <= RULES.limit && r.best === wallOf("arena").H, `${r.name}: ${r.done}, ${r.best} m`);
  assert.ok(rows.at(-1).done > mine.done + 4, "the slowest was well below you when it ended");
});

test("climbing: start anyway, a locked party, a dropped page back in its seat, another game's code", async () => {
  const env = setup({ codeTaken: (c) => (c === "GOLFER" ? "golf" : false) });
  const a = await env.page(1), b = await env.page(0);
  a.op({ op: "join", code: "golfer" });
  assert.deepEqual(a.last("elsewhere"), { op: "elsewhere", code: "GOLFER", page: "golf" });
  a.op({ op: "new", wall: "granite" });
  const { code } = a.last("seat");
  b.op({ op: "join", code });
  const { seat: sb, token } = b.last("seat");
  a.op({ op: "lock", on: true });
  const c = await env.page(3);
  c.op({ op: "join", code });
  assert.equal(c.says().at(-1), PARTY_LOCKED);
  a.op({ op: "ready", ready: true });
  a.op({ op: "anyway" });
  assert.match(a.says().at(-1), /without them in \d+ s/);
  b.op({ op: "ready", ready: true });
  climbing(env, b).go(GO + 9000);
  const y = b.last("race").race.climbers.find((x) => x.id === sb);
  b.ws.close(1006, "");
  env.wait(2000);
  const gone = a.last("race").race.climbers.find((x) => x.id === sb);
  assert.ok(gone.away && gone.at[1] > 8, `where it was: ${gone.at} (${y.at})`);
  const b2 = await env.page(0);
  b2.op({ op: "join", code, seat: sb, token });
  assert.ok(b2.last("seat").back);
  assert.equal(b2.last("race").race.seed, a.last("race").race.seed);
  assert.deepEqual(b2.last("race").race.climbers.find((x) => x.id === sb).at, gone.at);
  b2.op({ op: "leave" });
  env.wait(300);
  assert.ok(a.last("race").race.climbers.find((x) => x.id === sb).left);
  a.op({ op: "leave" });
  assert.equal(env.cl.rooms.size, 0);
});

test("climbing: a restart in the middle of a race takes it up again: everyone where they were, the clock too", async () => {
  const env = setup();
  const a = await env.page(1);
  a.op({ op: "new", wall: "volcano", npcs: 3 });
  const { code, seat, token } = a.last("seat");
  a.op({ op: "ready", ready: true });
  climbing(env, a).go(GO + 20_000);
  env.wait(100);
  const R = env.cl.rooms.values().next().value, was = { goAt: R.race.goAt, seed: R.race.seed, y: R.race.climbers.get(seat).y, npc: R.race.npcs.map((x) => x.y) };
  assert.ok(was.y > 15 && was.npc.some((y) => y > 8), JSON.stringify(was));
  env.cl.save();
  env.clock.advance(20_000);
  const env2 = setup({ st: env.st, clock: env.clock });
  env2.cl.load();
  assert.equal(env2.cl.rooms.size, 1);
  const a2 = await env2.page(1);
  a2.op({ op: "join", code, seat, token });
  env2.wait(5000);
  const v = a2.last("race").race;
  assert.ok(Math.abs(v.climbers.find((x) => x.id === seat).at[1] - was.y) < 0.02);
  for (const x of v.climbers.filter((q) => q.npc)) assert.ok(x.at[1] > was.npc[-x.id - 1] - 5, `${x.name} goes on from ${was.npc[-x.id - 1]}: ${x.at[1]}`);
  assert.equal(v.seed, was.seed);
  assert.ok(Math.abs(v.goAt - (was.goAt + 23_000)) < 1500, "no time lost: the clock stood still while the server was away");
  env2.wait(RULES.limit * 1000);
  assert.ok(a2.last("over"), "and it finishes");
});
