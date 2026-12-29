// Nobody is left behind in VR (public/js/vr/idle.js): asked after five minutes of nobody, out of it with the headset off
// or asleep, and the page rests meanwhile. By a pretend clock on the wall, over session.js's own steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { runInNewContext } from "node:vm";
import { ASK, AWAY, IDLE, STUCK, createIdle } from "../../public/js/vr/idle.js";
import { FEELS } from "../../public/js/vr/feel.js";
import { vrLine } from "../../gate/vr-report.mjs";

const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
const at = (x = 0, y = 1.6, z = 0, yaw = 0) => ({ p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)) });
const held = (o = {}) => ({ on: true, trigger: 0, grip: 0, a: false, b: false, menu: false, click: false, x: 0, y: 0, ...at(0.2, 1), ...o });
/** A visit by its own clock: go(s, what) runs s seconds of it, 10 pictures each, and answers what every second's look said. */
function visit() {
  let t = 1e12;
  const g = createIdle({ now: () => t });
  return {
    g,
    pass: (s) => (t += s * 1000),
    go(s, { head = () => at(), left = () => held(), right = () => held(), hidden = false } = {}) {
      const said = [];
      for (let i = 1; i <= s * 10; i++) {
        t += 100;
        if (!hidden) g.frame(head(i / 10), left(i / 10), right(i / 10));
        if (i % 10 === 0) said.push(g.check(hidden));
      }
      return said;
    },
  };
}
const kinds = (said) => said.filter((w, i) => w !== said[i - 1]);

test("vr idle: nobody there for five minutes: asked, and out of VR half a minute later", () => {
  assert.deepEqual([IDLE, ASK], [300, 30], "the owner's own numbers");
  const v = visit(), said = v.go(340);
  assert.deepEqual(kinds(said), ["", "ask", "idle"]);
  assert.equal(said.indexOf("ask"), 299), assert.equal(said.indexOf("idle") - said.indexOf("ask"), 30);
  const w = visit();
  w.go(300), assert.equal(w.g.left, 30), w.go(10), assert.equal(w.g.left, 20);
});

test("vr idle: whoever presses, moves a hand or looks around is there; what only lies there isn't", () => {
  const never = (how, s = 900) => assert.deepEqual(kinds(visit().go(s, how)), [""]);
  never({ right: (t) => held({ trigger: t % 200 < 1 ? 1 : 0 }) });
  never({ left: (t) => held({ x: t % 100 < 2 ? 0.9 : 0 }) });
  never({ right: (t) => held(at(t % 120 < 0.5 ? 0.5 : 0.2, 1)) });
  never({ head: (t) => at(0, 1.6, 0, t % 250 < 0.6 ? 0.4 : 0) });
  never({ left: () => null, right: (t) => ({ src: {}, on: false, trigger: 0, grip: t % 90 < 1 ? 1 : 0, x: 0, y: 0 }) }); // (held out of the headset's sight)
  // a trigger it lies on, a stick that leans a little, a headset on a table that slowly thinks it's elsewhere: nobody
  const ends = (how) => assert.deepEqual(kinds(visit().go(400, how)).slice(0, 3), ["", "ask", "idle"]);
  ends({ right: () => held({ trigger: 1 }) });
  ends({ left: () => held({ x: 0.3, y: -0.2 }) });
  ends({ head: (t) => at(t * 0.004, 1, 0, t * 0.002), left: () => null, right: () => null });
  ends({ head: () => null, left: () => null, right: () => null });
});

test("vr idle: asked, any button is a yes once it's let go (the game never has that press too); with empty hands a look around is", () => {
  const v = visit();
  v.go(305), assert.ok(v.g.asking);
  v.go(5, { right: (t) => held(at(t % 1, 1)), head: (t) => at(0, 1.6, 0, t) });
  assert.ok(v.g.asking, "waving at it is no answer while you hold something to press");
  v.go(1, { right: () => held({ a: true }) }), assert.ok(v.g.asking, "still down");
  v.go(1), assert.equal(v.g.asking, false);
  assert.deepEqual(kinds(v.go(299)), [""]), assert.equal(v.go(2).at(-1), "ask", "and five minutes on, asked again");
  v.g.here(), assert.deepEqual(kinds(v.go(100)), [""], "the card's own button, by a mouse");
  const w = visit(), none = { left: () => null, right: () => null };
  w.go(305, none), assert.ok(w.g.asking), w.go(2, { ...none, head: (t) => at(0, 1.6, 0, t) }), w.go(1, none), assert.equal(w.g.asking, false);
});

test("vr idle: off your head it's over in two minutes, before it's asleep; asleep sooner, the moment it wakes", () => {
  const v = visit();
  v.go(60), assert.deepEqual(kinds(v.go(119, { hidden: true })), [""]), assert.equal(v.go(2, { hidden: true }).at(-1), "away");
  // put down for a minute and on again: you were there, whatever the time before
  const w = visit();
  w.go(290), w.go(60, { hidden: true }), assert.deepEqual(kinds(w.go(200)), [""], "putting it on is somebody"), assert.ok(!w.g.asking);
  // it slept: not one second was counted. By the wall's clock it's long over, for the first that looks (a picture, a timer, a word from the headset)
  for (const [s, says] of [[5.5 * 3600, "away"], [AWAY + 1, "away"], [40, ""]]) {
    const z = visit();
    z.go(20), z.go(2, { hidden: true }), z.pass(s);
    assert.equal(z.g.check(true), says, `${s} s asleep`), s > 60 && assert.equal(z.g.slept, Math.round(s));
  }
  // one that never said it was off your head
  const x = visit();
  x.go(20), x.pass(9000), assert.equal(x.g.check(false), "away");
  assert.equal(visit().g.slept, 0);
});

test("vr idle: over the next page too: who did nothing on the last one has done nothing for as long", () => {
  let t = 1e12;
  const g = createIdle({ now: () => t, from: t - 250e3 });
  for (let i = 0; i < 49; i++) (t += 1000), g.frame(at(), null, null), assert.equal(g.check(), "");
  (t += 1000), assert.equal(g.check(), "ask");
  assert.equal(g.used, 1e12 - 250e3);
});

test("vr idle: the headset off your head, the page rests as behind another tab; a picture asked for is somebody looking", () => {
  const src = read("js/vr/session.js"), part = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf("\n}\n", src.indexOf(`function ${name}(`)) + 2);
  const did = [], timers = [], says = { v: "" };
  const S = { off: false, why: "", drawn: 9, session: { visibilityState: "visible", end: () => new Promise(() => did.push("end")) }, left: { src: {} }, right: {}, idle: { asking: false, left: 30, check: (off) => (did.push(off ? "off?" : "on?"), says.v) }, asks: { show: (n, bare) => did.push(`card ${n} ${bare}`), close() {} }, feel: { play: (name, side) => (assert.ok(FEELS[name]), did.push(`${name} ${side}`)) }, report: { at: (w) => did.push(`at ${w}`) } };
  const box = { S, Promise, Boolean, SFX: { play: (n) => did.push(`sound ${n}`) }, stop: () => (did.push("stop"), (box.S = null)), setTimeout: (fn, ms) => timers.push([fn, ms]), Event: class { constructor(type) { this.type = type; } }, document: { dispatchEvent: (e) => did.push(e.type) } };
  const { empty, worn, leave } = runInNewContext(`${part("empty")}\n${part("worn")}\n${part("leave")}\n({ empty, worn, leave })`, box), take = () => did.splice(0).join(", ");
  assert.equal(empty(S), false), assert.equal(take(), "on?");
  worn(S, false), worn(S, false), assert.equal(S.off, true), assert.equal(take(), "visibilitychange", "said once"), empty(S), assert.equal(take(), "off?");
  worn(S, true), assert.deepEqual([S.off, take()], [false, "visibilitychange"]);
  says.v = "ask", assert.equal(empty(S), false), assert.equal(take(), "on?, card 30 false, at asked, sound toast, news left, news right");
  S.idle.asking = true, empty(S), assert.equal(take(), "on?, card 30 false", "felt and heard once");
  says.v = "idle", assert.equal(empty(S), true), assert.equal(take(), "on?, at idle, end"), assert.equal(S.why, "idle");
  assert.equal(empty(S), true), assert.equal(take(), "", "nothing's drawn any more");
  // a headset that never says it's over: the page has itself back all the same
  assert.equal(timers[0][1], 3000), timers[0][0](), assert.equal(take(), "stop");
  leave(), assert.equal(take(), "");
  // (looked at before a thing of the page's own wakes, and the page is told by what the headset says)
  assert.match(src, /session\.addEventListener\("visibilitychange", \(\) => \{\n[^\n]*\n {4}if \(S === s && !empty\(s\)\) worn\(s, session\.visibilityState !== "hidden" \|\| !s\.drawn\);/);
  assert.match(src, /own\(document, "hidden", \{ get: \(\) => Boolean\(S\?\.off\) \}\);\n {2}own\(document, "visibilityState", \{ get: \(\) => \(S\?\.off \? "hidden" : "visible"\) \}\);/);
  assert.ok(STUCK >= 5 && STUCK <= 10);
});

test("vr idle: the site's log says how long it slept, and what ended it", () => {
  const line = vrLine({ part: "end", page: "arenas", device: "Quest 3", s: 682, slept: 19800, at: { surface: 12, away: 681000 } });
  assert.match(line, /; 682 s; asleep 19800 s; .*away 681000/);
  assert.doesNotMatch(vrLine({ part: "end", page: "golf", device: "Quest 3", s: 12, slept: 0 }), /asleep/);
});

test("vr idle: the card asks in few words, with one button, and says what else does", () => {
  const src = read("js/vr/asks.js"), css = read("css/vr.css");
  for (const t of ["Still playing?", "Yes, keep playing", "Any button works", "Or just look around", "Back into VR"]) assert.ok(src.includes(t), t);
  assert.match(src, /role: "dialog"/, "it hangs before you like every other card (pieces.js STAYS)");
  for (const c of [...src.matchAll(/(?:div|b|button)\.(v[rs]-[a-z]+)/g)].map((m) => m[1])) assert.ok(css.includes(`.${c}`), c);
});
