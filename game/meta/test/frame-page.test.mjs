// What a frame may ask of the page (public/js/onpage.js), and what it needn't work out again. Everything a world draws
// runs 60 to 120 times a second, on a headset with a quarter of a computer's speed: a frame that asks the page how big
// something is makes the browser lay all of it out anew.
//   node --test game/meta/test/frame-page.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const PUB = new URL("../../public/", import.meta.url).pathname;

/** A page of a few elements, and a MutationObserver over it that tells what changed when it's asked. */
function page() {
  const asked = { n: 0 }, list = [], told = [];
  const el = (cls = "") => {
    const attrs = new Map([["class", cls]]);
    const set = (k, v) => { const was = attrs.get(k) ?? null; if (v === null) attrs.delete(k); else attrs.set(k, v); told.push({ type: "attributes", target: e, attributeName: k, oldValue: was }); };
    let text = "", hidden = false;
    const e = {
      nodeType: 1, writes: 0, getAttribute: (k) => attrs.get(k) ?? null,
      get textContent() { return text; }, set textContent(v) { e.writes++, (text = v), told.push({ type: "childList", addedNodes: [{ nodeType: 3 }], removedNodes: [] }); },
      get hidden() { return hidden; }, set hidden(v) { e.writes++, (hidden = v), set("hidden", v ? "" : null); },
      classList: { contains: (c) => (attrs.get("class") ?? "").split(" ").includes(c), toggle(c, on) { e.writes++; const all = new Set((attrs.get("class") ?? "").split(" ").filter(Boolean)); on ? all.add(c) : all.delete(c); set("class", [...all].join(" ")); } },
    };
    return e;
  };
  globalThis.document = { querySelector(sel) { asked.n++; return list.find((e) => sel.split(", ").some((s) => e.classList.contains(s.slice(1)))) ?? null; } };
  globalThis.MutationObserver = class { observe() {} takeRecords() { return told.splice(0); } };
  return { asked, el, put(e) { list.push(e), told.push({ type: "childList", addedNodes: [e], removedNodes: [] }); }, take(e) { list.splice(list.indexOf(e), 1), told.push({ type: "childList", addedNodes: [], removedNodes: [e] }); } };
}

test("a frame's page: an answer is kept until something changes, and a change in the same moment counts", async () => {
  const P = page(), { firstOf, onPage } = await import("../../public/js/onpage.js");
  assert.equal(onPage(".modal"), false);
  for (let i = 0; i < 50; i++) onPage(".modal");
  assert.equal(P.asked.n, 1, "asked once, not every time");
  const dlg = P.el("dlg");
  P.put(dlg);
  assert.equal(onPage(".modal"), false);
  dlg.classList.toggle("modal", true);
  assert.equal(onPage(".modal"), true, "seen in the very same moment");
  assert.equal(firstOf(".modal"), dlg);
  const n = P.asked.n;
  dlg.textContent = "Hello";
  assert.equal(onPage(".modal"), true);
  assert.equal(P.asked.n, n, "words alone change no answer");
  P.take(dlg);
  assert.equal(onPage(".modal"), false, "gone is gone");
});

test("a frame's page: the same thing is never written twice", async () => {
  const P = page(), { flag, hide, mark, put } = await import("../../public/js/onpage.js"), e = P.el("score");
  for (let i = 0; i < 9; i++) put(e, "3"), hide(e, false), flag(e, "on", true);
  assert.equal(e.writes, 2, "its words once and its class once: it was never hidden");
  let marks = 0;
  const arms = { dataset: new Proxy({}, { set: (t, k, v) => (marks++, (t[k] = v), true) }) };
  for (const v of ["0", "0", "0", "1", "1", "0"]) mark(arms, "low", v);
  assert.deepEqual([arms.dataset.low, marks], ["0", 3], "a mark on it, each time it's another one");
  put(e, "4"), hide(e, true), flag(e, "on", false);
  assert.deepEqual([e.textContent, e.hidden, e.classList.contains("on")], ["4", true, false]);
});

test("a frame's page: how big something is gets measured once, and again only when it has changed", async () => {
  let asks = 0, tell = null, tall = 300;
  globalThis.ResizeObserver = class { constructor(f) { tell = f; } observe() {} };
  const { sizeOf } = await import("../../public/js/onpage.js"), el = { get clientWidth() { return asks++, 400; }, get clientHeight() { return tall; } };
  for (let i = 0; i < 60; i++) assert.equal(sizeOf(el).h, 300);
  assert.equal(asks, 1);
  tall = 200;
  tell([{ target: el }]);
  assert.deepEqual([sizeOf(el).w, sizeOf(el).h, asks], [400, 200, 2]);
});

test("a frame's page: a world's frames ask the engine how big the view is (eng.w, eng.h), never its canvas", () => {
  const bad = [], walk = (dir) => {
    for (const f of readdirSync(PUB + dir, { withFileTypes: true })) {
      const at = `${dir}/${f.name}`;
      if (f.isDirectory()) walk(at);
      else if (f.name.endsWith(".js")) readFileSync(PUB + at, "utf8").split("\n").forEach((line, i) => { if (/(canvas|domElement|layer)\.client(Width|Height)/.test(line.replace(/\/\*.*|\/\/.*/, ""))) bad.push(`${at}:${i + 1}`); });
    }
  };
  walk("js/meta"), walk("js/vr"), walk("js/golf"), walk("js/sports"), walk("js/racing"), walk("js/skiing"), walk("js/surfing"), walk("js/climbing");
  assert.deepEqual(bad, []);
});

test("Send Royale: the lawn's window, most of it copied from the last one, is what the island says everywhere", async () => {
  delete globalThis.MutationObserver;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "getImageData" || k === "createImageData" ? (...q) => { const [w, h] = q.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => ({ addColorStop() {}, width: 9 })), set: (o, k, v) => ((o[k] = v), true) });
  const blank = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 }); // (its pictures come out blank)
  globalThis.window ??= globalThis, (globalThis.addEventListener ??= () => {}), (globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} })), (globalThis.location ??= { search: "", href: "http://localhost/" });
  globalThis.document = { createElement: blank, createElementNS: blank, addEventListener() {}, querySelector: () => null };
  const THREE = await import("three");
  const { catalogueOf, createIsland } = await import("../../public/js/meta/royale/map.js"), { planOf } = await import("../../public/js/meta/royale/streets.js"), { createWild } = await import("../../public/js/meta/royale/wild.js");
  const read = (f) => JSON.parse(readFileSync(`${PUB}models/meta/${f}`, "utf8")), map = createIsland(7, catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json")));
  let asked = 0;
  const seen = { ...map, heightAt: (x, z) => (asked++, map.heightAt(x, z)) };
  const group = new THREE.Group(), W = createWild({ group, map: seen, stream: { on: () => () => {}, built: () => [] }, plan: planOf(map, 512), tier: 3 });
  const camera = new THREE.PerspectiveCamera(), at = map.places[0], field = () => { let u = null; group.traverse((m) => { u ??= m.userData.uField && m.userData; }); return { box: u.uBox.value, data: u.uField.value.image.data }; };
  const go = (x, z) => { camera.position.set(x, 2, z), camera.updateMatrixWorld(); asked = 0; for (let i = 0; i < 14; i++) W.update(1 / 60, i / 60, x, z, camera); };
  go(at.x, at.z);
  go(at.x + 41, at.z - 33);
  const N = 128, walked = asked, { box, data } = field(), after = data.slice(), corner = [box.x, box.y];
  assert.ok(walked < N * N * 3 * 0.45, `a walk of 50 m asks for ${walked} heights`);
  go(at.x + 4000, at.z), go(at.x + 41, at.z - 33); // (the same window, nothing of it known)
  const whole = field();
  assert.deepEqual([whole.box.x, whole.box.y], corner);
  assert.ok(asked > walked * 1.5);
  assert.deepEqual(whole.data, after);
  assert.ok(after.some((v, i) => i % 2 && v > 0.5), "and there is a lawn");
  W.dispose();
});
