// Finding and loading the 3D assets. models/meta/manifest.json is the only
// map of what exists (UNIVERSE.md §3); until the merge script has written it,
// the two builders' parts (manifest.chars.json, manifest.world.json) are read
// and joined the same way. GLBs load once each, on demand (the world asks for
// a landmark when you come near it), and every user gets its own clone.
//
// Materials named `Neon_*` are lifted into HDR so the bloom catches them; the
// others get the toy rim in the colour the caller asks for.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { liftNeon, rimify } from "./mats.js";

const BASE = "/models/meta/";
const loader = new GLTFLoader();
const glbs = new Map();
let manifest = null, manifestP = null;
const VERSIONS = {}; // file → its version (the manifests' `versions`)

async function json(url) {
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** The asset manifest ({} when nothing is built yet): one fetch however many ask at once. */
export function loadManifest(force = false) {
  if (manifest && !force) return Promise.resolve(manifest);
  if (manifestP && !force) return manifestP;
  return (manifestP = (async () => {
    let m = await json(`${BASE}manifest.json`);
    if (!m) {
      const [chars, world] = await Promise.all([json(`${BASE}manifest.chars.json`), json(`${BASE}manifest.world.json`)]);
      m = { version: 1, ...(chars ?? {}), ...(world ?? {}) };
    }
    manifest = m ?? {};
    Object.assign(VERSIONS, manifest.versions ?? {});
    manifestP = null;
    return manifest;
  })());
}
export const getManifest = () => manifest ?? {};

let classic = null;
/** The Playground's buildings, as they were before the exteriors pass (manifest.classic.json's landmarks), or null. */
export async function loadClassicLandmarks() {
  if (!classic) {
    const m = await json(`${BASE}manifest.classic.json`);
    Object.assign(VERSIONS, m?.versions ?? {});
    classic = m?.landmarks ?? null;
  }
  return classic;
}

/** The glTF at `url` (cached; null if it fails to load). */
export function loadGLB(url) {
  if (!glbs.has(url))
    glbs.set(
      url,
      loader.loadAsync(url).then(
        (g) => {
          g.scene.traverse((o) => {
            if (!o.isMesh) return;
            for (const m of [o.material].flat()) liftNeon(m);
          });
          return g;
        },
        (e) => {
          console.warn(`meta: ${url} did not load`, e?.message ?? e);
          return null;
        },
      ),
    );
  return glbs.get(url);
}

/** A manifest entry's file as a URL. */
/** A model's address: next to the manifest, with its version where the manifest gives one (a model that changes is a
 * new address, so a browser holding the old one a day fetches the new one at once: assets-src/model-versions.mjs). */
export const fileUrl = (file) => (file.startsWith("/") ? file : BASE + file + (VERSIONS[file] ? `?v=${VERSIONS[file]}` : ""));

/** A part smaller than this share of its model's size casts no shadow (an eye, a button: its shadow falls inside the
 * body's, and each caster is one more draw in the shadow pass). */
export const SHADOW_PART = 0.12;
const partBox = new THREE.Box3(), partSphere = new THREE.Sphere(), partPos = new THREE.Vector3(), partQuat = new THREE.Quaternion(), partScale = new THREE.Vector3();
/** How big a mesh is (its bounding sphere's radius, in its root's frame). */
function partRadius(o) {
  const g = o.geometry;
  if (!g) return 0;
  if (!g.boundingSphere) g.computeBoundingSphere();
  o.matrixWorld.decompose(partPos, partQuat, partScale);
  return g.boundingSphere.radius * Math.max(partScale.x, partScale.y, partScale.z);
}

/**
 * A fresh copy of a loaded glTF's scene. ownMaterials: clone the materials too (tints per copy).
 * rim: the toy rim colour for its non-neon materials.
 */
export function instantiate(gltf, { ownMaterials = false, rim = null, shadows = true } = {}) {
  const root = cloneSkinned(gltf.scene);
  let minR = 0;
  if (shadows) {
    root.updateMatrixWorld(true);
    minR = partBox.setFromObject(root).getBoundingSphere(partSphere).radius * SHADOW_PART;
  }
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = shadows && (o.isSkinnedMesh || partRadius(o) >= minR);
    o.receiveShadow = shadows;
    if (ownMaterials) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
    if (rim) for (const m of [o.material].flat()) if (!/^Neon_/i.test(m.name ?? "")) rimify(m, rim, 0.28);
  });
  return root;
}

/** Bounding box of an object, leaving out parts whose names match `skip` (e.g. a flame). */
export function boundsOf(obj, skip = null) {
  const box = new THREE.Box3();
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (!o.isMesh || (skip && skip.test(o.name))) return;
    for (let p = o; p; p = p.parent) if (skip && skip.test(p.name)) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  return box;
}
