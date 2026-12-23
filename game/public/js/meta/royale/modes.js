// Send Royale Arenas: the modes' rules (pure, shared by the page and the match server, the Send Sports way). Teams of
// five (the owner, 2026-12-22: "users can play as teams of 5 against each other"), or eight alone in a free-for-all,
// or one on one in a duel.
//
// Round modes (Search and Destroy, Elimination, Elimination Pro, Duel): one life a round, a short freeze to pick your kit,
// first to ARENA rounds; the sides swap at half. Score modes (Team Deathmatch, Free for All, Kill Confirmed, Domination,
// Hardpoint, Capture the Flag, Gun Game): back in a few seconds after you fall, first to the score or the most at the
// clock. Side 0 starts in the west, side 1 in the east; in Search and Destroy side 0 attacks (plants the charge at A or
// B) and side 1 defends.
import { GUNS } from "./arsenal.js";

export const ARENA = {
  size: 5, ffa: 8,
  tickHz: 30, sendHz: 15,
  lobbyMs: 40_000, quietMs: 12_000, // the lobby waits for people (or this long after the last one came), then fills with bots
  freeze: 6, // s at a round's start: pick a kit, nobody moves off their spawn or shoots
  between: 5, // s after a round's end before the next
  protect: 2, // s a respawn can't be hurt (until it shoots)
  regen: { after: 5, rate: 12 }, // score modes: health comes back this long after the last hurt, this fast
  health: 100,
  reserve: 3, // magazines carried for each gun
};

/** The kits you pick from (a main gun and a sidearm), their names our own. */
export const KITS = [
  { id: "rifle", name: "Rifle", icon: "🎯", guns: ["assault", "service"] },
  { id: "carbine", name: "Carbine", icon: "⚡", guns: ["carbine", "compact"] },
  { id: "smg", name: "Runner", icon: "💨", guns: ["tacticalsmg", "service"] },
  { id: "shotgun", name: "Breacher", icon: "🚪", guns: ["pump", "machinepistol"] },
  { id: "marksman", name: "Marksman", icon: "🔭", guns: ["marksman", "service"] },
  { id: "sniper", name: "Sniper", icon: "🦅", guns: ["bolt", "handcannon"] },
  { id: "battle", name: "Battle rifle", icon: "🛡", guns: ["battle", "revolver"] },
  { id: "lmg", name: "Gunner", icon: "🔥", guns: ["beltlmg", "compact"] },
];
export const KIT = Object.fromEntries(KITS.map((k) => [k.id, k]));
/** Elimination Pro and the Duel: everyone carries the same kit, a new one each round (no picking, no picking up). */
export const PRO_KITS = [
  ["service", null], ["compactsmg", "service"], ["pump", "compact"], ["assault", "service"], ["marksman", "revolver"],
  ["bolt", "handcannon"], ["burst", "service"], ["tacticalsmg", "compact"], ["battle", "revolver"], ["carbine", "service"],
  ["doublebarrel", "machinepistol"],
];
/** Gun Game's ladder: a kill moves you up a gun; a kill with the last one wins. */
export const LADDER = [
  "assault", "carbine", "bullpup", "battle", "burst", "tacticalsmg", "compactsmg", "drumlmg", "autoshotgun", "pump",
  "marksman", "bolt", "heavysniper", "machinepistol", "handcannon", "revolver", "compact", "service",
];

const R = (name, short, o) => ({ name, short, rounds: true, lives: 1, teams: 2, size: ARENA.size, to: 6, half: 5, roundS: 100, pickup: true, kits: "pick", ...o });
const S = (name, short, o) => ({ name, short, rounds: false, teams: 2, size: ARENA.size, timeS: 600, respawn: 4, pickup: true, kits: "pick", regen: true, ...o });
export const MODES = {
  sd: R("Search and Destroy", "S&D", { charge: { plant: 3.5, fuse: 40, defuse: 6, r: 1.6 }, blurb: "Plant the charge at A or B, or stop them. One life a round." }),
  elim: R("Elimination", "Elim", { roundS: 90, blurb: "Rounds, one life each. The last team standing takes it." }),
  pro: R("Elimination Pro", "Pro", { roundS: 90, pickup: false, kits: "pro", blurb: "Elimination with one kit for everyone, new each round. No picking up guns." }),
  tdm: S("Team Deathmatch", "TDM", { to: 50, blurb: "First team to 50 takedowns." }),
  ffa: S("Free for All", "FFA", { teams: 0, size: ARENA.ffa, to: 25, blurb: "Eight of you, everyone for themselves. First to 25." }),
  kc: S("Kill Confirmed", "KC", { to: 40, tags: { life: 30, r: 1.4 }, blurb: "Take a fallen foe's tag to score; take your team's back to deny it." }),
  dom: S("Domination", "Dom", { to: 200, respawn: 5, flag: { r: 4, cap: 5, rate: 0.5 }, blurb: "Hold the flags A, B and C. Each one held scores." }),
  hp: S("Hardpoint", "HP", { to: 150, respawn: 5, hill: { every: 60, rate: 1 }, blurb: "Hold the hill alone to score. It moves every minute." }),
  ctf: S("Capture the Flag", "CTF", { to: 3, respawn: 6, ctf: { r: 1.6, back: 25 }, blurb: "Bring their flag home while yours is still there." }),
  gun: S("Gun Game", "Gun", { teams: 0, size: ARENA.ffa, to: LADDER.length, respawn: 2, pickup: false, kits: "ladder", blurb: "Every takedown gives you the next gun. The last gun wins." }),
  duel: R("Duel", "1v1", { size: 1, to: 5, half: 0, roundS: 60, pickup: false, kits: "pro", blurb: "One on one, one life a round. First to 5." }),
};
export const MODE_IDS = Object.keys(MODES);

/** How many play: two teams of `size`, or `size` alone. */
export const seatsOf = (mode) => (MODES[mode].teams ? MODES[mode].teams * MODES[mode].size : MODES[mode].size);
/** Which side a team plays from in round `round` (0-based): its own, swapped after the half. */
export function sideOf(mode, team, round) {
  const M = MODES[mode];
  if (!M.teams) return team; // (free for all: anywhere)
  return M.rounds && M.half && round >= M.half ? 1 - team : team;
}
/** The guns a player carries: their kit's, the round's (Pro), or their ladder step's. */
export function gunsFor(mode, { kit = "rifle", round = 0, level = 0 } = {}) {
  const M = MODES[mode];
  if (M.kits === "pro") return PRO_KITS[round % PRO_KITS.length].filter(Boolean);
  if (M.kits === "ladder") return [LADDER[Math.min(level, LADDER.length - 1)]];
  return (KIT[kit] ?? KITS[0]).guns;
}
/** The rounds needed to win, and whether a score has won. */
export const won = (mode, score) => score >= MODES[mode].to;

/** A sanity check of the tables (the tests call it): every gun named exists. */
export function checkModes() {
  const bad = [];
  for (const k of KITS) for (const g of k.guns) if (!GUNS[g]) bad.push(`kit ${k.id}: ${g}`);
  for (const kit of PRO_KITS) for (const g of kit) if (g && !GUNS[g]) bad.push(`pro: ${g}`);
  for (const g of LADDER) if (!GUNS[g]) bad.push(`ladder: ${g}`);
  return bad;
}
