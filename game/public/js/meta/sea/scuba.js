// Scuba gear on a Sendling (UNIVERSE.md §4 "The sea"): it goes on by itself below SCUBA.on m (sea/deep.js) and comes
// off near the surface. Made from the Sendling's own surfaces, the way the ski wear is (ski/wear.js measureBody,
// overSurface), so it fits any of them: a 3 mm wetsuit (black neoprene, a chest panel in the Sendling's own colour,
// Send-lime piping), a mask over its real eyes (tempered lens, silicone skirt, lime frame, strap), a regulator at its
// mouth with its hose over the right shoulder, a lime backup second stage and a pressure gauge on the left, a tank on a
// backplate and harness (cam bands, shoulder straps, a waist belt and buckle), and split-blade fins on its feet. Each
// piece hangs on the node it fits (the body, the arms, the feet), so it follows every lean, stroke and kick.
//
//   const rig = createScuba(avatar);   rig.set(true | false) (built on first use, rebuilt for a new Sendling)
//   rig.exhaust(out)                   the regulator's exhaust in the world (for the breath's bubbles)
import * as THREE from "three";
import { measureBody, overSurface, wearMat } from "../ski/wear.js";
import { PAL } from "../mats.js";
import { clamp, wrapAngle as wrapA } from "../../helpers.js";

const TAU = Math.PI * 2;
const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const Y = new THREE.Vector3(0, 1, 0);
const NEO = rgb("#15131b"), NEO2 = rgb("#26222f"), LIME = rgb(PAL.lime);

/** The Sendling's own colour (its body tint), for the wetsuit's chest panel. */
function bodyColor(avatar) {
  let c = "#7a5cff";
  avatar.model?.traverse((o) => {
    if (!o.isMesh) return;
    const m = [o.material].flat()[0];
    if (/^(Tint_Primary|Sendy_Body)$/.test(m?.name ?? "")) c = `#${m.color.getHexString()}`;
  });
  return c;
}
/** The box (in the body's frame) round the meshes whose names match re, or null. */
function boxOf(F, re) {
  const box = new THREE.Box3(), b = new THREE.Box3();
  let any = false;
  F.avatar.model.traverse((o) => {
    if (!o.isMesh || !re.test(o.name)) return;
    o.geometry.computeBoundingBox();
    b.copy(o.geometry.boundingBox).applyMatrix4(F.inNode(o));
    box.union(b);
    any = true;
  });
  return any ? box : null;
}
const tube = (pts, r, m, closed = false, seg = 0) => {
  const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, "centripetal"), seg || Math.max(16, pts.length * 6), r, 8, closed), m);
  o.castShadow = true;
  return o;
};
const part = (geo, m, p, q, s) => {
  const o = new THREE.Mesh(geo, m);
  if (p) o.position.copy(p);
  if (q) o.quaternion.copy(q);
  if (s) Array.isArray(s) ? o.scale.set(...s) : o.scale.setScalar(s);
  o.castShadow = true;
  return o;
};

/** Builds the gear for a measured body F (wear.js measureBody): { meshes: [[mesh, parent]], deco, exhaust, hide, dispose() }. */
export function buildScuba(F, color = "#7a5cff", only = null) {
  const unit = F.unit, u = (m) => m / unit; // metres → the body's own units
  const Hm = F.H * unit, k = clamp(Hm / 1.25, 0.6, 1.5); // the gear's size goes with the Sendling's
  const out = { meshes: [], deco: new THREE.Group(), exhaust: new THREE.Object3D(), lamp: new THREE.Object3D(), lens: null, hide: [...F.fin] };
  out.deco.name = "scuba";
  const add = (geo, m, parent) => {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = true;
    o.userData.scuba = true;
    out.meshes.push([o, parent]);
    return o;
  };
  const thAt = (p) => Math.atan2(p.x - F.cx, p.z - F.cz);
  const yn = (p) => (p.y - F.y0) / F.H;
  const C = rgb(color);
  const black = wearMat("solid", "#15131b"), rubber = wearMat("solid", "#0d0c12"), steel = wearMat("metal", "#c9ced8");
  const lime = wearMat("gloss", PAL.lime), acid = wearMat("gloss", PAL.acid);

  // --- the wetsuit: everything but the face, a chest panel in the Sendling's colour, lime piping round it ----------
  const panel = (th, v) => Math.abs(th) < 0.85 && v > 0.16 && v < 0.5;
  const suitPaint = (p) => {
    const th = thAt(p), v = yn(p);
    if (panel(th, v)) return C;
    const edge = Math.abs(th) < 0.95 && v > 0.12 && v < 0.54;
    if (edge) return LIME;
    return Math.abs(Math.sin(th)) > 0.93 && v < 0.6 ? NEO2 : NEO; // side panels a shade lighter
  };
  const suit = overSurface(F, F.body, {
    thick: () => 0.011,
    paint: suitPaint,
    sub: 1,
    inside: (p) => !F.open(thAt(p), p.y),
    snap: (p) => {
      // a corner in the face's opening goes round to its edge
      let th = thAt(p);
      const o = F.openAt(p.y);
      if (Math.abs(wrapA(th)) < o) th = Math.sign(wrapA(th) || 1) * o;
      F.P(th, p.y, p);
    },
  });
  add(suit, wearMat("cloth"), F.body);
  for (const arm of F.arms) add(overSurface(F, arm, { M: new THREE.Matrix4(), thick: () => 0.009, paint: () => NEO }), wearMat("cloth"), arm);
  for (const leg of F.legs) add(overSurface(F, leg, { M: new THREE.Matrix4(), thick: () => 0.009, paint: () => NEO }), wearMat("cloth"), leg);

  out.dispose = () => {
    out.lens?.dispose();
    for (const [o] of out.meshes) o.geometry.dispose?.();
    out.deco.traverse((o) => o.isMesh && o.geometry.dispose?.());
  };
  if (only === "wetsuit") return out; // (a surfer's: just the suit)
  // --- the mask: over its real eyes -------------------------------------------------------------------------------------
  const eyes = boxOf(F, /_Eye_[LR]$/);
  let ey0, ey1, tw;
  if (eyes) {
    // (just the eyes and a little round them: a mask, not a full-face one, so the regulator shows below it)
    ey0 = eyes.min.y - u(0.012);
    ey1 = eyes.max.y + u(0.018);
    tw = Math.max(Math.abs(Math.atan2(eyes.min.x - F.cx, eyes.max.z - F.cz)), Math.abs(Math.atan2(eyes.max.x - F.cx, eyes.max.z - F.cz))) + 0.1;
  } else {
    const ym = F.yA + (F.yB - F.yA) * 0.62;
    (ey0 = ym - u(0.06)), (ey1 = ym + u(0.06)), (tw = 0.75);
  }
  tw = clamp(tw, 0.45, 1.25);
  const lensOff = 0.045, ni = 22, nj = 6, pos = [], idx = [];
  const lensY = (j) => ey0 + ((ey1 - ey0) * j) / nj;
  for (let j = 0; j <= nj; j++)
    for (let i = 0; i <= ni; i++) {
      const th = (i / ni - 0.5) * 2 * tw, bulge = 0.012 * Math.sin((Math.PI * i) / ni) * Math.sin((Math.PI * j) / nj);
      const q = F.Q(th, lensY(j), lensOff + bulge);
      pos.push(q.x, q.y, q.z);
      if (i < ni && j < nj) idx.push(j * (ni + 1) + i, (j + 1) * (ni + 1) + i, j * (ni + 1) + i + 1, j * (ni + 1) + i + 1, (j + 1) * (ni + 1) + i, (j + 1) * (ni + 1) + i + 1);
    }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  lg.setIndex(idx);
  lg.computeVertexNormals();
  out.deco.add(new THREE.Mesh(lg, wearMat("visor", "#bfeaff")));
  const rimPts = (off) => {
    const e = [];
    for (let i = 0; i <= ni; i++) e.push(F.Q((i / ni - 0.5) * 2 * tw, ey0, off));
    for (let i = ni; i >= 0; i--) e.push(F.Q((i / ni - 0.5) * 2 * tw, ey1, off));
    return e;
  };
  out.deco.add(tube(rimPts(0.026), u(0.019), rubber, true, 96)); // the skirt against the face
  out.deco.add(tube(rimPts(lensOff + 0.004), u(0.011), lime, true, 96)); // the frame round the lens
  const strapY = (ey0 + ey1) / 2, strap = [];
  for (let i = 0; i < 48; i++) {
    const th = tw + ((TAU - 2 * tw) * i) / 47;
    strap.push(F.Q(th, strapY + u(0.01) * Math.cos(th), 0.016));
  }
  out.deco.add(tube(strap, u(0.012), black, false, 64));
  // the dive light (sea/torch.js): a head torch clipped to the strap over the mask, its lens lit while it's on
  const lampY = ey1 + u(0.045), lp = F.Q(0, lampY, 0.05), ln = F.N(0, lampY).setY(0).normalize();
  const lampQ = new THREE.Quaternion().setFromUnitVectors(Y, ln);
  out.deco.add(part(new THREE.CylinderGeometry(u(0.032), u(0.028), u(0.07), 14), black, lp.clone().addScaledVector(ln, u(0.02)), lampQ));
  out.deco.add(part(new THREE.TorusGeometry(u(0.03), u(0.006), 6, 16), steel, lp.clone().addScaledVector(ln, u(0.056)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), ln)));
  out.lens = new THREE.MeshStandardMaterial({ color: "#d9d4c4", emissive: new THREE.Color("#fff1d6"), emissiveIntensity: 0, roughness: 0.2 });
  out.lens.name = "Scuba_lampLens";
  out.deco.add(part(new THREE.CylinderGeometry(u(0.027), u(0.027), u(0.006), 14), out.lens, lp.clone().addScaledVector(ln, u(0.057)), lampQ));
  out.lamp.position.copy(lp).addScaledVector(ln, u(0.07));
  out.deco.add(out.lamp);

  // --- the tank on a backplate, its valve and first stage ------------------------------------------------------------
  const rt = u(0.085 * k), Lt = u(0.56 * k), yC = F.y0 + F.H * 0.5;
  const back = F.Q(Math.PI, yC, 0), bn = F.N(Math.PI, yC).setY(0).normalize();
  const tankC = back.clone().addScaledVector(bn, rt + u(0.035));
  const prof = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    prof.push(new THREE.Vector2(rt * Math.sin(a), -Lt / 2 + rt * (1 - Math.cos(a))));
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    prof.push(new THREE.Vector2(rt * Math.cos(a) + 0.0001, Lt / 2 - rt + rt * Math.sin(a)));
  }
  prof.push(new THREE.Vector2(rt * 0.28, Lt / 2 + u(0.01)), new THREE.Vector2(rt * 0.28, Lt / 2 + u(0.035)), new THREE.Vector2(0.0001, Lt / 2 + u(0.035)));
  const tank = part(new THREE.LatheGeometry(prof, 20), wearMat("gloss", PAL.acid), tankC);
  out.deco.add(tank);
  out.deco.add(part(new THREE.CylinderGeometry(rt * 1.02, rt * 1.02, u(0.05), 20), wearMat("solid", "#f6f2ff"), tankC.clone().add(new THREE.Vector3(0, Lt * 0.28, 0)))); // a white band
  out.deco.add(part(new THREE.CylinderGeometry(rt * 1.04, rt * 0.98, u(0.07), 20), rubber, tankC.clone().add(new THREE.Vector3(0, -Lt / 2 + u(0.03), 0)))); // the boot
  const top = tankC.clone().add(new THREE.Vector3(0, Lt / 2 + u(0.035), 0));
  const valve = part(new THREE.CylinderGeometry(u(0.022), u(0.026), u(0.06), 12), steel, top.clone().add(new THREE.Vector3(0, u(0.03), 0)));
  out.deco.add(valve);
  out.deco.add(part(new THREE.CylinderGeometry(u(0.03), u(0.03), u(0.015), 14), rubber, top.clone().add(new THREE.Vector3(0, u(0.07), 0)))); // the knob
  const firstStage = top.clone().add(new THREE.Vector3(u(0.035), u(0.035), 0));
  out.deco.add(part(new THREE.CylinderGeometry(u(0.024), u(0.024), u(0.07), 12), steel, firstStage, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)));
  // the backplate, the cam bands round the tank and the harness
  const plate = part(new THREE.BoxGeometry(1, 1, 1), black, back.clone().addScaledVector(bn, u(0.016)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), bn), [u(0.2 * k), Lt * 0.8, u(0.018)]);
  out.deco.add(plate);
  for (const f of [-0.18, 0.12]) {
    const band = part(new THREE.TorusGeometry(rt * 1.03, u(0.012), 6, 24), black, tankC.clone().add(new THREE.Vector3(0, Lt * f, 0)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    out.deco.add(band);
  }
  const shoulderY = F.y0 + F.H * 0.66, chestY = F.y0 + F.H * 0.36, beltY = F.y0 + F.H * 0.24;
  for (const s of [-1, 1]) {
    // from the plate's top, over the shoulder, down the chest (outside the panel)
    const pts = [F.Q(Math.PI - s * 0.35, shoulderY, 0.03), F.Q(s * 2.2, shoulderY + F.H * 0.04, 0.03), F.Q(s * 1.35, shoulderY - F.H * 0.04, 0.025), F.Q(s * 1.0, chestY, 0.02)];
    out.deco.add(tube(pts, u(0.016), black, false, 32));
  }
  const belt = [];
  for (let i = 0; i < 56; i++) belt.push(F.Q((i / 56) * TAU - Math.PI, beltY, 0.026));
  out.deco.add(tube(belt, u(0.018), black, true, 80));
  const fb = F.Q(0, beltY, 0.045), fbn = F.N(0, beltY);
  out.deco.add(part(new THREE.BoxGeometry(1, 1, 1), steel, fb, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), fbn), [u(0.07), u(0.045), u(0.012)])); // the buckle

  // --- the regulator at its mouth, its hose over the right shoulder ------------------------------------------------------
  const mouth = boxOf(F, /_Mouth$/);
  const mY = mouth ? (mouth.min.y + mouth.max.y) / 2 : F.faceLo + (F.faceHi - F.faceLo) * 0.2;
  const mTh = mouth ? Math.atan2((mouth.min.x + mouth.max.x) / 2 - F.cx, mouth.max.z - F.cz) : 0;
  const mp = F.Q(mTh, mY, 0.05), mn = F.N(mTh, mY);
  const face = new THREE.Quaternion().setFromUnitVectors(Y, mn);
  out.deco.add(part(new THREE.CylinderGeometry(u(0.045 * k), u(0.05 * k), u(0.055 * k), 16), black, mp, face)); // the second stage
  out.deco.add(part(new THREE.CylinderGeometry(u(0.03 * k), u(0.03 * k), u(0.008), 16), lime, mp.clone().addScaledVector(mn, u(0.03 * k)), face)); // its purge button
  const ex = mp.clone().add(new THREE.Vector3(0, -u(0.05 * k), 0)).addScaledVector(mn, u(0.005));
  out.deco.add(part(new THREE.BoxGeometry(1, 1, 1), black, ex, face, [u(0.09 * k), u(0.03 * k), u(0.025 * k)])); // the exhaust tee
  out.exhaust.position.copy(ex);
  out.deco.add(out.exhaust);
  const hose = (s, endP, m, sag = 0) => out.deco.add(tube([firstStage.clone(), F.Q(Math.PI - s * 0.9, shoulderY + F.H * 0.1, 0.06), F.Q(s * 1.9, shoulderY + F.H * 0.02, 0.07), F.Q(s * 1.2, mY - F.H * sag, 0.07), endP], u(0.013), m, false, 40));
  hose(1, mp.clone().add(new THREE.Vector3(u(0.04) * Math.sign(Math.cos(mTh)), 0, 0)), rubber);
  // the backup (the "octopus"): a lime second stage clipped to the left of the chest
  const oct = F.Q(-0.75, chestY + F.H * 0.04, 0.05), on = F.N(-0.75, chestY + F.H * 0.04);
  hose(-1, oct, acid, 0.12);
  out.deco.add(part(new THREE.CylinderGeometry(u(0.04 * k), u(0.044 * k), u(0.05 * k), 14), acid, oct, new THREE.Quaternion().setFromUnitVectors(Y, on)));
  // the pressure gauge on its own hose down the left side
  const gp = F.Q(-1.55, beltY - F.H * 0.02, 0.06), gn = F.N(-1.55, beltY - F.H * 0.02);
  out.deco.add(tube([firstStage.clone(), F.Q(Math.PI + 0.6, F.y0 + F.H * 0.45, 0.07), F.Q(-2.1, beltY + F.H * 0.05, 0.07), gp], u(0.011), rubber, false, 30));
  out.deco.add(part(new THREE.CylinderGeometry(u(0.04 * k), u(0.04 * k), u(0.022 * k), 18), rubber, gp, new THREE.Quaternion().setFromUnitVectors(Y, gn)));
  out.deco.add(part(new THREE.CylinderGeometry(u(0.032 * k), u(0.032 * k), u(0.004), 18), wearMat("neon", PAL.cyan), gp.clone().addScaledVector(gn, u(0.012 * k)), new THREE.Quaternion().setFromUnitVectors(Y, gn)));

  // --- fins: a foot pocket over each foot and a split blade off its toe, built in the body's frame, hung on the foot ------
  for (const foot of F.feet) {
    add(overSurface(F, foot, { M: new THREE.Matrix4(), thick: () => 0.016, paint: () => NEO }), wearMat("hard"), foot);
    foot.geometry.computeBoundingBox();
    const M = F.inNode(foot), b = foot.geometry.boundingBox.clone().applyMatrix4(M), inv = M.clone().invert();
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    // down the leg and a little out in front: the way the toes point as the body leans into a dive
    const dir = new THREE.Vector3(0, -1, 0.3).normalize(), side = new THREE.Vector3(1, 0, 0), nrm = new THREE.Vector3().crossVectors(side, dir).normalize();
    const L = u(0.46 * k), w0 = Math.max(s.x * 1.05, u(0.12 * k)), w1 = u(0.25 * k), th = u(0.012), base = new THREE.Vector3(c.x, b.min.y + s.y * 0.25, b.max.z - s.z * 0.2);
    const pts = [], ids = [], col = [], NS = 10;
    for (let i = 0; i <= NS; i++) {
      const t = i / NS, w = w0 + (w1 - w0) * Math.pow(t, 0.8), split = t > 0.55 ? (t - 0.55) * 0.35 * w : 0;
      for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        const p = base.clone().addScaledVector(dir, L * t).addScaledVector(side, (sx * w) / 2).addScaledVector(nrm, (sy * th) / 2 + Math.sin(t * Math.PI) * u(0.02) - (Math.abs(sx) * split * 0.15));
        pts.push(p.x, p.y, p.z);
        col.push(...(t < 0.12 ? NEO : LIME)); // a lime blade off a black foot pocket (the rails are tubes of their own, below)
      }
    }
    for (let i = 0; i < NS; i++) {
      const a = i * 4, n = a + 4;
      ids.push(a, n, a + 1, a + 1, n, n + 1); // top
      ids.push(a + 2, a + 3, n + 2, a + 3, n + 3, n + 2); // bottom
      ids.push(a, a + 2, n, a + 2, n + 2, n); // left edge
      ids.push(a + 1, n + 1, a + 3, a + 3, n + 1, n + 3); // right edge
    }
    const last = NS * 4;
    ids.push(last, last + 1, last + 2, last + 1, last + 3, last + 2); // the tip
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col.map((v, i) => (Math.floor(i / 3) % 4 < 2 ? v : v * 0.8)), 3));
    g.setIndex(ids);
    g.applyMatrix4(inv);
    g.computeVertexNormals();
    const blade = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, side: THREE.DoubleSide, name: "Scuba_fin" }));
    blade.castShadow = true;
    blade.userData.scuba = true;
    out.meshes.push([blade, foot]);
    // two black rails along the blade's edges
    for (const sx of [-1, 1]) {
      const rail = [];
      for (let i = 0; i <= 6; i++) {
        const t = (i / 6) * 0.96, w = w0 + (w1 - w0) * Math.pow(t, 0.8);
        rail.push(base.clone().addScaledVector(dir, L * t).addScaledVector(side, (sx * w) / 2).addScaledVector(nrm, Math.sin(t * Math.PI) * u(0.02)).applyMatrix4(inv));
      }
      const r = tube(rail, u(0.01) * (foot.scale.x ? 1 : 1), rubber, false, 16);
      r.userData.scuba = true;
      out.meshes.push([r, foot]);
    }
  }
  return out;
}

/** The gear on one avatar: built the first time it goes on, rebuilt for a new Sendling; set(on) shows or hides it. */
export function createScuba(avatar, { only = null } = {}) {
  let worn = null, model = null, on = false;
  const slots = only ? [] : ["face", "back"]; // glasses and backpacks step aside for the mask and the tank
  function unbuild() {
    if (!worn) return;
    for (const [o] of worn.meshes) o.removeFromParent();
    worn.deco.removeFromParent();
    worn.dispose();
    worn = null;
  }
  function build() {
    unbuild();
    model = avatar.model;
    if (!model || model.userData.scubaNoFit) return;
    const F = measureBody(avatar);
    if (!F) return void (model.userData.scubaNoFit = true); // (no body to fit: not measured again every frame)
    worn = buildScuba(F, bodyColor(avatar), only);
    for (const [o, parent] of worn.meshes) parent.add(o);
    F.node.add(worn.deco);
  }
  function show(v) {
    if (!worn) return;
    for (const [o] of worn.meshes) o.visible = v;
    worn.deco.visible = v;
    for (const o of worn.hide) o.visible = !v;
    for (const slot of slots) {
      const node = avatar.attach?.[slot];
      if (!node) continue;
      for (const c of node.children) c.visible = v ? ((c.userData.scubaWas = c.visible), false) : (c.userData.scubaWas ?? c.visible);
    }
  }
  return {
    get on() {
      return on;
    },
    /** Gear on or off (a new Sendling since the last time: built again). */
    set(v) {
      v = Boolean(v);
      if (v && (avatar.model !== model || (!worn && !model?.userData.scubaNoFit && avatar.model))) {
        if (on) show(false);
        build();
        on = false;
      }
      if (v === on) return;
      on = v;
      show(v);
    },
    /** The regulator's exhaust in the world (false with no gear on). */
    exhaust(out) {
      if (!on || !worn) return false;
      worn.exhaust.getWorldPosition(out);
      return true;
    },
    /** The dive light's lamp on the mask, in the world (false with no gear on). */
    lamp(out) {
      if (!on || !worn) return false;
      worn.lamp.getWorldPosition(out);
      return true;
    },
    /** The lamp's lens lit (the dive light on) or dark. */
    setLamp(lit) {
      if (worn?.lens) worn.lens.emissiveIntensity = lit && on ? 3 : 0;
    },
    dispose() {
      if (on) show(false);
      unbuild();
      on = false;
    },
  };
}
