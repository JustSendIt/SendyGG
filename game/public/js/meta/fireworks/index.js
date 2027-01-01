// The New Year fireworks over Sendy Universe (show.js the score, sky.js the picture, sound.js the sound): ten minutes,
// any time in January 2027. Anyone starts them with one press: 🎇 in the Menu, the hunt's board (newyear.js), the front
// page's card, or the launcher on the Ascension Deck. Whoever pressed watches at once; everyone else in the world is
// asked, and joins at the same second of the same show (game/meta/fireworks.mjs keeps its start). On New Year's Eve it
// starts by itself a minute before midnight. The chip, the Menu's entry and the crate come out the second the New Year
// begins (engine/holidays.js), in a world that was already open too. A small bar shows its part and time, with the best
// view, the start again (just for you) and stop.
//
//   const F = await installFireworks({ meta });   F.update(dt, t, reduced); F.press(); F.stop(); F.dispose()
import * as THREE from "three";
import { mmss } from "../../helpers.js";
import { h, toast } from "../../ui.js";
import { SEE, lightChip } from "../../vr/see.js";
import { win } from "../../onpage.js";
import { Menu } from "../menu.js";
import { ACTS, MIDNIGHT, SECS, WINDOW, actAt, nextMidnight, nightAt, openAt } from "./show.js";

const ASK = 30; // (s the question whether to watch stays: the chip under the map joins just as well)
const AFTER = 13; // (s past the end: the last sparks fall, the sky comes back)

export async function installFireworks({ meta }) {
  const { scene, interact, layout, bus } = meta;
  const now = () => window.metaSocial?.link?.serverNow?.() ?? Date.now();
  const link = () => window.metaSocial?.link;
  if (!document.querySelector('link[href$="/css/meta-newyear.css"]')) document.head.append(h("link", { rel: "stylesheet", href: "/css/meta-newyear.css" }));
  const layer = meta.host.querySelector(".meta-layer") ?? meta.host;
  let run = null, offer = null, shared = null, gone = false, kit = null, asked = 0;

  // --- the bar: its part, its time, and three buttons ------------------------------------------------------------
  function drawBar() {
    const R = run;
    const act = h("b.fw-act", ACTS[0].name), time = h("small.fw-time", ""), fill = h("i");
    const view = h("button.fw-b", { type: "button", "aria-label": "Best view", "data-tip": "Best view: up on the Ascension Deck, under the open sky", onclick: bestView }, "🔭");
    const again = h("button.fw-b.fw-again", { type: "button", "aria-label": "From the start", "data-tip": "From the start, just for you", onclick: () => start(now() + 600, { own: true }) }, "⏮");
    const stop = h("button.fw-b.fw-x", { type: "button", "aria-label": "Stop the show", "data-tip": "Stop the show: the sky goes back to its real hour", onclick: () => end() }, "✕");
    const el = h("div.fw-bar", { role: "group", "aria-label": "The New Year fireworks" }, h("span.fw-ico", { "aria-hidden": "true" }, "🎇"), h("span.fw-txt", act, time), h("span.fw-track", { "aria-hidden": "true" }, fill), view, again, stop);
    layer.append(el);
    let said = "";
    R.bar = {
      el,
      paint(t) {
        const s = Math.max(0, Math.min(SECS, Math.floor(t))), key = `${s}:${actAt(t).id}`;
        if (key === said) return;
        said = key;
        act.textContent = t < 0 ? "Any second now…" : t >= SECS ? "Happy New Year!" : actAt(t).name;
        time.textContent = `${mmss(s * 1000)} / ${mmss(SECS * 1000)}`;
        fill.style.width = `${(s / SECS) * 100}%`;
      },
    };
  }

  // --- a show someone else started: would you like to watch? ------------------------------------------------------
  function askToWatch(m, words) {
    offer?.el.remove();
    const drop = () => (offer?.el.remove(), (offer = null));
    const yes = h("button.fw-b.fw-yes", { type: "button", "data-tip": "Watch the fireworks from where they are now", onclick: () => (drop(), start(m.at)) }, "Watch");
    const no = h("button.fw-b.fw-x", { type: "button", "aria-label": "Not now", "data-tip": "Not now: they're in the Menu any time in January", onclick: drop }, "✕");
    const el = h("div.fw-bar.fw-ask", { role: "status" }, h("span.fw-ico", { "aria-hidden": "true" }, "🎆"), h("span.fw-txt", h("b.fw-act", words)), yes, no);
    layer.append(el);
    offer = { el, until: Math.min(m.at + SECS * 1000, now() + ASK * 1000) };
  }

  // --- the show ----------------------------------------------------------------------------------------------------
  /** The modules, once: loaded with the first show (or as the world is idle, so the first press starts at once). */
  const load = () => (kit ??= Promise.all([import("./sky.js"), import("./sound.js")]).then(([a, b]) => ({ ...a, ...b })).catch((e) => ((kit = null), Promise.reject(e))));
  const roomFor = (ROOM) => (SEE.now || lightChip() || meta.engine?.tier === 1 ? ROOM.small : meta.engine?.tier === 2 ? ROOM.some : ROOM.full);
  /** Your view eases up to the sky; on the Ascension Deck, out over its rail. */
  function lookUp() {
    const p = meta.player?.pos, c = layout.palace, d = c?.deck;
    if (!p || SEE.now || meta.inRoom || meta.room?.open) return;
    const out = d && Math.abs(p.y - d.y) < 4 && Math.hypot(p.x - c.x, p.z - c.z) < d.r + 3;
    meta.cam?.lookUp?.({ yaw: out ? Math.atan2(p.x - c.x, p.z - c.z) + Math.PI : null, pitch: 0.07, dist: 7.5 });
  }
  /** The best view: the Ascension Deck, high over the land, under the whole sky. */
  function bestView() {
    meta.warp?.({ launchpad: true });
    setTimeout(() => run && !gone && lookUp(), 900);
  }
  async function start(at, { own = false } = {}) {
    end({ quiet: true });
    const R = (run = { at, own, sky: null, sound: null, bar: null, t: null });
    offer?.el.remove(), (offer = null);
    drawBar();
    R.bar.paint((now() - at) / 1000);
    try {
      const K = await load();
      if (run !== R || gone) return;
      R.sound = K.createShowSound({ meta });
      R.sky = K.createSky({ meta, room: roomFor(K.ROOM), reduced: R.reduced ?? false, onEvent: (e, p, S) => R.sound.shell(e, p, S) });
      await R.sky.warm(async (root) => meta.engine?.renderer?.compileAsync?.(root, meta.camera, scene));
      if (run !== R) return void (R.sky.dispose(), R.sound.stop());
      R.ready = true;
      lookUp();
      if (!own && !R.told) toast("🎆 Look up! Ten minutes of fireworks, with bright flashes. ✕ on the bar stops them.");
    } catch (e) {
      console.error("the fireworks could not start", e);
      if (run === R) end(), toast("The fireworks couldn't start: try again in a moment.");
    }
  }
  function end({ quiet = false } = {}) {
    const R = run;
    if (!R) return;
    run = null;
    R.bar?.el.remove();
    R.sky?.dispose();
    R.sound?.stop();
    const s = meta.daynight?.show;
    meta.cam?.gaze?.(0);
    layer.classList.remove("fw-sky");
    if (s && !quiet) fade = { k: s.k };
    if (s) s.r = s.g = s.b = 0;
  }
  let fade = null; // (stopped halfway: the real hour comes back over a few seconds)

  /** Why there's nothing to play now: the New Year hasn't begun, or January is over. */
  const notNow = () => toast(now() < WINDOW.from ? "🎇 The New Year fireworks begin at midnight Eastern, as 2027 does" : "The New Year fireworks are over. Happy 2027!");
  /** Play: for the whole world when its server is there, for you alone when it isn't. */
  function press() {
    if (run && !run.own) return toast("🎇 They're on: look up!");
    if (!openAt(now())) return notNow();
    asked = performance.now();
    const t0 = asked;
    if (link()?.state === "open" || link()?.clockSet) link()?.send?.({ t: "fireworks" });
    setTimeout(() => asked === t0 && !gone && ((asked = 0), start(now() + 800)), link()?.clockSet ? 1600 : 50); // (no answer: yours alone)
  }
  const offMsg = bus.on("worldMsg", (m) => {
    if (m?.t !== "fireworks" || gone) return;
    if (!m.at) return asked && ((asked = 0), notNow());
    shared = m;
    const mine = asked > 0, t = (now() - m.at) / 1000;
    if (mine) return (asked = 0), void start(m.at);
    if (t > SECS - 20 || (run && !run.own && Math.abs(run.at - m.at) < 2000)) return;
    // midnight where you are: it starts for you too; any other is an invitation
    const mid = new Date(m.at + MIDNIGHT * 1000), here = m.zone && mid.getHours() === 0 && mid.getMinutes() === 0;
    if (here || (run && m.zone)) return void start(m.at);
    if (!run) askToWatch(m, m.zone ? `Midnight, ${m.zone} time: the New Year fireworks are on!` : t > 20 ? "The New Year fireworks are on!" : `${m.by ?? "Someone"} started the New Year fireworks!`);
  });

  // --- the chip beside the AirDrop one, all January: one press from anywhere -------------------------------------
  const chip = h("button.fun-pill.fw-chip", { type: "button", "aria-label": "New Year fireworks", "data-tip": "New Year fireworks: ten minutes over the whole Universe. Press to start them, any time in January", onclick: () => press() }, h("span.fun-pill-icon", { "aria-hidden": "true" }, "🎇"), h("b.fw-chip-n", "Fireworks"));
  const row = h("div.fw-row", chip);
  function placeChip(tries = 0) {
    const party = layer.querySelector(".fun-hud .party-pill"), col = layer.querySelector(".fun-hud");
    if (gone) return;
    if (party) party.replaceWith(row), row.append(party);
    else if (col && tries > 30) col.append(row);
    else setTimeout(placeChip, 400, tries + 1);
  }
  placeChip();

  // --- the launcher on the Ascension Deck: a crate of rockets by where everyone arrives ---------------------------
  const prop = launcher();
  const P = layout.palace, sp = layout.launchpad?.spawn;
  let offUse = null, out = false;
  /** The New Year has begun: the Menu's entry and the crate (the chip shows itself). */
  function comeOut() {
    out = true;
    Menu.register("fireworks", { open: () => press(), label: "New Year fireworks", sub: "Ten minutes over the whole Universe: press to start, any time in January" });
    if (!P?.deck || !sp) return;
    const a = Math.atan2(sp.x - P.x, sp.z - P.z) + 0.16, r = P.deck.r - 1.75; // (at the rail, beside you as you look out)
    prop.g.position.set(P.x + Math.sin(a) * r, P.deck.y, P.z + Math.cos(a) * r);
    prop.g.rotation.y = a + Math.PI;
    scene.add(prop.g);
    meta.colliders?.circle?.({ x: prop.g.position.x, z: prop.g.position.z, r: 0.85, y0: P.deck.y, y1: P.deck.y + 1.3, walk: false, cam: false, tag: "fireworks:launcher" });
    offUse = interact.add({ id: "fireworks", at: prop.g.position, radius: 3.4, priority: 1, verb: "Light", label: "The New Year fireworks 🎇", enabled: () => openAt(now()) && !(run && !run.own), onInteract: () => press() });
  }
  if (meta.newyear?.wish === "show") {
    // (sent in by the front page's button: as soon as the world's server answers, or after a few seconds without it)
    const t0 = performance.now(), go = () => gone || run || (link()?.clockSet || performance.now() - t0 > 7000 ? press() : setTimeout(go, 250));
    go();
  } else if (link()?.clockSet) link().send({ t: "fireworks", ask: 1 }); // (one may be on already)
  const idle = setTimeout(() => load().catch(() => {}), 9000);
  const onHide = () => run?.sound?.gate(!document.hidden);
  document.addEventListener("visibilitychange", onHide);

  return {
    press,
    start,
    stop: () => end(),
    get run() {
      return run;
    },
    get shared() {
      return shared;
    },
    next: () => nextMidnight(now()),
    update(dt, t, reduced) {
      const open = openAt(now());
      if (open && !out) comeOut();
      prop.g.visible = Boolean(offUse) && open;
      if (chip.hidden !== (Boolean(run) || !open)) chip.hidden = Boolean(run) || !open;
      if (offer && now() > offer.until) offer.el.remove(), (offer = null);
      const S = meta.daynight?.show;
      if (!run) {
        if (fade && S) (fade.k = Math.max(0, fade.k - dt * 0.28)), (S.k = fade.k * fade.k * (3 - 2 * fade.k)), fade.k === 0 && (fade = null);
        return;
      }
      fade = null;
      const R = run, real = (now() - R.at) / 1000;
      R.reduced = reduced;
      // the show's second goes with the frames, drawn gently to the server's clock (and jumps only when it's far off: a tab
      // that slept)
      if (R.t === null || Math.abs(real - R.t) > 1.2) {
        R.t = real;
        if (R.ready && R.t > 0) R.sky.seek(R.t);
        R.sought = R.ready;
      } else R.t += dt + (real - R.t) * Math.min(1, dt * 0.6);
      if (R.ready && !R.sought) (R.sought = true), R.t > 0 && R.sky.seek(R.t);
      R.bar.paint(R.t);
      meta.cam?.gaze?.(R.ready && R.t < SECS && !SEE.now ? 0.27 : 0);
      layer.classList.toggle("fw-sky", Boolean(meta.cam?.gazing));
      if (R.t > SECS + AFTER) return end({ quiet: true }), S && (S.k = 0);
      if (!R.ready) return void (S && (S.k = Math.max(S.k, 0)));
      R.sky.update(R.t, dt, SEE.now ? Math.max(900, win().h) : meta.engine?.renderer?.domElement?.height ?? win().h);
      if (!R.sound.ready()) R.soundOn = true;
      R.sound.act(R.t);
      if (S) {
        const f = R.sky.flash, k = nightAt(R.t), q = reduced ? 0.25 : 1;
        // (joined halfway: the night comes over a few seconds, never in one frame)
        S.k = k > S.k ? Math.min(k, S.k + dt * 0.35) : k;
        (S.r = f.r * q), (S.g = f.g * q), (S.b = f.b * q);
      }
    },
    dispose() {
      gone = true;
      clearTimeout(idle);
      end({ quiet: true });
      if (meta.daynight?.show) meta.daynight.show.k = 0;
      offer?.el.remove();
      chip.remove();
      offMsg?.();
      offUse?.();
      document.removeEventListener("visibilitychange", onHide);
      scene.remove(prop.g);
      prop.dispose();
    },
  };
}

/** The launcher: a black crate with gold bands, seven rockets standing in it and a lime fuse. */
function launcher() {
  const g = new THREE.Group(), made = [];
  g.name = "fireworks-launcher";
  const mat = (o) => (made.push(new THREE.MeshStandardMaterial({ roughness: 0.45, ...o })), made.at(-1));
  const geo = (x) => (made.push(x), x);
  const black = mat({ color: "#12170c" }), gold = mat({ color: "#ffc53a", metalness: 0.75, roughness: 0.28, emissive: "#5a3c00", emissiveIntensity: 0.5 }), lime = mat({ color: "#c6f000", emissive: "#5d7300", emissiveIntensity: 0.9 }), white = mat({ color: "#f4f6f0" });
  const put = (gm, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(gm, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = true;
    g.add(o);
    return o;
  };
  put(geo(new THREE.BoxGeometry(1.9, 0.62, 1.15)), black, 0, 0.36, 0);
  const band = geo(new THREE.BoxGeometry(1.96, 0.1, 1.21));
  put(band, gold, 0, 0.14, 0);
  put(band, gold, 0, 0.62, 0);
  const tube = geo(new THREE.CylinderGeometry(0.115, 0.115, 0.62, 14)), tip = geo(new THREE.ConeGeometry(0.15, 0.26, 14)), stripe = geo(new THREE.CylinderGeometry(0.12, 0.12, 0.09, 14));
  const body = [white, lime, gold, white, lime, gold, white], cone = [lime, gold, lime, gold, white, lime, gold];
  for (let i = 0; i < 7; i++) {
    const x = -0.66 + (i % 4) * 0.44 + (i > 3 ? 0.22 : 0), z = i > 3 ? 0.24 : -0.22, y = 0.98 + (i % 2) * 0.12;
    put(tube, body[i], x, y, z);
    put(stripe, cone[i], x, y - 0.06, z);
    put(tip, cone[i], x, y + 0.44, z);
  }
  put(geo(new THREE.TorusGeometry(0.2, 0.03, 8, 20, Math.PI * 1.3)), lime, 1.05, 0.5, 0.2, 0, 0.5, 0);
  return { g, dispose: () => made.forEach((m) => m.dispose()) };
}
