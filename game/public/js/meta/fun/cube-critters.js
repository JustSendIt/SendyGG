// The ten little characters that pop out of a Send Block (cube-powers.js), built from painted parts in the quirks' toy
// finish (quirk-models.js): big glossy eyes, white shoes, neon only where something glows. All our own.
//
//   const c = critter(i);  scene.add(c.root);  c.pose({ phase, speed, h, look }, dt, t, reduced);  c.dispose();
//
// Origin at the feet, facing +Z, about 0.8 m tall. Every one runs on two legs (Sproing hops on his coil), looks back over
// its shoulder at whoever is after it (`look`: radians from its own facing), tumbles when it leaps, and pants with its
// tongue out once it's out of breath; what makes it itself (a cap that swings, sticks that drum, a can that fizzes)
// moves all the while.
import * as THREE from "three";
import { PAL } from "../mats.js";
import { mesh, part } from "./quirk-models.js";

const S = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const C = (rt, rb, h, n = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, n, 1, open);
const K = (r, h, n = 14) => new THREE.ConeGeometry(r, h, n);
const B = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const T = (r, tube, a = Math.PI * 2, n = 24) => new THREE.TorusGeometry(r, tube, 8, n, a);
const WHITE = "#ffffff", INK = "#141a12", SHOE = "#f7f9f3", TONGUE = "#ff6f91";
const grp = (...kids) => {
  const g = new THREE.Group();
  g.add(...kids.filter(Boolean));
  return g;
};

/** A leg from its hip at (x, y): a thin leg and a white shoe with a lime sole. */
function leg(x, y, color) {
  const g = grp(mesh([part(C(0.035, 0.035, y - 0.07, 8), color, { at: [0, -(y - 0.07) / 2, 0] }), part(S(0.085, 12, 9), SHOE, { at: [0, -y + 0.07, 0.035], s: [0.9, 0.72, 1.35] }), part(C(0.078, 0.078, 0.028, 14), PAL.acid, { at: [0, -y + 0.016, 0.035], s: [0.92, 1, 1.38] })], "gloss", { name: "cubeLeg" }));
  g.position.set(x, y, 0);
  return g;
}
/** An arm from its shoulder: a thin arm and a round mitten. */
function arm(x, y, color, { len = 0.17, r = 0.055, mitt = SHOE } = {}) {
  const g = grp(mesh([part(C(0.028, 0.028, len, 8), color, { at: [0, -len / 2, 0] }), part(S(r, 10, 8), mitt, { at: [0, -len, 0] })], "gloss", { name: "cubeArm" }));
  g.position.set(x, y, 0);
  return g;
}
/** The face at (y, z): eyes that look about (`pupils`), a mouth, and the tongue it pants with. */
function face(y, z, { gap = 0.17, r = 0.078, brow = null, mouth = true } = {}) {
  const white = mesh([-1, 1].map((k) => part(S(r, 14, 10), WHITE, { at: [k * gap * 0.5, y, z], s: [1, 1.18, 0.62] })), "gloss", { shadow: false, name: "cubeEyes" });
  const pupils = mesh([-1, 1].flatMap((k) => [part(S(r * 0.55, 10, 8), "#10160c", { at: [k * gap * 0.5, y, z + r * 0.42], s: [1, 1.12, 0.5] }), part(S(r * 0.2, 6, 5), WHITE, { at: [k * gap * 0.5 + r * 0.2, y + r * 0.24, z + r * 0.68] })]), "gloss", { shadow: false, name: "cubePupils" });
  const lips = mouth ? mesh([part(S(0.045, 12, 8), "#2b0d16", { at: [0, y - r * 1.75, z + 0.012], s: [1.25, 0.8, 0.45] })], "gloss", { shadow: false, name: "cubeMouth" }) : null;
  const tongue = mesh([part(S(0.036, 10, 8), TONGUE, { at: [0, -0.03, 0.012], s: [0.85, 1.35, 0.42] })], "gloss", { shadow: false, name: "cubeTongue" });
  tongue.position.set(0, y - r * 1.75, z + 0.025);
  tongue.visible = false;
  const brows = brow ? mesh([-1, 1].map((k) => part(B(0.085, 0.022, 0.03), brow, { at: [k * gap * 0.5, y + r * 1.55, z + 0.01], rot: [0, 0, k * 0.3] })), "solid", { shadow: false, name: "cubeBrows" }) : null;
  return { root: grp(white, pupils, lips, tongue, brows), pupils, tongue };
}

/** A coil: `turns` round, radius r, from y 0 to h. */
function coil(turns, r, h, tube, color) {
  const pts = Array.from({ length: turns * 12 + 1 }, (_, i) => new THREE.Vector3(Math.cos((i / 12) * Math.PI * 2) * r, (i / (turns * 12)) * h, Math.sin((i / 12) * Math.PI * 2) * r));
  return part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 14, tube, 7), color);
}

// Each: { body: [what rides on the legs], hip, legs (their color), face, arms, own(t, k, reduced, inAir) (its own moving
// parts), hop(t, k) (m it bounces by itself) }  (k: how hard it's running, 0–1)
const MAKE = [
  // Floofmoon: a crescent in a nightcap, a star on its tip
  () => {
    const moon = mesh([part(T(0.2, 0.13, Math.PI * 1.32, 26), "#ffe9a8", { rot: [0, 0, Math.PI * 0.34], s: [1, 1.15, 0.95], at: [0.05, 0.36, 0] }), ...[[-0.2, 0.42, 0.11, 0.035], [-0.12, 0.2, 0.12, 0.028], [-0.24, 0.3, 0.1, 0.022]].map(([x, y, z, r]) => part(S(r, 8, 6), "#e8c76a", { at: [x, y, z], s: [1, 1, 0.4] }))], "gloss", { name: "floofmoon" });
    const cap = grp(mesh([part(T(0.12, 0.034), WHITE, { rot: [Math.PI / 2, 0, 0] }), part(K(0.125, 0.3, 16), PAL.lime, { at: [0, 0.14, 0] })], "solid", { name: "cap" }), mesh([part(new THREE.OctahedronGeometry(0.055, 0), PAL.gold, { at: [0, 0.32, 0], mul: 1.9 })], "neon", { name: "capStar" }));
    cap.position.set(-0.05, 0.62, 0);
    cap.rotation.z = 0.35;
    const f = face(0.4, 0.14, { gap: 0.15, r: 0.066 });
    f.root.position.x = -0.13;
    return { body: [moon, cap], face: f, hip: 0.22, legs: "#c79a3c", arms: "#e8c76a", armY: 0.3, armX: 0.24, own: (t, k, still) => void (cap.rotation.z = 0.35 + (still ? 0 : Math.sin(t * 7) * (0.12 + k * 0.3))) };
  },
  // Peewee: a rocket the size of a boot, his flame puffing
  () => {
    const hull = mesh([part(S(0.19, 18, 14), PAL.lime, { at: [0, 0.3, 0], s: [1, 1.35, 1] }), part(K(0.1, 0.16, 16), INK, { at: [0, 0.6, 0] }), part(C(0.13, 0.16, 0.07, 16), INK, { at: [0, 0.07, 0] }), ...[0, 1, 2].map((i) => part(B(0.03, 0.17, 0.13), "#6fae12", { at: [Math.sin((i * 2.094) + Math.PI) * 0.19, 0.16, Math.cos((i * 2.094) + Math.PI) * 0.19], rot: [0, i * 2.094 + Math.PI, 0] }))], "gloss", { name: "peewee" });
    const flame = mesh([part(K(0.075, 0.2, 10), PAL.gold, { at: [0, -0.1, 0], rot: [Math.PI, 0, 0], mul: 2 })], "neon", { name: "peeweeFlame" });
    flame.position.y = 0.05;
    return { body: [hull, flame], face: face(0.37, 0.165, { gap: 0.18, r: 0.082 }), hip: 0.2, legs: "#5c9410", arms: "#6fae12", armY: 0.28, armX: 0.19, own: (t, k, still) => void flame.scale.setScalar(still ? 0.7 : 0.55 + k * 0.5 + Math.sin(t * 38) * 0.12) };
  },
  // Big Bean: all chest and arms, a sweatband, no neck
  () => {
    const bean = mesh([part(S(0.22, 18, 14), PAL.orange, { at: [0, 0.38, 0], s: [1.12, 1.18, 0.95] }), part(S(0.17, 16, 12), PAL.orange, { at: [0, 0.16, 0], s: [1, 0.9, 0.95] }), part(S(0.09, 10, 8), "#ffa566", { at: [-0.09, 0.27, 0.15], s: [1, 0.8, 0.5] }), part(S(0.09, 10, 8), "#ffa566", { at: [0.09, 0.27, 0.15], s: [1, 0.8, 0.5] }), part(T(0.215, 0.026), WHITE, { at: [0, 0.545, 0], rot: [Math.PI / 2, 0, 0], s: [1.02, 1, 0.9] }), part(T(0.212, 0.012), PAL.acid, { at: [0, 0.545, 0], rot: [Math.PI / 2, 0, 0], s: [1.09, 1, 0.97] })], "gloss", { name: "bigBean" });
    const big = (x) => {
      const g = grp(mesh([part(S(0.085, 12, 9), PAL.orange, { at: [0, -0.02, 0] }), part(S(0.1, 12, 9), "#f07a2c", { at: [0, -0.12, 0.02], s: [0.85, 1.05, 0.9] }), part(S(0.085, 12, 9), PAL.orange, { at: [0, -0.24, 0.05] })], "gloss", { name: "beanArm" }));
      g.position.set(x, 0.42, 0);
      return g;
    };
    return { body: [bean], face: face(0.44, 0.175, { gap: 0.17, r: 0.07, brow: "#5a2508" }), hip: 0.16, legs: "#d9651c", armsOwn: [big(-0.28), big(0.28)] };
  },
  // Blubble: a bubble with a little sea-green diver inside
  () => {
    const diver = grp(mesh([part(S(0.14, 16, 12), "#19b5a5", { at: [0, 0, 0], s: [1, 1.1, 0.95] }), part(K(0.07, 0.13, 8), "#7dffea", { at: [0, 0.17, -0.02], rot: [-0.4, 0, 0], s: [0.4, 1, 1] }), part(S(0.06, 8, 6), "#7dffea", { at: [-0.15, -0.02, 0], s: [1.1, 0.7, 0.35] }), part(S(0.06, 8, 6), "#7dffea", { at: [0.15, -0.02, 0], s: [1.1, 0.7, 0.35] })], "gloss", { name: "blubble" }));
    diver.position.y = 0.36;
    const skin = bubbleSkin(0.3);
    skin.position.y = 0.36;
    return { body: [diver, skin], face: face(0.39, 0.125, { gap: 0.14, r: 0.064 }), hip: 0.14, legs: "#12897d", own: (t, k, still) => void (still || ((diver.position.y = 0.36 + Math.sin(t * 5) * 0.025), skin.scale.set(1 + Math.sin(t * 9) * 0.035, 1 + Math.sin(t * 9 + 2) * 0.05, 1 + Math.cos(t * 8) * 0.035))) };
  },
  // Sprig: a flowerpot with a flower that turns its face to you
  () => {
    const pot = mesh([part(C(0.21, 0.15, 0.3, 18), "#d9763d", { at: [0, 0.24, 0] }), part(C(0.24, 0.24, 0.075, 18), "#e88a4c", { at: [0, 0.41, 0] }), part(C(0.2, 0.2, 0.02, 18), "#3b2616", { at: [0, 0.445, 0] })], "solid", { name: "sprig" });
    const bloom = grp(
      mesh([part(C(0.02, 0.026, 0.24, 8), "#3f9e2a", { at: [0, 0.12, 0] }), part(S(0.07, 10, 7), "#58c23a", { at: [0.075, 0.08, 0], s: [1.2, 0.35, 0.6], rot: [0, 0, 0.5] }), part(S(0.07, 10, 7), "#58c23a", { at: [-0.075, 0.13, 0], s: [1.2, 0.35, 0.6], rot: [0, 0, -0.5] })], "solid", { name: "stem" }),
    );
    const head = grp(mesh([...Array.from({ length: 8 }, (_, i) => part(S(0.062, 10, 7), WHITE, { at: [Math.cos((i / 8) * Math.PI * 2) * 0.1, Math.sin((i / 8) * Math.PI * 2) * 0.1, 0], s: [1, 1, 0.45] })), part(S(0.07, 12, 9), PAL.gold, { s: [1, 1, 0.65], at: [0, 0, 0.02] })], "gloss", { name: "petals" }));
    head.position.set(0, 0.27, 0.02);
    bloom.add(head);
    bloom.position.y = 0.44;
    return { body: [pot, bloom], face: face(0.27, 0.175, { gap: 0.17, r: 0.07 }), hip: 0.16, legs: "#a5522a", arms: "#58c23a", armY: 0.32, armX: 0.21, own: (t, k, still) => void (still || ((head.rotation.z = t * (0.8 + k * 6)), (bloom.rotation.x = -k * 0.45 + Math.sin(t * 6) * 0.08))) };
  },
  // Glitterball: a mirror ball in shades
  () => {
    const g = new THREE.IcosahedronGeometry(0.25, 2), col = ["#dfe7ee", "#ffffff", "#b9c6d2", "#9fe0ff", "#c6f000", "#ffd27a"];
    // (its little mirrors: each face its own color)
    const faces = g.index ? g.toNonIndexed() : g, n = faces.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) c.set(col[(Math.floor(i / 3) * 7) % (Math.floor(i / 3) % 4 ? 3 : col.length)]).toArray(a, i * 3);
    faces.deleteAttribute("uv");
    faces.computeVertexNormals();
    faces.setAttribute("color", new THREE.BufferAttribute(a, 3));
    const ball = mesh(faces, "gloss", { name: "glitterball" });
    ball.position.y = 0.4;
    const cap = mesh([part(C(0.06, 0.08, 0.06, 12), PAL.gold, { at: [0, 0.66, 0] }), part(T(0.035, 0.011), PAL.gold, { at: [0, 0.715, 0] })], "metal", { name: "ballCap" });
    const shades = mesh([part(B(0.15, 0.085, 0.03), INK, { at: [-0.09, 0.42, 0.24] }), part(B(0.15, 0.085, 0.03), INK, { at: [0.09, 0.42, 0.24] }), part(B(0.36, 0.022, 0.03), INK, { at: [0, 0.455, 0.235] })], "gloss", { name: "shades" });
    const shine = mesh([part(B(0.05, 0.012, 0.004), PAL.acid, { at: [-0.1, 0.44, 0.258], rot: [0, 0, 0.6], mul: 1.5 }), part(B(0.05, 0.012, 0.004), PAL.acid, { at: [0.08, 0.44, 0.258], rot: [0, 0, 0.6], mul: 1.5 })], "neon", { name: "shadesShine" });
    const f = face(0.42, 0.2, { r: 0.05 });
    f.root.children[0].visible = f.pupils.visible = false; // (behind the shades)
    return { body: [ball, cap, shades, shine], face: f, hip: 0.18, legs: INK, arms: "#b9c6d2", armY: 0.38, armX: 0.24, own: (t, k, still) => void (still || (ball.rotation.y = t * (1.4 + k * 4))) };
  },
  // Sproing: a head on a spring; he hops, he can't help it
  () => {
    const spring = mesh([coil(4, 0.105, 0.34, 0.022, "#c9d2dc")], "metal", { name: "sproing" });
    const foot = mesh([part(S(0.15, 16, 10), SHOE, { at: [0, 0.05, 0.03], s: [1, 0.42, 1.25] }), part(C(0.14, 0.14, 0.03, 18), PAL.acid, { at: [0, 0.014, 0.03], s: [1, 1, 1.25] })], "gloss", { name: "sproingFoot" });
    const head = grp(mesh([part(S(0.18, 18, 14), "#38b6ff", { at: [0, 0.13, 0], s: [1.08, 0.95, 1] }), part(S(0.05, 10, 8), PAL.gold, { at: [0, 0.37, 0] }), part(C(0.012, 0.012, 0.09, 6), INK, { at: [0, 0.32, 0] })], "gloss", { name: "sproingHead" }));
    const f = face(0.16, 0.16, { gap: 0.17, r: 0.075 });
    head.add(f.root);
    return {
      bodyless: true, body: [spring, foot, head], face: f, faceIn: true, hip: 0,
      own: (t, k, still, air) => {
        const s = still ? 1 : air ? 1.35 : 1 + Math.sin(t * 13) * (0.14 + k * 0.24);
        spring.position.y = 0.07;
        spring.scale.y = s;
        head.position.y = 0.07 + 0.34 * s;
        head.rotation.z = still ? 0 : Math.sin(t * 6.5) * 0.14;
      },
      hop: (t, k) => Math.max(0, Math.sin(t * 13)) * k * 0.16,
    };
  },
  // Drumlet: a marching drum in a tall hat, drumming himself
  () => {
    const drum = mesh([part(C(0.21, 0.21, 0.27, 22), "#1f8f4a", { at: [0, 0.31, 0] }), part(C(0.222, 0.222, 0.035, 22), PAL.gold, { at: [0, 0.445, 0] }), part(C(0.222, 0.222, 0.035, 22), PAL.gold, { at: [0, 0.175, 0] }), part(C(0.2, 0.2, 0.015, 22), "#fff7e6", { at: [0, 0.466, 0] }), ...Array.from({ length: 8 }, (_, i) => part(C(0.008, 0.008, 0.27, 5), "#fff7e6", { rot: [0, 0, i % 2 ? 0.3 : -0.3], at: [0, 0.31, 0.214] }).rotateY((i / 8) * Math.PI * 2 + 0.39))], "gloss", { name: "drumlet" });
    const hat = mesh([part(C(0.105, 0.09, 0.19, 16), INK, { at: [0, 0.58, 0] }), part(C(0.12, 0.12, 0.018, 16), PAL.gold, { at: [0, 0.495, 0] }), part(S(0.04, 10, 8), PAL.acid, { at: [0, 0.71, 0.03], s: [1, 1.7, 1] }), part(B(0.05, 0.05, 0.015), PAL.gold, { at: [0, 0.59, 0.1], rot: [0, 0, 0.785] })], "gloss", { name: "drumHat" });
    const stick = (x) => {
      const g = grp(mesh([part(C(0.026, 0.026, 0.14, 8), "#1f8f4a", { at: [0, -0.05, 0.05], rot: [-0.8, 0, 0] }), part(S(0.05, 10, 8), SHOE, { at: [0, -0.09, 0.11] }), part(C(0.012, 0.012, 0.22, 6), "#e8c58a", { at: [0, -0.03, 0.2], rot: [1.25, 0, 0] }), part(S(0.026, 8, 6), WHITE, { at: [0, 0.0, 0.31] })], "gloss", { name: "drumArm" }));
      g.position.set(x, 0.44, 0.02);
      g.rotation.y = -Math.sign(x) * 0.65;
      return g;
    };
    const l = stick(-0.24), r = stick(0.24);
    return { body: [drum, hat, l, r], face: face(0.33, 0.195, { gap: 0.17, r: 0.07 }), hip: 0.17, legs: INK, own: (t, k, still) => void (still || ((l.rotation.x = Math.max(0, Math.sin(t * 16)) * -0.7), (r.rotation.x = Math.max(0, -Math.sin(t * 16)) * -0.7))) };
  },
  // Puffle: a cloud in a party hat
  () => {
    const puff = mesh([[0, 0.34, 0, 0.21], [-0.19, 0.3, 0, 0.145], [0.19, 0.3, 0, 0.15], [-0.09, 0.48, -0.03, 0.14], [0.11, 0.47, -0.02, 0.15], [0, 0.32, -0.15, 0.15]].map(([x, y, z, r]) => part(S(r, 16, 12), y > 0.4 ? WHITE : "#e9f3fb", { at: [x, y, z] })), "solid", { name: "puffle" });
    const hat = grp(mesh([part(K(0.09, 0.22, 16), PAL.acid, { at: [0, 0.11, 0] }), part(T(0.055, 0.012), INK, { at: [0, 0.075, 0], rot: [Math.PI / 2, 0, 0] }), part(T(0.03, 0.01), INK, { at: [0, 0.14, 0], rot: [Math.PI / 2, 0, 0] }), part(S(0.036, 10, 8), PAL.gold, { at: [0, 0.23, 0] })], "gloss", { name: "partyHat" }));
    hat.position.set(0.03, 0.58, 0);
    hat.rotation.z = -0.2;
    const bits = grp(...["#c6f000", "#ffb340", "#00e5ff", "#ffffff", "#ff8a3d"].map((c, i) => {
      const m = mesh([part(B(0.05, 0.05, 0.008), c)], "gloss", { shadow: false, name: "confetti" });
      m.userData.a = (i / 5) * Math.PI * 2;
      return m;
    }));
    return {
      body: [puff, hat, bits], face: face(0.36, 0.19, { gap: 0.17, r: 0.07 }), hip: 0.17, legs: "#9fb6c8",
      own: (t, k, still) => {
        for (const m of bits.children) {
          const a = m.userData.a + (still ? 0 : t * 1.8);
          m.position.set(Math.cos(a) * 0.38, 0.4 + Math.sin(a * 2 + (still ? 0 : t)) * 0.16, Math.sin(a) * 0.38);
          m.rotation.set(a * 2, a * 3, 0);
        }
      },
    };
  },
  // Fizzpop: a can that has been shaken, its cap about to go
  () => {
    const can = mesh([part(C(0.16, 0.16, 0.36, 20), PAL.lime, { at: [0, 0.34, 0] }), part(C(0.165, 0.165, 0.09, 20), WHITE, { at: [0, 0.2, 0] }), part(C(0.13, 0.16, 0.035, 20), "#d5dde4", { at: [0, 0.537, 0] }), part(C(0.16, 0.13, 0.035, 20), "#d5dde4", { at: [0, 0.143, 0] })], "gloss", { name: "fizzpop" });
    const straw = mesh([part(C(0.016, 0.016, 0.2, 8), PAL.orange, { at: [0.05, 0.63, 0], rot: [0, 0, -0.15] }), part(C(0.016, 0.016, 0.1, 8), PAL.orange, { at: [0.105, 0.735, 0], rot: [0, 0, -1.1] })], "gloss", { name: "straw" });
    const foam = grp(...[0, 1, 2, 3, 4].map((i) => mesh([part(S(0.035 + (i % 3) * 0.01, 10, 8), "#f4ffe0", {})], "solid", { shadow: false, name: "foam" })));
    return {
      body: [can, straw, foam], face: face(0.4, 0.145, { gap: 0.16, r: 0.07 }), hip: 0.15, legs: "#6fae12", arms: "#6fae12", armY: 0.38, armX: 0.17,
      own: (t, k, still) => {
        foam.children.forEach((m, i) => {
          const u = still ? 0.3 : (t * (0.9 + k) + i * 0.2) % 1;
          m.position.set(Math.sin(i * 2.4) * 0.08, 0.55 + u * 0.24, Math.cos(i * 2.4) * 0.08);
          m.scale.setScalar(Math.max(0.05, 1 - u));
        });
      },
      hop: (t) => (Math.sin(t * 3.1) > 0.94 ? 0.09 : 0), // (hic)
    };
  },
];

/** A soap bubble's skin of radius r: clear in the middle, bright at the rim, its colors sliding round. */
export function bubbleSkin(r) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(r, 28, 20),
    new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); vP = normal; gl_Position = projectionMatrix * p; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(f, 2.6);
          vec3 film = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.6) + f * 1.3 + vP.y * 0.4));
          vec3 c = mix(vec3(0.75, 0.97, 1.0), film, 0.35);
          float spot = pow(max(0.0, dot(normalize(vN), normalize(vec3(-0.5, 0.7, 0.55)))), 60.0);
          gl_FragColor = vec4(c * (0.55 + rim * 0.75) + spot, clamp(0.06 + rim * 0.75 + spot * 0.9, 0.0, 0.95));
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  m.material.name = "bubbleSkin";
  m.name = "quirk-bubbleSkin";
  m.renderOrder = 3;
  return m;
}

/** Character i. */
export function critter(i) {
  const M = MAKE[i](), root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Group();
  root.name = `cube-critter-${i}`;
  root.add(tilt);
  tilt.add(body);
  const hip = M.hip;
  body.add(...M.body);
  if (!M.faceIn) body.add(M.face.root);
  const legs = M.bodyless ? [] : [leg(-0.085, hip + 0.02, M.legs), leg(0.085, hip + 0.02, M.legs)];
  if (legs.length) tilt.add(...legs);
  const arms = M.armsOwn ?? (M.arms ? [arm(-M.armX, M.armY, M.arms), arm(M.armX, M.armY, M.arms)] : []);
  if (arms.length) body.add(...arms);
  let gait = 0, lookK = 0, run = 0;
  const base = 0.0;
  return {
    root,
    /** x: { phase, speed (m/s), h (m off the ground), look (radians from its facing to you), jump (0–1 through a leap, or null) } */
    pose({ phase = "run", speed = 0, h = 0, look = 0, jump = null } = {}, dt = 0, t = 0, still = false) {
      const air = jump !== null || h > 0.05, tired = phase === "tired";
      run += ((phase === "run" ? Math.min(1, speed / 7) : 0) - run) * Math.min(1, dt * 10);
      gait += dt * (8 + speed * 2.1) * (run > 0.05 ? 1 : 0);
      const hop = (!still && M.hop?.(t, run)) || 0;
      M.own?.(t, run, still, air);
      const step = still ? 0 : Math.abs(Math.sin(gait)) * 0.07 * run;
      const pant = tired && !still ? Math.sin(t * 9) : 0;
      body.position.y = base + step + hop - (tired ? 0.05 : 0);
      body.scale.set(1 + pant * 0.035, 1 - pant * 0.05 + (air ? 0.08 : 0), 1 + pant * 0.035);
      body.rotation.z = still ? 0 : Math.sin(gait) * 0.09 * run;
      tilt.position.y = legs.length ? 0 : hop * 0.6;
      // it leans into its run, tumbles once through a leap
      tilt.rotation.x = jump !== null && !still ? jump * Math.PI * 2 : run * 0.24;
      tilt.position.set(0, jump !== null && !still ? 0.4 * (1 - Math.cos(jump * Math.PI * 2)) : tilt.position.y, jump !== null && !still ? -0.4 * Math.sin(jump * Math.PI * 2) : 0);
      legs.forEach((l, k) => (l.rotation.x = air ? (k ? 0.9 : -0.9) : tired ? -0.25 + k * 0.1 : Math.sin(gait + k * Math.PI) * 1.05 * run));
      arms.forEach((a, k) => {
        a.rotation.x = air ? -2.6 : tired ? 0.15 : -Math.sin(gait + k * Math.PI) * 1.1 * run - run * 0.4;
        a.rotation.z = (k ? 1 : -1) * (air ? 0.7 : tired ? 0.25 : 0.35);
      });
      // it looks back at you as it runs: the face turns round the body as far as a neck would, the pupils the rest
      const want = Math.max(-1.05, Math.min(1.05, look)) * (phase === "run" ? 0.75 : 0.35);
      lookK += (want - lookK) * Math.min(1, dt * 8);
      M.face.root.rotation.y = M.faceIn ? 0 : lookK * 0.6;
      M.face.pupils.position.x = Math.sin(lookK) * 0.025;
      M.face.tongue.visible = tired;
      if (tired) M.face.tongue.scale.y = 1 + (still ? 0 : pant * 0.25);
    },
    dispose() {
      root.removeFromParent();
      root.traverse((o) => o.isMesh && (o.geometry.dispose(), o.material.dispose()));
    },
  };
}
