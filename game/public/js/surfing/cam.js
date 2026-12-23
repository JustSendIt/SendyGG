// Send Surfing's camera (its numbers: feel.js FEEL.cam): low behind you on the beach's side of the wave, looking down the
// line, so the wall stands up beside you and you see what's coming; wider the faster you go, tipped into your turns. In
// the tube it comes in behind you and looks out through the end of it. It's never inside the water.
import * as THREE from "three";
import { FEEL } from "./feel.js";
import { V as SEC, bendAt, breakAt, heightAt, section, stageAt, tubeEnd } from "./wave.js";
import { pin as clamp, smooth } from "../helpers.js";

const S = {}, T = {};
export function createSurfCam(camera, F = FEEL.cam) {
  // (kept in the wave's own frame, so its run at the beach never makes the camera lag)
  const off = new THREE.Vector3(), aim = new THREE.Vector3(), want = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3();
  let set = false, inside = false, roll = 0, fov = F.fov, tube = 0, yaw = 0, kick = 0;
  return {
    reset: () => (set = false),
    shake: (k) => (kick = Math.min(1, kick + k)),
    /** r: rider.js's state; w: its wave; a: the wave's age; zc: the crest's z in the world; dir: the break's. */
    update(dt, t, { r, w, a, zc, dir, aspect = 1.6, reduced = false }) {
      const tall = aspect < 0.8, wide = tall ? 1.5 : aspect < 1.2 ? 1.2 : 1, H = Math.max(1, r.H || w.H), big = Math.pow(Math.max(1, H / 2.4), 0.45);
      let inTube = r.phase === "ride" && r.tube > 0.25 ? 1 : 0;
      if (!inTube && r.phase === "ride") {
        // (the curtain hanging between you and where the camera would be: it comes in under it too)
        const q = breakAt(w, a) - r.X + 1.5 * w.len, tp = section(stageAt(w, q, a), SEC.tip, T), hh = heightAt(w, q, a);
        if (stageAt(w, q, a) > 2.9 && tp.y * hh < r.y + 1.5 && tp.z * hh > r.z + 0.2) inTube = 1;
      }
      tube += (inTube - tube) * Math.min(1, dt * (inTube ? 5 : 4.5));
      const px = r.X, py = r.y, pz = r.z;
      // which way: down the line, swung part of the way to where you point
      const wy = clamp(Math.sin(r.psi ?? 0), -1, 1) * 0.22 + (Math.cos(r.psi ?? 0) < 0 && r.phase === "ride" ? 0.12 : 0);
      yaw += (wy - yaw) * Math.min(1, dt * F.turnLag);
      const back = F.back * wide * big, fx = Math.cos(yaw), fz = Math.sin(yaw) * 0.6;
      want.set(-fx * back, F.up * big + (r.phase === "air" ? 0.7 : 0) + (tall ? 0.7 : 0), F.out * big + fz * 2);
      inside = false;
      if (tube > 0.01) {
        // behind you in the tube, on the line of its eye
        const bx = F.tubeBack * (tall ? 1.25 : 1), q = breakAt(w, a) - (px - bx), st = stageAt(w, q, a), hh = heightAt(w, q, a);
        const wall = section(st, SEC.wall, S), tip = section(st, SEC.tip, T);
        if (st > 2.9 && q < tubeEnd(w) + 1.5) {
          const cz = (wall.z * 0.42 + Math.min(1.5, tip.z) * 0.58) * hh + bendAt(w, q);
          inside = tube > 0.5;
          want.lerp(look.set(-bx, 0.52 * hh - py, cz - pz), smooth(0, 1, tube));
        }
      }
      if (!set) off.copy(want), aim.set(F.ahead, 0.6, 0.2), (set = true);
      const k = 1 - Math.exp(-dt * F.lag);
      off.lerp(want, k);
      // out of the water: past the face at its own height, or over it
      const cx = px + off.x, q = breakAt(w, a) - cx, st = stageAt(w, q, a), hh = heightAt(w, q, a), bend = bendAt(w, q);
      let zMin = -99, cy = py + off.y;
      if (!inside) {
        for (let v = 4; v <= 12.6; v += 0.4) {
          section(st, v, S);
          if (S.y * hh > cy - 0.75) zMin = Math.max(zMin, S.z * hh + bend);
        }
        if (pz + off.z < zMin + 0.9) off.z = zMin + 0.9 - pz;
      }
      cy = Math.max(cy, 0.55);
      if (cy < 0.9 + 0 && tube < 0.4) cy = 0.9;
      // what it looks at: ahead of you, a little up the wall
      look.set(F.ahead * fx * big + 1.5 * tube, 0.55 + 0.2 * big + (r.phase === "air" ? 0.3 : 0), -0.15 - 0.75 * big * (1 - tube));
      aim.lerp(look, 1 - Math.exp(-dt * F.lag * 1.2));
      kick = Math.max(0, kick - dt * 2.2);
      const sh = reduced ? 0 : kick * kick * 0.35 + F.shake * clamp((r.V - 11) / 10, 0, 1) * 0.35;
      camera.position.set(dir * cx + sh * Math.sin(t * 47) * 0.3, cy + sh * Math.sin(t * 61) * 0.3, zc + pz + off.z);
      roll += ((reduced ? 0 : clamp(r.lean, -1, 1) * F.roll * (r.phase === "ride" ? 1 : 0.4)) - roll) * Math.min(1, dt * 4);
      up.set(0, 1, 0);
      camera.up.copy(up);
      want.set(dir * (px + aim.x), py + aim.y, zc + pz + aim.z);
      camera.lookAt(want);
      camera.rotateZ(roll * dir);
      const f = clamp(F.fov + Math.max(0, r.V - 6) * F.fovV, F.fov, F.fovMax) * (1 - tube) + F.tubeFov * tube + (tall ? 12 : 0);
      fov += (f - fov) * Math.min(1, dt * 3);
      if (Math.abs(camera.fov - fov) > 0.05) (camera.fov = fov), camera.updateProjectionMatrix();
    },
  };
}
