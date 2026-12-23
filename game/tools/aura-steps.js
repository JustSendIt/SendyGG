// Playtest steps for the Sendling auras (meta/aura.js), signed in with a Sendling: the --then page after
// launch-steps.js (a new Send ID that has just adopted its first Sendling and warped to the Day Care's door). ▶ Continue
// on the title and Play on the launch pad, then in Sendy Universe: no aura by day, fading in at dusk, your glow and
// light at night, two other players' glows and pools of light beside you, Low quality's pool under you, the Settings
// checkbox off and on again (saved with the Send ID's progress), and the draw calls with the auras on and off, on the
// Ascension Deck too.
// Shots: aura-day, aura-dusk, aura-night, aura-others, aura-low, aura-settings, aura-deck-night.
//   node game/tools/playtest.mjs --title --launch --url http://localhost:PORT/ --script game/tools/launch-steps.js \
//     --then /world --then-script game/tools/aura-steps.js --shots <dir> [--width 390 --height 844]
const out = { steps: [] };
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll("button")].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const frames = (n) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
try {
  // in: the title (a returning player), then the launch pad
  const cont = await until(() => btn(/Continue/, document.querySelector(".title-screen") ?? document), 30000);
  if (cont) {
    cont.scrollIntoView({ block: "center" });
    await sleep(300);
    await press(cont);
  }
  const play = await until(() => btn(/Play in Sendy Universe/), 90000);
  if (play) {
    await sleep(2500);
    play.scrollIntoView({ block: "center" });
    await sleep(300);
    await press(play);
    await until(() => !document.querySelector(".lp"), 15000);
  }
  const W = await until(() => (window.meta?.player && window.meta.auras && window.meta.daynight ? window.meta : null), 120000);
  if (!W) throw new Error("no world (or no auras in it)");
  const { P } = await import("/js/state.js");
  // the Sendling you play as, dressed in its tint pack
  const looks = await (await fetch("/meta/sendling-looks.json")).json();
  await until(() => W.avatar.tints?.primary, 30000);
  const t = W.avatar.tints;
  const pack = looks.tintPacks.find((p) => p.Tint_Primary?.toLowerCase() === String(t?.primary).toLowerCase());
  out.sendling = { tints: t, pack: pack?.name ?? null, account: P.rh?.account ?? P.account ?? null };
  log(`playing as a Sendling in ${out.sendling.pack ?? "its own colours"}`);
  await sleep(3000);

  const hud = await import("/js/engine/hud.js");
  hud.closeSheet(true); // (the day's check-in opens by itself)
  const calls = async () => {
    let n = 0;
    for (let i = 0; i < 5; i++) await frames(1), (n += W.engine.stats().scene.calls);
    return Math.round(n / 5);
  };
  // what the auras cost here: the draw calls with them and without, taken in turn where you stand (the stream moves on)
  const cost = async () => {
    const on = [], off = [];
    for (let i = 0; i < 3; i++) {
      W.auras.on = false;
      await sleep(500);
      off.push(await calls());
      W.auras.on = true;
      await sleep(500);
      on.push(await calls());
    }
    const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
    return { on: avg(on), off: avg(off), level: W.engine.level, shadow: W.engine.stats().shadow };
  };
  // High: the shadow map on, so your real light (Auto in a headless browser's software GL sits at its last step)
  W.engine.setQuality("high");
  await sleep(1500);
  const look = async (name, hour) => {
    W.daynight.setClock({ hour });
    await sleep(1800);
    hud.closeSheet(true);
    const row = { hour, at: W.stats().pos, region: W.stats().region, calls: await calls(), aura: W.auras.stats(), level: W.engine.level, step: W.engine.stats().step };
    await shot(name);
    log(`${name}: ${JSON.stringify(row)}`);
    return row;
  };
  out.day = await look("aura-day", 13); // (none: the auras show only in the dark)
  out.dusk = await look("aura-dusk", 16.4); // (the sun just down: fading in)
  out.night = await look("aura-night", 23.5);

  // two more players beside you, in front of the camera (one far past the light's reach: its own glow and pool only)
  const p = W.player.pos, c = W.camera.position;
  const fx = (p.x - c.x) / (Math.hypot(p.x - c.x, p.z - c.z) || 1), fz = (p.z - c.z) / (Math.hypot(p.x - c.x, p.z - c.z) || 1);
  const at = (f, r) => [p.x + fx * f - fz * r, p.y, p.z + fz * f + fx * r];
  W.entities.add("p:aura-a", { kind: "player", name: "@glowpink", sub: "", colors: { primary: "#ff2bd6", secondary: "#ff9ce9", accent: "#9ee81f" }, p: at(3, 2.6), ry: Math.PI });
  W.entities.add("p:aura-b", { kind: "player", name: "@glowcyan", sub: "", colors: { primary: "#262c5e", secondary: "#414a96", accent: "#00e5ff" }, p: at(5, -2.8), ry: Math.PI });
  await sleep(2500);
  out.others = await look("aura-others", 23.5);
  out.others.cost = await cost();
  log(`cost here (High, night, you and two others): ${JSON.stringify(out.others.cost)}`);

  // Low quality: no shadow map, so no light; the pool of light under you instead
  W.engine.setQuality("low");
  await sleep(1500);
  out.low = await look("aura-low", 23.5);
  W.engine.setQuality(P.settings.gfx ?? "auto");
  await sleep(1500);
  // a phone on Auto that lags (perf.js's forced slowdown): the ladder steps down to no shadows, and the aura with it
  if (matchMedia("(pointer: coarse)").matches && !W.engine.pinned) {
    const { perfDebug } = await import("/js/meta/perf.js");
    out.ladder = { from: W.engine.stats().step, litBefore: W.auras.lit };
    perfDebug.lag = 40; // (ms a million pixels: frames late, but under the 250 ms the handler takes for a pause)
    await until(() => W.engine.stats().shadow === 0, 30000);
    perfDebug.lag = 0;
    out.ladder.to = W.engine.stats().step;
    out.ladder.litAfter = W.auras.lit;
    await sleep(600);
    out.ladder.aura = W.auras.stats();
    await shot("aura-phone-ladder");
    log(`phone ladder: ${JSON.stringify(out.ladder)}`);
  }

  // Settings → Graphics → Your aura (L): off (and saved), then on again
  hud.openSheet("settings");
  const box = await until(() => [...document.querySelectorAll("label.check")].find((l) => /Your aura/.test(l.textContent))?.querySelector("input"), 10000);
  if (!box) throw new Error("no 'Your aura' switch in Settings");
  box.scrollIntoView({ block: "center" });
  await sleep(400);
  await shot("aura-settings");
  out.checkboxOn = box.checked;
  await press(box);
  await sleep(1500);
  const saved = await fetch("/api/progress", { credentials: "same-origin" }).then((r) => r.text()).catch(() => "");
  out.off = { checked: box.checked, setting: P.settings.aura, on: W.auras.on, lit: W.auras.lit, savedOnServer: /"aura":false/.test(saved) };
  hud.closeSheet(true);
  await sleep(800);
  out.off.calls = await calls();
  out.off.glows = W.auras.stats().glows;
  log(`off: ${JSON.stringify(out.off)}`);
  hud.openSheet("settings");
  const box2 = await until(() => [...document.querySelectorAll("label.check")].find((l) => /Your aura/.test(l.textContent))?.querySelector("input"), 10000);
  box2.scrollIntoView({ block: "center" });
  await sleep(300);
  await press(box2);
  await sleep(800);
  out.backOn = { checked: box2.checked, setting: P.settings.aura, on: W.auras.on, lit: W.auras.lit };
  hud.closeSheet(true);
  await sleep(800);
  log(`back on: ${JSON.stringify(out.backOn)}`);

  // the Ascension Deck (Sendy Universe's arrival, the busiest view): the draw calls with the auras on and off
  W.entities.remove("p:aura-a");
  W.entities.remove("p:aura-b");
  if (W.layout.palace?.deck) {
    W.engine.setQuality("high");
    await W.warp({}, { instant: true }); // (home: the Ascension Deck, where you arrive)
    await sleep(5000);
    out.deck = await look("aura-deck-night", 23.5);
    out.deck.cost = await cost();
    log(`deck (High, night): ${JSON.stringify(out.deck.cost)}`);
    W.engine.setQuality(P.settings.gfx ?? "auto");
  }
  W.daynight.setClock(null);
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 800);
  try { await shot("aura-error"); } catch {}
}
return out;
