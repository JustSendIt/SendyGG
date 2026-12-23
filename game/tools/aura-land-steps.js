// Playtest steps for the Sendling auras in a land or the Playground (a --then page after aura-steps.js, same Send ID
// and Sendling): no aura at noon on the land's clock, your glow and light at night. Shots: aura-<page>-day,
// aura-<page>-night.
//   … --then /citadel --then-script game/tools/aura-land-steps.js --then /playground --then-script game/tools/aura-land-steps.js
const out = { page: location.pathname };
const name = location.pathname.replace(/\W+/g, "") || "world";
try {
  const W = await until(() => (window.meta?.player && window.meta.auras ? window.meta : null), 180000);
  if (!W) throw new Error("no world (or no auras in it)");
  const hud = await import("/js/engine/hud.js");
  // (the launch pad, if it shows over the page: its Play)
  const play = await until(() => [...document.querySelectorAll(".lp button")].find((b) => /Play in Sendy Universe/.test(b.textContent) && b.offsetParent !== null), 8000);
  if (play) await press(play), await sleep(1500);
  await until(() => W.daynight, 30000); // (a land with a sky: the same clock)
  await until(() => W.avatar.tints?.primary, 30000);
  W.engine.setQuality("high");
  await sleep(4000);
  const look = async (k, hour) => {
    W.daynight?.setClock({ hour });
    await sleep(2000);
    hud.closeSheet(true);
    out[k] = { ...W.auras.stats(), calls: W.engine.stats().scene.calls, pos: W.stats().pos, land: W.world === null };
    await shot(`aura-${name}-${k}`);
  };
  await look("day", 13);
  await look("night", 23.5);
  W.daynight?.setClock(null);
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 600);
  try { await shot(`aura-${name}-error`); } catch {}
}
return out;
