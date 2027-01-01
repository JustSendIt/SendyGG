// The About page: two ways to learn the same thing.
//   Guide        Sendy's fun walk through every part of Sendy Universe (the 3D world and Send Town included), with a
//                short video (or a still) per part, the places to visit, and a quiz question each.
//   White paper  the same system as a clean, formal document.
// Module lists and function counts come from lib/world.json and the ABIs, so the
// page always matches the code. Everything else that changes with the platform comes from
// files game/tools/about-sync.mjs generates at every server start: the counts, the test totals
// of the last recorded run, What's new (a dated log of every change), and the modules and places
// no hand-written section covers yet, which get a section written from their own descriptions.
// Sendy's guided tour of this page is about-tour.js.
import { C, NET } from "../chain.js";
import { SFX, getAudio, onGate } from "../sfx.js";
import { P, save } from "../state.js";
import { clear, h } from "../ui.js";
import { GUIDE as ALL, PAPER, PARTS } from "./about-content.js";
import { toCome } from "./holidays.js";
import { burst, floatText } from "./juice.js";
import { reducedMotion } from "./loop.js";
import { dayLabel, newsSummary, summaryText } from "./news.js";
import { LOCATIONS, moduleOf, placeOf } from "./locations.js";
import { moduleFns } from "./meta.js";
import { homeHash } from "../meta/door.js";
import { useCss } from "./ui-game.js";
import { go } from "../nav.js";
import { AWAY_PAGES } from "../meta/sendlings/launchplan.js";
import { audioButton } from "./audiobtn.js";
import { did } from "./did.js";
import { fmtN as num } from "./fmt.js";

const GUIDE = ALL.filter((s) => !toCome(s)); // (a season's section joins at its second)

/** This page booted as an about page alone (main.js: no world, no HUD under it): the game is a page load away. */
const alone = () => document.documentElement.classList.contains("page-alone");
/** The last thing this browser played (js/lastplay.js: destinationOf's { kind, name, icon, … } plus href, or null for nothing yet). */
const lastPlayed = () =>
  import("../lastplay.js")
    .then((m) => m.lastPlay())
    .then((r) => {
      const u = r?.href ? new URL(r.href, location.origin) : null;
      return u && u.origin === location.origin && /^\/[a-z]*$/.test(u.pathname) ? { ...r, url: u } : null;
    })
    .catch(() => null);

/**
 * Back to what you were last playing (the owner: back to your last activity, not only the Universe), straight there now
 * that nothing asks for the launch pad on the way in: a page of its own (golf, a sport, racing, the Kingdom Realm's hub or sea)
 * with its party code, a page of the app (a land, the Universe) by its address. A browser that has played nothing yet
 * goes to the launch pad, sendy.gg/ (engine/home.js). From inside the game, back to the Universe is the world it hid.
 */
function backToPlay(last) {
  SFX.play("launch");
  const u = last?.url ?? null;
  if (!u) return alone() ? void location.assign("/") : go("home");
  const word = u.pathname.slice(1);
  if (AWAY_PAGES.includes(word)) return void location.assign(u.pathname + u.search + u.hash);
  const universe = !word || word === "world" || word === "map";
  if (universe && !alone()) return go(homeHash());
  location.assign(universe ? `/${homeHash()}` : u.pathname + u.search);
}

/** A card's "Open" from an about page alone: the game opens (its page load), then the card's thing. */
function carry(what) {
  try {
    sessionStorage.setItem("about.carry", JSON.stringify({ ...what, at: Date.now() }));
  } catch {}
  location.assign(`/${homeHash()}`);
}
/** main.js, once the game is up after a carry: opens what the card asked for (a Menu feature or a sheet). */
export function carryOn() {
  let c = null;
  try {
    c = JSON.parse(sessionStorage.getItem("about.carry") ?? "null");
    sessionStorage.removeItem("about.carry");
  } catch {}
  if (!c || Date.now() - (c.at ?? 0) > 10 * 60_000) return;
  if (c.feature) openFeature(c.feature);
  else if (c.sheet) import("./hud.js").then((m) => m.openSheet(c.sheet));
}

/** The generated facts and change log (game/public/meta/*.json), fetched once per page load. */
let factsAsk = null;
export function aboutFacts() {
  const get = (f) => fetch(f, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return (factsAsk ??= Promise.all([get("meta/about-facts.json"), get("meta/whats-new.json"), get("meta/shipped.json")]).then(([facts, news, shipped]) => ({ facts, news: newsOf(shipped?.entries, news?.entries, hiddenLine) })));
}
/**
 * What's new, a day at a time, newest first: every change the build shipped that day (shipped.json, made by each deploy
 * from its own history: game/tools/shipped.mjs), then that day's new modules, places, characters and features
 * (whats-new.json). Without a deploy's list (a local server), whats-new.json alone.
 */
// (the Kingdom Realm is the Send account's alone on the public game, the owner 2026-12-15: "Hide it from all other users")
const hiddenLine = (t) => !NET.ownerLands && /kingdom ?realm/i.test(String(t));
const shownModule = (m) => NET.ownerLands || m.id !== "realm";
export function newsOf(shipped = [], logged = [], hide = () => false) {
  const days = new Map();
  for (const e of [...shipped, ...logged]) {
    const items = days.get(e.date) ?? [];
    for (const t of e.items ?? []) if (!items.includes(t) && !hide(t)) items.push(t);
    days.set(e.date, items);
  }
  return [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, items]) => ({ date, items }));
}
/** Fills `el` once the facts arrive (the page draws at once and never waits on them). */
const whenFacts = (el, fill) => (aboutFacts().then((d) => fill(el, d)), el);

const about = () => (P.about ??= { seen: {}, quiz: {}, toured: false });

/** Draws the About page into root; tab is "guide" (default) or "paper". Returns a cleanup. */
export function mountAbout(root, { tab = "guide", onTour } = {}) {
  useCss("css/about.css");
  const page = h("div.about", { "data-tab": tab });
  const body = h("div#about-body.about-body", { role: "tabpanel", "aria-labelledby": `about-tab-${tab}` });
  const tabBtn = (id, label, tip) =>
    h("button.about-tab", { type: "button", role: "tab", id: `about-tab-${id}`, "aria-selected": String(tab === id), "aria-controls": "about-body", tabindex: tab === id ? "0" : "-1", "data-tab": id, "data-tip": tip, onclick: () => (go(`about/${id}`)) }, label);
  page.append(
    h(
      "header.about-head",
      h(
        "div.about-titles",
        h("div.kicker", "About Sendy Universe"),
        h("h1.about-title.display", tab === "paper" ? "The white paper" : "How it all works"),
        h("p.about-sub", tab === "paper" ? "The whole system as a formal document: architecture, ledger, modules, SendRH, seasons, AirDrop Parties, security, deployment, Robinhood Chain and the 3D world." : "Every part of Sendy Universe, the 3D world and Send Town included: short videos, real places to visit, and one question each."),
        whenFacts(h("p.about-counts.mute"), (el, { facts }) => {
          const c = facts?.counts;
          if (c) el.textContent = `${num(c.modules)} modules · ${num(c.functions)} contract functions · ${num(c.places)} places in ${num(c.regions)} regions${c.npcs ? ` · ${num(c.npcs)} characters` : ""} · updated ${facts.updated}`;
        }),
      ),
      h(
        "div.about-actions",
        h("nav.about-tabs", { role: "tablist", "aria-label": "Ways to learn" }, tabBtn("guide", "🎮 Guide", "The fun way: Sendy's guide with videos and quizzes"), tabBtn("paper", "📄 White paper", "The formal way: a clean white paper")),
        audioButton({ className: "btn btn-sm about-sound" }), // 🎵 music, 🔊 game sounds, 🔇 mute all (no HUD on the about page)
        h("button.btn.btn-ghost.btn-sm.about-tour-btn", { type: "button", "data-tip": "Sendy walks you through this page", onclick: () => onTour?.() }, "Tour with Sendy"),
        h("span.about-back-wrap", h("button.btn.btn-primary.btn-sm.about-back", { type: "button", "data-tip": "To the launch pad: pick your Sendling, then into Sendy Universe or any world" }, "🌌 Play Sendy Universe"), h("small.about-back-where", { hidden: true })),
      ),
    ),
    body,
  );
  root.append(page);
  // ← and → move between the two tabs (the tabs pattern); each is its own page, so the move opens it
  page.querySelector(".about-tabs").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    go(`about/${tab === "paper" ? "guide" : "paper"}`);
  });
  // the way back: to what this browser last played (a sport, golf, a race, the Colosseum, a land, the Universe)
  const back = page.querySelector(".about-back");
  let last = null;
  back.onclick = () => backToPlay(last);
  lastPlayed().then((r) => {
    last = r;
    if (!r) return;
    back.textContent = "🌌 Back to Sendy Universe";
    back.dataset.tip = `Back to ${r.name}, where you left off`;
    const where = page.querySelector(".about-back-where");
    where.textContent = `where you left off: ${r.icon ? `${r.icon} ` : ""}${r.name}`;
    where.hidden = false;
  });
  const off = tab === "paper" ? drawPaper(body) : drawGuide(body);
  return () => off?.();
}

// --- the Guide ----------------------------------------------------------------------------
function drawGuide(body) {
  const a = about();
  const nav = h("nav.guide-nav", { "aria-label": "In this part" });
  const list = h("div#guide-list.guide-list", { role: "tabpanel", tabindex: "-1" });
  const progress = h("div.guide-progress");
  const partBar = h("div.guide-parts", { role: "tablist", "aria-label": "Parts of the guide" });
  // on a phone the parts and their sections are two lists to pick from, side by side, so nothing needs a swipe sideways
  const goTo = (id) => document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  const pickPart = h("select.guide-pick", { "aria-label": "Part of the guide", "data-tip": "Pick a part of the guide", onchange: () => showPart(pickPart.value) });
  const pickSection = h("select.guide-pick", { "aria-label": "In this part", "data-tip": "Go to a section of this part", onchange: () => goTo(pickSection.value) });
  body.append(h("div.guide-picks", pickPart, pickSection), partBar, h("div.guide", h("aside.guide-side", progress, nav), list));
  const drawProgress = () => {
    const n = GUIDE.filter((s) => a.seen[s.id]).length;
    const q = GUIDE.filter((s) => a.quiz[s.id] === true).length;
    clear(
      progress,
      h("div.meter.meter-gold", h("div.meter-label", h("span", "Read"), h("b.meter-val", `${n}/${GUIDE.length}`)), h("div.meter-track", h("i.meter-fill", { style: { width: `${(100 * n) / GUIDE.length}%` } }))),
      h("div.meter.meter-ice", h("div.meter-label", h("span", "Quiz"), h("b.meter-val", `${q}/${GUIDE.length}`)), h("div.meter-track", h("i.meter-fill", { style: { width: `${(100 * q) / GUIDE.length}%` } }))),
    );
    for (const b of nav.querySelectorAll("button")) b.classList.toggle("seen", Boolean(a.seen[b.dataset.id]));
  };
  // the sections, grouped under their part
  const navItem = (s) => h("button.guide-nav-item", { type: "button", "data-id": s.id, "data-part": s.part ?? "start", "data-tip": s.line, onclick: () => goTo(s.id) }, h("span", { "aria-hidden": "true" }, s.icon), h("span", s.title));
  clear(
    nav,
    Object.entries(PARTS).flatMap(([part, name]) => {
      const items = GUIDE.filter((s) => (s.part ?? "start") === part);
      return items.length ? [h("div.guide-nav-part", { "data-part": part }, name), ...items.map(navItem)] : [];
    }),
  );
  const partSection = (s, part) => {
    const el = section(s, drawProgress);
    el.dataset.part = part;
    return el;
  };
  const news = whatsNewBox();
  news.dataset.part = Object.keys(PARTS)[0]; // (What's new opens the first part)
  list.append(news);
  for (const s of GUIDE) list.append(partSection(s, s.part ?? "start"));
  // anything the hand-written guide doesn't cover yet still gets a section, written from its own description
  const auto = autoSections();
  if (auto.length) {
    nav.append(h("div.guide-nav-part", { "data-part": "more" }, "More places"), ...auto.map((s) => navItem({ ...s, part: "more" })));
    for (const s of auto) list.append(partSection(s, "more"));
  }
  // One part of the guide at a time. The page stays still: the parts are tabs across the top, the open part's sections
  // are listed beside it (the contents) and scroll inside their own panel. The part last open is kept with the player.
  const parts = [...Object.entries(PARTS).filter(([p]) => GUIDE.some((s) => (s.part ?? "start") === p)), ...(auto.length ? [["more", "More places"]] : [])];
  let part = parts.some(([p]) => p === a.part) ? a.part : parts[0][0];
  const partTabs = parts.map(([p, name]) => h("button.guide-part", { type: "button", role: "tab", id: `guide-part-${p}`, "aria-controls": "guide-list", "data-part": p, "data-tip": `This part of the guide: ${name}`, onclick: () => showPart(p) }, name));
  partBar.append(...partTabs);
  clear(pickPart, parts.map(([p, name]) => h("option", { value: p }, name)));
  function showPart(p, { focus = false, keep = false } = {}) {
    if (!parts.some(([id]) => id === p)) return;
    part = p;
    if (a.part !== p) (a.part = p), save();
    partTabs.forEach((b) => {
      const on = b.dataset.part === p;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    list.setAttribute("aria-labelledby", `guide-part-${p}`);
    for (const el of list.children) el.hidden = el.dataset.part !== p;
    for (const el of nav.children) el.hidden = el.dataset.part !== p || el.classList.contains("guide-nav-part"); // (the tab names the part)
    pickPart.value = p;
    clear(pickSection, [...nav.querySelectorAll("button")].filter((b) => b.dataset.part === p).map((b) => h("option", { value: b.dataset.id }, b.lastChild.textContent)));
    if (!keep) list.scrollTop = 0;
  }
  partBar.addEventListener("keydown", (e) => {
    const i = parts.findIndex(([p]) => p === part);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: parts.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    showPart(parts[(to + parts.length) % parts.length][0], { focus: true });
  });
  showPart(part);
  // Sendy's tour (about-tour.js) points at sections by id: the part a section is in opens first
  showSection = (id) => {
    const el = document.getElementById(`guide-${id}`);
    if (el?.dataset.part && el.dataset.part !== part) showPart(el.dataset.part, { keep: true });
  };
  drawProgress();
  // a section counts as read once most of it has been on screen, or (a section taller than the
  // screen, like the Frontier's on a phone, can never be 35% visible) once it fills half the screen
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting || (e.intersectionRatio < 0.35 && e.intersectionRect.height < 0.5 * (e.rootBounds?.height || innerHeight))) continue;
        const id = e.target.dataset.id;
        for (const b of nav.querySelectorAll("button")) b.classList.toggle("here", b.dataset.id === id);
        if ([...pickSection.options].some((o) => o.value === id)) pickSection.value = id;
        did("guide", id);
        if (!a.seen[id]) {
          a.seen[id] = Date.now();
          save();
          drawProgress();
          checkScholar();
        }
      }
    },
    { threshold: [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1] },
  );
  for (const el of list.querySelectorAll(".guide-section")) io.observe(el);
  return () => (io.disconnect(), (showSection = null));
}
let showSection = null;
/** Opens the part of the guide a section is in (nothing when the guide is not on screen). */
export const showGuideSection = (id) => showSection?.(id);

function section(s, onChange) {
  const features = s.features ?? [];
  const mods = (s.module ?? []).map((id) => C.world?.modules.find((m) => m.id === id)).filter(Boolean).filter(shownModule);
  const groupMods = s.group ? (C.world?.modules ?? []).filter((m) => m.group === s.group).filter(shownModule) : [];
  // a module with no building (AirDrop Parties) goes to its own route: loc/<id> opens its sheet over the world
  const modCard = (m) => {
    const at = placeOf(m.id);
    return { icon: LOCATIONS[at]?.emoji ?? s.icon ?? "✨", name: LOCATIONS[at]?.name ?? m.title, text: m.summary, go: at ?? m.id, note: `${moduleFns(m).length} contract functions, every one playable` };
  };
  // a place card (Send Town's places share modules): its home place carries the module's function count
  const placeCard = (id) => {
    const L = LOCATIONS[id];
    if (!L) return null;
    const m = moduleOf(id);
    const note = !m ? null : placeOf(m.id) === id ? `${m.title}: ${moduleFns(m).length} contract functions, every one playable` : `Also plays ${m.title}`;
    return { icon: L.emoji, name: L.name, text: L.blurb, go: id, note };
  };
  const cards = [...features, ...[...mods, ...groupMods].map(modCard), ...(s.places ?? []).map(placeCard).filter(Boolean), ...(s.extra ?? [])];
  return h(
    "section.guide-section",
    { id: `guide-${s.id}`, "data-id": s.id },
    h("div.guide-section-head", h("span.guide-icon", { "aria-hidden": "true" }, s.icon), h("div", h("div.kicker", s.kicker), h("h2.guide-h.display", s.title), h("p.guide-line", s.line))),
    h("div.guide-grid", videoCard(s), h("div.guide-text", s.body.map((t) => h("p", t)))),
    cards.length
      ? h(
          "div.guide-cards",
          cards.map((c) =>
            h(
              "div.guide-card",
              h("span.guide-card-icon", { "aria-hidden": "true" }, c.icon),
              h("div", h("b", c.name), h("p", c.text), c.note ? h("small.mute", c.note) : null),
              c.go || c.sheet || c.feature
                ? h(
                    "button.btn.btn-ghost.btn-sm",
                    {
                      type: "button",
                      "data-tip": c.go === "map" ? "Back to the world" : c.go ? `Walk to ${c.name}` : `Open ${c.name}`,
                      onclick: () => (c.go ? go(c.go === "map" ? homeHash() : `loc/${c.go}`) : alone() ? carry(c.feature ? { feature: c.feature } : { sheet: c.sheet }) : c.feature ? openFeature(c.feature) : import("./hud.js").then((m) => m.openSheet(c.sheet))),
                    },
                    c.go ? "Go →" : "Open",
                  )
                : null,
            ),
          ),
        )
      : null,
    quizCard(s, onChange),
  );
}

/**
 * Opens one of the 3D world's Menu entries ("skyrace", "sea", "quirks", "social", "glitchdex"; "places" opens the
 * Menu at the places), in the world: some register their sheets only once the world is up, so it waits for it a moment.
 */
async function openFeature(id) {
  go(homeHash());
  const { Menu } = await import("../meta/menu.js");
  for (let i = 0; i < 40 && homeHash() === "world" && !window.meta?.flags?.visible; i++) await new Promise((r) => setTimeout(r, 150));
  if (id === "places") return Menu.open("places");
  if (Menu.run?.(id)) return; // (any entry, a button in this world's Menu or not: Support lives in Help)
  Menu.open();
  setTimeout(() => document.querySelector(`[data-feature="${id}"]`)?.click(), 40);
}

/**
 * The About page's videos and stills (owner, 2026-11-03: the old ones showed the owner's own name, rendered from this
 * Mac's save, and used a narration voice licensed for personal use only, so they were taken down and re-made). The new
 * ones come from a throwaway practice save with a made-up player (the cast's Sendy, Send ID @sendyfan), every frame's
 * on-screen text checked for a real name before encoding; captions only (VTT), and the game's own synthesized music.
 * false shows a "being re-made" note in their place.
 */
const MEDIA_ON = true;
// mute all (the 🔊 on every page) hushes the guide's videos as well, at once
onGate(() => document.querySelectorAll("video.guide-video").forEach((v) => (v.muted = getAudio().muted)));

/** A short explainer video: media/about/<id>.mp4, with a poster and captions; or, with `video: false`, a still (none yet with `picture: false`). */
function videoCard(s) {
  if (!MEDIA_ON && !s.auto) return h("figure.guide-video-wrap.guide-auto", h("span.guide-auto-icon", { "aria-hidden": "true" }, "🎬"), h("figcaption.mute", "This part's video is being re-made: it's back soon, with captions."));
  if (s.auto) return h("figure.guide-video-wrap.guide-auto", h("span.guide-auto-icon", { "aria-hidden": "true" }, s.icon), h("figcaption.mute", "Written from the module's own description: a full guide section is on its way."));
  if (s.video === false && s.picture === false) return h("figure.guide-video-wrap.guide-auto", h("span.guide-auto-icon", { "aria-hidden": "true" }, s.icon), h("figcaption.mute", `📷 ${s.title}: its picture is on its way.`));
  if (s.video === false) {
    const img = h("img.guide-still", { src: `media/about/${s.id}.jpg`, alt: `${s.title}: a picture from the game`, loading: "lazy", decoding: "async" });
    const wrap = h("figure.guide-video-wrap", img, h("figcaption.mute", `📷 ${s.still ?? `${s.title}. The Send Town video tours it all.`}`));
    img.addEventListener("error", () => wrap.classList.add("missing"));
    return wrap;
  }
  const src = `media/about/${s.id}.mp4`;
  const video = h("video.guide-video", { preload: "none", playsinline: true, controls: true, poster: `media/about/${s.id}.jpg`, "aria-label": `Video: ${s.title}` }, h("source", { src, type: "video/mp4" }), h("track", { kind: "captions", src: `media/about/${s.id}.vtt`, srclang: "en", label: "English", default: true }));
  const wrap = h("figure.guide-video-wrap", video, h("figcaption.mute", `▶ ${s.title}`));
  video.muted = getAudio().muted; // (mute all hushes the guide's videos too)
  video.addEventListener("play", () => {
    video.muted = getAudio().muted;
    SFX.play("click");
    document.querySelectorAll("video.guide-video").forEach((v) => v !== video && v.pause());
  });
  video.addEventListener("error", () => wrap.classList.add("missing"), true);
  return wrap;
}

function quizCard(s, onChange) {
  if (!s.quiz) return null;
  const a = about();
  const box = h("div.guide-quiz", { "data-id": s.id });
  const draw = () => {
    const done = a.quiz[s.id];
    clear(
      box,
      h("div.guide-quiz-q", h("span", { "aria-hidden": "true" }, "❓"), h("b", s.quiz.q)),
      h(
        "div.guide-quiz-options",
        s.quiz.options.map((o, i) =>
          h(
            `button.guide-quiz-opt${done !== undefined && i === s.quiz.answer ? ".right" : ""}`,
            {
              type: "button",
              "data-tip": "Pick this answer",
              disabled: done === true || null,
              onclick: (e) => {
                const ok = i === s.quiz.answer;
                if (a.quiz[s.id] !== true) a.quiz[s.id] = ok;
                save();
                if (ok) {
                  SFX.play("quest-complete");
                  burst(e.currentTarget, { kind: "stars", count: 18 });
                  floatText(e.currentTarget, "Correct!", { kind: "gain" });
                } else {
                  SFX.play("error-soft");
                  floatText(e.currentTarget, "Not quite", { kind: "loss" });
                }
                draw();
                onChange?.();
                checkScholar();
              },
            },
            o,
          ),
        ),
      ),
      done !== undefined ? h(`p.guide-quiz-why${done ? ".ok" : ""}`, done ? `✅ ${s.quiz.why}` : `Try again: ${s.quiz.why.split(":")[0]}…`) : null,
    );
  };
  draw();
  return box;
}

/**
 * What's new, at a glance: a sentence or two on the past week (news.js), the newest feature headlines, and the full
 * log behind "Read more", a day to a fold (the owner: the Guide's start is what a visitor sees first).
 */
function whatsNewBox() {
  return whenFacts(h("section.guide-news", { "aria-label": "What's new" }), (el, { news }) => {
    if (!news.length) return el.remove();
    const s = newsSummary(news);
    const day = (e) => h("details.guide-news-day", h("summary", h("b", dayLabel(e.date)), h("span.mute", ` · ${e.items.length} change${e.items.length === 1 ? "" : "s"}`)), h("ul.guide-news-list", e.items.map((t) => h("li", inline(t)))));
    clear(
      el,
      h("div.guide-news-head", h("span", { "aria-hidden": "true" }, "🆕"), h("h2.guide-news-title", "What's new")),
      h("p.guide-news-sum", summaryText(s)),
      s.headlines.length ? h("p.guide-news-new", h("b", "New lately: "), s.headlines.join(" · ")) : null,
      h("details.guide-news-more", h("summary", "Read more: the full log"), h("div.guide-news-days", news.map(day))),
    );
  });
}

/** Sections for the modules and places no hand-written section covers, built from their own descriptions. */
function autoSections() {
  const mods = C.world?.modules ?? [];
  const covered = new Set(GUIDE.flatMap((s) => s.module ?? []));
  const groups = new Set(GUIDE.map((s) => s.group).filter(Boolean));
  const ids = new Set(GUIDE.map((s) => s.id));
  for (const s of GUIDE) for (const p of s.places ?? []) if (moduleOf(p)) covered.add(moduleOf(p).id);
  const left = mods.filter((m) => !covered.has(m.id) && !groups.has(m.group) && !ids.has(m.id));
  const out = left.map((m) => {
    const at = placeOf(m.id);
    return { id: `auto-${m.id}`, part: "more", icon: LOCATIONS[at]?.emoji ?? "✨", kicker: m.group, title: m.title, line: LOCATIONS[at]?.blurb ?? m.summary, body: [m.summary], module: [m.id], video: false, auto: true };
  });
  // a place a hand-written section already shows as a card (Forge Peak's, in "The diamond" and "Your pocket diamond") is covered
  const placed = new Set([...GUIDE.flatMap((s) => [...(s.places ?? []), ...[...(s.features ?? []), ...(s.extra ?? [])].map((c) => c.go)]), ...mods.map((m) => placeOf(m.id))]);
  const strays = Object.keys(LOCATIONS).filter((id) => !placed.has(id) && !moduleOf(id));
  if (strays.length) out.push({ id: "auto-places", part: "more", icon: "🧭", kicker: "Places", title: "Also in Sendy Universe", line: "Places that read the chain for you.", body: ["These places don't send anything themselves: they read the chain and show it to you."], places: strays, video: false, auto: true });
  return out;
}

/** Reading the whole guide and acing every quiz earns a one-off reward. */
function checkScholar() {
  const a = about();
  if (a.scholar || !GUIDE.every((s) => a.seen[s.id]) || !GUIDE.every((s) => a.quiz[s.id] === true)) return;
  a.scholar = Date.now();
  P.shards += 50;
  save();
  import("./juice.js").then((j) => j.reveal({ title: "Scholar of Send", subtitle: "Every section read, every question right", icon: "🎓", rarity: "epic", note: "+50 💎 shards" }));
}

// --- the White paper --------------------------------------------------------------------------
function drawPaper(body) {
  const tocLink = (id, label) => h("li", h("a", { href: "/whitepaper", "data-tip": `Go to ${label.replace(/^\d+\. /, "")}`, onclick: (e) => (e.preventDefault(), document.getElementById(`paper-${id}`)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" })) }, label));
  const tocList = h("ol", PAPER.sections.map((s, i) => tocLink(s.id, `${i + 1}. ${s.title}`)));
  aboutFacts().then(({ news }) => news.length && tocList.append(tocLink("changes", `${PAPER.sections.length + 1}. Change log`)));
  const toc = h("nav.paper-toc", { "aria-label": "Contents" }, h("div.paper-toc-h", "Contents"), tocList);
  const doc = h(
    "article.paper",
    h("header.paper-head", h("h1.paper-title", PAPER.title), h("p.paper-subtitle", PAPER.subtitle), whenFacts(h("p.paper-version", PAPER.version), (el, { facts }) => facts && (el.textContent = `${PAPER.version} · updated ${facts.updated}`))),
    h("section.paper-abstract", h("h2", "Abstract"), h("p", inline(PAPER.abstract))),
    PAPER.sections.map((s, i) => h("section.paper-section", { id: `paper-${s.id}` }, h("h2", `${i + 1}. ${s.title}`), s.blocks.map(block))),
    whenFacts(h("section.paper-section", { id: "paper-changes" }), (el, { news }) => {
      if (!news.length) return el.remove();
      el.append(h("h2", `${PAPER.sections.length + 1}. Change log`), h("p.paper-note", "Compiled automatically at every start of the game server, by comparing the platform with the last time it was recorded."), h("ul", news.map((e) => h("li", h("b", `${e.date}: `), e.items.map((t, i) => [i ? "; " : "", ...inline(t)])))));
    }),
    h("footer.paper-foot", h("p", "This paper describes the code as it stands: module tables come from the module registry and the contract ABIs, and the counts, test totals and change log are generated from the platform itself.")),
  );
  const printBtn = h("button.btn.btn-ghost.btn-sm.paper-print", { type: "button", "data-tip": "Print it, or save it as a PDF", onclick: () => print() }, "🖨️ Print / PDF");
  body.append(h("div.paper-wrap", h("aside.paper-side", toc, printBtn), doc));
}

function block(b) {
  if (b.p) return h("p", inline(b.p));
  if (b.h) return h("h3", b.h);
  if (b.list) return h("ul", b.list.map((t) => h("li", inline(t))));
  if (b.note) return h("p.paper-note", inline(b.note));
  if (b.stats) return statsTable();
  if (typeof b.table === "string") return moduleTable(b.table.split(":")[1]);
  if (b.table) return h("table.paper-table", h("thead", h("tr", b.table.head.map((t) => h("th", t)))), h("tbody", b.table.rows.map((r) => h("tr", r.map((c) => h("td", inline(String(c))))))));
  return null;
}

/** Inline `code` in plain text. */
function inline(text) {
  return String(text).split(/(`[^`]+`)/).map((part) => (part.startsWith("`") && part.endsWith("`") ? h("code", part.slice(1, -1)) : part));
}

function moduleTable(group) {
  const all = C.world?.modules ?? [];
  if (group === "all") {
    const groups = [...new Set(all.map((m) => m.group))];
    const rows = groups.map((g) => {
      const ms = all.filter((m) => m.group === g);
      return [g, ms.length, ms.reduce((n, m) => n + m.facets.length, 0), ms.reduce((n, m) => n + moduleFns(m).length, 0)];
    });
    const core = C.world?.core ? moduleFns({ facets: C.world.core.facets }).length : 0;
    // the core is the diamond itself, not a module: it adds facets and functions, not a module
    rows.unshift(["Core (cut, loupe, ownership)", "–", C.world?.core?.facets.length ?? 3, core]);
    const tot = rows.reduce((t, r) => [t[0] + (Number(r[1]) || 0), t[1] + r[2], t[2] + r[3]], [0, 0, 0]);
    return h(
      "table.paper-table",
      h("caption", "Table 1. The system at a glance"),
      h("thead", h("tr", ["Group", "Modules", "Facets", "Functions"].map((t) => h("th", t)))),
      h("tbody", rows.map((r) => h("tr", r.map((c) => h("td", typeof c === "number" ? c.toLocaleString("en-US") : String(c))))), h("tr.paper-total", h("td", "Total"), tot.map((c) => h("td", c.toLocaleString("en-US"))))),
    );
  }
  const ms = all.filter((m) => m.group === group);
  if (!ms.length) return h("p.paper-note", "No modules registered in this group yet.");
  return h(
    "table.paper-table.paper-modtable",
    h("thead", h("tr", ["Module", "What it does", "Facets", "Functions"].map((t) => h("th", t)))),
    h(
      "tbody",
      ms.map((m) => {
        const f = moduleFns(m).length;
        // the units are for phones, where each row becomes a card ("2 facets · 22 functions")
        return h("tr", h("td", h("b", m.title), h("br"), h("code", m.id)), h("td", m.summary), h("td", { "data-unit": m.facets.length === 1 ? "facet" : "facets" }, String(m.facets.length)), h("td", { "data-unit": f === 1 ? "function" : "functions" }, String(f)));
      }),
    ),
  );
}

/** The test totals of the last recorded green run (game/.about/tests.json, via about-sync.mjs --tests). */
function statsTable() {
  return whenFacts(h("div.paper-stats", h("p.paper-note", "Reading the last recorded test run…")), (el, { facts }) => {
    const s = facts?.tests;
    if (!s) return clear(el, h("p.paper-note", "No test run has been recorded yet."));
    clear(
      el,
      h(
        "table.paper-table",
        h("thead", h("tr", ["Suite", "Tests"].map((t) => h("th", t)))),
        h(
          "tbody",
          h("tr", h("td", "Solidity (unit, fuzz, regression)"), h("td", num(s.solidity))),
          h("tr", h("td", "TypeScript (integration, whole-world play)"), h("td", num(s.mocha))),
          s.server ? h("tr", h("td", "Game server (sessions, relay, multiplayer, characters)"), h("td", num(s.server))) : null,
          h("tr.paper-total", h("td", `Total, passing on ${s.profiles} build ${s.profiles === 1 ? "profile" : "profiles"} (${s.date})`), h("td", num(s.total + (s.server ?? 0)))),
        ),
      ),
      s.stale ? h("p.paper-note", `The code has changed since this run was recorded (${s.date}); the totals are refreshed at the next full run.`) : null,
    );
  });
}
