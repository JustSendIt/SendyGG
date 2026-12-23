// Send Sports' kits (UNIVERSE.md §4 "Send Sports"): each sport's colors, home (the first side) and away, and what it
// wears on the head and the feet. Keepers wear their own, as the rules say. athlete/draw.js cuts and draws them.
const GREEN = "#0e7a34", WHITE = "#f7faf4";
const K = (shirt, trim, shorts, socks, shoe = "#141a12") => ({ shirt, trim, shorts, socks, shoe });
/** Each sport's home and away (and keepers'), and what it wears on the head and the feet. */
export const KITS = {
  // Green at home, white away, in every sport (the owner, 2026-12-11: "the main colors in all the sports Green and White, no
  // pink"). The green is the deep one: lime is the Sendling's own colour, a lime shirt vanishes on it.
  soccer: { home: K(GREEN, WHITE, WHITE, GREEN), away: K(WHITE, GREEN, GREEN, WHITE), keeper: [K("#141a12", "#c6f000", "#141a12", "#c6f000"), K("#141a12", WHITE, "#141a12", WHITE)], head: null },
  hockey: { home: K(GREEN, WHITE, "#141a12", GREEN), away: K(WHITE, GREEN, WHITE, GREEN), head: "helmet", skates: true },
  hoops: { home: K(GREEN, WHITE, GREEN, WHITE), away: K(WHITE, GREEN, WHITE, WHITE), head: "headband" },
  tennis: { home: K(GREEN, WHITE, WHITE, WHITE, WHITE), away: K(WHITE, GREEN, "#141a12", WHITE, WHITE), head: "visor" },
  volley: { home: K(GREEN, WHITE, "#141a12", GREEN, WHITE), away: K(WHITE, GREEN, GREEN, WHITE, WHITE), head: null },
  slugger: { home: K(GREEN, WHITE, WHITE, GREEN), away: K(WHITE, GREEN, WHITE, "#141a12"), head: "cap" },
  bowling: { home: K(GREEN, WHITE, "#141a12", WHITE, WHITE), away: K(WHITE, GREEN, "#141a12", WHITE, GREEN), head: null },
  football: { home: K(GREEN, WHITE, WHITE, GREEN), away: K(WHITE, GREEN, "#d8e0d2", WHITE), head: "helmet" },
  putt: { home: K(GREEN, WHITE, "#e8ece2", WHITE, WHITE), away: K(WHITE, GREEN, "#141a12", WHITE, WHITE), head: "cap" },
};
export const kitOf = (sport, side, keeper = false) => {
  const k = KITS[sport] ?? KITS.soccer;
  return keeper && k.keeper ? k.keeper[side] : side ? k.away : k.home;
};
