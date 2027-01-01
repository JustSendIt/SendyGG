// The New Year fireworks drawn (show.js has the score): every shell of the sky in a handful of draws. A shell's numbers
// (where, when, how big, its colors) sit in one row of a small table, written once as it's lit; where each of its stars
// is, and its tail, the graphics chip works out from the time alone. So the page does next to nothing each frame, and a
// show that is joined halfway looks the same as for everybody else.
//
//   const S = createSky({ meta, room });  S.seek(t); S.update(t, dt); S.flash → how the bursts light the world now
//
// Four things are drawn: the stars with their tails (ribbons that always show you their width), what crackles and
// glitters (points), each burst's own light in its smoke (one soft disc), and the lights that fly in formation (the
// clock, 10…1, words and pictures), with beams of light from the ground. Drawn for both eyes at once in a headset, as
// everything is (vr/pair.js: only projectionMatrix differs between them).
import * as THREE from "three";
import { smooth } from "../../helpers.js";
import { SEE } from "../../vr/see.js";
import { DOES, KIND, PICTURES, SHAPES, SHELLS, buildScore, chance, swarmAt } from "./show.js";

/** How much there is to draw with: slots (shells at once), stars each, steps of a tail, points each, lights in formation. */
export const ROOM = {
  full: { slots: 52, stars: 144, steps: 6, points: 90, lights: 1500, beams: 16, pri: 2 },
  some: { slots: 40, stars: 120, steps: 5, points: 60, lights: 1100, beams: 12, pri: 2 },
  small: { slots: 28, stars: 90, steps: 4, points: 36, lights: 760, beams: 8, pri: 1 },
};
const WIDTH = 7; // (numbers a row: texels of four)

// ------------------------------------------------------------------------------------------------- what shells draw
/** A picture's outline, [[x, y]…] strokes in −1…1, y up. */
function outline(name) {
  const ring = (n, f) => Array.from({ length: n + 1 }, (_, i) => f((i / n) * Math.PI * 2));
  const arc = (x, y, r, a, b, n = 20, ry = r) => Array.from({ length: n + 1 }, (_, i) => [x + Math.cos(a + ((b - a) * i) / n) * r, y + Math.sin(a + ((b - a) * i) / n) * ry]);
  if (name === "heart") return [ring(60, (a) => [(16 * Math.sin(a) ** 3) / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.5) / 16])];
  if (name === "star") return [Array.from({ length: 11 }, (_, i) => [Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.42 : 1), Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.42 : 1)])];
  if (name === "diamond") return [[[0, -1], [-0.95, 0.25], [-0.55, 0.75], [0.55, 0.75], [0.95, 0.25], [0, -1]], [[-0.95, 0.25], [0.95, 0.25]], [[-0.36, 0.25], [0, -1], [0.36, 0.25], [0, 0.75], [-0.36, 0.25]]];
  if (name === "rocket") return [[[-0.32, -0.55], [-0.34, 0.2], [-0.22, 0.65], [0, 1], [0.22, 0.65], [0.34, 0.2], [0.32, -0.55], [-0.32, -0.55]], [[-0.33, -0.15], [-0.7, -0.62], [-0.32, -0.55]], [[0.33, -0.15], [0.7, -0.62], [0.32, -0.55]], arc(0, 0.25, 0.15, 0, Math.PI * 2), [[-0.18, -0.6], [0, -1], [0.18, -0.6]]];
  if (name === "smile") return [arc(0, 0, 0.98, 0, Math.PI * 2, 48), arc(-0.34, 0.28, 0.13, 0, Math.PI * 2, 10, 0.2), arc(0.34, 0.28, 0.13, 0, Math.PI * 2, 10, 0.2), arc(0, -0.08, 0.56, Math.PI * 1.08, Math.PI * 1.92, 18), [[-0.55, -0.24], [0.55, -0.24]]];
  if (name === "crown") return [[[-0.85, -0.6], [-0.98, 0.55], [-0.46, 0], [0, 0.8], [0.46, 0], [0.98, 0.55], [0.85, -0.6], [-0.85, -0.6]], [[-0.85, -0.36], [0.85, -0.36]]];
  if (name === "flake") return Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a), p = (u, v) => [u * c - v * s, u * s + v * c];
    return [p(0, 0), p(1, 0), p(0.62, 0), p(0.84, 0.24), p(0.62, 0), p(0.84, -0.24)];
  });
  return [ring(40, (a) => [Math.cos(a), Math.sin(a)])];
}
/** n dots evenly along strokes: [x, y, x, y, …]. */
function along(strokes, n) {
  const legs = [];
  let all = 0;
  for (const s of strokes) for (let i = 1; i < s.length; i++) {
    const d = Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
    if (d > 1e-6) legs.push([s[i - 1], s[i], all, d]), (all += d);
  }
  const out = new Float32Array(n * 2);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const at = ((i + 0.5) / n) * all;
    while (k < legs.length - 1 && at > legs[k][2] + legs[k][3]) k++;
    const [a, b, from, d] = legs[k], u = Math.min(1, (at - from) / d);
    out[i * 2] = a[0] + (b[0] - a[0]) * u;
    out[i * 2 + 1] = a[1] + (b[1] - a[1]) * u;
  }
  return out;
}

/** n dots evenly over what `name` looks like (words in two lines with "|"): the formation's places, sorted left to right. */
function formation(name, n, canvas) {
  const W = 512, H = 256, g = canvas.getContext("2d", { willReadFrequently: true });
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  g.fillStyle = g.strokeStyle = "#fff";
  g.lineJoin = g.lineCap = "round";
  const strokes = (list, s, w) => {
    g.lineWidth = w;
    for (const l of list) {
      g.beginPath();
      l.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](W / 2 + x * s, H / 2 - y * s));
      g.stroke();
    }
  };
  if (name === "clock") {
    g.lineWidth = 9;
    g.beginPath();
    g.arc(W / 2, H / 2, 116, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6, long = i % 3 === 0;
      g.lineWidth = long ? 11 : 6;
      g.beginPath();
      g.moveTo(W / 2 + Math.sin(a) * (long ? 82 : 94), H / 2 - Math.cos(a) * (long ? 82 : 94));
      g.lineTo(W / 2 + Math.sin(a) * 104, H / 2 - Math.cos(a) * 104);
      g.stroke();
    }
  } else if (name === "planet") {
    g.beginPath();
    g.arc(W / 2, H / 2, 62, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    g.lineWidth = 26;
    g.beginPath();
    g.ellipse(W / 2, H / 2, 150, 34, -0.3, 0, Math.PI);
    g.stroke();
    g.globalCompositeOperation = "source-over";
    g.lineWidth = 13;
    g.beginPath();
    g.ellipse(W / 2, H / 2, 150, 34, -0.3, -0.42, Math.PI + 0.42);
    g.stroke();
  } else if (["smile", "rocket", "heart", "diamond", "star"].includes(name)) {
    strokes(outline(name), 116, name === "heart" || name === "star" ? 16 : 10);
  } else {
    const lines = name.split("|"), wide = Math.max(...lines.map((l) => l.length));
    let px = lines.length > 1 ? 118 : 232;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const font = () => (g.font = `900 ${px}px "Luckiest Guy", "Arial Black", Impact, sans-serif`);
    font();
    const w = Math.max(...lines.map((l) => g.measureText(l).width));
    if (w > W * 0.96) (px *= (W * 0.96) / w), font();
    lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * px * 1.02 + px * 0.06));
    void wide;
  }
  // an even net of dots over what's lit: its mesh is made finer or coarser until it has as many as there are lights
  const px = g.getImageData(0, 0, W, H).data, lit = (x, y) => px[((y | 0) * W + (x | 0)) * 4] > 110 && px[((y | 0) * W + (x | 0)) * 4 + 3] > 110;
  const net = (s) => {
    const out = [];
    let row = 0;
    for (let y = s / 2; y < H; y += s * 0.866, row++) for (let x = (row % 2 ? s / 2 : 0) + s / 4; x < W; x += s) if (lit(x, y)) out.push([x, y]);
    return out;
  };
  let lo = 1.5, hi = 24;
  for (let i = 0; i < 14; i++) net((lo + hi) / 2).length > n ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
  const dots = net(hi);
  if (!dots.length) dots.push([W / 2, H / 2]);
  const r = chance(name.length * 977 + n);
  while (dots.length < n) dots.push(dots[Math.floor(r() * dots.length)]);
  dots.length = n;
  dots.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = new Float32Array(n * 2);
  dots.forEach(([x, y], i) => ((out[i * 2] = (x - W / 2) / (W / 2)), (out[i * 2 + 1] = (H / 2 - y) / (W / 2))));
  return out;
}

const table = (data, w, h) => {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};

// ------------------------------------------------------------------------------------------------------ the shaders
const PATHS = /* glsl */ `
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uS, uF;
  uniform float uT, uTall;
  vec4 S0, S1, S2, S3, S4, S5, S6;
  float kind, seed, many, does;
  vec3 X, Y;
  float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
  void read(float slot) {
    int r = int(slot + 0.5);
    S0 = texelFetch(uS, ivec2(0, r), 0); S1 = texelFetch(uS, ivec2(1, r), 0); S2 = texelFetch(uS, ivec2(2, r), 0); S3 = texelFetch(uS, ivec2(3, r), 0);
    S4 = texelFetch(uS, ivec2(4, r), 0); S5 = texelFetch(uS, ivec2(5, r), 0); S6 = texelFetch(uS, ivec2(6, r), 0);
    kind = S2.w; seed = S3.w; many = S5.z; does = S6.w;
    vec3 f = S6.xyz; // what its plane faces
    X = cross(vec3(0.0, 1.0, 0.0), f); X = length(X) > 0.01 ? normalize(X) : vec3(1.0, 0.0, 0.0);
    Y = normalize(cross(f, X));
  }
  bool has(float bit) { return mod(floor(does / bit + 0.01), 2.0) > 0.5; }
  vec3 ball(float i, float n) { float y = 1.0 - 2.0 * (i + 0.5) / n, r = sqrt(max(0.0, 1.0 - y * y)), p = i * 2.3999632 + seed * 6.2831; return vec3(cos(p) * r, y, sin(p) * r); }
  float flown(float t) { return S4.x * (1.0 - exp(-S4.y * t)); } // how far out after t s, of S4.x m
  float fallen(float t) { float k = S4.y; return S4.z * (t / k - (1.0 - exp(-k * t)) / (k * k)); }
  /** Where star i is, t s after the burst (before it, still on its way up with the sparks of its tail behind it). */
  vec3 at(float i, float t) {
    float r1 = h1(i + seed * 91.0), r2 = h1(i * 1.7 + seed * 37.0 + 3.0);
    if (kind < 6.5 && t < 0.0) {
      float s = clamp(1.0 + t / S1.w, 0.0, 1.0), lag = i / 48.0;
      return mix(S1.xyz, S0.xyz, 1.0 - (1.0 - s) * (1.0 - s)) + vec3(r1 - 0.5, -lag * 2.0, r2 - 0.5) * lag * 2.2;
    }
    vec3 down = vec3(0.0, -fallen(t), 0.0);
    if (kind < 0.5) return S0.xyz + ball(i, many) * flown(t) * (0.9 + 0.13 * r1) * (has(4.0) && mod(i, 3.0) < 0.5 ? 0.46 : 1.0) + down;
    if (kind < 1.5) { float a = 6.2831853 * i / many; return S0.xyz + (X * cos(a) + Y * sin(a)) * flown(t) * (0.97 + 0.06 * r1) + down; }
    if (kind < 2.5) {
      float arm = mod(i, 9.0), a = arm * 0.698 + seed * 6.28;
      vec3 d = normalize(vec3(cos(a), 0.3 + 1.0 * h1(arm + seed * 13.0), sin(a)) + 0.09 * vec3(r1 - 0.5, r2 - 0.5, h1(i * 3.3) - 0.5));
      return S0.xyz + d * flown(t) * (0.42 + 0.66 * r1) + down;
    }
    if (kind < 3.5) { vec2 f = texelFetch(uF, ivec2(int(i + 0.5), int(S5.w + 0.5)), 0).xy; return S0.xyz + (X * f.x + vec3(0.0, 1.0, 0.0) * f.y) * flown(t) + down; }
    if (kind < 4.5) {
      float core = floor(many * 0.58);
      if (i < core) return S0.xyz + ball(i, core) * flown(t) * 0.56 + down;
      float a = 6.2831853 * (i - core) / (many - core); return S0.xyz + (X * cos(a) + Y * sin(a)) * flown(t) * (1.12 + 0.12 * r1) + down;
    }
    if (kind < 5.5) { float arm = mod(i, 3.0), u = floor(i / 3.0) * 3.0 / many, a = arm * 2.0944 + u * 4.4 + t * 0.8; return S0.xyz + (X * cos(a) + Y * sin(a)) * flown(t) * (0.1 + 0.94 * u) + down; }
    if (kind < 6.5) {
      float g = floor(i / 4.0), j = mod(i, 4.0), ts = S4.w * 0.3;
      vec3 d = ball(g, many / 4.0), e1 = normalize(cross(d, vec3(0.31, 0.93, 0.2))), e2 = cross(d, e1), s = j < 0.5 ? e1 : j < 1.5 ? -e1 : j < 2.5 ? e2 : -e2;
      return S0.xyz + d * flown(t) + s * S4.x * 0.5 * (1.0 - exp(-2.6 * max(0.0, t - ts))) + down;
    }
    if (kind < 7.5) { float a = 6.2831853 * (i + r1) / many; vec3 o = vec3(cos(a), 0.0, sin(a)); return S0.xyz + o * (S4.x + (0.6 + r2) * 1.6 * t) + down; }
    if (kind < 8.5) { float a = r1 * 6.2831853, s = 0.17 * sqrt(r2); return S0.xyz + normalize(vec3(cos(a) * s, 1.0, sin(a) * s)) * flown(t) + down; }
    float lag = i * 0.021, a = S5.w + max(0.0, t) * 0.42; // (a rocket round the land, its sparks behind it)
    return vec3(S0.x + sin(a) * S4.x, S0.y + sin(t * 0.9 + seed * 6.0) * 16.0, S0.z - cos(a) * S4.x) + (vec3(r1, r2, h1(i * 2.7)) - 0.5) * lag * 9.0 - vec3(0.0, lag * lag * 1.6, 0.0);
  }
`;
const STARS_V = /* glsl */ `
  ${PATHS}
  attribute vec4 a; // its shell, which star, how far back along its tail (0…1), which edge (−1, 1)
  varying vec3 vC; varying vec2 vU;
  void main() {
    read(a.x);
    float i = a.y, T = uT - S0.w, t = T, tail = S5.x, life = S4.w, b = 0.0;
    vec3 col = S2.rgb;
    bool on = S0.y > -900.0 && i < many;
    if (kind > 6.5 && kind < 8.5) { // (a waterfall, a fountain: every spark again and again)
      float L = kind < 7.5 ? 5.4 : 2.7, u = fract(T / L + h1(i * 3.1 + seed * 17.0));
      t = u * L; on = on && T - t > 0.0 && T - t < life;
      b = (1.0 - u) * (kind < 7.5 ? 0.85 : 1.1) * (0.6 + 0.4 * h1(i + floor(uT * 12.0)));
      col = mix(S2.rgb, S3.rgb, u);
    } else if (kind > 8.5) { t = T - i * 0.021; on = on && t > 0.0; b = pow(max(0.0, 1.0 - i / many), 1.4) * 1.5 * smoothstep(0.0, 0.8, T) * smoothstep(life, life - 1.5, T); col = mix(vec3(1.3, 1.1, 0.8), S2.rgb, smoothstep(0.0, 0.16, i / many)); }
    else if (T < 0.0) { t = T - i * 0.0075; float s = 1.0 + t / S1.w; on = on && i < 48.0 && s > 0.0; b = (1.0 - i / 48.0) * 0.75; col = mix(vec3(1.0, 0.72, 0.32), S2.rgb, 0.3); tail = 0.05; }
    else {
      float mine = life * (0.7 + 0.3 * h1(i * 5.3 + seed * 7.0)), q = clamp(T / mine, 0.0, 1.0);
      b = pow(1.0 - q, 1.05) * (1.1 + 1.3 * exp(-T * 4.0)) * (0.08 + 0.92 * smoothstep(0.02, 0.5, 1.0 - exp(-S4.y * T))); // (close together at first: dim, or they would be one white ball)
      col = has(4.0) ? (mod(i, 3.0) < 0.5 ? S3.rgb : S2.rgb) : kind > 2.5 && kind < 4.5 && i >= floor(many * 0.58) && kind > 3.5 ? S3.rgb : mix(S2.rgb, S3.rgb, smoothstep(0.34, 0.68, q));
      if (kind > 2.5 && kind < 3.5) b = smoothstep(0.0, 0.25, T) * (1.0 - smoothstep(0.68, 1.0, T / life)) * 0.95; // (a picture: it stays, whole, then goes)
      if (has(2.0)) b *= q > 0.22 ? step(0.6, h1(i + floor(uT * 9.0 + i * 0.37))) * 1.7 : 0.7;
      on = on && T < (kind > 2.5 && kind < 3.5 ? life : mine);
    }
    float back = a.z * tail;
    bool rising = kind < 6.5 && T < 0.0;
    vec3 p = at(i, rising ? t - back : max(t - back, 0.0)), p2 = at(i, rising ? t - back - 0.03 : max(t - back - 0.03, 0.0));
    bool drawn = kind > 2.5 && kind < 3.5 && !rising; // (a picture: each star reaches to the next along its outline, one clean line)
    if (drawn) {
      int r = int(S5.w + 0.5), j = int(i + 0.5);
      vec2 f0 = texelFetch(uF, ivec2(j, r), 0).xy, f1 = texelFetch(uF, ivec2(min(j + 1, int(many + 0.5) - 1), r), 0).xy;
      vec3 q0 = at(i, t), q1 = distance(f0, f1) < 0.13 ? at(min(i + 1.0, many - 1.0), t) : q0;
      p = mix(q0, q1, a.z); p2 = q0 - (q1 - q0) - vec3(0.0, 1e-3, 0.0);
    }
    vec3 m = (viewMatrix * vec4(p, 1.0)).xyz, m2 = (viewMatrix * vec4(p2, 1.0)).xyz, d = m - m2;
    d = length(d) > 1e-4 ? normalize(d) : vec3(0.0, 1.0, 0.0);
    vec3 s = cross(d, normalize(m)); s = length(s) > 1e-3 ? normalize(s) : vec3(1.0, 0.0, 0.0);
    float dot1 = -m.z * 2.0 / (projectionMatrix[1][1] * uTall), want = S5.y * (rising ? 0.8 : 1.0), w = max(want, dot1 * 2.5); // (never thinner than three dots: the glow round them would flicker)
    b *= min(1.0, 0.42 + 0.58 * want / w);
    m += s * w * a.w * 0.62 * (1.0 - 0.62 * a.z) + d * w * 0.55 * (a.z < 0.01 ? 1.0 : a.z > 0.99 ? -1.0 : 0.0);
    vC = col * b * 2.3 * (drawn ? 0.85 + 0.3 * sin(uT * 9.0 + i * 1.9) : 1.0); vU = vec2(a.w, drawn ? 0.3 : a.z);
    gl_Position = on && m.z < -1.0 ? projectionMatrix * vec4(m, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const STARS_F = /* glsl */ `
  varying vec3 vC; varying vec2 vU;
  void main() {
    float e = 1.0 - vU.x * vU.x, t = 1.0 - vU.y, k = e * e * (0.12 + 0.88 * t * t);
    gl_FragColor = vec4(vC * k + vec3(dot(vC, vec3(0.34))) * smoothstep(0.55, 1.0, e) * t * t * t * 0.7, 1.0);
  }`;
const POINTS_V = /* glsl */ `
  ${PATHS}
  attribute vec2 a; // its shell, its number
  varying vec3 vC;
  void main() {
    read(a.x);
    float T = uT - S0.w, life = S4.w, r1 = h1(a.y * 1.31 + seed * 51.0), r2 = h1(a.y * 2.17 + seed * 23.0), i = floor(r1 * many), b = 0.0, size = 1.5;
    vec3 p = S0.xyz; bool on = S0.y > -900.0 && T > 0.0;
    if (kind > 8.5) { float age = r2 * 2.6; float back = T - age; on = on && back > 0.0 && T < life + 2.0; p = at(0.0, max(back, 0.0)) + (vec3(r1, h1(a.y * 4.0), h1(a.y * 7.0)) - 0.5) * age * 7.0 - vec3(0.0, age * age * 2.0, 0.0); b = (1.0 - age / 2.6) * step(0.45, h1(a.y + floor(uT * 15.0))) * 1.5; }
    else if (has(1.0)) { float te = life * (0.4 + 0.5 * r2), dt = T - te; on = on && dt > 0.0 && dt < 0.2; p = at(i, te) + ball(a.y, 90.0) * 5.0 * (1.0 - exp(-9.0 * max(dt, 0.0))); b = 3.4 * (1.0 - dt / 0.2); size = 1.9; }
    else if (has(8.0)) { float te = life * (0.08 + 0.72 * r2), dt = T - te; on = on && dt > 0.0 && dt < 1.1; p = at(i, te) - vec3(0.0, dt * 3.4, 0.0); b = (1.0 - dt / 1.1) * step(0.5, h1(a.y + floor(uT * 13.0))) * 1.7; size = 1.0; }
    else on = false;
    vec4 m = viewMatrix * vec4(p, 1.0);
    vC = mix(vec3(1.0, 0.86, 0.6), S2.rgb, has(1.0) ? 0.25 : 0.45) * b;
    gl_Position = on && m.z < -1.0 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = clamp(size * 0.5 * projectionMatrix[1][1] * uTall / max(1.0, -m.z), 1.6, 9.0);
  }`;
const POINTS_F = /* glsl */ `
  varying vec3 vC;
  void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float g = 1.0 - d; gl_FragColor = vec4(vC * (g * g + smoothstep(0.45, 0.0, d)), 1.0); }`;
const GLOW_V = /* glsl */ `
  ${PATHS}
  attribute vec3 a; // its shell, the corner
  uniform vec3 uLit; // (the other bursts' light on this one's smoke)
  varying vec3 vC; varying vec2 vU; varying float vSeed;
  void main() {
    read(a.x);
    float T = uT - S0.w, big = S4.x, b = 0.0; vec3 p = S0.xyz, col = S2.rgb;
    bool on = S0.y > -900.0 && T > -0.01;
    if (kind < 6.5) { b = 1.1 * exp(-T * 5.5) + 0.2 * exp(-T * 1.3); big *= 1.25 + 0.5 * (1.0 - exp(-T * 2.0)); p.y -= T * 1.2; on = on && T < S4.w; col = mix(vec3(1.0, 0.95, 0.85), S2.rgb, smoothstep(0.0, 0.25, T)) * b + uLit * 0.1 * smoothstep(0.3, 1.2, T) * (1.0 - smoothstep(0.6, 1.0, T / S4.w)); }
    else if (kind > 8.5) { p = at(0.0, T); big = 26.0; on = on && T < S4.w; col = vec3(1.0, 0.8, 0.5) * 0.55 * smoothstep(0.0, 0.8, T) * smoothstep(S4.w, S4.w - 1.5, T); }
    else if (kind > 7.5) { big *= 0.5; p.y += big * 0.5; on = on && T < S4.w; col = S2.rgb * 0.16 * smoothstep(0.0, 1.5, T) * smoothstep(S4.w, S4.w - 1.5, T); }
    else on = false;
    vec4 m = viewMatrix * vec4(p, 1.0); m.xy += a.yz * big;
    vC = col; vU = a.yz; vSeed = seed;
    gl_Position = on && m.z < -1.0 && max(col.r, max(col.g, col.b)) > 0.006 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const GLOW_F = /* glsl */ `
  varying vec3 vC; varying vec2 vU; varying float vSeed;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
  void main() {
    float r = dot(vU, vU); if (r > 1.0) discard;
    float k = exp(-r * 4.2) * (1.0 - r) * (0.55 + 0.9 * n(vU * 3.1 + vSeed * 40.0));
    gl_FragColor = vec4(vC * k * 0.42, 1.0);
  }`;
const LIGHTS_V = /* glsl */ `
  precision highp float;
  precision highp sampler2D;
  attribute float a;
  uniform sampler2D uW; uniform float uA, uB, uK, uT, uOn, uTall, uSize, uMany; uniform vec3 uAt, uX; uniform vec4 uHands;
  varying vec3 vC;
  float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
  vec2 place(float row) {
    if (uHands.z > 0.5 && a < 130.0) { bool sec = a < 52.0; float u = sec ? a / 52.0 : (a - 52.0) / 78.0, g = sec ? uHands.x : uHands.y, l = sec ? 0.37 : 0.27 * (u < 0.5 ? 2.0 * u : 2.0 * u - 1.0); return vec2(sin(g), cos(g)) * (sec ? u * l : l) + (sec ? vec2(0.0) : vec2(cos(g), -sin(g)) * (u < 0.5 ? 0.007 : -0.007)); }
    return texelFetch(uW, ivec2(int(a + 0.5), int(row + 0.5)), 0).xy;
  }
  void main() {
    float r = h1(a), d = r * 0.3, k = smoothstep(d, d + 0.7, uK);
    vec2 q = mix(texelFetch(uW, ivec2(int(a + 0.5), int(uA + 0.5)), 0).xy, place(uB), k);
    float arc = sin(k * 3.14159), on = smoothstep(r * 0.6, r * 0.6 + 0.4, uOn);
    q += vec2(sin(uT * 0.9 + a), cos(uT * 1.1 + a * 1.7)) * 0.0022 + vec2(h1(a + 9.0) - 0.5, h1(a + 5.0) - 0.5) * arc * 0.18;
    vec3 z = cross(uX, vec3(0.0, 1.0, 0.0));
    vec3 p = uAt + (uX * q.x + vec3(0.0, q.y, 0.0) + z * (h1(a + 7.0) - 0.5) * arc * 0.4) * uSize - vec3(0.0, (1.0 - on) * (40.0 + 50.0 * r), 0.0);
    vec4 m = viewMatrix * vec4(p, 1.0);
    float hue = clamp(0.5 + q.y * 1.5, 0.0, 1.0);
    vC = mix(vec3(0.55, 1.0, 0.05), vec3(1.0, 0.72, 0.2), hue) * (uHands.z > 0.5 && a < 130.0 ? 1.5 : 1.0);
    vC = mix(vC, vec3(1.0, 0.97, 0.88), 0.28 + 0.2 * sin(uT * 3.0 + a * 0.7)) * (1.9 * on * (0.85 + 0.15 * sin(uT * 7.0 + a * 2.3)));
    gl_Position = on > 0.01 && m.z < -1.0 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = clamp(uSize * 0.0135 * sqrt(1500.0 / uMany) * projectionMatrix[1][1] * uTall / max(1.0, -m.z), 2.0, 12.0);
  }`;
const BEAMS_V = /* glsl */ `
  precision highp float;
  attribute vec3 a; // which beam, how far along it, which edge
  uniform vec4 uMid; uniform float uT, uOn, uMany; uniform vec3 uC1, uC2;
  varying vec3 vC; varying vec2 vU;
  void main() {
    float g = a.x * 6.2831853 / uMany, w = a.x * 2.1;
    vec3 base = vec3(uMid.x + sin(g) * uMid.w, uMid.y, uMid.z - cos(g) * uMid.w);
    vec3 dir = normalize(vec3(sin(uT * 0.34 + w) * 0.55 + sin(g) * 0.25, 1.0, cos(uT * 0.29 + w * 1.3) * 0.55 - cos(g) * 0.25));
    vec3 m = (viewMatrix * vec4(base + dir * a.y * 420.0, 1.0)).xyz, d = (viewMatrix * vec4(dir, 0.0)).xyz;
    vec3 s = cross(d, normalize(m)); s = length(s) > 1e-3 ? normalize(s) : vec3(1.0, 0.0, 0.0);
    m += s * a.z * (1.2 + a.y * 15.0);
    vC = mix(uC1, uC2, mod(a.x, 2.0)) * uOn; vU = vec2(a.z, a.y);
    gl_Position = uOn > 0.005 ? projectionMatrix * vec4(m, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const BEAMS_F = /* glsl */ `
  varying vec3 vC; varying vec2 vU;
  void main() { float e = 1.0 - abs(vU.x), t = 1.0 - vU.y; gl_FragColor = vec4(vC * e * e * t * t * smoothstep(0.0, 0.03, vU.y) * 0.16, 1.0); }`;

const light = (o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide, ...o });

// ---------------------------------------------------------------------------------------------------------- the sky
/** meta: the world's api (world.js). room: one of ROOM. onEvent(e, where): each shell as it's lit (sound.js). */
export function createSky({ meta, room = ROOM.full, onEvent = null, reduced = false }) {
  const mid = { x: meta.layout?.palace?.x ?? meta.layout?.center?.[0] ?? 0, z: meta.layout?.palace?.z ?? meta.layout?.center?.[1] ?? 0 };
  const deck = meta.layout?.palace?.deck ?? { y: 145, r: 40 };
  const score = buildScore({ ...mid, top: deck.y, deckR: deck.r + 0.6 });
  const { slots, stars, steps, points, lights, beams } = room;
  const root = new THREE.Group();
  root.name = "fireworks";

  const rows = new Float32Array(WIDTH * slots * 4), T = table(rows, WIDTH, slots);
  for (let i = 0; i < slots; i++) rows[i * WIDTH * 4 + 1] = -999;
  const shapes = new Float32Array(stars * SHAPES.length * 4);
  SHAPES.forEach((name, r) => along(outline(name), stars).forEach((v, i) => (shapes[(r * stars + (i >> 1)) * 4 + (i & 1)] = v)));
  const F = table(shapes, stars, SHAPES.length);
  const shared = { uS: { value: T }, uF: { value: F }, uT: { value: 0 }, uTall: { value: 1080 } };

  // the stars and their tails: a ribbon each
  const edge = (steps + 1) * 2, A = new Int16Array(slots * stars * edge * 4), I = new Uint32Array(slots * stars * steps * 6);
  let v = 0, k = 0;
  for (let s = 0; s < slots; s++) for (let i = 0; i < stars; i++) {
    const at = v / 4;
    for (let j = 0; j <= steps; j++) for (const e of [-1, 1]) (A[v++] = s), (A[v++] = i), (A[v++] = Math.round((j / steps) * 1000)), (A[v++] = e);
    for (let j = 0; j < steps; j++) {
      const q = at + j * 2;
      (I[k++] = q), (I[k++] = q + 1), (I[k++] = q + 2), (I[k++] = q + 2), (I[k++] = q + 1), (I[k++] = q + 3);
    }
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("a", new THREE.BufferAttribute(A, 4));
  starGeo.setIndex(new THREE.BufferAttribute(I, 1));
  const starMat = light({ uniforms: shared, vertexShader: STARS_V.replace("void main() {\n    read(a.x);", "void main() {\n    vec4 a = vec4(aa.xy, aa.z * 0.001, aa.w);\n    read(a.x);").replace("attribute vec4 a;", "attribute vec4 aa;"), fragmentShader: STARS_F });
  starGeo.setAttribute("aa", starGeo.getAttribute("a"));
  starGeo.deleteAttribute("a");
  const starMesh = new THREE.Mesh(starGeo, starMat);

  const B = new Float32Array(slots * points * 2);
  for (let s = 0, n = 0; s < slots; s++) for (let i = 0; i < points; i++) (B[n++] = s), (B[n++] = i);
  const pointGeo = new THREE.BufferGeometry();
  pointGeo.setAttribute("a", new THREE.BufferAttribute(B, 2));
  const pointMesh = new THREE.Points(pointGeo, light({ uniforms: shared, vertexShader: POINTS_V, fragmentShader: POINTS_F }));

  const C = new Float32Array(slots * 4 * 3), CI = new Uint16Array(slots * 6);
  for (let s = 0; s < slots; s++) {
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], j) => C.set([s, x, y], (s * 4 + j) * 3));
    CI.set([0, 1, 2, 0, 2, 3].map((q) => q + s * 4), s * 6);
  }
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("a", new THREE.BufferAttribute(C, 3));
  glowGeo.setIndex(new THREE.BufferAttribute(CI, 1));
  const glowMat = light({ uniforms: { ...shared, uLit: { value: new THREE.Vector3() } }, vertexShader: GLOW_V, fragmentShader: GLOW_F });
  const glowMesh = new THREE.Mesh(glowGeo, glowMat);

  // the lights in formation
  const words = new Float32Array(lights * PICTURES.length * 4), W = table(words, lights, PICTURES.length);
  const D = new Float32Array(lights).map((_, i) => i);
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute("a", new THREE.BufferAttribute(D, 1));
  lightGeo.setDrawRange(0, lights); // (no "position" here to count them by: without this nothing is drawn)
  const lightU = { uW: { value: W }, uA: { value: 0 }, uB: { value: 0 }, uK: { value: 1 }, uT: shared.uT, uOn: { value: 0 }, uTall: shared.uTall, uSize: { value: 105 }, uMany: { value: lights }, uAt: { value: new THREE.Vector3(0, -999, 0) }, uX: { value: new THREE.Vector3(1, 0, 0) }, uHands: { value: new THREE.Vector4() } };
  const lightMesh = new THREE.Points(lightGeo, light({ uniforms: lightU, vertexShader: LIGHTS_V, fragmentShader: POINTS_F }));
  // (the pictures are drawn one a frame as the page has time: the first is wanted six seconds in)
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ready = new Set();
  function drawPicture(name) {
    const r = PICTURES.indexOf(name);
    if (r < 0 || ready.has(name)) return;
    ready.add(name);
    formation(name, lights, canvas).forEach((x, i) => (words[(r * lights + (i >> 1)) * 4 + (i & 1)] = x));
    W.needsUpdate = true;
  }

  // the beams
  const E = new Float32Array(beams * 14 * 3), EI = [];
  for (let b = 0, n = 0; b < beams; b++) {
    for (let j = 0; j < 7; j++) for (const e of [-1, 1]) (E[n++] = b), (E[n++] = (j / 6) ** 1.6), (E[n++] = e);
    for (let j = 0; j < 6; j++) { const q = b * 14 + j * 2; EI.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
  }
  const beamGeo = new THREE.BufferGeometry();
  beamGeo.setAttribute("a", new THREE.BufferAttribute(E, 3));
  beamGeo.setIndex(EI);
  const beamU = { uMid: { value: new THREE.Vector4(mid.x, 1, mid.z, 150) }, uT: shared.uT, uOn: { value: 0 }, uMany: { value: beams }, uC1: { value: new THREE.Vector3(1, 0.72, 0.2) }, uC2: { value: new THREE.Vector3(0.7, 1, 0.1) } };
  const beamMesh = new THREE.Mesh(beamGeo, light({ uniforms: beamU, vertexShader: BEAMS_V, fragmentShader: BEAMS_F }));

  const all = [glowMesh, beamMesh, starMesh, pointMesh, lightMesh];
  all.forEach((m, i) => {
    m.frustumCulled = false; // (where anything is, only the chip knows)
    m.matrixAutoUpdate = false;
    m.renderOrder = 6 + i * 0.1;
    m.name = ["fireworks-glow", "fireworks-beams", "fireworks-stars", "fireworks-sparks", "fireworks-lights"][i];
    root.add(m);
  });
  meta.scene.add(root);

  // --- lighting shells as their time comes ------------------------------------------------------------------------
  const held = Array.from({ length: slots }, () => ({ until: -1, e: null, c: [0, 0, 0], at: 0, x: 0, y: 0, z: 0, loud: 0 }));
  const eye = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3();
  let next = 0, now = 0;
  const flash = { r: 0, g: 0, b: 0, k: 0 }, want = { r: 0, g: 0, b: 0 };

  /** Lights one shell into a free row; its place, or null when there is no room for it. */
  function lightUp(e, t, quiet) {
    if (e.pri > room.pri || (reduced && e.pri > 0)) return null;
    let s = held.findIndex((h) => h.until < t);
    if (s < 0 && e.pri === 0) { // (one right in front of you takes the place of a far one that's nearly done)
      let left = 2.2;
      held.forEach((h, i) => h.e && h.e.pri > 0 && h.at < t && h.until - t < left && ((left = h.until - t), (s = i)));
    }
    if (s < 0) return null;
    const S = SHELLS[e.shell], H = held[s];
    let { x, y, z } = e, [fx, fy, fz] = e.from;
    meta.camera.getWorldPosition(eye);
    if (e.look != null) { // (in front of you: near, and as high over you as it would be over the ground)
      meta.camera.getWorldDirection(fwd);
      const yaw = Math.atan2(fwd.x, -fwd.z) + (e.look * Math.PI) / 180, base = Math.max(0, eye.y * 0.62 - 20);
      x = eye.x + Math.sin(yaw) * e.far;
      z = eye.z - Math.cos(yaw) * e.far;
      y = e.y * 0.82 + base;
      (fx = x + (e.seed - 0.5) * 24), (fz = z + (e.seed * 7 % 1 - 0.5) * 24), (fy = Math.max(1, base * 0.5));
    }
    // its plane: a picture faces you, a ring or a planet's belt is tipped at random
    if (S.kind === KIND.shape) tmp.set(eye.x - x, 0, eye.z - z).normalize();
    else tmp.set(Math.sin(e.seed * 40) * 0.8, 0.75 + 0.5 * Math.sin(e.seed * 91), Math.cos(e.seed * 40) * 0.8).normalize();
    if (S.kind === KIND.spiral) tmp.set(eye.x - x, (eye.y - y) * 0.6 + 40, eye.z - z).normalize();
    const extra = S.kind === KIND.shape ? Math.max(0, SHAPES.indexOf(e.shape)) : S.kind === KIND.flyer ? (e.az * Math.PI) / 180 : 0;
    const fall = S.kind === KIND.fountain ? 2 * e.size : S.fall, size = S.kind === KIND.fountain ? e.size * 2.3 : e.size;
    rows.set([x, y, z, e.at, fx, fy, fz, Math.max(0.05, e.rise), ...e.c1, S.kind, ...e.c2, e.seed, size, S.drag, S.kind === KIND.fountain ? fall * 0.42 : fall, e.life, S.tail, S.wide, Math.min(S.n, stars), extra, tmp.x, tmp.y, tmp.z, S.does], s * WIDTH * 4);
    T.needsUpdate = true;
    Object.assign(H, { until: e.at + e.life + 0.3, e, at: e.at, x, y, z, c: e.c1, loud: S.loud, size: e.size, kind: S.kind });
    if (!quiet) onEvent?.(e, { x, y, z }, S);
    return H;
  }
  /** To any second of the show: what would still be in the sky there is lit, without its sound. */
  function seek(t) {
    for (let i = 0; i < slots; i++) (held[i].until = -1), (rows[i * WIDTH * 4 + 1] = -999);
    T.needsUpdate = true;
    now = t;
    next = 0;
    while (next < score.length && score[next].at - score[next].rise <= t) {
      const e = score[next++];
      if (e.at + e.life > t) lightUp(e, t, true);
    }
    group = -1;
  }

  // --- the formation: its place in the sky is chosen as it lights up, in front of you; it stays there ---------------
  let group = -1, on = 0, shown = -1, before = 0, k0 = 1, place = false;
  function formationAt(t, dt) {
    const s = swarmAt(t);
    if (!s) {
      on = Math.max(0, on - dt * 1.1);
      if (on === 0) (shown = -1), (place = false);
      return;
    }
    if (s.i !== group) {
      group = s.i;
      drawPicture(s.what);
      const row = PICTURES.indexOf(s.what);
      before = shown < 0 ? row : shown;
      shown = row;
      k0 = 0;
      // (where you look when it starts; the next word stays there, unless you've turned away)
      meta.camera.getWorldPosition(eye);
      meta.camera.getWorldDirection(fwd);
      const yaw = Math.atan2(fwd.x, -fwd.z), A = lightU.uAt.value, off = Math.abs(((Math.atan2(A.x - eye.x, -(A.z - eye.z)) - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (!place || off > (SEE.now ? 0.5 : Math.min(0.5, Math.atan(Math.tan((meta.camera.fov * Math.PI) / 360) * meta.camera.aspect) * 0.34))) {
        if (place) on = 0; // (it comes up anew where you look now)
        place = true;
        const far = 235;
        A.set(eye.x + Math.sin(yaw) * far, Math.max(eye.y + 74, 118), eye.z - Math.cos(yaw) * far);
        lightU.uX.value.set(Math.cos(yaw), 0, Math.sin(yaw));
      }
    }
    const quick = s.to - s.from < 1.5;
    k0 = Math.min(1, k0 + dt / (quick ? 0.4 : 1.7));
    on = Math.min(1, on + dt / (quick ? 0.3 : 1.6));
    const clock = s.what === "clock";
    lightU.uHands.value.set((t / 60) * Math.PI * 2, ((t - 60) / 3600) * Math.PI * 2, clock ? 1 : 0, 0);
    lightU.uA.value = before;
    lightU.uB.value = shown;
    lightU.uK.value = k0;
    const pulse = quick ? 1 + 0.25 * Math.max(0, 1 - (t - s.from) * 3) : 1;
    // (as wide as the screen has room for: a phone held upright sees far less to the sides)
    const c = meta.camera, room4 = SEE.now ? 1 : (Math.tan((c.fov * Math.PI) / 360) * c.aspect * 235 * 0.88) / 118;
    lightU.uSize.value = (clock ? 128 : quick ? 118 : 108) * pulse * Math.min(1, clock ? room4 * 1.7 : quick ? room4 * 1.9 : room4);
  }

  /** Every frame. t: the show's second; tall: the picture's height in dots. */
  function update(t, dt, tall = 1080) {
    now = t;
    shared.uT.value = t;
    shared.uTall.value = tall;
    while (next < score.length && score[next].at - score[next].rise <= t) lightUp(score[next++], t, false);
    // (the next pictures, one a frame, ahead of time)
    const soon = PICTURES.find((p) => !ready.has(p));
    if (soon && Math.random() < 0.2) drawPicture(soon);
    formationAt(t, dt);
    lightU.uOn.value = on;
    const show = smooth(16, 30, t) * (1 - smooth(576, 590, t)), slow = smooth(236, 246, t) * (1 - smooth(290, 300, t));
    beamU.uOn.value = reduced ? show * 0.4 : show * (1 - 0.7 * slow) * (0.85 + 0.35 * Math.sin(t * 2.2));
    let top = -1, r = 0, g = 0, b = 0;
    for (let i = 0; i < slots; i++) {
      const H = held[i];
      if (H.until < t) {
        if (rows[i * WIDTH * 4 + 1] > -900) (rows[i * WIDTH * 4 + 1] = -999), (T.needsUpdate = true);
        continue;
      }
      top = i;
      const age = t - H.at;
      if (age < 0 || age > 3 || H.kind > 6.5) continue;
      const d = Math.hypot(H.x - eye.x, H.y - eye.y, H.z - eye.z), w = (Math.exp(-age * 3.4) * H.size * H.size) / (26 * 26 + 0.05 * d * d);
      (r += H.c[0] * w), (g += H.c[1] * w), (b += H.c[2] * w);
    }
    starGeo.setDrawRange(0, (top + 1) * stars * steps * 6);
    pointGeo.setDrawRange(0, (top + 1) * points);
    glowGeo.setDrawRange(0, (top + 1) * 6);
    starMesh.visible = pointMesh.visible = glowMesh.visible = top >= 0;
    lightMesh.visible = on > 0;
    beamMesh.visible = beamU.uOn.value > 0.005;
    // the light they throw: up fast, down slowly, and never past a soft ceiling (no flicker)
    const most = Math.max(r, g, b, 1e-6), cap = (1.25 * most) / (1.25 + most) / most;
    (want.r = r * cap), (want.g = g * cap), (want.b = b * cap);
    for (const c of ["r", "g", "b"]) flash[c] += (want[c] - flash[c]) * (1 - Math.exp(-dt * (want[c] > flash[c] ? 11 : 2.4)));
    flash.k = Math.max(flash.r, flash.g, flash.b);
    glowMat.uniforms.uLit.value.set(flash.r, flash.g, flash.b);
    meta.camera.getWorldPosition(eye);
  }

  return {
    root,
    score,
    seek,
    update,
    flash,
    get now() {
      return now;
    },
    /** What's lit at the moment (the tests, the playtests). */
    lit: () => held.filter((h) => h.until >= now).length,
    held,
    /** Every shader made ready before the first shell (no hitch as the show starts). */
    async warm(compile) {
      for (const m of all) m.visible = true;
      starGeo.setDrawRange(0, 0), pointGeo.setDrawRange(0, 0), glowGeo.setDrawRange(0, 0);
      try {
        await compile?.(root);
      } catch {}
    },
    dispose() {
      meta.scene.remove(root);
      for (const g of [starGeo, pointGeo, glowGeo, lightGeo, beamGeo]) g.dispose();
      for (const m of all) m.material.dispose();
      for (const t of [T, F, W]) t.dispose();
    },
  };
}
