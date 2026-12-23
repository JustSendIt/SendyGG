// The living map: everything on the world map that moves on its own, and the hooks that keep
// it cheap. world.js mounts it once and calls view() whenever the camera moves.
//
//   mountLife({ world, cam, before, buildings, labels, badge }) → { view(ox, oy, z, vw, vh), destroy() }
//     world      the .world element (gets data-lod: near | mid | far)
//     cam        the camera element (world coordinates); two layers are added to it:
//                .life-ground (under the buildings) and .life-sky (over them)
//     before     the buildings layer (the ground layer goes in just before it)
//     buildings  { id: the building's button }   labels { id: its name label }
//     badge(id)  → truthy when something is ready to collect there (meta.js badgeOf)
//
// What it does (STYLE.md §5 and §7):
//   - culls: a building whose box is off screen gets .cull (its anim-* stop), a sprite gets .off;
//   - level of detail: far out (zoom < 0.55) the buildings' small idle loops stop too;
//   - family colours: every building and its label get data-fam and --fam (the label's cap);
//   - ready beacons: .is-ready on a building and its label while badge(id) says so;
//   - ambient life: the windmill's and pumps' sails, boats in the strait, frogs at the ponds,
//     fish in the river, coin carts on the money roads, tumbleweeds, clouds, birds, sea glints,
//     and Sendy's fly-bys; in Send Town, friends chatting (their bubbles pop up), hearts and
//     rockets popping off the Wall, and LED tickers scrolling.
//     Every sprite is a small HTML box whose motion is a CSS transform (or a Web Animation of
//     one), so the compositor runs it without repainting the map.
import { MAP } from "./layout.js";
import { BUILDINGS } from "./buildings.js";
import { CAT_OF, CATEGORIES, FAMILIES } from "./style.js";
import { terrainSpots, roadPoints, millParts, CLOUDS } from "./terrain.js";
import { kit, svgBounds, r1, P } from "./kit.js";
import { C, INK, mat, rng } from "./palette.js";
import { reducedMotion as reduced } from "../../helpers.js";

// ---------------------------------------------------------------- sprite art (kit-drawn, cached)
const ART = new Map();
/** A kit drawing as { svg, w, h, ax, ay } with a tight viewBox (ax, ay = the drawing's origin inside it). */
function art(key, fn, pad = 4, box = null) {
  let a = ART.get(key);
  if (a) return a;
  const k = kit({ seed: [...key].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) & 0xffff });
  fn(k);
  const [x0, y0, x1, y1] = box ?? svgBounds(`<g>${k.body()}</g>`);
  const w = Math.ceil(x1 - x0 + 2 * pad), h = Math.ceil(y1 - y0 + 2 * pad), ax = r1(-x0 + pad), ay = r1(-y0 + pad);
  a = { w, h, ax, ay, svg: k.svg({ w, h, ax, ay, attrs: ' aria-hidden="true" focusable="false"' }) };
  ART.set(key, a);
  return a;
}
const boatArt = (sail) => art("boat" + sail, (k) => {
  const hull = mat("#a5683a", 0.26, 0.36);
  k.path("M-19 -4L19 -4Q15 6 4 7L-6 7Q-15 6 -19 -4Z", hull.l);
  k.flat(() => { k.path("M-19 -4L19 -4L18 -1.5L-18 -1.5Z", C.cream, { ns: true }); k.path("M2 -1.5L18 -1.5Q14 6 4 7Z", hull.r, { ns: true }); });
  k.line([[0, -4], [0, -38]], C.woodD, 1.8);
  k.path("M1.5 -36L17 -9L1.5 -8Z", sail);
  k.path("M-1.5 -33L-14 -9L-1.5 -8Z", "#f4f7ff");
  k.flat(() => { k.sMark(7.5, -15.5, 4.2, INK); k.path("M1.5 -36L17 -9L12 -9L1.5 -27Z", "#ffffff", { ns: true, op: 0.35 }); });
  k.poly([[0, -38], [8, -36], [0, -33]], C.gold, { sw: 1 });
});
const cartArt = (gold) => art("cart" + gold, (k) => {
  // a timber hand-cart heaped with coins ($SEND lime, or Kingdom gold), a pennant on its tail
  const wood = mat(C.woodL, 0.26, 0.36);
  k.line([[-15, -14], [-15, -30]], C.woodD, 1.6);
  k.poly([[-15, -30], [-5, -27], [-15, -24]], gold ? C.gold : C.lime2, { sw: 1.1 });
  for (const x of [-10, 10]) {
    k.circ(x, 0, 6, C.woodD, { sw: 1.4 });
    k.flat(() => { for (let i = 0; i < 4; i++) { const t = (i / 4) * Math.PI; k.stroke([[x + Math.cos(t) * 5, Math.sin(t) * 5], [x - Math.cos(t) * 5, -Math.sin(t) * 5]], C.woodL, 1.1); } });
    k.circ(x, 0, 1.6, C.gold, { ns: true });
  }
  k.path("M-17 -15L17 -15L14 -3L-14 -3Z", wood.l);
  k.flat(() => { k.path("M-17 -15L17 -15L16.4 -12.6L-16.4 -12.6Z", gold ? C.goldD : C.limeD, { ns: true }); k.stroke([[-6, -12], [-5, -4]], wood.lo, 1); k.stroke([[6, -12], [5, -4]], wood.lo, 1); });
  const heap = [[-11, -16.5], [-4, -17], [3, -17], [10, -16.5], [-7, -21], [0, -21.5], [7, -21]];
  for (const [x, y] of heap) gold ? k.circ(x, y, 3.8, C.gold, { sw: 1.1 }) : k.sendCoin(x, y, 3.9);
  if (gold) k.circ(0, -26, 4.6, C.goldL, { sw: 1.2 });
  else k.sendCoin(0, -26.5, 5.2);
});
const frogArt = () => art("frog", (k) => {
  const g = mat("#5bb83a", 0.3, 0.38);
  k.ell(0, -3, 6.5, 4.6, g.l, { sw: 1.4 });
  k.flat(() => k.ell(1.6, -2.2, 4.4, 2.8, g.r, { ns: true, op: 0.7 }));
  for (const x of [-3, 3]) { k.circ(x, -7.4, 2.4, g.t, { sw: 1.2 }); k.flat(() => k.circ(x + 0.4, -7.6, 1.1, INK, { ns: true })); }
  k.flat(() => k.stroke([[-2.6, -1.6], [0, -0.6], [2.6, -1.6]], INK, 0.9));
});
const fishArt = () => art("fish", (k) => {
  k.path("M-7 0Q-2 -5 5 0Q-2 5 -7 0Z", C.flame, { sw: 1.2 });
  k.path("M5 0L10 -4L9 0L10 4Z", "#ffc24a", { sw: 1.1 });
  k.flat(() => k.circ(-3.6, -0.8, 0.9, INK, { ns: true }));
});
const tumbleArt = () => art("tumble", (k) => {
  k.circ(0, 0, 8, "#c9a46a", { op: 0.95 });
  k.flat(() => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      k.stroke([[Math.cos(a) * 7, Math.sin(a) * 7], [Math.cos(a + 2.4) * 6, Math.sin(a + 2.4) * 6], [Math.cos(a + 1.1) * 3, Math.sin(a + 1.1) * 3]], "#8a6a3a", 1.1);
    }
  });
}, 3, [-9, -9, 9, 9]);
const cloudArt = () => art("cloud", (k) => {
  const blobs = [[-26, 0, 16], [-8, -10, 20], [14, -6, 18], [30, 2, 13], [0, 4, 16]];
  for (const [x, y, r] of blobs) k.circ(x, y, r, "#f6f3ff", { ns: true });
  k.flat(() => { k.path("M-40 6Q0 22 42 6L42 12Q0 26 -40 12Z", "#cfc6ea", { ns: true, op: 0.9 }); k.circ(-12, -16, 6, "#ffffff", { ns: true, op: 0.9 }); });
});
const birdArt = () => art("birds", (k) => {
  for (const [x, y, s] of [[0, 0, 1], [16, 6, 0.8], [-12, 8, 0.7]]) k.stroke([[x - 7 * s, y - 3 * s], [x - 3 * s, y - 4 * s], [x, y], [x + 3 * s, y - 4 * s], [x + 7 * s, y - 3 * s]], INK, 2.2 * s);
}, 3, [-14, -8, 24, 12]);
const glintArt = () => art("glint", (k) => k.spark(0, 0, 6, "#ffffff", { cls: "" }), 2, [-7, -7, 7, 7]);
const sendyArt = () => art("sendy", (k) => k.sendy(0, 0, 20, { wave: true }));
const trailArt = () => art("trail", (k) => { k.spark(0, 0, 10, C.lime2, { cls: "" }); k.spark(0, 0, 4.5, "#ffffff", { cls: "" }); }, 2, [-11, -11, 11, 11]);
// Send Town
const SKINS = ["#f0c49a", "#c98a5a", "#8a5a3a", "#f6d6b8"], SHIRTS = [C.lime2, C.gold, C.pink, C.cyan, "#f4f7ff", C.eth], HAIRS = [INK, "#5a3a22", "#c98a52", "#3a2416"];
/** A few friends standing together (feet on the ground at 0, 0). */
const crowdArt = (seed) => art("crowd" + seed, (k) => {
  const R = rng(seed * 7 + 3), n = 2 + (seed % 2);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 9 + (R() - 0.5) * 2, y = (i % 2) * 3, s = 1.05, w = 3.2 * s, h = 8 * s;
    const shirt = SHIRTS[Math.floor(R() * SHIRTS.length)], skin = SKINS[Math.floor(R() * SKINS.length)], hair = HAIRS[Math.floor(R() * HAIRS.length)];
    k.path(`M${r1(x - w)} ${r1(y)}L${r1(x - w * 0.9)} ${r1(y - h * 0.72)}Q${r1(x)} ${r1(y - h * 1.02)} ${r1(x + w * 0.9)} ${r1(y - h * 0.72)}L${r1(x + w)} ${r1(y)}Z`, shirt, { sw: 1.1 });
    k.circ(x, y - h - 2.6 * s, 2.7 * s, skin, { sw: 1.1 });
    k.flat(() => k.path(`M${r1(x - 2.7 * s)} ${r1(y - h - 2.4 * s)}Q${r1(x)} ${r1(y - h - 6.6 * s)} ${r1(x + 2.7 * s)} ${r1(y - h - 2.4 * s)}Z`, hair, { ns: true }));
  }
});
/** A speech bubble (tail at 0, 0) holding a heart, a rocket, a $SEND coin or "…". */
const bubbleArt = (kind) => art("bubble" + kind, (k) => {
  const w = 11, h = 8, bx = 3, by = -4 - h;
  k.path(`M${bx - w} ${by}Q${bx - w} ${by - h} ${bx} ${by - h}Q${bx + w} ${by - h} ${bx + w} ${by}Q${bx + w} ${by + h} ${bx} ${by + h}L0 0L${bx - 4} ${by + h * 0.9}Q${bx - w} ${by + h * 0.7} ${bx - w} ${by}Z`, "#ffffff", { sw: 1.2 });
  k.flat(() => {
    if (kind === 0) for (const dx of [-5, 0, 5]) k.circ(bx + dx, by, 1.5, INK, { ns: true });
    else if (kind === 1) k.path(`M${bx} ${by + 5}Q${bx - 7} ${by} ${bx - 5} ${by - 3}Q${bx - 3} ${by - 6} ${bx} ${by - 2.6}Q${bx + 3} ${by - 6} ${bx + 5} ${by - 3}Q${bx + 7} ${by} ${bx} ${by + 5}Z`, C.pink, { ns: true });
  });
  if (kind === 2) k.rocket(bx, by + 1, 3.6, { flame: false, deg: 35 });
  if (kind === 3) k.sendCoin(bx, by, 4.6);
});
/** A reaction that floats off the Wall: a heart, the Send rocket or a lime flame. */
const reactArt = (kind) => art("react" + kind, (k) => {
  if (kind === 0) k.path("M0 7Q-9 0 -7 -4Q-5 -8 0 -3.4Q5 -8 7 -4Q9 0 0 7Z", C.pink, { sw: 1.3 });
  else if (kind === 1) k.rocket(0, 2, 5.2, { flame: false, deg: 25 });
  else { k.path("M0 7Q-7 4 -5 -2Q-3 -6 -1 -10Q0 -5 3 -6Q7 -1 5 3Q4 6 0 7Z", "#ff8a2a", { sw: 1.3 }); k.flat(() => k.path("M0 6Q-3 4 -2 0Q0 -3 1 -2Q3 1 2 3Q1 5 0 6Z", "#ffe066", { ns: true })); }
}, 3);
/** An LED ticker board on two posts, in the left-face plane (its window is filled by the scrolling strip). */
const TICK_W = 66, TICK_Z = [22, 34];
const tickerArt = () => art("ticker", (k) => {
  const F = (u, z) => P(u - TICK_W / 2, 0, z);
  for (const u of [6, TICK_W - 6]) k.line([F(u, 0), F(u, TICK_Z[0])], C.ink3, 2.4);
  k.poly([F(-2, TICK_Z[0] - 2), F(TICK_W + 2, TICK_Z[0] - 2), F(TICK_W + 2, TICK_Z[1] + 2), F(-2, TICK_Z[1] + 2)], "#14170f", { sw: 1.4 });
  k.flat(() => k.poly([F(-1, TICK_Z[0] - 1), F(TICK_W + 1, TICK_Z[0] - 1), F(TICK_W + 1, TICK_Z[1] + 1), F(-1, TICK_Z[1] + 1)], "none", { sc: C.lime2, sw: 1.4, op: 0.9 }));
});
const tickerStrip = (n) => {
  // n cells: an up or down mark and a price bar, in lime or red (a flat SVG, 12 px a cell)
  let d = "";
  for (let i = 0; i < n; i++) {
    const x = i * 12, up = (i * 7) % 3 !== 1, c = up ? C.lime2 : C.red;
    d += up ? `<path d="M${x + 1} ${8}L${x + 3.5} ${3}L${x + 6} ${8}Z" fill="${c}"/>` : `<path d="M${x + 1} ${3}L${x + 3.5} ${8}L${x + 6} ${3}Z" fill="${c}"/>`;
    d += `<rect x="${x + 7}" y="${4}" width="${2 + ((i * 5) % 4)}" height="3" fill="${c}" opacity=".85"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n * 12} 11" width="${n * 12}" height="11" aria-hidden="true">${d}</svg>`;
};

// ---------------------------------------------------------------- geometry
function inPoly(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const pathLen = (pts) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

// ---------------------------------------------------------------- mount
export function mountLife({ world, cam, before, buildings, labels, badge }) {
  const ground = document.createElement("div");
  ground.className = "world-life life-ground";
  ground.setAttribute("aria-hidden", "true");
  const sky = document.createElement("div");
  sky.className = "world-life life-sky";
  sky.setAttribute("aria-hidden", "true");
  if (before?.parentNode === cam) cam.insertBefore(ground, before);
  else cam.append(ground);
  cam.append(sky);

  // --- buildings: family colours, anchors, culling boxes ---
  const blds = [];
  for (const [id, el] of Object.entries(buildings)) {
    const cat = CAT_OF[id];
    const famKey = CATEGORIES[cat]?.family;
    const fam = FAMILIES[famKey];
    const B = BUILDINGS[id];
    if (fam) {
      el.dataset.fam = famKey;
      el.style.setProperty("--fam", fam.color);
      el.dataset.cat = cat;
    }
    if (B) {
      el.style.setProperty("--ax", B.anchor[0]);
      el.style.setProperty("--ay", B.anchor[1]);
    }
    const label = labels?.[id];
    if (label && fam) {
      label.dataset.fam = famKey;
      label.style.setProperty("--fam", fam.color);
    }
    blds.push({ id, el, label, x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0, w: parseFloat(el.style.width) || 0, h: parseFloat(el.style.height) || 0, off: null, ready: false });
  }

  // --- ready beacons ---
  const ready = () => {
    for (const b of blds) {
      let r = false;
      try { r = Boolean(badge?.(b.id)); } catch {}
      if (r === b.ready) continue;
      b.ready = r;
      b.el.classList.toggle("is-ready", r);
      b.label?.classList.toggle("is-ready", r);
    }
  };
  ready();
  const readyIv = setInterval(ready, 2000);

  // --- sprites ---
  const sprites = []; // { el, x0, y0, x1, y1 (world box), off, anims: [Animation] }
  /** A sprite at world (x, y) (its drawing's origin), in layer L. inner = extra wrapper classes for CSS motion. */
  function sprite(L, a, x, y, cls, o = {}) {
    const el = document.createElement("div");
    el.className = `lf ${cls}`;
    el.style.cssText = `left:${r1(x - a.ax)}px;top:${r1(y - a.ay)}px;width:${a.w}px;height:${a.h}px;${o.style ?? ""}`;
    el.innerHTML = o.wrap ? `<div class="lf-in ${o.wrap}" style="${o.inStyle ?? ""}">${a.svg}</div>` : a.svg;
    L.append(el);
    const reach = o.reach ?? 0; // how far its motion carries it from home (world units)
    const s = { el, x0: x - a.ax - reach, y0: y - a.ay - reach, x1: x - a.ax + a.w + reach, y1: y - a.ay + a.h + reach, off: null, anims: [] };
    sprites.push(s);
    return s;
  }
  const spots = terrainSpots();

  // the windmill and the wind pumps: still bodies, turning sails
  try {
    const parts = millParts();
    const mill = (p, [x, y], dur, R0) => {
      const [x0, y0, x1, y1] = svgBounds(`<g>${p.body.body()}</g>`);
      const body = { w: Math.ceil(x1 - x0 + 8), h: Math.ceil(y1 - y0 + 8), ax: r1(-x0 + 4), ay: r1(-y0 + 4) };
      body.svg = p.body.svg({ ...body, attrs: ' aria-hidden="true"' });
      sprite(ground, body, x, y, "lf-mill");
      const sails = { w: 2 * R0, h: 2 * R0, ax: R0 - p.hub[0], ay: R0 - p.hub[1] };
      sails.svg = p.sails.svg({ ...sails, attrs: ' aria-hidden="true"' });
      sprite(ground, sails, x, y, "lf-sails", { style: `--d:${dur}s` });
    };
    mill(parts.windmill, spots.windmill, 7, 50);
    for (const p of spots.pumps) mill(parts.pump, p, 5, 21);
  } catch (e) {
    console.warn("life: mills", e);
  }

  // boats in the strait, each sailing its own reach between the bridges
  const crossings = MAP.paths
    .filter(([a, b]) => !["town", "sendlings"].includes(MAP.locations[a]?.region) && !["town", "sendlings"].includes(MAP.locations[b]?.region))
    .map(([a, b]) => (MAP.locations[a]?.region === "frontier") !== (MAP.locations[b]?.region === "frontier") && roadPoints(a, b))
    .filter(Boolean)
    .map((pts) => pts.reduce((best, p) => (Math.abs(p[1] - 1890) < Math.abs(best[1] - 1890) ? p : best))[0])
    .sort((p, q) => p - q);
  const reaches = [];
  const xs = [140, ...crossings, 2860];
  for (let i = 0; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > 260) reaches.push([xs[i] + 90, xs[i + 1] - 90]);
  const sails = [C.lime2, C.pink, C.gold, C.cyan];
  reaches.forEach(([a, b], i) => {
    if (i % 2 && reaches.length > 3) return;
    const y = 1886 + (i % 2) * 14, len = b - a, dur = Math.max(26, len / 9);
    const s = sprite(ground, boatArt(sails[i % sails.length]), a, y, "lf-boat", { wrap: "lf-sail", inStyle: `--len:${len}px;--d:${dur.toFixed(1)}s;animation-delay:-${(i * 7.3) % dur}s`, reach: 0 });
    s.x1 += len;
  });

  // frogs at the ponds, fish in the river
  const R = rng(4242);
  for (const [x, y, r] of spots.ponds ?? []) {
    sprite(ground, frogArt(), x + r * 1.18, y + r * 0.34, "lf-frog", { wrap: "lf-hop", inStyle: `animation-delay:-${(R() * 6).toFixed(1)}s` });
  }
  const river = spots.river ?? [];
  for (const t of [0.3, 0.52, 0.74]) {
    const p = river[Math.floor(t * (river.length - 1))];
    if (p) sprite(ground, fishArt(), p[0], p[1], "lf-fish", { wrap: "lf-jump", inStyle: `animation-delay:-${(R() * 7).toFixed(1)}s` });
  }

  // coin carts on the money roads (fees on their way): $SEND in the Valley and the Frontier, gold in the Kingdom
  const carts = [["amm", "feeRouter"], ["feeRouter", "pol"], ["farm", "revenue"], ["revenue", "staking"], ["referral", "farm"], ["gauge", "revenue"], ["feeLocker", "crier"], ["lendVault", "lending"], ["stats", "market"], ["treasure", "shop"], ["shop", "craft"]];
  for (const [a, b] of carts) {
    const pts = roadPoints(a, b);
    if (!pts) continue;
    const gold = MAP.locations[a]?.region === "kingdom";
    const s = sprite(ground, cartArt(gold), pts[0][0], pts[0][1], "lf-cart");
    const xs2 = pts.map((p) => p[0]), ys2 = pts.map((p) => p[1]);
    Object.assign(s, { x0: Math.min(...xs2) - 20, y0: Math.min(...ys2) - 30, x1: Math.max(...xs2) + 20, y1: Math.max(...ys2) + 10 });
    const n = pts.length, len = pathLen(pts);
    const frames = pts.map((p, i) => ({ transform: `translate(${r1(p[0] - pts[0][0])}px, ${r1(p[1] - pts[0][1])}px)`, opacity: i < 2 || i > n - 3 ? 0 : 1, offset: i / (n - 1) }));
    s.make = () => s.el.animate(frames, { duration: (len / 38) * 1000, iterations: Infinity, delay: -R() * 9000, easing: "linear" });
  }

  // tumbleweeds rolling down the Frontier's streets
  for (const [a, b] of [["harvest", "feeLocker"], ["market", "lendVault"], ["airdrop", "lockVault"]]) {
    const pts = roadPoints(a, b);
    if (!pts) continue;
    const s = sprite(ground, tumbleArt(), pts[0][0], pts[0][1] - 4, "lf-tumble", { wrap: "lf-roll" });
    const xs2 = pts.map((p) => p[0]), ys2 = pts.map((p) => p[1]);
    Object.assign(s, { x0: Math.min(...xs2) - 20, y0: Math.min(...ys2) - 20, x1: Math.max(...xs2) + 20, y1: Math.max(...ys2) + 20 });
    const n = pts.length;
    const frames = pts.map((p, i) => ({ transform: `translate(${r1(p[0] - pts[0][0])}px, ${r1(p[1] - pts[0][1])}px)`, opacity: i < 2 || i > n - 3 ? 0 : 1, offset: i / (n - 1) }));
    s.make = () => s.el.animate(frames, { duration: (pathLen(pts) / 55) * 1000, iterations: Infinity, delay: -R() * 20000, easing: "linear", endDelay: 6000 });
  }

  // glints on the sea, in the strait and round the coasts
  const isle = spots.isle, fisle = spots.fisle, tisle = spots.tisle, pisle = spots.pisle;
  let glints = 0;
  for (let i = 0; i < 400 && glints < 22; i++) {
    const x = 60 + R() * (MAP.width - 120), y = 40 + R() * (MAP.height - 80);
    if ([isle, fisle, tisle, pisle].some((p) => p && (inPoly(x, y - 90, p) || inPoly(x, y + 10, p)))) continue;
    if (x < 200 && y < 200) continue; // the compass
    sprite(ground, glintArt(), x, y, "lf-glint", { style: `animation-delay:-${(R() * 5).toFixed(2)}s;animation-duration:${(3.5 + R() * 3).toFixed(2)}s` });
    glints++;
  }

  // clouds and birds over the sea
  for (const [x, y, sc] of CLOUDS) {
    sprite(sky, cloudArt(), x, y, "lf-cloud", { wrap: "lf-drift", inStyle: `--s:${sc};animation-delay:-${(R() * 60).toFixed(1)}s`, reach: 170 });
  }
  for (const [x, y, dx] of [[300, 420, 900], [1900, 260, -700], [600, 1500, 800], [2200, 2100, -900], [3300, 380, 700]]) {
    const s = sprite(sky, birdArt(), x, y, "lf-birds", { wrap: "lf-flap" });
    Object.assign(s, { x0: Math.min(x, x + dx) - 40, x1: Math.max(x, x + dx) + 40, y0: y - 120, y1: y + 60 });
    s.make = () => s.el.animate([{ transform: "translate(0,0)", opacity: 0 }, { opacity: 1, offset: 0.08 }, { transform: `translate(${dx * 0.5}px,-40px)`, offset: 0.5 }, { opacity: 1, offset: 0.92 }, { transform: `translate(${dx}px,0)`, opacity: 0 }], { duration: Math.abs(dx) * 45, iterations: Infinity, delay: -R() * 30000 });
  }

  // --- Send Town: friends chatting, reactions off the Wall, LED tickers ---
  try {
    const RT = rng(5150);
    const town = Object.entries(MAP.locations).filter(([, L]) => L.region === "town");
    const boxes = Object.entries(MAP.locations).filter(([id]) => BUILDINGS[id]).map(([id, L]) => {
      const B = BUILDINGS[id], w = B.w * L.scale, h = B.h * L.scale, x = L.x - w * B.anchor[0], y = L.y - h * B.anchor[1];
      return [x + w * 0.08, y + h * 0.15, x + w * 0.92, y + h + 40]; // its art and the strip for its name
    });
    const roadsT = (spots.roads ?? []).filter((r) => MAP.locations[r.a]?.region === "town" || MAP.locations[r.b]?.region === "town");
    const nearRoad = (x, y, m) => roadsT.some((r) => r.pts.some((p, i) => i && Math.hypot(x - (p[0] + r.pts[i - 1][0]) / 2, y - (p[1] + r.pts[i - 1][1]) / 2) < m + 6));
    const used = [...(spots.townProps ?? [])];
    const clear = (x, y, m) => tisle && inPoly(x, y, tisle) && inPoly(x, y + 20, tisle) && !boxes.some(([a, b, c, d]) => x > a - m && x < c + m && y > b - m && y < d + m) && !nearRoad(x, y, 16) && !used.some(([a, b]) => Math.hypot(a - x, (b - y) * 1.5) < m + 14);
    const pick = (cands, n, m) => {
      const out = [];
      for (const [x, y] of cands) {
        if (out.length >= n) break;
        if (!clear(x, y, m)) continue;
        out.push([x, y]);
        used.push([x, y]);
      }
      return out;
    };
    // friends chatting: round the plaza first (that's where people meet), then by the parks and the avenues
    const sq = spots.plazaSquare, cands = [];
    if (sq) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2 + 0.13; for (const f of [0.78, 0.62]) cands.push([sq[0] + Math.cos(a) * (sq[2] - 8) * f, sq[1] + Math.sin(a) * (sq[2] - 8) * 0.5 * f]); }
    for (const [x, y, rx, ry] of spots.parks ?? []) for (const [dx, dy] of [[-0.5, 0], [0.5, 0], [0, 0.5], [0, -0.5]]) cands.push([x + dx * rx, y + dy * ry]);
    for (let i = 0; i < 160; i++) cands.push([3150 + RT() * 920, 640 + RT() * 1480]);
    pick(cands, 9, 10).forEach(([x, y], i) => {
      sprite(ground, crowdArt(i), x, y, "lf-crowd");
      if (i % 3 === 2) return; // not everyone is talking at once
      const b = bubbleArt(i % 4);
      sprite(sky, b, x + 6, y - 20, "lf-chat", { style: `--d:${(6 + RT() * 4).toFixed(1)}s;animation-delay:-${(RT() * 8).toFixed(1)}s;transform-origin:${r1(b.ax)}px ${r1(b.ay)}px` });
    });
    // reactions popping off the Wall's screen
    const W = MAP.locations.wall;
    if (W) {
      const ox = W.x + 27 * W.scale / 0.72, oy = W.y - 62 * W.scale / 0.72;
      [0, 1, 2].forEach((kind, i) => sprite(sky, reactArt(kind), ox + (i % 3) * 5 - 4, oy + (i % 2) * 10, "lf-react", { style: `--dx:${(i % 2 ? 1 : -1) * (6 + i * 3)}px;animation-delay:-${(i * 1.5).toFixed(1)}s`, reach: 70 }));
    }
    // LED tickers: by the Calls Exchange and on the plaza's edge, their strips scrolling
    const tk = tickerArt(), strip = tickerStrip(20), STRIP = 20 * 12;
    const tickers = pick([[3420, 1640], [3440, 1620], [3150 + 270, 1600], [3720, 1180], [3740, 1360], [3420, 1180], [3700, 1620], [3460, 900]], 2, 16);
    for (const [x, y] of tickers) {
      const s = sprite(ground, tk, x, y, "lf-ticker");
      // the window over the board's face: the strip slides along it, sheared to the face's slope
      const win = document.createElement("div");
      win.className = "lf-tick-win";
      const [u0, z0] = [2, TICK_Z[0] + 0.5], top = P(u0 - TICK_W / 2, 0, TICK_Z[1] - 0.5);
      win.style.cssText = `left:${r1(top[0] + tk.ax)}px;top:${r1(top[1] + tk.ay)}px;width:${TICK_W - 4}px;height:${TICK_Z[1] - z0}px`;
      win.innerHTML = `<div class="lf-tick" style="--len:-${STRIP}px">${strip}${strip}</div>`;
      s.el.append(win);
    }
  } catch (e) {
    console.warn("life: town", e);
  }

  // --- Sendy's fly-bys: now and then he rockets across the view, trailing lime sparks ---
  let view = { ox: 0, oy: 0, z: 1, vw: 0, vh: 0 };
  let flyT = 0;
  const flyAt = () => 25000 + Math.random() * 35000;
  function flyby() {
    clearTimeout(flyT);
    flyT = setTimeout(flyby, flyAt());
    if (reduced() || document.hidden || !world.isConnected || !view.vw) return;
    const { ox, oy, z, vw, vh } = view;
    const wx0 = -ox / z, wy0 = -oy / z, ww = vw / z, wh = vh / z;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const a = sendyArt(), t = trailArt();
    const yA = wy0 + wh * (0.18 + Math.random() * 0.3), yB = wy0 + wh * (0.12 + Math.random() * 0.35);
    const xA = dir > 0 ? wx0 - 80 : wx0 + ww + 80, xB = dir > 0 ? wx0 + ww + 80 : wx0 - 80;
    const sc = Math.max(1.15, Math.min(2.4, 1.1 / z)); // he stays about 60 px on screen at every zoom
    const steps = 9, arc = wh * 0.12;
    const at = (i) => { const u = i / steps; return [xA + (xB - xA) * u, yA + (yB - yA) * u - Math.sin(u * Math.PI) * arc + Math.sin(u * Math.PI * 4) * 10]; };
    const dur = 6500;
    const mk = (art2, cls, delay, extra) => {
      const el = document.createElement("div");
      el.className = `lf ${cls}`;
      el.style.cssText = `left:${r1(xA - art2.ax)}px;top:${r1(yA - art2.ay)}px;width:${art2.w}px;height:${art2.h}px`;
      el.innerHTML = art2.svg;
      sky.append(el);
      const frames = Array.from({ length: steps + 1 }, (_, i) => {
        const [x, y] = at(i);
        return { transform: `translate(${r1(x - xA)}px, ${r1(y - yA)}px) rotate(${dir * (12 + 8 * Math.sin((i / steps) * Math.PI * 4))}deg) scale(${extra?.(i) ?? sc}) scaleX(${-dir})` };
      });
      const an = el.animate(frames, { duration: dur, delay, easing: "linear", fill: "both" });
      an.onfinish = an.oncancel = () => el.remove();
      return an;
    };
    for (let i = 3; i >= 1; i--) mk(t, "lf-trail", i * 110, () => sc * (1 - i * 0.18));
    mk(a, "lf-sendy", 0);
  }
  flyT = setTimeout(flyby, 4500 + Math.random() * 4000);

  // --- start the Web Animations of the sprites that have one ---
  const start = () => {
    for (const s of sprites) if (s.make && !s.anim && !reduced()) s.anim = s.make();
  };
  start();
  const onMotion = () => {
    const r = reduced();
    for (const s of sprites) {
      if (r && s.anim) { s.anim.cancel(); s.anim = null; }
    }
    if (!r) start();
  };
  const motionWatch = new MutationObserver(onMotion); // the game's own switch (html.motion-off)
  motionWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const motionQuery = matchMedia("(prefers-reduced-motion: reduce)"); // and the system's
  motionQuery.addEventListener?.("change", onMotion);

  // --- culling and level of detail, from the camera ---
  let lod = "";
  return {
    view(ox, oy, z, vw, vh) {
      view = { ox, oy, z, vw, vh };
      const m = 140; // keep things just outside the view running, so nothing pops in
      for (const b of blds) {
        const x0 = ox + b.x * z, y0 = oy + b.y * z, x1 = x0 + b.w * z, y1 = y0 + b.h * z;
        const off = x1 < -m || y1 < -m || x0 > vw + m || y0 > vh + m;
        if (off !== b.off) {
          b.off = off;
          b.el.classList.toggle("cull", off);
        }
      }
      for (const s of sprites) {
        const off = ox + s.x1 * z < -m || oy + s.y1 * z < -m || ox + s.x0 * z > vw + m || oy + s.y0 * z > vh + m;
        if (off !== s.off) {
          s.off = off;
          s.el.classList.toggle("off", off);
          if (s.anim) off ? s.anim.pause() : s.anim.play();
        }
      }
      const l = z < 0.55 ? "far" : z < 1.05 ? "mid" : "near";
      if (l !== lod) {
        lod = l;
        world.dataset.lod = l;
      }
    },
    destroy() {
      clearInterval(readyIv);
      clearTimeout(flyT);
      motionWatch.disconnect();
      motionQuery.removeEventListener?.("change", onMotion);
      for (const s of sprites) s.anim?.cancel();
      ground.remove();
      sky.remove();
    },
  };
}

