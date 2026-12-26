// Climbing and BASE gear on a Sendling (UNIVERSE.md §4 "The Send Spire"), made from its own body as the ski wear is
// (ski/wear.js measureBody: its profile, its rim, its limbs), so it fits any Sendling: a harness (waist belt, leg loops,
// a belay loop, quickdraws on the gear loops), a chalk bag on the back of it, a helmet over the crest with a headlamp,
// climbing shoes over the feet (rubber rand, a coloured upper); for BASE a container on the back (its pilot chute's
// pouch at the bottom, the handle out), shoulder straps, a wingsuit's wings when you wear one; and the canopy: a
// 9-cell ram-air wing on its lines, the pilot chute and bridle that pull it out, the toggles in your hands.
//
// The limbs are posed here too, after the avatar's own update: on the wall each arm points at its hand's hold and each
// leg at its foothold; in freefall the box position (a track: arms back, legs straight); under the canopy, hands up on
// the toggles, down as you brake.
//
//   const g = createPeakGear(avatar);  g.show({ climb, base, wingsuit });  g.poseClimb({ lh, rh, lf, rf } world points)
//   g.poseAir(track);  g.canopy({ phase, open, bL, bR, v, t });  g.dispose()
import * as THREE from "three";
import { measureBody, overSurface, wearMat } from "../ski/wear.js";
import { CANOPY } from "./canopy.js";

const TAU = Math.PI * 2;
const mats = new Map();
function mat(hex, kind = "solid") {
  const key = `${kind}:${hex}`;
  if (mats.has(key)) return mats.get(key);
  const c = new THREE.Color(hex);
  const m =
    kind === "metal" ? new THREE.MeshStandardMaterial({ color: c, metalness: 0.85, roughness: 0.28 })
    : kind === "glow" ? new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.8 })
    : kind === "fabric" ? new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: c, roughness: 0.62 });
  mats.set(key, m);
  return m;
}
const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
/** The gear's colours (a climber's own, kept in this browser). */
export const PEAK_GEAR = { helmet: "#ff2bd6", harness: "#00e5ff", shoes: "#ffb340", chalk: "#9ee81f", container: "#141a12", canopy: ["#ff2bd6", "#00e5ff", "#9ee81f"], wingsuit: "#ff8a3d" };

const SIDE = { L: -1, R: 1 };
/** colors: the gear's own in place of PEAK_GEAR's (a game's kit). bare: no helmet (a race up a wall: your own head and what you wear on it). stretch: how long an arm may grow at full reach. */
export function createPeakGear(avatar, { colors = null, bare = false, stretch = 1.45 } = {}) {
  const GEAR = { ...PEAK_GEAR, ...colors };
  const root = avatar.root;
  let F = null, built = false;
  const climbG = new THREE.Group(), baseG = new THREE.Group(), wingG = new THREE.Group();
  climbG.name = "peakClimbGear";
  baseG.name = "peakBaseGear";
  wingG.name = "peakWings";
  const legGear = [], helmet = []; // [mesh, parent]: the shoes (on the legs), the helmet and its lamp
  const rigN = {}, rest = {};
  let pilotHandle = null;

  // --- the canopy, pilot chute and bridle (on the avatar's root: they fly over you) -----------------------------------
  const can = new THREE.Group();
  can.name = "peakCanopy";
  can.visible = false;
  root.add(can);
  const wing = new THREE.Group();
  can.add(wing);
  const cells = [];
  {
    const T = CANOPY, n = T.cells, span = T.span, chord = T.chord, R = 7.5; // its arc (anhedral): R m round
    const foil = new THREE.Shape();
    // an airfoil in (z: chord, back to front; y: up), its nose open as a ram-air's is
    foil.moveTo(chord * 0.5, 0.05);
    foil.bezierCurveTo(chord * 0.48, 0.32, chord * 0.2, 0.42, -chord * 0.1, 0.34);
    foil.bezierCurveTo(-chord * 0.3, 0.27, -chord * 0.45, 0.12, -chord * 0.5, 0.02);
    foil.lineTo(chord * 0.42, -0.06);
    foil.lineTo(chord * 0.5, 0.05);
    const w = span / n;
    const cellGeo = new THREE.ExtrudeGeometry(foil, { depth: w * 0.98, bevelEnabled: false, curveSegments: 6 }).rotateY(Math.PI / 2).translate(-w * 0.49, 0, 0);
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n - 0.5) * (span / R); // its angle round the arc
      const m = new THREE.Mesh(cellGeo, mat(GEAR.canopy[i % 3], "fabric"));
      m.position.set(Math.sin(a) * R, Math.cos(a) * R - R, 0);
      m.rotation.z = -a;
      m.castShadow = true;
      wing.add(m);
      cells.push({ m, a, side: Math.sign(a) || 0 });
    }
    wing.position.y = 1.55 + T.lines + 0.4; // over your shoulders by the lines' length
    // the lines: from four points under each rib to the risers at your shoulders
    const pts = [];
    for (let r = 0; r <= n; r++) {
      const a = (r / n - 0.5) * (span / R), x = Math.sin(a) * R, y = Math.cos(a) * R - R + wing.position.y - 0.05;
      for (const z of [0.55, 0.15, -0.35, -0.85].map((k) => k * chord * 0.6)) pts.push(x, y, z, Math.sign(x) * 0.22, 1.5, 0.05);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    can.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xe8e8f0, transparent: true, opacity: 0.75 })));
  }
  const pilot = new THREE.Group();
  {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 8, 0, TAU, 0, Math.PI / 2), mat("#ff2bd6", "fabric"));
    dome.scale.y = 0.6;
    pilot.add(dome);
    pilot.visible = false;
  }
  root.add(pilot);
  const bridleGeo = new THREE.BufferGeometry();
  bridleGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const bridle = new THREE.Line(bridleGeo, new THREE.LineBasicMaterial({ color: 0xffd23f }));
  bridle.visible = false;
  root.add(bridle);

  function build() {
    F = measureBody(avatar);
    if (!F) return false;
    const u = F.unit, H = F.H, node = F.node;
    // the rig's limbs (their poses, captured at rest)
    for (const n of ["Shoulder_L", "Shoulder_R", "Leg_L", "Leg_R"]) {
      let hit = null;
      avatar.model.traverse((o) => {
        if (!hit && (o.name === n || o.name.endsWith(`_${n}`) || o.name.endsWith(`_${n.replace(/_/g, "")}`))) hit = o;
      });
      if (hit) (rigN[n] = hit), (rest[n] = hit.quaternion.clone());
    }
    const waist = F.y0 + 0.2 * H;
    const loopPts = (y, off) => Array.from({ length: 48 }, (_, i) => F.Q((i / 48) * TAU - Math.PI, y, off));
    const tube = (pts, r, m, closed = false) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, "centripetal"), Math.max(24, pts.length * 3), r / u, 6, closed), m);
    // --- the harness ---
    climbG.add(tube(loopPts(waist, 0.012), 0.024, mat(GEAR.harness), true));
    const belay = new THREE.Mesh(new THREE.TorusGeometry(0.045 / u, 0.012 / u, 6, 16), mat(GEAR.harness));
    belay.position.copy(F.Q(0, waist - 0.04 / u, 0.04));
    climbG.add(belay);
    // quickdraws on the gear loops: two biners and a dogbone each, three a side
    for (const s of [-1, 1])
      for (let k = 0; k < 3; k++) {
        const th = s * (1.25 + k * 0.32), p = F.Q(th, waist - 0.02 / u, 0.025);
        const qd = new THREE.Group();
        const biner = new THREE.Mesh(new THREE.TorusGeometry(0.022 / u, 0.005 / u, 5, 12), mat("#c0c7d2", "metal"));
        biner.scale.y = 1.5;
        const bone = new THREE.Mesh(new THREE.BoxGeometry(0.018 / u, 0.07 / u, 0.008 / u), mat(GEAR.canopy[k]));
        bone.position.y = -0.05 / u;
        const b2 = biner.clone();
        b2.position.y = -0.1 / u;
        qd.add(biner, bone, b2);
        qd.position.copy(p).add(new THREE.Vector3(0, -0.03 / u, 0));
        qd.rotation.y = th;
        climbG.add(qd);
      }
    // the chalk bag at the back, its chalk showing
    const bag = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055 / u, 0.05 / u, 0.11 / u, 14), mat(GEAR.chalk));
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.05 / u, 14).rotateX(-Math.PI / 2), mat("#f8f8f2"));
    top.position.y = 0.056 / u;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.055 / u, 0.01 / u, 6, 16).rotateX(Math.PI / 2), mat("#eeeeee"));
    rim.position.y = 0.055 / u;
    bag.add(body, top, rim);
    bag.position.copy(F.Q(Math.PI, waist - 0.06 / u, 0.075));
    climbG.add(bag);
    // the helmet: the body over its rim pushed out 3 cm, a headlamp at the front
    const hMesh = new THREE.Mesh(
      overSurface(F, F.body, { thick: () => 0.028, paint: () => rgb(GEAR.helmet), keep: (c) => c.y > F.rim(Math.atan2(c.x - F.cx, c.z - F.cz)) - 0.01 / u }),
      wearMat("hard"),
    );
    hMesh.castShadow = true;
    helmet.push([hMesh, F.body]); // (its geometry is in the body mesh's own frame)
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06 / u, 0.035 / u, 0.03 / u), mat("#222222"));
    lamp.position.copy(F.Q(0, F.rim(0) + 0.035 / u, 0.04));
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.013 / u, 12), mat("#fff8c8", "glow"));
    lens.position.set(0, 0, 0.016 / u);
    lamp.add(lens);
    helmet.push([lamp, node]);
    // leg loops round each leg's top, climbing shoes over its foot
    for (const m of [...F.legs, ...F.feet]) {
      const Mx = F.inNode(m);
      const box = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position).applyMatrix4(Mx);
      const hi = box.max.y, lo = box.min.y, isFoot = F.feet.includes(m);
      if (!isFoot && F.legs.includes(m)) {
        const r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 0.012 / u;
        const loop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014 / u, 6, 18).rotateX(Math.PI / 2), mat(GEAR.harness));
        loop.position.set((box.min.x + box.max.x) / 2, Math.min(hi, waist) - 0.03 / u, (box.min.z + box.max.z) / 2);
        climbG.add(loop);
      }
      const cut = lo + (hi - lo) * (isFoot ? 1 : 0.38), rand = lo + (hi - lo) * (isFoot ? 0.35 : 0.12);
      const g = overSurface(F, m, { thick: () => 0.012, paint: (v) => (v.y < rand ? [0.08, 0.08, 0.09] : rgb(GEAR.shoes)), keep: (c) => c.y < cut, M: Mx });
      const shoe = new THREE.Mesh(g, wearMat("cloth"));
      shoe.castShadow = true;
      legGear.push([shoe, m]);
    }
    // --- BASE: the container on the back (a pillow over the body there), its straps, the pilot chute's handle ---
    {
      const ya = F.y0 + 0.26 * H, yb = F.y0 + 0.72 * H, nu = 16, nv = 14, pts = [], ix = [], cols = [];
      const c0 = rgb(GEAR.container), c1 = rgb("#ff2bd6");
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const su = i / nu, sv = j / nv, th = Math.PI + (su - 0.5) * 1.7, y = ya + (yb - ya) * sv;
          const off = 0.012 + 0.085 * Math.pow(Math.sin(Math.PI * su), 0.6) * Math.pow(Math.sin(Math.PI * sv), 0.6);
          const p = F.Q(th, y, off);
          pts.push(p.x, p.y, p.z);
          const trim = su < 0.06 || su > 0.94 || sv < 0.05 || sv > 0.95;
          cols.push(...(trim ? c1 : c0));
        }
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
          ix.push(a, b, c, b, d, c);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      const cont = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
      cont.castShadow = true;
      baseG.add(cont);
      // the straps: from the container's top over each shoulder to the chest
      for (const s of [-1, 1]) {
        const path = [F.Q(Math.PI - s * 0.45, yb - 0.02 / u, 0.03), F.Q(Math.PI - s * 0.9, yb + 0.06 / u, 0.02), F.Q(s * 1.4, yb + 0.02 / u, 0.018), F.Q(s * 0.5, F.y0 + 0.5 * H, 0.016), F.Q(s * 0.25, waist + 0.02 / u, 0.016)];
        baseG.add(tube(path, 0.016, mat("#141a12")));
      }
      // the pilot chute's pouch at the bottom of the container, its handle out
      const pouch = new THREE.Mesh(new THREE.CylinderGeometry(0.06 / u, 0.06 / u, 0.03 / u, 14).rotateX(Math.PI / 2), mat("#1d2719"));
      pouch.position.copy(F.Q(Math.PI, ya + 0.02 / u, 0.03));
      pouch.lookAt(F.Q(Math.PI, ya + 0.02 / u, 0.5));
      baseG.add(pouch);
      pilotHandle = new THREE.Mesh(new THREE.SphereGeometry(0.022 / u, 10, 8), mat("#ff2bd6"));
      pilotHandle.position.copy(F.Q(Math.PI + 0.5, ya + 0.01 / u, 0.05));
      baseG.add(pilotHandle);
    }
    // --- a wingsuit's wings: shoulder to hip each side, and between the legs ---
    {
      const W = mat(GEAR.wingsuit, "fabric"), sh = F.y0 + 0.62 * H, hip = F.y0 + 0.1 * H;
      for (const s of [-1, 1]) {
        const a = F.Q(s * Math.PI / 2, sh, 0.01), b = F.Q(s * Math.PI / 2, hip, 0.01);
        const tip = a.clone().add(new THREE.Vector3(s * 0.42 / u, -0.04 / u, -0.06 / u));
        const g = new THREE.BufferGeometry().setFromPoints([a, tip, b]);
        g.setIndex([0, 1, 2]);
        g.computeVertexNormals();
        wingG.add(new THREE.Mesh(g, W));
      }
      const c = F.Q(Math.PI, hip, 0.02), l = F.Q(-Math.PI / 2, F.y0 - 0.05 / u, 0.02), r = F.Q(Math.PI / 2, F.y0 - 0.05 / u, 0.02);
      const tail = new THREE.BufferGeometry().setFromPoints([l, r, c.clone().add(new THREE.Vector3(0, -0.28 / u, -0.1 / u))]);
      tail.setIndex([0, 1, 2]);
      tail.computeVertexNormals();
      wingG.add(new THREE.Mesh(tail, W));
    }
    node.add(climbG, baseG, wingG);
    built = true;
    return true;
  }

  function show({ climb = false, base = false, wingsuit = false } = {}) {
    if ((climb || base) && !built && !build()) return;
    if (!built) return;
    climbG.visible = climb;
    if (!climb) for (const n of ["Shoulder_L", "Shoulder_R"]) rigN[n]?.scale.setScalar(1); // (poseClimb's stretch)
    baseG.visible = base;
    wingG.visible = base && wingsuit;
    const put = (list, on) => {
      for (const [m, parent] of list) {
        if (on && m.parent !== parent) parent.add(m);
        if (!on && m.parent) m.parent.remove(m);
      }
    };
    put(legGear, climb);
    put(helmet, !bare && (climb || base)); // (a helmet for BASE too)
    if (!base) {
      can.visible = pilot.visible = bridle.visible = false;
      if (pilotHandle) pilotHandle.visible = true;
    }
  }

  // --- poses (after avatar.update) ---------------------------------------------------------------------------------------
  const tq = new THREE.Quaternion(), pq = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vw = new THREE.Vector3();
  /** Turns limb node n so it points (from its rest way, ±x for an arm, down for a leg) along world direction d. */
  function aim(n, d, armSide = 0, k = 1) {
    const node = rigN[n];
    if (!node || !rest[n]) return;
    node.parent.getWorldQuaternion(pq);
    vb.copy(d).normalize().applyQuaternion(pq.invert()); // (into the parent's frame)
    va.set(armSide || 0, armSide ? 0 : -1, 0).applyQuaternion(rest[n]);
    tq.setFromUnitVectors(va, vb).multiply(rest[n]);
    node.quaternion.slerp(tq, k);
  }
  /** On the wall: each limb at its world point (Vector3s), or null for one left as the avatar posed it. */
  let armLen = 0; // m, the shoulder to the mitten
  function poseClimb(at) {
    if (!built) return;
    if (!armLen && rigN.Shoulder_R) {
      const hand = root.getObjectByName("Hand_R") ?? root.getObjectByName("Hand_L");
      const sh = hand && root.getObjectByName(hand.name.replace("Hand", "Shoulder"));
      armLen = sh ? hand.getWorldPosition(va).distanceTo(sh.getWorldPosition(vb)) || 0.45 : 0.45;
    }
    for (const [n, L, s] of [["Shoulder_L", "lh", -1], ["Shoulder_R", "rh", 1], ["Leg_L", "lf", 0], ["Leg_R", "rf", 0]]) {
      const node = rigN[n], p = at?.[L];
      if (!node || !p) continue;
      node.getWorldPosition(vw);
      const far = va.copy(p).sub(vw).length();
      aim(n, va, s);
      // the arm reaches for its hold: a little longer at full stretch, bent (shorter) close in, the mitten on the rock
      if (s && armLen) node.scale.setScalar(1).setX(Math.max(0.82, Math.min(stretch, far / armLen)));
    }
  }
  /** In freefall: belly to earth (0) the box position, tracking (1) arms back along you, legs straight. */
  function poseAir(track = 0, t = 0) {
    if (!built) return;
    root.updateMatrixWorld(true);
    const k = Math.max(0, track), flat = Math.max(0, -track), wob = Math.sin(t * 7) * 0.04;
    for (const [n, s] of [["Shoulder_L", -1], ["Shoulder_R", 1]]) {
      // in the root's frame (you're pitched flat: its +y is ahead of you, its −z is down): the arms out and up (forward)
      // in the box, back along your sides in a track
      vw.set(s * (0.9 - 0.75 * k + 0.2 * flat), 0.45 - 1.05 * k + wob, 0.25 + 0.2 * k).applyQuaternion(root.getWorldQuaternion(pq));
      aim(n, vw, s);
    }
    for (const [n, s] of [["Leg_L", -1], ["Leg_R", 1]]) {
      vw.set(s * (0.25 + 0.2 * flat - 0.15 * k), -1, 0.55 - 0.5 * k).applyQuaternion(root.getWorldQuaternion(pq));
      aim(n, vw, 0);
    }
  }
  /** Under the canopy: hands up on the toggles, pulled down as you brake. */
  function poseCanopy(bL, bR) {
    if (!built) return;
    for (const [n, s, b] of [["Shoulder_L", -1, bL], ["Shoulder_R", 1, bR]]) {
      vw.set(s * 0.35, 1 - 1.5 * b, 0.25 + 0.3 * b).applyQuaternion(root.getWorldQuaternion(pq));
      aim(n, vw, s);
    }
  }

  const V = new THREE.Vector3(), Wd = new THREE.Vector3();
  /** The canopy's state: phase (pilot | bridle | inflate | open | null), how open (0..1), the toggles, your velocity (world). */
  function canopy({ phase = null, open = 0, bL = 0, bR = 0, v = null, t = 0 } = {}) {
    if (!phase) {
      can.visible = pilot.visible = bridle.visible = false;
      if (pilotHandle) pilotHandle.visible = true;
      return;
    }
    if (pilotHandle) pilotHandle.visible = false;
    root.updateMatrixWorld(true);
    // the pilot chute: thrown out, then trailing up the airflow (against your velocity), pulling the bridle
    const pk = phase === "pilot" ? 0.4 : phase === "bridle" ? 1 : 1.4;
    Wd.set(-(v?.x ?? 0), -(v?.y ?? -1), -(v?.z ?? 0)).normalize();
    pilot.visible = bridle.visible = true;
    V.copy(root.position).addScaledVector(Wd, 1.8 + 4.2 * pk);
    if (phase === "open") V.set(0, 0, 0).add(root.position).add(new THREE.Vector3(0, 1.55 + CANOPY.lines + 1.4, -1.2).applyQuaternion(root.quaternion));
    pilot.position.copy(root.worldToLocal(V.clone()));
    pilot.lookAt(root.localToWorld(new THREE.Vector3(0, 1.3, 0)));
    pilot.rotateX(-Math.PI / 2);
    const bp = bridle.geometry.attributes.position;
    bp.setXYZ(0, 0, 1.0, -0.15);
    bp.setXYZ(1, pilot.position.x, pilot.position.y, pilot.position.z);
    bp.needsUpdate = true;
    // the canopy: out of its bag and inflating, spreading from the middle
    can.visible = phase === "inflate" || phase === "open";
    const k = phase === "open" ? 1 : Math.max(0.05, open);
    wing.scale.set(0.25 + 0.75 * k, 0.3 + 0.7 * k, 0.5 + 0.5 * k);
    for (const c of cells) {
      // the toggles pull the tail of each side down (outer cells most)
      const b = c.side < 0 ? bL : c.side > 0 ? bR : (bL + bR) / 2, w = Math.min(1, Math.abs(c.a) * 1.6 + 0.3);
      c.m.rotation.x = -b * 0.35 * w + (phase === "open" ? 0 : Math.sin(t * 20 + c.a * 9) * 0.08 * (1 - k));
    }
  }

  return {
    get built() {
      return built;
    },
    show,
    poseClimb,
    poseAir,
    poseCanopy,
    canopy,
    get canopyGroup() {
      return can;
    },
    dispose() {
      climbG.removeFromParent();
      baseG.removeFromParent();
      wingG.removeFromParent();
      for (const [m] of [...legGear, ...helmet]) m.removeFromParent(), m.geometry.dispose();
      can.removeFromParent();
      pilot.removeFromParent();
      bridle.removeFromParent();
      for (const n of Object.keys(rigN)) if (rest[n]) rigN[n].quaternion.copy(rest[n]);
    },
  };
}
