// A Send Block's item and its power (public/js/meta/fun/cube-run.js, cube-powers.js): it stays on safe ground, only
// nitro catches it while it runs, a touch does once it's out of breath, and what other screens are told says the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RUN, createRunner, groundAround, openShare, reachAt } from "../../public/js/meta/fun/cube-run.js";
import { POWERS, POWER_S, bodyOf, clock, cubeKey, hear, pickPower, sayHas, sayOver, sayPop } from "../../public/js/meta/fun/cube-powers.js";
import { checkQuirk } from "../quirks.mjs";

const TAU = Math.PI * 2, DT = 1 / 60;
const items = JSON.parse(readFileSync(new URL("../../public/meta/world-items.json", import.meta.url), "utf8"));
const blocks = Object.values(items).flat().filter((x) => x?.kind === "sendBlock");
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Grounds: open, a wall on one side, a pond, a corridor, all but a corner closed. */
const GROUNDS = {
  open: () => 0,
  wall: (x) => (x > 2.2 ? null : 0),
  pond: (x, z) => (Math.hypot(x + 3, z - 1) < 1.6 ? null : 0),
  corridor: (x) => (Math.abs(x) > 2.1 ? null : 0),
  corner: (x, z) => (x > 0.6 && z > 0.6 ? 0 : Math.hypot(x, z) < 1 ? 0 : null),
  slope: (x) => x * 0.35,
};
const chase = (r, p, speed, nitro) => {
  const d = Math.hypot(r.s.x - p.x, r.s.z - p.z) || 1, k = Math.min(1, (speed * DT) / d);
  p.x += (r.s.x - p.x) * k;
  p.z += (r.s.z - p.z) * k;
  p.nitro = nitro;
};

test("send blocks: ten powers, each its own name, character, words and icon", () => {
  assert.equal(POWERS.length, 10);
  for (const k of ["id", "name", "who", "icon", "line"]) assert.equal(new Set(POWERS.map((p) => p[k])).size, 10, k);
  assert.equal(POWER_S, 300);
  for (const [i] of POWERS.entries()) {
    const b = bodyOf(i);
    assert.ok(b.feather > 0.3 && b.feather <= 1 && b.glide >= 0 && b.glide < 8 && (b.spring === 0 || b.spring === 1), POWERS[i].name);
  }
});

test("send blocks: every one hangs where the lightest jump reaches it, over a Sendling's head", async () => {
  assert.equal(blocks.length, 26);
  const { TUNE } = await import("../../public/js/meta/player.js");
  const hop = (TUNE.jump * TUNE.jump) / (2 * TUNE.gravity * TUNE.cutMul); // jump let go at once
  for (const b of blocks) {
    assert.ok(b.dy <= TUNE.height + hop - 0.05, `${b.id}: ${b.dy} m is past the lightest jump (${(TUNE.height + hop).toFixed(2)} m)`);
    assert.ok(b.dy >= TUNE.height + 0.4, `${b.id}: you can walk under it`);
  }
});

test("send blocks: a random power, never the one you just had", () => {
  const roll = dice(7), seen = new Array(10).fill(0);
  let last = -1;
  for (let n = 0; n < 5000; n++) {
    const i = pickPower(roll, last);
    assert.ok(Number.isInteger(i) && i >= 0 && i < 10 && i !== last);
    seen[(last = i)]++;
  }
  assert.ok(Math.min(...seen) > 400 && Math.max(...seen) < 600, `all ten come up alike: ${seen}`);
  assert.equal(pickPower(() => 0.9999999, -1), 9);
});

test("send blocks: an item never leaves safe ground, whoever chases it and wherever its block hangs", () => {
  for (const [name, probe] of Object.entries(GROUNDS)) {
    const G = groundAround(probe, 0, 0);
    assert.ok(openShare(G) > 0.03, `${name}: somewhere to run`);
    for (let seed = 1; seed <= 12; seed++) {
      const roll = dice(seed * 991), p = { x: roll() - 0.5, z: roll() - 0.5, up: 0, nitro: false };
      const r = createRunner(G, { top: 2.5, you: p, dir: seed % 2 ? 1 : -1 });
      for (let t = 0; t < 7 && r.s.phase !== "caught"; t += DT) {
        chase(r, p, 8.8, false);
        r.step(DT, p);
        if (r.s.jump) continue; // (in the air: it lands where it's safe)
        const a = Math.atan2(r.s.x, r.s.z), d = Math.hypot(r.s.x, r.s.z);
        assert.ok(d <= reachAt(G, a) + 0.05, `${name} ${seed}: ${d.toFixed(2)} m out, safe to ${reachAt(G, a).toFixed(2)}`);
        assert.ok(probe(r.s.x, r.s.z) !== null, `${name} ${seed}: on the ground`);
      }
      assert.equal(r.s.phase, "caught", `${name} ${seed}: a player who keeps after it always gets it`);
    }
  }
});

test("send blocks: nowhere to run (a block in a nook): it hops down and waits where it is", () => {
  const G = groundAround((x, z) => (Math.hypot(x, z) < 1 ? 0 : null), 0, 0), r = createRunner(G, { you: { x: 3, z: 0 } });
  for (let t = 0; t < 4; t += DT) r.step(DT, { x: 3, z: 0, up: 0, nitro: false });
  assert.equal(r.s.phase, "tired");
  assert.ok(Math.hypot(r.s.x, r.s.z) < 0.01 && r.s.h === 0);
});

test("send blocks: for three seconds only nitro catches it; then a touch does; left alone it goes home", () => {
  const G = groundAround(GROUNDS.open, 0, 0);
  for (let seed = 1; seed <= 40; seed++) {
    const roll = dice(seed * 77), start = () => ({ x: roll() * 2 - 1, z: roll() * 2 - 1, up: 0, nitro: false });
    // on foot, right behind it all the way
    let p = start(), r = createRunner(G, { you: p, dir: seed % 2 ? 1 : -1 }), t = 0;
    while (r.s.phase !== "caught" && t < 12) chase(r, p, 8.8, false), r.step(DT, p), (t += DT);
    assert.equal(r.s.phase, "caught");
    assert.ok(r.s.ran >= RUN.dodge, `${seed}: not before its three seconds are up (${r.s.ran.toFixed(2)})`);
    assert.ok(t < RUN.pop + RUN.dodge + 2.5, `${seed}: and soon after (${t.toFixed(1)} s)`);
    // with nitro
    p = start();
    r = createRunner(G, { you: p, dir: seed % 2 ? 1 : -1 });
    for (t = 0; r.s.phase !== "caught" && t < 12; t += DT) chase(r, p, 14, true), r.step(DT, p);
    assert.ok(r.s.ran < RUN.dodge, `${seed}: nitro catches it as it runs (${r.s.ran.toFixed(2)} s)`);
  }
  // never while it's still in the air out of its block, and not from a roof over it
  const r = createRunner(G, { you: { x: 0, z: 0 } });
  for (let t = 0; t < RUN.pop - 0.05; t += DT) assert.notEqual(r.step(DT, { x: r.s.x, z: r.s.z, up: 0, nitro: true }), "caught");
  for (let t = 0; t < 5; t += DT) r.step(DT, { x: r.s.x, z: r.s.z, up: 6, nitro: true });
  assert.equal(r.s.phase, "tired");
  let heard = null;
  for (let t = 0; t < RUN.stay + 1 && heard !== "gone"; t += DT) heard = r.step(DT, { x: 20, z: 20, up: 0, nitro: false });
  assert.equal(heard, "gone");
});

test("send blocks: it really runs round its block, and looks where it's going", () => {
  const G = groundAround(GROUNDS.open, 0, 0), r = createRunner(G, { you: { x: 0, z: 0 } });
  let turned = 0, last = null;
  for (let t = 0; t < RUN.pop + RUN.dodge - 0.1; t += DT) {
    r.step(DT, { x: 0, z: 0, up: 0, nitro: false });
    if (r.s.phase !== "run") continue;
    const a = Math.atan2(r.s.x, r.s.z);
    if (last !== null) turned += Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last)));
    last = a;
  }
  assert.ok(turned > TAU * 0.8, `most of a lap at least (${(turned / TAU).toFixed(2)})`);
});

test("send blocks: what other screens are told round-trips, and the server lets it through", () => {
  for (let i = 0; i < 10; i++) {
    assert.deepEqual(hear(sayPop(i)), { kind: "pop", i });
    for (const left of [300, 299, 151, 7, 0.4]) {
      const k = sayHas(i, left), h = hear(k);
      assert.ok(k >= 0 && k <= 1023 && h.kind === "has" && h.i === i && h.left >= left && h.left - left <= 5, `${i} ${left}`);
    }
  }
  assert.deepEqual(hear(sayOver()), { kind: "over" });
  for (const k of [-1, 10, 98, 100, 164, 740, 1023, 2.5, null, "7"]) assert.equal(hear(k), null, String(k));
  for (const b of blocks) {
    const m = { t: "quirk", q: cubeKey(b.id), k: sayHas(9, 300), at: [10, 10] };
    assert.deepEqual(checkQuirk(m, [10, 0, 10]).out, m, b.id);
    assert.ok(checkQuirk(m, [200, 0, 10]).drop, "not from across the island");
  }
  assert.equal(clock(300), "5:00");
  assert.equal(clock(61.9), "1:01");
  assert.equal(clock(-3), "0:00");
});
