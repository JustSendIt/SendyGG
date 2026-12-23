// The Send Skate Park as a land of the Universe (land mode, world.js `setLand`): /skate. One open park 600 m a side
// (skate/park.js PARKS.land): the street plaza with its stairs, ledges and rails, the Mega Ramp's tower and its gap, the
// vert ramp, the big bowl, the mini ramp, Big Air and the rail garden, on concrete poured through lawns, all inside a
// fence with the stands and the city round it (skate/setting.js). You come in on your
// board at the plaza; on foot the park's surfaces are your ground (skate/ground.js). Its install (skate/install.js)
// draws it and runs it: the ride, the drop-in spots, the board's look, the session and the others in it.
import { LAND_SIZE, PARKS, buildPark } from "../skate/park.js";
import { hookPark } from "../skate/ground.js";
import { landLayout } from "./layout.js";
import { pin } from "../../helpers.js";

export const WORD = "skate";
let built = null;
/** The land's park (built once a page: the same one the install and the colliders use). */
export const landPark = () => (built ??= buildPark(PARKS.land));

/** Where you come in: the plaza's spot, on your board. */
export function arrivalOf(park = landPark()) {
  const sp = park.spots.find((s) => s.id === "plaza") ?? park.spots[0];
  return { x: sp.x, z: sp.z, y: sp.y, ry: sp.ry };
}

/** On foot the fence holds you too, however high you jump. */
const insideFence = ([x0, z0, x1, z1], m = 0.5) => ({
  holdLine(p, v) {
    const x = pin(p.x, x0 + m, x1 - m), z = pin(p.z, z0 + m, z1 - m), hit = x !== p.x || z !== p.z;
    if (x !== p.x) v.x = 0;
    if (z !== p.z) v.z = 0;
    (p.x = x), (p.z = z);
    return hit;
  },
  holdTop: () => false,
});

export async function landSpec() {
  const [W, H] = LAND_SIZE;
  const park = landPark();
  const spawn = arrivalOf(park);
  const regions = { skate: { name: "Send Skate Park", color: "#9ee81f", music: "battle", top: null } };
  const layout = Object.assign(
    landLayout({
      size: [W, H],
      regionAt: () => "skate",
      ground: () => true,
      regions,
      spawn: { x: spawn.x, z: spawn.z, ry: spawn.ry },
      // beside the plaza: the way home
      portals: [{ id: "universe", x: spawn.x - 14, z: spawn.z + 8, ry: Math.PI, href: "/world", label: "Sendy Universe" }],
    }),
    // no flight in a skate park; you come in at the plaza, even after a reload
    { noFly: true, arrival: { ...spawn, door: true } },
  );
  layout.terrain = true; // (the park's surfaces are the ground: skate/ground.js, the bowl below 0 too)
  const F = park.fence;
  layout.safeAt = (x, z) => x > F[0] + 1 && z > F[1] + 1 && x < F[2] - 1 && z < F[3] - 1;
  layout.nearestSafe = () => [spawn.x, spawn.z];
  const spec = {
    id: WORD,
    name: "Send Skate Park",
    word: WORD,
    park,
    layout,
    colliders(c) {
      hookPark(c, park, { below: () => 0 });
    },
    sky: false, // (its install lights it: skate/setting.js)
    edge: insideFence(park.fence),
    install: async (o) => (await import("../skate/install.js")).install({ ...o, spec }),
  };
  return spec;
}
