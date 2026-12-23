// The test yard (?combat=1 on the islands only; off by default, never for players): combat on the Universe's islands
// with a training yard by the Launchpad: two training dummies, a sparring dummy that winds up and swings (parry it,
// roll through it), and a stone wall with a straw dummy before it (knock it into the wall: a splat). The land worlds
// install combat themselves; this is only how the fight is tried out while they're being built.
//
//   const yard = await installTestCombat(meta, { hud, layer })   (null without ?combat=1)
import * as THREE from "three";
import { installCombat, islandSpace } from "./index.js";
import { toy, PAL } from "../mats.js";
import { TEST_SERVER, expose } from "../../testhooks.js";

export const testCombatOn = () => TEST_SERVER && new URLSearchParams(location.search).get("combat") === "1";

/** A flat, open patch round (x, z) at least `r` m across, on the ground at y ≈ 0 (the yard's spot). */
function openAt(space, x, z, r) {
  for (let i = -r; i <= r; i += 1)
    for (let j = -r; j <= r; j += 1) {
      if (Math.abs(space.groundAt(x + i, z + j, 1)) > 0.05) return false;
      if (!space.free(x + i, z + j, 0.45, 0)) return false;
    }
  return true;
}

export async function installTestCombat(meta, { hud = null, layer, force = false } = {}) {
  if (!force && !testCombatOn()) return null;
  const space = islandSpace(meta);
  const lp = meta.layout.launchpad;
  // the yard: the first open patch out past the pad's rings, looking round from the south
  let at = null;
  for (let d = lp.r + 7; d < lp.r + 40 && !at; d += 2)
    for (let k = 0; k < 16 && !at; k++) {
      const a = (k / 16) * Math.PI * 2, x = lp.x + Math.sin(a) * d, z = lp.z + Math.cos(a) * d;
      if (openAt(space, x, z, 5)) at = { x, z, a };
    }
  at ??= { x: lp.x, z: lp.z + lp.r + 9, a: 0 };
  // the yard's own wall: a stone slab (a collider box and its look) on the yard's far side
  const out = at.a, wx = at.x + Math.sin(out) * 4.2, wz = at.z + Math.cos(out) * 4.2;
  const wall = meta.colliders.box({ x: wx, z: wz, ry: out, hw: 2.6, hd: 0.35, y0: 0, y1: 2.2, tag: "combat:wall" });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.2, 0.7), toy("#8a80b8", { rim: PAL.lime }));
  slab.position.set(wx, 1.1, wz);
  slab.rotation.y = out;
  slab.castShadow = slab.receiveShadow = true;
  meta.scene.add(slab);
  const combat = await installCombat({ meta, hud, layer: layer ?? document.querySelector(".meta-layer"), space, loadout: { rhand: "iron_sword", lhand: "fire_wand" }, selfDrive: true });
  // the dummies, each facing the yard's middle
  const toward = (x, z) => Math.atan2(at.x - x, at.z - z);
  const put = (type, ox, oz) => {
    const c = Math.cos(out), s = Math.sin(out); // (ox across the yard, oz out toward the wall)
    const x = at.x + ox * c + oz * s, z = at.z - ox * s + oz * c;
    return combat.foes.spawn({ type, at: [x, z], face: toward(x, z) });
  };
  const yard = {
    at,
    wall: { x: wx, z: wz, ry: out, collider: wall, mesh: slab },
    combat,
    dummies: [put("dummy", -2.4, -1.5), put("dummy", 2.4, -1.5), put("sparring", 0, -3.4), put("dummy_light", 0, 2.9)],
    /** Where to stand to try each thing: { x, z, yaw } (yaw faces it). */
    spot(kind) {
      const c = Math.cos(out), s = Math.sin(out);
      const w = (ox, oz) => ({ x: at.x + ox * c + oz * s, z: at.z - ox * s + oz * c });
      const [p, t] = { wall: [w(0, 1.2), w(0, 2.9)], spar: [w(0, -1.6), w(0, -3.4)], cast: [w(-1, 1.2), w(5, 1.2)], lock: [w(0, 0.4), w(0, 2)] }[kind] ?? [w(-2.4, -0.2), w(-2.4, -1.5)];
      return { ...p, yaw: Math.atan2(t.x - p.x, t.z - p.z) };
    },
    dispose() {
      combat.dispose();
      meta.colliders.remove(wall);
      meta.scene.remove(slab);
    },
  };
  expose("metaCombatYard", yard); // (the console and the playtests)
  return yard;
}
