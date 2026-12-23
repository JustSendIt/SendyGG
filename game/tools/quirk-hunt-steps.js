// playtest.mjs steps for the Quirk Hunt (js/meta/fun/quirk-hunt.js): nothing on screen in a hunt quirk's way (the trees,
// bushes, rocks and lamps as drawn, which quirk-hunt.test.mjs can't see), no ATV on the main islands, three quirks found
// where they stand (a toast and the XP each; for a Send ID the server's record, and a claim from far off refused), and
// the Menu's Quirk Hunt card. As a guest (the title skipped) or a Send ID (signed in on a page before):
//   node game/tools/playtest.mjs --url <origin>/world --script game/tools/quirk-hunt-steps.js --shots <dir> --width 390 --height 844
// (a new browser on the title: in as a guest)
const guest = await until(() => window.meta || [...document.querySelectorAll(".title-screen button")].find((b) => /Explore as a guest/i.test(b.textContent) && b.offsetParent), 30000);
if (guest && !window.meta) await press(guest);
const W = await until(() => window.meta?.player && window.metaQuirks?.hunt && window.meta, 240000);
if (!W) return { noWorld: true };
const Q = window.metaQuirks;
await sleep(2500);
for (let i = 0; i < 6; i++) {
  const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
  if (!b) break;
  b.click();
  await sleep(400);
}
const closeAll = async () => {
  await import("/js/engine/hud.js").then((m) => m.closeSheet?.(true)).catch(() => {});
  for (const x of document.querySelectorAll(".meta-sheet .meta-x, .meta-panel-close")) x.click();
};
await closeAll();
const { HUNT } = await import("/js/meta/fun/quirk-hunt.js");
const { SIZE } = await import("/js/meta/fun/quirk-place.js");
const { P } = await import("/js/state.js");
const { rhApi, rhSignedIn } = await import("/js/sendrh/rh.js");
const out = { signedIn: rhSignedIn(), clash: Q.hunt.clash, finds: [] };

// on screen: what quirk-place.js found in a hunt spot's way (the scenery too), any bush mown under one, the ATVs
const placed = Q.list.filter((q) => HUNT.some((x) => x.kind === q.kind) && !q.id.includes(".beach.") && Q.byId.get(q.id)?.q.hunt);
out.placed = placed.length;
const m4 = new (await import("three")).Matrix4();
let mown = 0;
W.scene.traverse((o) => {
  if (!o.isInstancedMesh || !/^bush-/.test(o.name)) return;
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, m4);
    const x = m4.elements[12], z = m4.elements[14];
    if (m4.elements[0] === 0 && m4.elements[5] === 0 && placed.some((q) => Math.hypot(q.x - x, q.z - z) < (SIZE[q.kind] ?? 1.5) + 3)) mown++;
  }
});
out.mownBushes = mown;
const atvs = W.scene.getObjectByName("atvs");
out.atvsOnIslands = (atvs?.children ?? []).filter((c) => c.visible && W.layout.islandAt(c.position.x, c.position.z)).length; // (your own quad waits hidden till you ride in the Quadlands)
out.atvs = atvs?.children.length ?? null;

// three finds: warp beside each, use it (its first prompt, as E does), read the toast and the XP
const toastText = () => [...document.querySelectorAll(".toast, .toasts > *")].map((e) => e.textContent.trim()).filter(Boolean).slice(-1)[0] ?? null;
for (const kind of ["hodl", "rock", "shroom"]) {
  const x = HUNT.find((h) => h.kind === kind);
  const id = `${kind}.${x.region}.0`;
  Q.visit(Q.byId.get(id).q); // (as the card's Go does: a warp the world socket takes)
  await sleep(3500); // (the world socket hears where you are)
  const xp0 = P.xp;
  const poked = Q.poke(id);
  await sleep(1800);
  out.finds.push({ kind, poked, found: Boolean(Q.hunt.found[kind]), xp: P.xp - xp0, toast: toastText() });
  if (kind === "hodl") await shot("hunt-find");
}
out.n = Q.hunt.n;
out.total = Q.hunt.total;
if (out.signedIn) {
  // the server's record, and a claim for a quirk on another island refused
  out.server = await rhApi("meta/quirkhunt").then((r) => ({ n: r.n, kinds: r.found.map((f) => f.kind) })).catch((e) => ({ err: e.message }));
  out.far = await rhApi("meta/quirkhunt", { kind: "gong" }).then((r) => r).catch((e) => e.body ?? e.message);
  out.again = await rhApi("meta/quirkhunt", { kind: "hodl" }).then((r) => r).catch((e) => e.body ?? e.message);
}
await closeAll();
await sleep(800);
await shot("hunt-world");

// the card
await Q.openPanel();
await sleep(1200);
const card = document.querySelector(".meta-sheet, .meta-panel");
out.card = {
  title: card?.querySelector("h2, .meta-panel-title, header")?.textContent.trim() ?? null,
  count: card?.querySelector(".quirk-count")?.textContent ?? null,
  rows: card?.querySelectorAll(".quirk-row").length ?? 0,
  found: card?.querySelectorAll(".quirk-row.is-found").length ?? 0,
  go: card?.querySelectorAll(".quirk-go").length ?? 0,
  hint: card?.querySelector(".quirk-row.is-hidden small:last-child")?.textContent ?? null,
  wide: card ? Math.round(card.getBoundingClientRect().width) : null,
  overflowX: document.documentElement.scrollWidth > innerWidth,
};
await shot("hunt-card");
const list = card?.querySelector(".quirk-list");
list?.lastElementChild?.scrollIntoView({ block: "end" });
await sleep(500);
await shot("hunt-card-end");
// Menu → Quirk Hunt is listed, with the count
await closeAll();
const M = await import("/js/meta/menu.js");
(M.Menu?.toggle ?? M.toggle)();
await sleep(900);
out.menuLabel = [...document.querySelectorAll("button, a, li")].filter((b) => b.offsetParent && /Quirk Hunt/.test(b.textContent)).map((b) => b.textContent.trim().replace(/\s+/g, " ").slice(0, 80))[0] ?? null;
await shot("hunt-menu");
return out;
