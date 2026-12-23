// The shipwrecks on the deep sea floor (UNIVERSE.md §4 "The sea"; where they lie and their chests: sea/wreckspec.js):
// a Viking longship, the pirate galleon Black Doubloon, the Titanic in two halves, a WWII submarine and a WWII battleship,
// realistic hulls in the world's toy finish, rust and sea growth on them, half in the sand and listing. Each is solid
// (ocean.addRock, the spec's rocksOf) and drawn only near you and under the water.
//
//   const wrecks = createWrecks({ scene, ocean, deep });   wrecks.update({ under, me })
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, paint, withRim } from "../mats.js";
import { WRECKS, deckOf, headingOf, rocksOf } from "./wreckspec.js";
import { mix3 as mixC, plainGeo as bare } from "../../helpers.js";

const C = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const solid = (g, hex, m) => {
  if (m) g.applyMatrix4(m);
  return paint(bare(g), hex);
};
const box = (w, h, d, hex, x, y, z, rx = 0, ry = 0, rz = 0) => solid(new THREE.BoxGeometry(w, h, d), hex, M4(x, y, z, rx, ry, rz));
const cyl = (r0, r1, h, hex, x, y, z, rx = 0, ry = 0, rz = 0, seg = 12) => solid(new THREE.CylinderGeometry(r1, r0, h, seg), hex, M4(x, y, z, rx, ry, rz));
// rust and sea growth over a colour: a noise of orange-brown streaks and green-grey crust
const age = (col, x, y, z, k = 1) => {
  const n = Math.sin(x * 1.7 + Math.sin(z * 2.3) * 2) * Math.sin(y * 3.1 + x * 0.4) * Math.cos(z * 1.3 - y);
  if (n > 0.55) return mixC(col, C("#8a4a1e"), 0.6 * k); // rusticles
  if (n < -0.6) return mixC(col, C("#4d5a48"), 0.45 * k); // growth
  return col;
};

/**
 * A hull: stations along x (L long), each a U of half-width w(u)·B/2 down to the keel (D deep, sheer at the ends),
 * painted col(x, y, z). fine: how sharp the bow (+x) is; flat: how square the stern.
 */
function hull({ L, B, D, fine = 1, flat = 0.4, sheer = 0.08, col, n = 28, m = 14 }) {
  const pos = [], cols = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = -L / 2 + L * u;
    const w = u > 0.6 ? Math.pow(Math.max(0, 1 - (u - 0.6) / 0.4), 0.55 * fine) : u < 0.15 ? flat + (1 - flat) * Math.pow(u / 0.15, 0.5) : 1;
    const top = D * (1 + sheer * (Math.pow(2 * u - 1, 2) * 2));
    for (let j = 0; j <= m; j++) {
      const p = (j / m) * Math.PI, s = Math.sin(p), y = top - top * Math.pow(s, 0.45) * (0.35 + 0.65 * Math.min(1, w + 0.25));
      const z = -Math.cos(p) * (B / 2) * Math.max(0.02, w);
      pos.push(x, y, z);
      cols.push(...col(x, y, z, u));
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j, b = a + m + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return bare(g);
}
/** A deck: the hull's top as a flat plate (u from u0 to u1 of its length). */
function deck(L, B, D, hex, fine = 1, u0 = 0.02, u1 = 0.96, flat = 0.4) {
  const shape = new THREE.Shape(), pts = [];
  for (let i = 0; i <= 20; i++) {
    const u = u0 + ((u1 - u0) * i) / 20, w = u > 0.6 ? Math.pow(Math.max(0, 1 - (u - 0.6) / 0.4), 0.55 * fine) : u < 0.15 ? flat + (1 - flat) * Math.pow(u / 0.15, 0.5) : 1;
    pts.push([-L / 2 + L * u, (B / 2) * w * 0.97]);
  }
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (const [x, z] of pts) shape.lineTo(x, -z);
  for (const [x, z] of pts.reverse()) shape.lineTo(x, z);
  const g = new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2).translate(0, D * 0.97, 0);
  return paint(bare(g), hex);
}

// --- the ships (each in its section's frame: x along, y up from the keel, z across) -------------------------------
const SHIP = {
  longship(sec) {
    const { L, B, D } = sec, wood = C("#7a5230"), dark = C("#4a2f1c");
    const p = [hull({ L, B, D, fine: 1.3, flat: 0.05, sheer: 0.35, col: (x, y, z) => age(Math.floor(y * 3.2) % 2 ? wood : dark, x, y, z, 0.6) })];
    // the dragon's neck and head at the bow, a curl at the stern
    const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(L / 2 - 0.4, D * 1.5, 0), new THREE.Vector3(L / 2 + 0.6, D * 2.3, 0), new THREE.Vector3(L / 2 + 0.8, D * 3.0, 0), new THREE.Vector3(L / 2 + 1.5, D * 3.3, 0)]);
    p.push(paint(bare(new THREE.TubeGeometry(neck, 12, 0.22, 6)), "#6b4426"));
    p.push(solid(new THREE.ConeGeometry(0.35, 1.2, 6).rotateZ(-Math.PI / 2), "#6b4426", M4(L / 2 + 2.0, D * 3.3, 0)));
    for (const s of [-1, 1]) p.push(solid(new THREE.SphereGeometry(0.09, 6, 4), PAL.acid, M4(L / 2 + 1.7, D * 3.42, s * 0.18)));
    const curl = new THREE.CatmullRomCurve3([new THREE.Vector3(-L / 2 + 0.4, D * 1.4, 0), new THREE.Vector3(-L / 2 - 0.5, D * 2.3, 0), new THREE.Vector3(-L / 2 - 0.2, D * 2.9, 0), new THREE.Vector3(-L / 2 + 0.4, D * 2.6, 0)]);
    p.push(paint(bare(new THREE.TubeGeometry(curl, 10, 0.2, 6)), "#6b4426"));
    // the shields along both sides, the broken mast, an oar or two
    const SH = ["#c23b2e", "#e6c34a", "#2f5f9e", "#f2efe6"];
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) p.push(solid(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12).rotateX(Math.PI / 2), SH[(i + (s > 0 ? 1 : 0)) % 4], M4(-L / 2 + 3.5 + i * 1.7, D * 1.05, s * (B / 2 + 0.03))));
    p.push(cyl(0.18, 0.15, 3.2, "#5e3c22", 0, D + 1.4, 0, 0, 0, 0.25));
    p.push(cyl(0.05, 0.05, 4.5, "#8a6a44", 3, D * 0.6, B * 0.3, 0, 0.6, Math.PI / 2 - 0.1));
    return p;
  },
  galleon(sec) {
    const { L, B, D } = sec, wood = C("#5e3a22"), band = C("#2b1d14");
    const p = [hull({ L, B, D, fine: 0.8, flat: 0.75, sheer: 0.12, col: (x, y, z) => age(Math.abs(y - D * 0.72) < 0.35 ? band : Math.floor(y * 2.2) % 2 ? wood : C("#6b4428"), x, y, z) })];
    p.push(deck(L, B, D, "#7a5634", 0.8, 0.03, 0.9, 0.75));
    // the sterncastle and its windows, the forecastle
    p.push(box(L * 0.22, D * 0.55, B * 0.82, "#5a3820", -L * 0.36, D * 1.25, 0));
    for (let i = 0; i < 4; i++) p.push(box(0.1, 0.7, 0.9, "#ffcf5a", -L * 0.47 - 0.05, D * 1.25, -B * 0.3 + i * B * 0.2));
    p.push(box(L * 0.14, D * 0.35, B * 0.66, "#5a3820", L * 0.36, D * 1.15, 0));
    // gunports and the cannons poking out of them
    for (let i = 0; i < 7; i++)
      for (const s of [-1, 1]) {
        const x = -L * 0.28 + i * L * 0.085;
        p.push(box(0.8, 0.7, 0.08, "#1a120c", x, D * 0.62, s * (B / 2 + 0.02)));
        p.push(cyl(0.16, 0.12, 1.4, "#2e2e33", x, D * 0.62, s * (B / 2 + 0.55), Math.PI / 2, 0, 0, 8));
      }
    // the masts, broken; a fallen one across the deck; tattered sails
    p.push(cyl(0.38, 0.3, 9, "#6b4a2c", L * 0.05, D + 4.5, 0));
    p.push(cyl(0.32, 0.26, 6, "#6b4a2c", -L * 0.2, D + 3, 0, 0, 0, 0.35));
    p.push(cyl(0.3, 0.24, 14, "#6b4a2c", L * 0.3, D + 1.2, 0, 0, 0.3, Math.PI / 2 - 0.12));
    p.push(solid(new THREE.PlaneGeometry(7, 5, 6, 4), "#d8ccae", M4(L * 0.05, D + 6.5, 0.4, 0, Math.PI / 2, 0.1)));
    p.push(box(0.04, 0.04, 6, "#2a2a2a", L * 0.05, D + 9, 0)); // the yard
    // the Jolly Roger, rotting on its staff at the stern
    p.push(cyl(0.06, 0.06, 4, "#3a2a1c", -L * 0.48, D * 1.6 + 2, 0));
    p.push(box(0.04, 1.4, 2.0, "#111015", -L * 0.48, D * 1.6 + 3.3, 1.05));
    p.push(solid(new THREE.SphereGeometry(0.32, 8, 6), "#f2efe6", M4(-L * 0.48 + 0.05, D * 1.6 + 3.4, 1.05)));
    return p;
  },
  titanicBow(sec) {
    return titanic(sec, true);
  },
  titanicStern(sec) {
    return titanic(sec, false);
  },
  sub(sec) {
    const { L, B } = sec, R = B / 2, grey = C("#3f4650");
    const prof = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24, x = -L / 2 + L * u, r = R * (u < 0.12 ? Math.pow(u / 0.12, 0.6) : u > 0.82 ? Math.pow((1 - u) / 0.18, 0.5) : 1);
      prof.push(new THREE.Vector2(Math.max(0.05, r), x));
    }
    const body = new THREE.LatheGeometry(prof, 18).rotateZ(-Math.PI / 2).translate(0, R, 0);
    const bp = bare(body), bc = [];
    for (let i = 0; i < bp.attributes.position.count; i++) {
      const x = bp.attributes.position.getX(i), y = bp.attributes.position.getY(i), z = bp.attributes.position.getZ(i);
      bc.push(...age(y < R * 0.6 ? C("#2b3036") : grey, x, y, z, 0.8));
    }
    bp.setAttribute("color", new THREE.Float32BufferAttribute(bc, 3));
    const p = [bp];
    p.push(box(L * 0.7, 0.3, R * 0.9, "#4a515b", 0, R * 2 + 0.1, 0)); // the deck casing
    // the conning tower, its periscopes and the deck gun forward of it
    p.push(box(L * 0.13, 3.2, R * 0.75, "#4a515b", L * 0.02, R * 2 + 1.7, 0));
    p.push(box(L * 0.16, 0.25, R * 0.95, "#3a4048", L * 0.02, R * 2 + 3.3, 0));
    for (const [x, h] of [[L * 0.0, 3.2], [L * 0.03, 2.4]]) p.push(cyl(0.12, 0.12, h, "#2a2f35", x, R * 2 + 3.3 + h / 2, 0));
    p.push(cyl(0.5, 0.5, 0.6, "#3a4048", L * 0.16, R * 2 + 0.6, 0));
    p.push(cyl(0.13, 0.11, 3.2, "#2a2f35", L * 0.16 + 1.5, R * 2 + 0.9, 0, 0, 0, Math.PI / 2 - 0.08));
    p.push(box(0.6, 0.15, 0.6, "#1a1d22", -L * 0.1, R * 2 + 0.3, 0)); // a hatch, open
    return p;
  },
  battleship(sec) {
    const { L, B, D } = sec, grey = C("#6d7682"), dark = C("#3e4550");
    const p = [hull({ L, B, D, fine: 1.4, flat: 0.55, sheer: 0.1, col: (x, y, z) => age(y < D * 0.45 ? C("#6a2d26") : y > D * 0.9 ? dark : grey, x, y, z) })];
    p.push(deck(L, B, D, "#7a7f86", 1.4, 0.02, 0.95, 0.55));
    // three turrets of three guns: two forward, one aft
    for (const [x, ry] of [[L * 0.3, 0], [L * 0.18, 0], [-L * 0.3, Math.PI]]) {
      p.push(box(9, 3, 8, "#5d6672", x, D + 1.5, 0, 0, ry));
      for (const s of [-1.6, 0, 1.6]) p.push(cyl(0.38, 0.3, 13, "#4a525d", x + (ry ? -10 : 10), D + 2.1, s, 0, 0, Math.PI / 2 - 0.05));
    }
    // the bridge tower, its mast, the funnel and the flak guns
    p.push(box(12, 8, 10, "#69727e", L * 0.02, D + 4, 0));
    p.push(box(7, 6, 6, "#727b87", L * 0.03, D + 11, 0));
    p.push(cyl(0.4, 0.3, 12, "#4a525d", L * 0.03, D + 20, 0));
    p.push(cyl(3.2, 3.6, 9, "#5d6672", -L * 0.1, D + 4.5, 0, 0, 0, 0.12));
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) p.push(cyl(0.12, 0.12, 2.4, "#3e4550", -L * 0.2 + i * 4, D + 1.6, s * (B / 2 - 1.5), 0.7 * s, 0, 0, 6));
    return p;
  },
};
/** The Titanic's halves: a black hull over red antifouling, a white superstructure, rows of portholes, rust everywhere. */
function titanic(sec, bow) {
  const { L, B, D } = sec, black = C("#1d1b1f"), red = C("#7a2a22"), white = C("#d9d4c8");
  const port = (x, y) => Math.abs(Math.sin(x * 2.1)) < 0.12 && Math.abs(Math.sin(y * 2.4)) < 0.25 && y > D * 0.55;
  const p = [hull({ L, B, D, fine: bow ? 1.6 : 0.6, flat: bow ? 0.95 : 0.7, sheer: 0.05, col: (x, y, z, u) => {
    // the break: the torn end of each half (bow: its aft end; stern: its forward end) rusts and gapes
    const torn = bow ? u < 0.06 : u > 0.94;
    const c = torn ? C("#5a2c14") : y < D * 0.42 ? red : port(x, y) ? C("#f2d38a") : black;
    return age(c, x, y, z, 1.2);
  } })];
  p.push(deck(L, B, D, "#8a7a62", bow ? 1.6 : 0.6, bow ? 0.08 : 0.02, bow ? 0.97 : 0.9, bow ? 0.95 : 0.7));
  // the superstructure (on the bow half its forward end, the bridge gone), a funnel's stump, the bow's railing
  const sx = bow ? -L * 0.25 : L * 0.15;
  p.push(box(L * 0.4, 3.2, B * 0.82, "#cfc8ba", sx, D + 1.6, 0));
  p.push(box(L * 0.32, 2.6, B * 0.7, "#c4bdae", sx - L * 0.02, D + 4.5, 0));
  for (let i = 0; i < 10; i++) for (const s of [-1, 1]) p.push(box(0.9, 0.9, 0.05, "#2a2420", sx - L * 0.18 + i * L * 0.04, D + 1.7, s * (B * 0.41 + 0.03)));
  // the funnels: buff with black tops, raked back (two to each half; on the bow one has toppled across the deck)
  for (let i = 0; i < 2; i++) {
    const fx = sx - L * 0.12 + i * L * 0.2, fallen = bow && i === 0;
    const m = fallen ? M4(fx, D + 6.5, B * 0.15, 0, 0, Math.PI / 2 - 0.15) : M4(fx, D + 11, 0, 0, 0, 0.12);
    p.push(solid(new THREE.CylinderGeometry(2.4, 2.6, 11, 16), "#c8a463", m));
    p.push(solid(new THREE.CylinderGeometry(2.42, 2.42, 2.4, 16).translate(0, 4.4, 0), "#1d1b1f", m.clone()));
  }
  if (bow) {
    const rail = [];
    for (let i = 0; i <= 16; i++) {
      const u = 0.78 + (0.19 * i) / 16, w = Math.pow(Math.max(0, 1 - (u - 0.6) / 0.4), 0.55 * 1.6);
      rail.push(new THREE.Vector3(-L / 2 + L * u, D + 1.1, (B / 2) * w * 0.95));
    }
    for (const s of [1, -1]) p.push(paint(bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail.map((v) => new THREE.Vector3(v.x, v.y, v.z * s))), 20, 0.08, 5)), "#6b5a44"));
    p.push(cyl(0.9, 0.9, 0.5, "#4a3a2a", L * 0.42, D + 0.25, 0)); // the anchor crane's base
  } else {
    // the stern: the rudder and three bronze propellers under the counter
    p.push(box(0.6, D * 0.55, 5, "#3a3430", -L / 2 - 1, D * 0.3, 0, 0, Math.PI / 2, 0));
    for (const [z, r] of [[-4.5, 3.4], [0, 2.6], [4.5, 3.4]])
      for (let k = 0; k < 3; k++) p.push(solid(new THREE.BoxGeometry(0.25, r, 1.1), "#b07a3a", M4(-L / 2 + 2.5, D * 0.28, z, (k / 3) * Math.PI * 2, 0, 0.3).multiply(M4(0, r / 2, 0))));
  }
  return p;
}

/**
 * @param o.ocean  ocean.js's api (addRock, WATER_Y)
 * @param o.deep   sea/deep.js deepMap (bedAt)
 */
export function createWrecks({ scene, ocean, deep }) {
  const group = new THREE.Group();
  group.name = "wrecks";
  scene.add(group);
  const mat = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.18, side: THREE.DoubleSide }), PAL.cyan, 0.22);
  mat.name = "Toy_wreck";
  const list = [];
  for (const w of WRECKS) {
    const bed = deep.bedAt(w.at[0], w.at[1]);
    const g = new THREE.Group();
    g.name = `wreck-${w.id}`;
    g.position.set(w.at[0], bed, w.at[1]);
    g.rotation.y = -headingOf(w);
    for (const sec of w.sections) {
      const geo = mergeGeometries(SHIP[sec.kind](sec), false);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(sec.dx, -sec.sink, sec.dz);
      m.rotation.set(sec.roll, -sec.yaw, 0, "YXZ");
      g.add(m);
    }
    group.add(g);
    for (const r of rocksOf(w, bed)) ocean.addRock?.(r);
    list.push({ w, g, bed });
  }
  return {
    group,
    list,
    update({ under, me }) {
      group.visible = under || me.y < ocean.WATER_Y - 4;
      if (!group.visible) return;
      for (const o of list) o.g.visible = (o.g.position.x - me.x) ** 2 + (o.g.position.z - me.z) ** 2 < 260 * 260;
    },
    /** The deck's height of a wreck's section in the world (tests and the console). */
    deckY: (id, k = 0) => {
      const o = list.find((q) => q.w.id === id);
      return o ? o.bed + deckOf(o.w.sections[k]) : null;
    },
  };
}
