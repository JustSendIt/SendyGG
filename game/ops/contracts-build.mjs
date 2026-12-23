// The production build of the contracts and their tests, a few files at a time, so it can run beside the live server.
//
//   npx hardhat --build-profile production --no-typechain run --no-compile game/ops/contracts-build.mjs
//
// `hardhat build` starts one compiler a file (the production profile compiles each file on its own), cores - 1 at
// once, and keeps every compiler's output in memory until the last one is done: a change of a core facet, which makes
// some 240 files stale, held 5.7 GB in node alone and wrote nothing for 33 minutes, then lost it all when it was
// stopped (2026-12-09: the Mac swapped and sendy.gg was down for 34 minutes). This is the same build through Hardhat's
// own build system: same profile, same compiler input, same artifacts and cache, in batches of BUILD_BATCH files with
// BUILD_COMPILERS at once. What a batch built is written before the next one starts, so memory stays at one batch's and
// a stopped build goes on where it was. Contracts first (everything the game reads), then the test files.
// `npx hardhat build --build-profile production` after it finds nothing to compile; it clears stale artifacts and
// writes the types.
//
//   BUILD_COMPILERS  compilers at once (3)
//   BUILD_BATCH      files a batch (16)
//   BUILD_SCOPE      contracts | tests | all (all)
import hre from "hardhat";

const whole = (name, or) => {
  const n = Number(process.env[name] || or);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number above 0`);
  return n;
};
const compilers = whole("BUILD_COMPILERS", 3);
const batch = whole("BUILD_BATCH", 16);
const scope = process.env.BUILD_SCOPE || "all";
if (!["contracts", "tests", "all"].includes(scope)) throw new Error("BUILD_SCOPE is contracts, tests or all");
const profile = hre.globalOptions.buildProfile ?? "production";

const of = { contracts: [], tests: [] };
for (const root of await hre.solidity.getRootFilePaths({ scope: "contracts" })) of[await hre.solidity.getScope(root)].push(root);

const t0 = Date.now();
const s = () => Math.round((Date.now() - t0) / 1000);
let built = 0;
for (const kind of scope === "all" ? ["contracts", "tests"] : [scope]) {
  const roots = of[kind];
  for (let i = 0; i < roots.length; i += batch) {
    const results = await hre.solidity.build(roots.slice(i, i + batch), { buildProfile: profile, concurrency: compilers, quiet: true });
    const bad = !hre.solidity.isSuccessfulBuildResult(results) || [...results.values()].some((r) => r.type === "BUILD_FAILURE");
    if (bad) {
      console.error(`contracts-build: a batch of the ${kind} did not compile (files ${i + 1} to ${Math.min(i + batch, roots.length)} of ${roots.length})`);
      process.exit(1);
    }
    const fresh = [...results.values()].filter((r) => r.type === "BUILD_SUCCESS").length;
    built += fresh;
    if (fresh) console.log(`contracts-build: ${kind} ${Math.min(i + batch, roots.length)}/${roots.length} (${fresh} compiled in this batch, ${s()} s, node ${Math.round(process.memoryUsage().rss / 1048576)} MB)`);
  }
}
console.log(`contracts-build: done, ${built} files compiled in ${s()} s (${profile} profile, ${compilers} compilers at once, ${batch} files a batch)`);
process.exit(0);
