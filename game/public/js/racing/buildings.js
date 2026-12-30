// Send Racing's towns (UNIVERSE.md §4 "Send Racing"): buildings whose windows are drawn by the shader at their real size,
// set back into the wall with a room behind each (its walls, its curtains, its lamp on at night), over a photo's stone,
// brick, plaster or boards; and what stands out from a wall in real shape: cornices, balconies and their iron, shutters,
// dormers, chimneys, awnings, gables.
//   const B = createBuildings(night, rnd);  B.house({ x, y, z, w, d, h, yaw, sd }, "stone", tint);  B.finish(add)
import * as THREE from "three";
import { atOnce } from "../engine/breath.js";
import { scan, NOISE } from "../engine/land.js";
import { acc, std } from "./build.js";

// bay and floor (m), the window [width, height, sill], its reveal (m), the ground floor (m, 0: like the others), glazing
// bars [across, up], the wall's photo [scan, 1/m], how much of it shows, frames' color, lintels, shutters
const STYLES = {
  stone: { bay: 2.7, floor: 3.35, win: [1.25, 2.25, 0.35], deep: 0.24, gf: 4.5, bars: [2, 3], wall: ["Bricks084", 0.16], grain: 0.4, frame: "#e9e6de", surround: "#efe6d3", joints: 1 },
  chalet: { bay: 2.3, floor: 2.7, win: [1.05, 1.15, 0.85], deep: 0.14, gf: 2.8, bars: [2, 2], wall: ["Planks037A", 0.42], grain: 0.9, frame: "#f2ede0", surround: "#5b3a20", low: "#ece5d6" },
  white: { bay: 3.1, floor: 3.1, win: [1.0, 1.35, 0.9], deep: 0.3, gf: 0, bars: [2, 2], wall: ["Plaster002", 0.4], grain: 0.8, frame: "#2f6fae", surround: null, doors: 1 },
  canal: { bay: 1.95, floor: 3.2, win: [1.15, 1.95, 0.55], deep: 0.16, gf: 3.9, bars: [2, 3], wall: ["Bricks105", 0.62], grain: 1, frame: "#f4f1e8", surround: "#e9e1cf" },
  glass: { bay: 1.6, floor: 3.7, win: [1.5, 2.95, 0.72], deep: 0.05, gf: 5.4, bars: [1, 1], wall: ["Concrete034", 0.33], grain: 0.5, frame: "#15181d", surround: null, glassy: 1 },
};

function facade(style, night) {
  const S = STYLES[style], C = (h) => ({ value: new THREE.Color(h) });
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.86, ior: 1.85, vertexColors: true, envMapIntensity: 1 });
  m.name = `Facade ${style}`;
  m.defines = { ...m.defines, [style.toUpperCase()]: "" };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uA: { value: scan(S.wall[0]) }, uAn: { value: scan(S.wall[0], "n") }, uK: { value: new THREE.Vector4(S.wall[1], S.grain, S.deep, night) }, uC: { value: new THREE.Vector4(S.bay, S.floor, S.bars[0], S.bars[1]) },
      uWin: { value: new THREE.Vector3(...S.win) }, cF: C(S.frame), cSur: C(S.surround ?? "#ffffff"), cLow: C(S.low ?? "#ffffff"), uSur: { value: S.surround ? 1 : 0 },
    });
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aF; varying vec4 vF; varying vec2 vQ; varying vec3 vG, vNw;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvF = aF; vQ = uv; vG = (modelMatrix * vec4(position, 1.0)).xyz; vNw = mat3(modelMatrix) * normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec4 vF; varying vec2 vQ; varying vec3 vG, vNw; uniform sampler2D uA, uAn; uniform vec4 uK, uC; uniform vec3 uWin, cF, cSur, cLow; uniform float uSur;
      float fGlass, fH, fFar, fSeed; vec3 fGlow;\n${NOISE}
      float cut(float d, float w) { return smoothstep(w, -w, d); }
      #ifdef GLASS
      vec3 hueOf(float h) { return clamp(abs(fract(h + vec3(0.0, 0.33, 0.67)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      /* a shop at street level, w wide and hh tall: 0 a corner store, 1 a noodle bar, 2 an arcade, 3 a boutique, 4 shut for the night */
      vec3 shopAt(vec2 p, vec3 v, float w, float hh, float id, float kind) {
        float D = 5.5; vec3 o = vec3(p, 0.0), t = vec3((v.x > 0.0 ? w * 0.5 - o.x : -w * 0.5 - o.x) / (abs(v.x) < 1e-4 ? 1e-4 : v.x), (v.y > 0.0 ? hh - o.y : -o.y) / (abs(v.y) < 1e-4 ? 1e-4 : v.y), D / max(v.z, 0.05));
        float k = min(t.x, min(t.y, t.z)); vec3 h = o + v * k; bool wallHit = k != t.y;
        vec3 air = kind < 0.5 ? vec3(0.86, 0.97, 1.0) : kind < 1.5 ? vec3(1.0, 0.66, 0.34) : kind < 2.5 ? vec3(0.35, 0.62, 0.9) : vec3(1.0, 0.9, 0.76), c;
        if (k == t.y) {
          if (v.y > 0.0) { vec2 q = vec2(abs(fract(h.x / 2.1) - 0.5) * 2.1, abs(fract(h.z / 1.4) - 0.5) * 1.4); c = vec3(0.5) + (kind == 1.0 ? 0.6 : 3.2) * smoothstep(0.16, 0.1, q.x) * smoothstep(0.6, 0.5, q.y); }
          else { vec2 q = fract(h.xz * 1.6); c = (kind == 1.0 ? vec3(0.34, 0.22, 0.13) : vec3(0.5, 0.52, 0.52)) * (0.85 + 0.15 * step(0.04, min(q.x, q.y))) * (0.7 + 0.5 * n21(h.xz * 2.0)); }
        } else {
          float u = (k == t.x ? h.z : h.x) + id * 3.0;
          if (kind < 0.5) { // shelves of goods, a lit fridge along the back
            vec2 s = vec2(u * 5.0, h.y * 2.6), f = fract(s); float g = h21(floor(s) + id), on = step(h.y, 2.7) * step(0.16, f.y) * step(f.y, 0.5 + 0.42 * g) * step(0.08, f.x) * step(f.x, 0.72 + 0.24 * g);
            c = mix(vec3(0.42), 0.1 + 0.62 * hueOf(g * 7.0), on) * (0.5 + 0.5 * step(0.12, f.y)); if (k == t.z) c = mix(c, c * 1.5 + 0.1, step(0.06, fract(u * 0.9)));
          } else if (kind < 1.5) { // planks, a row of hung menus
            c = vec3(0.42, 0.25, 0.13) * (0.8 + 0.3 * h21(vec2(floor(u * 5.0), 1.0))); vec2 f = vec2(fract(u * 1.9) - 0.5, h.y - 2.25); c = mix(c, vec3(0.95, 0.9, 0.78), step(abs(f.x), 0.24) * step(abs(f.y), 0.36)); c = mix(c, vec3(0.15, 0.1, 0.08), step(abs(f.x), 0.05) * step(abs(f.y), 0.26) * step(0.35, fract(h.y * 7.0)));
          } else if (kind < 2.5) { // cabinets shoulder to shoulder, each with its screen
            vec2 f = vec2(fract(u * 1.15) - 0.5, h.y); float g = h21(vec2(floor(u * 1.15), id)); c = vec3(0.05, 0.06, 0.1); c = mix(c, hueOf(g * 5.0) * 0.35, step(abs(f.x), 0.42) * step(f.y, 1.95));
            float scr = step(abs(f.x), 0.32) * step(abs(f.y - 1.4), 0.26); c = mix(c, 2.4 * mix(vec3(0.62, 1.0, 0.1), vec3(0.1, 0.85, 1.0), step(0.5, g)) * (0.35 + 0.65 * step(0.5, h21(floor(vec2(u * 18.0, h.y * 16.0)) + g))), scr); c += 1.6 * hueOf(g * 5.0) * step(abs(f.x), 0.38) * step(abs(f.y - 1.84), 0.07);
          } else { // white walls, a rail of clothes, framed prints
            c = vec3(0.56, 0.53, 0.48) * (0.75 + 0.25 * smoothstep(0.0, 1.4, abs(h.y - 1.6))); float g = h21(vec2(floor(u * 9.0), id)); c = mix(c, (0.25 + 0.6 * hueOf(g * 3.0 + id)) * 0.8, step(abs(h.y - 1.15), 0.5) * step(0.22, g) * step(0.12, fract(u * 9.0))); vec2 f = vec2(fract(u * 0.55) - 0.5, h.y - 2.4); c = mix(c, vec3(0.62, 0.9, 0.1), step(abs(f.x), 0.2) * step(abs(f.y), 0.42));
          }
        }
        float far = k * v.z; c *= air * (1.15 - 0.1 * far);
        // in front of the walls: a counter, and a few customers (round ones)
        float kc = 2.7 / max(v.z, 0.05); vec3 q = o + v * kc; if (kind > 0.5 && kind < 1.5 && kc < k && q.y < 1.08) c = (q.y > 1.0 ? vec3(0.75, 0.5, 0.28) : vec3(0.3, 0.17, 0.09) * (0.8 + 0.3 * step(0.1, fract(q.x * 4.0)))) * air;
        for (int i = 0; i < 2; i++) { float g = h21(vec2(id * 5.0 + float(i), 9.0)), z = 1.1 + 1.2 * g, kk = z / max(v.z, 0.05); if (g < 0.25 || kk > k) continue; vec3 a = o + v * kk; vec2 e = a.xy - vec2((g * 2.6 - 1.5) * w * 0.32 + float(i) * 1.3, 0.62); float l = length(vec2(e.x / (0.44 * (1.0 - 0.62 * smoothstep(-0.05, 0.85, e.y))), e.y / (e.y > 0.0 ? 0.8 : 0.42)));
          if (l < 1.0) { // (a Sendling's drop shape, looking out or along the shelves)
            vec3 body = mix(vec3(0.42, 0.74, 0.1), vec3(0.1, 0.55, 0.62), step(0.62, g)) * (0.45 + 0.7 * smoothstep(-0.45, 0.7, e.y)) * (1.0 - 0.5 * l * l); float turn = (g - 0.6) * 0.3; vec2 f = vec2(abs(e.x - turn) - 0.13, e.y - 0.1);
            body = mix(body, vec3(0.95), step(length(f), 0.1)); body = mix(body, vec3(0.03), step(length(f - vec2(-0.02, 0.0)), 0.05)); body = mix(body, vec3(0.1, 0.02, 0.03), step(length(vec2((e.x - turn) * 0.6, e.y + 0.1)), 0.05) * step(e.y, -0.1));
            c = body * mix(vec3(1.0), air, 0.5); } }
        return c;
      }
      #endif
      /* the room behind the glass: what a look through it meets */
      vec3 roomAt(vec2 p, vec3 v, vec2 size, vec2 id, out float lamp) {
        float r = h21(id), r2 = h21(id + 17.0), D = 3.6; vec3 o = vec3(p, 0.0), t = vec3((v.x > 0.0 ? size.x * 0.5 - o.x : -size.x * 0.5 - o.x) / (abs(v.x) < 1e-4 ? 1e-4 : v.x), (v.y > 0.0 ? size.y - o.y : -o.y) / (abs(v.y) < 1e-4 ? 1e-4 : v.y), D / max(v.z, 0.05));
        float k = min(t.x, min(t.y, t.z)); vec3 h = o + v * k;
        vec3 c = mix(vec3(0.62, 0.55, 0.46), mix(vec3(0.5, 0.58, 0.6), vec3(0.72, 0.68, 0.6), r2), r);
        if (k == t.y) c = v.y > 0.0 ? vec3(0.8) : vec3(0.32, 0.22, 0.14);
        else if (k == t.z) { vec2 q = vec2(h.x / size.x + 0.5, h.y / size.y); c *= 0.85; float pic = step(abs(q.x - 0.3 - 0.4 * r2), 0.1) * step(abs(q.y - 0.58), 0.12); c = mix(c, vec3(0.2 + 0.5 * r, 0.3, 0.2 + 0.4 * r2), pic);
          c = mix(c, vec3(0.2, 0.14, 0.1), step(q.y, 0.28) * step(abs(q.x - 0.62), 0.26)); }
        lamp = 1.0 / (1.0 + 0.5 * dot(h - vec3(0.0, size.y * 0.86, D * 0.45), h - vec3(0.0, size.y * 0.86, D * 0.45)));
        return c;
      }`)
      .replace("#include <color_fragment>", `
      fSeed = floor(vF.z * 1024.0 + 0.5) / 1024.0; // (handed across a wall it's off by a hair from dot to dot, and a room's dice would fall another way in each)
      vec3 wall = vColor.rgb, N0 = normalize(vNw); vec2 m = vQ * vF.xy; fGlass = 0.0; fH = 0.0; fGlow = vec3(0.0);
      float px = max(fwidth(m.x), fwidth(m.y)); fFar = smoothstep(0.12, 0.75, px); float soft = px * 0.7 + 0.004;
      float g1 = n21(m * 0.35 + fSeed * 31.0), g2 = n21(m * 1.9 + fSeed * 7.0);
      vec3 base = wall * mix(vec3(1.0), grain(uA, m * uK.x, 0.0), uK.y * (1.0 - fFar * 0.6)) * (0.9 + 0.2 * g1);
      // rain's streaks under the ledges, grime at the foot
      base *= 1.0 - 0.16 * smoothstep(0.45, 0.9, n21(vec2(m.x * 2.6, m.y * 0.12) + fSeed * 9.0)) - 0.24 * smoothstep(1.4, 0.0, m.y + g2 * 0.6);
      if (abs(N0.y) < 0.5 && vF.y > 0.5) {
        float gf = vF.w, bays = max(1.0, floor(vF.x / uC.x + 0.3)), bw = vF.x / bays, fl = max(1.0, floor((vF.y - gf) / uC.y + 0.3)), fh = (vF.y - gf) / fl; bool low = m.y < gf;
        vec2 id = vec2(floor(m.x / bw), low ? -1.0 : floor((m.y - gf) / fh)) + fSeed * 97.0, c = vec2(mod(m.x, bw) - bw * 0.5, low ? m.y : mod(m.y - gf, fh));
        vec3 W = vec3(min(uWin.x, bw - 0.3) * 0.5, uWin.z, min(uWin.z + uWin.y, fh - 0.22)); float bx = uC.z, by = uC.w, frame = 0.055, deep = uK.z;
        #ifdef STONE
          if (low) W = vec3(bw * 0.5 - 0.32, 0.5, gf - 0.95), by = 2.0, bx = 3.0, deep = 0.4;
          else if (id.y - fSeed * 97.0 > fl - 1.5) W.z -= 0.45;
        #elif defined(CANAL)
          if (low) W = vec3(min(0.62, bw * 0.4), 0.9, gf - 0.55);
          bool door = low && mod(id.x - floor(fSeed * 97.0), 3.0) > 1.5; if (door) W = vec3(0.55, 0.32, gf - 0.55);
        #elif defined(GLASS)
          // (five bays to a shop)
          float shopN = floor(m.x / (bw * 5.0)), shopW = bw * 5.0, shopId = shopN + floor(fSeed * 97.0), kind = floor(h21(vec2(shopId, 3.0)) * 5.0), shopX = mod(m.x, shopW) - shopW * 0.5;
          if (low) W = vec3(bw * 0.5 - 0.03, 0.42, gf - 1.15);
        #elif defined(WHITE)
          float hd = h21(id + 3.0); bool door = id.y - fSeed * 97.0 < 0.5 && hd > 0.72; if (door) W = vec3(0.5, 0.05, 2.15); else if (hd < 0.22) W = vec3(0.0, 9.0, 9.0);
        #elif defined(CHALET)
          bool door = low && mod(id.x - floor(fSeed * 97.0), 4.0) > 2.5; if (door) W = vec3(0.5, 0.05, 2.1);
          if (low) base = cLow * mix(vec3(1.0), base / max(wall, vec3(0.05)), 0.25);
        #endif
        #if defined(WHITE) || defined(CHALET) || defined(CANAL)
          #define DOORS
        #endif
        float side = abs(c.x) - W.x, d = max(side, max(W.y - c.y, c.y - W.z));
        #ifdef STONE
          if (low) { float r = W.x, ay = c.y - (W.z - r * 0.55); if (ay > 0.0) d = max(d, (length(vec2(c.x, ay / 0.55)) - r) * 0.8); }
          // big blocks at street level, a course at every floor
          vec2 bl = low ? vec2(m.x / 0.95 + 0.5 * mod(floor(m.y / 0.48), 2.0), m.y / 0.48) : vec2(m.x / 1.25 + 0.5 * mod(floor(m.y / 0.42), 2.0), m.y / 0.42), be = abs(fract(bl) - 0.5); vec2 bws = fwidth(bl);
          float jn = max(smoothstep(0.482 - bws.x, 0.5, be.x), smoothstep(0.466 - bws.y, 0.5, be.y)) * (1.0 - smoothstep(0.2, 0.7, max(bws.x, bws.y)));
          base *= (0.94 + 0.12 * h21(floor(bl) + fSeed)) * (1.0 - jn * (low ? 0.45 : 0.16)); fH -= jn * (low ? 0.03 : 0.006);
        #endif
        // the stone or timber round the opening
        float sur = uSur * cut(d - 0.17, soft) * (1.0 - cut(d, soft)); base = mix(base, cSur * (0.88 + 0.2 * g2), sur); fH += sur * 0.035;
        #ifndef GLASS
          float sill = cut(max(abs(c.x) - W.x - 0.14, abs(c.y - W.y + 0.05) - 0.055), soft) * step(0.3, W.y); base = mix(base, cSur * 0.94, sill * max(uSur, 0.8)); fH += sill * 0.05;
          base *= 1.0 - 0.3 * cut(max(abs(c.x) - W.x - 0.12, abs(c.y - W.y + 0.22) - 0.12), 0.1) * step(0.3, W.y);
        #endif
        float open = cut(d, soft);
        if (open > 0.002) {
          vec3 V = normalize(vG - cameraPosition), T = normalize(cross(vec3(0.0, 1.0, 0.0), N0)), v = vec3(dot(V, T), V.y, max(0.12, -dot(V, N0)));
          vec2 c2 = c + v.xy / v.z * deep; float d2 = max(abs(c2.x) - W.x, max(W.y - c2.y, c2.y - W.z)); vec3 inner;
          if (d2 > 0.0) inner = base * (c2.y > W.z ? 0.3 : c2.y < W.y ? 0.95 : 0.55);
          else {
            vec2 g = vec2(c2.x + W.x, c2.y - W.y), sz = vec2(2.0 * W.x, W.z - W.y), cl = sz / vec2(bx, by), e = min(mod(g, cl), cl - mod(g, cl)), be2 = min(g, sz - g);
            float bar = max(cut(min(be2.x, be2.y) - frame, soft), max(cut(e.x - 0.022, soft) * step(1.5, bx), cut(e.y - 0.022, soft) * step(1.5, by))) ;
            float lamp, r = h21(id + 41.0), r2 = h21(id + 71.0); vec3 room = roomAt(vec2(c2.x, c2.y), v, vec2(bw * 0.98, low ? gf : fh), id, lamp);
            // curtains drawn part way
            float cu = r2 > 0.35 ? cut(W.x * (0.25 + 0.6 * r) - abs(c2.x), 0.02) : 0.0; vec3 cloth = mix(vec3(0.86, 0.82, 0.74), mix(vec3(0.7, 0.3, 0.22), vec3(0.3, 0.45, 0.4), r), step(0.75, r2)) * (0.72 + 0.28 * sin(c2.x * 60.0));
            #if defined(GLASS)
              cu = !low && r2 > 0.72 ? step(W.z - sz.y * r * 0.8, c2.y) : 0.0; cloth = vec3(0.72) * (0.85 + 0.15 * sin(c2.y * 90.0));
            #endif
            room = mix(room, cloth, cu);
            float on = step(1.0 - mix(0.03, 0.46, uK.w), r) ; if (low) on = max(on, step(0.05, uK.w) + 0.25);
            vec3 warm = mix(vec3(1.0, 0.8, 0.56), mix(vec3(0.75, 0.9, 1.0), vec3(1.0, 0.86, 0.66), step(0.4, r2)), step(0.55, h21(id + 5.0)));
            fGlow = room * warm * on * (0.16 + 1.25 * lamp) * mix(0.6, 1.0, uK.w) * (1.0 - bar) * open;
            #ifdef GLASS
              if (low) {
                float lit = mix(0.22, 1.0, uK.w);
                if (kind > 3.5) { // its shutter down, painted on
                  float sl = abs(fract(c2.y * 7.0) - 0.5); vec2 q = vec2(shopX, c2.y); float tag = smoothstep(0.1, 0.04, abs(length(q - vec2(0.6, 1.9)) - 0.9)) + smoothstep(0.1, 0.04, abs(q.y - 1.7 - 0.7 * sin(q.x * 2.4 + fSeed * 9.0))) * step(abs(q.x), 3.0);
                  room = vec3(0.16, 0.17, 0.19) * (0.55 + 0.9 * sl); room = mix(room, mix(vec3(0.62, 0.95, 0.1), vec3(0.1, 0.75, 0.9), h21(vec2(shopId, 8.0))) * (0.4 + 0.5 * sl), clamp(tag, 0.0, 1.0) * 0.85); fGlow = room * 0.10 * open; inner = room; bar = 0.0; fGlass = 0.0;
                } else { room = shopAt(vec2(shopX + c2.x - c.x, c2.y), v, shopW * 0.99, gf - 0.9, shopId, kind); fGlow = room * 0.85 * lit * (1.0 - bar) * open; }
              }
              if (!(low && kind > 3.5))
            #endif
            inner = mix(room * 0.10, cF * (0.86 + 0.2 * g2), bar); fGlass = (1.0 - bar) * open; fH -= 0.05 * open;
            #ifdef DOORS
              if (door) { float pl = abs(fract(c2.x * 5.0) - 0.5); inner = mix(mix(vec3(0.05, 0.16, 0.32), vec3(0.08, 0.26, 0.16), step(0.5, r)), vec3(0.32, 0.12, 0.08), step(0.8, r2)) * (0.8 + 0.4 * smoothstep(0.0, 0.1, pl)); inner = mix(inner, vec3(0.8, 0.65, 0.25), cut(length(c2 - vec2(W.x - 0.14, 1.05)) - 0.045, soft)); fGlass = 0.0; fGlow *= 0.0; }
            #endif
            inner *= 0.55 + 0.45 * smoothstep(0.0, 0.25, min(W.z - c2.y, 1.0));
          }
          base = mix(base, inner, open);
        }
        #ifdef GLASS
          if (low && c.y > gf - 1.05 && c.y < gf - 0.2) {
            // the shop's lit sign over it: a panel, its rim, a round mark and a line of light
            vec2 q = vec2(shopX, c.y - gf + 0.62); float wS = shopW * 0.5 - 0.35, box_ = max(abs(q.x) - wS, abs(q.y) - 0.33), in_ = cut(box_, soft), rim = cut(abs(box_ + 0.05) - 0.022, soft);
            vec3 hue = kind < 0.5 ? vec3(0.1, 0.75, 0.42) : kind < 1.5 ? vec3(0.95, 0.3, 0.1) : kind < 2.5 ? vec3(0.1, 0.72, 0.95) : vec3(0.95, 0.88, 0.72); float shut = kind > 3.5 ? 0.0 : 1.0;
            float mk = cut(abs(length(q - vec2(-wS + 0.6, 0.0)) - 0.17) - 0.045, soft), ln = cut(max(abs(q.x - 0.35) - wS * 0.62, abs(q.y - 0.05) - 0.045), soft) + cut(max(abs(q.x + 0.1) - wS * 0.42, abs(q.y + 0.13) - 0.022), soft);
            base = mix(base, hue * 0.16, in_); fGlow += (hue * 0.42 * in_ + (rim + mk + ln) * mix(hue, vec3(1.0), 0.6) * 1.9) * shut * mix(0.25, 1.0, uK.w);
          }
        #endif
        #ifdef CANAL
          // white bands through the brick, a flat stone over every window
          float band = cut(abs(mod(m.y - gf, fh) - 0.12) - 0.06, soft) * step(gf, m.y); base = mix(base, cSur * 0.9, band * 0.8 * (1.0 - open)); fH += band * 0.02;
        #endif
        #if defined(WHITE) || defined(CHALET)
          // shutters thrown open
          if (!door && W.x > 0.1) { float sx = abs(c.x) - W.x - 0.06, sw = W.x * 0.82; float s = cut(max(max(-sx, sx - sw), max(W.y - c.y - 0.02, c.y - W.z - 0.02)), soft) * step(0.25, h21(id + 11.0)); float lv = abs(fract(c.y * 9.0) - 0.5);
            vec3 sc = mix(vec3(0.07, 0.25, 0.44), vec3(0.09, 0.3, 0.2), step(0.62, h21(vec2(fSeed, 3.0))));
            #ifdef CHALET
              sc = vec3(0.08, 0.27, 0.13);
            #endif
            base = mix(base, sc * (0.75 + 0.5 * lv), s); fH += s * (0.035 + 0.01 * lv); }
        #endif
        // far off the wall and its windows run together
        float cover = 2.0 * W.x * (W.z - W.y) / (bw * fh); base = mix(base, mix(wall * 0.92, vec3(0.13, 0.16, 0.2), clamp(cover, 0.0, 0.85)), fFar * 0.85); fGlass = mix(fGlass, clamp(cover, 0.0, 0.8), fFar); fH *= 1.0 - fFar;
      }
      diffuseColor.rgb = base;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.05, 0.2, fFar), fGlass);")
      .replace("#include <normal_fragment_maps>", `{ vec2 t = (texture2D(uAn, vQ * vF.xy * uK.x).xy * 2.0 - 1.0) * (1.0 - fGlass) * (1.0 - fFar) * uK.y; vec3 T = normalize((viewMatrix * vec4(cross(vec3(0.0, 1.0, 0.0), normalize(vNw)), 0.0)).xyz);
        normal = normalize(normal + (T * t.x + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * t.y) * 0.7); if (fGlass < 0.5) normal = bumped(normal, -vViewPosition, fH);
        // (old glass is never quite flat)
        else normal = normalize(normal + (viewMatrix * vec4((n21(vG.xy * 0.8 + vG.z) - 0.5) * 0.03, (n21(vG.zy * 0.8) - 0.5) * 0.03, 0.0, 0.0)).xyz); }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += fGlow;");
  };
  m.customProgramCacheKey = () => `raceFacade2${style}`;
  return m;
}

/** Wrought iron: bars, a rail over them, rings along the middle (uv: m along, 0 … 1 up). */
let IRON = null;
function iron() {
  if (IRON) return IRON;
  const m = new THREE.MeshStandardMaterial({ color: "#1a1c1f", metalness: 0.6, roughness: 0.5, transparent: true, depthWrite: false, side: THREE.DoubleSide, name: "Ironwork" });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = uv;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <color_fragment>", `
      vec2 w = fwidth(vW); float a = smoothstep(0.012 + w.x, 0.012 - w.x * 0.3, abs(fract(vW.x / 0.13) - 0.5) * 0.13 * step(0.0, 1.0));
      vec2 rc = vec2((fract(vW.x / 0.52) - 0.5) * 0.52, (vW.y - 0.55) * 0.95); a = max(a, smoothstep(0.016 + w.x, 0.008, abs(length(rc) - 0.17)));
      a = max(a, smoothstep(0.05 + w.y, 0.04, abs(vW.y - 0.96))); a = max(a, smoothstep(0.03 + w.y, 0.02, abs(vW.y - 0.06)));
      diffuseColor.a = mix(a, 0.34, smoothstep(0.03, 0.12, w.x)); if (diffuseColor.a < 0.02) discard;`);
  };
  m.customProgramCacheKey = () => "raceIron1";
  return (IRON = m);
}

export function createBuildings(night, rnd) {
  const grown = []; // what grows on them: { kind, p: [x, y, z], ry, s }
  const walls = new Map(), trim = acc(), roofs = acc(), rails = acc(), glow = acc();
  const wallsOf = (style) => walls.get(style) ?? walls.set(style, { A: acc(), F: [] }).get(style);
  /** A box of walls in a style: { x, y, z, w, d, h, yaw } (yaw: the way its w runs), sunk `sink` m into the ground. */
  function shell(b, style, tint, sink = 1.5) {
    const { A, F } = wallsOf(style), c = Math.cos(b.yaw), s = Math.sin(b.yaw), hw = b.w / 2, hd = b.d / 2, seed = Math.floor(rnd() * 1024) / 1024, gf = STYLES[style].gf && b.h > STYLES[style].gf + 2 ? STYLES[style].gf : 0;
    // (b.yaw is the road's heading: the box's long side runs along it)
    const P = (a, o, y) => [b.x + s * a + c * o, b.y + y, b.z + c * a - s * o];
    for (const [p, q, l] of [[[-hw, hd], [-hw, -hd], b.d], [[-hw, -hd], [hw, -hd], b.w], [[hw, -hd], [hw, hd], b.d], [[hw, hd], [-hw, hd], b.w]]) {
      A.quad(P(p[0], p[1], -sink), P(q[0], q[1], -sink), P(...q, 0), P(...p, 0), [0, 0, 1, 0, 1, 0, 0, 0], tint);
      for (let k = 0; k < 4; k++) F.push(l, 0.01, seed, gf);
      A.quad(P(p[0], p[1], 0), P(q[0], q[1], 0), P(...q, b.h), P(...p, b.h), [0, 0, 1, 0, 1, 1, 0, 1], tint);
      for (let k = 0; k < 4; k++) F.push(l, b.h, seed, gf);
    }
    return P;
  }
  /** A ledge round a box's walls (out m, h m high, at y). */
  const ledge = (P, w, d, y, out, h, color) => {
    const a = w / 2, o = d / 2, r = [[-a, -o], [a, -o], [a, o], [-a, o]], g = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const p = r[k], q = r[(k + 1) % 4], gp = g[k], gq = g[(k + 1) % 4], O = (v, n, e) => [v[0] + n[0] * e, v[1] + n[1] * e];
      trim.quad(P(...O(p, gp, 0), y - h * 0.5), P(...O(q, gq, 0), y - h * 0.5), P(...O(q, gq, out * 0.8), y), P(...O(p, gp, out * 0.8), y), undefined, color);
      trim.quad(P(...O(p, gp, out * 0.8), y), P(...O(q, gq, out * 0.8), y), P(...O(q, gq, out), y + h * 0.3), P(...O(p, gp, out), y + h * 0.3), undefined, color);
      trim.quad(P(...O(p, gp, out), y + h * 0.3), P(...O(q, gq, out), y + h * 0.3), P(...O(q, gq, out), y + h), P(...O(p, gp, out), y + h), undefined, color);
      trim.quad(P(...O(p, gp, out), y + h), P(...O(q, gq, out), y + h), P(...O(q, gq, 0), y + h * 1.06), P(...O(p, gp, 0), y + h * 1.06), undefined, color);
    }
  };
  const boxAt = (A, P, a, o, y, w, d, h, color) => {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [a + (i * w) / 2, o + (j * d) / 2]);
    for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4]; A.quad(P(...p, y), P(...q, y), P(...q, y + h), P(...p, y + h), [0, 0, k % 2 ? d : w, 0, k % 2 ? d : w, h, 0, h], color); }
    A.quad(P(...c[0], y + h), P(...c[1], y + h), P(...c[2], y + h), P(...c[3], y + h), [0, 0, w, 0, w, d, 0, d], color);
  };
  const top = (P, w, d, y, color) => roofs.quad(P(-w / 2, -d / 2, y), P(w / 2, -d / 2, y), P(w / 2, d / 2, y), P(-w / 2, d / 2, y), [0, 0, w, 0, w, d, 0, d], color);

  /** One building in a style, with all that stands out from its walls. near: whether it's by the road (balconies …). */
  function house(b, style, tint, { near = true } = {}) {
    const P = shell(b, style, tint), S = STYLES[style], front = b.sd ?? 1, hw = b.w / 2, hd = b.d / 2, o0 = front * hd; // (the road's side)
    if (style === "stone") {
      const gf = b.h > 6.5 ? S.gf : 0, fl = Math.max(1, Math.floor((b.h - gf) / S.floor + 0.3)), fh = (b.h - gf) / fl, bays = Math.max(1, Math.floor(b.w / S.bay + 0.3)), stoneC = "#e8dfcc";
      ledge(P, b.w, b.d, gf - 0.25, 0.16, 0.24, stoneC), ledge(P, b.w, b.d, b.h - 0.35, 0.42, 0.4, stoneC);
      // slate roofs with dormers, chimney stacks
      const y1 = b.h + 3.1, k = 1.25, slate = "#59646f", r = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], n = [[-hw + k, -hd + k], [hw - k, -hd + k], [hw - k, hd - k], [-hw + k, hd - k]];
      for (let e = 0; e < 4; e++) { const l = e % 2 ? b.d : b.w; roofs.quad(P(...r[e], b.h + 0.05), P(...r[(e + 1) % 4], b.h + 0.05), P(...n[(e + 1) % 4], y1), P(...n[e], y1), [0, 0, l, 0, l - k, 3.2, k, 3.2], slate); }
      top(P, b.w - 2 * k, b.d - 2 * k, y1, "#79828b");
      if (near) {
        for (let i = 0; i < bays; i++) {
          const a = -hw + ((i + 0.5) * b.w) / bays, o = front * (hd - 0.55);
          if (Math.abs(a) > hw - 1.5) continue;
          boxAt(trim, P, a, o, b.h + 0.35, 1.25, 1.1, 1.75, stoneC);
          glow.quad(...(front < 0 ? [P(a - 0.42, front * (hd + 0.015), b.h + 0.6), P(a + 0.42, front * (hd + 0.015), b.h + 0.6), P(a + 0.42, front * (hd + 0.015), b.h + 1.85), P(a - 0.42, front * (hd + 0.015), b.h + 1.85)] : [P(a + 0.42, front * (hd + 0.015), b.h + 0.6), P(a - 0.42, front * (hd + 0.015), b.h + 0.6), P(a - 0.42, front * (hd + 0.015), b.h + 1.85), P(a + 0.42, front * (hd + 0.015), b.h + 1.85)]), undefined, "#2b3a48");
          const pk = P(a, o, b.h + 2.75), q = [P(a - 0.8, front * (hd + 0.12), b.h + 2.08), P(a + 0.8, front * (hd + 0.12), b.h + 2.08), P(a + 0.8, front * (hd - 1.3), b.h + 2.08), P(a - 0.8, front * (hd - 1.3), b.h + 2.08)];
          for (let e = 0; e < 4; e++) front < 0 ? roofs.tri(q[e], q[(e + 1) % 4], pk, slate) : roofs.tri(q[(e + 1) % 4], q[e], pk, slate);
        }
        // balconies: the long one over the shops, another under the eaves, a rail at every window between
        for (const [f, out] of [[0, 0.75], [fl - 1, 0.6]]) {
          if (f < 0 || (f && fl < 3)) continue;
          const y = gf + f * fh;
          boxAt(trim, P, 0, front * (hd + out / 2), y - 0.16, b.w - 0.5, out, 0.18, stoneC);
          for (let i = 0; i <= bays; i++) boxAt(trim, P, -hw + 0.5 + (i * (b.w - 1)) / bays, front * (hd + out * 0.36), y - 0.55, 0.16, out * 0.7, 0.4, stoneC);
          const e = front * (hd + out - 0.04), a = hw - 0.28;
          rails.quad(P(-a, e, y), P(a, e, y), P(a, e, y + 0.98), P(-a, e, y + 0.98), [0, 0, 2 * a, 0, 2 * a, 1, 0, 1]);
          for (const sx of [-a, a]) rails.quad(P(sx, front * hd, y), P(sx, e, y), P(sx, e, y + 0.98), P(sx, front * hd, y + 0.98), [0, 0, out, 0, out, 1, 0, 1]);
        }
        for (let f = 1; f < fl - 1; f++) for (let i = 0; i < bays; i++) {
          const a = -hw + ((i + 0.5) * b.w) / bays, y = gf + f * fh + 0.36, e = front * (hd + 0.12);
          rails.quad(P(a - 0.68, e, y), P(a + 0.68, e, y), P(a + 0.68, e, y + 0.85), P(a - 0.68, e, y + 0.85), [0, 0, 1.36, 0, 1.36, 1, 0, 1]);
        }
        // awnings over the shops
        const AW = [["#b3262f", "#f4efe4"], ["#1f6b3c", "#f4efe4"], ["#22406f", "#f1ead9"], ["#c79a34", "#fbf5e6"]][Math.floor(rnd() * 4)];
        for (let i = 0; i < bays; i++) {
          if (rnd() < 0.38) continue;
          const a = -hw + ((i + 0.5) * b.w) / bays, w = b.w / bays - 0.3, y = gf - 0.75, st = 8;
          for (let q = 0; q < st; q++) {
            const l = a - w / 2 + (q * w) / st, r2 = l + w / st, cc = AW[q % 2], e0 = front * hd, e1 = front * (hd + 1.35), v = [P(l, e0, y), P(r2, e0, y), P(r2, e1, y - 0.62), P(l, e1, y - 0.62)];
            trim.quad(v[0], v[1], v[2], v[3], undefined, cc), trim.quad(v[3], v[2], P(r2, e1, y - 0.86), P(l, e1, y - 0.86), undefined, cc);
          }
        }
      }
      for (const sx of [-1, 1]) { boxAt(trim, P, sx * (hw - 0.5), 0, b.h + 0.5, 0.7, Math.min(3.4, b.d * 0.3), 4.1, "#b9a58c"); for (const o of [-0.9, 0, 0.9]) boxAt(trim, P, sx * (hw - 0.5), o, b.h + 4.6, 0.26, 0.26, 0.55, "#a5563a"); }
    } else if (style === "canal") {
      // a tall gable to the street: stepped, or curved into a bell, the hoist beam under its crown
      const kind = rnd(), rise = b.w * 0.62, y1 = b.h + rise, white = "#efe7d6", N = 7, e = front * (hd + 0.06), e2 = front * (hd - 0.32), pts = [];
      for (let k = 0; k <= N; k++) { const u = k / N; pts.push(kind < 0.45 ? [hw * (1 - (Math.floor(u * 5) / 5) * 0.86), b.h + rise * (Math.min(5, Math.floor(u * 5) + 1) / 5)] : [hw * (kind < 0.75 ? 1 - 0.78 * Math.sin((u * Math.PI) / 2) ** 0.7 * (0.8 + 0.2 * u) : (1 - u) * 0.9 + 0.1), b.h + rise * (kind < 0.75 ? u ** 1.3 : u)]); }
      const poly = [[hw, b.h - 0.02], ...pts];
      for (let k = 0; k < poly.length - 1; k++) {
        const [w0, a0] = poly[k], [w1, a1] = poly[k + 1];
        if (a1 - a0 > 0.01) for (const f of [e, e2]) { const v = [P(-w0, f, a0), P(w0, f, a0), P(w1, f, a1), P(-w1, f, a1)]; (f === e) === front < 0 ? trim.quad(...v, undefined, tint) : trim.quad(v[1], v[0], v[3], v[2], undefined, tint); }
        for (const sx of [-1, 1]) { const v = [P(sx * w0, e, a0), P(sx * w0, e2, a0), P(sx * w1, e2, a1), P(sx * w1, e, a1)]; trim.quad(...v, undefined, white); }
        if (Math.abs(w1 - w0) > 0.02) for (const sx of [-1, 1]) boxAt(trim, P, (sx * (w0 + w1)) / 2, front * (hd - 0.12), a1 - 0.02, Math.abs(w0 - w1) + 0.14, 0.5, 0.13, white);
      }
      boxAt(trim, P, 0, front * (hd - 0.12), y1 - 0.05, Math.max(0.5, poly.at(-1)[0] * 2 + 0.2), 0.5, 0.2, white), boxAt(trim, P, 0, front * (hd + 0.45), y1 - rise * 0.32, 0.16, 1.1, 0.2, "#3a2a1c");
      ledge(P, b.w, b.d, S.gf - 0.2, 0.1, 0.18, white);
      // its roof runs back from the gable
      const rc = ["#8a4632", "#6d3a2c", "#4d545c"][Math.floor(rnd() * 3)], yr = b.h + rise * 0.84;
      for (const sx of [-1, 1]) { const v = [P(sx * hw * 1.02, -hd * 1.0, b.h), P(sx * hw * 1.02, hd * 1.0, b.h), P(0, hd, yr), P(0, -hd, yr)]; const u = [0, 0, b.d, 0, b.d, 4, 0, 4]; sx > 0 ? roofs.quad(...v, u, rc) : roofs.quad(v[1], v[0], v[3], v[2], u, rc); }
      const bk = -front * (hd - 0.05); front < 0 ? trim.tri(P(hw, bk, b.h), P(-hw, bk, b.h), P(0, bk, yr), tint) : trim.tri(P(-hw, bk, b.h), P(hw, bk, b.h), P(0, bk, yr), tint);
      boxAt(trim, P, hw * 0.5, -front * hd * 0.3, b.h + rise * 0.3, 0.6, 0.6, rise * 0.9, "#8e4a35");
      // steps up to the door
      if (near) for (let k = 0; k < 2; k++) boxAt(trim, P, 0, front * (hd + 0.55 - k * 0.2), k * 0.16, 1.7, 1.1 - k * 0.4, 0.17, "#b7ab98");
    } else if (style === "chalet") {
      // a broad low gable with deep eaves, its boards and beams, a balcony with flower boxes under it
      const rise = b.w * 0.27, ov = 1.25, y0 = b.h, rc = "#5d4231", wood = "#6b4526", W = hw + ov, D = hd + ov, yo = y0 - (rise * ov) / hw;
      for (const t of [0, 0.24]) for (const sx of [-1, 1]) { const v = [P(sx * W, -D, yo + t), P(sx * W, D, yo + t), P(0, D, y0 + rise + t), P(0, -D, y0 + rise + t)]; (sx > 0) === t > 0 ? roofs.quad(...v, [0, 0, b.d + 2 * ov, 0, b.d + 2 * ov, 6, 0, 6], rc) : roofs.quad(v[1], v[0], v[3], v[2], [0, 0, b.d + 2 * ov, 0, b.d + 2 * ov, 6, 0, 6], rc); }
      for (const f of [-1, 1]) {
        const e = f * hd; f < 0 ? trim.tri(P(-hw, e, y0), P(hw, e, y0), P(0, e, y0 + rise), "#8d5f38") : trim.tri(P(hw, e, y0), P(-hw, e, y0), P(0, e, y0 + rise), "#8d5f38");
        for (const sx of [-1, 1]) { const v = [P(sx * W, f * D, yo - 0.06), P(0, f * D, y0 + rise - 0.06), P(0, f * D, y0 + rise + 0.3), P(sx * W, f * D, yo + 0.3)]; sx * f > 0 ? trim.quad(v[1], v[0], v[3], v[2], undefined, wood) : trim.quad(...v, undefined, wood); trim.quad(v[1], v[0], v[3], v[2], undefined, wood); }
      }
      if (near && b.h > 4.8) {
        const y = 2.85, out = 1.05;
        boxAt(trim, P, 0, front * (hd + out / 2), y - 0.14, b.w - 0.6, out, 0.14, wood);
        const e = front * (hd + out - 0.05), a = hw - 0.35;
        for (let x = -a; x <= a + 0.01; x += 0.17) boxAt(trim, P, x, e, y, 0.09, 0.035, 0.86, wood);
        boxAt(trim, P, 0, e, y + 0.84, 2 * a + 0.1, 0.13, 0.09, "#56371e");
        boxAt(trim, P, 0, front * (hd + out + 0.12), y + 0.58, 2 * a, 0.24, 0.2, "#4a2f1a");
        for (let x = -a + 0.45; x < a - 0.2; x += 0.9) grown.push({ kind: "windowbox", p: P(x, front * (hd + out + 0.12), y + 0.74), ry: Math.atan2(front * Math.cos(b.yaw), -front * Math.sin(b.yaw)), s: 1 });
        for (const sx of [-1, 1]) boxAt(trim, P, sx * (hw - 0.5), front * (hd + out - 0.14), 0, 0.2, 0.2, y - 0.1, wood);
      }
      boxAt(trim, P, hw * 0.45, 0, y0, 0.8, 0.8, rise + 1.0, "#c9c0b0"), boxAt(trim, P, hw * 0.45, 0, y0 + rise + 1, 1, 1, 0.14, "#6a655d");
    } else if (style === "white") {
      // a flat roof behind a rounded parapet, or low tiles; stairs up the side
      if (b.tiled) {
        const rise = Math.min(b.w, b.d) * 0.2, ov = 0.45, r = [[-hw - ov, -hd - ov], [hw + ov, -hd - ov], [hw + ov, hd + ov], [-hw - ov, hd + ov]], k = Math.max(0, hw - hd), n = [[-k, 0], [k, 0]], T = "#b9643f", y = b.h - 0.05;
        roofs.quad(P(...r[0], y), P(...r[1], y), P(...n[1], y + rise), P(...n[0], y + rise), [0, 0, b.w, 0, b.w - hd, hd, hd, hd], T), roofs.quad(P(...r[2], y), P(...r[3], y), P(...n[0], y + rise), P(...n[1], y + rise), [0, 0, b.w, 0, b.w - hd, hd, hd, hd], T);
        roofs.tri(P(...r[1], y), P(...r[2], y), P(...n[1], y + rise), T), roofs.tri(P(...r[3], y), P(...r[0], y), P(...n[0], y + rise), T);
        ledge(P, b.w, b.d, b.h - 0.25, 0.3, 0.2, "#e9dfc9");
      } else {
        top(P, b.w - 0.3, b.d - 0.3, b.h - 0.35, "#e6dfd0"), ledge(P, b.w, b.d, b.h - 0.02, 0.06, 0.24, "#fbf8f0");
        for (const [a, o, w, d] of [[0, hd - 0.17, b.w, 0.34], [0, -hd + 0.17, b.w, 0.34], [hw - 0.17, 0, 0.34, b.d], [-hw + 0.17, 0, 0.34, b.d]]) boxAt(trim, P, a, o, b.h - 0.4, w, d, 0.6, "#faf7ef");
        if (rnd() < 0.4) boxAt(trim, P, (rnd() - 0.5) * hw, (rnd() - 0.5) * hd, b.h - 0.35, Math.min(3, b.w * 0.4), Math.min(3, b.d * 0.45), 2.5, "#fbf8f1");
      }
      if (near && rnd() < 0.55) {
        // bougainvillea up a corner (engine/bigtrees.js grows it)
        const a0 = (rnd() < 0.5 ? -1 : 1) * (hw - 0.5);
        grown.push({ kind: "climber", p: P(a0, front * (hd + 0.05), 0), ry: Math.atan2(front * Math.cos(b.yaw), -front * Math.sin(b.yaw)), s: b.h / 5 });
      }
    } else if (style === "glass") {
      top(P, b.w, b.d, b.h, "#1a1d24"), ledge(P, b.w, b.d, b.h - 0.1, 0.12, 1.1, "#20242c"), ledge(P, b.w, b.d, 5.1, 0.7, 0.5, "#1c2026");
      boxAt(trim, P, (rnd() - 0.5) * b.w * 0.3, (rnd() - 0.5) * b.d * 0.3, b.h, b.w * 0.4, b.d * 0.4, 3 + rnd() * 4, "#23272f");
      for (let k = 0; k < 4; k++) boxAt(trim, P, (rnd() - 0.5) * b.w * 0.8, (rnd() - 0.5) * b.d * 0.8, b.h, 1.6, 1.6, 1.4, "#3a3f48");
      if (b.h > 70) { boxAt(trim, P, 0, 0, b.h, 0.5, 0.5, 18, "#2a2f38"); }
      // light up the corners or round the crown
      const cc = ["#00d9ff", "#9ee81f", "#ffffff", "#ffb340"][Math.floor(rnd() * 4)];
      if (rnd() < 0.5) for (const [a, o] of [[-hw - 0.05, -hd - 0.05], [hw + 0.05, -hd - 0.05], [hw + 0.05, hd + 0.05], [-hw - 0.05, hd + 0.05]]) boxAt(glow, P, a, o, 6, 0.16, 0.16, b.h - 6, cc);
      else for (const y of [b.h - 0.6, b.h - 4.3]) for (const [a, o, w, d] of [[0, hd + 0.06, b.w, 0.12], [0, -hd - 0.06, b.w, 0.12], [hw + 0.06, 0, 0.12, b.d], [-hw - 0.06, 0, 0.12, b.d]]) boxAt(glow, P, a, o, y, w, d, 0.3, cc);
    }
    return P;
  }
  /** A plain far block: walls and a top, nothing standing out. */
  function block(b, style, tint, roofC = "#6b7178") {
    const P = shell(b, style, tint, 0.5);
    top(P, b.w, b.d, b.h, roofC);
    if (style === "stone" || style === "canal") {
      const hw = b.w / 2, hd = b.d / 2, k = Math.min(hw, hd) * 0.42, n = [[-hw + k, -hd + k], [hw - k, -hd + k], [hw - k, hd - k], [-hw + k, hd - k]], r = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
      for (let e = 0; e < 4; e++) roofs.quad(P(...r[e], b.h), P(...r[(e + 1) % 4], b.h), P(...n[(e + 1) % 4], b.h + 2.8), P(...n[e], b.h + 2.8), [0, 0, b.w, 0, b.w, 3, 0, 3], roofC);
      top(P, b.w - 2 * k, b.d - 2 * k, b.h + 2.8, roofC);
    }
  }

  /** finish() a step at a time (engine/breath.js inSteps()). */
  function* finishing(add, { shadow = true } = {}) {
    for (const [style, { A, F }] of walls) {
      yield;
      const g = A.geometry();
      g.setAttribute("aF", new THREE.Float32BufferAttribute(F, 4));
      add(g, facade(style, night), { shadow });
    }
    const rough = (id, k, o) => {
      const m = std({ vertexColors: true, side: THREE.DoubleSide, ...o });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uA = { value: scan(id) }, sh.uniforms.uAn = { value: scan(id, "n") };
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vQ; varying vec3 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvQ = uv; vG = (modelMatrix * vec4(position, 1.0)).xyz;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vQ; varying vec3 vG; uniform sampler2D uA, uAn;\n${NOISE}`)
          .replace("#include <color_fragment>", `#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), grain(uA, ${o.name === "Roofs" ? "vQ" : "vG.xz + vG.y"} * ${k.toFixed(2)}, 0.0), 0.7) * (0.86 + 0.28 * n21(vG.xz * 0.6 + vG.y));`)
          .replace("#include <normal_fragment_maps>", o.name === "Roofs" ? "normal = normalize(normal + vec3((texture2D(uAn, vQ * 0.5).xy * 2.0 - 1.0) * 0.6, 0.0));" : "");
      };
      m.customProgramCacheKey = () => `raceTrim1${o.name}${k}`;
      return m;
    };
    yield;
    if (!trim.empty) add(trim.geometry(), rough("Plaster002", 0.6, { roughness: 0.82, name: "Trim" }), { shadow });
    yield;
    if (!roofs.empty) add(roofs.geometry(), rough("RoofingTiles013A", 0.5, { roughness: 0.7, name: "Roofs" }), { shadow });
    if (!rails.empty) add(rails.geometry(), iron(), { shadow: false });
    if (!glow.empty) {
      const m = night > 0.3 ? new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.4, 2.4, 2.4), side: THREE.DoubleSide }) : std({ vertexColors: true, roughness: 0.06, metalness: 0.2, side: THREE.DoubleSide });
      add(glow.geometry(), m, { shadow: false });
    }
  }
  return { house, block, shell, ledge, trim, roofs, rails, glow, grown, finishing, finish: (add, o) => atOnce(finishing(add, o)) };
}
