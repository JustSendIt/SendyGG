// playtest.mjs steps for the Sendmas Wrap (game/meta/wearables.mjs SENDMAS: all 25 presents, on any days), as a Send ID
// just made by signup-steps.js, while the hunt runs:
//   node game/tools/playtest.mjs --url <origin>/ --title --script game/tools/signup-steps.js \
//     --then <origin>/world --then-script game/tools/sendmas-steps.js --shots <dir>
// 1. coming back gives no Sendmas Wrap (gift 1 is earned, never a welcome gift);
// 2. the wardrobe shows "🎄 Sendmas Wrap: 0/25 presents", every present that is out ringed, and how long they wait;
// 3. the Menu's hunt says the same.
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
const { RH } = await import("/js/sendrh/rh.js");
const C = await import("/js/meta/sendlings/chain.js");
const S = await import("/js/meta/sendlings/index.js");
out.account = Number(RH.account);
const api = async () => (await fetch("/api/rh/meta/wearables", { credentials: "same-origin" })).json();
const card = () => {
  const c = document.querySelector(".sl-dress .sm-card");
  return c && { line: c.querySelector(".sm-line")?.textContent, ticked: c.querySelectorAll(".sm-day.is-on").length, waiting: c.querySelectorAll(".sm-day.is-waiting").length, status: c.querySelector(".sm-status")?.textContent };
};

// 1. no welcome gift
await sleep(5000);
const first = await api();
out.before = { module: first.module, got: first.sendmas?.got, count: first.sendmas?.count, day: first.sendmas?.day, waiting: first.sendmas?.waiting };

// 2. the wardrobe's card
await S.openSendling("dress");
out.card = await until(card, 30000);
document.querySelector(".sl-dress")?.scrollIntoView({ block: "start", behavior: "instant" });
await shot("sendmas-wardrobe");

// 3. the hunt's sheet
document.querySelector(".meta-panel-close, [aria-label='Close']")?.click();
const { Menu } = await import("/js/meta/menu.js");
Menu.closePanel?.();
await sleep(800);
Menu.open?.("presents");
out.sheet = await until(() => [...document.querySelectorAll('[data-panel="presents"] p')].map((p) => p.textContent).join(" | "), 10000);
await shot("sendmas-hunt");
out.wrapHeld = (await C.wardrobeHoldings().catch(() => [])).some((x) => x.typeId === 355);
return out;
