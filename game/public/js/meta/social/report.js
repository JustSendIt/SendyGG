// A player reports another to the moderators: the 🚩 on a chat line (the open history, and the Menu's chat) and on a
// player's row in Chat, Frens & NPCs. One short question (what for), one message to the world
// ({ t: "report", id: <their socket id>, why }), and the answer in words: "Reported. A moderator will look." The
// server judges everything (who may report, how often, what a moderator reads: meta/reports.mjs); a report punishes
// nobody by itself. A guest is told how to get an account. Typed, it is `/report #<Send ID> [reason]` in the chat.
//
// No page imports here (the words only), so the sending and the answers are tested without a browser.
import { SIGN_UP, SIGN_UP_LABEL, SIGN_UP_TIP } from "../../engine/guest-words.js";

/** The reasons the server knows, with the words on their buttons. */
export const REPORT_WHY = [
  ["abuse", "Abuse", "Insults, threats, hate or harassment"],
  ["spam", "Spam", "The same thing over and over, or adverts"],
  ["cheat", "Cheating", "Scores or moves that can't be real"],
  ["other", "Something else", "Anything else a moderator should look at"],
];
export const REPORT_DONE = "Reported. A moderator will look.";
export const REPORT_GUEST = `${SIGN_UP} to report`;
export const REPORT_OFFLINE = "The world isn't connected right now: your report wasn't sent. It reconnects by itself.";
export const REPORT_SILENT = "The world didn't answer: try again in a moment.";
export const REPORT_WAIT_MS = 8000;

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const btn = (cls, text, tip, onclick) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.setAttribute("data-tip", tip);
  b.addEventListener("click", onclick);
  return b;
};

/**
 * `send(m)`: the world's link (false when it is down). `who()`: { guest } as the world sees this player.
 * `isGuest()`: no account at all (so: sign up), against signed out (so: sign in). `signUp()`: the one way in.
 */
export function createReports({ send, who, isGuest = () => true, signUp = () => {}, wait = REPORT_WAIT_MS }) {
  const waiting = new Map(); // their socket id → the reports of them that wait for the world's answer

  /** Sends the report; settles with the world's answer ({ merged }), or rejects with its refusal in words. */
  function file(id, why) {
    return new Promise((ok, fail) => {
      if (!send({ t: "report", id, why })) return fail(new Error(REPORT_OFFLINE));
      const set = waiting.get(id) ?? waiting.set(id, new Set()).get(id);
      const w = { ok, fail };
      set.add(w);
      const t = setTimeout(() => set.delete(w) && fail(new Error(REPORT_SILENT)), wait);
      t.unref?.();
    });
  }
  /** The world's { t: "reported", id }: true when a report here waited for it. */
  function heard(m) {
    const set = waiting.get(Number(m?.id));
    if (!set?.size) return false;
    for (const w of [...set]) set.delete(w), w.ok({ merged: Boolean(m.merged) });
    return true;
  }
  /** The world's refusal ({ t: "err", code: "report" | "guest", msg }; it names nobody, so it answers every report that waits): true when one did. */
  function refused(m) {
    if (m?.code !== "report" && m?.code !== "guest") return false;
    let any = false;
    for (const set of waiting.values()) for (const w of [...set]) set.delete(w), w.fail(new Error(m.msg || "The world said no to that report.")), (any = true);
    return any;
  }

  /** The question, for one player: what for? (A guest: how to get an account instead.) `onClose` after ✕. */
  function picker(id, name, { onClose } = {}) {
    const box = el("span", "meta-report");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `Report ${name}`);
    const close = btn("meta-report-x", "✕", "Close", () => (box.remove(), onClose?.()));
    close.setAttribute("aria-label", "Close");
    const say = (text, cls) => {
      const s = el("span", `meta-report-said${cls ? ` ${cls}` : ""}`, text);
      s.setAttribute("role", "status");
      box.replaceChildren(s);
    };
    if (who().guest) {
      // (no account: the one sign-up; an account that is signed out: sign in, the server says the same to both)
      if (isGuest()) box.append(el("span", "meta-report-q", `${REPORT_GUEST}:`), btn("btn btn-primary btn-sm", SIGN_UP_LABEL, SIGN_UP_TIP, signUp), close);
      else box.append(el("span", "meta-report-q", "Sign in to your Send ID to report a player."), close);
      return box;
    }
    box.append(
      el("span", "meta-report-q", `Report ${name} for:`),
      ...REPORT_WHY.map(([why, label, tip]) =>
        btn("chip btnlike meta-report-why", label, tip, () => {
          say("Sending…");
          file(id, why).then(
            () => say(REPORT_DONE, "is-ok"),
            (e) => say(e.message, "is-err"),
          );
        }),
      ),
      close,
    );
    return box;
  }

  /** A 🚩 for `name` (their socket id `id`): pressed, `toggle(button)` shows or hides the question. */
  function flag(id, name, cls = "meta-chat-flag") {
    const b = el("button", cls, "🚩");
    b.type = "button";
    b.dataset.report = String(id);
    b.dataset.name = name;
    const tip = who().guest && isGuest() ? REPORT_GUEST : `Report ${name} to the moderators`;
    b.setAttribute("data-tip", tip);
    b.setAttribute("aria-label", tip);
    b.setAttribute("aria-expanded", "false");
    return b;
  }

  /** A log of chat lines (the dock's, or a copy of it): its 🚩s open the question inside their own line. */
  function wire(logEl) {
    logEl.addEventListener("click", (e) => {
      const b = e.target.closest?.("button[data-report]");
      if (!b || !logEl.contains(b)) return;
      e.preventDefault();
      const line = b.closest(".meta-chat-line") ?? b.parentElement;
      const open = line.querySelector(".meta-report");
      b.setAttribute("aria-expanded", String(!open));
      if (open) return void open.remove();
      line.append(picker(Number(b.dataset.report), b.dataset.name || "this player", { onClose: () => (b.setAttribute("aria-expanded", "false"), b.focus()) }));
      line.querySelector(".meta-report button")?.focus();
    });
  }

  return { file, heard, refused, picker, flag, wire };
}
