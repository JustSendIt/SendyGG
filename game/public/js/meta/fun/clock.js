// The season clock for the HUD's season pill and the Menu's Season Pass entry
// (UNIVERSE.md §5): seasonNow() on the diamond answers the season, its week
// (1 to 13), its start and its end; the chain's own clock says how long is left.
// The Season Pass itself is Season Hall's page: the entry opens it over the
// world, with you at its door. No three.js here.
import { view } from "../../game.js";
import { now as chainNow } from "../../screens/kit.js";
import { Menu } from "../menu.js";

/** { season, week, start, end, now } in seconds, or null when this world has no Season Hall yet. */
export async function readSeason() {
  try {
    const [s, w, start, end] = await view("SeasonsViewFacet", "seasonNow");
    return { season: Number(s), week: Number(w), start: Number(start), end: Number(end), now: await chainNow() };
  } catch {
    return null;
  }
}

const left = (sec) => (sec >= 86_400 ? `${Math.ceil(sec / 86_400)}d` : sec >= 3600 ? `${Math.ceil(sec / 3600)}h` : `${Math.max(1, Math.ceil(sec / 60))}m`);

/** The pill's words: { season, week, left, tip, label }. */
export function seasonWords(c) {
  if (!c) return null;
  if (c.season === 0) {
    const t = Math.max(0, c.start - c.now);
    return { season: "S1", week: "soon", left: `in ${left(t)}`, label: `Season 1 starts in ${left(t)}`, tip: `Season 1 starts in ${left(t)}: every XP you earn then counts as season XP. Open the Season Pass at Season Hall.` };
  }
  const t = Math.max(0, c.end - c.now);
  return {
    season: `S${c.season}`,
    week: `Wk ${c.week}`,
    left: `${left(t)} left`,
    label: `Season ${c.season} · Week ${c.week} of 13 · ${left(t)} left`,
    tip: `Season ${c.season}, week ${c.week} of 13, ${left(t)} left. Each week opens new items you win (never buy) with season XP: open the Season Pass at Season Hall.`,
  };
}

/** The Season Pass: Season Hall's Play page, over the world, you at its door. */
export function openSeasonPass() {
  Menu.openPlace("season", { tab: "play" });
}
