// Put in a page before its own scripts while filming (tools/loading-clips/README.md): the page's clock is ours, so
// every picture is a true 1/30 s apart however slow the computer is, and the camera can be held where a shot wants it.
(() => {
  if (window.FILM) return;
  const realNow = performance.now.bind(performance), realDate = Date.now.bind(Date);
  const rRAF = window.requestAnimationFrame.bind(window), rST = window.setTimeout.bind(window), rSI = window.setInterval.bind(window);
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
  window.setTimeout = (fn, ms, ...a) => rST(fn, (ms || 0) / rate, ...a);
  window.setInterval = (fn, ms, ...a) => rSI(fn, (ms || 0) / rate, ...a);
  const pause = (ms) => new Promise((r) => rST(r, ms));

  const FILM = (window.FILM = { main: null, cam: null, saved: null, T: null, lift: 0.1, tall: () => innerHeight > innerWidth, far: 1.75 }); // (far: how much further off a phone's camera stands)
  FILM.hide = (o) => (o.isSprite ? Boolean(o.material.map?.isCanvasTexture) && Math.abs(o.scale.x) > 1.8 * Math.abs(o.scale.y) : Boolean(o.isMesh && o.material?.fog === false && o.material.emissiveIntensity === 0.55));
  /** Finds the game's renderer and camera, and lets FILM.cam place the camera just before each picture is drawn. */
  FILM.hook = async () => {
    if (FILM.T) return FILM.T;
    const T = (FILM.T = await import("/vendor/three/build/three.module.js"));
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
      // (a phone's shape: what it's about a little over the middle, where the loading screen's own card is)
      if (FILM.tall()) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * FILM.lift, innerWidth, innerHeight); // (its own shape: this sets the aspect too)
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    };
    for (let i = 0; i < 100 && !FILM.main; i++) await pause(100);
    if (!FILM.main) throw new Error("film: no renderer");
    return T;
  };
  const restore = () => {
    const s = FILM.saved, c = FILM.main?.camera;
    if (c?.view?.enabled) c.clearViewOffset();
    if (s && c) c.position.copy(s.p), c.quaternion.copy(s.q), (c.fov = s.fov), c.updateProjectionMatrix();
    FILM.saved = null;
  };
  /** The server's clock and this page's, k times as fast as the wall's. */
  FILM.rate = async (k) => {
    await fetch(`/film/rate?k=${k}`);
    (vBase = vnow()), (rBase = realNow()), (rate = k);
  };
  const save = (name, body) => fetch(`/film/save?name=${name}`, { method: "POST", body });
  const webp = async (canvas, max) => {
    for (let q = 0.8; ; q -= 0.08) {
      const b = await new Promise((r) => canvas.toBlob(r, "image/webp", q));
      if (b.size <= max || q < 0.3) return b;
    }
  };
  /**
   * One shot: `seconds` of pictures 1/30 s apart, encoded to H.264, sent to the server with its first picture (a WebP
   * still) and a sheet of four of its pictures to look at.
   *   o.cam(camera, k 0…1, i)  places the camera (none: the game's own)
   *   o.each(i, k)             before each picture: the game's moves
   *   o.k                      a server-run match: film at this share of the wall clock (0: as fast as it can)
   */
  FILM.save = save;
  FILM.shot = async (name, o = {}) => {
    await FILM.hook();
    const { renderer } = FILM.main, src = renderer.domElement;
    const wide = src.width >= src.height, W = wide ? 1280 : 720, H = wide ? 720 : 1280;
    const N = Math.round((o.seconds ?? 3.2) * 30);
    const out = new OffscreenCanvas(W, H), g = out.getContext("2d", { alpha: false });
    g.imageSmoothingQuality = "high";
    const still = Object.assign(document.createElement("canvas"), { width: W * 0.75, height: H * 0.75 });
    const sheet = Object.assign(document.createElement("canvas"), { width: wide ? 960 : 1080, height: wide ? 540 : 480 });
    const chunks = [];
    let desc = null, err = null;
    const enc = new VideoEncoder({
      output: (c, meta) => {
        if (meta?.decoderConfig?.description) desc ??= new Uint8Array(meta.decoderConfig.description.slice(0));
        const b = new Uint8Array(c.byteLength);
        c.copyTo(b);
        chunks.push({ type: c.type, b });
      },
      error: (e) => (err = e),
    });
    enc.configure({ codec: "avc1.640028", width: W, height: H, bitrate: o.bps ?? 1_700_000, framerate: 30, latencyMode: "quality", bitrateMode: "variable", avc: { format: "avc" } });
    FILM.cam = o.cam ?? null;
    if (o.k) await FILM.rate(o.k);
    (vBase = vnow()), (locked = true);
    const step = 1000 / 30, start = realNow();
    try {
      for (let i = 0; i < N; i++) {
        if (o.k) { const wait = start + (i * step) / o.k - realNow(); if (wait > 1) await pause(wait); }
        restore();
        (FILM.i = i), (FILM.k = i / (N - 1));
        o.each?.(i, FILM.k);
        vBase += step;
        run();
        const cw = src.width, ch = src.height, r = Math.max(W / cw, H / ch);
        g.drawImage(src, (cw - W / r) / 2, (ch - H / r) / 2, W / r, H / r, 0, 0, W, H);
        const f = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / 30), duration: 33333 });
        enc.encode(f, { keyFrame: i === 0 });
        f.close();
        if (i === 0) still.getContext("2d").drawImage(out, 0, 0, still.width, still.height);
        const at = [0, Math.round(N / 3), Math.round((2 * N) / 3), N - 1].indexOf(i);
        if (at >= 0) {
          const x = sheet.getContext("2d");
          if (wide) x.drawImage(out, (at % 2) * 480, Math.floor(at / 2) * 270, 480, 270);
          else x.drawImage(out, at * 270, 0, 270, 480);
        }
        while (enc.encodeQueueSize > 4) await pause(5);
        await pause(0);
      }
      await enc.flush();
    } finally {
      restore();
      FILM.cam = null;
      (rBase = realNow()), (locked = false);
      if (o.k) await FILM.rate(1);
    }
    if (err) throw err;
    enc.close();
    const head = new TextEncoder().encode(JSON.stringify({ W, H, desc: btoa(String.fromCharCode(...desc)), chunks: chunks.map((c) => [c.type, c.b.length]) }));
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, head.length);
    const tag = `${name}-${wide ? "wide" : "tall"}`;
    await save(`${tag}.shot`, new Blob([len, head, ...chunks.map((c) => c.b)]));
    await save(`${tag}.webp`, await webp(still, 45000));
    await save(`${tag}.jpg`, await new Promise((r) => sheet.toBlob(r, "image/jpeg", 0.8)));
    return { tag, bytes: chunks.reduce((n, c) => n + c.b.length, 0), real: Math.round(realNow() - start) };
  };

  /** Looks for angles: one picture of each [label, camera, setup?], twelve to a sheet (name.jpg), nothing encoded. */
  FILM.scout = async (name, views, settle = 700) => {
    await FILM.hook();
    const src = FILM.main.renderer.domElement, wide = src.width >= src.height, w = wide ? 420 : 200, h = wide ? 236 : 356, cols = wide ? 3 : 6;
    const c = Object.assign(document.createElement("canvas"), { width: w * cols, height: h * Math.ceil(views.length / cols) }), g = c.getContext("2d");
    g.font = "bold 13px sans-serif";
    for (const [n, [label, cam, setup]] of views.entries()) {
      await setup?.();
      FILM.k = 0.5;
      FILM.cam = cam;
      await pause(settle);
      const x = (n % cols) * w, y = Math.floor(n / cols) * h;
      await new Promise((r) => (afterDraw = () => (g.drawImage(src, x, y, w, h), (g.fillStyle = "#fff"), g.fillText(label, x + 5, y + 14), r())));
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
      const t = get(), o = mix(off, off2, soft(k)).map((v, i) => (FILM.tall() ? v * (i === 1 ? 1.25 : FILM.far) : v));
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
      const t = get(), d = dist * (FILM.tall() ? 1.15 : 1);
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
