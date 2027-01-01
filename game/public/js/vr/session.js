// Being in VR: the headset's clock runs the page (frames.js), your controllers are the gamepad every game reads (map.js,
// arms.js), your head and hands stand in the game's own world (view.js, hands.js), the page's menus hang before you and the
// rest of its screen is a hologram on your wrist (screen.js), and the scene is drawn for both eyes (draw.js). One frame, in order: where your head and hands are,
// what you point at, the pad, then the game's own frame, then where that leaves you, then the picture.
import * as THREE from "three";
import { SFX } from "../sfx.js";
import { toast } from "../ui.js";
import { createActs, modeOf, pressKey } from "./acts.js";
import { createAsks } from "./asks.js";
import { BACK } from "./buttons.js";
import { createArms, createSqueeze, createTap } from "./arms.js";
import { createBody } from "./body.js";
import { createMotion } from "./motion.js";
import { breather, createDrawer, fit, isFit, placeOf, prepare, woken } from "./draw.js";
import { PAGE, SOUND, createFeel } from "./feel.js";
import { createFloats } from "./floats.js";
import { FULL, createGovernor, held, ways } from "./govern.js";
import { headset } from "../meta/perf.js";
import { frames } from "./frames.js";
import { createHands } from "./hands.js";
import { STUCK, createIdle } from "./idle.js";
import { createLobby } from "./lobby.js";
import { isText, picked } from "./keys.js";
import { HELD, LAYOUTS, MODE_LAYOUT, layoutOf, PAGE_LAYOUT, createTurn, emptyPad, padOf, pressed, raw } from "./map.js";
import { VP, onPref } from "./prefs.js";
import { createQuiet } from "./quiet.js";
import { chipOf, createReport } from "./report.js";
import { createScreen } from "./screen.js";
import { createUntouched } from "./untouched.js";
import { SEE, standalone } from "./see.js";
import { createView } from "./view.js";
import { createVisor } from "./visor.js";
import { keyWay, opens, phrase, rowsOf, sayRows } from "./words.js";
import { HANDS, endHow, firstTime } from "../engine/broadcast.js";
import { firstOf, onPage } from "../onpage.js";

let S = null; // the session going on
export const live = () => Boolean(S);
/** Out of VR. why: it's over by itself (idle.js), and the page says so. */
export function leave(why = "") {
  const s = S;
  if (!s) return;
  s.why ||= why;
  s.asks.close();
  Promise.resolve(s.session.end()).catch(() => {});
  setTimeout(() => S === s && stop(), 3000); // (a headset that has let go of VR may never say it's over: the page is its own again all the same)
}
/** What it's doing (tests, and the playtest's own headset). */
export const state = () => S?.view && { layout: S.layout, mode: S.mode, kind: S.view.kind, yaw: S.view.yaw, look: S.view.look(S.head), pad: S.pad, screen: S.screen.stats, where: S.screen.where, visor: S.visor.stats, frames: S.n, drawn: S.drawn, two: S.drawer.two, clock: S.drawer.clock, best: S.best && { sharp: S.drawer.sharp, less: S.best.g.less, level: S.best.level, hz: headset.hz, steady: S.best.g.steady, seen: { ...S.best.g.seen } }, floats: S.floats.count, pinned: S.floats.list, film: S.lobby?.film.stats ?? null, engine: S.drawer.engine === S.lobby ? "lobby" : S.drawer.engine ? "game" : null, rig: S.view.rig.position.toArray(), acts: S.acts.isOpen };

const YHOLD = 0.55; // s: Y held this long is the ☰ (let go sooner, it's the game's own Y)
const REACH = 0.055; // m from the wrist's button: a hand is at it
const TOUCH = 0.035, AWAY = 0.08, STAY = 0.08; // m from a fingertip to it: that's a touch, and that's off it again; and s it stays there to press it

const HOW = ".bc-how, .bc-lineup"; // (a how-to card up)
const hand = (side) => ({ side, src: null, on: false, p: new THREE.Vector3(), q: new THREE.Quaternion(), aim: { o: new THREE.Vector3(), d: new THREE.Vector3(0, 0, -1), q: new THREE.Quaternion() }, tip: new THREE.Vector3(), held: false, ui: false, reach: 2, pinch: null, x: 0, y: 0, trigger: 0, grip: 0, a: false, b: false, click: false, menu: false });

/**
 * The first thing a headset shows is made before you ask for it: a small room (lobby.js), its shaders in, drawn by the
 * page's own 3D where that can be had ready for a headset without starting it again (one with a chip of its own), so the
 * headset has one surface from the first frame to the last. Asked again while the button shows: a page's 3D may come late.
 */
let spare = null, warming = false;
const eased = new WeakSet(); // the pages' own 3D whose shaders were made ahead too
export async function warm() {
  if (S || warming) return;
  const E = standalone() ? SEE.engine : null, lost = spare?.renderer.getContext().isContextLost();
  if (spare && !lost && (!E || spare.renderer === E.renderer)) return;
  warming = true;
  try {
    if (E) await fit(E.renderer.domElement, E.renderer.getContext());
    if (S) return;
    const L = createLobby(E?.renderer, { bare: Boolean(E), say: tells });
    if (E) globalThis.SendyLoading?.round?.()?.still().catch(() => {}); // (what stands round you till the place itself does)
    await prepare(L, () => Boolean(S)).then(() => (L.madeReady = true), () => {});
    if (S) return void (S.lobby !== L && L.dispose());
    spare?.dispose();
    L.chip = chipOf(L.renderer.getContext());
    spare = L;
    // (and then the place itself, while you're still on the page: Enter VR and you're there)
    if (E && !eased.has(E)) eased.add(E), prepare(E, () => Boolean(S), { easy: true }).catch(() => {});
  } catch (e) {
    console.warn("VR's room isn't ready ahead", e);
  } finally {
    warming = false;
  }
}
const tells = (what) => S?.report.at(what); // (when its film was there, and when it moved)
/** The film round you in the room: of the place you're on your way to, or this page's own while it loads or is made ready. Null: nothing to wait for, so its deck. */
function filmNow() {
  const L = globalThis.SendyLoading;
  return S?.way?.film ?? (L?.isOpen || SEE.engine ? (L?.round?.() ?? null) : null);
}
/** The room to stand in now: the one made ahead, else one made on the spot. */
function room() {
  const s = S, dead = (L) => !L || L.renderer.getContext().isContextLost?.();
  if (!dead(s.lobby)) return s.lobby;
  const L = dead(spare) ? createLobby(isFit(SEE.engine?.renderer) ? SEE.engine.renderer : null, { bare: Boolean(filmNow()), say: tells }) : spare;
  spare = null;
  return (s.lobby = L);
}

// (a space with no floor in it starts at your eyes: brought down to where a floor would be)
const SPACES = ["local-floor", "local", "viewer"], TALL = 1.6;
async function space(session, from = 0, to = SPACES.length) {
  for (let i = from; i < to; i++) {
    try {
      const r = await session.requestReferenceSpace(SPACES[i]);
      return { i, r: i && r.getOffsetReferenceSpace && globalThis.XRRigidTransform ? r.getOffsetReferenceSpace(new globalThis.XRRigidTransform({ x: 0, y: -TALL, z: 0 })) : r };
    } catch {}
  }
  throw new Error("the headset gives no space to stand in");
}
function stand(s, { i, r }) {
  (s.ref = r), (s.space = i), (s.blind = s.sure = 0), (s.settled = false);
  r.addEventListener?.("reset", () => S === s && middle()); // (the headset's own Recenter)
}

/**
 * Nothing before the headset has a picture may wait, or can go wrong and leave it dark: it's given its surface in this very
 * call, its first frame is a plain color if nothing else is ready, and whatever breaks after that, a picture still comes.
 */
export async function begin(session, how) {
  try {
    await setUp(session, how);
  } catch (e) {
    // (over before it began: nobody says so then, and the page would go on as if in VR)
    if (S?.session === session) S.report.oops("begin", e), stop();
    throw e;
  }
}
async function setUp(session, { ended = () => {}, carried = false } = {}) {
  S = {
    session,
    ended,
    drawer: createDrawer(session, (e) => S?.report.oops("lean", e), { carried, sharp, mark: tells }),
    best: null, // the best picture the place you're in can be given (steer()), and those of the places you've been in
    steered: new WeakMap(),
    report: createReport(),
    ref: null, // the space your head and hands are told in; none yet, or your head not found: a plain color
    space: 0,
    blind: 0, // s without your head in it
    sure: 0, // s with it: how long it has told where your head is
    close: 1, // s to go of drawing what's right at your eyes (closeBy())
    onto: null, // the place the headset shows from its next frame on: it's on another 3D, with a surface of its own (picture())
    way: null, // you're on your way to another page: { film, till } (leads())
    lobby: null,
    n: 0,
    drawn: 0,
    age: 0,
    last: 0,
    undo: [],
    idle: createIdle({ from: carried ? usedLast() : Date.now() }),
    asks: createAsks({ yes: () => S?.idle.here() }),
    off: false, // (the headset's off your head: worn())
    why: "", // (VR is over by itself: idle.js)
  };
  const s = S;
  session.addEventListener("end", () => S === s && (s.report.at("ended"), stop())); // (first of all: whatever goes wrong from here on, the page gets its own things back)
  let L = room();
  for (let turn = 0, why = ""; ; turn++) {
    try {
      s.drawer.use(L);
      break;
    } catch (e) {
      why += `${turn ? ", then " : ""}${e?.name ?? ""} ${e?.message ?? e}`;
      if (turn > 1) throw new Error(why);
    }
    // (a context that wasn't asked for with a headset in mind; and should that not do, the plainest there is, on a small 3D of its own)
    if (turn) s.drawer.plainly(), (s.lobby = L = createLobby());
    await fit(L.renderer.domElement, L.renderer.getContext()).catch((e) => (why += `, ${e?.message ?? e}`));
    if (S !== s) return;
  }
  s.report.surface("", L.chip, s.drawer.layer); // (known before the first note goes: it may be the only one)
  if (carried) s.report.at("carried"); // (over from the page before)
  s.report.at("surface");
  Object.assign(s, {
    view: createView(),
    screen: createScreen({ feel, begins: () => S?.quiet?.wake() }),
    quiet: createQuiet({ quiet: () => frames.quiet }),
    hands: createHands(),
    visor: createVisor(),
    floats: createFloats({ rename: (el) => S?.screen.rename(el) }),
    arms: createArms(),
    body: createBody(),
    feel: createFeel((side, k, ms) => pulse(S?.[side], k, ms), soft),
    did: null, // (the hand that pressed or gripped last: what comes of it is felt there)
    squeeze: createSqueeze(),
    motion: { left: createMotion("left"), right: createMotion("right"), head: createMotion("head") },
    byGun: false, gripped: 0, steadied: false, steady: new THREE.Quaternion(), // (gripped(): your gun in both hands)
    taps: [createTap(), createTap()], // (golf's grips: the main hand's, the other's)
    turn: createTurn(),
    tip: createTurn({ rate: 2 }),
    pad: emptyPad(),
    left: hand("left"),
    right: hand("right"),
    head: { p: new THREE.Vector3(0, TALL, 0), q: new THREE.Quaternion(), yaw: 0, pitch: 0 },
    cam: new THREE.PerspectiveCamera(90, 1.6, 0.1, 4000),
    layout: "", // (none yet: the first frame's is new, whichever it is)
    mode: null,
    yHeld: 0,
    yTap: 0,
    wait: 0, // since when the page's own 3D is being made ready for the headset (ms; 0: it isn't)
    wear: { key: "" },
    plays: 0, paints: 0, // (ms the last picture took of the page: the game's own frame, and drawing it)
    paged: -1e9, // (when the page last had its frame)
    play: "foot",
    rows: { key: "", list: [] },
    taught: "",
    howT: 0, moved: 0,
    bWas: false,
    bMenu: false, // (this press of B began in a menu)
    bCard: false, // (or on the Actions card)
    knows: knows(), // (you've opened what's on your wrist before)
    told: false,
    touched: 0, // (s a fingertip has been on the ☰; -1: it has pressed it, and is still there)
    look: 0, // (s left in which an arm's swing goes where you look)
    keyWas: {}, // (the buttons that are keys of their own, as they were)
    anyWas: 0,
  });
  S.acts = createActs({ leave, recenter: middle, turnAround: () => S && (S.view.about(), S.visor.blink(1)) });
  // (what its own buttons open takes its place)
  const put = (fn) => () => S && (S.screen.holo.toggle(false), fn());
  S.screen.holo.does = { menu: put(() => S.acts.menu()), actions: put(() => S.acts.toggle(S.mode, S.play, naming())), recenter: middle, close: put(() => {}) };
  S.view.rig.add(S.screen.root, S.hands.root, S.visor.mesh);
  S.drawer.wears([S.view.rig, S.hands.mark, S.floats.root]);
  // (a gun and a blow are your main hand's, whichever pressed last)
  SEE.feel = (name, o, page) => S?.feel.heard(name, o, /^(gun|fight):/.test(name) ? SEE.by ?? VP.hand : S.did ?? VP.hand, undefined, page ? PAGE : SOUND);
  SEE.hum = (name, k, main) => S && S.layout !== "menu" && S.feel.hum(name, k, main === true ? VP.hand : main || null); // (an engine that idles behind a menu isn't in your hands)
  S.pad.vibrationActuator = { type: "dual-rumble", playEffect: (_, o = {}) => (rumble(o), Promise.resolve("complete")), reset: () => Promise.resolve("complete") };
  S.screen.keys.system = Boolean(session.isSystemKeyboardSupported);
  take();
  session.addEventListener("selectstart", (e) => press(e, true));
  session.addEventListener("selectend", (e) => press(e, false));
  // (72 pictures a second leaves a headset's own chip room; it's asked for more where there's time for them: govern.js. A
  // computer's headset sets its own)
  const rate = () => S?.session === session && Object.assign(headset, { on: true, hz: session.frameRate || 0 }); // (what's held: meta/perf.js, govern())
  rate();
  session.addEventListener("frameratechange", rate);
  session.addEventListener("visibilitychange", () => {
    s.last = 0; // (off your head, or behind the headset's own menu: that time is no standstill)
    if (S === s && !empty(s)) worn(s, session.visibilityState !== "hidden" || !s.drawn);
  });
  if (session.supportedFrameRates?.includes?.(72) && standalone()) session.updateTargetFrameRate(72).then(rate, () => {});
  SEE.on = true;
  SEE.rest = rest;
  SEE.room = true; // (you begin there: what's being built rests for the headset's very first picture too)
  SEE.cam = S.cam;
  SEE.words = HANDS.words = words;
  S.screen.words = words;
  S.screen.phrase = (text) => phrase(text, words);
  S.styles.update();
  document.documentElement.classList.add("in-vr");
  frames.start();
  S.screen.start();
  ask(S);
  watch(S);
  dispatchEvent(new Event("vr:on"));
  document.dispatchEvent(new Event("visibilitychange")); // (a browser may have called the page hidden as it took the headset: what stopped at that word goes on)
  const at = await space(session);
  if (S === s) stand(s, at);
}

/** Is anybody there? (idle.js) Asked every second, and before anything else as the headset wakes. True: VR is over. */
function empty(s) {
  if (s.why) return true;
  const asked = s.idle.asking, why = s.idle.check(s.off);
  if (why === "ask") {
    s.asks.show(s.idle.left, !s.left?.src && !s.right?.src);
    if (!asked) s.report.at("asked"), SFX.play("toast"), s.feel?.play("news", "left"), s.feel?.play("news", "right");
    return false;
  }
  s.asks.close();
  if (!why) return false;
  s.report.at(why);
  leave(why);
  return true;
}
/** Off your head, the page rests as it does behind another tab (its games, its music, what it asks the site); on again, all of it goes on. */
function worn(s, on) {
  if (s.off === !on) return;
  s.off = !on;
  document.dispatchEvent(new Event("visibilitychange"));
}
/** When somebody last did something, on the page before this one too. */
const USED = "send.vr.used";
const usedLast = () => {
  try {
    return Number(sessionStorage.getItem(USED)) || Date.now();
  } catch {
    return Date.now();
  }
};

/** How often the waiting room is drawn while a place goes up, ms: every other beat of a Quest's 72. (Its film has 30 pictures a second, and the headset itself keeps it still as your head turns; the rest of the time is the place's.) */
const EVERY = 28;
/** The next of those, by one drawn now: till then what's being built goes on (engine/breath.js). */
const due = (now, beat = 1000 / (headset.hz || 72)) => now + Math.max(1, Math.round(EVERY / beat)) * beat - 2;
/** SEE.rest: one after another, however many ask at once, and only while you stand in the waiting room. */
let resting = Promise.resolve();
const rest = () => (resting = resting.then(() => (SEE.room && S?.session.visibilityState !== "hidden" ? breather() : null)));

/**
 * The best picture of a place this headset can give (govern.js): begun as it held there the last time, or a little under
 * all there is; from then on by how its pictures come. What's in it is the engine's to wear, how sharp it is the drawer's.
 * A quality picked in the Settings is left as it is.
 */
const LEVELS = 3, WEEK = 7 * 864e5; // (how much is built at all, of 3: meta/engine.js; a headset's own chip is given one less at first)
function steer(E) {
  const s = S;
  if (s.best?.E === E) return;
  bare(s);
  if ((s.best = s.steered.get(E) ?? null)) s.best.g.pause();
  else {
    const alone = standalone(), chip = chipOf(E.renderer.getContext()), all = s.session.supportedFrameRates;
    const place = placeOf(E), had = held.get(chip, place);
    const rates = alone && s.session.updateTargetFrameRate && all?.includes?.(72) ? [72, 90, 120].filter((r) => all.includes(r)) : [];
    const g = createGovernor({ most: () => s.drawer.most, rates, from: had ?? { less: alone ? 1 : 0 } });
    s.steered.set(E, (s.best = { E, chip, place, g, level: had?.level ?? (alone ? LEVELS - 1 : LEVELS), top: had?.top ?? null, was: s.head.q.clone(), at: 0, over: 0 }));
  }
  put(s.best), pace(s);
}
const put = ({ E, g, level }) => E.wear?.({ ...FULL[g.less], tier: level });
const pace = (s) => s.best.g.rate && s.session.updateTargetFrameRate(s.best.g.rate).catch(() => {});
/** The place you've left has its own quality back. */
function bare(s) {
  const B = s.best;
  s.best = null;
  try {
    B?.E.wear?.(null);
  } catch (e) {
    s.report.oops("bare", e); // (a place that's over: nothing's left there to change)
  }
}
/** How sharp the headset's picture is to be: × the usual. */
function sharp() {
  const B = S?.best;
  return B && S.drawer.engine === B.E && !B.E.pinned ? B.g.sharp : 1;
}
/** How many of the pictures asked for came, the way they're drawn now: kept from the first half a minute there on. */
function tally(s, B, ms, budget) {
  const way = s.drawer.two ? "two" : "one";
  if (B.way !== way || ms > 400) (B.way = way), (B.took = B.due = 0), (B.pics = -200); // (a place fills in at first: that says nothing)
  if (++B.pics <= 0) return;
  (B.took += ms), (B.due += budget);
  if (B.took > 25000 && B.pics % 600 === 0) ways.note(B.chip, B.place, way, { full: B.due / B.took, sharp: B.g.sharp, less: B.g.less }, Date.now());
  if (B.took > 120000) (B.took /= 2), (B.due /= 2); // (what it's like by now counts more than how it began)
}
/** ms there are for a picture: as many a second as the headset shows. */
const budgetOf = (E) => 1000 / (headset.hz || 1000 / Math.max(4, E.pacer?.rate.period ?? 1000 / 72));
/** A picture of a place came, `ms` after the last, `own` of them the page's: the next may be another. chip: whether the chip was still at the last one then (null: nobody asked). */
function govern(E, ms, own, chip) {
  const s = S, B = s.best;
  if (B?.E !== E || E.pinned) return;
  const { g } = B, calm = B.was.angleTo(s.head.q) < (0.6 * ms) / 1000, budget = budgetOf(E), { less, rate } = g;
  B.was.copy(s.head.q);
  tally(s, B, ms, budget);
  if (g.frame(ms, own, budget, calm, chip)) {
    s.report.step(g.sharp, g.less, g.seen.avg, g.seen.own);
    if (g.less !== less) put(B);
    if (g.rate !== rate) pace(s);
  }
  // (kept once it has held a while. How much is built at all is another for the next visit only: here it would stand still for it)
  B.over = g.less === FULL.length - 1 && g.seen.late > 0.2 ? B.over + ms / 1000 : 0;
  if (s.age - B.at < 5 || !(g.steady > 12 || B.over > 20)) return;
  B.at = s.age;
  let { level, top } = B, { sharp: k, less: n } = g.state;
  if (B.over > 20 && level > 1) level--, (top = { level, t: Date.now() }), (n = 2);
  else if (g.steady > 40 && !n && g.sharp >= 1 && g.seen.own < budget * 0.5 && level < LEVELS && !(top && level >= top.level && Date.now() - top.t < WEEK)) level++, (n = 1);
  held.set(B.chip, B.place, { sharp: k, less: n, level, top });
}

/**
 * What the headset draws now: the page's own 3D, or a place to stand while there's none, or while there's one that isn't
 * ready for the headset yet (its shaders: draw.js). One that's ready in a moment is waited for where you are. And one on
 * another 3D has a surface of its own, which the headset shows from its next frame on: this frame still draws where you
 * were (S.onto). A headset may show a frame with nothing drawn in it as black, so there's never one.
 */
const SOON = 300; // ms
function picture() {
  const s = S, D = s.drawer, up = Boolean(SEE.engine) && SEE.rising === SEE.engine, E = up || away() ? null : SEE.engine;
  if (up) D.anew(SEE.engine); // (half a place is never shown)
  if (E) steer(E);
  let now = E && D.prepared(E, dark) ? E : null;
  SEE.room = !now;
  if (now) s.wait = 0;
  else {
    if (E && !s.wait) s.wait = performance.now();
    if (E && D.ready() && D.engine !== s.lobby && performance.now() - s.wait < SOON) return D.engine;
    now = room();
    D.prepared(now, (e) => s.report.oops("room", e)); // (its own shaders: till they're in, a plain color)
  }
  if (now === D.engine && D.shows(now)) return now;
  if (D.ready() && !D.shows(now)) return (s.onto = now), D.engine;
  return change(now) ? now : null;
}
/** On your way to another page: its film is round you from the moment it's there, and the page before you is gone. Nothing came of it: back where you were. */
function away() {
  const s = S, w = s.way;
  if (!w) return false;
  if (performance.now() > w.till) return (s.way = null), false;
  const L = room();
  L.film.show(w.film), L.film.update(0, V.set(0, 1.6, 0));
  return s.drawer.prepared(L, (e) => s.report.oops("room", e)) && L.film.up;
}
/** You've picked another page: its film is asked for at once (a page's own steps, a new tab, a download are none). */
const LEAD = 8000; // ms: a page that hasn't come by then won't
function leads(e) {
  const to = e.destination, L = globalThis.SendyLoading;
  if (!S || !L?.round || to.sameDocument || e.hashChange || e.downloadRequest != null) return;
  try {
    const at = new URL(to.url), film = at.origin === location.origin ? L.round(at.pathname.split("/")[1].toLowerCase()) : null;
    if (film) film.still().catch(() => {}), (S.way = { film, till: performance.now() + LEAD });
  } catch {}
}
/** The headset's picture is of there from now on. */
function change(now) {
  const s = S;
  try {
    s.drawer.use(now);
  } catch (e) {
    s.report.oops("use", e);
    if (now === s.lobby || isFit(now.renderer)) dark(e);
    return false;
  }
  s.report.at(now === s.lobby ? "room" : "world");
  if (now !== s.lobby) s.lobby?.film.show(null); // (its decoder and its picture go at once: the place needs the room)
  if (now !== s.lobby && s.lobby?.own) {
    // (out of the waiting room for good: its own small 3D goes once the headset has let go of it)
    const old = s.lobby;
    s.lobby = null;
    setTimeout(() => old.dispose(), 1000);
  }
  return true;
}
/** No picture for the headset: out of it, and the page says so. */
function dark(e) {
  if (!S || S.lost) return;
  S.lost = true;
  console.error("VR can't draw this", e);
  S.report.oops("dark", e);
  leave();
  toast("Your headset got no picture, so we left VR. Press Enter VR to try again", { ms: 9000 });
}
/**
 * Nobody is left in the dark: two seconds with nothing drawn and it's tried again the plainest way, and at six VR ends by
 * itself, as it starts and whenever frames come and stay empty. And nobody is left with a picture that stands still:
 * whenever no frame has come for two seconds, all visit long, the headset is asked for one again, and at STUCK it has let
 * go of VR without a word (as one does that slept with it on): VR ends, or there'd be no way out of it.
 */
const DARK = 6;
function watch(s) {
  let bad = 0, still = 0, n = 0, drawn = 0;
  const id = setInterval(() => {
    if (S !== s) return clearInterval(id);
    if (empty(s)) return;
    s.styles.update();
    const came = s.n - n, drew = s.drawn - drawn;
    (n = s.n), (drawn = s.drawn);
    if ((s.session.visibilityState ?? "visible") !== "visible") return void (still = bad = 0); // (off your head, or behind the headset's own menu: no fault)
    if (drew) return void (still = bad = 0);
    if (!came && drawn) {
      if (++still >= STUCK) return s.report.at("stuck"), leave("stuck");
      return void (still % 2 === 0 && (s.report.oops("still", new Error("no frame for 2 s")), ask(s)));
    }
    if (++bad === 2) {
      s.report.at("again");
      try {
        s.drawer.again();
        ask(s);
      } catch (e) {
        s.report.oops("again", e);
      }
    } else if (bad === DARK) dark(new Error(`${n} frames, ${drawn} drawn`));
  }, 1000);
}

/** The page's own things that VR stands in for, each put back at the end. */
function take() {
  const list = [S.pad], own = (o, k, v) => {
    const was = Object.getOwnPropertyDescriptor(o, k);
    Object.defineProperty(o, k, { configurable: true, ...v });
    S.undo.push(() => (was ? Object.defineProperty(o, k, was) : delete o[k]));
  };
  own(navigator, "getGamepads", { value: () => list });
  S.quiet.take(own);
  // (a headset's browser may call the page hidden while its picture is up: the games would pause)
  own(document, "hidden", { get: () => Boolean(S?.off) });
  own(document, "visibilityState", { get: () => (S?.off ? "hidden" : "visible") });
  // (no browser box can open over a headset's picture: a second press within 4 s is the yes)
  let asked = "", at = 0;
  own(window, "confirm", { writable: true, value: (words) => {
    const yes = asked === words && performance.now() - at < 4000;
    (asked = yes ? "" : words), (at = performance.now());
    if (!yes) toast(`${words} Press again to go ahead`, { ms: 4000 });
    return yes;
  } });
  // (a box that takes the cursor by itself would bring the headset's keyboard up over everything, and your controllers do
  // nothing till that's put away: in VR a box is yours to pick, and until then what it's in has the keys)
  const { focus } = HTMLElement.prototype;
  own(HTMLElement.prototype, "focus", { writable: true, value(how) {
    if (!isText(this) || picked(this) || this === document.activeElement) return focus.call(this, how);
    const home = this.parentElement?.closest("[tabindex]");
    if (home && !home.contains(document.activeElement)) focus.call(home, { preventScroll: true });
  } });
  for (const P of [HTMLInputElement.prototype, HTMLTextAreaElement.prototype]) {
    const { select } = P;
    own(P, "select", { writable: true, value() { if (!isText(this) || this === document.activeElement) select.call(this); } }); // (it takes the cursor too)
  }
  // (a headset may call itself a touch screen: in VR nothing on the page is touched. A page VR was carried over to asks that
  // once as it's made, for good, and may be played on the screen later: until it's all there it's told as it would be then)
  const { get } = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, "matches"), touch = get.call(matchMedia("(pointer: coarse)"));
  own(MediaQueryList.prototype, "matches", { get() { return document.readyState === "complete" && !globalThis.SendyLoading?.isOpen && /pointer:\s*coarse/.test(this.media) ? false : get.call(this); } });
  S.styles = createUntouched({ on: touch }); // (and its styles)
  S.undo.push(S.styles.dispose);
  const st = SEE.world?.controls.state;
  if (st?.touch) (st.touch = false), S.undo.push(() => (st.touch = true));
  S.undo.push(onPref(() => S && (middle(), S.arms.reset())));
  globalThis.navigation?.addEventListener("navigate", leads);
  S.undo.push(() => globalThis.navigation?.removeEventListener("navigate", leads));
}
/** You, as you are now, in the middle, and what stands before you with you. */
const middle = () => S && (S.view.recenter(), S.screen.recenter());

/**
 * A trigger pulled or let go, by the headset's own word. A controller may join with its trigger already pulled (picked up
 * by it), before any frame has seen it: it's its own side's from its first word on, or the other hand's trigger stays down.
 */
function press(e, down) {
  if (!S) return;
  const src = e.inputSource, side = src?.handedness === "left" || src?.handedness === "right" ? src.handedness : VP.hand;
  const h = [S.left, S.right].find((k) => k.src === src) ?? S[side];
  if (src) h.src ??= src;
  h.held = down;
}
const pulse = (h, k, ms = 26) => {
  const gp = h?.src?.gamepad, a = gp?.hapticActuators?.[0];
  try {
    if (a?.pulse) a.pulse(Math.min(1, k), ms);
    else gp?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: k, weakMagnitude: k });
  } catch {}
};
/** How much of it you want (Settings: Buzz in your hands). */
const soft = () => ({ on: 1, soft: 0.5 })[VP.buzz] ?? 0;
/** What a hand feels (feel.js). (h: null, the one with the wrist) */
function feel(h, name, k = 1) {
  S?.feel.play(name, (h ?? S[VP.hand === "left" ? "right" : "left"]).side, k);
}
/** A game's own rumble (a gamepad's): a light one in the hand that did it, a heavy one in both. */
function rumble({ duration = 40, strongMagnitude = 0, weakMagnitude = 0 }) {
  if (!S) return;
  const main = VP.hand === "left" ? S.left : S.right, off = main === S.left ? S.right : S.left, s = soft();
  if (s) pulse(main, Math.max(strongMagnitude, weakMagnitude * 0.7) * s, duration);
  if (s && strongMagnitude > 0.6) pulse(off, strongMagnitude * 0.7 * s, duration);
}

const WAS = new THREE.Vector3(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), W = new THREE.Vector3(), EU = new THREE.Euler(0, 0, 0, "YXZ"), GUN = { p: new THREE.Vector3(), q: new THREE.Quaternion(), o: new THREE.Vector3(), d: new THREE.Vector3() };
const facing = (q, out) => (EU.setFromQuaternion(q), (out.yaw = EU.y), (out.pitch = EU.x), out);

const TIP_AT = new THREE.Vector3(BACK[0], BACK[1] - 0.004, BACK[2] - 0.07);
function readHands(frame) {
  if (!S.ref) return void (S.left.on = S.right.on = false); // (no space to be told in yet)
  const seen = { left: null, right: null };
  for (const src of S.session.inputSources) {
    const side = src.handedness === "left" || src.handedness === "right" ? src.handedness : VP.hand;
    if (src.targetRayMode === "tracked-pointer" || !seen[side]) seen[side] = src;
  }
  for (const h of [S.left, S.right]) {
    const src = seen[h.side];
    if (h.src !== src) (h.src = src), (h.held = false), (h.pinch = null);
    raw(src, h.held, h);
    h.squeeze = h.grip; // (as your finger has it: what a game makes of it comes after, but your hands show this)
    const down = h.trigger > 0.5 || h.grip > 0.5 || h.a || h.b;
    if (down && !h.down) S.did = h.side;
    h.down = down;
    const ray = src && frame.getPose(src.targetRaySpace, S.ref), grip = src?.gripSpace ? frame.getPose(src.gripSpace, S.ref) : ray;
    h.on = Boolean(src && (grip ?? ray));
    if (!h.on) continue;
    const g = (grip ?? ray).transform, r = (ray ?? grip).transform;
    h.p.copy(g.position), h.q.copy(g.orientation);
    // (a mitten's is its own round front; a bare hand's, that finger's)
    let tip = null;
    try {
      tip = src.hand?.get?.("index-finger-tip"), (tip = tip && frame.getJointPose?.(tip, S.ref));
    } catch {}
    tip ? h.tip.copy(tip.transform.position) : h.tip.copy(TIP_AT).applyQuaternion(h.q).add(h.p);
    h.aim.o.copy(r.position), h.aim.q.copy(r.orientation), h.aim.d.set(0, 0, -1).applyQuaternion(h.aim.q);
  }
}

/** What the controllers do in the game now: the page's own layout, or what you're doing in the world. */
function playing() {
  const w = SEE.world;
  if (w && SEE.engine === w.api.engine) return MODE_LAYOUT[S.mode] ?? "foot";
  if (!SEE.engine) return PAGE_LAYOUT[page()] ?? "menu";
  const name = PAGE_LAYOUT[page()] ?? "foot";
  return name === "golf" && VP.arms === "on" && SEE.page?.swipe?.() ? "swing" : name;
}

const page = () => location.pathname.split("/")[1];
/** Which names your buttons go by: your main hand's, or none at all (bare hands). */
const naming = () => ((VP.hand === "left" ? S.left : S.right).hand ? "bare" : VP.hand);
/** A key's name on a hint → your controllers' button for it now (words.js). */
function words(label) {
  if (!S) return null;
  const key = `${S.mode}|${S.play}`;
  if (S.rows.key !== key) S.rows = { key, list: rowsOf(S.mode, page()) };
  const hand = naming(), way = keyWay(label, S.rows.list, layoutOf(S.play, VP) ?? LAYOUTS.foot, { hand, mode: S.mode ?? page() });
  return way ?? (hand === "bare" ? "☰" : null); // (with no button at all, what's on your wrist has it)
}
// (said only while your arms are on)
const ARMS_TIP = { bat: "Swing your arm and you swing.", fight: "Swing your arm to strike.", land: "Swing your arm to strike.", realm: "Swing your arm to strike.", climb: "Hold a grip, pull, and reach on with the other hand." };
const TIP = { guns: "Your hand is the gun. The other one steadies it, or pulls its magazine out for a new one off your belt.", arena: "Your hand is the gun. The other one steadies it, or pulls its magazine out for a new one off your belt.", build: "Blocks go where you point, buildings in front of you.", ...Object.fromEntries(["drive", "car"].map((k) => [k, "To lean into the turns too: ☰, Actions, VR view, Ride with your body."])) };
/** The first time you do something new in the world in VR: its controls, once (a game's own page has its own card). */
function teach(name) {
  if (S.age < 2 || S.taught === name || S.screen.menu || !SEE.world || onPage(HOW)) return;
  S.taught = name;
  firstTime(`world.${name}`, { named: true, title: naming() === "bare" ? "🥽 Your hands" : "🥽 Your controllers", rows: [...sayRows(layoutOf(name, VP), naming()).slice(0, 9), [opens(name, naming()), "Your screen: the map, the score, the Menu"]], note: `${TIP[name] ?? (VP.arms === "on" && !(SEE.arms && LAYOUTS[name]?.byHand) ? ARMS_TIP[name] ?? "" : "")} Look at your other wrist and touch the ☰ there.`.trim() });
}

/** Any key at all puts a how-to card away. */
const hush = () => dispatchEvent(new KeyboardEvent("keydown", { code: "Unidentified", key: "Unidentified" }));

/** Bare hands have no stick: the other hand pinched and drawn is one (12 cm is all the way). */
function pinchStick(h) {
  if (!h.on || !h.hand || h.ui) return void (h.pinch = null);
  if (!(h.trigger > 0.5)) return void (h.pinch = null);
  h.pinch ??= h.p.clone();
  V.copy(h.p).sub(h.pinch).applyAxisAngle(UP, -S.head.yaw);
  (h.x = Math.max(-1, Math.min(1, V.x / 0.12))), (h.y = Math.max(-1, Math.min(1, V.z / 0.12))), (h.trigger = 0);
}
const UP = new THREE.Vector3(0, 1, 0);

const AHEAD = { x: 0, z: -1 };
/** Your hands as the arms' gestures read them: from the middle of the room, its ahead at -z. */
function inBody(h) {
  const b = S.view.base;
  V.copy(h.p).sub(W.set(b.x, 0, b.z)).applyAxisAngle(UP, -b.yaw);
  return { on: h.on, p: [V.x, V.y, V.z], trigger: h.trigger, grip: h.grip, ui: h.ui };
}

/**
 * The ☰ on the other hand's wrist: looked at and touched with a fingertip; or pointed at (main.worn), or at hand, and
 * pressed. A trigger held in the game goes by it, and so does a hand that squeezes something. aiming: a gun held with both
 * hands points right over that wrist, so then only a touch counts (and with one thing in both hands: SEE.page.twoHands).
 * → { at: where it is, or null,
 * glance: you're looking at it, press }.
 */
function wrist(dt, main, off, aiming) {
  const s = S, b = s.hands.wrist(off.side, off.on), was = s.wristWas, now = (s.wristWas = pressed(main.trigger, was) || main.a);
  main.worn = off.worn = false;
  if (!b) return (s.touched = 0), { at: null, glance: false, press: false };
  const eye = s.head.p, look = V.set(0, 0, -1).applyQuaternion(s.head.q).dot(W.copy(b).sub(eye).normalize()), face = s.hands.facing(off.side, eye), both = Boolean(SEE.arms && SEE.page?.twoHands?.()), out = { at: b, glance: !both && face > 0.45 && look > 0.85 && b.distanceTo(eye) < 0.85, press: false };
  if (!main.on) return out;
  // (a bare hand's place is its palm: its fingertips count too)
  const far = main.tip.distanceTo(b), near = b.distanceTo(main.p) < REACH || (main.hand && b.distanceTo(main.aim.o) < REACH * 1.4), to = V.copy(b).sub(main.aim.o), along = to.dot(main.aim.d), miss = to.addScaledVector(main.aim.d, -along).length();
  // (hung: that hand has a hold of something. A hand on its way past it presses nothing, only one that stays there)
  const hung = Boolean(off.fix?.on), climbs = hung || Boolean(main.fix?.on);
  // (the hologram stands right over it: a hand that points at that means that)
  const over = !both && ((near && !climbs) || ((!(aiming || climbs) || main.hand) && along > 0.05 && along < 1.2 && miss < 0.035 && !s.screen.holo.face.hit(main))), on = over && !(main.game && was);
  // a touch: once each, and never by a hand that's squeezing something
  const free = !main.game && Math.max(main.trigger, main.grip, main.hand || hung ? 0 : off.trigger) < 0.4;
  if (far > AWAY || s.gripped > 1) s.touched = 0; // (nor by the gun that wrist's own hand has hold of; and right at it, only a touch that stays)
  else if (s.touched >= 0) (s.touched = free && far < TOUCH && face > 0.3 && look > 0.8 ? s.touched + (s.gripped ? dt / 4 : dt) : 0), s.touched > (hung ? 4 * STAY : STAY) && ((s.touched = -1), (out.press = true));
  const lit = on || far < TOUCH * 1.6;
  if (lit && !s.wristLit && look > 0.8 && !main.game) feel(main, "over"); // (you're about to touch it: not a hand going past in the game)
  s.wristLit = lit;
  s.hands.lit(lit, s.knows ? 0 : Math.max(0, Math.sin(s.age * 4)));
  if (on) (main.worn = true), (main.reach = Math.max(0.05, along)), (out.press ||= now && !was);
  return out;
}
/** The ☰ pressed: in play it's the hologram, open or away; on a menu, or where there's nothing to play, the Actions card. */
function summon(h) {
  const s = S, card = s.acts.isOpen || s.screen.menu || s.play === "menu";
  const open = card ? (s.acts.toggle(s.mode, s.play, naming()), s.acts.isOpen) : s.screen.holo.toggle();
  feel(h, open ? "open" : "close");
  if (open && !card && !s.knows) (s.knows = true), knows(true);
}
/** Whether you've ever opened it: till then its ☰ asks for it, and you're told once a visit. */
const KNOWS = "send.vr.wrist";
function knows(on) {
  try {
    if (on) localStorage.setItem(KNOWS, "1");
    return Boolean(localStorage.getItem(KNOWS));
  } catch {
    return true;
  }
}

/**
 * The headset's next frame, asked for once, however often this is called: one picture a frame. (A headset may hand over the
 * very same frame object every time, and round its times: neither tells two frames apart.)
 */
const ask = (s) => (s.session.cancelAnimationFrame?.(s.next), (s.next = s.session.requestAnimationFrame(tick)));
/** One frame of the headset's: whatever goes wrong in it, it ends with a picture. */
function tick(t, frame) {
  const s = S;
  if (!s || empty(s)) return; // (nothing's drawn, or caught up on, after a sleep)
  if (s.off) worn(s, true); // (it asks for a picture, so somebody's looking, whatever it says)
  ask(s);
  const gap = Math.max(0, s.last ? (t - s.last) / 1000 : 1 / 72) || 0, dt = Math.min(0.05, gap);
  s.last = t;
  s.gap = Math.min(0.25, gap); // (a blink is over in the time it takes, however few pictures that is)
  s.age += dt;
  if (!s.n++) s.report.at("frame");
  s.report.came();
  const began = performance.now(), away = s.done ? began - s.done : 0, chip = s.drawer.clock.next();
  SEE.till = due(began);
  woken();
  let pose = null, E = null;
  try {
    pose = s.ref && frame.getViewerPose(s.ref);
  } catch (e) {
    s.report.oops("pose", e);
  }
  s.found = Boolean(pose);
  if (pose) {
    const at = pose.transform;
    s.head.p.copy(at.position), s.head.q.copy(at.orientation), facing(s.head.q, s.head);
    s.sure += dt;
  } else if (s.ref && !s.sure && !s.space && (s.blind += dt) > 1.5 && s.session.visibilityState === "visible") {
    // (it has never said where your head is from the floor: from a space that asks less of the room, then. One that knew it
    // and lost you, in the dark say, finds you again by itself; and never from your eyes, or the world would hang on them)
    (s.blind = -1e9), s.report.at("space 1");
    space(s.session, 1, 2).then((at) => S === s && !s.sure && stand(s, at), (e) => s.report.oops("space", e));
  }
  s.ran = false;
  try {
    E = act(t, dt, frame);
  } catch (e) {
    s.report.oops("act", e);
    // (the game goes on, and so does its picture)
    if (S === s && !s.ran) frames.run(t);
    try {
      if (S === s) E = placed(dt, s.head, VP.view === "eyes");
    } catch {
      if (S === s) E = s.drawer.engine;
    }
  }
  if (S !== s) return;
  s.feel.update();
  if ((E ??= s.drawer.engine) && s.drawer.ready()) {
    try {
      // (your head lost for a moment: the picture as it last was, never a flash of plain color)
      const from = pose ?? s.drawer.last;
      if (from && s.drawer.prepared(E, dark)) {
        unseen(s.view.hides);
        const at = performance.now();
        try {
          s.drawer.draw(from, s.view.rig, s.screen.menu || s.screen.reads, closeBy(dt));
        } finally {
          for (const o of HID) o.layers.mask = o._was;
          s.paints = performance.now() - at;
        }
        if (!s.seen) (s.seen = true), s.report.at("picture");
      } else s.drawer.light();
    } catch (e) {
      s.report.oops("draw", e);
      s.drawer.light();
    }
    if (S !== s) return;
    if (++s.drawn === 3) s.report.surface(s.drawer.health(), chipOf(s.drawer.gl), s.drawer.layer);
    if (s.drawer.two) s.report.at("both"); // (from here on both eyes are drawn in one send)
    s.report.frame(gap, E === s.lobby); // (the time it really took: a game's own step is never more than 0.05 s)
    if (E !== s.lobby) {
      const own = performance.now() - began;
      s.report.cost(own, E, { sharp: s.drawer.sharp, less: s.best?.g.less ?? 0, hz: headset.hz, gpu: s.drawer.clock.ms, away, late: gap * 1000 > 1.5 * budgetOf(E), behind: s.drawer.clock.behind, way: s.drawer.way, plays: s.plays, paints: s.paints }), govern(E, gap * 1000, own, chip);
    }
  }
  s.done = performance.now();
  if (s.onto) change(s.onto), (s.onto = null);
}

const SETTLE = 0.7, calm = () => {}; // s
/** The waiting room's round you and a place goes up behind it, or is being made ready for the headset. */
const goesUp = () => SEE.room && Boolean(SEE.engine || globalThis.SendyLoading?.isOpen), SELDOM = 150; // ms
/** All of a frame but its picture. Answers what's to be drawn (null: the last picture stands). */
function act(t, dt, frame) {
  const { view, head } = S;
  // (the headset is still settling on your head as VR starts: ahead is where you look once it has. The place stands still
  // meanwhile, put right only when your head really was elsewhere, and never through the dark: nobody starts in black)
  if (S.sure < SETTLE) view.strays(head) && view.recenter();
  else if (!S.settled) (S.settled = true), view.strays(head, 0.5) && view.recenter();
  readHands(frame);
  S.idle.frame(S.found ? head : null, S.left, S.right);
  const main = VP.hand === "left" ? S.left : S.right, off = main === S.left ? S.right : S.left;
  S.mode = SEE.world ? modeOf(SEE.world) : null;
  S.play = playing();
  const name = S.screen.menu || S.acts.isOpen ? "menu" : S.play, L = layoutOf(name, VP), aiming = Boolean(L.aims), eyes = VP.view === "eyes";
  SEE.arms = eyes && VP.arms === "on";
  S.fights = Boolean(SEE.arms && SEE.world && SEE.fight && L.arms === "swing" && view.kind === "you");
  const arms = S.fights || (SEE.arms && SEE.page?.hands && !SEE.world) ? null : VP.arms === "on" ? L.arms : null; // (a sport or a fight by hand reads them itself: byHand)
  if (name !== S.layout) {
    S.layout = name;
    S.arms.reset(), S.body.reset();
    const root = document.documentElement.classList;
    root.toggle("vr-menu", name === "menu"), root.toggle("vr-busy", name !== "menu" && name !== "foot");
  }
  if (name !== "menu") teach(name);
  // what you point at: the page in front of you, the wrist's button
  S.screen.canvas = SEE.engine?.canvas ?? null;
  const at = wrist(dt, main, off, aiming);
  S.screen.update(dt, head, { main, off, side: main.side === "left" ? -1 : 1, wrist: at.at, glance: at.glance, page: S.acts.isOpen || SEE.room || S.play === "menu", rare: goesUp(), slow: aiming || L.arms === "swing", ms: S.age < 2 ? 5 : 2.2 });
  if (main.worn) main.a = false; // (it's the ☰'s press, no jump)
  if (at.press) summon(main);
  if (!S.knows && !S.told && name !== "menu" && S.age > 6 && !onPage(HOW)) (S.told = true), toast("Your map, score and Menu are on your other wrist: touch the ☰ there", { ms: 7000 });
  // the pad: your thumbs and fingers, your arms, your lean
  pinchStick(off);
  const add = S.arms.update(dt, [inBody(main), inBody(off)], arms, { hit: L.hit, line: SEE.page?.line ?? 0, charge: SEE.page?.charge?.() ?? 0 });
  if (add.hit != null && !S.hitWas) feel(main, "swing", 0.6 + 0.8 * add.power);
  // (an arm that swings still points up and back as it's noticed: the blow goes where you look, not where the hand does)
  S.look = add.hit != null && !S.hitWas && L.arms === "swing" ? 0.3 : Math.max(0, S.look - dt);
  S.hitWas = add.hit != null;
  const as = [main.trigger, main.grip, off.grip]; // (as your hands have them: they're drawn so)
  if (arms === "swing") {
    const q = S.squeeze(dt, main.trigger > 0.5 && !main.ui, add.hit != null);
    if (q.spent) main.trigger = 0;
    add.hit = q.hit ? L.hit : null;
  }
  // (golf: a hand that closes round the club never changes it, a squeeze let go does)
  if (name === "swing" || name === "golf") (main.grip = S.taps[0](dt, as[1], main.trigger)), (off.grip = S.taps[1](dt, as[2], Math.max(main.trigger, off.trigger)));
  // (a board's game reads your body itself, and does with it what that board does; on wheels a lean is the stick's)
  const rides = eyes && VP.arms === "on" && L.lean && (VP.lean === "all" || (VP.lean !== "off" && L.byBody));
  const body = S.body.update(dt, head, [main, off], rides ? view.ahead(AHEAD) : null);
  SEE.body = rides && L.byBody ? body : null;
  if (rides && !L.byBody) add.x = Math.max(-1, Math.min(1, add.x + body.steer));
  // (one controller alone has no wrist to touch: its own top button, held, is the ☰)
  // (and the B that closed a menu is no B in the game: not before it's let go and pressed again. A portal's card is no menu,
  // the game goes on behind it, and B closes it all the same)
  const b = main.b, shuts = name === "menu" || Boolean(SEE.world?.api.portalCard?.isOpen);
  S.bMenu = b && (S.bMenu || shuts), S.bCard = b && (S.bCard || S.acts.isOpen);
  if (S.bMenu && name !== "menu") main.b = false;
  const lone = main.on && !main.hand && !off.on, top = lone ? main : off, y = top.b;
  if (lone && name === "menu") S.yHeld = S.yTap = 0; // (there it's the way back)
  else if (lone || !HELD.has(MODE_LAYOUT[S.mode])) { // (else Y is held there: the grab, the rest)
    // Y held is the ☰; a tap is the game's own Y, given as you let go
    if (y) (S.yHeld += dt), S.yHeld > YHOLD && S.yHeld - dt <= YHOLD && summon(top);
    else if (S.yHeld > 0) (S.yTap = S.yHeld < YHOLD ? 0.09 : 0), (S.yHeld = 0);
    S.yTap = Math.max(0, S.yTap - dt);
    top.b = S.yTap > 0;
  }
  if ((main.menu || off.menu) && !S.menuWas) summon(off.menu ? off : main);
  S.menuWas = main.menu || off.menu;
  // (a gun in both your hands: what the other one does to it is no button)
  const pulled = off.trigger;
  if (gripped(dt, main, off, aiming && name !== "menu")) off.grip = off.trigger = 0;
  padOf(S.pad, L, main, off, add, t);
  // (a layout's button that is a key, not one of the pad's)
  for (const [k, down] of [["A", main.a], ["B", main.b], ["X", off.a]]) {
    if (typeof L[k] === "string" && down && !S.keyWas[k]) pressKey(L[k]);
    S.keyWas[k] = down;
  }
  top.b = y;
  [main.trigger, main.grip, off.grip] = as, (off.trigger = pulled);
  // (out of a menu with B, wherever you point: a card closes as Escape closes it; the launch pad has a back of its own)
  if (shuts && b) {
    if (!SEE.engine && !S.bCard) (S.pad.buttons[1].pressed = true), (S.pad.buttons[1].value = 1);
    else if (!S.bWas) S.acts.isOpen ? S.acts.close() : pressKey("Escape", { to: document.activeElement ?? document.body });
  }
  S.bWas = b;
  // (a how-to card up while the game goes on: any new press puts it away, once you've had a moment to read it)
  // (and so does riding on with your body, or closing a hand, where those play and no button has to)
  const how = firstOf(HOW), any = S.pad.buttons.filter((b) => b.pressed).length + as.filter((k) => k > 0.6).length;
  S.moved = how && SEE.body ? Math.max(0, S.moved + (Math.abs(body.steer) > 0.3 || body.low > 0.5 || body.push > 0.4 ? dt : -dt / 2)) : 0;
  if (S.moved > 0.8 && S.howT > 5) hush();
  S.howT = how ? S.howT + dt : 0;
  if (how && any > S.anyWas && S.howT > (how.matches(".bc-lineup") ? 0.6 : 2.5)) hush();
  else if (how && S.screen.menu && SEE.world && how.matches(".bc-how")) hush(); // (a menu's come up: the card is never over it)
  S.anyWas = any;
  // (the stick walks the way you look; on wheels, snow, a wave or a wall it steers, wherever your head is)
  const d = L.lean || name === "wall" || name === "climb" ? 0 : view.stickTurn(head), ax = S.pad.axes;
  if (d) {
    const c = Math.cos(d), s = Math.sin(d), x = ax[0], v = ax[1];
    (ax[0] = x * c + v * s), (ax[1] = -x * s + v * c);
  }
  // the turn
  if ((L.rs === "turn" || L.turn) && off.on) {
    // (in a menu too, only round there; never while it scrolls a list; golf's swing by stick has the up and down)
    const smooth = VP.turn === "smooth", busy = S.screen.scrolls;
    const flat = busy || name === "menu" || VP.tilt === "off" || (L.rs === "look" && SEE.page?.swipe?.());
    const by = S.turn(busy ? 0 : main.x, main.y, dt, smooth), tip = S.tip(flat ? 0 : VP.tilt === "flip" ? -main.y : main.y, main.x, dt, smooth);
    if (by || tip) S.screen.turned(view.turn(by, tip, head)), smooth || S.visor.blink(0.7); // (what stands before you stays where it is in the world)
  }
  // your aim, for a world's crosshair
  view.rig.updateMatrixWorld(true);
  aimNow(main);
  SEE.gun = aiming && main.on ? GUN : null;
  SEE.held = null;
  WAS.copy(GUN.p);
  hook(eyes);
  // (a race or a run has a view from your eyes of its own: it's asked for it, and given back at the end)
  const own = SEE.page?.eyes, want = eyes && Boolean(own);
  if (own && want !== S.own) own((S.own = want));
  view.before(head, eyes, aiming);
  see();
  // the page's own frame: the game, its HUD, its menus. (A few a second while a place goes up: nobody sees it yet, and a
  // headset's processor had as much to do with them as with what was being built. Some of that waits for one, so never none)
  S.ran = true;
  const from = performance.now();
  if (!goesUp() || from - S.paged >= SELDOM) {
    S.paged = from;
    frames.run(t);
    S.screen.grab(performance.now());
    S.plays = performance.now() - from;
    if (S.quiet.step(performance.now())) S.screen.stir();
  }
  const E = placed(dt, head, eyes);
  aimNow(main);
  SEE.held?.position.add(WAS.subVectors(GUN.p, WAS)); // (you moved in the game's frame: your gun with you)
  see();
  byHand(dt, name, main, off);
  // your hands, the names over people, where you aim
  const show = S.age > 0.5;
  S.hands.place("left", S.left, dt, show), S.hands.place("right", S.right, dt, show);
  const w = SEE.world, world = w && SEE.engine === w.api.engine;
  if (SEE.gun && world && !S.screen.menu) {
    const far = w.api.colliders.ray(GUN.o, GUN.d, 90);
    S.hands.aimAt(V.copy(GUN.o).addScaledVector(GUN.d, Number.isFinite(far) ? Math.min(far, 90) : 40), S.cam.position);
  } else S.hands.aimAt(null);
  wear(world ? w : null, eyes ? name : "", main);
  if ((S.floats.root.visible = !SEE.room)) S.floats.update();
  S.visor.update(S.gap, view.kind === "ride" || view.kind === "you" ? view.rush : view.rush * 0.6, VP.tunnel, 0, SEE.rim);
  if (SEE.rim.hit) S.hands.struck(SEE.rim.hit > 1), (SEE.rim.hit = 0);
  return E;
}

/** The gun you aim, in your own two hands (SEE.grips: royale/handplay.js) → whether the other one is on it. S.gripped: what it answered. */
const HELD_Q = new THREE.Quaternion(), BY = new THREE.Quaternion();
function gripped(dt, main, off, on) {
  const M = S.motion, was = S.byGun;
  S.byGun = Boolean(on && SEE.grips && main.on), (S.gripped = 0), (S.steadied = false);
  if (!S.byGun) return was && (M.left.reset(), M.right.reset(), M.head.reset()), false;
  const rig = S.view.rig, two = [main, off].map((h) => {
    const m = M[h.side].step(dt, h, rig);
    m.buzz = (name, k = 1) => feel(h, name, k);
    return m;
  });
  const at = M.head.step(dt, { on: true, p: S.head.p, q: S.head.q, trigger: 0, grip: 0 }, rig);
  aimNow(main), HELD_Q.copy(GUN.q);
  S.gripped = SEE.grips(dt, two[0], two[1], at, GUN);
  // (how it turned it, in the gun's own frame: the same again wherever you're carried this frame)
  S.steady.copy(HELD_Q.invert().multiply(GUN.q)), (S.steadied = true);
  return S.gripped > 1;
}
/** A sport or a fight by hand (sports/hands.js, combat/hands.js): both of yours and your head, as the picture they're drawn in has them. */
const tipOf = (side) => S.hands.tip(side);
function byHand(dt, name, main, off) {
  const M = S.motion;
  if (name === "menu" || !(SEE.world ? S.fights && SEE.fight : SEE.arms && SEE.eyes && SEE.page?.hands)) {
    drawnAt(main, null, dt), drawnAt(off, null, dt);
    if (S.byGun) return;
    return M.left.reset(), M.right.reset(), M.head.reset();
  }
  const two = [main, off].map((h) => {
    const m = M[h.side].step(dt, h, S.view.rig);
    m.at = null;
    m.buzz = (name, k = 1) => feel(h, name, k);
    return m;
  });
  const at = M.head.step(dt, { on: true, p: S.head.p, q: S.head.q, trigger: 0, grip: 0 }, S.view.rig);
  const by = SEE.world ? SEE.fight(dt, two[0], two[1], at, tipOf) : SEE.page.hands(dt, two[0], two[1], at);
  // (a climb: your arms have moved you, in this very picture)
  if (by) S.view.rig.position.add(by), S.view.rig.updateMatrixWorld(true), see();
  drawnAt(main, two[0].at, dt), drawnAt(off, two[1].at, dt);
}
/** A hand that has a hold of something is drawn there (at: where in the world the middle of its mitten is): over to it in a moment, and back to where yours is. */
const TO = new THREE.Vector3(), MID = new THREE.Vector3(), ROOM = new THREE.Matrix4();
function drawnAt(h, at, dt) {
  if (!at && !h.fix) return;
  const f = (h.fix ??= { on: false, k: 1, from: new THREE.Vector3(), by: new THREE.Vector3() });
  if (f.on !== Boolean(at)) (f.on = !f.on), (f.k = 0), f.from.copy(f.by);
  f.k = Math.min(1, f.k + dt / (at ? 0.08 : 0.1));
  at ? TO.copy(at).applyMatrix4(ROOM.copy(S.view.rig.matrixWorld).invert()).sub(h.p).sub(MID.set(...BACK).applyQuaternion(h.q)) : TO.set(0, 0, 0);
  f.by.lerpVectors(f.from, TO, f.k * f.k * (3 - 2 * f.k));
  if (!at && f.k >= 1) h.fix = null;
}

/** Whether something may be right at your eyes: a gun, your own hands, the rock you climb, what you lean up to. (And a second more.) */
function closeBy(dt) {
  const p = S.head.p, b = S.view.base;
  const now = SEE.held || /^(wall|climb)$/.test(S.play) || Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) > 0.1 || [S.left, S.right].some((h) => h.on && h.p.distanceTo(p) < 0.55);
  S.close = now ? 1 : Math.max(0, S.close - dt);
  return S.close > 0;
}

/** Your own Sendling's pieces out of this picture, all but what a page says you still see of it (your skis). */
const HID = [], KEEPS = /^(skiAnkle|snowboard|skiSkis)$/;
function unseen(root) {
  HID.length = 0;
  const walk = (o) => {
    if (KEEPS.test(o.name) || o === SEE.page?.keep) return;
    if (o.isMesh || o.isPoints || o.isLine || o.isSprite) (o._was = o.layers.mask), (o.layers.mask = 0), HID.push(o);
    for (const c of o.children) walk(c);
  };
  if (root) walk(root);
}

/** The hand that aims, in the world. */
function aimNow(h) {
  const rig = S.view.rig;
  rig.getWorldQuaternion(Q);
  GUN.p.copy(h.p).applyMatrix4(rig.matrixWorld), GUN.q.copy(Q).multiply(h.aim.q);
  GUN.o.copy(h.aim.o).applyMatrix4(rig.matrixWorld), GUN.d.copy(h.aim.d).applyQuaternion(Q);
  if (!S.steadied) return;
  BY.copy(GUN.q).multiply(S.steady).multiply(Q.copy(GUN.q).invert()); // (that turn, in the world's)
  GUN.q.premultiply(BY), GUN.d.applyQuaternion(BY), GUN.o.sub(GUN.p).applyQuaternion(BY).add(GUN.p);
}
/** The camera at your head, for whatever asks what you can see. */
function see() {
  const c = S.cam, rig = S.view.rig, a = innerWidth / Math.max(1, innerHeight);
  c.position.copy(S.head.p).applyMatrix4(rig.matrixWorld), c.quaternion.copy(rig.quaternion).multiply(S.head.q);
  const fov = (2 * Math.atan(Math.max(1, 1.25 / a)) * 180) / Math.PI, far = SEE.engine?.camera.far ?? 4000;
  if (c.aspect !== a || c.fov !== fov || c.far !== far) (c.aspect = a), (c.fov = fov), (c.far = far), c.updateProjectionMatrix();
  c.updateMatrixWorld();
}

/** The world's camera, taken by the hand: its view by your choice, its crosshair where you point. */
function hook(eyes) {
  const w = SEE.world;
  if (!w || w.hooked) return;
  w.hooked = true;
  const { cam } = w, set = cam.setView, aim = cam.aim, { pitch } = cam.state, A = { origin: new THREE.Vector3(), dir: new THREE.Vector3() };
  w.view = eyes ? "first" : "third";
  cam.setView = (m) => set.call(cam, w.view ?? m);
  cam.aim = () => {
    if (!SEE.gun) return aim.call(cam);
    if (S.look > 0) A.origin.copy(S.cam.position), A.dir.set(0, 0, -1).applyQuaternion(S.cam.quaternion);
    else A.origin.copy(SEE.gun.o), A.dir.copy(SEE.gun.d);
    return A;
  };
  S.undo.push(() => ((cam.setView = set), (cam.aim = aim), (cam.state.pitch = pitch), (cam.state.aimedAt = -1e9), (w.hooked = false), (w.view = null)));
}

/** What your Sendling holds, in your own hands (guns are guns3d.js's own: it reads SEE.gun). */
function wear(w, name, main) {
  const mine = !w && SEE.eyes ? SEE.page?.gear?.() : null; // (a racket, a bat, a club)
  const key = mine ? `${main.side}|${mine.key}` : w && /^(fight|land|realm|foot)$/.test(name) ? `${main.side}|${w.avatar.handsN}` : "";
  if (key === S.wear.key) return;
  S.wear.key = key;
  S.hands.hold("left", null), S.hands.hold("right", null);
  if (mine) {
    for (const side of mine.both ? ["left", "right"] : [main.side]) {
      const g = new THREE.Group(), o = mine.make();
      (o.position.y = -0.09), (o.rotation.y = mine.roll ?? 0), (g.rotation.x = -Math.PI / 2);
      S.hands.hold(side, g.add(o));
    }
  } else if (key) {
    const off = main.side === "left" ? "right" : "left", held = w.avatar.heldPieces?.() ?? {};
    if (held.R) S.hands.hold(main.side, held.R);
    if (held.L) S.hands.hold(off, held.L);
  }
}

/** What's to be drawn, and where in it you stand. */
function placed(dt, head, eyes) {
  const E = picture();
  S.screen.root.visible = !(S.way && E === S.lobby); // (the page you're leaving says nothing any more)
  if (E && E === S.lobby) inLobby(dt, head);
  else if (E && E === SEE.engine) S.view.after(dt, head, eyes, S.sure < SETTLE ? calm : S.visor.blink);
  return E; // (else where you were, as it stood)
}
/** In the room: a page with nothing in 3D of its own (the launch pad, a party's lobby), or one that's being made ready. */
function inLobby(dt, head) {
  S.view.stand(head);
  S.lobby.film.show(filmNow());
  // (a loading screen says itself how far it is)
  S.lobby.update(dt, SEE.engine && !S.way && !globalThis.SendyLoading?.isOpen ? S.drawer.far(SEE.engine) : null, V.copy(head.p).applyMatrix4(S.view.rig.matrixWorld));
}

function stop() {
  const s = S;
  if (!s) return;
  S = null;
  SEE.on = SEE.room = headset.on = false;
  SEE.rest = null;
  SEE.till = 0;
  SEE.cam = SEE.gun = SEE.held = SEE.body = SEE.words = HANDS.words = SEE.feel = SEE.hum = null;
  s.feel?.stop();
  SEE.eyes = SEE.arms = false;
  SEE.who = -1;
  document.documentElement.classList.remove("in-vr", "vr-menu", "vr-busy");
  for (const u of s.undo.reverse()) {
    try {
      u();
    } catch (e) {
      console.error(e);
    }
  }
  if (s.own) SEE.page?.eyes?.(false);
  s.acts?.close(), s.asks.close();
  endHow(); // (a card of the controllers' buttons)
  s.quiet?.stop(), s.screen?.stop(), s.floats?.dispose(), s.hands?.dispose(), s.drawer.stop();
  // (the room is kept for the next time, if it still has its 3D)
  if (!spare && s.lobby && !s.lobby.renderer.getContext().isContextLost?.()) spare = s.lobby;
  else s.lobby?.dispose();
  s.report.slept(s.idle.slept), s.report.end();
  bare(s);
  frames.stop();
  SEE.engine?.resize?.(true);
  dispatchEvent(new Event("vr:off"));
  s.ended(document.visibilityState !== "hidden" && !leaving, s.n > 0, s.why ? { why: s.why, slept: s.idle.slept } : null);
}
// (a page that's being left ends its session too: the next one carries on)
let leaving = false;
addEventListener("pagehide", () => {
  leaving = true;
  S?.report.end(); // (nobody says the visit's over when a page goes: how it went is told now)
  try {
    if (S) sessionStorage.setItem(USED, String(S.idle.used));
  } catch {}
});
for (const e of ["visibilitychange", "resume"]) document.addEventListener(e, (ev) => ev.isTrusted && S && empty(S)); // (the page itself wakes: before anything of its own does)
addEventListener("pageshow", () => (leaving = false));
