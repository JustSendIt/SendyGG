// The Sendy World Kit's Solidity compiler (kit/diamond.js): solc 0.8.34, the Send diamond's own version, as the
// official WebAssembly build (public/vendor/solc/, its sha256 checked against binaries.soliditylang.org when it was
// vendored). A worker of its own, served under its own Content-Security-Policy (server.mjs): it may run this script,
// the compiler and WebAssembly, and nothing else. No network, no cookies, no page, no wallet: it gets source text and
// gives back the compiler's JSON.
//
//   postMessage({ id, name, source })  →  { id, out } (solc's standard JSON output) or { id, error }
const SOLJSON = "/vendor/solc/soljson-v0.8.34+commit.80d5c536.js";
const MAX = 24 * 1024;
let compile = null;

self.onmessage = (e) => {
  const { id, name, source } = e.data ?? {};
  try {
    if (typeof source !== "string" || !source.length || source.length > MAX) throw new Error(`the code must be 1 to ${MAX} characters`);
    if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(name ?? "")) throw new Error("a facet's name is letters and digits");
    if (!compile) {
      importScripts(SOLJSON);
      compile = self.Module.cwrap("solidity_compile", "string", ["string", "number", "number"]);
    }
    const input = {
      language: "Solidity",
      sources: { [`${name}.sol`]: { content: source } },
      settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 }, outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
    };
    postMessage({ id, out: JSON.parse(compile(JSON.stringify(input), 0, 0)) });
  } catch (err) {
    postMessage({ id, error: String(err?.message ?? err) });
  }
};
