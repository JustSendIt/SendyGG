// Sendy Universe's weather (UNIVERSE.md §4 "Weather"): the real weather where you're playing from, drawn with the
// world's own clouds and sky on your screen only. skyworld.js installs it with the clouds and calls update() every frame.
//
// - Where the weather comes from: the game server (game/meta/weather.mjs) looks it up for a coarse ~22 km cell, never
//   the browser. With "Weather from where I play" off (Settings), or when the lookup fails, the game's own cycle plays
//   (kinds.js cycleAt). "Use this device's location" (off unless the player switches it on) asks the browser once; the
//   spot is rounded to its cell here, before it leaves the page, sent in the body (never a URL) and never kept.
// - What it does: the sky's cloud sheet and the clouds' grey (daynight.js wx, clouds.js tone), rain and snow round you and
//   lightning out of the clouds (look.js), the fog, the wind in the grass, flowers and trees (flora.js windK), the sea's
//   ripples (ocean.js setChop), rain and wind sounds and thunder; and each weather's quirk on a cloud bounce (quirks.js).
// - Looks ease from one weather to the next over about half a minute.
//
//   meta.weather.force("storm")   any of kinds.js TYPES, or "rainbow" (clear after rain); force(null) for the real one
//   meta.weather.now               { type, k, after, src, windTo, … };  meta.weather.stats()
import { P } from "../../state.js";
import { SFX, audioCore } from "../../sfx.js";
import { Chip } from "../sounds.js";
import { COMPASS } from "../sun.js";
import { prevailing } from "../wind.js";
import { LOOK, TYPES, cellOf, cycleAt } from "./kinds.js";
import { createWeatherLook } from "./look.js";
import { createQuirks } from "./quirks.js";

const ASK_MS = 15 * 60_000; // ask the server again this often (it keeps a cell's weather for 12 min)
const RETRY_MS = 5 * 60_000; // after a failure
const EASE = 9; // s: the time constant of easing from one weather's look to the next (about 30 s to settle)

// thunder: a crack when it's near, then a low rumble that rolls and dies away
Chip.define("thunder", (c, o, { k = 0.6 } = {}) => {
  const t = c.currentTime + 0.01, d = 3 + k * 2.5;
  const len = Math.ceil(c.sampleRate * d);
  const b = c.createBuffer(1, len, c.sampleRate);
  const ch = b.getChannelData(0);
  let br = 0;
  for (let i = 0; i < len; i++) ch[i] = br = br * 0.985 + (Math.random() * 2 - 1) * 0.6;
  const s = c.createBufferSource();
  s.buffer = b;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(260 + 640 * k, t);
  lp.frequency.exponentialRampToValueAtTime(90, t + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.11 * k, t + 0.03 + (1 - k) * 0.35);
  g.gain.setTargetAtTime(0.05 * k, t + 0.35, 0.25);
  g.gain.setTargetAtTime(0.08 * k, t + 1, 0.2);
  g.gain.setTargetAtTime(0.0001, t + 1.5, d * 0.22);
  s.connect(lp).connect(g).connect(o);
  s.start(t);
  s.stop(t + d + 0.05);
});

/**
 * @param o.meta    the world's API
 * @param o.sky     skyworld.js loadSky() ({ doc, center })
 * @param o.dn      daynight.js (its wx and state)
 * @param o.clouds  clouds.js (its tone, mist, dent), or null (no clouds: the weather still falls, no quirks)
 */
export function installWeather({ meta, sky, dn, clouds }) {
  const look = createWeatherLook({ meta });
  const S = { real: null, src: "game", forced: null, nextAsk: 0, asking: false, device: null, deviceAt: 0, bolt: 3 + Math.random() * 5, flash: 0, flicker: 0, chop: 1 };
  const cur = { cover: 0, dark: 0, rain: 0, snow: 0, fog: 1, wind: 1, chop: 1, warm: 0, rainbow: 0 };
  const localOn = () => P.settings?.weatherLocal !== false;
  const deviceOn = () => P.settings?.weatherDevice === true;
  const motionOff = () => document.documentElement.classList.contains("motion-off");

  // --- where: the device's spot only when asked for, rounded to its cell right here ------------------------------------
  function deviceCell() {
    if (S.device && Date.now() - S.deviceAt < 30 * 60_000) return Promise.resolve(S.device);
    if (!navigator.geolocation) return Promise.resolve(null);
    return new Promise((res) =>
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const c = cellOf(p.coords.latitude, p.coords.longitude);
          S.device = c ? { lat: c.lat, lon: c.lon } : null; // (the exact spot goes no further than this line)
          S.deviceAt = Date.now();
          res(S.device);
        },
        () => res(null),
        { enableHighAccuracy: false, maximumAge: 30 * 60_000, timeout: 10_000 },
      ),
    );
  }
  async function ask() {
    if (S.asking || !localOn()) return;
    S.asking = true;
    S.nextAsk = Date.now() + RETRY_MS;
    try {
      const body = { zone: dn.state.place?.zone ?? "" };
      if (deviceOn()) {
        const c = await deviceCell();
        if (c) body.near = c;
      }
      const r = await fetch("/api/rh/meta/weather", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = r.ok ? await r.json() : null;
      if (j?.ok && TYPES.includes(j.w?.type)) {
        S.real = j.w;
        S.src = j.w.src;
        S.nextAsk = Date.now() + ASK_MS;
      } else {
        S.real = null;
        S.src = "game";
        if (j?.why === "off" || j?.why === "no place") S.nextAsk = Date.now() + ASK_MS * 2;
      }
    } catch {
      S.real = null;
      S.src = "game";
    }
    S.asking = false;
    wAt = -1e9;
  }
  const onSettings = () => {
    if (!deviceOn()) S.device = null;
    if (!localOn()) S.real = null;
    S.nextAsk = 0;
    wAt = -1e9;
  };
  addEventListener("meta:weather", onSettings);

  // --- what: the weather now (forced, real, or the game's own) -----------------------------------------------------------
  let W = null, wAt = -1e9;
  function want() {
    const real = localOn() ? S.real : null;
    const base = S.forced ?? real ?? cycleAt(Date.now());
    const L = LOOK[base.type];
    const speed = real?.wind ?? (base.type === "windy" ? 13 : base.type === "storm" ? 11 : L.wind * 4);
    let to;
    if (real?.windFrom != null) {
      const a = ((real.windFrom + 180) * Math.PI) / 180, N = COMPASS.N, E = COMPASS.E; // (blowing toward: from + 180°, clockwise from north)
      to = [N[0] * Math.cos(a) + E[0] * Math.sin(a), N[1] * Math.cos(a) + E[1] * Math.sin(a)];
    } else {
      const h = prevailing(Date.now() / 1000);
      to = [Math.cos(h), Math.sin(h)];
    }
    return { type: base.type, k: base.k ?? 1, after: base.after ?? null, src: S.forced ? "forced" : real ? S.src : "game", temp: real?.temp ?? null, wind: speed, windTo: to };
  }

  // --- lightning ---------------------------------------------------------------------------------------------------------
  function strike(at = null) {
    const p = meta.player.pos;
    const list = at ? [] : clouds?.sky?.list ?? [];
    let c = null;
    for (let i = 0; i < 12 && list.length; i++) {
      const q = list[Math.floor(Math.random() * list.length)];
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (q.k > 0.3 && d > 90 && d < 900) {
        c = q;
        break;
      }
    }
    // (no cloud handy: a bolt from the sheet overhead, off to one side)
    const a = Math.random() * Math.PI * 2, far = 200 + Math.random() * 500;
    const fx = at ? at.x : c ? c.x + (Math.random() - 0.5) * c.rx : p.x + Math.cos(a) * far, fz = at ? at.z : c ? c.z + (Math.random() - 0.5) * c.rz : p.z + Math.sin(a) * far;
    const fy = c ? c.y + 2 : 230;
    const gx = fx + (Math.random() - 0.5) * 40, gz = fz + (Math.random() - 0.5) * 40;
    const gy = Math.max(0, meta.mountainAt?.(gx, gz) ?? 0);
    look.strike([fx, fy, fz], [gx, gy, gz]);
    const d = Math.hypot(fx - p.x, fz - p.z);
    flash(Math.max(0.35, 1 - d / 1200));
    const k = Math.max(0.25, Math.min(1, 1 - d / 1400));
    setTimeout(() => Chip.play("thunder", { k }), Math.min(5000, (d / 343) * 1000));
  }
  function flash(k) {
    S.flash = Math.max(S.flash, k);
    S.flicker = 0.12;
  }

  // --- sound: rain and wind all round you (the effects volume; silent with sound off, hidden, or motion off) -------------
  const bed = { nodes: null, at: 0 };
  function sounds(dt) {
    const want = SFX.on && !document.hidden && !motionOff() && (cur.rain > 0.03 || cur.wind > 1.35 || cur.snow > 0.3);
    if (!want) {
      if (bed.nodes) {
        const n = bed.nodes;
        bed.nodes = null;
        const t = n.ctx.currentTime;
        n.rain.gain.setTargetAtTime(0, t, 0.3);
        n.wind.gain.setTargetAtTime(0, t, 0.3);
        setTimeout(() => {
          for (const s of [n.src, n.lfo])
            try {
              s.stop();
            } catch {}
        }, 1500);
      }
      return;
    }
    const core = audioCore();
    if (!core || core.ctx.state !== "running") return;
    if (!bed.nodes) {
      const ctx = core.ctx;
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), rain = ctx.createGain();
      hp.type = "highpass";
      hp.frequency.value = 900;
      lp.type = "lowpass";
      lp.frequency.value = 5200;
      rain.gain.value = 0;
      const wl = ctx.createBiquadFilter(), wind = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      wl.type = "lowpass";
      wl.frequency.value = 380;
      wl.Q.value = 3;
      lfo.frequency.value = 0.13;
      lg.gain.value = 160;
      lfo.connect(lg).connect(wl.frequency);
      wind.gain.value = 0;
      src.connect(hp).connect(lp).connect(rain).connect(core.sfx);
      src.connect(wl).connect(wind).connect(core.sfx);
      src.start();
      lfo.start();
      bed.nodes = { ctx, src, lfo, rain, wind };
    }
    if ((bed.at -= dt) > 0) return;
    bed.at = 0.25;
    const n = bed.nodes, t = n.ctx.currentTime;
    const up = Math.max(0, Math.min(1, (meta.camera.position.y - 160) / 140)); // (over the clouds it's quiet)
    n.rain.gain.setTargetAtTime((0.045 * cur.rain + 0.008 * cur.snow) * (1 - up), t, 0.6);
    n.wind.gain.setTargetAtTime(0.04 * Math.max(0, Math.min(1.5, cur.wind - 1)) * (0.6 + 0.4 * up), t, 0.8);
  }

  // --- every frame ---------------------------------------------------------------------------------------------------------
  const quirks = clouds ? createQuirks({ meta, sky, look, weather: () => W, flash }) : null;
  const drift = [0, 0];
  const ease = (a, b, k) => a + (b - a) * k;
  function update(dt, t, reduced) {
    if (Date.now() > S.nextAsk && !S.asking && localOn() && !S.forced) ask();
    if (t - wAt > 1) {
      wAt = t;
      W = want();
    }
    const L = LOOK[W.type];
    const k = 1 - Math.exp(-dt / (S.forced ? 0.6 : EASE));
    cur.cover = ease(cur.cover, L.cover, k);
    cur.dark = ease(cur.dark, L.dark * (0.7 + 0.3 * W.k), k);
    cur.rain = ease(cur.rain, L.rain * W.k, k);
    cur.snow = ease(cur.snow, L.snow * W.k, k);
    cur.fog = ease(cur.fog, L.fog, k);
    cur.wind = ease(cur.wind, L.wind, k);
    cur.chop = ease(cur.chop, L.chop, k);
    cur.warm = ease(cur.warm, L.warm, k);
    cur.rainbow = ease(cur.rainbow, W.after === "rain" ? 1 : 0, k * 0.5);
    // lightning: now and then while the storm is dark enough
    if (L.bolts > 0 && cur.dark > 0.4 && !reduced) {
      if ((S.bolt -= dt) <= 0) {
        S.bolt = (60 / L.bolts) * (0.35 + Math.random() * 1.3);
        strike();
      }
    }
    if (S.flash > 0) {
      S.flicker -= dt;
      S.flash = Math.max(0, S.flash - dt * (S.flicker > 0 ? 1 : 6));
      if (S.flicker <= 0 && S.flicker > -dt && Math.random() < 0.5) S.flash = Math.max(S.flash, 0.6); // (a second flicker)
    }
    const fl = reduced ? 0 : S.flash;
    Object.assign(dn.wx, { cover: cur.cover, dark: cur.dark, fog: cur.fog, flash: fl, rainbow: cur.rainbow, warm: cur.warm });
    if (clouds?.tone) Object.assign(clouds.tone, { dark: cur.dark * 0.95, flash: fl * 0.6, grow: 1 + 0.12 * cur.cover });
    if (meta.flora) meta.flora.windK = cur.wind;
    if (meta.ocean?.setChop && Math.abs(cur.chop - S.chop) > 0.02) meta.ocean.setChop((S.chop = cur.chop));
    const ws = Math.min(14, W.wind);
    drift[0] = W.windTo[0] * ws;
    drift[1] = W.windTo[1] * ws;
    look.update(dt, t, { rain: cur.rain, snow: cur.snow, wind: drift, light: 0.18 + 0.82 * dn.state.day, hide: reduced || Boolean(meta.ocean?.under) });
    sounds(dt);
    quirks?.update(dt);
  }

  const api = {
    /** The weather now: { type, k, after, src ("edge" | "device" | "zone" | "game" | "forced"), temp, wind, windTo }. */
    get now() {
      return W ? { ...W, windTo: [...W.windTo] } : null;
    },
    get type() {
      return W?.type ?? null;
    },
    /** Shows a weather here and now (checks, photos): any of TYPES, or "rainbow" (clear after rain); null for the real one. */
    force(type, { k = 1 } = {}) {
      if (type == null) S.forced = null;
      else if (type === "rainbow") S.forced = { type: "clear", k, after: "rain" };
      else if (TYPES.includes(type)) S.forced = { type, k, after: null };
      else return false;
      wAt = -1e9;
      return true;
    },
    /** A lightning bolt now (checks): out of a cloud near you, or over { x, z }. */
    strike,
    /** Asks the server again now. */
    refresh: () => ((S.nextAsk = 0), ask()),
    stats: () => ({ type: W?.type, src: W?.src, look: Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, Math.round(v * 100) / 100])), draw: look.stats(), quirks: quirks?.stats() ?? null }),
    update,
    dispose() {
      removeEventListener("meta:weather", onSettings);
      quirks?.dispose();
      look.dispose();
      if (bed.nodes) for (const s of [bed.nodes.src, bed.nodes.lfo]) try { s.stop(); } catch {}
      Object.assign(dn.wx, { cover: 0, dark: 0, fog: 1, flash: 0, rainbow: 0, warm: 0 });
      if (meta.flora) meta.flora.windK = 1;
      meta.ocean?.setChop?.(1);
    },
  };
  return api;
}
