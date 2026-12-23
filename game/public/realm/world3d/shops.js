/* ============================================================================
   Shops, sell prices and crafting recipes for the 3D world. Edit freely.

   - SHOPS: keyed by the building's sign name in /realm/world3d (the object's
     name in AREAS). `stock` is [id, price in coins]; ids are gear from
     /realm/items.js (GAME.ITEMS) or consumables below. Gear is never sold for
     coins: commons are free in the Armoury, rarer pieces are bought for SEND
     at the Realm Gate (the price here is ignored for gear).
   - SELL: what a shop pays (in coins) for one of each bag item.
   - RECIPES: potions made at the crafting table in the Blacksmith. `needs` are
     bag items (monster drops, consumables); `coins` is an extra fee; `qty`
     makes more than one. Gear recipes are the diamond's (the catalog's
     `recipes`, crafted on-chain).
   - CONSUMABLES: bag items you can drink / eat for HP (click them in the bag,
     or press H for the best potion you have).
   ============================================================================ */

import { BLOCKS, BLOCK_IDS } from './blocks.js';

export const CONSUMABLES = {
  health_potion: { name: 'Health Potion', heal: 40, emoji: '\u{1F9EA}' },
  big_potion:    { name: 'Big Potion',    heal: 100, emoji: '⚗️' },
  apple:         { name: 'Apple',         heal: 10, emoji: '\u{1F34E}' },
  smoke_bomb:    { name: 'Smoke Bomb',    smoke: 2.5, emoji: '\u{1F4A8}' }, // vanish for a moment (N)
};

export const SHOPS = {
  'General Store': {
    keeper: 'Wren',
    greeting: 'Potions, odds and ends and a little gossip. What will it be?',
    stock: [['health_potion', 15], ['big_potion', 45], ['smoke_bomb', 25], ['apprentice_wand', 45], ['fire_wand', 140], ['ice_wand', 160],
      ['oak_staff', 70], ['thunder_staff', 260], ['tome_of_sparks', 60], ['crystal_orb', 220], ['wizard_hat', 40], ['mage_robe', 80]],
  },
  'The Armory': {
    keeper: 'Mira',
    greeting: 'Steel for the brave. Bring me goblin ears and we can talk.',
    stock: [['iron_sword', 50], ['wooden_shield', 35], ['iron_helm', 45], ['leather_boots', 25], ['cutlass', 110], ['boomerang', 120],
      ['chainmail', 120], ['steel_armor', 160], ['tower_shield', 140], ['mirror_shield', 240], ['iron_greaves', 70],
      ['hermes_sandals', 220], ['windrunner_boots', 200]],
  },
  'Seed Shop': {
    keeper: 'Farmer Bo',
    greeting: 'Seeds for your plot! Carrots are quick, pumpkins pay best.',
    stock: [['carrot_seed', 2], ['wheat_seed', 3], ['pumpkin_seed', 10]],
  },
  "Builder's Yard": {
    keeper: 'Mason',
    greeting: 'Blocks by the piece! Build whatever you like on your own plot.',
    stock: BLOCK_IDS.map((id) => ['block_' + id, BLOCKS[id].price]),
  },
  'Fruit Stall': {
    keeper: 'Old Fenn',
    greeting: 'Fresh from the fields! Mind the slimes on your way out.',
    stock: [['apple', 4], ['health_potion', 18]],
  },
};

export const SELL = { carrot: 3, wheat: 4, pumpkin: 45, slime_gel: 3, spore_cap: 4, bat_fang: 5, goblin_ear: 8, royal_jelly: 40, health_potion: 6, big_potion: 18, apple: 1, smoke_bomb: 8 };

export const RECIPES = [
  { id: 'health_potion', needs: { slime_gel: 2, spore_cap: 1 }, coins: 0, qty: 2 },
  { id: 'big_potion', needs: { royal_jelly: 1, slime_gel: 3 }, coins: 10 },
];
