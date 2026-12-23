// playtest.mjs steps for the map finds (game/meta/finds.json, js/meta/finds.js), as a Send ID just made by
// signup-steps.js: three finds photographed where they stand (the town's Christmas tree, the Sendium's gate, the Send
// Spire's top), the one at the tree picked up (its reveal), a second pick-up refused, one far off refused, and the
// Map finds list. Run it at each width:
//   node game/tools/playtest.mjs --url <origin>/ --title --script game/tools/signup-steps.js \
//     --then <origin>/world --then-script game/tools/finds-steps.js --shots <dir> --width 390 --height 844
const W = await until(() => window.meta && window.meta.player && window.meta.skiReady && window.meta, 120000);
if (!W) return { noWorld: true };
await W.skiReady;
const F = await until(() => W.finds?.state?.finds?.length && W.finds, 60000);
await sleep(2000);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
// (whatever opened on arrival, the daily check-in's side sheet among them, closes)
const closeAll = async () => {
  await import("/js/engine/hud.js").then((m) => m.closeSheet?.(true)).catch(() => {});
  for (const x of document.querySelectorAll(".meta-sheet .meta-x, .meta-panel-close")) x.click();
};
await closeAll();
await sleep(600);
const { rhApi } = await import("/js/sendrh/rh.js");
const out = { finds: F?.state.finds.length ?? 0, shots: [] };
const find = (id) => F.state.finds.find((f) => f.id === id);
/** Stands `back` m from find `id` (on the islands' centre's side, or with `inside` the far side: inside a stadium's gate,
 *  not in the sea), facing it, and shoots it. */
async function visit(id, back, name, inside = false) {
  const f = find(id);
  const y = f.y ?? Math.max(0, W.mountainAt?.(f.x, f.z) ?? 0);
  const a = Math.atan2(f.x - 12, f.z + 4) + (inside ? Math.PI : 0);
  const px = f.x - Math.sin(a) * back, pz = f.z - Math.cos(a) * back;
  W.player.place(px, y + 0.2, pz, a);
  W.cam.snap?.(W.player);
  W.cam.face?.(a + Math.PI);
  await closeAll();
  await sleep(3500);
  await shot(name);
  out.shots.push(name);
  return f;
}
await visit("sendium", 7, "find-sendium", true);
await visit("golf", 7, "find-golf", true);
await visit("spire", 6, "find-spire");
await visit("xmastrees", 6, "find-xmastree");
if (!(await import("/js/sendrh/rh.js")).rhSignedIn()) return out; // (a guest sees every find; picking one up needs a Send ID)
// picked up at its spot (as E does), then refused a second time and far off
const t = find("xmastrees");
W.player.place(t.x + 1.5, (t.y ?? 0) + 0.2, t.z + 1.5, 0);
await sleep(2500);
await F.pickUp("xmastrees");
await sleep(1500);
out.picked = { got: Boolean(find("xmastrees")?.got), reveal: document.querySelector('[data-panel="find-reveal"] h3')?.textContent ?? null };
await shot("find-reveal");
const again = await rhApi("meta/wearables/find", { find: "xmastrees" }).catch((e) => ({ error: e.message, already: e.body?.already }));
out.again = again;
const far = await rhApi("meta/wearables/find", { find: "spire" }).catch((e) => ({ error: e.message, away: e.body?.away }));
out.far = far;
await F.openList();
await sleep(1200);
await shot("finds-list");
out.list = [...document.querySelectorAll('[data-panel="map-finds"] li')].map((li) => li.textContent.replace(/\s+/g, " ").trim().slice(0, 80));
return out;
