// Playtest steps measuring the glare your aura puts on your own Sendling (meta/aura.js; the owner, 2026-12-06: "Reduce
// the shine glare off the sendling from the aura"). On the spot you stand, for a light and a dark Sendling, at the usual
// camera distance and close up: the Sendling's own pixels (what changes when its model is hidden: its surfaces, its
// worn pieces and any bloom off them), by day, at night with the aura off, and at night with it on. For each: their
// mean brightness, the 95th percentile, the share blown out (over 0.9) and the mean saturation. Shots: glare-<case>.
//   node game/tools/playtest.mjs --url http://localhost:PORT/world --script game/tools/aura-glare-steps.js --shots <dir>
// (or as a --then page after launch-steps.js, as the Send ID's own Sendling; its own colours come first, then a light
// and a dark one; ?tints=0 only its own)
const out = { rows: [] };
const q = new URLSearchParams(location.search);
try {
  const cont = await until(() => [...document.querySelectorAll(".title-screen button")].find((b) => /Continue|Explore as a guest/.test(b.textContent)), 8000);
  if (cont) (cont.scrollIntoView({ block: "center" }), await sleep(300), await press(cont));
  const play = await until(() => [...document.querySelectorAll(".lp button")].find((b) => /Play in Sendy Universe/.test(b.textContent) && b.offsetParent !== null), 30000);
  if (play) (await sleep(2500), play.scrollIntoView({ block: "center" }), await sleep(300), await press(play), await until(() => !document.querySelector(".lp:not([hidden])"), 15000));
  const W = await until(() => (window.meta?.player && window.meta.auras && window.meta.daynight ? window.meta : null), 180000);
  if (!W) throw new Error("no world");
  const hud = await import("/js/engine/hud.js");
  await until(() => W.avatar.model && W.avatar.tints?.primary, 30000);
  W.engine.setQuality("high");
  await sleep(3000);
  hud.closeSheet(true);
  const own = W.avatar.tints;
  const cv = W.engine.canvas;
  const grab = async () => {
    W.engine.render(0);
    const img = new Image();
    img.src = cv.toDataURL("image/png");
    await img.decode();
    const c = document.createElement("canvas");
    (c.width = img.width), (c.height = img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, c.width, c.height).data;
  };
  const measure = async () => {
    const a = await grab();
    W.avatar.model.visible = false;
    const b = await grab();
    W.avatar.model.visible = true;
    const lum = [];
    let sat = 0, hot = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) < 24) continue;
      const r = a[i] / 255, gg = a[i + 1] / 255, bl = a[i + 2] / 255, mx = Math.max(r, gg, bl), mn = Math.min(r, gg, bl);
      const L = 0.2126 * r + 0.7152 * gg + 0.0722 * bl;
      lum.push(L);
      if (L > 0.9) hot++;
      sat += mx > 0 ? (mx - mn) / mx : 0;
    }
    lum.sort((x, y) => x - y);
    const n = lum.length || 1, r3 = (v) => Math.round(v * 1000) / 1000;
    return { px: lum.length, mean: r3(lum.reduce((s, v) => s + v, 0) / n), p95: r3(lum[Math.floor(n * 0.95)] ?? 0), hot: r3(hot / n), sat: r3(sat / n) };
  };
  const looks = [["own", own], ["light", { primary: "#f4f6f0", secondary: "#ffffff", accent: "#c6f000" }], ["dark", { primary: "#262c5e", secondary: "#414a96", accent: "#00e5ff" }]].slice(0, q.get("tints") === "0" ? 1 : 3);
  const views = [["far", 8.6], ["close", 3.2]];
  for (const [lk, tints] of looks) {
    W.avatar.setTints(tints);
    for (const [vk, dist] of views) {
      // the usual view from behind and above, pulled in to `dist`
      W.controls.state.zoom = (dist - W.cam.orbit.dist) / 0.6;
      await sleep(600);
      for (const [ck, hour, on] of [["day", 13, true], ["night-off", 23.5, false], ["night-on", 23.5, true]]) {
        W.daynight.setClock({ hour });
        W.auras.on = on;
        await sleep(1500);
        const m = await measure();
        out.rows.push({ look: lk, view: vk, case: ck, ...m });
        await shot(`glare-${lk}-${vk}-${ck}`);
      }
    }
  }
  W.avatar.setTints(own);
  W.auras.on = true;
  W.daynight.setClock(null);
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 700);
}
return out;
