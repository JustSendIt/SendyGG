// Playtest steps for the Sky Gondolas' cabin (meta/ski/cabin.js; the owner, 2026-12-06: "upgrade the gondola so the
// sendling fits all the way inside"): Sendlings dressed in the widest piece of every slot (a space suit's pack, a
// tree-topper hat, a sign and a flag in their hands, a pebble pet at their side; dragon wings; the owner's own look; a
// fairy), each sat in a cabin with the ski kit on and with it off, and every vertex of the rider as posed, in the
// cabin's own frame, against its inside: over its floor, under its ceiling, inside its walls (cabin.js insideAt).
// Returns { looks: [{ name, kit, all: { min, max } (m, from the grip), cross: { piece: m past } }] }: cross is empty
// when it fits. Shots: cab-<look>-<kit|bare>.png, cab-inside-first.png.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/ --script title.js --then /playground \
//     --then-script game/tools/cabin-fit-steps.js --shots <dir>
const out = { looks: [] };
if (!(await until(() => window.meta?.player && window.metaSki?.R?.gondolas?.length && window.metaSocial?.players, 240000))) return { notLoaded: true };
const THREE = await import('three');
const { CABIN, insideAt } = await import('/js/meta/ski/cabin.js');
const frames = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
for (const b of document.querySelectorAll('[aria-label="Close"]')) b.click();
const st = (await import('/js/state.js')).P;
st.settings.view = 'third';
const { wardrobeLedgerId } = await import('/js/meta/sendlings/data.js');
const look = (slots) => ({ id: 1n, tint: 3, eyeShape: 13, eyeColour: 2, worn: Array.from({ length: 16 }, (_, i) => (slots[i] ? wardrobeLedgerId(slots[i]) : 0n)) });
const LOOKS = {
  widest: { 0: 216, 3: 316, 4: 133, 5: 365, 8: 259 }, // space suit, tree topper, vote sign, summit flag, pebble pal
  wings: { 0: 128, 3: 316, 5: 338, 8: 251, 10: 376 }, // dragon wings, tree topper, trident, cloud pet, shoes
  owner: { 0: 102, 2: 209, 3: 101, 5: 338, 7: 389, 8: 251 },
  fairy: { 0: 239, 2: 222, 5: 93, 7: 389 },
};
const K = metaSki, S = K.S, g = K.R.gondolas[1];
const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), v = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const root = meta.avatar.root;
const show0 = K.rig.show.bind(K.rig);
const floor = -CABIN.floor, ceil = -CABIN.floor + CABIN.h, Din = CABIN.d * 0.985 - 0.08;
for (const [name, slots] of Object.entries(LOOKS)) {
  await metaSocial.players.setMine({ sendling: look(slots), chain: true });
  await sleep(6000);
  K.goTo(`gondola:${g.id}`);
  await until(() => S.mode === 'gondola', 5000);
  await frames(30);
  for (const kit of [true, false]) {
    K.rig.show = show0;
    if (!kit) { show0(false); K.rig.show = () => {}; }
    await frames(8);
    const c = S.cabin;
    q.setFromAxisAngle(Y, c.face).multiply(qs.setFromAxisAngle(X, c.swing ?? 0));
    m.compose(v.set(c.x, c.y, c.z), q, new THREE.Vector3(1, 1, 1));
    inv.copy(m).invert();
    root.updateWorldMatrix(true, true);
    const all = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }, cross = {};
    let n = 0;
    root.traverseVisible((o) => {
      const pos = o.isMesh && o.geometry?.attributes?.position;
      if (!pos || o.isPoints || o.isLine) return;
      o.updateWorldMatrix(true, false);
      if (o.matrixWorld.elements[13] < c.y - CABIN.floor - 1.5) return; // (the shadow on the ground under you, not worn)
      const step = Math.max(1, Math.floor(pos.count / 3000));
      for (let i = 0; i < pos.count; i += step) {
        o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        n++;
        for (const [k, x] of [[0, v.x], [1, v.y], [2, v.z]]) (all.min[k] = Math.min(all.min[k], x)), (all.max[k] = Math.max(all.max[k], x));
        const over = Math.max(floor - v.y, v.y - ceil, Math.abs(v.z) - Din, Math.abs(v.x) - insideAt(v.z));
        if (over > 0) {
          let p = o; while (p.parent && p.parent !== root && !/^hung-|Wardrobe/.test(p.name)) p = p.parent;
          const key = p.name || o.name || '?';
          cross[key] = Math.max(cross[key] ?? 0, +over.toFixed(3));
        }
      }
    });
    const r2 = (a) => a.map((x) => Math.round(x * 100) / 100);
    out.looks.push({ name, kit, mode: S.mode, verts: n, all: { min: r2(all.min), max: r2(all.max) }, cross });
    await shot(`cab-${name}-${kit ? 'kit' : 'bare'}`);
  }
  K.rig.show = show0;
  if (name === 'widest') {
    st.settings.view = 'first'; await frames(12); await shot('cab-inside-first'); st.settings.view = 'third'; await frames(8);
  }
  S.skip = true; await frames(10);
}
return out;
