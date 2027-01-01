// How VR went, told to the site's own log (gate/vr-report.mjs): which headset, how soon it had its first picture, how
// many a second, and what went wrong. A headset can't be watched from outside, so without this a dark one looks the same
// as a good one. Never who, never what you did: six short notes a visit at most: as it starts, a
// little in, when something breaks, at the end.
export const REPORT = "/api/vr-report";

/** The headset and its browser as they name themselves, and no more of the browser's own long name than that. */
export function device(ua = globalThis.navigator?.userAgent ?? "") {
  const what = /\b(Quest[^;)]*|Pico[^;)]*|Vision[^;)]*)/i.exec(ua)?.[1] ?? /\b(Windows|Macintosh|Android|Linux)/.exec(ua)?.[1] ?? "?";
  const how = /(OculusBrowser|PicoBrowser|Wolvic|Edg|Firefox|Chrome|Version)\/([\d.]+)/.exec(ua);
  return `${what.trim()}${how ? `, ${how[1]} ${how[2]}` : ""}`;
}

/** The chip that draws, as it names itself. */
export function chipOf(gl) {
  const info = gl.getExtension?.("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? "").slice(0, 80);
}

/** The page as the headset's own browser has it: how big, and whether it calls itself a touch screen (untouched.js). */
const pageOf = () => (globalThis.innerWidth ? `${innerWidth}×${innerHeight}${globalThis.matchMedia?.("(pointer: coarse)").matches ? " touch" : ""}` : "");

export function createReport({ send = post, now = () => performance.now() } = {}) {
  const t0 = now(), at = {}, bad = new Map(), view = pageOf();
  let frames = 0, sum = 0, worst = 0, room = 0, rooms = 0, roomSum = 0, chip = "", size = "", state = "", over = false, sent = 0, came = 0, drew = 0, slept = 0;
  const cost = { n: 0, work: 0, plays: 0, paints: 0, draws: 0, tris: 0, less: 0, tier: 0, sharp: 0, hz: 0, gpu: 0, away: 0, inTime: 0, behind: 0, way: "" }, trail = [];
  const say = (part) => {
    if (sent >= 6) return;
    sent++;
    const each = (v) => (cost.n ? Math.round(v / cost.n) : 0);
    send({ part, page: globalThis.location?.pathname.split("/")[1] || "home", device: device(), chip, size, view, state, at, s: Math.round((now() - t0) / 1000), slept, frames, fps: sum ? Math.round(frames / sum) : 0, worst: Math.round(worst * 1000), room: Math.round(room * 1000), came, drew, work: each(cost.work), plays: each(cost.plays), paints: each(cost.paints), draws: each(cost.draws), tris: each(cost.tris / 1000), less: cost.less, tier: cost.tier, sharp: Math.round(cost.sharp * 100), hz: Math.round(cost.hz), gpu: Math.round(cost.gpu), away: each(cost.away), inTime: each(100 * cost.inTime), behind: Math.round(100 * cost.behind), way: cost.way, roomFps: roomSum ? Math.round(rooms / roomSum) : 0, trail: trail.join(" > "), bad: [...bad].slice(0, 6).map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)) });
  };
  let soon = 0;
  return {
    /** s the headset slept with VR on, at the longest (by the clock on the wall: the page's own stands still then). */
    slept(s) {
      slept = s > 10 ? s : 0;
    },
    /** A step reached, the first time: ms since VR was asked for. */
    at(what) {
      if (what in at) return;
      at[what] = Math.round(now() - t0);
      if (what === "surface") say("start");
    },
    /** Something went wrong: said once in the page's own log, counted here. */
    oops(where, e) {
      const k = `${where}: ${String(e?.message ?? e).slice(0, 140)}`, n = bad.get(k) ?? 0;
      bad.set(k, n + 1);
      if (!n) console.error("VR", where, e);
      if (where === "dark") say("dark");
      else if (!soon && !over) soon = setTimeout(() => over || say("trouble"), 1500);
    },
    /** The surface: how big, which chip draws it, and what it says of itself. */
    surface(health, who, layer) {
      (state = health), (chip = who || chip);
      size = `${layer.framebufferWidth}×${layer.framebufferHeight}`;
    },
    /** The headset asked for a picture (what stands still tells itself from what's never asked for). */
    came: () => came++,
    /** One picture drawn, dt s after the last. inRoom: of the waiting room (a place's own pace is what counts; the room's longest standstill, the step out of it too, is told on its own). */
    frame(dt, inRoom) {
      drew++;
      if (!at.early && now() - t0 > 12000) this.at("early"), say("early");
      if (inRoom && dt < 1) rooms++, (roomSum += dt);
      if (inRoom || !frames++) return void (room = Math.max(room, dt));
      (sum += dt), (worst = Math.max(worst, dt));
    },
    /**
     * What a place's picture took: ms of the page's own work, what the chip was given to draw and how long it had it; how sharp
     * it is, what's left out of it and how many the headset shows a second (govern.js). And which of them it was that a slow
     * visit waited for: away: ms from the end of the last picture's work to the start of this one's (the browser's, or idle),
     * late: it came later than the headset wanted it, behind: the share of them the chip still had in hand then (clock.js).
     * way: whether both eyes are drawn in one send, or why not (draw.js). plays, paints: ms of the page's own work that were
     * the game's frame, and drawing it (what's left is VR's: your hands, the page before you).
     */
    cost(ms, E, { sharp = 0, less = 0, hz = 0, gpu = 0, away = 0, late = false, behind = 0, way = "", plays = 0, paints = 0 } = {}) {
      const { calls, triangles } = E.renderer.info.render;
      cost.n++, (cost.work += ms), (cost.plays += plays), (cost.paints += paints), (cost.draws += calls), (cost.tris += triangles), Object.assign(cost, { sharp, less, hz, gpu, behind, way, tier: E.tier ?? 0 });
      if (away < 1000) cost.away += away;
      if (!late) cost.inTime++;
    },
    /** It's drawn another way from here on: what made it so (the last few are told: "90/2 19.4 11" is 90 % sharp, 2 left out, after 19.4 ms a picture, 11 of them the page's). */
    step(sharp, less, avg, own) {
      trail.push(`${Math.round(sharp * 100)}/${less} ${avg.toFixed(1)} ${own.toFixed(0)}`), trail.length > 9 && trail.shift();
    },
    end() {
      if (over) return;
      over = true;
      say("end");
    },
  };
}

function post(o) {
  try {
    fetch(REPORT, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o), keepalive: true, credentials: "omit" }).catch(() => {});
  } catch {}
}
