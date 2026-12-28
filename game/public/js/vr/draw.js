// The picture in the headset: a game's own scene drawn for both eyes in one go, straight onto the headset's own surface.
// No composer: on a headset's chip the glow and the grade's extra passes would cost more than the whole scene, so the
// grade (exposure, the tone curve, the color) goes into every shader instead, as its last lines. Not three.js's own XR
// manager either: this can take a running session from one game's renderer to another (the launch pad, then the world).
import * as THREE from "three";
import { FILM } from "../engine/film.js";
import { SEE, standalone } from "./see.js";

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

// A shader written for the composer ends in plain light; drawn straight to the headset it needs the last lines every
// built-in material has. Added as it compiles, and only for what's compiled while the headset's picture is drawn.
export function finished(src) {
  if (/<colorspace_fragment>|linearToOutputTexel|sRGBTransferOETF/.test(src)) return src;
  const at = src.search(/void\s+main\s*\(/);
  if (at < 0) return src;
  let i = src.indexOf("{", at), d = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") d++;
    else if (src[i] === "}" && !--d) break;
  }
  const tone = /<tonemapping_fragment>/.test(src) ? "" : "\n#include <tonemapping_fragment>";
  return `${src.slice(0, i)}${tone}\n#include <colorspace_fragment>\n${src.slice(i)}`;
}
// (on ShaderMaterial only while the headset's picture is drawn: three.js names a shader by this function's text, and with it
// there for good every shader the page has already would be made again)
const finishing = function (p) {
  if (!this.isRawShaderMaterial) p.fragmentShader = finished(p.fragmentShader);
};

/** Half the view across, left, up and down of every eye, as tangents: the one frustum that holds them all. */
export function around(list, out = { l: 0, r: 0, t: 0, b: 0 }) {
  out.l = out.r = out.t = out.b = 0;
  for (const m of list) (out.r = Math.max(out.r, (1 + m[8]) / m[0])), (out.l = Math.max(out.l, (1 - m[8]) / m[0])), (out.t = Math.max(out.t, (1 + m[9]) / m[5])), (out.b = Math.max(out.b, (1 - m[9]) / m[5]));
  return out;
}

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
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
      if (!lost()) return;
    } catch (e) {
      if (turn > 1) throw e;
      if (!lost()) await wait(400);
    }
    if (turn > 1) throw new Error("the picture's context keeps getting lost");
  }
}

export function createDrawer(session) {
  const both = new THREE.ArrayCamera([]), M = new THREE.Matrix4(), T = {}, eyes = [];
  both.matrixWorldAutoUpdate = false;
  let E = null, gl = null, layer = null, rt = null, near = 0.1, far = 4000;

  /** The part of an engine's far plane a headset draws: its depth has fewer steps than a composer's. */
  const farOf = (e) => Math.max(1000, Math.min(9000, e.camera.far));
  /** What fn draws or compiles is the headset's own: its target, and the game's grade in every shader. Then all as it was. */
  function dressed(e, target, fn) {
    const r = e.renderer, was = { rt: r.getRenderTarget(), tone: r.toneMapping, light: r.toneMappingExposure, auto: r.autoClear };
    THREE.ShaderChunk.tonemapping_pars_fragment = HEAD + TONE;
    (r.toneMapping = THREE.CustomToneMapping), (r.toneMappingExposure = toneOf(e)), (r.autoClear = true);
    THREE.ShaderMaterial.prototype.onBeforeCompile = finishing;
    try {
      r.setRenderTarget(target);
      return fn(r);
    } finally {
      THREE.ShaderMaterial.prototype.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
      THREE.ShaderChunk.tonemapping_pars_fragment = PARS;
      (r.toneMapping = was.tone), (r.toneMappingExposure = was.light), (r.autoClear = was.auto);
      r.setRenderTarget(was.rt);
    }
  }
  const targetOf = (w, h) => Object.assign(new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true }), { isXRRenderTarget: true });

  /**
   * An engine made ready for the headset, a few ms at a time, so what the headset shows meanwhile never stands still: its
   * context on the headset's graphics chip, every shader built the headset's way, every picture on the chip.
   */
  async function prepare(next, m) {
    const r = next.renderer, g = r.getContext();
    await fit(r.domElement, g);
    const gone = () => session.ended_ || made.get(next) !== m;
    if (gone()) return;
    // (a land's own files are part of it: waited for as the page's loading screen does, main.js)
    if (SEE.world?.api.engine === next) await Promise.race([SEE.world.api.landReady, wait(15000)]);
    if (gone()) return;
    const seen = new Set(), mats = new Set(), still = targetOf(4, 4), end = performance.now() + 20000;
    let t = performance.now();
    const breathe = async () => {
      if (performance.now() - t < 6) return;
      await wait(0);
      t = performance.now();
    };
    // (fewer at once while nothing's been drawn yet: the very first picture, the waiting room's, waits behind one lot)
    // (and looked at again until nothing new has joined meanwhile)
    for (let list; !gone() && performance.now() < end && (list = pieces(next.scene, seen)).length; ) for (let i = 0, lot; i < list.length && !gone(); i += lot) {
      const part = list.slice(i, i + (lot = E ? 24 : 6));
      // (the scene's own lights count once: the part brings none)
      const some = [...dressed(next, still, () => r.compile({ traverse: (fn) => part.forEach(fn), traverseVisible() {} }, next.camera, next.scene))].filter((k) => !mats.has(k));
      // (a few at a time, each lot in before the next is asked for: a headset's chip makes them one by one, and the place
      // you stand in meanwhile, the page before you, even the headset's own picture would wait behind all of them)
      while (!gone() && performance.now() < end && some.some((k) => r.properties.get(k).currentProgram?.isReady() === false)) await wait(4);
      for (const k of some) mats.add(k), r.properties.get(k).currentProgram?.getUniforms(), await breathe();
    }
    still.dispose();
    for (const k of mats) {
      for (const x of [...Object.values(k), ...Object.values(k.uniforms ?? {}).map((u) => u?.value)]) {
        if (gone()) return;
        if (x?.isTexture && !x.isRenderTargetTexture && !x.isVideoTexture && x.version > 0 && x.image && x.image.complete !== false) r.initTexture(x), await breathe();
      }
    }
  }
  const made = new Map(); // engine → { ok }: made ready, or on its way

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
    /** Whether an engine is ready for the headset; asked the first time, it's being made so. done(): it is now; fail(e): it can't be. */
    prepared(next, done, fail) {
      const had = made.get(next);
      if (had) return had.ok;
      const m = { ok: false };
      made.set(next, m);
      prepare(next, m).then(() => made.get(next) === m && !session.ended_ && ((m.ok = true), done()), (e) => made.get(next) === m && !session.ended_ && fail(e));
      return false;
    },
    /** Draw with this engine from now on (one that's prepared). */
    use(next) {
      if (next === E) return;
      const g = next.renderer.getContext(), own = new globalThis.XRWebGLLayer(session, g, { antialias: true, alpha: false, depth: true, stencil: false, framebufferScaleFactor: 1 });
      if ("fixedFoveation" in own) own.fixedFoveation = standalone() ? 0.75 : 0;
      far = farOf(next);
      session.updateRenderState({ baseLayer: own, depthNear: near, depthFar: far });
      rt?.dispose();
      rt = targetOf(own.framebufferWidth, own.framebufferHeight);
      (E = next), (gl = g), (layer = own);
      // (its graphics chip let go of it: what it had there is gone, so it's made ready again)
      next.renderer.domElement.addEventListener("webglcontextlost", () => (made.delete(next), E === next && (E = null)), { once: true });
    },
    /** Whether the frame can be drawn: the layer the session shows is this one. */
    ready: () => Boolean(E && layer && session.renderState.baseLayer === layer && !gl.isContextLost?.()),
    /** One frame: the scene from your head. pose: the viewer's; rig: the room's place in the world; extra: what VR adds. */
    draw(pose, rig, extra) {
      const r = E.renderer, views = pose.views, scene = E.scene, src = E.camera;
      while (eyes.length < views.length) eyes.push(Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false, viewport: new THREE.Vector4() }));
      both.cameras.length = 0;
      const scale = E.look?.scale ?? 1;
      // (a world's far plane moves out once its sky is up; the headset's follows, from the next frame)
      if (farOf(E) !== far) (far = farOf(E)), session.updateRenderState({ depthFar: far });
      views.forEach((v, i) => {
        const c = eyes[i];
        v.requestViewportScale?.(Math.max(0.6, Math.min(1, scale)));
        const p = layer.getViewport(v);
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
      for (const o of extra) scene.add(o);
      try {
        rt.viewport.set(0, 0, layer.framebufferWidth, layer.framebufferHeight);
        r.setRenderTargetFramebuffer(rt, layer.framebuffer);
        r.info.reset();
        dressed(E, rt, () => r.render(scene, both));
      } finally {
        for (const o of extra) scene.remove(o);
      }
    },
    stop() {
      session.ended_ = true;
      made.clear();
      rt?.dispose();
      rt = E = layer = null;
    },
  };
}
