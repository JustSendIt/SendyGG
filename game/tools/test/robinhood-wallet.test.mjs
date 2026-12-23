/**
 * Robinhood Wallet is the default wallet to sign in with (owner, 2026-12-04): public/js/sendrh/robinhood.js knows it by
 * the rdns and flag Robinhood registered for it, and puts it first; the sign-in list (sendrh/wallet.js) and the testnet
 * list (net.js) both go through it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RH_WALLET, isRobinhood, legacyName, rhFirst } from "../../public/js/sendrh/robinhood.js";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js");
const code = (f) => readFileSync(path.join(JS, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const w = (name, rdns, provider = {}) => ({ info: { name, rdns, uuid: rdns + "-uuid", icon: "" }, provider });

test("robinhood wallet: known by its registered rdns or its provider's flag, never by a name alone", () => {
  assert.equal(RH_WALLET.rdns, "com.robinhood.wallet");
  assert.equal(RH_WALLET.app, "robinhood-wallet://");
  assert.match(RH_WALLET.get, /^https:\/\/robinhood\.com\//);
  assert.equal(isRobinhood({ rdns: "com.robinhood.wallet", name: "Robinhood Wallet" }, {}), true);
  assert.equal(isRobinhood({ rdns: "legacy:Browser wallet" }, { isRobinhoodMobileWallet: true }), true);
  assert.equal(isRobinhood({ rdns: "io.metamask", name: "Robinhood Wallet" }, { isMetaMask: true }), false);
  assert.equal(isRobinhood({ rdns: "app.phantom", name: "Phantom" }, { isPhantom: true }), false);
  assert.equal(isRobinhood(undefined, undefined), false);
  assert.equal(legacyName({ isRobinhoodMobileWallet: true, isMetaMask: true }), "Robinhood Wallet");
  assert.equal(legacyName({ isMetaMask: true }), "MetaMask");
  assert.equal(legacyName({}), "Browser wallet");
});

test("robinhood wallet: first in the list, then the wallet used last, then the rest in the order they announced", () => {
  const mm = w("MetaMask", "io.metamask");
  const ph = w("Phantom", "app.phantom");
  const cb = w("Coinbase Wallet", "com.coinbase.wallet");
  const rh = w("Robinhood Wallet", "com.robinhood.wallet");
  assert.deepEqual(rhFirst([mm, ph, rh, cb]).map((x) => x.info.name), ["Robinhood Wallet", "MetaMask", "Phantom", "Coinbase Wallet"]);
  assert.deepEqual(rhFirst([mm, ph, rh, cb], "app.phantom").map((x) => x.info.name), ["Robinhood Wallet", "Phantom", "MetaMask", "Coinbase Wallet"]);
  assert.deepEqual(rhFirst([mm, ph, cb], "com.coinbase.wallet").map((x) => x.info.name), ["Coinbase Wallet", "MetaMask", "Phantom"]);
  const legacy = w("Robinhood Wallet", "legacy:x", { isRobinhoodMobileWallet: true });
  assert.equal(rhFirst([mm, legacy])[0], legacy);
  assert.deepEqual(rhFirst([]), []);
});

test("robinhood wallet: the sign-in list leads with it (or how to get it), and only Robinhood Wallet alone skips the list", () => {
  const src = code("sendrh/wallet.js");
  assert.match(src, /return rhFirst\(\[\.\.\.found\.values\(\)\], lastUsed\(\), keyOf\)/);
  assert.match(src, /list\.length === 1 && isRobinhood\(list\[0\]\.info, list\[0\]\.provider\) \? list\[0\] : await pick\(list, back\)/);
  assert.match(src, /const first = rh\s*\? \[row\(rh, true\)\]/, "Robinhood Wallet's own row comes first");
  assert.match(src, /h\("div\.rh-wallet-list", first\),\s*\.\.\.rest/, "...before the other wallets");
  assert.match(src, /"Other wallets"/);
  assert.match(src, /href: RH_WALLET\.get, target: "_blank"/, "Get Robinhood Wallet opens its official page");
  assert.match(src, /location\.href = RH_WALLET\.app/, "a phone opens the app");
  assert.match(src, /p\.isRobinhoodMobileWallet \? RH_WALLET\.rdns/, "an old-style Robinhood provider is keyed as itself");
});

test("robinhood wallet: the testnet's wallet list puts it first too", () => {
  const src = code("net.js");
  assert.match(src, /import \{ RH_WALLET, rhFirst \} from "\.\/sendrh\/robinhood\.js"/);
  assert.match(src, /const out = rhFirst\(\[\.\.\.found\.values\(\)\]\)/);
});
