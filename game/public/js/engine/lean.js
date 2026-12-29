// A picture without what you can't see, the same one to the dot: what stands still isn't worked out again and what's out of
// view isn't gone through (vr/still.js), and of what's heavy only the part in view is drawn (vr/thin.js). A headset needs it
// for both eyes in 14 ms; a phone, and a computer whose screen asks for 120 a second, are glad of it just the same.
//
//   leanOf(engine)            what an engine (meta/engine.js) has for it: { thin, draw(camera, paint, oops, every, dot), stop }
//   listen(gl)                from the start: hears each shader's text on its way to the chip (thin.js reads there what may be left out)
//   dotOf(camera, height)     how wide a dot of the picture is a meter off, for thin.js (height: of the picture, in dots)
import * as THREE from "three";
import { SEE } from "../vr/see.js";
import { patienceOf } from "./patient.js";
import { createStill } from "../vr/still.js";
import { DOT, createThin, hears } from "../vr/thin.js";

/** Every engine's own, till its graphics chip lets go of it. */
export const LEAN = new Map();
const BALL = new THREE.Sphere();

export function leanOf(e) {
  if (LEAN.has(e)) return LEAN.get(e);
  const thin = createThin(e.renderer), P = patienceOf(e.renderer), lights = new Set(), canvas = e.renderer.domElement, { shadowMap } = e.renderer;
  let still = null, bad = 0, beat = 0, dim = false;
  // (does it throw a shadow into the box a light looks at? That moves with you, so a little more of it)
  const lit = (b) => {
    if (dim || !(shadowMap.autoUpdate || shadowMap.needsUpdate)) return false; // (as they were, or asleep: meta/engine.js)
    for (const l of lights) if (l.castShadow && (l.shadow.autoUpdate || l.shadow.needsUpdate) && (!l.shadow.map || l.shadow.getFrustum().intersectsSphere((BALL.center.fromArray(b), (BALL.radius = b[3] + 6), BALL)))) return true;
    return false;
  };
  const shines = (l) => {
    for (let o = l; o?.visible; o = o.parent) if (o === e.scene) return true;
    return false;
  };
  /** Whether the shadows can stay as they were in the last picture: every light that throws some has them. */
  const kept = () => {
    for (const l of lights) if (l.castShadow && (!l.shadow.map || l.shadow.needsUpdate) && shines(l)) return false;
    return true;
  };
  const lean = {
    thin,
    /**
     * A picture made so. Should that ever go wrong, it's drawn whole, there and then (three times wrong: from then on always).
     * every: the lights' shadows are made anew in every so-manieth picture (what moves has one a moment old: nothing you'd see).
     * dot: how wide a dot is, × a headset's (dotOf).
     */
    draw(both, paint, oops, every = 1, dot = 1) {
      if (bad > 2 || SEE.whole) return paint();
      const auto = shadowMap.autoUpdate;
      dim = Boolean(still) && every > 1 && auto && !shadowMap.needsUpdate && beat % every > 0 && kept();
      beat = dim ? beat + 1 : 1;
      if (dim) shadowMap.autoUpdate = false;
      try {
        still ??= createStill((o) => (P.meet(o), o.isLight && o.shadow ? lights.add(o) : thin.meet(o)));
        const eye = thin.look(both, dot);
        still.before(e.scene, (b, casts) => thin.sees(b) || (casts && lit(b)), eye);
        thin.before();
        paint();
      } catch (err) {
        bad++, oops(err), lean.back(), (shadowMap.autoUpdate = auto), paint();
      } finally {
        lean.back(), (shadowMap.autoUpdate = auto);
      }
      try {
        thin.rest();
      } catch (err) {
        bad++, oops(err);
      }
    },
    /** All as the game has it. */
    back: () => (still?.after(), thin.after()),
    /** What stands still (for the tests). */
    get still() {
      return still;
    },
    stop() {
      canvas.removeEventListener("webglcontextlost", lean.stop), thin.stop(), still?.stop(), LEAN.delete(e);
    },
  };
  // (what's made here goes with its chip. A place that's over lets go of its chip: so nothing of one is kept)
  canvas.addEventListener("webglcontextlost", lean.stop);
  LEAN.set(e, lean);
  return lean;
}

export const listen = (gl) => hears(gl);
/** A thing half as wide as half a dot, a meter off, is smaller than any dot it could be on. */
export const dotOf = (camera, height) => (camera.isPerspectiveCamera ? Math.tan((camera.getEffectiveFOV() * Math.PI) / 360) / Math.max(1, height) / DOT : 0);
