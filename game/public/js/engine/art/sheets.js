// The map's land with everything that stands on it, as sheets: pictures the browser only moves and scales while the map
// moves (so a frame costs next to nothing, on a phone too), drawn again, sharp, each time it comes to rest.
//
//   world   the whole world, for the far view
//   land    the round land with all that grows on it, for what a move brings in
//   view    what's in view and a little round it, at the screen's own resolution (sharpen)
//
// They're drawn from SVG pictures of the whole world: the land (terrain.js drawFar), what grows on it (drawNear), the
// buildings (towns.js). Writing those is long work, so a worker does it.
//
//   createSheets(plan, { states, painted }) → { el, ready, time(t, phase), outside(t), at(ox, oy, z), rect(cam), sharpen(cam, bare), covered(cam), destroy() }
//     states     { id: how far a building is built }      painted()  after new pictures have come in: time to sharpen
//     rect(cam)  the part of the map a sharpened view would show
//     cam        { ox, oy, z, vw, vh, vx, vy }: the map's origin on screen, the zoom, the view's size and place
//     bare       true: without the buildings (the page shows its own, moving ones there)
import { h } from "../../ui.js";
import { outside } from "./terrain.js";

const NEAR = 0.1; // from this zoom on what grows on the land shows
const TOWNS = 4; // the buildings come as this many pictures (one alone would hold the page up while it's read)
const REACH = 3440; // units round the middle that the land's own sheet covers: the shore, the Colosseum, Skate Island
const ROOM = 0.125; // the view's sheet goes this far past each edge (a share of the view)
const MOST = 14e6; // pixels in one sheet
/** The map themes from the Starter Pass: what each does to the land. A filter, then a color laid over (`wash`: it, how strong). */
const THEMES = {
  "neon-night": { filter: "hue-rotate(52deg) saturate(1.5) brightness(0.6) contrast(1.15)" },
  "golden-hour": { filter: "sepia(0.45) saturate(1.4) hue-rotate(-12deg)" },
  frost: { filter: "saturate(0.7) brightness(1.12)", wash: ["#8fd0ff", 0.6] },
  synthwave: { filter: "saturate(1.4) brightness(0.8) contrast(1.15)", wash: ["#8a3dff", 0.62] },
};
/** How much darker the buildings stand in the evening and at night (the land's picture is drawn dark already). */
const DIM = { night: 0.26, dusk: 0.1 };

export function createSheets(plan, { states = {}, painted } = {}) {
  const el = h("div.world-terrain", { "aria-hidden": "true" }), { width: W, height: H } = plan;
  const canFilter = "filter" in CanvasRenderingContext2D.prototype;
  const sheet = (name) => {
    const c = h(`canvas.world-sheet.world-sheet-${name}`, { width: 1, height: 1, hidden: true });
    c.addEventListener("contextrestored", () => repaint());
    el.append(c);
    return { c, g: c.getContext("2d", { alpha: false }), x: 0, y: 0, k: 0 }; // (x, y: its corner on the map; k: pixels a unit)
  };
  const world = sheet("world"), land = sheet("land"), view = sheet("view"), spare = document.createElement("canvas");
  let pics = null, mood = null, turn = 0, alive = true, opened;
  const ready = new Promise((r) => (opened = r));
  const size = (s, w, hh) => {
    if (s.c.width !== w) s.c.width = w;
    if (s.c.height !== hh) s.c.height = hh;
    Object.assign(s.c.style, { width: `${w}px`, height: `${hh}px` });
  };

  // --- the pictures, drawn by the worker ---
  let worker = null, broken = false, seq = 0, told = false, rest = 0;
  const waiting = new Map(); // id → { job, done }
  const direct = async (job) => (await import("./sheets-worker.js")).draw({ ...job, data: plan.data, now: plan.now });
  function giveUp() {
    broken = true; // (an old browser without module workers, or one that failed: the page draws them itself)
    worker?.terminate();
    worker = null;
    for (const { job, done } of waiting.values()) done(direct(job));
    waiting.clear();
  }
  function ask(job) {
    if (!worker && !broken) {
      try {
        worker = new Worker(new URL("./sheets-worker.js", import.meta.url), { type: "module", name: "map" });
        told = false;
        worker.onmessage = ({ data }) => {
          const w = waiting.get(data.id);
          waiting.delete(data.id);
          w?.done(data.error ? direct(w.job) : data.svg);
          clearTimeout(rest);
          if (!waiting.size) rest = setTimeout(() => (worker?.terminate(), (worker = null)), 5000); // (its memory back until the next time of day)
        };
        worker.onerror = (e) => (e?.preventDefault?.(), giveUp());
      } catch {
        broken = true;
      }
    }
    if (broken) return direct(job);
    clearTimeout(rest);
    return new Promise((done) => {
      const id = ++seq;
      waiting.set(id, { job, done });
      worker.postMessage({ ...job, id, ...(told ? {} : { data: plan.data, now: plan.now }) });
      told = true;
    });
  }
  async function picture(job) {
    const url = URL.createObjectURL(new Blob([await ask(job)], { type: "image/svg+xml" })), img = new Image(W, H);
    img.src = url;
    await img.decode().catch(() => {});
    URL.revokeObjectURL(url);
    return img;
  }

  /** The time of day (0..1) and its name: new pictures, all swapped in at once when they're there. */
  async function time(t, phase) {
    if (phase === mood?.phase) return;
    const mine = ++turn, now = { time: t, phase }, next = { far: null, near: null, towns: [] };
    if (!mood) mood = now;
    const base = { time: t, phase, states };
    const [far, ...towns] = await Promise.all([picture({ ...base, what: "far" }), ...Array.from({ length: TOWNS }, (_, n) => picture({ ...base, what: "towns", n, of: TOWNS }))]);
    if (mine !== turn || !alive) return;
    Object.assign(next, { far, towns });
    if (!pics) (pics = next), (mood = now), repaint(), opened();
    next.near = await picture({ ...base, what: "near" });
    if (mine !== turn || !alive) return;
    pics = next;
    mood = now;
    repaint();
  }

  // --- the sheets ---
  const theme = () => THEMES[document.documentElement.dataset.theme] ?? { filter: "none" };
  /** The theme's color over what's drawn so far: its hue, their light and dark. */
  function wash(g, w, hh) {
    const [color, much] = theme().wash ?? [];
    if (!color) return;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    Object.assign(g, { globalCompositeOperation: "color", globalAlpha: much, fillStyle: color });
    g.fillRect(0, 0, w, hh);
    g.restore();
  }
  function paint({ g, c, x, y, k }, near, towns) {
    const on = (q, img) => (q.setTransform(k, 0, 0, k, -x * k, -y * k), q.drawImage(img, 0, 0, W, H));
    if (canFilter) g.filter = theme().filter;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = outside(mood.time);
    g.fillRect(0, 0, c.width, c.height);
    on(g, pics.far);
    if (near && pics.near) on(g, pics.near);
    if (canFilter) g.filter = "none";
    wash(g, c.width, c.height);
    if (!towns) return;
    const dim = DIM[mood.phase];
    if (!dim) return pics.towns.forEach((img) => on(g, img));
    spare.width = c.width;
    spare.height = c.height;
    const q = spare.getContext("2d");
    for (const img of pics.towns) on(q, img);
    q.setTransform(1, 0, 0, 1, 0, 0);
    q.globalCompositeOperation = "source-atop";
    q.fillStyle = `rgba(4, 4, 26, ${dim})`;
    q.fillRect(0, 0, spare.width, spare.height);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(spare, 0, 0);
    spare.width = spare.height = 1; // (its memory back)
  }
  function repaint() {
    if (!pics || !alive) return;
    if (!canFilter) el.style.filter = theme().filter;
    const small = (navigator.deviceMemory ?? 8) < 3, large = Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1) > 2000 && !small;
    const a = small ? 1536 : 2048, b = large ? 3072 : a;
    Object.assign(world, { k: a / W });
    size(world, a, Math.round((a * H) / W));
    paint(world, false, true);
    Object.assign(land, { x: plan.mid[0] - REACH, y: plan.mid[1] - REACH, k: b / (2 * REACH) });
    size(land, b, b);
    paint(land, true, true);
    world.c.hidden = land.c.hidden = false;
    painted?.();
  }
  const themes = new MutationObserver(repaint);
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const back = () => !document.hidden && repaint(); // (a browser may drop a hidden page's pictures)
  document.addEventListener("visibilitychange", back);

  let box = null; // the part of the map the view's sheet shows
  /** The part it would show for this view, { x, y, w, h } on the map, its corner on a pixel of the screen; pw × ph pixels, k to the unit. */
  function rect({ ox, oy, z, vw, vh, vx = 0, vy = 0 }) {
    const dpr = Math.min(3, devicePixelRatio || 1), k = z * dpr;
    let m = ROOM;
    while (m > 0 && vw * vh * dpr * dpr * (1 + 2 * m) ** 2 > MOST) m = Math.max(0, m - 0.02);
    const left = Math.floor((vx - vw * m) * dpr) / dpr - vx, top = Math.floor((vy - vh * m) * dpr) / dpr - vy;
    const pw = Math.ceil((vw * (1 + m) - left) * dpr), ph = Math.ceil((vh * (1 + m) - top) * dpr);
    return { x: (left - ox) / z, y: (top - oy) / z, w: pw / k, h: ph / k, k, pw, ph };
  }
  return {
    el,
    ready,
    time,
    /** The color past the world's edge, themed like the rest. */
    outside(t) {
      if (!canFilter || theme().filter === "none") return outside(t);
      spare.width = spare.height = 1;
      const q = spare.getContext("2d", { willReadFrequently: true });
      q.filter = theme().filter;
      q.fillStyle = outside(t);
      q.fillRect(0, 0, 1, 1);
      q.filter = "none";
      wash(q, 1, 1);
      const [r, g, b] = q.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    },
    /** Every frame of a move: the sheets where the map's origin is on screen now. */
    at(ox, oy, z) {
      for (const s of [world, land, view]) if (s.k) s.c.style.transform = `translate3d(${ox + s.x * z}px, ${oy + s.y * z}px, 0) scale(${z / s.k})`;
      const far = z * (devicePixelRatio || 1) < land.k / 2.6; // (shrunk that much it would shimmer: the world's sheet is finer there)
      if (land.k && land.c.hidden !== far) land.c.hidden = far;
    },
    rect,
    /** Draws the view again, sharp, pixel for pixel. */
    sharpen(cam, bare = false) {
      if (!pics || !cam.vw || !cam.vh) return;
      box = rect(cam);
      Object.assign(view, { k: box.k, x: box.x, y: box.y });
      size(view, box.pw, box.ph);
      paint(view, cam.z >= NEAR, !bare);
      view.c.hidden = false;
      this.at(cam.ox, cam.oy, cam.z);
    },
    /** How well the view's sheet still serves a moving view: the share of the view it covers, how much it's blown up. */
    covered({ ox, oy, z, vw, vh }) {
      if (!box) return { share: 0, blown: 1 };
      const x0 = -ox / z, y0 = -oy / z, w = vw / z, hh = vh / z, over = (a, b, c, d) => Math.max(0, Math.min(a + b, c + d) - Math.max(a, c));
      return { share: (over(x0, w, box.x, box.w) * over(y0, hh, box.y, box.h)) / (w * hh), blown: (z * Math.min(3, devicePixelRatio || 1)) / view.k };
    },
    destroy() {
      alive = false;
      turn++;
      clearTimeout(rest);
      worker?.terminate();
      worker = null;
      waiting.clear();
      themes.disconnect();
      document.removeEventListener("visibilitychange", back);
      for (const s of [world, land, view]) s.c.width = s.c.height = 1; // (a phone gives a canvas's memory back late)
      el.remove();
    },
  };
}
