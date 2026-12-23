// Prints the Send Power level table that LibRhPoints.XP_TABLE holds.
//
//   node scripts/rh-xp-table.mjs          the hex literal (levels 2..381, 8 bytes each, big-endian)
//   node scripts/rh-xp-table.mjs --check  also prints the site's published thresholds next to the table's
//
// The thresholds are SendRH.com's own `xpForLevel` (JustSendIt server.js:2265-2270), run here with the
// same JavaScript doubles the site runs it with, so every entry is the number the site computes, bit for
// bit (above level 304 those doubles are no longer exact integers of the formula, and the table keeps
// what the site computes, not the formula's exact value). Floats never run on-chain: the contract looks
// the level up in this table by binary search.
//
// The table ends at level 381, the last threshold that fits in 64 bits (17,469,758,649,305,526,272).
// Level 382 needs 1.9e19 Send Power. One award pays at most 73,762 (the event cap), so that is at least
// 2.6e14 awards: beyond any account's reach, and a balance past the last entry reads as level 381.

function xpForLevel(L) {
  if (L <= 1) return 0;
  let s = 0;
  for (let n = 1; n < L; n++) s += Math.floor(n + 300 * Math.pow(2, n / 7));
  return Math.floor(s / 4);
}

const U64 = (1n << 64n) - 1n;
let max = 1;
while (BigInt(xpForLevel(max + 1)) <= U64) max++;

const entries = [];
for (let L = 2; L <= max; L++) entries.push(BigInt(xpForLevel(L)).toString(16).padStart(16, "0"));

// The thresholds the site documents (inventory C2), so a change to the formula here cannot go unnoticed.
const PUBLISHED = { 2: 83, 5: 388, 10: 1154, 20: 4470, 25: 7842, 30: 13363, 40: 37224, 50: 101333, 60: 273742, 70: 737627, 80: 1986068, 90: 5346332, 99: 13034431, 100: 14391160, 110: 38737661, 120: 104273167, 125: 171077457, 150: 2033749558 };
for (const [L, xp] of Object.entries(PUBLISHED)) {
  if (xpForLevel(Number(L)) !== xp) throw new Error(`level ${L}: ${xpForLevel(Number(L))}, the site says ${xp}`);
}
if (Math.floor(xpForLevel(70) * 0.1) !== 73762) throw new Error("the event cap is no longer 73,762");

console.log(`// RH_MAX_LEVEL = ${max}; ${entries.length} entries, ${entries.length * 8} bytes`);
console.log(`hex"${entries.join("")}"`);
if (process.argv.includes("--check")) {
  for (const [L, xp] of Object.entries(PUBLISHED)) console.log(`L${L}`.padEnd(6), String(xp).padStart(14), entries[Number(L) - 2]);
  console.log(`L${max}`.padEnd(6), BigInt(xpForLevel(max)).toString().padStart(20), "(last entry)");
}
