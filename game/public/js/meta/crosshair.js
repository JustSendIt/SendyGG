// The crosshair (Settings → Crosshair): its shape, colour, size, thickness, opacity and dark outline. controls.js draws
// it in the aiming views (third person over the shoulder, first person) of every 3D page: Sendy Universe, the Crystal
// Palace, and the lands (the Kingdom Realm, the Colosseum, the Sendlands). The player's choice is P.settings.xhair
// (state.js: saved with the account for a Send ID, in this browser for a guest); world.js hands it to controls.js as it
// boots and on every "meta:crosshair" (the Settings sheet's changes).
//
//   XHAIR_DEFAULT, SHAPES    the game's own crosshair (a lime ring round a white dot, both inked) and the shapes to pick
//   tidyXhair(o)             any saved value made safe: unknown keys dropped, numbers clamped, a bad colour or shape the
//                            default's
//   xhairSvg(x, o)           the crosshair as an <svg> string, painted in currentColor (the element's colour: .hot turns
//                            it red); o.mono paints every part so and leaves the outline off (the shape buttons' icons)
//   paintXhair(el, x)        draws it into an element: the svg, --xh and --xh-hot, the opacity
//   storeXhair(settings, x)  into P.settings.xhair (no key for the game's own)
//   hotColor(c)              over something to hit: red, or white when the chosen colour is a red already
//
// It imports only the pure hex.js, so the Node tests load it.
import { normalizeHex as hex } from "../hex.js";

export const XHAIR_DEFAULT = Object.freeze({ shape: "classic", color: "#c6f000", size: 20, thick: 2, alpha: 1, outline: true });
/** [id, name, what it is]: the order the Settings sheet shows them. */
export const SHAPES = [
  ["classic", "Classic", "The game's own: a ring in your color round a white dot"],
  ["dot", "Dot", "A single dot on the aim"],
  ["cross", "Cross", "A plus sign"],
  ["gap", "Gap cross", "A plus sign with an open middle, so nothing hides behind it"],
  ["crossdot", "Gap + dot", "A gap cross with a dot in the middle"],
  ["circle", "Circle", "A plain ring"],
  ["ringdot", "Circle + dot", "A ring round a dot, both in your color"],
  ["t", "T", "A gap cross without its top arm"],
  ["chevron", "Chevron", "An arrowhead, its point on the aim"],
];
/** The sliders' ranges: [min, max, step]. */
export const XHAIR_RANGE = { size: [8, 64, 1], thick: [1, 6, 0.5], alpha: [0.2, 1, 0.05] };
/** Quick picks beside the colour wheel: [hex, name]. */
export const XHAIR_SWATCHES = [
  ["#c6f000", "Lime"],
  ["#ffffff", "White"],
  ["#00e5ff", "Cyan"],
  ["#ffe14a", "Yellow"],
  ["#ff9a1f", "Orange"],
  ["#ff3b3b", "Red"],
  ["#39ff6a", "Green"],
  ["#a46bff", "Violet"],
];
const INK = "rgba(4, 6, 4, 0.85)"; // the outline: the same ink as the HUD's
const HOT = "#ff4a6a";

const clamp = (v, [a, b, step]) => {
  const n = Math.min(b, Math.max(a, Number(v)));
  return Math.round(n / step) * step;
};

export function tidyXhair(o) {
  const d = XHAIR_DEFAULT;
  if (!o || typeof o !== "object") return { ...d };
  const num = (k) => (Number.isFinite(Number(o[k])) && o[k] !== null && o[k] !== "" ? clamp(o[k], XHAIR_RANGE[k]) : d[k]);
  return {
    shape: SHAPES.some(([id]) => id === o.shape) ? o.shape : d.shape,
    color: hex(o.color) ?? d.color,
    size: num("size"),
    thick: num("thick"),
    alpha: +num("alpha").toFixed(2),
    outline: o.outline !== false,
  };
}
/** The same crosshair as the game's own (so nothing needs saving). */
export const isDefaultXhair = (o) => {
  const t = tidyXhair(o);
  return Object.keys(XHAIR_DEFAULT).every((k) => t[k] === XHAIR_DEFAULT[k]);
};

/**
 * Puts a crosshair in the player's settings (P.settings, which state.js saves): a tidy copy, or no key at all for the
 * game's own, so a save from before there was a choice and one set back to it read the same. Answers the tidy value.
 */
export function storeXhair(settings, x) {
  const v = tidyXhair(x);
  if (isDefaultXhair(v)) delete settings.xhair;
  else settings.xhair = { ...v };
  return v;
}

export function hotColor(c) {
  const n = parseInt((hex(c) ?? XHAIR_DEFAULT.color).slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (!d || mx < 0.3 || d / mx < 0.4) return HOT; // greys and dark colours: the red stands out
  const hue = (((mx === r ? (g - b) / d : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) + 360) % 360;
  return hue >= 320 || hue <= 25 ? "#ffffff" : HOT;
}

const f = (n) => +n.toFixed(2);
/** The shape's parts in a size × size box, its middle the aim: rings, dots, lines and polylines. */
function parts({ shape, size: S, thick: t }) {
  const c = S / 2, h = t / 2; // (lines end h short of the box: their square caps reach it)
  const ring = { ring: (S - t) / 2 };
  const centre = (r, white = false) => ({ dot: r, white });
  // the gap: a fifth of the size, never so wide the arms vanish
  const g = Math.max(0, Math.min(Math.max(t + 1, S * 0.2), c - t - 1));
  const arm = { l: [h, c, c - g - h, c], r: [c + g + h, c, S - h, c], u: [c, h, c, c - g - h], d: [c, c + g + h, c, S - h] };
  switch (shape) {
    case "dot":
      return [centre(Math.max(1.5, S * 0.15))];
    case "cross":
      return [{ line: [h, c, S - h, c] }, { line: [c, h, c, S - h] }];
    case "gap":
      return [arm.l, arm.r, arm.u, arm.d].map((line) => ({ line }));
    case "crossdot":
      return [...[arm.l, arm.r, arm.u, arm.d].map((line) => ({ line })), centre(Math.max(1.25, t * 0.9))];
    case "circle":
      return [ring];
    case "ringdot":
      return [ring, centre(Math.max(1.5, t))];
    case "t":
      return [arm.l, arm.r, arm.d].map((line) => ({ line }));
    case "chevron": {
      const a = c - h;
      return [{ poly: [[c - a, c + a * 0.7], [c, c], [c + a, c + a * 0.7]] }];
    }
    default: // classic: the ring takes your colour, the dot stays white
      return [ring, centre(Math.max(1.5, t), true)];
  }
}

export function xhairSvg(x, { mono = false } = {}) {
  const v = tidyXhair(x);
  const S = v.size, t = v.thick, pad = 2;
  const ps = parts(v);
  const draw = (p, under) => {
    const col = under ? INK : p.white && !mono ? "#ffffff" : "currentColor";
    const w = f(under ? t + 3 : t);
    const c = f(S / 2);
    if (p.ring != null) return `<circle cx="${c}" cy="${c}" r="${f(p.ring)}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
    if (p.dot != null) return `<circle cx="${c}" cy="${c}" r="${f(under ? p.dot + 1.5 : p.dot)}" fill="${col}"/>`;
    const pts = p.line ? [[p.line[0], p.line[1]], [p.line[2], p.line[3]]] : p.poly;
    return `<polyline points="${pts.map(([a, b]) => `${f(a)},${f(b)}`).join(" ")}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="4"/>`;
  };
  const box = S + pad * 2;
  const body = [...(v.outline && !mono ? ps.map((p) => draw(p, true)) : []), ...ps.map((p) => draw(p, false))].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}" viewBox="${-pad} ${-pad} ${box} ${box}" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function paintXhair(el, x) {
  const v = tidyXhair(x);
  el.innerHTML = xhairSvg(v);
  el.style.setProperty("--xh", v.color);
  el.style.setProperty("--xh-hot", hotColor(v.color));
  el.style.opacity = v.alpha < 1 ? String(v.alpha) : "";
  return v;
}
