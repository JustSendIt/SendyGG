// A picture drawn with fewer dots than the screen has is blown up by the browser, and that blurs it. The grade (the last thing
// done to every picture: meta/engine.js, engine/cinema.js) gives it its edges back before it goes: each dot is held against the
// four around it, and what differs a little is made to differ a little more, never past the darkest and the lightest of them,
// so nothing gets a halo. At the screen's own dots it does nothing, and costs nothing.
//
// CRISP: the shader's part. It asks a function `vec3 seen(vec2 uv)`, the finished color (0 to 1, plain light) there.
export const CRISP = /* glsl */ `
uniform float uSharp; uniform vec2 uPx;
vec3 crisp(vec2 uv) {
  vec3 c = seen(uv);
  if (uSharp <= 0.0) return c;
  vec3 n = seen(uv + vec2(0.0, uPx.y)), s = seen(uv - vec2(0.0, uPx.y)), e = seen(uv + vec2(uPx.x, 0.0)), w = seen(uv - vec2(uPx.x, 0.0));
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  vec3 k = -mix(0.08, 0.2, uSharp) * sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-4)), 0.0, 1.0));
  return clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0);
}`;
/** How much of it a picture takes with this share (0–1) of the screen's own dots, each way. */
export const sharpFor = (share) => (share >= 0.97 ? 0 : Math.min(1, (1 - share) * 2));
