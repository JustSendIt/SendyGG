// The cinematic games' own light on film (engine/cinema.js's grade), in GLSL: the lights rolled off, the darks left alone
// (a curve with a toe takes the red out of every deep green, and this is a green world). On its own here because a headset
// has it in every shader (vr/draw.js), where a screen has it once, over the finished picture.
export const FILM = /* glsl */ `
vec3 film(vec3 c, float light) {
  c *= light;
  float top = max(c.r, max(c.g, c.b)), knee = 0.72;
  if (top <= knee) return c;
  float d = 1.0 - knee, to = 1.0 - d * d / (top + d - knee);
  return mix(c * to / top, vec3(to), 1.0 - 1.0 / (0.16 * (top - to) + 1.0));
}
// warm in the lights, cool in the shades (l: how light it is), a little more contrast through the middle
vec3 warmed(vec3 c, float l) {
  c += (1.0 - l) * (1.0 - l) * vec3(-0.006, 0.0, 0.012) + l * l * vec3(0.014, 0.006, -0.012);
  return mix(c, c * c * (3.0 - 2.0 * c), 0.2);
}`;
