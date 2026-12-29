// A pretend VR headset for playtests: an init script for tools/playtest.mjs (--init game/tools/vr-headset.js) that gives
// the page navigator.xr with a Quest-like headset and two "xr-standard" controllers a script can move and press. It draws
// into its own framebuffer, as a real one does, so what's checked is the page's own VR code. How it feels on a face, and
// how fast it runs there, only a real headset can say.
// It is as strict as a real one where a page can get stuck: no frame comes until the session has a layer to show, a
// layer takes only a context made ready for a headset, and a frame's poses are only good inside that frame. And while it
// draws, the page itself gets no frames: its own requestAnimationFrame, animations, scroll events and size watchers all
// wait (HEADSET.still = false: a browser that goes on drawing both). HEADSET.slow = true: the hardest case, a page whose
// timers run once a second (as a page a browser calls hidden) and a chip that makes one shader at a time, 60 ms each.
// It has a Quest's other surface too, two sheets drawn on at once (XRWebGLBinding, OCULUS_multiview), where the chip can:
// Chrome's software one (CHROME_ARGS="--use-angle=swiftshader"), not a Mac's own. HEADSET.sheets = false: it hasn't.
// It has a beat of its own, HEADSET.hz a second, and waits for its chip: a picture that isn't done in time comes a beat
// later, or two, so what the page makes of that (js/vr/govern.js) can be watched. The page as slow as a headset's own chip
// has it: slow(4) in the playtest's script.
//
// (window.EYE_SIZE, set by an init script before this one: how many dots an eye's picture has each way, 1000 unless said)
//
//   HEADSET.head.yaw = 0.4;  HEADSET.right.trigger = 1;  HEADSET.left.stick = [0, -1];  HEADSET.right.pos = [0.2, 1.3, -0.5]
//   await HEADSET.press("right", "a")        a button for 120 ms (a b click menu, or trigger, grip)
//   HEADSET.point("right", yaw, pitch)       aims a controller from where it is
//   HEADSET.wear(false)                      off your head: it says it's hidden and gives no frame, till HEADSET.wear(true)
//   await HEADSET.see(both)                  the picture (one eye, or both) over the page, for shot(); HEADSET.clear() after
(() => {
  const W = window.EYE_SIZE ?? 1000, H = W, EYE = 0.032, raf = window.requestAnimationFrame.bind(window), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const quat = (yaw = 0, pitch = 0, roll = 0) => {
    const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw / 2), Math.sin(yaw / 2), Math.cos(pitch / 2), Math.sin(pitch / 2), Math.cos(roll / 2), Math.sin(roll / 2)];
    return { x: cy * sp * cr + sy * cp * sr, y: sy * cp * cr - cy * sp * sr, z: cy * cp * sr - sy * sp * cr, w: cy * cp * cr + sy * sp * sr };
  };
  const turn = (q, [x, y, z]) => {
    const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
  };
  const rigid = (p, q) => {
    const { x, y, z, w } = q;
    return {
      position: { x: p[0], y: p[1], z: p[2], w: 1 },
      orientation: q,
      matrix: new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p[0], p[1], p[2], 1]),
    };
  };
  const hand = (side) => ({ pos: [side * 0.22, 1.15, -0.35], yaw: 0, pitch: -0.35, roll: 0, trigger: 0, grip: 0, stick: [0, 0], a: 0, b: 0, click: 0, menu: 0, on: true, buzz: 0 });
  const HEADSET = (window.HEADSET = {
    still: true,
    slow: false,
    lost: 0, // (1: it can't say where your head is from the floor; 2: not from your eyes either)
    shader: 60, // (ms one shader takes the chip, when it's slow)
    first: 0, // when the headset had its first picture that isn't black (ms after VR was asked for), and which of its frames that was
    asked: 0,
    bare: false, // (true: no controllers, your own two hands)
    hz: 72, // how many pictures a second it takes (0: it doesn't say, and takes 72)
    rates: [72, 80, 90, 120], // those it can be asked for (null: it can't)
    dots: 1.25, // how many dots it has itself, × those of the picture a browser gives by itself, each way
    late: 0, // pictures that came a beat late, or more
    clock: false, // (true: .chip is how long the chip has a picture, ms, after the page is done with it; watching for that takes the page some time)
    chip: 0,
    sheets: true, // (false: no surface of two sheets, "broken": it says it has one, and nothing on it is whole)
    chips: 1, // (2: the headset's on another graphics chip, so a picture's context is lost and given back as it's made ready)
    back: 600, // (ms until it's given back)
    tilt: 0, // (rad: how far a controller's handle leans back from where it points; a Quest's own is about 0.65)
    head: { pos: [0, 1.6, 0], yaw: 0, pitch: 0, roll: 0 },
    left: hand(-1),
    right: hand(1),
    felt: [], // every buzz a hand was given: { side, k, ms, at }
    session: null,
    off: false, // (it's off your head: wear())
    wear(on) {
      const s = HEADSET.session;
      if (!s || HEADSET.off === !on) return;
      (HEADSET.off = !on), (s.visibilityState = on ? "visible" : "hidden"), s.dispatchEvent(new Event("visibilitychange"));
    },
    frames: 0,
    ms: 0,
    async press(side, what = "trigger", ms = 120) {
      HEADSET[side][what] = 1;
      await wait(ms);
      HEADSET[side][what] = 0;
      await wait(60);
    },
    point(side, yaw, pitch = 0) {
      Object.assign(HEADSET[side], { yaw, pitch });
    },
    /** Aims a controller at a point of the room. */
    aim(side, [x, y, z]) {
      const h = HEADSET[side], d = [x - h.pos[0], y - h.pos[1], z - h.pos[2]];
      (h.yaw = Math.atan2(-d[0], -d[2])), (h.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])));
    },
    /** The next picture, both eyes side by side, dot for dot (a canvas). */
    picture: () => new Promise((ok) => (want = ok)),
    async see(both = false) {
      const c = await HEADSET.picture(), img = document.createElement("canvas");
      img.id = "headset-view";
      const w = both ? c.width : c.width / 2;
      (img.width = w), (img.height = c.height);
      img.getContext("2d").drawImage(c, 0, 0, w, c.height, 0, 0, w, c.height);
      const k = Math.min(innerWidth / w, innerHeight / c.height);
      img.style.cssText = `position:fixed;left:50%;top:50%;width:${w * k}px;height:${c.height * k}px;transform:translate(-50%,-50%);z-index:2147483647;pointer-events:none;box-shadow:0 0 0 4000px #000`;
      HEADSET.clear();
      document.documentElement.append(img); // (outside the page's body: the page's own screen in VR doesn't show it)
      await wait(30);
    },
    clear: () => document.getElementById("headset-view")?.remove(),
  });
  let want = null;
  const READY = new WeakSet(); // (contexts made ready for a headset)
  const line = [], port = new MessageChannel(), soon = (fn) => (line.push(fn), port.port2.postMessage(0)); // (as soon as what else is due has had its turn)
  port.port1.onmessage = () => line.shift()?.();
  globalThis.XRView ??= class { requestViewportScale() {} };

  // (its own clock: a test that lets the page's stand still still gets pictures, all of the same moment)
  const clock = performance.now.bind(performance), stopped = () => Object.hasOwn(performance, "now");
  // a slow headset: timers on the second, shaders one by one
  const later = window.setTimeout.bind(window), each = window.setInterval.bind(window);
  const lazy = () => HEADSET.slow && hushed;
  window.setTimeout = (fn, ms = 0, ...a) => {
    if (!lazy() || typeof fn !== "function") return later(fn, ms, ...a);
    const t = performance.now() + Math.max(0, ms);
    return later(fn, Math.ceil(t / 1000) * 1000 - performance.now(), ...a);
  };
  window.setInterval = (fn, ms = 0, ...a) => each(fn, lazy() ? Math.max(1000, ms) : ms, ...a);
  const made = new WeakMap(), { linkProgram, getProgramParameter } = WebGL2RenderingContext.prototype;
  let busy = 0;
  WebGL2RenderingContext.prototype.linkProgram = function (p) {
    if (HEADSET.slow) made.set(p, (busy = Math.max(busy, performance.now()) + HEADSET.shader));
    return linkProgram.call(this, p);
  };
  WebGL2RenderingContext.prototype.getProgramParameter = function (p, what) {
    if (what === 0x91b1 && made.get(p) > performance.now()) return false; // (COMPLETION_STATUS_KHR)
    return getProgramParameter.call(this, p, what);
  };

  // the page stands still while the headset draws
  const held = new Map(), off = window.cancelAnimationFrame.bind(window);
  let hushed = false, ids = 1e9;
  const hush = (on) => {
    if (hushed === on) return;
    hushed = on;
    window.__still?.(on ? "1" : "0");
    if (!on) for (const [id, fn] of held) held.delete(id), raf(fn);
  };
  window.requestAnimationFrame = (fn) => {
    // (one asked for just before the headset took over waits too)
    if (!hushed) return raf((t) => (hushed ? held.set(++ids, fn) : fn(t)));
    held.set(++ids, fn);
    return ids;
  };
  window.cancelAnimationFrame = (id) => (held.delete(id) ? undefined : off(id));
  for (const k of ["ResizeObserver", "IntersectionObserver"]) {
    const Native = window[k];
    if (Native) window[k] = class extends Native {
      constructor(fn, o) {
        super((list, me) => !hushed && fn(list, me), o);
      }
    };
  }
  for (const k of ["scroll", "animationend", "transitionend"]) window.addEventListener?.(k, (e) => hushed && e.isTrusted && e.stopImmediatePropagation(), true);

  class Layer {
    static getNativeFramebufferScaleFactor = () => HEADSET.dots;
    #part = [1, 1]; // (of each eye's half, how much the last picture used)
    constructor(session, gl, { framebufferScaleFactor: k = 1 } = {}) {
      if (session.over) throw new DOMException("The session has ended", "InvalidStateError");
      if (!READY.has(gl)) throw new DOMException("This context isn't XR compatible", "InvalidStateError");
      const w = (this.w = Math.round(W * k)), h = (this.h = Math.round(H * k));
      const was = [gl.getParameter(gl.FRAMEBUFFER_BINDING), gl.getParameter(gl.RENDERBUFFER_BINDING)], rb = (f) => {
        const b = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        gl.renderbufferStorage(gl.RENDERBUFFER, f, 2 * w, h);
        return b;
      };
      this.gl = gl;
      this.framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb(gl.RGBA8));
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH24_STENCIL8));
      gl.bindFramebuffer(gl.FRAMEBUFFER, was[0]), gl.bindRenderbuffer(gl.RENDERBUFFER, was[1]);
      (this.framebufferWidth = 2 * w), (this.framebufferHeight = h), (this.fixedFoveation = 0);
    }
    getViewport(v) {
      const i = v.eye === "left" ? 0 : 1, k = (this.#part[i] = v.part?.() ?? 1);
      return { x: i * this.w, y: 0, width: Math.round(this.w * k), height: Math.round(this.h * k) };
    }
    /** Whether anything but black is in the middle of the left eye's picture. */
    lit() {
      const { gl } = this, px = new Uint8Array(24 * 24 * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      let most = 0;
      for (const [x, y] of [[0.5, 0.5], [0.3, 0.6], [0.7, 0.3]]) {
        gl.readPixels(Math.round(this.w * this.#part[0] * x) - 12, Math.round(this.h * this.#part[0] * y) - 12, 24, 24, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let i = 0; i < px.length; i += 4) most = Math.max(most, px[i], px[i + 1], px[i + 2]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      return most > 24;
    }
    read() {
      const { gl, w, h } = this, px = new Uint8ClampedArray(2 * w * h * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.readPixels(0, 0, 2 * w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      for (let i = 3; i < px.length; i += 4) px[i] = 255;
      const a = document.createElement("canvas"), b = document.createElement("canvas");
      (a.width = 2 * w), (a.height = h), (b.width = 2 * W), (b.height = H);
      a.getContext("2d").putImageData(new ImageData(px, 2 * w, h), 0, 0);
      const g = b.getContext("2d");
      g.translate(0, H), g.scale(1, -1);
      // (as your eyes have it: each eye's part of it, over all of its half)
      this.#part.forEach((k, i) => g.drawImage(a, i * w, 0, Math.round(w * k), Math.round(h * k), i * W, 0, W, H));
      return b;
    }
  }
  window.XRWebGLLayer = Layer;

  // two sheets of a picture each, three pairs of them that take turns
  class Sheets {
    constructor(gl, { colorFormat = gl.RGBA8, depthFormat = gl.DEPTH_COMPONENT24, scaleFactor = 1 }) {
      const sheet = (f) => {
        const t = gl.createTexture(), was = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, t), gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, f, this.textureWidth, this.textureHeight, 2), gl.bindTexture(gl.TEXTURE_2D_ARRAY, was);
        return t;
      };
      (this.gl = gl), (this.textureWidth = Math.round(W * scaleFactor)), (this.textureHeight = Math.round(H * scaleFactor)), (this.textureArrayLength = 2), (this.fixedFoveation = 0);
      this.pairs = [0, 1, 2].map(() => ({ color: sheet(colorFormat), depth: sheet(depthFormat) }));
      (this.look = gl.createFramebuffer()), (this.turn = 0), (this.frame = -1);
    }
    /** (one sheet as it was last drawn, from below) */
    sheet(i, x = 0, y = 0, w = this.textureWidth, h = this.textureHeight) {
      const { gl } = this, px = new Uint8ClampedArray(w * h * 4), was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.look), gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.pairs[this.turn].color, 0, i);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer)), gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
      return px;
    }
    lit() {
      const most = [[0.5, 0.5], [0.3, 0.6], [0.7, 0.3]].map(([x, y]) => this.sheet(0, Math.round(this.textureWidth * x) - 12, Math.round(this.textureHeight * y) - 12, 24, 24).reduce((m, v, i) => (i % 4 < 3 ? Math.max(m, v) : m), 0));
      return Math.max(...most) > 24;
    }
    read() {
      const w = this.textureWidth, h = this.textureHeight, out = document.createElement("canvas"), one = document.createElement("canvas");
      (out.width = 2 * W), (out.height = H), (one.width = w), (one.height = h);
      const g = out.getContext("2d");
      g.translate(0, H), g.scale(1, -1);
      for (const i of [0, 1]) {
        const px = this.sheet(i);
        for (let k = 3; k < px.length; k += 4) px[k] = 255;
        one.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0), g.drawImage(one, 0, 0, w, h, i * W, 0, W, H);
      }
      return out;
    }
    destroy() {
      for (const p of this.pairs.splice(0)) this.gl.deleteTexture(p.color), this.gl.deleteTexture(p.depth);
    }
  }
  window.XRWebGLBinding = class XRWebGLBinding {
    constructor(session, gl) {
      if (session.over) throw new DOMException("The session has ended", "InvalidStateError");
      if (!READY.has(gl)) throw new DOMException("This context isn't XR compatible", "InvalidStateError");
      (this.session = session), (this.gl = gl);
    }
    createProjectionLayer(o = {}) {
      if (!HEADSET.sheets || o.textureType !== "texture-array") throw new DOMException("No such surface here", "OperationError");
      return new Sheets(this.gl, o);
    }
    getViewSubImage(layer, view) {
      if (this.session.renderState.layers?.[0] !== layer) throw new TypeError("That's not the surface the session shows");
      if (!view.live?.()) throw new DOMException("This view's frame is over", "InvalidStateError");
      if (layer.frame !== HEADSET.frames) (layer.frame = HEADSET.frames), (layer.turn = (layer.turn + 1) % 3);
      const { color, depth } = layer.pairs[layer.turn];
      return { colorTexture: color, depthStencilTexture: depth, imageIndex: view.eye === "left" ? 0 : 1, viewport: { x: 0, y: 0, width: layer.textureWidth, height: layer.textureHeight } };
    }
  };
  // (a Quest's own way to draw on both smooths the edges; the chip here can only draw on both)
  const ask = WebGL2RenderingContext.prototype.getExtension;
  WebGL2RenderingContext.prototype.getExtension = function (name) {
    if (name !== "OCULUS_multiview") return ask.call(this, name);
    const v = HEADSET.sheets ? ask.call(this, "OVR_multiview2") : null;
    return v && { MAX_VIEWS_OVR: v.MAX_VIEWS_OVR, framebufferTextureMultisampleMultiviewOVR: (to, at, sheet, level, samples, first, n) => v.framebufferTextureMultiviewOVR(to, at, sheet, level, first, HEADSET.sheets === "broken" && HEADSET.session?.renderState.layers?.length ? 1 : n) };
  };

  const pad = (h) => ({ id: "", index: -1, connected: true, mapping: "xr-standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 13 }, () => ({ pressed: false, touched: false, value: 0 })), hapticActuators: [{ pulse: (k, ms) => ((h.buzz = Math.max(h.buzz, k)), (h.buzzes = (h.buzzes ?? 0) + 1), HEADSET.felt.push({ side: h === HEADSET.left ? "left" : "right", k, ms, at: performance.now() }) > 6000 && HEADSET.felt.shift(), Promise.resolve(true)) }] });
  const source = (side) => ({ handedness: side, targetRayMode: "tracked-pointer", get profiles() { return HEADSET.bare ? ["oculus-hand", "generic-hand", "generic-hand-select"] : ["meta-quest-touch-plus", "generic-trigger-squeeze-thumbstick"]; }, get hand() { return HEADSET.bare ? {} : undefined; }, targetRaySpace: { side }, gripSpace: { side, grip: true }, gamepad: pad(HEADSET[side]) });

  class Session extends EventTarget {
    inputSources = [source("left"), source("right")];
    renderState = { baseLayer: null, layers: [], depthNear: 0.1, depthFar: 1000 };
    visibilityState = "visible";
    get frameRate() {
      return HEADSET.hz || undefined;
    }
    get supportedFrameRates() {
      return HEADSET.rates ? new Float32Array(HEADSET.rates) : undefined;
    }
    async updateTargetFrameRate(hz) {
      if (!HEADSET.rates?.includes(hz)) throw new DOMException("Not one of its rates", "InvalidStateError");
      if (HEADSET.hz !== hz) (HEADSET.hz = hz), this.dispatchEvent(new Event("frameratechange"));
    }
    #due = 0;
    #parts = [1, 1];
    /** The next frame, at the headset's own beat: the first one by which the page is back and the chip's done with the last. */
    beat(gl) {
      const ms = 1000 / (HEADSET.hz || 72), done = gl && !gl.isContextLost() ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null, spare = 2, from = clock();
      gl?.flush();
      this.#due = Math.max(this.#due + ms, from - 1000);
      let through = false;
      const look = () => {
        if (this.#over) return;
        const now = clock();
        if (!HEADSET.clock && now < this.#due - 5) return void later(look, this.#due - now - 4);
        if (!through && done && !gl.isContextLost() && gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) return void soon(look);
        if (!through) (through = true), (HEADSET.chip += (now - from - HEADSET.chip) * 0.05);
        if (now > this.#due + spare) (this.#due += Math.ceil((now - spare - this.#due) / ms) * ms), HEADSET.late++;
        if (now < this.#due) return void soon(look);
        if (done) gl.deleteSync(done);
        this.run(stopped() ? performance.now() : this.#due);
      };
      look();
    }
    #next = null;
    #calls = new Map();
    #frame;
    #n = 0;
    #over = false;
    get over() {
      return this.#over;
    }
    async requestReferenceSpace(type) {
      if (this.#over) throw new DOMException("The session has ended", "InvalidStateError");
      return Object.assign(new EventTarget(), { type });
    }
    updateRenderState(s) {
      if (this.#over) throw new DOMException("The session has ended", "InvalidStateError");
      if (s.baseLayer && s.layers) throw new DOMException("One surface or the other", "NotSupportedError");
      this.#next = { ...(this.#next ?? this.renderState), ...s, ...(s.layers ? { baseLayer: null } : s.baseLayer ? { layers: [] } : {}) }; // (as in a real one: from the next frame)
    }
    requestAnimationFrame(fn) {
      this.#calls.set(++this.#n, fn);
      return this.#n;
    }
    cancelAnimationFrame(id) {
      this.#calls.delete(id);
    }
    async end() {
      if (this.#over) return;
      this.#over = true;
      hush(false);
      HEADSET.session = null;
      this.dispatchEvent(new Event("end"));
    }
    /** t: when it's shown (a headset has a clock of its own: the browser's frame time stands still with the page's animations). */
    run(t) {
      if (this.#next) (this.renderState = this.#next), (this.#next = null);
      const top = this.renderState.baseLayer ?? this.renderState.layers[0];
      try {
        if (top && !HEADSET.off) this.#show(t, top); // (a real one runs nothing until there's a layer to show, nor while nobody has it on)
      } finally {
        this.beat(top?.gl);
      }
    }
    #show(t, top) {
      for (const src of this.inputSources) {
        const h = HEADSET[src.handedness], b = src.gamepad.buttons;
        // (as a Quest 3 has them: thirteen, the menu last on the left one, and before it the places a finger rests on, one of
        // them always down here; a bare hand's number is how near its fingers are, and they touch at 0.9)
        [h.trigger, h.grip, 0, h.click, h.a, h.b, 0, 1, 0, 0, 0, 0, src.handedness === "left" ? h.menu : 0].forEach((k, i) => ((b[i].value = k), (b[i].pressed = HEADSET.bare ? k > 0.9 : k > 0.05), (b[i].touched = k > 0)));
        (src.gamepad.axes[2] = h.stick[0]), (src.gamepad.axes[3] = h.stick[1]);
        const down = h.trigger > (HEADSET.bare ? 0.9 : 0.5);
        if (down !== Boolean(h.was)) (h.was = down), this.dispatchEvent(Object.assign(new Event(down ? "selectstart" : "selectend"), { inputSource: src }));
      }
      const H0 = HEADSET.head, q = quat(H0.yaw, H0.pitch, H0.roll), at = rigid(H0.pos, q);
      // (a Quest's: about 94° across, a little wider outward than in)
      const eye = (side) => {
        const l = side < 0 ? 1.15 : 0.95, r = side < 0 ? 0.95 : 1.15, t = 1.0, b = 1.1, n = this.renderState.depthNear, f = this.renderState.depthFar, o = turn(q, [side * EYE, 0, 0]);
        return {
          eye: side < 0 ? "left" : "right",
          live: () => open,
          projectionMatrix: new Float32Array([2 / (l + r), 0, 0, 0, 0, 2 / (t + b), 0, 0, (r - l) / (l + r), (t - b) / (t + b), -(f + n) / (f - n), -1, 0, 0, (-2 * f * n) / (f - n), 0]),
          transform: rigid([H0.pos[0] + o[0], H0.pos[1] + o[1], H0.pos[2] + o[2]], q),
          requestViewportScale: (k) => k > 0 && (this.#parts[side < 0 ? 0 : 1] = Math.min(1, k)),
          part: () => this.#parts[side < 0 ? 0 : 1],
        };
      };
      let open = true;
      const now = () => {
        if (!open) throw new DOMException("This frame is over", "InvalidStateError");
      };
      // (one frame object for the whole session, as the standard has it: nothing may tell two frames apart by it)
      const frame = Object.assign((this.#frame ??= {}), { session: this, getViewerPose: ({ type }) => (now(), ["local-floor", "local", "viewer"].indexOf(type) < HEADSET.lost ? null : { transform: at, views: [eye(-1), eye(1)] }), getPose: ({ side, grip }) => { now(); const h = HEADSET[side]; return h.on ? { transform: rigid(h.pos, quat(h.yaw, h.pitch + (grip ? HEADSET.tilt : 0), h.roll)) } : null; } });
      const list = [...this.#calls.values()], t0 = performance.now();
      this.#calls.clear();
      for (const fn of list) fn(t, frame);
      open = false;
      HEADSET.ms += (performance.now() - t0 - HEADSET.ms) * 0.05;
      HEADSET.frames++;
      if (!HEADSET.first && top.lit()) HEADSET.first = Math.round(performance.now() - HEADSET.asked);
      if (want) want(top.read()), (want = null);
    };
  }
  const xr = Object.assign(new EventTarget(), {
    isSessionSupported: async (mode) => mode === "immersive-vr",
    requestSession: async () => {
      const s = (HEADSET.session = new Session());
      (HEADSET.first = HEADSET.frames = HEADSET.late = 0), (HEADSET.asked = performance.now()), (HEADSET.off = false);
      hush(HEADSET.still);
      s.beat();
      return s;
    },
  });
  // (a Quest carries VR over to the next page of the same site, if it was on till the very end of the last one: it says
  // "sessiongranted" once, in the page's first moments, to whoever listens by then)
  if (sessionStorage.getItem("send.vr.on") === "1") setTimeout(() => xr.dispatchEvent(new Event("sessiongranted")), 100);
  Object.defineProperty(Navigator.prototype, "xr", { configurable: true, get: () => xr });
  const swapped = new WeakSet();
  WebGL2RenderingContext.prototype.makeXRCompatible = async function () {
    if (HEADSET.chips > 1 && !swapped.has(this)) {
      swapped.add(this);
      const x = this.getExtension("WEBGL_lose_context");
      x.loseContext();
      setTimeout(() => x.restoreContext(), HEADSET.back);
      throw new DOMException("The context was lost", "InvalidStateError");
    }
    READY.add(this);
  };
})();
