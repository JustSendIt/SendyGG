// The stadium bridges, drawn and made solid (bridges.js plans them): in each world in its own style.
// - Sendy Universe (the Crystal Palace's world): the palace's. Two ivory stone stringers carry a glass walk between them
//   on iron girders; the palace's balustrade (palace-rail.js) runs along both sides; an iron arch rib under each
//   side from pier to pier (and abutment), with its spandrel posts up to the deck; ivory piers with gilt bands and a stone
//   cross-head; a gilt lamp with a lit crystal over every pier; ivory abutments where a ramp comes down to its shore.
// - The Playground: the islands' own bridges (islands.js), bigger: the plum deck boards, ink posts and a neon rail in
//   each end's colour; the piers and abutments in the islands' rock with a neon band.
// What's solid: the deck as collide.js decks (bridges.js deckPieces, their rails), the piers and abutments as walls from
// the sea floor to the deck's underside (swimmers bump them), and both as land to a jet ski (meta.landAt: it turns at
// one as at a shore). Each bridge is one piece of the distance streamer (stream.js): its full detail within 160 m, a
// merged stand-in to 1.6 km (the balustrade's balusters and finials left out of it). The minimap draws every deck.
//
//   const b = installBridges({ meta, hud })   b.update()   b.dispose()   (sports/index.js)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, paint, toy } from "../mats.js";
import { nightLit } from "../neon.js";
import { BUILDING_GLOW, linearOf, luminance } from "../building-neon.js";
import { LOOKS } from "../islands.js";
import { balustrade } from "../palace-rail.js";
import { streamObject } from "../stream.js";
import { byId, stadiumAt, stadiumsOf } from "./stadiums.js";
import { BRIDGE, WATER_Y as WATER, abutments, bridgesOf, deckPieces, groundOf, openOf, pierPair } from "./bridges.js";
import { plainGeo as strip } from "../../helpers.js";

const STONE = "#f6f3ec", IVORY = "#efe9dc", GOLD = "#e2b65a", IRON = "#34304a";
const glowPaint = (geo, hex) => paint(geo, hex, 1 / luminance(...linearOf(hex)));

export function installBridges({ meta, hud, world }) {
  const { colliders, layout, stream } = meta;
  const palace = Boolean(layout.palace), ground = groundOf(layout), bridges = bridgesOf(ground, layout.stadiums), here = stadiumsOf(layout);
  for (const b of bridges) b.abut = abutments(b);
  const overLand = (x, z) => ground(x, z) > -1 || Boolean(stadiumAt(x, z, 0, here));
  const root = new THREE.Group();
  root.name = "stadium-bridges";
  meta.scene.add(root);
  const at = (b, t) => [b.ax + b.ux * t, b.az + b.uz * t];
  const side = (b, t, o) => {
    const [x, z] = at(b, t);
    return [x - b.uz * o, z + b.ux * o];
  };

  // --- what's solid -------------------------------------------------------------------------------------------------
  const tags = [];
  for (const b of bridges) {
    for (const [k, d] of deckPieces(b).entries()) tags.push(colliders.deck({ ...d, width: b.width, arch: 0, tag: `stadiumBridge:${b.id}:${k}` }));
    for (const q of b.piers) for (const [x, z] of pierPair(b, q)) tags.push(colliders.circle({ x, z, r: BRIDGE.pierR, y0: -60, y1: b.p.y(q.t) - BRIDGE.thick, tag: `stadiumBridge:${b.id}:pier` }));
    for (const [t0, t1] of b.abut) {
      // the abutment as boxes along it, each as high as the deck's underside over it (a walker on the deck is over them)
      for (let t = t0; t < t1 - 0.01; t += 3) {
        const u = Math.min(t1, t + 3), [x, z] = at(b, (t + u) / 2), top = Math.min(b.p.y(t), b.p.y(u)) - BRIDGE.thick;
        if (overLand(x, z)) continue; // (over its island's own ground: the island is the abutment there)
        tags.push(colliders.box({ x, z, ry: Math.atan2(b.ux, b.uz), hw: b.width / 2, hd: (u - t) / 2, y0: -60, y1: top, walk: false, tag: `stadiumBridge:${b.id}:abutment` }));
      }
    }
  }
  // a jet ski turns at a pier or an abutment as at a shore
  const land0 = meta.landAt;
  const solidAt = (x, z) => {
    for (const b of bridges) {
      const t = (x - b.ax) * b.ux + (z - b.az) * b.uz, s = Math.abs(-(x - b.ax) * b.uz + (z - b.az) * b.ux);
      if (t < -2 || t > b.len + 2 || s > b.width / 2 + 2) continue;
      for (const [t0, t1] of b.abut) if (t >= t0 - 1.5 && t <= t1 + 1.5 && s < b.width / 2 + 1.5) return true;
      for (const q of b.piers) if (Math.abs(t - q.t) < BRIDGE.pierR + 1.5 && Math.abs(s - (b.width / 2 - 1)) < BRIDGE.pierR + 1.5) return true;
    }
    return false;
  };
  meta.landAt = (x, z) => Boolean(land0?.(x, z)) || solidAt(x, z);

  // --- drawn ----------------------------------------------------------------------------------------------------------
  const lookOf = (id, x, z) => (id === "land" ? LOOKS[layout.regionAt?.(x, z)] ?? LOOKS.town : { trim: byId.get(id)?.look.trim ?? PAL.white, rock: "#4a3470" });
  const entries = [];
  for (const b of bridges) {
    const g = palace ? palaceBridge(b, at, side) : islandsBridge(b, at, side, lookOf);
    g.name = `stadium-bridge-${b.id}`;
    root.add(g);
    if (stream) {
      const xs = [b.ax, b.bx], zs = [b.az, b.bz];
      entries.push(streamObject(stream, g, { id: `stadiumBridge:${b.id}`, bounds: [Math.min(...xs) - 6, Math.min(...zs) - 6, Math.max(...xs) + 6, Math.max(...zs) + 6], near: 160, far: 1600, y: 12, cell: 0.8, skip: (o) => o.isInstancedMesh }));
    }
  }

  // --- the minimap ----------------------------------------------------------------------------------------------------
  const offMap = hud?.layers?.add({
    ground(c, v) {
      c.lineCap = "round";
      for (const b of bridges) {
        c.strokeStyle = palace ? "#efe9dc" : "#6a4a7e";
        c.lineWidth = Math.max(1.5 * v.dpr, b.width * v.ppm);
        c.beginPath();
        c.moveTo(v.x(b.ax), v.y(b.az));
        c.lineTo(v.x(b.bx), v.y(b.bz));
        c.stroke();
      }
    },
  });

  return {
    bridges,
    root,
    update(camera) {
      for (const g of root.children) g.userData.split?.(camera);
    },
    dispose() {
      offMap?.();
      for (const e of entries) e?.remove?.();
      for (const c of tags) colliders.remove?.(c);
      meta.landAt = land0;
      meta.scene.remove(root);
      root.traverse((o) => o.geometry?.dispose?.());
    },
  };
}

// --- a slab along the deck: from a section's corners swept along the bridge's profile knots ----------------------------
/** The knots along a bridge where its walk changes slope (and every `every` m between, for its light). */
function knotsOf(b, every = 12) {
  const ts = new Set([0, b.p.r0, b.p.r1, b.len].map((t) => Math.min(b.len, Math.max(0, t))));
  for (let t = 0; t < b.len; t += every) ts.add(t);
  return [...ts].sort((p, q) => p - q);
}
/** A box section [u0, u1] across (from the deck's middle) × [v0, v1] under the walk (v up), swept along the knots. */
function slab(b, at, u0, u1, v0, v1, hex, { top = true, bottom = true, sides = true } = {}) {
  const K = knotsOf(b), pos = [];
  const P = (t, u, v) => {
    const [x, z] = at(b, t);
    return [x - b.uz * u, b.p.y(t) + v, z + b.ux * u];
  };
  const quad = (a, c, d, e) => pos.push(...a, ...c, ...d, ...a, ...d, ...e);
  for (let i = 0; i < K.length - 1; i++) {
    const t0 = K[i], t1 = K[i + 1];
    if (top) quad(P(t0, u0, v1), P(t0, u1, v1), P(t1, u1, v1), P(t1, u0, v1));
    if (bottom) quad(P(t0, u1, v0), P(t0, u0, v0), P(t1, u0, v0), P(t1, u1, v0));
    if (sides) {
      quad(P(t0, u0, v0), P(t0, u0, v1), P(t1, u0, v1), P(t1, u0, v0));
      quad(P(t0, u1, v1), P(t0, u1, v0), P(t1, u1, v0), P(t1, u1, v1));
    }
  }
  // its two ends
  for (const t of [0, b.len]) {
    const s = t ? 1 : -1, A = P(t, u0, v0), B = P(t, u1, v0), C = P(t, u1, v1), D = P(t, u0, v1);
    if (s > 0) quad(A, B, C, D);
    else quad(A, D, C, B);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return paint(g, hex);
}
/** An upright box w across × d along the bridge, from y0 to y1, its middle at (x, z). */
const post = (b, x, z, w, d, y0, y1) => strip(new THREE.BoxGeometry(w, y1 - y0, d).rotateY(Math.atan2(b.ux, b.uz)).translate(x, (y0 + y1) / 2, z));

// --- Sendy Universe: the palace's glass and ironwork -------------------------------------------------------------------
function palaceBridge(b, at, side) {
  const stone = [], gold = [], glow = [], iron = [], glass = [], rails = balustrade();
  const St = (g, c = STONE) => stone.push(paint(g, c)), Au = (g, c = GOLD) => gold.push(paint(g, c)), Ne = (g, c = "#ffffff") => glow.push(glowPaint(g, c));
  const w = b.width / 2, T = BRIDGE.thick, rail = w - 0.18, walk = 1.7; // (the glass walk's half width)
  // the stringers (stone, the balustrade on them), the glass walk between, a gilt band along each outer face
  stone.push(slab(b, at, walk, w, -T, 0, IVORY), slab(b, at, -w, -walk, -T, 0, IVORY));
  glass.push(slab(b, at, -walk, walk, -0.08, -0.02, "#ffffff", { sides: false }));
  gold.push(slab(b, at, w, w + 0.04, -0.34, -0.22, GOLD, { top: false, bottom: false }), slab(b, at, -w - 0.04, -w, -0.34, -0.22, GOLD, { top: false, bottom: false }));
  // under the glass: an iron girder along each of its edges, a tie across every 6.6 m (the glass's own seams)
  iron.push(slab(b, at, walk - 0.3, walk, -0.62, -0.1, IRON), slab(b, at, -walk, -walk + 0.3, -0.62, -0.1, IRON));
  for (let t = 3.3; t < b.len - 1; t += 6.6) {
    const [x, z] = at(b, t), y = b.p.y(t);
    iron.push(post(b, x, z, walk * 2, 0.08, y - 0.3, y - 0.1));
  }
  // the balustrade on both stringers, a pedestal where the slope changes and over each pier
  for (const s of [-1, 1]) {
    const pts = [];
    const K = [...knotsOf(b, 0.25)];
    for (const t of K) {
      const [x, z] = side(b, t, s * rail);
      pts.push([x, b.p.y(t), z]);
    }
    const knotAt = (t) => K.findIndex((k) => k >= t - 1e-6);
    rails.run(pts, [...new Set([b.p.r0, b.p.r1, ...b.piers.map((q) => q.t)].map(knotAt).filter((i) => i > 0 && i < pts.length - 1))]);
  }
  // the piers: a stone pair, a gilt band at the top, a stone cross-head under the deck, a lamp over each
  for (const q of b.piers) {
    const top = b.p.y(q.t) - T;
    for (const [x, z] of pierPair(b, q)) {
      St(post(b, x, z, 1.8, 1.8, -14, WATER + 0.3), IVORY); // (its cutwater foot)
      St(post(b, x, z, 1.4, 1.4, WATER + 0.3, top - 0.5));
      Au(post(b, x, z, 1.5, 1.5, top - 0.5, top - 0.32));
    }
    const [mx, mz] = at(b, q.t);
    St(post(b, mx, mz, b.width - 0.6, 1.2, top - 0.6, top), IVORY);
    for (const s of [-1, 1]) {
      const [x, z] = side(b, q.t, s * (w + 0.22)), y = b.p.y(q.t);
      Au(post(b, x, z, 0.14, 0.14, y, y + 3.6));
      Au(strip(new THREE.CylinderGeometry(0.22, 0.12, 0.3, 8).translate(x, y + 3.75, z)));
      Ne(strip(new THREE.OctahedronGeometry(0.26).scale(1, 1.4, 1).translate(x, y + 4.15, z)));
    }
  }
  // an iron arch rib under each stringer between pier stations (out over the water), its spandrel posts up to the deck
  const st = [openOf(b)[0], ...b.piers.map((q) => q.t), openOf(b)[1]]; // (the stations: each abutment's end and the piers)
  for (let i = 0; i < st.length - 1; i++) {
    const t0 = st[i], t1 = st[i + 1], L = t1 - t0, n = Math.max(6, Math.round(L / 2));
    for (const s of [-1, 1]) {
      const u = s * (w - 1), rib = (k) => {
        const t = t0 + L * k, [x, z] = side(b, t, u);
        return [x, b.p.y(t) - T - 1.9 + 1.75 * Math.sin(Math.PI * k), z];
      };
      for (let j = 0; j < n; j++) {
        const A = rib(j / n), B = rib((j + 1) / n);
        iron.push(beam(A, B, 0.22, 0.34));
        if (j > 0) {
          const [x, , z] = A, y0 = A[1], y1 = b.p.y(t0 + (L * j) / n) - T;
          if (y1 - y0 > 0.25) iron.push(post(b, x, z, 0.1, 0.1, y0, y1));
        }
      }
    }
  }
  // the abutments: ivory stone from the sea floor up under the ramps, a gilt band at the waterline
  for (const [t0, t1] of abutments(b)) {
    const ym = Math.min(b.p.y(t0), b.p.y(t1)) - T, [x, z] = at(b, (t0 + t1) / 2);
    St(post(b, x, z, b.width, t1 - t0, -14, ym), IVORY);
    Au(post(b, x, z, b.width + 0.06, t1 - t0 + 0.06, WATER + 0.9, WATER + 1.05));
  }
  const g = new THREE.Group();
  const goldMat = (name) => toy("#ffffff", { vertexColors: true, rough: 0.3, metal: 0.35, emissive: "#3b2a06", rim: "#fff2c8", rimStrength: 0.45, rimPower: 2.4, name });
  const near = new THREE.Group();
  const kit = rails.build({ St, Au, Ne, parent: near, stoneMat: toy("#ffffff", { vertexColors: true, rough: 0.6, name: "Bridge_stoneFine" }), goldMat: goldMat("Bridge_goldFine") });
  for (const m of near.children) if (m.name !== "palace-balusters") (m.frustumCulled = true), m.computeBoundingSphere(); // (the turned ones, only ever the near few: never culled)
  g.add(near);
  const mk = (geos, mat, name, shadow = false) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeGeometries(geos.map(strip)), mat);
    m.name = name;
    m.castShadow = m.receiveShadow = shadow;
    g.add(m);
    return m;
  };
  mk(stone, toy("#ffffff", { vertexColors: true, rough: 0.62, rim: PAL.white, rimStrength: 0.22, name: "Bridge_stone" }), "bridge-stone", true);
  mk(gold, goldMat("Bridge_gold"), "bridge-gold");
  mk(iron.map((x) => paint(x, IRON)), toy("#ffffff", { vertexColors: true, rough: 0.45, metal: 0.55, rim: "#c9c2ff", rimStrength: 0.3, name: "Bridge_iron" }), "bridge-iron", true);
  mk(glow, nightLit(neon("#ffffff", BUILDING_GLOW, { vertexColors: true, name: "bridge" })), "bridge-neon");
  const gl = mk(glass, toy("#efe8ff", { vertexColors: true, transparent: true, opacity: 0.5, rough: 0.12, rim: PAL.white, rimStrength: 0.6, rimPower: 1.6, name: "Bridge_glass" }), "bridge-glass");
  if (gl) (gl.renderOrder = 2), (gl.material.depthWrite = false);
  g.userData.split = (camera) => kit.split(camera);
  return g;
}
/** A beam from a to b ([x, y, z]), w across and h deep. */
function beam(a, b, w, h) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
  return strip(new THREE.BoxGeometry(len, h, w).rotateZ(Math.atan2(dy, flat)).rotateY(Math.atan2(-dz, dx)).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2));
}

// --- the Playground: the islands' own bridges, bigger -------------------------------------------------------------------
function islandsBridge(b, at, side, lookOf) {
  const solid = [], railParts = [];
  const w = b.width / 2, T = BRIDGE.thick, A = lookOf(b.from, b.ax, b.az), B = lookOf(b.to, b.bx, b.bz);
  // the deck's boards, two plums by turns (as islands.js's), each a little slab of the walk
  const N = Math.max(8, Math.round(b.len / 2));
  for (let i = 0; i < N; i++) {
    const t0 = (i / N) * b.len, t1 = ((i + 1) / N) * b.len, ya = b.p.y(t0), yb = b.p.y(t1), [x0, z0] = at(b, t0), [x1, z1] = at(b, t1);
    const len = Math.hypot(t1 - t0, yb - ya) + 0.06, ang = Math.atan2(b.ux, b.uz);
    solid.push(paint(strip(new THREE.BoxGeometry(b.width, T, len).rotateX(-Math.atan2(yb - ya, t1 - t0)).rotateY(ang).translate((x0 + x1) / 2, (ya + yb) / 2 - T / 2, (z0 + z1) / 2)), i % 2 ? "#5b3f6e" : "#6a4a7e"));
  }
  // the posts and the neon rail on both sides, each half in its end's colour
  const posts = Math.max(4, Math.round(b.len / 3));
  for (const s of [-1, 1]) {
    let prev = null;
    for (let i = 0; i <= posts; i++) {
      const t = (i / posts) * b.len, y = b.p.y(t), [x, z] = side(b, t, s * (w - 0.15));
      solid.push(paint(strip(new THREE.CylinderGeometry(0.09, 0.11, 1.0, 6).translate(x, y + 0.5, z)), PAL.ink));
      const cur = new THREE.Vector3(x, y + 1.02, z);
      if (prev) {
        const mid = prev.clone().add(cur).multiplyScalar(0.5), L = prev.distanceTo(cur), tube = new THREE.CylinderGeometry(0.07, 0.07, L, 6, 1);
        tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), cur.clone().sub(prev).normalize()));
        tube.translate(mid.x, mid.y, mid.z);
        railParts.push(paint(strip(tube), i <= posts / 2 ? A.trim : B.trim));
      }
      prev = cur;
    }
  }
  // the piers and abutments in the islands' rock, a neon band round each pier under the deck
  const rock = A.rock ?? "#4a3470";
  for (const q of b.piers) {
    const top = b.p.y(q.t) - T;
    for (const [x, z] of pierPair(b, q)) {
      solid.push(paint(strip(new THREE.CylinderGeometry(1.0, 1.35, top + 14, 10).translate(x, (top - 14) / 2, z)), rock));
      railParts.push(paint(strip(new THREE.CylinderGeometry(1.06, 1.06, 0.18, 10).translate(x, top - 0.6, z)), A.trim));
    }
    const [mx, mz] = at(b, q.t);
    solid.push(paint(post(b, mx, mz, b.width - 0.4, 1.1, top - 0.7, top), rock));
  }
  for (const [t0, t1] of abutments(b)) {
    const ym = Math.min(b.p.y(t0), b.p.y(t1)) - T, [x, z] = at(b, (t0 + t1) / 2);
    solid.push(paint(post(b, x, z, b.width, t1 - t0, -14, ym), rock));
  }
  const g = new THREE.Group();
  const deck = new THREE.Mesh(mergeGeometries(solid), toy(undefined, { vertexColors: true, rough: 0.7, rim: PAL.cyan, rimStrength: 0.25 }));
  deck.castShadow = deck.receiveShadow = true;
  deck.name = "bridge-deck";
  g.add(deck);
  const rails = new THREE.Mesh(mergeGeometries(railParts), neon("#ffffff", 2.8, { vertexColors: true, name: "rail" }));
  rails.name = "Neon_bridge-rails";
  g.add(rails);
  return g;
}
