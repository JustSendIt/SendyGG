// Send Royale Arenas in the shared look (UNIVERSE.md §4 "One look for every core game"): each map's own hour
// (engine/cinema.js; ?mood= picks another), its air (heat over the sand, rain in the yard, snow glare), its lamps after
// dark, and what falls from its sky.
//   const L = createArenaLight({ meta, lights, sky, map })   L.update(dt, focus)   L.night 0 … 1   L.dispose()
import * as THREE from "three";
import { createCinema } from "../../engine/cinema.js";

const WARM = "#8b7a62";
/** Each hour: the mood it starts from and what it changes ([bearing, height, color, strength] of the sun; what the ground throws back). */
const HOURS = {
  dawn: { mood: "golden", night: 0.15, patch: { sun: [-66, 24, "#ffd3a6", 3.9], zenith: "#4a78b4", horizon: "#f6c9a0", glow: "#ffa767", cover: 0.42, lit: "#ffe2c4", shade: "#8d86a4", ground: "#77736a", hemi: ["#d5dcf2", "#80766a", 0.62], fog: "#ecc9a8" } },
  morning: { mood: "day", night: 0, patch: { sun: [-58, 34, "#fff0d8", 3.4], hemi: ["#d3e6ff", "#7f7c68", 0.62], ground: "#6d7060" } },
  noon: { mood: "day", night: 0, patch: { sun: [-46, 58, "#fff3dc", 3.8], hemi: ["#cfe4ff", WARM, 0.66], ground: WARM } },
  afternoon: { mood: "golden", night: 0, patch: { sun: [-52, 40, "#ffe6c2", 3.6], hemi: ["#dbe7fb", "#7d7259", 0.62], ground: "#746c56" } },
  dusk: { mood: "sunset", night: 0.7, patch: { sun: [-62, 21, "#ffc08a", 3.8], hemi: ["#c3c9ee", "#6e6058", 0.6], ground: "#5d5751" } },
  night: { mood: "night", night: 1, patch: { ground: "#34383c", hemi: ["#bcd0ea", "#4a4d50", 0.9] } },
};
/** What a map changes in its hour, and its fog [from, to]. */
const PLACE = {
  market: { fog: [140, 1500], patch: { horizon: "#dcdcc8", fog: "#e2d5b6", cover: 0.3 } },
  station: { fog: [90, 1500], patch: { sun: [-60, 26, "#fff1df", 3.1], hemi: ["#cfe0fb", "#c3d2e6", 0.62], ground: "#c9d6e6", horizon: "#c4dcee", zenith: "#2a66b0", fog: "#cfdfee", exposure: 1.0 } },
  temple: { fog: [30, 620], patch: { ground: "#4e5c39", hemi: ["#dbe8e4", "#5d6a42", 0.7], fog: "#c3cfae", horizon: "#d8dfc0" } },
  railyard: { fog: [24, 420], wet: 1, patch: { sun: [-62, 32, "#c9cfe0", 1.05], zenith: "#3a4658", horizon: "#8f93a2", glow: "#c98d68", cover: 0.97, lit: "#8b91a3", shade: "#4d5567", ground: "#4c4c4e", hemi: ["#aab6d2", "#57565a", 1.0], fog: "#737a8b", exposure: 1.12 } },
  port: { fog: [150, 1900], patch: { fog: "#d9a78c" } },
  suburb: { fog: [160, 1700], patch: { ground: "#66704c" } },
  tower: { fog: [160, 1900], patch: { sun: [-52, 62, "#fff2de", 2.7], hemi: ["#f4f6fb", "#d8d3c8", 1.15], ground: "#a8a39a", fog: "#cfdbe6" } },
  subway: { mood: "arena", fog: [40, 260], patch: { sun: [-18, 74, "#fff0da", 2.1], hemi: ["#f1f4f2", "#cfc9bc", 1.05], ground: "#8f8a80", fog: "#262c29", exposure: 1.0, strip: "#4a4a44" } },
};

const h01 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Rain (streaks) or snow (flakes) falling round the camera, wrapped in a box that follows it: drawn by its shader, nothing to do a frame but the clock. */
function falling(kind, n) {
  const snow = kind === "snow", BX = snow ? 34 : 38, BY = snow ? 18 : 20, g = new THREE.BufferGeometry(), seed = new Float32Array(n * 2 * 3), end = new Float32Array(n * 2);
  for (let i = 0; i < n * 2; i++) { const k = i >> 1; seed.set([h01(k, 1) * BX, h01(k, 2) * BY, h01(k, 3) * BX], i * 3), (end[i] = i & 1); }
  g.setAttribute("position", new THREE.BufferAttribute(seed, 3)), g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
  const U = { uT: { value: 0 }, uEye: { value: new THREE.Vector3() } };
  const m = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, name: `arena-${kind}`,
    vertexShader: `attribute float aEnd; uniform float uT; uniform vec3 uEye; varying float vA;
      const vec3 B = vec3(${BX.toFixed(1)}, ${BY.toFixed(1)}, ${BX.toFixed(1)});
      void main() {
        vec3 o = uEye - B * 0.5, p = position; float k = fract(position.x * 7.31);
        p += ${snow ? "vec3(sin(uT * 0.7 + position.y * 3.0) * 0.5 + uT * 0.9, -uT * (0.8 + 0.5 * k), cos(uT * 0.6 + position.x * 3.0) * 0.4 + uT * 0.3)" : "vec3(uT * 1.6, -uT * (17.0 + 5.0 * k), uT * 0.7)"};
        p = o + mod(p - o, B);
        ${snow ? "" : "p += aEnd * vec3(-0.05, 0.62, -0.022);"}
        vec3 d = p - uEye; vA = (1.0 - smoothstep(0.32, 0.5, max(abs(d.x), abs(d.z)) / B.x)) * smoothstep(0.6, 2.0, length(d));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        ${snow ? "gl_PointSize = clamp((26.0 + 30.0 * k) / gl_Position.w, 1.5, 9.0);" : ""}
      }`,
    fragmentShader: `varying float vA; void main() { ${snow ? "float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), 0.75 * vA * smoothstep(0.5, 0.15, r));" : "gl_FragColor = vec4(vec3(0.68, 0.75, 0.86), 0.26 * vA);"} }`,
  });
  const o = snow ? new THREE.Points(g, m) : new THREE.LineSegments(g, m);
  o.frustumCulled = false, (o.renderOrder = 4);
  return { o, update(t, eye) { (U.uT.value = t % 4096), U.uEye.value.copy(eye); }, dispose() { g.dispose(), m.dispose(); } };
}

export function createArenaLight({ meta, lights, sky, map, phone = false }) {
  for (const l of Object.values(lights ?? {})) (l.visible = false), (l.castShadow = false);
  for (const o of Object.values(sky ?? {})) if (o?.isObject3D) o.visible = false;
  meta.lamplit = true; // (its own light, whatever the hour: no aura)
  const E = meta.engine, look = map.look ?? {}, H = HOURS[look.time] ?? HOURS.noon, P = PLACE[map.id] ?? {}, want = new URLSearchParams(location.search).get("mood"), picked = ["day", "golden", "sunset", "night"].includes(want) && P.mood !== "arena";
  const mood = picked ? want : P.mood ?? H.mood, night = picked ? { night: 1, sunset: 0.6 }[want] ?? 0 : P.mood === "arena" ? 0 : H.night;
  const light = createCinema(E, { mood, patch: picked ? { ground: WARM } : { ...H.patch, ...P.patch }, at: map.center, reach: 64 });
  const cam = E.camera;
  if (cam.far < 9000) (cam.far = 9000), cam.updateProjectionMatrix(); // (the country beyond, to its haze)
  const [f0, f1] = P.fog ?? [180, 1800];
  if (E.scene.fog) (E.scene.fog.near = f0), (E.scene.fog.far = f1);
  const fall = look.rain ? falling("rain", phone ? 700 : 2200) : map.id === "station" ? falling("snow", phone ? 260 : 700) : null;
  if (fall) E.scene.add(fall.o);
  let t = 0;
  return {
    light, night, wet: P.wet ?? 0,
    update(dt, focus) { t += dt, light.update(dt, focus), fall?.update(t, cam.position); },
    dispose() { fall && (E.scene.remove(fall.o), fall.dispose()), light.dispose(); },
  };
}
