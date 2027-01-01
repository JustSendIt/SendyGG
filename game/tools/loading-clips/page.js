// Put in a page before its own scripts while filming (tools/loading-clips/README.md): the page's clock is ours, and the test
// server's goes with it (slow.mjs), so every picture is a true 1/30 s apart however slow the computer is, with everybody in it
// where they'd be by then, and the camera can be held where a shot wants it. One page at a time on one server.
(() => {
  if (window.FILM) return;
  const realNow = performance.now.bind(performance), realDate = Date.now.bind(Date);
  const rRAF = window.requestAnimationFrame.bind(window), rST = window.setTimeout.bind(window), rCT = window.clearTimeout.bind(window);
  const d0 = realDate(), p0 = realNow();
  let rate = 1, locked = false, vBase = p0, rBase = p0;
  const vnow = () => (locked ? vBase : vBase + (realNow() - rBase) * rate);
  performance.now = vnow;
  Date.now = () => Math.round(d0 + vnow() - p0);
  const queue = new Map();
  let ids = 0, afterDraw = null;
  window.requestAnimationFrame = (cb) => (queue.set(++ids, cb), ids);
  window.cancelAnimationFrame = (i) => queue.delete(i);
  const run = () => {
    const cbs = [...queue.values()], t = vnow();
    queue.clear();
    for (const cb of cbs) try { cb(t); } catch (e) { console.warn("frame", e?.stack ?? e); }
    const f = afterDraw; // (the picture is still on the canvas till this task ends)
    afterDraw = null;
    f?.();
  };
  const pump = () => { if (!locked) run(); rRAF(pump); };
  rRAF(pump);
  // the page's timers, on that clock too
  const timers = new Map();
  const arm = (t) => {
    rCT(t.h);
    t.h = locked ? 0 : rST(() => ring(t), Math.max(0, (t.due - vnow()) / rate));
  };
  const ring = (t) => {
    if (timers.get(t.id) !== t) return;
    if (t.every) (t.due = Math.max(t.due + t.ms, vnow())), arm(t);
    else timers.delete(t.id);
    try { t.fn(...t.a); } catch (e) { console.warn("timer", e?.stack ?? e); }
  };
  const timer = (every) => (fn, ms, ...a) => {
    const t = { id: ++ids, fn, a, every, ms: Math.max(every ? 4 : 0, Number(ms) || 0) };
    (t.due = vnow() + t.ms), timers.set(t.id, t), arm(t);
    return t.id;
  };
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = (id) => { rCT(timers.get(id)?.h), timers.delete(id); };
  /** The clock on by ms, standing still: the timers due till then, in their order. */
  const pass = (ms) => {
    const to = vBase + ms;
    for (;;) {
      let next = null;
      for (const t of timers.values()) if (t.due <= to + 1e-6 && (!next || t.due < next.due)) next = t;
      if (!next) break;
      (vBase = Math.max(vBase, next.due)), ring(next);
    }
    vBase = to;
  };
  const pause = (ms) => new Promise((r) => rST(r, ms));
  // (what the server says is counted, to know when it's all here)
  let heard = 0;
  const sockets = [];
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(...a) {
      super(...a);
      sockets.push(this);
      this.addEventListener("message", () => heard++);
    }
  };

  const FILM = (window.FILM = { main: null, cam: null, saved: null, T: null });
  FILM.hide = (o) => (o.isSprite ? Boolean(o.material.map?.isCanvasTexture) && Math.abs(o.scale.x) > 1.8 * Math.abs(o.scale.y) : Boolean(o.isMesh && o.material?.fog === false && o.material.emissiveIntensity === 0.55));
  /** The computer's cut is the picture's whole width and 9/16 of that in height: the picture's own fov for the cut to have `fov`. */
  const wideFov = (fov) => {
    const c = FILM.main.renderer.domElement, part = (0.5625 * c.width) / c.height;
    return part < 0.98 ? (Math.atan(Math.tan((fov * Math.PI) / 360) / part) * 360) / Math.PI : fov;
  };
  /** Finds the game's renderer and camera, and lets FILM.cam place the camera just before each picture is drawn. */
  FILM.hook = async () => {
    if (FILM.T) return FILM.T;
    const T = (FILM.T = await import("three"));
    await import("/js/vr/see.js").then((m) => (m.SEE.whole = true)).catch(() => {}); // (everything drawn: what the game leaves out is out of its own camera's sight, not ours)
    T.Scene.prototype.onBeforeRender = function (renderer, scene, camera) {
      if (!camera.isPerspectiveCamera) return;
      const el = renderer.domElement;
      if (!FILM.main) {
        if (!el?.isConnected || el.width < 700) return;
        FILM.main = { renderer, camera, scene };
      }
      if (camera !== FILM.main.camera || !FILM.cam) return;
      // (nobody's name and no pointer in the picture: the tags over heads, the arrow over a ski race's next gate)
      scene.traverse((o) => o.visible && FILM.hide(o) && (o.visible = false));
      const air = (FILM.air ??= scene.getObjectByName("Neon_ambient") ?? false); // (the letters adrift in the air: the last 70 of its points)
      if (air) air.geometry.setDrawRange(0, air.geometry.attributes.position.count - 70);
      FILM.saved ??= { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov };
      FILM.cam(camera, FILM.k, FILM.i);
      camera.fov = wideFov(camera.fov);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    for (let i = 0; i < 100 && !FILM.main; i++) await pause(100);
    if (!FILM.main) throw new Error("film: no renderer");
    return T;
  };
  const restore = () => {
    const s = FILM.saved, c = FILM.main?.camera;
    if (s && c) c.position.copy(s.p), c.quaternion.copy(s.q), (c.fov = s.fov), c.updateProjectionMatrix();
    FILM.saved = null;
  };
  const setClock = (k, still) => {
    (vBase = vnow()), (rBase = realNow()), (rate = k), (locked = still);
    for (const t of timers.values()) arm(t);
  };
  /** The server's clock and this page's, k times as fast as the wall's. */
  FILM.rate = async (k) => {
    await fetch(`/film/rate?k=${k}`);
    setClock(k, false);
  };
  /** Both clocks standing still (on), to be moved on by FILM.tick, or running again. */
  FILM.lock = async (on) => {
    await fetch(on ? "/film/hold" : `/film/rate?k=${rate}`);
    setClock(rate, on);
  };
  /**
   * The page's next picture, ms after the last. The server goes first, a few ms at a time, and what it says is in before
   * the page's own clock follows, so all of it comes at the moment it would. (FILM.alone: the server stands still, for a
   * match played again from what it said before: FILM.sockets are where it said it.)
   */
  FILM.tick = async (ms, parts = 4) => {
    for (let i = 0; i < parts; i++) {
      if (!FILM.alone) {
        await fetch(`/film/step?ms=${ms / parts}`);
        for (let n = -1; n !== heard; ) (n = heard), await pause(1);
      }
      pass(ms / parts);
    }
    run();
  };
  const save = (name, body) => fetch(`/film/save?name=${name}`, { method: "POST", body });
  const webp = async (canvas, max) => {
    for (let q = 0.86; ; q -= 0.04) {
      const b = await new Promise((r) => canvas.toBlob(r, "image/webp", q));
      if (b.size <= max || q < 0.4) return b;
    }
  };
  // The page is square while it's filmed, and every picture is cut twice from the same one: its whole width for a
  // computer, an upright strip round what it's about for a phone (w, h: how much of the square; W, H: the clip's pixels).
  const SHAPES = { wide: { W: 1920, H: 1080, w: 1, h: 0.5625 }, tall: { W: 1080, H: 1920, w: 0.50625, h: 0.9 } };
  const within = (v, hi) => Math.max(0, Math.min(hi, v));
  const pack = (d) => {
    const head = new TextEncoder().encode(JSON.stringify({ W: d.W, H: d.H, desc: btoa(String.fromCharCode(...d.desc)), chunks: d.chunks.map((c) => [c.type, c.b.length]), notes: d.notes }));
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, head.length);
    return new Blob([len, head, ...d.chunks.map((c) => c.b)]);
  };
  const unpack = (buf) => {
    const n = new DataView(buf).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    let at = 4 + n;
    return { ...head, desc: Uint8Array.from(atob(head.desc), (c) => c.charCodeAt(0)), chunks: head.chunks.map(([type, size]) => ({ type, b: new Uint8Array(buf, (at += size) - size, size) })) };
  };
  /** An H.264 encoder that keeps what it makes. */
  const encoder = (W, H, codec, bps) => {
    const d = { W, H, chunks: [], desc: null, err: null };
    d.enc = new VideoEncoder({
      output: (c, meta) => {
        if (meta?.decoderConfig?.description) d.desc ??= new Uint8Array(meta.decoderConfig.description.slice(0));
        const b = new Uint8Array(c.byteLength);
        c.copyTo(b);
        d.chunks.push({ type: c.type, b });
      },
      error: (e) => (d.err = e),
    });
    d.enc.configure({ codec, width: W, height: H, bitrate: bps, framerate: 30, latencyMode: "quality", bitrateMode: "variable", hardwareAcceleration: "prefer-hardware", avc: { format: "avc" } });
    return d;
  };
  /**
   * One take: `seconds` of pictures 1/30 s apart, in both shapes, kept nearly as they are (FILM.cut makes a clip of the
   * best part), and a sheet of them, one every `every` seconds, the time in each.
   *   o.cam(camera, k 0…1, i)  places the camera (none: the game's own); its fov is the computer's cut's, upright
   *   o.each(i, k)             before each picture: the game's moves
   *   o.at()                   what it's about, [x, y, z] in the world: the phone's strip keeps it in the middle
   *   o.note()                 what's going on (a word): its changes and their times come back
   *   o.stop(i)                true: enough
   */
  FILM.save = save;
  // (what round.js films with, too)
  Object.assign(FILM, {
    encoder,
    pack,
    unpack,
    webp,
    restore,
    real: realNow,
    pause,
    sockets,
  });
  FILM.take = async (name, o = {}) => {
    await FILM.hook();
    const src = FILM.main.renderer.domElement, N = Math.round((o.seconds ?? 3.2) * 30), every = Math.round((o.every ?? 0.5) * 30);
    const cuts = Object.entries(SHAPES).map(([shape, s]) => {
      const out = new OffscreenCanvas(s.W, s.H), g = out.getContext("2d", { alpha: false });
      g.imageSmoothingQuality = "high";
      return Object.assign(encoder(s.W, s.H, "avc1.640033", 45_000_000), s, { shape, out, g });
    });
    const thumbs = [], notes = [], up = { wide: 0.42, tall: 0.42, ...(o.up ?? {}) };
    let mid = null;
    FILM.cam = o.cam ?? (() => {}); // (the game's own camera, through our square)
    await FILM.lock(true);
    const step = 1000 / 30, start = realNow();
    try {
      for (let i = 0; i < N; i++) {
        restore();
        (FILM.i = i), (FILM.k = i / (N - 1));
        o.each?.(i, FILM.k);
        await FILM.tick(step);
        const w = src.width, h = src.height, p = o.at?.(), cam = FILM.main.camera;
        let at = [0.5, 0.5];
        if (p) {
          const v = new FILM.T.Vector3(...p).project(cam);
          if (v.z < 1) at = [within((v.x + 1) / 2, 1), 0.5];
        }
        mid = mid ? mid.map((m, j) => m + (at[j] - m) * (o.pan ?? 0.12)) : at;
        for (const c of cuts) {
          const cw = c.w * w, ch = Math.min(h, c.h * w), x = within(mid[0] * w - cw / 2, w - cw), y = within(mid[1] * h - up[c.shape] * ch, h - ch);
          c.g.drawImage(src, x, y, cw, ch, 0, 0, c.W, c.H);
          const f = new VideoFrame(c.out, { timestamp: Math.round((i * 1e6) / 30), duration: 33333 });
          c.enc.encode(f, { keyFrame: i % 15 === 0 });
          f.close();
          if (c.err) throw c.err;
        }
        if (i % every === 0) {
          const t = Object.assign(document.createElement("canvas"), { width: 300, height: 128 }), x = t.getContext("2d");
          x.drawImage(cuts[0].out, 0, 0, 227, 128);
          x.drawImage(cuts[1].out, 228, 0, 72, 128);
          x.font = "bold 14px sans-serif";
          x.lineWidth = 3;
          x.strokeText((i / 30).toFixed(1), 4, 15);
          x.fillStyle = "#fff";
          x.fillText((i / 30).toFixed(1), 4, 15);
          thumbs.push(t);
        }
        const n = o.note?.();
        if (n !== undefined && n !== notes.at(-1)?.[1]) notes.push([+(i / 30).toFixed(1), n]);
        while (cuts.some((c) => c.enc.encodeQueueSize > 4)) await pause(4);
        await pause(0);
        if (o.stop?.(i)) break;
      }
      await Promise.all(cuts.map((c) => c.enc.flush()));
    } finally {
      restore();
      FILM.cam = null;
      await FILM.rate(1);
    }
    for (const c of cuts) {
      c.enc.close();
      await save(`${name}-${c.shape}.take`, pack({ ...c, notes }));
    }
    const cols = 6, sheet = Object.assign(document.createElement("canvas"), { width: cols * 302, height: Math.ceil(thumbs.length / cols) * 130 }), g = sheet.getContext("2d");
    thumbs.forEach((t, n) => g.drawImage(t, (n % cols) * 302, Math.floor(n / cols) * 130));
    await save(`${name}.jpg`, await new Promise((r) => sheet.toBlob(r, "image/jpeg", 0.8)));
    return { name, from: `${src.width}x${src.height}`, real: +((realNow() - start) / 1000).toFixed(1), notes: notes.slice(0, 60) };
  };
  /**
   * A clip's stills out of a take: its first picture and one from its middle, in both shapes (<as>-wide.webp,
   * <as>-wide-2.webp …), and a sheet of four to look at. join.mjs makes the clip itself. tall: the phone's from another second.
   */
  FILM.cut = async (name, from, { as = name, tall = from, seconds = 3.2, still = 90000, second = 0.55 } = {}) => {
    const done = [];
    for (const shape of ["wide", "tall"]) {
      const d = unpack(await (await fetch(`/film/get?name=${name}-${shape}.take`)).arrayBuffer()), i0 = Math.round((shape === "tall" ? tall : from) * 30), N = Math.round(seconds * 30), wide = shape === "wide";
      if (i0 + N > d.chunks.length) throw new Error(`${name}: only ${(d.chunks.length / 30).toFixed(1)} s`);
      const pic = Object.assign(document.createElement("canvas"), { width: d.W * 0.75, height: d.H * 0.75 }), g = pic.getContext("2d");
      g.imageSmoothingQuality = "high";
      const sheet = Object.assign(document.createElement("canvas"), { width: wide ? 960 : 1080, height: wide ? 540 : 480 }), x = sheet.getContext("2d"), stills = [];
      const dec = new VideoDecoder({
        output: (f) => {
          const i = Math.round((f.timestamp * 30) / 1e6) - i0, q = [0, Math.round(N / 3), Math.round((2 * N) / 3), N - 1].indexOf(i);
          if (q >= 0) wide ? x.drawImage(f, (q % 2) * 480, Math.floor(q / 2) * 270, 480, 270) : x.drawImage(f, q * 270, 0, 270, 480);
          if (i === 0 || i === Math.round(N * second)) g.drawImage(f, 0, 0, pic.width, pic.height), stills.push(createImageBitmap(pic));
          f.close();
        },
        error: () => {},
      });
      dec.configure({ codec: "avc1.640033", description: d.desc, hardwareAcceleration: "prefer-hardware" });
      for (let i = Math.floor(i0 / 15) * 15; i < i0 + N; i++) {
        dec.decode(new EncodedVideoChunk({ type: d.chunks[i].type, timestamp: Math.round((i * 1e6) / 30), duration: 33333, data: d.chunks[i].b }));
        while (dec.decodeQueueSize > 6) await pause(3);
      }
      await dec.flush();
      if (stills.length !== 2) throw new Error(`${name}: ${stills.length} stills`);
      for (const [k, b] of (await Promise.all(stills)).entries()) {
        g.drawImage(b, 0, 0);
        const w = await webp(pic, still);
        done.push(w.size);
        await save(`${as}-${shape}${k ? "-2" : ""}.webp`, w);
      }
      await save(`${as}-${shape}.jpg`, await new Promise((r) => sheet.toBlob(r, "image/jpeg", 0.85)));
    }
    return [as, ...done];
  };

  /** A closer look at a stretch of a take, before it's cut: twelve pictures of it in both shapes (peek-<name>-<from>.jpg). */
  FILM.peek = async (name, from, seconds = 3.2) => {
    const sheet = Object.assign(document.createElement("canvas"), { width: 1812, height: 3 * 255 + 268 }), g = sheet.getContext("2d");
    for (const shape of ["wide", "tall"]) {
      const d = unpack(await (await fetch(`/film/get?name=${name}-${shape}.take`)).arrayBuffer()), i0 = Math.round(from * 30), N = Math.min(Math.round(seconds * 30), d.chunks.length - i0);
      const dec = new VideoDecoder({
        output: (f) => {
          const i = Math.round((f.timestamp * 30) / 1e6) - i0;
          for (let q = 0; q < 12; q++) if (i === Math.round((q * (N - 1)) / 11)) shape === "wide" ? g.drawImage(f, (q % 4) * 453, Math.floor(q / 4) * 255, 453, 255) : g.drawImage(f, q * 151, 765, 151, 268);
          f.close();
        },
        error: () => {},
      });
      dec.configure({ codec: "avc1.640033", description: d.desc, hardwareAcceleration: "prefer-hardware" });
      for (let i = Math.floor(i0 / 15) * 15; i < i0 + N; i++) {
        dec.decode(new EncodedVideoChunk({ type: d.chunks[i].type, timestamp: Math.round((i * 1e6) / 30), duration: 33333, data: d.chunks[i].b }));
        while (dec.decodeQueueSize > 6) await pause(3);
      }
      await dec.flush();
    }
    await save(`peek-${name}-${from}.jpg`, await new Promise((r) => sheet.toBlob(r, "image/jpeg", 0.82)));
    return `peek-${name}-${from}`;
  };

  /** Looks for angles: one picture of each [label, camera, setup?], twelve to a sheet (name.jpg), nothing encoded. */
  FILM.scout = async (name, views, settle = 700) => {
    await FILM.hook();
    const src = FILM.main.renderer.domElement, w = 420, h = 236, cols = 3;
    const c = Object.assign(document.createElement("canvas"), { width: w * cols, height: h * Math.ceil(views.length / cols) }), g = c.getContext("2d");
    g.font = "bold 13px sans-serif";
    for (const [n, [label, cam, setup]] of views.entries()) {
      await setup?.();
      FILM.k = 0.5;
      FILM.cam = cam;
      await pause(settle);
      const x = (n % cols) * w, y = Math.floor(n / cols) * h;
      await new Promise((r) => (afterDraw = () => (g.drawImage(src, 0, (src.height - src.width * 0.5625) * 0.6, src.width, src.width * 0.5625, x, y, w, h), (g.fillStyle = "#fff"), g.fillText(label, x + 5, y + 14), r())));
    }
    FILM.cam = null;
    restore();
    await save(`${name}.jpg`, await new Promise((r) => c.toBlob(r, "image/jpeg", 0.75)));
  };
  /** The first button on the page that says this. */
  FILM.tap = (re) => {
    const b = [...document.querySelectorAll("button, a.btn")].find((e) => re.test(e.innerText ?? "") && e.offsetParent);
    b?.click();
    return b?.innerText ?? null;
  };

  // --- camera moves ----------------------------------------------------------------------------------------------
  const ease = (k) => k * k * (3 - 2 * k);
  const soft = (k) => k + (ease(k) - k) * 0.6;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  /** A straight move from one place to another, looking from one point to another. */
  FILM.fly = (from, to, look, look2 = look, fov = 55) => (c, k) => {
    const s = soft(k);
    c.position.set(...mix(from, to, s));
    c.fov = fov;
    c.lookAt(...mix(look, look2, s));
  };
  /** Round a point: radius and height from the first to the second, angle a0 to a1 (radians). */
  FILM.orbit = (at, r0, r1, y0, y1, a0, a1, fov = 55) => (c, k) => {
    const s = soft(k), a = a0 + (a1 - a0) * s, r = r0 + (r1 - r0) * s;
    c.position.set(at[0] + Math.sin(a) * r, at[1] + y0 + (y1 - y0) * s, at[2] + Math.cos(a) * r);
    c.fov = fov;
    c.lookAt(...at);
  };
  /**
   * Beside something that moves: get() its [x, y, z] (and yaw: then `off` is [right, up, ahead] of it, turning with it),
   * the camera at `off` from it drifting to `off2`, looking at it `up` metres over its place.
   */
  FILM.trail = (get, off, off2 = off, { fov = 50, up = 0.8, lag = 0.35, turn = 0.12, ahead = 0 } = {}) => {
    let p = null, yaw = 0;
    return (c, k) => {
      const t = get(), o = mix(off, off2, soft(k));
      p = p ? mix(p, t.slice(0, 3), lag) : t.slice(0, 3);
      if (t.length > 3) yaw = k ? yaw + Math.atan2(Math.sin(t[3] - yaw), Math.cos(t[3] - yaw)) * turn : t[3];
      const s = Math.sin(yaw), n = Math.cos(yaw);
      c.position.set(p[0] - o[0] * n + o[2] * s, p[1] + o[1], p[2] + o[0] * s + o[2] * n);
      c.fov = fov;
      c.lookAt(p[0] + s * ahead, p[1] + up, p[2] + n * ahead);
    };
  };
  /** Low beside a ball, from the game's own side of the field: `dist` off and `h` up, swinging `swing` radians round it. */
  FILM.near = (get, dist, h, { fov = 40, swing = 0.3, up = 0.7, lag = 0.14 } = {}) => {
    let p = null, a = 0;
    return (c, k) => {
      const t = get(), d = dist;
      if (!p) (p = [...t]), (a = Math.atan2(c.position.x - t[0], c.position.z - t[2]));
      p = mix(p, t, lag);
      const at = a + swing * (soft(k) - 0.5);
      c.position.set(p[0] + Math.sin(at) * d, h, p[2] + Math.cos(at) * d);
      c.fov = fov;
      c.lookAt(p[0], Math.max(up, p[1] * 0.7), p[2]);
    };
  };
  /** The game's own camera, pushing in a little (z: how far of the way to what it looks at; side: metres across). */
  FILM.push = (z0 = 0, z1 = 0.16, side = 0, fovK = 1) => (c, k) => {
    const s = soft(k), dir = new FILM.T.Vector3();
    c.getWorldDirection(dir);
    const right = new FILM.T.Vector3().crossVectors(dir, c.up).normalize();
    c.fov *= fovK * (1 - (z0 + (z1 - z0) * s));
    c.position.addScaledVector(right, side * (s - 0.5));
  };
})();
