// A headset's browser that calls itself a touch screen: in VR the page's styles answer as its scripts do, that nobody touches
// it, and are as they were again afterwards (public/js/vr/untouched.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createUntouched, untouched } from "../../public/js/vr/untouched.js";

const css = new URL("../../public/css/", import.meta.url);
/** A condition as a screen answers it: w × h, and whether it's a touch screen. */
const holds = (asks, { w, h, touch }) =>
  asks.split(",").some((one) =>
    one.split(/\band\b/).every((bit) => {
      const [, what, say] = /\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)/.exec(bit) ?? assert.fail(`what does "${bit}" ask?`);
      if (what === "pointer") return say === (touch ? "coarse" : "fine");
      if (what === "orientation") return say === (w > h ? "landscape" : "portrait");
      if (what === "hover") return say === (touch ? "none" : "hover");
      const px = Number.parseFloat(say), v = what.endsWith("width") ? w : what.endsWith("height") ? h : assert.fail(`what is ${what}?`);
      return what.startsWith("max") ? v <= px : v >= px;
    }),
  );

test("vr: every style that asks for a touch screen answers in VR as it does on a computer, at any size", () => {
  const asks = new Set();
  for (const f of readdirSync(css).filter((x) => x.endsWith(".css"))) for (const [, q] of readFileSync(new URL(f, css), "utf8").matchAll(/@media([^{]*)\{/g)) if (/pointer/.test(q)) asks.add(q.replace(/\/\*.*?\*\//g, "").trim());
  assert.ok(asks.size > 30, `${asks.size} of them`);
  for (const q of asks) {
    assert.doesNotMatch(untouched(q), /pointer/, q);
    for (const [w, h] of [[360, 640], [390, 844], [700, 720], [844, 390], [1024, 640], [1024, 1366], [1280, 800], [1920, 1080]]) assert.equal(holds(untouched(q), { w, h, touch: true }), holds(q, { w, h, touch: false }), `${q} at ${w}×${h}`);
  }
  assert.equal(untouched("(max-width: 760px)"), "(max-width: 760px)", "what asks nothing of a finger stays");
});

/** A page with sheets, as far as it's asked. */
function page(...sheets) {
  const heard = [], of = (rules) => ({ cssRules: rules });
  const rule = (mediaText, inside = []) => ({ type: 4, media: { mediaText }, cssRules: inside });
  return { rule, of, styleSheets: sheets, addEventListener: (e, f, c) => heard.push([e, f, c]), removeEventListener: (e, f) => heard.splice(heard.findIndex((x) => x[1] === f), 1), heard };
}

test("vr: the sheets there are, and each that comes later, are told; all of them are as they were when you leave", () => {
  const d = page(), plain = { type: 1, selectorText: ".a", get media() { assert.fail("a plain rule is passed by"); } };
  const deep = d.rule("(pointer: coarse)"), a = d.of([plain, d.rule("(max-width: 760px), (pointer: coarse)"), { type: 12, cssRules: [deep] }, d.rule("(max-width: 500px)")]);
  const closed = { get cssRules() { throw new Error("another site's"); } };
  d.styleSheets.push(a, closed);
  const u = createUntouched({ doc: d });
  assert.equal(u.update(), 2);
  assert.deepEqual([a.cssRules[1].media.mediaText, deep.media.mediaText, a.cssRules[3].media.mediaText], ["(max-width: 760px), (max-width: 0px)", "(max-width: 0px)", "(max-width: 500px)"]);
  assert.equal(u.update(), 0, "nothing new: nothing done");
  // a panel's own, which comes with its first opening
  const b = d.of([d.rule("(pointer: fine)")]);
  d.styleSheets.push(b);
  assert.deepEqual(d.heard.map(([e, , c]) => [e, c]), [["load", true]]);
  d.heard[0][1]({ target: { tagName: "IMG" } }), assert.equal(b.cssRules[0].media.mediaText, "(pointer: fine)", "a picture is no sheet");
  d.heard[0][1]({ target: { tagName: "LINK" } }), assert.equal(b.cssRules[0].media.mediaText, "(min-width: 0px)");
  u.dispose();
  assert.deepEqual([a.cssRules[1].media.mediaText, deep.media.mediaText, b.cssRules[0].media.mediaText, d.heard.length], ["(max-width: 760px), (pointer: coarse)", "(pointer: coarse)", "(pointer: fine)", 0]);
  d.styleSheets.push(d.of([d.rule("(pointer: coarse)")]));
  assert.equal(u.update(), 0, "after you've left, nothing more");
});

test("vr: a screen that's no touch screen is left alone", () => {
  const d = page();
  d.styleSheets.push(d.of([d.rule("(pointer: coarse)")]));
  const u = createUntouched({ doc: d, on: false });
  assert.equal(u.update(), 0), assert.equal(d.heard.length, 0), u.dispose();
  assert.equal(d.styleSheets[0].cssRules[0].media.mediaText, "(pointer: coarse)");
});
