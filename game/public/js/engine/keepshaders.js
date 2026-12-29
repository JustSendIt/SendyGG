// One material, worn by different kinds of things: a wall here, a row of a hundred stones there, two of them see-through
// from both sides. Each kind has a shader of its own, and three.js remembers only the last one: from one kind to the next
// it works out anew which it was, 10 µs each, 160 times a picture in the Sendlands. Here what it found is kept for every
// kind. What goes to the graphics chip stays the same, to the letter (meta/test/keepshaders.test.mjs).
//
//   keepShaders(renderer)     once, when it's made
import * as THREE from "three";
import { wears } from "./order.js";
import { LATER, kindOf, patience } from "./patient.js";

// what three.js (r186) sets when it has looked a shader up: WebGLRenderer's getProgram() and updateCommonMaterialProperties()
export const FOUND = [
  "currentProgram", "uniformsList", "__version", "lightsStateVersion", "needsLights", "lightProbeGrid", "environment", "envMap", "envMapRotation", "fog",
  "outputColorSpace", "toneMapping", "numClippingPlanes", "numIntersection", "batching", "batchingColor", "instancing", "instancingColor", "instancingMorph",
  "skinning", "morphTargets", "morphNormals", "morphColors", "morphTargetsCount", "vertexAlphas", "vertexTangents",
];

const FAR = 8192, NEAR = 16384;

// See-through from both sides: three.js draws the far side, then the near one, and to have it look the shader up for each
// it says the material has changed. It hasn't: just before, it's noted as it was. (Its own hook, that does nothing by itself.)
let both = null, version = 0;
THREE.Material.prototype.onBeforeRender = function () {
  both = this.transparent === true && this.side === THREE.DoubleSide && this.forceSinglePass === false ? this : null;
  if (both) version = this.version;
};

export function keepShaders(r) {
  const draw = r.renderBufferDirect, P = patience(r);
  /** What three.js has found for this kind of thing. */
  function note(known, has) {
    for (const k of FOUND) known[k] = has[k];
    known.uniforms = has.uniforms;
  }
  /** Drawn, as three.js does it. → false: the picture is a patient one (patient.js) and its shader isn't there yet */
  function drawn(self, fresh, camera, scene, geo, m, o, group) {
    if (!P.on) return draw.call(self, camera, scene, geo, m, o, group), true;
    const t = fresh ? performance.now() : 0;
    try {
      return draw.call(self, camera, scene, geo, m, o, group), true;
    } catch (e) {
      if (e !== LATER) throw e;
      return false;
    } finally {
      if (fresh) P.took(performance.now() - t);
    }
  }
  /** Until its new shader is there: with the one it had, if it had one, else not at all. */
  function meanwhile(known, has, self, camera, scene, geo, m, o, group) {
    for (let turn = 0; known.good && turn < 2; turn++) {
      const next = has.currentProgram, list = has.uniformsList;
      (has.currentProgram = known.good), (has.uniformsList = known.by === has.uniforms ? known.list : null);
      try {
        draw.call(self, camera, scene, geo, m, o, group);
        if (has.currentProgram !== known.good) return note(known, has), void (known.good = null); // (yet another one, and that's there)
        (known.by = has.uniforms), (known.list = has.uniformsList), (has.currentProgram = next), (has.uniformsList = list);
        return void P.old++;
      } catch (e) {
        if (e === LATER) {
          note(known, has); // (yet another one: what three.js found just now stays)
          continue;
        }
        (has.currentProgram = next), (has.uniformsList = list), (known.good = null); // (it doesn't do any more: made for more lights than there are, say)
      }
    }
    return P.leave(scene);
  }

  r.renderBufferDirect = function (camera, scene, geo, m, o, group) {
    const has = r.properties.get(m), half = m === both && m.side !== THREE.DoubleSide, was = has.currentProgram;
    if (half) m.version = version;
    if (!has.kinds) {
      const fresh = was === undefined || was.late === true;
      if (fresh && P.on && P.full) return P.leave(scene);
      const ok = drawn(this, fresh, camera, scene, geo, m, o, group), is = has.currentProgram;
      if (ok) {
        if (half || (was && was !== is)) (has.kinds = new Map()), (has.kind = -1); // (more than one kind wears it)
        if (has.drew !== is) (has.drew = is), (has.of = half ? -1 : kindOf(o, geo, m)), wears(m, o, is);
        return;
      }
      // (what was found is kept as it is till then: another kind of thing may come to wear it meanwhile. Has it been drawn by
      // another shader till now, as this same kind of thing? Then that one does until this one's there)
      const kind = kindOf(o, geo, m) + (half ? (m.side === THREE.BackSide ? FAR : NEAR) : 0), known = { good: was && has.drew === was && has.of >> 2 === kind >> 2 ? was : null };
      note(known, has), (has.kinds = new Map([[kind, known]])), (has.kind = kind), (has.lone = true);
      return meanwhile(known, has, this, camera, scene, geo, m, o, group);
    }
    const kind = kindOf(o, geo, m) + (half ? (m.side === THREE.BackSide ? FAR : NEAR) : 0);
    // (what differs in the first two only is one and the same to three.js, till it looks anew)
    const near = kind >> 2 === has.kind >> 2;
    let known = has.kinds.get(near ? has.kind : kind);
    const fresh = known === undefined || known.currentProgram.late === true;
    let full = fresh && P.on && P.full;
    if (full && !known?.good) return P.leave(scene);
    if (!known) has.lone = false;
    if (!near) {
      if (known && known.currentProgram.late === true) has.uniforms = known.uniforms; // (one on its way was given numbers of its own)
      // (all kinds share the material's numbers for the shader, and the lights are wired to those: what was found is good
      // while both are what they were. If not, three.js looks it up, as it would have)
      if (known && known.uniforms === has.uniforms && known.lightsStateVersion === has.lightsStateVersion) for (const k of FOUND) has[k] = known[k];
      else (has.__version = -1), (full = false);
      has.kind = kind;
    }
    if (full) return meanwhile(known, has, this, camera, scene, geo, m, o, group);
    if (!drawn(this, fresh, camera, scene, geo, m, o, group)) {
      if (!known) has.kinds.set(has.kind = kind, (known = { good: null }));
      else if (known.currentProgram !== has.currentProgram && known.currentProgram.late === false) known.good = known.currentProgram;
      note(known, has);
      return meanwhile(known, has, this, camera, scene, geo, m, o, group);
    }
    if (has.lone) return void ((has.kinds = undefined), (has.lone = false), (has.drew = has.currentProgram), (has.of = kind), wears(m, o, has.drew)); // (nothing else wears it)
    known = has.kinds.get(has.kind);
    if (known && known.uniformsList === has.uniformsList && known.__version === has.__version && known.envMap === has.envMap && known.fog === has.fog && known.toneMapping === has.toneMapping && known.outputColorSpace === has.outputColorSpace) return;
    // (found anew just now, for this very thing)
    has.kind = kind;
    if (!(known = has.kinds.get(kind))) has.kinds.set(kind, (known = {}));
    note(known, has), (known.good = null), wears(m, o, has.currentProgram);
  };
  return r;
}
