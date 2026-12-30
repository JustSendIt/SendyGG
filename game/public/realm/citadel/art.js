// The Sendlands drawn (SPEC.md "C. The land and art") at the Universe's own scale: the Citadel at true size (its walls
// and gates, the Send Flame, the Universe's landmarks at the anchors, Barter Row's covered market, the guild booths,
// the Hall of Legends, the Shrine of Return, the Sage's Garden, lamps, benches; its people are the Universe's NPCs,
// js/meta/social/npcs.js), every site (streamed by 512 m tile round you), the crossings at their real heights, the
// world state's own meshes, the maps, the weather and the ambience. The ground, the water and the scenery are
// js/meta/land/ (stream-land.js, scenery.js); this file stands on them.
//
//   art.setBeacon(id, state)       state null (unlit) or { account, name, until }: the flame and its beam in the holder's colour
//   art.setNode(id, depleted)      a gathering node's bloom hides while it's depleted
//   art.addStructure(s)            s = { id, kind: campfire|shrine|bridge|waystone|sign|water, x, y, by, name, until, phrase?, site? }
//   art.removeStructure(id)
//   art.setPlot(id, state)         state null or { account, crop, plantedAt, waters }: the crop grows on the plot
//   art.setNoise(region, v)        0..100: over 60 the region's sky and fog darken (weather.js)
//   art.setLive({ live, travel, cost })   the maps' live state (world.js mapLive) and a waystone trip from the map
//
// The hooks work before the land is drawn (they keep the state and apply it once it is). startArt(env) is called by
// the land's install (js/meta/land/sendlands-install.js) once the ground streams; it returns { update(dt, now),
// mapCanvas(), mapLines(g, toX, toY, ppm), liveSource(), fullMap: { draw(cv, view, o), detail }, info(), dispose() }.
// The maps' picture is baked from the land at its real resolution off the page's thread (js/meta/land/map-bake.js), the
// sites and the live state drawn over it (js/meta/land/map-live.js).
import * as THREE from 'three';
import * as G from './geo.js';
import { heightAt, TOWN_Y } from './terrain.js';
import { WALL_H, PLAZA_R, AVENUE_HALF, deckY } from './land.js';
import { Batch, BUILD, NODE_BASE, NODE_BLOOM, SITE, putBaked, C } from './kit.js';
import { landMaterials, kitOf, bakedModel, timed } from '/js/meta/land/scenery.js';
import { atOnce, inSteps } from '/js/engine/breath.js';
import { createWeather } from './weather.js';
import { createAmbience } from './ambience.js';
import { requestLandMap, stopBaking } from '/js/meta/land/map-bake.js';
import { drawOverlay, pathLists } from '/js/meta/land/map-live.js';
import { clamp } from '../../js/helpers.js';

const [W, H] = G.LAND.size, [CX, CY] = G.LAND.center;
const STATE = { beacons: new Map(), nodes: new Map(), structures: new Map(), plots: new Map(), noise: {}, live: null };
let ENGINE = null;
export const art = {
  setBeacon(id, state) { STATE.beacons.set(id, state || null); ENGINE?.beacon(id); },
  setNode(id, depleted) { STATE.nodes.set(id, !!depleted); ENGINE?.node(id); },
  addStructure(s) { if (!s || s.id == null) return; STATE.structures.set(s.id, s); ENGINE?.structure(s.id); },
  removeStructure(id) { const s = STATE.structures.get(id); STATE.structures.delete(id); ENGINE?.structure(id, s); },
  setPlot(id, state) { STATE.plots.set(id, state || null); ENGINE?.plot(id); },
  setNoise(region, v) { STATE.noise[region] = clamp(Number(v) || 0, 0, 100); },
  setLive(src) { STATE.live = src && typeof src.live === 'function' ? src : null; },
  state: () => STATE,
  info: () => ENGINE?.info() ?? null,
};

/** A colour from an account (a beacon's holder): the same hue for the same Send ID everywhere. */
export function holderColor(account) {
  let h = 2166136261;
  for (const ch of String(account ?? '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return new THREE.Color().setHSL(((h >>> 0) % 360) / 360, 0.85, 0.58);
}

/* ---------- the Citadel's builders, in metres (y0: the ground's height under each piece) ---------- */
const TOWN = {
  /** One straight run of wall from a to b: its body, plinth, walkway, parapets with crenels, neon trim both faces. */
  wall(b, [ax, ay], [bx, by], y0) {
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, T = G.WALL_THICK;
    b.at((ax + bx) / 2, (ay + by) / 2, Math.atan2(ux, uy), 1, y0);
    b.put('flat', 'box', '#9a8cc0', 0, WALL_H / 2 - 2, 0, T, WALL_H + 4, len);
    b.put('flat', 'box', '#b7a8d8', 0, 0.2, 0, T + 0.8, 1.4, len); // plinth
    b.put('toon', 'box', '#c8bce0', 0, WALL_H + 0.1, 0, T + 0.3, 0.2, len); // the walkway
    for (const s of [-1, 1]) {
      b.put('toon', 'box', '#8a7ab8', s * (T / 2), WALL_H + 0.6, 0, 0.4, 1.0, len);
      for (let z = -len / 2 + 0.9; z < len / 2; z += 2.2) b.put('toon', 'box', '#a49ac8', s * (T / 2), WALL_H + 1.4, z, 0.5, 0.8, 1.1);
    }
    b.put('glow', 'box', C.white, -T / 2 - 0.02, WALL_H - 0.9, 0, 0.05, 0.16, len);
    b.put('glow', 'box', C.trim, T / 2 + 0.02, WALL_H - 0.9, 0, 0.05, 0.16, len);
  },
  tower(b, x, y, r, h, y0) {
    b.at(x, y, 0, 1, y0);
    b.put('flat', 'cyl', '#8a7ab8', 0, h / 2 - 2, 0, r, h + 4, r);
    b.put('flat', 'cyl', '#b7a8d8', 0, 0.6, 0, r + 0.5, 1.6, r + 0.5);
    b.put('toon', 'cyl', '#c8bce0', 0, h + 0.3, 0, r + 0.6, 0.6, r + 0.6);
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; b.put('toon', 'box', '#a49ac8', Math.cos(a) * (r + 0.3), h + 1.1, Math.sin(a) * (r + 0.3), 0.7, 1.0, 0.7, 0, -a); }
    b.put('flat', 'cone', '#5a3a7a', 0, h + 4.4, 0, r + 0.4, 6, r + 0.4);
    b.put('glow', 'cyl', C.white, 0, h - 1.2, 0, r + 0.05, 0.25, r + 0.05);
    b.put('toon', 'cyl6', C.woodDk, 0, h + 8.2, 0, 0.08, 2.4, 0.08);
    b.put('toon', 'box', C.trim, 0.7, h + 8.8, 0, 1.3, 0.8, 0.05);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2 + 0.5; b.put('glow', 'box', '#ffe56a', Math.cos(a) * r, h * 0.62, Math.sin(a) * r, 0.7, 1.2, 0.7, 0, -a); }
  },
  /** A gatehouse: the arch over the opening, banners on both faces, a neon line (the towers are tower()'s). */
  gatehouse(b, gh, y0) {
    const half = G.GATE_HALF, D = G.WALL_THICK + 1;
    b.at(gh.x, gh.y, (-gh.dir * Math.PI) / 180, 1, y0);
    b.put('flat', 'box', '#9a8cc0', 0, 9.3, 0, half * 2 + 3, 3.4, D);
    b.put('toon', 'arch', '#c8bce0', 0, 2.2, 0, half, half * 1.05, D / 0.36);
    b.put('toon', 'box', '#c8bce0', 0, 11.1, 0, half * 2 + 4, 0.3, D + 0.4);
    for (let k = 0; k < 9; k++) b.put('toon', 'box', '#a49ac8', -half - 1 + k * ((half * 2 + 2) / 8), 11.8, D / 2, 0.9, 1.0, 0.5);
    for (const s of [-1, 1]) for (const f of [-1, 1]) {
      b.put('toon', 'box', '#5a3a7a', s * (half - 1.6), 7.2, f * (D / 2 + 0.06), 2.2, 4.6, 0.08);
      b.put('glow', 'box', f > 0 ? C.trim : C.white, s * (half - 1.6), 7.9, f * (D / 2 + 0.11), 0.9, 0.9, 0.03);
    }
    for (const f of [-1, 1]) b.put('glow', 'box', C.cyan, 0, 8.0, f * (D / 2 + 0.04), half * 1.4, 0.18, 0.05);
  },
  /** The Send Flame: a stepped dais, four columns rising to a crown, the Flame floating in it (the flame itself is animated). */
  flame(b, f, y0) {
    b.at(f.x, f.y, 0, 1, y0);
    b.put('toon', 'cyl', '#c8bce0', 0, 0.25, 0, f.r, 0.5, f.r);
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.6, 0, f.r * 0.7, 0.3, f.r * 0.7);
    b.put('glow', 'thinring', C.trim, 0, 0.78, 0, f.r * 0.66, f.r * 0.66, f.r * 0.66, Math.PI / 2);
    b.put('glow', 'thinring', C.white, 0, 0.52, 0, f.r * 0.97, f.r * 0.97, f.r * 0.97, Math.PI / 2);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b.put('glow', 'box', k % 2 ? C.cyan : C.trim, Math.cos(a) * f.r * 0.4, 0.78, Math.sin(a) * f.r * 0.4, 2.2, 0.04, 0.3, 0, -a); }
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180, cx = Math.sin(a) * f.col, cz = -Math.cos(a) * f.col;
      b.put('toon', 'box', '#b7a8d8', cx, 1.2, cz, 2.4, 1.6, 2.4);
      b.put('flat', 'cyl6', '#8a7ab8', cx, 12.6, cz, 0.9, 22, 0.9);
      b.put('glow', 'cyl6', C.white, cx, 12.6, cz, 0.93, 0.3, 0.93);
      b.put('glow', 'cyl6', C.trim, cx, 20.4, cz, 0.93, 0.3, 0.93);
      b.put('flat', 'cyl6', '#8a7ab8', cx * 0.55, 26.4, cz * 0.55, 0.55, 8.4, 0.55, Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
    }
    b.put('toon', 'tor', '#c8bce0', 0, 24.5, 0, 6.3, 6.3, 6.3, Math.PI / 2);
    b.put('glow', 'thinring', C.trim, 0, 24.5, 0, 7.1, 7.1, 7.1 * 3, Math.PI / 2);
    b.put('flat', 'cone6', '#5a3a7a', 0, 32.2, 0, 1.4, 5.8, 1.4);
    b.put('glow', 'oct', C.trim, 0, 36, 0, 0.85, 1.7, 0.85);
    b.put('toon', 'cyl', '#b7a8d8', 0, 22.6, 0, 2.9, 0.8, 2.9); // the bowl the Flame burns over
    b.put('glow', 'cyl', '#ffb340', 0, 23.05, 0, 2.4, 0.12, 2.4);
  },
  booth(b, o, y0) { // a guild's booth: a counter, a back wall, an awning in its colour, its emblem on top
    b.at(o.x, o.y, o.ry, 1, y0);
    b.put('toon', 'box', '#8a7ab8', 0, 0.6, o.d / 2 - 0.7, o.w, 1.2, 1.2);
    b.put('toon', 'box', '#c8bce0', 0, 1.25, o.d / 2 - 0.7, o.w + 0.2, 0.12, 1.4);
    b.put('toon', 'box', '#3a2458', 0, 2.6, -o.d / 2 + 0.3, o.w - 0.4, 5.2, 0.3);
    for (const x of [-o.w / 2 + 0.25, o.w / 2 - 0.25]) for (const z of [-o.d / 2 + 0.3, o.d / 2 - 0.3]) b.put('toon', 'cyl6', '#5a3a7a', x, o.h / 2, z, 0.14, o.h, 0.14);
    b.put('toon', 'box', o.color, 0, o.h - 0.2, 0.2, o.w + 0.8, 0.25, o.d + 0.8, 0.18);
    b.put('glow', 'box', o.color, 0, o.h - 0.75, o.d / 2 + 0.55, o.w + 0.8, 0.12, 0.06);
    emblem(b, o.emblem, o.color, 0, o.h + 1.4, 0, 2.6);
  },
  stall(b, o, y0) { // a Barter Row stall: counter, shelves of goods, a striped canopy
    b.at(o.x, o.y, o.ry, 1, y0);
    b.put('toon', 'box', C.wood, 0, 0.6, o.d / 2 - 0.8, o.w, 1.2, 1.4);
    b.put('toon', 'box', '#5a3a7a', 0, o.h / 2, -o.d / 2 + 0.3, o.w, o.h, 0.5);
    for (const x of [-o.w / 2 + 0.2, o.w / 2 - 0.2]) b.put('toon', 'box', '#5a3a7a', x, o.h / 2, 0, 0.4, o.h, o.d);
    for (let k = 0; k < 6; k++) b.put('toon', 'box', k % 2 ? o.color : C.cream, -o.w / 2 + 1 + k * ((o.w - 2) / 5), o.h + 0.1, 0.4, (o.w - 1) / 6 + 0.1, 0.18, o.d + 1.4, 0.18);
    for (let s = 0; s < 3; s++) for (let k = 0; k < 7; k++) b.put('toon', k % 2 ? 'sph' : 'box', ['#ff8a3d', '#ffd23a', '#9aa6ff', '#ff6ad5', '#8ad43a'][(k + s) % 5], -o.w / 2 + 1.4 + k * ((o.w - 2.8) / 6), 1.6 + s * 1.1, -o.d / 2 + 0.9, 0.38);
    b.put('glow', 'box', o.color, 0, o.h - 0.8, o.d / 2 + 0.1, o.w - 1, 0.14, 0.06);
  },
  /** The Hall of Legends: two wings either side of the north avenue joined by an arch the street runs under. */
  legends(b, L, y0) {
    b.at(L.x, L.y, 0, 1, y0);
    for (const s of [-1, 1]) {
      const cx = s * L.wing, cz = -3;
      b.put('flat', 'box', '#9a8cc0', cx, L.h / 2, cz, L.w, L.h, L.d);
      b.put('flat', 'pyr', '#5a3a7a', cx, L.h + 2.6, cz, L.w * 0.78, 5.2, L.d * 0.78, 0, Math.PI / 4);
      for (let k = 0; k < 4; k++) b.put('toon', 'cyl', '#e8e0ff', cx - L.w / 2 + 1.6 + k * ((L.w - 3.2) / 3), 4.4, cz + L.d / 2 + 1.2, 0.45, 8.8, 0.45);
      b.put('toon', 'box', '#c8bce0', cx, 9.0, cz + L.d / 2 + 1.2, L.w + 0.6, 0.6, 1.6);
      b.put('glow', 'box', '#ffb340', cx, 7.2, cz + L.d / 2 + 0.05, L.w * 0.6, 0.2, 0.06);
    }
    b.put('toon', 'arch', '#c8bce0', 0, 3.4, -3, AVENUE_HALF + 1.4, (AVENUE_HALF + 1.4) * 0.8, 14 / 0.36);
    b.put('flat', 'box', '#9a8cc0', 0, 13.6, -3, (AVENUE_HALF + 2) * 2, 2.6, 14);
    b.put('glow', 'box', '#ffb340', 0, 13.6, 4.05, (AVENUE_HALF + 1) * 2 * 0.7, 0.3, 0.08);
    b.put('gem', 'oct', '#ffb340', 0, 16.8, -3, 1.2, 2.4, 1.2);
    b.put('toon', 'box', '#3a2458', 0, 11.2, 4.1, 9.6, 2.4, 0.12); // the board of names
  },
  /** The Shrine of Return: six pillars, a halo and a rune circle you wake on. */
  shrine(b, S, y0) {
    b.at(S.x, S.y, 0, 1, y0);
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.15, 0, S.r + 2, 0.3, S.r + 2);
    b.put('glow', 'thinring', '#c89a3a', 0, 0.33, 0, S.r * 0.62, S.r * 0.62, 1.2, Math.PI / 2);
    b.put('glow', 'thinring', '#2a9ab8', 0, 0.33, 0, S.r * 0.34, S.r * 0.34, 1.2, Math.PI / 2);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6, px = Math.cos(a) * S.r, pz = Math.sin(a) * S.r;
      b.put('toon', 'cyl', '#f4f0ff', px, S.h / 2, pz, 0.7, S.h, 0.7);
      b.put('toon', 'cyl', '#c8bce0', px, S.h + 0.2, pz, 1.0, 0.4, 1.0);
      b.put('glow', 'sph', '#e8b84a', px, S.h + 0.75, pz, 0.38);
    }
    b.put('glow', 'thinring', '#e8b84a', 0, S.h + 1.6, 0, S.r * 0.78, S.r * 0.78, S.r * 2.4, Math.PI / 2);
  },
  /** The Sage's Garden: a hedge ring, the pavilion, flower beds, the Sage's seat (the crystal trees are instanced). */
  garden(b, Gd, hedges, at) {
    for (const h of hedges) { b.at(h.disc[0], h.disc[1], -h.hedge, 1, at(h.disc[0], h.disc[1])); b.put('flat', 'box', '#2f9a46', 0, 1.1, 0, 2.0, 2.2, 2.4); b.put('flat', 'box', '#3cb050', 0, 2.25, 0, 1.8, 0.14, 2.2); }
    b.at(Gd.x, Gd.y, 0, 1, at(Gd.x, Gd.y));
    b.put('toon', 'cyl', '#d8d0ec', 0, 0.2, 0, Gd.pavilion, 0.4, Gd.pavilion);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.26; b.put('toon', 'cyl6', '#f4f0ff', Math.cos(a) * 6.4, 3.4, Math.sin(a) * 6.4, 0.3, 6.6, 0.3); }
    b.put('flat', 'cone6', '#3aa86a', 0, 7.9, 0, 8.2, 3.2, 8.2);
    b.put('glow', 'cyl6', C.trim, 0, 6.5, 0, 7.9, 0.14, 7.9);
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, r = 13; b.put('toon', 'sph', ['#ff6ad5', '#ffd23a', '#5ab4ff', '#ffffff', '#ff8a3d'][k % 5], Math.cos(a) * r, 0.5, Math.sin(a) * r, 0.45); b.put('flat', 'ico', '#3aa848', Math.cos(a) * r, 0.25, Math.sin(a) * r, 0.8, 0.4, 0.8); }
    b.put('flat', 'dod', '#8a80b0', 0, 0.75, -1, 1.2, 0.7, 1.2); // the Sage's seat
  },
  market(b, M, y0) { // Barter Row's covered street: posts and striped awnings over the avenue
    for (const m of M) {
      if (m.post) { b.at(m.post[0], m.post[1], 0, 1, y0); b.put('toon', 'cyl6', '#5a3a7a', 0, 3.6, 0, 0.35, 7.2, 0.35); b.put('glow', 'cyl6', C.trim, 0, 6.6, 0, 0.38, 0.12, 0.38); continue; }
      const [x0, x1, half, h] = m.roof, n = Math.round((x1 - x0) / 4.2);
      for (let k = 0; k < n; k++) {
        b.at(x0 + ((k + 0.5) * (x1 - x0)) / n, CY, 0, 1, y0);
        for (const s of [-1, 1]) b.put('toon', 'box', k % 2 ? C.white : C.trim, 0, h + 0.55, (s * half) / 2, (x1 - x0) / n + 0.05, 0.18, half + 0.4, s * 0.18);
      }
    }
  },
  bed(b, o, y0) {
    b.at(o.x, o.y, 0, 1, y0);
    b.put('toon', 'cyl', '#8a80a8', 0, 0.3, 0, o.r, 0.6, o.r);
    b.put('flat', 'cyl', '#5a4a2e', 0, 0.62, 0, o.r - 0.3, 0.06, o.r - 0.3);
    for (let k = 0; k < 9; k++) { const a = k * 2.4, d = (k % 3) * 0.9; b.at(o.x + Math.cos(a) * d, o.y + Math.sin(a) * d, k, 1.6, y0 + 0.6); BUILD.flowers(b); }
  },
};
function emblem(b, kind, color, x, y, z, s = 1) {
  const g = (p, ...a) => b.put('glow', p, color, x + (a[0] || 0) * s, y + (a[1] || 0) * s, z + (a[2] || 0) * s, ...a.slice(3).map((v, i) => (i < 3 ? v * s : v)));
  if (kind === 'sword') { g('box', 0, 0.1, 0, 0.08, 0.7, 0.04); g('box', 0, -0.2, 0, 0.32, 0.06, 0.06); }
  else if (kind === 'shield') g('cyl6', 0, 0, 0, 0.28, 0.06, 0.28, Math.PI / 2);
  else if (kind === 'orb' || kind === 'heart') g('sph', 0, 0, 0, 0.24);
  else if (kind === 'gem' || kind === 'cube') g(kind === 'gem' ? 'oct' : 'box', 0, 0, 0, 0.22, kind === 'gem' ? 0.36 : 0.3, 0.22, 0.5, 0.5);
  else if (kind === 'leaf') g('cone6', 0, 0, 0, 0.16, 0.5, 0.06, 0, 0, 0.5);
  else if (kind === 'fish') { g('sph', 0, 0, 0, 0.26, 0.14, 0.08); g('cone6', -0.32, 0, 0, 0.12, 0.2, 0.06, 0, 0, Math.PI / 2); }
  else if (kind === 'coin') g('cyl', 0, 0, 0, 0.24, 0.05, 0.24, Math.PI / 2);
  else if (kind === 'eye') g('sph', 0, 0, 0, 0.28, 0.14, 0.06);
  else if (kind === 'arch') g('arch', 0, -0.15, 0, 0.28, 0.28, 0.3);
  else g('cone6', 0, 0, 0, 0.18, 0.4, 0.18);
}

/* ---------- the crossings at their real heights ---------- */
function crossingArt(b, c, mended) {
  const [ax, ay, bx, by] = c.seg, len = Math.hypot(bx - ax, by - ay), ry = Math.atan2(bx - ax, by - ay);
  const yAt = (t) => deckY(c, ax + (bx - ax) * t, ay + (by - ay) * t);
  const step = c.kind === 'causeway' || c.kind === 'ford' ? 1.6 : 0.6, n = Math.max(2, Math.round(len / step));
  const piece = (k) => { const t = (k + 0.5) / n; return [ax + (bx - ax) * t, ay + (by - ay) * t, yAt(t)]; };
  const w = c.half * 2;
  if (c.kind === 'causeway' || c.kind === 'ford') { // stepping stones (the ford: a fallen span of rock, rim to rim)
    for (let k = 0; k < n; k++) {
      const [x, z, y] = piece(k), o = Math.sin(k * 2.1) * (c.kind === 'ford' ? 0.6 : 0.4);
      b.at(x, z, ry, 1, y);
      b.put('flat', 'dod', c.kind === 'ford' ? (k % 3 ? '#8a6a50' : '#a8805a') : '#4a6a8a', o, -0.35, 0, w * 0.52, 0.7, step * 0.75, 0, k);
      if (c.kind === 'ford') b.put('flat', 'dod', '#6a4a38', o * 0.5, -2.6, 0, w * 0.4, 2.4, step * 0.7, 0, k * 1.7); // (its underside)
      if (c.kind === 'causeway' && k % 4 === 1) b.put('glow', 'cyl6', C.white, o + w * 0.4, 0.15, 0, 0.06, 0.4, 0.06);
    }
    return;
  }
  if (c.kind === 'pier') {
    for (let k = 0; k < n; k++) { const [x, z, y] = piece(k); b.at(x, z, ry, 1, y); b.put('toon', 'box', k & 1 ? '#c8925e' : '#b98452', 0, -0.06, 0, w, 0.14, step * 0.92); }
    for (let t = 0.12; t <= 1; t += 0.14) for (const s of [-1, 1]) { b.at(ax + (bx - ax) * t, ay + (by - ay) * t, ry, 1, yAt(t)); b.put('toon', 'cyl6', C.woodDk, (s * w) / 2, -1.6, 0, 0.12, 3.4, 0.12); }
    b.at(bx, by, ry, 1, c.y1); b.put('toon', 'cyl6', C.woodDk, w / 2, 0.7, -0.3, 0.06, 1.4, 0.06); b.put('glow', 'sph', '#ffd23a', w / 2, 1.45, -0.3, 0.14);
    return;
  }
  const road = c.kind === 'road', sturdy = road || mended;
  for (let k = 0; k < n; k++) {
    const [x, z, y] = piece(k);
    b.at(x, z, ry, 1, y);
    if (sturdy) b.put('toon', 'box', road ? '#c8bce0' : k & 1 ? '#c8925e' : '#b98452', 0, -0.12, 0, w, 0.26, step * 1.02);
    else if (k % 5 !== 2) b.put('toon', 'box', k % 2 ? '#a07048' : '#8a5a38', 0, -0.1, 0, w * (0.72 + (k % 3) * 0.1), 0.12, step * 0.8, 0, 0, ((k % 3) - 1) * 0.05); // a broken span: planks with gaps
  }
  for (const s of [-1, 1]) {
    for (let t = 0; t <= 1.001; t += sturdy ? 0.1 : 0.2) { b.at(ax + (bx - ax) * t, ay + (by - ay) * t, ry, 1, yAt(t)); b.put('toon', road ? 'box' : 'cyl6', road ? '#9a8cc0' : C.woodDk, s * (w / 2), 0.55, 0, road ? 0.4 : 0.1, 1.1, road ? 0.4 : 0.1); }
    for (let k = 0; k < n - 1; k += 2) { const [x, z, y] = piece(k + 0.5); b.at(x, z, ry, 1, y); b.put(mended && !road ? 'glow' : 'toon', 'box', road ? '#9a8cc0' : mended ? C.trim : '#c8a878', s * (w / 2), sturdy ? 1.05 : 0.95 - Math.sin(((k + 1) / n) * Math.PI) * 0.4, 0, road ? 0.3 : 0.06, road ? 0.3 : 0.06, step * 2.05); }
  }
  if (road) { const [x, z, y] = piece((n - 1) / 2); b.at(x, z, ry, 1, y); b.put('toon', 'arch', '#8a7ab8', 0, -1.6, 0, w * 0.48, 1.6, len, 0, Math.PI / 2); }
  if (c.kind === 'gorge') for (const t of [0, 1]) { b.at(ax + (bx - ax) * t, ay + (by - ay) * t, ry, 1, yAt(t)); for (const s of [-1, 1]) b.put('toon', 'cyl6', C.woodDk, s * (w / 2 + 0.3), 1.2, 0, 0.22, 3.2, 0.22); } // the anchor posts
}

/* ---------- the whole land on a canvas, at once: the far land's colours (32 m), its hills shaded, the water (the
   maps show this for the moment the real picture takes to bake: js/meta/land/map-bake.js) ---------- */
function bakeMap(far, size = 1024) {
  const { grid, col, n, step } = far, m = n + 2, cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const sx = small.getContext('2d'), img = sx.createImageData(n, n), toS = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j + 1) * m + i + 1, shade = clamp(1 + (grid[k - 1] - grid[k + 1] - (grid[k - m] - grid[k + m])) * 0.012, 0.65, 1.3), o = (j * n + i) * 3, p = (j * n + i) * 4;
    img.data[p] = toS(Math.min(1, (col[o] / 255) * shade)); img.data[p + 1] = toS(Math.min(1, (col[o + 1] / 255) * shade)); img.data[p + 2] = toS(Math.min(1, (col[o + 2] / 255) * shade)); img.data[p + 3] = 255;
  }
  sx.putImageData(img, 0, 0);
  const x = cv.getContext('2d'), k = size / W;
  x.fillStyle = '#1f5cb0';
  x.fillRect(0, 0, size, size);
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(small, 0, 0, n, n, -0.5 * k * step, -0.5 * k * step, n * step * k, n * step * k);
  // the sea, the lakes and the rivers over it, crisp
  x.fillStyle = 'rgba(40,110,200,0.92)';
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (G.waterAt(i * step, j * step) === 'sea') x.fillRect((i - 0.5) * step * k, (j - 0.5) * step * k, step * k + 0.5, step * k + 0.5);
  const WC = { lake: '#3a86d8', pond: '#3a86d8', oasis: '#2ac0c8', bog: '#4a5a32', lava: '#ff7a2a' };
  for (const L of G.LAKES) { x.fillStyle = WC[L.kind] ?? WC.lake; x.beginPath(); x.ellipse(L.cx * k, L.cy * k, L.rx * k, L.ry * k, 0, 0, Math.PI * 2); x.fill(); }
  x.lineCap = x.lineJoin = 'round';
  for (const R of G.RIVERS) { x.strokeStyle = '#3a8ad8'; x.lineWidth = Math.max(1.5, R.w * k); x.beginPath(); R.pts.forEach(([a, b], i) => (i ? x.lineTo(a * k, b * k) : x.moveTo(a * k, b * k))); x.stroke(); }
  for (const f of G.RIFTS) { x.fillStyle = '#07040f'; x.beginPath(); x.ellipse(f.cx * k, f.cy * k, f.rx * k, f.ry * k, 0, 0, Math.PI * 2); x.fill(); x.strokeStyle = '#b45aff'; x.lineWidth = 1.5; x.stroke(); }
  return cv;
}
/**
 * A map picture of [x0, x0 + sw] × [z0, z0 + sh] drawn where it falls on a canvas S pixels a side: only the part in view
 * (a picture 2048 wide, zoomed in, isn't scaled whole).
 */
export function drawPicture(g, img, toX, toY, ppm, S, x0 = 0, z0 = 0, sw = W, sh = H) {
  const iw = img.width, ih = img.height, ox = x0 - toX(x0) / ppm, oz = z0 - toY(z0) / ppm; // (the world at the canvas's corner)
  const vx0 = Math.max(x0, ox), vx1 = Math.min(x0 + sw, ox + S / ppm), vz0 = Math.max(z0, oz), vz1 = Math.min(z0 + sh, oz + S / ppm);
  if (vx1 <= vx0 || vz1 <= vz0) return;
  g.drawImage(img, ((vx0 - x0) / sw) * iw, ((vz0 - z0) / sh) * ih, ((vx1 - vx0) / sw) * iw, ((vz1 - vz0) / sh) * ih, toX(vx0), toY(vz0), (vx1 - vx0) * ppm, (vz1 - vz0) * ppm);
}
// the lines' own: their dashes (filled in place, never a new array), each path's box (for leaving out the ones off the
// canvas), which roads are paths
const NO_DASH = [], DASH = [0, 0], PATH_BOX = new Map();
let PATH_SET = null;
function boxOf(R) {
  let b = PATH_BOX.get(R);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < R.pts.length; i++) { const p = R.pts[i]; b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
    PATH_BOX.set(R, b);
  }
  return b;
}
/** Is a path's box wholly off a canvas S pixels a side (S 0: not known, never)? */
function offCanvas(R, toX, toY, S) {
  if (!S) return false;
  const b = boxOf(R), pad = 12;
  return toX(b[2]) < -pad || toX(b[0]) > S + pad || toY(b[3]) < -pad || toY(b[1]) > S + pad;
}
function strokePts(x, pts, toX, toY) {
  x.beginPath();
  for (let i = 0; i < pts.length; i++) { const p = pts[i]; if (i) x.lineTo(toX(p[0]), toY(p[1])); else x.moveTo(toX(p[0]), toY(p[1])); }
  x.stroke();
}
/**
 * The roads (and any paths geo.js lays), the walls, the gates and the Flame over a map, in its own pixels (crisp at any
 * zoom). S: the canvas's size, when it's known (the paths and roads off it aren't drawn). No allocation: the minimap
 * draws this ten times a second.
 */
export function drawLines(x, toX, toY, ppm, S = 0) {
  x.save();
  x.lineCap = x.lineJoin = 'round';
  const paths = pathLists();
  PATH_SET ??= new Set(paths);
  if (paths.length) { // the paths between the villages: thin and dashed, under the roads
    x.strokeStyle = 'rgba(255,236,200,0.75)';
    DASH[0] = Math.max(3, 18 * ppm); DASH[1] = Math.max(3, 12 * ppm);
    x.setLineDash(DASH);
    for (let i = 0; i < paths.length; i++) { const R = paths[i]; if (offCanvas(R, toX, toY, S)) continue; x.lineWidth = Math.max(1, (R.w || 3) * ppm); strokePts(x, R.pts, toX, toY); }
    x.setLineDash(NO_DASH);
  }
  x.strokeStyle = 'rgba(255,240,210,0.85)';
  const roads = G.ROADS;
  for (let i = 0; i < roads.length; i++) {
    const R = roads[i];
    if (PATH_SET.has(R)) continue; // (geo.js counts the paths among its roads too)
    x.lineWidth = Math.max(1.2, R.w * ppm);
    if (R.pts) { if (!offCanvas(R, toX, toY, S)) strokePts(x, R.pts, toX, toY); continue; }
    if (R.broken) { DASH[0] = Math.max(4, 300 * ppm); DASH[1] = Math.max(3, 140 * ppm); x.setLineDash(DASH); }
    x.beginPath();
    x.arc(toX(CX), toY(CY), R.ring * ppm, 0, Math.PI * 2);
    x.stroke();
    if (R.broken) x.setLineDash(NO_DASH);
  }
  x.strokeStyle = '#ffffff';
  x.lineWidth = Math.max(1.5, G.WALL_THICK * ppm);
  x.beginPath();
  for (let i = 0; i < G.WALL.length; i++) { const p = G.WALL[i]; if (i) x.lineTo(toX(p[0]), toY(p[1])); else x.moveTo(toX(p[0]), toY(p[1])); }
  x.closePath();
  x.stroke();
  x.fillStyle = '#c8ff2e';
  for (let i = 0; i < G.GATES.length; i++) { const g = G.GATES[i]; x.beginPath(); x.arc(toX(g.at[0]), toY(g.at[1]), Math.max(2, G.GATE_HALF * ppm), 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#ffb340';
  x.beginPath();
  x.arc(toX(CX), toY(CY), Math.max(2.5, 10 * ppm), 0, Math.PI * 2);
  x.fill();
  x.restore();
}

export async function startArt(env) {
  const { scene, camera, PHONE, A, land, ground, colliders } = env;
  const at = (x, z) => ground.groundAt(x, z); // the ground as drawn
  const catalogue = await fetch('/meta/citadel-catalogue.json').then((r) => r.json()).catch(() => null);
  const TIER = (catalogue?.tiers || []).map((t) => new THREE.Color(t.color));
  const tierColor = (t) => TIER[t - 1] || new THREE.Color('#9affd8');
  const REGION_NAME = Object.fromEntries((catalogue?.regions || []).map((r) => [r.id, r]));
  const MATS = landMaterials();
  const beamMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const solid = []; // the colliders this file adds (the town, the crossings)
  const box = (o) => { const c = colliders.box(o); solid.push(c); return c; };
  const circle = (o) => { const c = colliders.circle(o); solid.push(c); return c; };

  /* ---------- kits: each world-state shape, built once, drawn instanced ---------- */
  const K = env.kits ?? null, made = (name, old) => (K ? K.plain(name) : kitOf(old));
  const BLOOM = Object.fromEntries(Object.keys(NODE_BLOOM).map((k) => [k, made(`bloom:${k}`, NODE_BLOOM[k])])); // (K: the land's own builds, js/meta/land/wild-kits.js)
  const FLAME = kitOf((b) => { b.put('glow', 'cone6', '#ffffff', 0, 4.1, 0, 0.45, 1.1, 0.45); b.put('glow', 'sph', '#ffffff', 0, 3.85, 0, 0.32); });
  const BEAM = new THREE.CylinderGeometry(0.7, 1.4, 140, 8, 1, true).translate(0, 76, 0);
  const CROP = made('crop', (b) => { b.put('toon', 'cyl6', '#3aa848', 0, 0.25, 0, 0.04, 0.5, 0.04); b.put('toon', 'sph', '#ffffff', 0, 0.55, 0, 0.16, 0.2, 0.16); b.put('toon', 'cone6', '#5ac84a', 0.1, 0.3, 0, 0.12, 0.3, 0.05, 0, 0, -0.8); });
  const STRUCT = {
    campfire: made('fire', (b) => { b.at(0, 0, 0, 1.6); SITE.camp(b); }), shrine: made('shrine', (b) => { b.at(0, 0, 0, 1.2); SITE.shrine(b); }), waystone: made('waystone', (b) => { b.at(0, 0, 0, 1.6); SITE.waystone(b); }),
    sign: made('sign', (b) => { b.at(0, 0, 0, 1.6); b.put('toon', 'cyl6', C.woodDk, 0, 0.7, 0, 0.06, 1.4, 0.06); b.put('toon', 'box', C.wood, 0, 1.25, 0, 1.1, 0.5, 0.08); b.put('glow', 'box', C.trim, 0, 1.25, 0.05, 0.9, 0.06, 0.02); }),
  };
  function addInstances(group, kit, list, colors, shadow = true) {
    if (!kit || !list.length) return [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), out = [];
    for (const [kind, geo] of kit) {
      const im = new THREE.InstancedMesh(geo, MATS[kind] ?? kind, list.length);
      list.forEach(([x, z, ry, sc, y = 0], i) => im.setMatrixAt(i, m4.compose(p.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), s.set(sc, sc, sc))));
      if (colors) list.forEach((_, i) => im.setColorAt(i, colors[i]));
      im.castShadow = shadow && kind !== 'glow';
      im.receiveShadow = kind !== 'glow';
      im.frustumCulled = false; // (spread over the whole land: one draw, the GPU skips what's off screen)
      group.add(im);
      out.push(im);
    }
    return out;
  }

  /* ---------- the Citadel (always there: it's where everyone starts) ---------- */
  const plan = A.plan;
  const citadel = new THREE.Group(), town = (await env.town?.({ plan, at, base: [CX, TOWN_Y, CY] })) ?? null; // (js/meta/land/citadel-town.js: the land builds its own, in stone)
  citadel.name = 'citadel';
  {
    const b = new Batch();
    if (town) {
      citadel.add(town.group);
      for (const o of town.steps) solid.push(colliders.disc({ ...o, tag: 'land:step' }));
      for (const o of town.posts) { const y = at(o.x, o.z); circle({ x: o.x, z: o.z, r: o.r, y0: y - 1, y1: y + o.h, walk: false, wall: true, tag: 'land:post' }); }
    } else {
    for (const w of plan.walls) TOWN.wall(b, w.a, w.b, Math.min(at(...w.a), at(...w.b)));
    for (const t of plan.towers) TOWN.tower(b, t.x, t.y, t.r, t.h, at(t.x, t.y));
    for (const gh of plan.gatehouses) { for (const [x, y] of gh.towers) TOWN.tower(b, x, y, 3.2, 12.5, at(x, y)); TOWN.gatehouse(b, gh, at(gh.x, gh.y)); }
    TOWN.flame(b, plan.flame, at(plan.flame.x, plan.flame.y));
    for (const o of plan.booths) TOWN.booth(b, o, at(o.x, o.y));
    for (const o of plan.stalls) TOWN.stall(b, o, at(o.x, o.y));
    TOWN.market(b, plan.market, TOWN_Y);
    TOWN.legends(b, plan.legends, at(plan.legends.x, plan.legends.y));
    TOWN.shrine(b, plan.shrine, at(plan.shrine.x, plan.shrine.y));
    TOWN.garden(b, plan.garden, plan.solids.filter((o) => o.hedge != null), at);
    for (const o of plan.beds) TOWN.bed(b, o, at(o.x, o.y));
    }
    // (the keepers, traders and gate wardens are the Universe's NPCs now: js/meta/social/npcs.js, at land.js npcPost)
    const ws = A.sites.waystones.find((w) => w.id === 'citadel-waystone');
    if (ws) { b.at(ws.x, ws.y, 0, 1.7, at(ws.x, ws.y)); SITE.waystone(b); }
    if (!town) {
    b.at(CX, CY, 0, 1, at(CX, CY)); // the plaza's neon ring
    b.put('glow', 'thinring', C.trim, 0, 0.06, 0, PLAZA_R - 1.2, PLAZA_R - 1.2, 2, Math.PI / 2);
    // the Universe's own lamps and benches, and its landmarks at the anchors
    const [lamp, bench] = await Promise.all([bakedModel('lamp'), bakedModel('bench')]);
    for (const l of plan.lamps) {
      b.at(l.x, l.y, 0, 1.15, at(l.x, l.y));
      if (lamp) putBaked(b, lamp.parts, 1, -lamp.box.min.y); else { b.put('toon', 'cyl6', '#3a2458', 0, 2, 0, 0.1, 4, 0.1); b.put('glow', 'sph', '#e8b060', 0, 4.2, 0, 0.2); }
    }
    for (const o of plan.benches) { b.at(o.x, o.y, o.ry, 1.2, at(o.x, o.y)); if (bench) putBaked(b, bench.parts, 1, -bench.box.min.y); else b.put('toon', 'box', C.wood, 0, 0.45, 0, 1.8, 0.1, 0.5); }
    await Promise.all(plan.buildings.map(async (o) => {
      const m = await bakedModel(o.model), y = at(o.x, o.y);
      b.at(o.x, o.y, o.ry, 1, y);
      if (!m) { b.put('toon', 'box', '#8a7ab8', 0, o.h / 2, 0, o.w, o.h, o.d); b.put('flat', 'pyr', o.color, 0, o.h + 2.5, 0, o.w * 0.75, 5, o.d * 0.75, 0, Math.PI / 4); return; }
      const [fw, fd] = m.entry.footprint || [16, 16], k = Math.min(o.w / fw, o.d / fd) * 1.02;
      putBaked(b, m.parts, k, -m.box.min.y * k);
    }));
    // a signboard over every door (their words: one atlas, below)
    for (const s of plan.signs) {
      b.at(s.x, s.y, s.ry, 1, at(s.x, s.y));
      b.put('toon', 'box', '#3a2458', 0, s.z, -0.06, s.w + 0.3, 1.3, 0.14);
      b.put('glow', 'box', C.trim, 0, s.z - 0.7, -0.04, s.w + 0.3, 0.08, 0.1);
      if (s.posts) for (const x of [-s.w / 2, s.w / 2]) b.put('toon', 'cyl6', '#3a2458', x, s.z / 2, -0.1, 0.09, s.z, 0.09);
    }
    }
    b.flush(citadel, MATS);
    // the town's colliders: the walls (a walkway on top), towers, buildings, stalls, booths, the arch, hedges, columns
    for (const o of plan.solids) {
      if (o.rect) {
        const [x, z, w, d, ry] = o.rect, y = at(x, z);
        box({ x, z, ry, hw: w / 2, hd: d / 2, y0: y + (o.y0 ?? -2), y1: y + o.h, walk: true, wall: true, tag: o.tag });
      } else {
        const [x, z, r] = o.disc, y = at(x, z);
        circle({ x, z, r, y0: y - 2, y1: y + o.h, walk: false, wall: true, tag: o.tag });
      }
    }
  }
  const crystal = await bakedModel('crystalTree');
  if (crystal && !town) addInstances(citadel, kitOf((bb) => putBaked(bb, crystal.parts, 1, -crystal.box.min.y)), plan.trees.map((t) => [t.x, t.y, 0.3, t.s, at(t.x, t.y)]), null, true);
  scene.add(citadel);
  // the signs' words: one atlas, one mesh
  {
    await document.fonts?.load?.('40px "Luckiest Guy"').catch(() => {});
    const rows = Math.ceil(plan.signs.length / 2), cv = document.createElement('canvas'), Q = PHONE ? 1 : 2; // (Q: how fine the lettering is)
    cv.width = 1024 * Q;
    cv.height = Math.max(64, THREE.MathUtils.ceilPowerOfTwo(rows * 64)) * Q;
    const x = cv.getContext('2d'), pos = [], uv = [], idx = [], tall = cv.height / Q;
    x.scale(Q, Q);
    plan.signs.forEach((s, i) => {
      const col = i % 2, row = Math.floor(i / 2), u0 = col * 512, v0 = row * 64;
      x.font = '40px "Luckiest Guy", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      let fs = 40;
      while (x.measureText(s.text).width > 480 && fs > 20) { fs -= 2; x.font = `${fs}px "Luckiest Guy", system-ui, sans-serif`; }
      x.fillStyle = town ? '#f0dcae' : '#fff4dc'; if (!town) { x.shadowColor = '#f4f6f0'; x.shadowBlur = 6; } x.fillText(s.text, u0 + 256, v0 + 34);
      const c = Math.cos(s.ry), sn = Math.sin(s.ry), wx = s.w, wy = s.w / 8, k = pos.length / 3, y0 = at(s.x, s.y) + s.z;
      // the board's own x runs (cos ry, -sin ry) on the ground; the words sit a hair out of its face, toward its front
      for (const [lx, ly] of [[-wx / 2, -wy / 2], [wx / 2, -wy / 2], [wx / 2, wy / 2], [-wx / 2, wy / 2]]) pos.push(s.x + lx * c + sn * 0.03, y0 + ly, s.y - lx * sn + c * 0.03);
      const U0 = u0 / 1024, U1 = (u0 + 512) / 1024, V0 = 1 - (v0 + 64) / tall, V1 = 1 - v0 / tall;
      uv.push(U0, V0, U1, V0, U1, V1, U0, V1);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = town ? 8 : 4;
    citadel.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.6 })));
  }
  // the Send Flame itself: alive, turning, breathing
  const own = town?.flame(), flame = own?.group ?? new THREE.Group();
  if (own) flame.userData.ring = own.ring;
  else {
    const b = new Batch();
    b.at(0, 0);
    b.put('glow', 'cone6', '#ffb340', 0, 3.0, 0, 2.2, 6.0, 2.2);
    b.put('glow', 'cone6', '#ffe08a', 0, 2.5, 0, 1.4, 4.5, 1.4);
    b.put('glow', 'sph', '#c8ff2e', 0, 0.9, 0, 1.7, 1.1, 1.7);
    b.flush(flame, MATS, { shadow: false });
    const ring = new THREE.Group(), rb = new Batch();
    rb.at(0, 0);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; rb.put('gem', 'oct', '#c8ff2e', Math.cos(a) * 4.6, 1 + (k % 2) * 1.2, Math.sin(a) * 4.6, 0.45, 1.05, 0.45); }
    rb.flush(ring, MATS, { shadow: false });
    flame.add(ring);
    flame.userData.ring = ring;
  }
  flame.position.set(CX, at(CX, CY) + 23.2, CY);
  scene.add(flame);

  /* ---------- the world state's own meshes: one instanced set each, for the whole land ---------- */
  const dyn = new THREE.Group(); dyn.name = 'worldState'; scene.add(dyn);
  const M4 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), EE = new THREE.Euler(), PP = new THREE.Vector3(), SS = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const setInst = (ims, i, x, y, z, ry, s) => { M4.compose(PP.set(x, y, z), QQ.setFromEuler(EE.set(0, ry, 0)), SS.set(s, s, s)); for (const im of ims) { im.setMatrixAt(i, s ? M4 : ZERO); im.instanceMatrix.needsUpdate = true; } };
  const setCol = (ims, i, col) => { for (const im of ims) { im.setColorAt(i, col); im.instanceColor.needsUpdate = true; } };
  const siteY = new Map(); // a site's ground (the land's own heightAt: exact)
  const yOf = (s) => { let y = siteY.get(s); if (y === undefined) siteY.set(s, (y = heightAt(s.x, s.y))); return y; };
  // node blooms: per skill, every node of that skill in the land
  const nodeAt = new Map(), blooms = []; // id → [its skill's set, index, node]
  for (const skill of Object.keys(NODE_BLOOM)) {
    const list = A.sites.nodes.filter((n) => n.skill === skill);
    const ims = addInstances(dyn, BLOOM[skill], list.map((n) => [n.x, n.y, G.hash(n.x, n.y, 3) * 6, 1, yOf(n)]), list.map((n) => tierColor(n.tier)), false);
    const all = { ims, list, up: new Uint8Array(list.length).fill(1), color: list.map((n) => tierColor(n.tier)) };
    blooms.push(all);
    list.forEach((n, i) => nodeAt.set(n.id, [all, i, n]));
  }
  const BLOOM_R = PHONE ? 300 : 440; // (how far off a node's bloom is drawn)
  let bloomAt = [1e9, 1e9], bloomDue = true;
  function showBlooms(px, pz) {
    if (!bloomDue && Math.hypot(px - bloomAt[0], pz - bloomAt[1]) < 40) return;
    bloomAt = [px, pz]; bloomDue = false;
    for (const { ims, list, up, color } of blooms) {
      let k = 0;
      list.forEach((n, i) => { if (!up[i] || Math.hypot(n.x - px, n.y - pz) > BLOOM_R) return; setInst(ims, k, n.x, yOf(n), n.y, G.hash(n.x, n.y, 3) * 6, 1); setCol(ims, k, color[i]); k++; });
      for (const im of ims) { im.count = k; im.visible = k > 0; }
    }
  }
  // beacons: a flame on every tower and a beam of light when it's held (seen from kilometres off)
  const beacons = A.sites.beacons, BS = 2; // (the towers are twice the first land's: landmarks across the country)
  const flames = addInstances(dyn, FLAME, beacons.map((b) => [b.x, b.y, 0, BS, yOf(b)]), beacons.map(() => new THREE.Color('#5a4a6a')), false);
  const beams = new THREE.InstancedMesh(BEAM, beamMat, beacons.length);
  beacons.forEach((b, i) => { beams.setMatrixAt(i, ZERO); beams.setColorAt(i, new THREE.Color('#ffffff')); });
  beams.frustumCulled = false;
  dyn.add(beams);
  const beaconIdx = new Map(beacons.map((b, i) => [b.id, i]));
  // plots: nine sprouts per plot, growing from the planting
  const plots = A.sites.plots, crops = addInstances(dyn, CROP, plots.flatMap((p) => Array.from({ length: 9 }, () => [p.x, p.y, 0, 0])), plots.flatMap(() => Array.from({ length: 9 }, () => new THREE.Color('#5ac84a'))), false);
  const farmAt = [plots.reduce((a, p) => a + p.x, 0) / plots.length, plots.reduce((a, p) => a + p.y, 0) / plots.length], CROP_R = 320;
  // structures players build: a pool per kind
  const POOL = 96, pools = {};
  for (const [k, kit] of Object.entries(STRUCT)) pools[k] = { ims: addInstances(dyn, kit, Array.from({ length: POOL }, () => [0, 0, 0, 0]), null, true), used: new Map(), free: [...Array(POOL).keys()].reverse() };
  const trim = (pool) => { const n = pool.used.size ? Math.max(...pool.used.values()) + 1 : 0; for (const im of pool.ims) { im.count = n; im.visible = n > 0; } }; // (none of a kind built: none drawn)
  for (const p of Object.values(pools)) trim(p);
  const structTags = new Map(); // a sign's phrase, as a tag when you're near

  /* ---------- the crossings: every bridge, the ford, the piers and causeways at their real heights (and their decks) ---------- */
  const crossGroup = new THREE.Group();
  crossGroup.name = 'crossings';
  scene.add(crossGroup);
  const boardwalks = A.sites.bridges.filter((b) => b.bog).map((b) => { const a = Math.atan2(CY - b.y, CX - b.x), y = yOf(b) + 0.3; return { kind: 'pier', id: b.id, seg: [b.x - Math.cos(a) * 9, b.y - Math.sin(a) * 9, b.x + Math.cos(a) * 9, b.y + Math.sin(a) * 9], half: 1.6, y0: y, y1: y, arch: 0 }; });
  const allCross = [...A.crossings, ...boardwalks];
  const midOf = (c) => [(c.seg[0] + c.seg[2]) / 2, (c.seg[1] + c.seg[3]) / 2];
  /** The bridge site a 'bridge' structure mends: the one it names, else the nearest. */
  const bridgeOf = (s) => allCross.find((c) => c.id === s.site || c.id === s.id)
    || allCross.filter((c) => c.kind === 'gorge' || c.kind === 'bridge').map((c) => [c, Math.hypot(midOf(c)[0] - s.x, midOf(c)[1] - s.y)]).sort((a, b) => a[1] - b[1]).find(([, d]) => d < 6)?.[0];
  const mendedBridge = (id) => [...STATE.structures.values()].some((s) => s.kind === 'bridge' && bridgeOf(s)?.id === id);
  function drawCrossings() {
    for (const o of [...crossGroup.children]) { crossGroup.remove(o); o.geometry?.dispose(); }
    const b = new Batch();
    for (const c of allCross) crossingArt(b, c, c.kind === 'road' || mendedBridge(c.id));
    b.flush(crossGroup, MATS);
  }
  const spans = new Map(); // crossing id → its meshes (each crossing its own, drawn when it's in view)
  function* drawSpans() {
    for (const c of allCross) {
      yield;
      const whole = c.kind === 'road' || mendedBridge(c.id), was = spans.get(c.id);
      if (was?.whole === whole) continue;
      was?.dispose();
      spans.set(c.id, { whole, ...K.span(crossGroup, c, whole, (t) => deckY(c, c.seg[0] + (c.seg[2] - c.seg[0]) * t, c.seg[1] + (c.seg[3] - c.seg[1]) * t)) });
    }
  }
  const redraw = () => (K ? atOnce(drawSpans()) : drawCrossings());
  if (K) await inSteps(drawSpans());
  else drawCrossings();
  for (const c of A.crossings) { // (decks: walkable over the water and the chasm; rails keep you on)
    const [ax, az, bx, bz] = c.seg;
    solid.push(colliders.deck({ ax, az, bx, bz, width: c.half * 2, arch: c.arch || 0, y: c.y0, dy: c.y1 - c.y0, tag: `land:${c.kind}` }));
  }

  /* ---------- the sites, by 512 m tile: drawn (and solid) while their tile is within reach ---------- */
  const TILE = 512, siteTiles = new Map(); // tile key → [[kind, site]]
  const tileKey = (x, z) => `${Math.floor(x / TILE)}:${Math.floor(z / TILE)}`;
  const inTile = (k, e) => (siteTiles.get(tileKey(e.x, e.y)) ?? siteTiles.set(tileKey(e.x, e.y), []).get(tileKey(e.x, e.y))).push([k, e]);
  for (const [kind, list] of Object.entries(A.sites)) for (const s of list) if (s.region !== 'citadel' && kind !== 'villages' && kind !== 'bridges' && kind !== 'plots') inTile(kind, s);
  const campsById = new Map(A.camps.map((c) => [c.id, c]));
  { const P = A.sites.plots, x0 = Math.min(...P.map((p) => p.x)) - 1.5, y0 = Math.min(...P.map((p) => p.y)) - 1.5, x1 = Math.max(...P.map((p) => p.x + p.w)) + 1.5, y1 = Math.max(...P.map((p) => p.y + p.h)) + 1.5; inTile('farm', { x: (x0 + x1) / 2, y: (y0 + y1) / 2, x0, y0, x1, y1 }); }
  for (const f of G.RIFTS) inTile('rift', { x: f.cx, y: f.cy, f });
  inTile('ascendant', { x: G.ASCENDANT.at[0], y: G.ASCENDANT.at[1] });
  const built = new Map(); // tile key → { group, cols }
  const SITE_R = PHONE ? 520 : 820;
  /** A tile's sites, built a few ms at a time (a generator: the frame goes on between its slices). */
  function* tileJob(key) {
    const group = new THREE.Group(), b = new Batch(), cols = [];
    group.name = `sites-${key}`;
    let t0 = performance.now();
    for (const [kind, s] of siteTiles.get(key) ?? []) {
      if (performance.now() - t0 > 2.5) { yield; t0 = performance.now(); }
      const r = G.hash(s.x, s.y, 3) * 6, y = kind === 'rift' || kind === 'farm' ? 0 : yOf(s);
      if (kind === 'nodes') { if (K) continue; b.at(s.x, s.y, r, 1, y); NODE_BASE[s.skill](b); }
      else if (kind === 'beacons') { b.at(s.x, s.y, 0, BS, y); if (!K) SITE.beacon(b); cols.push(colliders.circle({ x: s.x, z: s.y, r: 0.6 * BS, y0: y - 1, y1: y + 3.4 * BS, walk: true, tag: 'land:beacon' })); }
      else if (kind === 'shrines') { b.at(s.x, s.y, r, 1.7, y); if (!K) SITE.shrine(b); }
      else if (kind === 'waystones') { b.at(s.x, s.y, r, 1.7, y); if (!K) SITE.waystone(b); cols.push(colliders.circle({ x: s.x, z: s.y, r: 0.7, y0: y - 1, y1: y + 4.5, tag: 'land:waystone' })); }
      else if (kind === 'camps') {
        b.at(s.x, s.y, r, 1.6, y);
        if (!K) SITE.camp(b);
        for (const t of campsById.get(s.id)?.props ?? []) { const ty = at(t.x, t.y); b.at(t.x, t.y, t.r, t.s, ty); if (!K) BUILD.tent(b); cols.push(colliders.circle({ x: t.x, z: t.y, r: t.b, y0: ty - 1, y1: ty + 3.4, tag: 'land:tent' })); }
      }
      else if (kind === 'posts') { const ry = Math.atan2(CX - s.x, CY - s.y); b.at(s.x, s.y, ry, 1.5, y); if (!K) SITE.post(b); cols.push(colliders.box({ x: s.x, z: s.y, ry, hw: 1.7, hd: 0.8, y0: y - 1, y1: y + 1.6, tag: 'land:post' })); }
      else if (kind === 'merchants') { const ry = Math.atan2(CX - s.x, CY - s.y); b.at(s.x, s.y, ry, 1.5, y); if (!K) SITE.merchant(b); cols.push(colliders.box({ x: s.x, z: s.y, ry, hw: 1.8, hd: 1.0, y0: y - 1, y1: y + 1.6, tag: 'land:cart' })); }
      else if (kind === 'ascendant') { b.at(s.x, s.y, 0, 2.6, y); if (!K) SITE.ascendant(b); }
      else if (kind === 'rift' && K) K.place(group, MATS, ({ base }) => K.riftLip(base, s.f, at));
      else if (kind === 'farm' && K) K.place(group, MATS, ({ base }) => K.fence(base, [[s.x0, s.y0, s.x1, s.y0], [s.x0, s.y1, s.x1, s.y1], [s.x0, s.y0, s.x0, s.y1], [s.x1, s.y0, s.x1, s.y1]], at));
      else if (kind === 'rift') { const f = s.f; for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2, x = f.cx + Math.cos(a) * (f.rx + 2), z = f.cy + Math.sin(a) * (f.ry + 2); b.at(x, z, a, 2.2, at(x, z)); b.put('glow', 'oct', k % 2 ? '#b45aff' : '#ff2bd6', 0, 0.4 + (k % 3) * 0.3, 0, 0.12, 0.5, 0.12, 0.3, a); } }
      else if (kind === 'farm') { // posts and a rail round the 24 plots, a gate in the middle of each side
        const run = (ax, az, bx, bz) => {
          const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 1.6);
          for (let k = 0; k < n; k++) {
            const t0 = k / n, t1 = (k + 1) / n;
            if (Math.abs((t0 + t1) / 2 - 0.5) < 0.05) continue;
            const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
            b.at(x0, z0, 0, 1, at(x0, z0)); b.put('toon', 'box', '#e0a060', 0, 0.55, 0, 0.16, 1.1, 0.16);
            b.at((x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0), 1, at((x0 + x1) / 2, (z0 + z1) / 2)); b.put('toon', 'box', C.wood, 0, 0.75, 0, 0.09, 0.09, Math.hypot(x1 - x0, z1 - z0) + 0.1);
          }
        };
        run(s.x0, s.y0, s.x1, s.y0); run(s.x0, s.y1, s.x1, s.y1); run(s.x0, s.y0, s.x0, s.y1); run(s.x1, s.y0, s.x1, s.y1);
      }
    }
    yield;
    b.flush(group, MATS);
    scene.add(group);
    built.set(key, { group, cols });
  }
  const buildTile = (key) => { const j = tileJob(key); while (!j.next().done); };
  let tiling = null; // { key, job } the tile on its way
  function dropTile(key) {
    const t = built.get(key);
    if (!t) return;
    scene.remove(t.group);
    t.group.traverse((o) => o.isMesh && o.geometry.dispose());
    for (const c of t.cols) colliders.remove(c);
    built.delete(key);
  }
  const tileDist = (key, x, z) => { const [i, j] = key.split(':').map(Number); return Math.hypot(Math.max(i * TILE - x, 0, x - (i + 1) * TILE), Math.max(j * TILE - z, 0, z - (j + 1) * TILE)); };
  { const P0 = env.P; for (const key of siteTiles.keys()) if (tileDist(key, P0.x, P0.z) < 200) buildTile(key); } // (the first ones at once)

  /* ---------- the hooks, applied ---------- */
  const unlit = new THREE.Color('#5a4a6a');
  ENGINE = {
    beacon(id) {
      const i = beaconIdx.get(id), b = beacons[i];
      if (i == null) return;
      const st = STATE.beacons.get(id), lit = !!(st && (!st.until || st.until > Date.now()));
      const col = lit ? holderColor(st.account ?? st.name) : unlit;
      setCol(flames, i, col);
      setInst(flames, i, b.x, yOf(b), b.y, 0, lit ? BS : BS * 0.55);
      beams.setColorAt(i, col); beams.instanceColor.needsUpdate = true;
      beams.setMatrixAt(i, lit ? M4.makeTranslation(b.x, yOf(b), b.y) : ZERO); beams.instanceMatrix.needsUpdate = true;
    },
    node(id) {
      const e = nodeAt.get(id);
      if (!e) return;
      const [all, i] = e;
      all.up[i] = STATE.nodes.get(id) ? 0 : 1; bloomDue = true;
    },
    structure(id, gone) {
      const s = STATE.structures.get(id) || gone;
      if (!s) return;
      if (s.kind === 'bridge') { redraw(); return; } // a mended bridge at a bridge site
      if (s.kind === 'water') { if (STATE.structures.has(id)) splashAt(s.x, s.y); return; }
      const pool = pools[s.kind];
      if (!pool) return;
      if (!STATE.structures.has(id)) { // removed
        const i = pool.used.get(id);
        if (i != null) { setInst(pool.ims, i, 0, 0, 0, 0, 0); pool.used.delete(id); pool.free.push(i); trim(pool); }
        const tag = structTags.get(id); if (tag) { tag.el.remove(); structTags.delete(id); }
        return;
      }
      let i = pool.used.get(id);
      if (i == null) { i = pool.free.pop(); if (i == null) return; pool.used.set(id, i); trim(pool); }
      setInst(pool.ims, i, s.x, heightAt(s.x, s.y), s.y, G.hash(Math.round(s.x), Math.round(s.y), 9) * 6, 1);
      if (s.kind === 'sign' && s.phrase && env.labelsEl && !structTags.has(id)) {
        const el = document.createElement('div');
        el.className = 'tag sign';
        el.textContent = s.phrase;
        if (s.name) { const sm = document.createElement('small'); sm.textContent = s.name; el.appendChild(sm); }
        el.hidden = true;
        env.labelsEl.appendChild(el);
        structTags.set(id, { el, x: s.x, z: s.y });
      }
    },
    plot() { showCrops(); },
    info() {
      return { tiles: built.size, nodes: nodeAt.size, beacons: beacons.length, region: curRegion, colliders: solid.length, weather: weather?.info?.(), land: land.stats(), scenery: env.scenery?.stats?.() };
    },
  };
  /** The sprouts of the plots that are planted, when you're near the farm (nothing planted: nothing drawn). */
  function showCrops() {
    const now = Date.now(), near = Math.hypot(env.P.x - farmAt[0], env.P.z - farmAt[1]) < CROP_R;
    let n = 0;
    for (const p of near ? plots : []) {
      const st = STATE.plots.get(p.id);
      if (!st) continue;
      const tier = Number(String(st.crop ?? '').match(/(\d+)/)?.[1] || 1);
      const grow = clamp((now - (st.plantedAt || now)) / (30 * tier * 60000 * (1 - 0.1 * Math.min(3, st.waters || 0))), 0, 1);
      const col = tierColor(tier).clone().lerp(new THREE.Color('#5ac84a'), 1 - grow);
      for (let k = 0; k < 9; k++, n++) {
        const x = p.x + 0.7 + (k % 3) * 1.3, z = p.y + 0.7 + Math.floor(k / 3) * 1.3;
        setInst(crops, n, x, heightAt(x, z), z, k * 1.3, 0.35 + 0.85 * grow);
        setCol(crops, n, col);
      }
    }
    for (const im of crops) { im.count = n; im.visible = n > 0; }
  }
  for (const id of STATE.beacons.keys()) ENGINE.beacon(id);
  beacons.forEach((b) => ENGINE.beacon(b.id));
  for (const id of STATE.nodes.keys()) ENGINE.node(id);
  for (const id of STATE.structures.keys()) ENGINE.structure(id);
  showCrops();
  const splashes = [];
  function splashAt(x, z) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 6, 24), new THREE.MeshBasicMaterial({ color: '#c8f0ff', transparent: true }));
    m.rotation.x = Math.PI / 2; m.position.set(x, heightAt(x, z) + 0.3, z); scene.add(m); splashes.push({ m, t: 0 });
  }

  /* ---------- the maps ---------- */
  // the picture: the far land's (32 m) at once, then the land baked at its real resolution off the page's thread
  // (map-bake.js: 2048² here, 1024² on a phone; kept in the browser's cache per layout), swapped in when it's ready
  let mapCv = null, sharp = null;
  const mapInfo = { from: 'far', w: land.far.n, ms: 0 };
  let gone = false;
  requestLandMap(PHONE ? 1024 : 2048).then((r) => {
    if (!r || gone) return; // (the land went before it came: the next visit asks again)
    sharp = r.img;
    mapCv = null; // (the stand-in goes)
    Object.assign(mapInfo, { from: r.from, w: r.w, ms: r.ms, workerMs: r.workerMs ?? null, key: r.key });
  }).catch((e) => console.warn('the Sendlands map could not bake', e));
  /** The whole land's picture: the real one once it's baked, the far land's until then. */
  const mapCanvas = () => sharp ?? (mapCv ??= bakeMap(land.far));
  /**
   * The whole land (or a part of it) on a canvas: the ground, the roads, paths and walls, the rings, every region's name
   * and level band, every site, and the live state (map-live.js: beacons and their holders, your waystones, graves,
   * quests, the others, you). view: { cx, cz, span } (metres; default all of it). o: { live, hits, t, others }.
   * fullMap.detail: { img, x0, z0, span } (a window baked finer, map.js) is drawn over the picture where it is.
   */
  function drawFull(cv, view = null, o = {}) {
    const S = cv.width, span = view?.span ?? W, vx = view?.cx ?? CX, vz = view?.cz ?? CY, ppm = S / span;
    const toX = (x) => (x - vx) * ppm + S / 2, toY = (z) => (z - vz) * ppm + S / 2;
    const css = cv.getBoundingClientRect().width || 600, k = S / css, big = Math.max(1, 13 / ((30 * css) / S)); // names never under 13 css px
    const x = cv.getContext('2d');
    x.fillStyle = '#1f5cb0';
    x.fillRect(0, 0, S, S);
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    drawPicture(x, mapCanvas(), toX, toY, ppm, S);
    const d = fullMap.detail;
    if (d && d.span >= span * 0.5) drawPicture(x, d.img, toX, toY, ppm, S, d.x0, d.z0, d.span, d.span);
    drawLines(x, toX, toY, ppm, S);
    // the rims of the rings, faint
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.setLineDash([6 * k, 8 * k]); x.lineWidth = 2 * k;
    for (const r of [G.LAND.ring1, G.LAND.ring2]) { x.beginPath(); x.arc(toX(CX), toY(CY), r * ppm, 0, Math.PI * 2); x.stroke(); }
    x.setLineDash([]);
    // region names and level bands at each region's middle (faded once you're zoomed in among the sites)
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.globalAlpha = span < 2400 ? 0.55 : 1;
    for (const R of G.REGIONS) {
      const info = REGION_NAME[R.id], lv = G.LEVELS[R.id];
      let cx = CX, cy = CY;
      if (R.ring) { const mid = R.ring === 1 ? (G.LAND.wallR + G.LAND.ring1) / 2 + 6 * G.K : R.ring === 2 ? (G.LAND.ring1 + G.LAND.ring2) / 2 : (G.LAND.ring2 + G.LAND.rimR) / 2 - 2 * G.K; [cx, cy] = G.polar((R.from + ((((R.to - R.from + 360) % 360) || 360) / 2)) % 360, mid); }
      else cy = CY + 10 * G.K;
      const name = info?.name || R.id, f1 = Math.round(30 * big * (S / 1024)), f2 = Math.round(22 * big * (S / 1024)), lx = toX(cx), ly = toY(cy);
      if (lx < -200 || ly < -100 || lx > S + 200 || ly > S + 100) continue;
      x.font = `400 ${f1}px 'Luckiest Guy', sans-serif`;
      x.lineWidth = 6; x.strokeStyle = '#12031a'; x.strokeText(name, lx, ly - f1 * 0.4); x.fillStyle = '#ffffff'; x.fillText(name, lx, ly - f1 * 0.4);
      const band = R.ring ? `Lv ${lv[0]}–${lv[1]}${R.ring === 3 ? ' · PvP' : ''}` : 'Safe';
      x.font = `400 ${f2}px 'Luckiest Guy', sans-serif`; x.lineWidth = 5; x.strokeText(band, lx, ly + f2 * 0.75); x.fillStyle = R.ring === 3 ? '#ff8a8a' : R.ring ? '#c8ff2e' : '#9fe0ff'; x.fillText(band, lx, ly + f2 * 0.75);
    }
    x.globalAlpha = 1;
    // every site, the live state, you
    const live = o.live ?? STATE.live?.live?.() ?? null;
    if (live && o.others) live.others = o.others;
    drawOverlay(x, { toX, toY, ppm, S, k, span, t: o.t ?? performance.now() / 1000 }, live, { hits: o.hits, you: { x: env.P.x, z: env.P.z, yaw: null } });
  }
  const fullMap = { open() {}, isOpen: () => false, draw: drawFull, detail: null };

  /* ---------- weather, ambience, the region you're in ---------- */
  const weather = createWeather({ THREE, scene, camera, hemi: env.hemi, sun: env.sun, PHONE, bloom: env.bloom, airK: env.airK, groundAt: at });
  const ambience = createAmbience({ THREE, scene, PHONE, A, MATS, Batch, K, groundAt: at, walkable: (x, z) => ground.walkable(x, z) });
  let curRegion = null;
  const $ = (id) => document.getElementById(id);

  let lastPlots = 0, tilesAt = 0;
  const P = env.P;
  function update(dt, now) {
    const t = now / 1000, px = P.x, pz = P.z;
    // the sites round you: a tile at a time
    if (tiling) { if (timed('siteTile', () => tiling.job.next()).done) tiling = null; }
    else if (now - tilesAt > 400) {
      tilesAt = now;
      let best = null, bd = Infinity;
      for (const key of siteTiles.keys()) {
        const d = tileDist(key, px, pz);
        if (built.has(key)) { if (d > SITE_R * 1.3) dropTile(key); }
        else if (d < SITE_R && d < bd) (bd = d), (best = key);
      }
      if (best) tiling = { key: best, job: tileJob(best) };
    }
    showBlooms(px, pz);
    // the Flame breathes and turns
    flame.rotation.y = t * 0.6;
    flame.scale.setScalar(1 + Math.sin(t * 2.3) * 0.06 + Math.sin(t * 5.1) * 0.03);
    flame.userData.ring.rotation.y = -t * 1.3;
    flame.userData.ring.position.y = Math.sin(t * 1.1) * 0.6;
    for (let i = 0; i < splashes.length; i++) { const s = splashes[i]; s.t += dt; s.m.scale.setScalar(1 + s.t * 2); s.m.material.opacity = Math.max(0, 1 - s.t); if (s.t > 1) { scene.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); splashes.splice(i--, 1); } }
    if (now - lastPlots > 2000) { lastPlots = now; showCrops(); for (const id of STATE.beacons.keys()) ENGINE.beacon(id); }
    for (const tag of structTags.values()) {
      const pos = Math.hypot(tag.x - px, tag.z - pz) < 24 ? env.toScreen(tag.x, at(tag.x, tag.z) + 3.2, tag.z) : null;
      tag.el.hidden = !pos;
      if (pos) tag.el.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
    }
    // where you are: the title, the weather, the sounds
    const region = G.regionAt(px, pz);
    if (region !== curRegion) {
      curRegion = region;
      const name = REGION_NAME[region]?.name || region;
      if ($('areaTitle')) $('areaTitle').textContent = name;
      if ($('miniLabel')) $('miniLabel').textContent = name;
    }
    weather.update(dt, t, region, STATE.noise[region] || 0, P, REGION_NAME[region]);
    ambience.update(dt, t, region, P, REGION_NAME[region]);
  }
  const api = {
    update, mapCanvas, info: ENGINE.info, fullMap, regionAt: G.regionAt,
    mapLines: drawLines, mapPicture: drawPicture, mapInfo,
    /** The maps' live state and travel (world.js mapLive through art.setLive), or null before the systems start. */
    liveSource: () => STATE.live,
    dispose() {
      gone = true;
      stopBaking();
      STATE.live = null; // (the old systems' closures go with them)
      fullMap.detail?.img?.close?.();
      fullMap.detail = null;
      sharp = mapCv = null; // (the picture itself stays with map-bake.js for the next visit)
      for (const c of solid) colliders.remove(c);
      for (const k of [...built.keys()]) dropTile(k);
      scene.remove(citadel, flame, dyn, crossGroup);
    },
  };
  window.__land = { art, ...api }; // for tests and screenshots
  return api;
}
