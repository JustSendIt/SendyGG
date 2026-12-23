// The Sendlands' words: what each region means, every skill's lessons and quizzes, and the quests. Pure data, read by
// citadel-catalogue.mjs into game/public/meta/citadel-catalogue.json (realm/citadel/SPEC.md "Lessons and quests").
//
// The lessons are the point of the land: each skill teaches a real crypto idea by doing it, and the quizzes check it.
// Keep them true and plain: no price talk, no promises, nothing that reads as financial advice. A quiz answer is the
// index of the right choice.

/** A region's lesson: the virtue its Noise tests, and what the Sage says about it. */
export const REGION_LORE = {
  citadel: { name: 'The Citadel', virtue: 'Presence', line: 'The Send Flame burns in every hero. Out there, the Noise tries to make you forget it.' },
  meadows: { name: 'Genesis Meadows', virtue: 'Patience', line: 'A seed planted today feeds you next season. Nothing real grows in a hurry.' },
  lakes: { name: 'Liquidity Lakes', virtue: 'Flow', line: 'Water finds its level. Hold loosely, give and take in balance, and you will not drown.' },
  hashrock: { name: 'Hashrock Hills', virtue: 'Discipline', line: 'Proof is work. Strike after strike, the hill gives way to the one who keeps going.' },
  whisperwood: { name: 'Whisperwood', virtue: 'Discernment', line: 'The sweetest voice in the wood is often the one that wants your keys. Look twice.' },
  gorge: { name: 'Bridgewater Gorge', virtue: 'Trust', line: 'Every bridge asks you to trust what holds it up. Know what holds it up.' },
  spires: { name: 'The Ledger Spires', virtue: 'Integrity', line: 'What is written in the ledger cannot be unwritten. Live so the record is one you are glad of.' },
  dunes: { name: 'Mirage Dunes', virtue: 'Clarity', line: 'The oasis that is always one dune away is a mirage. Want what is real.' },
  ruins: { name: 'The Rug Ruins', virtue: 'Resilience', line: 'These stones were promises once. Learn from what fell, and build better.' },
  mire: { name: 'The Fomo Mire', virtue: 'Stillness', line: 'The more you thrash, the deeper you sink. Be still, and the ground finds you.' },
  peaks: { name: 'Greed Peaks', virtue: 'Gratitude', line: 'Every summit has a higher one behind it. Enough is a place you choose to stand.' },
  reef: { name: 'The Abyssal Reef', virtue: 'Courage', line: 'The deep is dark, not evil. Go down with a light and a plan, and come back up.' },
  void: { name: 'The Void Edge', virtue: 'Self', line: 'At the edge of everything waits the one you have been fighting all along: yourself.' },
};

/**
 * Every skill's lessons (two cards, each with a quiz of two questions). `learn` objectives name them
 * `${skill}.${n}`. Cards are short: three or four plain sentences.
 */
export const LESSONS = {
  attack: [
    { title: 'Timing beats force', text: 'A blow that lands at the right moment does more than a wild flurry. Watch the tell, wait for the opening, then commit. Markets reward the same patience: acting on a plan, not on a feeling.',
      quiz: [['When is the best time to strike a Glitch that is winding up?', ['While it winds up', 'Right after its attack misses', 'Whenever you can'], 1],
        ['What turns a hit into a riposte?', ['A perfect parry first', 'Mashing the attack key', 'A higher level'], 0]] },
    { title: 'Know your weapon', text: 'A heavy blade hits hard but swings slow; a light one is quick but shallow. Pick the tool for the fight in front of you. In crypto too, every tool has a cost and a purpose: learn it before you use it.',
      quiz: [['A heavy weapon is…', ['Fast and light', 'Slow but staggering', 'Always best'], 1],
        ['Before using a new tool, you should…', ['Learn what it does and what it costs', 'Use it with everything you have', 'Copy whoever is loudest'], 0]] },
  ],
  defence: [
    { title: 'Guard what matters', text: 'Your guard soaks a hit, but it costs stamina. A perfect parry costs nothing and staggers your foe. Defense in crypto starts with guarding your keys: nobody who asks for them is on your side.',
      quiz: [['What does a perfect parry need?', ['Guarding at the moment the blow lands', 'Holding guard all fight', 'A shield'], 0],
        ['Someone asks for your seed phrase to "verify your wallet". They are…', ['Support staff', 'Trying to steal it', 'A friend'], 1]] },
    { title: 'Risk only what you can lose', text: 'Walk past the walls carrying only what you would be fine dropping. Bank the rest in the Vault. The same rule keeps people whole in real markets: never risk what you cannot afford to lose.',
      quiz: [['What drops when you fall outside the walls?', ['Your banked items', 'Your pack', 'Your levels'], 1],
        ['A wise rule for any risk is…', ['Go all in', 'Risk only what you can afford to lose', 'Borrow to risk more'], 1]] },
  ],
  magic: [
    { title: 'Focus is power', text: 'Mana returns when you rest; spells cost it. A mage who spends everything at once is helpless when it matters. Attention works the same way: spend it on what you chose, not on every flashing light.',
      quiz: [['Where does mana refill fastest?', ['In a fight', 'Resting by a fire or in the Citadel', 'Running'], 1],
        ['A spell that splashes hits…', ['Only one foe', 'Foes near where it bursts', 'Nobody'], 1]] },
    { title: 'Elements and weaknesses', text: 'Fire Glitches fear frost, frost fears storm, storm fears fire, and the void fears light. Read your foe before you cast. Reading before acting is the oldest magic there is.',
      quiz: [['A fire Glitch is weak to…', ['Fire', 'Frost', 'Void'], 1],
        ['Before you cast at a new foe, you should…', ['Read what it is', 'Cast your biggest spell', 'Run'], 0]] },
  ],
  vitality: [
    { title: 'Rest is part of the work', text: 'Health returns at a campfire and inside the walls. Heroes who never rest fall at the worst time. Sleep, food and breaks are not weakness; they are how you last.',
      quiz: [['Where do you heal without potions?', ['By a campfire or inside the Citadel', 'In the Mire', 'Nowhere'], 0],
        ['Vitality grows from…', ['Every fight you survive', 'Banking', 'Bartering'], 0]] },
    { title: 'Know when to turn back', text: 'Low on health deep in the wilds? Go home, bank your haul, come back stronger. Walking away from a bad fight is a skill, in games and in markets.',
      quiz: [['Low health, a heavy pack, far from home. Best move?', ['Push on', 'Head back and bank', 'Drop your gear'], 1],
        ['Stopping a losing plan early is…', ['Weakness', 'A skill', 'Never needed'], 1]] },
  ],
  hashing: [
    { title: 'Proof of work', text: 'Bitcoin miners race to find a number (a nonce) that makes a block\'s hash start with enough zeros. Finding it takes enormous work; checking it takes a moment. That lopsided cost is what makes the chain hard to rewrite.',
      quiz: [['What does a miner search for?', ['A nonce that gives a hash with enough leading zeros', 'A password', 'A wallet'], 0],
        ['Why is a proof-of-work chain hard to rewrite?', ['It is secret', 'Redoing the work costs too much', 'Nobody can read it'], 1]] },
    { title: 'What a hash is', text: 'A hash is a fingerprint of data: change one letter and the fingerprint changes completely, and you cannot run it backwards to get the data. Chains link each block to the last by its hash, so tampering shows.',
      quiz: [['Change one letter of the data and its hash…', ['Changes completely', 'Changes one letter', 'Stays the same'], 0],
        ['Blocks are chained by…', ['Each one holding the previous block\'s hash', 'Glue', 'A company'], 0]] },
  ],
  farming: [
    { title: 'Staking and yield', text: 'Staking locks tokens to help run or secure a system, and pays a reward over time. Yield is never free: it comes from fees, from new tokens being issued, or from the risk you take on. Ask where it comes from.',
      quiz: [['Staking rewards come from…', ['Nowhere, they are free', 'Fees, new issuance or the risk you carry', 'Luck'], 1],
        ['A yield far higher than everywhere else usually means…', ['Free money', 'Higher risk, or a trap', 'A bug in your favour'], 1]] },
    { title: 'Compounding', text: 'Replant part of every harvest and the field grows each season. Small, steady gains compound into large ones over time. The enemy of compounding is pulling everything out the moment you feel nervous.',
      quiz: [['Compounding means…', ['Reinvesting gains so they grow too', 'Spending every harvest', 'Planting once'], 0],
        ['What breaks compounding most often?', ['Patience', 'Panic', 'Water'], 1]] },
  ],
  fishing: [
    { title: 'Liquidity pools', text: 'An automated market maker holds two tokens in a pool and keeps their amounts multiplied to a constant (x · y = k). Trade one in and the other comes out at a price set by the pool\'s balance. Anyone can add liquidity and earn a share of the fees.',
      quiz: [['In an x · y = k pool, buying lots of one token makes it…', ['Cheaper', 'More expensive', 'Free'], 1],
        ['Liquidity providers earn…', ['A share of trading fees', 'Nothing', 'Interest from a bank'], 0]] },
    { title: 'Depth and slippage', text: 'A big trade in a shallow pool moves the price a lot: that is slippage. Deep pools barely move. The biggest fish live in the deepest pools, and the same trade costs less there.',
      quiz: [['Slippage is worst in…', ['Deep pools', 'Shallow pools', 'Frozen pools'], 1],
        ['Splitting a huge trade into smaller ones usually…', ['Raises slippage', 'Lowers slippage', 'Does nothing'], 1]] },
  ],
  forging: [
    { title: 'Minting', text: 'Minting creates a new token on-chain. Every item in the Vault was minted from real play, and the chain caps how much a day can be. Supply that anyone can mint without limit is worth very little.',
      quiz: [['What makes Citadel items scarce?', ['Proof of Play and daily caps on minting', 'Nothing', 'A secret list'], 0],
        ['A token anyone can mint without limit is…', ['Valuable', 'Easily diluted', 'Rare'], 1]] },
    { title: 'Burning and value', text: 'Forging burns its inputs to make something greater. Burning removes tokens from supply forever. Value in the Sendlands flows upward: every higher tier holds the work of every tier below it.',
      quiz: [['Burning a token…', ['Removes it from supply', 'Copies it', 'Hides it'], 0],
        ['A Zenith tool is worth so much because…', ['It holds the work of every tool before it', 'It is shiny', 'Random'], 0]] },
  ],
  trading: [
    { title: 'Barter and value', text: 'Every item has a world value in Sparks: the work it took to make. A shop trades you an item for things worth at least as much. On the open Exchange, players set their own prices in SEND, and the market decides.',
      quiz: [['A shop barter needs you to give…', ['At least the value of what you take', 'Anything', 'SEND only'], 0],
        ['On the open Exchange, prices are set by…', ['The players', 'The Vault Keeper', 'The chain'], 0]] },
    { title: 'Cycles and FOMO', text: 'Markets move in waves of hope and fear. The Fear Of Missing Out pushes people to buy at the top; panic pushes them to sell at the bottom. A plan written when calm beats a decision made in a rush.',
      quiz: [['FOMO most often makes people…', ['Buy near a top', 'Buy near a bottom', 'Wait calmly'], 0],
        ['The best time to make a trading plan is…', ['In a panic', 'When calm, before you trade', 'Never'], 1]] },
  ],
  warding: [
    { title: 'Your keys, your coins', text: 'A seed phrase is the master key to a wallet. Anyone who has it owns everything in it. No real support person, game, or airdrop will ever ask for it. Phishers dress up as friends: check every link and every name.',
      quiz: [['Who should ever see your seed phrase?', ['Support staff', 'Nobody but you', 'A trusted website'], 1],
        ['A message says you won an airdrop: "connect and sign to claim". You should…', ['Sign quickly', 'Check where it really came from first', 'Send your phrase'], 1]] },
    { title: 'Red flags and approvals', text: 'An approval lets a contract move your tokens. Unlimited approvals to unknown contracts are a common way wallets get drained: revoke what you no longer use. A token whose owner can freeze, mint or tax without limit is a red flag.',
      quiz: [['An unlimited approval to an unknown contract is…', ['Safe', 'A risk worth revoking', 'Required'], 1],
        ['Which is a red flag in a token contract?', ['The owner can mint without limit', 'A fixed supply', 'Open, verified source'], 0]] },
  ],
  validating: [
    { title: 'Consensus', text: 'Validators check each block and agree on what is true, so no one party controls the ledger. Agreement needs most of them to be honest. The Byzantine Generals problem is how to agree when some may lie.',
      quiz: [['Validators exist to…', ['Agree on which blocks are valid', 'Sell tokens', 'Make blocks faster only'], 0],
        ['The Byzantine Generals problem is about…', ['Agreeing when some may lie', 'Battle tactics', 'Gas fees'], 0]] },
    { title: 'Finality', text: 'A block is final when it can no longer be undone. Until then, wait for confirmations before trusting a big payment. Rushing to act on an unconfirmed transfer is how double spends catch people.',
      quiz: [['A final block…', ['Can be undone any time', 'Can no longer be reversed', 'Is private'], 1],
        ['Before trusting a big incoming payment you should…', ['Wait for it to be confirmed', 'Spend it at once', 'Ignore it'], 0]] },
  ],
  bridging: [
    { title: 'Bridges between chains', text: 'A bridge moves value from one chain to another, usually by locking it on one side and issuing a matching token on the other. Whatever holds the locked side is a giant target: bridges have been among the biggest hacks in crypto.',
      quiz: [['Most bridges work by…', ['Locking on one side and issuing on the other', 'Teleporting coins', 'Printing coins'], 0],
        ['Why are bridges attacked so often?', ['They hold large locked funds', 'They are slow', 'They are new'], 0]] },
    { title: 'Layer 2s', text: 'A layer 2 runs transactions off the main chain and posts proof back to it, so they are cheaper and faster while the main chain keeps the final record. Robinhood Chain, where SEND lives, is a layer 2 on Ethereum.',
      quiz: [['A layer 2 makes transactions…', ['Cheaper and faster, settling to a main chain', 'Free and secret', 'Slower'], 0],
        ['Robinhood Chain settles to…', ['Ethereum', 'Bitcoin', 'Nothing'], 0]] },
  ],
  spirit: [
    { title: 'The breath', text: 'Breathe in for four, hold for four, out for six. A longer out-breath calms the body. A calm hero sees the tell, keeps the plan and makes fewer costly mistakes, in the wilds and in life.',
      quiz: [['Which part of the breath calms you most?', ['A long exhale', 'Holding forever', 'Breathing fast'], 0],
        ['A calm mind helps you…', ['Stick to your plan', 'Chase every rumour', 'Sleep less'], 0]] },
    { title: 'Gratitude and giving', text: 'Water a stranger\'s crop, rekindle a fire, help a new hero home. Giving costs little and builds a place worth living in. Gratitude for what you have is the end of the chase for more.',
      quiz: [['Spirit grows from…', ['Meditation and helping others', 'Hoarding', 'Fighting only'], 0],
        ['Gratitude for what you have…', ['Ends the endless chase for more', 'Makes you weak', 'Is pointless'], 0]] },
  ],
};

// quest objective helpers (SPEC.md "Quests": type + its own fields + n)
const talk = (npc) => ({ type: 'talk', npc, n: 1 });
const learn = (lesson) => ({ type: 'learn', lesson, n: 1 });
const kill = (monster, n) => ({ type: 'kill', monster, n });
const gather = (skill, n, tier = 1) => ({ type: 'gather', skill, tier, n });
const reach = (site) => ({ type: 'reach', site, n: 1 });
const craft = (item, n = 1) => ({ type: 'craft', item, n });
const meditate = (n = 1, site) => ({ type: 'meditate', site, n });
const build = (kind, n = 1) => ({ type: 'build', kind, n });
const chain = (kind) => ({ type: 'chain', kind, n: 1 }); // a Send Power kind earned on the practice chain since the quest began
const bank = (n = 1) => ({ type: 'bank', n });
const barter = (n = 1) => ({ type: 'barter', n });
const light = (n = 1, region) => ({ type: 'light', region, n });
// a station's work in a room (realm/citadel/rooms.js): its kind or id; `distinct`: n different stations of that kind
const work = (station, n = 1, distinct = false) => ({ type: 'work', station, n, ...(distinct ? { distinct: true } : {}) });

/**
 * The quests. kind: main (The Path of the Flame, in order), tutor, side, daily, chain. giver: an ANCHORS npc name or
 * a region's camp. rewards.xp: { skill: xp }; rewards.items: [[itemKey, n]] (banked through Proof of Play like any
 * loot); points: quest points; talent: talent points; title: a title the hero may wear.
 */
export const QUESTS = [
  // ——— The Path of the Flame ———
  { key: 'flame', kind: 'main', name: 'The Flame Within', giver: 'The Sage', region: 'citadel', level: 1,
    steps: [talk('The Sage'), learn('spirit.1'), meditate(1, 'citadel-shrine')],
    rewards: { xp: { spirit: 200 }, items: [['citadel_writ', 1], ['ration_1', 5]], points: 1 },
    intro: 'Every hero who comes to the Citadel carries a small flame. Out past the walls, the Noise will try to blow it out. Breathe with me first.' },
  { key: 'patience', kind: 'main', name: 'Seeds of Patience', giver: 'Farming Guild', region: 'meadows', level: 1, after: ['flame'],
    steps: [talk('Farming Guild'), learn('farming.1'), gather('farming', 5), kill('doubt_slug', 3), reach('meadows-shrine')],
    rewards: { xp: { farming: 400, attack: 150 }, items: [['sickle_1', 1]], points: 1 },
    intro: 'Doubt Slugs chew the young shoots in Genesis Meadows. Grow something, protect it, and wait. That is the whole lesson.' },
  { key: 'flow', kind: 'main', name: 'Find the Flow', giver: 'Fishing Guild', region: 'lakes', level: 3, after: ['patience'],
    steps: [learn('fishing.1'), gather('fishing', 5), kill('slip_duck', 3), reach('lakes-shrine')],
    rewards: { xp: { fishing: 500, defence: 150 }, items: [['rod_1', 1]], points: 1 },
    intro: 'The Shallow Pool teaches what the Deep Pool punishes. Learn how water balances, and the fish will come.' },
  { key: 'work', kind: 'main', name: 'Proof of Work', giver: 'Hashing Guild', region: 'hashrock', level: 5, after: ['flow'],
    steps: [learn('hashing.1'), gather('hashing', 6), kill('pebble_brute', 3), reach('hashrock-shrine')],
    rewards: { xp: { hashing: 600, attack: 200 }, items: [['pickaxe_1', 1]], points: 1 },
    intro: 'Nobody hands you a block in Hashrock Hills. You swing until the crystal shows its zeros.' },
  { key: 'discern', kind: 'main', name: 'Voices in the Wood', giver: 'Warding Guild', region: 'whisperwood', level: 10, after: ['work'],
    steps: [learn('warding.1'), kill('phisher', 5), gather('warding', 3), reach('whisperwood-shrine')],
    rewards: { xp: { warding: 900, magic: 300 }, items: [['lens_1', 1]], points: 1 },
    intro: 'Something in Whisperwood speaks with a friend\'s voice and asks for your keys. Learn to hear the lie.' },
  { key: 'keep', kind: 'main', name: 'Keep What You Earn', giver: 'Vault Keeper', region: 'citadel', level: 10, after: ['discern'],
    steps: [talk('Vault Keeper'), learn('defence.2'), bank(1), barter(1)],
    rewards: { xp: { trading: 600, defence: 300 }, talent: 1, points: 1 },
    intro: 'What you carry, you can lose. What you bank is yours on-chain, and nobody out there can take it. Bank your haul, then try a fair trade.' },
  { key: 'trust', kind: 'main', name: 'What Holds the Bridge', giver: 'Bridging Guild', region: 'gorge', level: 20, after: ['keep'],
    steps: [learn('bridging.1'), gather('bridging', 5, 2), build('bridge'), kill('toll_toad', 5)],
    rewards: { xp: { bridging: 2500, defence: 800 }, items: [['spanner_2', 1]], points: 2 },
    intro: 'Bridgewater Gorge is all broken spans. Mend one, and remember why the old ones fell.' },
  { key: 'integrity', kind: 'main', name: 'The Honest Ledger', giver: 'Validating Guild', region: 'spires', level: 30, after: ['trust'],
    steps: [learn('validating.1'), gather('validating', 6, 3), kill('fork_wraith', 5), light(1, 'spires')],
    rewards: { xp: { validating: 6000, magic: 2000 }, items: [['signet_3', 1]], points: 2 },
    intro: 'The Spires keep the record. Fork Wraiths would write two stories at once. Keep one true.' },
  { key: 'clarity', kind: 'main', name: 'The Mirage', giver: 'Trading Guild', region: 'dunes', level: 30, after: ['integrity'],
    steps: [learn('trading.2'), gather('trading', 4, 3), kill('fomo_hound', 5), reach('dunes-shrine')],
    rewards: { xp: { trading: 6000, attack: 2000 }, items: [['abacus_3', 1]], points: 2 },
    intro: 'Out in the Dunes every caravan swears the next oasis is the one. Find out which ones are real.' },
  { key: 'resilience', kind: 'main', name: 'What the Rug Took', giver: 'Warding Guild', region: 'ruins', level: 45, after: ['clarity'],
    steps: [learn('warding.2'), gather('warding', 6, 4), kill('honeypot', 3), kill('rugpuller', 1)],
    rewards: { xp: { warding: 20000, defence: 8000 }, items: [['relic_4', 1]], points: 3 },
    intro: 'The Rug Ruins were a city of promises. The thing that pulled the rug still lives in the rubble.' },
  { key: 'stillness', kind: 'main', name: 'Be Still', giver: 'The Sage', region: 'mire', level: 60, after: ['resilience'],
    steps: [learn('spirit.2'), meditate(3, 'mire-shrine'), kill('doomscroll', 1)],
    rewards: { xp: { spirit: 60000, vitality: 20000 }, items: [['relic_7', 1]], points: 3 },
    intro: 'The Fomo Mire swallows whoever thrashes. Sit at its shrine, then face the thing that never stops scrolling.' },
  { key: 'enough', kind: 'main', name: 'Enough', giver: 'The Sage', region: 'peaks', level: 70, after: ['stillness'],
    steps: [light(1, 'peaks'), gather('hashing', 5, 7), kill('insatiable', 1)],
    rewards: { xp: { hashing: 90000, attack: 40000 }, items: [['relic_8', 1]], points: 3 },
    intro: 'Greed Peaks never end. Light a beacon on one of them, call it enough, and put out the fire that wants it all.' },
  { key: 'courage', kind: 'main', name: 'Into the Deep', giver: 'Fishing Guild', region: 'reef', level: 75, after: ['enough'],
    steps: [gather('fishing', 5, 7), kill('margin_kraken', 1)],
    rewards: { xp: { fishing: 120000, defence: 50000 }, items: [['relic_9', 1]], points: 3 },
    intro: 'Under the Abyssal Reef something pulls heroes down the moment they reach too far. Go down anyway, and come back up.' },
  { key: 'self', kind: 'main', name: 'The Shadow Self', giver: 'The Sage', region: 'void', level: 85, after: ['courage'],
    steps: [reach('ascendant'), kill('shadow_self', 1)],
    rewards: { xp: { spirit: 250000, attack: 100000, defence: 100000, magic: 100000, vitality: 100000 }, items: [['ascendant_halo', 1], ['relic_10', 1]], points: 5, title: 'Ascended' },
    intro: 'At the Ascendant Gate waits the last Glitch: you, with every fear you carried here. Win, and you will not need the Flame explained again.' },

  // ——— the tutors: one per skill (a lesson, a first try, the quiz) ———
  ...[
    ['attack', [kill('doubt_slug', 3)], [['blade_1', 1]]],
    ['defence', [kill('hasty_hop', 3)], [['aegis_1', 1]]],
    ['magic', [kill('spark_fly', 3)], [['staff_1', 1]]],
    ['vitality', [kill('slip_duck', 3)], [['ration_1', 10]]],
    ['hashing', [gather('hashing', 3)], [['pickaxe_1', 1]]],
    ['farming', [gather('farming', 3)], [['sickle_1', 1]]],
    ['fishing', [gather('fishing', 3)], [['rod_1', 1]]],
    ['forging', [craft('ration_1', 1)], [['hashing_1', 10]]],
    ['trading', [gather('trading', 2), barter(1)], [['abacus_1', 1]]],
    ['warding', [gather('warding', 3)], [['lens_1', 1]]],
    ['validating', [gather('validating', 3)], [['signet_1', 1]]],
    ['bridging', [gather('bridging', 3)], [['spanner_1', 1]]],
    ['spirit', [meditate(2)], [['charm_1', 1]]],
  ].map(([skill, doIt, items]) => ({
    key: `tutor_${skill}`, kind: 'tutor', name: `${skill[0].toUpperCase()}${skill.slice(1)} Initiate`,
    giver: skill === 'spirit' ? 'The Sage' : `${skill[0].toUpperCase()}${skill.slice(1)} Guild`, region: 'citadel', level: 1,
    steps: [learn(`${skill}.1`), ...doIt, learn(`${skill}.2`)],
    rewards: { xp: { [skill]: 300 }, items, points: 1 },
    intro: `Every guild starts the same way: a lesson, a first try, and a question to see if it landed.`,
  })),

  // ——— each region's own (two each) ———
  { key: 'commons', kind: 'side', name: 'Water the Commons', giver: 'meadows-camp-1', region: 'meadows', level: 1, steps: [build('water', 3)], rewards: { xp: { farming: 250, spirit: 150 }, points: 1 }, intro: 'Other heroes planted here. Water three of their crops; someone will water yours.' },
  { key: 'snatcher', kind: 'side', name: 'The Seed Snatcher', giver: 'meadows-camp-2', region: 'meadows', level: 8, steps: [kill('seed_snatcher', 6)], rewards: { xp: { attack: 900 }, items: [['ration_2', 5]], points: 1 }, intro: 'Something burrows under the plots at night and takes the best seeds.' },
  { key: 'slippage', kind: 'side', name: 'Slippage', giver: 'lakes-camp-1', region: 'lakes', level: 4, steps: [kill('slip_duck', 8)], rewards: { xp: { defence: 1000 }, items: [['fishing_2', 5]], points: 1 }, intro: 'The ducks make every crossing cost more than it should.' },
  { key: 'deepwater', kind: 'side', name: 'Deep Water', giver: 'lakes-camp-2', region: 'lakes', level: 20, steps: [gather('fishing', 8, 3)], rewards: { xp: { fishing: 4000 }, points: 1 }, intro: 'Bring me eight from the Deep Pool. The deep ones take longer, and they are worth it.' },
  { key: 'quarry', kind: 'side', name: 'The Quarry Shift', giver: 'hashrock-camp-1', region: 'hashrock', level: 6, steps: [gather('hashing', 12, 2)], rewards: { xp: { hashing: 2500 }, points: 1 }, intro: 'Twelve Glow crystals before sundown. Steady swings, not wild ones.' },
  { key: 'grindstone', kind: 'side', name: 'The Grindstone', giver: 'hashrock-camp-2', region: 'hashrock', level: 25, steps: [kill('grindstone', 1)], rewards: { xp: { attack: 6000, defence: 3000 }, points: 2 }, intro: 'The Grindstone crushes anyone who swings without reading it. Read it.' },
  { key: 'mimics', kind: 'side', name: 'Too Good to Be True', giver: 'whisperwood-camp-1', region: 'whisperwood', level: 18, steps: [kill('mimic', 4)], rewards: { xp: { warding: 3000 }, points: 1 }, intro: 'A treasure chest alone in a clearing, unguarded. Of course it is.' },
  { key: 'tongue', kind: 'side', name: 'The Silver Tongue', giver: 'whisperwood-camp-2', region: 'whisperwood', level: 32, steps: [kill('silver_tongue', 1)], rewards: { xp: { magic: 9000, warding: 4000 }, points: 2 }, intro: 'It has talked a dozen heroes out of their packs. Do not let it start talking.' },
  { key: 'span', kind: 'side', name: 'Mind the Span', giver: 'gorge-camp-1', region: 'gorge', level: 35, steps: [build('bridge', 2)], rewards: { xp: { bridging: 9000 }, points: 1 }, intro: 'Two more spans and the caravans can cross again.' },
  { key: 'breaker', kind: 'side', name: 'The Span Breaker', giver: 'gorge-camp-2', region: 'gorge', level: 45, steps: [kill('span_breaker', 1)], rewards: { xp: { defence: 16000 }, points: 2 }, intro: 'Every time we mend a bridge, it comes back for it.' },
  { key: 'doublespend', kind: 'side', name: 'Spend It Once', giver: 'spires-camp-1', region: 'spires', level: 42, steps: [kill('double_spender', 6)], rewards: { xp: { validating: 14000 }, points: 1 }, intro: 'They split in two when you are not watching. Watch.' },
  { key: 'general', kind: 'side', name: 'The Byzantine General', giver: 'spires-camp-2', region: 'spires', level: 55, steps: [kill('byzantine', 1)], rewards: { xp: { magic: 30000 }, points: 2 }, intro: 'Half its guards are traitors, and it does not know which half. Neither will you.' },
  { key: 'caravan', kind: 'side', name: 'The Real Oasis', giver: 'caravan', region: 'dunes', level: 28, steps: [reach('oasis'), gather('farming', 6, 4)], rewards: { xp: { farming: 9000, trading: 4000 }, points: 1 }, intro: 'My map shows nine oases. One of them has water.' },
  { key: 'promise', kind: 'side', name: 'The Moon Promise', giver: 'dunes-camp-1', region: 'dunes', level: 50, steps: [kill('moon_promise', 1)], rewards: { xp: { attack: 28000 }, points: 2 }, intro: 'It promises the moon to anyone who follows it into the sand.' },
  { key: 'exitrats', kind: 'side', name: 'Exit Liquidity', giver: 'ruins-camp-1', region: 'ruins', level: 48, steps: [kill('exit_rat', 8)], rewards: { xp: { defence: 24000 }, points: 1 }, intro: 'They wait for the crowd to rush in, then run out with everything.' },
  { key: 'rubble', kind: 'side', name: 'Read the Rubble', giver: 'ruins-camp-2', region: 'ruins', level: 50, steps: [gather('warding', 8, 5)], rewards: { xp: { warding: 30000 }, points: 1 }, intro: 'Every fallen tower here left a contract scroll. Find the red flags before you trust the next one.' },
  { key: 'bogwalk', kind: 'side', name: 'Boardwalks', giver: 'mire-camp-1', region: 'mire', level: 65, steps: [build('bridge', 1), gather('bridging', 5, 7)], rewards: { xp: { bridging: 70000 }, points: 1 }, intro: 'Lay one good plank at a time. The Mire takes the hasty.' },
  { key: 'chasers', kind: 'side', name: 'Stop Chasing', giver: 'mire-camp-2', region: 'mire', level: 68, steps: [kill('chase_toad', 8)], rewards: { xp: { vitality: 60000 }, points: 1 }, intro: 'They leap at anything that moves. Stand still and they come to you.' },
  { key: 'goldfever', kind: 'side', name: 'Gold Fever', giver: 'peaks-camp-1', region: 'peaks', level: 74, steps: [kill('gold_fever', 6)], rewards: { xp: { attack: 90000 }, points: 1 }, intro: 'They were miners once. Then the next vein was always bigger.' },
  { key: 'summit', kind: 'side', name: 'Hold the Summit', giver: 'peaks-camp-2', region: 'peaks', level: 80, steps: [light(2, 'peaks')], rewards: { xp: { defence: 100000 }, points: 2 }, intro: 'Light two beacons on the Peaks and keep them burning.' },
  { key: 'leverage', kind: 'side', name: 'Too Much Leverage', giver: 'reef-camp-1', region: 'reef', level: 76, steps: [kill('leverage_crab', 8)], rewards: { xp: { defence: 110000 }, points: 1 }, intro: 'Each claw is ten times its size. It always falls over in the end.' },
  { key: 'pearls', kind: 'side', name: 'Abyssal Pearls', giver: 'reefhand', region: 'reef', level: 85, steps: [gather('fishing', 6, 9)], rewards: { xp: { fishing: 200000 }, points: 1 }, intro: 'Six from the deepest water. Take a light, and go down slowly.' },
  { key: 'echoes', kind: 'side', name: 'Echoes', giver: 'void-camp-1', region: 'void', level: 88, steps: [kill('ego_echo', 8)], rewards: { xp: { magic: 250000 }, points: 1 }, intro: 'They wear your face for a moment before they strike. Do not flinch.' },
  { key: 'crown', kind: 'side', name: 'The Hollow Crown', giver: 'void-camp-2', region: 'void', level: 95, steps: [kill('hollow_crown', 3)], rewards: { xp: { warding: 300000 }, points: 2 }, intro: 'It looks like the greatest prize in the land. It is empty all the way through.' },

  // ——— real moves on the practice chain (the server checks the Send Power each one paid since the quest began) ———
  { key: 'real_stake', kind: 'chain', name: 'A Real Seed', giver: 'Farming Guild', region: 'citadel', level: 5, steps: [learn('farming.1'), chain('game.farm.stake')], rewards: { xp: { farming: 1500 }, points: 1 }, intro: 'Stake something at Send Farms on the practice chain, and see a real yield begin.' },
  { key: 'real_pool', kind: 'chain', name: 'A Real Pool', giver: 'Fishing Guild', region: 'citadel', level: 5, steps: [learn('fishing.1'), chain('game.amm.liquidity')], rewards: { xp: { fishing: 1500 }, points: 1 }, intro: 'Add liquidity to a real pool at the Send Exchange, then watch how a trade moves it.' },
  { key: 'real_swap', kind: 'chain', name: 'A Real Swap', giver: 'Trading Guild', region: 'citadel', level: 5, steps: [learn('fishing.2'), chain('game.amm.swap')], rewards: { xp: { trading: 1500 }, points: 1 }, intro: 'Make one swap on the practice chain and read the slippage before you sign.' },
  { key: 'real_post', kind: 'chain', name: 'A Real Attestation', giver: 'Validating Guild', region: 'citadel', level: 10, steps: [learn('validating.1'), chain('game.sequencer.post')], rewards: { xp: { validating: 2500 }, points: 1 }, intro: 'Post to the sequencer on the practice chain: one honest entry in a shared record.' },
  { key: 'real_deposit', kind: 'chain', name: 'Across the Bridge', giver: 'Bridging Guild', region: 'citadel', level: 5, steps: [learn('bridging.1'), chain('game.ledger.deposit')], rewards: { xp: { bridging: 1500 }, points: 1 }, intro: 'Move practice SEND from your wallet into the ledger: lock on one side, use on the other.' },
  { key: 'real_escrow', kind: 'chain', name: 'Rug-Proof', giver: 'Warding Guild', region: 'citadel', level: 15, steps: [learn('warding.2'), chain('game.rugEscrow.open')], rewards: { xp: { warding: 3000 }, points: 1 }, intro: 'Open a rug escrow on the practice chain and read every term it checks.' },
  { key: 'real_craft', kind: 'chain', name: 'A Real Forging', giver: 'Forging Guild', region: 'citadel', level: 5, steps: [learn('forging.1'), chain('game.craft.make')], rewards: { xp: { forging: 1500 }, points: 1 }, intro: 'Craft at the Kingdom\'s workshop on the practice chain: inputs burned, something new minted.' },
  { key: 'real_kindness', kind: 'chain', name: 'A Real Kindness', giver: 'The Sage', region: 'citadel', level: 1, steps: [chain('game.sendling.pat')], rewards: { xp: { spirit: 800 }, points: 1 }, intro: 'Go and pat a Sendling. Small kindnesses count, on any chain.' },

  // ——— daily practices (repeat each UTC day) ———
  { key: 'daily_breath', kind: 'daily', name: 'Morning Breath', giver: 'The Sage', region: 'citadel', level: 1, steps: [meditate(1)], rewards: { xp: { spirit: 150 } }, intro: 'One round of breath before the day takes you.' },
  { key: 'daily_hunt', kind: 'daily', name: 'Noise Hunt', giver: 'Tavern Keeper', region: 'citadel', level: 5, steps: [{ type: 'kill', monster: '*', noisy: 50, n: 10 }], rewards: { xp: { attack: 500, vitality: 300 } }, intro: 'Ten Glitches from any region whose Noise is past half. Bring the land back down.' },
  { key: 'daily_kind', kind: 'daily', name: 'Helping Hand', giver: 'The Sage', region: 'citadel', level: 1, steps: [build('water', 2)], rewards: { xp: { spirit: 300 } }, intro: 'Water two crops that are not yours.' },
  { key: 'daily_market', kind: 'daily', name: 'Market Day', giver: 'Curio Trader', region: 'citadel', level: 1, steps: [barter(1)], rewards: { xp: { trading: 300 } }, intro: 'One fair trade at Barter Row.' },
  { key: 'daily_light', kind: 'daily', name: 'Keep the Light', giver: 'Tavern Keeper', region: 'citadel', level: 10, steps: [light(1)], rewards: { xp: { defence: 800, spirit: 300 } }, intro: 'Light or relight any beacon in the land.' },

  // ——— the buildings' loops (rooms.js): a day's work inside, done with your own hands (repeat each UTC day) ———
  { key: 'daily_forge', kind: 'daily', name: 'Forge Day', giver: 'Forging Guild', region: 'citadel', level: 1, steps: [work('forge:bellows', 3), work('forge:anvil', 5), work('forge:quench'), work('forge:rack')], rewards: { xp: { forging: 600, attack: 150 } }, intro: 'Heat it, beat it on the beat, quench it, and hand it to the armsman. A blade is honest work or it is nothing.' },
  { key: 'daily_vault', kind: 'daily', name: 'Vault Run', giver: 'Vault Keeper', region: 'citadel', level: 1, steps: [work('vault:counter'), work('vault:dial'), work('vault:shelf')], rewards: { xp: { defence: 400, trading: 200 } }, intro: 'Carry a deposit box through the halls, open the great door, and seat it. Nobody else touches it on the way.' },
  { key: 'daily_exchange', kind: 'daily', name: 'Closing Bell', giver: 'Exchange Clerk', region: 'citadel', level: 1, steps: [work('exchange:board'), work('exchange:drop', 3), work('exchange:bell')], rewards: { xp: { trading: 600 } }, intro: 'Read the board before you touch a thing, carry three lots to the buyers, then ring us closed.' },
  { key: 'daily_tavern', kind: 'daily', name: 'Busy Night', giver: 'Tavern Keeper', region: 'citadel', level: 1, steps: [work('tavern:orders'), work('tavern:hearth'), work('tavern:serve'), work('tavern:hearth'), work('tavern:serve')], rewards: { xp: { vitality: 400, forging: 200 } }, intro: 'Take the long table\'s orders, cook them at the hearth, and serve them hot.' },
  { key: 'daily_council', kind: 'daily', name: 'The Sealed Writ', giver: 'Council Herald', region: 'citadel', level: 5, steps: [work('council:reports'), work('council:writ'), light(1)], rewards: { xp: { defence: 500, spirit: 300 } }, intro: 'Hear where the Noise is loudest, take the Council\'s writ, and light a beacon out there.' },
  { key: 'daily_legends', kind: 'daily', name: 'The Trial', giver: 'Steward of Legends', region: 'citadel', level: 5, steps: [work('legends:start'), work('legends:finish')], rewards: { xp: { attack: 400, vitality: 400 } }, intro: 'Run the gauntlet under the Hall and ring the champion\'s bell. Fast is good; whole is better.' },
  { key: 'daily_garden', kind: 'daily', name: 'Tend the Garden', giver: 'The Sage', region: 'citadel', level: 1, steps: [work('garden:water', 3), work('garden:prune', 2), work('garden:stones')], rewards: { xp: { spirit: 500, farming: 200 } }, intro: 'Water the beds, shape the hedge, then sit with the stones and breathe.' },
  { key: 'daily_guilds', kind: 'daily', name: 'Guild Rounds', giver: 'Attack Guild', region: 'citadel', level: 1, steps: [work('guild:drill', 3, true)], rewards: { xp: { attack: 200, defence: 200, magic: 200 } }, intro: 'Three guilds\' workshops, three drills. Every guild teaches by doing.' },
  { key: 'daily_barter', kind: 'daily', name: 'Haggle Day', giver: 'Provisioner', region: 'citadel', level: 1, steps: [work('barter:haggle', 3, true), barter(1)], rewards: { xp: { trading: 500 } }, intro: 'Haggle at three stalls, then make one fair trade. A fair price is one both sides can live with.' },
  { key: 'daily_shrine', kind: 'daily', name: 'Candlelight', giver: 'Shrine Keeper', region: 'citadel', level: 1, steps: [work('shrine:candle', 3), work('shrine:bind')], rewards: { xp: { spirit: 400 } }, intro: 'Light three candles for the ones still out there, then bind your return to the stone.' },
  { key: 'daily_caravan', kind: 'daily', name: 'Caravan Day', giver: 'Trading Guild', region: 'citadel', level: 10, steps: [work('post:cargo'), work('post:wagon'), work('post:gate')], rewards: { xp: { trading: 800, bridging: 200 } }, intro: 'Go down into any trading post\'s cellar: sort the cargo, load the caravan, and see it out.' },
];
