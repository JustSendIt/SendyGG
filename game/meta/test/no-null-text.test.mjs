/**
 * `el.append(ready ? row() : null)` writes the word "null" on the page: the DOM turns whatever isn't a node into text.
 * (h() and clear() in js/ui.js leave nothing out quietly.) Found on the About page on 2026-12-29; this reads every
 * script for the same slip: an argument of append, prepend, replaceChildren, before, after or replaceWith that can be
 * null, undefined or false.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const ROOT = new URL("../../public/js/", import.meta.url);
const CALL = /\.(?:append|prepend|replaceChildren|before|after|replaceWith)\(/g;
/** The arguments of a call from its opening bracket on, each with everything inside brackets and strings taken out. */
function outline(s, i) {
  const out = [""];
  for (let depth = 0, quote = "", k = i; k < s.length; k++) {
    const c = s[k];
    if (quote) {
      if (c === "\\") k++;
      else if (quote === "`" && c === "$" && s[k + 1] === "{") {
        let d = 0; // (a template's own code: skipped whole)
        for (k++; k < s.length && (d += s[k] === "{" ? 1 : s[k] === "}" ? -1 : 0) > 0; k++);
      } else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "/" && s[k + 1] === "/") k = s.indexOf("\n", k);
    else if (c === "/" && s[k + 1] === "*") k = s.indexOf("*/", k) + 1;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth-- === 0) return out;
    } else if (depth === 0) c === "," ? out.push("") : (out[out.length - 1] += c);
  }
  return out;
}
const empty = (a) => !a.startsWith("...") && (/:\s*(null|undefined|false)$/.test(a) || /^(null|undefined|false)$/.test(a) || (a.includes("&&") && !a.includes("?") && !a.includes("=>")));

test("the check itself: it sees the slip, and leaves the safe forms alone", () => {
  const says = (code) => outline(code, code.indexOf("(") + 1).map((a) => a.trim()).some(empty);
  assert.equal(says('el.append(h("b"), n ? h("p", `a ${n ? "}" : ")"} b`) : null)'), true);
  assert.equal(says("el.append(ready && row())"), true);
  assert.equal(says('el.append(h("b", n ? 1 : null), n ? row() : "")'), false);
  assert.equal(says("el.append(...rows.map((r) => r ?? null), last)"), false);
});

test("no page writes the word null: what may be missing goes through h() or clear()", () => {
  const found = [];
  for (const f of readdirSync(ROOT, { recursive: true })) {
    if (!f.endsWith(".js") || f.startsWith("vendor")) continue;
    const s = readFileSync(new URL(f, ROOT), "utf8");
    for (const m of s.matchAll(CALL)) if (outline(s, m.index + m[0].length).map((a) => a.trim()).some(empty)) found.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(found, []);
});
