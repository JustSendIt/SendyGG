// Every feature of Sendy Universe a player can point at in their feedback (js/support/form.js), and what the Support
// board (/support) shows beside it: its icon, its name and where it is. Imports nothing: the page, every game page and
// the server (game/meta/support.mjs) share it; game/meta/test/support.test.mjs keeps its places and sports the game's own.
//
// A feature is [id, icon, name, path?]. A place's id is the place's own ("forge"), its path its page (/forge).

/** The worlds and lands, each a page. */
const WORLDS = [
  ["world", "🌌", "Sendy Universe", "/world"],
  ["home", "🚀", "Launch pad", "/"],
  ["citadel", "🏰", "The Sendlands", "/citadel"],
  ["kingdomrealm", "👑", "The Kingdom Realm", "/kingdomrealm"],
  ["kingdomcity", "🏙️", "Kingdom City", "/kingdomcity"],
  ["kingdomfields", "🌾", "Kingdom Fields", "/kingdomfields"],
  ["kingdomwoods", "🌲", "Kingdom Woods", "/kingdomwoods"],
  ["kingdomdocks", "⚓", "Kingdom Docks", "/kingdomdocks"],
  ["kingdomsea", "⛵", "The Kingdom Sea", "/kingdomsea"],
  ["worlds", "🧱", "World Kit", "/worlds"],
  ["map", "🗺️", "The classic map", "/map"],
  ["space", "🌙", "Space and the Send Moon"],
  ["sea", "🌊", "The sea and diving"],
  ["beach", "🏖️", "Sendy Beach"],
  ["mountains", "🏔️", "The mountains"],
];
/** Sendy Universe's districts (js/meta/worlds.js DISTRICTS). */
const DISTRICTS = [
  ["d:palace", "🔮", "Crystal Palace"],
  ["d:heights", "💎", "Forge Heights"],
  ["d:gardens", "🌷", "Sendling Gardens"],
  ["d:fair", "🎡", "Fun Fair"],
  ["d:commons", "🤝", "Frens Commons"],
  ["d:quarter", "🛍️", "Market Quarter"],
  ["d:farms", "🌽", "Send Farms"],
  ["d:treasury", "🏦", "Bank Street"],
  ["d:keep", "🛡️", "Kingdom Keep"],
];
/** The sports and games. */
const GAMES = [
  ["tournaments", "🏆", "Send Tournaments", "/tournaments"],
  ["golf", "⛳", "Send Golf", "/golf"],
  ["racing", "🏎️", "Send Racing", "/racing"],
  ["skiing", "🎿", "Send Skiing", "/skiing"],
  ["surfing", "🏄", "Send Surfing", "/surfing"],
  ["climbing", "🧗", "Send Climbing", "/climbing"],
  ["colosseum", "⚔️", "The Send Colosseum", "/colosseum"],
  ["royale", "🪂", "Send Royale", "/royale"],
  ["skate", "🛹", "Send Skate Park", "/skate"],
  ["soccer", "⚽", "Soccer", "/soccer"],
  ["basketball", "🏀", "Basketball", "/basketball"],
  ["football", "🏈", "Football", "/football"],
  ["tennis", "🎾", "Tennis", "/tennis"],
  ["volleyball", "🏐", "Volleyball", "/volleyball"],
  ["hockey", "🏒", "Hockey", "/hockey"],
  ["baseball", "⚾", "Baseball", "/baseball"],
  ["bowling", "🎳", "Bowling", "/bowling"],
  ["ski", "⛷️", "Skiing and snowboarding"],
  ["circuit", "🏁", "Send Sky Circuit"],
  ["jetski", "🚤", "Jet skis and their course"],
  ["surf", "🏄", "Surfing at Sendy Beach"],
  ["spire", "🧗", "Send Spire: climbing and BASE jumps"],
  ["skyrace", "🛸", "Sky race"],
  ["bikes", "🚲", "Bikes, motorbikes and Send X Park"],
  ["quad", "🛞", "Quads and Sendy's Quadlands"],
  ["chess", "♟️", "Send Chess"],
  ["airdrop", "🎉", "AirDrop Parties"],
  ["newyear", "🎆", "The New Year Hunt and fireworks"],
  ["sendmas", "🎁", "25 Days of Sendmas"],
  ["glitchlings", "👾", "Glitchlings and the Glitchdex"],
  ["quirks", "🎪", "Quirk Hunt and the world's toys"],
  ["finds", "🧭", "Map finds and treasure"],
];
/** What's everywhere: your character, the people, the screen. */
const FEATURES = [
  ["signup", "🆔", "Signing up and Send IDs"],
  ["sendrh", "🌐", "SendRH.com sign-in and links"],
  ["wallet", "👛", "Wallets and the chain"],
  ["sendpower", "⚡", "Send Power, XP and levels"],
  ["mysendling", "🧸", "My Sendling"],
  ["clothes", "👕", "Wearables and the wardrobe"],
  ["emotes", "😀", "Emotes"],
  ["pets", "🐾", "Pets"],
  ["auras", "✨", "Auras and trails"],
  ["moving", "🏃", "Walking, jumping and flying"],
  ["camera", "🎥", "The camera and view"],
  ["roads", "🛣️", "Roads and nitro"],
  ["portals", "🌀", "Portals and warping"],
  ["lifts", "🚠", "Lifts and gondolas"],
  ["npcs", "🗣️", "NPCs and talking to them"],
  ["chat", "💬", "Chat"],
  ["frens", "🤝", "Frens and other players"],
  ["parties", "👥", "Parties and invites"],
  ["buildings", "🏠", "Buildings and rooms"],
  ["quests", "📜", "Quests and story"],
  ["tour", "🧭", "The Grand Tour"],
  ["seasonpass", "🎟️", "Season Pass and rewards"],
  ["checkin", "🔥", "Daily check-in"],
  ["trophies", "🏆", "Trophies and boards"],
  ["menu", "☰", "The Menu"],
  ["minimap", "🗺️", "The minimap"],
  ["bell", "🔔", "Notifications"],
  ["settings", "⚙️", "Settings"],
  ["sound", "🔊", "Music and sound"],
  ["graphics", "🖥️", "Graphics, lag and loading"],
  ["phone", "📱", "Playing on a phone"],
  ["gamepad", "🎮", "Playing with a gamepad"],
  ["layout", "🧩", "Buttons and the screen's layout"],
  ["words", "📝", "Wording and text"],
  ["weather", "🌦️", "Weather, day and night"],
  ["capture", "📸", "Pictures and clips"],
  ["about", "ℹ️", "About and the white paper", "/about"],
  ["sendy", "🚀", "Sendy, your helper"],
  ["support", "🛟", "Support", "/support"],
  ["newidea", "💡", "Something brand new"],
  ["else", "💭", "Something else"],
];
/** The buildings (engine/locations.js LOCATIONS), each a page of its own. */
const PLACES = [
  ["forge", "💎", "The Diamond Forge"],
  ["lab", "⚗️", "The Cutting Lab"],
  ["crown", "👑", "Crown Hall"],
  ["ledger", "🏦", "The Ledger Bank"],
  ["watchtower", "🗼", "The Watchtower"],
  ["chronicle", "🕰️", "The Chronicle"],
  ["codex", "📚", "The Codex Library"],
  ["hero", "🦸", "Hero Hall"],
  ["heroDrop", "🔮", "Summoning Circle"],
  ["train", "🏋️", "Training Grounds"],
  ["quest", "🗺️", "Adventurers' Gate"],
  ["monster", "🐉", "Monster Lair"],
  ["arena", "🏟️", "The Colosseum"],
  ["treasure", "💰", "Treasure Vault"],
  ["equip", "🛡️", "The Armory"],
  ["shop", "🛒", "General Store"],
  ["craft", "⚒️", "The Blacksmith"],
  ["treasureDrop", "🎈", "Sky Dock"],
  ["realm", "⚔️", "The Realm Gate"],
  ["amm", "🔁", "Riverside Market"],
  ["twap", "🔭", "Oracle Tower"],
  ["referral", "🪧", "Crossroads Inn"],
  ["revenue", "⛲", "Revenue Well"],
  ["pol", "🌊", "POL Reservoir"],
  ["feeRouter", "🌀", "The Fee Mill"],
  ["staking", "🛕", "Staking Temple"],
  ["farm", "🌾", "The Fields"],
  ["gauge", "🗳️", "Town Hall"],
  ["bribe", "🍺", "Bribe Tavern"],
  ["grant", "📜", "Grants Council"],
  ["bounty", "📣", "Bounty Billboard"],
  ["drop", "🖼️", "NFT Gallery"],
  ["premium", "🍸", "Premium Club"],
  ["curve", "🚀", "Rocket Pad"],
  ["ladder", "🏮", "The Lighthouse"],
  ["nftLoan", "🏦", "Valley Bank"],
  ["uri", "🃏", "Card Museum"],
  ["vesting", "🌳", "Vesting Orchard"],
  ["airdrop", "🪂", "Airdrop Tower"],
  ["lockVault", "🔐", "Lock Vault"],
  ["rugEscrow", "🧾", "Launch Escrow"],
  ["sequencer", "📡", "Sequencer Beacon"],
  ["lending", "💳", "Credit Union"],
  ["lendVault", "🫙", "Pooled Vault"],
  ["restaking", "🔄", "Compounding Shrine"],
  ["harvest", "🌽", "Harvest Silo"],
  ["stream", "🏞️", "Revenue Stream"],
  ["market", "🛍️", "Send Marketplace"],
  ["aggregator", "🧭", "Route Finder"],
  ["feeLocker", "🗝️", "Fee Locker"],
  ["crier", "📯", "Town Crier"],
  ["stats", "📊", "Stats Hall"],
  ["idoffice", "🪪", "Send ID Office"],
  ["power", "⚡", "Send Power Tower"],
  ["wall", "💬", "The Send Wall"],
  ["halls", "🏘️", "Community Halls"],
  ["calls", "📈", "Calls Exchange"],
  ["kiosk", "ℹ️", "SendRH.com Kiosk"],
  ["ghosts", "👻", "Ghost Gallery"],
  ["lodge", "⚖️", "Moderators' Lodge"],
  ["plaza", "🤝", "Frens Plaza"],
  ["squads", "🚩", "Squad HQ"],
  ["forum", "🗣️", "The Forum"],
  ["memes", "🐸", "Meme Market"],
  ["trading", "🕯️", "The Trading Desk"],
  ["arcade", "🕹️", "Send Arcade"],
  ["season", "🏆", "Season Hall"],
  ["sendling", "🥚", "The Hatchery"],
  ["wardrobe", "👕", "The Fitting Room"],
  ["workshop", "🔧", "Toy Workshop"],
  ["prizeDraw", "🎟️", "Prize Booth"],
  ["rally", "🏁", "Rally Stadium"],
  ["rental", "🧸", "Buddy Board"],
  ["pocket", "👛", "The Pocket"],
  ["loom", "🧵", "The Loom"],
  ["daycare", "🏡", "Sendling Day Care"],
];
const pathOf = (id) => `/${id.toLowerCase()}`;
/** Every group, in the order the picker shows them. */
export const GROUPS = [
  { id: "features", name: "Everywhere", list: FEATURES },
  { id: "worlds", name: "Worlds", list: WORLDS },
  { id: "games", name: "Sports and games", list: GAMES },
  { id: "districts", name: "Districts", list: DISTRICTS },
  { id: "places", name: "Buildings", list: PLACES.map(([id, icon, name]) => [`p:${id}`, icon, name, pathOf(id)]) },
].map((g) => ({ ...g, list: g.list.map(([id, icon, name, path = null]) => Object.freeze({ id, icon, name, path, group: g.id })) }));
export const ALL = GROUPS.flatMap((g) => g.list);
const BY_ID = new Map(ALL.map((f) => [f.id, f]));
/** A feature by its id, or null. */
export const featureOf = (id) => BY_ID.get(String(id ?? "")) ?? null;
/** The feature a page's address is about (/golf, /forge, /about), or null. */
export const featureOfPath = (pathname) => ALL.find((f) => f.path === String(pathname ?? "").toLowerCase()) ?? null;

/** What kind of feedback it is. */
export const KINDS = [
  { id: "bug", icon: "🐞", name: "Something's broken" },
  { id: "idea", icon: "💡", name: "An idea" },
  { id: "question", icon: "❓", name: "A question" },
  { id: "love", icon: "💚", name: "I love this" },
];
export const kindOf = (id) => KINDS.find((k) => k.id === id) ?? null;
/** Where the team has got to with it. */
export const STATUSES = [
  { id: "open", icon: "📬", name: "New" },
  { id: "looking", icon: "👀", name: "Looking into it" },
  { id: "planned", icon: "🗓️", name: "Planned" },
  { id: "done", icon: "✅", name: "Done" },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) ?? STATUSES[0];
/** The longest a comment, a tagged feature's own note and a reply may be, and how many features one comment may tag. */
export const LIMITS = { text: 1000, note: 300, reply: 600, label: 60, spots: 40 };

const fold = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** The features whose name (or id) holds every word of `q`, names that start with it first. */
export function findFeatures(q, { max = 60 } = {}) {
  const words = fold(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const f of ALL) {
    const name = fold(f.name), hay = `${name} ${fold(f.id)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    hits.push([name.startsWith(words[0]) ? 0 : name.includes(` ${words[0]}`) ? 1 : 2, hits.length, f]);
  }
  return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map((h) => h[2]);
}
