// The six islands, 4200 × 2860 units: the 2D map's own land until 2026-12-30, when it became Sendy Universe from above
// (universe.js). The Playground's 3D islands (meta/layout.js) and what each building stands on still come from here.
//   Forge Peak (the core) sits centre-top on its mountain; The Kingdom spreads
//   over the castle hills to the west; Send Valley lies east, across the
//   river that runs south from the mountain to the sea. The Frontier is its own
//   isle across the strait to the south (y 1940–2780), joined by four bridges:
//   a neon boomtown on three staggered streets around the crier's square. Send Town
//   (SendRH.com's home) is the isle to the east (x 3100–4100), across the water from
//   the Valley and the Frontier: three avenues of five blocks round Frens Plaza,
//   joined by bridges to the Valley's coast (two) and the Frontier's (one). Sendling Isle is the small isle
//   north of Send Town (x 3110–4100, y 20–570): the Sendlings group, two streets of four, one bridge from the Send
//   Power Tower to the Hatchery.
// locations[id] = building anchor (ground point under the footprint centre) and
// the scale the building is drawn at (box = BUILDINGS[id].w/h × scale). Boxes and
// the ~60 px name-label strip under each anchor do not overlap one another.

export const MAP = {
  width: 4200,
  height: 2860,
  /** The widest stretch the camera shows at once (world units): the realm's far view as it was designed. Wider, a
   *  pan far out draws ~40% more names and sprites a frame and drops below 60 fps; Send Town is a pan away instead. */
  view: { width: 3000 },
  regions: [
    { id: "forge", name: "Forge Peak", center: [1500, 560], bounds: [1100, 60, 1900, 1060] },
    { id: "kingdom", name: "The Kingdom", center: [640, 1000], bounds: [60, 240, 1640, 1740] },
    { id: "valley", name: "Send Valley", center: [2400, 1040], bounds: [1760, 240, 2960, 1740] },
    { id: "frontier", name: "The Frontier", center: [1540, 2360], bounds: [80, 1900, 2950, 2780] },
    { id: "town", name: "Send Town", center: [3580, 1380], bounds: [3080, 560, 4120, 2200] },
    { id: "sendlings", name: "Sendling Isle", center: [3640, 300], bounds: [3110, 20, 4250, 570] },
  ],
  locations: {
    // Forge Peak: the diamond on the summit, the core around it on three terraces
    forge: { x: 1500, y: 410, region: "forge", scale: 0.98 },
    watchtower: { x: 1240, y: 450, region: "forge", scale: 0.76 },
    chronicle: { x: 1760, y: 450, region: "forge", scale: 0.76 },
    lab: { x: 1300, y: 690, region: "forge", scale: 0.76 },
    crown: { x: 1500, y: 650, region: "forge", scale: 0.8 },
    ledger: { x: 1700, y: 690, region: "forge", scale: 0.76 },
    codex: { x: 1500, y: 920, region: "forge", scale: 0.8 },
    // The Kingdom: castle hills in the north-west, the town below, the wilds to the south-east
    treasureDrop: { x: 240, y: 590, region: "kingdom", scale: 0.72 },
    heroDrop: { x: 560, y: 530, region: "kingdom", scale: 0.74 },
    equip: { x: 880, y: 575, region: "kingdom", scale: 0.74 },
    hero: { x: 545, y: 860, region: "kingdom", scale: 0.86 },
    quest: { x: 905, y: 880, region: "kingdom", scale: 0.76 },
    arena: { x: 330, y: 1210, region: "kingdom", scale: 0.8 },
    train: { x: 690, y: 1170, region: "kingdom", scale: 0.72 },
    craft: { x: 1050, y: 1180, region: "kingdom", scale: 0.74 },
    treasure: { x: 560, y: 1500, region: "kingdom", scale: 0.74 },
    shop: { x: 920, y: 1480, region: "kingdom", scale: 0.74 },
    monster: { x: 1300, y: 1470, region: "kingdom", scale: 0.76 },
    realm: { x: 1230, y: 840, region: "kingdom", scale: 0.74 },
    // Send Valley: across the river, farms to the north, the town and the coast to the south
    pol: { x: 2100, y: 480, region: "valley", scale: 0.72 },
    twap: { x: 2380, y: 450, region: "valley", scale: 0.74 },
    staking: { x: 2650, y: 470, region: "valley", scale: 0.74 },
    nftLoan: { x: 2850, y: 520, region: "valley", scale: 0.7 },
    feeRouter: { x: 2090, y: 790, region: "valley", scale: 0.72 },
    farm: { x: 2390, y: 800, region: "valley", scale: 0.72 },
    revenue: { x: 2665, y: 775, region: "valley", scale: 0.7 },
    amm: { x: 2020, y: 1110, region: "valley", scale: 0.72 },
    referral: { x: 2300, y: 1080, region: "valley", scale: 0.74 },
    gauge: { x: 2580, y: 1095, region: "valley", scale: 0.72 },
    curve: { x: 2840, y: 1110, region: "valley", scale: 0.72 },
    bribe: { x: 1900, y: 1390, region: "valley", scale: 0.72 },
    grant: { x: 2240, y: 1370, region: "valley", scale: 0.72 },
    bounty: { x: 2600, y: 1390, region: "valley", scale: 0.72 },
    drop: { x: 1850, y: 1655, region: "valley", scale: 0.72 },
    uri: { x: 2160, y: 1650, region: "valley", scale: 0.72 },
    premium: { x: 2480, y: 1655, region: "valley", scale: 0.72 },
    ladder: { x: 2850, y: 1640, region: "valley", scale: 0.72 },
    // The Frontier: the north street faces the strait, the crier's square is the middle, the south street the open sea
    vesting: { x: 310, y: 2095, region: "frontier", scale: 0.72 },
    airdrop: { x: 770, y: 2075, region: "frontier", scale: 0.72 },
    lockVault: { x: 1210, y: 2100, region: "frontier", scale: 0.72 },
    rugEscrow: { x: 1650, y: 2080, region: "frontier", scale: 0.72 },
    lending: { x: 2090, y: 2100, region: "frontier", scale: 0.72 },
    sequencer: { x: 2550, y: 2075, region: "frontier", scale: 0.72 },
    harvest: { x: 550, y: 2365, region: "frontier", scale: 0.72 },
    feeLocker: { x: 990, y: 2350, region: "frontier", scale: 0.72 },
    crier: { x: 1430, y: 2370, region: "frontier", scale: 0.74 },
    lendVault: { x: 2310, y: 2365, region: "frontier", scale: 0.72 },
    aggregator: { x: 2750, y: 2345, region: "frontier", scale: 0.72 },
    stream: { x: 285, y: 2625, region: "frontier", scale: 0.72 },
    restaking: { x: 795, y: 2635, region: "frontier", scale: 0.72 },
    stats: { x: 1240, y: 2620, region: "frontier", scale: 0.72 },
    market: { x: 1665, y: 2635, region: "frontier", scale: 0.8 }, // the Send Marketplace: every market under one roof, where the Bazaar stood
    // Send Town: you come in at the ID office (west) or the market (south-west); the plaza is the middle
    idoffice: { x: 3280, y: 800, region: "town", scale: 0.8 },
    power: { x: 3580, y: 790, region: "town", scale: 0.8 },
    kiosk: { x: 3880, y: 800, region: "town", scale: 0.8 },
    wall: { x: 3280, y: 1100, region: "town", scale: 0.8 },
    halls: { x: 3880, y: 1100, region: "town", scale: 0.8 },
    plaza: { x: 3580, y: 1262, region: "town", scale: 0.94 },
    squads: { x: 3280, y: 1400, region: "town", scale: 0.8 },
    forum: { x: 3880, y: 1400, region: "town", scale: 0.8 },
    calls: { x: 3280, y: 1700, region: "town", scale: 0.8 },
    // Season Hall: the heart of the hub, on the avenue between the plaza and the arcade
    season: { x: 3580, y: 1478, region: "town", scale: 0.72 },
    arcade: { x: 3580, y: 1690, region: "town", scale: 0.8 },
    memes: { x: 3280, y: 2000, region: "town", scale: 0.8 },
    ghosts: { x: 3580, y: 1990, region: "town", scale: 0.8 },
    lodge: { x: 3880, y: 2000, region: "town", scale: 0.8 },
    trading: { x: 3580, y: 2240, region: "town", scale: 0.8 },
    // Sendling Isle, in the water north of Send Town (over the bridge from the Send Power Tower): the Sendlings
    // group, two streets of four. North: the Prize Booth, the Rally Stadium, the Buddy Board, the Loom; south: the
    // Pocket, the Hatchery (where the bridge lands), the Fitting Room, the Toy Workshop
    prizeDraw: { x: 3270, y: 175, region: "sendlings", scale: 0.56 },
    rally: { x: 3490, y: 175, region: "sendlings", scale: 0.56 },
    rental: { x: 3710, y: 175, region: "sendlings", scale: 0.56 },
    loom: { x: 3930, y: 175, region: "sendlings", scale: 0.52 },
    pocket: { x: 3270, y: 400, region: "sendlings", scale: 0.52 },
    sendling: { x: 3490, y: 400, region: "sendlings", scale: 0.58 },
    wardrobe: { x: 3710, y: 400, region: "sendlings", scale: 0.56 },
    workshop: { x: 3930, y: 400, region: "sendlings", scale: 0.56 },
    daycare: { x: 4150, y: 288, region: "sendlings", scale: 0.54 },
  },
  /** Roads (each pair is drawn as a curved road by drawTerrain). */
  paths: [
    // the core
    ["forge", "crown"], ["forge", "watchtower"], ["forge", "chronicle"], ["crown", "lab"], ["crown", "ledger"], ["crown", "codex"],
    ["watchtower", "lab"], ["chronicle", "ledger"], ["lab", "codex"], ["ledger", "codex"],
    // core ↔ regions: west to the Kingdom's gate, south into the wilds, east over the river
    ["lab", "quest"], ["codex", "monster"], ["ledger", "feeRouter"], ["codex", "amm"],
    // the Kingdom
    ["quest", "hero"], ["quest", "equip"], ["quest", "craft"], ["quest", "realm"], ["realm", "craft"], ["hero", "heroDrop"], ["hero", "treasureDrop"], ["hero", "train"],
    ["heroDrop", "treasureDrop"], ["heroDrop", "equip"], ["treasureDrop", "arena"], ["arena", "train"],
    ["train", "craft"], ["arena", "treasure"], ["treasure", "shop"], ["shop", "craft"], ["shop", "monster"],
    // Send Valley
    ["feeRouter", "pol"], ["pol", "twap"], ["twap", "staking"], ["staking", "nftLoan"], ["feeRouter", "farm"], ["farm", "twap"],
    ["farm", "revenue"], ["revenue", "staking"], ["revenue", "nftLoan"], ["amm", "feeRouter"], ["amm", "referral"],
    ["referral", "farm"], ["referral", "gauge"], ["gauge", "revenue"], ["gauge", "curve"], ["curve", "revenue"], ["amm", "bribe"],
    ["referral", "grant"], ["gauge", "bounty"], ["bribe", "grant"], ["grant", "bounty"], ["bribe", "drop"], ["grant", "uri"],
    ["drop", "uri"], ["uri", "premium"], ["bounty", "premium"], ["premium", "ladder"], ["curve", "ladder"],
    // across the strait to the Frontier: four bridges
    ["treasure", "airdrop"], ["monster", "lockVault"], ["uri", "lending"], ["premium", "sequencer"],
    // the Frontier: three streets, and lanes between them
    ["vesting", "airdrop"], ["airdrop", "lockVault"], ["lockVault", "rugEscrow"], ["rugEscrow", "lending"], ["lending", "sequencer"],
    ["harvest", "feeLocker"], ["feeLocker", "crier"], ["crier", "market"], ["market", "lendVault"], ["lendVault", "aggregator"],
    ["stream", "restaking"], ["restaking", "stats"], ["stats", "market"],
    ["harvest", "vesting"], ["harvest", "stream"], ["feeLocker", "airdrop"], ["feeLocker", "restaking"], ["crier", "lockVault"], ["crier", "stats"],
    ["market", "rugEscrow"], ["lendVault", "lending"], ["aggregator", "sequencer"],
    // across the water to Send Town: two bridges from the Valley, one from the Frontier
    ["revenue", "idoffice"], ["ladder", "calls"], ["aggregator", "memes"],
    // Send Town: three avenues, the cross streets, and the plaza's own lanes
    ["idoffice", "wall"], ["wall", "squads"], ["squads", "calls"], ["calls", "memes"],
    ["kiosk", "halls"], ["halls", "forum"], ["forum", "lodge"],
    ["power", "plaza"], ["plaza", "season"], ["season", "arcade"], ["arcade", "ghosts"],
    ["idoffice", "power"], ["power", "kiosk"], ["calls", "arcade"], ["memes", "ghosts"], ["ghosts", "lodge"], ["ghosts", "trading"],
    ["wall", "plaza"], ["plaza", "halls"], ["squads", "plaza"], ["plaza", "forum"],
    // across the water to Sendling Isle: one bridge from the Send Power Tower to the Hatchery
    ["power", "sendling"],
    // Sendling Isle: two streets of four and the lanes between them
    ["prizeDraw", "rally"], ["rally", "rental"], ["rental", "loom"],
    ["pocket", "sendling"], ["sendling", "wardrobe"], ["wardrobe", "workshop"],
    ["prizeDraw", "pocket"], ["rally", "sendling"], ["rental", "wardrobe"], ["loom", "workshop"],
    // and the Day Care at the east end, between the two streets
    ["loom", "daycare"], ["workshop", "daycare"],
  ],
  /** Where the camera starts: the foot of Forge Peak. */
  spawn: [1500, 800],
  /** The river (centre line): from a spring under the east peak, south and south-west to the sea. */
  river: [[1950, 250], [1958, 420], [1942, 600], [1952, 790], [1918, 960], [1846, 1130], [1770, 1300], [1712, 1470], [1672, 1640], [1650, 1800]],
};

/** Region id for a world point (nearest region centre, clamped to bounds). */
export function regionAt(x, y) {
  let best = null, d = Infinity;
  for (const r of MAP.regions) {
    const [x0, y0, x1, y1] = r.bounds;
    const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
    const dd = dx * dx + dy * dy;
    if (dd < d) (d = dd), (best = r.id);
  }
  return best;
}
