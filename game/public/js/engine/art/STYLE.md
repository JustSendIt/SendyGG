# The Send Realm: map art style guide

The world map is the game's front door and should look like the same product as
SendRH.com. Each building is one module of the Send diamond, and a player should be
able to tell what a building does from its look alone, before reading a word.

This guide is the contract for every building, prop and map feature, including the
ones still to come. The code lives in this folder:

| file | what it holds |
| --- | --- |
| `palette.js` | colours (`C.*`), materials (`mat`), light and shade |
| `kit.js` | the iso drawing kit and the Send motifs: `sendCoin`, `coinStack`, `ethGem`, `rocket`, `sendy`, `chain`, `parachute`, `dial`, `chart`, `signpost`, `pivot` |
| `style.js` | the function language: `FAMILIES`, `CATEGORIES`, `CAT_OF`, `token`, `emblem`, `emblemSVG`, `hot` |
| `buildings.js` | the registry, the Send tile (plate), the auto signpost, the scaffold and ruin states, `ART_CSS` |
| `b-*.js` | the buildings, one file per district (`b-town.js` is Send Town) |
| `universe.js` | the map's plan: where everything stands, read from the 3D world's own layout (`public/meta/universe-map.json`) |
| `terrain.js` | the land, the sea, the roads, the mountains and what grows there, as two SVG pictures (far and near) |
| `landmarks.js` | the palace, the stadiums, the lodges, the Spire, the moon: what isn't a building of the realm's |
| `towns.js` | every building and landmark on its spot, as SVG pictures |
| `sheets.js`, `sheets-worker.js` | those pictures as sheets that only slide and scale while the map moves |
| `names.js` | which names show at which zoom, so no two ever overlap |
| `life.js` | the living map: ambient life, the "ready" beacons, label caps |
| `layout.js`, `fit.js` | the six old islands (the Playground's); tight art bounds (generated) |

---

## 1. The brand on the map

SendRH.com is an ink-black site with neon lime and gold, glowing hairlines, chunky
Luckiest Guy capitals and Sendy, the lime rocket-egg. The map uses the same parts:

- **Ink outlines everywhere.** The kit draws every solid twice: a thick ink silhouette
  (7 units) behind, and thin ink interior edges (2 units). Don't fight it: no outline-less
  floating shapes, except glows and flat details drawn inside `k.flat()`.
- **Cel light from the top-left.** Tops are lit, left faces are the base colour, right
  faces are shaded toward purple-ink (`mat(base)` gives `t`, `l`, `r`, `hi`, `lo`).
  Highlights lean warm (`#fff8dc`), shadows lean violet-ink (`#1f1238`).
- **Colour roles.** These are the SendRH tokens, and each has a job:
  - **Lime** (`C.lime2` `#c6f000`, `C.lime`, `C.limeD`) is Send energy: $SEND coins, neon,
    magma, rockets, Sendy, "go", and anything that is working right now.
  - **Gold** (`C.gold` `#ffb340`, `C.goldD`, `C.goldL`) is value: rewards, crowns, trims,
    treasure, and the Kingdom's gold coins.
  - **Diamond** (`C.dia` `#9fe0ff`) is the core, glass, ice and safety. The ETH gem is
    `C.eth` `#8ea6ff` (draw it with `k.ethGem`).
  - **Ink** (`C.ink`…`C.ink5`) is for outlines, the tile slabs, dark metal and screens.
  - **Neon pink and cyan** (`C.pink`, `C.cyan`) are the Frontier's nightlife.
  - **Red** (`C.red`) is for danger and battle only, and only in small amounts.
- **Send motifs, not generic fantasy.** Money on the map is always one of two things.
  **$SEND** is a lime coin with an ink S (`k.sendCoin`, `k.coinStack`). **ETH** is the
  blue octahedron gem (`k.ethGem`). Generic gold coins belong to the Kingdom's game
  economy (treasure, shop prices). Rockets (`k.rocket`) mean launching. Sendy
  (`k.sendy`) appears as statues, mascots and fly-bys, at most once per district.
- **No text in the art.** SVG drawn as an image can't load the site's fonts, and text
  doesn't scale with the text-floor rule. Words live in the screen-space labels. Glyphs
  such as the S mark, arrows or numerals-as-bars are drawn as paths.
- **No SVG filters, no blend modes, no `<text>`, no `<image>`.** They are slow on a map
  with 70 buildings. Glows are radial gradients (`k.glow`) and must stay small.

## 2. The Send tile and the signpost

Every building stands on a **Send tile** (`plate()` in `buildings.js`). The tile is an
ink slab, the site's dark card, with three parts:

- its **top is the district's ground**: slate on Forge Peak, grass in the Kingdom and
  the Valley, rose sand on the Frontier;
- its **front edges carry a rim light in the building's family colour** (§3);
- it is drawn automatically, so buildings never draw their own base.

Every building also has a **signpost**, drawn automatically after `body()`. It is an
ink post at the **left corner of the tile**, carrying the category **token**: a coin
with the family colour on its face and the category glyph in ink. The same sign in the
same place on every building is the map's main teaching device: a player learns to
glance at the left corner.

- Keep the left corner clear: no props or walls in world `x < -pw/2 + 24` and
  `y > pd/2 - 24` up to about 64 units high (`pw × pd` = `def.plate`).
- If a building really needs that corner, set `signAt: [x, y]` (world units on the
  tile, still on its left side) and, if needed, `signH` (the post height, default 30).
- The sign shows in every state. A scaffold or a ruin already tells you what it will be.
- On hover, the sign gives a little pop (`.bld-sign`).

## 3. Function categories

Sixteen categories in five colour families (`id` and `games` came with Send Town). A category's **glyph** goes on its token
(`emblem()` in `style.js`). Its **family colour** goes on the token face, the tile's
rim, and the cap of the building's name label on the map.

| family | colour | means |
| --- | --- | --- |
| **Trade** | lime `#c6f000` | move tokens: swap, buy and sell, launch |
| **Grow** | gold `#ffb340` | money that makes money: rewards, interest |
| **Hold** | diamond `#9fe0ff` | keep it safe, or wait for it: locks, vaults, time |
| **Town** | green `#3ddc84` | people and information: votes, news, oracles |
| **Play** | orange `#ff8a3d` | the game: heroes, battles, crafting, minting |

| category | family | glyph | silhouette and props that say it | buildings |
| --- | --- | --- | --- | --- |
| `swap` (swap & trade) | Trade | two arrows chasing round a circle | two sides that balance: pans, wheels, two coins trading places, routes that fork | amm, feeRouter, aggregator, memes |
| `market` (auction & market) | Trade | price tag | stalls, awnings, price tags, display stands, a gavel or bell | shop, market, wardrobe |
| `launch` | Trade | the Send rocket | a pad, a gantry, a rocket, a curve that climbs | drop, curve |
| `earn` (earn & rewards) | Grow | a sprout from a coin | coins that grow, rise, rain or flow toward you: wells, fields, orchards, parachutes | quest, treasureDrop, revenue, farm, airdrop, restaking, harvest, stream, power, season, rally |
| `lend` (lend & borrow) | Grow | a bank (pediment and columns) | a teller window with coin in, coin out; collateral held to one side | nftLoan, lending, lendVault, rental |
| `lock` (stake & lock) | Hold | a padlock | chains, padlocks, sealed doors, a countdown | staking, ladder, lockVault, feeLocker |
| `vault` (store & vault) | Hold | a round vault door | thick doors, safes, chests, reservoirs | ledger, treasure, pol, rugEscrow, pocket |
| `time` (time & vesting) | Hold | an hourglass | clocks, hourglasses, calendars, things that ripen | chronicle, premium, vesting |
| `vote` (vote & govern) | Town | a ticked ballot going into a box | ballot boxes, dials, a podium, a crown, scrolls with ticks, a gavel | crown, gauge, bribe, grant, forum, lodge |
| `social` (social & news) | Town | a megaphone | megaphones, billboards, signposts to friends, speech bubbles, feeds, banners | referral, bounty, crier, wall, plaza, halls, squads |
| `oracle` (oracle & data) | Town | an eye | lenses, telescopes, beacons, charts, books, cards, tickers | watchtower, codex, twap, uri, sequencer, stats, calls, kiosk |
| `battle` | Play | crossed swords | arenas, dummies, armour stands, a lair | train, monster, arena, equip |
| `craft` | Play | a hammer | anvils, chimneys, sparks, workbenches | forge, craft, loom |
| `mint` (mint & create) | Play | a four-point star | portals, summoning light, a lathe that makes a gem | lab, hero, heroDrop, sendling |
| `id` (Send ID & profile) | Town | an ID card on its clip: a photo beside three lines | ID cards, passport counters, queue ropes, wallets, profile photos | idoffice |
| `games` (games & hunts) | Play | a game controller | slot machines, hidden things to find | arcade, ghosts, prizeDraw |

A new building picks the category whose **verb** fits what the player does there
(`CATEGORIES[c].verb`), not what it looks like. Add it to `CAT_OF` in `style.js`. A
genuinely new kind of action may get a category of its own, but it has to join one of
the five families, and its glyph has to read at 10 px. Send Town added two: `id` (who
you are: a Send ID, a handle, a profile, wallets; nothing before it was about identity)
and `games` (play for fun: the slot machine and the hunt for the
hundred ghosts, which reward XP, not money). Everything else in Send Town reuses a
category: the Wall, the plaza, the halls and the squads are `social`, the Forum and the
Moderators' Lodge `vote` (proposals; moderation is governing), the Calls Exchange and the
Kiosk `oracle` (calls are settled from prices anyone may observe; the kiosk points at the
site's scanner, tracker and charts), the Power Tower `earn` (the daily check-in) and the
Meme Market `swap`. Season Hall is `earn` too: you claim what a season of play earned.

## 4. Building design rules

Each building gets one strong, unique **silhouette** that is readable at 120 px wide
(the map at its default zoom), plus **props that act out its function**. Ask: if the
name label were gone, would a player guess what happens here?

1. **The silhouette names the function.** Use one big shape that only this building
   has: a balance beam, a chained door, a parachute tower, a dial. Little props alone
   don't read at map scale.
2. **Show the money moving the way the contract moves it.** Coins go into a lend
   window and gems come out. Fees split into three chutes. A stream flows second by
   second. A Dutch auction's price board steps down.
3. **One idle loop that shows it working** (`anim-*`), at a calm pace: 2–6 s cycles,
   small amplitudes. Everything else stays still.
4. **One hover act** (`act-*`) where the building does its thing with energy: pans tip
   fast, the vault wheel spins, the gate opens, a coin hops across. Hover is the reward
   for curiosity, and it's what makes the map feel alive under your hand.
5. **District identity in the materials, brand in the accents.** Each district has its
   own materials (§6). Then add lime or gold accents and at least one Send motif (a
   $SEND coin, an ETH gem, the rocket, the S mark, or a lime neon trim).
6. **Readable at three sizes.** Check at 512 px (detail), 230 px (the scene header) and
   120 px (the map). At 120 px only the silhouette, the sign and two or three colour
   masses are left. Make sure those still tell the story.
7. **Stay inside the size budget.** The tile (`plate`) never changes. The art's bounds
   may grow at most 10% wider and 15% taller than they were, or the map's labels and
   layout move. `node check-art.mjs <id>` reports it.

### Per-building briefs

These are the designs as built. Update the brief when a design changes.

**Forge Peak**: the core. Obsidian ink, diamond, lime magma, gold.
- `forge` (craft): an obsidian anvil on a lime-magma dais, with an S hallmark. The Send diamond floats and turns above it on a lime beam, a trip hammer hangs from a gold-banded post, and Sendy the forge-keeper stands at the front. Idle: the diamond turns and floats, the magma glows, embers rise. Hover: the hammer slams down and sparks burst.
- `lab` (mint): a dark-glass bell jar over a round workshop. Inside, a lime pocket diamond turns on a lathe against a cutting wheel. Outside: a copper chimney puffing lime smoke, a bubbling flask, and a tray of finished pocket diamonds. Idle: the gem turns and bubbles rise. Hover: the lathe and wheel race and sparks fly.
- `crown` (vote): a marble hall whose roof is a giant gold crown, topped by the turning diamond. The "two-step crown" is a crown on a velvet cushion, on a two-step plinth at the end of the carpet. Idle: the jewels glint. Hover: the crown lifts off its cushion.
- `ledger` (vault): a riveted steel bank that is mostly vault door, with a spoked gold wheel. A hopper and chute carry a $SEND coin and an ETH gem in, a faucet drips $SEND into a cup, and a $SEND coin spins on the roof. Idle: the coin spins, coins slide in. Hover: the wheel spins and the roof coin hops.
- `watchtower` (oracle): a slim obsidian tower whose cabin is one giant eye. The searchlight beam comes out of the eye, a red siren sits on top, and a console of pause levers stands at the foot. Idle: the beam sweeps and the eye blinks. Hover: the siren pulses and a lever flips.
- `chronicle` (time): a marble clock tower with two gold faces, a pendulum behind a tall glass window, and a bell in an open belfry. Idle: the second hands tick and the pendulum swings. Hover: the bell rings.
- `codex` (oracle): a library whose roof is an open book bound in lime, with one page standing mid-turn. Idle: the page flutters and glyph sparks rise. Hover: the page turns over the spine.

**The Kingdom**: royal violet, gold, warm stone and timber, fantasy.
- `hero` (mint): a guild hall whose gable front is one tall glowing portal where a new hero stands. A gold mint star sits on the gable, three class banners (sword, dagger, staff) hang on the long wall, and a pot of $SEND waits by the steps. Idle: the portal glows and sparkles. Hover: the hero walks out.
- `heroDrop` (mint): a summoning circle of crystals with a beam of light under a floating gold mint star, and a lectern holding the allowlist scroll (ticked, sealed with the S). Idle: the beam pulses and rings rise. Hover: a hero rises in the beam.
- `train` (battle): a sand yard round a big target dummy, with a striped tent, a campfire and a floating heart (rest heals), a meditator under a floating mana orb (meditate), and a weapon rack. Idle: the dummy rocks, the heart rises, the orb floats. Hover: the dummy is whacked.
- `quest` (earn): a castle gate whose banners show a $SEND coin and a gem (the two kinds of quest), a road with a map route, a quest board of posters, and a reward chest. Idle: torches, pennants, a coin hops on the chest. Hover: the portcullis lifts.
- `monster` (battle): a horned cave mound with a fanged maw, blinking eyes, nostril smoke, bones, a glinting hoard and a luck meter. Idle: the eyes blink and smoke puffs. Hover: the jaws shake.
- `arena` (battle): a colosseum where two heroes fight over a $SEND coin on a pedestal, with a crowd in the seats and flags on the rim. Idle: the fighters trade lunges. Hover: the crowd jumps.
- `treasure` (vault): a treasure-chest building with a vault-wheel lock, its lid ajar over the hoard, and an altar where three shards feed one orb (the trade-up). Idle: the gems twinkle and the shards stream. Hover: the lid lifts and treasure rises.
- `equip` (battle): an armoury under a plumed helmet dome, with a seven-slot gear rack on its wall and an armour stand out front. Idle: the plume sways. Hover: the helmet hops onto the stand.
- `shop` (market): a general store crowned by a giant potion bottle with a price tag on its neck, a striped awning over a potion counter, and a bottle shelf. Idle: the tag swings and the potion bubbles. Hover: the door opens.
- `craft` (craft): a smithy with a tall chimney, a smith hammering at the anvil, a cauldron of brew and a recipe lectern. Idle: the hammer strikes and sparks fly. Hover: the hammer races and sparks burst.
- `treasureDrop` (earn): a sky dock with a $SEND balloon and Sendy in the basket, and crates floating down on parachutes to a landing mark. Idle: the balloon bobs and a crate drifts down. Hover: more crates drop.

**Send Valley**: lime farmland, teal and cream town, gold, the river.
- `amm` (swap): the Send DEX water mill. A mill on its pond turns a gold-rimmed wheel with a $SEND hub, and in front a giant brass balance holds $SEND coins on one pan and ETH gems on the other. Idle: the wheel turns and the beam rocks. Hover: the pans tip hard, a coin hops one way and a gem the other.
- `twap` (oracle): an observatory tower with a clock, and a telescope watching a floating $SEND coin and ETH gem. Beside it, a price board where a smooth lime TWAP line runs through the jagged spot price. Idle: the telescope sweeps and the line glows. Hover: a snapshot flash.
- `referral` (social): an inn at a crossroads whose sign is a speech bubble with a chain link, with a signpost of arrows to friends and a friend's mailbox. A line of $SEND coins rolls from the inn door to the mailbox. Idle: the coins roll. Hover: the mailbox flag pops up and a letter rises.
- `revenue` (earn): a well in a round basin where ETH gems bubble up, under a roof with an epoch hourglass. Idle: the gems rise and the hourglass flips each epoch. Hover: the bucket comes up full of ETH.
- `pol` (vault): a dam holding a reservoir of liquidity with $SEND and ETH afloat. A hopper feeds $SEND into it, and the sluice is a round vault door. Idle: coins drop into the hopper and the spillways flow. Hover: the vault-door sluice swings open and water gushes.
- `feeRouter` (swap): a round stone grain mill with no water wheel. A chute from a trestle bin pours $SEND into a gold hopper over the millstones, and three chutes carry coins into lime, blue and gold carts (stakers, protocol liquidity, treasury). Idle: coins stream down the chutes. Hover: the millstone races and the sorted coins pop.
- `staking` (lock): a jade pagoda behind a torii gate chained shut with a padlock, with the lime veSEND crystal as its spire. Idle: the crystal pulses. Hover: the chains rattle and the crystal flares.
- `farm` (earn): a gold barn and a lime-domed silo beside rows of crops whose fruit are $SEND coins. Idle: the coin crops bob. Hover: the coins pop.
- `gauge` (vote): a town hall whose tower carries a giant gauge dial of pool sectors, with a ballot box on the steps. Idle: the needle wobbles. Hover: the needle swings and a ballot drops in.
- `bribe` (vote): a crooked tavern with a mug sign. Round the side, a hooded figure at a shady door holds out a bag of $SEND toward a ballot box. Idle: the bag jiggles and the eyes blink. Hover: the bag hops onto the ballot box.
- `grant` (vote): a council rotunda crowned with a giant lime tick. A checklist scroll of milestone ticks hangs in front, and a funding pot of $SEND pays out to a row of milestone flags. Idle: the scroll sways and a coin rolls to the next flag. Hover: the milestone flags pop.
- `bounty` (social): a neon billboard with a meme poster, a prize rosette and $SEND reward coins, a megaphone on top, a hanging reward bag and an entry box of memes. Idle: the bag sways and the megaphone pings. Hover: the poster shakes.
- `drop` (launch): a gallery showing one collection's PFPs, the last behind a reveal curtain, with a rooftop pad where a rocket carries a framed picture. Idle: the flame flickers. Hover: the rocket lifts and the curtain drops.
- `premium` (time): an ink club with lime neon, a neon hourglass, a velvet rope and a $SEND/ETH pass stand. A giant day-pass calendar sits on the roof between searchlights. Idle: a calendar page flips and the beams sweep. Hover: the rope opens.
- `curve` (launch): Sendy on a hazard-ringed pad beside a gantry, fed by a bonding-curve rail that climbs steeper and steeper as $SEND coins ride it up to a graduation star. Idle: coins climb and the flame flickers. Hover: lift-off.
- `ladder` (lock): a lighthouse whose lamp is a spinning $SEND coin, with a chained and padlocked door. A ladder of padlocks grows with lock length, and a shared pot sits at its foot. Idle: the beams sweep and the coin spins. Hover: the chains rattle.
- `nftLoan` (lend): a bank with a deadline clock in its pediment, a teller window where an ETH gem comes out, and a gilded cage holding the hero card as collateral. Idle: the clock ticks and the gem hops. Hover: the window flap opens.
- `uri` (oracle): a museum crowned with a fan of giant on-chain cards, with a magnifying lens reading a card in a case. Idle: the cards sway. Hover: the cards fan out.

**The Frontier**: a neon boomtown. Adobe, weathered boards, tin and red rock, with pink and cyan neon and a lime accent.
- `vesting` (time): a giant hourglass with lime $SEND sand still to vest above a gold vested heap, over an orchard. Its coin trees go from a bare sapling at the cliff to a big tree, with a claim basket. Idle: the sand falls, lime coins ripen to gold and one drops into the basket. Hover: the tree shakes and coins rain.
- `airdrop` (earn): a tall tower carrying a lime $SEND tank whose hatch drops parachuting $SEND coins onto a lime landing target, beside a Merkle claim board. Idle: parachutes drift down. Hover: a burst of them out of the hatch.
- `lockVault` (lock): the vault is a giant padlock, with a steel shackle over the roof and double doors crossed with chains under a padlock. A calendar tag in the shackle counts down. Idle: the tag sways and the date flips. Hover: the chains rattle and the padlock swings.
- `rugEscrow` (vault): a glass safe holding a launch's $SEND and its rocket, paying out down a chute into a team cart. Beside it are a promise scroll with ticks and a rolled rug chained so it can't be pulled. Idle: a coin rolls out. Hover: the safe door opens.
- `sequencer` (oracle): a radio mast with a lime status beacon on top and a dish, and transactions queueing in order at the shack (up and down lamps). Idle: ping rings. Hover: the beacon flashes.
- `lending` (lend): a boomtown bank with a temple false front and a health gauge on its roof. $SEND goes down a chute into the teller window, and ETH comes out down another. Idle: coins stream in and out, the needle wobbles. Hover: the grille rolls up.
- `harvest` (earn): a silo with a conveyor carrying coins back up into it, and a harvester working rows of coin crops. Idle: the conveyor runs. Hover: the harvester shakes.
- `feeLocker` (lock): a locker house whose LP bottles sit behind glass and a padlock, under a lime neon ∞ (locked forever). A trough pays fees into five mailboxes. Idle: coins stream out. Hover: a locker door opens.
- `crier` (social): a bandstand with a giant megaphone on its roof and the crier on a soapbox out front; news sheets fly up. Idle: the sheets rise. Hover: the megaphone shakes and sound rings spread.
- `lendVault` (lend): a giant glass jar heaped with ETH gems on a teller's plinth. Three funnels pipe depositors' ETH in (the pool), a teller window pays a gem out, and a borrower's NFT hangs chained and padlocked from a crane as collateral. Idle: gems slide down the pipes. Hover: the lid pops and the NFT swings.
- `restaking` (earn): a round shrine ringed like a planet by a rail of $SEND coins that circle it, with the padlocked veSEND relic glowing on its altar. Idle: the ring turns. Hover: it races.
- `stream` (earn): a water tower (an ETH gem on top, a ticking clock on the tank) pours into a raised sluice where ETH gems flow second by second. Spouts pour each share into a row of padlocked veSEND pails (the positions). Idle: the gems flow. Hover: the flow surges.
- `market` (market): the Send Marketplace (2026-12-04: the seven markets under one roof), on the 2D map the Bazaar's drawing: a big striped tent and a small cyan one, with framed NFTs hanging from a display rail at fixed prices and a referral arrow paying a $SEND coin. Idle: the bunting and flags wave. Hover: the frames swing.
- `aggregator` (swap): a compass tower above a fork in the road. Left goes to the market's balance of $SEND and ETH, right to the rocket on its bonding curve, and the signpost lights the cheaper route. Idle: the needle hunts. Hover: it spins and settles on the best route.
- `stats` (oracle): a hall whose roof is a giant bar chart rising toward the back, topped with an ETH gem and a $SEND coin, with a pie-chart sign and a neon line chart. Idle: the bars beat. Hover: the bars jump.

**Send Town**: SendRH.com's home, where people meet. Ink paving with the site's lime grid; cream, ink glass and dark steel; lime neon and gold trims, pink for hearts and reactions.
- `idoffice` (id): a cream civic office crowned by a giant Send ID card (a member's photo, a gold chip, the number as bars, a lime header and a lime hologram with the S). A queue rope leads to the door under a lime awning, a ticket machine hands out queue tickets, five wallets hang on the side (up to five linked) and a gold mailbox takes invites. Idle: the hologram shimmers and a ticket rises. Hover: the card pops and a gold verified tick appears.
- `power` (earn): a giant Send Power meter: a dark glass column rising from a lime bulb with the S, filled with lime power, ringed in gold level bands and crowned by a lime lightning bolt. A podium of the top three stands at its foot (the boards), a check-in calendar with a tick beside it, and a boost stack of three chevrons on its post. Idle: the power breathes up and down (`anim-power-fill`). Hover: the bolt pops, sparks rise and the winner hops.
- `wall` (social): a giant feed screen stood on its end like a phone, on a stage: a lime tab bar (Top lit, then New and Following), posts with avatars, lines and hearts, a lime neon edge, hearts and rockets floating off its side, and a composer lectern with a lime post button where two members look up. Idle: the feed scrolls up one post at a time (`anim-wall-feed`, four posts a cycle) and reactions rise. Hover: a burst of hearts and the post button pops.
- `plaza` (social): a round paved plaza under festoon lights in lime and gold: a two-tier fountain whose lime statue of a member, arms up, holds a gold follow badge (+); water arcs into the basin; friends sit and chat on benches; a watchlist board of gold stars; a Conviction Play pedestal with a $SEND coin and a rising arrow. Idle: the water flows and the gold bulbs twinkle (in steps, `anim-plaza-twinkle`). Hover: the + pops and hearts rise. On the map it stands in the middle of the round stone square where the avenues meet.
- `halls` (social): three gabled halls in a row, one community each, roofs in lime, ETH blue and pink, with banner poles in front whose banners carry a $SEND coin, an ETH gem and a frog coin. Ten holder lamps run along the cornice, seven lit (a community goes live at ten verified holders). Idle: the banners sway and the lit lamps blink (`anim-halls-lamps`). Hover: the banners swing and the last three lamps light.
- `squads` (social): a clubhouse with a lime team roof and a gold corner tower flying the squad's lime S flag, a lime shield crest over the door, a scoreboard of squad points on the side, a gate padlocked for good (gates are fixed) and three members in matching lime shirts. Idle: the flag waves and the score bars beat. Hover: the crest pops and the members hop.
- `forum` (vote): an amphitheatre: stone tiers in a half bowl full of members under a colonnade, and a stage with a rostrum between two ballot urns, lime for the first round (one dot) and gold for the second (two). Idle: ballots drop into the urns. Hover: the crowd cheers (hops) and a tick pops over the second urn.
- `calls` (oracle): a trading floor in a cream temple front with an LED ticker across its frieze, a chart board on the roof where lime candles climb toward a gold X ladder (three rungs, more dots up each), a trading bell, and a big lime Send It button on a pedestal. Idle: the ticker runs and the last candle beats. Hover: the arrow shoots up the chart and the bell swings.
- `memes` (swap): market stalls under lime and pink striped awnings, their counters lined with glass jars of frog, dog and cat coins, crowned by a giant coin jar; a faucet drips test coins into a pail and a swap sign stands on its pole. Idle: a coin drips from the tap and the top coin turns. Hover: the swap sign spins and coins hop from jar to jar.
- `arcade` (games): a giant slot machine as the building: a plum cabinet under a gold marquee arch of chasing lime and pink bulbs, three reels (the $SEND coin, the rocket, a lucky seven) on a red payline, buttons, a coin slot, a tray of $SEND, a lever with a red ball and a player on a stool. Idle: the bulbs chase in steps (`anim-arcade-chase`) and the reels roll on a symbol (`anim-arcade-reel`). Hover: the lever pulls (`act-arcade-pull`) and the reels spin fast.
- `ghosts` (games): a crooked violet museum with a mansard roof, dormers and a leaning tower with a ghost weathervane; arched windows glow lime with friendly ghosts peeking out, a ghost floats in a glass case out front, ghost portraits of the collection hang on the side and more ghosts drift round the roof. Idle: the ghosts bob and the door glows. Hover: a ghost rises out of the door and the drifting ones hop.
- `lodge` (vote): a timber watch-house with a green gable roof, a lookout tower whose lime lantern beam sweeps the town, a gold sheriff's star on the gable, a strike board (two red strikes, one slot to go), a curtained window (hidden posts) and a giant gold gavel on its sound block. Idle: the beam sweeps and the lantern glows. Hover: the gavel lifts and bangs (`act-lodge-bang`) and the strike board shakes.
- `season` (earn): Season Hall, the seasons module's home in the heart of the hub, on the avenue below the plaza. A cream hall carries the season-pass track on its side (thirteen lights: lime for the weeks gone, the next one blinking, a gold star at week 13); two ink podium steps with lime neon edges rise from its roof to a giant gold trophy cup with a $SEND coin on its bowl. Out front, a plinth shows the week's item (a pink party hat, floating) and a stack of $SEND stands for the season pot. Idle: the next week's light blinks (`anim-season-next`, in steps), the cup glows and glints, the hat floats and the pennant waves. Hover: the cup jumps (`act-season-cup`) and confetti shows over it.
- `kiosk` (oracle): a round info booth with a lime dome and a lime info sign, posters of the site's tools round its drum (the scanner's lens, the tracker's radar, the market's bars, a chart), and a tall signpost whose lime arrow, carrying the Send rocket, points east off the map to SendRH.com over a gold name board. It stands on the town's east edge. Idle: chevrons run along the arrow (`anim-kiosk-chev`). Hover: the arrow pushes east (`act-kiosk-go`).

**Sendling Isle** (`b-sendlings.js`): the player's own character on the chain, a toy district on Send Town's ground. The isle is Send Town's ink paving with the lime grid inside a gold coast, lit by lime street lamps; its buildings are toys: plastic in the tint packs' candy colours (Grape Fizz, Bubblegum Pop, Mint Leaf, Sky High, Tangerine, Orange Soda), cream card, cork and wood, with lime and gold for Send. Sendlings appear as Sendy's rocket-egg in a tint pack's colour (`sendling()`), never lime (lime is Sendy's own). Eight places in two streets of four; each is its module's home (the place id is the module id), except the Pocket (module `sendlingPocket`) and the Loom (the wardrobe's owner desk).
- `sendling` (mint): the Hatchery, a giant bubblegum Toy Box with a lime ribbon, its lid thrown open behind it, and a Grape Fizz Sendling bouncing out on a spring. The ten choices a box shows wait as capsule eggs in its side window; sealed gift boxes are stacked by the side and a $SEND stack (Fuel) stands out front. Idle: the Sendling bobs and a pat's heart rises. Hover: it pops higher (`act-sendling-pop`) and a level-up star shows.
- `wardrobe` (market): the Fitting Room, a giant mint wardrobe with a cream crown and a Grape Fizz top hat on its roof. Its left door is swung wide on a rail of outfits in the tint packs' colours; the right door is a tall oval mirror; drawers with gold knobs run down its side; a $SEND price tag hangs from the crown and a grey Sendling dummy models a party hat out front. Idle: the outfits and the tag swing, the party hat floats. Hover: the top hat hops and tips (`act-wardrobe-hat`).
- `pocket` (vault): the Pocket, a small cream stall under a Grape Fizz gable behind a big ink toy chest banded in gold with a gold lock plate. ERC-20s (a $SEND coin, a gold coin, a mint gem) drop in through its lid, and a Sky High Sendling, its holder, hops beside it. Idle: the tokens fall (`anim-pocket-coins`). Hover: the lid lifts (`act-pocket-lid`).
- `loom` (craft): the Loom, a cream weaving shed under a Tangerine gable, a toy loom frame out front with a mint beam and a pink-and-lime warp, and on the shed wall a card of the sixteen slots (ten Grape Fizz, six pale spares, the two hands ticked lime together: a kind that fills both). Idle: an Orange Soda shuttle crosses (`anim-loom-shuttle`). Hover: a finished gold top hat lifts off the frame (`act-loom-made`).
- `workshop` (craft): the Toy Workshop, a sky-blue toy factory under a tangerine sawtooth roof whose glazing is lit, with a chimney puffing and a giant spring (a Spring Core) on the roof holding up a bubblegum Capsule Egg. A lavender recycling bin takes an old toy up its chute at the side, and a hammer builds a new toy on the workbench out front. Idle: the egg rocks, the smoke rises, the toy rolls up the chute, the hammer strikes. Hover: the egg pops up (`act-workshop-egg`) and sparks fly off the bench.
- `prizeDraw` (games): the Prize Booth, a fairground stall (a cream counter in bubblegum stripes under a pink hipped canopy with a scalloped valance) with a giant six-sided raffle drum of tickets turning on its roof and a crank at its side; gift-box prizes and a $SEND stack sit on the counter. Idle: the drum turns and a ticket floats up. Hover: the drum races and confetti shows.
- `rally` (earn): the Rally Stadium, a round lavender race track with white lanes and a green infield, two grandstands of fans in an L behind it, and high over the back corner a scoreboard of three bars (Shine in gold, Friendship in pink, XP in lime) under a star, a heart and a star. Three Sendlings race round the track; a three-step podium at the front corner holds the winner, with a $SEND stack (the pot) and a chequered flag by the start. Idle: the racers bob along, the bars beat, the flag waves. Hover: the winner hops and confetti shows.
- `rental` (lend): the Buddy Board, a cream rental office under a lavender gable, fronted by a giant cork notice board on two posts, taller than the roof, with listing cards pinned up (each a little Sendling with a price dot). A pie sign of the Fuel split (lister, renter, partner) stands on the roof, a key hangs by the door, and two Sendlings out front wave each other over. Idle: two cards and the key swing, the second Sendling hops. Hover: a card pops and the Sendling walks over (`act-rental-go`).

## 5. Motion

Every animation is a CSS class on a `k.g(cls, fn, { st })` group. The keyframes live in
`ART_CSS` (`buildings.js`), and a building can add its own with a `css` string on its
def (prefix the class with the building id, for example `.anim-amm-wave`, and build
hover rules with `hot(sel)` from `style.js`).

**Idle (`anim-*`)**, always running while the building is on screen:

| class | motion | use it for |
| --- | --- | --- |
| `anim-spin`, `anim-spin-r`, `anim-orbit` | rotate about the group's centre (9 s; orbit 14 s) | wheels, rings of coins, a lathe. Put `k.pivot(cx, cy, r)` in the group so its centre is the hub |
| `anim-tick` | 60 steps a minute | clock hands (use a pivot) |
| `anim-needle` | a hunting needle | dials, compasses (`k.dial` does it) |
| `anim-tip` | rock ±7° | balance beams, scales (use a pivot) |
| `anim-swing` | pendulum from the top | signs, bells, pendulums, hanging bags |
| `anim-sway`, `anim-flag` | gentle sway, flag ripple | trees, banners, flags |
| `anim-bob`, `anim-float` | up and down 6 px / 3 px | balloons, floating gems |
| `anim-hop` | squash, jump, land | coins hopping, critters |
| `anim-rise` | float up and fade | bubbles, coins out of a well, news sheets |
| `anim-drop` | drift down swaying and fade | parachutes, falling fruit |
| `anim-roll` | slide by `--rx`/`--ry` and fade | coins rolling along a chute (set `--rx`/`--ry` in `st`) |
| `anim-fall` | step down 4 px at a time | price boards, sand in an hourglass |
| `anim-flow`, `anim-stream` | dashes run along a path | water, and coin streams (a round-capped dashed stroke reads as coins) |
| `anim-pulse`, `anim-beat` | grow and shrink, bars that pump | crystals, charts |
| `anim-twinkle`, `anim-glow`, `anim-ping` | sparkle, breathe, radar ring | glints, neon, beacons |
| `anim-coinspin` | a coin turning on its edge | the coin on a roof |
| `anim-blink`, `anim-shake`, `anim-flicker`, `anim-smoke`, `anim-hammer`, `anim-sweep` | eyes, jitter, flame, smoke, a striking hammer, a sweeping beam | as named |

**Hover (`act-*`)**: these play only while the building is hovered or focused (or its
scene header is hovered). Use `act-hop`, `act-tip`, `act-spin`, `act-pop`, `act-shake`,
`act-rise`, `act-open` and `act-swing`. `act-show` is hidden until hover and `act-hide`
hides on hover. To make an idle part race on hover, give one group both classes, for
example `anim-spin act-spin`.

**Budgets and rules**:
- At most 8 `anim-*` groups and 4 `act-*` groups per building, at least one of each.
- Animate small groups only, with transform and opacity. A glow that pulses has to be
  small: a pulsing 100-unit glow repaints a big area every frame. Lights that blink or
  chase (bulbs, lamps) go in steps (`steps(1, end)`): they repaint a few times a second,
  not sixty.
- About 340 SVG elements per building at most (`check-art.mjs`).
- Reduced motion (`prefers-reduced-motion`, or `html.motion-off`) switches every
  `anim-*` and `act-*` off. Your building must still read as a still picture.
- A building only animates where you can see it: close up (`LIVELY` in `world.js`), with at
  most 40 in view, or while it's pointed at, focused or has something ready. Everywhere else
  it's part of the land's picture (`towns.js`), drawn still. A move of the map has to hold
  60 fps on a phone.
- Never put an animated element inside a `<use>`: the reduced-motion switch can't reach
  inside it.

### Kit traps (learned building the 56)

- A shape inside a `k.g()` group always gets the thick outline, even with `{ ns: true }`: `ns`
  only removes the thin edge. Use `{ nol: true }`, or draw the detail inside `k.flat()`.
  A group opened inside `k.flat()` still collects its own outlines.
- An animated group's outline is drawn inside the group, so it moves with it. The
  scaffold and ruin ghosts include every group's silhouette except `act-show` groups
  (they only appear on hover).
- `k.chain` with links bigger than about 6 units merges its outline into a dark band. Use
  small links, or a slim local chain over a face.
- `k.neon()` and a glowing tube add one animated class per stroke pass. Wrap a whole sign
  in a single `k.g("anim-glow", …)` instead, to stay inside the budget.
- Something that turns in a wall's plane, such as a vault wheel or a clock hand, needs to
  be drawn in that plane and skewed with it. `onFace` / `turner` in `b-forge.js` do this.
- To check an idle loop or a hover act frame by frame, seek the animations instead of
  pausing them (a paused headless page can leave parts unpainted). The artists' scrubber
  pages do this: `playbackRate = 0.0001`, then set `currentTime`.

## 6. Districts

A building keeps the materials of the group it was drawn in, wherever it stands on the map.

| group | ground (tile top) | materials | accents | sky and props |
| --- | --- | --- | --- | --- |
| Forge Peak | slate `#46505c`, lime magma cracks | obsidian, steel, glass, marble | lime, diamond, gold | twin ice peaks, crystals, lime-veined terraces |
| The Kingdom | grass `#74ad48` | warm stone, timber, plaster | royal violet roofs, gold, red banners | castle hills, pines, cottages, banners |
| Send Valley | lime grass `#93c83f` | cream plaster, timber, teal and lime roofs | gold, lime | the river, fields, a windmill, round trees, boats |
| The Frontier | rose sand `#e8b18a` | adobe, boards, tin, red rock | neon pink and cyan, lime | mesas, cacti, wind pumps, neon lamps, trestle bridges |
| Send Town | ink paving `#4a5142` with the site's lime grid | cream, ink glass, dark steel, timber for the lodge, violet for the ghosts | lime neon, gold, pink for hearts | neon streets (dark asphalt between lime curbs), the round plaza, lawns, planter trees, stalls, billboards, lime lamps, a gold-rimmed coast, lime-and-gold trestle bridges |
| Sendling Isle | Send Town's ink paving `#4a5142` and lime grid | toy plastic in the tint packs' candy colours, cream card, cork, wood | lime neon, gold | a gold-rimmed ink coast, the same neon street and lime lamps as Send Town, azalea and boxwood bushes |

## 7. The map around the buildings

- **The layout is the 3D world's.** Every position comes from Sendy Universe's own layout
  code: `node tools/universe-map.mjs` (from `game/`) writes it to
  `public/meta/universe-map.json`, and `universe.js` reads that. Nothing is placed by hand
  here, so the map can't drift from the world: change the world, run the tool, and the map
  follows (`meta/test/universe-map.test.mjs` fails until you do). 8 units are a meter; up is
  the 3D world's -z.
- **What's on it**: the round land with the Crystal Palace in its middle and the Flower of
  Life's roads, the eight districts, every building, the nine stadiums; the sea with the
  race track, the Colosseum, Skate Island and the jet ski course; the mountains with their
  lodges, lifts and trails; the Spire, the Quadlands; the moon, where it is right now. What
  only the owner can open stays off it.
- **The land** (`terrain.js`) is two SVG pictures: far (the shapes) and near (what grows
  there, the lamps). Nothing in them moves; moving things go in `life.js`.
- **The sheets** (`sheets.js`): the browser would draw an SVG again at every step of a zoom,
  so the pictures are drawn onto three canvases instead (the whole world, the land, the view
  in full sharpness), which only slide and scale while the map moves and are drawn sharp
  again when it rests. A worker writes the SVG.
- **Ambient life** (`life.js`) is small HTML sprites inside the camera, each animated with
  transforms on the compositor: cable cars, chairlifts and riders, race cars, jet skis,
  boats and dolphins, carts on the roads, friends in twos and threes, clouds, birds and
  Sendy's fly-bys. Each shows from the zoom where there's something to see of it, and stops
  off screen.
- **Labels** stay in the screen-space layer (`world.js`) at a fixed size. Each shows from the
  zoom where there's room for it, the most important first (`names.js` works that out for
  the names' own sizes), so no two overlap at any zoom. `life.js` gives each label
  `data-fam`, and the label's cap takes the family color.
- **Ready** buildings (the gold badge, `badgeOf`) get `.is-ready`: a gold beacon of
  light on their tile, a pulsing ground ring, and a ripple on the badge.
- **Day and night** come with the 3D world's sun (`meta/sun.js`: the player's own clock;
  `?hour=22` pins it). `world.dataset.phase` is dawn, day, dusk or night. At night the land is
  drawn darker, window halos (`.lit`) brighten, lamps glow, and the motes turn into lime
  fireflies.
- **The Starter Pass's map themes** are a filter and a wash of color over the land
  (`THEMES` in `sheets.js`), never over the buildings.

## 8. Adding a building (checklist)

1. Pick its category, from what the player does there. Add it to `CAT_OF`.
2. Write its brief in §4: the silhouette, the idle loop and the hover act.
3. Draw it in the district's `b-*.js`: `name`, `region`, `concept`, `size`, `plate`,
   `mass`, `wall`, `body(k)`. Leave the tile's left corner clear for the signpost.
4. Give it a place in the 3D world (`meta/layout-spiral.js`), then make the map's file again
   (`node tools/universe-map.mjs`) and regenerate `fit.js` (`fit.mjs write`).
5. Check it at 512, 230 and 120 px, with idle and hover, at day and at night.
   Run `check-art.mjs` (a building with no "before" bounds gets the budget of the realm's
   big ones, 216 × 244 units before the margins). On the map, check that it doesn't stand on
   its neighbor or a road, on desktop and on a phone.
6. A building that is one of several places on one module (Send Town's) names that module
   in its `LOCATIONS` entry (`mod`); `moduleOf`, `stateOf` and `placeOf` read it.
