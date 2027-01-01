// A hand on the page, in VR: its ray, or its fingertip, on whatever of the page hangs in the room (a menu's sheet, a sign,
// the hologram on your wrist) → the page's own pointer events there, so every button works as it does under a mouse. Here
// too: the frame round what you point at, the dot, and the stick that scrolls a list.
import * as THREE from "three";
import { frames } from "./frames.js";
import { answerOf, isText, pick } from "./keys.js";
import { pressed } from "./map.js";

/** What of a page is pressed. */
export const PRESSABLE = "a[href], button, input, select, textarea, label, summary, [role=button], [role=tab], [role=option], [role=checkbox], [role=switch], [role=menuitem], [onclick], [data-go], [data-act]";
const REST = 160; // ms a hand that holds a weapon stays on a button before that takes its trigger
export const target = (el) => el?.closest?.(PRESSABLE) ?? (el && getComputedStyle(el).cursor === "pointer" ? el : null);

/**
 * keys: the keyboard and the lists (keys.js); stir(): the page is about to look different.
 * What a hand can point at is a face: { whole: anywhere on it takes the trigger, not only a button; hit(h) → { x, y: the
 * page's pixel, far: m along the ray, tip: m its fingertip is in front of it, if that's what is there } or null; el(hit) →
 * what of the page is there, or null; at(hit, x, y, lift, out): a pixel's place in the rig's space; turn(hit, x, q): which
 * way it faces there }.
 */
export function createPointer({ keys, stir }) {
  const root = new THREE.Group();
  root.name = "vr-pointer";
  const V = new THREE.Vector3();

  // the frame round what you point at, and the dots
  const lime = new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true });
  const frame = new THREE.Mesh(new THREE.BufferGeometry(), lime);
  (frame.renderOrder = 9050), (frame.frustumCulled = false), (frame.visible = false);
  const N = 8, FP = new Float32Array(4 * N * 6 * 3);
  frame.geometry.setAttribute("position", new THREE.BufferAttribute(FP, 3).setUsage(THREE.DynamicDrawUsage));
  root.add(frame);
  const dots = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    (m.renderOrder = 9100), (m.visible = false);
    root.add(m);
    return m;
  });
  /** The frame, round an element where it hangs (p: the hand that points at it); null: none. */
  function outline(p) {
    const el = p?.el;
    frame.visible = Boolean(el?.isConnected && p.face && p.hit);
    if (!frame.visible) return;
    const b = el.getBoundingClientRect(), l = b.left - 3, t = b.top - 3, r = b.right + 3, d = b.bottom + 3, q = 3;
    let n = 0;
    const strip = (x0, y0, x1, y1) => {
      for (let i = 0; i < N; i++) {
        const a = x0 + ((x1 - x0) * i) / N, c = x0 + ((x1 - x0) * (i + 1)) / N;
        for (const [x, y] of [[a, y0], [a, y1], [c, y0], [c, y0], [a, y1], [c, y1]]) p.face.at(p.hit, x, y, 0.002, V), (FP[n++] = V.x), (FP[n++] = V.y), (FP[n++] = V.z);
      }
    };
    strip(l, t, r, t + q), strip(l, d - q, r, d), strip(l, t, l + q, d), strip(r - q, t, r, d);
    frame.geometry.attributes.position.needsUpdate = true;
  }

  const caught = new Map(); // a pointer that an element holds (setPointerCapture)
  const real = {};
  let pressedAt = 0;
  function patch(on) {
    const E = Element.prototype;
    if (on && !real.set) {
      (real.set = E.setPointerCapture), (real.let = E.releasePointerCapture), (real.has = E.hasPointerCapture);
      E.setPointerCapture = function (id) { return id >= 990 && id < 992 ? void caught.set(id, this) : real.set.call(this, id); };
      E.releasePointerCapture = function (id) { return id >= 990 && id < 992 ? void caught.delete(id) : real.let.call(this, id); };
      E.hasPointerCapture = function (id) { return id >= 990 && id < 992 ? caught.get(id) === this : real.has.call(this, id); };
    } else if (!on && real.set) {
      (E.setPointerCapture = real.set), (E.releasePointerCapture = real.let), (E.hasPointerCapture = real.has);
      real.set = null;
      caught.clear();
    }
  }
  // own: whose the trigger is while it's held: whoever had it as it was pressed ("page", or "game"); poke: the fingertip is
  // through what it touches; at: since when it's been over that
  const P = [0, 1].map((i) => ({ i, x: 0, y: 0, el: null, face: null, hit: null, down: null, was: false, own: null, a: null, poke: false, near: 1, row: null, snap: "", range: null, over: null, at: 0 }));
  /** A row that snaps to its cards would spring back at each small step: not while your stick moves it. */
  function loose(p, e) {
    if (p.row === e) return;
    if (p.row) p.row.style.scrollSnapType = p.snap;
    p.row = e;
    if (e) (p.snap = e.style.scrollSnapType), (e.style.scrollSnapType = "none");
  }
  function fire(el, type, p) {
    const C = type.startsWith("pointer") ? PointerEvent : MouseEvent;
    return el.dispatchEvent(new C(type, { bubbles: !/enter|leave/.test(type), cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, button: 0, buttons: p.down ? 1 : 0, pointerId: 990 + p.i, pointerType: "mouse", isPrimary: true, detail: 1 }));
  }
  const slide = (p) => {
    const e = p.range, b = e.getBoundingClientRect(), lo = +e.min || 0, hi = e.max === "" ? 100 : +e.max, step = e.step === "any" ? 0 : +e.step || 1, u = Math.max(0, Math.min(1, (p.x - b.left - 9) / Math.max(1, b.width - 18)));
    let v = lo + u * (hi - lo);
    if (step) v = lo + Math.round((v - lo) / step) * step;
    if (String(+v.toFixed(6)) !== e.value) (e.value = String(+v.toFixed(6))), e.dispatchEvent(new Event("input", { bubbles: true }));
  };
  /** No longer over what it was over (a tip there goes). */
  const off = (p) => p.el && (p.el.isConnected ? 0 : (p.el = document.body), fire(p.el, "pointerout", p), fire(p.el, "pointerleave", p), fire(p.el, "mouseout", p), fire(p.el, "mouseleave", p));
  function press(el, p) {
    if (el.disabled) return;
    if (el.matches("select")) return void keys.choose(el);
    const to = answerOf(() => fire(el, "click", p)), field = el.matches("input, textarea") ? el : el.matches("label") ? el.control : to;
    if (isText(field)) pick(field), keys.open(field);
  }

  /**
   * One hand (0: the main one), this frame: its trigger and stick on what it points at. Sets h.ui while its trigger is the
   * page's (h.worn: it's on the wrist's ☰, which counts as the page), h.game while it's held in the game, h.touch while its
   * fingertip is on something. faces: what's there to point at, the nearest first. menu: a menu is up (A presses too, and
   * the stick scrolls whatever is there); slow: it holds a weapon; feel(h, name): what your hand feels of it.
   */
  function point(i, h, faces, { menu = false, slow = false, dt = 0, feel = () => {} } = {}) {
    const p = P[i], dot = dots[i], t = performance.now();
    if (!h.a) p.a = null;
    else p.a ??= menu && !h.worn; // (an A pressed before the menu came up is no press in it)
    dot.visible = false;
    // (what began in the game stays the game's: a swing, a held gas or a sight never breaks off over a button; what began on
    // the page stays there)
    let hit = null, face = null, el = null;
    if (h.on && h.aim && !h.worn && !(p.was && p.own === "game")) {
      for (const f of p.down ? [p.face] : faces) {
        const g = f.hit(h), e = g && f.el(g);
        if (!g || !(e || f.whole)) continue;
        (hit = g), (face = f), (el = e);
        break;
      }
    }
    if (hit) (p.x = hit.x), (p.y = hit.y), (p.face = face), (p.hit = hit);
    // (a finger through it presses it, once it has come from in front: never a hand on its way back out)
    const near = hit?.tip ?? 1, poked = p.poke;
    p.poke = near < (poked ? 0.008 : 0) && (poked || (p.near >= 0 && near > -0.045));
    (p.near = near), (h.through = p.poke);
    const now = p.poke || pressed(Math.max(h.trigger, menu && p.a ? 1 : 0), p.was && !poked);
    let it = target(el);
    // (a hand with a weapon in it: a button takes it once it has pointed there a moment, never as it sweeps by)
    if (it !== p.over) (p.over = it), (p.at = t);
    if (slow && !face?.whole && it && !p.poke && !p.was && it !== p.el && t - p.at < REST) it = null;
    const takes = Boolean(hit && (face.whole || it)); // (in play only what can be pressed takes the trigger: a clear bar or a score never does)
    if (now && !p.was) p.own = takes || h.worn ? "page" : "game";
    else if (!now && !p.was) p.own = null;
    h.game = now && p.own === "game";
    const used = !h.game && (Boolean(p.down) || takes);
    h.ui = used || (!h.game && (Boolean(h.worn) || p.own === "page"));
    h.touch = Boolean(used && hit?.tip != null);
    if (used && hit) face.at(hit, p.x, p.y, 0.004, dot.position), face.turn(hit, p.x, dot.quaternion), (dot.visible = true), dot.scale.setScalar(0.0055 * Math.min(2.4, Math.max(0.7, hit.far)) * (it ? 1.25 : 0.8)), (h.reach = hit.far);
    // over a new thing: the page's own hover, and a tick in your hand
    if (it !== p.el) {
      off(p);
      p.el = it;
      if (it) fire(it, "pointerover", p), fire(it, "pointerenter", p), fire(it, "mouseover", p), fire(it, "mouseenter", p), feel(h, "over");
      stir();
    }
    const on = face?.whole ? el : it;
    if (now && !p.was && takes) feel(h, it ? (it.disabled ? "no" : "press") : "tap"), (pressedAt = t);
    if (now && !p.was && on) {
      p.down = el;
      const box = el.closest?.("input, textarea, select, button, a, [tabindex]");
      const ok = fire(el, "pointerdown", p) && fire(el, "mousedown", p);
      if (box && ok && !box.closest(".vr-keys")) pick(box);
      p.range = el.matches?.("input[type=range]:enabled") ? el : null;
      // (a touch is a press at once: a finger that goes on through has nothing to let go of. But a slider, or a map, is held)
      if (p.poke && it && !p.range && !caught.has(990 + p.i)) fire(el, "pointerup", p), fire(el, "mouseup", p), press(it, p), (p.down = null), stir();
    }
    if (p.down) {
      const to = caught.get(990 + p.i) ?? el ?? p.down;
      if (hit) {
        fire(to, "pointermove", p), fire(to, "mousemove", p);
        if (p.range) {
          const was = p.range.value;
          slide(p);
          if (p.range.value !== was) feel(h, "slide");
        }
      }
      if (!now) {
        const was = p.down;
        fire(to, "pointerup", p), fire(to, "mouseup", p);
        if (p.range) p.range.dispatchEvent(new Event("change", { bubbles: true }));
        else if (el && (el === was || was.contains(el) || el.contains(was) || target(el) === target(was))) press(target(was) ?? was, p);
        caught.delete(990 + p.i);
        p.down = p.range = null;
        stir();
      }
    } else if (el && it) fire(it, "pointermove", p);
    p.was = now;
    if (!hit && !p.down) p.hit = null;
    // the stick scrolls what you point at
    const side = Math.abs(h.x) > Math.abs(h.y), push = side ? h.x : h.y;
    if (!used || Math.abs(push) <= 0.2) loose(p, null);
    if (used && el && Math.abs(push) > 0.2 && (menu || !side)) {
      const page = document.scrollingElement;
      for (let e = el; e; e = e.parentElement) {
        // (up and down, or along a row that runs off its side; the page itself last, where it's longer than the picture)
        if (side ? e.scrollWidth <= e.clientWidth + 2 : e.scrollHeight <= e.clientHeight + 2) continue;
        const flow = getComputedStyle(e)[side ? "overflowX" : "overflowY"];
        if (e === page ? flow === "hidden" : e === document.body || !/auto|scroll/.test(flow)) continue;
        loose(p, e);
        e[side ? "scrollLeft" : "scrollTop"] += push * 900 * dt;
        if (frames.quiet) e.dispatchEvent(new Event("scroll")); // (the browser says so only with a frame of its own)
        stir();
        break;
      }
    }
    return it;
  }

  return {
    root,
    point,
    /** The frame goes round what the main hand points at, else the other. */
    frame: () => outline(P.find((p) => p.el && p.hit) ?? null),
    /** Is your main hand's stick moving a list now (then it doesn't turn you). */
    get scrolls() {
      return Boolean(P[0].row);
    },
    /** Which face a hand is on or holds something of now (0: the main one), or null. */
    on: (i) => (P[i].down || P[i].hit ? P[i].face : null),
    /** When a hand last pressed something (ms). */
    get pressedAt() {
      return pressedAt;
    },
    start: () => patch(true),
    stop() {
      patch(false);
      for (const p of P) loose(p, null), off(p), (p.el = p.down = p.range = p.own = p.a = p.over = p.face = p.hit = null), (p.was = p.poke = false);
      outline(null);
      for (const d of dots) d.visible = false;
    },
  };
}
