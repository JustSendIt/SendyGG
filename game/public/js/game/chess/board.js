// Send Chess's free board (the Send Arcade's ♟️ tab: game/play/arcade.js): play Sendy, or two of you on one screen. It's
// practice: no Send Power, nothing sent, the game kept in this browser. SendRH.com's Send Chess, member against member
// for Send Power, is a link away. The rules are SendRH.com's own (./rules.js); Sendy's moves are ./bot.js's.
//   chessTable()  → { el, board, stop }
// Tap a piece, then where it goes (the dots); or the arrow keys and Enter. Every square is a button that says what
// stands on it.
import { clear, h } from "../../ui.js";
import { inCheck, legal, sqName, uci } from "./rules.js";
import { over, play, replay } from "./game.js";
import { LEVELS, pick } from "./bot.js";

const KEY = "arcade.chess:v1";
const SHAPE = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const PIECE = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const TEXT = "︎"; // (drawn as text, in our colours, never as an emoji)
const colourOf = (p) => (p === p.toUpperCase() ? "w" : "b");
const nameOf = (p) => `${colourOf(p) === "w" ? "white" : "black"} ${PIECE[p.toLowerCase()]}`;

export function chessTable() {
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {
      return {};
    }
  })();
  let level = LEVELS[saved.level] ? saved.level : "gentle";
  let side = ["w", "b", "two"].includes(saved.side) ? saved.side : "w";
  let G = replay(saved.moves), from = -1, thinking = 0, at = 60, stopped = false, promo = null;
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ moves: G.moves.join(" "), level, side }));
    } catch {}
  };
  const mine = () => side === "two" || G.pos.turn === side;
  const flipped = () => side === "b";

  const status = h("p.pl-chess-status", { role: "status", "aria-live": "polite" });
  const sheet = h("ol.pl-chess-sheet", { "aria-label": "The moves so far", tabindex: "0" });
  const choose = h("div.pl-chess-promo", { role: "group", "aria-label": "What the pawn becomes" });
  const cells = Array.from({ length: 64 }, (_, i) => h("button.pl-chess-sq", { type: "button", tabindex: "-1", "data-tip": `${sqName(i)}: tap a piece, then where it goes`, onclick: () => tap(i), onfocus: () => (at = i) }));
  // (a pointer over a square shows no tip: the bubble would cover the square above)
  const board = h("div.pl-chess-board", { role: "group", "aria-label": "Chess board", onkeydown: (e) => keys(e), onpointerover: (e) => e.stopPropagation() });

  function layout() {
    clear(board, flipped() ? [...cells].reverse() : cells);
  }
  function draw() {
    const end = over(G), moves = from >= 0 ? legal(G.pos).filter((m) => m.from === from) : [];
    const check = inCheck(G.pos) ? G.pos.b.indexOf(G.pos.turn === "w" ? "K" : "k") : -1;
    cells.forEach((c, i) => {
      const p = G.pos.b[i], to = moves.some((m) => m.to === i);
      c.className = `pl-chess-sq ${((i >> 3) + (i & 7)) % 2 ? "is-dark" : "is-light"}${p ? ` has-${colourOf(p)}` : ""}${i === from ? " is-from" : ""}${to ? (p ? " is-take" : " is-to") : ""}${G.last && (G.last.from === i || G.last.to === i) ? " is-last" : ""}${i === check ? " is-check" : ""}`;
      c.textContent = p ? SHAPE[p.toLowerCase()] + TEXT : "";
      c.setAttribute("aria-label", `${sqName(i)}${p ? `, ${nameOf(p)}` : ""}${i === from ? ", picked up" : to ? (p ? ", can be taken" : ", can go here") : ""}`);
      c.tabIndex = i === at ? 0 : -1;
    });
    const rows = [];
    for (let i = 0; i < G.sans.length; i += 2) rows.push(h("li", G.sans[i], " ", G.sans[i + 1] ?? ""));
    clear(sheet, rows);
    sheet.scrollTop = sheet.scrollHeight;
    const who = side === "two" ? (G.pos.turn === "w" ? "White" : "Black") : null;
    status.textContent = end
      ? { mate: side === "two" ? `Checkmate! ${end.winner === "w" ? "White" : "Black"} takes it.` : end.winner === side ? "Checkmate! You caught Sendy's king. 🚀" : "Checkmate: Sendy caught your king. Another game?", stalemate: "Stalemate: no moves left, so it's a draw.", material: "A draw: too few pieces left to checkmate.", threefold: "A draw: the same position three times.", fifty: "A draw: fifty moves with nothing taken." }[end.kind]
      : thinking ? "Sendy is thinking…" : `${check >= 0 ? "Check! " : ""}${who ? `${who} to move.` : "Your move."}`;
    for (const [k, b] of Object.entries(sides)) b.setAttribute("aria-pressed", String(k === side));
    for (const [k, b] of Object.entries(levels)) b.setAttribute("aria-pressed", String(k === level)), (b.hidden = side === "two");
    undoB.disabled = thinking > 0 || G.moves.length < (side === "b" ? 2 : 1);
  }
  function tap(i) {
    if (promo) (clear(choose), (promo = null));
    if (thinking || over(G) || !mine()) return;
    const p = G.pos.b[i];
    if (from >= 0 && i !== from) {
      const ms = legal(G.pos).filter((m) => m.from === from && m.to === i);
      if (ms.length > 1) return ask(ms);
      if (ms.length) return go(uci(ms[0]));
    }
    from = i !== from && p && colourOf(p) === G.pos.turn ? i : -1;
    draw();
  }
  function ask(ms) {
    promo = ms;
    clear(choose, h("span", "It becomes a…"), ms.map((m) => h("button.btn.btn-ghost", { type: "button", "data-tip": `The pawn becomes a ${PIECE[m.promo]}`, onclick: () => (clear(choose), (promo = null), go(uci(m))) }, h("span", { "aria-hidden": "true" }, SHAPE[m.promo] + TEXT), ` ${PIECE[m.promo]}`)));
    choose.querySelector("button")?.focus();
  }
  function go(text) {
    const to = text.slice(2, 4);
    from = -1;
    if (!play(G, text)) return draw();
    at = cells.findIndex((_, i) => sqName(i) === to);
    save();
    draw();
    reply();
  }
  /** Sendy's move, a moment after yours. */
  function reply() {
    if (stopped || side === "two" || mine() || over(G)) return;
    const t = (thinking = thinking + 1);
    draw();
    setTimeout(() => {
      if (stopped || t !== thinking) return;
      const m = pick(G.pos, level);
      thinking = 0;
      if (m) play(G, uci(m)), save();
      draw();
    }, 420);
  }
  function keys(e) {
    const turn = flipped() ? -1 : 1, d = { ArrowLeft: -turn, ArrowRight: turn, ArrowUp: -8 * turn, ArrowDown: 8 * turn }[e.key];
    if (e.key === "Escape" && from >= 0) return e.stopPropagation(), (from = -1), draw();
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const n = at + d;
    if (n < 0 || n > 63 || (Math.abs(d) === 1 && n >> 3 !== at >> 3)) return;
    cells[at].tabIndex = -1;
    at = n;
    cells[at].tabIndex = 0;
    cells[at].focus();
  }
  function fresh() {
    thinking = 0;
    from = -1;
    promo = null;
    clear(choose);
    G = replay("");
    at = flipped() ? 4 : 60;
    save();
    layout();
    draw();
    reply();
  }
  const toggle = (label, tip, on) => h("button.chip.btnlike", { type: "button", "aria-pressed": "false", "data-tip": tip, onclick: on }, label);
  const sides = {
    w: toggle("You: white", "A new game: you play white and move first", () => ((side = "w"), fresh())),
    b: toggle("You: black", "A new game: you play black, and Sendy moves first", () => ((side = "b"), fresh())),
    two: toggle("Two players", "A new game for two of you on this screen", () => ((side = "two"), fresh())),
  };
  const levels = Object.fromEntries(Object.entries(LEVELS).map(([k, L]) => [k, toggle(L.name, `Sendy plays ${L.name.toLowerCase()} from its next move`, () => ((level = k), save(), draw()))]));
  const undoB = h("button.btn.btn-ghost", { type: "button", "data-tip": "Takes back your last move (and Sendy's reply)", onclick: () => {
    if (thinking) return;
    const n = side === "two" ? 1 : G.pos.turn === side ? 2 : 1;
    G = replay(G.moves.slice(0, Math.max(0, G.moves.length - n)).join(" "));
    from = -1;
    save();
    draw();
    reply();
  } }, "↩ Undo");
  const newB = h("button.btn.btn-primary", { type: "button", "data-tip": "Sets the board up again", onclick: fresh }, "New game");

  layout();
  draw();
  if (!mine()) reply();
  const el = h("div.pl-chess", h("div.pl-chess-table", board, choose), h("div.pl-chess-side", status, h("div.pl-chess-row", { role: "group", "aria-label": "Who plays" }, Object.values(sides)), h("div.pl-chess-row", { role: "group", "aria-label": "How Sendy plays" }, Object.values(levels)), sheet, h("div.pl-chess-row", newB, undoB)));
  return { el, board, stop: () => (stopped = true) };
}
