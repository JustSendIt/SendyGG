// The picture in the headset: a game's own scene drawn for both eyes in one go, straight onto the headset's own surface.
// No composer: on a headset's chip the glow and the grade's extra passes would cost more than the whole scene, so the
// grade (exposure, the tone curve, the color) goes into every shader instead, as its last lines. Not three.js's own XR
// manager either: this can take a running session from one game's renderer to another (the launch pad, then the world).
import * as THREE from "three";
import { FILM } from "../engine/film.js";
import { SEE, standalone } from "./see.js";
import { createStill } from "./still.js";
import { createThin, hears } from "./thin.js";

// Both grades are in every shader, the world's (meta/engine.js) and the cinematic games' (engine/film.js), and which one
// it is, how light and how strong the color, go in with each picture: a place with a light of its own (the Colosseum, an
// arena) or a new hour changes the numbers, never the shader. three.js gives every shader one number for that, its
// exposure, so the three share it: the whole part is the light in 1024ths, the fraction half the color's strength, and
// below zero it's film.
const PARS = THREE.ShaderChunk.tonemapping_pars_fragment, STUB = "vec3 CustomToneMapping( vec3 color ) { return color; }", OWN = "uniform float toneMappingExposure;";
export const TONE = `${OWN}
float vrLight() { return floor( abs( toneMappingExposure ) ) / 1024.0; }
${PARS.slice(PARS.indexOf(OWN) + OWN.length).replaceAll("toneMappingExposure", "vrLight()").replace(STUB, `${FILM}
vec3 CustomToneMapping( vec3 color ) {
  bool f = toneMappingExposure < 0.0;
  vec3 c = f ? film( clamp( color, 0.0, 400.0 ), vrLight() ) : NeutralToneMapping( color );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  if ( f ) c = warmed( c, l );
  return clamp( l + 2.0 * fract( abs( toneMappingExposure ) ) * ( c - l ), 0.0, 1.0 );
}`)}`;
const HEAD = PARS.slice(0, PARS.indexOf(OWN));
/** The one number: an engine's light, its color and its curve as they are now. */
export function toneOf(E) {
  const u = E.grade?.uniforms, light = Math.max(0, Math.min(8191, Math.round((u?.toneMappingExposure?.value ?? 1) * 1024))), sat = Math.max(0, Math.min(1.998, u?.uSat?.value ?? 1));
  return (E.film ? -1 : 1) * (light + sat / 2);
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
  const film = tone < 0, light = Math.floor(Math.abs(tone)) / 1024, sat = 2 * (Math.abs(tone) % 1), mix = (a, b, k) => a + (b - a) * k;
  let c = [color.r, color.g, color.b].map((v) => v * light);
  // (both curves roll the lights off the same way; three.js's own takes a little off the darks first, the film's colors them)
  const low = Math.min(...c), foot = film ? 0 : low < 0.08 ? low - 6.25 * low * low : 0.04, top = Math.max(...c) - foot, knee = film ? 0.72 : 0.76, d = 1 - knee;
  const to = top > knee ? 1 - (d * d) / (top + d - knee) : top, pale = 1 - 1 / ((film ? 0.16 : 0.15) * (top - to) + 1);
  c = c.map((v) => mix((v - foot) * (top ? to / top : 1), to, pale));
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  if (film) c = c.map((v, i) => ((v += (1 - l) ** 2 * [-0.006, 0, 0.012][i] + l * l * [0.014, 0.006, -0.012][i]), mix(v, v * v * (3 - 2 * v), 0.2)));
  return out.setRGB(...c.map((v) => Math.max(0, Math.min(1, l + sat * (v - l)))));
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
  if (lays(this)) p.fragmentShader = `#define VR_LAID ${lays(this)}\n${p.fragmentShader}`;
}
const { onBeforeCompile: PLAINLY, customProgramCacheKey: NAME } = THREE.Material.prototype;
// The glows whose shader is one, each with the blending it's drawn with in the headset: a screen.
const SCREEN = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor }, glows = new WeakMap();
function naming() {
  const as = lays(this);
  as === GLOW ? glows.has(this) || glows.set(this, Object.assign(Object.create(this), SCREEN)) : glows.delete(this);
  // (one this changes nothing in keeps the page's name: the shadows' shaders are the page's own, never made again in a picture)
  return as + (this.isShaderMaterial || this.onBeforeCompile !== finishing ? NAME.call(this) : PLAINLY.toString());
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
/** What fn draws or compiles is the headset's own: its target, and the game's grade in every shader. Then all as it was. */
function dressed(e, target, fn) {
  const r = e.renderer, blend = r.state.setMaterial, was = { rt: r.getRenderTarget(), tone: r.toneMapping, light: r.toneMappingExposure, auto: r.autoClear };
  Object.assign(THREE.ShaderChunk, { tonemapping_pars_fragment: HEAD + TONE, tonemapping_fragment: AIRED, colorspace_fragment: LAID, fog_fragment: "" });
  (r.toneMapping = THREE.CustomToneMapping), (r.toneMappingExposure = toneOf(e)), (r.autoClear = true);
  Object.assign(THREE.Material.prototype, { onBeforeCompile: finishing, customProgramCacheKey: naming });
  r.state.setMaterial = laying(blend);
  const heard = hears(r.getContext());
  try {
    r.setRenderTarget(target);
    return fn(r);
  } finally {
    heard();
    r.state.setMaterial = blend;
    Object.assign(THREE.Material.prototype, { onBeforeCompile: PLAINLY, customProgramCacheKey: NAME });
    Object.assign(THREE.ShaderChunk, { tonemapping_pars_fragment: PARS, tonemapping_fragment: CURVE, colorspace_fragment: SHOWN, fog_fragment: HAZE });
    (r.toneMapping = was.tone), (r.toneMappingExposure = was.light), (r.autoClear = was.auto);
    r.setRenderTarget(was.rt);
  }
}
/**
 * What a picture of this engine's scene can do without, and nothing you'd see: what stands still isn't worked out again and
 * what's out of view isn't gone through (still.js), and of what's heavy only the part in view is drawn (thin.js).
 */
const LEAN = new Map(), BALL = new THREE.Sphere();
function leanOf(e) {
  if (LEAN.has(e)) return LEAN.get(e);
  const thin = createThin(e.renderer), lights = new Set(), canvas = e.renderer.domElement;
  let still = null, bad = 0;
  // (does it throw a shadow into the box a light looks at? That moves with you, so a little more of it)
  const lit = (b) => {
    for (const l of lights) if (l.castShadow && (l.shadow.autoUpdate || l.shadow.needsUpdate) && (!l.shadow.map || l.shadow.getFrustum().intersectsSphere((BALL.center.fromArray(b), (BALL.radius = b[3] + 6), BALL)))) return true;
    return false;
  };
  const lean = {
    thin,
    /** A picture made so. Should that ever go wrong, it's drawn whole, there and then (three times wrong: from then on always). */
    draw(both, paint, oops) {
      if (bad > 2 || SEE.whole) return paint();
      try {
        still ??= createStill((o) => (o.isLight && o.shadow ? lights.add(o) : thin.meet(o)));
        const eye = thin.look(both);
        still.before(e.scene, (b, casts) => thin.sees(b) || (casts && lit(b)), eye);
        thin.before();
        paint();
      } catch (err) {
        bad++, oops(err), lean.back(), paint();
      } finally {
        lean.back();
      }
      try {
        thin.rest();
      } catch (err) {
        bad++, oops(err);
      }
    },
    /** All as the game has it. */
    back: () => (still?.after(), thin.after()),
    stop() {
      canvas.removeEventListener("webglcontextlost", lean.stop), thin.stop(), still?.stop(), LEAN.delete(e);
    },
  };
  // (what's made here goes with its chip. A place that's over lets go of its chip: so nothing of one is kept)
  canvas.addEventListener("webglcontextlost", lean.stop);
  LEAN.set(e, lean);
  return lean;
}
const targetOf = (w, h) => Object.assign(new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true }), { isXRRenderTarget: true });

/**
 * An engine made ready for the headset, a few ms at a time, so what the headset shows meanwhile never stands still: its
 * context on the headset's graphics chip, every shader built the headset's way, every picture on the chip.
 * gone(): nobody waits for it any more. so(k): how far it is, 0 … 1. easy: while the page is still on the screen, so with
 * a rest after every two shaders. own: what VR adds to every place (your hands, the page's sheet); only: just that.
 */
export async function prepare(next, gone = () => false, { so = () => {}, easy = false, own = [], only = false } = {}) {
  const r = next.renderer, g = r.getContext();
  await fit(r.domElement, g);
  if (gone()) return;
  // (a land's own files are part of it: waited for as the page's loading screen does, main.js)
  if (!only && SEE.world?.api.engine === next) await Promise.race([SEE.world.api.landReady, wait(15000)]);
  if (gone()) return;
  const seen = new Set(), mats = new Set(), still = targetOf(4, 4), last = performance.now() + (easy ? 180000 : 90000), few = easy ? 2 : standalone() ? 8 : 24;
  // (waited for as long as it gets on: only a chip that brings nothing for 20 s is stuck, and what it still owes is forced)
  const stuck = easy ? 180000 : 20000;
  let t = performance.now(), end = Math.min(last, t + stuck);
  const breathe = async () => {
    if (performance.now() - t < 6) return;
    await turn();
    t = performance.now();
  };
  // (looked at again until nothing new has joined meanwhile)
  // (a sign or a light marked toneMapped: false has no curve from three.js, but on the page the composer's is over it as over
  // all else, haze and all: so it is here. The mark does nothing there. What's VR's own stays as it is)
  const graded = (o) => ([o.material].flat().forEach((m) => (m.toneMapped = true)), o);
  const all = () => [...own.flatMap((o) => pieces(o, seen)), ...(only ? [] : pieces(next.scene, seen).map(graded))];
  // (what's heavy in it is sorted meanwhile, while the chip has the shaders to make: the first picture's as light as any)
  const thin = only ? null : leanOf(next).thin;
  // (a world's late parts count too: let in before the race circuit, you'd stand still in front of it while it's put up)
  const due = new Set((!only && !easy && SEE.world?.api.engine === next && SEE.world.api.parts) || []);
  for (const p of due) p.then(() => due.delete(p));
  const more = async () => {
    for (const n = due.size; n && n === due.size && !gone() && performance.now() < end; ) await nap();
  };
  for (let list; !gone() && performance.now() < end && ((list = all()).length || (due.size && (await more(), true))); ) for (let i = 0; i < list.length && !gone(); i += few) {
    const part = list.slice(i, i + few);
    if (!i && thin) next.scene.traverse(thin.meet);
    // (the scene's own lights count once: the part brings none)
    const some = [...dressed(next, still, () => r.compile({ traverse: (fn) => part.forEach(fn), traverseVisible() {} }, next.camera, next.scene))].filter((k) => !mats.has(k));
    // (a few at a time, each lot in before the next is asked for: a headset's chip makes them one by one, and the place
    // you stand in meanwhile, the page before you, even the headset's own picture would wait behind all of them)
    while (!gone() && performance.now() < end && some.some((k) => r.properties.get(k).currentProgram?.isReady() === false)) await nap(), thin?.work(easy ? 2 : 4);
    for (const k of some) mats.add(k), r.properties.get(k).currentProgram?.getUniforms(), thin?.read(k), await breathe();
    so((i + part.length) / list.length);
    if (some.length && performance.now() < end) end = Math.min(last, performance.now() + stuck);
    if (easy) await wait(some.length ? 60 : 0);
  }
  still.dispose();
  for (const k of mats) {
    for (const x of [...Object.values(k), ...Object.values(k.uniforms ?? {}).map((u) => u?.value)]) {
      if (gone()) return;
      if (x?.isTexture && !x.isRenderTargetTexture && !x.isVideoTexture && x.version > 0 && x.image && x.image.complete !== false) r.initTexture(x), await breathe();
    }
  }
  for (const till = performance.now() + 15000; thin && !gone() && performance.now() < till && thin.work(5); ) await (easy ? wait(40) : turn());
}

export function createDrawer(session, oops = () => {}) {
  const both = new THREE.ArrayCamera([]), M = new THREE.Matrix4(), T = {}, eyes = [], CLEAR = new THREE.Color();
  both.matrixWorldAutoUpdate = false;
  let E = null, gl = null, layer = null, rt = null, near = 0.1, far = 4000, plain = false, over = false, adds = [], last = null, soft = 0;
  const BACK = new THREE.Color(), made = new Map(); // engine → { ok: made ready, or on its way; own: so is what VR adds to it }
  const watched = new WeakSet();

  const SOFT = 0.75; // (how much a headset's own chip saves at the edges of your view)
  /** A surface of the headset's for this context, and from its next frame on that's what it shows. */
  function surface(g) {
    // (as most of the web asks for one, and what a browser takes by itself; plain: for one that showed nothing, half as big
    // and nothing smoothed, so that something is different the second time)
    const own = new globalThis.XRWebGLLayer(session, g, { antialias: !plain, alpha: true, depth: true, stencil: false, framebufferScaleFactor: plain ? 0.7 : 1 });
    if ("fixedFoveation" in own && !plain) own.fixedFoveation = soft = standalone() ? SOFT : 0;
    session.updateRenderState({ baseLayer: own, depthNear: near, depthFar: far });
    rt?.dispose();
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
    /** Where your head was in the last picture (null: none yet), to draw one by if the headset loses it for a moment. */
    get last() {
      return last;
    },
    /** What VR adds to every place: drawn there once its shaders are in too. */
    wears(list) {
      adds = list;
    },
    /** Whether an engine draws on the surface the headset has now (another 3D needs one of its own, from the next frame on). */
    shows: (next) => Boolean(layer) && next.renderer.getContext() === gl,
    /** Whether an engine is ready for the headset; asked the first time, it's being made so. fail(e): it can't be. */
    prepared(next, fail) {
      const had = made.get(next);
      if (had) return had.ok;
      const m = { ok: Boolean(next.madeReady), own: false, far: 0 }, gone = () => over || made.get(next) !== m; // (.madeReady: a room made ahead)
      made.set(next, m);
      if (m.ok) Promise.race([prepare(next, gone, { own: adds, only: true }), wait(3000)]).catch(() => {}).then(() => (m.own = true));
      else prepare(next, gone, { own: adds, so: (k) => (m.far = Math.max(m.far, k)) }).then(() => gone() || (m.ok = m.own = true), (e) => gone() || fail(e));
      return m.ok;
    },
    /** How far an engine is on its way to being ready: 0 … 1. */
    far: (next) => made.get(next)?.far ?? 0,
    /** Draw with this engine from now on. Its context has to be fit for the headset; its shaders needn't be ready (light()). */
    use(next) {
      if (next === E) return;
      const canvas = next.renderer.domElement, g = next.renderer.getContext();
      far = farOf(next);
      if (g !== gl || !layer) surface(g);
      else session.updateRenderState({ depthFar: far });
      E = next;
      if (watched.has(canvas)) return;
      watched.add(canvas);
      // (its graphics chip let go of it: what it had there is gone, so it's made ready again)
      canvas.addEventListener("webglcontextlost", () => {
        watched.delete(canvas);
        for (const k of made.keys()) if (k.renderer.domElement === canvas) made.delete(k), (k.madeReady = false);
        if (E?.renderer.domElement === canvas) E = layer = gl = last = null;
      }, { once: true });
    },
    /** The same place on a new surface, the plainest there is: the last one never showed a thing. */
    again() {
      if (!E) return;
      plain = true;
      surface(gl);
    },
    /** Whether the frame can be drawn: the layer the session shows is this one. */
    ready: () => Boolean(E && layer && session.renderState.baseLayer === layer && !gl.isContextLost?.()),
    /** One frame of plain color, both eyes: before a place's shaders are in, or your head has been found. */
    light(color = LIGHT) {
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
      const r = E.renderer, lean = leanOf(E), views = pose.views, scene = E.scene, src = E.camera, extra = made.get(E)?.own === false ? [] : adds, edge = sharp ? 0 : SOFT;
      if (standalone() && !plain && edge !== soft && "fixedFoveation" in layer) layer.fixedFoveation = soft = edge;
      while (eyes.length < views.length) eyes.push(Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false, viewport: new THREE.Vector4() }));
      both.cameras.length = 0;
      const scale = E.look?.scale ?? 1;
      // (a world's far plane moves out once its sky is up; the headset's follows, from the next frame, and the near one your head)
      const f = farOf(E), n = nearOf(E, close);
      if (f !== far || n !== near) session.updateRenderState({ depthNear: (near = n), depthFar: (far = f) });
      views.forEach((v, i) => {
        const c = eyes[i];
        v.requestViewportScale?.(Math.max(sharp ? 0.85 : 0.6, Math.min(1, scale)));
        const p = v.port ?? layer.getViewport(v);
        c.viewport.set(p.x, p.y, p.width, p.height);
        c.matrixWorld.multiplyMatrices(rig.matrixWorld, M.fromArray(v.transform.matrix));
        c.matrixWorldInverse.copy(c.matrixWorld).invert();
        c.projectionMatrix.fromArray(v.projectionMatrix), c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        c.position.setFromMatrixPosition(c.matrixWorld);
        (c.near = near), (c.far = far), (c.layers.mask = src.layers.mask);
        both.cameras.push(c);
      });
      // what's drawn at all: one view round both eyes, a little wider and from a little further back
      const a = around(views.map((v) => v.projectionMatrix), T), k = near * 1.12;
      both.matrixWorld.multiplyMatrices(rig.matrixWorld, M.fromArray(pose.transform.matrix)), both.matrixWorldInverse.copy(both.matrixWorld).invert();
      both.projectionMatrix.makePerspective(-a.l * k, a.r * k, a.t * k, -a.b * k, near, far), both.projectionMatrixInverse.copy(both.projectionMatrix).invert();
      both.position.setFromMatrixPosition(both.matrixWorld);
      (both.near = near), (both.far = far), (both.layers.mask = src.layers.mask);
      // onto the headset's surface
      const back = scene.background;
      if (back?.isColor && E.grade) scene.background = curved(back, toneOf(E), BACK); // (a waiting room has no grade: its color is as it is)
      for (const o of extra) scene.add(o);
      try {
        rt.viewport.set(0, 0, layer.framebufferWidth, layer.framebufferHeight);
        r.setRenderTargetFramebuffer(rt, layer.framebuffer);
        lean.draw(both, () => (r.info.reset(), dressed(E, rt, () => (r.render(scene, both), solid(gl)))), oops);
      } finally {
        for (const o of extra) scene.remove(o);
        scene.background = back;
      }
      // (its own things are only good inside this frame)
      last = { transform: { matrix: pose.transform.matrix.slice() }, views: views.map((v, i) => ({ projectionMatrix: v.projectionMatrix.slice(), transform: { matrix: v.transform.matrix.slice() }, port: { x: eyes[i].viewport.x, y: eyes[i].viewport.y, width: eyes[i].viewport.z, height: eyes[i].viewport.w } })) };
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
      rt?.dispose();
      rt = E = layer = last = null;
    },
  };
}
