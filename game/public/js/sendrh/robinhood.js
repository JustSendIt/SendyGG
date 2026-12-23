// Robinhood Wallet is the default wallet to sign in with (owner, 2026-12-04: "make the default sign-in wallet the RobinHood
// wallet"): first in every wallet list and the one a single press picks. It is a phone app (iOS, Android) whose own Web3
// browser gives pages a wallet; there is no extension. How it names itself is Robinhood's own entry in the wallet registry
// (id 8837dd94…683e, read 2026-12-04): EIP-6963 rdns com.robinhood.wallet, the flag isRobinhoodMobileWallet on the
// provider it injects, the app's link robinhood-wallet://. Robinhood's help page "Connect to dapps" says a page opened in
// that Web3 browser (the globe) connects with "Robinhood Wallet". No DOM here: sendrh/wallet.js and net.js use it, and
// tools/test/robinhood-wallet.test.mjs runs it.

export const RH_WALLET = Object.freeze({
  rdns: "com.robinhood.wallet",
  name: "Robinhood Wallet",
  emoji: "🪶",
  /** its official page (App Store, Google Play), checked 2026-12-04 */
  get: "https://robinhood.com/wallet/",
  /** opens the app (the link Robinhood registered for it) */
  app: "robinhood-wallet://",
});

/** Is this announced wallet (EIP-6963 info, and its provider) Robinhood Wallet? */
export function isRobinhood(info, provider) {
  return info?.rdns === RH_WALLET.rdns || provider?.isRobinhoodMobileWallet === true;
}

/** The name an old-style window.ethereum provider goes by, for a wallet that doesn't announce itself. */
export function legacyName(p) {
  return p?.isRobinhoodMobileWallet ? RH_WALLET.name : p?.isMetaMask ? "MetaMask" : p?.isCoinbaseWallet ? "Coinbase Wallet" : p?.isRabby ? "Rabby" : p?.isTrust ? "Trust Wallet" : p?.isBraveWallet ? "Brave Wallet" : p?.isPhantom ? "Phantom" : "Browser wallet";
}

/** Robinhood Wallet first, then the one this browser used last (`lastKey` by `keyOf`), then the rest as found. */
export function rhFirst(list, lastKey = "", keyOf = (info) => info?.rdns) {
  const rank = (w) => (isRobinhood(w.info, w.provider) ? 0 : lastKey && keyOf(w.info) === lastKey ? 1 : 2);
  return list.map((w, i) => [w, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([w]) => w);
}
