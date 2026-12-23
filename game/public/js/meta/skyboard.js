// The Sky Race board (UNIVERSE.md §4 "The sky race", §9): the Menu's "🛸 Sky race" opens it (two
// clicks from anywhere). Today's top 25 (the UTC day) and the all-time top 25 by rings taken, your own
// count and place, how the race works, the stars of space you've found, and your own sky: today's
// sunrise and sunset where you are. No three.js here.
import { h } from "../ui.js";
import { errorBox } from "../engine/oops.js";
import { rhApi } from "../sendrh/rh.js";
import { panel } from "./menu.js";

const esc = (s) => String(s ?? "");
const hm = (d) => (d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "none today");

function list(rows, mine) {
  if (!rows.length) return h("p.dim.sky-empty", "No rings taken yet: be the first through.");
  return h(
    "ol.sky-board",
    rows.map((r, i) =>
      h(
        `li.sky-row${r.account === mine ? ".is-me" : ""}`,
        h("span.sky-rank", { "aria-label": `place ${i + 1}` }, i < 3 ? ["🥇", "🥈", "🥉"][i] : `#${i + 1}`),
        h("span.sky-name", esc(r.name)),
        h("b.sky-n", { "aria-label": `${r.n} rings` }, `${r.n} 🛸`),
      ),
    ),
  );
}

/** Opens the board (the Menu's Sky race entry). */
export async function openRingBoard() {
  const body = h("div.sky-panel", h("p.dim", "Reading the board…"));
  const p = panel({ id: "rings", title: "🛸 Sky Race", body, wide: true });
  let b = null;
  try {
    b = await rhApi("meta/rings");
  } catch (e) {
    body.replaceChildren(errorBox("The board didn't answer", "Try again in a moment.", { detail: e?.message ?? e, retry: () => openRingBoard() }));
    return p;
  }
  const meta = window.meta;
  const you = window.metaSocial?.link?.you;
  const mine = b.me?.account ?? (you && !you.guest ? you.account : 0);
  const ring = b.ring && meta?.player ? Math.hypot(b.ring.p[0] - meta.player.pos.x, b.ring.p[1] - meta.player.pos.y, b.ring.p[2] - meta.player.pos.z) : null;
  const times = meta?.daynight?.times?.();
  const starsGot = (window.metaFun?.ST?.stars ?? []).filter((s) => String(s).startsWith("sky:")).length;
  const starsAll = meta?.space?.stars?.length ?? 30;
  const parts = [
    h(
      "div.sky-top",
      h("div.sky-stat", h("b", b.me ? String(b.me.today) : "–"), h("span", b.me?.rankToday ? `today · #${b.me.rankToday}` : "today")),
      h("div.sky-stat", h("b", b.me ? String(b.me.all) : "–"), h("span", b.me?.rankAll ? `all-time · #${b.me.rankAll}` : "all-time")),
      h("div.sky-stat", h("b", ring == null ? "–" : ring >= 1000 ? `${(ring / 1000).toFixed(1)} km` : `${Math.round(ring)} m`), h("span", "to the ring now")),
      h("div.sky-stat", h("b", `${starsGot}/${starsAll}`), h("span", "stars of space")),
    ),
    !b.me ? h("p.sky-note", "You're watching as a guest: you can fly through rings, but only a Send ID takes them and goes on the board.") : null,
    h("div.sky-cols", h("section", h("h3.sky-h", `Today (${b.day}, UTC)`), list(b.today, mine)), h("section", h("h3.sky-h", "All-time"), list(b.all, mine))),
    h(
      "details.sky-how",
      h("summary", "How the race works"),
      h(
        "ul",
        h("li", `One ring hangs in the sky at a time, the same for everyone. Fly through it first and it's yours: +${b.xp} XP and one more on the board.`),
        h("li", "The moment anyone takes it, a new one appears somewhere else, often far from everyone: race for it. One nobody takes moves on after 4 minutes."),
        h("li", "The game's server decides who was first, from the moves it checked. A teleport into the air right by a ring sits that one out (warping to the ground and flying up from there is fair)."),
        h("li", "The 🛸 marker on screen (or the arrow at its edge) and the gold dot on the minimap point the way. Launch pads blast you into space; the air thins as you climb, so you go up faster."),
        h("li", "Rings, stars and the board are the game's own: never tokens, never money."),
      ),
    ),
    times
      ? h(
          "p.sky-sun",
          `☀️ Your sky follows your own clock: sunrise ${hm(times.rise)}, sunset ${hm(times.set)} today `,
          h("small", `(${times.place.from === "zone" ? `from your time zone, ${esc(times.place.zone).replace(/_/g, " ")}` : "from your time zone's offset"}).`),
        )
      : null,
  ];
  body.replaceChildren(...parts.filter(Boolean));
  return p;
}
