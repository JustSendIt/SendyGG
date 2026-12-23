// The Sendlands as a land of the Universe (land mode, world.js `setLand`), layout 2: 8.8 km of real ground at the
// Universe's own scale. Its layout (layout.js) has no flat island slab: its ground is a heightfield (realm/citadel/
// terrain.js, streamed: stream-land.js), hooked into the colliders here at mount (ground-core.js) so you stand on what's
// drawn, blocked ground (water, the gorge's chasm, the rifts, the edge) stops you as a wall would, and the camera stays
// out of the hills. Its install (sendlands-install.js) streams the ground and draws the rest. One unit is one metre, so
// the server's positions (game/meta/citadel.mjs) are the world's as they are.
import { landArea } from "/realm/citadel/land.js";
import { EDGE_PAST, LAND, regionAt, seaAt } from "/realm/citadel/geo.js";
import { heightAt, waterLevelAt } from "/realm/citadel/terrain.js";
import { P } from "../../state.js";
import { createLandGround, hookColliders } from "./ground-core.js";
import { landEdge, landLayout } from "./layout.js";
import { moveOldSpot } from "./sendlands-spot.js";

// each region's colour on the banner and the minimap (its trim)
const COLOR = {
  citadel: "#c8ff2e", meadows: "#7ae86a", lakes: "#4fd8ff", hashrock: "#b06aff", whisperwood: "#2fd39a", gorge: "#ff9a3a",
  spires: "#9fe0ff", dunes: "#ffd23a", ruins: "#ff5a7a", mire: "#6abf6a", peaks: "#ff6a3a", reef: "#3ab0ff", void: "#d46aff",
};
const ID = "sendlands";

/** A first-land spot (layout 1) moves once into layout 2: the Universe's save (P.lands.sendlands) and this device's copies. */
function moveOldSpots() {
  const mine = P.lands?.[ID];
  if (mine?.p && !(mine.layout >= 2)) P.lands = { ...P.lands, [ID]: moveOldSpot(mine) };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(`land.${ID}.pos.`)) continue;
      const rec = JSON.parse(localStorage.getItem(k) || "null"), moved = moveOldSpot(rec);
      if (moved !== rec) localStorage.setItem(k, JSON.stringify(moved));
    }
  } catch {}
}

export async function landSpec() {
  const [A, cat] = await Promise.all([landArea(), fetch("/meta/citadel-catalogue.json").then((r) => r.json())]);
  moveOldSpots();
  const [W, H] = LAND.size;
  const regions = Object.fromEntries(cat.regions.map((r) => [r.id, { name: r.name, color: COLOR[r.id] ?? "#c8ff2e", music: r.music, top: null }]));
  // the ground the physics stands on: the near chunks' grids as they stream in (stream-land.js fills it), the land's own
  // heightAt and walkAt meanwhile
  const ground = createLandGround({ heightAt, walkAt: A.walkAt, waterLevelAt, size: LAND.size });
  const portal = A.portal;
  const layout = landLayout({
    size: [W, H],
    regionAt,
    ground: (x, z) => ground.walkable(x, z),
    regions,
    spawn: { x: A.start.x, z: A.start.y, ry: Math.PI },
    // (on its ground: the Sendlands has hills, and a ring at 0 stood buried, out of sight and out of reach)
    portals: [{ id: "universe", x: portal.x, y: heightAt(portal.x, portal.y), z: portal.y, ry: 0, href: "/world", label: "Sendy Universe" }],
  });
  layout.terrain = true; // (no island slab: collide.js and player.js leave the ground to the heightfield)
  /** A safe spot to come back to after a fall: ground a hero may stand on, with no drop or water a step away. */
  layout.safeAt = (x, z) => ground.walkable(x, z) && ground.walkable(x + 1.5, z) && ground.walkable(x - 1.5, z) && ground.walkable(x, z + 1.5) && ground.walkable(x, z - 1.5);
  /** The nearest safe ground to (x, z) within `reach` m, or null. */
  layout.nearestSafe = (x, z, reach = 64) => ground.nearestWalkable(x, z, reach);
  return {
    id: ID,
    name: "The Sendlands",
    layout,
    ground,
    /** The land's ground in the colliders: the heightfield under everything, blocked ground as walls, the camera kept out. */
    colliders(c) {
      hookColliders(c, ground);
    },
    // the land's edge as the server draws it (geo.js blockedAt "edge": past the rim and its mountains, away from the sea)
    edge: landEdge([W, H], 1, { center: LAND.center, r: LAND.rimR + EDGE_PAST, open: (x, z) => seaAt(x, z) }),
    sky: false, // (its install lights it, on your own clock: sendlands-light.js)
    install: async (o) => (await import("./sendlands-install.js")).install({ ...o, A, cat, ground }),
  };
}
