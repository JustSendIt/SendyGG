// A Sendling's look on an avatar (avatar.js): its tint pack, its Eye Shape and Eye Colour from the shared eye kit,
// and its wardrobe pieces on the rig's empties. game/assets-src/sendlings/TRAITS.md "Applying a look" is the recipe;
// public/meta/sendling-looks.json and public/models/meta/sendling-eyes.glb are the data. Nothing here edits the
// Sendling model itself: the avatar's own material copies are recoloured, the pupils take the kit's geometry, and
// lids, lashes and irises are added as children of the rig's eye and pupil nodes (the carved mouth is never touched).
//
//   await applyEyes(avatar, { eyeShape, eyeColour });   null puts Sendy's own Classic / Ink eyes back
//   await hangWardrobe(avatar, worn, token, gear);       the wardrobe pieces of a worn[16]; Season pieces are looks.js's
import * as THREE from "three";
import { loadGLB } from "../assets.js";
import { PAL, rimify } from "../mats.js";
import { bandOf, maskOf, maskSlots, wardrobePieces } from "./data.js";
import { DRAWN, buildElementPiece, disposeTree } from "./elementgear.js";
import { ELEMENTS } from "./elements.js";

let looksP = null;
/** sendling-looks.json (tint packs, eye bands, the kit's file), fetched once; null if it isn't there. */
export function looksData() {
  looksP ??= fetch("/meta/sendling-looks.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return looksP;
}
let wardP = null;
/** models/wardrobe/manifest.json (every item's file, slot, icon and name), fetched once; {} if it isn't there. */
export function wardrobeManifest() {
  wardP ??= fetch("/models/wardrobe/manifest.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return wardP;
}
const url = (file) => (file ? `/${String(file).replace(/^\//, "")}` : null);
export const wardrobeIcon = (it) => url(it?.icon);

let kitP = null;
const kit = () => (kitP ??= looksData().then((L) => (L?.eyeKit ? loadGLB(url(L.eyeKit)) : null)));

// the irises (one material per Eye Colour band, shared by everyone) and the lashes (never tinted: shared too)
const irisMats = new Map();
function irisMat(base, band) {
  if (!irisMats.has(band.id)) {
    const m = base.clone();
    m.name = "Eye_Iris";
    m.color.set(band.iris);
    if (m.emissive) {
      m.emissive.set(band.glow > 0 ? band.iris : "#000000");
      m.emissiveIntensity = band.glow > 0 ? band.glow : 1;
    }
    if ("metalness" in m) m.metalness = band.metal ?? 0;
    irisMats.set(band.id, m);
  }
  return irisMats.get(band.id);
}
let lashMat = null;

function piece(src, mat) {
  const m = new THREE.Mesh(src.geometry, mat);
  m.name = src.name;
  m.castShadow = false;
  m.receiveShadow = false;
  m.userData.sendlingKit = true;
  return m; // identity transform: every kit node is authored in the space of the node it goes under
}

/**
 * Puts a Sendling's eyes on an avatar (its model's own nodes: Sendling_Eye_*, Sendling_Pupil_*): the Eye Shape band's
 * pupil, lids and lashes and the Eye Colour band's iris, replacing whatever an earlier call added. `traits` null
 * leaves Sendy's own eyes. The lids are Tint_Primary: avatar.setTints colours them with the hull.
 */
export async function applyEyes(avatar, traits) {
  await avatar.ready;
  const model = avatar.model;
  if (!model) return false;
  const stamp = (model.userData.eyeStamp = (model.userData.eyeStamp ?? 0) + 1);
  const [L, k] = traits ? await Promise.all([looksData(), kit()]) : [null, null];
  if (stamp !== model.userData.eyeStamp) return false; // a newer look got here first
  const st = (model.userData.sendlingEyes ??= { added: [], pupils: {} });
  for (const o of st.added) {
    o.parent?.remove(o);
    if (o.material?.userData?.ownLid) o.material.dispose();
  }
  st.added = [];
  const node = (name) => model.getObjectByName(name);
  for (const side of ["L", "R"]) {
    const p = node(`Sendling_Pupil_${side}`);
    if (p?.isMesh) p.geometry = st.pupils[side] ??= p.geometry; // back to the model's own pupil first
  }
  if (!traits || !L || !k) return Boolean(!traits);
  const shape = bandOf(L.eyeShape.bands, traits.eyeShape);
  const colour = bandOf(L.eyeColour.bands, traits.eyeColour);
  const kitNode = (name) => (name ? k.scene.getObjectByName(name) : null);
  const pupilSrc = kitNode(shape.pupil);
  const irisSrc = colour.iris ? kitNode("Iris") : null;
  for (const side of ["L", "R"]) {
    const eye = node(`Sendling_Eye_${side}`);
    const pupil = node(`Sendling_Pupil_${side}`);
    if (pupil?.isMesh && pupilSrc?.isMesh) pupil.geometry = pupilSrc.geometry; // keeps its Eye_Pupil material
    if (eye) {
      for (const part of [shape.lids, shape.lashes]) {
        const src = kitNode(part ? `${part}_${side}` : null);
        if (!src?.isMesh) continue;
        let mat;
        if (/^Tint_/.test(src.material.name)) {
          mat = rimify(src.material.clone(), PAL.acid, 0.28); // the lids take the hull's color: this avatar's own copy
          mat.userData.ownLid = true;
        } else mat = lashMat ??= rimify(src.material.clone(), PAL.acid, 0.28);
        const m = piece(src, mat);
        eye.add(m);
        st.added.push(m);
      }
    }
    if (pupil && irisSrc?.isMesh) {
      const m = piece(irisSrc, irisMat(irisSrc.material, colour));
      pupil.add(m);
      st.added.push(m);
    }
  }
  return true;
}

/** A wardrobe type's slots when it fills several at once (the manifest's `slots`), else null. */
export const multiSlotsOf = (man, typeId) => {
  const it = man?.items?.[String(typeId)];
  return it?.slots?.length > 1 ? maskSlots(maskOf(it.slots)) : null;
};

/**
 * Hangs a worn[16]'s wardrobe pieces on the avatar (keys "w0".."w15"), taking off what it no longer wears; a piece
 * that fills several slots hangs once. Pieces whose art isn't in the manifest are skipped (the slot shows nothing
 * rather than a wrong shape); every other one shows (sendlings/fit.js fits two that would cross). An element set's
 * piece (the manifest's `element`) has no GLB: it is built to fit, at the wearer's gear tier and branch (`gear`:
 * { gear, style }, the look's: elementgear.js), and built again when they change; eyewear and face pieces wait for the
 * eye shape (`gear.eyes`, applyEyes's promise; `gear.eyesKey` which one) and are built again for another.
 * `token` remembers what is on, so an unchanged slot is never reloaded.
 */
export async function hangWardrobe(avatar, worn, token = {}, gear = {}) {
  const man = await wardrobeManifest();
  const want = {};
  const tier = gear.gear | 0, style = gear.style ? 1 : 0;
  for (const p of wardrobePieces(worn, (t) => multiSlotsOf(man, t))) {
    const it = man.items?.[String(p.typeId)];
    const e = it?.element ? ELEMENTS.findIndex((x) => x.id === it.element) : -1;
    // (eyewear and a face's marks go round the eyes as they are drawn: built once the eye shape is on, and again for a new one)
    const byFace = it?.slot === "eyes" || it?.slot === "face";
    if (e >= 0 && DRAWN.includes(it.slot)) want[`w${p.slot}`] = { slot: p.attach, url: `element:${it.element}:${it.slot}:${p.attach}:${tier}:${style}${byFace ? `:${gear.eyesKey ?? ""}` : ""}`, element: { element: e, slot: it.slot, tier, style, side: p.attach }, byFace, typeId: p.typeId };
    // (an either-hand piece is made for the right hand; in the left it turns half round, its bulk still outward)
    else if (it?.file) want[`w${p.slot}`] = { slot: p.attach, url: url(it.file), turn: p.attach === "handL" && it.slot === "hand" };
  }
  const on = (token.hung ??= {});
  for (const key of Object.keys(on)) {
    if (want[key] && want[key].url === on[key].url && want[key].slot === on[key].slot) continue;
    if (on[key].element && avatar.hung?.[key]) disposeTree(avatar.hung[key]); // (a built piece's own geometry and materials)
    avatar.unhang(key);
    delete on[key];
  }
  const loads = [];
  for (const [key, w] of Object.entries(want)) {
    if (on[key]) continue;
    on[key] = w;
    if (w.element) {
      loads.push(
        Promise.all([avatar.ready, w.byFace ? Promise.resolve(gear.eyes).catch(() => null) : null]).then(() => {
          if (on[key] !== w) return null; // changed while the model loaded
          const built = buildElementPiece(avatar, w.element);
          return built && avatar.hangObject?.(key, built.attach, built.obj, { typeId: w.typeId }); // (a pet: its kind by type)
        }),
      );
    } else loads.push(avatar.hang(key, w.slot, w.url, { turn: w.turn }));
  }
  await Promise.all(loads);
}
