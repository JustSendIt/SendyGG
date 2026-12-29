// Both eyes from one send. A headset shows two pictures, and sending every thing twice, once for each, is half of what its
// browser has to do for them. Its chip can draw both at once (a Quest's OCULUS_multiview, WebGL's OVR_multiview2 with
// smoothed edges): the surface is two sheets, one behind the other, and a shader places its points once for each. All that
// differs between your eyes is the very last step, projectionMatrix: everything else is as seen from between them.
//
//   await tryPair(renderer)             what this chip has for it, tried out for real the first time; null: it hasn't
//   pairOf(gl)                          the same, as far as it's known by now
//   paired(text)                        a vertex shader's text, for both eyes
//   createSheets(session, gl, pair, k)  the headset's surface of two sheets
import * as THREE from "three";
import { bothEyes } from "./prefs.js";

/**
 * What's drawn on two sheets is named apart from what's drawn on the page or for one eye: three.js names a shader by the
 * color its target takes, too, and these are the same colors by another name.
 */
export const TWO_SHEETS = "srgb-both-eyes";
THREE.ColorManagement.define({ [TWO_SHEETS]: THREE.ColorManagement.spaces[THREE.SRGBColorSpace] });

const HAS = new WeakMap(), SMOOTH = 4; // (each dot's edge taken from so many places, as the headset's own plain surface does)
export const pairOf = (gl) => HAS.get(gl)?.pair ?? null;

/** A vertex shader for both eyes: where its points go is worked out for each of the two. */
export function paired(text) {
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length && /^\s*(#\s*(version|extension)\b.*)?$/.test(lines[i])) i++;
  const head = lines.slice(0, i).filter((l) => l.trim()), DECLARED = /uniform\s+((?:low|medium|high)p\s+)?mat4\s+projectionMatrix\s*;/g;
  const body = lines.slice(i).join("\n").replace(DECLARED, "\u0001$1").replace(/\bprojectionMatrix\b/g, "projectionMatrix[gl_ViewID_OVR]").replace(/\u0001((?:low|medium|high)p[ \t]+)?/g, "uniform $1mat4 projectionMatrix[2];");
  // (three.js knows a view with depth by a number that's exactly -1, and a step to the side before it may leave it a hair off)
  const own = body.replace("m[ 2 ][ 3 ] == - 1.0", "m[ 2 ][ 3 ] < - 0.5");
  // (a sky is a small box round the eye that looks: round the middle of two it would stand a step before you. So it's as big as a sky)
  const sky = /\bmvPosition\b|<project_vertex>/.test(own) ? own.replace(/gl_Position\.z\s*=\s*gl_Position\.w\s*;/, "gl_Position = projectionMatrix[gl_ViewID_OVR] * vec4( mvPosition.xyz * 4096.0, 1.0 ); $&") : own;
  return [...head, "#extension GL_OVR_multiview2 : require", "layout(num_views = 2) in;", sky].join("\n");
}

/** Color and depth of both sheets laid on the surface that's bound. */
function lay(gl, ext, color, depth) {
  ext.framebufferTextureMultisampleMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, color, 0, SMOOTH, 0, 2);
  ext.framebufferTextureMultisampleMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, depth, 0, SMOOTH, 0, 2);
}

const TRY = [
  paired(`#version 300 es
uniform mat4 projectionMatrix;
void main() { gl_Position = projectionMatrix * vec4( float( gl_VertexID & 1 ) * 4.0 - 1.0, float( gl_VertexID >> 1 ) * 4.0 - 1.0, 0.0, 1.0 ); }`),
  `#version 300 es
precision mediump float;
out vec4 color;
void main() { color = vec4( 0.0, 1.0, 0.0, 1.0 ); }`,
];
/**
 * Two small sheets are drawn on for real and looked at: the left one all green, the right one only in its right half. A chip
 * may say it can and not do it, and then nobody would see a thing. Nothing here waits for the chip in the middle of a picture.
 */
export function tryPair(r) {
  const gl = r.getContext(), had = HAS.get(gl);
  if (had) return had.now;
  const it = { pair: null, now: null };
  HAS.set(gl, it);
  r.domElement?.addEventListener?.("webglcontextlost", () => HAS.delete(gl), { once: true }); // (what's made here goes with it)
  return (it.now = trial(r, gl).catch(() => null).then((pair) => (it.pair = pair)));
}
const soon = () => new Promise((ok) => setTimeout(ok, 8));
async function trial(r, gl) {
  const ext = "createProjectionLayer" in (globalThis.XRWebGLBinding?.prototype ?? {}) ? gl.getExtension("OCULUS_multiview") : null;
  if (!ext?.framebufferTextureMultisampleMultiviewOVR || gl.getParameter(ext.MAX_VIEWS_OVR) < 2 || gl.getParameter(gl.MAX_SAMPLES) < SMOOTH) return null;
  const p = gl.createProgram(), parts = TRY.map((text, i) => {
    const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    gl.shaderSource(s, text), gl.compileShader(s), gl.attachShader(p, s);
    return s;
  });
  gl.linkProgram(p);
  const later = gl.getExtension("KHR_parallel_shader_compile"), till = performance.now() + 8000;
  while (later && !gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR) && performance.now() < till) await soon();
  const made = [], onto = gl.createFramebuffer(), look = gl.createFramebuffer(), px = [0, 1].map(() => new Uint8Array(8 * 4));
  const sheets = (format) => {
    const t = gl.createTexture();
    made.push(t), gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, 8, 8, 2);
    return t;
  };
  try {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    while (gl.getError()); // (what others left there isn't ours)
    r.resetState(); // (three.js knows nothing of what follows: before it and after it all is as it starts out)
    const color = sheets(gl.RGBA8), depth = sheets(gl.DEPTH_COMPONENT24);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
    lay(gl, ext, color, depth);
    const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (whole) {
      const I = new THREE.Matrix4().elements;
      gl.viewport(0, 0, 8, 8), gl.clearColor(0, 0, 0, 1), gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p), gl.uniformMatrix4fv(gl.getUniformLocation(p, "projectionMatrix"), false, [...I, ...new THREE.Matrix4().makeTranslation(1, 0, 0).elements]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const done = whole && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    r.resetState();
    if (!whole) return null;
    while (gl.getSyncParameter(done, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < till) await soon();
    gl.deleteSync(done);
    if (gl.isContextLost()) return null;
    r.resetState();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, look);
    px.forEach((to, i) => (gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, color, 0, i), gl.readPixels(0, 4, 8, 1, gl.RGBA, gl.UNSIGNED_BYTE, to)));
    r.resetState();
    const green = (i, x) => px[i][x * 4 + 1] > 200 && px[i][x * 4] < 60, right = green(0, 1) && green(0, 6) && !green(1, 1) && green(1, 6);
    return right && !gl.getError() ? { ext } : null;
  } finally {
    made.forEach((t) => gl.deleteTexture(t)), parts.forEach((s) => gl.deleteShader(s));
    gl.deleteFramebuffer(onto), gl.deleteFramebuffer(look), gl.deleteProgram(p);
  }
}

/** The headset's surface of two sheets, for this context. size: how big, of what the headset would have. */
export function createSheets(session, gl, { ext }, size = 1) {
  const xr = new globalThis.XRWebGLBinding(session, gl);
  const layer = xr.createProjectionLayer({ textureType: "texture-array", colorFormat: gl.RGBA8, depthFormat: gl.DEPTH_COMPONENT24, scaleFactor: size, clearOnAccess: false });
  const framebuffer = gl.createFramebuffer(), at = { port: null, color: null, depth: null, order: [0, 1] };
  let own = null; // depth of ours, where the headset has none for us
  return {
    layer,
    framebuffer,
    size,
    framebufferWidth: layer.textureWidth,
    framebufferHeight: layer.textureHeight,
    /** This picture's two sheets, which are others every time: .port where on them it's drawn, .order which sheet is each view's. */
    open(views) {
      const [a, b] = views.map((v) => xr.getViewSubImage(layer, v));
      if (views.length !== 2 || a.colorTexture !== b.colorTexture || a.imageIndex + b.imageIndex !== 1) throw new Error("the headset gave no pair of sheets");
      (at.port = a.viewport), (at.color = a.colorTexture), (at.depth = a.depthStencilTexture), (at.order[0] = a.imageIndex), (at.order[1] = b.imageIndex);
      return at;
    },
    /** Laid on the surface, which three.js has bound by now. */
    lay(state) {
      if (!at.depth && !own) {
        own = gl.createTexture();
        state.bindTexture(gl.TEXTURE_2D_ARRAY, own), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, layer.textureWidth, layer.textureHeight, 2);
      }
      lay(gl, ext, at.color, at.depth ?? own);
    },
    /** Drawn: how deep things are needn't leave the chip, unless the headset uses it. */
    done() {
      if (layer.ignoreDepthValues !== false) gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    },
    /**
     * After a picture, once: whether both your eyes have one ("" is all well, and also where a headset lets nobody look). It
     * takes the chip a moment.
     */
    seen() {
      const look = gl.createFramebuffer(), was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), px = new Uint8Array(16 * 16 * 4), most = [0, 0], { x, y, width: w, height: h } = at.port;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, look);
      for (const i of [0, 1]) {
        gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, at.color, 0, i);
        for (const [a, b] of [[0.5, 0.5], [0.3, 0.65], [0.7, 0.35], [0.5, 0.2]]) {
          gl.readPixels(Math.round(x + w * a) - 8, Math.round(y + h * b) - 8, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, px);
          for (let k = 0; k < px.length; k++) if (k % 4 < 3 && px[k] > most[i]) most[i] = px[k];
        }
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was), gl.deleteFramebuffer(look);
      let barred = false;
      while (gl.getError()) barred = true;
      return !barred && Math.max(...most) > 40 && Math.min(...most) < 4 ? "only one eye has a picture" : "";
    },
    /** The headset has let go of it. */
    drop() {
      gl.deleteFramebuffer(framebuffer), own && gl.deleteTexture(own);
      layer.destroy?.();
    },
  };
}

// What a headset shows can't be seen from here. So this is on trial in each: somebody who's out of VR again within half a
// minute of it, twice running, may have seen nothing at all, and that headset draws one eye after the other for a week.
// (Who goes on from page to page in it has seen the way.)
const KEY = "send.vr.both", LONG = 30000, WEEK = 7 * 864e5;
const kept = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
};
const keep = (o) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {}
};
export const onTrial = {
  may: () => bothEyes() && (!(kept().short >= 2) || Date.now() - kept().at > WEEK),
  /** It's on: → each picture says so, and once it's been a while it has proven itself. */
  start(carried = false, now = performance.now()) {
    keep({ short: (carried ? 0 : (kept().short ?? 0)) + 1, at: Date.now() });
    let over = false;
    return (t = performance.now()) => over || t - now < LONG || ((over = true), keep({ short: 0 }));
  },
};
