// The page in VR. With a menu up, or on a page with nothing in 3D, all of it hangs before you on a wide curved sheet, about
// two meters off, that stands still to be read and pointed at. While you play nothing hangs in front of you but a sign in
// the moment it's news, and that stands where you looked as it came (bits.js); everything else a screen shows round its
// edges is the hologram on your wrist, open while you want it (holo.js). None of it moves along with your look.
import * as THREE from "three";
import { createBits, visible } from "./bits.js";
import { createHolo } from "./holo.js";
import { createKeys, stillTyping } from "./keys.js";
import { createPainter, fresh, paint, sum } from "./paint.js";
import { CARD, LOW, NOT_HERE, PINNED, SIGNS, STAYS, VEILS, any, bare } from "./pieces.js";
import { PRESSABLE, createPointer } from "./pointer.js";
import { SEE } from "./see.js";
import { createStand } from "./stand.js";

const R = 2.3, NEAR = 0.3, DOWN = 0.1; // m to the sheet, how much nearer it stands with a menu up, and how much under your eyes
const WIDE = 1.36, TALL = 0.92; // radians across, and up and down, at most
const TW = 320, TH = 240; // one tile, page pixels
/** Messages that name a key in a sentence: they say your controllers' button instead (words.js phrase). */
const SAYS = ".toast, .bc-lu-hint, .cel-hint, .ski-pop-label, .cir-pop, .pk-hint, .pk-pop, .quirk-bubble, .meta-surf b, .meta-surf-flash, .ry-drop b, .ry-hint";
const GONE = any(NOT_HERE, VEILS, PINNED.map(bare)), MENU = any(LOW);
/** What VR itself puts up, over a loading screen too: the Actions card, "Still playing?", the keyboard, a message. */
const OURS = ".vr-acts, .vr-still, .vr-keys, .vr-list, #toast-zone";
/** Cards and signs over a game that goes on: however much of the middle they take, no menu. */
const CARDS = any(SIGNS, STAYS.filter((s) => s !== CARD));

/** feel(h, name): what a hand feels of what it does on the page (h: null, the one with the wrist). begins(): something may have begun to move on the page (quiet.js). */
export function createScreen({ feel = () => {}, begins = () => {} } = {}) {
  const root = new THREE.Group(), sheet = new THREE.Group(), keys = createKeys(), painter = createPainter(), keep = { canvas: null };
  root.name = "vr-screen";
  /** Part of the page the game's own picture is in: clear, the world shows through it. */
  const under = (e) => Boolean(keep.canvas && e.contains(keep.canvas));
  const RULES = { skip: (e) => e === keep.canvas || e.matches(GONE), clear: under };
  /** Of a page that's still loading, only its loading screen (it stands beside the body, not in it), and what's ours. */
  const COVERED = { skip: (e) => (e.parentElement === document.body && !e.matches(OURS)) || RULES.skip(e), clear: (e) => e === document.body || under(e) };
  function* read() {
    const veil = SEE.room ? document.querySelector(".sl-load:not(.held)") : null;
    return veil ? [...(yield* painter.scan(veil, RULES)), ...(yield* painter.scan(document.body, COVERED))] : yield* painter.scan(document.body, RULES);
  }
  let W = 0, H = 0, A = 0, tall = 0, k = 1.5, tiles = [], ops = [], scan = null, done = 0, dirty = true, until = 0, seen = -1, queue = [], owed = 0;
  let menu = false, menuAt = 0, whole = false, hurry = 0, looked = 0, often = 1;
  const stir = () => ((dirty = true), (until = performance.now() + 700), holo.stir(), bits.touch(), begins());
  const UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), O = new THREE.Vector3(), D = new THREE.Vector3(), Q = new THREE.Quaternion(), LID = new THREE.Vector3();
  const holo = createHolo({ painter, stir, rename: () => rename() }), bits = createBits({ painter, rename: (el) => rename(el), tell: () => feel(null, "told") }), pointer = createPointer({ keys, stir });
  root.add(sheet, bits.root, holo.root, pointer.root);
  const ARM = { at: new THREE.Vector3(), up: new THREE.Vector3(), top: 0 };
  /** Your other hand, as you see it: up is square to your look there, and what stands over it clears all of the mitten. */
  function arm(at, tip, head) {
    D.copy(at).sub(head.p).normalize();
    // (looked straight down at, up is ahead of you)
    ARM.up.set(0, 0, -0.15).applyQuaternion(head.q).setY(0).add(UP), ARM.up.addScaledVector(D, -ARM.up.dot(D)).normalize();
    (ARM.top = Math.max(0.02, Math.min(0.13, V.copy(tip).sub(at).dot(ARM.up))) + 0.045), ARM.at.copy(at);
    return ARM;
  }

  function scrap() {
    for (const t of tiles) t.m.removeFromParent(), t.m.geometry.dispose(), t.map.dispose(), t.m.material.dispose();
    (tiles = []), (queue = []);
  }
  function layout() {
    if (W === innerWidth && H === innerHeight) return;
    scrap();
    (W = innerWidth), (H = innerHeight);
    A = Math.min(WIDE, (TALL * W) / H);
    tall = (A * R * H) / W;
    k = Math.max(1, Math.min(2, 1900 / W));
    stand.m = (A * R) / W;
    for (let y = 0; y < H; y += TH)
      for (let x = 0; x < W; x += TW) {
        const w = Math.min(TW, W - x), h = Math.min(TH, H - y), c = document.createElement("canvas");
        (c.width = Math.ceil(w * k)), (c.height = Math.ceil(h * k));
        const map = new THREE.CanvasTexture(c);
        (map.colorSpace = THREE.SRGBColorSpace), (map.generateMipmaps = false), (map.minFilter = THREE.LinearFilter), (map.anisotropy = 4);
        const g = new THREE.PlaneGeometry(1, 1, 5, 1), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) at((x + (p.getX(i) + 0.5) * w) / W, (y + (0.5 - p.getY(i)) * h) / H, V), p.setXYZ(i, V.x, V.y, V.z);
        g.computeBoundingSphere();
        // (one pass: what's see-through from both sides three.js draws twice, and looks its shader up each time. Nothing of a sheet
        // is behind itself)
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }));
        (m.renderOrder = 9000), (m.visible = false);
        sheet.add(m);
        tiles.push({ x, y, w, h, c, g: c.getContext("2d"), m, map, sum: 0, at: 0 });
      }
    dirty = true;
  }
  /** A point of the page (0 … 1 each way) on the sheet, in the sheet's own space. */
  function at(u, v, out, r = R) {
    const a = (u - 0.5) * A;
    return out.set(Math.sin(a) * r, (0.5 - v) * tall, -Math.cos(a) * r);
  }
  /** Where a sign hangs: at its own place on the sheet, the rest of which isn't there. */
  const stand = {
    m: 0.002, // meters to a pixel
    at(x, y, p, q) {
      at(x / W, y / H, p).applyQuaternion(sheet.quaternion).add(sheet.position);
      q.setFromAxisAngle(UP, -(x / W - 0.5) * A).premultiply(sheet.quaternion);
    },
  };

  // where it stands: before you as it comes up, and there it stays (stand.js). A sign comes where you look, up or down too; a
  // menu level, but for somebody who lies back
  const spot = createStand(sheet);
  const place = (head) => spot.place(head, { tip: whole ? Math.min(0.9, Math.max(0, head.pitch - 0.5)) : Math.max(-0.6, Math.min(0.6, head.pitch * 0.7)), near: whole ? NEAR : 0, down: DOWN });

  // when to read the page again: whenever it changes, and a while after (what glides in keeps moving)
  const watch = new MutationObserver((list) => {
    let news = false, last = null, more = false;
    for (const m of list) {
      if (m.type === "attributes" && m.target.getAttribute(m.attributeName) === m.oldValue) continue; // (set to what it was)
      if (m.type === "childList") {
        for (const n of m.addedNodes) if (n.nodeType === 1) bits.add(n), (more = true);
      } else if (m.attributeName === "class") bits.add(m.target, { alone: true }), (more = true);
      else if (m.type === "attributes" && m.attributeName !== "style") more = true;
      if (m.target !== last) bits.touch((last = m.target));
      if (!news && !(m.target.nodeType === 1 && m.target.closest?.(".meta-labels, .vr-enter"))) news = true;
    }
    if (news) (dirty = true), (until = performance.now() + 450), holo.stir();
    if (more) begins(); // (a number that counts, a bar that grows, a name that follows somebody: nothing begins with those)
  });

  /** A key's name in a hint, as your controllers have it ("E" → "Right trigger"); back again at the end. */
  let words = null, phrase = null;
  function rename(top = document, back = false) {
    for (const k of top.querySelectorAll("kbd:not([data-own])")) {
      if (k._key === undefined || (k.textContent !== k._way && k.textContent !== k._key)) k._key = k.textContent;
      k._way = back ? k._key : words?.(k._key) ?? k._key;
      if (k.textContent !== k._way) k.textContent = k._way;
    }
    // the messages that spell a key in a sentence ("E gets back on"), as you play: always what does it now
    for (const el of [...(top.matches?.(SAYS) ? [top] : []), ...top.querySelectorAll(SAYS)])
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
    if (!scan && (dirty || t0 < until || ops.some((o) => o.live)) && t0 - done > (owed ? 500 : dirty ? 60 : t0 < until ? 220 : 600) * often) (dirty = false), rename(), (scan = read());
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
  /** The whole page before you, or none of it. (What's on the sheet from the last time is old: each part shows once it's drawn anew.) */
  function all(on, now) {
    whole = on;
    for (const t of tiles) (t.m.visible = false), (t.sum = 0);
    (scan = null), (queue = []), (owed = 0), (ops = []), (done = -1e9), (dirty = true), (hurry = on ? now + 500 : 0), spot.again();
    if (on) bits.hide();
  }

  // --- what your hands can point at of it (pointer.js) ----------------------------------------------------------------------
  const face = {
    whole: true,
    hit(h) {
      // (the sheet and your hands are both in the rig's space)
      O.copy(h.aim.o).sub(sheet.position).applyQuaternion(Q.copy(sheet.quaternion).invert()), D.copy(h.aim.d).applyQuaternion(Q);
      // where the ray leaves the round sheet
      const a = D.x * D.x + D.z * D.z, b = O.x * D.x + O.z * D.z, c = O.x * O.x + O.z * O.z - R * R, q = b * b - a * c;
      if (!(a > 1e-6 && q > 0)) return null;
      const far = (-b + Math.sqrt(q)) / a;
      V.copy(O).addScaledVector(D, far);
      const u = Math.atan2(V.x, -V.z) / A + 0.5, v = 0.5 - V.y / tall;
      return far > 0 && u > 0 && u < 1 && v > 0 && v < 1 ? { x: u * W, y: v * H, far, tip: null } : null;
    },
    el(g) {
      const e = document.elementFromPoint(g.x, g.y);
      return e && under(e) && !menu ? null : e;
    },
    at: (_, x, y, lift, out) => at(x / W, y / H, out, R - lift).applyQuaternion(sheet.quaternion).add(sheet.position),
    turn: (_, x, q) => q.setFromAxisAngle(UP, -(x / W - 0.5) * A).premultiply(sheet.quaternion),
  };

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
    if (now - menuAt < 180 * often) return menu;
    menuAt = now;
    let n = 0;
    const read = long();
    for (const [u, v] of [[0.5, 0.5], [0.38, 0.45], [0.62, 0.45], [0.5, 0.34], [0.5, 0.66]]) {
      const e = document.elementFromPoint(W * u, H * v);
      if (e && !under(e) && !e.closest(CARDS) && (read || solid(e))) n++;
    }
    return (menu = n >= 3 || [...document.querySelectorAll(MENU)].some(visible)); // (the Sendlands' talk box sits low: it's one all the same)
  }

  return {
    root,
    keys,
    holo,
    /** A hint's keys by your controllers' names, in that element. */
    rename,
    get menu() {
      return menu;
    },
    /** Something to read is there: the picture is drawn sharp to its edges. */
    get reads() {
      return whole || holo.open;
    },
    /** Where a point of the page (px) hangs in the room (the playtests' pointing). */
    where(x, y) {
      const p = whole ? null : holo.where(x, y) ?? bits.where(x, y);
      return (p ?? face.at(null, x, y, 0, new THREE.Vector3())).toArray();
    },
    /** Is your main hand's stick moving a list now (then it doesn't turn you). */
    get scrolls() {
      return pointer.scrolls;
    },
    get stats() {
      return { tiles: tiles.length, shown: tiles.filter((t) => t.m.visible).length, ops: ops.length, menu, whole, W, H, k, bits: bits.list, holo: holo.stats };
    },
    /** The game's own canvas (null: a page with none, all of it is the screen's). */
    set canvas(el) {
      if (el !== keep.canvas) (keep.canvas = holo.canvas = el ?? null), stir();
    },
    /** (label) → a control's name, or null: what a hint's keys are called now. */
    set phrase(fn) {
      phrase = fn;
    },
    set words(fn) {
      words = fn;
    },
    start() {
      pointer.start();
      watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
      bits.add(document.body, { first: true });
      dirty = true;
      spot.again();
    },
    stop() {
      rename(document, true);
      watch.disconnect();
      pointer.stop();
      keys.close();
      bits.stop(), holo.stop(), scrap();
    },
    stir,
    /** The page has just had its frame: its own small 3D pictures (your Sendling on the launch pad) are taken now. */
    grab(now) {
      const a = painter.grab(now);
      if (!a) return;
      if (!whole) return void holo.grabbed(a);
      for (const o of ops) if (o.art === a) o.sig = fresh(o);
      for (const t of tiles) if ((t.now = sum(ops, t.x, t.y, t.w, t.h)) !== t.sum && !queue.includes(t)) queue.push(t);
    },
    /** Straight ahead again. */
    recenter() {
      spot.again(), holo.recenter();
    },
    /** The stick has turned the room by that (view.js turn): what stands in it stays where it was in the world. */
    turned(m) {
      spot.turn(m), holo.turned(m);
    },
    /**
     * Each frame. head: { p, q, yaw, pitch } in the rig's space; main, off: your hands, side: 1 if the main one is your right;
     * wrist: the ☰'s place on the other one, or null, glance: you're looking at it, and it at you; page: the page is all
     * there is to see (no game, or one still loading, or the Actions card is up); slow: there's a weapon in your main
     * hand, and only a button it stays on is pressed. rare: there's nothing on it but how far a place has come, so now and
     * then will do. ms: what it may take for itself.
     */
    update(dt, head, { main, off, side = 1, wrist = null, glance = false, page = false, slow = false, rare = false, ms = 2 }) {
      const now = performance.now();
      often = rare ? 4 : 1;
      layout(), stillTyping();
      const was = menu, on = menuUp(now) || page || !keep.canvas;
      if (on !== whole) all(on, now);
      if (now - looked > 5000) (looked = now), bits.add(document.body);
      // (a menu comes up straight ahead of you, wherever you've turned meanwhile; so does the first sign, and what comes
      // while that's there joins it)
      if (spot.due(dt, head) || (whole ? menu && !was && spot.turned(head) > 0.5 : !bits.ahead)) place(head);
      const over = wrist && arm(wrist, off.tip, head);
      SEE.map = whole || holo.open || Boolean(over && glance);
      holo.update(dt, { head, wrist: over, side, hide: whole, ms, shown: bits.shows });
      if (!whole) bits.update(dt, now, { head, main, side, stand, wrist: over, glance, lid: holo.lid(LID), ms: ms * 0.6 });
      const faces = whole ? [face] : [holo.face, bits.face], how = { menu: whole, slow: slow && !whole, dt, feel };
      pointer.point(0, main, faces, how), pointer.point(1, off, faces, how);
      holo.hold(pointer.on(0) === holo.face || pointer.on(1) === holo.face, pointer.pressedAt);
      pointer.frame();
      if (whole) work(now < hurry ? ms * 4 : ms);
    },
  };
}
