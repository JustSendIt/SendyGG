// VR (public/js/vr/): every action of every game has a way in on two VR controllers or on the Actions card, whichever
// headset they came with; a hint names the button that really does it; and the pure parts under it (the frame queue, the
// arms' gestures, the turn, your choices, the page's painter).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { runInNewContext } from "node:vm";
import { MODES, resolve } from "../../public/js/meta/bindings.js";
import { createArms, createSqueeze, createTap } from "../../public/js/vr/arms.js";
import { TONE, around, createDrawer, finished, fit, isFit, pieces, prepare, toneOf, woken } from "../../public/js/vr/draw.js";
import { SEE, keepPixels, lightChip, standalone } from "../../public/js/vr/see.js";
import { handheld } from "../../public/js/vr/boot.js";
import { frames, installFrames } from "../../public/js/vr/frames.js";
import { LAYOUTS, MODE_LAYOUT, PAGE_LAYOUT, createTurn, emptyPad, layoutOf, padOf, pressed, raw } from "../../public/js/vr/map.js";
import { fresh, shadows, split, spoken, stops, sum, turned } from "../../public/js/vr/paint.js";
import { CHOICES, DEFAULTS, clean } from "../../public/js/vr/prefs.js";
import { createReport, device } from "../../public/js/vr/report.js";
import { createQuiet } from "../../public/js/vr/quiet.js";
import { createView, lowered } from "../../public/js/vr/view.js";
import { PAGE_KEYS, actions, keyWay, named, namesFor, opens, phrase, rowsOf, sayRows, wayIn } from "../../public/js/vr/words.js";

const PUBLIC = new URL("../../public/", import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, PUBLIC), "utf8");
const btn = (value = 0) => ({ value, pressed: value > 0.05, touched: value > 0 });
/** A controller as a headset reports it. */
const quest = ({ stick = [0, 0], trigger = 0, grip = 0, click = 0, a = 0, b = 0, rest = 0 } = {}) => ({ gamepad: { axes: [0, 0, ...stick], buttons: [btn(trigger), btn(grip), btn(), btn(click), btn(a), btn(b), btn(rest)] } });
const hand = (o) => raw(quest(o), false, {});
const down = (pad) => pad.buttons.flatMap((b, i) => (b.pressed ? [i] : []));

test("vr: every mode and every game's page has a layout, and every layout says what its buttons do", () => {
  for (const m of MODES) assert.ok(LAYOUTS[MODE_LAYOUT[m.id]], `${m.id} has no layout`);
  for (const [page, name] of Object.entries(PAGE_LAYOUT)) assert.ok(LAYOUTS[name], `${page}: no layout ${name}`);
  const pages = read("js/sports/main.js").match(/const SPORT = /) ? ["tennis", "basketball", "soccer", "bowling", "volleyball", "baseball", "football", "hockey"] : [];
  for (const p of [...pages, "golf", "racing", "skiing", "surfing", "climbing"]) assert.ok(PAGE_LAYOUT[p], `/${p} plays in VR by no layout`);
  for (const [name, L] of Object.entries(LAYOUTS)) {
    assert.ok(Object.keys(L.say).length >= 2, `${name} says too little`);
    for (const [k, v] of Object.entries(L.say)) {
      if (["LS", "RS", "grips"].includes(k) || name === "menu" || L.arms === "club") continue;
      assert.ok(L[k] != null, `${name} says ${k} does "${v}", and it does nothing`);
    }
  }
});

test("vr: everything a keyboard or a gamepad does in every mode is on the controllers or the Actions card", () => {
  for (const m of MODES) {
    const L = LAYOUTS[MODE_LAYOUT[m.id]], rows = resolve(m.id), card = new Map(actions(rows, L).map((a) => [a.does, a])), lost = [];
    const by = new Map();
    for (const r of rows) by.set(r.does, [...(by.get(r.does) ?? []), r.input]);
    for (const [does, inputs] of by) {
      if (inputs.some((k) => /^(Key[WASD]|Arrow)/.test(k))) continue; // (your walking stick)
      if (inputs.every((k) => /^(Touch|Mouse):/.test(k))) continue; // (a button on the screen: you point at it and press)
      if (/^(close what's open|the Menu$|show the controls|camera:|zoom$|record a clip|lock on)/.test(does)) continue; // (the card's own top row, B, your head)
      if (does === "your objective" && (L === LAYOUTS.realm || L === LAYOUTS.build)) continue; // (the Kingdom Realm's is often another land away: its own Go button takes you, never a tap of Y)
      if (inputs.join() === "Pad:Back") continue; // (a gamepad's aura where the key does it with something else: the card has the key)
      const way = inputs.map((k) => wayIn(k, L)).find(Boolean);
      if (!way && !card.get(does)?.key) lost.push(`${does} [${inputs.join(", ")}]`);
    }
    assert.deepEqual(lost, [], `${m.id}: no way in from VR`);
  }
});

test("vr: a game page's own keys are the ones it listens to", () => {
  for (const [page, rows] of Object.entries(PAGE_KEYS)) {
    const src = fs.readdirSync(new URL(`js/${page}/`, PUBLIC)).filter((f) => f.endsWith(".js")).map((f) => read(`js/${page}/${f}`)).join("\n");
    for (const [inputs] of rows) for (const k of inputs) if (/^(Key|Space|Shift)/.test(k) && !/^Key[WS]$/.test(k)) assert.ok(src.includes(k.replace(/[×·].*/, "")), `/${page} has no ${k}`);
  }
});

test("vr: the controllers of every headset read the same", () => {
  assert.deepEqual([hand({ stick: [0.5, -1], a: 1 }).x, hand({ stick: [0.5, -1] }).y, hand({ a: 1 }).a, hand({ b: 1 }).b, hand({ click: 1 }).click], [0.5, -1, true, true, true]);
  assert.equal(hand({ rest: 1 }).menu, false, "a thumb rest is no menu button");
  // a Vive wand: a touchpad at axes 0 and 1, pressed low, high and in the middle
  const wand = (x, y) => raw({ gamepad: { axes: [x, y], buttons: [btn(), btn(), btn(1), btn()] } }, false, {});
  assert.deepEqual([wand(0, 0.8).a, wand(0, -0.8).b, wand(0, 0).click], [true, true, true]);
  // bare hands: a pinch is the trigger, and there's nothing else
  const pinch = raw({ hand: {} }, true, {});
  assert.deepEqual([pinch.trigger, pinch.grip, pinch.a, pinch.hand], [1, 0, false, true]);
  assert.equal(raw(null, false, {}).on, false);
});

test("vr: two controllers on the pad", () => {
  const pad = emptyPad(), none = hand();
  padOf(pad, LAYOUTS.guns, hand({ trigger: 1 }), hand({ trigger: 1, stick: [0, -1] }));
  assert.deepEqual([down(pad), pad.axes[1]], [[6, 7], -1], "shoot, aim and walk at once");
  padOf(pad, LAYOUTS.guns, hand({ stick: [0, -1] }), none);
  assert.deepEqual(down(pad), [], "the right stick only ever looks round");
  const clicked = hand({ stick: [0, 0] }), walks = hand({ stick: [0, -1] });
  clicked.click = walks.click = true;
  padOf(pad, LAYOUTS.guns, clicked, walks);
  assert.deepEqual(down(pad), [14, 15], "the sticks pressed in heal and shield you");
  padOf(pad, LAYOUTS.guns, hand({ stick: [1, 0] }), none);
  assert.deepEqual(down(pad), [], "and to a side only turns you");
  padOf(pad, LAYOUTS.board, hand({ trigger: 1 }), none);
  assert.deepEqual([down(pad), pad.axes[1]], [[], -1], "a ride's gas is the stick pushed up");
  // the trigger of a hand that points at a button is that button's; its other buttons and the other hand go on
  const aimed = hand({ trigger: 1, a: 1 });
  aimed.ui = true;
  padOf(pad, LAYOUTS.foot, aimed, hand({ stick: [0, -1] }));
  assert.deepEqual([down(pad), pad.axes[1]], [[0], -1]);
  // in a menu nothing at all reaches the game
  padOf(pad, LAYOUTS.menu, hand({ trigger: 1, a: 1, b: 1, grip: 1, click: 1 }), hand({ trigger: 1, a: 1, b: 1, grip: 1, click: 1 }));
  assert.deepEqual(down(pad), []);
  // a trigger held lightly never flutters
  assert.deepEqual([pressed(0.45, false), pressed(0.45, true), pressed(0.3, true), pressed(0.6, false)], [false, true, false, true]);
});

test("vr: hints name the button that does it, for either hand", () => {
  const way = (k, mode, o = {}) => keyWay(k, rowsOf(mode), LAYOUTS[MODE_LAYOUT[mode]], { mode, ...o });
  assert.equal(way("E", "foot"), "Right trigger");
  assert.equal(way("E", "foot", { hand: "left" }), "Left trigger");
  assert.equal(way("E", "ride"), "X");
  assert.equal(way("E", "ride", { hand: "left" }), "A");
  assert.equal(way("Space", "foot"), "A");
  assert.equal(way("R", "royale"), "Right grip");
  assert.equal(way("Q", "car"), "B", "a car's item, a key with no pad button, has one here");
  assert.equal(way("W", "skate"), "Right trigger");
  assert.equal(way("WASD", "foot"), "Left stick");
  assert.equal(way("WASD", "climb"), "Both grips");
  assert.equal(way("Nonsense", "foot"), null);
  assert.equal(keyWay("W", rowsOf(null, "racing"), LAYOUTS.race, {}), "Right trigger");
  assert.deepEqual(sayRows(LAYOUTS.bowl, "left")[0], ["Left trigger", LAYOUTS.bowl.say.RT]);
});

/** Every table of keys there is: the world's modes, and each game's own page. */
const TABLES = [...MODES.map((m) => [m.id, rowsOf(m.id), LAYOUTS[MODE_LAYOUT[m.id]], m.id]), ...Object.entries(PAGE_LAYOUT).map(([p, l]) => [`/${p}`, rowsOf(null, p), LAYOUTS[l], p])];

test("vr: every key whose action is on a controller is named by it, in every mode and on every page, for either hand", () => {
  const nice = (c) => (c === "ShiftLeft" ? "Shift" : c.replace(/^Key|^Digit/, ""));
  let n = 0;
  for (const [name, rows, L, mode] of TABLES)
    for (const hand of ["right", "left"])
      for (const code of new Set(rows.map((r) => r.input.split(/(?=×|·)/)[0]).filter((c) => /^(Key[A-Z]|Digit\d|Space|ShiftLeft|Enter|Tab)$/.test(c)))) {
        const does = rows.filter((r) => r.input === code || r.input === `${code}·hold`).map((r) => r.does), ways = rows.filter((r) => does.includes(r.does)).map((r) => wayIn(r.input, L, hand)).filter(Boolean);
        n++;
        if (ways.length) assert.ok(keyWay(nice(code), rows, L, { mode, hand }), `${name}: ${code} is on ${ways[0]}, and a hint would still say ${nice(code)}`);
      }
  assert.ok(n > 1500, `${n} tried`);
  const way = (k, page, hand = "right") => keyWay(k, rowsOf(null, page), LAYOUTS[PAGE_LAYOUT[page]], { mode: page, hand });
  assert.equal(way("Space", "bowling"), "Right trigger", "bowling's Space is only ever held");
  assert.equal(way("E", "surfing"), "X");
  assert.deepEqual([way("Q", "soccer"), way("Q", "soccer", "left"), way("Enter", "soccer"), way("Enter", "soccer", "left")], ["X", "A", "Y", "B"]);
  assert.equal(way("Enter", "hockey"), "Y");
  assert.equal(way("Scroll", "soccer"), "Left stick pressed");
  // (what a hint shows is a key's own name, put into words once: a name put in again would be read as a key)
  assert.doesNotMatch(read("js/sports/main.js"), /h\("kbd", \{\}, (glyphs|keyed)\(/);
  assert.match(read("js/sports/main.js"), /const g = GLYPH\[S\.input\]; \/\/ \(in VR/);
});

test("vr: a message that spells a key in a sentence names your controllers' button instead", () => {
  const say = (mode, hand = "right") => (k) => keyWay(k, rowsOf(mode), LAYOUTS[MODE_LAYOUT[mode]], { mode, hand });
  const is = (mode, text, want, hand) => assert.equal(phrase(text, say(mode, hand)), want);
  is("foot", "💥 Crashed! E gets back on", "💥 Crashed! Right trigger gets back on");
  is("foot", "💥 Crashed! E gets back on", "💥 Crashed! Left trigger gets back on", "left");
  is("ride", "🚵 W pedal · S brake · A/D lean · Space hop · E steps off · F at a lift: up with it", "🚵 Right trigger pedal · Left trigger brake · Left stick lean · A hop · X steps off · Left grip at a lift: up with it");
  is("ride", "🏁 W throttle (Shift pins it: a wheelie) · Z/X roll · W W (or ⚡) nitro · hold C to grab", "🏁 Right trigger throttle · Right grip nitro · hold B to grab");
  is("surf", "🌊 It's got you: Space to pop up!", "🌊 It's got you: A to pop up!");
  is("fly", "🚀 Rocket mode: Space up · S or ↓ dives · double-tap Space to land", "🚀 Rocket mode: A up · Left stick dives · double-tap A to land");
  is("foot", "walk out onto the prow and press E to BASE jump", "walk out onto the prow and press your right trigger to BASE jump");
  is("climb", "W A S D climb · Space leap · E let go", "Both grips climb · Right trigger leap · X let go");
  is("swim", "🔦 It's dark down here: press L for your dive light", "🔦 It's dark down here: press the ☰ on your wrist for your dive light");
  // words that only look like keys stay: a name, a letter in one, the start of a sentence
  for (const t of ["Keep climbing: the air thins. Space, its stars and the Send Moon are up there.", "Send X Games", "A pod of dolphins swims up", "I double-checked.", "@E sent you 5 $SEND", "Welcome to space!"]) is("foot", t, t);
  for (const [name, L] of Object.entries(LAYOUTS)) for (const hand of ["right", "left"]) assert.equal(opens(name, hand), L.say.Y && ["board", "climb"].includes(name) ? "☰" : `☰ or hold ${namesFor(hand).Y}`);
  assert.equal(opens("foot", "left"), "☰ or hold B");
});

test("vr: the Actions card puts what you're doing first, and names it short", () => {
  const list = actions(rowsOf("skate"), LAYOUTS.board), world = new Set(resolve("world").map((r) => r.does));
  const at = list.findIndex((a) => world.has(a.does));
  assert.ok(at > 5 && list.slice(at).every((a) => world.has(a.does)), "what's the same everywhere comes last");
  assert.ok(!list.some((a) => a.key === "Tab" || a.key === "Escape" || a.key === "KeyV"), "the Menu and Close are the card's own");
  assert.deepEqual(named("the prompt: go in, talk, use"), ["The prompt", "go in, talk, use"]);
  assert.deepEqual(named("jump"), ["Jump", ""]);
});

test("vr: your arms: a swing hits once, a pull climbs, a pulled swing is the club's path", () => {
  const A = createArms(), dt = 1 / 72, off = { on: false }, at = (x, y, z, o = {}) => ({ on: true, p: [x, y, z], trigger: 0, grip: 0, ui: false, ...o });
  let hits = 0, was = false;
  for (let i = 0; i < 40; i++) {
    const r = A.update(dt, [at(0, 1.2, -0.3 - i * 0.055), off], "swing", { hit: 7 });
    if (r.hit === 7 && !was) hits++;
    was = r.hit === 7;
  }
  assert.equal(hits, 1, "one swing, one hit");
  A.reset();
  for (let i = 0; i < 60; i++) assert.equal(A.update(dt, [at(0.2 + i * 0.004, 1.2, -0.3), off], "swing", { hit: 7 }).hit, null, "a hand that only moves is no swing");
  A.reset();
  let up = 0;
  for (let i = 0; i < 40; i++) up = A.update(dt, [at(0.2, 1.7 - i * 0.008, -0.4, { grip: 1 }), off], "pull").y;
  assert.ok(up < -0.8, `a grip pulled down is the stick pushed up: ${up}`);
  A.reset();
  A.update(dt, [at(0.2, 1, -0.3, { trigger: 1 }), off], "club", { line: 0 });
  assert.ok(A.update(dt, [at(0.2, 1, 0.1, { trigger: 1 }), off], "club", { line: 0 }).ry > 0.9, "drawn back");
  assert.ok(A.update(dt, [at(0.2, 1, -0.7, { trigger: 1 }), off], "club", { line: 0 }).ry < -0.9, "and through");
});

test("vr: the turn is one step a flick, or smooth", () => {
  const T = createTurn(), one = T(1, 0, 0.014, false);
  assert.ok(Math.abs(one + Math.PI / 6) < 1e-9, "right turns you right");
  assert.equal(T(1, 0, 0.014, false), 0, "held, it doesn't spin");
  T(0, 0, 0.014, false);
  assert.ok(T(-1, 0, 0.014, false) > 0);
});

test("vr: held, the right stick turns you smoothly all the way around, as fast as you push it", () => {
  const dt = 1 / 72, hold = (T, x, y, s) => Array.from({ length: Math.round(s / dt) }, () => T(x, y, dt, true)), sum = (l) => l.reduce((a, b) => a + b, 0);
  const T = createTurn(), on = hold(T, 1, 0, 3), off = hold(T, 0, 0, 0.5);
  assert.ok(-sum(on) > Math.PI * 2, `once around in 3 s: ${sum(on)}`);
  assert.ok(on.every((v) => v < 0 && v > -0.05), "no step you'd see");
  for (let i = 1; i < on.length; i++) assert.ok(Math.abs(on[i] - on[i - 1]) < 0.009, "it eases in");
  assert.ok(Math.abs(sum(off)) < 0.16 && off.at(-1) === 0, "let go, it stops at once, softly");
  assert.ok(sum(hold(createTurn(), -1, 0, 1)) > 2, "and the other way");
  const slow = -sum(hold(createTurn(), 0.4, 0, 1));
  assert.ok(slow > 0.2 && slow < 0.8, `a little push looks round slowly: ${slow}`);
  assert.equal(sum(hold(createTurn(), 0.1, 0, 1)), 0, "a stick at rest never drifts");
  assert.ok(Math.abs(sum(hold(createTurn(), 0.7, 0.72, 1)) - sum(hold(createTurn(), 0.7, 0, 1))) < 1e-9, "a thumb that slants goes on turning");
  assert.equal(sum(hold(createTurn(), 0.2, 0.95, 1)), 0, "a push up that slants a little only looks up");
});

const wrapped = (a) => Math.atan2(Math.sin(a), Math.cos(a));
test("vr: the right stick looks anywhere: all the way round, all the way over, level again, and your head alone never tilts the room", (t) => {
  const was = { ...SEE }, cam = new THREE.PerspectiveCamera();
  t.after(() => Object.assign(SEE, was));
  Object.assign(SEE, { engine: { camera: cam }, world: null, page: { me: () => ({ x: 5, y: 1.4, z: -3, yaw: 0 }) } });
  const V = createView(), dt = 1 / 72, head = { p: new THREE.Vector3(0.1, 1.5, -0.05), yaw: 0.2, pitch: 0.1 }, q = new THREE.Quaternion(), at = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q);
  const step = (by = 0, tip = 0) => { if (by || tip) V.turn(by, tip, head); V.after(dt, head, true, () => {}); q.copy(V.rig.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(head.pitch, head.yaw, 0, "YXZ"))); };
  const eye = () => head.p.clone().applyMatrix4(V.rig.matrixWorld), n = 252, r = (Math.PI * 2) / n;
  step();
  const from = V.look(head), stood = eye();
  // over: up, past straight up, upside down, under, and back
  let top = 0, under = 0, last = at(0, 0, -1);
  for (let i = 0; i < n; i++) {
    step(0, r);
    const l = V.look(head), f = at(0, 0, -1);
    (top = Math.max(top, l.pitch)), (under = Math.min(under, l.pitch));
    assert.ok(Math.abs(f.angleTo(last) - r) < 1e-3, "the same pace all the way, no jump at the top");
    assert.ok(Math.abs(at(1, 0, 0).y) < 1e-3, "and never a lean");
    assert.ok(eye().distanceTo(stood) < 0.2, "about your own head");
    last = f;
  }
  assert.ok(top > 1.54 && under < -1.54, `${top} ${under}`);
  assert.ok(Math.abs(wrapped(V.look(head).yaw - from.yaw)) < 1e-3 && Math.abs(V.look(head).pitch - from.pitch) < 1e-3, "once over is where you were");
  // round, looking up half way: a full circle, as high as it began, level
  for (let i = 0; i < 40; i++) step(0, 0.015);
  const high = V.look(head).pitch;
  let went = 0, y = V.look(head).yaw;
  for (let i = 0; i < 300; i++) step(-0.03, 0), (went += wrapped(V.look(head).yaw - y)), (y = V.look(head).yaw), assert.ok(Math.abs(at(1, 0, 0).y) < 1e-3);
  assert.ok(went < -Math.PI * 2 && Math.abs(V.look(head).pitch - high) < 0.02, `${went} ${high}`);
  // upside down, right is still to your right
  for (let i = 0; i < 140; i++) step(0, 0.015);
  assert.ok(at(0, 1, 0).y < -0.2, "upside down");
  const right = at(1, 0, 0);
  step(-0.03, 0);
  assert.ok(at(0, 0, -1).dot(right) > 0.02);
  // your head alone: the room stands still, whichever way it's turned
  const room = V.rig.quaternion.clone();
  for (let i = 0; i < 90; i++) (head.yaw += 0.01), (head.pitch -= 0.005), step();
  assert.ok(room.angleTo(V.rig.quaternion) < 1e-6);
  // (and the lean that left is out again soon after the stick is used)
  for (let i = 0; i < 60; i++) step(0, 0.02);
  for (let i = 0; i < 100; i++) step(-0.03, 0);
  assert.ok(Math.abs(at(1, 0, 0).y) < 0.03, `${at(1, 0, 0).y}`);
  V.recenter(), step();
  assert.ok(Math.abs(at(1, 0, 0).y) < 1e-6 && at(0, 1, 0).y > 0.9, "Recenter: level and upright");
});

test("vr: turning is smooth from the start, also for who had VR's old settings kept", () => {
  assert.equal(DEFAULTS.turn, "smooth");
  assert.equal(clean({ kept: 1, turn: "snap", view: "behind" }).turn, "smooth", "steps were the default then, never a choice");
  assert.equal(clean({ kept: 1, turn: "snap", view: "behind" }).view, "behind");
  assert.equal(clean({ kept: 2, turn: "snap" }).turn, "snap", "steps chosen since stay");
});

test("vr: one frame queue, run by the browser or by the headset", (t) => {
  const native = new Map();
  let id = 0;
  const win = { requestAnimationFrame: (fn) => (native.set(++id, fn), id), cancelAnimationFrame: (i) => native.delete(i) };
  const own = performance.now;
  let now = 0;
  performance.now = () => now;
  t.after(() => (performance.now = own));
  const go = (t) => { now = Math.max(now, t); const l = [...native.entries()]; native.clear(); for (const [, fn] of l) fn(t); };
  const run = (t) => { now = Math.max(now, t); frames.run(t); };
  assert.equal(installFrames(win), true);
  assert.equal(installFrames(win), false, "once");
  const ran = [];
  win.requestAnimationFrame((t) => ran.push(["a", t]));
  go(1);
  assert.deepEqual(ran, [["a", 1]]);
  const loop = (t) => (ran.push(["loop", t]), win.requestAnimationFrame(loop));
  win.requestAnimationFrame(loop);
  const gone = win.requestAnimationFrame(() => ran.push(["never"]));
  win.cancelAnimationFrame(gone);
  frames.start();
  assert.equal(native.size, 1, "the browser runs nothing of the page while the headset has the clock (one of ours sees whether it still draws)");
  run(2);
  run(3);
  for (let i = 0; i < 20; i++) go(1.5), run(3.5);
  assert.equal(frames.quiet, false, "a browser that draws both");
  for (let i = 0; i < 20; i++) run(3.5);
  assert.equal(frames.quiet, true, "one that draws only the headset");
  go(3.6);
  assert.equal(frames.quiet, false);
  frames.stop();
  assert.equal(native.size, 2, "and the loop goes on in the browser after");
  go(4);
  assert.deepEqual(ran.slice(1), [["loop", 2], ["loop", 3], ...Array(40).fill(["loop", 3.5]), ["loop", 4]]);
  // the two clocks needn't agree (Safari counts a headset's frames from the session's start, the page from its own): a game's
  // time is the page's own in VR and after it, never goes back, and a first frame that ran late (500 ms) is made up for
  for (const zero of [100000, 700000]) {
    ran.length = 0;
    frames.start();
    for (const [stamp, late] of [[20, 500], [525, 1], [536, 1]]) (now = zero + stamp + late), frames.run(stamp);
    frames.stop();
    go(zero + 550);
    assert.deepEqual(ran.map(([, t]) => t - zero), [520, 526, 537, 550]);
  }
  // a browser that gives a headset's frames the page's own time: nothing is shifted
  ran.length = 0;
  frames.start(), run(800000), run(800011), frames.stop(), go(800020);
  assert.deepEqual(ran.map(([, t]) => t), [800000, 800011, 800020]);
  // a browser whose own frame clock stood still during the visit (5 s behind now): the games go straight on
  ran.length = 0;
  frames.start(), run(800100), frames.stop();
  now = 805100, go(800110);
  now = 805116, go(800126);
  assert.deepEqual(ran.map(([, t]) => t), [800100, 805100, 805116]);
});

test("vr: your choices: whatever was stored, a whole valid set", () => {
  assert.deepEqual(clean(null), DEFAULTS);
  assert.deepEqual(clean({ turn: "snap", hand: "middle", junk: 1 }), { ...DEFAULTS, turn: "snap" });
  for (const c of Object.values(CHOICES)) assert.ok(c.values.length >= 2 && c.label && c.tip);
});

test("vr: the behind view never looks steeply down, and both eyes fit one frustum", () => {
  const flat = lowered({ x: 0, y: 5, z: 10 }, { x: 0, y: -0.1, z: -1 }, 0);
  assert.deepEqual([flat.x, flat.y, flat.z], [0, 5, 10], "a level camera stays");
  const high = lowered({ x: 0, y: 30, z: 10 }, { x: 0, y: -0.9, z: -0.436 }, 0);
  assert.ok(high.y < 15 && high.y > 1.4, `${high.y}`);
  const eye = (l, r) => { const m = new Float32Array(16); (m[0] = 2 / (l + r)), (m[8] = (r - l) / (l + r)), (m[5] = 1), (m[9] = 0); return m; };
  const F = around([eye(1.2, 0.9), eye(0.9, 1.2)]);
  assert.ok(Math.abs(F.l - 1.2) < 1e-6 && Math.abs(F.r - 1.2) < 1e-6);
});

test("vr: a shader drawn straight to the headset ends in the screen's own color, once", () => {
  const src = "varying vec2 v;\nvoid main() { if (v.x > 0.) { gl_FragColor = vec4(1.); } }";
  const out = finished(src);
  assert.match(out, /tonemapping_fragment[\s\S]*colorspace_fragment>\n}$/);
  assert.equal(finished(out), out);
  assert.equal(finished("precision highp float;"), "precision highp float;");
});

test("vr: the page's painter reads CSS as the browser does", () => {
  assert.deepEqual(split("rgba(1, 2, 3, 0.5) 0 1px, red"), ["rgba(1, 2, 3, 0.5) 0 1px", "red"]);
  assert.deepEqual(stops(["red", "blue", "lime"], 100), [["red", 0], ["blue", 0.5], ["lime", 1]]);
  assert.deepEqual(stops(["red 25px", "blue 80%"], 100), [["red", 0.25], ["blue", 0.8]]);
  assert.equal(shadows("none").length, 0);
  assert.equal(shadows("rgba(0, 0, 0, 0.5) 0px 8px 28px 0px, rgb(1, 2, 3) 0px 0px 0px 2px inset").length, 2);
});

test("vr: the site lets its own pages use a headset, and nobody else's", () => {
  assert.match(fs.readFileSync(new URL("../../gate/http.mjs", import.meta.url), "utf8"), /xr-spatial-tracking=\(self\)/);
});

test("vr: a headset is given its picture before its first frame: a real one sends none until it has one", async () => {
  // the pretend headset keeps that rule, so a playtest stays as dark as a real one would
  const waiting = [], win = { requestAnimationFrame: (fn) => waiting.push(fn), cancelAnimationFrame() {}, setTimeout, setInterval }, frame = () => waiting.splice(0).forEach((fn) => fn(0));
  class Navigator {}
  class Gl {
    constructor() {
      return new Proxy(this, { get: (o, k) => (k in o || typeof k === "symbol" ? o[k] : /^[A-Z_0-9]+$/.test(k) ? 1 : () => null) });
    }
  }
  const box = { window: win, Navigator, WebGL2RenderingContext: Gl, sessionStorage: { getItem: () => null }, performance, setTimeout, Event, EventTarget, DOMException, Object, Map, WeakSet, Float32Array };
  runInNewContext(fs.readFileSync(new URL("../../tools/vr-headset.js", import.meta.url), "utf8"), box);
  const session = await new Navigator().xr.requestSession("immersive-vr");
  let ran = 0;
  session.requestAnimationFrame(() => ran++);
  frame(), frame();
  assert.equal(ran, 0);
  assert.throws(() => new win.XRWebGLLayer(session, new Gl()), /XR compatible/);
  // the drawer hands it over with no frame at all
  const was = globalThis.XRWebGLLayer;
  const asked = [];
  globalThis.XRWebGLLayer = class {
    framebufferWidth = 8;
    framebufferHeight = 8;
    lit = () => false;
    constructor(...a) {
      asked.push(a);
    }
  };
  try {
    const gl = new Gl(), drawer = createDrawer(session);
    await gl.makeXRCompatible();
    const E = { renderer: { getContext: () => gl, domElement: new EventTarget() }, camera: { far: 2400 } };
    drawer.use(E); // (its shaders needn't be in: a plain color is a picture)
    frame();
    assert.equal(ran, 1);
    assert.ok(drawer.ready());
    assert.equal(session.renderState.depthFar, 2400);
    // another place drawn by the same 3D: the same surface goes on; and one that showed nothing gets a smaller, plainer one
    const layer = drawer.layer, F = { renderer: E.renderer, camera: { far: 100 }, madeReady: true };
    drawer.use(F);
    assert.equal(drawer.layer, layer);
    assert.equal(asked.length, 1);
    assert.ok(drawer.prepared(F, () => {}), "a room made ahead is ready at once");
    drawer.again();
    frame();
    assert.ok(drawer.layer !== layer && drawer.ready() && !asked[1][2].antialias && asked[1][2].framebufferScaleFactor < asked[0][2].framebufferScaleFactor);
    // its graphics chip lets go of it: it's made ready again, never drawn with what's gone
    E.renderer.domElement.dispatchEvent(new Event("webglcontextlost"));
    assert.ok(!drawer.ready() && drawer.engine === null);
    drawer.stop();
  } finally {
    globalThis.XRWebGLLayer = was;
  }
  // and the session has it before anything is waited for, and asks for its first frame at the very end of the same call
  const src = read("js/vr/session.js"), begin = src.slice(src.indexOf("export async function begin"), src.indexOf("\n}\n", src.indexOf("export async function begin")));
  assert.match(begin, /\n {2}try \{\n {4}s\.drawer\.use\(L\);\n {2}\} catch/);
  assert.ok(!/await/.test(begin.slice(0, begin.indexOf("s.drawer.use(L)"))), "nothing is waited for before the headset has its surface");
  assert.match(begin, /\n {2}ask\(S\);\n {2}watch\(S\);/);
  assert.match(src, /const SPACES = \["local-floor", "local", "viewer"\]/);
});

test("vr: a headset that hands over the same frame object every time goes on and on", async () => {
  // (a real Quest stopped after one picture: the second frame looked like the first. The pretend one does the same now)
  const waiting = [], win = { requestAnimationFrame: (fn) => waiting.push(fn), cancelAnimationFrame() {}, setTimeout, setInterval };
  class Navigator {}
  class Gl {
    constructor() {
      return new Proxy(this, { get: (o, k) => (k in o || typeof k === "symbol" ? o[k] : /^[A-Z_0-9]+$/.test(k) ? 1 : () => null) });
    }
  }
  const box = { window: win, Navigator, WebGL2RenderingContext: Gl, sessionStorage: { getItem: () => null }, performance, setTimeout, Event, EventTarget, DOMException, Object, Map, WeakSet, Float32Array, document: { getAnimations: () => [] } };
  runInNewContext(fs.readFileSync(new URL("../../tools/vr-headset.js", import.meta.url), "utf8"), box);
  const session = await new Navigator().xr.requestSession("immersive-vr"), gl = new Gl(), seen = [];
  await gl.makeXRCompatible();
  session.updateRenderState({ baseLayer: new win.XRWebGLLayer(session, gl) });
  // as session.js asks: from inside the frame, and once more from outside (its watchdog)
  const src = read("js/vr/session.js"), ask = runInNewContext(`(tick) => ${src.match(/const ask = (.*);\n/)[1]}`)((t, f) => (seen.push(f), ask(s)));
  const s = { session };
  ask(s), ask(s);
  for (let i = 0; i < 6; i++) waiting.splice(0).forEach((fn) => fn(0));
  assert.ok(seen.length >= 5, `${seen.length} frames`);
  assert.ok(seen.every((f) => f === seen[0]), "one object all along");
  await session.end();
});

test("vr: a picture that stands still is asked for again, all visit long; a dark one is tried again, then VR ends", () => {
  const src = read("js/vr/session.js"), from = src.indexOf("const DARK = "), code = src.slice(from, src.indexOf("\n}\n", from) + 2);
  const visit = (each, over = {}) => {
    const did = [], s = { n: 0, drawn: 0, session: { visibilityState: "visible" }, drawer: { again: () => did.push("again") }, report: { at() {}, oops: (where) => did.push(where) }, ...over };
    let tick, on = true;
    const box = { S: s, ask: () => did.push("ask"), dark: () => did.push("dark"), setInterval: (fn) => ((tick = fn), 1), clearInterval: () => (on = false) };
    runInNewContext(`${code}\nwatch(S)`, box);
    for (let i = 1; i <= 9; i++) each(s, i), on && tick();
    (box.S = null), tick();
    assert.equal(on, false, "and it's over with the visit");
    return did.join(" ");
  };
  assert.equal(visit((s) => ((s.n += 72), (s.drawn += 72))), "", "frames coming: nothing to do");
  assert.equal(visit((s, i) => i < 3 && ((s.n += 1), (s.drawn += 1))), "still ask still ask still ask", "stopped after the second: asked again every 2 s");
  assert.equal(visit((s, i) => i < 3 && ((s.n += 1), (s.drawn += 1)), { session: { visibilityState: "hidden" } }), "", "off your head");
  assert.equal(visit(() => {}), "again ask dark");
});

test("vr: nobody starts in the dark: the place stands still while the headset settles, and no blink lies over it", (t) => {
  const was = { ...SEE }, cam = new THREE.PerspectiveCamera();
  t.after(() => Object.assign(SEE, was));
  Object.assign(SEE, { engine: { camera: cam }, world: null, page: { me: () => ({ x: 5, y: 1.4, z: -3, yaw: 0.4 }) } });
  const src = read("js/vr/session.js"), V = createView(), dt = 1 / 72, head = { p: new THREE.Vector3(), yaw: 0, pitch: 0 }, S = { age: 0, view: V }, eye = () => head.p.clone().applyMatrix4(V.rig.matrixWorld);
  const settle = runInNewContext(`${src.match(/const SETTLE = [^\n]*\n/)[0]}(S, view, head, blink) => {\n${src.match(/ {2}if \(S\.age < SETTLE\) [\s\S]*?view\.recenter\(\);\n {2}else if [^\n]*\n/)[0]}\n  return ${src.match(/S\.age < SETTLE \? calm : S\.visor\.blink/)[0].replace("S.visor.blink", "blink")};\n}`);
  let dark = 0, moved = 0;
  for (let i = 0; i < 72; i++) {
    // (its first words: on the floor. Then where your head is, never quite still)
    if (i === 6) head.p.set(0.3, 1.6, 0.1), (head.yaw = 1);
    (head.p.x += 0.0004), (head.yaw += 0.0005), (S.age += dt);
    const at = V.rig.position.clone();
    V.after(dt, head, true, settle(S, V, head, () => dark++));
    if (i > 7) moved = Math.max(moved, at.distanceTo(V.rig.position));
    assert.ok(eye().distanceTo(new THREE.Vector3(5, 1.4, -3)) < 0.16, `${i}`);
  }
  assert.equal(dark, 0);
  assert.ok(moved < 0.01, `the place stood still: ${moved}`);
  // moved a good deal while it settled: put right once, in one blink, once it's done
  (S.age = 0), (S.settled = false), (dark = 0), V.recenter();
  for (let i = 0; i < 90; i++) (head.yaw += i < 45 ? 0.0045 : 0), (S.age += dt), V.after(dt, head, true, settle(S, V, head, () => dark++));
  assert.equal(dark, 1);
  assert.ok(Math.abs(wrapped(V.look(head).yaw - 0.4)) < 1e-6, "ahead is where you look");
  assert.match(src, /S\.visor\.update\(S\.gap,/);
});

test("vr: going fast is no jump: a launch pad or a car never turns the view dark, however slow the headset draws", (t) => {
  const was = { ...SEE }, cam = new THREE.PerspectiveCamera(), at = { x: 0, y: 1.4, z: 0, yaw: 0, goes: true };
  t.after(() => Object.assign(SEE, was));
  Object.assign(SEE, { engine: { camera: cam }, world: null, page: { me: () => at } });
  assert.match(read("js/engine/loop.js"), /Math\.min\(0\.1, \(t - last\) \/ 1000\)/, "the world's longest step: view.js goes by it");
  for (const fps of [90, 72, 36, 30, 24, 18, 12, 6]) {
    // (the pads' 115 m/s, the fastest car's 120; VR's own step is never more than 0.05 s, the world's never more than 0.1)
    const V = createView(), dt = Math.min(0.05, 1 / fps), head = { p: new THREE.Vector3(0, 1.6, 0), yaw: 0, pitch: 0 };
    let dark = 0;
    const step = (by) => ((at.y += by), V.after(dt, head, true, () => dark++));
    step(0), step(0), (dark = 0);
    for (let i = 0; i < 60; i++) step(120 * Math.min(0.1, 1 / fps));
    assert.equal(dark, 0, `${fps} pictures a second`);
    step(20);
    assert.equal(dark, 1, "put somewhere else: one blink");
  }
});

test("vr: a controller that joins with its trigger pulled has its own hand's trigger, and lets go of it", () => {
  const src = read("js/vr/session.js"), S = { left: { side: "left", src: null, held: false }, right: { side: "right", src: null, held: false } }, VP = { hand: "right" };
  const press = runInNewContext(`(S, VP) => {${src.match(/function press\(e, down\) \{[\s\S]*?\n\}/)[0]} return press; }`)(S, VP);
  const R = { handedness: "right" }, L = { handedness: "left" }, look = { handedness: "none" };
  S.right.src = R;
  press({ inputSource: L }, true); // (no frame has seen it yet)
  assert.deepEqual([S.left.held, S.right.held, S.left.src === L], [true, false, true], "and the next frame finds it there, still pulled");
  press({ inputSource: L }, false);
  assert.deepEqual([S.left.held, S.right.held], [false, false]);
  // a pinch that comes as a source of its own beside a hand that's listed (a Vision Pro's): by its side
  press({ inputSource: { handedness: "left" } }, true);
  assert.deepEqual([S.left.held, S.right.held, S.left.src === L], [true, false, true]);
  press({ inputSource: { handedness: "left" } }, false);
  // one with no side: your main hand's
  press({ inputSource: look }, true);
  assert.deepEqual([S.left.held, S.right.held], [false, true]);
  press({ inputSource: look }, false);
  assert.deepEqual([S.left.held, S.right.held], [false, false]);
  assert.match(src, /if \(h\.src !== src\) \(h\.src = src\), \(h\.held = false\)/, "a hand with another source is another hand's");
});

test("vr: Enter VR can be pressed once VR's code is in: a headset taken before that is dark until it is", () => {
  const boot = read("js/vr/boot.js"), card = read("js/vr/card.js");
  assert.match(boot, /btn\.disabled = starting \|\| vr\.loading;/);
  assert.match(boot, /return !mod && !tried;/);
  assert.match(boot, /\.then\(\(\) => \(\(tried = true\), draw\(\), say\(\)\)\);/, "in, or didn't load: then a press asks for it again");
  assert.match(card, /go\.disabled = !vr\.on && \(vr\.starting \|\| !vr\.here \|\| vr\.loading\);/);
});

test("vr: a new build never throws you out of VR: the page takes it as you leave", async () => {
  const code = read("js/engine/update.js").replace(/^import .*$/gm, "").replace(/^export /gm, ""), heard = {}, SEE = { on: true };
  let reloads = 0, playing = false, asked = 0;
  const box = { SEE, NET: { build: "a" }, isPlaying: () => playing, fetch: async () => (asked++, { ok: true, json: async () => ({ build: "b" }) }), document: { hidden: true, addEventListener() {} }, window: {}, location: { reload: () => reloads++ }, setInterval: () => 1, addEventListener: (k, fn) => (heard[k] = fn) };
  const check = runInNewContext(`${code}\nwatchBuild();\ncheckBuild`, box);
  await check();
  assert.deepEqual([reloads, asked], [0, 0], "in VR: not even asked");
  (SEE.on = false), (playing = true), await heard["vr:off"]();
  assert.equal(reloads, 0, "still in a game");
  (playing = false), await heard["vr:off"]();
  assert.equal(reloads, 1, "out of VR: onto the new one");
  // VR put on while the server was being asked, and the notice's own count
  (SEE.on = false), (box.fetch = async () => ((SEE.on = true), { ok: true, json: async () => ({ build: "b" }) }));
  await check();
  assert.equal(reloads, 1);
  assert.match(code, /if \(typing\(\) \|\| busy\(\)\) return;/);
});

test("vr: whatever goes wrong in a frame, the headset still gets a picture, and never stays dark", () => {
  const src = read("js/vr/session.js"), tick = src.slice(src.indexOf("function tick("), src.indexOf("\n}\n", src.indexOf("function tick(")));
  assert.match(tick, /^function tick\(t, frame\) \{\n {2}const s = S;\n {2}if \(!s\) return;\n {2}ask\(s\);\n/, "the next frame is asked for before anything else, whatever the frame looks like");
  assert.equal(src.match(/requestAnimationFrame\(tick\)/g).length, 1, "and only ever by ask(), which takes back the last one: one picture a frame");
  assert.match(src, /drawer\.light\(\)/);
  assert.match(src, /drawer\.again\(\)/);
});

test("vr: a place is waited for as long as its shaders keep coming, so the headset's picture never stands still for one", async () => {
  // a chip that makes one shader at a time, each a while; whatever is asked of one that isn't in stops the whole page
  const real = performance.now, run = async (each, easy = false) => {
    let now = 1000, forced = 0;
    performance.now = () => now;
    const mats = Array.from({ length: 60 }, () => new THREE.MeshBasicMaterial()), objects = mats.map((material) => ({ isMesh: true, type: "Mesh", material, geometry: { attributes: {} } })), line = new Map();
    let free = now;
    const properties = { get: (k) => ({ currentProgram: { isReady: () => now >= line.get(k), getUniforms: () => (now < line.get(k) ? forced++ : 0) } }) };
    const renderer = { properties, domElement: new EventTarget(), getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {}, compile: (some) => {
      const out = new Set();
      some.traverse((o) => (out.add(o.material), line.set(o.material, (free = Math.max(free, now) + each))));
      return out;
    } }, gl = { makeXRCompatible: async () => {} };
    const clock = setInterval(() => ((now += 100), woken()), 0);
    try {
      await prepare({ renderer, camera: { far: 100 }, scene: { traverse: (fn) => objects.forEach(fn) } }, () => false, { easy });
    } finally {
      clearInterval(clock);
      performance.now = real;
    }
    return { forced, s: (now - 1000) / 1000 };
  };
  const quick = await run(50), slow = await run(700), dead = await run(Infinity);
  assert.equal(quick.forced, 0);
  assert.equal(slow.forced, 0, "42 s of shaders: none of them is forced");
  assert.ok(slow.s >= 42 && slow.s < 60, `${slow.s} s`);
  assert.ok(dead.forced > 0 && dead.s >= 20 && dead.s < 30, `a chip that brings nothing isn't waited for for ever: ${dead.s} s`);
});

test("vr: while the headset shows the waiting room, the page's own place draws nothing on the side", () => {
  assert.equal(SEE.room, false);
  const src = read("js/vr/session.js");
  assert.match(src, /let now = E && D\.prepared\(E, dark\) \? E : null;\n {2}SEE\.room = !now;/);
  assert.match(src.slice(src.indexOf("\nfunction stop()")), /SEE\.on = SEE\.room = headset\.on = false;/);
  // the sea's mirror and the field the grass is pushed in: drawn from the first picture you see on
  const sea = read("js/meta/ocean.js"), flora = read("js/meta/flora.js");
  assert.match(sea, /if \(!SEE\.room && \(envT <= 0/);
  assert.match(sea, /\n {2}if \(!SEE\.room\) captureSky\(\);/);
  assert.match(flora, /if \(push && !SEE\.room && idleFor < 3\)/);
  assert.match(flora, /push\.warm\(\);/);
});

test("vr: a Quest's browser keeps the page's picture between its steps, or the glow would fall on black", () => {
  const drop = () => "dropped", page = () => {
    const gl = { invalidateFramebuffer: drop };
    return keepPixels({ getContext: () => gl }).getContext().invalidateFramebuffer;
  };
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Mozilla/5.0 (X11; Linux x86_64; Quest 3S) OculusBrowser/38.0 Chrome/138.0" } });
    assert.notEqual(page(), drop);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/138.0" } });
    assert.equal(page(), drop);
  } finally {
    if (was) Object.defineProperty(globalThis, "navigator", was);
    else delete globalThis.navigator;
  }
  // every page whose picture is drawn in steps does it
  const drawn = [];
  for (const dir of ["js", "realm"]) for (const f of fs.readdirSync(new URL(dir, PUBLIC), { recursive: true })) if (f.endsWith(".js") && /new EffectComposer\(/.test(read(`${dir}/${f}`))) drawn.push(`${dir}/${f}`);
  assert.ok(drawn.length >= 4);
  for (const f of drawn) assert.match(read(f), /keepPixels\(new THREE\.WebGLRenderer\(/, `${f} draws in steps and drops its picture on a Quest`);
});

test("vr: a canvas on the page is copied right after the page drew it, and only what it covers is drawn again", () => {
  const o = { x: 0, y: 0, w: 10, h: 10, base: 77, art: { c: null, n: 0 } }, one = fresh(o);
  o.art.n++;
  assert.notEqual(fresh(o), one);
  assert.equal(fresh(o), fresh({ ...o, art: { n: 1 } }));
  const wall = { x: 50, y: 50, w: 10, h: 10, sig: 5 }, was = sum([{ ...o, sig: one }, wall], 40, 40, 30, 30);
  assert.equal(sum([{ ...o, sig: fresh(o) }, wall], 40, 40, 30, 30), was, "another part of the page stays as it was");
  assert.notEqual(sum([{ ...o, sig: fresh(o) }], 0, 0, 20, 20), sum([{ ...o, sig: one }], 0, 0, 20, 20));
  // (one drawn in 3D holds its picture only until its frame ends: taken there)
  assert.match(read("js/vr/session.js"), /frames\.run\(t\);\n\s*S\.screen\.grab\(/);
});

test("vr: Ask Sendy and Support are there on a menu and as you walk, never where a trigger plays", () => {
  const css = read("css/vr.css");
  assert.match(css, /\.in-vr\.vr-busy \.sg-root \{ display: none; \}/);
  assert.match(read("js/vr/session.js"), /root\.toggle\("vr-busy", name !== "menu" && name !== "foot"\)/);
});

test("vr: how a visit went is told in a few short notes, and never who", () => {
  let t = 0;
  const sent = [], R = createReport({ send: (o) => sent.push(JSON.parse(JSON.stringify(o))), now: () => t }), err = console.error;
  console.error = () => {};
  try {
    t = 40;
    R.surface("", "Adreno 740", { framebufferWidth: 3360, framebufferHeight: 1760 });
    R.at("surface"), R.at("surface");
    for (let i = 0; i < 1200; i++) (t += 14), R.frame(0.014, false);
    for (let i = 0; i < 9; i++) R.oops("dark", new Error("nothing drawn"));
    R.end(), R.end();
  } finally {
    console.error = err;
  }
  assert.ok(sent.length <= 6);
  assert.deepEqual(sent.slice(0, 3).map((o) => o.part), ["start", "early", "dark"]);
  assert.equal(sent[0].at.surface, 40);
  assert.deepEqual([sent[0].chip, sent[0].size], ["Adreno 740", "3360×1760"], "the first note may be the only one");
  for (const o of sent) assert.deepEqual(Object.keys(o).filter((k) => /id|name|user|wallet|address/i.test(k)), []);
  assert.equal(device("Mozilla/5.0 (X11; Linux x86_64; Quest 3S) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/38.0.0 Chrome/138.0 VR Safari/537.36"), "Quest 3S, OculusBrowser 38.0.0");
  assert.equal(isFit(null), false);
});

test("vr: while the browser is quiet, the page's fades go on and end, and what waits for that hears of it", () => {
  let now = 0, quiet = true;
  const heard = [], target = { dispatchEvent: (e) => heard.push(e.type) };
  const make = (o) => ({ playState: "running", playbackRate: 1, currentTime: null, effect: { target, getComputedTiming: () => ({ endTime: o.end }) }, finish() { (this.currentTime = o.end), (this.playState = "finished"); }, dispatchEvent: (e) => heard.push(e.type), ...o });
  class Ev {
    constructor(type, o) {
      Object.assign(this, o, { type });
    }
  }
  const fade = make({ end: 300 }), css = make({ end: 200, animationName: "meta-in" }), glide = make({ end: 100, transitionProperty: "opacity", currentTime: 40 }), glow = make({ end: Infinity, animationName: "pulse" }), held = make({ end: 100, playState: "paused" }), fast = make({ end: 400, playbackRate: 2 });
  const all = [fade, css, glide, glow, held, fast], q = createQuiet({ quiet: () => quiet, doc: { getAnimations: () => all.filter((a) => a.playState !== "finished") }, win: { AnimationEvent: Ev, TransitionEvent: Ev, AnimationPlaybackEvent: Ev } });
  const to = (t) => { let any = false; for (; now < t; now += 14) any = q.step(now) || any; return any; };
  assert.equal(to(150), true);
  assert.ok(fade.currentTime > 90 && fade.currentTime < 150, `${fade.currentTime}`);
  assert.equal(glide.playState, "finished", "one half way goes on from there");
  assert.equal(to(420), true);
  assert.deepEqual(heard, ["transitionend", "finish", "animationend", "finish"].sort((a, b) => heard.indexOf(a) - heard.indexOf(b)));
  assert.ok([fade, css, fast].every((a) => a.playState === "finished") && held.currentTime === null);
  assert.ok(glow.currentTime > 250);
  assert.equal(to(500), false, "only what ends makes the screen read the page again");
  quiet = false;
  const at = glow.currentTime;
  to(700);
  assert.equal(glow.currentTime, at, "a browser that draws moves its own");
});

test("vr: a headset is offered VR, a phone or a tablet never is", () => {
  const at = (userAgent, touch = 0, on = []) => handheld({ userAgent, maxTouchPoints: touch }, (q) => on.includes(q));
  const finger = ["(pointer: coarse)"];
  assert.equal(at("Mozilla/5.0 (X11; Linux x86_64; Quest 3S) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/41.0 VR Safari/537.36", 5, finger), false);
  assert.equal(at("Mozilla/5.0 (Linux; Android 14; A9210) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/3.3 Chrome/105 VR Safari/537.36", 5, finger), false);
  assert.equal(at("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143 Safari/537.36", 10, finger), false, "a computer with a headset plugged in");
  assert.equal(at("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143 Safari/537.36", 10, [...finger, "(any-pointer: fine)"]), false, "a Linux laptop you can touch");
  assert.equal(at("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143 Mobile Safari/537.36", 5, finger), true, "a phone");
  assert.equal(at("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143 Safari/537.36", 5, finger), true, "a tablet");
  assert.equal(at("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143 Safari/537.36", 5, finger), true, "one that asks for the desktop site");
});

test("vr: a layout as you have it: a left main hand, arms off, bare hands", () => {
  const way = (label, page, name, o = {}) => keyWay(label, rowsOf(null, page), layoutOf(name, o), { hand: o.hand ?? "right", mode: page });
  // left stays left: the grip that turns the bowler left is on the left hand, whichever hand is the main one
  for (const hand of ["right", "left"]) {
    const L = layoutOf("bowl", { hand }), say = Object.fromEntries(sayRows(L, hand));
    assert.equal(say["Left grip"], "Aim left", hand);
    assert.equal(say["Right grip"], "Aim right", hand);
    const pad = emptyPad(), left = hand2({ grip: 1 }), none = hand2({});
    padOf(pad, L, hand === "left" ? left : none, hand === "left" ? none : left);
    assert.deepEqual(down(pad), [LAYOUTS.bowl.LG], `${hand}: the left hand's grip aims left`);
  }
  // with your arms off nothing asks for them, and the stick climbs
  for (const name of Object.keys(LAYOUTS)) assert.ok(!/arm|hand over hand/.test(JSON.stringify(layoutOf(name, { arms: "off" }).say)) || name === "swing", name);
  assert.equal(way("W A S D", "climbing", "wall", { arms: "off" }), "Left stick");
  assert.equal(way("W A S D", "climbing", "wall"), "Both grips");
  assert.ok(sayRows(layoutOf("climb", { arms: "off" })).some(([k, v]) => k === "Left stick" && v === "Climb"));
  // a bare hand has a pinch and nothing else to name
  assert.equal(keyWay("E", rowsOf("foot"), LAYOUTS.foot, { hand: "bare" }), "Pinch");
  assert.equal(keyWay("Space", rowsOf("foot"), LAYOUTS.foot, { hand: "bare" }), null);
  for (const name of Object.keys(LAYOUTS)) for (const [k] of sayRows(LAYOUTS[name], "bare")) assert.match(k, /inch/);
  assert.equal(opens("foot", "bare"), "☰");
  // a land has no other stance to change to, and an arena nothing to heal with
  assert.ok(!("L3" in LAYOUTS.land.say) && LAYOUTS.land.L3 === null && !("L3" in LAYOUTS.arena.say) && LAYOUTS.arena.L3 === 10);
  // on every pair of controllers the right stick turns you, and only golf's swing by stick has its up and down
  assert.deepEqual(Object.keys(LAYOUTS).filter((n) => LAYOUTS[n].rs !== "turn"), ["golf"]);
});
const hand2 = (o) => ({ on: true, x: 0, y: 0, trigger: 0, grip: 0, a: false, b: false, click: false, ui: false, ...o });

test("vr: headsets that differ: a thumb at rest is no menu, a touchpad has the buttons a controller lacks", () => {
  const bt = (n, on) => Array.from({ length: n }, (_, i) => btn(on.includes(i) ? 1 : 0));
  const at = (profile, n, on, axes = [0, 0, 0, 0], handedness = "left") => raw({ handedness, profiles: [profile], gamepad: { axes, buttons: bt(n, on) } }, false, {});
  assert.equal(at("meta-quest-touch-plus", 8, [6]).menu, false, "a thumb at rest");
  assert.equal(at("meta-quest-touch-plus", 8, [7]).menu, true);
  assert.equal(at("oculus-touch-v3", 7, [6]).menu, false);
  // (a Quest 3 has thirteen: the places a finger rests on, then the menu, on the left one only)
  for (const i of [6, 7, 8, 9, 10, 11]) assert.equal(at("meta-quest-touch-plus", 13, [i]).menu, false, `a finger at rest on ${i} opens nothing`);
  assert.equal(at("meta-quest-touch-plus", 13, [12]).menu, true);
  assert.equal(at("oculus-touch-v3", 8, [7]).menu, true);
  for (const [n, i] of [[13, 12], [8, 7]]) assert.equal(at("meta-quest-touch-plus", n, [i], undefined, "right").menu, false);
  // a Windows headset's: a stick and a touchpad, and no A or B
  assert.deepEqual([at("windows-mixed-reality", 4, [2], [0, 0.7, 0, 0]).a, at("windows-mixed-reality", 4, [2], [0, -0.7, 0, 0]).b], [true, true]);
  assert.equal(at("htc-vive", 3, [2], [0, 0]).click, true, "a wand's middle is the stick's own press");
  // an Index's touchpad is pushed: a number, never a press
  const index = (y, k) => raw({ profiles: ["valve-index"], gamepad: { axes: [0, y, 0.9, 0], buttons: [btn(), btn(), { pressed: false, value: k }, btn(), btn()] } }, false, {});
  assert.deepEqual([index(-0.7, 1).b, index(0.7, 1).a, index(-0.7, 0.2).b], [true, true, false]);
  // a controller that comes with its fingers' joints is still a controller; bare hands say so by name, or have no name
  const joints = raw({ hand: {}, profiles: ["valve-index", "generic-trigger-squeeze-touchpad-thumbstick"], gamepad: { axes: [0, 0, 0.9, 0], buttons: [btn(), btn(1)] } }, false, {});
  assert.deepEqual([joints.hand, joints.x, joints.grip], [false, 0.9, 1]);
  const bare = (value, pressed) => raw({ hand: {}, profiles: ["generic-hand-select"], gamepad: { axes: [], buttons: [{ pressed, value }] } }, false, {});
  assert.deepEqual([bare(0.75, false).hand, bare(0.75, false).trigger, bare(0.95, true).trigger], [true, 0, 1], "fingers near each other are no pinch");
});

test("vr: a trigger squeezed round the racket never hides your swing", () => {
  const Q = createSqueeze(), dt = 1 / 72, seen = [];
  // (held all along; the arm swings at 0.5 s and at 1.5 s, 0.12 s each)
  for (let i = 0; i < 180; i++) {
    const t = i * dt, hit = (t > 0.5 && t < 0.62) || (t > 1.5 && t < 1.62), q = Q(dt, true, hit);
    seen.push((q.spent ? 0 : 1) || (q.hit ? 1 : 0));
  }
  const presses = seen.flatMap((v, i) => (v && !seen[i - 1] ? [i * dt] : []));
  assert.equal(presses.length, 3, `the squeeze, and each swing: ${presses}`);
  assert.ok(presses[1] - 0.5 < 0.09 && presses[2] - 1.5 < 0.03, "right as you swing");
  const off = seen.indexOf(0), on = seen.indexOf(1, off);
  assert.ok((on - off) * dt > 0.045, "let go long enough for the game's server to hear of it");
  // let go and pressed again, it's a press once more; and with no trigger the swing is only the swing
  Q(dt, false, false);
  assert.equal(Q(dt, true, false).spent, false);
  const R = createSqueeze();
  assert.deepEqual(R(dt, false, true), { spent: false, hit: true });
});

test("vr: each land has its own controls and its own card, and building on a farm swings nothing", () => {
  const card = (mode) => Object.fromEntries(actions(rowsOf(mode), LAYOUTS[MODE_LAYOUT[mode]]).map((a) => [a.does, a]));
  const S = card("sendlands"), R = card("realm"), B = card("farm-build"), C = card("land");
  assert.equal(S["your quests"].key, "KeyJ"), assert.equal(S["your skills"].key, "KeyK"), assert.ok(!S["drink your best potion"] && !S["a smoke bomb"]);
  assert.equal(R["drink your best potion"].key, "KeyZ"), assert.equal(R["a smoke bomb"].key, "KeyN"), assert.ok(!R["your quests"] && !R["your skills"]);
  assert.ok(!C["your bag"] && !C["your quests"] && !C["a smoke bomb"], "the Colosseum has none of them");
  const L = LAYOUTS[MODE_LAYOUT["farm-build"]];
  assert.ok(L.aims && L.RT === 2 && L.LT === null && L.arms == null, "a trigger places, nothing swings or casts");
  assert.equal(B["turn the piece"].way, "X"), assert.equal(B["break a block, or pick the piece up"].way, "B"), assert.equal(B["stop building"].key, "KeyG"), assert.equal(card("farm")["pick a seed"].keys.length, 9);
  assert.equal(LAYOUTS.realm.Y, null), assert.ok(!("Y" in LAYOUTS.realm.say) && LAYOUTS.land.Y === 3);
  const A = read("js/vr/acts.js");
  assert.match(A, /land === "sendlands" \? land : !\/\^realm\/\.test\(land\) \? "land" : seen\("\.realm-building"\) \? "farm-build"/);
  assert.match(read("js/meta/land/realm-farm.js"), /classList\.toggle\("realm-building"/, "the class it asks for is one the farm sets");
  // whoever talks to you in the Sendlands is a menu, and the marker over your next step goes by your own head
  assert.match(read("js/vr/screen.js"), /n >= 3 \|\| Boolean\(document\.querySelector\("\.cit-dialog"\)\)/);
  assert.match(read("js/meta/land/guide.js"), /view = seeing\(camera\);[\s\S]*?applyMatrix4\(view\.matrixWorldInverse\)[\s\S]*?view\.fov[^\n]*view\.aspect/);
});

test("vr: an arm's swing goes where you look, the trigger's where the hand points, and no layout promises a lock-on", () => {
  const V = read("js/vr/session.js");
  assert.match(V, /S\.look = add\.hit != null && !S\.hitWas && L\.arms === "swing" \? 0\.3/);
  assert.ok(V.indexOf("S.look = add.hit") < V.indexOf("S.hitWas = add.hit != null;"), "seen as the swing begins");
  assert.match(V, /if \(S\.look > 0\) A\.origin\.copy\(S\.cam\.position\)/);
  for (const [n, L] of Object.entries(LAYOUTS)) assert.doesNotMatch(JSON.stringify(L.say), /\block/i, n);
  assert.equal(LAYOUTS.fight.R3, null), assert.equal(LAYOUTS.land.R3, null);
});

test("a place you leave is let go of, and what was painted once is painted again on new graphics", () => {
  const T = read("js/meta/trees.js"), F = read("js/meta/sports/fans.js"), W = read("js/surfing/scene.js");
  assert.match(T, /const off = bus\.on\("ready"/), assert.match(T, /leafGeo\.addEventListener\("dispose", off\)/);
  assert.match(W, /removeEventListener\("webglcontextrestored", mirror\)/);
  assert.ok(!F.slice(F.indexOf("export async function createFans")).includes("addEventListener"), "no crowd holds on to the canvas");
  assert.match(F, /paint\(\);\n\s*renderer\.domElement\.addEventListener\("webglcontextrestored", paint\)/);
  assert.match(read("js/sports/main.js"), /"webglcontextrestored", gloss/), assert.match(read("js/meta/xmastree.js"), /webglcontextrestored/);
});

test("vr: a gun held with both hands never opens the card, and the B that closes a menu is no B in the game", () => {
  const V = read("js/vr/session.js");
  assert.match(V, /near \|\| \(\(!aiming \|\| main\.hand\) && along/), assert.match(V, /wrist\(main, off, aiming\);/);
  const took = V.indexOf('if (S.bMenu && name !== "menu") main.b = false;');
  assert.ok(took > 0 && took < V.indexOf("padOf(S.pad, L, main, off, add, t);"), "before the game's pad is filled");
});

test("vr: golf: a hand that closes round the club keeps it, a squeeze let go changes it", () => {
  const dt = 1 / 72, run = (grip, trigger) => {
    const T = createTap();
    let n = 0, was = 0;
    for (let i = 0; i < 288; i++) {
      const v = T(dt, grip(i * dt), trigger(i * dt));
      if (v && !was) n++;
      was = v;
    }
    return n;
  };
  const during = (a, b) => (t) => (t >= a && t < b ? 1 : 0), never = () => 0;
  assert.equal(run(during(1, 1.2), never), 1, "a squeeze");
  assert.equal(run((t) => during(1, 1.2)(t) || during(2, 2.2)(t), never), 2);
  assert.equal(run(during(1, 3), during(1.05, 2)), 0, "the grip a moment before the trigger");
  assert.equal(run(during(1.02, 3), during(1, 2)), 0, "or after it");
  assert.equal(run(during(2.1, 2.3), during(1, 2)), 0, "or as the trigger's let go");
  assert.equal(run(during(0, 9), during(1, 2)), 0, "kept closed between shots");
  assert.equal(run(during(1, 3), never), 0, "a hand that only rests there");
  assert.match(read("js/vr/session.js"), /name === "swing" \|\| name === "golf"/);
  // the bag runs from the longest club: Q goes toward it, on the page's buttons, on the keys' table and in VR
  assert.match(read("js/golf/ui.js"), /onClub\(-1\), "data-tip": "Pick a longer club \(Q\)"/);
  assert.match(LAYOUTS.golf.say.LG, /longer/), assert.match(LAYOUTS.swing.say.RG, /shorter/);
  assert.equal(LAYOUTS.golf.LG, 4), assert.equal(LAYOUTS.swing.RG, 5);
  assert.ok(rowsOf(null, "golf").some((r) => r.input === "Pad:LB" && r.does === "a longer club"));
});

test("vr: a harder swing holds a serve longer", () => {
  const served = (speed) => {
    const A = createArms(), h = [{ on: true, p: [0, 1, 0] }, { on: false, p: [0, 0, 0] }], dt = 1 / 72;
    let on = 0;
    for (let i = 0; i < 120; i++) {
      if (i > 10 && i < 26) h[0].p[2] -= speed * dt;
      if (A.update(dt, h, "swing", { hit: 0, charge: 0.85 }).hit !== null) on += dt;
    }
    return on;
  };
  const soft = served(2.8), hard = served(6);
  assert.ok(soft > 0.3 && soft < 0.6, `${soft}`);
  assert.ok(hard > 0.75 && hard < 0.95, `${hard}`);
});

test("vr: the painter's small print: a card's back, and a mark in the line", () => {
  assert.equal(turned("none"), 1);
  assert.equal(turned("matrix3d(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)"), -1);
  assert.equal(turned("matrix3d(0.7, 0, -0.7, 0, 0, 1, 0, 0, 0.7, 0, 0.7, 0, 0, 0, 0, 1)"), 1);
  const at = (c) => spoken(c, (a) => ({ "data-unit": "ETH" })[a] ?? "");
  assert.equal(at('"🔒 "'), "🔒 ");
  assert.equal(at('" " attr(data-unit) " ·"'), " ETH ·");
  assert.equal(at("counter(step)"), "");
});

test("vr: a computer with two graphics chips: the picture's context comes back on the headset's, and is asked again", async () => {
  class Gl extends EventTarget {
    asked = 0;
    lost = false;
    isContextLost = () => this.lost;
    async makeXRCompatible() {
      if (this.asked++) return;
      this.lost = true;
      setTimeout(() => ((this.lost = false), this.dispatchEvent(new Event("webglcontextrestored"))), 15);
      throw new DOMException("The context was lost", "InvalidStateError");
    }
  }
  const g = new Gl();
  await fit(g, g);
  assert.deepEqual([g.asked, g.lost], [2, false]);
  // one that never comes back says so, in its own time
  const gone = Object.assign(new Gl(), { lost: true });
  await assert.rejects(fit(gone, gone, 20), /never came back/);
});

test("vr: one shader for every light: the grade's three numbers go in as one, and come out whole", () => {
  const E = (light, sat, film) => ({ film, grade: { uniforms: { toneMappingExposure: { value: light }, uSat: { value: sat } } } });
  for (const [light, sat, film] of [[1.05, 1.05, false], [0.34, 0.9, false], [1.1, 1.12, true], [2.6, 1, true], [7.9, 1.3, false], [1, 0, false]]) {
    const n = Math.fround(toneOf(E(light, sat, film))), a = Math.abs(n); // (as the shader gets it, and as it reads it)
    assert.equal(n < 0, film);
    assert.ok(Math.abs(Math.floor(a) / 1024 - light) < 0.001, `light ${light}`);
    assert.ok(Math.abs(2 * (a - Math.floor(a)) - sat) < 0.003, `color ${sat}`);
  }
  assert.equal(toneOf({}), 1024.5); // (a place with no grade of its own)
  // three.js's own curves read the light out of it too, never the number as it is
  assert.equal(TONE.match(/toneMappingExposure/g).length, 4);
  assert.match(TONE, /NeutralToneMapping\( vec3 color \)[\s\S]*color \*= vrLight\(\)/);
  assert.match(TONE, /vec3 film\(vec3 c, float light\)/);
});

test("vr: a scene made ready before you stand in it: one of each kind of thing, hidden ones too", () => {
  const mat = { uuid: "m" }, geo = (attrs) => ({ attributes: Object.fromEntries(attrs.map((k) => [k, { itemSize: 3 }])), morphAttributes: {} });
  const mesh = (o = {}) => ({ isMesh: true, type: "Mesh", material: mat, geometry: geo(["position", "normal"]), ...o });
  const list = [mesh(), mesh({ visible: false }), mesh({ isInstancedMesh: true, instanceColor: null }), mesh({ isInstancedMesh: true, instanceColor: {} }), mesh({ isSkinnedMesh: true }), mesh({ material: { uuid: "n" }, visible: false }), { type: "Group" }];
  assert.equal(pieces({ traverse: (fn) => list.forEach(fn) }).length, 5);
});

test("vr: VR carried over from the page before runs the next one from its first frame", () => {
  // (offered as the page's 3D is made, before it asks for a frame: nothing may wait first)
  const src = read("js/vr/boot.js"), offer = src.slice(src.indexOf("export async function offer"));
  assert.ok(offer.indexOf("if (kept()) installFrames();") > 0 && offer.indexOf("if (kept()) installFrames();") < offer.indexOf("await"));
});

test("vr: a headset with its own chip gets the lighter make of everything, on whichever page VR began", () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, "navigator"), as = (userAgent) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent } });
  try {
    as("Mozilla/5.0 (X11; Linux x86_64; Quest 3S) AppleWebKit/537.36 OculusBrowser/40.0 Chrome/138 VR Safari/537.36");
    assert.ok(standalone() && lightChip());
    as("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142 Safari/537.36");
    assert.ok(!standalone() && !lightChip());
  } finally {
    Object.defineProperty(globalThis, "navigator", was);
  }
  // (in VR nothing is touched, so what asks "a touch screen?" to choose its detail would build a desktop's world there)
  for (const f of ["meta/engine", "meta/trees", "meta/flora", "meta/xmasdeco", "meta/xmastree", "engine/cinema", "golf/nature", "meta/sports/venue", "meta/sports/fans", "meta/royale/arena-tex", "meta/royale/arena-install", "meta/social/trails"]) assert.doesNotMatch(read(`js/${f}.js`), /pointer: coarse/, f);
});

test("vr: what's told of a visit is the time a picture really took, and the waiting room's standstills too", () => {
  let t = 0;
  const sent = [], R = createReport({ send: (o) => sent.push(structuredClone(o)), now: () => t });
  R.at("surface");
  for (const [dt, room] of [[0.014, true], [1.2, true], [0.7, false], [0.014, false], [3, false], [0.125, false]]) (t += dt * 1000), R.frame(dt, room);
  R.end();
  const { worst, room, fps } = sent.at(-1);
  assert.deepEqual([worst, room, fps], [3000, 1200, 1]);
  assert.match(read("js/vr/session.js"), /report\.frame\(gap,/, "never the game's own step: that's 0.05 s at most");
});

test("vr: nothing asks the chip a question in every picture (it would wait for the whole of it)", () => {
  const src = read("js/vr/draw.js"), at = src.indexOf("function solid"), solid = src.slice(at, src.indexOf("\n}", at));
  assert.ok(at > 0 && solid.length > 40);
  assert.doesNotMatch(solid, /getParameter\(|getError\(|readPixels\(|finish\(/);
});
