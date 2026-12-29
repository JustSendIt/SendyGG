// The sky over Sendy's Universe, put together (UNIVERSE.md §4 "The sky and space"): the real sun on
// the player's own clock (daynight.js, sun.js), the mountain ranges (mountains.js), space and the Send
// Moon and the stars of space (space.js), the sky race (rings.js, skyboard.js), the launch pads
// (pads.js) and the clouds you bounce on (clouds.js), all from public/meta/sky.json (shared with the server). world.js calls installSky once the
// world is mounted and sky.update(dt, t, reduced) every frame, before the key light snaps to you; a
// failure here never stops the world (world.js drops the sky and plays on under the old night).
import * as funProgress from "./fun/progress.js";
import { createClouds } from "./clouds.js";
import { createDayNight } from "./daynight.js";
let Zen = null; // the score hears the sun (engine/zen.js: night turns its modes and brings the crickets)
import("../engine/zen.js").then((m) => (Zen = m.Zen)).catch(() => {});
let zenSun = 0;
import { buildRanges } from "./mountains.js";
import { createPads } from "./pads.js";
import { createRings } from "./rings.js";
import { createSpace } from "./space.js";
import { installWeather } from "./weather/index.js";
import { skyFor } from "./twins.js";
import { breath } from "../engine/breath.js";

let skyDoc = null;
/** sky.json with its lookups (the same maths as game/meta/rings.mjs skyOf). */
export async function loadSky(layout = window.meta?.layout) {
  if (skyDoc) return skyDoc;
  const doc = await skyFor(layout, await fetch("/meta/sky.json", { cache: "no-store" }).then((r) => r.json())); // (Sendy Universe: its pads at their twins, twins.js)
  const [bx0, bz0, bx1, bz1] = doc.bounds;
  const R = doc.reach;
  const excess = (x, z) => Math.max(bx0 - x, x - bx1, bz0 - z, z - bz1, 0);
  const floorAt = (x, z) => {
    const e = excess(x, z);
    return e <= R.margin ? -Infinity : R.from + (e - R.margin) / R.slope;
  };
  skyDoc = { doc, floorAt, center: [(bx0 + bx1) / 2, (bz0 + bz1) / 2] };
  return skyDoc;
}

/**
 * @param o.meta    the world's API (window.meta)
 * @param o.sky     sky.js buildSky()'s parts (its old dome and ring step aside)
 * @param o.lights  { hemi, key, fill, sunBack, keyOff, frame, fog } (fog: the air's, taken before the sea can swap in its own)
 * @param o.marks   the minimap's marks (hud3d.js), or null
 * @param o.progress meta/fun/progress.js (the stars live in its state)
 */
export async function installSky({ meta, sky: old, lights, marks = null, progress = funProgress, only = null }) {
  // only "daynight": a land (land/) takes the sun, the sky dome and its light, and none of the islands' sky (the ranges,
  // space and the Moon, the race ring, the pads, the clouds: all of them stand over the islands' map)
  const SKY_ONLY = only === "daynight";
  if (!document.querySelector('link[href="/css/meta-sky.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-sky.css" }));
  const sky = await loadSky(meta.layout);
  const { scene, camera, engine: eng } = meta;
  const layer = meta.host.querySelector(".meta-layer");
  let space = null;
  const dn = createDayNight({ scene, camera, eng, sky: old, lights, moon: () => space?.center ?? null, groundAt: (x, z) => meta.mountainAt?.(x, z) ?? 0 });
  if (old?.mountains) old.mountains.visible = false; // the old wireframe ring steps aside
  const ranges = SKY_ONLY ? null : await buildRanges(scene, { center: sky.center, tier: eng.tier, floorAt: sky.floorAt, doc: sky.doc });
  await breath(); // (a picture in between: engine/breath.js)
  space = SKY_ONLY ? null : createSpace({ meta, sky, dn, progress });
  const rings = SKY_ONLY ? null : createRings({ meta, sky, layer, marks });
  const pads = SKY_ONLY ? null : createPads({ meta, sky, layer, marks });
  // the clouds: a failure here leaves a clear sky, never no sky
  let clouds = null;
  try {
    if (!SKY_ONLY) clouds = createClouds({ meta, sky, dn });
  } catch (e) {
    console.error("the clouds could not start", e);
  }
  // the player's own weather (weather/index.js): the real weather where they play, on these clouds and this sky; a
  // failure leaves the sky as it was. Lands and ?weather=0 have none (and so no bounce quirks in a land's games).
  let weather = null;
  try {
    if (!SKY_ONLY && new URLSearchParams(location.search).get("weather") !== "0") weather = installWeather({ meta, sky, dn, clouds });
  } catch (e) {
    console.error("the weather could not start", e);
  }
  const offMsg = meta.bus.on("worldMsg", (m) => {
    rings?.onMsg(m);
    pads?.onMsg(m);
  });
  // the altimeter: how high you are, once you're up in the air
  const alt = document.createElement("div");
  alt.className = "sky-alt";
  alt.setAttribute("aria-hidden", "true");
  layer.append(alt);
  let altAt = 0, altTxt = "", tierAt = 0;

  const api = {
    dn,
    ranges,
    space,
    rings,
    pads,
    sky,
    get clouds() {
      return clouds;
    },
    update(dt, t, reduced) {
      // the sea (ocean.js) owns the water now: the old grid-sea plane under its seabed only costs fill
      if (meta.ocean && old?.sea?.visible) old.sea.visible = false;
      dn.update(dt, t);
      if ((zenSun -= dt) <= 0) {
        zenSun = 2;
        Zen?.setDaylight(dn.state.day);
      }
      ranges?.update(dn.state, camera);
      space?.update(dt, t, reduced);
      pads?.update(dt, t, reduced);
      rings?.update(dt, t, reduced);
      if (clouds) {
        try {
          clouds.update(dt, t, reduced);
        } catch (e) {
          console.error("the clouds stopped", e);
          clouds.dispose();
          clouds = meta.clouds = null;
        }
      }
      if (weather) {
        try {
          weather.update(dt, t, reduced);
        } catch (e) {
          console.error("the weather stopped", e);
          weather.dispose();
          weather = meta.weather = null;
        }
      }
      if (t - altAt > 0.2) {
        altAt = t;
        const y = meta.player.pos.y - (meta.altBase?.(meta.player.pos.x, meta.player.pos.z) ?? 0); // (a land's hills: how high over its ground)
        const txt = y > 40 ? `${y >= 1000 ? `${(y / 1000).toFixed(2)} km` : `${Math.round(y)} m`} up${space?.inClub() ? " · the Holo Moon" : space?.onMoon() ? " · the Send Moon" : space?.inSpace ? " · space" : ""}` : "";
        if (txt !== altTxt) {
          altTxt = txt;
          alt.textContent = txt;
          alt.classList.toggle("on", Boolean(txt));
        }
      }
      if (t - tierAt > 1) {
        tierAt = t;
        void ranges?.setTier(eng.tier);
      }
    },
    dispose() {
      offMsg();
      alt.remove();
      for (const p of [weather, space, rings, pads, clouds]) p?.dispose?.();
    },
    /** On the Moon's top (space.js): the HUD's region is the Moon (region.js). */
    onMoon: () => space?.onMoon() ?? false,
    /** In the club inside it: the HUD's region is the Holo Moon. */
    inClub: () => space?.inClub() ?? false,
  };
  meta.daynight = dn;
  meta.space = space;
  meta.rings = rings;
  meta.pads = pads;
  meta.clouds = clouds;
  meta.weather = weather;
  return api;
}
