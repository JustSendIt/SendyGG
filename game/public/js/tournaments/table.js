// The tournament's table of points, on its own page and on the card that comes up after each game (party/cup.js): most
// points first; with `last`, how everyone came in that game and what it earned them. Plain DOM: the game pages
// load it too.
import { LAUNCH_SPORTS } from "../meta/sendlings/launchplan.js";

export const nth = (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 >= 11 && n % 100 <= 13) || n % 10 > 3 ? 0 : n % 10]}`;
export const gameOf = (id) => LAUNCH_SPORTS.find((s) => s.id === id) ?? { icon: "🎮", name: "The game" };
/** "You", "You and @sam", "@ann, @sam and @bo" */
export const listOf = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
};
/** C: the server's view of the tournament (meta/tournaments.mjs view). `face(seat, k)`: a face for the row, optional. */
export function tableOf(C, { you = null, last = null, face = null } = {}) {
  const t = el("table", "st-table"), body = el("tbody", ""), at = new Map(last?.places.map((p) => [p.id, p.place]) ?? []);
  t.append(el("caption", "sr", last ? `After ${gameOf(last.game).name}${last.says ? `, ${last.says}` : ""}` : "The table"), body);
  for (const r of C.table) {
    const k = C.seats.findIndex((s) => s.id === r.id), s = C.seats[k];
    if (!s) continue;
    const row = el("tr", [r.id === you ? "me" : "", s.gone ? "gone" : ""].filter(Boolean).join(" "), el("td", "p", String(r.place)), el("td", "f", face?.(s, k) ?? null), el("th", "", s.id === you ? `${s.name} (you)` : s.name, ...(s.npc ? [el("span", "bot", " 🤖")] : []), ...(s.gone ? [el("small", "", " left")] : [])));
    row.querySelector("th").scope = "row";
    if (last) row.append(el("td", "g", at.get(r.id) ? nth(at.get(r.id)) : at.has(r.id) ? "–" : ""), el("td", "a", last.tie ? "" : at.has(r.id) ? `+${last.points[r.id] ?? 0}` : ""));
    row.append(el("td", "n", String(r.points)));
    body.append(row);
  }
  return t;
}
