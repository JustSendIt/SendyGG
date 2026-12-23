// The player's graphics settings (Settings → Graphics, engine/hud.js): the quality level (auto, or a pinned engine
// tier: engine.js setQuality) and the render distance. The distance is one scale, `VIEW.k`, on every system's own draw
// distances: the landmarks and props (world.js), the trees, grass and flowers (props.js, trees.js, flora.js), the
// mountains' forests (ski/forest.js) and the other players' full detail (lod.js LOD). The air's fog thickens or thins
// with it (daynight.js), so the edge of what's drawn fades into the haze rather than popping.
//
//   applyGraphics(engine, settings, LOD)   at the world's start and on every change (the "meta:graphics" event);
//                                          LOD is lod.js's (passed in: this file imports nothing, for the tests)
//   setAutoLook({ grass, dist })          the auto lag handler's step (perf.js LADDER, from engine.js onLook): the
//                                          share of the grass's reach drawn (VIEW.grass) and a scale on the render
//                                          distance (VIEW.auto, inside VIEW.k); 1 and 1 at the full picture

export const LEVELS = ["auto", "low", "medium", "high", "ultra"];
/** Render distances: the scale on every draw distance (high is the game's own). */
export const DIST = { low: 0.5, medium: 0.75, high: 1, ultra: 1.6 };
export const VIEW = { level: "auto", dist: "high", k: 1, auto: 1, grass: 1 };

let LOD0 = null, LODnow = null;
/** Sets the render distance by name (an unknown name is high); with lod.js's LOD, other players' detail with it. */
export function setDistance(name, LOD = null) {
  VIEW.dist = name in DIST ? name : "high";
  VIEW.k = DIST[VIEW.dist] * VIEW.auto;
  LOD ??= LODnow;
  if (LOD) {
    LODnow = LOD;
    // other players: full detail out to here, the light stand-in past it (never under 12 m)
    LOD0 ??= { far: LOD.far, near: LOD.near };
    LOD.far = Math.max(12, Math.round(LOD0.far * VIEW.k));
    LOD.near = Math.max(9, Math.round(LOD0.near * VIEW.k));
  }
  return VIEW.k;
}

/** The auto lag handler's step: { grass, dist } (perf.js LADDER); a pinned level passes the full picture (1, 1). */
export function setAutoLook({ grass = 1, dist = 1 } = {}) {
  VIEW.grass = grass;
  if (dist === VIEW.auto) return VIEW.k;
  VIEW.auto = dist;
  return setDistance(VIEW.dist);
}

/** Applies the saved settings ({ gfx, dist }) to the engine and the draw distances. */
export function applyGraphics(engine, settings = {}, LOD = null) {
  VIEW.level = LEVELS.includes(settings.gfx) ? settings.gfx : "auto";
  engine?.setQuality?.(VIEW.level);
  setDistance(settings.dist, LOD);
  return { ...VIEW };
}
