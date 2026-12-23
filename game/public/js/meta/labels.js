// Words over the world, in the page's own type (never scaled with the scene,
// always at the text floor): place nameplates, ring signs, player and NPC
// nameplates, chat bubbles. Each label follows a 3D anchor; only the nearest
// few that are on screen are shown, and a label writes its style only when its
// position or visibility actually changed.
//
//   const tag = labels.add({ anchor: obj3D | Vector3, el, y: 2.4, near: 0, far: 60, priority: 0 });
//   tag.remove();  tag.el.textContent = "…";
import * as THREE from "three";

// labels that can show (on screen, in range, not hidden) rank first, so hidden bubbles and far signs never take a slot
const byRank = (a, b) => b.on - a.on || b.force - a.force || b.priority - a.priority || a.d - b.d;

export function createLabels(layer, { max = 16 } = {}) {
  const items = new Set();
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
  return {
    /** What the labels stay clear of: () => [elements]. */
    set clearOf(fn) { (keep = fn), (next = 0); },
    add({ anchor, el, y = 0, near = 0, far = 70, priority = 0, cls = "" }) {
      el.classList.add("meta-label");
      if (cls) for (const c of cls.split(" ")) el.classList.add(c);
      el.style.visibility = "hidden";
      layer.append(el);
      const it = { anchor, el, y, near, far, priority, sx: NaN, sy: NaN, shown: false, op: -1, d: 0, force: false };
      items.add(it);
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
        v.project(camera);
        it.on = !it.el.hidden && v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && it.d < it.far && it.d >= it.near;
        it.px = (v.x * 0.5 + 0.5) * w;
        it.py = (-v.y * 0.5 + 0.5) * h;
        order.push(it);
      }
      order.sort(byRank);
      if (keep) readKeep();
      for (let i = 0; i < order.length; i++) {
        const it = order[i];
        let show = it.on && (i < max || it.force);
        if (show && keep) { const x = clear(it, w); x === null ? (show = false) : (it.px = x); }
        if (show !== it.shown) {
          it.el.style.visibility = show ? "visible" : "hidden";
          it.shown = show;
        }
        if (!show) continue;
        const x = Math.round(it.px), y = Math.round(it.py);
        if (x !== it.sx || y !== it.sy) {
          it.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
          it.sx = x;
          it.sy = y;
        }
        // fade out toward the far edge
        const op = Math.round(Math.min(1, (it.far - it.d) / (it.far * 0.25)) * 20) / 20;
        if (op !== it.op) {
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
