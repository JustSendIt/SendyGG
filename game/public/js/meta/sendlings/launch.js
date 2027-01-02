// The launch pad, on sendy.gg/ itself (engine/home.js: `host`, on the page beside the season's card, no ✕; the
// owner, 2026-12-08: "add in the launcher on that page not as a pop up, then take the user to the other world routes from
// the launcher"; Menu → 🚀 Launch pad goes there): pick which of your Sendlings you play as, dress it, pick your live
// emotes, then go: Play into Sendy Universe (or the Playground), where you left off or warped to any place the Menu's
// Places list offers, or straight to another world's own address, the Sendlands or a sport's page (one list at the side:
// the worlds, then its Sports; under your Sendling the worlds of your own, made with the World Kit), and every stat of
// the Sendling picked (📊 Stats, above Dress). Opened over a page (no host: the old way, before a page of its own) it
// carries on to where that page was headed, and shows what's loading behind it in its foot.
//
// Playing as = sendlingSetActive (the party lobbies show each member's active Sendling: sendlingAccount(account).active,
// its look from sendlingInfo + wardrobeWornOf). Dressing = the Sendling panel's own wardrobe, right here
// (wardrobe-view.js: every slot, put on and take off, saved looks). Emotes = social/emote-picks.js: every emote you have,
// up to six of them live on keys 1–6 and the 😀 wheel.
import { h } from "../../ui.js";
import { SFX } from "../../sfx.js";
import { audioButton } from "../../engine/audiobtn.js";
import { RH } from "../../sendrh/rh.js";
import { rhName } from "../../sendrh/shell.js";
import { LOCATIONS, stateOf } from "../../engine/locations.js";
import { CLUB_REGION } from "../region.js";
import { go } from "../../nav.js";
import { partyCodeBox } from "../invites.js";
import { panelIsOpen, placeRegions, warpTo } from "../menu.js";
import { turntable } from "../social/wardrobe.js";
import * as C from "./chain.js";
import { bandOf, big, packColors, serialOf } from "./data.js";
import { ELEMENTS, gearTitle } from "./elements.js";
import { looksData } from "./look.js";
import { NET } from "../../net.js";
import { kitWordOf } from "../../routes.js";
import { createThumbs } from "./thumbs.js";
import { LAUNCH_SPORTS, TOURNAMENT, destinationOf, goLabel, roomFor, warpChoices, warpLabel, warpOf } from "./launchplan.js";
import { LANDS, REALM_HUB } from "../../routes.js";
import { spiralRegions } from "../worlds.js";
import { num as n, sleep } from "../../helpers.js";
import { warmAhead } from "../../engine/warm.js";

let openNow = null;

function css() {
  if (!document.querySelector('link[href="/css/launch.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/launch.css" }));
  for (const href of ["/css/meta-social.css", "/css/meta-sendlings.css"]) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
}

/**
 * Opens the launch pad (one at a time); resolves when the player launches or closes it.
 * @param o.to    where it carries on to (launchplan.js destinationOf): by default the address this page is at
 * @param o.host  an element of the page to sit in (sendy.gg/, engine/home.js): part of the page, not over it
 */
export function openLaunch({ to = null, host = null } = {}) {
  if (openNow) return openNow.done;
  if (host && !host.isConnected) return Promise.resolve("gone"); // (the page moved on before the pad was ready)
  warmAhead(); // (what Play or a game leads to is on its way before it's pressed)
  const inline = Boolean(host);
  css();
  const dest = to ?? destinationOf(location.pathname, location.search, location.hash, (id) => LOCATIONS[id]);
  const away = dest.kind === "page"; // (/launch: the page it goes on to is a page of its own)
  const universe = dest.kind === "universe";
  let resolveDone;
  const done = new Promise((r) => (resolveDone = r));
  const st = { ids: [], infos: [], active: 0n, sel: 0n, worn: [], looks: [], room: 0, account: null, alive: true };
  const status = h("p.lp-status", { role: "status", "aria-live": "polite" });
  const say = (t) => (status.textContent = t ?? "");
  const tt = turntable({ size: [280, 320], fill: 0.9 }); // (the owner, 2026-12-06: "fill 90% of the box that it's in")
  tt.el.classList.add("lp-turn");
  const thumbs = createThumbs({ w: 72, h: 84 });
  const who = h("div.lp-who");
  const mineEl = h("div.lp-mine"); // (a list to pick from only once there are Sendlings in it: drawMine)
  const dressEl = h("div.lp-dress");
  const emoteEl = h("div.lp-emotes");
  const warpSel = h("select.lp-warp", { "aria-label": "Where to play", "data-tip": "Any world or sport, or a place in Sendy Universe", onchange: () => picked(true) });
  const playBtn = h("button.btn.btn-primary.verb-big.lp-play", { type: "button", "data-tip": universe ? "Into the 3D world as your Sendling" : dest.party ? `On to ${dest.name}, into party ${dest.party}` : `On to ${dest.name}` }, goLabel(dest));
  // what's loading behind the pad (the loading screen's own progress: meta/loading.js), then that it's ready
  const loadBar = h("i");
  const loadTxt = h("small");
  const load = h("div.lp-load", { role: "status", hidden: true }, h("span.lp-load-bar", { "aria-hidden": "true" }, loadBar), loadTxt);
  const joinEl = h("div.lp-joinparty", partyCodeBox({ placeholder: "Party code" }));
  joinEl.querySelector("input").dataset.tip = "A party's code from a fren: golf, any sport, racing, skiing, surfing, climbing, Royale or the Colosseum";
  const sports = h(
    "div.lp-sports",
    // (first, over every game: a table of them all, and a fren's party by its code; the two share a row)
    h("a.lp-sport.lp-cup.chip.btnlike", { href: `/${TOURNAMENT.word}`, "data-sport": TOURNAMENT.id, "data-tip": "Up to 8 players: best of 3, best of 5 or a 10-game gauntlet across every game here", onclick: () => (SFX.play("launch"), window.SendyPad?.forget(), shut("sport")) }, h("span", { "aria-hidden": "true" }, TOURNAMENT.icon), h("b", h("i.lp-long", "Send "), TOURNAMENT.name.replace(/^Send /, "")), h("small", "Best of 3, 5 or 10", h("i.lp-long", " games"))),
    joinEl,
    LAUNCH_SPORTS.map((s) => h("a.lp-sport.chip.btnlike", { href: `/${s.word}`, "data-sport": s.id, "data-tip": `${s.name}: its own page, with parties by code or NPCs`, onclick: () => (SFX.play("launch"), window.SendyPad?.forget(), shut("sport")) }, h("span", { "aria-hidden": "true" }, s.icon), h("b", s.name))),
  );
  // the worlds you can play in, in two (the owner, 2026-12-06: "separate the Sendy Worlds and the Community Worlds into
  // two sections under worlds"): Sendy's own (meta/worlds.js, the Sendlands, the Kingdom Realm), then the community's:
  // the two castle lands ("put Robinhood and Arbitrum worlds under community worlds"), the players' published worlds
  // (the World Kit's list, js/kit/hub.js) and the way to add your own (worldguide.js).
  // The World Kit itself is on the left with your own worlds only ("take world kit out of the worlds section on the right
  // hand side and only keep it on the left"). Where the pad is headed lit (its Play is the foot's), the others straight there
  const WORLD_CHOICES = [
    { word: "world", icon: "🌌", name: "Sendy Universe", line: "The Crystal Palace and its districts", pic: "page-world" },
    { word: "playground", icon: "🛝", name: "Playground", line: "Where it began: Send Town and the story's chapters", pic: "playground-launchpad" }, // (the owner, 2026-12-06: not "the islands")
    { word: "citadel", icon: "🏰", name: "The Sendlands", line: "The high-stakes RPG land", pic: "page-citadel" },
    { word: REALM_HUB, icon: "👑", name: "The Kingdom Realm", line: "Fields, a city, woods, docks and sea", page: true, pic: "page-kingdomcity" },
  ]
    // (the Playground: @send's alone on the public game; the Kingdom Realm too, and the Sendlands show "Coming soon",
    // greyed and doing nothing, for anyone else: the owner, 2026-12-15, NET.ownerLands)
    .filter((w) => (w.word !== "playground" || NET.playground) && (w.word !== REALM_HUB || NET.ownerLands))
    .map((w) => (w.word === "citadel" && !NET.ownerLands ? { ...w, soon: true, line: "Coming soon" } : w));
  // the kit's two showcases (public/meta/kit/*.json), first in Community Worlds: fan worlds, so "(unofficial)" stays in
  // their names (they're still the kit's house worlds for XP and quests: meta/kitworlds.mjs)
  const CASTLE_WORLDS = [
    { word: "robinhoodworld", icon: "🟢", name: "Robinhood World (unofficial)", line: "A castle land made with the World Kit", pic: "page-robinhoodworld" },
    { word: "arbitrumworld", icon: "🔷", name: "Arbitrum World (unofficial)", line: "A castle land made with the World Kit", pic: "page-arbitrumworld" },
  ];
  const KIT_CHOICE = { word: "worlds", icon: "🛠️", name: "World Kit", line: "Build a world, or visit players' worlds" };
  const inPlayground = dest.path === "/playground";
  const here = universe ? (inPlayground ? "playground" : "world") : dest.path.replace(/^\//, "") || null; // (a world of your own too)
  // (a world's own picture, where you arrive in it: img/portals/, tools/portal-previews.mjs; one with none, its icon)
  const picOf = (w) => {
    const ico = h("span.lp-worldico", { "aria-hidden": "true" }, w.icon);
    return w.pic ? h("img.lp-worldpic", { src: `/img/portals/${w.pic}.webp`, alt: "", width: 480, height: 270, onerror: (e) => e.target.replaceWith(ico) }) : ico;
  };
  const worldBtn = (w) =>
    w.soon
      ? h(
          "div.lp-worldpick.lp-soon",
          { "data-word": w.word, role: "link", "aria-disabled": "true", "data-tip": `${w.name}: coming soon` },
          picOf(w),
          h("span.lp-soonbadge", { "aria-hidden": "true" }, "Coming soon"),
          h("span.lp-worldtxt", h("b", w.name), h("small", "Coming soon")),
        )
      : h(
      `${w.page ? "a" : "button"}.lp-worldpick${w.word === here ? ".on" : ""}`,
      {
        "data-word": w.word,
        ...(w.page ? { href: `/${w.word}` } : { type: "button" }), // (a page of its own: a link, as the sports are)
        "aria-current": w.word === here ? "true" : null,
        "data-tip": w.word === here && !inline ? `${w.name}: where you're headed` : `${w.name}: ${w.line}`,
        onclick: (e) => (w.page && w.word !== here ? (SFX.play("launch"), window.SendyPad?.forget(), shut("page")) : (e.preventDefault(), goWorld(w.word))),
      },
      picOf(w),
      h("span.lp-worldtxt", h("b", w.name), h("small", w.word === here && !inline ? "▶ You're headed here" : w.line)),
    );
  const worlds = h("div.lp-worlds", WORLD_CHOICES.map(worldBtn));
  const commEl = h("div.lp-worlds.lp-comm", ...CASTLE_WORLDS.map(worldBtn), h("small.dim", "…"));
  const guideBtn = h(
    "button.lp-worldpick.lp-addworld",
    { type: "button", "aria-label": "Add your own community world", "data-tip": "Add your own community world: how it works, step by step, and what's left for you", onclick: () => openGuide() },
    h("span.lp-worldico", { "aria-hidden": "true" }, "＋"),
    h("span.lp-worldtxt", h("b", "Add your own", h("i.lp-long", " community world")), h("small", "How it works, and what's left for you")),
  );
  const ownEl = h("div.lp-worlds.lp-own", h("small.dim", "…"));
  const statsEl = h("div.lp-statsfull");
  const statsSum = h("small.lp-fold-sum");
  const dressSum = h("span");
  const emoteSum = h("span");
  // the tabs (the stats and Dress tabs on a wide screen, as you left them; on a small one Play first, always, and 🪐 Worlds:
  // yours and the community's)
  const TABS = [
    ["worlds", "🎮", "Play", null, "Sendy's worlds and every game"],
    ["stats", "📊", "Stats", statsSum, "Your Sendling's stats: level, Shine, element, traits"],
    ["dress", "👕", "Dress", h("small.lp-fold-sum", dressSum, " ", emoteSum), "Dress your Sendling, every slot, and its six emote slots"],
    ["own", "🪐", "Worlds", null, "The worlds of your own, the community's, and the World Kit"],
  ];
  const tabbed = matchMedia("(max-width: 899px), (max-height: 560px)"); // (css/launch.css "with tabs")
  const face = (icon, word) => [h("i", { "aria-hidden": "true" }, icon), ` ${word}`];
  let tabNow = "worlds"; // (what to play first, everywhere; a wide screen has it at the side and shows Stats in the middle)
  try {
    tabNow = TABS.some(([k]) => k === localStorage.getItem("lp.part")) ? localStorage.getItem("lp.part") : "worlds";
  } catch {}
  if (tabbed.matches) tabNow = "worlds";
  const tabBtns = TABS.map(([key, icon, word, sum, tip]) => h("button.lp-tab", { type: "button", role: "tab", "data-tab": key, "aria-selected": String(key === tabNow), "data-tip": tip, onclick: () => pickTab(key) }, h("b", face(icon, word)), sum));
  // (no Sendling yet, on a screen with tabs: what gets you one sits beside them, and no 📊 Stats; css .nosend)
  const callBtn = h("button.lp-tab.lp-call", { type: "button", "data-tip": "Get your Sendling" });
  const setCall = (icon, word, tip, act) => (callBtn.replaceChildren(h("b", face(icon, word))), callBtn.setAttribute("aria-label", tip), (callBtn.dataset.tip = tip), (callBtn.onclick = act));
  const tabBar = h("div.lp-tabs", h("div.lp-tablist", { role: "tablist", "aria-label": "The launch pad's parts" }, tabBtns), callBtn);
  const panel = (key, body) => h("div.lp-panel", { role: "tabpanel", "data-panel": key }, body);
  function showTab(key) {
    tabNow = key;
    wrap.dataset.tab = key;
    for (const b of tabBtns) b.setAttribute("aria-selected", String(b.dataset.tab === key));
  }
  function pickTab(key) {
    showTab(key);
    try {
      localStorage.setItem("lp.part", key);
    } catch {}
    SFX.play("select");
  }
  // the Worlds panel: every way to play, all in view at once (the owner, 2026-12-11: "make the main view launchpad have all
  // the normal launch pad options. Don't have the only option be to go to the Sendy Universe"): the Sendy Worlds, every
  // sport, the Community Worlds and a party's code, with no tabs between them
  const wGroup = (key, title, ...kids) => h("div.lp-wgroup", { role: "group", "aria-label": title.replace(/^\S+ /, ""), "data-wgroup": key }, h("h4.lp-worlds-h", title), ...kids);
  // (on the page, sendy.gg/: nothing to close, it is the page; over a page, ✕ goes on)
  const close = inline ? null : h("button.lp-x", { type: "button", "aria-label": universe ? "Close the launch pad" : `Close the launch pad: on to ${dest.name}`, "data-tip": universe ? "Close: play on where you are" : `Close: on to ${dest.name}` }, "✕");
  const wrap = h(
    `div.lp${inline ? ".lp-inline" : ""}`,
    inline ? { role: "region", "aria-label": "Launch pad" } : { role: "dialog", "aria-modal": "true", "aria-label": "Launch pad" },
    h(
      "div.lp-card",
      close,
      audioButton({ className: "lp-sound" }), // 🎵 music, 🔊 game sounds, 🔇 mute all (the pad covers the HUD's 🔊)
      h("header.lp-head", h("img", { src: "/img/logo-128.png", alt: "", width: 40, height: 40 }), h("div", h("h2.display", "Launch pad"), h("p.lp-sub", RH.account > 0 ? `Ready, ${rhName() || "player"}? Pick your Sendling, dress it, pick your emotes, then play.` : "Ready? Pick your emotes, then play."))),
      // everything at once, no scrolling (the owner, 2026-12-08: "reduce scrolling on the launch pad so everything is
      // shown immediately ... use your space more wisely"): on a wide screen three columns, your Sendling and your own
      // worlds (the owner, 2026-12-05: "only have the user's own personal worlds be on the left hand side"), then who
      // you play as with its 📊 Stats and 👕 Dress as tabs (stats first: "the right hand side above the dress tab"), then
      // every world with the sports inside ("just have a sports section in the worlds"); on a phone your Sendling beside
      // the tabs, and under them Sendy's worlds and every game at once (room, below). A long list (the wardrobe, your
      // stats) scrolls inside its own panel, never the pad
      h(
        "div.lp-cols",
        h("div.lp-colA", h("div.lp-stage", tt.el, who), panel("own", h("section.lp-sec.lp-go", h("h3", "🪐 Your worlds"), ownEl))), // (no bricks: the owner, 2026-12-06)
        h("div.lp-colB", h("section.lp-sec.lp-playas", h("h3", "🧸 Play as"), mineEl), tabBar, panel("stats", h("div.lp-sec", statsEl)), panel("dress", h("div.lp-sec.lp-dressall", dressEl, h("h4.lp-emote-h", "😀 Emote slots"), emoteEl))),
        h(
          "div.lp-colC",
          panel(
            "worlds",
            h(
              "section.lp-sec.lp-go",
              h("h3", "🌍 Play anything"),
              wGroup("sendy", "🚀 Sendy Worlds", worlds),
              wGroup("sports", "🏟️ Sports", sports),
              wGroup("community", "🏘️ Community Worlds", commEl, guideBtn),
            ),
          ),
        ),
      ),
      h("div.lp-foot", playBtn, universe ? h("label.lp-warp-l", h("small", "Where to"), h("b.lp-warp-face", { "aria-hidden": "true" }, face("📍", "Where")), warpSel) : null, load, status),
    ),
  );

  const shut = (how = "close") => {
    if (!st.alive) return;
    st.alive = false;
    st.offEmotes?.();
    if (!inline) removeEventListener("keydown", onKey, true);
    clearInterval(loadTimer);
    sizes.disconnect();
    tabbed.removeEventListener("change", place);
    wrap.classList.remove("in");
    setTimeout(() => wrap.remove(), 300);
    tt.dispose();
    thumbs.dispose();
    openNow = null;
    resolveDone(how);
  };
  // Esc closes the pad, before the world's controls take it for the Menu (a sheet over the pad keeps its own Esc)
  const onKey = (e) => {
    if (e.key !== "Escape" || panelIsOpen() || !wrap.isConnected || wrap.hidden) return;
    if (e.target?.classList?.contains("ward-q") && e.target.value) return; // (Esc in the wardrobe's search clears it first)
    e.preventDefault();
    e.stopImmediatePropagation();
    const guide = wrap.querySelector(".lp-guide .lp-x"); // (the community world guide over it: that closes first)
    if (guide) return void guide.click();
    onward();
  };
  if (!inline) addEventListener("keydown", onKey, true);
  /** Closing is going on: to where the player was headed (/launch's page), else playing on where the page is. */
  const onward = (how = "close") => {
    shut(how);
    if (away) window.SendyPad?.go(dest);
  };
  if (close) close.onclick = () => (SFX.play("close"), onward());

  // --- where to warp in: the Menu's own places --------------------------------------------------------------------
  // grouped as the world in play has them (Sendy Universe's districts, or the Playground's islands); over a world
  // still loading, Sendy Universe's from its layout file
  // Play goes wherever the list beside it says: any world, any sport, or a place in Sendy Universe; as you left it
  const GO = [...WORLD_CHOICES, ...CASTLE_WORLDS].filter((w) => w.word !== here && !w.soon).map((w) => ({ ...w, go: `${w.icon} Play ${w.name.replace(/^The /, "the ")}` }));
  const SPORT_GO = [TOURNAMENT, ...LAUNCH_SPORTS].map((s) => ({ ...s, page: !LANDS.includes(s.word), go: `${s.icon} Play ${s.name}` }));
  const choiceOf = (v) => (String(v).startsWith("go:") ? [...GO, ...SPORT_GO].find((w) => `go:${w.word}` === v) : null);
  function picked(save = false) {
    const c = choiceOf(warpSel.value);
    playBtn.textContent = c ? c.go : warpLabel(warpSel.value, warpSel.selectedOptions[0]?.textContent) ?? goLabel(dest);
    playBtn.classList.toggle("wordy", playBtn.textContent.length > 27); // (four words: smaller where Play is narrow)
    warpSel.parentElement?.classList.toggle("on", Boolean(warpSel.value)); // (a small phone shows only its pin: lit for a place of your own choosing)
    const at = (playBtn.dataset.to = c?.word ?? here); // (lit: where Play goes)
    for (const el of wrap.querySelectorAll("[data-word], .lp-sport")) el.classList.toggle("on", (el.dataset.word ?? el.getAttribute("href").slice(1)) === at);
    if (save)
      try {
        localStorage.setItem("lp.to", warpSel.value);
      } catch {}
  }
  const fillWarps = (PR) => {
    let keep = warpSel.value;
    try {
      keep ||= localStorage.getItem("lp.to") ?? "";
    } catch {}
    const locs = Object.fromEntries(Object.keys(LOCATIONS).map((id) => [id, { name: LOCATIONS[id].name, emoji: LOCATIONS[id].emoji, region: PR.regionOf(id) }]));
    const opt = (value, label) => h("option", { value }, label);
    warpSel.replaceChildren(
      h("optgroup", { label: inPlayground ? "The Playground" : "Sendy Universe" }, opt("", inPlayground ? "🛝 The Playground" : "🌌 Sendy Universe")),
      h("optgroup", { label: "Other worlds" }, GO.map((w) => opt(`go:${w.word}`, `${w.icon} ${w.name}`))),
      h("optgroup", { label: "Sports" }, SPORT_GO.map((w) => opt(`go:${w.word}`, `${w.icon} ${w.name}`))),
      h("optgroup", { label: "Warp in at" }, warpChoices(locs, PR.regions, stateOf, PR.order, CLUB_REGION).filter((c) => c.value).map((c) => opt(c.value, c.label))),
    );
    warpSel.value = [...warpSel.options].some((o) => o.value === keep) ? keep : "";
    picked();
  };
  fillWarps(placeRegions());
  if (universe && !inPlayground && !window.meta?.layout) // (Sendy Universe still loading: its districts from its layout file)
    fetch("/meta/universe3d.json")
      .then((r) => r.json())
      .then((j) => st.alive && fillWarps(spiralRegions(j)))
      .catch(() => {});
  playBtn.onclick = async () => {
    SFX.play("launch");
    if (!universe) return onward("go"); // (a place or a land is loading behind the pad already)
    const other = choiceOf(warpSel.value);
    if (other?.page) return window.SendyPad?.forget(), shut("page"), void location.assign(`/${other.word}`);
    if (other) return goWorld(other.word);
    const target = warpOf(warpSel.value);
    shut("universe");
    const home = dest.path === "/playground" ? "playground" : "world"; // (the Playground plays on in the Playground)
    if (location.pathname !== `/${home}`) go(home, { exact: true });
    if (target) for (let i = 0; i < 60 && !warpTo(target); i++) await sleep(500); // (the world may still be loading)
  };
  /** A world from the list: where the pad is headed plays (the foot's Play), another goes straight there. */
  function goWorld(word) {
    if (word === here) return void playBtn.click();
    SFX.play("launch");
    window.SendyPad?.forget();
    shut(word === "world" || word === "playground" ? "universe" : "lands");
    go(word, { exact: true }); // (another world or a land: a fresh page, main.js hops past the pad)
  }
  if (away && !document.querySelector(`link[rel="prefetch"][href="${dest.path}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "prefetch", href: dest.path }));

  // --- the loader: what's loading behind the pad -------------------------------------------------------------------
  let loading = false;
  const loadTimer = setInterval(() => {
    const L = window.SendyLoading;
    if (L?.isOpen) {
      loading = true;
      load.hidden = false;
      loadBar.style.width = `${L.pct}%`;
      loadTxt.textContent = `🚀 ${L.where || dest.name}: ${L.stage ? `${L.stage.toLowerCase()} · ` : ""}${L.pct}%`;
    } else if (loading) {
      clearInterval(loadTimer);
      load.classList.add("ready");
      loadBar.style.width = "100%";
      loadTxt.textContent = `✓ ${L?.where || dest.name} is ready`;
    }
  }, 250);

  // --- the Sendlings you can play as ------------------------------------------------------------------------------
  async function read() {
    if (!(RH.account > 0) || !C.hasSendlings()) return void Object.assign(st, { account: null, infos: [], boxes: 0, sel: 0n });
    const a = await C.accountOf();
    st.account = a;
    st.active = big(a.active);
    const ids = await C.idsOf();
    const infos = await Promise.all(ids.slice(0, 60).map((id) => C.infoOf(id).catch(() => null)));
    st.infos = infos.filter((v) => v && n(v.status) === 4);
    st.boxes = infos.filter((v) => v && [1, 2, 3].includes(n(v.status))).length;
    if (!st.sel || !st.infos.some((v) => big(v.id) === st.sel)) st.sel = st.active || (st.infos[0] ? big(st.infos[0].id) : 0n);
  }

  function drawMine() {
    wrap.classList.toggle("nosend", !st.account || !st.infos.length); // (no list to pick from)
    for (const [k, v] of [["role", "listbox"], ["aria-label", "Your Sendlings"]]) st.infos?.length && st.account ? mineEl.setAttribute(k, v) : mineEl.removeAttribute(k);
    if (!st.account) {
      const signUp = () => (shut(), import("../../engine/guest.js").then((m) => m.signUp()));
      setCall("🆔", "Sign up", "Sign up free: make your Send ID (no wallet needed)", signUp);
      mineEl.replaceChildren(
        h("p.dim", "A free Send ID gets you your own Sendling: open a present and pick one."),
        // (the pad's one sign-up nudge: Stats and Dress just say what shows there; white, as gold is for rewards)
        h("button.btn.btn-ghost", { type: "button", "data-tip": "Make your free Send ID (no wallet needed)", onclick: signUp }, "🆔 Sign up free"),
      );
      return;
    }
    if (!st.infos.length) {
      const present = !st.account?.starterClaimed || st.boxes > 0, box = () => openSheet("box");
      if (present) setCall("🎁", "Open", "Open your free present: ten Sendlings inside, and the one you pick is you", openPresent);
      else setCall("🎁", "Open", "Open the Toy Box to get a Sendling", box);
      mineEl.replaceChildren(
        h("p.dim", present ? "No Sendling yet: your free present is waiting." : "No Sendling yet."),
        present
          ? h("button.btn.btn-ghost", { type: "button", "data-tip": "Open your free present: ten Sendlings inside, and the one you pick is you", onclick: openPresent }, "🎁 Open my present")
          : h("button.btn.btn-ghost", { type: "button", "data-tip": "Open the Toy Box to get a Sendling", onclick: box }, "🎁 Toy Box"),
      );
      return;
    }
    mineEl.replaceChildren(
      ...st.infos.map((v) => {
        const id = big(v.id);
        const pic = h("span.lp-thumb", { "aria-hidden": "true" });
        const name = v.name || `Sendling #${serialOf(id)}`;
        const card = h(
          `button.lp-pick${id === st.sel ? ".on" : ""}`,
          { type: "button", role: "option", "aria-label": name, "aria-selected": String(id === st.sel), "data-tip": id === st.active ? `${name}: you play as it now` : `Play as ${name}`, "data-fn": "SendlingCareFacet.sendlingSetActive", onclick: () => pickOne(id) },
          pic,
          h("b", name.replace(/^Sendling (?=#)/, "")),
          h("small", id === st.active ? "▶ You" : `Lv ${n(v.level)}`),
        );
        C.wornOf(id).then((worn) => thumbs.snap(C.lookOf(v, worn))).then((cv) => cv && pic.replaceChildren(cv)).catch(() => {});
        return card;
      }),
    );
  }

  async function pickOne(id) {
    if (st.sel === id && st.active === id) return;
    st.sel = id;
    SFX.play("select");
    drawMine();
    await drawSel();
    if (st.active !== id) {
      say("Switching…");
      const r = await C.setActive(id);
      say(r ? "" : "That didn't switch: try again in a moment.");
      if (r) {
        st.active = id;
        window.metaSendlings?.refresh?.();
        drawMine();
      }
    }
  }

  // --- the selected one, turning, and its quick dress ---------------------------------------------------------------
  async function drawSel() {
    const v = st.infos.find((x) => big(x.id) === st.sel);
    if (!v) {
      tt.dress({ colors: window.metaSocial?.players?.me?.colors ?? null });
      who.replaceChildren(h("b", "Sendy"), h("small.dim.lp-who-hint", "until you adopt a Sendling"));
      drawStats(null);
      return drawDress(null);
    }
    const id = big(v.id);
    const [worn, looks] = await Promise.all([C.wornOf(id).catch(() => Array(16).fill(0n)), C.looksOf(id).catch(() => [[], 0n])]);
    if (!st.alive || st.sel !== id) return;
    st.worn = worn;
    st.looks = [...looks[0]];
    st.room = n(looks[1]);
    tt.dress({ sendling: C.lookOf(v, worn) });
    who.replaceChildren(h("b", v.name || `Sendling #${serialOf(id)}`), h("small.dim", `Lv ${n(v.level)} · ✨ Shine ${n(v.shine)}`));
    drawStats(v);
    drawDress(id);
  }

  // every stat and the chain's facts on the Sendling picked (the owner, 2026-12-05: "whichever sendling a user has selected
  // they can see all the stats and meta data of their sendling"): sendlingInfo, and stats.js for its skills, element and Frenship
  async function drawStats(v) {
    if (!v) {
      statsSum.textContent = "";
      statsEl.replaceChildren(h("p.dim", RH.account > 0 ? "Adopt a Sendling from a Toy Box (🧸 My Sendling) and its stats show here." : "Your Sendling's stats show here."));
      return;
    }
    const id = big(v.id);
    const [S, L, kit] = await Promise.all([import("./stats.js"), looksData().catch(() => null), import("../../screens/kit.js")]);
    const [s, pl, now] = await Promise.all([S.statsOf(id).catch(() => null), S.playOf(id).catch(() => null), kit.now().catch(() => Date.now() / 1000)]);
    if (!st.alive || st.sel !== id) return;
    const lv = n(v.level), pal = packColors(L, n(v.tint));
    const el = s?.element != null ? ELEMENTS[s.element] : null;
    const band = (k) => (L ? bandOf(k === 4 ? L.eyeShape.bands : L.eyeColour.bands, n(v.traits[k]))?.name : null) ?? String(n(v.traits[k]));
    const when = (t) => (n(t) ? new Date(n(t) * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "—");
    const row = (k, val, tip = null) => [h("dt", k), h("dd", tip ? { "data-tip": tip } : {}, val)];
    statsSum.textContent = `Lv ${lv} · ✨ ${n(v.shine).toLocaleString("en-US")}${el ? ` · ${el.icon}` : ""}`;
    statsEl.replaceChildren(
      h(
        "div.lp-facts",
        h("span.chip", { "data-tip": `XP ${n(v.xp).toLocaleString("en-US")}${lv < 99 ? `: ${n(v.xpToNext).toLocaleString("en-US")} more to Lv ${lv + 1}` : ": the top level"}` }, `⭐ Lv ${lv}${s ? ` (started at ${s.baseLevel})` : ""}`),
        h("span.chip", { "data-tip": `Shine Score: its base Shine ${n(v.baseShine)} plus ${n(v.wardrobeShine)} from what it wears` }, `✨ Shine ${n(v.shine).toLocaleString("en-US")}`),
        h("span.chip", { "data-tip": "Base Shine: its base rarity score, set by the level it started at" }, `🌟 Base ${n(v.baseShine)}`),
        el ? h("span.chip.sl-el-chip", { style: { "--el": el.palette.body }, "data-tip": `Its element, from its Toy Box: ${gearTitle(s.element, s.gearTier)}, gear tier ${s.gearTier}${s.toPick ? ` (${s.toPick} to pick in 🌀 Element)` : ""}` }, `${el.icon} ${el.name} · T${s.gearTier}`) : null,
        h("span.chip.sl-tint", { style: pal ? { "--a": pal.primary, "--b": pal.secondary, "--c": pal.accent } : {}, "data-tip": "Its tint pack: the colors it wears in the world" }, h("i", { "aria-hidden": "true" }), v.tintName),
        h("span.chip", { "data-tip": `Eye Shape ${n(v.traits[4])}` }, `👁️ ${band(4)}`),
        h("span.chip", { "data-tip": `Eye Color ${n(v.traits[5])}` }, `🎨 ${band(5)} eyes`),
      ),
      h("div.lp-traits", ["⚡ Energy", "🪨 Grit", "😎 Moxie", "🧠 Brains"].map((t, i) => h("span", { "data-tip": `${t.slice(3)}: ${n(v.shown[i])} with what it wears (base ${n(v.base[i])}, with its tint pack and skill points ${n(v.traits[i])})` }, h("b", String(n(v.shown[i]))), h("small", t)))),
      ...(s ? [S.skillsEl(s)] : []),
      h(
        "dl.lp-meta",
        row("XP", `${n(v.xp).toLocaleString("en-US")}${lv < 99 ? ` (${n(v.xpToNext).toLocaleString("en-US")} to Lv ${lv + 1})` : ""}`),
        row("Frenship", s ? S.frenshipText(s, pl, now) : String(n(v.friendship)), S.FRENSHIP_RULE),
        row("Skill points", `${n(v.skillPoints) - n(v.spent)} free of ${n(v.skillPoints)}`, "One for every 3 levels; spent on Energy, Grit, Moxie and Brains in 🧸 My Sendling"),
        row("Respecs", String(n(v.respecs))),
        row("Fuel", `${kit.fmtSend(big(v.fuel), 0)} (stake ${kit.fmtSend(big(v.minFuel), 0)})`, "Its Fuel: the stake stays until a Send-off"),
        row("Treats today", String(n(v.treatsToday))),
        row("Serial", `#${n(v.serial)} (batch ${n(v.batch)})`),
        row("Adopted", when(v.adoptedAt)),
        row("Status", v.rented ? `Rented until ${when(v.rentUntil)}` : v.active ? "▶ Playing as it" : "Resting"),
        row("Wearing", `${st.worn.filter((w) => big(w)).length} pieces`),
        row("Saved looks", `${st.looks.length} of ${st.room || st.looks.length}`),
        row("Id", `…${String(id).slice(-10)}`, `Its ledger id: ${id}`),
      ),
      h("button.btn.btn-ghost.btn-sm.lp-wardrobe", { type: "button", "data-tip": "🧸 My Sendling: its skill points, treats, jobs and the rest", onclick: () => openSheet("mine") }, "🧸 Everything in My Sendling"),
    );
  }

  // the worlds of your own (the World Kit, js/kit/hub.js): a Send ID's from the server, a guest's sandbox in this
  // browser; with none, the way to build one
  async function drawOwn() {
    let list = [];
    if (RH.account > 0) {
      const r = await fetch(`/api/rh/meta/kit?op=mine${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      list = (j?.worlds ?? []).filter((w) => w.status !== "removed").map((w) => ({ word: kitWordOf(w.slug), icon: "🪐", name: w.name || w.slug, line: w.status === "published" ? "Published" : "Private: only you" }));
    } else {
      let draft = null;
      try {
        draft = localStorage.getItem("kit.sandbox");
      } catch {}
      if (draft) list = [{ word: kitWordOf("sandbox"), icon: "🧪", name: "Your sandbox", line: "Kept in this browser" }];
    }
    if (!st.alive) return;
    ownEl.replaceChildren(
      ...list.map(worldBtn),
      ...(list.length ? [] : [h("p.dim.lp-own-none", "No worlds of your own yet: build one with the World Kit, no code needed.")]),
      worldBtn(KIT_CHOICE), // (the World Kit's hub, here alone: your worlds, a new one, everyone's)
    );
  }

  // the Community Worlds: the castle lands, then the players' published worlds, most visited first (the World Kit's
  // list, /api/rh/meta/kit op=list: its "worlds", never the house worlds)
  let kitState = { publishOpen: true };
  async function drawCommunity() {
    const r = await fetch(`/api/rh/meta/kit?op=list${NET.testnet ? "&net=testnet" : ""}`, { credentials: "same-origin" }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (!st.alive) return;
    kitState = { publishOpen: j?.publishOpen !== false };
    const list = (j?.worlds ?? []).slice(0, 6).map((w) => ({ word: kitWordOf(w.slug), icon: w.community ? "👥" : "🪐", name: w.name || w.slug, line: `${w.community ? "A community's world" : "A player's world"} · ${n(w.visits).toLocaleString("en-US")} visit${n(w.visits) === 1 ? "" : "s"}` }));
    commEl.replaceChildren(...CASTLE_WORLDS.map(worldBtn), ...list.map(worldBtn), ...(list.length ? [] : [h("p.dim.lp-own-none", j ? "No players' worlds yet: be the first." : "Couldn't read the players' worlds just now.")]));
  }
  async function openGuide() {
    const { worldGuide } = await import("./worldguide.js");
    if (!st.alive) return;
    worldGuide({ host: wrap, publishOpen: kitState.publishOpen, onEdit: (slug) => (SFX.play("launch"), window.SendyPad?.forget(), shut("lands"), slug), onKit: () => goWorld("worlds") });
  }

  // the wardrobe right here (the owner, 2026-12-05: "allow a user to dress their sendlings directly from this screen"):
  // the Sendling panel's own view (wardrobe-view.js), every slot, put on and take off in place, its saved looks. No
  // colours: a Sendling's look is its own, from its Toy Box.
  const dressState = { slot: null }; // (the slot picked, kept as it redraws)
  const dressAfter = async (r, then) => {
    if (r) {
      await refreshSel();
      then?.(r);
    }
    return r;
  };
  const fullBtn = () => h("button.btn.btn-ghost.lp-wardrobe", { type: "button", "data-tip": "The Sendling panel's wardrobe: every slot, the season's prize, the Vehicle wrap", onclick: () => openSheet("dress") }, "👕 Full wardrobe");
  async function drawDress(id) {
    if (!id) dressSum.textContent = "";
    if (!id) return void dressEl.replaceChildren(h("p.dim", st.account ? "Play as a Sendling (above) and dress it here, every slot." : "Your Sendling's wearables show here, every slot."));
    if (!C.hasWardrobe()) return void dressEl.replaceChildren(h("p.dim", "This world has no Wardrobe module yet."));
    const { wardrobeView } = await import("./wardrobe-view.js");
    const view = await wardrobeView(id, { say, after: dressAfter, state: dressState });
    if (!st.alive || st.sel !== id) return;
    const on = st.worn.filter((x) => big(x)).length;
    dressSum.textContent = on ? `${on} on` : "Nothing on";
    dressEl.replaceChildren(view.grid, view.listHead, view.list, h("h4", "Saved looks"), view.looksEl, fullBtn());
  }
  // --- emotes: every one you have, up to six live in the game (social/emote-picks.js; the owner, 2026-12-05) ---------
  async function drawEmotes() {
    const [{ EMOTE, SENDY_EMOTES, LIVE_MAX }, E] = await Promise.all([import("../social/emote-list.js"), import("../social/emote-picks.js")]);
    if (!st.alive) return;
    st.offEmotes ??= E.onLiveChange(() => st.alive && drawEmotes()); // (the chain's arrive: redrawn)
    const own = E.ownedEmotes(), live = E.liveEmotes(), onSendling = E.liveOnSendling();
    const locked = SENDY_EMOTES.filter((e) => !own.includes(e));
    emoteSum.textContent = live.map((e) => EMOTE[e].emoji).join(" ");
    const toggle = (name) => {
      const r = E.toggleLive(name);
      SFX.play("select");
      say(r.full ? `${LIVE_MAX} are live: turn one off first.` : r.last ? "One stays live, so the 😀 wheel is never empty." : "");
      drawEmotes();
    };
    const chip = (name) => {
      const em = EMOTE[name], key = live.indexOf(name) + 1, coming = !E.canPutOn(name);
      const tip = coming ? `${em.label}: on its way to your Send ID as an item` : key ? `${em.label}: ${onSendling ? `in slot ${key} on your Sendling` : "live"}, key ${key} and the 😀 wheel (press to take it off)` : `${em.label}: press to ${onSendling ? "put it on your Sendling" : "make it live"}`;
      return h(
        `button.lp-emote${key ? ".on" : ""}`,
        { type: "button", disabled: coming, title: coming ? tip : null, "aria-pressed": String(Boolean(key)), "data-tip": tip, onclick: () => toggle(name) },
        h("i", { "aria-hidden": "true" }, em.emoji),
        h("b", em.label),
        h("small", key ? `key ${key}` : "off"),
      );
    };
    const lock = (name) => h("span.lp-emote.locked", { title: `${EMOTE[name].label}: unlock it in the Starter Pass, its day-7 chest or the shard shop` }, h("i", { "aria-hidden": "true" }, EMOTE[name].emoji), h("b", EMOTE[name].label), h("small", "🔒"));
    emoteEl.replaceChildren(
      ...[
        h("p.lp-emote-n", onSendling ? `${live.length} of its ${LIVE_MAX} emote slots on, for the 😀 wheel` : `${live.length} of ${LIVE_MAX} live on the 😀 wheel`, h("i.lp-long", onSendling ? ` and keys 1–${live.length}: your emotes are items now` : ` and keys 1–${live.length}, in the order you turn them on`)),
        h("div.lp-emote-list", { role: "group", "aria-label": "Your emotes: press one to make it live, or to take it off" }, own.map(chip)),
        locked.length ? h("small.lp-emote-n", `🔒 ${locked.length} more to unlock: the Starter Pass, its day-7 chest, the shard shop.`) : null,
        locked.length ? h("div.lp-emote-list", locked.map(lock)) : null,
      ].filter(Boolean),
    );
  }

  const refreshSel = async () => (await read(), drawMine(), drawSel(), window.metaSendlings?.refresh?.());

  // --- the wardrobe (and the Toy Box) over the pad: the pad steps aside and comes back as it closes ---------------------
  // (on the page, sendy.gg/: the sheet slides in over it and the present plays over it, the pad stays where it is)
  async function openSheet(focus, slot = null) {
    const m = await import("./index.js");
    if (!inline) wrap.hidden = true;
    await m.openSendling(focus, slot);
    await sleep(300);
    while (st.alive && panelIsOpen()) await sleep(400);
    if (!st.alive) return;
    wrap.hidden = false;
    refreshSel();
  }
  async function openPresent() {
    if (!inline) wrap.hidden = true;
    const { playPresent } = await import("./present.js");
    await playPresent();
    if (!st.alive) return;
    wrap.hidden = false;
    refreshSel();
  }

  // --- everything to play in view ---------------------------------------------------------------------------------
  // (the owner, 2026-12-08: "reduce scrolling on the launch pad so everything is shown immediately"; 2027-01-02, "Yes, fix
  // it", to a phone's list scrolling in a strip): the pad tries its layouts from the roomiest down (launchplan.js ROOMS,
  // css/launch.css [data-room]) and keeps the first in which every world and every game shows. Measured, never worked out
  // from the screen's size: the season's card, one more game or bigger letters all take their share of it
  const playPanel = wrap.querySelector('[data-panel="worlds"]'), playSec = playPanel.firstElementChild;
  const community = playPanel.querySelector('[data-wgroup="community"]');
  function fitRoom() {
    if (tabNow === "own" && getComputedStyle(tabBtns.find((b) => b.dataset.tab === "own")).display === "none") showTab("worlds"); // (a screen that has them beside it)
    const open = [...wrap.querySelectorAll(".lp-panel")].find((p) => p.scrollTop > 0), at = open?.scrollTop;
    wrap.dataset.tab = "worlds"; // (as its Play tab shows it, whichever is open: a tab never changes the pad's shape)
    roomFor((r) => ((wrap.dataset.room = r), playPanel.scrollHeight <= playPanel.clientHeight + 1));
    wrap.dataset.tab = tabNow;
    if (open) open.scrollTop = at;
  }
  /** With tabs the Community Worlds sit under your own (🪐 Worlds), so 🎮 Play is Sendy's worlds and the games alone. */
  function place() {
    (tabbed.matches ? ownEl.parentElement : playSec).append(community);
    fitRoom();
  }
  // (again when the screen changes, or when something in the pad takes more room: a message in the foot, a party code's answer)
  let fitting = 0;
  const sizes = new ResizeObserver(() => (cancelAnimationFrame(fitting), (fitting = requestAnimationFrame(() => st.alive && fitRoom()))));
  // (your Sendling is a button too where it stands beside the tabs: a tap, not a drag, opens what it wears)
  let down = null;
  tt.el.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
  tt.el.addEventListener("click", (e) => tabbed.matches && st.account && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8 && pickTab("dress"));

  wrap.dataset.tab = tabNow;
  (host ?? document.body).append(wrap);
  place();
  tabbed.addEventListener("change", place);
  for (const e of [host ?? wrap, playSec, playBtn.parentElement]) sizes.observe(e);
  for (const l of document.querySelectorAll('link[href="/css/launch.css"], link[href="/css/meta-social.css"]')) if (!l.sheet) l.addEventListener("load", fitRoom, { once: true });
  document.fonts?.ready.then(() => st.alive && fitRoom());
  requestAnimationFrame(() => wrap.classList.add("in"));
  // on the page (sendy.gg/), keyboard focus starts on Play, the one main action, unless the player is already somewhere
  if (inline && (!document.activeElement || document.activeElement === document.body || document.activeElement.closest?.(".title-screen"))) playBtn.focus({ preventScroll: true });
  SFX.play("open");
  drawEmotes().catch(() => {});
  drawOwn().catch(() => ownEl.replaceChildren(h("small.dim", "Couldn't read your worlds just now.")));
  drawCommunity()
    .catch(() => commEl.replaceChildren(...CASTLE_WORLDS.map(worldBtn), h("small.dim", "Couldn't read the players' worlds just now.")))
    .then(() => st.alive && fitRoom());
  (async () => {
    try {
      await read();
      if (!st.alive) return;
      // (no Send ID: no stats to show and nothing to dress. The emotes are there, and on a small screen the worlds)
      wrap.classList.toggle("guest", !st.account);
      const dressTab = tabBtns.find((b) => b.dataset.tab === "dress");
      dressTab.querySelector("b").replaceChildren(...(st.account ? face("👕", "Dress") : face("😀", "Emotes")));
      dressTab.dataset.tip = st.account ? TABS.find(([k]) => k === "dress").at(-1) : "Your emotes: which six are live in the game";
      if (!st.account && tabNow === "stats") showTab(tabbed.matches ? "worlds" : "dress");
      drawMine();
      fitRoom();
      await drawSel();
    } catch (e) {
      say(`Couldn't read your Sendlings: ${e?.message ?? e}`);
      drawDress(null);
    }
  })();
  openNow = { done, shut, host };
  return done;
}

/** Takes the pad down (sendy.gg/ moving on to a world: engine/home.js); `host` only the one in it. */
export function shutLaunch(host = null) {
  if (openNow && (!host || openNow.host === host)) openNow.shut("away");
}
