// A planned refresh of the shared practice world (game/PUBLIC.md, "Journal size and replay"): when the owner sets
// PRACTICE_REFRESH_AT, /api/config carries `refresh: { at, note? }` from a week ahead (gate/config.mjs
// refreshNotice) and the title, the HUD's chain sheet and a once-a-day word in the game say the date, in the
// player's own time. Off by default: no setting, no notice.
import { NET } from "../net.js";
import { h, toast } from "../ui.js";

const DAY = 86_400_000;

/** The planned refresh this page should mention ({ at, note? }), or null: the practice world only. */
export const plannedRefresh = () => (NET.id === "local" && NET.refresh?.at ? NET.refresh : null);

/** The notice in words: "World refresh in 3 days, on Thu 28 Jan 2027, 16:00 (your time): …". "" when none. */
export function refreshWords(r = plannedRefresh(), now = Date.now()) {
  if (!r) return "";
  const left = r.at - now;
  const what = "the practice world starts over, and every account, save, Send ID and find begins again";
  if (left <= 0) return `World refresh due now: ${what}. It may restart at any moment.${r.note ? ` ${r.note}` : ""}`;
  const when = new Date(r.at).toLocaleString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const days = Math.ceil(left / DAY);
  const soon = left < DAY ? "within a day" : `in ${days} days`;
  return `World refresh ${soon}, on ${when} (your time): ${what}.${r.note ? ` ${r.note}` : ""}`;
}

// told today: the title or the sheet showed it, or the toast did (in this browser)
const toldKey = (r) => `refresh.told.${r.at}`;
const today = () => String(Math.floor(Date.now() / DAY));
function told(r) {
  try {
    if (localStorage.getItem(toldKey(r)) === today()) return true;
    localStorage.setItem(toldKey(r), today());
  } catch {}
  return false;
}

/** The notice as a paragraph (`cls` adds classes, e.g. ".title-note"), or null when none is planned. */
export function refreshNotice(cls = "") {
  const r = plannedRefresh();
  if (!r) return null;
  told(r);
  return h(`p.refresh-note${cls}`, { role: "note" }, h("span", { "aria-hidden": "true" }, "🗓️ "), refreshWords(r));
}

/** Once a day in this browser, a toast with the notice: for players already in the game who skipped the title. */
export function refreshToast() {
  const r = plannedRefresh();
  if (r && !told(r)) toast(`🗓️ ${refreshWords(r)}`, { kind: "gold", ms: 9000 });
}
