// The 3D library as the pages ask for it: three.js without its comments and spaces, and nothing else changed (every name
// kept), so it's 220 KB to download instead of 390 on every page's first visit. Run it again after a new three.js:
//   node game/tools/three-small.mjs     vendor/three/build/three.{core,module}.js → three.{core,module}.small.js
// (each names the file it was made from by its hash: tools/test/three-small.test.mjs)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

export const BUILD = new URL("../public/vendor/three/build/", import.meta.url), PARTS = ["three.core", "three.module"];
export const hashOf = (part) => createHash("sha256").update(readFileSync(new URL(`${part}.js`, BUILD))).digest("hex");

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { transformSync } = createRequire(import.meta.url)("esbuild"); // (comes with Hardhat)
  for (const part of PARTS) {
    const src = readFileSync(new URL(`${part}.js`, BUILD), "utf8");
    const { code } = transformSync(src, { minifyWhitespace: true, format: "esm", target: "esnext", legalComments: "inline" });
    // (the one names the other: the small ones go together, or a page would have two three.js)
    const out = `// ${part}.js without its comments and spaces (game/tools/three-small.mjs), from ${hashOf(part)}\n${code.replaceAll("./three.core.js", "./three.core.small.js")}`;
    writeFileSync(new URL(`${part}.small.js`, BUILD), out);
    console.log(`${part}: ${Math.round(src.length / 1024)} → ${Math.round(out.length / 1024)} KB`);
  }
}
