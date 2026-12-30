// The wall itself, as you see it at arm's length (UNIVERSE.md §4 "Send Climbing"): its real shape (walls.js `out`) in a mesh
// a hand's width fine, skinned by one shader that knows from the wall's own map what holds and what doesn't, so what you see
// is what you can climb: rough stone against polished, frosted ice against blue, ledges against lit glass. On it stand its
// holds, each in real shape where the rules say one is, chalked white along the ways up.
//   const F = yield* faceSteps({ wall, L, tier });   (engine/breath.js)   F.group   F.update(t, y)   F.dispose()
import * as THREE from "three";
import { NOISE, ROCK, scan } from "../engine/land.js";
import { CELL } from "./walls.js";
import { hash2, lehmer as rngOf, pin, smooth } from "../helpers.js";

const C = (h) => ({ value: new THREE.Color(h) });
/** The colors a gym's (or a tower's) ways up are set in: one line, one color. */
export const LINE_COLORS = ["#c6f000", "#36d1ff", "#ffb300", "#ff7a3d"];

/** A grid blurred by a box R cells each way. */
function blur(src, nx, ny, R) {
  const tmp = new Float32Array(nx * ny), soft = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) { let s = 0; for (let i = -R; i < nx; i++) { if (i + R < nx) s += src[j * nx + i + R]; if (i - R - 1 >= 0) s -= src[j * nx + i - R - 1]; if (i >= 0) tmp[j * nx + i] = s / (Math.min(nx - 1, i + R) - Math.max(0, i - R) + 1); } }
  for (let i = 0; i < nx; i++) { let s = 0; for (let j = -R; j < ny; j++) { if (j + R < ny) s += tmp[(j + R) * nx + i]; if (j - R - 1 >= 0) s -= tmp[(j - R - 1) * nx + i]; if (j >= 0) soft[j * nx + i] = s / (Math.min(ny - 1, j + R) - Math.max(0, j - R) + 1); } }
  return soft;
}
/** What the shader reads of a wall: r how good it is to hold (0: nothing), g how near a way up, b where it holds seen from a
 *  step back, a the same up close (0.5: the very edge, so it draws as a clean curve and not as the map's cells). */
function mapOf(wall) {
  const { nx, ny, map, half } = wall, px = new Uint8Array(nx * ny * 4), is = Float32Array.from(map, (v) => (v ? 1 : 0)), soft = blur(is, nx, ny, 3), edge = blur(blur(is, nx, ny, 1), nx, ny, 1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, d = wall.lineAt(-half + (i + 0.5) * CELL, (j + 0.5) * CELL).d;
    px[k * 4] = map[k], px[k * 4 + 1] = Math.round(255 * (1 - smooth(0.1, 0.75, d))), px[k * 4 + 2] = Math.round(255 * soft[k]), px[k * 4 + 3] = Math.round(255 * edge[k]);
  }
  const t = new THREE.DataTexture(px, nx, ny);
  (t.magFilter = THREE.LinearFilter), (t.minFilter = THREE.LinearMipmapLinearFilter), (t.generateMipmaps = true), (t.anisotropy = 8), (t.needsUpdate = true);
  return { t, edge };
}

/** Each kind of wall in the shader: sets c (color), rgh, hgt (its bump, m), glow, from `on` (0 smooth … 1 holds) and `edge`. */
const KINDS = {
  rock: /* glsl */ `
    float h = rockAt(vG, px), bed = mix(0.5, bedAt(vG), smoothstep(3.0, 0.6, px * uS.w * 5.0));
    vec3 r = mix(cR2, cR1, smoothstep(0.1, 0.62, h)) * (1.0 + 0.4 * (n31(vG * 0.9) - 0.5));
    r *= mix(1.0, 0.62 + 0.76 * bed, uS.z) * mix(vec3(1.0), mix(vec3(1.12, 0.94, 0.82), vec3(0.92, 1.02, 1.1), bed), uS.z * 0.6);
    r *= mix(vec3(1.0), gr(q * uS.x, fine), uS.y * (0.4 + 0.6 * near)) * (0.84 + 0.28 * n21(q * vec2(1.3, 0.09)));
    // (what the rain leaves: long dark streaks from above)
    r *= 1.0 - uStr * 0.62 * smoothstep(0.42, 0.8, n21(vec2(q.x * 0.33 + 0.5 * n21(q * vec2(0.4, 0.05)), q.y * 0.012 + 0.3 * n21(vec2(q.x * 0.33, 4.0)))) * 0.8 + 0.2 * n21(q * vec2(1.7, 0.05)));
    #ifdef CRACKS
      // (splitters: long cracks that run nearly straight up, some for the whole face)
      float ck = abs(n21(vec2(q.x * 0.24 + 0.3 * n21(q * 0.22), q.y * 0.016 + 3.0)) - 0.5) + 0.03 * smoothstep(0.35, 0.7, n21(q * 0.11 + 5.0)); r *= mix(0.32, 1.0, smoothstep(0.002, 0.014, ck)); h -= 0.4 * smoothstep(0.018, 0.0, ck);
    #endif
    vec3 s = mix(cS1, cS2, n21(q * vec2(0.7, 0.12) + 3.0)) * (0.9 + 0.2 * n21(q * vec2(5.0, 0.35))) * mix(vec3(1.0), gr(q * uS.x * 0.5, fine), 0.25);
    c = mix(s, r, on); rgh = mix(uR.y, uR.x, on); hgt = mix(0.05 * n21(q * vec2(1.4, 0.4)), h * 0.42 + bed * uS.z * 0.4 + 0.05 * fine * near, on);
    #ifdef WET
      float wet = smoothstep(uWet, uWet * 0.3, q.y + 3.0 * n21(q * 0.4)); c *= 1.0 - 0.45 * wet; rgh = mix(rgh, 0.12, wet * 0.8); c = mix(c, vec3(0.1, 0.16, 0.08), wet * on * smoothstep(0.45, 0.7, n21(q * 1.7)) * 0.6);
    #endif`,
  panel: /* glsl */ `
    vec2 pn = q / 1.22, pf = abs(fract(pn) - 0.5); float seam = smoothstep(0.488, 0.496, max(pf.x, pf.y)), id = h21(floor(pn) + 40.0);
    float band = smoothstep(0.02, 0.0, abs(fract((q.x + q.y * 0.58) / 13.0) - 0.5) - 0.13), band2 = smoothstep(0.02, 0.0, abs(fract((q.x - q.y * 0.58) / 17.0 + 0.3) - 0.5) - 0.05);
    vec3 r = mix(cR1, cR2, 0.35 * id + 0.3 * n21(q * 0.3)); r = mix(r, vec3(0.16, 0.55, 0.24), band * 0.9); r = mix(r, cT * 0.9, band2 * 0.85);
    r *= 0.93 + 0.14 * n21(q * 40.0) * near; r *= mix(vec3(1.0), gr(q * uS.x, fine), 0.3);
    vec2 nt = fract(q / 0.2035) - 0.5; float bolt = smoothstep(0.075, 0.055, length(nt)) * near; r *= 1.0 - 0.75 * bolt;
    vec3 s = mix(cS1, cS2, smoothstep(0.2, 0.8, n21(q * 0.23))) * (1.0 + 0.5 * smoothstep(0.06, 0.0, abs(fract(q.y / 0.61 + q.x * 0.16) - 0.5) - 0.1));
    c = mix(s, r, on); c *= 1.0 - 0.5 * seam * on; rgh = mix(uR.y, uR.x, on); hgt = on * (0.03 - 0.02 * seam - 0.02 * bolt + 0.004 * n21(q * 60.0) * near);
    float ln = smoothstep(0.36, 0.44, M.a) * smoothstep(0.64, 0.56, M.a); glow += cT * ln * 2.6; c = mix(c, cT, ln);`,
  block: /* glsl */ `
    vec2 bs = uBlk; float row = floor(q.y / bs.y); vec2 b = vec2(q.x / bs.x + 0.5 * mod(row, 2.0) + 0.2 * h21(vec2(row, 3.0)), q.y / bs.y), bi = floor(b), bf = fract(b);
    vec2 e = min(bf, 1.0 - bf) * bs; float wear = 0.025 + 0.035 * n21(q * 5.0), joint = smoothstep(wear + 0.03, wear, min(e.x, e.y)), id = h21(bi + 11.0);
    float h = rockAt(vG * 1.7, px * 1.7); vec3 r = mix(cR2, cR1, smoothstep(0.05, 0.7, h * 0.6 + 0.5 * id)) * (0.82 + 0.36 * id) * mix(vec3(1.0), gr(q * uS.x + id * 7.0, fine), uS.y);
    // (some blocks are carved: rings, a square spiral, a sun)
    vec2 g = (bf - 0.5) * bs / bs.y; float rr = length(g), carve = 0.0;
    if (id > 0.62 && id < 0.8) carve = smoothstep(0.03, 0.0, abs(abs(rr - 0.24) - 0.1) - 0.02) * step(rr, 0.42);
    else if (id >= 0.8) { float a = atan(g.y, g.x); carve = max(smoothstep(0.03, 0.0, abs(rr - 0.16) - 0.022), smoothstep(0.02, 0.0, abs(fract(a * 1.9099) - 0.5) * rr - 0.035) * smoothstep(0.24, 0.26, rr) * step(rr, 0.42)); }
    r *= 1.0 - 0.45 * carve; r *= mix(1.0, 0.32, joint);
    float mo = smoothstep(0.5, 0.72, n21(q * 0.45) * 0.5 + n21(q * 2.1) * 0.2 + 0.35 * smoothstep(0.35, 0.0, e.y) * step(0.5, bf.y) + 0.22 * joint) * uMoss * (0.5 + 0.5 * n21(q * 9.0)); r = mix(r, mix(vec3(0.09, 0.17, 0.035), vec3(0.24, 0.35, 0.07), fine), mo);
    vec2 tf = abs(fract(q / 0.52) - 0.5); float tj = smoothstep(0.475, 0.49, max(tf.x, tf.y)), dia = abs(tf.x + tf.y - 0.32);
    vec3 s = mix(cS1, cS2, h21(floor(q / 0.52)) * 0.7 + 0.3 * n21(q * 3.0)); s = mix(s, cT, smoothstep(0.03, 0.015, dia) * 0.85); s *= 1.0 - 0.6 * tj;
    float ln = smoothstep(0.36, 0.44, M.a) * smoothstep(0.64, 0.56, M.a);
    c = mix(s, r, on); c = mix(c, cT * 1.1, ln * 0.9); rgh = mix(uR.y, uR.x, on); rgh = mix(rgh, 0.35, ln); mtl = max(ln, (1.0 - on) * smoothstep(0.03, 0.015, dia)) * 0.8;
    hgt = mix(-0.012 * tj, 0.1 * h - 0.09 * joint - 0.05 * carve + 0.05 * mo * n21(q * 14.0), on);`,
  ice: /* glsl */ `
    float w = 0.35 * n21(q * vec2(0.6, 0.2)), fl = n21(vec2(q.x * 2.6 + w * 4.0, q.y * 0.22)) * 0.6 + n21(vec2(q.x * 6.5 + w * 6.0, q.y * 0.5)) * 0.4, fr = n21(q * 9.0) * 0.5 + n21(q * 23.0) * 0.5;
    vec3 r = mix(cR2, cR1, smoothstep(0.15, 0.75, fl * 0.7 + fr * 0.3)) * mix(vec3(1.0), gr(q * uS.x, fine), uS.y);
    // (clear ice: you look into it, past planes of cracks and strings of bubbles)
    vec3 V = normalize(vG - cameraPosition); vec2 into = V.xy / max(-V.z, 0.25); float k1 = crackAt((q + into * 0.12) * vec2(1.0, 0.5)), k2 = crackAt((q + into * 0.5) * vec2(0.62, 0.34) + 4.0), deep = n21((q + into * 0.9) * 0.5);
    vec3 s = mix(cS1, cS2, smoothstep(0.15, 0.85, deep)); s += vec3(0.55, 0.8, 0.95) * (0.5 * smoothstep(0.045, 0.0, k1) + 0.28 * smoothstep(0.06, 0.0, k2));
    vec2 bc = (q + into * 0.3) * 7.0; s += vec3(0.5, 0.7, 0.85) * step(0.93, h21(floor(bc))) * smoothstep(0.3, 0.1, length(fract(bc) - 0.5)) * near * 0.6;
    c = mix(s, r, on); rgh = mix(uR.y, uR.x, on); hgt = mix(0.03 * n21(q * vec2(2.2, 0.5)), fl * 0.24 + fr * 0.03 * near, on);
    glow += mix(cS1 * 0.12, vec3(0.0), on) + on * spark(q * 48.0, cameraPosition.xy) * near * vec3(0.7, 0.8, 0.95);`,
  tower: /* glsl */ `
    // (ledges and fins of cast stone to climb; between them the windows of whoever's still up)
    vec2 pn = vec2(q.x / 2.0, q.y / 0.56), pf = fract(pn); float fin = smoothstep(0.06, 0.1, pf.y) * smoothstep(0.52, 0.46, pf.y), rib = smoothstep(0.47, 0.485, abs(pf.x - 0.5));
    vec3 r = mix(cR2, cR1, fin) * (0.86 + 0.28 * h21(floor(vec2(pn.x, pn.y / 6.0)))) * mix(vec3(1.0), gr(q * uS.x, fine), uS.y); r *= 1.0 - 0.5 * rib; r *= 0.8 + 0.3 * n21(q * vec2(2.0, 0.16));
    vec2 wn = vec2(q.x / 1.5, q.y / 1.9), wi = floor(wn), wf = fract(wn); float fr = max(smoothstep(0.455, 0.47, abs(wf.x - 0.5)), smoothstep(0.46, 0.473, abs(wf.y - 0.5))), id = h21(wi + 5.0), who = h21(wi + 31.0);
    vec3 V = normalize(vG - cameraPosition); vec2 in2 = clamp(wf + V.xy / max(-V.z, 0.3) * vec2(0.3, 0.24), 0.0, 1.0);
    vec3 lamp = who < 0.42 ? vec3(1.0, 0.66, 0.34) : who < 0.75 ? vec3(0.55, 0.78, 1.0) : vec3(0.72, 1.0, 0.45); float room = 0.35 + 0.65 * smoothstep(0.1, 0.95, in2.y); room *= 1.0 - 0.7 * step(in2.y, 0.32 + 0.12 * step(0.4, fract(in2.x * 2.0 + who))); room *= 0.75 + 0.25 * step(0.06, abs(in2.x - who));
    float lit = step(0.46, id); vec3 s = mix(cS2, cS1, wf.y) * (1.0 - 0.5 * fr);
    glow += (1.0 - on) * (1.0 - fr) * lit * lamp * room * (0.55 + 0.7 * who); float ln = smoothstep(0.36, 0.44, M.a) * smoothstep(0.64, 0.56, M.a); glow += cT * ln * 3.2;
    c = mix(s, r, on); rgh = mix(mix(uR.y, 0.5, fr), uR.x, on); mtl = 0.25 * on; hgt = on * (0.07 * fin - 0.03 * rib) + (1.0 - on) * 0.03 * fr;`,
  column: /* glsl */ `
    float lane = q.x / 0.92 + 0.22 * n21(vec2(q.x * 0.4, q.y * 0.06)), id = floor(lane), u = fract(lane) - 0.5, dy = h21(vec2(id, 2.0)); float seg = q.y / (3.2 + 4.6 * dy) + dy * 9.0, si = floor(seg), sf = fract(seg);
    float edge2 = 0.5 - abs(u), groove = smoothstep(0.075, 0.0, edge2), brk = smoothstep(0.012, 0.0, min(sf, 1.0 - sf)) * step(0.35, h21(vec2(id, si + 4.0))), id2 = h21(vec2(id, si)), h = rockAt(vG * 1.5, px * 1.5);
    vec3 r = mix(cR2, cR1, smoothstep(0.05, 0.75, h * 0.6 + id2 * 0.5)) * mix(vec3(1.0), gr(q * uS.x + id2 * 5.0, fine), uS.y) * (0.8 + 0.4 * abs(u)); r *= (1.0 - 0.75 * groove) * (1.0 - 0.6 * brk);
    float ck = crackAt(q * 0.62 + 0.5 * vec2(n21(q * 1.1), n21(q * 1.1 + 5.0))), beat = 0.6 + 0.4 * sin(uT * 1.1 + n21(q * 0.4) * 9.0);
    vec3 s = mix(cS1, cS2, n21(q * 1.3)); float hot = smoothstep(0.075, 0.0, ck), warm = smoothstep(0.45, 0.0, ck);
    glow += (1.0 - on) * (cH * hot * 3.4 * beat + cH * warm * warm * 0.35 * beat); glow += cH * on * groove * brk * 0.6 * beat * smoothstep(26.0, 0.0, q.y);
    c = mix(s, r, on); rgh = mix(uR.y, uR.x, on); hgt = mix(0.05 * smoothstep(0.0, 0.3, ck), 0.14 * sqrt(max(0.0, 1.0 - 3.4 * u * u)) + 0.1 * (id2 - 0.5) + 0.06 * h - 0.05 * brk, on);`,
  crystal: /* glsl */ `
    float h = rockAt(vG * 1.2, px * 1.2); vec3 r = mix(cR2, cR1, smoothstep(0.1, 0.65, h)) * mix(vec3(1.0), gr(q * uS.x, fine), uS.y);
    float vein = smoothstep(0.022, 0.0, abs(n21(q * 0.3 + 0.35 * n21(q * 0.9)) - 0.5)) * smoothstep(0.5, 0.72, n21(q * 0.09 + 7.0)); glow += on * cH * vein * 0.5 * (0.6 + 0.4 * sin(uT * 0.8 + q.y * 0.6));
    glow += on * step(0.985, h21(floor(q * 6.0))) * smoothstep(0.35, 0.05, length(fract(q * 6.0) - 0.5)) * mix(cS1, cS2, h21(floor(q * 6.0) + 3.0)) * 1.6 * near;
    // (the smooth parts are one great crystal's faces: each its own plane, lit from inside)
    vec2 g = q * vec2(1.05, 0.62), gi = floor(g), gf = fract(g); float b1 = 9.0, b2 = 9.0; vec2 id = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y), z = o + vec2(h21(gi + o), h21(gi + o + 17.0)) - gf; float d = abs(z.x) * 0.9 + abs(z.y); if (d < b1) (b2 = b1, b1 = d, id = gi + o); else if (d < b2) b2 = d; }
    float ed = smoothstep(0.09, 0.0, b2 - b1), a = h21(id + 9.0) * 6.283; tip = vec2(cos(a), sin(a)) * 0.42 * (1.0 - on);
    vec3 s = mix(cS1, cS2, smoothstep(0.1, 0.9, h21(id) * 0.6 + 0.4 * n21(q * 0.2))); glow += (1.0 - on) * s * (0.16 + 0.22 * h21(id + 3.0) + 0.9 * ed) * (0.75 + 0.25 * sin(uT * 0.7 + h21(id) * 6.0));
    c = mix(s * 0.55, r, on); rgh = mix(uR.y, uR.x, on); hgt = on * h * 0.36;`,
};

/** The wall's surface. `wet`: how high (m) the sea keeps it dark. */
export function faceMaterial(wall, F, { low = false } = {}) {
  const { t: map, edge } = mapOf(wall), W = wall.nx * CELL, H = wall.ny * CELL, T = { value: 0 };
  const U = {
    uMap: { value: map }, uSize: { value: new THREE.Vector2(W, H) }, uT: T, uA: { value: scan(F.scan[0]) },
    cR1: C(F.rock[0]), cR2: C(F.rock[1]), cS1: C(F.slick[0]), cS2: C(F.slick[1]), cT: C(F.trim ?? "#ffffff"), cH: C(F.hot ?? "#ffffff"),
    uS: { value: new THREE.Vector4(F.scan[1], F.scan[2], F.beds ?? 0, 1 / (F.bedsM ?? 5)) }, uR: { value: new THREE.Vector2(...F.rough) }, uWet: { value: 11 }, uMoss: { value: F.moss ?? 0 }, uBlk: { value: new THREE.Vector2(...(F.block ?? [1, 1])) }, uTint: { value: F.tint ?? 0.12 }, uStr: { value: F.streak ?? 0 },
  };
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.9, name: `Wall ${F.kind}` });
  m.defines = { ...m.defines, OCT: low ? 3 : 5, ...(F.cracks ? { CRACKS: "" } : {}), ...(F.wet ? { WET: "" } : {}), ...(low ? { LOWFI: "" } : {}), ...(["panel", "block", "tower"].includes(F.kind) ? { CRISP: "" } : {}), ...(F.kind === "tower" ? { TOWER: "" } : {}) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vA; varying vec3 vG; varying vec3 vHold; attribute vec2 aHold;").replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        // (a hold: the same stone, cut from where it stands. vHold: how far out of the wall, its chalk, its own shade)
        vG = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz, vA = vG.xy, vHold = vec3(max(position.z, 0.0) + 0.001, aHold);
      #else
        vA = uv, vG = (modelMatrix * vec4(position, 1.0)).xyz, vHold = vec3(0.0);
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec2 vA; varying vec3 vG; uniform sampler2D uMap, uA; uniform vec2 uSize, uR, uBlk; uniform vec3 cR1, cR2, cS1, cS2, cT, cH; uniform vec4 uS; uniform float uT, uWet, uMoss;
      varying vec3 vHold; uniform float uTint, uStr; float wOn, wRgh, wHgt, wMtl; vec3 wGlow; vec2 wTip;\n${NOISE}\n${ROCK}
      vec3 gr(vec2 p, float k) { vec3 g = grain(uA, p, k); return mix(vec3(dot(g, vec3(0.3, 0.5, 0.2))), g, uTint); }`)
      .replace("#include <color_fragment>", `{
        vec2 q = vA; float px = max(length(dFdx(vG)), length(dFdy(vG))), near = smoothstep(0.05, 0.008, px), fine = 0.5 + (n21(q * 1.9) - 0.5) * 0.6 + (n21(q * 6.3) - 0.5) * 0.4 * near;
        vec2 mq = q;
        #ifndef CRISP
          mq += (vec2(n21(q * 2.4), n21(q * 2.4 + 9.0)) - 0.5) * 0.24 + (vec2(n21(q * 8.0), n21(q * 8.0 + 5.0)) - 0.5) * 0.07;
        #endif
        vec4 M = texture2D(uMap, (mq + vec2(uSize.x * 0.5, 0.0)) / uSize); bool isHold = vHold.x > 0.0; if (isHold) M = vec4(0.8, 0.0, 1.0, 1.0); float on = smoothstep(0.44, 0.56, M.a); vec3 c = cR1, glow = vec3(0.0); float rgh = 0.9, hgt = 0.0, mtl = 0.0; vec2 tip = vec2(0.0);
        // (past the climb's own edges the same stone goes on: the cliff round it wears this too)
        if (abs(q.x) > uSize.x * 0.5) {
          M = vec4(0.7, 0.0, 1.0, 1.0), on = 1.0;
          #ifdef TOWER
            on = max(step(fract(q.x / 7.5), 0.24), step(fract(q.y / 11.4), 0.12)), M.a = on, M.b = on;
          #endif
        }
        ${KINDS[F.kind]}
        // the step down to what's smooth: a shade along its edge, so its shape reads from far below
        float rim = smoothstep(0.95, 0.55, M.b) * smoothstep(0.05, 0.4, M.b); c *= 1.0 - 0.3 * rim * mix(0.6, 1.0, on);
        // chalk: a hand's print here and there along the ways up, thicker where everyone has been
        float dust = smoothstep(0.46, 0.74, n21(q * 2.6) * 0.55 + n21(q * 7.7 + 3.0) * 0.45) * M.g * M.g * on; c = mix(c, vec3(0.93, 0.94, 0.92), dust * CHALKED); rgh = mix(rgh, 0.95, dust);
        if (isHold) {
          // (dark where it leaves the wall, worn pale on top, and chalked by every hand before yours)
          float up = vHold.x; c *= mix(0.42, 1.0, smoothstep(0.0, 0.055, up)) * vHold.z; float d2 = vHold.y * smoothstep(0.3, 0.62, n21(q * 11.0) * 0.6 + n21(q * 31.0) * 0.4) * smoothstep(0.02, 0.07, up); c = mix(c, vec3(0.9, 0.91, 0.89), d2 * 0.85), rgh = mix(rgh, 0.95, d2);
        }
        diffuseColor.rgb = c; wOn = on; wRgh = rgh; wHgt = hgt + 0.08 * smoothstep(0.3, 0.7, M.a); wMtl = mtl; wGlow = glow; wTip = tip;
      }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(wRgh, 0.05, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = wMtl;")
      .replace("#include <normal_fragment_maps>", `
        normal = normalize(normal + (viewMatrix * vec4(wTip, 0.0, 0.0)).xyz);
        #ifndef LOWFI
        normal = bumped(normal, -vViewPosition, wHgt * smoothstep(0.35, 0.03, max(length(dFdx(vG)), length(dFdy(vG)))));
        #endif`)
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += wGlow;");
  };
  m.defines.CHALKED = (["ice", "moon"].includes(F.kind) ? 0.35 : F.kind === "panel" || F.kind === "tower" ? 0.25 : 0.72).toFixed(2);
  m.customProgramCacheKey = () => `climbFace4${F.kind}${low}${F.cracks ?? 0}${F.wet ?? 0}${m.defines.CHALKED}`;
  return { material: m, time: T, map, edge };
}

// --- the holds ----------------------------------------------------------------------------------------------------------------
/** A ball of even triangles, each corner there once: { V: [x, y, z, …], I: [three corners a face, …] }. */
const BALLS = new Map();
function ball(d) {
  let b = BALLS.get(d);
  if (b) return b;
  const P = new THREE.IcosahedronGeometry(1, d).attributes.position, at = new Map(), V = [], I = [];
  for (let i = 0; i < P.count; i++) {
    const p = [P.getX(i), P.getY(i), P.getZ(i)], k = p.map((c) => Math.round(c * 4096)).join();
    if (!at.has(k)) at.set(k, V.length / 3), V.push(...p);
    I.push(at.get(k));
  }
  BALLS.set(d, (b = { V, I }));
  return b;
}
/** A form with its light: round from face to face, but an edge where two of them turn further than `sharp` (a cosine) from one another. */
function shaded(P, I, sharp = -1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3)), g.setIndex(I), g.computeVertexNormals();
  if (sharp <= -1) return g;
  const n = I.length / 3, F = new Float32Array(n * 3), S = new Float32Array(n), by = Array.from({ length: P.length / 3 }, () => []), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < n; f++) {
    a.fromArray(P, I[f * 3] * 3), b.fromArray(P, I[f * 3 + 1] * 3).sub(a), c.fromArray(P, I[f * 3 + 2] * 3).sub(a), b.cross(c), (S[f] = b.length()), b.normalize().toArray(F, f * 3);
    for (let k = 0; k < 3; k++) by[I[f * 3 + k]].push(f);
  }
  const o = g.toNonIndexed(), N = o.attributes.normal;
  for (let f = 0; f < n; f++) for (let k = 0; k < 3; k++) {
    a.set(0, 0, 0), b.fromArray(F, f * 3);
    for (const q of by[I[f * 3 + k]]) if (c.fromArray(F, q * 3).dot(b) >= sharp) a.addScaledVector(c, S[q]);
    a.normalize(), N.setXYZ(f * 3 + k, a.x, a.y, a.z);
  }
  return o;
}
/** The shapes a hold comes in: about a hand across, its back at z = 0, standing out along +z, its grip on top. d: how fine. */
function holdForms(kind, d) {
  const out = [];
  const from = (seed, f, sharp) => {
    const { V, I } = ball(d), P = new Float32Array(V.length), v = new THREE.Vector3(), r = rngOf(seed), ph = [r() * 9, r() * 9, r() * 9];
    const n = (x, y, z) => Math.sin(x * 3.1 + ph[0]) * Math.cos(y * 2.7 + ph[1]) * 0.5 + Math.sin(z * 4.3 + x * 2.2 + ph[2]) * 0.3 + Math.sin(y * 7.1 + z * 5.3 + ph[0]) * 0.14;
    for (let i = 0; i < V.length; i += 3) v.fromArray(V, i), f(v, n(v.x, v.y, v.z)), (v.z = Math.max(-0.05, v.z)), v.toArray(P, i);
    // (its back is in the wall: nobody sees that)
    const F = [];
    for (let i = 0; i < I.length; i += 3) if (Math.max(P[I[i] * 3 + 2], P[I[i + 1] * 3 + 2], P[I[i + 2] * 3 + 2]) > -0.05) F.push(I[i], I[i + 1], I[i + 2]);
    return shaded(P, F, sharp);
  };
  const cut = (v, y, k) => { if (v.y > y) v.y = y + (v.y - y) * k; };
  if (kind === "tower") {
    // (cast ledges: a square lip with its edge worn round)
    for (const [w, h, z] of [[0.24, 0.05, 0.15], [0.17, 0.06, 0.17], [0.3, 0.04, 0.12], [0.12, 0.09, 0.15]]) out.push(from(3, (v) => { const p = 7, l = (Math.abs(v.x) ** p + Math.abs(v.y) ** p + Math.abs(v.z) ** p) ** (1 / p); v.set((v.x / l) * w, (v.y / l) * h, (v.z / l) * z); }, 0.8));
    return out;
  }
  if (kind === "crystal") {
    for (const [n, k] of [[3, 1], [4, 0.85], [2, 1.15], [5, 0.75]]) {
      const parts = [], r = rngOf(n * 77);
      for (let i = 0; i < n; i++) { const a = r() * 6.28, L = (0.2 + 0.16 * r()) * k, w = (0.05 + 0.045 * r()) * k, g = new THREE.CylinderGeometry(w, w * 0.8, L, 6, 1).toNonIndexed(), tip = new THREE.ConeGeometry(w, w * 1.6, 6, 1).toNonIndexed().translate(0, L / 2 + w * 0.8, 0); for (const q of [g, tip]) { q.rotateX(Math.PI / 2 - 0.5 * r()).rotateZ(a).translate(Math.cos(a) * 0.07, Math.sin(a) * 0.05, L * 0.3); q.deleteAttribute("uv"); parts.push(q); } }
      const P = parts.flatMap((g) => [...g.attributes.position.array]), g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.computeVertexNormals(), out.push(g);
    }
    return out;
  }
  if (kind === "panel") {
    // (a gym's, cast: a jug with its scoop, a rail, a dome, a pinch, a horn, and a three-sided block)
    out.push(from(11, (v, n) => { const k = 1 + 0.05 * n; v.set(v.x * 0.21 * k, v.y * 0.115 * k, v.z * 0.17 * k); if (v.y > 0.015) v.y -= 0.075 * smooth(0.015, 0.09, v.y) * smooth(0.0, 0.05, 0.13 - v.z) * (1 - (v.x / 0.23) ** 2); }));
    out.push(from(23, (v, n) => { const k = 1 + 0.07 * n; v.set(v.x * 0.27 * k, v.y * 0.06 * k * (1 + 0.3 * Math.cos(v.x * 7)), v.z * 0.1 * k); cut(v, 0.03, 0.2); }));
    out.push(from(37, (v, n) => { const k = 1 + 0.05 * n; v.set(v.x * 0.17 * k, v.y * 0.17 * k, v.z * 0.12 * k); }));
    out.push(from(53, (v, n) => { const k = 1 + 0.05 * n; v.set(v.x * (0.05 + 0.055 * Math.abs(v.y)) * 1.3 * k, v.y * 0.21 * k, v.z * 0.15 * k); }));
    out.push(from(71, (v, n) => { const k = 1 + 0.05 * n; v.set(v.x * 0.11 * k * (1.1 - v.z * 0.5), v.y * 0.1 * k * (1.1 - v.z * 0.5) + 0.05 * Math.max(0, v.z) ** 2, v.z * 0.21 * k); }));
    out.push(from(89, (v) => { let d = 1; for (let i = 0; i < 3; i++) { const a = i * 2.0944 + 0.52; d = Math.max(d, (v.x * Math.cos(a) + v.y * Math.sin(a)) * 1.7 + 0.15); } d = Math.max(d, v.z * 1.5 + 0.1); v.set((v.x / d) * 0.24, (v.y / d) * 0.24, (v.z / d) * 0.16); }));
    return out;
  }
  // (stone: broken along planes, its corners only a little worn)
  for (const [seed, w, h, z, top, wear] of [[11, 0.24, 0.12, 0.15, 0.4, 22], [23, 0.34, 0.075, 0.12, 0.42, 26], [37, 0.17, 0.16, 0.16, 0.62, 14], [53, 0.12, 0.25, 0.15, 0.8, 20], [67, 0.29, 0.17, 0.1, 0.55, 26], [83, 0.2, 0.1, 0.19, 0.36, 18]]) {
    const r = rngOf(seed * 7), cuts = [[0.05, 1, 0.12, top]]; // (its top first: what a hand takes)
    for (let i = 0; i < 11; i++) { const a = r() * 6.283, u = 0.15 + 0.85 * r(); cuts.push([Math.cos(a) * Math.sqrt(1 - u * u * 0.8), Math.sin(a) * Math.sqrt(1 - u * u * 0.8), u * 0.9, 0.56 + 0.34 * r()]); }
    for (const c of cuts) { const l = Math.hypot(c[0], c[1], c[2]); (c[0] /= l), (c[1] /= l), (c[2] /= l); }
    out.push(from(seed, (v, n) => { let sum = 1; for (const c of cuts) { const k = (v.x * c[0] + v.y * c[1] + v.z * c[2]) / c[3]; if (k > 0) sum += k ** wear; } const d = sum ** (-1 / wear) * (1 + 0.05 * n); v.set(v.x * d * w * 1.25, v.y * d * h * 1.25, v.z * d * z * 1.25); }, 0.86));
  }
  return out;
}

/** A set hold's own stuff: cast resin with its grain, the chalk hands leave on top and the bolt it's set with; ledges and crystals with a light of their own. */
function holdMaterial(kind, gym) {
  const m = new THREE.MeshStandardMaterial({ roughness: gym ? 0.5 : kind === "crystal" ? 0.12 : 0.9, envMapIntensity: 0.9, name: "Holds", ...(kind === "tower" ? { metalness: 0.2 } : {}), ...(kind === "crystal" ? { flatShading: true } : {}) });
  if (kind === "crystal" || kind === "tower") {
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${kind === "crystal" ? "0.2" : "0.9 * smoothstep(0.25, 0.6, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)))"};`); };
  } else if (kind === "panel") {
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt, vUpN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position, vUpN = normal;\n#ifdef USE_INSTANCING\nvAt += instanceMatrix[3].xyz * vec3(0.7, 0.31, 0.0);\n#endif");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vAt, vUpN; float hRgh, hMtl, hBump;\n${NOISE}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        {
          float px = max(length(dFdx(vAt)), length(dFdy(vAt))), near = smoothstep(0.006, 0.0012, px); vec3 n = normalize(vUpN);
          float g = n31(vAt * 210.0), b = n31(vAt * 46.0 + 5.0), w = n31(vAt * 13.0 + 2.0);
          diffuseColor.rgb *= 0.9 + 0.12 * w + 0.1 * (g - 0.3) * near;
          // (white where every hand before yours has been: on top, worn into the grain)
          float ch = smoothstep(0.05, 0.75, n.y + 0.25 * n.z) * smoothstep(0.34, 0.72, w * 0.55 + b * 0.35 + g * 0.2 * near); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.9), ch * 0.6);
          hRgh = mix(0.58 + 0.2 * g * near, 0.95, ch), hMtl = 0.0, hBump = (0.0011 * g + 0.0014 * b) * near;
        }`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = hRgh;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = hMtl;")
        .replace("#include <normal_fragment_maps>", "normal = bumped(normal, -vViewPosition, hBump);");
    };
  }
  m.customProgramCacheKey = () => `climbHold3${kind}`;
  return m;
}

export function* faceSteps({ wall, L, tier = 3, low = tier <= 1 }) {
  const group = new THREE.Group(), F = L.face, { material, time, map, edge } = faceMaterial(wall, F, { low }), c = tier >= 3 ? 0.2 : tier === 2 ? 0.3 : 0.5, half = wall.half, M = 1.4;
  group.name = `climb-wall-${wall.id}`;
  const crisp = ["panel", "block", "tower"].includes(F.kind), step = crisp ? 0.1 : 0.13;
  /** How far in the smooth parts are set (0 … 1 of `step`). */
  const holdsAt = (a, y) => { const u = pin((a + half) / CELL - 0.5, 0, wall.nx - 1.001), v = pin(y / CELL - 0.5, 0, wall.ny - 1.001), i = Math.floor(u), j = Math.floor(v), at = (p, q) => edge[q * wall.nx + p], fu = u - i, fv = v - j; return Math.abs(a) > half ? 1 : smooth(0.12, 0.88, (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv); };
  /** Where the skin is (world): the rules' own face, with the smooth parts set in a little. */
  const skin = (a, y) => wall.out(a, y) - step * (1 - holdsAt(a, y));

  // --- the skin -----------------------------------------------------------------------------------------------------------------
  {
    const n = Math.round((wall.W + 2 * M) / c), rows = [[-1.2, 0]];
    for (let y = 0; y < wall.H - 0.05; y += c) rows.push([y, 0]);
    rows.push([wall.H - 0.1, 0.015], [wall.H - 0.02, 0.09], [wall.H, 0.24], [wall.H, 0.7], [wall.H, 2], [wall.H, 7]);
    const N = n + 1, P = new Float32Array(N * rows.length * 3), Q = new Float32Array(N * rows.length * 2);
    for (const [j, [y, back]] of rows.entries()) { for (let i = 0; i < N; i++) {
      const a = -half - M + (i / n) * (wall.W + 2 * M), k = j * N + i, e = smooth(half - 0.1, half + M, Math.abs(a));
      P[k * 3] = a, P[k * 3 + 1] = y, P[k * 3 + 2] = (back >= 2 ? wall.out(a, wall.H) - back : skin(a, y) - back) - (F.kind === "panel" || F.kind === "tower" ? 0 : 2.2 * e * e), (Q[k * 2] = a), (Q[k * 2 + 1] = y + back);
      if ((i === 0 || i === N - 1) && F.kind !== "panel" && F.kind !== "tower") P[k * 3 + 2] -= 7; // (its edge turns in behind the cliff beside it)
    }
      if (j % 12 === 11) yield;
    }
    const I = [];
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * N + i, b = a + N; I.push(a, a + 1, b, b, a + 1, b + 1); }
    const whole = new THREE.BufferGeometry();
    whole.setAttribute("position", new THREE.BufferAttribute(P, 3)), whole.setAttribute("uv", new THREE.BufferAttribute(Q, 2)), whole.setIndex(I), whole.computeVertexNormals();
    yield;
    const per = Math.round(14 / c);
    for (let j = 0; j < rows.length - 1; j += per) {
      const g = new THREE.BufferGeometry(), to = Math.min(rows.length - 1, j + per), y0 = rows[j][0], y1 = rows[to][0];
      for (const k of ["position", "uv", "normal"]) g.setAttribute(k, whole.attributes[k]);
      g.setIndex(I.slice(j * n * 6, to * n * 6));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (y0 + y1) / 2, wall.out(0, (y0 + y1) / 2) - 1), Math.hypot(half + M, (y1 - y0) / 2, 8));
      const m = new THREE.Mesh(g, material);
      (m.castShadow = tier >= 2), (m.receiveShadow = true), (m.matrixAutoUpdate = false), (m.name = "climbing wall"), group.add(m);
    }
  }

  yield;
  // --- the holds, a story at a time ------------------------------------------------------------------------------------------------
  const forms = holdForms(F.kind, tier >= 3 ? 4 : tier === 2 ? 3 : 2), stories = [], SH = 12, NEAR = 2.3, own = !L.gym && F.kind !== "crystal";
  yield;
  const N3 = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Pm = new THREE.Vector3(), B = new THREE.Matrix4(), S = new THREE.Vector3(), Q4 = new THREE.Quaternion(), Z4 = new THREE.Quaternion(), UZ = new THREE.Vector3(0, 0, 1), col = new THREE.Color(), white = new THREE.Color("#f4f6f2"), tone = [0, 0];
  const hm = holdMaterial(F.kind, L.gym);
  /** The face's way out at (a, y). */
  const normalAt = (a, y, v = new THREE.Vector3()) => { const e = 0.22; return v.set(-(wall.out(a + e, y) - wall.out(a - e, y)) / (2 * e), -(wall.out(a, y + e) - wall.out(a, y - e)) / (2 * e), 1).normalize(); };
  /** A hold as it stands: its place into B (big: a touch over its size), its color into col, or its chalk and its own shade into tone. Answers which form it is. */
  const seat = (h, big = 1) => {
    const f = Math.min(forms.length - 1, Math.floor(hash2(Math.round(h.a * 91), Math.round(h.y * 91)) * forms.length)), near = wall.lineAt(h.a, h.y), on = near.d < 0.85;
    const k = big * ((F.kind === "tower" ? 0.9 : L.gym ? 0.8 : 0.66) + 0.55 * h.q * (on ? 1.15 : 0.85) + (own ? 0.7 : 0.25) * (h.s - 0.45) * (on ? 0.5 : 1));
    normalAt(h.a, h.y, N3), X.set(1, 0, 0).addScaledVector(N3, -N3.x).normalize(), Y.crossVectors(N3, X), B.makeBasis(X, Y, N3), Q4.setFromRotationMatrix(B).multiply(Z4.setFromAxisAngle(UZ, (h.r - 0.5) * (F.kind === "tower" ? 0 : f === 3 ? 1.4 : L.gym ? 1.1 : 0.5)));
    B.compose(Pm.set(h.a, h.y, wall.out(h.a, h.y) - 0.015), Q4, S.set(k, k, k));
    if (own) (tone[0] = on ? 1 - 0.6 * near.d : 0), (tone[1] = 0.86 + 0.3 * h.r);
    else if (L.gym) col.set(on ? LINE_COLORS[near.line % LINE_COLORS.length] : F.kind === "tower" ? L.holds[Math.floor(h.r * 3)] : h.s < 0.5 ? "#e8ebe4" : "#aeb6ab");
    else col.set(L.holds[Math.floor(h.r * L.holds.length)]).multiplyScalar(0.86 + 0.24 * h.s).lerp(white, on ? 0.3 * (1 - near.d / 1.1) : 0);
    return f;
  };
  /** Room for n holds of one form, and hold i of them as seat() has it now. */
  const row = (form, n) => {
    const im = new THREE.InstancedMesh(own ? form.clone() : form, own ? material : hm, n);
    if (own) im.geometry.setAttribute("aHold", new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
    (im.receiveShadow = true), (im.matrixAutoUpdate = false), (im.name = "holds"), group.add(im);
    return im;
  };
  const stand = (im, i) => (im.setMatrixAt(i, B), own ? im.geometry.attributes.aHold.setXY(i, tone[0], tone[1]) : im.setColorAt(i, col));
  /** These holds, a mesh a form. */
  const plant = (list) => {
    const by = forms.map(() => []);
    for (const h of list) by[seat(h)].push(h);
    return by.flatMap((L2, f) => {
      if (!L2.length) return [];
      const im = row(forms[f], L2.length);
      L2.forEach((h, i) => (seat(h), stand(im, i)));
      (im.castShadow = tier >= 3), im.computeBoundingSphere();
      return [im];
    });
  };
  for (let y = 0; y < wall.H; y += SH) {
    const set = [], left = [];
    for (const h of wall.holds(y, Math.min(wall.H, y + SH))) {
      // (every one along a way up; elsewhere they come in clusters, as stone breaks and as setters set)
      const near = wall.lineAt(h.a, h.y), x = Math.round(h.a * 91), z = Math.round(h.y * 91);
      (near.d > 0.85 && F.kind !== "tower" && hash2(x, z + 5) > (L.gym ? 0.24 : 0.06) + 0.6 * smooth(0.42, 0.72, wall.fbm(h.a * 0.33 + 40, h.y * 0.33)) ? left : set).push(h);
    }
    stories.push({ y: y + SH / 2, meshes: plant(set), left, more: null });
    yield;
  }
  let was = -99, fine = null, about = null;
  return {
    group, skin, normalAt, material,
    update(t, y) {
      time.value = t % 3600;
      if (Math.abs(y - was) < 1.5) return;
      was = y;
      for (const s of stories) { const on = Math.abs(s.y - y) < (tier >= 3 ? 62 : tier === 2 ? 42 : 28); for (const m of s.meshes) m.visible = on; }
    },
    /**
     * Climbed by hand, in VR (eye: where you look from; null: not now). Whatever a hand can take is there to be seen, also
     * the ones left out for the look of it, and what's at arm's length has all its corners.
     */
    close(eye) {
      if (!eye) {
        if (about) (about = null), [...fine, ...stories.flatMap((s) => s.more ?? [])].forEach((m) => (m.visible = false));
        return;
      }
      if (about && Math.hypot(eye.x - about.x, eye.y - about.y) < 0.35) return;
      about = { x: eye.x, y: eye.y };
      for (const s of stories) {
        const on = Math.abs(s.y - eye.y) < SH / 2 + 7;
        if (on) s.more ??= plant(s.left);
        for (const m of s.more ?? []) m.visible = on;
      }
      const MOST = 40;
      // (a crystal has no more corners than it has)
      fine ??= (F.kind === "crystal" ? [] : holdForms(F.kind, 9)).map((g) => Object.assign(row(g, MOST), { fine: g }));
      for (const m of fine) m.count = 0;
      for (const h of wall.holds(eye.y - NEAR, eye.y + NEAR)) {
        if (Math.abs(h.a - eye.x) > NEAR) continue;
        const m = fine[seat(h, 1.012)];
        if (m?.count < MOST) stand(m, m.count++);
      }
      for (const m of fine) {
        m.visible = m.count > 0;
        if (!m.visible) continue;
        m.instanceMatrix.needsUpdate = true, m.computeBoundingSphere();
        if (own) m.geometry.attributes.aHold.needsUpdate = true; else m.instanceColor.needsUpdate = true;
      }
    },
    /** Where on a hold a hand at p lands: the nearest of its outside into at, the way out of it there into out. */
    touch(h, p, at, out) {
      const g = forms[seat(h)], P = g.attributes.position, I = g.index, n = I?.count ?? P.count;
      TB.copy(B), HP.copy(p).applyMatrix4(IB.copy(TB).invert()), (HP.z = Math.max(HP.z, 0.05));
      let best = Infinity;
      for (let i = 0; i < n; i += 3) {
        const [j, k, l] = I ? [I.getX(i), I.getX(i + 1), I.getX(i + 2)] : [i, i + 1, i + 2];
        TRI.setFromAttributeAndIndices(P, j, k, l), TRI.closestPointToPoint(HP, NP);
        const d = NP.distanceToSquared(HP);
        if (d < best) (best = d), at.copy(NP), TRI.getNormal(out);
      }
      return at.applyMatrix4(TB), out.transformDirection(TB), at;
    },
    dispose() {
      group.removeFromParent(), group.traverse((o) => (o.geometry?.dispose(), o.isInstancedMesh && o.dispose()));
      for (const m of fine ?? []) m.fine.dispose();
      material.dispose(), hm.dispose(), map.dispose();
    },
  };
}
const TB = new THREE.Matrix4(), IB = new THREE.Matrix4(), HP = new THREE.Vector3(), NP = new THREE.Vector3(), TRI = new THREE.Triangle();
export const inside = (a, half, m = 0.4) => pin(a, -half + m, half - m);
