// Ask Sendy: the little chat beside the Support button, on every page. He answers questions about the game from what
// the game itself says (POST /api/rh/meta/guide, game/meta/guide.mjs); what he doesn't know he says so, and shows you
// the 🛟 Support button next to him. What you ask stays in this tab: the server keeps none of it.
import { api, el, keep } from "./kit.js";
import { pageWord } from "./where.js";

const LOG = "sg.chat"; // this tab's talk: [{ q, a, known, links }]
const HELLO = "Hey fren! I'm Sendy. Ask me anything about the game.";
/** What to ask, where you are. */
const ASKS = {
  golf: ["How do I play golf?", "How do I play with friends?"],
  racing: ["How do I race?", "How do I join a party?"],
  surfing: ["How do I surf a heat?", "How do I join a party?"],
  climbing: ["How do I climb a wall?", "How do I join a party?"],
  tournaments: ["How do tournaments work?", "How do I join a party?"],
  colosseum: ["How do I fight?", "How do I join a party?"],
  citadel: ["What is the Sendlands?", "How do I fight?"],
  kingdomrealm: ["What is the Kingdom Realm?", "How do I farm?"],
  worlds: ["How do I build my own world?", "How do I publish my world?"],
  bowling: ["How do I bowl?", "How do I join a party?"],
  basketball: ["How do I shoot in basketball?", "How do I join a party?"],
  support: ["How does Support work?", "How do I play?"],
  "": ["How do I play?", "How do I get a Sendling?", "How do I sign up?"],
  world: ["How do I fly?", "Where do I go first?", "How do I ride a jet ski?"],
};

/**
 * The chat. `onSupport(question)` opens the feedback form (with what they asked, when he didn't know); `act(name)` plays
 * one of Sendy's moves; `point(on)` lights the Support button beside him. Returns { el, focus(), ask(q) }.
 */
export function sendyChat({ onSupport, act = () => {}, point = () => {} }) {
  const S = { turns: keep.get(LOG, sessionStorage) ?? [], busy: false, last: "" };
  const log = el("div", { class: "sg-log", role: "log", "aria-live": "polite", "aria-label": "Your talk with Sendy", tabindex: "0" });
  const bubble = (who, text, ...more) => el("div", { class: `sg-msg sg-${who}` }, who === "me" ? el("span", { class: "sg-vh" }, "You: ") : el("span", { class: "sg-vh" }, "Sendy: "), el("span", { class: "sg-words" }, text), ...more);
  const answer = (t) =>
    bubble(
      "him",
      t.a,
      t.known === "no" || t.links?.length
        ? el(
            "div",
            { class: "sg-links" },
            t.known === "no" ? el("button", { type: "button", class: "sg-go sg-ask-support", "data-tip": "Ask the team and the other players", onclick: () => onSupport(t.q) }, "🛟 Ask on Support") : null,
            ...(t.links ?? []).map((l) => el("a", { class: "sg-mini", href: l.path, "data-tip": l.label }, `${l.icon ? `${l.icon} ` : ""}${l.label}`)),
            t.known === "maybe" ? el("button", { type: "button", class: "sg-mini", "data-tip": "Ask the team and the other players", onclick: () => onSupport(t.q) }, "🛟 Ask on Support") : null,
          )
        : null,
    );
  const bottom = () => requestAnimationFrame(() => (log.scrollTop = log.scrollHeight));
  const chips = el("div", { class: "sg-chips" });
  function paintChips() {
    const word = pageWord();
    const list = S.turns.length ? [] : (ASKS[word] ?? ASKS[/world$/.test(word) ? "world" : ""]);
    chips.replaceChildren(...list.map((q) => el("button", { type: "button", class: "sg-chip", "data-tip": "Ask Sendy this", onclick: () => ask(q) }, q)));
    chips.hidden = !list.length;
  }
  function paint() {
    log.replaceChildren(bubble("him", HELLO), ...S.turns.flatMap((t) => [bubble("me", t.q), answer(t)]));
    paintChips();
    bottom();
  }
  const input = el("input", { class: "sg-q", type: "text", maxlength: "400", placeholder: "Ask Sendy…", "aria-label": "Ask Sendy a question", autocomplete: "off", enterkeyhint: "send" });
  const form = el("form", { class: "sg-asker", onsubmit: (e) => { e.preventDefault(); ask(input.value); } }, input, el("button", { type: "submit", class: "sg-send", "aria-label": "Ask", "data-tip": "Ask Sendy" }, "➤"));
  async function ask(q) {
    q = String(q ?? "").trim();
    if (!q || S.busy) return;
    S.busy = true;
    point(false);
    input.value = "";
    chips.hidden = true;
    const wait = bubble("him", "");
    wait.classList.add("sg-wait");
    wait.querySelector(".sg-words").append(el("i"), el("i"), el("i"));
    log.append(bubble("me", q), wait);
    bottom();
    let t;
    try {
      const r = await api("guide", { q, prev: S.last, where: pageWord() });
      t = { q, a: r.answer, known: r.known, links: r.links };
      S.last = q;
      act(r.known === "no" ? "point" : r.known === "maybe" ? "peek" : ["wink", "cheer", "grin", "vee"][S.turns.length % 4]);
    } catch (e) {
      t = { q, a: e.status === 429 ? e.message : "I can't reach my notes right now. Try me again in a moment, or use 🛟 Support beside me.", known: e.status === 429 ? "yes" : "no", links: [], failed: true };
    }
    S.busy = false;
    if (!t.failed) {
      S.turns = [...S.turns, t].slice(-12);
      keep.set(LOG, S.turns, sessionStorage);
    }
    wait.replaceWith(answer(t));
    point(t.known === "no");
    bottom();
  }
  paint();
  return {
    el: el("div", { class: "sg-chat" }, log, chips, form),
    focus: () => input.focus({ preventScroll: true }),
    ask,
    shown: bottom,
  };
}
