// Playtest check: nothing tall stands up out of a player's head while they ski, ride a lift or sit in a Sky Gondola (the
// owner, 2026-12-06: "make sure that users never see that"). The rod they saw was the ski suit's trim round the face,
// built up to a pet's eyes read in the world's frame: as tall as the spot where the game loaded was high (ski/wear.js
// measureBody, guardWear). In this world, at night, with the owner's look (a Puff Cloud pet with eyes, a hat, a cape, a
// trident) and a second (Lizard Hat + Puff Cloud), each with a ski rig built after the look is on (as a signed-in load
// builds it) on skis and then on a board, at the ski plaza, every lodge, four trails' tops (skiing), two chairlifts and
// two Sky Gondolas:
//   fail: anything on the avatar (its pet and backdrop aside) standing more than 0.6 m over the head's top; anything
//         else thin and over 3 m tall, its top over the head, within 2 m of the player's vertical (unless you're inside
//         it: the cabin you ride in);
//   behind: the same within 2 m of the camera→player line up to 60 m on past the player (lamp posts, towers: scenery,
//         reported, not failed).
// Returns { pass, world, path, checked, fails: [...], behind: [...] }. Shots: head-<world>-<look>-<spot>.png.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/world --script <new-game or sign-in steps> \
//     --then-script game/tools/head-clear-steps.js --shots <dir>          (and again with /playground)
if (!(await until(() => window.meta?.player && window.metaSki?.R?.gondolas?.length && window.metaSocial?.players, 240000))) return { notLoaded: true };
const THREE = await import("three");
const W = window.meta, K = window.metaSki, S = K.S, av = W.avatar;
const { wardrobeLedgerId } = await import("/js/meta/sendlings/data.js");
const { createGearRig } = await import("/js/meta/ski/gear.js");
const { closePanel, panelIsOpen } = await import("/js/meta/menu.js");
const { closeSheet, isSheetOpen } = await import("/js/engine/hud.js");
const closeAll = () => {
  for (let i = 0; i < 4 && isSheetOpen(); i++) closeSheet(true);
  for (let i = 0; i < 4 && panelIsOpen(); i++) closePanel();
};
const look = (slots) => ({ id: 1n, tint: 3, eyeShape: 13, eyeColour: 2, worn: Array.from({ length: 16 }, (_, i) => (slots[i] ? wardrobeLedgerId(slots[i]) : 0n)) });
const LOOKS = { owner: { 0: 102, 2: 209, 3: 101, 5: 338, 7: 389, 8: 251 }, lizard: { 3: 205, 8: 251 } };
// the owner's ski gear (a dino suit, a santa hat), on skis and on a board
const GEAR = { v: 1, ride: "ski", skis: { style: "twin", pattern: "stripe", color: "#ffb340", color2: "#1f1238", len: 170, width: 95 }, poles: { style: "neon", color: "#ffb340" }, boots: { style: "allmtn", color: "#ffb340", color2: "#c6f000" }, suit: { style: "dino", fit: "regular", color: "#fff1a8", color2: "#1f1238", trim: "#ffb340" }, helmet: { style: "santa", color: "#f4f1ea", color2: "#1f1238", size: 1 }, goggles: { style: "wide", frame: "#ffb340", lens: "#ffb340", size: 1 } };
const out = { pass: true, world: W.world, path: location.pathname, checked: 0, fails: [], behind: [] };
W.daynight?.setClock?.({ hour: 23 });
const box = new THREE.Box3(), im = new THREE.Matrix4(), mw = new THREE.Matrix4(), v = new THREE.Vector3();
const shown = (o) => {
  for (let q = o; q; q = q.parent) if (!q.visible) return false;
  return true;
};
const under = (o, r) => {
  for (let q = o; q; q = q.parent) if (q === r) return true;
  return false;
};
const kept = (o) => {
  for (let q = o; q && q !== av.root; q = q.parent) if (/Attach_(Pet|Backdrop)/.test(q.name)) return true;
  return false;
};
const pathOf = (o) => {
  const p = [];
  for (let q = o; q && q !== W.scene && p.length < 6; q = q.parent) p.push(q.name || q.type);
  return p.reverse().join(" / ");
};
const matOf = (o) => {
  const m = [o.material].flat()[0];
  return m ? `${m.name || m.type} #${m.color?.getHexString?.() ?? "?"}` : "";
};
function scan(tag) {
  W.scene.updateMatrixWorld(true);
  const p = av.root.getWorldPosition(new THREE.Vector3());
  const hull = new THREE.Box3();
  av.root.traverse((o) => o.isMesh && /^(Tint_Primary|Sendy_Body)$/.test(o.material?.name ?? "") && shown(o) && hull.expandByObject(o));
  const head = hull.isEmpty() ? p.y + 1.6 : hull.max.y;
  const cam = W.camera.getWorldPosition(new THREE.Vector3());
  const dir = new THREE.Vector2(p.x - cam.x, p.z - cam.z);
  dir.divideScalar(dir.length() || 1);
  out.checked++;
  const each = (o, fn) => {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    if (o.isInstancedMesh) for (let k = 0; k < o.count; k++) (o.getMatrixAt(k, im), fn(box.copy(o.geometry.boundingBox).applyMatrix4(mw.multiplyMatrices(o.matrixWorld, im)), k));
    else fn(box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld), undefined);
  };
  W.scene.traverse((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints) || !o.geometry?.attributes?.position || !shown(o)) return;
    const mine = under(o, av.root);
    if (mine && kept(o)) return;
    each(o, (b, inst) => {
      if (b.isEmpty() || !Number.isFinite(b.max.y + b.min.y)) {
        if (mine) out.fails.push({ tag, what: pathOf(o), mat: matOf(o), why: "not a number" });
        return;
      }
      const row = () => ({ tag, what: pathOf(o), inst, mat: matOf(o), tall: +(b.max.y - b.min.y).toFixed(1), overHead: +(b.max.y - head).toFixed(2) });
      if (mine) {
        if (b.max.y > head + 0.6) out.fails.push({ ...row(), why: "on the avatar, over the head" });
        return;
      }
      const h = b.max.y - b.min.y, wide = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
      // (a rod, a beam, a pole: thin; a building's merged box (the Crystal Palace's, 90 m round) isn't one)
      if (h < 3 || b.max.y < head + 0.3 || wide > 4) return;
      if (b.containsPoint(v.set(p.x, p.y + 0.5, p.z))) return; // (you're inside it: the cabin)
      const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x), dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
      if (Math.hypot(dx, dz) <= 2) return void out.fails.push({ ...row(), why: "over the player", plan: +Math.hypot(dx, dz).toFixed(2) });
      const cx = (b.min.x + b.max.x) / 2 - p.x, cz = (b.min.z + b.max.z) / 2 - p.z, along = cx * dir.x + cz * dir.y;
      if (along > 0 && along < 60 && Math.abs(cx * -dir.y + cz * dir.x) - wide / 2 <= 2) out.behind.push({ ...row(), along: +along.toFixed(1) });
    });
  });
}
const trails = [...K.M.byId.keys()].filter((k) => !/park|pipe/.test(k)).slice(0, 4);
const lifts = K.M.lifts.slice(0, 2);
const key = (code, type) => (document.activeElement?.blur?.(), dispatchEvent(new KeyboardEvent(type, { code, key: code.replace("Key", "").toLowerCase(), bubbles: true })));
let rig2 = null, alive = true;
(function tick() {
  if (!alive) return;
  if (rig2) (rig2.show(true), rig2.pose(av.motion, performance.now() / 1000));
  requestAnimationFrame(tick);
})();
try {
  for (const [name, slots] of Object.entries(LOOKS)) {
    await window.metaSocial.players.setMine({ sendling: look(slots), chain: true });
    await until(() => av.hung?.w8 && av.hung?.w3, 30000);
    await sleep(1500);
    for (const ride of ["ski", "board"]) {
      // a rig built now, with the look on, here (as a signed-in load builds yours where the game comes up)
      rig2?.show(false);
      rig2?.dispose();
      rig2 = createGearRig(av);
      rig2.wear({ ...GEAR, ride });
      const at = async (tag, go, ms) => {
        closeAll();
        await go();
        await sleep(ms);
        scan(`${name}/${ride} ${tag}`);
        if (out.fails.some((f) => f.tag === `${name}/${ride} ${tag}`)) await shot(`head-${W.world}-${name}-${ride}-${tag.replace(/[^a-z0-9]+/gi, "-")}`);
      };
      await at("plaza", () => K.goTo("lodge"), 2500);
      for (const L of K.R.lodges ?? []) await at(`lodge ${L.id}`, () => K.goTo(`lodge:${L.id}`), 1500);
      for (const t of trails) await at(`ski ${t}`, async () => (K.goTo(t), await sleep(2500), key("KeyW", "keydown"), await sleep(1200), key("KeyW", "keyup")), 200);
      for (const L of lifts)
        await at(`chair ${L.id}`, async () => {
          K.goTo("lodge");
          await sleep(1500);
          W.player.place(L.board.x, L.board.y, L.board.z, W.player.yaw);
          W.bus?.emit?.("teleport", { reason: "warp", p: W.player.pos, region: "ski" });
          await sleep(800);
          K.board(L.id);
        }, 4000);
      for (const g of K.R.gondolas.slice(0, 2)) {
        await at(`gondola ${g.id}`, async () => (K.goTo(`gondola:${g.id}`), await until(() => S.mode === "gondola", 6000)), 3500);
        S.skip = true;
        await sleep(1500);
      }
      if (name === "owner" && ride === "ski") await shot(`head-${W.world}-owner-last`);
    }
  }
} catch (e) {
  out.error = String(e?.stack ?? e).slice(0, 600);
  out.pass = false;
}
alive = false;
rig2?.show(false);
rig2?.dispose();
out.pass = out.pass && out.checked > 0 && out.fails.length === 0;
// (the same lamp post seen from many spots: once each)
const seen = new Set();
out.behind = out.behind.filter((b) => !seen.has(`${b.what}#${b.inst}`) && seen.add(`${b.what}#${b.inst}`)).slice(0, 30);
return out;
