// What a cloud does to you in your weather (UNIVERSE.md §4 "Weather"): a bounce off a cloud is the bounce it always was
// (cloudsky.js bounceSpeed, clouds.js), and then your weather adds its quirk (kinds.js QUIRK): a storm cloud zaps you
// higher, a rain cloud gives a splashy double bounce and a rainbow, a snow cloud a puff of snow and a slow floaty fall,
// fog makes you see-through for a moment, wind blows a sideways gust, a sunny cloud a sunbeam boost and a warm glow trail,
// and so on.
//
// Every quirk is short and safe: a boost never takes you higher than the cloud's own highest bounce (the server lets a
// bounce climb only that high: game/meta/clouds.mjs), nothing pushes you down, and a gust never carries you outward near
// the world's edge. In a match, on a ride, or near the sky race's ring they only look and sound (no push), so they are
// never an edge in a race; the sports, golf and race pages and the lands have no weather at all.
//
//   const Q = createQuirks({ meta, sky, look, weather });  Q.update(dt) every frame, after the player moves;  Q.stats()
import * as THREE from "three";
import { P, save } from "../../state.js";
import { toast } from "../../ui.js";
import { Chip } from "../sounds.js";
import { QUIRK_WORDS, boosted, gustWay, quirkOf, secondKick } from "./kinds.js";

const G = 26; // player.js TUNE.gravity
const RING_NEAR = 220; // m: this near the sky race's ring a quirk never pushes
const EDGE_SAFE = 480; // m from the world's centre: past this a push never points outward
const GHOST = 2.4; // s see-through in the mist

Chip.define("wxZap", (c, o) => {
  Chip.noise(c, o, { d: 0.18, g: 0.05, hp: 2400 });
  Chip.voice(c, o, { type: "sawtooth", f0: 1760, f1: 220, d: 0.16, g: 0.03 });
  Chip.voice(c, o, { type: "triangle", f0: 330, f1: 1320, at: 0.05, d: 0.3, g: 0.04 });
});
Chip.define("wxSplash", (c, o, { k = 0.6 } = {}) => {
  Chip.noise(c, o, { d: 0.22 + k * 0.1, g: 0.035 + k * 0.02, hp: 900 });
  Chip.voice(c, o, { type: "sine", f0: 520, f1: 260, d: 0.12, g: 0.03 });
});
Chip.define("wxPuff", (c, o) => {
  Chip.noise(c, o, { d: 0.35, g: 0.02, hp: 1800 });
  Chip.voice(c, o, { type: "sine", f0: 880, f1: 1320, d: 0.25, g: 0.018 });
});
Chip.define("wxGust", (c, o) => Chip.noise(c, o, { d: 0.6, g: 0.04, hp: 260 }));
Chip.define("wxSun", (c, o) => [523, 659, 784, 1046].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, at: i * 0.04, d: 0.32, g: 0.028 })));
Chip.define("wxThermal", (c, o) => {
  Chip.voice(c, o, { type: "sine", f0: 196, f1: 392, d: 0.9, g: 0.04 });
  Chip.voice(c, o, { type: "triangle", f0: 294, f1: 587, at: 0.1, d: 0.8, g: 0.02 });
});
Chip.define("wxPillow", (c, o) => {
  Chip.voice(c, o, { type: "sine", f0: 110, f1: 70, d: 0.4, g: 0.08 });
  Chip.noise(c, o, { d: 0.45, g: 0.025, hp: 200 });
});
Chip.define("wxMist", (c, o) => {
  Chip.noise(c, o, { d: 0.9, g: 0.02, hp: 700 });
  Chip.voice(c, o, { type: "sine", f0: 660, f1: 440, d: 0.8, g: 0.015 });
});
Chip.define("wxRainbow", (c, o) => [523, 587, 659, 784, 880, 1046, 1175].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, at: i * 0.05, d: 0.2, g: 0.025 })));

/**
 * @param o.meta     the world's API (player, avatar, fx, clouds, bus, rings)
 * @param o.sky      skyworld.js loadSky() ({ doc, center })
 * @param o.look     look.js (bolts and small rainbows)
 * @param o.weather  () => the weather now ({ type, k, after, windTo: [x, z] })
 * @param o.flash    (k) => a lightning flash on your sky
 */
export function createQuirks({ meta, sky, look, weather, flash = () => {} }) {
  const { player, bus } = meta;
  const B = sky.doc.clouds.bounce;
  const roof = (sky.doc.space ?? 250) - 4;
  const [cx, cz] = sky.center;
  const col = (hex, k = 2.2) => new THREE.Color(hex).multiplyScalar(k);
  const C = { gold: col("#ffcf5a"), sun: col("#fff1b0"), heat: col("#ff8a3a"), ice: col("#d8f4ff", 1), drop: col("#9cc8ff", 1), zap: col("#bfe6ff", 2.6), grey: col("#c8ccd6", 1), wind: col("#eef6ff", 1) };
  const hue = new THREE.Color();
  // what's running: one of each at most, all timers in seconds
  const S = {
    kick: null, // { t, dv, top, sound, bow: { x, y, z } | null }: a second bounce (splash, sprinkle)
    float: 0, // s of slow floaty fall left (flurry)
    hang: 0, // s of the thermal's hold left (it starts at the top of the climb)
    hangArmed: 0,
    gust: 0, // s of the gust's push left
    gx: 0,
    gz: 0,
    trail: 0, // s of trail left, and its kind
    trailKind: "",
    trailAt: 0,
    ghost: 0, // s see-through left
    ghostMats: [],
    quirk: "",
    count: {},
  };
  const stat = { last: "", fair: true };

  /** May a quirk push you here and now (not in a match, on a ride, flying or near the race's ring)? */
  function fair() {
    if (player.hooks.sport || player.state.mount || player.flying) return false;
    const r = meta.rings?.ring;
    if (r && Math.hypot(r.p[0] - player.pos.x, r.p[1] - player.pos.y, r.p[2] - player.pos.z) < RING_NEAR) return false;
    return true;
  }
  const motionOff = () => document.documentElement.classList.contains("motion-off");
  function burst(x, y, z, n, color, { speed = 4, up = 2, size = 0.22, life = 0.8, g = 6, glowing = false } = {}) {
    if (motionOff() || !meta.fx?.emit) return;
    if (meta.engine.tier < 2) n = Math.ceil(n * 0.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, s = speed * (0.6 + Math.random() * 0.6);
      meta.fx.emit(x, y, z, Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s, color, size * (0.7 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.5), { glowing, g, dr: 1.6, gr: glowing ? -0.1 : 0.3 });
    }
  }
  function ghostOn(secs) {
    if (!S.ghost) {
      S.ghostMats.length = 0;
      meta.avatar?.root?.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [o.material].flat()) if (m && !S.ghostMats.some((g) => g.m === m)) S.ghostMats.push({ m, transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite });
      });
      for (const g of S.ghostMats) (g.m.transparent = true), (g.m.depthWrite = false);
    }
    S.ghost = secs;
  }
  function ghostOff() {
    for (const g of S.ghostMats) Object.assign(g.m, { transparent: g.transparent, opacity: g.opacity, depthWrite: g.depthWrite });
    S.ghostMats.length = 0;
    S.ghost = 0;
  }
  function tell(q) {
    const seen = P.meta3d?.wxSeen ?? [];
    if (seen.includes(q) || !QUIRK_WORDS[q]) return;
    P.meta3d = { ...(P.meta3d ?? {}), wxSeen: [...seen, q] };
    save();
    toast(QUIRK_WORDS[q], { ms: 4800 });
  }

  const offBounce = bus.on("cloudBounce", ({ cloud, top, v, p }) => {
    const w = weather();
    const q = quirkOf(w);
    if (!q) return;
    const push = fair();
    stat.fair = push;
    const room = roof - top;
    const { x, z } = p;
    const vel = player.vel;
    S.quirk = q;
    S.count[q] = (S.count[q] ?? 0) + 1;
    stat.last = q;
    tell(q);
    // a new bounce ends the last one's quirk
    S.kick = null;
    S.float = S.hang = S.hangArmed = S.gust = 0;
    switch (q) {
      case "zap": {
        if (push) vel.y = boosted(v, 7, 1.25, B, room, G);
        look.strike([x + (Math.random() - 0.5) * 6, top + 22, z + (Math.random() - 0.5) * 6], [x, top + 0.8, z]);
        flash(0.35);
        burst(x, top + 0.6, z, 26, C.zap, { speed: 6, up: 5, size: 0.2, life: 0.6, g: 4, glowing: true });
        S.trail = 0.9;
        S.trailKind = "zap";
        Chip.play("wxZap");
        break;
      }
      case "splash":
      case "sprinkle": {
        const rainy = q === "splash";
        burst(x, top + 0.3, z, rainy ? 26 : 16, C.drop, { speed: rainy ? 5 : 3, up: rainy ? 4 : 2.5, size: rainy ? 0.16 : 0.1, life: 0.7, g: 14 });
        Chip.play("wxSplash", { k: rainy ? 0.8 : 0.4 });
        S.kick = { t: rainy ? 0.32 : 0.26, dv: rainy ? Math.max(6, 0.32 * v) : 4, top, rainy, push, bow: rainy ? { x, y: top, z } : null };
        break;
      }
      case "flurry": {
        burst(x, top + 0.5, z, 34, C.ice, { speed: 4.5, up: 3, size: 0.26, life: 1.4, g: 1.2 });
        meta.clouds?.mist(x, top, z, 0.5, 8);
        if (push) S.float = 4;
        Chip.play("wxPuff");
        break;
      }
      case "mist": {
        ghostOn(GHOST);
        meta.clouds?.mist(x, top + 0.5, z, 0.7, 12);
        Chip.play("wxMist");
        break;
      }
      case "gust": {
        const to = w.windTo ?? [1, 0];
        const [gx, gz] = gustWay(to[0], to[1], x, z, cx, cz, EDGE_SAFE);
        if (push) (S.gust = 0.55), (S.gx = gx), (S.gz = gz);
        for (let i = 0; i < 14 && !motionOff(); i++)
          meta.fx?.emit?.(x - gx * 3 + (Math.random() - 0.5) * 3, top + 0.5 + Math.random() * 2, z - gz * 3 + (Math.random() - 0.5) * 3, gx * (10 + Math.random() * 6), 0.4, gz * (10 + Math.random() * 6), C.wind, 0.12, 0.6, { glowing: false, dr: 0.8 });
        Chip.play("wxGust");
        break;
      }
      case "sunbeam": {
        if (push) {
          vel.y = boosted(v, 5, 1.05, B, room, G);
          const [fx, fz] = gustWay(Math.sin(player.yaw), Math.cos(player.yaw), x, z, cx, cz, EDGE_SAFE);
          vel.x += fx * 5;
          vel.z += fz * 5;
        }
        burst(x, top + 0.4, z, 18, C.sun, { speed: 3, up: 6, size: 0.24, life: 0.8, g: 2, glowing: true });
        S.trail = 1.6;
        S.trailKind = "sun";
        Chip.play("wxSun");
        break;
      }
      case "thermal": {
        if (push) (vel.y = boosted(v, 3, 1.05, B, room, G)), (S.hangArmed = 3);
        S.trail = 2.4;
        S.trailKind = "heat";
        Chip.play("wxThermal");
        break;
      }
      case "cloudlets": {
        S.trail = 1.3;
        S.trailKind = "cloudlets";
        meta.clouds?.mist(x, top, z, 0.4, 6);
        Chip.play("wxPuff");
        break;
      }
      case "pillow": {
        if (push) vel.y = boosted(v, 0, 1 / B.keep, B, room, G);
        meta.clouds?.dent(cloud, x, z, 1.9);
        meta.clouds?.mist(x, top, z, 0.9, 14);
        Chip.play("wxPillow");
        break;
      }
      case "rainbow": {
        S.trail = 2;
        S.trailKind = "rainbow";
        look.bow(x, top, z, 11, 5);
        Chip.play("wxRainbow");
        break;
      }
    }
  });

  function update(dt) {
    if (dt <= 0) return;
    const pos = player.pos, vel = player.vel;
    // any ride, flight or a respawn ends the pushes (the looks play out)
    const free = !player.state.mount && !player.flying && !player.hooks.sport;
    if (!free) S.kick = null;
    if (!free || player.grounded) S.float = S.hang = S.hangArmed = S.gust = 0;
    if (S.kick) {
      S.kick.t -= dt;
      if (S.kick.t <= 0) {
        const K = S.kick;
        S.kick = null;
        if (K.push && free && !player.grounded) vel.y = secondKick(vel.y, K.dv, pos.y - K.top, B, roof - K.top, G);
        burst(pos.x, pos.y + 0.2, pos.z, K.rainy ? 20 : 12, C.drop, { speed: K.rainy ? 4 : 2.5, up: 2, size: K.rainy ? 0.15 : 0.1, life: 0.6, g: 14 });
        Chip.play("wxSplash", { k: K.rainy ? 1 : 0.5 });
        if (K.bow) look.bow(K.bow.x, K.bow.y + 1, K.bow.z, 10, 4.5);
      }
    }
    // the snow cloud's slow floaty fall: most of gravity taken off on the way down, never faster than 7 m/s
    if (S.float > 0) {
      S.float -= dt;
      if (vel.y < 0) {
        vel.y = Math.max(-7, vel.y + G * 1.55 * 0.62 * dt);
        if (Math.random() < dt * 14) burst(pos.x, pos.y + 0.8, pos.z, 2, C.ice, { speed: 0.6, up: -0.5, size: 0.16, life: 1.2, g: 0.5 });
      }
    }
    // the thermal: a hold at the top of the climb
    if (S.hangArmed > 0) {
      S.hangArmed -= dt;
      if (vel.y < 1.5) (S.hangArmed = 0), (S.hang = 0.9);
    }
    if (S.hang > 0) {
      S.hang -= dt;
      vel.y = Math.max(vel.y, -0.4);
    }
    if (S.gust > 0) {
      const a = Math.min(dt, S.gust) * 16;
      S.gust -= dt;
      vel.x += S.gx * a;
      vel.z += S.gz * a;
    }
    // the trails: a few particles a frame behind you
    if (S.trail > 0) {
      S.trail -= dt;
      S.trailAt -= dt;
      if (S.trailAt <= 0 && !motionOff() && meta.fx?.emit) {
        S.trailAt = meta.engine.tier < 2 ? 0.06 : 0.03;
        const x = pos.x + (Math.random() - 0.5) * 0.5, y = pos.y + 0.5 + Math.random() * 0.6, z = pos.z + (Math.random() - 0.5) * 0.5;
        const k = S.trailKind;
        if (k === "sun") meta.fx.emit(x, y, z, 0, 0.3, 0, Math.random() < 0.5 ? C.gold : C.sun, 0.3, 0.7, { glowing: true, dr: 2, gr: -0.2 });
        else if (k === "heat") meta.fx.emit(x, y, z, (Math.random() - 0.5) * 0.6, 1.2, (Math.random() - 0.5) * 0.6, Math.random() < 0.6 ? C.heat : C.gold, 0.28, 0.9, { glowing: true, dr: 1, gr: 0.25 });
        else if (k === "zap") meta.fx.emit(x, y, z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, C.zap, 0.12, 0.25, { glowing: true, dr: 3 });
        else if (k === "rainbow") {
          hue.setHSL(((performance.now() / 600) % 1 + Math.random() * 0.08) % 1, 1, 0.6).multiplyScalar(2);
          meta.fx.emit(x, y, z, 0, 0.1, 0, hue, 0.32, 0.9, { glowing: true, dr: 2, gr: -0.15 });
        } else if (k === "cloudlets" && Math.random() < 0.3) meta.clouds?.mist(pos.x, pos.y - 0.4, pos.z, 0.15, 1);
      }
    }
    // see-through in the mist: down to a third, then back
    if (S.ghost > 0) {
      S.ghost -= dt;
      const a = S.ghost <= 0 ? 1 : 1 - 0.7 * Math.min(1, (GHOST - S.ghost) / 0.35, S.ghost / 0.5);
      for (const g of S.ghostMats) g.m.opacity = g.opacity * a;
      if (S.ghost <= 0) ghostOff();
    }
  }

  return {
    update,
    /** What happened: the last quirk, how many of each, whether the last one could push. */
    stats: () => ({ last: stat.last, fair: stat.fair, count: { ...S.count }, float: S.float > 0, hang: S.hang > 0, gust: S.gust > 0, ghost: S.ghost > 0, trail: S.trail > 0 ? S.trailKind : "" }),
    dispose() {
      offBounce();
      ghostOff();
    },
  };
}
