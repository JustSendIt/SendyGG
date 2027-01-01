// The light as a headset's own chip can take it (public/js/vr/lite.js): the same look as three.js's, worked out shorter.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LITE, LITE_OK, matt, nine, seenIn } from "../../public/js/vr/lite.js";

test("vr: every piece of three.js's light this changes is there, as it knows it", () => {
  assert.equal(LITE_OK.is, true, "another three.js? Then lite.js swap() has to learn its lines");
  for (const [k, text] of Object.entries(LITE)) assert.ok(THREE.ShaderChunk[k] && THREE.ShaderChunk[k] !== text, k);
  // whole pieces: as many #ifs as #endifs, as many { as }
  const over = (text, a, b) => (text.match(a) ?? []).length - (text.match(b) ?? []).length;
  for (const [k, text] of Object.entries(LITE)) {
    assert.equal(over(text, /^\s*#\s*if/gm, /^\s*#\s*endif/gm), 0, `${k}: #if`);
    assert.equal(over(text, /\{/g, /\}/g), over(THREE.ShaderChunk[k], /\{/g, /\}/g), `${k}: { (three.js's own has one in each half of an #if)`);
  }
  // four looks at a shadow at a fixed spread, and no dice left that would make them crawl
  const shadow = LITE.shadowmap_pars_fragment.split("#elif defined( SHADOWMAP_TYPE_VSM )")[0];
  assert.ok(!/phi = interleavedGradientNoise[\s\S]{0,60}shadow = \(/.test(shadow));
});

/** The way the sixty-four looks go (lite.js DIRS), for a made-up sky. */
const DIRS = Array.from({ length: 64 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 64, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const sky = (f) => nine(DIRS.flatMap((d) => [...f(d), 1]));

test("vr: the nine colors say what comes from every way: an even sky, one that's lighter above, one lit from a side", () => {
  const near = (a, b, by) => a.every((v, i) => Math.abs(v - b[i]) < by);
  const even = sky(() => [0.5, 0.25, 1]);
  for (const d of DIRS) assert.ok(near(seenIn(even, d), [0.5, 0.25, 1], 0.03));
  const up = ([, y]) => [0.5 + 0.4 * y, 0.5, 0.5 - 0.2 * y], high = sky(up);
  for (const d of DIRS) assert.ok(near(seenIn(high, d), up(d), 0.04));
  const warm = ([x, , z]) => { const k = Math.max(0, 0.8 * x + 0.6 * z); return [0.1 + k, 0.1 + 0.6 * k, 0.1 + 0.2 * k]; }, side = sky(warm);
  for (const d of DIRS) assert.ok(near(seenIn(side, d), warm(d), 0.16), "(a soft one of a hard edge)");
  assert.ok(seenIn(side, [0.8, 0, 0.6])[0] > 4 * seenIn(side, [-0.8, 0, -0.6])[0], "the lit side is the light one");
  // never darker than nothing
  const spot = sky(([, y]) => (y > 0.9 ? [40, 40, 40] : [0, 0, 0]));
  for (const d of DIRS) assert.ok(seenIn(spot, d).every((v) => v >= 0));
});

/* what three.js's own light gives a rough surface under an even sky (its split sum, by numbers) and under a sun: the color c, roughness r, sheen k */
const clamp = (x) => Math.min(1, Math.max(0, x)), LUT = new Map();
function split(r, nv, N = 1024) {
  const key = `${r}|${nv}`, a2 = r ** 4, v = [Math.sqrt(1 - nv * nv), 0, nv];
  if (LUT.has(key)) return LUT.get(key);
  let A = 0, B = 0;
  for (let i = 0; i < N; i++) {
    let x = 0;
    for (let b = i, f = 0.5; b; b >>= 1, f /= 2) if (b & 1) x += f;
    const u = (i + 0.5) / N, ct = Math.sqrt((1 - u) / (1 + (a2 - 1) * u)), st = Math.sqrt(1 - ct * ct), h = [st * Math.cos(2 * Math.PI * x), 0, ct], vh = v[0] * h[0] + v[2] * h[2], nl = 2 * vh * h[2] - v[2];
    if (!(nl > 0 && vh > 0)) continue;
    const G = ((0.5 / (nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl))) * 4 * nl * vh) / h[2], fc = (1 - vh) ** 5;
    (A += ((1 - fc) * G) / N), (B += (fc * G) / N);
  }
  return LUT.set(key, [A, B]), [A, B];
}
const schlick = (vh) => 0.04 + 0.96 * 2 ** ((-5.55473 * vh - 6.98316) * vh);
const sheenOn = (nv, r = 0.6) => { const q = 1 / (r + 0.1); return clamp(Math.exp((-1.9362 + 1.0678 * r + 0.4573 * r * r - 0.8469 * q) * nv - 0.6014 + 0.5538 * r - 0.467 * r * r - 0.1255 * q)); };
function full(c, r, k, { nl, nv, nh, vh }, sun, over) {
  const [A, B] = split(r, nv), one = 0.04 * A + B, avg = 0.04 + 0.96 * 0.047619, s = one + ((one * avg) / (1 - (1 - A - B) * avg)) * (1 - A - B), a2 = r ** 4, i = 1 / 0.36;
  const gloss = (schlick(vh) * a2 * 0.5) / ((nh * nh * (a2 - 1) + 1) ** 2 * (nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl))), fuzz = ((2 + i) * Math.max(1 - nh * nh, 0.0078125) ** (i / 2) * 0.125) / Math.max(nl + nv - nl * nv, 0.25);
  return sun * nl * ((c + gloss) * (1 - k * Math.max(sheenOn(nv), sheenOn(nl))) + k * fuzz) + over * ((c * (1 - s) + s) * (1 - k * sheenOn(nv)) + k * sheenOn(nv));
}

test("vr: a rough surface is as light as three.js has it, toward the sun and away from it, seen flat and straight on", () => {
  // (the shader's own lines, read as sums: for one color. Seen at nv, which IBLSheenBRDF gets in place of the two it asks for)
  const all = LITE.lights_physical_pars_fragment, part = (from) => all.slice(all.indexOf(from)), line = (text, from) => { const i = text.indexOf(from); assert.ok(i >= 0, from); return text.slice(i + from.length, text.indexOf(";", i)); };
  const sum = (expr, ...names) => new Function("exp2", "max", "mix", "pow", "max3", "IBLSheenBRDF", ...names, `return ${expr};`).bind(null, (x) => 2 ** x, Math.max, (a, b, t) => a + (b - a) * t, Math.pow, (x) => x, (n, v, r) => sheenOn(v, r));
  const sun = part("void RE_Direct_Matt"), sky = part("void RE_Sky_Matt"), gloss = sum(line(sun, "c += "), "vh", "a", "a2", "d", "nl", "nv"), fuzz = sum(`c * ${line(sun, "c = c * ")}`, "c", "m", "i", "nh", "nl", "nv", "n", "v");
  const breath = sum(line(sky, "s = "), "f", "m"), under = sum(line(sky, "vec3 c = "), "s", "m"), soft = sum(`c * ${line(sky, "c = c * ")}`, "c", "m", "e");
  let worst = 0, off = 0, n = 0;
  for (const r of [0.74, 0.85, 0.94]) for (const c of [0.1, 0.25, 0.6]) for (const k of [0, 0.18]) for (const nv of [0.06, 0.13, 0.3, 0.6, 0.95]) for (const nl of [0.25, 0.7]) for (const to of [0, 60, 120, 180]) {
    const v = [Math.sqrt(1 - nv * nv), 0, nv], turn = Math.PI - (to * Math.PI) / 180, l = [Math.sqrt(1 - nl * nl) * Math.cos(turn), Math.sqrt(1 - nl * nl) * Math.sin(turn), nl], h = v.map((x, i) => x + l[i]), q = Math.hypot(...h), nh = h[2] / q, vh = clamp((v[0] * h[0] + v[2] * h[2]) / q);
    const m = { diffuseContribution: c, roughness: r, sheenColor: k, sheenRoughness: 0.6 }, a = r * r, a2 = a * a;
    let lit = c + gloss(vh, a, a2, nh * nh * (a2 - 1) + 1, nl, nv), dim = under(breath(1 - nv, m), m);
    if (k) (lit = fuzz(lit, m, 1 / 0.36, nh, nl, nv, 0, nv)), (dim = soft(dim, m, sheenOn(nv)));
    const is = (3 * nl * lit + dim) / full(c, r, k, { nl, nv, nh, vh }, 3, 1);
    (worst = Math.max(worst, Math.abs(is - 1))), (off += Math.abs(is - 1)), n++;
    assert.ok(Math.abs(is - 1) < 0.12, `${is.toFixed(3)} times as light: color ${c}, rough ${r}, sheen ${k}, seen at ${nv}, the sun at ${nl}, ${to}° from it`);
  }
  assert.ok(off / n < 0.025, `${(off / n).toFixed(3)} off on the whole, ${worst.toFixed(3)} at most`);
});

test("vr: matt is what's rough all over and nothing else: a polished, a metal or a mapped thing keeps its shine", () => {
  const S = THREE.MeshStandardMaterial, P = THREE.MeshPhysicalMaterial, map = new THREE.Texture();
  for (const m of [new S(), new S({ roughness: 0.8, map }), new P({ roughness: 0.9 })]) assert.equal(matt(m), true);
  for (const m of [new S({ roughness: 0.4 }), new S({ metalness: 1 }), new S({ roughnessMap: map }), new S({ metalnessMap: map }), new P({ roughness: 1, clearcoat: 1 }), new P({ roughness: 1, sheen: 1 }), new P({ roughness: 1, transmission: 0.5 }), new THREE.MeshBasicMaterial()]) assert.equal(matt(m), false);
});
