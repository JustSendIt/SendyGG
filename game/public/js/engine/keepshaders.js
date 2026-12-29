// One material, worn by different kinds of things: a wall here, a row of a hundred stones there, two of them see-through
// from both sides. Each kind has a shader of its own, and three.js remembers only the last one: from one kind to the next
// it works out anew which it was, 10 µs each, 160 times a picture in the Sendlands. Here what it found is kept for every
// kind. What goes to the graphics chip stays the same, to the letter (meta/test/keepshaders.test.mjs).
//
//   keepShaders(renderer)     once, when it's made
import * as THREE from "three";

// what three.js (r186) sets when it has looked a shader up: WebGLRenderer's getProgram() and updateCommonMaterialProperties()
export const FOUND = [
  "currentProgram", "uniformsList", "__version", "lightsStateVersion", "needsLights", "lightProbeGrid", "environment", "envMap", "envMapRotation", "fog",
  "outputColorSpace", "toneMapping", "numClippingPlanes", "numIntersection", "batching", "batchingColor", "instancing", "instancingColor", "instancingMorph",
  "skinning", "morphTargets", "morphNormals", "morphColors", "morphTargetsCount", "vertexAlphas", "vertexTangents",
];

/**
 * What of a thing, besides its material, its shader is made by (getParameters()): from the third bit on what three.js looks
 * out for with every draw (setProgram()), in the first two what it only takes in when it asks anyway.
 */
export function kindOf(o, geo, m) {
  const { normal, tangent, color, uv } = geo.attributes, { position: p, normal: n, color: c } = geo.morphAttributes, most = p ?? n ?? c;
  let k = (normal ? 0 : 1) + (o.isPoints && uv ? 2 : 0);
  if (o.isInstancedMesh) k += 4 + (o.instanceColor !== null ? 8 : 0) + (o.morphTexture !== null ? 16 : 0);
  else if (o.isBatchedMesh) k += 32 + (o._colorsTexture !== null ? 64 : 0);
  else if (o.isSkinnedMesh) k += 128;
  if (color?.itemSize === 4 && m.vertexColors === true) k += 256;
  if (tangent && (m.normalMap || m.anisotropy > 0)) k += 512;
  return most ? k + (p ? 1024 : 0) + (n ? 2048 : 0) + (c ? 4096 : 0) + most.length * 32768 : k;
}
const FAR = 8192, NEAR = 16384;

// See-through from both sides: three.js draws the far side, then the near one, and to have it look the shader up for each
// it says the material has changed. It hasn't: just before, it's noted as it was. (Its own hook, that does nothing by itself.)
let both = null, version = 0;
THREE.Material.prototype.onBeforeRender = function () {
  both = this.transparent === true && this.side === THREE.DoubleSide && this.forceSinglePass === false ? this : null;
  if (both) version = this.version;
};

export function keepShaders(r) {
  const draw = r.renderBufferDirect;
  r.renderBufferDirect = function (camera, scene, geo, m, o, group) {
    const has = r.properties.get(m), half = m === both && m.side !== THREE.DoubleSide, was = has.currentProgram;
    if (half) m.version = version;
    if (!has.kinds) {
      draw.call(this, camera, scene, geo, m, o, group);
      if (half || (was && was !== has.currentProgram)) (has.kinds = new Map()), (has.kind = -1); // (more than one kind wears it)
      return;
    }
    const kind = kindOf(o, geo, m) + (half ? (m.side === THREE.BackSide ? FAR : NEAR) : 0);
    if (kind >> 2 !== has.kind >> 2) {
      // (all kinds share the material's numbers for the shader, and the lights are wired to those: what was found is good
      // while both are what they were. If not, three.js looks it up, as it would have)
      const known = has.kinds.get(kind);
      if (known && known.uniforms === has.uniforms && known.lightsStateVersion === has.lightsStateVersion) for (const k of FOUND) has[k] = known[k];
      else has.__version = -1;
      has.kind = kind;
    }
    draw.call(this, camera, scene, geo, m, o, group);
    let known = has.kinds.get(has.kind);
    if (known && known.uniformsList === has.uniformsList && known.__version === has.__version && known.envMap === has.envMap && known.fog === has.fog && known.toneMapping === has.toneMapping && known.outputColorSpace === has.outputColorSpace) return;
    // (found anew just now, for this very thing)
    has.kind = kind;
    if (!(known = has.kinds.get(kind))) has.kinds.set(kind, (known = {}));
    for (const k of FOUND) known[k] = has[k];
    known.uniforms = has.uniforms;
  };
  return r;
}
