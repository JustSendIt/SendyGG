// What a skate park is made of (scene.js builds with these, on the land and on Skate Island): poured concrete with its
// saw cuts, trowel marks and years of wheels; ramp sheets screwed down in staggered courses; painted plywood; honed
// granite; steel. Everything is measured in meters and drawn by the shader over a photo's grain, so a joint is a joint at
// your wheels and nothing swims or repeats far off (each size of detail fades before it would shimmer).
//   const M = parkMaterials({ low, mask, art });   M.ground, .ramp, .skatelite, .side, .concSide, .granite, .steel …
// A piece's uv is in meters: across it, along it. mask: { map, box } where the slab lies (red) in a lawn; art: { map, box }
// what's painted on it. box: [x, z, w, d].
import * as THREE from "three";
import { NOISE, scan } from "../../engine/land.js";

const V4 = (a) => ({ value: new THREE.Vector4(...a) });

/** A standard material whose color (c), roughness (gR), metal (gM) and height in meters (gH) the body works out. */
function drawn(name, body, { uniforms = {}, low = false, defines = {}, ...o } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, envMapIntensity: 0.8, ...o });
  m.name = `Skate ${name}`;
  m.defines = { ...m.defines, ...defines, ...(low ? { LOWFI: "" } : {}) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vM; varying vec3 vG, vNw;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvM = uv; vG = (modelMatrix * vec4(position, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec2 vM; varying vec3 vG, vNw; uniform sampler2D uA, uAn, uB, uBn, uMask, uArt; uniform vec4 uMaskBox, uArtBox; uniform vec3 uTint, uFloodCol; uniform vec4 uFlood;
      float gR, gM, gH, gGrain; vec2 gTilt;\n${NOISE}
      float ridge(float d, float w, float px) { return (1.0 - smoothstep(w, w + max(px * 1.3, 0.0015), d)) * min(1.0, w * 2.6 / max(px, 1e-4)); } // (a thin line, d m away: fainter as it gets thinner than a pixel)
      // one long carve in each cell of the ground: part of a wide circle, let go of before the cell's edge
      float carve(vec2 p, float cell, float seed, float px, float w) {
        vec2 s = p / cell, i = mod(floor(s), 113.0), f = fract(s) - 0.5; float a = 6.283 * h21(i + seed), r = cell * (0.5 + 2.6 * h21(i + seed + 5.0)), on = step(0.35, h21(i + seed + 11.0));
        float d = abs(length(f * cell - vec2(cos(a), sin(a)) * r) - r + (h21(i + seed + 17.0) - 0.5) * cell * 0.5), e = 0.5 - max(abs(f.x), abs(f.y));
        return on * smoothstep(0.02, 0.2, e) * (1.0 - smoothstep(w, w + max(px * 1.2, 0.006), d)) * min(1.0, w * 2.6 / max(px, 1e-4)) * (0.35 + 0.65 * n21(p * 1.7 + seed));
      }
      vec3 marks(vec3 c, vec2 p, float k, float px) { // where wheels have carved: long thin curves of dark urethane, side by side, a few pale scrapes
        float f = k * smoothstep(0.16, 0.03, px), dk = 0.0, lt = 0.0;
        if (f > 0.01) { dk = carve(p, 5.3, 3.0, px, 0.014) + carve(p + 0.13, 5.3, 3.0, px, 0.01) * 0.7 + carve(TURN * p + 1.7, 7.9, 31.0, px, 0.018) + 0.8 * carve(p * mat2(0.8, 0.6, -0.6, 0.8) + 4.1, 3.7, 57.0, px, 0.009); lt = carve(TURN * p + 9.0, 2.9, 83.0, px, 0.006); }
        return c * (1.0 - 0.26 * min(1.0, dk) * f) + 0.06 * lt * f;
      }`)
      .replace("#include <color_fragment>", `
      vec3 Nw = normalize(vNw), c = vec3(0.6); float px = max(length(dFdx(vG)), length(dFdy(vG))), n1 = smoothstep(0.02, 0.004, px), n2 = smoothstep(0.25, 0.05, px); gR = 0.8; gM = 0.0; gH = 0.0; gGrain = 1.0; gTilt = vec2(0.0);
      ${body}
      diffuseColor.rgb = c;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(gR, 0.06, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = gM;")
      // four floodlights on the corners of a park at night (uFlood: its box; uFloodCol: black, none): Skate Island's
      .replace("#include <emissivemap_fragment>", `
      if (uFloodCol.r > 0.0) {
        float lit = 0.0;
        for (int i = 0; i < 4; i++) { vec3 L = vec3(i < 2 ? uFlood.x : uFlood.z, 14.0, i == 0 || i == 2 ? uFlood.y : uFlood.w) - vG; float d2 = dot(L, L); lit += max(dot(normalize(vNw) * (gl_FrontFacing ? 1.0 : -1.0), L / sqrt(d2)), 0.0) * 900.0 / (900.0 + d2); }
        totalEmissiveRadiance += c * uFloodCol * lit;
      }`)
      .replace("#include <normal_fragment_maps>", `
      #ifndef LOWFI
        normal = bumped(normal, -vViewPosition, gH);
      #endif`);
  };
  m.customProgramCacheKey = () => `skate1:${name}:${low}`;
  return m;
}

const CONCRETE = /* glsl */ `
  float fine = n21(q * 2.1) * 0.5 + n21(TURN * q * 7.3) * 0.5, big = n21(q * 0.09) * 0.6 + n21(TURN * q * 0.37 + 5.0) * 0.4;
  c = mix(uTint * 0.86, uTint * 1.08, big) * mix(vec3(1.0), grain(uA, q * 0.36, fine), 0.75 * n2 + 0.2) * (0.92 + 0.14 * fine * n2);
  c = mix(c, c * vec3(0.8, 0.79, 0.77), smoothstep(0.58, 0.82, n21(q * 0.21 + 31.0) * 0.7 + big * 0.3));
  // the trowel's sweeps, and a pock where the air came out
  float sweep = n21(vec2(length(q - 9.0 * floor(q / 9.0) - 4.5) * 3.0, atan(q.y, q.x) * 2.0)); c *= 1.0 + 0.05 * (sweep - 0.5) * n2;
  vec2 pc = floor(q * 15.0), pf = fract(q * 15.0) - 0.5; float pock = step(0.9, h21(mod(pc, 127.0) + 3.0)) * (1.0 - smoothstep(0.04, 0.16, length(pf + 0.25 * (vec2(h21(mod(pc, 127.0) + 9.0), h21(mod(pc, 127.0) + 14.0)) - 0.5)))) * n1; c *= 1.0 - 0.28 * pock; gH = 0.0016 * fine * n1 - 0.002 * pock; gR = 0.82 - 0.2 * smoothstep(0.35, 0.75, big);`;

/** The murals on the ramps' backs, one over another in one picture: its size in px, one mural's shape (w over h), how many. */
export const MURAL = [2048, 1280, 6.4, 4];
function murals() {
  const [W, H, , n] = MURAL, h = H / n, cv = document.createElement("canvas"), g = cv.getContext("2d");
  (cv.width = W), (cv.height = H);
  const looks = [["#0e3b1c", "#1f8f3f", "#c6f000", "#f4f7f2", "SEND IT"], ["#c6f000", "#8fd61c", "#137a35", "#0c1a10", "SEND"], ["#f1f3ee", "#c6f000", "#1f8f3f", "#0e3b1c", "SENDY"], ["#137a35", "#0e3b1c", "#8fd61c", "#ffffff", "JUST SEND IT"]];
  looks.forEach(([bg, a, b, ink, word], k) => {
    const y0 = (n - 1 - k) * h; // (a uv's v runs up)
    g.save(), g.beginPath(), g.rect(0, y0, W, h), g.clip(), g.translate(0, y0), (g.fillStyle = bg), g.fillRect(0, 0, W, h);
    // big soft waves, a halftone fading up through them, drips where the can lingered
    for (let j = 0; j < 5; j++) { g.beginPath(), g.moveTo(0, h); for (let x = 0; x <= W; x += 16) g.lineTo(x, h * (0.3 + 0.16 * j) + 46 * Math.sin(x * 0.0042 + j * 1.3 + k) + 20 * Math.sin(x * 0.011 + j * 2.1)); g.lineTo(W, h), g.closePath(), (g.fillStyle = j % 2 ? b : a), (g.globalAlpha = 0.85), g.fill(); }
    (g.globalAlpha = 0.35), (g.fillStyle = ink);
    for (let x = 0; x < W; x += 22) for (let y = 0; y < 8; y++) { const r = 7 * (1 - y / 8) * (0.4 + 0.6 * Math.abs(Math.sin(x * 0.003 + k))); g.beginPath(), g.arc(x + (y % 2) * 11, h - 10 - y * 20, Math.max(0.4, r), 0, 7), g.fill(); }
    (g.globalAlpha = 1), (g.font = `italic 900 ${word.length > 8 ? 210 : 262}px system-ui, sans-serif`), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.lineJoin = "round");
    for (const [w, c, dx] of [[44, bg, 12], [30, ink === "#ffffff" || ink === "#f4f7f2" ? "#0c1a10" : "#ffffff", 0]]) (g.lineWidth = w), (g.strokeStyle = c), g.strokeText(word, W / 2 + dx, h / 2 + 8 + dx, W - 200);
    const q = g.createLinearGradient(0, h * 0.2, 0, h * 0.85); q.addColorStop(0, ink), q.addColorStop(1, ink === "#0c1a10" || ink === "#0e3b1c" ? "#1f8f3f" : "#c6f000");
    (g.fillStyle = q), g.fillText(word, W / 2, h / 2 + 8, W - 200);
    g.fillStyle = ink; for (let d = 0; d < 9; d++) { const x = W * 0.2 + d * W * 0.07 + 20 * Math.sin(d * 7 + k), l = 26 + 34 * Math.abs(Math.sin(d * 3.1 + k)); g.globalAlpha = 0.8, g.beginPath(), g.roundRect(x, h * 0.72, 5, l, 3), g.fill(), g.beginPath(), g.arc(x + 2.5, h * 0.72 + l, 4.4, 0, 7), g.fill(); }
    g.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  (t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 8);
  return t;
}

/** o: { low, mask, art, tint } */
export function parkMaterials({ low = false, mask = null, art = null } = {}) {
  const blank = new THREE.DataTexture(new Uint8Array([255, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  const tint = (h) => ({ value: new THREE.Color(h) }), flood = { box: { value: new THREE.Vector4() }, color: { value: new THREE.Color(0) } };
  const U = (o) => ({ uFlood: flood.box, uFloodCol: flood.color, uA: { value: scan("Concrete034") }, uAn: { value: scan("Concrete034", "n") }, uB: { value: scan("Grass004") }, uBn: { value: scan("Grass004", "n") }, uMask: { value: blank }, uArt: { value: blank }, uMaskBox: V4([0, 0, 1, 1]), uArtBox: V4([0, 0, 1, 1]), uTint: tint("#b1aea6"), ...o });

  const ground = drawn("slab", `
    vec2 q = vG.xz; ${CONCRETE}
    // poured in bays 4 m square, cut while it was green; no two bays quite one gray
    vec2 s = q / 4.0, id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x, f.y) * 4.0, cut = ridge(d, 0.004, px), soft = 1.0 - smoothstep(0.0, 0.05, d);
    c *= 0.94 + 0.12 * h21(mod(id, 97.0) + 7.0); c *= 1.0 - 0.62 * cut; c *= 1.0 - 0.1 * soft * n2; gH -= 0.004 * cut;
    #ifndef LOWFI
    float hit = step(0.86, h21(mod(id, 89.0) + 21.0)); if (hit > 0.5 && px < 0.05) { float k = crackAt(q * 0.31 + 0.09 * vec2(fine, big) + 3.0); c *= 1.0 - 0.34 * (1.0 - smoothstep(0.0, 0.003 + px * 0.6, k)) * smoothstep(0.42, 0.6, n21(q * 0.55 + 13.0)); }
    #endif
    c = marks(c, q, 0.9, px);
    // what's painted on it, worn through where they ride
    vec2 r1 = TURN * q * 5.3, r2 = TURN * TURN * q * 17.0, av = (q + 0.04 * (vec2(n21(r1), n21(r1 + 31.0)) - 0.5) + 0.012 * (vec2(n21(r2), n21(r2 + 17.0)) - 0.5) - uArtBox.xy) / uArtBox.zw; // (rolled on by hand: its edge is a paint edge)
    if (av.x > 0.0 && av.y > 0.0 && av.x < 1.0 && av.y < 1.0) {
      // (four looks round the spot and a sharp edge between them: a clean curve, not its picture's own steps)
      vec2 o = 0.8 / vec2(textureSize(uArt, 0)); vec4 A = vec4(0.0);
      for (int i = 0; i < 4; i++) { vec4 T = texture2D(uArt, av + o * vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0)); A += vec4(T.rgb * T.a, T.a); }
      A.rgb /= max(A.a, 0.02); A.a = smoothstep(0.5 - 0.12 - px * 4.0, 0.5 + 0.12 + px * 4.0, A.a * 0.25);
      float worn = smoothstep(0.82, 0.46, fine * 0.5 + n21(q * 0.8 + 50.0) * 0.5); float k = A.a * mix(0.35, 0.95, worn); c = mix(c, A.rgb * (0.86 + 0.2 * fine), k); gR = mix(gR, 0.5, k); }
    // the lawn it lies in, a poured curb between them
    vec2 mv = (q - uMaskBox.xy) / uMaskBox.zw; float M = mv.x > 0.0 && mv.y > 0.0 && mv.x < 1.0 && mv.y < 1.0 ? texture2D(uMask, mv).r : LAWN;
    float w = max(fwidth(M), 0.015), slab = smoothstep(0.5 - w, 0.5 + w, M), curb = slab * (1.0 - smoothstep(0.6 - w, 0.6 + w, M));
    c = mix(c, uTint * (1.12 + 0.1 * fine), curb * 0.8); c *= 1.0 - 0.5 * ridge(abs(M - 0.6) * 4.0, 0.012, px);
    if (slab < 0.999) {
      float g1 = n21(q * 1.7) * 0.5 + n21(TURN * q * 4.1) * 0.5, g2 = n21(q * 0.06 + 11.0), mown = smoothstep(-0.08, 0.08, sin(dot(q, vec2(0.92, 0.39)) * 1.05)); float tuft = n21(q * vec2(19.0, 13.0));
      vec3 g = mix(vec3(0.075, 0.19, 0.045), vec3(0.16, 0.3, 0.07), g2 * 0.6 + g1 * 0.4) * mix(vec3(1.0), grain(uB, q * 0.42, g1), 0.4 + 0.6 * n2) * (0.95 + 0.1 * mown) * (0.72 + 0.56 * mix(0.5, tuft, n1 * 0.8 + 0.2 * n2));
      g = mix(g, g * vec3(1.45, 1.12, 0.7), smoothstep(0.55, 0.8, n21(q * 0.11 + 4.0)) * 0.45); g *= 1.0 - 0.4 * smoothstep(0.4, 0.5, M);
      c = mix(g, c, slab); gR = mix(0.95, gR, slab); gH = mix(0.03 * g1 * n2 + 0.012 * tuft * n1, gH, slab);
    }`, { low, defines: { LAWN: mask ? "0.0" : "1.0" }, uniforms: U({ ...(mask ? { uMask: { value: mask.map }, uMaskBox: V4(mask.box) } : {}), ...(art ? { uArt: { value: art.map }, uArtBox: V4(art.box) } : {}) }) });

  // ramps poured in place: joints across them, the steeper the more the water has run down, polished where they carve
  const ramp = drawn("poured", `
    vec2 q = vM * vec2(1.0, 1.0) + floor(vG.xz * 0.02) * 0.0; ${CONCRETE}
    float steep = 1.0 - Nw.y, d = abs(fract(vM.y / 3.0 + 0.5) - 0.5) * 3.0, cut = ridge(d, 0.004, px); c *= 1.0 - 0.5 * cut; gH -= 0.003 * cut;
    c *= 1.0 - 0.3 * smoothstep(0.1, 0.8, steep) * smoothstep(0.45, 0.8, n21(vec2(dot(vG.xz, vec2(0.7, 0.72)) * 1.6, vG.y * 0.12)));
    c *= mix(1.0, 0.8, smoothstep(0.02, 0.7, steep)) * (0.88 + 0.12 * smoothstep(0.0, 0.3, vG.y + 0.02 + step(vG.y, -0.02))); // (the curve reads against the floor)
    c = marks(c, vM * vec2(1.4, 0.55), 1.2, px); gR -= 0.14;`, { low, side: THREE.DoubleSide, uniforms: U({ uTint: tint("#aaa79f") }) });

  // ramp sheets: 1.22 by 2.44 m, staggered, screwed every 20 cm to the ribs under them
  const skatelite = drawn("sheets", `
    vec2 q = vec2(vM.x, vM.y); vec2 s = q / vec2(2.44, 1.22); s.x += 0.5 * mod(floor(s.y), 2.0); vec2 id = floor(s), f = fract(s) * vec2(2.44, 1.22), e = min(f, vec2(2.44, 1.22) - f);
    float d = min(e.x, e.y), joint = ridge(d, 0.0022, px), tone = h21(mod(id, 61.0) + 5.0), fib = n21(q * vec2(3.0, 90.0)) * 0.5 + n21(q * vec2(7.0, 210.0)) * 0.5, big = n21(q * 0.4) * 0.6 + n21(q * 1.7 + 9.0) * 0.4;
    c = mix(vec3(0.21, 0.135, 0.08), vec3(0.3, 0.2, 0.125), tone * 0.6 + big * 0.4) * (0.9 + 0.2 * mix(0.5, fib, n1));
    // worn pale and smooth down the lines they ride, dust where nobody does
    float run = smoothstep(0.35, 0.75, n21(vec2(q.x * 0.55, q.y * 0.05)) * 0.7 + big * 0.3); c = mix(c, vec3(0.36, 0.27, 0.19), run * 0.5);
    vec2 g = vec2(mod(f.x, 0.4067) - 0.2033, mod(f.y, 0.2033) - 0.1017); float sc = length(g), screw = 1.0 - smoothstep(0.0055, 0.0055 + max(px, 0.001), sc);
    c = mix(c, vec3(0.42, 0.42, 0.4), screw * n1 * 0.8); c *= 1.0 - 0.3 * n1 * (1.0 - smoothstep(0.006, 0.012, sc)) * (1.0 - screw); c *= 1.0 - 0.6 * joint;
    c = marks(c, q * vec2(1.3, 0.5), 1.3, px); gH = -0.0025 * joint - 0.0012 * screw * n1; gR = 0.52 - 0.16 * run + 0.1 * fib; c *= mix(1.0, 0.86, smoothstep(0.1, 0.8, 1.0 - Nw.y));`, { low, side: THREE.DoubleSide, uniforms: U() });

  // painted plywood: sheets on their studs, the paint gone at the edges
  const side = drawn("ply", `
    vec2 q = vM; vec2 s = q / vec2(2.44, 1.22), f = fract(s) * vec2(2.44, 1.22), e = min(f, vec2(2.44, 1.22) - f); float d = min(e.x, e.y), joint = ridge(d, 0.003, px), n = n21(q * 1.3) * 0.6 + n21(q * 6.0) * 0.4, grainy = n21(q * vec2(4.0, 60.0));
    vec3 wood = mix(vec3(0.44, 0.29, 0.15), vec3(0.62, 0.45, 0.27), grainy) , coat = uTint * (0.86 + 0.26 * n);
    float chip = smoothstep(0.7, 0.76, n21(q * 11.0) * 0.45 + n21(q * 27.0) * 0.3 + 0.32 * (1.0 - smoothstep(0.0, 0.045, d))) * n2; /* (knocks along the sheets' edges) */ c = mix(coat, wood, chip * 0.75); c *= 1.0 - 0.65 * joint; c *= 0.8 + 0.2 * smoothstep(0.0, 0.7, vG.y + step(vG.y, -0.02));
    vec2 g = vec2(mod(f.x + 0.305, 0.61) - 0.305, mod(f.y, 0.2033) - 0.1017); float screw = 1.0 - smoothstep(0.006, 0.006 + max(px, 0.001), length(g)); c *= 1.0 - 0.45 * screw * n1; gH = -0.004 * joint - 0.001 * screw * n1; gR = 0.62 + 0.2 * chip;`, { low, side: THREE.DoubleSide, uniforms: U({ uTint: tint("#12502a") }) });

  const concSide = drawn("cast", `
    vec2 q = vM; ${CONCRETE}
    float d = abs(fract(vM.y / 0.6 + 0.02) - 0.5) * 0.6; c *= 1.0 - 0.14 * ridge(0.3 - d, 0.003, px); c *= 0.78 + 0.22 * smoothstep(0.0, 0.5, vM.y); c *= 1.0 - 0.22 * smoothstep(0.5, 0.8, n21(vec2(q.x * 1.9, q.y * 0.15)));`, { low, side: THREE.DoubleSide, uniforms: U({ uTint: tint("#8f8c86") }) });

  // a ledge's honed granite, waxed black along its edge
  const granite = drawn("granite", `
    vec2 q = vM; float a = n21(q * 60.0), b = n21(TURN * q * 95.0), k = n21(q * 28.0), big = n21(q * 0.8);
    c = mix(vec3(0.2, 0.205, 0.215), vec3(0.42, 0.42, 0.425), smoothstep(0.35, 0.7, a * 0.6 + k * 0.4) * n1 + 0.5 * (1.0 - n1)); c = mix(c, vec3(0.07), smoothstep(0.7, 0.85, b) * n1 * 0.7); c *= 0.9 + 0.2 * big;
    float d = abs(fract(q.y / 1.5) - 0.5) * 1.5; c *= 1.0 - 0.6 * ridge(0.75 - d, 0.003, px); gR = 0.3 + 0.25 * big;`, { low, uniforms: U() });

  const std = (o) => new THREE.MeshStandardMaterial(o), paints = murals();
  const M = {
    ground, ramp, skatelite, side, concSide, granite,
    mural: std({ map: paints, roughness: 0.72, bumpMap: scan("Concrete034"), bumpScale: 0.6, name: "Skate mural" }),
    steel: std({ color: "#c3c7cc", roughness: 0.24, metalness: 0.95, name: "Skate steel" }),
    plate: std({ color: "#8b9096", roughness: 0.42, metalness: 0.9, name: "Skate plate" }),
    frame: std({ color: "#7d848b", roughness: 0.45, metalness: 0.8, name: "Skate scaffold" }),
    rib: std({ color: "#a77d4c", roughness: 0.85, name: "Skate rib" }),
    edge: std({ color: "#c6f000", roughness: 0.55, name: "Skate paint" }),
    paint: std({ color: "#1f7a3a", roughness: 0.55, name: "Skate box" }),
  };
  /** The corners' floodlights: over box [x0, z0, x1, z1], k bright (0: off). */
  M.flood = (box, k) => { if (box) flood.box.value.set(...box); flood.color.value.setRGB(1, 0.95, 0.84).multiplyScalar(k); };
  M.dispose = () => { blank.dispose(), paints.dispose(); for (const m of Object.values(M)) if (m.isMaterial) m.dispose(); };
  return M;
}
