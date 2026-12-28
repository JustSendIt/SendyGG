// The page's own screen in VR: a wide curved sheet about two meters in front of you that shows the HUD, the menus and
// every card as the page has them (paint.js), and a pointer from either hand to press them. While you play it follows
// your look lazily and only its words are there (the rest is clear); with a menu open it stands still to be pointed at.
import * as THREE from "three";
import { createPainter, fresh, paint, sum } from "./paint.js";
import { frames } from "./frames.js";
import { answerOf, createKeys, isText, pick, stillTyping } from "./keys.js";
import { pressed } from "./map.js";

const R = 2.3, NEAR = 0.3; // m to the sheet, and how much nearer it comes with a menu up
const WIDE = 1.36, TALL = 0.92; // radians across, and up and down, at most
const TW = 320, TH = 240; // one tile, page pixels
const PRESSABLE = "a[href], button, input, select, textarea, label, summary, [role=button], [role=tab], [role=option], [role=checkbox], [role=switch], [role=menuitem], [onclick], [data-go], [data-act]";
/** Messages that name a key in a sentence: they say your controllers' button instead (words.js phrase). */
const SAYS = ".toast, .ski-pop-label, .cir-pop, .pk-hint, .pk-pop, .quirk-bubble, .meta-surf b, .meta-surf-flash, .ry-drop b, .ry-hint";
/** What the sheet leaves out: the 3D picture itself, what's pinned to things in the world (floats.js), the crosshair (your
 *  hand's own mark stands in), a phone's thumb controls and the headset's own button. */
export const NOT_HERE = ".meta-canvas, .meta-labels, .fun-float, .cb-float, .meta-crosshair, .ry-scope, .vr-enter, script, style, link, template, noscript, .meta-touch, .meta-stick, .sp-pad, .sp-touch, .sf-stickpad, .cl-stickpad, .rc-touch, .pk-touch, .sk-touch, .ry-touch";

export function createScreen() {
  const root = new THREE.Group(), keys = createKeys();
  root.name = "vr-screen";
  const painter = createPainter({ skip: (e) => e === keep.canvas || e.matches(NOT_HERE), clear: (e) => under(e) });
  const keep = { canvas: null };
  /** Part of the page the game's own picture is in: clear, the world shows through it. */
  const under = (e) => Boolean(keep.canvas && e.contains(keep.canvas));
  let W = 0, H = 0, A = 0, tall = 0, k = 1.5, tiles = [], ops = [], scan = null, done = 0, dirty = true, until = 0, seen = -1, queue = [], owed = 0;
  let yaw = 0, eye = 1.5, near = 0, going = false, menu = false, menuAt = 0, placed = false;

  function layout() {
    if (W === innerWidth && H === innerHeight) return;
    for (const t of tiles) t.m.removeFromParent(), t.m.geometry.dispose(), t.m.material.map.dispose(), t.m.material.dispose();
    (W = innerWidth), (H = innerHeight);
    A = Math.min(WIDE, (TALL * W) / H);
    tall = (A * R * H) / W;
    k = Math.max(1, Math.min(2, 1900 / W));
    tiles = [];
    for (let y = 0; y < H; y += TH)
      for (let x = 0; x < W; x += TW) {
        const w = Math.min(TW, W - x), h = Math.min(TH, H - y), c = document.createElement("canvas");
        (c.width = Math.ceil(w * k)), (c.height = Math.ceil(h * k));
        const map = new THREE.CanvasTexture(c);
        (map.colorSpace = THREE.SRGBColorSpace), (map.generateMipmaps = false), (map.minFilter = THREE.LinearFilter), (map.anisotropy = 4);
        const g = new THREE.PlaneGeometry(1, 1, 5, 1), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) at((x + (p.getX(i) + 0.5) * w) / W, (y + (0.5 - p.getY(i)) * h) / H, V), p.setXYZ(i, V.x, V.y, V.z);
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
        (m.renderOrder = 9000), (m.visible = false);
        root.add(m);
        tiles.push({ x, y, w, h, c, g: c.getContext("2d"), m, map, sum: 0, at: 0 });
      }
    dirty = true;
  }
  const V = new THREE.Vector3(), O = new THREE.Vector3(), D = new THREE.Vector3(), Q = new THREE.Quaternion();
  /** A point of the page (0 … 1 each way) on the sheet, in the sheet's own space. */
  function at(u, v, out, r = R) {
    const a = (u - 0.5) * A;
    return out.set(Math.sin(a) * r, (0.5 - v) * tall, -Math.cos(a) * r);
  }

  // when to read the page again: whenever it changes, and a while after (what glides in keeps moving)
  const watch = new MutationObserver((list) => {
    for (const m of list) {
      if (m.target.nodeType === 1 && m.target.closest?.(".meta-labels, .vr-enter")) continue;
      return void ((dirty = true), (until = performance.now() + 450));
    }
  });
  const stir = () => ((dirty = true), (until = performance.now() + 700));

  /** A key's name in a hint, as your controllers have it ("E" → "Right trigger"); back again at the end. */
  let words = null, phrase = null;
  function rename(back = false) {
    for (const k of document.querySelectorAll("kbd:not([data-own])")) {
      if (k._key === undefined || (k.textContent !== k._way && k.textContent !== k._key)) k._key = k.textContent;
      k._way = back ? k._key : words?.(k._key) ?? k._key;
      if (k.textContent !== k._way) k.textContent = k._way;
    }
    // the messages that spell a key in a sentence ("E gets back on"), as you play: always what does it now
    for (const el of document.querySelectorAll(SAYS))
      for (const t of el.childNodes) {
        if (t.nodeType !== 3) continue;
        if (t._key === undefined || (t.data !== t._way && t.data !== t._key)) t._key = t.data;
        t._way = back ? t._key : phrase?.(t._key) ?? t._key;
        if (t.data !== t._way) t.data = t._way;
      }
  }
  /** A few milliseconds of reading and drawing. */
  function work(ms) {
    const t0 = performance.now(), end = t0 + ms;
    layout();
    if (painter.news !== seen) (seen = painter.news), (dirty = true);
    // (what a reading found new is drawn before the page is read again, or half a second goes by; and what waited longest comes
    // first: a page that never stands still would have its last pieces left as they were for good)
    if (!scan && (dirty || t0 < until || ops.some((o) => o.live)) && t0 - done > (owed ? 500 : dirty ? 60 : t0 < until ? 220 : 600)) (dirty = false), rename(), (scan = painter.scan(document.body));
    while (scan && performance.now() < end) {
      let r;
      for (let i = 0; i < 6 && !r?.done; i++) r = scan.next();
      if (!r.done) continue;
      (ops = r.value), (scan = null), (done = performance.now());
      queue = tiles.filter((t) => (t.now = sum(ops, t.x, t.y, t.w, t.h)) !== t.sum).sort((a, b) => a.at - b.at);
      owed = queue.length; // (the small 3D pictures that come in between, grab(), are not counted: some are never still)
    }
    while (queue.length && performance.now() < end) {
      const t = queue.shift();
      if (owed) owed--;
      (t.sum = t.now), (t.at = t0);
      t.m.visible = t.now !== 0;
      if (t.now) paint(t.g, ops, t.x, t.y, t.w, t.h, k), (t.map.needsUpdate = true);
    }
  }

  // the frame round what you point at, and the dot
  const lime = new THREE.MeshBasicMaterial({ color: "#c6f000", transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const frame = new THREE.Mesh(new THREE.BufferGeometry(), lime);
  frame.renderOrder = 9050;
  frame.frustumCulled = false;
  const N = 8, FP = new Float32Array(4 * N * 6 * 3);
  frame.geometry.setAttribute("position", new THREE.BufferAttribute(FP, 3).setUsage(THREE.DynamicDrawUsage));
  root.add(frame);
  const dots = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.013, 20), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    m.renderOrder = 9100;
    m.visible = false;
    root.add(m);
    return m;
  });
  function outline(b) {
    frame.visible = Boolean(b);
    if (!b) return;
    const l = b.left - 3, t = b.top - 3, r = b.right + 3, d = b.bottom + 3, q = 3;
    let n = 0;
    const strip = (x0, y0, x1, y1) => {
      for (let i = 0; i < N; i++) {
        const a = x0 + ((x1 - x0) * i) / N, c = x0 + ((x1 - x0) * (i + 1)) / N;
        for (const [x, y] of [[a, y0], [a, y1], [c, y0], [c, y0], [a, y1], [c, y1]]) at(x / W, y / H, V, R - 0.01), (FP[n++] = V.x), (FP[n++] = V.y), (FP[n++] = V.z);
      }
    };
    strip(l, t, r, t + q), strip(l, d - q, r, d), strip(l, t, l + q, d), strip(r - q, t, r, d);
    frame.geometry.attributes.position.needsUpdate = true;
  }

  // --- the pointer: a hand's ray → the page's own pointer events ----------------------------------------------------------
  const caught = new Map(); // a pointer that an element holds (setPointerCapture)
  const real = {};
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
  // own: whose the trigger is while it's held: whoever had it as it was pressed ("page", or "game")
  const P = [0, 1].map((i) => ({ i, on: false, x: 0, y: 0, el: null, down: null, was: false, own: null, a: null, row: null, snap: "", range: null, moved: 0, over: null, at: 0 }));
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
  const target = (el) => el?.closest?.(PRESSABLE) ?? (el && getComputedStyle(el).cursor === "pointer" ? el : null);

  /**
   * One hand: its ray (in the rig's space), its trigger and stick. Sets h.ui while its trigger is the page's (h.worn: it's on
   * the wrist's ☰, which counts as the page), h.game while it's held in the game. pulse(h, k): a tick.
   */
  function point(p, h, may, dt, pulse, slow = false) {
    if (!h.a) p.a = null;
    else p.a ??= menu && !h.worn; // (an A pressed before the menu came up is no press in it)
    const now = pressed(Math.max(h.trigger, menu && p.a ? 1 : 0), p.was); // (in a menu A presses too)
    const dot = dots[p.i];
    dot.visible = false;
    let hit = null, far = 2;
    if (h.on && h.aim && may) {
      // (the sheet and your hands are both in the rig's space)
      O.copy(h.aim.o).sub(root.position).applyQuaternion(Q.copy(root.quaternion).invert()), D.copy(h.aim.d).applyQuaternion(Q);
      // where the ray leaves the round sheet
      const a = D.x * D.x + D.z * D.z, b = O.x * D.x + O.z * D.z, c = O.x * O.x + O.z * O.z - R * R, q = b * b - a * c;
      if (a > 1e-6 && q > 0) {
        const t = (far = (-b + Math.sqrt(q)) / a);
        V.copy(O).addScaledVector(D, t);
        const u = Math.atan2(V.x, -V.z) / A + 0.5, v = 0.5 - V.y / tall;
        if (t > 0 && u > 0 && u < 1 && v > 0 && v < 1) hit = { x: u * W, y: v * H };
      }
    }
    let el = null;
    if (hit) (p.x = hit.x), (p.y = hit.y);
    // (what began in the game stays the game's: a swing, a held gas or a sight never breaks off over a button)
    if (hit && !h.worn && !(p.was && p.own === "game")) el = document.elementFromPoint(hit.x, hit.y);
    if (el && under(el) && !menu) el = null;
    let it = target(el);
    // (a hand with a sword in it: a button takes it once it has pointed there a moment, never as it sweeps by)
    if (it !== p.over) (p.over = it), (p.at = performance.now());
    if (slow && !menu && it && !p.was && it !== p.el && performance.now() - p.at < 160) it = el = null;
    const on = menu ? el : it; // (in play only what can be pressed takes the trigger: a clear bar or a score never does)
    if (now && !p.was) p.own = on || h.worn ? "page" : "game";
    else if (!now && !p.was) p.own = null;
    h.game = now && p.own === "game";
    const used = !h.game && (Boolean(p.down) || Boolean(it) || (menu && Boolean(hit)));
    h.ui = used || (!h.game && (Boolean(h.worn) || p.own === "page"));
    if (used && hit) at(p.x / W, p.y / H, dot.position, R - 0.02), (dot.rotation.y = -(p.x / W - 0.5) * A), (dot.visible = true), dot.scale.setScalar(it ? 1.25 : 0.8), (h.reach = far);
    // over a new thing: the page's own hover, and a tick in your hand
    if (it !== p.el) {
      off(p);
      p.el = it;
      if (it) fire(it, "pointerover", p), fire(it, "pointerenter", p), fire(it, "mouseover", p), fire(it, "mouseenter", p), pulse(h, 0.12);
      stir();
    }
    if (now && !p.was && on) {
      p.down = el;
      p.moved = 0;
      pulse(h, 0.5);
      const box = el.closest?.("input, textarea, select, button, a, [tabindex]");
      const ok = fire(el, "pointerdown", p) && fire(el, "mousedown", p);
      if (box && ok && !box.closest(".vr-keys")) pick(box);
      p.range = el.matches?.("input[type=range]:enabled") ? el : null;
    }
    if (p.down) {
      const to = caught.get(990 + p.i) ?? el ?? p.down;
      if (hit) fire(to, "pointermove", p), fire(to, "mousemove", p), p.range && slide(p);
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
  function press(el, p) {
    if (el.disabled) return;
    if (el.matches("select")) return void keys.choose(el);
    const to = answerOf(() => fire(el, "click", p)), field = el.matches("input, textarea") ? el : el.matches("label") ? el.control : to;
    if (isText(field)) pick(field), keys.open(field);
  }

  /**
   * Whether that's part of a card with something to press: not a clear sheet a game lays over its picture, nor a board
   * that only shows (bowling's scores), which never take the controls from your hands.
   */
  const solid = (e) => {
    let card = null;
    for (; e && e !== document.body && !under(e); e = e.parentElement) {
      const cs = getComputedStyle(e), a = /rgba\(.*,\s*([\d.]+)\)/.exec(cs.backgroundColor);
      if (cs.backgroundImage !== "none" || (cs.backgroundColor !== "transparent" && (!a || +a[1] > 0.12)) || e.matches("img, video, canvas, button, input, select")) card = e;
    }
    return Boolean(card && (card.matches(PRESSABLE) || card.querySelector(PRESSABLE)));
  };
  /** A page to read, longer than the picture (the White Paper): your stick scrolls it wherever you point. */
  const long = () => {
    const page = document.scrollingElement;
    return Boolean(page && page.scrollHeight > page.clientHeight + 2 && ![page, document.body].some((e) => /hidden|clip/.test(getComputedStyle(e).overflowY)));
  };
  /** Is a menu up: something of the page's own over the middle of the picture? */
  function menuUp(now) {
    if (now - menuAt < 180) return menu;
    menuAt = now;
    let n = 0;
    const read = long();
    for (const [u, v] of [[0.5, 0.5], [0.38, 0.45], [0.62, 0.45], [0.5, 0.34], [0.5, 0.66]]) {
      const e = document.elementFromPoint(W * u, H * v);
      if (e && !under(e) && !e.closest(".bc-how") && (read || solid(e))) n++; // (a how-to card over a game that goes on is no menu)
    }
    return (menu = n >= 3 || Boolean(document.querySelector(".cit-dialog"))); // (the Sendlands' talk box sits low: it's one all the same)
  }

  return {
    root,
    keys,
    get menu() {
      return menu;
    },
    /** Where a point of the page (px) hangs in the room (the playtests' pointing). */
    where: (x, y) => at(x / W, y / H, new THREE.Vector3(), R).applyQuaternion(root.quaternion).add(root.position).toArray(),
    /** Is your main hand's stick moving a list now (then it doesn't turn you). */
    get scrolls() {
      return Boolean(P[0].row);
    },
    get stats() {
      return { tiles: tiles.length, shown: tiles.filter((t) => t.m.visible).length, ops: ops.length, menu, W, H, k };
    },
    /** The game's own canvas (null: a page with none, all of it is the screen's). */
    set canvas(el) {
      if (el !== keep.canvas) (keep.canvas = el ?? null), stir();
    },
    /** (label) → a control's name, or null: what a hint's keys are called now. */
    set phrase(fn) {
      phrase = fn;
    },
    set words(fn) {
      words = fn;
    },
    start() {
      patch(true);
      watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      dirty = true;
      placed = false;
    },
    stop() {
      rename(true);
      patch(false);
      watch.disconnect();
      keys.close();
      for (const p of P) loose(p, null), off(p), (p.el = p.down = p.range = p.own = p.a = p.over = null);
      outline(null);
    },
    stir,
    /** The page has just had its frame: its own small 3D pictures (your Sendling on the launch pad) are taken now. */
    grab(now) {
      const a = painter.grab(now);
      if (!a) return;
      for (const o of ops) if (o.art === a) o.sig = fresh(o);
      for (const t of tiles) if ((t.now = sum(ops, t.x, t.y, t.w, t.h)) !== t.sum && !queue.includes(t)) queue.push(t);
    },
    /** Straight ahead again. */
    recenter() {
      placed = false;
    },
    /**
     * Each frame. head: { p, yaw } in the rig's space; hands: [main, off]; aiming: the main hand is a weapon now (then
     * only the other one presses what's on the page, unless a menu is up); slow: it's a sword, and a button it stays on
     * is pressed. ms: what it may take for itself.
     */
    update(dt, head, hands, { aiming = false, slow = false, ms = 2, pulse = () => {} } = {}) {
      const now = performance.now();
      layout(), stillTyping();
      const was = menu;
      if (menuUp(now) && !was) going = true; // (a menu comes up straight ahead of you, wherever you've turned meanwhile)
      const d = Math.atan2(Math.sin(head.yaw - yaw), Math.cos(head.yaw - yaw)), far = menu ? 0.95 : 0.4;
      if (!placed) (yaw = head.yaw), (eye = head.p.y), (placed = true);
      else {
        if (Math.abs(d) > far) going = true;
        if (going) (yaw += d * Math.min(1, dt * 5)), Math.abs(d) < 0.06 && (going = false);
        eye += (head.p.y - eye) * Math.min(1, dt * (menu ? 0.5 : 3));
      }
      // (a menu comes a step nearer, so its words are easy to read; as you play the sheet stands back, all of it in view)
      near += ((menu ? NEAR : 0) - near) * Math.min(1, dt * 9);
      root.position.set(head.p.x + Math.sin(yaw) * near, eye - 0.1, head.p.z + Math.cos(yaw) * near);
      root.rotation.y = yaw;
      root.updateMatrixWorld(true);
      const a = point(P[0], hands[0], menu || !aiming || slow, dt, pulse, slow), b = point(P[1], hands[1], true, dt, pulse), it = a ?? b;
      outline(it?.isConnected ? it.getBoundingClientRect() : null);
      work(ms);
    },
  };
}
