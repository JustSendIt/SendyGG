import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FEELS, HUMS, PAGE, RUNS, SOUND, createFeel, matchFeel } from "../../public/js/vr/feel.js";

test("vr: every kind of thing that happens to you feels like itself: short, light, and like nothing else", () => {
  const seen = new Map();
  for (const [name, f] of Object.entries(FEELS)) {
    const key = JSON.stringify(f), ms = f.b.reduce((t, [, on, gap = 0]) => t + on + gap, 0);
    assert.ok(!seen.has(key), `${name} feels just like ${seen.get(key)}`), seen.set(key, name);
    for (const [k, on] of f.b) assert.ok(k > 0 && k <= 1 && on >= 6, name);
    assert.ok(ms <= 620, `${name}: ${ms} ms`);
  }
  // subtle: what happens all the time is hardly there, and only a hard knock is hard
  for (const n of ["step", "over", "slide", "near", "bubble", "foot", "thrum"]) assert.ok(Math.max(...FEELS[n].b.map(([k]) => k)) <= 0.12, n);
  const hard = Object.keys(FEELS).filter((n) => Math.max(...FEELS[n].b.map(([k]) => k)) > 0.7);
  assert.deepEqual(hard.sort(), ["bail", "bat", "boom", "club", "crash", "heavy", "launcher", "pound", "shotgun", "sniper", "tackle"]);
  for (const [at, to] of [...Object.entries(SOUND), ...Object.entries(PAGE)]) assert.ok(to === null || FEELS[to], `${at} → ${to}`);
});

test("vr: a buzz is in the hand it happened to, a strong one goes over a weak one, and what runs on stops by itself", () => {
  const out = [], f = createFeel((side, k, ms) => out.push([side[0], +k.toFixed(3), ms]), () => soft);
  let soft = 1;
  const run = (from, to) => { for (let t = from; t <= to; t += 14) f.update(t); };
  f.play("press", "right", 1, 1000), assert.deepEqual(out.splice(0), [["r", 0.5, 22]]);
  // told twice at once it's one thing; the other hand's is its own
  f.play("press", "right", 1, 1020), f.play("press", "left", 1, 1020), assert.deepEqual(out.splice(0), [["l", 0.5, 22]]);
  run(1022, 1200), assert.equal(out.length, 0);
  // a pattern goes on beat by beat
  f.play("open", "left", 1, 2000), run(2000, 2200), assert.deepEqual(out.splice(0).map(([s, k]) => [s, k]), [["l", 0.2], ["l", 0.36], ["l", 0.55]]);
  // your whole body, and as strong as it was
  f.play("land", "right", 0.5, 3000), run(3000, 3200), assert.deepEqual(out.splice(0), [["l", 0.31, 34], ["r", 0.31, 34], ["l", 0.09, 44], ["r", 0.09, 44]]);
  // feet by turns; a warp from one hand to the other
  for (let i = 0; i < 4; i++) f.play("step", "right", 1, 4000 + i * 300);
  assert.equal(out.splice(0).map(([s]) => s).join(""), "rlrl");
  f.play("warp", "right", 1, 6000), run(6000, 6400), assert.deepEqual(out.splice(0).map(([s, k]) => s + k), ["l0.1", "r0.2", "l0.32", "r0.16"]);
  // a crash isn't cut short by a tick, a tick is by a crash
  f.play("crash", "right", 1, 7000), out.splice(0), f.play("near", "right", 1, 7010), assert.equal(out.length, 0);
  run(7010, 7400), out.splice(0), f.play("glow", "left", 1, 8000), f.play("crash", "left", 1, 8020), assert.equal(out.at(-1)[1], 0.85), run(8020, 8400), out.splice(0);
  // an engine: even, both hands, while it's told; a word over it is felt, and then it's back
  for (let t = 9000; t < 9500; t += 14) f.hum("engine", 1, null, t), f.update(t), t > 9200 && t < 9214 && f.play("gear", "right", 1, t);
  const hum = out.splice(0);
  assert.ok(hum.length > 24 && hum.filter(([, k]) => k === 0.17).length === hum.length - 2, `${hum.length}`), assert.equal(hum.filter(([, k]) => k === 0.34).length, 2);
  run(9620, 9900), assert.equal(out.length, 0, "it's over when nobody says it");
  // a skid shakes, one hand's own grip is that hand's
  for (let t = 10000; t < 10400; t += 14) f.hum("grip", 1, "left", t), f.update(t);
  assert.ok(out.length > 8 && out.every(([s]) => s === "l") && new Set(out.map(([, k]) => k)).size > 4), out.splice(0);
  // softer is half of it all, off is none
  (soft = 0.5), f.play("press", "right", 1, 12000), assert.equal(out.pop()[1], 0.25), (soft = 0), assert.equal(f.play("press", "right", 1, 13000), false), f.hum("engine", 1, null, 13000), run(13000, 13200), assert.equal(out.length, 0);
  // a sound of yours is felt, somebody else's isn't, nor one from over there
  soft = 1, assert.equal(f.heard("land", { impact: 1 }, "left", 14000), true), run(14000, 14300), out.splice(0);
  for (const [n, o] of [["land", { tap: false }], ["land", { at: {}, impact: 1 }], ["q_tweet"], ["who knows"], ["fight:swing", { at: {} }], ["blip", { felt: false }], ["q_bonk", { v: 0.2 }]]) assert.equal(f.heard(n, o, "left", 15000), false, n);
  f.heard("golfHit", { at: {}, k: 1 }, "left", 16000), run(16000, 16400);
  const club = out.splice(0);
  f.heard("golfHit", { at: {}, k: 0.1, putt: true }, "left", 17000);
  assert.ok(club[0][1] === 0.85 && club[1][0] === "r" && out[0][1] < 0.15), out.splice(0);
  for (let t = 18000; t < 19000; t += 14) t % 182 < 14 && f.heard("atvHum", { at: {}, rpm: 1 }, "left", t), f.update(t);
  assert.ok(out.length > 50, "an engine told five times a second runs on without a gap");
  for (const [n, [k]] of Object.entries(HUMS)) assert.ok(k <= 0.34, `${n} is a hum, no knock`);
});

test("vr: every sound the game makes has a feel, or is one you only hear", () => {
  const root = new URL("../../public/js/", import.meta.url), made = new Map(), read = (f) => fs.readFileSync(new URL(f, root), "utf8");
  for (const f of fs.readdirSync(root, { recursive: true })) if (f.endsWith(".js")) for (const [, name] of read(f).matchAll(/Chip\.define\(\s*"(\w+)"/g)) made.set(name, f);
  const src = read("meta/sounds.js"), from = src.indexOf("const SOUNDS = {");
  for (const [, name] of src.slice(from, src.indexOf("\n};", from)).matchAll(/\n  (\w+)(?::|\()/g)) made.set(name, "meta/sounds.js");
  assert.ok(made.size > 160, `${made.size}`);
  // (a new sound: give it one of FEELS in vr/feel.js, a new pattern if it's like nothing else, or null if it's only heard)
  assert.deepEqual([...made].filter(([name]) => !(name in SOUND) && !(name in RUNS)).map((x) => x.join(" in ")), []);
  // and every touch by hand the sports ask for is one there is
  const asked = ["sports/hands.js", "sports/hands-ball.js", "sports/hands-kit.js", "vr/session.js", "vr/pointer.js", "vr/screen.js"].flatMap((f) => [...read(f).matchAll(/(?:T\.knock\([\w ]+, (?:[\w.]+ \? )?|\.buzz\(|\bfeel\((?:main|off|h|null), (?:[\w.() !]+ \? )?)"(\w+)"(?: : "(\w+)")?/g)].flatMap(([, a, b]) => (b ? [a, b] : [a])));
  assert.ok(asked.length > 24, `${asked.length}`);
  assert.deepEqual(asked.filter((name) => !FEELS[name]), []);
  // (and what a game says by name: a pattern's, or one of its sounds; what runs on: one of the hums)
  const said = [], runs = [];
  for (const f of fs.readdirSync(root, { recursive: true })) if (f.endsWith(".js") && !f.startsWith("vr/")) {
    const text = read(f);
    for (const [, name] of text.matchAll(/SEE\.feel\?\.\("(\w+)"/g)) said.push(name);
    for (const [, a, b] of text.matchAll(/SEE\.feel\?\.\([^"()]*\? "(\w+)" : "(\w+)"\)/g)) said.push(a, b);
    for (const [, name] of text.matchAll(/SEE\.hum\?\.\((?:\w+ \? )?"(\w+)"/g)) runs.push(name);
    for (const [, kind] of text.matchAll(/\bhaptic\("(\w+)"/g)) assert.ok(FEELS[SOUND[`gun:${kind}`]], `${kind} in ${f}`);
  }
  assert.ok(said.length > 10 && runs.length > 9, `${said.length} ${runs.length}`);
  assert.deepEqual(said.filter((name) => !FEELS[SOUND[name] ?? name]), []), assert.deepEqual(runs.filter((name) => !HUMS[name]), []);
});

test("vr: of a match you feel your own touch of the ball, what's done to you, and the points; never what others do", () => {
  const you = (sport, e) => matchFeel(sport, { by: 3, ...e }, 3, 0);
  assert.deepEqual(["soccer", "hockey", "hoops"].map((sport) => you(sport, { e: "shot" })), ["kick", "stick", "loose"], "each ball its own");
  assert.equal(you("tennis", { e: "hit" }), "strings"), assert.equal(you("slugger", { e: "contact" }), "bat");
  assert.equal(you("soccer", { e: "shot", hand: true }), null, "met by your own hand: felt as it was met");
  assert.equal(matchFeel("soccer", { e: "shot", by: 4 }, 3, 0), null), assert.equal(matchFeel("soccer", { e: "shot", by: -1 }, -1, -1), null, "you only watch");
  assert.equal(matchFeel("hockey", { e: "tackle", by: 4, on: 3 }, 3, 0), "tackle"), assert.equal(matchFeel("hoops", { e: "steal", by: 4, on: 3, hand: true }, 3, 0), "slip");
  assert.deepEqual([0, 1].map((side) => matchFeel("soccer", { e: "goal", side, by: 9 }, 3, 0)), ["win", "lose"]), assert.equal(matchFeel("soccer", { e: "over", winner: 0 }, 3, 0), "win");
  assert.equal(matchFeel("slugger", { e: "homer" }, 3, 1, 1), "win"), assert.equal(matchFeel("soccer", { e: "over", winner: null }, 3, 0), null, "a draw");
  assert.equal(matchFeel("soccer", { e: "goal", side: 0 }, -1, -1), null), assert.equal(matchFeel("soccer", { e: "switch", to: 3 }, 3, 0), "ready");
  // (whatever the sports tell, it's a pattern there is)
  const rules = new URL("../../public/js/meta/sports/rules/", import.meta.url), kinds = new Set(fs.readdirSync(rules).flatMap((f) => [...fs.readFileSync(new URL(f, rules), "utf8").matchAll(/\be: "(\w+)"/g)].map((m) => m[1])));
  assert.ok(kinds.size > 60, `${kinds.size}`);
  for (const sport of ["soccer", "hockey", "tennis", "volley", "hoops", "football", "slugger", "bowling", "putt"]) for (const kind of kinds) for (const e of [{ by: 3 }, { on: 3 }, { to: 3 }, { side: 0 }, { side: 1 }, { winner: 0 }]) {
    const name = matchFeel(sport, { e: kind, ...e }, 3, 0);
    assert.ok(name === null || FEELS[name], `${sport} ${kind}: ${name}`);
  }
});

test("vr: a gun's kick is told once: by its sound where it has one, and never as a phone's buzz", async () => {
  const { SEE } = await import("../../public/js/vr/see.js"), { haptic } = await import("../../public/js/meta/royale/haptics.js"), told = [], phone = [];
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { vibrate: (p) => phone.push(p), userAgent: "", getGamepads: () => [] } });
  try {
    haptic("rifle"), haptic("land", 2, true);
    assert.deepEqual([told.length, phone.length], [0, 2], "a phone: as ever");
    SEE.feel = (name, o) => told.push(`${name} ${o.k}`);
    haptic("rifle"), haptic("land", 2, true), haptic("boom", 0.5);
    assert.deepEqual([told, phone.length], [["gun:rifle 1", "gun:boom 0.5"], 2]);
  } finally {
    SEE.feel = null;
    nav ? Object.defineProperty(globalThis, "navigator", nav) : delete globalThis.navigator;
  }
});

test("vr: a pattern may be said by its own name, and what you walk past is told now and then", () => {
  const out = [], f = createFeel((side, k, ms) => out.push([side, k, ms]));
  assert.ok(f.heard("chest", null, "right", 1000)), assert.ok(out.length >= 2, "both hands");
  assert.equal(f.heard("no such thing", null, "right", 2000), false);
  assert.ok(f.heard("near", null, "right", 3000)), assert.equal(f.heard("near", null, "right", 3400), false), assert.ok(f.heard("near", null, "right", 3800));
});
