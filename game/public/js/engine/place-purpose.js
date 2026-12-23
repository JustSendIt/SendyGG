// What each building is for, in a few short lines a new player reads in a glance (the simple card every building opens
// on, engine/front.js, and the whole page's strip, engine/placekit.js): the one main thing to do there, what it costs,
// what can't be undone, and what it gives. The owner, 2026-12-13: "as simple and intuitive as possible with as straight
// forward descriptions and little reading as possible". So: everyday words, one thing a line, and a made-up word only
// with a plain one beside it.
//
//   do     the main thing, as an instruction
//   cost   what it takes ("Free" when nothing is spent). No amounts here: prices are the chain's, and the page
//          shows them beside the action
//   gives  what you come away with
//   warn   what can't be undone, or what you could lose by it (only where there is something)
//   more   CSS selectors: what in the card's section waits behind "More" (notes, meters, second choices)
//   whole  true: the page is all one thing (a market's shelves), so its card shows all of it
//   look   true: there is something to see before signing up (the news, the shelves), so a guest's card shows it
//   needs  "sendling": it is for the Sendling you play as, so a player without one is sent to the Hatchery first
//   pay    "send" | "eth" | "any": the main thing spends that coin from your ledger, so a player holding none is
//          told so, with the way to the Ledger Bank
//   free   true: a guest may do all of it, so nothing there asks them to sign up
//   to     for a building with nothing for a visitor to do (an owner's desk): the place to go instead
//
// game/meta/test/placekit.test.mjs keeps one entry per place (routes.js PLACES), each line short enough to fit.
export const PURPOSE = {
  // Forge Peak
  forge: { do: "See how the game is built: tap any part", cost: "Free", gives: "XP, and marks in your Codex", more: ".pl-forge-anvil > .stack > .stack", look: true },
  lab: { do: "Make a small diamond of your own to practice on", cost: "Free", gives: "A diamond that is yours to change" },
  crown: { do: "Practice handing over ownership, then take it back", cost: "Free", gives: "XP, and how a safe hand-over works" },
  ledger: { do: "Get free SEND once a day, then put it in your account", cost: "Free; putting it in costs 1%", gives: "The SEND and ETH every other building uses" },
  watchtower: { do: "Ring the alarm and watch the game stop a thief", cost: "Free", gives: "XP", more: ".pl-watchtower-alarm > .stack, .presets" },
  chronicle: { do: "See the game's clock and everything that has happened", cost: "Free", gives: "What is waiting for you in each building", more: ".pl-chronicle-clock, .pl-chronicle-stats" },
  codex: { do: "Try something new: today's pick pays bonus XP", cost: "Free", gives: "Bonus XP, once a day", more: ".pl-codex-sig, .pl-codex-page .row, .pl-codex-page-name, .btn-ghost" },
  // The Kingdom
  hero: { do: "Make your hero: pick a class, a look and a name", cost: "ETH, at the price shown", gives: "A hero to train, quest and fight with", pay: "eth", more: ".pl-hero-altar-art, .pl-hero-facts > .stat:not(.stat-ice), .pl-hero-blurb, .pl-hero-altar label.field, .pl-hero-card:not([data-front-do]), .pl-hero-stats, .pl-hero-sub, .pl-hero-levelrow, .pl-hero-more" },
  heroDrop: { do: "Claim a hero, if your name is on the list", cost: "Free, or the price shown", gives: "A hero", more: ".pl-heroDrop-altar" },
  train: { do: "Rest your hero to heal, or train their magic", cost: "Time: your hero is busy until it ends", gives: "Health or mana (magic)" },
  quest: { do: "Send your hero on a quest, then collect the reward", cost: "Time: your hero is away until it ends", gives: "SEND, or a treasure" },
  monster: { do: "Pick a monster and fight it with your hero", cost: "Your hero loses some health", gives: "XP for your hero, and sometimes treasure" },
  arena: { do: "Challenge another hero for SEND", cost: "The SEND you put up", gives: "Both sides' SEND if you win", warn: "Lose, and the winner keeps your SEND", pay: "send" },
  treasure: { do: "Trade three treasures for a rarer one", cost: "The treasures you trade in", gives: "A rarer treasure", warn: "You don't get the traded ones back", more: ".pl-treasure-stats" },
  equip: { do: "Put gear on your hero to make them stronger", cost: "Free", gives: "A stronger hero" },
  shop: { do: "Buy gear and potions for your hero", cost: "SEND, at the price shown", gives: "Gear to wear and potions to drink", pay: "send", more: ".pl-shop-top, .pl-shop-tillbox, .pl-shop-bag, .pl-shop-quote > .chip" },
  craft: { do: "Turn your gear into better gear", cost: "The items shown", gives: "Better gear, or a potion", warn: "You don't get the used items back" },
  treasureDrop: { do: "Collect free treasures, if your name is on the list", cost: "Free", gives: "Treasures" },
  realm: { do: "Make a hero and play the Kingdom Realm", cost: "Free to play; gear costs SEND", gives: "Loot, coins and crops", more: ".cols-3 > .field:nth-child(2), .cols-3 > .field:nth-child(3), .cols-3 > .field:nth-child(4)" },
  // Send Valley
  amm: { do: "Swap SEND for ETH, or ETH for SEND", cost: "What you swap, plus the small fee shown", gives: "The other coin", pay: "any", more: "[aria-label='Exact in or exact out'], [aria-label='Slippage guard'], .pl-amm-check, .reward.green" },
  twap: { do: "Save today's price to keep prices fair", cost: "Free", gives: "A fair average price", more: ".pl-twap-chips, .pl-twap-ring, .pl-twap-stats, .pl-twap-warn, .pl-twap-path" },
  referral: { do: "Say who invited you", cost: "Free", gives: "They earn a little when you trade" },
  revenue: { do: "Collect ETH: your share of the game's fees", cost: "Free, if you have locked SEND", gives: "ETH, every round", more: ".rewards, label.field" },
  pol: { do: "Give ETH to make the SEND market bigger for everyone", cost: "The ETH you give", gives: "A bigger market for everyone", warn: "It's a gift: you can't take it back", pay: "eth" },
  feeRouter: { do: "Swap ETH for SEND, and the fee goes to the community", cost: "The ETH you spend, plus the small fee shown", gives: "SEND, and fees for everyone who locks" },
  staking: { do: "Lock SEND to earn more SEND", cost: "The SEND you lock, back at the end", gives: "A share of the reward pot, and votes", warn: "Leaving early costs part of it", pay: "send", more: ".pl-staking-preview > .stat-ice" },
  farm: { do: "Plant your market shares (LP) and grow SEND", cost: "Your shares (LP), back any time", gives: "SEND to harvest", more: ".pl-farm-head > .stat-gold, .pl-farm-plots" },
  gauge: { do: "Vote on which fields earn the most SEND", cost: "Free, if you have locked SEND", gives: "A say in who earns" },
  bribe: { do: "Pay voters to pick your field, or collect your cut", cost: "What you offer; the game keeps 3% of it", gives: "Votes for your field", pay: "any", more: ".pl-bribe-chalk" },
  grant: { do: "Ask for SEND to build something, or vote on who gets it", cost: "Free; voting needs locked SEND", gives: "SEND, paid step by step" },
  bounty: { do: "Offer a reward for the best meme", cost: "The reward you offer", gives: "Memes to vote on; the winner takes it", pay: "any" },
  drop: { do: "Buy a pack of picture cards (NFTs)", cost: "The price shown", gives: "Cards to keep or sell", pay: "any", more: ".pl-drop-title, .rewards, .pl-drop-stage, .pl-drop-strip > .loot:nth-child(n+5):not(.selected)" },
  premium: { do: "Join the Premium Club", cost: "SEND or ETH, at the price shown", gives: "Premium membership", pay: "any", more: ".pl-premium-door" },
  curve: { do: "Buy SEND from the rocket sale", cost: "The ETH you spend, plus the small fee shown", gives: "SEND; a full sale opens its own market", pay: "eth", more: ".pl-curve-stage, .pl-curve-trade > .stack:nth-child(2), .pl-curve-quote:nth-child(n+2)" },
  ladder: { do: "Lock SEND. The longer you lock, the more you earn", cost: "The SEND you lock, back at the end", gives: "A share of the reward pot", warn: "Leaving early costs part of it", pay: "send", more: ".pl-ladder-tower, .pl-ladder-scene .stat:not(.stat-green)" },
  nftLoan: { do: "Borrow ETH by putting up a hero or card (NFT)", cost: "Interest", gives: "ETH right away", warn: "Pay late and the lender keeps your NFT" },
  uri: { do: "See the card of anything you own", cost: "Free", gives: "A picture the game draws itself", more: ".pl-uri-thumbs, .rewards, .pl-uri-meta" },
  // The Frontier
  vesting: { do: "Give someone SEND, a little each day", cost: "The SEND you give", gives: "A steady payout to whoever you pick", warn: "You can't take it back", pay: "send", more: ".pl-vesting-bed, .pl-vesting-preview" },
  airdrop: { do: "Give SEND to lots of people at once", cost: "The SEND you give", gives: "Each person claims their share", pay: "send", more: ".pl-airdrop-preview > :not(.stat-gold), .pl-airdrop-chips, .station > small.mute" },
  lockVault: { do: "Lock your coins until a day you pick", cost: "Free; you get them back that day", gives: "Proof for everyone that they're locked", warn: "You can't open it early", pay: "any", more: ".pl-lockVault-vaultart, .pl-lockVault-preview > :not(.stat-ice)" },
  rugEscrow: { do: "Prove a launch is honest: lock its money first", cost: "What you lock", gives: "The money, as the promises are kept", warn: "Break a promise and backers get the money", pay: "any", more: ".cast-pick, .stack:has(> .row > .dim)" },
  sequencer: { do: "See if the network is up", cost: "Free", gives: "The answer other buildings wait for", look: true },
  lending: { do: "Borrow ETH or SEND by putting up coins", cost: "Interest while you owe", gives: "ETH or SEND to use now", warn: "Borrow too much and your coins get sold", pay: "any", more: ".pl-lending-gauge, .pl-lending-form ~ .presets" },
  lendVault: { do: "Lend your ETH and earn interest", cost: "The ETH you lend; take it back later", gives: "A share of the interest", pay: "eth", more: ".pl-lendVault-stats, small.mute, .pl-lendVault-quote" },
  restaking: { do: "Let your locked SEND grow by itself", cost: "Free, if you have locked SEND", gives: "Rewards added back for you, and bonus ETH" },
  harvest: { do: "Put in market shares (LP) and they grow by themselves", cost: "Your shares (LP), back any time", gives: "More shares over time" },
  stream: { do: "Collect the ETH your locked SEND earns", cost: "Free, if you have locked SEND", gives: "A share of the ETH coming in" },
  market: { do: "Buy or sell heroes, gear, Sendlings and more", cost: "The price shown, plus a 1% fee", gives: "Anything players are selling", pay: "any", more: ".mk-filters, .mk-fee", whole: true, look: true },
  aggregator: { do: "Buy SEND at the best price, found for you", cost: "The ETH you spend, plus the small fee shown", gives: "The most SEND for your ETH", pay: "eth", more: ".pl-aggregator-dial, .pl-aggregator-cards, .reward.ice, .pl-aggregator-row .stack > .row:last-child" },
  feeLocker: { do: "Lock market shares (LP) and keep the fees they earn", cost: "Your shares (LP), back on the date", gives: "The fees, whenever you like", warn: "You can't open it early", more: ".pl-feeLocker-quote, .stack > .row + .row" },
  crier: { do: "See what just happened in the game", cost: "Free", gives: "The latest news", more: ".pl-crier-top, .pl-crier-feed > li:nth-child(n+5)", look: true },
  stats: { do: "See how the game is doing, in numbers", cost: "Free", gives: "Trades, players and more" },
  // Send Town
  idoffice: { do: "Get your free Send ID: your game name", cost: "Free", gives: "Your name, everywhere you play", more: ".pl-idoffice-pcard, .pl-idoffice-picfield" },
  power: { do: "Check in once a day for XP", cost: "Free", gives: "XP, levels and titles" },
  wall: { do: "Post a message for everyone to see", cost: "Free", gives: "XP for posts, replies and votes", more: ".pl-idoffice-bar, .pl-wall-tabs, .pl-wall-list > :nth-child(n+3)", look: true },
  halls: { do: "Join your favorite coin's community", cost: "Free; you need to hold the coin", gives: "More XP, and its own wall", more: ".pl-halls-facts, .pl-halls-msg, .pl-wall-tabs, .pl-halls-pane" },
  trading: { do: "Watch live prices, and practice with play money", cost: "Free", gives: "Live charts", free: true },
  calls: { do: "Pick a coin you think will go up, for XP", cost: "Free, a few a day", gives: "XP if you're right" },
  kiosk: { do: "Find every SendRH.com tool", cost: "Free", gives: "One tap to each tool", more: ".rhd-more, .rhd-scan-note", free: true },
  ghosts: { do: "Find the 100 hidden ghosts", cost: "Free", gives: "XP for every ghost" },
  lodge: { do: "See if you're in good standing", cost: "Free", gives: "Your strikes, and how to clear them" },
  plaza: { do: "Add friends and see their posts", cost: "Free", gives: "Their posts in your feed", more: ".pl-idoffice-bar, .pl-plaza-person:nth-child(n+4)" },
  squads: { do: "Start a squad, or join one", cost: "Free; some squads ask you to hold a coin", gives: "Squad points and your own wall", more: ".pl-halls-info, .pl-halls-facts, .pl-halls-msg, .pl-wall-tabs, .pl-halls-pane" },
  forum: { do: "Share an idea, or vote on one", cost: "Free, for members of a community", gives: "A say in your community", more: ".pl-wall-count" },
  memes: { do: "Get free test coins and swap them", cost: "Free", gives: "Coins to play with", more: ".row.wrap, .pl-memes-legrow small" },
  arcade: { do: "Spin the reels for fun", cost: "Free", gives: "A score to beat", free: true, more: ".pl-arcade-scores, .row" },
  season: { do: "Collect this week's free items", cost: "Free", gives: "Items to wear, send or sell", more: ".pl-season-strip, .pl-season-when .chip, .pl-season-list.is-got, .pl-season-list.is-next li:nth-child(n+2), .pl-season-list.is-ready li:nth-child(n+3), .pl-season-list > .row" },
  // Sendling Isle
  sendling: { do: "Open your free Toy Box and adopt a Sendling", cost: "First box free; more cost SEND", gives: "Your own character", more: ".pl-sl-traits, .pl-sl-next ~ *" },
  wardrobe: { do: "Dress your Sendling", cost: "Free; new items cost SEND", gives: "A new look", more: ".pl-wardrobe-slots, .pl-wardrobe-hold, .stack > small.dim", needs: "sendling" },
  workshop: { do: "Turn spare items into building materials", cost: "The items you recycle", gives: "Materials to build with", warn: "You don't get the item back" },
  prizeDraw: { do: "Use your Prize Tickets for a chance at a prize", cost: "Tickets, earned by playing (never sold)", gives: "A chance at the prizes" },
  rally: { do: "Enter your Sendling. The rarest share the SEND prize", cost: "Free", gives: "A place on the boards", needs: "sendling" },
  rental: { do: "Borrow a Sendling, or lend yours out", cost: "SEND, at the price on the listing", gives: "A Sendling to play with", more: ".presets ~ .row", needs: "sendling" },
  pocket: { do: "Put coins in your Sendling's pocket", cost: "The coins you put in, back any time", gives: "Coins that travel with your Sendling", needs: "sendling" },
  loom: { do: "See what's new for the Fitting Room", cost: "Free", gives: "How many kinds there are, and their prices", to: "wardrobe" },
  daycare: { do: "Leave your Sendling in care while you're away", cost: "SEND; a longer stay costs more", gives: "Your Sendling stays happy", warn: "No refunds if you pick it up early", pay: "send", more: "small.dim", needs: "sendling" },
};

/** Why you go somewhere else first, by where (a button's data-first: staking.js goVerb, hero.js goBtn); "" for the rest. */
export const FIRST = {
  hero: "First, you need a hero.",
  staking: "First, you need some locked SEND.",
  shop: "First, you need some gear.",
  equip: "First, put some gear on your hero.",
  amm: "First, you need market shares (LP).",
  farm: "First, a field has to open.",
  ledger: "First, you need some SEND.",
  halls: "First, join a community.",
  idoffice: "First, get your free Send ID.",
  "": "First, do this:",
};
