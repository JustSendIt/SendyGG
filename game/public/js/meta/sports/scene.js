// Send Sports' stadium islands, drawn (UNIVERSE.md §4 "Send Sports"): each island's paving and rock, its bowl of
// stands (the tiers stadiums.js walks on, in its seats' colours, cut by the gates, a wall round the back with a neon
// trim), the field's surface and markings (painted in a canvas from the real dimensions), the sport's own furniture
// (goals, hoops and boards, nets, the rink's boards, the diamond, the lanes and pins' decks, the green's flags), a dome
// over the indoor ones, floodlights over the open ones, the name over the main gate, a big screen, and a crowd in
// the seats (one instanced draw a stadium, bobbing on the GPU, louder when something happens). The Send Colosseum's
// (style "colosseum") is the old Roman manner, as the Colosseum's own land has it (colosseum/stadium.js) at the
// ring's scale: travertine tiers, its wall round the back an arcade of three storeys and an attic (one instanced bay a
// storey, half-columns between, the velarium's masts on top), a lintel over each gate, raked sand with the Send mark
// and the hypogeum's trapdoors, braziers along the attic for its lights.
//
//   const scene = buildStadiums(meta.scene, stream, { only, as });   scene.update(dt, t, camera)   (as: the sport its field is painted for)   scene.screen(id, lines)   scene.cheer(id, k)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { atOnce } from "../../engine/breath.js";
import { neon, paint, toy, PAL } from "../mats.js";
import { STADIUMS, bowlDist, inGate, islandIn, standsTop, toWorld } from "./stadiums.js";
import { bed } from "../ambience.js";
import { lightChip } from "../../vr/see.js";
import { HOLES, heightAt as greenAt, GREEN } from "./rules/putt.js";
import { alleyOf } from "./alley.js";
import { createFolk, fanColors } from "../folk.js";

const CROWD = { soccer: 2600, football: 2600, slugger: 1700, hockey: 900, hoops: 700, tennis: 700, volley: 600, putt: 260, bowling: 200, colosseum: 900 };
/** The Send Colosseum's look (colosseum/stadium.js COL: travertine, marble). */
const ROMAN = { stone: "#e3d6bb", marble: "#f3eee2", tierA: "#d8c6a2", tierB: "#cdb993", riser: "#b49f78", dark: "#6e5f48", mast: "#8a6a44" };
/** Its facade's storeys (m over the island, to the wall's top: standsTop + wall) and the gates' lintels' underside. */
const ROMAN_STOREYS = [[0, 4.4], [4.4, 7.8], [7.8, 11.2]], ROMAN_GATE_H = 4.4;
const roman = (st) => st.style === "colosseum";
const SHOW = 330; // m: a stadium's crowd and detail show this close

/** Each part of a stadium: made by itself. */
const PARTS = {
  island: islandMesh, bowl: bowlMesh, floor: floorMesh, props: propsOf,
  roof: (st) => (st.bowl.roof ? roofMesh(st) : null),
  lights: (st) => (st.bowl.roof ? null : roman(st) ? braziers(st) : floodlights(st)),
  sign: signMesh,
};

export const buildStadiums = (...o) => atOnce(stadiumSteps(...o));
/** The very same in short steps (engine/breath.js). but: the parts left out, as a stadium in full stands in for them (venue.js; `whole()` makes them after all). */
export function* stadiumSteps(scene, stream = null, { only = null, as = null, list = STADIUMS, but = [] } = {}) {
  const root = new THREE.Group();
  root.name = "send-sports";
  scene.add(root);
  const out = new Map();
  for (const st of list) {
    if (only && st.id !== only) continue; // a sport's own page draws its stadium alone
    const g = new THREE.Group();
    g.name = `stadium-${st.id}`;
    g.position.set(st.at[0], 0, st.at[1]);
    g.rotation.y = st.ry;
    root.add(g);
    const kind = as ?? st.sport ?? st.style;
    const parts = {};
    for (const [k, make] of Object.entries(PARTS)) {
      parts[k] = but.includes(k) ? null : make(st, kind);
      if (parts[k]) g.add(parts[k]);
      yield;
    }
    const screen = screenOf(st);
    g.add(screen.mesh);
    const crowd = but.includes("crowd") ? unseen() : crowdOf(st);
    if (crowd?.mesh) g.add(crowd.mesh);
    out.set(st.id, { st, g, kind, parts, screen, crowd, near: true });
    yield;
  }
  // the distance streamer (stream.js): a stadium in full only within 150 m of its island (its crowd and furniture with
  // it); further out one merged stand-in of its island, stands, field and floodlights (its sign, screen and neon trim
  // still drawn as they are), the same silhouette and colours
  if (stream)
    for (const s of out.values()) {
      const { st, g, parts } = s;
      const show = stream.swap(g);
      const leave = new Set([s.crowd?.mesh, parts.props, parts.roof].filter(Boolean));
      const under = (o) => {
        for (let p = o; p && p !== g; p = p.parent) if (leave.has(p)) return true;
        return false;
      };
      const isUnder = (o, top) => {
        for (let p = o; p; p = p.parent) if (p === top) return true;
        return false;
      };
      const grass = new THREE.Color(st.look.grass);
      s.entry = stream.add({
        id: `stadium:${st.id}`,
        at: st.at,
        r: st.R,
        near: 150,
        far: 1500,
        y: 30,
        lite: () => {
          // (its name over the main gate and its big screen kept as they are, live; the trim's neon lines too: liteOf
          // keeps lines; the floodlights merged in, their lamps still glowing)
          const l = stream.liteOf(g, { skip: under, keep: (o) => !under(o) && (isUnder(o, parts.sign) || o === s.screen.mesh), tint: (m) => (m.map ? grass : null) });
          if (!l) return;
          g.add(l);
          show.lite = l;
        },
        show,
      });
    }
  const tmp = new THREE.Vector3();
  return {
    root,
    stadiums: out,
    update(dt, t, camera) {
      for (const s of out.values()) {
        const floor = s.parts.floor;
        if (floor?.visible) floor.userData.sharpen?.(Math.hypot(s.st.at[0] - camera.position.x, s.st.at[1] - camera.position.z) - s.st.R);
        // the crowd heard from the stands (3D sound: ambience.js), a murmur that swells with its excitement
        if (s.crowd) (s.bed ??= bed("crowd", { at: { x: s.st.at[0], y: 6, z: s.st.at[1] }, ref: s.st.R * 0.45, range: s.st.R + 80 })).update(Math.min(1, s.crowd.excite * 1.4));
        if (s.entry) {
          if (s.crowd && s.entry.full) s.crowd.tick(dt, t); // (a crowd that isn't drawn doesn't bob)
          continue;
        }
        tmp.set(s.st.at[0], 0, s.st.at[1]);
        const d = tmp.distanceTo(camera.position) - s.st.R;
        const near = d < SHOW;
        if (near !== s.near) {
          s.near = near;
          for (const k of ["props", "lights"]) if (s.parts[k]) s.parts[k].visible = near;
          if (s.crowd?.mesh) s.crowd.mesh.visible = near;
          s.screen.mesh.visible = near;
        }
        if (s.crowd && near) s.crowd.tick(dt, t);
      }
    },
    /** What was left out for a stadium in full, after all: it couldn't be made. */
    whole(id) {
      const s = out.get(id);
      for (const [k, make] of Object.entries(PARTS)) if (!s.parts[k] && (s.parts[k] = make(s.st, s.kind))) s.g.add(s.parts[k]);
      if (s.crowd && !s.crowd.mesh && (s.crowd = crowdOf(s.st))) s.g.add(s.crowd.mesh);
    },
    /** The big screen's lines (a match's names, score, clock, odds), or null for the stadium's own card. */
    screen(id, lines) {
      out.get(id)?.screen.draw(lines);
    },
    /** The crowd's noise (0 calm … 1 a goal). */
    cheer(id, k) {
      const c = out.get(id)?.crowd;
      if (c) c.excite = Math.max(c.excite, k);
    },
    dispose() {
      for (const s of out.values()) s.bed?.stop();
      scene.remove(root);
      root.traverse((o) => o.geometry?.dispose?.());
    },
  };
}

// --- the island ---------------------------------------------------------------------------------------------------
function islandMesh(st) {
  const N = 96, top = [], rock = [];
  // the paving: a fan to the wobbly edge (stadiums.js islandIn's)
  const rim = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, wx = st.at[0] + Math.cos(a), wz = st.at[1] + Math.sin(a);
    const r = st.R + islandIn(st, wx, wz) - (st.R - 1); // the radius along a (islandIn is R + wobble - distance)
    const [lx, lz] = toLocalDir(st, Math.cos(a), Math.sin(a));
    rim.push([lx * r, lz * r]);
  }
  const pos = [0, 0.02, 0];
  for (const [x, z] of rim) pos.push(x, 0.02, z);
  const idx = [];
  for (let i = 0; i < N; i++) idx.push(0, 1 + ((i + 1) % N), 1 + i);
  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  topGeo.setIndex(idx);
  topGeo.computeVertexNormals();
  top.push(paint(topGeo, st.look.paving ?? "#1d2719"));
  // the rock: two tiers stepping in as they go down, into the deep
  const tiers = [[0, -6, 1, 0.96], [-6, -26, 0.96, 0.82], [-26, -140, 0.82, 0.55]];
  for (const [y0, y1, k0, k1] of tiers) {
    const p = [], ix = [];
    rim.forEach(([x, z], i) => p.push(x * k0, y0, z * k0, x * k1, y1, z * k1));
    for (let i = 0; i < N; i++) {
      const a = i * 2, b = ((i + 1) % N) * 2;
      ix.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geo.setIndex(ix);
    geo.computeVertexNormals();
    rock.push(paint(geo, y0 === 0 ? "#3d4a3a" : "#242c22"));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(top), toy("#ffffff", { vertexColors: true, rough: 0.8, rim: PAL.white, rimStrength: 0.15 })));
  g.add(new THREE.Mesh(mergeGeometries(rock), toy("#ffffff", { vertexColors: true, rough: 0.95, flat: true, rimStrength: 0.2 })));
  // the neon edge
  const edge = new THREE.BufferGeometry().setFromPoints(rim.concat([rim[0]]).map(([x, z]) => new THREE.Vector3(x * 0.995, 0.06, z * 0.995)));
  g.add(new THREE.Line(edge, neon(st.look.trim, 2.2)));
  g.children.forEach((m) => (m.receiveShadow = true));
  return g;
}
const toLocalDir = (st, ux, uz) => [ux * st.cos - uz * st.sin, ux * st.sin + uz * st.cos];

// --- the bowl -----------------------------------------------------------------------------------------------------
/** The core rectangle's outline (a rounded rectangle is it plus a disc): [x, z, nx, nz] samples, corners swept. */
export function coreSamples(b, per = 10) {
  const cx = b.ax - b.rc, cz = b.az - b.rc, out = [];
  const corner = (sx, sz, a0) => {
    for (let k = 0; k <= per; k++) {
      const a = a0 + (k / per) * (Math.PI / 2);
      out.push([sx * cx, sz * cz, Math.cos(a), Math.sin(a)]);
    }
  };
  const straight = (x0, z0, x1, z1, nx, nz, n) => {
    for (let k = 1; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n, nx, nz]);
  };
  const nX = Math.max(1, Math.round(cx / 3)), nZ = Math.max(1, Math.round(cz / 3));
  corner(1, 1, 0);
  if (cx > 0) straight(cx, cz, -cx, cz, 0, 1, nX * 2);
  corner(-1, 1, Math.PI / 2);
  if (cz > 0) straight(-cx, cz, -cx, -cz, -1, 0, nZ * 2);
  corner(-1, -1, Math.PI);
  if (cx > 0) straight(-cx, -cz, cx, -cz, 0, -1, nX * 2);
  corner(1, -1, Math.PI * 1.5);
  if (cz > 0) straight(cx, -cz, cx, cz, 1, 0, nZ * 2);
  return out;
}
function bowlMesh(st) {
  const b = st.bowl, S = coreSamples(b), n = S.length, tiers = Math.ceil(b.depth / b.step), pos = [], col = [], idx = [];
  const R = roman(st), seat = new THREE.Color(R ? ROMAN.tierA : st.look.seat), seat2 = R ? new THREE.Color(ROMAN.tierB) : seat.clone().multiplyScalar(0.55), riser = new THREE.Color(R ? ROMAN.riser : "#141a12"), wall = new THREE.Color(R ? ROMAN.stone : "#1d2719"), dark = new THREE.Color(ROMAN.dark);
  const at = (s, d) => [s[0] + s[2] * (b.rc + d), s[1] + s[3] * (b.rc + d)];
  const quad = (a, bb, c, d, color) => {
    const i = pos.length / 3;
    for (const p of [a, bb, c, d]) pos.push(...p), col.push(color.r, color.g, color.b);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const back = b.seats === "back";
  const open = (s0, s1, d) => {
    const [x0, z0] = at(s0, d), [x1, z1] = at(s1, d), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    return !inGate(b, mx, mz) && !(back && mz > 0);
  };
  for (let k = 0; k < tiers; k++) {
    const d0 = k * b.step, d1 = Math.min(b.depth, (k + 1) * b.step), h = (k + 1) * b.rise, c = k % 2 ? seat : seat2;
    for (let i = 0; i < n; i++) {
      const s0 = S[i], s1 = S[(i + 1) % n], dm = (d0 + d1) / 2;
      if (!open(s0, s1, dm)) continue;
      const [ax, az] = at(s0, d0), [bx, bz] = at(s1, d0), [cx, cz] = at(s1, d1), [ex, ez] = at(s0, d1);
      quad([ax, h, az], [bx, h, bz], [cx, h, cz], [ex, h, ez], c); // the tread
      quad([ax, h - b.rise, az], [bx, h - b.rise, bz], [bx, h, bz], [ax, h, az], riser); // the riser
      // a gate's (or the hall's) cut: close the step's end
      if (!open(S[(i + n - 1) % n], s0, dm)) quad([ax, 0, az], [ex, 0, ez], [ex, h, ez], [ax, h, az], riser);
      if (!open(s1, S[(i + 2) % n], dm)) quad([cx, 0, cz], [bx, 0, bz], [bx, h, bz], [cx, h, cz], riser);
    }
  }
  // the wall round the back (its outside and top), and the trim's ring
  const top = standsTop(st), H = top + b.wall, d0 = b.depth, d1 = b.depth + 1.2, ring = [];
  for (let i = 0; i < n; i++) {
    const s0 = S[i], s1 = S[(i + 1) % n];
    const [ax, az] = at(s0, d0), [bx, bz] = at(s1, d0), [cx, cz] = at(s1, d1), [ex, ez] = at(s0, d1);
    if (!open(s0, s1, d0 + 0.6)) {
      if (!R) continue;
      // the Colosseum's gate: open to the lintel, the wall carried on over it
      const y0 = ROMAN_GATE_H;
      quad([ex, y0, ez], [cx, y0, cz], [cx, H, cz], [ex, H, ez], wall);
      quad([bx, y0, bz], [ax, y0, az], [ax, H, az], [bx, H, bz], wall);
      quad([ax, y0, az], [bx, y0, bz], [cx, y0, cz], [ex, y0, ez], dark);
      quad([ax, H, az], [ex, H, ez], [cx, H, cz], [bx, H, bz], riser);
      ring.push([new THREE.Vector3(ex, H + 0.05, ez), new THREE.Vector3(cx, H + 0.05, cz)]);
      continue;
    }
    if (R) {
      // the arcade's back: dark behind the arches, set in by the bays' depth (romanFacade's bays stand in front of it)
      const [fx, fz] = at(s0, d1 - 0.6), [gx, gz] = at(s1, d1 - 0.6);
      quad([fx, 0, fz], [gx, 0, gz], [gx, H, gz], [fx, H, fz], dark);
    } else quad([ex, 0, ez], [cx, 0, cz], [cx, H, cz], [ex, H, ez], wall);
    quad([bx, top, bz], [ax, top, az], [ax, H, az], [bx, H, bz], wall);
    quad([ax, H, az], [ex, H, ez], [cx, H, cz], [bx, H, bz], riser);
    ring.push([new THREE.Vector3(ex, H + 0.05, ez), new THREE.Vector3(cx, H + 0.05, cz)]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, toy("#ffffff", { vertexColors: true, rough: 0.6, side: THREE.DoubleSide, rim: st.look.trim, rimStrength: 0.2 }));
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ring.flat()), neon(st.look.trim, 2.6)));
  if (R) g.add(romanFacade(st));
  return g;
}

/** The Send Colosseum's facade: its bays by equal steps round the wall's outside (three storeys of arches and the attic,
 *  each one instanced bay), half-columns at every bay's edge, the velarium's masts on the attic. */
function romanFacade(st) {
  const b = st.bowl, S = coreSamples(b, 24), H = standsTop(st) + b.wall, d1 = b.depth + 1.2, g = new THREE.Group();
  g.name = "colosseum-facade";
  // the outer line, by arc length
  const pts = S.map((s) => [s[0] + s[2] * (b.rc + d1), s[1] + s[3] * (b.rc + d1)]), len = [0];
  for (let i = 1; i <= pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i % pts.length][0] - pts[i - 1][0], pts[i % pts.length][1] - pts[i - 1][1]));
  const total = len.at(-1), pick = (want) => {
    let i = 0;
    while (i < pts.length - 1 && len[i + 1] < want) i++;
    const k = (want - len[i]) / Math.max(1e-6, len[i + 1] - len[i]), a = pts[i], c = pts[(i + 1) % pts.length];
    return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k];
  };
  // (from the main gate's middle, so that every gate's middle falls on a bay's edge: the bays a multiple of four)
  let u0 = 0;
  for (let s = 0, best = Infinity; s < total; s += 0.05) {
    const [x, z] = pick(s), e = Math.hypot(x, z + b.az + d1);
    if (e < best) (best = e), (u0 = s);
  }
  const along = (u) => pick((((u0 / total + u) % 1) + 1) % 1 * total);
  const BAYS = Math.max(24, Math.round(total / 3.4 / 4) * 4), w0 = total / BAYS, bays = [];
  for (let i = 0; i < BAYS; i++) {
    const a = along(i / BAYS), c = along((i + 1) / BAYS), m = along((i + 0.5) / BAYS), tx = c[0] - a[0], tz = c[1] - a[1], k = Math.hypot(tx, tz) || 1;
    // (its face outward, away from the middle; its local x along the wall)
    const s = tz * m[0] - tx * m[1] > 0 ? 1 : -1;
    bays.push({ x: m[0], z: m[1], a, yaw: Math.atan2((s * tz) / k, (-s * tx) / k), sx: k / w0, gate: inGate(b, m[0] * 0.92, m[1] * 0.92) });
  }
  const bayGeo = (h, archW, spring) => {
    const s = new THREE.Shape(), w = w0 / 2, r = archW / 2;
    s.moveTo(-w, 0);
    s.lineTo(-r, 0);
    s.lineTo(-r, spring);
    s.absarc(0, spring, r, Math.PI, 0, true);
    s.lineTo(r, 0);
    s.lineTo(w, 0);
    s.lineTo(w, h);
    s.lineTo(-w, h);
    s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.6);
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), SC = new THREE.Vector3();
  const place = (x, y, z, yaw, sx = 1, sy = 1, sz = 1) => m4.compose(V.set(x, y, z), q.setFromAxisAngle(up, yaw), SC.set(sx, sy, sz));
  const stoneMat = toy(ROMAN.stone, { rough: 0.78, rimStrength: 0.14 });
  const inst = (geo, mat, list, f) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((bb, j) => mesh.setMatrixAt(j, f(bb)));
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    g.add(mesh);
    return mesh;
  };
  for (const [k, [y0, y1]] of ROMAN_STOREYS.entries()) {
    const h = y1 - y0 - 0.35;
    inst(bayGeo(h, w0 * (k ? 0.56 : 0.6), h * (k ? 0.5 : 0.55)), stoneMat, k ? bays : bays.filter((bb) => !bb.gate), (bb) => place(bb.x, y0, bb.z, bb.yaw, bb.sx));
  }
  // the attic: a solid band with a small window in every other bay (one plain bay geometry, scaled)
  const atticY = ROMAN_STOREYS.at(-1)[1], atticH = H - atticY;
  inst(new THREE.BoxGeometry(w0, atticH, 0.6).translate(0, atticH / 2, -0.3), stoneMat, bays, (bb) => place(bb.x, atticY, bb.z, bb.yaw, bb.sx));
  // the cornices: a marble ledge round each storey's top
  const ledge = new THREE.BoxGeometry(w0, 0.35, 0.85).translate(0, -0.18, -0.3);
  inst(ledge, toy(ROMAN.marble, { rough: 0.6 }), ROMAN_STOREYS.flatMap(([, y1]) => bays.map((bb) => ({ ...bb, y: y1 }))), (bb) => place(bb.x, bb.y, bb.z, bb.yaw, bb.sx));
  // half-columns at every bay's edge, each storey's height (the gates' ground storey left open)
  const col = mergeGeometries([new THREE.CylinderGeometry(0.26, 0.3, 1, 10, 1).translate(0, 0.5, 0), new THREE.BoxGeometry(0.7, 0.06, 0.7).translate(0, 0.03, 0), new THREE.BoxGeometry(0.66, 0.08, 0.66).translate(0, 0.96, 0)]);
  const colList = [];
  for (const bb of bays) for (const [k, [y0, y1]] of ROMAN_STOREYS.entries()) if (k || !bb.gate) colList.push({ x: bb.a[0], z: bb.a[1], y: y0, h: y1 - y0 - 0.35, yaw: bb.yaw });
  inst(col, toy(ROMAN.marble, { rough: 0.6, rimStrength: 0.18 }), colList, (c) => place(c.x, c.y, c.z, c.yaw, 1, c.h, 1));
  // the velarium's masts on the attic, every other bay
  inst(new THREE.CylinderGeometry(0.09, 0.13, 3.2, 6).translate(0, 1.6, 0), toy(ROMAN.mast, { rough: 0.8 }), bays.filter((_, i) => i % 2 === 0), (bb) => place(bb.x, H, bb.z, bb.yaw));
  return g;
}

// --- the field ----------------------------------------------------------------------------------------------------
function floorMesh(st, sport = st.sport) {
  const b = st.bowl;
  if (sport === "putt") return greenMesh(st);
  // painted small from far off; near you (sharpen, by the distance rule below) as sharp as a match's own ground is
  // (venue.js groundOf), so only the field you're at takes that much memory
  const W = b.ax * 2, L = b.az * 2, far = Math.min(16, 1400 / Math.max(W, L)), cv = document.createElement("canvas");
  const c = cv.getContext("2d");
  const paint = (ppm) => {
    cv.width = Math.round(W * ppm);
    cv.height = Math.round(L * ppm);
    c.setTransform(ppm, 0, 0, ppm, W * ppm * 0.5, L * ppm * 0.5); // field metres, origin in the middle, +z down the canvas
    PAINT[sport](c, st, W, L);
  };
  paint(far);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  const shape = new THREE.Shape(), S = coreSamples(b, 6);
  S.forEach((s, i) => (i ? shape.lineTo : shape.moveTo).call(shape, s[0] + s[2] * b.rc, -(s[1] + s[3] * b.rc)));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const uv = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / W + 0.5, 0.5 - p.getZ(i) / L);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: sport === "hockey" ? 0.15 : sport === "hoops" || sport === "bowling" ? 0.35 : sport === "colosseum" ? 0.95 : 0.85, metalness: 0 }));
  m.position.y = 0.04;
  m.receiveShadow = true;
  let sharp = false;
  m.userData.sharpen = (d) => {
    // (in close at 30 m from the island, let go past 60: no flapping at the edge)
    const want = d < (sharp ? 60 : 30);
    if (want === sharp) return;
    sharp = want;
    tex.dispose();
    paint(want ? Math.min(44, (lightChip() ? 2048 : 4096) / Math.max(W, L)) : far);
    tex.needsUpdate = true;
  };
  return m;
}
const line = (c, w = 0.12) => ((c.strokeStyle = "#f6f2ff"), (c.lineWidth = w));
export const PAINT = {
  // American football: 120 × 53⅓ yards, the end zones in the stadium's colours with SEND in them, a line every 5
  // yards, the numbers every 10, hash marks every yard
  football(c, st, W, L) {
    const yd = 0.9144, FW = (160 / 3) * yd, FL = 120 * yd, G = 50 * yd;
    c.fillStyle = "#24813a";
    c.fillRect(-W / 2, -L / 2, W, L);
    for (let k = -10; k < 10; k++) ((c.fillStyle = k % 2 ? "#2b9444" : "#27893e"), c.fillRect(-FW / 2, k * 5 * yd, FW, 5 * yd));
    for (const s of [-1, 1]) {
      c.fillStyle = s > 0 ? "#0f6b34" : "#8fd420";
      c.fillRect(-FW / 2, s > 0 ? G : -FL / 2, FW, 10 * yd);
      c.save();
      c.translate(0, s * (G + 5 * yd));
      c.rotate(s > 0 ? Math.PI : 0); // each end zone's word reads from the field, its top toward the goal posts
      c.fillStyle = s > 0 ? "#f4f7f0" : "#0d3a1e";
      c.font = "bold 6px sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("SEND", 0, 0);
      c.restore();
    }
    line(c, 0.15);
    c.strokeRect(-FW / 2, -FL / 2, FW, FL);
    for (let k = -10; k <= 10; k++) {
      const z = k * 5 * yd;
      c.lineWidth = k === 0 ? 0.25 : 0.13;
      c.beginPath(), c.moveTo(-FW / 2, z), c.lineTo(FW / 2, z), c.stroke();
    }
    c.fillStyle = "#f6f2ff";
    for (let k = -50; k <= 50; k++) for (const x of [-6.2 * yd, 6.2 * yd, -FW / 2 + 0.3, FW / 2 - 0.9]) c.fillRect(x, k * yd - 0.04, 0.6, 0.08);
    c.font = "bold 2.2px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let k = -4; k <= 4; k++) {
      const n = 50 - Math.abs(k) * 10;
      for (const x of [-FW / 2 + 11 * yd, FW / 2 - 11 * yd]) {
        c.save();
        c.translate(x, k * 10 * yd);
        c.rotate(x < 0 ? Math.PI / 2 : -Math.PI / 2);
        c.fillText(String(n), 0, 0);
        c.restore();
      }
    }
  },
  soccer(c, st, W, L) {
    c.fillStyle = "#24813a";
    c.fillRect(-W / 2, -L / 2, W, L);
    for (let k = -7; k < 7; k++) ((c.fillStyle = k % 2 ? "#2b9444" : "#27893e"), c.fillRect(-34, k * 7.5, 68, 7.5));
    line(c);
    c.strokeRect(-34, -52.5, 68, 105);
    c.beginPath();
    c.moveTo(-34, 0), c.lineTo(34, 0), c.stroke();
    c.beginPath(), c.arc(0, 0, 9.15, 0, 7), c.stroke();
    for (const s of [-1, 1]) {
      c.strokeRect(-20.16, s > 0 ? 52.5 - 16.5 : -52.5, 40.32, 16.5);
      c.strokeRect(-9.16, s > 0 ? 52.5 - 5.5 : -52.5, 18.32, 5.5);
      c.beginPath(), c.arc(0, s * 41.5, 9.15, s > 0 ? Math.PI * 1.2 : Math.PI * 0.2, s > 0 ? Math.PI * 1.8 : Math.PI * 0.8), c.stroke();
      c.fillStyle = "#f6f2ff";
      c.beginPath(), c.arc(0, s * 41.5, 0.2, 0, 7), c.fill();
    }
    // the small-sided pitches' lines, faint
    c.globalAlpha = 0.35;
    line(c, 0.08);
    c.strokeRect(-25, -37.5, 50, 75);
    c.strokeRect(-16, -25, 32, 50);
    c.globalAlpha = 1;
  },
  hoops(c, st, W, L) {
    c.fillStyle = "#0e5a2a"; // (the run-off round the boards: green)
    c.fillRect(-W / 2, -L / 2, W, L);
    c.fillStyle = "#c79a68";
    c.fillRect(-7.5, -14, 15, 28);
    for (let x = -7.5; x < 7.5; x += 0.6) ((c.fillStyle = Math.round(x / 0.6) % 2 ? "#cca06f" : "#c29361"), c.fillRect(x, -14, 0.6, 28));
    line(c, 0.06);
    c.strokeRect(-7.5, -14, 15, 28);
    c.beginPath(), c.moveTo(-7.5, 0), c.lineTo(7.5, 0), c.stroke();
    c.beginPath(), c.arc(0, 0, 1.8, 0, 7), c.stroke();
    for (const s of [-1, 1]) {
      const hz = s * 12.425;
      c.fillStyle = "rgba(14,122,52,0.9)"; // (the key)
      c.fillRect(-2.45, s > 0 ? hz - 4.2 : -14, 4.9, 5.8);
      c.strokeRect(-2.45, s > 0 ? 14 - 5.8 : -14, 4.9, 5.8);
      c.beginPath(), c.arc(0, s * (14 - 5.8), 1.8, 0, 7), c.stroke();
      c.beginPath();
      c.moveTo(-6.6, s * 14), c.lineTo(-6.6, s * (14 - 2.99));
      const a = Math.acos(6.6 / 6.75);
      c.arc(0, hz, 6.75, s > 0 ? Math.PI + a : Math.PI - a, s > 0 ? -a : a, s < 0);
      c.lineTo(6.6, s * 14), c.stroke();
    }
    c.fillStyle = "rgba(14,122,52,0.95)";
    c.font = "bold 2.2px sans-serif";
    c.textAlign = "center";
    c.rotate(Math.PI); // (read from behind the side at the near end)
    c.fillText("SEND", 0, 0.8);
  },
  tennis(c, st, W, L) {
    c.fillStyle = "#1b6238";
    c.fillRect(-W / 2, -L / 2, W, L);
    c.fillStyle = "#34894a";
    c.fillRect(-5.485, -11.885, 10.97, 23.77);
    line(c, 0.05);
    c.strokeRect(-5.485, -11.885, 10.97, 23.77);
    c.strokeRect(-4.115, -11.885, 8.23, 23.77);
    c.beginPath();
    for (const s of [-1, 1]) c.moveTo(-4.115, s * 6.4), c.lineTo(4.115, s * 6.4), c.moveTo(0, s * 11.885), c.lineTo(0, s * 11.7);
    c.moveTo(0, -6.4), c.lineTo(0, 6.4), c.stroke();
  },
  volley(c, st, W, L) {
    c.fillStyle = "#1a6a3a";
    c.fillRect(-W / 2, -L / 2, W, L);
    c.fillStyle = "#3a9552";
    c.fillRect(-4.5, -9, 9, 18);
    line(c, 0.05);
    c.strokeRect(-4.5, -9, 9, 18);
    c.beginPath();
    for (const z of [-3, 0, 3]) c.moveTo(-4.5, z), c.lineTo(4.5, z);
    c.stroke();
  },
  hockey(c, st, W, L) {
    c.fillStyle = "#141a12";
    c.fillRect(-W / 2, -L / 2, W, L);
    c.fillStyle = "#eef8ff";
    rrPath(c, 13, 30, 8.5);
    c.fill();
    c.lineWidth = 0.3;
    c.strokeStyle = "#0e7a34";
    c.beginPath(), c.moveTo(-13, 0), c.lineTo(13, 0), c.stroke();
    c.lineWidth = 0.08;
    for (const s of [-1, 1]) c.beginPath(), c.moveTo(-12, s * 26), c.lineTo(12, s * 26), c.stroke();
    c.strokeStyle = "#4fb81e";
    c.lineWidth = 0.3;
    for (const s of [-1, 1]) c.beginPath(), c.moveTo(-13, s * 7.6), c.lineTo(13, s * 7.6), c.stroke();
    c.lineWidth = 0.06;
    c.strokeStyle = "#0e7a34";
    for (const [x, z] of [[0, 0], [-6.7, 20], [6.7, 20], [-6.7, -20], [6.7, -20]]) c.beginPath(), c.arc(x, z, 4.5, 0, 7), c.stroke();
    c.fillStyle = "rgba(158,232,31,0.4)";
    for (const s of [-1, 1]) c.beginPath(), c.arc(0, s * 26, 1.8, s > 0 ? Math.PI : 0, s > 0 ? Math.PI * 2 : Math.PI), c.fill();
    c.fillStyle = "rgba(14,122,52,0.28)";
    c.font = "bold 4px sans-serif";
    c.textAlign = "center";
    c.rotate(Math.PI);
    c.fillText("SEND", 0, 1.4);
  },
  slugger(c, st, W, L) {
    c.fillStyle = "#141a12";
    c.fillRect(-W / 2, -L / 2, W, L);
    c.fillStyle = "#2f8f3a";
    c.beginPath(), c.arc(0, 0, 62, 0, 7), c.fill();
    for (let k = 0; k < 18; k++) ((c.fillStyle = k % 2 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.04)"), c.beginPath(), c.moveTo(0, -44), c.arc(0, -44, 120, Math.PI * 0.25 + (k / 18) * Math.PI * 0.5, Math.PI * 0.25 + ((k + 1) / 18) * Math.PI * 0.5), c.fill());
    c.strokeStyle = "#a8743c";
    c.lineWidth = 3;
    c.beginPath(), c.arc(0, 0, 60.5, 0, 7), c.stroke(); // the warning track
    c.fillStyle = "#b07a45";
    c.beginPath(), c.moveTo(0, -48), c.lineTo(20, -28.4), c.arc(0, -44, 28.3, Math.PI * 0.25, Math.PI * 0.75), c.lineTo(0, -48), c.fill();
    c.fillStyle = "#2f8f3a";
    c.beginPath(), c.moveTo(0, -42), c.lineTo(13.2, -28.4), c.lineTo(0, -15), c.lineTo(-13.2, -28.4), c.closePath(), c.fill();
    c.fillStyle = "#b07a45";
    c.beginPath(), c.arc(0, -29.2, 2.4, 0, 7), c.fill();
    line(c, 0.1);
    c.beginPath(), c.moveTo(0, -44), c.lineTo(62 * 0.72, -44 + 62 * 1.0), c.moveTo(0, -44), c.lineTo(-62 * 0.72, -44 + 62 * 1.0), c.stroke();
    c.fillStyle = "#f6f2ff";
    for (const [x, z] of [[15.56, -28.44], [0, -12.89], [-15.56, -28.44]]) c.fillRect(x - 0.2, z - 0.2, 0.4, 0.4);
    c.beginPath(), c.moveTo(0, -44.3), c.lineTo(0.22, -44.1), c.lineTo(0.22, -43.8), c.lineTo(-0.22, -43.8), c.lineTo(-0.22, -44.1), c.fill();
  },
  // the Send Colosseum's sand: raked round the oval, the Send mark in the middle, the hypogeum's trapdoors
  colosseum(c, st, W, L) {
    c.fillStyle = "#e2c58f";
    c.fillRect(-W / 2, -L / 2, W, L);
    c.lineWidth = 0.06;
    for (let k = 1; k < 14; k++) {
      c.strokeStyle = k % 2 ? "rgba(150,112,60,0.18)" : "rgba(255,246,220,0.22)";
      c.beginPath();
      c.ellipse(0, 0, (W / 2) * (k / 14), (L / 2) * (k / 14), 0, 0, Math.PI * 2);
      c.stroke();
    }
    for (const [x, z] of [[-W * 0.22, -L * 0.3], [W * 0.22, -L * 0.3], [-W * 0.22, L * 0.3], [W * 0.22, L * 0.3], [0, -L * 0.38], [0, L * 0.38]]) {
      c.fillStyle = "#8a6a44";
      c.fillRect(x - 0.8, z - 0.8, 1.6, 1.6);
      c.strokeStyle = "#5c4630";
      c.lineWidth = 0.12;
      c.strokeRect(x - 0.8, z - 0.8, 1.6, 1.6);
    }
    c.strokeStyle = st.look.trim;
    c.lineWidth = 0.35;
    c.beginPath();
    c.arc(0, 0, 3.2, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = st.look.trim;
    c.font = "bold 1.6px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.rotate(Math.PI); // (read from the main gate, walking in: the canvas's top is the gate's end)
    c.fillText("SEND", 0, 0.1);
  },
  bowling(c, st, W, L) {
    // the hall's carpet round the lanes (alley.js draws the lanes, the approach and the rest): deep green, Send confetti
    c.fillStyle = "#0c2415";
    c.fillRect(-W / 2, -L / 2, W, L);
    let s = 11;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), ink = ["#9ee81f55", "#ffffff33", "#c6f00044", "#1f944788"];
    for (let k = 0; k < W * L * 1.6; k++) {
      c.fillStyle = ink[k % ink.length];
      const x = (rnd() - 0.5) * W, z = (rnd() - 0.5) * L, r = 0.05 + rnd() * 0.1;
      if (k % 3) c.fillRect(x, z, r * 1.6, r * 0.5);
      else c.beginPath(), c.arc(x, z, r, 0, Math.PI * 2), c.fill();
    }
  },
};
function rrPath(c, hx, hz, r) {
  c.beginPath();
  c.moveTo(-hx + r, -hz);
  c.arcTo(hx, -hz, hx, hz, r);
  c.arcTo(hx, hz, -hx, hz, r);
  c.arcTo(-hx, hz, -hx, -hz, r);
  c.arcTo(-hx, -hz, hx, -hz, r);
  c.closePath();
}
function greenMesh(st) {
  // the green as it rolls (putt.js heightAt: what the ball feels), mown in stripes, the cups and their flags
  const geo = new THREE.CircleGeometry(GREEN.R + 1.5, 72, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);
  const sub = new THREE.PlaneGeometry(GREEN.R * 2 + 3, GREEN.R * 2 + 3, 90, 90);
  sub.rotateX(-Math.PI / 2);
  const p = sub.attributes.position, col = [];
  const a = new THREE.Color("#4fbf55"), b = new THREE.Color("#46b04c"), fringe = new THREE.Color("#2f8a3a");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    p.setY(i, r <= GREEN.R + 1.5 ? greenAt(x, z) + 0.05 : -0.2);
    const c = r > GREEN.R ? fringe : Math.floor((x + 40) / 2.4) % 2 ? a : b;
    col.push(c.r, c.g, c.b);
  }
  sub.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  sub.computeVertexNormals();
  geo.dispose();
  const g = new THREE.Group();
  const m = new THREE.Mesh(sub, toy("#ffffff", { vertexColors: true, rough: 0.9, rimStrength: 0.1 }));
  m.receiveShadow = true;
  g.add(m);
  const cups = [], flags = [], poles = [];
  HOLES.forEach(([tee, cup], k) => {
    const y = greenAt(cup[0], cup[1]) + 0.055;
    cups.push(new THREE.CircleGeometry(GREEN.cupR * 1.6, 16).rotateX(-Math.PI / 2).translate(cup[0], y, cup[1]));
    poles.push(new THREE.CylinderGeometry(0.012, 0.012, 2.1, 6).translate(cup[0], y + 1.05, cup[1]));
    flags.push(paint(new THREE.PlaneGeometry(0.55, 0.36).translate(cup[0] + 0.28, y + 1.9, cup[1]), k % 2 ? PAL.white : PAL.acid));
    cups.push(new THREE.RingGeometry(0.14, 0.2, 12).rotateX(-Math.PI / 2).translate(tee[0], greenAt(tee[0], tee[1]) + 0.06, tee[1]));
  });
  g.add(new THREE.Mesh(mergeGeometries(cups), new THREE.MeshBasicMaterial({ color: "#040604" })));
  g.add(new THREE.Mesh(mergeGeometries(poles), toy("#f6f2ff", { rough: 0.3 })));
  g.add(new THREE.Mesh(mergeGeometries(flags), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  return g;
}

// --- each sport's furniture ---------------------------------------------------------------------------------------
function propsOf(st, sport = st.sport) {
  let extra = null;
  const solid = [], glow = [], glass = [], white = (geo) => solid.push(paint(geo, "#f6f2ff"));
  const cyl = (r, h, x, y, z) => new THREE.CylinderGeometry(r, r, h, 8).translate(x, y, z);
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  switch (sport) {
    case "football":
      // the goalposts at the back of each end zone: the gooseneck, the crossbar at 10 ft, the uprights 18 ft 6 in apart
      for (const s of [-1, 1]) {
        const z = s * 60 * 0.9144, gold = (geo) => solid.push(paint(geo, "#c6f000"));
        gold(cyl(0.12, 3.05, 0, 1.52, z + s * 1.2));
        gold(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 8).rotateX(Math.PI / 2).translate(0, 3.05, z + s * 0.6));
        gold(new THREE.CylinderGeometry(0.08, 0.08, 5.64, 8).rotateZ(Math.PI / 2).translate(0, 3.05, z));
        for (const x of [-2.82, 2.82]) gold(cyl(0.06, 9, x, 3.05 + 4.5, z));
      }
      break;
    case "soccer":
      for (const s of [-1, 1]) {
        const z = s * 52.5;
        white(cyl(0.06, 2.44, -3.66, 1.22, z));
        white(cyl(0.06, 2.44, 3.66, 1.22, z));
        white(new THREE.CylinderGeometry(0.06, 0.06, 7.44, 8).rotateZ(Math.PI / 2).translate(0, 2.44, z));
        glass.push(box(7.32, 2.44, 0.02, 0, 1.22, z + s * 1.8), box(0.02, 2.44, 1.8, -3.66, 1.22, z + s * 0.9), box(0.02, 2.44, 1.8, 3.66, 1.22, z + s * 0.9), box(7.32, 0.02, 1.8, 0, 2.44, z + s * 0.9));
        for (const x of [-34, 34]) solid.push(paint(cyl(0.02, 1.5, x, 0.75, z), PAL.white));
      }
      break;
    case "hoops":
      for (const s of [-1, 1]) {
        solid.push(paint(box(0.3, 3.4, 0.3, 0, 1.7, s * 14.6), "#1d2719"), paint(box(0.2, 0.2, 1.8, 0, 3.4, s * 13.7), "#1d2719"));
        glass.push(box(1.8, 1.05, 0.04, 0, 3.425, s * 12.8));
        glow.push(paint(new THREE.TorusGeometry(0.225, 0.02, 6, 20).rotateX(Math.PI / 2).translate(0, 3.05, s * 12.425), PAL.acid));
        glow.push(paint(box(0.6, 0.04, 0.05, 0, 3.2, s * 12.78), PAL.white));
      }
      break;
    case "tennis":
      white(box(12.8, 0.05, 0.05, 0, 0.914, 0));
      glass.push(box(12.8, 0.86, 0.01, 0, 0.47, 0));
      for (const x of [-6.4, 6.4]) solid.push(paint(cyl(0.05, 1.07, x, 0.535, 0), "#1d2719"));
      solid.push(paint(box(0.8, 2.2, 0.8, -7.6, 1.1, 0), "#1d2719"));
      break;
    case "volley":
      white(box(9.6, 0.08, 0.05, 0, 2.43, 0));
      glass.push(box(9.6, 0.9, 0.01, 0, 1.98, 0));
      for (const x of [-4.5, 4.5]) glow.push(paint(cyl(0.015, 0.8, x, 2.8, 0), PAL.white));
      for (const x of [-5.3, 5.3]) solid.push(paint(cyl(0.06, 2.6, x, 1.3, 0), "#1d2719"));
      break;
    case "hockey": {
      // the boards and the glass round the rink, the nets
      const S = coreSamples({ ax: 13, az: 30, rc: 8.5 }, 8);
      S.forEach((s, i) => {
        const t = S[(i + 1) % S.length], ax = s[0] + s[2] * 8.5, az = s[1] + s[3] * 8.5, bx = t[0] + t[2] * 8.5, bz = t[1] + t[3] * 8.5, l = Math.hypot(bx - ax, bz - az);
        solid.push(paint(box(l + 0.05, 1.07, 0.12, 0, 0, 0).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, 0.54, (az + bz) / 2), "#f6f2ff"));
        glow.push(paint(box(l + 0.05, 0.08, 0.14, 0, 0, 0).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, 1.1, (az + bz) / 2), PAL.lime));
        glass.push(box(l + 0.05, 1.5, 0.03, 0, 0, 0).rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, 1.85, (az + bz) / 2));
      });
      for (const s of [-1, 1]) {
        const z = s * 26;
        solid.push(paint(cyl(0.03, 1.22, -0.915, 0.61, z), "#1fa34a"), paint(cyl(0.03, 1.22, 0.915, 0.61, z), "#1fa34a"), paint(new THREE.CylinderGeometry(0.03, 0.03, 1.83, 6).rotateZ(Math.PI / 2).translate(0, 1.22, z), "#1fa34a"));
        glass.push(box(1.83, 1.22, 0.02, 0, 0.61, z + s * 1.0), box(0.02, 1.22, 1.0, -0.915, 0.61, z + s * 0.5), box(0.02, 1.22, 1.0, 0.915, 0.61, z + s * 0.5));
      }
      break;
    }
    case "slugger":
      // the fence's pads, the foul poles, the backstop
      for (const s of [-1, 1]) glow.push(paint(cyl(0.12, 14, s * 62 * Math.SQRT1_2 * 0.98, 7, -44 + 62 * 0.98 * 0.9), PAL.acid));
      glass.push(box(16, 6, 0.05, 0, 3, -50));
      white(box(0.45, 0.08, 0.45, 15.56, 0.04, -28.44), box(0.45, 0.08, 0.45, 0, 0.04, -12.89));
      white(box(0.45, 0.08, 0.45, -15.56, 0.04, -28.44));
      break;
    case "bowling":
      extra = alleyOf(st); // the alley: lanes, gutters, ball returns, masking units, screens, settees (alley.js)
      break;
    case "putt":
      break;
  }
  const g = new THREE.Group();
  if (solid.length) {
    const m = new THREE.Mesh(mergeGeometries(solid), toy("#ffffff", { vertexColors: true, rough: 0.4, rimStrength: 0.25 }));
    m.castShadow = true;
    g.add(m);
  }
  if (glow.length) g.add(new THREE.Mesh(mergeGeometries(glow), neon("#ffffff", 2.4, { vertexColors: true })));
  if (glass.length) g.add(new THREE.Mesh(mergeGeometries(glass), new THREE.MeshStandardMaterial({ color: "#cfefff", transparent: true, opacity: 0.22, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false })));
  if (extra) g.add(extra);
  return g;
}

// --- the dome, the lights, the sign, the screen ---------------------------------------------------------------------
function roofMesh(st) {
  const b = st.bowl, rx = b.ax + b.depth + 1.2, rz = b.az + b.depth + 1.2, top = standsTop(st) + b.wall;
  const g = new THREE.Group();
  const dome = new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0.12, Math.PI / 2 - 0.12);
  dome.scale(rx, b.roof - top, rz).translate(0, top, 0);
  g.add(new THREE.Mesh(dome, new THREE.MeshStandardMaterial({ color: "#9fe0ff", transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false })));
  const ribs = [];
  for (let k = 0; k < 12; k++) {
    const pts = [];
    for (let j = 0; j <= 16; j++) {
      const v = 0.12 + (j / 16) * (Math.PI / 2 - 0.24), a = (k / 12) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * Math.sin(v) * rx, top + Math.cos(v) * (b.roof - top), Math.sin(a) * Math.sin(v) * rz));
    }
    for (let j = 0; j < 16; j++) ribs.push(pts[j], pts[j + 1]);
  }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ribs), neon(st.look.trim, 2)));
  return g;
}
function floodlights(st) {
  const b = st.bowl, top = standsTop(st) + b.wall, H = top + 14, poles = [], lamps = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const r = b.rc + b.depth + 2, x = sx * (b.ax - b.rc + r * 0.72), z = sz * (b.az - b.rc + r * 0.72);
    poles.push(new THREE.CylinderGeometry(0.35, 0.6, H, 8).translate(x, H / 2, z));
    lamps.push(new THREE.BoxGeometry(4, 2.2, 0.5).lookAt(new THREE.Vector3(-x, -H, -z)).translate(x * 0.97, H, z * 0.97));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(poles), toy("#1d2719", { rough: 0.5 })));
  g.add(new THREE.Mesh(mergeGeometries(lamps), neon("#fff4dc", 3.2)));
  return g;
}
/** The Send Colosseum's lights: a brazier on the attic over every few bays, its fire lit (as torches, not floodlights). */
function braziers(st) {
  const b = st.bowl, H = standsTop(st) + b.wall, S = coreSamples(b, 12), d = b.depth + 0.6, bowls = [], fire = [];
  for (let i = 0; i < S.length; i += 3) {
    const s = S[i], x = s[0] + s[2] * (b.rc + d), z = s[1] + s[3] * (b.rc + d);
    bowls.push(new THREE.CylinderGeometry(0.5, 0.22, 0.5, 8).translate(x, H + 0.25, z), new THREE.CylinderGeometry(0.07, 0.1, 0.9, 6).translate(x, H - 0.2, z));
    fire.push(new THREE.ConeGeometry(0.38, 0.9, 7).translate(x, H + 0.9, z));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(bowls), toy("#6e5130", { rough: 0.5, metal: 0.4 })));
  g.add(new THREE.Mesh(mergeGeometries(fire), neon("#ffb340", 3.2)));
  return g;
}
function textCanvas(w, h, draw) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d"), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { cv, tex };
}
function signMesh(st) {
  const b = st.bowl, top = standsTop(st) + b.wall;
  const { tex } = textCanvas(1024, 192, (c, w, h) => {
    c.fillStyle = "#141a12";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = st.look.trim;
    c.lineWidth = 10;
    c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = "#f6f2ff";
    c.font = "bold 96px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(`${st.emoji} ${st.name}`, w / 2, h / 2 + 4);
  });
  const W = Math.min(26, (b.ax + b.depth) * 1.2), m = new THREE.Mesh(new THREE.PlaneGeometry(W, W * 0.1875), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  m.position.set(0, top + 3.6, -(b.az + b.depth + 1.3));
  m.rotation.y = Math.PI;
  return m;
}
function screenOf(st) {
  const b = st.bowl, top = standsTop(st) + b.wall, { cv, tex } = textCanvas(768, 384, () => {});
  const W = Math.min(18, b.ax * 0.9 + 4), mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, W / 2), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  mesh.position.set(0, top + W / 4 + 0.6, b.az + b.depth * 0.85);
  mesh.rotation.y = Math.PI;
  if (st.bowl.seats === "back") mesh.position.set(0, 5.4, 15.5);
  const draw = (lines) => {
    const c = cv.getContext("2d");
    c.fillStyle = "#040604";
    c.fillRect(0, 0, 768, 384);
    c.strokeStyle = st.look.trim;
    c.lineWidth = 8;
    c.strokeRect(4, 4, 760, 376);
    c.textAlign = "center";
    c.fillStyle = "#f6f2ff";
    const L = lines ?? (st.page ? [`${st.emoji} ${st.name}`, "Fights", "E at the gate: fight by code"] : [`${st.emoji} ${st.name}`, "Send Sports", "E at the gate: play, book, watch"]);
    L.slice(0, 4).forEach((t, k) => {
      c.font = `bold ${k === 1 ? 92 : 46}px sans-serif`;
      c.fillStyle = k === 1 ? "#c6f000" : k === 3 ? "#9ee81f" : "#f6f2ff";
      c.fillText(String(t).slice(0, 34), 384, [88, 212, 290, 352][k]);
    });
    tex.needsUpdate = true;
  };
  draw(null);
  return { mesh, draw };
}

// --- the crowd ------------------------------------------------------------------------------------------------------
/** One that's only heard: a stadium in full seats its own. */
const unseen = () => ({ mesh: null, excite: 0, tick(dt) { this.excite = Math.max(0, this.excite - dt * 0.25); } });
function crowdOf(st) {
  const want = CROWD[st.sport ?? st.id] ?? 400, b = st.bowl, S = coreSamples(b, 12), spots = [];
  const tiers = Math.ceil(b.depth / b.step);
  let seed = st.id.length * 977;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // seats along each tier, a fan in some of them
  for (let k = 0; k < tiers - 1; k++)
    for (let i = 0; i < S.length; i++) {
      const s0 = S[i], s1 = S[(i + 1) % S.length], d = k * b.step + b.step * 0.55;
      const p0 = [s0[0] + s0[2] * (b.rc + d), s0[1] + s0[3] * (b.rc + d)], p1 = [s1[0] + s1[2] * (b.rc + d), s1[1] + s1[3] * (b.rc + d)];
      const seg = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      for (let u = 0.3; u < seg; u += 0.7) {
        const x = p0[0] + ((p1[0] - p0[0]) * u) / seg, z = p0[1] + ((p1[1] - p0[1]) * u) / seg;
        if (inGate(b, x, z) || (b.seats === "back" && z > 0) || bowlDist(b, x, z) < 0) continue;
        spots.push([x, (k + 1) * b.rise, z]);
      }
    }
  if (!spots.length) return null;
  // the fans: real Sendlings (folk.js) in the stadium's colours, most standing, a third with their arms up, all bobbing on
  // the GPU (two instanced draws; a big stadium's in the lightest bake)
  const n = Math.min(want, spots.length), detail = n > 1000 ? "far" : "crowd";
  const sets = ["stand", "cheer"].map((pose) => createFolk({ cap: n, pose, detail, bob: 0.15, name: "stadium-crowd" }));
  const group = new THREE.Group();
  group.name = "stadium-crowd";
  for (const f of sets) group.add(f.group);
  const palette = [st.look.trim, PAL.white, PAL.white, PAL.acid, "#1f9447", PAL.lime, "#f6f2ff", "#141a12"];
  const got = [0, 0];
  for (let i = 0; i < n; i++) {
    const s = spots[Math.floor(rnd() * spots.length)], k = rnd() < 0.33 ? 1 : 0, j = got[k]++;
    sets[k].put(j, s[0] + (rnd() - 0.5) * 0.2, s[1], s[2], Math.atan2(-s[0], -s[2]), 0.62); // (facing the field)
    sets[k].colors(j, fanColors(palette[Math.floor(rnd() * palette.length)], i));
  }
  sets.forEach((f, k) => ((f.count = got[k]), f.flush(true)));
  const crowd = {
    mesh: group,
    excite: 0,
    tick(dt, t) {
      crowd.excite = Math.max(0, crowd.excite - dt * 0.25);
      for (const f of sets) f.tick(t, 0.06 + crowd.excite * 0.4);
    },
  };
  return crowd;
}
