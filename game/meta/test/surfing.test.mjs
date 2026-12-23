// Send Surfing (game/meta/surfing.mjs, public/js/surfing/): ten original spots whose waves are the same for everyone (from
// the heat's seed and clock), each one surfable from the pop-up to the tube; the moves and what they score, and lists that
// don't add up refused; parties by code in one code space with the other games; a heat from the ready room to its results,
// every wave scored by the server; late joins, rejoins, a restart; NPC surfers; the boards; the page's own drawing kept to
// the same wave the physics rides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FORMAT_IDS, HEATS, RULES, SPOTS, SPOT_IDS, cleanBoard, spotOf } from "../../public/js/surfing/spots.js";
import { TRAIN, V, breakAt, createTrain, section, stageAt, surfaceAt, tubeEnd } from "../../public/js/surfing/wave.js";
import { createRider } from "../../public/js/surfing/rider.js";
import { SURFER_LEVEL_IDS, createSurfer, surferInput } from "../../public/js/surfing/npc.js";
import { MOVES, checkWave, heatTotal, scoreWave } from "../../public/js/surfing/tricks.js";
import { NO_LINE, SURF_AWAY, WAITING, createReach } from "../../public/js/surfing/reach.js";
import { FEEL, railLean, railTurn } from "../../public/js/surfing/feel.js";
import { SURFING, createSurfing } from "../surfing.mjs";
import { PARTY_LOCKED } from "../../public/js/partycode.js";
import { mulberry } from "../../public/js/helpers.js";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

test("spots: ten, each its own place, look and wave, with original names", () => {
  assert.equal(SPOTS.length, 10);
  assert.equal(new Set(SPOT_IDS).size, 10);
  assert.equal(new Set(SPOTS.map((s) => s.look.shore)).size, 10, "ten shores");
  // no real break's (or another game's) name
  const deny = /pipeline|teahupo|jaws|mavericks|nazar|uluwatu|trestles|snapper|superbank|kirra|bells|j-bay|jeffreys|cloudbreak|mundaka|hossegor|waimea|sunset beach|malibu|padang|g-land|skeleton bay|desert point|true surf|kelly slater|billabong|quiksilver|rip curl/i;
  for (const s of SPOTS) for (const t of [s.name, s.blurb]) assert.doesNotMatch(t, deny, `${s.id}: ${t}`);
  assert.ok(SPOTS.some((s) => s.dir > 0) && SPOTS.some((s) => s.dir < 0), "lefts and rights");
});

test("waves: the same sea from the same seed, another from another; every spot's lip throws over a tube you fit in", () => {
  for (const s of SPOTS) {
    const a = createTrain(s, 42), b = createTrain(s, 42), c = createTrain(s, 43);
    const key = (w) => [w.H, w.peel, w.c, w.len, w.tube, w.life].map((v) => v.toFixed(6)).join();
    for (let j = 0; j < 30; j++) assert.equal(key(a.wave(j)), key(b.wave(j)), `${s.id}: wave ${j}`);
    assert.ok([...Array(10).keys()].some((j) => key(a.wave(j)) !== key(c.wave(j))), `${s.id}: another seed, another sea`);
    const w = a.wave(3), age = w.life * 0.4, q = tubeEnd(w) * 0.5, st = stageAt(w, q, age);
    assert.ok(st > 2.9 && st < 4.6, `${s.id}: the tube stands (${st.toFixed(2)})`);
    const wall = section(st, V.wall, {}), tip = section(st, V.tip, {});
    assert.ok((tip.z - wall.z) * w.H > 1, `${s.id}: ${((tip.z - wall.z) * w.H).toFixed(1)} m between the wall and the curtain`);
    // ahead of the breaking point it's a clean face; far behind it's whitewater
    assert.ok(stageAt(w, -12 * w.len, age) < 2.4 && stageAt(w, tubeEnd(w) + 20 * w.len, age) > 5, s.id);
    const p = surfaceAt(w, age, breakAt(w, age) + 6 * w.len, V.wall, {});
    assert.ok(Number.isFinite(p.y) && p.y > 0 && p.y < w.H * 1.2);
  }
});

test("riding: every level surfs every spot; harder surfers score more; nobody ever leaves the water or breaks the sums", () => {
  const sum = {};
  for (const s of SPOTS)
    for (const lv of SURFER_LEVEL_IDS) {
      const train = createTrain(s, 7), r = createRider({ train, dir: s.dir, g: s.g }), n = createSurfer(lv, mulberry(5)), waves = [];
      for (let k = 0; k < 120 * 30; k++) {
        for (const e of r.step(1 / 30, k / 30, surferInput(n, r.state, s.dir, 1 / 30))) if (e.type === "bank") waves.push([e, checkWave(e.list, e.secs)]);
        const q = r.state;
        assert.ok([q.X, q.y, q.z, q.V, q.psi, q.lean].every(Number.isFinite), `${s.id} ${lv}: numbers`);
        if (q.phase === "ride") assert.ok(q.y > -0.5 && q.y < q.H * 1.3 + 0.5 && q.V < 27, `${s.id} ${lv}: on the wave`);
      }
      assert.ok(waves.length >= 2, `${s.id} ${lv}: ${waves.length} waves in two minutes`);
      for (const [e, c] of waves) assert.ok(c.ok && Math.abs(c.score - e.score) < 0.011, `${s.id} ${lv}: the server scores it the same (${c.why ?? c.score} / ${e.score})`);
      sum[lv] = (sum[lv] ?? 0) + heatTotal("heat", waves.map((w) => w[1])).total;
    }
  assert.ok(sum.easy + 15 < sum.normal && sum.normal < sum.hard, JSON.stringify(sum));
});

test("feel: the rail leans in quicker than out, bites harder the longer it's held, and turns quicker with speed", () => {
  assert.ok(FEEL.leanIn > FEEL.leanOut);
  assert.ok(railLean(0, 1, 0.1) > 0.4 && railLean(0, 1, 0.1) < 1);
  assert.ok(railTurn(1, 10, 1) > railTurn(1, 10, 0) && railTurn(1, 12) > railTurn(1, 5));
  assert.equal(railTurn(-0.5, 9), -railTurn(0.5, 9));
});

test("scoring: a list out of order, too long, too much for its time or with a grab in no air is refused", () => {
  assert.ok(checkWave([["bottom", 0.5, 1], ["smack", 1, 2], ["air", 0.8, 4], ["grab", 1, 4]], 8).ok);
  for (const [list, secs, why] of [
    [[["bottom", 0.5, 3], ["snap", 1, 2]], 8, /order/],
    [[["snap", 1, 12]], 8, /longer/],
    [[["tube", 1, 3]], 3, /fits/],
    [[["grab", 1, 2]], 8, /nothing/],
    [[["warp", 1, 2]], 8, /not a move/],
    [[["snap", 7, 2]], 8, /not a move/],
    ["snap", 8, /not a wave/],
  ])
    assert.match(checkWave(list, secs).why, why);
  // the same move again is worth less; nothing passes ten
  const one = scoreWave([{ id: "snap", q: 1 }]).score, two = scoreWave([{ id: "snap", q: 1 }, { id: "snap", q: 1 }]).score;
  assert.ok(two > one && two < one * 2);
  assert.ok(scoreWave(Object.keys(MOVES).map((id) => ({ id, q: 1 }))).score <= 10);
  const W = [{ score: 4, tube: 2, airs: [3] }, { score: 8, tube: 0, airs: [6, 2] }, { score: 5, tube: 1.5, airs: [] }];
  assert.deepEqual(FORMAT_IDS.map((f) => heatTotal(f, W).total), [13, 17, 3.5, 11]);
  assert.deepEqual(heatTotal("heat", W).waves, [1, 2]);
});

// --- parties --------------------------------------------------------------------------------------------------------
function setup({ codeTaken = () => false, looksOf = null, st = null, clock = clockAt() } = {}) {
  st ??= store(clock);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sf = createSurfing({ db: st.db, clock, codeTaken, random, looksOf });
  async function page(account = 0) {
    const ws = fakeSocket();
    await sf.connect(ws, null, async () => (account ? { account, name: `@surfer${account}` } : null));
    const p = { ws, account };
    p.op = (m) => ws.msg(m);
    p.last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
    p.all = (op) => ws.sent.filter((m) => m.op === op);
    p.says = () => ws.sent.filter((m) => m.op === "say").map((m) => m.text);
    return p;
  }
  const wait = (ms, step = 100) => {
    for (let k = 0; k < ms; k += step) clock.advance(step), sf.driveAll(), sf.tick();
  };
  return { clock, sf, page, wait, st };
}
const PH = ["wait", "paddle", "ride", "air", "wipe"];
/** A page surfing for `secs`: rider.js at 60 a second, a move ten times a second (and at each change), each wave as it ends. */
function surfer(env, p, level = "hard", seed = 3) {
  const h = p.last("heat").heat, s = spotOf(h.spot), me = h.surfers.find((x) => x.id === p.last("seat").seat);
  const r = createRider({ train: createTrain(s, h.seed), dir: s.dir, g: s.g, slot: me.slot }), n = createSurfer(level, mulberry(seed));
  let ride = 0, was = "wait", T0 = h.goAt, sentAt = -1;
  const mv = () => {
    const q = r.state;
    p.op({ op: "mv", n: ride, p: [PH.indexOf(q.phase), q.j, q.X, q.y, q.z, q.v, q.psi, q.lean, q.V, q.crouch, q.spin, q.flip, 0, q.tube, q.score] });
  };
  return {
    r,
    go(ms) {
      for (let k = 0; k < ms; k += 100) {
        for (let i = 1; i <= 6; i++) {
          const t = (env.clock() - T0) / 1000 + i / 60;
          if (t > h.secs && !["ride", "air"].includes(r.state.phase)) break;
          for (const e of r.step(1 / 60, t, surferInput(n, r.state, s.dir, 1 / 60))) {
            if (e.type === "pop") ride++;
            if (e.type === "bank") (e.n = ride), p.op({ op: "wave", n: ride, list: e.list });
          }
          if (r.state.phase !== was) (was = r.state.phase), mv();
        }
        env.wait(100);
        if (k !== sentAt) mv();
      }
    },
  };
}
const GO = SURFING.placeMs + SURFING.countMs + 100;

test("surfing: a party by code, the ready room, the count, a heat scored by the server, a winner, the boards, the room again", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(2);
  a.op({ op: "new", spot: "dunes", secs: 120, board: { kind: "fish", colour: 2, stance: -1 } });
  const { code, seat: sa } = a.last("seat");
  assert.match(code, /^[A-Z]{6}$/);
  b.op({ op: "join", code: code.toLowerCase() });
  let room = a.last("room").room;
  assert.equal(room.members.length, 2);
  assert.deepEqual([room.spot, room.secs, room.format], ["dunes", 120, "heat"]);
  assert.deepEqual(room.members[0].board, { kind: "fish", colour: 2, stance: -1 });
  b.op({ op: "set", spot: "moon" });
  assert.match(b.says().at(-1), /host/);
  a.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "room");
  b.op({ op: "ready", ready: true });
  assert.equal(a.last("room").room.phase, "count");
  env.wait(GO);
  assert.equal(a.last("room").room.phase, "heat");
  const A = surfer(env, a), B = surfer(env, b, "easy", 9);
  // (both pages in step: A's 100 ms and B's are the same 100 ms)
  const both = (ms) => {
    for (let k = 0; k < ms; k += 100) {
      const w = env.wait;
      env.wait = () => {};
      A.go(100);
      env.wait = w;
      B.go(100);
    }
  };
  both(80_000);
  const v = a.last("heat").heat, ra = v.surfers.find((x) => x.id === sa);
  assert.ok(ra.waves.length >= 1 && ra.total > 5, `A: ${JSON.stringify(ra.waves)}`);
  assert.ok(a.last("st").rows.some((r) => r[0] === b.last("seat").seat), "A sees B");
  both(56_000);
  const last = a.last("over")?.last;
  assert.ok(last, "the heat's over");
  assert.equal(a.says().filter((t) => /didn't count/.test(t)).length, 0, "every wave ridden counted");
  assert.equal(last.winner, last.rows[0].id);
  assert.deepEqual(last.rows.map((r) => r.place), [1, 2]);
  assert.ok(last.rows[0].total >= last.rows[1].total);
  const bd = env.sf.boards(1).spots.find((s) => s.id === "dunes");
  assert.equal(bd.board.length, 2);
  assert.equal(bd.heats.length, 2);
  assert.ok(bd.mine > 0 && bd.mine <= 10);
  // Play again, tapped by everyone here: the next heat counts down at once
  a.op({ op: "ready", ready: true });
  b.op({ op: "ready", ready: true });
  env.wait(300);
  assert.equal(a.last("room").room.phase, "count");
});

test("surfing: a wave nobody saw ridden, more tube or airs than were seen, or one sent twice counts for nothing", async () => {
  const env = setup();
  const a = await env.page(1);
  a.op({ op: "new", spot: "sunrise", secs: 120 });
  a.op({ op: "ready", ready: true });
  env.wait(GO + 3000);
  const row = (ph, tube = 0) => [PH.indexOf(ph), 0, 20, 1, 1, 9, 0, 0, 9, 0, 0, 0, 0, tube, 0];
  const total = () => env.sf.rooms.values().next().value.heat.surfers.values().next().value.waves.length;
  // no ride at all
  a.op({ op: "wave", n: 1, list: [["smack", 1, 1]] });
  assert.equal(total(), 0);
  const ride = (n, ms) => {
    for (let k = 0; k < ms; k += 100) a.op({ op: "mv", n, p: row("ride") }), env.wait(100);
  };
  // a second of riding, ten seconds of moves
  ride(1, 1000);
  a.op({ op: "wave", n: 1, list: [["smack", 1, 1], ["snap", 1, 9]] });
  assert.equal(total(), 0);
  // airs and a tube the server never saw
  ride(2, 6000);
  a.op({ op: "wave", n: 2, list: [["air720", 1, 2]] });
  ride(3, 6000);
  a.op({ op: "wave", n: 3, list: [["tube", 0.6, 5]] });
  assert.equal(total(), 0);
  assert.match(a.says().at(-1), /didn't count/);
  // a fair one counts, once
  ride(4, 3000);
  a.op({ op: "wave", n: 4, list: [["bottom", 1, 1], ["snap", 1, 2]] });
  a.op({ op: "wave", n: 4, list: [["bottom", 1, 1], ["snap", 1, 2]] });
  assert.equal(total(), 1);
  // rubbish is nobody's trouble
  for (const p of [null, [], [1, 2], Array(15).fill("x"), Array(15).fill(1e9), Array(15).fill(NaN)]) a.op({ op: "mv", n: 5, p });
  a.op({ op: "wave", n: 5, list: Array(5000).fill(["snap", 1, 1]) });
  assert.equal(total(), 1);
});

test("surfing: NPC surfers fill the line-up, score, and give a place up to someone late; the format is the host's", async () => {
  const env = setup();
  const a = await env.page(1), b = await env.page(0);
  a.op({ op: "new", spot: "lagoon", secs: 120, format: "jam", npcs: 7, level: "normal" });
  const { code } = a.last("seat");
  a.op({ op: "ready", ready: true });
  env.wait(GO + 70_000);
  let v = a.last("heat").heat;
  assert.equal(v.surfers.length, RULES.slots);
  assert.equal(new Set(v.surfers.map((s) => s.slot)).size, RULES.slots, "a place each");
  assert.ok(v.surfers.filter((s) => s.npc && s.total > 0).length >= 5, "NPCs have waves in");
  assert.equal(a.last("st").rows.length, 7);
  b.op({ op: "join", code });
  b.op({ op: "ready", ready: true });
  v = b.last("heat").heat;
  assert.equal(v.surfers.length, RULES.slots);
  assert.equal(v.surfers.filter((s) => s.npc).length, 6);
  assert.ok(v.surfers.find((s) => s.id === b.last("seat").seat).late);
  env.wait(120_000);
  const last = a.last("over").last;
  assert.ok(last.winner < 0, "an NPC takes it from two who never caught one");
  assert.ok(last.rows.every((r, k) => !k || last.rows[k - 1].total >= r.total));
});

test("surfing: start anyway, a locked party, a dropped page back in its seat, another game's code", async () => {
  const env = setup({ codeTaken: (c) => (c === "GOLFER" ? "golf" : false) });
  const a = await env.page(1), b = await env.page(0);
  a.op({ op: "join", code: "golfer" });
  assert.deepEqual(a.last("elsewhere"), { op: "elsewhere", code: "GOLFER", page: "golf" });
  a.op({ op: "new", spot: "pier", secs: 180 });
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
  env.wait(GO + 1000);
  b.ws.close(1006, "");
  env.wait(2000);
  assert.ok(a.last("heat").heat.surfers.find((x) => x.id === sb).away);
  const b2 = await env.page(0);
  b2.op({ op: "join", code, seat: sb, token });
  assert.ok(b2.last("seat").back);
  assert.equal(b2.last("heat").heat.seed, a.last("heat").heat.seed);
  b2.op({ op: "leave" });
  env.wait(300);
  assert.ok(a.last("heat").heat.surfers.find((x) => x.id === sb).left);
  a.op({ op: "leave" });
  assert.equal(env.sf.rooms.size, 0);
});

test("surfing: a restart in the middle of a heat takes it up again: the waves scored, the clock where it was", async () => {
  const env = setup();
  const a = await env.page(1);
  a.op({ op: "new", spot: "volcano", secs: 120, npcs: 3 });
  const { code, seat, token } = a.last("seat");
  a.op({ op: "ready", ready: true });
  env.wait(GO);
  surfer(env, a).go(40_000);
  const was = a.last("heat").heat, mine = was.surfers.find((x) => x.id === seat);
  assert.ok(mine.waves.length);
  env.sf.save();
  env.clock.advance(20_000);
  const env2 = setup({ st: env.st, clock: env.clock });
  env2.sf.load();
  assert.equal(env2.sf.rooms.size, 1);
  const a2 = await env2.page(1);
  a2.op({ op: "join", code, seat, token });
  env2.wait(5000);
  const v = a2.last("heat").heat;
  assert.deepEqual(v.surfers.find((x) => x.id === seat).waves, mine.waves);
  assert.equal(v.seed, was.seed);
  assert.ok(Math.abs(v.goAt - (was.goAt + 23_000)) < 1500, "no time lost: the clock stood still while the server was away");
  env2.wait(100_000);
  assert.ok(a2.last("over"), "and it finishes");
});

test("surfing: boards kept clean, and the shader rides the same wave table as the physics", () => {
  assert.deepEqual(cleanBoard({ kind: "door", colour: 99, stance: 3 }), { kind: "short", colour: 0, stance: 1 });
  assert.ok(HEATS.includes(180) && TRAIN.gap > 5);
  const water = readFileSync(new URL("../../public/js/surfing/water.js", import.meta.url), "utf8");
  assert.match(water, /WAVE_GLSL/);
  assert.match(water, /waveTable\(/);
});

test("surfing: when it won't connect, the lobby says whether it's the surf or this browser's network", () => {
  const knocks = [], said = [];
  class Socket {
    constructor(url) {
      knocks.push(this);
      this.url = url;
    }
    close() {}
  }
  const fresh = () => createReach({ url: "wss://x/api/rh/skiing", Socket, say: (w) => said.push(w) });
  let r = fresh();
  for (let i = 0; i < 3; i++) r.closed();
  assert.equal(knocks.length, 0, "a hiccup knocks on nothing");
  assert.equal(r.words, WAITING);
  r.closed();
  r.closed();
  assert.equal(knocks.length, 1, "once, however long it goes on");
  knocks[0].onopen();
  assert.equal(r.words, SURF_AWAY);
  r.opened();
  assert.equal(r.why, "", "it's back: nothing more to say");
  r = fresh();
  for (let i = 0; i < 4; i++) r.closed();
  knocks[1].onerror();
  knocks[1].onclose();
  assert.equal(r.words, NO_LINE);
  assert.deepEqual(said, [SURF_AWAY, "", NO_LINE]);
});
