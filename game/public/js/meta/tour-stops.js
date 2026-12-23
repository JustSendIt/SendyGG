// The Grand Tour's stops (meta/tour.js runs it): every building in Sendy Universe a player can use, in an order that
// teaches it. The owner, 2026-12-06: "add in a whole quest guiding them through a logical order through each building
// they can interact with and it's functions in the new Sendy Universe world. Make it fun and interactive so users are
// easily guided from one spot to the next on the map and are shown and prompted how to use everything available to
// them in the world." It follows The Ascension (meta/loops.js): down from the Deck, the palace's own counters first,
// then your Sendling (the Gardens), the games (the Fun Fair), Bank Street (test SEND from the Ledger Bank before anything
// costs some), buying and selling (the Market Quarter), putting SEND to work (Send Farms) before people and votes
// (Frens Commons: a vote needs SEND locked), the heroes of the Kingdom Keep, and last how it all works (Forge Heights).
//
// A stop: [place id, Sendy's line as you walk in, actions], under its district's id (a string). An action is one thing to do there, judged the way the
// story judges its steps (campaign.js: the Codex records the real call, so nothing is ticked by hand):
//   "c:<step>" or ["c:<step>", prompt]       a campaign step (its functions, its done(); the prompt is what Go ▶ says)
//   [id, prompt, text, "Facet.fn" | [...]]   a real call: sent, or read inside your own action (game.js view/master)
//   [id, prompt, text, "open"]               the building has nothing a player sends: open it at its counter
// Never an owner's step (OWNER_STEPS) or an owner's function, nothing a visitor's cast refuses: meta/test/tour.test.mjs.
// Pure data: the tests read it in Node.

export const TOUR_ID = "tour";
/** The districts in the tour's order (layout-spiral.js's ids). */
export const TOUR_DISTRICTS = ["palace", "gardens", "fair", "treasury", "quarter", "farms", "commons", "keep", "heights"];
/** XP for each stop finished, and the badge at the end (a title, as a chapter's is: engine/story.js settle). */
export const STOP_XP = 20;
export const FINALE = { title: "Universe Guide", xp: 300, shards: 60, line: "That's every building in Sendy Universe! You're a real Universe Guide now. 🏅" };

const open = (place, prompt = "Walk in and open it at the counter") => [`${place}-open`, prompt, "Walk up to the door (it opens as you come near) and press E at the counter inside", "open"];

const RAW = [
  "palace", // --- the Crystal Palace: your Send ID, your power, the season ----------------------------------------------
  ["idoffice", "Welcome to the Send ID Office! One ID and the whole Universe knows you.", [["c:rh-join", "Get your Send ID"], ["c:rh-signin", "Sign in to Send Town"]]],
  ["power", "The Send Power Tower! Check in every day and watch your power climb.", [["c:rh-checkin", "Check in for today's XP"]]],
  // (not its claim: an item needs days of season XP, which nobody has three stops in; Sendy says how it works)
  ["season", "Season Hall: all your XP is season XP too. Claim each week's items once you have enough!", [open("season", "Open the Season Hall and see this week's items")]],
  ["kiosk", "The SendRH.com Kiosk: your Send ID works on SendRH.com too.", [open("kiosk", "Open the kiosk at its counter")]],
  ["crier", "Hear ye, hear ye! The Town Crier reads out the chain's news.", [["c:fr-crier", "Ring the Town Crier's bell"]]],
  "gardens", // --- the Sendling Gardens: a Sendling of your own ---------------------------------------------------------
  ["sendling", "The Hatchery, where every Sendling starts out.", [open("sendling", "Open the Hatchery at its counter")]],
  ["wardrobe", "The Fitting Room: dress your Sendling up!", [["racks", "Read the racks", "See every wearable the Fitting Room stocks", ["WardrobeViewFacet.wardrobeConfig", "WardrobeViewFacet.wardrobeTypes"]]]],
  ["workshop", "The Toy Workshop: toys built to order.", [open("workshop", "Open the Workshop at its counter")]],
  ["loom", "The Loom weaves brand-new wearables.", [open("loom", "Open the Loom at its counter")]],
  ["pocket", "The Pocket: your Sendling's very own purse.", [open("pocket", "Open the Pocket at its counter")]],
  ["daycare", "Sendling Day Care: pats every 12 hours while you're away.", [open("daycare", "Open the Day Care at its counter")]],
  ["rental", "The Buddy Board: borrow a buddy, or lend yours.", [["board", "Read the Buddy Board", "See who's lending a buddy today", "RentalViewFacet.rentalActive"]]],
  "fair", // --- the Fun Fair: games and prizes --------------------------------------------------------------------------
  ["arcade", "The Send Arcade! Just Spin It and Send Chess are free here, and eleven games are a tab away.", [["spin", "Pull the lever: spin the reels", "Free and unlimited: every spin is a read of the contract, nothing is sent", "RhArcadeViewFacet.rhSpin"]]],
  ["ghosts", "The Ghost Gallery: 100 ghosts hide around Sendy Universe. Boo!", [["c:rh-ghost", "Find a ghost"]]],
  ["rally", "Rally Stadium: Sendlings racing for glory.", [open("rally", "Open the Rally Stadium at its counter")]],
  ["prizeDraw", "The Prize Booth: everyone's a winner!", [open("prizeDraw", "Open the Prize Booth at its counter")]],
  "treasury", // --- Bank Street: test SEND banked before anything costs some, then saving, sending, borrowing -------------------------------------------------------------
  // (not the faucet: a new player's account takes its first drip as it's made, POST /api/visitor, so the tap refuses for a day)
  ["ledger", "The Ledger Bank! Your free test SEND is already in your wallet. Bank some!", [["c:deposit", "Deposit SEND into the ledger"]]],
  ["lockVault", "The Lock Vault: locked until a date that can only move later.", [["c:fr-lockVault", "Lock something in the vault"]]],
  ["vesting", "The Vesting Orchard: SEND that ripens day by day.", [["c:fr-vesting", "Plant a vesting schedule"]]],
  ["airdrop", "The Airdrop Tower: drop SEND on a list of friends.", [["c:fr-airdrop", "Drop SEND from the tower"]]],
  ["lending", "The Credit Union: borrow or lend ETH and SEND.", [["c:fr-lending", "Borrow or lend"]]],
  ["lendVault", "The Pooled Vault: ETH for NFT loans.", [["c:fr-lendVault", "Pool ETH for NFT loans"]]],
  ["nftLoan", "Valley Bank: borrow against an NFT, or lend to someone who does.", [["c:f-nftloan", "Take or give an NFT loan"]]],
  ["rugEscrow", "Launch Escrow: launch promises, held to account.", [["c:fr-rugEscrow", "File a launch at the escrow office"]]],
  "quarter", // --- the Market Quarter: buying, selling, swapping ------------------------
  ["amm", "Riverside Market! Swap here, and add to the pool for LP shares.", [["c:f-swap", "Swap SEND and ETH"], ["c:f-lp", "Add liquidity to the pool"]]],
  ["market", "The Send Marketplace: auctions, stalls and layaway, all under one roof.", [open("market", "Open the Marketplace and browse the stalls")]],
  ["drop", "The NFT Gallery: mint from a fresh NFT drop.", [["c:f-drop", "Mint from a drop"]]],
  ["uri", "The Card Museum: every token's own picture card.", [["c:f-card", "Read a token card"]]],
  ["aggregator", "The Route Finder hunts down the best price for you.", [["c:fr-aggregator", "Follow the Route Finder's compass"]]],
  ["curve", "The Rocket Pad: buy SEND along the curve, or sell it back.", [["c:f-curve", "Trade on the SEND curve"]]],
  ["memes", "The Meme Market: tokens with a sense of humour.", [open("memes", "Open the Meme Market at its counter")]],
  ["calls", "The Calls Exchange: go on the record that a token will run!", [["c:rh-call", "Make a Send Call"]]],
  ["trading", "The Trading Desk: the live market, and a practice desk with play dollars.", [open("trading", "Open the Trading Desk at its counter")]],
  ["premium", "The Premium Club: perks for members.", [["c:f-premium", "Go premium"]]],
  "farms", // --- Send Farms: SEND that earns ----------------------------------------------------------------------------
  ["staking", "The Staking Temple: lock SEND for veSEND, rewards and votes.", [["c:f-stake", "Lock SEND for veSEND"]]],
  ["farm", "The Fields! Plant your LP shares and grow SEND.", [["c:f-farm", "Farm with your LP shares"]]],
  ["harvest", "The Harvest Silo: anyone can harvest and replant.", [["c:fr-harvest", "Fill the Harvest Silo"]]],
  ["restaking", "The Compounding Shrine: rewards that pour back in.", [["c:fr-restaking", "Hand a relic to the shrine"]]],
  ["ladder", "The Lighthouse: lock longer, earn more.", [["c:f-ladder", "Climb a lighthouse ladder"]]],
  ["stream", "The Revenue Stream: ETH flowing in second by second.", [["c:fr-stream", "Step into the Revenue Stream"]]],
  ["revenue", "The Revenue Well: your share of the protocol's ETH.", [["c:f-revenue", "Claim your staker revenue"]]],
  ["feeRouter", "The Fee Mill grinds swap fees into rewards.", [["c:f-fees", "Route the swap fees"]]],
  ["feeLocker", "The Fee Locker: lock LP and keep its fees.", [["c:fr-feeLocker", "Lock liquidity, keep the fees"]]],
  ["pol", "The POL Reservoir: the protocol's own liquidity.", [open("pol", "Open the Reservoir at its counter")]],
  "commons", // --- Frens Commons: people, and votes (which need the SEND you locked at the farms) -----------------------
  ["plaza", "Frens Plaza! Add a Fren and their posts fill your feed.", [["c:rh-follow", "Follow someone"]]],
  ["wall", "The Send Wall: say hi to the whole Universe!", [["c:rh-post", "Post on the Send Wall"]]],
  ["halls", "Community Halls: one community per token. Find yours!", [["c:rh-community", "Join a community"]]],
  ["squads", "Squad HQ: team up and climb the boards together.", [["squad", "Join a squad", "Pick a squad you like and press Join the squad", "RhSquadFacet.rhSquadJoin"]]],
  ["forum", "The Forum, where the Universe votes on things.", [open("forum", "Open the Forum and read what's up for a vote")]],
  ["lodge", "The Moderators' Lodge: the folks who keep things friendly.", [open("lodge", "Open the Lodge at its counter")]],
  ["referral", "Crossroads Inn: who brought you here? Name them and they earn a little.", [["c:f-referral", "Name your referrer"]]],
  ["bounty", "The Bounty Billboard: the best meme wins!", [["c:f-bounty", "Post or enter a meme bounty"]]],
  ["gauge", "Town Hall: your veSEND decides where the rewards go.", [["c:f-vote", "Vote on the gauges"]]],
  ["bribe", "The Bribe Tavern: sweeten a gauge, or claim your share.", [["c:f-bribe", "Bribe or claim a bribe"]]],
  ["grant", "The Grants Council: fund the builders.", [["c:f-grant", "Propose or vote on a grant"]]],
  "keep", // --- the Kingdom Keep: heroes --------------------------------------------------------------------------------
  ["hero", "Hero Hall! Every adventure starts with a hero.", [["c:k-hero", "Mint your first hero"]]],
  ["shop", "The General Store: gear and potions.", [["c:k-shop", "Buy from the shop"]]],
  ["equip", "The Armory: seven slots to fill.", [["c:k-equip", "Gear up your hero"]]],
  ["train", "The Training Grounds: rest up, or train mana.", [["c:k-train", "Train your hero"]]],
  ["quest", "The Adventurers' Gate: send your hero out!", [["c:k-quest", "Send your hero on a quest"]]],
  ["monster", "The Monster Lair: something growls in there…", [["c:k-fight", "Fight a monster"]]],
  ["treasure", "The Treasure Vault: trade treasures up the ladder.", [["c:k-treasure", "Trade up treasures"]]],
  ["craft", "The Blacksmith: upgrade gear and brew potions.", [["c:k-craft", "Craft something"]]],
  ["arena", "The Colosseum! Wager SEND against other heroes.", [["c:k-arena", "Enter the arena"]]],
  ["heroDrop", "The Summoning Circle, where hero drops land.", [open("heroDrop", "Open the Summoning Circle at its counter")]],
  ["treasureDrop", "The Sky Dock: treasure drops float in here.", [open("treasureDrop", "Open the Sky Dock at its counter")]],
  ["realm", "The Realm Gate: the Kingdom Realm is through here!", [open("realm", "Open the Realm Gate")]],
  "heights", // --- Forge Heights: how it all works ----------------------------------------------------------------------
  ["forge", "The Diamond Forge, where all of Sendy Universe was cut. Take a look through the loupe!", [["c:loupe", "Tap any face of the diamond: that's the loupe"], ["c:hallmarks", "Check the diamond's hallmarks"]]],
  ["codex", "The Codex Library: every function in the diamond, written down.", [open("codex", "Open the Codex at its counter")]],
  ["chronicle", "The Chronicle keeps the chain's story, block by block.", [open("chronicle", "Open the Chronicle at its counter")]],
  ["stats", "Stats Hall: the whole Universe in charts.", [["c:fr-stats", "Read the charts"]]],
  ["sequencer", "The Sequencer Beacon: is the chain awake? Ask it!", [["c:fr-sequencer", "Is the network up?"]]],
  ["twap", "The Oracle Tower: snap the price for the time-weighted average.", [["c:f-twap", "Feed the price oracle"]]],
  ["watchtower", "The Watchtower: keep a lookout for Rugger!", [["c:raid", "Fend off a Rug Raid"]]],
  ["lab", "The Cutting Lab: where diamonds get cut and re-cut.", [open("lab", "Open the lab at its counter")]],
  ["crown", "Crown Hall: who owns a diamond, and how its crown passes on.", [open("crown", "Open Crown Hall at its counter")]],
];
const stop = ([place, line, actions], district) => ({
  place,
  district,
  line,
  actions: actions.map((a) => {
    const [ref, prompt] = Array.isArray(a) ? a : [a, null];
    if (ref.startsWith("c:")) return { id: ref.slice(2), step: ref.slice(2), prompt };
    const [id, , text, fn] = a;
    return fn === "open" ? { id, prompt, text, open: true } : { id, prompt, text, fns: [fn].flat() };
  }),
});
/** Every stop, in order, each with its district (a string in RAW starts one: layout-spiral.js's region id). */
export const STOPS = [];
let district = null;
for (const r of RAW) {
  if (typeof r === "string") district = r;
  else STOPS.push(stop(r, district));
}
