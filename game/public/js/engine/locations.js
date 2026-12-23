// Every place in the realm: the seven Forge Peak buildings (the diamond's
// core) and one building per world module. Each has a name, a region, a host,
// music, the emoji its map pin falls back to, and a fallback position (the
// art layout in art/layout.js overrides it when present).
// Send Town's places share the six SendRH modules, so each names its module
// in `mod` (moduleOf, stateOf and placeOf read it); elsewhere the id is the module
// (Season Hall names its own, `season`, the same way).
import { C, NET } from "../chain.js";
import { P } from "../state.js";

export const REGIONS = {
  forge: { name: "Forge Peak", music: "forge", color: "#9fe0ff" },
  kingdom: { name: "The Kingdom", music: "kingdom", color: "#ffb340" },
  valley: { name: "Send Valley", music: "valley", color: "#c6f000" },
  frontier: { name: "The Frontier", music: "title", color: "#f4f6f0" },
  town: { name: "Send Town", music: "title", color: "#d8ff3c" },
  // Sendling Isle: the Sendlings group's own isle, over the bridge north of Send Town (contracts/sendlings/SENDLINGS.md)
  sendlings: { name: "Sendling Isle", music: "title", color: "#ff8a3d" },
};

/** id → { name, region, emoji, host, music?, blurb, core?, mod?, pos: [x, y] } */
export const LOCATIONS = {
  // Forge Peak: the diamond itself
  forge: { name: "The Diamond Forge", region: "forge", emoji: "💎", core: true, host: "sendy", blurb: "The Send diamond on its anvil, every building of Sendy Universe in it: read its facets through the loupe, test its hallmarks, call into the void.", pos: [1500, 360] },
  lab: { name: "The Cutting Lab", region: "forge", emoji: "⚗️", core: true, host: "sendy", blurb: "Forge a pocket diamond of your own and practice cuts on it: add, upgrade and remove facets, run inits, watch a botched cut roll back.", pos: [1290, 470] },
  crown: { name: "Crown Hall", region: "forge", emoji: "👑", core: true, host: 1, blurb: "The two-step crown on your pocket diamond, Sendy Universe's own crown, diamonds you can seal forever, and the unbreakable core.", pos: [1710, 470] },
  ledger: { name: "The Ledger Bank", region: "forge", emoji: "🏦", host: 4, blurb: "The only door for SEND and ETH: deposits, withdrawals, transfers and your whole inventory.", pos: [1500, 600] },
  watchtower: { name: "The Watchtower", region: "forge", emoji: "🗼", core: true, host: 2, blurb: "The Send world at a glance, Rug Raids, the module pause switches and the treasury.", pos: [1250, 690] },
  chronicle: { name: "The Chronicle", region: "forge", emoji: "🕰️", core: true, host: "sendy", get blurb() { return NET.timeMachine ? "The chain's clock (and the practice chain's time machine), the cast's wallets and every transaction ever sent." : "The chain's clock, the cast's wallets and every transaction ever sent."; }, pos: [1750, 690] },
  codex: { name: "The Codex Library", region: "forge", emoji: "📚", core: true, host: "sendy", blurb: "Every function of every facet, and how many you have mastered.", pos: [1500, 820] },
  // The Kingdom (west)
  hero: { name: "Hero Hall", region: "kingdom", emoji: "🦸", host: 6, blurb: "Mint heroes, level them up, rename them, fund the Kingdom pot.", pos: [700, 520] },
  heroDrop: { name: "Summoning Circle", region: "kingdom", emoji: "🔮", host: 6, blurb: "Claim heroes from allowlisted drops, and paladins from a Scroll.", pos: [430, 420] },
  train: { name: "Training Grounds", region: "kingdom", emoji: "🏋️", host: 1, blurb: "Rest to heal, meditate for mana.", pos: [520, 650] },
  quest: { name: "Adventurers' Gate", region: "kingdom", emoji: "🗺️", host: 5, blurb: "Gold quests for SEND, gem quests for treasure.", pos: [260, 600] },
  monster: { name: "Monster Lair", region: "kingdom", emoji: "🐉", host: 2, blurb: "Basic, magic and treasure monsters; a luck meter and a stake for extra xp.", pos: [200, 860] },
  arena: { name: "The Colosseum", region: "kingdom", emoji: "🏟️", host: 6, blurb: "Challenge hosts for their wager, take the hill, claim the daily reward.", pos: [720, 820] },
  treasure: { name: "Treasure Vault", region: "kingdom", emoji: "💰", host: 4, blurb: "Your treasures, and the swaps that trade them up.", pos: [940, 680] },
  equip: { name: "The Armory", region: "kingdom", emoji: "🛡️", host: 1, blurb: "Seven gear slots on every hero.", pos: [470, 1020] },
  shop: { name: "General Store", region: "kingdom", emoji: "🛒", host: 5, blurb: "Gear and potions for SEND, which refills the pot.", pos: [760, 1080] },
  craft: { name: "The Blacksmith", region: "kingdom", emoji: "⚒️", host: 1, blurb: "Upgrade gear and brew potions from the recipe book.", pos: [1000, 960] },
  treasureDrop: { name: "Sky Dock", region: "kingdom", emoji: "🎈", host: 7, blurb: "Treasure airdrops for those on the list.", pos: [300, 1240] },
  realm: { name: "The Realm Gate", region: "kingdom", emoji: "⚔️", host: 1, blurb: "The Kingdom's great gate, shut for now.", pos: [1230, 840] }, // (the Kingdom Realm behind it is @send's alone for now, the owner 2026-12-15)
  // Send Valley (east)
  amm: { name: "Riverside Market", region: "valley", emoji: "🔁", host: 5, blurb: "The SEND/ETH pool: swap, and pour liquidity for LP shares.", pos: [2050, 560] },
  twap: { name: "Oracle Tower", region: "valley", emoji: "🔭", host: "sendy", blurb: "Snapshots of the pool's price, averaged over time.", pos: [2280, 420] },
  referral: { name: "Crossroads Inn", region: "valley", emoji: "🪧", host: 7, blurb: "Name who brought you; referrers earn a share of swap fees.", pos: [1900, 760] },
  revenue: { name: "Revenue Well", region: "valley", emoji: "⛲", host: 4, blurb: "Protocol revenue, shared with veSEND holders every epoch.", pos: [2480, 600] },
  pol: { name: "POL Reservoir", region: "valley", emoji: "🌊", host: 4, blurb: "Protocol-owned liquidity: buys SEND and adds it to the pool.", pos: [2700, 460] },
  feeRouter: { name: "The Fee Mill", region: "valley", emoji: "🌀", host: 5, blurb: "Swap fees ground into shares for stakers, POL and the treasury.", pos: [2240, 720] },
  staking: { name: "Staking Temple", region: "valley", emoji: "🛕", host: 4, blurb: "Lock SEND for veSEND: rewards and votes, boosted by time.", pos: [2470, 860] },
  farm: { name: "The Fields", region: "valley", emoji: "🌾", host: 5, blurb: "Plant LP shares, harvest SEND, boosted by veSEND.", pos: [2760, 760] },
  gauge: { name: "Town Hall", region: "valley", emoji: "🗳️", host: 3, blurb: "Vote, openly or in secret, on where the farms' SEND goes.", pos: [2170, 980] },
  bribe: { name: "Bribe Tavern", region: "valley", emoji: "🍺", host: 2, blurb: "Pay voters to back a field; voters claim their share.", pos: [1960, 1080] },
  grant: { name: "Grants Council", region: "valley", emoji: "📜", host: 3, blurb: "Propose grants paid in milestones; veSEND decides.", pos: [2420, 1080] },
  bounty: { name: "Bounty Billboard", region: "valley", emoji: "📣", host: 7, blurb: "Post a reward for the best meme; veSEND picks the winner.", pos: [2650, 1000] },
  drop: { name: "NFT Gallery", region: "valley", emoji: "🖼️", host: 7, blurb: "Launch NFT collections, mint, reveal.", pos: [2880, 1020] },
  premium: { name: "Premium Club", region: "valley", emoji: "🍸", host: 4, blurb: "Members' days for SEND or ETH, or with a locked pass.", pos: [2280, 1240] },
  curve: { name: "Rocket Pad", region: "valley", emoji: "🚀", host: "sendy", blurb: "Treasury SEND sold up a curve until it launches into the pool.", pos: [2740, 1260] },
  ladder: { name: "The Lighthouse", region: "valley", emoji: "🏮", host: 4, blurb: "Lock SEND from 7 days to 4 years; keep your word, share the pot.", pos: [2900, 1460] },
  nftLoan: { name: "Valley Bank", region: "valley", emoji: "🏦", host: 4, blurb: "Borrow ETH against an NFT; repay before the deadline.", pos: [2400, 1440] },
  uri: { name: "Card Museum", region: "valley", emoji: "🃏", host: "sendy", blurb: "An on-chain card for everything in the ledger.", pos: [1880, 1520] },
  // The Frontier (side features): new SEND-only modules, plus two places that read the chain itself
  vesting: { name: "Vesting Orchard", region: "frontier", emoji: "🌳", host: 5, blurb: "Plant SEND that ripens for someone over time: a cliff, then a steady vest.", pos: [300, 1980] },
  airdrop: { name: "Airdrop Tower", region: "frontier", emoji: "🪂", host: 7, blurb: "Fund a SEND airdrop for a list of wallets; each claims its share with a proof.", pos: [560, 2060] },
  lockVault: { name: "Lock Vault", region: "frontier", emoji: "🔐", host: 4, blurb: "Lock SEND or LP shares until a date everyone can check.", pos: [820, 1980] },
  rugEscrow: { name: "Launch Escrow", region: "frontier", emoji: "🧾", host: 3, blurb: "A launch's funds held in escrow and released by milestones, refundable if the team walks.", pos: [1080, 2060] },
  sequencer: { name: "Sequencer Beacon", region: "frontier", emoji: "📡", host: "sendy", blurb: "Is the chain's sequencer up? Posted status, and a grace period after outages.", pos: [1340, 1980] },
  lending: { name: "Credit Union", region: "frontier", emoji: "💳", host: 4, blurb: "Borrow against your SEND or ETH at oracle prices; unhealthy loans can be liquidated.", pos: [1600, 2060] },
  lendVault: { name: "Pooled Vault", region: "frontier", emoji: "🫙", host: 6, blurb: "Pool ETH with others to lend against NFTs, and share the interest.", pos: [1860, 1980] },
  restaking: { name: "Compounding Shrine", region: "frontier", emoji: "🔄", host: 4, blurb: "Hand in a veSEND position and let its rewards compound automatically.", pos: [2380, 1980] },
  harvest: { name: "Harvest Silo", region: "frontier", emoji: "🌽", host: 5, blurb: "Deposit LP shares; the silo harvests, re-pools and re-plants for you.", pos: [2640, 2060] },
  stream: { name: "Revenue Stream", region: "frontier", emoji: "🏞️", host: 4, blurb: "Protocol ETH that drips to veSEND holders second by second.", pos: [300, 2240] },
  // the Send Marketplace: every market of the world under one roof (the owner, 2026-12-04: one building for the seven
  // that were the Bazaar, Bazaar Offers, the Auction House, the Pawn Shop's pools, the Hero Exchange, the Relic
  // Exchange and the Layaway Shop). Its play layer (play/market.js) holds each one's counter whole, as a desk.
  market: { name: "Send Marketplace", region: "frontier", mod: "bazaar", mods: ["bazaar", "offers", "auction", "nftPool", "exchange", "positionMarket", "bnpl"], emoji: "🛍️", host: 7, blurb: "Every market in one place: buy now, auctions, pools, layaway and offers on heroes, gear, Sendlings, wardrobe and Season Hall items, drops, treasures and veSEND positions. One fee: 1%.", pos: [820, 2240] },
  aggregator: { name: "Route Finder", region: "frontier", emoji: "🧭", host: "sendy", blurb: "Buy SEND wherever it is cheapest right now: the market or the rocket's curve.", pos: [1080, 2320] },
  feeLocker: { name: "Fee Locker", region: "frontier", emoji: "🗝️", host: 4, blurb: "Lock LP shares for good, and still collect the trading fees they earn.", pos: [1600, 2320] },
  crier: { name: "Town Crier", region: "frontier", emoji: "📯", core: true, host: 7, blurb: "Every big moment on the chain, shouted from the square.", pos: [1860, 2240] },
  stats: { name: "Stats Hall", region: "frontier", emoji: "📊", core: true, host: "sendy", blurb: "Charts of Sendy Universe, read straight from the chain's events.", pos: [2120, 2320] },
  // Send Town (east, across the water from the Valley and the Frontier): SendRH.com's home, where people meet.
  // The first place named for a module is its home (placeOf), so keep each module's main place first.
  idoffice: { name: "Send ID Office", region: "town", mod: "rhAccounts", emoji: "🪪", host: "sendy", blurb: "Join SendRH: your Send ID and @handle, your profile and Wall Style, linked wallets and invite codes.", pos: [3280, 800] },
  power: { name: "Send Power Tower", region: "town", mod: "rhPoints", emoji: "⚡", host: 6, blurb: "Your Send Power from SendRH.com, and your one level: check in every day for XP, levels and titles, the boost stack, the boards and the weekly Biggest Sender race.", pos: [3580, 790] },
  wall: { name: "The Send Wall", region: "town", mod: "rhSocial", emoji: "💬", host: 7, blurb: "The town's feed: post, reply, react and vote (Top, New or Following), and the support board.", pos: [3280, 1100] },
  halls: { name: "Community Halls", region: "town", mod: "rhCommunity", emoji: "🏘️", host: 6, blurb: "A community for every token: it goes live at ten verified holders, and its members get the 10x on XP.", pos: [3880, 1100] },
  calls: { name: "Calls Exchange", region: "town", mod: "rhCalls", emoji: "📈", host: 5, blurb: "Go on the record that a token will run, Send It on others' calls, and get paid up the X ladder from on-chain prices.", pos: [3280, 1700] },
  kiosk: { name: "SendRH.com Kiosk", region: "town", mod: "rhAccounts", emoji: "ℹ️", host: 7, blurb: "The town's info booth for SendRH.com's tools: Send Dex, Market Data, Paper Trading, the Send Arcade, Messages and Frens, OG tiers and Diamond Hands, one tap away.", pos: [3880, 800] },
  ghosts: { name: "Ghost Gallery", region: "town", mod: "rhPoints", emoji: "👻", host: 7, blurb: "100 friendly ghosts hide all over Sendy Universe: find them, claim them, and fill the gallery.", pos: [3580, 1990] },
  lodge: { name: "Moderators' Lodge", region: "town", mod: "rhAccounts", emoji: "⚖️", host: 4, blurb: "Keeping the town kind: strikes and restrictions, the paid buy-out, and hiding posts that break the rules.", pos: [3880, 2000] },
  plaza: { name: "Frens Plaza", region: "town", mod: "rhSocial", emoji: "🤝", host: 5, blurb: "Where people meet: send Fren requests (follow each other and you're Frens), back their Conviction Plays and keep a public watchlist.", pos: [3580, 1260] },
  squads: { name: "Squad HQ", region: "town", mod: "rhCommunity", emoji: "🚩", host: 1, blurb: "Start or join a Send Squad: a gate fixed for good, squad points and the squad's own wall.", pos: [3280, 1400] },
  forum: { name: "The Forum", region: "town", mod: "rhCommunity", emoji: "🗣️", host: 6, blurb: "Community proposals in two rounds: put one forward, then vote it through.", pos: [3880, 1400] },
  memes: { name: "Meme Market", region: "town", mod: "rhCalls", emoji: "🐸", host: 5, blurb: "The testnet's meme coins: tap their faucets, swap them in their pools, and grab test WETH.", pos: [3280, 2000] },
  trading: { name: "The Trading Desk", region: "town", mod: "rhCalls", emoji: "🕯️", host: 5, blurb: "SendRH.com's Market Data, live: the ETH, BTC and SOL charts, the Send Fear & Greed Index and who's long or short; a practice desk with play dollars; and the way to Paper Trading and the chart tools.", pos: [3580, 2240] },
  arcade: { name: "Send Arcade", region: "town", mod: "rhArcade", emoji: "🕹️", host: 1, blurb: "Just Spin It and Send Chess, free here; the Send Arcade's eleven games on SendRH.com, played with Send Power; and Sendy Universe's own games.", pos: [3580, 1690] },
  // the heart of the hub, on the avenue between Frens Plaza and the arcade
  season: { name: "Season Hall", region: "town", mod: "season", emoji: "🏆", host: "sendy", blurb: "90-day seasons: season XP from every XP you earn and from challenges across Sendy Universe, 13 weeks of items to claim, wear, send or sell, the top-25 board, crowns and the season pot.", pos: [3580, 1478] },
  // Sendling Isle (north of Send Town, over the bridge from the Send Power Tower): the player's own character on-chain
  // and everything around it. Each place is its module's home (the id is the module), except the Pocket (the
  // sendlingPocket module), the Loom (the wardrobe module's owner desk: the Fitting Room's catalogue) and the Day Care (the
  // dayCare module), at the east end between the two streets.
  sendling: { name: "The Hatchery", region: "sendlings", emoji: "🥚", host: "sendy", blurb: "Claim your free Toy Box, open it and adopt one of the ten Sendlings inside: your character on the chain. Play to grow its Frenship, feed it treats, name it, give it Fuel and watch it level up.", pos: [3490, 400] },
  wardrobe: { name: "The Fitting Room", region: "sendlings", emoji: "👕", host: "sendy", blurb: "Dress your Sendling's sixteen slots: 302 items, some that fill several slots at once, and 166 outfit sets. Buy them for SEND, put them on (what it wears goes with it), save looks and lend pieces to friends.", pos: [3710, 400] },
  workshop: { name: "Toy Workshop", region: "sendlings", emoji: "🔧", host: "sendy", blurb: "Recycle wardrobe items into Toy Pellets, Blueprints and Spring Cores, build new copies over time, and crack Capsule Eggs for a surprise item.", pos: [3930, 400] },
  prizeDraw: { name: "Prize Booth", region: "sendlings", emoji: "🎟️", host: "sendy", blurb: "Drop the Prize Tickets you earned by playing into a draw's drum. Tickets are never sold; a block hash nobody knew picks the winners.", pos: [3270, 175] },
  rally: { name: "Rally Stadium", region: "sendlings", emoji: "🏁", host: "sendy", blurb: "The Rarity Rally: every season, Sendlings race up the Shine, Frenship and XP boards, and the top places share the season's SEND pot, paid into them as Fuel.", pos: [3490, 175] },
  rental: { name: "Buddy Board", region: "sendlings", emoji: "🧸", host: "sendy", blurb: "Borrow a Buddy: rent out your Sendling's play for a while, or rent someone else's. Ownership never changes hands, and the Fuel it earns meanwhile is shared as agreed.", pos: [3710, 175] },
  pocket: { name: "The Pocket", region: "sendlings", mod: "sendlingPocket", emoji: "👛", host: "sendy", blurb: "Keep ERC-20s in your Sendling's own pocket contract, never in the diamond. Approve the pocket, then deposit: a fee-on-transfer token credits what arrived. The pocket goes with the Sendling.", pos: [3270, 400] },
  loom: { name: "The Loom", region: "sendlings", mod: "wardrobe", emoji: "🧵", host: "sendy", blurb: "The owner's desk for the Fitting Room's catalog: weave a new item kind (its name, tier and the slots it fills, as a mask over the sixteen), outfit sets, prices and supply.", pos: [3930, 175] },
  daycare: { name: "Sendling Day Care", region: "sendlings", mod: "dayCare", emoji: "🏡", host: "sendy", blurb: "Away for a while? Check your Sendling in for 12 hours to 30 days, paid in SEND (a longer stay costs more), and it's looked after for you: its Frenship doesn't fall. It never earns XP or Frenship here: those only come from playing.", pos: [4150, 288] },
};

/**
 * What a building's Play tab needs built besides itself: reads and moves it
 * makes in other buildings. Building it builds these first.
 */
export const NEEDS = {
  hero: ["train"], heroDrop: ["hero"], train: ["hero"], quest: ["hero"], monster: ["hero"], arena: ["hero"],
  equip: ["hero", "shop"], shop: ["hero", "equip"], craft: ["hero", "shop", "equip", "treasure"], treasure: ["hero"], treasureDrop: ["treasure"],
  referral: ["amm"], twap: ["amm"], feeRouter: ["amm", "referral"], pol: ["amm", "twap", "feeRouter"], revenue: ["staking"],
  farm: ["amm", "staking"], gauge: ["staking", "farm"], bribe: ["staking", "farm", "gauge"], grant: ["staking"], bounty: ["staking"],
  // the Frontier: what each side module reads or moves through
  lending: ["amm", "twap", "sequencer"], restaking: ["staking"], harvest: ["amm", "staking", "farm", "twap"], stream: ["staking"],
  market: ["referral", "hero", "staking"], aggregator: ["amm", "curve"], feeLocker: ["amm"], lendVault: ["hero"],
  // Send Town: every move there is made as a Send ID
  power: ["idoffice"], ghosts: ["idoffice", "power"], lodge: ["idoffice", "wall"], wall: ["idoffice", "power"], plaza: ["idoffice", "wall"],
  halls: ["idoffice", "power"], squads: ["idoffice", "halls"], forum: ["idoffice", "halls"], calls: ["idoffice", "power", "memes"],
  rocket: ["idoffice", "power"], arcade: ["idoffice", "power"],
  // Season Hall: season XP is the XP you earn, and its claims are made as a Send ID
  season: ["idoffice", "power"],
  // the Sendlings: a Sendling belongs to a Send ID and rides along on its season XP; the rest dress, build, draw,
  // race and rent it, and its pocket holds its ERC-20s.
  sendling: ["idoffice", "season"], wardrobe: ["idoffice", "sendling"], workshop: ["idoffice", "wardrobe"], prizeDraw: ["idoffice"],
  rally: ["idoffice", "season", "sendling"], rental: ["idoffice", "sendling"], pocket: ["idoffice", "sendling"], loom: ["wardrobe"],
};

/** The world module id behind a location: its `mod` (Send Town's places share modules), else its own id. */
export const modIdOf = (id) => LOCATIONS[id]?.mod ?? id;
/** The place that is a module's home on the map (the first place named for it), or null. */
export const placeOf = (modId) => (LOCATIONS[modId] ? modId : Object.keys(LOCATIONS).find((id) => LOCATIONS[id].mod === modId || LOCATIONS[id].mods?.includes(modId)) ?? null);

// A call to a function this diamond doesn't serve says which building it belongs to, instead of a bare selector.
C.describeMissing = (selector) => {
  const contract = C.selectors.get(selector)?.contract;
  const mod = contract && C.world?.modules.find((m) => m.facets.includes(contract));
  return mod ? `That needs ${LOCATIONS[placeOf(mod.id)]?.name ?? mod.title}, which isn't in this diamond.` : null;
};

/** The world module behind a location (null for the core buildings that aren't a module). */
export function moduleOf(id) {
  const key = modIdOf(id);
  return C.world?.modules.find((m) => m.id === key) ?? null;
}

/** "built" | "scaffold" (can be built now) | "ruin" (needs something first). */
export function stateOf(id) {
  const loc = LOCATIONS[id];
  if (!loc) return "ruin";
  if (id === "forge") return P.world.diamond ? "built" : "scaffold";
  if (!P.world.diamond) return "ruin";
  if (loc.core) return "built";
  if (P.world.modules[modIdOf(id)]) return "built";
  if (id !== "ledger" && !P.world.modules.ledger) return "ruin";
  return "scaffold";
}

