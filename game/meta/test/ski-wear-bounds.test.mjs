// The ski wear (public/js/meta/ski/wear.js, gear.js) never leaves the Sendling, whatever it wears and wherever it is.
// On 2026-12-06 a rod as tall as the mountain rose out of skiers' heads: the trim round the face, run up to a height
// measured from a worn pet's eyes in the world's frame (Puff Cloud's Eye_White and Blush: 181 m on Send Summit's top).
// Here the real Sendling and Sendy models stand far from the world's middle, with every eye shape and every wardrobe
// piece on (each head, face, eyes and pet piece in turn, and everything at once). The body measures the same as bare,
// and every vertex of every suit, hat, pair of goggles and boot stays near the body. Standing, skiing, on a chair and
// in a gondola, nothing of the ski kit stands over the head or off the body. The guard in dressUp takes off anything
// that would.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { BOOTS, HATS, SUITS, WEAR_REACH, dressUp, guardWear, measureBody } from "../../public/js/meta/ski/wear.js";
import { GEAR, cleanGear, defaultGear } from "../../public/js/meta/ski/resort.js";

const here = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(here, "../../public");
const glb = (file) => {
  const buf = fs.readFileSync(path.join(pub, file.replace(/^\//, "")));
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
};
const manifest = JSON.parse(fs.readFileSync(path.join(pub, "models/wardrobe/manifest.json")));
const looks = JSON.parse(fs.readFileSync(path.join(pub, "meta/sendling-looks.json")));
const ATTACH = { head: "Attach_Head", face: "Attach_Face", eyes: "Attach_Face", body: "Attach_Body", feet: "Attach_Body", hand: "Attach_Hand_R", handLeft: "Attach_Hand_L", pet: "Attach_Pet", backdrop: "Attach_Backdrop", back: "Attach_Back" };
// (the owner's look on 2026-12-06: the Puff Cloud pet, whose eyes made the rod)
const OWNER = [102, 209, 101, 338, 389, 251];

// (gear.js paints the skis' top sheets on canvases: in Node, a canvas that takes any drawing and keeps none)
const sink = () => new Proxy(function () {}, { get: (t, k) => (k === "width" || k === "height" ? 64 : sink()), set: () => true, apply: () => sink() });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => sink() }) };

let pieces = null;
/** Every wardrobe piece with art, loaded once: id -> { slot, scene }. */
async function wardrobe() {
  if (pieces) return pieces;
  pieces = new Map();
  for (const [id, it] of Object.entries(manifest.items)) if (it.file && ATTACH[it.slot]) pieces.set(Number(id), { slot: it.slot, name: it.name, scene: (await glb(it.file)).scene });
  return pieces;
}

/**
 * An avatar as avatar.js builds one (root > body > the model at its fit scale, the rig's empties, the legs, a frame for
 * the skis), standing on Send Summit's top, turned, with hang()/unhang() putting a GLB on an empty as avatar.js does
 * (in fit-/hung- groups, its scale undone).
 */
async function avatarOf(file, { at = [712, 181, 40], yaw = 0.7, scale = 0.9 } = {}) {
  const g = await glb(file);
  const root = new THREE.Group(), body = new THREE.Group(), model = g.scene, skiRig = new THREE.Group();
  root.name = "avatar";
  root.position.set(...at);
  root.rotation.y = yaw;
  model.scale.setScalar(scale);
  root.add(body);
  body.add(model, skiRig);
  const attach = {};
  for (const [slot, name] of Object.entries({ head: "Attach_Head", face: "Attach_Face", body: "Attach_Body", back: "Attach_Back", hand: "Attach_Hand_R", handL: "Attach_Hand_L", pet: "Attach_Pet", backdrop: "Attach_Backdrop" })) {
    let node = model.getObjectByName(name);
    if (!node) {
      node = new THREE.Object3D();
      node.name = name;
      (/Pet|Backdrop/.test(name) ? model : model.getObjectByName("Sendy_Body") ?? model).add(node);
    }
    attach[slot] = node;
  }
  const hung = {}, posed = new Set(), feet = { L: { pitch: 0, yaw: 0, roll: 0 }, R: { pitch: 0, yaw: 0, roll: 0 } };
  const legs = [-1, 1]
    .map((side) => {
      const node = model.getObjectByName(`Sendling_Leg_${side < 0 ? "L" : "R"}`);
      return node && { side, key: side < 0 ? "Leg_L" : "Leg_R", node, rest: node.quaternion.clone() };
    })
    .filter(Boolean);
  const av = {
    root, model, body, skiRig, legs, skiFeet: feet, attach, hung, motion: {},
    onPosed: (f) => (posed.add(f), () => posed.delete(f)),
    hang(key, slot, scene) {
      this.unhang(key);
      const node = attach[ATTACH[slot] === "Attach_Hand_L" ? "handL" : ATTACH[slot] === "Attach_Hand_R" ? "hand" : ATTACH[slot].replace("Attach_", "").toLowerCase()];
      const fit = new THREE.Group(), obj = scene.clone(true);
      fit.name = `fit-${key}`;
      obj.name = `hung-${key}`;
      obj.scale.setScalar(1 / model.scale.x);
      fit.add(obj);
      node.add(fit);
      hung[key] = obj;
      root.updateMatrixWorld(true);
      return obj;
    },
    unhang(key) {
      hung[key]?.parent?.removeFromParent();
      delete hung[key];
    },
    /** One frame, as avatar.js leaves it, then onPosed. */
    frame({ lean = 0, roll = 0, motion = {} } = {}) {
      av.motion = motion;
      body.rotation.set(lean, 0, roll);
      skiRig.rotation.x = -lean;
      root.updateMatrixWorld(true);
      for (const f of posed) f(motion, 1 / 60);
      root.updateMatrixWorld(true);
    },
  };
  root.updateMatrixWorld(true);
  return av;
}

/** A Sendling's eye shape as look.js applyEyes puts it on: the kit's lids and lashes under each eye. */
function eyesOn(av, kit, band) {
  const added = [];
  for (const side of ["L", "R"]) {
    const eye = av.model.getObjectByName(`Sendling_Eye_${side}`);
    for (const part of [band.lids, band.lashes]) {
      const src = part && kit.getObjectByName(`${part}_${side}`);
      if (!eye || !src?.isMesh) continue;
      const m = new THREE.Mesh(src.geometry, src.material);
      m.name = src.name;
      eye.add(m);
      added.push(m);
    }
  }
  av.root.updateMatrixWorld(true);
  return () => added.forEach((m) => m.removeFromParent());
}

const KEYS = ["y0", "y1", "x0", "x1", "z0", "z1", "faceLo", "faceHi", "browTop", "yA", "yB", "rimFront", "unit"];
function sameBody(F, F0, what) {
  for (const k of KEYS) assert.ok(Math.abs(F[k] - F0[k]) < 1e-5, `${what}: the body's ${k} ${F[k]} as bare (${F0[k]})`);
  assert.ok(F.box.min.distanceTo(F0.box.min) < 1e-5 && F.box.max.distanceTo(F0.box.max) < 1e-5, `${what}: the body's box as bare`);
  assert.ok(F.yB <= F.y1 && F.yA >= F.y0, `${what}: the face's opening on the body (${F.yA.toFixed(3)}..${F.yB.toFixed(3)} in ${F.y0.toFixed(3)}..${F.y1.toFixed(3)})`);
}

/** How far (m) the ski wear reaches past the body's own box; Infinity for a NaN. */
function reach(F, W) {
  let far = 0;
  const v = new THREE.Vector3();
  const walk = (o, M) => {
    o.updateMatrix();
    const Mo = M.clone().multiply(o.matrix), pos = o.isMesh && o.geometry.attributes.position;
    if (pos)
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(Mo);
        far = Number.isFinite(v.x + v.y + v.z) ? Math.max(far, F.box.distanceToPoint(v) * F.unit) : Infinity;
      }
    for (const c of o.children) walk(c, Mo);
  };
  for (const [o, parent] of W.meshes) walk(o, F.inNode(parent));
  for (const c of W.deco.children) walk(c, new THREE.Matrix4());
  return far;
}

test("ski wear measures only the Sendling: every eye shape × every head, face, eyes and pet piece (and everything at once), far up a mountain: the body, the face's opening and the helmet's rim as bare", async () => {
  const W = await wardrobe(), kit = (await glb(looks.eyeKit)).scene;
  const facey = [...W].filter(([, p]) => ["head", "face", "eyes", "pet"].includes(p.slot));
  assert.ok(facey.length > 150, `the head, face, eyes and pet pieces (${facey.length})`);
  for (const file of ["models/meta/sendling.glb", "models/Sendy.glb"]) {
    const av = await avatarOf(file), F0 = measureBody(av);
    assert.ok(F0 && F0.H > 0, `${file}: a body`);
    // (the face is on the body: the face's top under the body's top)
    assert.ok(F0.faceHi < F0.y1 && F0.faceLo > F0.y0, `${file}: the face on the body`);
    for (const band of file.includes("sendling.glb") ? looks.eyeShape.bands : [{ name: "Sendy's own" }]) {
      const off = eyesOn(av, kit, band);
      for (const [id, p] of facey) {
        av.hang("w", p.slot, p.scene);
        sameBody(measureBody(av), F0, `${file} ${band.name} eyes, ${id} ${p.name} (${p.slot})`);
        av.unhang("w");
      }
      off();
    }
    // everything at once: one piece in every slot, and the owner's look (Puff Cloud's eyes the rod's top)
    for (const ids of [OWNER, [...new Map([...W].map(([id, p]) => [p.slot, id])).values()]]) {
      ids.forEach((id, i) => W.has(id) && av.hang(`w${i}`, W.get(id).slot, W.get(id).scene));
      sameBody(measureBody(av), F0, `${file} wearing ${ids.join(",")}`);
      ids.forEach((id, i) => av.unhang(`w${i}`));
    }
  }
});

test(`every suit, hat, pair of goggles, boot and ride builds on the real Sendling and Sendy with the owner's look on, every vertex within ${WEAR_REACH} m of the body (nothing taken off by the guard)`, async () => {
  const W = await wardrobe();
  let most = { far: 0 };
  for (const file of ["models/meta/sendling.glb", "models/Sendy.glb"]) {
    const av = await avatarOf(file);
    OWNER.forEach((id, i) => W.has(id) && av.hang(`w${i}`, W.get(id).slot, W.get(id).scene));
    const F = measureBody(av);
    const kits = [];
    // (every suit, baggy, under every hat at its biggest, and in every fit; every pair of goggles at both sizes; every
    // boot on skis and on a board)
    for (const style of GEAR.suit.style) for (const helmet of GEAR.helmet.style) kits.push({ suit: { style, fit: "baggy" }, helmet: { style: helmet, size: GEAR.helmet.size[1] } });
    for (const style of GEAR.suit.style) for (const fit of GEAR.suit.fit) kits.push({ suit: { style, fit } });
    for (const style of GEAR.goggles.style) for (const size of GEAR.goggles.size.slice(0, 2)) kits.push({ goggles: { style, size } });
    for (const style of GEAR.boots.style) for (const ride of GEAR.ride) kits.push({ boots: { style }, ride });
    assert.deepEqual([Object.keys(SUITS).length, Object.keys(HATS).length + 1, Object.keys(BOOTS).length], [GEAR.suit.style.length, GEAR.helmet.style.length, GEAR.boots.style.length], "every style in the Lodge is built here");
    for (const k of kits) {
      const gear = cleanGear({ ...defaultGear(), ...k });
      const Wr = dressUp(F, gear), far = reach(F, Wr), what = `${file} ${JSON.stringify(k)}`;
      assert.equal(Wr.dropped, undefined, `${what}: nothing taken off by the guard (${JSON.stringify(Wr.dropped)})`);
      assert.ok(far < WEAR_REACH, `${what}: every vertex within ${WEAR_REACH} m of the body (${far.toFixed(3)} m)`);
      if (far > most.far) most = { far, what };
      Wr.dispose();
    }
  }
  if (process.env.WEAR_REACH_LOG) console.log("furthest real piece", most);
  // (the guard's reach has room over the furthest real piece: a dino tail)
  assert.ok(most.far < WEAR_REACH - 0.1, `the furthest piece (${most.what}: ${most.far.toFixed(3)} m) well inside the guard's ${WEAR_REACH} m`);
});

test("the guard: a face trim run up into the sky (the 2026-12-06 rod: the face's top measured 160 m up) or a vertex that isn't a number comes off before anyone sees it", async () => {
  const av = await avatarOf("models/meta/sendling.glb"), F = measureBody(av);
  // (a hooded costume's trim runs round the face's opening; a jacket's collar stays under the face, so the same bad
  // measurement leaves it where it was: nothing to take off, and nothing reaching off the body either)
  for (const style of ["dino", "shark", "unicorn", "puffer", "race", "shell"]) {
    if (!SUITS[style]) continue;
    const bad = { ...F, yB: F.y1 + 166 / F.unit };
    const Wr = dressUp(bad, cleanGear({ ...defaultGear(), suit: { style } }));
    if (Wr.collarAt) assert.ok(!Wr.dropped?.some((d) => /Tube/.test(d.name)), `${style}: a jacket's collar never follows the face up (${JSON.stringify(Wr.dropped)})`);
    else {
      assert.ok(Wr.dropped?.length > 0, `${style}: the rod taken off`);
      assert.ok(Wr.dropped.some((d) => /Tube/.test(d.name)), `${style}: it was the face's trim (${JSON.stringify(Wr.dropped)})`);
    }
    assert.ok(reach(bad, Wr) < WEAR_REACH, `${style}: nothing left reaching off the body`);
    Wr.dispose();
  }
  // a vertex that isn't a number, and a spike on a sleeve, after the build: both off, the rest kept
  const Wn = dressUp(F, cleanGear(defaultGear())), n = Wn.meshes.length + Wn.deco.children.length;
  const nan = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
  nan.geometry.attributes.position.setY(0, NaN);
  Wn.deco.add(nan);
  const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 40).translate(0, 20, 0), new THREE.MeshBasicMaterial());
  Wn.meshes.push([spike, F.arms[0]]);
  delete Wn.dropped;
  guardWear(F, Wn);
  assert.equal(Wn.dropped?.length, 2, `the NaN piece and the spike taken off (${JSON.stringify(Wn.dropped)})`);
  assert.ok(Wn.dropped.some((d) => d.far === "NaN") && Wn.dropped.some((d) => d.far > 30), "one for its NaN, one for reaching 40 m");
  assert.equal(Wn.meshes.length + Wn.deco.children.length, n, "the rest kept");
  Wn.dispose();
});

test("standing, skiing, on a chair and in a gondola, with the owner's look on and a hat put on mid-run: nothing of the ski kit over the head or off the body, and every worn piece but the pet out of sight", async () => {
  const { createGearRig } = await import("../../public/js/meta/ski/gear.js");
  const W = await wardrobe();
  const av = await avatarOf("models/meta/sendling.glb");
  OWNER.forEach((id, i) => W.has(id) && av.hang(`w${i}`, W.get(id).slot, W.get(id).scene));
  const rig = createGearRig(av);
  rig.wear(cleanGear({ ...defaultGear(), suit: { style: SUITS.dino ? "dino" : "puffer" } }));
  rig.show(true);
  av.skiRig.visible = true;
  const shown = (o) => {
    for (let q = o; q; q = q.parent) if (!q.visible) return false;
    return true;
  };
  const kept = (o) => {
    for (let q = o; q; q = q.parent) if (/Attach_(Pet|Backdrop)/.test(q.name)) return true;
    return false;
  };
  const own = (o) => {
    for (let q = o; q && q !== av.model; q = q.parent) if (!/^(Sendling|Sendy)(_|$)/.test(q.name)) return false;
    return true;
  };
  const hatId = [...W].find(([, p]) => p.slot === "head")[0];
  const poses = {
    stand: { ski: 1 },
    ski: { ski: 1, lean: 0.35, roll: 0.3 },
    air: { ski: 2 },
    chair: { ski: 4 },
    gondola: { ski: 4, cabin: true },
  };
  for (const [name, m] of Object.entries(poses)) {
    if (name === "ski") av.hang("late", "head", W.get(hatId).scene); // (your look loading in while you ski)
    rig.pose(m, 1);
    av.frame({ lean: m.lean ?? 0, roll: m.roll ?? 0, motion: m });
    // the body's own top and box in the root's frame (metres)
    const inv = av.root.matrixWorld.clone().invert(), v = new THREE.Vector3(), hull = new THREE.Box3();
    av.model.traverse((o) => o.isMesh && own(o) && /^(Tint_Primary|Sendy_Body)$/.test(o.material.name) && hull.expandByObject(o));
    hull.applyMatrix4(inv);
    let top = -Infinity, far = 0, who = "";
    av.root.traverse((o) => {
      if (!o.isMesh || !shown(o) || own(o) || kept(o)) return;
      const pos = o.geometry.attributes.position, M = inv.clone().multiply(o.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(M);
        if (!Number.isFinite(v.x + v.y + v.z)) assert.fail(`${name}: a NaN vertex in ${o.name || o.geometry.type}`);
        if (v.y - hull.max.y > top) (top = v.y - hull.max.y), (who = o.name || o.geometry.type);
        // (skis and poles reach out: 1.2 m round the body; nothing goes further)
        far = Math.max(far, hull.distanceToPoint(v));
      }
    });
    assert.ok(top < 0.45, `${name}: nothing over the head but the helmet (${top.toFixed(2)} m over its top: ${who})`);
    assert.ok(far < 1.3, `${name}: nothing further than a ski's tip from the body (${far.toFixed(2)} m)`);
    for (const [key, o] of Object.entries(av.hung)) if (!kept(o)) assert.ok(!shown(o), `${name}: ${key} out of sight while skiing`);
  }
  rig.show(false);
  for (const [key, o] of Object.entries(av.hung)) assert.ok(shown(o) || kept(o), `off the snow: ${key} back on`);
  rig.dispose();
});

test("the poles, the seated legs and the rocket pack are sized from the Sendling alone: a backdrop, a pet or a tall hat leaves them as bare", async () => {
  const { createGearRig } = await import("../../public/js/meta/ski/gear.js");
  const W = await wardrobe();
  const sizes = async (dress) => {
    const av = await avatarOf("models/meta/sendling.glb");
    dress(av);
    const rig = createGearRig(av);
    rig.wear(cleanGear(defaultGear()));
    rig.show(true);
    av.frame({ motion: { ski: 1 } });
    const b = new THREE.Box3(), at = [];
    for (const k of ["hand", "handL"]) (b.makeEmpty(), av.attach[k].traverse((o) => o.isMesh && b.expandByObject(o)), at.push(+(b.max.y - b.min.y).toFixed(4)));
    rig.dispose();
    return at;
  };
  const bare = await sizes(() => {});
  const tall = [...W].filter(([, p]) => ["backdrop", "pet", "head"].includes(p.slot));
  const dressed = await sizes((av) => tall.forEach(([id, p], i) => av.hang(`w${i}`, p.slot, p.scene)));
  assert.ok(bare[0] > 0.5, `poles in the hands (${bare})`);
  assert.deepEqual(dressed, bare, "the poles as long as bare");
});
