// The Menu on the pages outside the Universe's app (each sport's page, golf, racing): a ☰ in the top-left corner, the
// page's own first (the owner, 2026-12-06: a Menu for each world): its party tools as the page has them now (join by
// code, start a party, copy the invite, play the NPCs), 🚀 the launch pad (pick and dress your Sendling: it opens over the
// world, arrive.js) and the other sports; and a 🌌 Sendy Universe side tab: the way there, or straight to a district
// (menuworld.js NEXT_KEY: the Universe makes the move once it's up). Loaded on its own by those pages (<script type="module" src="/js/engine/pagemenu.js">), so it
// carries nothing of the Universe's: plain DOM, its own stylesheet (css/pagemenu.css). Its 🙈 hides the page's buttons
// (hideui.js: the 👁 in the corner or U brings them back; each page's stylesheet says what goes). Beside the ☰, the
// 🔊 (engine/audiobtn.js: music, game sounds, mute all), unless the page shows its own.
import { LAUNCH_SPORTS, TOURNAMENT } from "../meta/sendlings/launchplan.js";
import { NEXT_KEY, UNIVERSE } from "../meta/menuworld.js";
import { spiralRegions } from "../meta/worlds.js";
import { setUiHidden } from "./hideui.js";
import "../meta/invites.js"; // party invites reach you on this page (meta/invites.js)
import "./rejoin.js"; // a game of yours still on somewhere else: its Rejoin bar
import { audioButton, uiClicks } from "./audiobtn.js";
import { rememberPlay } from "../lastplay.js";
import { trapFocus } from "./focus.js";
import "../tips.js"; // (the button tips on desktop, as in the app)
import "../morebelow.js"; // (and "More below ↓" on a long card)
import { warmAhead } from "./warm.js";

const here = location.pathname.replace(/^\//, "").split("/")[0];

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null));
  return e;
}

/** The page's party tools, as its screens have them now (the lobby's code box and Start; a room's invite): found when the
 *  Menu opens, the visible ones only. */
const TOOLS = [
  { icon: "👥", label: "Join a party", sub: "Type a Fren's code", find: () => document.querySelector("input.gf-code"), focus: true },
  { icon: "＋", label: "Start a party", sub: "Get a code to send your Frens", find: () => buttonOf(/Start a (party|tournament)/) },
  { icon: "📋", label: "Copy the party code", sub: "Send it to your Frens", find: () => buttonOf(/Copy code/) },
  { icon: "🤖", label: "Play the NPCs", sub: "No Frens needed", find: () => [...document.querySelectorAll(".gf-box")].find((b) => /NPC/.test(b.querySelector("h2")?.textContent ?? ""))?.querySelector(".gf-btn.primary") ?? buttonOf(/Race now/) },
];
/** A control in a lobby pane that a phone keeps behind a tab (engine/lobbycard.js): that tab's button, or null. */
const tabOfPane = (e) => {
  const pane = e?.closest?.(".gf-pane:not(.on)"), card = pane?.closest(".gf-card");
  return card ? [...card.querySelectorAll(".gf-card-tab")][[...card.querySelectorAll(".gf-pane")].indexOf(pane)] ?? null : null;
};
const onPage = (e) => Boolean(e && e.offsetParent !== null);
const shown = (e) => onPage(e) || onPage(tabOfPane(e)); // (on the screen, or one tab away)
const buttonOf = (re) => [...document.querySelectorAll("button")].find((b) => re.test(b.textContent) && shown(b));

function install() {
  if (document.querySelector(".pm-btn")) return;
  document.head.append(el("link", { rel: "stylesheet", href: "/css/pagemenu.css" }));
  const me = [TOURNAMENT, ...LAUNCH_SPORTS].find((s) => s.word === here) ?? { icon: "🎮", name: document.title.split(" · ")[0] };
  const item = (href, icon, label, sub, onclick) => el("a", { class: "pm-item", href, ...(onclick ? { onclick } : {}) }, el("span", { class: "pm-ico", "aria-hidden": "true" }, icon), el("span", { class: "pm-txt" }, el("b", {}, label), sub ? el("small", {}, sub) : null));
  const tool = (t, e) => el("button", { class: "pm-item", type: "button", onclick: () => (tabOfPane(e)?.click(), e.focus({ preventScroll: true }), open(false), e.scrollIntoView({ block: "center" }), t.focus ? e.focus() : e.click()) }, el("span", { class: "pm-ico", "aria-hidden": "true" }, t.icon), el("span", { class: "pm-txt" }, el("b", {}, t.label), el("small", {}, t.sub)));
  const tools = el("div", { class: "pm-tools" });
  // Sendy Universe: the way there, or straight to a district (its warp, made once the Universe is up)
  const toUniverse = (next) => {
    try {
      sessionStorage.setItem(NEXT_KEY, JSON.stringify({ ...next, at: Date.now() }));
    } catch {}
    location.assign("/world");
  };
  const districts = el("div", { class: "pm-districts" }, el("small", {}, "…"));
  let districtsAsked = false;
  const fillDistricts = () => {
    if (districtsAsked) return;
    districtsAsked = true;
    fetch("/meta/universe3d.json")
      .then((r) => r.json())
      .then((j) => {
        const PR = spiralRegions(j);
        districts.replaceChildren(...PR.order.filter((r) => PR.regions[r]).map((r) => el("button", { class: "pm-district", type: "button", style: `--region: ${PR.regions[r].color}`, onclick: () => toUniverse({ region: r }) }, PR.regions[r].name)));
      })
      .catch(() => districts.replaceChildren(el("small", {}, "Couldn't read its districts: its warp still takes you there.")));
  };
  const uPanel = el(
    "div",
    { class: "pm-tabpanel", role: "tabpanel", id: "pm-pane-universe", "aria-labelledby": "pm-tab-universe", hidden: "" },
    el("button", { class: "pm-item", type: "button", onclick: () => toUniverse({}) }, el("span", { class: "pm-ico", "aria-hidden": "true" }, UNIVERSE.icon), el("span", { class: "pm-txt" }, el("b", {}, "Warp to Sendy Universe"), el("small", {}, "The main world, where you left off"))),
    el("p", { class: "pm-h" }, "📍 Straight to a district"),
    districts,
  );
  // the Launch pad: the Menu's first button, above the tabs, whichever tab is open (as the world's Menu: menuworld.js FIRST);
  // it is sendy.gg/ itself now, on the page beside the 25 Days of Sendmas (engine/home.js)
  const launch = item("/", "🚀", "Launch pad", "Pick your Sendling, dress it, then any world or a sport");
  launch.classList.add("pm-first");
  const herePanel = el(
    "div",
    { class: "pm-tabpanel", role: "tabpanel", id: "pm-pane-here", "aria-labelledby": "pm-tab-here" },
    tools,
    el("button", { class: "pm-item", type: "button", onclick: () => (open(false), setUiHidden(true)) }, el("span", { class: "pm-ico", "aria-hidden": "true" }, "🙈"), el("span", { class: "pm-txt" }, el("b", {}, "Hide the buttons"), el("small", {}, "The 👁 in the corner (or U) brings them back"))),
    el("button", { class: "pm-item", type: "button", "data-tip": "This game all around you, in a VR headset", onclick: () => (open(false), import("../vr/card.js").then((m) => m.openVr())) }, el("span", { class: "pm-ico", "aria-hidden": "true" }, "🥽"), el("span", { class: "pm-txt" }, el("b", {}, "VR view"), el("small", {}, "Quest 3S and other headsets"))),
    here === TOURNAMENT.word ? null : item(`/${TOURNAMENT.word}`, TOURNAMENT.icon, TOURNAMENT.name, "Best of 3, 5 or 10 games, one table"),
    el("p", { class: "pm-h" }, "🏟️ Sports"),
    el(
      "div",
      { class: "pm-sports" },
      LAUNCH_SPORTS.filter((s) => s.word !== here).map((s) => el("a", { class: "pm-sport", href: `/${s.word}`, title: s.name }, el("span", { "aria-hidden": "true" }, s.icon), el("small", {}, s.name))),
    ),
  );
  const tabs = [
    [`${me.icon} ${me.name}`, herePanel],
    [`${UNIVERSE.icon} ${UNIVERSE.name}`, uPanel],
  ].map(([label, pane], i) =>
    el("button", { class: "pm-tab", type: "button", role: "tab", "data-tab": i ? "universe" : "here", id: `pm-tab-${i ? "universe" : "here"}`, "aria-controls": `pm-pane-${i ? "universe" : "here"}`, "aria-selected": String(!i), tabindex: i ? "-1" : "0", onclick: () => pick(i), onkeydown: (e) => arrows(e, i) }, label),
  );
  // the tabs as tabs: one in the Tab order, the arrow keys (and Home, End) move between them
  const arrows = (e, i) => {
    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    pick(to);
    tabs[to].focus();
  };
  const pick = (i) => {
    tabs.forEach((t, k) => (t.setAttribute("aria-selected", String(k === i)), t.setAttribute("tabindex", k === i ? "0" : "-1")));
    herePanel.hidden = i !== 0;
    uPanel.hidden = i !== 1;
    if (i === 1) fillDistricts();
  };
  const panel = el("div", { class: "pm-panel", role: "dialog", "aria-label": `Menu: ${me.name}`, hidden: "" }, launch, el("div", { class: "pm-tabs", role: "tablist", "aria-label": "Which world's Menu" }, tabs), herePanel, uPanel);
  const btn = el("button", { class: "pm-btn", type: "button", "aria-label": "Menu", "aria-haspopup": "dialog", "aria-expanded": "false", title: "Menu: this page's party, the launch pad, the other sports, and Sendy Universe" }, el("span", { "aria-hidden": "true" }, "☰"));
  let free = null; // (engine/focus.js: the Menu is a window beside the page: focus goes in, and back to the ☰ on close)
  const open = (on) => {
    if (on) {
      // the page's party tools as its screen has them now
      const found = TOOLS.map((t) => [t, t.find()]).filter(([, e]) => shown(e));
      tools.replaceChildren(...(found.length ? [el("p", { class: "pm-h" }, `${me.icon} ${me.name}: the party`), ...found.map(([t, e]) => tool(t, e))] : []));
      pick(0);
    }
    panel.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
    if (on) free ??= trapFocus(panel, { modal: false, initial: launch, onEscape: () => open(false), returnTo: btn });
    else free?.(), (free = null); // (closed from inside, by Escape: focus goes back to the ☰; a tool has put it on its own control first)
  };
  btn.addEventListener("click", () => open(panel.hidden));
  addEventListener("keydown", (e) => e.key === "Escape" && !panel.hidden && (e.stopPropagation(), open(false)), true);
  addEventListener("pointerdown", (e) => !panel.hidden && !panel.contains(e.target) && !btn.contains(e.target) && open(false), true);
  document.body.append(btn, panel);
  document.body.classList.add("pm-on");
  warmAhead(); // (the sport pointed at: its loading screen opens on its clip)
  // the 🔊 beside the ☰ (music, game sounds, mute all), unless the page has its own in its row (golf's tools); and a
  // soft tap on every button
  uiClicks();
  setTimeout(() => document.querySelector(".ab-btn") || document.body.append(audioButton({ className: "ab-corner" })), 0);
}

rememberPlay(); // (this sport, golf or racing, and an invite's party code: the About page's way back)
if (document.body) install();
else addEventListener("DOMContentLoaded", install);
