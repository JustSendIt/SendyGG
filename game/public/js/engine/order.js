// Which solid thing is drawn after which. three.js goes by material: a world has hundreds, many of them with the very same
// shader, so from one to the next the chip is switched to another shader and back, and each time three.js goes through the
// view, the lights and the fog again to see what that one has to be told. Here whatever shares a shader comes together (in
// there, all of one material, the nearest first, as ever): on a ski slope that's 58 switches a picture instead of 100. What
// you see stays the same: of solid things the nearest one shows, whichever was drawn first. (What's see-through keeps
// three.js's own order, back to front.)
//
//   byShader(a, b)                for renderer.setOpaqueSort (meta/engine.js)
//   wears(material, o, program)   the shader it was drawn with just now on this thing (engine/keepshaders.js says so when it's another one)
const PLACE = Symbol("place"), AT = Symbol("at");
/** As three.js has it on its list (materialVariant): one that stands in many places, or has bones, needs a shader of its own. */
const variant = (o) => (o.isInstancedMesh ? 2 : 0) + (o.isSkinnedMesh ? 1 : 0);

/** A shader's place is that of the first material made that wears it: the same on every visit, whichever shader was ready first. */
export function wears(m, o, program) {
  const place = (program[AT] ??= { at: m.id });
  if (m.id < place.at) place.at = m.id;
  (m[PLACE] ??= [null, null, null, null])[variant(o)] = place;
}
/** (Never drawn yet: it comes where it would have.) */
const placeOf = (m, v) => m[PLACE]?.[v]?.at ?? m.id;

export function byShader(a, b) {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const m = a.material, n = b.material, v = a.materialVariant, w = b.materialVariant;
  if (m !== n || v !== w) return placeOf(m, v) - placeOf(n, w) || v - w || m.id - n.id;
  return a.z - b.z || a.id - b.id;
}
