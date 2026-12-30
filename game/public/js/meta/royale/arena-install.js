// Send Royale Arenas' land in the page (land/arenas.js's install): the map (arena3d.js), its light (arena-light.js: the
// map's own hour, whatever the clock says) and the match (arena-game.js).
import { breath, inSteps } from "../../engine/breath.js";
import { arenaSteps } from "./arena3d.js";
import { createArenaLight } from "./arena-light.js";
import { createArenaGame } from "./arena-game.js";
import { Menu } from "../menu.js";
import { lightChip } from "../../vr/see.js";

export async function install({ meta, spec, hud, layer, lights, sky }) {
  const { scene } = meta;
  const phone = lightChip();
  const { map } = spec;
  const light = createArenaLight({ meta, lights, sky, map, phone });
  const arena = await inSteps(arenaSteps({ scene, map, phone, tier: meta.engine?.tier ?? 3, light }));
  await breath();
  const game = createArenaGame({ meta, hud, layer, map });
  meta.arenas = { map, arena, light, game, spec };
  Menu.setLand({
    id: "arenas",
    name: "Send Royale Arenas",
    icon: "🎯",
    accent: "#e2b65a",
    entries: [
      { id: "royale", icon: "🪂", label: "Send Royale", sub: "The battle royale's lobby and island", open: () => location.assign("/royale") },
      { id: "leave", icon: "⟵", label: "Sendy Universe", sub: "Leave Send Royale Arenas", open: () => location.assign("/world") },
    ],
  });
  return {
    afterPlayer: (dt) => game.afterPlayer(dt), // (your look, before the camera moves: feel.js)
    update(dt, t) {
      light.update(dt, meta.player.pos);
      arena.update(dt, t, meta.player.pos);
      game.update(dt, t);
    },
    escape: () => game.escape(),
    map: () => game.map(),
    stats: () => arena.stats(),
    dispose() {
      Menu.setLand(null);
      game.dispose();
      arena.dispose();
      light.dispose();
    },
  };
}
