// The Send Spire's HUD and sheet (UNIVERSE.md §4 "The Send Spire"): on the rock, how high you are and your grip; climbing
// hand by hand (the expert's), the route, your height and pitch,
// your forearms' pump, each hand's grip, your chalk and stamina, the rope (or none) and a dyno's power with its sweet
// spot; in the air, your height over the ground, your speed, the delay since the exit and the call to pull; under the
// canopy, the toggles, your sink and the landing zone's way; a card for each result. Touch gets its own buttons (feet,
// rest, chalk, let go). The Menu's sheet: 🧗 Routes, 🪂 BASE (your suit, the exit, the board), 🎮 How to.
// CSS: css/meta-peak.css.
import { h } from "../../ui.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { SUITS } from "./freefall.js";

const { voice, noise } = Chip;
Chip.define("pkGrab", (c, o) => voice(c, o, { type: "triangle", f0: 330, f1: 280, d: 0.05, g: 0.03 }));
Chip.define("pkClip", (c, o) => (voice(c, o, { type: "square", f0: 2400, f1: 1800, d: 0.04, g: 0.02 }), voice(c, o, { type: "triangle", f0: 3200, at: 0.05, d: 0.05, g: 0.018 })));
Chip.define("pkChalk", (c, o) => noise(c, o, { d: 0.35, g: 0.03, hp: 2600 }));
Chip.define("pkSlip", (c, o) => (noise(c, o, { d: 0.25, g: 0.05, hp: 900 }), voice(c, o, { type: "sawtooth", f0: 220, f1: 110, d: 0.2, g: 0.025 })));
Chip.define("pkCatch", (c, o) => (voice(c, o, { type: "triangle", f0: 196, d: 0.12, g: 0.06 }), noise(c, o, { d: 0.12, g: 0.04, hp: 400 })));
Chip.define("pkOpen", (c, o) => (noise(c, o, { d: 0.5, g: 0.09, hp: 120 }), voice(c, o, { type: "sine", f0: 70, f1: 45, d: 0.35, g: 0.12 })));
Chip.define("pkSent", (c, o) => [72, 76, 79, 84].forEach((n, i) => voice(c, o, { f0: 440 * 2 ** ((n - 69) / 12), at: i * 0.08, d: 0.16, g: 0.045 })));
Chip.define("pkCrash", (c, o) => (noise(c, o, { d: 0.45, g: 0.09, hp: 80 }), voice(c, o, { type: "sine", f0: 90, f1: 40, d: 0.4, g: 0.1 })));

export const HOWTO = [
  ["Climbing", "Walk up to the rock on any side and keep going: you're climbing. Hold a direction to go that way, hand over hand. Space leaps. At a ledge you pull yourself over; walk on to the next wall."],
  ["Grip", "Climbing uses it, steep rock and leaps use more. Stop and it comes back. Run out and you shake out for a moment, then go on: you never fall for being tired. Press Space again just as you land a leap for a perfect catch: it costs almost nothing."],
  ["Keys", "W A S D climb · Space leap · E let go"],
  ["Phone", "Hold the stick to climb · ⤒ leaps · E lets go"],
  ["Gamepad", "Left stick climb · A leap · X or B let go"],
  ["Hand by hand", "An expert climb, a limb at a time (turn it on under Routes, then E at a route). Aim at a hold and reach: green a move, orange a dyno (hold and let go in the lime), blue a foot. Pump, chalk and a real rope. WASD aim · Space reach · Shift feet · E chalk · Z rest · X let go."],
  ["BASE", "On the summit, walk out onto the prow: E jumps (Shift held: a running exit). W tracks away from the wall, S spreads you flat, A / D turn. Space pulls the pilot chute: pull high enough (the HUD's line), the canopy takes a couple of seconds and up to 100 m to open. A late pull, a wall strike or no flare is a crash."],
  ["The canopy", "A / D the toggles (turn; a hard turn dives), S both brakes, Space held flares: flare about 2 m off the ground to land standing. Land on the target on the field below."],
];

const pct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
const fmtS = (s) => `${s.toFixed(1)} s`;

export function createPeakHud({ layer, onRoute, onExit, onSuit, board, local, isTouch }) {
  if (typeof document !== "undefined" && !document.querySelector('link[href="/css/meta-peak.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-peak.css" }));
  const bar = (cls, label) => {
    const fill = h("i");
    const el = h(`div.pk-bar.${cls}`, {}, h("span", label), h("b", {}, fill));
    return { el, set: (v, warn = false) => ((fill.style.width = pct(v)), el.classList.toggle("warn", warn)) };
  };
  // --- on the wall ---
  const route = h("div.pk-route"), info = h("div.pk-info");
  const pump = bar("pump", "Pump"), gl = bar("grip", "Grip L"), gr = bar("grip", "Grip R"), chalk = bar("chalk", "Chalk"), stam = bar("stam", "Stamina");
  const hold = bar("grip.pk-g1", "Grip"); // (the easy climb's one bar)
  const dyno = h("div.pk-dyno", {}, h("span", "Dyno"), h("b", {}, h("i.pk-dfill"), h("em.pk-sweet")));
  const climb = h("div.pk-panel.pk-climb", { "aria-live": "off" }, route, info, hold.el, pump.el, gl.el, gr.el, chalk.el, stam.el, dyno);
  // --- in the air ---
  const alt = h("div.pk-alt"), air = h("div.pk-info"), call = h("div.pk-call");
  const tl = bar("tog", "L"), tr = bar("tog", "R");
  const toggles = h("div.pk-toggles", {}, tl.el, tr.el);
  const arrow = h("div.pk-arrow", "▲");
  const airP = h("div.pk-panel.pk-air", {}, alt, air, call, toggles, arrow);
  const pop = h("div.pk-pop"), hint = h("div.pk-hint");
  // --- touch ---
  const tb = (label, cls, down, up) => {
    const b = h(`button.pk-tbtn.${cls}`, { type: "button", "data-tip": { "🦶": "Plant your feet on the wall (Shift)", "🧴": "Chalk your hands for a better grip (E)", "😮‍💨": "Hold to rest and get your strength back (Z)", "✋": "Let go of the wall (X)" }[label] ?? label, "aria-label": label }, label);
    b.addEventListener("pointerdown", (e) => (e.preventDefault(), down?.()));
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => up?.());
    return b;
  };
  const T = { feet: false, rest: false, chalk: false, letGo: false };
  const feetBtn = tb("🦶", "feet", () => ((T.feet = !T.feet), feetBtn.classList.toggle("on", T.feet)));
  const touch = h("div.pk-touch", {}, feetBtn, tb("🧴", "chalk", () => (T.chalk = true)), tb("😮‍💨", "rest", () => (T.rest = true), () => (T.rest = false)), tb("✋", "letgo", () => (T.letGo = true)));
  layer.append(climb, airP, pop, hint, touch);
  let popT = 0, mode = "off";

  function set(m) {
    if (m === mode) return;
    mode = m;
    climb.classList.toggle("on", m === "climb" || m === "flow");
    climb.classList.toggle("flow", m === "flow");
    airP.classList.toggle("on", m === "base" || m === "canopy");
    toggles.style.display = m === "canopy" ? "" : "none";
    arrow.style.display = m === "canopy" ? "" : "none";
    touch.classList.toggle("on", m === "climb" && isTouch());
    const touchy = isTouch();
    hint.textContent =
      m === "flow" ? (touchy ? "stick: climb · ⤒ leap · E let go" : "W A S D climb · Space leap · E let go")
      : m === "climb" ? (touchy ? "stick aim · ⤒ reach (hold: dyno) · 🦶 feet · 🧴 chalk · 😮‍💨 rest · ✋ let go" : "WASD aim · Space reach (hold: dyno) · Shift+Space foot · E chalk · Z rest · X let go")
      : m === "base" ? (touchy ? "stick: up track, down flat, sides turn · ⤒ PULL" : "W track · S flat · A/D turn · Space PULL")
      : m === "canopy" ? (touchy ? "stick: sides steer, down brakes · hold ⤒ to flare at 2 m" : "A/D steer · S brakes · hold Space to flare at 2 m")
      : "";
    hint.classList.toggle("on", Boolean(hint.textContent));
  }
  return {
    touch: T,
    set,
    climb(c, R, { rope, height, pitch, pitches, ideal }) {
      route.textContent = `${R.name} ${R.grade}`;
      info.textContent = `${height.toFixed(1)} / ${R.height.toFixed(0)} m · pitch ${pitch}/${pitches} · ${rope ? `lead · ${c.rope?.clips ?? 0} clips` : "free solo"}`;
      pump.set(c.pump, c.pump > 0.75);
      gl.set(c.limbs.lh ? c.grip.lh : 0, c.limbs.lh && c.grip.lh < 0.5);
      gr.set(c.limbs.rh ? c.grip.rh : 0, c.limbs.rh && c.grip.rh < 0.5);
      chalk.set(c.chalk, c.chalk < 0.35);
      stam.set(c.stamina, c.stamina < 0.3);
      const charging = c.phase === "charge";
      dyno.classList.toggle("on", charging || Boolean(c.target?.dyno));
      dyno.querySelector(".pk-dfill").style.width = pct(c.charge / 0.6);
      dyno.querySelector(".pk-sweet").style.left = pct(ideal ?? 0);
    },
    /** The easy climb: how high, what's left to the top, the one bar. */
    flow({ up, y, top, grip, tired, flow }) {
      route.textContent = tired ? "😮‍💨 Shaking out" : flow > 0.6 ? "🧗 In the flow" : "🧗 Send Spire";
      info.textContent = `${up.toFixed(0)} m up · ${Math.max(0, top - y).toFixed(0)} m to the top`;
      hold.set(grip, tired || grip < 0.25);
    },
    air({ agl, vy, vh, delay, suit, phase, minAlt }) {
      alt.textContent = `${Math.max(0, agl).toFixed(0)} m`;
      air.textContent = `↓ ${(-vy).toFixed(0)} m/s · → ${vh.toFixed(0)} m/s · ${fmtS(delay)} · ${SUITS[suit]?.name ?? ""}`;
      const late = phase === "freefall" && agl < minAlt;
      call.textContent = phase === "freefall" ? (late ? "PULL! PULL!" : agl < minAlt * 1.8 ? "Pull now" : "") : phase === "pilot" || phase === "bridle" ? "Pilot chute out…" : phase === "inflate" ? "Opening…" : "";
      call.classList.toggle("late", late);
      airP.classList.toggle("late", late);
    },
    canopy({ agl, sink, speed, bL, bR, toLZ, dist, flare }) {
      alt.textContent = `${Math.max(0, agl).toFixed(agl < 10 ? 1 : 0)} m`;
      air.textContent = `↓ ${sink.toFixed(1)} m/s · → ${speed.toFixed(1)} m/s · target ${dist.toFixed(0)} m`;
      tl.set(bL);
      tr.set(bR);
      arrow.style.transform = `rotate(${toLZ}rad)`;
      call.textContent = flare ? "FLARE!" : agl < 12 ? "Straight and level…" : "";
      call.classList.toggle("late", flare);
      airP.classList.remove("late");
    },
    pop(text, kind = "", ms = 3200) {
      pop.textContent = text;
      pop.className = `pk-pop on ${kind}`;
      popT = performance.now() + ms;
    },
    tick() {
      if (popT && performance.now() > popT) (popT = 0), pop.classList.remove("on");
    },
    openSheet,
    dispose() {
      for (const el of [climb, airP, pop, hint, touch]) el.remove();
    },
  };

  async function openSheet(tab = "routes") {
    const tabs = [["routes", "🧗 Routes"], ["base", "🪂 BASE"], ["how", "🎮 How to"]];
    const body = h("div.pk-sheet");
    const barEl = h("div.pk-tabs", { role: "tablist" });
    const pane = h("div.pk-pane");
    let sheet = null;
    const show = async (t) => {
      for (const b of barEl.children) b.setAttribute("aria-selected", String(b.dataset.t === t));
      pane.replaceChildren(h("p.pk-dim", "…"));
      pane.replaceChildren(...(await render(t)));
    };
    for (const [t, label] of tabs) barEl.append(h("button.pk-tab", { type: "button", "data-tip": `Show the ${label.replace(/^\S+\s/, "")} tab`, role: "tab", "data-t": t, onclick: () => show(t) }, label));
    body.append(h("p.pk-intro", "Walk up to the rock on any side and keep going to climb it. 540 m up is the summit, and a BASE jump off it."), barEl, pane);
    sheet = Menu.panel({ id: "spire", title: "🧗 Send Spire", body, wide: true });
    await show(tab);
    async function render(t) {
      const L = local();
      if (t === "how") return [h("dl.pk-how", {}, ...HOWTO.flatMap(([k, v]) => [h("dt", k), h("dd", v)]))];
      if (t === "base") {
        const b = await board().catch(() => null);
        const suits = h("div.pk-suits", {}, ...Object.values(SUITS).map((s) => h("button.pk-btn", { type: "button", "data-tip": `Wear the ${s.name} for BASE jumping`, "aria-pressed": String(L.suit === s.id), onclick: (e) => (onSuit(s.id), [...e.currentTarget.parentNode.children].forEach((x) => x.setAttribute("aria-pressed", String(x === e.currentTarget)))) }, s.name)));
        const rows = (list) => (list?.length ? h("ol.pk-board", {}, ...list.map((r) => h("li", {}, h("span", r.name), h("span.pk-dim", `${(r.delay / 1000).toFixed(1)} s delay`), h("b", `${r.pull.toFixed(0)} m`)))) : h("p.pk-dim", "No safe pulls yet: be the first."));
        const mine = L.base?.best;
        return [
          h("p", "Pull as low as you dare and still land it: the board is the lowest safe pull (your height over the ground when you threw the pilot chute), checked by the server from your moves. Send IDs only; a guest's best stays in this browser."),
          h("h4", "Your suit"),
          suits,
          h("button.pk-btn.big", { type: "button", "data-tip": "Go to the summit exit for a BASE jump", onclick: () => (sheet?.close(), onExit()) }, "🪂 To the exit (the summit)"),
          h("h4", "Lowest safe pulls"),
          rows(b?.all),
          h("h4", "Today (UTC)"),
          rows(b?.today),
          h("h4", "Yours"),
          h("p", b?.me ? `Lowest ${b.me.pull.toFixed(0)} m${b.me.rank ? ` · #${b.me.rank}` : ""} · ${b.me.jumps} jumps` : mine ? `Lowest safe pull ${mine.toFixed(0)} m (in this browser)` : "Jump: your lowest safe pull shows here."),
        ];
      }
      const rope = L.rope !== false;
      const hand = h("label.pk-check", {}, h("input", { type: "checkbox", checked: Boolean(L.expert), onchange: (e) => ((L.expert = e.currentTarget.checked), L.save(), show("routes")) }), " Hand by hand (expert): every limb yours, on a real rope");
      const solo = h("label.pk-check", {}, h("input", { type: "checkbox", checked: !rope, onchange: (e) => (L.rope = !e.currentTarget.checked, L.save()) }), " Free solo (no rope: a fall is a fall)");
      const auto = h("label.pk-check", {}, h("input", { type: "checkbox", checked: L.autoFeet !== false, onchange: (e) => ((L.autoFeet = e.currentTarget.checked), L.save()) }), " Auto feet (your feet follow your hands)");
      return [
        ...(L.summit ? [h("p", `🏔️ Your fastest summit: ${Math.floor(L.summit / 60000)}:${String(Math.floor(L.summit / 1000) % 60).padStart(2, "0")}`)] : []),
        h("div.pk-opts", {}, hand, ...(L.expert ? [solo, auto] : [])),
        h("div.pk-routes", {}, ...onRoute.list().map((R) => {
          const best = L.sends?.[R.id];
          return h("article.pk-routecard", {}, h("h4", `${R.name} `, h("span.pk-grade", R.grade)), h("p", R.blurb), h("p.pk-dim", `${R.height.toFixed(0)} m · ${R.pitches} pitch${R.pitches > 1 ? "es" : ""} · ${R.bolts.length} bolts${best ? ` · sent ${best.clean ? "clean" : "with falls"}${best.solo ? " (free solo)" : ""} in ${(best.ms / 1000).toFixed(0)} s` : ""}`), h("button.pk-btn", { type: "button", "data-tip": `Start climbing ${R.name}`, onclick: () => (sheet?.close(), onRoute.start(R.id)) }, "Climb it"));
        })),
      ];
    }
  }
}
