// Playtest steps for the launch pad's Sendling card (meta/sendlings/launch.js, social/wardrobe.js turntable): the card
// dressed in real loadouts (every slot at once, a cape, wings, a hat, a held toy, a trail, a pet, shoes; the owner's
// report of 2026-12-05: a huge "drag to turn" over the pedestal, flat shards behind the Sendling), each one checked:
//   - the hint is one line, under the stage, never over the Sendling or its pedestal
//   - every piece stays inside the card's frame (every vertex, projected through the turntable's camera at 24 turns,
//     twice round, about 3 s), its pet too: it stands by the Sendling on the card (pets/companion.js), never on its head
//   - the Sendling fills 90% of the box (the owner, 2026-12-06), centred: its drawn bounds over those turns together
//     (the card frames the outline it sweeps over the whole turn: wide wings are widest between the quarter turns; and
//     over time, after it settles: it takes the outline again as sparks drift and a pet hops, wardrobe.js, so one
//     moment of drifting embers fills less of it than all of them)
//     (a one-sided piece, a trident in one hand, sits off centre at a turn; the whole turn is centred)
//   - no mesh draws as a stray flat plane: a skinned piece whose vertices land far from the body it's worn on
// As a guest by default (the card dresses any look: no piece needs owning to be drawn); after launch-steps.js it runs on
// a signed-in owner's pad the same way. Shots: card-<loadout>.png. Returns { loadouts: [{ name, ok, hint, frame, stray }] }.
//   node game/tools/playtest.mjs --title --launch --url http://127.0.0.1:4877/world --script game/tools/pad-card-steps.js \
//     --shots <dir> [--width 390 --height 844]
const out = { loadouts: [], steps: [] };
const guest = await until(() => document.querySelector('.title-guest') || document.querySelector('.lp .lp-turn'), 90000);
if (guest?.classList?.contains('title-guest')) guest.click();
const card = await until(() => document.querySelector('.lp .lp-turn'), 90000);
if (!card) return { error: 'no launch pad card' };
const tt = await until(() => card.metaTurntable?.avatar && card.metaTurntable, 30000);
await tt.avatar.ready;
const THREE = await import('three');
const { wardrobeLedgerId } = await import('/js/meta/sendlings/data.js');
// the sixteen slots (sendlings/data.js): 0 body, 1 face, 2 eyes, 3 head, 4 left hand, 5 right hand, 6 back, 7 trail, 8 pet, 9 wrap, 10 feet
// (the named looks as the chain read gives them in the app, BigInts; the sweep's as the server's JSON does, strings)
const look = (slots, asText = false, more = {}) => ({ id: asText ? '1' : 1n, tint: 3, eyeShape: 13, eyeColour: 2, ...more, worn: Array.from({ length: 16 }, (_, i) => (slots[i] ? (asText ? String(wardrobeLedgerId(slots[i])) : wardrobeLedgerId(slots[i])) : asText ? '0' : 0n)) });
out.own = card.closest('.lp')?.querySelector('.lp-who b')?.textContent ?? null; // (whose card: a signed-in owner's Sendling, or Sendy's own look)
const LOADOUTS = {
  owner: { 0: 102, 2: 209, 3: 101, 5: 338, 7: 389, 8: 251 }, // the report: witch cape, eyes, witch hat, trident, Falling Leaves, cloud pet
  wings: { 0: 128, 3: 101, 4: 103, 8: 221, 10: 376 },
  fairy: { 0: 239, 2: 222, 5: 93, 7: 389 },
  tidal: { 0: 335, 1: 266, 2: 275, 3: 101, 4: 103, 5: 338, 7: 389, 8: 251, 10: 380 }, // every slot it can fill
  eyes: { 2: 53, 3: 101 },
};
// each element's whole set worn at once (element e's piece for slot k is type 390 + 11e + k, slots 0–10 in order), at
// the top gear tier of each branch, through the eye shapes and tints (sendling-looks.json bands: each its lowest roll)
const EYE_ROLLS = [0, 2, 6, 13, 25, 38, 62, 75, 87, 94, 98];
const MORE = {};
for (let e = 0; e < 6; e++) for (const style of [0, 1]) {
  const name = `element${e}-${style}`;
  LOADOUTS[name] = Object.fromEntries(Array.from({ length: 11 }, (_, k) => [k, 390 + 11 * e + k]));
  MORE[name] = { element: e, gear: 9, style, eyeShape: EYE_ROLLS[(e * 2 + style) % EYE_ROLLS.length], tint: (e * 2 + style) % 8 };
}
const box = new THREE.Box3(), v = new THREE.Vector3(), body = new THREE.Box3(), copy = new THREE.Matrix4(), copyAt = new THREE.Matrix4();
// each vertex of a mesh where it is drawn (world space; a skinned one as its bones pose it; an instanced mesh, an
// element piece's flames and sparks, once per copy where its matrix puts it: never its bare unit shape, never a cached box)
const eachDrawn = (o, fn) => {
  const pos = o.isMesh && o.geometry.attributes.position;
  if (!pos) return;
  for (let c = 0, n = o.isInstancedMesh ? o.count : 1; c < n; c++) {
    if (o.isInstancedMesh) copyAt.multiplyMatrices(o.matrixWorld, (o.getMatrixAt(c, copy), copy));
    for (let i = 0; i < pos.count; i++) fn(o.getVertexPosition(i, v).applyMatrix4(o.isInstancedMesh ? copyAt : o.matrixWorld));
  }
};
const drawnBox = (root, out = new THREE.Box3()) => (out.makeEmpty(), root.traverseVisible((o) => eachDrawn(o, (p) => out.expandByPoint(p))), out);
// what the card shows: the model, what it wears, and its pet standing by it (on the avatar's root, beside the model)
const shown = (av, fn) => {
  av.model?.traverseVisible(fn);
  for (const o of av.root.children) if (o.name === 'pet' && o.visible) o.traverseVisible(fn);
};
const rectOf = (el) => el.getBoundingClientRect();
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
for (const [name, slots] of Object.entries(LOADOUTS)) {
  await tt.dress({ sendling: look(slots, false, MORE[name]) });
  await sleep(3000); // (its pieces load, the trail streams round, the card settles: wardrobe.js takes its outline again till 1.8 s)
  const av = tt.avatar, cam = tt.camera;
  av.root.updateWorldMatrix(true, true);
  // the body alone: the model's own meshes, not what hangs on it
  body.makeEmpty();
  const hungOf = (o) => { for (let p = o; p; p = p.parent) if (/^hung-/.test(p.name)) return p.name; return null; };
  av.model?.traverse((o) => o.isMesh && o.visible && !hungOf(o) && body.expandByObject(o, true));
  const size = body.getSize(new THREE.Vector3()), mid = body.getCenter(new THREE.Vector3());
  const reach = Math.max(size.x, size.y, size.z);
  // every mesh hung on it: its vertices as drawn (skinned), how far they reach from the body, and how flat it is
  const stray = [];
  let all = new THREE.Box3().makeEmpty();
  av.root.traverseVisible((o) => {
    if (!o.isMesh) return;
    box.makeEmpty();
    eachDrawn(o, (p) => box.expandByPoint(p));
    if (box.isEmpty()) return;
    all.union(box);
    const s = box.getSize(new THREE.Vector3()), far = box.distanceToPoint(mid);
    const flat = Math.min(s.x, s.y, s.z) < 0.02 * Math.max(s.x, s.y, s.z) && Math.max(s.x, s.y, s.z) > 0.35 * reach;
    const out = Math.max(box.max.x - body.max.x, body.min.x - box.min.x, box.max.y - body.max.y, body.min.y - box.min.y, box.max.z - body.max.z, body.min.z - box.min.z);
    if (out > 0.9 * reach || (flat && out > 0.25 * reach)) stray.push({ mesh: o.name || '?', hang: hungOf(o) ?? '(the body)', skinned: Boolean(o.isSkinnedMesh), size: [s.x, s.y, s.z].map((x) => +x.toFixed(2)), out: +out.toFixed(2), flat });
  });
  // its bounding box's corners through the camera (for the record: a box's corners reach past a round body)
  let ndc = { minX: 9, maxX: -9, minY: 9, maxY: -9 };
  for (const x of [all.min.x, all.max.x]) for (const y of [all.min.y, all.max.y]) for (const z of [all.min.z, all.max.z]) {
    v.set(x, y, z).project(cam);
    ndc = { minX: Math.min(ndc.minX, v.x), maxX: Math.max(ndc.maxX, v.x), minY: Math.min(ndc.minY, v.y), maxY: Math.max(ndc.maxY, v.y) };
  }
  const boxInFrame = ndc.minX > -1.02 && ndc.maxX < 1.02 && ndc.minY > -1.02 && ndc.maxY < 1.02;
  // the fill: every vertex drawn, its pet's too, through the camera at 24 turns twice round, together: the share of
  // the box it takes, and how far off centre it sits
  let e = { x0: 9, x1: -9, y0: 9, y1: -9 };
  for (const y of Array.from({ length: 48 }, (_, k) => (k * Math.PI) / 12)) {
    tt.hold(y);
    await sleep(60);
    av.root.updateWorldMatrix(true, true);
    shown(av, (o) =>
      eachDrawn(o, (p) => {
        p.project(cam);
        if (p.x < e.x0) e.x0 = p.x;
        if (p.x > e.x1) e.x1 = p.x;
        if (p.y < e.y0) e.y0 = p.y;
        if (p.y > e.y1) e.y1 = p.y;
      }),
    );
  }
  const petUp = av.pet?.riding ?? null; // (on the card it stands by you: never up on your head)
  tt.hold(null);
  const fill = Math.max(e.x1 - e.x0, e.y1 - e.y0) / 2, off = Math.max(Math.abs((e.x0 + e.x1) / 2), Math.abs((e.y0 + e.y1) / 2));
  const inFrame = e.x0 > -1 && e.x1 < 1 && e.y0 > -1 && e.y1 < 1, filled = fill > 0.85 && fill < 0.95 && off < 0.08;
  // the hint: one line, under the stage
  const hint = card.querySelector('.meta-turn-hint'), canvas = card.querySelector('canvas');
  const hr = rectOf(hint), cr = rectOf(canvas), lh = parseFloat(getComputedStyle(hint).lineHeight) || parseFloat(getComputedStyle(hint).fontSize) * 1.3;
  const hintOk = { lines: hint.getClientRects().length, oneLine: hr.height < lh * 1.6 + 8, below: hr.top >= cr.bottom - 0.5, overStage: meets(hr, cr), font: getComputedStyle(hint).fontFamily.split(',')[0], px: parseFloat(getComputedStyle(hint).fontSize) };
  const ok = hintOk.oneLine && hintOk.below && !hintOk.overStage && inFrame && filled && !stray.length && !petUp;
  out.loadouts.push({ name, ok, hint: hintOk, frame: { inFrame, boxInFrame, fill: +fill.toFixed(3), off: +off.toFixed(3), turn: Object.fromEntries(Object.entries(e).map(([k, x]) => [k, +x.toFixed(2)])), ndc: Object.fromEntries(Object.entries(ndc).map(([k, x]) => [k, +x.toFixed(2)])) }, stray, ...(petUp ? { petUp } : {}) });
  card.scrollIntoView({ block: 'center' });
  await shot(`card-${name}-${innerWidth}`);
}
// the model: the Sendling's own (models/meta/sendling.glb), never Sendy's rocket (his fins drew as flat shards
// behind it, every piece hung on spots made for his body; an avatar made before the manifest loaded)
const model = tt.avatar.model;
out.model = { sendling: Boolean(model?.getObjectByName('Sendling_Body')), sendyFins: (() => { let n = 0; model?.traverse((o) => /^Sendy_Fin/.test(o.name) && n++); return n; })() };

// every wardrobe piece there is, worn and drawn (the owner, 2026-12-05: "make sure all wearables on sendlings show up
// properly all the time"): a round wears the next type of every slot at once; each piece must hang, show, be a
// sensible size and sit by its anchor, inside the frame. At desktop width (the drawing is the same at every width).
if (innerWidth >= 700) {
  const man = await (await fetch('/models/wardrobe/manifest.json')).json();
  const SLOT = { body: 0, face: 1, eyes: 2, head: 3, handLeft: 4, hand: 5, back: 6, pet: 8, feet: 10 };
  const bySlot = {};
  // (an element set's piece has no file: it is built to fit, and swept the same)
  for (const [id, it] of Object.entries(man.items)) if ((it.file || it.element) && SLOT[it.slot] != null) (bySlot[it.slot] ??= []).push(Number(id));
  const rounds = Math.max(...Object.values(bySlot).map((a) => a.length));
  // (then the element sets' pieces again at the top gear tier of each branch: what a tier adds must fit as well)
  const extra = [];
  for (let e = 0; e < 6; e++) for (const style of [0, 1]) extra.push({ e, style });
  const bad = [];
  let pieces = 0;
  for (let r = 0; r < rounds + extra.length; r++) {
    const slots = {};
    let more = {};
    if (r < rounds) for (const [slot, ids] of Object.entries(bySlot)) if (ids[r] != null) slots[SLOT[slot]] = ids[r];
    if (r >= rounds) {
      const { e, style } = extra[r - rounds];
      for (const k of Object.values(SLOT)) slots[k] = 390 + 11 * e + k;
      more = { element: e, gear: 9, style };
    }
    // (a two-handed toy fills both hands: no left-hand one with it)
    if (slots[5] && man.items[slots[5]]?.slots?.length > 1) delete slots[4];
    const want = Object.keys(slots).length;
    await tt.dress({ sendling: look(slots, true, more) });
    const av = tt.avatar;
    await until(() => Object.keys(av.hung).filter((k) => /^w\d/.test(k)).length >= want, 8000);
    await sleep(150);
    av.root.updateWorldMatrix(true, true);
    body.makeEmpty();
    const hungOf = (o) => { for (let p = o; p; p = p.parent) if (/^hung-/.test(p.name)) return p.name; return null; };
    av.model.traverse((o) => o.isMesh && o.visible && !hungOf(o) && body.expandByObject(o, true));
    const near = body.clone().expandByScalar(0.6);
    for (const [slot, type] of Object.entries(slots)) {
      pieces++;
      const obj = av.hung[`w${slot}`] ?? (slot === '5' ? av.hung.w4 : null); // (a two-handed toy hangs once, as the left hand's)
      const name = `${type} ${man.items[type]?.name} (${man.items[type]?.slot})`;
      if (!obj) { bad.push({ piece: name, why: 'not hung' }); continue; }
      // (shoes ride the legs: their two halves move from where they hung onto the legs, avatar.js onLimbs)
      const parts = slot === '10' ? [] : [obj];
      if (slot === '10') av.model.traverse((o) => /_Leg_[LR]$/.test(o.name) && !/^Sendling_/.test(o.name) && parts.push(o));
      box.makeEmpty();
      let meshes = 0;
      for (const p of parts) (box.union(drawnBox(p)), p.traverse((o) => o.isMesh && o.visible && meshes++));
      const sz = box.getSize(new THREE.Vector3()), big = Math.max(sz.x, sz.y, sz.z);
      const anchor = (parts[0]?.parent ?? obj.parent).getWorldPosition(new THREE.Vector3()), far = box.isEmpty() ? 99 : box.distanceToPoint(anchor);
      const why = !meshes ? 'nothing visible' : big < 0.04 ? `tiny (${big.toFixed(3)} m)` : big > 2.6 ? `huge (${big.toFixed(2)} m)` : far > (slot === '8' ? 1.4 : 0.9) ? `${far.toFixed(2)} m from its anchor` : slot !== '8' && !near.intersectsBox(box) ? 'off the body' : null;
      if (why) bad.push({ piece: name, why });
    }
    if (bad.length && bad.at(-1).round == null) { for (const b of bad) b.round ??= r; await shot(`sweep-${r}`); }
  }
  out.sweep = { rounds: rounds + extra.length, pieces, bad };
}
out.ok = out.loadouts.every((l) => l.ok) && out.model.sendling && !out.model.sendyFins && !(out.sweep?.bad.length);
return out;
