// The picture in the headset: a game's own scene drawn for both eyes in one go, straight onto the headset's own surface.
// No composer: on a headset's chip the glow and the grade's extra passes would cost more than the whole scene, so the
// grade (exposure, the tone curve, the color) goes into every shader instead, as its last lines. Not three.js's own XR
// manager either: this can take a running session from one game's renderer to another (the launch pad, then the world).
import * as THREE from "three";

const PARS = THREE.ShaderChunk.tonemapping_pars_fragment, STUB = "vec3 CustomToneMapping( vec3 color ) { return color; }";
/** The world's own look (meta/engine.js's grade), a tone curve in GLSL; a cinematic game brings its own (E.tone). */
const TONE = "vec3 CustomToneMapping( vec3 color ) { vec3 c = NeutralToneMapping( color ); float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); return clamp( l + SAT * ( c - l ), 0.0, 1.0 ); }";
export const tonePars = (E) => PARS.replace(STUB, (E.tone ?? TONE).replaceAll("SAT", (E.grade?.uniforms.uSat?.value ?? 1).toFixed(3)));

// A shader written for the composer ends in plain light; drawn straight to the headset it needs the last lines every
// built-in material has. Added as it compiles, and only for what's compiled while the headset's picture is drawn.
let drawing = false;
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
let patched = false;
function patch() {
  if (patched) return;
  patched = true;
  THREE.ShaderMaterial.prototype.onBeforeCompile = function (p) {
    if (drawing && !this.isRawShaderMaterial) p.fragmentShader = finished(p.fragmentShader);
  };
}

/** Half the view across, left, up and down of every eye, as tangents: the one frustum that holds them all. */
export function around(list, out = { l: 0, r: 0, t: 0, b: 0 }) {
  out.l = out.r = out.t = out.b = 0;
  for (const m of list) (out.r = Math.max(out.r, (1 + m[8]) / m[0])), (out.l = Math.max(out.l, (1 - m[8]) / m[0])), (out.t = Math.max(out.t, (1 + m[9]) / m[5])), (out.b = Math.max(out.b, (1 - m[9]) / m[5]));
  return out;
}

const standalone = () => /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);

export function createDrawer(session) {
  patch();
  const both = new THREE.ArrayCamera([]), M = new THREE.Matrix4(), T = {}, eyes = [];
  both.matrixWorldAutoUpdate = false;
  let E = null, gl = null, layer = null, rt = null, busy = null, tone = null, near = 0.1, far = 4000;

  /** This engine's renderer has the headset now. */
  async function dress(next) {
    const g = next.renderer.getContext();
    await g.makeXRCompatible?.();
    if (session.ended_ || busy !== next) return false;
    const own = new globalThis.XRWebGLLayer(session, g, { antialias: true, alpha: false, depth: true, stencil: false, framebufferScaleFactor: 1 });
    if ("fixedFoveation" in own) own.fixedFoveation = standalone() ? 0.75 : 0;
    far = Math.max(1000, Math.min(9000, next.camera.far));
    session.updateRenderState({ baseLayer: own, depthNear: near, depthFar: far });
    rt?.dispose();
    rt = new THREE.WebGLRenderTarget(own.framebufferWidth, own.framebufferHeight, { colorSpace: THREE.SRGBColorSpace, depthBuffer: true });
    rt.isXRRenderTarget = true;
    (E = next), (gl = g), (layer = own), (tone = tonePars(next));
    return true;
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
    /** Draw with this engine from now on (it takes a frame or two); fail(e): it couldn't. */
    use(next, fail) {
      if (next === E || next === busy) return;
      busy = next;
      dress(next).catch(fail).finally(() => busy === next && (busy = null));
    },
    /** Whether the frame can be drawn: the layer the session shows is this one. */
    ready: () => Boolean(E && layer && session.renderState.baseLayer === layer),
    /** One frame: the scene from your head. pose: the viewer's; rig: the room's place in the world; extra: what VR adds. */
    draw(pose, rig, extra) {
      const r = E.renderer, views = pose.views, scene = E.scene, src = E.camera;
      while (eyes.length < views.length) eyes.push(Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false, matrixWorldAutoUpdate: false, viewport: new THREE.Vector4() }));
      both.cameras.length = 0;
      const scale = E.look?.scale ?? 1;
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
      // onto the headset's surface, with the game's own grade in every shader; then all as it was
      const was = { rt: r.getRenderTarget(), tone: r.toneMapping, light: r.toneMappingExposure, auto: r.autoClear };
      THREE.ShaderChunk.tonemapping_pars_fragment = tone;
      (r.toneMapping = THREE.CustomToneMapping), (r.toneMappingExposure = E.grade?.uniforms.toneMappingExposure.value ?? 1), (r.autoClear = true);
      for (const o of extra) scene.add(o);
      drawing = true;
      try {
        rt.viewport.set(0, 0, layer.framebufferWidth, layer.framebufferHeight);
        r.setRenderTargetFramebuffer(rt, layer.framebuffer);
        r.setRenderTarget(rt);
        r.info.reset();
        r.render(scene, both);
      } finally {
        drawing = false;
        for (const o of extra) scene.remove(o);
        THREE.ShaderChunk.tonemapping_pars_fragment = PARS;
        (r.toneMapping = was.tone), (r.toneMappingExposure = was.light), (r.autoClear = was.auto);
        r.setRenderTarget(was.rt);
      }
    },
    stop() {
      session.ended_ = true;
      busy = null;
      rt?.dispose();
      rt = E = layer = null;
    },
  };
}
