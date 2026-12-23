// SendRH.com's tools, in one directory: what each website-only feature is, why it lives on SendRH.com
// (contracts/sendrh/DESIGN.md, decision 2: facts the chain can't read stay on the website), and the way there.
// The same directory is the Kiosk's (game/play/kiosk.js) and the Menu's "🌐 SendRH.com" sheet (openDirectory), so the
// two never drift. Names, rules and figures are SendRH.com's own (its README, nav and Arcade hub, 2026-12-10); the
// addresses come from the game server's list (game/sendrh/links.json, GET /api/rh/links): the game never fetches,
// proxies or copies those pages.
//   tabs(list)            a small set of ARIA tabs: one view at a time, so a sheet or a page stays short
//   linkOf(id, vars)      a SendRH.com address for a link id (a token filled in where the page takes one)
//   directory({ goPlace }) the groups (Trade & data, Market & paper, Frens & fun, Badges & checks), each a list of rows
//   directoryRows(id, goPlace) one group's rows alone (the Trading Desk's: game/play/trading.js)
//   openDirectory()       the Menu's sheet
import { h, clear } from "../ui.js";
import { useCss } from "../engine/ui-game.js";
import { rhLinks } from "./rh.js";

const isAddr = (v) => /^0x[0-9a-fA-F]{40}$/.test(String(v ?? "").trim());

let LINKS = null;
/** The server's list of SendRH.com pages (links.json), read once a page. */
export const links = async () => (LINKS ??= await rhLinks().catch(() => ({})));
/** A SendRH.com address for a link id, with a token filled in when the page takes one. */
export async function linkOf(id, vars = {}) {
  const L = await links();
  const site = /^https:\/\//.test(L.site ?? "") ? L.site : "https://sendrh.com";
  const e = (L.links ?? []).find((x) => x.id === id);
  let path = e?.path ?? "/";
  for (const [k, v] of Object.entries(vars)) if (v && e?.pathFor?.[k]) path = e.pathFor[k].replace(`{${k}}`, v);
  return site.replace(/\/$/, "") + (path.startsWith("/") ? path : "/" + path);
}
/** An outbound link styled as a button: it opens SendRH.com in a new tab (its address filled in when the list answers). */
export function outLink(label, tip, id, vars = {}, cls = "btn-ghost") {
  const a = h(`a.btn.${cls}.btn-sm.rhd-go`, { href: "https://sendrh.com/", target: "_blank", rel: "noopener noreferrer", "data-tip": tip }, label, h("span", { "aria-hidden": "true" }, " ↗"));
  linkOf(id, vars).then((href) => (a.href = href)).catch(() => {});
  return a;
}

/** The tools, grouped as SendRH.com's nav groups them. `here`: the place in Send Town with the on-chain counterpart. */
export const GROUPS = [
  {
    id: "trade",
    icon: "📈",
    label: "Trade & data",
    tip: "Send Dex, the Scanner, RWAs, your Watchlist, the wallet tracker and swaps",
    items: [
      { link: "dex", icon: "📈", title: "Send Dex", what: "Live charts, token scans, new pairs and the whole market, Robinhood Chain first, with a Swap in your own wallet beside every token.", why: "Prices, other chains and each token's history live off-chain, and every swap is signed in your own wallet: not your keys, not your crypto.", here: ["memes", "🐸 Send Town's test coins trade at the Meme Market"] },
      { link: "scanner", icon: "🔎", title: "Token scanner & New Pairs", what: "Scan any token or pool: liquidity, holders, contract powers, LP lock, block-0 buyers, bundlers and honeypot flags; the New Pairs radar for members.", why: "It reads outside security APIs, other chains and a token's whole log history. A contract only reads the chain as it stands, inside one block.", scan: true },
      { link: "rwa", icon: "🏛️", title: "RWAs", what: "Real-world-asset tokens on Robinhood Chain, with the evidence for each one: no health score on a real stock.", why: "It reads Robinhood's own registry, each issuer's contracts and outside market figures." },
      { link: "watchlist", icon: "⭐", title: "My Watchlist", what: "The real Robinhood Chain tokens you star, each with its live on-chain detail.", why: "Live USD figures for real tokens: Send Town's own public watchlist is on-chain.", here: ["plaza", "🤝 Frens Plaza keeps a public watchlist on-chain"] },
      { link: "tracker", icon: "🛰️", title: "Wallet tracker", what: "Any wallet's coins, live value and PNL, every buy and sell, saved with your own labels.", why: "A wallet's history is log history, not chain state: a contract can't look back through old blocks." },
      { link: "swap", icon: "🔁", title: "Swap & swap rewards", what: "Swap to $SEND in your own wallet; a swap worth at least $10 earns Send Power.", why: "A swap's worth is a USD figure." },
      { link: "data", icon: "🔑", title: "Send API & data keys", what: "The data behind SendRH.com for builders. A key costs a $1,000 $SEND burn a year: half for OG Silver, three-quarters for Bronze, free for Gold and Diamond.", why: "It's an off-chain API on SendRH.com's servers, and the burn is valued in USD." },
      { link: "callsUsd", icon: "💵", title: "USD on Send Calls", what: "Entry, peak and spend in dollars on every call.", why: "USD figures need a price feed.", here: ["calls", "📣 Send Town's calls settle in token terms, from on-chain prices"] },
    ],
  },
  {
    id: "desk",
    icon: "🕯️",
    label: "Market & paper",
    tip: "The Market Data desk, Fear & Greed, the Liquidity Map, the chart tools and Paper Trading",
    items: [
      { link: "market", icon: "📊", title: "Market Data", what: "A trading desk in tabs: the live ETH, BTC and SOL chart (the average of three exchanges), the market map, tokens, chains, RWAs, your Watchlist, calls and search.", why: "USD prices and collected snapshots come from outside the chain, and Send Town adds no price oracle.", here: ["trading", "🕯️ The Trading Desk shows it live"] },
      { link: "feargreed", icon: "🌡️", title: "Send Fear & Greed Index", what: "0 is fear, 100 is greed: SendRH.com's own index, from momentum, volatility, breadth, funding, positioning and order books. For the market, ETH, BTC or SOL.", why: "All six readings come from exchanges and outside figures.", here: ["trading", "🕯️ The Trading Desk's dial"] },
      { link: "liquidity", icon: "🔥", title: "Liquidity Map", what: "Where the big orders are waiting, as a heat map over the price, and two balls a coin: green for long, pink for short.", why: "It reads exchanges' order books and open positions." },
      { link: "charttools", icon: "✏️", title: "Chart tools", what: "On any price chart: lines you draw and 43 indicators, for everyone; chart patterns, signal dots and 🔔 alerts, for verified members.", why: "The charts are SendRH.com's: price history lives off-chain." },
      { link: "paper", icon: "🤖", title: "Paper Trading", what: "Bots that trade with pretend cash on nine chains, by a ready-made strategy or your own, and 🧪 Backtest, which replays one over old prices. For verified members.", why: "It runs on real prices, round the clock, on SendRH.com's server.", here: ["trading", "💵 Practice with play dollars here"] },
      { link: "perps", icon: "⚡", title: "Paper Perps", what: "Longs and shorts on BTC, ETH and SOL put up with Send Power instead of money, on a live chart. For verified members.", why: "Send Power is SendRH.com's alone, so it's only ever put up there." },
    ],
  },
  {
    id: "social",
    icon: "🤝",
    label: "Frens & fun",
    tip: "Messages and Frens, Rockets, the Send Arcade, the music player, Rocketize Pic and Sendy's chat",
    items: [
      { link: "messages", icon: "✉️", title: "Messages & Frens", what: "Follow someone and it's a Fren request; follow each other and you're Frens. Chat in private: messages are locked in your own browser, so not even SendRH.com can read them.", why: "The keys never leave your browser on SendRH.com, so no contract, and not this game, can open your chats.", here: ["plaza", "🤝 Frens Plaza: Fren requests in Send Town, on-chain"] },
      { link: "messages", icon: "🚀", title: "Rockets", what: "A message that can carry ETH or $SEND, sent from your own wallet straight to your Fren's on Robinhood Chain. Nothing is held in between.", why: "It moves real coins on Robinhood Chain; Sendy Universe plays with free play money." },
      { link: "arcade", icon: "🕹️", title: "Send Arcade", what: "Eleven games played with your Send Power: Rocket Ride, Just Spin It, Dice, Mines, Plinko, Blackjack, Roulette, Keno, Coinflip, Send Poker and Send Chess. A free stack to try them.", why: "Send Power is SendRH.com's alone: its games move the Send Power on your account there.", here: ["arcade", "🕹️ The Send Arcade in Send Town: Just Spin It, free"] },
      { link: "music", icon: "🎵", title: "The music player", what: "The site's playlist: its theme and \"SEND IT 🚀\" by @WisdomPrime123, all in order or one on repeat.", why: "The songs belong to their makers and play on SendRH.com; Sendy Universe plays its own score." },
      { link: "rocketize", icon: "🖼️", title: "Rocketize Pic", what: "Add rockets to a picture, then download it or make it your profile picture: it comes here too when you sign in with Send.", why: "A picture editor on the website: your SendRH.com picture is what this game shows." },
      { link: "sendy", icon: "🤖", title: "Sendy's chat", what: "Ask Sendy anything about SendRH.com.", why: "An AI service, not a contract." },
    ],
  },
  {
    id: "badges",
    icon: "🏅",
    label: "Badges & checks",
    tip: "OG tiers, Diamond Hands, the Holder Boost, the $100 bought check, sign-up and Sign in with Send",
    items: [
      { link: "holdings", icon: "🏅", title: "OG tiers", what: "Diamond 20×, Gold 10×, Silver 5×, Bronze 3× Send Power. Diamond and Gold needed both $SEND and $GWC; since the beta ended, Silver and Bronze need only $SEND. Selling out of $GWC drops Diamond or Gold to Silver; selling out of $SEND ends it.", why: "A tier is decided by your earliest market buys, from before the diamond existed, and a USD floor." },
      { link: "holdings", icon: "💎", title: "Diamond Hands", what: "Eleven tiers from Paper Grip to Immortal Diamond (two years, ×100) for holding without selling. Only a sale resets the streak; moving coins only pauses it.", why: "Telling a sale from a plain transfer means following coins through other contracts' receipts: a contract can't see those." },
      { link: "holdings", icon: "💪", title: "Holder Boost", what: "A Send Power boost that grows with the share of $SEND you hold and how long you've held it.", why: "It reads your linked wallets' real $SEND and a USD floor; no oracle is added here." },
      { link: "holdings", icon: "🧾", title: "The $100 bought check", what: "Posting, calling and most actions on SendRH.com need $100 of $SEND bought across your linked wallets (a buy counts once held 24 hours), with $10 of it still held. Profile settings and a text post on your own wall don't.", why: "\"Bought\" is history and $100 is a USD price.", here: ["idoffice", "🪪 In Send Town, joining takes one signature: no holder check"] },
      { link: "join", icon: "🆓", title: "Open sign-up & Burn Verification", what: "No invite needed: an email or a wallet makes a SendRH.com account. A wallet that can't sign, like GMGN, proves itself with Burn Verification 🔥, a tiny exact burn of $SEND or ETH.", why: "Accounts and their wallets live on SendRH.com; Sign in with Send brings yours here." },
      { link: "developers", icon: "🔐", title: "Sign in with Send", what: "How this game signs you in: you tick what it may see, such as your handle, Send ID, Send Power and picture, never your email or wallets.", why: "SendRH.com is the provider; apps like Sendy Universe only ask." },
    ],
  },
];

/** A small set of tabs (ARIA): `list` is [{ id, label, tip, view: () => element }]; views are built when first shown. */
export function tabs(list, { label = "Views", start = list[0]?.id, cls = "" } = {}) {
  useCss("css/rh-directory.css");
  const panel = h("div.rhd-panel", { role: "tabpanel" });
  const built = new Map();
  const btns = list.map((t, i) =>
    h(
      "button.rhd-tab",
      { type: "button", role: "tab", id: `rhd-tab-${t.id}`, "aria-selected": "false", tabindex: "-1", "data-tip": t.tip, "data-tab": t.id, onclick: () => show(t.id, true), onkeydown: (e) => key(e, i) },
      t.label,
    ),
  );
  const bar = h("div.rhd-tabs", { role: "tablist", "aria-label": label }, btns);
  function show(id, focus = false) {
    const k = Math.max(0, list.findIndex((t) => t.id === id));
    btns.forEach((b, i) => {
      b.setAttribute("aria-selected", String(i === k));
      b.tabIndex = i === k ? 0 : -1;
    });
    panel.setAttribute("aria-labelledby", btns[k].id);
    if (!built.has(k)) built.set(k, list[k].view());
    clear(panel, built.get(k));
    if (focus) btns[k].focus({ preventScroll: true });
  }
  function key(e, i) {
    const n = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (e.key === "Home" || e.key === "End") (e.preventDefault(), show(list[e.key === "Home" ? 0 : list.length - 1].id, true));
    else if (n) (e.preventDefault(), show(list[(i + n + list.length) % list.length].id, true));
  }
  show(start);
  return { el: h(`div.rhd${cls ? "." + cls : ""}`, bar, panel), show };
}

/** One tool: what it is, a fold with why it lives on SendRH.com, the way there, and Send Town's counterpart. */
function row(f, goPlace) {
  const why = h("details.rhd-why", h("summary", { "data-tip": `Why ${f.title} lives on SendRH.com, and not on-chain here` }, "Why on SendRH.com?"), h("p", f.why));
  const here = f.here && goPlace ? h("button.chip.btnlike.rhd-here", { type: "button", "data-tip": "Walks to the place in Send Town with the on-chain counterpart", onclick: () => goPlace(f.here[0]) }, `${f.here[1]} →`) : null;
  const scan = f.scan ? scanBox() : null;
  return h(
    "li.rhd-row",
    h("span.rhd-ico", { "aria-hidden": "true" }, f.icon),
    h("div.rhd-t", h("b", f.title), h("span.rhd-what", f.what), scan, h("div.rhd-more", why, here)),
    f.scan ? null : outLink("Open", `Opens ${f.title} on SendRH.com in a new tab`, f.link),
  );
}
/** The scanner's own row: a token address goes straight into the scan. */
function scanBox() {
  const input = h("input.rhd-scan-in", { type: "text", placeholder: "0x… a Robinhood Chain token", autocomplete: "off", spellcheck: "false", "aria-label": "Token address to scan on SendRH.com", "data-tip": "Any real token's contract address: Send Town's test coins live only on this game's chain" });
  const go = outLink("Scan", "Opens SendRH.com's scanner (on this token, when you've pasted one) in a new tab", "scanner");
  const note = h("small.rhd-scan-note", { "aria-live": "polite" });
  input.addEventListener("input", async () => {
    const v = input.value.trim();
    go.href = await linkOf("scanner", isAddr(v) ? { token: v } : {});
    note.textContent = v && !isAddr(v) ? "That isn't a token address (0x and 40 hex characters)." : "";
  });
  return h("div.rhd-scan", input, go, note);
}

/** One group's rows alone (the Trading Desk's "On SendRH.com" tab). */
export const directoryRows = (id, goPlace = null) => h("ul.rhd-list", GROUPS.find((g) => g.id === id).items.map((f) => row(f, goPlace)));

/** The directory: a tab a group, one group at a time. `goPlace(id)` walks to a Send Town place (omit it for no chips). */
export function directory({ goPlace = null, start = "trade", extra = [] } = {}) {
  const views = GROUPS.map((g) => ({ id: g.id, label: `${g.icon} ${g.label}`, tip: g.tip, view: () => h("ul.rhd-list", g.items.map((f) => row(f, goPlace))) }));
  return tabs([...views, ...extra], { label: "SendRH.com's tools", start, cls: "rhd-dir" }).el;
}

/** The Menu's 🌐 SendRH.com sheet: the directory, and the way to the Kiosk in Send Town. */
export async function openDirectory() {
  const M = await import("../meta/menu.js");
  const goPlace = (id) => (M.closePanel(), M.openPlace(id));
  M.panel({
    id: "sendrh",
    title: "🌐 SendRH.com",
    wide: true,
    body: [
      h("p.rhd-lede", "Your Send ID, Send Power and picture come from SendRH.com. These tools stay on the website because they need what a contract can't read: dollar prices, other chains, a token's history, or keys that never leave your browser. Each opens in a new tab."),
      directory({ goPlace }),
      h("div.rhd-foot", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Walks to the SendRH.com Kiosk in Send Town: the same tools, and a quick card game about where each one lives", onclick: () => goPlace("kiosk") }, "ℹ️ The Kiosk in Send Town"), outLink("SendRH.com", "Opens SendRH.com's home page in a new tab", "sendy")),
    ],
  });
}
