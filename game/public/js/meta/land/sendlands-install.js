// The Sendlands' install in land mode (world.js calls it once the sky is up): the ground streamed round you
// (stream-land.js: the land at 2, 8 and 32 m, its water), its scenery (scenery.js: the Universe's trees and props, the
// far forest, grass, villages, folk), its art (realm/citadel/art.js: the Citadel at true size, every site, the
// crossings, its weather leaning the Universe's day and night), the land on the minimap and the Menu's map (map.js),
// and its systems, players and combat through the host adapter (host.js). Returns the land hook world.js runs each
// frame: afterPlayer (the fight), update, escape (Esc), dispose.
import { SEE, seeing, lightChip } from "../../vr/see.js";
import * as THREE from "three";
import { LAND } from "/realm/citadel/geo.js";
import { AVENUE_HALF, PLAZA_R, RING_STREET } from "/realm/citadel/land.js";
import { naturalTones } from "/realm/citadel/kit.js";
import { installLandMap } from "./map.js";
import { startHost } from "./host.js";
import { breath, inSteps } from "../../engine/breath.js";
import { SENDLANDS_TERRAIN, streamLandSteps } from "./stream-land.js";
import { sendlandsGround } from "./sendlands-ground.js";
import { createSendlandsLight } from "./sendlands-light.js";
import { createScenery } from "./scenery.js";
import { landMats } from "./builders.js";
import { pavingSteps } from "./citadel-paving.js";
import { townSteps } from "./citadel-town.js";
import { createWildKits } from "./wild-kits.js";
import { warmFolk } from "../folk.js";

/** How much thinner the air is here than over the islands: the Citadel to the rim is 4 km, and you see it. */
export const AIR_K = 0.16;

export async function install({ meta, hud, layer, lights, sky, A, cat, ground }) {
  const { scene, camera, engine: eng, player, colliders } = meta;
  const sun = createSendlandsLight({ meta, lights, sky });
  naturalTones();
  const phone = lightChip();
  const labelsEl = meta.host.querySelector(".meta-labels"), mapEl = meta.host.querySelector(".meta-minimap-wrap");
  meta.labels.clearOf = () => [mapEl, document.querySelector(".cit-track")]; // (name plates keep out from under the map and the quest card)
  const v = new THREE.Vector3();
  const toScreen = (x, y, z) => {
    v.set(x, y, z).project(seeing(camera));
    if (v.z > 1) return null;
    return [((v.x + 1) / 2) * eng.w, ((1 - v.y) / 2) * eng.h];
  };
  // where you arrive: your spot in this land (world.js spotOf, P.lands.sendlands), else the Citadel; with no spot
  // here (a first visit on this device) the land's own save on the server may know where you were
  const s = meta.layout.launchpad.spawn;
  const placeFromSave = Math.hypot(player.pos.x - s.x, player.pos.z - s.z) < 1.5;
  // the ground under you first (the chunk you stand in and its neighbours, at once), then the rest as you go
  const low = phone || (eng.tier ?? 3) < 2, M = sun.light.mood, paving = await inSteps(pavingSteps(A.plan, LAND.center)), mats = landMats({ low }), build = { low, mats, sun: { dir: sun.light.dir, color: M.sun[2], k: Math.min(0.85, M.sun[3] * 0.22) } };
  build.kits = createWildKits(build);
  const look = sendlandsGround({ low, paving, town: { ...SENDLANDS_TERRAIN.town, plaza: PLAZA_R, avenue: AVENUE_HALF, ring: RING_STREET } });
  await breath();
  const land = await inSteps(streamLandSteps({ scene, meta, A, ground, phone, terrain: { ...SENDLANDS_TERRAIN, material: look.material } }));
  await inSteps(land.prime(player.pos.x, player.pos.z));
  meta.mountainAt = (x, z) => Math.max(0, ground.groundAt(x, z)); // (the sky's thin air and space go by your height over the land)
  meta.altBase = (x, z) => ground.groundAt(x, z); // (the altimeter too)
  meta.landGround = ground;
  meta.landStream = land;
  // (the land's people are real Sendlings, folk.js: the model in before the art and the rooms put them in place)
  const folk = warmFolk();
  const scenery = await createScenery({ scene, meta, A, stream: land, ground, colliders, phone, build, paving, renderer: eng.renderer });
  await folk;
  meta.landScenery = scenery;
  const artMod = await import("/realm/citadel/art.js");
  let citadel = null;
  const town = async (o) => ((citadel = await inSteps(townSteps({ ...o, ...build, paving, night: sun.night }))), scenery.plant("citadel", citadel.trees), citadel);
  // (fullMap false: no M key of its own, the Universe's M opens the Menu on the land's map)
  const art = await artMod.startArt({ scene, camera, renderer: eng.renderer, PHONE: phone, A, P: player.pos, hemi: sun.hemi, sun: sun.key, town, kits: build.kits, bloom: null, labelsEl, toScreen, fullMap: false, land, ground, colliders, scenery, airK: AIR_K });
  meta.landArt = art;
  // every program the land draws with, compiled now (behind the loading) rather than in a long frame later: the main pass
  // at once, for what the picture is drawn onto, the shadow pass on the first frames (the specks stay a moment, then go).
  // A headset has its own made, a few at a time (vr/draw.js prepare)
  const warm = scenery.warm(player.pos.x, player.pos.y - 3, player.pos.z);
  if (!SEE.on) eng.renderer.setRenderTarget(eng.composer.renderTarget1), eng.renderer.compile(scene, camera), eng.renderer.setRenderTarget(null);
  await breath();
  const map = installLandMap({ hud, art, size: LAND.size, portals: meta.layout.portals });
  const host = await startHost({ meta, hud, layer, A, art, artHooks: artMod.art, cat, map, placeFromSave, ground });
  meta.landHost = host; // (tests: host.sys is realm/citadel/index.js's api, host.ctx the adapter)
  // the buildings' insides and their daily loops (rooms-3d.js), and the town's open-air ones
  const rooms = (await import("./rooms-3d.js")).createRooms({ meta, scene, player, colliders, ground, host, low, sun });
  meta.landRooms = rooms;
  setTimeout(() => warm.parent?.remove(warm), 1500);

  // no swimming in the Sendlands, and nobody stands in a chasm: a hero who comes down on water or a drop's floor is put
  // back on the nearest ground (the last safe spot if there's none close)
  const last = { land: 0, scenery: 0, art: 0, host: 0, fight: 0 };
  let offT = 0;
  function rescue(dt) {
    const p = player.pos;
    if (!player.grounded || player.flying) return void (offT = 0);
    colliders.ground(p.x, p.z, p.y + 0.3, 0.6);
    if (!colliders.onField?.() || ground.walkable(p.x, p.z)) return void (offT = 0);
    if ((offT += dt) < 0.3) return;
    offT = 0;
    const home = meta.layout.safeAt(player.safe.x, player.safe.z) ? player.safe : meta.layout.launchpad.spawn;
    const to = ground.nearestWalkable(p.x, p.z, 64) ?? [home.x, home.z];
    player.place(to[0], ground.groundAt(to[0], to[1]) + 0.05, to[1], player.yaw);
    meta.cam?.snap?.(player);
  }
  return {
    update(dt, t) {
      const p = player.pos, t0 = performance.now();
      sun.begin();
      land.update(dt, t, p.x, p.z);
      const t1 = performance.now();
      scenery.update(dt, t, p.x, p.z, camera);
      const t2 = performance.now();
      art.update(dt, t2);
      const t3 = performance.now();
      host.update(dt, t);
      rooms.update(dt, t);
      sun.update(dt, p);
      mats.night(sun.night);
      citadel?.night(sun.night);
      citadel?.update(dt, t, p);
      const t4 = performance.now();
      last.land = t1 - t0; last.scenery = t2 - t1; last.art = t3 - t2; last.host = t4 - t3;
    },
    afterPlayer(dt, t, reduced) { // (the fight, right after you move)
      const t0 = performance.now();
      rescue(dt);
      host.afterPlayer(dt, t, reduced);
      last.fight = performance.now() - t0;
    },
    /** The last frame's ms in each of the land's parts (a long frame's culprit, if it was the land's). */
    last,
    escape: () => rooms.escape() || host.escape(),
    /** The land's numbers (tests and the console): its ground, scenery and art. */
    stats: () => ({ land: land.stats(), scenery: scenery.stats(), art: art.info() }),
    dispose() {
      rooms.dispose();
      host.dispose();
      map.dispose();
      art.dispose?.();
      citadel?.dispose();
      build.kits.dispose(), mats.dispose();
      scenery.dispose();
      land.dispose();
      look.dispose();
      sun.dispose();
    },
  };
}
