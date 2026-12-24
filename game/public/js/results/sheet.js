// The results screen every game shows when one ends (owner, 2026-12-06): one sheet for all of them, each game filling it
// with its own numbers (games.js turns each game's end into these rows).
// - Its winners first, then everyone else in order (rank.js orderRows), each with their Sendling's face (faces.js), their
//   @handle, the game's own result (a score and scorecard, strokes to par, a race time and its laps, rounds and KOs)
//   and the XP the server gave them for it.
// - The party's stakes, when it played for them: the pot, who was paid what or every stake back, from the server's
//   settlement only (rank.js stakesSummary: "settling…" until the diamond has done it). setStakes() updates it.
// - Play again, Back to the ready room, Share, Leave: each only when the game gives it.
// - Sendy celebrates the player's own result over it, once, for every game (engine/celebrate.js; rank.js
//   celebrationOf): a win, a podium place or a round finished alone is a skippable cut scene, anything else a small
//   "good game". `celebrate: false` leaves it out.
// It reads at 390 wide: one column, the detail under each row, the buttons wrapping.
//
//   const s = showResults({ emoji, title, sub, rows, order, solo, stakes, actions: { again, room, share, leave } })
//   s.setStakes(stakes)   s.close()
//   rows: [{ id, name, you, winner, place, npc, guest, look, color, main, detail, xp }]
import { h } from "../ui.js";
import { faceBox } from "./faces.js";
import { amountOf, celebrationOf, orderRows, stakesSummary } from "./rank.js";
import { celebrate } from "../engine/celebrate.js";
import { trapFocus } from "../engine/focus.js";
import { cupHere } from "../party/cuppass.js";

let open = null;

function css() {
  if (!document.querySelector('link[href="/css/results.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/results.css" }));
}

/** The text a Share sends: the game, its winners, your own line. */
export function shareText({ title, rows, url }) {
  const top = orderRows(rows).slice(0, 3).map((r) => `${r.rank}. ${r.name} ${r.main ?? ""}`.trim());
  return [title, ...top, url].filter(Boolean).join("\n");
}

/**
 * A game's board for the results sheet: `{ title, rows, empty }`, `rows` a list (or a promise of one) of
 * `{ name, value, you }`, at most 20 shown, scrolling inside the board. Its own "← Results" button for a narrow screen.
 */
function boardOf({ title = "🏆 The board", rows = [], empty = "Nobody on it yet: be the first." }) {
  const list = h("ol.rs-board-rows", { "aria-live": "polite" }, h("li.rs-board-wait", {}, "Loading the board…"));
  const back = h("button.rs-btn.rs-board-back", { type: "button", "data-tip": "Back to the results" }, "← Results");
  const el = h("aside.rs-board", { "aria-label": title }, h("h3", {}, title), list, back);
  Promise.resolve(rows)
    .then((rs) => list.replaceChildren(...(rs?.length ? rs.slice(0, 20).map((r, i) => h(`li${r.you ? ".you" : ""}`, {}, h("span.rs-board-rank", {}, String(i + 1)), h("b", {}, r.name ?? "Player"), h("span.rs-board-val", {}, r.value ?? ""))) : [h("li.rs-board-wait", {}, empty)])))
    .catch(() => list.replaceChildren(h("li.rs-board-wait", {}, "The board didn't load: it's in the lobby too.")));
  return { el, back };
}
export function showResults({ emoji = "🏁", title, sub = "", rows = [], stakes = null, actions = {}, note = "", order = "", solo = false, celebrate: cheer = true, board = null }) {
  css();
  open?.close();
  if (cupHere()) actions = { share: false }; // (a tournament's game: what's next is its card's, party/cup.js)
  const ordered = orderRows(rows);
  const stakesBox = h("div.rs-stakes", { role: "status", "aria-live": "polite" });
  let release = null; // (engine/focus.js: focus in the sheet, Tab kept inside, the page behind inert, focus back on close)
  const close = () => {
    el.remove();
    release?.();
    if (open === api) open = null;
  };
  const btn = (label, fn, primary = false, tip = "") => fn && h(`button.rs-btn${primary ? ".primary" : ""}`, { type: "button", "data-tip": tip || label, onclick: () => fn(api) }, label);
  const share = async () => {
    const text = shareText({ title: `${emoji} ${title}`, rows, url: location.href.split("#")[0] });
    try {
      if (navigator.share) await navigator.share({ title, text });
      else (await navigator.clipboard.writeText(text), (shareBtn.textContent = "Copied ✓"));
    } catch {}
  };
  const shareBtn = btn("Share", actions.share === false ? null : share, false, "Share the result");
  // the game's board: beside the results on a wide screen; on a narrow one behind its button, in the card's place
  const aside = board ? boardOf(board) : null;
  const boardBtn = aside && h("button.rs-btn.sm.rs-board-btn", { type: "button", "data-tip": "See the game's board", "aria-label": "See the board" }, "🏆 Board");
  if (aside) {
    boardBtn.onclick = () => (pair.classList.add("board-on"), aside.back.focus());
    aside.back.onclick = () => (pair.classList.remove("board-on"), boardBtn.focus());
  }
  const card = h(
      `div.rs-card${ordered.length > 6 ? ".many" : ""}`, // (a big line-up: two columns of rows on a wide screen)
      {},
      h("div.rs-head", {}, h("span.rs-emoji", { "aria-hidden": "true" }, emoji), h("div", {}, h("h2", {}, title), sub ? h("p.rs-sub", {}, sub) : ""), boardBtn ?? ""),
      h(
        "ol.rs-rows",
        {},
        ...ordered.map((r) =>
          h(
            `li.rs-row${r.winner ? ".won" : ""}${r.you ? ".you" : ""}`,
            { "aria-label": `${r.rank}. ${r.name}${r.winner ? ", a winner" : ""}${r.main ? `, ${r.main}` : ""}` },
            h("span.rs-rank", { "aria-hidden": "true" }, r.winner ? "🏆" : String(r.rank)),
            faceBox({ name: r.name, look: r.look, color: r.color }),
            h("span.rs-who", {}, h("b", {}, r.name), r.npc ? h("small", {}, "NPC") : r.guest ? h("small", {}, "guest") : r.you ? h("small", {}, "you") : ""),
            h("span.rs-main", {}, r.main ?? ""),
            r.xp ? h("span.rs-xp", { title: "Universe XP toward your level" }, `+${r.xp} XP`) : "",
            r.detail ? h("span.rs-detail", {}, r.detail) : "",
          ),
        ),
      ),
      stakesBox,
      note ? h("p.rs-note", {}, note) : "",
      h("div.rs-actions", {}, btn("Play again", actions.again, true, "Play this game again with the same party"), btn("Back to the ready room", actions.room, false, "Close the results and go back to your party's ready room"), shareBtn, btn("Leave", actions.leave, false, "Leave the game")),
    );
  const pair = h(`div.rs-pair${aside ? ".has-board" : ""}`, {}, card, aside?.el ?? "");
  const el = h("div.rs-sheet", { role: "dialog", "aria-modal": "true", "aria-label": `${title}: results` }, pair);
  const setStakes = (st) => {
    const s = stakesSummary(st);
    stakesBox.replaceChildren();
    stakesBox.hidden = !s;
    if (!s) return;
    stakesBox.append(
      h("b", {}, `${s.kind === "power" ? "⚡" : "💰"} ${s.line}`),
      ...s.paid.map((p) => h("span", {}, `${p.name} +${amountOf(s.kind, p.wei)}`)),
      ...s.back.map((p) => h("span", {}, `${p.name}: ${amountOf(s.kind, p.wei)} back`)),
      h("small", {}, s.kind === "power" ? "Send Power on SendRH.com." : "Practice money on the practice chain, paid to each player's ledger by the diamond's own escrow."),
    );
  };
  setStakes(stakes);
  document.body.append(el);
  release = trapFocus(el, { initial: ".rs-actions .rs-btn", onEscape: () => (actions.close ?? close)() });
  const api = { el, close, setStakes, rows: ordered };
  open = api;
  // Sendy's moment for your own result, over the sheet (the scene holds the focus the first button had, so the key that
  // skips it never presses Play again or Leave)
  const cel = cheer ? celebrationOf({ rows, sub, order, solo }) : null;
  if (cel) celebrate(cel);
  return api;
}
