# Sendy.gg — Sendy's Universe

**[sendy.gg](https://sendy.gg)** is a 3D multiplayer game world for **$SEND** on Robinhood Chain. Every place in it is a
module of one smart contract, the **Send diamond** (ERC-2535): a role-playing kingdom, a DeFi valley, a frontier of side
features and **Send Town** (SendRH.com's social features, on-chain). You walk, run, fly and play it as a Sendling, in a
toy, synthwave world led by its mascot, **Sendy**. Every move you make is a real smart-contract call.

| | |
| --- | --- |
| **Play** | https://sendy.gg (desktop and phone browsers) |
| **Addresses** | one word each: sendy.gg/world, /map, /about, /whitepaper, every place by name (/forge, /idoffice), the Kingdom Realm (/kingdomrealm, /kingdomfields); old `#` and `/realm/…` links still lead there |
| **Now** | the **shared practice world**: free play money, nothing real, everyone in one world in real time |
| **Robinhood Chain Testnet** | the whole world deploys with one script (`npm run deploy:game-testnet`); waiting on the owner's deployer key |
| **Mainnet** | not deployed |
| **Owner** | **@send** (Send ID #1 on the practice world) |
| **License** | [CC0 1.0](LICENSE): public domain. Parts made by others keep their own licenses ([list](THIRD_PARTY_NOTICES.md)) |
| **Updates** | automatic: every update to the game lands here too |

## Contents

- [Playing Sendy.gg](#playing-sendygg)
- [What's in it](#whats-in-it)
- [Latest updates](#latest-updates)
- [At a glance](#at-a-glance)
- [The white paper](#the-white-paper)
- [How sendy.gg runs](#how-sendygg-runs)
- [Developer guide: the Send diamond](#developer-guide-the-send-diamond)

## Playing Sendy.gg

1. **Open https://sendy.gg.** The title screen offers three ways in:
   - **🆔 Sign up and play (free, no wallet):** one screen. Pick your @handle, confirm you are 18 or older and accept the
     Send Town terms, and you arrive in the world with a **Send ID**: seen by other players, able to chat and play.
   - **👀 Explore as a guest:** no account at all. Walk the world and watch everyone; sign up any time from the HUD.
   - **🔗 Sign in with SendRH.com** (once switched on): use your sendrh.com account, so your @handle and Send ID are the
     same on both sites.
2. **Move:** `WASD` to walk, `Shift` to run (blast off while flying), double-tap `W` for nitro (flying, it lasts till you stop), double-tap
   `Space` to fly (Sendy is a rocket: no fall damage, you float gently down), `E` to go into a place, `M` for the Menu,
   `T` to chat. On phones, touch controls.
3. **Play:** every building is a place with its own moves (each a contract call). Every feature is at most three clicks
   away from the Menu. Characters (NPCs) talk back, each with its own brain and memory.
4. **Progress:** your actions earn **Send Power** (levels and titles), shards, stars and Glitchlings. **Seasons** last 90
   days with weekly items you can wear, trade and sell on the market for $SEND.
5. **The Kingdom Realm:** walk to the **Realm Gate** on the Kingdom's island (or through the door in Hero Hall, the
   Training Grounds, the Adventurers' Gate, the Monster Lair, the Colosseum, the Armoury, the General Store, the
   Blacksmith or the Sky Dock) into a 3D action realm with Sendy's controls: real-time fights with combos, dodges,
   spells and bosses, a three-floor Monster Lair, the Colosseum's pit, shops, potions, farm plots and the sea. Your hero,
   its gear and its loot are kept on the diamond (`contracts/realm/REALM.md`); fights, coins and crops are off-chain.

**Accounts.** Your practice account lives in your browser. Up to 10 new practice accounts per network a day. Your
**Send ID** is on-chain (the `rhAccounts` module), numbered in joining order.

**Who owns it.** Nobody who plays is the owner. The world's owner is **@send**: the contracts keep that name, in any
disguise, for the diamond's owner alone. It was claimed with a one-time code from the game's computer. Not even the
owner's browser can replace the contracts' code or give the world away.

**Safety and privacy.**
- **Practice money is not real.** On the testnet and mainnet you sign every move in your own wallet.
- **Your data:** IP addresses are never stored. Personal data is encrypted at rest (AES-256-GCM, rotating keys, the same
  rules as SendRH.com). The public server runs in a sandbox that can't read the rest of the machine.
- **More:** see [game/PRIVACY.md](game/PRIVACY.md) and [game/PUBLIC.md](game/PUBLIC.md).

**Coming next (in progress):**
- **The Sendlings:** characters of your own, with a wardrobe and a workshop, prize draws, the Rarity Rally, Borrow a Buddy
  and Bazaar Offers. They are built as diamond modules and join the world after their security audit.
- **Season 2:** Season 1 runs 90 days from sendy.gg's world build (2026-10-30), so Season 2 opens around 2027-01-28,
  with its own weekly items, their models and its challenges.
- **Sign in with SendRH.com** for everyone: the button appears once sendrh.com's side is switched on.

**Guests keep what they find.** Exploring as a guest, your shards, Glitchlings and stars stay in your browser. When you
sign up or sign in with a Send ID, you're asked once whether to bring them along: placed shards and Glitchlings are
checked against the world, Send Block shards and catches are capped, and stars of space are flown to again.

## What's in it

<!-- sendy:features:start -->
- The Send diamond: one ERC-2535 contract, every feature a facet
- One ERC-6909 ledger for SEND, ETH and every item
- The Kingdom: heroes, quests, monsters and gear
- The Market Quarter and Send Farms: the market, staking, farms and votes
- Side features: vesting, airdrops, locks, lending and more
- Send Town: SendRH.com's features on the diamond
- Two chains: Robinhood Chain Testnet with your own wallet, or the practice chain
- The About page: Sendy's Guide, the white paper and a guided tour
- 90-day seasons: season XP from everything you do, 13 weeks of items to win, crowns for the top 25
- One level for everything: every building's real moves earn XP toward it, under a daily game budget
- Sendy Universe: a walkable 3D world in Sendy's toy style, with Send Town as the hub
- The Menu: every place, feature and contract function within three clicks, with search
- Every item trades at the Send Marketplace for SEND or ETH: buy now, auctions, pools, layaway and offers in one place, one fee of 1%; season items are ledger items you can wear, send or sell
- Play together: every Send ID holder in the world live, with chat, emotes, colors and the season items they wear
- Talk to the meme characters: each has its own brain and memory, and learns from players
- Rocket flight: double-tap Space to fly, and Sendy floats gently down: no fall damage
- Sign up on one screen: pick your @handle and play as yourself
- One owner: @send, claimed with a one-time code from the game's computer
- Explore as a guest: walk the world with no account, sign up when you like
- Sign in with SendRH.com: one account on both, your sendrh.com @handle and Send ID in the game
- A real day in the 3D world: the sun rises and sets on your own clock, with dawn, dusk and a starry night
- Mountain ranges round the world: ridgelines, snow caps and haze in three layers
- Fly to space and the Send Moon: land on it, and collect the stars of space
- The sky race: one ring in the sky for everyone, first through wins XP; a board for today and all-time
- Rocket launch pads: 3… 2… 1… Send It! and a blast straight into space
- The sea all round the land: waves, swimming and diving, meme fish and sea life, and four sea folk to talk to
- AirDrop Parties: throw SEND into the sky as drops for everyone to catch, into an AirDrop wallet on the diamond that redeems to your own wallet at $10
- Quirks round the world: Boing Shrooms, a HODL Button, a hat vending machine, a talking rock, disco floors, ziplines, a beach ball, a teleporting duck and more to poke
- Living meadows: flowers with real petals, seeds and leaves, and grass that parts round you as you walk, run or land, and lies over when a gust of wind sweeps across the land
- Catch an AirDrop Party drop by walking over it, as you pick up a crystal shard
- A chat you can hide and scroll back: a 💬 pill counts what you missed, and the pill or T brings it back
- Sendy Universe on a phone: a stick, big buttons in the corner, tap-to-walk, and panels that slide up from the bottom
- Updates without a reset: new code, art and even new diamond modules reach sendy.gg in place, and every account, Send ID and save is kept
- The About Guide, the white paper and Sendy's tour now cover Sendy Universe, with three new videos: a flight to the Moon, a swim in the sea and an AirDrop Party
- The About page's videos and stills are back, re-made in a practice world with a made-up player: 19 videos with captions and the game's own music, and 11 stills
- Sendlings in Sendling Gardens: your own character on the chain, with sixteen slots to dress from a wardrobe of 302 items (some fill two at once), a Pocket for the ERC-20s it carries, the Toy Workshop, Prize Draws, the Rarity Rally, Borrow a Buddy and Bazaar Offers, and a Slots bar that dresses it while you keep steering
- The Kingdom Realm: a 3D action realm through the Realm Gate (fields, the three-floor Monster Lair and its two giants, the Colosseum, farm plots, the sea), with your hero, gear and loot on the diamond
- The Sendlands: an open world round the Citadel, its only safe place (through the portal by the Realm Gate), with 13 skills from 1 to 99 that teach crypto by doing it, talent trees, quests, monsters and real stakes outside the walls, and every item earned by play, banked on the diamond and traded
- A calm zen garden score everywhere: slow, soft koto, shakuhachi and temple bells over quiet strings, low horns, woodwind and harp on a slow downbeat, composed live as you play, never the same twice, following the place, the time of day and the fight, its key walking the seven chakra notes, with optional binaural beats on the strings' low note; the 🔊 on every page turns the music and the game sounds off apart, or mutes all
- Pictures and clips from anywhere: take a picture or record a clip of up to 30 seconds as you play (P, then 📸 or 🎥, or R in the 3D world; the 📸 button on the map) as an MP4 every network takes (a tall 9:16 copy too, for Instagram, TikTok and Shorts), then save it, post it to X, Facebook, Instagram, TikTok or YouTube from your own account (your phone's share menu, or the site's own upload page on a computer), or post it to your SendRH.com Send Wall once your account is connected there and you ticked posting
- The Send Sky Circuit: a neon race track on pylons all the way round the world, ten original Send supercars with real driving physics, their own engine notes and rocket nitro, a fastest-lap board the server times, and races of up to eight; every vehicle in the world glows with neon at night
- The Send Sky Circuit's Pit Stop: step onto the track and you're in the Send Driftline, a tuned JDM-style drift coupé; then build any of eleven fully kitted cars your way (paint and finish, wheels, widebody kits, wings, canards, scoops, exhaust flames, underglow, tints, liveries and race numbers) on a live turntable, and everyone sees your build
- 3D sound: every sound in the world comes from where it is, left, right, ahead or behind, near or far, as your camera faces: other players' footsteps, emotes and rides, monsters and fights, the surf, the stadium crowds, the portals and golf shots (Settings → Sound: 3D sound)
- VR: open sendy.gg in your headset and press Enter VR, and the whole world and every game is all around you, seen from your Sendling's own eyes, with nothing in the way and as sharp as your headset can show it smoothly: your map, score, chat and Menu are a hologram on your wrist. Touch the ☰ there and it pops open, touch it again and it's gone. The ball sports, golf and Send Climbing are played by hand: swing the racket, the bat, the hockey stick or a golf club that fits your own height, shoot hoops, spike, throw a touchdown, pitch, bowl, and swing your arm low to kick, and the ball goes how hard and which way your arm did. On a wall you grab real holds, pull yourself up hand over hand and fling yourself over the gaps; elsewhere swing your arm to hit and point your hand to shoot. And you feel it all: every touch, blow, shot, engine and landing has a light buzz of its own in your hands. Your mittens wear your controllers' own buttons, and each lights up as you press it. Made for Meta Quest 3S controllers and just as ready for the other common ones and bare hands (Settings → VR view)
- Send Sky Circuit races with items: drive up to the start line and press E for a grid box, everyone hits Go, 3, 2, 1, Send It! and three laps, first home wins; boost pads on the straights and Send crates that give you a Send Rocket, Neon Slick, Shock Pulse, Nitro Can or Bubble Shield to use on the cars around you
- Drive from inside the car: in first person you sit in the driver's seat of any of the seventeen cars, each with a cabin of its own, looking out through its windshield over its nose, your mittens on the wheel and the speed, revs, gear, nitro and lap on its gauges. In Send Racing press C (or 🎥) and on the Send Sky Circuit choose First person. In VR you sit there at real size and turn the wheel with your own hands
- Shoes for your Sendling: a 👟 feet slot of its own and a new pair to claim at Season Hall every week (thirteen of our own designs, from Canvas Sneakers and Puddle Boots to Send Jet Boots), each shoe walking and running with its foot; and every body piece sits flush on your Sendling now, covering it underneath, between the legs
- Emotes are items: six slots on each Sendling, filled on the launch pad; your starter set is free
- Sendling auras after dark: a soft glow round every Sendling in its own colors, and round yours a light that lights up the ground, buildings, trees and players around you; it fades in at dusk and out at dawn, and shows wherever it's dark, underground, in the realm's halls and deep in the sea; press L (a gamepad's Back, or Settings → Graphics: Your aura) to switch yours off or on whenever you like, and everyone sees it off too
- Send Power from SendRH.com only: your verified SendRH.com account's number, kept up to date while you play, on the HUD, nameplates, your Send ID and the Send Power Tower; everything you earn in Sendy Universe is XP toward one level that never goes down
- Send Royale from a car: shoot, and the window drops and your Sendling leans out with the gun, one mitten still on the wheel, ahead, behind, or over the roof for the far side; let go and you're back in your seat. Everyone sees you out there, and can hit you there. In VR, hold your own hand and head out of the window
- Loading screens that show where you're going: a real clip of the very game or world you're entering, a tee shot before golf, a wave before surfing, the big fall before Send Royale, playing from the first second, on a phone too, without making anything load slower. In a VR headset it's all around you, with depth: look anywhere while you wait
- Guns by hand in VR, in Send Royale and the Arenas: your second hand steadies a long gun, you pull the old magazine out and push a new one in off your belt, a slide pulled back readies an emptied gun, and a hard swing hits whoever's right in front of you. The buttons still do it all
- Ride with your body in VR: lean to carve, crouch to go faster and spring up to jump, on skis, snowboards, skateboards and surfboards, in the world and in Send Skiing, Send Surfing and the skate park. Sweep your poles back to push, swing your arms to skate and to paddle, lean out over your skis off the big hill, turn a snowmobile's bars with both hands, slide a curling stone and rub the ice in front of it, and shoot the biathlon with the rifle in your hands. Settings → VR view → Ride with your body turns it off
- Fight with your own arms in VR, in the fight stance and the Send Colosseum: a blow lands where your sword, hammer or fist really goes, and a hard one hits harder. Down from over your head is the heavy one, a weapon or a shield held up before you is your guard (just before a blow: a parry), duck or step aside and the blow misses, and a flick of a wand casts. The trigger, the grips and the buttons still do it all
<!-- sendy:features:end -->

## Latest updates

<!-- sendy:updates:start -->
**2027-01-01**

- Sendy's Present Hunt: 5 → 6 functions
- New: VR: open sendy.gg in your headset and press Enter VR, and the whole world and every game is all around you, seen from your Sendling's own eyes, with nothing in the way and as sharp as your headset can show it smoothly: your map, score, chat and Menu are a hologram on your wrist. Touch the ☰ there and it pops open, touch it again and it's gone. The ball sports, golf and Send Climbing are played by hand: swing the racket, the bat, the hockey stick or a golf club that fits your own height, shoot hoops, spike, throw a touchdown, pitch, bowl, and swing your arm low to kick, and the ball goes how hard and which way your arm did. On a wall you grab real holds, pull yourself up hand over hand and fling yourself over the gaps; elsewhere swing your arm to hit and point your hand to shoot. And you feel it all: every touch, blow, shot, engine and landing has a light buzz of its own in your hands. Your mittens wear your controllers' own buttons, and each lights up as you press it. Made for Meta Quest 3S controllers and just as ready for the other common ones and bare hands (Settings → VR view)
- New: Drive from inside the car: in first person you sit in the driver's seat of any of the seventeen cars, each with a cabin of its own, looking out through its windshield over its nose, your mittens on the wheel and the speed, revs, gear, nitro and lap on its gauges. In Send Racing press C (or 🎥) and on the Send Sky Circuit choose First person. In VR you sit there at real size and turn the wheel with your own hands
- New: Send Royale from a car: shoot, and the window drops and your Sendling leans out with the gun, one mitten still on the wheel, ahead, behind, or over the roof for the far side; let go and you're back in your seat. Everyone sees you out there, and can hit you there. In VR, hold your own hand and head out of the window
- New: Loading screens that show where you're going: a real clip of the very game or world you're entering, a tee shot before golf, a wave before surfing, the big fall before Send Royale, playing from the first second, on a phone too, without making anything load slower. In a VR headset it's all around you, with depth: look anywhere while you wait
- New: Guns by hand in VR, in Send Royale and the Arenas: your second hand steadies a long gun, you pull the old magazine out and push a new one in off your belt, a slide pulled back readies an emptied gun, and a hard swing hits whoever's right in front of you. The buttons still do it all
- New: Ride with your body in VR: lean to carve, crouch to go faster and spring up to jump, on skis, snowboards, skateboards and surfboards, in the world and in Send Skiing, Send Surfing and the skate park. Sweep your poles back to push, swing your arms to skate and to paddle, lean out over your skis off the big hill, turn a snowmobile's bars with both hands, slide a curling stone and rub the ice in front of it, and shoot the biathlon with the rifle in your hands. Settings → VR view → Ride with your body turns it off
- New: Fight with your own arms in VR, in the fight stance and the Send Colosseum: a blow lands where your sword, hammer or fist really goes, and a hard one hits harder. Down from over your head is the heavy one, a weapon or a shield held up before you is your guard (just before a blow: a parry), duck or step aside and the blow misses, and a flick of a wand casts. The trigger, the grips and the buttons still do it all
- Contract functions in all: 1,671 → 1,672

**2026-12-15**

- New module: Born at zero (`sendlingZeroStart`), 1 facet, 1 function
- New module: Season XP from play (`seasonServerCredit`), 1 facet, 4 functions
- Contract functions in all: 1,666 → 1,671

**2026-12-13**

- New module: Element sets (`sendlingElementSets`), 1 facet, 5 functions
- Ledger and admin: 26 → 28 functions
- AirDrop Parties: 21 → 24 functions
- Prize Draw: 20 → 23 functions
- Sports Stakes: 14 → 15 functions
- New place: The Trading Desk in Send Town
- Place removed: Rocket Run Launchpad
- Season Hall: 35 → 36 functions
- Contract functions in all: 1,645 → 1,666

**2026-12-06**

- New module: Shoes (`shoeSlot`), 3 facets, 5 functions
- New module: Emotes (`emotes`), 3 facets, 10 functions
- New module: Sendling stats (`sendlingStats`), 2 facets, 8 functions
- New module: Frenship from play (`sendlingPlay`), 1 facet, 4 functions
- New module: Elemental Sendlings (`sendlingElements`), 1 facet, 4 functions
- 61 new characters to talk to: Hazel Thorn, Old Lichen, Ivo Fernwhistle, Marigold Eddy, Pell, Dilly Sower, Barnaby Hale, Greta Strike, Pim Chisel, Rhoswen, Bodo Span, Kestrel, Agnes Mend, Tamar Kindle, Corwin Bell, Sabra, Faro, Nell Truewater, Quill, Tally, Wendell Wax, Hilde Hearth, Ossian Fold, Wren Still, Murk, Skipper Maren, Coral Finch, Lumen, Sable, Scout Poppy, Scout Tansy, Scout Wade, Scout Marlin, Scout Slate, Scout Granite, Scout Rook, Scout Sorrel, Scout Haskell, Scout Jory, Scout Tess, Scout Aldo, Scout Yara, Scout Bastian, Scout Linnet, Scout Fennick, Scout Lotte, Scout Brisk, Scout Ingrid, Scout Kai, Scout Vesper, Scout Orrin, Rowan the Pedlar, Mags the Courier, Tobias Tinker, Sister Calla, Surveyor Dax, Bryn the Lamplighter, Post Keeper Odalie, Post Keeper Brann, Post Keeper Suli, Post Keeper Tamsin
- New: Shoes for your Sendling: a 👟 feet slot of its own and a new pair to claim at Season Hall every week (thirteen of our own designs, from Canvas Sneakers and Puddle Boots to Send Jet Boots), each shoe walking and running with its foot; and every body piece sits flush on your Sendling now, covering it underneath, between the legs
- New: Emotes are items: six slots on each Sendling, filled on the launch pad; your starter set is free
- New: Sendling auras after dark: a soft glow round every Sendling in its own colours, and round yours a light that lights up the ground, buildings, trees and players around you; it fades in at dusk and out at dawn, and shows wherever it's dark, underground, in the realm's halls and deep in the sea; press L (a gamepad's Back, or Settings → Graphics: Your aura) to switch yours off or on whenever you like, and everyone sees it off too
- New: Send Power from SendRH.com only: your verified SendRH.com account's number, kept up to date while you play, on the HUD, nameplates, your Send ID and the Send Power Tower; everything you earn in Sendy Universe is XP toward one level that never goes down
- Contract functions in all: 1,614 → 1,645

**2026-12-04**

- 38 new characters to talk to: Vault Keeper, Exchange Clerk, Council Herald, Tavern Keeper, Steward of Legends, The Sage, Shrine Keeper, Provisioner, Toolwright, Armourer, Curio Trader, Attack Guild, Defence Guild, Magic Guild, Vitality Guild, Hashing Guild, Farming Guild, Fishing Guild, Forging Guild, Trading Guild, Warding Guild, Validating Guild, Bridging Guild, Warden Holt, Warden Brook, Warden Fenn, Warden Cragg, Wick, Pip, Mossy, Old Bramble, Tilly Reed, Cobble, Caravan Master, The Ferryman, The Bog Trader, The Riftmonger, The Reefhand
- New place: Send Marketplace in The Frontier
- Place removed: Hero Exchange
- Place removed: Pawn Shop
- Place removed: Layaway Shop
- Place removed: Relic Exchange
- Place removed: NFT Bazaar
- Place removed: Auction House
- Place removed: Bazaar Offers

**2026-12-03**

- New: one 🛞 Vehicle wrap slot: the backdrops are vehicle wraps now (Launch Day, Snowy Night and Northern Lights, in their own patterns and colours), skinning whatever your Sendling rides; nobody lost a piece, and anything worn kept its place
- New module: One Vehicle wrap slot (`wrapSlot`), 1 facet, 1 function
- New module: Sports Stakes (`stakes`), 3 facets, 14 functions
- New module: Farm tools (`farmTools`), 1 facet, 6 functions
- Send DEX: 29 → 30 functions
- NFT pools: 34 → 35 functions
- New: eyes and face are apart: eyewear only in the eyes slot (Season Hall's shades, goggles and visors too), masks, moustaches and the rest only in the face slot, and Season Hall gives a face piece each week; putting a piece on never takes another slot's off: pieces that would cross are fitted round each other, and all of them show
- New: 🗺️ Map finds: twelve wearables, each found in one place only (a galleon wreck, the Send Spire's top, the Shredlands, the Sky Circuit's garage, the Holo Moon, the Christmas tree, a surf break, the Quadlands, the golf clubhouse, the Realm Gate, the Sendium and the ski lodge): follow the hints in the Menu and look for the beam of light
- New module: Eyes and face apart (`eyesSlot`), 1 facet, 1 function
- Contract functions in all: 1,590 → 1,614

**2026-12-01**

- New: The Send diamond: one ERC-2535 contract, every feature a facet
- New: One ERC-6909 ledger for SEND, ETH and every item
- New: The Kingdom: heroes, quests, monsters and gear
- New: Send Valley: the market, staking, farms and votes
- New: The Frontier's side features
- New: Send Town: SendRH.com's features on the diamond
- New: Two chains: Robinhood Chain Testnet with your own wallet, or the practice chain
- New: The About page: Sendy's Guide, the white paper and a guided tour
- New: 90-day seasons: season XP from everything you do, 13 weeks of items to win, crowns for the top 25
- New: One Send Power for everything: every building's real moves earn it, under a daily game budget
- New: Sendy Universe: a walkable 3D world in Sendy's toy style, with Send Town as the hub
- New: The Menu: every place, feature and contract function within three clicks, with search
- New: Every item trades at the Bazaar for SEND or ETH: lots of potions, treasures and season items, and season items are ledger items you can wear, send or sell
- New: Play together: every Send ID holder in the world live, with chat, emotes, colours and the season items they wear
- New: Talk to the meme characters: each has its own brain and memory, and learns from players
- New: Rocket flight: double-tap Space to fly, and Sendy floats gently down: no fall damage
- New: Sign up on one screen: pick your @handle and play as yourself
- New: One owner: @send, claimed with a one-time code from the game's computer
- New: Explore as a guest: walk the world with no account, sign up when you like
- New: Sign in with SendRH.com: one account on both, your sendrh.com @handle and Send ID in the game
- New: A real day in the 3D world: the sun rises and sets on your own clock, with dawn, dusk and a starry night
- New: Mountain ranges round the world: ridgelines, snow caps and haze in three layers
- New: Fly to space and the Send Moon: land on it, and collect the stars of space
- New: The sky race: one ring in the sky for everyone, first through wins XP; a board for today and all-time
- New: Rocket launch pads: 3… 2… 1… Send It! and a blast straight into space
- New: The sea between the islands: waves, swimming and diving, meme fish and sea life, and four sea folk to talk to
- New: AirDrop Parties: throw SEND into the sky as drops for everyone to catch, into an AirDrop wallet on the diamond that redeems to your own wallet at $10
- New: Quirks round the islands: Boing Shrooms, a HODL Button, a hat vending machine, a talking rock, disco floors, ziplines, a beach ball, a teleporting duck and more to poke
- New: Living meadows: flowers with real petals, seeds and leaves, and grass that parts round you as you walk, run or land, and lies over when a gust of wind sweeps across the islands
- New: Catch an AirDrop Party drop by walking over it, as you pick up a crystal shard
- New: A chat you can hide and scroll back: a 💬 pill counts what you missed, and the pill or T brings it back
- New: Sendy Universe on a phone: a stick, big buttons in the corner, tap-to-walk, and panels that slide up from the bottom
- New: Updates without a reset: new code, art and even new diamond modules reach sendy.gg in place, and every account, Send ID and save is kept
- New: The About Guide, the white paper and Sendy's tour now cover Sendy Universe, with three new videos: a flight to the Moon, a swim in the sea and an AirDrop Party
- New: The About page's videos and stills are back, re-made in a practice world with a made-up player: 19 videos with captions and the game's own music, and 11 stills
- New: Sendlings on Sendling Isle: your own character on the chain, with sixteen slots to dress from a wardrobe of 302 items (some fill two at once), a Pocket for the ERC-20s it carries, the Toy Workshop, Prize Draws, the Rarity Rally, Borrow a Buddy and Bazaar Offers, and a Slots bar that dresses it while you keep steering
- New: The Kingdom Realm: a 3D action realm through the Realm Gate (fields, the three-floor Monster Lair and its two giants, the Colosseum, farm plots, the sea), with your hero, gear and loot on the diamond
- New: The Sendlands: an open world round the Citadel, its only safe place (through the portal by the Realm Gate), with 13 skills from 1 to 99 that teach crypto by doing it, talent trees, quests, monsters and real stakes outside the walls, and every item earned by play, banked on the diamond and traded
- New: A calm zen garden score everywhere: slow, soft koto, shakuhachi, temple-bell and drone music composed live as you play, never the same twice, following the place, the time of day and the fight, over a drone that walks the seven chakra notes with optional binaural beats (Settings → Music, or 🎵 in the realm)
- New: Pictures and clips from anywhere: take a picture or record a clip of up to 30 seconds as you play (P, then 📸 or 🎥, or R in the 3D world; the 📸 button on the map), then download it, or post it to your SendRH.com Send Wall once your account is connected there and you ticked posting
- New: The Send Sky Circuit: a neon race track on pylons all the way round the world, ten original Send supercars with real driving physics, their own engine notes and rocket nitro, a fastest-lap board the server times, and races of up to eight; every vehicle in the world glows with neon at night
- New: The Send Sky Circuit's Pit Stop: step onto the track and you're in the Send Driftline, a tuned JDM-style drift coupé; then build any of eleven fully kitted cars your way (paint and finish, wheels, widebody kits, wings, canards, scoops, exhaust flames, underglow, tints, liveries and race numbers) on a live turntable, and everyone sees your build
- New: 3D sound: every sound in the world comes from where it is, left, right, ahead or behind, near or far, as your camera faces: other players' footsteps, emotes and rides, monsters and fights, the surf, the stadium crowds, the portals and golf shots (Settings → Sound: 3D sound)
- New: Send Sky Circuit races with items: drive up to the start line and press E for a grid box, everyone hits Go, 3, 2, 1, Send It! and three laps, first home wins; boost pads on the straights and Send crates that give you a Send Rocket, Neon Slick, Shock Pulse, Nitro Can or Bubble Shield to use on the cars around you
- New module: Sendling Day Care (`dayCare`), 3 facets, 10 functions
- New place: Sendling Day Care in Sendling Isle
- New: one wardrobe for everything you wear (👕 Wardrobe in the Menu, or My Sendling): every slot in one place, press one to see what fits, your colours with a colour wheel or a hex code; a 🛞 Vehicle wrap slot whose wrap every vehicle you ride wears; the 🎄 Sendmas Wrap, for opening all 25 presents of Sendy's Present Hunt, on any days until it ends on Dec 25; every wearable is an ERC-1155 token; less pink, more green, black and white
- New module: Wearables (ERC-1155) and gifts (`wearables`), 4 facets, 12 functions
- Contract functions in all: 1,568 → 1,590

**2026-12-01**

- The platform as first recorded: 68 modules, 1,568 contract functions, 81 places in 6 regions

**2026-12-01**

- New: 3D sound: every sound in the world comes from where it is, left, right, ahead or behind, near or far, as your camera faces: other players' footsteps, emotes and rides, monsters and fights, the surf, the stadium crowds, the portals and golf shots (Settings → Sound: 3D sound)

**2026-11-30**

- New module: The Sendlands (`citadel`), 3 facets, 33 functions
- New: The Sendlands: an open world round the Citadel, its only safe place (through the portal by the Realm Gate), with 13 skills from 1 to 99 that teach crypto by doing it, talent trees, quests, monsters and real stakes outside the walls, and every item earned by play, banked on the diamond and traded
- New: The Send Sky Circuit: a neon race track on pylons all the way round the world, ten original Send supercars with real driving physics, their own engine notes and rocket nitro, a fastest-lap board the server times, and races of up to eight; every vehicle in the world glows with neon at night
- New: The Send Sky Circuit's Pit Stop: step onto the track and you're in the Send Driftline, a tuned JDM-style drift coupé; then build any of eleven fully kitted cars your way (paint and finish, wheels, widebody kits, wings, canards, scoops, exhaust flames, underglow, tints, liveries and race numbers) on a live turntable, and everyone sees your build
- New module: Sunken Treasure (`sunken`), 3 facets, 4 functions
- Contract functions in all: 1,531 → 1,568

**2026-11-29**

- New module: Sendy's Present Hunt (`presents`), 3 facets, 5 functions
- Season Hall: 33 → 35 functions
- Contract functions in all: 1,524 → 1,531

**2026-11-25**

- New module: The Kingdom Realm (`realm`), 3 facets, 34 functions
- New place: The Realm Gate in The Kingdom
- New: The Kingdom Realm: a 3D action realm through the Realm Gate (fields, the three-floor Monster Lair and its two giants, the Colosseum, farm plots, the sea), with your hero, gear and loot on the diamond
- The Kingdom Realm: 34 → 36 functions
- New: Pictures and clips from anywhere: take a picture or record a clip of up to 30 seconds as you play (P, then 📸 or 🎥, or R in the 3D world; the 📸 button on the map), then download it, or post it to your SendRH.com Send Wall once your account is connected there and you ticked posting
- Contract functions in all: 1,488 → 1,524
<!-- sendy:updates:end -->

## At a glance

<!-- sendy:facts:start -->
|  |  |
| --- | --- |
| Modules in the diamond | 82 in 8 groups |
| Facets / functions | 202 / 1,672 |
| Places in the world | 76 across 6 regions |
| Talking characters (NPCs) | 121 |
| Season items | 112 |
| Tests (last recorded run) | 2,695 contract tests on each of 1 build profiles, 1,075 server tests (2026-12-03) |

_Facts as of 2027-01-01, from `game/public/meta/about-facts.json` (`node game/tools/about-sync.mjs`)._
<!-- sendy:facts:end -->

## The white paper

The white paper is also in the game (About → White paper). This copy is generated from the same text
(`game/public/js/engine/about-content.js`) by `node game/tools/readme-sync.mjs`.

<!-- sendy:whitepaper:start -->
### Send: A modular ERC-2535 diamond for $SEND on Robinhood Chain

_Version 1.3 · December 2026 · built for Robinhood Chain Testnet, not deployed on mainnet_

**Abstract.** Send is a single ERC-2535 diamond that hosts a world of on-chain modules behind one address and one ERC-6909 ledger: a role-playing kingdom, a decentralised-finance suite, a set of side features, SendRH, a social layer rebuilt from the SendRH.com website, 90-day seasons whose items are tradable ledger items, and AirDrop Parties, which drop SEND into a shared 3D world for players to catch. The diamond holds and moves only $SEND and ETH; every module keeps namespaced storage and can be added, upgraded, paused or removed without moving user funds. This paper describes the architecture, the currency and ledger model, the modules, the SendRH layer and its off-chain operator, XP as what the whole world pays toward one level, seasons, AirDrop Parties, the security model, the deployment of the whole world to Robinhood Chain Testnet, the considerations for Robinhood Chain, and the client used to exercise the system end to end: Sendy Universe, a multiplayer 3D world whose every building opens onto the diamond's functions.

#### 1. Introduction

Smart-contract systems usually grow by deploying more contracts: each new feature brings a new address, a new approval and a new integration. Send takes the opposite approach. It is one contract, a diamond, whose functions are provided by small facet contracts that it delegates to. New features arrive as facets cut into the same diamond, under the same owner and the same ledger.

The system is built for Robinhood Chain and its $SEND token. It is designed to be exercised before it is deployed to mainnet: the complete world is deployed by one script to Robinhood Chain Testnet, where players use their own wallets, and the same world runs on a private practice chain inside the client, where every function can be called and every rule observed without waiting on real time.

#### 2. Architecture

##### The diamond

The diamond keeps a selector table that maps each function selector to a facet address. Its fallback delegatecalls the facet that serves the incoming selector, so facet code runs on the diamond's storage. Facets are added, replaced and removed with `diamondCut`, which may run an initialiser in the same transaction; a cut whose initialiser reverts is undone as a whole. The loupe functions and ERC-165 `supportsInterface` describe the diamond to clients.

Ownership follows ERC-173 with a two-step transfer: `transferOwnership` nominates and `acceptOwnership` completes. A variant compiles core functions into the diamond itself so they can never be cut out, and a diamond can be sealed by renouncing ownership. The client lets each player deploy a separate pocket diamond from the world's core facets to exercise cuts and ownership, since the world's own cuts are reserved to its owner.

##### Modules

Every feature is a module: a set of facets and an initialiser, cut in by one `diamondCut`. The module registry (`lib/world.json`) lists every module in cut order. Each module's external functions carry a prefix naming their module (SendRH's modules share `rh`), so no two modules can claim a selector; a test checks the merged ABI for clashes and every facet against the EIP-170 size limit.

Each module keeps its own storage in an ERC-7201 namespace (`send.<group>.<module>`), its own pause key, its own reentrancy lock and its own escrow account in the ledger. Modules call each other only through external self-calls on the diamond (for example voting power, AMM quotes and SendRH's points), so a module's state is only ever written by its own code.

*Table 1. The system at a glance*

| Group | Modules | Facets | Functions |
| --- | --- | --- | --- |
| Core (cut, loupe, ownership) | – | 3 | 17 |
| Send | 1 | 2 | 28 |
| Kingdoms | 13 | 19 | 222 |
| Send Farms | 20 | 45 | 433 |
| Send Frontier | 17 | 40 | 313 |
| SendRH | 6 | 27 | 253 |
| Send Seasons | 2 | 4 | 40 |
| Sendy's Universe | 3 | 9 | 72 |
| Sendlings | 20 | 53 | 294 |
| **Total** | 82 | 202 | 1,672 |

#### 3. The ledger and the currency model

All value inside the diamond lives in one ERC-6909 multi-token ledger. Two ids are currencies: ETH (id 1) and SEND (id 2). Every other id is an item whose kind is stored in the top byte: LP shares, staking positions, heroes, consumable items, gear, drop NFTs, treasures and season items. Each module holds its custody in a keyless escrow account derived from the module key, and tests check that every escrow balance equals the module's own books.

- $SEND is the only token the diamond accepts; ETH is the native coin.
- The diamond never mints SEND: every reward is paid from SEND that someone paid in.
- Only the ledger's deposit and withdrawal functions move value across the diamond's boundary.
- $SEND charges its own transfer fee; deposits credit the amount that actually arrived, and preview functions report the fee in advance.
- SendRH's points (the game's XP) are not ledger items: they are kept in the module's own storage and cannot be transferred. SendRH reads other tokens' balances to check holdings, but never holds or moves them.

##### Calibration

Every SEND amount (minimums, thresholds, quorums, emission rates, fees) is sized for $SEND: a supply of 10,000,000,000 and about 13.2 million SEND per ETH (October 2026). Amounts that mirror an ETH figure are value-equivalent at 10,000,000 SEND per ETH. Each value is a named constant in its module. On the testnet, where ETH comes from a faucet, the client plays in units of 0.001 ETH, and prices that the contracts hold in ETH are set to a thousandth by the deployment's seeds.

#### 4. The modules

##### The Kingdom

A role-playing economy: heroes with stats and levels, training, quests, monsters, an arena with commit-then-settle fights, treasures, gear, a shop, crafting, drops and a hero exchange. Rewards are paid from the Kingdom's pot, which only holds SEND that was paid in, with daily caps per hero.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Heroes** (`hero`) | Mint a warrior, assassin or mage for 0.016 ETH, level it up with the xp it earns and give it a name of its own; the owner also funds the Kingdom's SEND reward pot here. | 2 | 22 |
| **Hero drops** (`heroDrop`) | Claim one hero from an allowlisted drop, or a paladin from a Scroll drop, if your account is on the list. | 1 | 9 |
| **Training** (`train`) | Rest a hero to win back health or train its mana, from ten seconds to five minutes a session. | 1 | 8 |
| **Quests** (`quest`) | Send a hero on gold quests for SEND from the reward pot, or on gem quests for a Gem treasure, paid for in health and time. | 1 | 17 |
| **Monsters** (`monster`) | Fight basic, magic and treasure monsters for xp, SEND from the reward pot and treasures, and stake SEND for extra magic xp. | 2 | 24 |
| **Arena** (`arena`) | Wager SEND against other heroes in basic arenas and on the hill, and claim a daily SEND reward from the pot. | 1 | 24 |
| **Treasures** (`treasure`) | Rare treasures such as Kyber Shards, Gravity Orbs and Dragon Scales that heroes win, crafters spend, and players trade up, three Kyber Shards for one Gravity Orb. | 1 | 14 |
| **Armoury** (`equip`) | Put helmets, armour, swords, shoes and amulets on your hero in seven slots to raise its stats, and take them off again whenever the hero is idle. | 2 | 20 |
| **Shop** (`shop`) | Spend SEND on gear and potions, which pays into the Kingdom reward pot, and drink a potion to heal your hero or restore its mana. | 1 | 12 |
| **Crafting** (`craft`) | Upgrade gear with SEND, your hero's mana or treasures, and brew greater potions, from a recipe book of basic, mana and advanced recipes. | 2 | 10 |
| **Treasure drops** (`treasureDrop`) | Claim the treasure airdrops you are listed for, once each. | 1 | 14 |
| **Exchange** (`exchange`) | Sell heroes, with whatever gear they wear, for SEND or ETH, or buy one listed by another player; 1% of each sale goes to the treasury. | 1 | 12 |
| **The Kingdom Realm** (`realm`) | The Kingdom's 3D action realm on the diamond: every Send ID makes one Realm hero (knight, mage, ranger or rogue, its look and name) and dresses it in seven slots; commons are free for every hero, every other piece of the 65-item catalogue is a ledger item bought for SEND (to the treasury) or crafted from monster drops and a SEND fee, within its supply. Walking, fighting, coins, bags and crops are the game server's; the materials a player earns there reach the chain only through the operator, at most each material's daily cap per Send ID. Six farm plots are leased for seven days at a time, renewed in the last two. | 3 | 36 |

##### Send Farms

A decentralised-finance suite: a singleton SEND/ETH constant-product pool with a time-weighted price oracle; a fee router feeding referrals, revenue for stakers and protocol-owned liquidity; vote-escrowed staking (veSEND) with lock-length boosts; LP farms, gauge voting, bribes, milestone grants and bounties; NFT drops, premium access, a SEND sale curve, lock ladders, NFT pools, NFT loans and on-chain token cards.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Send DEX** (`amm`) | Trade SEND for ETH and back on the SEND/ETH pool, or add liquidity for LP shares that earn 0.25% of every trade (0.05% goes to the treasury). | 3 | 30 |
| **Price oracle** (`twap`) | Keepers pay a tiny fee to record the SEND/ETH price every 15 minutes, giving everyone a time-weighted average price that one big trade cannot fake. | 1 | 14 |
| **Referrals** (`referral`) | Name the friend who brought you; while they hold 1,000 veSEND they earn 20% of the swap fees you pay, claimable after a week. | 1 | 16 |
| **Staker revenue** (`revenue`) | Swap fees pile up as ETH and are cut into epochs every 4 hours; veSEND stakers claim their share of each epoch, even after they unstake. | 1 | 12 |
| **Protocol-owned liquidity** (`pol`) | Part of the fees can buy SEND and lock it into the SEND/ETH pool as liquidity the protocol owns, at most 10 ETH an hour and 50 ETH a day. | 2 | 10 |
| **Fee router** (`feeRouter`) | The app's swap button: trades through the DEX for a 0.5% fee that pays your referrer and then the stakers, protocol liquidity and treasury. | 2 | 15 |
| **veSEND staking** (`staking`) | Lock SEND for 7 days to 4 years in a position you can hold or sell: it earns SEND from the reward pot and votes as veSEND, boosted 0.4x to 4.0x by lock length and +0.5x with a hero deposited. | 4 | 36 |
| **LP farms** (`farm`) | Stake SEND/ETH LP shares in a farm to earn SEND, your LP boosted up to 4.5x by your veSEND locks; the farms split the stream by last week's gauge vote. | 3 | 27 |
| **Gauge voting** (`gauge`) | Every week veSEND holders vote, openly or by commit-reveal, on how the farms share next week's SEND emission. | 2 | 25 |
| **Vote bribes** (`bribe`) | Put SEND or ETH on a farm's gauge for an epoch, and the voters who reveal votes for that gauge share it. | 3 | 21 |
| **Community grants** (`grant`) | Fund a community pot of ETH and SEND, propose a grant paid in milestones for a 42,069 SEND fee, and let veSEND holders vote it through. | 3 | 27 |
| **Meme bounties** (`bounty`) | Post a bounty with an ETH or SEND reward, enter it with text or a link, and let veSEND holders vote the winner who gets paid. | 2 | 23 |
| **NFT launchpad** (`drop`) | Launch an NFT collection with an allowlist and a public sale priced in ETH or SEND, reveal its art, and withdraw the proceeds minus a 5% platform fee. | 3 | 32 |
| **Premium access** (`premium`) | Buy premium by the day in SEND or ETH with a pro-rata refund if you cancel, or get it free by locking the owner's chosen pass NFT. | 2 | 23 |
| **SEND sale curve** (`curve`) | Buy treasury SEND with ETH on a bonding curve (and sell it back) until 1.5 ETH is raised, when the ETH and the unsold SEND become burned liquidity in the SEND/ETH pool. | 2 | 22 |
| **Lighthouse ladders** (`ladder`) | Lock SEND for 7 days to 4 years to earn more SEND with up to 4x weight; leaving early costs a penalty that stays in the pot for everyone who keeps their word. | 2 | 26 |
| **NFT pools** (`nftPool`) | Sudoswap-style pools that buy and sell heroes, gear and drop NFTs for ETH along a linear or exponential price curve, run by the players who stock them. Staking positions are not poolable. | 3 | 35 |
| **NFT loans** (`nftLoan`) | Borrow ETH from another player against a hero, gear piece, stake position or drop NFT; repay principal plus interest before the deadline or the lender keeps the NFT. An offer on a Sendling names one and pins what the lender was shown (its outfit, its pocket, a Fuel floor). | 3 | 29 |
| **Token cards** (`uri`) | An on-chain picture and metadata card for everything in the ledger: SEND, heroes, treasures, gear, positions, LP shares and drops. | 2 | 4 |
| **Farm tools** (`farmTools`) | Three newer Send Farms moves: stretch a running ladder lock further out without leaving it (priced from today, never a lower weight), fund the staking pot so it pays out over four years, and restart a SEND/ETH pool nobody owns any more at your own price. | 1 | 6 |

##### Side features

Side features that extend the suite: vesting, airdrops, lock vaults, launch escrow, a sequencer status beacon, lending, pooled NFT lending, layaway, restaking, auto-compounding, streaming revenue, a position market, an NFT bazaar, a best-price router, Dutch auctions and a fee locker. They follow the same rules as every other module.

- Sequencer beacon: up to 16 attesters report whether Robinhood Chain's sequencer is up; after it recovers, a grace period (60 seconds to a day, an hour by default) must pass before lending resumes. It also answers in the standard five-field uptime-feed shape.
- Vesting: linear schedules with a cliff that nobody can revoke; anyone may trigger a release, which always pays the beneficiary.
- Airdrops: a merkle root over (diamond, account, amount) leaves; one claim per account before the deadline, after which the funder reclaims the rest. Pausing never blocks a claim.
- Lock vault: any fungible ledger asset, locked until a time that can only move later; withdrawals stay open while paused, and a lock changes hands in two steps.
- Launch escrow: a launch's funds held against promises checked on chain, released by tranches and approved milestones; a broken promise is flagged and given a three-day cure window; a cure counts only once the promise has been kept for a further full day, and a promise found broken at any look breaches, refunding backers by merkle split.
- Credit union: two pooled markets, ETH against SEND and SEND against ETH. Health is priced by the oracle's 30-minute average, new borrowing by the worse of that average and the spot price; liquidations repay half the debt (all of it below a health factor of 0.95), and bad debt falls on reserves before lenders.
- Pooled NFT lending: ETH depositors share loans against heroes and gear at floors the owner publishes; a seized NFT is sold from the vault, the vault repaid first.
- Layaway: seller-held installment plans in SEND or ETH, with a 20–80% down payment and three days' grace before a missed plan can be forfeited.
- Compounding shrine: staking positions whose rewards pour back into the lock on every harvest, with an optional ETH bonus stream.
- Harvest silo: an auto-compounding farm vault whose shares claim the LP plus the SEND and ETH waiting to be pooled; every deposit and withdrawal collects the farm's rewards first, so a late depositor cannot take yield earned before it arrived. Anyone may harvest when the oracle answers, and the swap must land within a band of its average price.
- Revenue stream: ETH spread over a period across staking positions by their weight. It counts each position, not each account, so a position that changes hands still counts once, and one opened in the same block earns nothing.
- Position market: staking positions sold for SEND or ETH with their votes; the seller keeps the rewards earned up to the sale.
- NFT bazaar: fixed-price listings of every item kind in the ledger (heroes, gear and drop NFTs alone; stackable items, treasures and season items as lots with an amount, bought whole), for SEND or ETH; the buyer's referrer receives the referral share of the fee.
- Route finder: splits a trade between the pool and the sale curve where their marginal prices meet, and fills whichever of three quoted plans pays most.
- Dutch auctions: prices fall in a straight line to a floor; a lot of several items clears at its lowest sale price, with rebates to earlier buyers.
- Fee locker: LP shares locked until a date or forever that keep collecting their fees, measured as growth of √k per share so the locked principal is never touched.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Pooled NFT lending vault** (`lendVault`) | Pool ETH for vault shares that lend against NFTs; a borrower who misses the deadline loses the NFT to the vault, which sells it for the depositors. | 3 | 30 |
| **Layaway** (`bnpl`) | Buy an NFT on layaway in SEND or ETH with a down payment and installments; miss one and the seller gets it back and keeps what was paid. | 2 | 21 |
| **Dutch auctions** (`auction`) | Put heroes, gear or drop NFTs up for SEND or ETH at a price that falls until someone buys; in a lot of several items every buyer ends up paying the lowest sale price. | 2 | 18 |
| **Fee locker** (`feeLocker`) | Lock SEND/ETH LP shares until a date or for good and keep collecting the trading fees they earn, split among up to five payees, while the locked liquidity stays put. | 2 | 17 |
| **Position market** (`positionMarket`) | Sell a locked veSEND position before its lock ends, or buy one, for SEND or ETH: the seller keeps the reward it earned up to the sale, the buyer gets its votes at once, and a 1% fee goes to the treasury. | 2 | 14 |
| **NFT bazaar** (`bazaar`) | List any item at a fixed price in SEND or ETH: a hero, gear piece or drop NFT alone, or a lot of stackable items, treasures or season items that a buyer takes whole; a 1% fee comes out of each sale, and the buyer's referrer earns the referral registry's share of it. | 2 | 18 |
| **Route finder** (`aggregator`) | Buy SEND with ETH, or sell it, through whichever pays more right now, the SEND/ETH pool or the sale curve, or split across both, for a 0.25% fee and never below your floor. | 2 | 7 |
| **Vesting orchard** (`vesting`) | Put SEND into a schedule for someone: nothing is payable before the cliff, then it vests steadily until the end, and the creator can never take it back. | 2 | 15 |
| **SEND airdrops** (`airdrop`) | Fund a SEND airdrop for a list of accounts; each claims its share once with a proof before the deadline, and the funder takes back what is left after it. | 2 | 14 |
| **Lock vault** (`lockVault`) | Lock SEND, ETH or LP shares until a date anyone can check; only the owner takes them out, and only once that date has passed. | 2 | 19 |
| **Restaking** (`restaking`) | Hand in a running veSEND position and the shrine harvests its SEND for you, compounding it back into the position or paying it out, while the position also shares an ETH bonus stream; take it back at any time. | 2 | 18 |
| **Harvest silo** (`harvest`) | Deposit SEND/ETH LP shares for silo shares; anyone can run the silo harvest, which turns its farm SEND back into LP (TWAP-checked, with a small reward for the caller) so every share redeems for more LP. | 3 | 24 |
| **Revenue stream** (`stream`) | ETH paid into the stream flows second by second to every synced staking position in proportion to its veSEND weight, and each position's holder claims what has flowed to it. | 2 | 16 |
| **Sequencer beacon** (`sequencer`) | Attesters post whether the chain's sequencer is up or down, and after an outage anything priced off the chain waits out a grace period before it trusts prices again. | 2 | 12 |
| **Launch escrow** (`rugEscrow`) | A launch team escrows its own ETH, SEND or LP shares behind promises the chain can check, collects it in tranches while they hold, and loses what is left to its backers if one breaks. | 2 | 23 |
| **Credit union** (`lending`) | Lend ETH or SEND for interest, or borrow one against the other at the oracle's average price; loans that fall below the line are liquidated with a bonus. | 4 | 22 |
| **Bazaar Offers** (`offers`) | Bids on the Bazaar items, held in escrow: an item offer on one hero, gear piece, drop NFT or Sendling (with an optional condition on its level, Shine, Friendship or gear), one live per Send ID and item, or a stack offer for units of an item, treasure or season item, filled in parts by any holder. Only the holder own balance accepts (never a listed, lent or rented item), paying the Bazaar fee and referral exactly as a Bazaar buy; anyone refunds an expired bid to its bidder. Plus part-buys of a Bazaar lot (the rest stays listed pro rata), several listings at once, and buying for another Send ID. | 4 | 25 |

##### SendRH

The features of the SendRH.com website, rebuilt as six modules: accounts, points (the game's XP), the wall and social graph, communities with squads and proposals, Send Calls, and the arcade. Section 5 describes them.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Accounts** (`rhAccounts`) | SendRH accounts: Send IDs in joining order, @handles, sign-up with a wallet or an email account the game server vouches for, up to five linked wallets, invite codes, the profile and Wall Style, the read-only strike ladder with its paid buy-out, and the relay that lets the game server act for an account. | 6 | 58 |
| **Send Power** (`rhPoints`) | SendRH's soulbound points, the one score every part of the world feeds: every action pays by the site's bases, daily caps and boost stack, every module of the game earns for your Send ID under its own day budget, one check-in a day (it opens at 00:00 UTC), decay for the days you stay away, levels and titles, the weekly Biggest Sender race with its prize boost, the all-time top twenty, the hunt for 100 hidden eggs, and SendRH.com's bridge for one Send Power on both. | 4 | 52 |
| **Wall and social graph** (`rhSocial`) | SendRH walls: posts on the Send Wall, community and squad walls and the support board kept as salted hashes (the game server holds the words), reactions, up/down votes, comments, deleting and moderator takedowns, follows, Conviction Plays with an on-chain price baseline, and a public watchlist, with the site's rate limits and Send Power awards. | 3 | 32 |
| **Send Arcade** (`rhArcade`) | Just Spin It as a free pure view: nothing is sent, stored or at stake. The module also holds Rocket Run, the daily flight on a sealed seed, retired on December 13, 2026: launches refuse, a flight already up could still land, and past flights and their points stay on record. | 2 | 29 |
| **Communities, Send Squads and proposals** (`rhCommunity`) | SendRH.com communities for one token each, live at ten verified holders and adding the 10x to Send Power; Send Squads with gates fixed for good and squad points; two-round community proposals. Holdings are read on-chain across an account's linked wallets. | 7 | 52 |
| **Send Calls** (`rhCalls`) | Send Calls and Sent It: a member goes on the record that a token will run through its Robinhood Chain WETH pair, others Send It, and the X ladder and the hold bonus are paid lazily from time-weighted prices anyone may observe, under the site's daily allowance, spam trap and rug penalty. | 5 | 30 |

##### Send Seasons

Season Hall runs 90-day seasons with season XP, weekly items minted as tradable ledger items, a top-25 board, crowns and a SEND pot. Section 7 describes it.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Season Hall** (`season`) | 90-day seasons that roll forever: every Send Power award also counts as season XP, challenges read any module's views and pay XP once a season, 13 weeks of items (head, face, back and trail, and a Sendling wardrobe piece for body, eyes, each hand, pet and backdrop) that rise in level as the season goes on, are claimed once per Send ID with enough XP and are minted as ledger items to wear, send or sell at the Bazaar, a live top-25 board, crowns for the top 25 by final rank, and a SEND pot the owner may fund for them to share. | 3 | 36 |
| **Season XP from play** (`seasonServerCredit`) | The game server's season XP: the scores it keeps, XP treats and drops, and workshop builds also count toward the season board from the day this ships, posted by the operator only (never relayed), each once, at most 6,000 a Send ID a UTC day (the owner may set it), house accounts held at 0. | 1 | 4 |

##### Sendlings

The player's character on the chain: a Sendling is a unique ledger item with rolled traits, a Shine Score, Frenship, XP and Fuel (SEND credited to the item and carried with it). Every Send ID claims one free Toy Box; further boxes, wardrobe items, saved-look room, workshop rushes and paid respecs are paid in SEND to the treasury. Worn items are escrowed and booked to the Sendling, so they move with it. Prize Tickets are earned, never sold. Every roll of value is committed first and settled from the hash of the block after the commit, never failed after 256 blocks and never worth letting lapse: a re-armed Toy Box gives one forced choice (its lowest Shine), a lapsed egg crack hatches only its own row's lowest tier and never gives its egg back (it waits for that tier's restock, then the game's keeper re-arms it from a fresh block), and only the operator or the owner re-arms a prize draw (so after a keeper outage the draw is rolled again); on the practice world the server settles every due roll before it mines any move. Whatever prices, pins or ranks a Sendling sees only what travels with it (never a borrowed wardrobe copy), and its pocket's tokens show by address wherever it is sold or rented. Bazaar Offers, a Frontier module, adds escrowed bids and part-buys on the Bazaar's items without changing the Bazaar's facets.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **Sendlings** (`sendling`) | The player's character on-chain: every Send ID claims one free Toy Box, and more are bought for SEND (all of it to the treasury). Open a box, let its seed settle from the next block, and adopt one of the ten Sendlings inside, staking the batch's Fuel minimum by its rarity: six traits and a tint pack, a Shine Score with what it wears, Frenship from play (a Prize Ticket every 7 days of play), XP and levels to 99 riding along on the season XP its player earns, Kingdoms heroes as jobs for a bonus, skill points and respecs, a unique name, and Fuel: SEND credited to the Sendling itself, which travels with it through any sale. A Send ID plays as one Sendling; a Send-off (once its pocket is empty) burns one, returns what it wore and all its Fuel, passes its XP on and yields a Sendy Spark. The Hatchery on Sendling Isle is its home. | 7 | 70 |
| **Borrow a Buddy** (`rental`) | Rent out the play of a Sendling, never its ownership: the holder lists it (it waits in the module escrow) for an upfront SEND price (0 allowed, paid straight to the lister), a period of up to 30 days, a split of the Fuel it earns during the rental between lister, renter and an optional partner, a payout Send ID and an optional reservation (one Send ID or a Send Squad). The renter restates the terms and plays it; any party claims the Fuel shares, earned only during the rental; the renter ends it any time, the lister after the period, anyone after the grace; extensions by mutual terms, auto-relist (never for a reserved listing), a per-Send-ID cap. | 3 | 23 |
| **The Wardrobe** (`wardrobe`) | The items a Sendling wears: 302 item types in six tiers (common to cosmic) and 166 outfit sets, copies minted as ledger items within each type's supply cap and sold for SEND to the treasury. A Sendling has sixteen slots (body, face, eyes, head, two hands, back, trail, pet, backdrop and six spare), each item type names the slots it fills as a mask (a two-handed toy fills both hands), and Season Hall's items fit its head, face, back and trail too. Its holder dresses it at the Fitting Room: the piece fills every slot of its mask (a taken slot refuses: take it off first), goes onto the Sendling in the wardrobe's escrow and travels with it when it changes hands. The Loom is the owner's desk for the catalogue. Worn pieces and complete sets add modifiers and Shine; a set's first completion on a Sendling pays Send Power and a Prize Ticket; saved looks belong to the Sendling; and copies lent to another Send ID may be worn on its Sendlings until the loan expires. | 5 | 53 |
| **Sendy's Present Hunt** (`presents`) | A present a day hidden somewhere in the 3D world for a set run of days (the first: December 1 to 25, 2026; the second, the New Year Hunt: January 1 to 14, 2027, there to find all January, with a prize for all 14). The game server sees a player walk up to one and, as the operator, opens it for their Send ID: one copy of a wardrobe piece from the hunt's pool (the server's pick, within each piece's supply), minted to the Send ID's first linked wallet, else its vault. Each Send ID opens each day's present once, and a day's present stays to be found until the hunt ends. The owner sets each hunt's start, length and pool; nothing here takes or moves SEND. | 3 | 6 |
| **Sunken Treasure** (`sunken`) | Treasure chests on the floor of the deep sea in the 3D world. The game server sees a player swim down to one and, as the operator, opens it for their Send ID: one copy of a water, ocean, pirate or gold wardrobe piece from the treasure's pool (the server's pick, within each piece's supply), minted to the Send ID's first linked wallet, else its vault. Each Send ID opens each chest once; every chest stays for everyone else. The owner sets how many chests there are and the pool; nothing here takes or moves SEND. | 3 | 4 |
| **Wearables (ERC-1155) and gifts** (`wearables`) | Every wearable (wardrobe copies, Season Hall items) is an ERC-1155 token over the ledger's own balances; ERC-1155 approvals move wearables only, never SEND. Gifts: the operator gives each Send ID a gift's piece once; the Sendmas Wrap (a Christmas vehicle wrap) only to Send IDs that opened all 25 presents of the 2026 hunt. | 4 | 12 |
| **Toy Workshop** (`workshop`) | Recycle a wardrobe copy into Toy Pellets, a Blueprint of it, a Spring Core for its slot and tier and Capsule Egg progress; build a copy from those materials over time (shorter as a Send ID's Tinkering skill grows, 30 levels), claim it from the workshop's stock or freshly minted within the type's cap (or get every material back), and rush a build with SEND to the treasury. Capsule Eggs crack by commit, then settle from a block hash nobody knew: a tier table rolls the prize tier (sold-out tiers roll down), a separate hash picks the item, a roll with nothing at or below it the wardrobe can mint pays its tier's recycle Pellets (a prize whose cap was raised is restocked first and the same roll picks again; the egg never comes back to roll again, only a wardrobe that can't mint hands it back), and a crack left past 256 blocks hatches only its own row's lowest tier, waiting for a restock while that tier has none. The owner's dials are bounded together so recycling and rebuilding a copy never pays in eggs. | 4 | 28 |
| **Prize Draw** (`prizeDraw`) | The owner puts prizes (any ledger items) into a draw with an entry window and a claim deadline. Prize Tickets are only ever earned by playing (other modules pay them through a diamond-only hook, capped per call and per Send ID per day) or granted by the owner within a daily budget; never sold, never traded. Send IDs enter tickets in the window, a commit and a settle fix the seed from a block hash nobody knew, every prize unit goes to the ticket its hash picks, and winners claim to a linked wallet. What nobody won or claimed goes back to the owner. | 3 | 23 |
| **Rarity Rally** (`rally`) | Each season of Season Hall's calendar, a Sendling's player submits its Shine, Friendship and XP to three top-25 boards that keep each Sendling's best (a Sendling that changed hands within a day waits; its Shine place goes when what it keeps changes, so one outfit holds one place at a time, and a sent-off Sendling's places go at once). The owner funds a season's SEND pot before it ends; after the end each board's top places claim their share (Shine half, Friendship and XP a quarter each, by Season Hall's rank table) as Fuel credited into the Sendling. Whatever is unclaimed 60 days after the end goes to the treasury. | 3 | 16 |
| **The Pocket** (`sendlingPocket`) | A Sendling carries ERC-20s in its own pocket: its holder approves the pocket contract and deposits any ERC-20 (a fee-on-transfer token credits what actually arrived), and withdraws to the wallet holding the Sendling. The tokens sit in one SendlingPocket contract the module deploys, never in the diamond, so the ledger still holds only SEND and ETH; the books are per Sendling, so a pocket goes with its Sendling through any sale or transfer, and nobody can reach it while the Sendling is listed, rented out or in another escrow. Both moves are the holding wallet's own (never relayed); withdrawals stay open while paused; a Send-off waits until the pocket is empty. | 1 | 10 |
| **Sendling Day Care** (`dayCare`) | A Sendling's holder pays SEND to check it in at the Day Care on Sendling Isle (12 hours to 30 days, a longer stay costing more); while it stays, the game server's keeper looks in every 12 hours, so its Frenship doesn't fall. Care gives no XP, Frenship or Send Power. The SEND goes to the treasury; an owner-set refundable share (none by default) is held for an early check-out. Checking in and out are the holder's wallet's own calls; checking out stays open while paused. | 3 | 10 |
| **One Vehicle wrap slot** (`wrapSlot`) | The wardrobe's backdrop slot (9) is the Vehicle wrap slot: every backdrop is a vehicle wrap, worn or not, same ledger id. Once, as it is cut in, the wraps that filled spare slot 10 move to slot 9 with their worn copies and saved looks (a copy whose slot 9 is taken goes back to its holder). | 1 | 1 |
| **Eyes and face apart** (`eyesSlot`) | Season Hall's face items are eyewear, worn in a Sendling's eyes slot (never its face slot, which is for face pieces: masks, beards, paint, mouth pieces). Once, as it is cut in, any Season item worn or saved in a face slot moves to the eyes slot (a copy whose eyes slot is taken goes back to its holder). | 1 | 1 |
| **Shoes** (`shoeSlot`) | A Sendling's feet get their own wardrobe slot (10, a spare one): shoes are wardrobe types whose mask is that slot alone, worn like any wardrobe copy. Season Hall hands out a pair a week, as it does its other wardrobe pieces: the owner names each week's shoes, and a Send ID claims them once (item idx 10) on Season Hall's terms (the week open, enough season XP, claims close 14 days after the season), one copy minted where Season Hall's items land. Season Hall itself is unchanged. | 3 | 5 |
| **Emotes** (`emotes`) | Emotes as items (ERC-1155): six emote slots on every Sendling, filled from what its holder holds; nothing moves. The starter set is free; the server gives earned ones. | 3 | 10 |
| **Sendling stats** (`sendlingStats`) | Thirteen skills wearables raise; a start level 1–10 sets base Shine. | 2 | 8 |
| **Frenship from play** (`sendlingPlay`) | Frenship: +1 a day of play, −1 a day after a week without. | 1 | 4 |
| **Elemental Sendlings** (`sendlingElements`) | An element from its box; its gear grows a tier every 10 levels by the branch its holder picks. | 1 | 4 |
| **Element sets** (`sendlingElementSets`) | Each Sendling's holder gets its element's eleven wearables, one a slot, to put on if they like. | 1 | 5 |
| **Born at zero** (`sendlingZeroStart`) | New Sendlings start at level 1 with 0 XP; ones never played with went back to it. | 1 | 1 |

##### Sendy Universe

AirDrop Parties drop SEND into the 3D world: a host's SEND splits into equal drops, and each drop a player catches is credited to their Send ID's balance in the module, redeemable once it is worth a floor. Section 8 describes it.

| Module | What it does | Facets | Functions |
| --- | --- | --- | --- |
| **AirDrop Parties** (`party`) | Start an AirDrop Party: put SEND in, and it splits into equal drops that fall slowly from the sky over Sendy Universe for everyone to catch. Each drop a player reaches is credited to their Send ID's in-game wallet on the diamond (no key holds it); once the wallet is worth the owner's floor (about $10, in WETH at the SEND/WETH pool's time-averaged price) it redeems to the player's own wallet. Starting costs a 1% fee on top (the owner's rate, 5% at most), paid to the treasury. One party per host at a time, a per-player cap, and whatever nobody caught goes back to the host. | 3 | 24 |
| **The Sendlands** (`citadel`) | The open world around the Citadel on the diamond: a 262-type catalogue of materials, tools, gear, supplies, relics and keys, each a ledger item earned only through Proof of Play. The game server checks every gather, kill and craft; as the operator it banks a player's pack, at most each type's daily cap per Send ID past the re-bank allowance the player's own deposits earned, records skill XP within a daily cap per skill (13 skills, levels to 99 on the catalogue's table) and quests done. A Send ID takes items back into its pack, withdraws its vault to its own wallets and barters at NPC shops for equal world value in Sparks (no change), gated by its on-chain levels. Bound items never leave its vault; nothing here takes or moves SEND. | 3 | 33 |
| **Sports Stakes** (`stakes`) | A Send Sports party plays for something: its host picks bragging rights (no stake), SEND or ETH and an amount, and each player locks the same stake in from their own wallet before Ready counts. The game server, which runs the match, opens the pot, starts it with the match and posts who won: the winner takes the pot, a tie splits it, a team splits its share. Everything sits in the module's keyless escrow on the ledger, never in a wallet anyone holds; a player who leaves before the match, a pot called off and one whose time ran out (anyone may refund it) are paid back to the wallet they came from. 18+ Send IDs only, capped by the owner. Practice chains only: on Robinhood Chain or any other chain no pot opens (real-money stakes need the owner's OK after a legal check). | 3 | 15 |

#### 5. SendRH: the social layer

SendRH ports the rules of a live social website to the diamond. The website's code is the specification: where a chain can hold a rule, the module applies it as the site does, and each module's notes (`contracts/sendrh/*.md`) record every adaptation and its reason. Three design decisions shape the layer:

- Words off-chain, proof on-chain. A post, comment, call note, bio or proposal is stored as a salted hash, `keccak256(salt ‖ text)`, with its declared byte length, author, time, kind and parent. The words are held by an off-chain content store that checks each text against its hash and the site's length limits before serving it.
- Facts the chain cannot read stay on the website. Features that need USD prices, outside services, other chains, log history or snapshots of real-$SEND holders remain SendRH.com features. No price oracle is added.
- Accounts are wallets, or email accounts vouched for by an operator after an off-chain password and two-factor check.

##### Accounts and the actor model

Every SendRH action is taken by an account, identified by a Send ID assigned in joining order, never by a bare address. `LibRhAccounts.actor()` resolves the acting account: the account that the sending wallet is linked to, or the account named in a relayed call. An account links at most five wallets. A link needs both sides: the new wallet's EIP-712 consent (or its own acceptance of an offer within ten minutes) and the account's side, given by its founding wallet or a wallet linked at least a day earlier or, for an email account, by the operator. Handles, invite codes (stored only as the address of a key derived from the code), profiles as content hashes, and a moderation ladder of strikes, read-only restrictions and a paid buy-out with probation complete the module.

##### The relay

Social actions are relayed so that they cost the player no wallet prompt. An operator calls `rhRelay(account, call)`; the diamond accepts it only from an operator, only for selectors the owner has marked relayable, with no value attached and no nesting, and sets the acting account for that one self-call. No relayable function moves SEND or ETH: functions that do resolve the actor with `walletActor()`, which ignores the relay. Relayed gas is paid by the operator; the operator applies the site's per-action rate limits and a per-account budget of 400 relayed actions and 40 million gas per UTC day, and the modules enforce their own rate limits on-chain in fixed windows.

##### Content and privacy

Deleting a post leaves an on-chain tombstone and removes the words from the content store; a moderator's takedown is a final hidden flag with a reason code. Squad walls and community holders-only walls are private in their words only: the content store serves those words only to their author and to accounts the chain admits to that space, while the posts' metadata (author, time, space, hash, reactions) is public on-chain.

##### Points: the game's XP

Points are soulbound: separate storage, never an ERC-6909 id, never transferable. Every award passes through `LibRhPoints.award`, which applies the site's base per kind, a reference for deduplication, daily count caps per UTC day, the additive boost stack (`1 + Σ(boost − 1)` over a live community's 10× and the weekly prize), a per-event clamp of 73,762 and a social budget of 73,762 per day. Levels follow the site's `xpForLevel` table, precomputed with the site's own arithmetic for levels 2 to 381 and looked up by binary search, with no floating point on-chain. Decay for days away is applied lazily, replaying each missed UTC day exactly as the site's daily sweep would. A weekly Biggest Sender race, an all-time top twenty and a hunt for 100 hidden eggs, claimed by commit and reveal, complete the module. The owner can mark Send IDs as the house's (`rhSetHouse`: the game's own accounts, which nobody plays): they keep what they earn but hold no board place and win no prize, and the game's pages leave them out of their lists of players.

##### Communities, squads and proposals

A holding is read on-chain as the sum of `balanceOf` over an account's linked wallets (plus ledger SEND for $SEND), each read a static call with at most 60,000 gas. A read that fails makes the holding unreadable, never zero. Memberships are re-verified lazily: every view or action that depends on a slot re-reads it, and anyone may call `rhRecheck`. A community goes live at ten verified slots, which grants its verified members the 10× boost. Proposals run two fixed rounds with frozen electorates and quorums, are settled lazily by anyone, and execute nothing.

##### Send Calls

A call's price is read from the called token's Uniswap-v2-style pair with WETH, made by a factory the owner has named, through cumulative-price observations stored at least 15 minutes apart. A call's entry is the average from the call to the first observation at least 15 minutes later. An interval is credited at the lower of its own average and the trailing hour's average, and only when the hour's history exists, the interval is at most two hours long and its average is no more than three times the hour's. Reserves that changed in the observing second are not trusted, so flash liquidity changes nothing, and a price held for one second before an observation weighs 1/900 of its interval. Calls and Sent Its are settled lazily, one observation interval at a time, with lifetime budgets and pool-value floors in WETH.

##### The arcade

Just Spin It is a pure function: a spin reads what a random seed scores, and nothing is sent, stored or paid. The module also held Rocket Run, a daily flight on a sealed seed that earned an XP boost and never had anything at stake. The owner retired it on December 13, 2026: the module is paused, so launches refuse, while past flights and the points they earned stay on record.

##### What stays on SendRH.com

The token scanner and charts, the wallet tracker, market data, the Send API and data keys, bundler and block-0 analysis, the holder ledger, the holder boost, OG tiers, Diamond Hands, the $100 bought check, swap rewards and USD figures on calls all depend on facts the chain cannot read, and remain website features. Search, notifications, media, mutes, passwords and two-factor secrets are held by the game server.

#### 6. XP across the world

XP is what every part of the world pays, toward one level per Send ID (the game server sums every `RhPointsAwarded` amount, so decay never lowers the level; Send Power itself is the SendRH.com account's number, read from SendRH.com and never earned here). Each module's key player actions make a guarded self-call to the points module's diamond-only `rhAwardGame(wallet, kind, base, ref)`, which maps the wallet to its Send ID (the relayed account when the diamond itself acts inside `rhRelay`) and pays a `game.<module>.<action>` kind through `LibRhPoints.award`. A wallet without a Send ID, or an account under a read-only sanction, earns nothing. `rhAwardGame` refuses every caller but the diamond and can never be marked relayable.

##### The guard

Earning is a side effect and never a condition. `LibSendPower.earn` forwards exactly 3,000,000 gas, copies no return data and ignores the result, so a missing, paused or failing points module leaves the action standing at a bounded cost. It first requires that allowance to be left, and reverts the action if not, so a wallet's gas estimate, which searches for the least gas that does not revert, always includes the award and its season credit instead of settling where they silently fail. The allowance is a limit, not a charge: a swap that earns uses about 228,000 gas. A test sends a swap with exactly that least gas and finds the award and its season XP paid.

##### Calibration

Each game kind has a base and a daily count cap, registered by the points module's initialiser from one table (`LibSendPower.kinds()`), and the owner can lower, raise or switch off any of them. Bases run from 5 for a frequent, cheap action to 60 for winning a bounty; caps from 1 to 10 a day. All game kinds share one daily budget per account, 1,000 base points by default, measured before boosts, so the game's share of a day is the same for boosted and unboosted players. Game kinds sit outside the social budget and outside the weekly Biggest Sender race. Actions a player could loop at no cost earn once per object (a position, a listing, a quest run), once a day, only after a commitment lasts (a loan that ran a day), or not at all when one wallet sits on both sides. The whole table and its reasoning are in `contracts/sendrh/POINTS.md`.

##### SendRH.com

The bridge (off): the website and the diamond were planned to share one points record, with the diamond as the record. The diamond's side is built: the site's operator posts the site's own awards with `rhSiteAward`, only for kinds the owner opened to the site, up to each kind's largest base, under the same count caps and budgets as every award, within a per-account site budget, and once per site event, each with an event anyone can audit. The owner may import the site's existing balances once: opened with the hash of a published balance file and per-account and total caps, each account at most once, then closed for good. The site's side, which posts its awards, links its users to Send IDs by a shared wallet and reads its points from the chain, waits for the owner's go-ahead and a mainnet diamond (`contracts/sendrh/SENDPOWER-BRIDGE.md`).

#### 7. Seasons

The seasons module (Season Hall) runs 90-day seasons that roll forever from a genesis time set at installation; the owner may move the genesis only until the first season starts. A season has thirteen weeks: week w starts (w − 1) × 7 days after the season does, and week thirteen runs from day 85 to day 90.

Season XP is kept per account and season. `LibRhPoints.award` self-calls the diamond-only `seasonCredit(account, amount)` with the XP each award paid (ledger-only kinds pay none) whenever the module is cut in. The credit runs with a fixed gas allowance and a failed credit is skipped, so seasons can never make an award revert or cost an account XP.

Challenges add season XP. Each names a view selector on the diamond, an argument mode (the caller's wallet or Send ID, optionally with a fixed second argument, optionally reading through the result's offset for dynamic results), the result word to compare, a minimum, an XP reward and the week it opens. A claim calls the view by `staticcall`, so a selector that reverts, returns too little or tries to write reads as not met, and each challenge pays once per account per season. A standing set applies to every season without a list of its own, so any module of the world can count without changing its code.

Each week opens up to four items. An item's id is `season << 16 | week << 8 | idx`, its level `10·week + idx`, its rarity set by its week (common to legendary) and its slot by its index (head, face, back, trail). An item is claimed once its week has opened, until 14 days after the season ends, with season XP of at least `xpNeeded(week, idx) = dayXp × (first + perWeek·(w − 1) + perWeek²·(w − 1)² + perItem·idx) / 100`: a curve counted in days of daily play, which the owner re-tunes from any season that has not ended. Each account claims each item once (a record the module keeps for good), and each claim mints one ERC-6909 token of ledger kind 9 (`9 << 248 | itemId`): to the claiming wallet, to the account's first linked wallet when relayed, or to a keyless per-account vault when it has no wallet, from which only the account moves items to its own linked wallets. The tokens move with the ledger's own transfer and sell at the bazaar. An account wears one item per slot of any item it holds in a linked wallet or its vault (at most six balances read), and `seasonLoadouts` returns many loadouts in one call for clients, showing a slot empty once its account no longer holds the item. Tradable items reward farming season XP on several accounts; the per-account caps and game budget, week gating, one claim per account and the owner's re-tuning of the curve bound it, but nothing on-chain tells people apart.

A top-25 board per season is kept on every credit, ordered by season XP, then by who reached it first, then by the older Send ID. Only real players hold a place: the game's own accounts, which the owner marks on the chain, are passed over and the next player moves up. After a season ends its top 25 claim crowns by final rank (gold for first, silver for second and third, bronze to tenth, laurel to twenty-fifth) and, when the owner funded a pot from their ledger SEND, a share of it by a fixed table (20% for first down to 1.6% each for places 11 to 25) within 60 days; after that the owner may sweep what is left to the treasury. Claims of items, crowns and Send ID challenges, and equipping, are relayable; the pot's claim and wallet challenges are signed by the wallet itself.

#### 8. AirDrop Parties

The party module turns SEND into drops that fall over the 3D world. A wallet linked to an active Send ID calls `partyStart(total, drops, perPlayer, startsAt, duration, community)`, never relayed: the SEND moves from its ledger balance into the module's keyless escrow and splits into equal drops that fall from the start (now, or up to a day ahead) for the duration, at most `perPlayer` to one Send ID. A host runs one party at a time, and the founder of a live community may host in its name. Starting costs a fee on top (`partyStartFee`: 1% to begin with, 5% at most), taken once, to the treasury, never refunded. Canceling before the start, or closing once a 15-minute grace after the end has passed, returns what nobody caught to the funder. At most 64 parties are open, 32 of them waiting to start; when the list is full, one that began half an hour ago with no drop caught closes, its SEND back to its funder.

Catches are judged off-chain and credited on-chain. The game server lets the drops fall over spots where players recently walked, and gives a drop to the first Send ID whose speed-checked moves, or whose standing position (read four times a second), bring its body within 2.4 m of it; guests, the host and Send IDs past the cap never catch. It credits catches in batches with the operator-only `partyCollect(id, accounts, drops)`, which skips, with a reason, a drop already taken, a Send ID past its cap, the host, an unknown and a read-only account. Every credit is a public event the host can audit.

A catch moves no SEND: it adds to the catcher's AirDrop wallet, a balance per Send ID inside the module that no key can spend. `partyRedeem()`, from a wallet linked to that Send ID and never relayed, pays the whole wallet to that wallet as ledger SEND once it is worth the floor, 0.0037 WETH (about $10) by default. Its worth is read from the SEND/WETH pair through Send Calls' credited time-weighted price: the newest observation, at most three hours old, from a pool above the liquidity floor, so a one-second pump cannot lift a wallet past it. The server observes the pair every 15 minutes while a party is open or a wallet holds SEND. The owner sets the limits and the price pair and may cancel a party that has not started, but can never take a host's SEND or a player's wallet; a pause stops new parties and catches, while canceling, closing and redeeming stay open.

#### 9. Security model

- Owner powers are explicit, bounded by named caps in code, and take effect at once; there are no hidden roles. SendRH adds two roles the owner names and retires: operators and moderators (Section 10).
- Every module can be paused independently; pauses block new risk but leave exits open wherever possible.
- Every state-changing module entry point takes the module's reentrancy lock.
- Randomness that matters is never read from the chain's own state at the moment of use: arena fights and the Sendlings' rolls are committed first and settled from a later block's hash.
- Ledger invariants (escrow balance equals the module's books, no SEND created) are checked in tests across every module.

##### Testing

| Suite | Tests |
| --- | --- |
| Solidity (Hardhat, forge-std) | 2,513 |
| TypeScript (mocha) | 182 |
| Game server (node --test) | 1,075 |
| **Contracts, each build profile (1)** | **2,695** |

_Recorded from a real run on 2026-12-03._

The suites run against both the default and the optimised production build. A fork test exercises the world against the real $SEND token and router on a local Robinhood Chain fork.

#### 10. Deployment

One recipe, `lib/forge-world.ts`, builds a complete, playable world on either chain the client supports. Every step has a stable key, and a runner that has already completed a key returns its earlier result instead of sending again. The recipe, in order:

- A stand-in $SEND (`MockSendToken`) with the real token's supply and 1% transfer fee.
- The core diamond with its cut, loupe and ownership facets.
- Stand-ins for Robinhood Chain's WETH and a Uniswap-v2-style factory, which SendRH's calls and Conviction Plays price against. Mainnet uses the real ones.
- Every module of `lib/world.json`: its facets, its initialiser and one `diamondCut` each.
- The $SEND faucet (`SendFaucet`, 1,000,000 stand-in $SEND per address per day: a new player's start, then once a day), exempt from the token's fee.
- The example contracts that players' pocket diamonds cut in.
- Pocket money for the client's seven characters.
- Seeds (`lib/seeds/*.ts`): the starting state a player who is not the owner needs before a module can be played, such as an opened pool, listed collections, funded reward schedules, testnet-sized prices, SendRH's roles, three test meme coins with their pairs and faucets, and the 100 hidden eggs. Each seed reads the chain first and sends only what is missing.

##### The testnet runner

`scripts/deploy-testnet.ts` runs the recipe on Robinhood Chain Testnet from a key held in the Hardhat keystore. It prints a plan with the expected cost and sends nothing unless `EXECUTE=1` is set together with `CHAIN_ID` matching the connected chain, and it refuses mainnet's chain id outright, since mainnet must never receive a stand-in token or a faucet. Each transaction is journaled as soon as it is sent, so a run interrupted for any reason resumes where it stopped: a journaled transaction that landed is not sent again, and one that was dropped is sent again only if its nonce was not used by another. The resulting manifest (`game/testnet/world.json`) lists every address and seeded object, and the game server picks it up without a restart. On a local stand-in for the testnet, the whole world took 375 transactions and about 300 million gas.

The practice chain runs the same recipe inside the game server on a fresh save, through the server's journaled transactions, so both chains hold the same world.

##### Keys and roles on the testnet

| Role | Held by | Can |
| --- | --- | --- |
| Owner | The deployer's key (Hardhat keystore) | Cut the diamond, pause modules, set the treasury and the bounded settings, name and retire operators and moderators |
| Operator | The game server, a testnet-only key | Relay relayable social actions, vouch for email accounts and their wallet links, credit AirDrop Party catches, run settlement chores |
| Moderator | The owner, named by a seed | Strike and restrict accounts, take down posts, comments and board lines |
| Cast | Seven testnet-only wallets the game server signs for | Play the characters' side of each market from their own funds |
| Player | The player's own wallet | Every move that spends SEND, ETH or items, signed in the wallet |

##### The operator's trust model

- The operator can never move SEND or ETH: no relayable function does, and relayed calls carry no value.
- The chain does not ask the account to sign each relayed action, so the operator could take relayable social actions as any account. The game server relays only for an account's signed-in session; the owner can retire an operator, or unmark a selector, at any time.
- The operator vouches for email accounts and is the account's side when an email account links a wallet; the wallet's own signed consent is still required.
- For AirDrop Parties, the operator decides who caught a drop, as it saw the moves; it can credit only drops of a running party, within the host's per-player cap and never to the host, and each credit is a public event.
- In the seeded world the owner is not an operator, so the owner cannot commit seeds the game server could never reveal, or relay as any account.

#### 11. Robinhood Chain

Robinhood Chain is an Arbitrum Orbit layer 2 (chain 4663; testnet 46630). Several of its properties shape the design:

- `block.number` follows the parent chain (about 12 seconds per block), so durations are measured in timestamps, not blocks.
- `blockhash(n)` is the hash of the last L2 block of L1 block n; settle-later randomness uses it with a one-block delay.
- `block.prevrandao` is constant and is never used for randomness.
- There is no public mempool: transactions are ordered by the sequencer, which also sets block timestamps.
- Transactions are capped at 32 million gas; the heaviest module operation is measured well below it.
- The public RPC keeps a limited window of state, so clients read recent state and events.

Nothing is deployed on mainnet. The mainnet deployment script plans the full world against the real $SEND by default and only executes on an explicit flag; it has been rehearsed against a local fork. The testnet deployment is described in Section 10.

#### 12. The client: Sendy Universe

Sendy Universe is a browser client for the world on either chain. On Robinhood Chain Testnet the player connects their own wallet and signs every transaction; a transaction the chain would revert is detected with a gas estimate and never broadcast. On the practice chain the world runs on a private chain inside the game server, journaled and replayed deterministically so it survives restarts; on the shared practice world at sendy.gg every player gets an account with practice money, and the clock runs in real time. Every number shown is read from the chain, and refusals show the contract's own error.

Its front door is a 3D world in the browser (Three.js, vendored, with no build step): the Crystal Palace in a Flower of Life of eight districts. The same engine runs the Sendlands, the Colosseum and World Kit worlds, made by players with a verified SendRH account, each with its own quest loop judged by the server, while Send Sports, Send Golf and Send Racing run their matches, shots and laps on servers of their own. Each place is a landmark whose door opens its page over the world, where every function is a game action: Play for the game, Workbench for every option, Codex for a form per function. Quest loops whose steps are real calls, a Codex of mastered functions, daily quests and cosmetic progression run over it, and progress counts only actions the player sends. A coverage check confirms that every function of every module is reachable as an action, and a crawler checks that every place, sheet, Menu entry and action is at most three clicks from anywhere. Without WebGL2 the client opens a classic 2D map of the same places. SendRH's places relay social actions for a signed-in player and keep the words in the server's content store.

##### The shared world

A WebSocket server (`game/meta/`) resolves each connection's session to a Send ID and shares positions, chat and emotes in one shard per region, in instances of 60 players, plus one shard for everyone above 250 m. It clamps every move to speed and height limits, and what is earned in the world rests on the moves it kept: a sky race whose ring goes to the first Send ID whose kept segment crosses its disc, launch pads whose fast climb is allowed only after the server saw the player stand through the countdown, stars of space taken only near where the server last saw the player, and AirDrop catches (Section 8). A connection without a Send ID is a guest: it receives the world, sends nothing it keeps, cannot chat and is invisible to others. Positions, game XP, shards, stars, creatures and quirk finds are the game server's records, not the chain's, and chat is not kept, except a reported player's last ten lines, for 30 days, for the moderators.

The rest is drawn by the client: a sun on the player's own clock at a place guessed from the time zone, the player's own weather (looked up by the server for a ~22 km cell, from Cloudflare's coarse visitor location, the time zone's main city, or the device's location only if the player opts in, through MET Norway's keyless Locationforecast; nothing stored), a sea with swimming and sea life, mountain ranges, meadows whose grass parts round every walker, rocket flight up to space and a moon, and quirky toys whose shared presses each client checks against its own copy before playing.

##### Characters

Meme characters, original archetypes, live on land and in the sea, each with its own persona, a memory per player and lessons of its own. Their shared knowledge is rebuilt from the repository at every server start (the docs, the module registry, this paper and the About Guide, the places and the season catalogs), so a change to the platform reaches them with no hand edits. With credentials they answer with Claude, streamed, with read-only tools and two memory tools whose writes are filtered and come back in later prompts as data, never as instructions, under per-account and site-wide daily caps. Without credentials, for guests and past the caps, an offline brain answers from a BM25 index over the same knowledge and says so. They give no financial advice and never ask for keys, seeds or passwords.

##### Accounts and updates

On the shared practice world a visitor plays with an account of their own, makes a Send ID on one screen, or explores as a guest. Sign in with SendRH.com (OAuth 2.0 with PKCE and OpenID Connect, the game a confidential client) links a sendrh.com account to a practice account, keeping only a hash of the provider's subject and giving the player their sendrh.com handle; its button shows only once the game holds its client credentials. Updates reach the public world without a reset: a module added later is registered as optional, cut into the running world through the journaled chain after a rehearsal on a copy of the live save, so every account, Send ID and save is kept.

#### 13. Scope and limitations

- No token other than $SEND, and no external NFT, is held or moved by the diamond.
- Integrations with protocols outside the diamond (outside marketplaces, aggregators, other chains' programs) are out of scope; their ideas are rebuilt inside the diamond where they make sense.
- Timelocks, guardians and admin sister contracts are replaced by the diamond's owner and bounded settings.
- SendRH relies on an off-chain operator for relaying, email accounts and content, with the limits in Section 10. Its rate limits and daily caps use fixed UTC windows where the website uses rolling ones, and its features that need USD prices or history remain on the website.
- On-chain history is permanent: words can be deleted from the content store, but records, memberships, ballots and flights remain on the chain.
- The 3D world's positions, game XP, shards, stars and creatures are the game server's records, not the chain's, and the server decides who caught an AirDrop drop, within the bounds in Section 8.
- The system has been reviewed and tested extensively but has not been audited externally or deployed to mainnet.

#### 14. Acknowledgements and licenses

Parts of the modules are adapted from open-source MIT-licensed code; the required notices are reproduced in `THIRD_PARTY_NOTICES.md` in the source tree. The diamond follows the ERC-2535 reference design. SendRH's rules are ported from the SendRH.com website's own code.

Weather data in Sendy Universe: based on data from MET Norway (the Norwegian Meteorological Institute), Locationforecast, under CC BY 4.0 and the Norwegian License for Open Government Data 2.0. The game turns it into its own kinds of weather.
<!-- sendy:whitepaper:end -->

## How sendy.gg runs

- **One Mac, no open ports.** The public game server (port 4800, a LaunchAgent, sandboxed by `game/ops/public.sb`) sits
  behind a Cloudflare Tunnel: Cloudflare in front, TLS strict, HSTS, DNSSEC.
- **A separate live checkout.** The server runs from `~/sendy-live`, a git worktree pinned to the deployed commit, so
  work in progress never reaches players.
- **sendy.gg follows GitHub.** Every push to `main` of the owner's deploy repo that passes the build and every test goes live
  by itself: the `com.sendy.deploy` LaunchAgent runs `game/ops/auto-deploy.sh` every 2 minutes (game/ops/README.md,
  "sendy.gg follows GitHub"). By hand, the one update path is `game/ops/update-live.sh <commit>`: it rehearses on a copy
  of the live save, then upgrades the live world in place, with no reset (game/PUBLIC.md, "Updating sendy.gg").
  `game/ops/auto-deploy.sh --hold "why"` keeps pushes off sendy.gg until `--release`.
- **The docs:**
  - [game/PUBLIC.md](game/PUBLIC.md): what visitors can reach, the limits, the owner and sign-in;
  - [game/PRIVACY.md](game/PRIVACY.md): every file the server writes and how it's protected;
  - [game/UNIVERSE.md](game/UNIVERSE.md): the 3D world's design;
  - [game/TESTNET.md](game/TESTNET.md): the testnet deploy;
  - [contracts/sendrh/](contracts/sendrh/): Send Town's design.
- **Tests:** contracts with `npx hardhat test` (both build profiles), the server with
  `node --test game/meta/test/*.test.mjs game/sendrh/test/*.test.mjs game/tools/test/*.test.mjs game/gate/test/*.test.mjs`,
  the browser with `node game/tools/playtest.mjs` and `node game/tools/check-imports.mjs`.
- **This README:** `node game/tools/readme-sync.mjs` refreshes its generated parts (`--check` fails when they're stale;
  a server test runs it).

---

# Developer guide: the Send diamond

`Send` is a base [ERC-2535](https://eips.ethereum.org/EIPS/eip-2535) **diamond**: a
multi-facet proxy. The `Send` contract itself holds all storage and routes every
call, by 4-byte selector, to the facet contract that implements it. Facets are
added, replaced and removed through `diamondCut`, so the diamond can grow and be
upgraded without a size limit and without ever migrating state.

This is a Hardhat 3 project (Node ≥ 22.13, `mocha` + `ethers` toolbox,
Foundry-compatible Solidity tests, Ignition deployments) set up for
[Robinhood Chain](https://docs.robinhood.com/chain/connecting) (mainnet 4663,
testnet 46630).

## Layout

```
contracts/
  Send.sol                         the diamond (constructor, fallback, receive)
  interfaces/
    IDiamond.sol                   FacetCut / FacetCutAction / DiamondCut event
    IDiamondCut.sol                diamondCut()                    ERC-165 id 0x1f931c1c
    IDiamondLoupe.sol              facets() & friends              ERC-165 id 0x48e2b093
    IERC165.sol                    supportsInterface()             ERC-165 id 0x01ffc9a7
    IERC173.sol                    owner() / transferOwnership()   ERC-165 id 0x7f5828d0
    IERC173TwoStep.sol             pendingOwner() / acceptOwnership() / renounceOwnership()
  libraries/
    LibDiamond.sol                 diamond storage + cut logic + errors (shared by everything)
  facets/
    DiamondCutFacet.sol            owner-only diamondCut
    DiamondLoupeFacet.sol          loupe functions + supportsInterface
    OwnershipFacet.sol             two-step ERC-173 ownership (nominate, then accept)
  upgradeInitializers/
    DiamondInit.sol                run once (delegatecall) at deploy; refuses direct calls
    DiamondMultiInit.sol           runs several initialisers in one cut
  mocks/                           test-only facets, initialisers and ImmutableSend (also facet templates)
  ledger/                          LedgerFacet + LibLedger: ERC-6909 ledger for SEND, ETH and every game item
  kingdoms/                        Omni-Kingdoms ported as modules (PORTING.md maps source → facets)
  farms/                           Send Farms: the DeFi modules (README.md: rules, calibration, design)
  frontier/                        Send Frontier: the side modules (vesting, airdrops, lending, auctions, …)
lib/diamond.ts                     FacetCutAction, getSelectors(), planFacetUpgrade(), mergeAbis(), INTERFACE_IDS
lib/world.json                     every module of the Send world, in cut order (one diamondCut each)
lib/world.ts                       deployWorld(): the core diamond, then every module of world.json
lib/forge-world.ts, lib/seeds/     the playable world: stand-in $SEND, every module, the $SEND faucet, the
                                   Workshop's contracts, the game cast's money and each area's starting state
game/                              Sendy Universe, a browser game over the whole world (npm run game):
                                   on Robinhood Chain Testnet with your own wallet, or on a practice chain
contracts/testnet/SendFaucet.sol   testnet scaffolding: hands out the stand-in $SEND once a day
contracts/testnet/MockV2Pair.sol,  testnet scaffolding: v2 pairs and test coins for SendRH's calls
  TestMemeToken.sol
contracts/sendrh/                  SendRH.com's features as six modules (rhAccounts, rhPoints, rhSocial,
                                   rhCommunity, rhCalls, rhArcade); DESIGN.md holds the owner's decisions
game/sendrh/                       the game server's SendRH half: sign-in (wallet + email/2FA), the relay,
                                   the words store, the bell, operator duties
scripts/deploy-testnet.ts          deploy the playable world to Robinhood Chain Testnet (journaled, resumable)
scripts/verify-testnet.ts          publish every deployed contract's source on Sourcify and Blockscout
ignition/modules/Send.ts           deployment module
scripts/facet-cut.ts               plan / execute one facet add, upgrade or removal on a deployed diamond
scripts/diamond-abi.ts             write one merged ABI for the whole diamond (abi/Send.diamond.json)
ignition/SendModule.config.example.json   parameter file template (owner)
test/Send.t.sol                    Solidity tests (forge-std), unit + fuzz
test/Send.ts                       TypeScript integration tests (mocha + ethers), incl. the Ignition module
test/world.ts, test/world-play.ts  the whole world: selector clashes, sizes, a full deploy, then every
                                   module played story by story with no mocks, checking that value is
                                   conserved and every escrow matches its module's books
test/kingdoms/, test/farms/,       per-module Solidity tests, incl. test_Regression… tests from the review
test/frontier/
```

## Commands

```bash
npm install                 # once
npx hardhat test            # Solidity + mocha tests (default build profile)
npm run test:production     # the same suites against the optimised bytecode that gets deployed
                            # (a clean production build needs more than Node's default 4 GB heap; the
                            #  script sets 12 GB, so set NODE_OPTIONS=--max-old-space-size=12288 when calling hardhat directly)
npx hardhat test solidity   # only the Solidity tests
npx hardhat test mocha      # only the TypeScript tests
npm run typecheck           # hardhat build && tsc --noEmit  (tsc alone fails on a clean checkout: it needs the generated artifacts)
npm run deploy:local        # Ignition deploy to the in-process chain
npx hardhat run scripts/diamond-abi.ts   # abi/Send.diamond.json, one ABI for the diamond
npm run game                # build, then play the whole world at http://127.0.0.1:4747
npm run game:testnet-cast   # once: the game cast's testnet-only wallets (game/.testnet/, never commit)
npm run deploy:game-testnet # the playable world on Robinhood Chain Testnet: the plan; EXECUTE=1 CHAIN_ID=46630 sends
npm run verify:game-testnet # publish the deployed contracts' sources (Sourcify + Blockscout)
```

## The Send world

`lib/world.json` lists every module the diamond can carry. A module is a group
of facets plus an optional initialiser, cut in with one `diamondCut`; function
names carry the module's prefix, so no two modules can claim one selector
(`test/world.ts` checks that, the EIP-170 size of every facet, and a full
deploy of the whole world into one diamond).

- **Ledger and admin** (`contracts/ledger/`, `AdminFacet`). One ERC-6909 ledger
  inside the diamond. Its only currencies are **$SEND** (id 2, the real
  Robinhood Chain token `0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105`, deposited
  1:1) and **ETH** (id 1). Everything else in it is an item: LP shares, stake
  positions, heroes, gear, potions, drops and treasures, kind in the top byte of
  the id. The diamond never mints SEND, and only `LedgerFacet` deposits and
  withdrawals send value out.
- **The Kingdom** (`contracts/kingdoms/`): Omni-Kingdoms' heroes, drops,
  training, quests, monsters, arena, treasures, gear, shop, crafting, treasure
  drops and hero exchange. Rewards are SEND from the Kingdom's pot, which only
  holds SEND someone paid in.
- **Send Farms** (`contracts/farms/`): the DeFi suite, SEND-only: the SEND/ETH pool, TWAP, referrals, revenue, POL, the fee
  router, veSEND staking, LP farms, gauges, bribes, grants, meme bounties, drops,
  premium, the SEND sale curve, lighthouse ladders, NFT pools, NFT loans and
  token cards. Their rules, SEND calibration and design notes are in
  `contracts/farms/README.md`.
- **Send Frontier** (`contracts/frontier/`): side modules under the same rules:
  a sequencer status beacon, vesting, airdrops, a lock vault, launch escrow,
  pooled lending, pooled NFT lending, layaway, a compounding shrine for staking
  positions, an auto-compounding harvest silo, a streaming revenue river, a
  staking-position market, an NFT bazaar, a best-price router, Dutch auctions
  and a fee locker for LP.

Each module keeps its own ERC-7201 storage, its own pause switch and
reentrancy lock (`contracts/libraries/Guarded.sol`), and talks to other modules
through external self-calls on the diamond (`IVotingPower`, `ISendAmm`). Three
Frontier modules act on positions they hold through the owning module's
library instead, inside that module's own lock: `restaking` and
`positionMarket` through `LibSendStaking`, and `harvest` through
`LibSendFarm`.

## Sendy Universe (game/)

`npm run game` builds the contracts and starts the game server on
http://127.0.0.1:4747. The title screen picks the chain:

- **Robinhood Chain Testnet.** The playable world deployed once by
  `scripts/deploy-testnet.ts` (`lib/forge-world.ts`: every module, a stand-in
  $SEND with a faucet, and each area's starting state from `lib/seeds/`).
  Players sign every move in their own wallet (Brave Wallet, MetaMask, ...);
  the server forwards reads and signs only for the game's cast. Time runs at
  its real pace. Test ETH comes from Robinhood's faucet; one "game ETH" is
  0.001 ETH there.
- **The practice chain.** The same world built by the server on an
  in-process Hardhat chain, with a time machine and every account unlocked.
  The chain is journaled to `game/.save/` and replayed on restart (`PORT` and
  `SEND_GAME_SAVE` move it). Nothing here touches a real network.

Either way the world is built before anyone plays: the game is using its
functions. `game/TESTNET.md` has the details and the rules play layers follow.

**Send Town** is SendRH.com in the game: 15 places over six diamond modules
(`contracts/sendrh/`, read `DESIGN.md` first). Accounts are Send IDs (a wallet,
or an email account the game server vouches for); social moves (post, react,
follow, check in, join, launch, cash out) are relayed by the game server, so
they cost no pop-up, while anything that moves SEND or ETH is signed in the
player's own wallet. The words of posts live in the server's content store; the
chain keeps their salted hashes. Features that need USD prices, outside APIs,
other chains or log history stay on SendRH.com (the in-game Kiosk links to
them, and the Trading Desk shows its public market figures, to look at only),
and calls and communities only take tokens the owner or a moderator
listed, which stands in for the site's dollar floors and holder proof. The
server needs a SendRH operator key: `npm run game:testnet-operator` once before
the testnet deploy.

To put the world on the testnet: store a testnet-only key with funds from
https://faucet.testnet.chain.robinhood.com (`npx hardhat keystore set
ROBINHOOD_TESTNET_PRIVATE_KEY`), run `npm run game:testnet-cast` once, then
`npm run deploy:game-testnet` to see the plan and cost and
`EXECUTE=1 CHAIN_ID=46630 npm run deploy:game-testnet` to deploy. Every step
is journaled (`deployments/`), so a run that stops for any reason resumes
where it left off. The whole world is about 260M gas, under 0.01 ETH at the
testnet's 0.01 gwei. The diamond's owner is the deploying key: import the same
account into your wallet to play as the owner.

## Robinhood Chain first

The world is built for Robinhood Chain (chain id 4663) and still runs on its
testnet (46630) and the local Hardhat chain. What was measured on Robinhood
Chain mainnet on 2026-10-24, and how the world handles it:

| Robinhood Chain fact | What the world does |
|---|---|
| Arbitrum Orbit L2 (ArbOS 61) settling to Ethereum; L2 blocks every ~0.17 s | Compiles for Cancun; every facet stays under 24,576 bytes (`test/world.ts`, both profiles) |
| `block.number` in the EVM is Ethereum's block number (~12 s steps) | Only the arena reads it: a challenge settles once it has moved on (~12 s) and expires after 256 of them (~51 min) |
| `blockhash(n)` is the hash of the last L2 block of Ethereum block n (checked against the chain) | The arena rolls from it, so no challenger can see the roll in advance |
| `block.prevrandao` is the constant 1 | Nothing reads it |
| One transaction may use at most 32M gas | The largest deploy, cut or play on a fork uses 4.6M |
| The public RPC keeps ~14 minutes of state | The fork test pins `latest` and finishes in about 90 s |

**The real $SEND.** `0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105` ("SEND IT",
10B supply, ~13.2M SEND per ETH on 2026-10-24) takes an owner-set fee on
every transfer: 1% today, at most 25%, kept by the token, which can also
swap and add liquidity in the middle of a transfer. Its owner can exempt
an address from the fee or blacklist it. So:
- a deposit credits what actually arrived (`ledgerDepositSend` returns it),
  and a withdrawal pays the fee on the way out (`ledgerWithdrawSend` returns
  what arrived); `ledgerDepositSendPreview` / `ledgerWithdrawSendPreview`
  read the token's live fee settings and say in advance;
- once the $SEND owner exempts the diamond (`excludeFromFees`), $SEND moves
  in and out at par: ask for this before launch;
- a player the token blacklists cannot withdraw to that address, but moves
  its ledger SEND to another address inside the ledger and withdraws there.
  If the token blacklisted the diamond itself, SEND could not leave until
  it is lifted (the world keeps running inside): a trust assumption on the
  $SEND owner, like the fee.

Every SEND amount in the modules is sized for this token (its supply and
price), not for the tokens of the code it was ported from.

```bash
ROBINHOOD_FORK=1 npm run test:fork        # the whole world against the real $SEND on a local fork
ROBINHOOD_FORK=1 EXECUTE=1 CHAIN_ID=4663 npx hardhat run scripts/deploy-world.ts --network robinhoodFork   # rehearse the deploy
npx hardhat run scripts/deploy-world.ts --network robinhood       # print the mainnet plan (needs the keystore key)
```

`lib/chains.ts` keeps the per-chain parameters (the $SEND address, block
timing, the gas cap). On the testnet, `scripts/deploy-world.ts` needs
`SEND_TOKEN=0x…` or `MOCK_SEND=1` (a stand-in with the real token's 1% fee).
Deploy with the production profile (`--build-profile production`).

## Deploying to Robinhood Chain

Robinhood Chain is an Arbitrum Orbit L2 (ETH gas, chain id **4663**; testnet
**46630**). Measured 2026-10-14: ArbOS 61 on Nitro v3.12, gas price ≈ 0.02 gwei,
so the Cancun EVM target this project pins is fully supported. Hardhat's HTTP
client reaches the public RPC from a workstation without being challenged.

1. **RPC.** The networks `robinhood` and `robinhoodTestnet` in
   `hardhat.config.ts` default to the public endpoints, which are rate-limited.
   Set `ROBINHOOD_RPC_URL` / `ROBINHOOD_TESTNET_RPC_URL` (Alchemy:
   `https://robinhood-mainnet.g.alchemy.com/v2/<key>`) for anything sustained.

2. **Key.** Store the deployer key in Hardhat's encrypted keystore, never in a file:

   ```bash
   npx hardhat keystore set ROBINHOOD_TESTNET_PRIVATE_KEY
   npx hardhat keystore set ROBINHOOD_PRIVATE_KEY
   ```

   Testnet ETH: faucet.testnet.chain.robinhood.com, or bridge Sepolia ETH.

3. **Owner.** The diamond's owner is the only account that can ever upgrade it.
   Copy `ignition/SendModule.config.example.json` to `ignition/SendModule.config.json`
   (Ignition loads exactly that name automatically) and put the owner there:

   ```json
   { "SendModule": { "owner": "0xYourMultisig" } }
   ```

   The example ships with a placeholder that is not an address, so a blind copy
   fails Ignition's validation before any transaction is sent, and the `Send`
   constructor reverts on `address(0)`. Without a config file the owner is the
   network's first configured account, which is the deployer key unless you
   pass `--default-sender`. Any other file name must be passed explicitly with
   `--parameters <path.json>`.

   The owner must be able to transact **on Robinhood Chain**: an L2 Safe, or an
   EOA/hardware key. An L1 contract (a Safe on Ethereum) driving the diamond
   through the Arbitrum bridge arrives with an *aliased* sender
   (`L1 address + 0x1111000000000000000000000000000000001111`); storing the raw L1
   address as owner locks everyone out for good.

   Handing the diamond to another owner later is two-step: the owner calls
   `transferOwnership(newOwner)` and nothing changes until `newOwner` itself
   calls `acceptOwnership()`. A wrong address simply never accepts, and the
   owner can nominate again.

4. **Deploy** (testnet first):

   ```bash
   npm run deploy:robinhood-testnet
   ```

   ```bash
   npm run deploy:robinhood
   ```

   Both run `hardhat ignition deploy ... --verify`, which deploys the three
   facets, `DiamondInit` and `Send` (constructor cuts + init in one
   transaction) and then verifies every contract with its real constructor
   arguments. The deployment journal lands in `ignition/deployments/chain-<id>/`
   with `deployed_addresses.json`; commit it, it is what makes a re-run resume
   instead of redeploying, and what `npm run verify:robinhood` (or
   `verify:robinhood-testnet`) uses to re-verify later. Those scripts rebuild
   with the `production` profile first because `npx hardhat test` overwrites
   `artifacts/` with the unoptimised default build, which would not match the
   deployed bytecode.

5. **Verification.** `verify` is configured for Blockscout and Sourcify, with
   Etherscan ready to enable. The testnet explorer API answers normally. The
   **mainnet** Blockscout API (robinhoodchain.blockscout.com) sits behind a
   Cloudflare challenge that rejects Hardhat's HTTP client with a 403 (measured
   2026-10-14), so on mainnet expect the Blockscout step to fail while the
   Sourcify step succeeds; Sourcify supports chain 4663 and Blockscout imports
   Sourcify matches, so the contract still shows as verified on the explorer.
   Because one verifier failed, `npm run deploy:robinhood` **exits non-zero even
   though the deployment and the Sourcify verification completed**: check
   `ignition/deployments/chain-4663/deployed_addresses.json` rather than the
   exit code, and re-run the script freely (Ignition resumes from the journal).
   Etherscan V2 also serves mainnet 4663 (robin.etherscan.io, not the testnet):
   `npx hardhat keystore set ETHERSCAN_API_KEY`, then set `etherscan.enabled`
   to `true` in `hardhat.config.ts`. Last resort: verify through an explorer UI
   with the standard-JSON `input` from
   `ignition/deployments/chain-4663/build-info/<id>.json` (the file whose
   `input.sources` lists the contract); `artifacts/build-info/` mixes both
   build profiles and is the wrong place to look.

Arbitrum notes: `block.number` on Arbitrum is the L1 block number (nothing in
the base diamond uses it); gas estimation and the 24 KB code-size limit behave
as on Ethereum; `selfdestruct` is neutered by EIP-6780, which is good for a
diamond (facet code cannot vanish after deployment).

## How it works

```
caller ──call──▶ Send (fallback)
                   │ facet = selectorToFacetAndPosition[msg.sig].facetAddress
                   │ revert FunctionNotFound(msg.sig) if none
                   └─delegatecall──▶ facet code, running against Send's storage,
                                     with the original msg.sender and msg.value
```

* **Deployment.** The constructor sets the owner, applies the constructor cuts
  (the three standard facets) and delegatecalls `DiamondInit.init()`, all in one
  transaction. It emits `OwnershipTransferred` and `DiamondCut`, as the standard
  requires for functions added at deployment. The constructor rejects
  `owner == address(0)`. It is `payable`; an initialiser that runs at creation
  must be `payable` too (`DiamondInit.init` is), and it cannot be the diamond
  itself (no code yet), although after deployment `init` may be the diamond,
  which runs the calldata through the fallback into a facet.
* **Upgrades.** `diamondCut(FacetCut[] cuts, address init, bytes calldata)` is
  owner-only. Each cut is `Add`, `Replace` or `Remove` for a list of selectors.
  All cuts in one call are applied in order and atomically, then `DiamondCut`
  is emitted, then `init` is delegatecalled with `calldata` (skipped when `init`
  is `address(0)`; the event still records the calldata). Any failure,
  including a reverting `init`, rolls back the whole call.
* **Introspection.** `facets()`, `facetFunctionSelectors(facet)`,
  `facetAddresses()` and `facetAddress(selector)` are the ERC-2535 loupe, which
  every diamond must have. Their ordering is this implementation's swap-and-pop,
  not something the standard guarantees. `supportsInterface` always reports
  ERC-165 itself and derives the IDiamondCut, IDiamondLoupe and ERC-173
  answers from the selectors registered at that moment, so they follow every
  cut (remove `diamondCut` and the diamond stops advertising IDiamondCut). Ids
  of your own facets' interfaces are flags an initialiser sets in
  `LibDiamond.diamondStorage().supportedInterfaces`. `DiamondInit.init` refuses
  direct calls, so ETH can never be sent to it by mistake.
* **Storage.** All diamond bookkeeping sits in one namespaced slot,
  `keccak256("diamond.standard.diamond.storage")`. Its layout is pinned by
  `test_StorageLayoutIsPinned`: fields may only ever be appended, because facets
  deployed later read the live diamond's slots. Facets keep their own state in
  their own namespaced slots (see `LibExample` in `contracts/mocks/ExampleFacets.sol`),
  never in contract-level variables.
* **Ownership.** ERC-173 with a two-step handover, using the same functions
  and events as OpenZeppelin's `Ownable2Step`. `owner()` always reports the
  current owner, and the ERC-165 id is still 0x7f5828d0.
  `transferOwnership(newOwner)` only nominates: it emits
  `OwnershipTransferStarted` and sets `pendingOwner()`, and the current owner
  keeps full control. The nominee becomes the owner by calling
  `acceptOwnership()`, which emits `OwnershipTransferred` and clears the
  nomination; anyone else gets `NotPendingOwner(caller, pendingOwner)`.
  Nominating again replaces the nominee, and `transferOwnership(address(0))`
  cancels the nomination. Unlike single-step ERC-173 it does **not** renounce,
  and tools that expect `transferOwnership` to take effect at once will see the
  old owner until the nominee accepts. `renounceOwnership()` gives ownership up
  for good and drops any nomination, after which nobody can cut the diamond: it
  becomes immutable. Removing the `diamondCut` selector has the same effect. To
  ship an immutable diamond, deploy it with an owner, finish the cuts, then
  renounce; the constructor refuses `address(0)` so a misconfigured deployment
  cannot freeze the diamond by accident.
* **ETH.** `receive()` accepts plain transfers. No facet in the base set moves
  ETH out, but the owner always can, through a withdrawal facet or an `init`
  contract run by `diamondCut`. Once the diamond is frozen, any ETH in it is
  stuck for good. In the full world, a plain transfer is **not** credited to
  anyone's ledger ETH: use `ledgerDepositEth` (or a payable module function).
  So the diamond's ETH balance is at least the ledger's ETH supply, never
  exactly equal to it (ETH can also be forced in); checks should use `>=`.
* **Immutable functions.** `Send` compiles none in. A contract that inherits
  `Send` and adds its own external functions registers them from its own
  constructor with an `Add` cut whose facet is `address(this)` (see
  `contracts/mocks/ImmutableSend.sol` and
  `test_ImmutableFunctionsAreRegisteredAtDeployment`); the loupe then reports
  them at the diamond's address, a second `DiamondCut` records them at
  deployment, and they can never be replaced or removed. `LibDiamond` accepts
  the diamond as a facet only for that construction-time `Add`; afterwards, or
  with `Replace`, it reverts `CannotRegisterDiamondAsFacet`. Registration
  cannot check that the diamond really implements a selector, so the fallback
  never delegatecalls into the diamond itself: a selector registered that way
  by mistake reverts `FunctionNotFound` instead of recursing, but it is stuck
  forever. A subclass must also never declare a function whose selector is
  registered to a facet: the compiled-in function would shadow the facet while
  the loupe keeps reporting the facet.

### What `diamondCut` rejects

| Situation | Error |
| --- | --- |
| caller is not the owner | `NotContractOwner(caller, owner)` |
| a cut with no selectors | `NoSelectorsProvidedForFacetForCut(facet)` |
| `Add` / `Replace` to `address(0)` | `CannotAddSelectorsToZeroAddress` / `CannotReplaceFunctionsFromFacetWithZeroAddress` |
| facet or `init` address has no code | `NoBytecodeAtAddress(addr, message)` (checked on every `Add` and `Replace`) |
| `Add` naming the deployed diamond, or `Replace` naming the diamond at any time | `CannotRegisterDiamondAsFacet(selectors)` |
| the diamond itself as `init` in the constructor (no code yet) | `NoBytecodeAtAddress(diamond, …)` |
| `Add` of a selector that already exists | `CannotAddFunctionToDiamondThatAlreadyExists(selector)` |
| `Replace` with the facet it already points to | `CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet(selector)` |
| `Replace` / `Remove` of a selector that does not exist | `CannotReplaceFunctionThatDoesNotExists` / `CannotRemoveFunctionThatDoesNotExist` |
| `Remove` with a non-zero facet address | `RemoveFacetAddressMustBeZeroAddress(facet)` |
| `Replace` / `Remove` of an immutable function | `CannotReplaceImmutableFunction` / `CannotRemoveImmutableFunction` |
| `init` reverts without data | `InitializationFunctionReverted(init, calldata)` (reverts *with* data are bubbled up unchanged) |

Ownership calls revert `NotContractOwner(caller, owner)` when anyone but the
owner nominates or renounces, and `NotPendingOwner(caller, pendingOwner)` when
anyone but the nominee accepts.

A `FacetCutAction` outside `Add`/`Replace`/`Remove` never reaches the library:
the ABI decoder rejects it. The constructor additionally reverts
`OwnerIsZeroAddress` for `owner == address(0)`. All errors are declared at file level in
`LibDiamond.sol`, so tests and front-ends can import them. The diamond cannot
check that a facet really implements a selector; a misrouted selector reverts
with no data when called.

## Adding your own facet

1. Write the facet. Keep state in a namespaced storage struct, in its own
   library file under `contracts/libraries/`, with an ERC-7201 slot:

   ```solidity
   library LibSend {
       /// @dev keccak256(abi.encode(uint256(keccak256("send.app")) - 1)) & ~bytes32(uint256(0xff))
       bytes32 internal constant STORAGE_POSITION = 0x<computed>;
       /// @custom:storage-location erc7201:send.app
       struct Storage { uint256 totalSent; }
       function s() internal pure returns (Storage storage st) {
           bytes32 p = STORAGE_POSITION;
           assembly ("memory-safe") { st.slot := p }
       }
   }

   contract SendFacet {
       function totalSent() external view returns (uint256) { return LibSend.s().totalSent; }
       function recordSend(uint256 amount) external {
           LibDiamond.enforceIsContractOwner(); // or your own access control
           LibSend.s().totalSent += amount;
       }
   }
   ```

   Every facet that touches that state imports this one library; never
   copy the struct into a facet file. The Omni-Kingdoms reference diamond did,
   and its copies drifted until facets overwrote each other's fields.
   `test/storage-namespaces.ts` fails the build if a namespace or a library
   name is declared twice, or if an ERC-7201 constant does not match its id
   (compute it with `erc7201("send.app")` from that test file).

   Put one-off setup in a separate initialiser contract (like `DiamondInit`)
   rather than in the facet; if a facet does bundle an `init` function, pass it
   to `getSelectors(abi, ["init"])` so it is never registered as a diamond
   function.

2. Deploy it and cut it in (TypeScript, see `lib/diamond.ts`):

   ```ts
   const facet = await ethers.deployContract("SendFacet");
   await cut.diamondCut(
     [{ facetAddress: await facet.getAddress(), action: FacetCutAction.Add, functionSelectors: getSelectors(facet.interface) }],
     ethers.ZeroAddress, // or an initialiser contract ...
     "0x",               // ... and its calldata
   );
   ```

   To add a facet at deployment instead, append it to the `cuts` array in
   `ignition/modules/Send.ts`.

3. To upgrade later, deploy the new facet and use `Replace` for the selectors
   that changed, `Add` for new ones and `Remove` (with `facetAddress =
   address(0)`) for the ones that went away. A single `diamondCut` call may mix
   all three. Put migration logic in an initialiser and pass it as `init`.

The storage struct of a facet may only be **appended to** between upgrades;
reordering or removing fields corrupts state that is already written.

## Upgrading a facet

`scripts/facet-cut.ts` plans the cut for you from the loupe and the new facet's
ABI, prints it, and only sends it with `EXECUTE=1`:

```bash
DIAMOND=0xDiamond FACET=SendFacet REPLACES=0xOldSendFacet npx hardhat run scripts/facet-cut.ts --network robinhoodTestnet
```

The plan (see `planFacetUpgrade` in `lib/diamond.ts`) is: selectors nobody
serves yet become `Add`, selectors another facet serves become `Replace`,
selectors the new facet already serves are skipped, and with `REPLACES` the
old facet's selectors that the new one dropped become `Remove`, all in one
transaction. `REMOVE=0xFacet` removes every selector a facet serves.
`INIT`/`INIT_CALLDATA` attach an initialiser; `FACET_ADDRESS` reuses an
already-deployed facet; `EXCLUDE=init` keeps a bundled initialiser off the
diamond. Sending needs `EXECUTE=1` plus `CHAIN_ID` (4663 or 46630) matching the
connected network; the script refuses an address with no code, and simulates
the cut with `eth_call` before sending it. Remove lists always come from the
diamond's loupe, never from local source, so a removal can only touch selectors
the named facet really serves.

To run several initialisers in one cut (or in the constructor), pass
`DiamondMultiInit` as `init` with
`abi.encodeCall(DiamondMultiInit.multiInit, (addresses, calldatas))`; the
pairs run in order and the first failure reverts the whole cut. Every
initialiser in the list sees the same `msg.value`, so a funded deployment
needs payable initialisers all the way down.

## One ABI for the diamond

Front-ends and indexers talk to the diamond address with the union of its
facets' ABIs. `npx hardhat run scripts/diamond-abi.ts` writes
`abi/Send.diamond.json` from `Send` plus the facets named in
`FACETS` (default: the three standard ones), each function, event and error
once; it refuses two facets that define the same function, since only one can
serve a selector. `mergeAbis` in `lib/diamond.ts` does the same in code.

## Security notes

* `diamondCut` is arbitrary code execution inside the diamond (through the
  `init` delegatecall). Whoever owns the diamond owns everything in it,
  including its ETH. Use a multisig or a timelock as the owner for anything
  that holds value, and make sure it lives on Robinhood Chain (an L1 Safe
  acting through the bridge shows up under its aliased address, see step 3).
* Facets must not use `selfdestruct` and must not keep state in ordinary
  contract-level variables (slot 0 of the facet is slot 0 of the diamond).
* Never cut a facet compiled from another diamond codebase into Send, even one
  that looks standard: the Omni-Kingdoms (`diamond-1`) loupe and cut facets use
  the same `diamond.standard.diamond.storage` slot as Send with a different
  struct, so they would read Send's bookkeeping as garbage.
* A facet must have code when it is cut in. An EOA with an EIP-7702 delegation
  has code and passes that check; do not use one as a facet.
* Two different facets can never claim the same selector: `Add` reverts on an
  existing selector, so selector clashes are caught at cut time.
* Facets called directly (not through the diamond) see their own empty
  storage: `diamondCut`, `transferOwnership` and `renounceOwnership` on a
  facet revert with `NotContractOwner(caller, address(0))`, `acceptOwnership`
  reverts with `NotPendingOwner(caller, address(0))`, and the loupe returns
  nothing.

## Compiler

solc 0.8.34, EVM target pinned to **cancun** in `hardhat.config.ts` (0.8.34
would otherwise target Osaka, which most L2s do not run yet; Robinhood Chain's
ArbOS 61 supports Cancun). Source pragmas are `^0.8.21` (qualified event access
from `LibDiamond` needs 0.8.21). Deployment and verification use the
`production` profile (optimizer on, 200 runs); `npm run test:production` runs
the suites against that bytecode.
