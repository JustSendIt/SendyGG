// The ski wear (public/js/meta/ski/wear.js) on a made-up Sendling: an egg of a body with eyes, brows and a mouth on its
// front, a crest on top, a fin down its back, arms with hands and legs with feet. Every suit, hat and pair of goggles
// in the Lodge (resort.js GEAR) builds on it; the suit sits outside the body and leaves the face open, a hat comes down
// no lower than its rim, the crest tucks under a helmet and comes back, and the Lodge keeps every new style.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { BOOTS, HATS, SUITS, dressUp, measureBody, tuckCrest } from "../../public/js/meta/ski/wear.js";
import { GEAR, GEAR_NAMES, cleanGear, defaultGear } from "../../public/js/meta/ski/resort.js";

const named = (name) => Object.assign(new THREE.MeshStandardMaterial(), { name });
function sendling() {
  const root = new THREE.Group(), model = new THREE.Group(), body = new THREE.Group();
  model.name = "Sendling";
  body.name = "Sendling_Body";
  root.add(model);
  model.add(body);
  const add = (parent, name, geo, mat, [x, y, z] = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, named(mat));
    m.name = name;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  // the body: an egg 1.25 m tall from 0.34 up, the face toward +z
  const egg = new THREE.SphereGeometry(0.54, 40, 28);
  egg.scale(1, 1.16, 1);
  egg.translate(0, 0.965, 0);
  // (the crest grows where the body's surface stops at the top)
  const pos = egg.attributes.position, keep = [];
  const idx = egg.index.array;
  for (let t = 0; t < idx.length; t += 3) if (![0, 1, 2].every((k) => pos.getY(idx[t + k]) > 1.58)) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  egg.setIndex(keep);
  add(body, "Sendling_Body001", egg, "Tint_Primary");
  const crest = new THREE.ConeGeometry(0.12, 0.25, 12);
  crest.translate(0, 1.68, 0);
  add(body, "Sendling_Body001_1", crest, "Tint_Accent");
  const fin = new THREE.BoxGeometry(0.05, 0.4, 0.15);
  fin.translate(0, 0.7, -0.6);
  add(body, "Sendling_Body001_2", fin, "Tint_Secondary");
  for (const sx of [-1, 1]) {
    add(body, `Sendling_Eye_${sx < 0 ? "L" : "R"}`, new THREE.SphereGeometry(0.2, 12, 10), "Eye_White", [sx * 0.24, 1.04, 0.36]);
    add(body, `Sendling_Brow_${sx < 0 ? "L" : "R"}`, new THREE.BoxGeometry(0.18, 0.04, 0.04), "Sendling_Dark", [sx * 0.25, 1.32, 0.4]);
    const sh = new THREE.Object3D();
    sh.name = `Sendling_Shoulder_${sx < 0 ? "L" : "R"}`;
    sh.position.set(sx * 0.44, 0.88, 0);
    body.add(sh);
    const arm = new THREE.CapsuleGeometry(0.08, 0.3, 4, 10);
    arm.rotateZ(Math.PI / 2);
    add(sh, `Sendling_Arm_${sx < 0 ? "L" : "R"}`, arm, "Tint_Primary", [sx * 0.21, 0, 0]);
    add(sh, `Sendling_Hand_${sx < 0 ? "L" : "R"}`, new THREE.SphereGeometry(0.11, 12, 10), "Tint_Secondary", [sx * 0.42, 0, 0]);
    const leg = new THREE.Group();
    leg.name = `Sendling_Leg_${sx < 0 ? "L" : "R"}`;
    leg.position.set(sx * 0.2, 0.41, 0);
    body.add(leg);
    const shin = new THREE.CylinderGeometry(0.1, 0.1, 0.3, 12);
    shin.translate(0, -0.12, 0);
    add(leg, `${leg.name}_1`, shin, "Tint_Secondary");
    const foot = new THREE.SphereGeometry(0.13, 12, 8);
    foot.scale(1, 0.7, 1.4);
    foot.translate(0, -0.33, 0.04);
    add(leg, `${leg.name}_2`, foot, "Tint_Accent");
  }
  const mouth = new THREE.SphereGeometry(0.16, 12, 8);
  mouth.scale(1.4, 0.8, 0.5);
  add(body, "Sendling_Body001_5", mouth, "Sendling_MouthInner", [0, 0.62, 0.42]);
  root.updateMatrixWorld(true);
  return { root, model };
}
const pick = (o, k) => cleanGear({ ...defaultGear(), ...o });

test("ski wear: the body measured: its height, the face's opening round the eyes and mouth (not round the back), a helmet's rim just over the brows", () => {
  const F = measureBody(sendling());
  assert.ok(F, "a body to fit");
  assert.ok(Math.abs(F.H - 1.25) < 0.03, `${F.H.toFixed(2)} m tall`);
  for (const y of [0.62, 0.9, 1.04, 1.2]) {
    assert.ok(F.open(0, y), `the face open at the front, ${y} m up`);
    assert.ok(!F.open(Math.PI, y), `closed at the back, ${y} m up`);
  }
  assert.ok(!F.open(0, 0.4) && !F.open(0, 1.5), "closed under the chin and over the brows");
  assert.ok(F.rimFront > 1.34 && F.rimFront < 1.45, `the rim over the brows at ${F.rimFront.toFixed(2)}`);
  assert.ok(F.rim(Math.PI) < F.rimFront - 0.2, "lower at the back");
  assert.equal(F.arms.length, 2);
  assert.equal(F.hands.length, 2);
  assert.equal(F.legs.length, 2);
  assert.equal(F.feet.length, 2);
  assert.ok(F.crest && F.fin.length === 1);
});

test("ski wear: every suit, hat and pair of goggles in the Lodge builds; the suit stays outside the body and off the face; a hat no lower than its rim", () => {
  const av = sendling(), F = measureBody(av);
  const v = new THREE.Vector3();
  for (const style of GEAR.suit.style) {
    assert.ok(SUITS[style], `${style} is a suit wear.js makes`);
    assert.ok(GEAR_NAMES[style], `${style} has a name in the Lodge`);
    const g = pick({ suit: { ...defaultGear().suit, style }, helmet: { ...defaultGear().helmet, style: "none" } });
    const W = dressUp(F, g);
    const [suit] = W.meshes.find(([, parent]) => parent === F.body) ?? [];
    assert.ok(suit, `${style}: a suit over the body`);
    const p = suit.geometry.attributes.position, I = suit.geometry.index.array;
    assert.ok(I.length > 3000, `${style}: ${I.length / 3} triangles`);
    // every corner out past the body (the profile's radius there) and none of it across the face
    let inside = 0, onFace = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const th = Math.atan2(v.x - F.cx, v.z - F.cz), r = Math.hypot(v.x - F.cx, v.z - F.cz);
      if (v.y > F.y0 + 0.05 && v.y < F.y1 - 0.1 && r < F.R(th, v.y) - 0.005) inside++;
    }
    for (let t = 0; t < I.length; t += 3) {
      const c = [0, 1, 2].reduce((s, k) => s.add(v.fromBufferAttribute(p, I[t + k]).clone().multiplyScalar(1 / 3)), new THREE.Vector3());
      const th = Math.atan2(c.x - F.cx, c.z - F.cz);
      if (Math.abs(th) < F.openAt(c.y) - 0.08) onFace++;
    }
    assert.ok(inside < p.count * 0.01, `${style}: ${inside} corners inside the body`);
    assert.equal(onFace, 0, `${style}: nothing across the face`);
    // (a sleeve on each arm, and what's sewn on it: the storm cuff, its piping and tab, a shell's shoulder panel)
    for (const arm of F.arms) assert.ok(W.meshes.some(([o, parent]) => parent === arm && o.geometry.index?.count > 300), `${style}: a sleeve on each arm`);
    assert.equal(W.boots.length, 2, `${style}: a boot on each foot`);
    W.boots.forEach((B, k) => assert.ok(B.parts.length >= 8 && W.meshes.some(([o, parent]) => o === B.parts[0] && parent === F.feet[k].parent), `${style}: the boot hangs on the leg`));
    W.dispose();
  }
  for (const style of GEAR.helmet.style) {
    assert.ok(GEAR_NAMES[style], `${style} has a name in the Lodge`);
    for (const go of GEAR.goggles.style) {
      const g = pick({ helmet: { ...defaultGear().helmet, style }, goggles: { ...defaultGear().goggles, style: go } });
      const W = dressUp(F, g);
      if (style === "none") continue;
      assert.ok(HATS[style], `${style} is a hat wear.js makes`);
      const hats = W.meshes.filter(([, parent]) => parent === F.body).slice(1);
      assert.ok(hats.length >= 1, `${style}: a hat`);
      const p = hats.at(-1)[0].geometry.attributes.position;
      let low = 0;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const rimY = F.rim(Math.atan2(v.x - F.cx, v.z - F.cz)) - (HATS[style].mat === "knit" ? 0.02 : 0);
        if (v.y < rimY - 0.06) low++;
      }
      assert.equal(low, 0, `${style}: down no lower than its rim`);
      assert.ok(W.deco.children.length > 0, `${style} + ${go}: its trimmings`);
      W.dispose();
    }
  }
});

test("ski wear: a helmet tucks the crest under it, and it's back as it was after", () => {
  const F = measureBody(sendling());
  const top = () => (F.crest.geometry.computeBoundingBox(), F.crest.geometry.boundingBox.max.y);
  const was = top(), geo = F.crest.geometry;
  tuckCrest(F, true);
  assert.ok(top() < F.y1, `tucked to ${top().toFixed(2)} under the head's top ${F.y1.toFixed(2)}`);
  tuckCrest(F, false);
  assert.equal(F.crest.geometry, geo);
  assert.equal(top(), was);
});

test("ski wear: the Lodge keeps the new suits and hats, and a new player's suit shows against their own colour", () => {
  const g = cleanGear({ suit: { style: "dino" }, helmet: { style: "santa" } });
  assert.equal(g.suit.style, "dino");
  assert.equal(g.helmet.style, "santa");
  assert.equal(cleanGear({ suit: { style: "chicken" } }).suit.style, defaultGear().suit.style, "an unknown one is the default");
  const d = defaultGear({ primary: "#9ee81f", secondary: "#1f1238" });
  assert.notEqual(d.suit.color, "#9ee81f", "not the body's own colour");
});

test("ski boots: a hard shell over each foot with a flat sole, lugs at the toe and heel, a cuff up the shin over which the pants stop, buckles; the same pieces on the chairlift", () => {
  const F = measureBody(sendling());
  const W = dressUp(F, defaultGear());
  const v = new THREE.Vector3();
  for (const [k, B] of W.boots.entries()) {
    const [shell, cuff] = B.parts;
    const p = shell.geometry.attributes.position;
    let below = 0, onSole = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (v.y < B.soleY - 1e-6) below++;
      if (Math.abs(v.y - B.soleY) < 1e-6) onSole++;
    }
    assert.equal(below, 0, "nothing under the sole");
    assert.ok(onSole > 20, `a flat sole (${onSole} corners on it)`);
    assert.ok(B.toeZ > B.z && B.heelZ < B.z, "toe ahead, heel behind");
    const c = cuff.geometry.attributes.position;
    let top = -Infinity;
    for (let i = 0; i < c.count; i++) top = Math.max(top, c.getY(i));
    assert.ok(Math.abs(top - B.cuffTop) < 0.05, `the cuff comes up to ${B.cuffTop.toFixed(2)}`);
    assert.ok(B.cuffTop > B.ankle.y + 0.05, "up the shin");
    // the pants on that leg stop at the cuff's top
    const leg = F.legs.find((l) => l.parent === F.feet[k].parent);
    const [pants] = W.meshes.find(([, parent]) => parent === leg) ?? [];
    assert.ok(pants, "pants on the leg");
    const q = pants.geometry.attributes.position, I = pants.geometry.index.array;
    let low = 0;
    for (const i of I) if (q.getY(i) < B.cuffTop - 0.02) low++;
    assert.equal(low, 0, "no pants inside the cuff");
  }
  W.dispose();
});

test("boots: every style at the Lodge builds (all-mountain, everyone's to start with, first); its straps, stripes and laces lie on the boot (cut from its own surface, a few millimetres over it) and its buckles, switch and lever flat on them: nothing stands out from it", () => {
  const F = measureBody(sendling()), unit = F.unit;
  assert.deepEqual(Object.keys(BOOTS), GEAR.boots.style, "a look for every style the Lodge offers");
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), v = new THREE.Vector3();
  const trisOf = (geo) => {
    const P = geo.attributes.position, I = geo.index?.array ?? null, out = [];
    for (let t = 0, n = I ? I.length : P.count; t < n; t += 3) out.push([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(P, I ? I[t + k] : t + k)));
    return out;
  };
  const gap = (p, tris) => {
    let best = Infinity;
    for (const [a, b, c] of tris) best = Math.min(best, tri.set(a, b, c).closestPointToPoint(p, q).distanceTo(p));
    return best;
  };
  const most = {};
  for (const style of GEAR.boots.style) {
    const W = dressUp(F, cleanGear({ boots: { style } })), S = BOOTS[style];
    assert.equal(W.boots.length, 2);
    for (const B of W.boots) {
      const kinds = B.parts.map((o) => o.userData.bootPart), n = (k) => kinds.filter((x) => x === k).length;
      assert.deepEqual(kinds.slice(0, 2), ["shell", "cuff"], `${style}: the shell, then the cuff`);
      assert.equal(B.style, style);
      assert.equal(n("strap"), S.instep.length + S.ring.length + (S.power ? 1 : 0), `${style}: its straps`);
      assert.equal(n("buckle"), n("strap"), `${style}: a buckle on each strap`);
      assert.equal(n("lug"), S.soft ? 0 : 2, `${style}: lugs for a binding (a soft boot has none)`);
      assert.equal(n("switch"), S.walk ? 1 : 0);
      assert.equal(n("lever"), S.rear ? 1 : 0);
      assert.ok(S.laces ? n("lace") >= 4 : n("lace") === 0, `${style}: laces only on a soft boot`);
      const on = [...trisOf(B.parts[0].geometry), ...trisOf(B.parts[1].geometry)];
      for (const o of B.parts) {
        const k = o.userData.bootPart;
        let far = 0;
        if (k === "strap" || k === "stripe" || k === "lace") {
          const P = o.geometry.attributes.position;
          for (let i = 0; i < P.count; i += 2) far = Math.max(far, gap(v.fromBufferAttribute(P, i), on));
          assert.ok(far < 0.006 / unit, `${style}: a ${k} lies on the boot (${((far * unit) * 1000).toFixed(1)} mm off it)`);
        } else if (k === "buckle" || k === "switch" || k === "lever") {
          o.updateMatrix();
          for (const c of [-0.5, 0.5]) for (const d of [-0.5, 0.5]) for (const e of [-0.5, 0.5]) far = Math.max(far, gap(v.set(c, d, e).applyMatrix4(o.matrix), on));
          assert.ok(far < 0.01 / unit, `${style}: its ${k} lies flat on the boot (${((far * unit) * 1000).toFixed(1)} mm out at a corner)`);
        } else continue;
        most[k] = Math.max(most[k] ?? 0, far * unit);
      }
    }
    W.dispose();
  }
  assert.ok(Object.keys(most).length >= 5, JSON.stringify(most));
});

// a stand-in for avatar.js round the made-up Sendling: the root at the feet, the body that leans, rolls and flips (the
// model in it), the skis' frame in the body (avatar.js skiRig), the legs with their rest turns, skiFeet, onPosed
function skier() {
  const { root, model } = sendling();
  const body = new THREE.Group(), skiRig = new THREE.Group();
  root.add(body);
  body.add(model, skiRig);
  const posed = new Set(), feet = { L: { pitch: 0, yaw: 0, roll: 0 }, R: { pitch: 0, yaw: 0, roll: 0 } };
  // (the hands' attachment empties, where the poles hang)
  const attach = {};
  for (const [k, n] of [["hand", "Sendling_Hand_R"], ["handL", "Sendling_Hand_L"]]) model.getObjectByName(n).add((attach[k] = Object.assign(new THREE.Object3D(), { name: `Attach_${k}` })));
  const legs = [-1, 1].map((side) => {
    const node = model.getObjectByName(`Sendling_Leg_${side < 0 ? "L" : "R"}`);
    return { side, key: side < 0 ? "Leg_L" : "Leg_R", node, rest: node.quaternion.clone() };
  });
  return {
    root, model, body, skiRig, legs, skiFeet: feet, attach, hung: {},
    onPosed: (f) => (posed.add(f), () => posed.delete(f)),
    /** One frame: the pose as avatar.js would leave it (the body's turn, the skis' frame, the legs), then onPosed. */
    frame({ lean = 0, roll = 0, flip = 0, pitch = 0, air = false, legs: L = {}, motion = {} } = {}) {
      body.rotation.set(lean + flip, 0, roll);
      skiRig.rotation.x = -lean * (air ? 0.2 : 1) + pitch;
      for (const g of legs) g.node.quaternion.copy(g.rest).premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(L[g.key] ?? [0, 0, 0]))));
      root.updateMatrixWorld(true);
      for (const f of posed) f(motion, 1 / 60);
      root.updateMatrixWorld(true);
    },
  };
}
// (gear.js paints the skis' top sheets on canvases: in Node, a canvas that takes any drawing and keeps none)
const sink = () => new Proxy(function () {}, { get: (t, k) => (k === "width" || k === "height" ? 64 : sink()), set: () => true, apply: () => sink() });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => sink() }) };

test("skis on the feet: each ski clicked into its own boot (on an ankle on its leg) moves with that foot alone, lies flat along the slope as the skis' frame says (on edge in a carve, turning with a flip), and stays clamped through a carve, a jump, a snowplough and a lift ride", async () => {
  const { createGearRig } = await import("../../public/js/meta/ski/gear.js");
  const av = skier(), rig = createGearRig(av);
  rig.wear(cleanGear({}));
  rig.show(true);
  av.skiRig.visible = true;
  av.frame();
  const F = av.legs.map((g) => {
    const ankle = g.node.children.find((c) => c.name === "skiAnkle");
    assert.ok(ankle, `${g.key}: an ankle on the leg`);
    const ski = ankle.children.find((c) => c.userData.sole !== undefined), shell = ankle.children.find((c) => c.userData.bootPart === "shell");
    assert.ok(ski && shell, `${g.key}: its ski and its boot's shell on the ankle`);
    assert.equal(ankle.children.filter((c) => c.userData.bootPart === "cuff").length, 0, `${g.key}: the cuff stays on the shin`);
    // the sole: the shell's lowest corners (in its own geometry), the binding's top: the ski's sole height over its base
    const P = shell.geometry.attributes.position, v = new THREE.Vector3();
    let lo = Infinity;
    for (let i = 0; i < P.count; i++) lo = Math.min(lo, P.getY(i));
    const sole = [];
    for (let i = 0; i < P.count; i++) if (P.getY(i) < lo + 1e-6) sole.push(v.fromBufferAttribute(P, i).clone());
    return { g, ankle, ski, shell, sole };
  });
  assert.equal(av.skiRig.children.length, 0, "no ski left in the frame at the feet");
  const up = (o) => new THREE.Vector3(0, 1, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  const along = (o) => new THREE.Vector3(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  const at = (o) => o.getWorldPosition(new THREE.Vector3());
  /** Every sole corner on the binding: its height over the ski's base, along the ski's up, is the ski's sole height. */
  function clamped(f, what) {
    const n = up(f.ski), base = at(f.ski), want = f.ski.userData.sole * f.ski.getWorldScale(new THREE.Vector3()).y;
    let worst = 0;
    for (const p of f.sole) worst = Math.max(worst, Math.abs(f.shell.localToWorld(p.clone()).sub(base).dot(n) - want));
    assert.ok(worst < 0.002, `${f.g.key} ${what}: the boot sits on its binding (${(worst * 1000).toFixed(2)} mm off)`);
  }
  function flat(f, what, extra = 0.0005) {
    assert.ok(up(f.ski).angleTo(up(av.skiRig)) < extra + 1e-3, `${f.g.key} ${what}: flat as the skis' frame (${up(f.ski).angleTo(up(av.skiRig)).toFixed(3)} rad)`);
  }
  for (const f of F) clamped(f, "standing"), flat(f, "standing");
  const rest = F.map((f) => at(f.ski));
  // one foot moved alone: only its ski goes with it
  av.frame({ legs: { Leg_L: [0.3, 0, -0.1] } });
  assert.ok(at(F[0].ski).distanceTo(rest[0]) > 0.05, "the left ski went with the left foot");
  assert.ok(at(F[1].ski).distanceTo(rest[1]) < 1e-6, "the right ski stayed with the right foot");
  for (const f of F) clamped(f, "one foot moved"), flat(f, "one foot moved");
  // a carve: leant forward and rolled into the turn, the inside foot ahead; both skis on edge with the body, each clamped
  av.frame({ lean: 0.3, roll: 0.35, pitch: -0.2, legs: { Leg_L: [-0.18, 0, -0.035], Leg_R: [0.08, 0, 0.035] } });
  for (const f of F) clamped(f, "in a carve"), flat(f, "in a carve");
  const fwd = along(av.skiRig);
  assert.ok(at(F[0].ski).sub(at(F[1].ski)).dot(fwd) > 0.03, "in a carve the inside ski is ahead");
  assert.ok(up(F[0].ski).angleTo(new THREE.Vector3(0, 1, 0)) > 0.25, "on edge with the roll");
  // a jump: a flip under way, the legs spread, the tips up a little: the skis turn with the flip and stay on the feet
  av.skiFeet.L.pitch = av.skiFeet.R.pitch = -0.12;
  av.frame({ lean: 0.2, flip: 1.4, air: true, legs: { Leg_L: [-0.06, 0, -0.12], Leg_R: [0.04, 0, 0.12] } });
  for (const f of F) clamped(f, "in the air");
  assert.ok(at(F[0].ski).distanceTo(at(F[1].ski)) > rest[0].distanceTo(rest[1]) + 0.02, "in the air the skis part");
  assert.ok(up(F[0].ski).angleTo(up(av.skiRig)) > 0.1, "tips up off the skis' frame");
  av.skiFeet.L.pitch = av.skiFeet.R.pitch = 0;
  // a snowplough: tips in to a wedge, onto the inside edges
  Object.assign(av.skiFeet.L, { yaw: 0.3, roll: -0.22 });
  Object.assign(av.skiFeet.R, { yaw: -0.3, roll: 0.22 });
  av.frame({ lean: 0.18, legs: { Leg_L: [0, 0, -0.2], Leg_R: [0, 0, 0.2] } });
  for (const f of F) clamped(f, "in a snowplough");
  const tipL = at(F[0].ski).add(along(F[0].ski)), tipR = at(F[1].ski).add(along(F[1].ski));
  assert.ok(tipL.distanceTo(tipR) < at(F[0].ski).distanceTo(at(F[1].ski)) - 0.2, "a wedge: the tips closer than the boots");
  // on a chairlift: the seated legs carry the same boots, each ski clicked into its own (rig.seat)
  rig.pose({ ski: 4 }, 0);
  av.root.updateMatrixWorld(true);
  const seated = [];
  av.root.traverse((o) => o.userData.sole !== undefined && o.parent?.parent?.parent === av.root.getObjectByName("skiSeated") && seated.push(o));
  assert.equal(seated.length, 2, "two skis on the chair");
  for (const ski of seated) {
    const shell = ski.parent.children.find((c) => c.userData.bootPart === "shell");
    assert.ok(shell, "each in its own boot on the seated shin");
  }
  rig.dispose();
  assert.equal(av.legs.flatMap((g) => g.node.children).filter((c) => c.name === "skiAnkle").length, 0, "the ankles go with the gear");
});

test("nothing pokes out: the Sendling's own waist band stays under even a thin suit; in a Sky Gondola's cabin the boots rest on its floor with the skis and poles stowed; on a chair the poles are carried across the lap, never hanging down", async () => {
  const { mergeGeometries } = await import("three/addons/utils/BufferGeometryUtils.js");
  const { createGearRig } = await import("../../public/js/meta/ski/gear.js");
  const { CABIN } = await import("../../public/js/meta/ski/cabin.js");
  // a Sendling whose crest's primitive carries its waist band too (as the real model's Tint_Accent does)
  const av = skier(), crest = av.model.getObjectByName("Sendling_Body001_1");
  const ring = new THREE.TorusGeometry(0.455, 0.02, 8, 48).rotateX(Math.PI / 2).translate(0, 0.62, 0); // (2.4 cm proud of the hull)
  crest.geometry = mergeGeometries([crest.geometry.toNonIndexed(), ring.toNonIndexed()]);
  const F = measureBody(av);
  for (const style of ["race", "shell", "puffer"]) {
    const W = dressUp(F, cleanGear({ suit: { style } }));
    const [suit] = W.meshes.find(([o, parent]) => parent === F.body && o.geometry.attributes.position.count > 500);
    const probe = new THREE.Mesh(suit.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    probe.matrix.copy(F.inNode(F.body));
    probe.matrixAutoUpdate = false;
    probe.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(), v = new THREE.Vector3(), Mb = F.inNode(crest), P = crest.geometry.attributes.position;
    let worst = Infinity;
    for (let i = 0; i < P.count; i += 3) {
      v.fromBufferAttribute(P, i).applyMatrix4(Mb);
      if (v.y > F.y0 + F.H * 0.75) continue; // (the crest on top: a helmet's)
      const o = new THREE.Vector3(F.cx, v.y, F.cz), d = new THREE.Vector3(v.x - F.cx, 0, v.z - F.cz);
      const r = d.length();
      rc.set(o, d.normalize());
      const hit = rc.intersectObject(probe)[0];
      if (hit) worst = Math.min(worst, hit.distance - r);
    }
    assert.ok(worst > 0.002 / F.unit, `${style}: the waist band under the suit (${((worst * F.unit) * 1000).toFixed(1)} mm in)`);
    W.dispose();
  }
  // the lifts
  const rig = createGearRig(av);
  rig.wear(cleanGear({}));
  rig.show(true);
  av.skiRig.visible = true;
  const low = (g) => {
    let y = Infinity;
    g.updateMatrixWorld(true);
    g.traverse((o) => o.isMesh && o.visible && (y = Math.min(y, new THREE.Box3().setFromObject(o).min.y)));
    return y - av.root.position.y;
  };
  const cabin = { ski: 4, cabin: true };
  rig.pose(cabin, 0);
  av.frame({ motion: cabin });
  const C = av.root.getObjectByName("skiSeatedCabin"), S = av.root.getObjectByName("skiSeated");
  assert.ok(C.visible && !S.visible, "in a cabin: the cabin's seat, not the chair's");
  const drop = CABIN.bench.up;
  assert.ok(low(C) > -drop - 0.01, `in a cabin nothing under its floor (${low(C).toFixed(3)} m, the floor ${(-drop).toFixed(3)})`);
  assert.ok(low(C) < -drop + 0.4, "the boots down by the floor (dangling a little from a high bench)");
  let skis = 0;
  C.traverse((o) => o.userData.sole !== undefined && skis++);
  assert.equal(skis, 0, "the skis stowed (the cabin's rack)");
  // the poles: in a cabin out of sight (stowed); on a chair carried across the lap, over the seat; skiing they hang
  const poles = () => {
    let y = Infinity, seen = 0;
    av.root.updateMatrixWorld(true);
    for (const k of ["hand", "handL"])
      av.attach[k].traverse((o) => {
        if (!o.isMesh) return;
        for (let q = o; q; q = q.parent) if (!q.visible) return;
        seen++;
        y = Math.min(y, new THREE.Box3().setFromObject(o).min.y - av.root.position.y);
      });
    return { y, seen };
  };
  assert.equal(poles().seen, 0, "in a cabin the poles are stowed");
  const chair = { ski: 4 };
  rig.pose(chair, 0);
  av.frame({ motion: chair });
  assert.ok(S.visible && !C.visible, "on a chair: the chair's seat");
  assert.ok(poles().seen > 0 && poles().y > -0.05, `on a chair the poles across the lap, over the seat (lowest ${poles().y.toFixed(2)} m)`);
  const skiing = { ski: 1 };
  rig.pose(skiing, 0);
  av.frame({ motion: skiing });
  assert.ok(poles().y < 0.2, `skiing the poles hang down to the snow (${poles().y.toFixed(2)} m)`);
  rig.dispose();
});

test("high-tech skis: a sidecut (narrow at the waist), rocker into the tip, thicker underfoot, three layers; shared once made; the stand-up height the same in avatar.js", async () => {
  const { SKI_STACK, skiGeometry } = await import("../../public/js/meta/ski/gear.js");
  const fs = await import("node:fs");
  const av = fs.readFileSync(new URL("../../public/js/meta/avatar.js", import.meta.url), "utf8");
  assert.equal(Number(/const SKI_STACK = ([0-9.]+)/.exec(av)?.[1]), SKI_STACK, "avatar.js lifts a skier by gear.js's stack");
  for (const style of GEAR.skis.style) {
    const g = skiGeometry(style, 1.56, 0.2);
    assert.equal(skiGeometry(style, 1.56, 0.2), g, `${style}: made once`);
    assert.equal(g.groups.length, 3, `${style}: top sheet, sidewalls, base`);
    const p = g.attributes.position;
    const at = (z0) => {
      let w = 0, y = Infinity, top = -Infinity;
      for (let i = 0; i < p.count; i++)
        if (Math.abs(p.getZ(i) - z0) < 0.004) (w = Math.max(w, Math.abs(p.getX(i)))), (y = Math.min(y, p.getY(i))), (top = Math.max(top, p.getY(i)));
      return { w, y, t: top - y };
    };
    const z = (i) => (i / 56 - 0.5) * 1.56; // (on the loft's stations: 56 along it)
    const waist = at(z(28)), shovel = at(z(46)), tail = at(z(8)), tip = at(z(54)), near = at(z(50));
    assert.ok(shovel.w > waist.w * 1.04 && tail.w > waist.w * 1.02, `${style}: a sidecut (${shovel.w.toFixed(3)} / ${waist.w.toFixed(3)} / ${tail.w.toFixed(3)})`);
    assert.ok(tip.y > 0.03, `${style}: the tip rockers up ${tip.y.toFixed(3)} m`);
    assert.ok(Math.abs(waist.y) < 1e-6 && waist.t > near.t, `${style}: flat on the snow underfoot and thickest there`);
  }
});

test("your ski clothes made a piece at a time, ahead of the snow, are the very ones made at once; needed sooner, they're there", async () => {
  const { createGearRig } = await import("../../public/js/meta/ski/gear.js");
  const flat = (av) => {
    const out = [];
    av.root.updateMatrixWorld(true);
    av.root.traverse((o) => o.isMesh && out.push([o.name, o.parent?.name, o.visible, [...o.matrix.elements, ...(o.geometry.attributes.position?.array ?? [])]]));
    return out;
  };
  const same = (got, want, what) => {
    assert.deepEqual(got.map((o) => [...o.slice(0, 3), o[3].length]), want.map((o) => [...o.slice(0, 3), o[3].length]), what);
    got.forEach((o, i) => o[3].forEach((n, k) => assert.ok(Math.abs(n - want[i][3][k]) < 1e-5, `${what}: piece ${i} (${o[0]} on ${o[1]}), number ${k}: ${n}, not ${want[i][3][k]}`)));
  };
  for (const style of ["puffer", "race", "dino"]) {
    const gear = cleanGear({ suit: { style } }), once = skier(), slow = skier(), late = skier();
    const a = createGearRig(once), b = createGearRig(slow), c = createGearRig(late), bare = flat(slow).length;
    a.wear(gear), b.keep(gear), c.keep(gear);
    assert.equal(flat(slow).length, bare, "kept: nothing's made yet");
    let n = 0;
    for (const _ of b.fitting()) {
      n++;
      slow.root.rotation.set(n * 0.3, n, 0), slow.root.updateMatrixWorld(true); // (you turn, jump and flip meanwhile)
    }
    slow.root.rotation.set(0, 0, 0), slow.root.updateMatrixWorld(true);
    assert.ok(n >= 8, `${style}: ${n} pieces`);
    same(flat(slow), flat(once), style);
    // out on the snow before it's done, or with other clothes chosen meanwhile
    const steps = c.fitting();
    steps.next(), steps.next(), a.show(true), c.show(true);
    same(flat(late), flat(once), `${style}: at once when it's needed`);
    assert.equal(steps.next().done, true, "the rest of the slow way isn't");
    c.show(false), c.keep(cleanGear({ suit: { style: "tutu" } }));
    const two = c.fitting();
    two.next(), c.keep(gear);
    assert.equal(two.next().done, true, "clothes nobody wants any more aren't finished");
    for (const _ of c.fitting());
    a.show(false), same(flat(late), flat(once), `${style}: back in the first ones`);
  }
});
