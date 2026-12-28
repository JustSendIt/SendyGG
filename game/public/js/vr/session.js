// Being in VR: the headset's clock runs the page (frames.js), your controllers are the gamepad every game reads (map.js,
// arms.js), your head and hands stand in the game's own world (view.js, hands.js), the page's HUD and menus hang in front
// of you (screen.js), and the scene is drawn for both eyes (draw.js). One frame, in order: where your head and hands are,
// what you point at, the pad, then the game's own frame, then where that leaves you, then the picture.
import * as THREE from "three";
import { toast } from "../ui.js";
import { createActs, modeOf, pressKey } from "./acts.js";
import { createArms, createSqueeze, createTap } from "./arms.js";
import { createDrawer } from "./draw.js";
import { createFloats } from "./floats.js";
import { headset } from "../meta/perf.js";
import { frames } from "./frames.js";
import { createHands } from "./hands.js";
import { HELD, LAYOUTS, MODE_LAYOUT, layoutOf, PAGE_LAYOUT, createTurn, emptyPad, padOf, pressed, raw } from "./map.js";
import { VP, onPref } from "./prefs.js";
import { createQuiet } from "./quiet.js";
import { createScreen } from "./screen.js";
import { SEE, standalone } from "./see.js";
import { createView } from "./view.js";
import { createVisor } from "./visor.js";
import { keyWay, opens, phrase, rowsOf, sayRows } from "./words.js";
import { HANDS, firstTime } from "../engine/broadcast.js";

let S = null; // the session going on
export const live = () => Boolean(S);
export const leave = () => S?.session.end().catch(() => {});
/** What it's doing (tests, and the playtest's own headset). */
export const state = () => S && { layout: S.layout, mode: S.mode, kind: S.view.kind, yaw: S.view.yaw, pad: S.pad, screen: S.screen.stats, where: S.screen.where, visor: S.visor.stats, frames: S.n, drawn: S.drawn, floats: S.floats.count, engine: S.drawer.engine === S.lobby ? "lobby" : S.drawer.engine ? "game" : null, rig: S.view.rig.position.toArray(), acts: S.acts.isOpen };

const YHOLD = 0.55; // s: Y held this long opens the Actions card (let go sooner, it's the game's own Y)
const REACH = 0.055; // m from the wrist's button: touching it

const hand = (side) => ({ side, src: null, on: false, p: new THREE.Vector3(), q: new THREE.Quaternion(), aim: { o: new THREE.Vector3(), d: new THREE.Vector3(0, 0, -1), q: new THREE.Quaternion() }, held: false, ui: false, reach: 2, pinch: null, x: 0, y: 0, trigger: 0, grip: 0, a: false, b: false, click: false, menu: false });

export async function begin(session, { ended = () => {} } = {}) {
  const ref = await session.requestReferenceSpace("local-floor").catch(() => session.requestReferenceSpace("local"));
  S = {
    session,
    ref,
    ended,
    view: createView(),
    drawer: createDrawer(session),
    screen: createScreen(),
    quiet: createQuiet({ quiet: () => frames.quiet }),
    hands: createHands(),
    visor: createVisor(),
    floats: createFloats(),
    arms: createArms(),
    squeeze: createSqueeze(),
    taps: [createTap(), createTap()], // (golf's grips: the main hand's, the other's)
    turn: createTurn(),
    pad: emptyPad(),
    left: hand("left"),
    right: hand("right"),
    head: { p: new THREE.Vector3(0, 1.6, 0), q: new THREE.Quaternion(), yaw: 0, pitch: 0 },
    cam: new THREE.PerspectiveCamera(90, 1.6, 0.1, 4000),
    layout: "menu",
    mode: null,
    last: 0,
    age: 0,
    n: 0,
    drawn: 0,
    posed: false,
    lost: false,
    yHeld: 0,
    yTap: 0,
    lobby: null,
    wait: 0, // since when the page's own 3D is being made ready for the headset (ms; 0: it isn't)
    undo: [],
    wear: { key: "" },
    play: "foot",
    rows: { key: "", list: [] },
    taught: "",
    howT: 0,
    bWas: false,
    bMenu: false, // (this press of B began in a menu)
    bCard: false, // (or on the Actions card)
    look: 0, // (s left in which an arm's swing goes where you look)
    keyWas: {},
    anyWas: false,
  };
  session.addEventListener("end", stop); // (first of all: whatever goes wrong from here on, the page gets its own things back)
  S.acts = createActs({ leave, recenter: () => S?.view.recenter(), turnAround: () => S && (S.view.turn(Math.PI), S.visor.blink(1)) });
  S.view.rig.add(S.screen.root, S.hands.root, S.visor.mesh);
  S.pad.vibrationActuator = { type: "dual-rumble", playEffect: (_, o = {}) => (rumble(o), Promise.resolve("complete")), reset: () => Promise.resolve("complete") };
  S.screen.keys.system = Boolean(session.isSystemKeyboardSupported);
  take();
  session.addEventListener("selectstart", (e) => press(e, true));
  session.addEventListener("selectend", (e) => press(e, false));
  ref.addEventListener?.("reset", () => S?.view.recenter()); // (the headset's own Recenter)
  // (72 pictures a second is plenty and leaves the chip room; it asks for more by itself on a computer)
  const rate = () => S?.session === session && Object.assign(headset, { on: true, hz: session.frameRate || 0 }); // (what Auto quality holds: meta/perf.js)
  rate();
  session.addEventListener("frameratechange", rate);
  if (session.supportedFrameRates?.includes?.(72) && standalone()) session.updateTargetFrameRate(72).then(rate, () => {});
  SEE.on = true;
  SEE.cam = S.cam;
  SEE.words = HANDS.words = words;
  S.screen.words = words;
  S.screen.phrase = (text) => phrase(text, words);
  document.documentElement.classList.add("in-vr");
  frames.start();
  S.screen.start();
  // (a headset sends no frame at all until it has a picture to show: it's given one here, never first in a frame)
  picture();
  session.requestAnimationFrame(tick);
  watch(S);
  dispatchEvent(new Event("vr:on"));
}

/**
 * What the headset draws now: the page's own 3D, or a place to stand while there's none, or while there's one that isn't
 * ready for the headset yet (its shaders: draw.js). One that's ready in a moment is waited for where you are.
 */
const SOON = 300; // ms
function picture() {
  const s = S, next = () => S === s && picture(), E = SEE.engine;
  let now = null;
  if (E && s.drawer.prepared(E, next, dark)) (now = E), (s.wait = 0);
  else {
    if (E && !s.wait) (s.wait = performance.now()), setTimeout(next, SOON + 20);
    // (the last picture stands while the next page's is made; before the first, the headset's own waiting room does)
    const L = !E || performance.now() - s.wait >= SOON || s.drawer.engine === s.lobby ? (s.lobby ??= lobby()) : null;
    if (L && s.drawer.prepared(L, next, dark)) now = L;
  }
  if (!now || now === s.drawer.engine) return now;
  try {
    s.drawer.use(now);
  } catch (e) {
    return dark(e), null;
  }
  if (now === s.lobby && E) toast("Getting this place ready for your headset", { ms: 4000 });
  else if (now === E && s.lobby) {
    // (out of the waiting room for good: its own small 3D goes once the headset has let go of it)
    const old = s.lobby;
    (s.lobby = null), (s.lobbyAsked = false);
    setTimeout(() => old.dispose(), 1000);
  }
  return now;
}
/** No picture for the headset: out of it, and the page says so. */
function dark(e) {
  if (!S || S.lost) return;
  S.lost = true;
  console.error("VR can't draw this", e);
  leave();
  toast("Your headset got no picture, so we left VR. Press Enter VR to try again", { ms: 9000 });
}
/** Nobody is left in the dark: awake for this many seconds with nothing drawn, and VR ends by itself. */
const DARK = 10;
function watch(s) {
  let t = 0;
  const id = setInterval(() => {
    if (S !== s || s.drawn) return clearInterval(id);
    // (a headset that's off your head, or can't see the room yet, has nothing to draw: that's no fault)
    if (s.session.visibilityState !== "hidden" && (!s.n || s.posed) && ++t >= DARK) clearInterval(id), dark(new Error(`${s.n} frames, none drawn`));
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
  own(document, "hidden", { get: () => false });
  own(document, "visibilityState", { get: () => "visible" });
  // (no browser box can open over a headset's picture: a second press within 4 s is the yes)
  let asked = "", at = 0;
  own(window, "confirm", { writable: true, value: (words) => {
    const yes = asked === words && performance.now() - at < 4000;
    (asked = yes ? "" : words), (at = performance.now());
    if (!yes) toast(`${words} Press again to go ahead`, { ms: 4000 });
    return yes;
  } });
  // (a headset may call itself a touch screen: in VR nothing on the page is touched)
  const { get } = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, "matches");
  own(MediaQueryList.prototype, "matches", { get() { return /pointer:\s*coarse/.test(this.media) ? false : get.call(this); } });
  const st = SEE.world?.controls.state;
  if (st?.touch) (st.touch = false), S.undo.push(() => (st.touch = true));
  S.undo.push(onPref(() => S && (S.view.recenter(), S.arms.reset())));
}

function press(e, down) {
  const h = [S?.left, S?.right].find((k) => k?.src === e.inputSource) ?? (S && (VP.hand === "left" ? S.left : S.right));
  if (h) h.held = down;
}
const pulse = (h, k, ms = 26) => {
  const gp = h?.src?.gamepad, a = gp?.hapticActuators?.[0];
  try {
    if (a?.pulse) a.pulse(Math.min(1, k), ms);
    else gp?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: k, weakMagnitude: k });
  } catch {}
};
/** A game's rumble: a light one in the hand that did it, a heavy one in both. */
function rumble({ duration = 40, strongMagnitude = 0, weakMagnitude = 0 }) {
  if (!S) return;
  const main = VP.hand === "left" ? S.left : S.right, off = main === S.left ? S.right : S.left;
  pulse(main, Math.max(strongMagnitude, weakMagnitude * 0.7), duration);
  if (strongMagnitude > 0.6) pulse(off, strongMagnitude * 0.7, duration);
}

const WAS = new THREE.Vector3(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), W = new THREE.Vector3(), EU = new THREE.Euler(0, 0, 0, "YXZ"), GUN = { p: new THREE.Vector3(), q: new THREE.Quaternion(), o: new THREE.Vector3(), d: new THREE.Vector3() };
const facing = (q, out) => (EU.setFromQuaternion(q), (out.yaw = EU.y), (out.pitch = EU.x), out);

function readHands(frame) {
  const seen = { left: null, right: null };
  for (const src of S.session.inputSources) {
    const side = src.handedness === "left" || src.handedness === "right" ? src.handedness : VP.hand;
    if (src.targetRayMode === "tracked-pointer" || !seen[side]) seen[side] = src;
  }
  for (const h of [S.left, S.right]) {
    const src = seen[h.side];
    if (h.src !== src) (h.src = src), (h.held = false), (h.pinch = null);
    raw(src, h.held, h);
    const ray = src && frame.getPose(src.targetRaySpace, S.ref), grip = src?.gripSpace ? frame.getPose(src.gripSpace, S.ref) : ray;
    h.on = Boolean(src && (grip ?? ray));
    if (!h.on) continue;
    const g = (grip ?? ray).transform, r = (ray ?? grip).transform;
    h.p.copy(g.position), h.q.copy(g.orientation);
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
  return way ?? (hand === "bare" ? "☰" : null); // (with no button at all, the card on your wrist has it)
}
// (said only while your arms are on)
const ARMS_TIP = { bat: "Swing your arm and you swing.", fight: "Swing your arm to strike.", land: "Swing your arm to strike.", climb: "Hold a grip, pull, and reach on with the other hand." };
const TIP = { guns: "Your hand is the gun: it shoots where you point it.", arena: "Your hand is the gun: it shoots where you point it.", ...Object.fromEntries(["drive", "car", "board", "slope", "swell"].map((k) => [k, "Tip your head to steer, if you like: ☰, VR view."])) };
/** The first time you do something new in the world in VR: its controls, once (a game's own page has its own card). */
function teach(name) {
  if (S.age < 2 || S.taught === name || S.screen.menu || !SEE.world || document.querySelector(".bc-how, .bc-lu")) return;
  S.taught = name;
  firstTime(`world.${name}`, { named: true, title: naming() === "bare" ? "🥽 Your hands" : "🥽 Your controllers", rows: [...sayRows(layoutOf(name, VP), naming()).slice(0, 9), [opens(name, naming()), "Everything else"]], note: `${TIP[name] ?? (VP.arms === "on" ? ARMS_TIP[name] ?? "" : "")} ${LAYOUTS[name]?.aims && naming() !== "bare" ? "Touch the ☰ on your other wrist." : "The ☰ is on your other wrist."}`.trim() });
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

/** Your hands as the arms' gestures read them: from the middle of the room, its ahead at -z. */
function inBody(h) {
  const b = S.view.base;
  V.copy(h.p).sub(W.set(b.x, 0, b.z)).applyAxisAngle(UP, -b.yaw);
  return { on: h.on, p: [V.x, V.y, V.z], trigger: h.trigger, grip: h.grip, ui: h.ui };
}

/**
 * The ☰ on the other hand's wrist: touched, or pointed at (main.worn), and pressed. A trigger held in the game goes by it.
 * aiming: a gun held with both hands points right at that wrist, so then a controller has to touch it.
 */
function wrist(main, off, aiming) {
  const b = S.hands.wrist(off.side, off.on), was = S.wristWas, now = (S.wristWas = pressed(main.trigger, was) || main.a);
  main.worn = off.worn = false;
  if (!b || !main.on) return false;
  // (a bare hand's place is its palm: its fingertips count too)
  const near = b.distanceTo(main.p) < REACH || (main.hand && b.distanceTo(main.aim.o) < REACH * 1.4), to = V.copy(b).sub(main.aim.o), along = to.dot(main.aim.d), miss = to.addScaledVector(main.aim.d, -along).length();
  const over = near || ((!aiming || main.hand) && along > 0.05 && along < 1.2 && miss < 0.035), on = over && !(main.game && was);
  S.hands.lit(on);
  if (!on) return false;
  (main.worn = true), (main.reach = Math.max(0.05, along));
  return now && !was;
}

function tick(t, frame) {
  if (!S) return;
  const { session, view, head } = S;
  session.requestAnimationFrame(tick);
  const dt = Math.min(0.05, S.last ? (t - S.last) / 1000 : 1 / 72);
  S.last = t;
  S.age += dt;
  S.n++;
  const pose = frame.getViewerPose(S.ref);
  if (pose) {
    const at = pose.transform;
    head.p.copy(at.position), head.q.copy(at.orientation), facing(head.q, head);
    S.posed = true;
  }
  if (S.age < 0.7) view.recenter(); // (the headset is still settling on your head: ahead is where you look once it has)
  readHands(frame);
  const main = VP.hand === "left" ? S.left : S.right, off = main === S.left ? S.right : S.left;
  S.mode = SEE.world ? modeOf(SEE.world) : null;
  S.play = playing();
  const name = S.screen.menu || S.acts.isOpen ? "menu" : S.play, L = layoutOf(name, VP), aiming = Boolean(L.aims), eyes = VP.view === "eyes";
  if (name !== S.layout) (S.layout = name), S.arms.reset(), document.documentElement.classList.toggle("vr-menu", name === "menu");
  if (name !== "menu") teach(name);
  // what you point at: the page in front of you, the wrist's button
  S.screen.canvas = SEE.engine?.canvas ?? null;
  const open = wrist(main, off, aiming);
  S.screen.update(dt, head, [main, off], { aiming, ms: S.age < 2 ? 5 : 2.2, pulse });
  if (main.worn) main.a = false; // (it's the ☰'s press, no jump)
  if (open) pulse(main, 0.6), S.acts.toggle(S.mode, S.play, naming());
  // the pad: your thumbs and fingers, your arms, your lean
  pinchStick(off);
  const add = S.arms.update(dt, [inBody(main), inBody(off)], VP.arms === "on" ? L.arms : null, { hit: L.hit, line: SEE.page?.line ?? 0, charge: SEE.page?.charge?.() ?? 0 });
  if (add.hit != null && !S.hitWas) pulse(main, 0.35 + add.power * 0.5, 40);
  // (an arm that swings still points up and back as it's noticed: the blow goes where you look, not where the hand does)
  S.look = add.hit != null && !S.hitWas && L.arms === "swing" ? 0.3 : Math.max(0, S.look - dt);
  S.hitWas = add.hit != null;
  const as = [main.trigger, main.grip, off.grip]; // (as your hands have them: they're drawn so)
  if (L.arms === "swing" && VP.arms === "on") {
    const q = S.squeeze(dt, main.trigger > 0.5 && !main.ui, add.hit != null);
    if (q.spent) main.trigger = 0;
    add.hit = q.hit ? L.hit : null;
  }
  // (golf: a hand that closes round the club never changes it, a squeeze let go does)
  if (name === "swing" || name === "golf") (main.grip = S.taps[0](dt, as[1], main.trigger)), (off.grip = S.taps[1](dt, as[2], Math.max(main.trigger, off.trigger)));
  if (VP.lean === "on" && L.lean) {
    // (your head tipped to a side: past 5°, all the way over at 25°)
    const tip = -EU.setFromQuaternion(head.q).z, k = Math.max(0, Math.abs(tip) - 0.09) / 0.35;
    add.x = Math.max(-1, Math.min(1, add.x + Math.sign(tip) * Math.min(1, k)));
  }
  // (one controller alone has no wrist to point at: its own top button, held, opens the card)
  // (and the B that closed a menu is no B in the game: not before it's let go and pressed again)
  const b = main.b;
  S.bMenu = b && (S.bMenu || name === "menu"), S.bCard = b && (S.bCard || S.acts.isOpen);
  if (S.bMenu && name !== "menu") main.b = false;
  const lone = main.on && !main.hand && !off.on, top = lone ? main : off, y = top.b;
  if (lone && name === "menu") S.yHeld = S.yTap = 0; // (there it's the way back)
  else if (lone || !HELD.has(MODE_LAYOUT[S.mode])) { // (else Y is held there: the grab, the rest)
    // Y held opens the Actions card; a tap is the game's own Y, given as you let go
    if (y) (S.yHeld += dt), S.yHeld > YHOLD && S.yHeld - dt <= YHOLD && (pulse(top, 0.6), S.acts.toggle(S.mode, S.play, naming()));
    else if (S.yHeld > 0) (S.yTap = S.yHeld < YHOLD ? 0.09 : 0), (S.yHeld = 0);
    S.yTap = Math.max(0, S.yTap - dt);
    top.b = S.yTap > 0;
  }
  if ((main.menu || off.menu) && !S.menuWas) S.acts.toggle(S.mode, S.play, naming());
  S.menuWas = main.menu || off.menu;
  padOf(S.pad, L, main, off, add, t);
  // (a layout's button that is a key, not one of the pad's)
  for (const [k, down] of [["A", main.a], ["B", main.b]]) {
    if (typeof L[k] === "string" && down && !S.keyWas[k]) pressKey(L[k]);
    S.keyWas[k] = down;
  }
  top.b = y;
  [main.trigger, main.grip, off.grip] = as;
  // (out of a menu with B, wherever you point: a card closes as Escape closes it; the launch pad has a back of its own)
  if (name === "menu" && b) {
    if (!SEE.engine && !S.bCard) (S.pad.buttons[1].pressed = true), (S.pad.buttons[1].value = 1);
    else if (!S.bWas) S.acts.isOpen ? S.acts.close() : pressKey("Escape", { to: document.activeElement ?? document.body });
  }
  S.bWas = b;
  // (a how-to card up while the game goes on: any new press puts it away, once you've had a moment to read it)
  const how = document.querySelector(".bc-how, .bc-lu"), any = S.pad.buttons.some((b) => b.pressed);
  S.howT = how ? S.howT + dt : 0;
  if (how && any && !S.anyWas && S.howT > (how.matches(".bc-lu") ? 0.6 : 2.5)) hush();
  else if (how && S.screen.menu && SEE.world && how.matches(".bc-how")) hush(); // (a menu's come up: the card is never over it)
  S.anyWas = any;
  // (the stick walks the way you look; on wheels, snow, a wave or a wall it steers, wherever your head is)
  const d = L.lean || name === "wall" || name === "climb" ? 0 : view.stickTurn(head), ax = S.pad.axes;
  if (d) {
    const c = Math.cos(d), s = Math.sin(d), x = ax[0], v = ax[1];
    (ax[0] = x * c + v * s), (ax[1] = -x * s + v * c);
  }
  // the turn
  if ((L.rs === "turn" || L.turn) && name !== "menu" && off.on) {
    const by = S.turn(main.x, main.y, dt, VP.turn === "smooth");
    if (by) view.turn(by), VP.turn === "snap" && S.visor.blink(0.7);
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
  // the page's own frame: the game, its HUD, its menus
  frames.run(t);
  if (S.quiet.step(performance.now())) S.screen.stir();
  const E = picture();
  if (E) E === SEE.engine ? view.after(dt, head, eyes, S.visor.blink) : inLobby(dt, head);
  aimNow(main);
  SEE.held?.position.add(WAS.subVectors(GUN.p, WAS)); // (you moved in the game's frame: your gun with you)
  see();
  // your hands, the names over people, where you aim
  const show = S.age > 0.5;
  S.hands.place("left", S.left, dt, show), S.hands.place("right", S.right, dt, show);
  const w = SEE.world, world = w && SEE.engine === w.api.engine;
  if (SEE.gun && world && !S.screen.menu) {
    const far = w.api.colliders.ray(GUN.o, GUN.d, 90);
    S.hands.aimAt(V.copy(GUN.o).addScaledVector(GUN.d, Number.isFinite(far) ? Math.min(far, 90) : 40), S.cam.position);
  } else S.hands.aimAt(null);
  wear(world ? w : null, eyes ? name : "", main);
  S.floats.update();
  S.visor.update(dt, view.kind === "ride" || view.kind === "you" ? view.rush : view.rush * 0.6, VP.tunnel, S.age < 0.9 ? 1 : 0);
  if (!pose || !E || !S.drawer.ready()) return;
  unseen(view.hides);
  try {
    S.drawer.draw(pose, view.rig, [view.rig, S.hands.mark, S.floats.root]);
    S.drawn++;
  } finally {
    for (const o of HID) o.layers.mask = o._was;
  }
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
  const { cam } = w, set = cam.setView, aim = cam.aim, A = { origin: new THREE.Vector3(), dir: new THREE.Vector3() };
  w.view = eyes ? "first" : "third";
  cam.setView = (m) => set.call(cam, w.view ?? m);
  cam.aim = () => {
    if (!SEE.gun) return aim.call(cam);
    if (S.look > 0) A.origin.copy(S.cam.position), A.dir.set(0, 0, -1).applyQuaternion(S.cam.quaternion);
    else A.origin.copy(SEE.gun.o), A.dir.copy(SEE.gun.d);
    return A;
  };
  S.undo.push(() => ((cam.setView = set), (cam.aim = aim), (cam.state.aimedAt = -1e9), (w.hooked = false), (w.view = null)));
}

/** What your Sendling holds, in your own hands (guns are guns3d.js's own: it reads SEE.gun). */
function wear(w, name, main) {
  const mine = !w && SEE.eyes ? SEE.page?.gear?.() : null; // (a racket, a bat, a club)
  const key = mine ? `${main.side}|${mine.key}` : w && /^(fight|land|foot)$/.test(name) ? `${main.side}|${w.avatar.handsN}` : "";
  if (key === S.wear.key) return;
  S.wear.key = key;
  S.hands.hold("left", null), S.hands.hold("right", null);
  if (mine) {
    for (const side of mine.both ? ["left", "right"] : [main.side]) {
      const g = new THREE.Group(), o = mine.make();
      (o.position.y = -0.09), (g.rotation.x = -Math.PI / 2);
      S.hands.hold(side, g.add(o));
    }
  } else if (key) {
    const off = main.side === "left" ? "right" : "left", held = w.avatar.heldPieces?.() ?? {};
    if (held.R) S.hands.hold(main.side, held.R);
    if (held.L) S.hands.hold(off, held.L);
  }
}

/** A page with nothing in 3D of its own (the launch pad, a party's lobby): a calm place to stand while you pick. */
function lobby() {
  if (S.lobbyAsked) return S.lobby;
  S.lobbyAsked = true;
  const s = S;
  import("./lobby.js").then((m) => {
    if (S !== s) return;
    s.lobby = m.createLobby();
    picture();
  }).catch((e) => S === s && dark(e));
  return null;
}
function inLobby(dt, head) {
  S.lobby.update(dt);
  S.view.stand(head);
}

function stop() {
  const s = S;
  if (!s) return;
  S = null;
  SEE.on = headset.on = false;
  SEE.cam = SEE.gun = SEE.held = SEE.words = HANDS.words = null;
  SEE.eyes = false;
  SEE.who = -1;
  document.documentElement.classList.remove("in-vr", "vr-menu");
  for (const u of s.undo.reverse()) {
    try {
      u();
    } catch (e) {
      console.error(e);
    }
  }
  if (s.own) SEE.page?.eyes?.(false);
  s.acts?.close();
  if (document.querySelector(".bc-how")) hush(); // (its buttons are the controllers')
  s.quiet.stop(), s.screen.stop(), s.floats.dispose(), s.hands.dispose(), s.drawer.stop(), s.lobby?.dispose();
  frames.stop();
  SEE.engine?.resize?.(true);
  dispatchEvent(new Event("vr:off"));
  s.ended(document.visibilityState !== "hidden" && !leaving);
}
// (a page that's being left ends its session too: the next one carries on)
let leaving = false;
addEventListener("pagehide", () => (leaving = true));
addEventListener("pageshow", () => (leaving = false));
