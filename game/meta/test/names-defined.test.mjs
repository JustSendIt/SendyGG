// Every name a script uses is there, and there before it's used. A page's own script only runs in a browser, so nothing
// else here would notice a name that was never defined, or one read above its own `const` in the same block: on
// 2026-12-11 both kinds were found (the Send Racing and Send Skiing pages blank from their first line, a battle's panel
// that never closed when you left the world). TypeScript's checker reads every script; only those two faults count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let ts = null;
try {
  ts = createRequire(import.meta.url)("typescript");
} catch {}
// the browser's and the realm pages' own globals (window.REALM and friends, set by a script before)
const GLOBALS = new Set(["REALM", "GAME", "LOAD", "MediaStreamTrackProcessor", "process", "Buffer"]);
const LATER = new Set(["public/realm/lib/hub3d.js"]); // (its early reads wait for a promise: the whole file has run by then)

test("every script's names are defined, before they're used", { skip: ts ? false : "no typescript here" }, () => {
  const ls = (...o) => execFileSync("git", ["ls-files", ...o, "--", "public/js", "public/realm", "meta", "sendrh", "gate"], { cwd: GAME, encoding: "utf8" }).split("\n");
  const files = [...new Set([...ls(), ...ls("-o", "--exclude-standard")])].filter((f) => /\.m?js$/.test(f) && !/(^|\/)(test|vendor)\//.test(f));
  assert.ok(files.length > 700);
  const program = ts.createProgram(files.map((f) => path.join(GAME, f)), {
    allowJs: true, checkJs: true, noEmit: true, noResolve: true, skipLibCheck: true, types: [],
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, lib: ["lib.esnext.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.webworker.importscripts.d.ts"],
  });
  const bad = [];
  for (const f of files) {
    const src = program.getSourceFile(path.join(GAME, f));
    if (!src) continue;
    for (const d of program.getSemanticDiagnostics(src)) {
      const undef = d.code === 2304 || d.code === 2552, early = d.code === 2448 || d.code === 2449;
      if (!undef && !early) continue;
      const { line } = src.getLineAndCharacterOfPosition(d.start), name = src.text.slice(d.start, d.start + d.length);
      if ((undef && GLOBALS.has(name)) || (early && LATER.has(f)) || /^\s*(\/\*)?\*/.test(src.text.split("\n", line + 1)[line])) continue; // (a type in a comment)
      bad.push(`${f}:${line + 1} ${name}: ${undef ? "never defined" : "used before its own line"}`);
    }
  }
  assert.deepEqual(bad, []);
});
