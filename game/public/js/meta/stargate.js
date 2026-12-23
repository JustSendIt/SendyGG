// Sendy Universe's portals as star gates (the owner, 2026-12-06: "also make sure all portals are like star gates with
// intelligent design like the crystal palace"), in the palace's own language (palace.js, palace-rail.js): a faceted
// ring of pearl crystal banded in gilt and set with gilt lozenges, resting in two stone cradles on a twelve-sided
// stepped dais; a crown of five crystal rays in turned gilt collars rising from its upper arc, each tipped with a gem,
// a keystone gem at its top; inside, a neon rim and a swirling horizon. The gems, the rim and the horizon burn the
// colour of where the gate goes (its district's, its world's); the stone, crystal and gilt are the palace's.
//
// What it costs: gates standing near each other (the Ascension Deck's ring of them) are drawn together, three instanced
// draws for the lot (the stone, crystal and gilt; the glow; the horizon); a gate on its own is three. Each gate's
// `mesh` is an anchor (labels.js, world.js): setting its `visible` shows or hides that one gate's instances (a gate the
// camera passes through steps aside).
//   starGates(root, gates, { time }) → [{ x, y, z, ry, to, href, color, mesh, label }]  (as islands.js addPortals)
//   gates: [{ x, y, z, ry, to, href, color, label }]; time: the horizons' clock ({ value }, islands.js portalTime)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, glowColor, neon, paint, toy } from "./mats.js";

const PEARL = "#f4f0ff", STONE = "#f6f3ec", IVORY = "#efe9dc", GOLD = "#e2b65a"; // (palace.js's)
/** The gate's measures (m): the dais's height, the crystal ring's centreline radius and tube, its centre's height, the horizon's radius. */
export const GATE = { base: 0.3, ring: 2.0, tube: 0.2, y: 2.52, horizon: 1.8, cluster: 40 };

const strip = (geo, keepUv = false) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "color" && !(keepUv && k === "uv")) g.deleteAttribute(k);
  return g;
};
/** Turned about y (a lathe), as palace-rail.js's finials: [radius, y] up its profile. */
const turned = (profile, sides) => strip(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides));
/** A point on the ring's face: `a` round from +x (rad, counter-clockwise looking at its front), `r` out from its middle. */
const onRing = (a, r) => [Math.cos(a) * r, GATE.y + Math.sin(a) * r];

let parts = null;
/** The gate's geometry in its own frame (the ring upright across z, its foot at y 0), made once: solid, glow, horizon. */
function gateParts() {
  if (parts) return parts;
  const { base, ring, tube, y } = GATE;
  const solid = [], glow = [];
  const S = (g, c) => solid.push(paint(strip(g), c));
  // the dais: two steps, twelve-sided as the palace's tiers, a gilt band round the lower one's top
  S(new THREE.CylinderGeometry(2.4, 2.45, 0.16, 12).translate(0, 0.08, 0), IVORY);
  S(new THREE.CylinderGeometry(2.05, 2.1, base - 0.16, 12).translate(0, 0.16 + (base - 0.16) / 2, 0), STONE);
  S(new THREE.TorusGeometry(2.42, 0.035, 4, 48).rotateX(Math.PI / 2).translate(0, 0.16, 0), GOLD);
  // the ring: faceted pearl crystal, gilt bands round both faces and its outer edge, an inner gilt lip
  S(new THREE.TorusGeometry(ring, tube, 6, 48).translate(0, y, 0), PEARL);
  for (const z of [-0.17, 0.17]) S(new THREE.TorusGeometry(ring, 0.045, 4, 48).translate(0, y, z), GOLD);
  S(new THREE.TorusGeometry(ring + tube, 0.04, 4, 48).translate(0, y, 0), GOLD);
  // twelve gilt lozenges set in each face
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + Math.PI / 12, [x, yy] = onRing(a, ring);
    for (const z of [-0.2, 0.2]) S(new THREE.OctahedronGeometry(0.075).scale(0.55, 1, 0.3).rotateZ(a - Math.PI / 2).translate(x, yy, z), GOLD);
  }
  // two stone cradles it rests in, gilt caps
  for (const sx of [-1, 1]) {
    const x = sx * 1.4, top = y - Math.sqrt((ring + tube) ** 2 - x * x) + 0.08;
    S(new THREE.BoxGeometry(0.5, top - base, 0.55).translate(x, base + (top - base) / 2, 0), STONE);
    S(new THREE.BoxGeometry(0.58, 0.06, 0.63).translate(x, top, 0), GOLD);
  }
  // the crown: five crystal rays out of the upper arc in turned gilt collars, the middle one longest; a gem at each tip
  const R0 = ring + tube;
  [[30, 0.55], [60, 0.8], [90, 1.05], [120, 0.8], [150, 0.55]].forEach(([deg, len]) => {
    const a = (deg * Math.PI) / 180, rot = (g) => g.rotateZ(a - Math.PI / 2);
    const [cx, cy] = onRing(a, R0 + 0.05);
    solid.push(paint(rot(turned([[0.15, 0], [0.17, 0.04], [0.12, 0.09], [0.13, 0.13], [0.09, 0.16]], 8)).translate(cx, cy, 0), GOLD));
    const [rx, ry] = onRing(a, R0 + 0.2 + len / 2);
    S(rot(new THREE.ConeGeometry(0.11, len, 6)).translate(rx, ry, 0), PEARL);
    const [gx, gy] = onRing(a, R0 + 0.22 + len);
    glow.push(strip(new THREE.OctahedronGeometry(0.085).translate(gx, gy, 0)));
  });
  // the keystone: a tall gem set into the ring's top, in front of the middle ray's foot
  glow.push(strip(new THREE.OctahedronGeometry(0.24).scale(0.75, 1.35, 0.5).translate(0, y + ring, 0)));
  // the neon rim inside the crystal, and a ring of light on the dais
  glow.push(strip(new THREE.TorusGeometry(ring - tube + 0.02, 0.055, 6, 48).translate(0, y, 0)));
  glow.push(strip(new THREE.RingGeometry(1.55, 1.65, 36).rotateX(-Math.PI / 2).translate(0, base + 0.01, 0)));
  parts = {
    solid: mergeGeometries(solid, false),
    glow: mergeGeometries(glow, false),
    horizon: strip(new THREE.CircleGeometry(GATE.horizon, 40).translate(0, y, 0), true),
  };
  return parts;
}

const horizons = new Map();
/** The swirling horizon (islands.js's portal swirl), its colour each gate's own (the instance colour). */
function horizonMaterial(time) {
  if (horizons.has(time)) return horizons.get(time);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    vertexShader: `varying vec2 vUv; varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #endif
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vColor;
      void main() {
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
        float s = sin(a * 3.0 + r * 9.0 - uTime * 4.0) * 0.5 + 0.5;
        float ripple = 0.5 + 0.5 * sin(r * 22.0 - uTime * 2.5); // (rings of light falling in toward its middle)
        float glow = smoothstep(1.0, 0.2, r);
        vec3 c = mix(vColor * 0.4, vec3(1.0), pow(s, 6.0) * 0.6) * (0.5 + 1.6 * s + 0.25 * ripple) * glow;
        gl_FragColor = vec4(c * 0.9, glow * (0.3 + 0.4 * s));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  m.name = "Neon_stargate_horizon";
  horizons.set(time, m);
  return m;
}

/** Gates near each other, together (one set of instanced draws each): the first gate of a group within `GATE.cluster` m. */
function clusters(gates) {
  const out = [];
  for (const g of gates) {
    const c = out.find((q) => Math.hypot(q[0].x - g.x, (q[0].y ?? 0) - (g.y ?? 0), q[0].z - g.z) < GATE.cluster);
    if (c) c.push(g);
    else out.push([g]);
  }
  return out;
}

export function starGates(root, gates = [], { time = { value: 0 } } = {}) {
  const P = gateParts();
  const solidMat = toy(undefined, { vertexColors: true, rough: 0.3, metal: 0.05, flat: true, rim: PAL.white, rimStrength: 0.5, name: "Stargate" });
  const glowMat = neon("#ffffff", 2.4, { name: "stargate" }); // (× each gate's colour: the instance colour)
  const out = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), none = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const group of clusters(gates)) {
    const meshes = [new THREE.InstancedMesh(P.solid, solidMat, group.length), new THREE.InstancedMesh(P.glow, glowMat, group.length), new THREE.InstancedMesh(P.horizon, horizonMaterial(time), group.length)];
    meshes.forEach((m, k) => {
      m.name = ["stargates", "Neon_stargates", "stargate-horizons"][k];
      m.castShadow = false; // (glowing rings on plinths, a dozen of them in the shadow's box on the Deck: draws for nothing you'd miss)
      m.receiveShadow = k === 0;
      root.add(m);
    });
    const mats = group.map((g) => m4.clone().compose(new THREE.Vector3(g.x, g.y ?? 0, g.z), q.setFromAxisAngle(up, g.ry ?? 0), one));
    group.forEach((g, i) => {
      const color = glowColor(g.color ?? "#b45aff"); // (the worlds' lights are white, not pink: mats.js)
      for (const m of meshes) m.setMatrixAt(i, mats[i]);
      meshes[1].setColorAt(i, new THREE.Color(color));
      meshes[2].setColorAt(i, new THREE.Color(color));
      // its anchor: where its label hangs; `visible` shows or hides this gate alone
      const anchor = new THREE.Object3D();
      anchor.name = "starGate";
      anchor.position.set(g.x, g.y ?? 0, g.z);
      anchor.userData = { to: g.to, color };
      let shown = true;
      Object.defineProperty(anchor, "visible", {
        get: () => shown,
        set(v) {
          if ((v = Boolean(v)) === shown) return;
          shown = v;
          for (const m of meshes) {
            m.setMatrixAt(i, v ? mats[i] : none);
            m.instanceMatrix.needsUpdate = true;
          }
        },
      });
      root.add(anchor);
      out.push({ x: g.x, z: g.z, y: g.y ?? 0, ry: g.ry ?? 0, to: g.to, href: g.href, color, mesh: anchor, label: g.label });
    });
    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  return out;
}
