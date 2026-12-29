// Glitchling grass (UNIVERSE.md §4, §6): patches of tall neon grass in every
// region a Glitchling lives in, a few steps off the paths, growing round the
// landmarks and roads (a patch takes the shape of the room it has). The tufts are the
// asset factory's tallGrass, instanced per patch (its blades and its lime neon
// tips: two draw calls a patch, hidden past 80 m). They move like the meadow's grass
// (grass.js, wind.js): the calm breeze sways them, the gusts that sweep the islands lay
// them over as they pass, and the push field parts them round anyone wading through
// (you, other players, NPCs, creatures, a landing, a rocket's downdraft), then they
// spring back; each tuft bends on an arc from its root, its length kept. While you walk
// in a patch there's a small chance each second that something stirs: the caller asks
// the server for a signed encounter and starts the battle (never while flying over it).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fileUrl, getManifest, loadGLB } from "../assets.js";
import { PLANT_GLSL } from "../grass.js";
import { hash01, rng } from "../layout.js";
import { PAL, withRim } from "../mats.js";
import { roadNear } from "../road-surface.js";
import { islandOf } from "../worlds.js";
import { breath } from "../../engine/breath.js";

export const ENCOUNTER_CHANCE = 0.16; // per second of walking in the grass
const R_MIN = 4.6, R_MAX = 6.2;

// this file's own copy on purpose: a shared one loads slower (js/helpers.js says why)
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};

// --- the grass's material: the toy finish (or neon), bent by the wind and the push field ---------------------------------
/**
 * How far a tuft's tip bends for a given push (the meadow's sum of breeze, gusts and feet: grass.js): radians per unit
 * of push, and at most. A tall tuft bends on one arc from its root (its length kept), its tip TUFT.max at the most.
 * The feet's push counts `push` times (the meadow's 1.25 is for ankle-high blades: tall grass parts round your body).
 */
export const TUFT = { bend: 1.05, max: 1.25, height: 1.3, push: 2.6, shiver: 0.1 };
const grassTime = { value: 0 };
const grassYou = { value: new THREE.Vector3(1e6, 0, 1e6) };
/**
 * The tufts' vertex shader. With the plants' shared uniforms (flora.js: the wind and the push field), the meadow's model;
 * without them (no plants on this screen), a sway of its own and a parting round you alone.
 */
function grassy(mat, key, shared) {
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    base?.call(mat, shader, r);
    if (shared) {
      Object.assign(shader.uniforms, shared);
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${PLANT_GLSL}`).replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        vec2 troot = instanceMatrix[3].xz;
        float tH = ${TUFT.height.toFixed(3)} * length(instanceMatrix[1].xyz);
        float th = clamp(mvPosition.y - instanceMatrix[3].y, 0.0, tH * 1.2);
        vec2 tb = windAt(troot) + pushAt(troot) * ${TUFT.push.toFixed(3)};
        // in a gust each tuft shivers on its own
        tb += vec2(-uBreeze.y, uBreeze.x) * min(uBreeze.w, 1.0) * ${TUFT.shiver.toFixed(3)} * sin(uWT * 9.0 + troot.x * 1.3 + troot.y * 0.7 + position.x * 5.0);
        float tm = length(tb);
        float tk = min(tm * ${TUFT.bend.toFixed(3)}, ${TUFT.max.toFixed(3)}) / tH;
        vec2 tdir = tm > 1e-4 ? tb / tm : vec2(1.0, 0.0);
        float ta = tk * th;
        mvPosition.xz += tdir * (tk > 1e-4 ? (1.0 - cos(ta)) / tk : 0.0);
        mvPosition.y = instanceMatrix[3].y + (tk > 1e-4 ? sin(ta) / tk : th);
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    } else {
      shader.uniforms.uSway = grassTime;
      shader.uniforms.uYou = grassYou;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float uSway;\nuniform vec3 uYou;").replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        float hgt = clamp(position.y, 0.0, 1.4);
        vec2 root = instanceMatrix[3].xz;
        mvPosition.x += sin(uSway * 1.7 + root.x * 0.41 + root.y * 0.23) * 0.13 * hgt;
        mvPosition.z += cos(uSway * 1.3 + root.y * 0.37) * 0.09 * hgt;
        vec2 away = root - uYou.xz;
        float near = smoothstep(1.7, 0.25, length(away)) * step(abs(uYou.y - instanceMatrix[3].y), 1.6);
        mvPosition.xz += normalize(away + vec2(1e-4)) * near * hgt * 0.5;
        mvPosition.y -= near * hgt * 0.28;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    }
  };
  mat.customProgramCacheKey = () => `${key}${shared ? "w" : ""}`;
  return mat;
}

/** Tuft geometry: { blade, tips } from the factory's tallGrass (or a simple three-blade stand-in). */
async function tuftParts() {
  const e = getManifest().props?.tallGrass;
  const g = e?.file ? await loadGLB(fileUrl(e.file)) : null;
  const blade = [], tips = [];
  if (g) {
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      let geo = o.geometry.clone();
      for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
      geo.applyMatrix4(o.matrixWorld);
      const isNeon = /^Neon_/i.test(m.name ?? "");
      const c = isNeon ? new THREE.Color(m.emissive?.getHex() ? m.emissive : m.color).multiplyScalar(Math.max(1, m.emissiveIntensity ?? 1) * 0.62) : m.color.clone();
      const n = geo.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
      geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
      (isNeon ? tips : blade).push(geo);
    });
  }
  if (!blade.length) {
    for (let i = 0; i < 3; i++) {
      const b = new THREE.ConeGeometry(0.08, 1.2, 3, 1).translate(0, 0.6, 0).rotateZ((i - 1) * 0.3).rotateY((i * Math.PI * 2) / 3);
      const n = b.attributes.position.count, a = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) (a[k * 3] = 0.1), (a[k * 3 + 1] = 0.45), (a[k * 3 + 2] = 0.06);
      b.setAttribute("color", new THREE.BufferAttribute(a, 3));
      b.deleteAttribute("uv");
      blade.push(b);
    }
  }
  // indexed when every part is (the factory's are: 56 vertices a tuft through the vertex shader, not 240)
  const join = (list) => mergeGeometries(list.some((g) => !g.index) ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list, false);
  return { blade: join(blade), tips: tips.length ? join(tips) : null };
}

/**
 * Plants the patches in every region a Glitchling lives in. avoid: [{ x, z, r }] spots to keep clear
 * (pickups, crystals). onStir(patch) runs when an encounter rolls.
 */
export async function buildGrass(world, items, { avoid = [], onStir } = {}) {
  const { layout, places } = world;
  const homes = new Set(items.speciesList.flatMap((g) => g.regions)); // (islands; a Crystal Palace district grows its island's: worlds.js islandOf)
  const regions = layout.kind === "spiral" ? Object.keys(layout.islands).filter((r) => homes.has(islandOf(r))) : [...homes].filter((r) => layout.islands[r]);
  const parts = await tuftParts();
  // the meadow's wind and push field, when the plants are here (flora.js); the tufts' own sway when not
  const shared = world.flora?.shared ?? null;
  const bladeMat = grassy(withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), PAL.acid, 0.28, 2.5), "funGrass2", shared);
  bladeMat.name = "GrassBlade";
  const tipMat = grassy(new THREE.MeshBasicMaterial({ vertexColors: true }), "funGrassTip2", shared);
  tipMat.name = "Neon_grassTip";
  const root = new THREE.Group();
  root.name = "fun-grass";
  world.scene.add(root);

  const roadAt = roadNear(Object.values(layout.roads).flat()); // (every district's)
  // where a tuft may stand: on the island, off the paths and doorsteps, clear of landmarks, rings and pickups
  const arrivals = Object.values(layout.arrivals);
  // (the spots to keep clear of, by 8 m cells: each in every cell its circle reaches)
  const CELL = 8, spots = new Map(), cellOf = (i, j) => (i + 32768) * 65536 + j + 32768;
  for (const a of avoid)
    for (let i = Math.floor((a.x - a.r - 1e-6) / CELL); i <= Math.floor((a.x + a.r + 1e-6) / CELL); i++)
      for (let j = Math.floor((a.z - a.r - 1e-6) / CELL); j <= Math.floor((a.z + a.r + 1e-6) / CELL); j++) {
        const k = cellOf(i, j), c = spots.get(k);
        c ? c.push(a) : spots.set(k, [a]);
      }
  const free = (r, x, z) => {
    if (layout.islandAt(x, z) !== r || layout.field(r, x, z) + (layout.beach?.in ?? 0) > -1.2) return false; // (off the beach: layout.beach)
    for (const pl of mine(r)) if (Math.hypot(pl.p.x - x, pl.p.z - z) < pl.p.fit + 1.6 || Math.hypot(pl.p.front.x - x, pl.p.front.z - z) < 3.4) return false;
    if (roadAt(x, z) < 3.0) return false;
    const lp = layout.launchpad;
    if (Math.hypot(lp.x - x, lp.z - z) < lp.r + 3.5) return false;
    for (const a of arrivals) if (Math.hypot(a.x - x, a.z - z) < 4 || (a.ring && Math.hypot(a.ring.x - x, a.ring.z - z) < 4)) return false;
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if (Math.hypot(ex - x, ez - z) < 6.5) return false;
    const close = spots.get(cellOf(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (close) for (const a of close) if (Math.hypot(a.x - x, a.z - z) < a.r) return false;
    return true;
  };
  const byRegion = new Map();
  const mine = (r) => byRegion.get(r) ?? byRegion.set(r, [...places.values()].filter((pl) => pl.p.region === r)).get(r);
  const roadGap = (r, x, z) => {
    let gap = 99;
    for (const g of layout.roads[r] ?? []) gap = Math.min(gap, segDist(x, z, g[0], g[1], g[2], g[3]));
    return gap;
  };

  const patches = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const r of regions) {
    const rnd = rng(Math.floor(hash01(`grass:${r}`, 7) * 1e9));
    const isl = layout.islands[r];
    const want = islandOf(r) === "town" ? 2 : 3;
    // candidate hearts: how much of a disc round each is free for grass, and how near a path (you pass them)
    const cands = [];
    for (let k = 0; k < 1400 && cands.length < 160; k++) {
      if (k % 8 === 7) await breath(); // (in short steps, a picture in between: engine/breath.js)
      const x = isl.x0 + rnd() * isl.w * isl.res, z = isl.z0 + rnd() * isl.h * isl.res;
      if (!free(r, x, z)) continue;
      const rad = R_MIN + rnd() * (R_MAX - R_MIN);
      let ok = 0;
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2 * 3.7, d = Math.sqrt((i + 0.5) / 36) * rad;
        if (free(r, x + Math.cos(a) * d, z + Math.sin(a) * d)) ok++;
      }
      if (ok < 17) continue;
      cands.push({ x, z, rad, score: ok / 36 - Math.abs(roadGap(r, x, z) - 6) * 0.03 });
    }
    cands.sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const c of cands) {
      if (chosen.length >= want) break;
      if (chosen.every((m) => Math.hypot(m.x - c.x, m.z - c.z) > m.rad + c.rad + 10)) chosen.push(c);
    }
    for (const c of chosen) {
      // tufts: a jittered disc, denser at the heart, only where grass may grow
      const pts = [];
      await breath();
      for (let k = 0; k < 900 && pts.length < 130; k++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * c.rad;
        const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        if (pts.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < 0.3) || !free(r, x, z)) continue;
        pts.push([x, z, 1 - d / c.rad]);
      }
      if (pts.length < 20) continue;
      const grp = new THREE.Group();
      grp.name = `grass-patch-${r}`;
      const blade = new THREE.InstancedMesh(parts.blade, bladeMat, pts.length);
      blade.name = `fun-grass-${r}`;
      const tips = parts.tips ? new THREE.InstancedMesh(parts.tips, tipMat, pts.length) : null;
      if (tips) tips.name = `Neon_fun-grassTip-${r}`;
      pts.forEach(([x, z, heart], i) => {
        e.set((rnd() - 0.5) * 0.18, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.18);
        q.setFromEuler(e);
        const sc = 0.95 + heart * 0.45 + rnd() * 0.3;
        m4.compose(p.set(x, 0, z), q, s.set(sc, sc * (0.9 + rnd() * 0.3), sc));
        blade.setMatrixAt(i, m4);
        tips?.setMatrixAt(i, m4);
      });
      blade.instanceMatrix.needsUpdate = true;
      blade.computeBoundingSphere();
      grp.add(blade);
      if (tips) {
        tips.instanceMatrix.needsUpdate = true;
        tips.computeBoundingSphere();
        grp.add(tips);
      }
      root.add(grp);
      patches.push({ id: `${r}.${patches.length}`, region: r, x: c.x, z: c.z, rad: c.rad, grp, tufts: pts.length, pts });
    }
  }

  // the push field's feet count here too (Send Town and Forge Peak have no meadow of their own): anyone in a patch
  const offFeet = world.flora?.grassAlso?.((x, z) => {
    for (const pa of patches) if ((x - pa.x) ** 2 + (z - pa.z) ** 2 < (pa.rad + 1.2) ** 2) return true;
    return false;
  });

  /** The patch you stand in: inside its disc and within a step of one of its tufts. */
  const inPatch = (x, z) => {
    for (const pa of patches) {
      if (Math.hypot(x - pa.x, z - pa.z) > pa.rad + 0.6) continue;
      for (const [tx, tz] of pa.pts) if ((tx - x) ** 2 + (tz - z) ** 2 < 1.1) return pa;
    }
    return null;
  };

  // --- each frame: sway, the parting round you, a roll per second of walking in a patch ---------------------
  const st = { acc: 0, cool: 3, inside: null, paused: false, own: !shared };
  let ownMats = null; // the tufts' own sway (useWind(false): tests, and a fallback)
  function update(dt, t, reduced) {
    const pp = world.player.pos;
    if (st.own) {
      grassTime.value = reduced ? 0 : t;
      grassYou.value.copy(pp);
    }
    const cam = world.camera.position;
    for (const pa of patches) pa.grp.visible = Math.hypot(pa.x - cam.x, pa.z - cam.z) - pa.rad < 85;
    st.cool = Math.max(0, st.cool - dt);
    // only on foot in the grass itself: never flying or floating over it, never perched above it
    const g = world.player.grounded && !world.player.flying && !world.player.state?.roof && pp.y < 0.7;
    const here = g ? inPatch(pp.x, pp.z) : null;
    if (here !== st.inside) {
      st.inside = here;
      st.acc = 0;
      if (here && !reduced) world.fx.dust(pp.x, pp.y, pp.z, 6, "#5cc044");
    }
    if (!here || st.paused) return;
    const speed = world.player.state.speed;
    if (speed > 1.2 && !reduced && Math.random() < dt * 3) world.fx.dust(pp.x, pp.y + 0.2, pp.z, 2, "#7fe05c");
    if (speed < 1.2 || st.cool > 0) return;
    st.acc += dt;
    if (st.acc < 1) return;
    st.acc -= 1;
    if (Math.random() < ENCOUNTER_CHANCE) onStir?.(here);
  }

  return {
    root,
    patches,
    update,
    /** No rolls for `sec` seconds (after a battle, a refusal). */
    rest(sec) {
      st.cool = Math.max(st.cool, sec);
    },
    set paused(on) {
      st.paused = on;
    },
    get inside() {
      return st.inside;
    },
    /**
     * Wind on (the plants' wind and push field) or off (the tufts' own sway and a parting round you alone): for
     * measuring what the wind costs, and a way back if it ever must. Returns whether the wind is on.
     */
    useWind(on) {
      if (!shared) return false;
      if (!on && !ownMats) {
        ownMats = { blade: grassy(withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), PAL.acid, 0.28, 2.5), "funGrass2", null), tip: grassy(new THREE.MeshBasicMaterial({ vertexColors: true }), "funGrassTip2", null) };
        ownMats.blade.name = "GrassBlade";
        ownMats.tip.name = "Neon_grassTip";
      }
      st.own = !on;
      for (const pa of patches) {
        const [b, tp] = pa.grp.children;
        b.material = on ? bladeMat : ownMats.blade;
        if (tp) tp.material = on ? tipMat : ownMats.tip;
      }
      return on;
    },
    /** The tufts drawn now and their triangles (tests and the frame budget). */
    stats() {
      let tufts = 0, tris = 0, patchesOn = 0;
      for (const pa of patches) {
        if (!pa.grp.visible) continue;
        patchesOn++;
        for (const m of pa.grp.children) {
          tufts += m === pa.grp.children[0] ? m.count : 0;
          tris += m.count * ((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3);
        }
      }
      return { patches: patches.length, patchesOn, tufts, triangles: Math.round(tris), wind: !st.own };
    },
    dispose() {
      offFeet?.();
      world.scene.remove(root);
    },
  };
}
