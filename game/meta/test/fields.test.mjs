// An iPhone zooms the whole page in when a field or a list whose letters are under 16 px is tapped, and leaves it zoomed:
// a screen that fitted no longer does (the launch pad's Where to, every sport's Level: 2027-01-02). So on a touch screen
// every text field, list and text box of the game is at least that, by its own rule and not by luck.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const files = (dir, ext) => readdirSync(path.join(PUB, dir), { recursive: true }).map(String).filter((f) => f.endsWith(ext) && !/vendor|three/.test(f)).map((f) => path.join(dir, f));
const read = (f) => readFileSync(path.join(PUB, f), "utf8");
const scripts = [...files("js", ".js"), ...files("realm", ".js")], sheets = [...files("css", ".css"), ...files("realm", ".css")];
const NOT_TEXT = /type(?::\s*|=)"?(checkbox|radio|range|color|file|hidden|button)/;

/** The classes the game's own fields wear: ui.js h("select.lp-warp", …), or a piece of a page (<input class="co-code" …>). */
function fieldClasses() {
  const names = new Set(), take = (list, rest) => { if (!NOT_TEXT.test(rest)) for (const c of list) if (c) names.add(c); };
  for (const f of scripts) {
    const s = read(f);
    for (const m of s.matchAll(/h\(\s*["'`](?:input|select|textarea)([.#][\w.#-]+)["'`]([^\n]{0,220})/g)) take(m[1].split(/[.#]/), m[2]);
    for (const m of s.matchAll(/<(?:input|select|textarea)\b([^>]{0,220})/g)) take((/class="([\w\s-]+)"/.exec(m[1])?.[1] ?? "").split(/\s+/), m[1]);
  }
  names.delete("mono"); // (any line of figures wears it; a text box of them has a rule of its own)
  return names;
}
/** A font-size in px at a 16 px page, the floors left out (the text's can be 14): what the rule promises by itself. */
const size = (v) => Math.max(...[...v.replace(/var\(--[\w-]+(, \d+px)?\)/g, "").matchAll(/(\d*\.?\d+)(px|rem)/g)].map(([, n, u]) => Number(n) * (u === "rem" ? 16 : 1)), 0);

test("on a touch screen no field, list or text box has letters under 16 px", () => {
  assert.match(read("fonts/fonts.css"), /@media \(pointer: coarse\) \{ :root \{ --field-floor: 16px; \} \}/, "on every page: each loads that sheet");
  const names = fieldClasses();
  assert.ok(names.has("lp-warp") && names.has("sp-sel") && names.has("gf-code") && names.has("co-code") && names.size > 15, [...names].join(" "));
  const small = [], rules = [];
  for (const f of sheets) for (const [, sel, body] of read(f).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push([f, sel, body]);
  for (const f of scripts) for (const [, sel, body] of read(f).matchAll(/(?:^|[}`\n])\s*([^{}`;\n]*(?<![\w-])(?:input|select|textarea)(?![\w-])[^{}`;\n]*)\{([^{}`]*\bfont[^{}`]*)\}/g)) rules.push([f, sel, body]); // (a sheet a script brings along)
  // (a size that only follows the text around it, 1em or inherit, promises nothing: it counts as small too)
  for (const [f, sel, body] of rules) {
    const v = /font-size:\s*([^;]+)/.exec(body)?.[1] ?? /(?:^|[;\s])font:\s*([^;]+)/.exec(body)?.[1];
    if (!v || v.includes("var(--field-floor") || size(v) >= 16) continue;
    const field = sel.split(",").map((s) => s.trim()).filter((s) => {
      const last = s.split(/[\s>+~]+/).at(-1);
      if (/::|\[type="?(checkbox|radio|range|color|file)/.test(last)) return false;
      return /^(input|select|textarea)(?![\w-])/.test(last) || [...last.matchAll(/[.#]([\w-]+)/g)].some(([, c]) => names.has(c));
    });
    if (field.length) small.push(`${f}: ${field.join(", ")} { ${v.trim()} }`);
  }
  assert.deepEqual(small, []);
});
