// A cockpit's gauges (cockpit.js): needles, figures, shift lights and bars on the car's own panels. The faces are drawn
// once on one picture as the car is built; all that moves goes by a few numbers in the shader (cabinmats.js gaugeMat).
//
//   const G = createGauges(panels, { S, st, low });   G.fixed, G.wheel: a mesh for all the panels where their m says, and one for the wheel's own (or null);  G.set({ … })
//   a panel: { w, h, bg, items: [[kind, x, y, …]] }, from its middle, + to the right and up as you see it:
//     ["dial", x, y, r, what, { from, to, max, label, face, ink, needle, red }]   ["num", x, y, tall, what, color]
//     ["bar", x, y, w, h, what, color, n]   ["leds", x, y, w, n, arc]   ["text", x, y, tall, words, color]   ["box", x, y, w, h, color, round]
//     ["ring", x, y, r, wide, what, color, n]   ["line", x0, y0, x1, y1, wide, color]
import * as THREE from "three";
import { GAUGE_VALUES, gaugeMat } from "./cabinmats.js";
import { lerp, pin01 } from "../../helpers.js";

const WHAT = { rpm: 0, speed: 1, nitro: 2, gas: 3, brake: 4, boost: 5, on: 18, shift: 19 };
/** Where each number's figures are in uV, the first on the left. */
const FIGURES = { kmh: [6, 7, 8], gear: [9], lap: [10], laps: [11], place: [12], cars: [13], time: [14, null, 15, 16, null, 17] };
const GLYPHS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "", "N", "R", "D"];
const BLANK = 10, SIZE = 1024, GH = 116, GW = 72;
const TAU = Math.PI * 2;

export function createGauges(panels, { S, st, low = false } = {}) {
  const font = st.font ?? "800 {}px Outfit, system-ui, sans-serif", at = (px) => font.replace("{}", String(px));
  const cv = typeof document === "undefined" ? null : document.createElement("canvas"), g = cv?.getContext("2d") ?? null;
  if (cv) (cv.width = cv.height = SIZE), g && ((g.textAlign = "center"), (g.textBaseline = "middle"));
  const tex = cv ? new THREE.CanvasTexture(cv) : null;
  if (tex) (tex.colorSpace = THREE.SRGBColorSpace), (tex.anisotropy = 4);
  const mat = gaugeMat(tex), V = mat.uniforms.uV.value;
  V[WHAT.on] = 1;
  if (g) (g.font = at(100)), (g.fillStyle = "#ffffff"), GLYPHS.forEach((t, i) => g.fillText(t, GW * (i + 0.5), SIZE - GH / 2 + 4)), g.fillText(":", GW * 14.2, SIZE - GH / 2);
  // each panel its own place in the picture, side by side while there's room
  const area = panels.reduce((n, p) => n + p.w * p.h, 0), K = Math.min(3000, Math.sqrt((SIZE * (SIZE - GH - 8) * 0.62) / area), ...panels.map((p) => Math.min((SIZE - 4) / p.w, (SIZE - GH - 8) / p.h)));
  let px = 0, py = 0, tall = 0;
  const sheets = [false, true].map(() => ({ pos: [], uv: [], col: [], act: [], mid: [], idx: [] }));
  panels.forEach((p, i) => {
    const W = Math.ceil(p.w * K), H = Math.ceil(p.h * K);
    if (px + W > SIZE) (px = 0), (py += tall + 4), (tall = 0);
    const X = px, Y = py;
    (px += W + 4), (tall = Math.max(tall, H));
    const { pos, uv, col, act, mid, idx } = sheets[p.wheel ? 1 : 0], C = new THREE.Color();
    if (p.m) mat.uniforms.uPanel.value[i].copy(p.m);
    const i0 = i, quad = (pts, uvs, color, d, c = [0, 0]) => {
      const n = pos.length / 3;
      C.set(color);
      pts.forEach((q, i) => (pos.push(q[0], q[1], q[2] ?? 0.0006), uv.push(...(uvs?.[i] ?? [0, 0])), col.push(C.r, C.g, C.b), act.push(...d), mid.push(c[0], c[1], i0)));
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const box = (x, y, w, h, z = 0.0006) => [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]];
    const u0 = X / SIZE, u1 = (X + W) / SIZE, v1 = 1 - Y / SIZE, v0 = 1 - (Y + H) / SIZE;
    quad(box(0, 0, p.w, p.h, 0), [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], "#ffffff", [0, WHAT.on, 0, 0]);
    const cx = (x) => X + (x + p.w / 2) * K, cy = (y) => Y + (p.h / 2 - y) * K;
    if (g && p.bg) (g.fillStyle = p.bg), g.beginPath(), g.roundRect?.(X, Y, W, H, (p.round ?? 0.008) * K), g.fill();
    for (const [kind, x, y, ...o] of p.items) DRAW[kind]({ g, K, at, cx, cy, quad, box, S, low, x, y }, ...o);
  });
  const [fixed, wheel] = sheets.map(({ pos, uv, col, act, mid, idx }) => {
    if (!idx.length) return null;
    const geo = new THREE.BufferGeometry();
    for (const [k, a, n] of [["position", pos, 3], ["uv", uv, 2], ["color", col, 3], ["aDo", act, 4], ["aAt", mid, 3]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, mat);
    (mesh.name = "cabin-gauges"), (mesh.renderOrder = 3), (mesh.frustumCulled = false);
    return mesh;
  });
  if (tex) tex.needsUpdate = true;
  const put = (ids, n, lead = false) => {
    let v = Math.max(0, Math.round(n));
    for (let i = ids.length - 1; i >= 0; i--) (V[ids[i]] = lead && v === 0 && i < ids.length - 1 ? BLANK : v % 10), (v = Math.floor(v / 10));
  };
  const ev = S.curve === "ev", maxR = Math.ceil((S.redline + 400) / 1000) * 1000, maxV = topOf(S);
  return {
    fixed, wheel, mat, tex, values: V,
    set({ speed = 0, rpm = 0, gear = 0, gas = 0, brake = 0, nitro = 1, lap = 0, laps = 0, place = 0, cars = 0, time = 0, boost = gas }) {
      V[0] = ev ? pin01(gas) : pin01(rpm / maxR), (V[1] = pin01(speed / maxV)), (V[2] = nitro), (V[3] = gas), (V[4] = brake), (V[5] = pin01(boost));
      V[19] = ev ? pin01(speed / S.top) : pin01((rpm / S.redline - 0.62) / 0.36);
      put(FIGURES.kmh, Math.min(999, speed), true);
      V[9] = gear < 0 ? 12 : gear === 0 ? 11 : ev ? 13 : gear;
      for (const [k, v] of [["lap", lap], ["laps", laps], ["place", place], ["cars", cars]]) V[FIGURES[k][0]] = v > 0 ? Math.min(9, v) : BLANK;
      const s = Math.max(0, time) / 1000, m = Math.floor(s / 60) % 10, r = s % 60;
      (V[14] = m), (V[15] = Math.floor(r / 10)), (V[16] = Math.floor(r) % 10), (V[17] = Math.floor(r * 10) % 10);
    },
    dispose() {
      for (const m of [fixed, wheel]) m?.geometry.dispose();
      mat.dispose(), tex?.dispose();
    },
  };
}
/** What a car's speedometer goes up to. */
export const topOf = (S) => Math.ceil((S.top * 1.08) / 50) * 50;

const DRAW = {
  text({ g, K, at, cx, cy, x, y }, tall, words, color = "#dfe6ee", align = "center") {
    if (!g) return;
    (g.font = at(tall * K)), (g.fillStyle = color), (g.textAlign = align), g.fillText(words, cx(x), cy(y)), (g.textAlign = "center");
  },
  box({ g, K, cx, cy, x, y }, w, h, color, round = 0.004, line = null) {
    if (!g) return;
    g.beginPath(), g.roundRect?.(cx(x - w / 2), cy(y + h / 2), w * K, h * K, round * K);
    if (line) (g.strokeStyle = color), (g.lineWidth = line * K), g.stroke();
    else (g.fillStyle = color), g.fill();
  },
  line({ g, K, cx, cy, x, y }, x1, y1, wide, color) {
    if (!g) return;
    (g.strokeStyle = color), (g.lineWidth = wide * K), (g.lineCap = "round"), g.beginPath(), g.moveTo(cx(x), cy(y)), g.lineTo(cx(x1), cy(y1)), g.stroke();
  },
  dial({ g, K, at, cx, cy, quad, S, low, x, y }, r, what, o = {}) {
    // (angles as you see them: 0 to the right, + anticlockwise)
    const { from = 225, to = -45, ink = "#f1f4f8", red = "#ff3a30", needle = "#ff5a2a", face = "#07090c", label = "", ring = "#2c3138", bold = 1, step = null, sub = true, numbers = true } = o;
    const max = o.max ?? (what === "rpm" ? Math.ceil((S.redline + 400) / 1000) : what === "speed" ? topOf(S) : 10), big = step ?? (what === "rpm" ? 1 : what === "speed" ? (max > 380 ? 50 : 40) : max / 2);
    const rad = (k) => (lerp(from, to, k) * Math.PI) / 180, X = cx(x), Y = cy(y), R = r * K;
    if (g) {
      const f = g.createRadialGradient(X, Y - R * 0.3, R * 0.1, X, Y, R);
      f.addColorStop?.(0, o.glow ?? face), f.addColorStop?.(1, face);
      (g.fillStyle = f), g.beginPath(), g.arc(X, Y, R, 0, TAU), g.fill();
      (g.strokeStyle = ring), (g.lineWidth = R * 0.045), g.beginPath(), g.arc(X, Y, R * 0.975, 0, TAU), g.stroke();
      const redFrom = what === "rpm" && S.curve !== "ev" ? S.redline / 1000 / max : o.redFrom ?? 2;
      if (redFrom < 1) (g.strokeStyle = red), (g.lineWidth = R * 0.07), g.beginPath(), g.arc(X, Y, R * 0.89, -rad(redFrom), -rad(1), false), g.stroke();
      const n = Math.round(max / big), minor = sub ? (n > 9 ? 2 : 5) : 1;
      for (let i = 0; i <= n * minor; i++) {
        const k = i / (n * minor), a = rad(k), main = i % minor === 0, c = Math.cos(a), s = -Math.sin(a), r0 = main ? 0.78 : 0.86;
        (g.strokeStyle = k >= redFrom - 0.001 ? red : ink), (g.lineWidth = R * (main ? 0.035 : 0.014) * bold), g.beginPath(), g.moveTo(X + c * R * r0, Y + s * R * r0), g.lineTo(X + c * R * 0.93, Y + s * R * 0.93), g.stroke();
        if (main && numbers && r > 0.02) (g.fillStyle = k >= redFrom - 0.001 ? red : ink), (g.font = at(R * (what === "speed" ? 0.155 : 0.21))), g.fillText(String(Math.round(i / minor * big)), X + c * R * 0.6, Y + s * R * 0.6);
      }
      if (label) (g.fillStyle = o.soft ?? "#9aa3ad"), (g.font = at(R * 0.13)), g.fillText(label, X, Y + R * (o.labelAt ?? 0.42));
    }
    // the needle, a tail to it, its cap
    const L = r * 0.84, w = r * 0.028 * bold, d = [1, WHAT[what] ?? 0, rad(0), rad(1)];
    quad([[x - r * 0.2, y - w * 1.5, 0.0016], [x + L, y - w * 0.35, 0.0016], [x + L, y + w * 0.35, 0.0016], [x - r * 0.2, y + w * 1.5, 0.0016]], null, needle, d, [x, y]);
    const cap = low ? 8 : 14;
    for (let i = 0; i < cap; i += 2) {
      const p = (j) => [x + Math.cos((j / cap) * TAU) * r * 0.11, y + Math.sin((j / cap) * TAU) * r * 0.11, 0.0022];
      quad([[x, y, 0.0022], p(i), p(i + 1), p(i + 2)], null, o.cap ?? "#15181d", [3, WHAT.on, 0, 1]);
    }
  },
  num({ quad, box, g, K, at, cx, cy, x, y }, tall, what, color = "#ffffff") {
    if (what === "time") tall *= 0.86;
    const ids = FIGURES[what], w = tall * (GW / GH), gap = what === "time" ? 0.82 : 0.86, wide = ids.reduce((n, id) => n + (id == null ? 0.34 : gap), 0) * w;
    let X = x - wide / 2;
    for (const id of ids) {
      const step = (id == null ? 0.34 : gap) * w;
      if (id != null) { const u = (n) => (GW * n) / SIZE, v0 = 0, v1 = GH / SIZE; quad(box(X + step / 2, y, w, tall, 0.0012), [[0, v0], [u(1), v0], [u(1), v1], [0, v1]], color, [2, id, GW / SIZE, 0]); }
      else if (g) (g.fillStyle = color), (g.font = at(tall * K * 0.8)), g.fillText(X < x ? ":" : ".", cx(X + step / 2), cy(y));
      X += step;
    }
  },
  bar({ quad, box, x, y }, w, h, what, color, n = 14, to = null) {
    // (along its longer side, cut into n)
    const up = h > w, long = up ? h : w, A = new THREE.Color(color), B = new THREE.Color(to ?? color);
    for (let i = 0; i < n; i++) { const c = -long / 2 + (long * (i + 0.5)) / n, s = (long / n) * 0.8; quad(up ? box(x, y + c, w, s) : box(x + c, y, s, h), null, A.clone().lerp(B, i / Math.max(1, n - 1)), [3, WHAT[what], i / n, 0.12]); }
  },
  ring({ quad, x, y }, r, wide, what, color, n = 40, to = null, from = 225, end = -45) {
    const A = new THREE.Color(color), B = new THREE.Color(to ?? color), p = (k, q) => { const a = (lerp(from, end, k) * Math.PI) / 180; return [x + Math.cos(a) * q, y + Math.sin(a) * q, 0.0008]; };
    for (let i = 0; i < n; i++) { const a = i / n, b = (i + 0.8) / n; quad([p(a, r - wide), p(a, r), p(b, r), p(b, r - wide)].reverse(), null, A.clone().lerp(B, i / Math.max(1, n - 1)), [3, WHAT[what], a, 0.1]); }
  },
  leds({ quad, x, y, low }, w, n, arc = 0, size = null) {
    const s = size ?? (w / n) * 0.34;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), X = x + (k - 0.5) * w, Y = y - arc * (2 * k - 1) ** 2, c = k < 0.45 ? "#3dff62" : k < 0.75 ? "#ffd52e" : "#ff2d2d", m = low ? 4 : 8;
      const p = (j) => [X + Math.cos((j / m) * TAU) * s, Y + Math.sin((j / m) * TAU) * s, 0.0014];
      for (let j = 0; j < m; j += 2) quad([[X, Y, 0.0014], p(j), p(j + 1), p(j + 2)], null, new THREE.Color(c).multiplyScalar(2.2), [3, WHAT.shift, k * 0.94 + 0.02, 0.06]);
    }
  },
};
