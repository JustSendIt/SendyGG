/**
 * The auto lag handler's new look (meta/engine.js applyTier: the render scale, so the canvas's size) goes in before a
 * frame is drawn, never after: a canvas resized after its draw is wiped, and the screen showed a black frame (the World
 * Kit's editor, adding and recolouring pieces, set it off; tools/kit-stress.js counts them in a browser).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { LADDER, createAutoQuality, pixelRatio } from "../../public/js/meta/perf.js";
import { FULL } from "../../public/js/vr/govern.js";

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
function levels(device, quality = null) {
  const part = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  const did = [], renderer = { shadowMap: { enabled: true }, getPixelRatio: () => 1, setPixelRatio: (k) => did.push(`dots ${k}`) }, SEE = { on: false };
  const box = {
    LADDER, createAutoQuality, pixelRatio, MAX_PR: 3, Math, Set, SEE, renderer, quality, did, devicePixelRatio: 1, addEventListener() {},
    lightChip: () => device !== "computer", standalone: () => device === "headset", navigator: { deviceMemory: /small|headset/.test(device) ? 2 : 8, hardwareConcurrency: 8 },
    THREE: { Vector2: class {}, WebGLRenderTarget: class {}, HalfFloatType: 1 }, bloom: { enabled: true }, composer: { renderTarget1: { samples: 4, dispose: () => did.push("target") }, renderTarget2: { samples: 4, dispose() {} } },
    resize: () => did.push("canvas"), pacer: { auto: "auto" }, nextStep: 5,
  };
  runInNewContext(`${part("const TIERS = {", "export function createEngine(")}
    ${part("  const coarse = lightChip();", "  const size = new THREE.Vector2(1, 1);")}
    const samplesOf = (t) => TIERS[t].msaa;
    ${part("  const shadowListeners = new Set()", "  const onResize = ")}
    applyTier();
    shadowListeners.add((n) => did.push("shadow " + n)), lookListeners.add((L) => did.push("dist " + L.dist));
    it = { wear, look: () => lookNow(), tier: () => tier, steps, base, pin: (n) => ((pinned = tier = n), applyTier(true)), next: () => nextStep, go: (i) => ((step = i), (tier = tierOf(i)), applyTier()) };`, box);
  did.length = 0;
  return { ...box.it, did, SEE, renderer, pacer: box.pacer, since: () => did.splice(0).join(", ") };
}

test("engine: a headset is no weak phone: its browser calls it small, and it has its shadows all the same", () => {
  assert.deepEqual(["computer", "phone", "small phone", "headset"].map((d) => levels(d).base), [3, 2, 1, 2]);
  const h = levels("headset");
  // (however slow its page is: no step of Auto's is without them, or every shader would be another in VR)
  for (let i = 0; i < h.steps; i++) h.go(i), assert.ok(h.renderer.shadowMap.enabled && h.tier() === 2, `step ${i}`);
  assert.ok(h.steps >= 4);
  const p = levels("phone");
  p.go(p.steps - 1), assert.deepEqual([p.tier(), p.renderer.shadowMap.enabled], [1, false], "a phone goes all the way down");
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
  h.wear(null), h.wear({ ...FULL[1], tier: 1 }), assert.deepEqual([h.tier(), h.renderer.shadowMap.enabled], [1, false]);
  h.wear(null), h.since(), h.wear({ ...FULL[1], tier: 3 }), assert.equal(h.since(), "shadow 2048, dist 1"), assert.equal(h.tier(), 3);
  // (in the middle of a visit they never do: the picture would stand still for it)
  h.wear({ ...FULL[1], tier: 1 }), assert.ok(h.renderer.shadowMap.enabled);
  h.SEE.on = false, h.wear(null);
  assert.equal(h.pacer.auto?.step, 2, "Auto begins anew"), assert.equal(h.tier(), 2), assert.match(h.since(), /dots .*canvas/);
  h.wear(null), assert.equal(h.since(), "", "nothing to take off");
});

test("engine: a quality you've picked stays as it is, in a headset too", () => {
  const h = levels("computer", "low");
  h.SEE.on = true;
  h.wear({ ...FULL[2], tier: 3 }), assert.deepEqual([h.tier(), h.since(), h.pacer.auto], [1, "", null]);
  h.pin(4), assert.match(h.since(), /shadow 4096, dist 1/);
});
