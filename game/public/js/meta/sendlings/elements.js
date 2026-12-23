// Elemental Sendlings, as the game names and shows them (contracts/sendlings/ELEMENTS.md). The chain decides a
// Sendling's element (its box's), its gear's tier (level / 10, at most 9: tier 0 is the plain base set and does
// nothing) and the branch its holder picked at each tier; this file is the names, the colours and the powers.
// Pure data and small helpers: node tests import it, elementgear.js draws from it, panel.js lists it.
//
//   ELEMENTS[e]              { id, name, icon, palette, branches: [{ name, skill }, { name, skill }], tiers[10] }
//   powerOf(e, tier, branch) { name, text } the special power a picked tier brings
//   gearTitle(e, tier)       "Ember Bracers": what its gear is called at a tier
//   gearOf(view)             { gear, style }: the tier and branch its gear shows (the highest tier picked)

/** The skill each branch hones, by the chain's order (LibSendlingStats): 0 Attack … 12 Spirit. */
const SK = { attack: 0, defence: 1, magic: 2, vitality: 3, hashing: 4, farming: 5, fishing: 6, forging: 7, trading: 8, warding: 9, validating: 10, bridging: 11, spirit: 12 };

export const ELEMENTS = [
  {
    id: "fire",
    name: "Fire",
    icon: "🔥",
    // real flame: a deep red base, orange body, yellow tips, a white-blue core at the hottest
    palette: { base: "#7a1d06", body: "#ff5a1a", tip: "#ffc53d", core: "#fff6d6", hot: "#9fd8ff", metal: "#3a3330" },
    pieces: ["Bracers", "Mantle", "Circlet"],
    branches: [
      { name: "Blaze", skill: SK.attack, powers: ["Spark Jab", "Kindled Fist", "Searing Swing", "Ember Rush", "Flame Lash", "Blaze Dash", "Inferno Strike", "Wildfire Wake", "Phoenix Dive"] },
      { name: "Forge-heart", skill: SK.forging, powers: ["Warm Anvil", "Bellows Breath", "Red-hot Tongs", "Quench Hiss", "Molten Pour", "Tempered Edge", "Crucible Heart", "Starforge", "Phoenix Forge"] },
    ],
    tiers: ["Cold Iron", "Spark", "Kindling", "Ember", "Flame", "Blaze", "Inferno", "Wildfire", "Sunfire", "Phoenix"],
    lines: [
      "plain iron, cold to the touch",
      "a spark catches at the wrists",
      "kindling smoulders in the seams",
      "embers glow and drift upward",
      "real flame licks the edges",
      "the flames run tall and fast",
      "the heat bends the air around you",
      "fire trails every step",
      "a white-hot core burns at the center",
      "flame wings unfold from your back",
    ],
  },
  {
    id: "water",
    name: "Water",
    icon: "💧",
    // clear water: pale aqua highlights, sea blue, deep teal, white foam
    palette: { base: "#0b4f6c", body: "#1fa3c7", tip: "#a7ecff", core: "#e8fbff", hot: "#ffffff", metal: "#2d4a55" },
    pieces: ["Wristflows", "Cascade", "Halo"],
    branches: [
      { name: "Tide", skill: SK.fishing, powers: ["Ripple Cast", "Lure Current", "Shoal Call", "Undertow", "Riptide Reel", "Tidal Pull", "Deepwater Sense", "Leviathan Call", "Ocean's Hand"] },
      { name: "Spring", skill: SK.vitality, powers: ["Dewdrop", "Cool Sip", "Mending Mist", "Fresh Spring", "Healing Rain", "Clear Pool", "Wellspring", "Lifewater", "Fountain of Youth"] },
    ],
    tiers: ["Dry Shell", "Dew", "Drizzle", "Brook", "Stream", "River", "Torrent", "Tide", "Maelstrom", "Ocean"],
    lines: [
      "a dry shell band, waiting for water",
      "dew beads on the shell",
      "a fine drizzle circles the wrists",
      "a little brook runs round each arm",
      "a clear stream flows over your shoulders",
      "a river ribbon wraps your back",
      "the water rushes and foams",
      "the tide rises and falls with your breath",
      "a whirlpool spins at your back",
      "an ocean of light-filled water rolls around you",
    ],
  },
  {
    id: "earth",
    name: "Earth",
    icon: "🪨",
    // rock and soil: dark basalt, sandstone, moss green, amber and quartz in the veins
    palette: { base: "#3b342d", body: "#8a7560", tip: "#c9b38f", core: "#f3c969", hot: "#9be36b", metal: "#5d5148" },
    pieces: ["Gauntlets", "Pauldrons", "Crown"],
    branches: [
      { name: "Bastion", skill: SK.defence, powers: ["Pebble Guard", "Clay Skin", "Slate Shield", "Stone Wall", "Granite Hide", "Basalt Bulwark", "Quartz Aegis", "Mountain Stance", "Worldheart Ward"] },
      { name: "Grove", skill: SK.farming, powers: ["Seed Pocket", "Moss Touch", "Root Grip", "Green Thumb", "Bloom Step", "Orchard Hand", "Rich Soil", "Old Growth", "Worldtree"] },
    ],
    tiers: ["Bare Stone", "Pebble", "Clay", "Slate", "Granite", "Basalt", "Quartz", "Crystal", "Mountain", "Worldheart"],
    lines: [
      "bare gray stone, plain and heavy",
      "pebbles set into the stone",
      "red clay smoothed over the plates",
      "layered slate overlaps like scales",
      "speckled granite, hard as a cliff",
      "dark basalt with glowing seams",
      "quartz points break through the rock",
      "crystal veins light up from within",
      "rock shards orbit like small mountains",
      "the earth's own heart glows in your crown",
    ],
  },
  {
    id: "air",
    name: "Air",
    icon: "🌬️",
    // sky and wind: pale cloud white, soft sky blue, silver, a warm sunlit gold
    palette: { base: "#8fb7d6", body: "#d7eefc", tip: "#ffffff", core: "#fff4c2", hot: "#f6d77a", metal: "#9aa8b4" },
    pieces: ["Wind Cuffs", "Wings", "Cloud Crest"],
    branches: [
      { name: "Gale", skill: SK.bridging, powers: ["Light Step", "Tailwind", "Updraft", "Gust Hop", "Slipstream", "Gale Run", "Jetstream", "Squall Leap", "Skyborne"] },
      { name: "Zephyr", skill: SK.trading, powers: ["Whisper", "Fair Wind", "Warm Breeze", "Market Draft", "Trade Wind", "Golden Zephyr", "Monsoon Fortune", "Sky Caravan", "Windfall"] },
    ],
    tiers: ["Still Cloth", "Breath", "Breeze", "Gust", "Draft", "Wind", "Gale", "Squall", "Tempest", "Skyborn"],
    lines: [
      "plain cloth cuffs, perfectly still",
      "a breath stirs the cloth",
      "a breeze ripples round the wrists",
      "gusts lift little leaves around you",
      "wisps of cloud trail behind",
      "wind ribbons wrap your shoulders",
      "the gale streams out in long lines",
      "a squall spins round your back",
      "a small tempest swirls overhead",
      "cloud wings carry the whole sky with you",
    ],
  },
  {
    id: "lightning",
    name: "Lightning",
    icon: "⚡",
    // electricity: violet-blue arcs, cyan glow, white-hot strike, dark charged metal
    palette: { base: "#262b45", body: "#5a7cff", tip: "#8ff3ff", core: "#ffffff", hot: "#c9a7ff", metal: "#3d4250" },
    pieces: ["Coils", "Capacitors", "Storm Crown"],
    branches: [
      { name: "Surge", skill: SK.hashing, powers: ["Static Tap", "Quick Charge", "Spark Hash", "Overclock", "Arc Burst", "Bolt Miner", "Thunder Rig", "Storm Engine", "Skyfire Core"] },
      { name: "Beacon", skill: SK.validating, powers: ["Glow Tick", "Steady Pulse", "Signal Check", "Grid Watch", "Beacon Light", "True Current", "Lightning Seal", "Storm Oracle", "Final Strike"] },
    ],
    tiers: ["Bare Copper", "Static", "Crackle", "Charge", "Arc", "Bolt", "Thunder", "Storm", "Fulgur", "Skyfire"],
    lines: [
      "plain copper coils, quiet",
      "static crackles when you move",
      "sparks jump between the coils",
      "the coils hum with charge",
      "blue arcs leap across your back",
      "bolts snap from coil to coil",
      "thunder rolls when you land",
      "a storm cloud gathers overhead",
      "branching lightning wraps you",
      "a ball of skyfire crowns you",
    ],
  },
  {
    id: "ice",
    name: "Ice",
    icon: "❄️",
    // ice: clear blue-white, glacier cyan, deep blue cracks, white frost
    palette: { base: "#2b5f8a", body: "#9fdcff", tip: "#e9f8ff", core: "#ffffff", hot: "#b9a7ff", metal: "#6f8ea8" },
    pieces: ["Frost Bands", "Shards", "Snow Crown"],
    branches: [
      { name: "Glacier", skill: SK.warding, powers: ["Frost Skin", "Cold Shoulder", "Ice Wall", "Sleet Screen", "Hail Guard", "Floe Shield", "Glacier Ward", "Permafrost", "Polar Fortress"] },
      { name: "Rime", skill: SK.magic, powers: ["Frost Rune", "Snowflake Charm", "Rime Spell", "Ice Mirror", "Hailstorm Cast", "Crystal Sight", "Aurora Weave", "Diamond Dust", "Northern Star"] },
    ],
    tiers: ["Plain Glass", "Frost", "Rime", "Sleet", "Hail", "Floe", "Glacier", "Permafrost", "Blizzard", "Polar Crown"],
    lines: [
      "plain glass bands, clear and cold",
      "frost creeps across the glass",
      "feathery rime grows on the edges",
      "sleet ticks against the bands",
      "hailstones circle you",
      "ice floes drift at your back",
      "glacier blue fills the shards",
      "frost that never melts",
      "a blizzard swirls around you",
      "a crown of ice crystals and an aurora",
    ],
  },
];

/** The special power tier `tier` (1–9) brings on `branch` (0 or 1): its name and what it does. */
export function powerOf(element, tier, branch) {
  const E = ELEMENTS[element];
  const B = E?.branches[branch];
  if (!B || tier < 1 || tier > 9) return null;
  return { name: B.powers[tier - 1], text: `${E.tiers[tier]}: ${E.lines[tier]}. +1 to every skill and +${tier} ${SKILL_NAMES[B.skill]}.` };
}

/**
 * The gear a Sendling shows, from its sendlingElementOf view: the highest skill-tree tier picked (0: the plain base set)
 * and the branch taken there. { gear, style }
 */
export function gearOf(view) {
  for (let t = 9; t >= 1; t--) if (view?.picked?.[t - 1]) return { gear: t, style: Number(view.branch?.[t - 1]) === 1 ? 1 : 0 };
  return { gear: 0, style: 0 };
}

/** What a Sendling's element gear is called at a tier: "Ember Bracers". */
export const gearTitle = (element, tier) => `${ELEMENTS[element]?.tiers[Math.max(0, Math.min(9, tier))] ?? ""} ${ELEMENTS[element]?.pieces[0] ?? ""}`.trim();

const SKILL_NAMES = ["Attack", "Defense", "Magic", "Vitality", "Hashing", "Farming", "Fishing", "Forging", "Trading", "Warding", "Validating", "Bridging", "Spirit"];
