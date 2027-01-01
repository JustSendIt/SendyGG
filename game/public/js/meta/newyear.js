// The New Year Hunt in Sendy Universe (the owner, 2026-12-31: "a special new years outfit wearable scavenger hunt that
// gives users a wearable to go find every day for the first two weeks"): a present a day, 1 to 14 January 2027, each at
// midnight Eastern and each there until January ends (game/meta/presents.mjs, contracts/sendlings/PRESENTS.md). Walk up
// to one and E opens it for your Send ID: that day's piece of the New Year's outfit, into your Sendling's wardrobe. All
// 14 and the 2027 Firework Wings are yours (game/meta/wearables.mjs NEWYEAR). The Menu's "New Year Hunt" is the board:
// every day's piece, its hint once it has come (never a day still to come: the server keeps those).
//
// It takes over from the 25 Days of Sendmas (xmas.js) by itself, the second that hunt ends: a world left open over
// midnight has day 1's present a moment later. Each present sends up a small firework of its own every few seconds, so
// it can be seen from the next district.
//
//   const ny = await installNewYear({ meta });   (world.js, in Sendy Universe)
//   ny.update(dt, t, reduced);                   every frame
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RH, onRh, rhApi, rhSignedIn } from "../sendrh/rh.js";
import { h, toast } from "../ui.js";
import { bigIcon } from "../crisp.js";
import { Menu, panel } from "./menu.js";
import { Chip } from "./sounds.js";
import { celebrate } from "../engine/celebrate.js";
import { hzOf as N } from "../helpers.js";
import { win } from "../onpage.js";
import { NEWYEAR, takeNewYearWish } from "../engine/newyear.js";
import { endsWords, forgetSendmas, huntAnswer } from "./sendmas.js";
import { dressWith, pieceArrived } from "./sendlings/arrived.js";
import { toy } from "./mats.js";

const DAY = 86_400;
const REACH = 2.8; // m: close enough to open one
const EVERY = 5 * 60_000; // ms between looks at the server's answer
const KEY = "meta3d.newyearDay";
const PRIZE = 470;
const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];

Chip.define("newYearOpen", (c, o) => {
  [67, 72, 76, 79, 84, 91, 96].forEach((n, i) => Chip.voice(c, o, { type: "triangle", f0: N(n), at: i * 0.06, d: 0.26, g: 0.042 }));
  Chip.noise(c, o, { at: 0.02, d: 0.5, g: 0.02, hp: 3500 }); // the popper
});

const countBits = (m) => {
  let n = 0;
  for (let v = m >>> 0; v; v &= v - 1) n++;
  return n;
};
/** Says something once the world is in view with nothing over it, and drops it after ten minutes. */
function whenClear(say, tries = 200) {
  const clear = document.body.dataset.view === "world" && !document.querySelector(".meta-menu.open, .meta-sheet.open, .sheet.open, .dlg.open, .inv-pick, .sl-load:not(.gone)");
  setTimeout(() => (clear ? say() : tries && whenClear(say, tries - 1)), clear ? 1500 : 3000);
}

/** A present of the hunt: a midnight-black box with rounded edges, gold ribbon and bow, a gold star and lime sparklers. */
function presentGeo() {
  const parts = { box: [], gold: [], lime: [] };
  const add = (to, g, x = 0, y = 0, z = 0, r = [0, 0, 0]) => parts[to].push((g.index ? g.toNonIndexed() : g).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1))));
  const s = 0.88, H = 0.74;
  add("box", new THREE.BoxGeometry(s, H, s, 1, 1, 1), 0, H / 2, 0);
  add("box", new THREE.BoxGeometry(s * 1.1, H * 0.24, s * 1.1), 0, H * 0.96, 0); // the lid
  for (const [w, d] of [[s * 1.02, s * 0.17], [s * 0.17, s * 1.02]]) add("gold", new THREE.BoxGeometry(w, H * 1.0, d), 0, H / 2 + 0.004, 0);
  for (const [w, d] of [[s * 1.125, s * 0.18], [s * 0.18, s * 1.125]]) add("gold", new THREE.BoxGeometry(w, H * 0.255, d), 0, H * 0.96, 0);
  for (const q of [-1, 1]) add("gold", new THREE.TorusGeometry(0.15, 0.045, 10, 22), q * 0.13, H * 1.2, 0, [0, Math.PI / 2, q * 0.6]);
  add("gold", new THREE.SphereGeometry(0.075, 14, 10), 0, H * 1.12, 0);
  // the sparklers stuck in its bow, and the star between them
  for (const [a, l] of [[-0.5, 0.42], [0.5, 0.42], [0, 0.56]]) add("lime", new THREE.CylinderGeometry(0.014, 0.014, l, 6), Math.sin(a) * l * 0.5, H * 1.12 + Math.cos(a) * l * 0.5, a ? 0.06 : -0.05, [0, 0, -a]);
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.075 : 0.17, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  add("gold", new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 }), 0, H * 1.12 + 0.62, -0.075);
  return Object.fromEntries(Object.entries(parts).map(([k, l]) => [k, mergeGeometries(l.map((g) => (g.deleteAttribute("uv"), g)))]));
}

/**
 * The presents' own little fireworks: one point cloud for all of them (a burst every six seconds from each, 26 m up),
 * drawn by the shader from the clock alone. Each present's place is a uniform (y under −900: none there).
 */
const SIGNALS = 14, SPARKS = 72;
function signals() {
  const n = SIGNALS * SPARKS, pos = new Float32Array(n * 3), who = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const k = i % SPARKS, y = 1 - (2 * (k + 0.5)) / SPARKS, r = Math.sqrt(1 - y * y), a = k * 2.399963;
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    who.set([Math.floor(i / SPARKS), ((k * 7919) % SPARKS) / SPARKS], i * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("who", new THREE.BufferAttribute(who, 2));
  const at = Array.from({ length: SIGNALS }, () => new THREE.Vector4(0, -999, 0, 0));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAt: { value: at }, uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute vec2 who; uniform float uTime, uScale; uniform vec4 uAt[${SIGNALS}]; varying vec3 vCol; varying float vA;
      void main() {
        vec4 at = uAt[int(who.x + 0.5)];
        float t = mod(uTime + who.x * 1.7, 6.0);
        float up = clamp(t / 1.1, 0.0, 1.0), b = max(0.0, t - 1.1);
        vec3 p = at.xyz + vec3(0.0, 1.4 + 25.0 * (1.0 - (1.0 - up) * (1.0 - up)), 0.0);
        float spread = 6.5 * (1.0 - exp(-2.4 * b));
        p += position * spread * (0.86 + 0.14 * who.y) - vec3(0.0, 1.1 * b * b, 0.0);
        if (b <= 0.0) p -= vec3(0.0, who.y * 2.4 * up, 0.0); // (the rising spark's tail)
        vA = b > 0.0 ? smoothstep(1.9, 0.5, b) * (0.7 + 0.3 * sin(who.y * 40.0 + b * 26.0)) : (1.0 - who.y) * 0.8 * step(0.02, t);
        vCol = mix(vec3(1.7, 1.15, 0.32), vec3(1.0, 1.6, 0.18), step(0.5, fract(who.x * 0.5 + who.y * 3.0)));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = at.y < -900.0 || vA < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        gl_PointSize = clamp((b > 0.0 ? 0.42 : 0.3) * uScale / max(1.0, -mv.z), 1.5, 14.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float g = 1.0 - d; gl_FragColor = vec4(vCol * (g * g * 1.6 + smoothstep(0.35, 0.0, d)), vA * g); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = "newyear-signals";
  pts.frustumCulled = false;
  return pts;
}

export async function installNewYear({ meta }) {
  if (!document.querySelector('link[href="/css/meta-newyear.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-newyear.css" }));
  const { scene, colliders, interact, player, bus } = meta;
  const now = () => window.metaSocial?.link?.serverNow?.() ?? Date.now();
  const root = new THREE.Group();
  root.name = "newyear";
  scene.add(root);
  let state = { module: false, hunt: null, next: null, spots: [], mine: null, pieces: {} };
  let disposed = false;

  // --- the presents -------------------------------------------------------------------------------------------------
  const presents = new Map(); // day -> { g, off, beam, spot }
  let geo = null, sig = null;
  const mats = { box: null, gold: null, lime: null };
  const beamMat = new THREE.MeshBasicMaterial({ color: "#ffd76a", transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beamGeo = new THREE.CylinderGeometry(0.35, 0.95, 44, 12, 1, true);
  beamGeo.translate(0, 22, 0);
  const opened = (day) => Boolean((state.mine?.mask ?? 0) & (1 << (day - 1)));
  function model() {
    geo ??= presentGeo();
    mats.box ??= toy("#15190f", { rough: 0.22, rimStrength: 0.45 });
    mats.gold ??= toy("#ffc53a", { rough: 0.22, rimStrength: 0.4 });
    mats.lime ??= toy("#c6f000", { rough: 0.4, rimStrength: 0.3 });
    const g = new THREE.Group();
    for (const k of ["box", "gold", "lime"]) {
      const m = new THREE.Mesh(geo[k], mats[k]);
      m.castShadow = k === "box";
      g.add(m);
    }
    return g;
  }
  function placePresents() {
    const want = new Set(state.spots.filter((s) => !opened(s.day)).map((s) => s.day));
    for (const [day, p] of presents) if (!want.has(day)) p.off(), root.remove(p.g), presents.delete(day);
    for (const s of state.spots) {
      if (!want.has(s.day) || presents.has(s.day)) continue;
      const y = colliders.ground(s.x, s.z, (s.y ?? 0) + 1.5, 3);
      const g = new THREE.Group();
      g.position.set(s.x, y > -50 ? y : s.y ?? 0, s.z);
      const gift = model();
      gift.name = "gift";
      const beam = new THREE.Mesh(beamGeo, beamMat);
      g.add(gift, beam);
      root.add(g);
      const off = interact.add({ id: `newyear:${s.day}`, at: g.position, radius: REACH, priority: 3, verb: "Open", label: `Day ${s.day}'s New Year present 🎁`, onInteract: () => openIt(s.day) });
      presents.set(s.day, { g, gift, off, beam, spot: s });
    }
    if (presents.size && !sig) root.add((sig = signals()));
    if (sig) {
      sig.visible = presents.size > 0;
      sig.material.uniforms.uAt.value.forEach((v, i) => {
        const p = presents.get(i + 1);
        p ? v.set(p.g.position.x, p.g.position.y, p.g.position.z, 1) : v.set(0, -999, 0, 0);
      });
    }
  }
  let busy = false;
  async function openIt(day) {
    if (busy) return;
    if (!rhSignedIn()) return toast("🎁 The presents open for a Send ID: sign up (free) and each one is a piece of the New Year's outfit for your Sendling", { ms: 5200 });
    busy = true;
    try {
      const r = await rhApi("meta/presents/open", { day });
      pieceArrived(RH.account, r.typeId);
      const p = presents.get(day);
      if (p) for (const c of ["#ffd76a", "#c6f000", "#ffffff"]) meta.fx?.sparks?.(p.g.position.x, p.g.position.y + 0.9, p.g.position.z, c, 24);
      Chip.play("newYearOpen");
      state.mine = { mask: (state.mine?.mask ?? 0) | (1 << (day - 1)), got: Object.assign([...(state.mine?.got ?? [])], { [day - 1]: r.typeId }) };
      state.pieces[r.typeId] = { name: r.name, tier: r.tier };
      placePresents();
      celebrate({ kind: "find", tier: "small", title: "Happy New Year!", sub: r.name });
      forgetSendmas();
      reveal(day, r);
      bus.emit("presentOpened", { day, typeId: r.typeId });
    } catch (e) {
      toast(`🎁 ${e.message}`, { kind: "bad", ms: 4200 });
      if (e.body?.already) refresh(true);
    } finally {
      busy = false;
    }
  }

  // --- the hunt's clock ---------------------------------------------------------------------------------------------
  const H = () => state.hunt ?? state.next; // (the hunt running, or the one set and still to start)
  const startMs = (d = 1) => ((H()?.start ?? NEWYEAR.start / 1000) + (d - 1) * DAY) * 1000;
  const endMs = () => (H()?.ends ? H().ends * 1000 : NEWYEAR.ends);
  const days = () => H()?.days ?? NEWYEAR.days;
  /** The day it is: 0 before the hunt, days + 1 once it is over (its last day for as long as January lasts). */
  const today = (t = now()) => (t < startMs() ? 0 : t >= endMs() ? days() + 1 : Math.min(days(), Math.floor((t - startMs()) / (DAY * 1000)) + 1));
  const localAt = (ms) => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const prizeWords = () => {
    const n = countBits(state.mine?.mask ?? 0), of = days();
    return n >= of ? "🎆 All 14 found: the 2027 Firework Wings are yours!" : `🎆 ${n} of ${of} found. Get all ${of} in January for the super-rare 2027 Firework Wings.`;
  };

  function reveal(day, r) {
    const shut = () => document.querySelector('[data-panel="newyear-reveal"] .meta-x')?.click();
    panel({
      id: "newyear-reveal",
      title: `🎁 Day ${day}'s present`,
      body: [
        h("div.ny-reveal", h("img", bigIcon(r.typeId)), h("p.lead", `You got: ${r.name}!`), h("p.muted", `${TIER[r.tier] ?? ""} · a piece of the New Year's outfit, in your Sendling's wardrobe now.`), h("p.muted", prizeWords())),
        h(
          "div.row.ny-row",
          h("button.btn.btn-primary", { type: "button", "data-tip": "Your Sendling puts it on (what it wears there goes back to your wardrobe)", onclick: () => (shut(), dressWith(r.typeId)) }, "👗 Wear it"),
          h("button.btn.btn-ghost", { type: "button", "data-tip": "Every day's piece and its hint", onclick: () => openSheet() }, "🔎 The hunt"),
        ),
      ],
    });
  }

  // --- the board: every day's piece, its hint once it has come, the prize ----------------------------------------------
  function openSheet(pick = null) {
    const n = days(), d0 = today(), pool = H()?.pool ?? [];
    const first = state.spots.find((s) => !opened(s.day) && s.day === d0) ?? state.spots.find((s) => !opened(s.day));
    let sel = pick ?? (d0 < 1 ? 1 : first?.day ?? 0); // 0: the prize
    const board = h("div.ny-board", { role: "group", "aria-label": "The 14 pieces and the prize" });
    const card = h("div.ny-card", { "aria-live": "polite" });
    const nameOf = (id) => state.pieces[id]?.name ?? "A New Year's piece";
    const cells = [];
    const show = (d) => {
      sel = d;
      for (const [k, b] of cells) b.setAttribute("aria-pressed", String(k === d));
      const got = d ? opened(d) : countBits(state.mine?.mask ?? 0) >= n;
      const id = d ? state.mine?.got?.[d - 1] || pool[d - 1] : PRIZE;
      const spot = state.spots.find((s) => s.day === d);
      const tier = d ? TIER[state.pieces[id]?.tier] : "Legendary";
      card.replaceChildren(
        ...[
        id ? h("img.ny-big", bigIcon(id)) : h("span.ny-big"),
        h(
          "div.ny-say",
          h("b.ny-name", d ? nameOf(id) : "2027 Firework Wings"),
          h("small.ny-tier", d ? `Jan ${d}${tier ? ` · ${tier}` : ""}` : "Legendary · only 100 will ever be made"),
          h(
            "p.ny-hint",
            !d
              ? got ? "✅ Yours! They're in your wardrobe." : `Find all ${n} pieces and they're yours.`
              : got
                ? "✅ Found. It's in your wardrobe."
                : today() > n
                  ? "The hunt is over."
                  : spot
                    ? `🔎 ${spot.hint}`
                    : `🔒 Appears ${localAt(startMs(d))} your time.`,
          ),
        ),
        got ? h("button.btn.btn-sm.btn-primary.ny-wear", { type: "button", "data-tip": "Your Sendling puts it on (what it wears there goes back to your wardrobe)", onclick: () => (document.querySelector('[data-panel="presents"] .meta-x')?.click(), dressWith(id)) }, "👗 Wear it") : null,
        ].filter(Boolean),
      );
    };
    for (let d = 1; d <= n; d++) {
      const id = state.mine?.got?.[d - 1] || pool[d - 1], got = opened(d), out = d <= d0 && d0 <= n;
      const b = h(
        `button.ny-cell${got ? ".is-got" : out ? ".is-out" : ".is-soon"}${d === d0 ? ".is-today" : ""}`,
        { type: "button", "data-tip": `Jan ${d}: ${nameOf(id)}${got ? ", found" : out ? ", out now" : ""}`, "aria-pressed": "false", onclick: () => show(d) },
        id ? h("img", { src: `img/wardrobe/${id}.png`, alt: "", width: 64, height: 64, onerror: (e) => (e.target.style.visibility = "hidden") }) : null,
        h("span", got ? "✓" : String(d)),
      );
      cells.push([d, b]);
    }
    const prize = h(`button.ny-cell.is-prize${countBits(state.mine?.mask ?? 0) >= n ? ".is-got" : ""}`, { type: "button", "data-tip": "The prize for all 14: the 2027 Firework Wings", "aria-pressed": "false", onclick: () => show(0) }, h("img", { src: `img/wardrobe/${PRIZE}.png`, alt: "", width: 64, height: 64 }), h("span", "All 14"));
    cells.push([0, prize]);
    board.append(...cells.map(([, b]) => b));
    const line =
      d0 < 1
        ? `It starts ${localAt(startMs())} your time: a new piece of the outfit every day for ${n} days.`
        : d0 > n
          ? `The hunt is over: you found ${countBits(state.mine?.mask ?? 0)} of ${n}. Happy 2027!`
          : state.mine
            ? prizeWords()
            : "A new piece hides every day, and all stay until January ends. Sign up free to keep what you find.";
    panel({
      id: "presents",
      title: "🎆 New Year Hunt",
      body: [
        h("div.ny-sheet",
        h("p.ny-line", line),
        board,
        card,
        h("div.row.ny-row", h("button.btn.btn-ghost", { type: "button", "data-tip": "The 10-minute New Year fireworks over Sendy Universe", onclick: () => (document.querySelector('[data-panel="presents"] .meta-x')?.click(), Menu.run("fireworks")) }, "🎇 Play the fireworks"))),
      ],
    });
    show(sel);
  }
  /** The Menu's entry is the New Year Hunt's once Sendmas is over (until then it is Christmas's: xmas.js). */
  let mineNow = false;
  function takeMenu() {
    if (mineNow || now() < NEWYEAR.start) return;
    mineNow = true;
    Menu.register("presents", { open: () => (refresh().catch(() => {}), openSheet()), label: "New Year Hunt", sub: "14 New Year's pieces to find in January, and a super-rare prize" });
  }

  // --- the server's answer --------------------------------------------------------------------------------------------
  let lastFetch = 0, wake = 0, told = -1;
  async function refresh(fresh = false) {
    lastFetch = now();
    const r = await huntAnswer(rhApi, fresh);
    if (disposed) return;
    const mine = r.hunt?.id === "newyear-2027";
    const n = r.next?.id === "newyear-2027" ? r.next : null;
    state = { module: r.module, hunt: mine ? r.hunt : null, next: n, spots: mine ? r.spots ?? [] : [], mine: mine ? r.mine : null, pieces: { ...state.pieces, ...(r.pieces ?? {}) } };
    placePresents();
    // the next day's present (or the hunt itself) comes at its own second: look again just after it, not all at once
    clearTimeout(wake);
    const t = now(), d = today(t), at = d < days() ? startMs(d + 1) : null;
    if (at && at - t < 40 * 60_000) wake = setTimeout(() => refresh(true).catch(() => {}), Math.max(800, at - t + 900 + Math.random() * 2500));
    // once a day: today's present is out
    if (mine && d >= 1 && d <= days() && d !== told) {
      told = d;
      let seen = null;
      try {
        seen = localStorage.getItem(KEY);
      } catch {}
      const tag = `${r.hunt.start}:${d}`;
      if (seen !== tag && !opened(d)) {
        try {
          localStorage.setItem(KEY, tag);
        } catch {}
        const last = t >= startMs(days() + 1);
        whenClear(() => toast(last ? `🎆 All 14 New Year presents are out until ${endsWords(endMs())}! Menu → New Year Hunt for the hints` : d === 1 ? "🎆 Happy New Year! The first present of the New Year Hunt is out: Menu → New Year Hunt for the hint" : `🎆 Day ${d} of the New Year Hunt: a new present is out! Menu → New Year Hunt for the hint`, { ms: 7000 }));
      }
    }
  }
  // sent in by the front page's card (engine/newyear.js): the hunt's board, or the fireworks
  const wish = takeNewYearWish();
  refresh()
    .catch(() => {})
    .then(() => wish === "hunt" && !disposed && openSheet());
  const offRh = onRh(() => refresh(true).catch(() => {}));

  const p0 = new THREE.Vector3();
  return {
    wish,
    update(dt, t, reduced) {
      takeMenu();
      const p = p0.copy(player.pos);
      for (const [, pr] of presents) {
        if (!reduced) (pr.gift.position.y = 0.16 + Math.sin(t * 2 + pr.spot.day) * 0.12), (pr.gift.rotation.y = t * 0.6 + pr.spot.day);
        const d = pr.g.position.distanceTo(p);
        pr.beam.visible = d > 6;
        // its sparklers fizz while you're near
        if (!reduced && d < 34 && t > (pr.fizz ?? 0)) (pr.fizz = t + 0.32), meta.fx?.sparks?.(pr.g.position.x, pr.g.position.y + pr.gift.position.y + 1.35, pr.g.position.z, t % 0.8 < 0.4 ? "#ffe9a0" : "#c6f000", 4);
      }
      beamMat.opacity = 0.17 + 0.08 * Math.sin(t * 2.4);
      if (sig?.visible) {
        sig.material.uniforms.uTime.value = reduced ? 1.75 : t; // (still with reduced motion: a small burst over each)
        sig.material.uniforms.uScale.value = win().h * 0.7;
      }
      if (now() - lastFetch > EVERY) refresh().catch(() => {});
    },
    /** For tests and the console. */
    get state() {
      return state;
    },
    get presents() {
      return [...presents.keys()];
    },
    today,
    refresh,
    open: openIt,
    reveal,
    sheet: openSheet,
    dispose() {
      disposed = true;
      clearTimeout(wake);
      offRh?.();
      for (const [, p] of presents) p.off();
      presents.clear();
      scene.remove(root);
      for (const g of Object.values(geo ?? {})) g.dispose();
      for (const m of Object.values(mats)) m?.dispose?.();
      beamGeo.dispose();
      beamMat.dispose();
      sig?.geometry.dispose();
      sig?.material.dispose();
    },
  };
}
