// The Mega Beach Ball (public/js/meta/fun/quirk-kinds.js) on several screens at once: each rolls the ball from the
// server's last word by the same fixed steps, so wherever the frames fall (a fast screen, a slow one, one that paused,
// one that arrives later) the ball stops on the same spot; two kicks at once end the same way everywhere (the
// server's order); a guest's kick stays on the guest's own screen. The screens here share a made-up island (flat
// ground in a disc, one wall) and a stand-in for the server (quirks.mjs's keeper, its stamps and echoes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILDERS } from "../../public/js/meta/fun/quirk-kinds.js";
import { BALL, checkQuirk, createBallKeeper } from "../quirks.mjs";
import { WATER_Y } from "../../public/js/meta/waves.js";

let NOW = 1000; // performance.now() for every screen here (ms)
performance.now = () => NOW;

const Q = { id: "ball.town.0", kind: "ball", region: "town", n: 0, x: 0, z: 0, ry: 0 };
const ground = (x, z) => (Math.hypot(x, z) < 60 ? 0 : -Infinity);
/** One screen: the ball and the context the quirks core would give it. `out` collects what it sends. */
function screen({ guest = false, id = 1, land = ground } = {}) {
  const out = [];
  const acts = [];
  const ents = new Map(); // other players this screen can see: id → { root: { position, rotation } }
  let grab = () => false; // the interaction's onHold: E held
  const ctx = {
    player: { pos: { x: 500, y: 0, z: 500 }, vel: { y: 0 }, state: { speed: 0, frozen: false }, yaw: 0 },
    avatar: { gesture() {} },
    colliders: {
      // a wall along x = 25 (it bounces the ball back), the ground a disc
      push(probe, r) {
        if (probe.x > 25 - r) return (probe.x = 25 - r), true;
        return false;
      },
      ground: (x, z) => land(x, z),
    },
    fx: { warp() {}, sparks() {} },
    reduced: () => true,
    vol: () => 0,
    play() {},
    found() {},
    interact: (o) => (acts.push(o.onInteract), o.onHold && (grab = o.onHold)),
    send: (q, k, extra) => (guest ? false : (out.push({ t: "quirk", q: q.id, k, at: extra.p ? [extra.p[0], extra.p[2]] : [q.x, q.z], ...extra }), true)),
    ask: (q) => out.push({ t: "quirk", q: q.id, k: BALL.ask, at: [0, 0] }),
    link: { key: "", region: "town", id },
    entity: (pid) => ents.get(pid) ?? null,
  };
  const b = BUILDERS.ball(ctx, Q);
  b.root.visible = true;
  return { b, out, ctx, id, ents, kick: () => acts[0](), grab: () => grab() };
}
/** Runs a screen's frames for `secs`, `fps` a second (its own pace), from the shared clock's now. */
function run(s, secs, fps) {
  const end = NOW + secs * 1000;
  let t = NOW;
  while (t < end) {
    t += 1000 / fps;
    const was = NOW;
    NOW = t;
    s.b.update(1 / fps, 0, true);
    NOW = was;
  }
}
/** The server (quirks.mjs): checks a frame from a screen, stamps it, keeps it, and passes it to every screen. */
function server(screens, inst = {}) {
  const keep = createBallKeeper({ clock: () => 1_793_000_000_000 + NOW });
  return {
    keep,
    inst,
    deliver(from) {
      for (const m of from.out.splice(0)) {
        const c = checkQuirk(m, [m.at[0], 0, m.at[1]]);
        if (c.ball === "ask") {
          from.b.remote(keep.answer(inst, c.out.q, c.out.at));
          continue;
        }
        const f = keep.take(inst, { ...c.out, id: from.id }, c.of);
        if (f) for (const s of screens) (s === from ? s.b.echo : s.b.remote)(f);
      }
    },
  };
}
const at = (s) => s.b.state().p.map((v) => +v.toFixed(6));

test("ball: screens at different frame rates roll a kick the same way and stop on the same spot", () => {
  NOW = 1000;
  const a = screen({ id: 1 }), b = screen({ id: 2 }), c = screen({ id: 3 });
  const S = server([a, b, c]);
  a.ctx.player.yaw = Math.PI / 2; // kick it toward the wall (+x)
  a.kick();
  S.deliver(a);
  // three screens, three paces: 144 fps, 50 fps, and a stuttering 7 fps
  run(a, 12, 144);
  run(b, 12, 50);
  run(c, 12, 7);
  for (const s of [a, b, c]) assert.ok(s.b.state().asleep, `screen ${s.id} has it at rest`);
  assert.ok(at(a)[0] < 25 && Math.abs(at(a)[0]) > 2, "it rolled, and the wall sent it back");
  assert.deepEqual(at(b), at(a));
  assert.deepEqual(at(c), at(a));
  // the kicker's screen said where it stopped: that's the instance's last word now
  S.deliver(a);
  const last = S.keep.get(S.inst, Q.id);
  assert.equal(last.k, BALL.rest);
  assert.deepEqual(last.p.map((v) => +v.toFixed(2)), at(a).map((v) => +v.toFixed(2)));
});

test("ball: a screen that arrives mid-roll asks, rolls the ball on by its age, and stops it where the others do", () => {
  NOW = 50_000;
  const a = screen({ id: 1 }), late = screen({ id: 9 });
  const S = server([a]);
  a.ctx.player.yaw = 0.4;
  a.kick();
  S.deliver(a);
  run(a, 1.5, 60);
  // 1.5 s into the roll a new screen comes into the instance: its first look asks
  NOW += 1500;
  late.ctx.link.key = "4:9";
  late.b.update(1 / 60, 0, true);
  S.deliver(late);
  run(late, 15, 30);
  NOW += 15_000;
  run(a, 0.1, 60);
  assert.ok(late.b.state().asleep && a.b.state().asleep);
  assert.deepEqual(at(late), at(a));
  // the kicker's screen said where it stopped (the last word now), and one that arrives after its 150 s at rest away
  // from home finds it home again, as the others do
  S.deliver(a);
  assert.equal(S.keep.get(S.inst, Q.id).k, BALL.rest);
  assert.ok(Math.hypot(at(a)[0], at(a)[2]) > 6, "it rolled well away from home");
  const later = screen({ id: 10 });
  NOW += 160_000;
  later.ctx.link.key = "4:10";
  later.b.update(1 / 60, 0, true);
  S.deliver(later);
  later.b.update(1 / 60, 0, true);
  a.b.update(1 / 60, 0, true);
  assert.deepEqual(at(later), [0, 1, 0], "home after its 150 s away");
  assert.deepEqual(at(a), [0, 1, 0]);
});

test("ball: two kicks at once end the same on both screens (the server's order wins), and a guest's stays its own", () => {
  NOW = 400_000;
  const a = screen({ id: 1 }), b = screen({ id: 2 }), g = screen({ id: 3, guest: true });
  const S = server([a, b, g]);
  a.ctx.player.yaw = 0.3;
  b.ctx.player.yaw = 2.5;
  a.kick();
  b.kick();
  // the server takes a's first, then b's: each screen hears the other's while its own is still on the way
  S.deliver(a);
  S.deliver(b);
  for (const s of [a, b, g]) run(s, 14, 60);
  NOW += 14_000;
  assert.deepEqual(at(a), at(b));
  assert.deepEqual(at(g), at(a));
  assert.equal(S.keep.get(S.inst, Q.id).id, 2, "b's kick was the later one");
  S.deliver(a);
  S.deliver(b);
  assert.equal(S.keep.get(S.inst, Q.id).k, BALL.rest, "and b's screen, not a's, said where it stopped");
  assert.equal(S.keep.get(S.inst, Q.id).id, 2);
  // the guest kicks: only its own screen sees that (nobody sees a guest)
  g.ctx.player.yaw = 1;
  g.kick();
  assert.equal(g.out.length, 0);
  run(g, 14, 60);
  run(a, 14, 60);
  NOW += 14_000;
  assert.notDeepEqual(at(g), at(a));
  // the next shared kick puts the guest's screen right
  a.kick();
  S.deliver(a);
  for (const s of [a, g]) run(s, 14, 60);
  assert.deepEqual(at(g), at(a));
});

/** A player another screen can see, standing at (x, y, z) facing ry. */
function seen(x, y, z, ry = 0) {
  const position = { x, y, z, distanceTo: (o) => Math.hypot(o.x - position.x, o.y - position.y, o.z - position.z) };
  return { root: { position, rotation: { y: ry } } };
}
const AFLOAT = WATER_Y - 0.35 + 1; // a floating ball's centre (BALL_SINK under the rest level, radius 1)

test("ball: kicked off the island it floats on the sea, and comes to rest at the same spot on every screen", () => {
  NOW = 900_000;
  const small = (x, z) => (Math.hypot(x, z) < 8 ? 0 : -Infinity);
  const a = screen({ id: 1, land: small }), b = screen({ id: 2, land: small });
  const S = server([a, b]);
  a.ctx.player.yaw = 0;
  a.kick();
  S.deliver(a);
  run(a, 20, 60);
  run(b, 20, 30);
  NOW += 20_000;
  for (const s of [a, b]) {
    assert.ok(s.b.state().asleep, "it came to rest");
    assert.ok(Math.hypot(at(s)[0], at(s)[2]) > 8, "off the island");
    assert.ok(Math.abs(s.b.state().p[1] - AFLOAT) < 1e-9, `afloat (y ${s.b.state().p[1]})`);
  }
  assert.deepEqual(at(a), at(b));
  S.deliver(a);
  assert.equal(S.keep.get(S.inst, Q.id).k, BALL.rest, "the kicker's screen said where it floats");
});

test("ball: E held picks it up (every screen draws it over the holder), held again puts it down, a tap throws it the same way everywhere", () => {
  NOW = 1_000_000;
  const a = screen({ id: 1 }), b = screen({ id: 2 }), c = screen({ id: 3 });
  const S = server([a, b, c]);
  a.ctx.player.pos = { x: 0, y: 0, z: 2 };
  a.ctx.player.yaw = Math.PI;
  b.ents.set(1, seen(0, 0, 2, Math.PI)); // b sees a; c doesn't
  assert.equal(b.grab(), false, "out of reach: nothing");
  assert.equal(a.grab(), true);
  assert.equal(a.b.state().holder, "me");
  assert.equal(a.out.at(-1).k, BALL.hold);
  S.deliver(a);
  assert.equal(S.keep.get(S.inst, Q.id).k, BALL.hold, "kept as the last word");
  for (const s of [a, b, c]) run(s, 0.5, 60);
  NOW += 500;
  assert.ok(a.b.state().p[1] > 2.5, "over a's head");
  assert.deepEqual(at(b), at(a), "b draws it over a's head too");
  assert.equal(b.b.state().holder, 1);
  assert.equal(b.grab(), false, "nobody takes it from a's hands");
  // c can't see a: it drops the ball from where the hold frame said, onto the ground there
  run(c, 5, 60);
  assert.equal(c.b.state().asleep, true);
  assert.deepEqual([at(c)[0], at(c)[2]], [at(a)[0], at(a)[2]].map((v) => +v.toFixed(2)));
  assert.equal(at(c)[1], 1);
  // a walks off with it: the hold is said again (where c drops it from), and b's draw follows a
  a.ctx.player.pos = { x: 4, y: 0, z: 6 };
  b.ents.set(1, seen(4, 0, 6, Math.PI));
  for (const s of [a, b]) run(s, 1.2, 60);
  NOW += 1200;
  S.deliver(a);
  assert.equal(S.keep.get(S.inst, Q.id).p[0], at(a)[0], "the hold was said again from the new spot");
  assert.deepEqual(at(b), at(a));
  // E held again puts it down in front of a
  a.grab();
  assert.equal(a.b.state().holder, null);
  assert.equal(a.out.at(-1).k, BALL.kick);
  S.deliver(a);
  for (const s of [a, b, c]) run(s, 10, 60);
  NOW += 10_000;
  assert.deepEqual(at(b), at(a));
  assert.deepEqual(at(c), at(a));
  // picked up again and thrown with E: a long throw, the same spot on every screen
  a.ctx.player.pos = { x: at(a)[0], y: 0, z: at(a)[2] + 2 };
  b.ents.set(1, seen(a.ctx.player.pos.x, 0, a.ctx.player.pos.z, Math.PI));
  const from = at(a);
  assert.equal(a.grab(), true);
  S.deliver(a);
  for (const s of [a, b, c]) run(s, 0.3, 60);
  NOW += 300;
  a.kick();
  assert.equal(a.b.state().holder, null);
  // (sent once the ball's frames may go again: half a second after the hold, the throw as it is by then)
  run(a, 0.6, 60);
  NOW += 600;
  assert.equal(a.out.at(-1).k, BALL.kick);
  S.deliver(a);
  for (const s of [a, b, c]) run(s, 14, 60);
  NOW += 14_000;
  assert.ok(Math.hypot(at(a)[0] - from[0], at(a)[2] - from[2]) > 10, "a throw goes a long way");
  assert.deepEqual(at(b), at(a));
  assert.deepEqual(at(c), at(a));
});
