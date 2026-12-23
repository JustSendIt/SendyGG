// The Crystal Palace's balustrades (the owner, 2026-12-06: "make the railings of the crystal palace smooth and
// consistent and fancy intricate design"): one design everywhere (palace-rail.js), its rails following the stair's
// true curve without a corner, its balusters evenly spaced, turned in full only near the camera.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { buildPalace } from "../../public/js/meta/palace.js";
import { RAIL, prepare, stairRuns } from "../../public/js/meta/palace-rail.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const L = buildSpiral(JSON.parse(readFileSync(path.join(GAME, "public/meta/universe3d.json"), "utf8")), locationsOf().LOCATIONS);
const P = L.palace;
const root = new THREE.Group();
buildPalace(root, L, createColliders(L), {});
root.updateMatrixWorld(true);

test("palace rails: the stair's follow its curve, no corner anywhere along them, a pedestal where a flight meets a landing", () => {
  const runs = stairRuns(P.stair);
  assert.ok(runs.length >= 8, `${runs.length} runs`);
  let tightest = Infinity, steepest = 0;
  for (const { pts, knots } of runs) {
    assert.ok(knots.every((k) => k > 0 && k < pts.length - 1));
    const R = prepare(pts);
    for (let i = 1; i < R.n - 1; i++) {
      const ds = R.S[i] - R.S[i - 1];
      assert.ok(ds <= RAIL.ds + 1e-6, "its points close enough to sweep smooth");
      // how tight it turns (its radius in plan, point to point) and how fast its slope changes (eased, never a kink)
      const t0 = Math.atan2(R.Z[i] - R.Z[i - 1], R.X[i] - R.X[i - 1]), t1 = Math.atan2(R.Z[i + 1] - R.Z[i], R.X[i + 1] - R.X[i]);
      const turn = Math.abs(((t1 - t0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI), ds1 = R.S[i + 1] - R.S[i];
      if (turn > 1e-4) tightest = Math.min(tightest, (ds + ds1) / 2 / turn);
      const k0 = (R.Y[i] - R.Y[i - 1]) / ds, k1 = (R.Y[i + 1] - R.Y[i]) / ds1;
      steepest = Math.max(steepest, Math.abs(k1 - k0) / ((ds + ds1) / 2));
    }
  }
  assert.ok(tightest > 1.2, `its tightest bend ${tightest.toFixed(2)} m round`);
  assert.ok(steepest < 0.45 / RAIL.ease, `its slope changes at most ${steepest.toFixed(3)} per m (eased over ${RAIL.ease * 2} m)`);
});

test("palace rails: one baluster spacing everywhere, all plain until the camera comes near, then the near ones turned", () => {
  const hi = root.getObjectByName("palace-balusters"), lo = root.getObjectByName("palace-balusters-plain"), fin = root.getObjectByName("palace-rail-finials");
  assert.ok(hi?.isInstancedMesh && lo?.isInstancedMesh && fin?.isInstancedMesh);
  const N = lo.count;
  assert.ok(N > 2000 && hi.count === 0, `${N} balusters`);
  assert.ok(fin.count > 200, `${fin.count} pedestals`);
  // each baluster's nearest neighbour: about RAIL.spacing away (a pedestal's width between bays)
  const at = [];
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < N; i++) at.push(v.setFromMatrixPosition((lo.getMatrixAt(i, m), m)).toArray());
  let near = Infinity, far = 0;
  for (const a of at) {
    let d = Infinity;
    for (const b of at) if (b !== a) d = Math.min(d, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    (near = Math.min(near, d)), (far = Math.max(far, d));
  }
  assert.ok(near > RAIL.spacing * 0.8 && far < RAIL.spacing * 1.25, `nearest neighbours ${near.toFixed(3)}–${far.toFixed(3)} m`);
  // the camera on the Deck: the LOD picks the near level and the balusters round it are turned
  const s = L.launchpad.spawn, cam = new THREE.PerspectiveCamera();
  cam.position.set(s.x, s.y + 3, s.z + 6);
  cam.updateMatrixWorld();
  root.getObjectByName("palace-detail").update(cam);
  assert.ok(hi.count > 50 && hi.count + lo.count === N, `${hi.count} turned, ${lo.count} plain`);
});
