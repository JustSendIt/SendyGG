/**
 * The relay's guard against the diamond-only hooks (the 2026-10-28 security
 * review): a SendRH function that trusts `msg.sender == address(this)` (a
 * module's self-call) must never be relayable, because inside `rhRelay` the
 * sender is the diamond. LibRhAccounts lists them and `setRelayable` refuses
 * each one. This check finds them the way the review did, by a grep of the
 * facets for the self-call checks, and fails when one is missing from that list:
 * SendRH's facets, and the Sendlings group's (round-3 R27: their hooks guard
 * through a library helper, `LibSendling.requireDiamond()`,
 * `LibRally.requireDiamond()`, or a private `_onlyDiamond()`).
 */
import { expect } from "chai";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const CONTRACTS = path.resolve(import.meta.dirname, "..", "contracts");
const SENDRH = path.join(CONTRACTS, "sendrh");
const DIRS = [SENDRH, path.join(CONTRACTS, "sendlings")];
const SELF_CALL = [/\brequireSelfCall\(\)/, /msg\.sender\s*!=\s*address\(this\)/, /\b(?:Lib\w+\.)?requireDiamond\(\)/, /\b_onlyDiamond\(\)/];

/** Drops // and /* *\/ comments. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

/** Each external function of a source: its name, its canonical parameter types and its body. */
function functionsOf(src: string): { name: string; sig: string; body: string; external: boolean }[] {
  const out = [];
  const re = /function\s+(\w+)\s*\(([^)]*)\)[^{;]*\{/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
    }
    const types = m[2]
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => p.split(/\s+/)[0]);
    out.push({ name: m[1], sig: `${m[1]}(${types.join(",")})`, body: src.slice(re.lastIndex, i), external: /\b(external|public)\b/.test(m[0]) });
  }
  return out;
}

describe("SendRH relay guard", function () {
  it("refuses every function that trusts a self-call", async function () {
    const lib = await readFile(path.join(SENDRH, "libraries", "LibRhAccounts.sol"), "utf8");
    const listed = new Set([...lib.matchAll(/bytes4\(keccak256\("([^"]+)"\)\)/g)].map((m) => m[1]));
    const found: string[] = [];
    for (const dir of DIRS) {
      for (const f of (await readdir(dir)).filter((n) => n.endsWith("Facet.sol"))) {
        const src = code(await readFile(path.join(dir, f), "utf8"));
        // an external function that checks the self-call itself (a private helper's callers are the hooks)
        for (const fn of functionsOf(src)) {
          if (fn.external && SELF_CALL.some((re) => re.test(fn.body))) found.push(`${f}: ${fn.sig}`);
        }
      }
    }
    expect(found.length, "the grep finds the hooks").to.be.greaterThanOrEqual(16);
    const missing = found.filter((x) => !listed.has(x.split(": ")[1]));
    expect(missing, `diamond-only hooks setRelayable would accept:\n${missing.join("\n")}`).to.deep.equal([]);
  });
});
