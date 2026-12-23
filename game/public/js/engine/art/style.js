// The map's visual language for functions (see STYLE.md): every building belongs to one of
// sixteen function categories, grouped in five colour families. A category has an emblem
// (a bold ink glyph drawn on a coin-shaped token) and the token stands on the same signpost
// at the same corner of every building's plate, so a player learns to read the realm by its
// signs. Families colour the token's face, the plate's rim light and the map label's cap.
//
//   FAMILIES[f] = { name, color, deep, light }
//   CATEGORIES[c] = { name, verb, family, emblem }
//   CAT_OF[buildingId] = category id
//   emblem(k, cat, cx, cy, r) draws a category's glyph in screen coords (kit k), r ≈ token radius
//   token(k, cat, cx, cy, r, o) draws the whole token (face, ring, glyph)
//   emblemSVG(cat, size, fill?) → a standalone <svg> of the token (for HTML: legends, labels, docs)
import { INK, C, mix, lit, shd } from "./palette.js";
import { round1 as r1 } from "../../helpers.js";

export const FAMILIES = {
  trade: { name: "Trade", color: C.lime2, deep: C.limeD, light: "#e6ff8a", note: "move tokens: swap, buy and sell, launch" },
  grow: { name: "Grow", color: C.gold, deep: C.goldD, light: C.goldL, note: "money that makes money: rewards, interest" },
  hold: { name: "Hold", color: C.dia, deep: C.diaD, light: C.diaL, note: "keep it safe, or wait for it: locks, vaults, time" },
  town: { name: "Town", color: "#3ddc84", deep: "#1e9e5a", light: "#b9f6d2", note: "people and information: votes, news, oracles" }, // (green, not pink: the owner, 2026-12-05)
  play: { name: "Play", color: "#ff8a3d", deep: "#c2541a", light: "#ffc29a", note: "the game: heroes, battles, crafting, minting" },
};

export const CATEGORIES = {
  swap: { name: "Swap & trade", verb: "Swap tokens", family: "trade" },
  market: { name: "Auction & market", verb: "Buy and sell items", family: "trade" },
  launch: { name: "Launch", verb: "Launch something new", family: "trade" },
  earn: { name: "Earn & rewards", verb: "Collect rewards", family: "grow" },
  lend: { name: "Lend & borrow", verb: "Lend or borrow", family: "grow" },
  lock: { name: "Stake & lock", verb: "Lock tokens for a while", family: "hold" },
  vault: { name: "Store & vault", verb: "Keep things safe", family: "hold" },
  time: { name: "Time & vesting", verb: "Wait, and it pays out", family: "hold" },
  vote: { name: "Vote & govern", verb: "Vote on decisions", family: "town" },
  social: { name: "Social & news", verb: "Shout, share, refer", family: "town" },
  oracle: { name: "Oracle & data", verb: "Read prices and data", family: "town" },
  battle: { name: "Battle", verb: "Fight with heroes", family: "play" },
  craft: { name: "Craft", verb: "Make and upgrade", family: "play" },
  mint: { name: "Mint & create", verb: "Mint something new", family: "play" },
  // Send Town (SendRH): who you are, and the games
  id: { name: "Send ID & profile", verb: "Make your Send ID", family: "town" },
  games: { name: "Games & hunts", verb: "Play a game for fun", family: "play" },
};

export const CAT_OF = {
  // Forge Peak
  forge: "craft", lab: "mint", crown: "vote", ledger: "vault", watchtower: "oracle", chronicle: "time", codex: "oracle",
  // The Kingdom
  hero: "mint", heroDrop: "mint", train: "battle", quest: "earn", monster: "battle", arena: "battle", treasure: "vault",
  equip: "battle", shop: "market", craft: "craft", treasureDrop: "earn",
  // Send Valley
  amm: "swap", twap: "oracle", referral: "social", revenue: "earn", pol: "vault", feeRouter: "swap", staking: "lock",
  farm: "earn", gauge: "vote", bribe: "vote", grant: "vote", bounty: "social", drop: "launch", premium: "time",
  curve: "launch", ladder: "lock", nftLoan: "lend", uri: "oracle",
  // The Frontier
  vesting: "time", airdrop: "earn", lockVault: "lock", rugEscrow: "vault", sequencer: "oracle", lending: "lend",
  lendVault: "lend", restaking: "earn", harvest: "earn", stream: "earn",
  market: "market", aggregator: "swap", feeLocker: "lock", crier: "social", stats: "oracle",
  // Send Town (SendRH.com's features)
  idoffice: "id", power: "earn", ghosts: "games", lodge: "vote", kiosk: "oracle", wall: "social", plaza: "social",
  halls: "social", squads: "social", forum: "vote", calls: "oracle", memes: "swap", trading: "oracle", arcade: "games",
  // Season Hall: claiming what a season of play earned
  season: "earn",
  // Sendling Isle: adopting a Sendling is minting one; the Fitting Room sells what dresses it; the workshop makes; the booth is a
  // draw for fun (tickets are earned, never bought); the Rally pays its top places; the Buddy Board rents Sendlings out;
  // the Pocket holds its ERC-20s; the Loom weaves new wardrobe kinds; the Day Care is care bought by the hour
  sendling: "mint", wardrobe: "market", workshop: "craft", prizeDraw: "games", rally: "earn", rental: "lend", pocket: "vault", loom: "craft", daycare: "time",
  // beside the Bazaar: bids on what it sells
};

/** CSS selector list for "this building is hovered or focused" (map) or its scene header is hovered. */
export const hot = (sel) => `.bld:hover ${sel},.bld:focus-visible ${sel},.scene-art:hover ${sel}`;

export const famOf = (cat) => FAMILIES[CATEGORIES[cat]?.family] ?? FAMILIES.trade;

/**
 * Emblem glyphs in a unit box (-1..1, y down), as SVG path data. Each is a bold
 * silhouette that survives at 10 px: drawn in ink on the family colour.
 * `cut` paths are knocked out in the face colour (holes, highlights).
 */
const GLYPH = {
  swap: {
    // two arrows chasing round a circle
    ink: "M-0.62 -0.12A0.64 0.64 0 0 1 0.42 -0.56L0.3 -0.78L0.86 -0.62L0.7 -0.06L0.58 -0.3A0.38 0.38 0 0 0 -0.32 -0.08Z" +
      "M0.62 0.12A0.64 0.64 0 0 1 -0.42 0.56L-0.3 0.78L-0.86 0.62L-0.7 0.06L-0.58 0.3A0.38 0.38 0 0 0 0.32 0.08Z",
  },
  market: {
    // a price tag with its string hole
    ink: "M-0.78 -0.2L-0.2 -0.78L0.62 -0.78Q0.78 -0.78 0.78 -0.62L0.78 0.2L0.2 0.78Q0.1 0.88 0 0.78L-0.78 0Q-0.88 -0.1 -0.78 -0.2Z",
    cut: "M0.26 -0.38m-0.15 0a0.15 0.15 0 1 0 0.3 0a0.15 0.15 0 1 0 -0.3 0Z",
  },
  launch: {
    // the Send rocket, nose up-right like the logo, with its flame
    ink: "M0.82 -0.82Q0.2 -0.72 -0.22 -0.22L-0.42 0.02L-0.02 0.42L0.22 0.22Q0.72 -0.2 0.82 -0.82Z" +
      "M-0.3 -0.12L-0.66 -0.12L-0.84 0.08L-0.46 0.1Z M0.12 0.3L0.12 0.66L-0.08 0.84L-0.1 0.46Z" +
      "M-0.36 0.36L-0.82 0.82L-0.5 0.34Z",
    cut: "M0.32 -0.32m-0.13 0a0.13 0.13 0 1 0 0.26 0a0.13 0.13 0 1 0 -0.26 0Z",
  },
  earn: {
    // a sprout growing out of a coin
    ink: "M-0.62 0.42A0.62 0.3 0 1 0 0.62 0.42A0.62 0.3 0 1 0 -0.62 0.42Z" +
      "M-0.08 0.3L-0.08 -0.2L0.08 -0.2L0.08 0.3Z" +
      "M0 -0.12Q-0.12 -0.62 -0.74 -0.62Q-0.66 -0.12 0 -0.12Z" +
      "M0.04 -0.32Q0.12 -0.86 0.78 -0.84Q0.72 -0.3 0.04 -0.32Z",
    cut: "M-0.34 0.42L0.34 0.42",
  },
  lend: {
    // a bank: pediment, three columns, a step
    ink: "M0 -0.86L0.86 -0.36L0.86 -0.2L-0.86 -0.2L-0.86 -0.36Z" +
      "M-0.68 -0.08L-0.4 -0.08L-0.4 0.5L-0.68 0.5Z M-0.14 -0.08L0.14 -0.08L0.14 0.5L-0.14 0.5Z M0.4 -0.08L0.68 -0.08L0.68 0.5L0.4 0.5Z" +
      "M-0.86 0.6L0.86 0.6L0.86 0.82L-0.86 0.82Z",
    cut: "M0 -0.5m-0.12 0a0.12 0.12 0 1 0 0.24 0a0.12 0.12 0 1 0 -0.24 0Z",
  },
  lock: {
    // a padlock
    ink: "M-0.62 -0.08L0.62 -0.08Q0.74 -0.08 0.74 0.04L0.74 0.74Q0.74 0.86 0.62 0.86L-0.62 0.86Q-0.74 0.86 -0.74 0.74L-0.74 0.04Q-0.74 -0.08 -0.62 -0.08Z" +
      "M-0.48 -0.08L-0.48 -0.34A0.48 0.48 0 0 1 0.48 -0.34L0.48 -0.08L0.26 -0.08L0.26 -0.34A0.26 0.26 0 0 0 -0.26 -0.34L-0.26 -0.08Z",
    cut: "M0 0.3m-0.13 0a0.13 0.13 0 1 0 0.26 0a0.13 0.13 0 1 0 -0.26 0Z M-0.05 0.34L0.05 0.34L0.07 0.6L-0.07 0.6Z",
  },
  vault: {
    // a round vault door with its spoked wheel
    ink: "M0 -0.86A0.86 0.86 0 1 1 0 0.86A0.86 0.86 0 1 1 0 -0.86Z",
    cut: "M0 -0.6A0.6 0.6 0 1 1 0 0.6A0.6 0.6 0 1 1 0 -0.6Z",
    ink2: "M0 -0.14A0.14 0.14 0 1 1 0 0.14A0.14 0.14 0 1 1 0 -0.14Z" +
      "M-0.06 -0.5L0.06 -0.5L0.06 0.5L-0.06 0.5Z M-0.5 -0.06L0.5 -0.06L0.5 0.06L-0.5 0.06Z" +
      "M-0.38 -0.3L-0.3 -0.38L0.38 0.3L0.3 0.38Z M0.3 -0.38L0.38 -0.3L-0.3 0.38L-0.38 0.3Z",
  },
  time: {
    // an hourglass
    ink: "M-0.62 -0.86L0.62 -0.86L0.62 -0.68L0.5 -0.68Q0.46 -0.2 0.1 0Q0.46 0.2 0.5 0.68L0.62 0.68L0.62 0.86L-0.62 0.86L-0.62 0.68L-0.5 0.68Q-0.46 0.2 -0.1 0Q-0.46 -0.2 -0.5 -0.68L-0.62 -0.68Z",
    cut: "M-0.32 -0.6L0.32 -0.6Q0.28 -0.3 0 -0.18Q-0.28 -0.3 -0.32 -0.6Z M-0.06 0.12L0.06 0.12L0.06 0.3L0.3 0.6L-0.3 0.6L-0.06 0.3Z",
  },
  vote: {
    // a ballot box with a ticked paper going in
    ink: "M-0.8 0.02L0.8 0.02L0.8 0.86L-0.8 0.86Z M-0.86 -0.12L0.86 -0.12L0.86 0.04L-0.86 0.04Z" +
      "M-0.44 -0.12L-0.44 -0.9L0.44 -0.9L0.44 -0.12Z",
    cut: "M-0.26 -0.5L-0.1 -0.32L0.26 -0.72L0.34 -0.62L-0.1 -0.16L-0.34 -0.42Z M-0.36 0.34L0.36 0.34L0.36 0.46L-0.36 0.46Z",
  },
  social: {
    // a megaphone with sound lines
    ink: "M-0.82 -0.22L-0.42 -0.22L0.42 -0.72L0.42 0.72L-0.42 0.22L-0.82 0.22Z M-0.58 0.22L-0.34 0.22L-0.2 0.74L-0.44 0.74Z" +
      "M0.6 -0.42L0.86 -0.6L0.92 -0.5L0.66 -0.32Z M0.62 -0.07L0.94 -0.07L0.94 0.07L0.62 0.07Z M0.6 0.42L0.86 0.6L0.92 0.5L0.66 0.32Z",
  },
  oracle: {
    // an eye
    ink: "M-0.92 0Q0 -0.94 0.92 0Q0 0.94 -0.92 0Z",
    cut: "M0 -0.4A0.4 0.4 0 1 1 0 0.4A0.4 0.4 0 1 1 0 -0.4Z",
    ink2: "M0 -0.2A0.2 0.2 0 1 1 0 0.2A0.2 0.2 0 1 1 0 -0.2Z",
  },
  battle: {
    // crossed swords
    ink: "M-0.82 -0.82L-0.6 -0.82L0.46 0.24L0.24 0.46L-0.82 -0.6Z M0.82 -0.82L0.82 -0.6L-0.24 0.46L-0.46 0.24L0.6 -0.82Z" +
      "M0.2 0.56L0.56 0.2L0.66 0.3L0.3 0.66Z M-0.2 0.56L-0.56 0.2L-0.66 0.3L-0.3 0.66Z" +
      "M0.42 0.52L0.52 0.42L0.88 0.78L0.78 0.88Z M-0.42 0.52L-0.52 0.42L-0.88 0.78L-0.78 0.88Z",
  },
  craft: {
    // a smith's hammer, struck diagonally
    rot: -40,
    ink: "M-0.7 -0.86L0.3 -0.86Q0.46 -0.86 0.5 -0.7L0.54 -0.34L-0.7 -0.34Q-0.86 -0.34 -0.86 -0.5L-0.86 -0.7Q-0.86 -0.86 -0.7 -0.86Z" +
      "M-0.14 -0.34L0.14 -0.34L0.2 0.96L-0.08 0.96Z M0.54 -0.74L0.94 -0.62L0.94 -0.46L0.54 -0.46Z",
  },
  id: {
    // an ID card on its clip: a photo (head and shoulders) beside three lines
    ink: "M-0.74 -0.62L0.74 -0.62Q0.9 -0.62 0.9 -0.46L0.9 0.5Q0.9 0.66 0.74 0.66L-0.74 0.66Q-0.9 0.66 -0.9 0.5L-0.9 -0.46Q-0.9 -0.62 -0.74 -0.62Z" +
      "M-0.22 -0.62L-0.22 -0.86L0.22 -0.86L0.22 -0.62Z",
    cut: "M-0.72 -0.42L-0.06 -0.42L-0.06 0.46L-0.72 0.46Z" +
      "M0.1 -0.32L0.72 -0.32L0.72 -0.14L0.1 -0.14Z M0.1 0L0.72 0L0.72 0.16L0.1 0.16Z M0.1 0.3L0.52 0.3L0.52 0.46L0.1 0.46Z",
    ink2: "M-0.39 -0.12m-0.16 0a0.16 0.16 0 1 0 0.32 0a0.16 0.16 0 1 0 -0.32 0Z" +
      "M-0.66 0.46Q-0.64 0.08 -0.39 0.08Q-0.14 0.08 -0.12 0.46Z",
  },
  games: {
    // a game controller: a d-pad and two buttons
    ink: "M-0.52 -0.42L0.52 -0.42Q0.84 -0.42 0.9 -0.02L0.98 0.42Q1.02 0.74 0.76 0.76Q0.58 0.78 0.46 0.56L0.36 0.4L-0.36 0.4L-0.46 0.56Q-0.58 0.78 -0.76 0.76Q-1.02 0.74 -0.98 0.42L-0.9 -0.02Q-0.84 -0.42 -0.52 -0.42Z",
    cut: "M-0.68 -0.07L-0.53 -0.07L-0.53 -0.22L-0.39 -0.22L-0.39 -0.07L-0.24 -0.07L-0.24 0.07L-0.39 0.07L-0.39 0.22L-0.53 0.22L-0.53 0.07L-0.68 0.07Z" +
      "M0.44 -0.1m-0.11 0a0.11 0.11 0 1 0 0.22 0a0.11 0.11 0 1 0 -0.22 0Z M0.66 0.12m-0.11 0a0.11 0.11 0 1 0 0.22 0a0.11 0.11 0 1 0 -0.22 0Z",
  },
  mint: {
    // a four-point star with a small twinkle
    ink: "M-0.12 -0.9Q0 -0.24 0.62 -0.12Q0 0 -0.12 0.66Q-0.24 0 -0.86 -0.12Q-0.24 -0.24 -0.12 -0.9Z" +
      "M0.58 0.28Q0.62 0.54 0.88 0.58Q0.62 0.62 0.58 0.88Q0.54 0.62 0.28 0.58Q0.54 0.54 0.58 0.28Z",
  },
};
export const EMBLEMS = Object.keys(GLYPH);

/** Arc-aware scaling: walks the commands so arc radii scale but don't move. */
function xform(d, cx, cy, r, rot = 0) {
  const t = d.match(/[MLQAZHVm a-z]|-?\d*\.?\d+/gi).filter((s) => s.trim());
  let out = "", i = 0, cmd = "";
  const num = () => +t[i++];
  const ca = Math.cos((rot * Math.PI) / 180), sa = Math.sin((rot * Math.PI) / 180);
  const P = () => { const x = num(), y = num(); return `${r1(cx + (x * ca - y * sa) * r)} ${r1(cy + (x * sa + y * ca) * r)}`; };
  const Rl = () => `${r1(num() * r)} ${r1(num() * r)}`;
  while (i < t.length) {
    if (/^[A-Za-z]$/.test(t[i])) {
      cmd = t[i++];
      out += cmd;
      if (cmd === "Z" || cmd === "z") continue;
    }
    if (cmd === "M" || cmd === "L") out += P() + " ";
    else if (cmd === "Q") out += P() + " " + P() + " ";
    else if (cmd === "A") { out += Rl() + ` ${num()} ${num()} ${num()} ` + P() + " "; }
    else if (cmd === "m" || cmd === "l") out += Rl() + " ";
    else if (cmd === "a") { out += Rl() + ` ${num()} ${num()} ${num()} ` + Rl() + " "; }
    else i++;
  }
  return out.trim();
}

/** Draws a category's glyph (ink, with knock-outs in `face`) at (cx, cy), radius r, into kit k (flat: no outline pass). */
export function emblem(k, cat, cx, cy, r, o = {}) {
  const g = GLYPH[cat];
  if (!g) return;
  const face = o.face ?? famOf(cat).color, ink = o.ink ?? INK;
  k.flat(() => {
    k.raw(`<path d="${xform(g.ink, cx, cy, r, g.rot)}" fill="${k.cf(ink)}" stroke="none"/>`);
    if (g.cut) {
      // stroked "cut" lines (open paths) knock out as lines; closed shapes as fills
      const d = xform(g.cut, cx, cy, r, g.rot);
      const open = !/Z/.test(g.cut);
      k.raw(open ? `<path d="${d}" fill="none" stroke="${k.cf(face)}" stroke-width="${r1(r * 0.14)}" stroke-linecap="round"/>` : `<path d="${d}" fill="${k.cf(face)}" stroke="none"/>`);
    }
    if (g.ink2) k.raw(`<path d="${xform(g.ink2, cx, cy, r, g.rot)}" fill="${k.cf(ink)}" stroke="none"/>`);
  });
}

/**
 * The category token: a thick coin seen nearly face-on, family-coloured face, ink glyph,
 * a light rim and an edge in the family's deep colour. (cx, cy) = face centre, r = face radius.
 */
export function token(k, cat, cx, cy, r, o = {}) {
  const f = famOf(cat);
  const edge = Math.max(2, r * 0.22);
  // edge (coin thickness), then the face
  k.path(`M${r1(cx - r)} ${r1(cy)}L${r1(cx - r)} ${r1(cy + edge)}A${r1(r)} ${r1(r)} 0 0 0 ${r1(cx + r)} ${r1(cy + edge)}L${r1(cx + r)} ${r1(cy)}Z`, f.deep, o);
  k.circ(cx, cy, r, f.color, o);
  k.flat(() => {
    k.circ(cx, cy, r * 0.84, "none", { sc: lit(f.color, 0.45), sw: Math.max(1, r * 0.09), nol: true, op: 0.9 });
    k.raw(`<path d="M${r1(cx - r * 0.62)} ${r1(cy - r * 0.5)}A${r1(r * 0.8)} ${r1(r * 0.8)} 0 0 1 ${r1(cx + r * 0.1)} ${r1(cy - r * 0.8)}" fill="none" stroke="#ffffff" stroke-width="${r1(Math.max(1, r * 0.1))}" stroke-linecap="round" opacity=".7"/>`);
  });
  emblem(k, cat, cx, cy + r * 0.02, r * 0.58, { face: f.color });
}

/** A standalone SVG of a category token (for HTML: label caps, legends, docs). */
export function emblemSVG(cat, size = 24, fill = famOf(cat).color) {
  const g = GLYPH[cat];
  if (!g) return "";
  const R = 10;
  const body =
    `<circle cx="12" cy="12" r="${R + 1.2}" fill="${INK}"/><circle cx="12" cy="12" r="${R}" fill="${fill}"/>` +
    `<path d="${xform(g.ink, 12, 12, 6, g.rot)}" fill="${INK}"/>` +
    (g.cut ? (/Z/.test(g.cut) ? `<path d="${xform(g.cut, 12, 12, 6, g.rot)}" fill="${fill}"/>` : `<path d="${xform(g.cut, 12, 12, 6, g.rot)}" fill="none" stroke="${fill}" stroke-width="1" stroke-linecap="round"/>`) : "") +
    (g.ink2 ? `<path d="${xform(g.ink2, 12, 12, 6, g.rot)}" fill="${INK}"/>` : "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
}
export { xform as glyphPath };
