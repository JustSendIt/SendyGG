// The world map: the realm's terrain and every building, the cast walking
// between them, day and night from the chain's clock, and a camera you drag,
// fling, wheel, pinch, double-click, or steer with the keys and the zoom
// buttons. Buildings are buttons (focusable, keyboard- and gamepad-friendly);
// their art is inline SVG so its parts animate with CSS.
//
// The camera eases every move towards a target, the same way for every input:
// zoom travels in log space (in and out feel the same) around an anchor (the
// point under the cursor or the fingers stays put). Text is never scaled with
// the map: names, badges and speech live in a screen-space layer at a fixed,
// readable size, placed once so no two ever overlap, and the camera never
// zooms out past the point where every name still fits.
import { C, onTx } from "../chain.js";
import { CAST, G } from "../game.js";
import { SFX } from "../sfx.js";
import { clear, h } from "../ui.js";
import { LOCATIONS, REGIONS, moduleOf, stateOf } from "./locations.js";
import { Loop, reducedMotion } from "./loop.js";
import { badgeOf, moduleMastery } from "./meta.js";

const ART = { buildings: null, terrain: null, layout: null };
const artReady = Promise.all([
  import("./art/buildings.js").then((m) => {
    ART.buildings = m.BUILDINGS;
    // the art's own sizing and animation rules, once per page
    if (m.ART_CSS && !document.getElementById("art-css")) document.head.append(h("style#art-css", m.ART_CSS));
  }).catch(() => {}),
  import("./art/terrain.js").then((m) => (ART.terrain = m)).catch(() => {}),
  import("./art/life.js").then((m) => (ART.life = m)).catch(() => {}), // the map's moving parts (art/STYLE.md §7)
  import("./art/layout.js").then((m) => {
    ART.layout = m.MAP;
    ART.regionAt = m.regionAt;
  }).catch(() => {}),
]);

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});

const W = () => ART.layout?.width ?? 3000;
const H = () => ART.layout?.height ?? 1800;
const posOf = (id) => {
  const l = ART.layout?.locations?.[id];
  return l ? [l.x, l.y, l.scale ?? 1] : [...LOCATIONS[id].pos, 1];
};

const MAX_Z = 2.4;
const SMOOTH = 13; // per second: the view closes this share of the gap to its target (≈ 90% in 180 ms)
const STEP = 1.5; // one zoom step (buttons, keys): in and out are exact inverses

let saved = null;
try {
  saved = JSON.parse(sessionStorage.getItem("world.cam") || "null");
} catch {}

/** Builds the map into root; returns { destroy, zoomTo(id), panTo(id) }. onOpen(id) opens a building. */
export async function mountWorld(root, { onOpen }) {
  await artReady;
  // every region of the art's layout needs its REGIONS entry (name, music, colour): say so if one is missing
  for (const r of ART.layout?.regions ?? []) if (!REGIONS[r.id]) console.warn(`map: region "${r.id}" has no REGIONS entry in locations.js`);
  const world = h("div.world", { role: "application", "aria-label": "World map. Drag or use the arrow keys to look around, + and − to zoom; Tab to a building and press Enter to go in." });
  // The camera moves the map; the container itself must never scroll. A browser
  // focusing an off-screen building (Tab, or focus()) would scroll it and shift
  // the map and every name off their places.
  world.addEventListener("scroll", () => {
    if (world.scrollLeft || world.scrollTop) world.scrollLeft = world.scrollTop = 0;
  });
  const camEl = h("div.world-cam");
  const terrain = h("div.world-terrain", { "aria-hidden": "true" });
  const paths = h("div.world-paths", { "aria-hidden": "true" });
  const blds = h("div.world-buildings");
  const npcs = h("div.world-npcs", { "aria-hidden": "true" });
  const fx = h("canvas.world-fx", { "aria-hidden": "true" });
  const tint = h("div.world-tint", { "aria-hidden": "true" });
  const labels = h("div.world-labels", { "aria-hidden": "true" });
  const tip = h("div.world-tip", { role: "tooltip" });
  const zoomIn = h("button.map-zoom-btn", { type: "button", "aria-label": "Zoom in", "data-tip": "Zoom in (+, or the wheel)" }, "+");
  const zoomOut = h("button.map-zoom-btn", { type: "button", "aria-label": "Zoom out", "data-tip": "Zoom out (−, or the wheel)" }, "−");
  const zoomAll = h("button.map-zoom-btn", { type: "button", "aria-label": "See the whole realm", "data-tip": "Zoom out as far as every name stays readable (0)" }, "⤢");
  // a picture or a clip of the map (capture.js: the browser's own tab capture), to download or post to SendRH.com
  const snap = h("button.map-zoom-btn.map-snap-btn", { type: "button", "aria-label": "Take a picture or a clip of the map", "data-tip": "Take a picture or a clip of the map, then download it or post it to your SendRH.com profile", onclick: () => import("../capture.js").then((m) => m.mapCaptureChooser()) }, "📸");
  const controls = h("div.map-zoom", zoomIn, zoomOut, zoomAll, snap);
  camEl.append(terrain, paths, blds, npcs);
  world.append(camEl, tint, fx, labels, tip, controls);
  root.append(world);

  // --- terrain ------------------------------------------------------------------------
  Object.assign(camEl.style, { width: `${W()}px`, height: `${H()}px` });
  let drawnPhase = null;
  /** Draws the terrain for a time of day (0..1); only when the phase changes, since it is a big SVG. */
  const drawLand = (dayFraction, p) => {
    if (p === drawnPhase) return;
    drawnPhase = p;
    // the art paints the land as one still picture (an image), so the map never repaints it while it animates
    if (ART.terrain?.paintTerrain) ART.terrain.paintTerrain(terrain, { width: W(), height: H(), time: dayFraction }).then(() => settle());
    else terrain.innerHTML = ART.terrain?.drawTerrain ? ART.terrain.drawTerrain({ width: W(), height: H(), time: dayFraction }) : fallbackTerrain();
    settle(); // a new picture: let it be drawn sharp at the current zoom
  };

  // --- roads (the art's terrain draws its own, with bridges and lamps) -------------------------
  const pairs = ART.terrain?.drawTerrain ? [] : ART.layout?.paths ?? defaultPaths();
  const seg = pairs
    .filter(([a, b]) => LOCATIONS[a] && LOCATIONS[b])
    .map(([a, b]) => {
      const [x1, y1] = posOf(a);
      const [x2, y2] = posOf(b);
      const lit = stateOf(a) === "built" && stateOf(b) === "built";
      return `<path d="M${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 + 40} ${x2} ${y2}" class="road${lit ? " lit" : ""}"/>`;
    })
    .join("");
  paths.innerHTML = `<svg viewBox="0 0 ${W()} ${H()}" width="${W()}" height="${H()}">${seg}</svg>`;

  // --- buildings and their name labels -------------------------------------------------------
  const els = {};
  const spots = []; // { id, b, label, badge, box: { x, y, w, h } (world), lw, lh, place }
  const ids = Object.keys(LOCATIONS).filter((id) => LOCATIONS[id].core || moduleOf(id) || id === "ledger");
  for (const id of ids.sort((a, b) => posOf(a)[1] - posOf(b)[1])) {
    const L = LOCATIONS[id];
    const [x, y, s] = posOf(id);
    const st = stateOf(id);
    const art = ART.buildings?.[id];
    const w = (art?.w ?? 170) * s;
    const hgt = (art?.h ?? 150) * s;
    const [ax, ay] = art?.anchor ?? [0.5, 0.92];
    const b = h(
      `button.bld.bld-${st}`,
      {
        type: "button",
        "data-tip": `Open ${L.name}`,
        "data-loc": id,
        "aria-label": `${L.name}${st === "built" ? "" : st === "scaffold" ? " (ready to build)" : " (locked)"}`,
        style: { left: `${x - w * ax}px`, top: `${y - hgt * ay}px`, width: `${w}px`, height: `${hgt}px`, zIndex: String(Math.round(y)) },
      },
      h("span.bld-art", { html: art ? art.draw(st) : null }, art ? null : h("span.bld-fallback", L.emoji)),
    );
    const badge = h("span.map-label-badge", { hidden: true });
    const label = h(`div.map-label.map-label-${st}`, h("span.map-label-text", L.name), badge);
    const open = (e) => {
      if (dragged || !alive) return e?.preventDefault();
      const ticket = ++openTicket;
      SFX.play("open");
      zoomTo(id).then(() => {
        if (!alive || ticket !== openTicket) return; // the map went away, or a later building was chosen
        onOpen(id);
      });
    };
    b.addEventListener("click", open);
    label.addEventListener("click", open);
    for (const el of [b, label]) {
      el.addEventListener("pointerenter", () => (label.classList.add("hot"), showTip(id, b)));
      el.addEventListener("pointerleave", () => (label.classList.remove("hot"), hideTip()));
    }
    b.addEventListener("focus", () => {
      label.classList.add("focus");
      showTip(id, b);
      if (!dragging) panTo(id);
    });
    b.addEventListener("blur", () => (label.classList.remove("focus"), hideTip()));
    blds.append(b);
    labels.append(label);
    els[id] = b;
    spots.push({ id, b, label, badge, box: { x: x - w * ax, y: y - hgt * ay, w, h: hgt }, base: [x, y], lw: 0, lh: 0, place: 0 });
  }
  // the living map: sprites, culling, family colours on the names, beacons where something is ready
  const life = ART.life?.mountLife?.({ world, cam: camEl, before: blds, buildings: els, labels: Object.fromEntries(spots.map((s) => [s.id, s.label])), badge: badgeOf });

  function showTip(id, b) {
    const L = LOCATIONS[id];
    const st = stateOf(id);
    const m = moduleOf(id) ? moduleMastery(id) : null;
    const badge = badgeOf(id);
    clear(
      tip,
      h("b.display", L.name),
      h("span.world-tip-region", REGIONS[L.region]?.name ?? ""),
      h("p", L.blurb),
      st === "built" ? (m && m.all ? h("span.chip.green", `Codex ${m.done}/${m.all}`) : null) : h("span.chip.gold", st === "scaffold" ? "🔨 Ready to build" : "🔒 Locked"),
      badge ? h("span.chip.gold", `⭐ ${badge.text ?? badge.count}`) : null,
    );
    tip.classList.add("on");
    const r = b.getBoundingClientRect();
    Object.assign(tip.style, { left: `${Math.min(vw - 280, Math.max(8, r.left - vx + r.width / 2 - 130))}px`, top: `${Math.max(8, r.top - vy - 10)}px` });
    SFX.play("hover");
  }
  function hideTip() {
    tip.classList.remove("on");
  }

  // --- badges ride on their building's name ---------------------------------------------------
  function drawBadges() {
    for (const s of spots) {
      const badge = badgeOf(s.id);
      s.badge.hidden = !badge;
      if (badge) s.badge.textContent = badge.count ? String(badge.count) : "!";
    }
  }
  const badgeIv = setInterval(drawBadges, 2000);

  // --- label placement: once, so names never jump while the map moves ----------------------------
  // Each name sits below its building, or above it, or beside it: the first of those
  // spots that clears every name placed before it. A placement is kept only if it stays
  // clear at every zoom the camera allows; floorZ is the lowest zoom where that works.
  const GAP = 6;
  const BADGE_ROOM = 14; // a badge overhangs its name's top-right corner: every name keeps room for one
  /** Where a label sits on screen for placement p at zoom z, relative to the camera origin (world 0,0 at z). */
  function rectAt(s, p, z) {
    const { box, lw, lh } = s;
    const cx = (box.x + box.w / 2) * z;
    switch (p) {
      case 0: // below the building's base
        return { x: s.base[0] * z - lw / 2, y: s.base[1] * z + GAP, w: lw, h: lh };
      case 1: // above its roof
        return { x: cx - lw / 2, y: box.y * z - lh - GAP, w: lw, h: lh };
      case 2: // to its right
        return { x: (box.x + box.w) * z + GAP, y: (box.y + box.h / 2) * z - lh / 2, w: lw, h: lh };
      case 3: // to its left
        return { x: box.x * z - lw - GAP, y: (box.y + box.h / 2) * z - lh / 2, w: lw, h: lh };
      // the diagonals: only for a name squeezed against the edge of the view (see render)
      case 4: // below, reaching right
        return { x: s.base[0] * z - 12, y: s.base[1] * z + GAP, w: lw, h: lh };
      case 5: // below, reaching left
        return { x: s.base[0] * z - (lw - BADGE_ROOM) + 12, y: s.base[1] * z + GAP, w: lw, h: lh };
      case 6: // above, reaching right
        return { x: cx - 12, y: box.y * z - lh - GAP, w: lw, h: lh };
      default: // above, reaching left
        return { x: cx - (lw - BADGE_ROOM) + 12, y: box.y * z - lh - GAP, w: lw, h: lh };
    }
  }
  const PAD = 4;
  const hit = (a, b) => a.x < b.x + b.w + PAD && b.x < a.x + a.w + PAD && a.y < b.y + b.h + PAD && b.y < a.y + a.h + PAD;
  const zSamples = (lo) => Array.from({ length: 20 }, (_, i) => lo * (MAX_Z / lo) ** (i / 19));

  let floorZ = 0.3;
  function placeAll() {
    for (let z = 0.3; z <= MAX_Z; z *= 1.04) {
      const zs = zSamples(z);
      const placed = [];
      let ok = true;
      for (const s of spots) {
        const pick = [0, 1, 2, 3].find((p) => zs.every((zz) => placed.every((q) => !hit(rectAt(s, p, zz), rectAt(q, q.place, zz)))));
        if (pick === undefined) {
          ok = false;
          break;
        }
        s.place = pick;
        placed.push(s);
      }
      if (ok) {
        floorZ = z;
        return;
      }
    }
    floorZ = MAX_Z * 0.6; // labels too big for any zoom: keep the one that worked best and stop searching
  }
  function measureLabels() {
    let changed = false;
    for (const s of spots) {
      const w = s.label.offsetWidth + BADGE_ROOM;
      const hh = s.label.offsetHeight;
      if (w !== s.lw || hh !== s.lh) changed = true;
      s.lw = w;
      s.lh = hh;
    }
    if (!changed) return;
    placeAll();
    tgt.z = Math.max(tgt.z, minZ());
    clamp(tgt);
    dirty = true;
  }

  // --- camera -------------------------------------------------------------------------------
  let vw = 0;
  let vh = 0;
  let vx = 0;
  let vy = 0;
  const measureView = () => {
    const r = world.getBoundingClientRect();
    vw = r.width;
    vh = r.height;
    vx = r.left;
    vy = r.top;
  };
  // never wider than the layout's far view (MAP.view), nor past the map, nor where the names stop fitting
  const minZ = () => Math.min(MAX_Z, Math.max(vw / Math.min(W(), ART.layout?.view?.width ?? W()), vh / H(), floorZ));
  const cam = { x: saved?.x ?? 1500, y: saved?.y ?? 640, z: saved?.z ?? 0.9 };
  const tgt = { ...cam };
  let anchor = null; // { sx, sy, wx, wy }: a world point held under a screen point while the zoom eases
  let fling = null; // { x, y } world px per second after a drag lets go
  let waiters = []; // promises waiting for the camera to come to rest
  let dirty = true;

  function clamp(c) {
    c.z = Math.max(minZ(), Math.min(MAX_Z, c.z));
    const hw = vw / 2 / c.z;
    const hh = vh / 2 / c.z;
    c.x = hw * 2 >= W() ? W() / 2 : Math.max(hw, Math.min(W() - hw, c.x));
    c.y = hh * 2 >= H() ? H() / 2 : Math.max(hh, Math.min(H() - hh, c.y));
  }
  const toWorld = (sx, sy, c = cam) => [c.x + (sx - vw / 2) / c.z, c.y + (sy - vh / 2) / c.z];

  /** Zooms the target by factor around a screen point (the point stays put while it eases). */
  function zoomBy(factor, sx = vw / 2, sy = vh / 2) {
    const [wx, wy] = toWorld(sx, sy);
    tgt.z = Math.max(minZ(), Math.min(MAX_Z, tgt.z * factor));
    anchor = { sx, sy, wx, wy };
    fling = null;
    kick();
  }
  /** Eases the camera to a world point (and zoom); resolves when it comes to rest. */
  function goTo({ x = tgt.x, y = tgt.y, z = tgt.z }) {
    Object.assign(tgt, { x, y, z });
    clamp(tgt);
    anchor = null;
    fling = null;
    kick();
    return new Promise((r) => waiters.push(r));
  }

  let moving = false;
  let sharpTimer = 0;
  let off = null;
  function kick() {
    if (!off) off = Loop.on(frame);
  }
  function frame(dt) {
    const a = reducedMotion() ? 1 : 1 - Math.exp(-SMOOTH * dt);
    if (fling) {
      tgt.x += fling.x * dt;
      tgt.y += fling.y * dt;
      const k = Math.exp(-5 * dt);
      fling.x *= k;
      fling.y *= k;
      if (Math.hypot(fling.x, fling.y) * cam.z < 8) fling = null;
    }
    clamp(tgt);
    // zoom in log space: a step in and a step out take the same time and feel the same
    const lz = Math.log(cam.z);
    const lt = Math.log(tgt.z);
    cam.z = Math.abs(lt - lz) < 1e-4 ? tgt.z : Math.exp(lz + (lt - lz) * a);
    if (anchor) {
      // hold the anchored world point under its screen point at every step of the ease
      cam.x = anchor.wx - (anchor.sx - vw / 2) / cam.z;
      cam.y = anchor.wy - (anchor.sy - vh / 2) / cam.z;
      tgt.x = anchor.wx - (anchor.sx - vw / 2) / tgt.z;
      tgt.y = anchor.wy - (anchor.sy - vh / 2) / tgt.z;
      clamp(tgt);
      if (cam.z === tgt.z) anchor = null;
    } else {
      cam.x += (tgt.x - cam.x) * a;
      cam.y += (tgt.y - cam.y) * a;
    }
    clamp(cam);
    const rest = !fling && !anchor && !dragging && Math.abs(cam.x - tgt.x) * cam.z < 0.25 && Math.abs(cam.y - tgt.y) * cam.z < 0.25 && Math.abs(Math.log(cam.z / tgt.z)) < 1e-3;
    if (rest) Object.assign(cam, tgt);
    render();
    if (rest) {
      off?.();
      off = null;
      settle();
      for (const r of waiters.splice(0)) r();
    }
  }

  let lastKey = "";
  function render() {
    const key = `${cam.x.toFixed(2)}|${cam.y.toFixed(2)}|${cam.z.toFixed(5)}|${vw}|${vh}`;
    if (key === lastKey && !dirty) return;
    lastKey = key;
    dirty = false;
    const ox = vw / 2 - cam.x * cam.z;
    const oy = vh / 2 - cam.y * cam.z;
    camEl.style.transform = `translate3d(${ox}px, ${oy}px, 0) scale(${cam.z})`;
    life?.view(ox, oy, cam.z, vw, vh);
    if (!moving) {
      moving = true;
      world.classList.add("moving");
    }
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(settle, 160);
    // names: fixed size, whole pixels, never scaled. A name whose building is on screen is kept
    // whole inside the view: names that fit where they belong go first; one that would be cut by
    // the edge or sit under the zoom buttons tries its other spots (nudged in from the edge), and
    // fades out only if none is clear, rather than show half its letters or cover another name.
    const M = 6;
    const ctl = controlsRect();
    const shown = [];
    const later = [];
    const inView = (r) => r.x >= M && r.y >= M && r.x + r.w <= vw - M && r.y + r.h <= vh - M;
    const at = (sp, p) => {
      const r = rectAt(sp, p, cam.z);
      return { x: ox + r.x, y: oy + r.y, w: r.w, h: r.h };
    };
    for (const sp of spots) {
      const bx = ox + sp.base[0] * cam.z;
      const by = oy + sp.base[1] * cam.z;
      sp.want = null;
      if (bx < M || bx > vw - M || by < M || by > vh - M || (ctl && hit({ x: bx, y: by, w: 0, h: 0 }, ctl))) continue; // its building's base is off screen
      const r = at(sp, sp.place);
      if (inView(r) && !(ctl && hit(r, ctl))) {
        sp.want = { r, p: sp.place };
        shown.push(r);
      } else later.push(sp);
    }
    for (const sp of later) {
      for (const p of [...new Set([sp.alt ?? sp.place, sp.place, 0, 1, 2, 3, 4, 5, 6, 7])]) {
        const r0 = at(sp, p);
        const r = { ...r0, x: Math.max(M, Math.min(vw - r0.w - M, r0.x)), y: Math.max(M, Math.min(vh - r0.h - M, r0.y)) };
        if ((ctl && hit(r, ctl)) || shown.some((q) => hit(r, q))) continue;
        sp.want = { r, p };
        sp.alt = p;
        shown.push(r);
        break;
      }
    }
    for (const sp of spots) {
      const hide = !sp.want;
      if (hide !== sp.hide) {
        sp.hide = hide;
        sp.label.classList.toggle("gone", hide);
      }
      if (hide) continue;
      const x = Math.round(sp.want.r.x);
      const y = Math.round(sp.want.r.y);
      if (String(sp.want.p) !== sp.label.dataset.place) sp.label.dataset.place = sp.want.p;
      if (x !== sp.sx || y !== sp.sy) {
        sp.sx = x;
        sp.sy = y;
        sp.label.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
    }
    placeBubbles();
  }
  /** The zoom buttons' box in map coordinates (names keep out of it). */
  let ctlBox = null;
  function controlsRect() {
    if (!ctlBox) {
      const c = controls.getBoundingClientRect();
      ctlBox = c.width ? { x: c.left - vx, y: c.top - vy, w: c.width, h: c.height } : null;
    }
    return ctlBox;
  }
  /** When the view rests: save it, pick the region's music, and let the map be redrawn sharp at this zoom. */
  function settle() {
    clearTimeout(sharpTimer);
    if (moving && !off) {
      moving = false;
      world.classList.remove("moving");
      // the map moves as one GPU layer (smooth), drawn at the zoom it had when the move began;
      // at rest it is re-drawn at the zoom it has now, so art stays sharp at every zoom
      camEl.classList.add("sharpen");
      requestAnimationFrame(() => requestAnimationFrame(() => camEl.classList.remove("sharpen")));
    }
    try {
      sessionStorage.setItem("world.cam", JSON.stringify(cam));
    } catch {}
    tune();
  }
  // the music follows the region in view (and the night)
  function tune() {
    if (!world.isConnected) return;
    const region = ART.regionAt?.(cam.x, cam.y) ?? "forge";
    Music?.play(world.dataset.phase === "night" ? "night" : REGIONS[region]?.music ?? region, { intensity: 0.2 });
  }

  function panTo(id) {
    const [x, y] = posOf(id);
    return goTo({ x, y: y - 60 });
  }
  function zoomTo(id) {
    const [x, y] = posOf(id);
    return goTo({ x, y: y - 50, z: Math.min(MAX_Z, Math.max(tgt.z * 1.6, 1.5)) });
  }

  // --- input: drag (with a fling), pinch, wheel, double-click, keys, buttons ----------------------
  let dragging = false;
  let dragged = false;
  let alive = true;
  let openTicket = 0;
  const pts = new Map();
  let last = null;
  let pinch = null;
  let trail = []; // recent pointer samples for the fling
  world.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".map-zoom")) return;
    pts.set(e.pointerId, { x: e.clientX - vx, y: e.clientY - vy });
    dragging = true;
    dragged = false;
    fling = null;
    anchor = null;
    last = { x: e.clientX, y: e.clientY };
    trail = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const [wx, wy] = toWorld(mx, my);
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z, wx, wy };
    }
  });
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  function onMove(e) {
    if (!dragging || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX - vx, y: e.clientY - vy });
    if (pts.size === 2 && pinch) {
      // the fingers drive the camera directly: the point between them stays between them
      const [a, b] = [...pts.values()];
      const z = Math.max(minZ(), Math.min(MAX_Z, pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)));
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      Object.assign(cam, { z, x: pinch.wx - (mx - vw / 2) / z, y: pinch.wy - (my - vh / 2) / z });
      clamp(cam);
      Object.assign(tgt, cam);
      dragged = true;
      kick();
      return;
    }
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    if (!dragged && Math.abs(e.clientX - trail[0].x) + Math.abs(e.clientY - trail[0].y) > 5) {
      dragged = true;
      world.classList.add("dragging");
    }
    if (dragged) {
      cam.x -= dx / cam.z;
      cam.y -= dy / cam.z;
      clamp(cam);
      Object.assign(tgt, cam);
      kick();
    }
    last = { x: e.clientX, y: e.clientY };
    const t = performance.now();
    trail.push({ x: e.clientX, y: e.clientY, t });
    while (trail.length > 2 && t - trail[0].t > 100) trail.shift();
  }
  function onUp(e) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size) return;
    dragging = false;
    world.classList.remove("dragging");
    if (dragged && trail.length > 1 && !reducedMotion()) {
      // let go mid-swipe and the map glides on and slows down
      const a = trail[0];
      const b = trail[trail.length - 1];
      const ms = Math.max(16, b.t - a.t);
      if (performance.now() - b.t < 60) fling = { x: (-(b.x - a.x) / ms) * 1000 / cam.z, y: (-(b.y - a.y) / ms) * 1000 / cam.z };
    }
    kick();
    setTimeout(() => (dragged = false), 0);
  }
  world.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vh : 1;
      const dy = e.deltaY * unit;
      const dx = e.deltaX * unit;
      if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy)) {
        // a sideways swipe on a trackpad pans
        tgt.x += dx / cam.z;
        anchor = null;
        kick();
        return;
      }
      // a trackpad pinch arrives as ctrl+wheel with small steps: it gets more weight per pixel
      const k = e.ctrlKey ? 0.012 : 0.0022;
      zoomBy(Math.exp(-Math.max(-120, Math.min(120, dy)) * k), e.clientX - vx, e.clientY - vy);
    },
    { passive: false },
  );
  world.addEventListener("dblclick", (e) => {
    if (e.target.closest(".bld, .map-label, .map-zoom")) return;
    zoomBy(e.shiftKey ? 1 / STEP / STEP : STEP * STEP, e.clientX - vx, e.clientY - vy);
  });
  zoomIn.addEventListener("click", () => zoomBy(STEP));
  zoomOut.addEventListener("click", () => zoomBy(1 / STEP));
  zoomAll.addEventListener("click", () => goTo({ z: minZ() }));
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, .dlg, .sheet") || document.querySelector(".fx-reveal, .modal")) return;
    const step = 140 / cam.z;
    const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (k && !e.target.closest?.(".bld")) {
      goTo({ x: tgt.x + k[0], y: tgt.y + k[1] });
      e.preventDefault();
    } else if (e.key === "+" || e.key === "=") zoomBy(STEP);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / STEP);
    else if (e.key === "0") goTo({ z: minZ() });
  };
  addEventListener("keydown", onKey);

  const onResize = () => {
    ctlBox = null;
    measureView();
    measureLabels();
    clamp(tgt);
    clamp(cam);
    dirty = true;
    kick();
    fit();
  };
  // the map's own box (not the window): the HUD above it settles its height after the map is built
  const sizeWatch = new ResizeObserver(onResize);
  sizeWatch.observe(world);

  // --- day and night from the chain's clock ------------------------------------------------
  async function phase() {
    try {
      const { pendingTime } = await import("../chain.js");
      const t = await pendingTime();
      const hour = ((t / 3600) % 24 + 24) % 24;
      const p = hour < 5 || hour >= 21 ? "night" : hour < 8 ? "dawn" : hour < 18 ? "day" : "dusk";
      world.dataset.phase = p;
      drawLand(hour / 24, p);
    } catch {}
  }
  const phaseIv = setInterval(phase, 15000);

  // --- the cast walking around -----------------------------------------------------------------
  const built = () => Object.keys(els).filter((id) => stateOf(id) === "built");
  const walkers = [];
  for (let i = 1; i < CAST.length; i++) {
    const start = built()[i % Math.max(1, built().length)] ?? "forge";
    const [x, y] = posOf(start);
    const el = h("div.npc", h("span.npc-face", CAST[i].emoji));
    const say = h("div.npc-say"); // in the screen layer: speech is never scaled with the map
    el.style.transform = `translate(${x + (Math.random() - 0.5) * 60}px, ${y + 20}px)`;
    npcs.append(el);
    labels.append(say);
    walkers.push({ i, el, say, x, y, at: start, wait: Math.random() * 4, moving: false, talking: false });
  }
  function walk(w, target, said) {
    const [tx, ty] = posOf(target);
    const nx = tx + (Math.random() - 0.5) * 70;
    const ny = ty + 18 + Math.random() * 20;
    const dist = Math.hypot(nx - w.x, ny - w.y);
    const ms = reducedMotion() ? 0 : Math.max(600, (dist / 140) * 1000);
    w.el.style.transition = `transform ${ms}ms linear`;
    w.el.classList.toggle("flip", nx < w.x);
    w.el.classList.add("walking");
    w.el.style.transform = `translate(${nx}px, ${ny}px)`;
    w.x = nx;
    w.y = ny;
    w.at = target;
    w.moving = true;
    clearTimeout(w.t);
    w.t = setTimeout(() => {
      w.moving = false;
      w.el.classList.remove("walking");
      w.wait = 2 + Math.random() * 6;
      if (said) bubble(w, said);
    }, ms);
  }
  function bubble(w, text) {
    w.say.textContent = text;
    w.talking = true;
    w.say.classList.add("on");
    clearTimeout(w.bt);
    w.bt = setTimeout(() => {
      w.talking = false;
      w.say.classList.remove("on");
    }, 3200);
  }
  /** Speech bubbles follow their speaker's head on screen. */
  function placeBubbles() {
    for (const w of walkers) {
      if (!w.talking) continue;
      const r = w.el.getBoundingClientRect();
      w.say.style.transform = `translate3d(${Math.round(r.left - vx)}px, ${Math.round(r.top - vy - 34 * Math.min(1, cam.z))}px, 0) translate(-50%, -100%)`;
    }
  }
  const offWalk = Loop.on((dt) => {
    if (walkers.some((w) => w.talking)) placeBubbles();
    for (const w of walkers) {
      if (w.moving) continue;
      w.wait -= dt;
      if (w.wait <= 0) {
        const opts = built();
        if (opts.length) walk(w, opts[(Math.random() * opts.length) | 0]);
        else w.wait = 5;
      }
    }
  });
  // a character who sends a transaction walks to that building
  const offTx = onTx((r) => {
    if (!r.from || !r.label) return;
    const i = C.accounts.findIndex((a) => a.toLowerCase() === String(r.from).toLowerCase());
    const w = walkers.find((x) => x.i === i);
    if (!w) return;
    const facet = String(r.label).split(".")[0];
    const mod = C.world.modules.find((m) => m.facets.includes(facet));
    const target = mod && els[mod.id] ? mod.id : facet.startsWith("Ledger") ? "ledger" : null;
    if (target) walk(w, target, `${r.status === 1 ? "✅" : "💥"} ${String(r.label).split(".").pop()}`);
  });

  // --- ambient particles -------------------------------------------------------------------------
  const fctx = fx.getContext("2d");
  const motes = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, s: 0.2 + Math.random() * 0.6, p: Math.random() * 6 }));
  function fit() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    fx.width = vw * dpr;
    fx.height = vh * dpr;
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const offFx = Loop.on((dt, t) => {
    if (reducedMotion()) {
      fctx.clearRect(0, 0, fx.width, fx.height);
      return;
    }
    fctx.clearRect(0, 0, vw, vh);
    const night = world.dataset.phase === "night" || world.dataset.phase === "dusk";
    for (const m of motes) {
      m.y -= (m.s * dt) / 30;
      m.x += Math.sin(t * m.s + m.p) * dt * 0.004;
      if (m.y < -0.02) {
        m.y = 1.02;
        m.x = Math.random();
      }
      const a = night ? 0.35 + 0.45 * Math.sin(t * 2 + m.p) ** 2 : 0.12;
      fctx.fillStyle = night ? `rgba(198,240,0,${a})` : `rgba(255,255,255,${a})`;
      fctx.beginPath();
      fctx.arc(m.x * vw, m.y * vh, m.r * (night ? 1.4 : 1), 0, Math.PI * 2);
      fctx.fill();
    }
  });

  // --- start: measure, place the names, show the view ----------------------------------------------
  measureView();
  drawLand(0.42, "day");
  await document.fonts?.ready?.catch?.(() => {});
  drawBadges(); // also measures the names and places them
  measureLabels();
  clamp(cam);
  Object.assign(tgt, cam);
  fit();
  dirty = true;
  render();
  settle();
  phase();

  function destroy() {
    alive = false;
    off?.();
    life?.destroy();
    offWalk();
    offFx();
    offTx();
    clearInterval(badgeIv);
    clearInterval(phaseIv);
    clearTimeout(sharpTimer);
    sizeWatch.disconnect();
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onUp);
    removeEventListener("keydown", onKey);
    for (const w of walkers) {
      clearTimeout(w.t);
      clearTimeout(w.bt);
    }
    for (const r of waiters.splice(0)) r();
  }
  return { destroy, zoomTo, panTo, els, world, camera: { get: () => ({ ...cam }), target: () => ({ ...tgt }), minZ, maxZ: MAX_Z, zoomBy, goTo } };
}

// --- fallbacks while the art loads (or if it is missing) -----------------------------------
function fallbackTerrain() {
  return `<svg viewBox="0 0 3000 1800" width="3000" height="1800" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="fp" cx="50%" cy="30%" r="40%"><stop offset="0" stop-color="#20341a"/><stop offset="1" stop-color="#0b1209"/></radialGradient></defs>
    <rect width="3000" height="1800" fill="#0a0f08"/>
    <ellipse cx="560" cy="900" rx="620" ry="640" fill="#1b2414"/>
    <ellipse cx="2400" cy="950" rx="700" ry="680" fill="#16240f"/>
    <ellipse cx="1500" cy="560" rx="420" ry="420" fill="url(#fp)"/>
    <path d="M1980 0 C 2100 500, 1900 900, 2150 1800" stroke="#1c4a5a" stroke-width="60" fill="none" opacity=".7"/>
  </svg>`;
}
function defaultPaths() {
  return [
    ["forge", "lab"], ["forge", "crown"], ["forge", "ledger"], ["ledger", "watchtower"], ["ledger", "chronicle"], ["ledger", "codex"],
    ["watchtower", "treasure"], ["treasure", "hero"], ["hero", "heroDrop"], ["hero", "train"], ["train", "quest"], ["quest", "monster"],
    ["train", "arena"], ["arena", "craft"], ["arena", "shop"], ["shop", "equip"], ["shop", "treasureDrop"], ["equip", "treasureDrop"],
    ["chronicle", "referral"], ["referral", "amm"], ["amm", "twap"], ["amm", "feeRouter"], ["feeRouter", "revenue"], ["revenue", "pol"],
    ["feeRouter", "staking"], ["staking", "farm"], ["staking", "gauge"], ["gauge", "bribe"], ["gauge", "grant"], ["grant", "bounty"],
    ["bounty", "drop"], ["grant", "premium"], ["premium", "curve"], ["curve", "ladder"], ["bribe", "revenue"], ["revenue", "nftLoan"],
    ["revenue", "uri"], ["codex", "uri"],
  ];
}

export { G };
