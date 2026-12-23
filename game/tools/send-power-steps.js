// Playtest steps for the Send Power plan (gate/sendrh-connect.mjs live, meta/sendpower.js, game/meta/xp.mjs, meta/uxp.js),
// as a Send ID made by launch-steps.js (signed up, its first Sendling adopted) and then connected to a fake SendRH.com
// (game/tools/fake-sendrh.mjs), or as a guest: the HUD's Send Power meter and level, a nameplate, the Send ID panel and
// the Send Power Tower, each shot. Returns what the page knows (SendRH.com's Send Power, the server's level) and what
// the shots show. `window.SP_TAG` (set with --init, or "sp") names the shots; `window.SP_STAY` (ms) keeps the player
// standing at the Launchpad's plaza that long so another playtest's player shows on its nameplates.
//   node game/tools/playtest.mjs --title --launch --url http://localhost:4861/ --script game/tools/launch-steps.js \
//     --then http://localhost:4861/api/sendrh/connect?back=world --then-script game/tools/send-power-steps.js --shots <dir>
const tag = window.SP_TAG || "sp";
const out = { tag, steps: [] };
const log = (s) => out.steps.push(s);
const txt = (el) => (el?.innerText ?? el?.textContent ?? "").replace(/\s+/g, " ").trim() || null;
// a returning player meets the title (▶ Continue) and the launch pad (Play in Sendy Universe) first (padgate.js)
const btn = (re) => [...document.querySelectorAll("button")].find((b) => re.test(b.textContent) && b.offsetParent !== null);
const over = () => Boolean(btn(/^\s*▶?\s*Continue/) ?? btn(/Play in Sendy Universe/)); // (the pad and the title are fixed: no offsetParent of their own)
for (let i = 0; i < 90 && !(window.meta && window.meta.player && !over()); i++) {
  const go = btn(/^\s*▶?\s*Continue/) ?? btn(/Play in Sendy Universe/) ?? btn(/Explore as a guest/);
  if (go) go.scrollIntoView({ block: "center" }), await sleep(300), await press(go), await sleep(2500); // (a phone's title puts it below the fold)
  else await sleep(2000);
}
const W = await until(() => window.meta && window.meta.player && window.meta, 120000);
if (!W) return { noWorld: true, path: location.pathname };
await sleep(3000);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const { SENDRH, isGuest, loadSendrhMe } = await import("/js/engine/guest.js");
const U = await import("/js/meta/uxp.js");
const { RH } = await import("/js/sendrh/rh.js");
const menu = await import("/js/meta/menu.js");
out.guest = isGuest();
out.account = Number(RH.account || 0);
await loadSendrhMe().catch(() => null);
out.sendrh = SENDRH.me ? { linked: SENDRH.me.linked, live: SENDRH.me.live, reconnect: SENDRH.me.reconnect, points: SENDRH.me.points, sendNo: SENDRH.me.sendNo } : null;
out.level = (await until(() => U.myLevel(), out.account ? 30000 : 10)) ?? null;
await sleep(1500);

// 1. the HUD: the Send Power meter and the level by your name
const meter = await until(() => document.querySelector(".meta-power"), 20000);
out.hud = { meter: txt(meter), meterTip: meter?.getAttribute("data-tip") ?? null, title: txt(document.querySelector(".hud-title")), state: meter ? [...meter.classList].join(" ") : null };
await shot(`${tag}-hud`);
log("hud");

// 2. nameplates: stand at the Launchpad's plaza a while, where the other playtests' players stand too
await W.warp?.({ launchpad: true }, { instant: true }).catch?.(() => {});
await sleep(1500);
const stay = Number(window.SP_STAY || 0);
const t0 = Date.now();
let plates = [];
while (Date.now() - t0 < Math.max(4000, stay)) {
  await sleep(2000);
  plates = [...document.querySelectorAll(".meta-plate")].map((p) => txt(p)).filter((t) => t && /#\d+|sendrh|Lv /.test(t));
  if (plates.some((t) => /sendrh\.com/.test(t)) && Date.now() - t0 > 4000) break;
}
out.plates = plates.slice(0, 8);
await shot(`${tag}-nameplate`);
log(`nameplates: ${plates.length}`);

// 3. the Send ID panel (Menu → My Send ID & Send Power)
if (!out.guest && out.account) {
  menu.Menu.registered?.("account")?.();
  const card = await until(() => document.querySelector(".meta-me-card .meta-me-id"), 20000);
  await sleep(2500);
  out.panel = txt(document.querySelector(".meta-me-card"));
  await shot(`${tag}-sendid-panel`);
  log(card ? "send id panel" : "no send id panel");
  for (let i = 0; i < 4 && menu.panelIsOpen?.(); i++) menu.closePanel(), await sleep(400);
}

// 4. the Send Power Tower
menu.openPlace("power");
const summit = await until(() => document.querySelector(".pl-power-summit, .pl-power-sp, .need-join, .station"), 60000);
await sleep(5000);
out.tower = { summit: txt(document.querySelector(".pl-power-sp")), level: txt(document.querySelector(".pl-power-summit")), levels: txt(document.querySelector(".pl-power-rows")) };
for (let i = 0; i < 4; i++) {
  const skip = btn(/^\s*Skip\s*$/); // (the keeper's intro)
  if (!skip) break;
  await press(skip);
  await sleep(500);
}
const top = document.querySelector(".pl-power-sp")?.closest(".station") ?? document.querySelector(".pl-power-sp, .pl-power-summit");
top?.scrollIntoView({ block: "start", behavior: "instant" });
const hudH = document.querySelector("header.hud")?.getBoundingClientRect().height ?? 0;
(document.scrollingElement ?? document.documentElement).scrollBy(0, -(hudH + 12)); // (under the HUD)
for (const el of document.querySelectorAll(".pl-root, .place, main")) if (el.scrollHeight > el.clientHeight) el.scrollTop = Math.max(0, el.scrollTop - hudH - 12);
await sleep(800);
await shot(`${tag}-tower`);
log(summit ? "tower" : "no tower");
return out;
