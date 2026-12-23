// Vehicle wraps: the wardrobe's 🛞 Vehicle wrap slot (9, the backdrop's before: every backdrop is a wrap now). A wrap is
// a wardrobe piece (an ERC-1155 wearable like the rest) that is never drawn on the Sendling: whenever its Sendling rides a vehicle (a bike, a motorbike, an ATV, a jet
// ski, a snowmobile, a Sky Circuit car), that vehicle's paint wears the wrap's skin instead. Everyone sees it: the slot
// rides in the look's worn[16] like every other piece (players.js puts it on each player's entity, entities.js on the
// ride under them).
//
//   WRAPS                     the skins by key (a wardrobe manifest item's `wrap`)
//   wrapOfLook(sendling)      the skin the Sendling wears in its wrap slot (null: none), from the wardrobe manifest
//   paintable(mat)            marks a vehicle model's paint material: the parts a wrap covers
//   wrapVehicle(root, key)    puts skin `key` on a vehicle (null: its own paint back); free to call every frame
//   setMyWrap(key)            the skin of the Sendling you play as (players.js); mountWrap(root) / unmountWrap(root)
//                             as you climb on and step off a ride (each vehicle module)
//   drawSkin(ctx, key, size)  a skin's tile on a 2D canvas (wrapskin.js: the skins themselves)
//
// The skin is mapped in the model's own space, from three sides (triplanar): a vehicle's parts need no UVs (the cars'
// bake drops them), and the pattern runs on across the merged parts.
import * as THREE from "three";
import { pieceOf } from "./sendlings/data.js";
import { wardrobeManifest } from "./sendlings/look.js";
import { WRAPS, drawSkin, skinOf } from "./wrapskin.js";

export { WRAPS, drawSkin };
export const WRAP_SLOT = 9;

/** Marks `mat` as a vehicle's paint (a wrap covers it); returns it. */
export function paintable(mat) {
  if (mat) mat.userData.paint = true;
  return mat;
}

/** The wrap key the Sendling wears in its Vehicle wrap slot (`type<id>`, a plain skin, for one with no skin of its own), or null. */
export async function wrapOfLook(sendling) {
  const p = pieceOf(sendling?.worn?.[WRAP_SLOT] ?? 0);
  if (p?.kind !== "wardrobe") return null;
  const it = (await wardrobeManifest().catch(() => null))?.items?.[String(p.typeId)];
  return it?.wrap && WRAPS[it.wrap] ? it.wrap : `type${p.typeId}`;
}

const textures = new Map();
function skinTexture(key) {
  if (textures.has(key)) return textures.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  drawSkin(c.getContext("2d", { willReadFrequently: true }), key, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  textures.set(key, t);
  return t;
}

// --- the wrapped paint --------------------------------------------------------------------------------------------
const mats = new Map(); // base material uuid | key -> its wrapped twin
function wrapMat(base, key) {
  const k = `${base.uuid}|${key}`;
  if (mats.has(k)) return mats.get(k);
  const m = base.clone();
  m.name = `${base.name}_Wrap_${key}`;
  m.color.set("#ffffff");
  m.userData = { wrap: key };
  const tex = skinTexture(key), scale = skinOf(key).scale;
  const prev = base.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(base, sh, r); // (the toy rim, as the paint has it)
    sh.uniforms.wrapMap = { value: tex };
    sh.uniforms.wrapScale = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWrapP;\nvarying vec3 vWrapN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWrapP = position;\nvWrapN = normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D wrapMap;\nuniform float wrapScale;\nvarying vec3 vWrapP;\nvarying vec3 vWrapN;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 wrapW = pow(abs(normalize(vWrapN)), vec3(4.0));
        wrapW /= max(1e-4, wrapW.x + wrapW.y + wrapW.z);
        vec3 wrapP = vWrapP * wrapScale;
        diffuseColor.rgb *= texture2D(wrapMap, wrapP.zy).rgb * wrapW.x + texture2D(wrapMap, wrapP.xz).rgb * wrapW.y + texture2D(wrapMap, wrapP.xy).rgb * wrapW.z;`,
      );
  };
  m.customProgramCacheKey = () => `wrap|${key}|${base.customProgramCacheKey?.() ?? ""}`;
  mats.set(k, m);
  return m;
}

/** Puts skin `key` on vehicle `root` (its paintable materials), or its own paint back for null. */
export function wrapVehicle(root, key) {
  if (!root) return;
  const want = typeof key === "string" && key ? key : null;
  if ((root.userData.wrapKey ?? null) === want) return;
  root.userData.wrapKey = want;
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const base = o.userData.wrapBase ?? o.material;
    if (!base?.userData?.paint) return;
    o.userData.wrapBase = base;
    o.material = want ? wrapMat(base, want) : base;
  });
}

// --- yours ----------------------------------------------------------------------------------------------------------
let mine = null, riding = null;
/** The skin of the Sendling you play as (null: none); the ride you're on changes with it. */
export function setMyWrap(key) {
  mine = typeof key === "string" && key ? key : null;
  if (riding) wrapVehicle(riding, mine);
}
export const myWrap = () => mine;
/** You climbed onto `root`: it wears your wrap while you ride it. */
export function mountWrap(root) {
  riding = root;
  wrapVehicle(root, mine);
}
/** You stepped off `root`: its own paint again. */
export function unmountWrap(root) {
  if (riding === root) riding = null;
  wrapVehicle(root, null);
}
