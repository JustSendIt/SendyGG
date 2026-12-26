// The game you're in is yours till it's over (owner, 2026-12-11: "Make sure no games disconnect before they are completed.
// If they do, let users rejoin their previous game"). The server keeps the place (game/meta/keep.mjs: a match waits, an NPC
// stands in, a race's clock stands still); this is the pages' half, the same for every game:
//   - keepGame({ game, code, seat, token }) / dropGame(game, code): this browser's places, so a reload, a closed tab or a
//     phone that slept comes straight back, a guest's too. keptGame(game): the last one, to ask for on the first hello.
//   - keepAlive(o): a socket that comes back by itself: at once when the network or the tab does, then every second or two.
//   - holdCard(view): "Waiting for @sam to get back", "Back in 3", "Reconnecting, your place is kept", over the game.
//   - playing(on) / isPlaying(): nothing reloads a page in the middle of a game (engine/update.js asks); busyWhile(fn): nor
//     in the middle of something out in the world (a race, a lap, a run, a jump).
//   - On every other page: "⚽ Your soccer match is still on · Rejoin" (POST /api/rh/meta/mygame says whether it is).
// Plain DOM with its own styles, like engine/hideui.js: the game pages load it without the app.
//   - A game Send Tournaments sent you to (party/cuppass.js): its pass goes with the socket, and its strip is over the game.
import { cupHere, cupUrl, whenUp } from "../party/cuppass.js";

const KEY = "send.games", KEEP_MS = 60 * 60_000, EVERY_MS = 20_000;
const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "?net=testnet" : "";
  } catch {
    return "";
  }
})();
function all() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"), now = Date.now();
    return (Array.isArray(v) ? v : []).filter((g) => g && typeof g.game === "string" && typeof g.code === "string" && now - g.at < KEEP_MS);
  } catch {
    return [];
  }
}
const put = (list) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8)));
  } catch {}
};
/** Your place in a game: { game, code, seat, token }; said again while you play, so it's as fresh as your last minute there. */
export function keepGame(g) {
  mine = { game: g.game, code: g.code, seat: g.seat ?? null, token: g.token ?? null };
  put([{ ...mine, at: Date.now() }, ...all().filter((x) => x.game !== g.game)]);
}
export function dropGame(game, code = null) {
  if (mine?.game === game && (!code || mine.code === code)) mine = null;
  put(all().filter((g) => g.game !== game || (code && g.code !== code)));
}
export const keptGame = (game) => all().find((g) => g.game === game) ?? null;

let on = false, mine = null;
const PAGE = typeof document !== "undefined"; // (the tests load the world's modules without one)
if (PAGE) setInterval(() => on && mine && keepGame(mine), 30_000);
/** This page is in the middle of a game (true), or not: nothing about another one sits over it while it is. */
export function playing(yes) {
  on = Boolean(yes);
  if (on && bar) bar.remove(), (bar = null);
  globalThis.document?.documentElement?.classList?.toggle("in-game", on); // (support.css: on a phone the stick and the buttons have the screen)
}
const busy = new Set();
/** Something on this page that nothing may cut off while `fn()` is true (a race out in the world, a lap, a jump). → the way to forget it */
export function busyWhile(fn) {
  busy.add(fn);
  return () => busy.delete(fn);
}
export function isPlaying() {
  if (on) return true;
  for (const fn of busy) {
    try {
      if (fn()) return true;
    } catch {}
  }
  return false;
}

/**
 * A socket that keeps coming back. o: { url, open?(), close?(), message(m) }. → { send(m) → went out?, ready, connect() }.
 * A drop tries again at once, then after 0.6, 1.2, 2.4 and every 3 s; the network back or the tab in view again tries now.
 * With `quiet`, a socket that says nothing for that many ms while a game is on (a phone's network changed under it) is
 * opened afresh (a game whose server talks all the time).
 */
export function keepAlive(o) {
  let ws = null, tries = 0, timer = 0, heard = 0, dead = false;
  const open = () => ws && ws.readyState <= 1;
  function connect() {
    clearTimeout(timer);
    if (dead || open()) return;
    const w = (ws = new WebSocket(cupUrl(o.url)));
    heard = Date.now();
    w.onopen = () => w === ws && ((tries = 0), (heard = Date.now()), o.open?.());
    w.onmessage = (e) => {
      if (w !== ws) return;
      heard = Date.now();
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      o.message(m);
    };
    w.onclose = () => w === ws && gone();
  }
  function gone() {
    ws = null;
    o.close?.();
    clearTimeout(timer);
    timer = setTimeout(connect, tries ? Math.min(3000, 300 * 2 ** tries) : 60);
    tries++;
  }
  const now = () => {
    if (!open()) connect();
  };
  addEventListener("online", now);
  document.addEventListener("visibilitychange", () => document.hidden || now());
  setInterval(() => {
    if (!on || document.hidden || ws?.readyState !== 1 || !o.quiet || (holdNow && !holdNow.off) || Date.now() - heard < o.quiet) return;
    const w = ws;
    gone(); // (it never says it closed: this page is done waiting for it)
    w.close();
  }, 1000);
  if (o.url.includes("/tournaments")) connect();
  else whenUp(connect);
  return {
    connect: now,
    /** Done with it: closed, and it stays closed. */
    stop() {
      const w = ws;
      ws = null;
      dead = true;
      clearTimeout(timer);
      w?.close();
    },
    send: (m) => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true),
    get ready() {
      return ws?.readyState === 1;
    },
    /** A stalled link: what was sent is still waiting here, so a position would only queue behind older ones. */
    get backed() {
      return (ws?.bufferedAmount ?? 0) > 8192;
    },
  };
}

const css = () => {
  if (document.getElementById("rejoin-css")) return;
  const st = document.createElement("style");
  st.id = "rejoin-css";
  st.textContent = `
.rj-hold { position: fixed; left: 50%; top: 30%; transform: translate(-50%, -50%); z-index: 60; display: grid; gap: 0.2rem; justify-items: center; text-align: center; max-width: min(26rem, calc(100vw - 2rem)); padding: 0.9rem 1.5rem; border-radius: 1.2rem; border: 2px solid #9ee81f; background: rgba(8, 20, 10, 0.92); color: #fff; font-weight: 800; pointer-events: none; }
.rj-hold[hidden] { display: none; }
.rj-hold b { font-size: max(var(--text-floor, 14px), 1.15rem); color: #fff; }
.rj-hold b.n { font-size: max(var(--text-floor, 14px), 3rem); line-height: 1; color: #c6f000; }
.rj-hold span { font-size: max(var(--text-floor, 14px), 0.95rem); color: #e8f5e0; font-weight: 700; }
.rj-bar { position: fixed; left: 50%; bottom: calc(env(safe-area-inset-bottom, 0px) + 5.2rem); transform: translateX(-50%); z-index: 400; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem 0.7rem; align-items: center; width: max-content; max-width: calc(100vw - 1.5rem); padding: 0.6rem 0.7rem 0.6rem 1rem; border-radius: 1.4rem; border: 2px solid #9ee81f; background: rgba(8, 20, 10, 0.96); color: #fff; font-weight: 800; font-size: max(var(--text-floor, 14px), 1rem); box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45); }
@media (min-width: 900px) { .rj-bar.up { top: 1rem; bottom: auto; } } /* (a lobby's buttons are at its foot) */
html:has(.meta-menu.open, .meta-sheet.open, .sheet.open, .pm-panel:not([hidden])) .rj-bar { display: none; } /* (back when the Menu or a sheet closes) */
.rj-bar .rj-go { padding: 0.55rem 1.1rem; border-radius: 999px; border: 0; background: linear-gradient(180deg, #c6f000, #7fce12); color: #10200a; font: inherit; font-weight: 900; cursor: pointer; text-decoration: none; min-height: 44px; display: inline-flex; align-items: center; }
.rj-bar .rj-no { min-width: 44px; min-height: 44px; border-radius: 999px; border: 2px solid rgba(255, 255, 255, 0.55); background: transparent; color: #fff; font: inherit; cursor: pointer; }
.rj-bar .rj-go:focus-visible, .rj-bar .rj-no:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }`;
  document.head.append(st);
};

const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
let card = null, holdNow = null, holdT = 0;
/**
 * The game stands still: hold is the server's { for: [names], ms? } (waiting for them, ms of it left) or { ms } (on again in
 * that long); "off" is this page's own connection; null is nothing (the game's on).
 */
export function holdCard(hold) {
  holdNow = hold ? (hold === "off" ? { off: true } : { ...hold, till: hold.ms != null ? performance.now() + hold.ms : null }) : null;
  clearInterval(holdT);
  if (!holdNow) return void (card && (card.hidden = true));
  css();
  if (!card) {
    card = document.createElement("div");
    card.className = "rj-hold";
    card.setAttribute("role", "status");
    document.body.append(card);
  }
  const draw = () => {
    const h = holdNow;
    if (!h) return;
    const left = h.till == null ? null : Math.ceil((h.till - performance.now()) / 1000), row = (tag, text, cls = "") => Object.assign(document.createElement(tag), { textContent: text, className: cls });
    const said = h.off ? "off" : `${h.for?.join() ?? ""}${left}`;
    if (card.dataset.said === said && !card.hidden) return;
    card.dataset.said = said;
    card.hidden = false;
    if (h.off) card.replaceChildren(row("b", "Reconnecting…"), row("span", "Your place is kept."));
    else if (h.for) card.replaceChildren(row("b", `Waiting for ${list(h.for.length ? h.for : ["everyone"])} to get back`), row("span", left > 0 ? `The game stands still · up to ${left} s` : "The game stands still."));
    else if (left > 0) card.replaceChildren(row("span", "Back on in"), row("b", String(left), "n"));
    else card.hidden = true;
  };
  card.dataset.said = "";
  draw();
  holdT = setInterval(draw, 200);
}

// --- the bar, on every page that isn't the game's own ---------------------------------------------------------------------
let bar = null, off = new Set();
const same = (href) => href.split(/[?#]/)[0] === location.pathname;
function drawBar(g) {
  if (!g || same(g.href) || cupHere() || isPlaying() || off.has(g.code)) return void (bar?.remove(), (bar = null));
  if (bar?.dataset.code === g.code) return;
  css();
  bar?.remove();
  bar = document.createElement("div");
  bar.className = `rj-bar${document.querySelector("#sports, #racing, #skiing, #surfing, #climbing, #golf") ? " up" : ""}`;
  bar.dataset.code = g.code;
  bar.setAttribute("role", "status");
  const text = Object.assign(document.createElement("span"), { textContent: `${g.emoji} Your ${g.name} is still on` });
  const go = Object.assign(document.createElement("a"), { className: "rj-go", href: `${g.href}${NET ? `&${NET.slice(1)}` : ""}`, textContent: "Rejoin" });
  const no = Object.assign(document.createElement("button"), { type: "button", className: "rj-no", textContent: "✕" });
  no.dataset.tip = "Not now: hide this until the page is opened again";
  no.setAttribute("aria-label", "Not now: hide this");
  no.addEventListener("click", () => (off.add(g.code), bar?.remove(), (bar = null)));
  go.addEventListener("click", () => window.SendyPad?.hop?.()); // (straight in: no launch pad on the way)
  bar.append(text, go, no);
  document.body.append(bar);
}
async function ask() {
  if (document.hidden || isPlaying()) return isPlaying() && drawBar(null);
  try {
    const r = await fetch(`/api/rh/meta/mygame${NET}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ games: all().map(({ game, code, seat, token }) => ({ game, code, seat, token })) }) });
    if (!r.ok) return;
    const j = await r.json();
    for (const g of all()) if (j.over?.includes(g.code)) dropGame(g.game, g.code);
    drawBar(j.game ?? null);
  } catch {}
}
let asking = 0;
/** Every page: is a game of yours still on somewhere else? Asked on opening it, when it comes back into view, and now and then. */
export function watchGames() {
  if (asking) return;
  asking = setInterval(ask, EVERY_MS);
  setTimeout(ask, 1200);
  document.addEventListener("visibilitychange", () => document.hidden || ask());
}
if (PAGE) watchGames();
if (PAGE && cupHere()) import("../party/cup.js").then((m) => m.showCup()).catch((e) => console.error("tournament:", e));
