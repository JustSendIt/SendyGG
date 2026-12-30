// Put in a page after page.js: films the whole way round one spot (FILM.round), as a headset draws a place (js/vr/draw.js), so nothing
// ends at the edge of a view, and with every picture how far each thing in it is: the headset's loading screen shows it with
// depth, to each eye its own (js/vr/surround.js says how a picture lies in its frame).
(() => {
  const FILM = window.FILM;
  if (!FILM || FILM.round) return;
  const { pause } = FILM;
  // each side: its place in the frame, its place among the distances (all 0 … 1, from the top left), its right, up and ahead
  const F = 1 / 3, U = 800 / 3840, D = 1 / 8, E = 1 / 6;
  /** Which way is ahead, from there to there ([x, y, z] each). */
  FILM.yawTo = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
  FILM.SIDES = [
    ["front", [0, 0, F, 0.5], [0.75, 0.5, D, E], [1, 0, 0], [0, 1, 0], [0, 0, -1]],
    ["right", [F, 0, F, 0.5], [0.875, 0.5, D, E], [0, 0, 1], [0, 1, 0], [1, 0, 0]],
    ["back", [2 * F, 0, F, 0.5], [0.75, 0.5 + E, D, E], [-1, 0, 0], [0, 1, 0], [0, 0, 1]],
    ["left", [0, 0.5, F, 0.5], [0.875, 0.5 + E, D, E], [0, 0, -1], [0, 1, 0], [-1, 0, 0]],
    ["up", [F, 0.5, U, 0.5], [0.75, 0.5 + 2 * E, D, E], [1, 0, 0], [0, 0, 1], [0, 1, 0]],
    ["down", [F + U, 0.5, U, 0.5], [0.875, 0.5 + 2 * E, D, E], [1, 0, 0], [0, 0, -1], [0, -1, 0]],
  ];
  /**
   *   o.at    [x, y, z]: your eyes; o.yaw: which way is ahead (rad, 0 looks down -z)
   *   o.seconds, o.each(i), o.note(), o.stop(i)   as FILM.take
   *   o.size  a side's own picture (px), before it's laid in the frame
   *   o.shade the sun's shadows lie this far round you (m), not round whatever the game follows (a car, a ball in the air)
   */
  FILM.round = async (name, o = {}) => {
    const T = await FILM.hook(), { SEE } = await import("/js/vr/see.js"), draw = await import("/js/vr/draw.js"), W = 3840, H = 2160, N = Math.round((o.seconds ?? 7) * 30), px = o.size ?? 2560;
    const E = SEE.engine, r = E.renderer, scene = E.scene, WIDE = 94, reach = Math.tan((WIDE * Math.PI) / 360);
    // (RGBA8 by name: its smoothed copy has to be of the very same kind, or the browser won't make it and the picture stays black)
    const shot = Object.assign(new T.WebGLRenderTarget(px, px, { samples: 4, colorSpace: T.SRGBColorSpace, internalFormat: "RGBA8", depthBuffer: true, generateMipmaps: false }), { isXRRenderTarget: true });
    shot.depthTexture = new T.DepthTexture(px, px, T.UnsignedIntType);
    const frame = new T.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: false }), cam = new T.PerspectiveCamera(WIDE, 1, 0.1, 4000);
    const lay = new T.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { map: { value: shot.texture }, deep: { value: shot.depthTexture }, box: { value: new T.Vector4() }, pad: { value: new T.Vector2() }, reach: { value: reach }, near: { value: 0.1 }, far: { value: 4000 }, dist: { value: 0 }, grain: { value: new T.Vector2() } },
      vertexShader: "uniform vec4 box; varying vec2 q; void main() { q = position.xy * 2.0 - 1.0; vec2 p = box.xy + position.xy * box.zw; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }",
      fragmentShader: `uniform sampler2D map, deep; uniform float reach, near, far, dist; uniform vec2 pad, grain; varying vec2 q;
        vec2 spot(vec2 s) { return tan(s * pad * 0.7853981634); }
        void main() {
          vec4 c = vec4(0.0); float n = 0.0;
          for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
            vec2 s = spot(q + (vec2(float(i), float(j)) - 1.5) * 0.5 * grain), uv = vec2(s.x, -s.y) / reach * 0.5 + 0.5;
            if (dist > 0.5) {
              float z = texture2D(deep, uv).r, m = near * far / (far - z * (far - near)) * length(vec3(s, 1.0));
              n = max(n, z >= 1.0 ? 0.0 : 0.6 / m);
            } else c += texture2D(map, uv);
          }
          gl_FragColor = dist > 0.5 ? vec4(vec3(min(1.0, n)), 1.0) : vec4((c / 16.0).rgb, 1.0);
        }`,
    });
    r.debug.checkShaderErrors = true; // (a page doesn't look; a film should)
    const quad = new T.Mesh(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)), lay), stage = new T.Scene(), flat = new T.OrthographicCamera();
    quad.frustumCulled = false;
    stage.add(quad);
    const Y = new T.Vector3(0, 1, 0), M = new T.Matrix4(), turn = new T.Quaternion().setFromAxisAngle(Y, o.yaw ?? 0), V = (a) => new T.Vector3(...a);
    const at = () => V(typeof o.at === "function" ? o.at() : o.at), buf = new Uint8Array(W * H * 4), d = FILM.encoder(W, H, "avc1.640033", 160_000_000), notes = [], sheets = [];
    const BACK = new T.Color(), suns = [], ray = new T.Vector3(), sx = new T.Vector3(), sy = new T.Vector3();
    if (o.shade) scene.traverse((l) => l.isDirectionalLight && l.castShadow && suns.push(l));
    /** The sun's shadows round you, moved by whole dots of their map, so their edges never swim (as js/engine/cinema.js does it). */
    function shade(eye) {
      for (const l of suns) {
        const c = l.shadow.camera, dot = (2 * o.shade) / l.shadow.mapSize.x, k = l.target.position;
        ray.copy(l.position).sub(k), sx.set(0, 1, 0).cross(ray).normalize(), sy.copy(ray).normalize().cross(sx);
        k.copy(eye);
        for (const a of [sx, sy]) { const u = k.dot(a); k.addScaledVector(a, Math.round(u / dot) * dot - u); }
        l.position.copy(k).add(ray), l.updateMatrixWorld(), l.target.updateMatrixWorld();
        (c.left = c.bottom = -o.shade), (c.right = c.top = o.shade), c.updateProjectionMatrix();
      }
    }
    /** All six sides, laid in the frame, top row first. */
    function around() {
      const eye = at();
      shade(eye);
      const was = { rt: r.getRenderTarget(), auto: r.shadowMap.autoUpdate, back: scene.background, clear: r.autoClear };
      (cam.near = E.camera.near), (cam.far = E.camera.far), cam.updateProjectionMatrix();
      (lay.uniforms.near.value = cam.near), (lay.uniforms.far.value = cam.far);
      if (was.back?.isColor && E.grade) scene.background = draw.curved(was.back, draw.toneOf(E), BACK);
      for (const [n, [, box, small, right, up, ahead]] of FILM.SIDES.entries()) {
        M.makeBasis(V(right), V(up), V(ahead).negate()), cam.quaternion.setFromRotationMatrix(M).premultiply(turn);
        cam.position.copy(eye), cam.updateMatrixWorld();
        draw.dressed(E, shot, () => r.render(scene, cam));
        r.shadowMap.autoUpdate = false; // (once a picture)
        r.setRenderTarget(frame), (r.autoClear = false);
        for (const [k, b] of [box, small].entries()) {
          const w = b[2] * W, h = b[3] * H, edge = k ? 4 : 8;
          // (the first row in the buffer is the picture's top)
          lay.uniforms.box.value.set(b[0], b[1], b[2], b[3]), (lay.uniforms.dist.value = k), lay.uniforms.pad.value.set(w / (w - 2 * edge), h / (h - 2 * edge));
          lay.uniforms.grain.value.set(2 / w, 2 / h);
          r.render(stage, flat);
        }
      }
      (r.shadowMap.autoUpdate = was.auto), (scene.background = was.back), (r.autoClear = was.clear);
      r.readRenderTargetPixels(frame, 0, 0, W, H, buf);
      r.setRenderTarget(was.rt);
    }
    const eye0 = at(), way = V([0, 0, -1]).applyQuaternion(turn);
    // (a game draws what's far from its own camera simpler or not at all, and grows its tall grass where that one looks; it may
    // be off after a car or a ball by now: while this films, it stands where you do, whatever the game says, and looks down)
    const eyes = FILM.main.camera, spot = eyes.position, own = spot.clone(), here = eye0.clone();
    for (const k of ["x", "y", "z"]) Object.defineProperty(spot, k, { configurable: true, enumerable: true, get: () => here[k], set() {} });
    eyes.getWorldDirection = (to) => to.set(0, -1, 0);
    // (and nothing is out of its sight, for what it leaves out by itself: the meadow's grass)
    const sight = T.Frustum.prototype, sees = sight.intersectsSphere;
    let all = false;
    sight.intersectsSphere = function (s) { return all || sees.call(this, s); };
    FILM.cam = (c) => { const p = at(); c.position.copy(p), (c.fov = 90), c.lookAt(p.x + way.x, p.y, p.z + way.z); };
    await FILM.lock(true);
    const start = FILM.real(), step = 1000 / 30;
    try {
      for (let i = 0; i < N; i++) {
        FILM.restore();
        (FILM.i = i), (FILM.k = i / (N - 1));
        o.each?.(i, FILM.k);
        here.copy(at());
        all = true;
        await FILM.tick(step);
        all = false;
        around();
        const f = new VideoFrame(buf, { format: "RGBA", codedWidth: W, codedHeight: H, timestamp: Math.round((i * 1e6) / 30), duration: 33333, colorSpace: { primaries: "bt709", transfer: "iec61966-2-1", matrix: "rgb", fullRange: true } });
        d.enc.encode(f, { keyFrame: i % 15 === 0 });
        f.close();
        if (d.err) throw d.err;
        if (o.keep?.includes(i)) sheets.push([i, new ImageData(new Uint8ClampedArray(buf), W, H)]);
        const n = o.note?.();
        if (n !== undefined && n !== notes.at(-1)?.[1]) notes.push([+(i / 30).toFixed(1), n]);
        while (d.enc.encodeQueueSize > 3) await pause(4);
        await pause(0);
        if (o.stop?.(i)) break;
      }
      await d.enc.flush();
    } finally {
      for (const k of ["x", "y", "z"]) Object.defineProperty(spot, k, { configurable: true, enumerable: true, writable: true, value: own[k] });
      delete eyes.getWorldDirection;
      sight.intersectsSphere = sees;
      FILM.restore(), (FILM.cam = null);
      await FILM.rate(1);
      shot.dispose(), shot.depthTexture.dispose(), frame.dispose(), lay.dispose();
    }
    d.enc.close();
    await FILM.save(`${name}-round.take`, FILM.pack({ ...d, notes }));
    for (const [i, pic] of sheets) {
      const c = new OffscreenCanvas(W, H);
      c.getContext("2d").putImageData(pic, 0, 0);
      await FILM.save(`${name}-${i}.jpg`, await c.convertToBlob({ type: "image/jpeg", quality: 0.9 }));
    }
    return { name, pictures: d.chunks.length, real: +((FILM.real() - start) / 1000).toFixed(1), at: eye0.toArray().map((x) => +x.toFixed(2)), notes: notes.slice(0, 40) };
  };
  /**
   * The still a film opens with (<as>-round.webp), three quarters of its size. from: the second join.mjs cuts the film at;
   * its first picture comes `fade` after that (its end turns into what was before: encode.swift).
   */
  FILM.roundCut = async (name, from, { as = name, fade = 0.4, still = 400000 } = {}) => {
    const d = FILM.unpack(await (await fetch(`/film/get?name=${name}-round.take`)).arrayBuffer()), n = Math.round(from * 30) + Math.round(fade * 30);
    const pic = Object.assign(document.createElement("canvas"), { width: d.W * 0.75, height: d.H * 0.75 }), g = pic.getContext("2d", { alpha: false });
    g.imageSmoothingQuality = "high";
    let had = false;
    const dec = new VideoDecoder({ output: (f) => { if (Math.round((f.timestamp * 30) / 1e6) === n) g.drawImage(f, 0, 0, pic.width, pic.height), (had = true); f.close(); }, error: () => {} });
    dec.configure({ codec: "avc1.640033", description: d.desc, hardwareAcceleration: "prefer-hardware" });
    for (let i = Math.floor(n / 15) * 15; i <= n; i++) dec.decode(new EncodedVideoChunk({ type: d.chunks[i].type, timestamp: Math.round((i * 1e6) / 30), duration: 33333, data: d.chunks[i].b }));
    await dec.flush();
    if (!had) throw new Error(`${name}: no picture ${n}`);
    const w = await FILM.webp(pic, still);
    await FILM.save(`${as}-round.webp`, w);
    return [as, w.size];
  };
})();
