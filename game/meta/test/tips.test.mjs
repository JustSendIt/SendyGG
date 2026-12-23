// The button tips on desktop (public/js/tips.js; the owner, 2026-12-06: "Add short descriptions of buttons that pop up on
// hover … for all buttons on desktop view"). Every control the tip layer reaches must carry a data-tip, and every page must
// load the layer. The set certified here is TIP_TARGETS itself, read from tips.js: each of its selector parts is matched
// in the source by the same rule the browser uses (a tag, a class TOKEN, an attribute), and a part this test has no
// matcher for fails it, so the check and the runtime can't drift apart (sendrh.com's check once passed controls its
// tooltip selector could never reach, because the two matched classes differently).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TIP_TARGETS } from "../../public/js/tips.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const SKIP = new Set(["vendor", "models", "media", "fonts", "img", "node_modules", "dev"]); // (dev/: tools, not the game)
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) SKIP.has(e.name) || walk(p);
    else if (/\.(js|mjs|html)$/.test(e.name)) files.push(p);
  }
})(PUBLIC);
const src = new Map(files.map((f) => [path.relative(PUBLIC, f), readFileSync(f, "utf8")]));

/** The object literal starting at text[i] ("{"), braces balanced (strings and templates skipped roughly). */
function objectAt(text, i) {
  let d = 0;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (c === '"' || c === "'" || c === "`") {
      for (k++; k < text.length && text[k] !== c; k++) if (text[k] === "\\") k++;
      continue;
    }
    if (c === "{") d++;
    else if (c === "}" && --d === 0) return text.slice(i, k + 1);
  }
  return text.slice(i);
}
const hasTipAttr = (attrs) => /["']?data-tip["']?\s*:/.test(attrs) || /\.\.\.\s*tip\b|\btip\(/.test(attrs);
const tagHasTip = (tag) => /\sdata-tip=/.test(tag);
const lineOf = (text, i) => text.slice(0, i).split("\n").length;
const tokens = (spec) => spec.replace(/\$\{[^}]*\}/g, "").split(".").slice(1); // h("a.btn.btn-sm") → ["btn", "btn-sm"]
/** h("tag…", …) with the spec in "…", '…' or `…` (a template's ${…} may hold quotes); groups 1–3: the spec. */
const spec = (tag) => new RegExp(`\\bh\\(\\s*(?:"(${tag}(?:[.#][^"]*)?)"|'(${tag}(?:[.#][^']*)?)'|\`(${tag}(?:[.#$][^\`]*)?)\`)\\s*(,\\s*)?`, "g");
const classTokens = (tag) => (tag.match(/\sclass="([^"]*)"/)?.[1] ?? "").split(/\s+/).filter(Boolean);

/** Each selector part of TIP_TARGETS → the creation sites in source it covers: [{ where, tipped }]. */
const MATCHERS = {
  // a <button>, however it's made
  button: (rel, t) => [
    ...[...t.matchAll(spec("button"))].map((m) => {
      const after = t.slice(m.index + m[0].length);
      const attrs = after.startsWith("{") ? objectAt(after, 0) : "";
      return { where: `${rel}:${lineOf(t, m.index)}`, tipped: hasTipAttr(attrs) };
    }),
    ...[...t.matchAll(/<button\b[^>]*>/g)].map((m) => ({ where: `${rel}:${lineOf(t, m.index)}`, tipped: tagHasTip(m[0]) })),
    ...[...t.matchAll(/createElement\(\s*["']button["']\s*\)/g)].map((m) => ({ where: `${rel}:${lineOf(t, m.index)}`, tipped: /dataset\.tip\s*=|setAttribute\(\s*["']data-tip/.test(t.slice(m.index, m.index + 900)) })),
  ],
  // a link styled as a button: class TOKEN "btn" (so a.oauth-btn is not one, as in the browser)
  "a.btn": (rel, t) => [
    ...[...t.matchAll(spec("a"))].filter((m) => tokens(m[1] ?? m[2] ?? m[3]).includes("btn")).map((m) => {
      const after = t.slice(m.index + m[0].length);
      return { where: `${rel}:${lineOf(t, m.index)}`, tipped: hasTipAttr(after.startsWith("{") ? objectAt(after, 0) : "") };
    }),
    ...[...t.matchAll(/<a\b[^>]*>/g)].filter((m) => classTokens(m[0]).includes("btn")).map((m) => ({ where: `${rel}:${lineOf(t, m.index)}`, tipped: tagHasTip(m[0]) })),
  ],
  // anything given a button's or a tab's role (not already a <button>, counted above)
  '[role="button"]': (rel, t) => roleSites(rel, t, "button"),
  '[role="tab"]': (rel, t) => roleSites(rel, t, "tab"),
  // input buttons
  'input[type="button"]': (rel, t) => inputSites(rel, t, "button"),
  'input[type="submit"]': (rel, t) => inputSites(rel, t, "submit"),
};
function roleSites(rel, t, role) {
  const out = [];
  for (const m of t.matchAll(/\bh\(\s*(["'`])([a-z0-9]+)(?:[.#][^"'`]*)?\1\s*,\s*\{/g)) {
    if (m[2] === "button") continue;
    const attrs = objectAt(t, m.index + m[0].length - 1);
    if (new RegExp(`\\brole\\s*:\\s*["']${role}["']`).test(attrs)) out.push({ where: `${rel}:${lineOf(t, m.index)}`, tipped: hasTipAttr(attrs) });
  }
  for (const m of t.matchAll(new RegExp(`<(?!button\\b)[a-z][a-z0-9]*\\b[^>]*\\srole="${role}"[^>]*>`, "g"))) out.push({ where: `${rel}:${lineOf(t, m.index)}`, tipped: tagHasTip(m[0]) });
  return out;
}
function inputSites(rel, t, type) {
  const out = [];
  for (const m of t.matchAll(/\bh\(\s*(["'`])input(?:[.#][^"'`]*)?\1\s*,\s*\{/g)) {
    const attrs = objectAt(t, m.index + m[0].length - 1);
    if (new RegExp(`\\btype\\s*:\\s*["']${type}["']`).test(attrs)) out.push({ where: `${rel}:${lineOf(t, m.index)}`, tipped: hasTipAttr(attrs) });
  }
  for (const m of t.matchAll(new RegExp(`<input\\b[^>]*\\stype="${type}"[^>]*>`, "g"))) out.push({ where: `${rel}:${lineOf(t, m.index)}`, tipped: tagHasTip(m[0]) });
  return out;
}

test(`tips: every control TIP_TARGETS reaches carries a data-tip (${TIP_TARGETS})`, (t) => {
  const parts = TIP_TARGETS.split(",").map((s) => s.trim());
  for (const p of parts) assert.ok(MATCHERS[p], `tips.test.mjs has no source matcher for the selector part "${p}": add one, or the check certifies less than tips.js reaches`);
  const sites = [];
  for (const [rel, t] of src) for (const p of parts) sites.push(...MATCHERS[p](rel, t));
  const missing = sites.filter((s) => !s.tipped).map((s) => s.where);
  assert.ok(sites.length > 750, `found ${sites.length} controls: the matchers have stopped finding them`); // (btn() helper calls count once: ui.js builds them)
  assert.deepEqual(missing, [], `${missing.length} of ${sites.length} controls have no data-tip`);
  t.diagnostic(`${sites.length} controls, every one with a data-tip`);
});

test("tips: every page loads the tip layer", () => {
  assert.match(src.get("js/ui.js"), /^import "\.\/tips\.js";/m, "the app's ui.js imports tips.js");
  assert.match(src.get("js/engine/pagemenu.js"), /^import "\.\.\/tips\.js";/m, "the game pages' pagemenu.js imports tips.js");
  for (const [rel, t] of src) {
    if (!rel.endsWith(".html") || !/<button\b|<body\b/.test(t)) continue;
    const loads = /src="\/js\/tips\.js"/.test(t) || /src="\/js\/engine\/pagemenu\.js"/.test(t) || /src="\/?js\/main\.js"/.test(t);
    assert.ok(loads, `${rel} loads the tip layer (tips.js, pagemenu.js or the app's main.js)`);
  }
});

test("tips: a disabled control keeps its native title (no pointer or focus event reaches it)", () => {
  const tips = src.get("js/tips.js");
  assert.match(tips, /if \(el\.title && !el\.disabled\)/, "the title is only moved off a live control");
  assert.match(src.get("js/ui.js"), /if \(on\) b\.title = b\.dataset\.tip/, "setDisabled() gives a disabled button its tip as a native title");
});
