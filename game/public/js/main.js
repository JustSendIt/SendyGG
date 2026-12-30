// Boots the game: chain + artifacts, saved progress, the title screen, the
// HUD and the router. sendy.gg/ is the sign-in and then the launch pad on the
// page (engine/home.js), from which each world has its own address; Sendy's
// Universe is the 3D world (/world, js/meta/) whenever this browser has WebGL2
// and the player hasn't picked the classic map (/map); each building opens as a location scene
// (/<place>, its tab and the Menu's verb in history.state: routes.js), over the
// paused 3D world when that is the front door. Old #routes (#world, #loc/...,
// and the old screens': hub, forge, kingdom, farms, workshop, chain) lead to
// their pages (nav.js).
import { C, boot, getAddress } from "./chain.js";
import { G, applyWorld, maybeRaid, nameCast, readDiamond } from "./game.js";
import { NET, Wallet, chooseNet } from "./net.js";
import { setSpace, getAudio, setAudio, onGate } from "./sfx.js";
import { P, checkedInToday, loadProgress, onChange, save } from "./state.js";
import { normal, newest } from "./engine/audio/prefs.js";
import { $, clear, h, toast } from "./ui.js";
import { initInput } from "./engine/input.js";
import { closeSheet, mountHud, openSheet, refreshHud } from "./engine/hud.js";
import { checkAchievements, notePlayed } from "./engine/meta.js";
import { mountScene, refreshBadges } from "./engine/scene.js";
import { mountAbout } from "./engine/about.js";
import { startAboutTour } from "./engine/about-tour.js";
import { Story } from "./engine/story.js";
import { storyHere } from "./engine/questline.js";
import { showTitle } from "./engine/title.js";
import { isGuest, loadSendrhMe } from "./engine/guest.js";
import { mountWorld } from "./engine/world.js";
import { emailOnly, rhBoot, rhPeekSession } from "./sendrh/shell.js";
import { frontDoor, homeHash, webgl2, worldIsHome } from "./meta/door.js";
import { go, here, reroute, routeLinks, setWorldWord, tidyAddress } from "./nav.js";
import { ADMIN_PAGE, KIT_HUB, OWNER_LANDS, REALM_AREAS, isKitWord, landName } from "./routes.js";
import { WORLDS, worldOfWord } from "./meta/worlds.js";
import { spotlightFn } from "./meta/menu.js";
import { NEXT_KEY } from "./meta/menuworld.js";
import { installFun } from "./meta/fun/index.js";
import { installParty, openParty } from "./meta/party/index.js";
import { installSendlings } from "./meta/sendlings/index.js";
import { LOCATIONS } from "./engine/locations.js";
import { titleFor } from "./engine/pagetitle.js";
import { did } from "./engine/did.js";
import { TO_PAD, errorBox } from "./engine/oops.js";
import { offer } from "./vr/boot.js";

// the 3D world, loaded on first use (three.js and all); if it can't start, the classic map stands in. A land (/citadel:
// js/meta/land/) is the same engine with a world of its own: one world a page, so between the islands and a land the
// page loads afresh
// the lands: the Sendlands, and the Kingdom Realm's areas (one word each; js/meta/land/realm.js knows which is which)
const realmLand = (word) => () => import("./meta/land/realm.js").then((m) => ({ landSpec: () => m.landSpec(word) }));
// (the realm's Colosseum and its stands are the Send Colosseum now: a stadium of its own, js/meta/colosseum/)
const colosseumLand = (word) => () => import("./meta/land/colosseum.js").then((m) => ({ landSpec: () => m.landSpec(word) }));
const LAND_SPECS = { citadel: () => import("./meta/land/sendlands.js"), royale: () => import("./meta/land/royale.js"), arenas: () => import("./meta/land/arenas.js"), skate: () => import("./meta/land/skate.js"), ...Object.fromEntries(Object.values(REALM_AREAS).map((w) => [w, realmLand(w)])), [REALM_AREAS.arena]: colosseumLand(REALM_AREAS.arena), [REALM_AREAS.stands]: colosseumLand(REALM_AREAS.stands) };
// a world made with the Sendy World Kit (/<name>world: js/kit/land.js) is a land too, one page each
const kitLand = (word) => () => import("./kit/land.js").then((m) => ({ landSpec: () => m.landSpec(word) }));
const landOf = (head) => (Object.hasOwn(LAND_SPECS, head) || isKitWord(head) ? head : null);
let worldP = null;
let worldLandId; // the land this page's world is (null: the islands), once one is loading
let worldId; // and which islands (meta/worlds.js: Sendy Universe, the Crystal Palace's spiral, or the Playground at /playground)
let worldFailed = false;
// the realm's five overworld districts are one land (walking between them only changes the address)
const OVERWORLD_WORDS = new Set(["fields", "city", "woods", "docks", "avenues"].map((a) => REALM_AREAS[a]));
const sameWorld = (a, b) => a === b || (OVERWORLD_WORDS.has(a) && OVERWORLD_WORDS.has(b));
// which: the islands' world (worlds.js); left out, the one this page has (a place's page opens over it), else the base
const loadWorld = (landId = null, which = undefined) => {
  const want = landId ? null : (which ?? (worldP ? worldId : worldOfWord(null)));
  if (worldP && (!sameWorld(worldLandId, landId) || (!landId && want !== worldId))) {
    window.SendyPad?.hop(); // (the game's own reload: no launch pad for it)
    location.reload(); // the address already says where to: that world, on a fresh page
    return new Promise(() => {});
  }
  if (!worldP) (worldLandId = landId), (worldId = want), want && setWorldWord(WORLDS[want].word);
  // the first time: Sendy's loading screen, up until the world's first frame (route() closes it); on the world's own
  // address it has been up since the first paint (index.html)
  const where = landId ? landName(landId) : WORLDS[want].name;
  if (!worldP) import("./meta/loading.js").then(() => window.SendyLoading?.open({ where }).rename(where));
  return (worldP ??= import("./meta/world.js")
    .then(async (m) => {
      if (!landId) m.setWorld(want);
      if (landId) {
        window.SendyLoading?.step("Surveying the land", 4);
        m.setLand(await (await (LAND_SPECS[landId] ?? kitLand(landId))()).landSpec());
      }
      return m.getWorld();
    })
    .catch((e) => {
      console.error("the 3D world could not start; the classic map stands in", e);
      worldFailed = true;
      return null;
    }));
};
/** A landmark of the classic map (engine/art/universe.js): its game's own page, or its spot in the 3D world. */
function toLandmark(l) {
  if (l.href) return void location.assign(l.href);
  if (!webgl2() || worldFailed) return void toast(`${l.name} is in the 3D world, which this browser can't show.`);
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify({ ...l.next, at: Date.now() })); // (the Menu makes the move once it's up)
  } catch {}
  go("world", { exact: true });
}
const worldOk = () => worldIsHome() && webgl2() && !worldFailed;

let Music = null;
const musicReady = import("./engine/music.js").then((m) => (Music = m.Music)).catch(() => null);

const root = $("#screen");
G.scenes = true;

let cleanup = null;
let token = 0;
let routeHead = "";
let swallowTapsUntil = 0;
/** A tap that entered or left a building must not also hit the screen that replaces it (phones fire that click late). */
function armRouteTap(head) {
  const from = routeHead;
  const building = (h) => h === "loc";
  const outside = (h) => h === "world" || h === "map";
  if ((building(from) && outside(head)) || (outside(from) && building(head))) {
    const narrow = matchMedia("(max-width: 900px), (pointer: coarse)").matches;
    if (narrow) swallowTapsUntil = performance.now() + 550;
  }
  routeHead = head;
}
addEventListener(
  "click",
  (e) => {
    if (performance.now() >= swallowTapsUntil) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
let routed = null; // the route on screen, so a step that doesn't change it (popstate and hashchange both) draws nothing new
let freshHome = false; // a sign-up just now, for sendy.gg/'s present (engine/home.js → arrive.js), used once
let leaveHome = null;
/** Resolves once the player is past sendy.gg/ (into a world, a place, a page): what waits for that (start) waits here. */
const homeLeft = new Promise((r) => (leaveHome = r));
// The about pages (/about, /whitepaper) are a page of their own (the owner, 2026-12-04: "have the about page load
// without the world behind it, have it load on its on screen"): opened by their address, the page boots without the
// title, the HUD, the world or the launch pad, and a step from them into the game is a page load. Opened from inside the
// game, they hide the world and the HUD instead.
const ALONE = ["about", "whitepaper"];
const alonePage = () => ALONE.includes(location.pathname.slice(1));
let alone = false; // this page booted as an about page alone
/** Ends the conversation on screen, if there is one (engine/story.js). */
const hushStory = () => document.querySelector(".dlg") && import("./engine/story.js").then((m) => m.hush()).catch(() => {});
async function route(e) {
  tidyAddress(); // an old #route (a tool, an old link in a page) becomes its path
  // AirDrop Parties have no building: their sheet is their place (the Codex's Go ▶ comes here, and an old #loc/party/<id>)
  const oldParty = /^#loc\/party(?:\/([^/]+))?/.exec(location.hash);
  const party = e?.detail?.party ?? (oldParty ? (oldParty[1] ?? "codex") : undefined);
  if (party !== undefined) {
    go(worldOk() ? "world" : "map", { replace: Boolean(oldParty) });
    openParty(party === "codex" ? null : party);
    return;
  }
  const raw = (location.pathname === "/playground" ? "playground" : here()) ?? (worldOk() ? "world" : "map");
  // the Playground is @send's alone on the public game (NET.playground, /api/config): anyone else plays Sendy Universe
  if (raw.split("/")[0] === "playground" && !NET.playground) return void go("world", { exact: true, replace: true });
  // the Sendlands and the Kingdom Realm too (NET.ownerLands, the owner 2026-12-15): the page's own way there, as the server's
  if (OWNER_LANDS.includes(raw.split("/")[0]) && !NET.ownerLands) return void go("world", { exact: true, replace: true });
  const [head, ...rest] = raw.split("/");
  // from an about page alone into the game: the game's own page load, in place of this step
  if (alone && head !== "about") return void location.replace(location.pathname + location.search);
  // /launch (the pad on its own, before it lived at sendy.gg/): sendy.gg/ now
  if (head === "launch") return void go("home", { replace: true });
  // without WebGL2 (or after the world failed to start) the 3D world is the classic map, silently
  if ((head === "world" || head === "playground" || landOf(head)) && (!webgl2() || worldFailed)) {
    go("map", { replace: true });
    return;
  }
  if (raw === routed && !e?.detail?.force) return;
  routed = raw;
  // sendy.gg/: the launch pad on the page, beside the 25 Days of Sendmas (engine/home.js); a world this page had stays
  // loaded out of sight (the pad's Play goes back into it), the HUD hides (css/engine.css)
  if (head === "home") {
    closeSheet(true); // (a world's sheet, the check-in say, doesn't follow you back to the launch pad)
    hushStory();
    const mine = ++token;
    cleanup?.();
    cleanup = null;
    G.refreshers.clear();
    clear(root);
    document.body.dataset.view = "home";
    document.title = titleFor({ head }); // (the front page is the game itself: "Sendy Universe")
    document.documentElement.classList.remove("meta-overlay");
    worldP?.then((w) => w?.hide());
    if (window.SendyLoading?.isOpen) window.SendyLoading.done();
    const { mountHome } = await import("./engine/home.js");
    if (mine !== token) return;
    cleanup = mountHome(root, { fresh: freshHome });
    freshHome = false;
    Music?.play?.("title", { intensity: 0.3 });
    offer(); // (a headset here: Enter VR from the launch pad)
    scrollTo({ top: 0 });
    return;
  }
  leaveHome();
  armRouteTap(head);
  const mine = ++token;
  let cameFrom = null; // the building the player came back from (the classic map)
  cleanup?.();
  cleanup = null;
  G.refreshers.clear();
  clear(root);
  const isLoc = head === "loc" && rest[0];
  const isAbout = head === "about";
  const isKit = head === KIT_HUB || head === ADMIN_PAGE; // the Sendy World Kit's hub, and its queue (js/kit/hub.js)
  const landId = landOf(head);
  const isWorld = head === "world" || head === "playground" || Boolean(landId);
  const overWorld = isLoc && worldOk(); // (the about pages never: they're a screen of their own)
  if (!isWorld && !overWorld) window.SendyLoading?.drop(); // (nothing here that it's waiting for)
  // out of a place's page back into the world: what its people were saying ends with it (it was about that place),
  // so no conversation is left over the world, its keys held
  // (and no story box follows you onto the guide, the white paper or the World Kit's page)
  if ((isWorld && document.body.dataset.view === "scene") || isAbout || isKit) hushStory();
  document.body.dataset.view = isWorld ? "world" : isLoc ? "scene" : isKit ? "about" : isAbout ? "about" : "map";
  document.documentElement.classList.toggle("meta-overlay", Boolean(overWorld));
  // the tab, the history list and a screen reader hear which page this is (engine/pagetitle.js)
  document.title = titleFor({ head, rest, land: landId, kit: head === KIT_HUB, admin: head === ADMIN_PAGE, names: { place: (id) => LOCATIONS[id]?.name, land: landName } });
  if (isLoc && LOCATIONS[rest[0]]) did("visit", rest[0]); // (a daily quest counts each place once: state.js did)
  try {
    if (isWorld) {
      const w = await loadWorld(landId, landId ? undefined : worldOfWord(head));
      if (mine !== token) return;
      if (!w) {
        window.SendyLoading?.done();
        return go("map", { replace: true });
      }
      w.show();
      // the loading screen goes once the world has drawn (a land, once its own art and systems are up too)
      if (window.SendyLoading?.isOpen) {
        window.SendyLoading.step(landId ? "Opening the gates" : "Almost there", 94);
        // (and what you see from where you start: the sea, the sky, the mountains)
        Promise.race([Promise.all([w.landReady, w.firstView()]), new Promise((r) => setTimeout(r, 15000))]).then(() => requestAnimationFrame(() => requestAnimationFrame(() => window.SendyLoading.done())));
      }
    } else if (overWorld) {
      // the place's page opens at once; the world (loading the first time) appears under it, you at its door, and the
      // loading screen (every way in opens it now: the launch pad first) goes once it's there, or at once if it can't be
      loadWorld()
        .then((w) => mine === token && w?.under(isLoc ? rest[0] : null))
        .catch(() => {})
        .finally(() => window.SendyLoading?.isOpen && requestAnimationFrame(() => requestAnimationFrame(() => window.SendyLoading.done())));
    } else {
      worldP?.then((w) => w?.hide());
    }
    if (isKit) {
      const { mountHub } = await import("./kit/hub.js");
      if (mine !== token) return;
      cleanup = mountHub(root, { admin: head === ADMIN_PAGE });
      Music?.play?.("title", { intensity: 0.3 });
      scrollTo({ top: 0 });
    } else if (isAbout) {
      cleanup = mountAbout(root, { tab: rest[0] === "paper" ? "paper" : "guide", onTour: startAboutTour });
      Music?.play?.("title", { intensity: 0.3 });
      scrollTo({ top: 0 });
    } else if (isLoc) {
      const home = homeHash();
      const c = await mountScene(root, rest[0], { tab: rest[1], full: Boolean(rest[2]), back: () => go(home), backLabel: home === "world" ? "← World" : "← Map", backTip: home === "world" ? "Back to the world, outside this door (Esc)" : "Back to the world map (Esc or M)" });
      if (mine !== token) c?.();
      else cleanup = c;
      scrollTo({ top: 0 });
      // a verb from the Menu's search: point at it
      if (rest[2] && mine === token) spotlightFn(decodeURIComponent(rest[2]));
    } else if (!isWorld) {
      const w = await mountWorld(root, { onOpen: (id) => go(`loc/${id}`), onGo: toLandmark });
      if (mine !== token) w.destroy();
      else {
        cleanup = w.destroy; // the map picks its music by the region in view
        // back from a building: the keyboard goes back on it (engine/scene.js notes the last one opened)
        try {
          cameFrom = w.els[sessionStorage.getItem("place.last")] ?? null;
          sessionStorage.removeItem("place.last");
        } catch {}
      }
    }
  } catch (e) {
    console.error(e);
    root.append(errorBox("This place hit an error", "Something here stopped working. Your progress is safe.", { detail: e.message ?? e, retry: () => reroute(), retryTip: "Open this place again", out: TO_PAD }));
  }
  if (!isWorld) root.focus({ preventScroll: true });
  if (cameFrom?.isConnected && mine === token) cameFrom.focus({ preventScroll: true });
}

// After every action: the purse, the story, trophies, badges, and sometimes Rugger.
// The music swells with the action and settles back after a while.
let badgeTimer = 0;
let calmTimer = 0;
async function afterAction() {
  Music?.setIntensity(1.6);
  clearTimeout(calmTimer);
  calmTimer = setTimeout(() => Music?.setIntensity(document.body.dataset.view === "scene" ? 0.6 : 0.2), 25000);
  await refreshHud();
  if (storyHere()) await Story.check(); // (the chapters advance in the Playground, their own world: engine/questline.js)
  checkAchievements();
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => refreshBadges().catch(() => {}), 600);
  maybeRaid();
}
G.refreshNav = afterAction;

onChange(() => refreshHud());

// --- the sound settings -----------------------------------------------------------
// One set on every page (engine/audio/prefs.js): this device's copy (changed on any page of the game, golf and the
// sports included) or the save's (the Send ID's, changed on another device), whichever changed last; every change
// after that is saved with the player, so their Send ID carries it.
const audioOfSave = (s) => normal({ sound: s.sound, music: s.music ?? 0.6, sfx: s.sfx ?? 0.8, musicOn: s.musicOn, sfxOn: s.sfxOn, muted: s.muted, at: s.audioAt ?? 0 });
function syncAudio() {
  const saved = audioOfSave(P.settings);
  const best = newest(saved, getAudio()); // (a tie, the old copies without a time: the save, as before)
  setAudio(best, { at: best.at });
  audioSynced = true;
  keepAudio();
}
let audioSaving = 0;
let audioSynced = false; // (nothing is saved before the player's own save has loaded)
function keepAudio() {
  if (!audioSynced) return;
  const a = getAudio();
  const s = P.settings;
  if (s.audioAt === a.at && s.muted === a.muted && s.music === a.music && s.sfx === a.sfx && s.musicOn === a.musicOn && s.sfxOn === a.sfxOn) return;
  Object.assign(s, { sound: !a.muted, muted: a.muted, music: a.music, sfx: a.sfx, musicOn: a.musicOn, sfxOn: a.sfxOn, audioAt: a.at });
  clearTimeout(audioSaving);
  audioSaving = setTimeout(save, 600);
}
onGate(keepAudio);

// --- boot -----------------------------------------------------------------------
/** Loads this player's progress and the world they play in (again after a wallet connects). */
async function enter() {
  if (NET.testnet) C.accounts[0] = Wallet.account ? getAddress(Wallet.account.toLowerCase()) : C.accounts[0];
  await rhPeekSession(); // a testnet player signed in with email only keeps their save under their Send ID
  await loadProgress();
  applyWorld();
  syncAudio();
  setSpace(P.settings.sound3d !== false);
  document.documentElement.classList.toggle("motion-off", !P.settings.motion);
  document.documentElement.dataset.net = NET.id;
  nameCast();
  await readDiamond().catch(() => {});
  notePlayed(P.player ?? 0);
  await rhBoot(); // Send Town: who the player is in SendRH (session, Send ID, the XP counter)
}

async function start() {
  tidyAddress(); // /#world, /#loc/forge/codex, ...: the old addresses read as their clean paths from the first paint
  // the launch pad is sendy.gg/ itself (engine/home.js): /launch, its old page of its own, is that now; every other page
  // opens straight away (padgate.js asks for nothing first any more). The playtests that skip the pad (tools/playtest.mjs
  // without --launch) open / in the world, as before
  if (location.pathname === "/launch") history.replaceState(null, "", `/${location.search}`);
  if (location.pathname === "/" && window.SendyPad?.off?.()) history.replaceState(null, "", `/${frontDoor()}${location.search}`);
  try {
    await chooseNet();
    import("./engine/update.js").then((m) => m.watchBuild()).catch(() => {}); // a newer build goes live: this page moves onto it
    if (NET.testnet) await Wallet.restore().catch(() => null);
    await boot();
  } catch (e) {
    window.SendyLoading?.drop();
    clear(root, NET.public ? errorBox("Can't reach the game server", "It isn't answering right now. Your progress is saved: try again in a minute.", { detail: e?.message ?? null, retry: () => location.reload(), retryTip: "Load the page again" }) : h("div.msg.bust", h("h4", "Can't reach the game server"), "Start it with ", h("code", "npm run game"), " in the SendSolidityTest folder, then reload."));
    return;
  }
  await enter();
  clear(root);
  if (alonePage()) return startAlone();

  let fresh = false;
  // on the testnet you play as your wallet, or (Send Town's email accounts) signed in with email and no wallet
  const needsWallet = NET.testnet && (!NET.ready || (!Wallet.account && !emailOnly()));
  // The title is the sign-in: for a player with no game yet (no name: sign up, or explore as a guest) and a sign-up asked
  // for (guest.js signUp); a returning player goes straight on (at sendy.gg/, to the launch pad on the page).
  // a guest who chose to look round (the title's "Play as a guest", or playing the Kingdom Realm as a guest) isn't
  // asked again on every page of the visit: only a sign-up asked for brings the title back
  let wantSignUp = false;
  let guestChosen = false;
  try {
    wantSignUp = sessionStorage.getItem("title.signup") === "1";
    guestChosen = sessionStorage.getItem("title.guest") === "1" && isGuest();
  } catch {}
  if (needsWallet || (!P.name && !guestChosen) || wantSignUp) {
    window.SendyLoading?.hold(true); // (the way in first; what's loading shows after it)
    ({ fresh } = await showTitle({ onConnect: enter }).finally(() => window.SendyLoading?.hold(false)));
    try {
      sessionStorage.setItem("title.seen", "1");
    } catch {}
    nameCast();
  }
  await musicReady;
  mountHud();
  import("./engine/refresh.js").then((m) => m.refreshToast()).catch(() => {}); // a planned world refresh, once a day (PUBLIC.md)
  installFun(); // Send Blocks, shards, Glitchlings, retro mode and the Season Pass (meta/fun/)
  installParty(); // AirDrop Parties: the 🎉 pill, the drops falling, the AirDrop wallet (meta/party/)
  installSendlings(); // your avatar is the Sendling you play as: the 🧸 pill and My Sendling (meta/sendlings/)
  initInput();
  await refreshHud();
  loadSendrhMe().then((m) => m?.linked && refreshHud()).catch(() => {}); // "✓ sendrh.com" on the HUD chip (engine/guest.js)
  addEventListener("routechange", route);
  addEventListener("popstate", route);
  addEventListener("hashchange", route);
  routeLinks();
  // (signed up on a land's page, or from the Worlds page to build one: you stay there; at sendy.gg/ the launch pad is next, on the page)
  if (fresh && here() !== "home" && here() !== KIT_HUB && !Object.hasOwn(LAND_SPECS, here() ?? "")) go(frontDoor() === "world" && webgl2() ? "world" : "map");
  freshHome = fresh && here() === "home";
  // the story's Go ▶: in the 3D world a beacon and a warp offer (the spotlight comes once you're in)
  Story.setNavigator((loc, step) => {
    if (!worldOk()) return void go(loc === "map" ? "map" : `loc/${loc}`);
    if (loc === "map") return void go("world");
    if (here()?.match(/^loc\/([^/]+)/)?.[1] === loc) return; // already in: the spotlight follows
    go("world");
    loadWorld().then((w) => w?.goTo(loc, { step }));
  });
  // each world's own main quest loop on the HUD, first (meta/loops.js; the chapters are the Playground's): this page's
  // world's or land's, Sendy Universe's over a page that's no world's own (a place's, the map); its Go opens the world
  import("./meta/loops.js")
    .then((m) => {
      m.setWorldOpener((fn) => (go("world"), loadWorld().then((w) => w && fn(w))));
      const head = location.pathname.replace(/^\//, "").split("/")[0], land = landOf(head);
      m.loopForPage({ land, world: land ? null : head === "playground" ? "playground" : "universe" });
    })
    .catch((e) => console.error("the world's quest loop could not start", e));
  // a sign-up just now on a page of its own (not sendy.gg/, whose page plays it): a new Send ID's first Sendling, opened
  // like a present, over the world loading (meta/sendlings/arrive.js)
  const present = fresh && here() !== "home" ? import("./meta/sendlings/arrive.js").then((m) => m.arrive({ fresh })).catch(() => {}) : null;
  await route();
  refreshBadges().then(() => refreshHud()).catch(() => {});
  setInterval(async () => {
    await refreshHud();
    for (const fn of G.refreshers) fn({ tick: true });
  }, 15000);
  setInterval(() => refreshBadges().then(() => refreshHud()).catch(() => {}), 30000);

  await present;
  await homeLeft; // (at sendy.gg/ the check-in and the story wait until the player launches into a world)
  if (storyHere()) await Story.maybeIntro(); // (Sendy's chapter intros are the Playground's)
  // a card on an about page alone asked for something of the game (engine/about.js carry): the game is up now
  if (sessionStorage.getItem("about.carry")) import("./engine/about.js").then((m) => m.carryOn()).catch(() => {});
  // (a guest has no account to check in with: the sheet stays in the Menu, where Check in offers the sign-up)
  // (nor over the World Kit's editor or its sheets: the check-in waits in the Menu while a world is being built)
  // Today's check-in is the first thing on the HUD's strip and its 🔥 pill pulses (hud.js checkInFirst); the sheet no
  // longer opens by itself over whatever you came to do (the interface audit, 2026-12-08).
}

/** An about page alone: just the page (its facts read from the chain and the save the boot loaded), and its music. */
async function startAlone() {
  alone = true;
  document.documentElement.classList.add("page-alone");
  await musicReady;
  addEventListener("routechange", route);
  addEventListener("popstate", route);
  addEventListener("hashchange", route);
  routeLinks();
  await route();
}

start();
