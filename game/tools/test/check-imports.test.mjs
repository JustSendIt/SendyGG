/**
 * check-imports.mjs: an import that resolves nowhere, on any page, and (S21 of the 78d93b3 audit) a module that calls one
 * of the shared helpers without importing it, both fail the check; the real tree passes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "check-imports.mjs");
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8" });

test("check-imports: every import on every page resolves, and every shared helper called is imported", () => {
  const r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\b0 unresolved imports/);
  // the pages it read: the app (/, /world, /citadel, the Arcade, the Playground and every building), golf, the sports,
  // racing, skiing, surfing, climbing, the World Kit, support and the Kingdom Realm's three
  const pages = run("--pages").stdout.split("\n");
  for (const p of ["index.html", "sendgolf/index.html", "sendsports/index.html", "sendracing/index.html", "sendskiing/index.html", "sendsurfing/index.html", "sendclimbing/index.html", "sendtournaments/index.html", "sendworlds/index.html", "sendsupport/index.html", "realm/index.html", "realm/sea3d/index.html", "realm/world3d/index.html"]) assert.ok(pages.includes(p), p);
});

test("check-imports: every way a page or a module can name another one is followed", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "check-imports-"));
  const w = (rel, text) => {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  };
  try {
    w("js/helpers.js", "export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));\n");
    w("js/a.js", "export const one = 1;\nexport default one;\n");
    w("js/good.js", 'import one, { one as uno } from "./a.js";\nimport * as A from "/js/a.js";\nimport { clamp as hold } from "./helpers.js";\nimport "./a.js";\nexport { one as again } from "./a.js";\nexport * from "./a.js";\nexport const go = () => import("./a.js");\nexport const x = [one, uno, A, hold(1, 0, 1)];\n');
    w("index.html", '<script src="/js/a.js"></script><script type="module" src="js/good.js"></script><script type="module">import { one } from "/js/a.js"; one;</script>\n');
    const ok = run("--public", dir);
    assert.equal(ok.status, 0, ok.stdout);
    assert.match(ok.stdout, /3 files and 1 pages, 0 unresolved imports/);
    // each of these breaks a page, and only a browser would say so
    w("js/reexport.js", 'export { two } from "./a.js";\n');
    w("js/missing.js", 'export * from "./gone.js";\n');
    w("js/bare.js", 'import "./gone.js";\n');
    w("js/nodefault.js", 'import hold from "./helpers.js";\nexport default hold;\n');
    w("js/lazy.js", 'export const go = () => import("./gone.js");\n');
    w("js/worker.js", 'export const go = () => new Worker(new URL("./gone-worker.js", import.meta.url), { type: "module" });\n');
    // (a "ski/*.js" in a line comment once hid every import below it, up to the next block comment)
    w("js/hidden.js", '// The 3D client (ski/*.js) draws it.\nimport { three } from "./a.js";\n/** Uses it. */\nexport const x = three;\n');
    w("js/unasked.js", "export const x = clamp(2, 0, 1);\n");
    w("realm/land.js", 'import { four } from "../js/a.js";\nexport const x = four;\n');
    w("golf/index.html", '<script type="module">import { five } from "/js/a.js"; five;</script><script src="/js/gone.js"></script>\n');
    const r = run("--public", dir);
    assert.equal(r.status, 1, r.stdout);
    for (const line of ["js/reexport.js: two is not exported by ./a.js", "js/missing.js: no file ./gone.js", "js/bare.js: no file ./gone.js", "js/nodefault.js: default is not exported by ./helpers.js", "js/lazy.js: no file ./gone.js (dynamic import)", "js/worker.js: no file ./gone-worker.js (worker)", "js/hidden.js: three is not exported by ./a.js", "js/unasked.js: calls clamp() without importing it (from js/helpers.js)", "realm/land.js: four is not exported by ../js/a.js", "golf/index.html: five is not exported by /js/a.js", "golf/index.html: no file /js/gone.js (its script)"])
      assert.ok(r.stdout.split("\n").includes(line), `${line}\n--- got\n${r.stdout}`);
    assert.match(r.stdout, /\b11 unresolved imports/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check-imports (S21): a place that calls short() without importing it fails; imported or its own, it passes", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "check-imports-"));
  try {
    const play = path.join(dir, "js", "game", "play");
    mkdirSync(play, { recursive: true });
    writeFileSync(path.join(play, "idoffice.js"), "export const short = (a) => String(a).slice(0, 6);\nexport function live(f) { return f; }\n");
    writeFileSync(path.join(play, "bad.js"), 'import { live } from "./idoffice.js";\nexport const bar = (sl) => live(() => `Held by ${short(sl.holder)}`);\n');
    writeFileSync(path.join(play, "good.js"), 'import { live, short } from "./idoffice.js";\nexport const bar = (sl) => live(() => short(sl.holder));\n');
    writeFileSync(path.join(play, "own.js"), "const short = (x) => x;\nconst o = { live() { return short(1); } };\nexport default o;\n");
    const r = run("--public", dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /js\/game\/play\/bad\.js: calls short\(\) without importing it/);
    assert.doesNotMatch(r.stdout, /good\.js|own\.js/);
    assert.match(r.stdout, /1 unresolved imports/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check-imports: what the whole page shares (SEE, VIEW) is imported wherever it's used", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "check-imports-"));
  const w = (rel, text) => {
    mkdirSync(path.dirname(path.join(dir, "js", rel)), { recursive: true });
    writeFileSync(path.join(dir, "js", rel), text);
  };
  try {
    w("vr/see.js", "export const SEE = { on: false };\n");
    w("meta/view.js", "export const VIEW = { k: 1 };\n");
    w("vr/bad1.js", "export function update(open) {\n  SEE.map = open;\n}\n");
    w("meta/bad2.js", "export const far = (d) => d * (VIEW?.k ?? 1);\n");
    w("vr/good0.js", 'export function f(g) { const as = (x) => { g.y = x; g.z = x; }, SEE = g; as(1); return SEE.on; }\nexport function h(g) { const one = 1, { SEE, VIEW } = g; return SEE.on + VIEW.k + one; }\n');
    w("vr/good1.js", 'import { SEE } from "./see.js";\nexport const on = () => SEE.on;\n');
    w("vr/good2.js", 'export const says = "SEE.on";\nexport const of = (SEE) => SEE.on;\nexport async function late() { const { SEE } = await import("./see.js"); return SEE.on; }\nexport const own = (page) => page.SEE.on;\n');
    const r = run("--public", dir);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /js\/vr\/bad1\.js: uses SEE without importing it \(from js\/vr\/see\.js\)/);
    assert.match(r.stdout, /js\/meta\/bad2\.js: uses VIEW without importing it \(from js\/meta\/view\.js\)/);
    assert.doesNotMatch(r.stdout, /good\d\.js/);
    assert.match(r.stdout, /2 unresolved imports/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #32 of the f4d8199 check: only idoffice.js's helpers were checked, and a same-named binding anywhere in a file (a
// parameter of another function, an object's method) counted as a definition, so a module-scope call slipped through.
test("check-imports (#32): every shared helper module, and a binding counts only where it is in scope", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "check-imports-"));
  const w = (rel, text) => {
    mkdirSync(path.dirname(path.join(dir, "js", rel)), { recursive: true });
    writeFileSync(path.join(dir, "js", rel), text);
  };
  try {
    w("game/play/idoffice.js", "export const short = (a) => String(a).slice(0, 6);\n");
    w("screens/kit.js", "export const refuse = (m) => new Error(m);\nexport function live(f) { return f; }\n");
    w("ui.js", "export function h(tag) { return tag; }\n");
    w("engine/ui-game.js", "export const verb = (a) => a;\n");
    w("sendrh/rh.js", "export async function rhAct() {}\n");
    // calls a helper at module scope; its only binding of that name is another function's parameter
    w("game/play/bad1.js", 'export function a(refuse) { return refuse; }\nexport const b = () => { throw refuse("no"); };\n');
    // an object's method named h is no binding for a bare h(…) call
    w("game/play/bad2.js", 'const o = { h() { return 1; } };\nexport const el = () => h("div");\nexport default o;\n');
    // a call inside a template's ${…} is code
    w("game/play/bad3.js", "export const t = (a) => `held by ${short(a)}`;\n");
    // verb(…) from ui-game.js, rhAct from rh.js: covered too
    w("game/play/bad4.js", 'export const v = () => verb("Go");\nexport const r = () => rhAct();\n');
    // names inside strings, tooltips and patterns are not calls
    w("game/play/good1.js", 'export const tip = "refuse(it) or h(it)";\nexport const re = /verb\\(x\\)/;\nexport const z = `short(a) ${1 + 1}`;\n');
    // a binding in scope where it is called: a local, a parameter, an arrow's parameter, a declaration
    w("game/play/good2.js", 'export function f() { const refuse = (m) => m; return refuse("x"); }\nexport const g = (h) => h("x");\nexport function k(verb) { return verb(1); }\nfunction rhAct() {}\nexport const q = () => rhAct();\n');
    w("game/play/good3.js", 'import { short } from "./idoffice.js";\nimport { h as el } from "../../ui.js";\nexport const s = (a) => short(a) + el("b");\n');
    const r = run("--public", dir);
    assert.equal(r.status, 1, r.stdout);
    for (const [file, name] of [["bad1", "refuse"], ["bad2", "h"], ["bad3", "short"], ["bad4", "verb"], ["bad4", "rhAct"]]) assert.match(r.stdout, new RegExp(`js/game/play/${file}\\.js: calls ${name}\\(\\) without importing it`), `${file}: ${name}`);
    assert.doesNotMatch(r.stdout, /good\d\.js/);
    assert.match(r.stdout, /5 unresolved imports/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
