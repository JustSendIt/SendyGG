// Playtest steps for switching your aura off and on with L (meta/aura.js, controls.js "aura", world.js), signed in with
// a Sendling: the --then page after launch-steps.js (or a later --then page of the same Send ID). At night: L puts your
// glow and light out (a toast, the Settings switch follows, saved with the Send ID's progress), L brings them back; in
// a land with combat, L is still the aura (lock-on is X now); deep in the sea, L switches the dive light and the aura
// together. Shots: aura-key-<page>-on, -off, -settings, -dive.
//   node game/tools/playtest.mjs --title --launch --url http://localhost:PORT/ --script game/tools/launch-steps.js \
//     --then /world --then-script game/tools/aura-key-steps.js [--then /citadel --then-script game/tools/aura-key-steps.js]
const out = { page: location.pathname, steps: [] };
const name = location.pathname.replace(/\W+/g, "") || "world";
const log = (s) => out.steps.push(s);
const btn = (re, root = document) => [...root.querySelectorAll("button")].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const key = (code) => {
  for (const type of ["keydown", "keyup"]) dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
};
const lastToast = () => [...document.querySelectorAll("#toast-zone .toast")].at(-1)?.textContent ?? null;
try {
  // in: the title (a returning player) and the launch pad, if they show
  const cont = await until(() => btn(/Continue/, document.querySelector(".title-screen") ?? document), 8000);
  if (cont) (cont.scrollIntoView({ block: "center" }), await sleep(300), await press(cont));
  const play = await until(() => [...document.querySelectorAll(".lp button")].find((b) => /Play in Sendy Universe/.test(b.textContent) && b.offsetParent !== null), 30000);
  if (play) (await sleep(2500), play.scrollIntoView({ block: "center" }), await sleep(300), await press(play), await until(() => !document.querySelector(".lp:not([hidden])"), 15000));
  const W = await until(() => (window.meta?.player && window.meta.auras ? window.meta : null), 180000);
  if (!W) throw new Error("no world (or no auras in it)");
  const { P } = await import("/js/state.js");
  const hud = await import("/js/engine/hud.js");
  await until(() => W.avatar.tints?.primary, 30000);
  W.engine.setQuality("high"); // (the real light: a headless browser's Auto sits at its last step, no shadows)
  W.daynight?.setClock({ hour: 23.5 });
  await sleep(4000);
  hud.closeSheet(true);
  const state = () => ({ setting: P.settings.aura !== false, ...W.auras.stats(), toast: lastToast() });
  if (P.settings.aura === false) key("KeyL"), await sleep(800); // (start lit)
  out.before = state();
  await shot(`aura-key-${name}-on`);
  // L: off
  key("KeyL");
  await sleep(1200);
  out.off = state();
  await shot(`aura-key-${name}-off`);
  const saved = await fetch("/api/progress", { credentials: "same-origin" }).then((r) => r.text()).catch(() => "");
  out.off.savedOnServer = /"aura":false/.test(saved);
  // the Settings switch follows (and is the touch way)
  hud.openSheet("settings");
  const box = await until(() => [...document.querySelectorAll("label.check")].find((l) => /Your aura/.test(l.textContent))?.querySelector("input"), 10000);
  if (box) (box.scrollIntoView({ block: "center" }), await sleep(400), (out.off.switchChecked = box.checked), (out.off.switchRole = box.getAttribute("role")));
  await shot(`aura-key-${name}-settings`);
  hud.closeSheet(true);
  await sleep(600);
  // L: on again
  key("KeyL");
  await sleep(1200);
  out.on = state();
  log(`L off: ${JSON.stringify(out.off)}; L on: ${JSON.stringify(out.on)}`);
  // a land with combat: X locks on now (nothing to lock onto here: it mustn't throw), L stays the aura
  if (W.world === null) {
    key("KeyX");
    await sleep(400);
    out.landX = { setting: P.settings.aura !== false };
  }
  // deep in the sea (the islands' world): L switches the dive light and the aura together
  if (W.world !== null && W.ocean) {
    let spot = null;
    for (let i = 0; i < 64 && !spot; i++) {
      const a = (i / 64) * Math.PI * 2, x = Math.cos(a) * 380, z = Math.sin(a) * 380;
      if (W.colliders.ground(x, z, 0, 0) === -Infinity) spot = { x, z };
    }
    if (spot) {
      W.player.place(spot.x, -30, spot.z, 0);
      W.cam.snap(W.player);
      const can = await until(() => W.ocean.torch?.can, 20000);
      out.dive = { can: Boolean(can) };
      if (can) {
        await sleep(1500);
        const before = { torch: W.ocean.torch.on, aura: P.settings.aura !== false };
        key("KeyL");
        await sleep(1000);
        const first = { torch: W.ocean.torch.on, aura: P.settings.aura !== false, toast: lastToast() };
        await shot(`aura-key-${name}-dive`);
        key("KeyL");
        await sleep(1000);
        const second = { torch: W.ocean.torch.on, aura: P.settings.aura !== false, toast: lastToast() };
        Object.assign(out.dive, { before, first, second });
        if (P.settings.aura === false) key("KeyL"), await sleep(800); // (leave it lit)
      }
      log(`dive: ${JSON.stringify(out.dive)}`);
    }
  }
  W.daynight?.setClock(null);
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 700);
  try { await shot(`aura-key-${name}-error`); } catch {}
}
return out;
