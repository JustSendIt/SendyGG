// The game's colour picker: a colour wheel (hue round it, saturation out from the middle), a brightness slider and a
// hex field (#RGB or #RRGGBB), in place of the browser's <input type="color">. It is a drop-in: the element it returns
// has a `value` ("#rrggbb", lower case) and fires "input" while it changes and "change" when a pick is done, so the
// code that listened to a colour input keeps working.
//
//   const pick = colorInput({ value: "#9ee81f", label: "Body colour", tip });
//   pick.addEventListener("input", () => preview(pick.value));
//
// It opens in place (a phone has no room for a pop-over): the swatch button shows the colour and its hex; pressed, the
// wheel, the slider and the field open under it. The wheel is a slider for the keyboard (← → turn the hue, ↑ ↓ the
// saturation, Page Up/Down the brightness; Shift for bigger steps) and takes a finger or a mouse anywhere on it.
import { h } from "./ui.js";
import { normalizeHex } from "./hex.js";
import { crisp } from "./crisp.js";

export { normalizeHex };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** "#rrggbb" → { h: 0–360, s: 0–1, v: 0–1 }. */
export function hexToHsv(hex) {
  const n = parseInt(normalizeHex(hex)?.slice(1) ?? "000000", 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hue = 0;
  if (d) hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (hue * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
/** { h, s, v } → "#rrggbb". */
export function hsvToHex({ h: hue, s, v }) {
  const f = (k) => {
    const x = (k + hue / 60) % 6;
    return v - v * s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return `#${[f(5), f(3), f(1)].map((c) => Math.round(clamp(c, 0, 1) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const WHEEL = 168; // px across
let disc = null; // the wheel's pixels at full brightness, drawn once for the size it's shown at
function wheelPixels(canvas) {
  const ctx = canvas.getContext("2d"), N = canvas.width;
  if (!ctx) return;
  if (disc?.width !== N) {
    disc = ctx.createImageData(N, N);
    const R = N / 2;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = x + 0.5 - R, dy = y + 0.5 - R, far = Math.hypot(dx, dy), i = (y * N + x) * 4;
        if (far > R) continue;
        const turn = (((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) / 60, s = far / R;
        for (let c = 0; c < 3; c++) {
          const q = ([5, 3, 1][c] + turn) % 6;
          disc.data[i + c] = Math.round((1 - s * clamp(Math.min(q, 4 - q), 0, 1)) * 255);
        }
        disc.data[i + 3] = Math.round(255 * Math.min(1, R - far)); // (a soft edge, a dot wide)
      }
    }
  }
  ctx.putImageData(disc, 0, 0);
}

let uid = 0;
/**
 * A colour picker element: { value, label, tip, swatches: ["#…"] (quick picks under the wheel), compact (no hex text on
 * the button) }. Returns the element: `el.value` reads and sets the colour ("#rrggbb").
 */
export function colorInput({ value = "#9ee81f", label = "Color", tip = null, swatches = [], compact = false, className = "" } = {}) {
  const id = `cpick${++uid}`;
  let cur = normalizeHex(value) ?? "#000000", hsv = hexToHsv(cur);
  const chip = h("span.cpick-chip", { "aria-hidden": "true" });
  const hexTxt = h("span.cpick-hex");
  const btn = h("button.cpick-btn", { type: "button", "aria-expanded": "false", "aria-controls": id, ...(tip ? { "data-tip": tip } : {}) }, chip, compact ? null : hexTxt, h("span.sr-only", ` ${label}: change it`));
  const canvas = h("canvas.cpick-canvas", { width: WHEEL, height: WHEEL, "aria-hidden": "true" });
  const shade = h("span.cpick-shade", { "aria-hidden": "true" });
  const knob = h("span.cpick-knob", { "aria-hidden": "true" });
  const wheel = h("div.cpick-wheel", { tabindex: "0", role: "slider", "aria-label": `${label}: hue and saturation (arrow keys; Page Up and Down for brightness)`, "aria-valuemin": "0", "aria-valuemax": "360" }, canvas, shade, knob);
  const bright = h("input.cpick-range", { type: "range", min: 0, max: 100, step: 1, "aria-label": `${label}: brightness` });
  const field = h("input.cpick-in", { type: "text", inputmode: "text", maxlength: 7, autocomplete: "off", spellcheck: "false", autocapitalize: "off", "aria-label": `${label}: hex code, #RGB or #RRGGBB`, placeholder: "#rrggbb" });
  const err = h("small.cpick-err", { id: `${id}-err`, "aria-live": "polite" });
  field.setAttribute("aria-describedby", `${id}-err`);
  const quick = swatches.length
    ? h(
        "div.cpick-quick",
        swatches.map((c) => {
          const hex = normalizeHex(c);
          return hex ? h("button.cpick-q", { type: "button", "data-tip": `Use ${hex} for ${label.toLowerCase()}`, style: { "--c": hex }, "aria-label": `${label}: ${hex}`, onclick: () => (set(hex, true), commit()) }) : null;
        }),
      )
    : null;
  const pop = h("div.cpick-pop", { id, hidden: true }, wheel, h("label.cpick-row", h("span", "Brightness"), bright), h("label.cpick-row", h("span", "Hex"), field), err, quick);
  const el = h(`div.cpick${className ? `.${className}` : ""}`, { role: "group", "aria-label": label }, btn, pop);

  function draw({ keepField = false } = {}) {
    chip.style.background = cur;
    hexTxt.textContent = cur;
    const R = WHEEL / 2, a = (hsv.h * Math.PI) / 180;
    knob.style.left = `${(R + Math.cos(a) * hsv.s * R) / WHEEL * 100}%`;
    knob.style.top = `${(R + Math.sin(a) * hsv.s * R) / WHEEL * 100}%`;
    knob.style.background = cur;
    shade.style.opacity = String(1 - hsv.v);
    bright.value = String(Math.round(hsv.v * 100));
    wheel.setAttribute("aria-valuenow", String(Math.round(hsv.h)));
    wheel.setAttribute("aria-valuetext", `${cur}: hue ${Math.round(hsv.h)}°, saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`);
    if (!keepField) {
      field.value = cur;
      field.removeAttribute("aria-invalid");
      err.textContent = "";
    }
  }
  /** A new colour: from a hex (hsv read from it) or from the wheel/slider (hsv kept, so hue survives black). */
  function set(next, fromHex = false, opts) {
    if (fromHex) hsv = hexToHsv(next);
    const hex = fromHex ? normalizeHex(next) : hsvToHex(hsv);
    if (!hex) return;
    const changed = hex !== cur;
    cur = hex;
    draw(opts);
    if (changed) el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const commit = () => el.dispatchEvent(new Event("change", { bubbles: true }));

  // the wheel: a finger or the mouse anywhere on it, held and dragged
  const fromPointer = (e) => {
    const r = canvas.getBoundingClientRect(), R = r.width / 2;
    const dx = e.clientX - r.left - R, dy = e.clientY - r.top - R;
    hsv = { ...hsv, h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: clamp(Math.hypot(dx, dy) / R, 0, 1), v: hsv.v < 0.05 ? 1 : hsv.v };
    set();
  };
  let dragging = false;
  wheel.addEventListener("pointerdown", (e) => {
    dragging = true;
    try {
      wheel.setPointerCapture?.(e.pointerId);
    } catch {} // (a pointer the browser no longer tracks: the drag still follows while it's over the wheel)
    wheel.focus({ preventScroll: true });
    fromPointer(e);
    e.preventDefault();
  });
  wheel.addEventListener("pointermove", (e) => dragging && fromPointer(e));
  const up = () => dragging && ((dragging = false), commit());
  wheel.addEventListener("pointerup", up);
  wheel.addEventListener("pointercancel", up);
  wheel.addEventListener("keydown", (e) => {
    const big = e.shiftKey;
    const step = { ArrowLeft: ["h", big ? -15 : -3], ArrowRight: ["h", big ? 15 : 3], ArrowUp: ["s", big ? 0.1 : 0.02], ArrowDown: ["s", big ? -0.1 : -0.02], PageUp: ["v", 0.1], PageDown: ["v", -0.1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [k, d] = step;
    hsv = { ...hsv, [k]: k === "h" ? (hsv.h + d + 360) % 360 : clamp(hsv[k] + d, 0, 1) };
    set();
    commit();
  });
  bright.addEventListener("input", () => ((hsv = { ...hsv, v: Number(bright.value) / 100 }), set()));
  bright.addEventListener("change", commit);
  // the hex field: a colour as soon as it reads as one; until then it says what it takes, and leaving it puts it back
  field.addEventListener("input", () => {
    const hex = normalizeHex(field.value);
    if (hex) {
      field.removeAttribute("aria-invalid");
      err.textContent = "";
      set(hex, true, { keepField: true });
    } else {
      field.setAttribute("aria-invalid", "true");
      err.textContent = field.value.trim().length >= 3 ? "A hex color is #RGB or #RRGGBB (0–9, a–f), like #9ee81f" : "";
    }
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      field.blur();
    }
  });
  field.addEventListener("change", () => {
    if (normalizeHex(field.value)) commit();
  });
  field.addEventListener("blur", () => draw());

  const open = (on) => {
    pop.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
    el.classList.toggle("is-open", on);
    if (on) {
      if (canvas.getContext) crisp(canvas, wheelPixels);
      draw();
    }
  };
  btn.addEventListener("click", () => open(pop.hidden));
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pop.hidden) {
      e.stopPropagation();
      open(false);
      btn.focus();
    }
  });

  Object.defineProperty(el, "value", {
    get: () => cur,
    set: (v) => {
      const hex = normalizeHex(v);
      if (!hex) return;
      cur = hex;
      hsv = hexToHsv(hex);
      draw();
    },
  });
  el.open = open;
  draw();
  return el;
}
