// "Still playing?" in VR (idle.js says when), and what the page says once VR has ended by itself: why, and the way back in.
import { h, toast } from "../ui.js";

/** The card before you, with the seconds left. yes(): its button. */
export function createAsks({ yes }) {
  let card = null, n = null, was = -1;
  return {
    get up() {
      return Boolean(card);
    },
    /** left: s; bare: no controller in your hands. */
    show(left, bare = false) {
      if (!card) {
        n = h("b.vs-left");
        const ok = h("button.vs-yes", { type: "button", "data-tip": "Stay in VR and play on", onclick: yes }, "Yes, keep playing");
        card = h("div.vr-still", { role: "dialog", "aria-label": "Still playing?" }, h("b.vs-ask", "Still playing?"), h("p", "VR closes in ", n), ok, h("small", bare ? "Or just look around" : "Any button works"));
        document.body.append(card);
        was = -1;
      }
      if (left !== was) n.textContent = `${(was = left)} s`;
    },
    close() {
      card?.remove();
      card = n = null;
    },
  };
}

const WHY = {
  idle: "Nobody was playing, so VR closed.",
  away: "VR closed while you were away.",
  stuck: "Your headset stopped showing VR, so we closed it.",
};
/** On the page, until it's answered: nobody may be there to read it yet. */
export const sayWhy = (why, enter) =>
  toast(h("div.vr-back", h("span", `${WHY[why] ?? WHY.away} Your world is right here.`), h("button.btn.btn-primary", { type: "button", "data-tip": "Step back inside, in your headset", onclick: () => enter() }, "🥽 Back into VR")));
