// playtest.mjs steps for the one wardrobe and the Vehicle wrap (contracts/sendlings/WEARABLES.md),
// as a Send ID just made by signup-steps.js:
//   node game/tools/playtest.mjs --url <origin>/ --title --script game/tools/signup-steps.js \
//     --then <origin>/world --then-script game/tools/wardrobe-steps.js --shots <dir>
// 1. coming back gives no Sendmas Wrap (gift 1 is earned by 25 days of play: sendmas-steps.js), so the wrap steps below
//    run only for a Send ID that holds one;
// 2. a Sendling (the free Toy Box: claimed, opened, settled by the keeper, adopted);
// 3. the one wardrobe (Menu → 👕 Wardrobe) at the Vehicle wrap slot shows the wrap; it goes on from there;
// 4. no colour picker for a Sendling (its look is its own, from its Toy Box);
// 5. on a Send Mountain Bike, the bike wears the wrap; stepped off, its own paint again;
// 6. in a Send Sky Circuit car, the car wears it.
const W = await until(() => window.meta && window.meta.player && window.meta.skiReady && window.meta, 120000);
if (!W) return { noWorld: true, path: location.pathname };
await W.skiReady;
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const out = {};
const poll = async (fn, ms, every = 1000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v || Date.now() > end) return v;
    await sleep(every);
  }
};
const { view } = await import("/js/game.js");
const { RH } = await import("/js/sendrh/rh.js");
const C = await import("/js/meta/sendlings/chain.js");
const S = await import("/js/meta/sendlings/index.js");
out.account = Number(RH.account);

// 1. no welcome gift: the wrap is earned
await sleep(5000);
const r1 = await view("WearablesViewFacet", "wearablesGiftOf", [1n, BigInt(RH.account)]);
out.giftOnArrival = Boolean(r1.got ?? r1[1]);
const holding = (await C.wardrobeHoldings()).find((x) => x.typeId === 355) ?? null;
out.wrapHeld = holding ? Number(holding.owned) : 0;

// 2. a Sendling of its own
const step = async (label, fn) => {
  const r = await fn();
  if (!r) throw new Error(`${label}: nothing happened`);
  return r;
};
let mine = await C.readMine();
if (!mine?.active) {
  if (!mine?.account?.starterClaimed) await step("claim", () => C.claimStarter());
  const ids = await poll(async () => {
    const l = await C.idsOf();
    return l.length ? l : null;
  }, 20000);
  const box = ids[0];
  let info = await C.infoOf(box);
  if (Number(info.status) === 1) await step("open", () => C.openBox(box));
  info = await poll(async () => {
    const i = await C.infoOf(box);
    return Number(i.status) === 3 ? i : null;
  }, 120000, 2000);
  if (!info) {
    await C.settleBox(box); // (past the keeper's wait, anyone may)
    info = await poll(async () => ((await C.infoOf(box)).status == 3 ? true : null), 30000);
  }
  await step("adopt", () => C.adopt(box, 0, false));
  mine = await poll(async () => {
    const m = await C.readMine();
    if (m?.active) return m;
    await C.setActive(box);
    return null;
  }, 30000, 3000);
  await S.refresh?.();
}
out.sendling = mine?.active ? String(mine.active) : null;
if (!out.sendling) return out;

// 3. the one wardrobe at the Vehicle wrap slot
await S.openSendling("dress", 9);
const putOn = await until(() => [...document.querySelectorAll(".sl-dress .meta-ward-item")].find((li) => /Sendmas Wrap/.test(li.textContent))?.querySelector("button.btn-primary"), 60000);
const dressEl = document.querySelector(".sl-dress");
dressEl?.scrollIntoView({ block: "start", behavior: "instant" });
out.wardrobe = {
  slots: [...document.querySelectorAll(".sl-dress .sl-slot")].map((s) => s.querySelector(".meta-ward-slotname")?.textContent.trim()),
  picked: document.querySelector(".sl-dress .sl-slot.is-picked .meta-ward-slotname")?.textContent.trim() ?? null,
  listHead: document.querySelector(".sl-dress .sl-listhead h4")?.textContent.trim() ?? null,
  offers: [...document.querySelectorAll(".sl-dress .meta-ward-item b")].map((b) => b.textContent),
};
await shot("wardrobe-wrap-slot");
if (putOn) await press(putOn);
out.wrapWorn = await poll(async () => ((await C.wornOf(BigInt(out.sendling)))[9] ? true : null), 60000, 1500);
await until(() => /Sendmas Wrap/.test(document.querySelector(".sl-dress .sl-slot.is-wrap")?.textContent ?? ""), 30000);
await shot("wardrobe-wrap-on");

// 4. no colours for a Sendling (its look is its own, from its Toy Box: the owner, 2026-12-05); the colour picker
//    stays only for a Send ID with no Sendling (panel.js drawAccountLook)
out.colour = { none: !document.querySelector(".sl-dress .sl-colours") };

// 5. ride a bike wearing the wrap
document.querySelector(".meta-panel-close, [aria-label='Close']")?.click();
(await import("/js/meta/menu.js")).Menu.closePanel?.();
await sleep(800);
const wrapped = () => {
  let n = 0;
  W.scene.traverse((o) => o.isMesh && /_Wrap_sendmas$/.test(o.material?.name ?? "") && o.visible && n++);
  return n;
};
const bikes = await until(() => W.bikes?.list?.().length && W.bikes, 20000);
if (bikes) {
  out.myWrap = (await import("/js/meta/wrap.js")).myWrap();
  bikes.board(0);
  await until(() => W.player.state.mount === "bike", 8000);
  await sleep(1500);
  out.bike = { mount: W.player.state.mount, wrappedMeshes: wrapped() };
  // ride clear of the rack, stop, and look at it from the side
  const key = (code, type) => dispatchEvent(new KeyboardEvent(type, { code, key: code === "KeyW" ? "w" : "s", bubbles: true }));
  key("KeyW", "keydown");
  await sleep(2200);
  key("KeyW", "keyup");
  key("KeyS", "keydown");
  await sleep(1500);
  key("KeyS", "keyup");
  await sleep(800);
  W.cam?.face?.(W.player.state.yaw + Math.PI * 0.6);
  await sleep(1500);
  await shot("bike-wrapped");
  bikes.stepOff?.() ?? bikes.leave?.();
  dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", key: "e", bubbles: true }));
  await sleep(1500);
  out.bike.afterStepOff = wrapped();
}
// 6. and a Sky Circuit car, the biggest paint there is
await W.circuitReady;
if (window.metaCircuit?.drive) {
  window.metaCircuit.drive("driftline");
  await until(() => W.player.state.mount === "car", 10000);
  await sleep(2500);
  out.car = { mount: W.player.state.mount, wrappedMeshes: wrapped() };
  await shot("car-wrapped");
}
return out;
