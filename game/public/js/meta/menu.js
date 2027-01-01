// The Menu (UNIVERSE.md §9): always one press away (the HUD's ☰ button, Tab
// or Esc in the world, M for the places), on every screen. Its first level:
// Places by region (one click opens a place, warping you to its door in the 3D
// world), the Season Pass, your Send ID, level and Send Power, Chat/Frens/NPCs, the
// Glitchdex, Quests and story, Settings and About, as tabs: the Launch pad first, then
// Everywhere, this world's own, its places (drawMain). A search box lists direct
// links to places, things to do and every action a building has; an action opens its
// place with the control spotlighted. So any feature is two clicks away and any action three.
//
// Menu.register(id, { open }) gives an entry its real sheet once the part that
// owns it is up (the Glitchdex, the 3D world's Chat, Frens & NPCs, the Sea…);
// until then an entry with a `fallback` says where the feature lives. Menu.panel
// ({ title, body }) is the sheet the Season Pass, the Glitchdex or a dialogue can
// live in (✕ / Esc closes it, back to the world).
import { C, NET } from "../chain.js";
import { SFX } from "../sfx.js";
import { h } from "../ui.js";
import { CAT_OF, emblemSVG } from "../engine/art/style.js";
import { LOCATIONS, REGIONS, stateOf } from "../engine/locations.js";
import { did } from "../engine/did.js";
import { trapFocus } from "../engine/focus.js";
import { openFor } from "../engine/front.js";
import { ICON } from "./icons.js";
import { spotlight } from "../engine/juice.js";
import { areaName } from "./area.js";
import { frontDoor, homeHash, webgl2 } from "./door.js";
import { CLUB_REGION } from "./region.js";
import { go, here, worldWordNow } from "../nav.js";
import { LANDS } from "../routes.js";
import { ownerDesksHere, ownerFormHidden, ownerOnlyHere } from "../engine/meta.js";
import { actionName, isLookup, spacedWords } from "./action-names.js";
import { FIRST, HIDDEN, NEXT_KEY, UNIVERSE, nextOf, sectionsFor, universeOnly, worldOf } from "./menuworld.js";
import { spiralRegions } from "./worlds.js";
import { LAUNCH_SPORTS, TOURNAMENT } from "./sendlings/launchplan.js";
import { warmAhead } from "../engine/warm.js";
import { NEW_YEAR, toCome } from "../engine/holidays.js";

export const REGION_ORDER = ["town", "sendlings", "forge", "kingdom", "valley", "frontier"];
/**
 * The regions places are grouped by in the world being played: Sendy Universe's palace and districts
 * (layout-spiral.js), else the Playground's islands (and before any world is up).
 */
export function placeRegions() {
  const L = window.meta?.layout;
  if (L?.kind === "spiral") return { order: L.regionIds, regions: L.regions, regionOf: (id) => L.places.get(id)?.region ?? null };
  return { order: REGION_ORDER, regions: REGIONS, regionOf: (id) => LOCATIONS[id]?.region ?? null };
}
let verbsIndex = null;
const verbsReady = () => (verbsIndex ??= fetch("/meta/verbs.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { verbs: {} })).then((j) => j.verbs ?? {}).catch(() => ({})));

const hud = () => import("../engine/hud.js");
const shell = () => import("../sendrh/shell.js");

let pending = null; // an entry asked for before its part of the 3D world was up: { id, until }, opened as it registers
/** An entry whose sheet comes with the 3D world (ski/, circuit/, peak/…: Menu.register): into the world, and the sheet
 *  opens the moment that part is up (on the title, while the world loads, from any page), not a click that does nothing. */
const worldSheet = (id) => () => {
  pending = { id, until: Date.now() + 3 * 60_000 };
  if (here() !== "world") go("world");
  else import("../ui.js").then((m) => m.toast("⏳ Opening as soon as the world is up"));
};

/** The hunt of the season, by the clock: Sendy's Present Hunt (xmas.js) until the second it ends, the New Year Hunt
 *  (newyear.js) from then; each registers its own sheet once the world is up. */
const HUNTS = [
  { icon: "🎁", label: "Sendy's Present Hunt", keys: "christmas xmas present presents gift gifts hunt scavenger advent santa elf reindeer snowman december holiday holidays wearables decorations tree lights sendmas" },
  { icon: "🎆", label: "New Year Hunt", keys: "new year newyear 2027 hunt scavenger outfit wearable wearables firework wings party hat daily piece pieces present presents gift gifts january christmas xmas sendmas" },
];
const huntNow = () => HUNTS[Date.now() < NEW_YEAR ? 0 : 1];

/** The first level's features. `open` runs on the second click; one with a `from` still to come isn't there yet. */
const FEATURES = [
  // (sendy.gg/ itself: the launch pad on its page, beside the season's card (the New Year Hunt in January); this world waits out of sight, and the
  // pad's Play comes back into it: engine/home.js)
  { id: "launch", icon: "🚀", label: "Launch pad", sub: "Pick your Sendling, dress it, then any world or a sport", keys: "launch pad prelaunch pre-launch start play pick choose sendling dress outfit outfits sports sport warp home front page", open: () => go("home") },
  { id: "warp", icon: "🌌", label: "Warp to Sendy Universe", sub: "Back into the 3D world, where you left off", keys: "warp universe world home back return leave 3d", open: () => warpHome() },
  { id: "places", icon: "📍", label: "Places", sub: "Every building, by region", keys: "places map warp buildings travel" },
  { id: "season", icon: ICON.season, label: "Season Pass", sub: "Season Hall: your track, items and board", keys: "season pass items rewards xp week crown", open: () => openPlace("season") },
  { id: "party", icon: "🎉", label: "AirDrop Party", sub: "Start one, catch drops, your AirDrop wallet", keys: "airdrop air drop party drops start throw catch collect wallet redeem send parachute", open: () => import("./party/index.js").then((m) => m.openParty()) },
  { id: "account", icon: "🆔", label: "My Send ID", sub: "Your account, level and Send Power", keys: "send id account profile power level xp sendrh handle wallet sign in", open: () => shell().then((m) => (m.rhReady() ? m.Shell.open("account") : go("loc/idoffice/play"))) },
  { id: "sendling", icon: "🧸", label: "My Sendling", sub: "Your character: Toy Box, dress it, feed it", keys: "sendling sendlings toy box character avatar adopt choose pick dress wardrobe outfit frenship friendship play feed treat element skill tree name tint eyes look slots wearable two-handed pocket erc20 erc-20 token hatchery fitting room loom isle steer", open: () => import("./sendlings/index.js").then((m) => m.openSendling()) },
  { id: "finds", icon: ICON.finds, label: "Map finds", sub: "Twelve wearables, each found in one place: the hints", keys: "map finds find hunt hidden secret wearable wearables hint hints treasure explore spot place unique", open: () => (window.meta?.finds ? window.meta.finds.openList() : import("../ui.js").then((m) => m.toast("🗺️ Map finds open in Sendy Universe: warp in first."))) },
  { id: "wardrobe", icon: "👕", label: "Wardrobe", sub: "Every slot in one place: wear, take off, colors, Vehicle wrap", keys: "wardrobe dress outfit wear wearable wearables slots clothes put on take off colours colors colour color wheel hex vehicle wrap skin car bike season items look", open: () => import("./sendlings/index.js").then((m) => m.openSendling("dress")) },
  { id: "social", icon: "💬", label: "Chat, Frens & NPCs", sub: "Who's around", keys: "chat frens fren friends npc talk players follow", fallback: "Chat, the players around you and the meme NPCs (Sendy, Ribbit, Shibe and the rest, each with a brain of its own) live in the 3D world. Fren requests (follows) are at Frens Plaza.", links: [["plaza", "🤝 Frens Plaza"], ["wall", "💬 The Send Wall"]] },
  { id: "sendrh", icon: "🌐", label: "SendRH.com", sub: "Send Dex, Send Arcade, Messages & Frens: the website's tools", keys: "sendrh sendrh.com website site send dex scanner market data fear greed index liquidity map live chart charts indicators patterns signals alerts paper trading bots backtest perps chess rwa rwas watchlist tracker swap api messages message dm chat frens fren requests rockets arcade send arcade poker rocket ride just spin it music player song og diamond hands holder boost bought check burn verification sign up sign in with send developers rocketize", open: () => import("../sendrh/directory.js").then((m) => m.openDirectory()) },
  { id: "glitchdex", icon: "👾", label: "Glitchdex", sub: "Creatures you've caught", keys: "glitchdex glitchlings creatures catch", fallback: "Glitchlings live in the tall neon grass of the 3D world: a three-move battle, then a Capture Cube. Your Glitchdex opens here once the world's fun has loaded. Creatures are the game's own, never tokens." },
  { id: "tour", icon: ICON.tour, label: "The Grand Tour", sub: "Every building, one stop at a time", keys: "tour guide guided quest buildings stops tutorial how to learn walkthrough map progress", open: worldSheet("tour") }, // meta/tour.js registers the real sheet once Sendy Universe's loop is up
  { id: "journal", icon: "📜", label: "Quests & story", sub: "The story and today's quests", keys: "quests story journal chapter objective daily", open: () => hud().then((m) => m.openSheet("journal")) },
  { id: "settings", icon: "⚙️", label: "Settings", sub: "Sound, graphics, render distance, view, your aura", keys: "settings sound music volume motion name options camera view first person third person graphics quality render distance draw distance lag fps performance low medium high ultra shadows aura glow", open: () => hud().then((m) => m.openSheet("settings")) },
  { id: "joinparty", icon: ICON.joinparty, label: "Join a party", sub: "Type a party's code: Send Golf, any sport, Racing, Skiing, Surfing, Climbing, Royale, Skate or the Colosseum", keys: "join party code invite friends golf sports soccer racing skiing surfing climbing royale skate colosseum", open: () => import("./invites.js").then((m) => m.openJoinParty()) },
  { id: "sound", icon: "🔊", label: "Sound", sub: "Music, game sounds, mute all", keys: "sound sounds music mute unmute silence quiet volume audio binaural effects", open: () => import("../engine/audiobtn.js").then((m) => m.openAudio(document.getElementById("hud-audio"))) },
  { id: "hideui", icon: "🙈", label: "Hide the buttons", sub: "A clear screen: the 👁 in the corner (or U) brings them back", keys: "hide ui hud buttons interface clean clear screen screenshot show", open: () => import("../engine/hideui.js").then((m) => m.setUiHidden(true)) },
  { id: "asksendy", icon: "🙋", label: "Help", sub: "Ask Sendy how anything works, or tell the team (Support)", keys: "support feedback bug report idea contact ask sendy help helper guide question questions how what faq chat answer stuck lost", open: () => import("../support/widget.js").then((m) => m.openSendy()) },
  { id: "support", icon: "🛟", label: "Support", sub: "Feedback, bugs and ideas: everyone can see them", keys: "support feedback bug bugs report idea ideas suggest suggestion problem broken contact help team", open: () => import("../support/widget.js").then((m) => m.openSupport()) },
  { id: "about", icon: "ℹ️", label: "About", sub: "The guide and the white paper", keys: "about guide white paper help tour", open: () => (go("about")) },
  { id: "trophies", icon: "🏆", label: "Trophies", keys: "trophies achievements", open: () => hud().then((m) => m.openSheet("trophies")) },
];
const MORE = [
  { id: "pass", icon: ICON.pass, label: "Starter Pass", keys: "starter pass forge pass tiers shards shop cosmetics", open: () => hud().then((m) => m.openSheet("pass")) },
  { id: "calendar", icon: "🔥", label: "Daily check-in", keys: "check in streak daily calendar", open: () => hud().then((m) => m.openSheet("calendar")) },
  { id: "ready", icon: "🔔", label: "What's ready", keys: "ready notifications bell", open: () => hud().then((m) => m.openSheet("ready")) },
  { id: "ranking", icon: "🏅", label: "Ranking", keys: "ranking leaderboard", open: () => hud().then((m) => m.openSheet("ranking")) },
  { id: "skyrace", icon: "🛸", label: "Sky race", keys: "sky race rings ring leaderboard board space moon stars launch pad fly sunrise sunset", open: () => import("./skyboard.js").then((m) => m.openRingBoard()) },
  { id: "ski", icon: "⛷️", label: "Sendy Ski Mountains", keys: "ski skiing snowboard resort lodge mountain mountains ring areas powder snowfall snow slope slopes trail trails green blue black double diamond cliff cliffs chute chutes terrain park kicker jump rail send it trick tricks spin flip grab slalom race racing gates heat gear skis poles helmet goggles suit outfit chairlift lift gondola", open: worldSheet("ski") }, // ski/index.js registers the real sheet once the world is up
  { id: "circuit", icon: "🏁", label: "Send Sky Circuit", keys: "race racing track circuit car cars supercar hypercar drive driving lap laps fastest leaderboard board grid nitro drift garage v12 electric roadster send sky circuit", open: worldSheet("circuit") }, // circuit/index.js registers the real sheet once the world is up
  { id: "presents", get icon() { return huntNow().icon; }, get label() { return huntNow().label; }, get keys() { return huntNow().keys; }, open: worldSheet("presents") },
  { id: "fireworks", from: NEW_YEAR, icon: "🎇", label: "New Year fireworks", keys: "fireworks firework show new year newyear 2027 midnight countdown rockets sky lights watch play celebration party january", open: worldSheet("fireworks") }, // fireworks/index.js registers the real one
  { id: "spire", icon: "🧗", label: "Send Spire", keys: "spire peak climb climbing rock boulder bouldering route routes lead free solo dyno chalk harness base jump jumping parachute canopy skydive wingsuit tracking pull landing send spire", open: worldSheet("spire") }, // peak/index.js registers the real sheet once the mountains are up
  { id: "quad", icon: "🛞", label: "Sendy's Quadlands", keys: "atv atvs quad quads quadbike four wheeler wheelers trick park kicker kickers step up whoops rollers berm berms quarterpipe freestyle fmx nitro wheelie power slide dirt quadlands", open: worldSheet("quad") }, // atv/index.js registers the real one once the mountains are up: it takes you to the park
  { id: "sports", icon: "🏟️", label: "Send Sports", keys: "sports sport stadium stadiums soccer football basketball hoops tennis volleyball volley hockey ice baseball slugger bat bowling bowl putt putting golf match game play book schedule queue field pick picks odds winner team", open: worldSheet("sports") },
  { id: "tournaments", icon: TOURNAMENT.icon, label: TOURNAMENT.name, sub: "Best of 3, 5 or 10 games", keys: "tournament tournaments cup best of three five ten gauntlet party code invite friends npc npcs points standings trophy coin toss dice every game", open: () => location.assign(`/${TOURNAMENT.word}`) },
  { id: "colosseum", icon: "⚔️", label: "The Send Colosseum", keys: "colosseum arena fight fighting duel pvp gladiator free for all ffa team fight teams rounds party code invite stands tomato rome roman kingdom realm", open: () => location.assign("/colosseum") },
  { id: "skiing", icon: "🎿", label: "Send Skiing", keys: "skiing ski skier race races racing snowboard board slalom gates downhill course courses party code invite friends multiplayer npc npcs helicopter heli drop green blue black double diamond bunny meadows pines glades glacier cornice send skiing", open: () => location.assign("/skiing") },
  { id: "surfing", icon: "🏄", label: "Send Surfing", keys: "surfing surf surfer heat heats wave waves barrel barrels tube tubes air airs spot spots party code invite friends multiplayer npc npcs lagoon pier dunes pines neon volcano glacier cliffs moon send surfing", open: () => location.assign("/surfing") },
  { id: "climbing", icon: "🧗", label: "Send Climbing", keys: "climbing climb climber climbers rock wall walls boulder bouldering cliff mountain tower speed race races rope holds chalk grip leap bell party code invite friends multiplayer npc npcs arena canyon temple ice icefall granite skyscraper volcano crystal cave moon send climbing", open: () => location.assign("/climbing") },
  { id: "racing", icon: "🏎️", label: "Send Racing", keys: "racing race races racer party code invite friends multiplayer car cars track tracks world city boulevard alpine pass mountain desert dunes coast cliff jungle snow pines forest canal canals neon night canyon harbor island npc npcs laps send racing", open: () => location.assign("/racing") },
  { id: "royale", icon: "🪂", label: "Send Royale", keys: "royale battle royale br fps shooter shoot gun guns drop rocket zone storm circle loot chest chests last one standing squad duo solo party code invite friends npc npcs island jetpack vehicles send royale", open: () => location.assign("/royale") },
  { id: "skatepark", icon: "🛹", label: "Send Skate Park", keys: "skate skating skater skateboard skateboards board deck decks park skatepark ollie kickflip heelflip grind grinds rail rails bowl vert halfpipe half pipe mega ramp big air manual grab street stairs ledge score attack session party code invite friends", open: () => location.assign("/skate") },
  { id: "skateisland", icon: "🏝️", label: "Skate Island", keys: "skate island skateboard board park bowl halfpipe ledge rail funbox sea universe hop on", open: worldSheet("skateisland") }, // skate/island.js registers the real one once the sea and the mountains are up: it takes you to the plaza
  { id: "sea", icon: "🌊", label: "The Sea", keys: "sea ocean swim swimming dive diving water waves fish whale jelly clam puffer squid sea folk fren wen anon rekt turtle octopus crab anglerfish", open: worldSheet("sea") },
  { id: "surf", icon: "🏄", label: "Surfing", keys: "surf surfing surfer surfboard board boards wave waves beach break breaks paddle barrel tube swell ocean", open: worldSheet("surf") },
  { id: "quirks", icon: "🎪", label: "Quirk Hunt", keys: "quirk hunt quest scavenger find hint quirks toys fun random mushroom shroom bounce boing hodl button hat hats vending rock pebble disco dance mole whack cannon confetti well wish fortune zipline zip ball beach gong selfie photo cat biscuit do not press duck quackers portal cloud", open: worldSheet("quirks") }, // fun/quirks.js registers the real sheet once the world is up
  { id: "capture", icon: "📸", label: "Picture & clip", keys: "photo picture screenshot snap camera selfie clip video record recording share post sendrh download", open: () => import("./world.js").then(async (m) => (await m.worldIfMounted())?.setPhoto?.(true)) }, // photo mode: 📸 Take picture, 🎥 Record clip
  { id: "wallet", icon: "👛", label: "Wallet & chain", keys: "wallet chain testnet practice faucet", open: () => hud().then((m) => m.openSheet("wallet")) },
];

const custom = new Map();

// --- the shared panel (sheet) API -------------------------------------------------------------------
let panelOpen = null;
/** Opens a panel over everything (one at a time). Returns { el, body, close }. */
export function panel({ id = "panel", title, body, onClose, wide = false }) {
  panelOpen?.close(true);
  hud().then((m) => m.closeSheet(true)).catch(() => {}); // one sheet at a time (the HUD's side sheets too)
  const content = h("div.meta-sheet-body", body);
  let release = null;
  const close = (quiet = false) => {
    if (panelOpen?.id !== id) return;
    wrap.classList.remove("open");
    setTimeout(() => wrap.remove(), 220);
    panelOpen = null;
    release?.(); // (the page is usable again, and the keyboard is back on what opened the panel: engine/focus.js)
    if (!quiet) SFX.play("close");
    onClose?.();
  };
  const wrap = h(
    `div.meta-sheet${wide ? ".wide" : ""}`,
    { role: "dialog", "aria-modal": "true", "aria-label": title, "data-panel": id, onclick: (e) => e.target === wrap && close() },
    h("div.meta-sheet-card", h("div.meta-sheet-head", h("h2.display", title), h("button.btn.btn-ghost.btn-sm.meta-x", { type: "button", "aria-label": "Close", "data-tip": "Back (Esc)", onclick: () => close() }, "✕")), content),
  );
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add("open"));
  SFX.play("open");
  panelOpen = { id, close, el: wrap };
  // modal: the keyboard goes to the panel's first control (its ✕ when it has none), Tab stays inside, Escape closes it,
  // and when what opened it is gone (a Menu row) it comes back to the Menu's own button
  release = trapFocus(wrap, { initial: () => content.querySelector("button:not(:disabled), a[href], input, select, textarea"), onEscape: () => close(), returnTo: () => document.querySelector("#hud-menu-btn") });
  return { el: wrap, body: content, close };
}
export const panelIsOpen = () => Boolean(panelOpen);
export const closePanel = () => (panelOpen ? (panelOpen.close(), true) : false);

/** An entry whose own sheet isn't up on this page (it comes with the 3D world): where the feature lives, and the way there. */
function fallbackPanel(f) {
  const inWorld = document.body.dataset.view === "world";
  panel({
    id: f.id,
    title: `${f.icon} ${f.label}`,
    body: [
      h("p", f.fallback),
      webgl2() ? null : h("p.dim", "This browser can't draw the 3D world (no WebGL2): another browser or device can."),
      !inWorld && webgl2() ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Go to the 3D world", onclick: () => (closePanel(), (go("world"))) }, "🌐 Open the 3D world") : null,
      f.links ? h("div.row.wrap", f.links.map(([id, label]) => h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Open ${LOCATIONS[id]?.name ?? id}`, onclick: () => (closePanel(), openPlace(id)) }, label))) : null,
    ],
  });
}

// --- opening places and verbs ----------------------------------------------------------------------
/** Opens a place's page (in the 3D world: you're carried to its door, and it opens over the world). */
export function openPlace(id, { tab = "play", fn = null } = {}) {
  close(true);
  go(`loc/${id}/${tab}${fn ? `/${fn}` : ""}`);
}

const shown = (e) => e.offsetParent !== null && !e.closest("details:not([open]) > :not(summary)");
/**
 * Spotlights the control tagged `fn` ("Facet.fn") on the open place's page, unfolding a closed fold if it hides
 * there. A function the Play tab doesn't show right now (it needs something first, or it's an owner's) is found in
 * the Codex tab instead, whose form for it always exists: so any function is Menu → search → press. Gives up quietly.
 */
export async function spotlightFn(fn) {
  const [contract, name] = String(fn).split(".");
  const sel = `[data-fn~="${CSS.escape(fn)}"]`;
  const [, place, tab] = here()?.match(/^loc\/([^/]+)\/([^/]+)\//) ?? [];
  // the forms: a place's Codex tab, or the Codex Library's Workbench (every facet's functions, the core's too)
  const onForms = tab === "codex" || (place === "codex" && tab === "bench");
  const startRoute = here();
  const folded = (e) => Boolean(e.closest("details:not([open]) > :not(summary)"));
  // a control the player can get to: on show, or in a fold that is itself on show
  const reachable = (e) => shown(e) || (folded(e) && e.closest("details:not([open])")?.offsetParent != null);
  let bodyAt = 0;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (here() !== startRoute) return false; // the player went elsewhere
    let el = onForms ? null : [...document.querySelectorAll(sel)].find(shown);
    if (!el && !onForms) [...document.querySelectorAll(sel)].some(openFor); // (past the building's simple card: engine/front.js)
    if (!el && i > 3) {
      const target = onForms
        ? [...document.querySelectorAll(".scene-body details.fn")].find((d) => d.querySelector(".sig")?.textContent.startsWith(`${name}(`) && d.querySelector(".mono")?.textContent.startsWith(`${contract} `))
        : [...document.querySelectorAll(`.scene-body ${sel}`)].find(reachable);
      if (target) {
        for (let d = target.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])")) d.open = true;
        if (target.matches("details")) target.open = true;
        el = target.matches("details") ? target.querySelector(".body button") ?? target : target;
      }
    }
    if (el && shown(el)) {
      // let a station that redraws as its reads arrive settle first
      await new Promise((r) => setTimeout(r, 500));
      const again = (onForms ? null : [...document.querySelectorAll(sel)].find(shown)) ?? el;
      again.scrollIntoView({ block: "center", behavior: "instant" });
      spotlight(again, actionName(fn), { refind: () => (onForms ? null : [...document.querySelectorAll(sel)].find(shown)) });
      document.documentElement.dataset.spot = fn; // for tests and tools (click-depth.mjs)
      return true;
    }
    if (onForms) continue;
    // nothing for it on the Play tab the player can reach (it needs something first, or it's an owner's): once the
    // tab has drawn, or after a few seconds, go to the function's form: this place's Codex, else the Codex Library
    if (!bodyAt && document.querySelector(".scene-body .station, .scene-body .card")) bodyAt = i;
    const none = ![...document.querySelectorAll(`.scene-body ${sel}`)].some(reachable);
    if (none && (i === 22 || (bodyAt && i - bodyAt >= 10))) {
      const hasCodex = [...document.querySelectorAll(".scene-tab")].some((t) => /Codex/.test(t.textContent));
      go(hasCodex ? `loc/${place}/codex/${fn}` : `loc/codex/bench/${fn}`, { replace: true });
      return false;
    }
  }
  return false;
}

// --- search -------------------------------------------------------------------------------------
// every world's things, each labelled with its world (the owner, 2026-12-06: the Menu is the world's own, the search
// still finds everything): in a world past the islands, Sendy Universe's go there first (its 🌌 tab's way)
const U_TAG = ` · ${UNIVERSE.icon} ${UNIVERSE.name}`;
// (the Playground's @send's alone on the public game, and never a way there from Sendy Universe, @send's included: the
// owner, 2026-12-07, "take out any portals to the playground world from the main Sendy universe"; the pad still goes)
const worldLinks = (W) => [
  ...(NET.playground && W.id !== UNIVERSE.id ? [{ id: "playground", icon: "🛝", label: "Playground", path: "/playground", keys: "playground islands send town chapters story" }] : []),
  // (the Sendlands and the Kingdom Realm are @send's alone on the public game, the owner 2026-12-15: anyone else finds
  // the Sendlands greyed, "Coming soon", and no Kingdom Realm at all; NET.ownerLands)
  { id: "citadel", icon: "🏰", label: "The Sendlands", path: "/citadel", keys: "sendlands citadel rpg land high stakes", soon: !NET.ownerLands },
  ...(NET.ownerLands ? [{ id: "kingdomrealm", icon: "👑", label: "The Kingdom Realm", path: "/kingdomrealm", keys: "kingdom realm fields city woods docks sea" }] : []),
  { id: "worlds", icon: "🧱", label: "World Kit", path: "/worlds", keys: "world kit build your own community worlds" },
  { id: "robinhoodworld", icon: "🟢", label: "Robinhood World (unofficial)", path: "/robinhoodworld", keys: "robinhood world castle" },
  { id: "arbitrumworld", icon: "🔷", label: "Arbitrum World (unofficial)", path: "/arbitrumworld", keys: "arbitrum world castle" },
  ...LAUNCH_SPORTS.map((s) => ({ id: s.word, icon: s.icon, label: gameName(s), path: `/${s.word}`, keys: `${s.name} sport sports game`, game: true })),
];
/** A game's full name, the one its page and the Menu use ("Send Golf", "Soccer", "Send Royale"). */
const gameName = (s) => byIds([s.id])[0]?.label ?? (s.id === "golf" ? "Send Golf" : s.name);
/** One action's row: what it does in plain words and where, never the contract's names (the owner, 2026-12-14:
 *  action-names.js). Something to look up, not to do, waits for its exact function name, as `names` finds any. */
function actionItem(fn, place, { icon, tag, go }) {
  const [contract, name] = fn.split(".");
  const label = actionName(fn);
  const lookup = isLookup(fn, C.ifaces[contract]?.fragments.find((f) => f.type === "function" && f.name === name)?.stateMutability);
  return { kind: "verb", id: fn, lookup, label, sub: `${LOCATIONS[place].name}${tag}`, hay: `${label} ${LOCATIONS[place].name} ${spacedWords(name)}`.toLowerCase(), names: [fn.toLowerCase(), ...(/[A-Z]/.test(name) ? [name.toLowerCase()] : [])], icon, go };
}
async function searchIndex(W = worldNow()) {
  const verbs = await verbsReady();
  const island = sectionsFor(W).places;
  const items = [];
  for (const [id, L] of Object.entries(LOCATIONS)) items.push({ kind: "place", id, label: L.name, sub: `${areaName(id)} · ${L.blurb ?? ""}${island ? "" : U_TAG}`, hay: `${L.name} ${L.blurb ?? ""} ${areaName(id)} ${REGIONS[L.region]?.name ?? ""} ${id}`.toLowerCase(), icon: L.emoji, go: () => (island ? openPlace(id) : toUniverse({ place: id })) });
  if (frontDoor() === "world")
    items.push({ kind: "place", id: CLUB_REGION.id, label: `The ${CLUB_REGION.name}`, sub: `Up in space · the club inside the Send Moon: warp in${island ? "" : U_TAG}`, hay: "holo moon club party dance floor dj lasers rave space send moon holomoon", icon: "🪩", go: () => (island ? (close(true), onWarp?.({ moon: true })) : toUniverse({ moon: true })) });
  for (const f of [...FEATURES, ...MORE]) {
    if (HIDDEN.includes(f.id) || toCome(f)) continue;
    const there = universeOnly(f.id, W);
    items.push({ kind: "feature", id: f.id, label: f.label, sub: `${f.sub ?? ""}${there ? U_TAG : ""}`, hay: `${f.label} ${f.keys ?? ""}`.toLowerCase(), icon: f.icon, go: () => (there ? toUniverse({ feature: f.id }) : runFeature(f)) });
  }
  // this land's own sheets, and every world to go to
  for (const e of landMenu?.entries ?? []) items.push({ kind: "feature", id: `land:${e.id}`, label: e.label, sub: `${landMenu.icon ?? ""} ${landMenu.name} · ${e.sub ?? ""}`, hay: `${e.label} ${e.sub ?? ""} ${landMenu.name}`.toLowerCase(), icon: e.icon, go: () => (close(true), e.open()) });
  if (W.id !== UNIVERSE.id) items.push({ kind: "world", id: UNIVERSE.id, label: UNIVERSE.name, sub: "The main world: where you left off", hay: "sendy universe world main home crystal palace districts warp back", icon: UNIVERSE.icon, go: () => toUniverse({}) });
  const listed = new Set([...FEATURES, ...MORE].map((f) => f.id));
  for (const w of worldLinks(W)) if (w.path !== location.pathname && !listed.has(w.id)) items.push({ kind: w.game ? "game" : "world", id: w.id, label: w.label, sub: w.soon ? "Coming soon" : w.game ? "A game: its own page, alone or with Frens" : "Another world: a page of its own", soon: w.soon || null, hay: `${w.label} ${w.keys}`.toLowerCase(), icon: w.icon, go: () => (w.soon ? null : (close(true), location.assign(w.path))) });
  // every contract function: where a Play tab tags it, else its module's place (the Codex form); past the Playground
  // the owner's aren't anywhere to go to (engine/meta.js ownerDesksHere)
  const desks = ownerDesksHere();
  const seen = new Set();
  const homeOf = new Map(); // contract → its own building: an action several places have a button for goes there
  for (const m of C.world?.modules ?? []) {
    const id = Object.keys(LOCATIONS).find((id) => (LOCATIONS[id].mod ?? id) === m.id);
    if (id) for (const facet of m.facets) homeOf.set(facet, id);
  }
  for (const [fn, places] of Object.entries(verbs)) {
    if (!desks && ownerOnlyHere(fn)) continue;
    seen.add(fn);
    const home = homeOf.get(fn.split(".")[0]);
    const place = places.includes(home) ? home : places[0];
    if (!LOCATIONS[place]) continue;
    items.push(actionItem(fn, place, { icon: "⚡", tag: island ? "" : U_TAG, go: () => openPlace(place, { tab: "play", fn }) }));
  }
  for (const m of C.world?.modules ?? []) {
    const place = Object.keys(LOCATIONS).find((id) => (LOCATIONS[id].mod ?? id) === m.id);
    if (!place) continue;
    for (const facet of m.facets) {
      const i = C.ifaces[facet];
      if (!i) continue;
      i.forEachFunction((f) => {
        const tag = `${facet}.${f.name}`;
        if (seen.has(tag) || (!desks && ownerFormHidden(tag))) return;
        seen.add(tag);
        items.push(actionItem(tag, place, { icon: "📖", tag: ` · in its Codex${island ? "" : U_TAG}`, go: () => openPlace(place, { tab: "codex", fn: tag }) }));
      });
    }
  }
  return items;
}
let indexP = null, indexFor = null; // (the search's index, for the world it was made in)
function search(items, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const it of items) {
    let score = 0;
    let ok = true;
    const named = Boolean(it.names?.includes(words.join(" "))); // the function's own name, typed whole
    if (named) score = 9;
    else if (it.lookup) continue;
    for (const w of named ? [] : words) {
      const at = it.hay.indexOf(w);
      if (at < 0) {
        ok = false;
        break;
      }
      score += at === 0 ? 3 : it.label.toLowerCase().includes(w) ? 2 : 1;
    }
    if (ok) out.push([score + (it.kind === "place" ? 1.5 : it.kind === "feature" ? 1 : 0), it]);
  }
  // two functions behind one name at one place are one row (a swap has four): the best match's
  const rows = new Set();
  return out
    .sort((a, b) => b[0] - a[0])
    .map((x) => x[1])
    .filter((it) => it.kind !== "verb" || (!rows.has(`${it.label}|${it.sub}`) && rows.add(`${it.label}|${it.sub}`)))
    .slice(0, 40);
}

// --- the Menu itself ---------------------------------------------------------------------------------
let root = null, input = null, results = null, mainBody = null, opener = null, titleEl = null;
const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
let releaseFocus = null; // the open Menu's focus trap (engine/focus.js)
let onWarp = null; // the 3D world's "warp to its door" (set while the world is up)
/** Warps in the 3D world ({ place } | { region } | { moon }); false while the world isn't up. */
export const warpTo = (target) => (onWarp ? (onWarp(target), true) : false);
/** A warp picked in the Menu itself (a daily quest counts it: state.js did). */
const menuWarp = (target) => (did("warp"), onWarp(target));
/** Into Sendy Universe from anywhere the Menu shows: a land is the world in land mode (a page load back, as its own
 *  ⟵ Universe does: world.js rememberPos keeps where you were); a place, the map or a guide page closes into the world. */
function warpHome() {
  if (LANDS.includes(location.pathname.replace(/^\//, "").split("/")[0])) return void location.assign("/world");
  close(true);
  go("world");
}
let landMenu = null; // land mode (land/): { name, icon, accent, entries: [{ id, icon, label, sub, open }], map() → element }

/** The world the Menu is in (menuworld.js): a land's, else Sendy Universe or the Playground. */
export const worldNow = () => worldOf({ land: landMenu, layoutKind: window.meta?.layout?.kind ?? null, path: worldWordNow() === "playground" ? "/playground" : location.pathname });
/** From another world's 🌌 tab: the portal's card first (portal-card.js: where you'll arrive, Go or Stay), then into
 *  Sendy Universe by the normal world change, and `next` there once it's up ({ place } | { region } | { moon } |
 *  { feature }; {}: where you left off). */
let uCard = null;
async function toUniverse(next = {}) {
  close(true);
  const ok = await Promise.all([import("./portal-card.js"), import("./portal-dest.js")])
    .then(([C, D]) => {
      const back = (w) => {
        try {
          return JSON.parse(localStorage.getItem(D.backKey(w)) ?? "null");
        } catch {
          return null;
        }
      };
      const dest = D.destOf({ word: "world" }, { back });
      if (!dest) return true;
      uCard ??= C.createPortalCard();
      return new Promise((resolve) => uCard.open(dest, { onGo: () => resolve(true), onStay: () => resolve(false) }));
    })
    .catch(() => true); // (no card: straight there)
  if (!ok) return; // (not `go`: that's nav's, called below)
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ ...next, at: Date.now() }));
  } catch {}
  // a land is a page of its own; the Playground shares the world's route, so its address says which world (as the pad does)
  if (LANDS.includes(location.pathname.replace(/^\//, "").split("/")[0])) return void location.assign("/world");
  go("world", { exact: true });
}
/** Sendy Universe is up (Menu.setWarp): the move the 🌌 tab asked for in another world, once. */
function runNext() {
  let raw = null;
  try {
    raw = sessionStorage.getItem(NEXT_KEY);
    sessionStorage.removeItem(NEXT_KEY);
  } catch {}
  const n = nextOf(raw, Date.now());
  if (!n || worldNow().id !== UNIVERSE.id) return;
  if (n.place) openPlace(n.place);
  else if (n.region) onWarp?.({ region: n.region });
  else if (n.moon) onWarp?.({ moon: true });
  else if (n.to) onWarp?.({ at: { x: n.to[0], z: n.to[1], ry: n.to[2] } });
  else if (n.feature) {
    const f = [...FEATURES, ...MORE].find((x) => x.id === n.feature);
    if (f) runFeature(f);
  }
}

function runFeature(f) {
  close(true);
  const c = custom.get(f.id);
  if (c?.open) return c.open();
  if (f.id === "places") return open("places");
  if (f.open) return f.open();
  if (f.fallback) return fallbackPanel(f);
}

function build() {
  input = h("input.meta-search", { type: "search", "aria-label": "Search places and things to do", autocomplete: "off", spellcheck: "false" });
  // the hint fits the box as it is now (a phone turned, a window dragged): the long one only where all of it shows
  new ResizeObserver(() => (input.placeholder = input.clientWidth >= 20 * parseFloat(getComputedStyle(input).fontSize) ? "Search places and things to do…" : "Search…")).observe(input);
  results = h("div.meta-results", { role: "listbox", "aria-label": "Search results", hidden: true });
  mainBody = h("div.meta-menu-main");
  const head = h(
    "div.meta-menu-head",
    (titleEl = h("h2#meta-menu-title.display.meta-title", { tabindex: "-1" }, "Menu")),
    input,
    h("button.btn.btn-ghost.btn-sm.meta-x", { type: "button", "aria-label": "Close the Menu", "data-tip": "Back to the game (Esc)", onclick: () => close() }, "✕"),
  );
  root = h("div.meta-menu", { role: "dialog", "aria-modal": "true", "aria-label": "Menu", "aria-describedby": "meta-menu-title", onclick: (e) => e.target === root && close() }, h("div.meta-menu-card", head, h("div.meta-menu-scroll", results, mainBody)));
  input.addEventListener("input", async () => {
    const q = input.value.trim();
    results.hidden = !q;
    mainBody.hidden = Boolean(q);
    if (!q) return;
    const items = await (indexP ??= searchIndex(worldNow()));
    if (input.value.trim() !== q) return;
    const hits = search(items, q);
    results.replaceChildren(
      ...(hits.length
        ? hits.map((it) =>
            h(
              `button.meta-result.meta-result-${it.kind}`,
              { type: "button", role: "option", disabled: it.soon || null, "aria-disabled": it.soon ? "true" : null, title: it.soon ? `${it.label}: coming soon` : null, "data-verb": it.kind === "verb" ? it.id : null, "data-tip": it.kind === "verb" ? `Open ${it.sub.split(" · ")[0]} and point at this` : it.sub, onclick: () => (it.soon ? null : (SFX.play("select"), it.go())) },
              h("span.meta-result-icon", { "aria-hidden": "true" }, it.icon),
              h("span.meta-result-txt", h("b", it.label), h("small", it.sub)),
              h("span.meta-result-kind", it.lookup ? "look-up" : it.kind === "verb" ? "action" : it.kind === "feature" ? "thing to do" : it.kind),
            ),
          )
        : [h("p.dim", "Nothing matches. Try a place (Riverside Market) or something to do (check in, swap).")]),
    );
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") results.querySelector("button")?.click();
    if (e.key === "ArrowDown") (results.querySelector("button")?.focus(), e.preventDefault());
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  document.body.append(root);
}

// The Menu's lists, one tab each (the interface audit and the owner's "reduce scrolling", 2026-12-08: three lists in one
// long scroller became tabs), in the owner's order (2026-12-08: "Instead of the Everywhere being at the bottom of the
// menu have it be at the top", "the this world buttons being right below then the warp buttons"): the Launch pad first
// of all (menuworld.js FIRST), then ✨ Everywhere, then this world's own, then 📍 its places and their warps; past
// Sendy Universe its 🌌 tab comes last. One list shows at a time and scrolls by itself; the Launch pad, the tabs and
// the search stay where they are.
let menuTab = "everywhere";
const phoneMenu = matchMedia("(max-width: 760px), (pointer: coarse)");
/** A name that may break before a dot ("SendRH" / ".com") in a narrow tile, never mid-word. */
const breakable = (label) => String(label).split(/(?=\.[a-z])/i).flatMap((part, i) => (i ? [h("wbr"), part] : [part]));
const featureBtn = (f, run = () => runFeature(f), id = f.id) => {
  const c = custom.get(f.id);
  return h(
    "button.meta-feature",
    { type: "button", "data-feature": id, "data-tip": c?.sub ?? f.sub ?? f.label, onclick: () => (SFX.play("select"), run()) },
    h("span.meta-feature-icon", { "aria-hidden": "true" }, f.icon),
    h("span.meta-feature-txt", h("b", ...breakable(c?.label ?? f.label)), h("small", c?.sub ?? f.sub ?? "")),
  );
};
const byIds = (ids) => ids.map((id) => [...FEATURES, ...MORE].find((f) => f.id === id)).filter((f) => f && !toCome(f));

/** The places by region: the world's own (`pick` opens one; the warps where the world is up), or Sendy Universe's from
 *  another world's 🌌 tab (each goes there first). On a phone each region is folded to its name (one tap opens it);
 *  its warp stays beside the name either way. */
let placesN = 0;
function placesBox(PR, { title, note, pick = (id) => openPlace(id), warpPlace = null, warpRegion = null, moon = null }) {
  const regions = PR.order.filter((r) => PR.regions[r]).concat(Object.keys(PR.regions).filter((r) => !PR.order.includes(r)));
  const box = ++placesN;
  return h(
    "section.meta-places",
    { "aria-label": "Places" },
    h("h3.meta-sub", title, h("small", note)),
    regions.map((r) => {
      const ids = Object.keys(LOCATIONS).filter((id) => PR.regionOf(id) === r);
      if (!ids.length) return null;
      const R = PR.regions[r];
      const open = !phoneMenu.matches;
      const list = h(
        "div.meta-place-list",
        { id: `meta-places-${box}-${r}`, hidden: !open },
        ids.map((id) => {
          const L = LOCATIONS[id];
          const st = stateOf(id);
          return h(
            "div.meta-place",
            h(
              "button.meta-place-go",
              { type: "button", "data-place": id, "data-tip": `${L.name}: ${typeof L.blurb === "string" ? L.blurb : ""}`, onclick: () => (SFX.play("select"), pick(id)) },
              h("span.meta-place-token", { "aria-hidden": "true", html: emblemSVG(CAT_OF[id] ?? "social", 22) }),
              h("span.meta-place-name", L.name),
              st !== "built" ? h("small.meta-place-state", st === "scaffold" ? "build site" : "not here yet") : null,
            ),
            warpPlace ? h("button.meta-place-warp", { type: "button", "data-tip": `Warp to ${L.name}'s door without going in`, "aria-label": `Warp to ${L.name}`, onclick: () => warpPlace(id) }, "⤳") : null,
          );
        }),
      );
      const fold = h(
        "button.meta-region-fold",
        {
          type: "button",
          "aria-expanded": String(open),
          "aria-controls": list.id,
          "data-tip": `${R.name}: show or fold away its ${ids.length} places`,
          onclick: () => {
            list.hidden = !list.hidden;
            fold.setAttribute("aria-expanded", String(!list.hidden));
          },
        },
        h("span.meta-region-name", R.name),
        h("small.meta-region-n", `${ids.length}`),
      );
      return h(
        "div.meta-region",
        { style: { "--region": R.color } },
        h("h4", fold, R.does ? h("small.meta-region-does", R.does) : null, warpRegion ? h("button.meta-region-warp", { type: "button", "data-tip": `Warp to ${R.name}'s ring`, "aria-label": `Warp to ${R.name}`, onclick: () => warpRegion(r) }, "⤳ Warp here") : null),
        list,
      );
    }),
    // up in space: the club inside the Send Moon (space is flown into, but for this one warp: world.js, game/meta/world.mjs)
    moon
      ? h(
          "div.meta-region",
          { style: { "--region": CLUB_REGION.color } },
          h("h4", h("span.meta-region-name", "🌙 Up in space"), h("button.meta-region-warp", { type: "button", "data-tip": "Warp into the club inside the Send Moon: lasers, a light show and a dance floor", "aria-label": `Warp to the ${CLUB_REGION.name}`, onclick: moon }, `⤳ Warp to the ${CLUB_REGION.name}`)),
        )
      : null,
  );
}

/** ✨ Everywhere: what goes with you in every world, and the front door. */
function everywhereView(W, S) {
  // (on a place's page or the classic map, Sendy Universe's warp back to the world, as ever; past it, the 🌌 tab is the way)
  const shared = [...(here() !== "world" && !S.universeTab ? byIds(["warp"]) : []), ...byIds(S.shared)];
  return [
    h(
      "section.meta-shared",
      { "aria-label": "Everywhere" },
      h("nav.meta-features", { "aria-label": "Everywhere" }, shared.filter((f) => FEATURES.includes(f)).map((f) => featureBtn(f))),
      h("div.meta-more", shared.filter((f) => MORE.includes(f)).map((f) => h("button.chip.btnlike", { type: "button", "data-feature": f.id, "data-tip": f.label, onclick: () => runFeature(f) }, h("span.meta-chip-icon", { "aria-hidden": "true" }, f.icon), " ", h("span.meta-chip-txt", f.label)))),
    ),
  ];
}

/** This world's own: a land's sheets and its map (the Menu's map: M and the minimap open the Menu on it), or the island
 *  world's own things (the Grand Tour, the mountains, the sea …). */
function ownView(W, S) {
  const out = [];
  if (landMenu)
    out.push(
      h(
        "section.meta-land-menu.meta-own",
        { "aria-label": landMenu.name },
        h(
          "nav.meta-features",
          { "aria-label": `${landMenu.name}: its sheets` },
          landMenu.entries.map((f) => featureBtn({ ...f, id: `land:${f.id}` }, () => (close(true), f.open()))), // (its own id: a land's "party" isn't the AirDrop Party sheet)
        ),
        landMenu.map ? h("div.meta-land-map", landMenu.map()) : null,
      ),
    );
  if (S.own.length) out.push(h("section.meta-own", { "aria-label": `${W.name}: its own` }, h("nav.meta-features", { "aria-label": `${W.name}: its own` }, byIds(S.own).map((f) => featureBtn(f)))));
  return out;
}

/** 📍 Places: this world's buildings by district, each with its warp where the world is up. */
function placesView(W) {
  const world = frontDoor() === "world";
  const warp = world && onWarp;
  return [
    placesBox(placeRegions(), {
      title: `${W.icon} ${W.id === UNIVERSE.id ? "The palace and its districts" : `${W.name}: its places`}`,
      note: world ? " · a click warps you to the door and goes in" : " · a click goes in",
      warpPlace: warp ? (id) => (close(true), menuWarp({ place: id })) : null,
      warpRegion: warp ? (r) => (close(true), menuWarp({ region: r })) : null,
      moon: warp ? () => (close(true), menuWarp({ moon: true })) : null,
    }),
    world ? mapKey() : null,
  ];
}

/** The minimap's key, whole: each mark is a shape as well as a colour (hud3d.js draws them; css/meta.css the marks). */
function mapKey() {
  const item = (kind, words) => h("span", h(`span.meta-minimap-mark.meta-minimap-mark-${kind}`, { "aria-hidden": "true" }), words);
  return h(
    "p.meta-mapkey",
    h("span", "On the minimap:"),
    item("place", "a place (square)"),
    item("home", "the Launch pad (lime ring)"),
    item("verified", "a verified player (green, ringed)"),
    item("guest", "a guest (white dot)"),
    item("npc", "a computer player (diamond)"),
  );
}

/** The 🌌 tab, past Sendy Universe: its Menu, each pick going there first (toUniverse). */
function universeView() {
  const places = h("div.meta-u-places", h("p.dim", "Sendy Universe's districts…"));
  fetch("/meta/universe3d.json")
    .then((r) => r.json())
    .then((j) =>
      places.replaceChildren(
        placesBox(spiralRegions(j), { title: "📍 The palace and its districts", note: " · you go to Sendy Universe first, then in", pick: (id) => toUniverse({ place: id }), warpRegion: (r) => toUniverse({ region: r }), moon: () => toUniverse({ moon: true }) }),
      ),
    )
    .catch(() => places.replaceChildren(h("p.dim", "Couldn't read Sendy Universe's places just now: its warp still takes you there.")));
  return [
    h("p.meta-note", `Everything here is in ${UNIVERSE.name}: pick one and you go there first, then to it.`),
    h(
      "nav.meta-features.meta-universe",
      { "aria-label": UNIVERSE.name },
      featureBtn({ id: "warp", icon: UNIVERSE.icon, label: `Warp to ${UNIVERSE.name}`, sub: "The main world, where you left off" }, () => toUniverse({}), "u:warp"),
      byIds(sectionsFor(worldNow()).universeTab?.entries ?? []).map((f) => featureBtn(f, () => toUniverse({ feature: f.id }), `u:${f.id}`)),
    ),
    places,
  ];
}

/** The 🎮 Games tab: a party's code to type at the top, then every game with a page of its own under Send Sports, one
 *  place, in the launch pad's order (launchplan.js LAUNCH_SPORTS; the owner, 2026-12-23: "in the games menu add
 *  everything under Send Sports. And make it easy to join a party right from that screen by putting in a party code"):
 *  the Menu's own entry where there is one (the Colosseum, Racing, Skiing, Surfing, Climbing, Royale, the Skate Park), else its
 *  page. A land that sits under it (Menu.setLand's `under`) shows its own sheets there, in place of a tab of its own. */
const FEATURE_OF = { skate: "skatepark" }; // (the launch list's id → the Menu's entry)
function gamesView() {
  const tile = (s) => {
    const b = button(s);
    b.dataset.to = s.word; // (pointed at, its loading screen's preview starts to come: engine/warm.js)
    return b;
  };
  const button = (s) => {
    const f = byIds([FEATURE_OF[s.id] ?? s.id])[0];
    if (f) return featureBtn(f);
    return featureBtn({ id: `game:${s.id}`, icon: s.icon, label: gameName(s), sub: "Its own page: alone, with Frens or by party code" }, () => (close(true), location.assign(`/${s.word}`)), `game:${s.id}`);
  };
  const here = landMenu?.under === "sports" ? landMenu : null;
  return [
    partyRow(),
    h(
      "section.meta-sports",
      { "aria-label": "Send Sports" },
      h("div.meta-sports-top", h("h3.meta-sub.meta-sports-h", "🏟️ Send Sports", h("small", " Alone or with Frens")), byIds(["tournaments"]).map((f) => h("button.btn.btn-primary.meta-cup", { type: "button", "data-feature": f.id, "data-tip": "Up to 8 players: best of 3, best of 5 or a 10-game gauntlet across every game", onclick: () => (SFX.play("launch"), close(true), f.open()) }, `${f.icon} ${f.label}`))),
      h("nav.meta-features.meta-games", { "aria-label": "Send Sports" }, LAUNCH_SPORTS.map(tile)),
      // (you're in it: its own sheets, one row of chips under the group, so every game still fits on one screen)
      here
        ? h(
            "nav.meta-more.meta-here-row",
            { "aria-label": `${here.name}: its sheets` },
            here.entries.map((f) => h("button.chip.btnlike", { type: "button", "data-feature": `land:${f.id}`, "data-tip": f.sub ?? f.label, onclick: () => (SFX.play("select"), close(true), f.open()) }, h("span.meta-chip-icon", { "aria-hidden": "true" }, f.icon), f.label)),
          )
        : null,
    ),
  ];
}
/** "Got a party code?": any game's, typed here, and you're on your way to its room (invites.js partyCodeBox). */
function partyRow() {
  const row = h("section.meta-partyrow", { "aria-label": "Join a party" }, h("b", h("span", { "aria-hidden": "true" }, ICON.joinparty), h("span.meta-partyrow-word", " Got a party code?")));
  import("./invites.js").then((m) => row.append(m.partyCodeBox({ placeholder: "Party code" }))).catch(() => row.append(...byIds(["joinparty"]).map((f) => featureBtn(f))));
  return row;
}

/** The Menu's tabs in world `W`, in order: [{ id, icon, label, short (a phone's word), tip, view }]. */
function tabsFor(W, S) {
  const world = frontDoor() === "world";
  const tabs = [{ id: "everywhere", icon: "✨", label: "Everywhere", short: "You", tip: "What goes with you in every world: your Sendling, your Send ID, parties and settings", view: () => everywhereView(W, S) }];
  tabs.push({ id: "games", icon: "🎮", label: "Games", short: "Games", tip: "Type a party's code, or pick a game: every one is under Send Sports", view: gamesView });
  if ((landMenu && !landMenu.under) || S.own.length) tabs.push({ id: "here", icon: W.icon, label: W.name, short: "Here", tip: `${W.name}'s own things${landMenu?.map ? " and its map" : ""}`, view: () => ownView(W, S) });
  if (S.places) tabs.push({ id: "places", icon: "📍", label: "Places", short: "Places", tip: world ? "Every building by district: a click warps you to its door and goes in" : "Every building: a click goes in", view: () => placesView(W) });
  if (S.universeTab) tabs.push({ id: "universe", icon: UNIVERSE.icon, label: UNIVERSE.name, short: "Universe", tip: "Sendy Universe's own things and places, from this world", view: universeView });
  return tabs;
}

function drawMain(focus) {
  const W = worldNow(), S = sectionsFor(W);
  root.style.setProperty("--world-accent", W.accent);
  titleEl.textContent = `${W.icon} ${W.name}`;
  const tabs = tabsFor(W, S);
  // M, the minimap and the HUD's map button open the Menu on the places (a land: on its own tab, where its map is)
  if (focus === "places") menuTab = tabs.some((t) => t.id === "places") ? "places" : tabs.some((t) => t.id === "here") ? "here" : landMenu?.under ? "games" : "everywhere";
  if (!tabs.some((t) => t.id === menuTab)) menuTab = "everywhere";
  const fill = (t) => t.panel.replaceChildren(...t.view().flat(Infinity).filter(Boolean));
  const show = (id, { focusTab = false } = {}) => {
    menuTab = id;
    for (const t of tabs) {
      const on = t.id === id;
      t.btn.setAttribute("aria-selected", String(on));
      t.btn.tabIndex = on ? 0 : -1;
      t.panel.hidden = !on;
      // drawn when first shown: Sendy Universe's tab reads its places then; a land's map is drawn on screen, never hidden
      if (on && (!t.drawn || (t.id === "here" && landMenu?.map && !t.shownOnce))) (t.drawn = t.shownOnce = true), fill(t);
      if (on && focusTab) t.btn.focus({ preventScroll: true });
    }
  };
  const tabBtn = ({ id, icon, label, short, tip }) =>
    h(
      "button.meta-tab",
      { type: "button", role: "tab", id: `meta-tab-${id}`, "data-tab": id, "aria-controls": `meta-panel-${id}`, "aria-selected": "false", tabindex: "-1", "data-tip": tip, onclick: () => (SFX.play("select"), show(id)) },
      h("span.meta-tab-icon", { "aria-hidden": "true" }, icon),
      h("span.meta-tab-word", label),
      h("span.meta-tab-short", short), // (a phone shows this one: meta.css)
    );
  for (const t of tabs) {
    t.btn = tabBtn(t);
    t.panel = h("div.meta-tabbody", { role: "tabpanel", id: `meta-panel-${t.id}`, "aria-labelledby": `meta-tab-${t.id}`, tabindex: "-1", hidden: true });
    // every list is in the page from the start (a tool, a key or another screen may press an entry by its name), but
    // for Sendy Universe's tab, which reads its places when it's first opened
    if (t.id !== "universe") (t.drawn = true), fill(t);
  }
  const strip = h(
    "nav.meta-tabs",
    {
      role: "tablist",
      "aria-label": "The Menu's lists",
      // the arrows move between the tabs (Home and End: the first and the last), as a tab list does
      onkeydown: (e) => {
        const i = tabs.findIndex((t) => t.id === menuTab);
        const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        show(tabs[(to + tabs.length) % tabs.length].id, { focusTab: true });
      },
    },
    tabs.map((t) => t.btn),
  );
  // the Launch pad first of all, whatever the world or tab (menuworld.js FIRST)
  const first = h("nav.meta-features.meta-first", { "aria-label": "Launch pad" }, byIds([FIRST]).map((f) => featureBtn(f)));
  mainBody.replaceChildren(first, strip, h("div.meta-tabpanels", tabs.map((t) => t.panel)));
  show(menuTab);
}

/** Opens the Menu (focus: "places" opens it on the places, or on a land's map). */
export function open(focus = null) {
  if (!root) build();
  warmAhead();
  opener = document.activeElement;
  const W = worldNow();
  const key = `${W.id}:${huntNow().label}`;
  if (indexFor !== key) (indexFor = key), (indexP = null); // (the search labels things by the world you're in, and by the season)
  drawMain(focus);
  input.value = "";
  results.hidden = true;
  mainBody.hidden = false;
  root.classList.add("open");
  document.documentElement.classList.add("meta-menu-on");
  SFX.play("open");
  // where the keyboard starts: the search with a mouse and keys (type at once); on a touch screen the Menu's title, so
  // the phone's keyboard doesn't rise over half the Menu uninvited; opened on the places, the chosen tab
  const start = () => (focus === "places" ? root.querySelector('.meta-tab[aria-selected="true"]') : finePointer.matches ? input : titleEl);
  // modal in fact as well as in name (engine/focus.js): the keyboard goes in, Tab stays inside, what is behind is out of
  // reach of keys and screen readers, Escape closes it, and closing puts the keyboard back on what opened it
  releaseFocus?.();
  releaseFocus = trapFocus(root, { initial: start, onEscape: () => close(), returnTo: () => document.getElementById("hud-menu-btn") });
  indexP ??= searchIndex(W);
}
export function close(quiet = false) {
  if (!root?.classList.contains("open")) return false;
  root.classList.remove("open");
  document.documentElement.classList.remove("meta-menu-on");
  if (!quiet) SFX.play("close");
  releaseFocus?.(); // (the page is usable again, the keyboard back on the Menu's button or whatever opened it)
  releaseFocus = null;
  return true;
}
export const isOpen = () => Boolean(root?.classList.contains("open"));
export const toggle = (focus) => (isOpen() ? close() : open(focus));

/** The HUD's always-on Menu button. */
export function menuButton() {
  return h("button#hud-menu-btn.hud-btn.meta-menu-btn", { type: "button", "data-tip": "Menu: every place and feature (Tab or Esc)", "aria-label": "Menu", onclick: () => toggle() }, h("span.meta-burger", { "aria-hidden": "true" }, "☰"), h("span.meta-menu-word", "Menu"));
}

export const Menu = {
  open,
  close,
  toggle,
  isOpen,
  panel,
  closePanel,
  openPlace,
  spotlightFn,
  /** Gives an entry ("social", "glitchdex", "season", "quirks"…) its real sheet, with its own label and line if given. */
  register(id, { open: fn, label, sub } = {}) {
    custom.set(id, { open: fn, label, sub });
    if (pending?.id === id && fn) {
      const late = Date.now() > pending.until;
      pending = null;
      if (!late) setTimeout(() => fn(), 0); // (asked for from the Menu before it was up)
    }
  },
  /** The real sheet an entry was given (null until then): the HUD's avatar opens My Send ID through it. */
  registered: (id) => custom.get(id)?.open ?? null,
  /** Runs an entry by its id ("support", "social", "glitchdex"…), whether or not this world's Menu draws it as a button
   *  (About's cards, a land's own links); false if there's no such entry. */
  run(id) {
    const f = [...FEATURES, ...MORE].find((x) => x.id === id);
    return f ? (runFeature(f), true) : false;
  },
  /** Land mode (land/): its sheets and its map at the top of the Menu ({ name, icon, entries, map }); null takes them away.
   *  `under: "sports"`: no tab of its own, its sheets under its tile in 🎮 Games' Send Sports (the Send Skate Park). */
  setLand(spec) {
    landMenu = spec;
    indexP = indexFor = null;
    menuTab = spec?.under ? "games" : "everywhere";
  },
  /** The 3D world hands the Menu its warp (null when the world goes away). */
  setWarp(fn) {
    onWarp = fn;
    if (fn) setTimeout(runNext, 800); // (a move another world's 🌌 tab asked for)
  },
  get home() {
    return homeHash();
  },
};
