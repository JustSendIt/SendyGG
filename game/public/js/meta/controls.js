// Every way to steer: the keyboard (by key position, so WASD works on any
// layout), the mouse (drag to orbit, wheel to zoom, click the ground to walk
// there), a gamepad (left stick to move, full tilt runs; right stick orbits;
// A jumps, B pounds, X acts, Start opens the Menu), and touch (a virtual stick
// that appears where your left thumb lands, Jump and Act buttons on the right,
// one finger elsewhere orbits, two pinch, a tap walks you there).
//
// Rocket flight (player.js) reads the same inputs: a double-tap of jump (Space,
// ⤒, A) starts or ends it, jump held climbs, and the descend input (the ⤓ button that shows while flying, B held)
// comes down. S or ↓ held in flight dives: forward and down at once (they never back you up in the air); in the sea
// they dive the same way, and C still dives straight down. (The Zero-G float and a ski grab keep C for theirs.) Run (Shift, full tilt)
// is the blast-off in flight. Nitro is a double-tap of forward (W or ↑, the
// stick flicked forward twice, the left stick on a gamepad), the ⚡ button or
// RB/R1; key repeats never count, and the taps are timed by their own stamps. A double-tap of A (or ←) is a quick
// dodge to the left, of D (or →) one to the right (state.dodge -1 or 1 for a frame: player.js); on a ride A and D steer,
// so the ride never sees it. The other side pressed in between (A D A) starts a new pair.
//
// Focus: keys never move you while you type in a field, while a dialogue,
// modal or the title is up, or while something has taken the controls
// (controls.hold("chat") … controls.release("chat")).
//
// The crosshair's views (camera.js: third person over the shoulder, first person; setAim(true) from the frame): a
// reticle in the middle of the screen, a click takes the pointer lock (Esc gives it back) and the mouse then looks;
// a finger still drags the look, the right stick still turns it. A click while locked never walks you anywhere.
//
// Combat (only while a world installs it: combat/index.js calls enableCombat(true); the islands never do): J or a
// left click swings (held: a charge; a mouse swings on its release, a drag still turns the camera and taps no longer
// walk), K or a right click casts, Q rolls, F held guards (and slows your walk), X or a middle click locks on; on
// touch ⚔ ✨ 🛡 🌀 🎯 over the cluster; on a gamepad RT swings (held: a charge), LT casts, LB held guards, B on the
// ground rolls (in the air it still pounds), R3 locks on, and the triggers no longer zoom. They go into
// state.fight.queue ({ act, src }), which combat drains each frame (the frame's consume() leaves it alone).
//
// L (and the gamepad's Back) is your aura, off or on, everywhere and always (onAction("aura"): world.js; under the
// water the dive light goes with it).
//
// One input, one thing (meta/bindings.js has every mode's table, and its test fails on an input bound twice). On a ride
// E is always its way off; what's here from the ride (a lift's loading spot) is F, gamepad LB or the touch F button
// (state.interactAlt: interact.js's second slot). A mode with keys of its own (the wall's Z and X, the farm's R, X and
// digits, the lands' Z) claims them while it's on (claim(id, codes, when)): the world's controls leave them be, so its
// own listener has them; a claimed "Pad:Y" keeps the gamepad's Y from the objective.
//
// Every fresh gamepad press also goes out on the bus as "padPress" ({ code }:
// the D-pad as ArrowUp/Down/Left/Right, B as KeyB, A as KeyA, anything else
// "other"), which is how the Konami code (fun/index.js) hears a gamepad.
import { SEE } from "../vr/see.js";
import { bus } from "./bus.js";
import { padOwner } from "./door.js";
import { doubler } from "./doubletap.js";
import { paintXhair } from "./crosshair.js";

const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
// a standard-mapping gamepad's buttons as the keys the Konami code knows (A 0, B 1, the D-pad 12-15)
const PAD_CODE = { 0: "KeyA", 1: "KeyB", 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };
const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));
const modalUp = () => Boolean(document.querySelector(".fx-reveal, .modal, .title-screen, .meta-menu.open, .meta-sheet.open, .fs-present, .lp:not([hidden])"));
// a portal's card (portal-card.js): the mouse is yours to pick Go or Stay, in first or third person alike (the owner,
// 2026-12-08: "When entering a portal from third person or first person show the users cursor so they can pick the next
// option"); the keys stay the game's, so walking off is still Stay
// (and a ride's "Where to?", stop-card.js: the mouse is yours to pick a stop)
const cursorUp = () => modalUp() || Boolean(document.querySelector(".portal-card:not([hidden]), .stop-card:not([hidden])"));
// a conversation on screen (engine/story.js): it takes Space, Enter and E (its pages) but never your legs; a tucked one
// (the 💬 bubble) takes nothing
const talking = () => Boolean(document.querySelector(".dlg.open:not(.dlg-min)"));

export function createControls({ canvas, layer, active, onAction }) {
  const keys = new Set();
  const holds = new Set();
  const s = {
    move: { x: 0, y: 0 },
    run: false,
    jumpHeld: false,
    jump: false,
    jumpAt: 0, // when the last jump press happened (s, the event's own time stamp): flight's double-tap is timed by it
    jumpAt0: null, // the press before it, when one slow frame had both
    pound: false,
    interact: false,
    interactHeld: false, // E (or Act, or X) is still down
    interactAlt: false, // F (or the touch F button, or LB): the prompt's second slot, what's here from a ride (interact.js)
    orbit: { dx: 0, dy: 0 },
    lookHeld: false, // a drag of the view still down (a finger or a button held still mid-look: camera.js waits on it)
    zoom: 0,
    tap: null,
    lastInput: performance.now(),
    touch: false,
    pad: false,
    padB: null, // the gamepad's buttons down this frame (the standard mapping's order), while the world has the controls: a mode's own reader (royale/trigger.js)
    calm: false, // a mode asks for a careful walk, never a run (Send Royale: while you heal)
    downHeld: false,
    descendHeld: false, // flight: C, the ⤓ button or gamepad B held
    roll: 0, // on a vehicle in the air: Z rolls it left (-1), X right (1) (air.js: or the grab held with a steer)
    nitro: false, // a nitro press this frame (a double-tap of forward, ⚡, RB)
    dodge: 0, // a dodge this frame: -1 left (A A), 1 right (D D)
    fight: null, // combat's inputs while a world has it: { queue: [{ act, src }], guardHeld, swingHeld }
    items: false, // on foot on the islands: Q uses what you hold, G is the fight stance (itemuse.js, stance.js)
    useItem: false, // a press this frame: Q, gamepad R3 or the 🫱 button (itemuse.js reads and clears it)
    stance: false, // a press this frame: G, gamepad L3 or the 🥊 button (stance.js)
  };
  /** A press of jump, at its own time (s). */
  const hop = (at) => ((s.jumpAt0 = s.jump ? s.jumpAt : null), (s.jump = true), (s.jumpAt = at));
  // combat's presses: downs only while the world has the controls, ups always (a hold never sticks)
  const fq = (act, src, up = false) => {
    const f = s.fight;
    if (!f || (!up && !live())) return;
    if (act === "guardDown") f.guardHeld = true;
    if (act === "guardUp") f.guardHeld = false;
    if (act === "swingDown") f.swingHeld = true;
    if (act === "swingUp") f.swingHeld = false;
    f.queue.push({ act, src });
    if (f.queue.length > 12) f.queue.shift();
  };
  const kbFwd = doubler(), stickFwd = doubler(), padFwd = doubler(), kbLeft = doubler(), kbRight = doubler();
  let stickOn = false, padOn = false;
  let cHeld = false, downBtnHeld = false, padDown = false;
  let zHeld = false, xHeld = false; // Z / X: a vehicle's roll in the air
  // E (or the Act button, or gamepad X) still down: a press-and-hold (a beach ball's pick up) waits for it to let go
  let eHeld = false, actHeld = false, padAct = false;
  const held = () => (s.interactHeld = eHeld || actHeld || padAct);
  const live = () => active() && !holds.size;
  // keys a mode takes for itself while it's on (claim): KeyboardEvent codes, and the gamepad's "Pad:Y", "Pad:LB",
  // "Pad:LT", "Pad:RT", "Pad:Dpad"
  const claims = new Map();
  const claimed = (code) => {
    for (const c of claims.values()) if (c.codes.has(code) && c.when()) return true;
    return false;
  };
  const mark = () => (s.lastInput = performance.now());

  // --- keyboard -------------------------------------------------------------------------------
  function onKeyDown(e) {
    if (!active() || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    const code = e.code;
    // the Menu, the map key and Esc work whenever the world is up (the Menu module decides what Esc closes)
    const f = document.activeElement;
    const idle = !f || f === document.body || Boolean(f.closest?.(".meta-host"));
    if (code === "Escape" || code === "KeyM" || (code === "Tab" && !e.shiftKey && idle && !claimed(code))) {
      if (modalUp() && code !== "Escape") return;
      if (onAction(code === "Escape" ? "escape" : code === "Tab" ? "menu" : "map", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (modalUp() || !live()) return;
    if (talking() && (code === "Space" || code === "Enter" || code === "KeyE")) return; // (its pages turn)
    if (claimed(code)) return; // a mode's own key (the wall's Z, the farm's R): its listener has it
    // a control focused from the keyboard keeps Space and Enter (they press it); a mouse-focused one doesn't
    if ((code === "Space" || code === "Enter") && !idle && f.matches?.(":focus-visible")) return;
    let used = true;
    if (MOVE[code]) {
      keys.add(code);
      const at = e.timeStamp / 1000, fresh = !e.repeat;
      if (fresh && (code === "KeyW" || code === "ArrowUp") && kbFwd(true, at)) s.nitro = true;
      if (fresh && (code === "KeyA" || code === "ArrowLeft")) {
        kbRight.forget();
        if (kbLeft(true, at)) s.dodge = -1;
      }
      if (fresh && (code === "KeyD" || code === "ArrowRight")) {
        kbLeft.forget();
        if (kbRight(true, at)) s.dodge = 1;
      }
    }
    else if (code === "ShiftLeft" || code === "ShiftRight") s.run = true;
    else if (code === "Space") {
      if (!e.repeat) {
        if (keys.has("KeyS") || keys.has("ArrowDown")) s.pound = true;
        hop(e.timeStamp / 1000); // when it happened, not when a busy frame got to it
      }
      s.jumpHeld = true;
    } else if (code === "KeyC") {
      s.pound = !e.repeat; // in the air a pound; in flight, held, it takes you down
      cHeld = true;
    } else if (code === "KeyZ") zHeld = true;
    else if (code === "KeyX") (xHeld = true), s.fight && !e.repeat && fq("lock", "key"); // (a ride's roll right; in a fight, lock on)
    else if (code === "KeyL") !e.repeat && onAction("aura", e);
    else if (code === "KeyE" || code === "Enter") (s.interact = !e.repeat), (eHeld = true), held();
    else if (code === "KeyP") onAction("photo", e);
    else if (code === "KeyR" && !e.repeat) onAction("record", e);
    else if (code === "KeyV") onAction("view", e);
    else if (code === "KeyT") onAction("chat", e);
    else if (code === "KeyH") onAction("help", e);
    else if (/^Digit[1-6]$/.test(code)) onAction(`emote${code.slice(5)}`, e);
    else if (s.fight && code === "KeyJ") !e.repeat && fq("swingDown", "key");
    else if (s.fight && code === "KeyK") !e.repeat && fq("cast", "key");
    else if (s.fight && code === "KeyQ") !e.repeat && fq("roll", "key");
    else if (s.fight && code === "KeyF") !e.repeat && fq("guardDown", "key");
    else if (code === "KeyF") s.interactAlt = !e.repeat;
    else if (s.items && code === "KeyQ") s.useItem = s.useItem || !e.repeat;
    else if (s.items && code === "KeyG") s.stance = s.stance || !e.repeat;
    else used = false;
    if (used) {
      mark();
      e.preventDefault();
      e.stopImmediatePropagation(); // the 2D game's shortcuts (engine/input.js) don't see world keys
    }
  }
  function onKeyUp(e) {
    const code = e.code;
    keys.delete(code);
    if ((code === "KeyW" || code === "ArrowUp") && !keys.has("KeyW") && !keys.has("ArrowUp")) kbFwd(false);
    if ((code === "KeyA" || code === "ArrowLeft") && !keys.has("KeyA") && !keys.has("ArrowLeft")) kbLeft(false);
    if ((code === "KeyD" || code === "ArrowRight") && !keys.has("KeyD") && !keys.has("ArrowRight")) kbRight(false);
    if (code === "ShiftLeft" || code === "ShiftRight") s.run = false;
    if (code === "Space") s.jumpHeld = false;
    if (code === "KeyC") cHeld = false;
    if (code === "KeyZ") zHeld = false;
    if (code === "KeyX") xHeld = false;
    if (code === "KeyE" || code === "Enter") (eHeld = false), held();
    if (s.fight && code === "KeyJ") fq("swingUp", "key", true);
    if (s.fight && code === "KeyF") fq("guardUp", "key", true);
  }
  function onBlur() {
    keys.clear();
    kbFwd(false);
    kbLeft(false);
    kbRight(false);
    s.run = s.jumpHeld = false;
    zHeld = xHeld = false;
    cHeld = false;
    eHeld = actHeld = padAct = false;
    held();
    letGoFight();
  }
  // every fight hold let go (the window lost focus, the controls were taken)
  function letGoFight() {
    if (!s.fight) return;
    if (s.fight.swingHeld) for (const src of ["key", "mouse", "touch", "pad"]) fq("swingUp", src, true);
    if (s.fight.guardHeld) fq("guardUp", "key", true);
  }
  addEventListener("keydown", onKeyDown, true);
  addEventListener("keyup", onKeyUp, true);
  addEventListener("blur", onBlur);

  // --- mouse and touch on the canvas: orbit, pinch, tap to walk -----------------------------------
  const pointers = new Map();
  let pinch0 = 0, downAt = 0, downX = 0, downY = 0, dragged = false;
  let mouseSwing = false; // combat: a left press that swings on its release (or charges, held)
  canvas.addEventListener("pointerdown", (e) => {
    if (!active()) return;
    // the crosshair's views: a click takes the mouse (the look follows it from then on), and does nothing else
    if (aimOn && e.pointerType === "mouse" && e.button === 0 && !locked() && live() && !cursorUp()) {
      canvas.closest(".meta-host")?.focus({ preventScroll: true });
      try {
        const p = canvas.requestPointerLock?.();
        p?.catch?.(() => {});
      } catch {}
      mark();
      return;
    }
    if (s.fight && e.pointerType === "mouse" && live()) {
      // combat's mouse: the right button casts, the middle locks on; the left swings when it lets go
      if (e.button === 2) fq("cast", "mouse");
      else if (e.button === 1) (e.preventDefault(), fq("lock", "mouse"));
      else if (e.button === 0 && pointers.size === 0) (mouseSwing = true), fq("swingDown", "mouse");
    }
    canvas.closest(".meta-host")?.focus({ preventScroll: true }); // keys go to the world again
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === "touch") s.touch = true;
    if (pointers.size === 1) {
      downAt = performance.now();
      downX = e.clientX;
      downY = e.clientY;
      dragged = false;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
      dragged = true;
    }
    mark();
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0) s.zoom += (pinch0 - d) * 0.02;
      pinch0 = d;
    } else {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) {
        if (!dragged && mouseSwing) fq("swingCancel", "mouse", true); // a drag turns the camera: no swing
        dragged = true;
      }
      if (dragged) {
        s.orbit.dx += dx;
        s.orbit.dy += dy;
        s.lookHeld = pointers.size === 1;
      }
    }
    mark();
  });
  const up = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!pointers.size) s.lookHeld = false;
    if (mouseSwing && !pointers.size) {
      mouseSwing = false;
      fq("swingUp", "mouse", true);
      if (pointers.size < 2) pinch0 = 0;
      return; // (with combat, a click swings: it doesn't walk you there)
    }
    if (!pointers.size && !dragged && performance.now() - downAt < 350 && live() && !(s.fight && e.pointerType === "mouse") && !locked()) {
      const r = canvas.getBoundingClientRect();
      s.tap = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    }
    if (pointers.size < 2) pinch0 = 0;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!active()) return;
      e.preventDefault();
      s.zoom += Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 60);
      mark();
    },
    { passive: false },
  );
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // --- the crosshair's views: the reticle, the pointer lock, mouse look ------------------------------------------------
  const cross = document.createElement("div");
  cross.className = "meta-crosshair";
  cross.hidden = true;
  cross.setAttribute("aria-hidden", "true");
  paintXhair(cross, null); // (the game's own until world.js hands over the player's: setCrosshair)
  layer.append(cross);
  let aimOn = false;
  const locked = () => document.pointerLockElement === canvas;
  const LOOK = 0.4; // × the drag's turn for each pixel the locked mouse moves (about 0.15° a pixel)
  function onLook(e) {
    if (!locked()) return;
    if (!live() || cursorUp()) return void document.exitPointerLock?.();
    s.orbit.dx += e.movementX * LOOK;
    s.orbit.dy += e.movementY * LOOK;
    mark();
  }
  document.addEventListener("mousemove", onLook);

  // --- the touch kit: a stick and two buttons --------------------------------------------------
  const kit = document.createElement("div");
  kit.className = "meta-touch";
  kit.innerHTML = `<div class="meta-stick-zone" aria-hidden="true"><div class="meta-stick"><i></i></div></div>
    <button type="button" class="meta-tbtn meta-act" data-tip="Go in, talk, use (E)" aria-label="Act">E</button>
    <button type="button" class="meta-tbtn meta-act2" data-tip="What's here from your ride (F)" aria-label="From the ride" hidden>F</button>
    <button type="button" class="meta-tbtn meta-pound" data-tip="Ground-pound (in the air)" aria-label="Ground-pound">⬇</button>
    <button type="button" class="meta-tbtn meta-down" data-tip="Fly down: hold (S or ↓ dives: forward and down)" aria-label="Fly down">⤓</button>
    <button type="button" class="meta-tbtn meta-jump" data-tip="Jump; again in the air for a double jump; double-tap to fly (Space)" aria-label="Jump">⤒</button>
    <button type="button" class="meta-tbtn meta-nitro" data-tip="Nitro: 3 seconds faster than anything; flying or on a road it never runs out (or flick the stick forward twice; W W)" aria-label="Nitro">⚡</button>
    <button type="button" class="meta-tbtn meta-use" data-tip="Use what you hold: a sword slashes, a wand casts (Q)" aria-label="Use your item" hidden>🫱</button>
    <button type="button" class="meta-tbtn meta-stance" data-tip="Fight stance: swing, guard, roll with what you hold (G)" aria-label="Fight stance" hidden>🥊</button>`;
  layer.append(kit);
  const zone = kit.querySelector(".meta-stick-zone"), stick = kit.querySelector(".meta-stick"), knob = stick.querySelector("i");
  let stickId = null, sx = 0, sy = 0;
  const R = 52;
  zone.addEventListener("pointerdown", (e) => {
    if (!live()) return;
    e.preventDefault();
    s.touch = true;
    stickId = e.pointerId;
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {}
    const r = zone.getBoundingClientRect();
    sx = e.clientX;
    sy = e.clientY;
    stick.style.transform = `translate(${sx - r.left - 60}px, ${sy - r.top - 60}px)`;
    stick.classList.add("on");
    knob.style.transform = "translate(0px, 0px)";
    mark();
  });
  zone.addEventListener("pointermove", (e) => {
    if (e.pointerId !== stickId) return;
    let dx = e.clientX - sx, dy = e.clientY - sy;
    const d = Math.hypot(dx, dy);
    if (d > R) (dx *= R / d), (dy *= R / d);
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    s.stick = { x: dx / R, y: -dy / R };
    // flicked forward twice: nitro (forward past 70%, back under 30% in between); a quick flick can fall
    // between frames, so every coalesced sample of the move is read for it
    const samples = e.getCoalescedEvents?.();
    for (const c of samples?.length ? samples : [e]) {
      const fy = Math.min(1, -(c.clientY - sy) / R);
      stickOn = stickOn ? fy > 0.3 : fy > 0.7;
      if (stickFwd(stickOn, c.timeStamp / 1000) && live()) s.nitro = true;
    }
    mark();
  });
  const stickUp = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    s.stick = null;
    stickOn = false;
    stickFwd(false);
    stick.classList.remove("on");
  };
  zone.addEventListener("pointerup", stickUp);
  zone.addEventListener("pointercancel", stickUp);
  const tbtn = (sel, down, upFn) => {
    const b = kit.querySelector(sel);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      s.touch = true;
      if (live()) down(e);
      b.classList.add("down");
      mark();
    });
    const off = () => {
      b.classList.remove("down");
      upFn?.();
    };
    b.addEventListener("pointerup", off);
    b.addEventListener("pointercancel", off);
    b.addEventListener("pointerleave", off);
    // keyboard and screen readers press it too
    b.addEventListener("click", (e) => {
      if (e.detail === 0 && live()) down(e);
    });
    return b;
  };
  const jumpBtn = tbtn(".meta-jump", (e) => (hop(e.timeStamp / 1000), (s.jumpHeld = true)), () => (s.jumpHeld = false));
  const actBtn = tbtn(".meta-act", (e) => ((s.interact = true), (actHeld = e.type === "pointerdown"), held()), () => ((actHeld = false), held()));
  const altBtn = tbtn(".meta-act2", () => (s.interactAlt = true));
  const poundBtn = tbtn(".meta-pound", () => (s.pound = true));
  const downBtn = tbtn(".meta-down", () => (downBtnHeld = true), () => (downBtnHeld = false));
  downBtn.addEventListener("click", (e) => e.detail === 0 && setTimeout(() => (downBtnHeld = false), 450)); // a key press on it: a short way down
  const nitroBtn = tbtn(".meta-nitro", () => (s.nitro = true));
  const useBtn = tbtn(".meta-use", () => (s.useItem = true));
  const stanceBtn = tbtn(".meta-stance", () => (s.stance = true));
  const fightBtns = [];
  jumpBtn.addEventListener("click", (e) => e.detail === 0 && setTimeout(() => (s.jumpHeld = false), 200)); // (no pointer up will come)

  // --- the gamepad --------------------------------------------------------------------------
  let prevB = [];
  function pollPad() {
    const pads = padOwner.read();
    let pad = null;
    for (let i = 0; i < pads.length && !pad; i++) pad = pads[i];
    s.padB = null;
    if (!pad) return null;
    const b = pad.buttons.map((x) => x.pressed);
    const edge = (i) => b[i] && !prevB[i];
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    const lx = dz(pad.axes[0] ?? 0), ly = dz(pad.axes[1] ?? 0), rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0);
    let px = lx, py = -ly;
    if (!claimed("Pad:Dpad") && !SEE.on) (px += (b[15] ? 1 : 0) - (b[14] ? 1 : 0)), (py += (b[12] ? 1 : 0) - (b[13] ? 1 : 0));
    for (let i = 0; i < b.length; i++) if (edge(i)) bus.emit("padPress", { code: PAD_CODE[i] ?? "other", button: i });
    if (edge(9)) onAction("menu");
    if (edge(8) && live() && !modalUp()) onAction("aura"); // Back: your aura, off or on
    if (live() && !modalUp()) s.padB = b;
    if (live()) {
      if (edge(0)) hop((pad.timestamp || performance.now()) / 1000);
      s.jumpHeld = s.jumpHeld || b[0];
      if (edge(1)) s.pound = true;
      padDown = b[1]; // held in flight: down
      // nitro: RB/R1, or the left stick flicked forward twice
      padOn = padOn ? -ly > 0.3 : -ly > 0.7;
      if ((edge(5) && !claimed("Pad:RB")) || padFwd(padOn, (pad.timestamp || performance.now()) / 1000)) s.nitro = true;
      if (edge(2)) s.interact = true;
      if (padAct !== Boolean(b[2])) (padAct = Boolean(b[2])), held();
      if (edge(3) && !claimed("Pad:Y")) onAction("objective");
      if (edge(4) && !s.fight && !claimed("Pad:LB")) s.interactAlt = true; // LB: the prompt's second slot (in a fight LB guards)
      if (edge(11) && !s.fight && s.items) s.useItem = true; // R3: use what you hold (in a fight R3 locks on)
      if (edge(10) && s.items) s.stance = true; // L3: the fight stance on the islands
      s.orbit.dx += rx * 9;
      s.orbit.dy += ry * 6;
      if (s.fight) {
        // combat: RT swings (held: a charge), LT casts, LB held guards, B rolls (on the ground), R3 locks on
        if (edge(7)) fq("swingDown", "pad");
        if (edge(6)) fq("cast", "pad");
        if (edge(4)) fq("guardDown", "pad");
        if (edge(1)) fq("roll", "pad");
        if (edge(11)) fq("lock", "pad");
      } else {
        if (b[6] && !claimed("Pad:LT")) s.zoom += 0.15;
        if (b[7] && !claimed("Pad:RT")) s.zoom -= 0.15;
      }
    }
    if (s.fight) {
      if (prevB[7] && !b[7]) fq("swingUp", "pad", true);
      if (prevB[4] && !b[4]) fq("guardUp", "pad", true);
    }
    if (b.some(Boolean) || lx || ly || rx || ry) {
      s.pad = !SEE.on; // (in VR a hint says the key, and the screen names your controllers' button for it: vr/screen.js)
      mark();
    }
    const padJumpUp = prevB[0] && !b[0];
    prevB = b;
    return { x: px, y: py, jumpUp: padJumpUp };
  }

  return {
    state: s,
    /** Reads the devices into s.move / s.run; call once a frame before the player. */
    poll() {
      const pad = pollPad();
      if (locked() && (!live() || cursorUp())) document.exitPointerLock?.(); // (the Menu, a dialogue, a portal's card: the mouse is yours again)
      let x = 0, y = 0;
      const mode = downBtn.dataset.mode, flyingNow = mode === "fly";
      const diveNow = flyingNow || mode === "swim"; // (flying or swimming, S and ↓ dive: forward and down, never back)
      const sDown = keys.has("KeyS") || keys.has("ArrowDown");
      if (live()) {
        for (const k of keys) (x += MOVE[k][0]), (y += diveNow && (k === "KeyS" || k === "ArrowDown") ? 1 : MOVE[k][1]);
        if (s.stick) (x += s.stick.x), (y += s.stick.y);
        if (pad) (x += pad.x), (y += pad.y);
      }
      if (pad?.jumpUp && !keys.has("Space")) s.jumpHeld = false;
      const m = Math.hypot(x, y);
      if (m > 1) (x /= m), (y /= m);
      if (s.fight?.guardHeld) (x *= 0.45), (y *= 0.45); // the guard up: a careful walk
      s.move.x = x;
      s.move.y = y;
      s.downHeld = sDown || (s.stick?.y ?? 0) < -0.7;
      if (!pad) padDown = false;
      s.descendHeld = live() && ((diveNow && sDown) || (!flyingNow && cHeld) || downBtnHeld || padDown);
      s.roll = live() ? (xHeld ? 1 : 0) - (zHeld ? 1 : 0) : 0;
      s.runNow = !s.calm && !s.fight?.guardHeld && (s.run || (s.stick && Math.hypot(s.stick.x, s.stick.y) > 0.92) || (pad && Math.hypot(pad.x, pad.y) > 0.9));
    },
    /** Clears the one-press inputs after the frame used them. */
    consume() {
      s.jump = s.pound = s.interact = s.interactAlt = s.nitro = false;
      s.jumpAt0 = null;
      s.dodge = 0;
      s.orbit.dx = s.orbit.dy = 0;
      s.zoom = 0;
      s.tap = null;
    },
    /** Takes the controls away from the world (a chat field, a dialogue box) until release(why). */
    hold(why) {
      holds.add(why);
      keys.clear();
      s.stick = null;
      s.jumpHeld = cHeld = downBtnHeld = false;
      letGoFight();
    },
    /**
     * On foot on the islands (itemuse.js, stance.js): Q, G, gamepad R3 / L3 and the 🫱 / 🥊 buttons are theirs; off
     * (a land, a ride, a sport) those keys pass on to whoever else listens. `use`: something in hand to use; `stance`:
     * the fight stance is on (🥊 lit, 🫱 away: the fight kit's ⚔ swings).
     */
    setItems(on, use = false, stance = false) {
      s.items = Boolean(on);
      if (!on) s.useItem = s.stance = false;
      const u = Boolean(on && use && !stance), k = Boolean(on);
      if (useBtn.hidden === u) useBtn.hidden = !u;
      if (stanceBtn.hidden === k) stanceBtn.hidden = !k;
      if (stanceBtn.classList.contains("on") !== Boolean(stance)) stanceBtn.classList.toggle("on", Boolean(stance));
    },
    /**
     * Combat's inputs on (a world that installs combat: combat/index.js) or off. On adds the touch kit's fight
     * buttons and the keys, mouse buttons and pad buttons above; off takes them all away again.
     */
    enableCombat(on) {
      if (Boolean(on) === Boolean(s.fight)) return;
      if (!on) {
        letGoFight();
        s.fight = null;
        for (const b of fightBtns.splice(0)) b.remove();
        return;
      }
      s.fight = { queue: [], guardHeld: false, swingHeld: false };
      const add = (cls, glyph, label, tip, down, up) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `meta-tbtn meta-cb ${cls}`;
        b.textContent = glyph;
        b.setAttribute("aria-label", label);
        b.dataset.tip = tip;
        kit.append(b);
        fightBtns.push(b);
        tbtn(`.${cls}`, down, up);
        return b;
      };
      add("meta-cb-swing", "⚔", "Swing (hold to charge)", "Swing; hold to charge a spin (J, click)", () => fq("swingDown", "touch"), () => fq("swingUp", "touch", true));
      add("meta-cb-cast", "✨", "Cast", "Cast with your wand or staff (K, right-click)", () => fq("cast", "touch"));
      add("meta-cb-guard", "🛡", "Guard (hold)", "Guard: hold; raise it just before a blow to parry (F)", () => fq("guardDown", "touch"), () => s.fight?.guardHeld && fq("guardUp", "touch", true));
      add("meta-cb-roll", "🌀", "Roll", "Roll: for a moment no blow can touch you (Q)", () => fq("roll", "touch"));
      add("meta-cb-lock", "🎯", "Lock on", "Lock on to a foe, or let go (X, middle click)", () => fq("lock", "touch"));
    },
    /**
     * A mode's own touch buttons (Send Royale's shoot, aim, reload, heal, shield), each { cls, glyph, label, tip, down,
     * up }; the mode's own stylesheet places them by their classes (css/royale.css). Returns the buttons and off() to
     * take them away again.
     */
    modeButtons(list) {
      const made = list.map(({ cls, glyph, label, tip, down, up }) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `meta-tbtn ${cls}`;
        b.textContent = glyph;
        b.setAttribute("aria-label", label);
        b.dataset.tip = tip;
        kit.append(b);
        tbtn(`.${cls.split(" ").join(".")}`, down, up);
        return b;
      });
      return {
        buttons: made,
        off() {
          for (const b of made) b.remove();
        },
      };
    },
    /**
     * The crosshair's views on or off (camera.js setView's answer, every frame): the reticle shows, a click takes the
     * pointer lock; off, the lock is let go.
     */
    setAim(on) {
      on = Boolean(on);
      if (on === aimOn) return;
      aimOn = on;
      cross.hidden = !on;
      layer.classList.toggle("is-aiming", on);
      if (!on && locked()) document.exitPointerLock?.();
    },
    get aiming() {
      return aimOn;
    },
    /** The mouse is the look (the pointer lock is held). */
    get mouseLook() {
      return locked();
    },
    /** The player's crosshair (Settings → Crosshair, P.settings.xhair; null: the game's own). */
    setCrosshair(x) {
      paintXhair(cross, x);
    },
    /** The crosshair over something to hit (combat colours it). */
    setAimHot(on) {
      cross.classList.toggle("hot", Boolean(on));
    },
    /** The 🎯 button shows a lock. */
    setCombatLock(on) {
      kit.querySelector(".meta-cb-lock")?.classList.toggle("on", Boolean(on));
    },
    /** A finger or the mouse is turning the camera right now. */
    get dragging() {
      return pointers.size > 0 && dragged;
    },
    release(why) {
      holds.delete(why);
    },
    /**
     * A mode's own keys (meta/bindings.js `takes`): while when() says so, the world's controls leave these codes alone
     * (and the gamepad's "Pad:…" names above), so the mode's own listener gets them. Returns the way to let them go again.
     */
    claim(id, codes, when = () => true) {
      claims.set(id, { codes: new Set(codes), when });
      return () => claims.delete(id);
    },
    get held() {
      return holds.size > 0;
    },
    /** The world has the controls now: it's up, nothing holds them, no menu or sheet over it. */
    get live() {
      return live() && !modalUp();
    },
    /** The touch Act button says what it does, and shows only when something is near. */
    setAct(label) {
      actBtn.hidden = !label;
      if (label) actBtn.setAttribute("aria-label", label);
    },
    /** The touch F button: what's here from your ride (interact.js's second slot), shown only while there's one. */
    setAlt(label) {
      altBtn.hidden = !label;
      if (label) altBtn.setAttribute("aria-label", label), (altBtn.dataset.tip = `${label} (F)`);
    },
    setAirborne(on) {
      poundBtn.classList.toggle("show", on);
    },
    /** The ⚡ button shows nitro's state: "ready", "active" or "cool", with k (0..1) of the charge or what's left. */
    setNitro(state, k) {
      if (nitroBtn.dataset.state !== state) {
        nitroBtn.dataset.state = state;
        nitroBtn.setAttribute("aria-label", state === "ready" ? "Nitro (ready)" : state === "active" ? "Nitro (on)" : "Nitro (recharging)");
      }
      const v = `${Math.round(k * 100)}%`;
      if (nitroBtn.style.getPropertyValue("--k") !== v) nitroBtn.style.setProperty("--k", v);
    },
    /** In flight the jump button climbs and ⤓ shows to come down (the pound button steps aside). */
    setFlying(on, swim = false, ski = false, zero = false) {
      // swimming (swim.js) uses the same pair: ⤒ held swims up (a tap at the surface hops out), ⤓ held dives;
      // on skis (ski/index.js) ⤒ hops and ⤓ held grabs in the air; weightless (the Holo Moon's Zero-G) ⤒ and ⤓ float
      const mode = ski ? "ski" : swim ? "swim" : on ? "fly" : zero ? "zero" : "";
      if (downBtn.dataset.mode === mode) return;
      downBtn.dataset.mode = mode;
      downBtn.classList.toggle("show", Boolean(mode));
      if (!mode) downBtnHeld = false;
      const zeroNow = mode === "zero";
      downBtn.setAttribute("aria-label", ski ? "Grab (hold in the air)" : swim ? "Dive" : zeroNow ? "Float down" : "Fly down");
      downBtn.dataset.tip = ski ? "Grab: hold in the air (C)" : swim ? "Dive: hold (S or ↓ dives forward and down; C straight down)" : zeroNow ? "Float down: hold (C)" : "Fly down: hold (S or ↓ dives: forward and down)";
      jumpBtn.setAttribute("aria-label", ski ? "Hop" : swim ? "Swim up (at the surface: hop out, or climb out at an edge)" : on ? "Fly up (double-tap to land)" : zeroNow ? "Float up" : "Jump");
      jumpBtn.dataset.tip = ski ? "Hop off the snow: off a lip it's a bigger send (Space)" : swim ? "Hold to swim up; at the surface a tap hops out, twice flies, and at an island's edge climbs out (Space)" : on ? "Hold to fly up; double-tap to stop flying (Space)" : zeroNow ? "Hold to float up; let go and you hover (Space)" : "Jump; again in the air for a double jump; double-tap to fly (Space)";
    },
    dispose() {
      removeEventListener("keydown", onKeyDown, true);
      removeEventListener("keyup", onKeyUp, true);
      removeEventListener("blur", onBlur);
      document.removeEventListener("mousemove", onLook);
      if (locked()) document.exitPointerLock?.();
      kit.remove();
      cross.remove();
    },
  };
}
