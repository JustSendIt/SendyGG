// A pretend VR headset for playtests: an init script for tools/playtest.mjs (--init game/tools/vr-headset.js) that gives
// the page navigator.xr with a Quest-like headset and two "xr-standard" controllers a script can move and press. It draws
// into its own framebuffer, as a real one does, so what's checked is the page's own VR code. How it feels on a face, and
// how fast it runs there, only a real headset can say.
// It is as strict as a real one where a page can get stuck: no frame comes until the session has a layer to show, a
// layer takes only a context made ready for a headset, and a frame's poses are only good inside that frame. And while it
// draws, the page itself gets no frames: its own requestAnimationFrame, animations, scroll events and size watchers all
// wait (HEADSET.still = false: a browser that goes on drawing both). HEADSET.slow = true: the hardest case, a page whose
// timers run once a second (as a page a browser calls hidden) and a chip that makes one shader at a time, 60 ms each.
//
//   HEADSET.head.yaw = 0.4;  HEADSET.right.trigger = 1;  HEADSET.left.stick = [0, -1];  HEADSET.right.pos = [0.2, 1.3, -0.5]
//   await HEADSET.press("right", "a")        a button for 120 ms (a b click menu, or trigger, grip)
//   HEADSET.point("right", yaw, pitch)       aims a controller from where it is
//   await HEADSET.see(both)                  the picture (one eye, or both) over the page, for shot(); HEADSET.clear() after
(() => {
  const W = 1000, H = 1000, EYE = 0.032, raf = window.requestAnimationFrame.bind(window), wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
    hz: 72, // how many pictures a second it says it takes (0: it doesn't say)
    chips: 1, // (2: the headset's on another graphics chip, so a picture's context is lost and given back as it's made ready)
    back: 600, // (ms until it's given back)
    tilt: 0, // (rad: how far a controller's handle leans back from where it points; a Quest's own is about 0.65)
    head: { pos: [0, 1.6, 0], yaw: 0, pitch: 0, roll: 0 },
    left: hand(-1),
    right: hand(1),
    felt: [], // every buzz a hand was given: { side, k, ms, at }
    session: null,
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
    constructor(session, gl) {
      if (session.over) throw new DOMException("The session has ended", "InvalidStateError");
      if (!READY.has(gl)) throw new DOMException("This context isn't XR compatible", "InvalidStateError");
      const was = [gl.getParameter(gl.FRAMEBUFFER_BINDING), gl.getParameter(gl.RENDERBUFFER_BINDING)], rb = (f) => {
        const b = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        gl.renderbufferStorage(gl.RENDERBUFFER, f, 2 * W, H);
        return b;
      };
      this.gl = gl;
      this.framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb(gl.RGBA8));
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH24_STENCIL8));
      gl.bindFramebuffer(gl.FRAMEBUFFER, was[0]), gl.bindRenderbuffer(gl.RENDERBUFFER, was[1]);
      (this.framebufferWidth = 2 * W), (this.framebufferHeight = H), (this.fixedFoveation = 0);
    }
    getViewport(v) {
      return { x: v.eye === "left" ? 0 : W, y: 0, width: W, height: H };
    }
    /** Whether anything but black is in the middle of the left eye's picture. */
    lit() {
      const { gl } = this, px = new Uint8Array(24 * 24 * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      let most = 0;
      for (const [x, y] of [[0.5, 0.5], [0.3, 0.6], [0.7, 0.3]]) {
        gl.readPixels(W * x - 12, H * y - 12, 24, 24, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let i = 0; i < px.length; i += 4) most = Math.max(most, px[i], px[i + 1], px[i + 2]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      return most > 24;
    }
    read() {
      const { gl } = this, px = new Uint8ClampedArray(2 * W * H * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.readPixels(0, 0, 2 * W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, was);
      for (let i = 3; i < px.length; i += 4) px[i] = 255;
      const a = document.createElement("canvas"), b = document.createElement("canvas");
      (a.width = b.width = 2 * W), (a.height = b.height = H);
      a.getContext("2d").putImageData(new ImageData(px, 2 * W, H), 0, 0);
      const g = b.getContext("2d");
      g.translate(0, H), g.scale(1, -1), g.drawImage(a, 0, 0);
      return b;
    }
  }
  window.XRWebGLLayer = Layer;

  const pad = (h) => ({ id: "", index: -1, connected: true, mapping: "xr-standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 13 }, () => ({ pressed: false, touched: false, value: 0 })), hapticActuators: [{ pulse: (k, ms) => ((h.buzz = Math.max(h.buzz, k)), (h.buzzes = (h.buzzes ?? 0) + 1), HEADSET.felt.push({ side: h === HEADSET.left ? "left" : "right", k, ms, at: performance.now() }) > 6000 && HEADSET.felt.shift(), Promise.resolve(true)) }] });
  const source = (side) => ({ handedness: side, targetRayMode: "tracked-pointer", get profiles() { return HEADSET.bare ? ["oculus-hand", "generic-hand", "generic-hand-select"] : ["meta-quest-touch-plus", "generic-trigger-squeeze-thumbstick"]; }, get hand() { return HEADSET.bare ? {} : undefined; }, targetRaySpace: { side }, gripSpace: { side, grip: true }, gamepad: pad(HEADSET[side]) });

  class Session extends EventTarget {
    inputSources = [source("left"), source("right")];
    renderState = { baseLayer: null, depthNear: 0.1, depthFar: 1000 };
    visibilityState = "visible";
    get frameRate() {
      return HEADSET.hz || undefined;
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
      this.#next = { ...(this.#next ?? this.renderState), ...s }; // (as in a real one: from the next frame)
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
    run = () => {
      if (this.#over) return;
      raf(this.run);
      const t = performance.now(); // (a headset has a clock of its own: the browser's frame time stands still with the page's animations)
      if (this.#next) (this.renderState = this.#next), (this.#next = null);
      if (!this.renderState.baseLayer) return; // (a real one runs nothing until there's a layer to show)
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
          projectionMatrix: new Float32Array([2 / (l + r), 0, 0, 0, 0, 2 / (t + b), 0, 0, (r - l) / (l + r), (t - b) / (t + b), -(f + n) / (f - n), -1, 0, 0, (-2 * f * n) / (f - n), 0]),
          transform: rigid([H0.pos[0] + o[0], H0.pos[1] + o[1], H0.pos[2] + o[2]], q),
          requestViewportScale() {},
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
      if (!HEADSET.first && this.renderState.baseLayer.lit()) HEADSET.first = Math.round(performance.now() - HEADSET.asked);
      if (want && this.renderState.baseLayer) want(this.renderState.baseLayer.read()), (want = null);
    };
  }
  const xr = Object.assign(new EventTarget(), {
    isSessionSupported: async (mode) => mode === "immersive-vr",
    requestSession: async () => {
      const s = (HEADSET.session = new Session());
      (HEADSET.first = HEADSET.frames = 0), (HEADSET.asked = performance.now());
      hush(HEADSET.still);
      raf(s.run);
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
