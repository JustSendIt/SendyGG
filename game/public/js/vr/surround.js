// The loading screen in a headset: the place you're about to enter, in play, all round you, wherever you look (the owner,
// 2026-12-29: "a full 3d vr version where users can look around full 360 during the loading screen process watching the
// preview video as a full experience"). One film of it for each place, made in the place itself (tools/loading-clips/
// round.js): a still first, then the clip, round and round (meta/loading.js round(): which one, and when). It stands in
// the waiting room (lobby.js) in the deck's stead.
//
// It has depth: with every picture comes how far each thing in it is, and each eye finds its own way to it, so what's near
// stands out, and moves against what's behind it as you move your head. A picture is 3840 × 2160, or that shape smaller:
//
//     front  right  back        the four sides round you, 1280 × 1080 each, a quarter turn each way
//     left   up down  far       the sky and the ground, 800 × 1080; how far: the six again, 480 × 360 each, two in a row
//
// Within a side its dots are even in angle, not on a flat pane (the middle would be coarse), and it runs a little past its
// edges, so nothing of its neighbor in the frame bleeds in.
import * as THREE from "three";

/** What a film says for a thing 1 m off (tools/loading-clips/round.js): NEAR / its distance, so 0 is the sky. */
export const NEAR = 0.6;
/** How far your head may be from where the film was taken, m: farther, and the film's own place comes along. */
const LEAN = 0.22;
const FADE = 0.3; // s till a film that has just come stands there whole

export const FRAME = /* glsl */ `
const float QUARTER = 1.27323954; // 4 / PI
// a way → on its side, -1 … 1 across and down, and which: front, right, back, left, up, down
vec3 sideOf(vec3 d) {
  vec3 a = abs(d);
  if (a.y > a.x && a.y > a.z) return vec3(d.x, -d.z * sign(d.y), 0.0) / a.y + vec3(0.0, 0.0, d.y > 0.0 ? 4.0 : 5.0);
  if (a.x > a.z) return vec3(d.z * sign(d.x), -d.y, 0.0) / a.x + vec3(0.0, 0.0, d.x > 0.0 ? 1.0 : 3.0);
  return vec3(-d.x * sign(d.z), -d.y, 0.0) / a.z + vec3(0.0, 0.0, d.z > 0.0 ? 2.0 : 0.0);
}
vec2 inFrame(vec3 s) {
  vec2 q = atan(s.xy) * QUARTER;
  if (s.z < 3.5) return (vec2(mod(s.z, 3.0), step(2.5, s.z)) + 0.5 + q * vec2(0.49375, 0.4925925926)) * vec2(1.0 / 3.0, 0.5);
  return vec2(0.3333333333, 0.5) + (vec2(s.z - 4.0, 0.0) + 0.5 + q * vec2(0.49, 0.4925925926)) * vec2(0.2083333333, 0.5);
}
vec2 inFar(vec3 s) {
  vec2 q = atan(s.xy) * QUARTER;
  return vec2(0.75, 0.5) + (vec2(mod(s.z, 2.0), floor(s.z * 0.5)) + 0.5 + q * vec2(0.4916666667, 0.4888888889)) * vec2(0.125, 0.1666666667);
}`;

const VERTEX = "varying vec3 vAt; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }";
const FRAGMENT = `// its colors are a screen's already: no sRGBTransferOETF, nor any of the last lines draw.js gives a shader
uniform sampler2D map; uniform vec3 spot, before; uniform float here; varying vec3 vAt;
${FRAME}
float away(vec3 d) { return ${NEAR.toFixed(1)} / max(texture2D(map, inFar(sideOf(d))).g, 0.004); }
void main() {
  // (from this eye out: how far till it meets what's there, by what's seen from the film's own spot)
  vec3 v = normalize(vAt - cameraPosition), e = cameraPosition - spot;
  float b = dot(e, v), c = dot(e, e), t = away(v);
  for (int i = 0; i < 4; i++) { float r = away(normalize(e + v * t)); t = sqrt(max(b * b - c + r * r, 0.0)) - b; }
  gl_FragColor = vec4(mix(before, texture2D(map, inFrame(sideOf(normalize(e + v * t)))).rgb, here), 1.0);
}`;

const HEAD = new THREE.Vector3(), OFF = new THREE.Vector3();
/** A picture's texture as it is: a screen's colors, top row first, never smaller copies of it. */
const plain = (image) => Object.assign(new THREE.Texture(image), { flipY: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });

/**
 * What stands round you in the room. before: the color it comes out of. say(what): "film" as its first picture is there,
 * "clip" as it moves (session.js's report).
 */
export function createSurround({ before = "#1d6b43", say = () => {} } = {}) {
  const none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  none.needsUpdate = true;
  const uniforms = { map: { value: none }, spot: { value: new THREE.Vector3(0, 1.6, 0) }, before: { value: new THREE.Color().set(before).convertLinearToSRGB() }, here: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false, fog: false, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
  (mesh.name = "vr-surround"), (mesh.renderOrder = -10), (mesh.frustumCulled = false), (mesh.visible = false);
  let on = null; // { film, map, video, url, t, lost }

  /** The texture shown from now on, in the last one's stead. */
  function wear(me, map) {
    const old = me.map;
    (me.map = map), (uniforms.map.value = map), (mesh.visible = true);
    old?.dispose();
  }
  async function still(me) {
    const blob = await me.film.still(), pic = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    if (on !== me || me.map) return pic.close(); // (gone by now, or its clip was quicker)
    const map = plain(pic);
    map.needsUpdate = true;
    map.onUpdate = () => pic.close(); // (the chip has it)
    wear(me, map), say("film");
  }
  async function clip(me) {
    const blob = await me.film.clip();
    if (!blob || on !== me) return;
    const v = (me.video = document.createElement("video"));
    v.muted = v.defaultMuted = v.loop = v.playsInline = v.disableRemotePlayback = true;
    v.src = me.url = URL.createObjectURL(blob);
    v.play()?.catch(() => {}); // (the still stays)
  }
  function drop() {
    const me = on;
    (on = null), (mesh.visible = false), (uniforms.map.value = none), (uniforms.here.value = 0);
    if (!me) return;
    me.map?.dispose();
    if (!me.video) return;
    // (its decoder, too: the place itself needs the room)
    me.video.pause(), me.video.removeAttribute("src"), me.video.load(), URL.revokeObjectURL(me.url);
  }

  return {
    mesh,
    /** Where in the room it was taken. */
    spot: uniforms.spot.value,
    /** Its first picture is there. */
    get up() {
      return Boolean(on?.map);
    },
    /** There's none, and none on its way. */
    get none() {
      return !on || on.lost;
    },
    get stats() {
      return on && { name: on.film.name, up: Boolean(on.map), moves: on.t >= 0, t: on.video?.currentTime ?? 0, w: on.video?.videoWidth ?? 0 };
    },
    /** A place's film (meta/loading.js round()) from now on; null: none, and all it held is let go of. */
    show(film) {
      if (film === (on?.film ?? null)) return;
      drop();
      if (!film) return;
      const me = (on = { film, map: null, video: null, url: "", t: -1, lost: false });
      uniforms.spot.value.set(0, 1.6, 0); // (you stand in the middle of the room: lobby.js)
      still(me).catch(() => (me.lost = !me.map));
      clip(me).catch(() => {});
    },
    /** Each frame, your head in the room. (The headset's clock runs the page: a video's own word that it has a new picture never comes.) */
    update(dt, head) {
      const me = on, v = me?.video;
      if (!me) return;
      if (v && v.readyState > 1 && v.currentTime !== me.t) {
        if (me.t < 0) (v.width = v.videoWidth), (v.height = v.videoHeight), wear(me, plain(v)), say("clip");
        (me.t = v.currentTime), (me.map.needsUpdate = true);
      }
      if (!me.map) return;
      uniforms.here.value = Math.min(1, uniforms.here.value + dt / FADE);
      // (a step too far from where it was taken, and that place comes along: near things would come apart)
      const { value: spot } = uniforms.spot, off = OFF.subVectors(HEAD.copy(head), spot), d = off.length();
      if (d > LEAN) spot.addScaledVector(off, 1 - LEAN / d);
    },
    dispose() {
      drop();
      none.dispose(), mesh.geometry.dispose(), mesh.material.dispose();
    },
  };
}
