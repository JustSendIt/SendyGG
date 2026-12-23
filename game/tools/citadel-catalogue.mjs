#!/usr/bin/env node
// Builds game/public/meta/citadel-catalogue.json: the Sendlands' one catalogue (realm/citadel/SPEC.md "The catalogue").
// The diamond's seed (lib/seeds/citadel.ts), the server (game/meta/citadel.mjs) and the client (realm/citadel/) all
// read the JSON; nothing else defines an item, a skill, a recipe, a shop, a monster or a quest.
//
//   node game/tools/citadel-catalogue.mjs          writes the JSON
//   node game/tools/citadel-catalogue.mjs --check  exits 1 if the JSON on disk is stale (a test runs this)
//
// Item ids are positions + 1 (0 means none) and only ever grow: add new items at the END of their generator, never
// reorder, because an id is the on-chain type id (ledger id KIND_ITEM | 4 << 200 | id).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LESSONS, QUESTS, REGION_LORE } from './citadel-lore.mjs';
import { LEVELS, REGIONS } from '../public/realm/citadel/geo.js';
import { WORK_KINDS } from '../public/realm/citadel/rooms.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'meta', 'citadel-catalogue.json');

/* ---------- levels: the classic curve (level 92 is about half the XP of 99) ---------- */
export const MAX_LEVEL = 99;
const XP = [0, 0];
{
  let points = 0;
  for (let l = 1; l < MAX_LEVEL; l++) { points += Math.floor(l + 300 * 2 ** (l / 7)); XP[l + 1] = Math.floor(points / 4); }
}
// XP[L] = total XP to reach level L (XP[1] = 0, XP[99] = 13,034,431)

/* ---------- tiers: every ten levels ---------- */
const TIER_NAMES = ['Spark', 'Glow', 'Neon', 'Plasma', 'Prism', 'Nova', 'Pulsar', 'Quasar', 'Nebula', 'Zenith'];
const TIER_COLORS = ['#9affd8', '#7ae0ff', '#ff4fd8', '#b06aff', '#f4f0ff', '#ffd84f', '#4fd8ff', '#ff8a3a', '#c08aff', '#fff6c0'];
const tierLevel = (t) => (t === 1 ? 1 : (t - 1) * 10);
const TIERS = TIER_NAMES.map((name, i) => ({ tier: i + 1, name, color: TIER_COLORS[i], level: tierLevel(i + 1) }));
/** A base material's world value in Sparks: the work it takes, growing ×2.4 a tier. */
const matValue = (t) => Math.round(5 * 2.4 ** (t - 1));
/** XP for one gathering action at a tier (the mini-game's quality scales it 0.5–1×). */
const actionXp = (t) => Math.round(8 * 1.55 ** (t - 1));
/** Seconds one gathering action takes at a tier (the server's minimum between two). */
const actionSecs = (t) => +(2.4 + 0.25 * t).toFixed(2);

/* ---------- skills (on-chain index = position) ---------- */
const SKILLS = [
  { id: 'attack', name: 'Attack', icon: '⚔️', kind: 'combat', summary: 'Melee power and accuracy. Trains on every blow that lands.' },
  { id: 'defence', name: 'Defense', icon: '🛡️', kind: 'combat', summary: 'Guard, parry and armor. Trains on every hit you block or parry.' },
  { id: 'magic', name: 'Magic', icon: '✨', kind: 'combat', summary: 'Spell power and mana. Trains on every spell that lands.' },
  { id: 'vitality', name: 'Vitality', icon: '❤️', kind: 'combat', summary: 'Health. Trains on every fight you survive.' },
  { id: 'hashing', name: 'Hashing', icon: '⛏️', kind: 'gather', home: 'hashrock', teaches: ['proof of work', 'hashes', 'nonces'],
    resource: { noun: 'Hash Crystal', emoji: '💎' }, tool: 'Pickaxe', toolKey: 'pickaxe', modules: ['curve', 'treasure'], summary: 'Strike hash crystals until they show their zeros: proof of work, by hand.' },
  { id: 'farming', name: 'Farming', icon: '🌱', kind: 'gather', home: 'meadows', teaches: ['staking', 'yield', 'compounding'],
    resource: { noun: 'Yield Bloom', emoji: '🌸' }, tool: 'Sickle', toolKey: 'sickle', modules: ['farm', 'staking', 'harvest'], summary: 'Plant, tend and harvest over epochs: staking and yield, and the patience they ask.' },
  { id: 'fishing', name: 'Fishing', icon: '🎣', kind: 'gather', home: 'lakes', teaches: ['liquidity pools', 'x·y=k', 'slippage'],
    resource: { noun: 'Liquidfin', emoji: '🐟' }, tool: 'Rod', toolKey: 'rod', modules: ['amm', 'pol', 'aggregator'], summary: 'Reel against the line\'s tension in pools of every depth: how liquidity works.' },
  { id: 'forging', name: 'Forging', icon: '🔨', kind: 'make', home: 'citadel', teaches: ['minting', 'burning', 'token standards'],
    modules: ['craft', 'drop', 'realm'], summary: 'Burn materials into tools, gear and supplies: minting and burning, and where value comes from.' },
  { id: 'trading', name: 'Trading', icon: '⚖️', kind: 'gather', home: 'dunes', teaches: ['barter', 'markets', 'cycles'],
    resource: { noun: 'Merchant Mark', emoji: '🪙' }, tool: 'Abacus', toolKey: 'abacus', modules: ['bazaar', 'exchange', 'auction', 'amm'], summary: 'Read the market at trading posts and barter fairly: markets, cycles and FOMO.' },
  { id: 'warding', name: 'Warding', icon: '🔮', kind: 'gather', home: 'whisperwood', teaches: ['seed phrases', 'phishing', 'approvals', 'red flags'],
    resource: { noun: 'Ward Rune', emoji: '🧿' }, tool: 'Lens', toolKey: 'lens', modules: ['rugEscrow', 'lockVault', 'vesting'], summary: 'Spot the red flags in contract scrolls and phishers\' pitches: keeping what is yours.' },
  { id: 'validating', name: 'Validating', icon: '🗼', kind: 'gather', home: 'spires', teaches: ['consensus', 'finality', 'double spends'],
    resource: { noun: 'Attestation Seal', emoji: '📜' }, tool: 'Signet', toolKey: 'signet', modules: ['sequencer', 'twap'], summary: 'Attest blocks on the beat at the validator spires: consensus and finality.' },
  { id: 'bridging', name: 'Bridging', icon: '🌉', kind: 'gather', home: 'gorge', teaches: ['bridges', 'layer 2s', 'bridge risk'],
    resource: { noun: 'Bridge Cable', emoji: '🪢' }, tool: 'Spanner', toolKey: 'spanner', modules: ['ledger', 'lending'], summary: 'Balance spans under load to mend the land\'s bridges: how value crosses between chains.' },
  { id: 'spirit', name: 'Spirit', icon: '🕯️', kind: 'gather', home: 'citadel', teaches: ['breath', 'calm', 'gratitude', 'giving'],
    resource: { noun: 'Inner Light', emoji: '🕯️' }, tool: 'Breath Charm', toolKey: 'charm', modules: ['party', 'sendling'], summary: 'Meditate at shrines and help other heroes: the calm that every other skill needs.' },
];
const SKILL_INDEX = Object.fromEntries(SKILLS.map((s, i) => [s.id, i]));
const GATHER = SKILLS.filter((s) => s.resource);

/* ---------- talents (WoW-style: two branches a skill; a point every ten levels, 9 at most) ---------- */
// Each talent costs its rank in points (1, 2, 3); a rank needs the rank below it in the same branch. Both branches
// together cost 12, so every hero chooses. effect: the stat or bonus it adds (SPEC.md "Talents" lists every key).
const T = (id, name, rank, effect, desc) => ({ id, name, rank, cost: rank, effect, desc });
const TALENTS = {
  attack: [['Duelist', [T('feint', 'Feint', 1, { critPct: 5 }, '+5% crit chance.'), T('riposte', 'Riposte', 2, { ripostePct: 30 }, 'Ripostes after a perfect parry deal +30%.'), T('flurry', 'Flurry', 3, { comboSpeedPct: 15 }, 'Combos swing 15% faster.')]],
    ['Breaker', [T('weight', 'Weight', 1, { staggerPct: 15 }, 'Heavy blows stagger 15% longer.'), T('splat', 'Wall Splat', 2, { splatPct: 40 }, 'Foes knocked into walls take +40%.'), T('quake', 'Quake', 3, { poundPct: 35 }, 'Ground pounds hit 35% harder and wider.')]]],
  defence: [['Bulwark', [T('stance', 'Stance', 1, { guardStaminaPct: -20 }, 'Guarding costs 20% less stamina.'), T('bastion', 'Bastion', 2, { defPct: 10 }, '+10% defence.'), T('aegis', 'Unbroken', 3, { postureMaxPct: 30 }, '+30% posture before you break.')]],
    ['Dancer', [T('step', 'Light Step', 1, { dodgeStaminaPct: -20 }, 'Dodges cost 20% less stamina.'), T('window', 'Wider Window', 2, { parryMs: 40 }, 'Perfect parry window +40 ms.'), T('slowmo', 'Still Point', 3, { perfectDodgeMs: 200 }, 'Perfect dodges slow time 0.2 s longer.')]]],
  magic: [['Evoker', [T('focus', 'Focus', 1, { magPct: 6 }, '+6% spell power.'), T('arc', 'Arc', 2, { aoePct: 30 }, 'Splashes reach 30% wider.'), T('overload', 'Overload', 3, { chargeSpellPct: 40 }, 'Charged spells hit +40%.')]],
    ['Channeler', [T('flowmana', 'Wellspring', 1, { manaRegenPct: 20 }, 'Mana refills 20% faster.'), T('thrift', 'Thrift', 2, { manaCostPct: -15 }, 'Spells cost 15% less.'), T('ward', 'Ward', 3, { barrier: 1 }, 'A perfect dodge leaves a short barrier.')]]],
  vitality: [['Endure', [T('grit', 'Grit', 1, { hpPct: 5 }, '+5% health.'), T('secondwind', 'Second Wind', 2, { lowHpRegen: 1 }, 'Below 25% health you regenerate slowly.'), T('unyield', 'Unyielding', 3, { cheatDeath: 1 }, 'Once an hour, a fatal blow leaves you at 1.')]],
    ['Mend', [T('rations', 'Good Rations', 1, { foodPct: 20 }, 'Food heals 20% more.'), T('campfire', 'Hearth', 2, { campfirePct: 50 }, 'Campfires heal you 50% faster.'), T('swift', 'Swift Recovery', 3, { staminaRegenPct: 25 }, 'Stamina refills 25% faster.')]]],
  hashing: [['Solo Miner', [T('steady', 'Steady Hands', 1, { qualityWindowPct: 15 }, 'The strike window is 15% wider.'), T('lucky', 'Lucky Nonce', 2, { doublePct: 8 }, '8% chance of a double yield.'), T('deep', 'Deep Vein', 3, { tierUpPct: 4 }, '4% chance to find the next tier\'s crystal.')]],
    ['Pool Miner', [T('share', 'Shared Work', 1, { groupXpPct: 10 }, '+10% XP mining near other heroes.'), T('fast', 'Fast Swings', 2, { actionPct: -10 }, 'Actions 10% quicker.'), T('regrow', 'Regrow', 3, { nodeRegrowPct: -20 }, 'Nodes you mine regrow 20% sooner for everyone.')]]],
  farming: [['Grower', [T('soil', 'Rich Soil', 1, { yieldPct: 10 }, '+10% harvest.'), T('compost', 'Compost', 2, { doublePct: 8 }, '8% chance of a double harvest.'), T('perennial', 'Perennial', 3, { replant: 1 }, 'Harvesting replants for free.')]],
    ['Steward', [T('rain', 'Rainmaker', 1, { waterOthersXpPct: 50 }, '+50% Spirit and Farming XP watering others\' crops.'), T('season', 'Short Season', 2, { growPct: -15 }, 'Crops grow 15% sooner.'), T('commons', 'Commons', 3, { plotShare: 1 }, 'Crops you water grow faster for their owner too.')]]],
  fishing: [['Angler', [T('line', 'Strong Line', 1, { tensionPct: 15 }, 'The line takes 15% more tension.'), T('patience', 'Patient Cast', 2, { biteMs: -800 }, 'Bites come 0.8 s sooner.'), T('trophy', 'Trophy Hunter', 3, { tierUpPct: 4 }, '4% chance of the next tier\'s fish.')]],
    ['Netter', [T('net', 'Net', 1, { doublePct: 8 }, '8% chance of a double catch.'), T('shoal', 'Shoal Sense', 2, { groupXpPct: 10 }, '+10% XP fishing near other heroes.'), T('flow', 'Go With the Flow', 3, { actionPct: -10 }, 'Actions 10% quicker.')]]],
  forging: [['Smith', [T('temper', 'Temper', 1, { craftXpPct: 10 }, '+10% Forging XP.'), T('thrifty', 'Thrifty', 2, { saveInputPct: 6 }, '6% chance to keep one input.'), T('masterwork', 'Masterwork', 3, { doublePct: 4 }, '4% chance of a double craft.')]],
    ['Field Smith', [T('anvil', 'Field Anvil', 1, { campCraft: 1 }, 'Craft tools at any campfire.'), T('quick', 'Quick Hands', 2, { craftSecsPct: -20 }, 'Crafting 20% quicker.'), T('batch', 'Batch', 3, { craftBatch: 5 }, 'Craft five at once.')]]],
  trading: [['Merchant', [T('eye', 'Market Eye', 1, { qualityWindowPct: 15 }, 'Trading posts\' good window 15% wider.'), T('haggle', 'Haggle', 2, { barterXpPct: 25 }, '+25% Trading XP from barters.'), T('caravan', 'Caravan Friend', 3, { merchantTierPlus: 1 }, 'Travelling merchants show one tier more.')]],
    ['Analyst', [T('chart', 'Chart Reader', 1, { doublePct: 6 }, '6% chance of a double mark.'), T('calm', 'Calm Hands', 2, { fomoResist: 1 }, 'FOMO Hounds and Mirages lose track of you.'), T('ledger', 'Ledger Sense', 3, { tierUpPct: 4 }, '4% chance of the next tier\'s mark.')]]],
  warding: [['Seer', [T('sight', 'True Sight', 1, { revealMimic: 1 }, 'Mimics and Phishers glow before they strike.'), T('scroll', 'Scroll Reader', 2, { qualityWindowPct: 15 }, 'Red flags show 15% longer.'), T('immune', 'Unfooled', 3, { lureImmune: 1 }, 'Lures and charms cannot pull you.')]],
    ['Warden', [T('rune', 'Rune Craft', 1, { doublePct: 8 }, '8% chance of a double rune.'), T('ward', 'Ward Circle', 2, { campWard: 1 }, 'Your campfires keep Glitches out.'), T('purge', 'Purge', 3, { noisePct: 50 }, 'Your kills lower the Noise 50% more.')]]],
  validating: [['Attester', [T('beat', 'On the Beat', 1, { qualityWindowPct: 15 }, 'The beat window is 15% wider.'), T('final', 'Finality', 2, { doublePct: 8 }, '8% chance of a double seal.'), T('quorum', 'Quorum', 3, { groupXpPct: 20 }, '+20% XP attesting near other heroes.')]],
    ['Keeper', [T('beacon', 'Beacon Keeper', 1, { beaconHoldPct: 25 }, 'Beacons you light last 25% longer.'), T('watch', 'Watchman', 2, { beaconBuffPct: 50 }, 'Your beacons\' boost is 50% stronger.'), T('slash', 'Slasher', 3, { forkDmgPct: 30 }, '+30% damage to Fork Wraiths and Double Spenders.')]]],
  bridging: [['Engineer', [T('load', 'Load Sense', 1, { qualityWindowPct: 15 }, 'The balance window is 15% wider.'), T('cable', 'Spare Cable', 2, { doublePct: 8 }, '8% chance of a double cable.'), T('mend', 'Master Mender', 3, { bridgeCostPct: -40 }, 'Bridges cost 40% less to mend.')]],
    ['Wayfinder', [T('stride', 'Long Stride', 1, { speedPct: 5 }, 'Walk 5% faster outside the walls.'), T('waystone', 'Waystone Lore', 2, { waystoneCostPct: -50 }, 'Waystone travel costs half.'), T('relay', 'Relay', 3, { bridgeHoldPct: 50 }, 'Bridges you mend last 50% longer.')]]],
  spirit: [['Contemplative', [T('breath', 'Deep Breath', 1, { qualityWindowPct: 15 }, 'The breath window is 15% wider.'), T('aura', 'Aura', 2, { auraHealPct: 2 }, 'Your aura heals heroes near you 2% a second while you rest.'), T('light', 'Inner Light', 3, { xpAllPct: 3 }, '+3% XP in every skill.')]],
    ['Giver', [T('gift', 'Open Hand', 1, { giveXpPct: 50 }, '+50% Spirit XP from helping others.'), T('revive', 'Rekindle', 2, { revive: 1 }, 'Revive a fallen hero where they fell (once an hour).'), T('shrine', 'Shrine Builder', 3, { shrineXpPct: 100 }, 'Double Spirit XP when others meditate at your shrines.')]]],
};

/* ---------- items ---------- */
// kind: material | tool | gear | supply | relic | key | trophy. slot: rhand, lhand, head, body, feet, relic, tool
// (a tool sits in its skill's belt slot), or '' for materials and supplies. skill: whose level a barter or wearing
// needs (SPEC.md "Level gates"). stats: atk/def/mag/hp. bonusBps: a tool's gathering bonus, a relic's XP bonus.
// dailyCap: how many a Send ID may bank a UTC day (Proof of Play's on-chain bound). bound: never tradeable.
const items = [];
const byKey = new Map();
function add(it) {
  if (byKey.has(it.key)) throw new Error(`duplicate item ${it.key}`);
  const full = { id: items.length + 1, kind: 'material', slot: '', skill: 'trading', tier: 1, level: 1, stats: { atk: 0, def: 0, mag: 0, hp: 0 }, bonusBps: 0, value: 0, dailyCap: 0, bound: false, ...it };
  items.push(full);
  byKey.set(full.key, full);
  return full;
}
const capFor = (t, base) => Math.max(1, Math.ceil(base / 1.6 ** (t - 1)));
const recipes = [];
function recipe(out, skill, station, inputs, n = 1) {
  const o = byKey.get(out);
  const value = inputs.reduce((s, [k, c]) => s + byKey.get(k).value * c, 0);
  o.value = Math.ceil((value * (1.1 + 0.02 * o.tier)) / n);
  recipes.push({ id: recipes.length + 1, key: out, out: [out, n], skill, level: o.level, station, inputs,
    xp: Math.round(inputs.reduce((s, [k, c]) => s + c * actionXp(byKey.get(k).tier), 0) * 0.9) });
}

// 1. raw materials: each gathering skill's resource, every tier
for (const s of GATHER) for (let t = 1; t <= 10; t++) {
  add({ key: `${s.id}_${t}`, name: `${TIER_NAMES[t - 1]} ${s.resource.noun}`, emoji: s.resource.emoji, skill: s.id, tier: t, level: tierLevel(t), value: matValue(t), dailyCap: capFor(t, 400) });
}
// 2. Glitch cores: what every monster leaves, by its tier
for (let t = 1; t <= 10; t++) add({ key: `core_${t}`, name: `${TIER_NAMES[t - 1]} Glitch Core`, emoji: '🔷', skill: 'attack', tier: t, level: 1, value: matValue(t) * 2, dailyCap: capFor(t, 300) });
// 3. tools: one line per gathering skill; each tier is forged from the tier below (economies of scale)
for (const s of GATHER) for (let t = 1; t <= 10; t++) {
  add({ key: `${s.toolKey}_${t}`, name: `${TIER_NAMES[t - 1]} ${s.tool}`, emoji: '🛠️', kind: 'tool', slot: 'tool', skill: s.id, tier: t, level: tierLevel(t), bonusBps: 500 * t, dailyCap: capFor(t, 12) });
}
// 4. gear: six pieces a tier
const GEAR = [
  { key: 'blade', name: 'Blade', slot: 'rhand', skill: 'attack', stat: (v) => ({ atk: v }) },
  { key: 'staff', name: 'Staff', slot: 'rhand', skill: 'magic', stat: (v) => ({ mag: v }) },
  { key: 'aegis', name: 'Aegis', slot: 'lhand', skill: 'defence', stat: (v, t) => ({ def: Math.round(v * 0.6), hp: 4 * t }) },
  { key: 'helm', name: 'Helm', slot: 'head', skill: 'defence', stat: (v, t) => ({ def: Math.round(v * 0.4), hp: 5 * t }) },
  { key: 'plate', name: 'Plate', slot: 'body', skill: 'defence', stat: (v, t) => ({ def: Math.round(v * 0.8), hp: 10 * t }) },
  { key: 'treads', name: 'Treads', slot: 'feet', skill: 'defence', stat: (v, t) => ({ def: Math.round(v * 0.3), hp: 3 * t }) },
];
const gearPower = (t) => Math.round(4 + 6 * t + 0.8 * t * t);
for (const g of GEAR) for (let t = 1; t <= 10; t++) {
  add({ key: `${g.key}_${t}`, name: `${TIER_NAMES[t - 1]} ${g.name}`, emoji: '⚔️', kind: 'gear', slot: g.slot, skill: g.skill, tier: t, level: tierLevel(t),
    stats: { atk: 0, def: 0, mag: 0, hp: 0, ...g.stat(gearPower(t), t) }, dailyCap: capFor(t, 8) });
}
// 5. supplies: rations (health) and tonics (mana and stamina)
for (let t = 1; t <= 10; t++) add({ key: `ration_${t}`, name: `${TIER_NAMES[t - 1]} Ration`, emoji: '🍙', kind: 'supply', skill: 'farming', tier: t, level: tierLevel(t), stats: { atk: 0, def: 0, mag: 0, hp: 30 * t }, dailyCap: capFor(t, 120) });
for (let t = 1; t <= 10; t++) add({ key: `tonic_${t}`, name: `${TIER_NAMES[t - 1]} Tonic`, emoji: '🧪', kind: 'supply', skill: 'spirit', tier: t, level: tierLevel(t), stats: { atk: 0, def: 0, mag: 20 * t, hp: 0 }, dailyCap: capFor(t, 120) });
// 6. relics: one virtue a tier, worn in the relic slot; bonusBps = extra XP in every skill
const VIRTUES = ['Patience', 'Flow', 'Discipline', 'Discernment', 'Trust', 'Integrity', 'Clarity', 'Resilience', 'Stillness', 'Gratitude'];
for (let t = 1; t <= 10; t++) add({ key: `relic_${t}`, name: `Relic of ${VIRTUES[t - 1]}`, emoji: '🪬', kind: 'relic', slot: 'relic', skill: 'spirit', tier: t, level: tierLevel(t), bonusBps: 100 * t, dailyCap: 2 });
// 7. keys: earned once, never traded
add({ key: 'citadel_writ', name: 'Citadel Writ', emoji: '📜', kind: 'key', skill: 'spirit', bound: true, value: 1, dailyCap: 1 });
add({ key: 'ascendant_halo', name: 'Ascendant Halo', emoji: '😇', kind: 'key', slot: 'relic', skill: 'spirit', tier: 10, level: 85, bound: true, bonusBps: 1500, value: 1, dailyCap: 1 });

// recipes, now every input exists (values flow upward from the raw materials)
for (const s of GATHER) for (let t = 1; t <= 10; t++) {
  const ins = [[`hashing_${t}`, 3], [`core_${t}`, 1]];
  if (s.id !== 'hashing') ins.push([`${s.id}_${t}`, 2]); else ins[0][1] = 5;
  if (t > 1) ins.push([`${s.toolKey}_${t - 1}`, 1]);
  recipe(`${s.toolKey}_${t}`, 'forging', 'forge', ins);
}
const GEAR_INPUTS = {
  blade: (t) => [[`hashing_${t}`, 4], [`core_${t}`, 2]],
  staff: (t) => [[`spirit_${t}`, 2], [`validating_${t}`, 2], [`core_${t}`, 2]],
  aegis: (t) => [[`hashing_${t}`, 3], [`bridging_${t}`, 2], [`core_${t}`, 1]],
  helm: (t) => [[`hashing_${t}`, 2], [`warding_${t}`, 2], [`core_${t}`, 1]],
  plate: (t) => [[`hashing_${t}`, 4], [`farming_${t}`, 2], [`core_${t}`, 2]],
  treads: (t) => [[`fishing_${t}`, 2], [`bridging_${t}`, 1], [`core_${t}`, 1]],
};
for (const g of GEAR) for (let t = 1; t <= 10; t++) recipe(`${g.key}_${t}`, 'forging', 'forge', [...GEAR_INPUTS[g.key](t), ...(t > 1 ? [[`${g.key}_${t - 1}`, 1]] : [])]);
for (let t = 1; t <= 10; t++) recipe(`ration_${t}`, 'farming', 'campfire', [[`farming_${t}`, 2], [`fishing_${t}`, 1]], 2);
for (let t = 1; t <= 10; t++) recipe(`tonic_${t}`, 'spirit', 'campfire', [[`spirit_${t}`, 2], [`hashing_${t}`, 1]], 2);
for (let t = 1; t <= 10; t++) recipe(`relic_${t}`, 'spirit', 'shrine', [[`spirit_${t}`, 5], [`warding_${t}`, 2], [`core_${t}`, 2], ...(t > 1 ? [[`relic_${t - 1}`, 1]] : [])]);

/* ---------- monsters: each region's Glitches (the Noise made solid) ---------- */
// model: a Glitch GLB (glitch-<name>) or 'sea:<species>' (js/meta/sea) or 'self' (your own Sendling, darkened).
// ai: melee | lunge | slam | spit | charge | blink | summon | mimic | lure | mirror. element: none | fire | frost | storm | void.
// Strength comes from level (SPEC.md "Monster stats"); `boss` multiplies it and gives a respawn of minutes.
const M = (key, name, region, level, model, ai, element = 'none', extra = {}) => ({ key, name, region, level, model, ai, element, ...extra });
const MONSTERS = [
  M('doubt_slug', 'Doubt Slug', 'meadows', 2, 'slumpslug', 'melee'),
  M('hasty_hop', 'Hasty Hopper', 'meadows', 7, 'moonhop', 'lunge'),
  M('seed_snatcher', 'Seed Snatcher', 'meadows', 13, 'mossmole', 'blink'),
  M('the_impatient', 'The Impatient One', 'meadows', 20, 'slumpslug', 'slam', 'none', { boss: true }),
  M('slip_duck', 'Slippage Duck', 'lakes', 4, 'dipduck', 'charge', 'frost'),
  M('drizzle_wisp', 'Drizzle Wisp', 'lakes', 12, 'drizzlet', 'spit', 'frost'),
  M('pool_crab', 'Imbalance Crab', 'lakes', 20, 'gripcrab', 'melee', 'frost'),
  M('depth_warden', 'The Depth Warden', 'lakes', 30, 'gripcrab', 'lunge', 'frost', { boss: true }),
  M('pebble_brute', 'Pebble Brute', 'hashrock', 5, 'pebblet', 'slam'),
  M('spark_fly', 'Spark Fly', 'hashrock', 10, 'sparkfly', 'spit', 'storm', { fly: true }),
  M('blaze_pup', 'Blaze Pup', 'hashrock', 18, 'blazepup', 'charge', 'fire'),
  M('grindstone', 'The Grindstone', 'hashrock', 30, 'pebblet', 'slam', 'none', { boss: true }),
  M('phisher', 'Phisher', 'whisperwood', 14, 'bluboo', 'lure', 'void'),
  M('mimic', 'Mimic Chest', 'whisperwood', 22, 'vaultle', 'mimic'),
  M('whisper_fly', 'Whisper Fly', 'whisperwood', 28, 'sparkfly', 'spit', 'void', { fly: true }),
  M('silver_tongue', 'The Silver Tongue', 'whisperwood', 35, 'bluboo', 'lure', 'void', { boss: true }),
  M('toll_toad', 'Toll Toad', 'gorge', 25, 'rocketoad', 'lunge', 'storm'),
  M('rope_gnawer', 'Rope Gnawer', 'gorge', 34, 'mossmole', 'melee'),
  M('gust_wisp', 'Gust Wisp', 'gorge', 42, 'drizzlet', 'spit', 'storm'),
  M('span_breaker', 'The Span Breaker', 'gorge', 50, 'rocketoad', 'charge', 'storm', { boss: true }),
  M('fork_wraith', 'Fork Wraith', 'spires', 34, 'bluboo', 'blink', 'frost'),
  M('double_spender', 'Double Spender', 'spires', 46, 'moonhop', 'summon', 'void'),
  M('lag_golem', 'Lag Golem', 'spires', 54, 'pebblet', 'slam', 'frost'),
  M('byzantine', 'The Byzantine General', 'spires', 60, 'vaultle', 'summon', 'frost', { boss: true }),
  M('hype_mirage', 'Hype Mirage', 'dunes', 28, 'drizzlet', 'blink', 'fire'),
  M('pump_scarab', 'Pump Scarab', 'dunes', 38, 'gripcrab', 'charge', 'fire'),
  M('fomo_hound', 'FOMO Hound', 'dunes', 48, 'blazepup', 'lunge', 'fire'),
  M('moon_promise', 'The Moon Promise', 'dunes', 55, 'moonhop', 'lunge', 'fire', { boss: true }),
  M('rug_weaver', 'Rug Weaver', 'ruins', 44, 'gripcrab', 'lunge', 'void'),
  M('exit_rat', 'Exit Liquidity Rat', 'ruins', 52, 'mossmole', 'blink'),
  M('honeypot', 'Honeypot', 'ruins', 58, 'vaultle', 'mimic', 'fire'),
  M('rugpuller', 'The Rugpuller', 'ruins', 65, 'vaultle', 'summon', 'void', { boss: true }),
  M('bog_fear', 'Bog Fear', 'mire', 64, 'slumpslug', 'spit', 'void'),
  M('chase_toad', 'Chase Toad', 'mire', 70, 'rocketoad', 'charge'),
  M('scroll_wisp', 'Endless Scroll', 'mire', 76, 'drizzlet', 'blink', 'void'),
  M('doomscroll', 'The Doomscroll', 'mire', 80, 'slumpslug', 'summon', 'void', { boss: true }),
  M('gold_fever', 'Gold Fever Golem', 'peaks', 74, 'pebblet', 'slam', 'fire'),
  M('ember_hoarder', 'Ember Hoarder', 'peaks', 82, 'blazepup', 'charge', 'fire'),
  M('greed_wisp', 'Greed Wisp', 'peaks', 86, 'sparkfly', 'spit', 'fire', { fly: true }),
  M('insatiable', 'The Insatiable', 'peaks', 90, 'pebblet', 'slam', 'fire', { boss: true }),
  M('leverage_crab', 'Leverage Crab', 'reef', 76, 'sea:crab', 'melee', 'frost'),
  M('margin_eel', 'Margin Eel', 'reef', 86, 'sea:squid', 'spit', 'storm'),
  M('liquidator', 'The Liquidator', 'reef', 92, 'sea:lobster', 'charge', 'frost'),
  M('margin_kraken', 'The Margin Call', 'reef', 95, 'sea:octopus', 'summon', 'storm', { boss: true }),
  M('ego_echo', 'Ego Echo', 'void', 88, 'bluboo', 'blink', 'void'),
  M('doubt_wraith', 'Doubt Wraith', 'void', 93, 'drizzlet', 'spit', 'void'),
  M('hollow_crown', 'The Hollow Crown', 'void', 97, 'vaultle', 'mimic', 'void'),
  M('shadow_self', 'The Shadow Self', 'void', 99, 'self', 'mirror', 'void', { boss: true, final: true }),
];
const WEAK = { fire: 'frost', frost: 'storm', storm: 'fire', void: 'light', none: null };
const tierOfLevel = (L) => Math.min(10, Math.max(1, Math.floor(L / 10) + 1));
for (const m of MONSTERS) {
  const L = m.level, k = m.boss ? (m.final ? 12 : 8) : 1;
  Object.assign(m, {
    tier: tierOfLevel(L), weak: WEAK[m.element],
    hp: Math.round((20 + 6 * L ** 1.3) * k), dmg: Math.round((5 + 1.6 * L) * (m.boss ? 1.4 : 1)), def: Math.round(L * 1.2),
    speed: +(1.4 + Math.min(1.6, L / 60)).toFixed(2), aggro: m.boss ? 12 : 5 + Math.min(3, L / 30),
    xp: Math.round((20 + 6 * L ** 1.3) * 0.9 * k), respawnSecs: m.boss ? 300 + L * 3 : 15 + Math.round(L / 5),
    // tells get shorter (harder to read) as the level rises: the reaction a hero needs, in ms
    tellMs: Math.round(Math.max(320, 1000 - L * 6.5)),
    drop: { core: tierOfLevel(L), coreN: m.boss ? 5 : 1, extra: m.boss ? [[`relic_${Math.max(1, tierOfLevel(L) - 1)}`, 0.2]] : [] },
  });
}

/* ---------- shops: NPC barter (value given ≥ value taken, no change) ---------- */
const tierKeys = (prefixes, from, to) => prefixes.flatMap((p) => Array.from({ length: to - from + 1 }, (_, i) => `${p}_${from + i}`));
const GATHER_KEYS = GATHER.map((s) => s.id), TOOL_KEYS = GATHER.map((s) => s.toolKey);
const SHOPS = [
  { key: 'provisioner', name: 'Provisioner', at: 'provisioner', safe: true, stock: tierKeys(['ration', 'tonic'], 1, 6) },
  { key: 'toolwright', name: 'Toolwright', at: 'toolwright', safe: true, stock: tierKeys(TOOL_KEYS, 1, 5) },
  { key: 'armourer', name: 'Armorer', at: 'armourer', safe: true, stock: tierKeys(GEAR.map((g) => g.key), 1, 4) },
  { key: 'curio', name: 'Curio Trader', at: 'curio', safe: true, stock: tierKeys(GATHER_KEYS, 1, 5) },
  { key: 'caravan', name: 'Dune Caravan', at: 'caravan', stock: [...tierKeys(GATHER_KEYS, 4, 7), ...tierKeys(['ration'], 5, 8)] },
  { key: 'ferryman', name: 'The Ferryman', at: 'ferryman', stock: [...tierKeys(['bridging', 'fishing'], 3, 6), ...tierKeys(['spanner', 'rod'], 4, 6)] },
  { key: 'bogtrader', name: 'Bog Trader', at: 'bogtrader', stock: [...tierKeys(['farming', 'bridging'], 6, 8), ...tierKeys(['tonic'], 6, 8)] },
  { key: 'riftmonger', name: 'Riftmonger', at: 'riftmonger', stock: [...tierKeys(['warding', 'validating'], 7, 9), ...tierKeys(['relic'], 5, 8)] },
  { key: 'reefhand', name: 'Reefhand', at: 'reefhand', stock: [...tierKeys(['fishing'], 7, 9), ...tierKeys(['ration'], 7, 9)] },
];
for (const s of SHOPS) for (const k of s.stock) if (!byKey.has(k)) throw new Error(`shop ${s.key}: no item ${k}`);

/* ---------- regions ---------- */
const REGION_DATA = {
  citadel: { ground: 'town', weather: 'clear', music: 'citadel' },
  meadows: { ground: 'grass', weather: 'breeze', music: 'meadow', skills: ['farming', 'trading', 'spirit'] },
  lakes: { ground: 'grass', weather: 'rain', music: 'lake', skills: ['fishing', 'bridging', 'spirit'] },
  hashrock: { ground: 'crystal', weather: 'clear', music: 'hills', skills: ['hashing', 'spirit'] },
  whisperwood: { ground: 'forest', weather: 'mist', music: 'wood', skills: ['warding', 'validating', 'spirit'] },
  gorge: { ground: 'canyon', weather: 'wind', music: 'gorge', skills: ['bridging', 'fishing', 'spirit'] },
  spires: { ground: 'crystal', weather: 'aurora', music: 'spires', skills: ['validating', 'hashing', 'spirit'] },
  dunes: { ground: 'sand', weather: 'dust', music: 'dunes', skills: ['trading', 'farming', 'spirit'] },
  ruins: { ground: 'ruin', weather: 'ash', music: 'ruins', skills: ['warding', 'hashing', 'fishing', 'spirit'] },
  mire: { ground: 'swamp', weather: 'fog', music: 'mire', skills: ['farming', 'bridging', 'spirit'] },
  peaks: { ground: 'ash', weather: 'embers', music: 'peaks', skills: ['hashing', 'trading', 'spirit'] },
  reef: { ground: 'sand', weather: 'storm', music: 'reef', skills: ['fishing', 'spirit'] },
  void: { ground: 'void', weather: 'void', music: 'void', skills: ['warding', 'validating', 'spirit'] },
};
const regions = REGIONS.map((r) => ({
  id: r.id, ring: r.ring, from: r.from ?? null, to: r.to ?? null, levels: LEVELS[r.id], pvp: r.ring === 3, safe: r.ring === 0,
  ...REGION_LORE[r.id], ...REGION_DATA[r.id], monsters: MONSTERS.filter((m) => m.region === r.id).map((m) => m.key),
}));

/* ---------- quests: checked against the catalogue ---------- */
const quests = QUESTS.map((q, i) => ({ id: i + 1, ...q }));
for (const q of quests) {
  for (const s of q.steps) {
    if (s.type === 'kill' && s.monster !== '*' && !MONSTERS.some((m) => m.key === s.monster)) throw new Error(`quest ${q.key}: no monster ${s.monster}`);
    if (s.type === 'learn' && !LESSONS[s.lesson.split('.')[0]]?.[+s.lesson.split('.')[1] - 1]) throw new Error(`quest ${q.key}: no lesson ${s.lesson}`);
    if (s.type === 'craft' && !byKey.has(s.item)) throw new Error(`quest ${q.key}: no item ${s.item}`);
    if (s.type === 'gather' && !GATHER.some((g) => g.id === s.skill)) throw new Error(`quest ${q.key}: no skill ${s.skill}`);
    if (s.type === 'work' && !WORK_KINDS.has(s.station)) throw new Error(`quest ${q.key}: no station ${s.station}`);
  }
  for (const [k] of q.rewards.items || []) if (!byKey.has(k)) throw new Error(`quest ${q.key}: no item ${k}`);
  for (const k of Object.keys(q.rewards.xp || {})) if (!(k in SKILL_INDEX)) throw new Error(`quest ${q.key}: no skill ${k}`);
  for (const a of q.after || []) if (!quests.some((o) => o.key === a)) throw new Error(`quest ${q.key}: no quest ${a}`);
}

/* ---------- the rules everyone shares (SPEC.md "Numbers") ---------- */
const RULES = {
  itemBase: '4 << 200', // ledger id = KIND_ITEM | 4 << 200 | id
  pack: { slots: 28, stack: 9999 },             // what a hero carries (off-chain, at risk outside the walls)
  grave: { ownerSecs: 600, publicSecs: 3000 },  // 10 min the owner's, then 50 more anyone's, then gone
  xpPerHourCap: 300000,                         // per skill, the server's bound
  xpPerDayCap: 2000000,                         // per skill, the diamond's bound (citadelRecordXp)
  questPointsMax: 1000,
  talentEvery: 10,                              // a talent point per ten levels in that skill
  respecCost: [['core_3', 5]],                  // a respec at a Guild Hall
  noise: { risePerHour: 4, perKill: 0.15, perPurify: 3, boss: 100 },
  beacon: { holdSecs: 86400, buffPct: 10, waveSecs: 45 },
  campfire: { secs: 1200, cost: [['farming_1', 2]] },
  bridge: { secs: 7 * 86400, cost: (t) => [[`bridging_${t}`, 6], [`hashing_${t}`, 2]] },
  shrine: { secs: 3 * 86400, cost: [['spirit_1', 5]] },
  waystone: { cost: [['bridging_1', 1]] },
  sign: { phrases: ['Danger ahead', 'Rest here', 'Be still', 'Treasure nearby', 'Beacon needs light', 'Bridge out', 'Well met', 'Go back', 'Keep going', 'Breathe'] },
  combat: { parryMs: 120, perfectDodgeMs: 250, slowmoMs: 400, postureMax: 100, critMult: 1.8,
    // a hero's stats: base + realm gear + citadel gear + skill levels (SPEC.md "Combat numbers")
    perLevel: { atk: 1.2, def: 1.0, mag: 1.2, hp: 10 } },
};
// bridge cost is a function above; keep the JSON plain
const rulesJson = { ...RULES, bridge: { secs: RULES.bridge.secs, cost: '[[`bridging_${tier}`, 6], [`hashing_${tier}`, 2]]' } };

const catalogue = {
  comment: 'The Sendlands catalogue (game/tools/citadel-catalogue.mjs writes it; realm/citadel/SPEC.md explains it). Item ids are positions + 1 and only grow.',
  version: 1,
  xp: XP,
  tiers: TIERS,
  skills: SKILLS.map((s, i) => ({ index: i, ...s, actionXp: s.resource ? Array.from({ length: 10 }, (_, t) => actionXp(t + 1)) : null,
    actionSecs: s.resource ? Array.from({ length: 10 }, (_, t) => actionSecs(t + 1)) : null, talents: TALENTS[s.id].map(([name, list]) => ({ name, talents: list })) })),
  lessons: LESSONS,
  items,
  recipes,
  shops: SHOPS,
  monsters: MONSTERS,
  regions,
  quests,
  rules: rulesJson,
};
const json = JSON.stringify(catalogue, null, 1) + '\n';
if (process.argv.includes('--check')) {
  let disk = '';
  try { disk = readFileSync(OUT, 'utf8'); } catch {}
  if (disk !== json) { console.error('citadel-catalogue.json is stale: run node game/tools/citadel-catalogue.mjs'); process.exit(1); }
  console.log(`citadel catalogue current: ${items.length} items, ${recipes.length} recipes, ${MONSTERS.length} monsters, ${quests.length} quests`);
} else {
  writeFileSync(OUT, json);
  console.log(`wrote ${OUT}: ${items.length} items, ${recipes.length} recipes, ${MONSTERS.length} monsters, ${quests.length} quests, ${SHOPS.length} shops`);
}
