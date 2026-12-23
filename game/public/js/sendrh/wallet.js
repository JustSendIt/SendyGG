// "Connect wallet (SendRH account)" (owner, 2026-12-02: "Allow users to connect to the game with their wallet that verifies
// their SendRH.com account if a user used their wallet to create an account"). The wallet on the player's SendRH.com account
// signs a sign-in message for this game, here (one signature: no gas, nothing approved), and the game's server asks
// sendrh.com which member that wallet is on (gate/sendrh-connect.mjs walletSignIn). There is no trip to sendrh.com, so a
// phone whose browser drops the trip's cookie on the way back (Safari, a wallet's own browser) signs in all the same.
// Wallets are found and asked the way SendRH.com's own sign-in does it (JustSendIt public/wallet.js): EIP-6963 with
// window.ethereum folded in, the message as hex (MetaMask shows its sign-in panel only then) with one plain-text retry for
// a wallet that wants text, and a refusal (4001) is "cancelled", which says nothing. Robinhood Wallet is the default
// (sendrh/robinhood.js): first in the list and focused, or how to get it when it isn't here; the others follow.
import { NET } from "../net.js";
import { h, modal } from "../ui.js";
import { connectSendrh, outcomeText } from "./connect.js";
import { RH_WALLET, isRobinhood, legacyName, rhFirst } from "./robinhood.js";

const PREF = "send.wallet.sendrh"; // the wallet this browser signed in with last: next after Robinhood Wallet in the list
const found = new Map(); // rdns | uuid | name -> { info, provider }
const keyOf = (info) => info?.rdns || info?.uuid || info?.name || "unknown";
addEventListener("eip6963:announceProvider", (e) => {
  const { info, provider } = e.detail ?? {};
  if (info && provider) found.set(keyOf(info), { info, provider });
});
const ask = () => {
  try {
    dispatchEvent(new Event("eip6963:requestProvider"));
  } catch {}
};
ask();

const lastUsed = () => {
  try {
    return localStorage.getItem(PREF) ?? "";
  } catch {
    return "";
  }
};

/** The wallets in this browser: the ones that announced themselves, and window.ethereum's (each of several) when it didn't. */
export async function walletsHere() {
  ask();
  await new Promise((r) => setTimeout(r, 250));
  const eth = globalThis.window?.ethereum;
  for (const p of eth ? (Array.isArray(eth.providers) && eth.providers.length ? eth.providers : [eth]) : []) {
    if ([...found.values()].some((v) => v.provider === p)) continue;
    const name = legacyName(p);
    const key = p.isRobinhoodMobileWallet ? RH_WALLET.rdns : "legacy:" + name;
    if (!found.has(key)) found.set(key, { info: { rdns: key, name, icon: "" }, provider: p });
  }
  return rhFirst([...found.values()], lastUsed(), keyOf);
}

/** A phone with no wallet in its browser: this page opened in a wallet app's own browser (links measured by SendRH.com). */
const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent ?? "") || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent ?? ""));
const APPS = [
  { name: "MetaMask", emoji: "🦊", open: (full, bare) => "https://metamask.app.link/dapp/" + bare },
  { name: "Coinbase Wallet", emoji: "🔵", open: (full) => "https://go.cb-w.com/dapp?cb_url=" + encodeURIComponent(full) },
  { name: "Phantom", emoji: "👻", open: (full) => "https://phantom.app/ul/browse/" + encodeURIComponent(full) + "?ref=" + encodeURIComponent(location.origin) },
  { name: "Trust Wallet", emoji: "🛡️", open: (full) => "https://link.trustwallet.com/open_url?coin_id=60&url=" + encodeURIComponent(full) },
];

/** What a wallet's refusal means, in words to act on (EIP-1193 / EIP-1474 codes, and wallets that use them loosely). */
export function explain(e) {
  const code = e?.code;
  const m = typeof e === "string" ? e : String(e?.message || e?.data?.message || "");
  if (m === "cancelled" || code === 4001 || code === "ACTION_REJECTED" || /user (rejected|denied|cancel|declined)|rejected the request|denied (message|transaction|account)/i.test(m)) return new Error("cancelled");
  if (code === -32002 || /already pending|request already|already (processing|in progress)/i.test(m)) return new Error("Your wallet already has a request open: open the wallet, approve or dismiss it, then try again.");
  if (code === 4100 || code === 4200 || /unsupported method|method not (supported|found)|unauthorized/i.test(m)) return new Error("This wallet can't sign a message here: try another wallet, or Sign in with SendRH.com.");
  if (code === 4900 || code === 4901 || /disconnected|not connected|no accounts|unlock/i.test(m)) return new Error("Your wallet is locked or disconnected: unlock it, then try again.");
  return new Error(m.replace(/^(MetaMask|Coinbase Wallet|Phantom|Rabby|Trust Wallet)[^:]*:\s*/i, "").trim() || "The wallet couldn't do that: try again.");
}
const utf8Hex = (s) => "0x" + Array.from(new TextEncoder().encode(String(s)), (b) => b.toString(16).padStart(2, "0")).join("");
const wantsText = (e) => e?.code === -32602 || e?.code === -32000 || /invalid param|must be a (utf-?8 )?string|not a hex|expected string/i.test(String(e?.message ?? ""));
/** personal_sign: the message as hex (EIP-191 data), and once more as text for a wallet that refuses hex. */
export async function signWith(provider, address, message) {
  let sig;
  try {
    try {
      sig = await provider.request({ method: "personal_sign", params: [utf8Hex(message), address] });
    } catch (e) {
      if (!wantsText(e)) throw e;
      sig = await provider.request({ method: "personal_sign", params: [String(message), address] });
    }
  } catch (e) {
    throw explain(e);
  }
  if (typeof sig !== "string" || !/^0x[0-9a-fA-F]{2,}$/.test(sig)) throw new Error("The wallet didn't give a signature: try again, or try another wallet.");
  return sig;
}

/** The usual trip to sendrh.com: back to `back` (a place), or from the title to the title (guest.js signInSendrh). */
const trip = (back) => (back ? connectSendrh(back) : location.assign("/api/sendrh/connect"));

/**
 * A phone without Robinhood Wallet in this browser: this page's link goes on the clipboard and the app opens, where its
 * Web3 browser (the globe) takes the link and the sign-in happens there.
 */
function openRobinhood(full) {
  try {
    navigator.clipboard?.writeText(full)?.catch?.(() => {});
  } catch {}
  location.href = RH_WALLET.app;
}

/**
 * The list to pick a wallet from; resolves with the one picked, or null. Robinhood Wallet is the first row and the one
 * focused (a press of Enter, or one tap, connects it); the others follow under "Other wallets". Without it here: "Get
 * Robinhood Wallet" on a computer (its official page), "Open in Robinhood Wallet" on a phone, then the other wallets.
 */
function pick(list, back) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (w, closed = false) => {
      if (done) return;
      done = true;
      if (!closed) m.close();
      resolve(w);
    };
    const full = location.href;
    const bare = location.host + location.pathname + location.search;
    const phone = isPhone();
    const last = lastUsed();
    const rh = list.find((w) => isRobinhood(w.info, w.provider));
    const others = list.filter((w) => w !== rh);
    const row = (w, main = false) =>
      h(
        `button.btn.rh-wallet${main ? ".btn-primary.rh-wallet-default" : ".btn-ghost"}`,
        { type: "button", "data-tip": `Sign in with ${w.info.name}`, onclick: () => finish(w) },
        w.info.icon && /^data:image\//.test(w.info.icon) ? h("img", { src: w.info.icon, alt: "", width: 28, height: 28 }) : h("span.rh-wallet-dot", main ? RH_WALLET.emoji : "👛"),
        h("span", w.info.name || "Wallet"),
        main ? h("small", "Connect →") : keyOf(w.info) === last ? h("small", "last used") : null,
      );
    const said = h("p.rh-wallet-what.rh-wallet-said", { role: "status", hidden: true });
    const getRh = h(
      "a.btn.btn-ghost.rh-wallet.rh-wallet-get",
      { href: RH_WALLET.get, target: "_blank", rel: "noopener", "data-tip": "Robinhood's own page for its wallet app (App Store, Google Play). On your phone, open this page in its Web3 browser (the globe) and connect there" },
      h("span.rh-wallet-dot", phone ? "⬇️" : RH_WALLET.emoji),
      h("span", `Get ${RH_WALLET.name} ↗`),
      phone ? null : h("small", "phone app"),
    );
    const first = rh
      ? [row(rh, true)]
      : phone
        ? [
            h(
              "button.btn.btn-primary.rh-wallet.rh-wallet-default.rh-wallet-open",
              {
                type: "button",
                "data-tip": "Copies this page's link and opens Robinhood Wallet: tap Web3 (the globe), paste the link, then Connect wallet",
                onclick: () => {
                  said.hidden = false;
                  said.textContent = "Link copied. In Robinhood Wallet, tap Web3 (the globe), paste it, then press Connect wallet there.";
                  openRobinhood(full);
                },
              },
              h("span.rh-wallet-dot", RH_WALLET.emoji),
              h("span", `Open in ${RH_WALLET.name}`),
            ),
            said,
            getRh,
          ]
        : [getRh];
    const rest = others.length
      ? [h("p.rh-wallet-sub", "Other wallets"), h("div.rh-wallet-list", others.map((w) => row(w)))]
      : [
          h("p.rh-wallet-sub", "Other wallets"),
          h("p.rh-wallet-what", phone ? "Or open this page in another wallet app's own browser, then press Connect wallet again:" : "No other wallet in this browser: add a wallet extension (MetaMask, Rabby, Phantom, Coinbase Wallet), or sign in with SendRH.com instead."),
          phone
            ? h(
                "div.rh-wallet-list",
                APPS.map((a) => h("a.btn.btn-ghost.rh-wallet", { href: a.open(full, bare), rel: "noopener", "data-tip": `Opens this page inside ${a.name}` }, h("span.rh-wallet-dot", a.emoji), h("span", `Open in ${a.name}`))),
              )
            : null,
        ];
    const body = h(
      "div.rh-wallets",
      h("p.rh-wallet-what", "Pick the wallet on your SendRH.com account. It asks you to sign a sign-in message for this game: no gas, nothing is sent or approved."),
      h("div.rh-wallet-list", first),
      ...rest,
    );
    const m = modal("Connect wallet", body, {
      actions: [h("button.btn.btn-ghost", { type: "button", "data-tip": "Signs in at SendRH.com instead (a quick trip there and back)", onclick: () => (finish(null), trip(back)) }, "🔗 Sign in with SendRH.com instead")],
      onclose: () => finish(null, true),
    });
    m.el.classList.add("rh-wallet-modal"); // over the title screen, where the button is
  });
}

/**
 * The whole sign-in: the wallet, its account, the message, the signature, and what sendrh.com says. Resolves with
 * { outcome, text? } (gate/sendrh-connect.mjs WALLET_OUTCOMES); "ok" reloads the page (the title says "Connected"),
 * "consent" takes the usual trip to sendrh.com once. Throws "cancelled" when the player closed the list or the wallet.
 */
export async function walletSignIn({ back } = {}) {
  const list = await walletsHere();
  // Robinhood Wallet alone here: one press signs in with it. Anything else opens the list (with Robinhood Wallet, or
  // how to get it, first).
  const w = list.length === 1 && isRobinhood(list[0].info, list[0].provider) ? list[0] : await pick(list, back);
  if (!w) throw new Error("cancelled");
  let address;
  try {
    [address] = await w.provider.request({ method: "eth_requestAccounts" });
  } catch (e) {
    throw explain(e);
  }
  if (!address) throw new Error("The wallet didn't share an account: unlock it, then try again.");
  try {
    localStorage.setItem(PREF, keyOf(w.info));
  } catch {}
  const r = await fetch(`/api/sendrh/wallet?address=${encodeURIComponent(address)}`, { headers: { accept: "application/json" } });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.message) throw new Error(j?.error ?? "The game couldn't start a wallet sign-in just now: try again in a minute.");
  const signature = await signWith(w.provider, address, j.message);
  const a = await fetch("/api/sendrh/wallet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, message: j.message, signature }) });
  const out = await a.json().catch(() => null);
  if (!a.ok || !out?.outcome) throw new Error(out?.error ?? "The game didn't answer just now: try again in a minute.");
  if (out.outcome === "ok") location.reload();
  if (out.outcome === "consent") setTimeout(() => trip(back), 1600);
  return out;
}

/** What each answer means, in the page's words: the trip's own (sendrh/connect.js OUTCOME_TEXT) where they're the same. */
export function walletText(out) {
  if (out.outcome === "ok") return "✓ Connected with SendRH.com.";
  if (out.outcome === "consent") return "Your wallet checks out. SendRH.com needs you there once (to allow this game, or for your sign-in's second step): taking you there…";
  if (out.outcome === "none") return "This wallet isn't on a SendRH.com account yet. Make one with it there, then come back and connect.";
  if (out.outcome === "bad") return out.text ? `SendRH.com couldn't check that signature: ${out.text}.` : "That signature didn't check out: try again.";
  return outcomeText(out.outcome);
}

/**
 * "🦊 Connect wallet (SendRH account)": a button that runs walletSignIn and shows what happened through `tell(note)` (the
 * title, whose button is the short "🦊 Connect wallet", puts it at the top of its menu, the ID Office's card under its buttons). A wallet on no account gets "Create your
 * SendRH account with this wallet", which opens sendrh.com's sign-up in a new tab.
 */
export function walletButton({ tell, back, cls = "btn-ghost", label = "🦊 Connect wallet (SendRH account)" } = {}) {
  let busy = false;
  const b = h(
    `button.btn.${cls}.rh-wallet-go`,
    {
      type: "button",
      "data-tip": "Sign in with the wallet you made your SendRH.com account with (or one you linked there): one signature in your wallet, no gas, nothing approved",
      onclick: async () => {
        if (busy) return;
        busy = true;
        b.setAttribute("aria-busy", "true");
        try {
          const out = await walletSignIn({ back });
          const note = h(`p.title-note.rh-connect-note${out.outcome === "ok" || out.outcome === "consent" ? ".good" : out.outcome === "none" ? "" : ".bad"}`, { role: "status" }, walletText(out));
          if (out.outcome === "none") {
            note.append(
              " ",
              h("a.btn.btn-primary.btn-sm.rh-wallet-create", { href: `${NET.sendrhSite}/?join=wallet`, target: "_blank", rel: "noopener", "data-tip": "Opens SendRH.com's sign-up in a new tab: pick Connect wallet there and use this same wallet" }, "Create your SendRH account with this wallet ↗"),
            );
          }
          tell?.(note);
        } catch (e) {
          if (e?.message !== "cancelled") tell?.(h("p.title-note.rh-connect-note.bad", { role: "status" }, String(e?.message ?? e)));
        } finally {
          busy = false;
          b.removeAttribute("aria-busy");
        }
      },
    },
    label,
  );
  return b;
}
