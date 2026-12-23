// The Sendlands' light (engine/cinema.js, UNIVERSE.md §4 "One look for every core game"), on your own clock as the
// islands' is: a clear day, a long golden hour either side of it, a red dusk and dawn, and a night of moonlight you can
// find your way in. Each region leans it its own way after (realm/citadel/weather.js: its haze, its storms, the Noise).
//
//   const L = createSendlandsLight({ meta, lights, sky })
//   L.begin()               first thing each frame: the hour's own fog and lamps, for the weather to lean
//   L.update(dt, focus)     last: the sun's shadows round you, and the next hour when it comes
//   L.night                 0 … 1
// ?mood=day|golden|sunset|night holds one.
import * as THREE from "three";
import { createCinema } from "../../engine/cinema.js";
import { devicePlace, solarPosition } from "../sun.js";

const EARTH = "#8d8262"; // (what fields and roads throw back up)
const HOURS = {
  day: { night: 0, patch: { sun: [-48, 54, "#fff3df", 3.7], ground: "#7f8a5c", hemi: ["#d6e4f2", EARTH, 0.75], fog: "#c6d6de" } },
  golden: { night: 0, patch: { sun: [-58, 32, "#ffdfb0", 3.8], ground: EARTH, hemi: ["#dfe3ea", EARTH, 0.78], fog: "#ded9c6" } },
  sunset: { night: 0.45, patch: { sun: [-64, 22, "#ffbd86", 3.6], ground: "#6d6450", hemi: ["#cbc6d8", "#7a6a50", 0.7], fog: "#dcae92" } },
  night: { night: 1, patch: { sun: [-38, 50, "#bcd0f6", 1.35], horizon: "#1b3148", zenith: "#050b18", glow: "#27506a", ground: "#2c3630", hemi: ["#a4b8de", "#45503e", 0.85], fog: "#182838", exposure: 1.18 } },
};
/** The hour's name by how high the sun stands (degrees). */
export const hourAt = (alt) => (alt > 14 ? "day" : alt > 3 ? "golden" : alt > -5 ? "sunset" : "night");

export function createSendlandsLight({ meta, lights, sky }) {
  for (const l of Object.values(lights ?? {})) if (l?.isLight) (l.visible = false), (l.castShadow = false);
  for (const o of Object.values(sky ?? {})) if (o?.isObject3D) o.visible = false;
  meta.lamplit = true; // (its own light, whatever the hour: no ring of light round you)
  const E = meta.engine, cam = E.camera, held = new URLSearchParams(location.search).get("mood"), place = devicePlace();
  const now = () => (HOURS[held] ? held : hourAt((solarPosition(Date.now(), place.lat, place.lon).alt * 180) / Math.PI));
  if (cam.far < 14000) (cam.far = 14000), cam.updateProjectionMatrix();
  let hour = now(), next = 0;
  const light = createCinema(E, { mood: hour, patch: { ...HOURS[hour].patch, fall: [-0.2, -0.02] }, at: [meta.player.pos.x, meta.player.pos.z], reach: 78 });
  const sunny = new THREE.Color(), up = new THREE.Color(), down = new THREE.Color(), haze = new THREE.Color();
  const read = () => {
    const M = light.mood;
    sunny.set(M.sun[2]), up.set(M.hemi[0]), down.set(M.hemi[1]), haze.set(M.fog);
    meta.landSky = { sunDir: light.dir, horizon: new THREE.Color(M.horizon), zenith: new THREE.Color(M.zenith), day: 1 - HOURS[hour].night * 0.75, twilight: hour === "sunset" ? 1 : 0, night: HOURS[hour].night, keyDir: light.dir, keyCol: new THREE.Color(M.sun[2]).multiplyScalar(M.sun[3]) };
  };
  read();
  return {
    light,
    key: light.key,
    hemi: light.hemi,
    get hour() { return hour; },
    get night() { return HOURS[hour].night; },
    begin() {
      const M = light.mood;
      light.key.color.copy(sunny), (light.key.intensity = M.sun[3]);
      light.hemi.color.copy(up), light.hemi.groundColor.copy(down), (light.hemi.intensity = M.hemi[2]);
      E.scene.fog?.color.copy(haze);
    },
    update(dt, focus) {
      if ((next -= dt) <= 0) {
        next = 20;
        const h = now();
        if (h !== hour) (hour = h), light.setMood(h, { ...HOURS[h].patch, fall: [-0.2, -0.02] }), read();
      }
      light.update(dt, focus);
    },
    dispose: () => light.dispose(),
  };
}
