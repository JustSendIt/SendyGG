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
import { again } from "../../public/js/vr/bits.js";
import { createButtons } from "../../public/js/vr/buttons.js";
import { TONE, around, createDrawer, curved, finished, fit, isFit, pieces, prepare, toneOf, woken } from "../../public/js/vr/draw.js";
import { SEE, keepPixels, lightChip, standalone } from "../../public/js/vr/see.js";
import { handheld } from "../../public/js/vr/boot.js";
import { frames, installFrames } from "../../public/js/vr/frames.js";
import { LAYOUTS, MODE_LAYOUT, PAGE_LAYOUT, createTurn, emptyPad, layoutOf, padOf, pressed, raw } from "../../public/js/vr/map.js";
import { fresh, shadows, split, spoken, stops, sum, turned } from "../../public/js/vr/paint.js";
import { CHOICES, DEFAULTS, bothEyes, clean } from "../../public/js/vr/prefs.js";
import { bounds } from "../../public/js/vr/paint.js";
import * as PIECES from "../../public/js/vr/pieces.js";
import { createReport, device } from "../../public/js/vr/report.js";
import { vrLine } from "../../gate/vr-report.mjs";
import { STUCK } from "../../public/js/vr/idle.js";
import { AWAY, LONG, createStand } from "../../public/js/vr/stand.js";
import { createQuiet } from "../../public/js/vr/quiet.js";
import { createView, lowered } from "../../public/js/vr/view.js";
import { createVisor } from "../../public/js/vr/visor.js";
import { PAGE_KEYS, actions, keyWay, named, namesFor, opens, phrase, rowsOf, sayRows, wayIn } from "../../public/js/vr/words.js";

const { LOW, PINNED, clusters, covered, fold, steady } = PIECES;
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
  for (const p of [...pages, "golf", "racing", "skiing", "surfing", "climbing", "kingdomsea"]) assert.ok(PAGE_LAYOUT[p], `/${p} plays in VR by no layout`);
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
    const dir = page === "kingdomsea" ? "realm/sea3d" : `js/${page}`, src = fs.readdirSync(new URL(`${dir}/`, PUBLIC)).filter((f) => f.endsWith(".js")).map((f) => read(`${dir}/${f}`)).join("\n");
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
  is("swim", "🔦 It's dark down here: press L for your dive light", "🔦 It's dark down here: press 🎮 Actions on your wrist for your dive light");
  is("foot", "Any key or a click skips", "Any button skips"), is("field", "Any key skips", "Any button skips");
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
  assert.match(out, /toneMapping\( gl_FragColor\.rgb \)[\s\S]*colorspace_fragment>\n}$/);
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

/** The pretend headset (tools/vr-headset.js) with the test's own clock: frame() lets one beat of it go by. */
function pretend() {
  let t = 0;
  const later = [], soon = [];
  class Navigator {}
  class Gl {
    constructor() {
      return new Proxy(this, { get: (o, k) => (k in o || typeof k === "symbol" ? o[k] : /^[A-Z_0-9]+$/.test(k) ? 1 : () => null) });
    }
  }
  class MessageChannel {
    port1 = {};
    port2 = { postMessage: () => soon.push(() => this.port1.onmessage()) };
  }
  const wait = (fn, ms = 0) => later.push({ fn, at: t + ms }), win = { requestAnimationFrame: () => 0, cancelAnimationFrame() {}, setTimeout: wait, setInterval: () => 0 };
  const box = { window: win, Navigator, WebGL2RenderingContext: Gl, MessageChannel, sessionStorage: { getItem: () => null }, performance: { now: () => t }, setTimeout: wait, Event, EventTarget, DOMException, Object, Map, WeakSet, Float32Array, document: { getAnimations: () => [] } };
  runInNewContext(fs.readFileSync(new URL("../../tools/vr-headset.js", import.meta.url), "utf8"), box);
  const frame = () => {
    for (const end = t + 1000 / 72; t < end; t++) {
      for (const w of later.splice(0)) w.at <= t ? w.fn() : later.push(w);
      for (const fn of soon.splice(0)) fn();
    }
  };
  return { win, Gl, frame, start: () => new Navigator().xr.requestSession("immersive-vr") };
}

test("vr: a headset is given its picture before its first frame: a real one sends none until it has one", async () => {
  // the pretend headset keeps that rule, so a playtest stays as dark as a real one would
  const { win, Gl, frame, start } = pretend(), session = await start();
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
  const src = read("js/vr/session.js"), begin = src.slice(src.indexOf("async function setUp"), src.indexOf("\n}\n", src.indexOf("async function setUp")));
  assert.match(begin, /\n {2}let L = room\(\);\n {2}for \(let turn = 0, why = ""; ; turn\+\+\) \{\n {4}try \{\n {6}s\.drawer\.use\(L\);\n {6}break;/);
  assert.match(begin, /if \(turn > 1\) throw new Error\(why\);[^]*s\.drawer\.plainly\(\), \(s\.lobby = L = createLobby\(\)\);\n {4}await fit\(/, "one it won't take is made fit, and then the plainest there is, before it's given up");
  assert.ok(!/await/.test(begin.slice(0, begin.indexOf("s.drawer.use(L)"))), "nothing is waited for before the headset has its surface");
  assert.match(begin, /\n {2}ask\(S\);\n {2}watch\(S\);/);
  assert.match(src, /const SPACES = \["local-floor", "local", "viewer"\]/);
});

test("vr: a headset that hands over the same frame object every time goes on and on", async () => {
  // (a real Quest stopped after one picture: the second frame looked like the first. The pretend one does the same now)
  const { win, Gl, frame, start } = pretend(), session = await start(), gl = new Gl(), seen = [];
  await gl.makeXRCompatible();
  session.updateRenderState({ baseLayer: new win.XRWebGLLayer(session, gl) });
  // as session.js asks: from inside the frame, and once more from outside (its watchdog)
  const src = read("js/vr/session.js"), ask = runInNewContext(`(tick) => ${src.match(/const ask = (.*);\n/)[1]}`)((t, f) => (seen.push(f), ask(s)));
  const s = { session };
  ask(s), ask(s);
  for (let i = 0; i < 6; i++) frame();
  assert.ok(seen.length >= 5, `${seen.length} frames`);
  assert.ok(seen.every((f) => f === seen[0]), "one object all along");
  await session.end();
});

test("vr: a picture that stands still is asked for again, and VR ends when none comes; a dark one is tried again, then VR ends", () => {
  const src = read("js/vr/session.js"), from = src.indexOf("const DARK = "), code = src.slice(from, src.indexOf("\n}\n", from) + 2);
  const visit = (each, over = {}) => {
    const did = [], s = { n: 0, drawn: 0, styles: { update() {} }, session: { visibilityState: "visible" }, drawer: { again: () => did.push("again") }, report: { at() {}, oops: (where) => did.push(where) }, ...over };
    let tick, on = true, left = false;
    const box = { S: s, STUCK, empty: () => left, leave: (why) => ((left = true), did.push(why)), ask: () => did.push("ask"), dark: () => did.push("dark"), setInterval: (fn) => ((tick = fn), 1), clearInterval: () => (on = false) };
    runInNewContext(`${code}\nwatch(S)`, box);
    for (let i = 1; i <= 9; i++) each(s, i), on && tick();
    (box.S = null), tick();
    assert.equal(on, false, "and it's over with the visit");
    return did.join(" ");
  };
  assert.equal(visit((s) => ((s.n += 72), (s.drawn += 72))), "", "frames coming: nothing to do");
  assert.equal(visit((s, i) => i < 3 && ((s.n += 1), (s.drawn += 1))), "still ask still ask stuck", "stopped after the second: asked again every 2 s, and at 6 it's out of VR (a Quest that had slept stayed so for good)");
  assert.equal(visit((s, i) => (i < 3 || i > 6) && ((s.n += 1), (s.drawn += 1))), "still ask still ask", "it came back");
  assert.equal(visit((s, i) => i < 3 && ((s.n += 1), (s.drawn += 1)), { session: { visibilityState: "hidden" } }), "", "off your head");
  assert.equal(visit((s, i) => i < 3 && ((s.n += 1), (s.drawn += 1)), { session: { visibilityState: "visible-blurred" } }), "", "behind the headset's own menu");
  assert.equal(visit(() => {}), "again ask dark");
  // frames that come and stay empty are as dark as none, also after a good minute; and a moment of them is no fault
  assert.equal(visit((s) => (s.n += 72)), "again ask dark");
  assert.equal(visit((s, i) => ((s.n += 72), (s.drawn += i < 3 ? 72 : 0))), "again ask dark");
  assert.equal(visit((s, i) => ((s.n += 72), (s.drawn += i % 2 ? 72 : 0))), "");
});

test("vr: a headset's frame never goes by empty: it draws where you were while the next place is made, or is given a surface", () => {
  // the session's own frame, over a pretend drawer that knows which surface the headset has: a new one only from the next frame on
  const src = read("js/vr/session.js"), part = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf("\n}\n", src.indexOf(`function ${name}(`)) + 2);
  const run = (script, { bad = () => false, at = {}, films = {}, lead = 8000 } = {}) => {
    let now = 1000, S = null, asked = 0;
    const gone = new Set(), ready = new Set(), room = { renderer: "small", own: true, dispose() {}, film: { up: false, show: (f) => (room.film.up = Boolean(f?.here)), update() {} } }, log = [], SEE = { engine: null }, V = { hides: null, kind: "", rig: {}, after: () => log.push("placed"), stand: () => log.push("stood") };
    let had = null, next = null, engine = null, last = null, judged = 0;
    const steered = new Set([room]), D = {
      get engine() { return engine; }, get last() { return last; }, sharp: 1, clock: { ms: 0, behind: 0, next: () => null },
      ready: () => Boolean(engine) && had === engine.renderer && !gone.has(engine.renderer), shows: (E) => next === E.renderer, far: () => 0,
      prepared: (E) => (assert.ok(steered.has(E), "how much is in it is settled before its shaders are made"), ready.has(E)),
      use(E) { next !== E.renderer && (next = E.renderer); engine = E; },
      draw: () => (last = {}, log.push(`draw ${engine.name}`)), light: () => log.push(`light ${engine.name}`), health: () => "",
    };
    room.name = "room", ready.add(room), D.use(room), (had = next);
    S = { drawer: D, lobby: room, ref: {}, last: 0, age: 0, sure: 1, n: 0, drawn: 0, wait: 0, onto: null, way: null, head: { p: { copy() {} }, q: { copy() {} } }, view: V, screen: { root: {} }, acts: {}, visor: {}, feel: { update() {} }, report: { at() {}, came() {}, frame() {}, cost() {}, surface() {}, oops: (w) => log.push(`oops ${w}`) }, session: { visibilityState: "visible", requestAnimationFrame: () => ++asked, cancelAnimationFrame() {} } };
    const box = { S, SEE, empty: () => false, worn() {}, VP: {}, SPACES: ["a", "b", "c"], TALL: 1.6, performance: { now: () => now }, woken() {}, facing() {}, unseen() {}, HID: [], isFit: () => true, room: () => (S.lobby ??= room), steer: (E) => (steered.add(E), (S.best = { E, g: { less: 0 } })), govern: (E, ms) => (assert.ok(ms >= 0), assert.equal(E, engine), judged++), headset: { hz: 72 }, budgetOf: () => 13.9, toast() {}, leave() {}, chipOf: () => "", calm() {}, console, setTimeout: () => 0, frames: { run() {} }, SOON: 300, SETTLE: 0.7, closeBy: () => false, URL, location: { origin: "https://sendy.gg" }, SendyLoading: { round: (word) => films[word] ?? null }, V: { set() {}, copy: () => ({ applyMatrix4() {} }) },
      act: (t, dt) => { if (bad(S.n)) throw new Error("a game's own fault"); return box.placed(dt, S.head, true); } };
    runInNewContext([...["filmNow", "picture", "away", "leads", "change", "dark", "tick", "placed", "inLobby"].map(part), `const LEAD = ${lead}`, ...[/const ask = .*/, /const EVERY = .*/, /const due = .*/].map((re) => src.match(re)[0])].join("\n").replace("S.lobby.update(", "(() => {})("), box);
    const out = [];
    for (let i = 0; i < 40; i++) {
      script({ i, SEE, ready, gone, room }), at[i]?.(box);
      (had = next), (now += 50), (log.length = 0);
      box.tick(now, { getViewerPose: () => (script.lost?.(i) ? null : { transform: {} }) });
      out.push(log.filter((l) => /draw|light|oops/.test(l)).join(","));
    }
    assert.equal(judged, out.filter((l) => /draw (?!room)/.test(l)).length, "each picture of a place, and none of the waiting room, says how it goes");
    return out;
  };
  // the launch pad's room, then a world on a 3D of its own, 5 frames in the making, then another game's
  const world = { name: "world", renderer: "big" }, game = { name: "game", renderer: "third" };
  const out = run(({ i, SEE, ready }) => {
    if (i === 3) SEE.engine = world;
    if (i === 8) ready.add(world);
    if (i === 20) SEE.engine = game;
    if (i === 24) ready.add(game);
  });
  assert.ok(out.every((l) => /^(draw|light) /.test(l)), out.join(" | "));
  assert.deepEqual([out[7], out[8], out[9]], ["draw room", "draw room", "draw world"], "ready: one more of the room, while the headset takes the new surface");
  assert.deepEqual([out[19], out[21], out[24], out[25]], ["draw world", "draw world", "draw world", "draw game"], "ready within 0.3 s: you stay where you were");
  // one that takes longer: the room meanwhile; and a game that throws in every frame, or a head lost for a moment, still leaves a picture
  const slow = run(({ i, SEE, ready }) => (i === 1 && ((SEE.engine = world), ready.add(world)), i === 10 && (SEE.engine = game), i === 30 && ready.add(game)));
  assert.ok(slow.every((l) => /^draw /.test(l)), slow.join(" | "));
  assert.deepEqual([slow[9], slow[12], slow[20], slow[35]], ["draw world", "draw world", "draw room", "draw game"]);
  const bad = run(({ i, SEE, ready }) => i === 1 && ((SEE.engine = world), ready.add(world)), { bad: (n) => n > 6 });
  assert.ok(bad.every((l) => /draw /.test(l)), bad.join(" | "));
  const lost = Object.assign(({ i, SEE, ready }) => i === 1 && ((SEE.engine = world), ready.add(world)), { lost: (i) => i > 10 && i < 20 });
  assert.ok(run(lost).every((l) => /^draw /.test(l)), "the picture as it last was, no flash of plain color");
  // off to another page: its film is round you as soon as it's here, till the page goes; one that never comes gives you your place back
  const golf = { here: false, still: async () => {}, clip: async () => {} }, go = (url, o) => (box) => box.leads({ destination: { url: `https://sendy.gg${url}` }, downloadRequest: null, ...o });
  const off = run(({ i, SEE, ready }) => (i === 1 && ((SEE.engine = world), ready.add(world)), i === 20 && (golf.here = true)), { at: { 12: go("/golf") }, films: { golf } });
  assert.deepEqual([off[11], off[18], off[21], off[39]], ["draw world", "draw world", "draw room", "draw room"], off.join(" | "));
  golf.here = true;
  const back = run(({ i, SEE, ready }) => i === 1 && ((SEE.engine = world), ready.add(world)), { at: { 12: go("/golf") }, films: { golf }, lead: 500 });
  assert.deepEqual([back[11], back[14], back[39]], ["draw world", "draw room", "draw world"], back.join(" | "));
  for (const [url, o] of [["/about", {}], ["/golf", { downloadRequest: "" }], ["/golf#x", { hashChange: true }]]) {
    const stay = run(({ i, SEE, ready }) => i === 1 && ((SEE.engine = world), ready.add(world)), { at: { 12: go(url, o) }, films: { golf } });
    assert.ok(stay.slice(12).every((l) => l === "draw world"), `${url}: ${stay.join(" | ")}`);
  }
});

test("vr: a headset that can't say where your head is from the floor is asked from another space, once, and never for one lost on the way", () => {
  const src = read("js/vr/session.js"), tick = src.slice(src.indexOf("  if (pose) {\n"), src.indexOf("  s.ran = false;"));
  const run = (sees) => {
    const asked = [], s = { ref: {}, sure: 0, space: 0, blind: 0, head: { p: { copy() {} }, q: { copy() {} } }, session: { visibilityState: "visible" }, report: { at() {}, oops() {} } }, dt = 1 / 72;
    const step = runInNewContext(`(s, S, pose, dt, space, stand, facing) => {\n${tick}}`);
    for (let i = 0; i < 1000; i++) step(s, s, sees(i, asked.length) ? { transform: {} } : null, dt, (_, a, b) => (asked.push([a, b]), { then: (ok) => ok({ i: a }) }), (k, at) => ((k.space = at.i), (k.blind = k.sure = 0)), () => {});
    return asked;
  };
  assert.deepEqual(run(() => true), []);
  assert.deepEqual(run(() => false), [[1, 2]], "from the eyes alone the world would hang on your head: never");
  assert.deepEqual(run((i) => i < 100), [], "lost in the dark: it finds you again by itself");
  assert.deepEqual(run((i, n) => n > 0), [[1, 2]]);
});

test("vr: a start that fails leaves nothing behind: the page is itself again, and the button works", async () => {
  const src = read("js/vr/session.js"), code = src.slice(src.indexOf("async function begin("), src.indexOf("\n}\n", src.indexOf("async function begin(")) + 2);
  const did = [], session = {}, box = { S: null, did, setUp: async (s) => { box.S = { session: s, report: { oops: (where, e) => did.push(`${where}: ${e.message}`) } }; throw new Error("over before it began"); }, stop: () => (did.push("stop"), (box.S = null)) };
  const begin = runInNewContext(`${code}\nbegin`, box);
  await assert.rejects(begin(session, {}), /before it began/);
  assert.deepEqual(did, ["begin: over before it began", "stop"], "and the site's log hears why");
  assert.match(src, /session\.addEventListener\("end", \(\) => S === s && \(s\.report\.at\("ended"\), stop\(\)\)\);/);
  assert.match(src, /s\.ended\(document\.visibilityState !== "hidden" && !leaving, s\.n > 0, s\.why \? \{ why: s\.why, slept: s\.idle\.slept \} : null\);/);
});

test("vr: what you hold to your eye or lean up to isn't cut open, and far roads stay on their ground as on the page", () => {
  const src = read("js/vr/session.js"), from = src.indexOf("function closeBy("), nearOf = runInNewContext(`(${/const nearOf = (.*);\n/.exec(read("js/vr/draw.js"))[1]})`), of = (near, close) => nearOf({ camera: { near } }, close);
  // (the world's camera starts at 0.25 m, a sport's at 0.1, golf's at 0.05)
  assert.deepEqual([of(0.25, false), of(0.25, true), of(0.1, false), of(0.05, false), of(1, false)], [0.2, 0.1, 0.1, 0.1, 0.2]);
  const v = (x = 0, y = 1.6, z = 0) => ({ x, y, z, distanceTo(p) { return Math.hypot(x - p.x, y - p.y, z - p.z); } });
  const S = { close: 1, play: "foot", head: { p: v() }, view: { base: v() }, left: { on: true, p: v(-0.2, 0.9, -0.2) }, right: { on: true, p: v(0.2, 0.9, -0.2) } }, SEE = { held: null };
  const closeBy = runInNewContext(`${src.slice(from, src.indexOf("\n}\n", from) + 2)}\ncloseBy`, { S, SEE, Math }), rest = () => [1, 0.5, 0.05].map(() => closeBy(0.5)).at(-1);
  assert.equal(rest(), false, "your hands down, your head in its middle");
  for (const [what, on, off] of [
    ["leaning up to a wall", () => (S.head.p = v(0, 1.6, -0.3)), () => (S.head.p = v())],
    ["a hand before your eyes", () => (S.right.p = v(0.1, 1.5, -0.3)), () => (S.right.p = v(0.2, 0.9, -0.2))],
    ["a gun", () => (SEE.held = {}), () => (SEE.held = null)],
    ["a climbing wall", () => (S.play = "wall"), () => (S.play = "foot")],
    ["the Spire", () => (S.play = "climb"), () => (S.play = "foot")],
  ]) {
    on(), assert.equal(closeBy(0.014), true, what);
    off(), assert.equal(closeBy(0.014), true, `${what}: a moment more`), assert.equal(rest(), false, `${what}: over`);
  }
});

test("vr: a sign's or a light's color takes the page's curve like all else in a place, what's VR's own never", async () => {
  // (toneMapped: false says no to three.js's own curve, which the page never uses)
  const thing = (o) => ({ isMesh: true, type: "Mesh", material: new THREE.MeshBasicMaterial(o), geometry: { attributes: {} } }), root = (list) => ({ traverse: (fn) => list.forEach(fn), traverseVisible() {} });
  const sign = thing({ toneMapped: false }), two = thing({ toneMapped: false }), wall = thing(), sheet = thing({ toneMapped: false }), made = [], gl = { makeXRCompatible: async () => {}, getExtension: () => null };
  two.material = [two.material, new THREE.MeshBasicMaterial({ toneMapped: false })];
  const renderer = { state: {}, properties: { get: () => ({ currentProgram: { isReady: () => true, getUniforms() {} } }) }, domElement: new EventTarget(), getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {}, compile: (some) => {
    const out = new Set();
    some.traverse((o) => [o.material].flat().forEach((m) => (out.add(m), made.push(m.toneMapped))));
    return out;
  } };
  await prepare({ renderer, camera: { far: 100 }, scene: root([sign, two, wall]) }, () => false, { own: [root([sheet])] });
  assert.deepEqual(made, [false, true, true, true, true], "known before its shader is made: it's made once");
  assert.equal(sheet.material.toneMapped, false);
});

test("vr: no text box takes the cursor by itself in VR (a headset's keyboard would come up over everything), one you pick does", () => {
  const src = read("js/vr/session.js"), from = src.indexOf("  const { focus } = HTMLElement.prototype;"), code = src.slice(from, src.indexOf("  // (a headset may call itself a touch screen", from)), keys = read("js/vr/keys.js");
  const log = [], stood = [], document = { activeElement: null, querySelectorAll: () => [...stood] };
  class HTMLElement {
    constructor(tag, { type, home = null, readOnly = false } = {}) { Object.assign(this, { tag, type, readOnly, value: "", parentElement: home && { closest: () => home } }); }
    matches(q) { return q === this.tag; }
    contains(e) { for (; e; e = e.parentElement?.closest()) if (e === this) return true; return false; }
    focus() { document.activeElement = this, log.push(this.tag); }
    getClientRects() { return [1]; }
  }
  class HTMLInputElement extends HTMLElement { select() { this.focus(), log.push("select"); } }
  class HTMLTextAreaElement extends HTMLElement { select() { this.focus(); } }
  const undo = [], own = (o, k, v) => { const was = Object.getOwnPropertyDescriptor(o, k); Object.defineProperty(o, k, { configurable: true, ...v }), undo.push(() => Object.defineProperty(o, k, was)); };
  const box = { HTMLElement, HTMLInputElement, HTMLTextAreaElement, document, own, Boolean };
  const { pick, stillTyping, answerOf } = runInNewContext(`${keys.slice(keys.indexOf("/** A box you type in"), keys.indexOf("const NUMBERS")).replace(/export /g, "")}\n${code}\n({ pick, stillTyping, answerOf })`, box);
  const card = new HTMLElement("section"), text = (o) => new HTMLInputElement("input", { type: "text", home: card, ...o });
  const name = text(), again = text(), price = text(), link = text({ readOnly: true }), tick = text({ type: "checkbox" }), say = new HTMLTextAreaElement("textarea", { type: "textarea", home: card }), go = new HTMLElement("button", { home: card });
  name.focus(), name.select(), say.focus();
  assert.deepEqual(log.splice(0), ["section"], "the card it's in has the keys (Escape closes it)");
  go.focus(), tick.focus(), tick.select(), link.select();
  assert.deepEqual(log.splice(0), ["button", "input", "input", "select", "input", "select"], "all else as ever");
  pick(name), stillTyping();
  name.focus(), name.select();
  assert.equal(document.activeElement, name);
  // as you type the page may be drawn anew: its new box takes over (and that one's the same next time)
  for (const next of [again, say]) (document.activeElement = null), next.focus(), stillTyping(), assert.equal(document.activeElement, next, "typing goes on");
  // the headset's Done takes the cursor out: nothing brings the keyboard back
  (document.activeElement = null), stillTyping();
  again.focus();
  assert.equal(document.activeElement, card);
  // a press may answer with a box that stood there (no price yet) …
  stood.push(price, say), pick(go);
  assert.equal(answerOf(() => price.focus()), price);
  // … never with one that has only just come up, one it emptied (a message sent), or later on
  pick(go), (say.value = "Hello");
  assert.equal(answerOf(() => (stood.push(name), name.focus())), null);
  assert.equal(answerOf(() => ((say.value = ""), say.focus())), null);
  price.focus();
  assert.notEqual(document.activeElement, price);
  undo.reverse().forEach((u) => u());
  say.focus();
  assert.equal(document.activeElement, say, "out of VR it's the page's own again");
  const hands = read("js/vr/pointer.js");
  assert.match(hands, /if \(box && ok && !box\.closest\("\.vr-keys"\)\) pick\(box\);/);
  assert.match(hands, /const to = answerOf\(\(\) => fire\(el, "click", p\)\)/);
  assert.match(read("js/vr/screen.js"), /layout\(\), stillTyping\(\);/);
  // (a new box is a new start for a headset's keyboard, its first key writes over what's there: the world search keeps the one it has)
  const hub = read("js/kit/hub.js"), list = hub.slice(hub.indexOf("async function drawList"), hub.indexOf("async function drawCommunities"));
  assert.doesNotMatch(list, /el\("input"\)/);
});

test("vr: nothing is touched in VR, but a page that's still loading is told what its screen is: it may be played there later", () => {
  // (a page VR was carried over to keeps the answer for good: sports, surfing, racing, climbing, skiing; and so does a world,
  // which comes in after the page's own load, behind its loading screen)
  const src = read("js/vr/session.js"), lines = src.slice(src.indexOf("  const { get } = Object.getOwnPropertyDescriptor(MediaQueryList"), src.indexOf("  const st = SEE.world?.controls.state;")), document = { readyState: "interactive" };
  class MediaQueryList {
    constructor(m) {
      this.media = m;
    }
    get matches() {
      return true;
    }
  }
  const told = [], S = { undo: [] };
  const box = { MediaQueryList, document, Object, S, matchMedia: (q) => new MediaQueryList(q), createUntouched: ({ on }) => (told.push(on), { dispose: "back" }), own: (o, k, v) => Object.defineProperty(o, k, { configurable: true, ...v }), SendyLoading: { isOpen: false } };
  runInNewContext(lines, box);
  assert.deepEqual([told, S.undo], [[true], ["back"]], "its styles too, by what the browser itself says (untouched.js), till you leave");
  assert.ok(src.indexOf("S.styles.update();") < src.indexOf('classList.add("in-vr")'), "the page is laid out anew once");
  const touch = new MediaQueryList("(pointer: coarse)"), small = new MediaQueryList("(max-width: 900px)");
  assert.deepEqual([touch.matches, small.matches], [true, true]);
  (document.readyState = "complete"), (box.SendyLoading.isOpen = true);
  assert.deepEqual([touch.matches, small.matches], [true, true]);
  box.SendyLoading.isOpen = false;
  assert.deepEqual([touch.matches, small.matches], [false, true]);
  delete box.SendyLoading;
  assert.equal(touch.matches, false);
  // (what a world makes for thumbs is no part of the picture in VR)
  for (const kind of ["meta-touch", "sp-pad", "sf-stickpad", "cl-stickpad", "rc-touch", "pk-touch", "sk-touch"]) for (const f of ["js/vr/pieces.js", "css/vr.css"]) assert.match(read(f), new RegExp(`\\.${kind}\\b`), `${kind} in ${f}`);
  // (and a sport VR came along to names a controller's buttons from the first moment, not a finger's)
  assert.match(read("js/sports/main.js"), /input: coarse && !SEE\.on \? "touch" : "keys"/);
});

test("vr: a trigger pulled half way is half the gas, and a whole press for all else", () => {
  const half = { value: 0.4, pressed: true, touched: true }, src = (b) => ({ profiles: [], gamepad: { axes: [0, 0, 0, 0], buttons: [b, btn(), btn(), btn(), btn(), btn()] } });
  const main = raw(src(half), true, {}), off = raw(src(btn()), false, {}), pad = emptyPad();
  assert.deepEqual([main.trigger, main.pull], [1, 0.4]);
  padOf(pad, LAYOUTS.drive, main, off);
  assert.equal(pad.axes[1], -0.4);
  padOf(pad, LAYOUTS.race, main, off);
  assert.deepEqual([pad.buttons[7].value, pad.buttons[7].pressed], [0.4, true]);
  padOf(pad, LAYOUTS.guns, main, off);
  assert.ok(pad.buttons[7].pressed);
  // the page's while it points there, whatever the finger does
  padOf(pad, LAYOUTS.drive, { ...main, ui: true }, off);
  assert.equal(pad.axes[1], 0);
  // one with no number of its own (a click, a pinch, select events alone) is all or nothing
  assert.equal(raw(src({ value: 0, pressed: true }), false, {}).pull, 1);
  assert.equal(raw({ profiles: ["generic-hand"], hand: {}, gamepad: { axes: [], buttons: [{ value: 0.6, pressed: false }] } }, false, {}).pull, 0);
  assert.equal(raw({ profiles: [] }, true, {}).pull, 1);
});

const CHUNKS = { ...THREE.ShaderChunk }; // three.js's own shaders, before any test has drawn for a headset
test("vr: haze is in the light itself, under the curve, in the site's own shaders and in three.js's: far things look as on the page", async () => {
  const C = THREE.ShaderChunk, src = "uniform float a;\n#include <fog_pars_fragment>\nvoid main() { gl_FragColor = vec4(a);\n#include <fog_fragment>\n}", out = finished(src);
  // (three.js hands the haze's color to a headset's shaders as a screen shows it: plain light again first)
  const order = (text, ...marks) => marks.map((m) => text.indexOf(m)).forEach((at, i, all) => assert.ok(at > (all[i - 1] ?? -1), `${marks[i]}\n${text}`));
  order(out, "#include <fog_pars_fragment>\n#ifdef USE_FOG\n#define fogColor ( sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb )\n#endif\n", "mix( gl_FragColor.rgb, fogColor, fogFactor )", "toneMapping( gl_FragColor.rgb )", "#include <colorspace_fragment>");
  assert.doesNotMatch(out, /<fog_fragment>|<tonemapping_fragment>/, "and once");
  assert.equal(finished(out), out);
  // three.js's own mix it in as their very last step: not while they're made for the headset
  let seen = null;
  const gl = { makeXRCompatible: async () => {}, getExtension: () => null }, m = new THREE.MeshBasicMaterial(), o = { isMesh: true, type: "Mesh", material: m, geometry: { attributes: {} } };
  const renderer = { state: {}, properties: { get: () => ({ currentProgram: { isReady: () => true, getUniforms: () => 0 } }) }, domElement: new EventTarget(), getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {}, compile: () => ((seen = { ...C }), new Set([m])) };
  await prepare({ renderer, camera: { far: 100 }, scene: { traverse: (fn) => fn(o), traverseVisible() {} } });
  assert.equal(seen.fog_fragment, "");
  order(seen.tonemapping_fragment, "mix( gl_FragColor.rgb, ( sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb ), fogFactor )", "toneMapping( gl_FragColor.rgb )");
  assert.ok(seen.tonemapping_fragment.split("\n").every((l) => /^\s*#[^#]*$|^[^#]*$/.test(l)), "each # begins a line of its own");
  for (const k of Object.keys(CHUNKS)) assert.equal(C[k], CHUNKS[k], `${k}: the page's own shaders are made as ever`);
  // (every one of ours that has haze takes its color from three.js's own lines, so none is missed; and none mixes it in over a material's finished color)
  const files = fs.readdirSync(new URL("js/", PUBLIC), { recursive: true }).filter((f) => f.endsWith(".js") && !f.startsWith("vr/")).map((f) => [f, read(`js/${f}`)]);
  assert.deepEqual(files.filter(([, s]) => /uniform\s+vec3\s+fogColor/.test(s) || /replace\([^)]*<fog_(pars_)?fragment>/.test(s)).map(([f]) => f), []);
});

test("vr: a glow is laid over the headset's picture, not added to it, and water or fire that comes ready mixed keeps its cover", async () => {
  const C = THREE.ShaderChunk, proto = THREE.Material.prototype, { onBeforeCompile, customProgramCacheKey } = proto, plain = "void main() { gl_FragColor = vec4(1.0); }";
  const own = (o) => new THREE.ShaderMaterial({ fragmentShader: plain, ...o }), add = { transparent: true, blending: THREE.AdditiveBlending };
  const mats = {
    shadow: new THREE.MeshDepthMaterial(), spark: new THREE.SpriteMaterial(add),
    glow: new THREE.MeshBasicMaterial(add), beam: own(add), water: own({ transparent: true, premultipliedAlpha: true }), trail: own({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    // (as they were: a wall, a pane, what patches its own shader or ends it by hand, a glow that's mixed already)
    wall: new THREE.MeshBasicMaterial(), pane: new THREE.MeshBasicMaterial({ transparent: true, premultipliedAlpha: true }), patched: Object.assign(new THREE.MeshBasicMaterial(add), { onBeforeCompile() {} }),
    other: own({ transparent: true, blending: THREE.CustomBlending }), byhand: own({ ...add, fragmentShader: plain.replace("vec4(1.0)", "linearToOutputTexel(vec4(1.0))") }), both: own({ ...add, premultipliedAlpha: true }),
  };
  const made = {}, drawn = [], gl = { makeXRCompatible: async () => {}, getExtension: () => null }, setMaterial = (m, cw) => drawn.push([m.blending, m.blendSrc, m.blendDst, m.side, cw]), state = { setMaterial };
  let chunks = null;
  // (as three.js does it: the name first, then the shader, then the drawing)
  const renderer = { state, properties: { get: () => ({ currentProgram: { isReady: () => true, getUniforms: () => 0 } }) }, domElement: new EventTarget(), getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {}, compile: () => {
    for (const [k, m] of Object.entries(mats)) {
      const name = m.customProgramCacheKey(), p = { fragmentShader: m.fragmentShader ?? "" };
      m.onBeforeCompile(p, renderer), (made[k] = { name, src: p.fragmentShader });
      renderer.state.setMaterial(m, false), (m.side = THREE.DoubleSide), renderer.state.setMaterial(m, true), (made[k].drawn = drawn.splice(0));
    }
    // (a spark whose picture is dust the next time: royale/feel.js)
    const { spark } = mats, { version } = spark;
    spark.blending = THREE.NormalBlending, renderer.state.setMaterial(spark, false), assert.equal(spark.version, version + 1, "it gets its own shader again");
    assert.doesNotMatch(spark.customProgramCacheKey(), /vec4\(/), renderer.state.setMaterial(spark, false), assert.equal(spark.version, version + 1);
    assert.deepEqual(drawn.splice(0).map(([b]) => b), [THREE.CustomBlending, THREE.NormalBlending]);
    chunks = { ...C };
    return new Set(Object.values(mats));
  } };
  await prepare({ renderer, camera: { far: 100 }, scene: { traverse: (fn) => fn({ isMesh: true, type: "Mesh", material: mats.wall, geometry: { attributes: {} } }), traverseVisible() {} } });
  const says = (k) => /^#define VR_LAID (.*)\n/.exec(made[k].src)?.[1], screen = [THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcColorFactor];
  for (const k of ["glow", "beam"]) assert.equal(says(k), "vec4( gl_FragColor.rgb * gl_FragColor.a, 0.0 )", k), assert.deepEqual(made[k].drawn, [[...screen, THREE.FrontSide, false], [...screen, THREE.DoubleSide, true]], `${k}: a screen, and all else about it as it is now`);
  assert.equal(says("water"), "gl_FragColor"), assert.equal(made.water.drawn[0][0], THREE.NormalBlending);
  assert.equal(says("trail"), "gl_FragColor"), assert.deepEqual(made.trail.drawn[0].slice(0, 3), [THREE.CustomBlending, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor]);
  for (const k of ["wall", "pane", "patched", "other", "byhand", "both"]) assert.equal(says(k), undefined, k), assert.equal(made[k].drawn[0][0], mats[k].blending, k);
  assert.equal(new Set(["glow", "wall"].map((k) => made[k].name)).size, 2, "and a glow never gets a wall's shader");
  assert.notEqual(made.water.name, made.both.name);
  assert.equal(made.shadow.name, mats.shadow.customProgramCacheKey(), "a shadow's shader is the page's own: it isn't made again in the first picture");
  // all of it is the headset's picture's alone
  assert.ok(state.setMaterial === setMaterial && proto.onBeforeCompile === onBeforeCompile && proto.customProgramCacheKey === customProgramCacheKey);
  for (const k of Object.keys(CHUNKS)) assert.equal(C[k], CHUNKS[k], `${k}: the page's own shaders are made as ever`);
  // the curve goes over it here, not in its usual place
  assert.match(chunks.tonemapping_fragment, /#ifndef VR_LAID\n[^]*toneMapping\( gl_FragColor\.rgb \)[^]*\n#endif$/);
  assert.match(finished(plain), /#ifndef VR_LAID\n[^]*toneMapping\( gl_FragColor\.rgb \)[^]*\n#endif\n#include <colorspace_fragment>/);
  // … and what comes of it, run as written, one color for three. (a curve that lifts black, as film's does)
  const [, sum] = /#ifdef VR_LAID\n([^]*)#else/.exec(chunks.colorspace_fragment), lines = sum.replace(/#ifndef[^]*?#endif\n/, "").replace("vec3 vrDark", "const vrDark");
  const enc = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** 0.41666 - 0.055), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), curve = (v) => (v + 0.01) / (v + 1.01);
  const lay = (as, rgb, a) => runInNewContext(`${lines.replace("VR_LAID", as)}\ngl_FragColor`, { gl_FragColor: { rgb, a }, vec4: (rgb, a) => ({ rgb, a }), vec3: (v) => v, linearToOutputTexel: ({ rgb }) => ({ rgb: enc(rgb) }), toneMapping: curve, clamp, pow: Math.pow, luminance: (v) => v });
  const seen = (light) => enc(curve(light)), over = (d, { rgb }) => rgb + d * (1 - rgb), mixed = (d, { rgb, a }) => rgb + d * (1 - a), near = (a, b, say, by = 1 / 255) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a} for ${b}`);
  assert.equal(lay(says("glow"), 0, 1).rgb, 0, "the dark round a flame adds nothing");
  for (const [light, a] of [[1, 0.5], [0.2, 1], [3, 0.3]]) near(over(seen(0), lay(says("glow"), light, a)), seen(light * a), "in the dark");
  for (const d of [0.02, 0.2, 0.8]) near(over(seen(d), lay(says("glow"), 0.6, 0.5)), seen(d + 0.3), "a glow over something", 0.1), assert.ok(over(seen(d), lay(says("glow"), 9, 1)) <= 1, "it never burns out");
  for (const d of [0, 0.3, 2]) near(mixed(seen(d), lay(says("water"), 0, 0)), seen(d), "nothing there"), near(mixed(seen(d), lay(says("water"), 0.4, 1)), seen(0.4), "nothing behind it to be seen"), near(mixed(seen(d), lay(says("water"), 0.1, 0.5)), seen(d * 0.5 + 0.1), "water", 0.08);
});

test("vr: a plain backdrop takes the page's own curve, to the letter: haze in front of it fades into it and leaves no edge", () => {
  // (what the page itself shows of each, read off its own picture: the world's light, and the cinematic games')
  const world = { grade: { uniforms: { toneMappingExposure: { value: 1.05 }, uSat: { value: 1.05 } } } }, film = { film: true, grade: { uniforms: { toneMappingExposure: { value: 1.16 }, uSat: { value: 1.05 } } } };
  const seen = (hex, E) => curved(new THREE.Color(hex), toneOf(E)).toArray().map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
  for (const [hex, a, b] of [["#07040e", [3, 0, 11], [0, 4, 32]], ["#1c130c", [23, 10, 0], [18, 18, 30]], ["#0a140f", [0, 14, 6], [0, 19, 32]], ["#ffffff", [241, 241, 241], [246, 245, 243]], ["#c6f000", [195, 239, 0], [199, 242, 0]], ["#a6b8ec", [159, 179, 236], [166, 187, 242]], ["#ff3010", [246, 51, 26], [248, 58, 48]], ["#000000", [0, 0, 0], [0, 0, 26]], ["#2040ff", [34, 63, 247], [50, 72, 250]]]) {
    assert.deepEqual(seen(hex, world), a, hex);
    assert.deepEqual(seen(hex, film), b, `${hex}, on film`);
  }
  // only while the headset's picture is drawn, and never a waiting room's
  const src = read("js/vr/draw.js");
  assert.match(src, /if \(back\?\.isColor && E\.grade\) scene\.background = curved\(back, toneOf\(E\), BACK\);/);
  assert.match(src, /finally \{\n        clock\.end\(\), clock\.sent\(gl\);\n        for \(const o of extra\) scene\.remove\(o\);\n        scene\.background = back;\n      \}/);
});

test("vr: a page that's still loading says only so: its loading screen stands beside the body, and is read for itself, with what VR puts up", () => {
  const src = read("js/vr/screen.js"), from = src.indexOf("  const COVERED ="), code = src.slice(from, src.indexOf("\n  }\n", src.indexOf("function* read()")) + 4);
  const body = { name: "body" }, page = { up: { name: "loading screen" } }, SEE = { room: true }, scanned = [], RULES = { skip: (e) => Boolean(e.unseen) };
  const box = {
    SEE, RULES, under: () => false, OURS: /const OURS = "([^"]*)"/.exec(src)[1],
    document: { body, querySelector: (q) => (assert.equal(q, ".sl-load:not(.held)"), page.up) },
    painter: { scan: function* (root, rules) { yield; scanned.push(rules); return [root.name]; } },
  };
  const read1 = runInNewContext(`${code}\nread`, box), what = () => { const g = read1(); for (scanned.length = 0; ; ) { const r = g.next(); if (r.done) return [...r.value]; } };
  assert.deepEqual(what(), ["loading screen", "body"]);
  const { skip } = scanned[1], el = (parentElement, cls = "", unseen = false) => ({ parentElement, unseen, matches: (q) => q.split(", ").includes(cls) });
  assert.deepEqual([skip(el(body, ".hud")), skip(el(body, ".vr-still")), skip(el(body, "#toast-zone")), skip(el(body, ".vr-acts", true)), skip(el({}, ".row"))], [true, false, false, true, false], "of the body only VR's own cards and a message");
  page.up = null;
  assert.deepEqual([what(), scanned[0] === RULES], [["body"], true], "loaded: the page as it is");
  (page.up = {}), (SEE.room = false);
  assert.deepEqual(what(), ["body"], "in the place itself: the page as it is");
});

test("vr: the page's sheet is drawn whole, however much of the page moves: what waited longest comes first", () => {
  const src = read("js/vr/screen.js"), from = src.indexOf("  function work(ms) {"), code = src.slice(from, src.indexOf("\n  }\n", from) + 4);
  let now = 0, n = 0;
  const tiles = Array.from({ length: 12 }, (_, i) => ({ i, sum: -1, at: 0, m: {}, map: {}, last: 0, worst: 0 }));
  const box = { performance: { now: () => now }, layout() {}, read: function* () { now += 8, yield* [0, 1, 2], n++; return []; }, painter: { news: 0 }, seen: 0, scan: null, dirty: true, until: 0, ops: [], done: -1e9, queue: [], owed: 0, often: 1, tiles, rename() {}, document: {}, RULES: {}, sum: (_, x) => n, k: 1, paint: () => (now += 2) };
  const work = runInNewContext(`${code}\nwork`, box);
  // (a page that never stands still, 2 ms of it a frame: every frame it's all new)
  for (let f = 0; f < 2000; f++) {
    (now += 14), (box.dirty = true);
    const were = tiles.map((t) => t.at);
    work(2);
    for (const t of tiles) t.at !== were[t.i] ? (t.last = now) : (t.worst = Math.max(t.worst, now - t.last));
  }
  const worst = Math.max(...tiles.map((t) => t.worst));
  assert.ok(worst < 230, `the slowest piece was ${Math.round(worst)} ms old`); // (264 if the page were read again before what's new is drawn)
  // (small 3D pictures that are never still are no reason to wait: what a press changes shows at once)
  Object.assign(box, { queue: [], owed: 0, dirty: false, scan: null, done: now });
  let pressed = 0, shown = 0;
  for (let f = 0; f < 200 && !shown; f++) {
    (now += 14), box.queue.push(tiles[f % 12]);
    if (f === 20) (pressed = now), (box.dirty = true);
    const read = box.done;
    work(2);
    if (pressed && box.done !== read) shown = now;
  }
  assert.ok(shown && shown - pressed < 60, `a press was seen after ${shown - pressed} ms`);
});

test("vr: what a game writes on the page again and again, the same as it was, has the headset look for nothing", () => {
  const src = read("js/vr/screen.js"), from = src.indexOf("  const watch = new MutationObserver((list) => {"), code = src.slice(from, src.indexOf("\n  });\n", from) + 6);
  let begun = 0, stirred = 0, heard = null;
  const box = { MutationObserver: class { constructor(fn) { heard = fn; } }, bits: { add() {}, touch() {} }, holo: { stir: () => stirred++ }, begins: () => begun++, performance: { now: () => 0 }, dirty: false, until: 0 };
  runInNewContext(code, box);
  const el = (o = {}) => ({ nodeType: 1, closest: () => null, getAttribute: (k) => o[k] ?? null }), says = (m) => ((begun = stirred = 0), heard([m]), [begun, stirred]);
  assert.deepEqual(says({ type: "attributes", attributeName: "hidden", oldValue: "", target: el({ hidden: "" }) }), [0, 0], "hidden as it was");
  assert.deepEqual(says({ type: "attributes", attributeName: "class", oldValue: "on", target: el({ class: "on" }) }), [0, 0]);
  assert.deepEqual(says({ type: "attributes", attributeName: "hidden", oldValue: "", target: el() }), [1, 1], "now it's there: it may fade in");
  assert.deepEqual(says({ type: "attributes", attributeName: "style", oldValue: "", target: el({ style: "width: 3px" }) }), [0, 1], "a bar that grows is drawn, and nothing begins with it");
  assert.deepEqual(says({ type: "childList", addedNodes: [{ nodeType: 3 }], target: el() }), [0, 1], "nor with a word");
  assert.deepEqual(says({ type: "childList", addedNodes: [el()], target: el() }), [1, 1]);
  assert.match(src, /watch\.observe\(document\.documentElement, \{[^}]*attributeOldValue: true/);
  // the arena's clock is written once a second, not once a picture
  assert.match(read("js/meta/royale/arena-hud.js"), /put\("clock", mmss\(s\.clock\)/);
});

test("vr: nobody starts in the dark: the place stands still while the headset settles, and no blink lies over it", (t) => {
  const was = { ...SEE }, cam = new THREE.PerspectiveCamera();
  t.after(() => Object.assign(SEE, was));
  Object.assign(SEE, { engine: { camera: cam }, world: null, page: { me: () => ({ x: 5, y: 1.4, z: -3, yaw: 0.4 }) } });
  const src = read("js/vr/session.js"), V = createView(), dt = 1 / 72, head = { p: new THREE.Vector3(), yaw: 0, pitch: 0 }, S = { sure: 0, view: V }, eye = () => head.p.clone().applyMatrix4(V.rig.matrixWorld);
  const settle = runInNewContext(`${src.match(/const SETTLE = [^\n]*\n/)[0]}(S, view, head, blink) => {\n${src.match(/ {2}if \(S\.sure < SETTLE\) [\s\S]*?view\.recenter\(\);\n {2}else if [^\n]*\n/)[0]}\n  return ${src.match(/S\.sure < SETTLE \? calm : S\.visor\.blink/)[0].replace("S.visor.blink", "blink")};\n}`);
  let dark = 0, moved = 0;
  for (let i = 0; i < 72; i++) {
    // (its first words: on the floor. Then where your head is, never quite still)
    if (i === 6) head.p.set(0.3, 1.6, 0.1), (head.yaw = 1);
    (head.p.x += 0.0004), (head.yaw += 0.0005), (S.sure += dt);
    const at = V.rig.position.clone();
    V.after(dt, head, true, settle(S, V, head, () => dark++));
    if (i > 7) moved = Math.max(moved, at.distanceTo(V.rig.position));
    assert.ok(eye().distanceTo(new THREE.Vector3(5, 1.4, -3)) < 0.16, `${i}`);
  }
  assert.equal(dark, 0);
  assert.ok(moved < 0.01, `the place stood still: ${moved}`);
  // moved a good deal while it settled: put right once, in one blink, once it's done
  (S.sure = 0), (S.settled = false), (dark = 0), V.recenter();
  for (let i = 0; i < 90; i++) (head.yaw += i < 45 ? 0.0045 : 0), (S.sure += dt), V.after(dt, head, true, settle(S, V, head, () => dark++));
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
  assert.match(tick, /^function tick\(t, frame\) \{\n {2}const s = S;\n {2}if \(!s \|\| empty\(s\)\) return;[^\n]*\n {2}if \(s\.off\) worn\(s, true\);[^\n]*\n {2}ask\(s\);\n/, "the next frame is asked for before anything else but whether VR is over, whatever the frame looks like");
  assert.equal(src.match(/requestAnimationFrame\(tick\)/g).length, 1, "and only ever by ask(), which takes back the last one: one picture a frame");
  assert.match(src, /drawer\.light\(\)/);
  assert.match(src, /drawer\.again\(\)/);
});

test("vr: a place is waited for as long as its shaders keep coming, so the headset's picture never stands still for one", async () => {
  // a chip that makes one shader at a time, each a while; whatever is asked of one that isn't in stops the whole page
  const real = performance.now, was = SEE.world, later = globalThis.setTimeout, run = async (each, { easy = false, parts = null, at = 6000 } = {}) => {
    let now = 1000, forced = 0;
    performance.now = () => now;
    globalThis.setTimeout = (fn, ms, ...a) => (ms > 5000 ? later(fn, ms, ...a).unref() : later(fn, ms, ...a)); // (what nobody waits for any more doesn't keep the test up)
    const mats = Array.from({ length: 60 }, () => new THREE.MeshBasicMaterial()), objects = mats.map((material) => ({ isMesh: true, type: "Mesh", material, geometry: { attributes: {} } })), line = new Map();
    let free = now;
    const properties = { get: (k) => ({ currentProgram: { isReady: () => now >= line.get(k), getUniforms: () => (now < line.get(k) ? forced++ : 0) } }) };
    const renderer = { state: {}, properties, domElement: new EventTarget(), getContext: () => gl, getRenderTarget: () => null, setRenderTarget() {}, initTexture() {}, compile: (some) => {
      const out = new Set();
      some.traverse((o) => (out.add(o.material), line.set(o.material, (free = Math.max(free, now) + each))));
      return out;
    } }, gl = { makeXRCompatible: async () => {}, getExtension: () => null };
    const joins = () => (objects.push({ isMesh: true, type: "Mesh", material: new THREE.MeshLambertMaterial(), geometry: { attributes: {} } }), parts.splice(0).forEach((put) => put()));
    const clock = setInterval(() => ((now += 100), woken(), now > at && parts?.length && joins()), 0), next = { renderer, camera: { far: 100 }, scene: { traverse: (fn) => objects.forEach(fn), traverseVisible() {} } };
    if (parts) SEE.world = { api: { engine: next, parts: [Promise.resolve(), new Promise((put) => parts.push(put))] } };
    try {
      await prepare(next, () => false, { easy });
    } finally {
      clearInterval(clock);
      performance.now = real;
      globalThis.setTimeout = later;
      SEE.world = was;
    }
    return { forced, s: (now - 1000) / 1000, all: objects.length, ready: objects.every((o) => line.has(o.material)) };
  };
  const quick = await run(50), slow = await run(700), dead = await run(Infinity);
  assert.equal(quick.forced, 0);
  assert.equal(slow.forced, 0, "42 s of shaders: none of them is forced");
  assert.ok(slow.s >= 42 && slow.s < 60, `${slow.s} s`);
  // what joins a world late is waited for and made ready with the rest: nobody's let in before it. On the page nothing waits for it
  const late = await run(20, { parts: [] }), page = await run(1, { easy: true, parts: [], at: Infinity }), never = await run(20, { parts: [], at: Infinity });
  assert.ok(late.s >= 5 && late.s < 8, `${late.s} s`), assert.deepEqual([late.all, late.ready, late.forced], [61, true, 0]), assert.equal(page.all, 60);
  assert.ok(never.s >= 20 && never.s < 30, `one that never comes doesn't keep you out for good: ${never.s} s`);
  assert.ok(dead.forced > 0 && dead.s >= 20 && dead.s < 30, `a chip that brings nothing isn't waited for for ever: ${dead.s} s`);
});

test("vr: a world built while you wait in VR gives the headset its picture between the heavy parts", async () => {
  // SEE.rest: one after another however many ask, only in the waiting room, and gone when VR is over
  const src = read("js/vr/session.js"), due = [], see = { room: true }, s = { session: { visibilityState: "visible" } }, few = async () => { for (let i = 0; i < 8; i++) await null; };
  const { rest } = runInNewContext(`${src.match(/let resting = .*\nconst rest = .*/)[0]}\n({ rest })`, { SEE: see, S: s, Promise, breather: () => new Promise((ok) => due.push(ok)) });
  const went = [];
  rest().then(() => went.push("a")), rest().then(() => went.push("b"));
  await few();
  assert.deepEqual([due.length, went], [1, []]);
  due.shift()(), await few();
  assert.deepEqual([due.length, went], [1, ["a"]]);
  due.shift()(), await few();
  s.session.visibilityState = "hidden";
  rest().then(() => went.push("taken off")), await few();
  assert.deepEqual([due.length, went.pop()], [0, "taken off"], "nobody looks: it's built at once");
  s.session.visibilityState = "visible-blurred";
  rest(), await few(), assert.equal(due.length, 1), due.shift()(), await few();
  see.room = false;
  rest().then(() => went.push("c")), await few();
  assert.deepEqual([due.length, went], [0, ["a", "b", "c"]], "a place that's on already isn't held up");
  assert.equal(SEE.rest, null), assert.equal(SEE.till, 0);
  // and between two of them it goes on till the next picture is due: every other beat of a Quest's, about as often at any other rate
  const till = (hz) => runInNewContext(`${src.match(/const EVERY = .*/)[0]}\n${src.match(/const due = .*/)[0]}\ndue(1000)`, { headset: { hz }, Math }) - 1000;
  for (const [hz, ms] of [[72, 25.8], [0, 25.8], [80, 23], [90, 31.3], [120, 23]]) assert.ok(Math.abs(till(hz) - ms) < 0.1, `${hz}: ${till(hz)}`);
  assert.match(src, /SEE\.on = true;\n  SEE\.rest = rest;\n  SEE\.room = true;/, "from the start: what's built before the headset's first picture rests for it too"), assert.match(src, /headset\.on = false;\n  SEE\.rest = null;/);
  // the world: its islands and its scenery part by part, and a picture before each of the places that join later
  const world = read("js/meta/world.js");
  assert.match(world, /await inSteps\(islandsInSteps\(/), assert.match(world, /await inSteps\(propsInSteps\(/);
  const late = ["ocean", "skyworld", "ski/index", "circuit/index", "xmas", "newyear", "fireworks/index", "beach/index", "surf/index", "finds", "sports/index", "skate/island"];
  assert.deepEqual(late.filter((f) => !new RegExp(`import\\("\\./${f}\\.js"\\)\\)?\\s*\\.then\\(rested\\)`).test(world)), []);
  // and nobody's let in before all of those are there: what joins last is made ready with the rest
  const parts = /api\.parts = \[([^\]]*)\]/.exec(world)[1].match(/\w+(?=Ready)/g);
  assert.deepEqual([...world.matchAll(/\n {2}api\.(\w+)Ready =/g)].map((m) => m[1]).filter((k) => k !== "land").sort(), [...parts].sort());
  // whoever builds them at once still gets the same (Send Kits, the Kingdom Realm's sea)
  for (const [f, all, steps] of [["props", "buildProps", "propsInSteps"], ["islands", "buildIslands", "islandsInSteps"]]) {
    const s = read(`js/meta/${f}.js`);
    assert.match(s, new RegExp(`export function\\* ${steps}\\(`));
    const { build } = runInNewContext(`function* ${steps}(...a) { yield 1; yield 2; return a; }\n${s.slice(s.indexOf(`export function ${all}(`) + 7).split("\n}\n")[0]}\n}\n({ build: ${all} })`, {});
    assert.deepEqual([...build("land", "map")], ["land", "map"]);
  }
});

test("vr: while the headset shows the waiting room, the page's own place draws nothing on the side", () => {
  assert.equal(SEE.room, false);
  const src = read("js/vr/session.js");
  assert.match(src, /let now = E && D\.prepared\(E, dark\) \? E : null;\n {2}SEE\.room = !now;/);
  assert.match(src.slice(src.indexOf("\nfunction stop()")), /SEE\.on = SEE\.room = headset\.on = false;/);
  // the sea's mirror and the field the grass is pushed in: drawn from the first picture you see on
  const sea = read("js/meta/ocean.js"), flora = read("js/meta/flora.js");
  assert.match(sea, /if \(!SEE\.room\) \{[\s\S]{0,600}if \(rush \|\| envT <= 0\) \{[\s\S]{0,200}captureSky\(\);/);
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
  assert.ok(drawn.length >= 3);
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
  // (a card with thirty of them: each has its turn, whichever has waited longest)
  const src = read("js/vr/paint.js"), from = src.indexOf("    grab(now) {"), copy = () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, drawImage() {} }) });
  const art = new Map(Array.from({ length: 31 }, () => [{ isConnected: true, width: 90, height: 40 }, { c: copy(), n: 0, t: 0, seen: 0, every: 120 }]));
  const { grab } = runInNewContext(`({\n${src.slice(from, src.indexOf("\n    },\n", from) + 7)}})`, { art, Math });
  for (let f = 0, now = 5000; f < 62; f++, now += 14) art.forEach((a) => (a.seen = now)), grab(now);
  assert.deepEqual([...art.values()].map((a) => a.n), Array(31).fill(2));
  // (one drawn in 3D holds its picture only until its frame ends: taken there)
  assert.match(read("js/vr/session.js"), /frames\.run\(t\);\n\s*S\.screen\.grab\(/);
});

test("vr: Ask Sendy and Support are there on a menu and as you walk, never where a trigger plays or a card is up", () => {
  const css = read("css/vr.css");
  assert.match(css, /\.in-vr\.vr-busy \.sg-root \{ display: none; \}/);
  assert.match(css, /\.in-vr:has\(\.gf-modal, body > \.modal\) \.sg-root:not\(\.open\) \{ display: none; \}/);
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
    const E = { tier: 2, renderer: { info: { render: { calls: 350, triangles: 6e6 } } } };
    for (let i = 0; i < 1200; i++) (t += 14), R.frame(0.014, false), R.cost(i % 2 ? 30 : 32, E, { sharp: 0.8999, less: 3, hz: 72, gpu: 11.6, away: 6, late: i % 4 === 0, behind: 0.254, plays: 9.4, paints: 18.7 });
    for (let i = 0; i < 12; i++) R.step(1 - i / 100, i % 6, 19.44, 9.4);
    for (let i = 0; i < 72; i++) R.frame(1 / 72, true);
    for (let i = 0; i < 9; i++) R.oops("dark", new Error("nothing drawn"));
    R.end(), R.end();
  } finally {
    console.error = err;
  }
  assert.ok(sent.length <= 6);
  assert.deepEqual(sent.slice(0, 3).map((o) => o.part), ["start", "early", "dark"]);
  assert.equal(sent[0].at.surface, 40);
  assert.deepEqual(["work", "draws", "tris", "less", "tier", "sharp", "hz", "gpu"].map((k) => sent[1][k]), [31, 350, 6000, 3, 2, 90, 72, 12], "what a picture costs: the page's own ms, and what the chip gets; and the best that held");
  assert.deepEqual([sent[0].chip, sent[0].size], ["Adreno 740", "3360×1760"], "the first note may be the only one");
  // what a slow one waited for, how it was drawn step by step, and how an almost empty room went
  const last = sent.at(-1), line = vrLine(last);
  assert.deepEqual([last.away, last.inTime, last.behind, last.roomFps, last.trail.split(" > ").length], [6, 75, 25, 72, 9]);
  assert.match(line, /each: 31 ms of the page's own \(the game 9, drawing it 19\), 12 ms of the chip's, 350 draws/);
  assert.match(line, /72 a second asked\), 75 % in time, 6 ms between two, the chip still at the last in 25 %; steps: 97\/3 19\.4 9 > .* > 89\/5 19\.4 9; the waiting room's longest 14 ms, 72 a second/);
  assert.ok(JSON.stringify(last).length < 2000), assert.doesNotMatch(vrLine({ ...last, trail: "100/1 19.4 9; [2026] forged" }), /forged|steps/);
  assert.match(vrLine({ ...last, way: "both" }), /; both eyes at once; steps: /), assert.match(vrLine({ ...last, way: "lost" }), /; one eye after the other: the page went away with it on; /), assert.doesNotMatch(vrLine({ ...last, way: "constructor" }), /eye|function/);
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
  // which there are is a dear question: asked as something may have begun, and else four times a second
  let asked = 0;
  const get = q.wake, late = make({ end: 60 }), later = make({ end: 60 });
  all.push(late), get(), to(540), assert.ok(late.currentTime !== null || late.playState === "finished", "at once, when the page says so");
  to(1000), Object.defineProperty(all, "filter", { value: (fn) => (asked++, Array.prototype.filter.call(all, fn)) });
  to(2000), assert.ok(asked >= 3 && asked <= 5, `${asked}`), all.push(later), to(2400), assert.equal(later.playState, "finished", "and nothing's forgotten");
  quiet = false;
  const at = glow.currentTime;
  to(2700);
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
  // a sport your own arms play says so from your own eyes; from behind, or with your arms off, it's its buttons
  const byHand = Object.keys(LAYOUTS).filter((name) => LAYOUTS[name].byHand);
  assert.deepEqual(byHand.sort(), ["bowl", "court", "fight", "gridiron", "ice", "land", "net", "pitch", "plate", "race", "racket", "realm", "sail", "swing", "wall"]);
  for (const name of byHand) {
    const own = Object.fromEntries(sayRows(layoutOf(name, { arms: "on", view: "eyes" })));
    assert.ok(own["Your arms"] && (name === "race" ? own["Right trigger"] === "Gas" : /^(fight|land|realm)$/.test(name) ? /skill/.test(own["Right trigger"]) && own["Your body"] : !own["Right trigger"]), name); // (a car: your hands on its wheel, a finger on the gas; a fight: your weapon's skill)
    for (const o of [{ arms: "off", view: "eyes" }, { arms: "on", view: "behind" }]) assert.notEqual(Object.fromEntries(sayRows(layoutOf(name, o)))["Your arms"], own["Your arms"], `${name} ${JSON.stringify(o)}`);
  }
  // a bare hand has a pinch and nothing else to name
  assert.equal(keyWay("E", rowsOf("foot"), LAYOUTS.foot, { hand: "bare" }), "Pinch");
  assert.equal(keyWay("Space", rowsOf("foot"), LAYOUTS.foot, { hand: "bare" }), null);
  // a card's way out (its "Cancel Esc"): the button that closes it from anywhere, and a bare hand pinches the words themselves
  assert.deepEqual(["right", "left", "bare"].map((hand) => keyWay("Esc", rowsOf("foot"), LAYOUTS.foot, { hand })), ["B", "Y", "Pinch"]);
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
  // whoever talks to you in the Sendlands is a menu (the marker over your next step hangs in the land itself: below)
  assert.ok(LOW.includes(".cit-dialog")), assert.match(read("js/vr/screen.js"), /MENU = any\(LOW\)/), assert.match(read("js/vr/screen.js"), /n >= 3 \|\| \[\.\.\.document\.querySelectorAll\(MENU\)\]\.some\(visible\)/);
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

test("vr: a gun held with both hands never opens anything, and the B that closes a menu is no B in the game", () => {
  const V = read("js/vr/session.js");
  assert.match(V, /\(near && !climbs\) \|\| \(\(!\(aiming \|\| climbs\) \|\| main\.hand\) && along/), assert.match(V, /const at = wrist\(dt, main, off, aiming\);/);
  // (nor does a hand that climbs past the other one, on its hold: only one that stays there)
  assert.match(V, /const hung = Boolean\(off\.fix\?\.on\), climbs = hung \|\| Boolean\(main\.fix\?\.on\);/), assert.match(V, /s\.touched > \(hung \? 4 \* STAY : STAY\)/);
  assert.match(V, /shuts = name === "menu" \|\| Boolean\(SEE\.world\?\.api\.portalCard\?\.isOpen\);[\s\S]*?if \(shuts && b\) \{[\s\S]*?pressKey\("Escape"/, "B closes a portal's card too, which is no menu: its button says so");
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
  // a picture with no curve (meta/engine.js, tonemap "linear") is the same number and 8192: its colors come out as they went in
  const flat = toneOf({ ...E(1, 1, false), plain: true });
  assert.ok(flat >= 8192 && Math.abs((Math.fround(flat) % 8192) - 1024.5) < 0.002);
  for (const hex of ["#d4ecfa", "#1270c8", "#ffffff", "#000000"]) assert.equal(curved(new THREE.Color(hex), flat).getHexString(), hex.slice(1));
  assert.match(TONE, /toneMappingExposure < 8192\.0 \? NeutralToneMapping\( color \) : clamp\( color \* vrLight\(\), 0\.0, 1\.0 \)/);
  assert.match(read("js/meta/engine.js"), /plain: tonemap === "linear"/);
  // three.js's own curves read the light out of it too, never the number as it is
  assert.equal(TONE.match(/toneMappingExposure/g).length, 5);
  assert.match(TONE, /NeutralToneMapping\( vec3 color \)[\s\S]*color \*= vrLight\(\)/);
  assert.match(TONE, /vec3 film\(vec3 c, float light\)/);
});

test("vr: a scene made ready before you stand in it: one of each kind of thing, hidden ones too", () => {
  const mat = { uuid: "m" }, geo = (attrs) => ({ attributes: Object.fromEntries(attrs.map((k) => [k, { itemSize: 3 }])), morphAttributes: {} });
  const mesh = (o = {}) => ({ isMesh: true, type: "Mesh", material: mat, geometry: geo(["position", "normal"]), ...o });
  const list = [mesh(), mesh({ visible: false }), mesh({ isInstancedMesh: true, instanceColor: null }), mesh({ isInstancedMesh: true, instanceColor: {} }), mesh({ isSkinnedMesh: true }), mesh({ material: { uuid: "n" }, visible: false }), { type: "Group" }];
  assert.equal(pieces({ traverse: (fn) => list.forEach(fn) }).length, 5);
});

/** js/vr/boot.js on a page of its own, with a clock to turn: code is how long VR's own takes to come (ms; null: it fails). */
function vrPage({ was = "1", code = 0, refuse = false, fails = false, dies = 0, two = false } = {}) {
  let now = 0;
  const did = [], timers = [], keep = { "send.vr.on": was }, step = async (ms) => {
    for (const end = now + ms; now < end; ) {
      now += 50;
      for (const t of timers.splice(0)) t.at <= now ? t.fn() : timers.push(t);
      for (let i = 0; i < 12; i++) await null;
    }
  };
  const later = (fn, ms = 0) => timers.push({ at: now + ms, fn });
  const session = { end: async () => did.push("given back") }, live = { on: false };
  const mod = { live: () => live.on, warm() {}, begin: async (_, { carried, ended }) => { if (fails) throw new Error("no picture"); if (dies-- > 0) return void ended(true, false); (live.ended = ended), did.push(carried ? "in, carried" : "in"), (live.on = true); } };
  const el = () => ({ dataset: {}, set onclick(_) {}, addEventListener(k, fn) { this[k] = fn; }, remove() {}, append() {} }), made = [];
  const box = {
    VP: { offer: "on" }, onPref() {}, bothEyes: () => (two ? "layers" : "kept"), installFrames: () => did.push("frames"), URL, Boolean, Promise, Error, Math, Set, Array, console: { warn() {} }, setTimeout: later, setInterval: () => 1, clearInterval() {}, performance: { now: () => now }, matchMedia: () => ({ matches: false }),
    sessionStorage: { getItem: (k) => keep[k] ?? null, setItem: (k, v) => (keep[k] = v), removeItem: (k) => delete keep[k] }, location: { reload: () => did.push("reload") },
    document: { querySelector: () => null, createElement: () => (made.push(el()), made.at(-1)), head: el(), body: el() },
    navigator: { userAgent: "Quest 3 OculusBrowser/144", xr: { isSessionSupported: async () => true, addEventListener: (k, fn) => k === "sessiongranted" && (box.granted = fn), requestSession: async () => { did.push(`asked at ${now}`); if (refuse) throw new Error("not from a press"); return session; } } },
    vrCode: () => new Promise((ok, no) => (code === null ? later(() => no(new Error("lost")), 50) : later(() => (did.push("code"), ok(mod)), code))), ui: async () => ({ toast: (t) => did.push(t) }),
  };
  box.window = box.globalThis = box;
  const src = read("js/vr/boot.js").replace(/^import .*$/gm, "").replace(/^export /gm, "").replace('import("./session.js")', "vrCode()").replace('import("../ui.js")', "ui()").replace('import("./asks.js")', "asks()");
  const { vr, carry, offer } = runInNewContext(`${src}
({ vr, carry, offer })`, box);
  return { vr, carry, offer, did, live, step, box, keep, button: () => made.find((e) => e.click) };
}

test("vr: VR goes on from the page before: its code first, then the headset, while the browser still takes a yes", async () => {
  // (the page is run by the headset's clock from its first frame: a game that asked the browser for one before would wait for it for good)
  const p = vrPage({ code: 700 });
  assert.deepEqual(p.did, ["frames"], "as the file loads, before any game asks");
  assert.equal(vrPage({ was: null }).did.length, 0);
  assert.equal(await p.carry(), false, "nobody said VR may go on");
  p.box.SendyVR = 0;
  const went = p.carry(), twice = p.carry();
  await p.step(1000);
  assert.deepEqual([await went, await twice], [true, false], "one yes, for one session");
  assert.deepEqual(p.did.filter((d) => d !== "frames"), ["code", "asked at 700", "in, carried"], "no headset taken before there's something to show it");
  p.live.on = false;
  assert.equal(await p.carry(), false, "and not once more after VR is over");
  assert.equal(p.did.filter((d) => /asked/.test(d)).length, 1);
  // code that's slow: the headset is asked for while it can be, and given back if it stays that way
  const slow = vrPage({ code: 6000 });
  slow.box.SendyVR = 0, slow.carry();
  await slow.step(7000);
  assert.deepEqual(slow.did.filter((d) => d !== "frames"), ["asked at 4000", "code", "in, carried"]);
  const never = vrPage({ code: 1e9 });
  never.box.SendyVR = 0, never.carry();
  await never.step(13000);
  assert.deepEqual(never.did.filter((d) => d !== "frames"), ["asked at 4000", "given back", "VR didn't start. Press Enter VR to try again"]);
  // the browser says no after all: no word of it, nobody asked on this page; the button says Continue
  const no = vrPage({ refuse: true });
  no.offer(), no.box.granted();
  await no.step(500);
  assert.deepEqual(no.did.filter((d) => d !== "frames"), ["code", "asked at 50"]);
  assert.match(no.button().textContent, /Continue in VR/);
  assert.equal(no.keep["send.vr.on"], "1");
});

test("vr: code that didn't load can't be had again on that page: no headset is taken, and the button loads it anew", async () => {
  const p = vrPage({ code: null });
  p.offer(), p.box.granted();
  await p.step(500);
  assert.match(p.button().textContent, /Reload for VR/);
  assert.equal(p.button().disabled, false);
  assert.equal(await p.vr.enter(), false);
  assert.deepEqual(p.did.filter((d) => d !== "frames"), ["reload"]);
  // one that starts and fails gives the headset back, and the next press is a new try
  const q = vrPage({ was: null, fails: true });
  q.offer();
  await q.step(500);
  q.button().click();
  await q.step(100);
  assert.deepEqual(q.did.filter((d) => d !== "frames"), ["code", "asked at 500", "given back", "VR didn't start. Press Enter VR to try again"]);
  assert.match(q.button().textContent, /Enter VR/);
  assert.match(read("js/vr/card.js"), /vr\.broke \? "🥽 Reload for VR"/);
});

test("vr: a visit that's over before it had a picture is told to you, and the second time what helps: the browser closed and opened again", async () => {
  const p = vrPage({ was: null, dies: 3 }), said = () => p.did.filter((d) => /^VR didn't/.test(d));
  p.offer();
  await p.step(500);
  const press = async () => (p.button().click(), await p.step(100));
  await press();
  assert.deepEqual(said(), ["VR didn't start. Press Enter VR to try again"]);
  assert.match(p.button().textContent, /Enter VR/), assert.equal(p.keep["send.vr.on"], undefined);
  await press(), await press();
  assert.equal(said().length, 3), assert.match(said()[1], /Close your headset's browser all the way, open it/), assert.equal(said()[2], said()[1]);
  // one with a picture: all is well again, and leaving says nothing
  await press();
  assert.equal(p.did.at(-1), "in"), (p.live.on = false), p.live.ended(true, true), await p.step(50);
  assert.equal(said().length, 3);
});

test("vr: VR that ended by itself says why and offers the way back in; after a long sleep the page starts anew first, once the site answers", async () => {
  const p = vrPage({ was: null }), said = [];
  let up = 0, asked = 0;
  p.box.asks = async () => ({ sayWhy: (why, enter) => said.push([why, typeof enter]) }), (p.box.fetch = async (at) => ((asked++, assert.equal(at, "/api/config")), { ok: --up < 0 }));
  p.offer(), await p.step(500), p.button().click(), await p.step(100);
  (p.live.on = false), p.live.ended(true, true, { why: "idle", slept: 0 }), await p.step(50);
  assert.deepEqual([said, asked, p.keep["send.vr.on"]], [[["idle", "function"]], 0, undefined], "five minutes of nobody: said, and that's all");
  // (the browser may call the page hidden as VR ends with the headset off: it's over all the same, and never goes on by itself)
  p.button().click(), await p.step(100), assert.equal(p.keep["send.vr.on"], "1");
  (p.live.on = false), (up = 2), p.live.ended(false, true, { why: "away", slept: 19800 }), await p.step(100);
  assert.deepEqual([said.length, p.did.includes("reload"), p.keep["send.vr.on"]], [1, false, undefined], "just awake, no network yet: it waits for the site");
  await p.step(4000);
  assert.deepEqual([said.length, p.did.filter((d) => d === "reload").length, asked, p.keep["send.vr.back"]], [1, 1, 3, "away"]);
  // and the page it starts anew says it, once
  const q = vrPage({ was: null });
  (q.keep["send.vr.back"] = "away"), (q.box.asks = p.box.asks), q.offer(), await q.step(200);
  assert.deepEqual([said.length, said[1][0], q.keep["send.vr.back"]], [2, "away", undefined]);
  // a site that never answers: no page is thrown away for one that wouldn't come
  const r = vrPage({ was: null });
  (r.box.asks = p.box.asks), (r.box.fetch = async () => { throw new Error("offline"); }), r.offer(), await r.step(500), r.button().click(), await r.step(100);
  (r.live.on = false), r.live.ended(true, true, { why: "away", slept: 900 }), await r.step(40000);
  assert.deepEqual([said.length, r.did.includes("reload")], [3, false]);
});

test("vr: a headset is asked for two sheets of its own only where this browser is told to: a Quest that had drawn on those took no later visit", async () => {
  const src = read("js/vr/boot.js"), asked = (two) => runInNewContext(`${/const ask = [^\n]*/.exec(src)[0].replace("const ask =", "ask =")}\nask().optionalFeatures`, { bothEyes: () => two });
  for (const k of ["kept", "off"]) assert.deepEqual([...asked(k)], ["local-floor", "bounded-floor", "hand-tracking"]);
  assert.deepEqual([...asked("layers")], ["local-floor", "bounded-floor", "hand-tracking", "layers"]);
  assert.match(src, /requestSession\(MODE, ask\(\)\)/), assert.match(read("js/vr/pair.js"), /if \(bothEyes\(\) === "off"\) return "off";/);
  const was = Object.getOwnPropertyDescriptor(globalThis, "localStorage"), put = (value) => Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value });
  try {
    put(null), assert.equal(bothEyes(), "off", "where nothing is kept it can't be on trial either"), put({ getItem: () => null }), assert.equal(bothEyes(), "kept", "on sheets of ours");
    for (const [told, is] of [["on", "layers"], ["layers", "layers"], ["off", "off"], ["?", "kept"]]) put({ getItem: (k) => (k === "send.vr.two" ? told : null) }), assert.equal(bothEyes(), is);
  } finally {
    was ? Object.defineProperty(globalThis, "localStorage", was) : delete globalThis.localStorage;
  }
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

test("vr: the buttons on your mittens are where a Quest 3S's controllers have them, and light only while you press them", () => {
  const was = globalThis.document, ink = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => ink }) };
  try {
    const [L, R] = [-1, 1].map(createButtons), still = { hand: false, pull: 0, squeeze: 0, x: 0, y: 0, a: false, b: false, click: false, menu: false };
    const at = (pair, name) => {
      let o = null;
      pair.root.updateMatrixWorld(true);
      pair.root.traverse((m) => m.name === name && (o = m));
      return o;
    };
    // the right one, as you look down on it: B to the left, the stick up on the right, A low between them, the Meta button low on the right
    const [a, b, stick, meta] = ["A", "B", "stick", "menu"].map((n) => at(R, n).position);
    assert.ok(b.x < a.x && a.x < stick.x && stick.x < meta.x, "left to right: B, A, the stick, the Meta button");
    assert.ok(b.z < a.z && stick.z < b.z && Math.abs(meta.z - a.z) < 0.004, "the stick furthest up, then B; A and the Meta button lowest");
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 0.0166) < 0.0005, "as far apart as the real ones");
    // the left one is its mirror, with X, Y and the menu button
    for (const [l, r] of [["X", "A"], ["Y", "B"], ["stick", "stick"], ["menu", "menu"], ["trigger", "trigger"], ["grip", "grip"]]) {
      const p = at(L, l).getWorldPosition(new THREE.Vector3()), q = at(R, r).getWorldPosition(new THREE.Vector3());
      assert.ok(Math.hypot(p.x + q.x, p.y - q.y, p.z - q.z) < 1e-6, `${l} mirrors ${r}`);
    }
    // each one alone, as it's pressed
    const names = ["A", "B", "stick", "menu", "trigger", "grip"], on = (h) => (R.set({ ...still, ...h }, 1), names.filter((n) => at(R, n).userData.lit).join());
    assert.equal(on({}), "");
    assert.deepEqual([on({ a: true }), on({ b: true }), on({ x: 0.7 }), on({ click: true }), on({ pull: 0.6 }), on({ squeeze: 1 })], ["A", "B", "stick", "stick", "trigger", "grip"]);
    R.set({ ...still, hand: true }, 1);
    assert.equal(R.root.visible, false, "bare hands have no buttons");
  } finally {
    globalThis.document = was;
  }
});

// --- what the page shows, in a world that's all around you ----------------------------------------------------------------
const headAt = (p = [0, 1.6, 0], yaw = 0, pitch = 0) => ({ p: new THREE.Vector3(...p), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ")), yaw, pitch });

test("vr: what hangs before you never moves along with your look: it stays where it came up till you've turned away for a while", () => {
  const sheet = new THREE.Group(), spot = createStand(sheet), was = new THREE.Vector3(), dt = 1 / 72;
  assert.ok(spot.due(dt, headAt()), "not up yet");
  spot.place(headAt([0, 1.6, 0], 0.3, -0.2), { tip: -0.14, down: 0.1 });
  was.copy(sheet.position);
  const turn = sheet.quaternion.clone();
  // your head turns, nods and leans, as a head does
  for (let i = 0; i < 720; i++) {
    const h = headAt([Math.sin(i / 40) * 0.25, 1.6 + Math.sin(i / 25) * 0.1, Math.cos(i / 60) * 0.2], 0.3 + Math.sin(i / 30) * 1.1, Math.sin(i / 50) * 0.7);
    assert.ok(!spot.due(dt, h), `frame ${i}: it's put somewhere else`);
    assert.ok(sheet.position.equals(was) && sheet.quaternion.equals(turn));
  }
  // you look behind you: a glance is none of its business, but when you stay it comes round
  let n = 0;
  while (!spot.due(dt, headAt([0, 1.6, 0], 0.3 + AWAY + 0.4)) && n < 999) n++;
  assert.ok(Math.abs(n * dt - LONG) < 0.05, `after ${(n * dt).toFixed(2)} s`);
  assert.ok(!spot.due(dt, headAt([0, 1.6, 0], 0.3)), "you've looked back: it's still there");
  spot.again();
  assert.ok(spot.due(dt, headAt([0, 1.6, 0], 0.3)), "Recenter");
});

test("vr: your stick turns the world about you, and what stands in it turns along: in the world it hasn't moved", (t) => {
  const was = { ...SEE }, cam = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
  t.after(() => Object.assign(SEE, was));
  Object.assign(SEE, { engine: { camera: cam, scene }, world: null, page: { me: () => ({ x: 5, y: 1.4, z: -3, yaw: 0.4 }) } });
  const view = createView(), head = headAt([0.1, 1.6, 0.05], 0.2, -0.1), sheet = new THREE.Group(), spot = createStand(sheet);
  for (let i = 0; i < 9; i++) view.after(1 / 72, head, true, () => {});
  view.rig.updateMatrixWorld(true), view.rig.add(sheet);
  spot.place(head, { near: 0.3, down: 0.1 }), sheet.position.z -= 2;
  sheet.updateMatrixWorld(true);
  const at = sheet.getWorldPosition(new THREE.Vector3()), turn = sheet.getWorldQuaternion(new THREE.Quaternion());
  for (const [by, tip] of [[0.05, 0], [0.4, 0.1], [-1.2, 0], [0, 0.5], [2, -0.3]]) {
    const m = view.turn(by, tip, head);
    assert.ok(m?.isMatrix4, "it says how the room turned");
    spot.turn(m), view.after(1 / 72, head, true, () => {}), view.rig.updateMatrixWorld(true);
    assert.ok(sheet.getWorldPosition(new THREE.Vector3()).distanceTo(at) < 0.02, `moved ${sheet.getWorldPosition(new THREE.Vector3()).distanceTo(at).toFixed(3)} m`);
    assert.ok(sheet.getWorldQuaternion(new THREE.Quaternion()).angleTo(turn) < 0.02);
  }
});

test("vr: every name of the page's that decides where something goes in VR is one the game uses, and in one place only", () => {
  const walk = (d) => fs.readdirSync(new URL(d, PUBLIC), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (/^(vr|vendor|three)$/.test(e.name) ? [] : walk(`${d}${e.name}/`)) : /\.(js|css|html)$/.test(e.name) ? [`${d}${e.name}`] : []));
  const all = [...["js/", "css/", "realm/"].flatMap(walk), "js/vr/keys.js", "js/vr/boot.js"].map(read).join("\n");
  const { NOT_HERE, VEILS, SIGNS, STAYS, BRIEF, TOLD, WATCH, AT_HAND } = PIECES, lists = { NOT_HERE, VEILS, PINNED, SIGNS, STAYS, BRIEF: Object.keys(BRIEF), TOLD, WATCH: WATCH.flat(), AT_HAND, LOW };
  for (const [list, names] of Object.entries(lists)) for (const n of names) for (const [, c] of n.matchAll(/\.([a-z][\w-]*)/g)) assert.match(all, new RegExp(`(?<![\\w-])${c}(?![\\w-])`), `${list}: nothing has the class ${c}`);
  const once = new Map();
  for (const [list, names] of Object.entries(lists)) for (const n of new Set(names)) assert.ok(!once.has(n), `${n} is in ${once.get(n)} and in ${list}`), once.set(n, list);
});

test("vr: whoever makes a mark that's pinned to something says where in the world that is", () => {
  const by = { ".sea-tag": "realm/sea3d/sea.js", ".meta-labels": "js/meta/labels.js", ".sp-plates": "js/meta/labels.js", ".cb-float": "js/meta/combat/hud.js", ".fun-float": "js/meta/fun/world.js", ".gf-tag": "js/golf/main.js", ".sp-shot": "js/sports/main.js", ".ry-name": "js/meta/royale/sight.js", ".sky-cue": "js/meta/rings.js", ".cit-way": "js/meta/land/guide.js", ".meta-prompt": "js/meta/hud3d.js" };
  for (const n of PINNED) {
    const file = by[n.match(/^\.[a-z-]+/)[0]];
    assert.ok(file, `${n}: where is it made?`);
    assert.match(read(file), /\b_at\b/, `${file} says nowhere where ${n} hangs`);
  }
});

test("vr: a screen's pieces fold into a panel you can hold: none lost, none over another, the empty middle gone", () => {
  // the world's own screen, 1280 × 800: bars at the top, a map, pills down the right side, the chat, the dock
  const boxes = [[16, 8, 224, 64], [248, 16, 232, 48], [488, 0, 784, 128], [8, 144, 392, 144], [1064, 144, 208, 208], [1136, 352, 136, 152], [976, 640, 296, 160], [8, 736, 392, 56]].map(([x, y, w, h]) => ({ x, y, w, h }));
  const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const wide of [560, 720, 960]) {
    const f = fold(boxes, { wide }), put = boxes.map((b, i) => ({ ...b, ...f.at[i] }));
    assert.equal(put.length, boxes.length);
    for (const [i, p] of put.entries()) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= f.w + 0.1 && p.y + p.h <= f.h + 0.1, `piece ${i} hangs over the edge`);
      for (const q of put.slice(i + 1)) assert.ok(!over(p, q), `two pieces at one place (${wide})`);
    }
    assert.ok(f.h < 620, `${f.w} × ${f.h}: the hole in the middle is still there`);
  }
  assert.deepEqual(fold([]), { w: 0, h: 0, at: [] });
  // the map stays to the right of the chat
  const f = fold(boxes, { wide: 800 });
  assert.ok(f.at[4].x > f.at[7].x + 200);
});

test("vr: what a screen shows at its edges is at the rim of your view: red where you were struck from, and it fades; violet off the safe ground", () => {
  const v = createVisor(), u = v.mesh.material.uniforms, rim = { hurt: 0, from: null, out: false, cold: false, hit: 0 }, step = (n) => { for (let i = 0; i < n; i++) v.update(1 / 72, 0, "off", 0, rim); };
  step(1), assert.equal(v.mesh.visible, false, "nothing's wrong: nothing's there");
  Object.assign(rim, { hurt: 1, from: Math.PI / 2 }), step(1);
  assert.ok(v.mesh.visible && v.stats.rim > 0.7 && u.uFrom.value.x > 0.99 && u.uFrom.value.z > 0.9, "from the right");
  assert.ok(u.uHue.value.r > 0.9 && u.uHue.value.g < 0.3);
  step(72), assert.equal(v.stats.rim, 0), assert.equal(v.mesh.visible, false, "a second on it's gone");
  (rim.out = true), step(144), assert.ok(v.stats.rim > 0.4 && u.uHue.value.b > 0.9 && u.uHue.value.r < 0.7);
  (rim.out = false), step(200), assert.equal(v.mesh.visible, false);
  assert.equal(v.stats.dark, 0);
  // (whoever says it, says it whether VR is on or not: the page's own veils are not shown in VR)
  for (const [f, w] of [["js/meta/royale/hud.js", /SEE\.rim, \{ hurt: 1, from: ang \}/], ["js/meta/royale/hud.js", /SEE\.rim\.out = v\b/], ["js/meta/combat/hud.js", /SEE\.rim, \{ hurt:/], ["js/meta/combat/hud.js", /SEE\.rim\.cold = on/]]) assert.match(read(f), w);
});

test("vr: two cards at one place: the one that came last is read, the other makes way, and a word in passing hides no card", () => {
  const how = { box: { x: 440, y: 160, w: 400, h: 420 }, asks: true, n: 1 }, kits = { box: { x: 380, y: 420, w: 520, h: 180 }, asks: true, n: 2 }, back = { box: { x: 590, y: 390, w: 100, h: 34 }, asks: true, n: 3 }, goal = { box: { x: 500, y: 200, w: 280, h: 90 }, asks: false, n: 4 };
  assert.deepEqual([...covered([how, kits])], [how]), assert.deepEqual([...covered([kits, how])], [how]);
  assert.equal(covered([kits, back]).size, 0, "a title just over a card");
  assert.equal(covered([how, goal]).size, 0), assert.deepEqual([...covered([{ ...goal, n: 0 }, how])].map((c) => c.n), [0]);
  assert.equal(covered([how]).size + covered([]).size, 0);
});

test("vr: while nobody plays, a sport's page has you on the stairs among the crowd: inside the stands, in no gate, the ground before you", async () => {
  globalThis.addEventListener ??= () => {}; // (the page's: a module under it listens for the headset's reports)
  const { onStairs } = await import("../../public/js/meta/sports/venue.js"), { bowlDist, inGate, standsAt, stadiumOfSport, toLocal } = await import("../../public/js/meta/sports/stadiums.js");
  const main = read("js/sports/main.js"), own = JSON.parse(main.match(/const BEARING = (\{[^}]*\})\[SPORT\] \?\? Math\.PI \/ 2/)[1].replace(/(\w+):/g, '"$1":'));
  for (const sport of ["soccer", "football", "slugger", "hockey", "hoops", "tennis", "volley", "bowling"]) {
    const st = stadiumOfSport(sport), at = onStairs(st, own[sport] ?? Math.PI / 2), [lx, lz] = toLocal(st, at.x, at.z), d = bowlDist(st.bowl, lx, lz);
    assert.ok(Math.abs(standsAt(st, lx, lz) - at.y) < 1e-6 && at.y > 1.5, `${sport}: the step you're on is a step of the stands`);
    assert.ok(d > 0 && d < st.bowl.depth && !inGate(st.bowl, lx, lz), `${sport}: inside the bowl, clear of its gates`);
    // (from there the view of the middle isn't brought down as it is from a stadium's roof: vr/view.js LOW)
    assert.ok(Math.atan2(at.y + 1.7 - 2, Math.hypot(lx, lz)) < 0.3, `${sport}: the ground lies before you, not under you`);
    if (sport === "bowling") assert.ok(lz < -st.bowl.az, "behind the bowlers, where its seats are");
  }
});
test("vr: what touches on a page is one piece, whatever order it's read in, and a clock that ticks moves nothing", () => {
  const a = { x: 0, y: 0, w: 100, h: 20 }, b = { x: 90, y: 25, w: 40, h: 20 }, c = { x: 300, y: 0, w: 50, h: 50 }, link = { x: 125, y: 10, w: 180, h: 5 };
  assert.deepEqual(clusters([a, c, b]).map((k) => k.of).sort((p, q) => p[0] - q[0]), [[0, 2], [1]]);
  for (const list of [[a, b, c, link], [link, c, b, a], [c, a, link, b]]) assert.equal(clusters(list).length, 1), assert.deepEqual([clusters(list)[0].x, clusters(list)[0].w], [0, 350]);
  assert.deepEqual(steady({ x: 3, y: 9, w: 40, h: 10 }), { x: 0, y: 8, w: 48, h: 16 });
  assert.deepEqual(steady({ x: 3.4, y: 9.2, w: 41, h: 10 }), steady({ x: 3, y: 9, w: 40, h: 10 }));
  // (what's drawn may be more than an element's own box, and no more than what holds it lets through)
  assert.deepEqual(bounds([{ x: 10, y: 10, w: 50, h: 10 }, { x: 40, y: 0, w: 200, h: 50, clip: { x: 0, y: 5, w: 100, h: 20 } }]), { x: 10, y: 5, w: 90, h: 20 });
  assert.equal(bounds([]), null);
});

test("vr: the ☰ on your wrist opens at a look and a touch, never as a hand passes by, holds something or shoots", () => {
  const V = read("js/vr/session.js"), from = V.indexOf("function wrist(dt, main, off, aiming) {"), code = V.slice(from, V.indexOf("\n}\n", from) + 2), sizes = V.match(/const REACH = [^;]+;|const TOUCH = [^;]+;/g).join("\n");
  const run = ({ tip = () => [0, 1.2, -0.4], look = [0, 1.2, -0.4], facing = 0.9, trigger = 0, grip = 0, aiming = false, aim = [[0.3, 1, 0], [0, 0, 1]], game = false, frames: n = 72, hit = null, both = false, near = false }) => {
    const badge = new THREE.Vector3(0, 1.2, -0.4), p = new THREE.Vector3(0, 1.6, 0), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, new THREE.Vector3(...look), new THREE.Vector3(0, 1, 0)));
    const S = { hands: { wrist: () => badge, facing: () => facing, lit() {} }, head: { p, q }, wristWas: false, touched: 0, age: 9, knows: true, screen: { holo: { face: { hit: () => hit } } } };
    const wrist = runInNewContext(`${sizes}\n${code}\nwrist`, { S, SEE: { arms: true, page: { twoHands: () => both } }, Math, Boolean, V: new THREE.Vector3(), W: new THREE.Vector3(), pressed, feel: (h, name) => (assert.equal(h, main), felt.push(name)) });
    const felt = [], main = { side: "right", on: true, hand: false, tip: new THREE.Vector3(), p: near ? badge.clone() : new THREE.Vector3(9, 9, 9), a: false, trigger, grip, game, aim: { o: new THREE.Vector3(...aim[0]), d: new THREE.Vector3(...aim[1]).normalize() } };
    let count = 0, glance = false;
    for (let i = 0; i < n; i++) {
      main.tip.set(...tip(i / 72));
      if (typeof trigger === "function") main.trigger = trigger(i / 72);
      const out = wrist(1 / 72, main, { side: "left", on: true, trigger: 0 }, aiming);
      (count += out.press ? 1 : 0), (glance = out.glance);
    }
    return { count, glance, felt: felt.join() };
  };
  const by = (t) => [0.3 - t * 3, 1.2, -0.4]; // (it passes at 3 m/s)
  assert.deepEqual(run({}), { count: 1, glance: true, felt: "over" }, "touched, and once however long it stays; a tick as you come near");
  assert.equal(run({ aiming: true }).count, 1, "with a gun in that hand too");
  assert.equal(run({ tip: by }).count, 0, "a hand going past");
  assert.deepEqual(run({ look: [2, 1.6, -0.5] }), { count: 0, glance: false, felt: "" }, "you don't look there");
  assert.equal(run({ facing: -0.2 }).count, 0, "it's turned away from you");
  assert.equal(run({ grip: 1 }).count, 0, "a hand that holds something"), assert.equal(run({ game: true, trigger: 1 }).count, 0, "a hand that shoots");
  // pointed at from further off, a pull opens it; not under a gun, and not through the panel that stands over it
  const aim = [[0.4, 1.2, 0], [-0.4, 0, -0.4]], away = () => [0.4, 1.2, 0], pull = (t) => (t > 0.3 ? 1 : 0);
  assert.equal(run({ tip: away, aim, trigger: pull }).count, 1), assert.equal(run({ tip: away, aim, trigger: pull, aiming: true }).count, 0), assert.equal(run({ tip: away, aim, trigger: pull, hit: {} }).count, 0);
  // both hands on one thing (a rifle, a broom): that trigger isn't meant for the ☰ beside it, and the wrist's little watch stays shut; a real touch still opens it
  assert.equal(run({ tip: away, near: true, trigger: pull }).count, 1), assert.deepEqual(run({ tip: away, near: true, trigger: pull, both: true }), { count: 0, glance: false, felt: "" });
  assert.equal(run({ tip: away, aim, trigger: pull, both: true }).count, 0), assert.equal(run({ both: true }).count, 1);
});

test("vr: a card that's changed is read again at once, one you time in every picture, and one that only stands there is left alone", () => {
  const old = { quick: false, age: 5000, news: false, moves: false };
  assert.equal(again({ ...old, quick: true }), 0);
  assert.ok(again({ ...old, age: 100 }) <= 60, "it still glides in");
  assert.ok(again({ ...old, news: true }) <= 250 && again({ ...old, moves: true }) <= 250);
  assert.ok(again(old) >= 1000, "nothing about it has changed: no work for the page");
});
