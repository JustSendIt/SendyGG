// The Send Colosseum's light (engine/cinema.js, "The look"): a high golden afternoon that reaches the sand through the open
// velarium, whatever the clock says; ?mood=day|sunset|night picks another.
//   const L = createLight({ meta, lights, sky })   L.update(dt, focus)   L.night 0 … 1   L.dispose()
import { createCinema } from "../../engine/cinema.js";
import { CENTER } from "./rules.js";

const SAND = "#a98a5c"; // (what the sand and the stone throw back up)
const HOURS = {
  golden: { night: 0, patch: { sun: [-58, 56, "#ffe3b8", 3.9], horizon: "#f1d9b4", zenith: "#3f7fc4", glow: "#ffd59a", cover: 0.4, ground: SAND, hemi: ["#f2e3cd", SAND, 1.15], fog: "#e6d3b0", exposure: 1.04 } },
  day: { night: 0, patch: { sun: [-46, 60, "#fff3dc", 3.8], ground: SAND, hemi: ["#ece4d8", SAND, 1.1] } },
  sunset: { night: 0.6, patch: { sun: [-70, 50, "#ffb880", 3.3], ground: "#6d5a48", hemi: ["#d9c6cf", "#8a6c50", 0.95] } },
  night: { night: 1, patch: { sun: [-40, 62, "#b9cdf2", 0.85], ground: "#4b4234", hemi: ["#a9bde2", "#5d4c38", 0.7] } },
};

export function createLight({ meta, lights, sky }) {
  for (const l of Object.values(lights ?? {})) if (l?.isLight) (l.visible = false), (l.castShadow = false);
  for (const o of Object.values(sky ?? {})) if (o?.isObject3D) o.visible = false;
  meta.lamplit = true; // (its own light, whatever the hour)
  const E = meta.engine, want = new URLSearchParams(location.search).get("mood"), mood = HOURS[want] ? want : "golden", H = HOURS[mood], cam = E.camera;
  const light = createCinema(E, { mood, patch: H.patch, at: [CENTER.x, CENTER.z], reach: 62 });
  if (cam.far < 9000) (cam.far = 9000), cam.updateProjectionMatrix();
  if (E.scene.fog) (E.scene.fog.near = 190), (E.scene.fog.far = mood === "night" ? 1500 : 3000);
  return { light, night: H.night, update: (dt, focus) => light.update(dt, focus), dispose: () => light.dispose() };
}
