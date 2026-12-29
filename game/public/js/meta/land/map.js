// A land on the Universe's maps (land mode): the minimap's ground (hud3d.js layers: the land's picture, then its roads,
// paths, walls, gates and the Flame drawn crisp over it at whatever zoom), the portal home as a mark, and the full map
// for the Menu's map (M, or a click on the minimap, opens the Menu on it: menu.js setLand). The full map zooms: the
// wheel, a pinch, its + and − buttons, a drag to look about; zoomed in, the window in view is baked finer (map-bake.js).
//
// In the Sendlands (an art with liveSource: realm/citadel/art.js) both maps show what's going on (map-live.js): the
// beacons in their holders' colours, your lit waystones and the dark ones, your graves, your quests' next places (the
// tracked one a mark on the minimap that holds to its rim), the camps, lairs, posts, merchants, villages, ruins and
// towers, the other heroes, and you. A tap on the full map says what's there; on a waystone you've lit, while you stand
// at another, it travels (the server's `travel`, as E at the stone does); anything else can be marked on the minimap.
// The Kingdom Realm's areas (realm/areas/art.js: minimap(px), fullMap.draw(cv)) get the picture and the zoom.
import { Menu } from "../menu.js";
import { crisp, ratio } from "../../crisp.js";

/** The part of a picture of the land [0, W] × [0, H] that's in view on a canvas S pixels a side (not the whole of it scaled). */
function drawPart(g, img, W, H, toX, toY, ppm, S) {
  const ox = -toX(0) / ppm, oz = -toY(0) / ppm; // (the world at the canvas's corner: no closures, it runs ten times a second)
  const x0 = Math.max(0, ox), x1 = Math.min(W, ox + S / ppm), z0 = Math.max(0, oz), z1 = Math.min(H, oz + S / ppm);
  if (x1 <= x0 || z1 <= z0) return;
  g.drawImage(img, (x0 / W) * img.width, (z0 / H) * img.height, ((x1 - x0) / W) * img.width, ((z1 - z0) / H) * img.height, toX(x0), toY(z0), (x1 - x0) * ppm, (z1 - z0) * ppm);
}
/** The other heroes here now (presence.js's players: social/players.js), for the full map. */
function others() {
  const out = [];
  for (const p of window.metaSocial?.players?.list ?? []) {
    const o = p.e?.root?.position;
    if (o && !p.e?.hid) out.push({ x: o.x, z: o.z, name: p.name ?? "" });
  }
  return out;
}
const youYaw = () => window.meta?.player?.yaw ?? null;
const BTN = "min-height:44px;padding:0 14px;border-radius:999px;border:2px solid #c8ff2e;background:#241040;color:#fff;font:400 max(15px,0.95rem) 'Luckiest Guy',system-ui,sans-serif;letter-spacing:0.03em;cursor:pointer";

export function installLandMap({ hud, art, size: [W, H], portals = [] }) {
  const sendlands = typeof art.liveSource === "function";
  let realmBase = null;
  const picture = () => (art.mapCanvas ? art.mapCanvas() : (realmBase ??= art.minimap?.(3) ?? null)); // (the realm's is W × 3 wide)
  picture(); // (now, behind the loading: the first one is painted on the page, the real one comes from map-bake.js's worker)
  // the live state's drawing (map-live.js) and the finer windows (map-bake.js): art.js has both loaded already
  let L = null, B = null;
  if (sendlands) {
    import("./map-live.js").then((m) => (L = m)).catch(() => {});
    import("./map-bake.js").then((m) => (B = m)).catch(() => {});
  }
  // the live state, read at most once a second (the minimap draws ten times a second; only this allocates)
  let live = null, liveAt = -Infinity;
  const questMark = hud.marks.add({ x: 0, z: 0, color: "#ffd23a", shape: "ring", hidden: true });
  const wayMark = hud.marks.add({ x: 0, z: 0, color: "#7ae0ff", shape: "ring", hidden: true });
  function freshLive(now = performance.now()) {
    if (!sendlands || now - liveAt < 1000) return live;
    liveAt = now;
    try { live = art.liveSource()?.live?.() ?? null; } catch { live = null; }
    if (live?.you && live.you.yaw == null) live.you.yaw = youYaw();
    const q = live?.quests?.find((x) => x.tracked) ?? null;
    questMark.hidden = !q;
    if (q) (questMark.x = q.x), (questMark.z = q.z);
    if (!wayMark.hidden && live?.you && Math.hypot(wayMark.x - live.you.x, wayMark.z - live.you.z) < 20) wayMark.hidden = true; // (you're there)
    return live;
  }
  const off = hud.layers.add({
    ground(g, v) {
      const img = picture();
      g.save();
      g.imageSmoothingEnabled = true;
      if (img) drawPart(g, img, W, H, v.x, v.y, v.ppm, v.S);
      art.mapLines?.(g, v.x, v.y, v.ppm, v.S);
      if (L) L.drawMini(g, v, freshLive());
      g.restore();
    },
  });
  const marks = portals.map((p) => hud.marks.add({ x: p.x, z: p.z, color: "#b45aff", shape: "dot" }));
  /** A ring on the minimap at (x, z) (it holds to the rim while it's out of view), until you get there. */
  function markOnMinimap(x, z) {
    wayMark.x = x;
    wayMark.z = z;
    wayMark.hidden = false;
  }

  return {
    /** The whole land, drawn now, for the Menu (a fresh one each time it opens), zoomable, live while it's open. */
    full() {
      const wrap = document.createElement("div");
      wrap.className = "cit-fullmap-wrap";
      wrap.style.cssText = "position:relative;width:100%;max-width:640px;margin:0 auto;touch-action:none";
      const cv = document.createElement("canvas");
      cv.width = cv.height = 1024; // (then the size it's shown at, in the screen's own dots: crisp.js)
      cv.className = "cit-fullmap";
      cv.style.cssText = "width:100%;display:block;cursor:grab";
      cv.setAttribute("role", "img");
      cv.setAttribute("aria-label", sendlands ? "Map of the Sendlands: every region, its sites, the beacons and their holders, your waystones and quests, the other heroes and you. Scroll or pinch to zoom, drag to look about, tap a place to see what's there; tap a waystone you've lit to travel there" : "Map of the land: scroll or pinch to zoom, drag to look about");
      const view = { cx: W / 2, cz: H / 2, span: W };
      const hits = [];
      let tip = null;
      const draw = () => {
        hits.length = 0;
        if (sendlands) art.fullMap.draw(cv, view, { live: freshLive(), hits, others: others(), t: performance.now() / 1000 });
        else art.fullMap.draw(cv, view);
      };
      // zoomed in, the window in view is baked finer (a moment after you stop moving it)
      let detailT = 0;
      const wantDetail = () => {
        if (!B || view.span > 1500) return; // (wider than this the whole land's picture is as fine)
        clearTimeout(detailT);
        detailT = setTimeout(async () => {
          const d = art.fullMap.detail, span = view.span * 1.6;
          if (d && d.span <= span * 1.3 && d.span >= view.span * 1.05 && Math.abs(d.x0 + d.span / 2 - view.cx) < (d.span - view.span) / 2 && Math.abs(d.z0 + d.span / 2 - view.cz) < (d.span - view.span) / 2) return; // (what's there still covers the view, about as finely)
          const r = await B.requestViewMap({ x0: view.cx - span / 2, z0: view.cz - span / 2, span, size: 768 });
          if (r && cv.isConnected) {
            art.fullMap.detail?.img?.close?.();
            art.fullMap.detail = r;
            draw();
          }
        }, 350);
      };
      const clampView = () => {
        view.span = Math.max(400, Math.min(W, view.span));
        const h = view.span / 2;
        view.cx = Math.max(h, Math.min(W - h, view.cx));
        view.cz = Math.max(h, Math.min(H - h, view.cz));
      };
      /** Zooms by k about the canvas point (px, py) in css pixels (null: the middle). */
      const zoom = (k, px = null, py = null) => {
        const r = cv.getBoundingClientRect(), fx = px == null ? 0.5 : px / r.width, fy = py == null ? 0.5 : py / r.height;
        const wx = view.cx + (fx - 0.5) * view.span, wz = view.cz + (fy - 0.5) * view.span;
        view.span /= k;
        view.cx = wx - (fx - 0.5) * view.span;
        view.cz = wz - (fy - 0.5) * view.span;
        clampView();
        closeTip();
        draw();
        wantDetail();
      };
      cv.addEventListener("wheel", (e) => {
        e.preventDefault();
        const r = cv.getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      const ptrs = new Map();
      let pinch = 0, down = null; // down: { x, y, t, id }: a tap until it moves
      cv.addEventListener("pointerdown", (e) => {
        cv.setPointerCapture(e.pointerId);
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        down = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
        cv.style.cursor = "grabbing";
      });
      cv.addEventListener("pointermove", (e) => {
        const was = ptrs.get(e.pointerId);
        if (!was) return;
        const r = cv.getBoundingClientRect();
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) (down = null), closeTip(); // (a drag after all)
        if (ptrs.size === 1 && !down) {
          view.cx -= ((e.clientX - was[0]) / r.width) * view.span;
          view.cz -= ((e.clientY - was[1]) / r.height) * view.span;
          clampView();
          draw();
          wantDetail();
        }
        ptrs.set(e.pointerId, [e.clientX, e.clientY]);
        if (ptrs.size === 2) {
          const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
          pinch = d;
        }
      });
      const up = (e) => {
        const tap = down && down.id === e.pointerId && e.type === "pointerup" && performance.now() - down.t < 700;
        ptrs.delete(e.pointerId);
        pinch = 0;
        down = null;
        cv.style.cursor = "grab";
        if (tap && sendlands) tapAt(e.clientX, e.clientY);
      };
      cv.addEventListener("pointerup", up);
      cv.addEventListener("pointercancel", up);

      /* ---------- a tap: what's there; travel from the waystone you stand at; a mark on the minimap ---------- */
      function closeTip() {
        tip?.remove();
        tip = null;
      }
      function tapAt(clientX, clientY) {
        const r = cv.getBoundingClientRect(), k = cv.width / r.width, x = (clientX - r.left) * k, y = (clientY - r.top) * k;
        let best = null, bd = Infinity;
        for (const h of hits) {
          const d = Math.hypot(h.x - x, h.y - y) - (h.kind === "waystones" ? 6 * k : 0); // (a waystone wins a close call)
          if (d <= h.r && d < bd) (bd = d), (best = h);
        }
        closeTip();
        if (best) showTip(best, (best.x / cv.width) * 100, (best.y / cv.height) * 100);
      }
      function showTip(h, px, py) {
        const src = art.liveSource?.(), lv = freshLive(), you = lv?.you;
        tip = document.createElement("div");
        tip.setAttribute("role", "dialog");
        tip.setAttribute("aria-label", h.title);
        tip.style.cssText = `position:absolute;left:${Math.min(72, Math.max(28, px))}%;top:${py}%;transform:translate(-50%, ${py > 55 ? "calc(-100% - 18px)" : "18px"});z-index:3;width:max-content;max-width:min(300px, 88%);padding:10px 12px;border-radius:14px;border:2px solid #c8ff2e;background:rgba(20,8,40,0.96);color:#fff4dc;box-shadow:0 6px 24px rgba(0,0,0,0.5);font:500 max(14px,0.9rem)/1.35 system-ui,sans-serif;text-align:left`;
        const title = document.createElement("b");
        title.textContent = h.title;
        title.style.cssText = "display:block;font:400 max(16px,1.05rem) 'Luckiest Guy',system-ui,sans-serif;letter-spacing:0.03em;color:#ffffff";
        const sub = document.createElement("div");
        sub.textContent = h.sub ?? "";
        sub.style.cssText = "margin:2px 0 8px;color:#d8ccf0";
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
        const button = (text, fn, primary = false) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = text;
          b.dataset.tip = text === "Travel here" ? "Travel to this spot" : text === "Close" ? "Close this card" : text.startsWith("Mark") ? "Put a marker for it on the minimap" : text;
          b.style.cssText = BTN + (primary ? ";background:#c8ff2e;color:#12031a" : "");
          b.addEventListener("click", (e) => { e.stopPropagation(); fn(b); });
          row.append(b);
          return b;
        };
        if (h.kind === "waystones" && h.go && src?.travel) {
          sub.textContent = `Travel here from the waystone you stand at. Each trip costs ${src.cost?.() ?? "a little of the road"}.`;
          button("Travel here", async (b) => {
            b.disabled = true;
            b.textContent = "Traveling…";
            const r = await src.travel(h.id);
            if (r && r.ok !== false) (closeTip(), Menu.close(true));
            else (b.disabled = false), (b.textContent = "Travel here");
          }, true);
        } else if (h.kind === "waystones" && h.lit && lv && !lv.atWaystone && you && L) {
          // away from a waystone: a trip starts at one you've lit, so the nearest is the place to go
          const near = L.nearestLit(lv, you.x, you.z);
          sub.textContent = near ? `${h.sub}. Trips start at a waystone you've lit: the nearest is ${L.wayWords(you.x, you.z, near.x, near.y)}.` : h.sub;
          if (near) button("Mark the nearest", () => (markOnMinimap(near.x, near.y), closeTip()));
        } else if (h.kind !== "heroes" && h.site) {
          const sx = h.site.x, sz = h.site.y ?? h.site.z;
          if (you && L) sub.textContent = `${h.sub} · ${L.wayWords(you.x, you.z, sx, sz)}`;
          if (!you || Math.hypot(sx - you.x, sz - you.z) > 20) button("Mark on the minimap", () => (markOnMinimap(sx, sz), closeTip()));
        }
        button("Close", closeTip);
        tip.append(title, sub, row);
        wrap.append(tip);
        row.querySelector("button")?.focus({ preventScroll: true });
      }

      /* ---------- the zoom buttons ---------- */
      const bar = document.createElement("div");
      bar.style.cssText = "position:absolute;right:8px;bottom:8px;display:flex;gap:6px";
      for (const [label, k, tip2] of [["+", 1.5, "Zoom in"], ["−", 1 / 1.5, "Zoom out"], ["⌂", 0, "The whole land"]]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.setAttribute("aria-label", tip2);
        b.dataset.tip = tip2;
        b.style.cssText = "width:44px;height:44px;border-radius:50%;border:2px solid #c8ff2e;background:#241040;color:#fff;font:400 18px 'Luckiest Guy',sans-serif;cursor:pointer";
        b.addEventListener("click", () => (k ? zoom(k) : (Object.assign(view, { cx: W / 2, cz: H / 2, span: W }), closeTip(), draw())));
        bar.append(b);
      }
      wrap.append(cv, bar);
      const out = document.createElement("div");
      out.style.cssText = "display:grid;gap:10px;width:100%";
      out.append(wrap);
      if (sendlands) {
        // travel as a list too (the keyboard's way, and the map's own fallback): your lit waystones while you stand at one
        const go = document.createElement("div");
        go.setAttribute("role", "group");
        go.setAttribute("aria-label", "Travel from this waystone");
        go.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;justify-content:center";
        go.hidden = true;
        let goKey = "";
        const fillGo = () => {
          const lv = freshLive(), src = art.liveSource?.();
          const list = lv?.atWaystone && src?.travel && L ? L.litSites(lv).filter((w) => w.id !== lv.atWaystone) : [];
          const key = list.map((w) => w.id).join();
          if (key === goKey) return;
          goKey = key;
          go.replaceChildren();
          go.hidden = !list.length;
          if (!list.length) return;
          const head = document.createElement("span");
          head.textContent = `Travel · ${src.cost?.() ?? ""} a trip:`;
          head.style.cssText = "align-self:center;color:#bff4ff;font:400 max(15px,0.95rem) 'Luckiest Guy',system-ui,sans-serif";
          go.append(head);
          for (const w of list) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = L.siteTitle("waystones", w).replace(/ waystone$/i, "");
            b.dataset.tip = "Travel to this waystone";
            b.style.cssText = BTN;
            b.addEventListener("click", async () => {
              b.disabled = true;
              const r = await src.travel(w.id);
              if (r && r.ok !== false) Menu.close(true);
              else b.disabled = false;
            });
            go.append(b);
          }
        };
        // the key: what every icon means
        const key = document.createElement("details");
        key.style.cssText = "color:#fff4dc;font:500 max(14px,0.9rem)/1.3 system-ui,sans-serif";
        const sum = document.createElement("summary");
        sum.textContent = "Map key";
        sum.style.cssText = "cursor:pointer;min-height:44px;display:flex;align-items:center;font:400 max(16px,1rem) 'Luckiest Guy',system-ui,sans-serif;color:#c8ff2e";
        const grid = document.createElement("div");
        grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px 12px;padding:4px 2px 8px";
        key.append(sum, grid);
        key.addEventListener("toggle", () => {
          if (!key.open || grid.childElementCount || !L) return;
          const dpr = ratio();
          for (const e of L.legendOf()) {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;gap:8px";
            const ic = document.createElement("canvas");
            ic.width = ic.height = Math.round(26 * dpr);
            ic.style.cssText = "width:26px;height:26px;flex:none";
            ic.setAttribute("aria-hidden", "true");
            L.paintIcon(ic.getContext("2d"), e.icon, ic.width / 2, ic.height / 2, ic.width * 0.3, e.color, e.lit);
            const t = document.createElement("span");
            t.textContent = e.label;
            row.append(ic, t);
            grid.append(row);
          }
        });
        out.append(go, key);
        // live while it's open: a redraw a second (the others move, beacons change hands, you walk)
        const tick = setInterval(() => {
          if (!cv.isConnected) return void clearInterval(tick);
          draw();
          fillGo();
        }, 1000);
        requestAnimationFrame(fillGo);
      }
      crisp(cv, draw); // (and again once it has its size, at the screen's dots)
      requestAnimationFrame(() => cv.isConnected && draw()); // (the names keep to the text floor)
      wantDetail();
      return out;
    },
    /** Marks (x, z) on the minimap (a ring that holds to its rim) until you get there. */
    mark: markOnMinimap,
    dispose() {
      off();
      questMark.remove();
      wayMark.remove();
      for (const m of marks) m.remove();
    },
  };
}
