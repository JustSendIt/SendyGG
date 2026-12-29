// Both eyes from one send (public/js/vr/pair.js, and draw.js on top of it): every shader's text comes out right for two,
// both eyes see what they'd see drawn one after the other, only a chip that has shown it can is asked to, and whatever goes
// wrong with it, the headset has its old picture back.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { TWO_SHEETS, createSheets, onTrial, pairOf, paired, tryPair } from "../../public/js/vr/pair.js";
import { createDrawer, prepare } from "../../public/js/vr/draw.js";
import { SEE } from "../../public/js/vr/see.js";

const whole = (text) => text.replace(/^[ \t]*#include +<([\w./]+)>/gm, (_, k) => whole(THREE.ShaderChunk[k]));
const HEAD = "#version 300 es\n#extension GL_ANGLE_multi_draw : require\n\nprecision highp float;\nuniform mat4 modelViewMatrix;\nuniform mat4 projectionMatrix;\n";
const bare = /\bprojectionMatrix\b(?!\[)/;

test("vr: a shader's text for both eyes: each of its points is placed twice, and nothing else in it changes", () => {
  const out = paired(`${HEAD}uniform highp mat4 projectionMatrixInverse;\nvoid main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(1.0); vRay = projectionMatrix[2].x; }`);
  assert.deepEqual(out.split("\n").slice(0, 4), ["#version 300 es", "#extension GL_ANGLE_multi_draw : require", "#extension GL_OVR_multiview2 : require", "layout(num_views = 2) in;"], "in the order a chip insists on");
  assert.match(out, /uniform mat4 projectionMatrix\[2\];/), assert.match(out, /uniform highp mat4 projectionMatrixInverse;/);
  assert.match(out, /gl_Position = projectionMatrix\[gl_ViewID_OVR\] \* modelViewMatrix/), assert.match(out, /vRay = projectionMatrix\[gl_ViewID_OVR\]\[2\]\.x/);
  assert.match(paired("#version 300 es\nuniform highp mat4 projectionMatrix;\nvoid main() {}"), /uniform highp mat4 projectionMatrix\[2\];/);
  // one that fills the view and never asks for a projection is drawn on both sheets all the same
  assert.equal(paired("#version 300 es\nvoid main() { gl_Position = vec4(1.0); }"), "#version 300 es\n#extension GL_OVR_multiview2 : require\nlayout(num_views = 2) in;\nvoid main() { gl_Position = vec4(1.0); }");
  // every one of three.js's own
  const all = Object.entries(THREE.ShaderLib);
  assert.ok(all.length > 12);
  for (const [name, s] of all) {
    const t = paired(HEAD + whole(s.vertexShader));
    assert.ok(!bare.test(t.replace(/uniform mat4 projectionMatrix\[2\];/, "")), `${name}: a matrix for one eye is left in it`);
    assert.equal(t.split("uniform mat4 projectionMatrix[2];").length, 2, name);
    assert.ok(!t.includes("== - 1.0"), `${name}: a view with depth isn't known by an exact number any more`);
    // a sky, and only a sky, is as far for both eyes as it looks
    assert.equal(t.includes("mvPosition.xyz * 4096.0"), /cube/i.test(name), name);
  }
});

test("vr: what's drawn on two sheets has a name of its own, and the same colors", () => {
  assert.notEqual(TWO_SHEETS, THREE.SRGBColorSpace);
  assert.equal(THREE.ColorManagement.getTransfer(TWO_SHEETS), THREE.ColorManagement.getTransfer(THREE.SRGBColorSpace));
  assert.deepEqual(THREE.ColorManagement.getPrimaries(TWO_SHEETS), THREE.ColorManagement.getPrimaries(THREE.SRGBColorSpace));
});

// a chip that draws on two sheets, as far as anybody asks it: every constant is its own name
function chip({ has = true, draws = true, links = true } = {}) {
  const it = { sheet: 0, trials: 0, laid: [], status: "FRAMEBUFFER_COMPLETE", lost: false, error: 0 };
  const own = {
    getExtension: (name) => (name === "OCULUS_multiview" && has ? { MAX_VIEWS_OVR: "MAX_VIEWS_OVR", framebufferTextureMultisampleMultiviewOVR: (to, at, sheet, level, samples, first, n) => it.laid.push([at, sheet, samples, first, n]) } : /timer/.test(name) ? { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 } : null),
    beginQuery: () => (it.timed = (it.timed ?? 0) + 1),
    getQueryParameter: () => false,
    getParameter: (k) => (k === "MAX_VIEWS_OVR" || k === "MAX_SAMPLES" ? 4 : 0),
    getProgramParameter: (p) => links || !p.game,
    checkFramebufferStatus: () => it.status,
    getSyncParameter: () => "SIGNALED",
    createProgram: () => (it.trials++, {}),
    framebufferTextureLayer: (to, at, sheet, level, i) => (it.sheet = i),
    // the left sheet all green, the right one in its right half
    readPixels: (x, y, w, h, f, t, px) => (it.sheet === it.blind || it.barred ? (px.fill(0), it.barred && (it.error = 1282)) : draws) && px.set([...Array(w)].flatMap((_, i) => (it.sheet === 0 || i >= w / 2 ? [0, 255, 0, 255] : [0, 0, 0, 255]))),
    isContextLost: () => it.lost,
    getError: () => ((it.was = it.error), (it.error = 0), it.was),
    makeXRCompatible: async () => {},
  };
  for (const k of ["createShader", "createTexture", "createFramebuffer", "createVertexArray", "fenceSync", "getUniformLocation"]) own[k] = () => ({});
  return Object.assign(it, { gl: new Proxy(own, { get: (o, k) => (k in o || typeof k === "symbol" ? o[k] : /^[A-Z_0-9]+$/.test(k) ? k : () => {}) }) });
}
/** A headset with two-sheet surfaces for the length of a test. swap: its sheets are the other way round. */
function headset({ swap = false } = {}) {
  const was = [globalThis.XRWebGLBinding, globalThis.XRWebGLLayer, globalThis.localStorage], it = { made: [], plain: 0, refuses: false, kept: new Map([["send.vr.two", "on"]]), turn: 0 }; // (told to try it: prefs.js bothEyes())
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (k) => it.kept.get(k) ?? null, setItem: (k, v) => it.kept.set(k, String(v)) } });
  const session = (it.session = {
    renderState: { baseLayer: null, layers: [] }, next: null,
    updateRenderState(s) {
      assert.ok(!(s.baseLayer && s.layers), "one surface or the other");
      this.next = { ...(this.next ?? this.renderState), ...s, ...(s.layers ? { baseLayer: null } : s.baseLayer ? { layers: [] } : {}) };
    },
    /** (a real one goes by it from its next frame on) */
    frame() {
      if (this.next) (this.renderState = this.next), (this.next = null);
    },
  });
  globalThis.XRWebGLBinding = class {
    createProjectionLayer(o) {
      const l = { textureWidth: Math.round(100 * o.scaleFactor), textureHeight: Math.round(110 * o.scaleFactor), asked: o, fixedFoveation: 0, ignoreDepthValues: true, destroy() {} };
      return it.made.push(l), l;
    }
    getViewSubImage(layer, view) {
      if (it.refuses || session.renderState.layers[0] !== layer) throw new TypeError("no such sheet");
      return { colorTexture: `color ${it.turn}`, depthStencilTexture: `depth ${it.turn}`, imageIndex: (view.eye === "left") === !swap ? 0 : 1, viewport: { x: 0, y: 0, width: layer.textureWidth, height: layer.textureHeight } };
    }
  };
  globalThis.XRWebGLLayer = class {
    framebufferWidth = 200;
    framebufferHeight = 110;
    framebuffer = {};
    constructor() {
      it.plain++;
    }
    getViewport = (v) => ({ x: v.eye === "left" ? 0 : 100, y: 0, width: 100, height: 110 });
  };
  it.stop = () => {
    [globalThis.XRWebGLBinding, globalThis.XRWebGLLayer] = was;
    Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: was[2] });
  };
  return it;
}
/** A place drawn by that chip. */
function place(c, more = {}) {
  const seen = [], programs = [], renderer = {
    getContext: () => c.gl, domElement: new EventTarget(), state: { setMaterial() {}, bindTexture() {} }, info: { reset() {}, update() {}, render: {}, programs }, properties: { get: () => ({}) }, resetState() {}, shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    getRenderTarget: () => null, setRenderTarget() {}, setRenderTargetFramebuffer() {}, renderBufferDirect() {}, compile: () => new Set(), initTexture() {}, getClearColor() {}, getClearAlpha: () => 1, setClearColor() {}, clear() {},
    render: (s, cam) => seen.push({ both: !cam.isArrayCamera, to: [0, 1].map((i) => cam.projectionMatrix[i].clone()), from: cam.matrixWorldInverse.clone(), eyes: cam.cameras.map((k) => ({ p: k.projectionMatrix.clone(), from: k.matrixWorldInverse.clone() })) }),
  };
  return { renderer, seen, programs, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), ...more };
}
const sure = async (d, E) => {
  const till = Date.now() + 5000;
  while (!d.prepared(E, assert.ifError) && Date.now() < till) await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(d.prepared(E));
};
// two eyes a bit apart, each turned a little outward, in a head that's somewhere
function look(k = 0) {
  const head = new THREE.Matrix4().compose(new THREE.Vector3(0.2 * k, 1.6, -0.1 * k), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3 * k, 1.1 * k, 0.1)), new THREE.Vector3(1, 1, 1));
  const views = ["left", "right"].map((eye, i) => {
    const s = i ? 1 : -1, at = head.clone().multiply(new THREE.Matrix4().makeRotationY(-0.06 * s).setPosition(0.032 * s, 0, 0.004));
    return { eye, transform: { matrix: new Float32Array(at.elements) }, projectionMatrix: new Float32Array(new THREE.Matrix4().makePerspective(-0.11 - 0.02 * i, 0.09 + 0.02 * i, 0.1, -0.11, 0.1, 500).elements) };
  });
  return { transform: { matrix: new Float32Array(head.elements) }, views };
}

test("vr: only a chip that has shown it can draws on two sheets", async () => {
  const H = headset(), was = globalThis.XRWebGLBinding, renderer = (c) => ({ getContext: () => c.gl, domElement: new EventTarget(), resetState() {} });
  try {
    for (const [what, c] of [["hasn't got it", chip({ has: false })], ["says so, and nothing's drawn", chip({ draws: false })]]) assert.equal(await tryPair(renderer(c)), null, what), assert.equal(pairOf(c.gl), null);
    const half = chip();
    half.status = "FRAMEBUFFER_UNSUPPORTED";
    assert.equal(await tryPair(renderer(half)), null, "no whole surface");
    const good = chip(), r = renderer(good), a = tryPair(r);
    assert.equal(tryPair(r), a, "tried once");
    assert.ok((await a).ext && pairOf(good.gl).ext && good.trials === 1);
    assert.deepEqual(good.laid.map(([at, , ...n]) => [at, ...n]), [["COLOR_ATTACHMENT0", 4, 0, 2], ["DEPTH_ATTACHMENT", 4, 0, 2]], "smooth edges, both sheets at once");
    // (a chip that let go of everything is a new one)
    r.domElement.dispatchEvent(new Event("webglcontextlost"));
    assert.equal(pairOf(good.gl), null), assert.ok(await tryPair(r)), assert.equal(good.trials, 2);
    delete globalThis.XRWebGLBinding;
    assert.equal(await tryPair(renderer(chip())), null, "a browser with no such surface");
  } finally {
    globalThis.XRWebGLBinding = was;
    H.stop();
  }
});

for (const swap of [false, true]) test(`vr: both eyes at once see what each would see alone${swap ? ", on sheets the other way round" : ""}`, async () => {
  const H = headset({ swap }), c = chip(), E = place(c), said = [], d = createDrawer(H.session, (e) => said.push(e.message)), rig = new THREE.Object3D(), P = new THREE.Vector4(), Q = new THREE.Vector4();
  try {
    await sure(d, E);
    d.use(E);
    assert.ok(d.two && !d.ready(), "the headset shows it from its next frame on"), H.session.frame(), assert.ok(d.ready());
    assert.equal(H.made[0].asked.textureType, "texture-array"), assert.equal(H.plain, 0);
    for (let k = 0; k < 5; k++) {
      H.turn = k, c.laid.length = 0;
      // (somewhere far from the middle of the world, turned and tipped: where rounding shows first)
      rig.position.set(900 * k, 40 * k, -1200 * k), rig.rotation.set(0.1 * k, 0.7 * k, 0), rig.updateMatrixWorld(true);
      const pose = look(k);
      d.draw(pose, rig);
      const one = E.seen.at(-1);
      assert.ok(one.both, "sent once"), assert.deepEqual(c.laid.map((l) => l[1]), [`color ${k}`, `depth ${k}`], "on this picture's own sheets");
      for (const [i, eye] of one.eyes.entries()) for (const [x, y, z] of [[0, 0, -2], [1.5, -0.5, -4], [-6, 3, -30], [40, 10, -300]]) {
        const at = new THREE.Vector3(x, y, z).applyMatrix4(new THREE.Matrix4().fromArray(pose.transform.matrix)).applyMatrix4(rig.matrixWorld);
        P.set(at.x, at.y, at.z, 1).applyMatrix4(eye.from).applyMatrix4(eye.p), Q.set(at.x, at.y, at.z, 1).applyMatrix4(one.from).applyMatrix4(one.to[swap ? 1 - i : i]);
        for (const n of ["x", "y", "z"]) assert.ok(Math.abs(P[n] / P.w - Q[n] / Q.w) < 2e-5, `eye ${i}, ${n}: ${P[n] / P.w} alone, ${Q[n] / Q.w} together`);
      }
    }
    // a sky's box is as far as a sky: both eyes see it at the same angle, turned as they are
    const [m] = [E.seen.at(-1)], v = new THREE.Vector3(0.4, 0.3, -1), far = (i) => new THREE.Vector4(v.x * 4096, v.y * 4096, v.z * 4096, 1).applyMatrix4(m.to[i]);
    for (const i of [0, 1]) {
      const e = m.eyes[swap ? 1 - i : i], q = new THREE.Vector4(v.x, v.y, v.z, 0).applyMatrix4(new THREE.Matrix4().copy(m.from).invert()).applyMatrix4(e.from).applyMatrix4(e.p), f = far(i);
      assert.ok(Math.abs(f.x / f.w - q.x / q.w) < 3e-5 && Math.abs(f.y / f.w - q.y / q.w) < 3e-5);
    }
    // your head's lost: there's no sheet to be had, and the last picture stands
    const n = E.seen.length;
    d.draw(d.last, rig), d.light();
    assert.equal(E.seen.length, n), assert.deepEqual(said, []);
  } finally {
    d.stop(), H.stop();
  }
});

test("vr: the waiting room is always drawn the plain way, and the two surfaces are never asked for at once", async () => {
  const H = headset(), c = chip(), room = place(c, { room: true, madeReady: true }), E = place(chip()), d = createDrawer(H.session);
  try {
    assert.equal(await prepare(room), false), assert.equal(await prepare(E), true);
    assert.ok(d.prepared(room)), d.use(room), H.session.frame();
    assert.ok(!d.two && d.ready() && H.session.renderState.baseLayer && !H.session.renderState.layers.length);
    await sure(d, E);
    assert.ok(!d.shows(E)), d.use(E), assert.ok(d.shows(E)), H.session.frame();
    assert.ok(d.two && d.ready() && !H.session.renderState.baseLayer && H.session.renderState.layers.length === 1);
    assert.ok(!d.shows(room)), d.use(room), H.session.frame(), assert.ok(!d.two && d.ready() && H.session.renderState.baseLayer);
    // (a test may ask for one eye after the other, to lay the two ways side by side)
    d.use(E), H.session.frame(), (SEE.apart = true), assert.ok(!d.shows(E)), d.use(E), assert.ok(!d.two), (SEE.apart = false), d.use(E), assert.ok(d.two);
  } finally {
    SEE.apart = false;
    d.stop(), H.stop();
  }
});

test("vr: whatever goes wrong with both eyes at once, the headset has its old picture back", async () => {
  const rig = new THREE.Object3D(), go = async (wrong, n) => {
    const H = headset(), c = chip(), E = place(c), said = [], d = createDrawer(H.session, (e) => said.push(e.message));
    try {
      await sure(d, E), d.use(E), H.session.frame(), assert.ok(d.two);
      let i = 0;
      while (d.two && i < 600) wrong(H, c, ++i), d.draw(look(1), rig);
      assert.equal(i, n), assert.equal(said.length, 1, said.join("; "));
      H.session.frame(), assert.ok(H.session.renderState.baseLayer && !H.session.renderState.layers.length, "the plain surface");
      // its shaders are made anew, for one eye after the other, and it stays so
      await sure(d, E), d.use(E), assert.ok(!d.two && d.ready());
      const seen = E.seen.length;
      d.draw(look(1), rig), assert.ok(!E.seen[seen].both);
      return said[0];
    } finally {
      d.stop(), H.stop();
    }
  };
  assert.match(await go((H, c) => (c.status = "FRAMEBUFFER_INCOMPLETE_VIEW_TARGETS_OVR".length), 1), /both eyes at once: surface/);
  assert.match(await go((H, c, i) => i === 3 && (E3(c)), 3), /both eyes at once: gl/);
  assert.match(await go((H) => (H.refuses = true), 31), /no such sheet/);
  assert.match(await go((H, c, i) => i === 100 && E3(c), 514), /both eyes at once: gl/, "something that came in later, and is refused in every picture");
  for (const eye of [0, 1]) assert.match(await go((H, c) => (c.blind = eye), 3), /only one eye has a picture/);
});

test("vr: a headset that lets nobody look at its sheets is believed, and one picture that went wrong is no reason to go back", async () => {
  const H = headset(), c = chip(), E = place(c), d = createDrawer(H.session, assert.ifError), rig = new THREE.Object3D();
  try {
    await sure(d, E), d.use(E), H.session.frame(), (c.barred = true);
    for (let i = 0; i < 6; i++) d.draw(look(1), rig);
    assert.ok(d.two), assert.equal(c.error, 0, "and no trace of that is left");
    const lay = c.laid.push.bind(c.laid);
    c.laid.push = (...a) => (once && ((c.error = 1282), (once = false)), lay(...a));
    let once = false, asked = 0;
    for (let i = 7; i < 1100; i++) (once = i === 512 || i === 700), d.draw(look(1), rig), c.was && asked++, (c.was = 0);
    assert.ok(d.two), assert.equal(asked, 1, "nobody asks but now and then: it takes the chip a while");
  } finally {
    d.stop(), H.stop();
  }
});

test("vr: no timer runs while both eyes are drawn at once: a chip refuses the picture then", async () => {
  for (const has of [true, false]) {
    const H = headset(), c = chip({ has }), E = place(c), d = createDrawer(H.session, assert.ifError), rig = new THREE.Object3D();
    try {
      await sure(d, E), d.use(E), H.session.frame();
      for (let i = 0; i < 200; i++) d.draw(look(1), rig);
      assert.equal(d.two, has);
      has ? assert.equal(c.timed, undefined) : assert.ok(c.timed >= 2, "one eye after the other, it's told now and then how long that takes");
    } finally {
      d.stop(), H.stop();
    }
  }
});

/** (an error in the middle of that picture, not one that was there before) */
const E3 = (c) => {
  const lay = c.laid.push.bind(c.laid);
  c.laid.push = (...a) => ((c.error = 1282), lay(...a));
};

test("vr: one shader that doesn't come out for two, and the whole place is drawn one eye after the other", async () => {
  const H = headset(), c = chip({ links: false }), E = place(c), said = [];
  try {
    E.programs.push({ cacheKey: "a,srgb,b", isReady: () => true, program: { game: true } });
    assert.equal(await prepare(E, () => false, { oops: (e) => said.push(e.message) }), true, "one that was never for two is no matter");
    E.programs.push({ name: "Water", cacheKey: `a,${TWO_SHEETS},b`, isReady: () => true, program: { game: true } });
    assert.equal(await prepare(E, () => false, { oops: (e) => said.push(e.message) }), false);
    assert.deepEqual(said, ["both eyes at once: Water doesn't link"]);
    assert.equal(await prepare(E), false, "and it's known from then on");
  } finally {
    H.stop();
  }
});

test("vr: a picture of another size is sheets of that size, a second apart at most, up to the headset's own dots", async () => {
  const H = headset();
  globalThis.XRWebGLLayer.getNativeFramebufferScaleFactor = () => 1.27;
  let add = 0, want = 1;
  const E = place(chip()), d = createDrawer(H.session, assert.ifError, { sharp: () => want }), rig = new THREE.Object3D(), now = performance.now;
  performance.now = () => now.call(performance) + add;
  const draw = () => (H.session.frame(), d.draw(look(), rig), H.made.length);
  try {
    await sure(d, E), d.use(E);
    assert.equal(draw(), 1), assert.deepEqual([d.sharp, d.most], [1, 1.27]), (want = 0.75), assert.equal(draw(), 1, "not at once");
    (add += 1100), assert.equal(draw(), 2), assert.equal(H.made[1].asked.scaleFactor, 0.75), assert.ok(d.two && !d.ready());
    H.session.frame(), assert.ok(d.ready()), (add += 1100), assert.equal(draw(), 2, "that's its size now"), assert.equal(d.sharp, 0.75);
    (want = 0.72), (add += 1100), assert.equal(draw(), 2, "a hair's no matter");
    (want = 0.3), assert.equal(draw(), 3), assert.equal(H.made[2].asked.scaleFactor, 0.6, "and never smaller than you can see by");
    (want = 1.2), (add += 1100), assert.equal(draw(), 4), assert.equal(H.made[3].asked.scaleFactor, 1.2, "sharper than usual, where there's time for it");
    (want = 1.4), (add += 1100), assert.equal(draw(), 5), assert.equal(H.made[4].asked.scaleFactor, 1.27, "and no sharper than it shows");
    // (words to read are never drawn small)
    (want = 0.6), (add += 1100), H.session.frame(), d.draw(look(), rig, true), assert.equal(H.made.at(-1).asked.scaleFactor, 0.85);
  } finally {
    performance.now = now;
    d.stop(), H.stop();
  }
});

test("vr: out of VR within half a minute, twice running, and that headset gets one eye after the other for a week", () => {
  const H = headset(), day = Date.now;
  try {
    assert.ok(onTrial.may()), onTrial.start(), assert.ok(onTrial.may(), "once may be anybody"), onTrial.start(), assert.ok(!onTrial.may());
    (Date.now = () => day() + 8 * 864e5), assert.ok(onTrial.may()), (Date.now = day);
    // half a minute of it, and it has shown it can
    H.kept.delete("send.vr.both"), onTrial.start(false, 0);
    const pic = onTrial.start(false, 0);
    assert.ok(!onTrial.may()), pic(29000), assert.ok(!onTrial.may()), pic(30001), assert.ok(onTrial.may());
    // who goes from page to page in it sees it
    H.kept.delete("send.vr.both");
    for (let i = 0; i < 6; i++) onTrial.start(true);
    assert.ok(onTrial.may());
    // a browser that isn't told to try it doesn't, nor one that keeps nothing
    H.kept.clear(), assert.ok(!onTrial.may());
    globalThis.localStorage = null, onTrial.start(), assert.ok(!onTrial.may());
  } finally {
    Date.now = day;
    H.stop();
  }
});

test("vr: a headset that gives no pair of sheets is told apart from one that does", () => {
  const H = headset(), c = chip(), s = createSheets(H.session, c.gl, { ext: c.gl.getExtension("OCULUS_multiview") });
  try {
    H.session.updateRenderState({ layers: [s.layer] }), H.session.frame();
    const { views } = look();
    assert.deepEqual(s.open(views).order, [0, 1]), assert.throws(() => s.open(views.slice(0, 1))), assert.throws(() => s.open([views[0], views[0]]), /no pair/), assert.throws(() => s.open([...views, views[0]]), /no pair/);
  } finally {
    H.stop();
  }
});
