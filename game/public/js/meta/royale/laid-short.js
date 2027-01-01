// What people laid on the island, as setting.js draws it (LAID), worked out shorter for a headset's own chip: nothing of it
// where nobody laid anything, only the kind that lies there where somebody did, and its spots, mends and weeds from the
// three looks at the picture of throws that the open country has taken already (engine/land.js COUNTRY: wide, part, small).
import { dull } from "../../engine/thrown.js";
import { PLAZA, STREET } from "./map.js";
import { PITCH, REACH, RING } from "./streets.js";

const T = dull("Asphalt031"), C = dull("Concrete034"), G = dull("Gravel043");
export const LAID_SHORT = /* glsl */ `
      {
        vec4 K = texture2D(uPlan, vG.xz / uPlanM); float rd = (K.r - 0.5) * ${REACH.ROAD}.0, pl = (K.g - 0.5) * ${REACH.YARD}.0, aa = max(px, 0.02);
        if (rd < 2.4 + aa || pl > -3.2 - aa) {
        float bd = K.b * 16.0, kind = floor(K.a * 3.1875 + 0.5), ragged = kind < 1.5 ? 0.0 : kind < 2.5 ? 0.9 : 3.0, e0 = pl + (gFine + mid - 1.0) * ragged, inn = kind < 1.5 ? smoothstep(-aa, aa, pl) : smoothstep(-0.18 * ragged - aa, 0.18 * ragged + aa, e0), n3 = smoothstep(0.05, 0.012, px);
        vec3 cl = vec3(1e4, 0.0, 0.0); float street = 0.0; // (in a city: how far from its middle, along its streets, across them)
        if (kind < 1.5) for (int i = 0; i < 2; i++) { vec2 dc = q - uCity[i].xy; float l = length(dc); if (l < uCity[i].w + ${RING}.0) { cl = vec3(l, dc.x * uCityT[i].x + dc.y * uCityT[i].y, dc.y * uCityT[i].x - dc.x * uCityT[i].y); street = mod(cl.z + uCity[i].w + ${PITCH / 2 - STREET / 2}.0, ${PITCH}.0) - ${PITCH / 2}.0; } }
        if (inn > 0.001) {
          vec3 y; float yh = 0.0;
          if (kind < 1.5) { // a city: slabs 1.5 m square round every block, a curb along its streets, the plaza's rings of stone
            vec3 slab = vec3(0.5, 0.49, 0.465) * nearBy(uC, q * 0.4, ${C}, gNear * 0.9); vec2 s = q / 1.5, id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x, f.y) * 1.5, tone = h21(mod(id, 97.0) + 5.0);
            if (cl.x < ${PLAZA}.0) { float ring = floor(cl.x / 1.6), n = max(floor(ring * 6.2832), 1.0), w = fract(atan(cl.z, cl.y) / 6.2831853 + 0.5 + 0.37 * ring) * n; f = vec2(0.5 - abs(fract(w) - 0.5), 0.5 - abs(fract(cl.x / 1.6) - 0.5)); d = min(f.x, f.y) * 1.6; tone = h21(vec2(floor(w), ring)) * 0.7 + 0.3; slab *= mod(ring, 5.0) < 0.5 ? 0.42 : mod(ring, 5.0) < 1.5 ? 1.0 : 1.22; }
            float joint = (1.0 - smoothstep(0.008, 0.012 + aa, d)) * smoothstep(0.35, 0.05, px);
            y = slab * (0.86 + 0.24 * tone) * (1.0 - 0.5 * joint) * (0.86 + 0.28 * part.b);
            float curb = 1.0 - smoothstep(0.3 - aa, 0.3 + aa, rd); y = mix(y, vec3(0.6, 0.59, 0.56) * (0.9 + 0.2 * gFine) * (1.0 - 0.4 * (1.0 - smoothstep(0.01, 0.02 + aa, abs(fract((cl.y + cl.z) / 2.4) - 0.5) * 2.4)) * k2), curb);
          } else if (kind < 2.5) { // a town: setts laid in courses, flagstones before the doors
            vec3 rough = nearBy(uC, q * 0.7, ${C}, gNear * 0.7); float walk = 1.0 - smoothstep(2.3 - aa, 2.3 + aa, bd);
            vec2 s = (TURN * q) / vec2(0.34, 0.21); s.x += 0.5 * mod(floor(s.y), 2.0); vec2 id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x * 0.34, f.y * 0.21), show = smoothstep(0.075, 0.02, px), joint = (1.0 - smoothstep(0.012, 0.03 + px, d)) * show;
            y = mix(vec3(0.33, 0.29, 0.25), vec3(0.47, 0.41, 0.34), mix(0.5, h21(mod(id, 211.0) + 3.0), show)) * rough * (0.8 + 0.4 * part.b); y *= 1.0 - mix(0.2, 0.62 * joint, show);
            if (walk > 0.001) { vec2 g = q / vec2(1.1, 0.75); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 gi = floor(g), gf = 0.5 - abs(fract(g) - 0.5); float gd = min(gf.x * 1.1, gf.y * 0.75), j2 = (1.0 - smoothstep(0.01, 0.014 + aa, gd)) * smoothstep(0.3, 0.05, px);
              y = mix(y, vec3(0.51, 0.4655, 0.39) * rough * (0.84 + 0.28 * h21(mod(gi, 89.0) + 2.0)) * (1.0 - 0.5 * j2), walk); }
          } else { // a yard: rolled gravel, worn earth, weeds coming through
            y = vec3(0.4, 0.37, 0.32) * nearBy(uG, q * 0.55, ${G}, gNear) * (0.74 + 0.5 * part.r); y = mix(y, cB * (0.8 + 0.4 * gFine), smoothstep(0.5, 0.66, part.g) * 0.7);
            y = mix(y, c, smoothstep(0.62, 0.8, part.a * 0.75 + gFine * 0.25) * 0.85);
          }
          c = mix(c, y, inn); gBare *= 1.0 - inn; gRock *= 1.0 - inn; gLaid = inn;
        }
        // the road through it all: asphalt, a line down each edge, gravel thrown to its sides
        float e = rd + (gFine - 0.5) * (cl.x < 9e3 ? 0.03 : 0.35), on = 1.0 - smoothstep(-aa, aa, e), side = (1.0 - smoothstep(0.0, 1.5, e + (small.b - 0.5) * 1.5)) * (1.0 - inn);
        if (side > 0.004 && on < 0.996) c = mix(c, vec3(0.43, 0.4, 0.34) * nearBy(uG, q * 0.55, ${G}, gNear), side * 0.85);
        if (on > 0.001) {
          vec3 way = vec3(0.105, 0.108, 0.115) * nearBy(uT, q * 0.31, ${T}, gNear) * (0.82 + 0.4 * part.r) * (1.0 - 0.27 * smoothstep(0.58, 0.72, part.g)); // (mended here and there)
          way *= 1.0 + 0.16 * smoothstep(0.9, 0.2, abs(rd + 2.3)); float worn = smoothstep(0.3, 0.55, gFine + 0.3), thin = min(1.0, 0.15 / aa), paint = 0.0;
          if (cl.x > 9e3) paint = smoothstep(0.075 + aa, 0.075, abs(rd + 0.42)); // (a country road: a line down each edge)
          else {
            if (rd < -0.2 && abs(street) < 4.4 && cl.x > ${PLAZA + 1}.0) { // a city's street: its middle dashed, crossings striped, a manhole here and there
              float zeb = abs(mod(cl.y + 24.0, 96.0) - 48.0), zb = smoothstep(1.5 + aa, 1.5, zeb), man = floor(cl.y / 37.0), mh = length(vec2(cl.y - (man + 0.3 + 0.4 * h21(vec2(man, 7.0))) * 37.0, street - 1.9));
              paint = max(smoothstep(0.07 + aa, 0.07, abs(street)) * smoothstep(0.0, 0.05, 1.5 - abs(fract(cl.y / 6.0) * 6.0 - 3.0)) * (1.0 - smoothstep(3.4, 3.6, 5.6 - zeb)), zb * smoothstep(0.27 + aa, 0.27, abs(fract(street / 1.1) - 0.5) * 1.1) * step(abs(street), 3.9)); thin = mix(thin, 1.0, zb);
              if (mh < 0.5 + aa) { way = mix(way, vec3(0.055, 0.052, 0.05) * (1.0 + 0.9 * smoothstep(0.35, 0.65, abs(fract(mh * 11.0) - 0.5) * 2.0) * n3), smoothstep(0.36 + aa, 0.36, mh)); way *= 1.0 - 0.35 * smoothstep(0.06, 0.02, abs(mh - 0.4)) * n3; }
            }
            way *= 1.0 - 0.38 * smoothstep(-0.7, 0.0, rd); // (its gutter)
          }
          way = mix(way, vec3(0.75, 0.74, 0.68), paint * 0.82 * worn * thin);
          c = mix(c, way, on); gLaid = max(gLaid, on); gBare *= 1.0 - on; gRock *= 1.0 - on;
        }
        gTop *= 1.0 - gLaid; gWet *= 1.0 - gLaid;
        }
      }
      diffuseColor.rgb = c;`;
