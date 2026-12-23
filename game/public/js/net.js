// Which chain the game plays on, and the player's own wallet there.
//
// Two chains, picked on the title screen and remembered in this browser:
//   - "testnet": Robinhood Chain Testnet, where the Send world was deployed
//     once. The player signs every move in their own wallet (Brave Wallet,
//     MetaMask, Rabby, ...); the game server forwards reads and signs only for
//     the cast. Time runs at its real pace: no time machine.
//   - "local": the practice chain inside the game server, with the same world,
//     every account unlocked and a time machine.
//
// Wallets are found with EIP-6963 (each wallet announces itself), falling
// back to window.ethereum for older ones. Robinhood Wallet is listed first.
//
// Served to the public (game/PUBLIC.md, /api/config says `public`), the page
// offers what the server opens to visitors: the shared practice world first
// (no wallet: the server keeps an account for this browser, NET.visitor, and
// it runs on real time), and the testnet once it is deployed. Nothing here
// assumes the page is on this machine: /api/config decides.

import { RH_WALLET, rhFirst } from "./sendrh/robinhood.js";

export const NET = {
  id: "local",
  testnet: false,
  ready: false,
  chainId: 31337,
  name: "Practice chain",
  rpcUrl: "",
  explorer: "",
  faucet: "",
  rpcPath: "/rpc",
  /** query string for /api calls that depend on the chain */
  q: "",
  /** what a play layer means by "1 ETH" (the testnet's ETH comes from a faucet, so it plays in thousandths) */
  ethUnit: 10n ** 18n,
  timeMachine: true,
  /** the page is a visitor's of the public game (/api/config), not this machine's own */
  public: false,
  /** practice as a visitor: the shared world, an account of this browser's own, no time machine, no characters to switch */
  visitor: false,
  /** SendRH.com, where a wallet on no account there can make one ("Create your SendRH account with this wallet") */
  sendrhSite: "https://sendrh.com",
  /** email sign-up is offered (always on this machine; on the public site once PUBLIC_EMAIL=1) */
  email: true,
  /** "Sign in with SendRH.com" is offered (the public site, once its client is set up: gate/sendrh-connect.mjs) */
  sendrh: false,
  /** the chains this page may play on */
  nets: ["testnet", "local"],
  /** a planned refresh of the shared practice world, { at, note? } from a week ahead (/api/config; engine/refresh.js) */
  refresh: null,
  /** the build the server ran when this page loaded (/api/config; engine/update.js refreshes onto a newer one), or null */
  build: null,
  /** the Playground is this player's to play and see (/api/config: on the public game, @send's alone) */
  playground: true,
};

const PREF = "send.net";
const pref = () => {
  try {
    return localStorage.getItem(PREF);
  } catch {
    return null;
  }
};
const TAB_NET = "send.net.tab"; // sessionStorage: the chain this tab plays on
const tabNet = () => {
  try {
    return sessionStorage.getItem(TAB_NET);
  } catch {
    return null;
  }
};
/** An old link's ?net=: read, then taken off the address (the chain is a setting, not a page: this tab keeps it). */
function takeNetQuery() {
  const q = new URLSearchParams(location.search);
  const asked = q.get("net");
  if (asked === null) return null;
  q.delete("net");
  try {
    history.replaceState(history.state, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash);
  } catch {}
  return asked;
}

/**
 * Sets NET from ?net=, the remembered choice, or (first visit) the testnet when the world is there.
 * A visitor of the public game: only what the server opens to visitors, practice first.
 */
export async function chooseNet() {
  const cfg = await fetch("/api/config").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const asked = takeNetQuery() ?? tabNet() ?? pref();
  let id = asked === "testnet" || asked === "local" ? asked : null;
  const tn = await fetch("/api/state?net=testnet").then((r) => r.json()).catch(() => null);
  NET.refresh = cfg?.refresh?.at ? cfg.refresh : null;
  NET.build = typeof cfg?.build === "string" ? cfg.build : null;
  NET.playground = cfg?.playground !== false;
  NET.ownerLands = cfg?.ownerLands !== false; // (the Kingdom Realm and the Sendlands: @send's alone on the public game)
  if (cfg?.public) {
    NET.public = true;
    NET.email = Boolean(cfg.email);
    NET.sendrh = Boolean(cfg.sendrhConnect);
    if (/^https?:\/\/[^/]+$/.test(cfg.sendrhSite ?? "")) NET.sendrhSite = cfg.sendrhSite;
    NET.nets = [...(cfg.practice ? ["local"] : []), ...(tn?.ready ? ["testnet"] : [])];
    if (!NET.nets.includes(id)) id = NET.nets[0] ?? "testnet";
  }
  if (!id) id = tn?.ready ? "testnet" : "local";
  NET.testnetReady = Boolean(tn?.ready);
  if (id === "local" && NET.public) Object.assign(NET, { visitor: true, timeMachine: false });
  try {
    sessionStorage.setItem(TAB_NET, id); // this tab's chain, for a reload and the Kingdom Realm's pages (realm/realm.js)
  } catch {}
  if (id === "testnet") {
    Object.assign(NET, {
      id,
      testnet: true,
      ready: Boolean(tn?.ready),
      chainId: tn?.chainId ?? 46630,
      name: tn?.name ?? "Robinhood Chain Testnet",
      rpcUrl: tn?.rpcUrl ?? "",
      explorer: tn?.explorer ?? "",
      faucet: tn?.faucet ?? "",
      rpcPath: "/rpc/testnet",
      q: "?net=testnet",
      ethUnit: 10n ** 15n,
      timeMachine: false,
    });
  }
  return NET;
}

/** Remembers the choice and reloads into the other chain. */
export function switchNet(id) {
  try {
    localStorage.setItem(PREF, id);
    sessionStorage.setItem(TAB_NET, id);
  } catch {}
  const u = new URL(location.href);
  u.searchParams.delete("net");
  u.pathname = "/";
  u.hash = "";
  location.replace(u.href);
}

/** A link to a transaction or address on the testnet's explorer (null on the practice chain). */
export function explorerLink(kind, id) {
  if (!NET.testnet || !NET.explorer || !id) return null;
  return `${NET.explorer}/${kind}/${id}`;
}

// --- the wallet ---------------------------------------------------------------------------
const WALLET_PREF = "send.wallet";
const found = new Map(); // rdns -> { info, provider }

addEventListener("eip6963:announceProvider", (e) => {
  const { info, provider } = e.detail ?? {};
  if (info?.rdns && provider) found.set(info.rdns, { info, provider });
});

export const Wallet = {
  provider: null,
  info: null,
  account: null,

  /** The wallets in this browser (asks them to announce themselves). */
  async list() {
    dispatchEvent(new Event("eip6963:requestProvider"));
    await new Promise((r) => setTimeout(r, 250));
    const out = rhFirst([...found.values()]); // Robinhood Wallet first (sendrh/robinhood.js)
    const eth = window.ethereum;
    if (!out.length && eth) out.push({ info: { rdns: eth.isRobinhoodMobileWallet ? RH_WALLET.rdns : "injected", name: eth.isRobinhoodMobileWallet ? RH_WALLET.name : eth.isBraveWallet ? "Brave Wallet" : eth.isMetaMask ? "MetaMask" : "Browser wallet", icon: null }, provider: eth });
    return out;
  },

  /** Picks up a wallet this browser already connected, without asking anything. */
  async restore() {
    const wanted = (() => {
      try {
        return localStorage.getItem(WALLET_PREF);
      } catch {
        return null;
      }
    })();
    if (!wanted) return null;
    const w = (await this.list()).find((x) => x.info.rdns === wanted);
    if (!w) return null;
    const accounts = await w.provider.request({ method: "eth_accounts" }).catch(() => []);
    if (!accounts?.[0]) return null;
    this.use(w, accounts[0]);
    return this.account;
  },

  /** Asks the wallet to connect (its pop-up). */
  async connect(w) {
    const accounts = await w.provider.request({ method: "eth_requestAccounts" });
    if (!accounts?.[0]) throw new Error("The wallet didn't share an account.");
    this.use(w, accounts[0]);
    try {
      localStorage.setItem(WALLET_PREF, w.info.rdns);
    } catch {}
    await this.ensureChain();
    return this.account;
  },

  use(w, account) {
    this.provider = w.provider;
    this.info = w.info;
    this.account = account;
    // a different account (or chain) is a different player: start the page again
    w.provider.on?.("accountsChanged", (a) => {
      if (String(a?.[0] ?? "").toLowerCase() !== String(this.account).toLowerCase()) location.reload();
    });
    w.provider.on?.("chainChanged", () => location.reload());
  },

  forget() {
    try {
      localStorage.removeItem(WALLET_PREF);
    } catch {}
    this.provider?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
  },

  /** Moves the wallet onto the game's chain, adding the chain first if the wallet doesn't know it. */
  async ensureChain() {
    const p = this.provider;
    const want = "0x" + NET.chainId.toString(16);
    const have = await p.request({ method: "eth_chainId" }).catch(() => null);
    if (have && BigInt(have) === BigInt(want)) return;
    try {
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] });
    } catch (e) {
      if (e?.code !== 4902 && !/unrecognized|not added|unknown chain/i.test(e?.message ?? "")) throw e;
      await p.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: want, chainName: NET.name, rpcUrls: [NET.rpcUrl], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, blockExplorerUrls: NET.explorer ? [NET.explorer] : [] }],
      });
    }
  },

  /** Asks the wallet to sign and send one transaction; resolves with its hash. */
  async sendTransaction(tx) {
    if (!this.provider) throw Object.assign(new Error("Connect your wallet first."), { userFacing: true });
    await this.ensureChain();
    dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "asking" } }));
    try {
      return await this.provider.request({ method: "eth_sendTransaction", params: [{ ...tx, from: this.account }] });
    } finally {
      dispatchEvent(new CustomEvent("forge:wallet", { detail: { phase: "done" } }));
    }
  },
};

/** Whether `addr` is the player's own wallet on the testnet (whose moves the wallet signs). */
export const isWalletAddr = (addr) => NET.testnet && Wallet.account && String(addr).toLowerCase() === Wallet.account.toLowerCase();

/** A wallet refusal: the player pressed Reject. */
export const isRejection = (e) => e?.code === 4001 || e?.code === "ACTION_REJECTED" || /user (rejected|denied|cancel)|rejected the request|request rejected/i.test(e?.message ?? "");
