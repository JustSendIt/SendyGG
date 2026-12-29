// Words over the world, in the page's own type (never scaled with the scene,
// always at the text floor): place nameplates, ring signs, player and NPC
// nameplates, chat bubbles. Each label follows a 3D anchor; only the nearest
// few that are on screen are shown, and a label writes its style only when its
// position or visibility actually changed.
//
//   const tag = labels.add({ anchor: obj3D | Vector3, el, y: 2.4, near: 0, far: 60, priority: 0 });
// inside: true (speech): it's read whole, so it stays within the screen's sides and off labels.beside()'s boxes (the map
// and the chips under it), and rises over labels.above()'s (Ask Sendy); its tail (--tail) still points at whoever talks.
//   tag.remove();  tag.el.textContent = "…";
import { SEE, seeing } from "../vr/see.js";
import * as THREE from "three";

// labels that can show (on screen, in range, not hidden) rank first, so hidden bubbles and far signs never take a slot
const byRank = (a, b) => b.on - a.on || b.force - a.force || b.priority - a.priority || a.d - b.d;

/** The middle of a label `half` wide each way and `h` tall over (x, y), moved to stay on a screen `w` wide and out of the boxes at its sides. */
export function insideOf({ x, y, half, h, w, boxes = [], gap = 8 }) {
  let l = gap, r = w - gap;
  for (const b of boxes) {
    if (y < b.t || y - h > b.b) continue;
    if ((b.l + b.r) / 2 > w / 2) r = Math.min(r, b.l);
    else l = Math.max(l, b.r);
  }
  if (r - l < half * 2) (l = gap), (r = w - gap); // (no room between them: the screen's sides still hold)
  return r - l < half * 2 ? w / 2 : Math.max(l + half, Math.min(r - half, x));
}

export function createLabels(layer, { max = 16 } = {}) {
  const items = new Set();
  // (in VR a label hangs in the world itself, right where it belongs: el._at, vr/floats.js. Nothing is placed on the page)
  let inVr = false;
  const loose = (it) => ((it.el._at = new THREE.Vector3()), (it.el.style.transform = "translate3d(0px, 0px, 0)"), (it.el.style.opacity = "1"), it.tail && it.el.style.setProperty("--tail", `${(it.tail = 0)}px`));
  const fixed = (it) => ((it.el._at = null), (it.sx = it.sy = NaN), (it.op = -1));
  const v = new THREE.Vector3();
  const order = [];
  // parts of the screen a label keeps out of (the map, a card): their boxes, read about once a second
  let keep = null, boxes = [], next = 0;
  const readKeep = () => {
    const now = performance.now();
    if (now < next) return;
    next = now + 900;
    const o = layer.getBoundingClientRect();
    boxes = (keep() ?? []).map((el) => el?.getBoundingClientRect?.()).filter((r) => r?.width).map((r) => ({ l: r.left - o.left - 8, r: r.right - o.left + 8, t: r.top - o.top - 8, b: r.bottom - o.top + 8 }));
    for (const it of items) if ((it.w = 0), it.shown) (it.w = it.el.offsetWidth), (it.h = it.el.offsetHeight); // (all at once, before anything moves)
  };
  /** Where a label goes to stay clear of them: to the side of one, or null when there's no room beside it. */
  const clear = (it, w) => {
    if (!it.w) (it.w = it.el.offsetWidth), (it.h = it.el.offsetHeight);
    let x = it.px;
    for (const b of boxes) {
      if (it.py < b.t || it.py - it.h > b.b || x + it.w / 2 < b.l || x - it.w / 2 > b.r) continue;
      const to = (b.l + b.r) / 2 > w / 2 ? b.l - it.w / 2 : b.r + it.w / 2;
      if (Math.abs(to - it.px) > it.w * 0.5 + 24) return null;
      x = to;
    }
    return x;
  };
  let beside = null, above = null, sides = [], floors = [], sideNext = 0;
  const readSides = () => {
    const now = performance.now();
    if (now < sideNext) return;
    sideNext = now + 900;
    const o = layer.getBoundingClientRect(), boxesOf = (fn) => [...(fn?.() ?? [])].map((el) => el?.getBoundingClientRect?.()).filter((r) => r?.width).map((r) => ({ l: r.left - o.left - 6, r: r.right - o.left + 6, t: r.top - o.top - 6, b: r.bottom - o.top + 6 }));
    (sides = boxesOf(beside)), (floors = boxesOf(above));
  };
  /** Where speech goes so all of it can be read. */
  const within = (it, w) => {
    const said = it.el.textContent;
    if (said !== it.said) (it.said = said), (sideNext = 0), (it.w = it.el.offsetWidth), (it.h = it.el.offsetHeight);
    if (beside || above) readSides();
    const half = it.w / 2, where = { x: it.px, y: it.py, half, h: it.h, w, boxes: sides };
    let x = insideOf(where);
    for (const b of floors) if (x + half > b.l && x - half < b.r && it.py > b.t && it.py - it.h < b.b && it.py - b.t < 130) (where.y = it.py = b.t), (x = insideOf(where));
    const tail = Math.round(Math.max(18 - half, Math.min(half - 18, it.px - x)));
    if (tail !== (it.tail ?? 0)) it.el.style.setProperty("--tail", `${(it.tail = tail)}px`);
    return x;
  };
  return {
    /** What the labels stay clear of: () => [elements]. */
    set clearOf(fn) { (keep = fn), (next = 0); },
    /** What speech stays beside, as well as inside the screen: () => [elements]. */
    set beside(fn) { (beside = fn), (sideNext = 0); },
    /** What speech rises over: () => [elements]. */
    set above(fn) { (above = fn), (sideNext = 0); },
    add({ anchor, el, y = 0, near = 0, far = 70, priority = 0, cls = "", inside = false }) {
      el.classList.add("meta-label");
      if (cls) for (const c of cls.split(" ")) el.classList.add(c);
      el.style.visibility = "hidden";
      layer.append(el);
      const it = { anchor, el, y, near, far, priority, inside, sx: NaN, sy: NaN, shown: false, op: -1, d: 0, force: false };
      items.add(it);
      if (inVr) loose(it);
      return {
        el,
        item: it,
        remove() {
          items.delete(it);
          el.remove();
        },
        set far(f) {
          it.far = f;
        },
        /** Keep showing it even when it's not among the nearest (a beacon, your own bubble). */
        set force(on) {
          it.force = on;
        },
      };
    },
    update(camera, w, h) {
      camera = seeing(camera);
      if (inVr !== SEE.on) (inVr = SEE.on), items.forEach(inVr ? loose : fixed);
      order.length = 0;
      for (const it of items) {
        if (it.anchor.isObject3D) {
          if (!it.anchor.visible && !it.force) {
            it.d = Infinity;
            it.on = false;
            order.push(it);
            continue;
          }
          it.anchor.getWorldPosition(v);
        } else v.copy(it.anchor);
        v.y += it.y;
        it.d = camera.position.distanceTo(v);
        if (inVr) it.el._at.copy(v);
        v.project(camera);
        it.on = !it.el.hidden && v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && it.d < it.far && it.d >= it.near;
        it.px = (v.x * 0.5 + 0.5) * w;
        it.py = (-v.y * 0.5 + 0.5) * h;
        order.push(it);
      }
      order.sort(byRank);
      if (keep && !inVr) readKeep();
      for (let i = 0; i < order.length; i++) {
        const it = order[i];
        let show = it.on && (i < max || it.force);
        if (show && keep && !inVr) { const x = clear(it, w); x === null ? (show = false) : (it.px = x); }
        if (show && it.inside && !inVr) it.px = within(it, w);
        if (show !== it.shown) {
          it.el.style.visibility = show ? "visible" : "hidden";
          it.shown = show;
        }
        if (!show) continue;
        const x = Math.round(it.px), y = Math.round(it.py);
        if (!inVr && (x !== it.sx || y !== it.sy)) {
          it.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
          it.sx = x;
          it.sy = y;
        }
        // fade out toward the far edge
        const op = Math.round(Math.min(1, (it.far - it.d) / (it.far * 0.25)) * 20) / 20;
        if (inVr) it.el._op = op;
        else if (op !== it.op) {
          it.el.style.opacity = String(op);
          it.op = op;
        }
      }
    },
    clear() {
      for (const it of items) it.el.remove();
      items.clear();
    },
    /** How many labels show at once (forced ones aside): the social layer raises it while players are around. */
    get max() {
      return max;
    },
    set max(n) {
      max = Math.max(1, n | 0);
    },
  };
}
