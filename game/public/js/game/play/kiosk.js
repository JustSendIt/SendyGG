// The SendRH.com Kiosk (Send Town): an information booth for the website-only features
// (contracts/sendrh/DESIGN.md, decision 2: facts the chain can't read stay on SendRH.com).
//   The booth           "Chain or website?": a quick card game about where each feature lives, and why
//   SendRH.com's tools  the directory the Menu's 🌐 SendRH.com sheet shows too (js/sendrh/directory.js): Send Dex, the
//                       Scanner, Market Data, RWAs, the Watchlist, the tracker, swaps, the Send API; Messages and Frens,
//                       Rockets, the Send Arcade, the music player, Rocketize Pic, Sendy's chat; OG tiers, Diamond Hands,
//                       the Holder Boost, the $100 bought check, open sign-up and Burn Verification, Sign in with Send:
//                       what each is, why it lives on the website, the way there, and what Send Town has instead
// Links come from the game server's list (rhLinks); the game never fetches or proxies those pages.
import { h, clear } from "../../ui.js";
import { burst, floatText, shake } from "../../engine/juice.js";
import { rewards, say, station, useCss } from "../../engine/ui-game.js";
import { directory } from "../../sendrh/directory.js";
import { store } from "./idoffice.js";

/** "Chain or website?": where each feature lives, and the reason (SendRH.com's features as of 2026-12-10). */
const DECK = [
  ["The daily check-in", "chain", "rhCheckIn pays once a day, on-chain, and opens again at 00:00 UTC."],
  ["Biggest Sender, the weekly race", "chain", "The race counts base points on-chain and anyone may settle a finished week."],
  ["Strikes and the buy-out", "chain", "The read-only ladder and the SEND buy-out are rhAccounts' own state."],
  ["Invite codes", "chain", "The chain keeps each code key's address and checks its signature; the code itself never goes on-chain."],
  ["Posts on the Send Wall", "chain", "The chain keeps each post's salted hash, author and time; the game server keeps the words."],
  ["Fren requests in Send Town", "chain", "A follow is on-chain (rhSocial): one way is a Fren request, both ways and you're Frens."],
  ["Communities going live", "chain", "Ten verified holders, read on-chain across each member's linked wallets."],
  ["The Wall Style readability check", "chain", "rhWallStyleCheck does the site's contrast arithmetic exactly, on-chain."],
  ["XP counter decay", "chain", "Applied lazily, day by day, exactly as the site's midnight sweep would."],
  ["Send Dex", "web", "Charts, scans and the whole market need prices, other chains and history."],
  ["The token scanner", "web", "It reads outside APIs, other chains and log history."],
  ["The wallet tracker", "web", "A wallet's whole history is log history, not chain state."],
  ["Private Messages", "web", "Each message is locked in your own browser on SendRH.com: not even the site can read it."],
  ["Rockets", "web", "A real send of ETH or $SEND from your own wallet on Robinhood Chain."],
  ["The Send Arcade's eleven games", "web", "They move the Send Power on your SendRH.com account, and Send Power is SendRH.com's alone."],
  ["Paper Trading", "web", "Its bots trade real prices, round the clock, with pretend cash. (The Trading Desk here has play dollars.)"],
  ["The Liquidity Map", "web", "It reads exchanges' order books, which no contract can see."],
  ["The Fear & Greed Index", "web", "All six of its readings come from exchanges. The Trading Desk shows it here, to look at."],
  ["Holder Boost", "web", "It reads your linked wallets' real $SEND, and no oracle is added."],
  ["OG tiers", "web", "They're decided by buys from before the diamond existed."],
  ["Diamond Hands", "web", "Telling a sale from a transfer needs other contracts' receipts."],
  ["The $100 bought check", "web", "\"Bought\" is history; $100 is a USD price."],
  ["Burn Verification", "web", "It finds a wallet's exact tiny burn in Robinhood Chain's history, then links it to a SendRH.com account."],
  ["Send API keys", "web", "An off-chain API, with burns valued in USD."],
];

export default {
  hostWho: 7,
  host: "Gm! Some SendRH.com tools can't live in a contract, so I keep the map to them. Play a round?",
  intro: [
    { who: 7, text: "I'm Pepe. I buy every launch, so I know every tool on SendRH.com." },
    { who: 7, text: "Everything in Send Town is on-chain: your Send ID, your posts' proofs, your XP, the races. But some tools need things a contract can't read: dollar prices, other chains, or a token's whole history." },
    { act: "point", text: "Those stay on SendRH.com. Each tool here says what it does, why it lives there, and what Send Town has instead. The Menu's 🌐 SendRH.com has them too." },
  ],

  async ready() {
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/kiosk.css");
    root.append(h("div.pl-kiosk-layout", booth(), tools(ctx)));
  },
};

// --- the booth: Chain or website? -----------------------------------------------------------------------
function booth() {
  const BEST = "sendrh.kiosk.best";
  let order = [];
  let i = 0;
  let streak = 0;
  let score = 0;
  let answered = false;
  const shuffle = () => {
    order = DECK.map((_, k) => k);
    for (let k = order.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [order[k], order[j]] = [order[j], order[k]];
    }
    i = 0;
  };
  shuffle();
  const card = h("div.pl-kiosk-card", { "aria-live": "polite" });
  const tally = h("div.pl-kiosk-tally");
  const drawTally = () => clear(tally, rewards([{ icon: "✅", text: `${score} right` }, { icon: "🔥", text: `streak ${streak}`, kind: streak >= 3 ? "gold" : "" }, { icon: "🏆", text: `best ${store.get(BEST, 0)}`, kind: "ice" }]));
  const pickBtn = (label, icon, side, tip) => h("button.btn.btn-gold.pl-kiosk-pick", { type: "button", "data-tip": tip, onclick: (e) => answer(side, e.currentTarget) }, h("span", { "aria-hidden": "true" }, icon), " ", label);
  const chainB = pickBtn("On-chain in Send Town", "⛓️", "chain", "You think it lives on the diamond, playable here");
  const webB = pickBtn("On SendRH.com", "🌐", "web", "You think it stays on the website");
  const nextB = h("button.btn.btn-gold.pl-kiosk-next", { type: "button", "data-tip": "The next card", hidden: true, onclick: () => next() }, "Next card →");
  function draw() {
    const [name] = DECK[order[i]];
    answered = false;
    card.classList.remove("is-flipped", "is-right", "is-wrong");
    clear(card, h("small.pl-kiosk-q", `Card ${i + 1} of ${DECK.length} · where does it live?`), h("b.pl-kiosk-name.display", name));
    chainB.disabled = webB.disabled = false;
    nextB.hidden = true;
  }
  function answer(side, btn) {
    if (answered) return;
    answered = true;
    const [name, where, why] = DECK[order[i]];
    const right = side === where;
    score += right ? 1 : 0;
    streak = right ? streak + 1 : 0;
    if (streak > store.get(BEST, 0)) store.set(BEST, streak);
    card.classList.add("is-flipped", right ? "is-right" : "is-wrong");
    clear(card, h("small.pl-kiosk-q", right ? "Right!" : "Not quite"), h("b.pl-kiosk-name.display", name), h("p.pl-kiosk-ans", where === "chain" ? "⛓️ On-chain in Send Town. " : "🌐 On SendRH.com. ", why));
    chainB.disabled = webB.disabled = true;
    nextB.hidden = false;
    drawTally();
    if (right) {
      burst(btn, { kind: streak >= 3 ? "confetti" : "sparks", count: 18 });
      floatText(btn, streak >= 3 ? `🔥 ${streak} in a row` : "+1", { kind: "gain" });
    } else shake(card, 6, 260);
    nextB.focus({ preventScroll: true });
  }
  function next() {
    i++;
    if (i >= order.length) {
      clear(card, h("small.pl-kiosk-q", "That's the whole deck"), h("b.pl-kiosk-name.display", `${score} of ${DECK.length}`), h("p.pl-kiosk-ans", score >= DECK.length - 2 ? "A true Sender: you know where everything lives." : "Every card below explains one of them. Shuffle and go again?"));
      score = 0;
      streak = 0;
      shuffle();
      nextB.textContent = "Shuffle and play again →";
      chainB.disabled = webB.disabled = true;
      return;
    }
    nextB.textContent = "Next card →";
    draw();
  }
  draw();
  drawTally();
  return station({
    icon: "🎪",
    title: "Chain or website?",
    desc: "Send Town is SendRH.com rebuilt on-chain, except what a contract can't know: dollar prices, other chains, a token's history. Guess where each feature lives.",
    glow: true,
    children: [say(7, "Quick round, fren: on-chain here, or on SendRH.com?"), card, h("div.pl-kiosk-picks", chainB, webB, nextB), tally],
  });
}

// --- SendRH.com's tools ------------------------------------------------------------------------------------
function tools(ctx) {
  const el = station({
    icon: "🌐",
    title: "SendRH.com's tools",
    desc: "Every tool that stays on the website, one group at a time: what it does, why it lives there, and the way in. The Menu's 🌐 SendRH.com has the same list anywhere.",
    tags: [{ text: "🌐 SendRH.com", kind: "ice", tip: "These stay on the website (DESIGN.md, decision 2)" }],
    children: [directory({ goPlace: (id) => ctx.go(id) })],
  });
  el.dataset.frontLead = ""; // (the simple card opens on the tools: engine/front.js)
  return el;
}
