// Every import on every page resolves: each page's own scripts (every .html under game/public) and every module under
// game/public (js, realm, dev) name files that exist and exports those files have, so a renamed or removed export can't
// break a page in a way only a browser would notice. And a module that calls one of the shared helpers (the exports of
// helpers.js, onpage.js, game/play/idoffice.js, screens/kit.js, engine/ui-game.js, ui.js and sendrh/rh.js: clamp, short, live,
// refuse, verb, h, …) imports it or has a binding of that name in scope where it calls it
// (the same for what the whole page shares: SEE.…, VIEW.…: STATES)
// (S21 of the 78d93b3 audit: the Fitting Room called short() without importing it, a ReferenceError only a click would
// show; #32 of the f4d8199 check: only idoffice.js was covered, and any same-named binding anywhere in a file counted).
//   node game/tools/check-imports.mjs [--public <dir>] [--pages: name the pages it reads]   exits 1 and lists what
//   doesn't resolve
// Follows `import { … }`, `import x`, `import * as`, a bare `import "…"`, `export { … } from`, `export * from`, import("…")
// and module workers, multi-line lists too; `/…` is the page's root; `/vendor/…` and bare specifiers (the import map's
// "three") are other people's code and are skipped.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const at = process.argv.indexOf("--public");
const PUBLIC = at > 0 ? path.resolve(process.argv[at + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const ROOT = path.join(PUBLIC, "js");
/** A module with its comments blanked (a "ski/*.js" in a line comment must not open one that hides the imports below it). */
const strip = (src) => codeOnly(src, true);

/**
 * The code of a module with every comment, string, template text and regular expression blanked to spaces (positions
 * kept; a template's ${…} stays code), so a name inside a tooltip or a pattern is never taken for a call. `texts`: only
 * the comments go (an import's path is a string).
 */
function codeOnly(src, texts = false) {
  const out = src.split("");
  const n = src.length;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  const hush = texts ? () => {} : blank;
  const tpl = []; // brace depth at each open ${ of a template
  let depth = 0;
  let prev = ""; // the last code character seen (for telling a regex from a division)
  let i = 0;
  const startsRegex = () => !prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(?:return|typeof|case|of|in|void|delete|throw|new|yield|await)\s*$/.test(src.slice(Math.max(0, i - 12), i));
  const template = () => {
    // at a backtick (opening) or a } closing a ${: scan template text to the next ${ or the closing backtick
    let k = i + 1;
    while (k < n) {
      if (src[k] === "\\") k += 2;
      else if (src[k] === "`") {
        hush(i + 1, k);
        i = k + 1;
        prev = "`";
        return;
      } else if (src[k] === "$" && src[k + 1] === "{") {
        hush(i + 1, k);
        tpl.push(depth);
        depth++;
        i = k + 2;
        prev = "{";
        return;
      } else k++;
    }
    hush(i + 1, n);
    i = n;
  };
  while (i < n) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const e = src.indexOf("\n", i);
      blank(i, e < 0 ? n : e);
      i = e < 0 ? n : e;
    } else if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      blank(i, e < 0 ? n : e + 2);
      i = e < 0 ? n : e + 2;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < n && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      hush(i + 1, k);
      i = k + 1;
      prev = c;
    } else if (c === "`") template();
    else if (c === "/" && startsRegex()) {
      let k = i + 1;
      let cls = false;
      while (k < n && src[k] !== "\n" && (cls || src[k] !== "/")) {
        if (src[k] === "\\") k++;
        else if (src[k] === "[") cls = true;
        else if (src[k] === "]") cls = false;
        k++;
      }
      hush(i + 1, k);
      i = k + 1;
      while (i < n && /[a-z]/i.test(src[i])) i++;
      prev = "/";
    } else {
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (tpl.length && depth === tpl[tpl.length - 1]) {
          tpl.pop();
          template(); // back into the template's text
          continue;
        }
      }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
  }
  return out.join("");
}

const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "function", "return", "typeof", "await", "new", "do", "else", "with", "yield", "delete", "void", "in", "of", "case", "throw"]);
/** Where `name(` is called in blanked code `code` (not a member, not its declaration, not a method's definition). */
function callsOf(code, name) {
  const out = [];
  const re = new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, "\\$")}\\s*\\(`, "g");
  for (const m of code.matchAll(re)) {
    const at = m.index + m[1].length;
    if (/\bfunction\s*\*?\s*$/.test(code.slice(Math.max(0, at - 12), at))) continue; // function name(…)
    const close = matchClose(code, code.indexOf("(", at));
    if (close > 0 && /^\s*\{/.test(code.slice(close + 1, close + 40)) && !/=>\s*$/.test(code.slice(Math.max(0, at - 4), at))) continue; // a method: name(…) {
    out.push(at);
  }
  return out;
}

/** The index of the bracket closing the one at `open` (-1 if none). */
function matchClose(code, open) {
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const want = pairs[code[open]];
  if (!want) return -1;
  let d = 0;
  for (let k = open; k < code.length; k++) {
    if (code[k] === "(" || code[k] === "[" || code[k] === "{") d++;
    else if (code[k] === ")" || code[k] === "]" || code[k] === "}") {
      d--;
      if (d === 0) return code[k] === want ? k : -1;
    }
  }
  return -1;
}

/**
 * The bindings of blanked code `code`, each with the block it is visible in: declarations (function, class, const, let,
 * var, destructured too) in their block; parameters (functions, methods, arrows, catch) in the body they belong to (an
 * arrow's expression body: its enclosing block). bound(name, at): is a binding of `name` visible at position `at`?
 */
function scopes(code) {
  // every block: [start, end]
  const blocks = [[0, code.length]];
  const stack = [];
  for (let k = 0; k < code.length; k++) {
    if (code[k] === "{") stack.push(k);
    else if (code[k] === "}" && stack.length) blocks.push([stack.pop(), k]);
  }
  const blockAt = (pos) => {
    let best = blocks[0];
    for (const b of blocks) if (b[0] <= pos && pos <= b[1] && b[0] >= best[0]) best = b;
    return best;
  };
  const binds = []; // [name, block]
  const ids = (text) => [...text.matchAll(/(^|[^\w$.])([A-Za-z_$][\w$]*)(?!\s*:)/g)].map((m) => m[2]).filter((x) => !KEYWORDS.has(x));
  const bodyAfter = (close) => {
    const m = /^\s*(?:=>\s*)?\{/.exec(code.slice(close + 1));
    return m ? blockAt(close + 1 + m[0].length - 1) : null;
  };
  // declarations
  for (const m of code.matchAll(/\b(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g)) binds.push([m[1], blockAt(m.index)]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*|\{|\[)/g)) {
    if (m[1] === "{" || m[1] === "[") {
      const open = m.index + m[0].length - 1;
      const close = matchClose(code, open);
      for (const x of ids(code.slice(open + 1, close))) binds.push([x, blockAt(m.index)]);
    } else binds.push([m[1], blockAt(m.index)]);
    // a list: const a = 1, b = 2 (as far as its own ;, not one in the body of a function in it)
    let d = 0;
    for (let k = m.index; k < code.length && d >= 0; k++) {
      const c = code[k];
      if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) d--;
      else if (c === ";" && d === 0) break;
      else if (c === "," && d === 0) {
        const n2 = /^\s*(?:([A-Za-z_$][\w$]*)\s*=|[{[])/.exec(code.slice(k + 1, k + 200));
        if (n2?.[1]) binds.push([n2[1], blockAt(m.index)]);
        else if (n2) {
          const open = k + n2[0].length; // ({ a, b } = …)
          for (const x of ids(code.slice(open + 1, matchClose(code, open)))) binds.push([x, blockAt(m.index)]);
        }
      }
    }
  }
  // parameters: every ( … ) followed by a body ({ or =>), and a bare `x =>`
  for (let k = 0; k < code.length; k++) {
    if (code[k] !== "(") continue;
    const close = matchClose(code, k);
    if (close < 0) continue;
    const after = code.slice(close + 1, close + 6);
    const arrow = /^\s*=>/.test(after);
    if (!arrow && !/^\s*\{/.test(after)) continue;
    const head = code.slice(Math.max(0, k - 30), k);
    if (!arrow && /\b(?:if|for|while|switch|with)\s*$/.test(head)) {
      if (/\bfor\s*$/.test(head)) for (const m of code.slice(k + 1, close).matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) binds.push([m[1], bodyAfter(close) ?? blockAt(k)]);
      continue;
    }
    const body = bodyAfter(close) ?? blockAt(k);
    for (const x of ids(code.slice(k + 1, close).replace(/=[^,]*/g, ""))) binds.push([x, body]);
  }
  for (const m of code.matchAll(/(^|[^\w$.])([A-Za-z_$][\w$]*)\s*=>/g)) {
    const close = m.index + m[0].length;
    binds.push([m[2], bodyAfter(close - 1) ?? blockAt(m.index)]);
  }
  return {
    bound(name, at) {
      return binds.some(([n, b]) => n === name && b[0] <= at && at <= b[1]);
    },
  };
}

function resolve(from, spec) {
  if (spec.startsWith("/vendor/")) return null;
  if (spec.startsWith("/")) return path.join(PUBLIC, spec.split("?")[0]);
  if (spec.startsWith(".")) return path.resolve(path.dirname(from), spec);
  return null; // /vendor, the import map's names
}

const cache = new Map();
function exportsOf(file, seen = new Set()) {
  if (cache.has(file)) return cache.get(file);
  if (seen.has(file)) return new Set();
  seen.add(file);
  const names = new Set();
  let src = "";
  try {
    src = strip(fs.readFileSync(file, "utf8"));
  } catch {
    cache.set(file, null);
    return null;
  }
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  // `export const A = …, B = …`: every declarator at the statement's top level, not only the first
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*\s*=)/g)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (c === ";" && depth === 0) break;
      else if (c === "\n" && depth === 0 && !/[,=+\-*/?:|&(\[{]\s*$/.test(src.slice(m.index, i))) break;
      else if (c === "," && depth === 0) {
        const n = /^\s*([A-Za-z_$][\w$]*)\s*=/.exec(src.slice(i + 1));
        if (n) names.add(n[1]);
      }
    }
  }
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s*\{([^}]*)\}/g)) for (const p of m[1].split(",")) names.add(p.split(":").pop().trim().replace(/=.*$/, "").trim());
  for (const m of src.matchAll(/export\s+default\b/g)) names.add("default");
  for (const m of src.matchAll(/export\s*\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/g)) {
    for (const part of m[1].split(",")) {
      const p = part.trim();
      if (!p) continue;
      const as = p.split(/\s+as\s+/);
      names.add((as[1] ?? as[0]).trim());
    }
  }
  for (const m of src.matchAll(/export\s*\*\s*from\s*["']([^"']+)["']/g)) {
    const t = resolve(file, m[1]);
    const sub = t ? exportsOf(t, seen) : null;
    if (sub) for (const n of sub) if (n !== "default") names.add(n);
  }
  cache.set(file, names);
  return names;
}

const files = [];
const pages = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) e.name !== "vendor" && walk(p);
    else if (/\.m?js$/.test(e.name)) files.push(p);
    else if (/\.html$/.test(e.name)) pages.push(p);
  }
})(PUBLIC);

const bad = [];
/** What the module code `src` (at `f`) imports or passes on, checked against the files it names. `at`: what to call it. */
function check(src, f, at) {
  const want = (spec, names, how = "") => {
    const t = resolve(f, spec);
    if (!t) return;
    const ex = exportsOf(t);
    if (!ex) return void bad.push(`${at}: no file ${spec}${how}`);
    for (const n of names) if (n && !ex.has(n)) bad.push(`${at}: ${n} is not exported by ${spec}`);
  };
  const list = (text) => text.split(",").map((part) => part.trim().split(/\s+as\s+/)[0].trim());
  for (const m of src.matchAll(/(^|[;}\s])import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*as\s+[A-Za-z_$][\w$]*)?\s*from\s*["']([^"']+)["']/g)) want(m[4], [...(m[2] ? ["default"] : []), ...(m[3] ? list(m[3]) : [])]);
  for (const m of src.matchAll(/(^|[;}\s])import\s*["']([^"']+)["']/g)) want(m[2], []);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) want(m[2], list(m[1]));
  for (const m of src.matchAll(/export\s*\*\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\s*["']([^"']+)["']/g)) want(m[1], []);
  for (const m of src.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) want(m[1], [], " (dynamic import)");
  for (const m of src.matchAll(/new\s+URL\(\s*["']([^"']+\.m?js)["']\s*,\s*import\.meta\.url/g)) want(m[1], [], " (worker)");
}
for (const f of files) check(strip(fs.readFileSync(f, "utf8")), f, path.relative(PUBLIC, f));
for (const p of pages) {
  const at = path.relative(PUBLIC, p);
  for (const m of fs.readFileSync(p, "utf8").replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(m[1])?.[1], type = /\btype\s*=\s*["']([^"']+)["']/.exec(m[1])?.[1];
    if (src && !/^(https?:)?\/\//.test(src)) {
      const t = resolve(p, /^[./]/.test(src) ? src : `./${src}`); // (a page's src may go without the ./)
      if (t && !fs.existsSync(t)) bad.push(`${at}: no file ${src} (its script)`);
    } else if (type === "module") check(strip(m[2]), p, at);
  }
}
// the shared helpers, called but neither imported nor bound in scope (#32): a scope-aware look at each call
const HELPER_FILES = ["helpers.js", "onpage.js", "game/play/idoffice.js", "screens/kit.js", "engine/ui-game.js", "ui.js", "sendrh/rh.js"].map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f));
/** What the page's modules share, read and written as NAME.something: [the name, whose it is]. */
const STATES = [["SEE", "vr/see.js"], ["VIEW", "meta/view.js"]].map(([n, f]) => [n, path.join(ROOT, f)]).filter(([, f]) => fs.existsSync(f));
const helperFrom = new Map(); // name -> the helper module that exports it (the first)
for (const hf of HELPER_FILES) for (const n of exportsOf(hf) ?? []) if (n !== "default" && /^[a-z_$]/.test(n) && !helperFrom.has(n)) helperFrom.set(n, hf);
for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  const code = codeOnly(raw);
  const own = HELPER_FILES.includes(f) ? exportsOf(f) ?? new Set() : new Set();
  const imported = new Set();
  for (const m of strip(raw).matchAll(/import\s*\{([^}]*)\}\s*from/g)) for (const part of m[1].split(",")) imported.add((part.trim().split(/\s+as\s+/)[1] ?? part.trim()).trim());
  const sc = scopes(code);
  for (const [n, hf] of helperFrom) {
    if (imported.has(n) || own.has(n)) continue;
    for (const at of callsOf(code, n)) {
      if (sc.bound(n, at)) continue;
      bad.push(`${path.relative(PUBLIC, f)}: calls ${n}() without importing it (from ${path.relative(PUBLIC, hf)})`);
      break;
    }
  }
  for (const [n, from] of STATES) {
    if (f === from || imported.has(n)) continue;
    const at = [...code.matchAll(new RegExp(`(^|[^\\w$.])${n}\\s*\\??\\.`, "g"))].map((m) => m.index + m[1].length).find((k) => !sc.bound(n, k));
    if (at !== undefined) bad.push(`${path.relative(PUBLIC, f)}: uses ${n} without importing it (from ${path.relative(PUBLIC, from)})`);
  }
}

if (process.argv.includes("--pages")) for (const p of pages) console.log(path.relative(PUBLIC, p));
for (const b of bad) console.log(b);
console.log(`${files.length} files and ${pages.length} pages, ${bad.length} unresolved imports`);
process.exit(bad.length ? 1 : 0);
