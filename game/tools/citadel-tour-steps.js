// A playtest tour of the Sendlands (tools/playtest.mjs --script tools/citadel-tour-steps.js, the page at /citadel): the
// town, the plaza with its folk, a village in every region, the gorge, the shore and the rim; at each stop the draw
// calls, triangles, frame times (median, p95, worst of 60), the land's chunks and memory and the scenery's own counts,
// and a screenshot; then a 4 km flight out and back, its worst frames and the heap after. A guest session is enough.
const out = { stops: [] };
try {
  const guest = await until(() => !window.meta && [...document.querySelectorAll("button")].find((b) => /Explore as a guest/i.test(b.textContent)), 8000);
  if (guest) { guest.scrollIntoView({ block: "center" }); await sleep(400); await press(guest); }
  await until(() => window.meta && window.meta.landReady, 90000);
  await meta.landReady;
  const host = await until(() => meta.landHost, 60000);
  const skip = [...document.querySelectorAll("button")].find((b) => /^Skip$/.test(b.textContent.trim()));
  if (skip) skip.click();
  try { (await import("/js/engine/hud.js")).closeSheet(true); } catch {}
  host.fight.land.foes?.pause?.(true);
  host.fight.land.foes?.clear?.();
  const W = meta, geo = await import("/realm/citadel/geo.js");
  const [CX, CY] = geo.LAND.center;
  W.daynight?.setClock?.({ hour: 13.5 });
  const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const settle = async (ms = 9000) => { const end = performance.now() + ms; await sleep(600); while (performance.now() < end) { if (!W.landHook.stats().land.queued) break; await sleep(250); } await sleep(800); };
  const timing = async () => { const t = []; let last = performance.now(); for (let i = 0; i < 60; i++) { await frames(1); const n = performance.now(); t.push(n - last); last = n; } t.sort((a, b) => a - b); return { med: +t[30].toFixed(1), p95: +t[57].toFixed(1), max: +t[59].toFixed(1) }; };
  const stop = async (name, x, z, view = null) => {
    host.ctx.tp(x, z);
    await settle();
    if (view) {
      const { dx = 0, dy = 30, dz = 60, lx = x, lz = z, ly = null } = view;
      const ex = x + dx, ez = z + dz, ey = W.landGround.groundAt(ex, ez) + dy, face = Math.atan2(lx - ex, lz - ez);
      W.cam.seat({ x: ex, y: ey, z: ez, face });
      const tgtY = ly ?? W.landGround.groundAt(lx, lz) + 4, look = Math.atan2(ey - tgtY, Math.hypot(lx - ex, lz - ez));
      for (let i = 0; i < 40; i++) { W.cam.state.pitch = look; W.cam.state.yaw = face + Math.PI; await frames(1); }
    } else await frames(30);
    const t = await timing();
    const st = W.stats(), L = W.landHook.stats();
    await shot(name);
    W.cam.seat(null);
    out.stops.push({ name, at: [Math.round(x), Math.round(z)], region: geo.regionAt(x, z), calls: st.scene.calls, tris: `${Math.round(st.scene.triangles / 1000)}k`, frame: t, npcs: W.entities?.size ?? null, land: { near: L.land.near, mid: L.land.mid, mb: L.land.mb, slowest: L.land.slowestSlice }, scenery: L.scenery, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, geos: st.geometries });
  };
  await stop("00-plaza", CX, CY + 30);
  await stop("01-town-air", CX, CY + 40, { dx: 90, dy: 70, dz: 170, lx: CX, lz: CY });
  // a village in every region (the first one geo lists for it), seen from a little above
  for (const R of geo.REGIONS) {
    const v = geo.SITES.villages.find((s) => s.region === R.id) ?? geo.SITES.waystones?.find((s) => s.region === R.id);
    if (v) await stop(`r-${R.id}`, v.x + 30, v.y + 30, { dx: 60, dy: 25, dz: 70, lx: v.x, lz: v.y });
  }
  const b = geo.SITES.bridges.find((s) => s.id === "gorge-1");
  if (b) await stop("gorge-bridge", b.x + 50, b.y + 40, { dx: 30, dy: 30, dz: 50, lx: b.x, lz: b.y });
  const [sx, sz] = geo.polar(180, 3560);
  await stop("reef-shore", sx, sz, { dx: -40, dy: 20, dz: -50, lx: sx, lz: sz + 300 });
  await stop("rim-view", CX, CY + 40, { dx: 0, dy: 220, dz: -50, lx: CX, lz: CY - 3000, ly: 100 });
  // a long flight: 4 km out and back, measuring the worst frames and the heap after
  const t0 = performance.now(), worst = [];
  W.player.fly(true);
  for (let k = 0; k <= 40; k++) {
    const x = CX + 4000 * (k / 40) * Math.sin(0.6), z = CY - 4000 * (k / 40) * Math.cos(0.6);
    W.snapTo([x, W.landGround.groundAt(x, z) + 40, z]);
    const s0 = performance.now(); await frames(8); worst.push((performance.now() - s0) / 8);
  }
  out.flight = { secs: +((performance.now() - t0) / 1000).toFixed(1), avgFrame: +(worst.reduce((a, c) => a + c, 0) / worst.length).toFixed(1), worst8: +Math.max(...worst).toFixed(1), land: W.landHook.stats().land, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, geos: W.stats().geometries };
  W.player.fly(false);
} catch (e) { out.err = String(e && (e.stack || e)); }
return out;
