// The pickups and bumpers of the fun on the way, in the world (UNIVERSE.md §4,
// §6): the 26 Send Blocks (hit one from below: it bounces, pops out an item with a power
// (cubes.js), and gives shards once a UTC day), the 65 placed shards (touch one: it's yours, once ever; the
// hidden ones sit behind buildings and up high), and the save crystals (two or
// three a region beside the paths: touch one to save the game, and it becomes
// where you wake up after fainting in a battle).
//
// Each kind is instanced (a few draw calls for all of them) from the asset
// factory's props, its parts split by material: the block's lime body and its
// S glyph (which glows while the block is fresh), the crystal's base, neon ring
// and floating gem. Positions come from world-items.json offsets through
// meta.placeToWorld, on the ground found there.
import { seeing } from "../../vr/see.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fileUrl, getManifest, loadGLB } from "../assets.js";
import { PAL, toy } from "../mats.js";
import { TUNE } from "../player.js";
import { roadNear } from "../road-surface.js";

// --- baking a prop's parts into instanceable geometry ---------------------------------------------------
/**
 * Geometry of `root`'s meshes, merged per part: pick(mesh, material) names the part (or null to leave it
 * out). Positions are relative to `root`; each vertex carries its material's colour (a neon one lifted
 * into HDR, as the world's bake does), so a part is one draw call.
 */
function bakeParts(root, pick, { neonGain = 1.35 } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const parts = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    const part = pick(o, m);
    if (!part) return;
    let g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (g.index) g = g.toNonIndexed();
    rel.multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(rel);
    const c = new THREE.Color();
    if (/^Neon_/i.test(m.name ?? "")) c.copy(m.emissive?.getHex() ? m.emissive : m.color).multiplyScalar(Math.max(1, m.emissiveIntensity ?? 1) * neonGain);
    else c.copy(m.color ?? new THREE.Color(1, 1, 1));
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) (col[i * 3] = c.r), (col[i * 3 + 1] = c.g), (col[i * 3 + 2] = c.b);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    (parts.get(part) ?? parts.set(part, []).get(part)).push(g);
  });
  const out = {};
  for (const [k, gs] of parts) out[k] = gs.length === 1 ? gs[0] : mergeGeometries(gs, false);
  return out;
}
async function propScene(id) {
  const e = getManifest().props?.[id];
  if (!e?.file) return null;
  const g = await loadGLB(fileUrl(e.file));
  return g?.scene ?? null;
}

// --- stand-ins for a prop whose GLB isn't there (the world never shows a hole) -------------------------------
const paintGeo = (g, color) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
};

// --- the places items sit at --------------------------------------------------------------------------
/** A world-items.json entry's spot: its offset turned with its place, pushed out of other landmarks, on the ground. */
function spotOf(world, it) {
  const { colliders, places } = world;
  const base = world.placeToWorld(it.place, 0, 0, 0);
  let { x, z } = world.placeToWorld(it.place, it.dx, 0, it.dz);
  const ux = x - base.x, uz = z - base.z, ul = Math.hypot(ux, uz) || 1;
  const clash = (px, pz) => {
    for (const pl of places.values()) if (pl.p.id !== it.place && pl.p.region === it.region && Math.hypot(pl.p.x - px, pl.p.z - pz) < pl.p.fit + 1.5) return true;
    return false;
  };
  for (let k = 0; k < 24 && clash(x, z); k++) (x += (ux / ul) * 1.5), (z += (uz / ul) * 1.5);
  let g = colliders.ground(x, z, 0.7, 0.1);
  // off the island's edge: walk it back toward its place
  for (let k = 0; k < 30 && g === -Infinity; k++) {
    x -= (ux / ul) * 1;
    z -= (uz / ul) * 1;
    g = colliders.ground(x, z, 0.7, 0.1);
  }
  return { x, y: Math.max(0, g === -Infinity ? 0 : g) + it.dy, z, ry: places.get(it.place)?.p.ry ?? 0 };
}

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();

/**
 * Builds the blocks, shards and crystals. Returns their API; the caller runs update(dt, t, reduced) each frame.
 * hooks: { onBlock(block), onShard(shard), onCrystal(crystal) } run when you bop, touch or reach one.
 */
export async function buildThings(world, items, hooks) {
  const root = new THREE.Group();
  root.name = "fun-things";
  world.scene.add(root);
  const [blockScene, shardScene, crystalScene] = await Promise.all([propScene("sendBlock"), propScene("shard"), propScene("saveCrystal")]);

  // --- Send Blocks ------------------------------------------------------------------------------------
  let blockGeo = blockScene ? bakeParts(blockScene, (o, m) => (m.name === "Toy_LimeDark" ? "glyph" : "body")) : null;
  if (!blockGeo?.body) blockGeo = { body: paintGeo(new THREE.BoxGeometry(1.2, 1.2, 1.2).translate(0, 0.6, 0), PAL.lime), glyph: paintGeo(new THREE.BoxGeometry(1.3, 0.8, 0.2).translate(0, 0.6, 0), "#1a3a04") };
  const blocks = items.blocks.map((it, i) => {
    const at = spotOf(world, it);
    const collider = world.colliders.box({ x: at.x, z: at.z, ry: at.ry, hw: 0.6, hd: 0.6, y0: at.y, y1: at.y + 1.2, walk: true, wall: true, tag: `sendBlock:${it.id}` });
    return { i, id: it.id, it, ...at, spent: false, resting: false, bounce: 0, glow: Math.random() * 6, collider };
  });
  const blockMat = toy(undefined, { vertexColors: true, rough: 0.38, rim: PAL.gold, rimStrength: 0.45 });
  const blockBody = new THREE.InstancedMesh(blockGeo.body, blockMat, blocks.length);
  blockBody.name = "fun-blocks";
  blockBody.castShadow = true;
  const glyphMat = new THREE.MeshBasicMaterial({ vertexColors: false, color: 0xffffff });
  glyphMat.name = "Neon_blockGlyph";
  const blockGlyph = new THREE.InstancedMesh(blockGeo.glyph, glyphMat, blocks.length);
  blockGlyph.name = "Neon_fun-blockGlyph";
  for (const b of blocks) {
    blockBody.setColorAt(b.i, col.set(0xffffff));
    blockGlyph.setColorAt(b.i, col.set(PAL.acid).multiplyScalar(2.2));
  }
  root.add(blockBody, blockGlyph);
  const GLYPH_ON = new THREE.Color(PAL.acid).multiplyScalar(1.75), GLYPH_HOT = new THREE.Color("#fff6c0").multiplyScalar(3.2), GLYPH_OFF = new THREE.Color("#22300a"), BODY_OFF = new THREE.Color(0.38, 0.36, 0.46);

  // --- shards -----------------------------------------------------------------------------------------
  const gemNode = shardScene?.getObjectByName("Prop_shard_Group");
  let shardGeo = gemNode ? bakeParts(gemNode, () => "gem").gem : null;
  if (!shardGeo) shardGeo = paintGeo(new THREE.OctahedronGeometry(0.3, 0).scale(0.7, 1.4, 0.7), PAL.diamond);
  const shards = items.shards.map((it, i) => {
    const at = spotOf(world, it);
    return { i, id: it.id, it, hidden: Boolean(it.hidden), hint: it.hint ?? null, region: it.region, x: at.x, y: at.y, z: at.z, found: false, taking: 0, phase: i * 1.7, busy: false, retryAt: 0 };
  });
  const shardMat = toy(undefined, { vertexColors: true, rough: 0.06, rim: PAL.diamond, rimStrength: 0.9, emissive: "#2d7fd0", emissiveIntensity: 0.9, name: "Gem_fun" });
  const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, shards.length);
  shardMesh.name = "fun-shards";
  shardMesh.castShadow = true;
  // a soft halo behind each shard, turned to the camera in the vertex shader (one draw call for all)
  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(PAL.diamond).multiplyScalar(1.6) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float k = length(instanceMatrix[0].xyz);
        c.xy += position.xy * k;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 d = vUv - 0.5;
        float r = length(d);
        float a = smoothstep(0.5, 0.0, r) * 0.55;
        float rays = pow(max(0.0, 1.0 - abs(d.x * d.y) * 60.0), 6.0) * smoothstep(0.5, 0.1, r) * 0.6;
        gl_FragColor = vec4(uColor * (a + rays), a + rays);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  haloMat.name = "Neon_shardHalo";
  const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 1.5), haloMat, shards.length);
  halo.name = "Neon_fun-shardHalo";
  halo.frustumCulled = false;
  root.add(shardMesh, halo);

  // --- save crystals: two or three a region, beside the paths -------------------------------------------------
  const spots = crystalSpots(world, [...blocks, ...shards]);
  let cGeo = crystalScene ? bakeParts(crystalScene, (o, m) => (o.name === "Prop_saveCrystal_Group_Mesh" ? null : /^Neon_/i.test(m.name) ? "ring" : "base")) : null;
  const gemNode2 = crystalScene?.getObjectByName("Prop_saveCrystal_Group");
  const cGem = gemNode2 ? bakeParts(gemNode2, () => "gem").gem : paintGeo(new THREE.OctahedronGeometry(0.5, 0).scale(0.7, 1.5, 0.7), PAL.diamond);
  if (!cGeo?.base) cGeo = { base: paintGeo(new THREE.CylinderGeometry(0.7, 0.85, 1.1, 16).translate(0, 0.55, 0), PAL.ink), ring: paintGeo(new THREE.TorusGeometry(0.8, 0.06, 6, 32).rotateX(Math.PI / 2).translate(0, 1.12, 0), "#c6f000") };
  const crystals = spots.map((sp, i) => ({ i, id: `crystal.${sp.region}.${i}`, ...sp, flash: 0, cool: 0, near: false }));
  const cBase = new THREE.InstancedMesh(cGeo.base, toy(undefined, { vertexColors: true, rough: 0.4, rim: PAL.acid, rimStrength: 0.5 }), Math.max(1, crystals.length));
  cBase.name = "fun-crystalBase";
  cBase.castShadow = true;
  const cRing = cGeo.ring ? new THREE.InstancedMesh(cGeo.ring, new THREE.MeshBasicMaterial({ vertexColors: true }), Math.max(1, crystals.length)) : null;
  if (cRing) (cRing.name = "Neon_fun-crystalRing"), (cRing.material.name = "Neon_crystalRing");
  const gemMat = toy(undefined, { vertexColors: true, rough: 0.05, rim: PAL.acid, rimStrength: 1, emissive: "#3b9cff", emissiveIntensity: 1.1, transparent: true, opacity: 0.92, name: "Gem_save" });
  const cGemMesh = new THREE.InstancedMesh(cGem, gemMat, Math.max(1, crystals.length));
  cGemMesh.name = "fun-crystalGem";
  for (const c of crystals) {
    e.set(0, c.ry, 0);
    q.setFromEuler(e);
    m4.compose(p.set(c.x, c.y, c.z), q, s.set(1, 1, 1));
    cBase.setMatrixAt(c.i, m4);
    cRing?.setMatrixAt(c.i, m4);
    cRing?.setColorAt(c.i, col.set(0xffffff));
    world.colliders.circle({ x: c.x, z: c.z, r: 0.82, y0: c.y, y1: c.y + 1.2, tag: `saveCrystal:${c.id}` });
  }
  cBase.count = cGemMesh.count = crystals.length;
  if (cRing) cRing.count = crystals.length;
  cBase.instanceMatrix.needsUpdate = true;
  if (cRing) (cRing.instanceMatrix.needsUpdate = true), cRing.instanceColor && (cRing.instanceColor.needsUpdate = true);
  cBase.computeBoundingSphere();
  cRing?.computeBoundingSphere();
  root.add(cBase, cGemMesh);
  if (cRing) root.add(cRing);
  for (const c of crystals)
    world.interact.add({ id: `save:${c.id}`, at: { x: c.x, y: c.y, z: c.z }, radius: 2.4, verb: "Save at", label: "the save crystal", priority: 0.2, onInteract: () => hooks.onCrystal?.(c, true) });

  // --- the head bump ---------------------------------------------------------------------------------------
  const byTag = new Map(blocks.map((b) => [`sendBlock:${b.id}`, b]));
  const bop = (b) => ((b.bounce = 0.32), hooks.onBlock?.(b));
  const offBump = world.bus.on("headBump", ({ tag }) => byTag.has(tag) && bop(byTag.get(tag)));
  // …and a kind edge: a jump whose shoulder catches a block's side counts too (EDGE past the cube each way)
  const EDGE = 0.36;
  let head = Infinity;
  function edgeBop() {
    const P = world.player, was = head;
    head = P.pos.y + TUNE.height;
    if (P.grounded || P.flying || P.vel.y <= 0) return;
    for (const b of blocks) {
      const dx = P.pos.x - b.x, dz = P.pos.z - b.z;
      if (was > b.y || head <= b.y || Math.abs(dx) > 1.5 || Math.abs(dz) > 1.5) continue;
      const c = Math.cos(b.ry), n = Math.sin(b.ry);
      if (Math.abs(dx * c - dz * n) > 0.6 + EDGE || Math.abs(dx * n + dz * c) > 0.6 + EDGE) continue;
      P.vel.y = -1;
      bop(b);
    }
  }

  // --- each frame -------------------------------------------------------------------------------------------
  function update(dt, t, reduced, quiet = false) {
    const pp = world.player.pos;
    edgeBop();
    // blocks: a bounce when bopped, a breathing glow while fresh
    for (const b of blocks) {
      const k = b.bounce > 0 ? Math.sin((1 - b.bounce / 0.32) * Math.PI) : 0;
      if (b.bounce > 0) b.bounce = Math.max(0, b.bounce - dt);
      e.set(0, b.ry, 0);
      q.setFromEuler(e);
      m4.compose(p.set(b.x, b.y + k * 0.42, b.z), q, s.set(1 + k * 0.08, 1 - k * 0.1, 1 + k * 0.08));
      blockBody.setMatrixAt(b.i, m4);
      blockGlyph.setMatrixAt(b.i, m4);
      if (b.resting) {
        blockBody.setColorAt(b.i, BODY_OFF);
        blockGlyph.setColorAt(b.i, k > 0 ? col.copy(GLYPH_OFF).lerp(GLYPH_HOT, k * 0.25) : GLYPH_OFF);
      } else {
        blockBody.setColorAt(b.i, col.set(0xffffff));
        const w = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3 + b.glow);
        blockGlyph.setColorAt(b.i, col.copy(GLYPH_ON).multiplyScalar(0.75 + 0.35 * w).lerp(GLYPH_HOT, k));
      }
    }
    blockBody.instanceMatrix.needsUpdate = blockGlyph.instanceMatrix.needsUpdate = true;
    blockBody.instanceColor.needsUpdate = blockGlyph.instanceColor.needsUpdate = true;

    // shards: spin and bob; one you touch zips up and away
    const feet = pp.y;
    for (const sh of shards) {
      let sc = 1.25, y = sh.y + (reduced ? 0 : Math.sin(t * 2.2 + sh.phase) * 0.14);
      if (sh.found && sh.taking <= 0) sc = 0;
      else if (sh.taking > 0) {
        sh.taking = Math.max(0, sh.taking - dt);
        const k = 1 - sh.taking / 0.4;
        sc = 1.25 * (1 + k * 0.6) * (1 - k);
        y += k * 1.6;
      } else if (!quiet && !sh.busy && performance.now() > sh.retryAt) {
        const dx = pp.x - sh.x, dz = pp.z - sh.z;
        if (dx * dx + dz * dz < 0.95 * 0.95 && sh.y > feet - 0.3 && sh.y < feet + 2.05) hooks.onShard?.(sh);
      }
      e.set(reduced ? 0 : Math.sin(t * 1.3 + sh.phase) * 0.15, reduced ? sh.phase : t * 1.9 + sh.phase, 0);
      q.setFromEuler(e);
      m4.compose(p.set(sh.x, y, sh.z), q, s.set(sc, sc, sc));
      shardMesh.setMatrixAt(sh.i, m4);
      m4.compose(p, q.identity(), s.setScalar(sc * (sh.hidden ? 0.9 : 1) * (reduced ? 1 : 0.9 + 0.1 * Math.sin(t * 5 + sh.phase))));
      halo.setMatrixAt(sh.i, m4);
    }
    shardMesh.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = true;

    // crystals: the gem floats and turns; a save makes it spin and the ring flash
    for (const c of crystals) {
      c.flash = Math.max(0, c.flash - dt);
      c.cool = Math.max(0, c.cool - dt);
      const spin = c.flash > 0 ? (1 - c.flash / 1.2) * 14 : 0;
      e.set(0, (reduced ? 0 : t * 0.9) + c.i + spin, 0);
      q.setFromEuler(e);
      const bob = reduced ? 0 : Math.sin(t * 1.6 + c.i) * 0.12;
      const sc = 1 + (c.flash > 0 ? Math.sin((c.flash / 1.2) * Math.PI) * 0.35 : 0);
      m4.compose(p.set(c.x, c.y + 2.15 + bob, c.z), q, s.set(sc, sc, sc));
      cGemMesh.setMatrixAt(c.i, m4);
      if (cRing?.instanceColor) cRing.setColorAt(c.i, c.flash > 0 ? col.set(0xffffff).multiplyScalar(1 + 2.5 * (c.flash / 1.2)) : col.set(0xffffff));
      // touching it saves (once, until you step away)
      const d = Math.hypot(pp.x - c.x, pp.z - c.z);
      const touching = d < 1.55 && Math.abs(pp.y - c.y) < 1.5;
      if (touching && !c.near && c.cool <= 0 && !quiet) hooks.onCrystal?.(c, false);
      if (d > 3.2) c.near = false;
      else if (touching) c.near = true;
    }
    cGemMesh.instanceMatrix.needsUpdate = true;
    if (cRing?.instanceColor) cRing.instanceColor.needsUpdate = true;
  }

  // every instance in its place before the first frame draws (the bounds the culling uses come from them)
  update(0, 0, true, true);
  for (const im of [blockBody, blockGlyph, shardMesh, cBase, cRing, cGemMesh]) im?.computeBoundingSphere();
  cGemMesh.frustumCulled = false;

  return {
    root,
    blocks,
    shards,
    crystals,
    meshes: [blockBody, blockGlyph, shardMesh, halo, cBase, cRing, cGemMesh].filter(Boolean),
    update,
    /** After progress changes: which blocks are spent today, which shards are found. */
    sync(st) {
      for (const b of blocks) b.spent = st.blocks.has(b.id);
      for (const sh of shards) if (!sh.taking) sh.found = st.found.has(sh.id);
    },
    take(sh) {
      sh.found = true;
      sh.taking = 0.4;
    },
    saved(c) {
      c.flash = 1.2;
      c.cool = 2;
    },
    dispose() {
      offBump();
      for (const b of blocks) world.colliders.remove(b.collider);
      world.scene.remove(root);
    },
  };
}

/**
 * Where the save crystals stand: beside the paths (a step off the road, inside the island, clear of
 * landmarks, doors, rings and the other pickups), two or three per region, spread apart.
 */
function crystalSpots(world, taken) {
  const { layout, places } = world;
  const out = [];
  const toRoad = roadNear(Object.values(layout.roads).flat());
  const clear = (r, x, z) => {
    if (layout.islandAt(x, z) !== r || layout.field(r, x, z) > -3) return false;
    if (toRoad(x, z) < 4) return false; // (beside its road, and never on another one)
    for (const pl of places.values()) {
      if (Math.hypot(pl.p.x - x, pl.p.z - z) < pl.p.fit + 3.5) return false;
      if (Math.hypot(pl.p.front.x - x, pl.p.front.z - z) < 4.5) return false;
    }
    const lp = layout.launchpad;
    if (Math.hypot(lp.x - x, lp.z - z) < lp.r + 6) return false;
    for (const a of Object.values(layout.arrivals)) if (Math.hypot(a.x - x, a.z - z) < 5 || (a.ring && Math.hypot(a.ring.x - x, a.ring.z - z) < 5)) return false;
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if (Math.hypot(ex - x, ez - z) < 8) return false;
    for (const t of taken) if (Math.hypot(t.x - x, t.z - z) < 3) return false;
    if (world.colliders.ground(x, z, 0.6, 0.1) !== 0) return false;
    return true;
  };
  for (const r of layout.regionIds) {
    const segs = [...(layout.roads[r] ?? [])].map(([ax, az, bx, bz]) => ({ ax, az, bx, bz, len: Math.hypot(bx - ax, bz - az) })).sort((a, b) => b.len - a.len);
    const cands = [];
    for (const sg of segs) {
      const ux = (sg.bx - sg.ax) / sg.len, uz = (sg.bz - sg.az) / sg.len;
      for (const t of [0.5, 0.35, 0.65])
        for (const side of [1, -1]) {
          const x = sg.ax + (sg.bx - sg.ax) * t - uz * side * 4.6, z = sg.az + (sg.bz - sg.az) * t + ux * side * 4.6;
          if (clear(r, x, z)) {
            cands.push({ region: r, x, z, ry: Math.atan2(uz * side, -ux * side) });
            break;
          }
        }
    }
    const want = r === "town" ? 3 : layout.places && [...places.values()].filter((pl) => pl.p.region === r).length > 10 ? 3 : 2;
    const mine = [];
    for (const c of cands) {
      if (mine.length >= want) break;
      if (mine.every((m) => Math.hypot(m.x - c.x, m.z - c.z) > 38)) mine.push(c);
    }
    // a region without paths: beside its warp ring
    if (!mine.length && layout.arrivals[r]) {
      const a = layout.arrivals[r];
      for (const [ox, oz] of [[5, 3], [-5, 3], [5, -3], [-5, -3]])
        if (clear(r, a.x + ox, a.z + oz)) {
          mine.push({ region: r, x: a.x + ox, z: a.z + oz, ry: 0 });
          break;
        }
    }
    for (const m of mine) out.push({ ...m, y: 0 });
  }
  return out;
}

/** A 3D point → client pixels (for things that fly to the HUD). */
export function toScreen(world, x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(seeing(world.camera));
  const r = world.engine.canvas.getBoundingClientRect();
  return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
}
