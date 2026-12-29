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

export function createReport({ send = post, now = () => performance.now() } = {}) {
  const t0 = now(), at = {}, bad = new Map();
  let frames = 0, sum = 0, worst = 0, room = 0, chip = "", size = "", state = "", over = false, sent = 0, came = 0, drew = 0, slept = 0;
  const cost = { n: 0, work: 0, draws: 0, tris: 0, less: 0, tier: 0, sharp: 0, hz: 0, gpu: 0 };
  const say = (part) => {
    if (sent >= 6) return;
    sent++;
    const each = (v) => (cost.n ? Math.round(v / cost.n) : 0);
    send({ part, page: globalThis.location?.pathname.split("/")[1] || "home", device: device(), chip, size, state, at, s: Math.round((now() - t0) / 1000), slept, frames, fps: sum ? Math.round(frames / sum) : 0, worst: Math.round(worst * 1000), room: Math.round(room * 1000), came, drew, work: each(cost.work), draws: each(cost.draws), tris: each(cost.tris / 1000), less: cost.less, tier: cost.tier, sharp: Math.round(cost.sharp * 100), hz: Math.round(cost.hz), gpu: Math.round(cost.gpu), bad: [...bad].slice(0, 6).map(([k, n]) => (n > 1 ? `${k} ×${n}` : k)) });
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
      if (inRoom || !frames++) return void (room = Math.max(room, dt));
      (sum += dt), (worst = Math.max(worst, dt));
    },
    /** What a place's picture took: ms of the page's own work, what the chip was given to draw and how long it had it (so a slow visit says which of the two it was); how sharp it is, what's left out of it and how many the headset shows a second (govern.js). */
    cost(ms, E, { sharp = 0, less = 0, hz = 0, gpu = 0 } = {}) {
      const { calls, triangles } = E.renderer.info.render;
      cost.n++, (cost.work += ms), (cost.draws += calls), (cost.tris += triangles), Object.assign(cost, { sharp, less, hz, gpu, tier: E.tier ?? 0 });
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
