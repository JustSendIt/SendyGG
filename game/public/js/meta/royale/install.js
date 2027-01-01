// Send Royale's land in the page (land/royale.js's install): the island's ground streamed round you, its buildings,
// trees and Crystal Palace features (island3d.js), and a hand back onto dry land if you end up stuck off it (never in
// the sea: you swim there, and the server agrees).
import { breath, inSteps } from "../../engine/breath.js";
import { streamLandSteps } from "../land/stream-land.js";
import { islandSteps } from "./island3d.js";
import { createPois3d } from "./poi3d.js";
import { createRoyaleLight, groundSteps } from "./setting.js";
import { createRooms } from "../rooms-in.js";
import { archetypeOf } from "../rooms-kinds.js";
import { haptic } from "./haptics.js";
import { Chip } from "../sounds.js";

// a launch pad's throw: a thump, then a rising whoosh
Chip.define("royalePad", (c, o, { k = 0.7 } = {}) => {
  Chip.voice(c, o, { type: "sine", f0: 70, f1: 46, d: 0.18, g: 0.09 });
  Chip.voice(c, o, { type: "triangle", f0: 180, f1: 820 + k * 400, at: 0.02, d: 0.42, g: 0.03 });
  Chip.noise(c, o, { d: 0.5, g: 0.035, hp: 900 });
  Chip.noise(c, o, { at: 0.1, d: 0.45, g: 0.016, hp: 3200 });
});
import { createRoyaleGame } from "./game.js";
import { Menu } from "../menu.js";
import { lightChip, standalone } from "../../vr/see.js";

export async function install({ meta, spec, hud, layer, lights, sky }) {
  const { scene, player, colliders } = meta;
  const phone = lightChip();
  const { map, T, ground, catalogue } = spec;
  // (in short steps, engine/breath.js: nothing of the island shows till all of it is there, and what does show meanwhile, the
  // loading screen's film, goes on moving)
  const light = createRoyaleLight({ meta, lights, sky, seed: spec.seed, map, low: phone || (meta.engine?.tier ?? 3) < 2 });
  await breath();
  const floor = await inSteps(groundSteps(map, { low: phone || (meta.engine?.tier ?? 3) < 2, lite: standalone() }));
  T.material = floor.material; // (the photo-textured ground, its roads and paving: setting.js)
  const land = await inSteps(streamLandSteps({ scene, meta, A: T, ground, phone, terrain: T }));
  await inSteps(land.prime(player.pos.x, player.pos.z));
  meta.mountainAt = (x, z) => Math.max(0, ground.groundAt(x, z)); // (the sky's thin air and space go by your height over the land)
  meta.altBase = (x, z) => ground.groundAt(x, z); // (the altimeter too)
  meta.landGround = ground;
  meta.landStream = land;
  const island = await inSteps(islandSteps({ scene, map, catalogue, stream: land, plan: floor.plan, light: light.light, tier: meta.engine?.tier ?? 3, phone }));
  await breath();
  const pois = createPois3d({ scene, map, phone, tier: meta.engine?.tier ?? 3 }); // (the thirty places to fight over: royale/pois.js)
  // walking into the buildings, as in the Universe (rooms-in.js): the nearest two have their furnished room, closed all
  // round, so nothing of outside shows from in there; their doors slide open as you come up (the whole model swapped in
  // while it's open: island3d.js look) and the building's outside hides while the camera's in its room. Their walls are
  // the island's own (map.solids, the same the match server has): solid: false. No counter to open (no stub's prompt).
  const rooms = createRooms({ root: scene, colliders, interact: { add: () => () => {} }, player, open: () => {}, camera: meta.camera });
  const byKey = new Map(catalogue.map((c) => [c.key, c]));
  for (const b of map.buildings) {
    if (!b.room) continue;
    await breath();
    const R = b.room, [rx0, rx1, rz0, rz1] = R.box, V = R.vest ?? [rx0, rx1, rz1, b.body[3]], L = island.look(b);
    rooms.house({
      id: b.id, name: map.places.find((p) => p.id === b.place)?.name ?? "Send Royale", kind: archetypeOf(b.key, byKey.get(b.key)?.category),
      centre: b.key, x: b.x, y: b.y, z: b.z, ry: b.ry, floor: 0, body: b.body, H: b.h, room: R.box, h: R.h, way: [V[0], V[1]],
      dh: b.doorway?.[1] ?? 3.5, grp: L.grp, door: L.door, solid: false,
    });
  }
  meta.landWalkIn = rooms; // (world.js: the camera indoors, and their update)
  await breath();
  const game = createRoyaleGame({ meta, hud, layer, map, seed: spec.seed });
  meta.royale = { map, island, pois, rooms, land, spec, game, light };
  Menu.setLand({
    id: "royale",
    name: "Send Royale",
    icon: "🪂",
    accent: "#e2b65a",
    entries: [
      { id: "map", icon: "🗺️", label: "The island's map", sub: "In a match: the zone now and next, the rocket's line (M, or tap the minimap)", open: () => game.map() },
      { id: "leave", icon: "⟵", label: "Sendy Universe", sub: "Leave Send Royale", open: () => location.assign("/world") },
    ],
  });

  const last = { land: 0, island: 0 };
  let offT = 0, padCool = 0;
  /** A launch pad underfoot (the place's own, map.pads): up as fast as it throws, a nudge toward its arrow. */
  function pads(dt) {
    const p = player.pos, s = player.state;
    if ((padCool -= dt) > 0 || !player.grounded || player.flying || s.ride) return;
    const q = map.padAt(p.x, p.y, p.z);
    if (!q) return;
    padCool = 0.8;
    player.vel.y = q.up;
    player.vel.x += Math.sin(q.yaw) * q.fwd;
    player.vel.z += Math.cos(q.yaw) * q.fwd;
    Object.assign(s, { grounded: false, floating: false, bouncing: true, jumps: 1, airTime: 0, coyote: 0, buffer: 0, apexY: p.y });
    Chip.play("royalePad", { at: { x: q.x, y: q.y, z: q.z }, ref: 8, k: Math.min(1, q.up / 30) });
    haptic("land", 1.5, true);
  }
  function rescue(dt) {
    const p = player.pos;
    if (!player.grounded || player.flying || player.state.ride || player.state.roof) return void (offT = 0); // (riding: the ride keeps you where it goes; a roof holds you)
    colliders.ground(p.x, p.z, p.y + 0.3, 0.6);
    if (!colliders.onField?.() || ground.walkable(p.x, p.z) || map.heightAt(p.x, p.z) < map.SEA_Y) return void (offT = 0); // (water, sea or lake: you swim)
    if ((offT += dt) < 0.6) return;
    offT = 0;
    const to = ground.nearestWalkable(p.x, p.z, 64) ?? [meta.layout.launchpad.spawn.x, meta.layout.launchpad.spawn.z];
    player.place(to[0], ground.groundAt(to[0], to[1]) + 0.05, to[1], player.yaw);
    meta.cam?.snap?.(player);
  }
  return {
    update(dt, t) {
      const p = player.pos, t0 = performance.now();
      land.update(dt, t, p.x, p.z);
      const t1 = performance.now();
      island.update(dt, t, p.x, p.z, meta.engine.camera);
      pois.update(dt, t, p.x, p.z);
      game.update(dt, t, false);
      last.land = t1 - t0;
      last.island = performance.now() - t1;
      light.update(dt, p, Math.max(0, ground.groundAt(p.x, p.z)), game.aboard);
    },
    afterPlayer(dt) {
      rescue(dt);
      pads(dt);
      game.afterPlayer(dt); // (your look, before the camera moves: feel.js)
    },
    last,
    escape: () => game.escape(),
    map: () => game.map(),
    stats: () => ({ land: land.stats(), island: island.stats(), pois: pois.stats(), rooms: rooms.live }),
    dispose() {
      Menu.setLand(null);
      game.dispose();
      for (const r of rooms.list) rooms.drop(r);
      meta.landWalkIn = null;
      island.dispose();
      pois.dispose();
      land.dispose();
      floor.dispose();
      light.dispose();
    },
  };
}
