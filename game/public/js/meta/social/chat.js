// Chat in the world (UNIVERSE.md §6): a small dock with the last lines, a
// history you can open and scroll, and a field that / or the 💬 Chat button
// opens (Enter sends, Esc closes; typing never moves you). The chat is the players': NPCs talk in speech
// bubbles over their heads and in their dialogue box, never here. The lines
// about you (where you are, the server's refusals of your line: too fast, too
// long, muted, the day's budget) land in the log, in words. Guests and read-only
// accounts see why they can't chat and what to do about it; a moderator's /mute
// and /unmute go through as typed.
//
// T toggles the chat: it folds the dock to a small 💬 pill that counts the
// lines you missed, and brings it back; on a touch screen the Hide button and
// the pill do the same, and this browser remembers the choice. T never does it
// while you type in a field (it's a letter there). The history scrolls by the wheel, a finger and
// PageUp/PageDown/Home/End (when it has focus); it never takes a movement key
// or a drag to look, and new lines don't move it while you read older ones
// ("↓ Latest" takes you back down).
//
// The dock also carries the world's notices: the guest banner (a guest's "Sign up
// free"; the ID Office only for an account with no Send ID yet), the link's state, and "you opened the world in another
// window". The banner and the dock share one column (.meta-social), so they
// never sit on each other.
import { SIGN_UP, SIGN_UP_LABEL, SIGN_UP_TIP, guestLine } from "../../engine/guest-words.js";
import { clockWords, nextReset } from "../../engine/dayclock.js";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = (cls, text, tip, onclick) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.setAttribute("data-tip", tip);
  b.addEventListener("click", onclick);
  return b;
};
const hue = (n) => (Math.imul(Number(n) || 7, 2654435761) >>> 0) % 360;
const CHAT_MAX_CLIENT = 200; // the server's limit (meta/text.mjs CHAT_MAX)
const KEEP = 150; // lines kept in the history
const FADE_MS = 15_000; // a collapsed dock's lines fade after this
const HIDE_KEY = "meta.chat.hidden"; // "1": this browser keeps the chat folded to its pill; "0": open (a phone starts folded)
const recall = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const remember = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
};
const reducedMotion = () => document.documentElement.classList.contains("motion-off") || Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export function createChat({ meta, layer, send, who, reports = null }) {
  const lines = [];
  const dock = el("div", "meta-chat");
  dock.dataset.state = "collapsed";
  const notice = el("div", "meta-notice");
  notice.hidden = true;
  const banner = el("div", "meta-guest");
  banner.hidden = true;
  const log = el("div", "meta-chat-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-label", "Chat and world messages");
  log.setAttribute("aria-live", "polite");
  const form = el("form", "meta-chat-form");
  form.hidden = true;
  const input = el("input", "meta-chat-input");
  input.type = "text";
  input.maxLength = CHAT_MAX_CLIENT;
  input.autocomplete = "off";
  input.spellcheck = true;
  input.enterKeyHint = "send";
  input.setAttribute("aria-label", "Chat message");
  const sendBtn = el("button", "meta-chat-send", "Send");
  sendBtn.type = "submit";
  sendBtn.setAttribute("data-tip", "Send to everyone here (Enter)");
  const count = el("small", "meta-chat-count");
  form.append(input, count, sendBtn);
  const why = el("div", "meta-chat-why");
  why.hidden = true;
  const toggle = button("meta-chat-toggle", "", "Say something to everyone here (/ opens the field)", () => (form.hidden ? open() : close()));
  toggle.innerHTML = `<span aria-hidden="true">💬</span> <b>Chat</b> <kbd>/</kbd>`;
  const here = el("span", "meta-chat-here");
  const expand = button("meta-chat-expand", "▴", "Show the chat history", (e) => {
    const on = dock.dataset.state !== "expanded";
    setExpanded(on);
    if (on && e.detail === 0) log.focus({ preventScroll: true }); // from the keyboard: PageUp/PageDown scroll it at once
  });
  expand.setAttribute("aria-expanded", "false");
  expand.setAttribute("aria-label", "Show the chat history"); // (its face is an arrow)
  // Hide: the dock folds to the pill (the pill or T brings it back)
  const hideBtn = button("meta-chat-hide", "", "Hide the chat (T; the 💬 pill or T brings it back)", (e) => setHidden(true, { focus: e.detail === 0 }));
  hideBtn.setAttribute("aria-label", "Hide the chat (T)");
  hideBtn.setAttribute("aria-keyshortcuts", "T");
  hideBtn.append(el("span", "meta-chat-hide-txt", "Hide"), el("kbd", "meta-chat-key", "T"));
  const bar = el("div", "meta-chat-bar");
  bar.append(toggle, here, expand, hideBtn);
  const unreadEl = el("b", "meta-chat-unread");
  unreadEl.hidden = true;
  const pill = button("meta-chat-pill", "", "Show the chat (T)", (e) => setHidden(false, { focus: e.detail === 0 }));
  pill.hidden = true;
  pill.setAttribute("aria-label", "Show the chat (T)");
  pill.setAttribute("aria-keyshortcuts", "T");
  pill.append(el("span", "meta-chat-pill-ico", "💬"), el("span", "meta-chat-pill-txt", "Chat"), unreadEl, el("kbd", "meta-chat-key", "T"));
  // the history's way back down when you've scrolled up to read
  const latest = button("meta-chat-latest", "↓ Latest", "Back to the newest lines", () => toBottom(true));
  latest.hidden = true;
  const logBox = el("div", "meta-chat-logbox");
  logBox.append(log, latest);
  dock.append(pill, logBox, why, form, bar);
  const col = el("div", "meta-social");
  col.append(banner, dock);
  layer.append(notice, col);
  // (a phone turned, a window pulled: the newest line stays in sight)
  if (globalThis.ResizeObserver) new ResizeObserver(() => dock.dataset.state !== "expanded" && (log.scrollTop = log.scrollHeight)).observe(log);

  function setExpanded(on) {
    if (on && hidden) setHidden(false);
    dock.dataset.state = on ? "expanded" : "collapsed";
    expand.textContent = on ? "▾" : "▴";
    expand.setAttribute("aria-expanded", String(on));
    expand.setAttribute("aria-label", on ? "Fold the chat history away" : "Show the chat history");
    expand.setAttribute("data-tip", on ? "Fold the chat history away" : "Show the chat history (scroll it with the wheel, a finger or PageUp/PageDown)");
    log.tabIndex = on ? 0 : -1; // open, it takes focus so PageUp/PageDown scroll it
    toBottom(false);
  }

  // --- the history: the wheel, a finger, PageUp/PageDown; new lines never move it while you read ----------------
  let fresh = 0; // lines that came while you were reading older ones
  const atBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  function drawLatest() {
    latest.textContent = fresh ? `↓ ${fresh} new` : "↓ Latest";
    latest.setAttribute("aria-label", fresh ? `Back to the newest lines: ${fresh} new` : "Back to the newest lines");
  }
  function toBottom(smooth) {
    fresh = 0;
    latest.hidden = true;
    drawLatest();
    const top = log.scrollHeight;
    if (smooth && !reducedMotion() && log.scrollTo) log.scrollTo({ top, behavior: "smooth" });
    else log.scrollTop = top;
  }
  log.addEventListener(
    "scroll",
    () => {
      if (dock.dataset.state !== "expanded") return;
      if (atBottom()) (fresh = 0), (latest.hidden = true);
      else latest.hidden = false;
      drawLatest();
    },
    { passive: true },
  );
  log.addEventListener("keydown", (e) => {
    const page = Math.max(40, log.clientHeight * 0.85);
    const by = { PageUp: -page, PageDown: page, Home: -log.scrollHeight, End: log.scrollHeight }[e.key];
    if (by == null) return;
    e.preventDefault();
    log.scrollBy({ top: by, behavior: reducedMotion() ? "auto" : "smooth" });
  });

  // --- hidden: the pill and what you missed ------------------------------------------------------------
  let hidden = false, unread = 0;
  function drawPill() {
    unreadEl.textContent = unread > 99 ? "99+" : String(unread);
    unreadEl.hidden = !unread;
    pill.setAttribute("aria-label", unread ? `Show the chat (T): ${unread} new line${unread === 1 ? "" : "s"}` : "Show the chat (T)");
  }
  /** Folds the dock to its pill (or brings it back); this browser remembers it. */
  function setHidden(on, { save = true, focus = false } = {}) {
    on = Boolean(on);
    const had = dock.contains(document.activeElement);
    if (on) {
      close();
      setExpanded(false);
    }
    hidden = on;
    dock.classList.toggle("is-hidden", on);
    pill.hidden = !on;
    if (!on) {
      unread = 0;
      toBottom(false);
    }
    drawPill();
    if (save) remember(HIDE_KEY, on ? "1" : "0");
    // the keyboard keeps its place (the pill, or the Hide button); otherwise keys go back to the world
    if (focus) (on ? pill : hideBtn).focus({ preventScroll: true });
    else if (had && on) meta.host.focus({ preventScroll: true });
  }

  /**
   * One line: kind chat | you | sys | err | notice. NPCs never write here (their words are bubbles): "npc" adds nothing.
   * `face`: the writer's SendRH.com picture (sendrh/face.js rhPictureSrc: an address the game serves), a small round one
   * before their name. `from`: another player's socket id, so their line carries the 🚩 that reports them (report.js).
   */
  function add(kind, text, name = null, account = 0, face = null, from = 0) {
    if (kind === "npc") return null;
    const p = el("p", `meta-chat-line is-${kind}`);
    const src = name && /^\/api\/sendrh\/picture\/[A-Za-z0-9._-]{1,120}$/.test(String(face ?? "")) ? face : null;
    if (src) {
      const img = el("img", "meta-chat-face");
      img.alt = "";
      img.decoding = "async";
      img.addEventListener("error", () => img.remove(), { once: true });
      img.src = src;
      p.append(img);
    }
    if (name) {
      const b = el("b", null, name);
      if (account) b.style.setProperty("--who", `hsl(${hue(account)} 90% 72%)`);
      p.append(b, " ");
    }
    p.append(text);
    if (reports && kind === "chat" && name && from > 0) p.append(reports.flag(from, name));
    const at = Date.now();
    p.dataset.at = String(at);
    // reading older lines in the open history: the view stays put and "↓ Latest" counts what came
    const reading = dock.dataset.state === "expanded" && !atBottom();
    log.append(p);
    lines.push(p);
    let gone = 0;
    while (lines.length > KEEP) {
      const old = lines.shift();
      gone += old.offsetHeight + 3; // (+ the log's gap)
      old.remove();
    }
    if (!reading) log.scrollTop = log.scrollHeight;
    else {
      if (gone) log.scrollTop = Math.max(0, log.scrollTop - gone); // what fell off the top doesn't move you
      fresh++;
      latest.hidden = false;
      drawLatest();
    }
    if (hidden && (kind === "chat" || kind === "err")) {
      unread++;
      drawPill();
    }
    setTimeout(() => p.classList.add("is-old"), FADE_MS);
    for (const fn of listeners) fn(p);
    return p;
  }
  const listeners = new Set();

  // --- who may chat -------------------------------------------------------------------------------
  /** Draws the field (or why there isn't one) from who you are: { guest, readOnly, moderator, hasId, signedIn }. */
  function refreshWho() {
    const w = who();
    why.replaceChildren();
    let block = null;
    if (w.connecting) block = ["The world is still connecting: chat opens in a moment."];
    else if (w.guest && w.hasId && !w.signedIn) block = ["You're looking around as a guest: sign in to your Send ID to be seen and to chat (one signature, no gas).", ["Sign in", "Sign in to your Send ID: one signature, no gas", w.signIn]];
    else if (w.noAccount) block = [guestLine("to chat and be seen"), [SIGN_UP_LABEL, SIGN_UP_TIP, w.signUp]];
    else if (w.guest && w.sendrh) block = ["You have no Send ID here yet: sign in with SendRH.com (what you have here stays yours) and you're seen and can chat.", [SIGN_UP_LABEL, SIGN_UP_TIP, w.signUp]];
    else if (w.guest) block = ["You have an account but no Send ID yet: get yours at the ID Office and you're seen and can chat.", ["⤳ ID Office", "Warp to the ID Office's door, where your Send ID is made", w.toIdOffice]];
    else if (w.readOnly) block = ["Your account is read-only right now, so it can't chat. You can still look around and talk to the NPCs."];
    if (block) {
      why.append(el("span", null, block[0]));
      if (block[1]) why.append(button("meta-chat-cta", block[1][0], block[1][1], () => (close(), block[1][2]())));
    }
    why.hidden = !block || form.hidden;
    form.classList.toggle("is-blocked", Boolean(block)); // (the reason stands in for a field that can't send)
    input.disabled = sendBtn.disabled = Boolean(block);
    input.placeholder = block ? "Chat is closed for you here" : w.moderator ? "Say something… (moderators: /mute <Send ID> <minutes>, /unmute <Send ID>)" : "Say something to everyone here… (Enter sends, Esc closes)";
    return !block;
  }

  /** T in the world: a shown chat folds to its pill, a hidden one comes back (controls.js never sends T from a field). */
  function toggleKey() {
    if (!form.hidden && dock.contains(document.activeElement)) return; // (typing here: T is a letter)
    setHidden(!hidden);
    return true;
  }
  // "/" opens the field to type (from the world, never from another field, a dialogue, the Menu or a panel)
  addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.repeat) return;
    if (e.target?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (!meta.flags?.running || meta.flags.under || meta.flags.visible === false || layer.closest("[hidden]")) return;
    if (document.querySelector(".dlg, .fx-reveal, .modal, .title-screen, .meta-menu.open, .meta-sheet.open, .meta-talk.open")) return;
    e.preventDefault();
    open();
  });

  function open() {
    if (hidden) setHidden(false);
    form.hidden = false;
    dock.classList.add("is-typing");
    const can = refreshWho();
    why.hidden = can;
    meta.controls.hold("chat");
    if (can) setTimeout(() => input.focus({ preventScroll: true }), 0);
    else why.querySelector("button")?.focus({ preventScroll: true });
  }
  function close() {
    if (form.hidden) return;
    form.hidden = true;
    why.hidden = true;
    dock.classList.remove("is-typing");
    input.blur();
    meta.controls.release("chat");
    meta.host.focus({ preventScroll: true });
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return close();
    if (!refreshWho()) return;
    if (!send({ t: "chat", text })) {
      add("err", "The world isn't connected right now: your line wasn't sent. It reconnects by itself.");
      return;
    }
    input.value = "";
    count.textContent = "";
    close();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  input.addEventListener("input", () => {
    const left = CHAT_MAX_CLIENT - input.value.length;
    count.textContent = left <= 40 ? String(left) : "";
  });
  why.addEventListener("keydown", (e) => e.key === "Escape" && (e.preventDefault(), close()));

  // --- the server's refusals, in words ------------------------------------------------------------
  const ERR = {
    slow: "Slow down a little: one line every 1.5 seconds.",
    long: `Chat lines are at most ${CHAT_MAX_CLIENT} characters.`,
    budget: "That's today's chat used up: it comes back at 00:00 UTC.",
    guest: `${SIGN_UP} to chat.`, // (the server's own sentence: it sends it as the refusal's words, and those are shown first)
    readonly: "Your account is read-only right now, so it can't chat.",
    forbidden: "Only moderators can mute.",
  };
  function refusal(m) {
    if (m.code === "clamped" || (m.code === "bad" && /position|frame|hello|JSON/.test(m.msg ?? ""))) return; // the link's business, not the player's
    let text = m.msg || ERR[m.code] || "The world said no to that.";
    // (the day's turn in the player's own time, as the check-in and the quests say it: the server's words say 00:00 UTC)
    if (m.code === "budget") text = `That's today's chat used up: it comes back at ${clockWords(nextReset())} your time.`;
    if (m.code === "muted" && m.until) {
      const mins = Math.max(1, Math.round((m.until - Date.now()) / 60_000));
      text = `${m.msg?.replace(/\.$/, "") || "A moderator muted you"}: you can chat again in about ${mins} min.`;
    }
    add("err", text);
  }

  // --- the guest banner and notices ---------------------------------------------------------------
  // (the banner sits over the dock in their shared column; phones read the short words)
  const words = (long, short) => {
    const t = el("span", "meta-guest-txt");
    t.append(el("span", "meta-guest-long", long), el("span", "meta-guest-short", short));
    return t;
  };
  function setBanner(w) {
    banner.replaceChildren();
    const guest = w.guest && !w.connecting;
    banner.hidden = !guest;
    if (!guest) return;
    const signInFirst = w.hasId && !w.signedIn;
    const parts = [
      el("span", "meta-guest-icon", "👻"),
      w.noAccount
        ? words(guestLine("to be seen, chat and play"), `Guest: ${SIGN_UP.toLowerCase()} to chat`)
        : signInFirst
          ? words("You're exploring as a guest: sign in to your Send ID to be seen and chat", "Guest: sign in to chat")
          : w.sendrh
            ? words("You have no Send ID here yet: sign in with SendRH.com to be seen and chat", "Guest: sign in to chat")
            : words("You're exploring as a guest: get your Send ID at the ID Office to be seen and chat", "Guest: get a Send ID to chat"),
      w.noAccount
        ? button("meta-guest-go", SIGN_UP_LABEL, SIGN_UP_TIP, w.signUp)
        : signInFirst
          ? button("meta-guest-go", "Sign in", "Sign in to your Send ID: one signature, no gas", w.signIn)
          : w.sendrh
            ? button("meta-guest-go", SIGN_UP_LABEL, SIGN_UP_TIP, w.signUp)
            : button("meta-guest-go", "⤳ ID Office", "Warp to the ID Office's door, where your Send ID is made", w.toIdOffice),
    ];
    banner.append(...parts.filter(Boolean)); // (append(null) would print "null")
  }
  function setNotice(text, action = null) {
    notice.replaceChildren();
    notice.hidden = !text;
    if (!text) return;
    notice.append(el("span", null, text));
    if (action) notice.append(button("meta-notice-go", action[0], action[1], action[2]));
  }

  // this browser's choice from last time (a hidden chat stays hidden)
  // folded to its pill if this browser left it so, and on a phone until it's opened (the screen is the game's)
  const kept = recall(HIDE_KEY);
  if (kept === "1" || (kept == null && globalThis.matchMedia?.("(max-width: 760px), (pointer: coarse)").matches)) setHidden(true, { save: false });

  return {
    add,
    open,
    close,
    toggleKey,
    refusal,
    setHidden,
    /** Folded to its pill? */
    get hidden() {
      return hidden;
    },
    /** Lines from others since the chat was hidden. */
    get unread() {
      return unread;
    },
    setBanner,
    setNotice,
    refreshWho,
    setHere(n, place) {
      here.textContent = n == null ? "" : `● ${n} here`;
      here.setAttribute("data-tip", n == null ? "" : `${n} other player${n === 1 ? "" : "s"} in ${place || "the world"}`);
    },
    onLine: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    /** The log's lines (for the Menu's chat tab). */
    get lines() {
      return lines;
    },
    get isOpen() {
      return !form.hidden;
    },
    expand: setExpanded,
    els: { dock, banner, notice, log, pill, latest, column: col },
  };
}
