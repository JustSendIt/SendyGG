// The Support page (/support, public/sendsupport/index.html): everyone's feedback, and the ways to give some. The form
// and Sendy are the same pair that floats on every other page (widget.js).
import { mountBoard } from "./board.js";
import { style } from "./kit.js";
import { mountSupport, openSupport, openSendy } from "./widget.js";

style();
mountSupport();
const board = mountBoard(document.querySelector("#board"), { onNew: () => openSupport() });
document.querySelector("#give").addEventListener("click", () => openSupport());
document.querySelector("#ask").addEventListener("click", () => openSendy());
addEventListener("support:posted", (e) => {
  if (e.detail?.id) history.replaceState(null, "", `${location.pathname}#c${e.detail.id}`);
  board.reload();
});
