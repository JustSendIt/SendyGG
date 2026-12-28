// Party invites, the page's half (owner, 2026-12-06: "allow you to send an invite to another user in the game to join a
// sports game party also that send then an invite in the game that they can join directly"). Every page loads it (the
// Universe's app by engine/hud.js, the game pages by engine/pagemenu.js); the server judges every invite and every Join
// (game/meta/invites.mjs), this only shows and asks.
//   - A Send ID's page asks for its invites every few seconds. A new one comes up as a card wherever you are (who, which
//     game, how many are in the party; Join / Not now / 🔕), and it's a line in the 🔔 until the party starts or fills.
//   - inviteButton(code): a party's ready room's "📨 Invite": the picker (Frens on a page now, Online now, a handle).
//   - inviteModeControl(): Settings' "who may invite you" (everyone, Frens only, nobody).
//   - joinByCode(code): the 🔔's line for a party (sendrh/shell.js): Join, while it still takes you.
//   - findParty(code) / partyCodeBox() / openJoinParty(): any party's code, typed anywhere, leads to its game's room
//     (owner, 2026-12-06: "Make sure users can type in the invite code to get into any sports server party"); the four
//     games share one code space and the server knows whose a code is (GET /invites/where).
//   - goParty(href), elsewhereHref(m): the party pages' ways on to another game's party.
//   - copyCode(code): a ready room's "📋 Copy code". Parties have no links (owner, 2026-12-28: "Remove sending links for
//     party invites, only allow users to send the code to join a party"): js/padgate.js takes the code off a party's address
//     opened from outside, and this asks for it instead.
// Plain DOM and its own styles, like engine/hideui.js, so the pages outside the app load it too.
import { trapFocus } from "../engine/focus.js";
import { packColors } from "./sendlings/data.js";
import { ICON } from "./icons.js";
import { SPORT_PAGES } from "../routes.js";
import { cupHere } from "../party/cuppass.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, readCode } from "../partycode.js";

const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "testnet" : "";
  } catch {
    return "";
  }
})();
const url = (path, q = {}) => {
  const u = new URLSearchParams(Object.entries({ ...q, ...(NET ? { net: NET } : {}) }).filter(([, v]) => v !== undefined && v !== ""));
  return String(u) ? `${path}?${u}` : path;
};
async function api(path, body, q) {
  const r = await fetch(url(`/api/rh/meta/invites${path}`, q), body ? { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { credentials: "same-origin" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `that didn't work (${r.status})`), { status: r.status });
  return j;
}
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}

// --- a Sendling's face: its body colours (meta/sendling-looks.json tint packs) as a round face with eyes -----------
let looksP = null;
const looks = () => (looksP ??= fetch("/meta/sendling-looks.json").then((r) => (r.ok ? r.json() : null)).catch(() => null));
function face(person) {
  const f = el("span", { class: "inv-face", "aria-hidden": "true" }, el("i"), el("i"));
  const s = person?.sendling;
  if (!s) f.classList.add("none"), f.replaceChildren(String(person?.name ?? "?").replace(/^@/, "").slice(0, 1).toUpperCase());
  else
    looks().then((L) => {
      const c = packColors(L, s.tint);
      if (c) f.style.cssText = `--a:${c.primary};--b:${c.secondary};--c:${c.accent}`;
    });
  return f;
}

// --- styles ----------------------------------------------------------------------------------------------------------
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
.inv-card { position: fixed; z-index: 96; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); width: min(420px, calc(100vw - 24px)); box-sizing: border-box; padding: 12px 14px; border-radius: 16px; background: rgba(10, 12, 8, 0.94); border: 2px solid rgba(198, 240, 0, 0.6); color: #fff; font: inherit; font-size: max(var(--text-floor, 14px), 0.95rem); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45); display: grid; gap: 8px; animation: inv-in 0.25s ease-out; }
@keyframes inv-in { from { opacity: 0; transform: translate(-50%, -12px); } }
.inv-card .inv-top { display: flex; gap: 10px; align-items: center; }
.inv-card .inv-what { line-height: 1.3; }
.inv-card .inv-sub { opacity: 0.8; font-size: max(var(--text-floor, 14px), 0.85rem); }
.inv-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.inv-card[hidden], .inv-row[hidden], .inv-pick[hidden] { display: none !important; }
.inv-b { font: inherit; font-size: max(var(--text-floor, 14px), 0.9rem); border-radius: 999px; padding: 0.45rem 0.95rem; border: 2px solid rgba(255, 255, 255, 0.35); background: rgba(255, 255, 255, 0.08); color: #fff; cursor: pointer; min-height: 44px; touch-action: manipulation; }
.inv-b.go { background: var(--green-bright, #c6f000); border-color: var(--green-bright, #c6f000); color: var(--ctl-ink, #0a0c08); font-weight: 700; }
.inv-b.sm { padding: 0.3rem 0.7rem; min-width: 44px; }
.inv-b:disabled { opacity: 0.55; cursor: default; }
.inv-b:focus-visible { outline: 3px solid var(--focus, #f2f6ec); outline-offset: 2px; }
.inv-face { flex: none; width: 36px; height: 36px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; gap: 6px; background: radial-gradient(circle at 50% 70%, var(--b, #5fd1c8) 0 38%, var(--a, #3aa0ff) 40%); border: 2px solid var(--c, rgba(255, 255, 255, 0.6)); box-sizing: border-box; }
.inv-face i { width: 7px; height: 9px; margin-top: -6px; border-radius: 50%; background: #fff; box-shadow: inset 0 -3px 0 #111; }
.inv-face.none { background: #34402a; color: #fff; font-weight: 700; }
.inv-face.none i { display: none; }
.inv-pick { position: fixed; inset: 0; z-index: 97; background: rgba(0, 0, 0, 0.55); display: grid; place-items: center; padding: 12px; }
.inv-panel { width: min(440px, 100%); max-height: min(640px, calc(100vh - 24px)); overflow: auto; box-sizing: border-box; padding: 14px 16px 16px; border-radius: 18px; background: var(--ink-2, #0c0e09); border: 2px solid rgba(198, 240, 0, 0.5); color: #fff; display: grid; gap: 10px; font-size: max(var(--text-floor, 14px), 0.95rem); }
.inv-panel h2 { margin: 0; font-size: max(var(--text-floor, 14px), 1.15rem); }
.inv-panel h3 { margin: 6px 0 0; font-size: max(var(--text-floor, 14px), 0.9rem); opacity: 0.85; text-transform: uppercase; letter-spacing: 0.04em; }
.inv-panel .inv-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.inv-panel input { flex: 1; min-width: 0; font: inherit; font-size: max(var(--text-floor, 14px), 16px, 1rem); padding: 0.45rem 0.7rem; border-radius: 10px; border: 2px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.06); color: #fff; }
.inv-person { display: flex; align-items: center; gap: 10px; padding: 6px 0; }
.inv-person .inv-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.inv-dim { opacity: 0.75; margin: 0; }
.inv-say { min-height: 1.2em; margin: 0; color: var(--gold, #ffb340); }
.inv-modes { display: flex; gap: 6px; flex-wrap: wrap; }
.inv-modes .inv-b[aria-pressed="true"] { background: var(--green-bright, #c6f000); border-color: var(--green-bright, #c6f000); color: var(--ctl-ink, #0a0c08); }
.inv-join { flex-wrap: nowrap; }
.lp-joinparty { display: grid; gap: 6px; margin-top: 10px; }
.inv-join input { flex: 1; min-width: 0; max-width: 12em; font: inherit; font-size: max(var(--text-floor, 14px), 16px, 1.05rem); letter-spacing: 0.12em; text-transform: uppercase; padding: 0.45rem 0.7rem; border-radius: 10px; border: 2px solid rgba(255, 255, 255, 0.35); background: rgba(255, 255, 255, 0.08); color: #fff; }
.inv-join input::placeholder { color: rgba(255, 255, 255, 0.45); }
.inv-joinbox .inv-say { color: var(--gold, #ffb340); font-size: max(var(--text-floor, 14px), 0.85rem); margin: 4px 0 0; }
`;
  document.head.append(s);
}

// --- the card: an invite where you are -----------------------------------------------------------------------------
const cards = new Map(); // invite id → card
let mode = null; // yours, from the last ask (null: not a Send ID)
const modeWatchers = new Set();
function setModeLocal(m) {
  mode = m;
  for (const fn of modeWatchers) fn(m);
}
const MODE_WORDS = { everyone: "Everyone", frens: "Frens only", off: "Nobody" };
const MODE_TIPS = { everyone: "Anyone online can invite you to a party", frens: "Only your Frens can invite you to a party", off: "Nobody can invite you to a party" };

function card(inv) {
  style();
  const say = el("p", { class: "inv-say", role: "status" });
  const gone = () => {
    dismissed.add(inv.id);
    cards.delete(inv.id);
    c.remove();
    const next = [...cards.values()].at(-1);
    if (next) next.hidden = false;
  };
  const join = async (b) => {
    b.disabled = true;
    try {
      const r = await api("/answer", { id: inv.id, join: true });
      gone();
      goParty(r.href);
    } catch (e) {
      say.textContent = e.message;
      setTimeout(gone, 3500);
    }
  };
  const more = el(
    "div",
    { class: "inv-row", hidden: true },
    el("button", { class: "inv-b sm", type: "button", "data-tip": "Only your Frens can invite you from now on", onclick: () => saveMode("frens").then(() => (say.textContent = "Only your Frens can invite you now (Settings).")) }, "Frens only"),
    el("button", { class: "inv-b sm", type: "button", "data-tip": "Nobody can invite you to parties (change it in Settings)", onclick: () => saveMode("off").then(gone) }, "Turn invites off"),
    inv.by ? el("button", { class: "inv-b sm", type: "button", "data-tip": "Block this player: no more invites or messages from them", onclick: () => block(inv).then(gone) }, `Block ${inv.from}`) : null,
  );
  const c = el(
    "div",
    { class: "inv-card", role: "alertdialog", "aria-label": `Party invite from ${inv.from}` },
    el("div", { class: "inv-top" }, el("span", { style: "font-size:max(var(--text-floor, 14px), 1.6em)", "aria-hidden": "true" }, ICON.joinparty), el("div", { class: "inv-what" }, el("b", {}, inv.from), " invites you to ", el("b", {}, inv.label), el("div", { class: "inv-sub" }, `Party ${inv.code} · ${inv.count} of ${inv.max} in it`))),
    el(
      "div",
      { class: "inv-row" },
      el("button", { class: "inv-b go", type: "button", "data-tip": "Join this party now", onclick: (e) => join(e.currentTarget) }, "Join"),
      el("button", { class: "inv-b", type: "button", "data-tip": "Say no to this invite", onclick: () => (api("/answer", { id: inv.id }).catch(() => {}), gone()) }, "Not now"),
      el("button", { class: "inv-b sm", type: "button", "aria-label": "Fewer invites", "data-tip": "Fewer invites: Frens only, off, or block them", onclick: () => (more.hidden = !more.hidden) }, "🔕"),
    ),
    more,
    say,
  );
  cards.set(inv.id, c);
  document.body.append(c);
  // one card at a time on screen: the newest on top, the rest wait in the 🔔
  for (const [id, other] of cards) if (id !== inv.id) other.hidden = true;
}
async function block(inv) {
  await fetch(url("/api/rh/mutes"), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: inv.by }) }).catch(() => {});
  await api("/answer", { id: inv.id }).catch(() => {});
}
/** On to a party's page: the app's own page change (the launch pad isn't asked again in this visit); the page joins the
 * party as it opens (invitedTo), no Join to tap again. */
const JOIN = "send.invite.join";
export function goParty(href, join = true, { replace = false } = {}) {
  try {
    sessionStorage.setItem(JOIN, join ? /party=([A-Z]{4,6})\b/.exec(href)?.[1] ?? "" : ""); // (a full or started one: its page offers the stands)
    sessionStorage.setItem("party.here", /(?:party|watch)=([A-Z]{4,6})\b/.exec(href)?.[1] ?? ""); // (this tab's own way to a party: js/padgate.js)
    window.SendyPad?.hop?.();
  } catch {}
  location[replace ? "replace" : "assign"](href); // (replace: Back never leads into a game that's over)
}
/** A party page's question as it opens: did an invite's Join bring you here for this code? (true once) */
export function invitedTo(code) {
  try {
    if (code && cupHere()?.party === code) return true; // (a tournament's game: straight in, a reload too)
    if (!code || sessionStorage.getItem(JOIN) !== code) return false;
    sessionStorage.removeItem(JOIN);
    return true;
  } catch {
    return false;
  }
}

// --- asking -----------------------------------------------------------------------------------------------------------
let timer = 0, asking = false;
async function ask() {
  if (asking) return;
  asking = true;
  try {
    const r = await api("");
    setModeLocal(r.mode);
    const now = new Set(r.invites.map((x) => x.id));
    for (const [id, c] of cards) if (!now.has(id)) (cards.delete(id), c.remove());
    for (const inv of r.invites.slice().reverse()) if (!cards.has(inv.id) && !dismissed.has(inv.id)) card(inv);
  } catch {}
  asking = false;
  clearTimeout(timer);
  timer = setTimeout(ask, mode === null ? 60_000 : document.hidden ? 30_000 : 8_000);
}
const dismissed = new Set();
if (typeof document !== "undefined" && !window.__sendInvites) {
  window.__sendInvites = true;
  setTimeout(ask, 1500);
  document.addEventListener("visibilitychange", () => document.hidden || (clearTimeout(timer), (timer = setTimeout(ask, 400))));
}

// --- who may invite you -----------------------------------------------------------------------------------------------
async function saveMode(m) {
  const r = await api("/mode", { mode: m });
  setModeLocal(r.mode);
  if (r.mode === "off") for (const [id, c] of cards) (cards.delete(id), c.remove());
  return r.mode;
}
/** Settings' row: who may invite you to a party. */
export function inviteModeControl() {
  style();
  const say = el("p", { class: "inv-dim" });
  const btns = Object.entries(MODE_WORDS).map(([m, w]) => el("button", { class: "inv-b sm", type: "button", "data-tip": MODE_TIPS[m], "aria-pressed": "false", onclick: () => saveMode(m).catch((e) => (say.textContent = e.message)) }, w));
  const paint = (m) => {
    btns.forEach((b, i) => b.setAttribute("aria-pressed", String(Object.keys(MODE_WORDS)[i] === m)));
    say.textContent = m === null ? "Party invites come to Send IDs: sign in or get one to choose." : m === "everyone" ? "Anyone in a party can invite you, and you're listed under Online now in party rooms while a game is open." : m === "frens" ? "Only your Frens (Send IDs that follow each other) can invite you." : "Nobody can invite you to a party. You can still join by a code.";
  };
  modeWatchers.add(paint);
  paint(mode);
  if (mode === null) ask();
  return el("div", { class: "inv-mode-field" }, el("div", { class: "inv-modes", role: "group", "aria-label": "Who can invite you to a party" }, btns), say);
}

// --- the picker: a party's ready room's Invite ------------------------------------------------------------------------
function picker(code) {
  style();
  const say = el("p", { class: "inv-say", role: "status" });
  const lists = el("div");
  const input = el("input", { type: "search", placeholder: "@handle or Send ID", "aria-label": "Find a player by @handle or Send ID", autocomplete: "off", enterkeyhint: "search" });
  let release = null;
  const close = () => (back.remove(), removeEventListener("keydown", esc, true), release?.());
  const esc = (e) => e.key === "Escape" && (e.stopPropagation(), close());
  const row = (p) => {
    const b = el("button", { class: "inv-b sm go", type: "button", "data-tip": "Send this player an invite to your party", onclick: async () => {
      b.disabled = true;
      try {
        await api("", { code, to: p.account });
        b.textContent = "Sent ✓";
      } catch (e) {
        b.textContent = "Invite";
        b.disabled = false;
        say.textContent = e.message;
      }
    } }, "Invite");
    if (p.inParty) (b.disabled = true), (b.textContent = "In the party");
    return el("div", { class: "inv-person" }, face(p), el("span", { class: "inv-name" }, p.name), b);
  };
  async function load(q = "") {
    say.textContent = q ? "Looking…" : "";
    try {
      const r = await api("/people", undefined, { code, q });
      say.textContent = r.searched && !r.found ? `No Send ID goes by ${q}.` : "";
      // (replaceChildren neither flattens a list nor skips a null: it would print "[object HTMLDivElement]" and "null")
      lists.replaceChildren(
        ...[
          r.found ? el("div", {}, el("h3", {}, "Found"), row(r.found)) : null,
          el("h3", {}, "Frens online"),
          r.frens.length ? r.frens.map(row) : el("p", { class: "inv-dim" }, "None of your Frens has a game open just now. Find them by handle: the invite waits in their 🔔 for ten minutes."),
          el("h3", {}, "Online now"),
          r.online.length ? r.online.map(row) : el("p", { class: "inv-dim" }, "Nobody else who takes invites has a game open just now."),
        ]
          .flat()
          .filter(Boolean),
      );
    } catch (e) {
      say.textContent = e.status === 401 ? "Inviting players needs a Send ID: sign in or get one (free)." : e.message;
    }
  }
  const panel = el(
    "div",
    { class: "inv-panel", role: "dialog", "aria-modal": "true", "aria-label": `Invite players to party ${code}` },
    el("div", { class: "inv-head" }, el("h2", {}, `📨 Invite to party ${code}`), el("button", { class: "inv-b sm", type: "button", "aria-label": "Close", "data-tip": "Close (Esc)", onclick: close }, "✕")),
    el("form", { class: "inv-row", onsubmit: (e) => (e.preventDefault(), load(input.value.trim())) }, input, el("button", { class: "inv-b sm", type: "submit", "data-tip": "Look up a player by their handle" }, "Find")),
    say,
    lists,
    el("h3", {}, "Who can invite you"),
    inviteModeControl(),
  );
  // typing here never moves you or opens the game's sheets
  for (const k of ["keydown", "keyup", "keypress"]) panel.addEventListener(k, (e) => e.key !== "Escape" && e.stopPropagation());
  const back = el("div", { class: "inv-pick", onclick: (e) => e.target === back && close() }, panel);
  document.body.append(back);
  addEventListener("keydown", esc, true);
  // (the keyboard stays in it, and goes back to the button that opened it: engine/focus.js)
  release = trapFocus(panel, { initial: () => (matchMedia("(pointer: fine)").matches ? input : panel.querySelector(".inv-head .inv-b")) });
  load();
}
/** The picker for party `code` (a page that draws its own button: the Colosseum's lobby). */
export const openInvites = (code) => picker(code);
/** A party's ready room's "📨 Invite" (code: the party's letters, or a function giving them now). */
export function inviteButton(code, { className = "", label = "📨 Invite" } = {}) {
  return el("button", { class: className || "inv-b sm", type: "button", "data-tip": "Invite Frens and players online now to this party", onclick: () => picker(typeof code === "function" ? code() : code) }, label);
}

/** The 🔔's line for a party (/<page>?party=CODE): Join while it still takes you; else why not. */
export async function joinByCode(code) {
  try {
    const r = await api("/answer", { code, join: true });
    goParty(r.href);
    return null;
  } catch (e) {
    return e.message;
  }
}

// --- any party's code, typed anywhere ---------------------------------------------------------------------------------
/** A code from what was typed: any case, spaces or dashes (partycode.js: six letters). */
export const normCode = readCode;
/** Whose a code is and where it leads: { game, label, href, open, watch, … }, or an Error saying why it can't be joined. */
export async function findParty(raw) {
  const code = normCode(raw);
  if (code.length !== CODE_LEN) throw new Error(CODE_WORDS);
  const P = await api("/where", undefined, { code });
  if (P.open || P.watch) return P;
  throw new Error(P.why === "locked" ? `🔒 Party ${code} (${P.label}) is locked. Ask the host to unlock it.` : P.why === "full" ? `Party ${code} (${P.label}) is full: start a party of your own, or try another code.` : P.why === "finished" ? `Party ${code} has finished its round: start a party of your own.` : `Party ${code} is in the middle of a ${P.label} match: try again when it's over.`);
}
/** A party server's `elsewhere` (a code another game's): that game's page for it. */
export function elsewhereHref(m) {
  const word = ["golf", "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skate", "tournaments"].includes(m.page) ? m.page : SPORT_PAGES[m.sport ?? m.page] ?? null;
  return word ? `/${word}?party=${m.code}` : null;
}
/** Copies a party's code, to send however you like; says it in words when the clipboard is shut. */
export async function copyCode(code, say = () => {}) {
  try {
    await navigator.clipboard.writeText(code);
    say(`Code ${code} copied. Send it to your Frens.`);
  } catch {
    say(`Your party's code: ${code}`);
  }
}
/** The "Join a party" box (the launch pad's 🏟 Sports, the Menu's 🎮 Games): a code, and on to its game's room. */
export function partyCodeBox({ placeholder = CODE_EXAMPLE } = {}) {
  style();
  const say = el("p", { class: "inv-say", role: "status", "aria-live": "polite" });
  const input = el("input", { type: "text", placeholder, "aria-label": "A party's code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", maxlength: "200" });
  const btn = el("button", { class: "inv-b go", type: "submit", "data-tip": "Go to the party with this code" }, "Join");
  const form = el(
    "form",
    {
      class: "inv-row inv-join",
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        say.textContent = "Looking for it…";
        try {
          const P = await findParty(input.value);
          say.textContent = `${P.label}, party ${P.code}${P.open ? "" : ": you'll watch from the stands"}. On your way…`;
          goParty(P.href, P.open);
        } catch (err) {
          say.textContent = err.message;
          btn.disabled = false;
        }
      },
    },
    input,
    btn,
  );
  // typing a code never moves you, plays or opens the game's sheets (Esc and Tab are the window's it sits in)
  for (const k of ["keydown", "keyup", "keypress"]) input.addEventListener(k, (e) => e.key !== "Escape" && e.key !== "Tab" && e.stopPropagation());
  return el("div", { class: "inv-joinbox" }, form, say);
}
/** The Menu's "Join a party": the box in a little sheet of its own (`why`: said in place of where a code can lead). */
export function openJoinParty(why = "") {
  style();
  let release = null;
  const close = () => (back.remove(), removeEventListener("keydown", esc, true), release?.());
  const esc = (e) => e.key === "Escape" && (e.stopPropagation(), close());
  const box = partyCodeBox();
  const panel = el(
    "div",
    { class: "inv-panel", role: "dialog", "aria-modal": "true", "aria-label": "Join a party" },
    el("div", { class: "inv-head" }, el("h2", {}, `${ICON.joinparty} Join a party`), el("button", { class: "inv-b sm", type: "button", "aria-label": "Close", "data-tip": "Close (Esc)", onclick: close }, "✕")),
    el("p", { class: "inv-dim" }, why || "Type a party's code: Send Golf, any Send Sports game, Send Racing, Send Skiing, Send Surfing, Send Climbing, Send Royale or the Colosseum. You go straight to its room."),
    box,
  );
  const back = el("div", { class: "inv-pick", onclick: (e) => e.target === back && close() }, panel);
  document.body.append(back);
  addEventListener("keydown", esc, true);
  release = trapFocus(panel, { initial: () => box.querySelector("input") });
}
// a party's address opened from outside (js/padgate.js took its code off): ask for the code, once the page is up
if (typeof document !== "undefined" && window.SendyPad?.cut) {
  window.SendyPad.cut = false; // (once)
  const busy = () => document.readyState !== "complete" || [...document.querySelectorAll(".boot-msg, .sl-load, .title-screen")].some((e) => e.getClientRects().length);
  // (clear three looks running: the loading screen comes up a moment after the page does)
  const look = (n = 0, clear = 0) => (clear > 2 ? openJoinParty("Party links don't work here. Ask your Fren for the party's six-letter code and type it in.") : n < 400 && setTimeout(() => look(n + 1, busy() ? 0 : clear + 1), 400));
  look();
}
