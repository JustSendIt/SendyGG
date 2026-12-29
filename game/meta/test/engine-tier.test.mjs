/**
 * The auto lag handler's new look (meta/engine.js applyTier: the render scale, so the canvas's size) goes in before a
 * frame is drawn, never after: a canvas resized after its draw is wiped, and the screen showed a black frame (the World
 * Kit's editor, adding and recolouring pieces, set it off; tools/kit-stress.js counts them in a browser).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createAuto, crisp, fullOf } from "../../public/js/meta/auto.js";
import { LADDER, pixelRatio } from "../../public/js/meta/perf.js";
import { FULL } from "../../public/js/vr/govern.js";
import { Matrix4, Vector4 } from "three";

const src = readFileSync(new URL("../../public/js/meta/engine.js", import.meta.url), "utf8");

test("engine: a new look from the lag handler is applied before the frame is drawn, never after it", () => {
  const start = src.indexOf("function render(dt, flat = false) {");
  assert.ok(start > 0, "engine.js has render(dt, flat)");
  const body = src.slice(start, src.indexOf("\n  }\n", start));
  const apply = body.indexOf("applyTier()"), draw = body.indexOf("composer.render(");
  assert.ok(draw > 0, "render draws through the composer");
  assert.ok(apply > 0 && apply < draw, "applyTier() comes before composer.render() in render()");
  assert.equal(body.indexOf("applyTier()", draw), -1, "nothing resizes the canvas after the draw");
});

/** The engine's own levels, run by themselves: a device ("computer", "phone", "small phone", "headset") and what was made anew for it. */
function levels(device, quality = null, dpr = 1) {
  const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  let ratio = 0;
  const did = [], sun = { isLight: true, castShadow: true, shadow: { matrix: new Matrix4() } }, renderer = { shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false }, getPixelRatio: () => ratio, setPixelRatio: (k) => (did.push(`dots ${k}`), (ratio = k)) }, SEE = { on: false };
  const box = {
    LADDER, createAuto, crisp, fullOf, pixelRatio, MAX_PR: 3, Math, Set, SEE, renderer, quality, did, devicePixelRatio: dpr, location: { pathname: "/world" }, screen: { width: 800, height: 600 }, addEventListener() {},
    lightChip: () => device !== "computer", standalone: () => device === "headset", navigator: { deviceMemory: /small|headset/.test(device) ? 2 : 8, hardwareConcurrency: 8 },
    THREE: { Vector2: class {}, Matrix4, WebGLRenderTarget: class {}, HalfFloatType: 1 }, scene: { traverse: (fn) => [{}, sun].forEach(fn) }, bloom: { enabled: true }, composer: { renderTarget1: { samples: 4, dispose: () => did.push("target") }, renderTarget2: { samples: 4, dispose() {} } },
    resize: (anew) => anew && did.push("canvas"), pacer: { auto: "auto" }, nextStep: 5,
  };
  runInNewContext(`${part("const TIERS = {", "export function createEngine(")}
    ${part("  const coarse = lightChip();", "  const size = new THREE.Vector2(1, 1);")}
    const samplesOf = (t) => TIERS[t].msaa;
    ${part("  const shadowListeners = new Set()", "  const onResize = ")}
    applyTier();
    shadowListeners.add((n) => did.push("shadow " + n)), lookListeners.add((L) => did.push("dist " + L.dist));
    it = { wear, size: () => shadowNow, look: () => lookNow(), tier: () => tier, steps: fullOf(base, standalone()).length, base, pin: (n) => ((pinned = tier = n), applyTier(true)), next: () => nextStep, go: (i, scale = 1) => ((auto0 = { scale, ...fullOf(base, standalone())[i] }), (tier = auto0.tier), applyTier()) };`, box);
  did.length = 0;
  return { ...box.it, did, sun, SEE, renderer, pacer: box.pacer, since: () => did.splice(0).join(", ") };
}

test("engine: a headset is no weak phone: its browser calls it small, and it has its shadows all the same", () => {
  assert.deepEqual(["computer", "phone", "small phone", "headset"].map((d) => levels(d).base), [3, 2, 1, 2]);
  const h = levels("headset");
  // (however slow its page is: no step of Auto's is without them, or every shader would be another in VR)
  for (let i = 0; i < h.steps; i++) h.go(i), assert.ok(h.renderer.shadowMap.enabled && h.tier() === 2, `step ${i}`);
  assert.ok(h.steps >= 4);
  const p = levels("phone");
  p.go(p.steps - 1), assert.deepEqual([p.tier(), p.size()], [1, 0], "a phone goes all the way down");
});

test("engine: in a headset it wears what the headset can hold: the page's own picture is left alone, and is back after", () => {
  const h = levels("headset");
  h.SEE.on = true;
  h.wear({ ...FULL[0], tier: 2 });
  assert.equal(h.pacer.auto, null, "Auto rests"), assert.equal(h.next(), -1, "and what it had just thought of is no matter");
  assert.equal(h.since(), "shadow 1024, dist 1", "nothing of the page's picture is made anew");
  assert.deepEqual({ ...h.look() }, { ...LADDER[0], ...FULL[0], tier: 2 });
  h.wear({ ...FULL[3], tier: 2 }), assert.equal(h.since(), "shadow 512, dist 0.8");
  // (another level, picked for a place before you're in it: its shadows come or go with it)
  h.wear(null), h.wear({ ...FULL[1], tier: 1 }), assert.deepEqual([h.tier(), h.size()], [1, 0]);
  h.wear(null), h.since(), h.wear({ ...FULL[1], tier: 3 }), assert.equal(h.since(), "shadow 2048, dist 1"), assert.equal(h.tier(), 3);
  // (in the middle of a visit too: they only fall asleep, and no shader is made anew)
  h.wear({ ...FULL[1], tier: 1 }), assert.ok(h.renderer.shadowMap.enabled && !h.renderer.shadowMap.autoUpdate), h.since();
  h.SEE.on = false, h.wear(null);
  assert.equal(h.pacer.auto?.step, 0, "Auto begins anew"), assert.equal(h.tier(), 2), assert.equal(h.since(), "shadow 1024, dist 1", "with the picture it had: its canvas is as it was");
  h.wear(null), assert.equal(h.since(), "", "nothing to take off");
});

test("engine: shadows that go fall asleep: the shaders keep theirs, nothing is thrown, and there's none to be seen", () => {
  const c = levels("computer"), { shadowMap } = c.renderer, last = c.steps - 1;
  const at = (x, y, z) => new Vector4(x, y, z, 1).applyMatrix4(c.sun.shadow.matrix), said = () => c.since().split(", ").filter((t) => t.startsWith("shadow"));
  c.sun.shadow.matrix.makeScale(0.01, 0.01, 0.01);
  c.go(4), assert.deepEqual([c.size(), shadowMap.autoUpdate, said()], [1024, true, ["shadow 1024"]]);
  c.go(5), assert.equal(c.tier(), 3), assert.deepEqual([c.size(), shadowMap.enabled, shadowMap.autoUpdate], [0, true, false]);
  assert.deepEqual(said(), [], "the lights aren't told: they go on casting, for the shaders' sake");
  // (three.js looks a shadow up only from 0 to 1 across its box: getShadow()'s inFrustum)
  for (const p of [[0, 0, 0], [50, 3, -700], [-1e4, 900, 1e4]]) assert.deepEqual(at(...p).toArray(), [-1, -1, 0, 1]);
  c.go(last), assert.deepEqual([c.tier(), c.size(), shadowMap.enabled, shadowMap.autoUpdate, said()], [1, 0, true, false, []], "all the way down");
  shadowMap.needsUpdate = false;
  c.go(0), assert.deepEqual([c.size(), shadowMap.autoUpdate, shadowMap.needsUpdate, said()], [2048, true, true, ["shadow 2048"]], "awake: thrown anew there and then");
  // (picked by yourself: the same. Shaders made without any get them when you ask for it, and in VR only then)
  c.pin(1), assert.deepEqual([c.size(), shadowMap.enabled, shadowMap.autoUpdate], [0, true, false]), c.pin(2), assert.deepEqual([c.size(), shadowMap.autoUpdate], [1024, true]);
  const low = levels("computer", "low");
  assert.deepEqual([low.size(), low.renderer.shadowMap.enabled, low.renderer.shadowMap.autoUpdate], [0, false, true], "there from the start: made without");
  low.pin(3), assert.deepEqual([low.size(), low.renderer.shadowMap.enabled], [2048, true]);
});

test("engine: a quality you've picked stays as it is, in a headset too", () => {
  const h = levels("computer", "low");
  h.SEE.on = true;
  h.wear({ ...FULL[2], tier: 3 }), assert.deepEqual([h.tier(), h.since(), h.pacer.auto], [1, "", null]);
  h.pin(4), assert.match(h.since(), /shadow 4096, dist 1/);
});

test("engine: a step that leaves the picture as sharp as it was doesn't make its canvas anew, and every level looks clean", () => {
  const h = levels("computer", null, 2);
  h.go(1), assert.equal(h.since(), "shadow 2048, dist 1", "only its shadows come less often"), h.go(3), assert.equal(h.since(), "shadow 1024, dist 0.8");
  h.go(3, 0.75), assert.match(h.since(), /^shadow 1024, dist 0.8, dots 1.5, canvas$/);
  // (dots a px: a computer's plain screen, a fine one, a phone's)
  const of = (level, dpr) => (levels("computer", level, dpr).renderer.getPixelRatio());
  assert.deepEqual(["low", "medium", "high", "ultra"].map((l) => of(l, 1)), [1, 1, 1, 1], "a plain screen has all of its own dots, whatever the level");
  assert.deepEqual(["low", "medium", "high", "ultra"].map((l) => +of(l, 2).toFixed(3)), [1.225, 1.45, 2, 2]);
  assert.deepEqual(["low", "medium", "high", "ultra"].map((l) => +of(l, 3).toFixed(3)), [1.45, 1.9, 2.25, 3]);
});
