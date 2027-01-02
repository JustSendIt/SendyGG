// Space over Sendy's Universe (UNIVERSE.md §4 "The sky and space"): fly up and the sky thins to
// black (daynight.js); the Send Moon circles the islands once a day with the sun (moonorbit.js), a big
// SendRH-green-and-white moon you can fly round and land on (its gravity is low: you jump four times higher), hollow,
// with a club inside, the Holo Moon (holomoon.js), whose one small door is on its dark side, the far side
// that always faces out to space; the stars of space float in
// their constellations, each yours once for a little XP (the server takes it when the world socket
// saw you near it); and up past y 250 you're in space, a region of the world of its own (its rules: no
// warp in, but to the Holo Moon), on the same list as everyone below (worlds.js shardOf).
//
//   const space = createSpace({ meta, sky, dn });  space.update(dt, t, reduced)   (every frame)
//
// The moon's shell is solid: its top is ground (within 80% of its radius: the steep sides aren't), the
// rest pushes you off, and the camera never goes through it; only its door lets you in, and inside the
// club's floor, stage and tunnel are ground (moonorbit.js hollowOf). Wherever it goes it takes you along:
// standing on it, or dancing inside, you ride round the world with it. Its place comes from the server's
// clock (the world socket's), so every screen sees it, and everyone in it, in the same place. Altitude helps you look: once you're flying high
// and haven't aimed the camera for a moment, it levels out so the sky ahead comes into view.
import * as THREE from "three";
import { P, gainXP, save } from "../state.js";
import { toast } from "../ui.js";
import { fileUrl, getManifest, loadGLB } from "./assets.js";
import { bakeForInstancing } from "./bake.js";
import { PAL, neon, toy } from "./mats.js";
import { createHoloMoon } from "./holomoon.js";
import { createMoonFlags } from "./moonflags.js";
import { fromMoon, hollowOf, orbitOf, toMoon } from "./moonorbit.js";
import { Chip } from "./sounds.js";
import { smooth } from "../helpers.js";
import { serverRegion } from "./region.js";
import { hide, put } from "../onpage.js";

const BODY = 0.9;

// --- the moon's surface ------------------------------------------------------------------------------
const moonVert = /* glsl */ `
  varying vec3 vObj;
  varying vec3 vLoc;
  varying vec3 vW;
  varying vec3 vN;
  void main() {
    vObj = normalize(position);
    vLoc = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const moonFrag = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uCam;
  uniform vec3 uHaze;
  uniform float uHazeK, uNight, uTime, uDoorK;
  uniform vec4 uDoor; // the door: half its width, its sill, its top, and (w) 1 when there is one
  uniform vec3 uDoorCol;
  varying vec3 vObj;
  varying vec3 vLoc;
  varying vec3 vW;
  varying vec3 vN;
  vec3 hash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n = mix(mix(mix(hash3(i).x, hash3(i + vec3(1, 0, 0)).x, f.x), mix(hash3(i + vec3(0, 1, 0)).x, hash3(i + vec3(1, 1, 0)).x, f.x), f.y),
                  mix(mix(hash3(i + vec3(0, 0, 1)).x, hash3(i + vec3(1, 0, 1)).x, f.x), mix(hash3(i + vec3(0, 1, 1)).x, hash3(i + vec3(1, 1, 1)).x, f.x), f.y), f.z);
    return n;
  }
  // craters: cells of a 3D Voronoi on the sphere; returns height, and how much of a neon rim
  vec2 craters(vec3 p, float k) {
    vec3 c = p * k, i = floor(c);
    float h = 0.0, glow = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 cell = i + vec3(x, y, z);
      vec3 r = hash3(cell);
      vec3 f = cell + 0.15 + 0.7 * r;
      float rad = 0.18 + 0.32 * r.y;
      float d = length(c - f) / rad;
      if (d < 1.4) {
        float bowl = d < 1.0 ? (d * d - 1.0) * 0.9 : 0.0;
        float e1 = (d - 1.0) * 5.0, e2 = (d - 1.0) * 9.0; // (squares, never pow of a negative)
        float rim = exp(-e1 * e1) * 0.55;
        h += (bowl + rim) * (0.4 + 0.6 * r.z);
        glow = max(glow, step(0.86, r.x) * exp(-e2 * e2));
      }
    }
    return vec2(h, glow);
  }
  void main() {
    // the door on the dark side (+z): a hole through the shell, the tunnel's walls behind it
    float dx = abs(vLoc.x) - uDoor.x, dy = max(uDoor.y - vLoc.y, vLoc.y - uDoor.z);
    if (uDoor.w > 0.5 && vLoc.z > 0.0 && dx < 0.0 && dy < 0.0) discard;
    vec3 o = normalize(vObj);
    vec2 c1 = craters(o, 3.2), c2 = craters(o, 9.0);
    float maria = smoothstep(0.42, 0.62, vnoise(o * 2.1 + 3.0) * 0.6 + vnoise(o * 4.7) * 0.4);
    float h = c1.x * 0.9 + c2.x * 0.35 + vnoise(o * 30.0) * 0.12;
    // bump the normal by the height's screen-space slope
    vec3 n = normalize(vN);
    vec3 dpx = dFdx(vW), dpy = dFdy(vW);
    float dhx = dFdx(h), dhy = dFdy(h);
    vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    vec3 nb = abs(det) * n - grad * 2.2;
    n = dot(nb, nb) > 1e-12 ? normalize(nb) : n;
    // SendRH's colours: white highlands, near-black ink-green seas, acid-green neon
    vec3 albedo = mix(vec3(0.9, 0.94, 0.91), vec3(0.13, 0.17, 0.14), maria) * (0.86 + 0.14 * clamp(h + 0.5, 0.0, 1.0));
    float ndl = max(0.0, dot(n, uSun));
    vec3 col = albedo * (vec3(1.0, 1.0, 0.98) * ndl * 1.25 + vec3(0.05, 0.07, 0.05));
    // the neon: some craters' rims glow (acid green or white), brighter by night; an acid-to-white limb
    float g = max(c1.y, c2.y * 0.7);
    col += mix(vec3(0.78, 0.94, 0.0), vec3(0.96, 0.97, 0.94), step(0.62, fract(dot(floor(o * 3.2), vec3(1.7, 2.3, 3.1))))) * g * (0.5 + 1.6 * uNight) * (1.0 - 0.6 * uDoor.w * smoothstep(0.15, 0.65, o.z));
    vec3 v = normalize(uCam - vW);
    float lf = clamp(1.0 - dot(normalize(vN), v), 0.0, 1.0);
    float limb = lf * lf * lf;
    // the dark side (+z, facing out to space, the door's side): no neon limb, dimmer craters, only the door's light
    float dark = uDoor.w * smoothstep(0.15, 0.65, vObj.z);
    limb *= 1.0 - 0.8 * dark;
    col += mix(vec3(0.62, 0.91, 0.0), vec3(0.92, 0.97, 0.88), 0.5 + 0.5 * vObj.y) * limb * (0.35 + 0.65 * uNight);
    // the door's neon frame, and the club's light spilling round it, pulsing with the beat
    if (uDoor.w > 0.5 && vLoc.z > 0.0) {
      float e = max(dx, dy);
      vec3 dc = vec3(0.0, 0.5 * (uDoor.y + uDoor.z), vLoc.z) - vLoc;
      col += uDoorCol * (smoothstep(1.4, 0.0, abs(e)) * 2.2 + exp(-dot(dc, dc) / 260.0) * (0.4 + 0.8 * uDoorK));
    }
    // seen through the air from far below, the day's sky veils it
    col = mix(col, uHaze, uHazeK);
    gl_FragColor = vec4(col, 1.0);
  }`;
const haloVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const haloFrag = /* glsl */ `
  uniform float uK;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.33, d) * (1.0 - smoothstep(0.33, 0.3, d)) * uK;
    gl_FragColor = vec4(vec3(0.6, 0.86, 0.18) * a, a); // acid green
  }`;

// the stars' glow: points that stay a few pixels big however far, twinkling (gold; the Moon's Crown acid green)
const glowVert = /* glsl */ `
  attribute float aOn;
  attribute float aMoon;
  uniform float uPx, uTime;
  varying float vA;
  varying float vMoon;
  void main() {
    vMoon = aMoon;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = max(1.0, -mv.z);
    gl_PointSize = clamp(uPx * 9.0 / d, 6.0, 90.0) * aOn;
    vA = aOn * (0.75 + 0.25 * sin(uTime * 3.0 + position.x * 0.37 + position.z * 0.11));
  }`;
const glowFrag = /* glsl */ `
  varying float vA;
  varying float vMoon;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    float spike = max(exp(-abs(c.x) * 40.0) , exp(-abs(c.y) * 40.0)) * smoothstep(0.5, 0.0, r);
    float a = (smoothstep(0.5, 0.0, r) * 0.6 + spike * 0.8) * vA;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(1.0, 0.78, 0.32), vec3(0.78, 0.94, 0.0), vMoon) * a * 2.2, a);
  }`;

/**
 * @param o.meta  the world's API (world.js)
 * @param o.sky   skyOf(sky.json) shapes: { doc, floorAt }
 * @param o.dn    daynight.js
 * @param o.fun   () => meta/fun's API (window.metaFun), for its HUD and progress (may be null)
 */
export function createSpace({ meta, sky, dn, progress = null }) {
  const { scene, camera, player, colliders, fx, labels, engine: eng } = meta;
  const doc = sky.doc;
  const M = doc.moon;
  const R = M.r;
  const orbit = orbitOf(M);
  const H = hollowOf(M);
  /** The server's clock (ms): the world socket's once it has heard it, else this device's (nudged by clouds.js). */
  const clockMs = () => {
    const link = window.metaSocial?.link;
    if (link?.clockSet) return link.serverNow();
    const c = meta.clouds?.now?.();
    return Number.isFinite(c) ? c * 1000 : Date.now();
  };
  // where the moon is now: its centre and its turn (its local +z, the door, points out to space)
  const pose = orbit ? orbit.at(clockMs()) : { x: M.p[0], y: M.p[1], z: M.p[2], yaw: 0 };
  const mc = new THREE.Vector3(pose.x, pose.y, pose.z);

  // --- the moon ----------------------------------------------------------------------------------------
  const moonU = {
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uCam: { value: new THREE.Vector3() },
    uHaze: { value: new THREE.Color() },
    uHazeK: { value: 0 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uDoor: { value: H ? new THREE.Vector4(H.door.w / 2, H.floorY - 0.5, H.floorY + H.door.h, 1) : new THREE.Vector4() },
    uDoorCol: { value: new THREE.Color(PAL.acid) },
    uDoorK: { value: 0 },
  };
  const detail = eng.tier >= 3 ? 36 : eng.tier === 2 ? 26 : 16; // edge subdivisions: 20·(d+1)² triangles (27k on high)
  const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(R, detail), new THREE.ShaderMaterial({ uniforms: moonU, vertexShader: moonVert, fragmentShader: moonFrag, fog: false }));
  moon.name = "moon";
  moon.position.copy(mc);
  moon.rotation.y = pose.yaw;
  moon.frustumCulled = false;
  scene.add(moon);
  const haloU = { uK: { value: 0 } };
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(R * 4.2, R * 4.2), new THREE.ShaderMaterial({ uniforms: haloU, vertexShader: haloVert, fragmentShader: haloFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  halo.name = "Neon_moonHalo";
  halo.position.copy(mc);
  halo.renderOrder = -5;
  halo.frustumCulled = false;
  scene.add(halo);
  const moonTag = document.createElement("div");
  moonTag.className = "sky-tag sky-tag-moon";
  const tagAnchor = new THREE.Vector3(mc.x, mc.y + R + 18, mc.z);
  const moonLabel = labels.add({ anchor: tagAnchor, el: moonTag, far: 1e5, priority: 2 });

  // the moon's shell is solid: ground on its top, a wall elsewhere, and the camera stays out of it; inside, the club
  const capR2 = (R * doc.moon.walk) ** 2;
  const moonTop = (x, z) => {
    const d2 = (x - mc.x) ** 2 + (z - mc.z) ** 2;
    return d2 < capR2 ? mc.y + Math.sqrt(R * R - d2) : -Infinity;
  };
  const near2 = (R + 40) ** 2;
  const lp = { x: 0, y: 0, z: 0 }, ld = { x: 0, y: 0, z: 0 }, was = new THREE.Vector3(), nrm = new THREE.Vector3();
  const ground0 = colliders.ground;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs);
    let m = moonTop(x, z);
    if (!(m <= footY + step)) m = -Infinity;
    if (H && (x - mc.x) ** 2 + (z - mc.z) ** 2 < near2) {
      lp.x = x;
      lp.y = footY;
      lp.z = z;
      toMoon(pose, lp, lp);
      const c = H.ground(lp.x, lp.z, footY - mc.y, step);
      if (c > -Infinity && c + mc.y > m) m = c + mc.y;
    }
    return m > g ? m : g;
  };
  const push0 = colliders.push;
  colliders.push = (pos, r, footY, headY, step) => {
    const hit = push0(pos, r, footY, headY, step);
    const cy = (footY + headY) / 2;
    nrm.set(pos.x - mc.x, cy - mc.y, pos.z - mc.z);
    const d = nrm.length(), min = R + r + 0.45;
    if (d >= min || d < 1e-6) return hit;
    was.copy(pos);
    if (H) {
      // the hollow: the shell, the door's tunnel, the floor, the stage (in the moon's own frame)
      toMoon(pose, pos, lp);
      if (!H.push(lp, r, footY - mc.y, headY - mc.y)) return hit;
      fromMoon(pose, lp, pos);
    } else {
      // standing on the walkable cap is the ground's business, not a push
      if (moonTop(pos.x, pos.z) > -Infinity && footY >= moonTop(pos.x, pos.z) - 0.6) return hit;
      nrm.multiplyScalar(1 / d);
      pos.x = mc.x + nrm.x * min;
      pos.z = mc.z + nrm.z * min;
      pos.y += mc.y + nrm.y * min - cy;
    }
    if (pos === player.pos) {
      // cancel the velocity into whatever pushed
      nrm.copy(pos).sub(was);
      const k = nrm.length();
      if (k > 1e-6) {
        nrm.multiplyScalar(1 / k);
        const vn = player.vel.dot(nrm);
        if (vn < 0) player.vel.addScaledVector(nrm, -vn);
      }
    }
    return true;
  };
  const ray0 = colliders.ray;
  const oc = new THREE.Vector3();
  colliders.ray = (o, d, maxT) => {
    let best = ray0(o, d, maxT);
    oc.copy(o).sub(mc);
    if (H) {
      if (oc.length() > R + best + 2) return best;
      toMoon(pose, o, lp);
      const s = Math.sin(pose.yaw), c = Math.cos(pose.yaw);
      ld.x = d.x * c - d.z * s;
      ld.y = d.y;
      ld.z = d.x * s + d.z * c;
      return H.ray(lp, ld, best);
    }
    const b = oc.dot(d), c = oc.lengthSq() - (R + 0.6) ** 2;
    const disc = b * b - c;
    if (disc > 0) {
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < best) best = t;
    }
    return best;
  };

  // the club inside
  let holo = null;
  if (H) {
    try {
      holo = createHoloMoon({ meta, H, now: clockMs });
    } catch (e) {
      console.error("the Holo Moon could not open", e);
    }
  }
  // flags on its top: yours, planted where you stand, with your name and your first day here (moonflags.js)
  let flags = null;
  try {
    flags = createMoonFlags({ meta, moon: M });
  } catch (e) {
    console.error("the moon's flags could not open", e);
  }

  /** The moon moves on round its orbit, and takes along whoever is on it or in it. */
  const np = { x: 0, y: 0, z: 0, yaw: 0 };
  function orbitOn() {
    if (!orbit) return;
    Object.assign(np, orbit.at(clockMs()));
    if (np.x === pose.x && np.z === pose.z && np.yaw === pose.yaw) return;
    if (player.pos.distanceToSquared(mc) < (R + 60) ** 2) {
      toMoon(pose, player.pos, lp);
      fromMoon(np, lp, player.pos);
      player.state.yaw += np.yaw - pose.yaw;
    }
    Object.assign(pose, np);
    mc.set(pose.x, pose.y, pose.z);
    moon.position.copy(mc);
    moon.rotation.y = pose.yaw;
    halo.position.copy(mc);
    tagAnchor.set(mc.x, mc.y + R + 18, mc.z);
    rideStars();
  }

  // --- the stars of space ------------------------------------------------------------------------------------
  const riding = new Set(orbit ? doc.stars.ride ?? [] : []); // the Moon's Crown rides round with the moon
  const stars = doc.stars.list.map((s, i) => ({ ...s, i, x: s.p[0], y: s.p[1], z: s.p[2], rides: riding.has(s.group), got: false, busy: false, retry: 0, tries: 0 }));
  const N = stars.length;
  const STAR_K = 3.4;
  const parts = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
  const starGroup = new THREE.Group();
  starGroup.name = "skyStars";
  scene.add(starGroup);
  async function starModel() {
    const ent = getManifest().props?.star;
    let geos = null;
    if (ent?.file) {
      const g = await loadGLB(fileUrl(ent.file)).catch(() => null);
      if (g) geos = bakeForInstancing(g.scene);
    }
    if (!geos) {
      // a stand-in: a puffy five-point star
      const sh = new THREE.Shape();
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + Math.PI / 2, rr = k % 2 ? 0.22 : 0.52;
        k ? sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }).translate(0, 0.52, -0.09);
      geos = { satin: g };
    }
    for (const [k, g] of Object.entries(geos)) {
      const glowy = { emissive: "#ffb340", emissiveIntensity: 0.22, name: "SkyStar" };
      const mat = k === "neon" ? neon("#ffffff", 1, { vertexColors: true, name: "skystar" }) : !g.attributes.color ? toy("#ffb340", { rough: 0.3, rim: "#fff4dc", rimStrength: 0.6, ...glowy }) : toy(undefined, { vertexColors: true, rough: k === "gloss" ? 0.16 : 0.45, rim: "#ffb340", rimStrength: 0.55, ...glowy });
      const im = new THREE.InstancedMesh(g, mat, N);
      im.frustumCulled = false;
      im.name = `skyStar-${k}`;
      starGroup.add(im);
      parts.push(im);
    }
    place(0);
  }
  // their glow, and faint lines joining each constellation
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(stars.flatMap((s) => s.p)), 3));
  const onAttr = new THREE.BufferAttribute(new Float32Array(N).fill(1), 1);
  glowGeo.setAttribute("aOn", onAttr);
  glowGeo.setAttribute("aMoon", new THREE.BufferAttribute(new Float32Array(stars.map((s) => (s.group === "moon" ? 1 : 0))), 1));
  const glowU = { uPx: { value: 600 }, uTime: { value: 0 } };
  const glow = new THREE.Points(glowGeo, new THREE.ShaderMaterial({ uniforms: glowU, vertexShader: glowVert, fragmentShader: glowFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glow.name = "Neon_skyStarGlow";
  glow.frustumCulled = false;
  glow.renderOrder = 5;
  scene.add(glow);
  const segs = [];
  const byGroup = {};
  for (const s of stars) (byGroup[s.group] ??= []).push(s);
  for (const g of Object.values(byGroup)) for (let k = 1; k < g.length; k++) segs.push([g[k - 1], g[k]]);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(segs.flatMap(([a, b]) => [...a.p, ...b.p])), 3));
  const gold = new THREE.Color("#ffb340"), acid = new THREE.Color(PAL.acid); // the Moon's Crown in SendRH's acid green
  lineGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(segs.flatMap(([a]) => { const c = a.group === "moon" ? acid : gold; return [c.r, c.g, c.b, c.r, c.g, c.b]; })), 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(0.55, 0.55, 0.55), vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  lines.name = "constellations";
  lines.frustumCulled = false;
  scene.add(lines);

  /** The riding stars to where the moon has taken them. */
  function rideStars() {
    if (!riding.size) return;
    const ms = clockMs(), gp = glowGeo.attributes.position, lpos = lineGeo.attributes.position;
    for (const s of stars) {
      if (!s.rides) continue;
      [s.x, s.y, s.z] = orbit.carry(s.p, ms);
      gp.setXYZ(s.i, s.x, s.y, s.z);
    }
    segs.forEach(([a, b], k) => {
      lpos.setXYZ(k * 2, a.x, a.y, a.z);
      lpos.setXYZ(k * 2 + 1, b.x, b.y, b.z);
    });
    gp.needsUpdate = lpos.needsUpdate = true;
  }

  function place(t) {
    for (const s of stars) {
      const k = s.got ? 0 : STAR_K;
      e.set(0.15 * Math.sin(t * 0.7 + s.i), t * 1.2 + s.i, 0);
      q.setFromEuler(e);
      pv.set(s.x, s.y + Math.sin(t * 1.3 + s.i * 1.7) * 0.6 - STAR_K * 0.55, s.z);
      m4.compose(pv, q, sc.setScalar(Math.max(1e-4, k)));
      for (const im of parts) im.setMatrixAt(s.i, m4);
    }
    for (const im of parts) im.instanceMatrix.needsUpdate = true;
  }
  function sync() {
    const have = new Set(progress?.ST?.stars ?? []);
    for (const s of stars) {
      s.got = have.has(`sky:${s.id}`);
      onAttr.array[s.i] = s.got ? 0 : 1;
    }
    onAttr.needsUpdate = true;
  }
  const offProgress = progress?.onProgress?.(sync);
  sync();
  starModel().catch(() => {});

  async function collect(s) {
    s.busy = true;
    try {
      const r = await progress.takeSkyStar(s.id);
      if (r.notHere) {
        // the world socket hasn't seen you this close yet (it lags a little): try again in a moment
        s.retry = performance.now() + 1200;
        if (++s.tries > 6) (s.tries = 0), (s.retry = performance.now() + 8000);
        return;
      }
      sync();
      if (r.already) return;
      Chip.play("skyStar");
      fx.sparks(s.x, s.y, s.z, "#ffb340", 34);
      fx.sparks(s.x, s.y, s.z, "#ffffff", 12);
      const xp = r.xp ?? doc.stars.xp;
      gainXP(xp);
      const name = doc.stars.groups[s.group] ?? "the sky";
      const left = byGroup[s.group].filter((x) => !x.got).length;
      window.metaFun?.hud?.starBanner?.("A star of space!", left ? `${name}: ${left} more to find · +${xp} XP` : `${name}: all found! · +${xp} XP`, { drawn: true });
      if (!r.saved && !P.meta3d?.skyStarGuest) {
        P.meta3d = { ...(P.meta3d ?? {}), skyStarGuest: 1 };
        save();
        toast("⭐ A guest's stars of space stay in this browser only: they don't carry over, so fly to them again with a Send ID to keep them.", { ms: 6000 });
      }
    } catch {
      s.retry = performance.now() + 5000;
    } finally {
      s.busy = false;
    }
  }

  // --- space: a region of the world of its own (the "space" the world socket hears) --------------------------------------
  let inSpace = false;
  meta.netRegion = () => (inSpace ? "space" : null);
  function spaceShard(send = true) {
    const y = player.pos.y - (meta.mountainAt?.(player.pos.x, player.pos.z) ?? 0); // (over the mountains: your height over them)
    const want = inSpace ? y > doc.space - 25 : y > doc.space;
    if (want === inSpace) return;
    inSpace = want;
    if (!send) return; // (a warp: its own region message says where you are)
    const link = window.metaSocial?.link;
    link?.region?.(serverRegion(meta));
    if (inSpace) Chip.play("region");
  }

  // --- the camera levels out up high, so the sky ahead comes into view ------------------------------------------------
  const camS = meta.cam.state;
  let ownPitch = null, lastAim = -1e9;
  function level(dt, t) {
    if (camS.view === "first") return; // first person keeps the look you set
    if (camS.aimedAt !== lastAim) {
      lastAim = camS.aimedAt;
      if (ownPitch != null && camS.aimedAt > 0) ownPitch = camS.pitch; // they aimed it: that's their pitch now (a warp's face() isn't aiming)
    }
    // (stood on the Crystal Palace's Ascension Deck you aren't flying: no levelling there)
    const deck = meta.layout?.palace?.deck;
    const onDeck = deck && player.state.grounded && Math.abs(player.pos.y - deck.y) < 3 && Math.hypot(player.pos.x - deck.x, player.pos.z - deck.z) < deck.r + 2;
    const high = onDeck ? 0 : smooth(50, 260, player.pos.y);
    if (high > 0.01 && ownPitch == null) ownPitch = camS.pitch;
    if (ownPitch == null) return;
    if (t - camS.aimedAt < 2.5) return;
    const want = ownPitch + (0.06 - ownPitch) * high;
    camS.pitch += (want - camS.pitch) * Math.min(1, dt * 1.2);
    if (high <= 0.01 && Math.abs(camS.pitch - ownPitch) < 0.002) (camS.pitch = ownPitch), (ownPitch = null);
  }

  // --- hints: the first climb, and the moon's distance --------------------------------------------------------------
  let hinted = Boolean(P.meta3d?.spaceHint);
  let tagAt = 0;
  const pp = new THREE.Vector3();

  let clubHinted = Boolean(P.meta3d?.clubHint);
  return {
    moon,
    stars,
    center: mc,
    /** The moon's place and turn now: { x, y, z, yaw } (moonorbit.js). */
    pose,
    orbit,
    hollow: H,
    /**
     * A spot in the Holo Moon in the world now: moon-local [x, y, z, ry] (a saved one), or by default the back of the
     * dance floor, facing the stage. { x, y, z, ry }, or null with no club.
     */
    clubSpot(l = null) {
      if (!H) return null;
      const [x, y, z, ry] = l ?? [H.dance.x, H.floorY, H.dance.z + H.dance.r + 12, Math.PI];
      if (!H.inside(x, y + 0.2, z)) return null;
      const w = fromMoon(pose, { x, y, z });
      return { x: w.x, y: w.y, z: w.z, ry: ry + pose.yaw };
    },
    /** Where you stand in the club, moon-local [x, y, z, ry] (saved, so a reload finds you there however far it went), or null. */
    clubLocal() {
      if (!H) return null;
      const l = toMoon(pose, player.pos);
      if (!H.inside(l.x, l.y + 0.9, l.z)) return null; // (as the club itself tells, but now: no frame may have run since a warp)
      return [l.x, l.y, l.z, player.yaw - pose.yaw].map((v) => Math.round(v * 100) / 100);
    },
    /** World point p is in the club (or its door's tunnel), as the server checks a warp into it (rings.mjs inClub). */
    clubAt(p) {
      if (!H) return false;
      const l = toMoon(pose, p);
      return H.inside(l.x, l.y, l.z);
    },
    /** A warp landed (world.js, social/index.js): in space or out of it at once, so the one region message the server hears is the warp's. */
    warped() {
      spaceShard(false);
    },
    get holo() {
      return holo;
    },
    /** The flags on its top (moonflags.js), or null. */
    get flags() {
      return flags;
    },
    get inSpace() {
      return inSpace;
    },
    /** On the moon's top or in the club inside it (for its gravity): within its walkable cap, near its surface. */
    onMoon() {
      if (holo?.inside) return true;
      const top = moonTop(player.pos.x, player.pos.z);
      return top > -Infinity && player.pos.y - top < 70;
    },
    /** In the Holo Moon (the club, or its tunnel). */
    inClub: () => Boolean(holo?.inside),
    update(dt, t, reduced) {
      orbitOn();
      try {
        holo?.update(dt, t, reduced, pose);
      } catch (e) {
        console.error("the Holo Moon stopped", e);
        holo.dispose();
        holo = null;
      }
      try {
        flags?.update(dt, t, reduced, pose, Boolean(holo?.inside));
      } catch (e) {
        console.error("the moon's flags stopped", e);
        flags.dispose();
        flags = null;
      }
      moonU.uDoorK.value = holo && !reduced ? holo.pulse : 0;
      const st = dn.state;
      // the moon's light and look
      moonU.uSun.value.copy(st.sunDir);
      moonU.uCam.value.copy(camera.position);
      moonU.uNight.value = st.night;
      moonU.uTime.value = t;
      moonU.uHaze.value.copy(st.horizon).lerp(st.zenith, 0.5);
      moonU.uHazeK.value = (1 - st.space) * (0.06 + 0.5 * st.day) * smooth(R * 1.6, R * 7, camera.position.distanceTo(mc)); // the air between: none up close
      halo.quaternion.copy(camera.quaternion);
      haloU.uK.value = (0.1 + 0.45 * st.night) * (1 - 0.6 * st.space) * smooth(R * 1.3, R * 3, camera.position.distanceTo(mc));
      // its gravity: low on its top and in the club, none in the club's Zero-G
      player.gravityScale = holo?.inside && holo.zeroG ? 0 : this.onMoon() ? doc.moon.gravity : 1;
      // the stars: spin, bob, glow; fly into one to take it
      glowU.uTime.value = reduced ? 0 : t;
      glowU.uPx.value = eng.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      if (parts.length) place(reduced ? 0 : t);
      const reach = doc.stars.reach + 1.2;
      pp.set(player.pos.x, player.pos.y + BODY, player.pos.z);
      if (player.pos.y > doc.space - 40 && progress?.takeSkyStar)
        for (const s of stars) {
          if (s.got || s.busy || performance.now() < s.retry) continue;
          if (Math.abs(s.y - pp.y) > reach + 2) continue;
          if ((s.x - pp.x) ** 2 + (s.y - pp.y) ** 2 + (s.z - pp.z) ** 2 < reach * reach) collect(s);
        }
      spaceShard();
      level(dt, t);
      // the moon's tag: how far, while you're up in the air
      if (t - tagAt > 0.25) {
        tagAt = t;
        const d = Math.max(0, player.pos.distanceTo(mc) - R);
        const show = player.pos.y > 30 || player.flying;
        moonLabel.force = show && d > 60;
        const says = show && d > 60 ? `🌙 The Send Moon · ${d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`}` : "";
        if (says) put(moonTag, says);
        hide(moonTag, !says);
      }
      if (H && !clubHinted && player.pos.distanceTo(mc) < R + 400) {
        clubHinted = true;
        P.meta3d = { ...(P.meta3d ?? {}), clubHint: 1 };
        save();
        toast("🪩 The Send Moon is hollow, with a club inside: the Holo Moon. Its one small door is on the dark side, the side facing out to space.", { kind: "gold", ms: 7000 });
      }
      if (!hinted && player.flying && player.pos.y > 48) {
        hinted = true;
        P.meta3d = { ...(P.meta3d ?? {}), spaceHint: 1 };
        save();
        toast("🚀 Keep climbing: the air thins and you climb faster. Space, its stars and the Send Moon are up there.", { kind: "gold", ms: 6000 });
      }
    },
    dispose() {
      offProgress?.();
      colliders.ground = ground0;
      colliders.push = push0;
      colliders.ray = ray0;
      meta.netRegion = null;
      for (const o of [moon, halo, starGroup, glow, lines]) o.removeFromParent();
      moonLabel.remove();
      holo?.dispose();
      flags?.dispose();
    },
  };
}
