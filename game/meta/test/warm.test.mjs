// The way into a game fetches its loading screen's preview ahead (public/js/engine/warm.js): as it's pointed at, focused or
// pressed; and every way in says where it leads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), "utf8");
const on = {}, asked = [], timers = new Map();
let id = 0;
globalThis.window = globalThis;
globalThis.document = { addEventListener: (t, f) => (assert.ok(!on[t], `${t} once`), (on[t] = f)) };
globalThis.SendyLoading = { warm: (w) => asked.push(w) };
const { setTimeout: st, clearTimeout: ct } = globalThis;
const { warmAhead, wordAt } = await import("../../public/js/engine/warm.js");
const el = (o = {}) => ({ dataset: o.data ?? {}, getAttribute: () => o.href ?? null, closest: () => (o.none ? null : el(o)) });
const wait = async (ms) => { // (the page's clock is ours; the import is real)
  for (const [k, t] of [...timers]) if ((t.ms -= ms) <= 0) timers.delete(k), t.fn(...t.a);
  for (let i = 0; i < 3; i++) await new Promise(setImmediate);
};

test("where a control leads: a link's word, or what it says", () => {
  assert.equal(wordAt(el({ href: "/golf" })), "golf");
  assert.equal(wordAt(el({ href: "/soccer?party=ABC#x" })), "soccer");
  assert.equal(wordAt(el({ data: { to: "surfing" }, href: "/x" })), "surfing");
  assert.equal(wordAt(el({ data: { word: "skate" } })), "skate");
  assert.equal(wordAt(el({ href: "/" })), null);
  assert.equal(wordAt(el({ none: true })), null);
  assert.equal(wordAt({}), null); // (the document itself has no closest)
});

test("pointed at for a moment, its preview is asked for; passed over, none; pressed, at once", async (t) => {
  globalThis.setTimeout = (fn, ms, ...a) => (timers.set(++id, { fn, ms, a }), id);
  globalThis.clearTimeout = (i) => timers.delete(i);
  t.after(() => ((globalThis.setTimeout = st), (globalThis.clearTimeout = ct)));
  warmAhead();
  warmAhead(); // (every Menu calls it: one listener)
  on.pointerover({ target: el({ href: "/golf" }) });
  await wait(40);
  on.pointerover({ target: el({ href: "/tennis" }) });
  await wait(79);
  assert.deepEqual(asked, []);
  on.pointerover({ target: el({ none: true }) });
  await wait(500);
  assert.deepEqual(asked, [], "off it again before it counted");
  on.focusin({ target: el({ data: { to: "surfing" } }) });
  await wait(80);
  on.pointerdown({ target: el({ data: { word: "royale" } }) });
  await wait(0);
  assert.deepEqual(asked, ["surfing", "royale"]);
});

test("the launch pad, both Menus and a portal's card have it, and their buttons say where they lead", () => {
  for (const p of ["js/meta/sendlings/launch.js", "js/meta/menu.js", "js/engine/pagemenu.js"]) assert.match(read(p), /^import \{ warmAhead \} from ".*warm\.js";$/m, p), assert.match(read(p), /^\s+warmAhead\(\);/m, p);
  assert.match(read("js/meta/sendlings/launch.js"), /playBtn\.dataset\.to = c\?\.word \?\? here/);
  assert.match(read("js/meta/menu.js"), /b\.dataset\.to = s\.word/);
  assert.match(read("js/meta/portal-card.js"), /SendyLoading\?\.warm\?\.\(dest\.word\)/);
  assert.match(read("js/meta/portal-dest.js"), /key: `page-\$\{word\}`, word,/);
});
