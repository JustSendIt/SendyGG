// The ground of Send Royale Arenas' maps, and the country past their walls: engine/land.js's open ground (sand, snow,
// grass, ballast) running out to the haze, its hills or dunes, and on it what people laid: flagstones half lost in the
// sand, setts with flag walks, a dock's asphalt with its bays painted, an apron of concrete slabs, trodden snow. Where
// each lies is painted as one picture over the map (`PLAN[id]`, from its layout), its edges sharp at your feet.
//   const G = yield* groundInSteps({ root, map, low, lit })   G.dispose()        (a step a stroke: engine/breath.js inSteps)
import * as THREE from "three";
import { fairDice, farSteps, landMaterial, scan } from "../../engine/land.js";
import { fbm } from "../nature.js";
import { smooth } from "../../helpers.js";

/** Rolling noise, 0 … 1. */
const roll = (x, z, oct = 4, s = 0) => Math.min(1, Math.max(0, 0.5 + 0.62 * fbm(x, 0.5, z, s, oct)));
const FLAGS = 1, SETTS = 2, TAR = 3, APRON = 4, TROD = 5, PAD = 26; // (PAD: m of ground painted past the walls)
const SAND = { a: ["Ground093C", 0.33, "#c4a272", "#dcc398"], b: ["Ground054", 0.36, "#a57f54"], rock: ["#c79a68", "#8a5f3c"], beds: 0.55, bedsM: 5, steep: [0.3, 0.46], bare: 0.28 };
const GRASS = { a: ["Grass004", 0.4, "#57702f", "#86984a"], b: ["Ground054", 0.36, "#8b7756"], rock: ["#a39c90", "#585349"], beds: 0.3, steep: [0.24, 0.4], bare: 0.3, sheen: 0.3 };
const GRAVEL = { a: ["Gravel043", 0.42, "#77726b", "#8e877d"], b: ["Ground054", 0.4, "#5f5448"], rock: ["#8c8880", "#57544d"], bare: 0.5, steep: [0.24, 0.42] };
const SNOW = { a: ["Snow014", 0.28, "#dfe8f3", "#f3f7fc"], b: ["Snow014", 0.4, "#cdd9e8"], rock: ["#7f8791", "#454c57"], beds: 0.5, bedsM: 9, steep: [0.3, 0.5], bare: 0.35, verge: 0, sheen: 0.4 };
const hills = (h, from, to, k = 0.0035) => (x, z, r) => smooth(from, to, r) * h * (0.25 + 0.9 * roll(x * k + 5, z * k, 4) ** 1.25);
/** Each map: what lies there (land), what's laid on it (kind), its lines' color, how the country rises past r m. */
const RECIPE = {
  market: { land: SAND, kind: FLAGS, tone: "#c9ab7c", up: (x, z, r) => 7 * smooth(90, 260, r) * roll(x * 0.012 + z * 0.004, z * 0.006, 3) + smooth(700, 1500, r) * 190 * smooth(0.5, 0.62, roll(x * 0.0016 + 3, z * 0.0016, 3)) * (0.8 + 0.3 * roll(x * 0.006, z * 0.006, 3)) },
  quarter: { land: { ...GRASS, bare: 0.2 }, kind: SETTS, tone: "#8f8472", up: hills(130, 260, 1300) },
  port: { land: GRAVEL, kind: TAR, line: "#e0b13a", up: (x, z, r) => (z > 43 ? -9 * smooth(43, 46, z) : smooth(420, 1600, r) * 170 * roll(x * 0.0028 + 2, z * 0.0028, 4) ** 1.3) },
  station: { land: SNOW, kind: TROD, up: (x, z, r) => smooth(66, 150, r) * 9 * roll(x * 0.02, z * 0.02, 3) + smooth(190, 1100, r) * 620 * (1 - Math.abs(2 * roll(x * 0.0021 + 7, z * 0.0021, 5, 9) - 1)) ** 2.2 },
  hangar: { land: { ...GRASS, bare: 0.24 }, kind: APRON, line: "#e8b92e", up: hills(210, 700, 2400, 0.0021) },
  temple: { land: { ...GRASS, a: ["Grass004", 0.4, "#3f5f26", "#6b8a38"], bare: 0.6 }, kind: FLAGS, tone: "#8c8b78", moss: 1, up: (x, z, r) => smooth(62, 170, r) * 34 * roll(x * 0.013 + 4, z * 0.013, 3) + smooth(150, 800, r) * 230 * roll(x * 0.004, z * 0.004, 4) ** 1.2 },
  railyard: { land: GRAVEL, kind: TAR, line: "#c9ccd2", wet: 1, up: hills(120, 300, 1500) },
  suburb: { land: GRASS, kind: TAR, line: "#e9e6da", up: hills(150, 240, 1400) },
};

/* ---------- where it's laid: [paving, lines, walks] painted over the map ---------- */
const PLAN = {
  market(P) {
    P.on(-14, -21, 14, 12), P.on(-47, -11.5, 47, 11.5), P.on(-12, 12, 12, 29), P.on(-60, -30.5, 60, -24.5), P.on(-60, 26.5, 60, 31.5), P.both((s) => (P.on(-39 * s - 2, 12, -39 * s + 2, 27), P.on(-54 * s - 5, -13, -54 * s + 5, 13), P.on(-24 * s - 3, -24, -24 * s + 3, -11)));
    P.walk(-13.6, -10.6, 13.6, 10.6);
  },
  quarter(P) {
    P.on(-90, -90, 90, 90), P.both((s) => { P.off(-42 * s - 4.6, 13.5, -42 * s + 4.6, 26.5), P.off(-26 * s - 4.6, 13.5, -26 * s + 4.6, 26.5); P.walk(-58 * s, -27, -14 * s, -25.3), P.walk(-58 * s, 29.4, -14 * s, 31), P.walk(-41.6 * s, -22.6, -24.4 * s, -9.4), P.walk(-37 * s, 15, -30 * s, 26), P.walk(-35 * s, 1.6, -25 * s, 9), P.walk(-47 * s, -9, -39 * s, -2); });
    P.walk(-15.6, -41, 15.6, -15.4), P.disc(0, 0, 6.4), P.walk(-14.4, 12.6, -3.6, 23.4), P.walk(0.4, 12.6, 15, 23.4), P.walk(-14, 27.2, 14, 29);
  },
  port(P) {
    P.on(-90, -90, 90, 45), P.walk(-62, 33.6, 62, 42), P.both((s) => P.walk(-47.5 * s, -19.5, -24.5 * s, -4.6)), P.walk(-7.4, -41, 7.4, -28.6);
    P.both((s) => { for (const x of [-46, -38, -30]) P.frame(x * s - 3.35, -40, x * s + 3.35, -36.9), P.frame(x * s + 1.5 * s - 3.35, -34.7, x * s + 1.5 * s + 3.35, -31.7); for (const [x, z, r] of [[-44, 14, 0], [-36, 21, 1], [-28, 13, 0], [-44, 28, 0], [-26, 29, 1], [-20, 1.5, 1], [-48, -27, 0], [-22.5, -27.5, 1]]) { const a = r ? 1.55 : 3.4, b = r ? 3.4 : 1.55; P.frame(x * s - a, z - b, x * s + a, z + b); } P.line([[-62 * s, -21.5], [-8 * s, -21.5]], 0.14), P.line([[-62 * s, 8], [-10 * s, 8]], 0.14), P.line([[-62 * s, 33], [0, 33]], 0.22), P.hatch(-49 * s - 2, -5, -49 * s + 2, 5); });
    for (const x of [-9, 9]) P.line([[x - 0.75, -23], [x - 0.75, 23]], 0.1), P.line([[x + 0.75, -23], [x + 0.75, 23]], 0.1); // (the crane's rails)
    P.text("SEND PORT", 0, 14.6, 2.6), P.text("4", -36, 0.4, 3), P.text("7", 36, 0.4, 3);
  },
  station(P) {
    P.both((s) => (P.path([[-55 * s, 0], [-46 * s, 0], [-20 * s, 6], [-10 * s, 0]], 4.4), P.path([[-46 * s, 0], [-44 * s, -18], [-26 * s, -20], [0, -20]], 3.4), P.path([[-46 * s, 0], [-40 * s, 14], [-28 * s, 27], [0, 20]], 3.6), P.path([[-41 * s, -18], [-41 * s, -25]], 2.2), P.path([[-38 * s, 14], [-38 * s, 3]], 2), P.path([[-20 * s, -20], [-20 * s, 6]], 3.2), P.path([[-15 * s, 18], [-20 * s, 26], [-12 * s, 32], [0, 31]], 3)));
    P.disc(0, 0, 11), P.path([[0, -20], [0, 20]], 4), P.path([[0, -20], [0, -34]], 3);
  },
  hangar(P) {
    P.on(-90, -52, 90, 52);
    P.line([[-90, 13], [90, 13]], 0.3), P.line([[-90, -33], [90, -33]], 0.22), P.both((s) => (P.line([[-22 * s, -5], [-15 * s, -5], [-11 * s, -1], [-11 * s, 9], [-15 * s, 13]], 0.3), P.line([[-46 * s, -5], [-22 * s, -5]], 0.2), P.hatch(-52 * s - 1.4, -11, -52 * s + 1.4, -7), P.frame(-45 * s, 14.6, -32 * s, 19.4), P.line([[-20.6 * s, -27], [-20.6 * s, 7]], 0.16)));
    P.ring(0, 0, 10.5, 0.24), P.text("SEND FIELD", 0, 24, 2.4), P.text("1", -16, -5, 3), P.text("2", 16, -5, 3);
    P.off(-90, 37.4, 90, 60), P.off(-90, -60, 90, -44);
  },
  temple(P) {
    P.on(-14, -14, 14, 14), P.path([[-58, 0], [58, 0]], 5), P.path([[0, -32], [0, 32]], 5), P.both((s) => (P.on(-44 * s, -26, -28 * s, -22), P.on(-41 * s, 21, -31 * s, 33), P.path([[-46 * s, -20], [-14 * s, -20]], 3), P.path([[-46 * s, 16], [-14 * s, 22]], 3), P.path([[-36 * s, -22], [-36 * s, 22]], 3)));
  },
  railyard(P) {
    P.on(-90, -90, -50.6, 90), P.on(50.6, -90, 90, 90), P.both((s) => (P.on(-49 * s, -30, -23 * s, -25.4), P.line([[-52.6 * s, -40], [-52.6 * s, 40]], 0.12))), P.on(-9, -9, 9, 9), P.on(-16, 30, 16, 42), P.path([[-52, 0], [52, 0]], 3.4), P.path([[-52, 25.4], [52, 25.4]], 3);
  },
  suburb(P) {
    P.on(-120, -11.2, 120, 11.2), P.disc(0, 0, 13.4, "on"), P.both((s) => (P.walk(-120 * s, -13.4, -8 * s, -11), P.walk(-120 * s, 11, -8 * s, 13.4), P.on(-34 * s, -24, -28 * s, -11), P.walk(-41.8 * s, -16, -40.2 * s, -12), P.walk(-21.8 * s, -16, -20.2 * s, -12), P.walk(-41.8 * s, 12, -40.2 * s, 16), P.walk(-21.8 * s, 12, -20.2 * s, 16)));
    P.both((s) => { for (let x = 16; x < 116; x += 6) P.line([[x * s, 0], [(x + 3) * s, 0]], 0.16); }), P.walk(-11, 22, 11, 33.6), P.walk(-2, 33, 2, 34.4);
  },
};
/** The map's picture: red what's laid, green the lines, blue the walks; edges blurred, so the shader finds them exactly. */
function* planOf(map, n) {
  const [W, D] = map.size, w = W + PAD * 2, d = D + PAD * 2, k = n / Math.max(w, d), layer = (blur) => { const c = document.createElement("canvas"); (c.width = Math.round(w * k)), (c.height = Math.round(d * k)); const g = c.getContext("2d", { willReadFrequently: true }); (g.fillStyle = "#000"), g.fillRect(0, 0, c.width, c.height), g.setTransform(k, 0, 0, k, (w / 2) * k, (d / 2) * k), (g.lineCap = "butt"), (g.lineJoin = "round"), blur && (g.filter = `blur(${blur * k}px)`); return g; };
  const R = layer(0.28), G = layer(0), B = layer(0.12), rect = (g, c) => (x0, z0, x1, z1) => ((g.fillStyle = c), g.fillRect(Math.min(x0, x1), z0, Math.abs(x1 - x0), z1 - z0)), stroke = (g, pts, wide) => { (g.strokeStyle = "#fff"), (g.lineWidth = wide), g.beginPath(), pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))), g.stroke(); };
  const P = {
    on: rect(R, "#fff"), off: rect(R, "#000"), walk: rect(B, "#fff"), both: (f) => (f(1), f(-1)),
    disc: (x, z, r, how) => { const g = how === "on" ? R : B; (g.fillStyle = "#fff"), g.beginPath(), g.arc(x, z, r, 0, 7), g.fill(), how !== "on" && ((R.fillStyle = "#fff"), R.beginPath(), R.arc(x, z, r, 0, 7), R.fill()); },
    path(pts, wide) { (R.lineCap = "round"), stroke(R, pts, wide); },
    line: (pts, wide) => stroke(G, pts, wide), frame: (x0, z0, x1, z1) => { const a = Math.min(x0, x1), b = Math.max(x0, x1); stroke(G, [[a, z0], [b, z0], [b, z1], [a, z1], [a, z0 - 0.05]], 0.12); },
    ring: (x, z, r, wide) => { (G.strokeStyle = "#fff"), (G.lineWidth = wide), G.beginPath(), G.arc(x, z, r, 0, 7), G.stroke(); },
    hatch(x0, z0, x1, z1) { const a = Math.min(x0, x1), b = Math.max(x0, x1); P.frame(a, z0, b, z1), G.save(), G.beginPath(), G.rect(a, z0, b - a, z1 - z0), G.clip(); for (let s = z0 - (b - a); s < z1; s += 1) stroke(G, [[a, s], [b, s + (b - a)]], 0.2); G.restore(); },
    text: (s, x, z, h) => { (G.fillStyle = "#fff"), (G.font = `900 ${h}px system-ui, sans-serif`), (G.textAlign = "center"), (G.textBaseline = "middle"), G.fillText(s, x, z); },
  };
  // (a browser only notes down what's drawn, and paints it when somebody looks: all of it at the first look, a quarter of a
  // second and more in one go. So each stroke is kept, then drawn and looked at by itself)
  const strokes = [], keep = (f) => (...a) => strokes.push(() => f(...a));
  PLAN[map.id]?.({ ...Object.fromEntries(Object.entries(P).map(([k, f]) => [k, keep(f)])), both: P.both });
  for (const draw of strokes) {
    draw();
    for (const g of [R, G, B]) g.getImageData(0, 0, 1, 1);
    yield;
  }
  const c = R.canvas, px = [], out = new Uint8Array(c.width * c.height * 4);
  for (const g of [R, G, B]) px.push(g.getImageData(0, 0, c.width, c.height).data), yield;
  for (let i = 0; i < out.length; i += 4) (out[i] = px[0][i]), (out[i + 1] = px[1][i]), (out[i + 2] = px[2][i]), (out[i + 3] = 255);
  const t = new THREE.DataTexture(out, c.width, c.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  (t.minFilter = THREE.LinearMipmapLinearFilter), (t.magFilter = THREE.LinearFilter), (t.generateMipmaps = true), (t.anisotropy = 8), (t.needsUpdate = true);
  return { t, box: [-w / 2 + W / 2, -d / 2 + D / 2, w, d] };
}

const LAID = /* glsl */ `
      {
        vec4 K = texture2D(uPlan, (q - uBox.xy) / uBox.zw); float aa = clamp(px * 1.2, 0.03, 0.5), k3 = smoothstep(0.075, 0.02, px), kn = smoothstep(0.35, 0.05, px);
        float on = smoothstep(0.5 - aa, 0.5 + aa, K.r + uRag * ((gFine - 0.5) * 0.7 + (mid - 0.5) * 0.7)), walk = smoothstep(0.5 - aa, 0.5 + aa, K.b), rim = 1.0 - smoothstep(0.0, 0.42, abs(K.b - 0.5)), paint = smoothstep(0.38, 0.62, K.g) * (0.62 + 0.38 * smoothstep(0.32, 0.6, n21(q * 1.7) * 0.6 + n21(q * 7.0) * 0.4 * k2 + 0.2 * (1.0 - k2)));
        vec3 y = c; float h = 0.0, r = 0.85, wet = 0.0;
        // flags: slabs of odd sizes, laid in courses
        vec2 g = q / vec2(1.15, 0.78); g.x += 0.37 * floor(g.y) + 0.2 * (h21(vec2(floor(g.y), 3.0)) - 0.5); vec2 gi = floor(g), gf = 0.5 - abs(fract(g) - 0.5); float gd = min(gf.x * 1.15, gf.y * 0.78), gj = (1.0 - smoothstep(0.012, 0.02 + aa, gd + 0.02 * (gFine - 0.5))) * kn, gt = h21(mod(gi, 97.0) + 5.0);
        vec3 stoneC = uTone * mix(vec3(1.0), grain(uC, q * 0.42, gFine), mix(0.4, 0.9, gNear)) * (0.82 + 0.32 * gt) * (0.86 + 0.26 * n21(q * 0.21 + 3.0));
        #if KIND == 1
          float lost = smoothstep(0.42, 0.7, n21(q * 0.19 + 21.0) * 0.65 + gFine * 0.35); // (blown over, grown over)
          y = mix(stoneC, c * vec3(0.93, 0.91, 0.88), max(gj * 0.9, lost * 0.85)); h = 0.03 * smoothstep(0.0, 0.07, gd) * (1.0 - lost); r = 0.86;
          y = mix(y, stoneC * vec3(1.06, 1.05, 1.03) * (1.0 - 0.5 * gj), walk); h = mix(h, 0.02 * smoothstep(0.0, 0.05, gd), walk);
          #ifdef MOSS
            float ms = smoothstep(0.4, 0.75, n21(q * 0.6 + 8.0) * 0.6 + n21(q * 3.1) * 0.4) + gj * 0.8; y = mix(y, vec3(0.13, 0.19, 0.05) * (0.7 + 0.7 * gFine), clamp(ms, 0.0, 1.0) * 0.75);
          #endif
        #elif KIND == 2
          vec2 s = (TURN * q) / vec2(0.24, 0.16); s.x += 0.5 * mod(floor(s.y), 2.0) + 0.2 * h21(vec2(mod(floor(s.y), 211.0), 7.0)); vec2 id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float dd = min(f.x * 0.24, f.y * 0.16), j = (1.0 - smoothstep(0.006, 0.018 + px, dd)) * k3, t = mix(0.5, h21(mod(id, 211.0) + 3.0), k3);
          y = mix(vec3(0.24, 0.215, 0.19), vec3(0.44, 0.4, 0.345), t) * mix(vec3(1.0), grain(uC, q * 0.7, gFine), 0.6 * gNear) * (0.78 + 0.42 * n21(q * 0.3)); y *= 1.0 - mix(0.22, 0.66 * j, k3); h = 0.022 * sqrt(clamp(dd / 0.05, 0.0, 1.0)) * k3; r = 0.68 - 0.16 * t * k3;
          y = mix(y, stoneC * vec3(1.12, 1.08, 1.0) * (1.0 - 0.5 * gj), walk); h = mix(h, 0.05 + 0.012 * smoothstep(0.0, 0.04, gd), walk); r = mix(r, 0.78, walk);
          y = mix(y, vec3(0.5, 0.48, 0.44) * (0.85 + 0.3 * gFine), rim * 0.75);
        #elif KIND == 3 || KIND == 4
          vec3 tar = vec3(0.118, 0.12, 0.126) * mix(vec3(1.0), grain(uT, q * 0.33, gFine), mix(0.5, 1.0, gNear)) * (0.8 + 0.45 * n21(q * 0.23 + 3.0));
          tar = mix(tar, tar * 0.55, smoothstep(0.62, 0.78, n21(q * 0.12 + 31.0)) * 0.7);
          float sz = KIND == 4 ? 5.0 : 2.4; vec2 a = q / sz, ai = floor(a), af = 0.5 - abs(fract(a) - 0.5); float ad = min(af.x, af.y) * sz, aj = (1.0 - smoothstep(0.012, 0.024 + aa, ad)) * smoothstep(0.6, 0.08, px);
          vec3 slab = vec3(0.47, 0.46, 0.435) * mix(vec3(1.0), grain(uC, q * 0.34, gFine), mix(0.4, 0.9, gNear)) * (0.86 + 0.2 * h21(mod(ai, 97.0) + 2.0)) * (0.8 + 0.38 * n21(q * 0.17 + 9.0)); slab *= 1.0 - 0.62 * aj;
          float oil = smoothstep(0.66, 0.84, n21(q * 0.35 + 17.0) * 0.7 + n21(q * 1.9) * 0.3); slab *= 1.0 - 0.42 * oil; tar *= 1.0 - 0.3 * oil;
          float crk = 0.0;
          #ifndef LOWFI
          if (px < 0.05) crk = (1.0 - smoothstep(0.0, 0.01 + px, crackAt(q * 0.31 + 0.12 * gFine))) * smoothstep(0.5, 0.62, n21(q * 0.15 + 9.0));
          #endif
          tar *= 1.0 - 0.55 * crk; slab *= 1.0 - 0.45 * crk;
          float isSlab = KIND == 4 ? 1.0 : walk; y = mix(tar, slab, isSlab); h = mix(0.004 * gFine - 0.01 * crk, -0.014 * aj - 0.008 * crk + 0.05, isSlab); r = mix(0.84, 0.74, isSlab) - 0.22 * oil;
          #if KIND == 3
          y = mix(y, vec3(0.52, 0.51, 0.48) * (0.85 + 0.3 * gFine), rim * 0.8);
          #endif
          y = mix(y, uLine * (0.86 + 0.2 * gFine), paint * (1.0 - 0.7 * crk) * 0.9); r = mix(r, 0.6, paint);
        #elif KIND == 5
          // trodden: greyer, pressed flat, with the ruts of tracks and boots
          float boots = n21(q * vec2(2.6, 3.4)) * 0.5 + n21(TURN * q * 5.3) * 0.5; y = vec3(0.71, 0.76, 0.83) * (0.86 + 0.18 * boots) * mix(vec3(1.0), grain(uC, q * 0.5, gFine), 0.25); h = -0.03 + 0.05 * boots * k2; r = 0.62;
        #endif
        #ifdef WET
          float low = n21(q * 0.17 + 40.0) * 0.6 + n21(q * 0.62 + 11.0) * 0.4; wet = smoothstep(0.5, 0.6, low - 0.06 * h21(floor(q * 0.1))) * (1.0 - 0.5 * walk); float damp = 0.55;
          y *= 1.0 - 0.34 * damp - 0.3 * wet; r = mix(r * 0.62, 0.05, wet); h *= 1.0 - wet; c *= mix(0.7, 0.5, wet); gWet = max(gWet, max(wet, 0.32));
        #endif
        gLaid = on; gLaidH = h * on; gLaidR = r; c = mix(c, y, on);
        #ifdef WET
          gPool = wet;
        #endif
      }
      diffuseColor.rgb = c;`;

/** (a step at a time: engine/breath.js) */
export function* groundInSteps({ root, map, low = false, lit = null }) {
  const R = RECIPE[map.id];
  if (!R) return { dispose() {} };
  const [W, D] = map.size, plan = yield* planOf(map, low ? 1024 : 2048), sand = R.land, C = (c) => ({ value: new THREE.Color(c) });
  const U = { uPlan: { value: plan.t }, uBox: { value: new THREE.Vector4(...plan.box) }, uT: { value: scan("Asphalt031") }, uC: { value: scan("Concrete034") }, uTone: C(R.tone ?? "#a29a8b"), uLine: C(R.line ?? "#ffffff"), uRag: { value: { [FLAGS]: 0.9, [TROD]: 0.9, [SETTS]: 0.1, [TAR]: 0.25, [APRON]: 0.2 }[R.kind] } };
  const m = landMaterial({ ...sand, verge: 0, ...(map.id === "station" ? { snow: -900 } : {}) }, { low, lit }), base = m.onBeforeCompile;
  m.name = "ArenaGround";
  m.defines = { ...m.defines, KIND: R.kind, ...(R.moss ? { MOSS: "" } : {}), ...(R.wet ? { WET: "" } : {}) };
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("attribute float aRd;", "").replace("vRd = aRd;", "vRd = 400.0;");
    sh.fragmentShader = fairDice(sh.fragmentShader)
      .replace("#include <common>", "#include <common>\nuniform sampler2D uPlan, uT, uC; uniform vec4 uBox; uniform vec3 uTone, uLine; uniform float uRag; float gLaid = 0.0, gLaidR = 0.85, gLaidH = 0.0, gPool = 0.0;")
      .replace("diffuseColor.rgb = c;", LAID)
      .replace("gWet * (1.0 - gRock * 0.5));", "gWet * (1.0 - gRock * 0.5)); roughnessFactor = mix(roughnessFactor, gLaidR, gLaid);")
      .replace("* (1.0 - 0.75 * gWet);\n", "* (1.0 - 0.75 * gWet) * (1.0 - gLaid) + (tilt(uAn, vG.xz * uS.x, gFine) * 0.4) * gLaid * gNear * (1.0 - gPool);\n")
      .replace("+ 0.05 * gFine * gTop", "+ 0.05 * gFine * gTop * (1.0 - gLaid) + gLaidH");
  };
  m.customProgramCacheKey = () => `arenaGround2:${R.kind}:${low}:${Boolean(R.moss)}${Boolean(R.wet)}${lit?.n ?? 0}`;
  const cx = W / 2, cz = D / 2, far = yield* farSteps({ cx, cz, r0: 2, r1: 4200, heightAt: (x, z) => { const X = x - cx, Z = z - cz; return R.up(X, Z, Math.hypot(X, Z)); }, material: m, around: low ? 120 : 300, rings: low ? 44 : 92 });
  const mesh = far.isObject3D ? far : new THREE.Mesh(far, m);
  (mesh.receiveShadow = true), (mesh.castShadow = false), (mesh.name = "arena-ground");
  root.add(mesh);
  return { mesh, heightAt: (x, z) => R.up(x, z, Math.hypot(x, z)), dispose() { mesh.geometry.dispose(), m.dispose(), plan.t.dispose(); } };
}
