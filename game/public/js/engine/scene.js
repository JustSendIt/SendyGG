// A location: the building you walked into. Its header (art, region, the host
// who greets you, how much of its Codex you have mastered) and three tabs:
//   Play       the game layer from js/game/play/<id>.js: stations and verbs
//   Workbench  the full control panel for the module (every option, every field)
//   Codex      a form for every function of the module, straight from its ABI
// The world is built before anyone plays (lib/forge-world.ts), so every
// building is open; until the page has the world's manifest, a place says so.
import { C, NET, api } from "../chain.js";
import { CAST, G, act, me, quietly, walletSend, walletless } from "../game.js";
import { SFX } from "../sfx.js";
import { P } from "../state.js";
import { clear, h } from "../ui.js";
import * as kit from "../screens/kit.js";
import * as juice from "./juice.js";
import * as ui from "./ui-game.js";
import { LOCATIONS, REGIONS, modIdOf, moduleOf, stateOf } from "./locations.js";
import { badgeOf, equipped, moduleMastery, ownerDesksHere, setBadge } from "./meta.js";
import { glance, sections, keepPlace } from "./placekit.js";
import { front } from "./front.js";
import { PURPOSE } from "./place-purpose.js";
import { isGuest, signUp } from "./guest.js";
import { sendy2d } from "./sendy2d.js";
import { Story } from "./story.js";
import { sceneHook } from "../sendrh/shell.js";
import { RH, rhJoined } from "../sendrh/rh.js";
import { areaName } from "../meta/area.js";
import { homeHash } from "../meta/door.js";
import { realmDoorFor } from "./realm-doors.js";
import { go } from "../nav.js";

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});
let BUILDINGS = null;
import("./art/buildings.js")
  .then((m) => {
    BUILDINGS = m.BUILDINGS;
    // a building opened straight from a link (not via the map) still animates
    if (m.ART_CSS && !document.getElementById("art-css")) document.head.append(h("style#art-css", m.ART_CSS));
  })
  .catch(() => {});

const plays = new Map();
// which locations have a play layer, from the server (so the page never asks for one that isn't there)
let have = null;
const listed = () => (have ??= api("/api/plays").then((r) => new Set(r.ids)).catch(() => new Set()));
/** The play layer of a location (null when it has none). */
export async function playOf(id) {
  if (!(await listed()).has(id)) return null;
  if (!plays.has(id)) plays.set(id, import(`../game/play/${id}.js`).then((m) => m.default ?? null).catch((e) => {
    console.error(`play/${id}.js`, e);
    return null;
  }));
  return plays.get(id);
}

/** The context every play layer gets. */
export function contextFor(id, extra = {}) {
  const mod = moduleOf(id);
  return {
    id,
    loc: LOCATIONS[id],
    mod,
    me,
    isOwner: kit.isOwner,
    sendAs: kit.sendAs,
    view: kit.view,
    act,
    kit,
    ui,
    juice,
    story: Story,
    sfx: SFX,
    get music() {
      return Music;
    },
    // go("shop", null, { pick: "Sword" }) walks there with the thing to pick; that building reads it with ctx.picked()
    go: (loc, tab, { pick } = {}) => {
      if (pick != null) sessionStorage.setItem(`pick.${loc}`, String(pick));
      go(loc === "map" ? homeHash() : `loc/${loc}${tab ? "/" + tab : ""}`);
    },
    /** What a signpost asked this building to pick (read once). */
    picked: () => {
      const v = sessionStorage.getItem(`pick.${id}`);
      sessionStorage.removeItem(`pick.${id}`);
      return v;
    },
    C,
    P,
    G,
    TOKEN: kit.TOKEN,
    CAST,
    ...extra,
  };
}

/** Asks every built location's play layer what is ready (for the map's badges). */
export async function refreshBadges() {
  for (const id of Object.keys(LOCATIONS)) {
    if (stateOf(id) !== "built") {
      setBadge(id, null);
      continue;
    }
    const pl = await playOf(id);
    if (!pl?.ready) continue;
    // the game reading for itself: a badge's reads never count as the player's. It waits out an action of
    // theirs (whose reads do count), and holds its quiet only for one building at a time.
    for (let i = 0; G.acting > 0 && i < 120; i++) await new Promise((r) => setTimeout(r, 250));
    if (G.acting > 0) continue;
    G.quiet++;
    try {
      setBadge(id, await pl.ready(contextFor(id)));
    } catch {
      setBadge(id, null);
    } finally {
      G.quiet--;
    }
  }
}

/** Buildings with a theme of their own (the rest play their region's). */
const SCENE_THEME = { shop: "shop", market: "shop", treasure: "shop", craft: "shop", premium: "shop", monster: "battle", arena: "battle" };

const TABS = [
  { id: "play", label: "🎮 Play", tip: "The game: what you can do here, with the characters" },
  { id: "bench", label: "🧰 Workbench", tip: "Every option and field of this building's functions, in full" },
  { id: "codex", label: "📖 Codex", tip: "A form for every function of this module, generated from its ABI" },
];

let lastPlace = null;
/** Draws location `id` into root. Returns a cleanup function. */
export async function mountScene(root, id, { tab: wantTab, full = false, back, backLabel = "← Map", backTip = "Back to the world map (Esc or M)" } = {}) {
  const L = LOCATIONS[id];
  if (!L) {
    go(homeHash());
    return () => {};
  }
  // what the last place's people were saying was about that place: it ends when you walk into another one
  if (lastPlace && lastPlace !== id) Story.hush();
  lastPlace = id;
  try {
    sessionStorage.setItem("place.last", id); // (the classic map puts the keyboard back on this building: engine/world.js)
  } catch {}
  const R = REGIONS[L.region];
  const st = stateOf(id);
  const cleanups = new Set();
  const scene = h("div.scene", { "data-region": L.region, "data-loc": id, style: { "--region": R.color } });
  root.append(scene);
  Music?.play?.(SCENE_THEME[id] ?? R.music, { intensity: 0.6 });

  // --- header -----------------------------------------------------------------------------
  const art = h("div.scene-art", { "aria-hidden": "true" });
  const drawArt = (state) => {
    const b = BUILDINGS?.[id];
    if (b) art.innerHTML = b.draw(state);
    else art.replaceChildren(h("span.scene-emoji", L.emoji));
  };
  drawArt(st);
  // the host's line is behind their face: their greeting waits there with a dot, an answer to a move of yours pops
  // out and folds away again, so the stations keep the room; a press on the face opens it to stay
  const sayText = h("span.say-text");
  const sayLive = h("span.sr-only", { role: "status", "aria-live": "polite" });
  const about = h("small.say-about", L.blurb); // (the place's longer description, when the header shows its one-line purpose)
  const bubble = h("div.say-bubble", { id: `scene-say-${id}`, hidden: true, onclick: () => say(false) }, sayText, about);
  const faceBtn = h("button.scene-host-face", { type: "button", "aria-expanded": "false", "aria-controls": bubble.id, "data-tip": "What your host says about this place", onclick: () => hello() });
  const hostSlot = h("div.scene-host", faceBtn, bubble, sayLive);
  let sayT = 0;
  let said = "";
  const say = (open, { stay = false } = {}) => {
    clearTimeout(sayT);
    bubble.hidden = !open;
    if (open) delete faceBtn.dataset.unread;
    faceBtn.setAttribute("aria-expanded", String(open));
    if (open && !stay) sayT = setTimeout(() => say(false), 7000);
  };
  // the host's own welcome, with its story, the first time their face is pressed; after that what they last said (it used
  // to open by itself over the page: a building opens on what you can do there, engine/front.js)
  let welcome = null;
  const hello = () => {
    const w = welcome;
    welcome = null;
    if (!w) return say(bubble.hidden, { stay: true });
    delete faceBtn.dataset.unread;
    w();
  };
  bubble.addEventListener("pointerenter", () => clearTimeout(sayT)); // (being read: it stays until pressed)
  scene.addEventListener("pointerdown", (e) => !bubble.hidden && !hostSlot.contains(e.target) && say(false));
  cleanups.add(() => clearTimeout(sayT));
  const glanceSlot = h("div.scene-glance");
  // how much of this building's Codex you have used: a count on its Codex tab (the tab is where it is spent)
  const masteryCount = h("small.scene-tab-count");
  const drawMastery = () => {
    const m = moduleOf(id) ? moduleMastery(id) : null;
    masteryCount.textContent = m && m.all ? `${m.done}/${m.all}` : "";
    masteryCount.hidden = !(m && m.all);
    masteryCount.parentElement?.setAttribute("data-tip", m && m.all ? `A form for every function of this building, generated from its ABI. You have used ${m.done} of the ${m.all}` : TABS[2].tip);
  };
  scene.append(
    h(
      "header.scene-head",
      h("button.btn.btn-ghost.btn-sm.scene-back", { type: "button", "data-tip": backTip, onclick: () => back?.() }, backLabel),
      art,
      // one line of purpose under the name (the longer description is with the host's line)
      h("div.scene-titles", h("div.kicker", areaName(id)), h("h1.scene-name.display", L.name), h("p.scene-blurb", PURPOSE[id]?.do ?? L.blurb)),
      glanceSlot,
      hostSlot,
    ),
  );

  const host = (who, text) => {
    const isSendy = who === "sendy" || who === undefined;
    const name = isSendy ? "Sendy" : (CAST[who]?.name() ?? "");
    const face = isSendy ? sendy2d(52) : null;
    clear(faceBtn, face ? face.el : h("span.dlg-emoji", { "aria-hidden": "true" }, CAST[who]?.emoji ?? "🙂"));
    faceBtn.setAttribute("aria-label", `${name || "Your host"}: what they say about this place`);
    clear(sayText, h("b", name), " ", text);
    about.hidden = !PURPOSE[id]?.do || !L.blurb || text === L.blurb;
    const line = `${name}: ${typeof text === "string" ? text : (text?.textContent ?? "")}`;
    if (line !== said) {
      const greeting = !said;
      said = line;
      sayLive.textContent = line; // (a screen reader hears each new line, open or folded)
      // the greeting waits behind the face (a dot says it is there): on arrival the page is clear, tabs and all. A
      // later line, an answer to a move of yours, pops out
      if (greeting) faceBtn.dataset.unread = "";
      else say(true);
    }
    if (face) face.play(equipped().emote ?? "wave");
  };

  // --- no world yet: the page has no manifest (the testnet deploy hasn't run, or the practice world is still being built)
  if (st !== "built") {
    host(L.host === "sendy" ? "sendy" : L.host, NET.testnet ? "The Send world isn't on this chain yet. Come back once it's deployed, or play it on the practice chain." : "The practice world is still being built. Give it a moment, then come back.");
    scene.append(h("div.msg.warn", h("h4", "Not here yet"), NET.testnet ? "The world is deployed once by its keeper (scripts/deploy-testnet.ts). Every building opens as soon as it is." : "The game server builds the whole world on a fresh practice chain before anyone plays. Reload in a moment."));
    return () => {};
  }

  // Send Town's hook: this place's ghosts (the hunt), and "connect a wallet" for an email-only player
  cleanups.add(sceneHook(scene, id));

  // --- built: tabs ------------------------------------------------------------------------
  const pl = await playOf(id);
  const tabs = TABS.filter((t) => (t.id === "play" ? Boolean(pl) : t.id === "codex" ? Boolean(codexModule(id)) : true));
  const nav = h("nav.scene-tabs", { role: "tablist", "aria-label": `${L.name}: its pages` });
  const body = h("div.scene-body", { role: "tabpanel", id: `scene-panel-${id}` });
  // (a building opens on its simple card, whatever tab it was left on: engine/front.js)
  let cur = tabs.some((t) => t.id === wantTab) ? wantTab : tabs[0].id;
  let tabCleanup = null;

  // the glance (engine/placekit.js): the one main thing to do here, what it costs and gives, and whether you can do
  // it now. It also keeps the page to one lime button and gives every disabled control its reason.
  let broke = false; // holds no SEND at all (ledger and wallet), in a building whose main thing spends it
  let lacks = null; // "sendling": this building is for the Sendling you play as, and you play as none yet
  const bar = glance({
    id,
    name: L.name,
    body: () => body,
    state: () => ({ guest: isGuest(), walletless: walletless(), broke, lacks, waiting: cur === "play" ? (badgeOf(id)?.text ?? null) : null }),
    onPlay: () => (cur === "play" || !pl ? null : show("play")),
    go,
    signUp,
    connectWallet: () => G.needWallet?.(),
    nameOf: (to) => LOCATIONS[to]?.name,
    onLine: (line) => fr.refresh(line),
    main: () => (fr.on() ? fr.main() : undefined),
  });
  const reread = quietly(async () => {
    let none = false;
    if (PURPOSE[id]?.pay === "send" && P.world.modules.ledger && !isGuest() && !walletless()) {
      const [inLedger, inWallet] = await Promise.all([kit.bal(kit.TOKEN.SEND).catch(() => 1n), walletSend(me()).catch(() => 1n)]);
      none = BigInt(inLedger) === 0n && BigInt(inWallet) === 0n;
    }
    broke = none;
    lacks = PURPOSE[id]?.needs === "sendling" && !isGuest() && rhJoined() && BigInt(await kit.view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).catch(() => 1n)) === 0n ? "sendling" : null;
    await bar.refresh();
  });
  glanceSlot.append(bar.el);
  // the stations stand side by side and the page never scrolls (engine/placekit.js sections); their chips sit
  // beside the tabs
  const sec = sections(body, { onMove: () => bar.seen(), off: () => fr.on() });
  cleanups.add(() => sec.destroy());
  // what the page opens on: its simple card, the rest behind "More" (a tab, or a button someone was sent to, opens it whole)
  const fr = front({ scene, body, id, full: full || Boolean(wantTab && wantTab !== "play"), go, signUp, connectWallet: () => G.needWallet?.(), nameOf: (to) => LOCATIONS[to]?.name, onChange: () => sync() });
  cleanups.add(() => fr.destroy());
  scene.append(h("div.scene-bar", nav, sec.rail, fr.less), body, fr.foot);
  const sync = () => {
    fr.measure();
    sec.refresh();
    return bar.refresh();
  };
  // anything in the page scrolls (the body, the row of stations, one station): "Take me to it" shows only while
  // the main action is out of view
  let seenT = 0;
  body.addEventListener("scroll", () => (seenT ||= setTimeout(() => ((seenT = 0), bar.seen()), 120)), { capture: true, passive: true });
  cleanups.add(() => clearTimeout(seenT));
  // the page redraws itself (a move, a timer, a read landing): the glance follows, at most a few times a second
  // (the first change of a burst is answered before the browser paints, so a station that rebuilds never flashes a
  // second lime button or loses a reason for a frame; the rest of the burst is one more pass)
  let syncT = 0, cool = 0;
  const mo = new MutationObserver(() => {
    if (cool) {
      if (fr.stale()) fr.measure(); // (a station redrawn later in the burst: its card is whole again before it paints)
      return void (syncT ||= setTimeout(() => ((syncT = 0), sync()), 160));
    }
    cool = setTimeout(() => (cool = 0), 160);
    sync();
  });
  mo.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "open", "aria-disabled"] });
  cleanups.add(() => (mo.disconnect(), clearTimeout(syncT), clearTimeout(cool)));

  const tabEls = new Map();
  const drawNav = () => {
    for (const t of tabs) {
      let b = tabEls.get(t.id);
      if (!b) {
        b = h("button.scene-tab", { type: "button", role: "tab", id: `scene-tab-${id}-${t.id}`, "aria-controls": body.id, "data-tip": t.tip, onclick: () => show(t.id) }, t.label, t.id === "codex" ? masteryCount : null);
        tabEls.set(t.id, b);
        nav.append(b);
      }
      b.setAttribute("aria-selected", String(t.id === cur));
      b.tabIndex = t.id === cur ? 0 : -1; // one stop for Tab; the arrow keys walk the tabs
    }
    body.setAttribute("aria-labelledby", `scene-tab-${id}-${cur}`);
    drawMastery();
  };
  nav.addEventListener("keydown", (e) => {
    const i = tabs.findIndex((t) => tabEls.get(t.id) === document.activeElement);
    const to = i < 0 ? -1 : e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    tabEls.get(tabs[to].id).focus();
  });
  let shows = 0;
  const show = async (t) => {
    // the same tab drawn afresh (a place's own refresh): the player keeps their place (the page's scroll, each inner
    // scroller, the focus) while the stations fill back in
    const again = shows++ > 0 && t === cur;
    const restore = again ? keepPlace(body) : null;
    const y = scrollY;
    if (again) body.style.minHeight = `${body.offsetHeight}px`;
    cur = t;
    try {
    } catch {}
    if (!again) SFX.play("tab"), sec.reset(), (body.scrollTop = 0);
    drawNav();
    fr.tab(t === "play" && Boolean(pl));
    tabCleanup?.();
    tabCleanup = null;
    G.refreshers.clear();
    G.refreshers.add(drawMastery);
    G.refreshers.add(reread);
    clear(body);
    try {
      if (t === "play") tabCleanup = await drawPlay(body, id, pl, { host, show, drawArt, onWelcome: (f) => ((welcome = f), (faceBtn.dataset.unread = "")) });
      else if (t === "bench") await drawBench(body, id);
      else await drawCodex(body, id);
    } catch (e) {
      console.error(e);
      // a way forward: draw the tab again; the raw message is behind a fold
      body.append(
        h(
          "div.msg.bust",
          { role: "alert" },
          h("h4", "This page didn't draw"),
          h("p", "Something went wrong while drawing it. Nothing of yours changed."),
          h("div.row.wrap", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Draws this page again", onclick: () => show(t) }, "↻ Try again")),
          h("details", h("summary", "Details"), h("p.mono.dim", String(e.message ?? e))),
        ),
      );
    }
    sync();
    if (again) {
      await quiet(body);
      restore();
      scrollTo({ top: y });
      body.style.minHeight = "";
    }
    reread().catch(() => {});
  };
  drawNav();
  if (!pl) host(L.host === "sendy" ? "sendy" : L.host, L.blurb);
  await show(cur);
  return () => {
    tabCleanup?.();
    cleanups.forEach((f) => f());
  };
}

/** Resolves once `el` has stopped changing for 200 ms (its stations' reads have landed), or after 2.5 s. */
function quiet(el) {
  return new Promise((done) => {
    const end = () => (clearTimeout(cap), clearTimeout(t), mo.disconnect(), done());
    const cap = setTimeout(end, 2500);
    let t = setTimeout(end, 200);
    const mo = new MutationObserver(() => (clearTimeout(t), (t = setTimeout(end, 200))));
    mo.observe(el, { childList: true, subtree: true });
  });
}

async function drawPlay(body, id, pl, { host, show, drawArt, onWelcome }) {
  const L = LOCATIONS[id];
  const offs = new Set();
  const ctx = contextFor(id, {
    root: body,
    host,
    tab: show,
    refresh: () => show("play"),
    onCleanup: (f) => offs.add(f),
    art: drawArt,
  });
  if (!ownerDesksHere()) offs.add(ui.dropOwnerDesks(body)); // the owner's desks are the Playground's alone (meta.js)
  const line = typeof pl.host === "function" ? await pl.host(ctx) : pl.host;
  const who = pl.hostWho ?? (L.host === "sendy" ? "sendy" : L.host);
  host(who, line ?? L.blurb);
  const out = await pl.play(body, ctx);
  if (typeof out === "function") offs.add(out);
  const door = realmDoorFor(id); // a Kingdom building whose feature the Kingdom Realm plays in 3D (realm-doors.js)
  if (door) body.prepend(door);
  if (pl.intro && !P.story?.intros?.[`loc:${id}`]) {
    onWelcome(async () => {
      P.story ??= { intros: {}, chapters: {}, titles: [], title: null };
      P.story.intros[`loc:${id}`] = Date.now();
      Story.say(typeof pl.intro === "function" ? await pl.intro(ctx) : pl.intro);
    });
  }
  return () => offs.forEach((f) => f());
}

// --- the Workbench: the full panels -------------------------------------------------------
const CORE_BENCH = {
  async forge(body) {
    const f = await import("../screens/forge.js");
    const stage = h("div");
    const side = h("div.stack");
    body.append(h("div.grid.cols-2", h("div.stack", stage, f.loupeCard()), side));
    const draw = () => {
      clear(stage, f.stageCard());
      clear(side, ownerDesksHere() ? [f.crownCard(), f.cutCard({ target: "world" })] : null); // the keeper's levers: the Playground's alone (meta.js)
    };
    draw();
    G.refreshers.add(draw);
  },
  async lab(body) {
    const f = await import("../screens/forge.js");
    const box = h("div.grid.cols-2");
    body.append(box);
    const draw = () => clear(box, h("div.stack", f.pocketCard(), f.pocketLoupeCard()), f.cutCard({ target: "pocket" }));
    draw();
    G.refreshers.add(draw);
  },
  async crown(body) {
    const f = await import("../screens/forge.js");
    const box = h("div.grid.cols-2");
    body.append(box);
    const draw = () => clear(box, ownerDesksHere() ? f.crownCard() : null, f.pocketCard());
    draw();
    G.refreshers.add(draw);
  },
  async watchtower(body) {
    const f = await import("../screens/forge.js");
    const box = h("div.stack");
    body.append(box);
    const draw = () => clear(box, f.raidCard());
    draw();
    G.refreshers.add(draw);
    if (ownerDesksHere()) body.append(h("div.card.flat", h("div.card-h", h("span.emoji", "🛠️"), h("h3", "Pause switches and the treasury")), h("p.dim", "AdminFacet's functions are in the Codex tab, with a form for each. Only the Send diamond's owner may pull them.")));
  },
  async ledger(body) {
    const c = await import("../screens/chainlog.js");
    const box = h("div.stack");
    body.append(box);
    const draw = () => clear(box, c.moneyCard());
    draw();
    G.refreshers.add(draw);
  },
  async chronicle(body) {
    const c = await import("../screens/chainlog.js");
    c.render(body);
  },
  async codex(body) {
    const w = await import("../screens/workshop.js");
    w.render(body, []);
  },
};

async function drawBench(body, id) {
  if (CORE_BENCH[id]) return CORE_BENCH[id](body);
  const mod = moduleOf(id);
  const [k, f] = await Promise.all([import("../screens/kingdom-panels.js"), import("../screens/farms-panels.js")]);
  const panel = k.PANELS[id] ?? f.PANELS[id];
  if (panel) panel(body, mod);
  else drawCodex(body, id);
}

// the module whose functions a place's Codex and Workbench list (Send Town places name theirs in `mod`)
const codexModule = (id) => (id === "watchtower" || id === "ledger" ? "ledger" : moduleOf(id) ? modIdOf(id) : null);
async function drawCodex(body, id) {
  const w = await import("../screens/workshop.js");
  w.render(body, codexModule(id) ? [codexModule(id)] : []);
}
