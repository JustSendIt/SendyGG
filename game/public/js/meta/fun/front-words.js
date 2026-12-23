// The things to do outside each building (UNIVERSE.md §4 "Quirks", "At the door"): which kinds stand at which
// landmark, and their words. Every kind is a quirk (quirk-kinds.js's core, front-kinds.js's builders); these are
// planned beside each building's door (quirk-place.js planFrontage), not scattered. None of them gives XP or Send Power:
// they are toys. A theme entry is [kind, words]: the words a kind says at that building.

/** The kinds, for prompts and the words over them. */
export const FRONT_KINDS = {
  bell: { name: "Door Bell", icon: "🔔", verb: "Ring" },
  bench: { name: "Bench", icon: "🪑", verb: "Sit on" },
  kiosk: { name: "Vending Kiosk", icon: "🎁", verb: "Get something from" },
  board: { name: "Noticeboard", icon: "📌", verb: "Read" },
  busker: { name: "Busker", icon: "🤹", verb: "Tip" },
  pup: { name: "Pup", icon: "🐶", verb: "Pat" },
  arcade: { name: "Arcade Cabinet", icon: "🕹️", verb: "Play" },
  striker: { name: "Strength Striker", icon: "🔨", verb: "Swing at" },
};
export const FRONT_ORDER = Object.keys(FRONT_KINDS);

/** What stands at each landmark (2–3 each), in the order they get a spot. */
export const FRONTAGE = {
  // --- Send Town ---
  idoffice: [
    ["board", { name: "ID Office notices", tasks: ["Pick your Wall Style colors in My Send ID.", "Hand a friend one of your invite codes.", "Link a second wallet to your Send ID.", "Read your own profile the way others see it."] }],
    ["kiosk", { name: "Name-Tag-o-Matic", color: "#c6f000", items: ["a HELLO MY NAME IS WAGMI sticker", "a name tag that just says 'gm'", "a laminated @handle (yours, spelt wrong)", "a lanyard with nothing on it", "a tiny rubber stamp that says APPROVED"] }],
    ["bench", { lines: ["Waiting room energy.", "Number 47? That's not me.", "Comfy. Bureaucratic, but comfy."] }],
  ],
  power: [
    ["striker", { name: "Send Power Striker" }],
    ["board", { name: "Power Tower notices", tasks: ["Check in today: the streak is the boost.", "Look up the weekly Biggest Sender race.", "Read your boost stack at the top of the Tower.", "Find your level's title on the board."] }],
  ],
  wall: [
    ["board", { name: "The paper Wall", tasks: ["Post a gm on the Send Wall.", "React to three posts you liked.", "Reply to someone new.", "Sort the feed by Top and read the best of today."] }],
    ["busker", { name: "Wally the Poster", act: "speech", lines: ["Like and subscribe! …to the bench.", "This one's going viral, I can feel it.", "Ratio'd by a pigeon again."] }],
  ],
  plaza: [
    // (the plaza is an open ring round its fountain where six roads meet: its toys stand inside it, between the roads,
    // `inside` in its half-widths, facing the fountain)
    ["bench", { inside: [-0.336, 0.543], lines: ["Good place to watch your friends go by.", "Saving this seat for a fren.", "Ahh. Plaza vibes."] }],
    ["busker", { inside: [0.336, -0.543], name: "Plaza Pete", act: "hearts", lines: ["Friends are the real airdrop!", "Juggling three friendships at once.", "Follow me for more hearts."] }],
    ["pup", { inside: [0.336, 0.543], name: "Fren", color: "#e8b46a", lines: ["Fren wags so hard the whole pup wags.", "Fren would like you to follow Fren back.", "Fren has found a stick. It is a great stick."] }],
  ],
  halls: [
    ["bell", { name: "Hall Bell", line: "DING DONG", tone: 1 }],
    ["board", { name: "Community Halls notices", tasks: ["Find a token's hall and read its members.", "Ten verified holders opens a hall: count yours.", "Visit a hall that just went live."] }],
  ],
  squads: [
    ["board", { name: "Squad recruiting", tasks: ["Join a Send Squad, or start one.", "Post on your squad's own wall.", "Check your squad's points this week."] }],
    ["arcade", { name: "Squad Sendoff" }],
  ],
  forum: [
    ["bench", { lines: ["Listening to both sides. Mostly the snacks side.", "A fine seat for a long debate.", "Point of order: this bench is great."] }],
    ["bell", { name: "Order! Bell", line: "ORDER! ORDER!", tone: 0.8 }],
    ["board", { name: "Forum notices", tasks: ["Read a proposal from round one.", "Vote on a proposal in round two.", "Put an idea forward for the town."] }],
  ],
  calls: [
    ["bell", { name: "The Opening Bell", line: "MARKET'S OPEN", tone: 1.2 }],
    ["kiosk", { name: "Hopium Dispenser", color: "#ff2bd6", items: ["a can of hopium (sugar-free)", "a pair of laser-eyes stickers", "a tiny bag of bags", "a green candle (scented)", "a ruler for drawing lines on charts"] }],
  ],
  trading: [
    ["bell", { name: "The Closing Bell", line: "THAT'S THE CLOSE. (CRYPTO NEVER CLOSES.)", tone: 0.9 }],
    ["kiosk", { name: "Paper Hands Dispenser", color: "#c6f000", items: ["a pair of paper hands (origami)", "a pair of diamond hands (foam)", "a paper plane that only goes up", "a red candle and a green candle", "one play dollar, mint condition"] }],
  ],
  memes: [
    ["kiosk", { name: "Meme Vending", color: "#58e6ff", items: ["a rare pepe (not that rare)", "a WAGMI bumper sticker", "a doge plushie, very soft, much wow", "a frog-shaped stress ball", "a meme coin that is actually chocolate"] }],
    ["pup", { name: "Doge Jr.", color: "#f2c46b", lines: ["such pat. very happy. wow.", "Doge Jr. is not for sale. Doge Jr. is priceless.", "much tail. many wags."] }],
  ],
  arcade: [
    ["arcade", { name: "Send It Meter" }],
    ["kiosk", { name: "Prize Capsules", color: "#c6f000", items: ["a capsule with a tiny rubber duck", "a capsule with a smaller capsule inside", "a sticky hand that sticks to everything", "a glow-in-the-dark Sendy keyring", "two tickets (non-refundable, non-anything)"] }],
  ],
  ghosts: [
    ["bell", { name: "Spooky Doorbell", line: "BOO!", tone: 0.6, spooky: true }],
    ["board", { name: "Ghost sightings", tasks: ["Find a ghost you haven't claimed yet.", "Look up how many ghosts are left to fill the gallery.", "Check behind a waterfall. Ghosts love waterfalls."] }],
  ],
  lodge: [
    ["bench", { lines: ["Be kind. Rewind. Sit.", "The lodge's porch is the town's calmest seat.", "No strikes on this bench."] }],
    ["pup", { name: "Sheriff Pup", color: "#9a6a44", lines: ["Sheriff Pup approves of your conduct.", "Sheriff Pup issues you one (1) pat.", "Sheriff Pup has never given a strike. Only wags."] }],
  ],
  kiosk: [
    ["board", { name: "SendRH.com tips", tasks: ["Open the scanner and check a token's contract facts.", "Track a wallet you're curious about.", "Look at today's market on SendRH.com."] }],
    ["bench", { lines: ["Info booth bench: the info is that it's comfy.", "Reading the town map upside down.", "A good spot to plan the day."] }],
  ],
  season: [
    ["striker", { name: "Season Striker" }],
    ["busker", { name: "Season Sam", act: "trophies", lines: ["Thirteen weeks, three trophies, zero dropped. So far.", "Season XP from every move: even this one.", "Top 25 or bust!"] }],
    ["board", { name: "Season notices", tasks: ["Claim this week's season item.", "Look at the top-25 board.", "Try one of this week's challenges."] }],
  ],
  // --- Forge Peak ---
  forge: [
    ["striker", { name: "Anvil Striker" }],
    ["kiosk", { name: "Gem Polish-o-Matic", color: "#9fe0ff", items: ["a pocket jeweler's loupe", "a polishing cloth that smells of lemons", "a cubic zirconia (it says so, honestly)", "a tiny anvil fridge magnet", "a certificate for one (1) good cut"] }],
    ["bell", { name: "Forge Bell", line: "CLANG!", tone: 0.7 }],
  ],
  lab: [
    ["arcade", { name: "Facet Cutter" }],
    ["board", { name: "Cutting Lab notices", tasks: ["Forge a pocket diamond of your own.", "Add a facet to your pocket diamond, then upgrade it.", "Botch a cut on purpose and watch it roll back.", "Run an init on your pocket diamond."] }],
  ],
  crown: [
    ["bell", { name: "Coronation Bell", line: "LONG LIVE THE DIAMOND", tone: 0.9 }],
    ["bench", { lines: ["A throne it isn't. Comfy, though.", "Sitting like royalty. Slouching like a peasant.", "Two steps to a crown. Zero steps to this bench."] }],
  ],
  ledger: [
    ["kiosk", { name: "ATM of Small Joys", color: "#ffd27a", items: ["a receipt that says 'you're doing great'", "a pen on a little chain", "a lollipop from the teller", "a gold-wrapped chocolate coin", "a piggy bank (empty, full of potential)"] }],
    ["board", { name: "Ledger Bank notices", tasks: ["Deposit some SEND into the ledger.", "Look through your whole inventory.", "Send a friend a transfer inside the ledger.", "Withdraw a little ETH, just to see it work."] }],
  ],
  watchtower: [
    ["bell", { name: "Watch Bell", line: "ALL CLEAR!", tone: 1.1 }],
    ["pup", { name: "Lookout", color: "#c9b28a", lines: ["Lookout has spotted no rugs today. Good pup.", "Lookout keeps one ear up at all times.", "Lookout reports: all clear, more pats needed."] }],
  ],
  chronicle: [
    ["busker", { name: "Tick-Tock Tom", act: "clocks", lines: ["Every block, a new trick!", "I juggle the past, the present and a sandwich.", "Time flies. So do these."] }],
    ["board", { name: "Chronicle notices", tasks: ["Read the chain's clock.", "Find the newest transaction in the Chronicle.", "Look up one of the cast's wallets."] }],
    ["bench", { lines: ["Watching the clock. The clock watches back.", "A good seat to let a few blocks go by.", "Tick. Tock. Nap."] }],
  ],
  codex: [
    ["board", { name: "Codex notices", tasks: ["Master a function you've never used.", "Read a facet's page in the Codex.", "Count how many functions you've mastered."] }],
    ["bench", { lines: ["Shh. Library bench.", "Reading the whole Codex. Page one of many.", "A fine spot for a quiet think."] }],
  ],
  // --- the Kingdom ---
  hero: [
    ["striker", { name: "Hero's Test of Might" }],
    ["board", { name: "Hero Hall notices", tasks: ["Mint a hero, or level up the one you have.", "Rename your hero something heroic.", "Put a little into the Kingdom pot."] }],
  ],
  heroDrop: [
    ["bell", { name: "Summoning Chime", line: "✨ SHIMMER ✨", tone: 1.4, spooky: true }],
    ["kiosk", { name: "Scroll Dispenser", color: "#e8d3a2", items: ["a scroll that says 'not a real summon'", "a pinch of glitter (magic, probably)", "a candle that smells like dragons", "a tiny wizard hat for your finger"] }],
  ],
  train: [
    ["striker", { name: "Training Dummy Striker" }],
    ["bench", { lines: ["Rest to heal. Starting now.", "Meditating. Mostly napping.", "Mana: refilling. Snacks: needed."] }],
  ],
  quest: [
    ["board", { name: "Quest board", tasks: ["Take a gold quest for SEND.", "Take a gem quest for a treasure.", "Finish a quest you started yesterday."] }],
    ["busker", { name: "Bard Barnaby", act: "lute", lines: ["A ballad of brave Senders!", "Verse one: the rug. Verse two: the comeback.", "Tip the bard, change the ending!"] }],
  ],
  monster: [
    ["bell", { name: "Lair Gong-Bell", line: "GRRRR…", tone: 0.5, spooky: true }],
    ["board", { name: "Wanted posters", tasks: ["Take on a basic monster.", "Try your luck against a treasure monster.", "Stake for extra XP before your next fight."] }],
  ],
  arena: [
    ["arcade", { name: "Gladiator Dash" }],
    ["busker", { name: "Herald Hugo", act: "trophies", lines: ["Challengers, to the hill!", "Today's wager: glory, and a little SEND.", "Who will take the daily reward?"] }],
  ],
  treasure: [
    ["kiosk", { name: "Lucky Dip", color: "#ffd27a", items: ["a plastic gem (it sparkles anyway)", "a single gold doubloon (chocolate)", "a treasure map to this very kiosk", "a pirate's eyepatch, slightly used"] }],
    ["pup", { name: "Doubloon", color: "#d8a04a", lines: ["Doubloon guards the vault. Doubloon is easily bribed with pats.", "Doubloon found a coin! It was a button.", "Doubloon wags at treasure. And at you."] }],
  ],
  equip: [
    ["striker", { name: "Armor Tester" }],
    ["board", { name: "Armory notices", tasks: ["Fill one more of your hero's seven gear slots.", "Swap your hero's weapon and compare.", "Check what your hero is wearing right now."] }],
  ],
  shop: [
    ["kiosk", { name: "Potion Vendor", color: "#ff2bd6", items: ["a potion of mild confidence", "a fizzy health drink (berry)", "a bottle labelled DO NOT SHAKE (shaken)", "a mana mint"] }],
    ["bench", { lines: ["Window shopping. Bench edition.", "Waiting for a sale on shields.", "Ahh. Potion-scented air."] }],
  ],
  craft: [
    ["striker", { name: "Blacksmith's Hammer" }],
    ["bell", { name: "Smithy Bell", line: "CLANK!", tone: 0.8 }],
  ],
  treasureDrop: [
    ["board", { name: "Sky Dock schedule", tasks: ["Check whether you're on a treasure drop's list.", "Watch the sky: a drop could land today.", "Claim a treasure drop you're listed for."] }],
    ["pup", { name: "Skipper", color: "#9fd0ff", lines: ["Skipper barks at every airship. Every single one.", "Skipper wants to fly. Skipper settles for pats.", "Skipper's tail is the dock's windsock."] }],
  ],
  // --- the Valley ---
  amm: [
    ["kiosk", { name: "Riverside Fruit Stand", color: "#58e6a0", items: ["a perfectly ripe pear", "a bag of LP-flavored jelly beans", "a watermelon slice (ETH-shaped)", "a crate of one (1) grape"] }],
    ["busker", { name: "Market Crier Cora", act: "speech", lines: ["Fresh swaps, get your fresh swaps!", "Liquidity by the pound!", "Pour it in, pull it out, everybody wins!"] }],
  ],
  twap: [
    ["bell", { name: "Oracle Chime", line: "TICK", tone: 1.6 }],
    ["board", { name: "Oracle notices", tasks: ["Take a price snapshot of the pool.", "Read the price averaged over the last hour.", "Compare the average with the price right now."] }],
  ],
  referral: [
    ["board", { name: "Travelers' notices", tasks: ["Name the friend who brought you.", "Share your own referral with someone new.", "Check what your referrals have earned."] }],
    ["bench", { lines: ["Crossroads bench: every road leads here.", "Waiting for a friend. Any friend.", "An inn bench. Smells faintly of stew."] }],
  ],
  revenue: [
    ["board", { name: "Revenue notices", tasks: ["Look at this epoch's protocol revenue.", "Check your veSEND share of it.", "Claim what the well owes you."] }],
    ["pup", { name: "Bucket", color: "#a8c8e8", lines: ["Bucket fell in the well once. Bucket is fine.", "Bucket guards the revenue. Bucket accepts pats as fees.", "Bucket's tail is a little wet."] }],
  ],
  pol: [
    ["bench", { lines: ["Watching the reservoir fill. Very calm.", "A bench by the water. Protocol-owned, probably.", "Ahh. Liquid serenity."] }],
    ["board", { name: "Reservoir notices", tasks: ["See how much SEND the reservoir holds.", "Watch it buy SEND and add it to the pool.", "Read where the POL goes next."] }],
  ],
  feeRouter: [
    ["striker", { name: "Mill Hammer" }],
    ["kiosk", { name: "Flour Sack Vendor", color: "#e8d3a2", items: ["a small sack of fee flour", "a bread roll (fresh from the mill)", "a tiny wooden windmill", "a recipe for share-dough"] }],
  ],
  staking: [
    ["bell", { name: "Temple Bell", line: "BONNNG", tone: 0.55 }],
    ["bench", { lines: ["Locked in. Mentally and financially.", "Time is the boost. Sitting is the strategy.", "A temple bench. Very zen."] }],
  ],
  farm: [
    ["pup", { name: "Barley", color: "#c89a5a", lines: ["Barley herds the LP shares. Badly.", "Barley dug up a carrot. Barley is proud.", "Barley loves harvest day. And pats."] }],
    ["kiosk", { name: "Seed Packet Dispenser", color: "#58e6a0", items: ["a packet of moon-melon seeds", "a sunflower seed (just the one)", "a tiny watering can", "a scarecrow sticker"] }],
  ],
  gauge: [
    ["board", { name: "Town Hall notices", tasks: ["Vote on where the farms' SEND goes.", "Try a secret vote this time.", "See which field is winning the vote."] }],
    ["bell", { name: "Town Crier's Bell", line: "HEAR YE!", tone: 1 }],
  ],
  bribe: [
    ["busker", { name: "Fiddler Fiona", act: "hearts", lines: ["A jig for the voters!", "This one's called 'The Generous Briber'.", "Tips make the fiddle go faster!"] }],
    ["bench", { lines: ["Tavern bench. Rowdy, but comfy.", "Overheard: someone's paying for votes. Shocking.", "One more round of sitting."] }],
  ],
  grant: [
    ["board", { name: "Grants notices", tasks: ["Read a grant proposal and its milestones.", "Vote on a grant with your veSEND.", "Propose a grant of your own."] }],
    ["bench", { lines: ["Waiting for my milestone. Patiently.", "The council's bench: very official.", "Drafting a grant in my head."] }],
  ],
  bounty: [
    ["board", { name: "Meme bounties", tasks: ["Post a meme for an open bounty.", "Look at the best meme so far.", "Put up a bounty of your own."] }],
    ["arcade", { name: "Meme Meter" }],
  ],
  drop: [
    ["kiosk", { name: "Mystery Mint Machine", color: "#ff2bd6", items: ["an unrevealed card (it's a frog)", "a sticker of a sticker", "a 1 of 1 bottle cap", "a pixel (just one)"] }],
    ["bell", { name: "Reveal Bell", line: "REVEAL!", tone: 1.5 }],
  ],
  premium: [
    ["busker", { name: "Lounge Singer Lou", act: "hearts", lines: ["Members only… but I'll sing for anyone.", "A little something smooth for the Premium Club.", "Fly me to the Send Moon…"] }],
    ["bell", { name: "Members' Bell", line: "DING-DING", tone: 1.3 }],
  ],
  curve: [
    ["striker", { name: "Thrust Tester" }],
    ["bell", { name: "Countdown Bell", line: "3… 2… 1… SEND!", tone: 1.2 }],
  ],
  ladder: [
    ["bench", { lines: ["Watching the lighthouse sweep. Hypnotic.", "Four years? I'll sit on it.", "Sea breeze, salty air, good bench."] }],
    ["pup", { name: "Salty", color: "#8a9aa8", lines: ["Salty the sea dog has seen things.", "Salty barks at every ship. There are no ships.", "Salty would like a pat, matey."] }],
  ],
  nftLoan: [
    ["kiosk", { name: "Lollipop Teller", color: "#9fe0ff", items: ["a lollipop (lime)", "a lollipop (grape)", "a lollipop (mystery flavor)", "a pen that actually works"] }],
    ["bench", { lines: ["Waiting on a loan. Waiting on a bench.", "Repay before the deadline. Sit before the line.", "The bank's bench. Interest-free."] }],
  ],
  uri: [
    ["board", { name: "Museum notices", tasks: ["Find the card for something you own.", "Look at a card for something rare.", "Visit the newest card in the museum."] }],
    ["busker", { name: "Marcel the Mime", act: "speech", lines: ["…", "(pretends to be stuck in a card)", "(juggles invisible cards, then real ones)"] }],
  ],
  // --- the Frontier ---
  vesting: [
    ["pup", { name: "Sprout", color: "#a8d870", lines: ["Sprout is waiting for the cliff. Sprout is very patient.", "Sprout buried a coin here. Sprout forgot where.", "Sprout vests one wag per second."] }],
    ["bench", { lines: ["Waiting for my vest. Steadily.", "An orchard bench. Smells like apples and patience.", "The cliff's coming. I'll sit till then."] }],
  ],
  airdrop: [
    ["kiosk", { name: "Parachute Snacks", color: "#58e6ff", items: ["a mini parachute (for a mini you)", "a bag of freeze-dried strawberries", "a proof of claim, laminated", "a whistle for spotting drops"] }],
    ["bell", { name: "Drop Bell", line: "INCOMING!", tone: 1.3 }],
  ],
  lockVault: [
    ["striker", { name: "Vault Door Tester" }],
    ["board", { name: "Lock Vault notices", tasks: ["Lock a little SEND until a date you pick.", "Look up a lock's unlock date.", "Check which of your locks open soonest."] }],
  ],
  rugEscrow: [
    ["board", { name: "Escrow notices", tasks: ["Read a launch's milestones.", "See how much a launch holds in escrow.", "Check which milestones have been released."] }],
    ["pup", { name: "Rugby", color: "#b0806a", lines: ["Rugby sniffs out rugs. Rugby found a doormat.", "Rugby is a very good escrow agent.", "Rugby will release a wag on each milestone."] }],
  ],
  sequencer: [
    ["bell", { name: "Status Chime", line: "ALL SYSTEMS GO", tone: 1.7 }],
    ["board", { name: "Beacon notices", tasks: ["Check the sequencer's posted status.", "Read how long the last grace period lasted.", "See when the beacon last updated."] }],
  ],
  lending: [
    ["kiosk", { name: "Credit Cookie Jar", color: "#ffd27a", items: ["a cookie (zero interest)", "a cookie (collateralised by another cookie)", "a gold-star sticker for healthy loans", "a tiny calculator"] }],
    ["bench", { lines: ["Healthy loan, healthy bench.", "Checking my health factor. It's comfy.", "Borrowed a seat. Will return it."] }],
  ],
  lendVault: [
    ["board", { name: "Pooled Vault notices", tasks: ["Pool a little ETH with the others.", "See what interest the pool has earned.", "Look at what the pool lends against."] }],
    ["bench", { lines: ["Pooling my thoughts.", "A shared bench for a shared vault.", "Interest accrues. So does sitting."] }],
  ],
  restaking: [
    ["bell", { name: "Shrine Bell", line: "COMPOUND…", tone: 0.65 }],
    ["bench", { lines: ["Let it compound. Let me sit.", "The shrine's calm. Rewards roll in.", "Auto-pilot. Auto-sit."] }],
  ],
  harvest: [
    ["pup", { name: "Tater", color: "#c8a070", lines: ["Tater rides on the tractor. Tater thinks he drives.", "Tater found a potato. Tater is named after it.", "Tater herds the LP shares into the silo."] }],
    ["striker", { name: "Hay Bale Striker" }],
  ],
  stream: [
    ["bench", { lines: ["Watching ETH drip by. Second by second.", "A stream-side bench. Babbling, but nice.", "Every second, a little more. Sit and see."] }],
    ["busker", { name: "Drip Drummer Dee", act: "hearts", lines: ["Drip, drip, drum!", "A beat for every second of the stream.", "Tips keep the rhythm going!"] }],
  ],
  market: [
    ["bell", { name: "Going-Gone Bell", line: "GOING… GOING… GONE!", tone: 1.1 }],
    ["busker", { name: "Juggling Jasmine", act: "hearts", lines: ["Three items, one price!", "Lots and lots of lots!", "Tip the juggler, find a bargain!"] }],
    ["board", { name: "Marketplace notices", tasks: ["Make an offer on something nobody is selling yet.", "Catch a Dutch auction as its price falls.", "List something of yours: one fee, 1%."] }],
  ],
  aggregator: [
    ["board", { name: "Route notices", tasks: ["Compare the market's price with the curve's.", "Buy a little SEND by the cheapest route.", "See which route won today."] }],
    ["arcade", { name: "Route Racer" }],
  ],
  feeLocker: [
    ["board", { name: "Fee Locker notices", tasks: ["Lock LP shares for good.", "Collect the trading fees your locked shares earned.", "See how much the locker holds."] }],
    ["bench", { lines: ["Locked forever. Seated for now.", "Fees accrue. Feet rest.", "A permanent bench, probably."] }],
  ],
  crier: [
    ["bell", { name: "Crier's Handbell", line: "OYEZ! OYEZ!", tone: 1.2 }],
    ["busker", { name: "Apprentice Pip", act: "speech", lines: ["Big news! …I forgot it.", "Hear ye! The chain did a thing!", "Oyez! Tips for the apprentice!"] }],
  ],
  stats: [
    ["arcade", { name: "Chart Chaser" }],
    ["board", { name: "Stats Hall notices", tasks: ["Read today's chart of Sendy Universe.", "Find the busiest building this week.", "Compare two charts side by side."] }],
  ],
  // --- Sendling Isle ---
  sendling: [
    ["kiosk", { name: "Egg Capsule Machine", color: "#b69cff", items: ["a toy egg that wobbles", "a tiny nest (egg not included)", "a Sendling-shaped eraser", "a sticker that says I HATCHED IT"] }],
    ["pup", { name: "Nugget", color: "#f2d38a", lines: ["Nugget guards the eggs. Very gently.", "Nugget wants to be a Sendling. Nugget is a pup.", "Nugget wags at every hatch."] }],
  ],
  wardrobe: [
    ["kiosk", { name: "Sock-o-Matic", color: "#ff2bd6", items: ["one striped sock", "the other striped sock", "a bow tie for a very small Sendling", "a button that matches nothing"] }],
    ["bell", { inside: [-0.62, 0.7], name: "Fitting Room Bell", line: "NEXT, PLEASE!", tone: 1.3 }], // (on its own tile: the isle is small)
  ],
  workshop: [
    ["striker", { name: "Spring Core Tester" }],
    ["board", { name: "Workshop notices", tasks: ["Recycle a wardrobe item into Toy Pellets.", "Build something new from a Blueprint.", "Collect a Spring Core."] }],
  ],
  prizeDraw: [
    ["bell", { name: "Prize Bell", line: "WINNER!", tone: 1.4 }],
    ["arcade", { name: "Ticket Toss" }],
  ],
  rally: [
    ["busker", { name: "Cheerleader Chip", act: "hearts", lines: ["Go, go, Sendlings!", "Shine! Friendship! XP! Woo!", "Give me an S! Give me an E! …it's a long word."] }],
    ["board", { name: "Rally notices", tasks: ["Check where your Sendling is in the Rarity Rally.", "Look at this season's top Sendlings.", "Earn a little Shine today."] }],
  ],
  rental: [
    ["board", { name: "Buddy notices", tasks: ["Rent out your Sendling's play for a while.", "Borrow someone else's buddy.", "See which buddies are free today."] }],
    ["bench", { lines: ["Waiting for my buddy to come back.", "A buddy bench, built for two.", "Borrowed a bench. Bringing it back later."] }],
  ],
};

/** The Strength Striker's verdicts, weakest first (the puck's height, 0–1, picks one). */
export const STRIKE_WORDS = ["Weak sauce", "Paper hands", "Getting there", "Decent!", "Diamond hands!", "SEND IT!"];
/** What a pat on a pup or a ring of a bell says over it, now and then. */
export const PUP_SOUNDS = ["woof!", "arf!", "*happy wiggle*", "*rolls over*"];
/** A busker's thanks for a tip (or an emote danced at them). */
export const BUSKER_THANKS = ["Thank you kindly!", "A true patron of the arts!", "Encore? Encore!", "You're too generous!"];
