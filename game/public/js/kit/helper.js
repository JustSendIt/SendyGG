// Ask Sendy (game/KIT.md "Ask Sendy"): a chat with Sendy, the World Kit's building helper, beside the editor. The
// server answers (meta/kitbrain.mjs: Claude with the kit's own knowledge and the world being edited as data, or the
// offline guide), and an answer can point at a tab, the walkthrough or a piece: a button the player may press, which
// only opens that panel. Sendy is read-only: nothing here changes the world. Every word is drawn as text.
import { el } from "./ui.js";
import { nameOf } from "./catalogue.js";

const SUGGEST = ["How do I add a quest step?", "How do I make it snow?", "How do links work?", "Can my world give players XP?", "How do I publish my world?"];
const TAB_NAMES = { add: "the Add tab", piece: "the Piece tab", islands: "the Islands tab", quest: "the Quest tab", world: "the World tab", diamond: "the Diamond tab", survey: "the walkthrough" };
const log = []; // this page's chat ({ who, text, open, piece, note }), kept while the page is open

/** Opens (or closes, if open) the helper. `editor`: editor.js's api (doc, open, survey). */
export function toggleHelper({ kit, editor }) {
  const was = kit.ui.root.querySelector(".kit-helper");
  if (was) return void was.remove();
  const panel = el("section.kit-helper");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Ask Sendy, your building helper");
  const x = el("button.kit-ed-btn", "✕");
  x.type = "button";
  x.title = "Close";
  x.setAttribute("aria-label", "Close the helper");
  x.onclick = () => panel.remove();
  const list = el("div.kit-helper-log");
  list.setAttribute("aria-live", "polite");
  const input = el("textarea.kit-helper-in");
  input.rows = 2;
  input.maxLength = 500;
  input.placeholder = "Ask anything about building your world";
  input.setAttribute("aria-label", "Your question for Sendy");
  const send = el("button.kit-ed-btn.is-primary", "Ask");
  send.type = "button";
  const chips = el("div.kit-helper-chips");
  panel.append(el("div.kit-helper-head", null, [el("b", "💬 Sendy, your building helper"), x]), list, chips, el("div.kit-helper-row", null, [input, send]), el("small.kit-helper-foot", "Sendy explains and suggests; only you change your world."));
  kit.ui.root.append(panel);
  // on a phone it's over the world's top: never over the editor's sheet under it (folded or not)
  const fit = () => {
    if (!panel.isConnected) return void removeEventListener("resize", fit);
    if (!matchMedia("(max-width: 700px)").matches) return void (panel.style.maxHeight = "");
    const ed = kit.ui.root.querySelector(".kit-editor")?.getBoundingClientRect();
    const room = ed && ed.height ? ed.top - panel.getBoundingClientRect().top - 8 : innerHeight * 0.38;
    panel.style.maxHeight = `${Math.max(150, Math.round(room))}px`;
  };
  addEventListener("resize", fit);

  const bubble = (m) => {
    const b = el(`div.kit-helper-msg.is-${m.who}`, null, [el("p", m.text)]);
    if (m.who === "sendy" && (m.open !== "none" || m.piece)) {
      const go = el("button.kit-ed-btn", m.piece ? `Find ${nameOf(...splitPiece(m.piece))} in the palette` : `Open ${TAB_NAMES[m.open]}`);
      go.type = "button";
      go.onclick = () => (m.piece ? editor.open({ piece: m.piece }) : m.open === "survey" ? editor.survey() : editor.open({ tab: m.open }));
      b.append(go);
    }
    if (m.note && log.find((x) => x.note === m.note) === m) b.append(el("small", m.note)); // (said once)
    return b;
  };
  const draw = () => {
    list.replaceChildren(...(log.length ? log.map(bubble) : [bubble({ who: "sendy", text: "gm! I'm Sendy, your building helper. Ask me how anything in the World Kit works, or what to try next.", open: "none", piece: "" })]));
    fit();
    list.scrollTop = list.scrollHeight;
    chips.replaceChildren(
      ...(log.length > 2
        ? []
        : SUGGEST.map((q) => {
            const c = el("button.kit-chip", q);
            c.type = "button";
            c.onclick = () => ask(q);
            return c;
          })),
    );
  };
  let busy = false;
  async function ask(q) {
    q = String(q ?? input.value).trim();
    if (!q || busy) return;
    busy = true;
    send.disabled = true;
    input.value = "";
    log.push({ who: "you", text: q });
    const wait = { who: "sendy", text: "…", open: "none", piece: "" };
    log.push(wait);
    draw();
    const { kitPost } = await import("./editor.js");
    const r = await kitPost({ op: "ask", question: q, doc: editor.doc });
    log.pop();
    log.push(r.ok ? { who: "sendy", text: r.answer, open: r.open ?? "none", piece: r.piece ?? "", note: r.brain === "offline" ? r.note : null } : { who: "sendy", text: r.error ?? "I couldn't hear you just then: try again.", open: "none", piece: "" });
    busy = false;
    send.disabled = false;
    draw();
    input.focus({ preventScroll: true });
  }
  send.onclick = () => ask();
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // (typing here never moves your Sendling or the editor)
    if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), ask());
    if (e.key === "Escape") panel.remove();
  });
  draw();
  input.focus({ preventScroll: true });
}
const splitPiece = (p) => {
  const i = p.indexOf(":");
  return [p.slice(0, i), p.slice(i + 1)];
};
