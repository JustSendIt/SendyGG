// A sport page never sends more than one input a server tick (30 a second), however fast the buttons are mashed and
// after a stall, and never loses a press, a let-go or a let-go's hold time: the server reads 40 inputs a second per
// player (meta/sports.mjs) and cuts a socket off at a flood (meta/frames.mjs). Runs the page's own sendInput on a
// hand-wound clock.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../../public/js/sports/main.js", import.meta.url), "utf8");
const start = src.indexOf("let sent = null, sentAt = 0");
const end = src.indexOf("\n}\n", src.indexOf("function sendInput()", start)) + 3;
const code = src.slice(start, end);

function rig() {
  let t = 1000, seq = 0;
  const timers = new Map(), out = [];
  const ctx = {
    performance: { now: () => t },
    setTimeout: (fn, ms) => (timers.set(++seq, { at: t + ms, fn }), seq),
    clearTimeout: (id) => timers.delete(id),
    S: { room: { phase: "live" } },
    hands: null, // (nobody plays by hand here: sports/hands.js)
    plate: null, // (nor baseball: sports/baseball.js)
    ws: { bufferedAmount: 0 },
    net: { get backed() { return ctx.ws.bufferedAmount > 4096; } }, // (engine/rejoin.js keepAlive: the page's socket, backed up)
    state: { x: 0, z: 0, k: 0, ha: null },
    input() {
      const i = { x: ctx.state.x, z: ctx.state.z, k: ctx.state.k };
      if (ctx.state.ha != null) (i.ha = ctx.state.ha), (ctx.state.ha = null); // (the page's input() gives a hold time once)
      return i;
    },
    send: (m) => out.push({ at: t, ...m }),
  };
  vm.createContext(ctx);
  vm.runInContext(`${code}\nthis.sendInput = sendInput;`, ctx);
  const run = (to) => {
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > to) break;
      timers.delete(next[0]);
      t = next[1].at;
      next[1].fn();
    }
    t = to;
  };
  return { ctx, out, run, now: () => t };
}

test("sports input: mashing a button with the stick moving stays under 30 a second, and the last state always goes", () => {
  const { ctx, out, run, now } = rig();
  const t0 = now();
  // a frame every 16 ms (the page's loop) and a press or let-go every 12 ms, for two seconds
  let frame = t0, press = t0, n = 0;
  while (now() < t0 + 2000) {
    const next = Math.min(frame + 16, press + 12);
    run(next);
    if (next === press + 12) {
      press = next;
      ctx.state.k ^= 1;
      ctx.state.x = Math.round(Math.sin(n++) * 100) / 100;
      ctx.sendInput();
    } else {
      frame = next;
      ctx.sendInput();
    }
  }
  run(now() + 400);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].at - out[i - 1].at >= 34, `two inputs ${out[i].at - out[i - 1].at} ms apart`);
  // any one second holds at most 30
  for (const a of out) assert.ok(out.filter((b) => b.at >= a.at && b.at < a.at + 1000).length <= 30);
  assert.equal(out.at(-1).k, ctx.state.k, "the buttons as they are now reached the server");
});

test("sports input: a let-go's hold time inside the gap is sent at the gap's end, never lost", () => {
  const { ctx, out, run, now } = rig();
  ctx.state.k = 1;
  ctx.sendInput();
  run(now() + 10);
  ctx.state.k = 0;
  ctx.state.ha = 0.82;
  ctx.sendInput(); // (10 ms after the press: waits)
  assert.equal(out.length, 1);
  run(now() + 5);
  ctx.sendInput(); // (a frame inside the gap: the hold time still rides)
  run(now() + 40);
  assert.equal(out.length, 2);
  assert.equal(out[1].ha, 0.82);
  assert.equal(out[1].k, 0);
  assert.ok(out[1].at - out[0].at >= 34);
});

test("sports input: a backed-up socket holds inputs instead of piling them up; the newest goes when it drains", () => {
  const { ctx, out, run, now } = rig();
  ctx.sendInput();
  ctx.ws.bufferedAmount = 50_000;
  for (let i = 0; i < 200; i++) {
    run(now() + 16);
    ctx.state.x = (i % 10) / 10;
    ctx.sendInput();
  }
  assert.equal(out.length, 1, "nothing queued behind a stalled link");
  ctx.ws.bufferedAmount = 0;
  run(now() + 250);
  assert.equal(out.length, 2);
  assert.equal(out[1].x, ctx.state.x);
});

test("sports input: no path sends an input around the gap", () => {
  assert.doesNotMatch(code, /now_/, "no press bypass of the gap");
  assert.match(code, /const INPUT_GAP_MS = (3[4-9]|[4-9]\d)/);
  assert.equal((src.match(/send\(\{ op: "in"/g) ?? []).length, 1, "one place sends an input");
});
