// playtest.mjs steps for using what a Sendling holds and the islands' fight stance (itemuse.js, stance.js, held.js):
// as a guest on the islands, puts hand pieces in your hands (a hammer, a wand, a ball, a guitar, a sword and a shield),
// presses Q for each and photographs its move at the peak, then G for the fight stance: the sparring buddies, a combo,
// a held swing's charged skill (Ground Slam with the hammer), a roll and the guard, and G again to put it away.
// On a phone width it taps the 🫱 and 🥊 buttons instead and reads their boxes (never over another control).
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/world --script game/tools/itemuse-steps.js --shots DIR
//                                --width 1280 --height 800   (and 390 844)
// in: a guest where there's "Explore as a guest", else a new game on this machine's practice world (its title)
const btn = (re) => [...document.querySelectorAll("button,a")].find((b) => re.test(b.textContent));
const first = await until(() => btn(/Explore as a guest|New game/), 30000);
first?.click();
if (/New game/.test(first?.textContent ?? "")) {
  const name = await until(() => document.querySelector("input.title-input"), 10000);
  if (name) (name.value = "Grip Tester"), name.dispatchEvent(new Event("input", { bubbles: true }));
  (await until(() => btn(/Let's (forge|send it)/), 10000))?.click();
}
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
if (!(await until(() => window.meta?.avatar && window.meta.itemUse && window.meta.stance, 120000))) return { noWorld: true, path: location.pathname };
const M = window.meta, av = M.avatar;
await av.ready;
// a new player's present (sendlings/present.js) plays first: skip it
for (let i = 0; i < 3; i++) {
  const skip = await until(() => btn(/Skip/), i ? 2500 : 9000);
  if (!skip) break;
  skip.click();
  await sleep(1500);
}
await until(() => M.flags.running && !document.querySelector(".fx-reveal, .modal, .dlg.open:not(.dlg-min)"), 15000);
await sleep(2500);
// a panel or a sheet that opened by itself (the daily check-in) over the world: closed, so the touch buttons take the taps
const { closePanel, panelIsOpen } = await import("/js/meta/menu.js");
for (let i = 0; i < 4 && panelIsOpen(); i++) closePanel(), await sleep(400);
const { closeSheet, isSheetOpen } = await import("/js/engine/hud.js"); // (and a side sheet: the daily check-in)
for (let i = 0; i < 4 && isSheetOpen(); i++) closeSheet(true), await sleep(400);
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
const tap = (code) => (key(code), key(code, "keyup"));
const phone = innerWidth < 700;
const out = { phone, uses: [], stance: null, buttons: null };
// close in, from the front and to the side, the HUD out of the way, so the moves read
const face = (dist = 3.8) => {
  M.cam.state.yaw = M.player.yaw - Math.PI * 0.28;
  M.cam.state.dist = dist;
  M.cam.state.pitch = 0.16;
};
const hideUi = document.createElement("style");
hideUi.textContent = "body *{visibility:hidden!important} canvas{visibility:visible!important}";
const bare = async (name) => {
  document.head.append(hideUi);
  await shot(name);
  hideUi.remove();
};

async function hold(R, L = null) {
  av.unhang("w5");
  av.unhang("w4");
  if (R) await av.hang("w5", "hand", `/models/wardrobe/${R}.glb`);
  if (L) await av.hang("w4", "handL", `/models/wardrobe/${L}.glb`, { turn: true });
  await sleep(300);
}
async function useOnce(name, R, L = null) {
  await hold(R, L);
  face();
  await sleep(200);
  const before = M.itemUse.stat.uses;
  if (phone) {
    const b = document.querySelector(".meta-use");
    if (b && !b.hidden) await press(b);
  } else tap("KeyQ");
  await until(() => av.using, 2000);
  const move = av.using?.move ?? null;
  await sleep(Math.max(60, (av.usePeak() - (av.using?.t ?? 0)) * 1000 - 40));
  await bare(`use-${name}`);
  await sleep(900);
  out.uses.push({ name, move, used: M.itemUse.stat.uses - before, code: M.player.state.use });
}

await useOnce("hammer", 26);
await useOnce("wand", 64);
await useOnce("ball", 185);
await useOnce("guitar", 217);
await useOnce("sword-and-shield", 243, 373);

if (phone) {
  const boxes = [...document.querySelectorAll(".meta-touch .meta-tbtn")].filter((b) => !b.hidden && getComputedStyle(b).display !== "none").map((b) => ({ c: b.className.replace("meta-tbtn ", ""), r: b.getBoundingClientRect() }));
  const overlaps = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r, b = boxes[j].r;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${boxes[i].c} × ${boxes[j].c}`);
    }
  out.buttons = { shown: boxes.map((b) => b.c), overlaps };
}

// --- the fight stance: a hammer in hand -------------------------------------------------------------------------------
await hold(26, 244);
face(7);
if (phone) await press(document.querySelector(".meta-stance"));
else tap("KeyG");
await until(() => M.stance.combat, 20000);
const C = M.stance.combat;
if (!C) {
  const b = document.querySelector(".meta-stance"), r = b?.getBoundingClientRect();
  const top = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { ...out, noStance: { hidden: b?.hidden, display: b && getComputedStyle(b).display, rect: r && [r.left, r.top, r.width, r.height].map(Math.round), top: top?.className ?? top?.tagName, on: M.stance.on, items: M.controls.state.items } };
}
await sleep(1200);
const foes = C.foes?.monsters?.length ?? 0;
await shot("stance-on");
// face the sparring dummy and run the combo
const sp = C.foes.monsters.find((m) => m.type === "sparring") ?? C.foes.monsters[0];
if (sp) M.player.state.yaw = Math.atan2(sp.x - M.player.pos.x, sp.z - M.player.pos.z);
await sleep(200);
face(7);
for (let i = 0; i < 3; i++) {
  key("KeyJ");
  await sleep(60);
  key("KeyJ", "keyup");
  await sleep(i === 1 ? 160 : 380);
  if (i === 1) await bare("stance-combo");
}
await sleep(700);
// a held swing: the hammer's Ground Slam
key("KeyJ");
await sleep(1100);
key("KeyJ", "keyup");
await sleep(280);
await bare("stance-slam");
await sleep(600);
tap("KeyQ"); // a roll
await sleep(500);
key("KeyF"); // the guard up
await sleep(300);
await shot("stance-guard");
key("KeyF", "keyup");
const st = C.state?.() ?? {};
out.stance = { foes, swings: st.swings, skills: st.skills, rolls: st.rolls, charges: st.charges, hp: st.hp };
await sleep(400);
if (phone) await press(document.querySelector(".meta-stance"));
else tap("KeyG");
await sleep(500);
out.stanceOff = !M.stance.on && !M.combat;
return out;
