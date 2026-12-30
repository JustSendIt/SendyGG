// The world map: Sendy Universe from above, everything where the 3D world has it (art/universe.js reads the 3D
// world's own layout): the round land with the Crystal Palace in its middle, the flower's roads, every building and
// stadium, the sea with its track and islands, the mountains. The cast walks about, day and night come with the 3D
// world's own sun (meta/sun.js: the player's clock), and there's a camera you drag, fling, wheel, pinch, double-click,
// or steer with the keys and the zoom buttons. The land and what stands on it are pictures that only slide and scale
// while the map moves, drawn sharp again at rest (art/sheets.js); the buildings and landmarks are buttons over them
// (focusable, keyboard- and gamepad-friendly), and close up their art is inline SVG, so its parts animate with CSS.
//
// The camera eases every move towards a target, the same way for every input: zoom travels in log space (in and out
// feel the same) around an anchor (the point under the cursor or the fingers stays put), from the whole world in view
// down to one building. Text is never scaled with the map: names, badges and speech live in a screen-space layer at a
// fixed, readable size. No two names ever overlap: each shows from the zoom where there's room for it, the most
// important first (art/names.js).
import { C, onTx } from "../chain.js";
import { CAST, G } from "../game.js";
import { SFX } from "../sfx.js";
import { clear, h } from "../ui.js";
import { devicePlace, lightOf, localMidnight, solarPosition } from "../meta/sun.js";
import { LOCATIONS, moduleOf, stateOf } from "./locations.js";
import { Loop, reducedMotion } from "./loop.js";
import { badgeOf, moduleMastery } from "./meta.js";
import { BADGE_ROOM, hit, placeNames, rectAt } from "./art/names.js";

const ART = { buildings: null, plan: null };
const artReady = () =>
  Promise.all([
    import("./art/buildings.js").then((m) => {
      ART.buildings = m.BUILDINGS;
      // the art's own sizing and animation rules, once per page
      if (m.ART_CSS && !document.getElementById("art-css")) document.head.append(h("style#art-css", m.ART_CSS));
    }).catch(() => {}),
    import("./art/sheets.js").then((m) => (ART.sheets = m.createSheets)), // the land and the buildings, as pictures
    import("./art/landmarks.js").then((m) => (ART.landmark = m.landmarkArt)),
    import("./art/life.js").then((m) => (ART.life = m)).catch(() => {}), // the map's moving parts (art/STYLE.md §7)
    import("./art/universe.js").then((m) => m.loadPlan()).then((plan) => (ART.plan = plan)),
  ]);

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});

/** Where a building stands: [x, y, how large it's drawn]. */
const posOf = (id) => {
  const l = ART.plan.places[id];
  return [l.x, l.y, l.scale];
};

const MAX_Z = 2.4;
const SMOOTH = 13; // per second: the view closes this share of the gap to its target (≈ 90% in 180 ms)
const STEP = 1.5; // one zoom step (buttons, keys): in and out are exact inverses
const CLOSE = { c: 0.22, p: 0.32, h: 0.4 }; // and the buildings' names, where there's room: the crossings' first, then those on the petals and in the hollows
const LIVELY = 0.42; // from this zoom on the buildings in view move (flags, smoke, wheels), while there are at most
const LIVE = 40; // this many: until then, and past the view, they're part of the land's picture
const FINGER = 40; // px: a building drawn smaller than this is too small to pick with a finger: a tap comes closer first

/** The part of the day the 3D world's sun makes it where the player is, and the time (0..1) the land is drawn for. ?hour=21.5 pins it. */
function dayPart() {
  const q = parseFloat(new URLSearchParams(location.search).get("hour")), now = Number.isFinite(q) ? localMidnight(Date.now()) + q * 3_600_000 : Date.now();
  const { lat, lon } = devicePlace(), deg = (t) => lightOf(solarPosition(t, lat, lon).alt).deg, sun = deg(now);
  if (sun > 5) return { p: "day", time: 0.5 };
  if (sun < -8) return { p: "night", time: 0 };
  return deg(now + 60_000) > sun ? { p: "dawn", time: 0.25 } : { p: "dusk", time: 0.76 };
}

let saved = null;
try {
  saved = JSON.parse(sessionStorage.getItem("map.cam") || "null");
} catch {}

/** Builds the map into root; returns { destroy, zoomTo(id), panTo(id) }. onOpen(id) opens a building, onGo(landmark) goes to one. */
export async function mountWorld(root, { onOpen, onGo }) {
  await artReady();
  const plan = ART.plan, W = plan.width, H = plan.height;
  const world = h("div.world", { role: "application", "aria-label": "World map. Drag or use the arrow keys to look around, + and − to zoom; Tab to a building and press Enter to go in." });
  // The camera moves the map; the container itself must never scroll. A browser
  // focusing an off-screen building (Tab, or focus()) would scroll it and shift
  // the map and every name off their places.
  world.addEventListener("scroll", () => {
    if (world.scrollLeft || world.scrollTop) world.scrollLeft = world.scrollTop = 0;
  });
  const camEl = h("div.world-cam");
  const blds = h("div.world-buildings");
  const npcs = h("div.world-npcs", { "aria-hidden": "true" });
  const fx = h("canvas.world-fx", { "aria-hidden": "true" });
  const tint = h("div.world-tint", { "aria-hidden": "true" });
  const labels = h("div.world-labels", { "aria-hidden": "true" });
  const tip = h("div.world-tip", { role: "tooltip" });
  const zoomIn = h("button.map-zoom-btn", { type: "button", "aria-label": "Zoom in", "data-tip": "Zoom in (+, or the wheel)" }, "+");
  const zoomOut = h("button.map-zoom-btn", { type: "button", "aria-label": "Zoom out", "data-tip": "Zoom out (−, or the wheel)" }, "−");
  const zoomAll = h("button.map-zoom-btn", { type: "button", "aria-label": "See the whole land, or the whole world", "data-tip": "See the whole land; once more for the whole world, mountains and all (0)" }, "⤢");
  // a picture or a clip of the map (capture.js: the browser's own tab capture), to download or post to SendRH.com
  const snap = h("button.map-zoom-btn.map-snap-btn", { type: "button", "aria-label": "Take a picture or a clip of the map", "data-tip": "Take a picture or a clip of the map, then download it or post it to your SendRH.com profile", onclick: () => import("../capture.js").then((m) => m.mapCaptureChooser()) }, "📸");
  const controls = h("div.map-zoom", zoomIn, zoomOut, zoomAll, snap);
  camEl.append(blds, npcs);
  world.append(camEl, tint, fx, labels, tip, controls);
  root.append(world);

  Object.assign(camEl.style, { width: `${W}px`, height: `${H}px` });

  // --- buildings, landmarks and districts, with their names -------------------------------------------------
  const els = {};
  const spots = []; // { id, kind, b, label, badge, box: { x, y, w, h } (map units), base, lw, lh, first, to, place, from }
  let touch = false; // the last press was a finger's
  /** One thing on the map: its button (its drawing standing at x, y) and its name. */
  function stand({ id, kind, name, hint, x, y, s, art, st = "built", under, attrs, open, tipOf, rank, first = 0, to, cls = "" }) {
    const w = (art?.w ?? 170) * s;
    const hgt = (art?.h ?? 150) * s;
    const [ax, ay] = art?.anchor ?? [0.5, 0.92];
    const b = h(
      `button.bld.bld-${st}${cls}`,
      { type: "button", "data-tip": hint, ...attrs, style: { left: `${x - w * ax}px`, top: `${y - hgt * ay}px`, width: `${w}px`, height: `${hgt}px`, zIndex: String(under ? 1 : Math.round(y)) } },
      art ? h("span.bld-art") : h("span.bld-fallback", LOCATIONS[id]?.emoji ?? "📍"), // (its own drawing: live(), below)
    );
    const badge = kind === "place" ? h("span.map-label-badge", { hidden: true }) : null;
    const label = h(`div.map-label.map-label-${st}${kind === "mark" ? ".map-mark" : ""}`, h("span.map-label-text", name), badge);
    const spot = { id, kind, b, label, badge, draw: art?.draw, box: { x: x - w * ax, y: y - hgt * ay, w, h: hgt }, base: [x, y], lw: 0, lh: 0, place: 0, rank, first, to };
    const go = (e) => {
      if (dragged || !alive) return e?.preventDefault();
      const ticket = ++openTicket;
      // too small to have been picked with a finger: come closer, and let them pick
      if (touch && e?.currentTarget === b && spot.box.w * cam.z < FINGER && e.detail) return void goTo({ x, y, z: 0.62 });
      SFX.play("open");
      open(() => alive && ticket === openTicket); // (the map went away, or something else was chosen since)
    };
    b.addEventListener("click", go);
    label.addEventListener("click", go);
    for (const el of [b, label]) {
      el.addEventListener("pointerenter", () => (label.classList.add("hot"), wake(spot, "hot", true), showTip(tipOf(), b)));
      el.addEventListener("pointerleave", () => (label.classList.remove("hot"), wake(spot, "hot", false), hideTip()));
    }
    b.addEventListener("focus", () => {
      label.classList.add("focus");
      wake(spot, "focus", true);
      showTip(tipOf(), b);
      if (!dragging) goTo({ x, y: y - Math.min(60, hgt * 0.4), z: Math.max(tgt.z, Math.min(0.5, 150 / w)) });
    });
    b.addEventListener("blur", () => (label.classList.remove("focus"), wake(spot, "focus", false), hideTip()));
    labels.append(label);
    spots.push(spot);
    return spot;
  }
  // --- a building's own drawing, moving parts and all: over the picture of it, while it's pointed at, has something ready or is
  // one of the few in view close up -------------------------------------------------------------------------
  /** Whether a building shows its own drawing, for one of these reasons: "hot", "focus", "ready", "near". */
  function wake(s, why, on) {
    s.why ??= new Set();
    s.why[on ? "add" : "delete"](why);
    const el = s.b?.firstChild;
    if (!s.draw || !el) return;
    clearTimeout(s.sleep);
    if (s.why.size) {
      if (!el.firstChild) el.innerHTML = s.svg ??= s.draw();
      el.hidden = false;
    } else s.sleep = setTimeout(() => el.replaceChildren(), 260); // (once it has settled back from the pointer's lift)
  }
  let near = new Set(); // the ones awake because they're in view close up
  let nearTurn = 0;
  /** At rest: draws the view sharp, and wakes the buildings in it when they're few and large enough. */
  async function rest() {
    const turn = ++nearTurn, view = eye(), box = sheets.rect(view), art = (s) => s.b.firstChild;
    let want = cam.z >= LIVELY ? spots.filter((s) => s.draw && s.box.x < box.x + box.w && s.box.x + s.box.w > box.x && s.box.y < box.y + box.h && s.box.y + s.box.h > box.y) : [];
    if (want.length > LIVE) want = [];
    const awake = want.length > 0 && want.every((s) => near.has(s));
    if (awake || !near.size || !want.length) sheets.sharpen(view, awake);
    if (want.length && !awake) {
      // their own drawings a few at a time, unseen; then all at once, as the picture without them comes in
      let t = performance.now();
      for (const s of want) {
        if (art(s).firstChild) continue;
        art(s).hidden = true;
        art(s).innerHTML = s.svg ??= s.draw();
        if (performance.now() - t < 7) continue;
        await new Promise((r) => requestAnimationFrame(r));
        if (!alive || turn !== nearTurn) return want.forEach((s) => s.why?.size || art(s).replaceChildren()); // (it moves on)
        t = performance.now();
      }
      sheets.sharpen(view, true);
    }
    for (const s of near) if (!want.includes(s)) lull(s);
    for (const s of want) wake(s, "near", true);
    near = new Set(want);
    if (want.length) crisp();
  }
  /** One that's no longer in view close up: back into the picture, at once. */
  function lull(s) {
    wake(s, "near", false);
    if (s.why.size) return;
    clearTimeout(s.sleep);
    s.b.firstChild.replaceChildren();
  }
  /** Mid-move, once the sharp picture covers too little: the view drawn again, the buildings part of it. */
  function refresh() {
    nearTurn++;
    sheets.sharpen(eye());
    near.forEach(lull);
    near = new Set();
  }

  const all = []; // (in the order they stand on the map, north first: the way Tab goes through them)
  const RANK = { c: 0, p: 1, h: 2 };
  for (const id of Object.keys(LOCATIONS)) {
    const L = LOCATIONS[id], at = plan.places[id];
    if (!at || !(L.core || moduleOf(id) || id === "ledger")) continue;
    const st = stateOf(id), art = ART.buildings?.[id];
    all.push({
      id, kind: "place", name: L.name, x: at.x, y: at.y, s: at.scale, st, rank: 30 + RANK[at.spot], first: CLOSE[at.spot],
      art: art && { w: art.w, h: art.h, anchor: art.anchor, draw: () => art.draw(st) },
      hint: `Open ${L.name}`,
      attrs: { "data-loc": id, "aria-label": `${L.name}${st === "built" ? "" : st === "scaffold" ? " (ready to build)" : " (locked)"}` },
      open: (still) => zoomTo(id).then(() => still() && onOpen(id)),
      tipOf: () => placeTip(id),
    });
  }
  for (const l of plan.landmarks) {
    const art = ART.landmark(plan, l.art), word = l.href?.slice(1) ?? (l.next ? "world" : null);
    all.push({
      id: l.id, kind: "mark", name: `${l.emoji} ${l.name}`, x: l.x, y: l.y, s: l.scale, under: l.under, art: { ...art, draw: () => art.svg }, rank: l.far * 5, cls: ".bld-mark",
      hint: l.zoom ? `See ${l.name} up close` : `Go to ${l.name}`,
      attrs: { "data-mark": l.id, "aria-label": l.name, ...(word ? { "data-word": word } : {}) },
      open: (still) => {
        if (l.zoom) return void goTo({ x: l.x, y: l.y + 40, z: l.zoom });
        goTo({ x: l.x, y: l.y - art.h * l.scale * 0.35, z: Math.max(tgt.z, Math.min(1.2, 420 / (art.w * l.scale))) }).then(() => still() && onGo?.(l));
      },
      tipOf: () => ({ name: l.name, where: l.kind, text: l.tip }),
    });
  }
  let drawn = null; // the part of the day the land is drawn for
  // the mist past the world's edge goes on round the map
  const past = () => drawn && (world.style.backgroundColor = sheets.outside(drawn.time));
  const sheets = ART.sheets(plan, { states: Object.fromEntries(all.filter((o) => o.kind === "place").map((o) => [o.id, o.st])), painted: () => (past(), rest()) });
  world.prepend(sheets.el);
  const drawLand = (time, p) => {
    if (p === drawn?.p) return;
    const first = !drawn;
    drawn = { p, time };
    if (first) past();
    sheets.time(time, p);
  };
  for (const o of all.sort((a, b) => a.y - b.y)) {
    const spot = stand(o);
    blds.append(spot.b);
    if (o.kind === "place") els[o.id] = spot.b;
  }
  // the districts' names, large on the land itself until the buildings' own take over; a click comes closer
  for (const D of Object.values(plan.districts)) {
    if (D.id === "palace") continue;
    const label = h("div.map-land.display", { style: { "--land": D.color }, onclick: () => !dragged && (SFX.play("open"), goTo({ x: D.x, y: D.y, z: Math.max(0.42, tgt.z) })) }, D.name);
    labels.append(label);
    spots.push({ id: D.id, kind: "land", label, box: { x: D.x, y: D.y, w: 0, h: 0 }, base: [D.x, D.y], lw: 0, lh: 0, place: 8, spots: [8], rank: 12, first: 0.07, to: 0.28 });
  }
  spots.sort((a, b) => a.rank - b.rank);
  // the living map: sprites, culling, family colors on the names, beacons where something is ready
  const places = spots.filter((s) => s.kind === "place");
  const life = ART.life?.mountLife?.({ world, cam: camEl, before: blds, plan, buildings: Object.fromEntries(spots.filter((s) => s.b).map((s) => [s.id, s.b])), labels: Object.fromEntries(places.map((s) => [s.id, s.label])), badge: badgeOf, onReady: (id, on) => wake(places.find((s) => s.id === id), "ready", on) });

  /** What the card over a building says. */
  function placeTip(id) {
    const L = LOCATIONS[id];
    const st = stateOf(id);
    const m = moduleOf(id) ? moduleMastery(id) : null;
    const badge = badgeOf(id);
    return {
      name: L.name,
      where: plan.districts[plan.places[id].district]?.name ?? "",
      text: L.blurb,
      chips: [
        st === "built" ? (m && m.all ? h("span.chip.green", `Codex ${m.done}/${m.all}`) : null) : h("span.chip.gold", st === "scaffold" ? "🔨 Ready to build" : "🔒 Locked"),
        badge ? h("span.chip.gold", `⭐ ${badge.text ?? badge.count}`) : null,
      ],
    };
  }
  function showTip({ name, where, text, chips = [] }, b) {
    clear(tip, h("b.display", name), h("span.world-tip-region", where), h("p", text), ...chips);
    tip.classList.add("on");
    const r = b.getBoundingClientRect();
    // over it, or under it where there's no room above
    const over = r.top - vy - 10 - tip.offsetHeight > 6;
    Object.assign(tip.style, { left: `${Math.min(vw - 280, Math.max(8, r.left - vx + r.width / 2 - 130))}px`, top: `${over ? r.top - vy - 10 : Math.min(vh - 8, r.bottom - vy + 10 + tip.offsetHeight)}px` });
    SFX.play("hover");
  }
  function hideTip() {
    tip.classList.remove("on");
  }

  // --- badges ride on their building's name ---------------------------------------------------
  function drawBadges() {
    taken = null; // (the help bubble may have come, gone or been dragged elsewhere)
    for (const s of places) {
      const badge = badgeOf(s.id);
      s.badge.hidden = !badge;
      if (badge) s.badge.textContent = badge.count ? String(badge.count) : "!";
    }
  }
  const badgeIv = setInterval(drawBadges, 2000);

  // --- where each name sits, and from which zoom it shows (art/names.js): once, so names never jump while the map moves ---
  function measureLabels() {
    let changed = false;
    for (const s of spots) {
      const w = s.label.offsetWidth + (s.badge ? BADGE_ROOM : 0);
      const hh = s.label.offsetHeight;
      if (w !== s.lw || hh !== s.lh) changed = true;
      s.lw = w;
      s.lh = hh;
    }
    if (!changed) return;
    placeNames(spots, { max: MAX_Z });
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
  // out to the whole world in view, mountains and all; the map opens on the whole land
  const minZ = () => Math.min(MAX_Z, vw / W, vh / H) || 0.03;
  const landZ = () => Math.max(minZ(), Math.min(vw, vh) / (2 * plan.land * 1.05));
  const cam = saved ?? { x: plan.mid[0], y: plan.mid[1], z: 0 };
  const tgt = { ...cam };
  let anchor = null; // { sx, sy, wx, wy }: a world point held under a screen point while the zoom eases
  let fling = null; // { x, y } world px per second after a drag lets go
  let waiters = []; // promises waiting for the camera to come to rest
  let dirty = true;

  function clamp(c) {
    c.z = Math.max(minZ(), Math.min(MAX_Z, c.z));
    const hw = vw / 2 / c.z;
    const hh = vh / 2 / c.z;
    c.x = hw * 2 >= W ? W / 2 : Math.max(hw, Math.min(W - hw, c.x));
    c.y = hh * 2 >= H ? H / 2 : Math.max(hh, Math.min(H - hh, c.y));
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
  let still = 0; // how long the view has held still under a finger (s)
  let quick = true; // drawing the view again is quick enough to do it in mid-move
  let sharp = 0; // when the view was last drawn in mid-move
  let off = null;
  /** The map's origin on screen, the zoom, the view's size and place: what sheets.js draws by. */
  const eye = () => ({ ox: vw / 2 - cam.x * cam.z, oy: vh / 2 - cam.y * cam.z, z: cam.z, vw, vh, vx, vy });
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
    const done = !fling && !anchor && !dragging && Math.abs(cam.x - tgt.x) * cam.z < 0.25 && Math.abs(cam.y - tgt.y) * cam.z < 0.25 && Math.abs(Math.log(cam.z / tgt.z)) < 1e-3;
    if (done) Object.assign(cam, tgt);
    const moved = render();
    if (done) {
      off?.();
      off = null;
      settle();
      for (const r of waiters.splice(0)) r();
    } else if (moved) {
      still = 0;
      // a long move: the sharp picture has slid mostly out of view, or been blown up a lot
      const now = performance.now(), c = now - sharp > 450 && quick ? sheets.covered(eye()) : null;
      if (c && (c.share < 0.55 || c.blown > 2.6)) {
        sharp = now;
        refresh();
        quick = performance.now() - now < 12; // (where drawing it holds the page up, it waits for the end of the move)
      }
    } else if ((still += dt) > 0.16 && moving) settle(); // (held still under a finger)
  }

  let lastKey = "";
  function render() {
    const key = `${cam.x.toFixed(2)}|${cam.y.toFixed(2)}|${cam.z.toFixed(5)}|${vw}|${vh}`;
    if (key === lastKey && !dirty) return false;
    lastKey = key;
    dirty = false;
    const ox = vw / 2 - cam.x * cam.z;
    const oy = vh / 2 - cam.y * cam.z;
    camEl.style.transform = `translate3d(${ox}px, ${oy}px, 0) scale(${cam.z})`;
    sheets.at(ox, oy, cam.z);
    life?.view(ox, oy, cam.z, vw, vh);
    if (!moving) {
      moving = true;
      nearTurn++;
      world.classList.add("moving");
    }
    // names: fixed size, whole pixels, never scaled, each from the zoom it has room at. One whose building is on screen is kept
    // whole inside the view: names that fit where they belong go first; one that would be cut by
    // the edge or sit under the zoom buttons tries its other spots (nudged in from the edge), and
    // fades out only if none is clear, rather than show half its letters or cover another name.
    const M = 6;
    const boxes = controlRects(), under = (r) => boxes.some((c) => hit(r, c));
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
      if (cam.z < sp.from || cam.z > sp.to) continue; // no room for it yet, or its time is over
      if (bx < M || bx > vw - M || by < M || by > vh - M || under({ x: bx, y: by, w: 0, h: 0 })) continue; // its building's base is off screen
      const r = at(sp, sp.place);
      if (inView(r) && !under(r)) {
        sp.want = { r, p: sp.place };
        shown.push(r);
      } else if (sp.kind !== "land") later.push(sp);
    }
    for (const sp of later) {
      for (const p of [...new Set([sp.alt ?? sp.place, sp.place, 0, 1, 2, 3, 4, 5, 6, 7])]) {
        const r0 = at(sp, p);
        const r = { ...r0, x: Math.max(M, Math.min(vw - r0.w - M, r0.x)), y: Math.max(M, Math.min(vh - r0.h - M, r0.y)) };
        if (under(r) || shown.some((q) => hit(r, q))) continue;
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
    return true;
  }
  /** Where the zoom buttons and the help bubble lie over the map (names keep out of there). */
  let taken = null;
  function controlRects() {
    return (taken ??= [controls, document.querySelector(".sg-root:not(.open) .sg-dock")].map((el) => el?.getBoundingClientRect()).filter((r) => r?.width).map((r) => ({ x: r.left - vx, y: r.top - vy, w: r.width, h: r.height })));
  }
  /**
   * The buildings and sprites move as one GPU layer (smooth), drawn at the zoom it had when the move began; at rest they're
   * drawn again at the zoom it has now, so they stay sharp at every zoom.
   */
  function crisp() {
    camEl.classList.add("sharpen");
    requestAnimationFrame(() => requestAnimationFrame(() => camEl.classList.remove("sharpen")));
  }
  /** When the view rests: save it, pick the region's music, and let the map be redrawn sharp at this zoom. */
  function settle() {
    still = 0;
    rest();
    if (moving) {
      moving = false;
      world.classList.remove("moving");
      crisp();
    }
    try {
      sessionStorage.setItem("map.cam", JSON.stringify(cam));
    } catch {}
    tune();
  }
  // the music follows the district in view (and the night); from far out it's the world's own
  function tune() {
    if (!world.isConnected) return;
    const D = cam.z < 0.3 ? null : plan.districts[plan.districtAt(cam.x, cam.y)];
    Music?.play(world.dataset.phase === "night" ? "night" : D?.music ?? "title", { intensity: 0.2 });
  }

  function panTo(id) {
    const [x, y] = posOf(id);
    return goTo({ x, y: y - 60 });
  }
  function zoomTo(id) {
    const [x, y] = posOf(id);
    return goTo({ x, y: y - 50, z: Math.min(MAX_Z, Math.max(tgt.z * 1.6, 1.5)) });
  }
  /** The whole land; from there the whole world, and back. */
  function seeAll() {
    const [x, y] = plan.mid, z = landZ(), there = Math.abs(Math.log(tgt.z / z)) < 0.05 && Math.hypot(tgt.x - x, tgt.y - y) * z < 30;
    return there ? goTo({ x: W / 2, y: H / 2, z: minZ() }) : goTo({ x, y, z });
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
    touch = e.pointerType !== "mouse";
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
    if (e.target.closest(".bld, .map-label, .map-land, .map-zoom")) return;
    zoomBy(e.shiftKey ? 1 / STEP / STEP : STEP * STEP, e.clientX - vx, e.clientY - vy);
  });
  zoomIn.addEventListener("click", () => zoomBy(STEP));
  zoomOut.addEventListener("click", () => zoomBy(1 / STEP));
  zoomAll.addEventListener("click", seeAll);
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, .dlg, .sheet") || document.querySelector(".fx-reveal, .modal")) return;
    const step = 140 / cam.z;
    const k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (k && !e.target.closest?.(".bld")) {
      goTo({ x: tgt.x + k[0], y: tgt.y + k[1] });
      e.preventDefault();
    } else if (e.key === "+" || e.key === "=") zoomBy(STEP);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / STEP);
    else if (e.key === "0") seeAll();
  };
  addEventListener("keydown", onKey);

  const onResize = () => {
    taken = null;
    const whole = vw && Math.abs(Math.log(tgt.z / landZ())) < 0.02; // (the whole land in view stays so in a new window size)
    measureView();
    measureLabels();
    if (whole) tgt.z = cam.z = landZ();
    clamp(tgt);
    clamp(cam);
    dirty = true;
    kick();
    fit();
  };
  // the map's own box (not the window): the HUD above it settles its height after the map is built
  const sizeWatch = new ResizeObserver(onResize);
  sizeWatch.observe(world);

  // --- day and night ----------------------------------------------------------------------------
  function phase() {
    const { p, time } = dayPart();
    world.dataset.phase = p;
    drawLand(time, p);
  }
  const phaseIv = setInterval(phase, 30000);

  // --- the cast walking around -----------------------------------------------------------------
  const built = () => Object.keys(els).filter((id) => stateOf(id) === "built");
  /** Somewhere to walk to from building `id`: one of the nearest, never across the whole land. */
  const nextTo = (id) => {
    const [x, y] = posOf(id), near = built().filter((o) => o !== id).map((o) => [o, Math.hypot(posOf(o)[0] - x, posOf(o)[1] - y)]).sort((a, b) => a[1] - b[1]).slice(0, 5);
    return near[(Math.random() * near.length) | 0]?.[0];
  };
  const walkers = [];
  for (let i = 1; i < CAST.length; i++) {
    const start = built()[(i * 7) % Math.max(1, built().length)] ?? "forge";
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
        const to = nextTo(w.at);
        if (to) walk(w, to);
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
  if (!cam.z) cam.z = landZ();
  clamp(cam);
  drawLand(0.42, "day");
  await document.fonts?.ready?.catch?.(() => {});
  drawBadges();
  measureLabels();
  Object.assign(tgt, cam);
  fit();
  dirty = true;
  render();
  settle();
  phase();
  await Promise.race([sheets.ready, new Promise((r) => setTimeout(r, 6000))]); // (the loading screen stays until there's a world to see)

  function destroy() {
    alive = false;
    off?.();
    life?.destroy();
    offWalk();
    offFx();
    offTx();
    clearInterval(badgeIv);
    clearInterval(phaseIv);
    sheets.destroy();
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

export { G };
