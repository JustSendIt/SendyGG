// Sendy's celebration kit (public/js/engine/celebrate.js): the queue shows one at a time; a small pop never waits behind
// a cut scene; a newer small pop takes an older one's place; a cut scene is skippable after its grace time and only by
// a real key press; every routine is 2.5–4 s and uses moves the 3D Sendy has; flashes stay under three a second; the
// words meet WCAG AA on their plate; and the module drags nothing in (no static import, loadable with no page).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BIG_MAX_MS, BIG_MIN_MS, FLASH_GAP_MS, GAP_MS, KINDS, MAX_WAITING, ROUTINES, SKIP_GRACE_MS, SMALL_MIN_MS, SMALL_MS, STILL_MS, actOf, camAt, celebrate, createDirector, createFlashGate, kindOf, planOf, routineOf, skipsOn, tierOf } from "../../public/js/engine/celebrate.js";
import { SENDY_ACTS } from "./celebrate-acts.mjs";

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), "utf8");

/** A director on a hand-wound clock: stage.log is what went on and off screen, in order. */
function rig(env = {}) {
  let t = 0, seq = 0;
  const timers = new Map();
  const log = [], live = new Set();
  const d = createDirector({
    now: () => t,
    later: (fn, ms) => (timers.set(++seq, { at: t + Math.max(0, ms), fn }), seq),
    cancel: (id) => timers.delete(id),
    env: () => env,
    show(item) {
      assert.equal(live.size, 0, "nothing else is on screen when one arrives");
      live.add(item);
      log.push(`+${item.tier}:${item.title}`);
      return {
        end(why) {
          log.push(`-${item.title}:${why}`);
          live.delete(item);
          return item.tier === "big" ? 260 : 200;
        },
      };
    },
  });
  const run = (ms) => {
    const until = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, x]) => x.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      timers.delete(due[0]);
      t = due[1].at;
      due[1].fn();
    }
    t = until;
  };
  return { d, log, run, live, get t() { return t; } };
}

test("celebrate: every routine is a 2.5–4 s cut scene made of moves the 3D Sendy has, with a camera path and a moment that lands inside it", () => {
  const reacts = [...read("js/engine/sendy3d.js").match(/const REACT_KINDS = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  for (const need of ["flip", "dance", "lift", "cheer", "spin", "boost", "land"]) assert.ok(reacts.includes(need), `the 3D Sendy can ${need}`);
  assert.ok(Object.keys(ROUTINES).length >= 6, "several routines");
  for (const [name, r] of Object.entries(ROUTINES)) {
    assert.ok(r.ms >= BIG_MIN_MS && r.ms <= BIG_MAX_MS, `${name}: ${r.ms} ms`);
    assert.ok(r.hit > 0 && r.hit < r.ms - 400, `${name}: the moment lands inside the scene`);
    assert.ok(r.beats.length >= 3, `${name}: at least three moves`);
    let last = -1;
    for (const [at, move] of r.beats) {
      assert.ok(reacts.includes(move), `${name}: ${move} is a move`);
      assert.ok(at > last && at < r.ms, `${name}: moves in order, inside the scene`);
      last = at;
    }
    assert.equal(r.cam[0][0], 0);
    assert.equal(r.cam.at(-1)[0], r.ms);
    assert.deepEqual(r.cam.at(-1).slice(1, 3), [0, 0.06], `${name}: the camera comes home`);
    const moved = r.cam.some((k) => Math.abs(k[1]) > 0.2 || Math.abs(k[3] - 1) > 0.1);
    assert.ok(moved, `${name}: the camera moves`);
    for (const k of r.cam) assert.ok(Math.abs(k[2]) <= 1.2 && k[3] >= 0.5 && k[3] <= 2.5, `${name}: a camera the renderer takes`);
  }
});

test("celebrate: each kind takes several routines and acts in turn, so the tenth isn't the first; an unknown kind still celebrates", () => {
  for (const [k, spec] of Object.entries(KINDS)) {
    assert.ok(new Set(spec.routines).size >= 2, `${k}: at least two routines`);
    assert.ok(new Set(spec.acts).size >= 2, `${k}: at least two acts`);
    for (const r of spec.routines) assert.ok(ROUTINES[r], `${k}: ${r} exists`);
    for (const a of spec.acts) assert.ok(SENDY_ACTS.includes(a), `${k}: the 2D Sendy can ${a}`);
    assert.ok(spec.title && spec.emoji);
    assert.notEqual(routineOf(k, 0), routineOf(k, 1));
    assert.notEqual(actOf(k, 0), actOf(k, 1));
    assert.equal(routineOf(k, spec.routines.length), routineOf(k, 0));
  }
  for (const big of ["goal", "strike", "ace", "win", "podium", "record"]) assert.equal(tierOf(big), "big", big);
  for (const small of ["point", "save", "birdie", "combo", "find", "anything else"]) assert.equal(tierOf(small), "small", small);
  assert.equal(tierOf("goal", "small"), "small", "the caller's tier wins");
  assert.equal(tierOf("point", "big"), "big");
  assert.equal(tierOf("goal", "huge"), "big", "a tier it doesn't know is the kind's own");
  assert.equal(kindOf("constructor"), kindOf("no such kind"), "an inherited name is not a kind");
  const p = planOf({ kind: "no such kind" }, 3, {});
  assert.equal(p.tier, "small");
  assert.ok(p.title && p.act && ROUTINES[p.routine]);
});

test("celebrate: a plan keeps the caller's words (as text, trimmed), times each tier, and is a still card under reduced motion", () => {
  const small = planOf({ kind: "point", title: "  Ace\n serve  ", sub: "@sendy" }, 0, {});
  assert.deepEqual([small.tier, small.title, small.sub, small.ms, small.still], ["small", "Ace serve", "@sendy", SMALL_MS, false]);
  const big = planOf({ kind: "goal", tier: "big" }, 0, {});
  assert.equal(big.title, "Goal!");
  assert.equal(big.ms, ROUTINES[big.routine].ms);
  assert.ok(big.ms >= BIG_MIN_MS && big.ms <= BIG_MAX_MS);
  const still = planOf({ kind: "goal" }, 0, { reduced: true });
  assert.deepEqual([still.still, still.ms], [true, STILL_MS]);
  assert.equal(planOf({ kind: "point" }, 0, { reduced: true }).ms, SMALL_MS);
  assert.equal(planOf({ kind: "win", title: "x".repeat(500) }).title.length, 60);
  assert.equal(planOf({ kind: "podium", place: 3 }).place, 3);
  assert.equal(planOf({ kind: "podium", place: 9 }).place, 3);
  assert.equal(planOf({ kind: "podium", place: "junk" }).place, 1);
  assert.notEqual(planOf({ kind: "goal" }, 0).mirror, planOf({ kind: "goal" }, 1).mirror, "the camera's side alternates too");
});

test("celebrate: one at a time: a second cut scene waits for the first, with a gap between them", async () => {
  const s = rig();
  const a = s.d.push({ kind: "goal", title: "A" }), b = s.d.push({ kind: "win", title: "B" });
  assert.deepEqual(s.log, ["+big:A"]);
  assert.equal(s.d.waiting(), 1);
  s.run(ROUTINES[routineOf("goal", 0)].ms - 1);
  assert.deepEqual(s.log, ["+big:A"], "it runs its whole length");
  s.run(1);
  assert.deepEqual(s.log, ["+big:A", "-A:done"]);
  s.run(260 + GAP_MS - 1);
  assert.equal(s.log.length, 2, "the next one waits until the first has left, and a gap more");
  s.run(1);
  assert.deepEqual(s.log, ["+big:A", "-A:done", "+big:B"]);
  assert.deepEqual(await a, { shown: true, skipped: false, why: "done" });
  s.run(10_000);
  assert.deepEqual(await b, { shown: true, skipped: false, why: "done" });
  assert.equal(s.d.current(), null);
});

test("celebrate: the same cut scene asked for twice shows once; more than the queue holds drops the oldest waiting", async () => {
  const s = rig();
  s.d.push({ kind: "goal", title: "A" });
  assert.deepEqual(await s.d.push({ kind: "goal", title: "A" }), { shown: false, skipped: false, why: "duplicate" });
  const waiting = [];
  for (let i = 0; i < MAX_WAITING + 1; i++) waiting.push(s.d.push({ kind: "win", title: `W${i}` }));
  assert.equal(s.d.waiting(), MAX_WAITING);
  assert.deepEqual(await waiting[0], { shown: false, skipped: false, why: "crowded" }, "the oldest waiting one goes");
  assert.deepEqual(await s.d.push({ kind: "win", title: `W${MAX_WAITING}` }), { shown: false, skipped: false, why: "duplicate" }, "the newest is kept (the win after the goal)");
  s.run(60_000);
  assert.deepEqual(s.log.filter((l) => l.startsWith("+")), ["+big:A", ...Array.from({ length: MAX_WAITING }, (_, i) => `+big:W${i + 1}`)]);
});

test("celebrate: a small pop shows for about 1.2 s; behind a cut scene it is dropped; a cut scene cuts a small pop short", async () => {
  const s = rig();
  const a = s.d.push({ kind: "point", title: "p1" });
  assert.deepEqual(s.log, ["+small:p1"]);
  s.run(SMALL_MS);
  assert.deepEqual(s.log, ["+small:p1", "-p1:done"]);
  s.run(1000);
  assert.deepEqual(await a, { shown: true, skipped: false, why: "done" });
  // a cut scene showing: a small pop is stale by the time it could show
  s.d.push({ kind: "goal", title: "G" });
  assert.deepEqual(await s.d.push({ kind: "point", title: "p2" }), { shown: false, skipped: false, why: "busy" });
  s.run(10_000);
  // a small pop showing: a cut scene cuts it short and follows it
  const p3 = s.d.push({ kind: "point", title: "p3" });
  s.run(100);
  const win = s.d.push({ kind: "win", title: "W" });
  assert.equal(s.log.at(-1), "-p3:cut");
  assert.deepEqual(await s.d.push({ kind: "point", title: "p4" }), { shown: false, skipped: false, why: "busy" }, "and nothing small waits behind it");
  s.run(200 + GAP_MS);
  assert.equal(s.log.at(-1), "+big:W");
  assert.equal((await p3).why, "cut");
  s.run(10_000);
  assert.equal((await win).shown, true);
});

test("celebrate: a newer small pop takes an older one's place once that one has had its moment; only the newest waits", async () => {
  const s = rig();
  s.d.push({ kind: "point", title: "p1" });
  s.run(100);
  const p2 = s.d.push({ kind: "basket", title: "p2" }), p3 = s.d.push({ kind: "save", title: "p3" });
  assert.deepEqual(await p2, { shown: false, skipped: false, why: "replaced" });
  s.run(SMALL_MIN_MS - 100 - 1);
  assert.deepEqual(s.log, ["+small:p1"], "the one showing keeps its minimum");
  s.run(1);
  assert.deepEqual(s.log, ["+small:p1", "-p1:cut"]);
  s.run(200 + GAP_MS);
  assert.deepEqual(s.log, ["+small:p1", "-p1:cut", "+small:p3"]);
  s.run(SMALL_MS + 400);
  assert.deepEqual(await p3, { shown: true, skipped: false, why: "done" });
  // one that has already been up long enough leaves at once
  s.d.push({ kind: "point", title: "p5" });
  s.run(SMALL_MIN_MS + 50);
  s.d.push({ kind: "point", title: "p6" });
  s.run(0);
  assert.equal(s.log.at(-1), "-p5:cut");
});

test("celebrate: a cut scene is skipped by a press, but not inside its grace time, and a small pop never is", async () => {
  const s = rig();
  const a = s.d.push({ kind: "strike", title: "S" });
  s.run(SKIP_GRACE_MS - 1);
  assert.equal(s.d.skip(), false, "the press that bowled the strike doesn't skip it");
  assert.equal(s.live.size, 1);
  s.run(1);
  assert.equal(s.d.skip(), true);
  assert.equal(s.d.skip(), false, "once");
  assert.equal(s.log.at(-1), "-S:skip");
  s.run(260 + GAP_MS);
  assert.deepEqual(await a, { shown: true, skipped: true, why: "skip" });
  assert.equal(s.d.current(), null);
  s.d.push({ kind: "point", title: "p" });
  s.run(SKIP_GRACE_MS + 50);
  assert.equal(s.d.skip(), false);
  assert.equal(s.d.skip(true), false);
  assert.equal(s.live.size, 1);
  // a skipped scene lets the next one in
  s.run(5000);
  s.d.push({ kind: "goal", title: "G1" });
  const g2 = s.d.push({ kind: "goal", title: "G2" });
  s.run(SKIP_GRACE_MS);
  s.d.skip();
  s.run(260 + GAP_MS);
  assert.equal(s.log.at(-1), "+big:G2");
  s.d.clear();
  s.run(1000);
  assert.equal((await g2).why, "cut");
  assert.equal(s.d.current(), null);
});

test("celebrate: which presses skip: a fresh key does; a held key repeating, a modifier alone and typing in a box don't", () => {
  assert.equal(skipsOn({ key: " ", repeat: false, target: { tagName: "CANVAS" } }), true);
  assert.equal(skipsOn({ key: "Escape", target: { tagName: "BODY" } }), true);
  assert.equal(skipsOn({ key: "w", repeat: true, target: { tagName: "CANVAS" } }), false, "still running forward");
  for (const key of ["Shift", "Control", "Alt", "Meta", "Tab"]) assert.equal(skipsOn({ key, target: { tagName: "BODY" } }), false, key);
  assert.equal(skipsOn({ key: "a", target: { tagName: "INPUT" } }), false);
  assert.equal(skipsOn({ key: "a", target: { tagName: "textarea" } }), false);
  assert.equal(skipsOn({ key: "a", target: { tagName: "DIV", isContentEditable: true } }), false);
  assert.equal(skipsOn(null), false);
});

test("celebrate: nothing queues behind a hidden tab, and a stage that throws doesn't stall the queue", async () => {
  const hidden = rig({ hidden: true });
  assert.deepEqual(await hidden.d.push({ kind: "win" }), { shown: false, skipped: false, why: "hidden" });
  assert.equal(hidden.log.length, 0);
  let t = 0;
  const timers = [];
  const shown = [];
  const errors = console.error;
  console.error = () => {};
  try {
    const d = createDirector({ now: () => t, later: (fn, ms) => timers.push({ at: t + ms, fn }), cancel: () => {}, show: (item) => { shown.push(item.title); throw new Error("no canvas"); } });
    d.push({ kind: "goal", title: "A" });
    const b = d.push({ kind: "goal", title: "B" });
    while (timers.length) {
      timers.sort((x, y) => x.at - y.at);
      const next = timers.shift();
      t = next.at;
      next.fn();
    }
    assert.deepEqual(shown, ["A", "B"]);
    assert.equal((await b).shown, true);
  } finally {
    console.error = errors;
  }
});

test("celebrate: the camera eases along its path and holds at both ends", () => {
  const path = [[0, -0.5, 0.3, 1.3], [1000, 0.5, 0.1, 0.9], [2000, 0, 0.06, 1]];
  assert.deepEqual(camAt(path, -5), [-0.5, 0.3, 1.3]);
  assert.deepEqual(camAt(path, 0), [-0.5, 0.3, 1.3]);
  assert.deepEqual(camAt(path, 9999), [0, 0.06, 1]);
  const mid = camAt(path, 500);
  assert.ok(Math.abs(mid[0]) < 1e-9 && Math.abs(mid[1] - 0.2) < 1e-9 && Math.abs(mid[2] - 1.1) < 1e-9);
  const out = [0, 0, 0];
  assert.equal(camAt(path, 1000, out), out, "it writes into the array given (no garbage per frame)");
  assert.deepEqual(out, [0.5, 0.1, 0.9]);
});

test("celebrate: flashes never pass three a second, however fast the scenes come", () => {
  const ok = createFlashGate();
  const times = [];
  for (let t = 0; t <= 10_000; t += 16) if (ok(t)) times.push(t);
  for (let i = 0; i < times.length; i++) assert.ok(times.filter((x) => x >= times[i] && x < times[i] + 1000).length <= 3);
  assert.ok(FLASH_GAP_MS >= 334);
  assert.ok(times.length > 5, "but they do pass");
  // the page has one flash element a scene, and only the gate lets it in
  const src = read("js/engine/celebrate.js");
  assert.equal(src.match(/cel-flash/g).length, 1);
  assert.match(src, /if \(flashOk\(now\)\) stage\.append\(el\("div", "cel-flash"\)\)/);
});

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

test("celebrate: its words meet WCAG AA on their own plate; every font size keeps the text floor; no pink; reduced motion stills it", () => {
  const css = read("css/celebrate.css");
  const v = (name) => css.match(new RegExp(`--cel-${name}: (#[0-9a-f]{6})`))[1];
  for (const name of ["title", "text", "hint"]) assert.ok(contrast(v(name), v("plate")) >= 4.5, `${name} on the plate: ${contrast(v(name), v("plate")).toFixed(1)}:1`);
  assert.match(css, /\.cel-pop \{[^}]*background: var\(--cel-plate\)/);
  assert.match(css, /\.cel-stage \.cel-words \{[^}]*background: var\(--cel-plate\)/);
  assert.ok(contrast("#0b0f16", "#c6f000") >= 4.5 && contrast("#0b0f16", "#ffc94a") >= 4.5 && contrast("#0b0f16", "#e9edf5") >= 4.5, "the podium's numbers");
  for (const m of css.matchAll(/font-size: ([^;]+);/g)) assert.match(m[1], /^max\(var\(--text-floor, 14px\), /, m[0]);
  assert.doesNotMatch(css, /ff2bd6|ff4fd8|hotpink|#f0f\b|magenta/i);
  assert.match(css, /\.cel-pop \{[^}]*pointer-events: none/, "the small pop takes no input");
  assert.match(css, /prefers-reduced-motion: reduce[^}]*\{\s*\.cel, \.cel \* \{ animation: none !important; transition: none !important/);
  assert.match(css, /html\.motion-off \.cel, html\.motion-off \.cel \* \{ animation: none !important/);
});

test("celebrate: the module drags nothing in: no static import, its helpers load on first use, and it loads with no page", async () => {
  const src = read("js/engine/celebrate.js");
  assert.doesNotMatch(src, /^\s*import\s[^(]/m, "no static import");
  assert.doesNotMatch(src, /^export .* from /m);
  const lazy = [...src.matchAll(/import\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(lazy)].sort(), ["../sfx.js", "./sendy2d.js", "./sendy3d.js"]);
  // the 3D Sendy stands alone too (the realm, golf and the sports don't get the app's bundle through him)
  assert.doesNotMatch(read("js/engine/sendy3d.js"), /^\s*import\s/m);
  // the listeners that skip only listen: the game under the scene still gets every key and click
  assert.equal(src.match(/addEventListener\(/g).length, 2);
  for (const m of src.matchAll(/addEventListener\("(\w+)",[^\n]*/g)) assert.match(m[0], /\{ capture: true, passive: true \}/, m[1]);
  assert.doesNotMatch(src, /preventDefault|stopPropagation|stopImmediatePropagation/);
  // words go in as text, never as markup (a title may carry a player's handle)
  assert.doesNotMatch(src, /innerHTML: (?!TROPHY)/);
  assert.doesNotMatch(src, /\.innerHTML\s*=/);
  // with no page (this test, the server) it is a no-op that still answers
  assert.deepEqual(await celebrate({ kind: "win" }), { shown: false, skipped: false, why: "no page" });
});

test("celebrate: every game and world activity celebrates its moments through the kit, none with a scene of its own", () => {
  // each game's page or module, and what it celebrates
  const through = {
    "js/sports/main.js": "a goal, a strike, a home run, a touchdown, a save",
    "js/golf/main.js": "a hole-in-one, an eagle, a birdie, a par",
    "js/racing/main.js": "a best lap, the finish",
    "js/skiing/main.js": "a best time, the finish",
    "js/surfing/main.js": "a great wave, the heat won",
    "js/results/sheet.js": "the player's own result, once, for every game",
    "js/meta/colosseum/install.js": "a knockout, a round, the fight",
    "js/meta/circuit/index.js": "a lap record, a race",
    "js/meta/ski/hud.js": "a trick, on skis, a board, a bike, a moto, an ATV",
    "js/meta/surf/index.js": "a ride",
    "js/meta/jetski/course.js": "the course's finish",
    "js/meta/peak/index.js": "the Spire's summit",
    "js/meta/rings.js": "a sky ring won",
    "js/meta/sea/treasure.js": "a sunken chest",
    "js/meta/tour.js": "a stop, and the Grand Tour's end",
    "js/meta/xmas.js": "a Sendmas present",
    "js/meta/uxp.js": "a level-up",
    "js/meta/fun/quirks.js": "the Quirk Hunt",
    "js/meta/fun/front-kinds.js": "the mini-games",
    "js/state.js": "the daily quests' bonus",
  };
  for (const [file, what] of Object.entries(through)) {
    const src = read(file);
    assert.match(src, /import \{ celebrate( as \w+)?[^}]*\} from "(\.\.?\/)+engine\/celebrate\.js";/, `${file} (${what}) imports the kit`);
    assert.match(src, /\b(celebrate|cheer)\(/, `${file} (${what}) calls it`);
  }
});
