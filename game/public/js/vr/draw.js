// The picture in the headset: a game's own scene drawn for both eyes in one go, straight onto the headset's own surface.
// No composer: on a headset's chip the glow and the grade's extra passes would cost more than the whole scene, so the
// grade (exposure, the tone curve, the color) goes into every shader instead, as its last lines. Not three.js's own XR
// manager either: this can take a running session from one game's renderer to another (the launch pad, then the world).
import * as THREE from "three";
import { FILM } from "../engine/film.js";
import { LEAN, leanOf } from "../engine/lean.js";
import { patienceOf } from "../engine/patient.js";
import { createBunches } from "./bunch.js";
import { createClock } from "./clock.js";
import { NO_FIRSTS, firstUses } from "./firsts.js";
import { ways } from "./govern.js";
import { LITE, LITE_OK, uniforms as LIT, matt, skyIn } from "./lite.js";
import { chipOf } from "./report.js";
import { TWO_SHEETS, createSheets, keptSheets, onTrial, pairOf, paired, tryPair } from "./pair.js";
import { SEE, standalone } from "./see.js";
import { hears } from "./thin.js";

// Both grades are in every shader, the world's (meta/engine.js) and the cinematic games' (engine/film.js), and which one
// it is, how light and how strong the color, go in with each picture: a place with a light of its own (the Colosseum, an
// arena) or a new hour changes the numbers, never the shader. three.js gives every shader one number for that, its
// exposure, so they share it: the whole part is the light in 1024ths, the fraction half the color's strength, below zero
// it's film, and 8192 more is a picture with no curve at all (the realm's sea: its colors are what you see).
const PARS = THREE.ShaderChunk.tonemapping_pars_fragment, STUB = "vec3 CustomToneMapping( vec3 color ) { return color; }", OWN = "uniform float toneMappingExposure;";
export const TONE = `${OWN}
float vrLight() { return mod( floor( abs( toneMappingExposure ) ), 8192.0 ) / 1024.0; }
${PARS.slice(PARS.indexOf(OWN) + OWN.length).replaceAll("toneMappingExposure", "vrLight()").replace(STUB, `${FILM}
vec3 CustomToneMapping( vec3 color ) {
  bool f = toneMappingExposure < 0.0;
  vec3 c = f ? film( clamp( color, 0.0, 400.0 ), vrLight() ) : toneMappingExposure < 8192.0 ? NeutralToneMapping( color ) : clamp( color * vrLight(), 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  if ( f ) c = warmed( c, l );
  return clamp( l + 2.0 * fract( abs( toneMappingExposure ) ) * ( c - l ), 0.0, 1.0 );
}`)}`;
const HEAD = PARS.slice(0, PARS.indexOf(OWN));
/** The one number: an engine's light, its color and its curve as they are now. */
export function toneOf(E) {
  const u = E.grade?.uniforms, light = Math.max(0, Math.min(8191, Math.round((u?.toneMappingExposure?.value ?? 1) * 1024))), sat = Math.max(0, Math.min(1.998, u?.uSat?.value ?? 1));
  return (E.film ? -1 : 1) * (light + sat / 2) + (E.plain ? 8192 : 0);
}

// The haze. On the page it's in the light itself, with the grade over it all; three.js's own materials mix it in last, over
// the finished color, and far things would come out darker and less hazy than the page's, against a sky that's right. So
// in the headset it goes in just before the curve (AIRED), in plain light: three.js hands its color over as a screen shows it.
const { fog_fragment: HAZE, tonemapping_fragment: CURVE, colorspace_fragment: SHOWN } = THREE.ShaderChunk, PLAIN = "( sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb )";
const ALONE = `#ifndef VR_LAID\n${CURVE}\n#endif`, AIRED = `${HAZE.replace("fogColor", PLAIN)}\n${ALONE}`;
// Light laid over the picture: a glow (additive blending), or water, fire and trails that come mixed already (premultiplied).
// On the page it joins the light behind it, and the curve goes over both. The headset's picture has its curve already: a sum
// burns out to white by day, and brings what the curve makes of black along, a box round every flame. So it takes the curve by
// itself, less that black, and covers what's behind it by as much as it brings (a screen, not a sum): in the dark that's what
// the page shows, and by day it's near. VR_LAID is its light and how much it covers.
const LAID = `#ifdef VR_LAID
	#ifndef TONE_MAPPING
		#define toneMapping( c ) ( c )
	#endif
	gl_FragColor = VR_LAID;
	vec3 vrDark = ( 1.0 - gl_FragColor.a ) * linearToOutputTexel( vec4( toneMapping( vec3( 0.0 ) ), 1.0 ) ).rgb;
	gl_FragColor.rgb = clamp( ( linearToOutputTexel( vec4( toneMapping( gl_FragColor.rgb ), 1.0 ) ).rgb - vrDark ) / ( 1.0 - vrDark ), 0.0, 1.0 );
	gl_FragColor.a = 1.0 - pow( clamp( 1.0 - gl_FragColor.a, 0.0, 1.0 ), 0.6 ) * ( 1.0 - luminance( gl_FragColor.rgb ) );
#else
${SHOWN}
#endif`;
const GLOW = "vec4( gl_FragColor.rgb * gl_FragColor.a, 0.0 )", MIXED = "gl_FragColor", BY_HAND = /linearToOutputTexel|sRGBTransferOETF/;
/** What a material lays over the picture (VR_LAID), or "": it's drawn as any other. */
function lays(m) {
  if (m.onBeforeCompile !== finishing || m.isRawShaderMaterial || (m.isShaderMaterial && BY_HAND.test(m.fragmentShader))) return "";
  if (m.blending === THREE.AdditiveBlending) return m.premultipliedAlpha ? "" : GLOW;
  const mixed = m.blending === THREE.NormalBlending ? m.premultipliedAlpha : m.blending === THREE.CustomBlending && m.blendSrc === THREE.OneFactor && m.blendDst === THREE.OneMinusSrcAlphaFactor;
  return m.isShaderMaterial && mixed ? MIXED : "";
}
/** A plain backdrop has no shader for the curve to go in, so its color takes it here: what the haze in front of it fades to, to the letter. */
export function curved(color, tone, out = new THREE.Color()) {
  const film = tone < 0, plain = tone >= 8192, light = (Math.floor(Math.abs(tone)) % 8192) / 1024, sat = 2 * (Math.abs(tone) % 1), mix = (a, b, k) => a + (b - a) * k;
  let c = [color.r, color.g, color.b].map((v) => v * light);
  if (plain) return (c = c.map((v) => Math.min(1, v))), lit(out, c, sat);
  // (both curves roll the lights off the same way; three.js's own takes a little off the darks first, the film's colors them)
  const low = Math.min(...c), foot = film ? 0 : low < 0.08 ? low - 6.25 * low * low : 0.04, top = Math.max(...c) - foot, knee = film ? 0.72 : 0.76, d = 1 - knee;
  const to = top > knee ? 1 - (d * d) / (top + d - knee) : top, pale = 1 - 1 / ((film ? 0.16 : 0.15) * (top - to) + 1);
  c = c.map((v) => mix((v - foot) * (top ? to / top : 1), to, pale));
  const l = luma(c);
  if (film) c = c.map((v, i) => ((v += (1 - l) ** 2 * [-0.006, 0, 0.012][i] + l * l * [0.014, 0.006, -0.012][i]), mix(v, v * v * (3 - 2 * v), 0.2)));
  return lit(out, c, sat, l);
}
const luma = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, lit = (out, c, sat, l = luma(c)) => out.setRGB(...c.map((v) => Math.max(0, Math.min(1, l + sat * (v - l)))));

// A headset's own chip has its light worked out shorter (lite.js). (SEE.long: not in here; a test's own switch, too)
const LONG = Object.fromEntries(Object.keys(LITE).map((k) => [k, THREE.ShaderChunk[k]]));
const short = () => standalone() && LITE_OK.is && !SEE.long;
/** What a scene's surfaces reflect, for the short light. Should that go wrong, it's three.js's own from there on. */
function sky(r, scene, oops) {
  if (!short()) return;
  try {
    skyIn(r, scene);
  } catch (e) {
    (SEE.long = true), oops(e);
  }
}

// A shader written for the composer ends in plain light; drawn straight to the headset it needs the last lines every
// built-in material has. Added as it compiles, and only for what's compiled while the headset's picture is drawn. Its haze
// it mixes in by itself, wherever it likes.
export function finished(src) {
  if (/<colorspace_fragment>/.test(src) || BY_HAND.test(src)) return src;
  src = src.replace("#include <fog_pars_fragment>", `$&\n#ifdef USE_FOG\n#define fogColor ${PLAIN}\n#endif\n`).replace("#include <fog_fragment>", HAZE).replace("#include <tonemapping_fragment>", "");
  const at = src.search(/void\s+main\s*\(/);
  if (at < 0) return src;
  let i = src.indexOf("{", at), d = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") d++;
    else if (src[i] === "}" && !--d) break;
  }
  return `${src.slice(0, i)}\n${ALONE}\n#include <colorspace_fragment>\n${src.slice(i)}`;
}
// (every material's, but only while the headset's picture is drawn: three.js names a shader by these two, and with them there
// for good every shader the page has already would be made again)
function finishing(p) {
  if (this.isShaderMaterial && !this.isRawShaderMaterial) p.fragmentShader = finished(p.fragmentShader);
  if (short()) p.fragmentShader = `${matt(this) ? "#define MATT\n" : ""}${this.envMap ? "#define OWN_ENV\n" : ""}${p.fragmentShader}`;
  if (lays(this)) p.fragmentShader = `#define VR_LAID ${lays(this)}\n${p.fragmentShader}`;
}
const { onBeforeCompile: PLAINLY, customProgramCacheKey: NAME } = THREE.Material.prototype;
// The glows whose shader is one, each with the blending it's drawn with in the headset: a screen.
const SCREEN = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor }, glows = new WeakMap();
function naming() {
  const as = lays(this);
  as === GLOW ? glows.has(this) || glows.set(this, Object.assign(Object.create(this), SCREEN)) : glows.delete(this);
  // (one this changes nothing in keeps the page's name: the shadows' shaders are the page's own, never made again in a picture)
  return as + (this.isShaderMaterial || this.onBeforeCompile !== finishing ? NAME.call(this) : PLAINLY.toString() + (short() ? `${matt(this) ? "matt" : ""}${this.envMap ? "own" : ""}` : ""));
}
/** Three.js's own way to set a material's blending, with a glow's. One that isn't a glow any more (a spark that's dust by now) is named anew for the next picture. */
const laying = (blend) => (m, turned) => {
  const glow = m.transparent || m.blending === THREE.AdditiveBlending ? glows.get(m) : null;
  if (glow && m.blending !== THREE.AdditiveBlending) m.needsUpdate = true;
  blend(glow ?? m, turned);
};

/** Half the view across, left, up and down of every eye, as tangents: the one frustum that holds them all. */
export function around(list, out = { l: 0, r: 0, t: 0, b: 0 }) {
  out.l = out.r = out.t = out.b = 0;
  for (const m of list) (out.r = Math.max(out.r, (1 + m[8]) / m[0])), (out.l = Math.max(out.l, (1 - m[8]) / m[0])), (out.t = Math.max(out.t, (1 + m[9]) / m[5])), (out.b = Math.max(out.b, (1 - m[9]) / m[5]));
  return out;
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// (a headset's browser may run the page's timers once a second while its picture is up: nothing on the way to a picture
// waits on one. turn(): what else is due goes first, then on. nap(): until the headset's next frame)
const line = [], port = new MessageChannel(), naps = new Set();
port.port1.onmessage = () => line.shift()?.();
port.port1.unref?.(); // (a test's process ends)
const turn = () => new Promise((ok) => (line.push(ok), port.port2.postMessage(0)));
const nap = () => new Promise((ok) => (naps.add(ok), setTimeout(() => naps.delete(ok) && ok(), 60)));
/** Until the headset has had one more picture, and all else that's due has had its turn. */
export const breather = () => nap().then(turn);
/** A headset frame has come: whatever naps goes on. */
export const woken = () => {
  for (const ok of naps) ok();
  naps.clear();
};

/** The color a headset sees before anything else, and wherever a picture can't be drawn: never black. */
export const LIGHT = "#1d6b43";
const FIT = new WeakSet(); // contexts made ready for a headset
export const isFit = (r) => Boolean(r && FIT.has(r.getContext()) && !r.getContext().isContextLost?.());
/** The lights that are on in a scene. */
export const lightsOf = (scene) => {
  const out = [];
  return scene.traverseVisible((o) => o.isLight && out.push(o)), out;
};
/** What's drawn in a scene, one of each: three.js makes a shader by the material and by these things of its object. */
export function pieces(scene, seen = new Set()) {
  const out = [];
  scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
    const g = o.geometry, a = g?.attributes ?? {}, m = g?.morphAttributes ?? {};
    const key = [[o.material].flat().map((k) => k.uuid), o.type, o.isInstancedMesh && [Boolean(o.instanceColor), Boolean(o.morphTexture)], o.isBatchedMesh, o.isSkinnedMesh, o.receiveShadow, a.color?.itemSize, Object.keys(a).filter((k) => /^(uv\d?|tangent|normal)$/.test(k)).sort(), Object.keys(m), m.position?.length].join();
    if (!seen.has(key)) seen.add(key), out.push(o);
  });
  return out;
}
/**
 * A picture's context made fit for the headset. On a computer with two graphics chips the browser may start it again on the
 * headset's: it's lost for about a second, so it's waited for (5 s at most) and asked again.
 */
export async function fit(canvas, g, ms = 5000) {
  const lost = () => Boolean(g.isContextLost?.());
  for (let turn = 0; ; turn++) {
    if (lost()) {
      await new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error("the picture's context never came back")), ms);
        canvas.addEventListener("webglcontextrestored", () => (clearTimeout(t), ok()), { once: true });
      });
    }
    try {
      await g.makeXRCompatible?.();
      if (!lost()) return void FIT.add(g);
    } catch (e) {
      if (turn > 1) throw e;
      if (!lost()) await wait(400);
    }
    if (turn > 1) throw new Error("the picture's context keeps getting lost");
  }
}

/** The headset's surface keeps an alpha too, and a shader may leave less than one in it: all of it solid, or it'd show dark. */
const SOLID = new Float32Array([0, 0, 0, 1]);
function solid(g) {
  // (three.js leaves every color open after a picture, and this clear has a color of its own. Never asked of the chip:
  // getParameter waits until it has taken in the whole picture, and that in every one)
  g.colorMask(false, false, false, true), g.clearBufferfv(g.COLOR, 0, SOLID), g.colorMask(true, true, true, true);
}
/** How far a headset draws, m: as far as the game's own camera does. */
const farOf = (e) => Math.max(1000, Math.min(4e4, e.camera.far));
/**
 * And how near. That's what keeps far things apart (a road from the ground it lies on), so it's as good as the game's own,
 * and closer only while something may be right at your eyes: it would be cut open.
 */
const nearOf = (e, close) => (close ? 0.1 : Math.max(0.1, Math.min(0.2, e.camera.near)));
const OURS = new WeakSet(); // (the shaders made in here: a material has the page's too)
/** What fn draws or compiles is the headset's own: its target, and the game's grade in every shader. Then all as it was. */
export function dressed(e, target, fn) {
  const r = e.renderer, made = r.info?.programs ?? [], had = made.length, blend = r.state.setMaterial, was = { rt: r.getRenderTarget(), tone: r.toneMapping, light: r.toneMappingExposure, auto: r.autoClear };
  Object.assign(THREE.ShaderChunk, { tonemapping_pars_fragment: HEAD + TONE, tonemapping_fragment: AIRED, colorspace_fragment: LAID, fog_fragment: "" }, short() && LITE);
  if (short()) for (const k of ["physical", "lambert", "phong"]) Object.assign(THREE.ShaderLib[k].uniforms, LIT); // (whatever takes the sky's light in)
  (r.toneMapping = THREE.CustomToneMapping), (r.toneMappingExposure = toneOf(e)), (r.autoClear = true);
  Object.assign(THREE.Material.prototype, { onBeforeCompile: finishing, customProgramCacheKey: naming });
  r.state.setMaterial = laying(blend);
  // (for both eyes at once, what's drawn on the two sheets: a shadow, or a picture of something else on the way, is one)
  const heard = hears(r.getContext(), target.texture.colorSpace === TWO_SHEETS ? (text) => (r.getRenderTarget() === target ? paired(text) : text) : null);
  try {
    r.setRenderTarget(target);
    return fn(r);
  } finally {
    heard();
    for (let i = had; i < made.length; i++) OURS.add(made[i]);
    r.state.setMaterial = blend;
    Object.assign(THREE.Material.prototype, { onBeforeCompile: PLAINLY, customProgramCacheKey: NAME });
    Object.assign(THREE.ShaderChunk, { tonemapping_pars_fragment: PARS, tonemapping_fragment: CURVE, colorspace_fragment: SHOWN, fog_fragment: HAZE }, LONG);
    (r.toneMapping = was.tone), (r.toneMappingExposure = was.light), (r.autoClear = was.auto);
    r.setRenderTarget(was.rt);
  }
}
const targetOf = (w, h, two = false) => Object.assign(new THREE.WebGLRenderTarget(w, h, { colorSpace: two ? TWO_SHEETS : THREE.SRGBColorSpace, depthBuffer: true }), { isXRRenderTarget: true });

// On a headset's own chip what's small goes over in bunches (bunch.js). (A waiting room has next to nothing in it.)
export const BUNCHES = new Map(); // engine → its own
function bunchesOf(e, oops) {
  if (!standalone() || e.room) return null;
  if (!BUNCHES.has(e)) {
    BUNCHES.set(e, createBunches(e.renderer, leanOf(e).thin.says, oops));
    e.renderer.domElement.addEventListener("webglcontextlost", () => letGo(e), { once: true });
  }
  return BUNCHES.get(e);
}
const letGo = (e) => (BUNCHES.get(e)?.stop(), BUNCHES.delete(e));

/** What a place is called, for what's kept of it. (A race started from the world is another place, on the same page.) */
export const placeOf = (E) => `${globalThis.location?.pathname?.split("/")[1] ?? ""}${SEE.world && SEE.world.api.engine !== E ? "+" : ""}`;
const APART = new WeakSet(); // (engines with a shader this chip can't make for both eyes at once)
const WHY = new WeakMap(); // engine → why it's drawn one eye after the other, in a word (gate/vr-report.mjs has the words)
/** Whether an engine is to be made for both eyes in one send. */
async function forBoth(next, r) {
  const g = r.getContext(), why = APART.has(next) ? "shader" : onTrial.doubt() || (ways.pick(chipOf(g), placeOf(next)) === "one" && "slower") || (!(await tryPair(r)) && "chip");
  return why ? (WHY.set(next, why), false) : WHY.delete(next) || true;
}
let smooth = true; // whether a headset's own surface has its edges smoothed (till one has said)
const OFTEN = 512; // pictures from one look at whether both eyes are still drawn well to the next
/**
 * An engine made ready for the headset, a few ms at a time, so what the headset shows meanwhile never stands still: its
 * context on the headset's graphics chip, every shader built the headset's way, every picture on the chip.
 * gone(): nobody waits for it any more. so(k): how far it is, 0 … 1. easy: while the page is still on the screen, so with
 * a rest after every two shaders. own: what VR adds to every place (your hands, the page's sheet); only: just that.
 * mark(what): a step of it is done, for the report (its parts are all there; its shaders are).
 * two: for both eyes in one send, where the chip can (pair.js; the waiting room is always drawn the plain way: whatever
 * comes after it, a headset has a picture first), and unless the other way has held more here (govern.js). → whether it's
 * made for that: only if every shader came out right
 */
export async function prepare(next, gone = () => false, { so = () => {}, easy = false, own = [], only = false, two = true, oops = () => {}, mark = () => {} } = {}) {
  const r = next.renderer, g = r.getContext();
  await fit(r.domElement, g);
  if (gone()) return;
  two = two && !next.room && (await forBoth(next, r));
  if (gone()) return;
  // (a land's own files are part of it: waited for as the page's loading screen does, main.js)
  if (!only && SEE.world?.api.engine === next) await Promise.race([SEE.world.api.landReady, wait(15000)]);
  if (gone()) return;
  sky(r, next.scene, oops);
  const seen = new Set(), mats = new Set(), still = targetOf(4, 4, two), latest = performance.now() + (easy ? 180000 : 90000), few = easy ? 2 : standalone() ? 8 : 24;
  // (waited for as long as it gets on: only a chip that brings nothing for 20 s is stuck, and what it still owes is forced)
  const stuck = easy ? 180000 : 20000;
  let t = performance.now(), end = Math.min(latest, t + stuck);
  const breathe = async () => {
    if (performance.now() - t < 6) return;
    await turn();
    t = performance.now();
  };
  // (what's heavy in it is sorted meanwhile, while the chip has the shaders to make: the first picture's as light as any)
  const thin = only ? null : leanOf(next).thin, bunches = only ? null : bunchesOf(next, oops);
  /** A material's pictures, one by one. */
  const pictures = async (k) => {
    for (const x of [...Object.values(k), ...Object.values(k.uniforms ?? {}).map((u) => u?.value)]) {
      if (gone()) return;
      if (x?.isTexture && !x.isRenderTargetTexture && !x.isVideoTexture && x.version > 0 && x.image && x.image.complete !== false) r.initTexture(x), await breathe();
    }
  };
  // (each of them once: the chip makes the last of a shader with its first use, firsts.js. One whose shader isn't there after
  // all, a shadow's say, has asked for it now: once more later. Not while the page is on the screen: it would stumble. And
  // whatever goes wrong with it, the place opens without)
  const late = [];
  let first = NO_FIRSTS;
  const tried = (fn) => {
    try {
      return fn();
    } catch (e) {
      return first.stop(), (first = NO_FIRSTS), oops(e), true;
    }
  };
  if (!easy) tried(() => (first = firstUses(next, still, (fn) => dressed(next, still, fn), { two, smooth, ours: (p) => OURS.has(p) })));
  /** Until these have their shaders (what's heavy is sorted meanwhile). */
  const made = async (some) => {
    while (!gone() && performance.now() < end && some.some((k) => r.properties.get(k).currentProgram?.isReady() === false)) await nap(), thin?.work(easy ? 2 : 4);
  };
  const use = async (part, some) => {
    for (const k of some) await pictures(k);
    first.lit(lit());
    for (const o of part) {
      if (gone() || performance.now() > end) return;
      tried(() => first.draw(o)) || late.push(o);
      // (one that takes a while, as on somebody's first visit: never two of those between two of the headset's pictures)
      for (const from = performance.now(); !first.done() && !gone() && performance.now() < end; ) await (performance.now() - from < 8 ? turn() : nap());
      await breathe();
    }
  };
  let ready = [[], []]; // the lot whose shaders are in, and what they're for
  // (looked at again until nothing new has joined meanwhile)
  // (a sign or a light marked toneMapped: false has no curve from three.js, but on the page the composer's is over it as over
  // all else, haze and all: so it is here. The mark does nothing there. What's VR's own stays as it is)
  const graded = (o) => ([o.material].flat().forEach((m) => (m.toneMapped = true)), o);
  // (and once all their shaders are in, those of what goes together: they tell what may)
  let last = !bunches;
  const all = () => {
    const list = [...own.flatMap((o) => pieces(o, seen)), ...(only ? [] : pieces(next.scene, seen).map(graded))];
    return list.length || due.size || last ? list : ((last = true), bunches.meant(next.scene));
  };
  // (a world's late parts count too: let in before the race circuit, you'd stand still in front of it while it's put up)
  const due = new Set((!only && !easy && SEE.world?.api.engine === next && SEE.world.api.parts) || []);
  for (const p of due) p.then(() => due.delete(p) && !due.size && !gone() && mark("parts"));
  // (three.js goes through all of the scene for its lights, each time it's asked for shaders: with every lot that's a thousand
  // things again and again. They're looked up once a lot, and the first uses take them from there too)
  let lights = null;
  const lit = () => (lights ??= lightsOf(next.scene)), shaders = (part) => {
    const { scene } = next, list = lit(), own = Object.getOwnPropertyDescriptor(scene, "traverseVisible");
    Object.defineProperty(scene, "traverseVisible", { configurable: true, value: (fn) => list.forEach(fn) });
    try {
      return r.compile({ traverse: (fn) => part.forEach(fn), traverseVisible() {} }, next.camera, scene);
    } finally {
      own ? Object.defineProperty(scene, "traverseVisible", own) : delete scene.traverseVisible;
    }
  };
  const more = async () => {
    for (const n = due.size; n && n === due.size && !gone() && performance.now() < end; ) await nap();
  };
  for (let list; !gone() && performance.now() < end && ((list = all()).length || (due.size && (await more(), true))); ) for (let i = 0; i < list.length && !gone(); i += few) {
    const part = list.slice(i, i + few);
    if (!i && thin) next.scene.traverse(thin.meet);
    lights = null;
    // (the scene's own lights count once: the part brings none)
    const some = [...dressed(next, still, () => shaders(part))].filter((k) => !mats.has(k) || part.some((o) => o.bunch && o.material === k));
    for (const o of part) if (o.bunch) bunches.asked(o);
    // (a few at a time, each lot in before the next is asked for: a headset's chip makes them one by one, and the place
    // you stand in meanwhile, the page before you, even the headset's own picture would wait behind all of them)
    // (and while it's at it, the lot before gets its first use)
    await use(...ready);
    await made(some);
    for (const k of some) mats.add(k), r.properties.get(k).currentProgram?.getUniforms(), thin?.read(k), await breathe();
    ready = [part, some];
    so((i + part.length) / list.length);
    if (some.length && performance.now() < end) end = Math.min(latest, performance.now() + stuck);
    if (easy) await wait(some.length ? 60 : 0);
  }
  lights = null;
  await use(...ready);
  for (let k = 0; late.length && !gone() && k < 60; k++) await nap(), await use(late.splice(0), []);
  first.stop(), still.dispose(), mark("shaders");
  while (bunches?.fill() && !gone() && performance.now() < end) await turn();
  for (const k of two ? [...r.info.programs] : []) {
    if (gone()) return;
    if (!k.cacheKey.includes(TWO_SHEETS) || !k.isReady() || g.getProgramParameter(k.program, g.LINK_STATUS) || g.isContextLost()) continue;
    APART.add(next), WHY.set(next, "shader"), oops(new Error(`both eyes at once: ${k.name || k.type} doesn't link`));
    return prepare(next, gone, { so, easy, own, only, two: false, mark });
  }
  for (const k of mats) await pictures(k); // (one that has come meanwhile)
  if (gone()) return;
  for (const till = performance.now() + 15000; thin && !gone() && performance.now() < till && thin.work(5); ) await (easy ? wait(40) : thin.waits ? nap() : turn());
  return two;
}

/**
 * The session's pictures. oops(e): something went wrong, for the report. carried: VR came over from the page before. sharp():
 * how sharp they're to be, × what a headset's browser gives by itself each way (govern.js).
 */
export function createDrawer(session, oops = () => {}, { carried = false, sharp: wanted = () => 1, mark = () => {} } = {}) {
  const both = new THREE.ArrayCamera([]), M = new THREE.Matrix4(), N = new THREE.Matrix4(), T = {}, eyes = [], CLEAR = new THREE.Color();
  both.matrixWorldAutoUpdate = false;
  // (three.js hands a shader the camera's projectionMatrix, and one for both eyes takes two of them: these)
  Object.assign(both.projectionMatrix, { 0: new THREE.Matrix4(), 1: new THREE.Matrix4() });
  let E = null, gl = null, layer = null, rt = null, near = 0.1, far = 4000, plain = false, over = false, adds = [], last = null, soft = 0;
  // sheets: both eyes are drawn on two of them in one send (pair.js), ours (.kept: they go out on a plain surface) or the
  // headset's own; flat: not in this session (any more)
  let sheets = null, flat = false, proven = null, pics = 0, doubt = 0, missed = 0, sized = 0;
  const BACK = new THREE.Color(), made = new Map(); // engine → { ok: made ready, or on its way; own: so is what VR adds to it; two: for both eyes at once }
  const watched = new WeakSet();

  const clock = createClock();
  // (how much a headset's own chip saves at the edges of your view: the less, the more it has to spare)
  const softOf = (k) => (standalone() ? Math.max(0.4, Math.min(0.9, 0.75 - (k - 1) * 1.5)) : 0);
  // (as many dots as the headset has itself, and no more than twice as many as usual: sharper than that nobody sees)
  const own = globalThis.XRWebGLLayer?.getNativeFramebufferScaleFactor?.(session), most = own > 1 ? Math.min(1.4, own) : 1;
  // (a plain surface is as big as it can get to be from the start, and less of it is used: but not in a headset of its own chip,
  // which would have all of it to move about, nor where a browser can't use less)
  const PLAIN = standalone() || !("requestViewportScale" in (globalThis.XRView?.prototype ?? {})) ? 1 : most;
  let made0 = 1, sharpNow = 1; // (how big the plain surface was asked for; how sharp the last picture was)
  /** The two-sheet surface goes, a while after the headset has let go of it. */
  function leave() {
    if (sheets) setTimeout((old) => old.drop(), 1500, sheets)?.unref?.();
    sheets = null;
  }
  /** Both eyes at once from the headset's next frame on, on sheets of that size. */
  function pairOn(g, size = 1) {
    const pair = pairOf(g), own = pair.layers ? createSheets(session, g, pair, size) : keptSheets(session, g, pair, PLAIN);
    if (!own.kept && "fixedFoveation" in own.layer) own.layer.fixedFoveation = soft = softOf(size);
    session.updateRenderState({ [own.kept ? "baseLayer" : "layers"]: own.kept ? own.layer : [own.layer], depthNear: near, depthFar: far });
    leave(), rt?.dispose();
    rt = targetOf(own.framebufferWidth, own.framebufferHeight, true);
    (sheets = layer = own), (gl = g), (pics = doubt = missed = 0), (sized = performance.now());
    if (own.kept) last = null; // (where that one went isn't where this one goes)
  }
  /** It doesn't do here: one eye after the other from now on, as ever, and every place is made ready for that. */
  function single(e) {
    oops(e), (flat = true);
    for (const [k, m] of made) if (m.two) made.delete(k);
    if (gl) surface(gl);
  }
  /** Whether an engine is drawn for both eyes at once: its shaders are made for that. */
  const twice = (next) => !flat && !plain && !SEE.apart && Boolean(made.get(next)?.two);
  /** The headset's surface itself, plain or of sheets, is the one the session shows now. */
  const shown = () => (sheets && !sheets.kept ? session.renderState.layers?.[0] === sheets.layer : session.renderState.baseLayer === (sheets?.layer ?? layer));
  /** How big a picture can get: the headset's own sheets are made anew for each size, a plain surface is as big as it is. */
  const top = () => (sheets && !sheets.kept ? most : PLAIN);
  /** A surface of the headset's for this context, and from its next frame on that's what it shows. */
  function surface(g) {
    // (as most of the web asks for one, and what a browser takes by itself; plain: for one that showed nothing, half as big
    // and nothing smoothed, so that something is different the second time)
    made0 = plain ? 0.7 : PLAIN;
    const own = new globalThis.XRWebGLLayer(session, g, { antialias: !plain, alpha: true, depth: true, stencil: false, framebufferScaleFactor: made0 });
    if ("fixedFoveation" in own && !plain) own.fixedFoveation = soft = softOf(1);
    if (!plain) smooth = Boolean(own.antialias);
    session.updateRenderState({ baseLayer: own, depthNear: near, depthFar: far });
    leave(), rt?.dispose();
    rt = targetOf(own.framebufferWidth, own.framebufferHeight);
    (gl = g), (layer = own), (last = null);
  }

  return {
    get engine() {
      return E;
    },
    get gl() {
      return gl;
    },
    get layer() {
      return layer;
    },
    /** Both eyes are drawn at once. */
    get two() {
      return Boolean(sheets);
    },
    /** How they're drawn, in a word: "both", or why one after the other. */
    get way() {
      return sheets ? "both" : flat ? "wrong" : (WHY.get(E) ?? "");
    },
    /** How sharp this headset can be, × the usual. */
    get most() {
      return top();
    },
    /** How long the chip has a picture, ms (clock.js; 0: it can't say). */
    clock,
    /** How sharp the last picture was. */
    get sharp() {
      return last ? sharpNow : 0;
    },
    /** Where your head was in the last picture (null: none yet), to draw one by if the headset loses it for a moment. */
    get last() {
      return last;
    },
    /** What VR adds to every place: drawn there once its shaders are in too. */
    wears(list) {
      adds = list;
    },
    /** Whether an engine draws on the surface the headset has now (another 3D needs one of its own, from the next frame on). */
    shows: (next) => Boolean(layer) && next.renderer.getContext() === gl && twice(next) === Boolean(sheets),
    /** Whether an engine is ready for the headset; asked the first time, it's being made so. fail(e): it can't be. */
    prepared(next, fail) {
      const had = made.get(next);
      if (had) return had.ok;
      const m = { ok: Boolean(next.madeReady), own: false, far: 0, two: false }, gone = () => over || made.get(next) !== m; // (.madeReady: a room made ahead)
      made.set(next, m);
      const dress = () => Promise.race([prepare(next, gone, { own: adds, only: true }), wait(3000)]).catch(() => {}).then(() => (m.own = true));
      if (m.ok) dress();
      else if (next.room) prepare(next, gone).then(() => gone() || ((m.ok = true), dress()), (e) => gone() || fail(e)); // (a room has a picture before it has your hands)
      else prepare(next, gone, { own: adds, so: (k) => (m.far = Math.max(m.far, k)), two: !flat && !plain, oops, mark }).then((two) => gone() || ((m.two = Boolean(two)), (m.ok = m.own = true)), (e) => gone() || fail(e));
      return m.ok;
    },
    /** Another place is going up in it: it's made ready anew. */
    anew: (next) => void made.delete(next),
    /** How far an engine is on its way to being ready: 0 … 1. */
    far: (next) => made.get(next)?.far ?? 0,
    /** Draw with this engine from now on. Its context has to be fit for the headset; its shaders needn't be ready (light()). */
    use(next) {
      if (next === E && this.shows(next)) return;
      const canvas = next.renderer.domElement, g = next.renderer.getContext();
      far = farOf(next);
      if (this.shows(next)) session.updateRenderState({ depthFar: far });
      else if (!twice(next)) surface(g);
      else {
        try {
          pairOn(g, Math.max(0.6, Math.min(most, wanted())));
        } catch (e) {
          single(e); // (not ready for that yet: the room meanwhile)
          return;
        }
      }
      E = next;
      if (watched.has(canvas)) return;
      watched.add(canvas);
      // (its graphics chip let go of it: what it had there is gone, so it's made ready again)
      canvas.addEventListener("webglcontextlost", () => {
        watched.delete(canvas);
        for (const k of made.keys()) if (k.renderer.domElement === canvas) made.delete(k), (k.madeReady = false);
        if (E?.renderer.domElement === canvas) E = layer = gl = last = sheets = null;
      }, { once: true });
    },
    /** From now on the plainest surface there is. */
    plainly: () => (plain = true),
    /** The same place on a new surface, the plainest there is: the last one never showed a thing. */
    again() {
      if (!E) return;
      plain = true;
      for (const [k, m] of made) if (m.two) made.delete(k);
      surface(gl);
    },
    /** Whether the frame can be drawn: the layer the session shows is this one. */
    ready: () => Boolean(E && layer && shown() && !gl.isContextLost?.()),
    /** One frame of plain color, both eyes: before a place's shaders are in, or your head has been found. (The headset's own sheets are only drawn on once both are, and keep the last picture.) */
    light(color = LIGHT) {
      if (sheets) return void (sheets.kept && sheets.light(E.renderer, CLEAR.set(color).convertLinearToSRGB()));
      const r = E.renderer, was = r.getRenderTarget(), a = r.getClearAlpha();
      r.getClearColor(CLEAR);
      try {
        rt.viewport.set(0, 0, layer.framebufferWidth, layer.framebufferHeight);
        r.setRenderTargetFramebuffer(rt, layer.framebuffer);
        r.setRenderTarget(rt);
        r.setClearColor(color, 1);
        r.clear(true, true, false);
      } finally {
        r.setClearColor(CLEAR, a);
        r.setRenderTarget(was);
      }
    },
    /** One frame: the scene from your head. pose: the viewer's (or .last); rig: the room's place in the world; sharp: there's a page to read; close: something may be right at your eyes. */
    draw(pose, rig, sharp = false, close = true) {
      if (sheets && !sheets.kept && pose === last) return; // (your head's lost for a moment: there's no sheet to be had then, and the last picture stands)
      const r = E.renderer, lean = leanOf(E), waits = patienceOf(r), bunches = bunchesOf(E, oops), views = pose.views, scene = E.scene, src = E.camera, extra = made.get(E)?.own === false ? [] : adds, front = sheets?.layer ?? layer;
      while (eyes.length < views.length) eyes.push(Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false, viewport: new THREE.Vector4() }));
      both.cameras.length = 0;
      const scale = Math.max(sharp ? 0.85 : 0.6, Math.min(top(), wanted())), size = sheets?.size ?? made0, edge = sharp ? 0 : softOf(scale);
      if (!plain && !sheets?.kept && Math.abs(edge - soft) > 0.01 && "fixedFoveation" in front) front.fixedFoveation = soft = edge;
      // (a world's far plane moves out once its sky is up; the headset's follows, from the next frame, and the near one your head)
      const f = farOf(E), n = nearOf(E, close);
      if (f !== far || n !== near) session.updateRenderState({ depthNear: (near = n), depthFar: (far = f) });
      for (const v of views) v.requestViewportScale?.(Math.min(1, scale / size));
      let at = null;
      if (sheets) {
        try {
          (at = sheets.open(views, "requestViewportScale" in views[0] || views[0].port ? 1 : scale / size)), (missed = 0);
        } catch (e) {
          if (++missed > 30) single(e); // (a new surface may need a moment)
          return;
        }
      }
      views.forEach((v, i) => {
        const c = eyes[i], p = at?.port ?? v.port ?? layer.getViewport(v);
        c.viewport.set(p.x, p.y, p.width, p.height);
        c.matrixWorld.multiplyMatrices(rig.matrixWorld, M.fromArray(v.transform.matrix));
        c.matrixWorldInverse.copy(c.matrixWorld).invert();
        c.projectionMatrix.fromArray(v.projectionMatrix), c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        c.position.setFromMatrixPosition(c.matrixWorld);
        (c.near = near), (c.far = far), (c.layers.mask = src.layers.mask);
        both.cameras.push(c);
        // (from between your eyes to this one, and on to its sheet. Without the place's own numbers: far from its middle they're too coarse)
        if (at) both.projectionMatrix[at.order[i]].multiplyMatrices(c.projectionMatrix, M.fromArray(v.transform.matrix).invert().multiply(N.fromArray(pose.transform.matrix)));
      });
      both.isArrayCamera = !at;
      // what's drawn at all: one view round both eyes, a little wider and from a little further back
      const a = around(views.map((v) => v.projectionMatrix), T), k = near * 1.12;
      both.matrixWorld.multiplyMatrices(rig.matrixWorld, M.fromArray(pose.transform.matrix)), both.matrixWorldInverse.copy(both.matrixWorld).invert();
      both.projectionMatrix.makePerspective(-a.l * k, a.r * k, a.t * k, -a.b * k, near, far), both.projectionMatrixInverse.copy(both.projectionMatrix).invert();
      both.position.setFromMatrixPosition(both.matrixWorld);
      (both.near = near), (both.far = far), (both.layers.mask = src.layers.mask);
      sky(r, scene, oops);
      // onto the headset's surface
      const back = scene.background, ask = at && (doubt > 0 || pics === 0 || pics === 2 || pics % OFTEN === OFTEN - 1);
      if (back?.isColor && E.grade) scene.background = curved(back, toneOf(E), BACK); // (a waiting room has no grade: its color is as it is)
      for (const o of extra) scene.add(o);
      try {
        at ? rt.viewport.set(at.port.x, at.port.y, at.port.width, at.port.height) : rt.viewport.set(0, 0, layer.framebufferWidth, layer.framebufferHeight);
        r.setRenderTargetFramebuffer(rt, layer.framebuffer);
        if (ask) while (gl.getError()); // (what others left there isn't this picture's)
        at || clock.begin(gl); // (never with two sheets: a chip draws nothing at all on them while a timer runs)
        // (it waits for no shader: what joins while you're in there comes a moment later, and the picture never stands still)
        waits.picture(() => lean.draw(both, () => (r.info.reset(), dressed(E, rt, () => (at && sheets.lay(r.state), bunches ? bunches.round(scene, rt, both.position, () => r.render(scene, both)) : r.render(scene, both), sheets?.kept || solid(gl), at && sheets.done(r)))), oops, E.look?.every ?? 1));
      } finally {
        clock.end(), clock.sent(gl);
        for (const o of extra) scene.remove(o);
        scene.background = back;
      }
      waits.ahead(scene, src, null, (fn) => dressed(E, rt, fn));
      bunches?.rest((o) => waits.ask([o], scene, src, null, (fn) => dressed(E, rt, fn)));
      // (its own things are only good inside this frame)
      last = { transform: { matrix: pose.transform.matrix.slice() }, views: views.map((v, i) => ({ projectionMatrix: v.projectionMatrix.slice(), transform: { matrix: v.transform.matrix.slice() }, port: { x: eyes[i].viewport.x, y: eyes[i].viewport.y, width: eyes[i].viewport.z, height: eyes[i].viewport.w } })) };
      sharpNow = (eyes[0].viewport.width / (at ? sheets.framebufferWidth : layer.framebufferWidth / views.length)) * size;
      if (!at) return;
      // (the first picture on the sheets and the third are asked whether all is well: asking takes the chip a while. And one
      // now and then, for what has come in since: where it's wrong three times running, it's not just something being loaded)
      const bad = (++pics, ask ? this.health() : "") || (pics === 3 ? sheets.seen() : "");
      doubt = bad ? doubt + 1 : 0;
      if (bad && (pics < 4 || doubt > 2)) return single(new Error(`both eyes at once: ${bad}`));
      proven ? proven() : (proven = onTrial.start(carried));
      // (a headset may take no smaller part of a sheet, as it does of its plain surface: a smaller picture is smaller sheets then)
      if (sheets.kept || Math.abs(sharpNow - scale) < 0.07 || performance.now() - sized < 1000) return;
      try {
        pairOn(gl, scale);
      } catch (e) {
        single(e);
      }
    },
    /** What the headset's surface says of itself, inside a frame ("" is all well): for the report. */
    health() {
      const r = E.renderer, was = r.getRenderTarget();
      r.setRenderTargetFramebuffer(rt, layer.framebuffer);
      r.setRenderTarget(rt);
      const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER), e = gl.getError();
      r.setRenderTarget(was);
      return [s !== gl.FRAMEBUFFER_COMPLETE && `surface 0x${s.toString(16)}`, e && `gl 0x${e.toString(16)}`].filter(Boolean).join(", ");
    },
    stop() {
      over = true;
      made.clear();
      for (const k of [...LEAN.values()]) k.stop();
      for (const e of [...BUNCHES.keys()]) letGo(e);
      leave(), rt?.dispose(), onTrial.over();
      rt = E = layer = last = null;
    },
  };
}
