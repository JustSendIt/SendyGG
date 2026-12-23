// playtest.mjs steps: Sendy Universe's Crystal Palace world as a guest. Where you arrive (the Ascension Deck), then
// a tour: the Deck looking out, every district's gateway, inside a district, the palace's foot, and the Playground's
// Launchpad for comparison (--then /playground). At each stop it waits for the frames to settle and records draw
// calls (the median frame's and the most), triangles and frame times (p50/p95 over 3 s), with a screenshot. Returns { arrive, stops, errors }.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/world --script game/tools/universe-tour-steps.js --shots DIR
await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
[...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent))?.click();
await sleep(2500);
const want = location.pathname === "/playground" ? "playground" : "world"; // (--url …/playground tours the Playground)
if (location.pathname !== `/${want}`) (await import("/js/nav.js")).go(want, { exact: true });
const ready = await until(() => window.meta && window.meta.player && window.meta.stats && window.meta.layout, 180000);
if (!ready) return { noWorld: true, path: location.pathname };
await sleep(6000);
const W = window.meta, L = W.layout, P = W.player;
const r1 = (v) => Math.round(v * 10) / 10;
const e = W.camera.matrixWorld.elements; // (where the camera looks: -z of its matrix; fy < 0 is looking down)
const arrive = { world: W.world, kind: L.kind ?? "islands", pos: P.pos.toArray().map(r1), region: W.stats().region, camUp: r1(W.camera.position.y - P.pos.y), fy: Math.round(-e[9] * 100) / 100 };
// frame times: rAF deltas for `ms`
const frames = async (ms = 3000) => {
  const d = [], c = [];
  let last = performance.now();
  await new Promise((res) => {
    const end = last + ms;
    const step = (t) => {
      d.push(t - last);
      c.push(W.stats().frame?.calls ?? 0); // (every frame's: one frame alone swings with the loads and the shadow pass)
      last = t;
      if (t < end) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
  d.sort((a, b) => a - b);
  c.sort((a, b) => a - b);
  return { p50: r1(d[Math.floor(d.length * 0.5)] ?? 0), p95: r1(d[Math.floor(d.length * 0.95)] ?? 0), n: d.length, calls: c[c.length >> 1] ?? 0, callsMax: c[c.length - 1] ?? 0 };
};
const stops = [];
const at = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    stops.push({ name, error: String(e?.message ?? e) });
    return;
  }
  await sleep(3500);
  const s = W.stats(), f = await frames();
  stops.push({ name, tris: s.frame?.triangles, level: s.level, ...f, region: s.region, pos: s.pos, orbit: W.cam.orbit }); // (calls: the median frame's over the 3 s)
  await shot(name);
};
await at("arrive", async () => {}); // (3.5 s after the loader: the city's buildings still streaming in)
await at("arrive-settled", async () => sleep(8000)); // (and once they're in)
const place = (x, y, z, ry) => (P.place(x, y, z, ry), W.cam.snap(P));
if (L.kind === "spiral") {
  const D = L.palace.deck;
  await at("deck-north", async () => place(D.x, D.y + 0.6, D.z - 8, Math.PI));
  // each district by the Deck's own portal warp (the game's warp: the view settles back as it would for a player)
  for (const d of L.districts) await at(`gate-${d.id}`, async () => W.warp({ region: d.id }, { instant: true }));
  const fair = L.arrivals.fair;
  await at("palace-foot", async () => place(L.launchpad.x, 0.6, L.launchpad.z + 4, Math.PI));
  await at("deep-farms", async () => {
    const h = L.hearts.farms;
    place(h[0], 0.6, h[1], 0);
  });
  void fair;
} else {
  const lp = L.launchpad;
  await at("launchpad", async () => place(lp.x, 0.6, lp.z + 3, Math.PI));
}
return { arrive, stops };
