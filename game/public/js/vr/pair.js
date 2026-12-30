// Both eyes from one send. A headset shows two pictures, and sending every thing twice, once for each, is half of what its
// browser has to do for them. Its chip can draw both at once (a Quest's OCULUS_multiview, WebGL's OVR_multiview2 with
// smoothed edges): they're two sheets, one behind the other, and a shader places its points once for each. All that
// differs between your eyes is the very last step, projectionMatrix: everything else is as seen from between them.
// The sheets are ours, and each picture is laid from them on the plain surface every headset's browser has: that takes the
// chip a millisecond. (A headset can give two sheets of its own, too, "layers": with those a Quest 3 wouldn't start VR
// again till its browser was closed: prefs.js.)
//
//   await tryPair(renderer)             what this chip has for it, tried out for real the first time; null: it hasn't
//   pairOf(gl)                          the same, as far as it's known by now
//   paired(text)                        a vertex shader's text, for both eyes
//   keptSheets(session, gl, pair, k)    two sheets of ours, and the headset's plain surface they're laid on
//   createSheets(session, gl, pair, k)  the headset's own surface of two sheets
import * as THREE from "three";
import { bothEyes } from "./prefs.js";

/**
 * What's drawn on two sheets is named apart from what's drawn on the page or for one eye: three.js names a shader by the
 * color its target takes, too, and these are the same colors by another name.
 */
export const TWO_SHEETS = "srgb-both-eyes";
THREE.ColorManagement.define({ [TWO_SHEETS]: THREE.ColorManagement.spaces[THREE.SRGBColorSpace] });

const HAS = new WeakMap();
export const SMOOTH = 4; // (each dot's edge taken from so many places, as the headset's own plain surface does)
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
export function layOn(gl, ext, color, depth) {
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
// From a sheet to its place on the surface, dot by dot. at: where that begins, and which sheet; dots: a dot of the surface on it.
const LAY = [
  `#version 300 es
void main() { gl_Position = vec4( float( gl_VertexID & 1 ) * 4.0 - 1.0, float( gl_VertexID >> 1 ) * 4.0 - 1.0, 0.0, 1.0 ); }`,
  `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray sheets;
uniform vec3 at;
uniform vec2 dots;
out vec4 color;
void main() { color = vec4( texture( sheets, vec3( ( gl_FragCoord.xy - at.xy ) * dots, at.z ) ).rgb, 1.0 ); }`,
];
/** Both sheets laid out on the surface `onto`. to: where each eye's picture goes; port: where on its sheet it is; w, h: a sheet's size. */
function layOut(gl, { program, vao, at, dots }, onto, color, to, port, w, h, order = [0, 1]) {
  for (const k of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE]) gl.disable(k);
  gl.colorMask(true, true, true, true);
  gl.bindFramebuffer(gl.FRAMEBUFFER, onto), gl.useProgram(program), gl.bindVertexArray(vao);
  gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D_ARRAY, color);
  to.forEach((p, i) => {
    gl.viewport(p.x, p.y, p.width, p.height);
    gl.uniform3f(at, p.x, p.y, order[i]), gl.uniform2f(dots, port.width / p.width / w, port.height / p.height / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, null), gl.bindVertexArray(null);
}
/** How a sheet is read: just as it is, or in between its dots. */
function plainly(gl) {
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
}

/**
 * Two small sheets are drawn on for real, laid out side by side and looked at: the left one all green, the right one only in
 * its right half. A chip may say it can and not do it, and then nobody would see a thing. Nothing here waits for the chip in
 * the middle of a picture.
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
  // (the headset's own sheets, where this browser was told to use them)
  const layers = bothEyes() === "layers" && "createProjectionLayer" in (globalThis.XRWebGLBinding?.prototype ?? {});
  const ext = bothEyes() === "layers" && !layers ? null : gl.getExtension("OCULUS_multiview");
  if (!ext?.framebufferTextureMultisampleMultiviewOVR || gl.getParameter(ext.MAX_VIEWS_OVR) < 2 || gl.getParameter(gl.MAX_SAMPLES) < SMOOTH) return null;
  const parts = [], [p, q] = [TRY, LAY].map((texts) => {
    const one = gl.createProgram();
    texts.forEach((text, i) => {
      const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
      gl.shaderSource(s, text), gl.compileShader(s), gl.attachShader(one, s), parts.push(s);
    });
    return gl.linkProgram(one), one;
  });
  const later = gl.getExtension("KHR_parallel_shader_compile"), till = performance.now() + 8000;
  while (later && !(gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR) && gl.getProgramParameter(q, later.COMPLETION_STATUS_KHR)) && performance.now() < till) await soon();
  const made = [], onto = gl.createFramebuffer(), look = gl.createFramebuffer(), px = new Uint8Array(16 * 4), vao = gl.createVertexArray();
  let good = false;
  const sheets = (format) => {
    const t = gl.createTexture();
    made.push(t), gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, 8, 8, 2), plainly(gl);
    return t;
  };
  try {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) || !gl.getProgramParameter(q, gl.LINK_STATUS)) return null;
    while (gl.getError()); // (what others left there isn't ours)
    r.resetState(); // (three.js knows nothing of what follows: before it and after it all is as it starts out)
    const color = sheets(gl.RGBA8), depth = sheets(gl.DEPTH_COMPONENT24), flat = gl.createTexture(), it = { program: q, vao, at: gl.getUniformLocation(q, "at"), dots: gl.getUniformLocation(q, "dots") };
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    made.push(flat), gl.bindTexture(gl.TEXTURE_2D, flat), gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 16, 8), gl.bindTexture(gl.TEXTURE_2D, null);
    gl.useProgram(q), gl.uniform1i(gl.getUniformLocation(q, "sheets"), 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, look), gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, flat, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto);
    layOn(gl, ext, color, depth);
    const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (whole) {
      const I = new THREE.Matrix4().elements;
      gl.viewport(0, 0, 8, 8), gl.clearColor(0, 0, 0, 1), gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(p), gl.uniformMatrix4fv(gl.getUniformLocation(p, "projectionMatrix"), false, [...I, ...new THREE.Matrix4().makeTranslation(1, 0, 0).elements]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      layOut(gl, it, look, color, [0, 8].map((x) => ({ x, y: 0, width: 8, height: 8 })), { width: 8, height: 8 }, 8, 8);
    }
    const done = whole && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    r.resetState();
    if (!whole) return null;
    while (gl.getSyncParameter(done, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < till) await soon();
    gl.deleteSync(done);
    if (gl.isContextLost()) return null;
    r.resetState();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, look), gl.readPixels(0, 4, 16, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    r.resetState();
    const green = (i, x) => px[(i * 8 + x) * 4 + 1] > 200 && px[(i * 8 + x) * 4] < 60;
    good = green(0, 1) && green(0, 6) && !green(1, 1) && green(1, 6) && !gl.getError();
    return good ? { ext, layers, it } : null;
  } finally {
    made.forEach((t) => gl.deleteTexture(t)), parts.forEach((s) => gl.deleteShader(s));
    gl.deleteFramebuffer(onto), gl.deleteFramebuffer(look), gl.deleteProgram(p);
    if (!good) gl.deleteProgram(q), gl.deleteVertexArray(vao);
  }
}

/**
 * After a picture, once: whether both your eyes have one ("" is all well, and also where a chip lets nobody look). It takes the
 * chip a moment. at: the sheets, and where on them it is
 */
function seen(gl, at) {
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
}

/** Two sheets of ours for this context, and the headset's plain surface they're laid on, `size` × as big as it would have it. */
export function keptSheets(session, gl, { ext, it }, size = 1) {
  // (each dot's edge is smoothed on the sheets, and how deep things are is their own: the surface needs neither)
  const layer = new globalThis.XRWebGLLayer(session, gl, { antialias: false, alpha: true, depth: false, stencil: false, framebufferScaleFactor: size });
  const w = layer.framebufferWidth >> 1, h = layer.framebufferHeight, framebuffer = gl.createFramebuffer();
  const at = { port: { x: 0, y: 0, width: w, height: h }, color: null, depth: null, order: [0, 1] }, to = [];
  if ("fixedFoveation" in layer) layer.fixedFoveation = 0; // (it would only make the laying coarse)
  return {
    kept: true,
    layer,
    framebuffer,
    size,
    framebufferWidth: w,
    framebufferHeight: h,
    /** Where this picture is drawn. k: how much of the sheets, where the browser can't use less of its surface by itself. */
    open(views, k = 1) {
      if (views.length !== 2) throw new Error("not two eyes");
      if (!views[0].port) views.forEach((v, i) => (to[i] = layer.getViewport(v))); // (a picture from where your head last was goes where that one went)
      const [a, b] = to;
      if (!a || !b || a.width !== b.width || a.height !== b.height || a.width > w || a.height > h) throw new Error("the headset's two halves aren't alike");
      (at.port.width = Math.round(a.width * k)), (at.port.height = Math.round(a.height * k));
      return at;
    },
    /** Laid on the surface that three.js has bound by now: once, they're always the same. */
    lay(state) {
      if (at.color) return;
      const sheet = (format) => {
        const t = gl.createTexture();
        state.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, w, h, 2), plainly(gl);
        return t;
      };
      (at.color = sheet(gl.RGBA8)), (at.depth = sheet(gl.DEPTH_COMPONENT24));
      state.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      layOn(gl, ext, at.color, at.depth);
    },
    /** Drawn: out it goes on the headset's surface, every dot solid. */
    done(r) {
      gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
      layOut(gl, it, layer.framebuffer, at.color, to, at.port, w, h, at.order);
      r.resetState();
    },
    /** Plain color, both eyes. */
    light(r, { r: x, g: y, b: z }) {
      r.resetState();
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer), gl.clearColor(x, y, z, 1), gl.clear(gl.COLOR_BUFFER_BIT);
      r.resetState();
    },
    seen: () => seen(gl, at),
    /** Nobody draws on it any more. */
    drop() {
      gl.deleteFramebuffer(framebuffer);
      for (const t of [at.color, at.depth]) t && gl.deleteTexture(t);
    },
  };
}

/** The headset's own surface of two sheets, for this context. size: how big, of what the headset would have. */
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
      layOn(gl, ext, at.color, at.depth ?? own);
    },
    /** Drawn: how deep things are needn't leave the chip, unless the headset uses it. */
    done() {
      if (layer.ignoreDepthValues !== false) gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    },
    seen: () => seen(gl, at),
    /** The headset has let go of it. */
    drop() {
      gl.deleteFramebuffer(framebuffer), own && gl.deleteTexture(own);
      layer.destroy?.();
    },
  };
}

// What a headset shows can't be seen from here. So this is on trial in each: somebody who's out of VR again within half a
// minute of it, twice running, may have seen nothing at all, and that headset draws one eye after the other for a week.
// (Who goes on from page to page in it has seen the way.) And where the whole page went away within its first five minutes,
// without a word (its browser fell over, or was closed on it: from here that looks the same), it's one after the other for a
// day, and for a week if that happens again.
const KEY = "send.vr.both", LONG = 30000, SURE = 5 * 60000, DAY = 864e5, WEEK = 7 * DAY, ME = Math.random().toString(36).slice(2, 10);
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
  /** Why not here: "" (it may be), "off", "short" (out again at once, twice), "lost" (the page went away with it on). */
  doubt(now = Date.now()) {
    if (bothEyes() === "off") return "off";
    const o = kept();
    if (o.on && o.on !== ME) (o.lost = o.lost && now - o.gone < 4 * WEEK ? o.lost + 1 : 1), (o.gone = now), delete o.on, keep(o);
    if (o.lost && now - o.gone < (o.lost > 1 ? WEEK : DAY)) return "lost";
    return o.short >= 2 && now - o.at <= WEEK ? "short" : "";
  },
  may: () => !onTrial.doubt(),
  /** It's on: → each picture says so, and once it's been a while it has proven itself. */
  start(carried = false, now = performance.now()) {
    const o = kept();
    let step = 0;
    keep({ ...o, short: (carried ? 0 : (o.short ?? 0)) + 1, at: Date.now(), on: ME });
    return (t = performance.now()) => {
      if (step < 1 && t - now >= LONG) (step = 1), keep({ ...kept(), short: 0 });
      if (step < 2 && t - now >= SURE) (step = 2), onTrial.over();
    };
  },
  /** VR is over, or the page says goodbye: whatever comes now has nothing to do with it. */
  over() {
    const o = kept();
    if (o.on) delete o.on, keep(o);
  },
};
globalThis.addEventListener?.("pagehide", () => onTrial.over());
