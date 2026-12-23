// "Describe it": a world's first draft from a few words (game/KIT.md "Describe your world"). Pure (no DOM, no three.js),
// so the server (meta/kitbrain.mjs) and the page read the same lists, the same checks and the same layout.
//
// A description becomes a PLAN, never a world directly: what the land is, the sky and weather, the colours, which kit
// pieces stand in it (only pieces the catalogue has: planSchema's enums), its characters, quest and welcome board. The
// plan comes from Claude on the server (a strict JSON schema: kitbrain.mjs) or from keywordPlan here (the template
// picker, when the brain is off, over its caps, or for a guest). planOf checks a plan whatever made it; layoutPlan puts
// its pieces on the land (a walled castle of towers, walls and rooms; buildings round a plaza; nature, rides and fun
// clear of them; sea life in the water); draftWorld sends the result through format.js normalise, the one sanitiser.
// The description itself is never drawn: every word in the world is the plan's own (or a template's), plain text.
//
//   planSchema()            the JSON schema a plan is held to (structured outputs: only real pieces)
//   planOf(raw)             → a plan with every field checked (unknown pieces dropped, text cut to size)
//   keywordPlan(text)       → a plan from the description's words alone (no model)
//   draftWorld(plan, seed)  → { doc, problems }: the world, normalised
import { BIOMES, BUILDINGS, KITS, MUSIC, NATURE, NPC_LOOKS, QUIRKS, ROOM_REFS, VEHICLES, nameOf, sizeOf } from "./catalogue.js";
import { LIMITS, SKIES, STYLES, WEATHERS, normalise, text } from "./format.js";
import { round1 as r1, mulberry as rng } from "../helpers.js";

/** How much a description and a plan may hold. */
export const DRAFT = { text: 400, buildings: 10, nature: 10, fun: 10, characters: 6, lines: 3, steps: 8 };
const KIT_BUILD = ["castle", "tower", "hall", "pavilion", "arch", "kiosk", "stage", "dome", "column", "fountain", "keep", "greathall", "chapel", "well", "drumtower", "squaretower", "gatehouse", "fountaintiered", "fountainrill", "banner", "sign", "board", ...ROOM_REFS];
/** The buildings a plan can have: the kit's own ("kit:hall") and the Universe's landmarks ("building:amm"). */
export const BUILD_PIECES = [...KIT_BUILD.filter((r) => KITS.some((k) => k[0] === r)).map((r) => `kit:${r}`), ...BUILDINGS.map((b) => `building:${b[0]}`)];
export const NATURE_PIECES = NATURE.map((n) => n[0]);
/** Quirks and rides: "quirk:gong", "vehicle:bike". */
export const FUN_PIECES = [...QUIRKS.map((q) => `quirk:${q[0]}`), ...VEHICLES.map((v) => `vehicle:${v[0]}`)];
export const SHAPES = ["one", "twin", "archipelago", "contained"];
export const SIZES = ["small", "medium", "large"];
export const AMOUNTS = ["few", "some", "many"];
const HOW_MANY = ["one", "two", "three"];
const COLOUR_KEYS = ["accent", "walls", "roofs", "trim", "ground", "water", "stone"];

// --- the schema -----------------------------------------------------------------------------------------------------
const S = { type: "string" };
const en = (list) => ({ type: "string", enum: list });
const obj = (props, description) => ({ type: "object", ...(description ? { description } : {}), properties: props, required: Object.keys(props), additionalProperties: false });
const arr = (items, description) => ({ type: "array", ...(description ? { description } : {}), items });
/** The plan's JSON schema (structured outputs: every object closed, every field required, pieces only from the enums). */
export function planSchema() {
  return obj({
    name: { type: "string", description: `The world's name, at most ${LIMITS.name} characters.` },
    about: { type: "string", description: "One sentence about the world, for its card on the Worlds page." },
    land: obj({ shape: en(SHAPES), size: en(SIZES), biome: en(BIOMES), plants: en(["lush", "some", "none"]), water: en(["sea", "none"]), hills: en(["none", "few", "many"]) }, "one: one island; twin: two bridged; archipelago: four bridged; contained: one land on the water whose shore is the edge (best for a castle on a lake)."),
    sky: obj({ time: en(SKIES), weather: en(WEATHERS), music: en(MUSIC), color: { type: "string", description: 'A sky color as "#rrggbb", or "" for the time of day\'s own.' } }),
    style: en(STYLES),
    colours: obj(Object.fromEntries(COLOUR_KEYS.map((k) => [k, S])), 'Each "#rrggbb" or "" for the default. walls and roofs are the kit buildings\'; stone is the castle\'s.'),
    castle: en(["none", "walled"]),
    buildings: arr(obj({ piece: en(BUILD_PIECES), label: S, title: S, text: S }), `At most ${DRAFT.buildings}. kit:room… pieces are rooms inside a walled castle. label: its name over it; title and text: what its screen says when visitors walk up (plain words, no links).`),
    nature: arr(obj({ piece: en(NATURE_PIECES), amount: en(AMOUNTS) }), `At most ${DRAFT.nature}. sea:… pieces swim in the sea (only with water "sea").`),
    fun: arr(obj({ piece: en(FUN_PIECES), amount: en(HOW_MANY) }), `Quirks and rides, at most ${DRAFT.fun}. vehicle:jetski only with water "sea".`),
    characters: arr(obj({ look: en(NPC_LOOKS), name: S, lines: arr(S), near: { type: "integer", description: "The index of the building they stand by, or -1." } }), `At most ${DRAFT.characters}, each with up to ${DRAFT.lines} short lines.`),
    quest: obj({ title: S, intro: S, done: S, steps: arr(obj({ at: { type: "string", description: '"board", "b<N>" (building N) or "c<N>" (character N).' }, title: S, hint: S }), `At most ${DRAFT.steps}, in the order visitors walk them.`) }),
    board: obj({ look: { type: "integer", description: "The welcome board's look, 1 to 10." }, title: S, text: S }),
  });
}

// --- checking a plan ------------------------------------------------------------------------------------------------
const pick = (v, list, def) => (list.includes(v) ? v : def);
const hex = (v) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : "");
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
/** A plan with every field checked: unknown pieces dropped, text plain and cut to size, numbers in range. */
export function planOf(raw) {
  const p = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const L = p.land ?? {}, K = p.sky ?? {}, C = p.colours ?? {}, Q = p.quest ?? {}, B = p.board ?? {};
  const water = pick(L.water, ["sea", "none"], "sea");
  const shape = pick(L.shape, SHAPES, "one");
  const wet = water === "sea" || shape === "contained";
  const buildings = list(p.buildings, DRAFT.buildings * 2)
    .filter((b) => BUILD_PIECES.includes(b?.piece))
    .slice(0, DRAFT.buildings)
    .map((b) => ({ piece: b.piece, label: text(b.label, LIMITS.label), title: text(b.title, LIMITS.label), text: text(b.text, LIMITS.screen, { lines: true }) }));
  const characters = list(p.characters, DRAFT.characters * 2)
    .filter((c) => NPC_LOOKS.includes(c?.look))
    .slice(0, DRAFT.characters)
    .map((c) => ({ look: c.look, name: text(c.name, LIMITS.label), lines: list(c.lines, DRAFT.lines).map((l) => text(l, LIMITS.text)).filter(Boolean), near: Number.isInteger(c.near) && c.near >= 0 && c.near < buildings.length ? c.near : -1 }));
  const at = (v) => (v === "board" ? v : /^b\d$/.test(v) && Number(v.slice(1)) < buildings.length ? v : /^c\d$/.test(v) && Number(v.slice(1)) < characters.length ? v : null);
  return {
    name: text(p.name, LIMITS.name) || "My world",
    about: text(p.about, LIMITS.text),
    land: { shape, size: pick(L.size, SIZES, "medium"), biome: pick(L.biome, BIOMES, "commons"), plants: pick(L.plants, ["lush", "some", "none"], "some"), water: shape === "contained" ? "sea" : water, hills: pick(L.hills, ["none", "few", "many"], "none") },
    sky: { time: pick(K.time, SKIES, "auto"), weather: pick(K.weather, WEATHERS, "none"), music: pick(K.music, MUSIC, "title"), color: hex(K.color) },
    style: pick(p.style, STYLES, "rounded"),
    colours: Object.fromEntries(COLOUR_KEYS.map((k) => [k, hex(C[k])])),
    castle: pick(p.castle, ["none", "walled"], "none"),
    buildings,
    nature: list(p.nature, DRAFT.nature * 2).filter((n) => NATURE_PIECES.includes(n?.piece) && (wet || !n.piece.startsWith("sea:"))).slice(0, DRAFT.nature).map((n) => ({ piece: n.piece, amount: pick(n.amount, AMOUNTS, "some") })),
    fun: list(p.fun, DRAFT.fun * 2).filter((f) => FUN_PIECES.includes(f?.piece) && (wet || f.piece !== "vehicle:jetski")).slice(0, DRAFT.fun).map((f) => ({ piece: f.piece, amount: pick(f.amount, HOW_MANY, "one") })),
    characters,
    quest: { title: text(Q.title, LIMITS.label), intro: text(Q.intro, LIMITS.text, { lines: true }), done: text(Q.done, LIMITS.text, { lines: true }), steps: list(Q.steps, DRAFT.steps).filter((s) => at(s?.at)).map((s) => ({ at: s.at, title: text(s.title, LIMITS.label), hint: text(s.hint, LIMITS.text) })) },
    board: { look: Math.min(10, Math.max(1, Math.round(Number(B.look) || 1))), title: text(B.title, LIMITS.label), text: text(B.text, LIMITS.screen, { lines: true }) },
  };
}

// --- the template picker: a plan from the description's words ---------------------------------------------------------
/** Moods a description can have: the words that say it, and what they bring. (The first one found leads.) */
const MOODS = [
  { id: "snow", re: /\b(snow\w*|winter\w*|ice|icy|frozen|frost\w*|arctic|polar|alpine|ski\w*|christmas|xmas|glacier\w*|igloo\w*)\b/, adj: "Snowy", biome: "heights", weather: "snow", music: "valley", nature: [["pine", "many"], ["birch", "some"], ["rock", "few"]], fun: [["vehicle:sled", "two"], ["quirk:ball", "one"]], colours: { accent: "#7fd3ff", walls: "#f2f6fa", roofs: "#5b7fa6", trim: "#ffffff", ground: "#e8eef4", stone: "#d9dee6" }, looks: ["shibe", "whale"] },
  { id: "desert", re: /\b(desert\w*|sand\w*|dunes?|oasis|cactus|cacti|pyramids?|canyons?|mesa)\b/, adj: "Sunbaked", biome: "treasury", nature: [["rock", "many"], ["palm", "some"]], fun: [["vehicle:atv", "two"], ["quirk:well", "one"]], colours: { accent: "#ff9a3c", walls: "#f1dcb4", roofs: "#c4622d", ground: "#d9a86c", stone: "#e0c49a" }, looks: ["rooster", "raccoon"] },
  { id: "beach", re: /\b(beach\w*|tropic\w*|surf\w*|lagoon|coast\w*|summer|paradise|shore|palms?|coral|reef)\b/, adj: "Sunny", biome: "fair", water: true, nature: [["palm", "many"], ["sea:dolphin", "some"], ["sea:turtle", "some"], ["sea:clownfish", "few"]], fun: [["quirk:ball", "two"], ["vehicle:jetski", "two"], ["quirk:duck", "one"]], colours: { accent: "#ff7ab6", walls: "#fff4e0", roofs: "#2fb7b0", ground: "#e9d39a" }, looks: ["ribbit", "whale"] },
  { id: "space", re: /\b(crystal\w*|neon|space|cyber\w*|future\w*|futuristic|sci-?fi|robots?|galax\w*|stars?|cosmic|alien\w*|glow\w*)\b/, adj: "Crystal", biome: "palace", style: "ribbon", time: "night", nature: [["crystal", "many"], ["palm", "few"]], fun: [["quirk:portal", "one"], ["quirk:disco", "one"]], colours: { accent: "#4df3ff", walls: "#1c2240", roofs: "#8a5cff", trim: "#4df3ff", ground: "#2a2f55" }, looks: ["upbot", "moonkid", "glitchcat"] },
  { id: "spooky", re: /\b(spooky|haunted|ghosts?|halloween|graveyard|creepy|vampire\w*|witch\w*|shadow\w*)\b/, adj: "Misty", biome: "keep", time: "night", weather: "fog", nature: [["oak", "many"], ["hideout", "some"], ["rock", "some"]], fun: [["quirk:cloud", "one"], ["quirk:dnp", "one"]], buildings: ["building:ghosts"], colours: { accent: "#9b6bff", walls: "#3a3346", roofs: "#1f1a28", ground: "#2e3a2c" }, looks: ["wizard", "anon"] },
  { id: "forest", re: /\b(forest\w*|woods?|woodland|jungle|elves|elf|enchanted|fairy|fairies|grove|treehouse\w*|mushroom\w*)\b/, adj: "Enchanted", biome: "keep", nature: [["oak", "many"], ["pine", "some"], ["birch", "some"], ["hideout", "few"]], fun: [["quirk:shroom", "two"], ["quirk:rock", "one"]], colours: { accent: "#9be15d", walls: "#e9dfc7", roofs: "#3f6b3a", ground: "#3d5a32" }, looks: ["ribbit", "feels"] },
  { id: "garden", re: /\b(gardens?|flowers?|blossom\w*|cherry|spring|zen|tulips?|roses?|bloom\w*|petals?)\b/, adj: "Blossom", biome: "gardens", nature: [["cherry", "many"], ["flowers:tulip", "some"], ["flowers:daisy", "some"], ["azalea", "some"]], fun: [["quirk:selfie", "one"], ["quirk:cat", "one"]], buildings: ["kit:fountaintiered"], colours: { accent: "#ff8fc8", walls: "#fff6f0", roofs: "#d65a8e", ground: "#6fae5a" }, looks: ["hammy", "fren"] },
  { id: "farm", re: /\b(farm\w*|village\w*|countryside|meadow\w*|barns?|ranch\w*|orchard\w*|cottage\w*|harvest)\b/, adj: "Meadow", biome: "farms", nature: [["apple", "some"], ["flowers:poppy", "some"], ["grass", "some"], ["oak", "few"]], fun: [["vehicle:atv", "one"], ["quirk:duck", "two"]], buildings: ["building:farm", "building:referral", "kit:kiosk"], colours: { accent: "#ffcf3c", walls: "#f7efe0", roofs: "#b5462c", ground: "#7fa94c" }, looks: ["rooster", "bull"] },
];
const FEATURES = [
  { id: "castle", re: /\b(castles?|fortress\w*|forts?|medieval|kingdoms?|kings?|queens?|knights?|citadel|dragons?|princess\w*|prince|throne)\b/, noun: "Castle", castle: true, rooms: ["roomgate", "room", "roomlibrary", "roomtreasury", "roomforge"], buildings: ["kit:well", "kit:chapel"], looks: ["wizard"], music: "kingdom", stone: true },
  { id: "market", re: /\b(markets?|bazaars?|shops?|stores?|stalls?|trade\w*|traders?|merchants?|mall|fair)\b/, noun: "Market", buildings: ["building:market", "kit:kiosk", "kit:kiosk", "building:shop", "kit:pavilion"], looks: ["raccoon", "hammy"] },
  { id: "town", re: /\b(towns?|city|cities|streets?|plaza|square|downtown|neighbou?rhood)\b/, noun: "Town", buildings: ["building:gauge", "building:referral", "kit:hall", "building:crier"], looks: ["fren", "chad"] },
  { id: "party", re: /\b(party|parties|festival\w*|carnival\w*|concerts?|music|disco|danc\w*|fireworks?|celebrat\w*|rave)\b/, noun: "Festival", buildings: ["kit:stage"], fun: [["quirk:disco", "one"], ["quirk:cannon", "two"]], looks: ["chad", "moonkid"], music: "arena" },
  { id: "sport", re: /\b(bikes?|biking|race\w*|racing|moto\w*|stunts?|skate\w*|atvs?|quads?|off-?road|track)\b/, noun: "Park", weak: true, fun: [["vehicle:bike", "two"], ["vehicle:moto", "two"], ["vehicle:atv", "one"]], hills: "many" },
  { id: "learn", re: /\b(library|libraries|school\w*|learn\w*|study|museum\w*|books?|academy|university)\b/, noun: "Academy", buildings: ["building:codex", "building:uri", "kit:hall"], looks: ["gigabrain", "wizard"] },
  { id: "treasure", re: /\b(treasure\w*|gold\w*|vaults?|pirates?|loot|gems?|jewels?)\b/, noun: "Treasure Isle", buildings: ["building:treasure", "kit:dome"], fun: [["quirk:well", "one"]], looks: ["ape", "whale"] },
  { id: "arena", re: /\b(arenas?|colosseum|stadium\w*|games|sports?|tournament\w*|battle\w*)\b/, noun: "Arena", buildings: ["building:arena", "building:train"], looks: ["bull", "chad"] },
  { id: "lighthouse", re: /\b(lighthouse\w*|harbou?rs?|ports?|docks?|boats?|ships?|sailors?)\b/, noun: "Harbor", buildings: ["building:ladder", "building:treasureDrop"], water: true, fun: [["vehicle:jetski", "two"]], looks: ["whale", "ribbit"] },
  { id: "mountain", re: /\b(mountains?|hills?|peaks?|valleys?|cliffs?|highlands?)\b/, noun: "Highlands", weak: true, hills: "many" },
];
const WATER = /\b(lakes?|seas?|ocean\w*|rivers?|ponds?|water\w*|islands?|isles?|bay|waves?|swim\w*|dolphins?|whales?|fish\w*)\b/;
const SEA_WORDS = [["dolphin", "sea:dolphin"], ["whale", "sea:orca"], ["orca", "sea:orca"], ["turtle", "sea:turtle"], ["jelly", "sea:jelly"], ["manta", "sea:manta"], ["puffer", "sea:puffer"], ["clownfish", "sea:clownfish"], ["stingray", "sea:stingray"], ["octopus", "sea:octopus"]];
const FUN_WORDS = [["gong", "quirk:gong"], ["cat", "quirk:cat"], ["kitten", "quirk:cat"], ["duck", "quirk:duck"], ["zipline", "quirk:zip"], ["zip line", "quirk:zip"], ["confetti", "quirk:cannon"], ["fireworks", "quirk:cannon"], ["selfie", "quirk:selfie"], ["photo", "quirk:selfie"], ["wish", "quirk:well"], ["mushroom", "quirk:shroom"], ["trampoline", "quirk:shroom"], ["bounce", "quirk:shroom"], ["beach ball", "quirk:ball"], ["hat", "quirk:hats"], ["button", "quirk:dnp"], ["snowmobile", "vehicle:sled"], ["sled", "vehicle:sled"], ["jet ski", "vehicle:jetski"], ["jetski", "vehicle:jetski"], ["bike", "vehicle:bike"], ["motorbike", "vehicle:moto"], ["car", "vehicle:car:dune"], ["cars", "vehicle:car:dune"]];
const TREE_WORDS = [["pine", "pine"], ["oak", "oak"], ["birch", "birch"], ["cherry", "cherry"], ["apple", "apple"], ["maple", "maple"], ["palm", "palm"], ["crystal", "crystal"], ["daisies", "flowers:daisy"], ["daisy", "flowers:daisy"], ["tulip", "flowers:tulip"], ["lily", "flowers:lily"], ["lilies", "flowers:lily"], ["poppies", "flowers:poppy"], ["poppy", "flowers:poppy"], ["lily pad", "lilypad"], ["lilypad", "lilypad"], ["grass", "grass"], ["rocks", "rock"]];
const COLOUR_WORDS = { red: "#ff4d4d", orange: "#ff9a3c", yellow: "#ffd23c", gold: "#ffc83c", golden: "#ffc83c", green: "#5fd35f", teal: "#2fd3c4", blue: "#3c8cff", navy: "#24407a", purple: "#9b5cff", violet: "#9b5cff", pink: "#ff7ab6", white: "#f4f4f6", black: "#22252b", silver: "#c9ced6", rainbow: "#ff7ab6" };
const has = (s, word) => new RegExp(`\\b${word.replace(/ /g, "\\s+")}\\b`).test(s);

/**
 * A plan from the description's words alone: its moods (snowy, sunny, crystal, …) and features (a castle, a market, a
 * lake, fireworks, …), in the order they come. Its names and words are the templates' own: none of the description's.
 */
export function keywordPlan(description) {
  const s = ` ${String(description ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 '\-]/g, " ").replace(/\s+/g, " ")} `.slice(0, DRAFT.text + 2);
  const firstAt = (re) => {
    const m = re.exec(s);
    return m ? m.index : Infinity;
  };
  const mood = MOODS.map((m) => ({ m, at: firstAt(m.re) })).filter((x) => x.at < Infinity).sort((a, b) => a.at - b.at).map((x) => x.m);
  const feats = FEATURES.map((f) => ({ f, at: firstAt(f.re) })).filter((x) => x.at < Infinity).sort((a, b) => a.at - b.at).map((x) => x.f);
  const M = mood[0] ?? { id: "park", adj: "Sunny", biome: "commons", nature: [["oak", "some"], ["maple", "some"], ["flowers:daisy", "few"], ["shrub", "some"]], fun: [["quirk:shroom", "one"], ["quirk:gong", "one"]], colours: { accent: "#c6f000", walls: "#f4f4f6", roofs: "#3c8cff" }, looks: ["sendy", "fren"] };
  const castle = feats.some((f) => f.castle);
  const lake = WATER.test(s) || mood.some((m) => m.water) || feats.some((f) => f.water);
  const noWater = /\b(no (water|sea)|landlocked|in the sky|floating)\b/.test(s);
  const water = !noWater && (lake || castle || M.id === "beach");
  const size = /\b(tiny|small|little|cozy|cosy|mini)\b/.test(s) ? "small" : /\b(huge|big|giant|large|vast|massive|epic|grand|enormous)\b/.test(s) ? "large" : "medium";
  const shape = castle && water ? "contained" : /\b(archipelago|islands|isles)\b/.test(s) ? "archipelago" : /\b(two islands|twin)\b/.test(s) ? "twin" : "one";
  const time = /\b(night\w*|midnight|moon\w*|fireworks?|starry|stars)\b/.test(s) ? "night" : /\b(sunset|dusk|evening|twilight|golden hour)\b/.test(s) ? "dusk" : /\b(day|daytime|sunny|morning|noon|bright)\b/.test(s) ? "day" : M.time ?? "auto";
  const weather = /\b(storm\w*|thunder\w*|lightning)\b/.test(s) ? "storm" : /\b(rain\w*)\b/.test(s) ? "rain" : /\b(drizzl\w*)\b/.test(s) ? "drizzle" : /\b(fog\w*|mist\w*)\b/.test(s) ? "fog" : /\b(wind\w*|breez\w*)\b/.test(s) ? "windy" : /\b(cloudy|grey|gray|overcast)\b/.test(s) ? "overcast" : M.weather ?? (/\b(snow\w*)\b/.test(s) ? "snow" : "none");

  // the buildings: the features' own, then the mood's; a walled castle's rooms (one each for the features after it)
  const buildings = [];
  const addB = (piece, label = null) => buildings.length < DRAFT.buildings && BUILD_PIECES.includes(piece) && buildings.push({ piece, label: label ?? labelOf(piece) });
  if (castle) {
    const C = FEATURES.find((f) => f.id === "castle");
    for (const r of C.rooms.slice(0, 2 + Math.min(3, feats.length - 1))) addB(`kit:${r}`);
    for (const b of C.buildings) addB(b);
  }
  for (const f of feats) if (!f.castle) for (const b of f.buildings ?? []) addB(b);
  for (const m of mood) for (const b of m.buildings ?? []) addB(b);
  if (!buildings.length) (addB("kit:hall"), addB("kit:pavilion"), addB("kit:fountain"));
  if (buildings.length < 3) addB("kit:pavilion");
  // nature: the mood's, the named trees and flowers, sea life the words ask for (with water)
  const nature = [];
  const addN = (piece, amount) => nature.length < DRAFT.nature && NATURE_PIECES.includes(piece) && !nature.some((n) => n.piece === piece) && nature.push({ piece, amount });
  for (const [w, piece] of TREE_WORDS) if (has(s, w)) addN(piece, "some");
  for (const m of mood) for (const [piece, amount] of m.nature) if (water || !piece.startsWith("sea:")) addN(piece, amount);
  if (!mood.length) for (const [piece, amount] of M.nature) addN(piece, amount);
  if (water) {
    for (const [w, piece] of SEA_WORDS) if (has(s, w) || has(s, `${w}s`) || has(s, `${w}es`)) addN(piece, "some");
    if (!nature.some((n) => n.piece.startsWith("sea:"))) addN(M.id === "snow" ? "sea:orca" : "sea:dolphin", "few");
    if (lake && M.id !== "snow") addN("lilypad", "some");
  }
  // quirks and rides
  const fun = [];
  const addF = (piece, amount = "one") => fun.length < DRAFT.fun && FUN_PIECES.includes(piece) && (water || piece !== "vehicle:jetski") && !fun.some((f) => f.piece === piece) && fun.push({ piece, amount });
  for (const [w, piece] of FUN_WORDS) if (has(s, w)) addF(piece, "two");
  for (const f of feats) for (const [piece, amount] of f.fun ?? []) addF(piece, amount);
  for (const [piece, amount] of M.fun) addF(piece, amount);
  if (water && lake && !fun.some((f) => f.piece === "vehicle:jetski") && M.id !== "snow") addF("vehicle:jetski", "one");
  // the colours: the mood's, a named colour as the accent
  const named = Object.keys(COLOUR_WORDS).find((c) => has(s, c));
  const colours = { accent: "", walls: "", roofs: "", trim: "", ground: "", water: "", stone: "", ...(M.colours ?? {}) };
  if (named) colours.accent = COLOUR_WORDS[named];
  if (castle) Object.assign(colours, { stone: M.id === "snow" ? "#dfe4ea" : M.id === "spooky" ? "#5d5867" : "#cfc6b4" });
  // its name: a word for its mood, one for its heart ("Snowy Castle", "Crystal Market")
  // (a strong feature's noun first; a mood's home over a hill or a bike track: "Meadow Village", not "Meadow Highlands")
  const home = { snow: "Peaks", desert: "Oasis", beach: "Beach", space: "Station", spooky: "Hollow", forest: "Grove", garden: "Gardens", farm: "Village" }[M.id];
  const lead = feats.find((f) => !f.weak) ?? feats[0];
  const noun = feats.find((f) => !f.weak)?.noun ?? home ?? feats[0]?.noun ?? (water ? (shape === "archipelago" ? "Isles" : "Lake") : "World");
  const name = `${M.adj} ${noun}`;
  // the characters: a guide by the board, then one per building, up to three
  const looks = [...new Set([...(lead?.looks ?? []), ...(M.looks ?? []), "sendy", "fren"])];
  const characters = [{ look: looks[0], name: `${nameOf("npc", looks[0])} the Guide`, lines: [`gm! Welcome to ${name}.`, "Follow the quest card: it shows the way to every stop.", "Press E by a board or a door to see what it holds."], near: -1 }];
  for (let i = 1; i < Math.min(3, looks.length) && i <= buildings.length; i++) characters.push({ look: looks[i], name: nameOf("npc", looks[i]), lines: [`This is ${buildings[i - 1].label}.`, "Have a good look round, then on to the next stop!"], near: i - 1 });
  const hills = feats.find((f) => f.hills)?.hills ?? (M.id === "snow" ? "few" : "none");
  return planOf({
    name,
    about: `${articled(name)}: ${aboutOf(M, feats, water, time)}`,
    land: { shape, size: castle ? "large" : size, biome: M.biome, plants: M.id === "space" ? "some" : "lush", water: water ? "sea" : "none", hills },
    sky: { time, weather, music: feats.find((f) => f.music)?.music ?? M.music ?? "title", color: "" },
    style: M.style ?? "rounded",
    colours,
    castle: castle ? "walled" : "none",
    buildings: buildings.map((b, i) => ({ ...b, title: b.label, text: screenOf(b.piece, name, i) })),
    nature,
    fun,
    characters,
    quest: {
      title: `Explore ${name}`.slice(0, LIMITS.label),
      intro: `Welcome to ${name}! Follow the steps to see everything here.`,
      done: `You've seen all of ${name}. Come back any time!`,
      steps: [{ at: "board", title: "Read the welcome board", hint: "Walk up to the board and press E (or tap it)." }, ...buildings.slice(0, 5).map((b, i) => ({ at: `b${i}`, title: `Visit ${b.label}`.slice(0, LIMITS.label), hint: "Walk up to it and press E to see its screen." })), ...characters.slice(0, 2).map((c, i) => ({ at: `c${i}`, title: `Say gm to ${c.name}`.slice(0, LIMITS.label), hint: "Walk up to them and press E to talk." }))],
    },
    board: { look: { snow: 6, desert: 4, beach: 3, space: 9, spooky: 8, forest: 5, garden: 2, farm: 4 }[M.id] ?? 1, title: `Welcome to ${name}`, text: `${aboutOf(M, feats, water, time)}\n\nWalk up to things and press E (or tap) to read a board, talk, or ride. The quest card shows the way.` },
  });
}
const articled = (name) => (/^[aeiou]/i.test(name) ? `An ${name.replace(/^./, (c) => c.toLowerCase())}` : `The ${name}`);
function aboutOf(M, feats, water, time) {
  const where = { snow: "snowy", desert: "sun-baked", beach: "sunny", space: "glowing crystal", spooky: "misty", forest: "enchanted", garden: "blossoming", farm: "peaceful" }[M.id] ?? "green";
  const heart = feats.length ? feats.slice(0, 3).map((f) => ({ castle: "a castle", market: "a market", town: "a town square", party: "a festival stage", sport: "rides to try", learn: "places to learn", treasure: "a treasure vault", arena: "an arena", lighthouse: "a harbor", mountain: "hills to climb" })[f.id]).join(", ") : "places to explore";
  const when = time === "night" ? " under the night sky" : time === "dusk" ? " at dusk" : "";
  return `a ${where} land${water ? " on the water" : ""} with ${heart}${when}.`;
}
function labelOf(piece) {
  const [kind, ref] = piece.split(":");
  const n = nameOf(kind, ref).replace(/^Room: /, "");
  const t = n.replace(/\b([a-z])([a-z']*)/g, (m, c, r) => (["of", "the", "a", "on", "for", "and", "to"].includes(m) ? m : c.toUpperCase() + r));
  return (t.startsWith("The ") ? t : `The ${t}`).slice(0, LIMITS.label);
}
const SCREENS = {
  roomgate: "The gate hall: the way into the castle. Every visitor starts their tour here.",
  room: "The castle's great hall: where feasts and gatherings happen.",
  roomlibrary: "The library: shelves of books, maps and stories about this land.",
  roomtreasury: "The treasury: where the castle keeps its gold and gems (they're for looking at!).",
  roomforge: "The forge: the smith's fire, anvils and the tools of the trade.",
  well: "The well: drop a coin and make a wish.",
  chapel: "A quiet stone chapel with tall pointed windows.",
  kiosk: "A little kiosk: snacks, maps and friendly faces.",
  stage: "The stage: where the music plays and the shows go on.",
  pavilion: "A shady pavilion to rest in and look out over the land.",
  hall: "The hall: the meeting place at the heart of this land.",
  fountain: "The fountain: listen to the water and watch it sparkle.",
  fountaintiered: "A tiered fountain: water spilling from bowl to bowl.",
};
function screenOf(piece, world, i) {
  const ref = piece.split(":")[1];
  return SCREENS[ref] ?? `${labelOf(piece)}: one of the sights of ${world}. Have a look round, then follow the quest to the next stop.`;
}

// --- the layout: a plan's pieces on its land --------------------------------------------------------------------------
/** A number from text (the same description lays out the same world). */
export function seedOf(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
const deg = (rad) => Math.round((rad * 180) / Math.PI);
const N = { few: 3, some: 6, many: 10 };
const PATCH = { few: 1, some: 2, many: 3 };
const COUNT = { one: 1, two: 2, three: 3 };

/** The world (not yet normalised) a plan lays out. */
export function layoutPlan(plan, seed = 1) {
  const P = planOf(plan);
  const rand = rng(seed);
  const walled = P.castle === "walled";
  // the land: its size, grown to hold what's built on it
  const area = P.buildings.reduce((a, b) => {
    const [kind, ref] = [b.piece.slice(0, b.piece.indexOf(":")), b.piece.slice(b.piece.indexOf(":") + 1)];
    const [w, d] = sizeOf(kind, ref);
    return a + (w + 6) * (d + 6);
  }, 0);
  const r = walled ? 88 : Math.max({ small: 40, medium: 56, large: 74 }[P.land.size], Math.round(Math.sqrt((area * 1.6) / Math.PI) + 26));
  const R0 = Math.min(LIMITS.island[1], r);
  const islands = [{ id: "home", name: walled ? "The Castle Land" : "The Mainland", x: 0, z: 0, r: R0, biome: P.land.biome, plants: P.land.plants }];
  const bridges = [];
  if (P.land.shape === "twin") {
    const rr = Math.round(R0 * 0.55);
    islands.push({ id: "isle", name: "The Far Isle", x: r1(R0 + rr + 26), z: r1(-R0 * 0.25), r: rr, biome: P.land.biome, plants: P.land.plants });
    bridges.push(["home", "isle"]);
  } else if (P.land.shape === "archipelago") {
    const rr = Math.round(Math.max(18, R0 * 0.42));
    [200, 290, 20].forEach((a, i) => {
      const t = (a * Math.PI) / 180, d = R0 + rr + 24;
      islands.push({ id: `isle${i + 1}`, name: ["The West Isle", "The North Isle", "The East Isle"][i], x: r1(d * Math.cos(t)), z: r1(d * Math.sin(t)), r: rr, biome: P.land.biome, plants: P.land.plants });
      bridges.push(["home", `isle${i + 1}`]);
    });
  }
  const wet = P.land.water === "sea";
  // what stands where: circles kept clear, and whether a circle is on the land (or, afloat, just off it)
  const taken = [];
  const free = (x, z, rad) => taken.every((t) => Math.hypot(t.x - x, t.z - z) >= t.rad + rad);
  const onLand = (x, z, rad) => islands.some((i) => Math.hypot(i.x - x, i.z - z) + rad <= i.r - 3);
  const take = (x, z, rad) => taken.push({ x, z, rad });
  const spawn = { x: 0, z: r1(R0 - 12), ry: 180 };
  take(spawn.x, spawn.z, 5);
  const objects = [], npcs = [];
  const ids = new Set();
  const id = (base) => {
    let n = 0, s = base.replace(/[^a-z0-9]/g, "").slice(0, 10) || "p";
    while (ids.has(s)) s = `${base.replace(/[^a-z0-9]/g, "").slice(0, 8)}${++n}`;
    ids.add(s);
    return s;
  };
  const sizeR = (kind, ref, s = 1) => (Math.hypot(...sizeOf(kind, ref).slice(0, 2)) / 2) * s;
  // the welcome board, between the spawn and the land's heart, facing the spawn
  const board = { id: id("welcome"), kind: "kit", ref: "welcomeboard", look: P.board.look, x: 0, z: r1(R0 - 22), ry: 0, s: 1, label: "Welcome", act: { type: "screen", title: P.board.title || `Welcome to ${P.name}`, text: P.board.text || P.about || `Welcome to ${P.name}!` } };
  objects.push(board);
  take(board.x, board.z, 4);
  take(0, r1(R0 - 17), 3); // (the path from the spawn to the board)
  /** A spot on the land for something of radius `rad`: rings round (cx, cz) from `from` out, the first free one. */
  const spot = (rad, { cx = 0, cz = 0, from = 0, step = 4, avoidSouth = true } = {}) => {
    for (let d = from; d < R0 + 120; d += step) {
      const n = Math.max(1, Math.floor((2 * Math.PI * d) / Math.max(4, rad)));
      const off = rand() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = off + (k * 2 * Math.PI) / n;
        const x = cx + d * Math.cos(a), z = cz + d * Math.sin(a);
        // (the spawn's way in, south of the heart, stays open)
        if (avoidSouth && Math.abs(x) < rad + 6 && z > cz + 6) continue;
        if (onLand(x, z, rad) && free(x, z, rad)) return { x: r1(x), z: r1(z) };
      }
    }
    return null;
  };
  const faceTo = (x, z, tx, tz) => deg(Math.atan2(tx - x, tz - z));

  // a walled castle: a ring of round towers and curtain walls, its gatehouse toward the spawn, its rooms against the
  // walls inside (each facing the ward), the keep in the middle
  const built = []; // the plan's buildings as placed (for characters and the quest)
  const queue = P.buildings.map((b, i) => ({ ...b, i }));
  const cz = walled ? -14 : -4;
  if (walled) {
    const n = 8, R = 39, a0 = (67.5 * Math.PI) / 180;
    take(0, cz, R + 7);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * 2 * Math.PI) / n;
      objects.push({ id: id(`tower${i}`), kind: "kit", ref: "drumtower", x: r1(R * Math.cos(a)), z: r1(cz + R * Math.sin(a)), ry: deg(Math.atan2(-Math.cos(a), -Math.sin(a))), s: 1 });
    }
    const rooms = queue.filter((b) => ROOM_REFS.includes(b.piece.slice(4)));
    let ri = 0;
    for (let i = 0; i < n; i++) {
      const am = a0 + ((i + 0.5) * 2 * Math.PI) / n;
      const m = R * Math.cos(Math.PI / n);
      const x = m * Math.cos(am), z = cz + m * Math.sin(am);
      if (i === 0) objects.push({ id: id("gatehouse"), kind: "kit", ref: "gatehouse", x: r1(x), z: r1(z), ry: deg(Math.atan2(Math.cos(am), Math.sin(am))), s: 1, label: "The Gatehouse" });
      else objects.push({ id: id(`wall${i}`), kind: "kit", ref: "curtain", x: r1(x), z: r1(z), ry: deg(Math.atan2(Math.cos(am), Math.sin(am))), s: 1 });
      // a room against this wall, inside (the gate's own wall has none: its passage stays open)
      const b = i > 0 ? rooms[ri] : null;
      if (b) {
        ri++;
        const d = m - 2.2 - 6.2;
        const o = { id: id(b.piece.slice(4)), kind: "kit", ref: b.piece.slice(4), x: r1(d * Math.cos(am)), z: r1(cz + d * Math.sin(am)), ry: deg(Math.atan2(-Math.cos(am), -Math.sin(am))), s: 1, label: b.label || labelOf(b.piece) };
        objects.push(o);
        built.push({ ...b, o });
      }
    }
    objects.push({ id: id("keep"), kind: "kit", ref: "keep", x: 0, z: r1(cz - 2), ry: 0, s: 0.72, label: "The Keep" });
    for (const side of [-1, 1]) objects.push({ id: id("banner"), kind: "kit", ref: "banner", x: r1(side * 13), z: r1(cz + R * Math.cos(Math.PI / n) + 4), ry: 0, s: 1 });
    // rooms there was no wall for stand outside, as halls
    for (const b of rooms.slice(ri)) b.piece = "kit:hall";
  } else for (const b of queue) if (ROOM_REFS.includes(b.piece.slice(4))) b.piece = "kit:hall"; // (a room stands against a castle wall)
  // the other buildings: round the land's heart (outside the castle's walls), each facing it
  const rest = queue.filter((b) => !built.some((x) => x.i === b.i));
  const big = (b) => b.piece === "kit:castle" || b.piece === "kit:keep";
  for (const b of [...rest.filter(big), ...rest.filter((x) => !big(x))]) {
    const [kind, ref] = [b.piece.slice(0, b.piece.indexOf(":")), b.piece.slice(b.piece.indexOf(":") + 1)];
    const rad = sizeR(kind, ref) + 2;
    const at = spot(rad, { cz, from: walled ? 39 + 7 + rad : big(b) ? 0 : Math.min(14 + rad, Math.max(0, R0 - rad - 18)), step: 3 }) ?? spot(rad, { cz, from: 0, step: 2, avoidSouth: false });
    if (!at) continue;
    take(at.x, at.z, rad);
    const o = { id: id(ref), kind, ref, x: at.x, z: at.z, ry: faceTo(at.x, at.z, 0, cz), s: 1, label: b.label || labelOf(b.piece) };
    objects.push(o);
    built.push({ ...b, o });
  }
  built.sort((a, b) => a.i - b.i);
  for (const b of built) if (b.text || b.title) b.o.act = { type: "screen", title: b.title || b.o.label, text: b.text || b.title };

  // the characters: by their building (in front of it), or by the board
  P.characters.forEach((c, i) => {
    const near = c.near >= 0 ? built.find((b) => b.i === c.near)?.o : null;
    let x, z;
    if (near) {
      const [, d] = sizeOf(near.kind, near.ref);
      const t = (near.ry * Math.PI) / 180;
      x = near.x + Math.sin(t) * (d / 2 + 3) + (i % 2 ? 2 : -2);
      z = near.z + Math.cos(t) * (d / 2 + 3);
    } else (x = board.x + 5 + i * 2), (z = board.z + 3);
    const s = free(x, z, 1) && onLand(x, z, 1) ? { x, z } : spot(1.2, { cz, from: 10 });
    if (!s) return;
    take(s.x, s.z, 1.2);
    npcs.push({ id: id(`c${c.look}`), name: c.name || nameOf("npc", c.look), look: c.look, x: r1(s.x), z: r1(s.z), ry: faceTo(s.x, s.z, spawn.x, spawn.z), lines: c.lines.length ? c.lines : ["gm!"] });
  });

  // quirks and rides: quirks near the plaza, rides by the way in; a jet ski just off the shore
  for (const f of P.fun) {
    const [kind, ...rest2] = f.piece.split(":");
    const ref = rest2.join(":");
    for (let k = 0; k < COUNT[f.amount]; k++) {
      if (ref === "jetski") {
        const a = ((50 + objects.filter((o) => o.ref === "jetski").length * 9) * Math.PI) / 180;
        objects.push({ id: id("jetski"), kind, ref, x: r1((R0 + 3) * Math.cos(a)), z: r1((R0 + 3) * Math.sin(a)), ry: deg(a) + 90, s: 1 });
        continue;
      }
      const rad = sizeR(kind, ref) + 1.5;
      const at = spot(rad, { cx: 0, cz: kind === "vehicle" ? R0 * 0.45 : cz, from: kind === "vehicle" ? 6 : walled ? 48 : 10, step: 2.5 });
      if (!at) break;
      take(at.x, at.z, rad);
      objects.push({ id: id(ref), kind, ref, x: at.x, z: at.z, ry: kind === "vehicle" ? 180 : faceTo(at.x, at.z, spawn.x, spawn.z), s: 1 });
    }
  }
  // hills first (the ground rises), then flower and grass patches and trees, clear of everything built
  const hillN = { none: 0, few: 1, many: 2 }[P.land.hills];
  for (let k = 0; k < hillN; k++) {
    const ref = k === 0 && R0 >= 60 ? "bighill" : "hill";
    const rad = sizeR("nature", ref) * 0.75;
    const at = spot(rad, { cz, from: R0 * 0.45, step: 4 });
    if (at) (take(at.x, at.z, rad), objects.push({ id: id(ref), kind: "nature", ref, x: at.x, z: at.z, y: 0, ry: 0, s: 1 }));
  }
  for (const n of P.nature) {
    if (n.piece.startsWith("sea:")) {
      // in the water, off the shore
      for (let k = 0; k < PATCH[n.amount]; k++) {
        const a = rand() * Math.PI * 2, d = R0 + 16 + rand() * 20;
        objects.push({ id: id(n.piece.slice(4)), kind: "nature", ref: n.piece, x: r1(d * Math.cos(a)), z: r1(d * Math.sin(a)), y: 0, ry: 0, s: 1 });
      }
      continue;
    }
    if (n.piece === "lilypad") {
      for (let k = 0; k < N[n.amount]; k++) {
        const a = (-30 + k * 7 + rand() * 4) * (Math.PI / 180), d = R0 + 2 + rand() * 4;
        objects.push({ id: id("lily"), kind: "nature", ref: "lilypad", x: r1(d * Math.cos(a)), z: r1(d * Math.sin(a)), y: 0, ry: Math.round(rand() * 360), s: 1 });
      }
      continue;
    }
    const patch = n.piece === "grass" || n.piece.startsWith("flowers:");
    const count = patch ? PATCH[n.amount] : N[n.amount];
    const rad = patch ? 2.5 : sizeR("nature", n.piece) * 0.6;
    for (let k = 0; k < count; k++) {
      // trees round the edges, patches nearer the middle
      const at = spot(rad, { cx: (rand() - 0.5) * 20, cz: cz + (rand() - 0.5) * 20, from: patch ? 12 : R0 * (0.5 + rand() * 0.3), step: patch ? 3 : 2 });
      if (!at) break;
      take(at.x, at.z, rad);
      objects.push({ id: id(n.piece.replace("flowers:", "f")), kind: "nature", ref: n.piece, x: at.x, z: at.z, y: 0, ry: Math.round(rand() * 360), s: patch ? 1 : r1(0.85 + rand() * 0.35) });
    }
  }

  // the quest: the plan's steps at the pieces they name (or the board, each building, the characters)
  const targetOf = (at) => (at === "board" ? board.id : at[0] === "b" ? built.find((b) => b.i === Number(at.slice(1)))?.o.id : npcs[Number(at.slice(1))]?.id);
  const doOf = (at) => (at === "board" ? "read" : at[0] === "c" ? "talk" : "read");
  let steps = P.quest.steps.map((s, k) => ({ id: `s${k + 1}`, title: s.title || `Step ${k + 1}`, text: s.hint, target: targetOf(s.at), do: doOf(s.at) })).filter((s) => s.target);
  if (!steps.length) steps = [{ id: "s1", title: "Read the welcome board", text: "Walk up to the board and press E.", target: board.id, do: "read" }, ...built.slice(0, 4).map((b, k) => ({ id: `s${k + 2}`, title: `Visit ${b.o.label}`.slice(0, LIMITS.label), text: "Walk up to it and press E.", target: b.o.id, do: b.o.act ? "read" : "visit" }))];
  const C = P.colours;
  const theme = {
    style: P.style,
    land: P.land.shape === "contained" ? "contained" : "floating",
    sky: P.sky.time,
    weather: P.sky.weather,
    music: P.sky.music,
    ...(C.accent ? { accent: C.accent } : {}),
    ...(C.walls ? { building: C.walls } : {}),
    ...(C.roofs ? { roof: C.roofs } : {}),
    ...(C.trim ? { trim: C.trim } : {}),
    ...(C.stone ? { stone: C.stone } : {}),
    ...(C.ground ? { ground: { top: C.ground } } : {}),
    water: wet ? C.water || "#2a6f8f" : null,
    ...(P.sky.color ? { skyColor: P.sky.color } : {}),
  };
  return { name: P.name, about: P.about, theme, islands, bridges, spawn, objects, npcs, loop: { title: P.quest.title || `Explore ${P.name}`.slice(0, LIMITS.label), intro: P.quest.intro || `Welcome to ${P.name}!`, done: P.quest.done || "You've seen it all!", steps } };
}

/** A plan as a world, through the one sanitiser: { doc, problems }. */
export function draftWorld(plan, seed = 1) {
  return normalise(layoutPlan(plan, seed));
}
