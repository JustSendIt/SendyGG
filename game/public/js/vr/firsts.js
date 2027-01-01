// Everything's first use, before you're let in. A graphics chip makes the last of a shader only once something is drawn
// with it: for how that's mixed with what's behind it, how its points are kept and what it's drawn onto. A shape goes over
// to it then, too. All of a place in its first picture, and on somebody's first visit that one stands still for 0.7 to
// 2.4 s, just as the film round you gives way to the game. So while you're still waiting each kind of thing is drawn once,
// by itself, onto a few dots of the headset's own kind that nobody sees. (Of all that's the same to the chip, one.)
//
//   const F = firstUses(engine, target, draws, …)       draws(fn): the way the headset's picture is drawn (draw.js dressed);
//                                                       ours(p): whether a shader is one of those
//   F.lit()                                             the lights may be others by now
//   F.draw(o)                                           one thing, and its shadow → false: not all of its shaders were there yet
//   F.done()                                            whether the chip has done all of it (nobody's kept waiting: ask again)
//   F.stop()
import * as THREE from "three";
import { kindOf, patienceOf } from "../engine/patient.js";
import { SMOOTH, layOn, pairOf } from "./pair.js";

const DOTS = 4, none = { value() {} };
/** A thing by itself: nothing of what hangs on it, wherever it stands, and none of what it does as it's drawn. */
function alone(o) {
  const own = { children: { value: [] }, visible: { value: true }, frustumCulled: { value: false }, modelViewMatrix: { value: new THREE.Matrix4() }, normalMatrix: { value: new THREE.Matrix3() } };
  if (!o.isBatchedMesh && !o.isLight) (own.onBeforeRender = none), (own.onAfterRender = none);
  if (o.isInstancedMesh) own.count = { value: Math.max(1, o.count) };
  // (a batch lists what's in view of it with every draw, and here that may be nothing: all of it. A bunch has one of its own on its list)
  if (o.isBatchedMesh && !o.bunch) for (const [k, value] of [["perObjectFrustumCulled", false], ["sortObjects", false], ["_visibilityChanged", true], ["_multiDrawCount", 0]]) own[k] = { value, writable: true };
  return Object.create(o, own);
}
const kept = (a) => `${a.itemSize}${(a.data ?? a).array?.constructor.name.slice(0, -5)}${a.normalized ? "n" : ""}${a.data ? `/${a.data.stride}/${a.offset}` : ""}${a.isInstancedBufferAttribute || a.data?.isInstancedInterleavedBuffer ? "i" : ""}`;
/** A material's shaders, of those that are ours: one for each side of what's see-through from both, one for each kind of thing that wears it. */
const shadersOf = (r, m, ours) => [...(r.properties.get(m).programs?.values() ?? [])].filter(ours).map((p) => p.id).sort().join("+") || m.uuid;
/** What a chip tells things apart by → [the thing: its shader, what for, how it's mixed with what's behind, how its points are kept; and its shadow] */
export function sortsOf(r, o, ours = () => true) {
  const { attributes: at, index } = o.geometry, all = [o.material].flat().filter(Boolean);
  const points = [o.type, ...Object.keys(at).sort().map((k) => k + kept(at[k])), index ? index.array.BYTES_PER_ELEMENT : 0].join();
  return [
    all.map((m) => [
      shadersOf(r, m, ours), kindOf(o, o.geometry, m), m.wireframe, m.transparent, m.blending, m.premultipliedAlpha, m.colorWrite, m.alphaToCoverage, m.side, m.forceSinglePass,
      m.blending === THREE.CustomBlending && [m.blendEquation, m.blendSrc, m.blendDst, m.blendEquationAlpha, m.blendSrcAlpha, m.blendDstAlpha],
    ]).concat(points).join("|"),
    o.castShadow && `shadow ${all.map((m) => [kindOf(o, o.geometry, m), m.wireframe, m.side, m.shadowSide, m.alphaTest > 0 && [Boolean(m.map), Boolean(m.alphaMap)], Boolean(m.displacementMap), (o.customDepthMaterial ?? o.customDistanceMaterial)?.id]).concat(points).join("|")}`,
  ];
}
/** A few dots of the kind the headset's picture is made of. smooth: its edges are smoothed. */
function surface(r, two, smooth) {
  const gl = r.getContext(), framebuffer = gl.createFramebuffer(), pair = two && pairOf(gl), parts = [];
  r.resetState(); // (three.js knows nothing of this)
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  if (pair) {
    for (const format of [gl.RGBA8, gl.DEPTH_COMPONENT24]) {
      const t = gl.createTexture();
      parts.push(t), gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, DOTS, DOTS, 2);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null), layOn(gl, pair.ext, ...parts);
  } else {
    for (const [at, format] of [[gl.COLOR_ATTACHMENT0, gl.RGBA8], [gl.DEPTH_STENCIL_ATTACHMENT, gl.DEPTH24_STENCIL8]]) {
      const b = gl.createRenderbuffer();
      parts.push(b), gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      smooth ? gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SMOOTH, format, DOTS, DOTS) : gl.renderbufferStorage(gl.RENDERBUFFER, format, DOTS, DOTS);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  }
  r.resetState();
  return { framebuffer, drop: () => (gl.deleteFramebuffer(framebuffer), parts.forEach((x) => (pair ? gl.deleteTexture(x) : gl.deleteRenderbuffer(x)))) };
}

/** For whoever does without. */
export const NO_FIRSTS = { lit() {}, draw: () => true, done: () => true, stop() {} };
export function firstUses(E, target, draws, { two = false, smooth = true, ours } = {}) {
  const r = E.renderer, gl = r.getContext(), { scene } = E, cam = new THREE.PerspectiveCamera(90, 1, 0.1, 100), on = surface(r, two, smooth);
  cam.layers.enableAll();
  if (two) Object.assign(cam.projectionMatrix, { 0: new THREE.Matrix4(), 1: new THREE.Matrix4() }); // (each eye's: pair.js)
  target.viewport.set(0, 0, DOTS, DOTS);
  r.setRenderTargetFramebuffer(target, on.framebuffer);
  const had = new Set();
  let lights = null, asked = null;
  const lit = () => {
    const list = [];
    return scene.traverseVisible((o) => o.isLight && list.push(alone(o))), list;
  };
  return {
    lit: () => void (lights = null),
    draw(o) {
      const { children, matrixWorldAutoUpdate, background } = scene, { shadowMap } = r, { autoUpdate, needsUpdate } = shadowMap;
      const [sort, shade] = sortsOf(r, o, ours), dark = autoUpdate && shade && !had.has(shade); // (asleep, nothing throws one: meta/engine.js)
      if (had.has(sort) && !dark) return true;
      lights ??= lit();
      // (what's lit asks for the lights' shadows: a chip draws nothing at all of it where there are none yet)
      const suns = lights.filter((l) => l.castShadow && l.shadow), lay = dark || suns.some((l) => !l.shadow.map), at = suns.map((l) => l.shadow.matrix.clone()), P = patienceOf(r);
      let whole = true;
      Object.assign(scene, { children: [...lights, alone(o)], matrixWorldAutoUpdate: false, background: null }), Object.assign(shadowMap, { autoUpdate: false, needsUpdate: lay });
      if (lay) for (const l of suns) l.shadow.needsUpdate = true;
      try {
        // (patiently: what has no shader yet, a shadow's say, is asked for and left out)
        P.picture(() => (draws(() => r.render(scene, cam)), (whole = !P.left && !P.dark)), { ms: 1e9, aside: true });
      } finally {
        Object.assign(scene, { children, matrixWorldAutoUpdate, background }), Object.assign(shadowMap, { autoUpdate, needsUpdate });
        // (and the place's own next picture makes them anew)
        if (lay) suns.forEach((l, i) => ((l.shadow.needsUpdate = true), l.shadow.matrix.copy(at[i])));
      }
      if (whole) had.add(sort).add(shade);
      gl.deleteSync(asked), (asked = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)), gl.flush();
      return whole;
    },
    done() {
      if (asked && gl.getSyncParameter(asked, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost()) return false;
      return gl.deleteSync(asked), (asked = null), true;
    },
    stop: () => (gl.deleteSync(asked), on.drop()),
  };
}
