// Sendy Universe's one level table (owner, 2026-12-04: "Sendy Universe all points earned go towards their level in the
// game"). It is the table the game already used for a Send ID's level, the chain's own (LibRhPoints.XP_TABLE and
// titleOf, made by scripts/rh-xp-table.mjs from SendRH.com's xpForLevel): levels 1 to 381, the same thresholds bit for
// bit (JavaScript doubles, summed in the same order) and the same titles. Pure: the game server (game/meta/xp.mjs)
// and the page both read it, so "Lv N · title" means the same thing everywhere.

/** The last level the table holds (RH_MAX_LEVEL): its threshold is the last one under 2^64. */
export const MAX_LEVEL = 381;

// XP needed to reach each level (index = level; 0 and 1 are 0), the site's xpForLevel: floor(Σ floor(n + 300·2^(n/7)) / 4)
const THRESHOLDS = (() => {
  const t = [0, 0];
  let s = 0;
  for (let L = 2; L <= MAX_LEVEL; L++) {
    s += Math.floor(L - 1 + 300 * Math.pow(2, (L - 1) / 7));
    t.push(Math.floor(s / 4));
  }
  return t;
})();

/** XP needed to reach `level` (0 for level 1 and below). */
export function xpForLevel(level) {
  const L = Math.floor(Number(level));
  if (!(L > 1)) return 0;
  return THRESHOLDS[Math.min(L, MAX_LEVEL)];
}

/** The highest level whose threshold `xp` reaches (1 at least, MAX_LEVEL at most). */
export function levelForXp(xp) {
  const v = Number(xp);
  if (!(v > 0)) return 1;
  let lo = 1;
  let hi = MAX_LEVEL;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (THRESHOLDS[mid] <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The title of a level (LibRhPoints.titleOf, the site's titleFor). */
export function titleOf(level) {
  const L = Number(level);
  if (L >= 150) return "Sender Singularity 🌌";
  if (L >= 125) return "Eternal Sender ♾️";
  if (L >= 110) return "Send Deity ✨";
  if (L >= 100) return "Biggest Sender 👑";
  if (L >= 90) return "Send God";
  if (L >= 80) return "Send Lord";
  if (L >= 70) return "Wealth Wizard";
  if (L >= 60) return "Send Sensei";
  if (L >= 50) return "Rocket Commander";
  if (L >= 40) return "Diamond Hands 💎";
  if (L >= 30) return "Send Sergeant";
  if (L >= 20) return "Rocket Rider 🚀";
  if (L >= 10) return "Send Apprentice";
  if (L >= 5) return "Coin Curious";
  return "Fresh Sender";
}

/**
 * Where `xp` stands, with a level it may not show below (`floor`: the level a Send ID had when the game switched to
 * one level, so nobody dropped one): { xp, level, title, at, next } — `at` the XP the level starts at, `next` the XP
 * the next level needs (null at the top). Under the floor the bar shows the climb from the floor's own threshold.
 */
export function levelInfo(xp, floor = 1) {
  const v = Math.max(0, Math.floor(Number(xp) || 0));
  const level = Math.max(levelForXp(v), Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number(floor) || 1))));
  return { xp: v, level, title: titleOf(level), at: xpForLevel(level), next: level < MAX_LEVEL ? xpForLevel(level + 1) : null };
}

