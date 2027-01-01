// A game Send Tournaments sent you to, on that game's own page (engine/rejoin.js loads this when party/cuppass.js says this
// is one). The page plays its game as it always does; this is the tournament's part of it, the same over every game:
//   - before it starts: "Game 2 of 5 · Racing", and who it's waiting for
//   - while it's on: a small tag with the time left (a tournament's game is called when it's up), wherever the game has
//     nothing of its own; a tap shows the table
//   - out of it while the others play on (a battle royale), or too late for its start: who still stands, and the way back to
//     wait there
//   - when it's over: your place, your points, the table, and back to the tournament by itself
// Plain DOM and its own styles, like rejoin.js.
import { busyWhile, keepAlive, playing } from "../engine/rejoin.js";
import { cupHere, keepCup } from "./cuppass.js";
import { gameOf, listOf, tableOf } from "../tournaments/table.js";

const PAGE = "/tournaments", BACK_MS = 9000, LOOK_MS = 2400; // (the game's own ending has the screen for LOOK_MS first)
const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
})();
const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.flat().filter((k) => k != null));
  return e;
};
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

let up = false;
export function showCup() {
  const kept = cupHere();
  if (up || !kept) return;
  up = true;
  let C = null, you = kept.seat, ends = 0, over = null, backAt = 0, outAt = 0, open = false, leaving = false;
  const link = document.createElement("link");
  Object.assign(link, { rel: "stylesheet", href: "/css/cup.css" });
  document.head.append(link);
  const wait = el("div", "cup-wait"), tag = el("button", "cup-tag"), card = el("div", "cup-card");
  wait.setAttribute("role", "status");
  tag.type = "button";
  tag.dataset.tip = "The tournament's table";
  card.setAttribute("role", "status");
  for (const e of [wait, tag, card]) (e.hidden = true), e.setAttribute("data-focus-keep", ""), document.body.append(e); // (a results sheet never locks them)
  const root = document.documentElement.classList;
  root.add("cup-on", "cup-waiting"); // (cup.css: the game's own ready room and Play again aren't for a tournament)
  tag.addEventListener("click", () => ((open = !open), draw()));

  const net = keepAlive({
    url: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/tournaments${NET}`,
    open: () => {},
    message(m) {
      if (m.op === "hello") net.send({ op: "join", code: kept.code, token: kept.token, keep: true, quiet: true });
      else if (m.op === "cup") (C = m.cup), (you = m.you), update();
      // (it's over and gone, or another page of yours has the tournament now: this one is just the game)
      else if (m.op === "gone" || m.op === "moved") stop();
    },
  });
  function stop() {
    net.stop();
    clearInterval(timer);
    if (!leaving) keepCup(null);
    for (const e of [wait, tag, card]) e.remove();
    root.remove("cup-on", "cup-waiting");
  }
  const mine = () => C?.phase === "play" && C.game?.code === kept.party, fallen = () => Boolean(mine() && C.game.out?.includes(you)), missed = () => Boolean(C.game?.late?.includes(you));
  const out = () => fallen() && outAt > 0 && performance.now() >= outAt;
  busyWhile(() => mine() && ends > 0); // (nothing reloads the page in the middle of it)
  function update() {
    if (fallen() && !outAt) (outAt = performance.now() + LOOK_MS), setTimeout(draw, LOOK_MS + 20); // (who took you out, first)
    if (mine()) ends = C.game.left == null ? 0 : performance.now() + C.game.left;
    else if ((C.phase === "board" || C.phase === "over") && C.results.at(-1)?.game === kept.game && !over) {
      over = C.results.at(-1);
      setTimeout(() => ((backAt = performance.now() + BACK_MS), draw()), LOOK_MS);
    } else if (!over) return back(); // (it broke off: another is being picked)
    draw();
  }
  function back() {
    if (leaving) return;
    leaving = true;
    playing(false);
    try {
      window.SendyPad?.hop?.();
    } catch {}
    keepCup(null);
    location.replace(`${PAGE}?party=${kept.code}`);
  }
  const name = (id) => (id === you ? "You" : C.seats.find((s) => s.id === id)?.name ?? "Someone");
  function draw() {
    const g = gameOf(kept.game), n = C ? Math.min(C.games, C.n + (over ? 0 : 1)) : 0, says = over?.says || C?.game?.says || "", title = C ? `${C.game?.tie || over?.tie ? "Tiebreaker" : `Game ${n} of ${C.games}`}${says ? ` · ${says}` : ""}` : "";
    wait.hidden = !(mine() && !ends);
    root.toggle("cup-waiting", !ends && !over);
    root.toggle("cup-done", Boolean(backAt) || out()); // (one results card at a time: this one, with the tournament's table)
    tag.hidden = !(mine() && ends);
    card.hidden = !(backAt || out() || (open && mine() && ends));
    if (!wait.hidden) {
      const away = C.seats.filter((s) => !s.npc && !s.gone && s.id !== you && (!C.tie || C.tie.includes(s.id)) && (!s.here || s.back)).map((s) => s.name);
      wait.replaceChildren(el("small", "", `🏆 ${title}`), el("b", "", `${g.icon} ${g.name}`), el("span", "", away.length ? `Waiting for ${listOf(away)}` : "Everyone's in: here we go!"));
    }
    if (!tag.hidden) tagTime();
    if (!card.hidden) {
      const at = over?.places.find((p) => p.id === you)?.place, pts = over?.points[you] ?? 0, first = over?.places.filter((p) => p.place === 1).map((p) => p.id) ?? [];
      const sides = first.length > 1 && new Set(over?.places.map((p) => p.place)).size === 2; // (a team game: one side's places, then the other's)
      const head = !over ? (fallen() ? (missed() ? "You missed the start" : "You're out") : `${g.icon} ${g.name}`) : at && sides ? (at === 1 ? `Your team wins ${g.name}!` : `Your team lost at ${g.name}`) : at === 1 ? (first.length > 1 ? (first.length === over.places.length ? "It's a tie" : "A tie at the top") : `You win ${g.name}!`) : at ? `You came ${["", "1st", "2nd", "3rd"][at] ?? `${at}th`} in ${g.name}` : first.length ? `${listOf(first.map(name))} ${first.length === 1 ? "wins" : "win"} ${g.name}` : `Nobody won ${g.name}`;
      const kids = [
        el("small", "", `🏆 ${title}`),
        el("b", "", head),
        fallen() ? el("span", "", `${missed() ? "Playing" : "Still standing"}: ${listOf(C.seats.filter((s) => !s.gone && !C.game.out.includes(s.id) && (!C.tie || C.tie.includes(s.id))).map((s) => name(s.id)))}`) : null,
        over && !over.tie ? el("span", "cup-pts", pts ? `+${pts} point${pts > 1 ? "s" : ""}` : "No points this time") : null,
        tableOf(C, { you, last: over }),
        over ? Object.assign(el("button", "cup-go", "Standings ", el("i", "", String(BACK_MS / 1000))), { type: "button", onclick: back }) : fallen() ? Object.assign(el("button", "cup-go", "Wait in the hall"), { type: "button", onclick: back }) : null,
      ];
      card.replaceChildren(...kids.filter(Boolean));
      const go = card.querySelector(".cup-go");
      if (go) go.dataset.tip = "Back to the tournament now";
    }
  }
  function tagTime() {
    const s = Math.max(0, Math.ceil((ends - performance.now()) / 1000)), text = `🏆 ${C.game?.tie ? "Tie" : `${Math.min(C.games, C.n + 1)}/${C.games}`} · ${clock(s)}`;
    if (tag.textContent !== text) tag.textContent = text;
    tag.classList.toggle("low", s <= 30);
    tag.setAttribute("aria-label", `Tournament game ${C.n + 1} of ${C.games}, ${clock(s)} left at most: show the table`);
  }

  // --- where the tag goes: the first of these places the game has nothing in (each game's own screen is its own)
  const SPOTS = [["left", 0.42], ["right", 0.42], ["left", 0.3], ["right", 0.3], ["left", 0.55], ["right", 0.55], ["left", 0.2], ["right", 0.2], ["mid", 0.16], ["mid", 0.24], ["left", 0.67], ["right", 0.67]];
  let spot = null;
  function place() {
    if (tag.hidden) return;
    const W = innerWidth, H = innerHeight, w = tag.offsetWidth, hh = tag.offsetHeight, busy = [];
    for (const e of document.body.querySelectorAll("*")) {
      if (e === tag || wait.contains(e) || card.contains(e) || tag.contains(e)) continue;
      const own = e.childElementCount === 0 || e.tagName === "BUTTON" || e.tagName === "svg" || e.tagName === "CANVAS" || e.classList.contains("ar-banner");
      if (!own || !e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.width > W * 0.7 || (r.height > H * 0.7 && r.width > W * 0.1) || r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) continue;
      busy.push(r);
    }
    const rect = ([side, y]) => ({ x: side === "left" ? 10 : side === "right" ? W - w - 10 : (W - w) / 2, y: y * H });
    const free = (s) => { const q = rect(s); return !busy.some((r) => r.left < q.x + w + 4 && r.right > q.x - 4 && r.top < q.y + hh + 4 && r.bottom > q.y - 4); };
    if (!spot || !free(spot)) spot = SPOTS.find(free);
    tag.style.visibility = spot ? "" : "hidden"; // (no room anywhere just now, with a scoreboard up on a phone, say: it waits)
    if (!spot) return;
    const q = rect(spot);
    tag.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`;
  }
  let beat = 0;
  const timer = setInterval(() => {
    if (!tag.hidden) tagTime(), (beat++ < 24 || beat % 4 === 0) && beat % 2 === 0 && place(); // (more often at first, while the game's own notes slide in)
    if (backAt) {
      const s = Math.ceil((backAt - performance.now()) / 1000), i = card.querySelector(".cup-go i");
      if (i) i.textContent = String(Math.max(0, s));
      if (s <= 0) back();
    }
  }, 250);
}
