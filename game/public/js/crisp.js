// Small canvases shown on the page, drawn at the screen's own dots: their size there × min(3, devicePixelRatio), set
// again when either changes, and drawn only then or when their owner says something in them has changed. The owner
// (2026-12-29): "All graphics should come in clean and crips with zero pixilation of any feature for any user."

/** Dots of the canvas per CSS pixel: the screen's own, up to 3. */
export const ratio = () => Math.min(3, globalThis.devicePixelRatio || 1);

/**
 * The canvas's size in dots for a box of w × h CSS px, its drawing `design` [W, H] wide and high (kept in that shape,
 * as object-fit: contain shows it). A box not laid out yet (0) gives the design's own size.
 */
export function dots(w, h, design, r = ratio()) {
  const [W, H] = design;
  const shown = w && h ? Math.min(w / W, h / H) : 1;
  return [Math.max(1, Math.round(W * shown * r)), Math.max(1, Math.round(H * shown * r))];
}

const kept = new WeakMap(); // canvas → { design, draw, fit }
const all = new Set(); // WeakRefs, for when the screen's ratio changes
let sizes = null, watched = false;

function watch() {
  if (watched || typeof matchMedia !== "function") return;
  watched = true;
  const arm = () => matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`).addEventListener?.("change", () => {
    for (const ref of all) {
      const c = ref.deref(), k = c && kept.get(c);
      if (!k) all.delete(ref);
      else if (k.fit()) k.draw(c);
    }
    arm();
  }, { once: true });
  arm();
}

/**
 * Keeps `canvas` sharp and draws it now: draw(canvas) paints the whole of it, scaled from its design size (the width and
 * height it was made with) to canvas.width × canvas.height. Call it again when what it shows changes.
 */
export function crisp(canvas, draw) {
  let k = kept.get(canvas);
  if (!k) {
    const design = [canvas.width, canvas.height];
    k = { design, draw };
    k.fit = () => {
      const [W, H] = dots(canvas.clientWidth, canvas.clientHeight, design);
      if (canvas.width === W && canvas.height === H) return false;
      canvas.width = W;
      canvas.height = H;
      return true;
    };
    kept.set(canvas, k);
    if (typeof ResizeObserver === "function") {
      sizes ??= new ResizeObserver((list) => {
        for (const { target } of list) {
          const q = kept.get(target);
          if (target.clientWidth && q.fit()) q.draw(target);
        }
      });
      sizes.observe(canvas);
    }
    if (typeof WeakRef === "function") all.add(new WeakRef(canvas)), watch();
  }
  k.draw = draw;
  k.fit();
  draw(canvas);
}

/**
 * The attributes of a wearable's icon shown large (a present, a sunken chest): its 480 px picture, the 128 px one where
 * there is none, nothing where there is neither.
 */
export const bigIcon = (typeId) => ({
  src: `img/wardrobe/big/${typeId}.webp`,
  alt: "",
  width: 160,
  height: 160,
  onerror: (e) => {
    const img = e.target;
    if (img.dataset.small) return void (img.style.display = "none");
    img.dataset.small = "1";
    img.src = `img/wardrobe/${typeId}.png`;
  },
});

/**
 * Fills a w × h RGBA picture from colorAt(i, j) → [r, g, b], every dot its own, asking far less often than once a dot:
 * a `step`-square block whose corners and middle give the same color (the same array) is filled whole, any other dot by
 * dot. For maps made of flat patches.
 */
export function paintPatches(data, w, h, colorAt, step = 8) {
  const put = (i, j, c) => {
    const k = (j * w + i) * 4;
    data[k] = c[0];
    data[k + 1] = c[1];
    data[k + 2] = c[2];
    data[k + 3] = 255;
  };
  const row = (j) => {
    const r = [];
    for (let i = 0; ; i += step) {
      r.push(colorAt(Math.min(i, w - 1), j));
      if (i >= w - 1) return r;
    }
  };
  let top = row(0);
  for (let y = 0; y < h; y += step) {
    const y1 = Math.min(y + step, h), bottom = row(Math.min(y + step, h - 1));
    for (let n = 0, x = 0; x < w; n++, x += step) {
      const x1 = Math.min(x + step, w), c = top[n];
      const flat = c === top[n + 1 < top.length ? n + 1 : n] && c === bottom[n] && c === bottom[n + 1 < bottom.length ? n + 1 : n] && c === colorAt((x + x1) >> 1, (y + y1) >> 1);
      for (let j = y; j < y1; j++) for (let i = x; i < x1; i++) put(i, j, flat ? c : colorAt(i, j));
    }
    top = bottom;
  }
}
