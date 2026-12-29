// The world's own HUD layer, over the canvas and under the game's HUD: the
// minimap (islands, the Send Moon, places, the Launchpad, a beacon, everyone else,
// the NPCs you race, you and where you look), the region banner when you cross into a region, the
// "E Enter …" prompt, the Go ▶ card (a beacon and a path to a place, with a
// Warp button), the controls hint, photo mode's bar, the warp flash, the nitro
// gauge (ready, burning, recharging) and the speed lines of a blast-off or a
// nitro. All text at the text floor.
import { SEE, keyed } from "../vr/see.js";
import { CAT_OF, emblemSVG } from "../engine/art/style.js";
import { LOOKS } from "./islands.js";
import { contours } from "./layout.js";
import { ratio } from "../crisp.js";
import { ARENA, outline as arenaOutline, toWorld as arenaToWorld } from "./sports/arenas.js";
import { MAP_ZOOM_MAX, MAP_ZOOM_MIN, clampMapZoom, mapSpan, moonDisc, orbitDisc, pinchMapZoom, stepMapZoom, viewRadius, wheelMapZoom, zoomedRadius } from "./mapframe.js";
import { escHtml as esc } from "../helpers.js";
import { flag, sizeOf } from "../onpage.js";

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

export function createHud3d(layer, { layout, onMinimap, onWarpTo, onWalkTo, coarse, moon = null, moonNow = null }) {
  // --- minimap -------------------------------------------------------------------------------
  const mapWrap = el("div", "meta-minimap-wrap");
  const mapBtn = el("button", "meta-minimap");
  mapBtn.type = "button";
  const mapTip = moon
    ? "The map of the world, out to the Send Moon. Scroll or pinch to zoom; + and − do the same. Click opens the places (M)"
    : "The map of the world. Scroll or pinch to zoom; + and − do the same. Click opens the places (M)";
  mapBtn.setAttribute("data-tip", mapTip);
  const mapLabel = moon ? "Minimap, including the Send Moon. Zoom with the wheel, a pinch, or plus and minus" : "Minimap. Zoom with the wheel, a pinch, or plus and minus";
  mapBtn.setAttribute("aria-label", mapLabel);
  const cvs = el("canvas");
  mapBtn.append(cvs);
  const mapName = el("span", "meta-minimap-name");
  mapBtn.append(mapName);
  const zoomBar = el("div", "meta-minimap-zoom");
  const zoomIn = el("button", "meta-minimap-zoom-btn", "+");
  const zoomOut = el("button", "meta-minimap-zoom-btn", "−");
  zoomIn.type = zoomOut.type = "button";
  zoomIn.setAttribute("aria-label", "Zoom in on the minimap");
  zoomOut.setAttribute("aria-label", "Zoom out on the minimap");
  zoomIn.setAttribute("data-tip", "Zoom in");
  zoomOut.setAttribute("data-tip", "Zoom out");
  zoomBar.append(zoomIn, zoomOut);
  // the key to the other players' marks, under the map while anyone else is on it: a shape as well as a colour each
  // (a ringed green dot, a plain white dot, a diamond), so the two never hang on colour alone
  const mapKey = el("div", "meta-minimap-key");
  mapKey.hidden = true;
  const keyItem = (kind, word, tip) => {
    const s = el("span", "meta-minimap-key-item");
    s.setAttribute("data-tip", tip);
    s.append(el("span", `meta-minimap-mark meta-minimap-mark-${kind}`), word);
    return s;
  };
  const keyNpc = keyItem("npc", "CPU", "A diamond: a computer player in the game you are in");
  mapKey.append(
    keyItem("verified", "Verified", "A green dot with a ring: a player signed in with SendRH"),
    keyItem("guest", "Guest", "A plain white dot: a guest, or a player not signed in with SendRH"),
    keyNpc,
  );
  // a phone has no room to keep the key up: a small ? at the map's corner shows it for a few seconds, and a second tap
  // puts it away (the owner's default, 2026-12-08). The Menu's Places tab still carries the whole key.
  const keyBtn = el("button", "meta-minimap-keybtn", "?");
  keyBtn.type = "button";
  keyBtn.setAttribute("aria-label", "What the dots on the map mean");
  keyBtn.setAttribute("data-tip", "What the dots on the map mean");
  keyBtn.setAttribute("aria-expanded", "false");
  let keyTimer = 0;
  const showKey = (on) => {
    clearTimeout(keyTimer);
    mapWrap.classList.toggle("key-on", on);
    keyBtn.setAttribute("aria-expanded", String(on));
    if (on) keyTimer = setTimeout(() => showKey(false), 6000);
  };
  keyBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showKey(!mapWrap.classList.contains("key-on"));
  });
  mapWrap.append(mapBtn, zoomBar, mapKey, keyBtn);
  layer.append(mapWrap);
  const ZOOM_KEY = "sendy.minimapZoom";
  let userZoom = 1;
  try {
    userZoom = clampMapZoom(localStorage.getItem(ZOOM_KEY));
  } catch {
    userZoom = 1;
  }
  let zoomDirty = true;
  let ignoreClicksUntil = 0;
  const paintZoom = () => {
    zoomIn.disabled = userZoom >= MAP_ZOOM_MAX - 1e-9;
    zoomOut.disabled = userZoom <= MAP_ZOOM_MIN + 1e-9;
    zoomIn.setAttribute("aria-disabled", String(zoomIn.disabled));
    zoomOut.setAttribute("aria-disabled", String(zoomOut.disabled));
  };
  const rememberZoom = () => {
    try {
      localStorage.setItem(ZOOM_KEY, String(userZoom));
    } catch {
      /* a private window can refuse the write; the zoom still holds for this visit */
    }
  };
  const setZoom = (z, save) => {
    const next = clampMapZoom(z);
    if (next === userZoom && !zoomDirty) return;
    userZoom = next;
    zoomDirty = true;
    paintZoom();
    if (save) rememberZoom();
  };
  paintZoom();
  zoomIn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setZoom(stepMapZoom(userZoom, 1), true);
  });
  zoomOut.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setZoom(stepMapZoom(userZoom, -1), true);
  });
  mapWrap.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setZoom(wheelMapZoom(userZoom, e.deltaY, e.deltaMode), true);
    },
    { passive: false },
  );
  mapWrap.addEventListener("keydown", (e) => {
    if (e.key !== "+" && e.key !== "=" && e.key !== "-" && e.key !== "_") return;
    e.preventDefault();
    setZoom(stepMapZoom(userZoom, e.key === "+" || e.key === "=" ? 1 : -1), true);
  });
  const pointers = new Map();
  let pinch = null;
  let pinched = false;
  const pinchEnd = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size >= 2) return;
    if (pinched) {
      ignoreClicksUntil = performance.now() + 500;
      rememberZoom();
    }
    pinch = null;
    pinched = false;
  };
  mapWrap.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".meta-minimap-zoom, .meta-minimap-keybtn")) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size !== 2) return;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)), z: userZoom };
    pinched = false;
  });
  mapWrap.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (Math.abs(d - pinch.d) > 8) pinched = true;
    setZoom(pinchMapZoom(pinch.z, d / pinch.d), false);
  });
  mapWrap.addEventListener("pointerup", pinchEnd);
  mapWrap.addEventListener("pointercancel", pinchEnd);
  mapBtn.addEventListener("click", (e) => {
    if (performance.now() < ignoreClicksUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onMinimap?.();
  });
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const islandSpan = Math.max(bx1 - bx0, bz1 - bz0) + 20;
  // the square takes in the Send Moon, so its disc is drawn on the map and not past the edge
  // (the moon goes round the world: the square holds its whole round, and its disc moves to where it is now)
  const disc = moonDisc(moon);
  const sweep = orbitDisc(moon);
  const { cx: cx0, cz: cz0, span } = mapSpan(layout.bounds, sweep);
  // the static picture, in its own units (BS a side; finer when the square is wider): its outlines are worked out once
  // and drawn each time straight at the size they're shown, so it's sharp at any zoom
  const BS = sweep && disc && sweep.r > disc.r ? 640 : 360;
  const toPx = (x, z) => [((x - cx0) / span + 0.5) * BS, ((z - cz0) / span + 0.5) * BS];
  const lines = (segs) => {
    const p = new Path2D();
    for (const [ax, ay, bx, by] of segs) p.moveTo(ax, ay), p.lineTo(bx, by);
    return p;
  };
  const closed = (points) => {
    const p = new Path2D();
    points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.closePath();
    return p;
  };
  const grid = [];
  for (let i = 0; i <= BS; i += 24) grid.push([i, 0, i, BS], [0, i, BS, i]);
  // [path, fill, stroke, width], in the order they're laid down
  const still = [
    [lines(grid), null, "rgba(255,255,255,0.1)", 1], // a faint grid
    [lines(layout.bridges.map((b) => [...toPx(b.ax, b.az), ...toPx(b.bx, b.bz)])), null, "rgba(0,229,255,0.85)", 3],
  ];
  for (const r of layout.regionIds) {
    const L = LOOKS[r];
    for (const loop of contours(layout.islands[r], 0, { smooth: 1, tol: 0.8 })) still.push([closed(loop.map(([x, z]) => toPx(x, z))), L.top, L.trim, 2]);
    const roads = (layout.roads[r] ?? []).map((s) => [...toPx(s[0], s[1]), ...toPx(s[2], s[3])]);
    still.push([lines(roads), null, layout.palace ? "rgba(198,240,0,0.6)" : "rgba(255,255,255,0.28)", 2]); // (Sendy Universe's are lanes of energy)
  }
  // the sports' stadiums (sports/arenas.js): each its footprint in its stone, edged in its sport's colour
  for (const a of layout.arenas ?? []) {
    const S = ARENA[a.sport];
    if (S) still.push([closed(arenaOutline(S, 0, 2).map(([lx, lz]) => toPx(...arenaToWorld(a, lx, lz)))), S.stone, S.gem, 2]);
  }
  const spots = new Path2D(), dotsIn = new Path2D();
  for (const p of layout.places.values()) {
    const [x, y] = toPx(p.x, p.z);
    spots.rect(x - 4, y - 4, 8, 8);
    dotsIn.rect(x - 2.5, y - 2.5, 5, 5);
  }
  const lp = layout.launchpad, home = lp.pad === false ? lp.spawn : lp; // (home: the Launchpad, or the palace's Ascension Deck)
  const ring = new Path2D();
  ring.arc(...toPx(home.x, home.z), 7, 0, Math.PI * 2);
  still.push([spots, "#141a12"], [dotsIn, "#fff4dc"], [ring, null, "#c6f000", 3]);
  function drawStill(g) {
    g.fillStyle = "rgba(6,9,5,0.92)";
    g.fillRect(0, 0, BS, BS);
    for (const [path, fill, stroke, width] of still) {
      if (fill) (g.fillStyle = fill), g.fill(path);
      if (stroke) (g.strokeStyle = stroke), (g.lineWidth = width), g.stroke(path);
    }
  }
  let mapAt = 0;
  // layers on the minimap (ski/minimap.js: the mountains): ground(g, v) under the Send Moon, labels(g, v) over all but you
  const layers = new Set();
  // what the layers keep their labels clear of (the name chip, the zoom buttons) and the font they set them in (the
  // chip's, at the text floor), in the canvas's pixels: re-read when those change size
  let keepOut = [], labelFont = "800 14px sans-serif", labelPx = 14;
  const readKeep = () => {
    const dpr = ratio();
    const o = mapBtn.getBoundingClientRect();
    keepOut = [mapName, zoomBar].filter((e) => e.offsetWidth).map((e) => {
      const r = e.getBoundingClientRect();
      return [(r.left - o.left) * dpr, (r.top - o.top) * dpr, (r.right - o.left) * dpr, (r.bottom - o.top) * dpr];
    });
    const cs = getComputedStyle(mapName);
    labelPx = (parseFloat(cs.fontSize) || 14) * dpr;
    labelFont = `${cs.fontWeight} ${labelPx}px ${cs.fontFamily}`;
  };
  new ResizeObserver(readKeep).observe(mapName);
  new ResizeObserver(readKeep).observe(zoomBar);
  // marks on the minimap (skyworld.js: the launch pads, the race ring): { x, z, color, shape: "pad" | "ring" | "dot", hidden }
  const marks = new Set();
  function drawMarks(g, px, pz, k, S, dpr, t) {
    for (const m of marks) {
      if (m.hidden) continue;
      let x = (((m.x - cx0) / span + 0.5) * BS - px) * k + S / 2, y = (((m.z - cz0) / span + 0.5) * BS - pz) * k + S / 2;
      const out = x < 8 || y < 8 || x > S - 8 || y > S - 8;
      x = Math.max(8, Math.min(S - 8, x));
      y = Math.max(8, Math.min(S - 8, y));
      g.save();
      g.translate(x, y);
      g.strokeStyle = "#141a12";
      g.lineWidth = 2 * dpr;
      g.fillStyle = m.color ?? "#ffffff";
      if (m.shape === "pad") {
        g.beginPath();
        g.arc(0, 0, 5.5 * dpr, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.fillStyle = "#141a12";
        g.beginPath();
        g.moveTo(0, -3.5 * dpr);
        g.lineTo(3 * dpr, 2 * dpr);
        g.lineTo(-3 * dpr, 2 * dpr);
        g.closePath();
        g.fill();
      } else if (m.shape === "ring") {
        const r = (out ? 4.5 : 6 + Math.sin(t * 5) * 1.5) * dpr;
        g.strokeStyle = m.color ?? "#ffb340";
        g.lineWidth = 3 * dpr;
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.stroke();
      } else {
        g.beginPath();
        g.arc(0, 0, 4 * dpr, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  }
  // others on the minimap (world.js setPeople: () => [{ x, z, npc, verified }]), always (the owner, 2026-12-08: "Show
  // other users on the mini map always, show guests as white and verified users as green"): players signed in with
  // SendRH.com as green dots, guests and the rest as white ones, the NPCs you race as white diamonds; anyone past the
  // circle sits on its rim, smaller, the way they are. A verified dot also wears a ring, so the two are told apart by
  // shape as well as colour; the key under the map (mapKey) names each mark
  const PEOPLE = { verified: "#2fe07a", other: "#ffffff" };
  let people = null;
  // who is on it, in words, for the map's own label and its key (told only when the count changes)
  let peopleTold = "";
  const count = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : null);
  function tellPeople(list) {
    let v = 0, o = 0, c = 0;
    for (const p of list ?? []) p.npc ? c++ : p.verified ? v++ : o++;
    const told = `${v}/${o}/${c}`;
    if (told === peopleTold) return;
    peopleTold = told;
    const words = [count(v, "verified player", "verified players"), count(o, "guest", "guests"), count(c, "computer player", "computer players")].filter(Boolean);
    mapBtn.setAttribute("aria-label", words.length ? `${mapLabel}. On it: ${words.join(", ")}` : mapLabel);
    mapKey.hidden = !words.length;
    keyNpc.hidden = !c;
  }
  function drawPeople(g, px, pz, k, S, dpr) {
    const list = people?.();
    tellPeople(list);
    if (!list?.length) return;
    const R = S / 2 - 6 * dpr;
    g.save();
    g.strokeStyle = "#141a12";
    g.lineWidth = 1.5 * dpr;
    for (const p of list) {
      let x = (((p.x - cx0) / span + 0.5) * BS - px) * k + S / 2, y = (((p.z - cz0) / span + 0.5) * BS - pz) * k + S / 2;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const d = Math.hypot(x - S / 2, y - S / 2), rim = d > R;
      if (rim) (x = S / 2 + ((x - S / 2) * R) / d), (y = S / 2 + ((y - S / 2) * R) / d);
      g.beginPath();
      if (p.npc) {
        const d = 4.5 * dpr;
        g.moveTo(x, y - d);
        g.lineTo(x + d, y);
        g.lineTo(x, y + d);
        g.lineTo(x - d, y);
        g.closePath();
        g.fillStyle = "#f4f6f0";
      } else {
        g.arc(x, y, (rim ? 2.6 : 3.5) * dpr, 0, Math.PI * 2);
        g.fillStyle = p.verified ? PEOPLE.verified : PEOPLE.other;
      }
      g.fill();
      g.stroke();
      // a verified player wears a ring as well as the green
      if (!p.npc && p.verified) {
        g.beginPath();
        g.arc(x, y, (rim ? 5 : 6.4) * dpr, 0, Math.PI * 2);
        g.lineWidth = 3 * dpr;
        g.stroke();
        g.strokeStyle = PEOPLE.verified;
        g.lineWidth = 1.4 * dpr;
        g.stroke();
        g.strokeStyle = "#141a12";
        g.lineWidth = 1.5 * dpr;
      }
    }
    g.restore();
  }
  function drawMap(player, camYaw, beacon, t) {
    if (!zoomDirty && t - mapAt < (SEE.on && !SEE.map ? 1 : 0.1)) return; // (in VR it's on your wrist: kept up while you look at it)
    zoomDirty = false;
    mapAt = t;
    const W = sizeOf(cvs).w || 160;
    const dpr = ratio();
    if (cvs.width !== Math.round(W * dpr)) cvs.width = cvs.height = Math.round(W * dpr);
    const g = cvs.getContext("2d");
    const S = cvs.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    // centred on you. The view widens until the Send Moon's disc is inside the circle
    // (mapframe.js), and tightens toward the old close view as you reach it.
    const live = disc && moonNow?.();
    if (live) (disc.x = live.x), (disc.z = live.z);
    const zoom = span / (2 * zoomedRadius(viewRadius(player.pos.x, player.pos.z, disc, islandSpan), userZoom));
    const px = ((player.pos.x - cx0) / span + 0.5) * BS, pz = ((player.pos.z - cz0) / span + 0.5) * BS;
    g.fillStyle = "#060905";
    g.fillRect(0, 0, S, S);
    const k = (S / BS) * zoom;
    g.setTransform(k, 0, 0, k, S / 2 - px * k, S / 2 - pz * k);
    drawStill(g);
    g.setTransform(1, 0, 0, 1, 0, 0);
    // the layers' view: world (x, z) to the circle's pixels, its pixels a metre, and you
    const ppm = (BS * k) / span, ox = (0.5 * BS - (cx0 / span) * BS - px) * k + S / 2, oy = (0.5 * BS - (cz0 / span) * BS - pz) * k + S / 2;
    const v = layers.size ? { S, dpr, ppm, t, x: (x) => ox + x * ppm, y: (z) => oy + z * ppm, you: player.pos, keepOut, font: labelFont, fontPx: labelPx } : null;
    for (const L of layers) L.ground?.(g, v);
    // the Send Moon, in the circle's own pixels
    if (disc) {
      const mx = (((disc.x - cx0) / span + 0.5) * BS - px) * k + S / 2;
      const my = (((disc.z - cz0) / span + 0.5) * BS - pz) * k + S / 2;
      const mr = ((disc.r / span) * BS) * k;
      const glow = g.createRadialGradient(mx, my, mr * 0.72, mx, my, mr * 1.08);
      glow.addColorStop(0, "rgba(198, 240, 0, 0)");
      glow.addColorStop(1, "rgba(198, 240, 0, 0.6)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(mx, my, mr * 1.08, 0, Math.PI * 2);
      g.fill();
      const body = g.createRadialGradient(mx - mr * 0.32, my - mr * 0.36, mr * 0.08, mx, my, mr);
      body.addColorStop(0, "#ffffff");
      body.addColorStop(0.45, "#e6ecdc");
      body.addColorStop(1, "#4f5e3a");
      g.beginPath();
      g.arc(mx, my, mr, 0, Math.PI * 2);
      g.fillStyle = body;
      g.fill();
      g.fillStyle = "rgba(20, 26, 18, 0.5)";
      for (const [dx, dy, cr] of [[-0.22, 0.12, 0.2], [0.3, -0.08, 0.13], [0.02, 0.34, 0.11], [-0.08, -0.28, 0.09]]) {
        g.beginPath();
        g.arc(mx + dx * mr, my + dy * mr, cr * mr, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = "#c6f000";
      g.lineWidth = Math.max(1.5, 2 * dpr);
      g.beginPath();
      g.arc(mx, my, mr, 0, Math.PI * 2);
      g.stroke();
    }
    // the beacon
    if (beacon) {
      let bx = (((beacon.x - cx0) / span + 0.5) * BS - px) * k + S / 2, by = (((beacon.z - cz0) / span + 0.5) * BS - pz) * k + S / 2;
      const out = bx < 8 || by < 8 || bx > S - 8 || by > S - 8;
      bx = Math.max(8, Math.min(S - 8, bx));
      by = Math.max(8, Math.min(S - 8, by));
      g.fillStyle = "#ffb340";
      g.beginPath();
      g.arc(bx, by, (out ? 5 : 6 + Math.sin(t * 6) * 2) * dpr, 0, Math.PI * 2);
      g.fill();
    }
    drawMarks(g, px, pz, k, S, dpr, t);
    drawPeople(g, px, pz, k, S, dpr);
    for (const L of layers) L.labels?.(g, v);
    // the view wedge and you
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(-camYaw);
    g.fillStyle = "rgba(198,240,0,0.16)";
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, S * 0.32, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    g.fill();
    g.restore();
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(-player.yaw + Math.PI);
    g.fillStyle = "#c6f000";
    g.strokeStyle = "#141a12";
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.moveTo(0, -8 * dpr);
    g.lineTo(6 * dpr, 7 * dpr);
    g.lineTo(0, 4 * dpr);
    g.lineTo(-6 * dpr, 7 * dpr);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
  }

  // --- the region banner -------------------------------------------------------------------------
  const banner = el("div", "meta-banner");
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  layer.append(banner);
  let bannerT = 0;
  function showBanner(r) {
    const R = layout.regions[r];
    if (!R) return;
    banner.innerHTML = `<small>Now entering</small><b>${esc(R.name)}</b>`;
    banner.style.setProperty("--region", LOOKS[r]?.trim ?? R.color);
    banner.classList.remove("on");
    void banner.offsetWidth;
    banner.classList.add("on");
    clearTimeout(bannerT);
    bannerT = setTimeout(() => banner.classList.remove("on"), 2800);
    regionName = R.name;
    nameChip();
  }
  // the chip under the minimap: the region you're in, or where you are on ground that's no region (a mountain)
  let regionName = "", placeName = null;
  function nameChip() {
    mapName.textContent = placeName?.name ?? regionName;
    if (placeName?.short && (mapName.scrollWidth > mapName.clientWidth || mapName.offsetHeight > 2.8 * parseFloat(getComputedStyle(mapName).lineHeight))) mapName.textContent = placeName.short; // (two lines at most)
  }

  // --- the prompt ------------------------------------------------------------------------------
  const prompt = el("div", "meta-prompt");
  prompt.setAttribute("aria-live", "polite");
  layer.append(prompt);
  // (in VR it hangs at the thing itself: vr/floats.js)
  prompt._at = () => {
    const at = typeof promptIt?.at === "function" ? promptIt.at() : promptIt?.at;
    return at && { x: at.x, y: (at.y ?? SEE.world?.player.pos.y ?? 0) + 1.25, z: at.z };
  };
  let promptIt = null, promptVerb = null, promptHold = null, promptAlt = null, promptHtml = "", promptKey = "E";
  // it: what E does; alt: on a ride, what F does there (interact.js's second slot), or null
  function setPrompt(it, alt = null) {
    if (it === promptIt && alt === promptAlt && promptKey === keyed("E") && (!it || (it.verb === promptVerb && it.hold === promptHold))) return;
    promptIt = it;
    promptAlt = alt;
    promptKey = keyed("E");
    promptVerb = it?.verb ?? null;
    promptHold = it?.hold ?? null;
    if (!it) {
      flag(prompt, "on", false);
      promptHtml = ""; // (the same door again is said again)
      return;
    }
    const cat = it.place ? CAT_OF[it.place] : null;
    const html = `${coarse && !SEE.on ? "" : `<kbd aria-hidden="true" data-own>${promptKey}</kbd>`}${cat ? `<span class="meta-prompt-token">${emblemSVG(cat, 26)}</span>` : ""}<span class="meta-prompt-what">${esc(it.verb)} <b>${esc(it.label)}</b>${it.hold && it.onHold ? ` <i class="meta-prompt-hold">· ${coarse && !SEE.on ? "hold" : `hold ${SEE.on ? "it" : "E"}`}: ${esc(it.hold)}</i>` : ""}</span>${alt ? `<span class="meta-prompt-alt">${coarse && !SEE.on ? "F:" : `<kbd aria-hidden="true" data-own>${keyed("F")}</kbd>`} ${esc(alt.verb)} <b>${esc(alt.label)}</b></span>` : ""}`;
    if (html !== promptHtml) {
      prompt.innerHTML = promptHtml = html; // (a ride's prompt is a new one every frame: the same words stay)
      if (!it.leave) SEE.feel?.("near"); // (there's something to use here)
    }
    flag(prompt, "on", true);
  }
  /** How far into a press-and-hold (0–1): a bar fills along the prompt's foot. */
  function setHold(k) {
    flag(prompt, "holding", k > 0);
    if (k > 0) prompt.style.setProperty("--hold", k.toFixed(3));
  }

  // --- the Go ▶ card: a beacon, the way there, and a warp -----------------------------------------
  const card = el("div", "meta-go");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Directions");
  layer.append(card);
  let goPlace = null;
  function setGo(place, dist = null) {
    goPlace = place;
    if (!place) {
      card.classList.remove("on");
      return;
    }
    card.innerHTML = `<div class="meta-go-txt"><small>📍 Go to</small><b>${esc(place.name)}</b><span class="meta-go-d"></span></div>`;
    const warp = el("button", "btn btn-primary btn-sm meta-go-warp", "Warp ▶");
    warp.type = "button";
    warp.setAttribute("data-tip", "Warp straight to its door and go in");
    warp.addEventListener("click", () => (place.warp ? place.warp() : onWarpTo?.(place.id))); // (a spot of a world's own loop brings its own way there)
    if (place.id === "pt" && !place.warp) warp.hidden = true;
    const walk = el("button", "btn btn-ghost btn-sm", "Walk");
    walk.type = "button";
    walk.setAttribute("data-tip", "Walk there yourself: the beacon and the arrow show the way");
    walk.addEventListener("click", () => (place.walk ? place.walk() : onWalkTo?.(place.id)));
    const x = el("button", "btn btn-ghost btn-sm meta-go-x", "✕");
    x.type = "button";
    x.setAttribute("aria-label", "Clear the beacon");
    x.setAttribute("data-tip", "Clear the beacon");
    x.addEventListener("click", () => setGo(null));
    card.append(warp, walk, x);
    card.classList.add("on");
    if (dist != null) updateGo(dist);
    return warp;
  }
  function updateGo(dist) {
    const d = card.querySelector(".meta-go-d");
    if (d) d.textContent = dist < 4 ? "You're here" : `${Math.round(dist)} m away`;
  }

  // --- hints, photo mode, the warp flash -----------------------------------------------------------
  const hint = el("div", "meta-hint", coarse ? "Left thumb: move · ⤒ jump, double-tap: fly 🚀 · ⚡ nitro · drag: look" : "<kbd>WASD</kbd> move · <kbd>Shift</kbd> run<span class=\"more\"> (flying: blast off) · <kbd>W</kbd><kbd>W</kbd> nitro ⚡ · <kbd>A</kbd><kbd>A</kbd> <kbd>D</kbd><kbd>D</kbd> dodge</span> · <kbd>Space</kbd> jump<span class=\"more\"> ×2</span> · double-tap <kbd>Space</kbd> fly 🚀<span class=\"more\"> · <kbd>S</kbd>+<kbd>Space</kbd> pound</span> · <kbd>E</kbd> go in<span class=\"more\"> · <kbd>L</kbd> aura</span> · <kbd>M</kbd> places · <kbd>Tab</kbd> menu · drag to look");
  layer.append(hint);
  // the chat dock (social/) lifts above the hint by its real height, which wraps differently at each width
  new ResizeObserver(() => layer.style.setProperty("--meta-hint-h", `${hint.offsetHeight + 10}px`)).observe(hint);
  const photoBar = el("div", "meta-photo");
  photoBar.innerHTML = `<span>📸 Photo mode: drag to frame, wheel to zoom</span>`;
  const save = el("button", "btn btn-primary btn-sm", "📸 Take picture");
  save.type = "button";
  save.setAttribute("data-tip", "Takes this view as a picture, then you choose: download it, or post it to your SendRH.com profile");
  const record = el("button", "btn btn-ghost btn-sm", "🎥 Record clip (R)");
  record.type = "button";
  record.setAttribute("data-tip", "Records the world as you play, up to 30 seconds (R again or Stop ends it), then you choose: download it, or post it to SendRH.com");
  const leave = el("button", "btn btn-ghost btn-sm", "Done (P)");
  leave.type = "button";
  leave.setAttribute("data-tip", "Leave photo mode");
  photoBar.append(save, record, leave);
  layer.append(photoBar);
  const flashEl = el("div", "meta-flash");
  layer.append(flashEl);
  // the frame a cue keeps to (the race ring's marker or edge arrow, the nearest drop's): the HUD's free middle, drawn by
  // meta.css from the region tokens (.meta-cue-frame) and published here as layer.cueFrame { l, t, r, b } in the
  // layer's pixels, re-read whenever it changes size (a resize, the Go bar) rather than every frame
  const cueFrame = el("div", "meta-cue-frame");
  cueFrame.setAttribute("aria-hidden", "true");
  layer.prepend(cueFrame);
  const readFrame = () => {
    const l = cueFrame.offsetLeft, t = cueFrame.offsetTop;
    layer.cueFrame = { l, t, r: l + Math.max(0, cueFrame.offsetWidth), b: t + Math.max(0, cueFrame.offsetHeight) };
  };
  new ResizeObserver(readFrame).observe(cueFrame);
  new ResizeObserver(readFrame).observe(layer);

  // --- nitro: its gauge, and the speed lines of a boost (under the labels and everything else) ---------------------
  const speed = el("div", "meta-speed");
  speed.setAttribute("aria-hidden", "true");
  layer.prepend(speed);
  const gauge = el("div", "meta-nitro-gauge", `<i aria-hidden="true">⚡</i><b>Nitro</b><span class="meta-nitro-bar"><span></span></span><small></small>`);
  gauge.setAttribute("role", "status");
  gauge.setAttribute("data-tip", coarse ? "Nitro: flying, top speed till you stop; on foot, 3 seconds, then 5 to recharge (⚡, or flick the stick forward twice)" : "Nitro: flying, top speed till you stop; on foot, 3 seconds, then 5 to recharge (double-tap W)");
  layer.append(gauge);
  const gaugeBar = gauge.querySelector(".meta-nitro-bar > span"), gaugeTxt = gauge.querySelector("small");
  let gaugeState = null, gaugeTxtNow = null, gaugeK = -1;
  /** state: "ready" | "active" | "cool"; k: what's left (active) or how charged (cool), 0..1; secs: the time to show. */
  function setNitro(state, k, secs) {
    if (state !== gaugeState) {
      gaugeState = state;
      gauge.dataset.state = state;
    }
    const txt = state === "ready" ? "Ready" : state === "active" ? (Number.isFinite(secs) ? `${secs.toFixed(1)} s` : "∞") : `${Math.ceil(secs)} s`;
    if (txt !== gaugeTxtNow) {
      gaugeTxtNow = txt;
      gaugeTxt.textContent = txt;
      gauge.setAttribute("aria-label", state === "ready" ? "Nitro ready" : state === "active" ? (Number.isFinite(secs) ? `Nitro on, ${txt} left` : "Nitro on till you stop") : `Nitro recharging, ready in ${txt}`);
    }
    const kk = Math.round(k * 100);
    if (kk !== gaugeK) {
      gaugeK = kk;
      gaugeBar.style.transform = `scaleX(${kk / 100})`;
    }
  }
  /** A press before nitro is ready: the gauge gives a little shake. */
  function nitroNo() {
    gauge.classList.remove("no");
    void gauge.offsetWidth;
    gauge.classList.add("no");
  }
  let speedNow = -1;
  /** How strong the speed lines are, 0..1 (nitro, or a blast-off dying away); hot: nitro's white-blue. */
  function setSpeed(k, hot) {
    const v = Math.round(k * 50) / 50;
    if (v === speedNow && speed.classList.contains("hot") === hot) return;
    speedNow = v;
    speed.style.opacity = String(v);
    speed.classList.toggle("on", v > 0);
    speed.classList.toggle("hot", hot);
  }

  return {
    drawMap,
    /** Marks on the minimap: add({ x, z, color, shape }) → the mark (set x, z, hidden on it; remove() it). */
    marks: {
      add(m) {
        const o = { hidden: false, ...m, remove: () => marks.delete(o) };
        marks.add(o);
        return o;
      },
    },
    showBanner,
    setPrompt,
    setHold,
    setGo,
    updateGo,
    get goPlace() {
      return goPlace;
    },
    setNitro,
    nitroNo,
    setSpeed,
    /** The keys' box; `all`: every key, on a small window too (there it takes the chat's place meanwhile). */
    hint(on, all = false) {
      hint.classList.toggle("on", on), hint.classList.toggle("all", on && all);
    },
    photo(on, { onSave, onRecord, onLeave } = {}) {
      photoBar.classList.toggle("on", on);
      layer.classList.toggle("is-photo", on);
      save.onclick = onSave ?? null;
      record.onclick = onRecord ?? null;
      record.hidden = !onRecord;
      leave.onclick = onLeave ?? null;
    },
    flash(color = "#c6f000") {
      flashEl.style.background = `radial-gradient(circle at 50% 55%, ${color}cc, ${color}33 45%, transparent 75%)`;
      flashEl.classList.remove("on");
      void flashEl.offsetWidth;
      flashEl.classList.add("on");
    },
    setRegionName(r) {
      regionName = layout.regions[r]?.name ?? "";
      nameChip();
    },
    /** The chip names where you are, `short` when the whole name won't fit (ski/index.js: the mountain you're on); null gives it back to the region. */
    setPlaceName(name, short = null) {
      if ((placeName?.name ?? null) === (name ?? null)) return;
      placeName = name ? { name, short } : null;
      nameChip();
    },
    /** Others on the minimap: fn() → [{ x, z, npc }], asked each time it's drawn (world.js). */
    setPeople(fn) {
      people = fn;
      zoomDirty = true;
    },
    /** Layers on the minimap: add({ ground(g, v), labels(g, v) }) → remove (ski/minimap.js). */
    layers: {
      add(L) {
        layers.add(L);
        zoomDirty = true;
        return () => layers.delete(L);
      },
    },
  };
}
